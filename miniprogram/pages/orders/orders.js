const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

const STATUS_TEXT = { reserved: '待取餐', completed: '已核销', cancelled: '已取消' }

function mealDateText(order) {
  const parts = String(order.date || '').split('-')
  if (parts.length < 3) return (order.date || '') + ' ' + (order.mealLabel || '')
  return Number(parts[1]) + '月' + Number(parts[2]) + '日 ' + (order.mealLabel || '')
}

/** 取餐码分组展示：123456 → 123 456，方便肉眼核对 */
function codeText(code) {
  const str = String(code || '')
  return str.length === 6 ? str.slice(0, 3) + ' ' + str.slice(3) : str
}

Page({
  data: {
    pendingOrders: [],
    historyOrders: [],
    loggedIn: false,
    loading: true,
    error: ''
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    this.setData({ loading: true, error: '' })
    services
      .getCurrentUser()
      .then(function (user) {
        self.setData({ loggedIn: !!user })
        if (!user) {
          self.setData({ pendingOrders: [], historyOrders: [], loading: false })
          return null
        }
        return Promise.all([
          services.getMyOrders(),
          services.getMyReviews().catch(function () {
            return []
          })
        ])
      })
      .then(function (res) {
        if (!res) return
        const orders = res[0] || []
        const reviewed = {}
        ;(res[1] || []).forEach(function (review) {
          reviewed[review.orderId] = true
        })

        const pending = []
        const history = []
        orders
          .slice()
          .sort(function (a, b) {
            return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
          })
          .forEach(function (order) {
            const isPending = order.status === 'reserved'
            const item = Object.assign({}, order, {
              isPending: isPending,
              statusText: STATUS_TEXT[order.status] || order.status,
              dateText: mealDateText(order),
              createdText: dateUtil.formatDateTime(order.createdAt),
              kcal: (order.total && order.total.kcal) || 0,
              canReview: order.status === 'completed' && !reviewed[order.id],
              pickupCodeText: isPending ? codeText(order.pickupCode) : '',
              itemText: (order.items || [])
                .map(function (it) {
                  return it.name + '×' + it.qty
                })
                .join('、')
            })
            if (isPending) pending.push(item)
            else history.push(item)
          })

        self.setData({ pendingOrders: pending, historyOrders: history, loading: false })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  onRetry() {
    this.load()
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  onGoCanteen() {
    wx.switchTab({ url: '/pages/index/index' })
  },

  onDetail(e) {
    wx.navigateTo({ url: '/pages/order-detail/order-detail?id=' + e.currentTarget.dataset.id })
  },

  onShowPickup(e) {
    wx.navigateTo({ url: '/pages/order-detail/order-detail?id=' + e.currentTarget.dataset.id })
  },

  onReview(e) {
    wx.navigateTo({ url: '/pages/review/review?orderId=' + e.currentTarget.dataset.id })
  },

  onCancel(e) {
    const self = this
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '取消订单',
      content: '取消后该餐次可以重新预订，确定取消吗？',
      confirmText: '取消订单',
      cancelText: '再想想',
      confirmColor: '#C2553F',
      success: function (res) {
        if (!res.confirm) return
        services
          .cancelOrder(id)
          .then(function () {
            wx.showToast({ title: '已取消', icon: 'success' })
            self.load()
          })
          .catch(function (err) {
            wx.showToast({ title: err.message || '取消失败', icon: 'none' })
          })
      }
    })
  }
})
