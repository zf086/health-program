/**
 * 统一云函数入口 api
 *
 * 所有前端请求都走这里：wx.cloud.callFunction({ name: 'api', data: { action, payload } })
 * 约定返回 { ok: true, data } 或 { ok: false, errMsg }。
 *
 * 安全设计：
 * 1. openid 一律从 cloud.getWXContext() 获取，不信任前端传参；
 * 2. 前端不直连云数据库，读写都经这里，数据库权限可设为"仅云函数可读写"；
 * 3. 管理员操作先校验角色。
 */

const lib = require('./lib')
const seed = require('./seed')

const col = lib.col
const command = lib.command

exports.main = async (event) => {
  const action = event && event.action
  const payload = (event && event.payload) || {}
  const openid = lib.cloud.getWXContext().OPENID
  try {
    const data = await handle(action, payload, openid)
    return { ok: true, data: data === undefined ? null : data }
  } catch (err) {
    return { ok: false, errMsg: err.message || String(err) }
  }
}

async function handle(action, payload, openid) {
  switch (action) {
    case 'ensureSeed':
      return ensureSeed()
    case 'login':
      return login(payload, openid)
    case 'getCurrentUser':
      return getCurrentUser(openid)
    case 'logout':
      return logout(openid)
    case 'getProfile':
      return getProfile(openid)
    case 'saveProfile':
      return saveProfile(payload, openid)
    case 'getDishes':
      return getDishes()
    case 'saveDish':
      return saveDish(payload, openid)
    case 'setDishEnabled':
      return setDishEnabled(payload, openid)
    case 'getMenus':
      return getMenus(payload, openid)
    case 'getMenu':
      return getMenu(payload, openid)
    case 'createOrder':
      return createOrder(payload, openid)
    case 'getMyOrders':
      return getMyOrders(openid)
    case 'getOrder':
      return getOrder(payload, openid)
    case 'cancelOrder':
      return cancelOrder(payload, openid)
    case 'lookupOrder':
      return lookupOrder(payload, openid)
    case 'verifyOrder':
      return verifyOrder(payload, openid)
    case 'createReview':
      return createReview(payload, openid)
    case 'getOrderReview':
      return getOrderReview(payload, openid)
    case 'getMyReviews':
      return getMyReviews(openid)
    case 'getReviewSummary':
      return getReviewSummary(payload, openid)
    case 'sendReminder':
      return sendReminder(payload, openid)
    case 'getIntakeRange':
      return getIntakeRange(payload, openid)
    case 'getPendingIntake':
      return getPendingIntake(openid)
    case 'publishMenu':
      return publishMenu(payload, openid)
    case 'getMenuStats':
      return getMenuStats(payload, openid)
    default:
      throw new Error('未知操作：' + action)
  }
}

/* ---------------- 初始化 ---------------- */

async function ensureSeed() {
  const countRes = await col('dishes').count()
  if (countRes.total > 0) return { seeded: false }

  for (const dish of seed.DISHES) {
    await col('dishes').add({ data: Object.assign({ ratingAvg: 0, ratingCount: 0, enabled: true }, dish) })
  }

  const base = lib.today()
  for (let i = -1; i <= 3; i++) {
    const date = lib.addDays(base, i)
    for (const meal of seed.MEALS) {
      await col('menus').add({
        data: {
          id: 'menu_' + date + '_' + meal.type,
          date: date,
          mealType: meal.type,
          mealLabel: meal.label,
          dishIds: meal.dishIds.slice(),
          deadline: meal.deadline,
          maxCount: meal.maxCount
        }
      })
    }
  }
  return { seeded: true }
}

/* ---------------- 用户与会话 ---------------- */

async function login(payload, openid) {
  // 角色由服务端判定，前端传什么都不作数：
  // 管理员白名单来自云函数环境变量 ADMIN_OPENIDS（逗号分隔的 openid），
  // 或云数据库 admins 集合（{ openid } 文档）。首次登录默认是职工。
  const shouldBeAdmin = await checkAdmin(openid)
  const role = shouldBeAdmin ? 'admin' : 'staff'
  const name = String(payload.name || '').trim()

  let user = await lib.getUser(openid)
  if (!user) {
    const data = Object.assign({}, seed.DEFAULT_PROFILE, {
      role: role,
      name: name || (role === 'admin' ? '管理员' : '职工'),
      dept: role === 'admin' ? '行政部' : '研发部',
      allergens: []
    })
    const addRes = await col('users').add({ data: data })
    user = Object.assign({ _id: addRes._id, _openid: openid }, data)
  } else {
    const patch = {}
    if (user.role !== role) patch.role = role
    if (name) patch.name = name
    if (Object.keys(patch).length) {
      await col('users').doc(user._id).update({ data: patch })
      Object.assign(user, patch)
    }
  }

  const session = await lib.getActiveSession(openid)
  if (session) {
    await col('sessions').doc(session._id).update({ data: { loginAt: Date.now() } })
  } else {
    await col('sessions').add({ data: { active: true, loginAt: Date.now() } })
  }

  return {
    openid: openid,
    role: user.role,
    name: user.name,
    dept: user.dept,
    loginAt: Date.now()
  }
}

