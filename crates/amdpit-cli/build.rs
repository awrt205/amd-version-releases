fn main() {
    let package_path = "../../package.json";
    println!("cargo:rerun-if-changed={package_path}");
    let package: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(package_path).expect("read Amdpit package.json"),
    )
    .expect("parse Amdpit package.json");
    let version = package["version"].as_str().expect("Amdpit app version");
    println!("cargo:rustc-env=AMDPIT_CLI_VERSION={version}");
}
