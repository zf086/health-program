const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')

Page({
  data: {
    date: '',
    stats: null,
    summary: null,
    menus: [],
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
          menus: stats.menus,
          loading: false
        })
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
