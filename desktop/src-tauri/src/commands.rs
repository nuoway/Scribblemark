use atomicwrites::{AllowOverwrite, AtomicFile, DisallowOverwrite};
use serde::Serialize;
use std::{
    fs,
    fs::{File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    process::Command as ProcessCommand,
    sync::Mutex,
    time::UNIX_EPOCH,
};
use tauri::{
    http::{header, Request, Response, StatusCode},
    ipc::Request as IpcRequest,
    AppHandle, State, WebviewWindow,
};
use walkdir::{DirEntry, WalkDir};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

use crate::watcher::WorkspaceWatcher;

const MARKDOWN_EXTENSIONS: [&str; 3] = ["md", "markdown", "txt"];
const IMAGE_EXTENSIONS: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];
const MAX_IMAGE_BYTES: u64 = 10 * 1024 * 1024;
const SKIPPED_DIRECTORIES: [&str; 5] = [".git", ".scribblemark", "node_modules", "target", "dist"];

#[derive(Default)]
pub struct WorkspaceState {
    root: Mutex<Option<PathBuf>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownFile {
    path: String,
    name: String,
    relative_path: String,
    modified: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSnapshot {
    root_path: String,
    root_name: String,
    files: Vec<MarkdownFile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMutation {
    snapshot: WorkspaceSnapshot,
    active_path: String,
    content: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveWorkspaceResult {
    status: String,
    disk_content: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDirectory {
    path: String,
    relative_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileProperties {
    path: String,
    name: String,
    relative_path: String,
    size: u64,
    created_at: Option<u64>,
    modified_at: Option<u64>,
    readonly: bool,
    encoding: String,
    line_count: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageInsertion {
    source: String,
    workspace_path: String,
    name: String,
}

fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            MARKDOWN_EXTENSIONS
                .iter()
                .any(|candidate| candidate.eq_ignore_ascii_case(extension))
        })
        .unwrap_or(false)
}

fn should_skip(entry: &DirEntry) -> bool {
    if entry.depth() == 0 {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    if entry.file_type().is_dir() {
        name.starts_with('.')
            || SKIPPED_DIRECTORIES
                .iter()
                .any(|candidate| candidate.eq_ignore_ascii_case(&name))
    } else {
        name.starts_with('.')
    }
}

fn display_path(path: &Path) -> String {
    let display = path.to_string_lossy();
    #[cfg(target_os = "windows")]
    {
        if let Some(rest) = display.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{rest}");
        }
        if let Some(rest) = display.strip_prefix(r"\\?\") {
            return rest.to_string();
        }
    }
    display.into_owned()
}

fn relative_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .components()
        .map(|component| component.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

fn file_entry(root: &Path, path: &Path) -> MarkdownFile {
    let modified = fs::metadata(path)
        .ok()
        .and_then(|metadata| metadata.modified().ok())
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64);

    MarkdownFile {
        path: display_path(path),
        name: path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        relative_path: relative_path(root, path),
        modified,
    }
}

fn snapshot_for_root(root: &Path) -> Result<WorkspaceSnapshot, String> {
    let mut files = WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| !should_skip(entry))
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file() && is_markdown(entry.path()))
        .map(|entry| file_entry(root, entry.path()))
        .collect::<Vec<_>>();

    files.sort_by_key(|file| file.relative_path.to_lowercase());

    Ok(WorkspaceSnapshot {
        root_path: display_path(root),
        root_name: root
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| display_path(root)),
        files,
    })
}

fn set_root(state: &WorkspaceState, root: PathBuf) -> Result<(), String> {
    let mut current = state
        .root
        .lock()
        .map_err(|_| "The workspace lock is unavailable.".to_string())?;
    *current = Some(root);
    Ok(())
}

fn current_root(state: &WorkspaceState) -> Result<PathBuf, String> {
    state
        .root
        .lock()
        .map_err(|_| "The workspace lock is unavailable.".to_string())?
        .clone()
        .ok_or_else(|| "Open a workspace before accessing files.".to_string())
}

fn ensure_inside_workspace(root: &Path, path: &Path) -> Result<(), String> {
    if path.starts_with(root) {
        Ok(())
    } else {
        Err("The path is outside the active workspace.".to_string())
    }
}

fn validate_markdown_file(path: &Path) -> Result<(), String> {
    if path.is_file() && is_markdown(path) {
        Ok(())
    } else {
        Err("Only Markdown files can be opened.".to_string())
    }
}

fn canonical_existing_path(path: &Path) -> Result<PathBuf, String> {
    path.canonicalize()
        .map_err(|error| format!("Could not resolve the file path: {error}"))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AssetError {
    NoWorkspace,
    InvalidPath,
    Forbidden,
    NotFound,
    Unsupported,
    TooLarge,
    MethodNotAllowed,
    Storage,
}

fn image_mime_for_path(path: &Path) -> Option<&'static str> {
    let extension = path.extension()?.to_str()?;
    if extension.eq_ignore_ascii_case("png") {
        Some("image/png")
    } else if extension.eq_ignore_ascii_case("jpg") || extension.eq_ignore_ascii_case("jpeg") {
        Some("image/jpeg")
    } else if extension.eq_ignore_ascii_case("gif") {
        Some("image/gif")
    } else if extension.eq_ignore_ascii_case("webp") {
        Some("image/webp")
    } else {
        None
    }
}

fn detected_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        Some("image/png")
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

fn read_limited_bytes(path: &Path, limit: u64) -> Result<Vec<u8>, AssetError> {
    let metadata = fs::metadata(path).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            AssetError::NotFound
        } else {
            AssetError::Storage
        }
    })?;
    if !metadata.is_file() {
        return Err(AssetError::NotFound);
    }
    if metadata.len() > limit {
        return Err(AssetError::TooLarge);
    }

    let file = File::open(path).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            AssetError::NotFound
        } else {
            AssetError::Storage
        }
    })?;
    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| AssetError::Storage)?;
    if bytes.len() as u64 > limit {
        return Err(AssetError::TooLarge);
    }
    Ok(bytes)
}

fn read_validated_image(path: &Path) -> Result<(Vec<u8>, &'static str), AssetError> {
    let expected_mime = image_mime_for_path(path).ok_or(AssetError::Unsupported)?;
    let bytes = read_limited_bytes(path, MAX_IMAGE_BYTES)?;
    if detected_image_mime(&bytes) != Some(expected_mime) {
        return Err(AssetError::Unsupported);
    }
    Ok((bytes, expected_mime))
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_utf8(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return None;
            }
            let high = hex_value(bytes[index + 1])?;
            let low = hex_value(bytes[index + 2])?;
            decoded.push((high << 4) | low);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).ok()
}

fn restricted_image_relative_path(decoded: &str) -> Option<String> {
    let segments = decoded.split('/').collect::<Vec<_>>();
    if segments.len() < 3 || segments[0] != "assets" || segments[1] != "images" {
        return None;
    }
    if segments.iter().skip(2).any(|segment| {
        segment.is_empty()
            || *segment == "."
            || *segment == ".."
            || segment.contains('\\')
            || segment.chars().any(char::is_control)
    }) {
        return None;
    }
    Some(segments.join("/"))
}

