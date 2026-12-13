//! Skill & Plugin Manager for AI Coding Agents.
//! Embeds the `agent-skills` pack directly into AMD+ so skills & plugins can be
//! toggled ON (installed to each AI app's native folder) and OFF (cleanly removed)
//! with zero external files required.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

static SKILLS_STATE_CACHE: LazyLock<Mutex<HashMap<String, (Instant, SkillsPluginsState)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn invalidate_cache() {
    if let Ok(mut guard) = SKILLS_STATE_CACHE.lock() {
        guard.clear();
    }
}

const AGENT_SKILLS_PACK_ZIP: &[u8] = include_bytes!("../../resources/agent-skills-pack.zip");
const PONYTAIL_SKILLS_PACK_ZIP: &[u8] = include_bytes!("../../resources/ponytail-skills-pack.zip");
const GRAPHIFY_SKILLS_PACK_ZIP: &[u8] = include_bytes!("../../resources/graphify-skills-pack.zip");
const AMD_CONTEXT_V2_PACK_ZIP: &[u8] =
    include_bytes!("../../resources/embedded/amd-context-v2-pack.zip");

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSkillTargetSummary {
    pub id: String,
    pub name: String,
    pub skills_dir: String,
    pub plugins_dir: Option<String>,
    pub installed_skills_count: usize,
    pub total_catalog_skills: usize,
    pub total_detected_skills: usize,
    pub installed_plugins_count: usize,
    pub full_pack_installed: bool,
    pub detected_on_disk: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSkillItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub category_label: String,
    pub description_vi: String,
    pub description_en: String,
    pub installed: bool,
    pub install_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativePluginItem {
    pub name: String,
    pub display_name: String,
    pub description: String,
    pub version: String,
    pub enabled: bool,
    pub path: String,
    pub is_bundled_pack: bool,
    pub is_self: bool,
    pub skills_count: usize,
    pub source_label: String,
    pub has_mcp: bool,
    pub has_hooks: bool,
    pub rules_count: usize,
    pub commands_count: usize,
    pub can_toggle: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomSkillItem {
    pub id: String,
    pub name: String,
    pub description: String,
    pub path: String,
    pub source_kind: String,
    pub source_label: String,
    pub plugin_name: Option<String>,
    pub can_remove: bool,
    pub enabled: bool,
    pub vault_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedLocationInfo {
    pub label: String,
    pub path: String,
    pub exists: bool,
    pub skills_found: usize,
    pub plugins_found: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtraSkillPackItem {
    pub id: String,
    pub name: String,
    pub repo_url: String,
    pub badge: String,
    pub tagline_vi: String,
    pub description_vi: String,
    pub installed: bool,
    pub installed_skills_count: usize,
    pub total_skills_count: usize,
    pub skills: Vec<CatalogSkillItem>,
    pub cli_install_command: Option<String>,
    pub mcp_install_command: Option<String>,
    pub platform_setup_command: Option<String>,
    pub slash_commands: Vec<String>,
    pub rule_installed: bool,
    pub rule_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillsPluginsState {
    pub active_ai_id: String,
    pub active_ai_name: String,
    pub skills_dir: String,
    pub plugins_dir: Option<String>,
    pub full_pack_installed: bool,
    pub ai_targets: Vec<AiSkillTargetSummary>,
    pub catalog_skills: Vec<CatalogSkillItem>,
    pub extra_packs: Vec<ExtraSkillPackItem>,
    pub installed_plugins: Vec<NativePluginItem>,
    pub custom_skills: Vec<CustomSkillItem>,
    pub scanned_locations: Vec<ScannedLocationInfo>,
}

struct SkillScanRoot {
    label: String,
    path: PathBuf,
    source_kind: &'static str,
    can_remove: bool,
}

struct PluginScanRoot {
    label: String,
    path: PathBuf,
    nested_marketplace: bool,
    can_toggle: bool,
}

struct AiTargetPaths {
    id: &'static str,
    name: &'static str,
    detect_root: PathBuf,
    skills_dir: PathBuf,
    plugins_dir: Option<PathBuf>,
    commands_dir: Option<PathBuf>,
    agents_dir: Option<PathBuf>,
    command_zip_prefix: Option<&'static str>,
    extra_skill_roots: Vec<SkillScanRoot>,
    extra_plugin_roots: Vec<PluginScanRoot>,
}

fn home_dir_or_err() -> Result<PathBuf, String> {
    dirs::home_dir().ok_or_else(|| "Không xác định được thư mục người dùng.".to_string())
}

fn build_ai_targets(home: &Path) -> Vec<AiTargetPaths> {
    let shared_agents_skills = home.join(".agents").join("skills");
    vec![
        AiTargetPaths {
            id: "antigravity",
            name: "Antigravity",
            detect_root: home.join(".gemini"),
            skills_dir: home.join(".gemini").join("config").join("skills"),
            plugins_dir: Some(home.join(".gemini").join("config").join("plugins")),
            commands_dir: None,
            agents_dir: None,
            command_zip_prefix: None,
            extra_skill_roots: vec![
                SkillScanRoot {
                    label: "Built-in Antigravity".to_string(),
                    path: home.join(".gemini").join("antigravity").join("builtin").join("skills"),
                    source_kind: "builtin",
                    can_remove: false,
                },
                SkillScanRoot {
                    label: "Antigravity Global".to_string(),
                    path: home.join(".gemini").join("antigravity").join("skills"),
                    source_kind: "user",
                    can_remove: false,
                },
                SkillScanRoot {
                    label: "Gemini Shared Skills".to_string(),
                    path: home.join(".gemini").join("skills"),
                    source_kind: "shared",
                    can_remove: false,
                },
                SkillScanRoot {
                    label: "Universal (~/.agents/skills)".to_string(),
                    path: shared_agents_skills.clone(),
                    source_kind: "shared",
                    can_remove: false,
                },
            ],
            extra_plugin_roots: vec![PluginScanRoot {
                label: "Antigravity Plugins".to_string(),
                path: home.join(".gemini").join("antigravity").join("plugins"),
                nested_marketplace: false,
                can_toggle: false,
            }],
        },
        AiTargetPaths {
            id: "claude",
            name: "Claude Code",
            detect_root: home.join(".claude"),
            skills_dir: home.join(".claude").join("skills"),
            plugins_dir: Some(home.join(".claude").join("plugins")),
            commands_dir: Some(home.join(".claude").join("commands")),
            agents_dir: Some(home.join(".claude").join("agents")),
            command_zip_prefix: Some(".claude/commands/"),
            extra_skill_roots: vec![SkillScanRoot {
                label: "Universal (~/.agents/skills)".to_string(),
                path: shared_agents_skills.clone(),
                source_kind: "shared",
                can_remove: false,
            }],
            extra_plugin_roots: vec![
                PluginScanRoot {
                    label: "Claude Plugin Cache".to_string(),
                    path: home.join(".claude").join("plugins").join("cache"),
                    nested_marketplace: true,
                    can_toggle: false,
                },
                PluginScanRoot {
                    label: "Claude Marketplaces".to_string(),
                    path: home.join(".claude").join("plugins").join("marketplaces"),
                    nested_marketplace: true,
                    can_toggle: false,
                },
            ],
        },
        AiTargetPaths {
            id: "codex",
            name: "Codex",
            detect_root: home.join(".codex"),
            skills_dir: home.join(".codex").join("skills"),
            plugins_dir: Some(home.join(".codex").join("plugins")),
            commands_dir: None,
            agents_dir: None,
            command_zip_prefix: None,
            extra_skill_roots: vec![
                SkillScanRoot {
                    label: "Codex System Skills".to_string(),
                    path: home.join(".codex").join("skills").join(".system"),
                    source_kind: "system",
                    can_remove: false,
                },
                SkillScanRoot {
                    label: "Universal (~/.agents/skills)".to_string(),
                    path: shared_agents_skills.clone(),
                    source_kind: "shared",
                    can_remove: false,
                },
            ],
            extra_plugin_roots: vec![
                PluginScanRoot {
                    label: "Codex Plugin Cache".to_string(),
                    path: home.join(".codex").join("plugins").join("cache"),
                    nested_marketplace: true,
                    can_toggle: false,
                },
                PluginScanRoot {
                    label: "Codex Code Review".to_string(),
                    path: home.join(".codex").join("code-review-plugin"),
                    nested_marketplace: false,
                    can_toggle: false,
                },
            ],
        },
        AiTargetPaths {
            id: "cursor",
            name: "Cursor",
            detect_root: home.join(".cursor"),
            skills_dir: home.join(".cursor").join("skills"),
            plugins_dir: Some(home.join(".cursor").join("plugins")),
            commands_dir: Some(home.join(".cursor").join("commands")),
            agents_dir: Some(home.join(".cursor").join("agents")),
            command_zip_prefix: None,
            extra_skill_roots: vec![
                SkillScanRoot {
                    label: "Cursor Built-in Skills".to_string(),
                    path: home.join(".cursor").join("skills-cursor"),
                    source_kind: "builtin",
                    can_remove: false,
                },
                SkillScanRoot {
                    label: "Cursor Rules".to_string(),
                    path: home.join(".cursor").join("rules"),
                    source_kind: "user",
                    can_remove: false,
                },
                SkillScanRoot {
                    label: "Universal (~/.agents/skills)".to_string(),
                    path: shared_agents_skills.clone(),
                    source_kind: "shared",
                    can_remove: false,
                },
            ],
            extra_plugin_roots: vec![PluginScanRoot {
                label: "Cursor Local Plugins".to_string(),
                path: home.join(".cursor").join("plugins").join("local"),
                nested_marketplace: false,
                can_toggle: false,
            }],
        },
        AiTargetPaths {
            id: "gemini",
            name: "Gemini CLI",
            detect_root: home.join(".gemini"),
            skills_dir: home.join(".gemini").join("skills"),
            plugins_dir: Some(home.join(".gemini").join("extensions")),
            commands_dir: Some(home.join(".gemini").join("commands")),
            agents_dir: None,
            command_zip_prefix: Some("commands/"),
            extra_skill_roots: vec![
                SkillScanRoot {
                    label: "Antigravity Config Skills".to_string(),
                    path: home.join(".gemini").join("config").join("skills"),
                    source_kind: "shared",
                    can_remove: false,
                },
                SkillScanRoot {
                    label: "Universal (~/.agents/skills)".to_string(),
                    path: shared_agents_skills.clone(),
                    source_kind: "shared",
                    can_remove: false,
                },
            ],
            extra_plugin_roots: Vec::new(),
        },
        AiTargetPaths {
            id: "github-copilot",
            name: "GitHub Copilot",
            detect_root: home.join(".copilot"),
            skills_dir: home.join(".copilot").join("skills"),
            plugins_dir: Some(home.join(".copilot").join("installed-plugins")),
            commands_dir: None,
            agents_dir: Some(home.join(".copilot").join("agents")),
            command_zip_prefix: None,
            extra_skill_roots: vec![SkillScanRoot {
                label: "Universal (~/.agents/skills)".to_string(),
                path: shared_agents_skills.clone(),
                source_kind: "shared",
                can_remove: false,
            }],
            extra_plugin_roots: vec![PluginScanRoot {
                label: "Copilot Plugins".to_string(),
                path: home.join(".copilot").join("plugins"),
                nested_marketplace: false,
                can_toggle: false,
            }],
        },
        AiTargetPaths {
            id: "windsurf",
            name: "Windsurf",
            detect_root: home.join(".codeium").join("windsurf"),
            skills_dir: home.join(".codeium").join("windsurf").join("skills"),
            plugins_dir: Some(home.join(".codeium").join("windsurf").join("plugins")),
            commands_dir: Some(home.join(".codeium").join("windsurf").join("global_workflows")),
            agents_dir: None,
            command_zip_prefix: None,
            extra_skill_roots: vec![SkillScanRoot {
                label: "Universal (~/.agents/skills)".to_string(),
                path: shared_agents_skills.clone(),
                source_kind: "shared",
                can_remove: false,
            }],
            extra_plugin_roots: Vec::new(),
        },
        AiTargetPaths {
            id: "kiro",
            name: "Kiro",
            detect_root: home.join(".kiro"),
            skills_dir: home.join(".kiro").join("skills"),
            plugins_dir: Some(home.join(".kiro").join("powers")),
            commands_dir: Some(home.join(".kiro").join("steering")),
            agents_dir: None,
            command_zip_prefix: None,
            extra_skill_roots: vec![SkillScanRoot {
                label: "Universal (~/.agents/skills)".to_string(),
                path: shared_agents_skills.clone(),
                source_kind: "shared",
                can_remove: false,
            }],
            extra_plugin_roots: Vec::new(),
        },
        AiTargetPaths {
            id: "opencode",
            name: "OpenCode",
            detect_root: home.join(".config").join("opencode"),
            skills_dir: home.join(".config").join("opencode").join("skills"),
            plugins_dir: Some(home.join(".config").join("opencode").join("plugins")),
            commands_dir: Some(home.join(".config").join("opencode").join("commands")),
            agents_dir: Some(home.join(".config").join("opencode").join("agents")),
            command_zip_prefix: None,
            extra_skill_roots: vec![SkillScanRoot {
                label: "Universal (~/.agents/skills)".to_string(),
                path: shared_agents_skills.clone(),
                source_kind: "shared",
                can_remove: false,
            }],
            extra_plugin_roots: Vec::new(),
        },
        AiTargetPaths {
            id: "trae",
            name: "Trae",
            detect_root: home.join(".trae"),
            skills_dir: home.join(".trae").join("skills"),
            plugins_dir: Some(home.join(".trae").join("plugins")),
            commands_dir: Some(home.join(".trae").join("rules")),
            agents_dir: None,
            command_zip_prefix: None,
            extra_skill_roots: vec![SkillScanRoot {
                label: "Universal (~/.agents/skills)".to_string(),
                path: shared_agents_skills,
                source_kind: "shared",
                can_remove: false,
            }],
            extra_plugin_roots: Vec::new(),
        },
    ]
}

fn skill_metadata_vi(skill_id: &str) -> (&'static str, &'static str, &'static str) {
    match skill_id {
        "using-agent-skills" => (
            "meta",
            "Điều phối",
            "Tự động chọn đúng kỹ năng theo ngữ cảnh công việc và áp dụng quy tắc vận hành chung.",
        ),
        "interview-me" => (
            "define",
            "Định nghĩa",
            "Hỏi đáp từng câu một để làm rõ yêu cầu thực tế trước khi thiết kế hoặc viết mã.",
        ),
        "idea-refine" => (
            "define",
            "Định nghĩa",
            "Phân tích ý tưởng mơ hồ theo hướng mở rộng rồi hội tụ thành đề xuất cụ thể.",
        ),
        "spec-driven-development" => (
            "define",
            "Định nghĩa",
            "Viết đặc tả PRD đầy đủ mục tiêu, kiến trúc, kiểm thử và ranh giới trước khi code.",
        ),
        "constraint-driven-development" => (
            "define",
            "Định nghĩa",
            "Thiết lập bộ tiêu chuẩn chất lượng (CONSTRAINTS.md) và tự động kiểm tra ràng buộc.",
        ),
        "planning-and-task-breakdown" => (
            "plan",
            "Lập kế hoạch",
            "Chia nhỏ đặc tả thành các đầu việc rõ ràng, có tiêu chí nghiệm thu và thứ tự phụ thuộc.",
        ),
        "incremental-implementation" => (
            "build",
            "Xây dựng",
            "Triển khai theo từng lát cắt nhỏ, kiểm thử và xác minh từng bước, dễ hoàn tác.",
        ),
        "test-driven-development" => (
            "build",
            "Xây dựng",
            "Quy trình Red-Green-Refactor, kim tự tháp kiểm thử và đảm bảo kiểm chứng trước khi chốt.",
        ),
        "context-engineering" => (
            "build",
            "Xây dựng",
            "Tối ưu ngữ cảnh đầu vào cho AI agent: tệp quy tắc, đóng gói ngữ cảnh và tích hợp MCP.",
        ),
        "source-driven-development" => (
            "build",
            "Xây dựng",
            "Bám sát tài liệu chính thức của thư viện/framework, trích nguồn và kiểm chứng thông tin.",
        ),
        "doubt-driven-development" => (
            "build",
            "Xây dựng",
            "Phản biện độc lập các quyết định quan trọng trước khi thực thi để tránh lỗi nghiêm trọng.",
        ),
        "frontend-ui-engineering" => (
            "build",
            "Xây dựng",
            "Thiết kế kiến trúc giao diện, hệ thống component, responsive và chuẩn truy cập WCAG.",
        ),
        "api-and-interface-design" => (
            "build",
            "Xây dựng",
            "Thiết kế hợp đồng API rõ ràng, ngữ nghĩa lỗi nhất quán và kiểm tra dữ liệu biên.",
        ),
        "browser-testing-with-devtools" => (
            "verify",
            "Kiểm chứng",
            "Dùng Chrome DevTools kiểm tra DOM trực tiếp, console, mạng và hiệu năng thực tế.",
        ),
        "debugging-and-error-recovery" => (
            "verify",
            "Kiểm chứng",
            "Quy trình gỡ lỗi 5 bước: tái hiện, khoanh vùng, tối giản, sửa gốc và thêm lớp bảo vệ.",
        ),
        "code-review-and-quality" => (
            "review",
            "Đánh giá",
            "Đánh giá mã nguồn theo 5 trục chất lượng trước khi hợp nhất nhánh.",
        ),
        "code-simplification" => (
            "review",
            "Đánh giá",
            "Tối giản độ phức tạp mã nguồn mà vẫn giữ nguyên 100% hành vi hiện có.",
        ),
        "security-and-hardening" => (
            "review",
            "Đánh giá",
            "Phòng chống OWASP Top 10, bảo vệ bí mật, xác thực an toàn và kiểm toán phụ thuộc.",
        ),
        "performance-optimization" => (
            "review",
            "Đánh giá",
            "Đo lường trước khi tối ưu: Core Web Vitals, phân tích bundle và tìm điểm nghẽn.",
        ),
        "accessibility-engineering" => (
            "review",
            "Đánh giá",
            "Kiểm tra và khắc phục khả năng tiếp cận WCAG 2.2 AA, điều hướng bàn phím và tương phản.",
        ),
        "git-workflow-and-versioning" => (
            "ship",
            "Phát hành",
            "Quy trình Git theo nhánh chính, commit gọn gàng và quản lý phiên bản an toàn.",
        ),
        "ci-cd-and-automation" => (
            "ship",
            "Phát hành",
            "Thiết lập pipeline CI/CD kiểm tra sớm, feature flags và vòng phản hồi lỗi nhanh.",
        ),
        "deprecation-and-migration" => (
            "ship",
            "Phát hành",
            "Lộ trình chuyển đổi hệ thống, loại bỏ mã thừa và ngừng hỗ trợ tính năng cũ an toàn.",
        ),
        "documentation-and-adrs" => (
            "ship",
            "Phát hành",
            "Viết tài liệu kiến trúc ADR, tài liệu API và giải thích rõ lý do thiết kế.",
        ),
        "observability-and-instrumentation" => (
            "ship",
            "Phát hành",
            "Ghi log có cấu trúc, chỉ số RED/USE, tracing và cảnh báo theo triệu chứng thực.",
        ),
        "shipping-and-launch" => (
            "ship",
            "Phát hành",
            "Danh mục kiểm tra trước khi phát hành, triển khai theo giai đoạn và phương án rollback.",
        ),
        _ => (
            "other",
            "Kỹ năng",
            "Kỹ năng chuyên sâu hỗ trợ quy trình phát triển phần mềm cho AI Agent.",
        ),
    }
}

fn parse_frontmatter(content: &str, fallback_name: &str) -> (String, String) {
    let mut name = fallback_name.to_string();
    let mut desc = String::new();
    let trimmed = content.trim_start_matches('\u{FEFF}');
    if let Some(rest) = trimmed.strip_prefix("---") {
        if let Some(end_idx) = rest.find("\n---") {
            let block = &rest[..end_idx];
            for line in block.lines() {
                let l = line.trim();
                if let Some(val) = l.strip_prefix("name:") {
                    let clean = val.trim().trim_matches('"').trim_matches('\'');
                    if !clean.is_empty() {
                        name = clean.to_string();
                    }
                } else if let Some(val) = l.strip_prefix("description:") {
                    let clean = val.trim().trim_matches('"').trim_matches('\'');
                    if !clean.is_empty() {
                        desc = clean.to_string();
                    }
                }
            }
        }
    }
    (name, desc)
}

fn read_catalog_from_zip() -> Result<Vec<(String, String, String)>, String> {
    let reader = Cursor::new(AGENT_SKILLS_PACK_ZIP);
    let mut archive =
        zip::ZipArchive::new(reader).map_err(|e| format!("Không đọc được gói Agent Skills: {e}"))?;

    let mut entries: BTreeMap<String, (String, String)> = BTreeMap::new();
    for idx in 0..archive.len() {
        let mut file = match archive.by_index(idx) {
            Ok(f) => f,
            Err(_) => continue,
        };
        let norm_name = file.name().replace('\\', "/");
        if let Some(rest) = norm_name.strip_prefix("skills/") {
            let parts: Vec<&str> = rest.split('/').collect();
            if parts.len() == 2 && parts[1].eq_ignore_ascii_case("SKILL.md") {
                let skill_id = parts[0].to_string();
                let mut content = String::new();
                let _ = file.read_to_string(&mut content);
                let (name, desc) = parse_frontmatter(&content, &skill_id);
                entries.insert(skill_id, (name, desc));
            }
        }
    }

    Ok(entries
        .into_iter()
        .map(|(id, (name, desc))| (id, name, desc))
        .collect())
}

fn extract_zip_bytes_prefix(
    zip_bytes: &[u8],
    zip_prefix: &str,
    dest_dir: &Path,
) -> Result<Vec<String>, String> {
    let reader = Cursor::new(zip_bytes);
    let mut archive =
        zip::ZipArchive::new(reader).map_err(|e| format!("Không mở được gói kỹ năng: {e}"))?;

    fs::create_dir_all(dest_dir)
        .map_err(|e| format!("Không tạo được thư mục {}: {e}", dest_dir.display()))?;

    let mut written_files = Vec::new();
    for idx in 0..archive.len() {
        let mut file = archive
            .by_index(idx)
            .map_err(|e| format!("Lỗi đọc mục trong gói kỹ năng: {e}"))?;
        let norm_name = file.name().replace('\\', "/");
        let Some(rel) = norm_name.strip_prefix(zip_prefix) else {
            continue;
        };
        if rel.is_empty() || rel.contains("..") {
            continue;
        }
        let target_path = dest_dir.join(rel);
        if file.is_dir() || norm_name.ends_with('/') {
            fs::create_dir_all(&target_path)
                .map_err(|e| format!("Không tạo được thư mục {}: {e}", target_path.display()))?;
            continue;
        }
        if let Some(parent) = target_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Không tạo được thư mục {}: {e}", parent.display()))?;
        }
        let mut buf = Vec::new();
        file.read_to_end(&mut buf)
            .map_err(|e| format!("Lỗi giải nén {}: {e}", norm_name))?;
        fs::write(&target_path, &buf)
            .map_err(|e| format!("Không ghi được tệp {}: {e}", target_path.display()))?;
        written_files.push(rel.to_string());
    }
    Ok(written_files)
}

fn read_zip_entry_string(zip_bytes: &[u8], entry_path: &str) -> Result<String, String> {
    let reader = Cursor::new(zip_bytes);
    let mut archive =
        zip::ZipArchive::new(reader).map_err(|e| format!("Không mở được gói kỹ năng: {e}"))?;
    let mut file = archive
        .by_name(entry_path)
        .map_err(|e| format!("Không tìm thấy tệp `{entry_path}` trong gói: {e}"))?;
    let mut content = String::new();
    file.read_to_string(&mut content)
        .map_err(|e| format!("Lỗi đọc `{entry_path}`: {e}"))?;
    Ok(content)
}

fn extract_zip_prefix(zip_prefix: &str, dest_dir: &Path) -> Result<Vec<String>, String> {
    extract_zip_bytes_prefix(AGENT_SKILLS_PACK_ZIP, zip_prefix, dest_dir)
}

fn extra_pack_rule_path(target: &AiTargetPaths, home: &Path, pack_id: &str) -> Option<PathBuf> {
    match target.id {
        "antigravity" => Some(
            home.join(".gemini")
                .join("config")
                .join("rules")
                .join(format!("{pack_id}.md")),
        ),
        "claude" => Some(
            home.join(".claude")
                .join("rules")
                .join(format!("{pack_id}.md")),
        ),
        "cursor" => Some(
            home.join(".cursor")
                .join("rules")
                .join(format!("{pack_id}.md")),
        ),
        "windsurf" => Some(
            home.join(".codeium")
                .join("windsurf")
                .join("rules")
                .join(format!("{pack_id}.md")),
        ),
        _ => Some(
            home.join(".agents")
                .join("rules")
                .join(format!("{pack_id}.md")),
        ),
    }
}

fn ponytail_skill_defs() -> Vec<(&'static str, &'static str, &'static str, &'static str, &'static str)> {
    vec![
        (
            "ponytail",
            "Ponytail Core (/ponytail)",
            "discipline",
            "Kỷ luật Code",
            "Kiểm soát độ phình mã nguồn theo từng lượt (lite/full/ultra): kiểm tra trùng lặp, tách module gọn, đo lường số dòng và test cho logic rủi ro (-53% code, -45% token).",
        ),
        (
            "ponytail-review",
            "Ponytail Review (/ponytail-review)",
            "review",
            "Review Diff",
            "Soi diff hiện tại (staged/unstaged/commit): phát hiện đoạn code dư thừa, abstraction rỗng, dead code và các nhánh rủi ro chưa được test.",
        ),
        (
            "ponytail-audit",
            "Ponytail Audit (/ponytail-audit)",
            "audit",
            "Kiểm toán Repo",
            "Kiểm toán toàn bộ repository: đo mức độ lặp lại, điểm nóng phức tạp, hàm quá dài và lập lộ trình dọn dẹp an toàn theo mức độ ưu tiên.",
        ),
        (
            "ponytail-debt",
            "Ponytail Debt (/ponytail-debt)",
            "debt",
            "Nợ kỹ thuật",
            "Ghi nhận và phân loại nợ kỹ thuật (TODO, workaround, cấu trúc chồng chéo) thành danh sách hành động rõ ràng, tránh phình dự án.",
        ),
        (
            "ponytail-gain",
            "Ponytail Gain (/ponytail-gain)",
            "metrics",
            "Đo hiệu quả",
            "Tổng hợp các cải thiện đã đạt được sau khi áp dụng Ponytail: số dòng mã giảm, độ phức tạp giảm, tỷ lệ bao phủ test tăng.",
        ),
        (
            "ponytail-help",
            "Ponytail Help (/ponytail-help)",
            "help",
            "Hướng dẫn",
            "Hiển thị hướng dẫn nhanh mọi chế độ (lite, full, ultra, off), quy tắc làm việc và lệnh phụ của bộ kỹ năng Ponytail 5.",
        ),
    ]
}

fn graphify_skill_defs() -> Vec<(&'static str, &'static str, &'static str, &'static str, &'static str)> {
    vec![(
        "graphify",
        "Graphify Knowledge Graph (/graphify)",
        "graph",
        "Đồ thị Tri thức",
        "Biến toàn bộ codebase, tài liệu, PDF, hình ảnh thành Knowledge Graph (AST Tree-sitter + đồ thị ngữ nghĩa + God Nodes + báo cáo kiến trúc GRAPH_REPORT.md), tiết kiệm tới 71.5x token khi truy vấn.",
    )]
}

fn graphify_platform_command(ai_id: &str) -> String {
    match ai_id {
        "antigravity" => "graphify antigravity install".to_string(),
        "claude" => "graphify install".to_string(),
        "codex" => "graphify install --platform codex".to_string(),
        "cursor" => "graphify cursor install".to_string(),
        "gemini" => "graphify install --platform gemini".to_string(),
        "opencode" => "graphify install --platform opencode".to_string(),
        "copilot" => "graphify install --platform copilot".to_string(),
        "windsurf" => "graphify install --platform windsurf".to_string(),
        _ => "graphify install".to_string(),
    }
}

fn amd_context_v2_skill_defs() -> Vec<(&'static str, &'static str, &'static str, &'static str, &'static str)> {
    vec![(
        "amd-handoff-mesh",
        "AMD+ Engine Context & Handoff Mesh V2.0",
        "context",
        "Tối ưu Ngữ cảnh",
        "Lõi SQLite FTS5 Hybrid NO-LOSSY-CUT, chống đọc lặp tệp, nén log/DOM, hồi phục sau /compact, bàn giao ngữ cảnh đa-AI và cộng sinh Zero-Overlap tuyệt đối với agy-fast.",
    )]
}

fn build_extra_packs(target: &AiTargetPaths, home: &Path) -> Vec<ExtraSkillPackItem> {
    let ctx_skills: Vec<CatalogSkillItem> = amd_context_v2_skill_defs()
        .into_iter()
        .map(|(id, name, cat, cat_label, desc_vi)| CatalogSkillItem {
            id: id.to_string(),
            name: name.to_string(),
            category: cat.to_string(),
            category_label: cat_label.to_string(),
            description_vi: desc_vi.to_string(),
            description_en: desc_vi.to_string(),
            installed: target.skills_dir.join(id).join("SKILL.md").is_file(),
            install_path: target.skills_dir.join(id).to_string_lossy().to_string(),
        })
        .collect();
    let ctx_installed_count = ctx_skills.iter().filter(|s| s.installed).count();
    let ctx_total = ctx_skills.len();
    let ctx_rule = extra_pack_rule_path(target, home, "amd-context-v2");
    let ctx_rule_installed = ctx_rule.as_ref().is_some_and(|p| p.is_file());
    let ctx_plugin_installed = target.id == "antigravity"
        && home
            .join(".gemini")
            .join("config")
            .join("plugins")
            .join("amd-plus")
            .join("plugin.json")
            .is_file();

    let pt_skills: Vec<CatalogSkillItem> = ponytail_skill_defs()
        .into_iter()
        .map(|(id, name, cat, cat_label, desc_vi)| CatalogSkillItem {
            id: id.to_string(),
            name: name.to_string(),
            category: cat.to_string(),
            category_label: cat_label.to_string(),
            description_vi: desc_vi.to_string(),
            description_en: String::new(),
            installed: is_skill_installed(&target.skills_dir, id),
            install_path: target.skills_dir.join(id).to_string_lossy().to_string(),
        })
        .collect();
    let pt_installed_count = pt_skills.iter().filter(|s| s.installed).count();
    let pt_total = pt_skills.len();
    let pt_rule = extra_pack_rule_path(target, home, "ponytail");
    let pt_rule_installed = pt_rule.as_ref().is_some_and(|p| p.is_file());

    let gr_skills: Vec<CatalogSkillItem> = graphify_skill_defs()
        .into_iter()
        .map(|(id, name, cat, cat_label, desc_vi)| CatalogSkillItem {
            id: id.to_string(),
            name: name.to_string(),
            category: cat.to_string(),
            category_label: cat_label.to_string(),
            description_vi: desc_vi.to_string(),
            description_en: String::new(),
            installed: is_skill_installed(&target.skills_dir, id),
            install_path: target.skills_dir.join(id).to_string_lossy().to_string(),
        })
        .collect();
    let gr_installed_count = gr_skills.iter().filter(|s| s.installed).count();
    let gr_total = gr_skills.len();
    let gr_rule = extra_pack_rule_path(target, home, "graphify");
    let gr_rule_installed = gr_rule.as_ref().is_some_and(|p| p.is_file());

    vec![
        ExtraSkillPackItem {
            id: "ponytail".to_string(),
            name: "Ponytail 5 — Engineering Discipline".to_string(),
            repo_url: String::new(),
            badge: "-53% code · -45% token · 98% test".to_string(),
            tagline_vi: "6 kỹ năng kỷ luật kỹ thuật & chống phình codebase (Ponytail 5)".to_string(),
            description_vi: "Tích hợp trọn bộ 6 kỹ năng kỷ luật kỹ thuật cùng quy tắc gọn giúp AI viết mã gọn hơn 53%, giảm 45% token, rút ngắn 41% thời gian và kiểm thử 98% logic rủi ro.".to_string(),
            installed: pt_total > 0 && pt_installed_count == pt_total,
            installed_skills_count: pt_installed_count,
            total_skills_count: pt_total,
            skills: pt_skills,
            cli_install_command: None,
            mcp_install_command: None,
            platform_setup_command: None,
            slash_commands: vec![
                "/ponytail".to_string(),
                "/ponytail lite".to_string(),
                "/ponytail full".to_string(),
                "/ponytail ultra".to_string(),
                "/ponytail-review".to_string(),
                "/ponytail-audit".to_string(),
                "/ponytail-debt".to_string(),
                "/ponytail-gain".to_string(),
                "/ponytail-help".to_string(),
            ],
            rule_installed: pt_rule_installed,
            rule_path: pt_rule.map(|p| p.to_string_lossy().to_string()),
        },
        ExtraSkillPackItem {
            id: "graphify".to_string(),
            name: "Graphify v8 — Multimodal Knowledge Graph".to_string(),
            repo_url: String::new(),
            badge: "71.5x ít token · AST + Semantic Graph".to_string(),
            tagline_vi: "Kỹ năng đồ thị tri thức đa phương thức kèm 8 tài liệu tham chiếu + MCP".to_string(),
            description_vi: "Tích hợp trọn bộ kỹ năng đồ thị tri thức đa phương thức kèm 8 tài liệu tham chiếu và quy tắc chuẩn: phân tích 20+ ngôn ngữ bằng Tree-sitter AST, tài liệu Markdown/PDF/Ảnh, xuất báo cáo kiến trúc GRAPH_REPORT.md và đồ thị tương tác.".to_string(),
            installed: gr_total > 0 && gr_installed_count == gr_total,
            installed_skills_count: gr_installed_count,
            total_skills_count: gr_total,
            skills: gr_skills,
            cli_install_command: Some("uv tool install graphifyy".to_string()),
            mcp_install_command: Some("uv tool install \"graphifyy[mcp]\"".to_string()),
            platform_setup_command: Some(graphify_platform_command(target.id)),
            slash_commands: vec![
                "/graphify .".to_string(),
                "/graphify --update".to_string(),
                "/graphify query \"...\"".to_string(),
                "/graphify path \"A\" \"B\"".to_string(),
                "/graphify explain \"Node\"".to_string(),
                "/graphify add <url>".to_string(),
                "/graphify watch".to_string(),
            ],
            rule_installed: gr_rule_installed,
            rule_path: gr_rule.map(|p| p.to_string_lossy().to_string()),
        },
        ExtraSkillPackItem {
            id: "amd-context-v2".to_string(),
            name: "AMD+ Engine V2.0 — Tối Ưu Ngữ Cảnh & Giảm Token".to_string(),
            repo_url: String::new(),
            badge: "Tích hợp sẵn · Zero-Overlap agy-fast".to_string(),
            tagline_vi: "Gói tài nguyên nội bộ trong AMD+.exe (không cần cài nguồn ngoài)".to_string(),
            description_vi: "Đóng gói sẵn bên trong AMD+.exe: tự động đồng bộ amdpit-cli V2.0.0 nhúng, cài plugin & hooks Zero-Overlap với agy-fast, kho FTS5 NO-LOSSY-CUT, nén log/DOM, hồi phục sau /compact và đo Thuế Schema MCP trên 9+ ứng dụng AI.".to_string(),
            installed: (ctx_total > 0 && ctx_installed_count == ctx_total) || ctx_plugin_installed,
            installed_skills_count: ctx_installed_count,
            total_skills_count: ctx_total,
            skills: ctx_skills,
            cli_install_command: None,
            mcp_install_command: None,
            platform_setup_command: None,
            slash_commands: vec![
                "ctx_index".to_string(),
                "ctx_search".to_string(),
                "ctx_resume".to_string(),
                "ctx_task_scope".to_string(),
                "ctx_doctor".to_string(),
            ],
            rule_installed: ctx_rule_installed || ctx_plugin_installed,
            rule_path: ctx_rule.map(|p| p.to_string_lossy().to_string()),
        },
    ]
}

fn extra_pack_skill_ids() -> HashSet<String> {
    let mut set = HashSet::new();
    for (id, _, _, _, _) in amd_context_v2_skill_defs() {
        set.insert(id.to_string());
    }
    for (id, _, _, _, _) in ponytail_skill_defs() {
        set.insert(id.to_string());
    }
    for (id, _, _, _, _) in graphify_skill_defs() {
        set.insert(id.to_string());
    }
    set
}

fn list_zip_filenames_with_prefix(zip_prefix: &str) -> Vec<String> {
    let reader = Cursor::new(AGENT_SKILLS_PACK_ZIP);
    let Ok(mut archive) = zip::ZipArchive::new(reader) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for idx in 0..archive.len() {
        let Ok(file) = archive.by_index(idx) else {
            continue;
        };
        let norm = file.name().replace('\\', "/");
        if norm.ends_with('/') {
            continue;
        }
        if let Some(rel) = norm.strip_prefix(zip_prefix) {
            if !rel.is_empty() && !rel.contains("..") {
                out.push(rel.to_string());
            }
        }
    }
    out
}

fn is_skill_installed(skills_dir: &Path, skill_id: &str) -> bool {
    skills_dir.join(skill_id).join("SKILL.md").is_file()
}

fn read_antigravity_disabled_plugins(home: &Path) -> HashSet<String> {
    let mut disabled = HashSet::new();
    let cfg_path = home
        .join(".gemini")
        .join("config")
        .join("plugins_config.json");
    if let Ok(raw) = fs::read_to_string(&cfg_path) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(obj) = val.get("plugins").and_then(|v| v.as_object()) {
                for (name, entry) in obj {
                    if entry.get("enabled").and_then(|v| v.as_bool()) == Some(false) {
                        disabled.insert(name.clone());
                    }
                }
            }
        }
    }
    disabled
}

fn count_md_files(dir: &Path) -> usize {
    if !dir.is_dir() {
        return 0;
    }
    fs::read_dir(dir)
        .ok()
        .map(|rd| {
            rd.flatten()
                .filter(|e| {
                    e.path()
                        .extension()
                        .and_then(|s| s.to_str())
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
                })
                .count()
        })
        .unwrap_or(0)
}

fn find_skill_md(dir: &Path) -> Option<PathBuf> {
    let upper = dir.join("SKILL.md");
    if upper.is_file() {
        return Some(upper);
    }
    let lower = dir.join("skill.md");
    if lower.is_file() {
        return Some(lower);
    }
    None
}

fn count_skills_recursive(dir: &Path, depth: usize) -> usize {
    if !dir.is_dir() || depth > 3 {
        return 0;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut count = 0;
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        if find_skill_md(&p).is_some() {
            count += 1;
        } else {
            count += count_skills_recursive(&p, depth + 1);
        }
    }
    count
}

fn resolve_plugin_manifest(path: &Path) -> Option<PathBuf> {
    for rel in [
        "plugin.json",
        ".codex-plugin/plugin.json",
        ".claude-plugin/plugin.json",
        ".gemini-plugin/plugin.json",
        "gemini-extension.json",
        "manifest.json",
        "package.json",
    ] {
        let candidate = path.join(rel);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn looks_like_plugin_dir(path: &Path) -> bool {
    if resolve_plugin_manifest(path).is_some() {
        return true;
    }
    path.join("skills").is_dir()
        || path.join("mcp_config.json").is_file()
        || path.join(".mcp.json").is_file()
        || path.join("hooks.json").is_file()
        || path.join("rules").is_dir()
        || path.join("commands").is_dir()
        || path.join("AGENTS.md").is_file()
}

fn inspect_plugin_dir(
    path: &Path,
    source_label: &str,
    disabled_set: &HashSet<String>,
    can_toggle: bool,
) -> Option<NativePluginItem> {
    if !path.is_dir() {
        return None;
    }
    let dir_name = path.file_name()?.to_string_lossy().to_string();
    if dir_name.starts_with('.') || dir_name == "cache" || dir_name == "marketplaces" || dir_name == "local" {
        return None;
    }

    // If plugin has a version subfolder (e.g., cache/<marketplace>/<plugin>/<version>/), descend into latest version
    let mut effective_path = path.to_path_buf();
    if !looks_like_plugin_dir(&effective_path) {
        let mut subdirs: Vec<PathBuf> = fs::read_dir(&effective_path)
            .ok()?
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_dir() && looks_like_plugin_dir(p))
            .collect();
        subdirs.sort();
        if let Some(latest) = subdirs.pop() {
            effective_path = latest;
        } else {
            return None;
        }
    }

    let mut display_name = dir_name.clone();
    let mut description = String::new();
    let mut version = String::new();
    if let Some(mf) = resolve_plugin_manifest(&effective_path) {
        if let Ok(raw) = fs::read_to_string(&mf) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(dn) = v
                    .get("displayName")
                    .or_else(|| v.get("interface").and_then(|i| i.get("displayName")))
                    .or_else(|| v.get("name"))
                    .and_then(|s| s.as_str())
                {
                    if !dn.trim().is_empty() {
                        display_name = dn.trim().to_string();
                    }
                }
                if let Some(d) = v
                    .get("description")
                    .or_else(|| v.get("interface").and_then(|i| i.get("shortDescription")))
                    .and_then(|s| s.as_str())
                {
                    description = d.trim().to_string();
                }
                if let Some(ver) = v.get("version").and_then(|s| s.as_str()) {
                    version = ver.trim().to_string();
                }
            }
        }
    }

    if dir_name == "amd-plus" && version.is_empty() {
        version = "2.0.0".to_string();
    } else if dir_name == "agent-skills" || dir_name == "pets" || version.is_empty() {
        version = "2.0.0".to_string();
    }

    let skills_count = count_skills_recursive(&effective_path.join("skills"), 0);
    let rules_count = count_md_files(&effective_path.join("rules"));
    let commands_count = count_md_files(&effective_path.join("commands"));
    let has_mcp = effective_path.join("mcp_config.json").is_file()
        || effective_path.join(".mcp.json").is_file();
    let has_hooks = effective_path.join("hooks.json").is_file()
        || effective_path.join("hooks").is_dir();

    let disabled_marker = effective_path.join(".amd_disabled");
    let enabled = !disabled_set.contains(&dir_name) && !disabled_marker.exists();

    Some(NativePluginItem {
        is_bundled_pack: dir_name == "agent-skills",
        is_self: dir_name == "amd-plus",
        name: dir_name,
        display_name,
        description,
        version,
        enabled,
        path: effective_path.to_string_lossy().to_string(),
        skills_count,
        source_label: source_label.to_string(),
        has_mcp,
        has_hooks,
        rules_count,
        commands_count,
        can_toggle,
    })
}

fn scan_native_plugins(
    target: &AiTargetPaths,
    home: &Path,
    locations: &mut Vec<ScannedLocationInfo>,
) -> Vec<NativePluginItem> {
    let disabled_set = if target.id == "antigravity" {
        read_antigravity_disabled_plugins(home)
    } else {
        HashSet::new()
    };

    let mut items = Vec::new();
    let mut seen_paths = HashSet::new();

    // 1. Primary plugins_dir
    if let Some(ref plugins_dir) = target.plugins_dir {
        let mut found = 0;
        if plugins_dir.is_dir() {
            if let Ok(entries) = fs::read_dir(plugins_dir) {
                for entry in entries.flatten() {
                    if let Some(item) = inspect_plugin_dir(
                        &entry.path(),
                        "Local",
                        &disabled_set,
                        true,
                    ) {
                        if seen_paths.insert(item.path.to_lowercase()) {
                            found += 1;
                            items.push(item);
                        }
                    }
                }
            }
        }
        locations.push(ScannedLocationInfo {
            label: format!("{} Plugins", target.name),
            path: plugins_dir.to_string_lossy().to_string(),
            exists: plugins_dir.is_dir(),
            skills_found: 0,
            plugins_found: found,
        });
    }

    // 2. Extra / nested marketplace plugin roots (e.g. Codex plugins/cache/*/*, Claude cache, Cursor local)
    for root in &target.extra_plugin_roots {
        let mut found = 0;
        if root.path.is_dir() {
            if root.nested_marketplace {
                if let Ok(markets) = fs::read_dir(&root.path) {
                    for market in markets.flatten() {
                        let mpath = market.path();
                        if !mpath.is_dir() {
                            continue;
                        }
                        let market_name = market.file_name().to_string_lossy().to_string();
                        if market_name.starts_with('.') {
                            continue;
                        }
                        if let Ok(plugins) = fs::read_dir(&mpath) {
                            for pentry in plugins.flatten() {
                                if let Some(item) = inspect_plugin_dir(
                                    &pentry.path(),
                                    &market_name,
                                    &disabled_set,
                                    root.can_toggle,
                                ) {
                                    if seen_paths.insert(item.path.to_lowercase()) {
                                        found += 1;
                                        items.push(item);
                                    }
                                }
                            }
                        }
                    }
                }
            } else if looks_like_plugin_dir(&root.path) {
                if let Some(item) = inspect_plugin_dir(
                    &root.path,
                    &root.label,
                    &disabled_set,
                    root.can_toggle,
                ) {
                    if seen_paths.insert(item.path.to_lowercase()) {
                        found += 1;
                        items.push(item);
                    }
                }
            } else if let Ok(entries) = fs::read_dir(&root.path) {
                for entry in entries.flatten() {
                    if let Some(item) = inspect_plugin_dir(
                        &entry.path(),
                        &root.label,
                        &disabled_set,
                        root.can_toggle,
                    ) {
                        if seen_paths.insert(item.path.to_lowercase()) {
                            found += 1;
                            items.push(item);
                        }
                    }
                }
            }
        }
        locations.push(ScannedLocationInfo {
            label: root.label.clone(),
            path: root.path.to_string_lossy().to_string(),
            exists: root.path.is_dir(),
            skills_found: 0,
            plugins_found: found,
        });
    }

    items.sort_by(|a, b| a.display_name.to_lowercase().cmp(&b.display_name.to_lowercase()));
    items
}

fn scan_skills_recursive(
    dir: &Path,
    depth: usize,
    catalog_ids: &HashSet<String>,
    skip_catalog_ids: bool,
    source_kind: &str,
    source_label: &str,
    plugin_name: Option<&str>,
    can_remove: bool,
    seen_paths: &mut HashSet<String>,
    out: &mut Vec<CustomSkillItem>,
) -> usize {
    if !dir.is_dir() || depth > 3 {
        return 0;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut found = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        let entry_name = entry.file_name().to_string_lossy().to_string();
        if path.is_dir() {
            if entry_name == "node_modules" || entry_name == ".git" {
                continue;
            }
            if let Some(skill_md) = find_skill_md(&path) {
                if skip_catalog_ids && catalog_ids.contains(&entry_name) {
                    continue;
                }
                let canonical = path.to_string_lossy().to_lowercase();
                if !seen_paths.insert(canonical) {
                    continue;
                }
                let raw = fs::read_to_string(&skill_md).unwrap_or_default();
                let (name, description) = parse_frontmatter(&raw, &entry_name);
                out.push(CustomSkillItem {
                    id: entry_name,
                    name,
                    description,
                    path: path.to_string_lossy().to_string(),
                    source_kind: source_kind.to_string(),
                    source_label: source_label.to_string(),
                    plugin_name: plugin_name.map(str::to_string),
                    can_remove,
                    enabled: true,
                    vault_id: None,
                });
                found += 1;
            } else {
                // Descend into namespace / .system folders
                let child_kind = if entry_name == ".system" {
                    "system"
                } else {
                    source_kind
                };
                let child_label = if entry_name == ".system" {
                    "Hệ thống (.system)"
                } else {
                    source_label
                };
                let child_removable = can_remove && entry_name != ".system";
                found += scan_skills_recursive(
                    &path,
                    depth + 1,
                    catalog_ids,
                    skip_catalog_ids,
                    child_kind,
                    child_label,
                    plugin_name,
                    child_removable,
                    seen_paths,
                    out,
                );
            }
        }
    }
    found
}

fn scan_markdown_entries(
    dir: &Path,
    source_kind: &str,
    source_label: &str,
    seen_paths: &mut HashSet<String>,
    out: &mut Vec<CustomSkillItem>,
) -> usize {
    if !dir.is_dir() {
        return 0;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut found = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_md = path
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("md") || e.eq_ignore_ascii_case("mdc"));
        if !is_md {
            continue;
        }
        let canonical = path.to_string_lossy().to_lowercase();
        if !seen_paths.insert(canonical) {
            continue;
        }
        let stem = path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        let raw = fs::read_to_string(&path).unwrap_or_default();
        let (name, description) = parse_frontmatter(&raw, &stem);
        out.push(CustomSkillItem {
            id: stem,
            name,
            description,
            path: path.to_string_lossy().to_string(),
            source_kind: source_kind.to_string(),
            source_label: source_label.to_string(),
            plugin_name: None,
            can_remove: false,
            enabled: true,
            vault_id: None,
        });
        found += 1;
    }
    found
}

