const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

const STATUS_TEXT = { reserved: '待取餐', completed: '已完成', cancelled: '已取消' }
const STATUS_CLASS = { reserved: '', completed: 'tag-gray', cancelled: 'tag-danger' }

Page({
  data: {
    orders: [],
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
          self.setData({ orders: [], loading: false })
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
        const orders = res[0]
        const reviewed = {}
        ;(res[1] || []).forEach(function (review) {
          reviewed[review.orderId] = true
        })
        const list = orders.map(function (order) {
          return Object.assign({}, order, {
            statusText: STATUS_TEXT[order.status] || order.status,
            statusClass: STATUS_CLASS[order.status] || '',
            createdText: dateUtil.formatDateTime(order.createdAt),
            canReview: order.status === 'completed' && !reviewed[order.id],
            itemText: order.items
              .map(function (item) {
                return item.name + '×' + item.qty
              })
              .join('、')
          })
        })
        self.setData({ orders: list, loading: false })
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

  onDetail(e) {
    wx.navigateTo({ url: '/pages/order-detail/order-detail?id=' + e.currentTarget.dataset.id })
  },

  onCancel(e) {
    const self = this
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '取消订单',
      content: '取消后该餐次可以重新预订，确定取消吗？',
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
