#!/usr/bin/env python3
"""检查字表是否遗漏基本字、常用字是否被放到 ext。

用法：
  python scripts/check_basics.py [--strict]

输出：
  - 3500 字表完整性
  - 语料最高频字中未进入 1–6 级的字
  - 基础字库 frequency=0（最常用 500）却落在 ext 的字
  - 常见核心字/功能字落在 ext 的字
"""
from __future__ import annotations

import argparse
import bz2
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

from opencc import OpenCC

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import RAW_DIR, SOURCE_DIR, ensure_utf8_stdout, load_catalog  # noqa: E402

UPSTREAM = RAW_DIR / "upstream"

# 一组用于抽查的核心字：功能词、人称、基础名词动词、方位与时间等
CORE_CHARS = set(
    "的一是不了在人有我他这中大为上个国年日时说看去好会来你她很要么们子家吗那学生得多没想能都下以对地过可就什事作出做和开水火山天木金土月星手口心目耳足门车马鸟鱼花草树吃喝走跑坐站写读听话语文字符刀力工夫父母儿女爸妈哥姐弟妹它哪谁怎呢吧啊与或但因所以着不没也还再又太更最坏小多少长短高低新旧老先后前里外左右东西南北间旁边面头身脚眼鼻舌牙发血骨肉皮"
)


def load_base() -> dict[str, dict]:
    out: dict[str, dict] = {}
    for line in (RAW_DIR / "char_base.json").read_text(encoding="utf-8").splitlines():
        line = line.strip().rstrip(",")
        if line:
            obj = json.loads(line)
            out[obj["char"]] = obj
    return out


def corpus_frequency(chars: set[str]) -> Counter[str]:
    freq: Counter[str] = Counter()
    converter = OpenCC("t2s")
    with bz2.open(UPSTREAM / "cmn_sentences.tsv.bz2", "rt", encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) >= 3:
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
    return freq


def main() -> None:
    parser = argparse.ArgumentParser(description="检查基本字覆盖与分级")
    parser.add_argument("--strict", action="store_true", help="发现问题时以非零状态退出")
    args = parser.parse_args()
    ensure_utf8_stdout()

    catalog = load_catalog()
    chars = {c["char"] for c in catalog["chars"]}
    level = {c["char"]: c["level"] for c in catalog["chars"]}
    base = load_base()
    freq = corpus_frequency(chars)

    problems = 0
    print(f"字表总数：{len(chars)}（应为 3500）")
    if len(chars) != 3500:
        problems += 1

    missing_core = sorted(CORE_CHARS - chars)
    print(f"核心抽查字不在字表中：{len(missing_core)}" + (f"：{''.join(missing_core)}" if missing_core else ""))
    problems += len(missing_core)

    tier0_ext = [c for c in chars if level[c] == "ext" and base.get(c, {}).get("frequency") == 0]
    print(f"最常用 500 字（frequency=0）落在 ext：{len(tier0_ext)}" + (f"：{''.join(sorted(tier0_ext))}" if tier0_ext else ""))
    problems += len(tier0_ext)

    core_ext = sorted(c for c in CORE_CHARS if c in chars and level[c] == "ext")
    print(f"核心抽查字落在 ext：{len(core_ext)}" + (f"：{''.join(core_ext)}" if core_ext else ""))
    problems += len(core_ext)

    top_ext = [(c, n) for c, n in freq.most_common(300) if level[c] == "ext"]
    print(f"语料前 300 高频字落在 ext：{len(top_ext)}")
    if top_ext:
        print("  例：" + "、".join(f"{c}({n})" for c, n in top_ext[:15]))

    counts = Counter(level.values())
    print("等级分布：" + "，".join(f"{lv}={counts[lv]}" for lv in ["1", "2", "3", "4", "5", "6", "ext"]))
    print(f"问题数：{problems}")
    if args.strict and problems:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
