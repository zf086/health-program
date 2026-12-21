const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

const STATUS_TEXT = { reserved: '待取餐', completed: '已核销', cancelled: '已取消' }

/** 取餐码必须是 6 位数字，始终按字符串处理以保留前导零 */
const CODE_RE = /^\d{6}$/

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
  if (CODE_RE.test(text)) return text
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
    verifiedText: '',
    recent: [],
    loading: true,
    scanning: false,
    querying: false,
    verifying: false,
    error: '',
    errorType: '',
    inputError: '',
    queryState: '',
    queryError: '',
    verifyError: ''
  },

  onShow() {
    this.checkRole()
  },

  checkRole() {
    const self = this
    this.setData({ loading: true, error: '', errorType: '' })
    services
      .getCurrentUser()
      .then(function (user) {
        if (!user || user.role !== 'admin') {
          self.setData({
            loading: false,
            errorType: 'auth',
            error: user ? '当前账号不是食堂管理员，无法使用核销功能' : '请先登录食堂管理员账号'
          })
          return
        }
        self.setData({ loading: false, error: '' })
      })
      .catch(function (err) {
        self.setData({
          loading: false,
          errorType: 'network',
          error: err.message || '管理员身份校验失败，请检查网络后重试'
        })
      })
  },

  onRecheck() {
    this.checkRole()
  },

  onRetry() {
    this.checkRole()
  },

  onBack() {
    const pages = getCurrentPages()
    if (pages && pages.length > 1) {
      wx.navigateBack()
    } else {
      wx.switchTab({ url: '/pages/mine/mine' })
    }
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  // 修改取餐码或清空时，之前查询的结果立即失效，包括还在返回途中的请求。
  invalidateLookup() {
    this._lookupId = (this._lookupId || 0) + 1
    this.setData({
      order: null, statusText: '', itemText: '', createdText: '', verifiedText: '',
      querying: false, queryState: '', queryError: '', inputError: '', verifyError: ''
    })
  },

  onInput(e) {
    if (this.data.verifying || this.data.scanning) return this.data.code
    // 只保留数字、最多 6 位；按字符串保存，保留前导零
    const cleaned = String((e.detail && e.detail.value) || '')
      .replace(/\D/g, '')
      .slice(0, 6)
    if (cleaned !== this.data.code) this.invalidateLookup()
    this.setData({ code: cleaned, inputError: '' })
    return cleaned
  },

  /** 扫码：需要相机权限，用户在隐私保护指引中同意过摄像头用途 */
  onScan() {
    const self = this
    if (this.data.scanning || this.data.verifying) return
    this.invalidateLookup()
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
        self.setData({ code: code, inputError: '' })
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
    this.query(this.data.code)
  },

  query(rawCode) {
    if (this.data.verifying || this.data.scanning) return
    const self = this
    const code = String(rawCode == null ? this.data.code : rawCode).trim()
    if (!code) {
      this.setData({ inputError: '请输入 6 位数字取餐码' })
      wx.showToast({ title: '请输入取餐码', icon: 'none' })
      return
    }
    if (!CODE_RE.test(code)) {
      this.setData({ inputError: '取餐码应为 6 位数字，请核对后重试' })
      wx.showToast({ title: '请输入 6 位数字取餐码', icon: 'none' })
      return
    }
    if (this.data.querying && this.data.code === code) return
    this.invalidateLookup()
    const lookupId = this._lookupId
    this.setData({ code: code, querying: true })
    services
      .lookupOrder(code)
      .then(function (order) {
        if (self._lookupId !== lookupId) return
        if (!order || String(order.pickupCode) !== code) {
          throw new Error('查询结果与取餐码不一致，请重新查询')
        }
        self.setData({
          code: String(order.pickupCode || code),
          order: order,
          statusText: STATUS_TEXT[order.status] || order.status,
          itemText: (order.items || [])
            .map(function (item) {
              return item.name + '×' + item.qty
            })
            .join('、'),
          createdText: dateUtil.formatDateTime(order.createdAt),
          verifiedText: order.verifiedAt ? dateUtil.formatDateTime(order.verifiedAt) : '',
          querying: false,
          queryState: 'found'
        })
      })
      .catch(function (err) {
        if (self._lookupId !== lookupId) return
        const message = String((err && err.message) || '')
        const notFound = /无效|不存在|未找到/.test(message)
        self.setData({
          querying: false,
          order: null,
          queryState: notFound ? 'notFound' : 'error',
          queryError: notFound
            ? '未找到该取餐码对应的订单，请核对取餐码后重试。'
            : message || '查询失败，请检查网络后重试'
        })
      })
  },

  onVerify() {
    const self = this
    if (this.data.verifying || this.data.scanning || this.data.querying) return
    const code = String(this.data.code || '').trim()
    if (!CODE_RE.test(code)) {
      this.setData({ inputError: '取餐码应为 6 位数字，请核对后重试' })
      wx.showToast({ title: '请输入 6 位数字取餐码', icon: 'none' })
      return
    }
    if (this.data.queryState !== 'found' || !this.data.order ||
        this.data.order.status !== 'reserved' || String(this.data.order.pickupCode) !== code) {
      wx.showToast({ title: '请先查询待取餐订单', icon: 'none' })
      return
    }
    this.setData({ verifying: true, verifyError: '' })
    services
      .verifyOrder(code)
      .then(function (order) {
        wx.showToast({ title: '核销成功', icon: 'success' })
        const recent = self.data.recent.slice()
        recent.unshift({
          code: String(order.pickupCode || code),
          mealLabel: order.mealLabel,
          itemText: (order.items || [])
            .map(function (item) {
              return item.name + '×' + item.qty
            })
            .join('、'),
          time: dateUtil.formatDateTime(order.verifiedAt || Date.now())
        })
        self.setData({
          order: order,
          statusText: STATUS_TEXT[order.status] || order.status,
          verifiedText: dateUtil.formatDateTime(order.verifiedAt || Date.now()),
          recent: recent.slice(0, 5),
          verifying: false,
          verifyError: '',
          queryState: 'found'
        })
      })
      .catch(function (err) {
        // 核销失败时保留当前查询结果，给出可继续操作的入口
        self.setData({ verifying: false, verifyError: err.message || '核销失败，请重试' })
        wx.showToast({ title: err.message || '核销失败', icon: 'none' })
      })
  },

  /** 清空输入，方便连续核销 */
  onReset() {
    if (this.data.verifying || this.data.scanning) return
    this.invalidateLookup()
    this.setData({ code: '' })
  }
})
