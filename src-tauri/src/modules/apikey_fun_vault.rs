use std::{
    fs,
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};

use super::{
    account, atomic_write, background_maintenance, secure_account_storage::LocalVaultCipher,
};

const FILE: &str = "apikey_fun_vault.json";
const CHECKPOINT: &str = "apikey_fun_vault.recovery.json";
const CHECKPOINT_REQUIRED: &str = "apikey_fun_vault_checkpoint_required";
const KIND: &str = "apikey-fun-vault";
const VERSION: u32 = 1;
const CHECKPOINT_BYTES: u64 = background_maintenance::BATCH_BYTES;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedApiKey {
    id: String,
    key: String,
    name: String,
    created_at: u64,
    last_used_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_remaining: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    added_to_codex_at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    codex_provider_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    added_to_claude_at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    claude_account_name: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct ApiKeyFunVault {
    version: u32,
    revision: u64,
    keys: Vec<ManagedApiKey>,
}

fn decode(cipher: &LocalVaultCipher, content: &str) -> Result<ApiKeyFunVault, String> {
    let snapshot: ApiKeyFunVault = cipher.unseal(KIND, content)?;
    if snapshot.version != VERSION {
        return Err("Phiên bản kho khóa APIKEY.FUN không được hỗ trợ".into());
    }
    Ok(snapshot)
}

fn read_at(root: &Path) -> Result<Option<ApiKeyFunVault>, String> {
    let content = match fs::read_to_string(root.join(FILE)) {
        Ok(content) => content,
        Err(error) if error.kind() == ErrorKind::NotFound => {
            return if root
                .join(CHECKPOINT)
                .try_exists()
                .map_err(|error| error.to_string())?
            {
                Err(CHECKPOINT_REQUIRED.into())
            } else {
                Ok(None)
            };
        }
        Err(error) => return Err(format!("Đọc kho khóa APIKEY.FUN thất bại: {error}")),
    };
    decode(&LocalVaultCipher::open(root, false)?, &content).map(Some)
}

fn lock_file(root: &Path, name: &str) -> Result<fs::File, String> {
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(root.join(name))
        .map_err(|error| format!("Mở khóa của kho khóa APIKEY.FUN thất bại: {error}"))?;
    fs2::FileExt::try_lock_exclusive(&lock)
        .map_err(|_| "Kho khóa APIKEY.FUN đang được sử dụng, vui lòng thử lại".to_string())?;
    Ok(lock)
}

fn read_checkpoint_content(path: &Path) -> Result<Option<String>, String> {
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("Đọc bản sao lưu khôi phục APIKEY.FUN thất bại: {error}")),
    };
    let mut content = String::new();
    file.take(CHECKPOINT_BYTES + 1)
        .read_to_string(&mut content)
        .map_err(|error| format!("Đọc bản sao lưu khôi phục APIKEY.FUN thất bại: {error}"))?;
    if content.len() as u64 > CHECKPOINT_BYTES {
        return Err("Bản sao lưu khôi phục APIKEY.FUN vượt quá giới hạn xử lý".into());
    }
    Ok(Some(content))
}

fn checkpoint_at(root: &Path) -> Result<bool, String> {
    let _lock = lock_file(root, "apikey_fun_vault.recovery.lock")?;
    let Some(content) = read_checkpoint_content(&root.join(FILE))? else {
        return Ok(true);
    };
    let cipher = LocalVaultCipher::open(root, false)?;
    let live = decode(&cipher, &content)?;
    let path = root.join(CHECKPOINT);
    if let Ok(Some(previous)) = read_checkpoint_content(&path) {
        if previous == content {
            return Ok(true);
        }
        if decode(&cipher, &previous).is_ok_and(|snapshot| snapshot.revision > live.revision) {
            return Err("Đã có bản sao lưu khôi phục APIKEY.FUN mới hơn kho khóa hiện tại".into());
        }
    }
    atomic_write::write_secret_string_atomic(&path, &content)?;
    // Check the live source again in the next maintenance batch. A save may
    // have completed while this snapshot was being written.
    Ok(false)
}

fn schedule_checkpoint(root: PathBuf) {
    let key = format!("apikey-fun-recovery:{}", root.display());
    background_maintenance::schedule(key, move || checkpoint_at(&root));
}

