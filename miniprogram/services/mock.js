/**
 * 本地 Mock 数据服务
 *
 * 用 wx.setStorage 模拟后端，开箱即可运行，无需云开发环境。
 * 接口签名与 services/cloud.js 完全一致，切换 config.USE_CLOUD 后页面代码不用改。
 *
 * 安全说明：真实环境下的权限校验必须在云函数里做（见 cloudfunctions/api），
 * 这里仅用于演示，所以把校验写在同一套业务规则里，方便对照。
 */

const dateUtil = require('../utils/date.js')
const nutrition = require('../utils/nutrition.js')
const seed = require('./seed.js')

const K = {
  seeded: 'mvp_seeded_v1',
  users: 'mvp_users',
  dishes: 'mvp_dishes',
  menus: 'mvp_menus',
  orders: 'mvp_orders',
  session: 'mvp_session'
}

const MAX_QTY_PER_DISH = 3

function read(key, fallback) {
  try {
    const value = wx.getStorageSync(key)
    if (value === '' || value === undefined || value === null) return fallback
    return value
  } catch (err) {
    return fallback
  }
}

function write(key, value) {
  wx.setStorageSync(key, value)
}

function uid(prefix) {
  return prefix + '_' + Date.now().toString(36) + Math.floor(Math.random() * 100000).toString(36)
}

function genPickupCode() {
  return String(100000 + Math.floor(Math.random() * 900000))
}

function mealLabel(type) {
  return seed.MEAL_LABEL[type] || type
}

/* ---------------- 初始化与演示数据 ---------------- */

function ensureSeed() {
  if (read(K.seeded, false)) return
  write(K.dishes, seed.DISHES)

  const base = dateUtil.today()
  const menus = []
  for (let i = -6; i <= 3; i++) {
    const date = dateUtil.addDays(base, i)
    seed.MEALS.forEach(function (meal) {
      menus.push({
        id: 'menu_' + date + '_' + meal.type,
        date: date,
        mealType: meal.type,
        mealLabel: meal.label,
        dishIds: meal.dishIds.slice(),
        deadline: meal.deadline,
        maxCount: meal.maxCount
      })
    })
  }
  write(K.menus, menus)
  write(K.users, seed.USERS.map(function (u) { return Object.assign({}, u) }))

  const orders = []
  for (let i = 6; i >= 1; i--) {
    const date = dateUtil.addDays(base, -i)
    const dayIndex = 6 - i
    ;['breakfast', 'lunch', 'dinner'].forEach(function (type) {
      if (type === 'breakfast' && dayIndex % 2 === 1) return
      orders.push(buildOrder('mock_staff_01', date, type, demoItems(type, dayIndex), 'completed'))
    })
  }
  orders.push(buildOrder('mock_staff_01', base, 'lunch', demoItems('lunch', 2), 'reserved'))
  write(K.orders, orders)
  write(K.seeded, true)
}

function init() {
  ensureSeed()
}

function demoItems(type, dayIndex) {
  const pool = seed.DEMO_MEALS[type] || []
  if (!pool.length) return []
  return pool[dayIndex % pool.length].map(function (id) {
    return { dishId: id, qty: 1 }
  })
}

function dishById(id) {
  return read(K.dishes, []).find(function (d) { return d.id === id }) || null
}

function snapshotItems(items) {
  return (items || []).map(function (item) {
    const dish = dishById(item.dishId)
    return {
      dishId: item.dishId,
      name: dish ? dish.name : '未知菜品',
      portion: dish ? dish.portion : '',
      kcal: dish ? dish.kcal : 0,
      protein: dish ? dish.protein : 0,
      fat: dish ? dish.fat : 0,
      carb: dish ? dish.carb : 0,
      sodium: dish ? dish.sodium : 0,
      qty: Number(item.qty) || 0
    }
  })
}

function buildOrder(openid, date, mealType, items, status) {
  const snapshots = snapshotItems(items)
  return {
    id: uid('ord'),
    openid: openid,
    menuId: 'menu_' + date + '_' + mealType,
    date: date,
    mealType: mealType,
    mealLabel: mealLabel(mealType),
    items: snapshots,
    total: nutrition.sumNutrition(snapshots),
    status: status,
    pickupCode: genPickupCode(),
    createdAt: dateUtil.toTimestamp(date, status === 'completed' ? '08:10' : '09:00'),
    verifiedAt: status === 'completed' ? dateUtil.toTimestamp(date, '12:05') : null
  }
}

