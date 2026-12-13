//! Router 48 trang khớp 1-1 với `src/types/navigation.ts` và đọc bố cục SideNav
//! từ durable UI settings (`ui_preferences.json`).

use std::collections::{BTreeMap, HashSet};

use amdpit_ui::IconName;
use serde::Deserialize;

use crate::i18n;

/// Toàn bộ 48 trang khớp đúng 1-1 với `Page` trong `src/types/navigation.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Page {
    Dashboard,
    Manual,
    ApiRelay,
    Overview,
    GeminiDesktop,
    AntigravityUsage,
    AntigravityCallDetails,
    AntigravityUiUpgrade,
    Codex,
    Claude,
    ClaudeCli,
    FreeClaude,
    CodexApiService,
    Zed,
    GitHubCopilot,
    Windsurf,
    Kiro,
    Cursor,
    Grok,
    CodeBuddy,
    CodeBuddyCn,
    Qoder,
    QoderCn,
    Zcode,
    T3Code,
    Trae,
    TraeSolo,
    TraeCn,
    TraeSoloCn,
    WorkBuddy,
    WorkBuddyAi,
    MiniMaxCode,
    Muse,
    Qwen,
    CodexInstances,
    Instances,
    Accounts,
    Wakeup,
    Verification,
    ProxyManagement,
    HandoffMesh,
    SkillsPlugins,
    Jailbreaks,
    TwoFa,
    ActivityHistory,
    SystemLogs,
    StorageUsage,
    Settings,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NavSection {
    Core,
    AiPlatforms,
    Utilities,
    System,
}

impl NavSection {
    pub fn title(self) -> String {
        match self {
            Self::Core => "Tổng quan".to_string(),
            Self::AiPlatforms => i18n::t("nav.section.aiPlatforms", &[]),
            Self::Utilities => i18n::t("nav.section.utilities", &[]),
            Self::System => i18n::t("nav.section.system", &[]),
        }
    }
}

impl Page {
    /// Danh sách đầy đủ toàn bộ 48 trang theo đúng thứ tự định nghĩa trong `src/types/navigation.ts`.
    pub const ALL: [Page; 48] = [
        Self::Dashboard,
        Self::Manual,
        Self::ApiRelay,
        Self::Overview,
        Self::GeminiDesktop,
        Self::AntigravityUsage,
        Self::AntigravityCallDetails,
        Self::AntigravityUiUpgrade,
        Self::Codex,
        Self::Claude,
        Self::ClaudeCli,
        Self::FreeClaude,
        Self::CodexApiService,
        Self::Zed,
        Self::GitHubCopilot,
        Self::Windsurf,
        Self::Kiro,
        Self::Cursor,
        Self::Grok,
        Self::CodeBuddy,
        Self::CodeBuddyCn,
        Self::Qoder,
        Self::QoderCn,
        Self::Zcode,
        Self::T3Code,
        Self::Trae,
        Self::TraeSolo,
        Self::TraeCn,
        Self::TraeSoloCn,
        Self::WorkBuddy,
        Self::WorkBuddyAi,
        Self::MiniMaxCode,
        Self::Muse,
        Self::Qwen,
        Self::CodexInstances,
        Self::Instances,
        Self::Accounts,
        Self::Wakeup,
        Self::Verification,
        Self::ProxyManagement,
        Self::HandoffMesh,
        Self::SkillsPlugins,
        Self::Jailbreaks,
        Self::TwoFa,
        Self::ActivityHistory,
        Self::SystemLogs,
        Self::StorageUsage,
        Self::Settings,
    ];

