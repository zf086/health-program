const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')
const dishUtil = require('../../utils/dish.js')

const MEAL_TYPES = [
  { type: 'breakfast', label: '早餐', deadline: '08:30' },
  { type: 'lunch', label: '午餐', deadline: '11:00' },
  { type: 'dinner', label: '晚餐', deadline: '17:30' }
]

function draftKeyOf(date, mealType) {
  return date + '|' + mealType
}

Page({
  data: {
    date: '',
    mealTypes: MEAL_TYPES,
    mealType: 'lunch',
    deadline: '11:00',
    maxCount: '80',
    dishes: [],
    selectedCount: 0,
    selectedText: '未选择菜品',
    hasDirty: false,
    draftRestored: false,
    loading: true,
    saving: false,
    error: ''
  },

  onLoad() {
    // 页面内草稿：按 日期|餐次 隔离，只保存在当前页面实例内，不写入服务器也不跨会话覆盖最新数据
    this._drafts = {}
    this._baseline = null
    this._dirty = false
    this._initialized = false
    this.setData({ date: dateUtil.addDays(dateUtil.today(), 1) })
  },

  onShow() {
    // 从菜品库返回时保留尚未发布的修改，不重新拉取覆盖
    if (this._initialized && this._dirty) return
    this.load()
  },

  load() {
    const self = this
    const key = draftKeyOf(this.data.date, this.data.mealType)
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
        const meal = MEAL_TYPES.find(function (m) {
          return m.type === self.data.mealType
        })
        const baseline = {
          dishIds: menu ? (menu.dishIds || []).slice() : [],
          deadline: menu ? menu.deadline : meal.deadline,
          maxCount: menu ? String(menu.maxCount) : '80'
        }

        // 站点内暂存的修改：只恢复表单字段，菜品仍以最新启用列表为准，避免旧草稿覆盖服务器数据
        const stashed = self._drafts && self._drafts[key]
        const restoreIds = stashed ? stashed.dishIds : baseline.dishIds
        const allowed = {}
        allDishes.forEach(function (d) {
          allowed[d.id] = true
        })
        const selectedIds = restoreIds.filter(function (id) {
          return allowed[id]
        })
        const selectedMap = {}
        selectedIds.forEach(function (id) {
          selectedMap[id] = true
        })
        const dishes = dishUtil.decorateList(allDishes).map(function (d) {
          return Object.assign({}, d, { selected: !!selectedMap[d.id] })
        })
        const deadline = stashed ? stashed.deadline : baseline.deadline
        const maxCount = stashed ? String(stashed.maxCount) : baseline.maxCount
        self._baseline = baseline
        self._initialized = true
        self._loadedKey = key
        self._dirty = self.isDirty(dishes, deadline, maxCount)
        self.setData({
          dishes: dishes,
          selectedCount: selectedIds.length,
          selectedText: self.selectionText(selectedIds.length),
          deadline: deadline,
          maxCount: maxCount,
          hasDirty: self._dirty,
          draftRestored: !!stashed && self._dirty,
          loading: false,
          error: ''
        })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败', hasDirty: false, draftRestored: false })
      })
  },

  selectionText(count) {
    return count ? '已选 ' + count + ' 道' : '未选择菜品'
  },

  selectedDishIds() {
    return (this.data.dishes || [])
      .filter(function (d) {
        return d.selected
      })
      .map(function (d) {
        return d.id
      })
  },

  isDirty(dishes, deadline, maxCount) {
    const baseline = this._baseline
    if (!baseline) return false
    const list = dishes || this.data.dishes
    const ids = list
      .filter(function (d) {
        return d.selected
      })
      .map(function (d) {
        return d.id
      })
      .slice()
      .sort()
    const baseIds = baseline.dishIds.slice().sort()
    const sameIds = ids.length === baseIds.length && ids.every(function (id, i) {
      return id === baseIds[i]
    })
    const valueDeadline = deadline != null ? deadline : this.data.deadline
    const valueMax = maxCount != null ? String(maxCount) : String(this.data.maxCount)
    return !sameIds || valueDeadline !== baseline.deadline || valueMax !== String(baseline.maxCount)
  },

  /** 更新未保存标记：与服务器基线比较，改回原样则视为没有修改 */
  markDirty(dishes) {
    const dirty = this.isDirty(dishes)
    this._dirty = dirty
    this.setData({
      hasDirty: dirty,
      draftRestored: dirty ? this.data.draftRestored : false
    })
  },

  /** 切换日期/餐次前暂存当前未发布的修改（按日期和餐次隔离） */
  stashDraft() {
    if (!this._loadedKey || !this._baseline) return
    if (this._dirty) {
      this._drafts[this._loadedKey] = {
        dishIds: this.selectedDishIds(),
        deadline: this.data.deadline,
        maxCount: this.data.maxCount
      }
      wx.showToast({ title: '已暂存未发布的修改', icon: 'none' })
    } else {
      delete this._drafts[this._loadedKey]
    }
  },

  switchTo(date, mealType) {
    this.stashDraft()
    this._dirty = false
    this.setData({
      date: date,
      mealType: mealType,
      hasDirty: false,
      draftRestored: false
    })
    this.load()
  },

  onDateChange(e) {
    const date = e.detail.value
    if (!date || date === this.data.date) return
    this.switchTo(date, this.data.mealType)
  },

  onPickMeal(e) {
    const type = e.currentTarget.dataset.type
    if (!type || type === this.data.mealType) return
    this.switchTo(this.data.date, type)
  },

  onGoDishes() {
    wx.navigateTo({ url: '/pages/admin-dishes/admin-dishes' })
  },

  onDeadlineChange(e) {
    this.setData({ deadline: e.detail.value })
    this.markDirty()
  },

  onMaxCountInput(e) {
    this.setData({ maxCount: e.detail.value })
    this.markDirty()
  },

  onToggleDish(e) {
    const id = e.currentTarget.dataset.id
    const dishes = this.data.dishes.map(function (d) {
      if (d.id !== id) return d
      return Object.assign({}, d, { selected: !d.selected })
    })
    const count = dishes.filter(function (d) {
      return d.selected
    }).length
    this.setData({
      dishes: dishes,
      selectedCount: count,
      selectedText: this.selectionText(count)
    })
    this.markDirty(dishes)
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
    const dishIds = this.selectedDishIds()
    if (!dishIds.length) {
      wx.showToast({ title: '请至少选择一道菜品', icon: 'none' })
      return
    }
    const maxCount = Number(this.data.maxCount)
    if (!Number.isFinite(maxCount) || maxCount < 1) {
      wx.showToast({ title: '预订名额上限需大于 0', icon: 'none' })
      return
    }
    if (this.data.saving) return
    this.setData({ saving: true })
    const key = draftKeyOf(this.data.date, this.data.mealType)
    services
      .publishMenu({
        date: this.data.date,
        mealType: this.data.mealType,
        dishIds: dishIds,
        deadline: this.data.deadline,
        maxCount: maxCount
      })
      .then(function () {
        if (self._drafts) delete self._drafts[key]
        self._dirty = false
        wx.showToast({ title: '已发布', icon: 'success' })
        self.setData({ saving: false, hasDirty: false, draftRestored: false })
        // 发布成功后以服务器最新数据为基线
        self.load()
      })
      .catch(function (err) {
        // 发布失败时保留当前填写与勾选内容
        self.setData({ saving: false })
        wx.showToast({ title: err.message || '发布失败', icon: 'none' })
      })
  }
})
