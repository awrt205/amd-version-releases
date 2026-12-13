import fs from "node:fs";
import path from "node:path";
import { isSingleFileTheme, type Catalog, type CatalogEntry } from "@bettergravity/marketplace";
import type { CatalogResult, ContentKind, ContentResult } from "../protocol.js";
import { logger } from "./logger.js";
import type { RuntimePaths } from "./paths.js";

/**
 * 100% offline local built-in provider for AMD+.
 * Zero external GitHub requests — every built-in plugin and theme is bundled
 * directly inside AMD+ and extracted to `%APPDATA%/BetterGravity/.amd-builtin`.
 */

const BUILTIN_DIR_NAME = ".amd-builtin";

const VI_META: Record<string, { readonly name: string; readonly description: string }> = {
  "gemini-app": {
    name: "Giao diện Gemini App",
    description:
      "Tái thiết kế khung chat Antigravity theo phong cách Gemini App (Willow UI): hộp nhập bo tròn nổi, dải gradient và khoảng thở gọn gàng."
  },
  pets: {
    name: "Thú cưng tương tác (Pets)",
    description:
      "Thú cưng Pixel Art đồng hành kèm bảng theo dõi trực tiếp các bước Antigravity đang làm, Giới hạn Context và Mức sử dụng."
  },
  "in-built-browser": {
    name: "Trình duyệt Chromium tích hợp",
    description:
      "Nhúng trình duyệt Chromium đa tab ngay trong thanh bên phải Antigravity — xem trước localhost và chia sẻ với AI."
  },
  "computer-use": {
    name: "Điều khiển máy tính (Computer Use)",
    description: "Cho phép AI quan sát và thao tác trực tiếp ứng dụng trên Windows với hiệu ứng con trỏ mượt mà."
  },
  "discord-rich-presence": {
    name: "Trạng thái Discord (Rich Presence)",
    description: "Hiển thị trạng thái đang làm việc trên Antigravity lên hồ sơ Discord cá nhân."
  },
  "gemini-api-key": {
    name: "Khóa API Gemini cá nhân (BYOK)",
    description: "Chạy khung chat Antigravity bằng khóa Gemini API cá nhân qua bộ chuyển dịch nội bộ."
  },
  "gemini-live": {
    name: "Gemini Live (Giọng nói trực tiếp)",
    description: "Bật chế độ trò chuyện giọng nói và đa phương thức Gemini Live thời gian thực."
  },
  "fork-chat": {
    name: "Nhân bản hội thoại (Fork Chat)",
    description: "Tách nhánh bất kỳ phản hồi nào thành cuộc hội thoại mới để thử nghiệm mà không mất ngữ cảnh gốc."
  },
  "team-swarm": {
    name: "Team 3 Khung (Chia khung trực tiếp)",
    description: "Chia 3 khung trò chuyện ngay trong giao diện gốc Antigravity — 3 ô chat riêng, lịch sử hiển thị sạch độc lập, mỗi khung chạy đúng model/module đã chọn và liên kết chung 1 phiên."
  },
  compact: {
    name: "Thu gọn ngữ cảnh (/compact)",
    description: "Bổ sung lệnh /compact trực tiếp trong khung chat để nén ngữ cảnh gọn gàng."
  },
  timeslip: {
    name: "Dấu thời gian hội thoại (Timeslip)",
    description: "Hiển thị mốc thời gian chi tiết và thời gian tương đối cho từng lượt hội thoại."
  },
  "catppuccin-accent": {
    name: "Màu nhấn Catppuccin",
    description: "Chuyển nhanh 14 bảng màu nhấn Catppuccin (Mauve, Peach, Teal, Sapphire...) khi dùng giao diện Catppuccin."
  },
  yolo: {
    name: "Tự động chấp thuận (YOLO)",
    description: "Tự động phê duyệt các thao tác an toàn để luồng xử lý của agent chạy liền mạch."
  },
  "catppuccin-turbo": {
    name: "Catppuccin Turbo",
    description: "Bảng màu Catppuccin Mocha rực rỡ kết hợp hiệu ứng nhấn mượt mà cho toàn bộ Antigravity."
  },
  "catppuccin-turbo.css": {
    name: "Catppuccin Turbo",
    description: "Bảng màu Catppuccin Mocha rực rỡ kết hợp hiệu ứng nhấn mượt mà cho toàn bộ Antigravity."
  },
  midnight: {
    name: "Đêm sâu (Midnight)",
    description: "Giao diện tối sâu tương phản tinh tế, dịu mắt cho các phiên làm việc kéo dài."
  },
  "midnight.css": {
    name: "Đêm sâu (Midnight)",
    description: "Giao diện tối sâu tương phản tinh tế, dịu mắt cho các phiên làm việc kéo dài."
  }
};

export function builtinRoot(paths: RuntimePaths): string {
  return path.join(paths.root, BUILTIN_DIR_NAME);
}

export function matchesPlatform(entry: CatalogEntry, platform: string = process.platform): boolean {
  if (!entry.platforms || entry.platforms.length === 0) return true;
  const current = platform === "win32" ? "windows" : platform === "darwin" ? "macos" : platform;
  return entry.platforms.some((p) => {
    const target = p.toLowerCase();
    return (
      target === "all" ||
      target === platform.toLowerCase() ||
      target === current ||
      (target === "mac" && current === "macos")
    );
  });
}

