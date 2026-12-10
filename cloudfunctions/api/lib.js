/**
 * 云函数公共库
 *
 * 注意：云函数只能访问自身目录下的文件，无法 require 小程序端代码，
 * 所以这里内置了一份与 miniprogram/utils/date.js、nutrition.js 等价的最小实现。
 * 修改业务规则时两端要同步。
 */

const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const command = db.command

const MAX_QTY_PER_DISH = 3
const MEAL_LABEL = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' }

function col(name) {
  return db.collection(name)
}

/* ---------------- 日期工具 ---------------- */

function pad(n) {
  return n < 10 ? '0' + n : String(n)
}

function formatDate(date) {
  const d = date instanceof Date ? date : new Date(date)
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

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

function rangeDays(endDateStr, count) {
  const list = []
  for (let i = count - 1; i >= 0; i--) {
    list.push(addDays(endDateStr, -i))
  }
  return list
}

function shortDate(dateStr) {
  const parts = String(dateStr).split('-')
  return Number(parts[1]) + '/' + Number(parts[2])
}

function toTimestamp(dateStr, hm) {
  const d = parseDate(dateStr)
  const parts = String(hm || '00:00').split(':').map(Number)
  d.setHours(parts[0] || 0, parts[1] || 0, 0, 0)
  return d.getTime()
}

function isPastDeadline(dateStr, deadline) {
  if (!deadline) return false
  return Date.now() > toTimestamp(dateStr, deadline)
}

/* ---------------- 业务工具 ---------------- */

function genPickupCode() {
  return String(100000 + Math.floor(Math.random() * 900000))
}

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
  return {
    kcal: Math.round(total.kcal),
    protein: Math.round(total.protein * 10) / 10,
    fat: Math.round(total.fat * 10) / 10,
    carb: Math.round(total.carb * 10) / 10,
    sodium: Math.round(total.sodium)
  }
}

/* ---------------- 用户与会话 ---------------- */

async function getUser(openid) {
  const res = await col('users').where({ _openid: openid }).limit(1).get()
  return res.data[0] || null
}

async function requireUser(openid) {
  const user = await getUser(openid)
  if (!user) throw new Error('请先登录')
  return user
}

async function requireAdmin(openid) {
  const user = await requireUser(openid)
  if (user.role !== 'admin') throw new Error('仅管理员可操作')
  return user
}

async function getActiveSession(openid) {
  const res = await col('sessions')
    .where({ _openid: openid, active: true })
    .limit(1)
    .get()
  return res.data[0] || null
}

async function requireSession(openid) {
  const session = await getActiveSession(openid)
  if (!session) throw new Error('请先登录')
  return session
}

module.exports = {
  cloud,
  db,
  command,
  col,
  MAX_QTY_PER_DISH,
  MEAL_LABEL,
  pad,
  formatDate,
  parseDate,
  today,
  addDays,
  rangeDays,
  shortDate,
  toTimestamp,
  isPastDeadline,
  genPickupCode,
  sumNutrition,
  getUser,
  requireUser,
  requireAdmin,
  getActiveSession,
  requireSession
}
