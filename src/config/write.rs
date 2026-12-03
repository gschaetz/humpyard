//! Replaces the configuration file atomically, and only if it is still the text that was checked (ADR 0042).
//!
//! This is the one place the gateway writes its own configuration file while serving (invariant 28). The caller has
//! already validated the new text with the reload path; this module only makes the replacement safe: a flushed
//! temporary file in the same directory, a second look at the target, and one rename.

use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

/// Why the file was not replaced. Nothing here carries any text of the file.
#[derive(Debug, PartialEq, Eq)]
pub enum WriteError {
    /// The file no longer holds the text that was checked; nothing was replaced.
    Changed,
    /// The file or its directory cannot be written or renamed over (a read-only mount, a single-file mount, no
    /// permission). The reason is the operating system's error kind.
    ReadOnly(String),
    /// Any other failure (a full disk, the file vanished).
    Io(String),
}

/// Replaces the file at `path` with `new_text` if it still holds exactly `expected`. A symbolic link is followed and
/// kept: the file it points to is replaced. The new file has the old file's permission bits; its owner is the
/// gateway's user. The temporary file never survives, whatever the outcome.
///
/// # Errors
/// [`WriteError::Changed`] when the file differs from `expected`, [`WriteError::ReadOnly`] when the file system
/// refuses the replacement, [`WriteError::Io`] otherwise. In every case the file is as it was.
pub fn replace(path: &Path, expected: &str, new_text: &str) -> Result<(), WriteError> {
    let target = fs::canonicalize(path).map_err(|e| classify(&e))?;
    let mode = fs::metadata(&target)
        .map_err(|e| classify(&e))?
        .permissions()
        .mode()
        & 0o7777;
    let directory = target
        .parent()
        .ok_or_else(|| WriteError::Io("the file has no directory".into()))?;
    let temporary = temporary_beside(&target);

    let outcome = stage(&temporary, mode, new_text)
        .and_then(|()| unchanged(&target, expected))
        .and_then(|()| fs::rename(&temporary, &target).map_err(|e| classify(&e)));
    if outcome.is_err() {
        let _ = fs::remove_file(&temporary);
        return outcome;
    }
    // Make the rename itself durable. The file is already replaced, so a failure here is not a failed write.
    if let Ok(dir) = fs::File::open(directory) {
        let _ = dir.sync_all();
    }
    Ok(())
}

/// A name no other writer uses: beside the target, hidden, unique to this process and call.
fn temporary_beside(target: &Path) -> PathBuf {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    target.with_file_name(format!(
        ".{name}.humpyard-write-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ))
}

/// Creates the temporary file (never over an existing one), gives it the target's mode, writes and flushes it.
fn stage(temporary: &Path, mode: u32, text: &str) -> Result<(), WriteError> {
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(mode)
        .open(temporary)
        .map_err(|e| classify(&e))?;
    // The process's umask may have narrowed the mode at creation.
    file.set_permissions(fs::Permissions::from_mode(mode))
        .map_err(|e| classify(&e))?;
    file.write_all(text.as_bytes()).map_err(|e| classify(&e))?;
    file.sync_all().map_err(|e| classify(&e))
}

fn unchanged(target: &Path, expected: &str) -> Result<(), WriteError> {
    match fs::read_to_string(target) {
        Ok(now) if now == expected => Ok(()),
        Ok(_) => Err(WriteError::Changed),
        Err(e) => Err(classify(&e)),
    }
}

fn classify(error: &std::io::Error) -> WriteError {
    match error.kind() {
        ErrorKind::PermissionDenied
        | ErrorKind::ReadOnlyFilesystem
        | ErrorKind::ResourceBusy
        | ErrorKind::CrossesDevices => WriteError::ReadOnly(error.kind().to_string()),
        kind => WriteError::Io(kind.to_string()),
    }
}
