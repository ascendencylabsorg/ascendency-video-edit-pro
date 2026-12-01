use sha2::{Digest, Sha256};
use std::{fs, path::Path};

fn hash_tree(root: &Path, path: &Path, hash: &mut Sha256) {
    let mut entries: Vec<_> = fs::read_dir(path)
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    entries.sort();
    for entry in entries {
        if entry.file_name().unwrap() == "pkg" || entry.file_name().unwrap() == "target" {
            continue;
        }
        if entry.is_dir() {
            hash_tree(root, &entry, hash);
        } else {
            hash_file(root, &entry, hash);
        }
    }
}

fn hash_file(root: &Path, path: &Path, hash: &mut Sha256) {
    println!("cargo:rerun-if-changed={}", path.display());
    let name = path.strip_prefix(root).unwrap().to_str().unwrap();
    let bytes = fs::read(path).unwrap();
    hash.update((name.len() as u64).to_le_bytes());
    hash.update(name.as_bytes());
    hash.update((bytes.len() as u64).to_le_bytes());
    hash.update(bytes);
}

fn main() {
    let manifest = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    let root = Path::new(&manifest).parent().unwrap().parent().unwrap();
    let mut hash = Sha256::new();
    // Directory watches also invalidate the build when a new source file is added.
    println!("cargo:rerun-if-changed={}", root.join("rust").display());
    hash_tree(root, &root.join("rust"), &mut hash);
    for file in [
        "Cargo.toml",
        "Cargo.lock",
        "docs/engineering/contracts/colour-grade-v1.md",
        "docs/engineering/contracts/colour-grade-v1.golden.json",
    ] {
        hash_file(root, &root.join(file), &mut hash);
    }
    println!(
        "cargo:rustc-env=RENDERER_SOURCE_DIGEST=sha256:{:x}",
        hash.finalize()
    );
}