fn collect_all_detected_skills(
    target: &AiTargetPaths,
    catalog_ids: &HashSet<String>,
    installed_plugins: &[NativePluginItem],
    workspace_path: Option<&str>,
    locations: &mut Vec<ScannedLocationInfo>,
) -> Vec<CustomSkillItem> {
    let mut out = Vec::new();
    let mut seen_paths = HashSet::new();

    // 1. Primary user skills_dir (skipping 26 catalog IDs which appear in catalog_skills)
    let primary_found = scan_skills_recursive(
        &target.skills_dir,
        0,
        catalog_ids,
        true,
        "user",
        "Tùy chỉnh",
        None,
        true,
        &mut seen_paths,
        &mut out,
    );
    locations.push(ScannedLocationInfo {
        label: format!("{} Skills", target.name),
        path: target.skills_dir.to_string_lossy().to_string(),
        exists: target.skills_dir.is_dir(),
        skills_found: primary_found,
        plugins_found: 0,
    });

    // 2. Extra roots (builtin, .system, skills-cursor, universal ~/.agents/skills)
    for root in &target.extra_skill_roots {
        let found = scan_skills_recursive(
            &root.path,
            0,
            catalog_ids,
            false,
            root.source_kind,
            &root.label,
            None,
            root.can_remove,
            &mut seen_paths,
            &mut out,
        );
        locations.push(ScannedLocationInfo {
            label: root.label.clone(),
            path: root.path.to_string_lossy().to_string(),
            exists: root.path.is_dir(),
            skills_found: found,
            plugins_found: 0,
        });
    }

    // 3. Skills bundled inside every detected plugin (e.g. chrome-devtools-plugin/skills/*, amd-plus/skills/*)
    for plugin in installed_plugins {
        let p_skills = Path::new(&plugin.path).join("skills");
        if p_skills.is_dir() {
            let label = format!("Plugin: {}", plugin.display_name);
            let found = scan_skills_recursive(
                &p_skills,
                0,
                catalog_ids,
                plugin.is_bundled_pack,
                "plugin",
                &label,
                Some(&plugin.display_name),
                false,
                &mut seen_paths,
                &mut out,
            );
            if found > 0 {
                locations.push(ScannedLocationInfo {
                    label,
                    path: p_skills.to_string_lossy().to_string(),
                    exists: true,
                    skills_found: found,
                    plugins_found: 0,
                });
            }
        }
    }

    // 4. Commands & Agents folders
    if let Some(ref cmd_dir) = target.commands_dir {
        let found = scan_markdown_entries(
            cmd_dir,
            "command",
            "Slash Command / Rule",
            &mut seen_paths,
            &mut out,
        );
        locations.push(ScannedLocationInfo {
            label: format!("{} Commands/Rules", target.name),
            path: cmd_dir.to_string_lossy().to_string(),
            exists: cmd_dir.is_dir(),
            skills_found: found,
            plugins_found: 0,
        });
    }
    if let Some(ref agents_dir) = target.agents_dir {
        let found = scan_markdown_entries(
            agents_dir,
            "agent",
            "Agent Persona",
            &mut seen_paths,
            &mut out,
        );
        locations.push(ScannedLocationInfo {
            label: format!("{} Agents", target.name),
            path: agents_dir.to_string_lossy().to_string(),
            exists: agents_dir.is_dir(),
            skills_found: found,
            plugins_found: 0,
        });
    }

    // 5. Optional Workspace / Project-level skills
    if let Some(ws_raw) = workspace_path.map(str::trim).filter(|s| !s.is_empty()) {
        let ws = Path::new(ws_raw);
        if ws.is_dir() {
            for (rel, lbl) in [
                (".agent/skills", "Workspace (.agent/skills)"),
                (".agents/skills", "Workspace (.agents/skills)"),
                (".claude/skills", "Workspace (.claude/skills)"),
                (".cursor/skills", "Workspace (.cursor/skills)"),
                (".gemini/skills", "Workspace (.gemini/skills)"),
                ("skills", "Workspace (./skills)"),
            ] {
                let p = ws.join(rel);
                if p.is_dir() {
                    let found = scan_skills_recursive(
                        &p,
                        0,
                        catalog_ids,
                        false,
                        "workspace",
                        lbl,
                        None,
                        false,
                        &mut seen_paths,
                        &mut out,
                    );
                    locations.push(ScannedLocationInfo {
                        label: lbl.to_string(),
                        path: p.to_string_lossy().to_string(),
                        exists: true,
                        skills_found: found,
                        plugins_found: 0,
                    });
                }
            }
        }
    }

    // 6. Merge disabled items saved in AMD+ Skill Vault so user can re-enable (re-install) them with 1 click
    if let Ok(home) = home_dir_or_err() {
        for item in read_vault_items(&home, target.id) {
            let canonical = item.path.to_lowercase();
            if seen_paths.insert(canonical) {
                out.push(item);
            }
        }
    }

    out.sort_by(|a, b| {
        b.enabled
            .cmp(&a.enabled)
            .then_with(|| a.source_kind.cmp(&b.source_kind))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    out
}

pub fn get_state(ai_id: &str) -> Result<SkillsPluginsState, String> {
    get_state_with_workspace(ai_id, None)
}

pub fn get_state_with_workspace(
    ai_id: &str,
    workspace_path: Option<&str>,
) -> Result<SkillsPluginsState, String> {
    let cache_key = format!("{}::{}", ai_id, workspace_path.unwrap_or("").trim());
    if let Ok(guard) = SKILLS_STATE_CACHE.lock() {
        if let Some((ts, cached)) = guard.get(&cache_key) {
            if ts.elapsed() < Duration::from_secs(45) {
                return Ok(cached.clone());
            }
        }
    }

    let home = home_dir_or_err()?;
    let targets = build_ai_targets(&home);
    let catalog = read_catalog_from_zip()?;
    let mut catalog_ids: HashSet<String> = catalog.iter().map(|(id, _, _)| id.clone()).collect();
    let extra_ids = extra_pack_skill_ids();
    catalog_ids.extend(extra_ids.iter().cloned());
    let total_catalog = catalog.len();

    let active_target = targets
        .iter()
        .find(|t| t.id == ai_id)
        .unwrap_or(&targets[0]);

    // Scan all 10 AI targets IN PARALLEL using scoped OS threads (~5x-8x faster than serial)
    let ai_targets: Vec<AiSkillTargetSummary> = std::thread::scope(|scope| {
        let handles: Vec<_> = targets
            .iter()
            .map(|t| {
                let home_ref = &home;
                let catalog_ref = &catalog;
                let extra_ids_ref = &extra_ids;
                let catalog_ids_ref = &catalog_ids;
                scope.spawn(move || {
                    let installed_count = catalog_ref
                        .iter()
                        .filter(|(id, _, _)| is_skill_installed(&t.skills_dir, id))
                        .count();
                    let extra_installed_count = extra_ids_ref
                        .iter()
                        .filter(|id| is_skill_installed(&t.skills_dir, id))
                        .count();
                    let mut dummy_locs = Vec::new();
                    let t_plugins = scan_native_plugins(t, home_ref, &mut dummy_locs);
                    let t_extra_skills = collect_all_detected_skills(
                        t,
                        catalog_ids_ref,
                        &t_plugins,
                        workspace_path,
                        &mut dummy_locs,
                    );
                    let plugin_pack_present = t
                        .plugins_dir
                        .as_ref()
                        .is_some_and(|p| p.join("agent-skills").is_dir());
                    let full_pack_installed =
                        (total_catalog > 0 && installed_count == total_catalog) || plugin_pack_present;
                    AiSkillTargetSummary {
                        id: t.id.to_string(),
                        name: t.name.to_string(),
                        skills_dir: t.skills_dir.to_string_lossy().to_string(),
                        plugins_dir: t
                            .plugins_dir
                            .as_ref()
                            .map(|p| p.to_string_lossy().to_string()),
                        installed_skills_count: installed_count,
                        total_catalog_skills: total_catalog,
                        total_detected_skills: installed_count
                            + extra_installed_count
                            + t_extra_skills.len(),
                        installed_plugins_count: t_plugins.len(),
                        full_pack_installed,
                        detected_on_disk: t.detect_root.exists(),
                    }
                })
            })
            .collect();
        handles
            .into_iter()
            .filter_map(|h| h.join().ok())
            .collect()
    });

    let catalog_skills: Vec<CatalogSkillItem> = catalog
        .iter()
        .map(|(id, name, desc_en)| {
            let (cat, cat_label, desc_vi) = skill_metadata_vi(id);
            let installed = is_skill_installed(&active_target.skills_dir, id);
            CatalogSkillItem {
                id: id.clone(),
                name: name.clone(),
                category: cat.to_string(),
                category_label: cat_label.to_string(),
                description_vi: desc_vi.to_string(),
                description_en: desc_en.clone(),
                installed,
                install_path: active_target
                    .skills_dir
                    .join(id)
                    .to_string_lossy()
                    .to_string(),
            }
        })
        .collect();

    let installed_count = catalog_skills.iter().filter(|s| s.installed).count();
    let plugin_pack_present = active_target
        .plugins_dir
        .as_ref()
        .is_some_and(|p| p.join("agent-skills").is_dir());
    let full_pack_installed =
        (total_catalog > 0 && installed_count == total_catalog) || plugin_pack_present;

    let extra_packs = build_extra_packs(active_target, &home);
    let mut scanned_locations = Vec::new();
    let installed_plugins = scan_native_plugins(active_target, &home, &mut scanned_locations);
    let custom_skills = collect_all_detected_skills(
        active_target,
        &catalog_ids,
        &installed_plugins,
        workspace_path,
        &mut scanned_locations,
    );

    let state = SkillsPluginsState {
        active_ai_id: active_target.id.to_string(),
        active_ai_name: active_target.name.to_string(),
        skills_dir: active_target.skills_dir.to_string_lossy().to_string(),
        plugins_dir: active_target
            .plugins_dir
            .as_ref()
            .map(|p| p.to_string_lossy().to_string()),
        full_pack_installed,
        ai_targets,
        catalog_skills,
        extra_packs,
        installed_plugins,
        custom_skills,
        scanned_locations,
    };

    if let Ok(mut guard) = SKILLS_STATE_CACHE.lock() {
        guard.insert(cache_key, (Instant::now(), state.clone()));
    }

    Ok(state)
}

fn validate_safe_slug(value: &str) -> Result<(), String> {
    if value.is_empty()
        || value.contains("..")
        || value.contains('/')
        || value.contains('\\')
    {
        return Err("Tên kỹ năng hoặc plugin không hợp lệ.".to_string());
    }
    Ok(())
}

pub fn toggle_skill(ai_id: &str, skill_id: &str, enabled: bool) -> Result<SkillsPluginsState, String> {
    validate_safe_slug(skill_id)?;
    let home = home_dir_or_err()?;
    let targets = build_ai_targets(&home);
    let target = targets
        .iter()
        .find(|t| t.id == ai_id)
        .ok_or_else(|| format!("Không hỗ trợ ứng dụng AI: {ai_id}"))?;

    let dest = target.skills_dir.join(skill_id);
    if enabled {
        let prefix = format!("skills/{skill_id}/");
        let files = extract_zip_prefix(&prefix, &dest)?;
        if files.is_empty() {
            return Err(format!("Không tìm thấy kỹ năng `{skill_id}` trong gói cài đặt."));
        }
    } else if dest.exists() {
        fs::remove_dir_all(&dest)
            .map_err(|e| format!("Không gỡ được kỹ năng `{skill_id}`: {e}"))?;
    }

    get_state(ai_id)
}

pub fn toggle_pack(ai_id: &str, enabled: bool) -> Result<SkillsPluginsState, String> {
    let home = home_dir_or_err()?;
    let targets = build_ai_targets(&home);
    let target = targets
        .iter()
        .find(|t| t.id == ai_id)
        .ok_or_else(|| format!("Không hỗ trợ ứng dụng AI: {ai_id}"))?;

    let catalog = read_catalog_from_zip()?;

    if enabled {
        // Install all 26 skills into the AI app's native skills directory
        extract_zip_prefix("skills/", &target.skills_dir)?;

        // Install native plugin package where supported (Antigravity / Codex)
        if let Some(ref plugins_dir) = target.plugins_dir {
            let plugin_root = plugins_dir.join("agent-skills");
            extract_zip_prefix("", &plugin_root)?;
            if target.id == "antigravity" {
                let _ = try_run_agy_plugin(&["plugin", "enable", "agent-skills"]);
            }
        }

        // Install native slash commands (Claude Code / Gemini CLI)
        if let (Some(ref cmd_dir), Some(prefix)) = (&target.commands_dir, target.command_zip_prefix) {
            extract_zip_prefix(prefix, cmd_dir)?;
        }

        // Install agent personas (Claude Code / GitHub Copilot)
        if let Some(ref agents_dir) = target.agents_dir {
            extract_zip_prefix("agents/", agents_dir)?;
        }
    } else {
        // Remove all 26 catalog skills (preserve user's own custom skills)
        for (skill_id, _, _) in &catalog {
            let dir = target.skills_dir.join(skill_id);
            if dir.exists() {
                let _ = fs::remove_dir_all(&dir);
            }
        }

        // Remove native plugin pack
        if let Some(ref plugins_dir) = target.plugins_dir {
            if target.id == "antigravity" {
                let _ = try_run_agy_plugin(&["plugin", "uninstall", "agent-skills"]);
            }
            let plugin_root = plugins_dir.join("agent-skills");
            if plugin_root.exists() {
                let _ = fs::remove_dir_all(&plugin_root);
            }
        }

        // Remove installed slash command wrappers belonging to the pack
        if let (Some(ref cmd_dir), Some(prefix)) = (&target.commands_dir, target.command_zip_prefix) {
            for rel in list_zip_filenames_with_prefix(prefix) {
                let file_path = cmd_dir.join(rel);
                if file_path.is_file() {
                    let _ = fs::remove_file(&file_path);
                }
            }
        }

        // Remove installed agent personas belonging to the pack
        if let Some(ref agents_dir) = target.agents_dir {
            for rel in list_zip_filenames_with_prefix("agents/") {
                let file_path = agents_dir.join(rel);
                if file_path.is_file() {
                    let _ = fs::remove_file(&file_path);
                }
            }
        }
    }

    get_state(ai_id)
}

fn try_run_agy_plugin(args: &[&str]) -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let candidates = ["agy.cmd", "agy.exe", "agy"];
        for bin in candidates {
            if let Ok(status) = std::process::Command::new(bin)
                .args(args)
                .creation_flags(CREATE_NO_WINDOW)
                .status()
            {
                if status.success() {
                    return true;
                }
            }
        }
        false
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::process::Command::new("agy")
            .args(args)
            .status()
            .is_ok_and(|s| s.success())
    }
}