fn resolve_restricted_image(
    root: &Path,
    relative: &str,
) -> Result<(PathBuf, &'static str), AssetError> {
    let image_directory = root
        .join("assets")
        .join("images")
        .canonicalize()
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                AssetError::NotFound
            } else {
                AssetError::Forbidden
            }
        })?;
    if !image_directory.is_dir() || !image_directory.starts_with(root) {
        return Err(AssetError::Forbidden);
    }

    let file_name = relative
        .strip_prefix("assets/images/")
        .ok_or(AssetError::InvalidPath)?;
    let canonical = image_directory
        .join(file_name)
        .canonicalize()
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                AssetError::NotFound
            } else {
                AssetError::Forbidden
            }
        })?;
    if !canonical.starts_with(&image_directory) {
        return Err(AssetError::Forbidden);
    }
    let mime = image_mime_for_path(&canonical).ok_or(AssetError::Unsupported)?;
    if !canonical.is_file() {
        return Err(AssetError::NotFound);
    }
    Ok((canonical, mime))
}

fn asset_error_status(error: AssetError) -> StatusCode {
    match error {
        AssetError::NoWorkspace => StatusCode::UNAUTHORIZED,
        AssetError::InvalidPath => StatusCode::BAD_REQUEST,
        AssetError::Forbidden => StatusCode::FORBIDDEN,
        AssetError::NotFound => StatusCode::NOT_FOUND,
        AssetError::Unsupported => StatusCode::UNSUPPORTED_MEDIA_TYPE,
        AssetError::TooLarge => StatusCode::PAYLOAD_TOO_LARGE,
        AssetError::MethodNotAllowed => StatusCode::METHOD_NOT_ALLOWED,
        AssetError::Storage => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

fn asset_error_response(error: AssetError) -> Response<Vec<u8>> {
    Response::builder()
        .status(asset_error_status(error))
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(error_message(error).as_bytes().to_vec())
        .expect("static asset error response")
}

fn error_message(error: AssetError) -> &'static str {
    match error {
        AssetError::NoWorkspace => "No workspace is open.",
        AssetError::InvalidPath => "Invalid image path.",
        AssetError::Forbidden => "Image access is not allowed.",
        AssetError::NotFound => "Image not found.",
        AssetError::Unsupported => "Unsupported image type.",
        AssetError::TooLarge => "Image is too large.",
        AssetError::MethodNotAllowed => "Method not allowed.",
        AssetError::Storage => "Could not read the image.",
    }
}

pub fn serve_workspace_asset(
    state: &WorkspaceState,
    request: &Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    if request.method().as_str() != "GET" {
        return asset_error_response(AssetError::MethodNotAllowed);
    }
    let root = match current_root(state) {
        Ok(root) => root,
        Err(_) => return asset_error_response(AssetError::NoWorkspace),
    };
    let encoded = request.uri().path().strip_prefix('/').unwrap_or_default();
    let decoded = match percent_decode_utf8(encoded) {
        Some(decoded) => decoded,
        None => return asset_error_response(AssetError::InvalidPath),
    };
    let relative = match restricted_image_relative_path(&decoded) {
        Some(relative) => relative,
        None => return asset_error_response(AssetError::Forbidden),
    };
    let (path, expected_mime) = match resolve_restricted_image(&root, &relative) {
        Ok(image) => image,
        Err(error) => return asset_error_response(error),
    };
    let bytes = match read_limited_bytes(&path, MAX_IMAGE_BYTES) {
        Ok(bytes) => bytes,
        Err(error) => return asset_error_response(error),
    };
    if detected_image_mime(&bytes) != Some(expected_mime) {
        return asset_error_response(AssetError::Unsupported);
    }

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, expected_mime)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::CACHE_CONTROL, "no-store")
        .body(bytes)
        .expect("validated image response")
}

fn ensure_safe_directory(root: &Path, directory: &Path) -> Result<PathBuf, String> {
    match fs::symlink_metadata(directory) {
        Ok(metadata) => {
            if metadata.file_type().is_symlink() || !metadata.is_dir() {
                return Err("imageDirectoryInvalid".to_string());
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir(directory)
                .map_err(|error| format!("Could not create the image folder: {error}"))?;
        }
        Err(error) => {
            return Err(format!("Could not inspect the image folder: {error}"));
        }
    }

    let canonical = canonical_existing_path(directory)?;
    if !canonical.starts_with(root) || !canonical.is_dir() {
        return Err("imageDirectoryInvalid".to_string());
    }
    Ok(canonical)
}

fn image_directory(root: &Path) -> Result<PathBuf, String> {
    ensure_safe_directory(root, &root.join("assets"))?;
    ensure_safe_directory(root, &root.join("assets").join("images"))
}

fn short_content_hash(bytes: &[u8]) -> String {
    let mut hash = 0xcbf29ce484222325_u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}").chars().take(10).collect()
}

fn image_slug(path: &Path) -> String {
    let stem = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    let mut slug = String::new();
    let mut separator = false;
    for character in stem.chars() {
        if character.is_alphanumeric() {
            if separator && !slug.is_empty() {
                slug.push('-');
            }
            separator = false;
            slug.extend(character.to_lowercase());
        } else {
            separator = true;
        }
    }
    let trimmed = slug.trim_matches('-');
    let shortened = trimmed.chars().take(48).collect::<String>();
    if shortened.is_empty() {
        "image".to_string()
    } else {
        shortened.trim_end_matches('-').to_string()
    }
}

