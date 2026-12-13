#!/usr/bin/env node
/**
 * AMD+ Online Release Publisher (GitHub Releases — Single-File Standalone Edition)
 *
 * Luồng hoạt động:
 * 1. Đọc version từ package.json, tính SHA-256 & kích thước của app_v<version>\AMD+.exe.
 * 2. Tạo tệp manifest chuẩn latest.json tại target-amd-build\tmp\release-manifest\latest.json
 *    (giữ nguyên thư mục app_v<version> chỉ chứa duy nhất AMD+.exe).
 * 3. Nếu githubRepo trong scripts/release/release-channel.json còn trống (chế độ khung sườn):
 *    bỏ qua êm ái bước đẩy lên mạng, không báo lỗi build.
 * 4. Khi đã gắn githubRepo (owner/repo) và token (scripts/release/github-release.local.json
 *    hoặc GITHUB_TOKEN / GH_TOKEN / gh CLI): tự tạo/cập nhật GitHub Release tag v<version>
 *    và tải lên AMD+.exe + latest.json.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '../..');
const CHANNEL_CONFIG_PATH = path.join(__dirname, 'release-channel.json');
const LOCAL_SECRET_PATH = path.join(__dirname, 'github-release.local.json');
const PACKAGE_JSON_PATH = path.join(REPO_ROOT, 'package.json');

function parseArgs(argv) {
  const args = { exe: '', dryRun: false, notes: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--exe' && argv[i + 1]) {
      args.exe = argv[++i];
    } else if (token === '--notes' && argv[i + 1]) {
      args.notes = argv[++i];
    } else if (token === '--dry-run') {
      args.dryRun = true;
    }
  }
  return args;
}

function readJsonSafe(filePath, fallback = {}) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function computeFileSha256(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    while (true) {
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, null);
      if (bytesRead <= 0) break;
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex').toLowerCase();
}

function resolveGithubToken(localSecret) {
  const candidates = [
    process.env.GITHUB_TOKEN,
    process.env.GH_TOKEN,
    localSecret.githubToken,
    localSecret.token,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  try {
    const ghToken = execFileSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
    if (ghToken) return ghToken;
  } catch {
    // Máy chưa cài gh CLI hoặc chưa đăng nhập
  }
  return '';
}

function readReleaseNotes(config, explicitNotes, version) {
  if (explicitNotes && explicitNotes.trim()) {
    return explicitNotes.trim();
  }
  const notesFile = config.releaseNotesFile
    ? path.join(REPO_ROOT, config.releaseNotesFile)
    : path.join(REPO_ROOT, 'RELEASE_NOTES.md');
  if (fs.existsSync(notesFile)) {
    const raw = fs.readFileSync(notesFile, 'utf8').trim();
    if (raw) return raw;
  }
  return `### Nổi bật\n- Phát hành phiên bản chính thức AMD+ V${version}.`;
}

async function githubRequest(url, token, options = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'AMD-Plus-Release-Publisher/2.0',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, text, json };
}

async function uploadReleaseAsset(uploadUrlTemplate, token, filePath, assetName, contentType) {
  const uploadBase = uploadUrlTemplate.replace(/\{.*$/, '');
  const uploadUrl = `${uploadBase}?name=${encodeURIComponent(assetName)}`;
  const body = fs.readFileSync(filePath);
  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'AMD-Plus-Release-Publisher/2.0',
      'Content-Type': contentType,
      'Content-Length': String(body.length),
    },
    body,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Upload asset ${assetName} thất bại (HTTP ${res.status}): ${detail}`);
  }
  return res.json();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const pkg = readJsonSafe(PACKAGE_JSON_PATH, {});
  const version = String(pkg.version || '2.0.0').trim();
  const channelConfig = readJsonSafe(CHANNEL_CONFIG_PATH, {});
  const localSecret = readJsonSafe(LOCAL_SECRET_PATH, {});

  const assetName = String(channelConfig.assetName || 'AMD+.exe').trim();
  const manifestName = String(channelConfig.manifestName || 'latest.json').trim();
  const githubRepo = String(
    process.env.AMDPIT_UPDATE_REPO || channelConfig.githubRepo || '',
  ).trim();

  const defaultExe = path.join(REPO_ROOT, `app_v${version}`, assetName);
  const exePath = args.exe ? path.resolve(args.exe) : defaultExe;
  const manifestDir = path.join(REPO_ROOT, 'target-amd-build', 'tmp', 'release-manifest');
  fs.mkdirSync(manifestDir, { recursive: true });
  const manifestPath = path.join(manifestDir, manifestName);

  const notes = readReleaseNotes(channelConfig, args.notes, version);
  const hasExe = fs.existsSync(exePath);
  if (!hasExe && !args.dryRun) {
    throw new Error(`Không tìm thấy tệp phát hành tại: ${exePath}`);
  }

  const fileSize = hasExe ? fs.statSync(exePath).size : 0;
  const sha256 = hasExe ? computeFileSha256(exePath) : '0'.repeat(64);
  const tagName = `v${version}`;
  const downloadUrl = githubRepo
    ? `https://github.com/${githubRepo}/releases/download/${tagName}/${encodeURIComponent(assetName)}`
    : '';

  const manifest = {
    version,
    pub_date: new Date().toISOString(),
    notes,
    notes_vi: notes,
    channel: 'release',
    platforms: {
      'windows-x86_64': {
        url: downloadUrl,
        sha256,
        size: fileSize,
        file_name: assetName,
      },
    },
  };

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`[Update Online] Đã tạo manifest chuẩn: ${manifestPath}`);
  console.log(`[Update Online] Version=${version} | Size=${fileSize} bytes | SHA-256=${sha256}`);

  if (args.dryRun) {
    console.log('[Update Online] Chế độ --dry-run hoàn tất (không đẩy lên GitHub).');
    return;
  }

  if (!githubRepo || !githubRepo.includes('/')) {
    console.log(
      '[Update Online] Chưa gắn kho GitHub (githubRepo trong scripts/release/release-channel.json đang trống) -> bỏ qua bước đẩy bản phát hành online.',
    );
    return;
  }

  const token = resolveGithubToken(localSecret);
  if (!token) {
    console.log(
      `[Update Online] Kho ${githubRepo} đã khai báo nhưng chưa có GITHUB_TOKEN (hoặc scripts/release/github-release.local.json) -> bỏ qua bước đẩy bản phát hành online.`,
    );
    return;
  }

  const apiBase = `https://api.github.com/repos/${githubRepo}`;
  let release = null;
  const existing = await githubRequest(`${apiBase}/releases/tags/${encodeURIComponent(tagName)}`, token);
  if (existing.ok && existing.json) {
    release = existing.json;
    console.log(`[Update Online] Đã tìm thấy release ${tagName}, đang cập nhật nội dung...`);
    const updated = await githubRequest(`${apiBase}/releases/${release.id}`, token, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `AMD+ V${version}`,
        body: notes,
        draft: false,
        prerelease: false,
        make_latest: 'true',
      }),
    });
    if (!updated.ok) {
      throw new Error(`Cập nhật release ${tagName} thất bại (HTTP ${updated.status}): ${updated.text}`);
    }
    release = updated.json;
  } else {
    console.log(`[Update Online] Đang tạo GitHub Release mới ${tagName} trên ${githubRepo}...`);
    const created = await githubRequest(`${apiBase}/releases`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tag_name: tagName,
        name: `AMD+ V${version}`,
        body: notes,
        draft: false,
        prerelease: false,
        make_latest: 'true',
      }),
    });
    if (!created.ok || !created.json) {
      throw new Error(`Tạo release ${tagName} thất bại (HTTP ${created.status}): ${created.text}`);
    }
    release = created.json;
  }

  const existingAssets = Array.isArray(release.assets) ? release.assets : [];
  for (const nameToReplace of [assetName, manifestName]) {
    const oldAsset = existingAssets.find((a) => a && a.name === nameToReplace);
    if (oldAsset) {
      await githubRequest(`${apiBase}/releases/assets/${oldAsset.id}`, token, {
        method: 'DELETE',
      });
    }
  }

  console.log(`[Update Online] Đang tải lên ${assetName}...`);
  await uploadReleaseAsset(release.upload_url, token, exePath, assetName, 'application/octet-stream');
  console.log(`[Update Online] Đang tải lên ${manifestName}...`);
  await uploadReleaseAsset(release.upload_url, token, manifestPath, manifestName, 'application/json');
  console.log(`[Update Online] Phát hành thành công AMD+ V${version} lên ${release.html_url || githubRepo}!`);
}

main().catch((err) => {
  console.error('[Update Online] Lỗi:', err && err.message ? err.message : err);
  process.exit(1);
});
