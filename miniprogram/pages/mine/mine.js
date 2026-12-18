const services = require('../../services/index.js')
const draft = require('../../utils/draft.js')

const ROLE_LABEL = { staff: '职工', admin: '食堂管理员' }

Page({
  data: {
    user: null,
    loggedIn: false,
    isAdmin: false,
    roleLabel: '',
    userInitial: '',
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
        self.setData({
          user: user,
          loggedIn: !!user,
          isAdmin: !!user && user.role === 'admin',
          roleLabel: user ? ROLE_LABEL[user.role] || user.role : '',
          userInitial: name ? name.charAt(0) : ''
        })
      })
      .catch(function () {
        self.setData({ user: null, loggedIn: false, isAdmin: false })
      })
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

  onSwitchRole() {
    const user = this.data.user
    services.logout().then(function () {
      draft.clearOwner(user)
      wx.navigateTo({ url: '/pages/login/login' })
    })
  },

  onLogout() {
    const self = this
    const user = this.data.user
    services
      .logout()
      .then(function () {
        // 清掉当前账号的选餐草稿，避免下一个账号登录后看到旧草稿
        draft.clearOwner(user)
        wx.showToast({ title: '已退出登录', icon: 'success' })
        self.load()
      })
      .catch(function () {})
  }
})