/** 管理员判定：环境变量白名单优先，其次 admins 集合 */
async function checkAdmin(openid) {
  const list = String(process.env.ADMIN_OPENIDS || '')
    .split(',')
    .map(function (item) {
      return item.trim()
    })
    .filter(Boolean)
  if (list.indexOf(openid) >= 0) return true
  try {
    const res = await col('admins').where({ openid: openid }).limit(1).get()
    return res.data.length > 0
  } catch (err) {
    // admins 集合不存在时不阻塞登录
    return false
  }
}

async function getCurrentUser(openid) {
  const session = await lib.getActiveSession(openid)
  if (!session) return null
  const user = await lib.getUser(openid)
  if (!user) return null
  return {
    openid: openid,
    role: user.role,
    name: user.name,
    dept: user.dept,
    loginAt: session.loginAt
  }
}

async function logout(openid) {
  const session = await lib.getActiveSession(openid)
  if (session) {
    await col('sessions').doc(session._id).update({ data: { active: false } })
  }
  return true
}

async function getProfile(openid) {
  const user = await lib.getUser(openid)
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

async function saveProfile(payload, openid) {
  await lib.requireSession(openid)
  const user = await lib.requireUser(openid)
  const data = {
    name: String(payload.name || user.name || '').trim(),
    dept: String(payload.dept || user.dept || '').trim(),
    gender: payload.gender === 'female' ? 'female' : 'male',
    age: Number(payload.age) || user.age,
    height: Number(payload.height) || user.height,
    weight: Number(payload.weight) || user.weight,
    activity: payload.activity || user.activity,
    allergens: (payload.allergens || []).slice()
  }
  await col('users').doc(user._id).update({ data: data })
  return getProfile(openid)
}

/* ---------------- 菜品与菜谱 ---------------- */

async function getDishes() {
  const res = await col('dishes').limit(100).get()
  return res.data.map(function (d) {
    return Object.assign({ enabled: true }, d)
  })
}

/* ---------------- 菜品库维护（仅管理员） ---------------- */

function toNumber(value) {
  const num = Number(value)
  return isFinite(num) && num >= 0 ? num : 0
}

/** 新增或编辑菜品；图片为云存储 fileID（前端 uploadFile 后传入） */
async function saveDish(payload, openid) {
  await lib.requireAdmin(openid)
  const input = payload || {}
  const name = String(input.name || '').trim()
  if (!name) throw new Error('请填写菜品名称')
  const kcal = Number(input.kcal)
  if (!isFinite(kcal) || kcal <= 0) throw new Error('请填写有效的热量（kcal）')

  const data = {
    name: name,
    category: seed.CATEGORIES.indexOf(input.category) >= 0 ? input.category : '主食',
    portion: String(input.portion || '').trim() || '1份',
    kcal: Math.round(kcal),
    protein: Math.round(toNumber(input.protein) * 10) / 10,
    fat: Math.round(toNumber(input.fat) * 10) / 10,
    carb: Math.round(toNumber(input.carb) * 10) / 10,
    sodium: Math.round(toNumber(input.sodium)),
    allergens: (input.allergens || []).filter(function (a) {
      return seed.ALLERGEN_OPTIONS.indexOf(a) >= 0
    }),
    emoji: String(input.emoji || ''),
    image: String(input.image || ''),
    enabled: input.enabled !== false
  }

  if (input.id) {
    const exist = await col('dishes').where({ id: input.id }).limit(1).get()
    if (!exist.data.length) throw new Error('菜品不存在')
    await col('dishes').doc(exist.data[0]._id).update({ data: data })
    return Object.assign({}, exist.data[0], data)
  }

  const doc = Object.assign(
    {
      id: 'd_' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36),
      ratingAvg: 0,
      ratingCount: 0,
      createdAt: Date.now()
    },
    data
  )
  const addRes = await col('dishes').add({ data: doc })
  return Object.assign({ _id: addRes._id }, doc)
}

