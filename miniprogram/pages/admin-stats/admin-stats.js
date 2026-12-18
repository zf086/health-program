const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

Page({
  data: {
    date: '',
    kpi: {
      activeOrders: 0,
      dishQty: 0,
      completedOrders: 0,
      pendingOrders: 0,
      cancelledOrders: 0,
      verifyRate: 0
    },
    menus: [],
    review: null,
    loading: true,
    error: ''
  },

  onLoad() {
    this.setData({ date: dateUtil.today() })
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    this.setData({ loading: true, error: '' })
    services
      .getMenuStats(this.data.date)
      .then(function (stats) {
        const summary = (stats && stats.summary) || {}
        const rawMenus = (stats && stats.menus) || []

        // 明确区分「订单数」与「菜品份数」：一单可包含多份菜品
        let dishQty = 0
        const menus = rawMenus.map(function (menu) {
          const counts = menu.dishCounts || []
          const dishTotal = counts.reduce(function (sum, d) {
            return sum + (Number(d.qty) || 0)
          }, 0)
          dishQty += dishTotal
          const maxQty = counts.reduce(function (max, d) {
            return Math.max(max, Number(d.qty) || 0)
          }, 0)
          return Object.assign({}, menu, {
            dishTotal: dishTotal,
            dishCounts: counts.map(function (d) {
              return Object.assign({}, d, {
                barPercent: maxQty ? Math.max(8, Math.round(((Number(d.qty) || 0) / maxQty) * 100)) : 0
              })
            })
          })
        })

        self.setData({
          kpi: {
            activeOrders: Number(summary.reserved) || 0,
            dishQty: dishQty,
            completedOrders: Number(summary.completed) || 0,
            pendingOrders: Number(summary.pending) || 0,
            cancelledOrders: Number(summary.cancelled) || 0,
            verifyRate: Number(summary.verifyRate) || 0
          },
          menus: menus
        })
        // 评价数据独立获取，失败不影响备餐统计
        return services
          .getReviewSummary(self.data.date)
          .catch(function () {
            return null
          })
      })
      .then(function (review) {
        self.setData({ review: review, loading: false })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  onDateChange(e) {
    this.setData({ date: e.detail.value }, this.load.bind(this))
  },

  onRetry() {
    this.load()
  }
})
