"""公共工具：路径、读写与基础数据加载。"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
SOURCE_DIR = DATA_DIR / "source"
RAW_DIR = SOURCE_DIR / "raw"
CHARS_DIR = DATA_DIR / "chars"
AUTHORING_DIR = DATA_DIR / "authoring"
SCHEMA_DIR = DATA_DIR / "schema"
REPORTS_DIR = ROOT / "reports"
WEB_DIR = ROOT / "web"
PUBLIC_DIR = WEB_DIR / "public"
PUBLIC_DATA_DIR = PUBLIC_DIR / "data"
STROKES_DIR = PUBLIC_DIR / "strokes"
AUDIO_DIR = PUBLIC_DIR / "audio"

LEVEL_ORDER = {"1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "ext": 7}
VALID_LEVELS = set(LEVEL_ORDER)
STATUSES = ("draft", "checked", "published")


def load_json(path: Path) -> Any:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def dump_json(obj: Any) -> str:
    """稳定的 JSON 序列化：中文不转义、两格缩进、末尾换行。"""
    return json.dumps(obj, ensure_ascii=False, indent=2) + "\n"


def write_if_changed(path: Path, content: str, dry_run: bool = False) -> bool:
    """仅当内容变化时写入，返回是否发生变化。"""
    old = path.read_text(encoding="utf-8") if path.exists() else None
    if old == content:
        return False
    if not dry_run:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
    return True


def char_filename(char: str) -> str:
    return f"{ord(char):04x}.json"


def load_catalog() -> dict[str, Any]:
    return load_json(SOURCE_DIR / "catalog.json")


def load_char_files() -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    if not CHARS_DIR.exists():
        return result
    for path in sorted(CHARS_DIR.glob("*.json")):
        item = load_json(path)
        result[item["char"]] = item
    return result


def level_sort_key(level: str) -> int:
    return LEVEL_ORDER.get(str(level), 7)


def ensure_utf8_stdout() -> None:
    """Windows 控制台默认编码可能不是 UTF-8。"""
    if os.name == "nt":
        try:
            import sys

            sys.stdout.reconfigure(encoding="utf-8")
            sys.stderr.reconfigure(encoding="utf-8")
        except Exception:
            pass
