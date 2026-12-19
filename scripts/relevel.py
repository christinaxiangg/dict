#!/usr/bin/env python3
"""按学习顺序重新划分字表等级：1–6 级各 300 字，其余为 ext。

排序依据（综合分，越高越靠前）：
  1. 基础字库 frequency 层级：0（最常用 500）> 1 > 2 > 3
  2. HSK 2025 认读字表级别：1–6 优先，7–9/大纲外靠后（保留为 hskBand 元数据）
  3. 真实语料字频：Tatoeba + Zhongdex + HSK 例句
  4. 笔画数：同分时笔画少者优先
  5. 部件价值：作为其它一级字构成部件的字数（makemeahanzi 分解数据，含部首变体归一）

用法：
  python scripts/relevel.py [--dry-run]
"""
from __future__ import annotations

import argparse
import bz2
import json
import math
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

from opencc import OpenCC

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    CHARS_DIR,
    LEVEL_ORDER,
    RAW_DIR,
    SOURCE_DIR,
    char_filename,
    dump_json,
    ensure_utf8_stdout,
    load_catalog,
    write_if_changed,
)

UPSTREAM = RAW_DIR / "upstream"
# 部首/部件变体统一到常用字，便于统计“作为其它字部件”的价值
COMPONENT_VARIANTS = {
    "爫": "爪", "扌": "手", "氵": "水", "亻": "人", "讠": "言", "钅": "金",
    "纟": "糸", "衤": "衣", "礻": "示", "忄": "心", "犭": "犬", "艹": "艸",
    "辶": "辵", "阝": "阜", "刂": "刀", "宀": "宀", "冫": "冫", "冖": "冖",
}
IDS_OPERATORS = set("⿰⿱⿲⿳⿴⿵⿶⿷⿸⿹⿺⿻？")
PER_LEVEL = 300
LEVELS = ["1", "2", "3", "4", "5", "6"]
TOTAL_LEVEL_CHARS = PER_LEVEL * len(LEVELS)


def load_base() -> dict[str, dict]:
    out: dict[str, dict] = {}
    for line in (RAW_DIR / "char_base.json").read_text(encoding="utf-8").splitlines():
        line = line.strip().rstrip(",")
        if line:
            obj = json.loads(line)
            out[obj["char"]] = obj
    return out


def load_components(chars: set[str]) -> dict[str, int]:
    """统计每个字作为其它一级字构成部件的次数（递归部件）。"""
    counts: dict[str, set[str]] = defaultdict(set)
    path = UPSTREAM / "makemeahanzi_dictionary.txt"
    if not path.exists():
        return {}
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            continue
        char = item.get("character", "")
        if char not in chars:
            continue
        for part in str(item.get("decomposition", "")):
            if part in IDS_OPERATORS or not ("\u4e00" <= part <= "\u9fff"):
                continue
            part = COMPONENT_VARIANTS.get(part, part)
            if part in chars and part != char:
                counts[part].add(char)
    return {char: len(owners) for char, owners in counts.items()}