pub fn toggle_native_plugin(
    ai_id: &str,
    plugin_name: &str,
    enabled: bool,
) -> Result<SkillsPluginsState, String> {
    validate_safe_slug(plugin_name)?;
    if plugin_name == "agent-skills" {
        return toggle_pack(ai_id, enabled);
    }
    if plugin_name == "amd-plus" && !enabled {
        return Err("Không thể tắt plugin AMD+ đang hoạt động.".to_string());
    }

    let home = home_dir_or_err()?;
    let targets = build_ai_targets(&home);
    let target = targets
        .iter()
        .find(|t| t.id == ai_id)
        .ok_or_else(|| format!("Không hỗ trợ ứng dụng AI: {ai_id}"))?;

    if target.id == "antigravity" {
        let _ = try_run_agy_plugin(&["plugin", if enabled { "enable" } else { "disable" }, plugin_name]);

        // Also mirror state in plugins_config.json & marker file so UI always reflects toggle
        let cfg_path = home
            .join(".gemini")
            .join("config")
            .join("plugins_config.json");
        let mut root = fs::read_to_string(&cfg_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
            .unwrap_or_else(|| serde_json::json!({ "plugins": {} }));
        if !root.is_object() {
            root = serde_json::json!({ "plugins": {} });
        }
        if let Some(obj) = root.as_object_mut() {
            let plugins = obj
                .entry("plugins")
                .or_insert_with(|| serde_json::json!({}));
            if let Some(pmap) = plugins.as_object_mut() {
                let entry = pmap
                    .entry(plugin_name.to_string())
                    .or_insert_with(|| serde_json::json!({}));
                if let Some(eobj) = entry.as_object_mut() {
                    eobj.insert("enabled".to_string(), serde_json::Value::Bool(enabled));
                }
            }
        }
        if let Some(parent) = cfg_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(pretty) = serde_json::to_string_pretty(&root) {
            let _ = fs::write(&cfg_path, pretty);
        }
    }

    if let Some(ref plugins_dir) = target.plugins_dir {
        let marker = plugins_dir.join(plugin_name).join(".amd_disabled");
        if enabled {
            if marker.exists() {
                let _ = fs::remove_file(&marker);
            }
        } else if plugins_dir.join(plugin_name).is_dir() {
            let _ = fs::write(&marker, "disabled");
        }
    }

    get_state(ai_id)
}

pub fn remove_custom_skill(ai_id: &str, skill_id: &str) -> Result<SkillsPluginsState, String> {
    validate_safe_slug(skill_id)?;
    let home = home_dir_or_err()?;
    let targets = build_ai_targets(&home);
    let target = targets
        .iter()
        .find(|t| t.id == ai_id)
        .ok_or_else(|| format!("Không hỗ trợ ứng dụng AI: {ai_id}"))?;

    let dir = target.skills_dir.join(skill_id);
    if dir.exists() {
        fs::remove_dir_all(&dir)
            .map_err(|e| format!("Không gỡ được kỹ năng `{skill_id}`: {e}"))?;
    }
    get_state(ai_id)
}

pub fn toggle_extra_pack(
    ai_id: &str,
    pack_id: &str,
    enabled: bool,
) -> Result<SkillsPluginsState, String> {
    let home = home_dir_or_err()?;
    let targets = build_ai_targets(&home);
    let target = targets
        .iter()
        .find(|t| t.id == ai_id)
        .ok_or_else(|| format!("Không hỗ trợ ứng dụng AI: {ai_id}"))?;

    match pack_id {
        "ponytail" => {
            if enabled {
                extract_zip_bytes_prefix(PONYTAIL_SKILLS_PACK_ZIP, "skills/", &target.skills_dir)?;
                if let Some(rule_path) = extra_pack_rule_path(target, &home, "ponytail") {
                    if let Ok(content) =
                        read_zip_entry_string(PONYTAIL_SKILLS_PACK_ZIP, ".agents/rules/ponytail.md")
                            .or_else(|_| read_zip_entry_string(PONYTAIL_SKILLS_PACK_ZIP, "AGENTS.md"))
                    {
                        if let Some(parent) = rule_path.parent() {
                            let _ = fs::create_dir_all(parent);
                        }
                        let _ = fs::write(&rule_path, content);
                    }
                }
            } else {
                for (id, _, _, _, _) in ponytail_skill_defs() {
                    let dir = target.skills_dir.join(id);
                    if dir.exists() {
                        let _ = fs::remove_dir_all(&dir);
                    }
                }
                if let Some(rule_path) = extra_pack_rule_path(target, &home, "ponytail") {
                    if rule_path.is_file() {
                        let _ = fs::remove_file(&rule_path);
                    }
                }
            }
        }
        "graphify" => {
            if enabled {
                extract_zip_bytes_prefix(GRAPHIFY_SKILLS_PACK_ZIP, "skills/", &target.skills_dir)?;
                if let Some(rule_path) = extra_pack_rule_path(target, &home, "graphify") {
                    let rule_entry = match target.id {
                        "antigravity" => "always_on/antigravity-rules.md",
                        "claude" => "always_on/claude-md.md",
                        "gemini" => "always_on/gemini-md.md",
                        "copilot" => "always_on/vscode-instructions.md",
                        _ => "always_on/agents-md.md",
                    };
                    if let Ok(content) =
                        read_zip_entry_string(GRAPHIFY_SKILLS_PACK_ZIP, rule_entry)
                            .or_else(|_| read_zip_entry_string(GRAPHIFY_SKILLS_PACK_ZIP, "always_on/agents-md.md"))
                    {
                        if let Some(parent) = rule_path.parent() {
                            let _ = fs::create_dir_all(parent);
                        }
                        let _ = fs::write(&rule_path, content);
                    }
                }
            } else {
                for (id, _, _, _, _) in graphify_skill_defs() {
                    let dir = target.skills_dir.join(id);
                    if dir.exists() {
                        let _ = fs::remove_dir_all(&dir);
                    }
                }
                if let Some(rule_path) = extra_pack_rule_path(target, &home, "graphify") {
                    if rule_path.is_file() {
                        let _ = fs::remove_file(&rule_path);
                    }
                }
            }
        }
        "amd-context-v2" => {
            if enabled {
                extract_zip_bytes_prefix(AMD_CONTEXT_V2_PACK_ZIP, "skills/", &target.skills_dir)?;
                if let Some(rule_path) = extra_pack_rule_path(target, &home, "amd-context-v2") {
                    if let Ok(content) =
                        read_zip_entry_string(AMD_CONTEXT_V2_PACK_ZIP, "rules/amd-context-v2.md")
                    {
                        if let Some(parent) = rule_path.parent() {
                            let _ = fs::create_dir_all(parent);
                        }
                        let _ = fs::write(&rule_path, content);
                    }
                }
                if let Ok((cli_path, _)) =
                    crate::commands::desktop_cli::ensure_installed_cli_path(true)
                {
                    if target.id == "antigravity" {
                        let cmd = cli_path.to_string_lossy().to_string();
                        let _ = crate::modules::mcp_bridge_installer::install_amd_plus_v2_antigravity_plugin(&home, &cmd);
                    }
                }
            } else {
                for (id, _, _, _, _) in amd_context_v2_skill_defs() {
                    let dir = target.skills_dir.join(id);
                    if dir.exists() {
                        let _ = fs::remove_dir_all(&dir);
                    }
                }
                if let Some(rule_path) = extra_pack_rule_path(target, &home, "amd-context-v2") {
                    if rule_path.is_file() {
                        let _ = fs::remove_file(&rule_path);
                    }
                }
                if target.id == "antigravity" {
                    let plugin_dir = home.join(".gemini").join("config").join("plugins").join("amd-plus");
                    if plugin_dir.is_dir() {
                        let _ = fs::remove_dir_all(&plugin_dir);
                    }
                }
            }
        }
        _ => return Err(format!("Không hỗ trợ bộ kỹ năng mở rộng: {pack_id}")),
    }

    get_state(ai_id)
}

pub fn toggle_extra_pack_skill(
    ai_id: &str,
    pack_id: &str,
    skill_id: &str,
    enabled: bool,
) -> Result<SkillsPluginsState, String> {
    validate_safe_slug(skill_id)?;
    let home = home_dir_or_err()?;
    let targets = build_ai_targets(&home);
    let target = targets
        .iter()
        .find(|t| t.id == ai_id)
        .ok_or_else(|| format!("Không hỗ trợ ứng dụng AI: {ai_id}"))?;

    let zip_bytes = match pack_id {
        "ponytail" => PONYTAIL_SKILLS_PACK_ZIP,
        "graphify" => GRAPHIFY_SKILLS_PACK_ZIP,
        "amd-context-v2" => AMD_CONTEXT_V2_PACK_ZIP,
        _ => return Err(format!("Không hỗ trợ bộ kỹ năng mở rộng: {pack_id}")),
    };

    let dest = target.skills_dir.join(skill_id);
    if enabled {
        let prefix = format!("skills/{skill_id}/");
        let files = extract_zip_bytes_prefix(zip_bytes, &prefix, &dest)?;
        if files.is_empty() {
            return Err(format!("Không tìm thấy kỹ năng `{skill_id}` trong gói `{pack_id}`."));
        }
    } else if dest.exists() {
        fs::remove_dir_all(&dest)
            .map_err(|e| format!("Không gỡ được kỹ năng `{skill_id}`: {e}"))?;
    }

    get_state(ai_id)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DisabledSkillVaultMeta {
    vault_id: String,
    ai_id: String,
    id: String,
    name: String,
    description: String,
    original_path: String,
    source_kind: String,
    source_label: String,
    plugin_name: Option<String>,
    is_dir: bool,
    payload_name: String,
}

fn vault_dir_for_ai(home: &Path, ai_id: &str) -> PathBuf {
    home.join(".amd-plus")
        .join("disabled-skills-vault")
        .join(ai_id)
}

fn copy_path_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    if src.is_dir() {
        fs::create_dir_all(dst)
            .map_err(|e| format!("Không tạo được thư mục {}: {e}", dst.display()))?;
        for entry in fs::read_dir(src)
            .map_err(|e| format!("Không đọc được thư mục {}: {e}", src.display()))?
            .flatten()
        {
            let from = entry.path();
            let to = dst.join(entry.file_name());
            copy_path_recursive(&from, &to)?;
        }
    } else {
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Không tạo được thư mục {}: {e}", parent.display()))?;
        }
        fs::copy(src, dst)
            .map_err(|e| format!("Không sao chép được tệp {}: {e}", src.display()))?;
    }
    Ok(())
}

