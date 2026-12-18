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
    this.load().then(function () {
      if (!self._pendingCheckout) return
      self._pendingCheckout = false
      // 从登录页返回后自动继续核对订单（草稿在 load 时已认领）
      if (self.data.loggedIn && self.data.canOrder && self.data.selectedCount > 0) {
        self.goConfirm()
      }
    })
  },

  /** 首页标题与日期文案：今日午餐 / 明日午餐 / 周六午餐 */
  heroMeta(dates, date, mealType) {
    const meal = MEAL_TYPES.find(function (m) {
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
    const mealType = this.data.currentMeal
    const menu = (this._menus || []).find(function (m) {
      return m.mealType === mealType
    }) || null
    const meta = this.heroMeta(this.data.dates, this.data.currentDate, mealType)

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
        mealLabel: meta.mealLabel,
        heroTitle: meta.heroTitle,
        loading: false,
        error: ''
      })
      return
    }

    const myOrder = (this._orders || []).find(function (o) {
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
    const checkoutText = reserved ? '查看取餐码' : menu.closed ? '已截止' : menu.soldOut ? '已订满' : '核对订单'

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
      loading: false,
      error: ''
    })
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
    const items = (dishes || []).filter(function (d) {
      return d.qty > 0
    }).map(function (d) {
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

  onViewOrder() {
    if (!this.data.myOrderId) return
    wx.navigateTo({ url: '/pages/order-detail/order-detail?id=' + this.data.myOrderId })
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
