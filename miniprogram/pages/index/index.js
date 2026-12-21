const demoSpace = require('../../utils/demo-space.js')
const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')
const dishUtil = require('../../utils/dish.js')
const nutrition = require('../../utils/nutrition.js')
const draft = require('../../utils/draft.js')

const MEAL_TYPES = [
  { type: 'breakfast', label: '早餐' },
  { type: 'lunch', label: '午餐' },
  { type: 'dinner', label: '晚餐' }
]

const MAX_QTY = 3

function zeroSummary() {
  return { kcal: 0, protein: 0, fat: 0, carb: 0, sodium: 0 }
}

Page({
  data: {
    dates: [],
    currentDate: '',
    dateText: '',
    weekdayText: '',
    mealTypes: MEAL_TYPES,
    currentMeal: 'lunch',
    mealLabel: '午餐',
    heroTitle: '今日午餐',
    showDatePicker: false,
    menu: null,
    dishes: [],
    myOrderId: '',
    reserved: false,
    canOrder: false,
    closed: false,
    soldOut: false,
    remaining: 0,
    statusText: '',
    checkoutText: '核对订单',
    checkoutDisabled: true,
    loggedIn: false,
    selectedCount: 0,
    summary: zeroSummary(),
    nextOption: null,
    hasOpenToday: false,
    loading: true,
    error: ''
  },

  onLoad() {
    const today = dateUtil.today()
    const dates = []
    for (let i = 0; i <= 3; i++) {
      const date = dateUtil.addDays(today, i)
      dates.push({
        date: date,
        label: i === 0 ? '今天' : i === 1 ? '明天' : dateUtil.weekday(date),
        head: dateUtil.shortDate(date),
        weekday: dateUtil.weekday(date)
      })
    }
    const currentMeal = dateUtil.defaultMealType()
    const meta = this.heroMeta(dates, today, currentMeal)
    this.setData({
      dates: dates,
      currentDate: today,
      dateText: meta.dateText,
      weekdayText: meta.weekdayText,
      currentMeal: currentMeal,
      mealLabel: meta.mealLabel,
      heroTitle: meta.heroTitle
    })
  },

  onShow() {
    const self = this
    // 从核对订单页「修改菜品」返回时恢复该菜谱的日期与餐次
    this.consumeFocus()
    this.load().then(function () {
      if (!self._pendingCheckout) return
      self._pendingCheckout = false
      // 从登录页返回后自动继续核对订单（草稿在 load 时已认领）
      if (self.data.loggedIn && self.data.canOrder && self.data.selectedCount > 0) {
        self.goConfirm()
      }
    })
  },

  /** 读取订单确认页留下的目标菜谱（仅用于恢复日期与餐次，不影响草稿数据） */
  consumeFocus() {
    try {
      const focus = wx.getStorageSync(demoSpace + 'canteen_home_focus')
      if (!focus || !focus.date || !focus.mealType) return
      wx.removeStorageSync(demoSpace + 'canteen_home_focus')
      const validDate = (this.data.dates || []).some(function (d) {
        return d.date === focus.date
      })
      const validMeal = MEAL_TYPES.some(function (m) {
        return m.type === focus.mealType
      })
      if (!validDate || !validMeal) return
      const meta = this.heroMeta(this.data.dates, focus.date, focus.mealType)
      this.setData({
        currentDate: focus.date,
        currentMeal: focus.mealType,
        dateText: meta.dateText,
        weekdayText: meta.weekdayText,
        mealLabel: meta.mealLabel,
        heroTitle: meta.heroTitle
      })
    } catch (err) {
      // 本地存储不可用时忽略，按默认日期与餐次展示
    }
  },

  /** 首页标题与日期文案：今日午餐 / 明日午餐 / 周六午餐 */
  heroMeta(dates, date, mealType) {
    const meal =
      MEAL_TYPES.find(function (m) {
        return m.type === mealType
      }) || MEAL_TYPES[1]
    const idx = dates.findIndex(function (d) {
      return d.date === date
    })
    const prefix = idx === 0 ? '今日' : idx === 1 ? '明日' : dateUtil.weekday(date)
    const parts = String(date).split('-')
    return {
      dateText: Number(parts[1]) + '月' + Number(parts[2]) + '日',
      weekdayText: dateUtil.weekday(date),
      mealLabel: meal.label,
      heroTitle: prefix + meal.label
    }
  },

  /** 拉取当前日期的菜谱、当前用户与我的订单，然后渲染当前餐次 */
  load() {
    const self = this
    this.setData({ loading: true, error: '' })
    return Promise.all([
      services.getCurrentUser().catch(function () {
        return null
      }),
      services.getMenus(this.data.currentDate),
      services.getMyOrders().catch(function () {
        return []
      })
    ])
      .then(function (res) {
        self._user = res[0] || null
        self._menus = res[1] || []
        self._orders = res[2] || []
        self.setData({ loggedIn: !!res[0] })
        self.applyMeal()
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  /** 把当前餐次的菜谱、预订状态与选餐草稿合成页面数据 */
  applyMeal() {
    const self = this
    const mealType = this.data.currentMeal
    const menu =
      (this._menus || []).find(function (m) {
        return m.mealType === mealType
      }) || null
    const meta = this.heroMeta(this.data.dates, this.data.currentDate, mealType)
    const token = (this._token || 0) + 1
    this._token = token

    if (!menu) {
      this.setData({
        menu: null,
        dishes: [],
        myOrderId: '',
        reserved: false,
        canOrder: false,
        closed: false,
        soldOut: false,
        remaining: 0,
        statusText: '',
        checkoutText: '核对订单',
        checkoutDisabled: true,
        selectedCount: 0,
        summary: zeroSummary(),
        nextOption: null,
        hasOpenToday: false,
        mealLabel: meta.mealLabel,
        heroTitle: meta.heroTitle,
        loading: false,
        error: ''
      })
      this.resolveNextOption(token)
      return
    }

    const myOrder =
      (this._orders || []).find(function (o) {
        return o.menuId === menu.id && o.status !== 'cancelled'
      }) || null
    const reserved = !!myOrder
    const canOrder = !reserved && !menu.closed && !menu.soldOut

    const qtyMap = {}
    if (canOrder) {
      draft.load(menu.id, this._user).forEach(function (item) {
        qtyMap[item.dishId] = item.qty
      })
    }

    const dishes = dishUtil.decorateList(menu.dishes).map(function (d) {
      return Object.assign({}, d, {
        qty: qtyMap[d.id] || 0,
        expanded: false,
        allergenText: (d.allergens || []).join('、')
      })
    })
    const picked = this.summarize(dishes)
    const statusText = reserved ? '已预订' : menu.closed ? '已截止' : menu.soldOut ? '已订满' : '可预订'
    const checkoutText = reserved
      ? '查看取餐码'
      : menu.closed
        ? '已截止'
        : menu.soldOut
          ? '已订满'
          : '核对订单'

    this.setData({
      menu: menu,
      dishes: dishes,
      myOrderId: myOrder ? myOrder.id : '',
      reserved: reserved,
      canOrder: canOrder,
      closed: !!menu.closed,
      soldOut: !!menu.soldOut && !reserved,
      remaining: Math.max(0, (Number(menu.maxCount) || 0) - (Number(menu.reservedCount) || 0)),
      statusText: statusText,
      mealLabel: meta.mealLabel,
      heroTitle: meta.heroTitle,
      selectedCount: picked.count,
      summary: picked.total,
      checkoutText: checkoutText,
      checkoutDisabled: reserved ? false : !canOrder || picked.count === 0,
      nextOption: null,
      hasOpenToday: canOrder,
      loading: false,
      error: ''
    })
  },

  /** 当前餐次未发布时，寻找当天其他可订餐次 / 后续日期可订餐次（只读现有菜谱，不发布数据） */
  resolveNextOption(token) {
    const self = this
    const date = this.data.currentDate
    const currentMeal = this.data.currentMeal
    const menus = this._menus || []
    const orders = this._orders || []

    function isOpen(menu) {
      if (!menu || menu.closed || menu.soldOut) return false
      return !orders.some(function (o) {
        return o.menuId === menu.id && o.status !== 'cancelled'
      })
    }

    const openToday = menus.some(isOpen)
    const sameDay =
      menus.find(function (m) {
        return m.mealType !== currentMeal && isOpen(m)
      }) || null
    if (sameDay) {
      if (token !== self._token) return
      self.setData({
        hasOpenToday: true,
        nextOption: {
          sameDate: true,
          date: date,
          mealType: sameDay.mealType,
          text: '查看' + sameDay.mealLabel + '菜谱'
        }
      })
      return
    }

    if (openToday) {
      if (token === self._token) self.setData({ hasOpenToday: true, nextOption: null })
      return
    }

    // 当天没有可预订菜谱：按日期顺序探测后面几天，找到最近的可订餐次
    const later = (this.data.dates || []).filter(function (d) {
      return d.date > date
    })
    let found = null
    let chain = Promise.resolve()
    later.forEach(function (d) {
      chain = chain.then(function () {
        if (found) return null
        return services
          .getMenus(d.date)
          .then(function (list) {
            const open = (list || []).find(isOpen)
            if (open) {
              const parts = String(d.date).split('-')
              found = {
                date: d.date,
                mealType: open.mealType,
                text:
                  '查看 ' +
                  Number(parts[1]) +
                  '月' +
                  Number(parts[2]) +
                  '日 ' +
                  open.mealLabel +
                  '菜谱'
              }
            }
          })
          .catch(function () {
            return null
          })
      })
    })
    chain.then(function () {
      if (token !== self._token) return
      self.setData({
        hasOpenToday: false,
        nextOption: found
          ? {
              sameDate: false,
              date: found.date,
              mealType: found.mealType,
              text: found.text
            }
          : null
      })
    })
  },

  /** 未发布餐次空态里的快捷入口：跳转到最近可订餐次 */
  onGoNextOption() {
    const opt = this.data.nextOption
    if (!opt) return
    if (opt.sameDate && opt.date === this.data.currentDate) {
      this.setData({ currentMeal: opt.mealType })
      this.applyMeal()
      return
    }
    const meta = this.heroMeta(this.data.dates, opt.date, opt.mealType)
    this.setData({
      currentDate: opt.date,
      dateText: meta.dateText,
      weekdayText: meta.weekdayText,
      currentMeal: opt.mealType,
      mealLabel: meta.mealLabel,
      heroTitle: meta.heroTitle,
      showDatePicker: false
    })
    this.load()
  },

  summarize(dishes) {
    const selected = (dishes || []).filter(function (d) {
      return d.qty > 0
    })
    const count = selected.reduce(function (sum, d) {
      return sum + d.qty
    }, 0)
    return {
      count: count,
      total: count ? nutrition.sumNutrition(selected) : zeroSummary()
    }
  },

  /** 把当前选择写回该菜谱的草稿（按 menuId 隔离，切换日期/餐次不互相覆盖） */
  saveDraft(dishes) {
    const menu = this.data.menu
    if (!menu || !this.data.canOrder) return
    const items = (dishes || [])
      .filter(function (d) {
        return d.qty > 0
      })
      .map(function (d) {
        return { dishId: d.id, qty: d.qty }
      })
    draft.save(menu.id, this._user, items)
  },

  onPickDate(e) {
    const date = e.currentTarget.dataset.date
    if (!date || date === this.data.currentDate) {
      this.setData({ showDatePicker: false })
      return
    }
    const meta = this.heroMeta(this.data.dates, date, this.data.currentMeal)
    this.setData({
      currentDate: date,
      dateText: meta.dateText,
      weekdayText: meta.weekdayText,
      showDatePicker: false
    })
    this.load()
  },

  onPickMeal(e) {
    const type = e.currentTarget.dataset.type
    if (!type || type === this.data.currentMeal) return
    this.setData({ currentMeal: type })
    this.applyMeal()
  },

  onToggleDatePicker() {
    this.setData({ showDatePicker: !this.data.showDatePicker })
  },

  onRetry() {
    this.load()
  },

  /** 加减菜品：未选时只出现加号；已选后出现减号、数字、加号 */
  onStep(e) {
    if (!this.data.canOrder || !this.data.menu) return
    const id = e.currentTarget.dataset.id
    const delta = Number(e.currentTarget.dataset.delta) || 0
    let changed = false
    const dishes = this.data.dishes.map(function (d) {
      if (d.id !== id) return d
      const next = Math.max(0, Math.min(MAX_QTY, d.qty + delta))
      if (next === d.qty) return d
      changed = true
      return Object.assign({}, d, { qty: next })
    })
    if (!changed) return
    const picked = this.summarize(dishes)
    this.saveDraft(dishes)
    this.setData({
      dishes: dishes,
      selectedCount: picked.count,
      summary: picked.total,
      checkoutDisabled: picked.count === 0
    })
  },

  /** 点菜名展开 / 收起营养明细 */
  onToggleDetail(e) {
    const id = e.currentTarget.dataset.id
    const dishes = this.data.dishes.map(function (d) {
      return d.id === id ? Object.assign({}, d, { expanded: !d.expanded }) : d
    })
    this.setData({ dishes: dishes })
  },

  /** 图片加载失败逐级降级：实拍图 → 本地写实图 → 分类插画（插画失败后不再触发加载，避免循环） */
  onImageError(e) {
    const id = e.currentTarget.dataset.id
    const dishes = this.data.dishes.map(function (dish) {
      return dish.id === id ? dishUtil.degradeImage(dish) : dish
    })
    this.setData({ dishes: dishes })
  },

  onCheckout() {
    const d = this.data
    if (!d.menu) return
    if (d.reserved) {
      if (d.myOrderId) {
        wx.navigateTo({ url: '/pages/order-detail/order-detail?id=' + d.myOrderId })
      }
      return
    }
    if (d.closed) {
      wx.showToast({ title: '该餐次已截止订餐', icon: 'none' })
      return
    }
    if (d.soldOut) {
      wx.showToast({ title: '该餐次已订满', icon: 'none' })
      return
    }
    if (!d.selectedCount) {
      wx.showToast({ title: '请先选择菜品', icon: 'none' })
      return
    }
    if (!d.loggedIn) {
      this._pendingCheckout = true
      wx.navigateTo({ url: '/pages/login/login' })
      return
    }
    this.goConfirm()
  },

  goConfirm() {
    const menu = this.data.menu
    if (!menu) return
    this.saveDraft(this.data.dishes)
    wx.navigateTo({ url: '/pages/order/order?menuId=' + encodeURIComponent(menu.id) })
  }
})
