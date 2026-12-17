#!/usr/bin/env python3
"""生成单字读音的预制演示音频（MP3，按数字调音节命名）。

用法：
  python scripts/make_audio.py [--dry-run] [--force] [--only xing2,hang2]

- 每个音节只生成一份音频，文件名为数字调：xíng → web/public/audio/xing2.mp3。
- 多音字的不同读音对应不同音节文件，因此前端可按读音组精确播放。
- 同音字共用一个音节音频，录制时选用只有该读音的代表字，避免多音字误读。
- 演示音频由 Edge TTS（zh-CN-XiaoxiaoNeural）合成；正式上线前请按设计文档确认授权或替换为自录音频。
"""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    AUDIO_DIR,
    ensure_utf8_stdout,
    load_catalog,
    load_char_files,
)
from pinyin_util import clean, is_valid_syllable, to_numeric  # noqa: E402

VOICE = "zh-CN-XiaoxiaoNeural"

# 多音字或轻声音节使用固定代表字，保证 TTS 读法正确；同音字共用音节音频。
PREFERRED_REPRESENTATIVE = {
    "de": "的", "le": "了", "men": "们", "me": "么", "ne": "呢", "ba": "吧", "ma": "吗", "a": "啊",
    "zi": "子", "tou": "头", "shang": "上", "hou": "候", "you": "友", "sheng": "生", "xi": "西",
    "huan": "欢", "dao": "道", "bu": "不", "ge": "哥", "di": "弟", "mei": "妹", "li": "里", "liang": "亮", "fang": "方",
    "yī": "衣", "yí": "姨", "yì": "意", "bù": "布", "bú": "不",
    "xíng": "形", "háng": "航", "cháng": "常", "zhǎng": "掌", "lè": "乐", "yuè": "月",
    "hái": "孩", "huán": "环", "zhǐ": "指", "zhī": "知", "zhǒng": "肿", "zhòng": "众",
    "shǎo": "少", "shào": "哨", "jiāo": "交", "jiào": "叫", "wéi": "围", "wèi": "位",
    "jué": "决", "jiào ": "叫", "dì": "地", "dé": "德", "fā": "发", "fà": "珐",
    "kàn": "看", "kān": "刊", "shuō": "说", "chóng": "虫", "zhōng": "钟", "kōng": "空", "kòng": "控",
    "xiāng": "香", "xiàng": "像", "liǎo": "蓼", "hǎo": "好", "hào": "号", "déi": "得",
    "āo": "凹", "tū": "凸", "hú": "壶", "chuāng": "窗", "dī": "低",
}


def collect_needed() -> tuple[dict[str, dict[str, object]], list[str]]:
    """返回（需要生成的音节映射，无法可靠找到代表字的音节列表）。"""
    catalog = load_catalog()
    candidates: dict[str, dict[str, object]] = {}
    singles: dict[str, str] = {}
    for entry in catalog["chars"]:
        for raw in entry["pinyin"]:
            py = clean(raw)
            key = to_numeric(py)
            if not key or not is_valid_syllable(py) or any(c.isdigit() for c in py):
                continue
            if len(entry["pinyin"]) == 1:
                singles.setdefault(py, entry["char"])
            candidates.setdefault(key, {"pinyin": py, "numeric": key, "representative": ""})
    # 已撰写稿件中的全部读音（多音字各读音、轻声）
    authored = load_char_files()
    for entry in authored.values():
        if entry.get("status") == "draft" and str(entry.get("notes", "")).startswith("占位初稿"):
            continue
        for reading in entry.get("readings", []):
            py = clean(reading.get("pinyin", ""))
            if not py or not is_valid_syllable(py) or any(c.isdigit() for c in py):
                continue
            key = to_numeric(py)
            candidates.setdefault(key, {"pinyin": py, "numeric": key, "representative": ""})
            if len(entry.get("readings", [])) == 1:
                singles.setdefault(py, entry["char"])
    needed: dict[str, dict[str, object]] = {}
    skipped: list[str] = []
    for key, item in sorted(candidates.items()):
        py = str(item["pinyin"])
        rep = PREFERRED_REPRESENTATIVE.get(py) or singles.get(py)
        if not rep:
            # 多音字的生僻读音：从已生成条目中找一个该读音的代表字
            for entry in authored.values():
                if any(clean(str(r.get("pinyin", ""))) == py for r in entry.get("readings", [])):
                    rep = entry["char"]
                    break
        if not rep:
            skipped.append(key)
            continue
        item["representative"] = rep
        needed[key] = item
    return needed, skipped


async def synth_one(key: str, item: dict[str, object], force: bool, dry_run: bool, sem: asyncio.Semaphore) -> tuple[str, bool, str]:
    target = AUDIO_DIR / f"{key}.mp3"
    if target.exists() and target.stat().st_size > 1000 and not force:
        return key, False, "已存在"
    if dry_run:
        return key, True, f"将生成（{item['representative']} → {item['pinyin']}）"
    import edge_tts

    text = str(item["representative"])
    async with sem:
        last_err = ""
        for attempt in range(3):
            try:
                comm = edge_tts.Communicate(text, VOICE, rate="-10%")
                await comm.save(str(target))
                if target.exists() and target.stat().st_size > 1000:
                    return key, True, f"{text} → {item['pinyin']}（{target.stat().st_size} 字节）"
                last_err = "文件为空"
            except Exception as exc:  # noqa: BLE001
                last_err = str(exc)
            await asyncio.sleep(1.2 * (attempt + 1))
    return key, False, f"失败：{last_err}"


async def run(args: argparse.Namespace) -> int:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    needed, skipped = collect_needed()
    if args.only:
        wanted = [x.strip() for x in args.only.split(",") if x.strip()]
        needed = {k: v for k, v in needed.items() if k in wanted}
    print(f"需要音节音频 {len(needed)} 个（另有 {len(skipped)} 个生僻音节无可靠代表字，不生成音频），输出目录：{AUDIO_DIR}")
    sem = asyncio.Semaphore(args.concurrency)
    tasks = [synth_one(k, v, args.force, args.dry_run, sem) for k, v in needed.items()]
    created = failed = 0
    for coro in asyncio.as_completed(tasks):
        key, ok, msg = await coro
        tag = "生成" if ok else "跳过"
        if "失败" in msg:
            failed += 1
            tag = "失败"
        elif ok:
            created += 1
        if ok or not msg == "已存在":
            print(f"[{tag}] {key}.mp3：{msg}")
    manifest = {
        "note": "单字读音演示音频清单；由 scripts/make_audio.py 生成。",
        "voice": VOICE,
        "syllables": {k: {"pinyin": v["pinyin"], "representative": v["representative"], "file": f"audio/{k}.mp3"} for k, v in needed.items()},
        "skippedRareSyllables": skipped,
    }
    if not args.dry_run:
        (AUDIO_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"完成：新生成 {created}，已存在 {len(needed) - created - failed}，失败 {failed}。")
    return 1 if failed else 0


def main() -> None:
    parser = argparse.ArgumentParser(description="生成单字读音演示音频")
    parser.add_argument("--dry-run", action="store_true", help="只列出将生成哪些音频")
    parser.add_argument("--force", action="store_true", help="覆盖已存在的音频")
    parser.add_argument("--only", help="只生成指定数字调音节，逗号分隔，如 xing2,hang2")
    parser.add_argument("--concurrency", type=int, default=8)
    args = parser.parse_args()
    ensure_utf8_stdout()
    raise SystemExit(asyncio.run(run(args)))


if __name__ == "__main__":
    main()
