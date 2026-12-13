import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import https from "node:https";
import { ipcMain } from "electron";
import { CHANNEL } from "../protocol.js";
import type { RuntimePaths } from "./paths.js";
import { logger } from "./logger.js";

const MAX_WALLPAPER_BYTES = 30 * 1024 * 1024;
const TRANSLATE_CACHE_LIMIT = 2500;
const TRANSLATE_TIMEOUT_MS = 3800;

const WALLPAPER_MIME: Readonly<Record<string, string>> = {
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".apng": "image/apng",
  ".mp4": "video/mp4",
  ".webm": "video/webm"
};

const AI_RULE_FILENAME = "99_antigravity_langpack_lang.md";

export const AI_OUTPUT_RULE_COPY: Readonly<Record<string, string>> = {
  vi: "Luôn sử dụng 100% Tiếng Việt tự nhiên cho toàn bộ: (1) quá trình suy luận nội bộ và bản tóm tắt suy nghĩ (Thinking), (2) thông báo trạng thái đang làm dự án (`update_focus`, `update_steps`), (3) nhãn tóm tắt mọi lời gọi công cụ & lệnh (`toolSummary`), (4) tên vai trò subagent và (5) toàn bộ câu trả lời & tài liệu cho người dùng. Tuyệt đối không lẫn tiếng Trung hoặc tiếng Anh vào câu mô tả; chỉ giữ nguyên tiếng Anh cho tên biến/hàm mã nguồn, đường dẫn tệp, tên API, tham số CLI và thông báo lỗi gốc."
};

const GT_LOCALE_MAP: Readonly<Record<string, string>> = {
  vi: "vi"
};

function safeLocaleCode(raw: unknown): string {
  const s = String(raw ?? "").trim();
  return s === "en" ? "en" : "vi";
}

function safeFileName(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s || s.includes("/") || s.includes("\\") || s.includes("..") || s.startsWith(".")) return null;
  if (!/^[A-Za-z0-9._-]{1,140}$/.test(s)) return null;
  return s;
}

function readJsonRecord(filePath: string): Record<string, string> {
  try {
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === "string" && typeof v === "string") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function syncAiLanguageRuleFile(homeDir: string, localeRaw: string, enabled: boolean): { ok: boolean; path?: string } {
  const locale = safeLocaleCode(localeRaw);
  const rulesDir = path.join(homeDir, ".gemini", "config", "rules");
  const rulePath = path.join(rulesDir, AI_RULE_FILENAME);
  const copy = AI_OUTPUT_RULE_COPY[locale];
  if (!enabled || locale === "en" || !copy) {
    try {
      if (fs.existsSync(rulePath)) fs.unlinkSync(rulePath);
    } catch {
      // Ignore removal errors.
    }
    return { ok: true };
  }

  const content = [
    "---",
    "trigger: always_on",
    "---",
    "<!-- amd-antigravity-langpack:syncAiOutputLang -->",
    `# AI Thinking, Progress & Output Language (${locale})`,
    "",
    `- ${copy}`,
    ""
  ].join("\n");

  try {
    fs.mkdirSync(rulesDir, { recursive: true });
    fs.writeFileSync(rulePath, content, "utf8");
    return { ok: true, path: rulePath };
  } catch (error) {
    logger.error(`langpack: failed writing AI rule file: ${String(error)}`);
    return { ok: false };
  }
}

const translateCache = new Map<string, string>();
const inFlightTranslations = new Map<string, Promise<string>>();

function setCacheBounded(key: string, val: string): void {
  if (translateCache.size >= TRANSLATE_CACHE_LIMIT) {
    const first = translateCache.keys().next().value;
    if (first !== undefined) translateCache.delete(first);
  }
  translateCache.set(key, val);
}

function maskTechnicalTokens(input: string): { masked: string; tokens: string[] } {
  const tokens: string[] = [];
  const stash = (match: string): string => {
    const idx = tokens.length;
    tokens.push(match);
    return `⟦T${idx}⟧`;
  };
  const masked = input
    .replace(/`[^`]{1,120}`/g, stash)
    .replace(/https?:\/\/\S+/gi, stash)
    .replace(/(?:[A-Za-z]:\\|\/[\w.-]+\/)[\w./\\-]+/g, stash)
    .replace(/\b[\w.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|rs|json|css|html|md|py|yml|yaml|toml|exe|asar|sh|bat|ps1|gif|png|jpg|webp|mp4|webm)\b/gi, stash)
    .replace(/\b(?:AMD\+|Antigravity|BetterGravity|Tauri|Electron|React|TypeScript|Rust|Node\.js|GitHub|MCP|IPC|DOM|CSS|JSON|API|CLI|HUD|TTS|GIF|WebP|URL|SQL|SSH|WSL)\b/g, stash);
  return { masked, tokens };
}

function unmaskTechnicalTokens(text: string, tokens: readonly string[]): string {
  return text.replace(/⟦\s*T(\d+)\s*⟧/g, (whole, idxStr) => {
    const idx = Number(idxStr);
    return Number.isInteger(idx) && idx >= 0 && idx < tokens.length ? tokens[idx]! : whole;
  });
}

function fetchGoogleTranslateSingle(text: string, tl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const qs = `client=gtx&sl=en&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
    const req = https.get(
      {
        hostname: "translate.googleapis.com",
        path: `/translate_a/single?${qs}`,
        headers: { "User-Agent": "Mozilla/5.0" },
        timeout: TRANSLATE_TIMEOUT_MS
      },
      (res) => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          resolve(null);
          return;
        }
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
            if (Array.isArray(parsed) && Array.isArray(parsed[0])) {
              const joined = (parsed[0] as unknown[])
                .map((seg) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
                .join("")
                .trim();
              resolve(joined || null);
              return;
            }
          } catch {
            // Fall through to null.
          }
          resolve(null);
        });
      }
    );
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.on("error", () => resolve(null));
  });
}

