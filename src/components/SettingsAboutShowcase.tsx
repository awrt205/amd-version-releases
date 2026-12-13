import { useState, type MouseEvent } from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  Cpu,
  Layers,
  Package,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import amdPlusIcon from '../assets/icons/amd-plus.png';
import { openPageHandbook } from '../data/pageHandbooks';
import './SettingsAboutShowcase.css';

interface SettingsAboutShowcaseProps {
  appVersion: string;
  showUnlockFireworks: boolean;
  updateCheckMessage: { text: string; tone?: 'info' | 'success' | 'error' } | null;
  updateChecking?: boolean;
  onCheckUpdate?: () => void;
  onAvatarTap: () => void;
}

interface VersionCategoryBlock {
  icon: 'feature' | 'perf' | 'ui' | 'arch';
  title: string;
  badge: string;
  items: string[];
}

interface ReleaseDefinition {
  id: 'v2' | 'v1';
  version: string;
  codename: string;
  dateLabel: string;
  badgeText: string;
  badgeTone: 'v2' | 'v1';
  summary: string;
  blocks: VersionCategoryBlock[];
}

const RELEASES: Record<'v2' | 'v1', ReleaseDefinition> = {
  v2: {
    id: 'v2',
    version: 'V2.0.0',
    codename: 'Context Engine · Qwen AI · HTTP ToolKit · Muse Studio',
    dateLabel: 'Phiên bản hiện tại',
    badgeText: 'MỚI NHẤT · ĐẠI NÂNG CẤP',
    badgeTone: 'v2',
    summary:
      'Bản tái thiết kế kiến trúc lõi toàn diện biến AMD+ thành trung tâm tối ưu ngữ cảnh thời gian thực, trò chuyện Qwen AI cục bộ & API (tự cài/gỡ 6 gói llama-server.exe), giám sát HTTP/RPC nội bộ, sáng tạo Muse AI trọn gói và cập nhật trực tuyến SHA-256.',
    blocks: [
      {
        icon: 'feature',
        title: 'Tính năng đột phá mới',
        badge: 'Mới trong V2.0.0',
        items: [
          'Lõi AMD+ Context Engine V2.0.0 (Rust SQLite WAL + FTS5 Porter/Trigram): Nén Chủ Động NO-LOSSY-CUT 100% qua PostToolUse overwriteResult cho log lệnh >4KB và tệp dữ liệu/spill >8KB, tự lưu bản gốc sN để tra cứu nguyên văn.',
          'Phân hệ Trò chuyện Qwen AI đồng bộ 100% AMD+: streaming Markdown/Thinking gập mở, đính kèm ảnh/tệp, 4 mức suy nghĩ, Bộ nhớ FTS5 5 ngăn, Skills (.md), Đo tốc độ; hỗ trợ trình cài đặt & gỡ trực tiếp 6 gói llama-server.exe (Vulkan, CPU, CUDA 12.4/13.5, ROCm, SYCL) và chế độ API (Ollama / LM Studio / Qwen Cloud).',
          'Phân hệ HTTP ToolKit nhúng 100% trong AMD+ Engine (Native Tap + Embedded Rust HTTPS Proxy :18080, Local Root CA 1 chạm & Auto-Bypass TLS Pinning) và phân hệ Muse AI trọn gói 7 tab ngang (Studio, Queue, Batches, Library + Extend Chains, Accounts DPAPI/Proxy, Employees 7-Step Swap & MCP 33 công cụ).',
          'Desktop Pets HUD Tự động nén & chuyển hội thoại mới (ngưỡng 75–90%): tự đợi AI xong lượt → nén Handoff Capsule → mở hội thoại mới → tự điền & tự gửi chạy tiếp.',
        ],
      },
      {
        icon: 'perf',
        title: 'Keep-Alive Nền · Tải Siêu Nhanh & Giảm Token',
        badge: 'Tối ưu lõi',
        items: [
          'Giữ hoạt động nền (Keep-Alive) cho Muse AI, Qwen AI và HTTP ToolKit khi chuyển sang các mục khác: tự ẩn bề mặt WebView2 mà không làm mất tab, phiên đăng nhập hay luồng bắt gói tin.',
          'Tải siêu nhanh & chống nháy cấu hình trên tất cả các mục nhờ Prefetch lúc khởi động + rê chuột vào thanh bên và hydrate đồng bộ dữ liệu trước khi vẽ.',
          'Cộng sinh Zero-Overlap tuyệt đối với agy-fast, chống đọc lặp cả full-file lẫn ranged-slice, chẩn đoán D1–D8 và nâng cấp nóng amdpit-cli.exe không khóa file trên Windows.',
        ],
      },
      {
        icon: 'ui',
        title: 'Cải tiến giao diện & Trải nghiệm đồng bộ',
        badge: 'Trải nghiệm',
        items: [
          'Đồng bộ 100% màu nút bấm, thanh thông báo xanh ngọc/đỏ dịu (không tự ẩn, bỏ dấu ×, ẩn khi chuyển tab/trang) cho Muse AI, Qwen AI và HTTP ToolKit ở cả nền Tối & Sáng.',
          'Mở rộng thẻ Công cụ dòng lệnh (CLI) cân đối 100% cùng Lịch sử phiên bản, chuẩn hóa tab So Sánh và gỡ bỏ hoàn toàn giới hạn nền tảng trên thanh bên.',
          'Tích hợp Sổ tay hướng dẫn chi tiết cho từng phân hệ và hệ thống Thông báo phát hành dạng Lá thư chuyên nghiệp.',
        ],
      },
      {
        icon: 'arch',
        title: 'Đóng gói đơn tệp & Cập nhật trực tuyến SHA-256',
        badge: '100% Nhúng',
        items: [
          'Đóng gói 100% tài nguyên nội bộ bên trong duy nhất tệp AMD+.exe: lõi Mihomo, amdpit-cli.exe.gz, 11+ Desktop Pets, Plugins, Themes, Icon & Avatar chính thức.',
          'Tích hợp Cập nhật trực tuyến (Online Update) xác thực toàn vẹn SHA-256 qua GitHub Releases: tự báo khi có bản phát hành chính thức mới, tải nền, tự thay thế và khởi động lại (tách biệt hoàn toàn kênh build_test).',
          'Tự động đồng bộ ngầm plugin & cấu hình, che dữ liệu nhạy cảm HTTP ToolKit và mã hóa toàn bộ cookie Muse bằng Windows DPAPI cục bộ.',
        ],
      },
    ],
  },
  v1: {
    id: 'v1',
    version: 'V1.0.0',
    codename: 'Nền Tảng Quản Trị Đa-AI & Hệ Sinh Thái Khởi Đầu',
    dateLabel: 'Phiên bản nền tảng',
    badgeText: 'NỀN TẢNG GỐC',
    badgeTone: 'v1',
    summary:
      'Phiên bản đặt nền móng vững chắc cho hệ sinh thái AMD+, giải quyết bài toán quản trị tập trung tài khoản AI đa nền tảng, theo dõi hạn mức thời gian thực, cô lập đa phiên bản và tùy biến giao diện Antigravity.',
    blocks: [
      {
        icon: 'feature',
        title: 'Quản lý tài khoản & Đa nền tảng AI',
        badge: 'Cốt lõi V1',
        items: [
          'Quản lý tập trung kho tài khoản cho 12+ nền tảng AI: Antigravity IDE/Desktop, Codex, Claude Desktop & CLI, Cursor, Gemini, GitHub Copilot, Windsurf, Kiro, Qoder, Trae, Zed, WorkBuddy...',
          'Chuyển đổi tài khoản 1 chạm, phân nhóm, gắn thẻ (Tag), ẩn email riêng tư và khôi phục an toàn qua Thùng rác.',
          'Theo dõi hạn mức chu kỳ 5 giờ / Tuần, thống kê Mức dùng phiên và Chi tiết gọi mô hình theo từng bước.',
        ],
      },
      {
        icon: 'perf',
        title: 'Đa phiên bản, Đánh thức & Xác minh',
        badge: 'Vận hành',
        items: [
          'Chạy đồng thời nhiều cửa sổ cô lập (Multi-Instance) với thư mục hồ sơ riêng biệt, không ghi đè phiên đăng nhập của nhau.',
          'Tác vụ đánh thức (Wakeup Tasks) theo lịch cố định hoặc khi đặt lại hạn mức, kèm công cụ Xác minh tài khoản hàng loạt.',
          'Kho xác thực 2FA / MFA (TOTP) tích hợp sẵn giúp sao chép mã OTP tức thì ngay trên từng thẻ tài khoản.',
        ],
      },
      {
        icon: 'ui',
        title: 'Tùy biến Antigravity & Công cụ hệ thống',
        badge: 'Tiện ích',
        items: [
          'Việt hóa Antigravity 100%, Ảnh nền & GIF động, Mod Khung Chat Động, Theme Studio, Trình duyệt Chromium nội bộ và Discord Rich Presence.',
          'Desktop Pets HUD thế hệ đầu hiển thị bước chạy, % Giới hạn Context, giọng đọc thông báo và nhắc gõ /compact thủ công.',
          'Thư viện Prompt Jailbreaks, Quản lý Skill & Plugin và Sổ tay hướng dẫn cơ bản.',
        ],
      },
      {
        icon: 'arch',
        title: 'Mạng Proxy & Bàn giao ngữ cảnh thế hệ đầu',
        badge: 'Hạ tầng',
        items: [
          'Tích hợp Quản lý Proxy Mihomo, kiểm tra độ trễ và gắn Proxy riêng cho từng nền tảng hoặc từng tài khoản.',
          'Cầu nối MCP Mesh & Bàn giao ngữ cảnh Handoff thế hệ đầu chia sẻ bản tóm tắt công việc giữa các ứng dụng AI.',
          'Hệ thống sao lưu toàn cục, nhập/xuất dữ liệu và đồng bộ WebDAV cục bộ.',
        ],
      },
    ],
  },
};

