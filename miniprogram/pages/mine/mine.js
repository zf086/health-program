const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')
const draft = require('../../utils/draft.js')

const ROLE_LABEL = { staff: '职工', admin: '食堂管理员' }
const MEAL_ORDER = [
  { type: 'breakfast', label: '早餐' },
  { type: 'lunch', label: '午餐' },
  { type: 'dinner', label: '晚餐' }
]
/** 管理员今日概览的缓存有效期：避免每次切回 tab 都重复请求云函数（60 秒内复用） */
const DASHBOARD_TTL = 60 * 1000

Page({
  data: {
    user: null,
    loggedIn: false,
    isAdmin: false,
    roleLabel: '',
    userInitial: '',
    loggingOut: false,
    switching: false,
    dashboard: null,
    dashboardLoading: false,
    dashboardError: '',
    tomorrowText: '',
    version: services.version,
    isCloud: services.isCloud,
    modeText: services.isCloud ? '云开发模式' : '本地演示数据'
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    services
      .getCurrentUser()
      .then(function (user) {
        const name = (user && user.name) || ''
        const isAdmin = !!user && user.role === 'admin'
        self.setData({
          user: user,
          loggedIn: !!user,
          isAdmin: isAdmin,
          roleLabel: user ? ROLE_LABEL[user.role] || user.role : '',
          userInitial: name ? name.charAt(0) : ''
        })
        if (isAdmin) {
          self.loadDashboard(user, false)
        } else {
          // 普通职工看不到管理员数据，也不触发管理员专属请求
          self._dashCache = null
          self.setData({ dashboard: null, dashboardError: '', dashboardLoading: false, tomorrowText: '' })
        }
      })
      .catch(function () {
        self._dashCache = null
        self.setData({ user: null, loggedIn: false, isAdmin: false, dashboard: null, dashboardError: '', tomorrowText: '' })
      })
  },

  /** 管理员今日概览：仅使用现有接口 getMenuStats(今日) 与 getMenus(明日)，失败时提供重试入口 */
  loadDashboard(user, force) {
    const self = this
    if (!user || user.role !== 'admin') return
    const today = dateUtil.today()
    const tomorrow = dateUtil.addDays(today, 1)
    const cacheKey = String(user.openid || user.name || 'admin') + '|' + today
    const now = Date.now()
    if (
      !force &&
      this._dashCache &&
      this._dashCache.key === cacheKey &&
      now - this._dashCache.ts < DASHBOARD_TTL
    ) {
      this.setData({
        dashboard: this._dashCache.dashboard,
        tomorrowText: this._dashCache.tomorrowText,
        dashboardLoading: false,
        dashboardError: ''
      })
      return
    }

    this.setData({ dashboardLoading: true, dashboardError: '' })
    Promise.all([
      services.getMenuStats(today),
      services.getMenus(tomorrow).catch(function () {
        return null
      })
    ])
      .then(function (res) {
        const stats = res[0] || {}
        const tomorrowMenus = res[1]
        const summary = stats.summary || {}
        const activeOrders = Number(summary.reserved) || 0
        const completedOrders = Number(summary.completed) || 0
        const pendingOrders = Number(summary.pending) || 0
        const verifyRate = activeOrders ? Math.round((completedOrders / activeOrders) * 100) : null
        const dashboard = {
          activeOrders: activeOrders,
          completedOrders: completedOrders,
          pendingOrders: pendingOrders,
          cancelledOrders: Number(summary.cancelled) || 0,
          verifyRate: verifyRate,
          verifyRateText: verifyRate == null ? '—' : verifyRate + '%'
        }
        let tomorrowText = ''
        if (tomorrowMenus) {
          const published = {}
          tomorrowMenus.forEach(function (m) {
            published[m.mealType] = true
          })
          const missing = MEAL_ORDER.filter(function (m) {
            return !published[m.type]
          }).map(function (m) {
            return m.label
          })
          tomorrowText =
            missing.length === 0
              ? '明日三餐菜谱已全部发布'
              : '明日待发布菜谱：' + missing.join('、')
        }
        self._dashCache = {
          key: cacheKey,
          ts: Date.now(),
          dashboard: dashboard,
          tomorrowText: tomorrowText
        }
        self.setData({
          dashboard: dashboard,
          tomorrowText: tomorrowText,
          dashboardLoading: false,
          dashboardError: ''
        })
      })
      .catch(function (err) {
        self.setData({
          dashboardLoading: false,
          dashboardError: err.message || '今日食堂概览加载失败，请稍后重试'
        })
      })
  },

  onRetryDashboard() {
    if (!this.data.isAdmin) return
    this.loadDashboard(this.data.user, true)
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  /** 订单已改为 tabBar 页面，必须用 switchTab 跳转 */
  onOrders() {
    wx.switchTab({ url: '/pages/orders/orders' })
  },

  onProfile() {
    wx.navigateTo({ url: '/pages/profile/profile' })
  },

  onPublish() {
    wx.navigateTo({ url: '/pages/admin-publish/admin-publish' })
  },

  onDishes() {
    wx.navigateTo({ url: '/pages/admin-dishes/admin-dishes' })
  },

  onVerify() {
    wx.navigateTo({ url: '/pages/admin-verify/admin-verify' })
  },

  onStats() {
    wx.navigateTo({ url: '/pages/admin-stats/admin-stats' })
  },

  /** 切换角色：需要退出当前账号，先二次确认，失败时给出明确反馈 */
  onSwitchRole() {
    const self = this
    if (this._authBusy || this.data.switching || this.data.loggingOut) return
    const user = this.data.user
    wx.showModal({
      title: '切换角色',
      content: '切换角色会退出当前账号并清除未提交的选餐草稿，确定继续吗？',
      confirmText: '切换',
      cancelText: '取消',
      success: function (res) {
        if (!res.confirm) return
        self._authBusy = true
        self.setData({ switching: true })
        services
          .logout()
          .then(function () {
            draft.clearOwner(user)
            self._authBusy = false
            self._dashCache = null
            self.setData({ switching: false, dashboard: null, tomorrowText: '' })
            wx.navigateTo({ url: '/pages/login/login' })
          })
          .catch(function (err) {
            self._authBusy = false
            self.setData({ switching: false })
            wx.showToast({ title: err.message || '切换失败，请稍后重试', icon: 'none' })
          })
      }
    })
  },

  /** 退出登录：二次确认 + 失败反馈 + 清理当前账号草稿与管理员概览数据 */
  onLogout() {
    const self = this
    if (this._authBusy || this.data.loggingOut || this.data.switching) return
    const user = this.data.user
    wx.showModal({
      title: '退出登录',
      content: '确定退出当前账号吗？',
      confirmText: '退出',
      cancelText: '取消',
      confirmColor: '#116550',
      success: function (res) {
        if (!res.confirm) return
        self._authBusy = true
        self.setData({ loggingOut: true })
        services
          .logout()
          .then(function () {
            // 清掉当前账号的选餐草稿，避免下一个账号登录后看到旧草稿
            draft.clearOwner(user)
            self._authBusy = false
            self._dashCache = null
            self.setData({
              loggingOut: false,
              dashboard: null,
              dashboardError: '',
              tomorrowText: ''
            })
            wx.showToast({ title: '已退出登录', icon: 'success' })
            self.load()
          })
          .catch(function (err) {
            self._authBusy = false
            self.setData({ loggingOut: false })
            wx.showToast({ title: err.message || '退出失败，请稍后重试', icon: 'none' })
          })
      },
      fail: function () {
        self._authBusy = false
      }
    })
  }
})