/* ---------------- 会话与用户 ---------------- */

function requireSession() {
  const session = read(K.session, null)
  if (!session) throw new Error('请先登录')
  return session
}

function findUser(openid) {
  return read(K.users, []).find(function (u) { return u.openid === openid }) || null
}

function login(role, name) {
  ensureSeed()
  const users = read(K.users, [])
  let user = users.find(function (u) { return u.role === role })
  if (!user) {
    user = Object.assign({}, seed.DEFAULT_PROFILE, {
      openid: 'mock_' + role + '_' + Date.now(),
      role: role,
      name: name || (role === 'admin' ? '管理员' : '职工'),
      dept: role === 'admin' ? '行政部' : '研发部',
      allergens: []
    })
    users.push(user)
    write(K.users, users)
  } else if (name && name.trim()) {
    user.name = name.trim()
    write(K.users, users)
  }
  const session = {
    openid: user.openid,
    role: user.role,
    name: user.name,
    dept: user.dept,
    loginAt: Date.now()
  }
  write(K.session, session)
  return session
}

function getCurrentUser() {
  const session = read(K.session, null)
  if (!session) return null
  const user = findUser(session.openid)
  return Object.assign({}, session, user ? { name: user.name, dept: user.dept } : {})
}

function logout() {
  wx.removeStorageSync(K.session)
  return true
}

function getProfile() {
  const session = read(K.session, null)
  const user = session ? findUser(session.openid) : null
  const source = user || seed.DEFAULT_PROFILE
  return {
    name: source.name || '',
    dept: source.dept || '',
    gender: source.gender || 'male',
    age: Number(source.age) || 30,
    height: Number(source.height) || 170,
    weight: Number(source.weight) || 65,
    activity: source.activity || 'light',
    allergens: (source.allergens || []).slice()
  }
}

function saveProfile(profile) {
  const session = requireSession()
  const users = read(K.users, [])
  const user = users.find(function (u) { return u.openid === session.openid })
  if (!user) throw new Error('用户不存在')
  user.name = (profile.name || user.name).trim()
  user.dept = (profile.dept || user.dept || '').trim()
  user.gender = profile.gender === 'female' ? 'female' : 'male'
  user.age = Number(profile.age) || user.age
  user.height = Number(profile.height) || user.height
  user.weight = Number(profile.weight) || user.weight
  user.activity = profile.activity || user.activity
  user.allergens = (profile.allergens || []).slice()
  write(K.users, users)
  write(K.session, Object.assign({}, session, { name: user.name, dept: user.dept }))
  return getProfile()
}

/* ---------------- 菜品与菜谱 ---------------- */

function getDishes() {
  return read(K.dishes, []).map(function (d) { return Object.assign({}, d) })
}

function decorateDish(dish, profile) {
  const mine = (profile && profile.allergens) || []
  const conflict = (dish.allergens || []).filter(function (a) { return mine.indexOf(a) >= 0 })
  return Object.assign({}, dish, {
    conflict: conflict.length > 0,
    conflictText: conflict.join('、')
  })
}

function decorateMenu(menu, orders, profile) {
  const dishes = menu.dishIds
    .map(dishById)
    .filter(Boolean)
    .map(function (d) { return decorateDish(d, profile) })
  const reservedCount = orders.filter(function (o) {
    return o.menuId === menu.id && o.status !== 'cancelled'
  }).length
  return Object.assign({}, menu, {
    dishes: dishes,
    reservedCount: reservedCount,
    soldOut: reservedCount >= menu.maxCount,
    closed: dateUtil.isPastDeadline(menu.date, menu.deadline)
  })
}

function getMenus(date) {
  const orders = read(K.orders, [])
  const profile = getProfile()
  return read(K.menus, [])
    .filter(function (m) { return m.date === date })
    .map(function (m) { return decorateMenu(m, orders, profile) })
}

function getMenu(menuId) {
  const menu = read(K.menus, []).find(function (m) { return m.id === menuId })
  if (!menu) throw new Error('菜谱不存在')
  return decorateMenu(menu, read(K.orders, []), getProfile())
}

/* ---------------- 订餐 ---------------- */

