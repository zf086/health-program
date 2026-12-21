const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')
const dishUtil = require('../../utils/dish.js')
const qrcode = require('../../utils/qrcode.js')

const STATUS_TEXT = { reserved: '待取餐', completed: '已核销', cancelled: '已取消' }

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

function mealTextOf(order) {
  const parts = String(order.date || '').split('-')
  if (parts.length < 3) return (order.date || '') + ' ' + (order.mealLabel || '')
  return Number(parts[1]) + '月' + Number(parts[2]) + '日 ' + (order.mealLabel || '')
}

Page({
  data: {
    orderId: '',
    order: null,
    isReserved: false,
    isCompleted: false,
    isCancelled: false,
    statusText: '',
    mealText: '',
    displayCode: '',
    createdText: '',
    verifiedText: '',
    review: null,
    reviewStars: [],
    reviewTags: [],
    qrCells: [],
    loading: true,
    error: '',
    cancelling: false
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
      this.setData({ loading: false, error: '订单信息不完整，请返回重新打开' })
      return
    }
    this.setData({ loading: true, error: '' })
    services
      .getOrder(this.data.orderId)
      .then(function (order) {
        const reserved = order.status === 'reserved'
        const rawCode = reserved ? String(order.pickupCode || '') : ''
        // 已取消、已核销订单不保留取餐码与二维码，避免被误用
        const safeOrder = Object.assign({}, order, {
          pickupCode: rawCode,
          items: (order.items || []).map(function (item) {
            // 订单里存的是菜品快照（dishId + 菜名），按同一套图片优先级补上缩略图
            const visual = dishUtil.decorate({
              id: item.dishId,
              name: item.name,
              category: '',
              image: ''
            })
            return Object.assign({}, item, {
              imageSrc: visual.imageSrc,
              fallbackSrc: visual.fallbackSrc,
              uploadSrc: visual.uploadSrc,
              foodSrc: visual.foodSrc,
              illustrationSrc: visual.illustrationSrc,
              imageKind: visual.imageKind
            })
          })
        })
        self.setData({
          order: safeOrder,
          isReserved: reserved,
          isCompleted: order.status === 'completed',
          isCancelled: order.status === 'cancelled',
          statusText: STATUS_TEXT[order.status] || order.status,
          mealText: mealTextOf(order),
          displayCode: rawCode.length === 6 ? rawCode.slice(0, 3) + ' ' + rawCode.slice(3) : rawCode,
          createdText: dateUtil.formatDateTime(order.createdAt),
          verifiedText: dateUtil.formatDateTime(order.verifiedAt),
          qrCells: reserved ? buildQrCells(rawCode) : []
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

  /** 图片加载失败逐级降级：实拍图 → 本地写实图 → 分类插画 */
  onImageError(e) {
    const id = e.currentTarget.dataset.id
    const order = this.data.order
    if (!order) return
    const items = order.items.map(function (item) {
      return item.dishId === id ? dishUtil.degradeImage(item) : item
    })
    this.setData({ 'order.items': items })
  },

  onGoReview() {
    wx.navigateTo({ url: '/pages/review/review?orderId=' + this.data.orderId })
  },

  /** 取消订单：请求完成前锁定，避免重复点击触发多次取消；完成后重新读取订单状态 */
  onCancel() {
    const self = this
    if (this._cancelBusy || this.data.cancelling) return
    this._cancelBusy = true
    wx.showModal({
      title: '取消订单',
      content: '取消后该餐次可以重新预订，确定取消吗？',
      confirmText: '取消订单',
      cancelText: '再想想',
      confirmColor: '#AD4130',
      success: function (res) {
        if (!res.confirm) {
          self._cancelBusy = false
          return
        }
        self.setData({ cancelling: true })
        services
          .cancelOrder(self.data.orderId)
          .then(function () {
            wx.showToast({ title: '已取消', icon: 'success' })
            return self.load()
          })
          .catch(function (err) {
            wx.showToast({ title: err.message || '取消失败', icon: 'none' })
          })
          .then(function () {
            self._cancelBusy = false
            self.setData({ cancelling: false })
          })
      },
      fail: function () {
        self._cancelBusy = false
      }
    })
  }
})
