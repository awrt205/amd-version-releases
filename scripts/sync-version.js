import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';

const VERIFY_ONLY = process.argv.includes('--verify');
const PACKAGE_JSON_PATH = 'package.json';
const TAURI_CONF_PATH = 'src-tauri/tauri.conf.json';
const ANNOUNCEMENTS_PATH = 'announcements.json';
const CASK_PATH = 'Casks/amdpit-tools.rb';
const CARGO_TOML_PATHS = [
  'src-tauri/Cargo.toml',
  'crates/amdpit-cli/Cargo.toml',
  'crates/amdpit-core/Cargo.toml',
];
const PLUGINS_DIR = 'packages/amd-antigravity-plugins/plugins';
const THEMES_DIR = 'packages/amd-antigravity-plugins/themes';

const mismatches = [];

function recordOrWrite(filePath, currentContent, nextContent, label) {
  if (currentContent === nextContent) {
    return;
  }
  if (VERIFY_ONLY) {
    mismatches.push(`${filePath}: ${label}`);
  } else {
    writeFileSync(filePath, nextContent, 'utf-8');
    console.log(`Updated ${filePath} (${label})`);
  }
}

try {
  const packageJson = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf-8'));
  const version = packageJson.version;
  console.log(`Target AMD+ version from package.json: ${version}${VERIFY_ONLY ? ' (verify-only)' : ''}`);

  // 1. tauri.conf.json
  {
    const raw = readFileSync(TAURI_CONF_PATH, 'utf-8');
    const tauriConf = JSON.parse(raw);
    if (tauriConf.version !== version) {
      tauriConf.version = version;
      recordOrWrite(TAURI_CONF_PATH, raw, JSON.stringify(tauriConf, null, 2) + '\n', `version -> ${version}`);
    }
  }

  // 2. Cargo.toml files (AMD+ crates only)
  const cargoVersionRegex = /^version\s*=\s*"[^"]+"/m;
  for (const cargoPath of CARGO_TOML_PATHS) {
    if (!existsSync(cargoPath)) continue;
    const raw = readFileSync(cargoPath, 'utf-8');
    const match = raw.match(cargoVersionRegex);
    if (!match) {
      mismatches.push(`${cargoPath}: missing version key`);
      continue;
    }
    const desired = `version = "${version}"`;
    if (match[0] !== desired) {
      recordOrWrite(cargoPath, raw, raw.replace(cargoVersionRegex, desired), `version -> ${version}`);
    }
  }

  // 3. announcements.json
  if (existsSync(ANNOUNCEMENTS_PATH)) {
    const raw = readFileSync(ANNOUNCEMENTS_PATH, 'utf-8');
    const data = JSON.parse(raw);
    if (data.version !== version) {
      data.version = version;
      recordOrWrite(ANNOUNCEMENTS_PATH, raw, JSON.stringify(data, null, 2) + '\n', `version -> ${version}`);
    }
  }

  // 4. Homebrew Cask
  if (existsSync(CASK_PATH)) {
    const raw = readFileSync(CASK_PATH, 'utf-8');
    const caskRegex = /^(\s*version\s+)"[^"]+"/m;
    const match = raw.match(caskRegex);
    if (match && match[0] !== `${match[1]}"${version}"`) {
      recordOrWrite(CASK_PATH, raw, raw.replace(caskRegex, `$1"${version}"`), `version -> ${version}`);
    }
  }

  // 5. AMD+ Antigravity Plugins (plugin.json & nested package.json)
  if (existsSync(PLUGINS_DIR)) {
    for (const dirent of readdirSync(PLUGINS_DIR, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue;
      const pluginJsonPath = path.join(PLUGINS_DIR, dirent.name, 'plugin.json');
      if (existsSync(pluginJsonPath)) {
        const raw = readFileSync(pluginJsonPath, 'utf-8');
        const json = JSON.parse(raw);
        let changed = false;
        const changes = [];
        if (json.version !== version) {
          json.version = version;
          changed = true;
          changes.push(`version -> ${version}`);
        }
        if (json.author !== 'AMD+') {
          json.author = 'AMD+';
          changed = true;
          changes.push('author -> AMD+');
        }
        if (Object.prototype.hasOwnProperty.call(json, 'source')) {
          delete json.source;
          changed = true;
          changes.push('removed external source');
        }
        if (changed) {
          recordOrWrite(pluginJsonPath, raw, JSON.stringify(json, null, 2) + '\n', changes.join(', '));
        }
      }

      const nestedPkgPath = path.join(PLUGINS_DIR, dirent.name, 'package.json');
      if (existsSync(nestedPkgPath)) {
        const raw = readFileSync(nestedPkgPath, 'utf-8');
        const json = JSON.parse(raw);
        if (json.version !== version) {
          json.version = version;
          recordOrWrite(nestedPkgPath, raw, JSON.stringify(json, null, 2) + '\n', `version -> ${version}`);
        }
      }
    }
  }

  // 6. AMD+ Antigravity Themes (@version header)
  if (existsSync(THEMES_DIR)) {
    for (const dirent of readdirSync(THEMES_DIR, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!dirent.isFile() || !dirent.name.toLowerCase().endsWith('.css')) continue;
      const themePath = path.join(THEMES_DIR, dirent.name);
      const raw = readFileSync(themePath, 'utf-8');
      const next = raw
        .replace(/^(\s*\*\s*@version\s+).*$/m, `$1${version}`)
        .replace(/^(\s*\*\s*@author\s+).*$/m, '$1AMD+');
      if (next !== raw) {
        recordOrWrite(themePath, raw, next, `theme header -> ${version}`);
      }
    }
  }

  if (VERIFY_ONLY && mismatches.length > 0) {
    console.error('AMD+ V2.0.0 version/source verification failed:');
    for (const item of mismatches) {
      console.error(`  - ${item}`);
    }
    process.exit(1);
  }

  console.log(VERIFY_ONLY ? `Version verification passed (all AMD+ components = ${version}).` : 'Version sync complete!');
} catch (error) {
  console.error('Error syncing versions:', error);
  process.exit(1);
}
