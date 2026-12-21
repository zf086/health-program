/**
 * 端到端回归测试（本地 Mock 数据层）
 *
 * 用 Node 模拟 wx 的本地存储 API，直接跑 services/mock.js 的完整业务链路，
 * 覆盖：登录、菜谱、订餐规则、越权校验、核销、营养统计、备餐统计、评价、订阅降级。
 * 目的是在没有微信开发者工具的环境里，也能验证业务规则是否被破坏。
 *
 * 用法：node scripts/e2e-mock.js
 */

const path = require('path')

/* ---------------- wx 模拟 ---------------- */

const storage = new Map()

global.wx = {
  getStorageSync(key) {
    return storage.has(key) ? storage.get(key) : ''
  },
  setStorageSync(key, value) {
    storage.set(key, value)
  },
  removeStorageSync(key) {
    storage.delete(key)
  },
  showToast() {},
  showModal() {},
  requestSubscribeMessage() {
    throw new Error('测试环境不支持订阅消息')
  }
}

const root = path.join(__dirname, '..', 'miniprogram')

// 这个脚本测的是本地 Mock 适配器，但 config.js 在正式部署后是 USE_CLOUD = true。
// 所以先把配置改回 false 再 require services —— services/index.js 在模块初始化时读这个开关，
// 这样测试始终跑本地实现，不受项目当前模式影响。
const appConfig = require(path.join(root, 'config.js'))
const originalUseCloud = appConfig.USE_CLOUD
appConfig.USE_CLOUD = false

const demoSpace = require('../miniprogram/utils/demo-space.js')
const services = require(path.join(root, 'services', 'index.js'))
const dateUtil = require(path.join(root, 'utils', 'date.js'))
const dishUtil = require(path.join(root, 'utils', 'dish.js'))
const qrcode = require(path.join(root, 'utils', 'qrcode.js'))
const subscribe = require(path.join(root, 'utils', 'subscribe.js'))

if (services.isCloud) {
  console.error('测试环境校验失败：e2e-mock 必须运行在本地适配器上')
  process.exit(1)
}
if (originalUseCloud) {
  console.log('提示：config.USE_CLOUD 当前为 true，本次测试已临时切回本地 Mock')
}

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

async function throws(name, fn, expectedMessage) {
  try {
    await fn()
    failures.push(name + '：未抛出异常')
  } catch (err) {
    const msg = err && err.message
    if (expectedMessage && String(msg).indexOf(expectedMessage) < 0) {
      failures.push(name + '：异常信息不符，实际「' + msg + '」')
    } else {
      passed++
    }
  }
}

function setSession(openid, role, name) {
  const users = wx.getStorageSync(demoSpace + 'mvp_users') || []
  if (!users.some(function (u) { return u.openid === openid })) {
    users.push({
      openid: openid,
      role: role,
      name: name,
      dept: '测试部',
      gender: 'male',
      age: 30,
      height: 170,
      weight: 65,
      activity: 'light',
      allergens: []
    })
    wx.setStorageSync(demoSpace + 'mvp_users', users)
  }
  wx.setStorageSync(demoSpace + 'mvp_session', { openid: openid, role: role, name: name, loginAt: Date.now() })
}

/* ---------------- 用例 ---------------- */

