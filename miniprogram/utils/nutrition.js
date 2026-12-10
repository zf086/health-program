/**
 * 营养计算模型
 *
 * 参考依据：
 * - 基础代谢率 BMR：Mifflin-St Jeor 公式
 * - 每日能量消耗 TDEE = BMR × 体力活动水平系数
 * - 三大营养素供能比：蛋白质 15%、脂肪 25%、碳水化合物 60%（中国居民膳食指南推荐范围）
 * - 钠摄入上限：2000 mg/天（约等于食盐 5 g）
 *
 * 注意：这里只做"摄入量与参考值对比"，不做任何疾病诊断或治疗建议，
 * 这是为了规避医疗健康类目资质要求，文案里不要出现"治疗/降压/降糖"等表述。
 */

const ACTIVITY_LEVELS = [
  { key: 'sedentary', label: '久坐办公', factor: 1.2, desc: '几乎不运动' },
  { key: 'light', label: '轻度活动', factor: 1.375, desc: '每周运动 1-3 次' },
  { key: 'moderate', label: '中度活动', factor: 1.55, desc: '每周运动 3-5 次' },
  { key: 'active', label: '高强度活动', factor: 1.725, desc: '每周运动 6-7 次' }
]

const MACRO_RATIO = { protein: 0.15, fat: 0.25, carb: 0.6 }
const KCAL_PER_GRAM = { protein: 4, fat: 9, carb: 4 }
const SODIUM_LIMIT = 2000

const NUTRIENT_META = [
  { key: 'kcal', label: '能量', unit: 'kcal' },
  { key: 'protein', label: '蛋白质', unit: 'g' },
  { key: 'fat', label: '脂肪', unit: 'g' },
  { key: 'carb', label: '碳水', unit: 'g' },
  { key: 'sodium', label: '钠', unit: 'mg' }
]

const STATUS_LABEL = { low: '偏低', ok: '合适', high: '偏高' }

function activityFactor(key) {
  const found = ACTIVITY_LEVELS.find(function (item) {
    return item.key === key
  })
  return found ? found.factor : 1.375
}

function activityLabel(key) {
  const found = ACTIVITY_LEVELS.find(function (item) {
    return item.key === key
  })
  return found ? found.label : '轻度活动'
}

/** Mifflin-St Jeor 公式计算基础代谢率 */
function calcBMR(profile) {
  const p = profile || {}
  const weight = Number(p.weight) || 60
  const height = Number(p.height) || 165
  const age = Number(p.age) || 30
  const base = 10 * weight + 6.25 * height - 5 * age
  return p.gender === 'female' ? base - 161 : base + 5
}

/** 计算每日推荐摄入量 */
function calcTargets(profile) {
  const bmr = calcBMR(profile)
  const kcal = Math.round(bmr * activityFactor((profile || {}).activity))
  return {
    bmr: Math.round(bmr),
    kcal: kcal,
    protein: Math.round((kcal * MACRO_RATIO.protein) / KCAL_PER_GRAM.protein),
    fat: Math.round((kcal * MACRO_RATIO.fat) / KCAL_PER_GRAM.fat),
    carb: Math.round((kcal * MACRO_RATIO.carb) / KCAL_PER_GRAM.carb),
    sodium: SODIUM_LIMIT
  }
}

/** 累加菜品营养，items: [{kcal, protein, fat, carb, sodium, qty}] */
function sumNutrition(items) {
  const total = { kcal: 0, protein: 0, fat: 0, carb: 0, sodium: 0 }
  ;(items || []).forEach(function (item) {
    const qty = Number(item.qty) || 0
    total.kcal += (Number(item.kcal) || 0) * qty
    total.protein += (Number(item.protein) || 0) * qty
    total.fat += (Number(item.fat) || 0) * qty
    total.carb += (Number(item.carb) || 0) * qty
    total.sodium += (Number(item.sodium) || 0) * qty
  })
  total.kcal = Math.round(total.kcal)
  total.protein = Math.round(total.protein * 10) / 10
  total.fat = Math.round(total.fat * 10) / 10
  total.carb = Math.round(total.carb * 10) / 10
  total.sodium = Math.round(total.sodium)
  return total
}

function statusOf(key, value, target) {
  if (!target) return 'ok'
  const ratio = value / target
  // 钠是"上限型"指标，低于上限即视为合适
  if (key === 'sodium') return ratio > 1 ? 'high' : 'ok'
  if (ratio < 0.85) return 'low'
  if (ratio > 1.15) return 'high'
  return 'ok'
}

/** 摄入量与推荐量对比，返回可直接渲染的数组 */
function compareIntake(intake, targets) {
  return NUTRIENT_META.map(function (meta) {
    const value = Number((intake || {})[meta.key]) || 0
    const target = Number((targets || {})[meta.key]) || 0
    const status = statusOf(meta.key, value, target)
    const percent = target ? Math.round((value / target) * 100) : 0
    return {
      key: meta.key,
      label: meta.label,
      unit: meta.unit,
      value: value,
      valueText: String(value),
      target: target,
      targetText: String(target),
      percent: percent,
      barPercent: Math.max(0, Math.min(100, percent)),
      status: status,
      statusLabel: STATUS_LABEL[status]
    }
  })
}

/** 三大营养素供能比（百分比） */
function energyRatio(intake) {
  const i = intake || {}
  const p = (Number(i.protein) || 0) * KCAL_PER_GRAM.protein
  const f = (Number(i.fat) || 0) * KCAL_PER_GRAM.fat
  const c = (Number(i.carb) || 0) * KCAL_PER_GRAM.carb
  const sum = p + f + c
  if (!sum) return { protein: 0, fat: 0, carb: 0 }
  const protein = Math.round((p / sum) * 100)
  const fat = Math.round((f / sum) * 100)
  return { protein: protein, fat: fat, carb: Math.max(0, 100 - protein - fat) }
}

module.exports = {
  ACTIVITY_LEVELS,
  NUTRIENT_META,
  STATUS_LABEL,
  SODIUM_LIMIT,
  activityFactor,
  activityLabel,
  calcBMR,
  calcTargets,
  sumNutrition,
  statusOf,
  compareIntake,
  energyRatio
}
