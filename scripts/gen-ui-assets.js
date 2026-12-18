/**
 * 生成 UI 改版所需的全部本地 PNG 资源（无第三方依赖）
 *
 * 做法：Node 生成 SVG → 无头 Chrome 逐张渲染为透明底 PNG。
 * 产出：
 *   miniprogram/images/tabbar/*.png      线型 tabBar 图标（食堂 / 订单 / 营养 / 我的，各 81×81）
 *   miniprogram/images/canteen/hero-landscape.png   首页山水田园插画（720×540）
 *   miniprogram/images/dishes/d01..d22.png          22 道预置菜品原创插画（360×360）
 *   miniprogram/images/dishes/cat-*.png             按分类兜底的通用插画（360×360）
 *   miniprogram/images/icons/leaf-brand.png / leaf-white.png   品牌叶片标记（96×96）
 *
 * 用法：node scripts/gen-ui-assets.js
 * 依赖：本机安装 Chrome 或 Edge（可用环境变量 CHROME_PATH 指定）。
 */

const fs = require('fs')
const path = require('path')
const os = require('os')
const { spawnSync } = require('child_process')
const { pathToFileURL } = require('url')

const ROOT = path.join(__dirname, '..')
const IMG = path.join(ROOT, 'miniprogram', 'images')
const RENDER_DIR = path.join(ROOT, '.tmp', 'ui-assets-render')

/* ---------------- 色板 ---------------- */

const C = {
  brand: '#116550',
  brandDeep: '#0B4A38',
  brandMid: '#4F8E72',
  brandLight: '#86B592',
  brandPale: '#CFE3CE',
  brandSoft: '#EAF3EA',
  cream: '#FFFEFA',
  rice: '#FFFFFF',
  orange: '#EF965A',
  orangeDeep: '#D97B43',
  accentSoft: '#FBEEE3',
  text: '#1D312B',
  line: '#E7EBE5',
  wood: '#8A6A4A',
  woodLight: '#C99A78',
  // 分类底色（与 utils/dish.js 的 TONES.bg 对齐）
  bgStaple: '#F7EDDD',
  bgMeat: '#F8E5DE',
  bgVeg: '#E8F1E5',
  bgSoup: '#E8EFF0',
  bgFruit: '#F6EAD8',
  bgDrink: '#EAF1EC',
  bgDairy: '#FAF0DC'
}

/* ---------------- 通用 SVG 片段 ---------------- */

function circle(cx, cy, r, fill, extra) {
  return '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + fill + '"' + (extra ? ' ' + extra : '') + '/>'
}

function ellipse(cx, cy, rx, ry, fill, extra) {
  return '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="' + fill + '"' + (extra ? ' ' + extra : '') + '/>'
}

function rect(x, y, w, h, rx, fill, extra) {
  return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + rx + '" fill="' + fill + '"' + (extra ? ' ' + extra : '') + '/>'
}

function svgPath(d, fill, extra) {
  return '<path d="' + d + '" fill="' + fill + '"' + (extra ? ' ' + extra : '') + '/>'
}

function stroke(d, color, w, extra) {
  return (
    '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="' + w +
    '" stroke-linecap="round" stroke-linejoin="round"' + (extra ? ' ' + extra : '') + '/>'
  )
}

function rot(cx, cy, deg, inner) {
  return '<g transform="rotate(' + deg + ' ' + cx + ' ' + cy + ')">' + inner + '</g>'
}

/* 菜品插画的统一底板：分类浅色底 + 两枚极淡的装饰圆 */
function dishBg(color) {
  return (
    rect(0, 0, 360, 360, 0, color) +
    circle(306, 62, 108, '#FFFFFF', 'opacity="0.32"') +
    circle(48, 322, 86, '#FFFFFF', 'opacity="0.2"')
  )
}

function plateShadow() {
  return ellipse(180, 286, 108, 15, C.text, 'opacity="0.08"')
}

function plate(rim, inner) {
  return (
    plateShadow() +
    ellipse(180, 216, 126, 78, rim || '#FFFEFA') +
    ellipse(180, 211, 104, 60, inner || '#F4F1E8') +
    stroke('M180 156 C230 156 272 176 282 204', '#FFFFFF', 3, 'opacity="0.7"')
  )
}

function bowl(body, inner, rim) {
  return (
    plateShadow() +
    svgPath('M62 184 C64 246 114 290 180 290 C246 290 296 246 298 184 Z', body || '#FFFEFA') +
    ellipse(180, 184, 118, 30, rim || '#F1ECE0') +
    ellipse(180, 186, 100, 22, inner || '#E9DFC9') +
    svgPath('M92 222 C100 250 124 270 150 278 C124 268 104 248 96 222 Z', '#FFFFFF', 'opacity="0.55"')
  )
}

/* 食物小配料 */
function scallion(x, y, r) {
  return circle(x, y, r || 5, '#5F9A6C')
}

function steam(x, y) {
  return stroke(
    'M' + x + ' ' + y + ' c-7 -10 7 -17 0 -28 M' + (x + 20) + ' ' + (y + 4) + ' c-7 -10 7 -17 0 -28',
    '#9CC5A8',
    5
  )
}

/* ---------------- 22 道预置菜品插画 ---------------- */

