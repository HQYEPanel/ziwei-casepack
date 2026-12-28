//! Tauri 2 shell: loads the local-only web UI (`apps/web/dist`) in a native
//! window. All decryption and parsing runs inside the WebView; no network is used.

use tauri::{LogicalSize, Manager, WebviewWindow};

const DEFAULT_WIDTH: f64 = 1100.0;
const DEFAULT_HEIGHT: f64 = 720.0;
const MIN_WIDTH: f64 = 860.0;
const MIN_HEIGHT: f64 = 560.0;
/// Leave room for the taskbar / window decorations on small or scaled displays.
const EDGE_MARGIN: f64 = 80.0;

/// Shrink the initial window to fit the monitor's logical work area and centre it,
/// so opening the app on 1366×768 laptops or 150% scaled screens never pushes the
/// bottom of the UI off-screen.
fn fit_window_to_monitor(window: &WebviewWindow) {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        let _ = window.center();
        return;
    };

    let scale = monitor.scale_factor();
    if scale <= 0.0 {
        let _ = window.center();
        return;
    }
    let avail_w = monitor.size().width as f64 / scale;
    let avail_h = monitor.size().height as f64 / scale;

    let max_w = (avail_w - EDGE_MARGIN).max(MIN_WIDTH);
    let max_h = (avail_h - EDGE_MARGIN).max(MIN_HEIGHT);
    let width = DEFAULT_WIDTH.min(max_w).min(avail_w);
    let height = DEFAULT_HEIGHT.min(max_h).min(avail_h);

    let _ = window.set_size(LogicalSize::new(width, height));
    let _ = window.center();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                fit_window_to_monitor(&window);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running ziwei-casepack desktop");
}
