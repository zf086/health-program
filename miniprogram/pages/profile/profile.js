const services = require('../../services/index.js')
const nutrition = require('../../utils/nutrition.js')
const seed = require('../../services/seed.js')

const EMPTY_ERRORS = { age: '', height: '', weight: '' }

function inputText(value) {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? String(value) : ''
}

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
    targets: nutrition.placeholderTargets(),
    targetsReady: false,
    fieldErrors: EMPTY_ERRORS,
    saved: false,
    saving: false,
    loading: true,
    errorType: '',
    error: '',
    backText: '返回'
  },

  /** WXML 不支持调用方法，所以把选中态提前算好 */
  buildAllergenOptions(selected) {
    return seed.ALLERGEN_OPTIONS.map(function (name) {
      return { name: name, active: selected.indexOf(name) >= 0 }
    })
  },

  /** 按当前表单重算参考量：字段为空或不合法时显示「—」，不跳回默认体型 */
  targetsOf(form) {
    const result = nutrition.calcTargetsStrict(form)
    return { targets: result.targets, targetsReady: result.valid }
  },

  onShow() {
    this.load()
  },

  load() {
    const self = this
    this.setData({ loading: true, error: '', errorType: '' })

    services
      .getCurrentUser()
      .then(function (user) {
        if (!user) {
          self.setData({
            loading: false,
            errorType: 'login',
            error: '登录后才能查看和修改个人档案'
          })
          return null
        }
        return services.getProfile().then(function (profile) {
          self.applyProfile(profile || {})
        })
      })
      .catch(function (err) {
        self.setData({
          loading: false,
          errorType: 'network',
          error: err.message || '个人档案加载失败，请检查网络后重试'
        })
      })
  },

  applyProfile(profile) {
    const form = {
      name: profile.name || '',
      dept: profile.dept || '',
      gender: profile.gender === 'female' ? 'female' : 'male',
      age: inputText(profile.age),
      height: inputText(profile.height),
      weight: inputText(profile.weight),
      activity: profile.activity || 'light',
      allergens: (profile.allergens || []).slice()
    }
    const computed = this.targetsOf(form)
    this.setData({
      form: form,
      allergenOptions: this.buildAllergenOptions(form.allergens),
      targets: computed.targets,
      targetsReady: computed.targetsReady,
      fieldErrors: Object.assign({}, EMPTY_ERRORS),
      saved: false,
      loading: false,
      error: '',
      errorType: ''
    })
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    const form = Object.assign({}, this.data.form)
    form[field] = e.detail.value
    const patch = { form: form, saved: false }
    if (field === 'age' || field === 'height' || field === 'weight') {
      patch['fieldErrors.' + field] = ''
    }
    const computed = this.targetsOf(form)
    patch.targets = computed.targets
    patch.targetsReady = computed.targetsReady
    this.setData(patch)
  },

  onGender(e) {
    const form = Object.assign({}, this.data.form, { gender: e.currentTarget.dataset.gender })
    this.setData(Object.assign({ form: form, saved: false }, this.targetsOf(form)))
  },

  onActivity(e) {
    const form = Object.assign({}, this.data.form, { activity: e.currentTarget.dataset.key })
    this.setData(Object.assign({ form: form, saved: false }, this.targetsOf(form)))
  },

  onToggleAllergen(e) {
    const name = e.currentTarget.dataset.name
    const list = this.data.form.allergens.slice()
    const index = list.indexOf(name)
    if (index >= 0) list.splice(index, 1)
    else list.push(name)
    const form = Object.assign({}, this.data.form, { allergens: list })
    this.setData({
      form: form,
      allergenOptions: this.buildAllergenOptions(list),
      saved: false
    })
  },

  validate() {
    const f = this.data.form
    const errors = { age: '', height: '', weight: '' }
    const age = Number(f.age)
    const height = Number(f.height)
    const weight = Number(f.weight)
    if (!String(f.age).trim() || !Number.isFinite(age) || age < 10 || age > 100) {
      errors.age = '年龄需在 10~100 岁之间'
    }
    if (!String(f.height).trim() || !Number.isFinite(height) || height < 100 || height > 250) {
      errors.height = '身高需在 100~250 cm 之间'
    }
    if (!String(f.weight).trim() || !Number.isFinite(weight) || weight < 30 || weight > 200) {
      errors.weight = '体重需在 30~200 kg 之间'
    }
    const first = errors.age || errors.height || errors.weight
    return { ok: !first, errors: errors, message: first }
  },

  onSave() {
    const self = this
    if (this.data.saving) return
    const result = this.validate()
    if (!result.ok) {
      this.setData({ fieldErrors: result.errors, saved: false })
      wx.showToast({ title: result.message, icon: 'none' })
      return
    }
    this.setData({ saving: true, fieldErrors: Object.assign({}, EMPTY_ERRORS) })
    services
      .saveProfile(this.data.form)
      .then(function (profile) {
        wx.showToast({ title: '已保存', icon: 'success' })
        self.setData({ saving: false })
        if (profile) self.applyProfile(profile)
        self.setData({ saved: true })
      })
      .catch(function (err) {
        // 保存失败时保留已填写内容，只释放按钮并提示
        self.setData({ saving: false })
        wx.showToast({ title: err.message || '保存失败，已保留填写内容', icon: 'none' })
      })
  },

  onReload() {
    this.load()
  },

  onBack() {
    const pages = getCurrentPages()
    if (pages && pages.length > 1) {
      wx.navigateBack()
    } else {
      wx.switchTab({ url: '/pages/mine/mine' })
    }
  },

  onGoLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  }
})
