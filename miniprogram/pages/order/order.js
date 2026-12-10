const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')
const nutrition = require('../../utils/nutrition.js')
const dishUtil = require('../../utils/dish.js')
const subscribe = require('../../utils/subscribe.js')

const MEAL_TYPES = [
  { type: 'breakfast', label: '早餐' },
  { type: 'lunch', label: '午餐' },
  { type: 'dinner', label: '晚餐' }
]

const MAX_QTY = 3

Page({
  data: {
    dates: [],
    currentDate: '',
    mealTypes: MEAL_TYPES,
    currentMeal: 'lunch',
    menu: null,
    dishes: [],
    myOrder: null,
    loggedIn: false,
    targets: null,
    summary: null,
    compare: [],
    conflicts: [],
    selectedCount: 0,
    loading: true,
    submitting: false,
    error: ''
  },

  onLoad() {
    const today = dateUtil.today()
    const dates = []
    for (let i = 0; i <= 3; i++) {
      const date = dateUtil.addDays(today, i)
      dates.push({
        date: date,
        label: i === 0 ? '今天' : i === 1 ? '明天' : dateUtil.shortDate(date),
        weekday: dateUtil.weekday(date)
      })
    }
    this.setData({ dates: dates, currentDate: today, currentMeal: dateUtil.defaultMealType() })
  },

  onShow() {
    const prefill = wx.getStorageSync('order_prefill')
    if (prefill && prefill.date) {
      wx.removeStorageSync('order_prefill')
      this.setData({ currentDate: prefill.date, currentMeal: prefill.mealType })
    }
    this.load()
  },

  load() {
    const self = this
    this.setData({ loading: true, error: '' })

    services
      .getCurrentUser()
      .then(function (user) {
        self.setData({ loggedIn: !!user })
        return services.getMenus(self.data.currentDate)
      })
      .then(function (menus) {
        const menu = menus.find(function (m) {
          return m.mealType === self.data.currentMeal
        }) || null
        const dishes = menu
          ? dishUtil.decorateList(menu.dishes).map(function (d) {
              return Object.assign({}, d, { qty: 0 })
            })
          : []
        self.setData({ menu: menu, dishes: dishes })
        return Promise.all([
          services.getMyOrders().catch(function () {
            return []
          }),
          services.getProfile().catch(function () {
            return null
          })
        ])
      })
      .then(function (res) {
        const orders = res[0] || []
        const profile = res[1]
        const menu = self.data.menu
        const myOrder = menu
          ? orders.find(function (o) {
              return o.menuId === menu.id && o.status !== 'cancelled'
            }) || null
          : null
        const targets = profile ? nutrition.calcTargets(profile) : null
        self.setData({ myOrder: myOrder, targets: targets, loading: false })
        self.recalc()
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  /** 根据已选菜品重算营养小计 */
  recalc() {
    const dishes = this.data.dishes
    const selected = dishes.filter(function (d) {
      return d.qty > 0
    })
    const summary = nutrition.sumNutrition(selected)
    const targets = this.data.targets
    const compare = targets
      ? nutrition.compareIntake(summary, targets).map(function (item) {
          return Object.assign({}, item, {
            barClass:
              item.status === 'high'
                ? 'progress-bar danger'
                : item.status === 'low'
                ? 'progress-bar warn'
                : 'progress-bar'
          })
        })
      : []
    const conflicts = selected
      .filter(function (d) {
        return d.conflict
      })
      .map(function (d) {
        return d.name + '（' + d.conflictText + '）'
      })
    const selectedCount = selected.reduce(function (sum, d) {
      return sum + d.qty
    }, 0)

    this.setData({
      summary: summary,
      compare: compare,
      conflicts: conflicts,
      selectedCount: selectedCount
    })
  },

  onPickDate(e) {
    this.setData({ currentDate: e.currentTarget.dataset.date }, this.load.bind(this))
  },

  onPickMeal(e) {
    this.setData({ currentMeal: e.currentTarget.dataset.type }, this.load.bind(this))
  },

  onStep(e) {
    const dataset = e.currentTarget.dataset
    const id = dataset.id
    const delta = Number(dataset.delta)
    const dishes = this.data.dishes.map(function (d) {
      if (d.id !== id) return d
      const qty = Math.max(0, Math.min(MAX_QTY, d.qty + delta))
      return Object.assign({}, d, { qty: qty })
    })
    this.setData({ dishes: dishes })
    this.recalc()
  },

  onRetry() {
    this.load()
  },

  /** 菜品图片加载失败时退化为 emoji 色块 */
  onImageError(e) {
    const id = e.currentTarget.dataset.id
    const dishes = this.data.dishes.map(function (dish) {
      return dish.id === id ? Object.assign({}, dish, { hasImage: false }) : dish
    })
    this.setData({ dishes: dishes })
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  onViewOrder() {
    if (!this.data.myOrder) return
    wx.navigateTo({ url: '/pages/order-detail/order-detail?id=' + this.data.myOrder.id })
  },

  onSubmit() {
    const self = this
    const menu = this.data.menu
    if (!menu || this.data.submitting) return
    if (!this.data.loggedIn) {
      this.onGoLogin()
      return
    }
    if (!this.data.selectedCount) {
      wx.showToast({ title: '请先选择菜品', icon: 'none' })
      return
    }
    const items = this.data.dishes
      .filter(function (d) {
        return d.qty > 0
      })
      .map(function (d) {
        return { dishId: d.id, qty: d.qty }
      })

    this.setData({ submitting: true })
    // 订阅授权必须在用户点击的同步链路里调用，所以放在下单请求之前；
    // 未配置模板或用户拒绝都不影响下单。
    subscribe
      .request('orderReminder')
      .catch(function () {
        return null
      })
      .then(function () {
        return services.createOrder({ menuId: menu.id, items: items })
      })
      .then(function (order) {
        wx.showToast({ title: '订餐成功', icon: 'success' })
        setTimeout(function () {
          self.setData({ submitting: false })
          wx.redirectTo({ url: '/pages/order-detail/order-detail?id=' + order.id })
        }, 600)
      })
      .catch(function (err) {
        self.setData({ submitting: false })
        wx.showToast({ title: err.message || '提交失败', icon: 'none' })
      })
  }
})
