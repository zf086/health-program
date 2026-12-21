/**
 * 本地 Mock 数据服务
 *
 * 用 wx.setStorage 模拟后端，开箱即可运行，无需云开发环境。
 * 接口签名与 services/cloud.js 完全一致，切换 config.USE_CLOUD 后页面代码不用改。
 *
 * 安全说明：真实环境下的权限校验必须在云函数里做（见 cloudfunctions/api），
 * 这里仅用于演示，所以把校验写在同一套业务规则里，方便对照。
 */

const demoSpace = require('../utils/demo-space.js')
const dateUtil = require('../utils/date.js')
const nutrition = require('../utils/nutrition.js')
const reviewUtil = require('../utils/review.js')
const seed = require('./seed.js')

const K = {
  seeded: demoSpace + 'mvp_seeded_v2',
  users: demoSpace + 'mvp_users',
  dishes: demoSpace + 'mvp_dishes',
  menus: demoSpace + 'mvp_menus',
  orders: demoSpace + 'mvp_orders',
  reviews: demoSpace + 'mvp_reviews',
  session: demoSpace + 'mvp_session'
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

/**
 * 生成取餐码
 *
 * 6 位随机码在几百单的量级上确实可能撞号（生日问题），一旦撞号，
 * 管理员扫码会核销到别人的订单，所以这里必须避开已有码。
 */
function genPickupCode(existingCodes) {
  const used = existingCodes || []
  for (let i = 0; i < 50; i++) {
    const code = String(100000 + Math.floor(Math.random() * 900000))
    if (used.indexOf(code) < 0) return code
  }
  return String(100000 + Math.floor(Math.random() * 900000))
}

function mealLabel(type) {
  return seed.MEAL_LABEL[type] || type
}

/* ---------------- 初始化与演示数据 ---------------- */

function ensureSeed() {
  if (read(K.seeded, false)) return
  write(
    K.dishes,
    seed.DISHES.map(function (d) {
      return Object.assign({}, d, { ratingAvg: 0, ratingCount: 0, enabled: true })
    })
  )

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
        maxCount: meal.maxCount,
        reservedCount: 0
      })
    })
  }
  write(K.users, seed.USERS.map(function (u) { return Object.assign({}, u) }))

  const orders = []
  const usedCodes = []
  for (let i = 6; i >= 1; i--) {
    const date = dateUtil.addDays(base, -i)
    const dayIndex = 6 - i
    ;['breakfast', 'lunch', 'dinner'].forEach(function (type) {
      if (type === 'breakfast' && dayIndex % 2 === 1) return
      orders.push(buildOrder('mock_staff_01', date, type, demoItems(type, dayIndex), 'completed', usedCodes))
    })
  }
  orders.push(buildOrder('mock_staff_01', base, 'lunch', demoItems('lunch', 2), 'reserved', usedCodes))

  // 预置订单可能引用不在默认菜谱模板中的菜品（如午餐的杂粮饭 d02）：
  // 只给本次初始化生成的 Mock 菜谱副本补齐缺失菜品 ID，不改 seed 模板，也不影响后续业务逻辑。
  const menuByDateMeal = {}
  menus.forEach(function (menu) {
    menuByDateMeal[menu.date + '|' + menu.mealType] = menu
  })
  orders.forEach(function (order) {
    const menu = menuByDateMeal[order.date + '|' + order.mealType]
    if (!menu) return
    order.items.forEach(function (item) {
      if (menu.dishIds.indexOf(item.dishId) < 0) menu.dishIds.push(item.dishId)
    })
  })
  write(K.menus, menus)
  write(K.orders, orders)
  // 种子里已有订单，按实际订单数对齐防超卖计数
  syncMenuCounters()

  // 历史评价：让菜品评分在首次运行就有数据，同时保留部分订单"未评价"以便演示评价流程
  write(K.reviews, seedReviews(orders))
  rebuildDishRatings()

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

function buildOrder(openid, date, mealType, items, status, usedCodes) {
  const snapshots = snapshotItems(items)
  const pickupCode = genPickupCode(usedCodes)
  if (usedCodes) usedCodes.push(pickupCode)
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
    pickupCode: pickupCode,
    createdAt: dateUtil.toTimestamp(date, status === 'completed' ? '08:10' : '09:00'),
    verifiedAt: status === 'completed' ? dateUtil.toTimestamp(date, '12:05') : null
  }
}

/* ---------------- 评价（演示数据） ---------------- */

