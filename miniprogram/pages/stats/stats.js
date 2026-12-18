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
    targets: nutrition.placeholderTargets(),
    targetsReady: false,
    profileText: '',
    today: null,
    dateLabel: '',
    hasToday: false,
    compare: [],
    energyPercent: 0,
    energyBarPercent: 0,
    energyHigh: false,
    days: [],
    ratio: { protein: 0, fat: 0, carb: 0 },
    pending: { orderCount: 0, kcal: 0 },
    maxKcal: 0,
    chartTip: ''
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
        const profile = res[0] || {}
        const days = res[1] || []
        const pending = res[2] || { orderCount: 0, kcal: 0 }

        // 指标不完整时不套用默认体型估算参考量，避免误导
        const targetsReady = nutrition.hasValidMetrics(profile)
        const targets = targetsReady ? nutrition.calcTargets(profile) : nutrition.placeholderTargets()
        const today = days[days.length - 1] || {
          date: '',
          orderCount: 0,
          kcal: 0,
          protein: 0,
          fat: 0,
          carb: 0,
          sodium: 0
        }

        const targetKcal = targetsReady ? Number(targets.kcal) || 0 : 0
        const maxKcal = Math.max(
          1,
          days
            .map(function (d) {
              return Number(d.kcal) || 0
            })
            .concat([targetKcal])
            .reduce(function (max, value) {
              return Math.max(max, value)
            }, 0)
        )
        const list = days.map(function (d) {
          const kcal = Number(d.kcal) || 0
          const percent = maxKcal ? Math.round((kcal / maxKcal) * 100) : 0
          return Object.assign({}, d, {
            // 没有记录的日子不画柱，只显示「—」，避免 0 值被误解为极少摄入
            barHeight: kcal > 0 ? Math.max(10, Math.round((percent / 100) * BAR_MAX_HEIGHT)) : 0,
            valueText: kcal > 0 ? String(kcal) : '—',
            isToday: d.date === today.date
          })
        })

        // 只有真正有已核销订单且参考量可用时才展示营养对比，避免空数据被误读为「营养偏低」
        const hasToday = Number(today.orderCount) > 0
        const energyPercent =
          targetsReady && targetKcal ? Math.round((Number(today.kcal) / targetKcal) * 100) : 0
        const energyHigh = hasToday && targetsReady && today.kcal > targets.kcal

        // 单餐不与全天推荐量做「偏低 / 合适」判定：只提示占参考的比例，超过参考才提示偏高
        const compare =
          hasToday && targetsReady
            ? nutrition
                .compareIntake(today, targets)
                .filter(function (item) {
                  return item.key !== 'kcal'
                })
                .map(function (item) {
                  const high = item.status === 'high'
                  const isSodium = item.key === 'sodium'
                  let note = '占全天 ' + item.percent + '%'
                  if (high) note = isSodium ? '超出每日上限' : '高于每日参考'
                  else if (isSodium) note = '占每日上限 ' + item.percent + '%'
                  return Object.assign({}, item, {
                    high: high,
                    isSodium: isSodium,
                    note: note,
                    barClass: high ? 'progress-bar danger' : 'progress-bar'
                  })
                })
            : []

        let profileText = '参考量根据当前档案估算：' + nutrition.activityLabel(profile.activity)
        if (targetsReady) {
          profileText +=
            ' · 基础代谢 ' + targets.bmr + ' kcal · Mifflin-St Jeor 公式，请核对个人信息。'
        } else {
          profileText = '个人档案中的年龄、身高或体重不完整，暂无法估算每日参考量，请核对个人信息。'
        }
        const chartTip = targetsReady
          ? '柱高按近 7 天最大值与每日参考值（' + targets.kcal + ' kcal）中的较大者归一化；无记录日期不绘制柱体。'
          : '柱高按近 7 天最大值归一化；无记录日期不绘制柱体。'

        self.setData({
          targets: targets,
          targetsReady: targetsReady,
          profileText: profileText,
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
          chartTip: chartTip,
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
