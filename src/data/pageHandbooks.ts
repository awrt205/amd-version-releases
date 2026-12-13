import type { Page } from '../types/navigation';

export type HandbookCategory = 'getting-started' | 'accounts' | 'tools' | 'system';

export interface HandbookUiArea {
  name: string;
  desc: string;
}

export interface HandbookFaq {
  issue: string;
  fix: string;
}

export interface HandbookAction {
  id: string;
  kind: 'navigate' | 'layout';
  page?: Page;
  label: string;
  primary?: boolean;
}

export interface HandbookEntry {
  id: string;
  category: HandbookCategory;
  title: string;
  tagline: string;
  overview: string;
  uiMap: HandbookUiArea[];
  steps: string[];
  tips: string[];
  troubleshooting: HandbookFaq[];
  keywords: string[];
  actions: HandbookAction[];
}

export interface HandbookEventDetail {
  handbookId: string;
  tabId?: string;
}

export const OPEN_HANDBOOK_EVENT = 'app-open-handbook';

export function openPageHandbook(handbookId: string, tabId?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<HandbookEventDetail>(OPEN_HANDBOOK_EVENT, {
      detail: { handbookId, tabId },
    }),
  );
}

/** Strip Vietnamese diacritics for forgiving accent-insensitive search. */
export function normalizeHandbookSearch(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

const TAB_HINTS_VI: Record<string, HandbookUiArea> = {
  overview: {
    name: 'Tab Tổng quan tài khoản',
    desc: 'Xem danh sách tài khoản, hạn mức (quota), gói cước, thời gian đặt lại và thao tác chuyển/làm mới nhanh.',
  },
  instances: {
    name: 'Tab Đa phiên bản (Đa instance)',
    desc: 'Tạo nhiều thư mục hồ sơ độc lập để chạy song song nhiều tài khoản cùng lúc mà không ghi đè phiên đăng nhập của nhau.',
  },
  wakeup: {
    name: 'Tab Tác vụ đánh thức (Wakeup)',
    desc: 'Lên lịch tự động gửi tín hiệu kích hoạt theo giờ/chu kỳ hoặc khi quota vừa reset để giữ tài khoản sẵn sàng.',
  },
  verification: {
    name: 'Tab Xác minh tài khoản',
    desc: 'Kiểm tra hàng loạt tình trạng hoạt động, phát hiện tài khoản cần xác minh Google hoặc bị giới hạn.',
  },
  sessions: {
    name: 'Tab Quản lý phiên (Sessions)',
    desc: 'Xem, lọc, xuất và dọn dẹp các phiên trò chuyện / lịch sử làm việc cục bộ của nền tảng.',
  },
  providers: {
    name: 'Tab Nhà cung cấp mô hình (Providers)',
    desc: 'Cấu hình endpoint API bên thứ ba, kiểm tra số dư và ánh xạ mô hình sử dụng.',
  },
  proxy: {
    name: 'Tab Proxy cho tài khoản',
    desc: 'Gán máy chủ Proxy riêng cho từng tài khoản hoặc cả nhóm để cô lập IP khi gọi mô hình.',
  },
  'quota-history': {
    name: 'Tab Lịch sử hạn mức (Quota History)',
    desc: 'Theo dõi biến động hạn mức sử dụng theo thời gian để tối ưu chu kỳ chuyển tài khoản.',
  },
  usage: {
    name: 'Tab Thống kê Token',
    desc: 'Phân tích lượng token tiêu thụ, chi phí ước tính và tỷ lệ cache theo ngày hoặc theo từng phiên.',
  },
  'top-layout': {
    name: 'Tab Tùy chỉnh thanh tab',
    desc: 'Chọn các tab hiển thị trực tiếp trên thanh trên cùng hoặc gom gọn vào menu "Thêm".',
  },
  'free-claude': {
    name: 'Tab Free Claude',
    desc: 'Khởi chạy và quản lý máy chủ trung chuyển Free Claude cục bộ để kết nối với các IDE/CLI.',
  },
  general: {
    name: 'Tab Cài đặt chung',
    desc: 'Chọn ngôn ngữ, giao diện sáng/tối, bảng màu, bố cục thanh bên, tự động làm mới và đường dẫn ứng dụng.',
  },
  network: {
    name: 'Tab Mạng & Dịch vụ cục bộ',
    desc: 'Cấu hình cổng WebSocket, cổng báo cáo, mã xác thực (Token) và đồng bộ mạng cục bộ.',
  },
  data: {
    name: 'Tab Quản lý dữ liệu',
    desc: 'Mở thư mục dữ liệu/log, nhập-xuất tài khoản hàng loạt, đồng bộ WebDAV và sao lưu tự động.',
  },
  about: {
    name: 'Tab Giới thiệu & Bảo trì',
    desc: 'Xem phiên bản AMD+, lịch sử phát hành, kiểm tra cập nhật và tùy chọn đặt lại ứng dụng.',
  },
  monitor: {
    name: 'Tab Giám sát & Auto-Handoff',
    desc: 'Theo dõi trực tiếp mức context của các app AI đang chạy và tự động nén phiên khi sắp chạm giới hạn.',
  },
  capsules: {
    name: 'Tab Kho bản nén Handoff',
    desc: 'Xem, sao chép hoặc bàn giao các bản nén ngữ cảnh (Handoff Capsule) sang ứng dụng AI khác.',
  },
  mesh: {
    name: 'Tab Phân công việc MCP Mesh',
    desc: 'Chia sẻ phân tích mã nguồn dùng chung, giao việc qua lại giữa các AI và quản lý khóa tệp an toàn.',
  },
  bridge: {
    name: 'Tab Cầu nối MCP Bridge',
    desc: 'Tự động cài đặt cấu hình MCP Server và Skill kết nối vào từng ứng dụng AI Desktop/CLI.',
  },
  setup: {
    name: 'Tab Cấu hình Watchdog',
    desc: 'Điều chỉnh ngưỡng % context/quota kích hoạt tự nén, chu kỳ quét và mô hình nén.',
  },
  runner: {
    name: 'Tab Terminal tích hợp',
    desc: 'Chạy nhanh các CLI AI và theo dõi trực tiếp tiến trình lệnh ngay bên trong AMD+.',
  },
  resources: {
    name: 'Tab Tài nguyên Proxy',
    desc: 'Thêm, nhập danh sách, kiểm tra độ trễ và sắp xếp nhóm các nút Proxy đầu ra.',
  },
  accounts: {
    name: 'Tab Phân bổ tài khoản Proxy',
    desc: 'Gán hoặc tháo Proxy cho từng tài khoản trên các nền tảng được hỗ trợ.',
  },
  settings: {
    name: 'Tab Công cụ & Cài đặt Proxy',
    desc: 'Tinh chỉnh lõi Proxy (Mihomo/Sing-box), kiểm tra quốc gia IP, xem nhật ký và kết nối trực tiếp.',
  },
  logs: {
    name: 'Tab Nhật ký Proxy',
    desc: 'Theo dõi chi tiết lưu lượng yêu cầu đi qua Proxy để kiểm tra lỗi kết nối.',
  },
  connections: {
    name: 'Tab Kết nối đang hoạt động',
    desc: 'Xem băng thông tải lên/tải xuống và danh sách phiên mạng đang mở theo thời gian thực.',
  },
};

const TAB_HINTS_EN: Record<string, HandbookUiArea> = {
  overview: {
    name: 'Account Overview Tab',
    desc: 'View all accounts, remaining quota, plan tiers, reset timers, and quick switch/refresh actions.',
  },
  instances: {
    name: 'Multi-Instance Tab',
    desc: 'Create isolated profile directories to run multiple accounts in parallel without overwriting sessions.',
  },
  wakeup: {
    name: 'Wakeup Tasks Tab',
    desc: 'Schedule automated wakeup triggers on fixed times, intervals, or quota resets.',
  },
  verification: {
    name: 'Account Verification Tab',
    desc: 'Batch-check account health and surface verification or policy-restriction links.',
  },
  sessions: {
    name: 'Sessions Manager Tab',
    desc: 'Inspect, filter, export, and clean up local conversation histories.',
  },
  providers: {
    name: 'Model Providers Tab',
    desc: 'Configure third-party API endpoints, check balances, and map model aliases.',
  },
  proxy: {
    name: 'Account Proxy Tab',
    desc: 'Bind dedicated proxy exits per account to isolate outbound IPs.',
  },
  general: {
    name: 'General Settings Tab',
    desc: 'Configure language, theme, color pack, sidebar layout, auto-refresh, and app executable paths.',
  },
  network: {
    name: 'Network & Local Service Tab',
    desc: 'Configure WebSocket and reporting ports, auth tokens, and local network visibility.',
  },
  data: {
    name: 'Data Management Tab',
    desc: 'Open data/log folders, batch import/export accounts, WebDAV sync, and automatic backups.',
  },
  about: {
    name: 'About & Maintenance Tab',
    desc: 'Inspect version info, release history, update checks, and application reset.',
  },
};

const PLATFORM_SPECIFICS_VI: Record<
  string,
  {
    name: string;
    page: Page;
    authWays: string;
    specialTip: string;
    troubleshoot: string;
  }
> = {
  'github-copilot': {
    name: 'GitHub Copilot',
    page: 'github-copilot',
    authWays: 'đăng nhập OAuth trực tiếp trên trình duyệt hoặc nhập Token/JSON sao lưu',
    specialTip: 'Khi chuyển tài khoản, AMD+ tiêm phiên vào VS Code cục bộ; nên kiểm tra lại trạng thái biểu tượng Copilot ở góc dưới VS Code.',
    troubleshoot: 'Nếu VS Code chưa nhận tài khoản mới, hãy dùng nút Khởi động lại VS Code hoặc tạo Đa phiên bản tách biệt.',
  },
  cursor: {
    name: 'Cursor',
    page: 'cursor',
    authWays: 'nhập trực tiếp từ bản cài Cursor đang mở trên máy hoặc dán mã JWT/Token',
    specialTip: 'Dữ liệu chỉ được xử lý hoàn toàn cục bộ. Nên đóng các cửa sổ Cursor nền trước khi tiêm tài khoản mới.',
    troubleshoot: 'Nếu Cursor yêu cầu đăng nhập lại sau khi đổi, kiểm tra đường dẫn Cursor.exe trong Cài đặt → Chung.',
  },
  windsurf: {
    name: 'Devin / Windsurf',
    page: 'windsurf',
    authWays: 'đăng nhập OAuth, nhập từ phiên cục bộ hoặc nhập tệp JSON',
    specialTip: 'Theo dõi thanh tiến trình credit và chu kỳ đặt lại để chuyển sang tài khoản dự phòng trước khi hết hạn mức.',
    troubleshoot: 'Nếu không tự mở được ứng dụng, hãy chỉ định đường dẫn thực thi trong Cài đặt.',
  },
  kiro: {
    name: 'Kiro',
    page: 'kiro',
    authWays: 'đăng nhập OAuth, nhập cấu hình cục bộ hoặc tệp sao lưu JSON',
    specialTip: 'Có thể gắn nhãn (Tag) phân biệt tài khoản chính / phụ và bật Đa phiên bản để chạy nhiều workspace độc lập.',
    troubleshoot: 'Khi báo lỗi hết hạn phiên, bấm Làm mới Token hoặc đăng nhập lại OAuth cho tài khoản đó.',
  },
  grok: {
    name: 'Grok CLI',
    page: 'grok',
    authWays: 'nhập cookie/token phiên Grok hoặc nhập danh sách hàng loạt từ JSON',
    specialTip: 'Kiểm tra hạn mức từng nhóm model và sử dụng bộ lọc nhanh để chọn tài khoản còn nhiều lượt nhất.',
    troubleshoot: 'Nếu gặp mã lỗi 403/Cloudflare, hãy gán Proxy sạch riêng cho tài khoản trong mục Quản lý Proxy.',
  },
  zed: {
    name: 'Zed',
    page: 'zed',
    authWays: 'nhập phiên từ Zed cục bộ hoặc nhập Token/JSON đã lưu',
    specialTip: 'Theo dõi đồng thời hai chỉ số Completion và Chat còn lại để chọn tài khoản tối ưu.',
    troubleshoot: 'Đảm bảo Zed đã được đóng gọn trước khi ghi đè phiên đăng nhập mới.',
  },
  gemini_desktop: {
    name: 'Gemini Desktop',
    page: 'gemini-desktop',
    authWays: 'đăng nhập Google OAuth hoặc nhập tài khoản từ bộ nhớ cục bộ',
    specialTip: 'Hỗ trợ phân biệt tài khoản cá nhân và Google Workspace, kèm ghi chú và gán Proxy riêng.',
    troubleshoot: 'Nếu không cập nhật được quota, bấm làm mới từng tài khoản để kiểm tra lỗi xác thực Google.',
  },
  codebuddy: {
    name: 'CodeBuddy',
    page: 'codebuddy',
    authWays: 'đăng nhập OAuth hoặc nhập từ phiên CodeBuddy cục bộ',
    specialTip: 'Hỗ trợ điểm danh tự động (Check-in) và theo dõi điểm tín dụng sắp hết hạn.',
    troubleshoot: 'Kiểm tra nhật ký điểm danh nếu không thấy cộng thêm lượt mới.',
  },
  codebuddy_cn: {
    name: 'CodeBuddy CN',
    page: 'codebuddy-cn',
    authWays: 'đăng nhập khu vực CN hoặc nhập phiên cục bộ',
    specialTip: 'Tách biệt hoàn toàn kho tài khoản và điểm danh với bản quốc tế CodeBuddy.',
    troubleshoot: 'Đảm bảo chọn đúng đường dẫn bản CodeBuddy CN trong Cài đặt.',
  },
  qoder: {
    name: 'Qoder',
    page: 'qoder',
    authWays: 'đăng nhập OAuth hoặc nhập phiên từ Qoder cục bộ',
    specialTip: 'Hỗ trợ chuyển nhanh, gắn nhãn và chạy nhiều instance độc lập.',
    troubleshoot: 'Nếu không phát hiện tài khoản hiện tại, mở Qoder 1 lần rồi bấm Làm mới trên AMD+.',
  },
  qoder_cn: {
    name: 'Qoder CN',
    page: 'qoder-cn',
    authWays: 'đăng nhập khu vực CN hoặc nhập phiên Qoder CN cục bộ',
    specialTip: 'Quản lý tách biệt với Qoder quốc tế để tránh lẫn phiên đăng nhập.',
    troubleshoot: 'Kiểm tra kết nối mạng/Proxy nếu làm mới hạn mức bị quá thời gian.',
  },
  zcode: {
    name: 'ZCode',
    page: 'zcode',
    authWays: 'nhập từ ứng dụng ZCode cục bộ hoặc thêm mới qua OAuth/JSON',
    specialTip: 'Kết hợp nhóm tài khoản và Đa phiên bản để chạy nhiều dự án song song.',
    troubleshoot: 'Nếu đường dẫn ứng dụng bị thiếu, cấu hình lại trong Cài đặt → Chung.',
  },
  t3code: {
    name: 'T3 Code',
    page: 't3code',
    authWays: 'liên kết trực tiếp hồ sơ T3 Code và đồng bộ thống kê Token theo từng instance',
    specialTip: 'Dùng tab Thống kê Token ngay trên thanh tab để theo dõi chi tiêu từng phiên của T3 Code.',
    troubleshoot: 'Khi thấy biểu ngữ yêu cầu khởi động lại T3 Code, bấm nút Khởi động lại ngay trên thanh thông báo để áp dụng cấu hình.',
  },
  trae: {
    name: 'Trae',
    page: 'trae',
    authWays: 'đăng nhập OAuth, nhập phiên Trae cục bộ hoặc nhập JSON',
    specialTip: 'Hỗ trợ chuyển nhanh giữa các biến thể Trae / TraeWork / bản CN ngay tại bộ chuyển nhóm bên trái thanh tab.',
    troubleshoot: 'Nếu Trae vẫn giữ tài khoản cũ, đóng hẳn tiến trình nền Trae rồi bấm Chuyển lại.',
  },
  trae_solo: {
    name: 'TraeWork',
    page: 'trae-solo',
    authWays: 'nhập phiên TraeWork cục bộ hoặc OAuth/JSON',
    specialTip: 'Tách biệt hồ sơ với Trae thường để dùng song song hai môi trường.',
    troubleshoot: 'Kiểm tra đường dẫn thực thi TraeWork trong Cài đặt nếu nút khởi chạy báo thiếu đường dẫn.',
  },
  trae_cn: {
    name: 'Trae CN',
    page: 'trae-cn',
    authWays: 'đăng nhập Trae CN hoặc nhập từ máy cục bộ',
    specialTip: 'Dùng tính năng điểm danh (Check-in) để nhận lượt miễn phí đều đặn mỗi ngày.',
    troubleshoot: 'Nếu gặp lỗi mạng khi làm mới, thử chuyển chế độ Proxy phù hợp khu vực.',
  },
  trae_solo_cn: {
    name: 'TraeWork CN',
    page: 'trae-solo-cn',
    authWays: 'nhập phiên TraeWork CN cục bộ hoặc OAuth/JSON',
    specialTip: 'Chuyển nhanh giữa các bản Trae ngay từ menu thả xuống đầu thanh tab.',
    troubleshoot: 'Đóng cửa sổ TraeWork CN trước khi tiêm tài khoản để tránh xung đột tệp cấu hình.',
  },
  workbuddy: {
    name: 'WorkBuddy',
    page: 'workbuddy',
    authWays: 'đăng nhập OAuth hoặc nhập từ WorkBuddy cục bộ',
    specialTip: 'Chú ý huy hiệu điểm sắp hết hạn (Expiring Credits) để ưu tiên dùng trước khi bị thu hồi.',
    troubleshoot: 'Nếu báo đường dẫn không hợp lệ, hãy trỏ tới đúng file thực thi chính của WorkBuddy (không chọn node.exe).',
  },
  workbuddy_ai: {
    name: 'WorkBuddy AI',
    page: 'workbuddy_ai',
    authWays: 'nhập phiên WorkBuddy AI cục bộ hoặc qua OAuth/JSON',
    specialTip: 'Hỗ trợ tự kiểm tra lại trạng thái điểm và điểm danh tự động.',
    troubleshoot: 'Bấm Làm mới để đồng bộ lại số dư lượt khi vừa hoàn tất điểm danh.',
  },
  minimaxcode: {
    name: 'MiniMax Code',
    page: 'minimaxcode',
    authWays: 'đăng nhập OAuth, nhập khóa API hoặc tệp JSON sao lưu',
    specialTip: 'Có thể bật tự động điểm danh định kỳ và theo dõi lượt dùng ngay trên thẻ tài khoản.',
    troubleshoot: 'Nếu làm mới thất bại, kiểm tra lại thời hạn token hoặc kết nối Proxy.',
  },
};

const CORE_HANDBOOKS_VI: HandbookEntry[] = [
  {
    id: 'quick-start',
    category: 'getting-started',
    title: 'Bắt đầu nhanh trong 5 phút',
    tagline: 'Lộ trình 4 bước từ lúc mở AMD+ lần đầu đến khi làm chủ toàn bộ quy trình.',
    overview:
      'AMD+ V2.0.0 là trung tâm quản lý tài khoản AI đa nền tảng, tối ưu Context & Prompt Cache thời gian thực (SQLite FTS5 Zero-Overlap), điều phối Muse AI Studio trọn gói 7 tab, chạy đa phiên bản (Đa instance), Proxy Mihomo nhúng 100%, Desktop Pets HUD thông minh và bàn giao ngữ cảnh liên ứng dụng. Nếu mới dùng lần đầu, hãy đi theo đúng lộ trình 5 bước dưới đây để làm chủ toàn bộ tính năng chỉ trong vài phút.',
    uiMap: [
      {
        name: 'Thanh điều hướng bên trái (SideNav — không giới hạn hiển thị)',
        desc: 'Hiển thị đầy đủ mọi nền tảng AI đã chọn (Antigravity, Codex, Claude, Cursor, Gemini, Copilot, Muse AI...) mà không bị cắt ẩn, kèm nhóm công cụ hệ thống ở phía dưới (Bàn giao ngữ cảnh, Skill & Plugin, Jailbreaks, Proxy, 2FA, Sổ tay hướng dẫn, Cài đặt).',
      },
      {
        name: 'Chuông Thông báo & Thư phát hành V2.0.0',
        desc: 'Xem thư phát hành chính thức AMD+ V2.0.0 với đầy đủ danh sách nâng cấp, bảng so sánh V1.0.0 vs V2.0.0 và các nút mở nhanh từng phân hệ.',
      },
      {
        name: 'Thanh tiêu đề & nút Sổ tay (?) hợp nhất',
        desc: 'Mọi trang đều có nút (?) ngay cạnh tiêu đề; bấm vào bất cứ lúc nào để nhảy thẳng tới hướng dẫn chi tiết của đúng trang đó mà không làm mất dữ liệu đang thao tác.',
      },
      {
        name: 'AMD+ Engine V2.0.0 (Tự động đồng bộ ngầm)',
        desc: 'Không cần bấm đồng bộ thủ công: ngay khi mở AMD+.exe, hệ thống tự giải nén `amdpit-cli.exe` nhúng (hỗ trợ nâng cấp nóng kể cả khi Antigravity đang chạy) và đồng bộ plugin Zero-Overlap với `agy-fast`.',
      },
    ],
    steps: [
      'Mở Bảng điều khiển để xem toàn cảnh các nền tảng đang bật; bấm "Bố cục nền tảng" nếu muốn ẩn bớt nền tảng không dùng hoặc gom nhóm.',
      'Vào 1 nền tảng bạn dùng chính (ví dụ Antigravity IDE hoặc Codex), bấm "Thêm tài khoản" để đăng nhập OAuth hoặc nhập từ ứng dụng đang cài sẵn trên máy.',
      'Bấm "Làm mới" để đồng bộ hạn mức (quota), sau đó bấm "Chuyển / Kích hoạt" để thử đổi tài khoản và kiểm tra ứng dụng nhận phiên mới.',
      'Khi cần chạy song song nhiều tài khoản hoặc dùng công cụ nâng cao, mở các tab Đa phiên bản, Quản lý Proxy, Skill & Plugin hoặc Handoff & MCP Mesh.',
    ],
    tips: [
      'Nên làm quen trọn vẹn với 1 nền tảng trước khi nhập hàng loạt nhiều tài khoản.',
      'Trước khi thao tác xóa hoặc nhập hàng loạt, hãy vào Cài đặt → Quản lý dữ liệu để xuất 1 bản sao lưu JSON.',
      'Có thể bật Chế độ ẩn email (biểu tượng con mắt) khi quay màn hình hoặc chia sẻ ảnh chụp.',
    ],
    troubleshooting: [
      {
        issue: 'Ứng dụng báo thiếu đường dẫn khi bấm khởi chạy hoặc chuyển tài khoản',
        fix: 'Vào Cài đặt → Chung → Đường dẫn ứng dụng để tự quét hoặc chọn thủ công file .exe của ứng dụng đó.',
      },
      {
        issue: 'Không thấy nền tảng mong muốn trên thanh bên trái',
        fix: 'Bấm biểu tượng lưới "Thêm nền tảng" trên SideNav hoặc mở "Bố cục nền tảng" để ghim ra thanh bên.',
      },
    ],
    keywords: ['bat dau nhanh', 'nguoi moi', 'huong dan', 'quick start', 'onboarding', 'tong quan'],
    actions: [
      { id: 'go-dashboard', kind: 'navigate', page: 'dashboard', label: 'Mở Bảng điều khiển', primary: true },
      { id: 'go-overview', kind: 'navigate', page: 'overview', label: 'Mở Antigravity IDE' },
      { id: 'go-settings', kind: 'navigate', page: 'settings', label: 'Mở Cài đặt' },
    ],
  },
  {
    id: 'dashboard',
    category: 'getting-started',
    title: 'Bảng điều khiển tổng quan',
    tagline: 'Trung tâm quan sát nhanh trạng thái tài khoản, hạn mức và gợi ý chuyển đổi trên mọi nền tảng.',
    overview:
      'Bảng điều khiển tổng hợp số lượng tài khoản, tài khoản đang hoạt động và tài khoản đề xuất (còn nhiều quota nhất) của tất cả nền tảng AI vào một màn hình duy nhất, giúp bạn theo dõi và đổi tài khoản trong 1 cú bấm.',
    uiMap: [
      {
        name: 'Hàng thẻ thống kê đầu trang',
        desc: 'Hiển thị tổng số tài khoản, số nền tảng đang hoạt động và tình trạng đồng bộ chung.',
      },
      {
        name: 'Nút "Xem tất cả tài khoản"',
        desc: 'Chuyển sang chế độ liệt kê toàn bộ tài khoản của mọi nền tảng trên cùng một danh sách để lọc và so sánh nhanh.',
      },
      {
        name: 'Nút "Bố cục nền tảng"',
        desc: 'Tùy biến thứ tự hiển thị, ẩn/hiện từng nền tảng hoặc gom nhiều nền tảng vào một nhóm gọn gàng.',
      },
      {
        name: 'Thẻ từng nền tảng',
        desc: 'Gồm tài khoản đang dùng, thanh hạn mức, nút Làm mới, nút Gắn thẻ (Tag), nút Chuyển nhanh sang tài khoản đề xuất và nút đi tới trang chi tiết.',
      },
    ],
    steps: [
      'Quan sát thẻ nền tảng bạn đang dùng để kiểm tra % hạn mức còn lại và thời gian reset.',
      'Nếu tài khoản hiện tại gần cạn quota, bấm nút chuyển nhanh ngay tại mục "Tài khoản đề xuất" trên thẻ.',
      'Bấm tên nền tảng hoặc nút quản lý chi tiết trên thẻ để vào trang đầy đủ (thêm tài khoản, tạo Đa instance, cấu hình Proxy).',
      'Bấm "Bố cục nền tảng" ở góc trên bên phải để sắp xếp lại những nền tảng bạn hay dùng nhất lên đầu.',
    ],
    tips: [
      'Bảng điều khiển tối ưu cho việc quan sát và chuyển nhanh; mọi thao tác nâng cao (nhập/xuất, xóa, cấu hình sâu) hãy thực hiện trong trang riêng của nền tảng.',
      'Bấm biểu tượng thông báo (chuông) góc trên phải để xem các bản tin cập nhật mới từ hệ thống.',
    ],
    troubleshooting: [
      {
        issue: 'Thẻ nền tảng hiển thị trống hoặc số liệu quota cũ',
        fix: 'Bấm biểu tượng làm mới trên thẻ hoặc vào trang nền tảng đó và bấm "Làm mới tất cả".',
      },
    ],
    keywords: ['bang dieu khien', 'dashboard', 'tong quan', 'bo cuc', 'de xuat', 'chuyen nhanh'],
    actions: [
      { id: 'go-dashboard', kind: 'navigate', page: 'dashboard', label: 'Đi tới Bảng điều khiển', primary: true },
      { id: 'open-layout', kind: 'layout', label: 'Tùy chỉnh Bố cục nền tảng' },
    ],
  },
  {
    id: 'overview',
    category: 'accounts',
    title: 'Quản lý tài khoản Antigravity IDE',
    tagline: 'Quản lý trọn vòng đời tài khoản Antigravity: thêm mới, theo dõi quota, chuyển nhanh, nhóm, thẻ & thùng rác.',
    overview:
      'Trang chính để quản lý kho tài khoản Antigravity IDE & Antigravity Desktop. Hỗ trợ đồng bộ quota theo thời gian thực cho từng nhóm mô hình (Claude, Gemini...), gán Proxy, gắn nhãn, chia nhóm, chuyển đổi tài khoản 1 chạm và tự động chuyển khi hết hạn mức.',
    uiMap: [
      {
        name: 'Thanh tab chức năng phía trên',
        desc: 'Chuyển nhanh giữa 7 phân hệ của Antigravity: Tổng quan tài khoản, Mức dùng phiên, Chi tiết gọi, Đa phiên bản, Wakeup, Xác minh và AMD+ Engine.',
      },
      {
        name: 'Thanh công cụ lọc & sắp xếp',
        desc: 'Tìm kiếm theo email/ghi chú, lọc theo gói (Pro/Ultra/Free), lọc theo nhãn (Tag), đổi kiểu xem Lưới/Danh sách và ẩn/hiện email riêng tư.',
      },
      {
        name: 'Hành động trên từng thẻ tài khoản',
        desc: 'Chuyển/Kích hoạt tài khoản, Làm mới quota, Gán Proxy, Ghi chú, Gắn thẻ, Khởi chạy ứng dụng, Sao chép mã 2FA và Xóa vào Thùng rác.',
      },
      {
        name: 'Thanh chọn hàng loạt & Thùng rác',
        desc: 'Tích chọn nhiều tài khoản để làm mới, gắn nhãn, xuất JSON hoặc xóa cùng lúc; tài khoản vừa xóa có thể khôi phục trong Thùng rác.',
      },
    ],
    steps: [
      'Bấm nút "Thêm tài khoản" (+) để đăng nhập OAuth Google mới hoặc nhập hàng loạt từ tệp JSON / bản Antigravity đang chạy.',
      'Bấm "Làm mới tất cả" để đồng bộ hạn mức hiện tại và thời gian đặt lại cho toàn bộ danh sách.',
      'Dùng bộ lọc hoặc sắp xếp theo hạn mức cao nhất → bấm nút Chuyển (Play) trên thẻ tài khoản muốn kích hoạt.',
      'Mở biểu tượng Cài đặt nhanh trên thanh công cụ để thiết lập Tự động chuyển tài khoản (Auto-Switch) khi quota tụt dưới ngưỡng.',
    ],
    tips: [
      'Nên đặt ghi chú hoặc gắn Tag (ví dụ: "Chính", "Dự phòng", "Ultra") để tìm nhanh khi danh sách có nhiều tài khoản.',
      'Nếu dùng chế độ chuyển đổi mượt cho cả Antigravity Desktop và Antigravity IDE, hãy chọn đúng mục tiêu runtime trong bộ chuyển trên thanh công cụ.',
    ],
    troubleshooting: [
      {
        issue: 'Tài khoản báo cần xác thực lại (Reauth / 403) hoặc vi phạm điều khoản',
        fix: 'Bấm Làm mới lại 1 lần; nếu vẫn báo lỗi xác minh Google, chuyển sang tab "Xác minh" để lấy liên kết xác minh trực tiếp hoặc đăng nhập lại OAuth.',
      },
      {
        issue: 'Chuyển tài khoản xong nhưng Antigravity không tự nhận',
        fix: 'Đảm bảo đường dẫn Antigravity đã được nhận diện đúng và cho phép AMD+ khởi động lại ứng dụng sau khi chuyển.',
      },
    ],
    keywords: ['antigravity', 'tai khoan', 'quota', 'oauth', 'chuyen tai khoan', 'auto switch', 'tag', 'thung rac'],
    actions: [
      { id: 'go-overview', kind: 'navigate', page: 'overview', label: 'Mở Quản lý tài khoản', primary: true },
      { id: 'go-instances', kind: 'navigate', page: 'instances', label: 'Mở Đa phiên bản' },
      { id: 'go-wakeup', kind: 'navigate', page: 'wakeup', label: 'Mở Tác vụ Wakeup' },
    ],
  },
  {
    id: 'antigravity-usage',
    category: 'accounts',
    title: 'Thống kê Phiên & Token Usage',
    tagline: 'Phân tích trực quan lượng Token đầu vào/đầu ra, tỷ lệ Cache, chi phí ước tính và lịch sử từng cuộc hội thoại.',
    overview:
      'Trang phân tích dữ liệu sử dụng Antigravity theo thời gian thực. Giúp bạn biết chính xác mô hình nào đang tốn nhiều token nhất, hiệu quả bộ nhớ đệm (Cache Hit Rate) ra sao và xem chi tiết từng hội thoại.',
    uiMap: [
      {
        name: 'Bộ lọc khoảng thời gian & độ phân giải',
        desc: 'Chọn khung 24h, 7 ngày, 30 ngày hoặc toàn bộ thời gian; chuyển nhanh biểu đồ theo giờ/ngày.',
      },
      {
        name: 'Biểu đồ 3D / Xu hướng / Heatmap hoạt động',
        desc: 'Trực quan hóa nhịp độ dùng AI theo ngày trong tuần và tỷ trọng giữa các mô hình.',
      },
      {
        name: 'Danh sách hội thoại chi tiết',
        desc: 'Tìm kiếm theo tên phiên, sắp xếp theo tổng token hoặc thời gian gần nhất, bấm vào từng dòng để xem chi tiết phân bổ token.',
      },
    ],
    steps: [
      'Chọn khoảng thời gian muốn thống kê ở thanh bộ lọc phía trên.',
      'Quan sát thẻ tổng hợp Token, tỷ lệ Cache Hit và biểu đồ phân bổ theo mô hình.',
      'Bấm vào một phiên hội thoại bất kỳ trong danh sách bên dưới để mở bảng chi tiết từng lượt gọi.',
      'Nếu vừa đổi thư mục dữ liệu hoặc thiếu phiên mới, bấm nút "Đồng bộ / Xây dựng lại chỉ mục".',
    ],
    tips: [
      'Tỷ lệ Cache Hit cao giúp tiết kiệm đáng kể hạn mức quota trong các phiên làm việc dài.',
      'Dữ liệu tự cập nhật theo thời gian thực khi bạn đang chat trên Antigravity.',
    ],
    troubleshooting: [
      {
        issue: 'Biểu đồ trống không có số liệu',
        fix: 'Kiểm tra lại thư mục dữ liệu Antigravity ở nút chọn thư mục trên trang, sau đó bấm Đồng bộ lại.',
      },
    ],
    keywords: ['token usage', 'thong ke', 'session usage', 'bieu do', 'cache hit', 'chi phi', 'heatmap'],
    actions: [
      { id: 'go-ag-usage', kind: 'navigate', page: 'antigravity-usage', label: 'Mở Thống kê phiên', primary: true },
    ],
  },
  {
    id: 'antigravity-call-details',
    category: 'accounts',
    title: 'Chi tiết gọi mô hình (Call Details)',
    tagline: 'Theo dõi sát từng bước gọi API/công cụ, mã phản hồi, thời gian xử lý và chẩn đoán lỗi theo thời gian thực.',
    overview:
      'Bảng theo dõi chi tiết lịch sử các yêu cầu gọi mô hình AI theo từng bước thực thi. Rất hữu ích khi cần kiểm tra mô hình nào vừa được gọi, thời gian phản hồi bao lâu hoặc tìm nguyên nhân khi yêu cầu bị ngắt/chậm.',
    uiMap: [
      {
        name: 'Bộ chuyển nền tảng & bộ lọc trạng thái',
        desc: 'Lọc nhanh theo nền tảng, trạng thái thành công/lỗi hoặc tìm kiếm theo tên mô hình/từ khóa.',
      },
      {
        name: 'Bảng dòng thời gian từng bước gọi',
        desc: 'Hiển thị thời điểm, mô hình sử dụng, số token, độ trễ (ms) và trạng thái phản hồi.',
      },
      {
        name: 'Khung xem chi tiết bản ghi',
        desc: 'Bấm vào một dòng để xem đầy đủ thông tin payload, lỗi trả về hoặc sao chép nhanh phục vụ sửa lỗi.',
      },
    ],
    steps: [
      'Chọn nền tảng cần theo dõi ở thanh chip phía trên (mặc định là Antigravity).',
      'Dùng bộ lọc trạng thái (Tất cả / Lỗi / Thành công) hoặc ô tìm kiếm để khoanh vùng yêu cầu.',
      'Bấm vào dòng cần xem để kiểm tra mã lỗi, độ trễ và chi tiết bước xử lý.',
      'Bấm "Làm mới" bất kỳ lúc nào để nạp các lượt gọi mới nhất.',
    ],
    tips: [
      'Trên các trang nền tảng khác (Codex, Cursor, Copilot...), bạn cũng có thể bấm trực tiếp tab "Chi tiết gọi" trên thanh tab để mở nhanh cửa sổ này.',
    ],
    troubleshooting: [
      {
        issue: 'Chưa thấy bản ghi mới xuất hiện',
        fix: 'Thực hiện 1 lượt hỏi trên ứng dụng AI rồi bấm Làm mới; đảm bảo ứng dụng đang chạy đúng hồ sơ được AMD+ theo dõi.',
      },
    ],
    keywords: ['chi tiet goi', 'call details', 'log goi', 'do tre', 'debug api', 'truy vet'],
    actions: [
      { id: 'go-call-details', kind: 'navigate', page: 'antigravity-call-details', label: 'Mở Chi tiết gọi', primary: true },
    ],
  },
  {
    id: 'antigravity-ui-upgrade',
    category: 'tools',
    title: 'AMD+ Engine (V2.0.0) — Tối ưu Context, Pets & Nâng cấp Antigravity',
    tagline: 'Hợp nhất toàn bộ AMD+ Engine V2.0.0: Tối ưu Context/Token thời gian thực (Zero-Overlap với agy-fast), Prompt Cache 14 ngày, Desktop Pets HUD tự động nén & chuyển hội thoại mới, Theme CSS, Plugin & Discord RPC.',
    overview:
      'Trung tâm vận hành cốt lõi của AMD+ Engine V2.0.0 đóng gói 100% nội bộ bên trong đơn tệp AMD+.exe (không phụ thuộc nguồn ngoài). Gồm 2 lớp sức mạnh song song: (1) Lõi Context Engine Rust SQLite FTS5 tự động chống đọc lặp cả full-file lẫn ranged-slice, tự lập chỉ mục FTS5 khi chặn tệp >46KB/lockfile, tự ghi nhớ nhánh mã nguồn, đo Thuế Schema MCP riêng theo từng AI, chẩn đoán D1–D8 và hiển thị biểu đồ Prompt Cache + 14 ngày cập nhật tức thì; (2) Hệ sinh thái Antigravity Desktop với 11+ Thú cưng Chibi & Gundam HUD (có ô tích chọn tự động nén & chuyển cuộc trò chuyện mới khi gần đầy Context), Việt hóa Antigravity 100%, Ảnh nền/GIF động, Mod Khung Chat Động, Trình duyệt nội bộ và Discord RPC.',
    uiMap: [
      {
        name: 'Khối Tối ưu Context & Cache (Cập nhật tức thì & liên tục)',
        desc: 'Hiển thị 4 thẻ KPI trực quan (Token đã tiết kiệm, Context đã giải phóng từ FTS5/Hooks + Prompt Cache, Hiệu suất Prompt Cache, Thuế Schema MCP của riêng AI đang xem), 2 biểu đồ cột chồng tương tác (Sơ đồ 20 bước Cache gần nhất + Hiệu quả 14 ngày có nút chuyển chế độ Tổng hợp / Chỉ FTS5), bảng Nhật ký hoạt động tối ưu và thanh chẩn đoán hệ thống D1–D8.',
      },
      {
        name: 'Thẻ trạng thái AMD+ Engine V2.0.0 đầu trang',
        desc: 'Hiển thị tình trạng cài đặt trên Antigravity Desktop (Đã kích hoạt / Chưa cài / Cần vá lại sau khi Antigravity tự cập nhật) cùng nút Kích hoạt, Vá lại và Gỡ vá về nguyên bản 100%.',
      },
      {
        name: 'Desktop Pets HUD & Tự động nén + chuyển hội thoại mới',
        desc: 'Thú cưng sống động hiển thị tiến độ bước chạy, % Giới hạn Context, hạn mức 5h/Tuần và ô tích chọn "Tự động nén & chuyển chat mới" (mặc định bỏ tích; khi tích chọn và đạt ngưỡng 75–90%, Pet tự đợi xong lượt hiện tại → nén lịch sử thành Handoff Capsule → mở hội thoại mới → tự điền & tự gửi để AI tiếp tục chạy mạch lạc).',
      },
      {
        name: 'Tab Tính năng nổi bật, Theme Studio, Plugin Studio & Kho tiện ích',
        desc: 'Bật/tắt tức thì hai chiều với Antigravity: Việt hóa Antigravity 100%, Ảnh nền/GIF động, Mod Khung Chat Động, Clean Task Fork, Structured /compact, Gemini BYOK Caching, Trình duyệt Chromium nội bộ và Discord Rich Presence.',
      },
      {
        name: 'Tab Sao lưu & Khôi phục (Backup)',
        desc: 'Tự động tạo bản sao lưu `app.asar` gốc trước mỗi lần kích hoạt, cho phép khôi phục Antigravity nguyên bản 100% chỉ với 1 lần bấm.',
      },
    ],
    steps: [
      'Mở trang AMD+ Engine: lõi V2.0.0 tự động đồng bộ ngầm plugin `amd-plus` và nâng cấp nóng `amdpit-cli.exe` (không cần bấm nút cài đặt thủ công). Dữ liệu KPI & biểu đồ hiển thị tức thì và tự làm mới liên tục mỗi 12 giây.',
      'Bấm "Dọn Cache & Quét lại" bất kỳ lúc nào để xóa cache schema MCP cũ và mở mục "Chẩn đoán hệ thống D1–D8" kiểm tra sức khỏe SQLite FTS5, Hooks grouped và mức cộng sinh Zero-Overlap với `agy-fast`.',
      'Tại thẻ đầu trang, bấm "Kích hoạt AMD+ Engine" (hoặc "Vá lại" sau khi Antigravity cập nhật) rồi khởi động lại Antigravity Desktop một lần để nạp toàn bộ Pets HUD, Việt hóa và Plugin.',
      'Nếu muốn AI tự nén và mở cuộc trò chuyện mới thay cho gõ `/compact` thủ công: tích chọn "Tự động nén & chuyển chat mới" ngay trên HUD của Pet (hoặc trong thẻ Desktop Pets) và chọn ngưỡng % mong muốn (mặc định 85%). Bỏ tích bất cứ lúc nào để quay lại dùng `/compact` thủ công.',
    ],
    tips: [
      'Khi máy có cài `agy-fast`, AMD+ Engine V2.0.0 tự kích hoạt Zero-Overlap: chỉ eager tối đa 2 công cụ (`ctx_index`, `ctx_search`), bỏ qua 100% công cụ `mcp_agy-fast_*` trong hooks và luôn trả `decision: "allow"` cho thao tác hợp lệ để không xung đột.',
      'Khi `PreToolUse` chặn đọc nguyên tệp >46KB hoặc lockfile, lõi tự lập chỉ mục FTS5 ngay lập tức và trả sẵn mã `s1..sN` để AI truy vấn qua `ctx_search` không tốn bước trung gian.',
      'Bật "Tự động áp dụng lại sau khi cập nhật Antigravity" trong tab Sao lưu để giữ nguyên toàn bộ tùy biến sau mỗi đợt cập nhật Antigravity Desktop.',
    ],
    troubleshooting: [
      {
        issue: 'Thuế Schema MCP báo mức WARN hoặc CRITICAL (>8K–15K token/lượt)',
        fix: 'Tắt bớt các máy chủ MCP ít dùng trong cấu hình của đúng AI đó rồi bấm "Dọn Cache & Quét lại" để đo lại lượng token tiết kiệm mỗi lượt.',
      },
      {
        issue: 'Pets chưa tự nén khi gần đầy Context',
        fix: 'Kiểm tra ô tích chọn "Tự động nén & chuyển chat mới" trên Pets HUD đã được bật hay chưa (mặc định bỏ tích). Ngoài ra, hệ thống sẽ đợi AI trả lời xong lượt hiện tại mới tiến hành nén và mở chat mới để không cắt ngang công việc.',
      },
      {
        issue: 'Báo "Cần vá lại" sau khi Antigravity tự cập nhật',
        fix: 'Đóng Antigravity Desktop hoàn toàn rồi bấm nút "Vá lại" — mọi cài đặt theme, plugin và thú cưng của bạn vẫn được giữ nguyên.',
      },
    ],
    keywords: ['nang cap giao dien', 'bettergravity', 'engine', 'context engine', 'toi uu token', 'schema mcp', 'agy-fast', 'thu cung', 'pets', 'theme', 'discord'],
    actions: [
      { id: 'go-ag-ui', kind: 'navigate', page: 'antigravity-ui-upgrade', label: 'Mở AMD+ Engine V2.0.0', primary: true },
    ],
  },
  {
    id: 'instances',
    category: 'accounts',
    title: 'Ứng dụng đa phiên bản (Đa instance)',
    tagline: 'Chạy song song nhiều cửa sổ ứng dụng với thư mục dữ liệu và tài khoản hoàn toàn tách biệt.',
    overview:
      'Đa phiên bản tạo cho mỗi tài khoản một môi trường hồ sơ (User Data Dir) độc lập. Nhờ vậy bạn có thể mở cùng lúc tài khoản công việc và tài khoản cá nhân trên nhiều cửa sổ mà không phải đăng xuất qua lại và không làm lẫn dữ liệu.',
    uiMap: [
      {
        name: 'Bộ chọn ứng dụng mục tiêu',
        desc: 'Chuyển giữa các phiên bản ứng dụng (ví dụ Antigravity IDE / Antigravity Desktop) nếu nền tảng hỗ trợ nhiều bản.',
      },
      {
        name: 'Nút "Tạo phiên bản mới"',
        desc: 'Tạo mới bằng cách "Sao chép từ phiên bản nguồn" (khuyên dùng, giữ sẵn tiện ích/cài đặt) hoặc "Phiên bản trống" (sạch hoàn toàn).',
      },
      {
        name: 'Thẻ từng phiên bản (Instance Card)',
        desc: 'Hiển thị tên, tài khoản đang gắn, trạng thái Đang chạy/Đã dừng và các nút: Khởi chạy, Định vị cửa sổ, Dừng, Đổi tài khoản, Mở thư mục, Xóa.',
      },
    ],
    steps: [
      'Bấm "Tạo phiên bản mới", đặt tên gợi nhớ (ví dụ: "Dự án A - Tài khoản 2").',
      'Ưu tiên chọn chế độ "Sao chép từ phiên bản mặc định" để kế thừa sẵn giao diện và extension.',
      'Chọn tài khoản muốn gắn cố định cho phiên bản này trong danh sách tài khoản.',
      'Bấm "Khởi chạy" để mở cửa sổ độc lập; khi đang chạy có thể bấm "Định vị cửa sổ" để đưa ngay cửa sổ đó lên trước.',
    ],
    tips: [
      'Trước khi sao chép từ phiên bản nguồn, hãy đóng phiên bản nguồn để tránh tệp cơ sở dữ liệu bị khóa gây thiếu dữ liệu.',
      'Nếu tạo "Phiên bản trống", hãy khởi chạy 1 lần để ứng dụng tự khởi tạo thư mục nền rồi mới gắn tài khoản.',
    ],
    troubleshooting: [
      {
        issue: 'Không thể gắn tài khoản vào phiên bản trống vừa tạo',
        fix: 'Đây là cơ chế an toàn bình thường: hãy bấm Khởi chạy 1 lần cho ứng dụng tạo xong cấu trúc thư mục, đóng lại rồi gắn tài khoản.',
      },
      {
        issue: 'Khởi chạy báo không tìm thấy file thực thi',
        fix: 'Vào Cài đặt → Chung để chọn đúng file .exe thật của ứng dụng (lưu ý: bản Microsoft Store không hỗ trợ đa phiên bản độc lập).',
      },
    ],
    keywords: ['da phien ban', 'da instance', 'multi instance', 'chay song song', 'cach ly', 'mo nhieu cua so'],
    actions: [
      { id: 'go-instances', kind: 'navigate', page: 'instances', label: 'Mở Đa phiên bản', primary: true },
    ],
  },
  {
    id: 'wakeup',
    category: 'accounts',
    title: 'Tác vụ đánh thức (Wakeup Tasks)',
    tagline: 'Lập lịch tự động gửi lượt kích hoạt định kỳ hoặc ngay khi hạn mức vừa đặt lại.',
    overview:
      'Tác vụ đánh thức giúp gửi tự động một tin nhắn nhẹ tới các tài khoản đã chọn theo lịch (giờ cố định, chu kỳ phút/giờ, Cron, khi khởi động hoặc ngay khi Quota vừa reset) nhằm kích hoạt chu kỳ sử dụng sớm và theo dõi sức khỏe tài khoản liên tục.',
    uiMap: [
      {
        name: 'Nút "Tạo tác vụ mới"',
        desc: 'Thiết lập tên tác vụ, kiểu kích hoạt, mô hình thử nghiệm, câu prompt ngắn và danh sách tài khoản áp dụng.',
      },
      {
        name: 'Danh sách thẻ tác vụ',
        desc: 'Hiển thị trạng thái Bật/Tắt, lịch chạy kế tiếp, nút Chạy thử ngay, Chỉnh sửa, Xem lịch sử và Xóa.',
      },
      {
        name: 'Bảng lịch sử thực thi',
        desc: 'Lưu lại kết quả 100 lần chạy gần nhất (thành công, thất bại, thời lượng, thông báo lỗi chi tiết).',
      },
    ],
    steps: [
      'Bấm "Tạo tác vụ mới" và chọn kiểu lịch phù hợp (khuyên bắt đầu với "Theo giờ cố định" hoặc "Khi Quota đặt lại").',
      'Chọn mô hình nhẹ (như Flash) và chọn trước 1–2 tài khoản để thử nghiệm.',
      'Lưu tác vụ rồi bấm "Chạy thử ngay" để xác minh đường truyền và phản hồi thành công.',
      'Sau khi thấy kết quả xanh trong Lịch sử, bật công tắc tự động và mở rộng sang các tài khoản khác.',
    ],
    tips: [
      'Nên đặt thời gian hồi (cooldown) hợp lý khi dùng chế độ "Khi Quota đặt lại" để tránh gửi lặp liên tiếp.',
      'Giữ prompt thật ngắn (mặc định "hi") để tiết kiệm tối đa token.',
    ],
    troubleshooting: [
      {
        issue: 'Tác vụ chạy báo lỗi xác thực hoặc hết phiên',
        fix: 'Mở chi tiết lỗi trong Lịch sử thực thi; nếu thấy liên kết xác minh Google, bấm mở để xác nhận rồi làm mới tài khoản.',
      },
    ],
    keywords: ['wakeup', 'danh thuc', 'tac vu', 'hen gio', 'tu dong', 'cron', 'quota reset'],
    actions: [
      { id: 'go-wakeup', kind: 'navigate', page: 'wakeup', label: 'Mở Tác vụ Wakeup', primary: true },
      { id: 'go-verification', kind: 'navigate', page: 'verification', label: 'Mở Xác minh tài khoản' },
    ],
  },
  {
    id: 'verification',
    category: 'accounts',
    title: 'Xác minh tài khoản hàng loạt',
    tagline: 'Kiểm tra sức khỏe toàn bộ kho tài khoản cùng lúc và lấy ngay liên kết xác minh / khiếu nại khi gặp sự cố.',
    overview:
      'Trang Xác minh giúp chạy kiểm tra nhanh theo lô (batch) trên nhiều tài khoản để phân loại chính xác tài khoản nào hoạt động bình thường, tài khoản nào cần xác minh Google, bị hạn chế điều khoản (TOS) hay lỗi kết nối.',
    uiMap: [
      {
        name: 'Bộ chọn tài khoản & mô hình kiểm tra',
        desc: 'Lọc theo nhóm/tag/gói cước để chọn đúng tập tài khoản cần kiểm tra.',
      },
      {
        name: 'Thanh tiến độ trực tiếp & Bộ lọc kết quả',
        desc: 'Hiển thị số lượng Thành công / Cần xác minh / Vi phạm TOS / Thất bại theo thời gian thực.',
      },
      {
        name: 'Lịch sử các đợt kiểm tra',
        desc: 'Xem lại kết quả của những lần quét trước để so sánh tình trạng kho tài khoản.',
      },
    ],
    steps: [
      'Chọn mô hình kiểm tra và tích chọn nhóm tài khoản cần rà soát.',
      'Bấm "Bắt đầu xác minh" và theo dõi tiến độ từng tài khoản cập nhật trực tiếp.',
      'Bấm vào tab lọc "Cần xác minh" hoặc "Thất bại" để xem riêng các tài khoản có vấn đề.',
      'Với tài khoản có nút "Liên kết xác minh" hoặc "Khiếu nại", bấm trực tiếp để mở trình duyệt xử lý.',
    ],
    tips: [
      'Chạy kiểm tra thử trên nhóm nhỏ 3–5 tài khoản trước khi quét toàn bộ kho lớn.',
    ],
    troubleshooting: [
      {
        issue: 'Nhiều tài khoản cùng báo lỗi mạng cùng lúc',
        fix: 'Kiểm tra lại kết nối mạng hoặc cấu hình Proxy tổng trước khi đánh dấu tài khoản hỏng.',
      },
    ],
    keywords: ['xac minh', 'verification', 'kiem tra hang loat', 'tos', 'google verify', 'suc khoe tai khoan'],
    actions: [
      { id: 'go-verification', kind: 'navigate', page: 'verification', label: 'Mở trang Xác minh', primary: true },
    ],
  },
  {
    id: 'codex',
    category: 'accounts',
    title: 'Quản lý tài khoản Codex',
    tagline: 'Quản lý kho tài khoản ChatGPT/Codex, phiên làm việc, nhà cung cấp mô hình, Proxy và lịch sử hạn mức.',
    overview:
      'Không gian làm việc chuyên sâu cho OpenAI Codex CLI & ứng dụng Codex. Ngoài quản lý tài khoản OAuth/API Key, trang còn tích hợp Đa phiên bản, Wakeup, Quản lý phiên, Nhà cung cấp mô hình (Model Providers), Proxy và Dịch vụ API cục bộ.',
    uiMap: [
      {
        name: 'Bộ chuyển nhóm nền tảng & Thanh tab Codex',
        desc: 'Chuyển nhanh giữa Tổng quan, Đa phiên bản, Wakeup, Quản lý phiên, Nhà cung cấp, Proxy, Chi tiết gọi và menu "Thêm".',
      },
      {
        name: 'Thẻ tài khoản Codex',
        desc: 'Hiển thị gói (Plus/Team/Pro/API Key), hạn mức 5 giờ & 7 ngày, thời gian hồi, trạng thái Proxy và các nút chuyển/làm mới/nhật ký.',
      },
      {
        name: 'Nút "Thêm" (More)',
        desc: 'Chứa các công cụ chuyên sâu bổ sung và mục "Tùy chỉnh thanh tab" để ghim tab bạn hay dùng nhất ra ngoài.',
      },
    ],
    steps: [
      'Bấm "Thêm tài khoản" để đăng nhập OAuth ChatGPT, nhập từ CLI cục bộ hoặc thêm API Key nhà cung cấp ngoài.',
      'Bấm "Làm mới" để cập nhật hạn mức 5h/tuần và phát hiện giới hạn thiết bị nếu có.',
      'Bấm nút kích hoạt trên tài khoản muốn dùng để tiêm phiên vào Codex CLI / Desktop.',
      'Nếu muốn chia sẻ pool tài khoản qua một API endpoint nội bộ duy nhất, chuyển sang trang "Dịch vụ API cục bộ Codex".',
    ],
    tips: [
      'Có thể gắn Proxy riêng cho từng tài khoản Codex để tránh lỗi giới hạn vùng/IP khi chuyển nhiều tài khoản liên tục.',
      'Dùng tab "Nhà cung cấp mô hình" để quản lý thêm các endpoint tương thích OpenAI/DeepSeek/NewAPI.',
    ],
    troubleshooting: [
      {
        issue: 'Codex CLI không nhận đường dẫn hoặc báo lỗi phiên',
        fix: 'Kiểm tra đường dẫn Codex trong Cài đặt → Chung hoặc mở hộp thoại khôi phục đường dẫn tự động khi được gợi ý.',
      },
    ],
    keywords: ['codex', 'chatgpt', 'openai', 'api key', 'session', 'provider', 'quota 5h'],
    actions: [
      { id: 'go-codex', kind: 'navigate', page: 'codex', label: 'Mở Quản lý Codex', primary: true },
      { id: 'go-codex-api', kind: 'navigate', page: 'codex-api-service', label: 'Mở Dịch vụ API Codex' },
    ],
  },
  {
    id: 'codex-api-service',
    category: 'accounts',
    title: 'Dịch vụ API cục bộ Codex (Local Gateway)',
    tagline: 'Biến kho tài khoản Codex thành cổng API tương thích OpenAI/Claude Code chạy ngay trên máy nội bộ hoặc mạng LAN.',
    overview:
      'Cổng dịch vụ API cục bộ gom nhiều tài khoản Codex vào một Pool chung, tự động xoay vòng tài khoản khi hết hạn mức hoặc quá tải, hỗ trợ ánh xạ tên mô hình (Model Aliases) cho Claude Code / IDE và ghi lại nhật ký yêu cầu chi tiết.',
    uiMap: [
      {
        name: 'Bảng điều khiển Gateway & địa chỉ Endpoint',
        desc: 'Bật/tắt máy chủ cục bộ, xem địa chỉ `http://127.0.0.1:...` hoặc địa chỉ LAN và sao chép khóa API nội bộ.',
      },
      {
        name: 'Quản lý Pool tài khoản',
        desc: 'Chọn những tài khoản được tham gia phục vụ yêu cầu, xem tình trạng khỏe/bị giới hạn của cả nhóm.',
      },
      {
        name: 'Tab Ánh xạ mô hình (Model Aliases) & Nhật ký yêu cầu',
        desc: 'Cấu hình bí danh mô hình (ví dụ chuyển yêu cầu Claude Code sang model Codex) và theo dõi từng request đi qua cổng.',
      },
    ],
    steps: [
      'Vào tab Tài khoản/Pool để tích chọn các tài khoản Codex khỏe mạnh đưa vào nhóm phục vụ.',
      'Kiểm tra cổng (port) và khóa xác thực, sau đó bấm "Khởi động dịch vụ".',
      'Sao chép Base URL và API Key để dán vào công cụ lập trình (Cursor, Claude Code, Cline, Continue...).',
      'Theo dõi tab Nhật ký yêu cầu để kiểm tra tốc độ, số token và tự động chuyển tài khoản khi gặp giới hạn.',
    ],
    tips: [
      'Nên đưa ít nhất 2–3 tài khoản vào Pool để cơ chế tự động xoay vòng hoạt động liền mạch không bị gián đoạn.',
      'Nếu gặp thông báo cần khôi phục khóa Gateway, bấm nút tái tạo khóa ngay trong bảng cảnh báo.',
    ],
    troubleshooting: [
      {
        issue: 'Không khởi động được dịch vụ do trùng cổng (Port in use)',
        fix: 'Đổi sang số cổng khác chưa bị chiếm dụng rồi khởi động lại máy chủ cục bộ.',
      },
    ],
    keywords: ['codex api service', 'gateway', 'local api', 'pool', 'model alias', 'lan', 'claude code'],
    actions: [
      { id: 'go-codex-api', kind: 'navigate', page: 'codex-api-service', label: 'Mở Dịch vụ API Codex', primary: true },
    ],
  },
  {
    id: 'claude',
    category: 'accounts',
    title: 'Quản lý tài khoản Claude (Desktop & CLI)',
    tagline: 'Quản lý tập trung tài khoản Claude Desktop, Claude Code CLI, Đa phiên bản và Free Claude.',
    overview:
      'Hỗ trợ đầy đủ quy trình quản lý tài khoản cho cả ứng dụng Claude Desktop và dòng lệnh Claude CLI: đăng nhập OAuth, nhập từ máy cục bộ, nhập API Key, theo dõi hạn mức phiên, chạy Đa phiên bản và chuyển nhanh sang Free Claude.',
    uiMap: [
      {
        name: 'Bộ chuyển Claude Desktop / Claude CLI',
        desc: 'Chuyển ngữ cảnh quản lý giữa phiên bản Desktop và phiên bản dòng lệnh CLI.',
      },
      {
        name: 'Thanh tab (Tổng quan / Đa phiên bản / Free Claude)',
        desc: 'Truy cập kho tài khoản, tạo môi trường Claude tách biệt hoặc mở nhanh công cụ Free Claude.',
      },
      {
        name: 'Thanh công cụ nhập & chuyển tài khoản',
        desc: 'Nhập trực tiếp phiên đang đăng nhập trên máy, đăng nhập OAuth mới hoặc nhập JSON hàng loạt.',
      },
    ],
    steps: [
      'Chọn đúng mục tiêu Claude Desktop hoặc Claude CLI ở bộ chuyển nền tảng.',
      'Bấm "Thêm tài khoản" để nhập từ phiên cục bộ đang có hoặc đăng nhập tài khoản mới.',
      'Kiểm tra hạn mức, gắn nhãn phân loại và bấm Chuyển khi cần đổi tài khoản.',
      'Nếu muốn chạy nhiều cửa sổ Claude Desktop cùng lúc, mở tab "Đa phiên bản" (yêu cầu đường dẫn file Claude.exe thật).',
    ],
    tips: [
      'Trên Windows, bản Claude cài từ Microsoft Store chỉ dùng được cho phiên bản mặc định; để chạy Đa phiên bản hãy cài bản bộ cài `.exe` chuẩn.',
    ],
    troubleshooting: [
      {
        issue: 'Claude CLI không nhận tài khoản sau khi chuyển',
        fix: 'Mở một cửa sổ terminal mới để nạp lại biến môi trường và tệp cấu hình phiên vừa cập nhật.',
      },
    ],
    keywords: ['claude', 'claude desktop', 'claude cli', 'claude code', 'free claude'],
    actions: [
      { id: 'go-claude', kind: 'navigate', page: 'claude', label: 'Mở Claude Desktop', primary: true },
      { id: 'go-claude-cli', kind: 'navigate', page: 'claude-cli', label: 'Mở Claude CLI' },
      { id: 'go-free-claude', kind: 'navigate', page: 'free-claude', label: 'Mở Free Claude' },
    ],
  },
  {
    id: 'free-claude',
    category: 'tools',
    title: 'Free Claude Server (Proxy cục bộ)',
    tagline: 'Khởi chạy và cấu hình máy chủ Free Claude nội bộ để kết nối tới Claude Code, Cursor và các công cụ AI.',
    overview:
      'Trang điều khiển trọn gói dịch vụ Free Claude chạy tại địa chỉ cục bộ (`http://127.0.0.1:8082`). Cho phép tự động cài đặt phụ thuộc cần thiết, bật/tắt server, mở trang quản trị `/admin` và sao chép nhanh cấu hình kết nối cho client.',
    uiMap: [
      {
        name: 'Trạng thái Server & nút Khởi chạy / Dừng',
        desc: 'Hiển thị máy chủ đang chạy hay tạm dừng cùng địa chỉ Server URL và Admin URL.',
      },
      {
        name: 'Các tab Điều khiển / Hướng dẫn tích hợp / Nhật ký',
        desc: 'Quản lý tài nguyên, xem sẵn lệnh cấu hình cho Claude Code CLI và theo dõi log vận hành trực tiếp.',
      },
    ],
    steps: [
      'Bấm "Khởi chạy Free Claude Server" tại tab Tổng quan (máy chủ chạy hoàn toàn nội bộ trong AMD+, không cần cài Python/uv rời).',
      'Vào tab "Nhà cung cấp" cấu hình API Key cho các provider miễn phí/nhanh bạn có (Groq, Cerebras, OpenRouter, NVIDIA NIM, Google AI Studio…) và bấm Lưu.',
      'Vào tab "Định tuyến" ánh xạ tên model Claude (`opus`, `sonnet`, `haiku`) sang provider mong muốn; Anthropic 4-breakpoint prompt caching được tự động tối ưu.',
      'Vào tab "API & Tích hợp" sao chép biến môi trường (`ANTHROPIC_BASE_URL=http://127.0.0.1:8082`, `ANTHROPIC_API_KEY=...`) dán vào Claude Code CLI, Cursor hoặc Codex, hoặc mở trực tiếp trong In-App Terminal.',
    ],
    tips: [
      'Nếu đổi cổng chạy server, nhớ cập nhật lại cổng tương ứng trong cấu hình IDE/CLI của bạn.',
    ],
    troubleshooting: [
      {
        issue: 'Server không khởi chạy được hoặc tắt ngay sau khi bật',
        fix: 'Kiểm tra bảng nhật ký (Logs) ngay trên trang để xem có bị trùng cổng 8082 hoặc thiếu runtime không.',
      },
    ],
    keywords: ['free claude', 'proxy claude', '8082', 'anthropic', 'server cuc bo'],
    actions: [
      { id: 'go-free-claude', kind: 'navigate', page: 'free-claude', label: 'Mở Free Claude', primary: true },
    ],
  },
  {
    id: 'muse',
    category: 'accounts',
    title: 'Muse AI Studio & Quản lý tài khoản (Trọn gói 7 Tab)',
    tagline: 'Quản lý kho tài khoản Muse (Direct Noise_XX), Studio tạo ảnh/video/hỏi đáp & chuỗi kéo dài video, Hàng loạt CSV/TXT, Thư viện, Nhân viên 7-Step Swap và Cổng Local/LAN API + MCP 33 công cụ.',
    overview:
      'Phân hệ Muse AI được tích hợp trọn gói 100% nội bộ ngay bên trong AMD+.exe với thanh 7 tab ngang đồng bộ hoàn toàn font chữ, màu sắc và danh sách chọn chuẩn AMD+. Toàn bộ cookie đăng nhập được mã hóa cục bộ bằng Windows DPAPI, hỗ trợ đăng nhập cô lập WebView2, tự động xoay vòng tài khoản rảnh, nối dài video liên tục 1–6 bước, quản trị đội Nhân viên AI kèm chuyển tài khoản 7 bước an toàn không mất bộ nhớ, và mở cổng REST/MCP Streamable HTTP kèm OAuth 2.1 mã ghép đôi 6 chữ số.',
    uiMap: [
      {
        name: '1. Trò chuyện — Sáng tạo Ảnh, Video & Hỏi đáp',
        desc: 'Hộp soạn thảo prompt trực quan hỗ trợ chọn nhanh chế độ Ảnh / Video / Hỏi đáp, chọn tài khoản cố định hoặc Tự động xoay vòng, và 4 gợi ý khởi đầu nhanh.',
      },
      {
        name: '1b. Studio — Dựng video bằng AMD+ Studio',
        desc: 'Chọn ảnh/video trong Thư viện theo thứ tự rồi bấm "Tạo dự án" để AMD+ Studio đặt chúng nối tiếp trên timeline; mở dự án trong cửa sổ AMD+ Studio để dựng, xem khung hình đầu, và "Xuất MP4" để đưa video thành phẩm về Thư viện.',
      },
      {
        name: '2. Hàng chờ (Queue) — Theo dõi tiến trình trực tiếp',
        desc: 'Lọc tác vụ theo trạng thái (Tất cả, Hỏi đáp, Đang chạy, Chờ, Cần xem, Lỗi, Xong, Đã huỷ), xem trước thumbnail 16:9, thời gian chạy và nút Thử lại / Huỷ hàng loạt.',
      },
      {
        name: '3. Hàng loạt (Batches) — Chạy hàng trăm prompt từ TXT/CSV',
        desc: 'Tạo lô mới bằng cách nhập trực tiếp hoặc tải tệp `.txt`/`.csv`, chọn loại Ảnh/Video/Hỏi đáp và chia đều tự động cho các tài khoản Muse sẵn sàng.',
      },
      {
        name: '4. Thư viện (Library) — Quản lý ảnh & video đã tạo',
        desc: 'Lưới media cục bộ có bộ lọc theo Loại, Lô, Tài khoản, Yêu thích và ô tìm kiếm; bấm vào từng sản phẩm để mở Lightbox xem lớn, tải/mở thư mục hoặc bấm Kéo dài video (Extend Chain +1 đến +6 bước nối tiếp).',
      },
      {
        name: '5. Tài khoản (Accounts) — Quản trị & Proxy riêng',
        desc: 'Thêm tài khoản bằng WebView2 cô lập hoặc dán cookie thủ công (mã hóa DPAPI), gắn Proxy HTTP/HTTPS/SOCKS5 cố định, kiểm tra hạn mức Quota, tạm dừng hoặc tiếp tục từng tài khoản.',
      },
      {
        name: '6. Nhân viên (Employees) — Quản trị tri thức & 7-Step Swap',
        desc: 'Tạo nhân viên AI chuyên biệt kèm kho tệp tri thức CAS SHA-256, lưu tới 30 bản chụp nhanh (Snapshot), xuất/nhập gói ZIP, giao việc đánh số tự động và Chuyển tài khoản 7 bước (Merge/Clean) có sao lưu tự động.',
      },
      {
        name: '7. API & Cài đặt — Cổng Local/LAN MCP 33 công cụ & OAuth 2.1',
        desc: 'Bật cổng máy chủ nội bộ (127.0.0.1 hoặc LAN 0.0.0.0, mặc định cổng 47821), quản lý API Key phân quyền (`read` / `generate` / `staff`), tạo mã ghép đôi OAuth 2.1 và sao chép nhanh cấu hình MCP.',
      },
    ],
    steps: [
      'Bước 1 (Tài khoản): Vào tab "Tài khoản", bấm "Đăng nhập WebView2" (hoặc dán cookie thủ công) để thêm tài khoản Muse đầu tiên; nếu dùng nhiều tài khoản nên gán thêm Proxy riêng cho từng tài khoản.',
      'Bước 2 (Tạo nội dung): Chuyển sang tab "Trò chuyện" để nhập mô tả ảnh/video/hỏi đáp (hoặc vào "Hàng loạt" nhập danh sách prompt `.txt`/`.csv`), sau đó theo dõi tiến độ trực tiếp ở tab "Hàng chờ".',
      'Bước 3 (Khai thác & nối dài): Mở tab "Thư viện" để xem lại toàn bộ sản phẩm đã tải về máy, đánh dấu Yêu thích hoặc dùng "Extend Chain" kéo dài video thêm 1–6 đoạn liền mạch; sang tab "Studio" để ghép chúng thành video bằng AMD+ Studio.',
      'Bước 4 (Nhân viên & MCP): Dùng tab "Nhân viên" để đóng gói tri thức và chuyển tài khoản 7 bước an toàn; bật cổng ở tab "API & Cài đặt" nếu muốn Antigravity/Claude/Codex gọi trực tiếp 33 công cụ Muse qua MCP.',
    ],
    tips: [
      'Gán Proxy cố định khác nhau cho từng tài khoản Muse khi chạy song song nhiều lô để tránh cảnh báo `ANOMALY_REPORTED`.',
      'Trước khi Chuyển tài khoản 7 bước, hệ thống luôn chụp Snapshot tự động nên bạn có thể hoàn tác nguyên trạng bất cứ lúc nào nếu đổi ý.',
      'Chế độ "Tài khoản: Tự động xoay vòng" tự động né tài khoản đang bận, hết quota hoặc đang tạm dừng.',
    ],
    troubleshooting: [
      {
        issue: 'Hàng chờ Studio tạm dừng do phát hiện bất thường (ANOMALY_REPORTED)',
        fix: 'Mở cửa sổ WebView2 "Tiếp quản thủ công" (Takeover) trên tài khoản gặp lỗi để xác minh trực tiếp rồi bấm tiếp tục hàng chờ.',
      },
      {
        issue: 'Cổng API cục bộ :47821 báo trùng cổng hoặc từ chối truy cập LAN',
        fix: 'Đổi số cổng khác trong Tab 4, bật tùy chọn lắng nghe LAN và tạo lại mã ghép đôi 6 chữ số nếu kết nối từ máy khác trong mạng nội bộ.',
      },
    ],
    keywords: ['muse', 'muse4ai', 'studio', 'video', 'extend chain', 'nhan vien', '7-step swap', 'mcp', 'oauth', 'noise'],
    actions: [
      { id: 'go-muse', kind: 'navigate', page: 'muse', label: 'Mở Muse AI', primary: true },
    ],
  },
  {
    id: 'qwen',
    category: 'accounts',
    title: 'Qwen AI Studio — Trò chuyện Local GGUF & API',
    tagline: 'Khung chat Qwen AI đồng bộ giao diện AMD+: chạy mô hình GGUF cục bộ qua llama-server hoặc kết nối Ollama, LM Studio, Alibaba Qwen Cloud kèm Bộ nhớ FTS5, Skills và Đo tốc độ.',
    overview:
      'Phân hệ Qwen AI tích hợp trực tiếp trong AMD+ hỗ trợ cả hai chế độ vận hành: chạy cục bộ bằng llama-server.exe (tự nhận diện GPU NVIDIA, chọn mức suy nghĩ Low/Medium/High/Ultra) và kết nối API tương thích OpenAI (Ollama, LM Studio, Qwen Cloud DashScope). Toàn bộ hội thoại, dự án, bộ nhớ 5 ngăn và kỹ năng (.md) được lưu cục bộ bằng SQLite WAL + FTS5 và giữ nguyên phiên làm việc nền (Keep-Alive) khi bạn chuyển sang mục khác.',
    uiMap: [
      {
        name: '1. Trò chuyện (Chat)',
        desc: 'Hỗ trợ Markdown, bảng, sao chép mã nguồn, khung suy nghĩ (Thinking) gập mở, đính kèm tệp/ảnh bằng kéo thả hoặc Ctrl+V, chọn 4 mức Thinking Effort và tự nén ngữ cảnh (Compact).',
      },
      {
        name: '2. Bộ nhớ (Memory)',
        desc: 'Kho tri thức lâu dài 5 ngăn (Sở thích, Dự án, Sự kiện, Quyết định, Quy tắc) có tìm kiếm FTS5 và nút bật/tắt tự nạp vào prompt.',
      },
      {
        name: '3. Skills (.md)',
        desc: 'Tạo, chỉnh sửa và kích hoạt bộ chỉ dẫn chuyên biệt dưới dạng Markdown để tái sử dụng nhanh cho các tác vụ lặp lại.',
      },
      {
        name: '4. Đo tốc độ (Benchmark)',
        desc: 'Chạy bài kiểm tra suy luận thực tế để đo tốc độ sinh token (tok/s), thời gian phản hồi đầu tiên (TTFT) và so sánh cấu hình mô hình.',
      },
      {
        name: '5. Cài đặt & Model',
        desc: 'Chuyển đổi nhanh giữa Local llama-server và API (preset sẵn Ollama, LM Studio, Qwen Cloud), cấu hình đường dẫn tệp GGUF, số tầng GPU, kích thước context và kiểm tra kết nối.',
      },
    ],
    steps: [
      'Bước 1: Mở tab "Cài đặt & Model", chọn chế độ "API tương thích OpenAI" (chọn nhanh Ollama / LM Studio / Qwen Cloud và nhập API Key nếu cần) hoặc chế độ "Local GGUF" (trỏ tới llama-server.exe và tệp .gguf).',
      'Bước 2: Bấm "Lưu cấu hình" và "Khởi động máy chủ" (nếu dùng Local) hoặc "Kiểm tra kết nối" (nếu dùng API).',
      'Bước 3: Quay về tab "Trò chuyện", tạo hội thoại mới, chọn mức suy nghĩ phù hợp và bắt đầu nhắn tin hoặc dán ảnh/tệp trực tiếp.',
    ],
    tips: [
      'Bạn có thể chuyển sang các mục khác trong AMD+ khi Qwen đang trả lời — chế độ Keep-Alive sẽ giữ nguyên luồng stream mà không làm mất câu trả lời.',
      'Dùng nút "Nén ngữ cảnh" khi hội thoại quá dài để tự tóm tắt lịch sử và tiết kiệm tối đa bộ nhớ GPU/API token.',
    ],
    troubleshooting: [
      {
        issue: 'Báo lỗi không kết nối được máy chủ khi gửi tin nhắn',
        fix: 'Vào tab "Cài đặt & Model" kiểm tra xem máy chủ Local đã bấm Khởi động chưa, hoặc đường dẫn Endpoint / API Key ở chế độ API đã đúng và phản hồi HTTP 200 chưa.',
      },
    ],
    keywords: ['qwen', 'qwen4', 'chat ai', 'llama-server', 'gguf', 'ollama', 'lm studio', 'thinking', 'memory', 'benchmark'],
    actions: [
      { id: 'go-qwen', kind: 'navigate', page: 'qwen', label: 'Mở Qwen AI', primary: true },
    ],
  },
  {
    id: 'proxy-management',
    category: 'tools',
    title: 'Quản lý Proxy & Chẩn đoán mạng',
    tagline: 'Quản lý nguồn Proxy (HTTP/SOCKS5/Subscription), phân bổ riêng cho từng tài khoản và kiểm tra kết nối trực tiếp.',
    overview:
      'Hệ thống quản lý Proxy tập trung tích hợp sẵn lõi Mihomo / Sing-box. Cho phép nhập nhiều nút Proxy, kiểm tra tốc độ & quốc gia IP, gán Proxy riêng cho từng tài khoản AI để tránh xung đột IP và theo dõi lưu lượng/nhật ký theo thời gian thực.',
    uiMap: [
      {
        name: 'Tab Tài nguyên Proxy',
        desc: 'Thêm thủ công, nhập liên kết Subscription/URL, quét kiểm tra độ trễ (ping) và đặt nút mặc định.',
      },
      {
        name: 'Tab Tài khoản (Phân bổ Proxy)',
        desc: 'Xem danh sách tài khoản theo từng nền tảng và gán/gỡ nút Proxy riêng biệt cho từng tài khoản.',
      },
      {
        name: 'Nút "Công cụ" (Cài đặt / Nhật ký / Kết nối)',
        desc: 'Mở tầng chẩn đoán chuyên sâu: kiểm tra tốc độ Upload/Download, xem các kết nối đang mở, bảo vệ quốc gia IP và cài đặt lõi Proxy.',
      },
    ],
    steps: [
      'Ở tab "Tài nguyên", bấm thêm nút Proxy thủ công (HTTP/SOCKS5/VMess/VLESS/Trojan...) hoặc nhập đường dẫn Subscription.',
      'Chạy kiểm tra độ trễ (Test) để lọc ra các nút nhanh, ổn định và đúng quốc gia mong muốn.',
      'Chuyển sang tab "Tài khoản", chọn nền tảng cần gán rồi chọn nút Proxy tương ứng cho từng tài khoản.',
      'Bấm nút "Công cụ" ở góc trên bên phải nếu cần xem Nhật ký yêu cầu hoặc giám sát băng thông kết nối.',
    ],
    tips: [
      'Bật tính năng bảo vệ quốc gia (Country Guard) để tránh vô tình dùng IP vùng bị chặn khi gọi API AI.',
      'Có thể bấm trực tiếp biểu tượng quả cầu Proxy ngay trên thẻ từng tài khoản để nhảy thẳng tới mục phân bổ tài khoản đó.',
    ],
    troubleshooting: [
      {
        issue: 'Kiểm tra Proxy báo quá thời gian (Timeout)',
        fix: 'Xác minh lại cổng, mật khẩu hoặc thử nút khác; kiểm tra tab Nhật ký trong mục Công cụ để xem chi tiết lỗi bắt tay mạng.',
      },
    ],
    keywords: ['proxy', 'mihomo', 'sing-box', 'socks5', 'ip', 'subscription', 'chan doan', 'ket noi'],
    actions: [
      { id: 'go-proxy', kind: 'navigate', page: 'proxy-management', label: 'Mở Quản lý Proxy', primary: true },
    ],
  },
  {
    id: 'handoff-mesh',
    category: 'tools',
    title: 'Bàn giao ngữ cảnh & MCP Mesh đa-AI',
    tagline: 'Tự động nén phiên AI sắp hết context và kết nối MCP chia sẻ phân tích/phân công việc giữa Antigravity, Codex, Claude, Cursor...',
    overview:
      'Giải quyết triệt để tình trạng đầy bộ nhớ ngữ cảnh (Context Limit) và làm việc rời rạc giữa nhiều ứng dụng AI. Watchdog theo dõi các phiên AI đang chạy, tự động tạo bản nén ngữ cảnh (Handoff Capsule) khi sắp chạm ngưỡng và đồng bộ qua MCP Mesh để AI khác tiếp quản ngay lập tức không mất mạch.',
    uiMap: [
      {
        name: 'Giám sát & Auto-Handoff',
        desc: 'Xem trực tiếp các phiên AI đang mở, % context đã dùng, % quota còn lại và nút nén bàn giao thủ công 1 chạm.',
      },
      {
        name: 'Kho bản nén Handoff (Capsules)',
        desc: 'Lưu trữ bản tóm tắt mục tiêu, việc đã xong, tệp đang sửa và bước tiếp theo; sao chép nhanh hoặc gửi thẳng sang AI khác.',
      },
      {
        name: 'MCP Mesh (Phân công việc & Khóa tệp)',
        desc: 'Tạo nhiệm vụ giao việc giữa các AI, chia sẻ bản phân tích mã nguồn dùng chung (Artifacts) và xem khóa tệp tránh 2 AI sửa đè cùng 1 file.',
      },
      {
        name: 'Kết nối App (1-Click MCP) & Công cụ nền',
        desc: 'Gắn MCP `amdpit-mesh` và Skill bàn giao chỉ với 1 chạm (tự sao lưu `.amd-backup`), đồng thời kiểm tra/cài nhanh Node.js, npm, Git, uv, `amdpit-cli` và các IDE/CLI AI ngay trong app.',
      },
      {
        name: 'Chạy IDE & CLI trong App (In-App Runner)',
        desc: 'Chạy tập trung Claude Code, Codex, Gemini CLI và Free Claude trên nhiều tab terminal ngay trong AMD+ không mở tràn lan cửa sổ ngoài.',
      },
    ],
    steps: [
      'Bước 1 — Chuẩn bị công cụ: Mở tab "Kết nối App (1-Click MCP)", kiểm tra mục Công cụ nền và cài nhanh các IDE/CLI AI còn thiếu trực tiếp trong AMD+.',
      'Bước 2 — Bật cầu nối MCP 1-Click: Bấm "Kết nối 1-Click" cho từng ứng dụng AI đã cài để tự động gắn `amdpit-mesh` và Skill bàn giao.',
      'Bước 3 — Nén ngay hoặc Chuyển trực tiếp: Khi phiên sắp chạm giới hạn context/quota, bấm "Nén ngay" (hoặc để Watchdog tự nén), sau đó bấm → AI đích để tiếp quản ngay không mất mạch.',
      'Bước 4 — Làm việc tập trung: Theo dõi mọi phiên CLI đang chạy ngay tại tab "Chạy IDE & CLI trong App" và quản lý khóa tệp tại tab "MCP Mesh & Phân công".',
    ],
    tips: [
      'Bật tùy chọn đồng bộ tệp workspace kèm tự động thêm vào `.git/info/exclude` để các AI đọc chung ngữ cảnh mà không làm bẩn `git status`.',
      'Dùng tab Terminal tích hợp để chạy nhiều CLI AI song song mà không cần mở hàng loạt cửa sổ CMD bên ngoài.',
    ],
    troubleshooting: [
      {
        issue: 'Ứng dụng AI chưa tự nhận bản nén Handoff mới',
        fix: 'Vào tab Cầu nối Bridge kiểm tra trạng thái MCP & Skill của ứng dụng đó đã xanh chưa, sau đó khởi động lại ứng dụng AI để nạp MCP Server.',
      },
    ],
    keywords: ['handoff', 'mcp mesh', 'ban giao', 'nen ngu canh', 'capsule', 'watchdog', 'bridge', 'terminal'],
    actions: [
      { id: 'go-handoff', kind: 'navigate', page: 'handoff-mesh', label: 'Mở Handoff & MCP Mesh', primary: true },
    ],
  },
  {
    id: 'skills-plugins',
    category: 'tools',
    title: 'Quản lý Skill & Plugin',
    tagline: 'Bật/tắt 1 chạm toàn bộ bộ Skill, Extra Packs, Plugin gốc và Custom Skill cho từng ứng dụng AI.',
    overview:
      'Quản lý tập trung thư mục Skill và Plugin của tất cả ứng dụng AI cài trên máy (Antigravity, Claude Code, Codex, Cursor, Windsurf, Gemini CLI...). Chỉ cần chọn ứng dụng AI đích rồi gạt công tắc để cài đặt hoặc gỡ bỏ đúng thư mục chuẩn.',
    uiMap: [
      {
        name: 'Thanh tab chọn ứng dụng AI đích',
        desc: 'Hiển thị chấm xanh cho các ứng dụng đã phát hiện trên máy cùng số lượng Skill (s) và Plugin (p) hiện có.',
      },
      {
        name: 'Bộ lọc tìm kiếm, Danh mục & Nguồn gốc',
        desc: 'Lọc theo giai đoạn quy trình (Điều phối, Lập kế hoạch, Xây dựng, Kiểm chứng, Đánh giá...) hoặc theo nguồn (Built-in, Plugin, Tùy chỉnh, Workspace).',
      },
      {
        name: 'Gói cài nhanh (Full Pack & Extra Packs)',
        desc: 'Cài đặt đồng loạt toàn bộ bộ Skill chuẩn hoặc các gói mở rộng chuyên sâu kèm lệnh cài MCP/CLI gợi ý.',
      },
      {
        name: 'Quản lý Plugin gốc & Custom Skill',
        desc: 'Bật/tắt hoặc gỡ các Skill tùy chỉnh, xem danh sách thư mục đã quét và mở nhanh thư mục Skill trong Explorer.',
      },
    ],
    steps: [
      'Chọn ứng dụng AI bạn muốn cấu hình ở hàng tab phía trên.',
      'Dùng thanh tìm kiếm hoặc bộ lọc danh mục để tìm Skill cần dùng, sau đó gạt công tắc Bật để cài tự động vào đúng thư mục.',
      'Nếu muốn cài toàn bộ bộ công cụ chuẩn nhanh chóng, bật công tắc "Full Pack" hoặc mở khu vực "Extra Packs".',
      'Nếu dự án có Skill cục bộ riêng, nhập đường dẫn thư mục dự án (Workspace) rồi nhấn Enter / Làm mới để quét thêm.',
    ],
    tips: [
      'Bấm nút "Mở thư mục Skill" ở góc trên phải khi bạn muốn tự chỉnh sửa trực tiếp tệp `SKILL.md`.',
      'Nên tắt bớt các Skill không dùng để giữ ngữ cảnh khởi tạo của AI gọn nhẹ và nhanh hơn.',
    ],
    troubleshooting: [
      {
        issue: 'Bật Skill xong nhưng ứng dụng AI chưa hiện trong danh sách',
        fix: 'Tải lại phiên hoặc mở cuộc trò chuyện mới trong ứng dụng AI để đọc lại thư mục Skill vừa ghi.',
      },
    ],
    keywords: ['skill', 'plugin', 'extra pack', 'workspace', 'thu muc skill', 'custom skill'],
    actions: [
      { id: 'go-skills', kind: 'navigate', page: 'skills-plugins', label: 'Mở Skill & Plugin', primary: true },
    ],
  },
  {
    id: 'jailbreaks',
    category: 'tools',
    title: 'Thư viện Prompt Jailbreaks',
    tagline: 'Kho mẫu prompt Markdown phân loại sẵn theo từng hãng và mô hình AI — tìm nhanh, xem trước, sao chép và tải về.',
    overview:
      'Thư viện tổng hợp sẵn các mẫu prompt chuyên dụng định dạng Markdown được phân loại rõ theo từng hãng và dòng mô hình AI. Bạn có thể lọc tức thì, xem trước toàn bộ nội dung ngay trong app, sao chép 1 chạm hoặc tải thành tệp `.md`.',
    uiMap: [
      {
        name: 'Ô tìm kiếm & Thanh danh mục hãng/mô hình',
        desc: 'Tìm theo tên tệp `.md`, hãng AI hoặc tên mô hình; bấm từng thẻ danh mục để lọc nhanh.',
      },
      {
        name: 'Thẻ từng tệp prompt',
        desc: 'Hiển thị tên tệp, danh mục, đoạn xem trước ngắn, số dòng/dung lượng cùng 3 nút: Xem đầy đủ, Sao chép và Tải xuống.',
      },
      {
        name: 'Cửa sổ Xem trước toàn văn',
        desc: 'Đọc chi tiết nội dung Markdown định dạng rõ ràng và sao chép ngay từ cửa sổ xem trước.',
      },
    ],
    steps: [
      'Chọn danh mục hãng/mô hình AI ở thanh pill phía trên hoặc gõ từ khóa vào ô tìm kiếm.',
      'Bấm "Xem" trên thẻ để đọc toàn bộ nội dung prompt trước khi sử dụng.',
      'Bấm "Sao chép" để copy nhanh vào khay nhớ tạm, hoặc bấm "Tải về" để lưu thành file `.md`.',
    ],
    tips: [
      'Nhấn phím `Esc` để đóng nhanh cửa sổ xem trước nội dung.',
      'Bấm "Làm mới" nếu bạn vừa bổ sung thêm tệp Markdown mới vào thư mục dữ liệu.',
    ],
    troubleshooting: [
      {
        issue: 'Danh sách trống hoặc không tải được thư mục mẫu',
        fix: 'Bấm nút "Làm mới" góc trên phải để đọc lại danh mục từ bộ tài nguyên đi kèm ứng dụng.',
      },
    ],
    keywords: ['jailbreaks', 'prompt', 'markdown', 'sao chep', 'thu vien prompt'],
    actions: [
      { id: 'go-jailbreaks', kind: 'navigate', page: 'jailbreaks', label: 'Mở Jailbreaks', primary: true },
    ],
  },
  {
    id: '2fa',
    category: 'tools',
    title: 'Kho xác thực 2FA / MFA (TOTP)',
    tagline: 'Tạo mã xác thực 6 số tự động, quét/dán ảnh mã QR và lưu trữ cục bộ an toàn cho mọi tài khoản.',
    overview:
      'Công cụ quản lý mã bảo mật 2 lớp (TOTP) tích hợp ngay trong AMD+. Hỗ trợ nhập khóa bí mật (Secret Key), dán chuỗi `otpauth://`, tải hoặc dán trực tiếp ảnh chụp mã QR (Ctrl+V), lấy mã 6 số tự đếm ngược và liên kết nhanh với tài khoản AI.',
    uiMap: [
      {
        name: 'Khu vực Tra cứu nhanh & Quét QR',
        desc: 'Ô nhập Secret/`otpauth://`, nút "Tải ảnh QR", nút "Lưu vào mục yêu thích" và nút lấy mã tức thì.',
      },
      {
        name: 'Biểu tượng (i) Thông tin bảo mật lưu trữ',
        desc: 'Rê chuột vào để xem cơ chế lưu trữ hoàn toàn cục bộ trên thiết bị.',
      },
      {
        name: 'Bảng Danh sách 2FA đã lưu',
        desc: 'Hiển thị tên tài khoản, mã 6 số cập nhật theo chu kỳ 30 giây, thanh đếm ngược, nút sao chép 1 chạm, chỉnh sửa, xuất mã QR và xóa.',
      },
    ],
    steps: [
      'Dán khóa bí mật (Secret Key) hoặc đường dẫn `otpauth://` vào ô nhập — hoặc bấm "Tải ảnh QR" / nhấn `Ctrl+V` để dán ảnh QR từ khay nhớ tạm.',
      'Bấm "Tra cứu" để xem ngay mã 6 số hiện tại và thời gian còn lại.',
      'Bấm "Lưu vào mục yêu thích" và đặt nhãn gợi nhớ để sử dụng lâu dài không cần nhập lại.',
      'Mỗi khi đăng nhập cần mã 2FA, chỉ cần bấm trực tiếp vào mã 6 số trong bảng để tự động sao chép.',
    ],
    tips: [
      'Bạn có thể sao lưu danh sách 2FA cùng dữ liệu ứng dụng tại Cài đặt → Quản lý dữ liệu để không bị mất mã khi đổi máy.',
      'Nếu mã sắp hết giờ (còn dưới 5 giây), đợi thanh đếm ngược xoay sang mã mới rồi bấm sao chép để tránh lỗi hết hạn khi dán.',
    ],
    troubleshooting: [
      {
        issue: 'Mã 6 số nhập vào trang web báo không hợp lệ',
        fix: 'Kiểm tra đồng hồ hệ thống Windows đã bật "Đặt thời gian tự động" (Set time automatically) chưa — TOTP yêu cầu giờ hệ thống chính xác.',
      },
      {
        issue: 'Không nhận diện được ảnh QR khi tải lên',
        fix: 'Cắt gọn ảnh chỉ lấy vùng vuông mã QR rõ nét, đủ độ tương phản rồi dán lại.',
      },
    ],
    keywords: ['2fa', 'mfa', 'totp', 'qr code', 'ma 6 so', 'otpauth', 'bao mat'],
    actions: [
      { id: 'go-2fa', kind: 'navigate', page: '2fa', label: 'Mở Kho 2FA / MFA', primary: true },
    ],
  },
  {
    id: 'activity-history',
    category: 'system',
    title: 'Lịch sử hoạt động',
    tagline: 'Dòng thời gian mọi thao tác trong AMD+: chuyển tài khoản, cài/gỡ, bật/tắt, cài đặt, sao lưu, khởi chạy phiên bản…',
    overview:
      'AMD+ tự ghi lại các thao tác thay đổi trạng thái vào tệp JSONL theo ngày (giữ 30 ngày) trong thư mục dữ liệu `activity/`. Không ghi token, mật khẩu hay khóa API. Dùng để quan sát, kiểm tra và bảo trì.',
    uiMap: [
      { name: 'Thẻ thống kê', desc: 'Số hoạt động hôm nay, 7 ngày, số lỗi và số lần cài/gỡ trong 7 ngày.' },
      { name: 'Bộ lọc', desc: 'Lọc theo khoảng thời gian, nhóm, trạng thái, nền tảng và tìm kiếm nhanh.' },
      { name: 'Dòng thời gian', desc: 'Nhóm theo ngày, bấm vào từng dòng để xem chi tiết.' },
    ],
    steps: [
      'Chọn khoảng thời gian và nhóm cần xem.',
      'Gõ từ khóa để tìm thao tác cụ thể (vd: install, switch, codex).',
      'Bấm "Xuất" để lưu kết quả ra JSON/CSV khi cần gửi báo cáo lỗi.',
    ],
    tips: ['Kết hợp với trang Nhật ký để đối chiếu thời điểm lỗi xảy ra.'],
    troubleshooting: [
      { issue: 'Không thấy hoạt động mới', fix: 'Bấm "Làm mới". Hoạt động được ghi nền nên có thể trễ vài trăm mili giây.' },
    ],
    keywords: ['lich su', 'hoat dong', 'activity', 'audit', 'bao tri'],
    actions: [
      { id: 'go-activity', kind: 'navigate', page: 'activity-history', label: 'Mở Lịch sử hoạt động', primary: true },
    ],
  },
  {
    id: 'storage-usage',
    category: 'system',
    title: 'Dung lượng',
    tagline: 'Xem AMD+ chiếm bao nhiêu dung lượng: chương trình, dữ liệu, bộ nhớ đệm, nhật ký và từng thành phần đã cài.',
    overview:
      'Quét các thư mục AMD+ sử dụng trên máy và hiển thị dung lượng từng phần kèm đường dẫn. Có thể mở thư mục, xem chi tiết và dọn nhật ký cũ / lịch sử hoạt động.',
    uiMap: [
      { name: 'Thẻ tổng', desc: 'Tổng dung lượng AMD+ đang dùng, dung lượng trống ổ đĩa và thanh phân bổ theo nhóm.' },
      { name: 'Danh sách chi tiết', desc: 'Từng mục với đường dẫn, số tệp, nút Mở, Dọn (khi được phép) và Chi tiết thư mục con.' },
    ],
    steps: ['Bấm "Quét lại" để cập nhật số liệu.', 'Bấm "Chi tiết" để xem thư mục con chiếm nhiều nhất.', 'Dùng "Dọn" cho nhật ký cũ hoặc lịch sử hoạt động.'],
    tips: ['Gỡ thành phần không dùng (CLI, Proxy Engine, plugin…) tại trang tương ứng để giải phóng dung lượng.'],
    troubleshooting: [
      { issue: 'Số liệu ghi là ước tính', fix: 'Thư mục quá lớn nên việc quét dừng sớm để không làm chậm máy; số liệu vẫn gần đúng.' },
    ],
    keywords: ['dung luong', 'o dia', 'storage', 'disk', 'don dep'],
    actions: [{ id: 'go-storage', kind: 'navigate', page: 'storage-usage', label: 'Mở Dung lượng', primary: true }],
  },
  {
    id: 'system-logs',
    category: 'system',
    title: 'Nhật ký hệ thống',
    tagline: 'Xem, lọc và theo dõi trực tiếp nhật ký app.log, codex-api.log và các tệp chẩn đoán.',
    overview:
      'Đọc trực tiếp các tệp nhật ký do AMD+ quản lý (giữ 3 ngày). Hỗ trợ lọc theo cấp độ, tìm kiếm, theo dõi trực tiếp, sao chép, xuất tệp và mở thư mục nhật ký.',
    uiMap: [
      { name: 'Chọn tệp & cấp độ', desc: 'Chọn tệp nhật ký, lọc INFO/WARN/ERROR và số dòng hiển thị.' },
      { name: 'Bảng nhật ký', desc: 'Cột thời gian, cấp độ (có màu), nhóm và nội dung.' },
    ],
    steps: [
      'Chọn tệp nhật ký cần xem.',
      'Bật "Theo dõi trực tiếp" để tự cập nhật khi có dòng mới.',
      'Sao chép hoặc xuất nhật ký khi cần gửi hỗ trợ.',
    ],
    tips: ['Lọc ERROR để tìm nhanh nguyên nhân lỗi.'],
    troubleshooting: [
      { issue: 'Nhật ký trống', fix: 'Bấm "Mở thư mục" để kiểm tra tệp có tồn tại; nhật ký cũ hơn 3 ngày được tự xóa.' },
    ],
    keywords: ['nhat ky', 'log', 'logs', 'app.log', 'loi', 'bao tri'],
    actions: [
      { id: 'go-system-logs', kind: 'navigate', page: 'system-logs', label: 'Mở Nhật ký', primary: true },
    ],
  },
  {
    id: 'api-relay',
    category: 'tools',
    title: 'API Relay & Tra cứu hạn mức API Key',
    tagline: 'Kiểm tra nhanh số dư, hạn mức sử dụng và danh sách mô hình khả dụng của API Key trung chuyển.',
    overview:
      'Trang hỗ trợ kiểm tra trực tiếp tình trạng và hạn mức còn lại của API Key trên dịch vụ API Relay / APIKEY.FUN, lưu danh sách key thường dùng cục bộ và xem đầy đủ các mô hình AI mà key đó được phép gọi.',
    uiMap: [
      {
        name: 'Ô nhập API Key & các nút ẩn/hiện, sao chép, xóa',
        desc: 'Nhập key dạng ẩn bảo mật, bấm nút con mắt để xem rõ hoặc bấm sao chép nhanh.',
      },
      {
        name: 'Bảng thông tin hạn mức & danh sách Model',
        desc: 'Hiển thị tổng hạn mức, đã sử dụng, còn lại và danh sách toàn bộ model khả dụng.',
      },
      {
        name: 'Kho Key đã lưu cục bộ',
        desc: 'Lưu lại nhiều key khác nhau để chuyển qua lại kiểm tra trong 1 cú bấm.',
      },
    ],
    steps: [
      'Dán API Key vào ô nhập ở khu vực tra cứu.',
      'Bấm nút Kiểm tra hạn mức để xem số dư còn lại và thời hạn sử dụng.',
      'Bấm xem danh sách mô hình để kiểm tra model bạn cần có được key hỗ trợ hay không.',
      'Lưu key vào danh sách cục bộ nếu thường xuyên cần đối chiếu.',
    ],
    tips: [
      'Không chia sẻ màn hình khi đang bật chế độ hiện rõ API Key.',
    ],
    troubleshooting: [
      {
        issue: 'Tra cứu báo khóa không hợp lệ hoặc lỗi kết nối',
        fix: 'Kiểm tra lại xem có dư khoảng trắng ở đầu/cuối API Key không và xác nhận đường truyền mạng ổn định.',
      },
    ],
    keywords: ['api relay', 'apikey.fun', 'tra cuu key', 'han muc api', 'so du'],
    actions: [
      { id: 'go-api-relay', kind: 'navigate', page: 'api-relay', label: 'Mở API Relay', primary: true },
    ],
  },
  {
    id: 'settings',
    category: 'system',
    title: 'Cài đặt hệ thống & Quản lý dữ liệu',
    tagline: 'Tùy biến giao diện, ngôn ngữ, tự động làm mới, đường dẫn ứng dụng, mạng cục bộ, WebDAV và sao lưu/khôi phục.',
    overview:
      'Trung tâm cấu hình toàn bộ hành vi của AMD+, chia thành 4 tab rõ ràng: Chung, Mạng, Quản lý dữ liệu và Giới thiệu. Mọi thay đổi được lưu bền vững và đồng bộ ngay lập tức.',
    uiMap: [
      {
        name: 'Tab Chung (General)',
        desc: 'Đổi ngôn ngữ (Tiếng Việt / English...), chọn chủ đề Sáng/Tối/Theo hệ thống, gói màu, bố cục thanh bên (Cổ điển/Nổi), trang khởi động, tần suất tự làm mới, ngưỡng cảnh báo quota và đường dẫn thực thi các ứng dụng AI.',
      },
      {
        name: 'Tab Mạng (Network)',
        desc: 'Bật/tắt máy chủ WebSocket, dịch vụ báo cáo cục bộ, cấu hình cổng (port) và tạo mã token bảo vệ.',
      },
      {
        name: 'Tab Quản lý dữ liệu (Data)',
        desc: 'Mở nhanh thư mục dữ liệu & thư mục `logs`, sao lưu tự động, đồng bộ đám mây qua WebDAV, chuyển giao (nhập/xuất) tài khoản giữa nhiều máy và kiểm tra dung lượng lưu trữ.',
      },
      {
        name: 'Tab Giới thiệu (About)',
        desc: 'Xem phiên bản hiện tại, kiểm tra cập nhật, xem lịch sử phát hành và nút "Đặt lại ứng dụng" khi cần đưa về mặc định sạch.',
      },
    ],
    steps: [
      'Vào tab "Chung" để chọn Ngôn ngữ, Giao diện (Sáng/Tối) và kiểm tra đường dẫn các ứng dụng AI bạn sử dụng.',
      'Điều chỉnh tần suất tự làm mới và ngưỡng cảnh báo quota (gợi ý 20%) phù hợp thói quen làm việc.',
      'Vào tab "Quản lý dữ liệu" để bật sao lưu định kỳ hoặc cấu hình WebDAV nếu bạn dùng AMD+ trên nhiều máy tính.',
      'Nếu thay đổi cổng trong tab "Mạng", lưu lại và khởi động lại AMD+ để áp dụng cổng mới.',
    ],
    tips: [
      'Khi ứng dụng AI không tự tìm thấy đường dẫn, chọn thủ công đúng file `.exe` trong tab Chung là cách ổn định nhất.',
      'Bật "Giảm chuyển động (Reduced Motion)" trong tab Chung nếu bạn muốn giao diện tối giản hiệu ứng trên máy cấu hình thấp.',
    ],
    troubleshooting: [
      {
        issue: 'Cần gửi nhật ký lỗi để kiểm tra sự cố',
        fix: 'Vào Cài đặt → Quản lý dữ liệu → Mở thư mục dữ liệu → mở thư mục `logs` và xem tệp `app.log` mới nhất (nhớ che thông tin nhạy cảm trước khi chia sẻ).',
      },
    ],
    keywords: ['cai dat', 'settings', 'ngon ngu', 'giao dien', 'duong dan', 'webdav', 'sao luu', 'logs', 'reset'],
    actions: [
      { id: 'go-settings', kind: 'navigate', page: 'settings', label: 'Mở Cài đặt', primary: true },
      { id: 'open-layout', kind: 'layout', label: 'Mở Bố cục nền tảng' },
    ],
  },
  {
    id: 'data-and-privacy',
    category: 'system',
    title: 'Sao lưu, Nhập/Xuất, Bảo mật & Khắc phục sự cố',
    tagline: 'Quy trình an toàn khi di chuyển dữ liệu sang máy mới, bảo vệ quyền riêng tư và xử lý nhanh khi gặp lỗi.',
    overview:
      'Tổng hợp các thực hành tốt nhất giúp bạn bảo toàn toàn bộ kho tài khoản, mã 2FA và cấu hình khi nâng cấp hoặc chuyển máy, đồng thời biết cách tự đọc nhật ký xử lý sự cố nhanh chóng.',
    uiMap: [
      {
        name: 'Chế độ ẩn thông tin nhạy cảm (Privacy Mode)',
        desc: 'Nút con mắt trên thanh công cụ các trang tài khoản giúp che một phần email/tên đăng nhập ngay lập tức.',
      },
      {
        name: 'Nhập / Xuất JSON & WebDAV Sync',
        desc: 'Xuất toàn bộ hoặc từng phần danh sách tài khoản ra tệp JSON chuẩn hoặc đồng bộ mã hóa lên WebDAV.',
      },
      {
        name: 'Trình xem Nhật ký (Log Viewer) & Thư mục logs',
        desc: 'Xem trực tiếp log hoạt động ngay trong ứng dụng hoặc mở tệp `app.log` trong thư mục dữ liệu.',
      },
    ],
    steps: [
      'Trước mọi thao tác xóa nhiều hoặc nhập danh sách lớn, vào Cài đặt → Quản lý dữ liệu và xuất một bản sao lưu dự phòng.',
      'Khi cần chuyển sang máy tính khác, dùng tính năng Xuất/Nhập tài khoản hoặc cấu hình chung một máy chủ WebDAV.',
      'Khi gặp lỗi bất thường, mở nút Nhật ký (Log) hoặc vào Cài đặt → Quản lý dữ liệu → Mở thư mục dữ liệu → thư mục `logs`.',
      'Kiểm tra khoảng 20–30 dòng cuối trong tệp `app.log` mới nhất để xác định nguyên nhân (mạng, đường dẫn, token hết hạn...).',
    ],
    tips: [
      'Luôn che toàn bộ Token, Cookie, API Key và Email trước khi gửi đoạn log ra bên ngoài.',
      'Nếu không may xóa nhầm tài khoản, kiểm tra ngay biểu tượng Thùng rác trên trang quản lý tài khoản để khôi phục.',
    ],
    troubleshooting: [
      {
        issue: 'Báo lỗi tệp cấu hình bị hỏng (File Corrupted)',
        fix: 'Làm theo hướng dẫn ngay trên hộp thoại cảnh báo để mở thư mục chứa tệp lỗi và khôi phục từ bản sao lưu gần nhất.',
      },
    ],
    keywords: ['sao luu', 'nhap xuat', 'bao mat', 'rieng tu', 'khac phuc su co', 'logs', 'app.log', 'backup'],
    actions: [
      { id: 'go-settings', kind: 'navigate', page: 'settings', label: 'Mở Cài đặt dữ liệu', primary: true },
      { id: 'go-overview', kind: 'navigate', page: 'overview', label: 'Mở Quản lý tài khoản' },
    ],
  },
];

function buildPlatformHandbookVi(platformKey: string): HandbookEntry | null {
  const info = PLATFORM_SPECIFICS_VI[platformKey];
  if (!info) return null;
  return {
    id: `platform:${platformKey}`,
    category: 'accounts',
    title: `Quản lý tài khoản ${info.name}`,
    tagline: `Thêm, theo dõi hạn mức, chuyển nhanh và chạy đa phiên bản cho ${info.name}.`,
    overview: `Trang quản lý tập trung toàn bộ tài khoản ${info.name}. Bạn có thể ${info.authWays}, theo dõi hạn mức sử dụng, gắn nhãn/nhóm, cấu hình Proxy riêng và chạy nhiều phiên bản độc lập nếu nền tảng hỗ trợ.`,
    uiMap: [
      {
        name: 'Bộ chuyển nhóm nền tảng & Thanh tab',
        desc: `Chuyển nhanh giữa ${info.name} và các nền tảng cùng nhóm, hoặc chuyển sang tab Đa phiên bản, Chi tiết gọi và các công cụ mở rộng.`,
      },
      {
        name: 'Thanh tìm kiếm, lọc gói & nhãn',
        desc: 'Tìm nhanh tài khoản theo email/tên, lọc theo gói dịch vụ hoặc Tag và bật chế độ ẩn email riêng tư.',
      },
      {
        name: 'Thẻ tài khoản & nút thao tác',
        desc: 'Bấm Làm mới để cập nhật quota, bấm Chuyển để tiêm tài khoản vào ứng dụng, hoặc gắn Tag/Ghi chú/Proxy riêng.',
      },
    ],
    steps: [
      `Bấm "Thêm tài khoản" để ${info.authWays}.`,
      'Bấm "Làm mới tất cả" để đồng bộ hạn mức và thời gian đặt lại mới nhất.',
      'Chọn tài khoản còn nhiều hạn mức nhất và bấm nút Chuyển/Kích hoạt để áp dụng ngay.',
      'Nếu cần dùng song song nhiều tài khoản, chuyển sang tab "Đa phiên bản" để tạo hồ sơ tách biệt.',
    ],
    tips: [
      info.specialTip,
      'Nên gắn Tag và xuất sao lưu JSON định kỳ trước khi thực hiện thao tác xóa hàng loạt.',
    ],
    troubleshooting: [
      {
        issue: `Không kích hoạt hoặc không đồng bộ được tài khoản ${info.name}`,
        fix: info.troubleshoot,
      },
    ],
    keywords: [platformKey, info.name.toLowerCase(), 'tai khoan', 'quota', 'chuyen tai khoan', 'da phien ban'],
    actions: [
      { id: `go-${platformKey}`, kind: 'navigate', page: info.page, label: `Mở ${info.name}`, primary: true },
      { id: 'go-proxy', kind: 'navigate', page: 'proxy-management', label: 'Quản lý Proxy' },
    ],
  };
}

function buildEnglishFallback(viEntry: HandbookEntry): HandbookEntry {
  const enTitles: Record<string, { title: string; tagline: string; overview: string }> = {
    'quick-start': {
      title: 'Quick Start (5 Minutes)',
      tagline: 'Four clear steps to get productive with AMD+ right away.',
      overview:
        'AMD+ unifies multi-platform AI account switching, isolated multi-instances, proxy routing, Skill/Plugin management, and cross-app MCP Handoff Mesh.',
    },
    dashboard: {
      title: 'Dashboard Overview',
      tagline: 'Monitor every AI platform at a glance and switch to recommended accounts in one click.',
      overview:
        'Aggregates total accounts, active sessions, remaining quota, and recommended backups across all enabled platforms.',
    },
    overview: {
      title: 'Antigravity IDE Account Management',
      tagline: 'Add accounts, track real-time model quotas, switch sessions, tag, group, and auto-switch.',
      overview:
        'Full account lifecycle workspace for Antigravity IDE and Desktop with OAuth/JSON import, real-time quota sync, recycle bin, and quick auto-switch rules.',
    },
    'antigravity-usage': {
      title: 'Session & Token Usage Analytics',
      tagline: 'Track input/output tokens, cache hit rate, estimated cost, and per-conversation breakdowns.',
      overview:
        'Visualizes live token usage trends, model shares, and activity heatmaps so you can optimize context efficiency.',
    },
    'antigravity-call-details': {
      title: 'Model Call Details',
      tagline: 'Inspect per-step model calls, latency, status codes, and diagnostic payloads in real time.',
      overview:
        'Live step-by-step trace of AI model invocations to diagnose slow responses or errors quickly.',
    },
    'antigravity-ui-upgrade': {
      title: 'AMD+ Engine (V2.0.0)',
      tagline: 'Real-time Context & Prompt Cache Optimizer (Zero-Overlap with agy-fast), Auto-Compact Desktop Pets HUD, Themes, Plugins & Discord RPC.',
      overview:
        'All-in-one AMD+ Engine V2.0.0 embedded inside AMD+.exe: SQLite FTS5 context compression, D1–D8 diagnostics, 11+ interactive Desktop Pets with optional auto-compact & new-chat handoff, 15-language localization, themes, plugins, and safe app.asar backups.',
    },
    instances: {
      title: 'Multi-Instance Manager',
      tagline: 'Run multiple isolated app windows side by side with separate accounts and profiles.',
      overview:
        'Creates dedicated profile directories so work and personal accounts never collide or overwrite each other.',
    },
    wakeup: {
      title: 'Wakeup Tasks',
      tagline: 'Schedule automated wakeup pings on fixed schedules, intervals, or quota resets.',
      overview:
        'Keeps accounts warm and monitors availability automatically with full execution history.',
    },
    verification: {
      title: 'Batch Account Verification',
      tagline: 'Verify account health in batches and surface direct verification/appeal links.',
      overview:
        'Quickly classifies accounts into Healthy, Verification Required, TOS Restricted, or Failed.',
    },
    codex: {
      title: 'Codex Account Management',
      tagline: 'Manage ChatGPT/Codex accounts, sessions, model providers, proxies, and quota history.',
      overview:
        'Complete Codex workspace supporting OAuth and API key accounts, 5h/7d quota tracking, multi-instances, and local API gateway integration.',
    },
    'codex-api-service': {
      title: 'Codex Local API Service',
      tagline: 'Expose a unified local/LAN OpenAI-compatible gateway backed by your Codex account pool.',
      overview:
        'Rotates across healthy Codex accounts automatically with model aliases and detailed request logs.',
    },
    claude: {
      title: 'Claude Accounts (Desktop & CLI)',
      tagline: 'Manage Claude Desktop and Claude Code CLI accounts, instances, and Free Claude.',
      overview:
        'Switch between Claude Desktop and CLI profiles, import local sessions, and run isolated instances.',
    },
    'free-claude': {
      title: 'Free Claude Local Server',
      tagline: 'Start and configure the local Free Claude proxy server for IDE/CLI integrations.',
      overview:
        'One-click local server controls, admin dashboard access, setup commands, and live logs.',
    },
    'proxy-management': {
      title: 'Proxy Management & Diagnostics',
      tagline: 'Manage proxy nodes/subscriptions, assign per-account exits, and inspect live connections.',
      overview:
        'Centralized Mihomo/Sing-box proxy workspace with latency checks, country guards, traffic metrics, and logs.',
    },
    'handoff-mesh': {
      title: 'Cross-App Handoff & MCP Mesh',
      tagline: 'Auto-compress near-limit AI sessions and delegate shared codebase tasks across apps via MCP.',
      overview:
        'Monitors live context usage, creates compact Handoff Capsules automatically, configures MCP bridges, and coordinates multi-AI file locks.',
    },
    'skills-plugins': {
      title: 'Skills & Plugins Manager',
      tagline: 'One-click toggle for catalog skills, extra packs, native plugins, and custom skills per AI app.',
      overview:
        'Select any installed AI app to install, disable, or inspect skills and plugins directly in its native directory.',
    },
    jailbreaks: {
      title: 'Jailbreaks Prompt Library',
      tagline: 'Search, preview, copy, and download categorized Markdown prompt templates.',
      overview:
        'Browse Markdown templates grouped by AI vendor and model with instant full-text preview and one-click copy.',
    },
    '2fa': {
      title: '2FA / MFA Vault (TOTP)',
      tagline: 'Generate 6-digit TOTP codes, scan/paste QR images, and store secrets locally.',
      overview:
        'Local-only authenticator supporting secret keys, otpauth URIs, QR image upload/paste, and one-click code copy.',
    },
    'api-relay': {
      title: 'API Relay & Key Quota Lookup',
      tagline: 'Check API key balances, usage limits, and available models.',
      overview:
        'Inspect relay API key quotas, save keys locally for quick checks, and verify supported model lists.',
    },
    settings: {
      title: 'System Settings & Data Management',
      tagline: 'Configure language, theme, auto-refresh, app paths, local ports, WebDAV sync, and backups.',
      overview:
        'Organized into General, Network, Data Management, and About tabs with instant durable persistence.',
    },
    'data-and-privacy': {
      title: 'Backup, Privacy & Troubleshooting',
      tagline: 'Best practices for JSON import/export, email masking, and log diagnostics.',
      overview:
        'Keep your accounts safe across machines and quickly locate app.log files when troubleshooting.',
    },
    muse: {
      title: 'Muse AI Studio & Account Manager',
      tagline: 'Manage Muse accounts with DPAPI cookies & Direct Noise channel, run Studio/Extend Chains, manage 7-Step Swap AI staff, and serve Local API/MCP (33 tools).',
      overview:
        'Full Muse workspace embedded in AMD+ with isolated WebView2 login, smart account rotation, video extend chains, SHA-256 CAS employee snapshots, and an OAuth 2.1 + MCP Streamable HTTP gateway.',
    },
  };

  const override = enTitles[viEntry.id];
  if (!override) return viEntry;
  return {
    ...viEntry,
    title: override.title,
    tagline: override.tagline,
    overview: override.overview,
  };
}

export function getAllPageHandbooks(language = 'vi'): HandbookEntry[] {
  const isEn = language.toLowerCase().startsWith('en');
  const platformEntries = Object.keys(PLATFORM_SPECIFICS_VI)
    .map((key) => buildPlatformHandbookVi(key))
    .filter((entry): entry is HandbookEntry => Boolean(entry));
  const allVi = [...CORE_HANDBOOKS_VI, ...platformEntries];
  return isEn ? allVi.map(buildEnglishFallback) : allVi;
}

export function resolvePageHandbook(
  handbookId: string,
  language = 'vi',
  tabId?: string,
): HandbookEntry {
  const isEn = language.toLowerCase().startsWith('en');
  const normalizedId = (handbookId || 'quick-start').trim();

  // Map platform aliases directly to dedicated core entries where richer guides exist
  const aliasMap: Record<string, string> = {
    'platform:antigravity': 'overview',
    'platform:codex': 'codex',
    'platform:claude': 'claude',
    'platform:claude_manager': 'claude',
    'platform:free_claude': 'free-claude',
    'platform:muse': 'muse',
    'platform:qwen': 'qwen',
    'claude-cli': 'claude',
    'codex-instances': 'instances',
    accounts: 'overview',
  };
  const resolvedId = aliasMap[normalizedId] || normalizedId;

  let base: HandbookEntry | undefined = CORE_HANDBOOKS_VI.find((item) => item.id === resolvedId);
  if (!base && resolvedId.startsWith('platform:')) {
    base = buildPlatformHandbookVi(resolvedId.slice('platform:'.length)) ?? undefined;
  }
  if (!base) {
    base = buildPlatformHandbookVi(resolvedId) ?? CORE_HANDBOOKS_VI[0];
  }

  const localized = isEn ? buildEnglishFallback(base) : base;

  // Prepend active sub-tab context hint at the top of uiMap if relevant
  const tabHint = tabId ? (isEn ? TAB_HINTS_EN[tabId] || TAB_HINTS_VI[tabId] : TAB_HINTS_VI[tabId]) : undefined;
  if (!tabHint) {
    return localized;
  }

  const alreadyIncluded = localized.uiMap.some(
    (area) => area.name.toLowerCase() === tabHint.name.toLowerCase(),
  );
  if (alreadyIncluded) {
    return localized;
  }

  return {
    ...localized,
    uiMap: [
      {
        name: `${isEn ? 'Current Tab' : 'Đang mở'}: ${tabHint.name}`,
        desc: tabHint.desc,
      },
      ...localized.uiMap,
    ],
  };
}
