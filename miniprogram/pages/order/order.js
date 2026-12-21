const demoSpace = require('../../utils/demo-space.js')
const services = require('../../services/index.js')
const dateUtil = require('../../utils/date.js')
const nutrition = require('../../utils/nutrition.js')
const dishUtil = require('../../utils/dish.js')
const draft = require('../../utils/draft.js')
const subscribe = require('../../utils/subscribe.js')

const MAX_QTY = 3

function zeroSummary() {
  return { kcal: 0, protein: 0, fat: 0, carb: 0, sodium: 0 }
}

Page({
  data: {
    menuId: '',
    menu: null,
    items: [],
    summary: zeroSummary(),
    targets: null,
    compare: [],
    conflicts: [],
    conflictText: '',
    selectedCount: 0,
    myOrder: null,
    loggedIn: false,
    dateText: '',
    mealLabel: '',
    deadline: '',
    statusText: '',
    canSubmit: false,
    submitText: '确认提交订单',
    loading: true,
    submitting: false,
    error: '',
    missing: false
  },

  onLoad(options) {
    const id = options && options.menuId ? decodeURIComponent(options.menuId) : ''
    this.setData({ menuId: id })
  },

  onShow() {
    this.load()
  },

  /** 读取菜谱、当前用户、档案与草稿，合成确认页数据 */
  load() {
    const self = this
    this.setData({ loading: true, error: '', missing: false })

    let menuPromise
    if (this.data.menuId) {
      menuPromise = services.getMenu(this.data.menuId)
    } else {
      // 兼容直接打开本页：取今天的默认餐次
      menuPromise = services.getMenus(dateUtil.today()).then(function (menus) {
        const target = menus.find(function (m) {
          return m.mealType === dateUtil.defaultMealType()
        }) || menus[0]
        return target || null
      })
    }

    Promise.all([
      services.getCurrentUser().catch(function () {
        return null
      }),
      services.getProfile().catch(function () {
        return null
      }),
      menuPromise,
      services.getMyOrders().catch(function () {
        return []
      })
    ])
      .then(function (res) {
        const user = res[0] || null
        const profile = res[1]
        const menu = res[2] || null
        const orders = res[3] || []
        self._user = user

        if (!menu) {
          self.setData({
            menu: null,
            items: [],
            loggedIn: !!user,
            missing: true,
            loading: false
          })
          return
        }

        const myOrder = orders.find(function (o) {
          return o.menuId === menu.id && o.status !== 'cancelled'
        }) || null
        const targets = profile ? nutrition.calcTargets(profile) : null
        const parts = String(menu.date).split('-')

        self.setData({
          menuId: menu.id,
          menu: menu,
          loggedIn: !!user,
          myOrder: myOrder,
          targets: targets,
          dateText: Number(parts[1]) + '月' + Number(parts[2]) + '日',
          mealLabel: menu.mealLabel,
          deadline: menu.deadline
        })
        self.applyDraft()
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  /** 按当前账号读取草稿并重算营养小计（登录返回后草稿会自动认领） */
  applyDraft() {
    const menu = this.data.menu
    if (!menu) return
    const dishMap = {}
    ;(menu.dishes || []).forEach(function (d) {
      dishMap[d.id] = d
    })

    const picked = draft.load(menu.id, this._user)
    const selected = []
    picked.forEach(function (item) {
      const dish = dishMap[item.dishId]
      if (!dish) return
      const qty = Math.max(1, Math.min(MAX_QTY, item.qty))
      selected.push(Object.assign(dishUtil.decorate(dish), { qty: qty }))
    })

    this.recalc(selected)
  },

  recalc(selected) {
    const menu = this.data.menu
    const summary = selected.length ? nutrition.sumNutrition(selected) : zeroSummary()
    const targets = this.data.targets
    const compare = targets
      ? nutrition
          .compareIntake(summary, targets)
          .filter(function (item) {
            return item.key !== 'kcal'
          })
          .map(function (item) {
            const high = item.status === 'high'
            const isSodium = item.key === 'sodium'
            let note = '占全天 ' + item.percent + '%'
            if (high) note = isSodium ? '超出上限' : '高于全天参考'
            else if (isSodium) note = '占上限 ' + item.percent + '%'
            return Object.assign({}, item, {
              high: high,
              isSodium: isSodium,
              tone: high ? 'danger' : 'normal',
              note: note,
              barClass: high ? 'progress-bar danger' : 'progress-bar'
            })
          })
      : []
    const conflicts = selected
      .filter(function (d) {
        return d.conflict
      })
      .map(function (d) {
        return d.name + '（' + d.conflictText + '）'
      })
    const selectedCount = selected.reduce(function (sum, d) {
      return sum + d.qty
    }, 0)
    const items = selected.map(function (d) {
      return {
        id: d.id,
        name: d.name,
        qty: d.qty,
        portion: d.portion,
        kcal: d.kcal,
        subtotalKcal: Math.round(Number(d.kcal || 0) * d.qty),
        imageSrc: d.imageSrc,
        fallbackSrc: d.fallbackSrc,
        imageKind: d.imageKind,
        uploadSrc: d.uploadSrc,
        foodSrc: d.foodSrc,
        illustrationSrc: d.illustrationSrc
      }
    })

    const myOrder = this.data.myOrder
    const closed = !!menu.closed
    const soldOut = !!menu.soldOut
    const statusText = myOrder ? '已预订' : closed ? '已截止' : soldOut ? '已订满' : '可预订'
    const canSubmit = !this.data.submitting && !!this.data.loggedIn && !myOrder && !closed && !soldOut && selectedCount > 0
    let submitText = '确认提交订单'
    if (this.data.submitting) submitText = '提交中…'
    else if (myOrder) submitText = '该餐次已预订'
    else if (closed) submitText = '已过订餐截止时间'
    else if (soldOut) submitText = '该餐次已订满'
    else if (!selectedCount) submitText = '还没有选菜'
    else if (!this.data.loggedIn) submitText = '登录后提交订单'
    else submitText = '确认提交订单（' + selectedCount + ' 份）'

    this.setData({
      items: items,
      summary: summary,
      compare: compare,
      conflicts: conflicts,
      conflictText: conflicts.join('、'),
      selectedCount: selectedCount,
      statusText: statusText,
      canSubmit: canSubmit,
      submitText: submitText,
      loading: false,
      error: ''
    })
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  onViewOrder() {
    if (!this.data.myOrder) return
    wx.navigateTo({ url: '/pages/order-detail/order-detail?id=' + this.data.myOrder.id })
  },

  onBackToCanteen() {
    const pages = getCurrentPages()
    if (pages.length > 1) {
      wx.navigateBack()
    } else {
      wx.switchTab({ url: '/pages/index/index' })
    }
  },

  /** 修改菜品：回到食堂首页并保持当前日期、餐次与已选数量（草稿按 menuId 保存） */
  onEditItems() {
    const menu = this.data.menu
    if (menu) {
      try {
        wx.setStorageSync(demoSpace + 'canteen_home_focus', { date: menu.date, mealType: menu.mealType })
      } catch (err) {
        // 存储失败时退化为普通返回
      }
    }
    this.onBackToCanteen()
  },

  onGoProfile() {
    wx.navigateTo({ url: '/pages/profile/profile' })
  },

  /** 图片加载失败逐级降级：实拍图 → 本地写实图 → 分类插画 */
  onImageError(e) {
    const id = e.currentTarget.dataset.id
    const items = this.data.items.map(function (item) {
      return item.id === id ? dishUtil.degradeImage(item) : item
    })
    this.setData({ items: items })
  },

  onRetry() {
    this.load()
  },

  onSubmit() {
    const self = this
    const d = this.data
    // 防重复提交：实例锁 + data 标记双重保护
    if (this._locked || d.submitting) return
    const menu = d.menu
    if (!menu) return
    if (d.myOrder) {
      wx.showToast({ title: '该餐次已预订', icon: 'none' })
      return
    }
    if (menu.closed) {
      wx.showToast({ title: '该餐次已过订餐截止时间', icon: 'none' })
      return
    }
    if (menu.soldOut) {
      wx.showToast({ title: '该餐次已订满', icon: 'none' })
      return
    }
    if (!d.selectedCount) {
      wx.showToast({ title: '请先回食堂选择菜品', icon: 'none' })
      return
    }
    if (!d.loggedIn) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      this.onGoLogin()
      return
    }

    const items = d.items.map(function (item) {
      return { dishId: item.id, qty: item.qty }
    })

    this._locked = true
    this.setData({ submitting: true, canSubmit: false, submitText: '提交中…' })

    // 订阅授权必须在用户点击的同步链路里调用，放在下单请求之前；未配置或拒绝都不影响下单
    subscribe
      .request('orderReminder')
      .catch(function () {
        return null
      })
      .then(function () {
        return services.createOrder({ menuId: menu.id, items: items })
      })
      .then(function (order) {
        draft.remove(menu.id)
        wx.showToast({ title: '订餐成功', icon: 'success' })
        setTimeout(function () {
          self._locked = false
          self.setData({ submitting: false })
          wx.redirectTo({ url: '/pages/order-detail/order-detail?id=' + order.id })
        }, 600)
      })
      .catch(function (err) {
        self._locked = false
        self.setData({ submitting: false })
        wx.showToast({ title: err.message || '提交失败', icon: 'none' })
        self.load()
      })
  }
})
