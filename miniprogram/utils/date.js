/**
 * 日期工具：统一处理 'YYYY-MM-DD' 字符串，避免时区与 iOS 解析差异
 */

function pad(n) {
  return n < 10 ? '0' + n : String(n)
}

/** Date -> 'YYYY-MM-DD' */
function formatDate(date) {
  const d = date instanceof Date ? date : new Date(date)
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

/** 'YYYY-MM-DD' -> Date（本地时间零点） */
function parseDate(dateStr) {
  const parts = String(dateStr).split('-').map(Number)
  return new Date(parts[0], parts[1] - 1, parts[2])
}

function today() {
  return formatDate(new Date())
}

function addDays(dateStr, n) {
  const d = parseDate(dateStr)
  d.setDate(d.getDate() + n)
  return formatDate(d)
}

/** 返回以 endDate 结尾、长度 count 的日期数组（升序） */
function rangeDays(endDateStr, count) {
  const list = []
  for (let i = count - 1; i >= 0; i--) {
    list.push(addDays(endDateStr, -i))
  }
  return list
}

const WEEK_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function weekday(dateStr) {
  return WEEK_NAMES[parseDate(dateStr).getDay()]
}

/** 'YYYY-MM-DD' -> '12/10' */
function shortDate(dateStr) {
  const parts = String(dateStr).split('-')
  return Number(parts[1]) + '/' + Number(parts[2])
}

function isToday(dateStr) {
  return dateStr === today()
}

/** 时间戳 -> 'YYYY-MM-DD HH:mm' */
function formatDateTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return formatDate(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

/** 指定日期 + 时分 -> 时间戳 */
function toTimestamp(dateStr, hm) {
  const d = parseDate(dateStr)
  const parts = String(hm || '00:00').split(':').map(Number)
  d.setHours(parts[0] || 0, parts[1] || 0, 0, 0)
  return d.getTime()
}

/** 判断是否已过订餐截止时间 */
function isPastDeadline(dateStr, deadline) {
  if (!deadline) return false
  return Date.now() > toTimestamp(dateStr, deadline)
}

/** 按当前时间给出默认餐次 */
function defaultMealType() {
  const h = new Date().getHours()
  if (h < 10) return 'breakfast'
  if (h < 15) return 'lunch'
  return 'dinner'
}

module.exports = {
  pad,
  formatDate,
  parseDate,
  today,
  addDays,
  rangeDays,
  weekday,
  shortDate,
  isToday,
  formatDateTime,
  toTimestamp,
  isPastDeadline,
  defaultMealType
}
