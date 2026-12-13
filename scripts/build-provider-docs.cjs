#!/usr/bin/env node
'use strict';

/**
 * Generates Documentation Center bundle (`docs.bundle.json`) for the `ai-providers` plugin
 * directly from `providers.registry.json` + verified Wave-1 technical guides (Section 9).
 *
 * Zero npm dependencies; compiles minimal Markdown into safe allowlisted HTML.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY_JSON = path.join(ROOT, 'packages', 'amd-antigravity-runtime', 'src', 'main', 'gemini', 'providers.registry.json');
const OUT_DOCS_JSON = path.join(ROOT, 'packages', 'amd-antigravity-plugins', 'plugins', 'ai-providers', 'docs.bundle.json');

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'section';
}

function renderInline(md) {
  let s = escapeHtml(md);
  // Inline code
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Bold
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Links (https only -> safe external anchor)
  s = s.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return s;
}

/** Minimal safe Markdown -> HTML compiler (allowlist tags only, extracts h2/h3 TOC). */
function compileMarkdown(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const toc = [];
  let inList = false;
  let inTable = false;
  let tableHeaderDone = false;

  const closeList = () => {
    if (inList) {
      html.push('</ul>');
      inList = false;
    }
  };
  const closeTable = () => {
    if (inTable) {
      html.push('</tbody></table></div>');
      inTable = false;
      tableHeaderDone = false;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      closeList();
      closeTable();
      continue;
    }

    const h2 = /^##\s+(.+)$/.exec(trimmed);
    if (h2) {
      closeList();
      closeTable();
      const title = h2[1].trim();
      const id = slugify(title);
      toc.push({ id, title, level: 2 });
      html.push(`<h2 id="${id}">${renderInline(title)}</h2>`);
      continue;
    }

    const h3 = /^###\s+(.+)$/.exec(trimmed);
    if (h3) {
      closeList();
      closeTable();
      const title = h3[1].trim();
      const id = slugify(title);
      toc.push({ id, title, level: 3 });
      html.push(`<h3 id="${id}">${renderInline(title)}</h3>`);
      continue;
    }

    if (trimmed.startsWith('> ')) {
      closeList();
      closeTable();
      html.push(`<blockquote>${renderInline(trimmed.slice(2))}</blockquote>`);
      continue;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      closeList();
      const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      if (!inTable) {
        inTable = true;
        tableHeaderDone = false;
        html.push('<div class="amd-prov-table-wrap"><table><thead><tr>' + cells.map((c) => `<th>${renderInline(c)}</th>`).join('') + '</tr></thead><tbody>');
        tableHeaderDone = true;
      } else {
        html.push('<tr>' + cells.map((c) => `<td>${renderInline(c)}</td>`).join('') + '</tr>');
      }
      continue;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      closeTable();
      if (!inList) {
        html.push('<ul>');
        inList = true;
      }
      html.push(`<li>${renderInline(trimmed.slice(2))}</li>`);
      continue;
    }

    closeList();
    closeTable();
    html.push(`<p>${renderInline(trimmed)}</p>`);
  }

  closeList();
  closeTable();
  return { html: html.join('\n'), toc };
}

function makeCodeSamples(baseUrl, modelExample, extraHeaders = {}) {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const extraCurl = Object.entries(extraHeaders)
    .map(([k, v]) => ` \\\n  -H "${k}: ${v}"`)
    .join('');
  const extraPy = Object.keys(extraHeaders).length > 0
    ? `, default_headers=${JSON.stringify(extraHeaders)}`
    : '';
  const extraJs = Object.keys(extraHeaders).length > 0
    ? `, defaultHeaders: ${JSON.stringify(extraHeaders)}`
    : '';

  return {
    curl: `curl ${cleanBase}/chat/completions \\\n  -H "Authorization: Bearer $API_KEY" \\\n  -H "Content-Type: application/json"${extraCurl} \\\n  -d '{"model":"${modelExample}","messages":[{"role":"user","content":"Xin chào!"}]}'`,
    python: `from openai import OpenAI\n\nclient = OpenAI(\n    api_key="YOUR_API_KEY",\n    base_url="${cleanBase}"${extraPy}\n)\nresp = client.chat.completions.create(\n    model="${modelExample}",\n    messages=[{"role": "user", "content": "Xin chào!"}]\n)\nprint(resp.choices[0].message.content)`,
    javascript: `import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.API_KEY,\n  baseURL: "${cleanBase}"${extraJs}\n});\nconst resp = await client.chat.completions.create({\n  model: "${modelExample}",\n  messages: [{ role: "user", content: "Xin chào!" }]\n});\nconsole.log(resp.choices[0].message.content);`
  };
}

