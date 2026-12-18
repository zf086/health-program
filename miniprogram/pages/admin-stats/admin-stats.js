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
      verifyRate: 0,
      verifyRateText: '—',
      rateAvailable: false,
      rateNote: ''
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
          const active = Number(menu.reservedCount) || 0
          return Object.assign({}, menu, {
            dishTotal: dishTotal,
            verifyRateText: active
              ? Math.round(((Number(menu.completedCount) || 0) / active) * 100) + '%'
              : '—',
            dishCounts: counts.map(function (d, index) {
              return Object.assign({}, d, {
                rank: index + 1,
                barPercent: maxQty ? Math.max(8, Math.round(((Number(d.qty) || 0) / maxQty) * 100)) : 0
              })
            })
          })
        })

        const activeOrders = Number(summary.reserved) || 0
        const completedOrders = Number(summary.completed) || 0
        const pendingOrders = Number(summary.pending) || 0
        const rateAvailable = activeOrders > 0
        const verifyRate = rateAvailable ? Math.round((completedOrders / activeOrders) * 100) : 0

        self.setData({
          kpi: {
            activeOrders: activeOrders,
            dishQty: dishQty,
            completedOrders: completedOrders,
            pendingOrders: pendingOrders,
            cancelledOrders: Number(summary.cancelled) || 0,
            verifyRate: verifyRate,
            verifyRateText: rateAvailable ? verifyRate + '%' : '—',
            rateAvailable: rateAvailable,
            rateNote: rateAvailable ? '已核销订单数 ÷ 有效预订订单数' : '暂无有效预订订单，暂不计算核销率'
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

  onGoPublish() {
    wx.navigateTo({ url: '/pages/admin-publish/admin-publish' })
  },

  onRetry() {
    this.load()
  }
})