function createOrder(payload) {
  const session = requireSession()
  const menuId = payload.menuId
  const items = payload.items || []
  const menu = read(K.menus, []).find(function (m) { return m.id === menuId })
  if (!menu) throw new Error('菜谱不存在')
  if (dateUtil.isPastDeadline(menu.date, menu.deadline)) throw new Error('该餐次已过订餐截止时间')
  if (!items.length) throw new Error('请至少选择一道菜品')

  items.forEach(function (item) {
    if (menu.dishIds.indexOf(item.dishId) < 0) throw new Error('所选菜品不在本餐次菜谱中')
    const qty = Number(item.qty)
    if (!qty || qty < 1 || qty > MAX_QTY_PER_DISH) {
      throw new Error('每道菜品可订 1~' + MAX_QTY_PER_DISH + ' 份')
    }
  })

  const orders = read(K.orders, [])
  const duplicated = orders.some(function (o) {
    return o.openid === session.openid && o.menuId === menuId && o.status !== 'cancelled'
  })
  if (duplicated) throw new Error('该餐次你已预订')

  const activeCount = orders.filter(function (o) {
    return o.menuId === menuId && o.status !== 'cancelled'
  }).length
  if (activeCount >= menu.maxCount) throw new Error('该餐次已订满')

  const order = buildOrder(session.openid, menu.date, menu.mealType, items, 'reserved')
  order.menuId = menu.id
  order.createdAt = Date.now()
  orders.unshift(order)
  write(K.orders, orders)
  return order
}

function getMyOrders() {
  const session = requireSession()
  return read(K.orders, [])
    .filter(function (o) { return o.openid === session.openid })
    .sort(function (a, b) { return b.createdAt - a.createdAt })
}

function getOrder(orderId) {
  const session = requireSession()
  const order = read(K.orders, []).find(function (o) {
    return o.id === orderId && (o.openid === session.openid || session.role === 'admin')
  })
  if (!order) throw new Error('订单不存在')
  return order
}

function cancelOrder(orderId) {
  const session = requireSession()
  const orders = read(K.orders, [])
  const order = orders.find(function (o) { return o.id === orderId && o.openid === session.openid })
  if (!order) throw new Error('订单不存在')
  if (order.status !== 'reserved') throw new Error('只有待取餐订单可以取消')
  order.status = 'cancelled'
  write(K.orders, orders)
  return order
}

function verifyOrder(pickupCode) {
  const session = requireSession()
  if (session.role !== 'admin') throw new Error('仅管理员可核销')
  const code = String(pickupCode || '').trim()
  const orders = read(K.orders, [])
  const order = orders.find(function (o) { return o.pickupCode === code })
  if (!order) throw new Error('取餐码无效')
  if (order.status === 'completed') throw new Error('该订单已核销')
  if (order.status === 'cancelled') throw new Error('该订单已取消')
  order.status = 'completed'
  order.verifiedAt = Date.now()
  write(K.orders, orders)
  return order
}

/** 管理员按取餐码查询订单（核销前预览） */
function lookupOrder(pickupCode) {
  requireAdmin()
  const code = String(pickupCode || '').trim()
  const order = read(K.orders, []).find(function (o) { return o.pickupCode === code })
  if (!order) throw new Error('取餐码无效')
  return order
}

/* ---------------- 营养统计 ---------------- */

function sumOrders(orders) {
  const merged = { kcal: 0, protein: 0, fat: 0, carb: 0, sodium: 0 }
  orders.forEach(function (order) {
    const t = order.total || {}
    merged.kcal += Number(t.kcal) || 0
    merged.protein += Number(t.protein) || 0
    merged.fat += Number(t.fat) || 0
    merged.carb += Number(t.carb) || 0
    merged.sodium += Number(t.sodium) || 0
  })
  return {
    kcal: Math.round(merged.kcal),
    protein: Math.round(merged.protein * 10) / 10,
    fat: Math.round(merged.fat * 10) / 10,
    carb: Math.round(merged.carb * 10) / 10,
    sodium: Math.round(merged.sodium)
  }
}

/** 统计口径：只计已核销（实际食用）的订单 */
function getIntakeRange(days) {
  const session = read(K.session, null)
  const dates = dateUtil.rangeDays(dateUtil.today(), days || 7)
  const orders = session
    ? read(K.orders, []).filter(function (o) {
        return o.openid === session.openid && o.status === 'completed'
      })
    : []
  return dates.map(function (date) {
    const dayOrders = orders.filter(function (o) { return o.date === date })
    const total = sumOrders(dayOrders)
    return {
      date: date,
      label: dateUtil.shortDate(date),
      orderCount: dayOrders.length,
      kcal: total.kcal,
      protein: total.protein,
      fat: total.fat,
      carb: total.carb,
      sodium: total.sodium
    }
  })
}

