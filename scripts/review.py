"""审核工作流：列出待审条目、通过（已审/已发布）、退回与重新打开。

用法示例：
  python scripts/review.py --list
  python scripts/review.py --all-complete --approve --status published --reviewer 陈老师
  python scripts/review.py --char 行 --status checked
  python scripts/review.py --char 行 --reject --reason "例句需要修改"
  python scripts/review.py --char 行 --reopen
  python scripts/review.py --char 行 --approve --status published --reviewer 陈老师 --dry-run
"""
from __future__ import annotations

import argparse
import datetime as _dt
import sys
from typing import Any

from common import (
    CHARS_DIR,
    char_filename,
    dump_json,
    ensure_utf8_stdout,
    load_catalog,
    load_char_files,
    load_json,
)
from validate import char_is_publishable, is_placeholder, run_validation


def _write_char(entry: dict[str, Any], dry_run: bool) -> bool:
    path = CHARS_DIR / char_filename(entry["char"])
    new_text = dump_json(entry)
    old_text = path.read_text(encoding="utf-8") if path.exists() else None
    if old_text == new_text:
        return False
    if not dry_run:
        path.write_text(new_text, encoding="utf-8", newline="\n")
    return True


def _ordered(entries: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    catalog = {c["char"]: c for c in load_catalog()["chars"]}
    return sorted(entries.values(), key=lambda e: (catalog.get(e["char"], {}).get("levelOrder", 99), ord(e["char"])))


def cmd_list(args: argparse.Namespace) -> int:
    entries = load_char_files()
    catalog = {c["char"]: c for c in load_catalog()["chars"]}
    rows: list[dict[str, Any]] = []
    for entry in _ordered(entries):
        ch = entry["char"]
        placeholder = is_placeholder(entry)
        if args.authored_only and placeholder:
            continue
        if args.status and entry["status"] not in args.status:
            continue
        rows.append(entry)
    if not rows:
        print("没有符合条件的条目。")
        return 0
    counts: dict[str, int] = {}
    for e in rows:
        counts[e["status"]] = counts.get(e["status"], 0) + 1
    print(f"共 {len(rows)} 条：草案 {counts.get('draft', 0)}，已审 {counts.get('checked', 0)}，已发布 {counts.get('published', 0)}")
    print("汉字  级别  状态      读音                      审核人/日期            备注")
    for e in rows:
        ch = e["char"]
        review = " ".join(x for x in [e.get("reviewedBy", ""), e.get("reviewedAt", "")] if x)
        if is_placeholder(e):
            readings = "（占位）"
            note = "占位初稿"
        else:
            readings = "、".join(r["pinyin"] for r in e.get("readings", []))
            note = "已撰稿"
        print(f"{ch}    {str(catalog.get(ch, {}).get('level', e.get('level'))):<4}  {e['status']:<8}  {readings:<24}  {review:<22}  {note}")
    return 0


def _resolve_targets(args: argparse.Namespace, entries: dict[str, dict[str, Any]]) -> tuple[list[str], list[str]]:
    targets: list[str] = []
    errors: list[str] = []
    if args.char:
        for ch in args.char:
            if len(ch) != 1:
                errors.append(f"“{ch}”不是单个汉字")
            elif ch not in entries:
                errors.append(f"目录中不存在单字文件：{ch}")
            elif ch not in targets:
                targets.append(ch)
    if args.all_complete:
        for ch, e in entries.items():
            if not is_placeholder(e) and ch not in targets:
                targets.append(ch)
    if not targets:
        errors.append("请用 --char 指定汉字，或使用 --all-complete 选择全部已撰稿条目。")
    return targets, errors


def main() -> None:
    parser = argparse.ArgumentParser(description="内容审核工作流（通过、退回、重新打开）")
    parser.add_argument("--list", action="store_true", help="列出条目")
    parser.add_argument("--char", action="append", help="指定汉字（可重复）")
    parser.add_argument("--all-complete", action="store_true", help="选择全部已撰稿（非占位）条目")
    parser.add_argument("--status", action="append", help="配合 --list 过滤状态；或配合 --approve 指定目标状态（checked 或 published）")
    parser.add_argument("--approve", action="store_true", help="审核通过")
    parser.add_argument("--reject", action="store_true", help="退回为草案")
    parser.add_argument("--reopen", action="store_true", help="重新打开为草案（移除审核信息）")
    parser.add_argument("--reviewer", default="", help="审核人（通过时必填）")
    parser.add_argument("--date", default="", help="审核日期 YYYY-MM-DD（默认为今天）")
    parser.add_argument("--reason", default="", help="退回原因（退回时必填）")
    parser.add_argument("--authored-only", action="store_true", help="配合 --list，只显示已撰稿条目")
    parser.add_argument("--dry-run", action="store_true", help="只显示将要做的修改，不写入文件")
    args = parser.parse_args()
    ensure_utf8_stdout()

    if args.list:
        return cmd_list(args)

    actions = [name for name, on in (("approve", args.approve), ("reject", args.reject), ("reopen", args.reopen)) if on]
    if len(actions) != 1:
        parser.error("请指定且只指定一种操作：--approve、--reject 或 --reopen（或使用 --list 查看）。")
    action = actions[0]

    if action == "approve":
        target_status = None
        for value in args.status or ["checked"]:
            if value in {"checked", "published"}:
                target_status = value
        if target_status is None:
            parser.error("--approve 的 --status 只能是 checked 或 published。")
        if not args.reviewer.strip():
            parser.error("审核通过必须提供 --reviewer。")
    elif args.status:
        parser.error("--status 过滤只用于 --list；批准时请配合 --approve 使用。")

    if action == "reject" and not args.reason.strip():
        parser.error("退回必须提供 --reason。")

    if args.date:
        try:
            _dt.date.fromisoformat(args.date)
        except ValueError:
            parser.error("--date 必须是 YYYY-MM-DD 格式。")
        date_value = args.date
    else:
        date_value = _dt.date.today().isoformat()

    entries = load_char_files()
    targets, errors = _resolve_targets(args, entries)
    if errors:
        for e in errors:
            print(f"错误：{e}", file=sys.stderr)
        return 2

    # 校验范围限定为目标字；跨字重复与二跳循环由校验器在全部已加载条目上判断。
    report = run_validation(targets, None, write_reports=False, dry_run=True)

    changed: list[str] = []
    skipped: list[str] = []
    failed: list[str] = []
    updates: list[tuple[str, dict[str, Any]]] = []

    for ch in targets:
        entry = entries[ch]
        if is_placeholder(entry):
            failed.append(f"{ch}：占位草案尚未撰稿，不能执行该操作。")
            continue
        new_entry = {k: v for k, v in entry.items()}
        old_status = entry.get("status", "draft")

        if action == "approve":
            ok, blocking = char_is_publishable(report, ch)
            if not ok:
                detail = "；".join(f"[{b['rule']}] {b['message']}" for b in blocking[:5])
                failed.append(f"{ch}：存在阻止发布的问题，未通过：{detail}")
                continue
            if old_status == target_status and new_entry.get("reviewedBy") == args.reviewer.strip() and new_entry.get("reviewedAt") == date_value:
                skipped.append(f"{ch}：已是 {target_status}，无变化。")
                continue
            # 已发布条目只有重新打开后才能再次修改审核信息（避免无意中把已发布降级或覆盖审核记录）。
            if old_status == "published" and target_status == "checked":
                failed.append(f"{ch}：条目已发布，如需降级请先 --reopen。")
                continue
            new_entry["status"] = target_status
            new_entry["reviewedBy"] = args.reviewer.strip()
            new_entry["reviewedAt"] = date_value
            new_entry["updatedAt"] = date_value
        elif action == "reject":
            if old_status == "draft":
                skipped.append(f"{ch}：已是草案，无需退回。")
                continue
            if old_status == "published":
                failed.append(f"{ch}：条目已发布，请先 --reopen 再退回。")
                continue
            new_entry["status"] = "draft"
            new_entry.pop("reviewedBy", None)
            new_entry.pop("reviewedAt", None)
            new_entry["updatedAt"] = date_value
            prev = new_entry.get("notes", "").strip()
            note = f"{date_value} 退回（{args.reviewer.strip() or '审核人'}）：{args.reason.strip()}"
            new_entry["notes"] = f"{prev}\n{note}".strip() if prev else note
        else:  # reopen
            if old_status == "draft" and "reviewedBy" not in new_entry and "reviewedAt" not in new_entry:
                skipped.append(f"{ch}：已是草案且没有审核信息，无变化。")
                continue
            new_entry["status"] = "draft"
            new_entry.pop("reviewedBy", None)
            new_entry.pop("reviewedAt", None)
            new_entry["updatedAt"] = date_value
            prev = new_entry.get("notes", "").strip()
            note = f"{date_value} 重新打开"
            new_entry["notes"] = f"{prev}\n{note}".strip() if prev else note
        updates.append((ch, new_entry))

    for ch, new_entry in updates:
        if _write_char(new_entry, args.dry_run):
            changed.append(ch)
        else:
            skipped.append(f"{ch}：内容未变化。")

    verb = {"approve": "通过", "reject": "退回", "reopen": "重新打开"}[action]
    label = {"approve": f"通过并设为 {target_status}" if action == "approve" else verb, "reject": verb, "reopen": verb}[action]
    prefix = "（演练，未写入）" if args.dry_run else ""
    print(f"{label}{prefix}：修改 {len(changed)} 字，跳过 {len(skipped)} 字，失败 {len(failed)} 字。")
    if changed:
        print("已修改：" + "、".join(changed))
    for s in skipped:
        print("跳过：" + s)
    for f in failed:
        print("失败：" + f, file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
