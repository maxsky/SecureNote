# /// script
# requires-python = ">=3.13"
# dependencies = ["skia-pathops==0.9.2", "fonttools==4.69.1"]
# ///
"""App 的启动图标：用路径运算算出图形，写成 Android 的矢量图和自适应图标（docs/15-mobile-client.md 第 2.1 节）。

两套图标，用户在设置里切换（清单里的两个 activity-alias，一次只启用一个）：
- nib：B「笔尖里的钥匙孔」，默认；
- note_lock：C「带锁的便签」。

图形最早是用 SVG 加遮罩画的。Android 的矢量图不支持遮罩，镂空要先做布尔运算，合成一条路径。
自适应图标的画布是 108×108，启动器只显示中间 72×72，图形要落在直径 66 的安全区里。
图形按外框放在画布正中（place）：笔尖的外框 34.2 见方，便签高 36.7。2026-12-01 用户看了审核稿后定的：
原来笔尖偏右上约 5、便签偏上 1.6，两个都偏大，居中后缩到原来的 82%（同一个前景在圆形遮罩里显得比圆角方形里大，
按圆形里看着合适的大小定）。
前景和单色层（Android 13 起的主题图标）共用同一个矢量图：单色层只看透明度，颜色由系统决定。

用法（仓库根目录）：uv run apps/mobile/tool/launcher_icons.py [--svg 目录] [--brand]
--svg 另把每套图标写成一张 SVG（背景加图形，整张画布），用来预览、和设计稿对比。
--brand 另把默认的笔尖写成官网和 Web 版用的标志（packages/shared/brand，2026-12-06 起三边统一）：
  icons/nib.svg 只有图形、颜色跟着文字（@nuxt/icon 的自定义图标集 sn），icon.svg 是蓝底圆角方块加白色图形
  （网站图标、分享卡片上的标志；PNG 由 packages/shared/brand/render.mjs 渲染）。
"""

import argparse
import math
from pathlib import Path

import pathops
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.svgLib.path import parse_path

RES = Path(__file__).resolve().parent.parent / 'android/app/src/main/res'
BRAND_DIR = Path(__file__).resolve().parents[3] / 'packages/shared/brand'
BRAND = '#2F6FED'
CENTER = 54
HEADER = '由 apps/mobile/tool/launcher_icons.py 生成，不要手改'

BUTT, ROUND = pathops.LineCap.BUTT_CAP, pathops.LineCap.ROUND_CAP
MITER, ROUND_JOIN = pathops.LineJoin.MITER_JOIN, pathops.LineJoin.ROUND_JOIN


def shape(d: str) -> pathops.Path:
    path = pathops.Path()
    parse_path(d, path.getPen())
    return path


def stroke(d: str, width: float, cap=BUTT, join=MITER) -> pathops.Path:
    """把一条线按给定粗细描成填充的轮廓（SVG 的 stroke）"""
    path = shape(d)
    path.stroke(width, cap, join, 4)
    # 圆头、圆角描出来是圆锥曲线段，路径运算不支持，先转成二次曲线
    path.convertConicsToQuads()
    return path


def rect(x: float, y: float, w: float, h: float, r: float = 0) -> pathops.Path:
    if r == 0:
        return shape(f'M{x} {y} H{x + w} V{y + h} H{x} Z')
    return shape(
        f'M{x + r} {y} H{x + w - r} A{r} {r} 0 0 1 {x + w} {y + r} V{y + h - r} '
        f'A{r} {r} 0 0 1 {x + w - r} {y + h} H{x + r} A{r} {r} 0 0 1 {x} {y + h - r} '
        f'V{y + r} A{r} {r} 0 0 1 {x + r} {y} Z'
    )


def circle(cx: float, cy: float, r: float) -> pathops.Path:
    return shape(f'M{cx - r} {cy} A{r} {r} 0 1 0 {cx + r} {cy} A{r} {r} 0 1 0 {cx - r} {cy} Z')


def union(*paths: pathops.Path) -> pathops.Path:
    result = paths[0]
    for path in paths[1:]:
        result = pathops.op(result, path, pathops.PathOp.UNION)
    return result


def difference(base: pathops.Path, *cuts: pathops.Path) -> pathops.Path:
    return pathops.op(base, union(*cuts), pathops.PathOp.DIFFERENCE)


def keyhole(cx: float, cy: float, r: float, h: float) -> pathops.Path:
    """钥匙孔：圆加下面的梯形。梯形的四个角是圆的（设计稿里是 2 宽的圆角描边，向外扩 1）"""
    top = cy + r * 0.5
    trapezoid = f'M{cx - r * 0.42} {top} L{cx + r * 0.42} {top} L{cx + r * 0.7} {cy + h} L{cx - r * 0.7} {cy + h} Z'
    return union(circle(cx, cy, r), shape(trapezoid), stroke(trapezoid, 2, ROUND, ROUND_JOIN))


def around_center(path: pathops.Path, scale: float, rotate: float = 0) -> pathops.Path:
    """先绕画布中心顺时针转 rotate 度，再以中心缩放"""
    angle = math.radians(rotate)
    c, s = math.cos(angle) * scale, math.sin(angle) * scale
    return path.transform(c, s, -s, c, CENTER - (c - s) * CENTER, CENTER - (s + c) * CENTER)


def place(path: pathops.Path, size: float) -> pathops.Path:
    """按外框放到画布正中，较长的一边缩放到 size"""
    x0, y0, x1, y1 = path.bounds
    scale = size / max(x1 - x0, y1 - y0)
    return path.transform(scale, 0, 0, scale, CENTER - scale * (x0 + x1) / 2, CENTER - scale * (y0 + y1) / 2)


