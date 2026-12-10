const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')
const qrcode = require('../../utils/qrcode.js')

const STATUS_TEXT = { reserved: '待取餐', completed: '已完成', cancelled: '已取消' }

/** 把取餐码编码成二维码矩阵（扁平化成一维数组，便于 WXML 渲染） */
function buildQrCells(pickupCode) {
  try {
    const qr = qrcode.create(pickupCode)
    const cells = []
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        cells.push({ i: y * qr.size + x, v: qr.modules[y][x] ? 1 : 0 })
      }
    }
    return cells
  } catch (err) {
    // 编码失败时不影响取餐码本身的展示
    return []
  }
}

Page({
  data: {
    orderId: '',
    order: null,
    statusText: '',
    createdText: '',
    verifiedText: '',
    review: null,
    reviewStars: [],
    reviewTags: [],
    qrCells: [],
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
          qrCells: order.status === 'reserved' ? buildQrCells(order.pickupCode) : []
        })
        return services.getOrderReview(self.data.orderId).catch(function () {
          return null
        })
      })
      .then(function (review) {
        const stars = []
        for (let i = 1; i <= 5; i++) {
          stars.push({ value: i, active: !!review && i <= review.rating })
        }
        self.setData({
          review: review,
          reviewStars: stars,
          reviewTags: (review && review.tags) || [],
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

  onGoReview() {
    wx.navigateTo({ url: '/pages/review/review?orderId=' + this.data.orderId })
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
