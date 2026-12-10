/**
 * 云函数端端到端测试
 *
 * 云函数里那套逻辑（权限校验、订单快照、核销、评分聚合）在真实云环境部署前
 * 从来没有被执行过。这个脚本用内存版 wx-server-sdk 把 cloudfunctions/api 跑起来，
 * 验证它与本地 mock 实现的行为一致，并检查两份 seed 数据没有漂移。
 *
 * 用法：node scripts/e2e-cloud.js
 */

const path = require('path')
const Module = require('module')
const { createCloud } = require('./fake-wx-server-sdk.js')

/* ---------------- 用替身替换 wx-server-sdk ---------------- */

const cloud = createCloud()
const originalLoad = Module._load
Module._load = function (request) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.apply(this, arguments)
}

const ROOT = path.join(__dirname, '..')
const api = require(path.join(ROOT, 'cloudfunctions', 'api', 'index.js'))
const cloudSeed = require(path.join(ROOT, 'cloudfunctions', 'api', 'seed.js'))
const appSeed = require(path.join(ROOT, 'miniprogram', 'services', 'seed.js'))
const dateUtil = require(path.join(ROOT, 'miniprogram', 'utils', 'date.js'))

const STAFF = 'openid_staff_01'
const ADMIN = 'openid_admin_01'

/* ---------------- 断言 ---------------- */

let passed = 0
const failures = []

function ok(name, condition, detail) {
  if (condition) {
    passed++
  } else {
    failures.push(name + (detail ? '：' + detail : ''))
  }
}

function eq(name, actual, expected) {
  ok(name, actual === expected, '期望 ' + expected + '，实际 ' + actual)
}

async function call(action, payload, openid) {
  cloud.__setOpenid(openid || STAFF)
  const res = await api.main({ action: action, payload: payload || {} })
  if (res.ok === false) throw new Error(res.errMsg)
  return res.data
}

async function throws(name, fn, expectedMessage) {
  try {
    await fn()
    failures.push(name + '：未抛出异常')
  } catch (err) {
    const msg = String((err && err.message) || '')
    if (expectedMessage && msg.indexOf(expectedMessage) < 0) {
      failures.push(name + '：异常信息不符，实际「' + msg + '」')
    } else {
      passed++
    }
  }
}

/* ---------------- 用例 ---------------- */

