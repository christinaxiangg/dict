"""生成站点图标（PWA 图标、apple-touch-icon）。需要 Pillow 与系统自带中文字体。

用法：python scripts/make_icons.py
输出：web/public/icons/icon-192.png、icon-512.png、maskable-512.png、apple-touch-icon.png
"""
from __future__ import annotations

import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "web", "public", "icons")
FONT_CANDIDATES = [
    r"C:\Windows\Fonts\msyhbd.ttc",
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/System/Library/Fonts/PingFang.ttc",
]
BG = (15, 107, 102, 255)  # 深青绿 #0f6b66
BG_DARK = (10, 78, 74, 255)
PAPER = (255, 251, 240, 255)
ACCENT = (178, 58, 43, 255)  # 朱红 #b23a2b


def find_font() -> str:
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return path
    raise SystemExit("找不到可用的中文字体，请安装 Noto Sans CJK 或在 FONT_CANDIDATES 中添加字体路径。")


def rounded_icon(size: int, glyph_ratio: float, font_path: str, radius_ratio: float = 0.22) -> Image.Image:
    scale = 2
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    radius = int(s * radius_ratio)
    # 主体圆角方块
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=radius, fill=BG)
    # 底部深色弧带，增加层次
    d.rounded_rectangle([0, int(s * 0.78), s - 1, s - 1], radius=radius, fill=BG_DARK)
    d.rectangle([0, int(s * 0.78), s - 1, int(s * 0.90)], fill=BG_DARK)
    # 右上朱红小方印
    seal = int(s * 0.13)
    sx, sy = int(s * 0.72), int(s * 0.12)
    d.rounded_rectangle([sx, sy, sx + seal, sy + seal], radius=int(seal * 0.22), fill=ACCENT)
    # 中间白色“汉”字
    font_size = int(s * glyph_ratio)
    font = ImageFont.truetype(font_path, font_size)
    bbox = d.textbbox((0, 0), "汉", font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (s - tw) // 2 - bbox[0]
    ty = (s - th) // 2 - bbox[1] - int(s * 0.02)
    d.text((tx, ty), "汉", font=font, fill=PAPER)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    font_path = find_font()
    rounded_icon(192, 0.58, font_path).save(os.path.join(OUT_DIR, "icon-192.png"))
    rounded_icon(512, 0.58, font_path).save(os.path.join(OUT_DIR, "icon-512.png"))
    # maskable 图标：满底、内缩安全区
    mask = rounded_icon(512, 0.46, font_path, radius_ratio=0.0)
    mask.save(os.path.join(OUT_DIR, "maskable-512.png"))
    rounded_icon(180, 0.58, font_path).convert("RGB").save(os.path.join(OUT_DIR, "apple-touch-icon.png"))
    print("图标已生成：", ", ".join(sorted(os.listdir(OUT_DIR))))


if __name__ == "__main__":
    sys.exit(main())
