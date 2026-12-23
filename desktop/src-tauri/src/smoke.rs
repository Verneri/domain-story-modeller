use tauri::{App, Manager, WebviewWindowBuilder, Wry};

pub fn run(builder: WebviewWindowBuilder<'_, Wry, App>) -> tauri::Result<()> {
    let fixtures = std::env::var_os("DSM_PROJECTION_TEST_DIR");
    let yaml = std::env::var_os("DSM_ESDM_TEST_FILE");
    let timeout = if fixtures.is_some() || yaml.is_some() {
        90
    } else {
        30
    };
    let script = if let Some(path) = yaml {
        let bytes = std::fs::read(path).expect("read ESDM smoke fixture");
        format!(
            "({})({bytes:?})",
            include_str!("../../layout/esdm-smoke.js")
        )
    } else if let Some(dir) = fixtures {
        let dir = std::path::PathBuf::from(dir);
        let cases = ["shared.egn", "occurrences.egn"]
            .map(|name| std::fs::read(dir.join(name)).expect("read projection fixture"));
        format!(
            "({})({cases:?})",
            include_str!("../../layout/editor-smoke.js")
        )
    } else {
        format!(
            "({})({})",
            include_str!("../../smoke.js"),
            include_str!(
                "../../../src/app/tools/import/services/test-files/egn_export_version_4_0_0.json"
            )
        )
    };
    let window = builder
        .incognito(true)
        .visible(false)
        .initialization_script(script)
        .on_document_title_changed(|window, title| {
            if title == "SMOKE_REQUEST_CLOSE" {
                window.close().expect("request native close");
            }
            if let Some(result) = title.strip_prefix("SMOKE: ") {
                println!("Desktop smoke test: {result}");
                window.app_handle().exit(i32::from(result != "passed"));
            }
        })
        .build()?;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(timeout));
        eprintln!("Desktop smoke test timed out");
        window.app_handle().exit(1);
    });
    Ok(())
}