const DISHES = {
  // d01 米饭
  d01: function () {
    return dishBg(C.bgStaple) + bowl('#FFFEFA', '#F3EEE2') +
      circle(146, 178, 38, '#FFFFFF') + circle(212, 178, 38, '#FFFFFF') +
      circle(180, 164, 44, '#FFFFFF') + circle(164, 186, 32, '#FDFBF4') + circle(198, 186, 32, '#FDFBF4') +
      stroke('M152 170 l8 -6 M178 152 l9 -5 M204 168 l8 -5 M168 182 l8 -4 M194 180 l8 -5', '#E4DCCB', 3) +
      rot(236, 150, -28, ellipse(236, 150, 15, 7, C.brandMid) + stroke('M224 150 L248 150', '#CFE3CE', 2))
  },
  // d02 杂粮饭
  d02: function () {
    return dishBg(C.bgStaple) + bowl('#FFFEFA', '#EFE6D2') +
      circle(146, 178, 38, '#F4E6CA') + circle(212, 178, 38, '#F4E6CA') + circle(180, 164, 44, '#F7EBD2') +
      ellipse(158, 172, 7, 4, '#C98A4B') + ellipse(188, 160, 7, 4, '#8A6A4A') + ellipse(208, 180, 7, 4, '#E9C46A') +
      ellipse(176, 184, 7, 4, '#6E8B5A') + ellipse(196, 172, 6, 4, '#B5653F') + ellipse(146, 186, 6, 4, '#C98A4B') +
      ellipse(166, 158, 6, 4, '#E9C46A') +
      rot(238, 148, -28, ellipse(238, 148, 15, 7, C.brandMid))
  },
  // d03 馒头
  d03: function () {
    return dishBg(C.bgStaple) + plate() +
      ellipse(144, 198, 54, 46, '#FFFDF8') + svgPath('M98 214 C104 238 124 246 144 246 C164 246 184 238 190 214 C170 230 118 230 98 214 Z', '#F0E7D4') +
      ellipse(216, 202, 50, 42, '#FFFDF8') + svgPath('M174 216 C180 238 198 244 216 244 C234 244 252 238 258 216 C240 230 192 230 174 216 Z', '#F0E7D4') +
      stroke('M144 160 l0 8', '#E6D9BE', 4) + stroke('M216 168 l0 7', '#E6D9BE', 4) +
      steam(132, 132) + steam(206, 136)
  },
  // d04 鲜肉包子
  d04: function () {
    function bao(x, y, r, pleat) {
      var s = ''
      for (var i = -3; i <= 3; i++) {
        s += stroke('M' + x + ' ' + (y - r * 0.62) + ' q' + i * r * 0.22 + ' ' + (-r * 0.26) + ' ' + i * r * 0.36 + ' ' + r * 0.06, '#E3D5BC', 4)
      }
      return ellipse(x, y + r * 0.28, r, r * 0.74, '#F3EAD8') + ellipse(x, y, r, r * 0.82, '#FFFDF8') +
        stroke('M' + x + ' ' + (y - r * 0.5) + ' l0 ' + (r * 0.18), '#E3D5BC', 5) + s
    }
    return dishBg(C.bgMeat) + plate() + steam(150, 134) + bao(146, 200, 50) + bao(220, 206, 44)
  },
  // d05 小米粥
  d05: function () {
    return dishBg(C.bgSoup) + bowl('#FFFEFA', '#F2CF78') +
      stroke('M132 188 C152 174 176 202 198 186 C214 174 232 186 244 180', '#E3B250', 5) +
      stroke('M146 190 C160 182 172 194 186 190', '#FFF3D6', 4) +
      ellipse(214, 176, 6, 3, '#E3B250') + ellipse(170, 194, 6, 3, '#F8E3AC') +
      rot(264, 150, 28, rect(258, 92, 12, 68, 6, '#C98A4B') + ellipse(264, 162, 22, 12, '#D9A05B')) +
      steam(118, 130)
  },
  // d06 水煮鸡蛋
  d06: function () {
    return dishBg(C.bgDairy) + plate() +
      ellipse(140, 202, 52, 46, '#FFFEFA') + circle(138, 198, 24, '#F2B544') + circle(130, 190, 6, '#F8D27A', 'opacity="0.9"') +
      ellipse(222, 198, 44, 50, '#FFF8EA') + svgPath('M180 214 C186 240 204 248 222 248 C240 248 256 240 262 216 C244 232 200 232 180 214 Z', '#EFE2CA') +
      stroke('M214 166 q8 -8 16 -2', '#E6D7BB', 4)
  },
  // d07 牛奶
  d07: function () {
    return dishBg(C.bgDairy) + plateShadow() +
      svgPath('M122 128 L238 128 L228 270 C226 280 216 286 204 286 L156 286 C144 286 134 280 132 270 Z', '#FFFFFF', 'opacity="0.7" stroke="#D9E3D8" stroke-width="3"') +
      svgPath('M130 158 L230 158 L225 266 C224 276 214 282 204 282 L156 282 C146 282 136 276 135 266 Z', '#FFFDF6') +
      ellipse(180, 158, 50, 12, '#FFFDF6') +
      stroke('M204 154 L240 72', '#EF965A', 10) + stroke('M204 154 L215 132', '#EF965A', 10) +
      circle(162, 214, 14, C.brandSoft) + rot(162, 214, -30, ellipse(162, 214, 8, 4, C.brandMid)) +
      stroke('M146 236 l0 0', C.brandPale, 4)
  },
  // d08 豆浆
  d08: function () {
    return dishBg(C.bgDrink) + plateShadow() +
      svgPath('M128 136 L232 136 L222 270 C220 280 212 284 202 284 L158 284 C148 284 140 280 138 270 Z', '#FFFEFA') +
      ellipse(180, 138, 52, 14, '#F0DCB4') + ellipse(180, 136, 46, 11, '#F5E5C4') +
      svgPath('M135 196 Q180 208 225 196 L223 226 Q180 238 137 226 Z', C.brandSoft) +
      circle(180, 211, 9, C.brand) + stroke('M176 212 l5 -6 M180 212 l6 3', '#FFFEFA', 2) +
      ellipse(110, 272, 10, 6, '#E2C285') + ellipse(96, 262, 10, 6, '#E8CE98') + ellipse(122, 258, 10, 6, '#D9B874') +
      steam(146, 118)
  },
  // d09 红烧肉
  d09: function () {
    function cube(x, y, w, h, deg) {
      return rot(x + w / 2, y + h / 2, deg,
        rect(x, y + 6, w, h - 6, 9, '#8F4526') +
        rect(x, y, w, h, 9, '#A5552F') +
        rect(x + 3, y + 5, w - 6, 7, 4, '#C67A4A') +
        rect(x + 5, y + h - 13, w - 10, 6, 3, '#E2B58E') +
        stroke('M' + (x + 10) + ' ' + (y + 9) + ' l' + (w * 0.36) + ' 0', '#E8A478', 3, 'opacity="0.7"')
      )
    }
    return dishBg(C.bgMeat) + bowl('#FFFEFA', '#7E3F24') +
      cube(114, 168, 42, 34, -8) + cube(158, 160, 44, 36, 3) + cube(204, 168, 42, 34, 8) +
      cube(136, 190, 44, 32, 2) + cube(180, 192, 44, 30, -4) +
      scallion(150, 178, 5) + scallion(190, 172, 5) + scallion(216, 190, 4) + scallion(162, 200, 4)
  },
  // d10 清蒸鲈鱼
  d10: function () {
    return dishBg(C.bgMeat) + plate() +
      ellipse(180, 218, 92, 34, '#7A5A3C', 'opacity="0.55"') +
      svgPath('M98 198 C126 164 212 158 246 190 L280 166 L276 216 L246 202 C214 228 128 226 98 198 Z', '#A9C4C9') +
      svgPath('M106 200 C132 218 206 220 242 200 C210 224 134 222 106 200 Z', '#DCE9E8') +
      circle(130, 190, 4.5, C.text) + stroke('M148 180 q-6 10 0 20', '#7FA3A8', 3) +
      rot(170, 176, -20, rect(166, 166, 44, 9, 4, '#F0C983')) +
      rot(190, 190, 14, rect(182, 184, 40, 8, 4, '#F0C983')) +
      stroke('M120 214 q26 8 44 0 M196 210 q18 6 36 -2', '#4F8E72', 4) +
      ellipse(160, 184, 5, 3, '#6E9E5B') + ellipse(212, 186, 5, 3, '#6E9E5B')
  },
  // d11 香菇滑鸡
  d11: function () {
    function chicken(x, y, r, deg) {
      return rot(x, y, deg, ellipse(x, y, r, r * 0.78, '#EBCFA4') + ellipse(x - r * 0.2, y - r * 0.22, r * 0.5, r * 0.3, '#F5E2C2') + ellipse(x + r * 0.2, y + r * 0.3, r * 0.46, r * 0.2, '#DDB680'))
    }
    function mushroom(x, y, r) {
      return rect(x - r * 0.22, y, r * 0.44, r * 0.9, r * 0.16, '#F3E6CF') +
        svgPath('M' + (x - r) + ' ' + y + ' C' + (x - r) + ' ' + (y - r * 0.95) + ' ' + (x + r) + ' ' + (y - r * 0.95) + ' ' + (x + r) + ' ' + y + ' Q' + x + ' ' + (y + r * 0.3) + ' ' + (x - r) + ' ' + y + ' Z', '#8B5E3C') +
        stroke('M' + (x - r * 0.45) + ' ' + (y - r * 0.28) + ' q' + r * 0.45 + ' -' + r * 0.3 + ' ' + r * 0.9 + ' 0', '#A8764F', 5)
    }
    return dishBg(C.bgMeat) + plate() +
      chicken(136, 194, 34, -12) + chicken(196, 176, 36, 8) + chicken(222, 212, 32, -4) + chicken(166, 216, 30, 6) +
      mushroom(128, 168, 22) + mushroom(182, 204, 20) + scallion(204, 188, 4) + scallion(152, 182, 4)
  },
  // d12 番茄炒蛋
  d12: function () {
    function egg(x, y, r, deg) {
      return rot(x, y, deg, ellipse(x, y, r, r * 0.72, '#F5C95C') + ellipse(x - r * 0.2, y - r * 0.16, r * 0.5, r * 0.28, '#F9DD8E'))
    }
    function tomato(x, y, r, deg) {
      return rot(x, y, deg, svgPath('M' + (x - r) + ' ' + (y - r * 0.35) + ' Q' + x + ' ' + (y - r * 1.05) + ' ' + (x + r) + ' ' + (y - r * 0.35) + ' Q' + (x + r * 0.9) + ' ' + (y + r * 0.95) + ' ' + x + ' ' + (y + r * 0.75) + ' Q' + (x - r * 0.9) + ' ' + (y + r * 0.95) + ' ' + (x - r) + ' ' + (y - r * 0.35) + ' Z', '#DE654A') +
        svgPath('M' + (x - r * 0.45) + ' ' + (y - r * 0.15) + ' Q' + x + ' ' + (y + r * 0.2) + ' ' + (x + r * 0.45) + ' ' + (y - r * 0.15) + ' Q' + x + ' ' + (y + r * 0.5) + ' ' + (x - r * 0.45) + ' ' + (y - r * 0.15) + ' Z', '#F08C6E') +
        circle(x - 8, y + 6, 2.5, '#F8D9A0') + circle(x + 8, y + 8, 2.5, '#F8D9A0'))
    }
    return dishBg(C.bgMeat) + plate() +
      egg(126, 204, 34, -10) + egg(196, 180, 38, 12) + egg(226, 214, 30, -6) + egg(164, 184, 28, 8) +
      tomato(148, 210, 26, -8) + tomato(204, 202, 24, 10) + scallion(178, 170, 4) + scallion(220, 192, 4)
  },
  // d13 麻婆豆腐
  d13: function () {
    function tofu(x, y, s, deg) {
      return rot(x + s / 2, y + s / 2, deg, rect(x, y + 5, s, s, 6, '#E6D3B2') + rect(x, y, s, s, 6, '#FFF6E0') + rect(x + 4, y + 4, s - 8, 6, 3, '#FFFDF6'))
    }
    return dishBg(C.bgVeg) + bowl('#FFFEFA', '#C2523A') +
      tofu(120, 170, 28, -6) + tofu(150, 162, 30, 4) + tofu(184, 168, 28, -3) + tofu(212, 172, 26, 6) +
      tofu(136, 190, 28, 2) + tofu(168, 188, 28, -4) + tofu(198, 192, 26, 3) +
      scallion(146, 178, 4) + scallion(176, 176, 4) + scallion(204, 180, 4) + scallion(160, 196, 4) +
      rot(226, 160, 24, rect(214, 156, 26, 8, 4, '#A83E2B'))
  },
  // d14 清炒时蔬
  d14: function () {
    function leaf(x, y, s, deg, color) {
      return rot(x, y, deg, svgPath('M0 0 C' + s * 0.5 + ' ' + (-s * 0.8) + ' ' + s * 1.5 + ' ' + (-s * 0.6) + ' ' + s * 1.8 + ' 0 C' + s * 1.4 + ' ' + (s * 0.5) + ' ' + s * 0.5 + ' ' + (s * 0.6) + ' 0 0 Z', color, 'transform="translate(' + x + ' ' + y + ')"') +
        stroke('M' + x + ' ' + y + ' q' + s * 0.7 + ' -' + s * 0.1 + ' ' + s * 1.5 + ' 0', '#CFE3CE', 3)
      )
    }
    return dishBg(C.bgVeg) + plate() +
      leaf(118, 204, 34, -18, '#4F8E72') + leaf(160, 196, 38, -6, '#6FA35E') + leaf(206, 202, 34, 10, '#4F8E72') +
      leaf(142, 224, 30, 6, '#7FAE6B') + leaf(188, 228, 28, -8, '#5F9A6C') +
      rect(150, 218, 26, 6, 3, '#DDE8C8') + rect(196, 224, 24, 6, 3, '#DDE8C8') +
      circle(230, 196, 4, '#FFF6E0') + circle(124, 186, 4, '#FFF6E0')
  },
  // d15 蒜蓉西兰花
  d15: function () {
    function floret(x, y, s, deg) {
      return rot(x, y, deg,
        rect(x - s * 0.16, y, s * 0.32, s * 0.95, s * 0.14, '#C9D9A8') +
        circle(x - s * 0.45, y - s * 0.1, s * 0.36, '#4F8E72') + circle(x + s * 0.45, y - s * 0.1, s * 0.36, '#4F8E72') +
        circle(x, y - s * 0.46, s * 0.42, '#5F9A6C') + circle(x, y - s * 0.06, s * 0.44, '#6FA35E') +
        circle(x - s * 0.2, y - s * 0.3, s * 0.14, '#9CC5A8') + circle(x + s * 0.24, y - s * 0.18, s * 0.1, '#9CC5A8')
      )
    }
    return dishBg(C.bgVeg) + plate() +
      floret(140, 190, 44, -14) + floret(196, 178, 46, 8) + floret(222, 214, 40, 16) +
      circle(162, 224, 4, '#FFF6E0') + circle(186, 214, 4, '#FFF6E0') + circle(204, 228, 4, '#FFF6E0')
  },
  // d16 凉拌黄瓜
  d16: function () {
    function slice(x, y, r, deg) {
      return rot(x, y, deg,
        circle(x, y, r, '#5F9A6C') + circle(x, y, r * 0.84, '#7FB06E') + circle(x, y, r * 0.62, '#D7E8B8') +
        circle(x - r * 0.2, y - r * 0.16, r * 0.1, '#A8C77F') + circle(x + r * 0.18, y + r * 0.12, r * 0.1, '#A8C77F') +
        circle(x + r * 0.16, y - r * 0.24, r * 0.08, '#A8C77F')
      )
    }
    return dishBg(C.bgVeg) + plate() +
      slice(130, 206, 28, -10) + slice(184, 188, 30, 8) + slice(224, 214, 26, -4) +
      slice(154, 226, 24, 6) + slice(192, 212, 26, -8) +
      circle(160, 180, 4, '#FFF6E0') + circle(210, 190, 4, '#FFF6E0') + circle(240, 198, 3, '#FFF6E0') +
      rot(176, 170, 22, rect(160, 166, 32, 7, 3.5, '#D9573F'))
  },
  // d17 紫菜蛋花汤
  d17: function () {
    return dishBg(C.bgSoup) + bowl('#FFFEFA', '#E6D3A2') +
      svgPath('M108 188 C122 176 132 196 148 184 C140 194 122 196 108 188 Z', '#3E5A4E') +
      svgPath('M176 184 C192 172 210 190 228 180 C216 192 190 196 176 184 Z', '#3E5A4E') +
      svgPath('M228 192 C240 184 252 196 262 190 C250 198 238 198 228 192 Z', '#3E5A4E') +
      svgPath('M140 194 C154 186 166 200 182 192 C170 202 150 204 140 194 Z', '#F2CF78') +
      svgPath('M198 196 C210 190 220 200 232 194 C222 204 206 204 198 196 Z', '#F2CF78') +
      scallion(160, 186, 3.5) + scallion(214, 188, 3.5) + steam(120, 126)
  },
  // d18 冬瓜排骨汤
  d18: function () {
    return dishBg(C.bgSoup) + bowl('#FFFEFA', '#F1E6C8') +
      rect(112, 176, 26, 20, 6, '#E3EED6', 'transform="rotate(-8 125 186)"') +
      rect(142, 170, 28, 22, 6, '#D6E6C6', 'transform="rotate(6 156 181)"') +
      rect(204, 174, 28, 20, 6, '#E3EED6', 'transform="rotate(-4 218 184)"') +
      ellipse(180, 190, 24, 15, '#C99A78') + circle(170, 188, 5, '#FFF2DE') + circle(190, 192, 4, '#FFF2DE') +
      circle(234, 192, 4, '#E0684C') + circle(126, 196, 4, '#E0684C') +
      scallion(168, 180, 3.5) + scallion(214, 186, 3.5) + steam(124, 124)
  },
  // d19 苹果
  d19: function () {
    return dishBg(C.bgFruit) + plate() +
      svgPath('M180 152 C152 130 116 150 118 196 C120 240 150 262 180 250 C210 262 240 240 242 196 C244 150 208 130 180 152 Z', '#D9573F') +
      ellipse(148, 178, 12, 22, '#EE8268', 'opacity="0.75" transform="rotate(-20 148 178)"') +
      stroke('M180 152 q-2 -16 8 -24', '#7A5A3C', 6) +
      rot(200, 140, -18, svgPath('M200 138 C210 120 232 120 238 130 C228 142 210 146 200 138 Z', '#5F9A6C')) +
      svgPath('M180 250 C196 254 222 244 234 222 C220 240 198 248 180 250 Z', '#B8422F')
  },
  // d20 香蕉
  d20: function () {
    return dishBg(C.bgFruit) + plate() +
      svgPath('M104 216 C114 160 186 130 250 152 C258 190 218 230 152 236 C126 238 108 232 104 216 Z', '#F2C95C') +
      svgPath('M112 216 C122 172 184 146 242 160 C240 186 206 216 152 224 C132 226 116 224 112 216 Z', '#F8DF8F') +
      svgPath('M104 216 C118 226 146 228 170 222 C200 214 230 190 250 152 C254 152 254 158 250 164 C228 204 198 226 166 234 C140 240 114 234 104 216 Z', '#E3B54C') +
      circle(106, 216, 7, '#8A6A4A') + circle(250, 152, 6, '#8A6A4A') +
      stroke('M124 204 C136 170 186 146 234 154', '#F9E7A8', 5)
  },
  // d21 宫保鸡丁
  d21: function () {
    return dishBg(C.bgMeat) + plate() +
      rect(118, 180, 26, 22, 7, '#D9A05B', 'transform="rotate(-8 131 191)"') +
      rect(150, 168, 26, 22, 7, '#E4B375', 'transform="rotate(6 163 179)"') +
      rect(190, 174, 26, 22, 7, '#D9A05B', 'transform="rotate(-4 203 185)"') +
      rect(222, 192, 24, 20, 7, '#E4B375', 'transform="rotate(10 234 202)"') +
      rect(140, 204, 26, 22, 7, '#E4B375', 'transform="rotate(4 153 215)"') +
      rect(178, 202, 26, 22, 7, '#D9A05B', 'transform="rotate(-6 191 213)"') +
      ellipse(170, 190, 9, 6, '#E9C99A') + ellipse(212, 202, 9, 6, '#E9C99A') + ellipse(134, 200, 8, 5, '#E9C99A') + ellipse(198, 188, 8, 5, '#E9C99A') +
      rot(206, 168, 24, rect(194, 163, 26, 9, 4.5, '#C9523A')) + rot(158, 196, -18, rect(146, 192, 24, 8, 4, '#C9523A')) +
      rect(168, 214, 16, 7, 3.5, '#5F9A6C') + rect(216, 184, 14, 6, 3, '#5F9A6C')
  },
  // d22 虾仁滑蛋
  d22: function () {
    function shrimp(x, y, s, deg, flip) {
      return rot(x, y, deg,
        stroke('M' + (x - s) + ' ' + (y + s * 0.2) + ' C' + (x - s) + ' ' + (y - s * 0.9) + ' ' + (x + s) + ' ' + (y - s * 0.9) + ' ' + (x + s) + ' ' + (y + s * 0.1) + ' C' + (x + s * 0.9) + ' ' + (y + s * 0.7) + ' ' + (x + s * 0.2) + ' ' + (y + s * 0.8) + ' ' + (x - s * 0.3) + ' ' + (y + s * 0.5), '#F08A64', s * 0.62) +
        stroke('M' + (x - s) + ' ' + (y + s * 0.2) + ' C' + (x - s) + ' ' + (y - s * 0.9) + ' ' + (x + s) + ' ' + (y - s * 0.9) + ' ' + (x + s) + ' ' + (y + s * 0.1), '#FFD0BB', s * 0.22) +
        circle(x + s * 0.78, y + s * 0.32, s * 0.18, '#F8B59A')
      )
    }
    return dishBg(C.bgMeat) + plate() +
      ellipse(128, 208, 36, 28, '#F6D06B') + ellipse(196, 182, 44, 32, '#F9DF95') + ellipse(226, 214, 34, 26, '#F6D06B') + ellipse(164, 218, 34, 24, '#F9DF95') +
      shrimp(146, 196, 20, -14) + shrimp(204, 198, 22, 12) + shrimp(178, 172, 17, 26) +
      scallion(170, 208, 4) + scallion(224, 190, 4) + scallion(128, 190, 3.5)
  }
}

