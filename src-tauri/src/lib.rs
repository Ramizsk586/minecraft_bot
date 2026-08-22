use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{
    menu::{MenuBuilder, MenuEvent},
    Emitter, LogicalPosition, Manager, WebviewWindow,
};
use tauri_plugin_clipboard_manager::ClipboardExt;

// ── Managed state ──────────────────────────────────────────────────────
struct ServerProcess(Mutex<Option<Child>>);
struct WindowZoom(Mutex<f64>);

const CONTEXT_MENU_INSPECT_ID: &str = "context_inspect";
const CONTEXT_MENU_MINIMIZE_ID: &str = "context_minimize";
const CONTEXT_MENU_MAXIMIZE_ID: &str = "context_maximize";
const CONTEXT_MENU_CLOSE_ID: &str = "context_close";

// ── Server process lifecycle ───────────────────────────────────────────

fn stop_server_process(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<ServerProcess>() {
        if let Ok(mut guard) = state.0.lock() {
            if let Some(child) = guard.take() {
                #[cfg(target_os = "windows")]
                {
                    let _ = Command::new("taskkill")
                        .args(["/pid", &child.id().to_string(), "/f", "/t"])
                        .spawn();
                }
                #[cfg(not(target_os = "windows"))]
                {
                    let _ = child.kill();
                }
            }
        }
    }
}

fn start_bot_server(app: &tauri::AppHandle) -> Result<Child, String> {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|parent| parent.to_path_buf()));

    // Locate the project root: look for package.json relative to exe or bundled resources
    let project_root = find_project_root(app, exe_dir.as_deref());

    let bot_script = project_root.join("src").join("bot.js");
    if !bot_script.exists() {
        return Err(format!(
            "Bot script not found at: {}",
            bot_script.display()
        ));
    }

    // Find node executable
    let node_path = find_node_executable(app, exe_dir.as_deref())?;

    let workdir = project_root.clone();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let node_path = normalized_windows_path_buf(&node_path);

        // Set up log files
        let log_dir = app
            .path()
            .app_log_dir()
            .or_else(|_| app.path().app_data_dir())
            .unwrap_or_else(|_| workdir.clone());
        let _ = std::fs::create_dir_all(&log_dir);
        let stdout_log = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(log_dir.join("minecraft-bot.stdout.log"))
            .map_err(|e| format!("Failed to open stdout log: {e}"))?;
        let stderr_log = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(log_dir.join("minecraft-bot.stderr.log"))
            .map_err(|e| format!("Failed to open stderr log: {e}"))?;

        Command::new(node_path)
            .arg(&bot_script)
            .current_dir(&workdir)
            .stdin(Stdio::null())
            .stdout(Stdio::from(stdout_log))
            .stderr(Stdio::from(stderr_log))
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to start bot server: {e}"))
    }

    #[cfg(not(target_os = "windows"))]
    Command::new(node_path)
        .arg(&bot_script)
        .current_dir(&workdir)
        .stdin(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to start bot server: {e}"))
}

fn find_project_root(app: &tauri::AppHandle, exe_dir: Option<&Path>) -> PathBuf {
    // Check candidates in priority order
    let mut candidates: Vec<PathBuf> = vec![];

    if let Some(dir) = exe_dir {
        candidates.push(dir.to_path_buf());
        candidates.push(dir.join("_up_"));
        candidates.push(dir.join("resources"));
        candidates.push(dir.join("_up_").join("resources"));
    }

    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.clone());
        candidates.push(resource_dir.join("_up_"));
    }

    // Also try CARGO_MANIFEST_DIR parent for dev mode
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let manifest_parent = manifest_dir.parent().unwrap_or(&manifest_dir).to_path_buf();
    candidates.push(manifest_parent.clone());

    for candidate in &candidates {
        if candidate.join("package.json").exists() {
            return candidate.clone();
        }
    }

    // Fallback to manifest parent
    manifest_parent
}

fn find_node_executable(app: &tauri::AppHandle, exe_dir: Option<&Path>) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = vec![];

    if let Some(dir) = exe_dir {
        candidates.push(dir.join("resources").join("runtime").join("node.exe"));
        candidates.push(dir.join("runtime").join("node.exe"));
        candidates.push(dir.join("node.exe"));
        candidates.push(dir.join("_up_").join("resources").join("runtime").join("node.exe"));
    }

    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("runtime").join("node.exe"));
        candidates.push(resource_dir.join("node.exe"));
        candidates.push(resource_dir.join("_up_").join("resources").join("runtime").join("node.exe"));
    }

    // Fallback: use system node from PATH
    candidates.push(PathBuf::from("node"));

    for candidate in &candidates {
        let path_str = candidate.to_string_lossy();
        // For the "node" fallback, just return it (it's in PATH)
        if path_str == "node" {
            return Ok(candidate.clone());
        }
        if candidate.exists() {
            return Ok(candidate.clone());
        }
    }

    Err("Node.js executable was not found in the bundled app resources.".to_string())
}

