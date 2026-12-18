/**
 * 项目静态自检（不依赖微信开发者工具，也不会修改任何文件）
 *
 * 检查项：
 * 1. 全部 JS 语法（node --check）与 JSON 合法性
 * 2. 14 个页面的 .js/.json/.wxml/.wxss 是否齐全
 * 3. WXML 标签闭合、事件处理函数是否在对应 JS 中存在
 * 4. WXML 中引用的本地图片是否存在
 * 5. WXSS 使用的 CSS 变量是否在 app.wxss 中定义
 * 6. wx:for 是否都带 wx:key
 * 7. 是否存在小于 22rpx 的字号（规范要求：辅助文字不小于 24rpx，图表文字不小于 22rpx）
 * 8. tabBar 页面与图标文件是否存在
 * 9. 主包体积是否小于 2 MB
 *
 * 用法：node scripts/static-check.js
 */

const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const MP = path.join(ROOT, 'miniprogram')
const errors = []
const warnings = []

function walk(dir, ext) {
  let out = []
  fs.readdirSync(dir).forEach(function (name) {
    const full = path.join(dir, name)
    const stat = fs.statSync(full)
    if (stat.isDirectory()) {
      if (name === 'node_modules' || name === '.git' || name === 'images') return
      out = out.concat(walk(full, ext))
    } else if (full.endsWith(ext)) {
      out.push(full)
    }
  })
  return out
}

/* 1. JS 语法与 JSON 合法性 */
const jsFiles = walk(MP, '.js').concat(walk(path.join(ROOT, 'scripts'), '.js'))
jsFiles.forEach(function (file) {
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  if (res.status !== 0) {
    errors.push('JS 语法错误：' + path.relative(ROOT, file) + ' ' + String(res.stderr || '').split('\n')[0])
  }
})

const jsonFiles = walk(MP, '.json').concat([path.join(ROOT, 'project.config.json')])
jsonFiles.forEach(function (file) {
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    errors.push('JSON 解析失败：' + path.relative(ROOT, file) + ' ' + err.message)
  }
})

/* 2. 页面文件齐全 */
const app = JSON.parse(fs.readFileSync(path.join(MP, 'app.json'), 'utf8'))
if (!Array.isArray(app.pages) || app.pages.length !== 14) {
  errors.push('app.json pages 数量不是 14：' + (app.pages || []).length)
}
app.pages.forEach(function (p) {
  ;['.js', '.json', '.wxml', '.wxss'].forEach(function (ext) {
    if (!fs.existsSync(path.join(MP, p + ext))) errors.push('页面文件缺失：' + p + ext)
  })
})

/* 8. tabBar */
if (!app.tabBar || !Array.isArray(app.tabBar.list) || app.tabBar.list.length !== 4) {
  errors.push('tabBar 配置缺失或不是 4 项')
} else {
  app.tabBar.list.forEach(function (item) {
    if (app.pages.indexOf(item.pagePath) < 0) errors.push('tabBar 页面不在 pages 中：' + item.pagePath)
    ;['iconPath', 'selectedIconPath'].forEach(function (key) {
      if (!fs.existsSync(path.join(MP, item[key]))) errors.push('tabBar 图标缺失：' + item[key])
    })
  })
}

/* 3-7. 逐页 WXML / WXSS 检查 */
const appWxss = fs.readFileSync(path.join(MP, 'app.wxss'), 'utf8')
const definedVars = {}
;(appWxss.match(/--[a-z0-9-]+\s*:/g) || []).forEach(function (m) {
  definedVars[m.replace(/\s*:$/, '').trim()] = true
})

const VOID_TAGS = {
  image: true,
  input: true,
  icon: true,
  import: true,
  include: true,
  wxs: true,
  progress: true,
  slider: true,
  switch: true,
  checkbox: true,
  radio: true,
  textarea: true,
  'live-player': true,
  'live-pusher': true,
  'open-data': true,
  canvas: true,
  map: true,
  video: true,
  audio: true,
  camera: true,
  ad: true
}
const HANDLER_RE = /\b(?:bind|catch|capture-bind|capture-catch)([a-z]+)="([^"]+)"/g

