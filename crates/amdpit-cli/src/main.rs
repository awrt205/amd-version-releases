use anyhow::{bail, Context};
use clap::{Parser, Subcommand, ValueEnum};
use amdpit_core::modules::{codex_account, cursor_account, github_copilot_account};
use serde::Serialize;
use tabled::{Table, Tabled};

mod automation;
mod mcp;

const SKILL: &str = include_str!("../../../skills/amdpit-local/SKILL.md");

#[derive(Parser)]
#[command(author, version = env!("AMDPIT_CLI_VERSION"), about = "Amdpit Tools CLI")]
struct Cli {
    /// Emit machine-readable JSON on stdout for successful commands
    #[arg(long, global = true)]
    json: bool,

    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Clone, Copy, ValueEnum)]
enum Platform {
    Codex,
    Cursor,
    #[value(alias = "github_copilot", alias = "github-copilot")]
    Copilot,
}

impl Platform {
    fn name(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Cursor => "cursor",
            Self::Copilot => "copilot",
        }
    }
}

#[derive(Subcommand)]
enum Commands {
    /// List saved account IDs, email addresses, plans and tags
    List {
        #[arg(value_enum, ignore_case = true)]
        platform: Platform,
    },
    /// Select a saved Codex or Cursor account for its default client profile
    Switch {
        #[arg(value_enum, ignore_case = true)]
        platform: Platform,
        /// Exact account ID or a unique email address
        account: String,
    },
    /// Show the availability of quota queries for a platform
    Quota {
        #[arg(value_enum, ignore_case = true)]
        platform: Platform,
    },
    Account {
        #[command(subcommand)]
        command: automation::AccountCommand,
    },
    /// Verify the connection to Amdpit and list desktop switch capabilities
    Doctor,
    /// List T3 Code instances and switch provider accounts inside T3 Code
    T3code {
        #[command(subcommand)]
        command: automation::T3CodeCommand,
    },
    ApiService {
        #[command(subcommand)]
        command: automation::ApiServiceCommand,
    },
    /// Inspect or claim cross-app context handoff snapshots
    Handoff {
        #[command(subcommand)]
        command: automation::HandoffCommand,
    },
    /// Inspect cross-app MCP Mesh shared artifacts and delegated tasks
    Mesh {
        #[command(subcommand)]
        command: automation::MeshCommand,
    },
    /// Serve Amdpit tools to a local MCP client over standard input and output
    Mcp,
    /// Run a low-latency (<10ms) AMD+ Context Engine V2.0 lifecycle hook (fail-open)
    Hook {
        /// Hook event name: SessionStart, PreToolUse, PostToolUse, PreInvocation, PreCompact, Stop
        event: String,
        /// Host AI application identifier (antigravity, claude, codex, cursor, gemini, windsurf, copilot, kiro, opencode)
        #[arg(long, default_value = "antigravity")]
        host: String,
        /// Workspace root path (defaults to current working directory)
        #[arg(long)]
        workspace: Option<std::path::PathBuf>,
    },
    /// Run AMD+ Context Engine V2.0 doctor & Multi-AI MCP Schema Tax audit
    ContextAudit {
        /// Workspace root path (defaults to current working directory)
        #[arg(long)]
        workspace: Option<std::path::PathBuf>,
        /// Clear stale Antigravity CLI MCP schema cache directories
        #[arg(long, default_value_t = false)]
        clean_agy_cache: bool,
    },
    /// Print the Amdpit Agent Skill as a SKILL.md file
    Skill,
}

#[derive(Serialize, Tabled)]
struct AccountDisplay {
    #[tabled(rename = "ID")]
    id: String,
    #[tabled(rename = "Email")]
    email: String,
    #[tabled(rename = "Plan")]
    plan: String,
    #[tabled(rename = "Tags")]
    tags: String,
}

impl AccountDisplay {
    fn new(id: String, email: String, plan: Option<String>, tags: Option<Vec<String>>) -> Self {
        Self {
            id,
            email,
            plan: plan.unwrap_or_default(),
            tags: tags.unwrap_or_default().join(", "),
        }
    }
}

fn list_accounts(platform: Platform) -> anyhow::Result<Vec<AccountDisplay>> {
    let (accounts, warning) = match platform {
        Platform::Codex => (
            codex_account::list_accounts_checked()
                .map_err(anyhow::Error::msg)?
                .into_iter()
                .map(|a| AccountDisplay::new(a.id, a.email, a.plan_type, a.tags))
                .collect(),
            None,
        ),
        Platform::Cursor => {
            let (accounts, warning) =
                cursor_account::list_accounts_for_cli().map_err(anyhow::Error::msg)?;
            let rows = accounts
                .into_iter()
                .map(|a| AccountDisplay::new(a.id, a.email, a.membership_type, a.tags))
                .collect();
            (rows, warning)
        }
        Platform::Copilot => {
            let (accounts, warning) =
                github_copilot_account::list_accounts_for_cli().map_err(anyhow::Error::msg)?;
            let rows = accounts
                .into_iter()
                .map(|a| {
                    AccountDisplay::new(
                        a.id,
                        a.github_email.unwrap_or_default(),
                        a.copilot_plan,
                        a.tags,
                    )
                })
                .collect();
            (rows, warning)
        }
    };
    if let Some(warning) = warning {
        eprintln!("Warning: {warning}");
    }
    Ok(accounts)
}

