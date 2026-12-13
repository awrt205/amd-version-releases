use crate::modules::jailbreaks::{self, JailbreakFileContent, JailbreaksCatalog};

#[tauri::command(async)]
pub fn jailbreaks_list() -> Result<JailbreaksCatalog, String> {
    jailbreaks::list_catalog()
}

#[tauri::command(async)]
pub fn jailbreaks_get_content(id: String) -> Result<JailbreakFileContent, String> {
    jailbreaks::get_file_content(&id)
}
