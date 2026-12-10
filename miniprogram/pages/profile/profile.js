const services = require('../../services/index.js')
const nutrition = require('../../utils/nutrition.js')
const seed = require('../../services/seed.js')

Page({
  data: {
    form: {
      name: '',
      dept: '',
      gender: 'male',
      age: '',
      height: '',
      weight: '',
      activity: 'light',
      allergens: []
    },
    activityLevels: nutrition.ACTIVITY_LEVELS,
    allergenOptions: [],
    targets: null,
    saving: false,
    loading: true
  },

  /** WXML 不支持调用方法，所以把选中态提前算好 */
  buildAllergenOptions(selected) {
    return seed.ALLERGEN_OPTIONS.map(function (name) {
      return { name: name, active: selected.indexOf(name) >= 0 }
    })
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    services
      .getProfile()
      .then(function (profile) {
        const form = {
          name: profile.name || '',
          dept: profile.dept || '',
          gender: profile.gender || 'male',
          age: String(profile.age || ''),
          height: String(profile.height || ''),
          weight: String(profile.weight || ''),
          activity: profile.activity || 'light',
          allergens: profile.allergens || []
        }
        self.setData({
          form: form,
          allergenOptions: self.buildAllergenOptions(form.allergens),
          targets: nutrition.calcTargets(form),
          loading: false
        })
      })
      .catch(function (err) {
        self.setData({ loading: false })
        wx.showToast({ title: err.message || '请先登录', icon: 'none' })
      })
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    const form = Object.assign({}, this.data.form)
    form[field] = e.detail.value
    this.setData({ form: form, targets: nutrition.calcTargets(form) })
  },

  onGender(e) {
    const form = Object.assign({}, this.data.form, { gender: e.currentTarget.dataset.gender })
    this.setData({ form: form, targets: nutrition.calcTargets(form) })
  },

  onActivity(e) {
    const form = Object.assign({}, this.data.form, { activity: e.currentTarget.dataset.key })
    this.setData({ form: form, targets: nutrition.calcTargets(form) })
  },

  onToggleAllergen(e) {
    const name = e.currentTarget.dataset.name
    const list = this.data.form.allergens.slice()
    const index = list.indexOf(name)
    if (index >= 0) list.splice(index, 1)
    else list.push(name)
    const form = Object.assign({}, this.data.form, { allergens: list })
    this.setData({ form: form, allergenOptions: this.buildAllergenOptions(list) })
  },

  validate() {
    const f = this.data.form
    const age = Number(f.age)
    const height = Number(f.height)
    const weight = Number(f.weight)
    if (!age || age < 10 || age > 100) return '年龄需在 10~100 之间'
    if (!height || height < 100 || height > 250) return '身高需在 100~250 cm 之间'
    if (!weight || weight < 30 || weight > 200) return '体重需在 30~200 kg 之间'
    return ''
  },

  onSave() {
    const self = this
    const message = this.validate()
    if (message) {
      wx.showToast({ title: message, icon: 'none' })
      return
    }
    if (this.data.saving) return
    this.setData({ saving: true })
    services
      .saveProfile(this.data.form)
      .then(function () {
        wx.showToast({ title: '已保存', icon: 'success' })
        self.setData({ saving: false })
      })
      .catch(function (err) {
        self.setData({ saving: false })
        wx.showToast({ title: err.message || '保存失败', icon: 'none' })
      })
  }
})
