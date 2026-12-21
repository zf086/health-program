/**
 * QR 编码器结构自检
 *
 * 不依赖任何第三方库，用数学性质与规范约束验证生成结果：
 * 1. 尺寸、定位图形、定时图形、固定暗模块位置
 * 2. 数据码字：手工推导的期望值（字节模式 + 终止符 + 填充）
 * 3. 纠错码字：整段码字多项式在 α^1..α^10 处的值必须为 0（RS 码的根）
 * 4. 格式信息：反解出纠错等级与掩码，重算 BCH 后必须与写入值一致
 * 5. 容量边界：版本 1-M 字节模式有效载荷最多 14 字节（14 字节可生成、15/16 字节拒绝）；
 *    六位数字取餐码（含前导零）正常生成
 *
 * 用法：node scripts/qr-selftest.js
 */

const path = require('path')
const qr = require(path.join(__dirname, '..', 'miniprogram', 'utils', 'qrcode.js'))

const SIZE = 21
const ECC = 10
const DATA = 16

let passed = 0
const failures = []

function check(name, ok, detail) {
  if (ok) {
    passed++
  } else {
    failures.push(name + (detail ? '：' + detail : ''))
  }
}

function gfMultiply(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

function gfPow(base, exp) {
  let result = 1
  for (let i = 0; i < exp; i++) result = gfMultiply(result, base)
  return result
}

const MASKS = [
  function (x, y) { return (x + y) % 2 === 0 },
  function (x, y) { return y % 2 === 0 },
  function (x, y) { return x % 3 === 0 },
  function (x, y) { return (x + y) % 3 === 0 },
  function (x, y) { return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0 },
  function (x, y) { return ((x * y) % 2) + ((x * y) % 3) === 0 },
  function (x, y) { return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0 },
  function (x, y) { return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0 }
]

/** 重建功能图形占用表（与编码器同构，用于反解数据区） */
function functionMap(size) {
  const map = []
  for (let y = 0; y < size; y++) map.push(new Array(size).fill(false))
  function mark(x, y) {
    if (x >= 0 && y >= 0 && x < size && y < size) map[y][x] = true
  }
  function finder(cx, cy) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) mark(cx + dx, cy + dy)
    }
  }
  finder(3, 3)
  finder(size - 4, 3)
  finder(3, size - 4)
  for (let i = 0; i < size; i++) {
    mark(6, i)
    mark(i, 6)
  }
  // 格式信息
  for (let i = 0; i <= 5; i++) mark(8, i)
  mark(8, 7)
  mark(8, 8)
  mark(7, 8)
  for (let i = 9; i < 15; i++) mark(14 - i, 8)
  for (let i = 0; i < 8; i++) mark(size - 1 - i, 8)
  for (let i = 8; i < 15; i++) mark(8, size - 15 + i)
  mark(8, size - 8)
  return map
}

function extractCodewords(matrix, maskIndex) {
  const size = matrix.length
  const isFn = functionMap(size)
  const fn = MASKS[maskIndex]
  const bits = []
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vert : vert
        if (!isFn[y][x]) {
          let dark = matrix[y][x]
          if (fn(x, y)) dark = !dark
          bits.push(dark ? 1 : 0)
        }
      }
    }
  }
  const words = []
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let v = 0
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]
    words.push(v)
  }
  return words
}

function readFormatBits(matrix) {
  const size = matrix.length
  let bits = 0
  const pos = []
  for (let i = 0; i <= 5; i++) pos.push([8, i])
  pos.push([8, 7])
  pos.push([8, 8])
  pos.push([7, 8])
  for (let i = 9; i < 15; i++) pos.push([14 - i, 8])
  pos.forEach(function (p, i) {
    if (matrix[p[1]][p[0]]) bits |= 1 << i
  })
  return bits
}

function expectedDataCodewords() {
  // "123456"：字节模式 0100 + 长度 00000110 + 6 个 ASCII + 终止符 0000
  const bytes = [0x31, 0x32, 0x33, 0x34, 0x35, 0x36]
  const bits = []
  function push(v, len) {
    for (let i = len - 1; i >= 0; i--) bits.push((v >>> i) & 1)
  }
  push(4, 4)
  push(bytes.length, 8)
  bytes.forEach(function (b) {
    push(b, 8)
  })
  while (bits.length % 8 !== 0) bits.push(0)
  const words = []
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]
    words.push(v)
  }
  const pads = [0xec, 0x11]
  let k = 0
  while (words.length < DATA) {
    words.push(pads[k % 2])
    k++
  }
  return words
}

