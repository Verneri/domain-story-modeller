use tauri::{App, Manager, WebviewWindowBuilder, Wry};

pub fn run(builder: WebviewWindowBuilder<'_, Wry, App>) -> tauri::Result<()> {
    let fixtures = std::env::var_os("DSM_PROJECTION_TEST_DIR");
    let yaml = std::env::var_os("DSM_ESDM_TEST_FILE");
    let rpc = std::env::var_os("DSM_RPC_SMOKE").is_some();
    let timeout = if rpc || fixtures.is_some() || yaml.is_some() {
        90
    } else {
        60
    };
    let script = if rpc {
        include_str!("../../nvim/editor-smoke.js").to_owned()
    } else if let Some(path) = yaml {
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

pub fn rpc_test(app: tauri::AppHandle) {
    let directory = tempfile::tempdir().expect("private session directory");
    let session = directory
        .path()
        .join("Library/Application Support/io.github.verneri.domain-story-modeller");
    crate::rpc::start(&app, &session).expect("start test listener");
    std::thread::spawn(move || {
        let status = if std::env::var_os("DSM_MCP_SMOKE").is_some() {
            std::process::Command::new("node")
                .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/../mcp-smoke.mjs"))
                .arg(
                    std::env::var_os("DSM_MCP_BINARY")
                        .unwrap_or_else(|| std::env::current_exe().unwrap().into_os_string()),
                )
                .arg(directory.path())
                .status()
        } else {
            if std::env::var_os("DSM_RECOVERY_SMOKE").is_some() {
                let signal = directory.path().join("restart");
                let handle = app.clone();
                let path = session.clone();
                std::thread::spawn(move || {
                    for _ in 0..600 {
                        if signal.is_file() {
                            crate::rpc::stop(&handle);
                            std::thread::sleep(std::time::Duration::from_secs(3));
                            crate::rpc::start(&handle, &path).expect("restart test listener");
                            break;
                        }
                        std::thread::sleep(std::time::Duration::from_millis(100));
                    }
                });
            }
            std::process::Command::new("nvim")
                .args(["--headless", "-u", "NONE", "-i", "NONE", "-n", "-l"])
                .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/../nvim/smoke.lua"))
                .arg(&session)
                .status()
        };
        crate::rpc::stop(&app);
        let clean = session.read_dir().unwrap().next().is_none();
        app.exit(i32::from(!clean || !status.is_ok_and(|s| s.success())));
    });
}