fn move_path_safe(src: &Path, dst: &Path) -> Result<(), String> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không tạo được thư mục {}: {e}", parent.display()))?;
    }
    if fs::rename(src, dst).is_ok() {
        return Ok(());
    }
    copy_path_recursive(src, dst)?;
    if src.is_dir() {
        fs::remove_dir_all(src)
            .map_err(|e| format!("Không gỡ được thư mục nguồn {}: {e}", src.display()))?;
    } else {
        fs::remove_file(src)
            .map_err(|e| format!("Không gỡ được tệp nguồn {}: {e}", src.display()))?;
    }
    Ok(())
}

fn read_vault_items(home: &Path, ai_id: &str) -> Vec<CustomSkillItem> {
    let dir = vault_dir_for_ai(home, ai_id);
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let meta_path = entry.path().join("meta.json");
        let Ok(raw) = fs::read_to_string(&meta_path) else {
            continue;
        };
        let Ok(meta) = serde_json::from_str::<DisabledSkillVaultMeta>(&raw) else {
            continue;
        };
        out.push(CustomSkillItem {
            id: meta.id,
            name: meta.name,
            description: meta.description,
            path: meta.original_path,
            source_kind: meta.source_kind,
            source_label: meta.source_label,
            plugin_name: meta.plugin_name,
            can_remove: false,
            enabled: false,
            vault_id: Some(meta.vault_id),
        });
    }
    out
}