async function setDishEnabled(payload, openid) {
  await lib.requireAdmin(openid)
  const exist = await col('dishes').where({ id: payload.dishId }).limit(1).get()
  if (!exist.data.length) throw new Error('菜品不存在')
  await col('dishes').doc(exist.data[0]._id).update({ data: { enabled: payload.enabled !== false } })
  return Object.assign({}, exist.data[0], { enabled: payload.enabled !== false })
}

function decorateDish(dish, profile) {
  const mine = (profile && profile.allergens) || []
  const conflict = (dish.allergens || []).filter(function (a) {
    return mine.indexOf(a) >= 0
  })
  return Object.assign({}, dish, {
    conflict: conflict.length > 0,
    conflictText: conflict.join('、'),
    ratingAvg: Number(dish.ratingAvg) || 0,
    ratingCount: Number(dish.ratingCount) || 0
  })
}

async function loadDishesByIds(ids) {
  if (!ids || !ids.length) return []
  const res = await col('dishes').where({ id: command.in(ids) }).limit(100).get()
  const map = {}
  res.data.forEach(function (d) {
    map[d.id] = d
  })
  return ids
    .map(function (id) {
      return map[id]
    })
    .filter(Boolean)
}

async function decorateMenus(menus, openid) {
  if (!menus.length) return []
  const profile = await getProfile(openid)
  const ids = menus.map(function (m) {
    return m.id
  })
  const ordersRes = await col('orders')
    .where({ menuId: command.in(ids), status: command.neq('cancelled') })
    .limit(1000)
    .get()
  const orders = ordersRes.data

  const result = []
  for (const menu of menus) {
    const dishes = (await loadDishesByIds(menu.dishIds)).map(function (d) {
      return decorateDish(d, profile)
    })
    const reservedCount = orders.filter(function (o) {
      return o.menuId === menu.id
    }).length
    result.push(
      Object.assign({}, menu, {
        dishes: dishes,
        reservedCount: reservedCount,
        soldOut: reservedCount >= menu.maxCount,
        closed: lib.isPastDeadline(menu.date, menu.deadline)
      })
    )
  }
  return result
}

async function getMenus(payload, openid) {
  const res = await col('menus').where({ date: payload.date }).limit(20).get()
  return decorateMenus(res.data, openid)
}

async function getMenu(payload, openid) {
  const res = await col('menus').where({ id: payload.menuId }).limit(1).get()
  if (!res.data.length) throw new Error('菜谱不存在')
  const list = await decorateMenus(res.data, openid)
  return list[0]
}

/* ---------------- 订餐 ---------------- */

function normalizeOrder(doc) {
  return Object.assign({}, doc, { id: doc._id })
}

async function createOrder(payload, openid) {
  await lib.requireSession(openid)

  const menuRes = await col('menus').where({ id: payload.menuId }).limit(1).get()
  const menu = menuRes.data[0]
  if (!menu) throw new Error('菜谱不存在')
  if (lib.isPastDeadline(menu.date, menu.deadline)) throw new Error('该餐次已过订餐截止时间')

  const items = payload.items || []
  if (!items.length) throw new Error('请至少选择一道菜品')
  items.forEach(function (item) {
    if (menu.dishIds.indexOf(item.dishId) < 0) throw new Error('所选菜品不在本餐次菜谱中')
    const qty = Number(item.qty)
    if (!qty || qty < 1 || qty > lib.MAX_QTY_PER_DISH) {
      throw new Error('每道菜品可订 1~' + lib.MAX_QTY_PER_DISH + ' 份')
    }
  })

  const duplicated = await col('orders')
    .where({ _openid: openid, menuId: menu.id, status: command.neq('cancelled') })
    .limit(1)
    .get()
  if (duplicated.data.length) throw new Error('该餐次你已预订')

  const active = await col('orders')
    .where({ menuId: menu.id, status: command.neq('cancelled') })
    .count()
  if (active.total >= menu.maxCount) throw new Error('该餐次已订满')

  const dishes = await loadDishesByIds(
    items.map(function (item) {
      return item.dishId
    })
  )
  const dishMap = {}
  dishes.forEach(function (d) {
    dishMap[d.id] = d
  })
  const snapshots = items.map(function (item) {
    const d = dishMap[item.dishId] || {}
    return {
      dishId: item.dishId,
      name: d.name || '未知菜品',
      portion: d.portion || '',
      kcal: d.kcal || 0,
      protein: d.protein || 0,
      fat: d.fat || 0,
      carb: d.carb || 0,
      sodium: d.sodium || 0,
      qty: Number(item.qty)
    }
  })

  const order = {
    menuId: menu.id,
    date: menu.date,
    mealType: menu.mealType,
    mealLabel: menu.mealLabel,
    items: snapshots,
    total: lib.sumNutrition(snapshots),
    status: 'reserved',
    pickupCode: lib.genPickupCode(),
    createdAt: Date.now(),
    verifiedAt: null
  }
  const addRes = await col('orders').add({ data: order })
  return Object.assign({ id: addRes._id, openid: openid }, order)
}