function main() {
  const text = '123456'
  const result = qr.create(text)

  check('矩阵尺寸为 21×21', result.size === SIZE && result.modules.length === SIZE)

  const m = result.modules

  // 定位图形：三个角 7×7 的中心 3×3 应为深色
  const finders = [
    [3, 3],
    [SIZE - 4, 3],
    [3, SIZE - 4]
  ]
  let finderOk = true
  finders.forEach(function (f) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!m[f[1] + dy][f[0] + dx]) finderOk = false
      }
    }
    // 外圈应为深色
    if (!m[f[1] - 3][f[0]] || !m[f[1] + 3][f[0]] || !m[f[1]][f[0] - 3] || !m[f[1]][f[0] + 3]) {
      finderOk = false
    }
    // 中间一圈应为浅色
    if (m[f[1] - 2][f[0]] || m[f[1] + 2][f[0]] || m[f[1]][f[0] - 2] || m[f[1]][f[0] + 2]) {
      finderOk = false
    }
  })
  check('三个定位图形正确', finderOk)

  // 定时图形：第 6 行 / 第 6 列交替
  let timingOk = true
  for (let i = 8; i < SIZE - 8; i++) {
    if (m[6][i] !== (i % 2 === 0)) timingOk = false
    if (m[i][6] !== (i % 2 === 0)) timingOk = false
  }
  check('定时图形交替正确', timingOk)

  // 固定暗模块
  check('固定暗模块位于 (8, 13)', m[SIZE - 8][8] === true)

  // 格式信息：反解 + 重算 BCH
  const raw = readFormatBits(m)
  const unmasked = raw ^ 0x5412
  const ecBits = (unmasked >>> 13) & 0x3
  const maskBits = (unmasked >>> 10) & 0x7
  let rem = unmasked >>> 10
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  const recomputed = (((unmasked >>> 10) << 10) | (rem & 0x3ff)) ^ 0x5412
  check('格式信息 BCH 校验通过', recomputed === raw, '期望 ' + recomputed.toString(2) + ' 实际 ' + raw.toString(2))
  check('纠错等级为 M', ecBits === 0, '实际 ' + ecBits)
  check('掩码与生成结果一致', maskBits === result.mask, '格式信息 ' + maskBits + ' / 返回 ' + result.mask)

  // 数据码字
  const words = extractCodewords(m, maskBits)
  check('码字总数 26', words.length === 26, '实际 ' + words.length)
  const expected = expectedDataCodewords()
  check(
    '数据码字与手工推导一致',
    expected.every(function (v, i) {
      return words[i] === v
    }),
    '实际 ' + words.slice(0, DATA).join(',')
  )

  // RS 校验：QR 的生成多项式根为 α^0..α^(ECC-1)，码字多项式在这些点求值必须为 0
  let syndromesOk = true
  for (let i = 0; i < ECC; i++) {
    const alpha = gfPow(2, i)
    let sum = 0
    words.forEach(function (c, j) {
      sum ^= gfMultiply(c, gfPow(alpha, words.length - 1 - j))
    })
    if (sum !== 0) syndromesOk = false
  }
  check('纠错码字通过 RS 校验（10 个伴随式全为 0）', syndromesOk)

  // 超长内容应抛错
  let threw = false
  try {
    qr.create('123456789012345678')
  } catch (err) {
    threw = true
  }
  check('超长内容抛错', threw)

  // 容量边界：16 个数据码字扣除 4 位模式指示与 8 位长度字段，字节模式最多 14 字节有效载荷
  let maxPayloadOk = false
  try {
    const maxPayload = qr.create('12345678901234')
    maxPayloadOk =
      maxPayload.size === SIZE &&
      maxPayload.modules.length === SIZE &&
      maxPayload.modules.every(function (row) {
        return row.length === SIZE
      }) &&
      Number.isInteger(maxPayload.mask) &&
      maxPayload.mask >= 0 &&
      maxPayload.mask <= 7
  } catch (err) {
    maxPayloadOk = false
  }
  check('14 字节内容正常生成（容量上限）', maxPayloadOk)

  let threw15 = false
  try {
    qr.create('123456789012345')
  } catch (err) {
    threw15 = true
  }
  check('15 字节内容拒绝生成', threw15)

  let threw16 = false
  try {
    qr.create('1234567890123456')
  } catch (err) {
    threw16 = true
  }
  check('16 字节内容拒绝生成', threw16)

  // 六位数字取餐码（含前导零）按字符串编码，结果应与 123456 不同
  let codeOk = false
  try {
    const leading = qr.create('001234')
    const normal = qr.create(text)
    const same = leading.modules.every(function (row, y) {
      return row.every(function (v, x) {
        return v === normal.modules[y][x]
      })
    })
    codeOk =
      leading.size === SIZE &&
      leading.modules.length === SIZE &&
      Number.isInteger(leading.mask) &&
      leading.mask >= 0 &&
      leading.mask <= 7 &&
      !same
  } catch (err) {
    codeOk = false
  }
  check('六位数字取餐码正常生成（保留前导零）', codeOk)

  console.log('QR 自检：通过 ' + passed + ' 项' + (failures.length ? '，失败 ' + failures.length + ' 项' : ''))
  failures.forEach(function (f) {
    console.log('  ✗ ' + f)
  })
  if (failures.length) process.exit(1)
}

main()