pub fn toggle_detected_item(
    ai_id: &str,
    item_path: &str,
    vault_id: Option<&str>,
    name: Option<&str>,
    description: Option<&str>,
    source_kind: Option<&str>,
    source_label: Option<&str>,
    plugin_name: Option<&str>,
    enabled: bool,
    workspace_path: Option<&str>,
) -> Result<SkillsPluginsState, String> {
    validate_safe_slug(ai_id)?;
    let home = home_dir_or_err()?;

    if enabled {
        // Re-install from Skill Vault back to exact original path
        let vid = vault_id
            .ok_or_else(|| "Thiếu mã vault để khôi phục mục đã tắt.".to_string())?;
        validate_safe_slug(vid)?;
        let entry_dir = vault_dir_for_ai(&home, ai_id).join(vid);
        let meta_path = entry_dir.join("meta.json");
        let raw = fs::read_to_string(&meta_path)
            .map_err(|e| format!("Không tìm thấy bản lưu dự phòng để bật lại: {e}"))?;
        let meta: DisabledSkillVaultMeta = serde_json::from_str(&raw)
            .map_err(|e| format!("Lỗi đọc thông tin bản lưu dự phòng: {e}"))?;
        let payload_src = entry_dir.join(&meta.payload_name);
        let dest = PathBuf::from(&meta.original_path);
        if dest.exists() {
            if dest.is_dir() {
                let _ = fs::remove_dir_all(&dest);
            } else {
                let _ = fs::remove_file(&dest);
            }
        }
        move_path_safe(&payload_src, &dest)?;
        let _ = fs::remove_dir_all(&entry_dir);
    } else {
        // Disable = move out of active AI folder into Skill Vault (true removal from AI app, reversible anytime)
        let src = PathBuf::from(item_path);
        if !src.exists() {
            return Err(format!("Không tìm thấy đường dẫn `{item_path}` để tắt."));
        }
        let is_dir = src.is_dir();
        let file_name = src
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(|| "Đường dẫn mục không hợp lệ.".to_string())?
            .to_string();
        let safe_prefix: String = file_name
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
            .take(32)
            .collect();
        let vid = format!("{safe_prefix}-{}", uuid::Uuid::new_v4().simple());
        let entry_dir = vault_dir_for_ai(&home, ai_id).join(&vid);
        fs::create_dir_all(&entry_dir)
            .map_err(|e| format!("Không tạo được thư mục lưu trữ tạm: {e}"))?;

        let payload_name = if is_dir {
            "payload_dir".to_string()
        } else {
            format!("payload_{file_name}")
        };
        let payload_dst = entry_dir.join(&payload_name);
        move_path_safe(&src, &payload_dst)?;

        let meta = DisabledSkillVaultMeta {
            vault_id: vid,
            ai_id: ai_id.to_string(),
            id: file_name.clone(),
            name: name.unwrap_or(&file_name).to_string(),
            description: description.unwrap_or("").to_string(),
            original_path: item_path.to_string(),
            source_kind: source_kind.unwrap_or("user").to_string(),
            source_label: source_label.unwrap_or("Tùy chỉnh").to_string(),
            plugin_name: plugin_name.map(str::to_string),
            is_dir,
            payload_name,
        };
        let meta_json = serde_json::to_string_pretty(&meta)
            .map_err(|e| format!("Lỗi lưu thông tin vault: {e}"))?;
        fs::write(entry_dir.join("meta.json"), meta_json)
            .map_err(|e| format!("Không ghi được meta.json: {e}"))?;
    }

    get_state_with_workspace(ai_id, workspace_path)
}