async function getMyOrders(openid) {
  await lib.requireSession(openid)
  const res = await col('orders')
    .where({ _openid: openid })
    .orderBy('createdAt', 'desc')
    .limit(50)
    .get()
  return res.data.map(normalizeOrder)
}

async function getOrder(payload, openid) {
  await lib.requireSession(openid)
  const user = await lib.requireUser(openid)
  let doc
  try {
    const res = await col('orders').doc(payload.orderId).get()
    doc = res.data
  } catch (err) {
    throw new Error('订单不存在')
  }
  if (!doc) throw new Error('订单不存在')
  if (doc._openid !== openid && user.role !== 'admin') throw new Error('订单不存在')
  return normalizeOrder(doc)
}

async function cancelOrder(payload, openid) {
  await lib.requireSession(openid)
  let doc
  try {
    const res = await col('orders').doc(payload.orderId).get()
    doc = res.data
  } catch (err) {
    throw new Error('订单不存在')
  }
  if (!doc || doc._openid !== openid) throw new Error('订单不存在')
  if (doc.status !== 'reserved') throw new Error('只有待取餐订单可以取消')
  await col('orders').doc(payload.orderId).update({ data: { status: 'cancelled' } })
  doc.status = 'cancelled'
  return normalizeOrder(doc)
}

async function lookupOrder(payload, openid) {
  await lib.requireAdmin(openid)
  const code = String(payload.pickupCode || '').trim()
  const res = await col('orders').where({ pickupCode: code }).limit(1).get()
  if (!res.data.length) throw new Error('取餐码无效')
  return normalizeOrder(res.data[0])
}

async function verifyOrder(payload, openid) {
  await lib.requireAdmin(openid)
  const code = String(payload.pickupCode || '').trim()
  const res = await col('orders').where({ pickupCode: code }).limit(1).get()
  const order = res.data[0]
  if (!order) throw new Error('取餐码无效')
  if (order.status === 'completed') throw new Error('该订单已核销')
  if (order.status === 'cancelled') throw new Error('该订单已取消')
  await col('orders').doc(order._id).update({
    data: { status: 'completed', verifiedAt: Date.now() }
  })
  order.status = 'completed'
  order.verifiedAt = Date.now()
  return normalizeOrder(order)
}

/* ---------------- 评价 ---------------- */

/** 评价：本人已核销订单，一单一次；评价后增量更新菜品评分 */
async function createReview(payload, openid) {
  await lib.requireSession(openid)
  const orderId = payload && payload.orderId
  let order
  try {
    const res = await col('orders').doc(orderId).get()
    order = res.data
  } catch (err) {
    throw new Error('订单不存在')
  }
  if (!order || order._openid !== openid) throw new Error('订单不存在')
  if (order.status !== 'completed') throw new Error('取餐核销后才能评价')

  const dup = await col('reviews').where({ orderId: orderId }).limit(1).get()
  if (dup.data.length) throw new Error('该订单已评价')

  const rating = Math.round(Number(payload.rating) || 0)
  if (rating < 1 || rating > 5) throw new Error('请选择 1~5 星评分')

  const tags = (payload.tags || [])
    .filter(function (tag) {
      return lib.REVIEW_ALL_TAGS.indexOf(tag) >= 0
    })
    .slice(0, lib.REVIEW_MAX_TAGS)
  const content = String(payload.content || '')
    .trim()
    .slice(0, lib.REVIEW_MAX_CONTENT)

  const user = await lib.requireUser(openid)
  const review = {
    orderId: orderId,
    userName: user.name || '职工',
    date: order.date,
    mealType: order.mealType,
    mealLabel: order.mealLabel,
    dishIds: (order.items || []).map(function (item) {
      return item.dishId
    }),
    rating: rating,
    tags: tags,
    content: content,
    createdAt: Date.now()
  }
  const addRes = await col('reviews').add({ data: review })

  await updateDishRatings(review.dishIds, rating)
  return Object.assign({ id: addRes._id, openid: openid }, review)
}

