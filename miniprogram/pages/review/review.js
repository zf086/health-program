const services = require('../../services/index.js')
const reviewUtil = require('../../utils/review.js')
const dateUtil = require('../../utils/date.js')

Page({
  data: {
    orderId: '',
    order: null,
    dishText: '',
    rating: 0,
    stars: [],
    ratingText: '',
    tags: [],
    content: '',
    maxContent: reviewUtil.MAX_CONTENT,
    existing: null,
    existingText: '',
    loading: true,
    submitting: false,
    error: ''
  },

  onLoad(options) {
    this.setData({ orderId: (options && options.orderId) || '' })
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    if (!this.data.orderId) {
      this.setData({ loading: false, error: '订单信息不完整，请返回重新打开' })
      return
    }
    this.setData({ loading: true, error: '' })

    services
      .getOrder(this.data.orderId)
      .then(function (order) {
        return services.getOrderReview(self.data.orderId).then(function (review) {
          self.setData({
            order: order,
            dishText: order.items
              .map(function (item) {
                return item.name + '×' + item.qty
              })
              .join('、'),
            existing: review,
            existingText: review ? dateUtil.formatDateTime(review.createdAt) : '',
            rating: review ? review.rating : 0,
            stars: self.buildStars(review ? review.rating : 0),
            ratingText: review ? reviewUtil.ratingText(review.rating) : '',
            content: review ? review.content : '',
            tags: self.buildTags(review ? review.tags : []),
            loading: false
          })
        })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  buildStars(rating) {
    const list = []
    for (let i = 1; i <= 5; i++) {
      list.push({ value: i, active: i <= rating })
    }
    return list
  },

  buildTags(selected) {
    const picked = selected || []
    return reviewUtil.ALL_TAGS.map(function (name) {
      return {
        name: name,
        positive: reviewUtil.isPositive(name),
        selected: picked.indexOf(name) >= 0
      }
    })
  },

  onPickStar(e) {
    if (this.data.existing) return
    const rating = Number(e.currentTarget.dataset.value)
    this.setData({
      rating: rating,
      stars: this.buildStars(rating),
      ratingText: reviewUtil.ratingText(rating)
    })
  },

  onToggleTag(e) {
    if (this.data.existing) return
    const name = e.currentTarget.dataset.name
    const picked = this.data.tags.filter(function (t) {
      return t.selected
    })
    const isSelected = picked.some(function (t) {
      return t.name === name
    })
    if (!isSelected && picked.length >= reviewUtil.MAX_TAGS) {
      wx.showToast({ title: '最多选择 ' + reviewUtil.MAX_TAGS + ' 个标签', icon: 'none' })
      return
    }
    this.setData({
      tags: this.data.tags.map(function (t) {
        return t.name === name ? Object.assign({}, t, { selected: !t.selected }) : t
      })
    })
  },

  onInput(e) {
    this.setData({ content: e.detail.value })
  },

  onSubmit() {
    const self = this
    if (this.data.existing || this.data.submitting) return
    if (!this.data.rating) {
      wx.showToast({ title: '请先选择星级', icon: 'none' })
      return
    }
    const tags = this.data.tags
      .filter(function (t) {
        return t.selected
      })
      .map(function (t) {
        return t.name
      })

    this.setData({ submitting: true })
    services
      .createReview({
        orderId: this.data.orderId,
        rating: this.data.rating,
        tags: tags,
        content: this.data.content
      })
      .then(function () {
        wx.showToast({ title: '感谢反馈', icon: 'success' })
        setTimeout(function () {
          self.setData({ submitting: false })
          wx.navigateBack()
        }, 600)
      })
      .catch(function (err) {
        self.setData({ submitting: false })
        wx.showToast({ title: err.message || '提交失败', icon: 'none' })
      })
  },

  onRetry() {
    this.load()
  }
})
