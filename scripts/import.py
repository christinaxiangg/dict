#!/usr/bin/env python3
"""导入字表、分级、部首、词汇，生成 data/source/*.json。

用法：
  python scripts/import.py [--dry-run] [--refresh]

- 幂等：重复运行不产生差异。
- --refresh：先从上游重新下载原始文件。
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import urllib.request
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    LEVEL_ORDER,
    RAW_DIR,
    SOURCE_DIR,
    dump_json,
    ensure_utf8_stdout,
    write_if_changed,
)
from pinyin_util import clean, to_numeric  # noqa: E402

UPSTREAM = {
    "level-1.txt": "https://raw.githubusercontent.com/shengdoushi/common-standard-chinese-characters-table/master/level-1.txt",
    "characters.csv": "https://github.com/ofou/hsk/releases/latest/download/characters.csv",
    "vocabulary.csv": "https://github.com/ofou/hsk/releases/latest/download/vocabulary.csv",
    "char_base.json": "https://raw.githubusercontent.com/mapull/chinese-dictionary/main/character/char_base.json",
}

HSK_BAND_TO_LEVEL = {
    "一级": "1",
    "二级": "2",
    "三级": "3",
    "四级": "4",
    "五级": "5",
    "六级": "6",
    "七-九级": "7-9",
}
LEVEL_LABELS = {
    "1": "一级",
    "2": "二级",
    "3": "三级",
    "4": "四级",
    "5": "五级",
    "6": "六级",
    "ext": "扩展",
}
# 部首人工修订：行 既属“行”部，也属“彳”部；按验收要求归入“彳”部。
RADICAL_OVERRIDES = {"行": "彳"}


def refresh_raw() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for name, url in UPSTREAM.items():
        target = RAW_DIR / name
        print(f"下载 {name} …")
        req = urllib.request.Request(url, headers={"User-Agent": "dict-import/1.0"})
        with urllib.request.urlopen(req, timeout=90) as resp:
            target.write_bytes(resp.read())


def read_level1(raw: Path) -> list[str]:
    text = raw.read_text(encoding="utf-8-sig")
    chars = [c for c in text.split() if len(c) == 1]
    seen: set[str] = set()
    result: list[str] = []
    for c in chars:
        if c not in seen:
            seen.add(c)
            result.append(c)
    if len(result) != 3500:
        raise SystemExit(f"一级字表应为 3500 字，实际 {len(result)} 字")
    return result


def read_base(raw: Path) -> dict[str, dict]:
    result: dict[str, dict] = {}
    for line in raw.read_text(encoding="utf-8").splitlines():
        line = line.strip().rstrip(",")
        if not line:
            continue
        obj = json.loads(line)
        obj["pinyin"] = [clean(p) for p in obj.get("pinyin", []) if clean(p)]
        result[obj["char"]] = obj
    return result


def read_csv(raw: Path) -> list[dict[str, str]]:
    with open(raw, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def build_syllables() -> list[str]:
    from pypinyin.constants import PINYIN_DICT

    from pinyin_util import strip_tone

    values: set[str] = set()
    for raw in PINYIN_DICT.values():
        for item in raw.split(","):
            item = clean(item)
            if item:
                values.add(item)
    # 轻声不标调：每个带调音节都允许对应的轻声形式（如 ge、xi、sheng、zi）
    values |= {strip_tone(v) for v in list(values)}
    # 补充数字调与常见儿化音，验收脚本会再核对
    extra = {"ê", "m", "n", "ng", "hm", "hng", "r"}
    return sorted(values | extra)


def main() -> None:
    parser = argparse.ArgumentParser(description="导入基础字表与分级数据")
    parser.add_argument("--dry-run", action="store_true", help="只预览变更，不写入文件")
    parser.add_argument("--refresh", action="store_true", help="重新下载上游原始文件")
    args = parser.parse_args()
    ensure_utf8_stdout()

    if args.refresh:
        refresh_raw()

    needed = ["level-1.txt", "characters.csv", "vocabulary.csv", "char_base.json"]
    for name in needed:
        if not (RAW_DIR / name).exists():
            raise SystemExit(f"缺少 {RAW_DIR / name}，请先运行 python scripts/import.py --refresh")

    level1 = read_level1(RAW_DIR / "level-1.txt")
    level1_set = set(level1)
    base = read_base(RAW_DIR / "char_base.json")
    hsk_rows = read_csv(RAW_DIR / "characters.csv")
    vocab_rows = read_csv(RAW_DIR / "vocabulary.csv")

    missing_base = [c for c in level1 if c not in base]
    if missing_base:
        raise SystemExit(f"基础字库缺少一级字：{''.join(missing_base[:20])}")

    # 1) HSK 分级
    hsk_band: dict[str, str] = {}
    for row in hsk_rows:
        char = row["Character"].strip()
        band = HSK_BAND_TO_LEVEL.get(row["Level"].strip())
        if band is None:
            raise SystemExit(f"未知 HSK 级别：{row['Level']}")
        hsk_band[char] = band

    outside = sorted(c for c in hsk_band if c not in level1_set)
    char_band: dict[str, str | None] = {c: hsk_band.get(c) for c in level1}
    char_level: dict[str, str] = {}
    for c in level1:
        band = char_band[c]
        if band in {"1", "2", "3", "4", "5", "6"}:
            char_level[c] = band
        else:
            char_level[c] = "ext"

    bands = ["1", "2", "3", "4", "5", "6", "7-9"]
    levels_out: dict[str, dict] = {}
    cumulative = 0
    for band in bands:
        chars = [c for c in level1 if char_band[c] == band]
        cumulative += len(chars)
        is_ext = band == "7-9"
        levels_out[band] = {
            "band": band,
            "level": "ext" if is_ext else band,
            "label": "七至九级" if is_ext else LEVEL_LABELS[band],
            "chars": chars,
            "count": len(chars),
            "cumulative": cumulative,
        }
    outside_hsk = [c for c in level1 if char_band[c] is None]
    levels_out["ext"] = {
        "band": None,
        "level": "ext",
        "label": "扩展",
        "chars": [c for c in level1 if char_level[c] == "ext"],
        "count": len(outside_hsk) + len(levels_out["7-9"]["chars"]),
        "hsk79Count": len(levels_out["7-9"]["chars"]),
        "outsideCount": len(outside_hsk),
        "cumulative": None,
    }
    hsk_out = {
        "source": "《HSK 考试大纲》（2025 年 11 月发布）认读字表，经 ofou/hsk 整理",
        "note": "一级字表以内、大纲七至九级以及大纲外的一级字，统一记为 ext（扩展）；hskBand 保留原始分级。",
        "levels": levels_out,
        "charLevel": char_level,
        "charBand": char_band,
        "hskOutsideLevel1": [
            {"char": c, "band": hsk_band[c]} for c in sorted(outside, key=lambda x: (bands.index(hsk_band[x]), ord(x)))
        ],
    }

    # 2) 部首
    radical_map: dict[str, list[str]] = {}
    for c in level1:
        radical = RADICAL_OVERRIDES.get(c, base[c]["radicals"])
        if radical not in base:
            raise SystemExit(f"部首 {radical}（{c}）缺少笔画数据")
        radical_map.setdefault(radical, []).append(c)

    def radical_strokes(r: str) -> int:
        return int(base[r]["strokes"])

    radicals_sorted = sorted(radical_map, key=lambda r: (radical_strokes(r), ord(r)))
    radicals_out = []
    for order, r in enumerate(radicals_sorted, start=1):
        chars = radical_map[r]
        radicals_out.append(
            {
                "radical": r,
                "strokes": radical_strokes(r),
                "count": len(chars),
                "order": order,
                "chars": chars,
            }
        )
    common = sorted(radicals_out, key=lambda x: (-x["count"], x["strokes"], x["order"]))[:20]

    # 3) 总目录
    chars_out = []
    for idx, c in enumerate(level1, start=1):
        b = base[c]
        radical = RADICAL_OVERRIDES.get(c, b["radicals"])
        chars_out.append(
            {
                "char": c,
                "index": idx,
                "pinyin": b["pinyin"],
                "pinyinNumeric": [to_numeric(p) for p in b["pinyin"]],
                "level": char_level[c],
                "levelOrder": LEVEL_ORDER[char_level[c]],
                "hskBand": char_band[c],
                "radical": radical,
                "radicalStrokes": radical_strokes(radical),
                "strokes": int(b["strokes"]),
                "structure": b.get("structure"),
            }
        )
    catalog = {
        "source": "通用规范汉字表一级字表 3500 字；基础属性参考 mapull/chinese-dictionary（MIT）",
        "total": len(chars_out),
        "chars": chars_out,
    }

    # 4) 词汇
    vocab_out = []
    band_order = {b: i + 1 for i, b in enumerate(bands)}
    for row in vocab_rows:
        level_raw = row["Level"].strip()
        band = HSK_BAND_TO_LEVEL.get(level_raw.split("（")[0], None)
        if band is None:
            # 形如“四级（五级）”取第一个级别
            for name, value in HSK_BAND_TO_LEVEL.items():
                if level_raw.startswith(name):
                    band = value
                    break
        vocab_out.append(
            {
                "w": row["Word"].strip(),
                "p": row["Pinyin"].strip(),
                "level": band or "ext",
                "levelOrder": band_order.get(band or "", 8),
                "pos": row["PartOfSpeech"].strip(),
            }
        )
    vocab_out.sort(key=lambda x: (x["levelOrder"], x["w"], x["p"]))
    vocabulary = {"source": "HSK 2025 大纲词汇（ofou/hsk）", "total": len(vocab_out), "words": vocab_out}

    # 5) 写文件
    outputs: dict[str, object] = {
        "chars-level1.json": {"source": "通用规范汉字表一级字表", "total": len(level1), "chars": level1},
        "hsk-levels.json": hsk_out,
        "radicals.json": {
            "note": "部首笔画取部首字本身笔画数；组内按部首码点排序；“行”按验收要求归入“彳”部。",
            "totalRadicals": len(radicals_out),
            "top20": [x["radical"] for x in common],
            "radicals": radicals_out,
        },
        "catalog.json": catalog,
        "vocabulary.json": vocabulary,
        "syllables.json": build_syllables(),
    }

    changed = 0
    for name, obj in outputs.items():
        text = dump_json(obj) if name != "syllables.json" else dump_json(obj)
        if write_if_changed(SOURCE_DIR / name, text, args.dry_run):
            changed += 1
            print(("将更新 " if args.dry_run else "已写入 ") + f"data/source/{name}")
        else:
            print(f"无变化 data/source/{name}")

    # 决策记录
    lines = [
        "# 分级差异清单与决策记录",
        "",
        "本文件由 `scripts/import.py` 自动生成，数据来源为 2025 年 11 月 HSK 认读字表与《通用规范汉字表》一级字表。",
        "",
        "## 已处理",
        "",
        f"- 一级字表 3500 字全部进入目录，无重复。",
        f"- 一级字表以内、属于 HSK 一级至六级或七至九级的字：{sum(1 for c in level1 if char_band[c])} 字，按原始级别展示；其中七至九级 {len(levels_out['7-9']['chars'])} 字与大纲外 {len(outside_hsk)} 字在站点中统一归入“扩展”。",
        f"- 一级字表以内、不在 HSK 大纲中的字：{len(outside_hsk)} 字，级别记为 `ext`。",
        "",
        "## 待定：大纲中但不在《通用规范汉字表》一级字表的字",
        "",
        f"共 {len(outside)} 字。第一版只收录一级字表 3500 字，因此**暂不加收**；如后续决定加收，须先补充基础属性、部首与笔顺数据，再更新本记录。",
        "",
        "| 字 | HSK 级别 |",
        "| --- | --- |",
    ]
    for item in hsk_out["hskOutsideLevel1"]:
        lines.append(f"| {item['char']} | {item['band']} |")
    lines += [
        "",
        "## 部首修订",
        "",
        "- “行”按《汉字部首表》可归“行”部，也可归“彳”部；为满足验收用例“部首彳能查到行”，目录中归入“彳”部。",
        "",
    ]
    if write_if_changed(SOURCE_DIR / "level-decisions.md", "\n".join(lines), args.dry_run):
        changed += 1
        print(("将更新 " if args.dry_run else "已写入 ") + "data/source/level-decisions.md")

    images_csv = "char,file,source,license,author,url\n"
    if write_if_changed(SOURCE_DIR / "images.csv", images_csv, args.dry_run):
        changed += 1
        print(("将更新 " if args.dry_run else "已写入 ") + "data/source/images.csv")

    print("")
    print(f"一级字表 {len(level1)} 字；HSK 一级至六级 {sum(1 for c in level1 if char_level[c] not in {'ext'})} 字；扩展 {len(levels_out['ext']['chars'])} 字（七至九级 {len(levels_out['7-9']['chars'])}，大纲外 {len(outside_hsk)}）；部首 {len(radicals_out)} 个；HSK 词汇 {len(vocab_out)} 条；大纲内一级表外 {len(outside)} 字。")
    if args.dry_run:
        print(f"[dry-run] 共 {changed} 个文件将发生变化。")
    else:
        print(f"完成，共更新 {changed} 个文件。")


if __name__ == "__main__":
    main()