def corpus_frequency(chars: set[str]) -> dict[str, int]:
    freq: dict[str, int] = defaultdict(int)
    converter = OpenCC("t2s")

    with bz2.open(UPSTREAM / "cmn_sentences.tsv.bz2", "rt", encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 3:
                continue
            for ch in converter.convert(parts[2]):
                if ch in chars:
                    freq[ch] += 1

    for line in (UPSTREAM / "zhongdex_sentences.jsonl").read_text(encoding="utf-8").splitlines():
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            continue
        for ch in converter.convert(str(item.get("hanzi", ""))):
            if ch in chars:
                freq[ch] += 1

    for word in json.loads((UPSTREAM / "hsk3_words.json").read_text(encoding="utf-8")):
        for ch in str(word.get("example_zh", "")):
            if ch in chars:
                freq[ch] += 1
    return dict(freq)


def band_rank(entry: dict) -> int:
    band = str(entry.get("hskBand") or "")
    return int(band) if band in {"1", "2", "3", "4", "5", "6"} else 7


def score(entry: dict, base: dict, freq: dict[str, int], components: dict[str, int]) -> float:
    char = entry["char"]
    tier = int(base[char].get("frequency", 3))
    strokes = int(entry.get("strokes", 12))
    value = (
        (4 - tier) * 10000
        + (8 - band_rank(entry)) * 500
        + math.log1p(freq.get(char, 0)) * 100
        + max(0, 30 - strokes) * 20
    )
    # 低笔画常用字适合尽早学习
    if strokes <= 7 and tier <= 1:
        value += (8 - strokes) * 220
    # 作为其它字的构成部件有长期收益，统一按部件覆盖字数加分
    value += math.log1p(components.get(char, 0)) * 1500
    return value


def assign_levels(catalog: dict, base: dict, freq: dict[str, int], components: dict[str, int]) -> dict[str, str]:
    ranked = sorted(
        catalog["chars"],
        key=lambda c: (-score(c, base, freq, components), c["char"]),
    )
    out: dict[str, str] = {}
    for index, entry in enumerate(ranked[:TOTAL_LEVEL_CHARS]):
        out[entry["char"]] = LEVELS[index // PER_LEVEL]
    for entry in ranked[TOTAL_LEVEL_CHARS:]:
        out[entry["char"]] = "ext"
    return out


def write_learning_levels(levels: dict[str, str], dry_run: bool) -> bool:
    payload = {
        "source": "字频层级（mapull/chinese-dictionary）+ HSK 2025 认读字表 + Tatoeba/Zhongdex/HSK 例句字频 + 笔画数",
        "note": "学习顺序等级；1–6 级各 300 字，其余 1700 字为 ext。原 HSK 级别保留在 catalog.json 的 hskBand 字段。",
        "generatedAt": date.today().isoformat(),
        "perLevel": PER_LEVEL,
        "total": len(levels),
        "charLevel": dict(sorted(levels.items(), key=lambda kv: (LEVEL_ORDER[kv[1]], kv[0]))),
        "levels": {
            level: [c for c in sorted(levels, key=lambda x: (LEVEL_ORDER[levels[x]], x)) if levels[c] == level]
            for level in LEVELS + ["ext"]
        },
    }
    return write_if_changed(SOURCE_DIR / "learning-levels.json", dump_json(payload), dry_run)


def append_decision(levels: dict[str, str], dry_run: bool) -> None:
    path = SOURCE_DIR / "level-decisions.md"
    old = path.read_text(encoding="utf-8") if path.exists() else ""
    marker = "## 学习顺序分级（relevel.py）"
    body = [
        marker,
        "",
        "原分级直接采用 HSK 2025 认读字表级别，各级字数不均，也不完全按常用度和笔画排序。",
        f"现改为学习顺序分级：综合字频层级、HSK 级别、真实语料字频与笔画数排序，前 {TOTAL_LEVEL_CHARS} 字分为 6 级，每级 {PER_LEVEL} 字，其余 {len(levels) - TOTAL_LEVEL_CHARS} 字为 ext。",
        "原 HSK 级别保留在 `catalog.json` 的 `hskBand` 字段与 `hsk-levels.json` 中，便于对照考试大纲。",
        "",
        "| 级别 | 字数 |",
        "| --- | --- |",
    ]
    counts = Counter(levels.values())
    for level in LEVELS + ["ext"]:
        body.append(f"| {level} | {counts[level]} |")
    body.append("")
    text = old if marker in old else old.rstrip() + "\n\n" + "\n".join(body)
    write_if_changed(path, text, dry_run)


def main() -> None:
    parser = argparse.ArgumentParser(description="按学习顺序重新划分 3500 字等级")
    parser.add_argument("--dry-run", action="store_true", help="只预览变更")
    args = parser.parse_args()
    ensure_utf8_stdout()

    catalog = load_catalog()
    all_chars = {c["char"] for c in catalog["chars"]}
    base = load_base()
    missing = [c for c in all_chars if c not in base]
    if missing:
        raise SystemExit(f"基础字库缺少：{''.join(missing[:20])}")

    freq = corpus_frequency(all_chars)
    components = load_components(all_chars)
    levels = assign_levels(catalog, base, freq, components)

    catalog_changed = False
    for entry in catalog["chars"]:
        new_level = levels[entry["char"]]
        if entry.get("level") != new_level:
            entry["level"] = new_level
            entry["levelOrder"] = LEVEL_ORDER[new_level]
            catalog_changed = True
    catalog_file = SOURCE_DIR / "catalog.json"
    if catalog_changed:
        write_if_changed(catalog_file, dump_json(catalog), args.dry_run)
        print(("将更新 " if args.dry_run else "已更新 ") + "data/source/catalog.json")

    write_learning_levels(levels, args.dry_run)
    append_decision(levels, args.dry_run)

    char_updated = 0
    for char, new_level in levels.items():
        path = CHARS_DIR / char_filename(char)
        if not path.exists():
            continue
        raw = json.loads(path.read_text(encoding="utf-8"))
        if raw.get("level") != new_level:
            raw["level"] = new_level
            if write_if_changed(path, dump_json(raw), args.dry_run):
                char_updated += 1

    counts = Counter(levels.values())
    print("等级分布：" + "，".join(f"{lv}={counts[lv]}" for lv in LEVELS + ["ext"]))
    print(f"单字文件等级变更：{char_updated}。")
    if args.dry_run:
        print("[dry-run] 未写入任何文件。")


if __name__ == "__main__":
    main()
