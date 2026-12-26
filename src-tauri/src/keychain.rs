//! OS keychain commands for the desktop shell (docs/sync-strategy.md Part A: tokens live only in
//! the OS keychain). The frontend reaches these through `invoke("keychain_*")` only; there is no
//! generic filesystem, shell or network access.
//!
//! Errors are returned as fixed strings: they never include the stored value or backend details
//! that could echo a secret.

use keyring::{Entry, Error as KeyringError};

const ERR_OPEN: &str = "Could not open the OS keychain entry";
const ERR_WRITE: &str = "Could not write to the OS keychain";
const ERR_READ: &str = "Could not read from the OS keychain";
const ERR_DELETE: &str = "Could not delete from the OS keychain";

#[tauri::command]
pub fn keychain_set(service: String, key: String, value: String) -> Result<(), String> {
    let entry = Entry::new(&service, &key).map_err(|_| ERR_OPEN.to_string())?;
    entry.set_password(&value).map_err(|_| ERR_WRITE.to_string())
}

#[tauri::command]
pub fn keychain_get(service: String, key: String) -> Result<Option<String>, String> {
    let entry = Entry::new(&service, &key).map_err(|_| ERR_OPEN.to_string())?;
    match entry.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(_) => Err(ERR_READ.to_string()),
    }
}

#[tauri::command]
pub fn keychain_delete(service: String, key: String) -> Result<(), String> {
    let entry = Entry::new(&service, &key).map_err(|_| ERR_OPEN.to_string())?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(_) => Err(ERR_DELETE.to_string()),
    }
}
