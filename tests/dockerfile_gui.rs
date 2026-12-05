//! The container image builds the admin GUI in its own stage from files the Dockerfile names one by one. A file the build reads
//! but the Dockerfile does not copy is simply absent from the image (the favicon in `ui/public/` was, in 0.38.1: the header
//! badge, which Vite emits from `ui/src`, was there and the favicon was not). This test fails when `ui/` has an entry the
//! Dockerfile neither copies nor knows to be unneeded, so the next one is a decision made here, not a surprise in production.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // integration tests fail loudly on purpose

use std::fs;
use std::path::Path;

/// What the GUI build reads, which the Dockerfile must `COPY` (as `ui/<name>`).
const BUILD_INPUTS: [&str; 6] = [
    "index.html",
    "tsconfig.json",
    "vite.config.ts",
    "scripts",
    "src",
    "public",
];
/// Copied by a different line (`ui/package.json ui/package-lock.json`) or not part of the build.
const NOT_BUILD_INPUTS: [&str; 6] = [
    "package.json",
    "package-lock.json",
    "eslint.config.js",
    "lint",
    "node_modules",
    "dist",
];

#[test]
fn every_file_the_gui_build_reads_is_copied_into_the_image() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let dockerfile = fs::read_to_string(root.join("Dockerfile")).unwrap();
    for name in BUILD_INPUTS {
        assert!(
            !root.join("ui").join(name).exists()
                || dockerfile.contains(&format!("COPY ui/{name} "))
                || dockerfile.contains(&format!(" ui/{name} ")),
            "the Dockerfile does not copy `ui/{name}` into the GUI stage, so the image's page would lack it"
        );
    }
    let mut unknown = Vec::new();
    for entry in fs::read_dir(root.join("ui")).unwrap() {
        let name = entry.unwrap().file_name().to_string_lossy().into_owned();
        if !BUILD_INPUTS.contains(&name.as_str()) && !NOT_BUILD_INPUTS.contains(&name.as_str()) {
            unknown.push(name);
        }
    }
    assert!(
        unknown.is_empty(),
        "`ui/` has entries the Dockerfile test does not know: {unknown:?}. If the GUI build reads one, COPY it in the Dockerfile's \
         `gui` stage and list it in BUILD_INPUTS; if not, list it in NOT_BUILD_INPUTS"
    );
}