const SAMPLE_MODEL = {
  groq: 'llama-3.3-70b-versatile',
  openai: 'gpt-4.1',
  xai: 'grok-3',
  mistral: 'mistral-large-latest',
  deepseek: 'deepseek-reasoner',
  openrouter: 'openai/gpt-4.1',
  cerebras: 'llama-3.3-70b',
  together: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
  fireworks: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
  deepinfra: 'meta-llama/Llama-3.3-70B-Instruct',
  sambanova: 'Meta-Llama-3.3-70B-Instruct',
  huggingface: 'Qwen/Qwen2.5-72B-Instruct:cheapest',
  nvidia: 'meta/llama-3.3-70b-instruct',
  qwen: 'qwen-plus',
  moonshot: 'kimi-k2-0905-preview',
  zai: 'glm-4.5',
  minimax: 'MiniMax-M1',
  cohere: 'command-a-03-2025',
  perplexity: 'sonar',
  github: 'openai/gpt-4.1',
  azure_openai: 'my-gpt41-deployment',
  ollama: 'qwen3:8b',
  lmstudio: 'qwen2.5-coder-7b-instruct',
  amdplus_gateway: 'gpt-4.1'
};

function buildPage(group, id, title, markdown, options = {}) {
  const compiled = compileMarkdown(markdown);
  return {
    id,
    group,
    title,
    ...(options.presetId ? { presetId: options.presetId } : {}),
    ...(options.codeSamples ? { codeSamples: options.codeSamples } : {}),
    html: compiled.html,
    toc: compiled.toc
  };
}