#[cfg(target_os = "windows")]
fn displayable_windows_path(raw: &str) -> String {
    if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{}", stripped)
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        raw.to_string()
    }
}

#[cfg(target_os = "windows")]
fn normalized_windows_path_buf(path: &Path) -> PathBuf {
    PathBuf::from(displayable_windows_path(&path.display().to_string()))
}

// ── Zoom helpers ───────────────────────────────────────────────────────

fn clamp_zoom(factor: f64) -> f64 {
    factor.clamp(0.3, 3.0)
}

fn current_zoom(app: &tauri::AppHandle) -> f64 {
    app.try_state::<WindowZoom>()
        .map(|z| *z.0.lock().unwrap())
        .unwrap_or(1.0)
}

fn set_window_zoom(window: &tauri::WebviewWindow, factor: f64) {
    let clamped = clamp_zoom(factor);
    if let Some(state) = window.app_handle().try_state::<WindowZoom>() {
        *state.0.lock().unwrap() = clamped;
    }
    let _ = window.set_zoom(clamped);
}

// ── Tauri Commands ─────────────────────────────────────────────────────

#[tauri::command]
fn minimize_window(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.minimize();
    }
}

#[tauri::command]
fn maximize_window(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_maximized().unwrap_or(false) {
            let _ = w.unmaximize();
        } else {
            let _ = w.maximize();
        }
    }
}

#[tauri::command]
fn close_window(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.close();
    }
}

#[tauri::command]
fn is_window_maximized(app: tauri::AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_maximized().ok())
        .unwrap_or(false)
}

#[tauri::command]
fn zoom_in(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let current = current_zoom(&app);
        set_window_zoom(&w, current + 0.1);
    }
}

#[tauri::command]
fn zoom_out(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let current = current_zoom(&app);
        set_window_zoom(&w, current - 0.1);
    }
}

#[tauri::command]
fn zoom_reset(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        set_window_zoom(&w, 1.0);
    }
}

#[tauri::command]
fn reload(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.reload();
    }
}

#[tauri::command]
fn get_stored_state(app: tauri::AppHandle) -> serde_json::Value {
    let state_path = app_state_path(&app);
    if state_path.exists() {
        std::fs::read_to_string(&state_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or(serde_json::json!({}))
    } else {
        serde_json::json!({})
    }
}

#[tauri::command]
fn set_stored_state(app: tauri::AppHandle, state: serde_json::Value) -> bool {
    let state_path = app_state_path(&app);
    if let Some(parent) = state_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&state_path, serde_json::to_string_pretty(&state).unwrap_or_default()).is_ok()
}

#[tauri::command]
async fn open_folder_dialog(app: tauri::AppHandle) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |path| {
        let _ = tx.send(path.map(|p| p.to_string()));
    });
    rx.await.ok().flatten()
}

#[tauri::command]
async fn show_alert(app: tauri::AppHandle, message: String) {
    use tauri_plugin_dialog::DialogExt;
    let _ = app.dialog().message(&message).blocking_show();
}

#[tauri::command]
fn open_knowledge_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("knowledge") {
        let _ = existing.set_focus();
        return Ok(());
    }
    let _ = tauri::WebviewWindowBuilder::new(
        &app,
        "knowledge",
        tauri::WebviewUrl::App("knowledge.html".into())
    )
    .title("Knowledge Base")
    .inner_size(800.0, 600.0)
    .center()
    .build();
    Ok(())
}

#[tauri::command]
fn show_context_menu(app: tauri::AppHandle, x: f64, y: f64) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let menu = build_context_menu(&window).map_err(|err| err.to_string())?;
    // clientX/clientY from JS are logical (CSS) pixels; LogicalPosition lets
    // Tauri convert to physical pixels using the window's DPI scale factor.
    window
        .popup_menu_at(&menu, LogicalPosition::new(x, y))
        .map_err(|err| err.to_string())
}

// ── State file path ────────────────────────────────────────────────────

fn app_state_path(app: &tauri::AppHandle) -> PathBuf {
    let dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."));
    dir.join("minecraft-bot-state.json")
}

// ── Context menu ───────────────────────────────────────────────────────

fn context_menu_script() -> &'static str {
    r#"
(() => {
  if (window.__mcBotNativeContextMenuBound) return;
  window.__mcBotNativeContextMenuBound = true;
  window.addEventListener('contextmenu', (event) => {
    // Don't intercept if the target is an input/textarea
    const tag = event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    event.preventDefault();
    const invoke = window.__TAURI__?.core?.invoke;
    if (typeof invoke === 'function') {
      invoke('show_context_menu', {
        x: Math.round(event.clientX || 0),
        y: Math.round(event.clientY || 0)
      }).catch(() => {});
    }
  }, true);
})();
"#
}

