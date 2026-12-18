const services = require('../../services/index.js')
const dishUtil = require('../../utils/dish.js')

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'noImage', label: '待补实拍' },
  { key: 'disabled', label: '已停用' }
]

Page({
  data: {
    dishes: [],
    all: [],
    filters: FILTERS,
    filter: 'all',
    keyword: '',
    counts: { total: 0, noImage: 0, disabled: 0 },
    loading: true,
    error: ''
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
        if (!user || user.role !== 'admin') {
          throw new Error('仅食堂管理员可维护菜品库')
        }
        return services.getDishes()
      })
      .then(function (list) {
        const dishes = dishUtil.decorateList(list)
        self.setData({
          all: dishes,
          counts: {
            total: dishes.length,
            // 待补实拍：尚未上传真实菜品照片的菜品（hasImage 仍只表示是否上传过实拍图）
            noImage: dishes.filter(function (d) {
              return !d.hasImage
            }).length,
            disabled: dishes.filter(function (d) {
              return d.enabled === false
            }).length
          },
          loading: false
        })
        self.applyFilter()
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  applyFilter() {
    const keyword = this.data.keyword.trim()
    const filter = this.data.filter
    const list = this.data.all.filter(function (dish) {
      if (filter === 'noImage' && dish.hasImage) return false
      if (filter === 'disabled' && dish.enabled !== false) return false
      if (!keyword) return true
      return (
        dish.name.indexOf(keyword) >= 0 ||
        dish.category.indexOf(keyword) >= 0 ||
        dish.portion.indexOf(keyword) >= 0
      )
    })
    this.setData({ dishes: list })
  },

  /** 图片加载失败逐级降级：实拍图 → 本地写实图（示意图）→ 分类插画 */
  onImageError(e) {
    const id = e.currentTarget.dataset.id
    const all = this.data.all.map(function (dish) {
      return dish.id === id ? dishUtil.degradeImage(dish) : dish
    })
    const dishes = this.data.dishes.map(function (dish) {
      const updated = all.find(function (d) {
        return d.id === dish.id
      })
      return updated || dish
    })
    this.setData({ all: all, dishes: dishes })
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value }, this.applyFilter.bind(this))
  },

  onPickFilter(e) {
    this.setData({ filter: e.currentTarget.dataset.key }, this.applyFilter.bind(this))
  },

  onResetFilter() {
    this.setData({ keyword: '', filter: 'all' }, this.applyFilter.bind(this))
  },

  onAdd() {
    wx.navigateTo({ url: '/pages/admin-dish-edit/admin-dish-edit' })
  },

  onEdit(e) {
    wx.navigateTo({ url: '/pages/admin-dish-edit/admin-dish-edit?id=' + e.currentTarget.dataset.id })
  },

  /** 停用而不是删除：历史菜谱与订单快照仍引用该菜品 */
  onToggle(e) {
    const self = this
    const id = e.currentTarget.dataset.id
    const dish = this.data.all.find(function (d) {
      return d.id === id
    })
    if (!dish) return
    // 目标是「切换」：当前已停用则恢复，否则停用
    const nextEnabled = dish.enabled === false
    wx.showModal({
      title: nextEnabled ? '恢复启用' : '停用菜品',
      content: nextEnabled
        ? '恢复后该菜品会重新出现在「发布菜谱」的可选列表里。'
        : '停用后不会出现在「发布菜谱」的可选列表，历史菜谱与统计不受影响。',
      success: function (res) {
        if (!res.confirm) return
        services
          .setDishEnabled(id, nextEnabled)
          .then(function () {
            wx.showToast({ title: nextEnabled ? '已启用' : '已停用', icon: 'success' })
            self.load()
          })
          .catch(function (err) {
            wx.showToast({ title: err.message || '操作失败', icon: 'none' })
          })
      }
    })
  },

  onRetry() {
    this.load()
  }
})
