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
    case 'initCollections':
      return initCollections()
    case 'ensureSeed':
      return ensureSeed()
    case 'login':
      return login(payload, openid)
    case 'whoami':
      return whoami(openid)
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
    case 'uploadDishImage':
      return uploadDishImage(payload, openid)
    case 'setDishEnabled':
      return setDishEnabled(payload, openid)
    case 'rebuildCounters':
      return rebuildCounters(payload, openid)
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

const COLLECTIONS = ['users', 'dishes', 'menus', 'orders', 'sessions', 'reviews', 'admins']

/**
 * 创建缺失的集合
 *
 * 云开发不会自动建集合，第一次调用任何读写接口都会因为「集合不存在」失败。
 * 部署后先执行一次这个动作，可以省掉在控制台逐个点 7 次。
 * 幂等：已存在的集合跳过；只建空集合，不写任何业务数据，因此不要求管理员身份。
 */
async function initCollections() {
  const created = []
  for (const name of COLLECTIONS) {
    try {
      await col(name).count()
    } catch (err) {
      await lib.db.createCollection(name)
      created.push(name)
    }
  }
  return { created: created, collections: COLLECTIONS }
}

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
          maxCount: meal.maxCount,
          reservedCount: 0
        }
      })
    }
  }
  return { seeded: true }
}

/* ---------------- 用户与会话 ---------------- */

async function login(payload, openid) {
  // 角色由服务端判定，前端传什么都不作数：
  // 1. 管理员白名单：环境变量 ADMIN_OPENIDS（逗号分隔）或云数据库 admins 集合；
  // 2. 引导期兜底：库里还没有任何管理员时，第一个登录的人自动成为管理员，
  //    这样部署后不用去控制台抄 openid 就能进管理端。
  //    正式环境请配置白名单，并把环境变量 BOOTSTRAP_ADMIN 设为 false 关掉这条兜底。
  let shouldBeAdmin = await checkAdmin(openid)
  if (!shouldBeAdmin && String(process.env.BOOTSTRAP_ADMIN || 'true') !== 'false') {
    try {
      const adminCount = await col('users').where({ role: 'admin' }).count()
      if (adminCount.total === 0) {
        shouldBeAdmin = true
        console.log('[login] 引导期：库中无管理员，' + openid + ' 自动成为管理员')
      }
    } catch (err) {
      console.warn('[login] 引导期检查失败：', (err && err.message) || err)
    }
  }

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
    // 云函数写入不会自动带 _openid，必须手动写，否则按 _openid 查询永远查不到
    data._openid = openid
    const addRes = await col('users').add({ data: data })
    user = Object.assign({ _id: addRes._id }, data)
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
    await col('sessions').add({ data: { _openid: openid, active: true, loginAt: Date.now() } })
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

  // 兼容两种写法：admins 集合里的字段可能叫 openid，也可能是控制台自动生成的 _openid
  const fields = ['openid', '_openid']
  for (const field of fields) {
    try {
      const query = {}
      query[field] = openid
      const res = await col('admins').where(query).limit(1).get()
      if (res.data.length > 0) return true
    } catch (err) {
      // 集合不存在或权限异常时不要阻塞登录，但要留日志便于排查
      console.warn('[checkAdmin] 查询 admins 失败，字段=' + field + '：', (err && err.message) || err)
    }
  }
  return false
}

/**
 * 自助诊断：为什么我不是管理员
 *
 * 只返回调用者自己的信息，不泄露他人数据。开通管理员失败时先跑这个，
 * 能直接看出是白名单没配置、字段名不对，还是 openid 抄错了。
 */
