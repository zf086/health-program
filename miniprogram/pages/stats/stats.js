const services = require('../../services/index.js')
const nutrition = require('../../utils/nutrition.js')
const dateUtil = require('../../utils/date.js')

const BAR_MAX_HEIGHT = 240 // rpx

function dateLabelOf(dateStr) {
  const parts = String(dateStr || '').split('-')
  if (parts.length < 3) return dateStr || ''
  return Number(parts[1]) + '月' + Number(parts[2]) + '日 · ' + dateUtil.weekday(dateStr)
}

Page({
  data: {
    loggedIn: false,
    loading: true,
    error: '',
    targets: null,
    profileComplete: false,
    profileText: '',
    today: null,
    dateLabel: '',
    hasToday: false,
    compare: [],
    energyPercent: 0,
    energyBarPercent: 0,
    energyHigh: false,
    days: [],
    ratio: null,
    pending: { orderCount: 0, kcal: 0 },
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
        const days = res[1] || []
        const pending = res[2] || { orderCount: 0, kcal: 0 }
        const targets = nutrition.calcTargets(profile)
        const today = days[days.length - 1] || {
          date: '',
          orderCount: 0,
          kcal: 0,
          protein: 0,
          fat: 0,
          carb: 0,
          sodium: 0
        }

        const maxKcal = Math.max.apply(
          null,
          days.map(function (d) {
            return d.kcal
          }).concat([targets.kcal])
        )
        const list = days.map(function (d) {
          const percent = maxKcal ? Math.round((d.kcal / maxKcal) * 100) : 0
          return Object.assign({}, d, {
            barHeight: d.kcal > 0 ? Math.max(10, Math.round((percent / 100) * BAR_MAX_HEIGHT)) : 4,
            isToday: d.date === today.date
          })
        })

        // 只有真正有已核销订单时才展示营养对比，避免空数据被误读为「营养偏低」
        const hasToday = Number(today.orderCount) > 0
        const energyPercent = targets.kcal ? Math.round((today.kcal / targets.kcal) * 100) : 0
        const energyHigh = hasToday && today.kcal > targets.kcal

        // 单餐不与全天推荐量做「偏低 / 合适」判定：只提示占全天参考的比例，超过参考才提示偏高
        const compare = hasToday
          ? nutrition
              .compareIntake(today, targets)
              .filter(function (item) {
                return item.key !== 'kcal'
              })
              .map(function (item) {
                const high = item.status === 'high'
                return Object.assign({}, item, {
                  high: high,
                  note: high
                    ? item.key === 'sodium'
                      ? '超出每日上限'
                      : '高于每日参考'
                    : '占全天 ' + item.percent + '%',
                  barClass: high ? 'progress-bar danger' : 'progress-bar'
                })
              })
          : []

        const profileComplete = !!(
          profile &&
          Number(profile.age) > 0 &&
          Number(profile.height) > 0 &&
          Number(profile.weight) > 0
        )

        self.setData({
          targets: targets,
          profileComplete: profileComplete,
          profileText: profileComplete
            ? '按个人档案估算：' + nutrition.activityLabel(profile.activity) + ' · 基础代谢 ' + targets.bmr + ' kcal · Mifflin-St Jeor 公式'
            : '尚未完善个人档案，当前参考值按默认体型估算，建议先完善档案',
          today: today,
          dateLabel: dateLabelOf(today.date),
          hasToday: hasToday,
          compare: compare,
          energyPercent: energyPercent,
          energyBarPercent: Math.max(0, Math.min(100, energyPercent)),
          energyHigh: energyHigh,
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
