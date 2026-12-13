// Khởi chạy thông thường và các tiến trình nền trên Windows không được tạo cửa sổ console.
// Dự án AMD+Pit — Tác giả: AMD+
#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

fn main() {
    amdpit_tools_lib::init_security_hardening();
    #[cfg(windows)]
    if let Some(code) = amdpit_tools_lib::try_run_amd_studio() {
        std::process::exit(code);
    }
    #[cfg(windows)]
    if let Some(code) = amdpit_tools_lib::try_run_antigravity_background_worker() {
        std::process::exit(code);
    }
    #[cfg(target_os = "windows")]
    if let Some(code) = amdpit_tools_lib::try_record_antigravity_ssh_host_key_proof() {
        std::process::exit(code);
    }
    if let Some(code) = amdpit_tools_lib::try_run_codebuddy_cli() {
        std::process::exit(code);
    }
    #[cfg(target_os = "windows")]
    if let Some(code) = amdpit_tools_lib::try_run_codex_package_launcher() {
        std::process::exit(code);
    }
    if let Some(code) = amdpit_tools_lib::try_run_codex_cli_resume() {
        std::process::exit(code);
    }
    amdpit_tools_lib::run()
}