async function whoami(openid) {
  const envList = String(process.env.ADMIN_OPENIDS || '')
    .split(',')
    .map(function (item) {
      return item.trim()
    })
    .filter(Boolean)

  const result = {
    openid: openid,
    envConfigured: envList.length > 0,
    envMatched: envList.indexOf(openid) >= 0,
    adminsMatched: false,
    adminsCount: 0,
    adminsError: '',
    userRole: null,
    userName: null
  }

  try {
    const res = await col('admins').where({ openid: openid }).limit(5).get()
    result.adminsCount = res.data.length
    result.adminsMatched = res.data.length > 0
  } catch (err) {
    result.adminsError = (err && err.message) || String(err)
  }

  try {
    const user = await lib.getUser(openid)
    result.userRole = user ? user.role : null
    result.userName = user ? user.name : null
  } catch (err) {
    result.adminsError = result.adminsError || ((err && err.message) || String(err))
  }

  // 引导期是否还可用：库里没有管理员时，下一次登录会自动成为管理员
  try {
    const adminCount = await col('users').where({ role: 'admin' }).count()
    result.existingAdmins = adminCount.total
    result.bootstrapDisabled = String(process.env.BOOTSTRAP_ADMIN || 'true') === 'false'
    result.bootstrapAvailable = adminCount.total === 0 && !result.bootstrapDisabled
  } catch (err) {
    result.existingAdmins = -1
  }

  result.shouldBeAdmin = result.envMatched || result.adminsMatched || result.bootstrapAvailable
  return result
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

/* ---------------- 图片（云存储代理） ---------------- */

/**
 * 为什么图片要全走云函数
 *
 * 免费套餐（微信体验版）的云存储权限只允许「仅创建者可读写」，
 * 「所有用户可读」这类共享读权限属于付费个人版能力。
 * 如果直接把 fileID 交给 <image> 渲染，职工（非创建者）读不到图。
 *
 * 所以：上传用云函数写入（云函数有管理员权限），读取用 getTempFileURL 换临时链接。
 * 这样免费额度下也能做到「管理员上传、所有职工都能看到」。
 */

const IMAGE_URL_TTL = 110 * 60 * 1000 // 临时链接有效期 2 小时，这里提前 10 分钟失效
const imageUrlCache = new Map() // fileID -> { url, expire }

async function resolveImageUrls(fileIds) {
  const now = Date.now()
  const need = []
  fileIds.forEach(function (id) {
    if (!id || String(id).indexOf('cloud://') !== 0) return
    const hit = imageUrlCache.get(id)
    if (!hit || hit.expire <= now) need.push(id)
  })

  if (need.length) {
    try {
      const res = await lib.cloud.getTempFileURL({ fileList: need })
      ;(res.fileList || []).forEach(function (item) {
        if (item && item.tempFileURL) {
          imageUrlCache.set(item.fileID, {
            url: item.tempFileURL,
            expire: Date.now() + IMAGE_URL_TTL
          })
        }
      })
    } catch (err) {
      console.warn('[image] 获取临时链接失败：', (err && err.message) || err)
    }
  }

  const map = {}
  fileIds.forEach(function (id) {
    const hit = imageUrlCache.get(id)
    if (hit && hit.url) map[id] = hit.url
  })
  return map
}

/** 给菜品列表补上可直接渲染的 imageUrl（不覆盖原始 image 字段） */
async function attachImageUrls(dishes) {
  const ids = dishes
    .map(function (d) {
      return d.image
    })
    .filter(Boolean)
  // 没有图片时也统一带上空 imageUrl，前端不需要区分"字段缺失"和"没有图"
  if (!ids.length) {
    return dishes.map(function (d) {
      return Object.assign({}, d, { imageUrl: '' })
    })
  }

  const map = await resolveImageUrls(Array.from(new Set(ids)))
  return dishes.map(function (d) {
    return Object.assign({}, d, { imageUrl: map[d.image] || '' })
  })
}

/** 管理员上传菜品图：小程序端读成 base64 传上来，云函数写入云存储 */
async function uploadDishImage(payload, openid) {
  await lib.requireAdmin(openid)
  const base64 = String((payload && payload.base64) || '')
  if (!base64) throw new Error('缺少图片数据')
  // 请求体上限约 6MB，base64 膨胀 1/3，这里保守限制在 1.5MB 字符
  if (base64.length > 1.5 * 1024 * 1024) throw new Error('图片过大，请压缩后重试')

  const ext = (String((payload && payload.ext) || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg')
  const cloudPath = 'dish-images/' + Date.now() + '_' + Math.floor(Math.random() * 100000) + '.' + ext
  const res = await lib.cloud.uploadFile({
    cloudPath: cloudPath,
    fileContent: Buffer.from(base64, 'base64')
  })

  // 顺手换一个临时链接，前端上传后可以立刻预览（fileID 本身不能直接给 <image>）
  let url = ''
  try {
    const temp = await lib.cloud.getTempFileURL({ fileList: [res.fileID] })
    const first = (temp.fileList || [])[0]
    if (first && first.tempFileURL) {
      url = first.tempFileURL
      imageUrlCache.set(res.fileID, { url: url, expire: Date.now() + IMAGE_URL_TTL })
    }
  } catch (err) {
    console.warn('[image] 上传后取临时链接失败：', (err && err.message) || err)
  }

  return { fileID: res.fileID, cloudPath: cloudPath, url: url }
}

async function getDishes() {
  const res = await col('dishes').limit(100).get()
  const list = res.data.map(function (d) {
    return Object.assign({ enabled: true }, d)
  })
  return attachImageUrls(list)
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
    const raw = await loadDishesByIds(menu.dishIds)
    const dishes = await attachImageUrls(
      raw.map(function (d) {
        return decorateDish(d, profile)
      })
    )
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

  /**
   * 防超卖闸门
   *
   * 云开发事务不支持 where 查询，没法把「统计已订份数 + 写订单」放进一个事务，
   * 所以改用「原子自增 → 回读判断 → 超限回滚」：
   * 并发下单时两次自增不会互相覆盖，最坏情况是"多拦一单"（少卖一份），
   * 绝不会出现"卖了 81 份但只有 80 份餐"这种超卖。
   */
  const menuDocId = menu._id
  await col('menus').doc(menuDocId).update({ data: { reservedCount: command.inc(1) } })

  let usedCount = Number(menu.reservedCount || 0) + 1
  try {
    const afterInc = await col('menus').doc(menuDocId).get()
    if (afterInc.data && typeof afterInc.data.reservedCount === 'number') {
      usedCount = afterInc.data.reservedCount
    }
  } catch (err) {
    console.warn('[createOrder] 回读计数失败，按本地估算判断：', (err && err.message) || err)
  }
  if (usedCount > menu.maxCount) {
    await col('menus').doc(menuDocId).update({ data: { reservedCount: command.inc(-1) } })
    throw new Error('该餐次已订满')
  }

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
    _openid: openid,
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

  // 取餐码是 6 位随机数，量大了会撞号。控制台给 pickupCode 建唯一索引后，
  // 撞号会写入失败，这里换一个码重试，避免把错误直接抛给用户。
  let addRes = null
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        addRes = await col('orders').add({ data: order })
        break
      } catch (err) {
        if (attempt === 2) throw new Error('取餐码生成失败，请重试')
        order.pickupCode = lib.genPickupCode()
      }
    }
  } catch (err) {
    // 订单没写成功，把刚才占用的份数还回去，否则计数会虚高导致后面的人订不了
    try {
      await col('menus').doc(menuDocId).update({ data: { reservedCount: command.inc(-1) } })
    } catch (rollbackErr) {
      console.error('[createOrder] 回滚份数失败：', (rollbackErr && rollbackErr.message) || rollbackErr)
    }
    throw err
  }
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

  // 取消后把占用的份数还回去，避免计数虚高把后面的人挡在门外
  try {
    const menuRes = await col('menus').where({ id: doc.menuId }).limit(1).get()
    if (menuRes.data.length && Number(menuRes.data[0].reservedCount) > 0) {
      await col('menus')
        .doc(menuRes.data[0]._id)
        .update({ data: { reservedCount: command.inc(-1) } })
    }
  } catch (err) {
    console.warn('[cancelOrder] 归还份数失败：', (err && err.message) || err)
  }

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
    _openid: openid,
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
    // 更新已有菜谱时不动 reservedCount，否则会把已订份数清零、导致超卖
    await col('menus').doc(existRes.data[0]._id).update({ data: data })
  } else {
    data.reservedCount = 0
    await col('menus').add({ data: data })
  }
  return getMenu({ menuId: data.id }, openid)
}