function localizeEntry(entry: CatalogEntry): CatalogEntry {
  const vi = VI_META[entry.id] ?? VI_META[entry.id.replace(/\.css$/i, "")];
  return {
    ...entry,
    name: vi?.name ?? entry.name,
    description: vi?.description ?? entry.description,
    author: "AMD+",
    source: ""
  };
}

export function readBuiltinCatalogSync(paths: RuntimePaths, platform: string = process.platform): readonly CatalogEntry[] {
  const catalogFile = path.join(builtinRoot(paths), "catalog.json");
  try {
    if (!fs.existsSync(catalogFile)) return [];
    const raw = fs.readFileSync(catalogFile, "utf8");
    if (!raw.trim()) return [];
    const parsed = JSON.parse(raw) as Partial<Catalog>;
    if (!parsed || !Array.isArray(parsed.entries)) return [];
    return parsed.entries
      .filter((entry) => matchesPlatform(entry, platform))
      .map(localizeEntry);
  } catch (error) {
    logger.error("Không đọc được danh sách tiện ích tích hợp AMD+.", error);
    return [];
  }
}

export async function fetchCatalog(
  paths: RuntimePaths,
  _force = false,
  platform: string = process.platform
): Promise<CatalogResult> {
  const entries = readBuiltinCatalogSync(paths, platform);
  return { ok: true, entries, cached: true };
}

function safeJoin(base: string, name: string): string | undefined {
  if (name.length === 0 || name.includes("\u0000") || name.includes("\\")) return undefined;
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return undefined;
  if (name.split("/").some((segment) => segment === "..")) return undefined;
  const target = path.resolve(base, name);
  return target.startsWith(base + path.sep) ? target : undefined;
}

/**
 * Provisions a built-in AMD+ plugin or theme from `.amd-builtin/` directly into
 * `plugins/` or `themes/` offline (0ms, no network).
 */
export function provisionBuiltinSync(paths: RuntimePaths, kind: ContentKind, id: string): ContentResult {
  const entries = readBuiltinCatalogSync(paths);
  const stem = id.replace(/\.css$/i, "");
  const entry = entries.find(
    (item) => item.kind === kind && (item.id === id || item.id.replace(/\.css$/i, "") === stem)
  );
  if (!entry) {
    return { ok: false, message: `Không tìm thấy mục tích hợp "${id}".` };
  }
  return copyBuiltinEntrySync(paths, entry);
}

export function copyBuiltinEntrySync(paths: RuntimePaths, entry: CatalogEntry): ContentResult {
  const srcRoot = builtinRoot(paths);
  const destRoot = entry.kind === "theme" ? paths.themes : paths.plugins;
  const singleFile = isSingleFileTheme(entry);
  const destName = singleFile && !entry.id.toLowerCase().endsWith(".css") ? `${entry.id}.css` : entry.id;
  const destination = safeJoin(destRoot, destName);
  if (!destination) {
    return { ok: false, message: `Định danh "${entry.id}" không hợp lệ.` };
  }

  try {
    fs.mkdirSync(destRoot, { recursive: true });
    if (singleFile) {
      const rel = entry.path.replace(/^community\//i, "");
      const candidateA = path.join(srcRoot, entry.path);
      const candidateB = path.join(srcRoot, rel);
      const srcFile = fs.existsSync(candidateA) ? candidateA : candidateB;
      if (!fs.existsSync(srcFile)) {
        return { ok: false, message: `Thiếu tệp giao diện tích hợp cho ${entry.name}.` };
      }
      fs.copyFileSync(srcFile, destination);
      return { ok: true, message: `Đã kích hoạt giao diện ${entry.name}.` };
    }

    const relDir = entry.path.replace(/^community\//i, "");
    const candidateA = path.join(srcRoot, entry.path);
    const candidateB = path.join(srcRoot, relDir);
    const srcDir = fs.existsSync(candidateA) ? candidateA : candidateB;
    if (!fs.existsSync(srcDir)) {
      return { ok: false, message: `Thiếu thư mục tiện ích tích hợp cho ${entry.name}.` };
    }

    const staging = `${destination}.amd-staging`;
    fs.rmSync(staging, { recursive: true, force: true });
    fs.cpSync(srcDir, staging, { recursive: true });
    fs.rmSync(destination, { recursive: true, force: true });
    fs.renameSync(staging, destination);
    return { ok: true, message: `Đã sẵn sàng ${entry.name}.` };
  } catch (error) {
    logger.error(`Không thể trích xuất mục tích hợp ${entry.id}.`, error);
    return { ok: false, message: `Không thể ghi ${entry.name} vào bộ nhớ cục bộ.` };
  }
}

export async function installEntry(paths: RuntimePaths, entry: CatalogEntry): Promise<ContentResult> {
  return copyBuiltinEntrySync(paths, entry);
}

export function resetCatalogCache(): void {
  // No remote cache to reset — always reads local AMD+ built-in library.
}
