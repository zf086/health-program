/**
 * 菜品评价的公共定义
 *
 * 标签采用固定枚举而不是自由文本，原因：
 * 1. 便于统计（管理员能看到「偏咸」出现多少次，直接指导配餐）；
 * 2. 降低内容风险（审核要求用户生成内容可控，自由文本必须有人工/机器审核）。
 * 文字评价只做补充，字数限制在 200 字以内。
 */

/** 正向标签 */
const POSITIVE_TAGS = ['口味好', '份量足', '温度合适', '菜品新鲜', '搭配合理']

/** 负向标签（用于备餐改进） */
const NEGATIVE_TAGS = ['偏咸', '偏油', '偏淡', '份量偏少']

const ALL_TAGS = POSITIVE_TAGS.concat(NEGATIVE_TAGS)

const MAX_CONTENT = 200
const MAX_TAGS = 3

const RATING_TEXT = {
  1: '很不满意',
  2: '不太满意',
  3: '一般',
  4: '满意',
  5: '很满意'
}

function isPositive(tag) {
  return POSITIVE_TAGS.indexOf(tag) >= 0
}

/** 平均分保留一位小数 */
function roundAvg(value) {
  return Math.round((Number(value) || 0) * 10) / 10
}

/** 姓名脱敏：张晓 -> 张*，李小明 -> 李**（管理员列表展示用） */
function maskName(name) {
  const str = String(name || '')
  if (!str) return '匿名职工'
  if (str.length === 1) return str
  return str.charAt(0) + new Array(str.length).join('*')
}

/** 评分展示文案 */
function ratingText(rating) {
  return RATING_TEXT[Math.round(Number(rating) || 0)] || ''
}

module.exports = {
  POSITIVE_TAGS,
  NEGATIVE_TAGS,
  ALL_TAGS,
  MAX_CONTENT,
  MAX_TAGS,
  RATING_TEXT,
  isPositive,
  roundAvg,
  maskName,
  ratingText
}
