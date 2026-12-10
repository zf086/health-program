const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

const STATUS_TEXT = { reserved: '待取餐', completed: '已完成', cancelled: '已取消' }

/**
 * 从扫码结果里解析取餐码
 *
 * 兼容三种形式：
 * 1. 纯 6 位数字：123456
 * 2. 带前缀：PICKUP:123456
 * 3. 带查询参数的链接：https://x.cn/p?code=123456
 * 取不到 6 位数字时返回空串，由调用方提示用户手动输入。
 */
function parsePickupCode(raw) {
  const text = String(raw || '').trim()
  if (!text) return ''
  if (/^\d{6}$/.test(text)) return text
  const matched = text.match(/(\d{6})/)
  return matched ? matched[1] : ''
}

Page({
  data: {
    code: '',
    order: null,
    statusText: '',
    itemText: '',
    createdText: '',
    recent: [],
    loading: true,
    scanning: false,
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

  /** 扫码：需要相机权限，用户在隐私保护指引中同意过摄像头用途 */
  onScan() {
    const self = this
    if (this.data.scanning) return
    this.setData({ scanning: true })
    wx.scanCode({
      onlyFromCamera: false,
      scanType: ['qrCode', 'barCode'],
      success: function (res) {
        self.setData({ scanning: false })
        const code = parsePickupCode(res.result)
        if (!code) {
          wx.showModal({
            title: '无法识别',
            content: '二维码内容不是有效的取餐码，请让职工在小程序「我的订单」中打开取餐码页面，或手动输入 6 位数字。',
            showCancel: false
          })
          return
        }
        self.setData({ code: code })
        self.query(code)
      },
      fail: function (err) {
        self.setData({ scanning: false })
        const msg = String((err && err.errMsg) || '')
        if (msg.indexOf('cancel') >= 0) return
        // 相机权限被拒绝或设备不可用时，退回手动输入，不能卡死核销流程
        wx.showModal({
          title: '无法打开相机',
          content: '请检查微信的相机权限（我 - 设置 - 隐私 - 相机），或直接在下方手动输入取餐码。',
          showCancel: false
        })
      }
    })
  },

  onQuery() {
    this.query(this.data.code.trim())
  },

  query(code) {
    const self = this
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
        const recent = self.data.recent.slice()
        recent.unshift({
          code: order.pickupCode,
          mealLabel: order.mealLabel,
          itemText: order.items
            .map(function (item) {
              return item.name + '×' + item.qty
            })
            .join('、'),
          time: dateUtil.formatDateTime(order.verifiedAt || Date.now())
        })
        self.setData({
          order: order,
          statusText: STATUS_TEXT[order.status] || order.status,
          recent: recent.slice(0, 5),
          verifying: false
        })
      })
      .catch(function (err) {
        self.setData({ verifying: false })
        wx.showToast({ title: err.message || '核销失败', icon: 'none' })
      })
  },

  /** 清空输入，方便连续核销 */
  onReset() {
    this.setData({ code: '', order: null, statusText: '', itemText: '', createdText: '' })
  }
})