/* ---------------- 分类兜底插画 ---------------- */

const CATEGORY_ART = {
  'cat-staple': function () {
    return dishBg(C.bgStaple) + bowl('#FFFEFA', '#F3EEE2') +
      circle(146, 178, 38, '#FFFFFF') + circle(212, 178, 38, '#FFFFFF') + circle(180, 164, 44, '#FFFFFF') +
      stroke('M152 170 l8 -6 M178 152 l9 -5 M204 168 l8 -5', '#E4DCCB', 3) +
      rot(236, 150, -28, ellipse(236, 150, 15, 7, C.brandMid))
  },
  'cat-meat': function () {
    return dishBg(C.bgMeat) + plate() +
      rot(190, 196, -24, svgPath('M150 196 C148 160 180 142 216 148 C250 154 264 184 250 214 C236 242 196 250 168 234 C154 226 150 212 150 196 Z', '#B65A3C') +
        svgPath('M176 170 C196 158 226 162 240 180 C224 172 198 170 176 170 Z', '#CF7758') +
        stroke('M146 224 L110 252', '#FFF6E8', 15) + circle(108, 254, 11, '#FFF6E8')) +
      leafGarnish(126, 188)
  },
  'cat-veg': function () {
    return dishBg(C.bgVeg) + plate() +
      rot(180, 206, -16, svgPath('M120 206 C124 168 158 146 196 152 C222 156 240 176 238 200 C236 228 206 244 170 240 C146 238 124 226 120 206 Z', '#5F9A6C') +
        svgPath('M130 202 C150 180 190 166 228 172 C210 184 170 198 140 214 Z', '#7FB06E') +
        stroke('M122 208 C152 194 190 180 232 174', '#CFE3CE', 4)) +
      circle(230, 228, 8, '#D9573F') + circle(244, 216, 6, '#E9C46A')
  },
  'cat-soup': function () {
    return dishBg(C.bgSoup) + bowl('#FFFEFA', '#E6D3A2') +
      svgPath('M116 184 C130 172 144 192 160 182 C148 194 128 194 116 184 Z', '#EF965A') +
      svgPath('M186 188 C200 176 216 194 232 184 C220 196 198 198 186 188 Z', '#F2CF78') +
      svgPath('M142 192 C156 184 168 198 184 190 C172 200 152 202 142 192 Z', '#3E5A4E') +
      scallion(166, 180, 4) + scallion(210, 180, 4) + steam(130, 124)
  },
  'cat-fruit': function () {
    return dishBg(C.bgFruit) + plate() +
      circle(146, 204, 40, '#D9573F') + svgPath('M146 166 q4 -14 16 -18 q0 14 -12 20 Z', '#5F9A6C') +
      ellipse(134, 190, 10, 16, '#EE8268', 'opacity="0.75" transform="rotate(-20 134 190)"') +
      circle(224, 206, 34, '#F2C95C') + svgPath('M224 174 q-6 -12 -18 -14 q4 12 14 16 Z', '#5F9A6C') +
      stroke('M224 174 l2 -14', '#7A5A3C', 4) +
      svgPath('M196 220 q28 14 56 0 q-28 26 -56 0 Z', '#E3B54C')
  },
  'cat-drink': function () {
    return dishBg(C.bgDrink) + plateShadow() +
      svgPath('M128 136 L232 136 L222 270 C220 280 212 284 202 284 L158 284 C148 284 140 280 138 270 Z', '#FFFEFA') +
      ellipse(180, 138, 52, 14, '#F0DCB4') +
      stroke('M204 154 L240 72', '#EF965A', 10) +
      circle(180, 200, 20, '#F6D06B') + stroke('M180 182 l0 0', '#FFF6E0', 4) +
      stroke('M164 200 q16 16 32 0 M164 200 q16 -16 32 0', '#FFF6E0', 3)
  },
  'cat-dairy': function () {
    return dishBg(C.bgDairy) + plate() +
      ellipse(142, 200, 48, 42, '#FFFEFA') + circle(140, 198, 22, '#F2B544') +
      svgPath('M196 156 L244 156 L238 236 C236 246 230 250 222 250 L216 250 C208 250 202 246 201 236 Z', '#FFFDF6') +
      ellipse(220, 157, 24, 7, '#FFFDF6') +
      svgPath('M198 174 L242 174 L240 196 L200 196 Z', C.brandSoft)
  }
}