def folded_page(x0: float, y0: float, x1: float, y1: float, fold: float, r: float = 6) -> pathops.Path:
    """右上角折起的纸，其余三个角是圆角"""
    return shape(
        f'M{x0 + r} {y0} H{x1 - fold} L{x1} {y0 + fold} V{y1 - r} Q{x1} {y1} {x1 - r} {y1} '
        f'H{x0 + r} Q{x0} {y1} {x0} {y1 - r} V{y0 + r} Q{x0} {y0} {x0 + r} {y0} Z'
    )


def nib() -> pathops.Path:
    """B：钢笔笔尖，出墨孔是钥匙孔，笔尖斜放（转 45 度）"""
    body = shape('M43 26 H65 Q71 26 71 32 V45 C71 57 62 69 54 85 C46 69 37 57 37 45 V32 Q37 26 43 26 Z')
    glyph = difference(
        body,
        rect(30, 36.5, 48, 3.6),  # 笔尖和笔握之间的缝
        keyhole(54, 53, 6.2, 13),
        rect(52.8, 64, 2.4, 24),  # 从钥匙孔到笔尖的缝
    )
    return place(around_center(glyph, 1, 45), 34.2)


def note_lock() -> pathops.Path:
    """C：折角的纸加三行字，右下角一把锁，锁和纸之间留一圈缝"""
    page = difference(
        folded_page(30, 24, 68, 80, 12),
        stroke('M56 24 V36 H68', 3.2, BUTT, ROUND_JOIN),  # 折痕
        stroke('M38.5 45 H59', 4.4, ROUND, ROUND_JOIN),
        stroke('M38.5 54 H51', 4.4, ROUND, ROUND_JOIN),
        stroke('M38.5 63 H46', 4.4, ROUND, ROUND_JOIN),
        rect(48, 55, 34, 27, 8),  # 锁周围的缝
        stroke('M58.5 60 V52 a8 8 0 0 1 16 0 V60', 11),
    )
    lock = union(rect(52, 59, 26, 19, 4.5), stroke('M58.5 59 V52 a8 8 0 0 1 16 0 V59', 4.4))
    return place(difference(union(page, lock), keyhole(65, 66.5, 2.7, 6)), 36.7)


ICONS = {
    'nib': ('B「笔尖里的钥匙孔」，默认', nib),
    'note_lock': ('C「带锁的便签」', note_lock),
}


def path_data(path: pathops.Path) -> str:
    path = pathops.Path(path)
    path.convertConicsToQuads()
    pen = SVGPathPen(None, ntos=lambda value: f'{value:.2f}'.rstrip('0').rstrip('.'))
    path.draw(pen)
    return pen.getCommands()


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')
    print(f'wrote {path.relative_to(RES.parents[4]) if path.is_relative_to(RES.parents[4]) else path}')


def main() -> None:
    parser = argparse.ArgumentParser(description='生成 App 的启动图标')
    parser.add_argument('--svg', type=Path, help='另把每套图标写成 SVG 预览，放到这个目录')
    parser.add_argument('--brand', action='store_true', help='另写官网和 Web 版用的标志（packages/shared/brand）')
    args = parser.parse_args()

    write(
        RES / 'values/launcher_icons.xml',
        f'<?xml version="1.0" encoding="utf-8"?>\n<!-- {HEADER} -->\n<resources>\n'
        f'    <color name="launcher_background">{BRAND}</color>\n</resources>\n',
    )
    for name, (title, build) in ICONS.items():
        data = path_data(build())
        write(
            RES / f'drawable/launcher_{name}.xml',
            f'<?xml version="1.0" encoding="utf-8"?>\n'
            f'<!-- {HEADER}。{title}的图形：自适应图标的前景和单色层共用 -->\n'
            '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
            '    android:width="108dp"\n    android:height="108dp"\n'
            '    android:viewportWidth="108"\n    android:viewportHeight="108">\n'
            f'    <path\n        android:fillColor="#FFFFFFFF"\n        android:pathData="{data}" />\n'
            '</vector>\n',
        )
        write(
            RES / f'mipmap-anydpi/ic_launcher_{name}.xml',
            f'<?xml version="1.0" encoding="utf-8"?>\n<!-- {HEADER}。{title} -->\n'
            '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            '    <background android:drawable="@color/launcher_background" />\n'
            f'    <foreground android:drawable="@drawable/launcher_{name}" />\n'
            f'    <monochrome android:drawable="@drawable/launcher_{name}" />\n'
            '</adaptive-icon>\n',
        )
        if args.svg:
            write(
                args.svg / f'{name}.svg',
                f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">'
                f'<rect width="108" height="108" fill="{BRAND}"/><path fill="#fff" d="{data}"/></svg>\n',
            )
    if args.brand:
        write_brand()


def write_brand() -> None:
    """官网和 Web 版的标志：默认的笔尖。图形按外框放在画布正中（中心 54），外框约 34 见方"""
    data = path_data(nib())
    # 只有图形：取中心周围 36 见方（图形的外框 34.2，四边各留约 1）
    write(
        BRAND_DIR / 'icons/nib.svg',
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="36 36 36 36"><path fill="currentColor" d="{data}"/></svg>\n',
    )
    # 圆角方块：取中心周围 60 见方（图形约占六成，小尺寸的网站图标上也看得清），圆角是边长的 22%
    write(
        BRAND_DIR / 'icon.svg',
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="24 24 60 60">'
        f'<rect x="24" y="24" width="60" height="60" rx="13.2" fill="{BRAND}"/>'
        f'<path fill="#fff" d="{data}"/></svg>\n',
    )


if __name__ == '__main__':
    main()