fn image_alt_text(path: &Path) -> String {
    let stem = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("image");
    let cleaned = stem
        .chars()
        .map(|character| {
            if character.is_control() || matches!(character, '[' | ']' | '(' | ')' | '\\') {
                ' '
            } else {
                character
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let shortened = cleaned.chars().take(120).collect::<String>();
    if shortened.trim().is_empty() {
        "image".to_string()
    } else {
        shortened
    }
}

fn markdown_image_path(path: &str) -> String {
    let mut encoded = String::with_capacity(path.len());
    for byte in path.as_bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~' | b'/') {
            encoded.push(char::from(*byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

fn relative_image_source(root: &Path, document: &Path, target: &Path) -> Result<String, String> {
    let document_directory = document
        .parent()
        .ok_or_else(|| "The document has no parent folder.".to_string())?;
    let target_directory = target
        .parent()
        .ok_or_else(|| "The image has no parent folder.".to_string())?;
    let from = document_directory
        .strip_prefix(root)
        .map_err(|_| "The document is outside the workspace.".to_string())?;
    let to = target_directory
        .strip_prefix(root)
        .map_err(|_| "The image is outside the workspace.".to_string())?;
    let from_parts = from
        .components()
        .map(|component| component.as_os_str())
        .collect::<Vec<_>>();
    let to_parts = to
        .components()
        .map(|component| component.as_os_str())
        .collect::<Vec<_>>();
    let shared = from_parts
        .iter()
        .zip(&to_parts)
        .take_while(|(left, right)| left == right)
        .count();
    let mut parts = vec!["..".to_string(); from_parts.len() - shared];
    parts.extend(
        to_parts[shared..]
            .iter()
            .map(|component| component.to_string_lossy().into_owned()),
    );
    let file_name = target
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "The image has no file name.".to_string())?;
    parts.push(file_name.to_string());
    Ok(markdown_image_path(&parts.join("/")))
}

fn has_uri_scheme(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty() || !bytes[0].is_ascii_alphabetic() {
        return false;
    }
    for byte in &bytes[1..] {
        if *byte == b':' {
            return true;
        }
        if !byte.is_ascii_alphanumeric() && !matches!(*byte, b'+' | b'.' | b'-') {
            return false;
        }
    }
    false
}

fn resolve_workspace_image_reference(
    root: &Path,
    document: &Path,
    source: &str,
) -> Option<(String, PathBuf)> {
    let trimmed = source.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('/')
        || trimmed.contains('\\')
        || trimmed.contains('?')
        || trimmed.contains('#')
        || has_uri_scheme(trimmed)
    {
        return None;
    }
    if document.strip_prefix(root).is_err() {
        return None;
    }

    let document_relative = relative_path(root, document);
    let mut segments = document_relative
        .split('/')
        .filter(|segment| !segment.is_empty())
        .map(ToOwned::to_owned)
        .collect::<Vec<_>>();
    segments.pop();

    for encoded in trimmed.split('/') {
        if encoded.is_empty() {
            return None;
        }
        let decoded = percent_decode_utf8(encoded)?;
        if decoded.is_empty()
            || decoded.contains('/')
            || decoded.contains('\\')
            || decoded.chars().any(char::is_control)
        {
            return None;
        }
        if decoded == "." {
            continue;
        }
        if decoded == ".." {
            if segments.pop().is_none() {
                return None;
            }
            continue;
        }
        segments.push(decoded);
    }

    if segments.len() < 3 || segments[0] != "assets" || segments[1] != "images" {
        return None;
    }
    let relative = segments.join("/");
    let mut path = root.to_path_buf();
    for segment in &segments {
        path.push(segment);
    }
    Some((relative, path))
}

#[derive(Debug)]
struct ImageDestination<'a> {
    start: usize,
    end: usize,
    source: &'a str,
}

fn image_destination_at(line: &str, marker: usize) -> Option<ImageDestination<'_>> {
    let bytes = line.as_bytes();
    let mut depth = 0_usize;
    let mut closing_bracket = None;
    let mut index = marker + 2;
    while index < bytes.len() {
        if bytes[index] == b'\\' {
            index = (index + 2).min(bytes.len());
            continue;
        }
        if bytes[index] == b'[' {
            depth += 1;
        } else if bytes[index] == b']' {
            if depth == 0 {
                closing_bracket = Some(index);
                break;
            }
            depth -= 1;
        }
        index += 1;
    }
    let closing_bracket = closing_bracket?;
    if bytes.get(closing_bracket + 1) != Some(&b'(') {
        return None;
    }

    let mut cursor = closing_bracket + 2;
    while matches!(bytes.get(cursor), Some(b' ' | b'\t')) {
        cursor += 1;
    }
    if bytes.get(cursor) == Some(&b'<') {
        let start = cursor + 1;
        let mut end = start;
        while end < bytes.len() {
            if bytes[end] == b'\\' {
                end = (end + 2).min(bytes.len());
                continue;
            }
            if bytes[end] == b'<' {
                return None;
            }
            if bytes[end] == b'>' {
                return (end > start).then(|| ImageDestination {
                    start,
                    end,
                    source: &line[start..end],
                });
            }
            end += 1;
        }
        return None;
    }

    let start = cursor;
    let mut parentheses = 0_usize;
    while cursor < bytes.len() {
        if bytes[cursor] == b'\\' {
            cursor = (cursor + 2).min(bytes.len());
            continue;
        }
        match bytes[cursor] {
            b'(' => parentheses += 1,
            b')' if parentheses == 0 => break,
            b')' => parentheses -= 1,
            b' ' | b'\t' if parentheses == 0 => break,
            _ => {}
        }
        cursor += 1;
    }
    (cursor > start).then(|| ImageDestination {
        start,
        end: cursor,
        source: &line[start..cursor],
    })
}

fn closing_backticks(line: &str, start: usize, count: usize) -> Option<usize> {
    let bytes = line.as_bytes();
    let mut cursor = start;
    while cursor < bytes.len() {
        if bytes[cursor] != b'`' {
            cursor += 1;
            continue;
        }
        let mut run = 0;
        while bytes.get(cursor + run) == Some(&b'`') {
            run += 1;
        }
        if run == count {
            return Some(cursor + run);
        }
        cursor += run;
    }
    None
}

fn rewrite_image_destinations<F>(line: &str, replacer: &mut F) -> Result<String, String>
where
    F: FnMut(&str) -> Result<Option<String>, String>,
{
    let bytes = line.as_bytes();
    let mut output = String::with_capacity(line.len());
    let mut copied_until = 0_usize;
    let mut cursor = 0_usize;
    while cursor < bytes.len() {
        if bytes[cursor] == b'\\' {
            cursor = (cursor + 2).min(bytes.len());
            continue;
        }
        if bytes[cursor] == b'`' {
            let mut count = 0;
            while bytes.get(cursor + count) == Some(&b'`') {
                count += 1;
            }
            cursor = closing_backticks(line, cursor + count, count).unwrap_or(cursor + count);
            continue;
        }
        if bytes[cursor] == b'!' && bytes.get(cursor + 1) == Some(&b'[') {
            let Some(destination) = image_destination_at(line, cursor) else {
                cursor += 2;
                continue;
            };
            if let Some(replacement) = replacer(destination.source)? {
                if replacement != destination.source {
                    output.push_str(&line[copied_until..destination.start]);
                    output.push_str(&replacement);
                    copied_until = destination.end;
                }
            }
            cursor = destination.end;
            continue;
        }
        cursor += 1;
    }
    output.push_str(&line[copied_until..]);
    Ok(output)
}

fn fence_run(line: &str) -> Option<(u8, usize)> {
    let leading_spaces = line.bytes().take_while(|byte| *byte == b' ').count();
    if leading_spaces > 3 {
        return None;
    }
    let bytes = &line.as_bytes()[leading_spaces..];
    let character = *bytes.first()?;
    if character != b'`' && character != b'~' {
        return None;
    }
    let run = bytes.iter().take_while(|byte| **byte == character).count();
    (run >= 3).then_some((character, run))
}

fn rewrite_markdown_image_destinations<F>(markdown: &str, mut replacer: F) -> Result<String, String>
where
    F: FnMut(&str) -> Result<Option<String>, String>,
{
    let mut output = String::with_capacity(markdown.len());
    let mut fence: Option<(u8, usize)> = None;

    for part in markdown.split_inclusive('\n') {
        let content = part.strip_suffix('\n').unwrap_or(part);
        let content = content.strip_suffix('\r').unwrap_or(content);
        let ending = &part[content.len()..];
        let trimmed = content.trim_start_matches(' ');
        let run = fence_run(content);

        if let Some((character, length)) = fence {
            let closes = run.is_some_and(|(candidate, candidate_length)| {
                candidate == character
                    && candidate_length >= length
                    && trimmed[candidate_length..].trim().is_empty()
            });
            if closes {
                fence = None;
            }
            output.push_str(part);
            continue;
        }

        if let Some((character, length)) = run {
            let remainder = &trimmed[length..];
            if !(character == b'`' && remainder.contains('`')) {
                fence = Some((character, length));
                output.push_str(part);
                continue;
            }
        }

        output.push_str(&rewrite_image_destinations(content, &mut replacer)?);
        output.push_str(ending);
    }
    Ok(output)
}

fn relocate_markdown_for_document(
    source_root: &Path,
    source_document: &Path,
    destination_root: &Path,
    destination_document: &Path,
    markdown: &str,
) -> Result<String, String> {
    rewrite_markdown_image_destinations(markdown, |source| {
        let Some((asset_relative, asset_path)) =
            resolve_workspace_image_reference(source_root, source_document, source)
        else {
            return Ok(None);
        };

        if source_root == destination_root {
            let next = relative_image_source(destination_root, destination_document, &asset_path)?;
            return Ok((next != source).then_some(next));
        }

        let Ok((canonical_asset, _)) = resolve_restricted_image(source_root, &asset_relative)
        else {
            return Ok(None);
        };
        let Some(extension) = canonical_asset
            .extension()
            .and_then(|value| value.to_str())
            .map(str::to_ascii_lowercase)
        else {
            return Ok(None);
        };
        let Ok((bytes, _)) = read_validated_image(&canonical_asset) else {
            return Ok(None);
        };
        let directory = image_directory(destination_root)?;
        let copied =
            write_image_without_overwrite(&directory, &canonical_asset, &extension, &bytes)?;
        let next = relative_image_source(destination_root, destination_document, &copied)?;
        Ok((next != source).then_some(next))
    })
}

fn write_image_without_overwrite(
    directory: &Path,
    original: &Path,
    extension: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    let stem = format!("{}-{}", image_slug(original), short_content_hash(bytes));
    for index in 1..=10_000 {
        let file_name = if index == 1 {
            format!("{stem}.{extension}")
        } else {
            format!("{stem}-{index}.{extension}")
        };
        let target = directory.join(file_name);
        match fs::symlink_metadata(&target) {
            Ok(metadata) => {
                if !metadata.file_type().is_symlink()
                    && metadata.is_file()
                    && metadata.len() == bytes.len() as u64
                    && fs::read(&target)
                        .map(|existing| existing == bytes)
                        .unwrap_or(false)
                {
                    return Ok(target);
                }
                continue;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => {
                return Err(format!("Could not inspect the image destination: {error}"));
            }
        }

        match AtomicFile::new(&target, DisallowOverwrite).write(|file| file.write_all(bytes)) {
            Ok(()) => return Ok(target),
            Err(error) => {
                let io_error: std::io::Error = error.into();
                if io_error.kind() == std::io::ErrorKind::AlreadyExists {
                    continue;
                }
                return Err(format!("Could not save the image: {io_error}"));
            }
        }
    }
    Err("Could not choose a unique image name.".to_string())
}

fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    AtomicFile::new(path, AllowOverwrite)
        .write(|file| file.write_all(contents.as_bytes()))
        .map_err(|error| format!("Could not write the file: {error}"))
}

fn timestamp_ms(time: std::time::SystemTime) -> Option<u64> {
    time.duration_since(UNIX_EPOCH)
        .ok()
        .map(|duration| duration.as_millis() as u64)
}

fn metadata_timestamp(metadata: &fs::Metadata, created: bool) -> Option<u64> {
    let time = if created {
        metadata.created().or_else(|_| metadata.modified())
    } else {
        metadata.modified()
    };
    time.ok().and_then(timestamp_ms)
}

fn normalized_file_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err("Enter a valid file name.".to_string());
    }
    if trimmed.contains('/') || trimmed.contains('\\') {
        return Err("File names cannot contain path separators.".to_string());
    }
    if trimmed.chars().any(char::is_control) {
        return Err("invalidName".to_string());
    }
    validate_platform_file_name(trimmed)?;

    let has_markdown_extension = Path::new(trimmed)
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            MARKDOWN_EXTENSIONS
                .iter()
                .any(|candidate| candidate.eq_ignore_ascii_case(extension))
        })
        .unwrap_or(false);

    if has_markdown_extension {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("{trimmed}.md"))
    }
}