/* 点缀用叶片（分类兜底图内使用） */
function leafGarnish(x, y) {
  return rot(x, y, -24, ellipse(x, y, 14, 6, C.brandMid)) + rot(x + 20, y + 14, 12, ellipse(x + 20, y + 14, 12, 5, '#8FB89A'))
}

/* ---------------- tabBar 线性图标 ---------------- */

const TAB_ICONS = {
  home: function (color, w) {
    return (
      '<path d="M3.2 11.4h17.6" stroke="' + color + '" stroke-width="' + w + '" stroke-linecap="round"/>' +
      '<path d="M5 11.6c0 4.3 3.1 7.6 7 7.6s7-3.3 7-7.6" stroke="' + color + '" stroke-width="' + w + '" stroke-linecap="round" fill="none"/>' +
      '<path d="M8.4 4.2c-.7 1.2.7 1.9 0 3.3M12 3.4c-.7 1.2.7 1.9 0 3.3M15.6 4.2c-.7 1.2.7 1.9 0 3.3" stroke="' + color + '" stroke-width="' + w + '" stroke-linecap="round" fill="none"/>' +
      '<path d="M9 21.2h6" stroke="' + color + '" stroke-width="' + w + '" stroke-linecap="round"/>'
    )
  },
  order: function (color, w) {
    return (
      '<rect x="5" y="3" width="14" height="18" rx="3" stroke="' + color + '" stroke-width="' + w + '" fill="none"/>' +
      '<path d="M8.8 8.4h6.4M8.8 12h6.4M8.8 15.6h3.6" stroke="' + color + '" stroke-width="' + w + '" stroke-linecap="round"/>'
    )
  },
  stats: function (color, w) {
    return (
      '<path d="M19.6 4.4C11.2 4.4 5 8.4 5 15.4c0 2 .6 3.4.6 3.4s1.4-.5 3-.5c6.5 0 11-5.3 11-13.9z" stroke="' + color + '" stroke-width="' + w + '" stroke-linejoin="round" fill="none"/>' +
      '<path d="M5.6 18.8c3.3-5.4 6.9-8.4 10.4-10.4" stroke="' + color + '" stroke-width="' + w + '" stroke-linecap="round" fill="none"/>'
    )
  },
  mine: function (color, w) {
    return (
      '<circle cx="12" cy="8.2" r="3.6" stroke="' + color + '" stroke-width="' + w + '" fill="none"/>' +
      '<path d="M4.8 20c.6-3.8 3.5-6 7.2-6s6.6 2.2 7.2 6" stroke="' + color + '" stroke-width="' + w + '" stroke-linecap="round" fill="none"/>'
    )
  }
}