function main() {
  const reg = JSON.parse(fs.readFileSync(REGISTRY_JSON, 'utf8'));
  const allPresets = (reg.presets || []).filter((p) => p.id !== 'custom');
  const wave1 = allPresets.filter((p) => p.wave === 1);
  const wave2 = allPresets.filter((p) => p.wave === 2);
  const wave3 = allPresets.filter((p) => p.wave === 3);

  const pages = [];

  // 1. Bắt đầu
  pages.push(
    buildPage(
      'Bắt đầu',
      'overview',
      'Tổng quan',
      `## Đa nhà cung cấp AI cho Antigravity (Đầy đủ Đợt 1 – 2 – 3)
AMD+ Engine cho phép bạn cắm trực tiếp khóa API cá nhân (BYOK) của **${allPresets.length} nhà cung cấp AI đã kiểm chứng** (Đợt 1: Groq, OpenAI, xAI, Mistral AI, DeepSeek, OpenRouter, Cerebras · Đợt 2: Together, Fireworks, DeepInfra, SambaNova, Hugging Face, NVIDIA, Qwen, Moonshot/Kimi, Z.ai, MiniMax, Cohere, Perplexity, GitHub Models · Đợt 3: Azure OpenAI v1, Ollama, LM Studio, AMD+ Gateway) cùng bất kỳ endpoint **OpenAI-Compatible** tùy chỉnh nào.

## Nguyên lý hoạt động
- Bộ chuyển dịch loopback HTTPS (\`127.0.0.1\`) chạy trong main process của Antigravity.
- Gemini và Claude gốc vẫn đi qua đường gốc của Antigravity **nguyên từng byte** khi phiên không có lượt từ model ngoài.
- Hỗ trợ cả **Chat Completions** lẫn **Responses API** (\`/responses\` cho OpenAI & xAI) và đổi model qua lại giữa các hãng ngay trong **cùng một phiên chat**.

## Bảo vệ khóa API
- Toàn bộ khóa API được mã hóa bằng **Windows DPAPI** (\`electron.safeStorage\`).
- Renderer không bao giờ đọc lại được khóa thô, chỉ nhận 4 ký tự cuối để hiển thị.`
    ),
    buildPage(
      'Bắt đầu',
      'quickstart',
      'Bắt đầu nhanh',
      `## Thêm khóa API trong 3 bước
- Mở **Cài đặt → Mô hình → Khóa API** (hoặc mục **Nhà cung cấp AI → Khóa API**).
- Chọn nhà cung cấp thuộc Đợt 1, Đợt 2 hoặc Đợt 3, chọn vùng (nếu có) và dán khóa API — với **Ollama / LM Studio** không cần khóa.
- Hệ thống tự động kiểm tra \`GET /models\` (hoặc \`/catalog/models\`, \`/api/v1/models\`), chạy ping chat 1 token, tải danh sách model chat hỗ trợ và hiện ngay trong Model Picker.

## Chuyển đổi model tức thì
- Chọn trực tiếp model từ Model Picker ở khung chat Antigravity kèm logo màu chính thức và mức suy luận phù hợp.
- Nếu chọn một model không có trong 99 khe cố định, hệ thống tự định tuyến qua khe động \`M1550\`.`,
      { codeSamples: makeCodeSamples('https://api.groq.com/openai/v1', 'llama-3.3-70b-versatile') }
    ),
    buildPage(
      'Bắt đầu',
      'models-table',
      'Bảng 24 nhà cung cấp (Đợt 1–3)',
      `## Đợt 1 — 7 hãng phổ biến (${reg.verifiedAt})
| ID | Nhà cung cấp | Base URL | Hạn mức | Suy luận |
|---|---|---|---|---|
${wave1.map((p) => `| \`${p.id}\` | **${p.label}** | \`${p.baseUrl}\` | \`${p.rateLimit.style}\` | \`${p.quirks.reasoning.param}\` |`).join('\n')}

## Đợt 2 — 13 hãng Cloud & Khu vực
| ID | Nhà cung cấp | Base URL mặc định | Vùng | Suy luận |
|---|---|---|---|---|
${wave2.map((p) => `| \`${p.id}\` | **${p.label}** | \`${p.baseUrl}\` | ${Array.isArray(p.regions) ? `${p.regions.length} vùng` : 'Mặc định'} | \`${p.quirks.reasoning.param}\` |`).join('\n')}

## Đợt 3 — 4 nền tảng Cục bộ & Doanh nghiệp
| ID | Nhà cung cấp | Base URL mặc định | Xác thực | Ghi chú |
|---|---|---|---|---|
${wave3.map((p) => `| \`${p.id}\` | **${p.label}** | \`${p.baseUrl}\` | \`${p.auth.style}\` | ${p.agentReady ? 'Sẵn sàng Agent' : 'Chỉ chat'} |`).join('\n')}

## Lưu ý lọc model
- Tự động loại bỏ model không phải chat (Whisper, TTS, Embeddings, Image/Video, Guard/Moderation).
- Model trên bên trung gian (như OpenRouter, Together, GitHub Models) trùng với **Gemini** hoặc **Claude** gốc được ẩn mặc định (có công tắc bật lại trong cài đặt nhà cung cấp).`
    ),
    buildPage(
      'Bắt đầu',
      'rate-limits-errors',
      'Giới hạn tốc độ & Mã lỗi',
      `## 4 kiểu hiển thị hạn mức
- \`groq_day\`: Requests theo **ngày (RPD)**, Tokens theo **phút (TPM)** (theo tài liệu Groq).
- \`openai_headers\`: Đọc \`x-ratelimit-*\` và hiển thị **đúng chuỗi reset** từ header trả về.
- \`openrouter_key\`: Đọc credit còn lại & chu kỳ reset từ \`GET /api/v1/key\`.
- \`none\`: Đếm request & token cục bộ hôm nay (tự nâng lên \`openai_headers\` nếu phát hiện header \`x-ratelimit-*\`).

## Xử lý mã lỗi tự động
- **401 / 403**: Khóa không hợp lệ hoặc hết quyền — hiện link trang tạo key chính thức.
- **404**: Sai Base URL hoặc endpoint \`/models\`.
- **413 / 400 (quá dài)**: Tự động rút gọn ngữ cảnh bằng ContextBridge, lưu ngân sách token đã học và thử lại.
- **429 / 503**: Tự thử lại tối đa 2 lần theo \`Retry-After\`; bấm Dừng sẽ hủy ngay request upstream.`
    )
  );

  // 2. Nhà cung cấp (auto-generated per Wave 1-3 preset from registry)
  for (const p of allPresets) {
    const docsLinks = (p.docs || []).map((u) => `- [${u}](${u})`).join('\n') || '- Sử dụng tài liệu nội bộ AMD+';
    const efforts = (p.quirks.reasoning.supportedEfforts || []).join(', ') || 'Tự phát hiện lúc chạy';
    const keysLine = p.keyHint.keysUrl ? `[${p.keyHint.keysUrl}](${p.keyHint.keysUrl})` : 'Không cần khóa hoặc dùng khóa nội bộ';
    const regionsSection = Array.isArray(p.regions) && p.regions.length > 0
      ? `\n## Danh sách vùng khả dụng\n| Mã vùng | Tên vùng | Base URL |\n|---|---|---|\n${p.regions.map((r) => `| \`${r.id}\` | ${r.label} | \`${r.baseUrl}\` |`).join('\n')}\n`
      : '';
    const modelsEndpointLabel = p.endpoints.modelsOriginPath
      ? `${p.endpoints.modelsOriginPath} (gốc origin)`
      : p.endpoints.models;
    pages.push(
      buildPage(
        'Nhà cung cấp',
        `provider-${p.id}`,
        p.label,
        `## Thông số kỹ thuật đã kiểm (${p.verifiedAt} · Đợt ${p.wave})
