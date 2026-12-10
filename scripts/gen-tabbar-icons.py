# -*- coding: utf-8 -*-
"""
生成 tabBar 图标（81 x 81 PNG，透明背景）

小程序 tabBar 图标规范：81px x 81px，PNG，透明底，未选中/选中两套。

做法：先用 L 模式蒙版画"实心图形"，再用黑色把内部细节"挖空"（日历格子、肩膀下缘等），
最后按颜色上色。相比描边图标，小尺寸下更清晰，也不会出现描边端点的小疙瘩。
4 倍超采样后缩放，保证边缘平滑。

用法：python scripts/gen-tabbar-icons.py
输出：miniprogram/images/tabbar/*.png
"""

import os
from PIL import Image, ImageDraw

SIZE = 81
SCALE = 4
S = SIZE * SCALE

COLOR_IDLE = (138, 143, 152)     # #8A8F98
COLOR_ACTIVE = (30, 156, 138)    # #1E9C8A

OUT_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "miniprogram", "images", "tabbar",
)

WHITE = 255
BLACK = 0


def r(v):
    """把 81 坐标系下的数值换算成超采样后的像素"""
    return v * SCALE


def box(x1, y1, x2, y2):
    return [r(x1), r(y1), r(x2), r(y2)]


def icon_calendar(d, color=WHITE):
    """日历：今日菜谱"""
    # 顶部挂环
    d.rounded_rectangle(box(24, 9, 30, 26), radius=r(3), fill=color)
    d.rounded_rectangle(box(51, 9, 57, 26), radius=r(3), fill=color)
    # 卡片主体
    d.rounded_rectangle(box(13, 20, 68, 69), radius=r(9), fill=color)
    # 挖空：表头分隔线
    d.rectangle(box(13, 34, 68, 38), fill=BLACK)
    # 挖空：日期格子（3 + 2）
    for cx in (26, 40.5, 55):
        d.ellipse(box(cx - 4, 45 - 4, cx + 4, 45 + 4), fill=BLACK)
    for cx in (26, 40.5):
        d.ellipse(box(cx - 4, 57 - 4, cx + 4, 57 + 4), fill=BLACK)


def icon_lunchbox(d, color=WHITE):
    """餐盒：订餐"""
    # 提手
    d.arc(box(28, 16, 53, 42), start=180, end=360, fill=color, width=r(6))
    # 盒身（上宽下窄）
    d.polygon(
        [(r(17), r(30)), (r(64), r(30)), (r(58), r(70)), (r(23), r(70))],
        fill=color,
    )
    # 挖空：盒盖分隔线
    d.rectangle(box(20, 41, 61, 45), fill=BLACK)


def icon_chart(d, color=WHITE):
    """柱状图：营养统计"""
    d.rounded_rectangle(box(12, 64, 69, 69), radius=r(2.5), fill=color)
    for cx, top in ((24, 40), (40.5, 27), (57, 17)):
        d.rounded_rectangle(box(cx - 4.5, top, cx + 4.5, 64), radius=r(4.5), fill=color)


def icon_person(d, color=WHITE):
    """人像：我的"""
    d.ellipse(box(29, 14, 52, 37), fill=color)
    # 肩膀：半圆后切平下缘
    d.pieslice(box(13, 41, 68, 94), start=180, end=360, fill=color)
    d.rectangle(box(0, 68, 81, 81), fill=BLACK)


ICONS = {
    "home": icon_calendar,
    "order": icon_lunchbox,
    "stats": icon_chart,
    "mine": icon_person,
}


def render(painter, color):
    mask = Image.new("L", (S, S), 0)
    draw = ImageDraw.Draw(mask)
    painter(draw)
    mask = mask.resize((SIZE, SIZE), Image.LANCZOS)
    img = Image.new("RGBA", (SIZE, SIZE), color + (0,))
    img.putalpha(mask)
    return img


def main():
    if not os.path.isdir(OUT_DIR):
        os.makedirs(OUT_DIR)

    for name, painter in ICONS.items():
        for suffix, color in (("", COLOR_IDLE), ("-active", COLOR_ACTIVE)):
            img = render(painter, color)
            path = os.path.join(OUT_DIR, name + suffix + ".png")
            img.save(path, "PNG", optimize=True)
            print("generated", path)


if __name__ == "__main__":
    main()