const TAB_IDLE = '#7C8B84'
const TAB_ACTIVE = '#116550'

function tabSvg(name, color, active) {
  const w = active ? 2.0 : 1.8
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="81" height="81" viewBox="0 0 24 24">' +
    TAB_ICONS[name](color, w) +
    '</svg>'
  )
}

/* ---------------- 品牌叶片标记 ---------------- */

function leafSvg(color, filled) {
  const leafPath = 'M48 12C26 12 14 26 14 44c0 6 2 10 2 10s3-2 8-2c19 0 30-13 30-40z'
  const vein = 'M17 53c8-14 17-22 26-27'
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">' +
    '<path d="' + leafPath + '" fill="' + (filled ? color : 'none') + '" stroke="' + color + '" stroke-width="5" stroke-linejoin="round"/>' +
    '<path d="' + vein + '" fill="none" stroke="' + (filled ? '#FFFEFA' : color) + '" stroke-width="4.5" stroke-linecap="round"/>' +
    '</svg>'
  )
}

/* ---------------- 首页山水田园插画 ---------------- */

function heroSvg() {
  function tree(x, y, s, color, trunk) {
    return (
      rect(x - s * 0.07, y - s * 0.1, s * 0.14, s * 0.55, s * 0.06, trunk || '#7A5A3C') +
      circle(x, y - s * 0.42, s * 0.34, color) +
      circle(x - s * 0.3, y - s * 0.2, s * 0.24, color) +
      circle(x + s * 0.3, y - s * 0.2, s * 0.24, color)
    )
  }
  function cypress(x, y, s, color) {
    return rect(x - s * 0.04, y - s * 0.02, s * 0.08, s * 0.24, s * 0.03, '#7A5A3C') +
      ellipse(x, y - s * 0.34, s * 0.17, s * 0.46, color)
  }
  function bird(x, y, s) {
    return stroke('M' + (x - s) + ' ' + y + ' q' + s * 0.5 + ' -' + s * 0.75 + ' ' + s + ' 0 q' + s * 0.5 + ' -' + s * 0.75 + ' ' + s + ' 0', '#2F5D4A', 4.5)
  }
  const defs =
    '<defs>' +
    '<linearGradient id="heroFade" x1="0" y1="0" x2="1" y2="0">' +
    '<stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/>' +
    '<stop offset="0.24" stop-color="#FFFFFF" stop-opacity="1"/>' +
    '</linearGradient>' +
    '<mask id="heroMask" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="540">' +
    '<rect x="0" y="0" width="720" height="540" fill="url(#heroFade)"/>' +
    '</mask>' +
    '</defs>'
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="540" viewBox="0 0 720 540">' +
    defs +
    '<g mask="url(#heroMask)">' +
    // 太阳与光晕
    circle(560, 112, 66, C.orange, 'opacity="0.16"') +
    circle(560, 112, 42, C.orange) +
    // 飞鸟
    bird(398, 118, 9) + bird(444, 92, 7) + bird(478, 70, 5.5) +
    // 远山
    svgPath('M0 300 Q80 232 160 266 T320 242 T480 270 T640 236 T720 268 L720 540 L0 540 Z', '#CFE3CE') +
    svgPath('M0 330 Q100 284 200 310 T400 300 T600 314 T720 300 L720 540 L0 540 Z', '#B7D5BC') +
    // 中景山丘 + 梯田
    svgPath('M0 356 Q110 300 220 330 T450 318 T720 330 L720 540 L0 540 Z', '#9CC5A8') +
    stroke('M0 380 Q110 326 220 354 T450 342 T720 354', '#D9E9D6', 9, 'opacity="0.9"') +
    stroke('M0 410 Q110 356 220 384 T450 372 T720 384', '#D9E9D6', 9, 'opacity="0.75"') +
    stroke('M0 440 Q110 386 220 414 T450 402 T720 414', '#D9E9D6', 9, 'opacity="0.55"') +
    // 山坡上的小屋
    rect(118, 366, 58, 36, 5, '#FFFEFA') +
    svgPath('M108 368 L147 340 L186 368 Z', C.orange) +
    rect(140, 380, 12, 22, 2, C.brand) +
    rect(156, 378, 12, 12, 2, '#CFE3CE') +
    // 近景山丘
    svgPath('M0 414 Q120 366 250 396 T500 384 T720 400 L720 540 L0 540 Z', '#6FA98B') +
    svgPath('M0 470 Q140 430 300 458 T720 448 L720 540 L0 540 Z', '#4F8E72') +
    // 中景树木（右侧树林）
    cypress(672, 356, 84, '#2F7A5C') + cypress(646, 366, 64, '#3F8666') +
    tree(612, 376, 74, '#3F8666') + tree(590, 396, 52, '#5F9A6C') +
    // 中景树木（左侧）
    tree(42, 392, 60, '#3F8666') + cypress(74, 398, 54, '#2F7A5C') +
    // 近景小树
    tree(680, 436, 92, '#2F7A5C', '#5F4530') + tree(96, 470, 84, '#2F7A5C', '#5F4530') +
    // 前景深色带
    svgPath('M0 512 Q170 478 350 504 T720 494 L720 540 L0 540 Z', C.brand) +
    circle(196, 522, 10, '#0B4A38') + circle(220, 528, 7, '#0B4A38') + circle(524, 520, 9, '#0B4A38') + circle(548, 526, 6, '#0B4A38') +
    '</g>' +
    '</svg>'
  )
}