const COMPARE_MATRIX: Array<{ topic: string; v1: string; v2: string }> = [
  {
    topic: 'Trò chuyện Qwen AI & Cài đặt Local',
    v1: 'Chưa tích hợp khung chat Qwen AI nội bộ.',
    v2: 'Phân hệ Qwen AI hoàn chỉnh: tự tải, cài đặt & gỡ 6 gói llama-server.exe (Vulkan/CPU/CUDA 12.4/13.5/ROCm/SYCL) ngay trong app hoặc kết nối Ollama/LM Studio/Qwen Cloud, kèm Bộ nhớ FTS5, Skills & Đo tốc độ.',
  },
  {
    topic: 'Tối ưu Context & Token',
    v1: 'Theo dõi tổng token thụ động; chưa có lõi nén FTS5 cục bộ.',
    v2: 'Lõi Rust SQLite FTS5 NO-LOSSY-CUT 100%: nén chủ động log >4KB & tệp dữ liệu >8KB, chống đọc lặp full/ranged, tự ghi nhớ nhánh & chẩn đoán D1–D8.',
  },
  {
    topic: 'HTTP ToolKit & Muse AI',
    v1: 'Chỉ quản lý Proxy cơ bản; chưa có HTTP ToolKit hay Muse AI.',
    v2: 'HTTP ToolKit nhúng 100% (:18080 + Native Tap) & Muse AI 7 tab đồng bộ giao diện, bật Keep-Alive giữ nguyên phiên hoạt động nền khi chuyển mục.',
  },
  {
    topic: 'Desktop Pets HUD',
    v1: 'Hiển thị thông số & nhắc người dùng tự gõ /compact thủ công.',
    v2: 'Tự nén & chuyển hội thoại mới (ngưỡng 75–90%): tự đợi AI xong lượt → nén Handoff Capsule → mở chat mới → tự điền & tự gửi chạy tiếp.',
  },
  {
    topic: 'Tốc độ chuyển mục & UI',
    v1: 'Tải lại từ ổ cứng mỗi khi đổi tab, dễ nháy cấu hình; giới hạn 6 nền tảng ở thanh bên.',
    v2: 'Zero-Flicker toàn diện (prefetch khởi động + rê chuột, hydrate đồng bộ), đồng bộ thông báo/nút bấm Muse & Qwen, mở rộng thẻ CLI & gỡ giới hạn thanh bên.',
  },
  {
    topic: 'Đóng gói & Cập nhật trực tuyến',
    v1: 'Đồng bộ plugin/CLI thủ công; tải bản cập nhật rời từ bên ngoài.',
    v2: 'Đơn tệp AMD+.exe nhúng 100%, tự đồng bộ ngầm, nâng cấp nóng CLI không khóa file và Update Online xác thực SHA-256 1 chạm ngay trong ứng dụng.',
  },
];

