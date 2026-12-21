/**
 * 极简 QR 码生成器（零依赖，只支持版本 1 / 纠错等级 M）
 *
 * 为什么自己写：取餐码只有 6 位数字，版本 1（21×21）就够用，
 * 版本 1 只有一个数据块，不需要块交织，逻辑简单、出错面小，
 * 也避免引入第三方库（小程序主包体积预算 2MB）。
 *
 * 能力边界：版本 1-M 共 16 个数据码字；字节模式下 4 位模式指示 + 8 位字符计数占用 12 位，
 * 因此有效载荷最多 14 个字节（ASCII）。14 字节可正常生成，15 字节及以上直接抛错，
 * 由调用方退化为只显示数字取餐码。
 * 编码规范：ISO/IEC 18004，字节模式 + 掩码惩罚评分（8 种掩码取最优）。
 * 结构说明：版本 1 没有校正图形，功能图形只包含三个定位图形、分隔符、定时图形与格式信息。
 */

const SIZE = 21
const VERSION = 1
const DATA_CODEWORDS = 16
const ECC_CODEWORDS = 10
const EC_LEVEL_M = 0 // 格式信息里的纠错等级位：L=1, M=0, Q=3, H=2

const PAD_BYTES = [0xec, 0x11]

/* ---------------- GF(256) 有限域 ---------------- */

/** 伽罗华域乘法，本原多项式 0x11D */
function gfMultiply(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

/** 生成多项式系数（最高次项为 1） */
function rsDivisor(degree) {
  const result = []
  for (let i = 0; i < degree - 1; i++) result.push(0)
  result.push(1)
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMultiply(result[j], root)
      if (j + 1 < result.length) result[j] ^= result[j + 1]
    }
    root = gfMultiply(root, 0x02)
  }
  return result
}

/** 计算纠错码字 */
function rsRemainder(data, divisor) {
  const result = divisor.map(function () {
    return 0
  })
  data.forEach(function (b) {
    const factor = b ^ result.shift()
    result.push(0)
    divisor.forEach(function (coef, i) {
      result[i] ^= gfMultiply(coef, factor)
    })
  })
  return result
}

/* ---------------- 数据编码 ---------------- */

function utf8Bytes(text) {
  const bytes = []
  const str = String(text || '')
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i)
    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1)
      code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00)
      i++
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      )
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    }
  }
  return bytes
}

/** 字节模式 → 16 个数据码字（含模式指示符、长度、终止符、填充） */
function encodeData(text) {
  const bytes = utf8Bytes(text)
  if (bytes.length > DATA_CODEWORDS - 2) {
    throw new Error('内容过长，版本 1 最多支持 14 个字节')
  }
  const bits = []
  function push(value, length) {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1)
  }
  push(0x4, 4) // 字节模式
  push(bytes.length, 8) // 版本 1-9 的长度字段为 8 位
  bytes.forEach(function (b) {
    push(b, 8)
  })
  // 终止符最多 4 位
  const capacity = DATA_CODEWORDS * 8
  for (let i = 0; i < 4 && bits.length < capacity; i++) bits.push(0)
  // 补齐到字节边界
  while (bits.length % 8 !== 0) bits.push(0)
  // 填充码字
  const data = []
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0
    for (let j = 0; j < 8; j++) value = (value << 1) | bits[i + j]
    data.push(value)
  }
  let padIndex = 0
  while (data.length < DATA_CODEWORDS) {
    data.push(PAD_BYTES[padIndex % 2])
    padIndex++
  }
  return data
}

/* ---------------- 矩阵构建 ---------------- */

function createMatrix() {
  const modules = []
  const isFunction = []
  for (let y = 0; y < SIZE; y++) {
    modules.push(new Array(SIZE).fill(false))
    isFunction.push(new Array(SIZE).fill(false))
  }

  function setFunction(x, y, dark) {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return
    modules[y][x] = !!dark
    isFunction[y][x] = true
  }

  function drawFinder(cx, cy) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy))
        setFunction(cx + dx, cy + dy, dist !== 2 && dist !== 4)
      }
    }
  }

  function drawFormatBits(mask) {
    const data = (EC_LEVEL_M << 3) | mask
    let rem = data
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const bits = ((data << 10) | rem) ^ 0x5412
    const bit = function (i) {
      return ((bits >>> i) & 1) !== 0
    }
    // 第一份：左上角
    for (let i = 0; i <= 5; i++) setFunction(8, i, bit(i))
    setFunction(8, 7, bit(6))
    setFunction(8, 8, bit(7))
    setFunction(7, 8, bit(8))
    for (let i = 9; i < 15; i++) setFunction(14 - i, 8, bit(i))
    // 第二份：右上角 + 左下角
    for (let i = 0; i < 8; i++) setFunction(SIZE - 1 - i, 8, bit(i))
    for (let i = 8; i < 15; i++) setFunction(8, SIZE - 15 + i, bit(i))
    // 固定暗模块
    setFunction(8, SIZE - 8, true)
  }

  // 定位图形（含分隔符）
  drawFinder(3, 3)
  drawFinder(SIZE - 4, 3)
  drawFinder(3, SIZE - 4)

  // 定时图形：只画在两个定位图形之间（不能覆盖定位图形）
  for (let i = 8; i < SIZE - 8; i++) {
    setFunction(6, i, i % 2 === 0)
    setFunction(i, 6, i % 2 === 0)
  }

  // 先占位格式信息区域（避免被数据覆盖），最后按掩码重画
  drawFormatBits(0)

  return { modules: modules, isFunction: isFunction, setFunction: setFunction, drawFormatBits: drawFormatBits }
}

