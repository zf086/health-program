const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

const STATUS_TEXT = { reserved: '待取餐', completed: '已完成', cancelled: '已取消' }

Page({
  data: {
    orderId: '',
    order: null,
    statusText: '',
    createdText: '',
    verifiedText: '',
    loading: true,
    error: ''
  },

  onLoad(options) {
    this.setData({ orderId: (options && options.id) || '' })
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    if (!this.data.orderId) {
      this.setData({ loading: false, error: '缺少订单参数' })
      return
    }
    this.setData({ loading: true, error: '' })
    services
      .getOrder(this.data.orderId)
      .then(function (order) {
        self.setData({
          order: order,
          statusText: STATUS_TEXT[order.status] || order.status,
          createdText: dateUtil.formatDateTime(order.createdAt),
          verifiedText: dateUtil.formatDateTime(order.verifiedAt),
          loading: false
        })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  onRetry() {
    this.load()
  },

  onCancel() {
    const self = this
    wx.showModal({
      title: '取消订单',
      content: '取消后该餐次可以重新预订，确定取消吗？',
      success: function (res) {
        if (!res.confirm) return
        services
          .cancelOrder(self.data.orderId)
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