function renderBlockIcon(kind: VersionCategoryBlock['icon']) {
  switch (kind) {
    case 'feature':
      return <Sparkles size={15} />;
    case 'perf':
      return <Zap size={15} />;
    case 'ui':
      return <Palette size={15} />;
    case 'arch':
      return <Package size={15} />;
  }
}

export function SettingsAboutShowcase({
  appVersion,
  showUnlockFireworks,
  updateCheckMessage,
  updateChecking = false,
  onCheckUpdate,
  onAvatarTap,
}: SettingsAboutShowcaseProps) {
  const [selectedView, setSelectedView] = useState<'v2' | 'v1' | 'compare'>('v2');

  const activeRelease = selectedView === 'v1' ? RELEASES.v1 : RELEASES.v2;

  const handleAvatarMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
  };

  return (
    <div className="about-showcase">
      {/* Hero thương hiệu AMD+ V2.0.0 */}
      <section className="about-hero-card">
        <div className="about-hero-top">
          <div className="about-hero-brand">
            <div
              className={`app-icon-squircle about-hero-icon${showUnlockFireworks ? ' unlock-fireworks-active' : ''}`}
              onClick={onAvatarTap}
              onMouseDown={handleAvatarMouseDown}
              title={`AMD+ ${appVersion}`}
            >
              <img
                src={amdPlusIcon}
                alt="AMD+"
                style={{ width: 54, height: 54, objectFit: 'contain', display: 'block' }}
              />
            </div>
            <div className="about-hero-meta">
              <div className="about-hero-title-row">
                <h2>AMD+</h2>
                <span className="about-version-pill">{appVersion}</span>
                <span className="about-edition-pill">Single-File Embedded Edition</span>
              </div>
              <p className="about-hero-subtitle">
                Trung tâm điều phối đa nền tảng AI, trò chuyện Qwen AI cục bộ &amp; API, tối ưu Context &amp; Prompt
                Cache thời gian thực, giám sát HTTP/RPC nội bộ và sáng tạo Muse AI — đóng gói trọn vẹn 100% trong một tệp duy nhất.
              </p>
              {updateCheckMessage && (
                <div
                  className={`action-message${updateCheckMessage.tone ? ` ${updateCheckMessage.tone}` : ''}`}
                  style={{ marginTop: 8, marginBottom: 0 }}
                >
                  <span className="action-message-text">{updateCheckMessage.text}</span>
                </div>
              )}
            </div>
          </div>

          <div className="about-hero-actions">
            {onCheckUpdate && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={updateChecking}
                onClick={onCheckUpdate}
              >
                <RefreshCw size={14} className={updateChecking ? 'spin' : undefined} />{' '}
                {updateChecking ? 'Đang kiểm tra...' : 'Kiểm tra cập nhật'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => openPageHandbook('quick-start')}
            >
              <BookOpen size={14} /> Sổ tay hướng dẫn
            </button>
          </div>
        </div>

        <div className="about-pillars-grid">
          <div className="about-pillar-item">
            <Cpu size={15} />
            <div>
              <strong>Lõi Rust Clean-Room</strong>
              <span>SQLite FTS5 NO-LOSSY-CUT &amp; HTTP ToolKit</span>
            </div>
          </div>
          <div className="about-pillar-item">
            <ShieldCheck size={15} />
            <div>
              <strong>Zero-Overlap agy-fast</strong>
              <span>Cộng sinh mượt, không xung đột công cụ</span>
            </div>
          </div>
          <div className="about-pillar-item">
            <Layers size={15} />
            <div>
              <strong>16+ Nền tảng AI · Qwen · Muse</strong>
              <span>Keep-Alive mượt, không giới hạn thanh bên</span>
            </div>
          </div>
          <div className="about-pillar-item">
            <Activity size={15} />
            <div>
              <strong>Local-First &amp; Update SHA-256</strong>
              <span>Dữ liệu mã hóa DPAPI, cập nhật trực tuyến 1 chạm</span>
            </div>
          </div>
        </div>
      </section>

      {/* Bộ chọn xem chi tiết từng phiên bản V2.0.0 / V1.0.0 / So sánh */}
      <section className="about-releases-card">
        <div className="about-releases-head">
          <div>
            <h3>Lịch Sử Phiên Bản &amp; Chi Tiết Nâng Cấp</h3>
            <p>
              Khám phá đầy đủ từng tính năng, cải tiến hiệu năng và bước nhảy kiến trúc qua các phiên bản của AMD+.
            </p>
          </div>

          <div className="about-version-tabs" role="tablist" aria-label="Chọn phiên bản AMD+">
            <button
              type="button"
              role="tab"
              aria-selected={selectedView === 'v2'}
              className={`about-version-tab${selectedView === 'v2' ? ' active' : ''}`}
              onClick={() => setSelectedView('v2')}
            >
              <Sparkles size={13} /> V2.0.0 (Hiện tại)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selectedView === 'v1'}
              className={`about-version-tab${selectedView === 'v1' ? ' active' : ''}`}
              onClick={() => setSelectedView('v1')}
            >
              <Package size={13} /> V1.0.0 (Nền tảng)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selectedView === 'compare'}
              className={`about-version-tab${selectedView === 'compare' ? ' active' : ''}`}
              onClick={() => setSelectedView('compare')}
            >
              <CheckCircle2 size={13} /> So Sánh
            </button>
          </div>
        </div>

        {selectedView === 'compare' ? (
          <div className="about-compare-wrap">
            <table className="about-compare-table">
              <thead>
                <tr>
                  <th>Hạng mục</th>
                  <th>AMD+ V1.0.0</th>
                  <th>AMD+ V2.0.0 (Mới nhất)</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE_MATRIX.map((row) => (
                  <tr key={row.topic}>
                    <td className="about-cmp-topic">{row.topic}</td>
                    <td className="about-cmp-v1">{row.v1}</td>
                    <td className="about-cmp-v2">{row.v2}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="about-release-detail">
            <div className={`about-release-banner tone-${activeRelease.badgeTone}`}>
              <div className="about-release-banner-top">
                <div className="about-release-ver-wrap">
                  <span className="about-release-ver">{activeRelease.version}</span>
                  <span className={`about-release-badge tone-${activeRelease.badgeTone}`}>
                    {activeRelease.badgeText}
                  </span>
                </div>
                <span className="about-release-date">{activeRelease.dateLabel}</span>
              </div>
              <div className="about-release-codename">{activeRelease.codename}</div>
              <p className="about-release-summary">{activeRelease.summary}</p>
            </div>

            <div className="about-blocks-grid">
              {activeRelease.blocks.map((block) => (
                <div key={block.title} className="about-block-card">
                  <div className="about-block-head">
                    <span className={`about-block-icon kind-${block.icon}`}>
                      {renderBlockIcon(block.icon)}
                    </span>
                    <strong>{block.title}</strong>
                    <span className="about-block-tag">{block.badge}</span>
                  </div>
                  <ul className="about-block-list">
                    {block.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
