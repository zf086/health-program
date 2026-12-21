const services = require('./services/index.js')

App({
  globalData: {
    user: null,
    profile: null
  },

  onLaunch() {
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
