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
  return 'canteen_draft_v1:' + menuId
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
  ok('确认页：营养素只给占全天参考比例，不出现「偏低」', confirm.data.compare.every(function (i) {
    return i.note.indexOf('偏低') < 0 && (i.note.indexOf('占全天 ') === 0 || i.high)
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
  ok('营养页：未超参考的营养素显示占全天比例', stats.data.compare.filter(function (i) { return !i.high }).every(function (i) {
    return i.note === '占全天 ' + i.percent + '%'
  }))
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
  const leftover = Array.from(storage.keys()).filter(function (k) { return k.indexOf('canteen_draft_v1:') === 0 })
  eq('我的页：退出登录清理当前账号草稿', leftover.length, 0)

  /* ========== 8. 已截止 / 已订满不可操作（仅改内存里的 Mock 数据，不碰云端） ========== */
  await services.login('staff', '')
  const closedMenuId = 'menu_' + today + '_dinner'
  const storedMenus = wx.getStorageSync('mvp_menus') || []
  const todayDinner = storedMenus.find(function (m) { return m.id === closedMenuId })
  const breakfastMenu = storedMenus.find(function (m) { return m.id === breakfastMenuId })
  todayDinner.deadline = '00:01' // 今天 00:01 已过 → 已截止
  breakfastMenu.maxCount = 0 // 份数上限 0 → 已订满
  wx.setStorageSync('mvp_menus', storedMenus)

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
  eq('认领前：草稿属于游客', wx.getStorageSync('canteen_draft_v1:menu_test_lunch').owner, 'guest')
  draft.adoptGuest({ openid: 'mock_admin_01' })
  eq('认领后：游客草稿批量归属当前登录账号', wx.getStorageSync('canteen_draft_v1:menu_test_lunch').owner, 'mock_admin_01')
  draft.clearOwner({ openid: 'mock_admin_01' })
  eq('清理后：该账号草稿被移除', wx.getStorageSync('canteen_draft_v1:menu_test_lunch'), '')

  /* ========== 9. 营养状态文案不含「偏低」 ========== */
  const lowIntake = { kcal: 300, protein: 10, fat: 8, carb: 40, sodium: 300 }
  const fakeTargets = nutrition.calcTargets({ gender: 'male', age: 30, height: 172, weight: 68, activity: 'light' })
  const compareRaw = nutrition.compareIntake(lowIntake, fakeTargets)
  ok('基础模型：compareIntake 的原始状态仍为 low（未改业务模型）', compareRaw.some(function (i) { return i.status === 'low' }))
  // 页面层不再直接把 status==='low' 渲染为「偏低」：检查 stats.wxml 中不含「偏低」
  const statsWxml = fs.readFileSync(path.join(MP, 'pages/stats/stats.wxml'), 'utf8')
  ok('营养页模板不再直接渲染「偏低」标签', statsWxml.indexOf('偏低') < 0)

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
