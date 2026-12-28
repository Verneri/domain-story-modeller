use rfd::{AsyncFileDialog, AsyncMessageDialog, MessageButtons, MessageDialogResult};
use serde::Serialize;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{State, WebviewWindow};
use tempfile::NamedTempFile;

#[derive(Default)]
pub struct Documents {
    #[cfg(debug_assertions)]
    pub smoke_dir: Option<tempfile::TempDir>,
    next: u64,
    files: Vec<File>,
}

struct File {
    id: u64,
    path: PathBuf,
    contents: String,
}

#[derive(Serialize)]
pub struct Handle {
    id: u64,
    name: String,
}

fn check_path(path: &Path) -> Result<(), String> {
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("egn"))
    {
        return Err("Choose a filename ending in .egn".into());
    }
    if path.is_symlink() {
        return Err("Select the original file instead of a symbolic link.".into());
    }
    Ok(())
}

impl Documents {
    // Keep the previous handle usable until Angular has accepted the candidate.
    fn remember(&mut self, path: PathBuf, contents: String, previous: Option<u64>) -> Handle {
        self.files.retain(|file| Some(file.id) == previous);
        self.next += 1;
        let id = self.next;
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        self.files.push(File { id, path, contents });
        Handle { id, name }
    }

    fn save(
        &mut self,
        id: Option<u64>,
        selected: Option<PathBuf>,
        contents: String,
    ) -> Result<Handle, String> {
        let path = match (id, selected) {
            (Some(id), None) => {
                let current = self
                    .files
                    .iter()
                    .find(|f| f.id == id)
                    .ok_or("File is no longer active. Use Save As.")?;
                if fs::read_to_string(&current.path).ok().as_ref() != Some(&current.contents) {
                    return Err("The file changed on disk or is unavailable. Use Save As to keep your edits.".into());
                }
                current.path.clone()
            }
            (None, Some(path)) => path,
            _ => return Err("Invalid save destination".into()),
        };
        check_path(&path)?;
        replace(&path, &contents).map_err(|e| format!("Could not save document: {e}"))?;
        Ok(self.remember(path, contents, None))
    }
}

fn replace(path: &Path, contents: &str) -> std::io::Result<()> {
    let mut temp = NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))?;
    if let Ok(metadata) = path.metadata() {
        temp.as_file().set_permissions(metadata.permissions())?;
    }
    temp.write_all(contents.as_bytes())?;
    temp.as_file().sync_all()?;
    temp.persist(path)?;
    Ok(())
}

async fn choose(_files: &Mutex<Documents>, name: Option<String>, layout: bool) -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(dir) = &_files.lock().unwrap().smoke_dir {
        return Some(dir.path().join(if layout {
            "test.layout.json"
        } else {
            "test.egn"
        }));
    }
    let dialog = if layout {
        AsyncFileDialog::new().add_filter("Story layout", &["json"])
    } else {
        AsyncFileDialog::new().add_filter("Domain story", &["egn"])
    };
    let file = match name {
        Some(name) => dialog.set_file_name(name).save_file().await,
        None => dialog.pick_file().await,
    };
    file.map(|f| f.path().to_owned())
}

fn check_wardley(path: &Path) -> Result<(), String> {
    if path.extension().and_then(|s| s.to_str()) != Some("owm") {
        return Err("Choose a filename ending in .owm".into());
    }
    Ok(())
}

