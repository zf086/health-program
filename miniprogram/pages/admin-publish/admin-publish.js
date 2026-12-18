const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')
const dishUtil = require('../../utils/dish.js')

const MEAL_TYPES = [
  { type: 'breakfast', label: '早餐', deadline: '08:30' },
  { type: 'lunch', label: '午餐', deadline: '11:00' },
  { type: 'dinner', label: '晚餐', deadline: '17:30' }
]

Page({
  data: {
    date: '',
    mealTypes: MEAL_TYPES,
    mealType: 'lunch',
    deadline: '11:00',
    maxCount: '80',
    dishes: [],
    selectedCount: 0,
    loading: true,
    saving: false,
    error: ''
  },

  onLoad() {
    this.setData({ date: dateUtil.addDays(dateUtil.today(), 1) })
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
          throw new Error('仅食堂管理员可发布菜谱')
        }
        return Promise.all([services.getDishes(), services.getMenus(self.data.date)])
      })
      .then(function (res) {
        const allDishes = res[0].filter(function (d) {
          return d.enabled !== false
        })
        const menus = res[1]
        const menu = menus.find(function (m) {
          return m.mealType === self.data.mealType
        })
        const selectedIds = menu ? menu.dishIds : []
        const dishes = dishUtil.decorateList(allDishes).map(function (d) {
          return Object.assign({}, d, { selected: selectedIds.indexOf(d.id) >= 0 })
        })
        const meal = MEAL_TYPES.find(function (m) {
          return m.type === self.data.mealType
        })
        self.setData({
          dishes: dishes,
          selectedCount: selectedIds.length,
          deadline: menu ? menu.deadline : meal.deadline,
          maxCount: menu ? String(menu.maxCount) : '80',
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

  onGoDishes() {
    wx.navigateTo({ url: '/pages/admin-dishes/admin-dishes' })
  },

  onPickMeal(e) {
    this.setData({ mealType: e.currentTarget.dataset.type }, this.load.bind(this))
  },

  onDeadlineChange(e) {
    this.setData({ deadline: e.detail.value })
  },

  onMaxCountInput(e) {
    this.setData({ maxCount: e.detail.value })
  },

  onToggleDish(e) {
    const id = e.currentTarget.dataset.id
    let count = 0
    const dishes = this.data.dishes.map(function (d) {
      if (d.id !== id) {
        if (d.selected) count++
        return d
      }
      const selected = !d.selected
      if (selected) count++
      return Object.assign({}, d, { selected: selected })
    })
    this.setData({ dishes: dishes, selectedCount: count })
  },

  /** 图片加载失败逐级降级：实拍图 → 本地写实图（示意图）→ 分类插画 */
  onImageError(e) {
    const id = e.currentTarget.dataset.id
    const dishes = this.data.dishes.map(function (dish) {
      return dish.id === id ? dishUtil.degradeImage(dish) : dish
    })
    this.setData({ dishes: dishes })
  },

  onRetry() {
    this.load()
  },

  onSubmit() {
    const self = this
    const dishIds = this.data.dishes
      .filter(function (d) {
        return d.selected
      })
      .map(function (d) {
        return d.id
      })
    if (!dishIds.length) {
      wx.showToast({ title: '请至少选择一道菜品', icon: 'none' })
      return
    }
    if (this.data.saving) return
    this.setData({ saving: true })
    services
      .publishMenu({
        date: this.data.date,
        mealType: this.data.mealType,
        dishIds: dishIds,
        deadline: this.data.deadline,
        maxCount: Number(this.data.maxCount) || 50
      })
      .then(function () {
        wx.showToast({ title: '已发布', icon: 'success' })
        self.setData({ saving: false })
      })
      .catch(function (err) {
        self.setData({ saving: false })
        wx.showToast({ title: err.message || '发布失败', icon: 'none' })
      })
  }
})
