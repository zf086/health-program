/**
 * 选餐流程本地自动化测试（UI 改版新增）
 *
 * 用 Node 模拟 wx 与 Page，把「首页选菜 → 草稿持久化 → 登录认领 → 核对订单 → 提交 →
 * 订单列表 → 订单详情 → 营养统计 → 退出登录清理草稿」整条链路真实跑一遍，
 * 不需要微信开发者工具，也不会碰真实云端数据（全程本地 Mock 适配器 + 内存存储）。
 *
 * 覆盖的改版验收点：
 * 1. 首页选菜、加减、展开营养明细；菜品缺图用本地原创插画兜底
 * 2. 草稿：切换页面不丢、登录返回不丢、不同日期/餐次不互相覆盖、换账号看不到旧草稿
 * 3. 已预订 / 已截止 / 已订满时不能继续操作；重复点击提交只生成一单
 * 4. 订单页待取餐优先、六位取餐码；订单详情仅待取餐展示取餐码与二维码
 * 5. 营养统计：无已核销记录为空状态；单餐不出现「偏低」评价
 * 6. tabBar 改为 食堂 / 订单 / 营养 / 我的 后，switchTab 与 navigateTo 路径正确
 *
 * 用法：node scripts/ui-flow.js
 */

const fs = require('fs')
const path = require('path')

/* ---------------- wx / Page 模拟 ---------------- */

const storage = new Map()
const calls = {
  navigateTo: [],
  redirectTo: [],
  switchTab: [],
  navigateBack: 0,
  toasts: [],
  modals: []
}
let modalConfirm = true

global.wx = {
  getStorageSync(key) {
    return storage.has(key) ? storage.get(key) : ''
  },
  setStorageSync(key, value) {
    storage.set(key, JSON.parse(JSON.stringify(value)))
  },
  removeStorageSync(key) {
    storage.delete(key)
  },
  getStorageInfoSync() {
    return { keys: Array.from(storage.keys()) }
  },
  showToast(options) {
    calls.toasts.push((options && options.title) || '')
  },
  showModal(options) {
    calls.modals.push(options)
    if (options && options.success) {
      options.success({ confirm: modalConfirm, cancel: !modalConfirm })
    }
  },
  navigateTo(options) {
    calls.navigateTo.push(options.url)
  },
  redirectTo(options) {
    calls.redirectTo.push(options.url)
  },
  switchTab(options) {
    calls.switchTab.push(options.url)
  },
  navigateBack() {
    calls.navigateBack++
  },
  scanCode() {},
  requestSubscribeMessage() {
    throw new Error('测试环境不支持订阅消息')
  }
}

global.getApp = function () {
  return { globalData: {} }
}
global.getCurrentPages = function () {
  return [{}, {}]
}

const ROOT = path.join(__dirname, '..')
const MP = path.join(ROOT, 'miniprogram')

// 与 e2e-mock 相同：临时把开关切到本地 Mock（只改内存里的模块对象，不改文件）
const appConfig = require(path.join(MP, 'config.js'))
appConfig.USE_CLOUD = false

const demoSpace = require('../miniprogram/utils/demo-space.js')
const services = require(path.join(MP, 'services', 'index.js'))
const dateUtil = require(path.join(MP, 'utils', 'date.js'))
const dishUtil = require(path.join(MP, 'utils', 'dish.js'))
const draft = require(path.join(MP, 'utils', 'draft.js'))
const nutrition = require(path.join(MP, 'utils', 'nutrition.js'))

if (services.isCloud) {
  console.error('测试环境校验失败：ui-flow 必须运行在本地适配器上')
  process.exit(1)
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
  ok(name, actual === expected, '期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual))
}

function includes(name, text, part) {
  const hit = String(text || '').indexOf(part) >= 0
  ok(name, hit, '「' + text + '」不包含「' + part + '」')
  return hit
}

/* ---------------- Page 测试替身 ---------------- */

function setByPath(target, keyPath, value) {
  const parts = keyPath.split('.')
  let cur = target
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {}
    cur = cur[parts[i]]
  }
  cur[parts[parts.length - 1]] = value
}

function loadPageDef(rel) {
  const file = path.join(MP, 'pages', rel + '.js')
  delete require.cache[require.resolve(file)]
  let def = null
  global.Page = function (d) {
    def = d
  }
  require(file)
  return def
}

function openPage(rel, options) {
  const def = loadPageDef(rel)
  const inst = {}
  Object.keys(def).forEach(function (key) {
    inst[key] = typeof def[key] === 'function' ? def[key] : def[key]
  })
  inst.data = JSON.parse(JSON.stringify(def.data || {}))
  inst.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach(function (key) {
      if (key.indexOf('.') >= 0) setByPath(inst.data, key, patch[key])
      else inst.data[key] = patch[key]
    })
    if (typeof cb === 'function') cb()
  }
  if (typeof inst.onLoad === 'function') inst.onLoad(options || {})
  return inst
}

function tap(inst, handler, dataset) {
  return inst[handler]({
    currentTarget: { dataset: dataset || {} },
    detail: {}
  })
}

function wait(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms || 20)
  })
}

function last(list) {
  return list[list.length - 1]
}

function draftKey(menuId) {
  return demoSpace + 'canteen_draft_v1:' + menuId
}

function expectedKcal(dishes) {
  return dishes.reduce(function (sum, d) {
    return sum + (Number(d.kcal) || 0) * (Number(d.qty) || 0)
  }, 0)
}

/* ---------------- 测试主流程 ---------------- */