#[tauri::command]
pub fn wardley_source(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri::Manager;
    let path = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("wardley-source.json");
    match fs::read_to_string(path) {
        Ok(contents) => Ok(Some(contents)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

fn check_assessment(path: &Path) -> Result<(), String> {
    if !path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .ends_with(".wardley.json")
    {
        return Err("Choose an assessment ending in .wardley.json".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn open_wardley(assessment: Option<bool>) -> Result<Option<(String, String)>, String> {
    let ratings = assessment.unwrap_or_default();
    let dialog = if ratings {
        AsyncFileDialog::new().add_filter("Wardley assessments", &["json"])
    } else {
        AsyncFileDialog::new().add_filter("Wardley Map", &["owm"])
    };
    let Some(file) = dialog.pick_file().await else {
        return Ok(None);
    };
    if ratings {
        check_assessment(file.path())?;
    } else {
        check_wardley(file.path())?;
    }
    let text = fs::read_to_string(file.path()).map_err(|e| e.to_string())?;
    Ok(Some((file.file_name(), text)))
}

#[tauri::command]
pub async fn save_wardley(contents: String, assessment: Option<bool>) -> Result<bool, String> {
    let ratings = assessment.unwrap_or_default();
    let dialog = if ratings {
        AsyncFileDialog::new()
            .add_filter("Wardley assessments", &["json"])
            .set_file_name("comparison.wardley.json")
    } else {
        AsyncFileDialog::new()
            .add_filter("Wardley Map", &["owm"])
            .set_file_name("strategy.owm")
    };
    let Some(file) = dialog.save_file().await else {
        return Ok(false);
    };
    if ratings {
        check_assessment(file.path())?;
    } else {
        check_wardley(file.path())?;
    }
    new_copy(file.path(), &contents)?;
    Ok(true)
}

#[tauri::command]
pub async fn open_esdm() -> Result<Option<(String, String)>, String> {
    let Some(file) = AsyncFileDialog::new()
        .add_filter("ESDM domain story", &["yaml"])
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    let path = file.path();
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    if !name.ends_with(".esdm.yaml") {
        return Err("Choose a domain story ending in .esdm.yaml".into());
    }
    let text = fs::read_to_string(path).map_err(|e| format!("Could not open ESDM: {e}"))?;
    Ok(Some((name, text)))
}

fn write_esdm_copy(path: &Path, contents: &str) -> Result<(), String> {
    if !path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .ends_with(".esdm.yaml")
    {
        return Err("Choose a filename ending in .esdm.yaml".into());
    }
    new_copy(path, contents)
}

fn new_copy(path: &Path, contents: &str) -> Result<(), String> {
    let mut temp = NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))
        .map_err(|e| e.to_string())?;
    temp.write_all(contents.as_bytes())
        .map_err(|e| e.to_string())?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    temp.persist_noclobber(path)
        .map_err(|e| format!("Choose a new file for the copy: {e}"))?;
    Ok(())
}

#[tauri::command]
pub async fn export_esdm(
    _files: State<'_, Mutex<Documents>>,
    name: String,
    contents: String,
) -> Result<bool, String> {
    let name = name.replace(['/', '\\', ':', '\0'], "-");
    #[cfg(debug_assertions)]
    if let Some(dir) = &_files.lock().unwrap().smoke_dir {
        return write_esdm_copy(&dir.path().join(name), &contents).map(|_| true);
    }
    let Some(file) = AsyncFileDialog::new()
        .add_filter("ESDM domain story", &["yaml"])
        .set_file_name(name)
        .save_file()
        .await
    else {
        return Ok(false);
    };
    write_esdm_copy(file.path(), &contents)?;
    Ok(true)
}

#[tauri::command]
pub async fn show_source(window: WebviewWindow, message: String) {
    AsyncMessageDialog::new()
        .set_parent(&window)
        .set_title("Original ESDM source at import")
        .set_description(message)
        .show()
        .await;
}

fn check_layout(path: &Path) -> Result<(), String> {
    if path.is_symlink()
        || !path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_ascii_lowercase()
            .ends_with(".layout.json")
    {
        return Err("Choose an original file ending in .layout.json".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn open_layout(files: State<'_, Mutex<Documents>>) -> Result<Option<String>, String> {
    let Some(path) = choose(&files, None, true).await else {
        return Ok(None);
    };
    check_layout(&path)?;
    fs::read_to_string(path)
        .map(Some)
        .map_err(|e| format!("Could not open layout: {e}"))
}

#[tauri::command]
pub async fn save_layout(
    files: State<'_, Mutex<Documents>>,
    name: String,
    contents: String,
) -> Result<bool, String> {
    let name = name.replace(['/', '\\', ':', '\0'], "-");
    let Some(path) = choose(&files, Some(name), true).await else {
        return Ok(false);
    };
    check_layout(&path)?;
    replace(&path, &contents).map_err(|e| format!("Could not save layout: {e}"))?;
    Ok(true)
}

#[tauri::command]
pub async fn open_document(
    files: State<'_, Mutex<Documents>>,
    previous: Option<u64>,
) -> Result<Option<(Handle, String)>, String> {
    let Some(file) = choose(&files, None, false).await else {
        return Ok(None);
    };
    let path = file.as_path();
    check_path(path)?;
    let contents = fs::read_to_string(path).map_err(|e| format!("Could not open document: {e}"))?;
    let handle = files
        .lock()
        .unwrap()
        .remember(path.to_owned(), contents.clone(), previous);
    Ok(Some((handle, contents)))
}

#[tauri::command]
pub async fn save_document(
    files: State<'_, Mutex<Documents>>,
    id: Option<u64>,
    contents: String,
    name: String,
) -> Result<Option<Handle>, String> {
    let selected = if id.is_none() {
        let name = name.replace(['/', '\\', ':', '\0'], "-");
        let Some(file) = choose(&files, Some(name), false).await else {
            return Ok(None);
        };
        Some(file)
    } else {
        None
    };
    files.lock().unwrap().save(id, selected, contents).map(Some)
}

#[tauri::command]
pub async fn confirm_changes(
    window: WebviewWindow,
    _files: State<'_, Mutex<Documents>>,
) -> Result<&'static str, String> {
    #[cfg(debug_assertions)]
    if _files.lock().unwrap().smoke_dir.is_some() {
        window
            .eval("window.smokeClosePrompt = true")
            .map_err(|e| e.to_string())?;
        return Ok("cancel");
    }
    let result = AsyncMessageDialog::new()
        .set_parent(&window)
        .set_title("Save changes to this story?")
        .set_description("Unsaved changes will be lost if you continue without saving.")
        .set_buttons(MessageButtons::YesNoCancelCustom(
            "Save".into(),
            "Discard".into(),
            "Cancel".into(),
        ))
        .show()
        .await;
    Ok(match result {
        MessageDialogResult::Custom(s) if s == "Save" => "save",
        MessageDialogResult::Custom(s) if s == "Discard" => "discard",
        _ => "cancel",
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn wardley_copies_are_separate_and_never_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("strategy.owm");
        check_wardley(&path).unwrap();
        assert!(check_assessment(&path).is_err());
        assert!(check_assessment(Path::new("source.json")).is_err());
        check_assessment(Path::new("strategy.wardley.json")).unwrap();
        assert!(check_wardley(Path::new("source.esdm.yaml")).is_err());
        assert!(check_path(&path).is_err());
        new_copy(&path, "title Strategy").unwrap();
        assert!(new_copy(&path, "title Changed").is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "title Strategy");
    }

    #[test]
    fn yaml_exports_require_a_new_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("story.esdm.yaml");
        write_esdm_copy(&path, "original").unwrap();
        assert!(write_esdm_copy(&path, "changed").is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "original");
        assert!(write_esdm_copy(&dir.path().join("other.egn"), "wrong").is_err());
    }

    #[test]
    fn layout_files_are_separate_from_stories_and_other_json() {
        assert!(check_layout(Path::new("story.layout.json")).is_ok());
        assert!(check_layout(Path::new("story.egn")).is_err());
        assert!(check_layout(Path::new("story.identity.json")).is_err());
        assert!(check_path(Path::new("story.layout.json")).is_err());
    }

    #[test]
    fn save_as_then_save_checks_for_external_edits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Ääni.egn");
        let mut files = Documents::default();
        let first = files
            .save(None, Some(path.clone()), "first".into())
            .unwrap();
        let second = files.save(Some(first.id), None, "toinen".into()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "toinen");
        assert!(files.save(Some(first.id), None, "stale".into()).is_err());
        fs::write(&path, "external").unwrap();
        assert!(files.save(Some(second.id), None, "oops".into()).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "external");
    }

    #[test]
    fn failed_save_as_and_rejected_open_preserve_current_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("original.egn");
        let mut files = Documents::default();
        let current = files
            .save(None, Some(path.clone()), "first".into())
            .unwrap();
        files.remember(
            dir.path().join("invalid.egn"),
            "bad".into(),
            Some(current.id),
        );
        for name in ["missing/new.egn", "wrong.txt"] {
            assert!(files
                .save(None, Some(dir.path().join(name)), "other".into())
                .is_err());
        }
        files.save(Some(current.id), None, "saved".into()).unwrap();
        assert_eq!(fs::read_to_string(path).unwrap(), "saved");
    }
}
