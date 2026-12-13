import { useMemo, useState } from 'react';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  BookOpen,
  ClipboardCopy,
  ExternalLink,
  Play,
  Search,
} from 'lucide-react';
import {
  FCC_INTEGRATIONS,
  FCC_PROVIDERS,
  FCC_REASONING_EFFORTS,
  type FccProviderCategory,
} from '../../data/freeClaudeCatalog';

interface FreeClaudeGuideTabProps {
  serverUrl: string;
  onRunCommand: (title: string, command: string) => void;
  onNotify: (text: string) => void;
}

const TOC_ITEMS = [
  { id: 'fcc-guide-overview', label: '1. Tổng quan & Tính năng' },
  { id: 'fcc-guide-install', label: '2. Cài đặt nhanh (Win / Mac / Linux)' },
  { id: 'fcc-guide-quickstart', label: '3. Khởi động nhanh NVIDIA NIM' },
  { id: 'fcc-guide-harnesses', label: '4. Chạy 12 Coding Agents' },
  { id: 'fcc-guide-providers', label: '5. Danh mục 61 Providers' },
  { id: 'fcc-guide-local', label: '6. Provider Local (Ollama / LM Studio / llama.cpp)' },
  { id: 'fcc-guide-routing', label: '7. Định tuyến Tier, Fallback & Reasoning' },
  { id: 'fcc-guide-integrations', label: '8. Tích hợp VS Code / Claude Desktop / JetBrains' },
  { id: 'fcc-guide-api', label: '9. Gọi API trực tiếp (4 giao thức)' },
  { id: 'fcc-guide-phone', label: '10. Điều khiển qua Discord / Telegram & Voice' },
  { id: 'fcc-guide-manage', label: '11. Cập nhật, Gỡ cài đặt & fcc-doctor' },
];