fn resolve_account_id<'a>(
    accounts: &'a [AccountDisplay],
    selector: &str,
) -> anyhow::Result<&'a str> {
    let selector = selector.trim();
    if let Some(account) = accounts.iter().find(|account| account.id == selector) {
        return Ok(&account.id);
    }
    let mut matches = accounts.iter().filter(|account| {
        !account.email.is_empty() && account.email.eq_ignore_ascii_case(selector)
    });
    let account = matches
        .next()
        .context("Account not found. List the saved accounts and use an account ID.")?;
    if matches.next().is_some() {
        bail!("More than one account has that email address. Use an account ID.");
    }
    Ok(&account.id)
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();

    match cli.command {
        Some(Commands::List { platform }) => {
            let accounts = list_accounts(platform)?;
            if cli.json {
                println!("{}", serde_json::to_string(&accounts)?);
            } else if accounts.is_empty() {
                println!("No accounts found.");
            } else {
                println!("{}", Table::new(accounts));
            }
        }
        Some(Commands::Switch { platform, account }) => {
            if matches!(platform, Platform::Copilot) {
                bail!("GitHub Copilot switching requires the Amdpit Tools desktop app.");
            }
            let accounts = list_accounts(platform)?;
            let account_id = resolve_account_id(&accounts, &account)?;
            match platform {
                Platform::Codex => {
                    codex_account::switch_account_managed(account_id)
                        .await
                        .map_err(anyhow::Error::msg)?;
                }
                Platform::Cursor => {
                    cursor_account::inject_to_cursor(account_id).map_err(anyhow::Error::msg)?;
                }
                Platform::Copilot => unreachable!("Copilot switching is rejected before lookup"),
            }
            if cli.json {
                println!(
                    "{}",
                    serde_json::json!({
                        "platform": platform.name(),
                        "accountId": account_id,
                    })
                );
            } else {
                println!(
                    "Selected {account_id} for the default {} profile.",
                    platform.name()
                );
            }
        }
        Some(Commands::Quota { platform }) => {
            bail!(
                "Quota queries for {} are not available in the CLI.",
                platform.name()
            );
        }
        Some(Commands::Account { command }) => automation::run_account(command, cli.json).await?,
        Some(Commands::Doctor) => {
            use amdpit_core::modules::automation_protocol::Operation;
            automation::run_operation(Operation::Health, cli.json).await?;
        }
        Some(Commands::T3code { command }) => automation::run_operation(command.into(), cli.json).await?,
        Some(Commands::ApiService { command }) => {
            automation::run_api_service(command, cli.json).await?
        }
        Some(Commands::Handoff { command }) => automation::run_operation(command.into(), cli.json).await?,
        Some(Commands::Mesh { command }) => automation::run_operation(command.into(), cli.json).await?,
        Some(Commands::Mcp) => mcp::serve().await?,
        Some(Commands::Hook {
            event,
            host,
            workspace,
        }) => {
            use std::io::Read;
            let mut raw = String::new();
            let _ = std::io::stdin().read_to_string(&mut raw);
            let cleaned = raw.strip_prefix('\u{feff}').unwrap_or(&raw).trim();
            let payload: serde_json::Value = if cleaned.is_empty() {
                serde_json::json!({})
            } else {
                serde_json::from_str(cleaned).unwrap_or_else(|_| serde_json::json!({}))
            };
            let ws = workspace
                .or_else(|| {
                    payload
                        .get("cwd")
                        .or_else(|| payload.get("workspacePath"))
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(std::path::PathBuf::from)
                        .or_else(|| {
                            payload
                                .get("workspacePaths")
                                .and_then(|v| v.as_array())
                                .and_then(|arr| arr.first())
                                .and_then(|v| v.as_str())
                                .filter(|s| !s.trim().is_empty())
                                .map(std::path::PathBuf::from)
                        })
                })
                .unwrap_or_else(|| {
                    std::env::current_dir().unwrap_or_else(|_| std::path::PathBuf::from("."))
                });
            let agy_fast =
                amdpit_core::modules::context_engine::project::detect_agy_fast_installed();
            let out = amdpit_core::modules::context_engine::hooks::dispatch_hook(
                &event, &host, &ws, &payload, agy_fast,
            );
            println!("{}", serde_json::to_string(&out).unwrap_or_else(|_| "{}".to_string()));
        }
        Some(Commands::ContextAudit {
            workspace,
            clean_agy_cache,
        }) => {
            let ws = workspace.unwrap_or_else(|| {
                std::env::current_dir().unwrap_or_else(|_| std::path::PathBuf::from("."))
            });
            let report = amdpit_core::modules::context_engine::run_doctor(&ws, clean_agy_cache);
            if cli.json {
                println!("{}", serde_json::to_string_pretty(&report)?);
            } else {
                println!(
                    "AMD+ Context Engine v{} | project={} | branch={} | agy-fast={}",
                    report.engine_version,
                    report.project_key,
                    report.git_branch,
                    if report.agy_fast_coexisting {
                        "Co-op Zero-Overlap"
                    } else {
                        "Standalone"
                    }
                );
                for c in &report.checks {
                    println!("[{}] {} — {}", c.status, c.code, c.message);
                }
            }
        }
        Some(Commands::Skill) if cli.json => println!("{}", serde_json::to_string(SKILL)?),
        Some(Commands::Skill) => print!("{SKILL}"),
        None if cli.json => bail!("Specify a command for JSON output."),
        None => println!("Welcome to Amdpit CLI! Use --help for commands."),
    }
    Ok(())
}
