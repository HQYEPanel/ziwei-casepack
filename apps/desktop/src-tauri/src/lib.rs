//! Tauri 2 shell: loads the local-only web UI (`apps/web/dist`) in a native
//! window. All decryption and parsing runs inside the WebView; no network is used.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running ziwei-casepack desktop");
}