/** 增量更新菜品评分：avg' = (avg*count + rating) / (count+1) */
async function updateDishRatings(dishIds, rating) {
  if (!dishIds || !dishIds.length) return
  const res = await col('dishes').where({ id: command.in(dishIds) }).limit(100).get()
  for (const dish of res.data) {
    const count = Number(dish.ratingCount) || 0
    const avg = Number(dish.ratingAvg) || 0
    await col('dishes')
      .doc(dish._id)
      .update({
        data: {
          ratingCount: count + 1,
          ratingAvg: lib.roundAvg((avg * count + rating) / (count + 1))
        }
      })
  }
}

async function getOrderReview(payload, openid) {
  await lib.requireSession(openid)
  const user = await lib.requireUser(openid)
  const res = await col('reviews').where({ orderId: payload.orderId }).limit(1).get()
  const review = res.data[0]
  if (!review) return null
  if (review._openid !== openid && user.role !== 'admin') return null
  return Object.assign({}, review, { id: review._id })
}

async function getMyReviews(openid) {
  await lib.requireSession(openid)
  const res = await col('reviews')
    .where({ _openid: openid })
    .orderBy('createdAt', 'desc')
    .limit(50)
    .get()
  return res.data.map(function (doc) {
    return Object.assign({}, doc, { id: doc._id })
  })
}

async function getReviewSummary(payload, openid) {
  await lib.requireAdmin(openid)
  const res = await col('reviews').where({ date: payload.date }).limit(200).get()
  const reviews = res.data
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
      return {
        name: name,
        count: tagMap[name],
        positive: lib.REVIEW_POSITIVE_TAGS.indexOf(name) >= 0
      }
    })
    .sort(function (a, b) {
      return b.count - a.count
    })
  return {
    date: payload.date,
    count: reviews.length,
    avg: reviews.length ? lib.roundAvg(total / reviews.length) : 0,
    tags: tags,
    recent: reviews
      .slice()
      .sort(function (a, b) {
        return b.createdAt - a.createdAt
      })
      .slice(0, 5)
      .map(function (r) {
        return {
          id: r._id,
          userName: lib.maskName(r.userName),
          mealLabel: r.mealLabel,
          rating: r.rating,
          tags: r.tags,
          content: r.content
        }
      })
  }
}

/* ---------------- 订阅消息 ---------------- */

/**
 * 给某个餐次的待取餐职工发送一次性订阅消息
 *
 * 前提：
 * 1. 云函数环境变量配置 SUBSCRIBE_TEMPLATE_ID（订阅消息模板 ID）；
 * 2. 职工此前在小程序内点击过授权，且授权次数未被消耗完；
 * 3. data 里的字段名（thing1/time2/thing3）必须与申请到的模板字段一致，否则会报 47003。
 */
async function sendReminder(payload, openid) {
  await lib.requireAdmin(openid)
  const templateId = process.env.SUBSCRIBE_TEMPLATE_ID
  if (!templateId) throw new Error('未在云函数环境变量中配置 SUBSCRIBE_TEMPLATE_ID')

  const date = payload.date
  const mealType = payload.mealType
  if (!date || !mealType) throw new Error('请指定日期与餐次')

  const res = await col('orders')
    .where({ date: date, mealType: mealType, status: 'reserved' })
    .limit(1000)
    .get()

  const openids = []
  res.data.forEach(function (order) {
    if (openids.indexOf(order._openid) < 0) openids.push(order._openid)
  })

  const result = { total: openids.length, sent: 0, failed: 0 }
  for (const target of openids) {
    try {
      await lib.cloud.openapi.subscribeMessage.send({
        touser: target,
        templateId: templateId,
        page: 'pages/orders/orders',
        data: {
          thing1: { value: String(payload.title || '订餐取餐提醒').slice(0, 20) },
          time2: { value: date + ' ' + (lib.MEAL_LABEL[mealType] || mealType) },
          thing3: { value: String(payload.remark || '请按时到食堂取餐').slice(0, 20) }
        },
        miniprogramState: 'formal'
      })
      result.sent++
    } catch (err) {
      // 用户未授权 / 授权已用完都会失败，属于正常情况，统计后跳过
      result.failed++
    }
  }
  return result
}

/* ---------------- 营养统计 ---------------- */