/* ---------------- 渲染 ---------------- */

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
  ].filter(Boolean)
  for (let i = 0; i < candidates.length; i++) {
    if (fs.existsSync(candidates[i])) return candidates[i]
  }
  throw new Error('未找到 Chrome / Edge，可用环境变量 CHROME_PATH 指定')
}

function htmlFor(svg, w, h) {
  return (
    '<!doctype html><html><head><meta charset="utf-8"><style>' +
    'html,body{margin:0;padding:0;background:transparent;width:' + w + 'px;height:' + h + 'px;overflow:hidden}' +
    'svg{display:block}' +
    '</style></head><body>' + svg + '</body></html>'
  )
}

function main() {
  const chrome = findChrome()
  fs.mkdirSync(RENDER_DIR, { recursive: true })

  const jobs = []

  // tabBar：81×81
  const tabs = [
    ['home', 'home'], ['home', 'home-active'],
    ['order', 'order'], ['order', 'order-active'],
    ['stats', 'stats'], ['stats', 'stats-active'],
    ['mine', 'mine'], ['mine', 'mine-active']
  ]
  tabs.forEach(function (t) {
    const active = t[1].indexOf('-active') >= 0
    jobs.push({
      out: path.join(IMG, 'tabbar', t[1] + '.png'),
      w: 81,
      h: 81,
      svg: tabSvg(t[0], active ? TAB_ACTIVE : TAB_IDLE, active)
    })
  })

  // 首页山水插画：720×540
  jobs.push({
    out: path.join(IMG, 'canteen', 'hero-landscape.png'),
    w: 720,
    h: 540,
    svg: heroSvg()
  })

  // 22 道预置菜品插画 + 7 张分类兜底：360×360
  Object.keys(DISHES).forEach(function (id) {
    jobs.push({
      out: path.join(IMG, 'dishes', id + '.png'),
      w: 360,
      h: 360,
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 360 360">' + DISHES[id]() + '</svg>'
    })
  })
  Object.keys(CATEGORY_ART).forEach(function (name) {
    jobs.push({
      out: path.join(IMG, 'dishes', name + '.png'),
      w: 360,
      h: 360,
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 360 360">' + CATEGORY_ART[name]() + '</svg>'
    })
  })

  // 品牌叶片
  jobs.push({ out: path.join(IMG, 'icons', 'leaf-brand.png'), w: 96, h: 96, svg: leafSvg(C.brand, true) })
  jobs.push({ out: path.join(IMG, 'icons', 'leaf-white.png'), w: 96, h: 96, svg: leafSvg('#FFFEFA', true) })

  let done = 0
  const only = process.argv[2] || ''
  jobs.forEach(function (job) {
    if (only && job.out.indexOf(only) < 0) return
    fs.mkdirSync(path.dirname(job.out), { recursive: true })
    const htmlPath = path.join(RENDER_DIR, path.basename(job.out, '.png') + '.html')
    fs.writeFileSync(htmlPath, htmlFor(job.svg, job.w, job.h), 'utf8')
    const dest = job.out.replace(/\\/g, '/')
    const res = spawnSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=' + job.w + ',' + job.h,
        '--default-background-color=00000000',
        '--screenshot=' + dest,
        pathToFileURL(htmlPath).href
      ],
      { windowsHide: true, timeout: 60000 }
    )
    if (res.error) throw res.error
    if (!fs.existsSync(job.out) || fs.statSync(job.out).size < 200) {
      throw new Error('渲染失败：' + job.out + '\n' + String(res.stderr || '').slice(-400))
    }
    done++
  })

  console.log('已生成 ' + done + ' 张 PNG 资源')
}

main()