    /// Định danh chuỗi khớp đúng `Page` union trong `src/types/navigation.ts`.
    pub const fn id(self) -> &'static str {
        match self {
            Self::Dashboard => "dashboard",
            Self::Manual => "manual",
            Self::ApiRelay => "api-relay",
            Self::Overview => "overview",
            Self::GeminiDesktop => "gemini-desktop",
            Self::AntigravityUsage => "antigravity-usage",
            Self::AntigravityCallDetails => "antigravity-call-details",
            Self::AntigravityUiUpgrade => "antigravity-ui-upgrade",
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::ClaudeCli => "claude-cli",
            Self::FreeClaude => "free-claude",
            Self::CodexApiService => "codex-api-service",
            Self::Zed => "zed",
            Self::GitHubCopilot => "github-copilot",
            Self::Windsurf => "windsurf",
            Self::Kiro => "kiro",
            Self::Cursor => "cursor",
            Self::Grok => "grok",
            Self::CodeBuddy => "codebuddy",
            Self::CodeBuddyCn => "codebuddy-cn",
            Self::Qoder => "qoder",
            Self::QoderCn => "qoder-cn",
            Self::Zcode => "zcode",
            Self::T3Code => "t3code",
            Self::Trae => "trae",
            Self::TraeSolo => "trae-solo",
            Self::TraeCn => "trae-cn",
            Self::TraeSoloCn => "trae-solo-cn",
            Self::WorkBuddy => "workbuddy",
            Self::WorkBuddyAi => "workbuddy_ai",
            Self::MiniMaxCode => "minimaxcode",
            Self::Muse => "muse",
            Self::Qwen => "qwen",
            Self::CodexInstances => "codex-instances",
            Self::Instances => "instances",
            Self::Accounts => "accounts",
            Self::Wakeup => "wakeup",
            Self::Verification => "verification",
            Self::ProxyManagement => "proxy-management",
            Self::HandoffMesh => "handoff-mesh",
            Self::SkillsPlugins => "skills-plugins",
            Self::Jailbreaks => "jailbreaks",
            Self::TwoFa => "2fa",
            Self::ActivityHistory => "activity-history",
            Self::SystemLogs => "system-logs",
            Self::StorageUsage => "storage-usage",
            Self::Settings => "settings",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|page| page.id() == id)
    }

    /// Khớp `PLATFORM_PAGE_MAP` trong `src/types/platform.ts`.
    pub fn from_platform_id(platform_id: &str) -> Option<Self> {
        match platform_id {
            "antigravity" | "antigravity_ide" => Some(Self::Overview),
            "gemini_desktop" => Some(Self::GeminiDesktop),
            "codex" => Some(Self::Codex),
            "codex_api_service" => Some(Self::CodexApiService),
            "claude_manager" => Some(Self::Claude),
            "free_claude" => Some(Self::FreeClaude),
            "zed" => Some(Self::Zed),
            "github-copilot" => Some(Self::GitHubCopilot),
            "windsurf" => Some(Self::Windsurf),
            "kiro" => Some(Self::Kiro),
            "cursor" => Some(Self::Cursor),
            "grok" => Some(Self::Grok),
            "codebuddy" => Some(Self::CodeBuddy),
            "codebuddy_cn" => Some(Self::CodeBuddyCn),
            "qoder" => Some(Self::Qoder),
            "qoder_cn" => Some(Self::QoderCn),
            "zcode" => Some(Self::Zcode),
            "t3code" => Some(Self::T3Code),
            "trae" => Some(Self::Trae),
            "trae_solo" => Some(Self::TraeSolo),
            "trae_cn" => Some(Self::TraeCn),
            "trae_solo_cn" => Some(Self::TraeSoloCn),
            "workbuddy" => Some(Self::WorkBuddy),
            "workbuddy_ai" => Some(Self::WorkBuddyAi),
            "minimaxcode" => Some(Self::MiniMaxCode),
            "muse" => Some(Self::Muse),
            "qwen" => Some(Self::Qwen),
            _ => None,
        }
    }

    pub const fn platform_id(self) -> Option<&'static str> {
        match self {
            Self::Overview => Some("antigravity"),
            Self::GeminiDesktop => Some("gemini_desktop"),
            Self::Codex => Some("codex"),
            Self::CodexApiService => Some("codex_api_service"),
            Self::Claude => Some("claude_manager"),
            Self::FreeClaude => Some("free_claude"),
            Self::Zed => Some("zed"),
            Self::GitHubCopilot => Some("github-copilot"),
            Self::Windsurf => Some("windsurf"),
            Self::Kiro => Some("kiro"),
            Self::Cursor => Some("cursor"),
            Self::Grok => Some("grok"),
            Self::CodeBuddy => Some("codebuddy"),
            Self::CodeBuddyCn => Some("codebuddy_cn"),
            Self::Qoder => Some("qoder"),
            Self::QoderCn => Some("qoder_cn"),
            Self::Zcode => Some("zcode"),
            Self::T3Code => Some("t3code"),
            Self::Trae => Some("trae"),
            Self::TraeSolo => Some("trae_solo"),
            Self::TraeCn => Some("trae_cn"),
            Self::TraeSoloCn => Some("trae_solo_cn"),
            Self::WorkBuddy => Some("workbuddy"),
            Self::WorkBuddyAi => Some("workbuddy_ai"),
            Self::MiniMaxCode => Some("minimaxcode"),
            Self::Muse => Some("muse"),
            Self::Qwen => Some("qwen"),
            _ => None,
        }
    }

    pub const fn section(self) -> NavSection {
        match self {
            Self::Dashboard | Self::Manual | Self::ApiRelay => NavSection::Core,
            Self::Overview
            | Self::GeminiDesktop
            | Self::AntigravityUsage
            | Self::AntigravityCallDetails
            | Self::AntigravityUiUpgrade
            | Self::Codex
            | Self::Claude
            | Self::ClaudeCli
            | Self::FreeClaude
            | Self::CodexApiService
            | Self::Zed
            | Self::GitHubCopilot
            | Self::Windsurf
            | Self::Kiro
            | Self::Cursor
            | Self::Grok
            | Self::CodeBuddy
            | Self::CodeBuddyCn
            | Self::Qoder
            | Self::QoderCn
            | Self::Zcode
            | Self::T3Code
            | Self::Trae
            | Self::TraeSolo
            | Self::TraeCn
            | Self::TraeSoloCn
            | Self::WorkBuddy
            | Self::WorkBuddyAi
            | Self::MiniMaxCode
            | Self::Muse
            | Self::Qwen
            | Self::CodexInstances
            | Self::Instances
            | Self::Accounts => NavSection::AiPlatforms,
            Self::Wakeup
            | Self::Verification
            | Self::ProxyManagement
            | Self::HandoffMesh
            | Self::SkillsPlugins
            | Self::Jailbreaks
            | Self::TwoFa => NavSection::Utilities,
            Self::ActivityHistory | Self::SystemLogs | Self::StorageUsage | Self::Settings => {
                NavSection::System
            }
        }
    }

    pub fn label(self) -> String {
        match self {
            Self::Dashboard => i18n::t("nav.dashboard", &[]),
            Self::Manual => i18n::t("nav.manual", &[]),
            Self::ApiRelay => i18n::t("nav.apiRelay", &[]),
            Self::Overview => i18n::t("nav.overview", &[]),
            Self::GeminiDesktop => i18n::t("nav.gemini", &[]),
            Self::AntigravityUsage => "Thống kê Antigravity".to_string(),
            Self::AntigravityCallDetails => "Chi tiết gọi Antigravity".to_string(),
            Self::AntigravityUiUpgrade => "Nâng cấp giao diện Antigravity".to_string(),
            Self::Codex => i18n::t("nav.codex", &[]),
            Self::Claude => i18n::t("nav.claude", &[]),
            Self::ClaudeCli => "Claude CLI".to_string(),
            Self::FreeClaude => "Free Claude".to_string(),
            Self::CodexApiService => "Dịch vụ API Codex".to_string(),
            Self::Zed => i18n::t("nav.zed", &[]),
            Self::GitHubCopilot => i18n::t("nav.githubCopilot", &[]),
            Self::Windsurf => i18n::t("nav.windsurf", &[]),
            Self::Kiro => "Kiro".to_string(),
            Self::Cursor => "Cursor".to_string(),
            Self::Grok => "Grok".to_string(),
            Self::CodeBuddy => i18n::t("nav.codebuddy", &[]),
            Self::CodeBuddyCn => i18n::t("nav.codebuddyCn", &[]),
            Self::Qoder => i18n::t("nav.qoder", &[]),
            Self::QoderCn => i18n::t("nav.qoderCn", &[]),
            Self::Zcode => "ZCode".to_string(),
            Self::T3Code => "T3Code".to_string(),
            Self::Trae => i18n::t("nav.trae", &[]),
            Self::TraeSolo => i18n::t("nav.traeSolo", &[]),
            Self::TraeCn => i18n::t("nav.traeCn", &[]),
            Self::TraeSoloCn => i18n::t("nav.traeSoloCn", &[]),
            Self::WorkBuddy => "WorkBuddy".to_string(),
            Self::WorkBuddyAi => i18n::t("nav.workbuddyAi", &[]),
            Self::MiniMaxCode => i18n::t("nav.minimaxcode", &[]),
            Self::Muse => "Muse".to_string(),
            Self::Qwen => "Qwen cục bộ".to_string(),
            Self::CodexInstances => "Phiên bản Codex".to_string(),
            Self::Instances => i18n::t("nav.instances", &[]),
            Self::Accounts => i18n::t("nav.accounts", &[]),
            Self::Wakeup => i18n::t("nav.wakeup", &[]),
            Self::Verification => "Xác minh".to_string(),
            Self::ProxyManagement => "Quản lý Proxy".to_string(),
            Self::HandoffMesh => "Handoff & MCP Mesh".to_string(),
            Self::SkillsPlugins => "Kỹ năng & Plugin".to_string(),
            Self::Jailbreaks => "Jailbreaks".to_string(),
            Self::TwoFa => i18n::t("nav.2faManager", &[]),
            Self::ActivityHistory => i18n::t("nav.activityHistory", &[]),
            Self::SystemLogs => i18n::t("nav.systemLogs", &[]),
            Self::StorageUsage => i18n::t("nav.storageUsage", &[]),
            Self::Settings => i18n::t("nav.settings", &[]),
        }
    }

    pub const fn icon(self) -> IconName {
        match self {
            Self::Dashboard => IconName::BarChart3,
            Self::Manual => IconName::BookOpen,
            Self::ApiRelay | Self::CodexApiService => IconName::Cloud,
            Self::Overview | Self::Accounts => IconName::Boxes,
            Self::AntigravityUsage | Self::AntigravityCallDetails => IconName::Activity,
            Self::AntigravityUiUpgrade => IconName::Paintbrush,
            Self::Wakeup => IconName::AlarmClock,
            Self::Verification => IconName::ShieldCheck,
            Self::ProxyManagement => IconName::Compass,
            Self::HandoffMesh => IconName::ArrowLeftRight,
            Self::SkillsPlugins => IconName::Box,
            Self::Jailbreaks => IconName::Bug,
            Self::TwoFa => IconName::CheckSquare,
            Self::ActivityHistory => IconName::CalendarClock,
            Self::SystemLogs => IconName::FileText,
            Self::StorageUsage => IconName::Database,
            Self::Settings => IconName::Settings,
            Self::Muse => IconName::Clapperboard,
            Self::Qwen => IconName::Brain,
            Self::Instances | Self::CodexInstances => IconName::AppWindow,
            _ => IconName::Code2,
        }
    }
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct DurablePlatformLayout {
    #[serde(default)]
    ordered_platform_ids: Vec<String>,
    #[serde(default)]
    hidden_platform_ids: Vec<String>,
}