async function translateSingleCached(locale: string, rawText: string): Promise<string> {
  const trimmed = rawText.trim();
  const tl = GT_LOCALE_MAP[locale];
  if (!trimmed || !tl || trimmed.length > 900) return rawText;
  const cacheKey = `${locale}::${trimmed}`;
  const cached = translateCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const existing = inFlightTranslations.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    const { masked, tokens } = maskTechnicalTokens(trimmed);
    const translated = await fetchGoogleTranslateSingle(masked, tl);
    if (!translated) return trimmed;
    const restored = unmaskTechnicalTokens(translated, tokens).trim();
    if (!restored) return trimmed;
    setCacheBounded(cacheKey, restored);
    return restored;
  })();

  inFlightTranslations.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightTranslations.delete(cacheKey);
  }
}

let wallpaperServer: http.Server | null = null;
let wallpaperServerPort = 0;
let wallpaperServerReady: Promise<number> | null = null;

function ensureWallpaperStreamServer(wpDir: string, rootDir: string): Promise<number> {
  if (wallpaperServerPort > 0 && wallpaperServer?.listening) {
    return Promise.resolve(wallpaperServerPort);
  }
  if (wallpaperServerReady) return wallpaperServerReady;

  wallpaperServerReady = new Promise<number>((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const rawUrl = req.url || "/";
        const urlObj = new URL(rawUrl, "http://127.0.0.1");

        // Zero-copy pet spritesheet route (e.g. /pet-sprite/gundam-rx-zero) for chat frame Gundam runner
        if (urlObj.pathname.startsWith("/pet-sprite/")) {
          const petId = decodeURIComponent(urlObj.pathname.slice("/pet-sprite/".length)).trim();
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(petId)) {
            res.writeHead(400);
            res.end();
            return;
          }
          const candidates = [
            path.join(rootDir, "pets", petId, "spritesheet.webp"),
            path.join(rootDir, ".amd-builtin", "community", "pets", petId, "spritesheet.webp")
          ];
          const found = candidates.find((p) => fs.existsSync(p));
          if (!found) {
            res.writeHead(404);
            res.end();
            return;
          }
          const stat = fs.statSync(found);
          res.writeHead(200, {
            "Content-Type": "image/webp",
            "Content-Length": stat.size,
            "Cache-Control": "public, max-age=3600",
            "Access-Control-Allow-Origin": "*"
          });
          fs.createReadStream(found).pipe(res);
          return;
        }

        if (!urlObj.pathname.startsWith("/wp/")) {
          res.writeHead(404);
          res.end();
          return;
        }
        const decoded = decodeURIComponent(urlObj.pathname.slice(4));
        const cleanName = safeFileName(decoded);
        if (!cleanName) {
          res.writeHead(400);
          res.end();
          return;
        }
        const ext = path.extname(cleanName).toLowerCase();
        const mimeType = WALLPAPER_MIME[ext];
        if (!mimeType) {
          res.writeHead(415);
          res.end();
          return;
        }
        const full = path.join(wpDir, cleanName);
        if (!fs.existsSync(full)) {
          res.writeHead(404);
          res.end();
          return;
        }
        const stat = fs.statSync(full);
        if (stat.size > MAX_WALLPAPER_BYTES) {
          res.writeHead(413);
          res.end();
          return;
        }
        const headers: Record<string, string | number> = {
          "Content-Type": mimeType,
          "Accept-Ranges": "bytes",
          "Cache-Control": "public, max-age=3600",
          "Access-Control-Allow-Origin": "*"
        };
        const range = req.headers.range;
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (match) {
            const start = match[1] ? Number(match[1]) : 0;
            const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
            if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < stat.size) {
              res.writeHead(206, {
                ...headers,
                "Content-Range": `bytes ${start}-${end}/${stat.size}`,
                "Content-Length": end - start + 1
              });
              fs.createReadStream(full, { start, end }).pipe(res);
              return;
            }
          }
        }
        res.writeHead(200, { ...headers, "Content-Length": stat.size });
        fs.createReadStream(full).pipe(res);
      } catch {
        try {
          res.writeHead(500);
          res.end();
        } catch {}
      }
    });
    srv.unref();
    srv.on("error", (err) => {
      wallpaperServerReady = null;
      reject(err);
    });
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (addr && typeof addr === "object") {
        wallpaperServer = srv;
        wallpaperServerPort = addr.port;
        resolve(addr.port);
      } else {
        wallpaperServerReady = null;
        reject(new Error("Failed to bind wallpaper loopback server"));
      }
    });
  });

  return wallpaperServerReady;
}

