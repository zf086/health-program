const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

const STATUS_TEXT = { reserved: '待取餐', completed: '已完成', cancelled: '已取消' }

Page({
  data: {
    code: '',
    order: null,
    statusText: '',
    itemText: '',
    createdText: '',
    loading: true,
    querying: false,
    verifying: false,
    error: ''
  },

  onShow() {
    this.checkRole()
  },

  checkRole() {
    const self = this
    services
      .getCurrentUser()
      .then(function (user) {
        if (!user || user.role !== 'admin') {
          self.setData({ loading: false, error: '仅食堂管理员可核销' })
          return
        }
        self.setData({ loading: false, error: '' })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  onInput(e) {
    this.setData({ code: e.detail.value })
  },

  onQuery() {
    const self = this
    const code = this.data.code.trim()
    if (!code) {
      wx.showToast({ title: '请输入取餐码', icon: 'none' })
      return
    }
    if (this.data.querying) return
    this.setData({ querying: true, order: null })
    services
      .lookupOrder(code)
      .then(function (order) {
        self.setData({
          order: order,
          statusText: STATUS_TEXT[order.status] || order.status,
          itemText: order.items
            .map(function (item) {
              return item.name + '×' + item.qty
            })
            .join('、'),
          createdText: dateUtil.formatDateTime(order.createdAt),
          querying: false
        })
      })
      .catch(function (err) {
        self.setData({ querying: false, order: null })
        wx.showToast({ title: err.message || '查询失败', icon: 'none' })
      })
  },

  onVerify() {
    const self = this
    if (this.data.verifying) return
    this.setData({ verifying: true })
    services
      .verifyOrder(this.data.code.trim())
      .then(function (order) {
        wx.showToast({ title: '核销成功', icon: 'success' })
        self.setData({
          order: order,
          statusText: STATUS_TEXT[order.status] || order.status,
          verifying: false
        })
      })
      .catch(function (err) {
        self.setData({ verifying: false })
        wx.showToast({ title: err.message || '核销失败', icon: 'none' })
      })
  }
})