#[cfg(target_os = "windows")]
fn validate_platform_file_name(name: &str) -> Result<(), String> {
    const INVALID_CHARACTERS: [char; 9] = ['<', '>', ':', '"', '|', '?', '*', '/', '\\'];
    const RESERVED_NAMES: [&str; 22] = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];

    if name
        .chars()
        .any(|character| INVALID_CHARACTERS.contains(&character))
        || name.ends_with(' ')
        || name.ends_with('.')
    {
        return Err("invalidName".to_string());
    }

    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end_matches(' ')
        .to_ascii_uppercase();
    if RESERVED_NAMES.contains(&stem.as_str()) {
        return Err("invalidName".to_string());
    }

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn validate_platform_file_name(_name: &str) -> Result<(), String> {
    Ok(())
}

fn target_markdown_path(path: &Path) -> Result<PathBuf, String> {
    if is_markdown(path) {
        return Ok(path.to_path_buf());
    }
    if path.extension().is_none() {
        return Ok(path.with_extension("md"));
    }
    Err("onlyMarkdownFiles".to_string())
}

fn workspace_file(root: &Path, path: &Path) -> Result<PathBuf, String> {
    let file = canonical_existing_path(path)?;
    ensure_inside_workspace(root, &file)?;
    validate_markdown_file(&file)?;
    Ok(file)
}

fn validate_save_source(root: &Path, path: &Path) -> Result<(), String> {
    if path.exists() {
        workspace_file(root, path)?;
        return Ok(());
    }
    let parent = path
        .parent()
        .ok_or_else(|| "The selected file has no parent folder.".to_string())?;
    let parent = canonical_existing_path(parent)?;
    ensure_inside_workspace(root, &parent)?;
    if !is_markdown(path) {
        return Err("onlyMarkdownFiles".to_string());
    }
    Ok(())
}

#[derive(Debug, PartialEq)]
enum SaveGuard {
    Proceed,
    ExternalModified(String),
    ExternalDeleted,
}

fn guard_expected_content(
    path: &Path,
    expected_content: Option<&str>,
) -> Result<SaveGuard, String> {
    let Some(expected) = expected_content else {
        return Ok(SaveGuard::Proceed);
    };
    if !path.exists() {
        return Ok(SaveGuard::ExternalDeleted);
    }
    let disk_content = fs::read_to_string(path)
        .map_err(|error| format!("Could not read the file before saving: {error}"))?;
    if disk_content == expected {
        Ok(SaveGuard::Proceed)
    } else {
        Ok(SaveGuard::ExternalModified(disk_content))
    }
}

fn file_mutation(root: &Path, path: &Path) -> Result<FileMutation, String> {
    Ok(FileMutation {
        snapshot: snapshot_for_root(root)?,
        active_path: display_path(path),
        content: fs::read_to_string(path).ok(),
    })
}

fn is_readonly(path: &Path) -> bool {
    let Ok(metadata) = fs::metadata(path) else {
        return false;
    };
    if metadata.permissions().readonly() {
        return true;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        metadata.permissions().mode() & 0o222 == 0
    }
    #[cfg(not(unix))]
    {
        false
    }
}

#[tauri::command]
pub fn open_workspace(
    app: AppHandle,
    root_path: String,
    state: State<'_, WorkspaceState>,
    watcher: State<'_, WorkspaceWatcher>,
) -> Result<WorkspaceSnapshot, String> {
    let path = PathBuf::from(root_path);
    if !path.is_dir() {
        return Err("The selected workspace is not a folder.".to_string());
    }
    let root = canonical_existing_path(&path)?;
    set_root(&state, root.clone())?;
    if let Err(error) = watcher.watch(app, root.clone()) {
        eprintln!("Could not watch the workspace: {error}");
    }
    snapshot_for_root(&root)
}

#[tauri::command]
pub fn open_single_file(
    app: AppHandle,
    file_path: String,
    state: State<'_, WorkspaceState>,
    watcher: State<'_, WorkspaceWatcher>,
) -> Result<WorkspaceSnapshot, String> {
    let path = PathBuf::from(file_path);
    let file = canonical_existing_path(&path)?;
    validate_markdown_file(&file)?;
    let root = file
        .parent()
        .ok_or_else(|| "The selected file has no parent folder.".to_string())?
        .to_path_buf();
    set_root(&state, root.clone())?;
    if let Err(error) = watcher.watch(app, root.clone()) {
        eprintln!("Could not watch the workspace: {error}");
    }
    snapshot_for_root(&root)
}

