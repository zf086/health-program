const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

const STATUS_TEXT = { reserved: '待取餐', completed: '已核销', cancelled: '已取消' }

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'reserved', label: '待取餐' },
  { key: 'completed', label: '已核销' },
  { key: 'cancelled', label: '已取消' }
]

/** 历史订单本地分批展示的每批数量（接口一次返回全部订单，仅做本地分批，不是服务器分页） */
const PAGE_SIZE = 10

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

function emptyCounts() {
  return { all: 0, reserved: 0, completed: 0, cancelled: 0 }
}

Page({
  data: {
    allOrders: [],
    pendingOrders: [],
    historyOrders: [],
    filters: FILTERS,
    filter: 'all',
    counts: emptyCounts(),
    historyTotal: 0,
    historyRemaining: 0,
    hasMoreHistory: false,
    loaded: false,
    loggedIn: false,
    loading: true,
    error: '',
    cancellingId: ''
  },

  onShow() {
    this.load()
  },

  onPullDownRefresh() {
    const self = this
    this.load(true).then(function () {
      if (wx.stopPullDownRefresh) wx.stopPullDownRefresh()
      else if (self.data.loading) self.setData({ loading: false })
    })
  },

  load(keepList) {
    const self = this
    this.setData({ loading: true, error: '' })
    return services
      .getCurrentUser()
      .then(function (user) {
        self.setData({ loggedIn: !!user })
        if (!user) {
          self.setData({
            allOrders: [],
            pendingOrders: [],
            historyOrders: [],
            counts: emptyCounts(),
            historyTotal: 0,
            hasMoreHistory: false,
            loaded: true,
            loading: false
          })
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

        const counts = emptyCounts()
        const allOrders = orders
          .slice()
          .sort(function (a, b) {
            return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
          })
          .map(function (order) {
            const isPending = order.status === 'reserved'
            const statusKey = STATUS_TEXT[order.status] ? order.status : 'completed'
            counts.all++
            counts[statusKey]++
            return Object.assign({}, order, {
              isPending: isPending,
              statusKey: order.status,
              statusText: STATUS_TEXT[order.status] || order.status,
              dateText: mealDateText(order),
              createdText: dateUtil.formatDateTime(order.createdAt),
              kcal: (order.total && order.total.kcal) || 0,
              // 待评价是「已核销」订单的附加标记，不改变订单自身状态
              canReview: order.status === 'completed' && !reviewed[order.id],
              pickupCodeText: isPending ? codeText(order.pickupCode) : '',
              itemText: (order.items || [])
                .map(function (it) {
                  return it.name + '×' + it.qty
                })
                .join('、')
            })
          })

        self.setData({
          allOrders: allOrders,
          counts: counts,
          loaded: true,
          loading: false
        })
        self.applyFilter(true)
        if (keepList) return null
        return null
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  /** 按当前状态筛选并做本地分批；默认筛选「全部」时待取餐优先展示 */
  applyFilter(resetLimit) {
    const filter = this.data.filter
    const all = this.data.allOrders || []
    const pendingAll = all.filter(function (o) {
      return o.status === 'reserved'
    })
    const historyAll = all.filter(function (o) {
      return o.status !== 'reserved'
    })
    const pendingOrders = filter === 'all' || filter === 'reserved' ? pendingAll : []
    let historyFiltered = []
    if (filter === 'all') historyFiltered = historyAll
    else if (filter === 'completed') {
      historyFiltered = historyAll.filter(function (o) {
        return o.status === 'completed'
      })
    } else if (filter === 'cancelled') {
      historyFiltered = historyAll.filter(function (o) {
        return o.status === 'cancelled'
      })
    }
    const limit = resetLimit ? PAGE_SIZE : this.data.historyLimit || PAGE_SIZE
    const historyOrders = historyFiltered.slice(0, limit)
    this.setData({
      pendingOrders: pendingOrders,
      historyOrders: historyOrders,
      historyTotal: historyFiltered.length,
      historyLimit: limit,
      historyRemaining: Math.max(0, historyFiltered.length - historyOrders.length),
      hasMoreHistory: historyFiltered.length > historyOrders.length
    })
  },

  onPickFilter(e) {
    const key = e.currentTarget.dataset.key
    if (!key || key === this.data.filter) return
    this.setData({ filter: key })
    this.applyFilter(true)
  },

  onResetFilter() {
    this.setData({ filter: 'all' })
    this.applyFilter(true)
  },

  onLoadMore() {
    if (!this.data.hasMoreHistory) return
    this.setData({ historyLimit: (this.data.historyLimit || PAGE_SIZE) + PAGE_SIZE })
    this.applyFilter(false)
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

  /** 取消订单：请求完成前锁定同一订单，避免重复点击触发多次取消 */
  onCancel(e) {
    const self = this
    const id = e.currentTarget.dataset.id
    if (!id || this._cancelBusy || this.data.cancellingId) return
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
        self.setData({ cancellingId: id })
        services
          .cancelOrder(id)
          .then(function () {
            wx.showToast({ title: '已取消', icon: 'success' })
            // 取消成功后重新读取订单，保证列表与详情状态一致
            return self.load()
          })
          .catch(function (err) {
            wx.showToast({ title: err.message || '取消失败', icon: 'none' })
          })
          .then(function () {
            self._cancelBusy = false
            self.setData({ cancellingId: '' })
          })
      },
      fail: function () {
        self._cancelBusy = false
      }
    })
  }
})
