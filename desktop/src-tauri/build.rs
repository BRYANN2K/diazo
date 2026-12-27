// Shared by both shells: ../src-tauri-chromium builds these same sources on
// Tauri 3's CEF runtime. tauri-runtime-cef declares `links`, so its presence
// shows up here as DEP_TAURI_RUNTIME_CEF_RUNTIME; the sources branch on the
// `chromium` cfg set from it, and read the capabilities kept in this crate.
fn main() {
    println!("cargo::rustc-check-cfg=cfg(chromium)");
    let chromium = std::env::var_os("DEP_TAURI_RUNTIME_CEF_RUNTIME").is_some();
    if chromium {
        println!("cargo::rustc-cfg=chromium");
    }
    let attributes =
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "acp_status",
            "acp_connect",
            "acp_login",
            "acp_run",
            "acp_stop",
            "claude_status",
            "claude_connect",
            "claude_login",
            "claude_install",
            "claude_choose_cli",
            "claude_reset_cli",
            "claude_run",
            "claude_stop",
            "claude_add_extension",
            "codex_add_mcp",
            "drift_fetch",
            "fonts_choose_local",
            "fonts_read_local",
            "repo_choose",
            "repo_forget",
            "repo_grants",
            "repo_list",
            "repo_read",
            "repo_search",
            "repo_apply_patch",
            "orca_status",
            "orca_resolve_repo",
            "orca_launch_task",
            "orca_poll",
            "orca_ports",
            "orca_activate",
            "orca_untrack",
            "live_snapshot",
            "live_snapshot_done",
            "motion_render",
            "motion_render_frame",
            "motion_render_done",
            "motion_read_render",
            "blender_status",
            "blender_start",
            "blender_call",
            "blender_approvals",
            "blender_approve",
            "blender_revoke",
            "speech_models",
            "speech_engine_status",
            "speech_choose_files",
            "speech_install",
            "speech_uninstall",
            "speech_run",
            "speech_stage_input",
            "speech_read_output",
            "server_status",
            "server_choose",
            "view_menu_state",
            "app_menu_set",
            "app_menu_state",
            "update_card_ready",
            "update_restart",
            "page_hold",
            "page_leave",
            "local_server_status",
        ]));
    let attributes = if chromium {
        // tauri-build watches only its default capabilities path, so a
        // capability removed here would otherwise survive an incremental build
        println!("cargo:rerun-if-changed=../src-tauri/capabilities");
        attributes.capabilities_path_pattern("../src-tauri/capabilities/**/*")
    } else {
        attributes
    };
    tauri_build::try_build(attributes).expect("failed to build desktop permissions");
}