#[tauri::command]
pub fn refresh_workspace(state: State<'_, WorkspaceState>) -> Result<WorkspaceSnapshot, String> {
    let root = current_root(&state)?;
    snapshot_for_root(&root)
}

#[tauri::command]
pub fn existing_paths(paths: Vec<String>) -> Vec<bool> {
    paths.iter().map(|path| Path::new(path).exists()).collect()
}

#[tauri::command]
pub fn read_workspace_file(
    path: String,
    state: State<'_, WorkspaceState>,
) -> Result<String, String> {
    let root = current_root(&state)?;
    let file = canonical_existing_path(Path::new(&path))?;
    ensure_inside_workspace(&root, &file)?;
    validate_markdown_file(&file)?;
    fs::read_to_string(&file).map_err(|error| format!("Could not read the file: {error}"))
}

#[tauri::command]
pub fn save_workspace_file(
    path: String,
    content: String,
    expected_content: Option<String>,
    state: State<'_, WorkspaceState>,
) -> Result<SaveWorkspaceResult, String> {
    let root = current_root(&state)?;
    let requested = Path::new(&path);
    match guard_expected_content(requested, expected_content.as_deref())? {
        SaveGuard::ExternalDeleted => {
            return Ok(SaveWorkspaceResult {
                status: "externalDeleted".to_string(),
                disk_content: None,
            });
        }
        SaveGuard::ExternalModified(disk_content) => {
            return Ok(SaveWorkspaceResult {
                status: "externalModified".to_string(),
                disk_content: Some(disk_content),
            });
        }
        SaveGuard::Proceed => {}
    }
    let file = canonical_existing_path(Path::new(&path))?;
    ensure_inside_workspace(&root, &file)?;
    validate_markdown_file(&file)?;
    write_atomic(&file, &content)?;
    Ok(SaveWorkspaceResult {
        status: "saved".to_string(),
        disk_content: None,
    })
}

#[tauri::command]
pub fn create_workspace_file(
    name: String,
    content: String,
    state: State<'_, WorkspaceState>,
) -> Result<MarkdownFile, String> {
    let root = current_root(&state)?;
    let file_name = normalized_file_name(&name)?;
    let target = root.join(&file_name);

    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
        .map_err(|error| format!("Could not create the file: {error}"))?;
    file.write_all(content.as_bytes())
        .map_err(|error| format!("Could not write the new file: {error}"))?;
    file.sync_all()
        .map_err(|error| format!("Could not sync the new file: {error}"))?;

    Ok(file_entry(&root, &target))
}

#[tauri::command]
pub fn save_workspace_file_as(
    app: AppHandle,
    path: String,
    target_path: String,
    content: String,
    state: State<'_, WorkspaceState>,
    watcher: State<'_, WorkspaceWatcher>,
) -> Result<FileMutation, String> {
    let root = current_root(&state)?;
    let source_path = Path::new(&path);
    validate_save_source(&root, source_path)?;
    let target = target_markdown_path(Path::new(&target_path))?;
    let parent = target
        .parent()
        .ok_or_else(|| "The save target has no parent folder.".to_string())?;
    let parent = canonical_existing_path(parent)?;
    if !parent.is_dir() {
        return Err("The save target folder does not exist.".to_string());
    }
    if target.is_dir() {
        return Err("The save target must be a file.".to_string());
    }
    let target = parent.join(
        target
            .file_name()
            .ok_or_else(|| "Enter a valid save target.".to_string())?,
    );
    let next_root = if target.starts_with(&root) {
        root.clone()
    } else {
        parent.clone()
    };
    let next_content =
        relocate_markdown_for_document(&root, source_path, &next_root, &target, &content)?;

    write_atomic(&target, &next_content)?;

    set_root(&state, next_root.clone())?;
    if let Err(error) = watcher.watch(app, next_root.clone()) {
        eprintln!("Could not watch the workspace: {error}");
    }

    file_mutation(&next_root, &target)
}

#[tauri::command]
pub fn move_workspace_file(
    path: String,
    target_directory: String,
    state: State<'_, WorkspaceState>,
) -> Result<FileMutation, String> {
    let root = current_root(&state)?;
    let source = workspace_file(&root, Path::new(&path))?;
    let directory = canonical_existing_path(Path::new(&target_directory))?;
    if !directory.is_dir() {
        return Err("moveTargetInvalid".to_string());
    }
    ensure_inside_workspace(&root, &directory)?;

    if source.parent() == Some(directory.as_path()) {
        return file_mutation(&root, &source);
    }

    let file_name = source
        .file_name()
        .ok_or_else(|| "The selected file has no name.".to_string())?;
    let target = directory.join(file_name);
    if target.exists() {
        return Err("fileExists".to_string());
    }

    let source_content = fs::read_to_string(&source)
        .map_err(|error| format!("Could not read the file before moving it: {error}"))?;
    let next_content =
        relocate_markdown_for_document(&root, &source, &root, &target, &source_content)?;

    fs::rename(&source, &target).map_err(|error| format!("Could not move the file: {error}"))?;
    if next_content != source_content {
        if let Err(error) = write_atomic(&target, &next_content) {
            let _ = fs::rename(&target, &source);
            return Err(error);
        }
    }
    file_mutation(&root, &target)
}

#[tauri::command]
pub fn rename_workspace_file(
    path: String,
    name: String,
    state: State<'_, WorkspaceState>,
) -> Result<FileMutation, String> {
    let root = current_root(&state)?;
    let source = workspace_file(&root, Path::new(&path))?;
    let file_name = normalized_file_name(&name)?;
    let parent = source
        .parent()
        .ok_or_else(|| "The selected file has no parent folder.".to_string())?;
    let target = parent.join(&file_name);

    if target == source {
        return file_mutation(&root, &source);
    }
    if target.exists() {
        let existing = canonical_existing_path(&target)?;
        if existing != source {
            return Err("fileExists".to_string());
        }
    }

    fs::rename(&source, &target).map_err(|error| format!("Could not rename the file: {error}"))?;
    file_mutation(&root, &target)
}

#[tauri::command]
pub fn trash_workspace_file(
    path: String,
    state: State<'_, WorkspaceState>,
) -> Result<WorkspaceSnapshot, String> {
    let root = current_root(&state)?;
    let source = workspace_file(&root, Path::new(&path))?;
    trash::delete(&source)
        .map_err(|error| format!("Could not move the file to the trash: {error}"))?;
    snapshot_for_root(&root)
}

#[tauri::command]
pub fn list_workspace_directories(
    state: State<'_, WorkspaceState>,
) -> Result<Vec<WorkspaceDirectory>, String> {
    let root = current_root(&state)?;
    let mut directories = WalkDir::new(&root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| !should_skip(entry))
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_dir())
        .map(|entry| WorkspaceDirectory {
            path: display_path(entry.path()),
            relative_path: relative_path(&root, entry.path()),
        })
        .collect::<Vec<_>>();

    directories.sort_by_key(|directory| directory.relative_path.to_lowercase());
    Ok(directories)
}

