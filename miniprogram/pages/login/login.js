const services = require('../../services/index.js')
const draft = require('../../utils/draft.js')

/**
 * 登录页
 *
 * 两种模式行为不同：
 * - 本地演示模式（USE_CLOUD = false）：直接选择身份，方便演示与答辩，不需要真实授权；
 * - 云开发模式（USE_CLOUD = true）：一键登录，openid 由云函数上下文提供，
 *   角色由服务端按管理员白名单判定，前端不能自选（否则等于把权限交给用户）。
 */
Page({
  data: {
    name: '',
    isCloud: services.isCloud,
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

  onLoginCloud() {
    this.login(null)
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
        // 登录前以游客身份选好的菜，全部认领到当前账号
        draft.adoptGuest(user)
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