function placeData(m, codewords) {
  let bitIndex = 0
  const totalBits = codewords.length * 8
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5 // 跳过定时图形所在列
    for (let vert = 0; vert < SIZE; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? SIZE - 1 - vert : vert
        if (!m.isFunction[y][x] && bitIndex < totalBits) {
          const bit = (codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1
          m.modules[y][x] = bit === 1
          bitIndex++
        }
      }
    }
  }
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

function applyMask(m, maskIndex) {
  const fn = MASKS[maskIndex]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!m.isFunction[y][x] && fn(x, y)) {
        m.modules[y][x] = !m.modules[y][x]
      }
    }
  }
}

/** 掩码惩罚评分，分值越低越好 */
function penaltyScore(modules) {
  let score = 0

  // 规则 1：同色连续 5 个以上
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dark = modules[y][x]
      let run = 1
      while (x + run < SIZE && modules[y][x + run] === dark) run++
      if (run >= 5) score += 3 + (run - 5)
      x += run - 1
    }
  }
  for (let x = 0; x < SIZE; x++) {
    for (let y = 0; y < SIZE; y++) {
      const dark = modules[y][x]
      let run = 1
      while (y + run < SIZE && modules[y + run][x] === dark) run++
      if (run >= 5) score += 3 + (run - 5)
      y += run - 1
    }
  }

  // 规则 2：2×2 同色块
  for (let y = 0; y < SIZE - 1; y++) {
    for (let x = 0; x < SIZE - 1; x++) {
      const c = modules[y][x]
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) {
        score += 3
      }
    }
  }

  // 规则 3：类似定位图形的 1011101 0000 组合
  const pattern = [true, false, true, true, true, false, true, false, false, false, false]
  function matches(line, start) {
    for (let i = 0; i < pattern.length; i++) {
      if (line[start + i] !== pattern[i]) return false
    }
    return true
  }
  const reversed = pattern.slice().reverse()
  function matchesReversed(line, start) {
    for (let i = 0; i < reversed.length; i++) {
      if (line[start + i] !== reversed[i]) return false
    }
    return true
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x + pattern.length <= SIZE; x++) {
      if (matches(modules[y], x) || matchesReversed(modules[y], x)) score += 40
    }
  }
  for (let x = 0; x < SIZE; x++) {
    const col = []
    for (let y = 0; y < SIZE; y++) col.push(modules[y][x])
    for (let y = 0; y + pattern.length <= SIZE; y++) {
      if (matches(col, y) || matchesReversed(col, y)) score += 40
    }
  }

  // 规则 4：黑白比例偏离 50%
  let dark = 0
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) if (modules[y][x]) dark++
  }
  const total = SIZE * SIZE
  const percent = (dark * 100) / total
  score += Math.floor(Math.abs(percent - 50) / 5) * 10

  return score
}

/**
 * 生成 QR 矩阵
 * @param {string} text 待编码内容（≤ 14 字节）
 * @returns {{size:number, modules:boolean[][]}} modules[row][col] 为 true 表示深色模块
 */
function create(text) {
  const data = encodeData(text)
  const ecc = rsRemainder(data, rsDivisor(ECC_CODEWORDS))
  const codewords = data.concat(ecc)

  const base = createMatrix()
  placeData(base, codewords)

  // 8 种掩码逐一评估，取惩罚分最低的
  let best = null
  let bestScore = Infinity
  let bestMask = 0
  for (let mask = 0; mask < 8; mask++) {
    const m = createMatrix()
    placeData(m, codewords)
    applyMask(m, mask)
    m.drawFormatBits(mask)
    const score = penaltyScore(m.modules)
    if (score < bestScore) {
      bestScore = score
      best = m
      bestMask = mask
    }
  }

  return {
    version: VERSION,
    size: SIZE,
    mask: bestMask,
    modules: best.modules
  }
}

module.exports = {
  SIZE,
  create
}