fn import_image_asset(
    root: &Path,
    source_path: &Path,
    document_path: &Path,
) -> Result<ImageInsertion, String> {
    let document = canonical_existing_path(document_path)?;
    ensure_inside_workspace(root, &document)?;
    validate_markdown_file(&document)?;

    let source_file = canonical_existing_path(source_path)?;
    if !source_file.is_file() {
        return Err("imageImportFailed".to_string());
    }
    let extension = source_file
        .extension()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "imageUnsupported".to_string())?
        .to_ascii_lowercase();
    if !IMAGE_EXTENSIONS
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(&extension))
    {
        return Err("imageUnsupported".to_string());
    }
    let (bytes, _) = read_validated_image(&source_file).map_err(|error| match error {
        AssetError::TooLarge => "imageTooLarge".to_string(),
        AssetError::Unsupported => "imageUnsupported".to_string(),
        _ => "imageImportFailed".to_string(),
    })?;

    import_validated_image(root, &document, &source_file, &extension, &bytes)
}

fn import_validated_image(
    root: &Path,
    document: &Path,
    original: &Path,
    extension: &str,
    bytes: &[u8],
) -> Result<ImageInsertion, String> {
    let directory = image_directory(&root)?;
    let target = write_image_without_overwrite(&directory, original, extension, bytes)?;
    let workspace_path = relative_path(&root, &target);
    let markdown_source = relative_image_source(root, document, &target)?;

    Ok(ImageInsertion {
        source: markdown_source,
        workspace_path,
        name: image_alt_text(original),
    })
}

#[tauri::command]
pub fn import_workspace_image(
    source_path: String,
    document_path: String,
    state: State<'_, WorkspaceState>,
) -> Result<ImageInsertion, String> {
    let root = current_root(&state)?;
    import_image_asset(&root, Path::new(&source_path), Path::new(&document_path))
}

fn ipc_header_utf8(request: &IpcRequest<'_>, name: &str) -> Result<String, String> {
    let encoded = request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| "imageImportFailed".to_string())?;
    percent_decode_utf8(encoded).ok_or_else(|| "imageImportFailed".to_string())
}

fn import_image_bytes_into_workspace(
    root: &Path,
    document_path: &str,
    file_name: &str,
    bytes: &[u8],
) -> Result<ImageInsertion, String> {
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err("imageTooLarge".to_string());
    }
    if file_name.trim().is_empty()
        || file_name == "."
        || file_name == ".."
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.chars().any(char::is_control)
    {
        return Err("imageImportFailed".to_string());
    }
    let path = Path::new(file_name);
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "imageUnsupported".to_string())?
        .to_ascii_lowercase();
    if !IMAGE_EXTENSIONS
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(&extension))
    {
        return Err("imageUnsupported".to_string());
    }
    let expected_mime = image_mime_for_path(path).ok_or_else(|| "imageUnsupported".to_string())?;
    if detected_image_mime(bytes) != Some(expected_mime) {
        return Err("imageUnsupported".to_string());
    }

    let document = canonical_existing_path(Path::new(document_path))?;
    ensure_inside_workspace(root, &document)?;
    validate_markdown_file(&document)?;
    import_validated_image(root, &document, path, &extension, bytes)
}

#[tauri::command]
pub fn import_workspace_image_bytes(
    request: IpcRequest<'_>,
    state: State<'_, WorkspaceState>,
) -> Result<ImageInsertion, String> {
    let root = current_root(&state)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("imageImportFailed".to_string());
    };
    let file_name = ipc_header_utf8(&request, "x-file-name")?;
    let document_path = ipc_header_utf8(&request, "x-document-path")?;
    import_image_bytes_into_workspace(&root, &document_path, &file_name, bytes)
}

#[tauri::command]
pub fn workspace_file_properties(
    path: String,
    state: State<'_, WorkspaceState>,
) -> Result<FileProperties, String> {
    let root = current_root(&state)?;
    let file = workspace_file(&root, Path::new(&path))?;
    let metadata = fs::metadata(&file)
        .map_err(|error| format!("Could not read the file properties: {error}"))?;
    let bytes = fs::read(&file).map_err(|error| format!("Could not read the file: {error}"))?;
    let encoding = if bytes.starts_with(&[0xef, 0xbb, 0xbf]) {
        "UTF-8 BOM"
    } else {
        "UTF-8"
    };

    Ok(FileProperties {
        path: display_path(&file),
        name: file
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        relative_path: relative_path(&root, &file),
        size: metadata.len(),
        created_at: metadata_timestamp(&metadata, true),
        modified_at: metadata_timestamp(&metadata, false),
        readonly: is_readonly(&file),
        encoding: encoding.to_string(),
        line_count: bytes.iter().filter(|byte| **byte == b'\n').count() as u64
            + u64::from(!bytes.is_empty()),
    })
}

#[cfg(target_os = "macos")]
fn reveal_in_file_manager(path: &Path) -> Result<(), String> {
    ProcessCommand::new("open")
        .arg("-R")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not reveal the file: {error}"))
}