export function registerLangpackAndWallpaperChannels(paths: RuntimePaths, homeDir: string): void {
  ipcMain.handle(CHANNEL.langpackReadLocale, (_event, localeRaw: string) => {
    const locale = safeLocaleCode(localeRaw);
    if (locale === "en") {
      return { ok: true, locale: "en", dict: {}, exemptions: [], patterns: null, contextOverrides: {} };
    }
    const candidates = [
      path.join(paths.plugins, "langpack", "locales", `base.${locale}.json`),
      path.join(paths.root, ".amd-builtin", "community", "plugins", "langpack", "locales", `base.${locale}.json`)
    ];
    let dict: Record<string, string> = {};
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        dict = readJsonRecord(candidate);
        break;
      }
    }
    const patternCandidates = [
      path.join(paths.plugins, "langpack", "locales", "patterns.json"),
      path.join(paths.root, ".amd-builtin", "community", "plugins", "langpack", "locales", "patterns.json")
    ];
    let patterns: Record<string, unknown> | null = null;
    let contextOverrides: Record<string, string> = {};
    for (const pFile of patternCandidates) {
      if (!fs.existsSync(pFile)) continue;
      try {
        const allMeta = JSON.parse(fs.readFileSync(pFile, "utf8")) as Record<string, { patterns?: Record<string, unknown>; contextOverrides?: Record<string, string> }>;
        const spec = allMeta[locale];
        if (spec) {
          patterns = spec.patterns ?? null;
          contextOverrides = spec.contextOverrides ?? {};
        }
        break;
      } catch {
        // Ignore corrupt meta file.
      }
    }
    const customDir = path.join(paths.plugins, "langpack", "locales");
    const customGlobal = readJsonRecord(path.join(customDir, "custom.json"));
    const customLocale = readJsonRecord(path.join(customDir, `custom.${locale}.json`));
    const exemptions: string[] = [];
    for (const [k, v] of Object.entries({ ...customGlobal, ...customLocale })) {
      const key = k.trim();
      const val = v.trim();
      if (!key) continue;
      if (!val || val === key) {
        exemptions.push(key);
        delete dict[key];
      } else {
        dict[key] = val;
      }
    }
    return { ok: true, locale, dict, exemptions, patterns, contextOverrides };
  });

  ipcMain.handle(CHANNEL.langpackSyncAiRule, (_event, localeRaw: string, enabled: boolean) => {
    return syncAiLanguageRuleFile(homeDir, localeRaw, enabled === true);
  });

  ipcMain.handle(CHANNEL.langpackTranslateDynamic, async (_event, localeRaw: string, texts: unknown) => {
    const locale = safeLocaleCode(localeRaw);
    if (locale === "en" || !Array.isArray(texts) || texts.length === 0) {
      return { ok: true, translations: {} };
    }
    const unique: string[] = [];
    for (const item of texts.slice(0, 24)) {
      if (typeof item === "string") {
        const t = item.trim();
        if (t.length >= 4 && t.length <= 900 && !unique.includes(t)) unique.push(t);
      }
    }
    const out: Record<string, string> = {};
    await Promise.all(
      unique.map(async (text) => {
        const res = await translateSingleCached(locale, text);
        if (res && res !== text) out[text] = res;
      })
    );
    return { ok: true, translations: out };
  });

  ipcMain.handle(CHANNEL.wallpaperListFiles, () => {
    const wpDir = path.join(paths.root, "wallpapers");
    try {
      if (!fs.existsSync(wpDir)) return { ok: true, files: [] };
      const files = fs
        .readdirSync(wpDir, { withFileTypes: true })
        .filter((e) => e.isFile() && Boolean(WALLPAPER_MIME[path.extname(e.name).toLowerCase()]))
        .map((e) => {
          const full = path.join(wpDir, e.name);
          const stat = fs.statSync(full);
          const ext = path.extname(e.name).toLowerCase();
          return {
            fileName: e.name,
            mimeType: WALLPAPER_MIME[ext] ?? "application/octet-stream",
            sizeBytes: stat.size,
            isAnimated: ext === ".gif" || ext === ".webp" || ext === ".apng" || ext === ".mp4" || ext === ".webm"
          };
        })
        .sort((a, b) => a.fileName.localeCompare(b.fileName));
      return { ok: true, files };
    } catch {
      return { ok: false, files: [] };
    }
  });

  ipcMain.handle(CHANNEL.wallpaperReadFile, async (_event, fileNameRaw: string) => {
    const rawStr = String(fileNameRaw ?? "").trim();
    const wpDir = path.join(paths.root, "wallpapers");
    if (rawStr.startsWith("__pet_sprite__:")) {
      const petId = rawStr.slice("__pet_sprite__:".length).trim();
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(petId)) {
        return { ok: false, message: "Invalid pet sprite id." };
      }
      const candidates = [
        path.join(paths.root, "pets", petId, "spritesheet.webp"),
        path.join(paths.root, ".amd-builtin", "community", "pets", petId, "spritesheet.webp")
      ];
      const found = candidates.find((p) => fs.existsSync(p));
      if (!found) return { ok: false, message: "Pet spritesheet not found." };
      try {
        const stat = fs.statSync(found);
        const port = await ensureWallpaperStreamServer(wpDir, paths.root);
        return {
          ok: true,
          fileName: `${petId}/spritesheet.webp`,
          mimeType: "image/webp",
          sizeBytes: stat.size,
          url: `http://127.0.0.1:${port}/pet-sprite/${encodeURIComponent(petId)}?v=${Math.round(stat.mtimeMs)}`
        };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    }

    const fileName = safeFileName(rawStr);
    if (!fileName) return { ok: false, message: "Invalid wallpaper filename." };
    const ext = path.extname(fileName).toLowerCase();
    const mimeType = WALLPAPER_MIME[ext];
    if (!mimeType) return { ok: false, message: "Unsupported wallpaper format." };
    const full = path.join(wpDir, fileName);
    try {
      if (!fs.existsSync(full)) return { ok: false, message: "Wallpaper file not found." };
      const stat = fs.statSync(full);
      if (stat.size > MAX_WALLPAPER_BYTES) return { ok: false, message: "Wallpaper exceeds 30 MB limit." };
      const port = await ensureWallpaperStreamServer(wpDir, paths.root);
      const url = `http://127.0.0.1:${port}/wp/${encodeURIComponent(fileName)}?v=${Math.round(stat.mtimeMs)}`;
      return {
        ok: true,
        fileName,
        mimeType,
        sizeBytes: stat.size,
        url
      };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });
}
