#!/usr/bin/env python3
"""校验单字 JSON，输出机器可读 JSON 报告与人类可读 Markdown 摘要。

用法：
  python scripts/validate.py [--char 行 ...] [--level 1] [--dry-run]

严重级别：
  block_build   — 阻止构建（目录不完整、已发布条目有错、审核字段缺失等）
  block_publish — 只阻止该字发布；草案（draft）允许存在此类问题，不阻止构建
  warning       — 警告，由人工决定
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    AUDIO_DIR,
    CHARS_DIR,
    LEVEL_ORDER,
    REPORTS_DIR,
    SCHEMA_DIR,
    SOURCE_DIR,
    STROKES_DIR,
    char_filename,
    dump_json,
    ensure_utf8_stdout,
    load_catalog,
    load_char_files,
    load_json,
    write_if_changed,
)
from pinyin_util import (  # noqa: E402
    HANZI_RE,
    clean,
    equivalent_reading,
    is_hanzi,
    is_valid_syllable,
    to_numeric,
)

PLACEHOLDER_PREFIX = "占位初稿"
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def hanzi_only(text: str) -> list[str]:
    return [ch for ch in text if is_hanzi(ch)]


def load_sensitive_words() -> list[str]:
    path = SOURCE_DIR / "sensitive-words.txt"
    if not path.exists():
        return []
    words = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            words.append(line)
    return words


def is_placeholder(entry: dict[str, Any]) -> bool:
    if entry.get("status") != "draft":
        return False
    if not str(entry.get("notes", "")).startswith(PLACEHOLDER_PREFIX):
        return False
    return all(not r.get("meanings") and not r.get("words") and not r.get("sentences") for r in entry.get("readings", []))


class Validator:
    def __init__(self, chars_filter: list[str] | None = None, levels_filter: list[str] | None = None) -> None:
        self.chars_filter = list(chars_filter) if chars_filter else None
        self.levels_filter = [str(x) for x in levels_filter] if levels_filter else None
        self.catalog = load_catalog()
        self.catalog_by_char = {x["char"]: x for x in self.catalog["chars"]}
        self.level1: list[str] = load_json(SOURCE_DIR / "chars-level1.json")["chars"]
        self.level1_set = set(self.level1)
        self.radicals = {x["radical"] for x in load_json(SOURCE_DIR / "radicals.json")["radicals"]}
        self.sensitive = load_sensitive_words()
        self.schema = load_json(SCHEMA_DIR / "character.schema.json")
        self.schema_validator = Draft202012Validator(self.schema)
        self.issues: list[dict[str, Any]] = []
        self.entries: dict[str, dict[str, Any]] = {}
        self.pending_drafts: list[str] = []
        self.scoped_chars: list[str] = []

    # ---------- 问题记录 ----------
    def add(self, char: str | None, rule: str, severity: str, message: str, path: str = "") -> None:
        self.issues.append(
            {"char": char, "rule": rule, "severity": severity, "message": message, "path": path}
        )

    def content_severity(self, entry: dict[str, Any]) -> str:
        """内容类问题的严重级别：已发布条目直接阻止构建；其余只阻止该字发布。"""
        return "block_build" if entry.get("status") == "published" else "block_publish"

    def in_scope(self, char: str, level: str) -> bool:
        if self.chars_filter is not None and char not in self.chars_filter:
            return False
        if self.levels_filter is not None and level not in self.levels_filter:
            return False
        return True

    # ---------- 全局/目录校验 ----------
    def check_catalog(self) -> None:
        chars = self.catalog.get("chars", [])
        if self.catalog.get("total") != 3500 or len(chars) != 3500:
            self.add(None, "completeness", "block_build", f"目录应有 3500 字，实际 {len(chars)} 字")
        if len(self.level1) != 3500 or len(self.level1_set) != 3500:
            self.add(None, "completeness", "block_build", "一级字表不是 3500 个不重复汉字")
        seen: set[str] = set()
        for entry in chars:
            c = entry.get("char", "")
            if c in seen:
                self.add(c, "completeness", "block_build", "目录中存在重复汉字")
            seen.add(c)
            if entry.get("level") not in LEVEL_ORDER:
                self.add(c, "level_invalid", "block_build", f"目录级别非法：{entry.get('level')}")
            if entry.get("radical") not in self.radicals:
                self.add(c, "radical_invalid", "block_build", f"目录部首不在部首表内：{entry.get('radical')}")
        missing = self.level1_set - seen
        extra = seen - self.level1_set
        if missing:
            self.add(None, "completeness", "block_build", f"目录缺少一级字：{''.join(sorted(missing))}")
        if extra:
            self.add(None, "completeness", "block_build", f"目录含有一级字表以外的字：{''.join(sorted(extra))}")

    # ---------- 单字校验 ----------
    def check_char(self, char: str, entry: dict[str, Any], path: Path) -> None:
        csev = self.content_severity(entry)

        # JSON Schema
        for err in sorted(self.schema_validator.iter_errors(entry), key=lambda e: list(e.path)):
            loc = "/".join(str(x) for x in err.path) or "(根)"
            self.add(char, "schema", "block_build" if entry.get("status") == "published" else "block_publish", f"结构不符合 Schema（{loc}）：{err.message}")

        status = entry.get("status")
        if status not in {"draft", "checked", "published"}:
            self.add(char, "schema", "block_build", f"status 非法：{status}")
            return

        basic = self.catalog_by_char.get(char, {})
        if entry.get("level") not in LEVEL_ORDER:
            self.add(char, "level_invalid", csev, f"level 非法：{entry.get('level')}")
        elif basic and entry.get("level") != basic.get("level"):
            self.add(char, "metadata_mismatch", "warning", f"level 与目录不一致：{entry.get('level')} ≠ {basic.get('level')}")
        if entry.get("radical") not in self.radicals:
            self.add(char, "radical_invalid", csev, f"radical 不在部首表内：{entry.get('radical')}")
        elif basic and entry.get("radical") != basic.get("radical"):
            self.add(char, "metadata_mismatch", "warning", f"radical 与目录不一致：{entry.get('radical')} ≠ {basic.get('radical')}")
        if basic and entry.get("strokes") != basic.get("strokes"):
            self.add(char, "strokes_mismatch", "warning", f"strokes 与目录不一致：{entry.get('strokes')} ≠ {basic.get('strokes')}")

        # 审核字段
        if status in {"checked", "published"}:
            missing_review = [k for k in ("reviewedBy", "reviewedAt") if not entry.get(k)]
            if missing_review:
                self.add(char, "review_fields", "block_build", f"{status} 条目缺少审核字段：{', '.join(missing_review)}")
            if entry.get("reviewedAt"):
                val = str(entry["reviewedAt"])
                ok = bool(DATE_RE.match(val))
                if ok:
                    try:
                        date.fromisoformat(val)
                    except ValueError:
                        ok = False
                if not ok:
                    self.add(char, "review_fields", "block_build", f"reviewedAt 不是有效日期：{val}")

        # 笔顺数据（警告）
        stroke_path = STROKES_DIR / f"{char}.json"
        if status in {"checked", "published"}:
            if not stroke_path.exists():
                self.add(char, "strokes_mismatch", "warning", "缺少笔顺数据文件")
            else:
                try:
                    stroke_data = load_json(stroke_path)
                    count = len(stroke_data.get("strokes", []))
                    if count != entry.get("strokes"):
                        self.add(char, "strokes_mismatch", "warning", f"strokes={entry.get('strokes')} 与笔顺数据笔画数 {count} 不一致")
                except Exception as exc:  # noqa: BLE001
                    self.add(char, "strokes_mismatch", "warning", f"笔顺数据无法解析：{exc}")

        # 占位草案：不做逐项内容校验
        if is_placeholder(entry):
            self.pending_drafts.append(char)
            self.add(char, "draft_incomplete", "block_publish", "占位草案：尚未撰写释义、词语和例句")
            return

        readings = entry.get("readings") or []
        if not readings:
            self.add(char, "completeness", csev, "没有任何读音")
            return

        seen_pinyin: set[str] = set()
        seen_words: dict[str, str] = {}
        seen_sentences: dict[str, str] = {}
        all_texts: list[tuple[str, str]] = []  # (where, text)

        for ri, reading in enumerate(readings):
            pinyin = clean(str(reading.get("pinyin", "")))
            where = f"readings[{ri}]"
            if not pinyin:
                self.add(char, "pinyin_alignment", csev, "读音缺失", where)
                continue
            if pinyin in seen_pinyin:
                self.add(char, "duplicate_content", "warning", f"读音重复：{pinyin}", where)
            seen_pinyin.add(pinyin)
            if not is_valid_syllable(pinyin):
                self.add(char, "syllable_valid", csev, f"读音“{pinyin}”不是合法音节", f"{where}.pinyin")

            audio = str(reading.get("audio", ""))
            if audio != to_numeric(pinyin):
                self.add(char, "pinyin_alignment", csev, f"audio“{audio}”与读音“{pinyin}”的数字调“{to_numeric(pinyin)}”不一致", f"{where}.audio")
            audio_path = AUDIO_DIR / f"{audio}.mp3"
            if status in {"checked", "published"} and not audio_path.exists():
                self.add(char, "audio_missing", "block_build" if status == "published" else "block_publish", f"缺少音频文件 audio/{audio}.mp3", f"{where}.audio")
            elif not audio_path.exists():
                self.add(char, "audio_missing", "block_publish", f"缺少音频文件 audio/{audio}.mp3", f"{where}.audio")

            meanings = reading.get("meanings") or []
            words = reading.get("words") or []
            sentences = reading.get("sentences") or []
            if not (1 <= len(meanings) <= 3):
                self.add(char, "completeness", csev, f"释义应为 1–3 条，实际 {len(meanings)} 条", f"{where}.meanings")
            if not (2 <= len(words) <= 4):
                self.add(char, "completeness", csev, f"词语应为 2–4 个，实际 {len(words)} 个", f"{where}.words")
            if not (1 <= len(sentences) <= 2):
                self.add(char, "completeness", csev, f"例句应为 1–2 句，实际 {len(sentences)} 句", f"{where}.sentences")

            if entry.get("level") in {"1", "2", "3"} and len(readings) > 2:
                pass  # 预留：低级别读音数量提示

            # 释义
            for mi, item in enumerate(meanings):
                ipath = f"{where}.meanings[{mi}]"
                text = str(item.get("t", ""))
                py = item.get("py") or []
                self.check_alignment(char, csev, text, py, ipath)
                self.check_common(char, csev, text, ipath, all_texts)
                n = len(hanzi_only(text))
                if n > 25:
                    self.add(char, "length", csev, f"释义 {n} 字，超过 25 字：{text}", ipath)
                if char in text:
                    self.add(char, "circular_self", csev, f"释义中出现本字“{char}”：{text}", ipath)

            # 词语
            for wi, item in enumerate(words):
                ipath = f"{where}.words[{wi}]"
                text = str(item.get("t", ""))
                py = item.get("py") or []
                self.check_alignment(char, csev, text, py, ipath)
                self.check_common(char, csev, text, ipath, all_texts)
                if text in seen_words:
                    if seen_words[text] == pinyin:
                        self.add(char, "duplicate_content", "warning", f"词语重复：{text}", ipath)
                    else:
                        self.add(char, "duplicate_content", "warning", f"同一词语出现在不同读音：{text}", ipath)
                seen_words.setdefault(text, pinyin)
                if char not in text:
                    self.add(char, "target_char", csev, f"词语不含本字“{char}”：{text}", ipath)
                else:
                    if not self.item_matches_reading(char, pinyin, text, py):
                        self.add(char, "reading_mismatch", csev, f"词语“{text}”中“{char}”的读音与本组“{pinyin}”不一致", ipath)

            # 例句
            for si, item in enumerate(sentences):
                ipath = f"{where}.sentences[{si}]"
                text = str(item.get("t", ""))
                py = item.get("py") or []
                self.check_alignment(char, csev, text, py, ipath)
                self.check_common(char, csev, text, ipath, all_texts)
                n = len(hanzi_only(text))
                if n > 15:
                    self.add(char, "length", csev, f"例句 {n} 字，超过 15 字：{text}", ipath)
                if text in seen_sentences:
                    self.add(char, "duplicate_content", "warning", f"例句重复：{text}", ipath)
                seen_sentences.setdefault(text, pinyin)
                if char not in text:
                    self.add(char, "target_char", csev, f"例句不含本字“{char}”：{text}", ipath)
                else:
                    if not self.item_matches_reading(char, pinyin, text, py):
                        self.add(char, "reading_mismatch", csev, f"例句“{text}”中“{char}”没有本组“{pinyin}”的读音", ipath)

            # 超级别用字（词语 + 例句，按不同汉字计）
            cur_order = LEVEL_ORDER.get(str(entry.get("level")), 7)
            above: list[str] = []
            for item in [*words, *sentences]:
                for ch in hanzi_only(str(item.get("t", ""))):
                    info = self.catalog_by_char.get(ch)
                    if info and info["levelOrder"] > cur_order and ch not in above:
                        above.append(ch)
            if len(above) > 2:
                self.add(char, "superlevel", "warning", f"读音 {pinyin} 的词语和例句超出本级用字 {len(above)} 个：{''.join(above)}", where)

    def check_alignment(self, char: str, severity: str, text: str, py: list[Any], path: str) -> None:
        if len(py) != len(text):
            self.add(char, "pinyin_alignment", severity, f"拼音与文本长度不一致（{len(py)} ≠ {len(text)}）：{text}", path)
        for i, ch in enumerate(text):
            if i >= len(py):
                break
            value = py[i]
            if is_hanzi(ch):
                if value is None:
                    self.add(char, "pinyin_alignment", severity, f"汉字“{ch}”缺少拼音：{text}", f"{path}.py[{i}]")
                elif not is_valid_syllable(clean(str(value))):
                    self.add(char, "syllable_valid", severity, f"“{value}”不是合法音节（{text}）", f"{path}.py[{i}]")
            else:
                if value is not None:
                    self.add(char, "punctuation_alignment", severity, f"标点或空格位置“{ch}”的拼音应为 null，实际为“{value}”（{text}）", f"{path}.py[{i}]")

    def check_common(self, char: str, severity: str, text: str, path: str, all_texts: list[tuple[str, str]]) -> None:
        all_texts.append((path, text))
        for ch in hanzi_only(text):
            if ch not in self.level1_set:
                self.add(char, "range", severity, f"“{ch}”不在《通用规范汉字表》一级字表内：{text}", path)
        for word in self.sensitive:
            if word in text:
                self.add(char, "sensitive", severity, f"命中敏感词“{word}”：{text}", path)

    def item_matches_reading(self, char: str, pinyin: str, text: str, py: list[Any]) -> bool:
        if len(py) != len(text):
            return False
        for i, ch in enumerate(text):
            if ch == char and isinstance(py[i], str):
                if equivalent_reading(pinyin, char, clean(py[i])):
                    return True
        return False

    # ---------- 跨字检查 ----------
    def check_cross_char(self) -> None:
        # 收集已撰写条目的例句与释义
        sentence_chars: dict[str, set[str]] = defaultdict(set)
        meaning_chars: dict[str, list[tuple[str, set[str]]]] = defaultdict(list)
        for char, entry in self.entries.items():
            if is_placeholder(entry):
                continue
            if not self.in_scope(char, str(entry.get("level"))):
                continue
            for reading in entry.get("readings") or []:
                for item in reading.get("sentences") or []:
                    sentence_chars[str(item.get("t", ""))].add(char)
                for item in reading.get("meanings") or []:
                    meaning_chars[char].append((str(item.get("t", "")), {c for c in str(item.get("t", "")) if is_hanzi(c)}))
        for text, chars in sorted(sentence_chars.items(), key=lambda x: (-len(x[1]), x[0])):
            if len(chars) > 1 and text:
                self.add(None, "duplicate_content", "warning", f"例句跨字重复：{text}（{'、'.join(sorted(chars))}）", "sentences")
        # 二跳循环检测
        reported: set[tuple[str, str]] = set()
        for a, items in meaning_chars.items():
            a_chars = set().union(*(s for _, s in items)) if items else set()
            for b in sorted(a_chars):
                if b == a or b not in meaning_chars:
                    continue
                b_chars = set().union(*(s for _, s in meaning_chars[b])) if meaning_chars[b] else set()
                if a in b_chars:
                    pair = tuple(sorted((a, b)))
                    if pair in reported:
                        continue
                    reported.add(pair)
                    self.add(a, "circular_two_hop", "warning", f"二跳循环释义：“{a}”的释义含“{b}”，“{b}”的释义含“{a}”", "meanings")

    # ---------- 主流程 ----------
    def run(self) -> dict[str, Any]:
        self.check_catalog()
        char_files = {p.name: p for p in CHARS_DIR.glob("*.json")}
        expected_files = {char_filename(c) for c in self.level1}
        missing_files = sorted(expected_files - set(char_files))
        for name in missing_files:
            self.add(None, "completeness", "block_build", f"缺少单字文件 data/chars/{name}")

        for char in self.level1:
            path = CHARS_DIR / char_filename(char)
            if not path.exists():
                continue
            try:
                entry = load_json(path)
            except Exception as exc:  # noqa: BLE001
                self.add(char, "schema", "block_build", f"JSON 解析失败：{exc}")
                continue
            if not isinstance(entry, dict):
                self.add(char, "schema", "block_build", "单字文件顶层应为对象")
                continue
            if entry.get("char") != char:
                self.add(char, "catalog", "block_build", f"文件 {path.name} 中的 char 为 {entry.get('char')!r}，与文件名不符")
                continue
            self.entries[char] = entry
            level = str(entry.get("level") or self.catalog_by_char.get(char, {}).get("level"))
            if not self.in_scope(char, level):
                continue
            self.scoped_chars.append(char)
            self.check_char(char, entry, path)

        self.check_cross_char()

        issues = sorted(
            self.issues,
            key=lambda x: (
                {"block_build": 0, "block_publish": 1, "warning": 2}.get(x["severity"], 3),
                x["rule"],
                x["char"] or "",
                x["path"],
            ),
        )
        status_counter: Counter[str] = Counter()
        for entry in self.entries.values():
            status_counter[str(entry.get("status", "unknown"))] += 1
        issue_counter = Counter(x["severity"] for x in issues)
        by_rule = Counter(f"{x['severity']}:{x['rule']}" for x in issues)
        scoped_status: Counter[str] = Counter()
        for c in self.scoped_chars:
            scoped_status[str(self.entries[c].get("status"))] += 1

        published_scoped = scoped_status.get("published", 0)
        checked_scoped = scoped_status.get("checked", 0)
        report = {
            "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "scope": {
                "chars": self.chars_filter,
                "levels": self.levels_filter,
                "charCount": len(self.scoped_chars),
            },
            "summary": {
                "catalogTotal": len(self.catalog.get("chars", [])),
                "charFiles": len(list(CHARS_DIR.glob("*.json"))),
                "status": {
                    "draft": status_counter.get("draft", 0),
                    "checked": status_counter.get("checked", 0),
                    "published": status_counter.get("published", 0),
                },
                "scopedStatus": {
                    "draft": scoped_status.get("draft", 0),
                    "checked": checked_scoped,
                    "published": published_scoped,
                },
                "pendingPlaceholderDrafts": len(self.pending_drafts),
                "issues": {
                    "block_build": issue_counter.get("block_build", 0),
                    "block_publish": issue_counter.get("block_publish", 0),
                    "warning": issue_counter.get("warning", 0),
                },
                "byRule": dict(sorted(by_rule.items())),
                "blockingBuild": issue_counter.get("block_build", 0) > 0,
                "passed": issue_counter.get("block_build", 0) == 0,
            },
            "issues": issues,
        }
        return report


def build_markdown(report: dict[str, Any]) -> str:
    s = report["summary"]
    sc = report["scope"]
    lines = [
        "# 内容校验报告",
        "",
        f"生成时间：{report['generatedAt']}",
        "",
        "## 摘要",
        "",
        f"- 校验范围：{sc['charCount']} 字" + (f"（指定汉字：{'、'.join(sc['chars'])}）" if sc.get("chars") else "") + (f"（级别：{'、'.join(sc['levels'])}）" if sc.get("levels") else ""),
        f"- 目录总数：{s['catalogTotal']}；单字文件：{s['charFiles']}",
        f"- 全部状态：草案 {s['status']['draft']}，已审 {s['status']['checked']}，已发布 {s['status']['published']}",
        f"- 范围内状态：草案 {s['scopedStatus']['draft']}，已审 {s['scopedStatus']['checked']}，已发布 {s['scopedStatus']['published']}",
        f"- 阻止构建：**{s['issues']['block_build']}**；阻止发布该字：**{s['issues']['block_publish']}**；警告：**{s['issues']['warning']}**",
        f"- 结论：{'✅ 构建校验通过' if s['passed'] else '❌ 存在阻止构建的问题'}",
        "",
        "> 说明：占位草案（尚未撰写的字）只产生一条“阻止发布该字”，不会阻止构建。",
        "",
        "## 按规则统计",
        "",
        "| 严重级别 | 规则 | 数量 |",
        "| --- | --- | --- |",
    ]
    for key, count in s["byRule"].items():
        sev, rule = key.split(":", 1)
        label = {"block_build": "阻止构建", "block_publish": "阻止发布该字", "warning": "警告"}.get(sev, sev)
        lines.append(f"| {label} | {rule} | {count} |")

    blocking = [x for x in report["issues"] if x["severity"] == "block_build"]
    lines += ["", "## 阻止构建的问题", ""]
    if blocking:
        for x in blocking[:200]:
            loc = f"[{x['char']}] " if x["char"] else ""
            lines.append(f"- {loc}{x['message']}")
    else:
        lines.append("无。")

    publish_issues = [x for x in report["issues"] if x["severity"] == "block_publish" and x["rule"] != "draft_incomplete"]
    lines += ["", "## 阻止发布该字的问题（非占位草案）", ""]
    if publish_issues:
        for x in publish_issues[:200]:
            loc = f"[{x['char']}] " if x["char"] else ""
            lines.append(f"- {loc}{x['message']}")
    else:
        lines.append("无。")

    warnings = [x for x in report["issues"] if x["severity"] == "warning"]
    lines += ["", "## 警告", ""]
    if warnings:
        for x in warnings[:200]:
            loc = f"[{x['char']}] " if x["char"] else ""
            lines.append(f"- {loc}{x['message']}")
        if len(warnings) > 200:
            lines.append(f"- …… 其余 {len(warnings) - 200} 条见 `reports/validation.json`")
    else:
        lines.append("无。")
    lines.append("")
    return "\n".join(lines)


def run_validation(
    chars: list[str] | None = None,
    levels: list[str] | None = None,
    write_reports: bool = True,
    dry_run: bool = False,
) -> dict[str, Any]:
    validator = Validator(chars, levels)
    report = validator.run()
    if write_reports:
        REPORTS_DIR.mkdir(parents=True, exist_ok=True)
        if not dry_run:
            (REPORTS_DIR / "validation.json").write_text(dump_json(report), encoding="utf-8", newline="\n")
            (REPORTS_DIR / "validation.md").write_text(build_markdown(report), encoding="utf-8", newline="\n")
    return report


def char_is_publishable(report: dict[str, Any], char: str) -> tuple[bool, list[dict[str, Any]]]:
    """单字是否可通过审核：不存在该字的阻止发布/阻止构建问题。"""
    blocking = [
        x
        for x in report["issues"]
        if x.get("char") == char and x["severity"] in {"block_build", "block_publish"}
    ]
    return len(blocking) == 0, blocking


def main() -> None:
    parser = argparse.ArgumentParser(description="校验单字 JSON")
    parser.add_argument("--char", action="append", help="只校验指定汉字（可重复）")
    parser.add_argument("--level", action="append", help="只校验指定级别：1–6 或 ext（可重复）")
    parser.add_argument("--dry-run", action="store_true", help="只打印摘要，不写入报告文件")
    args = parser.parse_args()
    ensure_utf8_stdout()

    report = run_validation(args.char, args.level, write_reports=True, dry_run=args.dry_run)
    s = report["summary"]
    print(f"校验范围：{report['scope']['charCount']} 字；全部发布 {s['status']['published']}，已审 {s['status']['checked']}，占位草案 {s['pendingPlaceholderDrafts']}")
    print(f"阻止构建 {s['issues']['block_build']}；阻止发布该字 {s['issues']['block_publish']}；警告 {s['issues']['warning']}")
    if s["issues"]["block_build"]:
        print("阻止构建的问题：")
        for x in report["issues"]:
            if x["severity"] == "block_build":
                print(f" - [{x['rule']}] {x.get('char') or '全局'}：{x['message']}")
    pub_issues = [x for x in report["issues"] if x["severity"] == "block_publish" and x["rule"] != "draft_incomplete"]
    if pub_issues:
        print("阻止发布该字的问题：")
        for x in pub_issues[:100]:
            print(f" - [{x['rule']}] {x.get('char') or '全局'}：{x['message']}")
        if len(pub_issues) > 100:
            print(f" …… 其余 {len(pub_issues) - 100} 条见 reports/validation.md")
    warnings = [x for x in report["issues"] if x["severity"] == "warning"]
    if warnings:
        print(f"警告（{len(warnings)} 条，前 30 条）：")
        for x in warnings[:30]:
            print(f" - [{x['rule']}] {x.get('char') or '全局'}：{x['message']}")
    if not args.dry_run:
        print("报告：reports/validation.json、reports/validation.md")
    print("结论：" + ("通过" if s["passed"] else "未通过（存在阻止构建的问题）"))
    sys.exit(0 if s["passed"] else 1)


if __name__ == "__main__":
    main()
