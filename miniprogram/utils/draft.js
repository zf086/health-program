/**
 * 选餐草稿
 *
 * 首页选菜后、核对订单前，已选菜品需要跨页面保留：
 * - 按菜谱（menuId，含日期与餐次）分别保存，切换日期/餐次互不覆盖；
 * - 草稿带所属账号（openid），换账号登录后不会读到上一个人的草稿；
 * - 游客（未登录）选菜后去登录，草稿归属自动转到登录后的账号；
 * - 退出登录时由「我的」页清理当前账号草稿。
 *
 * 只负责本地缓存读写，不碰任何业务数据。
 */

const demoSpace = require('./demo-space.js')
const PREFIX = demoSpace + 'canteen_draft_v1:'
const GUEST = 'guest'
const MAX_QTY = 3

function ownerOf(user) {
  return (user && (user.openid || user.id)) || GUEST
}

function keyOf(menuId) {
  return PREFIX + menuId
}

function normalize(items) {
  const map = {}
  ;(items || []).forEach(function (item) {
    const id = item && item.dishId
    const qty = Math.max(0, Math.min(MAX_QTY, Number(item && item.qty) || 0))
    if (id && qty > 0) map[id] = qty
  })
  return Object.keys(map).map(function (id) {
    return { dishId: id, qty: map[id] }
  })
}

function readRaw(menuId) {
  if (!menuId) return null
  try {
    const value = wx.getStorageSync(keyOf(menuId))
    if (!value || typeof value !== 'object' || !Array.isArray(value.items)) return null
    if (value.menuId && value.menuId !== menuId) return null
    return value
  } catch (err) {
    return null
  }
}

function writeRaw(menuId, owner, items) {
  try {
    wx.setStorageSync(keyOf(menuId), {
      menuId: menuId,
      owner: owner,
      items: normalize(items),
      updatedAt: Date.now()
    })
  } catch (err) {
    // 本地存储不可用时静默降级：页面仍有内存态
  }
}

/**
 * 读取当前账号在该菜谱下的草稿
 * @returns {Array<{dishId:string, qty:number}>}
 */
function load(menuId, user) {
  const raw = readRaw(menuId)
  if (!raw) return []
  const owner = ownerOf(user)
  if (raw.owner === owner) return normalize(raw.items)
  // 游客选菜 → 去登录 → 回到页面：把草稿认领给当前账号
  if (raw.owner === GUEST && owner !== GUEST) {
    writeRaw(menuId, owner, raw.items)
    return normalize(raw.items)
  }
  return []
}

function save(menuId, user, items) {
  if (!menuId) return []
  const clean = normalize(items)
  if (!clean.length) {
    remove(menuId)
    return []
  }
  writeRaw(menuId, ownerOf(user), clean)
  return clean
}

function remove(menuId) {
  if (!menuId) return
  try {
    wx.removeStorageSync(keyOf(menuId))
  } catch (err) {}
}

/** 列出所有草稿键 */
function allKeys() {
  try {
    const info = wx.getStorageInfoSync ? wx.getStorageInfoSync() : null
    return ((info && info.keys) || []).filter(function (key) {
      return key.indexOf(PREFIX) === 0
    })
  } catch (err) {
    return []
  }
}

/**
 * 登录成功后把本机所有游客草稿认领给当前账号
 * （保证游客先选了多个餐次再登录时，每一份草稿都跟着账号走，不会留给下一个账号）
 */
function adoptGuest(user) {
  const owner = ownerOf(user)
  if (owner === GUEST) return
  allKeys().forEach(function (key) {
    const raw = readRaw(key.slice(PREFIX.length))
    if (raw && raw.owner === GUEST) {
      wx.setStorageSync(key, {
        menuId: raw.menuId,
        owner: owner,
        items: normalize(raw.items),
        updatedAt: raw.updatedAt || Date.now()
      })
    }
  })
}

/**
 * 清理草稿（退出登录 / 切换角色时调用）
 * 同时清掉本机遗留的游客草稿：游客草稿本就不属于任何登录账号，留着会被下一个账号认领。
 */
function clearOwner(user) {
  const owner = ownerOf(user)
  allKeys().forEach(function (key) {
    const raw = readRaw(key.slice(PREFIX.length))
    if (raw && (raw.owner === owner || raw.owner === GUEST)) {
      wx.removeStorageSync(key)
    }
  })
}

module.exports = {
  GUEST,
  ownerOf,
  keyOf,
  normalize,
  load,
  save,
  remove,
  adoptGuest,
  clearOwner
}
