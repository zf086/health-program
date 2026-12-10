const services = require('../../services/index.js')
const nutrition = require('../../utils/nutrition.js')

const BAR_MAX_HEIGHT = 240 // rpx

Page({
  data: {
    loggedIn: false,
    loading: true,
    error: '',
    targets: null,
    profileText: '',
    today: null,
    compare: [],
    days: [],
    ratio: null,
    pending: null,
    maxKcal: 0
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    this.setData({ loading: true, error: '' })

    services
      .getCurrentUser()
      .then(function (user) {
        self.setData({ loggedIn: !!user })
        if (!user) {
          self.setData({ loading: false })
          return null
        }
        return Promise.all([
          services.getProfile(),
          services.getIntakeRange(7),
          services.getPendingIntake()
        ])
      })
      .then(function (res) {
        if (!res) return
        const profile = res[0]
        const days = res[1]
        const pending = res[2]
        const targets = nutrition.calcTargets(profile)
        const today = days[days.length - 1]

        const maxKcal = Math.max.apply(
          null,
          days.map(function (d) { return d.kcal }).concat([targets.kcal])
        )
        const list = days.map(function (d) {
          const percent = maxKcal ? Math.round((d.kcal / maxKcal) * 100) : 0
          return Object.assign({}, d, {
            barHeight: Math.max(4, Math.round((percent / 100) * BAR_MAX_HEIGHT)),
            isToday: d.date === today.date
          })
        })

        const compare = nutrition
          .compareIntake(today, targets)
          .map(function (item) {
            return Object.assign({}, item, {
              barClass:
                item.status === 'high'
                  ? 'progress-bar danger'
                  : item.status === 'low'
                  ? 'progress-bar warn'
                  : 'progress-bar'
            })
          })

        self.setData({
          targets: targets,
          profileText:
            nutrition.activityLabel(profile.activity) +
            ' · 基础代谢 ' +
            targets.bmr +
            ' kcal',
          today: today,
          compare: compare,
          days: list,
          ratio: nutrition.energyRatio(today),
          pending: pending,
          maxKcal: maxKcal,
          loading: false
        })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  onRetry() {
    this.load()
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  onGoProfile() {
    wx.navigateTo({ url: '/pages/profile/profile' })
  }
})
