mod keychain;

/// Application entry point. All functionality lives in the bundled Next.js static frontend;
/// the Rust shell only provides a native window and the Tauri protocol.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            keychain::keychain_set,
            keychain::keychain_get,
            keychain::keychain_delete
        ])
        .run(tauri::generate_context!())
        .expect("error while running my-notes");
}
