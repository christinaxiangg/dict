#!/usr/bin/env python3
"""生成单字 JSON 初稿（draft）。

用法：
  python scripts/generate.py [--dry-run] [--char 行]

- 读取 data/authoring/seed.yaml 中人工撰写的稿件，自动注音、生成 draft。
- 为其余一级字生成占位 draft，保证 3500 字目录完整。
- 绝不覆盖 checked / published 状态的条目。
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path
from typing import Any

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    AUTHORING_DIR,
    CHARS_DIR,
    SOURCE_DIR,
    char_filename,
    dump_json,
    ensure_utf8_stdout,
    load_catalog,
    load_json,
    write_if_changed,
)
from pinyin_util import annotate_with_overrides, clean, is_valid_syllable, to_numeric  # noqa: E402

TEMPLATE = """# 单字初稿模板（复制到 data/authoring/seed.yaml 或自己的稿件文件）
# 规则提醒：
# - 每个读音单独成组，只收常用读音，多音字不合并。
# - 释义原创、陈述句收尾、不超过 25 字、不出现本字；按常用度排序。
# - 词语 2–4 个，含本字且读音与本组一致，优先双音节。
# - 例句 1–2 句，不超过 15 字，含本字，场景不重复，避免疑问句、感叹句和敏感话题。
# - 词语和例句尽量只用本级及以下字，最多超出 2 个字。
# - 拼音由 generate.py 自动标注（含“一”“不”变调、常见轻声词）；
#   个别语境读错时，可把条目写成 {t: 文本, py: [逐字拼音, 标点用 null]} 或加 overrides。
# - 审核字段由 scripts/review.py 写入，请不要在初稿中填写。
- char: 行
  notes: 多音字，hàng 音仅书面语，暂未收。
  readings:
    - pinyin: xíng
      meanings:
        - 走路。
      words:
        - 步行
        - 行走
      sentences:
        - 我们步行回家。
    - pinyin: háng
      meanings:
        - 排成的一列。
      words:
        - 银行
        - 一行
      sentences:
        - 银行旁边有一家商店。
