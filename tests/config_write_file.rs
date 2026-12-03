//! The file writer (`config::write`, ADR 0042): atomic, conditional, and clean after every outcome.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // integration tests fail loudly on purpose

mod common;

use std::fs;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::{Path, PathBuf};

use humpyard::config::write::{WriteError, replace};

fn dir(name: &str) -> PathBuf {
    let dir = common::scratch().join(format!("cw-{name}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn names(dir: &Path) -> Vec<String> {
    let mut found: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    found.sort();
    found
}

#[test]
fn a_replacement_swaps_the_text_keeps_the_mode_and_leaves_no_other_file() {
    let dir = dir("ok");
    let file = dir.join("humpyard.toml");
    fs::write(&file, "# one\nlisten = \"a\"\n").unwrap();
    fs::set_permissions(&file, fs::Permissions::from_mode(0o640)).unwrap();
    replace(&file, "# one\nlisten = \"a\"\n", "# one\nlisten = \"b\"\n").unwrap();
    assert_eq!(
        fs::read_to_string(&file).unwrap(),
        "# one\nlisten = \"b\"\n"
    );
    assert_eq!(
        fs::metadata(&file).unwrap().permissions().mode() & 0o7777,
        0o640
    );
    assert_eq!(names(&dir), ["humpyard.toml"]);
}

#[test]
fn a_file_that_changed_after_the_check_is_left_as_the_other_writer_made_it() {
    let dir = dir("changed");
    let file = dir.join("humpyard.toml");
    fs::write(&file, "theirs\n").unwrap();
    assert_eq!(replace(&file, "mine\n", "new\n"), Err(WriteError::Changed));
    assert_eq!(fs::read_to_string(&file).unwrap(), "theirs\n");
    assert_eq!(names(&dir), ["humpyard.toml"]);
}

#[test]
fn a_symbolic_link_is_followed_and_kept() {
    let dir = dir("link");
    let real = dir.join("real");
    fs::create_dir_all(&real).unwrap();
    let target = real.join("humpyard.toml");
    fs::write(&target, "a\n").unwrap();
    let link = dir.join("humpyard.toml");
    symlink(&target, &link).unwrap();
    replace(&link, "a\n", "b\n").unwrap();
    assert!(
        fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink()
    );
    assert_eq!(fs::read_to_string(&target).unwrap(), "b\n");
    assert_eq!(names(&real), ["humpyard.toml"]);
    assert_eq!(names(&dir), ["humpyard.toml", "real"]);
}

#[test]
fn a_directory_that_cannot_be_written_leaves_the_file_alone_and_says_read_only() {
    let dir = dir("readonly");
    let file = dir.join("humpyard.toml");
    fs::write(&file, "a\n").unwrap();
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o555)).unwrap();
    let outcome = replace(&file, "a\n", "b\n");
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
    // A superuser can write anywhere, which says nothing about this module.
    if !matches!(outcome, Ok(())) {
        assert!(
            matches!(outcome, Err(WriteError::ReadOnly(_))),
            "{outcome:?}"
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), "a\n");
    }
    assert!(names(&dir).iter().all(|n| !n.contains("humpyard-write")));
}

#[test]
fn a_missing_file_is_an_error_and_creates_nothing() {
    let dir = dir("missing");
    let outcome = replace(&dir.join("absent.toml"), "a\n", "b\n");
    assert!(matches!(outcome, Err(WriteError::Io(_))), "{outcome:?}");
    assert_eq!(names(&dir), Vec::<String>::new());
}