const REVIEW_TEMPLATES = [
  { rating: 5, tags: ['口味好', '份量足'], content: '荤素搭配合理，米饭软硬刚好。' },
  { rating: 4, tags: ['菜品新鲜', '温度合适'], content: '' },
  { rating: 5, tags: ['口味好', '搭配合理'], content: '今天的鱼很新鲜，汤也不油。' },
  { rating: 3, tags: ['偏咸'], content: '汤有点咸，建议少放一点盐。' },
  { rating: 4, tags: ['份量足'], content: '' },
  { rating: 5, tags: ['口味好', '温度合适'], content: '出锅就吃，温度合适。' },
  { rating: 2, tags: ['偏油', '份量偏少'], content: '红烧肉偏油，青菜份量可以再多些。' },
  { rating: 4, tags: ['菜品新鲜'], content: '' }
]

const EXTRA_REVIEWERS = ['王倩', '刘洋', '陈静']

function seedReviews(orders) {
  const reviews = []
  const completed = orders.filter(function (o) {
    return o.status === 'completed'
  })
  completed.forEach(function (order, index) {
    // 每 5 单留 1 单不评价，保证「待评价」状态在演示中能看到
    if (index % 5 === 4) return
    const tpl = REVIEW_TEMPLATES[index % REVIEW_TEMPLATES.length]
    reviews.push({
      id: uid('rev'),
      orderId: order.id,
      openid: order.openid,
      userName: '张晓',
      date: order.date,
      mealType: order.mealType,
      mealLabel: order.mealLabel,
      dishIds: order.items.map(function (item) {
        return item.dishId
      }),
      rating: tpl.rating,
      tags: tpl.tags.slice(),
      content: tpl.content,
      createdAt: (order.verifiedAt || order.createdAt) + 30 * 60 * 1000
    })
  })

  // 其他职工的同期评价，让菜品评分更有代表性（演示数据，不关联真实用户表）
  const menus = read(K.menus, [])
  EXTRA_REVIEWERS.forEach(function (name, index) {
    const date = dateUtil.addDays(dateUtil.today(), -(index + 1))
    const mealType = index % 2 === 0 ? 'lunch' : 'dinner'
    const menu = menus.find(function (m) {
      return m.date === date && m.mealType === mealType
    })
    if (!menu) return
    const tpl = REVIEW_TEMPLATES[(index + 3) % REVIEW_TEMPLATES.length]
    reviews.push({
      id: uid('rev'),
      orderId: 'seed_rev_' + index,
      openid: 'mock_staff_0' + (index + 2),
      userName: name,
      date: date,
      mealType: menu.mealType,
      mealLabel: menu.mealLabel,
      dishIds: menu.dishIds.slice(0, 4),
      rating: tpl.rating,
      tags: tpl.tags.slice(),
      content: tpl.content,
      createdAt: dateUtil.toTimestamp(date, '12:40')
    })
  })
  return reviews
}

/** 按全部评价重算菜品评分（写入 dishes，菜谱页直接读，无需额外请求） */
function rebuildDishRatings() {
  const dishes = read(K.dishes, [])
  const reviews = read(K.reviews, [])
  const stat = {}
  reviews.forEach(function (rev) {
    ;(rev.dishIds || []).forEach(function (id) {
      stat[id] = stat[id] || { sum: 0, count: 0 }
      stat[id].sum += Number(rev.rating) || 0
      stat[id].count += 1
    })
  })
  dishes.forEach(function (dish) {
    const s = stat[dish.id]
    dish.ratingCount = s ? s.count : 0
    dish.ratingAvg = s ? reviewUtil.roundAvg(s.sum / s.count) : 0
  })
  write(K.dishes, dishes)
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
  return read(K.dishes, []).map(function (d) {
    return Object.assign({ enabled: true }, d)
  })
}

/* ---------------- 菜品库维护（仅管理员） ---------------- */

function toNumber(value) {
  const num = Number(value)
  return isFinite(num) && num >= 0 ? num : 0
}

/**
 * 上传菜品图片
 *
 * 本地演示模式下没有云存储，用 wx.getFileSystemManager().saveFile 把临时文件
 * 转存到小程序本地用户目录（wxfile://usr/...），重启后仍然有效。
 * 云开发模式下由 services/cloud.js 改为上传云存储，返回 fileID。
 */
function uploadImage(tempFilePath) {
  requireAdmin()
  return new Promise(function (resolve, reject) {
    if (!tempFilePath) {
      reject(new Error('缺少图片文件'))
      return
    }
    let fs = null
    try {
      fs = wx.getFileSystemManager()
    } catch (err) {
      fs = null
    }
    if (!fs || !fs.saveFile) {
      // 环境不支持文件系统时，先用临时路径保证能预览（重启会失效）
      resolve({ fileID: tempFilePath, url: tempFilePath })
      return
    }
    fs.saveFile({
      tempFilePath: tempFilePath,
      success: function (res) {
        // 本地模式 fileID 就是本地路径，url 同值
        resolve({ fileID: res.savedFilePath, url: res.savedFilePath })
      },
      fail: function () {
        reject(new Error('图片保存失败，请重试'))
      }
    })
  })
}