| Thuộc tính | Giá trị |
|---|---|
| Mã preset | \`${p.id}\` |
| Base URL mặc định | \`${p.baseUrl}\` |
| Kiểu xác thực | \`${p.auth.style}\` |
| Endpoint Models | \`${modelsEndpointLabel}\` |
| Endpoint Chat | \`${p.endpoints.chat}\`${p.endpoints.responses ? ` · Responses: \`${p.endpoints.responses}\`` : ''} |
| Trường giới hạn output | \`${p.quirks.maxTokensField}\` |
| Kiểu hạn mức | \`${p.rateLimit.style}\` |
| Tham số suy luận | \`${p.quirks.reasoning.param}\` (${efforts}) |
| Replay reasoning | \`${p.quirks.replayReasoning}\` |
| Sẵn sàng Agent | ${p.agentReady ? 'Có' : 'Chỉ chat'} |
| Lấy khóa API | ${keysLine} |
${regionsSection}
## Lưu ý đặc thù
> ${p.notes}

## Tài liệu chính thức
${docsLinks}`,
        {
          presetId: p.id,
          codeSamples: makeCodeSamples(p.baseUrl, SAMPLE_MODEL[p.id] || 'model-id', p.extraHeaders)
        }
      )
    );
  }

  // 3. Tính năng
  pages.push(
    buildPage(
      'Tính năng',
      'session-continuity',
      'Đổi model giữa phiên chat',
      `## Giữ nguyên phiên khi đổi model
Bạn có thể bắt đầu phiên bằng **Groq** (đọc mã nguồn), chuyển sang **OpenAI** (lập kế hoạch), rồi chuyển sang **Gemini gốc** (gọi tool sửa tệp) trong **cùng một phiên chat**.

## 4 cơ chế bảo vệ phiên
- **Đánh dấu nguồn tool call**: Mọi tool call do model ngoài sinh đều mang tiền tố \`call_amd_<instance>_<id>\`.
- **Cầu nối thoughtSignature cho Gemini 3+**: Khi chuyển từ model ngoài về Gemini gốc, chỉ những phần \`functionCall\` mang tiền tố \`call_amd_\` thiếu \`thoughtSignature\` mới được gắn \`skip_thought_signature_validator\`. Nếu Cloud Code từ chối (400), Phương án B tự chuyển các lượt ngoài đó thành tóm tắt văn bản ở bản gửi đi mà không sửa lịch sử khung chat.
- **ReasoningLedger**: Lưu \`reasoning_content\` (DeepSeek) và \`reasoning_details\` (OpenRouter) vào \`byok-session-ledger.jsonl\` (TTL 7 ngày, tối đa 50 MB) để gắn lại đúng yêu cầu từng hãng.
- **ContextBridge**: Khi chuyển từ model context lớn (vd Gemini 1M) sang model nhỏ hơn, tự giữ system prompt + tin nhắn đầu tiên + 6 lượt gần nhất mà không tách cặp \`functionCall\`/\`functionResponse\`.`
    ),
    buildPage(
      'Tính năng',
      'capabilities-and-slots',
      'Nhận diện khả năng, Ghim & 99 khe',
      `## 4 tầng nhận diện khả năng
- **T1**: Kết quả **Kiểm tra sâu** (probe <= 16 token/lần) & học lỗi 400/413 lúc chạy, lưu cache 14 ngày trong \`model-capabilities.json\`.
- **T2**: Siêu dữ liệu từ \`/models\` (hoặc \`/v1/language-models\` với xAI).
- **T3**: Bảng đặc tả tĩnh đã đối chiếu tài liệu chính thức.
- **T4**: Đoán theo tên model (hiện tooltip **Chưa kiểm tra**).

## Giới hạn 99 khe Antigravity
- Mỗi nhà cung cấp mặc định nhận tối đa **8 model xếp hạng cao nhất** cộng toàn bộ model được **Ghim**.
- Vượt 99 khe ưu tiên: **Ghim → Dùng gần đây → Xếp hạng**. Model ngoài 99 khe vẫn chọn được qua router động \`M1550\`.`
    )
  );

  // 4. Hướng dẫn
  pages.push(
    buildPage(
      'Hướng dẫn',
      'local-models-ollama-lmstudio',
      'Model cục bộ (Ollama & LM Studio)',
      `## Chạy hoàn toàn ngoại tuyến không cần khóa API
- **Ollama**: Cài Ollama và kéo model (vd \`ollama pull qwen3:8b\`). Thêm preset **Ollama (Cục bộ)** (\`http://localhost:11434/v1\`), nhấn **Kết nối & Tải mô hình**. Hệ thống tự gọi \`POST /api/show\` để đọc chính xác hỗ trợ Tools, Vision, Thinking và Context Window.
- **LM Studio**: Bật Local Server trong LM Studio (>= 0.4.0) ở cổng \`1234\`. Thêm preset **LM Studio (Cục bộ)** (\`http://localhost:1234/v1\`). Hệ thống đọc metadata từ \`GET /api/v1/models\` và tự dự phòng sang \`/v1/models\`.`
    ),
    buildPage(
      'Hướng dẫn',
      'azure-and-amdplus-gateway',
      'Azure OpenAI v1 & AMD+ Gateway',
      `## Azure OpenAI / AI Foundry (API v1)
- Chọn vùng \`*.openai.azure.com\` hoặc \`*.services.ai.azure.com\`, sau đó thay \`{resource}\` trong Base URL bằng tên resource thực tế của bạn.
- API v1 **không sử dụng** tham số \`api-version\` (hệ thống tự bỏ nếu dán nhầm). Tên model chính là tên deployment bạn đã tạo trên Azure.

## AMD+ Gateway (Local Access)
- Bật **Dịch vụ API cục bộ** trong ứng dụng AMD+ và sao chép cổng (vd \`http://127.0.0.1:8317/v1\`) cùng API key vào preset **AMD+ Gateway** để chia sẻ lại toàn bộ tài khoản đã cấu hình trong AMD+.`
    ),
    buildPage(
      'Hướng dẫn',
      'responses-api-mode',
      'Chế độ Responses API (OpenAI & xAI)',
      `## Khi nào nên bật Responses API
- **xAI** đã đánh dấu Chat Completions là deprecated và không mang được reasoning mã hóa giữa các lượt tool; bật công tắc **Responses API** trên thẻ xAI để gửi qua \`POST /responses\` và lưu \`encrypted_content\` trong \`ReasoningLedger\`.
- **OpenAI** cũng hỗ trợ chuyển đổi linh hoạt giữa **Chat Completions** (mặc định, tương thích ngược 100%) và **Responses API** ngay trên thẻ cấu hình.
- Nếu endpoint trả về 404/405, proxy tự động hạ cấp an toàn về \`/chat/completions\`.`
    ),
    buildPage(
      'Hướng dẫn',
      'custom-providers-icons',
      'Nhà cung cấp tùy chỉnh & Icon',
      `## Thêm nhà cung cấp OpenAI-Compatible tùy chỉnh
- Vào **Nhà cung cấp AI → Khóa API → Thêm nhà cung cấp tùy chỉnh**, nhập tên, Base URL và khóa API.
- Hệ thống tự động loại bỏ \`/chat/completions\` hoặc \`/models\` thừa ở cuối URL và cảnh báo nếu URL trỏ tới Gemini/Claude gốc.

## Tự tải icon chính thức (bật mặc định)
- Chỉ chạy khi thêm hoặc sửa Base URL của nhà cung cấp tùy chỉnh.
- Tự tìm icon theo thứ tự: host của Base URL → domain gốc → \`www.\` + domain gốc, tách nền bằng thuật toán CIE Lab và cache 30 ngày.
- Bạn có thể nhấn **Đổi icon…** (chọn PNG/SVG/ICO cục bộ) hoặc **Dùng chữ cái** bất kỳ lúc nào.`
    )
  );

  // 5. Bảo mật & dữ liệu
  pages.push(
    buildPage(
      'Bảo mật & dữ liệu',
      'security-privacy',
      'DPAPI, Chứng chỉ & Ledger',
      `## Mã hóa khóa API (DPAPI)
- Khóa API được lưu tại \`%APPDATA%\\BetterGravity\\gemini\\key-vault.json\` dưới dạng \`enc:v1:<base64>\` mã hóa bởi \`electron.safeStorage\` (Windows DPAPI gắn với tài khoản Windows hiện tại).
- Khóa cũ dạng chữ thường trong \`storage.json\` được tự động chuyển vào KeyVault và chỉ xóa bản cũ sau khi ghi vault thành công.

## Chứng chỉ loopback & Nhật ký
- Proxy chỉ nghe trên \`127.0.0.1\`, không mở ra mạng ngoài.
- \`byok-session-ledger.jsonl\` chỉ lưu reasoning và ID tool call (TTL 7 ngày, tối đa 50 MB), có thể xóa ngay trong tab **Tổng quan**.
- Tự tải icon chỉ dùng HTTPS, không cookie, giới hạn 512 KB / 5 giây và **không bao giờ gửi kèm API key**.`
    )
  );

  // 6. Khắc phục sự cố
  pages.push(
    buildPage(
      'Khắc phục sự cố',
      'troubleshooting',
      'Khắc phục sự cố thường gặp',
      `## Đổi sang Gemini gốc bị lỗi 400 thought_signature
- Bảo đảm cờ **Cầu nối thoughtSignature** đang bật trong tab **Tổng quan**.
- Nếu máy chủ Cloud Code từ chối validator, bật **Phương án B (văn bản hóa lượt tool ngoài)** hoặc để hệ thống tự kích hoạt dự phòng.

## Đổi sang Claude gốc giữa vòng tool
- Claude gốc có thể yêu cầu khối thinking đồng nhất trong vòng tool. Khuyến nghị đổi sang Claude gốc sau khi lượt gọi tool hiện tại kết thúc.

## Khôi phục giao diện plugin cũ
- Tắt tiện ích **Nhà cung cấp AI** trong danh sách Plugin — tiện ích \`gemini-api-key\` cũ sẽ tự hoạt động lại bình thường mà không mất dữ liệu.`
    )
  );

  const bundle = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    verifiedAt: reg.verifiedAt,
    pages
  };
  fs.mkdirSync(path.dirname(OUT_DOCS_JSON), { recursive: true });
  fs.writeFileSync(OUT_DOCS_JSON, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');
  console.log(`[OK] Built ${pages.length} documentation pages -> ${path.relative(ROOT, OUT_DOCS_JSON)}`);
}

main();