fn restore_at(root: &Path) -> Result<ApiKeyFunVault, String> {
    let _live_lock = lock_file(root, "apikey_fun_vault.lock")?;
    let path = root.join(FILE);
    if path.try_exists().map_err(|error| error.to_string())? {
        return Err("apikey_fun_vault_already_exists".into());
    }
    let _checkpoint_lock = lock_file(root, "apikey_fun_vault.recovery.lock")?;
    let content =
        read_checkpoint_content(&root.join(CHECKPOINT))?.ok_or("Thiếu bản sao lưu khôi phục APIKEY.FUN")?;
    let snapshot = decode(&LocalVaultCipher::open(root, false)?, &content)?;
    let mut temp = tempfile::NamedTempFile::new_in(root).map_err(|error| error.to_string())?;
    temp.write_all(content.as_bytes())
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|error| error.to_string())?;
    temp.persist_noclobber(&path)
        .map_err(|error| error.error.to_string())?;
    Ok(snapshot)
}

fn write_at(
    root: &Path,
    expected_revision: Option<u64>,
    keys: Vec<ManagedApiKey>,
) -> Result<ApiKeyFunVault, String> {
    let _lock = lock_file(root, "apikey_fun_vault.lock")?;

    let current = read_at(root)?;
    let revision = match (current, expected_revision) {
        (Some(snapshot), None) => return Ok(snapshot),
        (Some(snapshot), Some(expected)) if snapshot.revision == expected => snapshot
            .revision
            .checked_add(1)
            .ok_or("Tràn phiên bản kho khóa APIKEY.FUN")?,
        (None, None) => 0,
        _ => return Err("Kho khóa APIKEY.FUN đã được cập nhật, vui lòng thử lại".into()),
    };
    let snapshot = ApiKeyFunVault {
        version: VERSION,
        revision,
        keys,
    };
    let cipher = LocalVaultCipher::open(root, revision == 0)?;
    let content = cipher.seal(KIND, &snapshot)?;
    atomic_write::write_secret_string_atomic(&root.join(FILE), &content)?;
    Ok(snapshot)
}

pub fn load() -> Result<Option<ApiKeyFunVault>, String> {
    read_at(&account::get_data_dir()?)
}

pub fn write(
    expected_revision: Option<u64>,
    keys: Vec<ManagedApiKey>,
) -> Result<ApiKeyFunVault, String> {
    let root = account::get_data_dir()?;
    let snapshot = write_at(&root, expected_revision, keys)?;
    schedule_checkpoint(root);
    Ok(snapshot)
}

pub fn schedule_recovery_checkpoint() -> Result<(), String> {
    schedule_checkpoint(account::get_data_dir()?);
    Ok(())
}

pub fn restore() -> Result<ApiKeyFunVault, String> {
    restore_at(&account::get_data_dir()?)
}

pub fn export_legacy(path: &Path) -> Result<(), String> {
    export_legacy_at(&account::get_data_dir()?, path)
}

fn export_legacy_at(root: &Path, path: &Path) -> Result<(), String> {
    let directory = path.parent().ok_or("Không thể định vị thư mục xuất")?;
    let filename = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Tên tệp xuất không hợp lệ")?;
    let protected = [
        FILE,
        CHECKPOINT,
        "secure-account-storage.key",
        "apikey_fun_vault.lock",
        "apikey_fun_vault.recovery.lock",
    ];
    if fs::canonicalize(directory).map_err(|error| error.to_string())?
        == fs::canonicalize(root).map_err(|error| error.to_string())?
        && protected.iter().any(|name| {
            filename
                .trim_end_matches([' ', '.'])
                .eq_ignore_ascii_case(name)
        })
    {
        return Err("Xuất APIKEY.FUN không được ghi đè kho khóa, bản sao lưu khôi phục hoặc tệp khóa".into());
    }
    let snapshot = read_at(root)?.ok_or("Kho khóa APIKEY.FUN chưa được khởi tạo")?;
    let content = serde_json::to_string_pretty(&snapshot.keys)
        .map_err(|_| "Tuần tự hóa danh sách khóa phiên bản cũ APIKEY.FUN thất bại")?;
    atomic_write::write_secret_string_atomic(path, &content)
}