/** 替换图片时清理旧的本地文件，避免占用用户目录空间 */
function removeLocalFile(path) {
  if (!path || String(path).indexOf('wxfile://') !== 0) return
  try {
    wx.getFileSystemManager().unlink({ filePath: path, fail: function () {} })
  } catch (err) {
    // 清理失败不影响主流程
  }
}

/** 新增或编辑菜品（id 存在则更新） */
function saveDish(payload) {
  requireAdmin()
  const input = payload || {}
  const name = String(input.name || '').trim()
  if (!name) throw new Error('请填写菜品名称')
  const kcal = Number(input.kcal)
  if (!isFinite(kcal) || kcal <= 0) throw new Error('请填写有效的热量（kcal）')

  const category = seed.CATEGORIES.indexOf(input.category) >= 0 ? input.category : '主食'
  const allergens = (input.allergens || []).filter(function (a) {
    return seed.ALLERGEN_OPTIONS.indexOf(a) >= 0
  })

  const data = {
    name: name,
    category: category,
    portion: String(input.portion || '').trim() || '1份',
    kcal: Math.round(kcal),
    protein: Math.round(toNumber(input.protein) * 10) / 10,
    fat: Math.round(toNumber(input.fat) * 10) / 10,
    carb: Math.round(toNumber(input.carb) * 10) / 10,
    sodium: Math.round(toNumber(input.sodium)),
    allergens: allergens,
    emoji: String(input.emoji || ''),
    image: String(input.image || ''),
    enabled: input.enabled !== false
  }

  const dishes = read(K.dishes, [])
  let dish = null
  if (input.id) {
    const index = dishes.findIndex(function (d) {
      return d.id === input.id
    })
    if (index < 0) throw new Error('菜品不存在')
    const old = dishes[index]
    if (old.image && old.image !== data.image) removeLocalFile(old.image)
    dish = Object.assign({}, old, data)
    dishes[index] = dish
  } else {
    dish = Object.assign(
      {
        id: uid('d'),
        ratingAvg: 0,
        ratingCount: 0,
        createdAt: Date.now()
      },
      data
    )
    dishes.push(dish)
  }
  write(K.dishes, dishes)
  return dish
}

/**
 * 启用 / 停用菜品
 *
 * 不做物理删除：历史菜谱和订单快照里都引用了 dishId，删掉会让旧数据解析不出来。
 * 停用只是让它不再出现在「发布菜谱」的可选列表里。
 */
function setDishEnabled(dishId, enabled) {
  requireAdmin()
  const dishes = read(K.dishes, [])
  const dish = dishes.find(function (d) {
    return d.id === dishId
  })
  if (!dish) throw new Error('菜品不存在')
  dish.enabled = !!enabled
  write(K.dishes, dishes)
  return dish
}

