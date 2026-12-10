const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

const MEAL_TYPES = [
  { type: 'breakfast', label: '早餐' },
  { type: 'lunch', label: '午餐' },
  { type: 'dinner', label: '晚餐' }
]

Page({
  data: {
    dates: [],
    currentDate: '',
    mealTypes: MEAL_TYPES,
    currentMeal: 'lunch',
    menu: null,
    dishes: [],
    reserved: false,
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
        label: i === 0 ? '今天' : i === 1 ? '明天' : dateUtil.shortDate(date),
        weekday: dateUtil.weekday(date)
      })
    }
    this.setData({
      dates: dates,
      currentDate: today,
      currentMeal: dateUtil.defaultMealType()
    })
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    this.setData({ loading: true, error: '' })
    services
      .getMenus(this.data.currentDate)
      .then(function (menus) {
        const menu = menus.find(function (m) {
          return m.mealType === self.data.currentMeal
        }) || null
        // 未登录时没有订单，视为未预订
        return services
          .getMyOrders()
          .catch(function () {
            return []
          })
          .then(function (orders) {
            const reserved = !!menu && orders.some(function (o) {
              return o.menuId === menu.id && o.status !== 'cancelled'
            })
            self.setData({
              menu: menu,
              dishes: menu ? menu.dishes : [],
              reserved: reserved,
              loading: false
            })
          })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  onPickDate(e) {
    this.setData({ currentDate: e.currentTarget.dataset.date }, this.load.bind(this))
  },

  onPickMeal(e) {
    this.setData({ currentMeal: e.currentTarget.dataset.type }, this.load.bind(this))
  },

  onRetry() {
    this.load()
  },

  onGoOrder() {
    const menu = this.data.menu
    if (!menu || this.data.reserved || menu.closed || menu.soldOut) return
    // tabBar 页面不能带参数跳转，用本地缓存传递预选餐次
    wx.setStorageSync('order_prefill', { date: menu.date, mealType: menu.mealType })
    wx.switchTab({ url: '/pages/order/order' })
  }
})