async function main() {
  const today = dateUtil.today()

  /* 集合不存在时的真实表现 */
  await throws('集合未创建时 ensureSeed 会失败（线上同样如此）', function () {
    return call('ensureSeed')
  }, 'not exists')

  const init = await call('initCollections')
  eq('首次初始化创建 7 个集合', init.created.length, 7)
  const initAgain = await call('initCollections')
  eq('重复初始化幂等', initAgain.created.length, 0)

  /* 种子数据 */
  const seeded = await call('ensureSeed')
  eq('首次播种成功', seeded.seeded, true)
  const seededAgain = await call('ensureSeed')
  eq('重复播种被跳过', seededAgain.seeded, false)

  const dishes = await call('getDishes')
  eq('云函数菜品数', dishes.length, 22)
  ok('菜品带启用标记', dishes.every(function (d) { return d.enabled === true }))
  ok('菜品评分字段已初始化', dishes.every(function (d) { return d.ratingCount === 0 }))

  /* 两份 seed 数据一致性（云函数与小程序各存一份，最容易漂移） */
  eq('两份 seed 菜品数一致', cloudSeed.DISHES.length, appSeed.DISHES.length)
  const drift = []
  appSeed.DISHES.forEach(function (app) {
    const target = cloudSeed.DISHES.find(function (d) { return d.id === app.id })
    if (!target) {
      drift.push(app.id + ' 缺失')
      return
    }
    ;['name', 'category', 'portion', 'kcal', 'protein', 'fat', 'carb', 'sodium', 'emoji'].forEach(function (key) {
      if (target[key] !== app[key]) drift.push(app.id + '.' + key)
    })
    if ((target.allergens || []).join(',') !== (app.allergens || []).join(',')) drift.push(app.id + '.allergens')
  })
  eq('两份 seed 菜品字段完全一致', drift.length, 0)
  ok('两份 seed 菜谱一致', appSeed.MEALS.every(function (meal) {
    const target = cloudSeed.MEALS.find(function (m) { return m.type === meal.type })
    return target && target.dishIds.join(',') === meal.dishIds.join(',')
  }))

  /* 登录与角色判定 */
  delete process.env.ADMIN_OPENIDS
  // 先关掉引导期自动授权，让角色判定用例可控（引导期的行为单独测）
  process.env.BOOTSTRAP_ADMIN = 'false'
  const staff = await call('login', { name: '张晓' }, STAFF)
  eq('默认登录为职工', staff.role, 'staff')

  process.env.ADMIN_OPENIDS = 'other_openid, ' + ADMIN
  const admin = await call('login', {}, ADMIN)
  eq('白名单内登录为管理员', admin.role, 'admin')
  const staffAgain = await call('login', {}, STAFF)
  eq('白名单外仍是职工', staffAgain.role, 'staff')

  /* whoami 诊断动作 */
  const whoStaff = await call('whoami', {}, STAFF)
  eq('whoami 返回自己的 openid', whoStaff.openid, STAFF)
  eq('职工未被识别为管理员', whoStaff.shouldBeAdmin, false)
  eq('whoami 读到当前角色', whoStaff.userRole, 'staff')
  const whoAdmin = await call('whoami', {}, ADMIN)
  eq('白名单用户被识别为管理员', whoAdmin.shouldBeAdmin, true)
  eq('whoami 环境变量命中', whoAdmin.envMatched, true)

  // admins 集合方式：写入一条记录后应被识别（不依赖环境变量）
  cloud.__db.store.get('admins').push({ _id: 'admin_doc_1', openid: STAFF })
  const whoByCollection = await call('whoami', {}, STAFF)
  eq('admins 集合命中', whoByCollection.adminsMatched, true)
  eq('admins 集合方式可成为管理员', whoByCollection.shouldBeAdmin, true)

  // 字段名写成 _openid 也应兼容（控制台自动生成的字段）
  cloud.__db.store.set('admins', [{ _id: 'admin_doc_2', _openid: STAFF }])
  eq('字段名为 _openid 时也兼容', (await call('login', {}, STAFF)).role, 'admin')

  // 复原：清空白名单后角色应退回职工，避免影响后续越权用例
  cloud.__db.store.set('admins', [])
  eq('移除白名单后角色退回职工', (await call('login', {}, STAFF)).role, 'staff')

  // 云函数里 add 不会自动写 _openid，必须显式写入，否则按 _openid 查询永远查不到
  const usersRaw = cloud.__db.store.get('users')
  ok('用户记录显式写入 _openid', usersRaw.length > 0 && usersRaw.every(function (u) { return !!u._openid }))
  const sessionsRaw = cloud.__db.store.get('sessions')
  ok('会话记录显式写入 _openid', sessionsRaw.length > 0 && sessionsRaw.every(function (s) { return !!s._openid }))
  eq('同一账号不会重复创建用户', usersRaw.length, 2)

  /* 菜谱与订餐 */
  const menus = await call('getMenus', { date: today })
  eq('今日菜谱 3 个餐次', menus.length, 3)
  ok('菜谱带菜品明细', menus[0].dishes.length > 0)
  ok('菜品带视觉兜底字段', typeof menus[0].dishes[0].ratingAvg === 'number')

  const tomorrow = dateUtil.addDays(today, 1)
  const tomorrowMenus = await call('getMenus', { date: tomorrow })
  const dinner = tomorrowMenus.find(function (m) { return m.mealType === 'dinner' })

  await throws('职工不能发布菜谱', function () {
    return call('publishMenu', { date: tomorrow, mealType: 'lunch', dishIds: ['d01'] }, STAFF)
  }, '仅管理员')

  await throws('空菜品不能下单', function () {
    return call('createOrder', { menuId: dinner.id, items: [] }, STAFF)
  }, '至少选择一道菜品')
  await throws('非菜谱菜品不能下单', function () {
    return call('createOrder', { menuId: dinner.id, items: [{ dishId: 'd99', qty: 1 }] }, STAFF)
  }, '不在本餐次菜谱中')
  await throws('份数越界被拦截', function () {
    return call('createOrder', { menuId: dinner.id, items: [{ dishId: dinner.dishIds[0], qty: 4 }] }, STAFF)
  }, '每道菜品可订')

  const order = await call('createOrder', {
    menuId: dinner.id,
    items: [{ dishId: dinner.dishIds[0], qty: 2 }]
  }, STAFF)
  eq('下单状态', order.status, 'reserved')
  ok('取餐码 6 位', /^\d{6}$/.test(order.pickupCode))
  ok('订单含营养快照', order.total.kcal > 0)
  const ordersRaw = cloud.__db.store.get('orders')
  ok('订单记录显式写入 _openid', ordersRaw.length > 0 && ordersRaw.every(function (o) {
    return o._openid === STAFF
  }))

  await throws('重复下单被拦截', function () {
    return call('createOrder', { menuId: dinner.id, items: [{ dishId: dinner.dishIds[0], qty: 1 }] }, STAFF)
  }, '已预订')

  /* 越权 */
  await throws('职工不能查核销订单', function () {
    return call('lookupOrder', { pickupCode: order.pickupCode }, STAFF)
  }, '仅管理员')
  await throws('职工不能看备餐统计', function () {
    return call('getMenuStats', { date: tomorrow }, STAFF)
  }, '仅管理员')

  /* 核销 */
  const lookup = await call('lookupOrder', { pickupCode: order.pickupCode }, ADMIN)
  eq('管理员按取餐码查到订单', lookup.id, order.id)
  const verified = await call('verifyOrder', { pickupCode: order.pickupCode }, ADMIN)
  eq('核销后状态', verified.status, 'completed')
  await throws('重复核销被拦截', function () {
    return call('verifyOrder', { pickupCode: order.pickupCode }, ADMIN)
  }, '已核销')

  /* 评价 */
  await throws('未核销不能评价（换一单验证）', async function () {
    const other = await call('createOrder', {
      menuId: (await call('getMenus', { date: dateUtil.addDays(today, 2) }))[1].id,
      items: [{ dishId: 'd01', qty: 1 }]
    }, STAFF)
    return call('createReview', { orderId: other.id, rating: 5 }, STAFF)
  }, '核销后')

  await throws('评分越界被拦截', function () {
    return call('createReview', { orderId: order.id, rating: 9 }, STAFF)
  }, '1~5')

  const review = await call('createReview', {
    orderId: order.id,
    rating: 4,
    tags: ['口味好', '不存在的标签', '偏咸', '偏油', '份量足'],
    content: '  菜量合适  '
  }, STAFF)
  eq('评价星级', review.rating, 4)
  eq('非法标签被过滤且限 3 个', review.tags.length, 3)
  eq('评价文本去空格', review.content, '菜量合适')

  await throws('重复评价被拦截', function () {
    return call('createReview', { orderId: order.id, rating: 5 }, STAFF)
  }, '已评价')

  const myReview = await call('getOrderReview', { orderId: order.id }, STAFF)
  eq('可按订单查评价', myReview.id, review.id)

  const dishAfter = (await call('getDishes')).find(function (d) {
    return d.id === order.items[0].dishId
  })
  ok('菜品评分随评价聚合', dishAfter.ratingCount > 0 && dishAfter.ratingAvg > 0)

  await throws('职工不能看评价汇总', function () {
    return call('getReviewSummary', { date: tomorrow }, STAFF)
  }, '仅管理员')
  const summary = await call('getReviewSummary', { date: tomorrow }, ADMIN)
  ok('评价汇总有数据', summary.count > 0 && summary.avg >= 1 && summary.avg <= 5)
  ok('评价人姓名已脱敏', summary.recent.every(function (r) {
    return r.userName.indexOf('*') >= 0 || r.userName.length === 1
  }))

  /* 备餐统计 */
  const stats = await call('getMenuStats', { date: tomorrow }, ADMIN)
  ok('备餐统计有数据', stats.summary.reserved > 0)
  ok('统计包含菜品排行', stats.menus.some(function (m) { return m.dishCounts.length > 0 }))

  /* 菜品库 */
  await throws('职工不能新增菜品', function () {
    return call('saveDish', { name: '测试菜', kcal: 100 }, STAFF)
  }, '仅管理员')
  await throws('菜品名称必填', function () {
    return call('saveDish', { name: ' ', kcal: 100 }, ADMIN)
  }, '菜品名称')

  const newDish = await call('saveDish', {
    name: ' 南瓜粥 ',
    category: '汤羹',
    portion: '1碗(250ml)',
    kcal: 98,
    protein: 2.14,
    fat: 0.9,
    carb: 19.5,
    sodium: 14,
    allergens: ['牛奶', '不存在的过敏原'],
    image: 'cloud://fake/dish-images/pumpkin.jpg'
  }, ADMIN)
  eq('名称去空格', newDish.name, '南瓜粥')
  eq('营养值保留一位小数', newDish.protein, 2.1)
  eq('非法过敏原被过滤', newDish.allergens.length, 1)
  eq('图片 fileID 已保存', newDish.image, 'cloud://fake/dish-images/pumpkin.jpg')

  const disabled = await call('setDishEnabled', { dishId: newDish.id, enabled: false }, ADMIN)
  eq('停用生效', disabled.enabled, false)
  const stillThere = (await call('getDishes')).filter(function (d) { return d.id === newDish.id })
  eq('停用不删除', stillThere.length, 1)

  /* 图片：免费额度下靠云函数代理上传 + 临时链接渲染 */
  await throws('职工不能上传菜品图', function () {
    return call('uploadDishImage', { base64: 'AAAA', ext: 'jpg' }, STAFF)
  }, '仅管理员')
  await throws('空图片数据被拦截', function () {
    return call('uploadDishImage', { base64: '' }, ADMIN)
  }, '缺少图片数据')

  const fakeBase64 = Buffer.from('fake-jpeg-bytes').toString('base64')
  const uploadedImage = await call('uploadDishImage', { base64: fakeBase64, ext: 'jpg' }, ADMIN)
  ok('上传返回 fileID', String(uploadedImage.fileID).indexOf('cloud://') === 0)
  ok('上传返回可渲染的临时链接', String(uploadedImage.url).indexOf('https://') === 0)
  ok('文件写入云存储', cloud.__files.has(uploadedImage.cloudPath))

  const dishWithImage = await call('saveDish', {
    id: newDish.id,
    name: '南瓜小米粥',
    category: '汤羹',
    portion: '1碗(250ml)',
    kcal: 98,
    protein: 2.2,
    fat: 0.9,
    carb: 19.5,
    sodium: 14,
    image: uploadedImage.fileID
  }, ADMIN)
  eq('菜品保存 fileID', dishWithImage.image, uploadedImage.fileID)

  const dishesWithUrl = await call('getDishes')
  const target = dishesWithUrl.find(function (d) { return d.id === newDish.id })
  ok('菜品列表附带 imageUrl', target && String(target.imageUrl).indexOf('https://') === 0)
  ok('原始 fileID 未被覆盖', target && target.image === uploadedImage.fileID)

  const menusWithUrl = await call('getMenus', { date: today })
  const anyMenuDish = menusWithUrl[0].dishes[0]
  ok('菜谱里的菜品也带 imageUrl 字段（无图时为空串）', typeof anyMenuDish.imageUrl === 'string')

  /* 防超卖：原子计数闸门 */
  const dinnerDoc = cloud.__db.store.get('menus').find(function (m) { return m.id === dinner.id })
  ok('下单后 reservedCount 已增加', dinnerDoc.reservedCount >= 1)

  const limitedMenu = await call('publishMenu', {
    date: dateUtil.addDays(today, 3),
    mealType: 'breakfast',
    dishIds: ['d01'],
    deadline: '23:59',
    maxCount: 1
  }, ADMIN)
  eq('新发布菜谱计数初始为 0', limitedMenu.reservedCount, 0)

  const limitedOrder = await call('createOrder', {
    menuId: limitedMenu.id,
    items: [{ dishId: 'd01', qty: 1 }]
  }, STAFF)
  const limitedDoc = cloud.__db.store.get('menus').find(function (m) { return m.id === limitedMenu.id })
  eq('下单后计数变为 1', limitedDoc.reservedCount, 1)

  // 另一个账号先登录，再验证满额拦截
  await call('login', {}, 'openid_other_user')
  await throws('份数满额后拦截第二个用户', function () {
    return call('createOrder', { menuId: limitedMenu.id, items: [{ dishId: 'd01', qty: 1 }] }, 'openid_other_user')
  }, '已订满')

  await call('cancelOrder', { orderId: limitedOrder.id }, STAFF)
  const afterCancelDoc = cloud.__db.store.get('menus').find(function (m) { return m.id === limitedMenu.id })
  eq('取消后计数归还为 0', afterCancelDoc.reservedCount, 0)

  const reorderOther = await call('createOrder', {
    menuId: limitedMenu.id,
    items: [{ dishId: 'd01', qty: 1 }]
  }, 'openid_other_user')
  eq('取消释放额度后其他人可下单', reorderOther.status, 'reserved')

  // 计数被人为改坏后，重算动作应对齐回真实订单数
  const corruptDoc = cloud.__db.store.get('menus').find(function (m) { return m.id === limitedMenu.id })
  corruptDoc.reservedCount = 99
  const rebuild = await call('rebuildCounters', {}, ADMIN)
  ok('重算动作扫描到菜谱', rebuild.scanned > 0)
  ok('重算修复了不一致的计数', rebuild.fixed >= 1)
  const fixedDoc = cloud.__db.store.get('menus').find(function (m) { return m.id === limitedMenu.id })
  eq('重算后计数等于真实订单数', fixedDoc.reservedCount, 1)

  await throws('职工不能触发重算', function () {
    return call('rebuildCounters', {}, STAFF)
  }, '仅管理员')

  // 部署维护路径：云开发控制台的云端测试面板没有 openid，也必须能跑重算
  cloud.__setOpenid(undefined)
  const consoleRebuild = await api.main({ action: 'rebuildCounters', payload: {} })
  ok('无用户身份时允许重算（控制台维护路径）', consoleRebuild.ok === true)
  cloud.__setOpenid(STAFF)

  // 无身份调用需要登录的接口时，应给出可读提示而不是底层 SDK 报错
  cloud.__setOpenid(undefined)
  const noIdentity = await api.main({ action: 'getMyOrders', payload: {} })
  ok('无身份时返回可读提示', noIdentity.ok === false && /没有用户身份/.test(noIdentity.errMsg))
  cloud.__setOpenid(STAFF)

  /* 订阅消息 */
  delete process.env.SUBSCRIBE_TEMPLATE_ID
  await throws('未配置模板时下发提醒报错', function () {
    return call('sendReminder', { date: tomorrow, mealType: 'dinner' }, ADMIN)
  }, 'SUBSCRIBE_TEMPLATE_ID')

  process.env.SUBSCRIBE_TEMPLATE_ID = 'fake_template_id'
  const reminder = await call('sendReminder', { date: tomorrow, mealType: 'dinner' }, ADMIN)
  ok('提醒统计总数不为负', reminder.total >= 0 && reminder.sent + reminder.failed === reminder.total)
  ok('已下发订阅消息', cloud.openapi.subscribeMessage.sent.length === reminder.sent)

  /* 登录态 */
  await call('logout', {}, STAFF)
  eq('登出后无登录态', await call('getCurrentUser', {}, STAFF), null)

  /* 管理员引导：库里没有管理员时，第一个登录者自动成为管理员 */
  process.env.BOOTSTRAP_ADMIN = 'true'
  delete process.env.ADMIN_OPENIDS
  cloud.__db.store.set('users', [])
  cloud.__db.store.set('admins', [])
  const bootstrapAdmin = await call('login', {}, 'openid_bootstrap_first')
  eq('引导期第一个登录者成为管理员', bootstrapAdmin.role, 'admin')
  const secondUser = await call('login', {}, 'openid_bootstrap_second')
  eq('已有管理员后不再自动授权', secondUser.role, 'staff')

  const whoBootstrap = await call('whoami', {}, 'openid_bootstrap_second')
  eq('whoami 能报告引导期已关闭', whoBootstrap.bootstrapAvailable, false)
  ok('whoami 报告已有管理员数量', whoBootstrap.existingAdmins >= 1)

  // 关掉引导期后，即使库里没有管理员也不会自动授权
  process.env.BOOTSTRAP_ADMIN = 'false'
  cloud.__db.store.set('users', [])
  const noBootstrap = await call('login', {}, 'openid_no_bootstrap')
  eq('BOOTSTRAP_ADMIN=false 时不自动授权', noBootstrap.role, 'staff')

  console.log('云函数测试：通过 ' + passed + ' 项' + (failures.length ? '，失败 ' + failures.length + ' 项' : ''))
  failures.forEach(function (f) {
    console.log('  ✗ ' + f)
  })
  if (failures.length) process.exit(1)
}

main().catch(function (err) {
  console.error('测试执行异常：', err)
  process.exit(1)
})
