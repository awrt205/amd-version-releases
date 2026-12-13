'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const lucide = path.join(root, 'node_modules/lucide-react');
const sources = path.join(lucide, 'dist/esm/icons');
const ui = path.join(root, 'crates/amdpit-ui');
const icons = path.join(ui, 'assets/icons');
const inventory = JSON.parse(fs.readFileSync(path.join(root, 'docs/gpui-migration/inventory/icons.json'), 'utf8'));
const tags = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);

function kebab(name) {
  return name.replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([a-z])(\d)/g, '$1-$2').toLowerCase();
}

// Lucide ships aliases such as alert-circle.js -> circle-alert.js.
// Parse only the literal data. Never evaluate package code.
function readNodes(slug) {
  const seen = new Set();
  while (!seen.has(slug)) {
    seen.add(slug);
    const file = path.join(sources, slug + '.js');
    if (!fs.existsSync(file)) return null;
    const source = fs.readFileSync(file, 'utf8');
    const alias = source.match(/export\s*{\s*default\s*}\s*from\s*['"]\.\/([a-z0-9-]+)\.js['"]/);
    if (alias) {
      slug = alias[1];
      continue;
    }
    const data = source.match(/const __iconNode\s*=\s*(\[[\s\S]*?\]);/);
    if (!data) throw new Error('Missing __iconNode in ' + file);
    return JSON.parse(data[1].replace(/([{,]\s*)(\w+)\s*:/g, '$1"$2":'));
  }
  throw new Error('Circular icon alias: ' + slug);
}

function element([tag, attributes]) {
  if (!tags.has(tag)) throw new Error('Unexpected SVG element: ' + tag);
  const attrs = Object.entries(attributes).filter(([key]) => key !== 'key').map(([key, value]) => {
    const escaped = String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    // SVG coordinates such as x1 and y2 are already literal attribute names.
    return key + '="' + escaped + '"';
  });
  return '  <' + tag + ' ' + attrs.join(' ') + ' />';
}

function rust(entries) {
  return `// Tệp sinh tự động bằng scripts/gpui-migration/export-lucide-icons.cjs.
// Keep the variants, paths and embedded bytes in sync from a single list.
macro_rules! icons {
    ($($name:ident => $file:literal,)+) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        pub enum IconName {
            $($name,)+
        }

        impl IconName {
            /// Sorted by SVG path for asset lookup.
            pub const ALL: &'static [Self] = &[$(Self::$name,)+];

            pub fn path(&self) -> &'static str {
                match self {
                    $(Self::$name => concat!("icons/", $file),)+
                }
            }

            pub(crate) fn bytes(&self) -> &'static [u8] {
                match self {
                    $(Self::$name => include_bytes!(concat!("../assets/icons/", $file)),)+
                }
            }
        }
    };
}

icons! {
${entries.map(([file, name]) => '    ' + name + ' => "' + file + '",').join('\n')}
}
`;
}

fs.mkdirSync(icons, { recursive: true });
fs.copyFileSync(path.join(lucide, 'LICENSE'), path.join(icons, 'LICENSE-lucide.txt'));
const entries = new Map();
const missing = [];
for (const { name } of inventory) {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) throw new Error('Invalid name: ' + name);
  const slug = kebab(name);
  const nodes = readNodes(slug);
  if (!nodes) {
    missing.push(name);
    continue;
  }
  const file = slug + '.svg';
  if (entries.has(file)) throw new Error('Duplicate SVG: ' + file);
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">',
    ...nodes.map(element),
    '</svg>',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(icons, file), svg);
  entries.set(file, name);
}
console.log('Exported ' + entries.size + '/' + inventory.length + ' icons. Missing: ' + missing.length);
if (missing.length) console.log(missing.join(', '));
const sorted = [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
fs.writeFileSync(path.join(ui, 'src/icons.rs'), rust(sorted));
