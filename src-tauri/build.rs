#[cfg(target_os = "macos")]
use swift_rs::SwiftLinker;

#[cfg(target_os = "macos")]
use std::path::PathBuf;
mod build_frontend;

#[cfg(target_os = "macos")]
fn link_macos_swift_runtime_rpaths() {
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
}

#[cfg(target_os = "macos")]
fn link_swift_package_products(package_name: &str) {
    // Use the same DEBUG value as swift-rs when choosing SwiftPM configuration.
    let configuration = if std::env::var("DEBUG").ok().as_deref() == Some("true") {
        "Debug"
    } else {
        "Release"
    };
    let products_dir = PathBuf::from(
        std::env::var("OUT_DIR").expect("OUT_DIR is required for Swift package linking"),
    )
    .join("swift-rs")
    .join(package_name)
    .join("out/Products")
    .join(configuration);
    // Xcode 27 / Swift 6.4 writes here. Keep swift-rs's original search path
    // as well, since older SwiftPM versions still use the target triple path.
    println!("cargo:rustc-link-search=native={}", products_dir.display());
}

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rustc-check-cfg=cfg(has_embedded_native_surface)");
    println!("cargo:rerun-if-changed=resources/embedded/amdpit-native.manifest.json");
    if std::path::Path::new("resources/embedded/amdpit-native.exe.gz").exists()
        && std::path::Path::new("resources/embedded/amdpit-native.manifest.json").exists()
    {
        println!("cargo:rustc-cfg=has_embedded_native_surface");
    }
    // Build-script cfg describes the host, not the binary being linked. Reserve
    // 16 MiB for the Windows MSVC host application even when cross-compiling:
    // AMD+ Studio runs from this same program and its interface thread calls
    // OFX/VST plug-ins that may recurse deeply (only address space until used).
    // Scope the flag to the application binary, not the library or sidecars.
    let target = std::env::var("TARGET").expect("TARGET is required");
    let profile = std::env::var("PROFILE").unwrap_or_default();
    if target.ends_with("-windows-msvc") {
        println!("cargo:rustc-link-arg-bin=amdpit-tools=/STACK:16777216");
        if profile == "release" {
            // Production Windows binary hardening: ASLR, High-Entropy VA, DEP, CFG, and zero PDB leak
            println!("cargo:rustc-link-arg-bin=amdpit-tools=/DYNAMICBASE");
            println!("cargo:rustc-link-arg-bin=amdpit-tools=/HIGHENTROPYVA");
            println!("cargo:rustc-link-arg-bin=amdpit-tools=/NXCOMPAT");
            println!("cargo:rustc-link-arg-bin=amdpit-tools=/GUARD:CF");
            println!("cargo:rustc-link-arg-bin=amdpit-tools=/DEBUG:NONE");
        }
    }
    build_frontend::verify_production_frontend(&target);
    println!("cargo:rustc-env=AMDPIT_RUST_TARGET={target}");

    // Nhúng kênh build (release / test) và kho GitHub Update Online vào binary tại thời điểm biên dịch
    println!("cargo:rerun-if-env-changed=AMDPIT_BUILD_CHANNEL");
    println!("cargo:rerun-if-env-changed=AMDPIT_UPDATE_REPO");
    let channel_config_path = std::path::Path::new("../scripts/release/release-channel.json");
    if channel_config_path.exists() {
        println!("cargo:rerun-if-changed=../scripts/release/release-channel.json");
    }
    let build_channel = std::env::var("AMDPIT_BUILD_CHANNEL")
        .ok()
        .map(|v| v.trim().to_ascii_lowercase())
        .filter(|v| v == "release" || v == "test")
        .unwrap_or_else(|| {
            if profile == "release" {
                "release".to_string()
            } else {
                "test".to_string()
            }
        });
    let update_repo = std::env::var("AMDPIT_UPDATE_REPO")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .or_else(|| {
            std::fs::read_to_string(channel_config_path)
                .ok()
                .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
                .and_then(|val| {
                    val.get("githubRepo")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_string())
                })
                .filter(|v| !v.is_empty())
        })
        .unwrap_or_default();
    println!("cargo:rustc-env=AMDPIT_BUILD_CHANNEL={build_channel}");
    println!("cargo:rustc-env=AMDPIT_UPDATE_REPO={update_repo}");

    // The cfg gate selects the build host. Only link Swift for a macOS target,
    // otherwise macOS-to-Windows builds inherit Darwin-only linker arguments.
    #[cfg(target_os = "macos")]
    if target.ends_with("-apple-darwin") {
        SwiftLinker::new("12.0")
            .with_package("MacosNativeMenuSwift", "native/macos-native-menu")
            .link();
        link_swift_package_products("MacosNativeMenuSwift");
        link_macos_swift_runtime_rpaths();
    }

    tauri_build::build()
}
