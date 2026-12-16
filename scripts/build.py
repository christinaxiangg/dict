"""构建数据：校验后只打包 published 条目，生成索引、分片、词表与 manifest。

用法：
  python scripts/build.py            # 校验并写入 web/public/data 与 reports/build.json
  python scripts/build.py --dry-run  # 只显示将要生成的内容，不写入前端数据
  python scripts/build.py --skip-validate  # 跳过校验（仅调试用，不推荐）

输出（web/public/data/）：
  index.<hash>.json   带内容哈希的 3500 字搜索/浏览索引
  manifest.json       构建清单（索引文件与哈希、全部单字文件、分片、词表、统计）
  chars/<hex>.json    仅 published 的完整单字数据（精简字段）
  shards/<hex>.json   按码点每 256 字分片的已发布单字数据
  words/<hex>.json    词表（HSK 大纲词汇 + 已发布词语），按首字分组，含可找到的例句
  radicals.json       部首浏览数据（225 部、常用前 20）
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from common import (
    PUBLIC_DATA_DIR,
    PUBLIC_DIR,
    REPORTS_DIR,
    ROOT,
    SOURCE_DIR,
    char_filename,
    dump_json,
    ensure_utf8_stdout,
    load_catalog,
    load_char_files,
    load_json,
    write_if_changed,
)
from pinyin_util import annotate
from validate import is_placeholder, run_validation

INDEX_VERSION = 1
WORDS_GENERATED_DIRS = ("chars", "shards", "words")


def hex_of(ch: str) -> str:
    return f"{ord(ch):04x}"


def frontend_char(entry: dict[str, Any]) -> dict[str, Any]:
    """只输出前端需要的字段，去掉审核备注与授权登记等内部信息。"""
    out: dict[str, Any] = {
        "char": entry["char"],
        "level": entry["level"],
        "radical": entry["radical"],
        "strokes": entry["strokes"],
        "readings": entry["readings"],
        "image": entry.get("image"),
    }
    if entry.get("reviewedAt"):
        out["reviewedAt"] = entry["reviewedAt"]
    return out


def build_index(catalog: dict[str, Any], entries: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    chars: list[dict[str, Any]] = []
    for c in catalog["chars"]:
        ch = c["char"]
        e = entries.get(ch)
        has_content = bool(e and e.get("status") == "published" and not is_placeholder(e))
        # 索引里的读音优先取已发布条目（可能比源数据更准），否则取目录默认读音。
        if has_content:
            pinyin = [r["pinyin"] for r in e["readings"]]
            numeric = [r["audio"] for r in e["readings"]]
        else:
            pinyin = c["pinyin"]
            numeric = c["pinyinNumeric"]
        chars.append(
            {
                "c": ch,
                "p": pinyin,
                "n": numeric,
                "l": c["level"],
                "o": c["levelOrder"],
                "r": c["radical"],
                "s": c["strokes"],
                "h": 1 if has_content else 0,
            }
        )
    return chars


def _shard_key(ch: str) -> str:
    return f"{(ord(ch) >> 8):x}"


def _annotate_word(word: str) -> list[str | None] | None:
    py = annotate(word, with_overrides=True)
    if len(py) != len(word):
        return None
    return py


def build_words(
    vocab: dict[str, Any],
    published: dict[str, dict[str, Any]],
) -> tuple[dict[str, list[dict[str, Any]]], list[str], dict[str, Any]]:
    """按首字码点分组生成词表。返回 (shard key -> words, 缺失注音的词, 统计)。"""
    shards: dict[str, list[dict[str, Any]]] = {}
    seen: dict[str, dict[str, Any]] = {}
    missing_py: list[str] = []

    def add_word(w: str, pinyin: str | None, level: str, level_order: int, pos: str, src: str) -> None:
        if not w or w in seen:
            return
        py = _annotate_word(w)
        if py is None or any(len(ch) == 1 and py[i] is None and "\u4e00" <= ch <= "\u9fff" for i, ch in enumerate(w)):
            missing_py.append(w)
            return
        item = {
            "w": w,
            "p": pinyin or " ".join(x for x in py if x),
            "py": py,
            "lv": level,
            "lo": level_order,
            "pos": pos,
            "src": src,
            "ex": [],
        }
        seen[w] = item
        shards.setdefault(hex_of(w[0]), []).append(item)

    for item in vocab.get("words", []):
        add_word(item["w"], item.get("p"), str(item.get("level", "ext")), int(item.get("levelOrder", 7)), item.get("pos", ""), "vocab")

    # 已发布条目的词语与例句（作为词表补充 + 例句来源）。
    for ch, entry in sorted(published.items()):
        for reading in entry.get("readings", []):
            for w in reading.get("words", []):
                add_word(w["t"], None, str(entry["level"]), _level_order(entry["level"]), "字典词语", "dict")
            for s in reading.get("sentences", []):
                add_word(s["t"], None, str(entry["level"]), _level_order(entry["level"]), "字典例句", "dict")

    # 给词条挂上可找到的例句（来自已发布条目）。
    sentences: list[dict[str, Any]] = []
    seen_sentence: set[str] = set()
    for ch, entry in sorted(published.items()):
        for reading in entry.get("readings", []):
            for s in reading.get("sentences", []):
                if s["t"] not in seen_sentence:
                    seen_sentence.add(s["t"])
                    sentences.append(s)
    for item in seen.values():
        for s in sentences:
            if item["w"] in s["t"] and s["t"] != item["w"]:
                item["ex"].append({"t": s["t"], "py": s["py"]})
                if len(item["ex"]) >= 2:
                    break

    stats = {
        "total": len(seen),
        "vocab": sum(1 for x in seen.values() if x["src"] == "vocab"),
        "dict": sum(1 for x in seen.values() if x["src"] == "dict"),
        "withExamples": sum(1 for x in seen.values() if x["ex"]),
        "missingPinyin": missing_py,
    }
    return shards, missing_py, stats


def _level_order(level: str) -> int:
    return {"1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "ext": 7}.get(str(level), 7)


def build_radicals(radicals: dict[str, Any]) -> dict[str, Any]:
    return {
        "note": radicals.get("note", ""),
        "totalRadicals": radicals.get("totalRadicals", len(radicals.get("radicals", []))),
        "top20": radicals.get("top20", []),
        "radicals": [
            {"r": x["radical"], "s": x["strokes"], "c": x["count"]} for x in radicals.get("radicals", [])
        ],
    }


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description="构建站点数据（只打包 published 条目）")
    parser.add_argument("--dry-run", action="store_true", help="只显示将生成/变更的文件，不写入")
    parser.add_argument("--skip-validate", action="store_true", help="跳过构建前校验（仅调试用）")
    args = parser.parse_args()
    ensure_utf8_stdout()

    if not args.skip_validate:
        report = run_validation(None, None, write_reports=True, dry_run=args.dry_run)
        s = report["summary"]
        print(f"构建前校验：阻止构建 {s['issues']['block_build']}，阻止发布 {s['issues']['block_publish']}（其中占位草案 {s['pendingPlaceholderDrafts']}），警告 {s['issues']['warning']}")
        if s["issues"]["block_build"] > 0:
            print("存在阻止构建的问题，构建中止。请运行 python scripts/validate.py 查看详情。", file=sys.stderr)
            sys.exit(1)
    else:
        print("警告：已跳过构建前校验。", file=sys.stderr)

    catalog = load_catalog()
    catalog_by_char = {c["char"]: c for c in catalog["chars"]}
    entries = load_char_files()
    published: dict[str, dict[str, Any]] = {}
    for ch, e in entries.items():
        if e.get("status") == "published" and not is_placeholder(e):
            if ch not in catalog_by_char:
                print(f"警告：{ch} 不在 3500 字目录中，已跳过。", file=sys.stderr)
                continue
            published[ch] = e
    published = dict(sorted(published.items(), key=lambda kv: ord(kv[0])))

    # 1) 索引
    index_chars = build_index(catalog, entries)
    index_text = json.dumps({"v": INDEX_VERSION, "chars": index_chars}, ensure_ascii=False, separators=(",", ":")) + "\n"
    index_hash = _sha256(index_text)[:10]
    index_name = f"index.{index_hash}.json"

    # 2) 单字与分片
    char_files: dict[str, str] = {}
    shards: dict[str, dict[str, Any]] = {}
    char_sizes: dict[str, int] = {}
    for ch, e in published.items():
        fe = frontend_char(e)
        text = json.dumps(fe, ensure_ascii=False, separators=(",", ":")) + "\n"
        name = char_filename(ch)
        char_files[ch] = text
        shard = _shard_key(ch)
        shards.setdefault(shard, {})[hex_of(ch)] = fe
        char_sizes[ch] = len(text.encode("utf-8"))

    shard_texts = {
        k: json.dumps({"shard": k, "chars": v}, ensure_ascii=False, separators=(",", ":")) + "\n" for k, v in shards.items()
    }

    # 3) 词表
    vocab = load_json(SOURCE_DIR / "vocabulary.json")
    word_shards, missing_py, word_stats = build_words(vocab, published)
    word_shard_texts = {
        k: json.dumps({"shard": k, "words": v}, ensure_ascii=False, separators=(",", ":")) + "\n" for k, v in sorted(word_shards.items())
    }

    # 4) 部首
    radicals = load_json(SOURCE_DIR / "radicals.json")
    radicals_text = json.dumps(build_radicals(radicals), ensure_ascii=False, separators=(",", ":")) + "\n"

    # 5) buildId：由全部输出内容决定，重复构建不变
    digest = hashlib.sha256()
    digest.update(index_text.encode("utf-8"))
    for ch in sorted(char_files):
        digest.update(char_files[ch].encode("utf-8"))
    for k in sorted(shard_texts):
        digest.update(k.encode("utf-8"))
        digest.update(shard_texts[k].encode("utf-8"))
    for k in sorted(word_shard_texts):
        digest.update(k.encode("utf-8"))
        digest.update(word_shard_texts[k].encode("utf-8"))
    digest.update(radicals_text.encode("utf-8"))
    build_id = digest.hexdigest()[:12]

    dates = [e.get("reviewedAt") or e.get("updatedAt") or "" for e in published.values()]
    build_date = max([d for d in dates if d] or ["2026-01-01"])

    manifest = {
        "schemaVersion": 1,
        "buildId": build_id,
        "date": build_date,
        "index": {
            "file": f"data/{index_name}",
            "version": INDEX_VERSION,
            "sha256": _sha256(index_text),
            "bytes": len(index_text.encode("utf-8")),
        },
        "counts": {
            "catalog": len(catalog["chars"]),
            "published": len(published),
            "placeholder": len(catalog["chars"]) - len(published),
            "strokes": len(list((PUBLIC_DIR / "strokes").glob("*.json"))) if (PUBLIC_DIR / "strokes").exists() else 0,
            "audio": len(list((PUBLIC_DIR / "audio").glob("*.mp3"))) if (PUBLIC_DIR / "audio").exists() else 0,
            "wordShards": len(word_shard_texts),
            "shards": len(shard_texts),
        },
        "chars": [
            {
                "char": ch,
                "file": f"data/chars/{char_filename(ch)}",
                "level": published[ch]["level"],
                "strokes": published[ch]["strokes"],
                "readings": [r["pinyin"] for r in published[ch]["readings"]],
            }
            for ch in published
        ],
        "shards": [
            {"shard": k, "file": f"data/shards/{k}.json", "chars": sorted(hex_of(c) for c in [chr((int(k, 16) << 8) + i) for i in range(256)] if c in published)}
            for k in sorted(shard_texts)
        ],
        "strokes": {"dir": "strokes/", "chars": sorted(published)},
        "audio": {"dir": "audio/", "manifest": "audio/manifest.json"},
        "words": {
            "dir": "data/words/",
            "total": word_stats["total"],
            "vocab": word_stats["vocab"],
            "dict": word_stats["dict"],
            "withExamples": word_stats["withExamples"],
            "shards": sorted(word_shard_texts),
        },
    }
    manifest_text = dump_json(manifest)

    # 写入计划
    writes: list[tuple[Path, str]] = []
    writes.append((PUBLIC_DATA_DIR / index_name, index_text))
    for ch, text in char_files.items():
        writes.append((PUBLIC_DATA_DIR / "chars" / char_filename(ch), text))
    for k, text in shard_texts.items():
        writes.append((PUBLIC_DATA_DIR / "shards" / f"{k}.json", text))
    for k, text in word_shard_texts.items():
        writes.append((PUBLIC_DATA_DIR / "words" / f"{k}.json", text))
    writes.append((PUBLIC_DATA_DIR / "radicals.json", radicals_text))
    writes.append((PUBLIC_DATA_DIR / "manifest.json", manifest_text))

    # 清理不再需要的生成文件
    keep = {p.resolve() for p, _ in writes}
    stale: list[Path] = []
    for sub in WORDS_GENERATED_DIRS:
        d = PUBLIC_DATA_DIR / sub
        if d.exists():
            stale += [p for p in d.glob("*.json") if p.resolve() not in keep]
    if PUBLIC_DATA_DIR.exists():
        stale += [p for p in PUBLIC_DATA_DIR.glob("index.*.json") if p.resolve() not in keep]

    changed: list[str] = []
    for path, text in writes:
        old = path.read_text(encoding="utf-8") if path.exists() else None
        if old != text:
            changed.append(str(path.relative_to(ROOT)))
            if not args.dry_run:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text, encoding="utf-8", newline="\n")
    removed: list[str] = []
    for path in stale:
        removed.append(str(path.relative_to(ROOT)))
        if not args.dry_run:
            path.unlink()

    build_report = {
        "buildId": build_id,
        "date": build_date,
        "dryRun": args.dry_run,
        "index": {"file": index_name, "sha256": manifest["index"]["sha256"], "bytes": manifest["index"]["bytes"]},
        "counts": manifest["counts"],
        "words": {k: v for k, v in word_stats.items() if k != "missingPinyin"},
        "missingPinyin": missing_py[:50],
        "charJsonMaxBytes": max(char_sizes.values()) if char_sizes else 0,
        "charJsonAvgBytes": round(sum(char_sizes.values()) / len(char_sizes)) if char_sizes else 0,
        "changed": changed,
        "removed": removed,
    }
    if not args.dry_run:
        REPORTS_DIR.mkdir(parents=True, exist_ok=True)
        write_if_changed(REPORTS_DIR / "build.json", dump_json(build_report))

    prefix = "（演练，未写入）" if args.dry_run else ""
    print(f"构建{prefix}：buildId={build_id}，已发布 {len(published)} 字，占位 {manifest['counts']['placeholder']} 字")
    print(f"索引：data/{index_name}（{manifest['index']['bytes']} 字节）")
    print(f"单字文件 {len(char_files)} 个（最大 {build_report['charJsonMaxBytes']} 字节，平均 {build_report['charJsonAvgBytes']} 字节），分片 {len(shard_texts)} 个")
    print(f"词表 {word_stats['total']} 条（大纲 {word_stats['vocab']}，字典 {word_stats['dict']}，带例句 {word_stats['withExamples']}）；跳过缺注音/注音对不齐 {len(missing_py)} 条")
    print(f"写入/变更 {len(changed)} 个文件，清理 {len(removed)} 个旧文件。")
    if missing_py[:10]:
        print("缺注音词例：" + "、".join(missing_py[:10]))


if __name__ == "__main__":
    main()
