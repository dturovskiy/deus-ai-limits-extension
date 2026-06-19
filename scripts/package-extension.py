#!/usr/bin/env python3
from __future__ import annotations

import json
import os
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
version = manifest["version"]

dist = ROOT / "dist"
dist.mkdir(exist_ok=True)

package_path = dist / f"deus-ai-limits-extension-v{version}.zip"

include_files = [
    "manifest.json",
    "background.js",
    "popup.html",
    "popup.css",
    "popup.js",
    "options.html",
    "options.css",
    "options.js",
]

include_dirs = ["icons"]

with ZipFile(package_path, "w", ZIP_DEFLATED) as z:
    for rel in include_files:
        path = ROOT / rel
        if not path.exists():
            raise SystemExit(f"Missing required file: {rel}")
        z.write(path, rel)

    for rel_dir in include_dirs:
        base = ROOT / rel_dir
        if not base.exists():
            raise SystemExit(f"Missing required directory: {rel_dir}")
        for path in sorted(base.rglob("*")):
            if path.is_file():
                z.write(path, path.relative_to(ROOT).as_posix())

print(package_path)