fn install_context_menu_bridge(window: &WebviewWindow) {
    let _ = window.eval(context_menu_script());
}

fn build_context_menu(window: &WebviewWindow) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let is_maximized = window.is_maximized().unwrap_or(false);
    let maximize_label = if is_maximized { "Restore" } else { "Maximize" };

    MenuBuilder::new(window)
        .copy_with_text("Copy")
        .paste_with_text("Paste")
        .separator()
        .text(CONTEXT_MENU_MINIMIZE_ID, "Minimize")
        .text(CONTEXT_MENU_MAXIMIZE_ID, maximize_label)
        .text(CONTEXT_MENU_CLOSE_ID, "Close")
        .separator()
        .text(CONTEXT_MENU_INSPECT_ID, "Inspect")
        .build()
}

fn paste_script(text: &str) -> String {
    // serde_json string escaping produces a valid JS string literal
    let literal = serde_json::to_string(text).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        r#"(() => {{
  const text = {literal};
  const el = document.activeElement;
  if (!el) return;
  if (el.isContentEditable) {{
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {{
      sel.deleteFromDocument();
      sel.getRangeAt(0).insertNode(document.createTextNode(text));
      sel.collapseToEnd();
    }} else {{
      el.textContent += text;
    }}
    el.dispatchEvent(new InputEvent('input', {{ bubbles: true }}));
    return;
  }}
  const tag = el.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
  const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
  const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : start;
  el.value = el.value.slice(0, start) + text + el.value.slice(end);
  const caret = start + text.length;
  try {{ el.setSelectionRange(caret, caret); }} catch (e) {{}}
  el.dispatchEvent(new Event('input', {{ bubbles: true }}));
}})();"#
    )
}

fn handle_context_menu_event(window: &WebviewWindow, event: &MenuEvent) {
    let event_id = event.id().0.as_str();
    match event_id {
        "copy" => {
            let _ = window.eval("try { document.execCommand('copy'); } catch (e) {}");
        }
        "cut" => {
            let _ = window.eval("try { document.execCommand('cut'); } catch (e) {}");
        }
        "paste" => {
            let text = window.app_handle().clipboard().read_text().unwrap_or_default();
            if !text.is_empty() {
                let _ = window.eval(&paste_script(&text));
            }
        }
        CONTEXT_MENU_INSPECT_ID => {
            #[cfg(debug_assertions)]
            window.open_devtools();
        }
        CONTEXT_MENU_MINIMIZE_ID => {
            let _ = window.minimize();
        }
        CONTEXT_MENU_MAXIMIZE_ID => {
            if window.is_maximized().unwrap_or(false) {
                let _ = window.unmaximize();
            } else {
                let _ = window.maximize();
            }
        }
        CONTEXT_MENU_CLOSE_ID => {
            let _ = window.close();
        }
        _ => {}
    }
}

// ── Entry point ────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            app.manage(WindowZoom(Mutex::new(1.0)));

            if let Some(window) = app.get_webview_window("main") {
                install_context_menu_bridge(&window);
                window.on_menu_event(|window, event| {
                    if let Some(webview_window) =
                        window.app_handle().get_webview_window(window.label())
                    {
                        handle_context_menu_event(&webview_window, &event);
                    }
                });
            }

            // In production, spawn the Node.js bot server
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if cfg!(not(debug_assertions)) {
                    match start_bot_server(&handle) {
                        Ok(child) => {
                            handle.manage(ServerProcess(Mutex::new(Some(child))));
                        }
                        Err(err) => {
                            eprintln!("Failed to start bot server: {err}");
                        }
                    }
                }
            });

            Ok(())
        })
        .on_page_load(|window, payload| {
            // Re-inject the context-menu bridge after every navigation/reload,
            // since eval'd listeners don't survive a new document.
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                let _ = window.eval(context_menu_script());
            }
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            match event {
                tauri::WindowEvent::CloseRequested { .. } => {
                    stop_server_process(app);
                }
                tauri::WindowEvent::Resized(_) => {
                    if let Some(w) = app.get_webview_window("main") {
                        let maximized = w.is_maximized().unwrap_or(false);
                        let _ = w.emit("window:maximized", maximized);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            minimize_window,
            maximize_window,
            close_window,
            is_window_maximized,
            zoom_in,
            zoom_out,
            zoom_reset,
            reload,
            get_stored_state,
            set_stored_state,
            open_folder_dialog,
            show_alert,
            show_context_menu,
            open_knowledge_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
