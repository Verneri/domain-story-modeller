// One authenticated JSON-RPC request per loopback connection, newline framed.
use serde_json::{json, Value};
use std::{
    io::{self, BufRead, BufReader, Write},
    net::{TcpListener, TcpStream},
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tempfile::{NamedTempFile, TempPath};

const LIMIT: u64 = 2 * 1024 * 1024;
static NEXT: AtomicU64 = AtomicU64::new(1);
type Pending = Mutex<Option<(u64, mpsc::Sender<Value>)>>;

struct Session {
    running: Arc<AtomicBool>,
    pending: Arc<Pending>,
    _file: TempPath,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.running.store(false, Ordering::Release);
        self.pending.lock().unwrap().take();
    }
}

#[derive(Default)]
pub struct Control(Mutex<Option<Session>>);

#[tauri::command]
pub fn rpc_reply(control: State<'_, Control>, ticket: u64, reply: Value) {
    let guard = control.0.lock().unwrap();
    if let Some(session) = guard.as_ref() {
        let mut pending = session.pending.lock().unwrap();
        if pending.as_ref().is_some_and(|(id, _)| *id == ticket) {
            if let Some((_, tx)) = pending.take() {
                let _ = tx.send(reply);
            }
        }
    }
}

fn error(code: i32, message: &str) -> Value {
    json!({"error":{"code":code,"message":message}})
}

fn process(line: &[u8], token: &str, dispatch: impl FnOnce(&str, Value) -> Value) -> Value {
    let Ok(mut request) = serde_json::from_slice::<Value>(line) else {
        return json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}});
    };
    if !request.is_object() {
        return json!({"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid request"}});
    }
    let id = request["id"].take();
    let mut params = request["params"].take();
    let mut response = if request["jsonrpc"] != "2.0"
        || !request["method"].is_string()
        || !(id.is_string() || id.is_number())
    {
        error(-32600, "Expected JSON-RPC 2.0 request with an ID")
    } else if !params.is_object()
        || params
            .as_object_mut()
            .unwrap()
            .remove("token")
            .as_ref()
            .and_then(Value::as_str)
            != Some(token)
    {
        error(-32001, "Unauthorized")
    } else {
        dispatch(request["method"].as_str().unwrap(), params)
    };
    if !response.is_object() {
        response = error(-32603, "Invalid editor response");
    }
    response["jsonrpc"] = json!("2.0");
    response["id"] = if id.is_string() || id.is_number() {
        id
    } else {
        Value::Null
    };
    response
}

fn serve(
    mut stream: TcpStream,
    token: &str,
    app: &AppHandle,
    running: &AtomicBool,
    pending: &Pending,
) -> io::Result<()> {
    stream.set_write_timeout(Some(Duration::from_secs(3)))?;
    let mut line = Vec::new();
    let mut reader = BufReader::new(&stream);
    let deadline = Instant::now() + Duration::from_secs(3);
    while running.load(Ordering::Acquire) {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Ok(());
        }
        stream.set_read_timeout(Some(remaining))?;
        let chunk = reader.fill_buf()?;
        if chunk.is_empty() {
            return Ok(());
        }
        let end = chunk.iter().position(|b| *b == b'\n');
        let n = end.unwrap_or(chunk.len());
        if line.len() as u64 + n as u64 > LIMIT {
            return Ok(());
        }
        line.extend_from_slice(&chunk[..n]);
        reader.consume(n);
        if end.is_some() {
            break;
        }
    }
    let response = process(&line, token, |method, params| {
        let ticket = NEXT.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        {
            let mut slot = pending.lock().unwrap();
            if !running.load(Ordering::Acquire) {
                return error(-32002, "Session stopped");
            }
            *slot = Some((ticket, tx));
        }
        let sent = app.emit_to(
            "main",
            "editor-rpc",
            json!({"ticket":ticket,"method":method,"params":params}),
        );
        let result = if sent.is_ok() {
            rx.recv_timeout(Duration::from_secs(30)).ok()
        } else {
            None
        };
        pending.lock().unwrap().take();
        result.unwrap_or_else(|| error(-32002, "Editor did not reply"))
    });
    writeln!(stream, "{response}")
}

pub fn start(app: &AppHandle, directory: &Path) -> io::Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| io::Error::other("Session token generation failed"))?;
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    std::fs::create_dir_all(directory)?;
    let mut file = NamedTempFile::new_in(directory)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        file.as_file()
            .set_permissions(std::fs::Permissions::from_mode(0o600))?;
    }
    writeln!(file, "{}", json!({"port":port,"token":token}))?;
    let path = directory.join(format!("rpc-{}.json", std::process::id()));
    let file = file.into_temp_path();
    file.persist(&path).map_err(|e| e.error)?;
    let running = Arc::new(AtomicBool::new(true));
    let pending = Arc::new(Mutex::new(None));
    let session = Session {
        running: running.clone(),
        pending: pending.clone(),
        _file: TempPath::try_from_path(path)?,
    };
    let handle = app.clone();
    std::thread::Builder::new()
        .name("editor-rpc".into())
        .spawn(move || {
            while running.load(Ordering::Acquire) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let _ = serve(stream, &token, &handle, &running, &pending);
                    }
                    Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(40))
                    }
                    Err(_) => break,
                }
            }
        })?;
    *app.state::<Control>().0.lock().unwrap() = Some(session);
    Ok(())
}

pub fn stop(app: &AppHandle) {
    app.state::<Control>().0.lock().unwrap().take();
}

pub fn toggle(app: &AppHandle) {
    let item = app.state::<tauri::menu::MenuItem<tauri::Wry>>();
    if app.state::<Control>().0.lock().unwrap().is_some() {
        stop(app);
        let _ = item.set_text("Start Local JSON-RPC");
    } else {
        match app
            .path()
            .app_data_dir()
            .map_err(io::Error::other)
            .and_then(|path| start(app, &path))
        {
            Ok(()) => {
                let _ = item.set_text("Stop Local JSON-RPC");
            }
            Err(e) => {
                rfd::MessageDialog::new()
                    .set_title("Cannot start JSON-RPC")
                    .set_description(e.to_string())
                    .show();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_authenticated_requests_reach_the_editor() {
        for raw in [
            "bad",
            "[]",
            "null",
            r#"{"id":2,"jsonrpc":"2.0","method":"editor.status","params":{"token":"bad"}}"#,
        ] {
            let reply = process(raw.as_bytes(), "ok", |_, _| panic!());
            assert!(reply["error"].is_object());
        }
        let reply = process(
            br#"{"id":"a","jsonrpc":"2.0","method":"editor.status","params":{"token":"ok"}}"#,
            "ok",
            |method, params| {
                assert_eq!(method, "editor.status");
                assert_eq!(params, json!({}));
                json!({"result":true})
            },
        );
        assert_eq!(reply, json!({"jsonrpc":"2.0","id":"a","result":true}));
    }
}