function decorateDish(dish, profile) {
  const mine = (profile && profile.allergens) || []
  const conflict = (dish.allergens || []).filter(function (a) { return mine.indexOf(a) >= 0 })
  return Object.assign({}, dish, {
    conflict: conflict.length > 0,
    conflictText: conflict.join('、'),
    ratingAvg: Number(dish.ratingAvg) || 0,
    ratingCount: Number(dish.ratingCount) || 0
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

/**
 * 按真实订单数重算菜谱的 reservedCount
 *
 * reservedCount 是防超卖闸门，必须与「非取消订单数」一致；
 * 历史数据或手工改动之后跑一次即可对齐。
 */
function syncMenuCounters() {
  const menus = read(K.menus, [])
  const orders = read(K.orders, [])
  const countMap = {}
  orders.forEach(function (o) {
    if (o.status !== 'cancelled') countMap[o.menuId] = (countMap[o.menuId] || 0) + 1
  })
  const details = []
  let fixed = 0
  menus.forEach(function (menu) {
    const actual = countMap[menu.id] || 0
    const before = typeof menu.reservedCount === 'number' ? menu.reservedCount : -1
    if (before !== actual) {
      menu.reservedCount = actual
      fixed++
    }
    details.push({ menuId: menu.id, before: before, actual: actual })
  })
  write(K.menus, menus)
  return { scanned: menus.length, fixed: fixed, details: details }
}

/** 管理员可手动触发重算 */
function rebuildCounters() {
  requireAdmin()
  return syncMenuCounters()
}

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

  // 与云函数同口径：用菜单上的 reservedCount 作为防超卖闸门
  const menus = read(K.menus, [])
  const target = menus.find(function (m) { return m.id === menuId })
  const used = Number(target.reservedCount) || 0
  if (used >= target.maxCount) throw new Error('该餐次已订满')

  const order = buildOrder(
    session.openid,
    menu.date,
    menu.mealType,
    items,
    'reserved',
    orders.map(function (o) {
      return o.pickupCode
    })
  )
  order.menuId = menu.id
  order.createdAt = Date.now()
  orders.unshift(order)
  write(K.orders, orders)

  target.reservedCount = used + 1
  write(K.menus, menus)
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

  // 取消后归还占用的份数，避免计数虚高把后面的人挡在门外
  const menus = read(K.menus, [])
  const menu = menus.find(function (m) { return m.id === order.menuId })
  if (menu) {
    menu.reservedCount = Math.max(0, (Number(menu.reservedCount) || 0) - 1)
    write(K.menus, menus)
  }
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

/* ---------------- 评价 ---------------- */

/** 评价：只有本人已核销的订单可以评价，且一单只能评一次 */
function createReview(payload) {
  const session = requireSession()
  const orderId = payload && payload.orderId
  const orders = read(K.orders, [])
  const order = orders.find(function (o) {
    return o.id === orderId && o.openid === session.openid
  })
  if (!order) throw new Error('订单不存在')
  if (order.status !== 'completed') throw new Error('取餐核销后才能评价')

  const reviews = read(K.reviews, [])
  const duplicated = reviews.some(function (r) {
    return r.orderId === orderId
  })
  if (duplicated) throw new Error('该订单已评价')

  const rating = Math.round(Number(payload.rating) || 0)
  if (rating < 1 || rating > 5) throw new Error('请选择 1~5 星评分')

  const tags = (payload.tags || [])
    .filter(function (tag) {
      return reviewUtil.ALL_TAGS.indexOf(tag) >= 0
    })
    .slice(0, reviewUtil.MAX_TAGS)
  const content = String(payload.content || '')
    .trim()
    .slice(0, reviewUtil.MAX_CONTENT)

  const review = {
    id: uid('rev'),
    orderId: orderId,
    openid: session.openid,
    userName: session.name || '职工',
    date: order.date,
    mealType: order.mealType,
    mealLabel: order.mealLabel,
    dishIds: order.items.map(function (item) {
      return item.dishId
    }),
    rating: rating,
    tags: tags,
    content: content,
    createdAt: Date.now()
  }
  reviews.unshift(review)
  write(K.reviews, reviews)
  rebuildDishRatings()
  return review
}

function getOrderReview(orderId) {
  const session = requireSession()
  return (
    read(K.reviews, []).find(function (r) {
      return r.orderId === orderId && (r.openid === session.openid || session.role === 'admin')
    }) || null
  )
}

function getMyReviews() {
  const session = requireSession()
  return read(K.reviews, [])
    .filter(function (r) {
      return r.openid === session.openid
    })
    .sort(function (a, b) {
      return b.createdAt - a.createdAt
    })
}

/** 管理员：某日评价概览（平均分、标签分布、最近评价） */
function getReviewSummary(date) {
  requireAdmin()
  const reviews = read(K.reviews, []).filter(function (r) {
    return r.date === date
  })
  const total = reviews.reduce(function (sum, r) {
    return sum + (Number(r.rating) || 0)
  }, 0)
  const tagMap = {}
  reviews.forEach(function (r) {
    ;(r.tags || []).forEach(function (tag) {
      tagMap[tag] = (tagMap[tag] || 0) + 1
    })
  })
  const tags = Object.keys(tagMap)
    .map(function (name) {
      return { name: name, count: tagMap[name], positive: reviewUtil.isPositive(name) }
    })
    .sort(function (a, b) {
      return b.count - a.count
    })
  return {
    date: date,
    count: reviews.length,
    avg: reviews.length ? reviewUtil.roundAvg(total / reviews.length) : 0,
    tags: tags,
    recent: reviews
      .slice()
      .sort(function (a, b) {
        return b.createdAt - a.createdAt
      })
      .slice(0, 5)
      .map(function (r) {
        return {
          id: r.id,
          userName: reviewUtil.maskName(r.userName),
          mealLabel: r.mealLabel,
          rating: r.rating,
          tags: r.tags,
          content: r.content
        }
      })
  }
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
      maxCount: maxCount,
      reservedCount: 0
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
      .map(function (id) {
        const dish = dishById(id)
        return {
          dishId: id,
          name: countMap[id].name,
          qty: countMap[id].qty,
          ratingAvg: dish ? Number(dish.ratingAvg) || 0 : 0,
          ratingCount: dish ? Number(dish.ratingCount) || 0 : 0
        }
      })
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
  saveDish,
  setDishEnabled,
  uploadImage,
  rebuildCounters,
  getMenus,
  getMenu,
  createOrder,
  getMyOrders,
  getOrder,
  cancelOrder,
  verifyOrder,
  lookupOrder,
  createReview,
  getOrderReview,
  getMyReviews,
  getReviewSummary,
  getIntakeRange,
  getPendingIntake,
  publishMenu,
  getMenuStats
}