export function FreeClaudeGuideTab({
  serverUrl,
  onRunCommand,
  onNotify,
}: FreeClaudeGuideTabProps) {
  const [providerSearch, setProviderSearch] = useState('');
  const [providerCat, setProviderCat] = useState<'all' | FccProviderCategory>('all');

  const filteredProviders = useMemo(() => {
    const q = providerSearch.trim().toLowerCase();
    return FCC_PROVIDERS.filter((p) => {
      if (providerCat !== 'all' && p.category !== providerCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.envKey.toLowerCase().includes(q) ||
        p.exampleModel.toLowerCase().includes(q)
      );
    });
  }, [providerSearch, providerCat]);

  const copyCmd = (cmd: string) => {
    void writeText(cmd);
    onNotify('Đã sao chép lệnh vào Clipboard.');
  };

  const CodeBlock = ({
    code,
    runTitle,
  }: {
    code: string;
    runTitle?: string;
  }) => (
    <div className="fcc-guide-code">
      <pre>{code}</pre>
      <div className="fcc-guide-code-actions">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => copyCmd(code)}
          title="Sao chép"
        >
          <ClipboardCopy size={12} />
          <span>Copy</span>
        </button>
        {runTitle && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onRunCommand(runTitle, code)}
            title="Chạy trong AMD+ In-App Terminal"
          >
            <Play size={12} />
            <span>Chạy trong App</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="fcc-guide-layout">
      <aside className="fcc-guide-toc">
        <div className="fcc-guide-toc-title">
          <BookOpen size={15} />
          <span>Mục lục Hướng dẫn</span>
        </div>
        <nav className="fcc-guide-toc-links">
          {TOC_ITEMS.map((item) => (
            <a key={item.id} href={`#${item.id}`} className="fcc-guide-toc-link">
              {item.label}
            </a>
          ))}
        </nav>
      </aside>

      <div className="fcc-guide-body">
        {/* 1. OVERVIEW */}
        <section id="fcc-guide-overview" className="fcc-card">
          <h2>1. Tổng quan Free Claude tích hợp sẵn trong AMD+</h2>
          <p className="fcc-muted">
            <strong>Free Claude</strong> được nhúng trực tiếp thành một máy chủ Proxy cục bộ siêu
            nhẹ ngay bên trong <strong>AMD+</strong> — không cần cài đặt Python, <code>uv</code> hay
            công cụ ngoài. Bạn có thể kết nối Claude Code, Codex, Antigravity CLI, OpenCode, Cline,
            Aider, VS Code Chat... tới <strong>61 nhà cung cấp AI</strong> (miễn phí, trả phí, hoặc
            chạy local hoàn toàn trên máy).
          </p>
          <ul className="fcc-guide-list">
            <li>
              <strong>12 Coding Harnesses hỗ trợ đầy đủ</strong>: Claude Code, Codex, Pi, OpenCode 2, Cline,
              Hermes, DeepSeek Harness, Grok Build, Muse Code, Aider, Antigravity CLI và VS Code Chat — giữ
              nguyên native streaming, tool use và interleaved thinking.
            </li>
            <li>
              <strong>4 Giao thức API đồng thời</strong>: Anthropic Messages (<code>/v1/messages</code>),
              OpenAI Chat Completions (<code>/v1/chat/completions</code>), OpenAI Responses (
              <code>/v1/responses</code>), và Gemini (<code>generateContent</code>).
            </li>
            <li>
              <strong>61 Providers — hơn 1.3B+ free tokens/tháng</strong>: Kết hợp linh hoạt NVIDIA NIM,
              OpenRouter, Groq, Cerebras, Google AI Studio, Cloudflare, Ollama, LM Studio, llama.cpp...
            </li>
            <li>
              <strong>Tiết kiệm đến 90% token</strong> khi bật tùy chọn tích hợp{' '}
              <strong>RTK</strong> + <strong>Headroom</strong>.
            </li>
            <li>
              <strong>Độ tin cậy cao chống gián đoạn</strong>: Tự động retry, giới hạn tốc độ (rate limit),
              kiểm soát concurrency, tự động chuyển dự phòng <strong>Fallback Models</strong> và{' '}
              <strong>Multi-API Key Fallback</strong> khi gặp lỗi hoặc hết hạn mức.
            </li>
          </ul>
        </section>

        {/* 2. BUILT-IN START */}
        <section id="fcc-guide-install" className="fcc-card">
          <h2>2. Sử dụng ngay trong AMD+ (Không cần cài nguồn ngoài)</h2>
          <p className="fcc-muted">
            Máy chủ Free Claude đã được biên dịch sẵn bên trong <strong>AMD+</strong>. Bạn chỉ cần:
            (1) Nhập API Key ở tab <strong>61 Providers</strong>, (2) Chọn model mặc định ở tab{' '}
            <strong>Định tuyến Model</strong>, và (3) Bấm nút <strong>Khởi chạy Free Claude Server</strong>{' '}
            tại tab <strong>Tổng quan &amp; Server</strong>.
          </p>
        </section>

        {/* 3. QUICK START */}
        <section id="fcc-guide-quickstart" className="fcc-card">
          <h2>3. Khởi động nhanh với NVIDIA NIM miễn phí (2 phút)</h2>
          <ol className="fcc-guide-ol">
            <li>
              <strong>Tạo API Key NVIDIA NIM miễn phí</strong>: Truy cập trang API Keys của NVIDIA
              NIM (<code>build.nvidia.com/settings/api-keys</code>) và tạo khóa API mới.
            </li>
            <li>
              <strong>Nhập Key &amp; Chọn Model</strong>: Sang tab <strong>61 Providers</strong> →
              chọn <strong>NVIDIA NIM</strong> → dán API Key rồi bấm Lưu. Giữ mặc định{' '}
              <code>nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b</code> hoặc chọn bất kỳ model nào
              khác trong tab <strong>Định tuyến Model</strong>.
            </li>
            <li>
              <strong>Bật Server nội bộ</strong>: Quay về tab <strong>Tổng quan &amp; Server</strong>{' '}
              và bấm <strong>Khởi chạy Free Claude Server</strong> (chạy ngay tại{' '}
              <code>{serverUrl}</code>).
            </li>
            <li>
              <strong>Bảo vệ Proxy cục bộ (tùy chọn)</strong>: Đặt <code>FCC_PROXY_API_KEY</code> ở
              tab <strong>Định tuyến Model</strong> nếu muốn yêu cầu Bearer Token.
            </li>
          </ol>
        </section>

        {/* 4. 12 HARNESSES */}
        <section id="fcc-guide-harnesses" className="fcc-card">
          <h2>4. Chạy 12 Coding Agents qua FCC</h2>
          <p className="fcc-muted">
            Các launcher của FCC tự động đảm bảo server đã chạy và nối đúng biến môi trường. Bạn có thể chọn
            model trực tiếp trong Claude Code bằng lệnh <code>/model</code>.
          </p>
          <div className="fcc-guide-grid-2">
            {[
              ['Claude Code', 'fcc-claude'],
              ['Codex CLI', 'fcc-codex'],
              ['Antigravity CLI', 'fcc-agy'],
              ['OpenCode 2', 'fcc-opencode'],
              ['Cline', 'fcc-cline'],
              ['Aider', 'fcc-aider'],
              ['Pi', 'fcc-pi'],
              ['Hermes', 'fcc-hermes'],
              ['DeepSeek Harness Web', 'fcc-dsh'],
              ['Grok Build', 'fcc-grok'],
              ['Muse Code', 'fcc-muse'],
            ].map(([name, cmd]) => (
              <div key={cmd} className="fcc-mini-cmd">
                <div>
                  <strong>{name}</strong>
                  <code>{cmd}</code>
                </div>
                <div className="fcc-actions-inline">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyCmd(cmd)}
                  >
                    <ClipboardCopy size={12} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onRunCommand(name, cmd)}
                  >
                    <Play size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 5. 61 PROVIDERS TABLE */}
        <section id="fcc-guide-providers" className="fcc-card">
          <h2>5. Danh mục đầy đủ {FCC_PROVIDERS.length} Providers &amp; Lưu ý thiết lập</h2>
          <div className="fcc-filter-row">
            <div className="fcc-search-wrap">
              <Search size={14} />
              <input
                type="text"
                placeholder="Tìm provider, biến môi trường, hoặc model..."
                value={providerSearch}
                onChange={(e) => setProviderSearch(e.target.value)}
              />
            </div>
            <div className="fcc-pill-group">
              {(['all', 'free', 'local', 'oauth', 'cloud'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`fcc-pill-btn${providerCat === cat ? ' active' : ''}`}
                  onClick={() => setProviderCat(cat)}
                >
                  {cat === 'all'
                    ? 'Tất cả'
                    : cat === 'free'
                      ? 'Miễn phí'
                      : cat === 'local'
                        ? 'Local'
                        : cat === 'oauth'
                          ? 'OAuth'
                          : 'Cloud'}
                </button>
              ))}
            </div>
          </div>

          <div className="fcc-table-wrap">
            <table className="fcc-table">
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Nhóm</th>
                  <th>Biến cấu hình (.env / Admin UI)</th>
                  <th>Ví dụ MODEL</th>
                  <th>Link Key</th>
                </tr>
              </thead>
              <tbody>
                {filteredProviders.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong>
                      {p.noteVi && <div className="fcc-cell-note">{p.noteVi}</div>}
                    </td>
                    <td>
                      <span className={`fcc-cat-tag ${p.category}`}>{p.category}</span>
                    </td>
                    <td>
                      <code>{p.envKey}</code>
                      {p.extraEnv && (
                        <>
                          {' '}
                          + <code>{p.extraEnv}</code>
                        </>
                      )}
                    </td>
                    <td>
                      <code>{p.exampleModel}</code>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void openUrl(p.keyUrl)}
                      >
                        <ExternalLink size={12} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="fcc-callout">
            <strong>Lưu ý cấu hình đặc thù một số Provider:</strong>
            <ul>
              <li>
                <strong>Multi-API Key &amp; Custom Providers</strong>: Mỗi provider hỗ trợ nhiều API key
                đánh số (Key 1, Key 2...) để tự động xoay vòng/fallback; bạn cũng có thể thêm Custom Provider
                tùy ý trong <em>Admin UI → Providers → Custom providers</em>.
              </li>
              <li>
                <strong>OpenAI / ChatGPT &amp; GitHub Copilot (OAuth)</strong>: Không dùng API key mà đăng
                nhập qua <em>Admin UI → Providers → OAuth providers → Connect</em> (Copilot cần cài Copilot
                CLI trên PATH trước). Khởi động lại coding agent sau khi nối.
              </li>
              <li>
                <strong>Azure OpenAI</strong>: Đặt <code>AZURE_OPENAI_BASE_URL</code> tới endpoint v1 đầy
                đủ (vd: <code>https://TEN-RESOURCE.openai.azure.com/openai/v1/</code>) và dùng tên deployment.
              </li>
              <li>
                <strong>Google Vertex AI</strong>: Chạy <code>gcloud auth application-default login</code>{' '}
                một lần, đặt <code>VERTEX_PROJECT_ID</code> (tùy chọn <code>VERTEX_LOCATION</code>, mặc định{' '}
                <code>global</code>).
              </li>
              <li>
                <strong>Kimi / QwenCloud / OpenCode</strong>: Tách biệt rõ prefix gói coding (
                <code>kimi_code/</code>, <code>qwencloud_coding/</code>, <code>opencode_go/</code>) với gói
                API thường (<code>kimi/</code>, <code>qwencloud/</code>, <code>opencode_zen/</code>).
              </li>
            </ul>
          </div>
        </section>

        {/* 6. LOCAL PROVIDERS */}
        <section id="fcc-guide-local" className="fcc-card">
          <h2>6. Chạy Provider Local (Không cần API Key)</h2>
          <p className="fcc-muted">
            FCC tự động phát hiện model từ các máy chủ local khi khởi động. Nếu bạn bật server local sau, bấm{' '}
            <strong>Refresh models</strong> trong Admin UI (hoặc bấm Test ở tab 61 Providers). Ưu tiên model
            hỗ trợ <em>tool-calling</em> và đủ dung lượng context cho system prompt của agent.
          </p>
          <div className="fcc-guide-grid-3">
            <div className="fcc-subcard">
              <h4>LM Studio</h4>
              <p>
                Bật Local Server trong LM Studio, tải model hỗ trợ tool-use và dùng prefix{' '}
                <code>lmstudio/&lt;model-id&gt;</code>. URL mặc định: <code>http://localhost:1234/v1</code>.
              </p>
            </div>
            <div className="fcc-subcard">
              <h4>llama.cpp (llama-server)</h4>
              <p>
                Khởi chạy <code>llama-server</code> với API Chat Completions tương thích OpenAI, dùng prefix{' '}
                <code>llamacpp/&lt;model-id&gt;</code>. URL mặc định: <code>http://localhost:8080/v1</code>.
              </p>
            </div>
            <div className="fcc-subcard">
              <h4>Ollama</h4>
              <p>
                Chạy <code>ollama pull llama3.1</code> rồi <code>ollama serve</code>. Dùng tag từ{' '}
                <code>ollama list</code> kèm prefix <code>ollama/&lt;model-tag&gt;</code>. URL mặc định:{' '}
                <code>http://localhost:11434</code>.
              </p>
            </div>
          </div>
        </section>

        {/* 7. MODEL TIER ROUTING & REASONING */}
        <section id="fcc-guide-routing" className="fcc-card">
          <h2>7. Định tuyến Model theo Tier, Fallback &amp; Kiểm soát Reasoning</h2>
          <p className="fcc-muted">
            Biến <code>MODEL</code> là model mặc định cho mọi yêu cầu. Với Claude Code, bạn có thể gán riêng
            từng tầng thông minh: <code>MODEL_FABLE</code>, <code>MODEL_OPUS</code>,{' '}
            <code>MODEL_SONNET</code>, <code>MODEL_HAIKU</code> (để trống = dùng <code>MODEL</code>).
          </p>
          <p className="fcc-muted">
            Ngoài ra, <strong>Fallback Models</strong> cho phép xếp thứ tự các model + API key dự phòng: nếu
            provider đầu bị rate-limit hoặc lỗi, FCC tự động chuyển sang model kế tiếp mượt mà không ngắt
            phiên code.
          </p>
          <div className="fcc-table-wrap">
            <table className="fcc-table">
              <thead>
                <tr>
                  <th>Mức Reasoning Effort</th>
                  <th>Hành vi</th>
                </tr>
              </thead>
              <tbody>
                {FCC_REASONING_EFFORTS.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.label}</strong>
                    </td>
                    <td>{r.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 8. INTEGRATIONS */}
        <section id="fcc-guide-integrations" className="fcc-card">
          <h2>8. Tích hợp IDE &amp; Ứng dụng Desktop</h2>
          <p className="fcc-muted">
            Chạy FCC trên cùng máy và cùng tài khoản người dùng với IDE/app cần kết nối, sau đó mở{' '}
            <strong>Admin UI → Integrations</strong> và bấm <strong>Connect</strong>. Reload/khởi động lại app
            sau khi kết nối. Dùng <strong>Disconnect</strong> để khôi phục cài đặt gốc.
          </p>
          <div className="fcc-guide-grid-2">
            {FCC_INTEGRATIONS.map((item) => (
              <div key={item.id} className="fcc-subcard">
                <h4>{item.title}</h4>
                <p>{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 9. DIRECT API */}
        <section id="fcc-guide-api" className="fcc-card">
          <h2>9. Gọi API trực tiếp (Anthropic, OpenAI, Responses, Gemini)</h2>
          <p className="fcc-muted">
            Mọi SDK/client đều gọi được FCC: dùng Base URL <code>{serverUrl}/v1</code> cho OpenAI client và{' '}
            <code>{serverUrl}</code> cho Anthropic/Gemini client. Nếu bật Proxy Auth, truyền thêm header{' '}
            <code>-H &quot;Authorization: Bearer &lt;token&gt;&quot;</code>.
          </p>
          <h4>Anthropic Messages (<code>POST /v1/messages</code>)</h4>
          <CodeBlock
            code={`curl ${serverUrl}/v1/messages \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b","max_tokens":1024,"messages":[{"role":"user","content":"Hello!"}]}'`}
          />
          <h4>OpenAI Chat Completions (<code>POST /v1/chat/completions</code>)</h4>
          <CodeBlock
            code={`curl ${serverUrl}/v1/chat/completions \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b","messages":[{"role":"user","content":"Hello!"}]}'`}
          />
          <h4>OpenAI Responses (<code>POST /v1/responses</code>)</h4>
          <CodeBlock
            code={`curl ${serverUrl}/v1/responses \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b","input":"Hello!"}'`}
          />
          <h4>Gemini (<code>POST /v1/models/&#123;model&#125;:generateContent</code>)</h4>
          <CodeBlock
            code={`curl ${serverUrl}/v1/models/nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b:generateContent \\\n  -H "Content-Type: application/json" \\\n  -d '{"contents":[{"role":"user","parts":[{"text":"Hello!"}]}]}'`}
          />
        </section>

        {/* 10. PHONE & VOICE */}
        <section id="fcc-guide-phone" className="fcc-card">
          <h2>10. Điều khiển từ điện thoại (Discord / Telegram Bot &amp; Voice Notes)</h2>
          <p className="fcc-muted">
            Cấu hình tại <strong>Admin UI → Messaging</strong> để giao task lập trình từ điện thoại và gửi
            tin nhắn thoại (Voice Notes):
          </p>
          <div className="fcc-guide-grid-2">
            <div className="fcc-subcard">
              <h4>Discord Bot</h4>
              <ol className="fcc-guide-ol">
                <li>Tạo bot trên Discord Developer Portal, bật <strong>Message Content Intent</strong>.</li>
                <li>Cấp quyền Read, Send, Message History và <strong>Manage Messages</strong>.</li>
                <li>Chọn nền tảng <code>discord</code>, điền Bot Token, Allowed Channels &amp; Allowed Directory.</li>
              </ol>
            </div>
            <div className="fcc-subcard">
              <h4>Telegram Bot</h4>
              <ol className="fcc-guide-ol">
                <li>Tạo bot qua <code>@BotFather</code> và lấy User ID số từ <code>@userinfobot</code>.</li>
                <li>Chọn nền tảng <code>telegram</code>, điền Bot Token, Allowed User ID &amp; Allowed Directory.</li>
                <li>Các lệnh chat: <code>/stats</code> (trạng thái), <code>/stop</code> (hủy tác vụ), <code>/clear</code> (xóa lịch sử).</li>
              </ol>
            </div>
          </div>
          <h4>Voice Notes (NVIDIA NIM sẵn có hoặc Local Whisper CPU/CUDA)</h4>
          <p className="fcc-muted">
            Mặc định bật được ngay với <code>nvidia_nim</code> trong <em>Admin UI → Messaging → Voice</em>.
            Nếu muốn chạy Whisper Local trên GPU/CPU:
          </p>
          <CodeBlock
            code={`& ([scriptblock]::Create((irm "https://raw.githubusercontent.com/Alishahryar1/free-claude-code/main/scripts/install.ps1"))) -VoiceLocal`}
            runTitle="Cài Voice Local Whisper (Windows)"
          />
        </section>

        {/* 11. MANAGE & TROUBLESHOOT */}
        <section id="fcc-guide-manage" className="fcc-card">
          <h2>11. Quản lý cài đặt, Cập nhật, Gỡ cài đặt &amp; Chẩn đoán lỗi</h2>
          <div className="fcc-guide-grid-3">
            <div className="fcc-subcard">
              <h4>Cập nhật bản mới nhất</h4>
              <p>Dừng các tiến trình FCC đang chạy rồi chạy:</p>
              <CodeBlock code="fcc-update" runTitle="Cập nhật FCC" />
            </div>
            <div className="fcc-subcard">
              <h4>Chẩn đoán lỗi (Doctor)</h4>
              <p>Kiểm tra phiên bản, môi trường, port &amp; kết nối:</p>
              <CodeBlock code="fcc-doctor" runTitle="FCC Doctor" />
            </div>
            <div className="fcc-subcard">
              <h4>Gỡ cài đặt an toàn</h4>
              <p>Xóa FCC và <code>~/.fcc/</code> (vẫn giữ nguyên uv, Python, coding agents, RTK, Headroom).</p>
              <CodeBlock
                code={`& ([scriptblock]::Create((irm "https://raw.githubusercontent.com/Alishahryar1/free-claude-code/main/scripts/uninstall.ps1")))`}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