/** 今日已预订但未核销的能量，用于提示"核销后才计入统计" */
function getPendingIntake() {
  const session = read(K.session, null)
  const today = dateUtil.today()
  const orders = session
    ? read(K.orders, []).filter(function (o) {
        return o.openid === session.openid && o.date === today && o.status === 'reserved'
      })
    : []
  const total = sumOrders(orders)
  return { orderCount: orders.length, kcal: total.kcal, total: total }
}

/* ---------------- 管理员 ---------------- */

function requireAdmin() {
  const session = requireSession()
  if (session.role !== 'admin') throw new Error('仅管理员可操作')
  return session
}

function publishMenu(payload) {
  requireAdmin()
  const date = payload.date
  const mealType = payload.mealType
  const dishIds = payload.dishIds || []
  if (!date || !mealType) throw new Error('请选择日期和餐次')
  if (!dishIds.length) throw new Error('请至少选择一道菜品')
  const deadline = payload.deadline || '09:00'
  const maxCount = Number(payload.maxCount) || 50
  if (maxCount < 1) throw new Error('份数上限需大于 0')

  const menus = read(K.menus, [])
  let menu = menus.find(function (m) { return m.date === date && m.mealType === mealType })
  if (menu) {
    menu.dishIds = dishIds.slice()
    menu.deadline = deadline
    menu.maxCount = maxCount
  } else {
    menu = {
      id: 'menu_' + date + '_' + mealType,
      date: date,
      mealType: mealType,
      mealLabel: mealLabel(mealType),
      dishIds: dishIds.slice(),
      deadline: deadline,
      maxCount: maxCount
    }
    menus.push(menu)
  }
  write(K.menus, menus)
  return decorateMenu(menu, read(K.orders, []), getProfile())
}

function getMenuStats(date) {
  requireAdmin()
  const menus = read(K.menus, []).filter(function (m) { return m.date === date })
  const orders = read(K.orders, [])
  const summary = { reserved: 0, completed: 0, pending: 0, cancelled: 0, verifyRate: 0 }

  const list = menus.map(function (menu) {
    const related = orders.filter(function (o) { return o.menuId === menu.id })
    const completed = related.filter(function (o) { return o.status === 'completed' })
    const pending = related.filter(function (o) { return o.status === 'reserved' })
    const cancelled = related.filter(function (o) { return o.status === 'cancelled' })
    const active = completed.length + pending.length

    const countMap = {}
    related.filter(function (o) { return o.status !== 'cancelled' }).forEach(function (order) {
      order.items.forEach(function (item) {
        countMap[item.dishId] = countMap[item.dishId] || { name: item.name, qty: 0 }
        countMap[item.dishId].qty += item.qty
      })
    })
    const dishCounts = Object.keys(countMap)
      .map(function (id) { return { dishId: id, name: countMap[id].name, qty: countMap[id].qty } })
      .sort(function (a, b) { return b.qty - a.qty })

    summary.reserved += active
    summary.completed += completed.length
    summary.pending += pending.length
    summary.cancelled += cancelled.length

    return {
      id: menu.id,
      mealLabel: menu.mealLabel,
      deadline: menu.deadline,
      maxCount: menu.maxCount,
      reservedCount: active,
      completedCount: completed.length,
      pendingCount: pending.length,
      cancelledCount: cancelled.length,
      verifyRate: active ? Math.round((completed.length / active) * 100) : 0,
      dishCounts: dishCounts
    }
  })

  summary.verifyRate = summary.reserved
    ? Math.round((summary.completed / summary.reserved) * 100)
    : 0
  return { date: date, menus: list, summary: summary }
}

module.exports = {
  init,
  ensureSeed,
  login,
  getCurrentUser,
  logout,
  getProfile,
  saveProfile,
  getDishes,
  getMenus,
  getMenu,
  createOrder,
  getMyOrders,
  getOrder,
  cancelOrder,
  verifyOrder,
  lookupOrder,
  getIntakeRange,
  getPendingIntake,
  publishMenu,
  getMenuStats
}