app.pages.forEach(function (p) {
  const base = path.join(MP, p)
  const wxml = fs.readFileSync(base + '.wxml', 'utf8')
  const js = fs.readFileSync(base + '.js', 'utf8')
  const wxss = fs.readFileSync(base + '.wxss', 'utf8')
  const label = p.replace('pages/', '')

  // 3a. 标签闭合
  const stack = []
  const src = wxml.replace(/<!--[\s\S]*?-->/g, '')
  const tagRe = /<\/?([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g
  let m
  while ((m = tagRe.exec(src))) {
    const tag = m[1]
    const closing = m[0].indexOf('</') === 0
    const selfClosing = m[3] === '/'
    if (closing) {
      const top = stack.pop()
      if (top !== tag) {
        errors.push(label + '：WXML 标签不匹配 </' + tag + '>，期望 </' + top + '>')
        break
      }
    } else if (!selfClosing && !VOID_TAGS[tag]) {
      stack.push(tag)
    }
  }
  if (stack.length) errors.push(label + '：WXML 未闭合标签 ' + stack.join(','))

  // 3b. 事件处理函数存在于页面 JS
  let h
  while ((h = HANDLER_RE.exec(wxml))) {
    const name = h[2]
    if (!/^[a-zA-Z_$][\w$]*$/.test(name)) {
      errors.push(label + '：事件处理名不合法 ' + name)
      continue
    }
    const re = new RegExp('\\b' + name + '\\s*\\(')
    if (!re.test(js)) errors.push(label + '：WXML 绑定的 ' + name + ' 在 JS 中不存在')
  }

  // 4. 本地图片存在性
  ;(wxml.match(/src="\/images\/[^"{}]+"/g) || []).forEach(function (attr) {
    const rel = attr.slice(5, -1)
    if (!fs.existsSync(path.join(MP, rel))) errors.push(label + '：图片不存在 ' + rel)
  })

  // 5. CSS 变量
  ;((wxml + '\n' + wxss).match(/var\((--[a-z0-9-]+)/g) || []).forEach(function (use) {
    const name = use.slice(4)
    if (!definedVars[name]) errors.push(label + '：使用了未定义的 CSS 变量 ' + name)
  })

  // 6. wx:for 是否有 wx:key
  ;(wxml.match(/<[a-zA-Z][\w-]*[^>]*wx:for=[^>]*>/g) || []).forEach(function (tagText) {
    if (!/wx:key=/.test(tagText)) {
      errors.push(label + '：wx:for 缺少 wx:key（' + tagText.slice(0, 60).replace(/\s+/g, ' ') + '…）')
    }
  })

  // 7. 字号下限
  const fontRe = /font-size:\s*(\d+(?:\.\d+)?)rpx/g
  let f
  while ((f = fontRe.exec(wxss))) {
    const size = parseFloat(f[1])
    if (size < 22) errors.push(label + '：存在 ' + size + 'rpx 过小字号（下限 22rpx）')
  }
})
;((appWxss.match(/font-size:\s*(\d+(?:\.\d+)?)rpx/g) || [])).forEach(function (line) {
  const size = parseFloat(String(line).replace(/[^\d.]/g, ''))
  if (size < 22) errors.push('app.wxss：存在 ' + size + 'rpx 过小字号（下限 22rpx）')
})

/* 9. 主包体积 */
function dirSize(dir) {
  let total = 0
  fs.readdirSync(dir).forEach(function (name) {
    const full = path.join(dir, name)
    const stat = fs.statSync(full)
    if (stat.isDirectory()) total += dirSize(full)
    else total += stat.size
  })
  return total
}
const size = dirSize(MP)
if (size > 2 * 1024 * 1024) {
  errors.push('主包体积 ' + (size / 1024).toFixed(1) + ' KB 超过 2 MB 限制')
}

console.log('静态自检：JS ' + jsFiles.length + ' 个，JSON ' + jsonFiles.length + ' 个，页面 ' + app.pages.length + ' 个')
console.log('主包体积：' + (size / 1024).toFixed(1) + ' KB（上限 2048 KB）')
if (warnings.length) {
  console.log('提示：')
  warnings.forEach(function (w) {
    console.log('  · ' + w)
  })
}
if (errors.length) {
  console.error('静态自检失败（' + errors.length + ' 项）：')
  errors.forEach(function (e) {
    console.error('  ✗ ' + e)
  })
  process.exit(1)
}
console.log('静态自检：全部通过')