async function main() {
  await services.ensureSeed()

  const today = dateUtil.today()
  const tomorrow = dateUtil.addDays(today, 1)
  const lunchMenuId = 'menu_' + tomorrow + '_lunch'
  const dinnerMenuId = 'menu_' + tomorrow + '_dinner'
  const breakfastMenuId = 'menu_' + tomorrow + '_breakfast'

  /* ========== 0. 静态配置：tabBar 与跳转路径 ========== */
  const appJson = JSON.parse(fs.readFileSync(path.join(MP, 'app.json'), 'utf8'))
  eq('tabBar 有 4 个入口', appJson.tabBar.list.length, 4)
  eq(
    'tabBar 文案依次为 食堂/订单/营养/我的',
    appJson.tabBar.list.map(function (i) { return i.text }).join(','),
    '食堂,订单,营养,我的'
  )
  eq(
    'tabBar 页面依次为 index/orders/stats/mine',
    appJson.tabBar.list.map(function (i) { return i.pagePath }).join(','),
    'pages/index/index,pages/orders/orders,pages/stats/stats,pages/mine/mine'
  )
  ok(
    'tabBar 图标文件都存在',
    appJson.tabBar.list.every(function (i) {
      return fs.existsSync(path.join(MP, i.iconPath)) && fs.existsSync(path.join(MP, i.selectedIconPath))
    })
  )
  eq('tabBar 选中色为新主色 #116550', appJson.tabBar.selectedColor, '#116550')
  ok('pages 列表包含全部 14 个页面', appJson.pages.length === 14)
  ok('订餐确认页不再是 tabBar 页面', appJson.pages.indexOf('pages/order/order') >= 0 && !appJson.tabBar.list.some(function (i) { return i.pagePath === 'pages/order/order' }))

  const tabPaths = appJson.tabBar.list.map(function (i) { return '/' + i.pagePath })
  const pageDirs = appJson.pages
  let badNav = []
  pageDirs.forEach(function (p) {
    const src = fs.readFileSync(path.join(MP, p + '.js'), 'utf8')
    const navRe = /wx\.(navigateTo|redirectTo)\(\{\s*url:\s*'([^'?]+)/g
    let m
    while ((m = navRe.exec(src))) {
      if (tabPaths.indexOf(m[2]) >= 0) badNav.push(p + ' 用 ' + m[1] + ' 打开 tab 页 ' + m[2])
    }
    const tabRe = /wx\.switchTab\(\{\s*url:\s*'([^'?]+)/g
    while ((m = tabRe.exec(src))) {
      if (tabPaths.indexOf(m[1]) < 0) badNav.push(p + ' 用 switchTab 打开非 tab 页 ' + m[1])
    }
  })
  ok('全部页面跳转方式正确（tab 页用 switchTab，非 tab 页用 navigateTo）', badNav.length === 0, badNav.join('；'))
  ok('22 道预置菜品都有本地插画（最终兜底）', dishUtil.PRESET_DISH_IDS.every(function (id) {
    return fs.existsSync(path.join(MP, 'images', 'dishes', id + '.png'))
  }))
  eq('写实菜品图菜名映射为 22 道', Object.keys(dishUtil.FOOD_IMAGES).length, 22)
  ok('22 张本地写实菜品图都存在', Object.keys(dishUtil.FOOD_IMAGES).every(function (name) {
    return fs.existsSync(path.join(MP, 'images', 'food', dishUtil.FOOD_IMAGES[name] + '.jpg'))
  }))
  ok('7 张分类兜底插画都存在', Object.keys(dishUtil.CATEGORY_ILLUSTRATION).every(function (k) {
    return fs.existsSync(path.join(MP, dishUtil.CATEGORY_ILLUSTRATION[k]))
  }))
  ok('首页山水插画存在', fs.existsSync(path.join(MP, 'images', 'canteen', 'hero-landscape.png')))

  /* ========== 1. 菜品图片优先级与逐级降级 ========== */
  const d01 = dishUtil.decorate({ id: 'd01', name: '米饭', category: '主食', image: '' })
  eq('未上传实拍图的预置菜品优先使用写实菜品图', d01.imageSrc, '/images/food/d01.jpg')
  eq('写实图按菜名匹配（允许首尾空格）', dishUtil.getFoodImage({ name: ' 宫保鸡丁 ' }), '/images/food/d21.jpg')
  eq('未知菜名不匹配写实图', dishUtil.getFoodImage({ name: '新菜' }), '')
  ok('hasImage 仍表示是否上传过实拍图（未配图筛选依赖它）', d01.hasImage === false)
  eq('写实图的下一级兜底为专属插画', d01.fallbackSrc, '/images/dishes/d01.png')
  eq('图片类型标记为示意图', d01.imageKindLabel, '示意图')
  const custom = dishUtil.decorate({ id: 'custom_9', name: '新菜', category: '汤羹', image: '' })
  eq('无写实图的新增菜品按分类取插画兜底', custom.imageSrc, '/images/dishes/cat-soup.png')
  eq('无写实图的新增菜品标记为插画兜底', custom.imageKindLabel, '插画兜底')
  const customUnknown = dishUtil.decorate({ id: 'custom_x', name: '新菜', category: '未知', image: '' })
  eq('未知分类回退到通用素菜插画', customUnknown.imageSrc, '/images/dishes/cat-veg.png')
  const withImg = dishUtil.decorate({ id: 'd09', name: '红烧肉', category: '荤菜', image: 'cloud://x.png' })
  eq('有实拍图时优先使用实拍图', withImg.imageSrc, 'cloud://x.png')
  eq('实拍图标记为实拍图', withImg.imageKindLabel, '实拍图')
  eq('实拍图的下一级兜底为本地写实图', withImg.fallbackSrc, '/images/food/d09.jpg')
  const step1 = dishUtil.degradeImage(withImg)
  eq('实拍图加载失败降级为写实示意图', step1.imageSrc, '/images/food/d09.jpg')
  eq('降级后图片类型更新为示意图', step1.imageKindLabel, '示意图')
  const step2 = dishUtil.degradeImage(step1)
  eq('写实图加载失败降级为插画兜底', step2.imageSrc, '/images/dishes/d09.png')
  eq('降级后图片类型更新为插画兜底', step2.imageKindLabel, '插画兜底')
  ok('已是插画兜底时再次失败不再变化（防止无限循环）', dishUtil.degradeImage(step2) === step2)

  /* ========== 2. 首页（游客）选菜与草稿 ========== */
  const home = openPage('index/index')
  home.onShow()
  await wait(40)
  tap(home, 'onPickDate', { date: tomorrow })
  await wait(40)
  tap(home, 'onPickMeal', { type: 'lunch' })
  eq('首页：切到明日午餐标题为「明日午餐」', home.data.heroTitle, '明日午餐')
  eq('首页：午餐菜谱有 12 道菜', home.data.dishes.length, 12)
  eq('首页：未选菜时已选份数为 0', home.data.selectedCount, 0)
  eq('首页：未登录也可浏览（可预订状态）', home.data.canOrder, true)
  eq('首页：菜单为空时底部按钮禁用', home.data.checkoutDisabled, true)
  eq('首页：预置菜品默认渲染本地写实图', home.data.dishes[0].imageSrc, '/images/food/d01.jpg')
  // 写实图加载失败 → 回退专属插画；再次失败不再变化（防循环）
  tap(home, 'onImageError', { id: 'd01' })
  eq('首页：写实图加载失败回退到专属插画', home.data.dishes[0].imageSrc, '/images/dishes/d01.png')
  tap(home, 'onImageError', { id: 'd01' })
  eq('首页：插画兜底再次报错保持不变', home.data.dishes[0].imageSrc, '/images/dishes/d01.png')

  tap(home, 'onStep', { id: 'd01', delta: 1 })
  eq('首页：点加号后米饭数量 1', home.data.dishes.find(function (d) { return d.id === 'd01' }).qty, 1)
  eq('首页：已选份数 1', home.data.selectedCount, 1)
  eq('首页：营养小计热量等于菜品热量', home.data.summary.kcal, 174)
  eq('首页：选菜后底部按钮可用', home.data.checkoutDisabled, false)
  const guestDraft = wx.getStorageSync(draftKey(lunchMenuId))
  eq('首页：选菜后按 menuId 写入游客草稿', guestDraft && guestDraft.owner, 'guest')
  eq('首页：草稿记录菜品数量', guestDraft && guestDraft.items[0].qty, 1)

  tap(home, 'onStep', { id: 'd09', delta: 1 })
  tap(home, 'onStep', { id: 'd09', delta: 1 })
  tap(home, 'onStep', { id: 'd21', delta: 1 })
  eq('首页：已选 4 份', home.data.selectedCount, 4)
  eq('首页：营养小计热量 174+320×2+245=1059', home.data.summary.kcal, 1059)
  tap(home, 'onStep', { id: 'd09', delta: 1 })
  eq('首页：单道菜最多 3 份', home.data.dishes.find(function (d) { return d.id === 'd09' }).qty, 3)
  tap(home, 'onStep', { id: 'd09', delta: -1 })
  eq('首页：点减号后红烧肉回到 2 份', home.data.dishes.find(function (d) { return d.id === 'd09' }).qty, 2)

  // 展开营养明细
  tap(home, 'onToggleDetail', { id: 'd21' })
  eq('首页：点菜名展开营养明细', home.data.dishes.find(function (d) { return d.id === 'd21' }).expanded, true)
  tap(home, 'onToggleDetail', { id: 'd21' })
  eq('首页：再点一次收起', home.data.dishes.find(function (d) { return d.id === 'd21' }).expanded, false)

  // 不同餐次草稿互不覆盖
  tap(home, 'onPickMeal', { type: 'dinner' })
  eq('首页：切到晚餐后不显示午餐的已选菜', home.data.selectedCount, 0)
  tap(home, 'onStep', { id: 'd11', delta: 1 })
  eq('首页：晚餐选了 1 份香菇滑鸡', home.data.selectedCount, 1)
  tap(home, 'onPickMeal', { type: 'lunch' })
  eq('首页：切回午餐仍保留 4 份', home.data.selectedCount, 4)
  eq('首页：午餐中不混入晚餐菜品（香菇滑鸡为 0）', home.data.dishes.find(function (d) { return d.id === 'd11' }).qty, 0)
  tap(home, 'onPickMeal', { type: 'dinner' })
  eq('首页：切晚餐仍保留 1 份', home.data.selectedCount, 1)
  ok('首页：午餐与晚餐草稿分别存储', !!wx.getStorageSync(draftKey(lunchMenuId)) && !!wx.getStorageSync(draftKey(dinnerMenuId)))
  tap(home, 'onPickMeal', { type: 'lunch' })

  // 切页面（重新实例化首页）草稿不丢
  const homeAgain = openPage('index/index')
  homeAgain.onShow()
  await wait(40)
  tap(homeAgain, 'onPickDate', { date: tomorrow })
  await wait(40)
  tap(homeAgain, 'onPickMeal', { type: 'lunch' })
  eq('首页：切换页面后重新进入，已选份数恢复为 4', homeAgain.data.selectedCount, 4)
  eq('首页：恢复后热量仍为 1059', homeAgain.data.summary.kcal, 1059)

  // 游客点核对订单 → 去登录（草稿保留）
  calls.navigateTo.length = 0
  tap(homeAgain, 'onCheckout')
  eq('首页：游客点核对订单先去登录', last(calls.navigateTo), '/pages/login/login')
  ok('首页：记录待继续核对标记', homeAgain._pendingCheckout === true)

  // 登录返回后自动继续 + 草稿认领
  await services.login('staff', '')
  calls.navigateTo.length = 0
  homeAgain.onShow()
  await wait(60)
  eq('首页：登录返回后已选份数不丢（4 份）', homeAgain.data.selectedCount, 4)
  ok('首页：登录返回自动进入核对订单', (last(calls.navigateTo) || '').indexOf('/pages/order/order?menuId=' + lunchMenuId) === 0, '实际 ' + last(calls.navigateTo))
  const claimed = wx.getStorageSync(draftKey(lunchMenuId))
  eq('首页：游客草稿归属认领为当前账号', claimed && claimed.owner, 'mock_staff_01')

  /* ========== 3. 订单确认页 ========== */
  const confirm = openPage('order/order', { menuId: lunchMenuId })
  await (function () {
    confirm.onShow()
    return wait(50)
  })()
  eq('确认页：已选菜品 3 种', confirm.data.items.length, 3)
  eq('确认页：汇总份数 4 份', confirm.data.selectedCount, 4)
  eq('确认页：热量小计 1059', confirm.data.summary.kcal, 1059)
  eq('确认页：四项营养素横排（蛋白/脂肪/碳水/钠）', confirm.data.compare.map(function (i) { return i.key }).join(','), 'protein,fat,carb,sodium')
  ok('确认页：营养素只给占参考比例，不出现「偏低」', confirm.data.compare.every(function (i) {
    const ratioOk = i.isSodium ? i.note.indexOf('占上限 ') === 0 : i.note.indexOf('占全天 ') === 0
    return i.note.indexOf('偏低') < 0 && (ratioOk || i.high)
  }), JSON.stringify(confirm.data.compare.map(function (i) { return i.note })))
  ok('确认页：保留过敏原冲突提醒（宫保鸡丁含花生）', confirm.data.conflicts.length === 1 && includes('确认页：过敏原文案', confirm.data.conflictText, '宫保鸡丁'))
  eq('确认页：已登录可提交', confirm.data.canSubmit, true)
  eq('确认页：提交按钮文案带份数', confirm.data.submitText, '确认提交订单（4 份）')

  // 重复点击只生成一单
  const beforeOrders = (await services.getMyOrders()).length
  confirm.onSubmit()
  confirm.onSubmit()
  confirm.onSubmit()
  await wait(780)
  const afterOrders = await services.getMyOrders()
  eq('确认页：连续点击 3 次只生成 1 单', afterOrders.length - beforeOrders, 1)
  ok('确认页：提交成功后跳转订单详情', (last(calls.redirectTo) || '').indexOf('/pages/order-detail/order-detail?id=') === 0, '实际 ' + last(calls.redirectTo))
  eq('确认页：下单后清除该餐次草稿', wx.getStorageSync(draftKey(lunchMenuId)), '')
  const newOrderId = decodeURIComponent((last(calls.redirectTo) || '').split('id=')[1] || '')
  const newOrder = afterOrders.find(function (o) { return o.id === newOrderId })
  ok('确认页：新订单状态为待取餐且含 6 位取餐码', !!newOrder && newOrder.status === 'reserved' && /^\d{6}$/.test(newOrder.pickupCode))

  // 已预订后：首页不可再操作
  const homeAfterOrder = openPage('index/index')
  homeAfterOrder.onShow()
  await wait(40)
  tap(homeAfterOrder, 'onPickDate', { date: tomorrow })
  await wait(40)
  tap(homeAfterOrder, 'onPickMeal', { type: 'lunch' })
  eq('首页：已预订餐次标记为已预订', homeAfterOrder.data.reserved, true)
  eq('首页：已预订餐次不可再选菜', homeAfterOrder.data.canOrder, false)
  eq('首页：已预订时底部按钮为「查看取餐码」', homeAfterOrder.data.checkoutText, '查看取餐码')
  tap(homeAfterOrder, 'onStep', { id: 'd01', delta: 1 })
  eq('首页：已预订时点加号无效', homeAfterOrder.data.selectedCount, 0)

  // 已预订后再次打开确认页：显示已预订 + 不能提交
  const confirmBooked = openPage('order/order', { menuId: lunchMenuId })
  confirmBooked.onShow()
  await wait(50)
  eq('确认页：已预订时展示已预订状态', confirmBooked.data.statusText, '已预订')
  eq('确认页：已预订时提交按钮禁用', confirmBooked.data.canSubmit, false)
  eq('确认页：已预订时按钮文案', confirmBooked.data.submitText, '该餐次已预订')
  const before2 = (await services.getMyOrders()).length
  confirmBooked.onSubmit()
  await wait(60)
  eq('确认页：已预订时点击提交不会新建订单', (await services.getMyOrders()).length, before2)

  /* ========== 4. 订单详情：取餐凭证 ========== */
  const detail = openPage('order-detail/order-detail', { id: newOrderId })
  detail.onShow()
  await wait(50)
  eq('详情：待取餐订单展示取餐凭证', detail.data.isReserved, true)
  ok('详情：取餐码按 3+3 分组展示', /^\d{3} \d{3}$/.test(detail.data.displayCode), detail.data.displayCode)
  eq('详情：二维码矩阵 21×21=441 格', detail.data.qrCells.length, 441)
  ok('详情：二维码矩阵含有效暗模块', detail.data.qrCells.some(function (c) { return c.v === 1 }))
  eq('详情：待取餐保留原始取餐码', detail.data.order.pickupCode, newOrder.pickupCode)

  // 取消订单 → 取餐码与二维码都要隐藏
  calls.modals.length = 0
  modalConfirm = true
  detail.onCancel()
  await wait(60)
  eq('详情：取消订单回到已取消状态', detail.data.isCancelled, true)
  eq('详情：已取消订单不再展示取餐码', detail.data.order.pickupCode, '')
  eq('详情：已取消订单不再展示二维码', detail.data.qrCells.length, 0)
  eq('详情：已取消订单 displayCode 为空', detail.data.displayCode, '')

  // 再订晚餐并核销，验证「已核销」也隐藏取餐码
  const dinnerOrder = await services.createOrder({ menuId: dinnerMenuId, items: [{ dishId: 'd02', qty: 1 }] })
  await services.logout()
  await services.login('admin', '')
  await services.verifyOrder(dinnerOrder.pickupCode)
  await services.logout()
  await services.login('staff', '')
  const doneDetail = openPage('order-detail/order-detail', { id: dinnerOrder.id })
  doneDetail.onShow()
  await wait(50)
  eq('详情：已核销订单展示已核销状态', doneDetail.data.isCompleted, true)
  eq('详情：已核销订单不展示取餐码', doneDetail.data.order.pickupCode, '')
  eq('详情：已核销订单不展示二维码', doneDetail.data.qrCells.length, 0)
  ok('详情：已核销订单显示核销时间', !!doneDetail.data.verifiedText)

  /* ========== 5. 订单列表（tab 页） ========== */
  const orders = openPage('orders/orders')
  orders.onShow()
  await wait(50)
  ok('订单页：待取餐订单单独成组', orders.data.pendingOrders.length >= 1)
  ok('订单页：历史订单单独成组', orders.data.historyOrders.length >= 1)
  ok('订单页：待取餐均带分组后的取餐码', orders.data.pendingOrders.every(function (o) {
    return o.isPending && /^\d{3} \d{3}$/.test(o.pickupCodeText)
  }))
  ok('订单页：已注销订单状态文案为「已取消」', orders.data.historyOrders.some(function (o) { return o.statusText === '已取消' }))
  ok('订单页：已核销订单状态文案为「已核销」', orders.data.historyOrders.some(function (o) { return o.statusText === '已核销' }))
  ok('订单页：非待取餐订单不携带明文取餐码字段', orders.data.historyOrders.every(function (o) { return o.pickupCodeText === '' }))
  calls.switchTab.length = 0
  tap(orders, 'onGoCanteen')
  eq('订单页：去食堂使用 switchTab', last(calls.switchTab), '/pages/index/index')
  calls.navigateTo.length = 0
  tap(orders, 'onDetail', { id: newOrderId })
  eq('订单页：查看详情使用 navigateTo', last(calls.navigateTo), '/pages/order-detail/order-detail?id=' + newOrderId)

  /* ========== 6. 营养统计 ========== */
  const statsEmpty = openPage('stats/stats')
  statsEmpty.onShow()
  await wait(50)
  ok('营养页：已登录状态', statsEmpty.data.loggedIn === true)
  // 此时的演示数据：今日只有一笔「待取餐」，尚无已核销订单
  eq('营养页：今日无已核销记录时 hasToday 为 false', statsEmpty.data.hasToday, false)
  eq('营养页：无记录时不输出营养素对比（避免误判偏低）', statsEmpty.data.compare.length, 0)
  eq('营养页：无记录时今日摄入为 0', statsEmpty.data.today.kcal, 0)
  eq('营养页：无记录时仍提示待核销订单数', statsEmpty.data.pending.orderCount, 1)
  ok('营养页：7 天趋势保留 7 根柱子', statsEmpty.data.days.length === 7)

  // 核销今日午餐订单后再看统计
  const myOrdersNow = await services.getMyOrders()
  const todayPending = myOrdersNow.find(function (o) { return o.status === 'reserved' && o.date === today })
  ok('统计前置：今日存在一笔待取餐订单', !!todayPending)
  await services.logout()
  await services.login('admin', '')
  await services.verifyOrder(todayPending.pickupCode)
  await services.logout()
  await services.login('staff', '')

  const stats = openPage('stats/stats')
  stats.onShow()
  await wait(50)
  eq('营养页：核销后今日有已核销记录', stats.data.hasToday, true)
  eq('营养页：已核销订单数 1', stats.data.today.orderCount, 1)
  eq('营养页：展示四项营养素', stats.data.compare.map(function (i) { return i.key }).join(','), 'protein,fat,carb,sodium')
  ok('营养页：单餐不输出「偏低」评价', stats.data.compare.every(function (i) {
    return i.note.indexOf('偏低') < 0
  }), JSON.stringify(stats.data.compare.map(function (i) { return i.note })))
  ok('营养页：未超参考的营养素显示对应比例（钠明确为上限型指标）', stats.data.compare.filter(function (i) { return !i.high }).every(function (i) {
    return i.note === (i.isSodium ? '占每日上限 ' : '占全天 ') + i.percent + '%'
  }), JSON.stringify(stats.data.compare.map(function (i) { return i.note })))
  const expectedPercent = Math.round((stats.data.today.kcal / stats.data.targets.kcal) * 100)
  eq('营养页：能量占每日参考百分比计算正确', stats.data.energyPercent, expectedPercent)
  const ratioSum = stats.data.ratio.protein + stats.data.ratio.fat + stats.data.ratio.carb
  eq('营养页：供能比三项合计 100%', ratioSum, 100)
  ok('营养页：给出参考值来源说明', includes('营养页：参考值来源', stats.data.profileText, 'Mifflin-St Jeor'))
  eq('营养页：7 天趋势今日标记正确', stats.data.days[6].isToday, true)

  /* ========== 7. 换账号看不到旧草稿 / 退出清理 ========== */
  // 以职工身份在明日早餐保存草稿，然后不清理直接切到管理员
  const homeStaff = openPage('index/index')
  homeStaff.onShow()
  await wait(40)
  tap(homeStaff, 'onPickDate', { date: tomorrow })
  await wait(40)
  tap(homeStaff, 'onPickMeal', { type: 'breakfast' })
  tap(homeStaff, 'onStep', { id: 'd05', delta: 1 })
  eq('草稿隔离：职工在早餐选了 1 份', homeStaff.data.selectedCount, 1)
  const staffDraft = wx.getStorageSync(draftKey(breakfastMenuId))
  eq('草稿隔离：早餐草稿归属职工账号', staffDraft && staffDraft.owner, 'mock_staff_01')

  await services.logout()
  await services.login('admin', '')
  const homeAdmin = openPage('index/index')
  homeAdmin.onShow()
  await wait(40)
  tap(homeAdmin, 'onPickDate', { date: tomorrow })
  await wait(40)
  tap(homeAdmin, 'onPickMeal', { type: 'breakfast' })
  eq('草稿隔离：管理员看不到职工的草稿', homeAdmin.data.selectedCount, 0)
  ok('草稿隔离：职工的草稿未被删除，切回仍可用', !!wx.getStorageSync(draftKey(breakfastMenuId)))

  // 管理员「我的」页
  const mineAdmin = openPage('mine/mine')
  mineAdmin.onShow()
  await wait(30)
  eq('我的页：管理员身份判定保留', mineAdmin.data.isAdmin, true)
  eq('我的页：管理员角色文案', mineAdmin.data.roleLabel, '食堂管理员')
  calls.switchTab.length = 0
  tap(mineAdmin, 'onOrders')
  eq('我的页：我的订单跳转使用 switchTab', last(calls.switchTab), '/pages/orders/orders')

  // 切回职工，走「我的 → 退出登录」，确认草稿被清理
  await services.logout()
  await services.login('staff', '')
  const mineStaff = openPage('mine/mine')
  mineStaff.onShow()
  await wait(30)
  eq('我的页：职工身份判定正确', mineStaff.data.isAdmin, false)
  mineStaff.onLogout()
  await wait(40)
  eq('我的页：退出登录后 loggedIn 为 false', mineStaff.data.loggedIn, false)
  const leftover = Array.from(storage.keys()).filter(function (k) { return k.indexOf(demoSpace + 'canteen_draft_v1:') === 0 })
  eq('我的页：退出登录清理当前账号草稿', leftover.length, 0)

  /* ========== 8. 已截止 / 已订满不可操作（仅改内存里的 Mock 数据，不碰云端） ========== */
  await services.login('staff', '')
  const closedMenuId = 'menu_' + today + '_dinner'
  const storedMenus = wx.getStorageSync(demoSpace + 'mvp_menus') || []
  const todayDinner = storedMenus.find(function (m) { return m.id === closedMenuId })
  const breakfastMenu = storedMenus.find(function (m) { return m.id === breakfastMenuId })
  todayDinner.deadline = '00:01' // 今天 00:01 已过 → 已截止
  breakfastMenu.maxCount = 0 // 份数上限 0 → 已订满
  wx.setStorageSync(demoSpace + 'mvp_menus', storedMenus)

  const homeState = openPage('index/index')
  homeState.onShow()
  await wait(40)
  tap(homeState, 'onPickMeal', { type: 'dinner' })
  eq('已截止：closed 为 true', homeState.data.closed, true)
  eq('已截止：canOrder 为 false', homeState.data.canOrder, false)
  tap(homeState, 'onStep', { id: 'd02', delta: 1 })
  eq('已截止：点加号无效', homeState.data.selectedCount, 0)
  eq('已截止：底部按钮文案', homeState.data.checkoutText, '已截止')
  eq('已截止：底部按钮禁用', homeState.data.checkoutDisabled, true)

  const confirmClosed = openPage('order/order', { menuId: closedMenuId })
  confirmClosed.onShow()
  await wait(50)
  eq('已截止：确认页提交按钮禁用', confirmClosed.data.canSubmit, false)
  eq('已截止：确认页按钮文案', confirmClosed.data.submitText, '已过订餐截止时间')

  tap(homeState, 'onPickDate', { date: tomorrow })
  await wait(40)
  tap(homeState, 'onPickMeal', { type: 'breakfast' })
  eq('已订满：soldOut 为 true', homeState.data.soldOut, true)
  eq('已订满：canOrder 为 false', homeState.data.canOrder, false)
  tap(homeState, 'onStep', { id: 'd05', delta: 1 })
  eq('已订满：点加号无效', homeState.data.selectedCount, 0)
  eq('已订满：底部按钮文案', homeState.data.checkoutText, '已订满')

  /* ========== 8.5 登录页批量认领游客草稿（draft.adoptGuest） ========== */
  draft.save('menu_test_lunch', null, [{ dishId: 'd01', qty: 2 }])
  eq('认领前：草稿属于游客', wx.getStorageSync(demoSpace + 'canteen_draft_v1:menu_test_lunch').owner, 'guest')
  draft.adoptGuest({ openid: 'mock_admin_01' })
  eq('认领后：游客草稿批量归属当前登录账号', wx.getStorageSync(demoSpace + 'canteen_draft_v1:menu_test_lunch').owner, 'mock_admin_01')
  draft.clearOwner({ openid: 'mock_admin_01' })
  eq('清理后：该账号草稿被移除', wx.getStorageSync(demoSpace + 'canteen_draft_v1:menu_test_lunch'), '')

  /* ========== 9. 营养状态文案不含「偏低」 ========== */
  const lowIntake = { kcal: 300, protein: 10, fat: 8, carb: 40, sodium: 300 }
  const fakeTargets = nutrition.calcTargets({ gender: 'male', age: 30, height: 172, weight: 68, activity: 'light' })
  const compareRaw = nutrition.compareIntake(lowIntake, fakeTargets)
  ok('基础模型：compareIntake 的原始状态仍为 low（未改业务模型）', compareRaw.some(function (i) { return i.status === 'low' }))
  // 页面层不再直接把 status==='low' 渲染为「偏低」：检查 stats.wxml 中不含「偏低」
  const statsWxml = fs.readFileSync(path.join(MP, 'pages/stats/stats.wxml'), 'utf8')
  ok('营养页模板不再直接渲染「偏低」标签', statsWxml.indexOf('偏低') < 0)

  /* ========== 10. 第二轮优化回归：可靠性修复（Q1-Q7）与新增交互 ========== */

  // 恢复第 8 节为测试改动的内存菜谱（仅在本地 Mock 存储中操作）
  const menusReset = wx.getStorageSync(demoSpace + 'mvp_menus') || []
  const resetDinner = menusReset.find(function (m) { return m.id === closedMenuId })
  const resetBreakfast = menusReset.find(function (m) { return m.id === breakfastMenuId })
  if (resetDinner) resetDinner.deadline = '17:30'
  if (resetBreakfast) resetBreakfast.maxCount = 80
  wx.setStorageSync(demoSpace + 'mvp_menus', menusReset)

  await services.logout()
  await services.login('staff', '')

  /* 10.1 触控热区与视觉规则（静态） */
  const indexWxss = fs.readFileSync(path.join(MP, 'pages/index/index.wxss'), 'utf8')
  const ordersWxss = fs.readFileSync(path.join(MP, 'pages/orders/orders.wxss'), 'utf8')
  const orderDetailWxss = fs.readFileSync(path.join(MP, 'pages/order-detail/order-detail.wxss'), 'utf8')
  const indexWxml = fs.readFileSync(path.join(MP, 'pages/index/index.wxml'), 'utf8')
  ok('首页：步进按钮使用 88rpx 透明热区', indexWxss.indexOf('.qty-hit') >= 0 && /\.qty-hit\s*\{[^}]*width:\s*88rpx[^}]*height:\s*88rpx/.test(indexWxss))
  ok('首页：切换日期整行热区高度 88rpx', /\.hero-date-row\s*\{[^}]*min-height:\s*88rpx/.test(indexWxss))
  ok('首页：已预订提示条不再重复放「查看取餐码」入口', indexWxml.indexOf('onViewOrder') < 0)
  ok('首页：未发布菜谱空态包含下一可订餐次与切换日期入口', indexWxml.indexOf('onGoNextOption') >= 0 && indexWxml.indexOf('切换日期') >= 0)
  ok('订单页：取消按钮热区不低于 88rpx', /\.ticket-cancel\s*\{[^}]*min-height:\s*88rpx/.test(ordersWxss))
  ok('凭证页：二维码保留完整白色静区且无圆角裁剪', /\.qr\s*\{[^}]*padding:\s*80rpx[^}]*border-radius:\s*0/.test(orderDetailWxss))

  /* 10.2 取消订单重复点击锁 */
  const cancelLockOrder = await services.createOrder({ menuId: lunchMenuId, items: [{ dishId: 'd01', qty: 1 }] })
  const lockDetail = openPage('order-detail/order-detail', { id: cancelLockOrder.id })
  lockDetail.onShow()
  await wait(50)
  const realCancel = services.cancelOrder
  let cancelCalls = 0
  services.cancelOrder = function (id) {
    cancelCalls++
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        realCancel(id).then(resolve).catch(reject)
      }, 45)
    })
  }
  lockDetail.onCancel()
  lockDetail.onCancel()
  lockDetail.onCancel()
  eq('详情页：连续点击取消只发出一次请求', cancelCalls, 1)
  eq('详情页：取消进行中显示取消中状态', lockDetail.data.cancelling, true)
  await wait(150)
  eq('详情页：取消成功后状态刷新为已取消', lockDetail.data.isCancelled, true)
  eq('详情页：取消完成后释放锁', lockDetail.data.cancelling, false)
  eq('详情页：取消成功后隐藏取餐码', lockDetail.data.order.pickupCode, '')

  const cancelLockOrder2 = await services.createOrder({ menuId: lunchMenuId, items: [{ dishId: 'd10', qty: 1 }] })
  const ordersLock = openPage('orders/orders')
  ordersLock.onShow()
  await wait(60)
  let listCancelCalls = 0
  services.cancelOrder = function (id) {
    listCancelCalls++
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        realCancel(id).then(resolve).catch(reject)
      }, 45)
    })
  }
  ordersLock.onCancel({ currentTarget: { dataset: { id: cancelLockOrder2.id } } })
  ordersLock.onCancel({ currentTarget: { dataset: { id: cancelLockOrder2.id } } })
  eq('订单页：连续点击取消只发出一次请求', listCancelCalls, 1)
  eq('订单页：取消中记录当前订单 id', ordersLock.data.cancellingId, cancelLockOrder2.id)
  await wait(170)
  eq('订单页：取消完成后释放锁', ordersLock.data.cancellingId, '')
  ok('订单页：取消成功后将订单移出待取餐', !ordersLock.data.pendingOrders.some(function (o) { return o.id === cancelLockOrder2.id }))

  const cancelFailOrder = await services.createOrder({ menuId: breakfastMenuId, items: [{ dishId: 'd05', qty: 1 }] })
  let failCalls = 0
  services.cancelOrder = function () {
    failCalls++
    return Promise.reject(new Error('模拟取消失败'))
  }
  calls.toasts.length = 0
  ordersLock.onCancel({ currentTarget: { dataset: { id: cancelFailOrder.id } } })
  await wait(40)
  eq('订单页：取消失败只请求一次', failCalls, 1)
  ok('订单页：取消失败给出提示', calls.toasts.indexOf('模拟取消失败') >= 0, JSON.stringify(calls.toasts))
  eq('订单页：取消失败后释放锁', ordersLock.data.cancellingId, '')
  services.cancelOrder = realCancel
  await realCancel(cancelFailOrder.id)

  /* 10.3 退出登录确认、取消与失败处理 */
  const mineTest = openPage('mine/mine')
  mineTest.onShow()
  await wait(40)
  draft.save(lunchMenuId, { openid: 'mock_staff_01' }, [{ dishId: 'd01', qty: 1 }])
  const realLogout = services.logout
  services.logout = function () { return Promise.reject(new Error('模拟退出失败')) }
  calls.modals.length = 0
  calls.toasts.length = 0
  mineTest.onLogout()
  await wait(30)
  const logoutModal = calls.modals[calls.modals.length - 1]
  ok('退出登录：弹出二次确认', !!logoutModal && logoutModal.title === '退出登录')
  eq('退出登录：确认文案', logoutModal && logoutModal.content, '确定退出当前账号吗？')
  ok('退出登录：失败时提示错误', calls.toasts.indexOf('模拟退出失败') >= 0, JSON.stringify(calls.toasts))
  eq('退出登录：失败后仍保持登录状态', mineTest.data.loggedIn, true)
  eq('退出登录：失败后释放按钮状态', mineTest.data.loggingOut, false)
  eq('退出登录：失败后不清理草稿', !!wx.getStorageSync(draftKey(lunchMenuId)), true)

  modalConfirm = false
  calls.modals.length = 0
  mineTest.onLogout()
  await wait(20)
  eq('退出登录：点取消保持登录', mineTest.data.loggedIn, true)
  ok('退出登录：取消时也弹出确认框', calls.modals.length === 1)
  modalConfirm = true

  services.logout = realLogout
  calls.toasts.length = 0
  mineTest.onLogout()
  await wait(60)
  eq('退出登录：确认后退出成功', mineTest.data.loggedIn, false)
  ok('退出登录：成功后提示', calls.toasts.indexOf('已退出登录') >= 0, JSON.stringify(calls.toasts))
  eq('退出登录：成功清理当前账号草稿', wx.getStorageSync(draftKey(lunchMenuId)), '')
  await services.login('staff', '')

  /* 10.4 个人档案：错误态、空数据、参考量占位与校验 */
  const profilePage = openPage('profile/profile')
  profilePage.onShow()
  await wait(50)
  eq('档案页：正常加载无错误', profilePage.data.error, '')
  eq('档案页：完整档案可计算参考量', profilePage.data.targetsReady, true)
  const validTargets = profilePage.data.targets.kcal
  const realGetProfile = services.getProfile
  services.getProfile = function () { return Promise.reject(new Error('模拟网络失败')) }
  const profileFail = openPage('profile/profile')
  profileFail.onShow()
  await wait(40)
  eq('档案页：网络失败进入错误态', profileFail.data.errorType, 'network')
  includes('档案页：展示失败原因', profileFail.data.error, '模拟网络失败')
  eq('档案页：失败时不展示默认档案', profileFail.data.form.age, '')
  eq('档案页：失败时不展示参考量', profileFail.data.targetsReady, false)
  services.getProfile = realGetProfile
  profileFail.onReload()
  await wait(50)
  eq('档案页：重新加载后恢复', profileFail.data.error, '')
  eq('档案页：重新加载后表单有值', profileFail.data.form.age, '30')
  ok('档案页：重新加载后参考量恢复', profileFail.data.targetsReady === true && profileFail.data.targets.kcal === validTargets)

  await services.logout()
  const profileNoLogin = openPage('profile/profile')
  profileNoLogin.onShow()
  await wait(40)
  eq('档案页：未登录区分提示', profileNoLogin.data.errorType, 'login')
  ok('档案页：未登录给出说明', String(profileNoLogin.data.error).indexOf('登录') >= 0)
  await services.login('staff', '')

  services.getProfile = function () {
    return Promise.resolve({ name: '', dept: '', gender: 'male', age: 0, height: 0, weight: 0, activity: 'light', allergens: [] })
  }
  const profileEmpty = openPage('profile/profile')
  profileEmpty.onShow()
  await wait(40)
  eq('档案页：正常空数据不视为错误', profileEmpty.data.error, '')
  eq('档案页：空数据字段显示为空', profileEmpty.data.form.age, '')
  eq('档案页：空数据时不套用默认值计算', profileEmpty.data.targetsReady, false)
  eq('档案页：空数据时能量显示占位符', profileEmpty.data.targets.kcal, '—')
  services.getProfile = realGetProfile

  profilePage.onInput({ currentTarget: { dataset: { field: 'age' } }, detail: { value: '' } })
  eq('档案页：清空年龄后输入保持为空', profilePage.data.form.age, '')
  eq('档案页：清空年龄后参考量变为占位符', profilePage.data.targets.kcal, '—')
  eq('档案页：占位时基础代谢为占位符', profilePage.data.targets.bmr, '—')
  eq('档案页：清空字段时钠上限仍保留', profilePage.data.targets.sodium, 2000)
  profilePage.onInput({ currentTarget: { dataset: { field: 'height' } }, detail: { value: '999' } })
  eq('档案页：非法身高不计算参考量', profilePage.data.targetsReady, false)
  eq('档案页：非法身高时能量为占位符', profilePage.data.targets.kcal, '—')
  profilePage.onInput({ currentTarget: { dataset: { field: 'height' } }, detail: { value: '172' } })
  eq('档案页：仅补全身高、年龄仍为空时不计算', profilePage.data.targetsReady, false)
  profilePage.onInput({ currentTarget: { dataset: { field: 'age' } }, detail: { value: '30' } })
  eq('档案页：字段补全后恢复计算', profilePage.data.targetsReady, true)
  profilePage.onInput({ currentTarget: { dataset: { field: 'age' } }, detail: { value: '' } })

  let saveCalls = 0
  const realSaveProfile = services.saveProfile
  services.saveProfile = function (p) {
    saveCalls++
    return realSaveProfile(p)
  }
  calls.toasts.length = 0
  profilePage.onSave()
  await wait(20)
  eq('档案页：必填校验失败不提交', saveCalls, 0)
  ok('档案页：给出字段级错误提示', !!profilePage.data.fieldErrors.age)
  profilePage.onInput({ currentTarget: { dataset: { field: 'age' } }, detail: { value: '30' } })
  profilePage.onSave()
  await wait(50)
  ok('档案页：保存成功后提示已保存', calls.toasts.indexOf('已保存') >= 0, JSON.stringify(calls.toasts))
  eq('档案页：保存成功后展示成功提示标记', profilePage.data.saved, true)
  services.saveProfile = realSaveProfile

  /* 10.5 核对订单「修改菜品」保留日期、餐次与选择数量 */
  draft.save(lunchMenuId, { openid: 'mock_staff_01' }, [{ dishId: 'd01', qty: 2 }])
  const editConfirm = openPage('order/order', { menuId: lunchMenuId })
  editConfirm.onShow()
  await wait(50)
  editConfirm.onEditItems()
  const focus = wx.getStorageSync(demoSpace + 'canteen_home_focus')
  eq('确认页：修改菜品记录目标日期', focus && focus.date, tomorrow)
  eq('确认页：修改菜品记录目标餐次', focus && focus.mealType, 'lunch')
  const homeFocus = openPage('index/index')
  homeFocus.onShow()
  await wait(60)
  eq('首页：从确认页返回后保持日期', homeFocus.data.currentDate, tomorrow)
  eq('首页：从确认页返回后保持餐次', homeFocus.data.currentMeal, 'lunch')
  eq('首页：从确认页返回后保留已选数量', homeFocus.data.selectedCount, 2)
  eq('首页：恢复后清理目标标记', wx.getStorageSync(demoSpace + 'canteen_home_focus'), '')
  draft.remove(lunchMenuId)

  /* 10.6 首页：未发布菜谱提供下一可订餐次入口 */
  const menusTmp = wx.getStorageSync(demoSpace + 'mvp_menus') || []
  wx.setStorageSync(demoSpace + 'mvp_menus', menusTmp.filter(function (m) { return m.id !== breakfastMenuId }))
  const homeUnpub = openPage('index/index')
  homeUnpub.onShow()
  await wait(40)
  tap(homeUnpub, 'onPickDate', { date: tomorrow })
  await wait(50)
  tap(homeUnpub, 'onPickMeal', { type: 'breakfast' })
  await wait(60)
  eq('首页：未发布餐次 menu 为空', homeUnpub.data.menu, null)
  ok('首页：提供下一可订餐次快捷入口', !!homeUnpub.data.nextOption && homeUnpub.data.nextOption.sameDate === true)
  includes('首页：快捷入口文案', homeUnpub.data.nextOption && homeUnpub.data.nextOption.text, '菜谱')
  const nextMealType = homeUnpub.data.nextOption.mealType
  tap(homeUnpub, 'onGoNextOption')
  await wait(40)
  eq('首页：点击快捷入口切到可订餐次', homeUnpub.data.currentMeal, nextMealType)
  ok('首页：快捷入口切到的餐次有菜单', !!homeUnpub.data.menu)
  wx.setStorageSync(demoSpace + 'mvp_menus', menusTmp)

  /* 10.7 我的订单：状态筛选、本地分批与下拉刷新 */
  const filterOrderReserved = await services.createOrder({ menuId: breakfastMenuId, items: [{ dishId: 'd05', qty: 1 }] })
  const ordersFilter = openPage('orders/orders')
  ordersFilter.onShow()
  await wait(60)
  eq('订单页：默认筛选为全部', ordersFilter.data.filter, 'all')
  ok('订单页：默认同时展示待取餐与历史', ordersFilter.data.pendingOrders.length >= 1 && ordersFilter.data.historyOrders.length >= 1)
  const counts = ordersFilter.data.counts
  ok('订单页：各状态数量与全部订单一致', counts.all === counts.reserved + counts.completed + counts.cancelled && counts.all >= 3)
  ok('订单页：待评价只出现在已核销订单上', ordersFilter.data.allOrders.filter(function (o) { return o.canReview }).every(function (o) { return o.status === 'completed' }))
  tap(ordersFilter, 'onPickFilter', { key: 'reserved' })
  eq('订单页：筛选待取餐后隐藏历史订单', ordersFilter.data.historyOrders.length, 0)
  ok('订单页：筛选待取餐仅含待取餐', ordersFilter.data.pendingOrders.length === counts.reserved && ordersFilter.data.pendingOrders.every(function (o) { return o.status === 'reserved' }))
  tap(ordersFilter, 'onPickFilter', { key: 'completed' })
  eq('订单页：筛选已核销后无待取餐卡片', ordersFilter.data.pendingOrders.length, 0)
  ok('订单页：筛选已核销仅含已核销订单', ordersFilter.data.historyOrders.length === Math.min(10, counts.completed) && ordersFilter.data.historyOrders.every(function (o) { return o.status === 'completed' }))
  tap(ordersFilter, 'onPickFilter', { key: 'cancelled' })
  ok('订单页：筛选已取消仅含已取消订单', ordersFilter.data.historyOrders.length === Math.min(10, counts.cancelled) && ordersFilter.data.historyOrders.every(function (o) { return o.status === 'cancelled' }))
  tap(ordersFilter, 'onPickFilter', { key: 'all' })
  eq('订单页：切回全部后恢复待取餐优先展示', ordersFilter.data.pendingOrders.length, counts.reserved)
  const allOrdersRaw = await services.getMyOrders()
  ok('订单页：接口一次返回全部订单（仅本地分批展示）', allOrdersRaw.length === counts.all)
  const historyCount = counts.completed + counts.cancelled
  eq('订单页：首屏历史订单每批最多 10 单', ordersFilter.data.historyOrders.length, Math.min(10, historyCount))
  if (historyCount > 10) {
    eq('订单页：存在更多历史订单时显示查看更多', ordersFilter.data.hasMoreHistory, true)
    eq('订单页：剩余数量计算正确', ordersFilter.data.historyRemaining, historyCount - 10)
    tap(ordersFilter, 'onLoadMore')
    eq('订单页：点击查看更多后追加一批', ordersFilter.data.historyOrders.length, Math.min(20, historyCount))
  } else {
    ok('订单页：历史订单不足 10 单时无查看更多', ordersFilter.data.hasMoreHistory === false)
  }
  const ordersWxml = fs.readFileSync(path.join(MP, 'pages/orders/orders.wxml'), 'utf8')
  includes('订单页：模板标注本地分批展示', ordersWxml, '本地分批展示')
  includes('订单页：筛选无结果有独立空态', ordersWxml, '当前筛选下没有订单')
  includes('订单页：模板包含首次加载骨架屏', ordersWxml, 'sk-ticket')
  ordersFilter.onPullDownRefresh()
  await wait(60)
  eq('订单页：下拉刷新后加载结束', ordersFilter.data.loading, false)

  /* 10.8 发布菜谱：草稿保护、基线比较与无可选菜品空态 */
  await services.logout()
  await services.login('admin', '')
  const pub = openPage('admin-publish/admin-publish')
  pub.onShow()
  await wait(60)
  eq('发布页：默认加载明日午餐', pub.data.mealType, 'lunch')
  const pubBaselineDeadline = pub.data.deadline
  const pubBaselineMax = String(pub.data.maxCount)
  const pubBaselineCount = pub.data.selectedCount
  ok('发布页：每个菜品都展示图片来源标签', pub.data.dishes.every(function (d) { return !!d.imageKindLabel }))
  const toggleDishId = pub.data.dishes[0].id
  const wasSelected = pub.data.dishes[0].selected
  tap(pub, 'onToggleDish', { id: toggleDishId })
  eq('发布页：切换菜品后标记未保存修改', pub.data.hasDirty, true)
  pub.onDeadlineChange({ detail: { value: '10:15' } })
  pub.onMaxCountInput({ detail: { value: '55' } })
  eq('发布页：修改截止时间与份数上限', pub.data.deadline + '|' + String(pub.data.maxCount), '10:15|55')
  pub.onShow()
  eq('发布页：从其他页面返回保留未保存修改', pub.data.deadline, '10:15')
  tap(pub, 'onPickMeal', { type: 'dinner' })
  await wait(60)
  eq('发布页：切换餐次后加载晚餐', pub.data.mealType, 'dinner')
  eq('发布页：晚餐不会继承午餐草稿', pub.data.draftRestored, false)
  const serverMenus = await services.getMenus(tomorrow)
  const serverLunch = serverMenus.find(function (m) { return m.mealType === 'lunch' })
  eq('发布页：未发布的修改不会写入服务器', serverLunch.deadline, pubBaselineDeadline)
  tap(pub, 'onPickMeal', { type: 'lunch' })
  await wait(60)
  eq('发布页：切回午餐恢复未保存的截止时间', pub.data.deadline, '10:15')
  eq('发布页：切回午餐恢复未保存的份数上限', String(pub.data.maxCount), '55')
  eq('发布页：切回午餐恢复菜品勾选', pub.data.selectedCount, wasSelected ? pubBaselineCount - 1 : pubBaselineCount + 1)
  eq('发布页：恢复草稿有可见提示', pub.data.draftRestored, true)
  eq('发布页：恢复后仍标记未保存修改', pub.data.hasDirty, true)
  tap(pub, 'onToggleDish', { id: toggleDishId })
  pub.onDeadlineChange({ detail: { value: pubBaselineDeadline } })
  pub.onMaxCountInput({ detail: { value: pubBaselineMax } })
  eq('发布页：改回服务器基线后清除未保存标记', pub.data.hasDirty, false)
  eq('发布页：改回后不再显示草稿恢复提示', pub.data.draftRestored, false)
  tap(pub, 'onPickMeal', { type: 'dinner' })
  await wait(50)
  tap(pub, 'onPickMeal', { type: 'lunch' })
  await wait(50)
  eq('发布页：无修改时切回不出现草稿恢复提示', pub.data.draftRestored, false)

  const realGetDishes = services.getDishes
  services.getDishes = function () {
    return realGetDishes().then(function (list) {
      return list.map(function (d) { return Object.assign({}, d, { enabled: false }) })
    })
  }
  const pubEmpty = openPage('admin-publish/admin-publish')
  pubEmpty.onShow()
  await wait(60)
  eq('发布页：全部菜品停用时列表为空', pubEmpty.data.dishes.length, 0)
  eq('发布页：空态不视为加载错误', pubEmpty.data.error, '')
  const pubWxml = fs.readFileSync(path.join(MP, 'pages/admin-publish/admin-publish.wxml'), 'utf8')
  includes('发布页：空态标题', pubWxml, '暂无可选菜品')
  includes('发布页：空态说明', pubWxml, '请先在菜品库中添加或启用菜品')
  includes('发布页：空态按钮', pubWxml, '前往菜品库')
  services.getDishes = realGetDishes

  /* 10.9 核销页：格式校验、前导零、查无订单、失败重试与权限重试 */
  const verify = openPage('admin-verify/admin-verify')
  verify.onShow()
  await wait(50)
  eq('核销页：管理员校验通过', verify.data.error, '')
  eq('核销页：加载状态结束', verify.data.loading, false)
  const cleaned = verify.onInput({ detail: { value: '12a34b5' } })
  eq('核销页：输入过滤非数字并截断到 6 位', verify.data.code, '12345')
  eq('核销页：输入处理返回清洗后的字符串', cleaned, '12345')
  verify.onQuery()
  ok('核销页：不足 6 位给出格式提示', verify.data.inputError.indexOf('6 位') >= 0)
  let lookupCalls = 0
  const realLookupOrder = services.lookupOrder
  services.lookupOrder = function (code) {
    lookupCalls++
    return realLookupOrder(code)
  }
  verify.onQuery()
  eq('核销页：格式不合法不发起查询', lookupCalls, 0)
  verify.onInput({ detail: { value: '001234' } })
  eq('核销页：前导零按字符串保留', verify.data.code, '001234')
  verify.onQuery()
  await wait(50)
  eq('核销页：查无订单进入明确的无结果状态', verify.data.queryState, 'notFound')
  includes('核销页：查无订单提示文案', verify.data.queryError, '未找到')

  const storedOrders = wx.getStorageSync(demoSpace + 'mvp_orders') || []
  const zeroOrder = storedOrders.find(function (o) { return o.id === filterOrderReserved.id })
  zeroOrder.pickupCode = '012345'
  wx.setStorageSync(demoSpace + 'mvp_orders', storedOrders)
  verify.onInput({ detail: { value: '012345' } })
  verify.onQuery()
  await wait(50)
  eq('核销页：前导零取餐码可查询到订单', verify.data.queryState, 'found')
  eq('核销页：返回订单保留前导零取餐码', verify.data.order && verify.data.order.pickupCode, '012345')
  eq('核销页：待取餐订单状态文案', verify.data.statusText, '待取餐')
  const realVerifyOrder = services.verifyOrder
  services.verifyOrder = function () { return Promise.reject(new Error('模拟核销失败')) }
  calls.toasts.length = 0
  verify.onVerify()
  await wait(40)
  ok('核销页：核销失败提示错误', calls.toasts.indexOf('模拟核销失败') >= 0, JSON.stringify(calls.toasts))
  eq('核销页：核销失败释放按钮', verify.data.verifying, false)
  eq('核销页：核销失败保留查询结果', verify.data.order && verify.data.order.pickupCode, '012345')
  includes('核销页：核销失败给出失败原因', verify.data.verifyError, '模拟核销失败')
  services.verifyOrder = realVerifyOrder
  verify.onVerify()
  await wait(50)
  eq('核销页：重新核销成功', verify.data.statusText, '已核销')
  ok('核销页：核销成功写入本次记录', verify.data.recent.length > 0 && verify.data.recent[0].code === '012345')
  eq('核销页：核销成功后清空错误', verify.data.verifyError, '')
  verify.onReset()
  eq('核销页：清空后输入与订单重置', verify.data.code + '|' + (verify.data.order === null), '|true')
  verify.onInput({ detail: { value: '012345' } })
  verify.onQuery()
  await wait(50)
  eq('核销页：已核销订单查询显示已核销状态', verify.data.statusText, '已核销')
  eq('核销页：已核销订单 data 状态为 completed', verify.data.order && verify.data.order.status, 'completed')
  services.lookupOrder = realLookupOrder

  verify.onReset()
  await services.logout()
  const verifyAuth = openPage('admin-verify/admin-verify')
  verifyAuth.onShow()
  await wait(40)
  eq('核销页：非管理员进入显示权限错误', verifyAuth.data.errorType, 'auth')
  const realGetCurrentUser = services.getCurrentUser
  services.getCurrentUser = function () { return Promise.reject(new Error('模拟网络异常')) }
  verifyAuth.onRecheck()
  await wait(40)
  eq('核销页：权限校验网络失败区分错误类型', verifyAuth.data.errorType, 'network')
  includes('核销页：网络错误提示', verifyAuth.data.error, '模拟网络异常')
  services.getCurrentUser = realGetCurrentUser
  await services.login('admin', '')
  verifyAuth.onRecheck()
  await wait(40)
  eq('核销页：重新校验后管理员可进入', verifyAuth.data.error, '')
  eq('核销页：重新校验后加载结束', verifyAuth.data.loading, false)

  /* 10.10 管理员工作台：数据展示、缓存与普通职工隔离 */
  const mineAdmin2 = openPage('mine/mine')
  mineAdmin2.onShow()
  await wait(80)
  eq('工作台：管理员身份可见', mineAdmin2.data.isAdmin, true)
  ok('工作台：管理员加载今日概览', !!mineAdmin2.data.dashboard)
  const statsToday = await services.getMenuStats(today)
  eq('工作台：有效预订订单数与统计一致', mineAdmin2.data.dashboard.activeOrders, statsToday.summary.reserved)
  eq('工作台：已核销订单数与统计一致', mineAdmin2.data.dashboard.completedOrders, statsToday.summary.completed)
  eq('工作台：待取餐订单数与统计一致', mineAdmin2.data.dashboard.pendingOrders, statsToday.summary.pending)
  const expectRateText = statsToday.summary.reserved
    ? Math.round((statsToday.summary.completed / statsToday.summary.reserved) * 100) + '%'
    : '—'
  eq('工作台：核销率按有效预订计算', mineAdmin2.data.dashboard.verifyRateText, expectRateText)
  includes('工作台：展示明日菜谱发布状态', mineAdmin2.data.tomorrowText, '明日')
  calls.navigateTo.length = 0
  tap(mineAdmin2, 'onVerify')
  eq('工作台：快捷操作-扫码核销', last(calls.navigateTo), '/pages/admin-verify/admin-verify')
  tap(mineAdmin2, 'onPublish')
  eq('工作台：快捷操作-发布菜谱', last(calls.navigateTo), '/pages/admin-publish/admin-publish')
  tap(mineAdmin2, 'onDishes')
  eq('工作台：快捷操作-菜品管理', last(calls.navigateTo), '/pages/admin-dishes/admin-dishes')
  tap(mineAdmin2, 'onStats')
  eq('工作台：快捷操作-备餐统计', last(calls.navigateTo), '/pages/admin-stats/admin-stats')

  let statsCalls = 0
  const realGetMenuStats = services.getMenuStats
  services.getMenuStats = function (date) {
    statsCalls++
    return realGetMenuStats(date)
  }
  mineAdmin2.onShow()
  await wait(60)
  eq('工作台：60 秒内切换页面复用概览缓存', statsCalls, 0)

  services.getMenuStats = function () { return Promise.reject(new Error('模拟概览失败')) }
  const mineFail = openPage('mine/mine')
  mineFail.onShow()
  await wait(60)
  eq('工作台：加载失败保留个人中心基础信息', mineFail.data.loggedIn, true)
  includes('工作台：加载失败显示错误信息', mineFail.data.dashboardError, '模拟概览失败')
  services.getMenuStats = realGetMenuStats
  mineFail.onRetryDashboard()
  await wait(70)
  eq('工作台：重试后恢复概览数据', mineFail.data.dashboardError, '')
  ok('工作台：重试后拿到真实概览', !!mineFail.data.dashboard && mineFail.data.dashboard.activeOrders === statsToday.summary.reserved)

  await services.logout()
  await services.login('staff', '')
  let staffAdminCalls = 0
  services.getMenuStats = function (date) {
    staffAdminCalls++
    return realGetMenuStats(date)
  }
  const mineStaff2 = openPage('mine/mine')
  mineStaff2.onShow()
  await wait(60)
  eq('工作台：普通职工身份不是管理员', mineStaff2.data.isAdmin, false)
  eq('工作台：普通职工不加载概览数据', mineStaff2.data.dashboard, null)
  eq('工作台：普通职工不请求管理员专属接口', staffAdminCalls, 0)
  services.getMenuStats = realGetMenuStats

  /* 10.11 图片三级降级补充：编辑页预览失效与发布页 */
  await services.logout()
  await services.login('admin', '')
  services.getDishes = function () {
    return realGetDishes().then(function (list) {
      return list.map(function (d) {
        return d.id === 'd09'
          ? Object.assign({}, d, { image: 'cloud://fake-d09.jpg', imageUrl: 'https://invalid.example/broken.jpg' })
          : d
      })
    })
  }
  const edit = openPage('admin-dish-edit/admin-dish-edit', { id: 'd09' })
  edit.onShow()
  await wait(60)
  eq('编辑页：实拍图地址优先作为预览', edit.data.form.imageSrc, 'https://invalid.example/broken.jpg')
  edit.onPreviewError()
  eq('编辑页：预览加载失败回退本地示意图', edit.data.form.imageSrc, '/images/food/d09.jpg')
  eq('编辑页：预览失败不清除已上传图片字段', edit.data.form.image, 'cloud://fake-d09.jpg')
  eq('编辑页：预览失败标记可见', edit.data.previewBroken, true)
  const degradedPreview = edit.data.form.imageSrc
  edit.onPreviewError()
  eq('编辑页：重复报错不循环切换', edit.data.form.imageSrc, degradedPreview)
  edit.setData({ fallbackPreview: '/images/food/d09.jpg' })
  edit.onFallbackError()
  eq('编辑页：兜底图失败回退通用插画', edit.data.fallbackPreview, '/images/dishes/cat-veg.png')
  const fallbackAfter = edit.data.fallbackPreview
  edit.onFallbackError()
  eq('编辑页：通用插画再次失败保持不变', edit.data.fallbackPreview, fallbackAfter)
  services.getDishes = realGetDishes

  const pubDegrade = openPage('admin-publish/admin-publish')
  pubDegrade.onShow()
  await wait(60)
  const firstPubDish = pubDegrade.data.dishes[0]
  if (firstPubDish.imageSrc === firstPubDish.foodSrc) {
    pubDegrade.onImageError({ currentTarget: { dataset: { id: firstPubDish.id } } })
    const after = pubDegrade.data.dishes[0]
    eq('发布页：写实图失败回退专属插画', after.imageSrc, after.illustrationSrc)
    pubDegrade.onImageError({ currentTarget: { dataset: { id: firstPubDish.id } } })
    eq('发布页：插画兜底再次报错保持不变', pubDegrade.data.dishes[0].imageSrc, after.illustrationSrc)
  } else {
    ok('发布页：首个菜品已上传实拍图，跳过写实图降级断言', true)
  }

  /* 10.12 营养统计：无记录空态、统一声明与无效档案不估算 */
  const statsEmptyAdmin = openPage('stats/stats')
  statsEmptyAdmin.onShow()
  await wait(60)
  eq('营养页：管理员今日无已核销记录', statsEmptyAdmin.data.hasToday, false)
  eq('营养页：无记录时不输出营养素对比', statsEmptyAdmin.data.compare.length, 0)
  ok('营养页：无记录时供能比为空', statsEmptyAdmin.data.ratio.protein === 0 && statsEmptyAdmin.data.ratio.fat === 0 && statsEmptyAdmin.data.ratio.carb === 0)
  ok('营养页：无记录日期不绘制柱高', statsEmptyAdmin.data.days.every(function (d) { return d.barHeight === 0 && d.valueText === '—' }))
  const statsV2Wxml = fs.readFileSync(path.join(MP, 'pages/stats/stats.wxml'), 'utf8')
  includes('营养页：页面包含统一统计口径说明', statsV2Wxml, '营养数据依据已核销食堂订单估算，未包含其他饮食，仅供日常膳食参考。')
  ok('营养页：医学免责声明只保留一处', (statsV2Wxml.match(/不构成医疗建议/g) || []).length === 1)
  ok('营养页：模板仍不渲染「偏低」标签', statsV2Wxml.indexOf('偏低') < 0)
  includes('营养页：模板包含骨架屏', statsV2Wxml, 'sk-hero')
  includes('营养页：模板包含统计说明小节', statsV2Wxml, '参考量来源与统计说明')
  includes('营养页：参考量来源使用中性提示', statsEmptyAdmin.data.profileText, '请核对个人信息')

  await services.logout()
  await services.login('staff', '')
  services.getProfile = function () {
    return Promise.resolve({ name: '张晓', dept: '研发部', gender: 'male', age: 0, height: 0, weight: 0, activity: 'light', allergens: [] })
  }
  const statsNoTarget = openPage('stats/stats')
  statsNoTarget.onShow()
  await wait(60)
  eq('营养页：有已核销记录但档案不完整时 hasToday 仍为 true', statsNoTarget.data.hasToday, true)
  eq('营养页：档案不完整时 targetsReady 为 false', statsNoTarget.data.targetsReady, false)
  eq('营养页：档案不完整时能量参考显示占位符', statsNoTarget.data.targets.kcal, '—')
  eq('营养页：档案不完整时不输出营养素对比', statsNoTarget.data.compare.length, 0)
  eq('营养页：档案不完整时能量占比为 0', statsNoTarget.data.energyPercent, 0)
  includes('营养页：档案不完整时说明原因', statsNoTarget.data.profileText, '暂无法估算每日参考量')
  services.getProfile = realGetProfile

  /* 10.13 备餐统计：指标口径、核销率分母为 0 与整单评价归因说明 */
  await services.logout()
  await services.login('admin', '')
  const statsPage = openPage('admin-stats/admin-stats')
  statsPage.onShow()
  await wait(60)
  const statsDataToday = await services.getMenuStats(today)
  eq('备餐统计：有效预订订单数与接口一致', statsPage.data.kpi.activeOrders, statsDataToday.summary.reserved)
  eq('备餐统计：已核销订单数与接口一致', statsPage.data.kpi.completedOrders, statsDataToday.summary.completed)
  eq('备餐统计：待取餐订单数与接口一致', statsPage.data.kpi.pendingOrders, statsDataToday.summary.pending)
  ok('备餐统计：预订菜品总份数按菜品累加', statsPage.data.kpi.dishQty > 0 && statsPage.data.kpi.dishQty >= statsPage.data.kpi.activeOrders)
  ok('备餐统计：菜品份数排行带名次', statsPage.data.menus.every(function (m) {
    return m.dishCounts.every(function (d, i) { return d.rank === i + 1 && d.qty > 0 })
  }))
  statsPage.onDateChange({ detail: { value: dateUtil.addDays(today, 2) } })
  await wait(60)
  eq('备餐统计：无预订日期核销率为占位符', statsPage.data.kpi.verifyRateText, '—')
  eq('备餐统计：无预订日期不标记可计算比例', statsPage.data.kpi.rateAvailable, false)
  includes('备餐统计：无预订时说明原因', statsPage.data.kpi.rateNote, '暂无有效预订')
  eq('备餐统计：无预订日期仍展示已发布餐次', statsPage.data.menus.length, 3)
  ok('备餐统计：餐次核销率分母为 0 时显示占位符', statsPage.data.menus.every(function (m) { return m.verifyRateText === '—' }))
  const adminStatsWxml = fs.readFileSync(path.join(MP, 'pages/admin-stats/admin-stats.wxml'), 'utf8')
  ok('备餐统计：不再把整单评分标到单个菜品上', adminStatsWxml.indexOf('ratingAvg') < 0 && adminStatsWxml.indexOf('dish-rating') < 0)
  includes('备餐统计：评价口径说明为整单评价', adminStatsWxml, '整单评价')
  includes('备餐统计：待取餐不等同于浪费的说明', adminStatsWxml, '不等同于食物浪费')
  includes('备餐统计：模板使用有效预订订单数口径', adminStatsWxml, '有效预订订单数')
  includes('备餐统计：模板使用预订菜品总份数口径', adminStatsWxml, '预订菜品总份数')

  /* 10.14 页面请求失败后的恢复（订单 / 营养 / 菜品库） */
  await services.logout()
  await services.login('staff', '')
  const realGetMyOrders = services.getMyOrders
  services.getMyOrders = function () { return Promise.reject(new Error('模拟订单请求失败')) }
  const ordersErr = openPage('orders/orders')
  ordersErr.onShow()
  await wait(40)
  includes('订单页：请求失败展示错误信息', ordersErr.data.error, '模拟订单请求失败')
  services.getMyOrders = realGetMyOrders
  ordersErr.onRetry()
  await wait(60)
  eq('订单页：重试后错误清除', ordersErr.data.error, '')
  ok('订单页：重试后订单加载完成', ordersErr.data.loaded === true && ordersErr.data.counts.all > 0)

  const realGetIntakeRange = services.getIntakeRange
  services.getIntakeRange = function () { return Promise.reject(new Error('模拟营养请求失败')) }
  const statsErr = openPage('stats/stats')
  statsErr.onShow()
  await wait(40)
  includes('营养页：请求失败展示错误信息', statsErr.data.error, '模拟营养请求失败')
  services.getIntakeRange = realGetIntakeRange
  statsErr.onRetry()
  await wait(50)
  eq('营养页：重试后错误清除', statsErr.data.error, '')
  eq('营养页：重试后仍展示今日记录', statsErr.data.hasToday, true)

  await services.logout()
  await services.login('admin', '')
  services.getDishes = function () { return Promise.reject(new Error('模拟菜品请求失败')) }
  const dishesErr = openPage('admin-dishes/admin-dishes')
  dishesErr.onShow()
  await wait(40)
  includes('菜品库：请求失败展示错误信息', dishesErr.data.error, '模拟菜品请求失败')
  services.getDishes = realGetDishes
  dishesErr.onRetry()
  await wait(50)
  eq('菜品库：重试后错误清除', dishesErr.data.error, '')
  eq('菜品库：重试后加载菜品', dishesErr.data.all.length, 22)
  eq('菜品库：待补实拍筛选文案', dishesErr.data.filters.find(function (f) { return f.key === 'noImage' }).label, '待补实拍')
  eq('菜品库：待补实拍数量等于未上传实拍图的数量', dishesErr.data.counts.noImage, dishesErr.data.all.filter(function (d) { return !d.hasImage }).length)
  tap(dishesErr, 'onPickFilter', { key: 'noImage' })
  eq('菜品库：待补实拍筛选结果与数量一致', dishesErr.data.dishes.length, dishesErr.data.counts.noImage)
  const dishesWxml = fs.readFileSync(path.join(MP, 'pages/admin-dishes/admin-dishes.wxml'), 'utf8')
  includes('菜品库：模板已改为待补实拍文案', dishesWxml, '待补实拍')
  includes('菜品库：模板包含骨架屏', dishesWxml, 'sk-thumb')
  ok('菜品库：无评价时不再显示暂无评价占位', dishesWxml.indexOf('暂无评价') < 0)


  /* ---------------- 汇总 ---------------- */
  console.log('选餐流程测试：通过 ' + passed + ' 项' + (failures.length ? '，失败 ' + failures.length + ' 项' : ''))
  if (failures.length) {
    failures.forEach(function (f) {
      console.error('  ✗ ' + f)
    })
    process.exit(1)
  }
}

main().catch(function (err) {
  console.error('测试执行异常：', err)
  process.exit(1)
})