function sumTotals(orders) {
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

async function getIntakeRange(payload, openid) {
  const days = Number(payload.days) || 7
  const dates = lib.rangeDays(lib.today(), days)
  const session = await lib.getActiveSession(openid)
  if (!session) {
    return dates.map(function (date) {
      return {
        date: date,
        label: lib.shortDate(date),
        orderCount: 0,
        kcal: 0,
        protein: 0,
        fat: 0,
        carb: 0,
        sodium: 0
      }
    })
  }
  const res = await col('orders')
    .where({ _openid: openid, status: 'completed', date: command.in(dates) })
    .limit(1000)
    .get()
  return dates.map(function (date) {
    const list = res.data.filter(function (o) {
      return o.date === date
    })
    const total = sumTotals(list)
    return {
      date: date,
      label: lib.shortDate(date),
      orderCount: list.length,
      kcal: total.kcal,
      protein: total.protein,
      fat: total.fat,
      carb: total.carb,
      sodium: total.sodium
    }
  })
}

async function getPendingIntake(openid) {
  const session = await lib.getActiveSession(openid)
  if (!session) return { orderCount: 0, kcal: 0, total: { kcal: 0, protein: 0, fat: 0, carb: 0, sodium: 0 } }
  const res = await col('orders')
    .where({ _openid: openid, date: lib.today(), status: 'reserved' })
    .limit(100)
    .get()
  const total = sumTotals(res.data)
  return { orderCount: res.data.length, kcal: total.kcal, total: total }
}

/* ---------------- 管理员 ---------------- */

async function publishMenu(payload, openid) {
  await lib.requireAdmin(openid)
  const date = payload.date
  const mealType = payload.mealType
  const dishIds = payload.dishIds || []
  if (!date || !mealType) throw new Error('请选择日期和餐次')
  if (!dishIds.length) throw new Error('请至少选择一道菜品')
  const deadline = payload.deadline || '09:00'
  const maxCount = Number(payload.maxCount) || 50
  if (maxCount < 1) throw new Error('份数上限需大于 0')

  const existRes = await col('menus')
    .where({ date: date, mealType: mealType })
    .limit(1)
    .get()
  const data = {
    id: 'menu_' + date + '_' + mealType,
    date: date,
    mealType: mealType,
    mealLabel: lib.MEAL_LABEL[mealType] || mealType,
    dishIds: dishIds.slice(),
    deadline: deadline,
    maxCount: maxCount
  }
  if (existRes.data.length) {
    await col('menus').doc(existRes.data[0]._id).update({ data: data })
  } else {
    await col('menus').add({ data: data })
  }
  return getMenu({ menuId: data.id }, openid)
}

async function getMenuStats(payload, openid) {
  await lib.requireAdmin(openid)
  const date = payload.date
  const menuRes = await col('menus').where({ date: date }).limit(20).get()
  const menus = menuRes.data
  const ids = menus.map(function (m) {
    return m.id
  })
  const orders = ids.length
    ? (await col('orders').where({ menuId: command.in(ids) }).limit(1000).get()).data
    : []

  const summary = { reserved: 0, completed: 0, pending: 0, cancelled: 0, verifyRate: 0 }
  const dishRes = await col('dishes').limit(100).get()
  const dishMap = {}
  dishRes.data.forEach(function (d) {
    dishMap[d.id] = d
  })
  const list = menus.map(function (menu) {
    const related = orders.filter(function (o) {
      return o.menuId === menu.id
    })
    const completed = related.filter(function (o) {
      return o.status === 'completed'
    })
    const pending = related.filter(function (o) {
      return o.status === 'reserved'
    })
    const cancelled = related.filter(function (o) {
      return o.status === 'cancelled'
    })
    const active = completed.length + pending.length

    const countMap = {}
    related
      .filter(function (o) {
        return o.status !== 'cancelled'
      })
      .forEach(function (order) {
        order.items.forEach(function (item) {
          countMap[item.dishId] = countMap[item.dishId] || { name: item.name, qty: 0 }
          countMap[item.dishId].qty += item.qty
        })
      })
    const dishCounts = Object.keys(countMap)
      .map(function (id) {
        const dish = dishMap[id]
        return {
          dishId: id,
          name: countMap[id].name,
          qty: countMap[id].qty,
          ratingAvg: dish ? Number(dish.ratingAvg) || 0 : 0,
          ratingCount: dish ? Number(dish.ratingCount) || 0 : 0
        }
      })
      .sort(function (a, b) {
        return b.qty - a.qty
      })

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
