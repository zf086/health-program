const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

Page({
  data: {
    date: '',
    stats: null,
    summary: null,
    menus: [],
    review: null,
    loading: true,
    error: ''
  },

  onLoad() {
    this.setData({ date: dateUtil.today() })
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    this.setData({ loading: true, error: '' })
    services
      .getMenuStats(this.data.date)
      .then(function (stats) {
        self.setData({
          stats: stats,
          summary: stats.summary,
          menus: stats.menus
        })
        // 评价数据独立获取，失败不影响备餐统计
        return services
          .getReviewSummary(self.data.date)
          .catch(function () {
            return null
          })
      })
      .then(function (review) {
        self.setData({ review: review, loading: false })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  onDateChange(e) {
    this.setData({ date: e.detail.value }, this.load.bind(this))
  },

  onRetry() {
    this.load()
  }
})