#[cfg(target_os = "windows")]
fn reveal_in_file_manager(path: &Path) -> Result<(), String> {
    let mut command = ProcessCommand::new("explorer");
    command.raw_arg(format!(r#"/select,"{}""#, display_path(path)));
    command
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not reveal the file: {error}"))
}

#[cfg(target_os = "linux")]
fn reveal_in_file_manager(path: &Path) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "The selected file has no parent folder.".to_string())?;
    ProcessCommand::new("xdg-open")
        .arg(parent)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not reveal the file: {error}"))
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
fn reveal_in_file_manager(_path: &Path) -> Result<(), String> {
    Err("revealUnavailable".to_string())
}

#[tauri::command]
pub fn reveal_workspace_file(path: String, state: State<'_, WorkspaceState>) -> Result<(), String> {
    let root = current_root(&state)?;
    let file = workspace_file(&root, Path::new(&path))?;
    reveal_in_file_manager(&file)
}

#[tauri::command]
pub fn reveal_workspace_asset(
    workspace_path: String,
    state: State<'_, WorkspaceState>,
) -> Result<(), String> {
    let root = current_root(&state)?;
    let relative = restricted_image_relative_path(&workspace_path)
        .ok_or_else(|| "imagePathInvalid".to_string())?;
    let (file, _) = resolve_restricted_image(&root, &relative).map_err(|error| {
        if matches!(error, AssetError::NoWorkspace | AssetError::NotFound) {
            "imageUnavailable".to_string()
        } else {
            "imagePathInvalid".to_string()
        }
    })?;
    reveal_in_file_manager(&file)
}

#[tauri::command]
pub fn read_workspace_image_bytes(
    workspace_path: String,
    state: State<'_, WorkspaceState>,
) -> Result<tauri::ipc::Response, String> {
    let root = current_root(&state)?;
    let relative = restricted_image_relative_path(&workspace_path)
        .ok_or_else(|| "imagePathInvalid".to_string())?;
    let (file, mime) = resolve_restricted_image(&root, &relative).map_err(|error| {
        if matches!(error, AssetError::NoWorkspace | AssetError::NotFound) {
            "imageUnavailable".to_string()
        } else if matches!(error, AssetError::Unsupported) {
            "imageUnsupported".to_string()
        } else {
            "imagePathInvalid".to_string()
        }
    })?;
    let bytes = read_limited_bytes(&file, MAX_IMAGE_BYTES).map_err(|error| match error {
        AssetError::TooLarge => "imageTooLarge".to_string(),
        AssetError::NotFound => "imageUnavailable".to_string(),
        _ => "imageImportFailed".to_string(),
    })?;
    if detected_image_mime(&bytes) != Some(mime) {
        return Err("imageUnsupported".to_string());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn close_active_window(window: WebviewWindow) -> Result<(), String> {
    window
        .close()
        .map_err(|error| format!("Could not close the window: {error}"))
}

#[tauri::command]
pub fn quit_app(app: AppHandle) -> Result<(), String> {
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn write_export_file(path: String, contents: String) -> Result<(), String> {
    let target = PathBuf::from(path);
    let extension = target
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    if !extension.eq_ignore_ascii_case("html") && !extension.eq_ignore_ascii_case("htm") {
        return Err("HTML exports must use an .html or .htm file.".to_string());
    }
    write_atomic(&target, &contents)
}

#[tauri::command]
pub fn print_active_window(window: WebviewWindow) -> Result<(), String> {
    window
        .print()
        .map_err(|error| format!("Could not open the print dialog: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG_BYTES: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR";

    fn test_directory(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("scribblemark-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        path.canonicalize().unwrap()
    }

    fn asset_request(path: &str) -> Request<Vec<u8>> {
        Request::builder()
            .method("GET")
            .uri(format!("http://scribblemark-asset.localhost{path}"))
            .body(Vec::new())
            .unwrap()
    }

    #[test]
    fn normalizes_markdown_names() {
        assert_eq!(normalized_file_name("notes").unwrap(), "notes.md");
        assert_eq!(normalized_file_name("notes.MD").unwrap(), "notes.MD");
        assert_eq!(
            normalized_file_name("notes.markdown").unwrap(),
            "notes.markdown"
        );
    }

    #[test]
    fn rejects_path_segments() {
        assert!(normalized_file_name("../notes").is_err());
        assert!(normalized_file_name("folder/notes.md").is_err());
        assert!(normalized_file_name("folder\\notes.md").is_err());
    }

    #[test]
    fn rejects_control_characters() {
        assert!(normalized_file_name("notes\u{0000}.md").is_err());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn rejects_windows_reserved_names_and_characters() {
        for name in [
            "CON",
            "con.md",
            "PRN.markdown",
            "AUX.txt",
            "NUL",
            "COM1.md",
            "LPT9",
            "notes?.md",
            "notes*.md",
            "notes.md.",
        ] {
            assert_eq!(
                normalized_file_name(name).unwrap_err(),
                "invalidName",
                "{name}"
            );
        }
        assert!(normalized_file_name("console.md").is_ok());
        assert!(normalized_file_name("COM10.md").is_ok());
    }

    #[test]
    fn recognizes_markdown_extensions() {
        assert!(is_markdown(Path::new("notes.md")));
        assert!(is_markdown(Path::new("notes.MARKDOWN")));
        assert!(is_markdown(Path::new("notes.txt")));
        assert!(!is_markdown(Path::new("notes.pdf")));
        assert!(!is_markdown(Path::new("notes")));
    }

    #[test]
    fn resolves_save_target_extension() {
        assert_eq!(
            target_markdown_path(Path::new("/tmp/notes")).unwrap(),
            PathBuf::from("/tmp/notes.md")
        );
        assert_eq!(
            target_markdown_path(Path::new("/tmp/notes.markdown")).unwrap(),
            PathBuf::from("/tmp/notes.markdown")
        );
        assert_eq!(
            target_markdown_path(Path::new("/tmp/notes.pdf")).unwrap_err(),
            "onlyMarkdownFiles"
        );
    }

    #[test]
    fn enforces_workspace_boundary() {
        let root = Path::new("/tmp/workspace");
        assert!(ensure_inside_workspace(root, Path::new("/tmp/workspace/notes/a.md")).is_ok());
        assert!(ensure_inside_workspace(root, Path::new("/tmp/workspace-other/a.md")).is_err());
    }

    #[test]
    fn allows_save_as_after_source_was_removed() {
        let root =
            std::env::temp_dir().join(format!("scribblemark-save-as-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let root = root.canonicalize().unwrap();
        let missing = root.join("removed.md");

        assert!(validate_save_source(&root, &missing).is_ok());

        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn detects_external_changes_before_save() {
        let root = std::env::temp_dir().join(format!(
            "scribblemark-save-guard-test-{}",
            std::process::id()
        ));
        fs::create_dir_all(&root).unwrap();
        let file = root.join("note.md");

        fs::write(&file, "original").unwrap();
        assert_eq!(
            guard_expected_content(&file, Some("original")).unwrap(),
            SaveGuard::Proceed
        );

        fs::write(&file, "external").unwrap();
        assert_eq!(
            guard_expected_content(&file, Some("original")).unwrap(),
            SaveGuard::ExternalModified("external".to_string())
        );

        fs::remove_file(&file).unwrap();
        assert_eq!(
            guard_expected_content(&file, Some("original")).unwrap(),
            SaveGuard::ExternalDeleted
        );
        assert_eq!(
            guard_expected_content(&file, None).unwrap(),
            SaveGuard::Proceed
        );

        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn serves_validated_images_from_the_restricted_directory() {
        let root = test_directory("asset-protocol");
        let images = root.join("assets").join("images");
        fs::create_dir_all(&images).unwrap();
        fs::write(images.join("demo.png"), PNG_BYTES).unwrap();
        fs::write(images.join("fake.png"), b"not an image").unwrap();
        fs::write(root.join("private.md"), b"private").unwrap();
        let large = File::create(images.join("large.png")).unwrap();
        large.set_len(MAX_IMAGE_BYTES + 1).unwrap();

        let state = WorkspaceState::default();
        set_root(&state, root.clone()).unwrap();

        let valid = serve_workspace_asset(&state, &asset_request("/assets/images/demo.png"));
        assert_eq!(valid.status(), StatusCode::OK);
        assert_eq!(
            valid.headers().get(header::CONTENT_TYPE).unwrap(),
            "image/png"
        );
        assert_eq!(valid.body().as_slice(), PNG_BYTES);

        let traversal = serve_workspace_asset(
            &state,
            &asset_request("/assets/images/%2e%2e/%2e%2e/private.md"),
        );
        assert_eq!(traversal.status(), StatusCode::FORBIDDEN);

        let fake = serve_workspace_asset(&state, &asset_request("/assets/images/fake.png"));
        assert_eq!(fake.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);

        let oversized = serve_workspace_asset(&state, &asset_request("/assets/images/large.png"));
        assert_eq!(oversized.status(), StatusCode::PAYLOAD_TOO_LARGE);

        let no_workspace = serve_workspace_asset(
            &WorkspaceState::default(),
            &asset_request("/assets/images/demo.png"),
        );
        assert_eq!(no_workspace.status(), StatusCode::UNAUTHORIZED);

        fs::remove_dir_all(&root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_that_escape_the_asset_directory() {
        use std::os::unix::fs::symlink;

        let root = test_directory("asset-symlink");
        let images = root.join("assets").join("images");
        fs::create_dir_all(&images).unwrap();
        let outside = root.join("outside.png");
        fs::write(&outside, PNG_BYTES).unwrap();
        symlink(&outside, images.join("escape.png")).unwrap();

        let state = WorkspaceState::default();
        set_root(&state, root.clone()).unwrap();
        let response = serve_workspace_asset(&state, &asset_request("/assets/images/escape.png"));

        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn imports_deduplicates_and_formats_image_paths() {
        let base = test_directory("image-import");
        let root = base.join("workspace");
        let document_directory = root.join("notes").join("drafts");
        fs::create_dir_all(&document_directory).unwrap();
        let document = document_directory.join("writing.md");
        fs::write(&document, "# Draft").unwrap();
        let source = base.join("图表 一.png");
        fs::write(&source, PNG_BYTES).unwrap();
        let root = root.canonicalize().unwrap();

        let first = import_image_asset(&root, &source, &document).unwrap();
        assert!(first
            .source
            .starts_with("../../assets/images/%E5%9B%BE%E8%A1%A8-%E4%B8%80-"));
        assert!(first.workspace_path.starts_with("assets/images/"));
        assert_eq!(first.name, "图表 一");
        let stored = root.join(&first.workspace_path);
        assert_eq!(fs::read(&stored).unwrap(), PNG_BYTES);

        let second = import_image_asset(&root, &source, &document).unwrap();
        assert_eq!(second.source, first.source);
        assert_eq!(second.workspace_path, first.workspace_path);

        let state = WorkspaceState::default();
        set_root(&state, root.clone()).unwrap();
        let request = format!("/{}", markdown_image_path(&first.workspace_path));
        let response = serve_workspace_asset(&state, &asset_request(&request));
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.body().as_slice(), PNG_BYTES);

        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn imports_validated_image_bytes_for_paste_and_drop() {
        let root = test_directory("image-bytes");
        let document = root.join("notes").join("draft.md");
        fs::create_dir_all(document.parent().unwrap()).unwrap();
        fs::write(&document, "# Draft").unwrap();
        let root = root.canonicalize().unwrap();
        let document = root.join("notes").join("draft.md");

        let insertion = import_image_bytes_into_workspace(
            &root,
            &display_path(&document),
            "Clipboard 1.png",
            PNG_BYTES,
        )
        .unwrap();

        assert!(insertion
            .source
            .starts_with("../assets/images/clipboard-1-"));
        assert_eq!(
            fs::read(root.join(&insertion.workspace_path)).unwrap(),
            PNG_BYTES
        );
        assert_eq!(
            import_image_bytes_into_workspace(
                &root,
                &display_path(&document),
                "../escape.png",
                PNG_BYTES,
            )
            .unwrap_err(),
            "imageImportFailed"
        );
        assert_eq!(
            import_image_bytes_into_workspace(
                &root,
                &display_path(&document),
                "fake.png",
                b"plain text",
            )
            .unwrap_err(),
            "imageUnsupported"
        );
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn rejects_files_with_a_fake_image_extension() {
        let base = test_directory("image-mismatch");
        let root = base.join("workspace");
        fs::create_dir_all(&root).unwrap();
        let document = root.join("note.md");
        fs::write(&document, "# Note").unwrap();
        let fake = base.join("fake.png");
        fs::write(&fake, b"plain text").unwrap();
        let root = root.canonicalize().unwrap();

        assert_eq!(
            import_image_asset(&root, &fake, &document).unwrap_err(),
            "imageUnsupported"
        );
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn rewrites_only_real_workspace_image_links_when_a_document_moves() {
        let root = test_directory("image-relocate-same-root");
        let images = root.join("assets").join("images");
        let source_directory = root.join("notes").join("drafts");
        let target_directory = root.join("archive");
        fs::create_dir_all(&images).unwrap();
        fs::create_dir_all(&source_directory).unwrap();
        fs::create_dir_all(&target_directory).unwrap();
        fs::write(images.join("demo.png"), PNG_BYTES).unwrap();

        let source = source_directory.join("draft.md");
        let target = target_directory.join("draft.md");
        let markdown = "![Demo](../../assets/images/demo.png)\n\n\
![External](https://example.com/demo.png)\n\
![Other](../../assets/images/../other.png)\n\n\
`![Inline](../../assets/images/demo.png)`\n\n\
```md\n![Code](../../assets/images/demo.png)\n```\n";

        let rewritten =
            relocate_markdown_for_document(&root, &source, &root, &target, markdown).unwrap();

        assert!(rewritten.starts_with("![Demo](../assets/images/demo.png)"));
        assert!(rewritten.contains("![External](https://example.com/demo.png)"));
        assert!(rewritten.contains("![Other](../../assets/images/../other.png)"));
        assert!(rewritten.contains("`![Inline](../../assets/images/demo.png)`"));
        assert!(rewritten.contains("```md\n![Code](../../assets/images/demo.png)\n```"));
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn rewrites_missing_asset_paths_inside_the_same_workspace() {
        let root = test_directory("image-relocate-missing");
        let source = root.join("notes").join("drafts").join("draft.md");
        let target = root.join("archive").join("draft.md");
        fs::create_dir_all(source.parent().unwrap()).unwrap();
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        let markdown = "![Missing](../../assets/images/missing.png)";

        let rewritten =
            relocate_markdown_for_document(&root, &source, &root, &target, markdown).unwrap();

        assert_eq!(rewritten, "![Missing](../assets/images/missing.png)");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn copies_assets_and_rewrites_links_when_saving_to_a_new_workspace() {
        let base = test_directory("image-relocate-new-root");
        let source_root = base.join("source");
        let target_root = base.join("target");
        let source_images = source_root.join("assets").join("images");
        let source_document = source_root.join("notes").join("draft.md");
        let target_document = target_root.join("archive").join("saved.md");
        fs::create_dir_all(&source_images).unwrap();
        fs::create_dir_all(source_document.parent().unwrap()).unwrap();
        fs::create_dir_all(target_document.parent().unwrap()).unwrap();
        fs::write(source_images.join("图表.png"), PNG_BYTES).unwrap();
        let source_root = source_root.canonicalize().unwrap();
        let target_root = target_root.canonicalize().unwrap();
        let source_document = source_root.join("notes").join("draft.md");
        let target_document = target_root.join("archive").join("saved.md");
        let source = "![图表](../assets/images/%E5%9B%BE%E8%A1%A8.png)";

        let rewritten = relocate_markdown_for_document(
            &source_root,
            &source_document,
            &target_root,
            &target_document,
            source,
        )
        .unwrap();

        let destination_source = rewritten
            .strip_prefix("![图表](../assets/images/")
            .and_then(|value| value.strip_suffix(')'))
            .unwrap();
        let destination_source = percent_decode_utf8(destination_source).unwrap();
        let destination = target_root
            .join("assets")
            .join("images")
            .join(destination_source);
        assert!(destination.is_file());
        assert_eq!(fs::read(destination).unwrap(), PNG_BYTES);
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn refuses_to_copy_invalid_assets_across_workspaces() {
        let base = test_directory("image-relocate-invalid");
        let source_root = base.join("source");
        let target_root = base.join("target");
        let source_images = source_root.join("assets").join("images");
        fs::create_dir_all(&source_images).unwrap();
        fs::create_dir_all(&target_root).unwrap();
        fs::write(source_images.join("fake.png"), b"not an image").unwrap();
        let source_root = source_root.canonicalize().unwrap();
        let target_root = target_root.canonicalize().unwrap();
        let source_document = source_root.join("draft.md");
        let target_document = target_root.join("saved.md");
        let markdown = "![Fake](assets/images/fake.png)";

        let rewritten = relocate_markdown_for_document(
            &source_root,
            &source_document,
            &target_root,
            &target_document,
            markdown,
        )
        .unwrap();

        assert_eq!(rewritten, markdown);
        assert!(!target_root.join("assets").exists());
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn resolves_only_relative_restricted_asset_references() {
        let root = Path::new("/tmp/workspace");
        let document = Path::new("/tmp/workspace/notes/draft.md");

        assert_eq!(
            resolve_workspace_image_reference(root, document, "../assets/images/demo.png")
                .unwrap()
                .0,
            "assets/images/demo.png"
        );
        for source in [
            "https://example.com/demo.png",
            "/assets/images/demo.png",
            "../private.png",
            "../assets/images/../secret.png",
            "../assets/images/%2e%2e/secret.png",
        ] {
            assert!(
                resolve_workspace_image_reference(root, document, source).is_none(),
                "{source}"
            );
        }
    }
}
