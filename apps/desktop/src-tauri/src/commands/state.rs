use crate::storage::state::{self, PersistedState};

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn load_persisted_state() -> Result<PersistedState, String> {
    let path = crate::storage::paths::apiark_data_dir()?.join("state.json");
    Ok(state::load_persisted_state(&path))
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn save_persisted_state(state: PersistedState) -> Result<(), String> {
    let path = crate::storage::paths::apiark_data_dir()?.join("state.json");
    state::save_persisted_state(&path, &state)
}
