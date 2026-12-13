use crate::models;
use crate::modules;
use crate::modules::antigravity_background_quota_refresh::{self, Trigger};
use tauri::AppHandle;

async fn save_oauth_account(
    app: &AppHandle,
    token_res: modules::oauth::TokenResponse,
    note_update: modules::account::AccountNoteUpdate,
) -> Result<models::Account, String> {
    modules::logger::log_info("Ủy quyền OAuth thành công, đang kiểm tra refresh_token...");

    let refresh_token = token_res.refresh_token.ok_or_else(|| {
        let msg = "Không lấy được Refresh Token.\n\n\\\n         Nguyên nhân có thể: Bạn đã ủy quyền cho ứng dụng này trước đó\n\n\\\n         Cách khắc phục:\n\\\n         1. Truy cập https://myaccount.google.com/permissions\n\\\n         2. Thu hồi quyền truy cập của 'Antigravity Tools'\n\\\n         3. Thực hiện lại ủy quyền OAuth"
            .to_string();
        modules::logger::log_error(&msg);
        msg
    })?;

    modules::logger::log_info("Đang lấy thông tin người dùng...");
    let user_info = modules::oauth::get_user_info(&token_res.access_token)
        .await
        .map_err(|e| {
            modules::logger::log_error(&format!("Lấy thông tin người dùng thất bại: {}", e));
            e
        })?;

    modules::logger::log_info(&format!(
        "Người dùng: {} ({})",
        user_info.email,
        user_info.name.as_deref().unwrap_or("Không có tên")
    ));

    let token_data = models::TokenData::new(
        token_res.access_token,
        refresh_token,
        token_res.expires_in,
        Some(user_info.email.clone()),
        None,
        user_info.id.clone(),
    )
    .with_oauth_metadata(token_res.oauth_client_key, token_res.id_token);

    let account = tauri::async_runtime::spawn_blocking(move || {
        let mut account = modules::upsert_account(
            user_info.email.clone(),
            user_info.get_display_name(),
            token_data,
        )?;
        modules::account::apply_account_note_after_oauth(&mut account, note_update)?;
        Ok::<_, String>(account)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| {
        modules::logger::log_error(&format!("Lưu tài khoản thất bại: {}", e));
        e
    })?;

    modules::logger::log_info(&format!("Thêm tài khoản thành công: {}", account.email));
    modules::websocket::broadcast_data_changed("oauth_login");
    antigravity_background_quota_refresh::schedule(app, [account.id.clone()], Trigger::OAuth);
    Ok(account)
}

#[tauri::command]
pub async fn start_oauth_login(
    app_handle: AppHandle,
    browser_id: Option<String>,
    note: Option<String>,
    two_factor_secret: Option<String>,
    account_password: Option<String>,
    phone_number: Option<String>,
    mail_url: Option<String>,
    aux_email: Option<String>,
) -> Result<models::Account, String> {
    modules::logger::log_info("Bắt đầu quy trình ủy quyền OAuth...");

    let token_res = modules::oauth_server::start_oauth_flow(app_handle.clone(), browser_id)
        .await
        .map_err(|e| {
            modules::logger::log_error(&format!("Quy trình OAuth thất bại: {}", e));
            e
        })?;

    save_oauth_account(
        &app_handle,
        token_res,
        modules::account::AccountNoteUpdate {
            note,
            two_factor_secret,
            account_password,
            phone_number,
            mail_url,
            aux_email,
        },
    )
    .await
}

#[tauri::command]
pub async fn complete_oauth_login(
    app_handle: AppHandle,
    note: Option<String>,
    two_factor_secret: Option<String>,
    account_password: Option<String>,
    phone_number: Option<String>,
    mail_url: Option<String>,
    aux_email: Option<String>,
) -> Result<models::Account, String> {
    modules::logger::log_info("Hoàn tất quy trình ủy quyền OAuth...");

    let token_res = modules::oauth_server::complete_oauth_flow(app_handle.clone())
        .await
        .map_err(|e| {
            modules::logger::log_error(&format!("Quy trình OAuth thất bại: {}", e));
            e
        })?;

    save_oauth_account(
        &app_handle,
        token_res,
        modules::account::AccountNoteUpdate {
            note,
            two_factor_secret,
            account_password,
            phone_number,
            mail_url,
            aux_email,
        },
    )
    .await
}

#[tauri::command]
pub async fn prepare_oauth_url(app_handle: AppHandle) -> Result<String, String> {
    modules::oauth_server::prepare_oauth_url(app_handle).await
}

#[tauri::command]
pub async fn submit_oauth_callback_url(
    app_handle: AppHandle,
    callback_url: String,
) -> Result<(), String> {
    modules::oauth_server::submit_oauth_callback_url(app_handle, callback_url.as_str()).await
}

#[tauri::command]
pub async fn cancel_oauth_login() -> Result<(), String> {
    modules::oauth_server::cancel_oauth_flow();
    Ok(())
}
