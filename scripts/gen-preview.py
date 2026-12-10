# -*- coding: utf-8 -*-
"""
生成 README 用的界面预览图（docs/preview.svg）

为什么用脚本画而不是截图：没有真机/开发者工具的环境下，用 SVG 复刻关键界面
能保证预览与实际布局、配色、字号一致（数值直接从 WXSS 里取），
tabBar 图标直接内嵌真实 PNG，二维码用 utils/qrcode.js 生成的真实矩阵。

用法：node scripts/gen-qr-matrix.js 482913 > .tmp/qr.json && python scripts/gen-preview.py
"""

import base64
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "preview.svg")
TAB_DIR = os.path.join(ROOT, "miniprogram", "images", "tabbar")

GREEN = "#1E9C8A"
INK = "#1F2329"
MUTED = "#8A8F98"
SUB = "#5A6270"
BG = "#F4F6F7"
LINE = "#EEF0F2"
WHITE = "#FFFFFF"

PHONE_W = 280
PHONE_H = 600
NAV_H = 56
TAB_H = 60
BODY_TOP = NAV_H
BODY_BOTTOM = PHONE_H - TAB_H


def esc(text):
    return (
        str(text)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


class Svg:
    def __init__(self):
        self.parts = []

    def add(self, s):
        self.parts.append(s)

    def rect(self, x, y, w, h, rx=0, fill=WHITE, stroke=None, opacity=None):
        extra = ""
        if stroke:
            extra += ' stroke="%s"' % stroke
        if opacity is not None:
            extra += ' opacity="%s"' % opacity
        self.add(
            '<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="%s"%s/>'
            % (x, y, w, h, rx, fill, extra)
        )

    def text(self, x, y, content, size=13, fill=INK, weight="400", anchor="start"):
        self.add(
            '<text x="%.1f" y="%.1f" font-size="%s" fill="%s" font-weight="%s" text-anchor="%s">%s</text>'
            % (x, y, size, fill, weight, anchor, esc(content))
        )

    def circle(self, cx, cy, r, fill=WHITE, stroke=None):
        extra = ' stroke="%s"' % stroke if stroke else ""
        self.add('<circle cx="%.1f" cy="%.1f" r="%.1f" fill="%s"%s/>' % (cx, cy, r, fill, extra))

    def line(self, x1, y1, x2, y2, stroke=LINE, width=1):
        self.add(
            '<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="%s" stroke-width="%s"/>'
            % (x1, y1, x2, y2, stroke, width)
        )

    def raw(self, s):
        self.add(s)


def icon_data(name):
    path = os.path.join(TAB_DIR, name + ".png")
    with open(path, "rb") as f:
        return "data:image/png;base64," + base64.b64encode(f.read()).decode()


ICONS = {}


def phone(svg, x, title):
    svg.rect(x, 20, PHONE_W, PHONE_H, rx=26, fill=BG, stroke="#E3E6EA")
    svg.raw(
        '<path d="M%.1f 46 Q%.1f 20 %.1f 20 H%.1f Q%.1f 20 %.1f 46 V76 H%.1f Z" fill="%s"/>'
        % (x, x, x + 26, x + PHONE_W - 26, x + PHONE_W, x + PHONE_W, x, GREEN)
    )
    svg.text(x + PHONE_W / 2, 55, title, size=16, fill=WHITE, weight="500", anchor="middle")


def tabbar(svg, x, active):
    top = 20 + BODY_BOTTOM
    svg.rect(x, top, PHONE_W, TAB_H, fill=WHITE)
    svg.line(x, top, x + PHONE_W, top, stroke=LINE)
    items = [("home", "今日菜谱"), ("order", "订餐"), ("stats", "营养统计"), ("mine", "我的")]
    for i, (key, label) in enumerate(items):
        cx = x + PHONE_W / 8 * (2 * i + 1)
        on = key == active
        icon = ICONS[key + ("-active" if on else "")]
        svg.raw(
            '<image x="%.1f" y="%.1f" width="22" height="22" href="%s" xlink:href="%s"/>'
            % (cx - 11, top + 9, icon, icon)
        )
        svg.text(cx, top + 48, label, size=10, fill=GREEN if on else MUTED,
                 weight="500" if on else "400", anchor="middle")


def date_chips(svg, x, y):
    chips = [("今天", True), ("明天", False), ("12/13", False)]
    for i, (label, on) in enumerate(chips):
        cx = x + 14 + i * 84
        svg.rect(cx, y, 74, 42, rx=10, fill=GREEN if on else WHITE)
        svg.text(cx + 37, y + 19, label, size=12, fill=WHITE if on else INK, anchor="middle")
        svg.text(cx + 37, y + 33, "周四" if on else "周五", size=9,
                 fill="#D9F0EB" if on else MUTED, anchor="middle")


def meal_tabs(svg, x, y):
    svg.rect(x + 14, y, 252, 36, rx=10, fill=WHITE)
    svg.rect(x + 96, y + 4, 88, 28, rx=8, fill="#EAF6F4")
    for label, on, cx in (("早餐", False, x + 55), ("午餐", True, x + 140), ("晚餐", False, x + 224)):
        svg.text(cx, y + 23, label, size=12, fill=GREEN if on else SUB,
                 weight="500" if on else "400", anchor="middle")


def dish_tile(svg, x, y, emoji, bg, size=34):
    svg.rect(x, y, size, size, rx=8, fill=bg)
    svg.text(x + size / 2, y + size / 2 + 5, emoji, size=18, anchor="middle")


def screen_menu(svg, x):
    phone(svg, x, "今日菜谱")
    date_chips(svg, x, 92)
    meal_tabs(svg, x, 146)

    # 餐次信息卡
    svg.rect(x + 14, 194, 252, 64, rx=10, fill=WHITE)
    svg.text(x + 28, 218, "午餐 · 2026-12-10", size=13, weight="500")
    svg.rect(x + 190, 205, 62, 20, rx=6, fill="#EAF6F4")
    svg.text(x + 221, 219, "可预订", size=10, fill=GREEN, anchor="middle")
    svg.text(x + 28, 240, "订餐截止 11:00 · 已订 12/80 份", size=10, fill=MUTED)

    # 菜品卡（带缩略图 + 评分）
    dishes = [
        ("🍗", "#FDECEC", "香菇滑鸡", "210 kcal", "荤菜 · 1份(150g)", "★ 4.6 · 12 人评价", "蛋白质 24g  脂肪 10g  碳水 5g"),
        ("🥬", "#EAF6F4", "清炒时蔬", "88 kcal", "素菜 · 1份(200g)", "★ 4.2 · 9 人评价", "蛋白质 3g  脂肪 5g  碳水 8g"),
    ]
    y = 268
    for emoji, bg, name, kcal, meta, rating, macro in dishes:
        svg.rect(x + 14, y, 252, 84, rx=10, fill=WHITE)
        dish_tile(svg, x + 26, y + 16, emoji, bg, 34)
        svg.text(x + 70, y + 28, name, size=13, weight="500")
        svg.text(x + 252, y + 28, kcal, size=12, fill=GREEN, anchor="end")
        svg.text(x + 70, y + 44, meta, size=10, fill=MUTED)
        svg.text(x + 70, y + 58, rating, size=9, fill="#B4741A")
        svg.line(x + 26, y + 64, x + 252, y + 64, stroke="#F0F1F3")
        svg.text(x + 26, y + 77, macro, size=9, fill=SUB)
        y += 92

    svg.rect(x + 14, 492, 252, 40, rx=10, fill=GREEN)
    svg.text(x + 140, 518, "去订餐", size=14, fill=WHITE, anchor="middle")
    tabbar(svg, x, "home")


def screen_order(svg, x):
    phone(svg, x, "订餐")
    date_chips(svg, x, 92)
    meal_tabs(svg, x, 146)

    svg.rect(x + 14, 194, 252, 48, rx=10, fill=WHITE)
    svg.text(x + 28, 214, "午餐 · 2026-12-10", size=12, weight="500")
    svg.text(x + 28, 231, "订餐截止 11:00 · 每道菜最多 3 份", size=10, fill=MUTED)

    rows = [("🍚", "#FFF3E0", "米饭", "1碗(150g) · 174 kcal", 1),
            ("🍗", "#FDECEC", "香菇滑鸡", "1份(150g) · 210 kcal", 2),
            ("🥬", "#EAF6F4", "清炒时蔬", "1份(200g) · 88 kcal", 0)]
    y = 254
    for emoji, bg, name, meta, qty in rows:
        svg.rect(x + 14, y, 252, 52, rx=10, fill=WHITE)
        dish_tile(svg, x + 26, y + 10, emoji, bg, 32)
        svg.text(x + 68, y + 22, name, size=12, weight="500")
        svg.text(x + 68, y + 38, meta, size=10, fill=MUTED)
        # 步进器
        for i, label in enumerate(["-", str(qty), "+"]):
            cx = x + 196 + i * 26
            if label == "-":
                svg.circle(cx, y + 26, 9, fill=WHITE, stroke=GREEN if qty else "#D5D8DC")
            elif label == "+":
                svg.circle(cx, y + 26, 9, fill=WHITE, stroke=GREEN)
            svg.text(cx, y + 30, label, size=12,
                     fill=(GREEN if (label != "-" or qty) else "#C4C7CC"), anchor="middle")
        y += 56

    # 营养小计
    svg.rect(x + 14, y, 252, 84, rx=10, fill=WHITE)
    svg.text(x + 28, y + 20, "本餐营养小计", size=12, weight="500")
    bars = [("能量", "570 / 2214 kcal", 26, GREEN), ("蛋白质", "31 / 83 g", 37, GREEN),
            ("钠", "830 / 2000 mg", 42, "#F5A623")]
    by = y + 28
    for label, value, pct, color in bars:
        svg.text(x + 28, by + 8, label, size=9, fill=SUB)
        svg.text(x + 252, by + 8, value, size=9, fill=INK, anchor="end")
        svg.rect(x + 28, by + 13, 224, 5, rx=2.5, fill=LINE)
        svg.rect(x + 28, by + 13, 224 * pct / 100, 5, rx=2.5, fill=color)
        by += 18

    svg.rect(x + 14, 510, 252, 40, rx=10, fill=GREEN)
    svg.text(x + 140, 536, "提交订餐（3 份）", size=14, fill=WHITE, anchor="middle")
    tabbar(svg, x, "order")


def screen_code(svg, x, matrix):
    phone(svg, x, "取餐码")
    svg.rect(x + 14, 92, 252, 272, rx=10, fill=WHITE)
    svg.text(x + 140, 116, "取餐码", size=10, fill=MUTED, anchor="middle")
    svg.text(x + 140, 152, "482913", size=32, fill=GREEN, weight="500", anchor="middle")
    svg.text(x + 140, 172, "2026-12-10 午餐 · 待取餐", size=10, fill=MUTED, anchor="middle")

    # 真实二维码矩阵
    size = len(matrix)
    cell = 6
    qr_w = size * cell
    qx = x + (PHONE_W - qr_w) / 2
    qy = 184
    svg.rect(qx - 6, qy - 6, qr_w + 12, qr_w + 12, rx=4, fill=WHITE)
    for r, row in enumerate(matrix):
        for c, v in enumerate(row):
            if v:
                svg.rect(qx + c * cell, qy + r * cell, cell, cell, fill=INK)

    svg.rect(x + 24, qy + qr_w + 10, 232, 32, rx=8, fill="#F0F1F3")
    svg.text(x + 140, qy + qr_w + 24, "取餐时向管理员出示二维码", size=9, fill=SUB, anchor="middle")
    svg.text(x + 140, qy + qr_w + 36, "核销后计入营养统计", size=9, fill=SUB, anchor="middle")

    # 菜品明细
    svg.text(x + 14, 386, "菜品明细", size=11, fill=SUB, weight="500")
    svg.rect(x + 14, 396, 252, 106, rx=10, fill=WHITE)
    items = [("米饭 × 1", "174 kcal/份"), ("香菇滑鸡 × 2", "420 kcal/份"),
             ("清炒时蔬 × 1", "88 kcal/份"), ("合计能量", "682 kcal")]
    iy = 414
    for label, value in items:
        svg.text(x + 28, iy, label, size=11, fill=SUB if label != "合计能量" else INK)
        svg.text(x + 252, iy, value, size=11, fill=INK, anchor="end")
        if label != "合计能量":
            svg.line(x + 28, iy + 8, x + 252, iy + 8, stroke=LINE)
        iy += 26

    svg.rect(x + 14, 512, 252, 40, rx=10, fill="#FDECEC")
    svg.text(x + 140, 538, "取消订单", size=14, fill="#D93026", anchor="middle")
    tabbar(svg, x, "order")


def screen_stats(svg, x):
    phone(svg, x, "营养统计")
    # 今日摄入
    svg.rect(x + 14, 92, 252, 116, rx=10, fill=WHITE)
    svg.text(x + 28, 116, "今日已核销摄入", size=12, weight="500")
    svg.text(x + 252, 116, "1240 / 2214 kcal", size=10, fill=MUTED, anchor="end")
    svg.rect(x + 28, 126, 224, 8, rx=4, fill=LINE)
    svg.rect(x + 28, 126, 224 * 0.56, 8, rx=4, fill=GREEN)

    macros = [("蛋白质", "52 / 83 g", 0.63), ("脂肪", "38 / 61 g", 0.62), ("钠", "1620 / 2000 mg", 0.81)]
    my = 156
    for label, value, ratio in macros:
        svg.text(x + 28, my, label, size=9, fill=SUB)
        svg.text(x + 252, my, value, size=9, fill=INK, anchor="end")
        svg.rect(x + 28, my + 5, 224, 5, rx=2.5, fill=LINE)
        svg.rect(x + 28, my + 5, 224 * ratio, 5, rx=2.5,
                 fill=GREEN if ratio < 0.85 else "#F5A623")
        my += 20

    # 近 7 天趋势
    svg.text(x + 14, 232, "近 7 天能量趋势", size=11, fill=SUB, weight="500")
    svg.rect(x + 14, 242, 252, 150, rx=10, fill=WHITE)
    values = [1680, 1520, 1980, 1740, 0, 1860, 1240]
    labels = ["12/04", "12/05", "12/06", "12/07", "12/08", "12/09", "今天"]
    max_v = 2214
    base_y = 356
    bar_w = 18
    for i, v in enumerate(values):
        bx = x + 28 + i * 32
        h = max(3, v / max_v * 96)
        color = GREEN if i < len(values) - 1 else "#7ED0C2"
        svg.rect(bx, base_y - h, bar_w, h, rx=4, fill=color if v else LINE)
        svg.text(bx + bar_w / 2, base_y + 14, labels[i], size=8, fill=MUTED, anchor="middle")
        if v:
            svg.text(bx + bar_w / 2, base_y - h - 5, str(v), size=8, fill=SUB, anchor="middle")
    svg.line(x + 28, base_y, x + 252, base_y, stroke=LINE)

    # 供能比
    svg.text(x + 14, 414, "三大营养素供能比", size=11, fill=SUB, weight="500")
    svg.rect(x + 14, 424, 252, 74, rx=10, fill=WHITE)
    ratio = [("蛋白质", "17%", "#1E9C8A"), ("脂肪", "28%", "#F5A623"), ("碳水", "55%", "#3A6BC4")]
    rx0 = x + 28
    total_w = 224
    for label, pct, color in ratio:
        w = total_w * int(pct.strip("%")) / 100
        svg.rect(rx0, 444, w, 10, fill=color)
        rx0 += w
    lx = x + 28
    for label, pct, color in ratio:
        svg.circle(lx + 4, 476, 4, fill=color)
        svg.text(lx + 13, 479, label + " " + pct, size=9, fill=SUB)
        lx += 78

    tabbar(svg, x, "stats")


def main():
    qr_path = os.path.join(ROOT, ".tmp", "qr.json")
    matrix = None
    if os.path.exists(qr_path):
        with open(qr_path, encoding="utf-8") as f:
            matrix = json.load(f)
    if not matrix:
        # 兜底：没有真实矩阵时不画二维码
        matrix = [[0] * 21 for _ in range(21)]

    for name in ("home", "home-active", "order", "order-active",
                 "stats", "stats-active", "mine", "mine-active"):
        ICONS[name] = icon_data(name)

    svg = Svg()
    svg.raw(
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
        'viewBox="0 0 1250 640" width="1250" height="640" '
        'font-family="PingFang SC, Microsoft YaHei, Helvetica Neue, Arial, sans-serif">'
    )
    svg.rect(0, 0, 1250, 640, fill=WHITE)

    xs = [20, 330, 640, 950]
    screen_menu(svg, xs[0])
    screen_order(svg, xs[1])
    screen_code(svg, xs[2], matrix)
    screen_stats(svg, xs[3])

    svg.raw("</svg>")

    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(svg.parts))
    print("written", OUT)


if __name__ == "__main__":
    main()