"""


def text_item(raw: Any, problems: list[str], where: str) -> dict[str, Any]:
    if isinstance(raw, str):
        t = raw.strip()
        if not t:
            problems.append(f"{where}: 文本为空")
        return {"t": t, "py": annotate_with_overrides(t)}
    if isinstance(raw, dict):
        t = str(raw.get("t", "")).strip()
        if not t:
            problems.append(f"{where}: 文本为空")
        if "py" in raw and raw["py"] is not None:
            py = list(raw["py"])
            if len(py) != len(t):
                problems.append(f"{where}: 显式拼音长度 {len(py)} 与文本长度 {len(t)} 不一致")
        else:
            py = annotate_with_overrides(t, raw.get("overrides"))
        return {"t": t, "py": py}
    problems.append(f"{where}: 无法识别的条目类型 {type(raw).__name__}")
    return {"t": str(raw), "py": []}


def build_reading(raw: dict[str, Any], char: str, problems: list[str]) -> dict[str, Any]:
    pinyin = clean(str(raw.get("pinyin", "")))
    where = f"{char} [{pinyin or '?'}]"
    if not pinyin or not is_valid_syllable(pinyin):
        problems.append(f"{where}: 读音不是合法音节")
    reading: dict[str, Any] = {
        "pinyin": pinyin,
        "audio": to_numeric(pinyin) if pinyin else "",
        "meanings": [text_item(x, problems, f"{where} 释义") for x in raw.get("meanings", [])],
        "words": [text_item(x, problems, f"{where} 词语") for x in raw.get("words", [])],
        "sentences": [text_item(x, problems, f"{where} 例句") for x in raw.get("sentences", [])],
    }
    return reading


def build_authored(item: dict[str, Any], catalog_by_char: dict[str, dict], problems: list[str]) -> dict[str, Any]:
    char = str(item["char"]).strip()
    if len(char) != 1:
        raise ValueError(f"char 必须是单个汉字：{char!r}")
    if char not in catalog_by_char:
        raise ValueError(f"{char} 不在《通用规范汉字表》一级字表中")
    basic = catalog_by_char[char]
    readings_raw = item.get("readings") or []
    if not readings_raw:
        problems.append(f"{char}: 缺少 readings")
    readings = [build_reading(r, char, problems) for r in readings_raw]
    data: dict[str, Any] = {
        "char": char,
        "level": basic["level"],
        "radical": basic["radical"],
        "strokes": basic["strokes"],
        "readings": readings,
        "image": None,
        "status": "draft",
        "source": {
            "meanings": "原创",
            "sentences": "原创",
            "words": "原创",
            "audio": "Edge TTS 演示音频",
        },
    }
    if item.get("notes"):
        data["notes"] = str(item["notes"])
    if item.get("variants"):
        data["variants"] = list(item["variants"])
    if item.get("related"):
        data["related"] = list(item["related"])
    return data


def build_placeholder(basic: dict[str, Any]) -> dict[str, Any]:
    first = basic["pinyin"][0] if basic["pinyin"] else "a"
    return {
        "char": basic["char"],
        "level": basic["level"],
        "radical": basic["radical"],
        "strokes": basic["strokes"],
        "readings": [
            {
                "pinyin": first,
                "audio": to_numeric(first),
                "meanings": [],
                "words": [],
                "sentences": [],
            }
        ],
        "image": None,
        "status": "draft",
        "notes": "占位初稿：尚未撰写释义、词语和例句，请先补充稿件再送审。",
    }


def comparable(data: dict[str, Any]) -> str:
    copy = dict(data)
    copy.pop("updatedAt", None)
    copy.pop("reviewedBy", None)
    copy.pop("reviewedAt", None)
    return json.dumps(copy, ensure_ascii=False, sort_keys=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="生成单字 JSON 初稿")
    parser.add_argument("--dry-run", action="store_true", help="只预览，不写入")
    parser.add_argument("--char", action="append", help="只生成指定汉字（可重复）")
    args = parser.parse_args()
    ensure_utf8_stdout()

    catalog = load_catalog()
    catalog_by_char = {entry["char"]: entry for entry in catalog["chars"]}
    today = date.today().isoformat()

    template_path = AUTHORING_DIR / "template.yaml"
    if write_if_changed(template_path, TEMPLATE, args.dry_run):
        print(("将更新 " if args.dry_run else "已写入 ") + "data/authoring/template.yaml")

    sources = sorted(p for p in AUTHORING_DIR.glob("*.yaml") if p.name != "template.yaml")
    authored: dict[str, dict[str, Any]] = {}
    problems: list[str] = []
    for path in sources:
        items = yaml.safe_load(path.read_text(encoding="utf-8")) or []
        if not isinstance(items, list):
            raise SystemExit(f"{path} 顶层应为列表")
        for item in items:
            char = str(item.get("char", "")).strip()
            if char in authored:
                raise SystemExit(f"重复的稿件：{char}（{path.name}）")
            try:
                authored[char] = build_authored(item, catalog_by_char, problems)
            except ValueError as exc:
                problems.append(f"{path.name}: {exc}")

    if args.char:
        wanted = set(args.char)
        authored = {c: v for c, v in authored.items() if c in wanted}

    created = updated = unchanged = skipped_locked = 0
    for char, data in authored.items():
        path = CHARS_DIR / char_filename(char)
        existing = load_json(path) if path.exists() else None
        if existing and existing.get("status") in {"checked", "published"}:
            skipped_locked += 1
            if comparable(existing) != comparable(data):
                print(f"保留 {char}：状态为 {existing['status']}，generate.py 不覆盖已审核条目")
            continue
        if existing and comparable(existing) == comparable(data):
            unchanged += 1
            continue
        if existing:
            data["updatedAt"] = today
        if write_if_changed(path, dump_json(data), args.dry_run):
            updated += 1
        else:
            unchanged += 1

    # 为还没有稿件的字补齐占位初稿
    for basic in catalog["chars"]:
        char = basic["char"]
        if args.char and char not in set(args.char):
            continue
        path = CHARS_DIR / char_filename(char)
        if path.exists():
            continue
        placeholder = build_placeholder(basic)
        if write_if_changed(path, dump_json(placeholder), args.dry_run):
            created += 1

    print("")
    print(f"稿件 {len(authored)} 字；新增占位 {created}；更新 {updated}；无变化 {unchanged}；保留已审核 {skipped_locked}。")
    if args.dry_run:
        print("[dry-run] 未写入任何文件。")
    if problems:
        print("")
        print("生成时发现的问题：")
        for p in problems:
            print(" - " + p)
        raise SystemExit(2)


if __name__ == "__main__":
    main()