async function main() {
  const today = dateUtil.today()

  /* 初始化与演示数据 */
  await services.ensureSeed()
  const presetOrders = wx.getStorageSync(demoSpace + 'mvp_orders') || []
  const presetMenus = wx.getStorageSync(demoSpace + 'mvp_menus') || []
  const missingPresetDishes = []
  presetOrders.forEach(function (order) {
    const menu = presetMenus.find(function (m) {
      return m.date === order.date && m.mealType === order.mealType
    })
    ;(order.items || []).forEach(function (item) {
      if (!menu || menu.dishIds.indexOf(item.dishId) < 0) {
        missingPresetDishes.push(order.date + ' ' + order.mealType + ':' + item.dishId)
      }
    })
  })
  ok('初始化预置订单菜品均属于对应日期餐次的初始菜谱', presetOrders.length > 0 && missingPresetDishes.length === 0, missingPresetDishes.join('、'))
  const dishes = await services.getDishes()
  eq('演示菜品 22 道', dishes.length, 22)
  ok('菜品带评分字段', typeof dishes[0].ratingAvg === 'number')
  ok('演示数据已生成历史评价', dishes.some(function (d) { return d.ratingCount > 0 }))

  const menus = await services.getMenus(today)
  eq('今日菜谱 3 个餐次', menus.length, 3)
  ok('菜谱带菜品明细', menus[0].dishes.length > 0)

  /* 未登录拦截 */
  eq('未登录时 getCurrentUser 为 null', await services.getCurrentUser(), null)
  await throws('未登录不能查订单', function () { return services.getMyOrders() }, '请先登录')
  await throws('未登录不能订餐', function () { return services.createOrder({ menuId: menus[0].id, items: [{ dishId: 'd01', qty: 1 }] }) }, '请先登录')

  /* 职工登录 */
  const staff = await services.login('staff')
  eq('职工登录成功', staff.role, 'staff')
  const me = await services.getCurrentUser()
  eq('登录态姓名', me.name, '张晓')

  const profile = await services.getProfile()
  ok('演示账号带花生过敏原', profile.allergens.indexOf('花生') >= 0)

  /* 菜谱过敏原冲突标记（需在登录后重新取菜谱，个人档案才生效） */
  const menusAfterLogin = await services.getMenus(today)
  const lunch = menusAfterLogin.find(function (m) { return m.mealType === 'lunch' })
  const decorated = dishUtil.decorateList(lunch.dishes)
  const peanut = decorated.find(function (d) { return d.name === '宫保鸡丁' })
  ok('过敏原冲突被标记', peanut && peanut.conflict === true)
  ok('菜品视觉字段齐全', decorated.every(function (d) { return !!d.emoji && !!d.toneBg }))

  /* 订餐规则 */
  const tomorrow = dateUtil.addDays(today, 1)
  const tomorrowMenus = await services.getMenus(tomorrow)
  const target = tomorrowMenus.find(function (m) { return m.mealType === 'dinner' })
  ok('明日有晚餐菜谱', !!target)

  await throws('空菜品不能下单', function () { return services.createOrder({ menuId: target.id, items: [] }) }, '至少选择一道菜品')
  await throws('菜品不在菜谱中', function () { return services.createOrder({ menuId: target.id, items: [{ dishId: 'd99', qty: 1 }] }) }, '不在本餐次菜谱中')
  await throws('份数超上限', function () { return services.createOrder({ menuId: target.id, items: [{ dishId: target.dishIds[0], qty: 4 }] }) }, '每道菜品可订')

  const order = await services.createOrder({
    menuId: target.id,
    items: [{ dishId: target.dishIds[0], qty: 2 }, { dishId: target.dishIds[1], qty: 1 }]
  })
  eq('下单后状态为待取餐', order.status, 'reserved')
  ok('取餐码为 6 位数字', /^\d{6}$/.test(order.pickupCode))
  ok('订单含营养快照', order.total.kcal > 0 && order.total.sodium > 0)

  await throws('同一餐次不能重复下单', function () {
    return services.createOrder({ menuId: target.id, items: [{ dishId: target.dishIds[0], qty: 1 }] })
  }, '已预订')

  const pastMenus = await services.getMenus(dateUtil.addDays(today, -1))
  const past = pastMenus.find(function (m) { return m.mealType === 'breakfast' })
  if (past) {
    await throws('已截止餐次不能下单', function () {
      return services.createOrder({ menuId: past.id, items: [{ dishId: past.dishIds[0], qty: 1 }] })
    }, '截止时间')
  }

  /* 越权：职工不能核销 */
  await throws('职工不能查核销订单', function () { return services.lookupOrder(order.pickupCode) }, '仅管理员')
  await throws('职工不能核销', function () { return services.verifyOrder(order.pickupCode) }, '仅管理员')
  await throws('职工不能看备餐统计', function () { return services.getMenuStats(today) }, '仅管理员')

  /* 评价规则：未核销不能评价 */
  await throws('未核销不能评价', function () {
    return services.createReview({ orderId: order.id, rating: 5 })
  }, '核销后')

  /* 取消订单后可以重新预订 */
  await services.cancelOrder(order.id)
  const cancelled = await services.getOrder(order.id)
  eq('取消后状态', cancelled.status, 'cancelled')
  const reorder = await services.createOrder({
    menuId: target.id,
    items: [{ dishId: target.dishIds[0], qty: 1 }]
  })
  eq('取消后可重新预订', reorder.status, 'reserved')

  // 防超卖计数：重新预订后 reservedCount 应为 1（此前那一单已取消）
  const menusAfterReorder = await services.getMenus(tomorrow)
  const reorderMenu = menusAfterReorder.find(function (m) { return m.id === target.id })
  eq('下单后 reservedCount 与有效订单数一致', reorderMenu.reservedCount, 1)

  // 取餐码必须唯一，否则管理员扫码会核销到别人的订单
  const myOrdersForCode = await services.getMyOrders()
  const codes = myOrdersForCode.map(function (o) {
    return o.pickupCode
  })
  eq('取餐码全局无重复', new Set(codes).size, codes.length)

  /* 满额拦截 */
  await services.logout()
  await services.login('admin')
  const limitedMenu = await services.publishMenu({
    date: dateUtil.addDays(today, 2),
    mealType: 'lunch',
    dishIds: ['d01', 'd14'],
    deadline: '11:00',
    maxCount: 1
  })
  await services.logout()
  await services.login('staff')
  await services.createOrder({ menuId: limitedMenu.id, items: [{ dishId: 'd01', qty: 1 }] })
  setSession('mock_staff_test', 'staff', '测试职工')
  await throws('份数订满后拦截', function () {
    return services.createOrder({ menuId: limitedMenu.id, items: [{ dishId: 'd01', qty: 1 }] })
  }, '已订满')
  const limitedAfter = (await services.getMenus(dateUtil.addDays(today, 2))).find(function (m) {
    return m.id === limitedMenu.id
  })
  eq('被拦截的下单不会虚增计数', limitedAfter.reservedCount, 1)

  /* 管理员核销 */
  await services.login('admin')
  const lookup = await services.lookupOrder(reorder.pickupCode)
  eq('按取餐码查到订单', lookup.id, reorder.id)
  const verified = await services.verifyOrder(reorder.pickupCode)
  eq('核销后状态', verified.status, 'completed')
  ok('核销时间已写入', !!verified.verifiedAt)
  await throws('重复核销被拦截', function () { return services.verifyOrder(reorder.pickupCode) }, '已核销')

  const stats = await services.getMenuStats(tomorrow)
  ok('备餐统计有数据', stats.summary.reserved > 0)
  ok('核销率在 0~100 之间', stats.summary.verifyRate >= 0 && stats.summary.verifyRate <= 100)
  const dinnerStats = stats.menus.find(function (m) { return m.id === target.id })
  ok('菜品份数排行按份数降序', dinnerStats.dishCounts[0].qty >= (dinnerStats.dishCounts[1] ? dinnerStats.dishCounts[1].qty : 0))
  ok('排行带菜品评分', typeof dinnerStats.dishCounts[0].ratingAvg === 'number')

  /* 营养统计口径：只计已核销 */
  await services.logout()
  await services.login('staff')
  const intake = await services.getIntakeRange(7)
  const todayIntake = intake[intake.length - 1]
  ok('近 7 天有 7 个数据点', intake.length === 7)
  ok('营养统计字段完整', ['kcal', 'protein', 'fat', 'carb', 'sodium'].every(function (k) { return typeof todayIntake[k] === 'number' }))

  // 统计口径校验：今日摄入应严格等于今日「已核销」订单之和，待取餐不计入
  const myOrders = await services.getMyOrders()
  const completedToday = myOrders.filter(function (o) {
    return o.status === 'completed' && o.date === today
  })
  const expectedKcal = completedToday.reduce(function (sum, o) {
    return sum + o.total.kcal
  }, 0)
  eq('今日摄入 = 今日已核销订单之和', todayIntake.kcal, expectedKcal)
  ok('存在待取餐订单时不计入摄入', myOrders.some(function (o) { return o.status === 'reserved' }))

  const pending = await services.getPendingIntake()
  ok('待取餐能量单独统计', pending.orderCount >= 0)

  /* 评价 */
  await throws('评分越界被拦截', function () {
    return services.createReview({ orderId: reorder.id, rating: 9 })
  }, '1~5')
  const review = await services.createReview({
    orderId: reorder.id,
    rating: 4,
    tags: ['口味好', '不存在的标签', '偏咸', '偏油', '份量足'],
    content: '  米饭有点硬，其他都还行。  '
  })
  eq('评价星级保存', review.rating, 4)
  eq('非法标签被过滤且最多 3 个', review.tags.length, 3)
  ok('非法标签不在结果中', review.tags.indexOf('不存在的标签') < 0)
  eq('评价文本被去除首尾空格', review.content, '米饭有点硬，其他都还行。')
  eq('评价关联菜品数', review.dishIds.length, 1)

  await throws('同一订单不能重复评价', function () {
    return services.createReview({ orderId: reorder.id, rating: 5 })
  }, '已评价')

  const orderReview = await services.getOrderReview(reorder.id)
  eq('可按订单查评价', orderReview.id, review.id)
  const mine = await services.getMyReviews()
  ok('我的评价列表包含新评价', mine.some(function (r) { return r.id === review.id }))

  const updatedDishes = await services.getDishes()
  const ratedDish = updatedDishes.find(function (d) { return d.id === reorder.items[0].dishId })
  ok('菜品评分随评价更新', ratedDish.ratingCount > 0 && ratedDish.ratingAvg > 0)

  await throws('职工不能看评价汇总', function () { return services.getReviewSummary(today) }, '仅管理员')

  await services.logout()
  await services.login('admin')
  const summary = await services.getReviewSummary(tomorrow)
  ok('评价汇总有数据', summary.count > 0)
  ok('平均分在 1~5 之间', summary.avg >= 1 && summary.avg <= 5)
  ok('标签按出现次数降序', summary.tags.every(function (t, i) {
    return i === 0 || summary.tags[i - 1].count >= t.count
  }))
  ok('评价人姓名已脱敏', summary.recent.every(function (r) {
    return r.userName.indexOf('*') >= 0 || r.userName.length === 1
  }))

  /* 个人档案 */
  await services.logout()
  await services.login('staff')
  const saved = await services.saveProfile({
    name: '张晓',
    dept: '研发部',
    gender: 'male',
    age: 30,
    height: 172,
    weight: 70,
    activity: 'moderate',
    allergens: ['花生', '虾']
  })
  eq('档案体重已更新', saved.weight, 70)
  eq('档案活动量已更新', saved.activity, 'moderate')
  ok('过敏原已更新', saved.allergens.indexOf('虾') >= 0)

  /* 菜品库维护 */
  await throws('职工不能新增菜品', function () {
    return services.saveDish({ name: '测试菜', kcal: 100 })
  }, '仅管理员')
  await throws('职工不能停用菜品', function () {
    return services.setDishEnabled('d01', false)
  }, '仅管理员')
  await throws('职工不能上传图片', function () {
    return services.uploadImage('wxfile://tmp/a.jpg')
  }, '仅管理员')

  await services.logout()
  await services.login('admin')

  await throws('菜品名称必填', function () {
    return services.saveDish({ name: '   ', kcal: 100 })
  }, '菜品名称')
  await throws('热量必须为正数', function () {
    return services.saveDish({ name: '测试菜', kcal: 0 })
  }, '热量')

  const newDish = await services.saveDish({
    name: '  南瓜粥  ',
    category: '不存在的分类',
    portion: '',
    kcal: 96,
    protein: '2.14',
    fat: '0.8',
    carb: '19',
    sodium: '12',
    allergens: ['牛奶', '不存在的过敏原'],
    image: 'wxfile://usr/nangua.jpg'
  })
  eq('菜品名称去除首尾空格', newDish.name, '南瓜粥')
  eq('非法分类回落为主食', newDish.category, '主食')
  eq('份量留空有兜底值', newDish.portion, '1份')
  eq('营养值保留一位小数', newDish.protein, 2.1)
  eq('非法过敏原被过滤', newDish.allergens.length, 1)
  eq('图片路径已保存', newDish.image, 'wxfile://usr/nangua.jpg')
  eq('新增菜品默认启用', newDish.enabled, true)

  const dishesAfterAdd = await services.getDishes()
  ok('新增菜品进入菜品库', dishesAfterAdd.some(function (d) { return d.id === newDish.id }))

  const editedDish = await services.saveDish({
    id: newDish.id,
    name: '南瓜小米粥',
    category: '汤羹',
    portion: '1碗(250ml)',
    kcal: 98,
    protein: 2.2,
    fat: 0.9,
    carb: 19.5,
    sodium: 14,
    allergens: ['牛奶'],
    image: ''
  })
  eq('编辑后名称更新', editedDish.name, '南瓜小米粥')
  eq('编辑后图片可清空', editedDish.image, '')
  ok('编辑不影响评分字段', typeof editedDish.ratingAvg === 'number')

  const disabledDish = await services.setDishEnabled(newDish.id, false)
  eq('停用生效', disabledDish.enabled, false)
  const dishesAfterDisable = await services.getDishes()
  eq(
    '停用不删除（历史菜谱仍可解析）',
    dishesAfterDisable.filter(function (d) { return d.id === newDish.id }).length,
    1
  )

  const uploaded = await services.uploadImage('wxfile://tmp/test.jpg')
  eq('无文件系统时 fileID 兜底为原路径', uploaded.fileID, 'wxfile://tmp/test.jpg')
  eq('本地模式预览链接与 fileID 一致', uploaded.url, 'wxfile://tmp/test.jpg')

  /* 计数重算：人为改坏后能对齐回真实订单数 */
  const allMenus = wx.getStorageSync(demoSpace + 'mvp_menus')
  const corruptTarget = allMenus.find(function (m) { return m.id === limitedMenu.id })
  corruptTarget.reservedCount = 99
  wx.setStorageSync(demoSpace + 'mvp_menus', allMenus)

  const rebuildResult = await services.rebuildCounters()
  ok('重算扫描到菜谱', rebuildResult.scanned > 0)
  ok('重算修复了不一致的计数', rebuildResult.fixed >= 1)
  const fixedMenus = wx.getStorageSync(demoSpace + 'mvp_menus')
  const fixedTarget = fixedMenus.find(function (m) { return m.id === limitedMenu.id })
  eq('重算后计数等于真实订单数', fixedTarget.reservedCount, 1)

  await services.logout()
  await services.login('staff')
  await throws('职工不能触发计数重算', function () {
    return services.rebuildCounters()
  }, '仅管理员')

  /* 订阅消息降级 */
  const sub = await subscribe.request('orderReminder')
  eq('未配置模板时静默降级', sub.ok, false)
  eq('降级原因正确', sub.reason, 'template-not-configured')

  /* 二维码编码 */
  const qr = qrcode.create('123456')
  eq('二维码尺寸', qr.size, 21)
  ok('二维码矩阵完整', qr.modules.length === 21 && qr.modules[0].length === 21)
  ok('二维码定位图形存在', qr.modules[0][0] === true && qr.modules[0][20] === true && qr.modules[20][0] === true)

  /* 登出 */
  await services.logout()
  eq('登出后无登录态', await services.getCurrentUser(), null)

  /* 输出 */
  console.log('端到端测试：通过 ' + passed + ' 项' + (failures.length ? '，失败 ' + failures.length + ' 项' : ''))
  failures.forEach(function (f) {
    console.log('  ✗ ' + f)
  })
  if (failures.length) process.exit(1)
}

main().catch(function (err) {
  console.error('测试执行异常：', err)
  process.exit(1)
})
