'use strict';

// Run from the repository root. Never load or execute the application.
const fs = require('fs');
const path = require('path').posix;
const root = 'docs/gpui-migration';
const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const unique = values => [...new Set(values)].sort();
const matches = (text, re) => Array.from(text.matchAll(re), m => m[1]);
const lineAt = (text, index) => text.slice(0, index).split('\n').length;
const quoted = text => matches(text, /['"]([^'"]+)['"]/g);

function files(dir, extension) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(file, extension);
    return entry.isFile() && extension.test(file) ? [file] : [];
  }).sort();
}

function add(map, key, value) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(value);
}

// Keep line numbers stable. Only remove whole comment lines and block comments
// (event names often contain ://). Resolve constants locally before unique exports.
function sources(dir, ext, pattern) {
  const texts = new Map(), locals = new Map(), values = new Map();
  for (const file of files(dir, ext)) {
    const text = read(file).replace(/^[ \t]*\/\/.*|\/\*[\s\S]*?\*\//gm, s => s.replace(/[^\n]/g, ' '));
    texts.set(file, text);
    const local = new Map();
    for (const [, key, value] of text.matchAll(pattern)) {
      local.set(key, value);
      add(values, key, value);
    }
    locals.set(file, local);
  }
  function resolve(file, expr) {
    const literal = expr.match(/^['"`]([^'"`]+)['"`]$/);
    if (literal) return literal[1];
    const key = expr.split(/::|\./).pop();
    const options = values.get(key);
    return locals.get(file).get(key) ?? (options?.size === 1 ? [...options][0] : undefined);
  }
  return { texts, resolve };
}

const ts = sources('src', /\.tsx?$/, /\bconst\s+(\w+)(?:\s*:\s*[\w.]+)?\s*=\s*['"`]([^'"`\r\n]*)['"`]/g);
const rust = sources('src-tauri/src', /\.rs$/, /\bconst\s+(\w+)\s*:\s*&(?:'static\s+)?str\s*=\s*"([^"\n]+)"/g);
const app = ts.texts.get('src/App.tsx');
const navigation = ts.texts.get('src/types/navigation.ts');
const pageNames = quoted(navigation.match(/export type Page\s*=([^;]+);/)[1]);
const waveNames = ['4-core', '5-antigravity', '6-codex', '7-platforms', '8-tools', '9-system'];
function wave(name) {
  if (['dashboard', 'accounts', 'overview', 'settings', 'manual'].includes(name)) return 4;
  if (/^(antigravity-|gemini-desktop$|wakeup$|verification$|instances$)/.test(name)) return 5;
  if (/^(codex|proxy-management)/.test(name)) return 6;
  if (['handoff-mesh', 'skills-plugins', 'jailbreaks', '2fa', 'activity-history',
    'system-logs', 'storage-usage', 'muse', 'qwen', 'free-claude', 'api-relay'].includes(name)) return 8;
  return 7;
}

function moduleFile(file, spec) {
  const base = path.join(path.dirname(file), spec);
  return ['.ts', '.tsx', '/index.ts', '/index.tsx'].map(ext => base + ext).find(f => ts.texts.has(f));
}

// VisibleBootPage routes, keep-alive panels and the two non-standalone Page values.
const routes = new Map();
for (const [, name, component] of app.matchAll(/<VisibleBootPage when=\{page === '([^']+)'\}>\s*<(\w+)/g)) {
  routes.set(name, component);
}
for (const [, component, name] of app.matchAll(/<(\w+Page)\s+(?:onNavigate=\{setPage\}\s+)?isActive=\{page === '([^']+)'\}/g)) {
  routes.set(name, component);
}
routes.set('accounts', routes.get('overview'));
routes.set('codex-instances', 'CodexInstancesPage');
const imports = new Map(), owners = new Map();
for (const [file, text] of ts.texts) {
  const deps = matches(text, /\b(?:import\s+(?!type\b)(?:[^;'"()]+?\sfrom\s*)?|import\s*\(\s*|export\s+[^;'"]+?\sfrom\s*)['"](\.[^'"]+)['"]/g);
  imports.set(file, unique(deps.map(spec => moduleFile(file, spec)).filter(Boolean)));
}
const pages = pageNames.map(name => {
  const component = routes.get(name);
  const file = moduleFile('src/App.tsx', './pages/' + component);
  if (!file) throw new Error('Không tìm được component cho trang ' + name);
  add(owners, file, name);
  const text = ts.texts.get(file);
  const uses = unique(matches(text, /\b(use[A-Z]\w*)\b/g));
  const lines = text.split('\n').length - Number(text.endsWith('\n'));
  return { name, wave: wave(name), component, file, lines,
    stores: uses.filter(s => s.endsWith('Store')), hooks: uses.filter(s => !s.endsWith('Store')) };
});

// A shared store can import many other services. Prefer the closest page(s)
// in the import graph and stop at other page boundaries.
let frontier = [...owners.keys()];
while (frontier.length) {
  const next = new Set();
  for (const file of frontier) {
    for (const dep of imports.get(file)) {
      if (owners.has(dep) && !next.has(dep)) continue;
      for (const page of owners.get(file)) add(owners, dep, page);
      next.add(dep);
    }
  }
  frontier = [...next];
}
// Shared services may be imported by dashboards before their own page.
// Use the most specific platform prefix, including region and CLI variants.
const prefixes = pages.map(({ name }) => [name.replace(/[-_]/g, ''), name])
  .sort(([a], [b]) => b.length - a.length);
for (const file of ts.texts.keys()) {
  if (pages.some(p => p.file === file)) continue;
  const stem = path.basename(file).replace(/^use/, '').toLowerCase();
  const platform = prefixes.find(([prefix]) => stem.startsWith(prefix))?.[1];
  if (stem.startsWith('mfa')) add(owners, file, '2fa');
  if (stem.startsWith('codexinstance')) add(owners, file, 'codex-instances');
  if (platform === 'codex') {
    const related = [...(owners.get(file) ?? [])].filter(p => wave(p) === 6 || p === 'settings');
    owners.set(file, new Set(related));
    if (!related.length || stem === 'codexservice.ts') add(owners, file, 'codex');
  } else if (platform && wave(platform) === 7) {
    const variants = { claude: ['claude-cli'], trae: ['trae-solo', 'trae-cn', 'trae-solo-cn'], qoder: ['qoder-cn'] };
    owners.set(file, new Set([platform, ...(variants[platform] ?? [])]));
  } else if (platform && !owners.has(file)) add(owners, file, platform);
}
function pagesFor(files) {
  const names = unique(files.flatMap(file => [...(owners.get(file) ?? [])]));
  return names.length ? names : ['unknown'];
}

const handler = rust.texts.get('src-tauri/src/lib.rs').match(/tauri::generate_handler!\[([\s\S]*?)\];/)[1];
const registered = new Set(matches(handler, /^\s*(?:\w+::)+(\w+)\s*,/gm));
const direct = new Map(), indirect = new Map(), icons = new Map();
const emits = new Map(), listens = new Map(), singleLine = new Set(), literals = new Set();
const instanceFactory = 'src/services/platform/createPlatformInstanceService.ts';
const suffixes = matches(ts.texts.get(instanceFactory), /invoke\(commandFor\(prefix,\s*['"](\w+)['"]/g);
const eventConstants = { 'TauriEvent.WINDOW_RESIZED': 'tauri://resize', 'TauriEvent.WINDOW_FOCUS': 'tauri://focus' };

for (const [file, text] of ts.texts) {
  for (const block of matches(text, /import\s*\{([^{}]*)\}\s*from\s*['"]lucide-react['"]/g)) {
    for (const item of block.split(',')) {
      const name = item.trim().split(/\s+/)[0];
      if (name && !['type', 'LucideIcon', 'LucideProps'].includes(name)) add(icons, name, file);
    }
  }
  for (const prefix of matches(text, /createPlatformInstanceService\(['"](\w*)['"]\)/g)) {
    for (const suffix of suffixes) add(indirect, prefix ? prefix + '_' + suffix : suffix, file);
  }
  // Stop at the first argument. Allow nested generic types including object fields.
  const calls = /\b(invoke|listen|listenSafely|subscribeTauriEvent|invokeAccounts?|boundedInvoke|call|addListener)\s*(?:<(?:import\([^)]+\))?[^()]{1,600}?>\s*)?\(\s*(['"`][\w:/.-]+['"`]|[\w.]+)\s*(?=[,)])/g;
  function listenAt(expr, index) {
    const name = eventConstants[expr] ?? ts.resolve(file, expr);
    if (name) add(listens, name, file + ':' + lineAt(text, index));
    else console.warn('Chưa giải được sự kiện', file, expr);
  }
  for (const match of text.matchAll(calls)) {
    const [, fn, expr] = match;
    if (fn === 'invoke') {
      if (/^['"`]/.test(expr)) add(direct, ts.resolve(file, expr), file);
    } else if (/^(?:invokeAccounts?|boundedInvoke|call)$/.test(fn)) {
      if (/^['"]/.test(expr) && /\binvoke<\w+(?:\[\])?>\(command,/.test(text)) {
        add(indirect, ts.resolve(file, expr), file);
      }
    } else if (fn === 'addListener') {
      if (file.endsWith('/useFloatingCardAppearance.ts')) listenAt(expr, match.index);
    } else if (expr === 'autoCheckinBinding.changedEvent') {
      for (const key of matches(text, /changedEvent:\s*(?:\w+\.)?(\w+_CONFIG_CHANGED_EVENT)/g)) listenAt(key, match.index);
    } else if (!['event', 'eventName', 'changedEvent'].includes(expr)) listenAt(expr, match.index);
  }
  for (const match of text.matchAll(/\buseLocalHistory\([^,]+,\s*(\w+_EVENT|['"][\w:/.-]+['"])/g)) {
    listenAt(match[1], match.index);
  }
}

const historyEvents = new Set();
for (const [file, text] of rust.texts) {
  for (const arg of matches(text, /\bemit_history_event\((".*?"|\w+),/g)) historyEvents.add(rust.resolve(file, arg));
}
const commands = [];
for (const [rustFile, text] of rust.texts) {
  const attrs = /#\[tauri::command[^\]]*\]\s*[^;{]*?\bfn\s+(\w+)\s*\(([^)]*)\)/g;
  for (const match of text.matchAll(attrs)) {
    const [, name, args] = match;
    const params = unique(matches(args, /\b(AppHandle|State|Window|WebviewWindow)\b/g));
    const callers = [...(direct.get(name) ?? [])];
    const inferredCallers = [...(indirect.get(name) ?? [])];
    commands.push({ name, rustFile, line: lineAt(text, match.index), params,
      registered: registered.has(name), callers, inferredCallers, pages: pagesFor([...callers, ...inferredCallers]) });
  }
  const pattern = /(?:\.emit(?:_to)?|Emitter::emit)\(\s*/g;
  for (const match of text.matchAll(pattern)) {
    let args = text.slice(match.index + match[0].length, match.index + 300);
    if (/emit_to|Emitter::/.test(match[0])) args = args.replace(/^[^,]+,\s*/, '');
    const expr = args.match(/^("[^"]+"|[\w:]+)\s*,/)?.[1];
    // client_initialization has its own one-argument phase method named emit.
    if (!expr) continue;
    if (expr.startsWith('"')) literals.add(expr);
    if (expr.startsWith('"') && /^\.emit\([^\n]*$/.test(match[0])) singleLine.add(expr);
    const names = expr === 'event' ? historyEvents : [rust.resolve(rustFile, expr)];
    for (const name of names) {
      if (name) add(emits, name, rustFile + ':' + lineAt(text, match.index));
      else console.warn('Chưa giải được sự kiện', rustFile, expr);
    }
  }
}
commands.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const events = unique([...emits.keys(), ...listens.keys()]).map(name => {
  const emit = [...(emits.get(name) ?? [])], listen = [...(listens.get(name) ?? [])];
  return { name, emit, listen, pages: pagesFor(listen.map(site => site.split(':')[0])) };
});
for (const page of pages) {
  page.commandCount = commands.filter(command => command.pages.includes(page.name)).length;
  page.directCommandCount = commands.filter(command => command.callers.includes(page.file)).length;
}

const storage = new Map();
const durableFile = 'src/utils/durableUiSettings.ts';
const durable = ts.texts.get(durableFile);
const fixed = durable.match(/const settings = \{([\s\S]*?)\n\} satisfies/)[1];
const mirrored = new Set();
for (const m of fixed.matchAll(/^  ('[^']+'|\[\w+\]|\w+):/gm)) {
  const expr = m[1];
  const key = /^\w+$/.test(expr) ? expr : ts.resolve(durableFile, expr.replace(/[[\]]/g, ''));
  if (!key) throw new Error('Không đọc được khóa ' + expr);
  mirrored.add(key);
  add(storage, key, durableFile);
}
const patterns = matches(durable, /\/(\^agtools\\\.[^/]+\$)\//g).map(pattern => new RegExp(pattern));
const prefixesForBrowser = ['CODEX_ACCOUNT_BROWSER_PREFIX', 'AUTHORIZATION_BROWSER_PREFIX']
  .map(key => ts.resolve(durableFile, key));
function isMirrored(key) {
  return mirrored.has(key) || key === 'codex-image-account-picker-page-size'
    || patterns.some(re => re.test(key))
    || prefixesForBrowser.some(prefix => key.startsWith(prefix) && key.length > prefix.length);
}

for (const [file, text] of ts.texts) {
  function record(expr) {
    const key = ts.resolve(file, expr);
    if (key) {
      add(storage, key, file);
      if (key.includes('${STORAGE_PROFILE_SUFFIX}')) add(storage, key.split('$')[0], file);
    } else if (/^[A-Z_]+$/.test(expr)) throw new Error('Không đọc được khóa ' + file + ' ' + expr);
  }
  // Also cover the localStorage adapters in durableUiSettings and launch preview.
  for (const expr of matches(text, /\b(?:localStorage|storage|store)\??\.(?:get|set|remove)Item\(\s*(['"][^'"]+['"]|\w+)\s*[,)]/g)) record(expr);
  // knownKeys also discovers these durable preferences during legacy hydration.
  for (const key of matches(text, /['"](agtools\.[\w.-]+|codex-image-account-picker-page-size)['"]/g)) {
    if (isMirrored(key)) add(storage, key, file);
  }
  if (text.includes('createProviderAccountStore')) {
    for (const expr of matches(text, /(?:createProviderAccountStore<\w+>\(|currentAccountIdKey:)\s*([^,\s]+)/g)) record(expr);
  }
  if (text.includes('createInstanceStore')) {
    for (const key of matches(text, /['"](agtools\.[\w.-]*instances\.cache)['"]/g)) add(storage, key, file);
  }
  if (file.endsWith('/useAccountStore.ts')) record('ACCOUNTS_STORE_KEY');
  if (file.endsWith('/useAppPreloadStore.ts')) {
    for (const key of quoted(text.match(/const LEGACY_KEYS = \[([^\]]+)\]/)[1])) add(storage, key, file);
    for (const name of quoted(text.match(/type PersistedSliceName =([^;]+);/)[1])) {
      add(storage, ts.resolve(file, 'SLICE_KEY_PREFIX') + name, file);
    }
  }
  if (file.endsWith('/codexResetCreditLoader.ts')) add(storage, ts.resolve(file, 'PREFIX') + '{id}', file);
  if (file.endsWith('/mfaVault.ts')) {
    for (const key of matches(text, /const (\w+_STORAGE_KEY_\w+)\s*=/g)) record(key);
  }
  if (file.endsWith('/userMemory.ts')) {
    for (const block of matches(text, /const LOCAL_STORAGE_\w+:[^=]+=\s*\{([\s\S]*?)\n\};/g)) {
      for (const key of quoted(block)) add(storage, key, file);
    }
  }
  if (file === durableFile) {
    for (const key of matches(text, /^  '[^']+': '(accountsSort\w+)',/gm)) add(storage, key, file);
    for (const key of quoted(text.match(/function knownKeys[\s\S]*?\n\}/)[0])) add(storage, key, file);
  }
}
const storageKeys = unique(storage.keys()).map(key => ({ key, mirrored: isMirrored(key), files: [...storage.get(key)] }));
const iconRows = unique(icons.keys()).map(name => ({ name, fileCount: icons.get(name).size }));
function countLeaves(value) {
  if (!value || typeof value !== 'object') return 1;
  return Object.values(value).reduce((n, child) => n + countLeaves(child), 0);
}
const locales = files('src/locales', /\.json$/).map(file => ({ file, keyCount: countLeaves(JSON.parse(read(file))) }));

const outputs = new Map();
for (const [name, data] of Object.entries({ commands, events, pages, 'storage-keys': storageKeys,
  'i18n-keys': locales, icons: iconRows })) {
  outputs.set('inventory/' + name + '.json', JSON.stringify(data, null, 2));
}

const rows = [
  ...commands.map(c => ({ ...c, kind: 'Lệnh',
    source: c.callers.length ? 'Gọi từ `' + c.callers[0] + '`'
      : c.inferredCallers.length ? 'Qua `' + c.inferredCallers[0] + '`'
      : 'Chưa rõ nơi gọi · `' + c.rustFile + ':' + c.line + '`' })),
  ...events.map(e => ({ ...e, kind: 'Sự kiện',
    source: e.listen.length ? 'Nghe tại `' + e.listen[0] + '`' : 'Phát tại `' + e.emit[0] + '`' })),
];
const system = /^(?:online[-_]update|update:|window:|tray:|main-window-|tauri:|notification:|open_external|restart_app)/;
for (const [i, group] of waveNames.entries()) {
  const number = i + 4;
  const lines = ['# Đối chiếu đợt ' + group.replace('-', ' · '), ''];
  let index = 0;
  function section(title, items) {
    lines.push('## ' + title, '',
      '| # | Trang/Lệnh/Sự kiện | Hành vi cũ (React) | Bản GPUI | Test tự động | Test tay | Trạng thái |',
      '|---|---|---|---|---|---|---|');
    for (const item of items) {
      const targets = item.pages.filter(p => p !== 'unknown' && wave(p) === number);
      const label = targets.length ? targets.join(', ') + ' · ' : '';
      lines.push('| ' + (++index) + ' | ' + label + item.kind + ' `' + item.name + '` | ' + item.source + ' | | | | ⬜ |');
    }
    lines.push('');
  }
  if (number === 9) {
    section('Tích hợp hệ thống và cập nhật', rows.filter(r => (system.test(r.name) || r.rustFile?.endsWith('/update.rs')) && !r.pages.includes('unknown')));
    section('Chưa phân loại', rows.filter(r => r.pages.includes('unknown')));
  } else {
    section('Lệnh và sự kiện', rows.filter(r =>
      r.pages.some(p => p !== 'unknown' && wave(p) === number)
      || (number === 4 && /floating[_-]card/.test(r.name))
      || (number === 8 && /^(announcement_|in-app-terminal:|in_app_terminal_)/.test(r.name))));
  }
  outputs.set('parity/wave-' + group + '.md', lines.join('\n'));
}

const unknown = commands.filter(c => c.pages.includes('unknown')).length;
const commandNames = new Set(commands.map(c => c.name));
const missing = unique([...direct.keys()].filter(name => !commandNames.has(name)));
const stats = [
  ['Khai báo `#[tauri::command]`', commands.length],
  ['Tên trong generate_handler! (kể cả cfg)', registered.size],
  ['Tên invoke với kiểu đơn giản, chuỗi ngay sau dấu mở ngoặc', unique([...ts.texts.values()].flatMap(t =>
    matches(t, /\binvoke(?:<[^>\n]+>)?\(['"](\w+)['"]/g))).length],
  ['Tên invoke trực tiếp trong TS/TSX', direct.size],
  ['Lệnh Rust có nơi gọi trực tiếp hoặc suy ra', commands.filter(c => c.callers.length || c.inferredCallers.length).length],
  ['Lệnh chưa gán được trang', unknown],
  ['Mẫu hẹp `.emit("…"` không xét tham số, chỉ chữ, số, _, : và -', unique([...rust.texts.values()].flatMap(t =>
    matches(t, /\.emit\("([\w:-]+)"/g))).length],
  ['Tên phát viết cùng dòng với `.emit(`', singleLine.size],
  ['Tên phát ghi trực tiếp, kể cả nhiều dòng và emit_to', literals.size],
  ['Tên phát từ Rust, kể cả hằng và hàm chuyển tiếp', emits.size],
  ['Tên lắng nghe trong TS/TSX', listens.size], ['Tổng tên sự kiện không trùng', events.length],
  ['Trang trong kiểu Page', pages.length], ['Khóa localStorage và tùy chọn bền vững', storageKeys.length],
  ['Khóa được mirror cùng tên', storageKeys.filter(row => row.mirrored).length],
  ['Biểu tượng lucide-react', icons.size],
  ...locales.map(row => [row.file + ' (khóa lá)', row.keyCount]),
];
outputs.set('inventory/SUMMARY.md', [
  '# Kiểm kê Tauri và React', '', '| Hạng mục | Số lượng |', '|---|---:|',
  ...stats.map(([label, count]) => '| ' + label + ' | ' + count + ' |'), '',
  '## Cách đọc', '',
  '- `line` trỏ tới thuộc tính lệnh Rust. `params` liệt kê các kiểu tham số Tauri. `callers` chỉ tính tên viết trực tiếp trong `invoke`. `inferredCallers` bổ sung nơi dùng hàm bọc và nơi tạo dịch vụ instance theo tiền tố.',
  '- Tên gọi trực tiếp chưa thấy khai báo Rust trong src-tauri/src: ' + (missing.join(', ') || 'không có') + '.',
  '- `pages` suy theo đường dẫn, tên tệp và trang nhập gần nhất. `accounts` dùng chung AccountsPage với `overview`, `codex-instances` nằm trong CodexAccountsView. `unknown` gồm cả mã toàn ứng dụng và lệnh chưa có nơi gọi rõ ràng.',
  '- `commandCount` đếm tên lệnh Rust phân cho trang, `directCommandCount` chỉ đếm tên gọi trực tiếp trong tệp chính. Store và hook lấy từ tệp chính. Một mục dùng chung xuất hiện một lần trong mỗi đợt liên quan.',
  '- `emit` và `listen` lưu vị trí tệp:dòng. Tên chỉ có ở một phía vẫn được giữ. Phân tích tĩnh có thể thiếu tên ghép lúc chạy hoặc gán thừa do dùng chung module.',
  '- `mirrored` đối chiếu khóa với settings và quy tắc settingFor. Khóa cũ đổi tên khi di chuyển không tính là mirror cùng tên. `{id}` và `${STORAGE_PROFILE_SUFFIX}` là phần động. Không đọc giá trị người dùng.',
  '- vi.json và các phần nạp theo nhu cầu được đếm riêng, không cộng trùng. Biểu tượng tính theo tên xuất trước khi đặt bí danh, mỗi tệp tính một lần.',
].join('\n'));

for (const [relative, contents] of outputs) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents.trimEnd() + '\n', 'utf8');
  console.log(file);
}