/// Danh sách mục điều hướng đã áp dụng thứ tự và ẩn/hiện từ `ui_preferences.json`.
#[derive(Debug, Clone)]
pub struct ResolvedSideNav {
    pub items: Vec<Page>,
    pub hidden_pages: HashSet<Page>,
    pub initial_page: Page,
}

impl ResolvedSideNav {
    /// Đọc `agtools.platform_layout.v1` và `agtools.active_page` từ durable UI settings.
    pub fn from_preferences(prefs: &BTreeMap<String, String>) -> Self {
        let layout: DurablePlatformLayout = prefs
            .get("agtools.platform_layout.v1")
            .and_then(|raw| serde_json::from_str(raw).ok())
            .unwrap_or_default();

        let mut hidden_pages = HashSet::new();
        for pid in &layout.hidden_platform_ids {
            if let Some(page) = Page::from_platform_id(pid) {
                hidden_pages.insert(page);
            }
        }
        // `gemini-desktop` chỉ khả dụng trên macOS theo `src/types/navigation.ts`.
        #[cfg(not(target_os = "macos"))]
        hidden_pages.insert(Page::GeminiDesktop);

        let mut items = Vec::with_capacity(Page::ALL.len());
        let mut seen = HashSet::new();

        // 1. Nhóm Tổng quan (cố định đầu thanh bên)
        for page in Page::ALL
            .into_iter()
            .filter(|p| p.section() == NavSection::Core && !hidden_pages.contains(p))
        {
            if seen.insert(page) {
                items.push(page);
            }
        }

        // 2. Nhóm Nền tảng AI theo thứ tự durable settings trước, sau đó bổ sung phần còn lại
        for pid in &layout.ordered_platform_ids {
            if let Some(page) = Page::from_platform_id(pid)
                && !hidden_pages.contains(&page)
                && seen.insert(page)
            {
                items.push(page);
            }
        }
        for page in Page::ALL
            .into_iter()
            .filter(|p| p.section() == NavSection::AiPlatforms && !hidden_pages.contains(p))
        {
            if seen.insert(page) {
                items.push(page);
            }
        }

        // 3. Nhóm Tiện ích & Hệ thống
        for section in [NavSection::Utilities, NavSection::System] {
            for page in Page::ALL
                .into_iter()
                .filter(|p| p.section() == section && !hidden_pages.contains(p))
            {
                if seen.insert(page) {
                    items.push(page);
                }
            }
        }

        let initial_page = prefs
            .get("agtools.active_page")
            .and_then(|id| Page::from_id(id))
            .filter(|p| !hidden_pages.contains(p))
            .unwrap_or(Page::Dashboard);

        Self {
            items,
            hidden_pages,
            initial_page,
        }
    }
}
