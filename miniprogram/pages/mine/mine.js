const services = require('../../services/index.js')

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

  onOrders() {
    wx.navigateTo({ url: '/pages/orders/orders' })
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
    services.logout().then(function () {
      wx.navigateTo({ url: '/pages/login/login' })
    })
  },

  onLogout() {
    services
      .logout()
      .then(function () {
        wx.showToast({ title: '已退出登录', icon: 'success' })
      })
      .catch(function () {})
  }
})
