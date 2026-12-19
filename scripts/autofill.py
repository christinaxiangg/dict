#!/usr/bin/env python3
"""自动生成一级字完整条目（无需人工审核）。

用法：
  python scripts/autofill.py --level 1 [--dry-run] [--char 好 ...] [--force]

数据来源：
  - HSK 3.0 词汇与官方例句（CC BY 4.0）
  - mapull/chinese-dictionary 汉字解释与词语（MIT，含上游数据授权声明）
  - Tatoeba 中文例句（CC BY 2.0 FR）
  - Zhongdex 分级例句（CC BY-SA 4.0）
  - 少量人工整理的兜底例句（data/authoring/auto_overrides.yaml）

生成结果写入 data/chars/<hex>.json，状态为 published，并明确标注为自动生成。
默认保留已有 checked / published 人工条目，只补全占位草稿。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any

import jieba
import yaml
from opencc import OpenCC
from pypinyin import pinyin as py_pinyin
from pypinyin import Style as PyStyle
from pypinyin.contrib.tone_convert import to_tone

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    AUTHORING_DIR,
    CHARS_DIR,
    LEVEL_ORDER,
    RAW_DIR,
    SOURCE_DIR,
    char_filename,
    dump_json,
    ensure_utf8_stdout,
    load_catalog,
    load_char_files,
    load_json,
    write_if_changed,
)
from pinyin_util import (  # noqa: E402
    annotate_with_overrides,
    clean,
    equivalent_reading,
    is_hanzi,
    is_valid_syllable,
    to_numeric,
)

UPSTREAM = RAW_DIR / "upstream"
PUNCT_OK = set("，。！？、；：")
BAD_PATTERN = re.compile(r"[A-Za-z0-9０-９]")
BANNED_MEANING = (
    "同本义", "本义", "象形", "指事", "会意", "形声", "假借", "转注", "——", "参见", "详见",
    "古书", "古同", "姓。", "一说", "方言", "旧时", "甲骨", "金文", "小篆", "字形", "字亦作",
    "亦作", "相传", "参阅", "《", "死亡", "打架", "政治", "爆炸", "佛教", "道教", "宗教",
    "杀人", "杀害", "自杀", "赌博", "殴打", "暴力",
)
# 开源词典中偏文言/冷僻的解释与词语，自动选词时降权
ARCHAIC_STRONG = ("《", "参阅", "相传", "本义", "古", "唐", "宋", "汉", "旧", "州名", "人名", "姓氏")
ARCHAIC_MILD = ("犹", "谓", "引申", "即", "指", "专")
# 目录中少量拼音来自上游字库的明显错字，按常见读音纠正。
READING_OVERRIDES = {
    "们": ["men"],
    "么": ["me"],
    "您": ["nín"],
    "丢": ["diū"],
    "奈": ["nài"],
    "派": ["pài"],
    "晒": ["shài"],
    "湃": ["pài"],
    "馏": ["liú"],
    "嘀": ["dí"],
    "瞭": ["liào"],
    "债": ["zhài"],
    "寨": ["zhài"],
    "耐": ["nài"],
    "掠": ["lüè"],
}


@dataclass
class WordCandidate:
    text: str
    py: list[str]
    source: str
    explanation: str = ""
    level_order: int = 7
    pos: str = ""
    count: int = 1

    @property
    def key(self) -> str:
        return self.text


@dataclass
class SentenceCandidate:
    text: str
    py: list[str | None]
    source: str
    words: set[str] = field(default_factory=set)
    score: int = 0
    reading: str = ""




class Generator:
    def __init__(self, scope: set[str]) -> None:
        self.scope = scope
        self.catalog = load_catalog()
        self.catalog_by_char = {c["char"]: c for c in self.catalog["chars"]}
        self.level1 = set(load_json(SOURCE_DIR / "chars-level1.json")["chars"])
        self.sensitive = self._load_sensitive()
        self.detail = {x["char"]: x for x in self._read_loose(UPSTREAM / "char_common_detail.json")}
        self.base = {x["char"]: x for x in self._read_loose(RAW_DIR / "char_base.json")}
        self.hsk_words = load_json(UPSTREAM / "hsk3_words.json")
        self.mapull_words = load_json(UPSTREAM / "word.json")
        self.overrides = self._load_overrides()
        self.word_index: dict[str, list[WordCandidate]] = defaultdict(list)
        self.sentence_index: dict[str, list[SentenceCandidate]] = defaultdict(list)
        self.corpus_counts: dict[str, Counter[str]] = defaultdict(Counter)
        self._index_words()
        self._index_sentences()
        self._build_corpus_words()
        self.used_sentences: set[str] = set()

    # ---------- 数据加载 ----------
    @staticmethod
    def _read_loose(path: Path) -> list[dict[str, Any]]:
        """读取上游“每行一个对象、逗号分隔、无外层数组”的 JSON 文件。"""
        out: list[dict[str, Any]] = []
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip().rstrip(",")
            if line:
                out.append(json.loads(line))
        return out

    @staticmethod
    def _load_sensitive() -> list[str]:
        path = SOURCE_DIR / "sensitive-words.txt"
        if not path.exists():
            return []
        return [
            line.strip()
            for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.startswith("#")
        ]

    @staticmethod
    def _load_overrides() -> dict[str, dict[str, Any]]:
        path = AUTHORING_DIR / "auto_overrides.yaml"
        if not path.exists():
            return {}
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        return data if isinstance(data, dict) else {}

    # ---------- 拼音工具 ----------
    @staticmethod
    def _tone_syllable(token: str) -> str:
        token = clean(token).lower()
        token = token.replace("u:", "v").replace("ü", "v")
        if re.search(r"[1-5]$", token):
            token = to_tone(token)
        else:
            # 恢复 ü，避免 clean 误伤；to_tone 输出本身使用 ü
            token = token.replace("v", "ü")
        return clean(token)

    def _syllables_numbered(self, value: str) -> list[str]:
        raw = value.lower().replace("ü", "v").replace("’", "").replace("'", "")
        tokens = re.findall(r"[a-z]+[1-5]?", raw)
        return [self._tone_syllable(t) for t in tokens]

    def _syllables_pinyin_text(self, value: str) -> list[str]:
        tokens = re.findall(r"[A-Za-z\u00c0-\u024f]+[1-5]?", value)
        return [self._tone_syllable(t) for t in tokens]

    def _annotate_default(self, text: str) -> list[str | None]:
        result: list[str | None] = [None] * len(text)
        for m in re.finditer(r"[\u3400-\u4dbf\u4e00-\u9fff]+", text):
            run = m.group(0)
            values = [clean(x[0]) for x in py_pinyin(run, style=PyStyle.TONE, errors="default")]
            if len(values) != len(run):
                return []
            for i, v in enumerate(values):
                result[m.start() + i] = v
        return result

    def _word_py(self, text: str, source: str, raw_pinyin: str = "", raw_numbered: str = "") -> list[str]:
        values: list[str] = []
        if source == "hsk" and raw_numbered:
            values = self._syllables_numbered(raw_numbered)
        elif source in {"mapull", "override"} and raw_pinyin:
            values = self._syllables_pinyin_text(raw_pinyin)
            if len(values) != len(text):
                values = []
        if len(values) != len(text) or not all(is_valid_syllable(v) for v in values):
            fallback = self._annotate_default(text)
            values = [str(x) for x in fallback if x is not None] if len(fallback) == len(text) else []
        return values

    # ---------- 文本工具 ----------
    @staticmethod
    def _hanzi(text: str) -> list[str]:
        return [c for c in text if is_hanzi(c)]

    def _sentence_ok(self, text: str) -> bool:
        if not text or BAD_PATTERN.search(text):
            return False
        for ch in text:
            if not is_hanzi(ch) and ch not in PUNCT_OK:
                return False
        h = self._hanzi(text)
        return 3 <= len(h) <= 15 and all(c in self.level1 for c in h)

    def _safe_text(self, text: str) -> str:
        text = text.strip()
        for bad in self.sensitive:
            if bad and bad in text:
                return ""
        return text

    @staticmethod
    def _normalize_end(text: str) -> str:
        text = text.strip()
        if not text:
            return text
        if text[-1] not in "。！？":
            text += "。"
        return text

    # ---------- 建立索引 ----------
    def _count_corpus_words(self, text: str) -> None:
        """从真实语料中统计常用词，用于替换词典里的冷僻词例。"""
        for token in jieba.cut(text):
            if not (2 <= len(token) <= 4 and all(c in self.level1 for c in token)):
                continue
            chars = set(token) & self.scope
            if not chars:
                continue
            py = self._annotate_default(token)
            if len(py) != len(token) or any(v is None for v in py):
                continue
            values = [clean(str(v)) for v in py]
            for ch in chars:
                idx = list(token).index(ch)
                if is_valid_syllable(values[idx]):
                    self.corpus_counts[ch][token] += 1

    def _build_corpus_words(self) -> None:
        for ch, counts in self.corpus_counts.items():
            for text, count in counts.most_common():
                py = self._annotate_default(text)
                if len(py) != len(text) or any(v is None for v in py):
                    continue
                self.word_index[ch].append(
                    WordCandidate(
                        text=text,
                        py=[clean(str(v)) for v in py],
                        source="corpus",
                        count=count,
                    )
                )

    def _index_words(self) -> None:
        for w in self.hsk_words:
            text = str(w.get("hanzi", "")).strip()
            if not (2 <= len(text) <= 4 and all(c in self.level1 for c in text)):
                continue
            py = self._word_py(text, "hsk", raw_numbered=str(w.get("pinyin_numbered", "")))
            if len(py) != len(text):
                continue
            cand = WordCandidate(
                text=text,
                py=py,
                source="hsk",
                explanation="",
                level_order=int(w.get("level", 7)) if str(w.get("level", "")).isdigit() else 7,
                pos=str(w.get("pos", "")),
            )
            for c in set(text):
                if c in self.scope:
                    self.word_index[c].append(cand)

        for w in self.mapull_words:
            text = str(w.get("word", "")).strip()
            if not (2 <= len(text) <= 4 and all(c in self.level1 for c in text)):
                continue
            py = self._word_py(text, "mapull", raw_pinyin=str(w.get("pinyin", "")))
            if len(py) != len(text):
                continue
            cand = WordCandidate(
                text=text,
                py=py,
                source="mapull",
                explanation=str(w.get("explanation", "")),
                level_order=7,
            )
            for c in set(text):
                if c in self.scope:
                    self.word_index[c].append(cand)

    def _add_sentence(self, char: str, text: str, py: list[str | None], source: str, words: set[str], score: int, reading: str = "") -> None:
        if not self._sentence_ok(text) or char not in self._hanzi(text):
            return
        if len(py) != len(text):
            return
        if any(is_hanzi(ch) and py[i] is None for i, ch in enumerate(text)):
            return
        self.sentence_index[char].append(
            SentenceCandidate(
                text=text,
                py=[str(v) for v in py],
                source=source,
                words=set(words),
                score=score,
                reading=reading,
            )
        )

    def _annotate_with_word(self, text: str, words: list[WordCandidate]) -> list[str | None]:
        overrides: dict[str, list[str]] = {}
        for w in sorted(words, key=lambda x: len(x.text), reverse=True):
            if w.text in text:
                overrides[w.text] = w.py
        return annotate_with_overrides(text, overrides)

    def _index_sentences(self) -> None:
        # HSK 官方例句
        for w in self.hsk_words:
            text = str(w.get("example_zh", "")).strip()
            if not self._safe_text(text) or not self._sentence_ok(text):
                continue
            self._count_corpus_words(text)
            word = str(w.get("hanzi", "")).strip()
            if not (2 <= len(word) <= 4 and word in text):
                continue
            py = self._word_py(word, "hsk", raw_numbered=str(w.get("pinyin_numbered", "")))
            if len(py) != len(word):
                continue
            annotated = annotate_with_overrides(text, {word: py})
            lv = str(w.get("level", "7"))
            lv_num = 7 if not lv.isdigit() else int(lv)
            score = 80 - lv_num + len(self._hanzi(text))
            for c in set(self._hanzi(text)) & self.scope:
                self._add_sentence(c, text, annotated, "hsk", {word}, score)

        # Zhongdex 例句（拼音与汉字严格对齐）
        for line in (UPSTREAM / "zhongdex_sentences.jsonl").read_text(encoding="utf-8").splitlines():
            try:
                item = json.loads(line)
            except json.JSONDecodeError:
                continue
            text = str(item.get("hanzi", "")).strip()
            if not self._safe_text(text) or not self._sentence_ok(text):
                continue
            self._count_corpus_words(text)
            py = self._syllables_numbered(str(item.get("pinyinNumbered", "")))
            if len(py) != len(self._hanzi(text)):
                continue
            annotated: list[str | None] = [None] * len(text)
            idx = 0
            for i, ch in enumerate(text):
                if is_hanzi(ch):
                    annotated[i] = py[idx]
                    idx += 1
            words = {str(x) for x in item.get("words", []) if str(x) in text}
            score = 55 + len(self._hanzi(text))
            for c in set(self._hanzi(text)) & self.scope:
                self._add_sentence(c, text, annotated, "zhongdex", words, score)

        # mapull 词语例句
        for w in self.mapull_words:
            word = str(w.get("word", "")).strip()
            if not (2 <= len(word) <= 4 and all(c in self.level1 for c in word)):
                continue
            ex = w.get("example")
            raw = ex.get("text", "") if isinstance(ex, dict) else str(ex or "")
            raw = raw.replace("～", word).replace("~", word)
            if not raw:
                continue
            py = self._word_py(word, "mapull", raw_pinyin=str(w.get("pinyin", "")))
            if len(py) != len(word):
                continue
            for part in re.split(r"[。！？；\n]+", raw):
                part = part.strip()
                if not part:
                    continue
                part = self._normalize_end(part)
                if not self._safe_text(part) or not self._sentence_ok(part) or word not in part:
                    continue
                annotated = annotate_with_overrides(part, {word: py})
                for c in set(self._hanzi(part)) & self.scope:
                    self._add_sentence(c, part, annotated, "mapull", {word}, 40 + len(self._hanzi(part)))

        # Tatoeba 真实例句（繁体转简体）
        import bz2

        converter = OpenCC("t2s")

        with bz2.open(UPSTREAM / "cmn_sentences.tsv.bz2", "rt", encoding="utf-8") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) < 3:
                    continue
                text = converter.convert(parts[2]).strip()
                if not self._safe_text(text) or not self._sentence_ok(text):
                    continue
                self._count_corpus_words(text)
                annotated = self._annotate_default(text)
                score = 15 + len(self._hanzi(text))
                for c in set(self._hanzi(text)) & self.scope:
                    self._add_sentence(c, text, annotated, "tatoeba", set(), score)

        # 人工整理的兜底例句（含读音分组）
        for char, data in self.overrides.items():
            if char not in self.scope:
                continue
            specs: list[tuple[str, dict[str, Any]]] = [("", data)]
            for key, spec in (data.get("by_reading", {}) or {}).items():
                if isinstance(spec, dict):
                    specs.append((str(key), spec))
            for reading_key, spec in specs:
                for item in spec.get("sentences", []) or []:
                    text = str(item.get("t", item)) if isinstance(item, dict) else str(item)
                    text = self._normalize_end(text)
                    if not self._safe_text(text) or not self._sentence_ok(text):
                        continue
                    words = self._override_words(char)
                    annotated = self._annotate_with_word(text, words)
                    self._add_sentence(char, text, annotated, "override", {w.text for w in words}, 300, reading_key)

    def _words_for_char(self, char: str) -> list[WordCandidate]:
        return self.word_index.get(char, [])

    def _override_for(self, char: str, reading: str) -> dict[str, Any]:
        data = dict(self.overrides.get(char, {}))
        readings = data.get("by_reading", {}) or {}
        spec = readings.get(reading) or readings.get(to_numeric(reading)) or {}
        if isinstance(spec, dict):
            data.update(spec)
        return data

    def _override_words(self, char: str, reading: str = "") -> list[WordCandidate]:
        specs: list[dict[str, Any]] = []
        base = self.overrides.get(char, {})
        if base:
            specs.append(base)
        readings = base.get("by_reading", {}) or {}
        for key, spec in readings.items():
            if not reading or key in {reading, to_numeric(reading)}:
                if isinstance(spec, dict):
                    specs.append(spec)
        out: list[WordCandidate] = []
        seen: set[str] = set()
        for spec in specs:
            for raw in spec.get("words", []) or []:
                text = str(raw.get("t", raw)) if isinstance(raw, dict) else str(raw)
                if not text or char not in text or text in seen:
                    continue
                py = self._word_py(text, "override", raw_pinyin=str(raw.get("pinyin", ""))) if isinstance(raw, dict) else self._annotate_default(text)
                if len(py) != len(text) or not all(is_valid_syllable(str(x)) for x in py):
                    continue
                out.append(WordCandidate(text=text, py=[str(x) for x in py], source="override"))
                seen.add(text)
        return out

    # ---------- 读音与内容 ----------
    def _valid_reading(self, py: str) -> bool:
        py = clean(str(py))
        if not py or re.search(r"[0-9A-Z]", py) or re.search(r"[^a-z\u00c0-\u024f]", py):
            return False
        return is_valid_syllable(py)

    def _readings(self, char: str) -> list[str]:
        if char in READING_OVERRIDES:
            return list(READING_OVERRIDES[char])
        override_readings = self.overrides.get(char, {}).get("readings") or []
        if override_readings:
            return [str(x) for x in override_readings]
        cat = self.catalog_by_char[char]
        base = self.base.get(char, {})
        base_pys = [clean(x) for x in base.get("pinyin", [])]
        result: list[str] = []
        for py in cat.get("pinyin", []):
            py = clean(py)
            if self._valid_reading(py):
                result.append(py)
            else:
                # 目录里有少量损坏拼音（如 diu1、Bkē），用基础字库的正确读音替代
                for alt in base_pys:
                    if self._valid_reading(alt) and to_numeric(alt) == to_numeric(py):
                        if alt not in result:
                            result.append(alt)
                        break
        # 去重（按数字调）；无效读音直接丢弃
        seen: set[str] = set()
        out: list[str] = []
        for py in result:
            key = to_numeric(py)
            if key not in seen:
                seen.add(key)
                out.append(py)
        if not out:
            for py in base_pys:
                if self._valid_reading(py):
                    out.append(py)
                    break
        if not out:
            out = ["a"]
        return out[:5]

    def _reading_support(self, char: str, reading: str) -> tuple[int, int]:
        words = 0
        for w in self._words_for_char(char):
            idx = list(w.text).index(char)
            if idx < len(w.py) and equivalent_reading(reading, char, clean(w.py[idx])):
                words += 1
        sentences = 0
        for s in self.sentence_index.get(char, []):
            for i, ch in enumerate(s.text):
                if ch == char and i < len(s.py) and equivalent_reading(reading, char, clean(s.py[i])):
                    sentences += 1
                    break
        return words, sentences

    def _select_readings(self, char: str) -> list[str]:
        readings = self._readings(char)
        if len(readings) == 1:
            return readings
        supported: list[str] = []
        for py in readings:
            nw, ns = self._reading_support(char, py)
            # 只保留有词语与例句支撑的常见读音；极生僻读音不收
            if nw >= 2 and ns >= 1:
                supported.append(py)
        return supported or readings[:1]

    def _choose_words(self, char: str, reading: str) -> list[WordCandidate]:
        scored: list[tuple[int, WordCandidate]] = []
        for w in self._words_for_char(char):
            idx = list(w.text).index(char)
            if idx >= len(w.py) or not equivalent_reading(reading, char, clean(w.py[idx])):
                continue
            score = 0
            if w.source == "hsk":
                score += 40
                score += max(0, 8 - w.level_order)
                if w.pos and any(k in w.pos for k in ("名", "动", "形")):
                    score += 4
            elif w.source == "corpus":
                # 真实语料中统计到的现代常用词，优先于词典冷僻词
                score += 32 + min(w.count, 12)
            else:
                score += 15
                exp = w.explanation
                for marker in ARCHAIC_STRONG:
                    if marker in exp:
                        score -= 12
                for marker in ARCHAIC_MILD:
                    if marker in exp:
                        score -= 4
                if len(exp) > 25:
                    score -= 5
            score += max(0, 5 - len(w.text))
            # 优先词语本身出现在例句中
            if any(w.text in s.words or w.text in s.text for s in self.sentence_index.get(char, [])):
                score += 6
            # 避免过多超级别用字
            over = 0
            cur_order = LEVEL_ORDER.get(str(self.catalog_by_char[char]["level"]), 7)
            for ch in set(w.text):
                info = self.catalog_by_char.get(ch)
                if info and int(info["levelOrder"]) > cur_order:
                    over += 1
            score -= over * 4
            scored.append((score, w))
        scored.sort(key=lambda x: (-x[0], x[1].text))
        chosen: list[WordCandidate] = []
        seen: set[str] = set()
        for _, w in scored:
            if w.text not in seen:
                seen.add(w.text)
                chosen.append(w)
            if len(chosen) >= 4:
                break
        # 人工整理的词语优先，完全替换自动选词
        override_words = self._override_words(char, reading)
        if override_words:
            filtered: list[WordCandidate] = []
            for w in override_words:
                idx = list(w.text).index(char)
                if idx < len(w.py) and equivalent_reading(reading, char, clean(w.py[idx])):
                    filtered.append(w)
            if filtered:
                return filtered[:4]
        # 极端情况：单字成词
        if len(chosen) < 2:
            py = self._annotate_default(char)
            chosen.append(WordCandidate(text=char, py=[str(py[0])] if py and py[0] else [reading], source="fallback"))
        return chosen[:4]

    def _meaning_clauses(self, char: str, reading: str, words: list[WordCandidate]) -> list[str]:
        override_meanings = self._override_for(char, reading).get("meanings") or []
        if override_meanings:
            return [str(x) for x in override_meanings][:3]
        clauses: list[str] = []
        seen: set[str] = set()

        def add(raw: str, max_len: int = 25) -> None:
            s = self._clean_content(raw)
            if not s or s in seen:
                return
            if any(bad in s for bad in BANNED_MEANING):
                return
            if char in s or BAD_PATTERN.search(s):
                return
            if any(not is_hanzi(c) and c not in "，。；、：！？" for c in s):
                return
            h = self._hanzi(s)
            if not (2 <= len(h) <= max_len) or not all(c in self.level1 for c in h):
                return
            seen.add(s)
            clauses.append(s)

        # 先取所选词语的解释；过长的解释通常只适用于复合词，不适合作为单字释义
        for w in words:
            for part in re.split(r"[。；;]+", w.explanation):
                add(part, max_len=12)
        detail = self.detail.get(char, {})
        for p in detail.get("pronunciations", []):
            pry = clean(str(p.get("pinyin", "")))
            if not equivalent_reading(reading, char, pry):
                continue
            for exp in p.get("explanations", []):
                for part in re.split(r"[。；;]+", str(exp.get("content", ""))):
                    add(part)
        for raw in (self.overrides.get(char, {}).get("meanings", []) or []):
            add(str(raw))
        return clauses[:3]

    @staticmethod
    def _clean_content(raw: str) -> str:
        s = str(raw).strip()
        s = re.sub(r"^\([^)]*\)", "", s)
        s = re.sub(r"^（[^）]*）", "", s)
        s = re.sub(r"\s+", "", s)
        s = s.replace(",", "，").replace(";", "；")
        s = s.strip("()（），；、:： ")
        s = s.rstrip("。").rstrip("）)").rstrip("。")
        return s

    def _make_meanings(self, char: str, reading: str, words: list[WordCandidate]) -> list[dict[str, Any]]:
        clauses = self._meaning_clauses(char, reading, words)
        if not clauses:
            clauses = ["表示相关事物或动作。", "常用于词语之中。"]
        out: list[dict[str, Any]] = []
        for text in clauses[:2]:
            text = self._normalize_end(text)
            py = annotate_with_overrides(text, {})
            if len(py) != len(text) or any(v is None for v in py):
                py = self._annotate_default(text)
            out.append({"t": text, "py": [str(v) if v is not None else None for v in py]})
        return out

    def _make_sentences(self, char: str, reading: str, words: list[WordCandidate]) -> list[dict[str, Any]]:
        scored: list[tuple[int, SentenceCandidate]] = []
        for s in self.sentence_index.get(char, []):
            matches = [
                i
                for i, ch in enumerate(s.text)
                if ch == char and i < len(s.py) and equivalent_reading(reading, char, clean(s.py[i]))
            ]
            if not matches:
                continue
            score = s.score
            if any(w in s.words for w in [x.text for x in words]):
                score += 30
            cur_order = LEVEL_ORDER.get(str(self.catalog_by_char[char]["level"]), 7)
            over = 0
            for ch in set(self._hanzi(s.text)):
                info = self.catalog_by_char.get(ch)
                if info and int(info["levelOrder"]) > cur_order:
                    over += 1
            score -= over * 5
            if over > 2:
                score -= 10
            n = len(self._hanzi(s.text))
            if n < 5:
                score -= 8
            if s.text in self.used_sentences:
                score -= 100
            scored.append((score, s))
        forced = [
            s
            for s in self.sentence_index.get(char, [])
            if s.source == "override" and (not s.reading or s.reading in {reading, to_numeric(reading)})
        ]
        if forced:
            scored = [(400, s) for s in forced]
        scored.sort(key=lambda x: (-x[0], x[1].text))
        chosen: list[SentenceCandidate] = []
        seen: set[str] = set()
        for _, s in scored:
            if s.text in seen:
                continue
            seen.add(s.text)
            chosen.append(s)
            if len(chosen) >= 2:
                break
        if not chosen:
            chosen = self._template_sentences(char, reading, words)
        out: list[dict[str, Any]] = []
        for s in chosen:
            text = self._normalize_end(s.text)
            py = self._annotate_with_word(text, words)
            if len(py) != len(text):
                py = annotate_with_overrides(text, {})
            # 最终注音必须至少有一处本字符合当前读音组，避免 pypinyin 上下文误判
            if not any(
                ch == char and py[i] is not None and equivalent_reading(reading, char, clean(str(py[i])))
                for i, ch in enumerate(text)
            ):
                continue
            out.append({"t": text, "py": [str(v) if v is not None else None for v in py]})
            self.used_sentences.add(text)
            if len(out) >= 2:
                break
        if not out:
            for s in self._template_sentences(char, reading, words):
                text = s.text
                py = self._annotate_with_word(text, words)
                if len(py) != len(text):
                    py = annotate_with_overrides(text, {})
                out.append({"t": text, "py": [str(v) if v is not None else None for v in py]})
                self.used_sentences.add(text)
                if len(out) >= 2:
                    break
        return out

    def _template_sentences(self, char: str, reading: str, words: list[WordCandidate]) -> list[SentenceCandidate]:
        word = words[0] if words else WordCandidate(char, [reading], "fallback")
        pos = ""
        for w in words:
            if w.source == "hsk" and w.pos:
                pos = w.pos
                break
        if "动" in pos:
            texts = [f"他每天都在{word.text}。", f"大家一起{word.text}。"]
        elif "形" in pos:
            texts = [f"这里很{word.text}。", f"他觉得这件事很{word.text}。"]
        elif "名" in pos or "数" in pos or "量" in pos:
            texts = [f"我在书上见过{word.text}。", f"老师讲了{word.text}这个词。"]
        else:
            texts = [f"我在书上见过{word.text}。", f"老师讲了{word.text}的意思。"]
        out: list[SentenceCandidate] = []
        for text in texts:
            if not self._sentence_ok(text):
                continue
            py = self._annotate_with_word(text, [word])
            out.append(SentenceCandidate(text=text, py=[str(x) if x is not None else None for x in py], source="template", words={word.text}, score=1))
        return out[:2]

    # ---------- 生成条目 ----------
    def build_entry(self, char: str) -> dict[str, Any]:
        basic = self.catalog_by_char[char]
        readings = self._select_readings(char)
        reading_items: list[dict[str, Any]] = []
        for reading in readings:
            words = self._choose_words(char, reading)
            reading_items.append(
                {
                    "pinyin": reading,
                    "audio": to_numeric(reading),
                    "meanings": self._make_meanings(char, reading, words),
                    "words": [{"t": w.text, "py": [str(x) for x in w.py]} for w in words],
                    "sentences": self._make_sentences(char, reading, words),
                }
            )
        today = date.today().isoformat()
        return {
            "char": char,
            "level": basic["level"],
            "radical": basic["radical"],
            "strokes": basic["strokes"],
            "readings": reading_items,
            "image": None,
            "status": "published",
            "reviewedBy": "自动生成（程序校验）",
            "reviewedAt": today,
            "notes": "自动生成：依据 HSK 例句、开源词典与真实语料整理；未经人工审核。",
            "source": {
                "meanings": "mapull/chinese-dictionary 释义整理（MIT）",
                "words": "HSK 3.0 词汇（CC BY 4.0）+ mapull/chinese-dictionary（MIT）",
                "sentences": "HSK 官方例句（CC BY 4.0）+ Zhongdex（CC BY-SA 4.0）+ Tatoeba（CC BY 2.0 FR）",
                "audio": "Edge TTS 演示音频",
            },
            "autoGenerated": True,
            "updatedAt": today,
        }


def main() -> None:
    parser = argparse.ArgumentParser(description="自动生成完整单字条目")
    parser.add_argument("--level", action="append", help="只生成指定级别：1–6 或 ext（可重复）")
    parser.add_argument("--char", action="append", help="只生成指定汉字（可重复）")
    parser.add_argument("--dry-run", action="store_true", help="只预览，不写入")
    parser.add_argument("--force", action="store_true", help="覆盖非人工审核的已发布条目")
    args = parser.parse_args()
    ensure_utf8_stdout()

    catalog = load_catalog()
    levels = set(args.level or [])
    scope = {
        c["char"]
        for c in catalog["chars"]
        if (not args.char or c["char"] in args.char)
        and (not levels or c["level"] in levels)
    }
    if not scope:
        raise SystemExit("没有需要生成的汉字，请检查 --level / --char 参数")

    gen = Generator(scope)
    existing = load_char_files()
    created = updated = skipped = 0
    problems: list[str] = []
    for char in sorted(scope, key=lambda c: gen.catalog_by_char[c]["index"]):
        old = existing.get(char)
        if old and old.get("status") in {"checked", "published"}:
            if not old.get("autoGenerated") or not args.force:
                skipped += 1
                continue
        entry = gen.build_entry(char)
        path = CHARS_DIR / char_filename(char)
        content = dump_json(entry)
        if write_if_changed(path, content, args.dry_run):
            if old:
                updated += 1
            else:
                created += 1
        # 基本自检
        for r in entry["readings"]:
            if not (1 <= len(r["meanings"]) <= 3 and 2 <= len(r["words"]) <= 4 and 1 <= len(r["sentences"]) <= 2):
                problems.append(f"{char} [{r['pinyin']}]：释义/词语/例句数量不合规")
            for item in r["meanings"] + r["words"] + r["sentences"]:
                if len(item["py"]) != len(item["t"]):
                    problems.append(f"{char}：注音长度不一致 {item['t']}")

    print(f"范围 {len(scope)} 字：新增 {created}，更新 {updated}，保留已有审核条目 {skipped}。")
    if problems:
        print("发现内容问题：")
        for p in problems[:50]:
            print(" - " + p)
    if args.dry_run:
        print("[dry-run] 未写入任何文件。")
    if problems:
        raise SystemExit(2)


if __name__ == "__main__":
    main()
