const services = require('../../services/index.js')

/**
 * 演示登录页
 *
 * 正式环境应使用 wx.login 获取 code，由云函数用 code 换取 openid 建立会话，
 * 角色（职工/管理员）也必须由服务端根据用户表判定，不能由前端选择。
 * 这里为了不依赖云环境，直接用"选择角色"模拟登录，便于演示与答辩。
 */
Page({
  data: {
    name: '',
    loading: false
  },

  onInput(e) {
    this.setData({ name: e.detail.value })
  },

  onLoginStaff() {
    this.login('staff')
  },

  onLoginAdmin() {
    this.login('admin')
  },

  login(role) {
    const self = this
    if (this.data.loading) return
    this.setData({ loading: true })
    services
      .login(role, this.data.name)
      .then(function (user) {
        const app = getApp()
        if (app && app.globalData) app.globalData.user = user
        wx.showToast({ title: '登录成功', icon: 'success' })
        setTimeout(function () {
          self.setData({ loading: false })
          const pages = getCurrentPages()
          if (pages.length > 1) {
            wx.navigateBack()
          } else {
            wx.switchTab({ url: '/pages/mine/mine' })
          }
        }, 500)
      })
      .catch(function (err) {
        self.setData({ loading: false })
        wx.showToast({ title: err.message || '登录失败', icon: 'none' })
      })
  }
})