/**
 * 重算菜谱份数计数
 *
 * reservedCount 是防超卖的闸门，必须与真实订单数一致。
 * 历史菜谱没有这个字段、或者手工改过数据之后，跑一次这个动作即可对齐。
 */
async function rebuildCounters(payload, openid) {
  // 部署维护动作：允许从云开发控制台直接触发（那时没有 openid）。
  // 小程序端调用一定带 openid，因此仍然要求管理员身份，不会被普通用户滥用。
  if (openid) {
    await lib.requireAdmin(openid)
  } else {
    console.log('[rebuildCounters] 控制台维护调用（无用户身份）')
  }

  const menusRes = await col('menus').limit(200).get()
  const ordersRes = await col('orders')
    .where({ status: command.neq('cancelled') })
    .limit(1000)
    .get()

  const countMap = {}
  ordersRes.data.forEach(function (order) {
    countMap[order.menuId] = (countMap[order.menuId] || 0) + 1
  })

  const details = []
  let fixed = 0
  for (const menu of menusRes.data) {
    const actual = countMap[menu.id] || 0
    const before = typeof menu.reservedCount === 'number' ? menu.reservedCount : -1
    if (before !== actual) {
      await col('menus').doc(menu._id).update({ data: { reservedCount: actual } })
      fixed++
    }
    details.push({ menuId: menu.id, before: before, actual: actual })
  }

  return { scanned: details.length, fixed: fixed, details: details }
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
