const config = require('./config.js')
const services = require('./services/index.js')

App({
  globalData: {
    user: null,
    profile: null
  },

  onLaunch() {
    if (config.USE_CLOUD) {
      if (!wx.cloud) {
        wx.showModal({
          title: '提示',
          content: '当前基础库不支持云开发，请把 config.USE_CLOUD 改回 false 使用本地演示数据',
          showCancel: false
        })
        return
      }
      wx.cloud.init({ env: config.CLOUD_ENV || undefined, traceUser: true })
    }

    const app = this
    services
      .ensureSeed()
      .then(function () {
        return services.getCurrentUser()
      })
      .then(function (user) {
        app.globalData.user = user
      })
      .catch(function (err) {
        console.warn('[services] 初始化失败：', err)
      })
  }
})
