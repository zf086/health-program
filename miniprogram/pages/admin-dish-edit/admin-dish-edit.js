const services = require('../../services/index.js')
const imageUtil = require('../../utils/image.js')
const dishUtil = require('../../utils/dish.js')

function emptyForm() {
  return {
    id: '',
    name: '',
    category: '主食',
    portion: '',
    kcal: '',
    protein: '',
    fat: '',
    carb: '',
    sodium: '',
    image: '',
    imageSrc: '',
    enabled: true
  }
}

Page({
  data: {
    id: '',
    isNew: true,
    form: emptyForm(),
    categories: services.CATEGORIES,
    categoryIndex: 0,
    allergens: [],
    imageText: '',
    fallbackPreview: '',
    fallbackLabel: '',
    fallbackIsFood: false,
    previewBroken: false,
    loading: true,
    uploading: false,
    saving: false,
    error: ''
  },

  /** 计算「未上传实拍图时列表展示什么」的预览：写实示意图或分类插画 */
  refreshFallback(form) {
    const preview = dishUtil.decorate({
      id: form.id || '',
      name: form.name,
      category: form.category,
      image: ''
    })
    const patch = {
      fallbackPreview: preview.imageSrc,
      fallbackLabel: preview.imageKindLabel,
      fallbackIsFood: preview.imageKind === 'food'
    }
    if (this.data.previewBroken && this.data.form.image) {
      patch['form.imageSrc'] = preview.imageSrc
    }
    this.setData(patch)
  },

  onLoad(options) {
    const id = (options && options.id) || ''
    this.setData({ id: id, isNew: !id })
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
        const dish = self.data.id
          ? list.find(function (d) {
              return d.id === self.data.id
            })
          : null
        if (self.data.id && !dish) throw new Error('菜品不存在')

        const form = dish
          ? {
              id: dish.id,
              name: dish.name,
              category: dish.category,
              portion: dish.portion,
              kcal: String(dish.kcal),
              protein: String(dish.protein),
              fat: String(dish.fat),
              carb: String(dish.carb),
              sodium: String(dish.sodium),
              image: dish.image || '',
              imageSrc: dish.imageUrl || dish.image || '',
              enabled: dish.enabled !== false
            }
          : emptyForm()

        const selected = (dish && dish.allergens) || []
        self.setData({
          form: form,
          categoryIndex: Math.max(0, services.CATEGORIES.indexOf(form.category)),
          allergens: services.ALLERGEN_OPTIONS.map(function (name) {
            return { name: name, checked: selected.indexOf(name) >= 0 }
          }),
          imageText: '',
          previewBroken: false,
          loading: false
        })
        self.refreshFallback(form)
        wx.setNavigationBarTitle({ title: self.data.isNew ? '新增菜品' : '编辑菜品' })
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || '加载失败' })
      })
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    const value = e.detail.value
    const patch = {}
    patch['form.' + field] = value
    if (field === 'name') {
      const preview = dishUtil.decorate({
        id: this.data.id || '',
        name: value,
        category: this.data.form.category,
        image: ''
      })
      patch.fallbackPreview = preview.imageSrc
      patch.fallbackLabel = preview.imageKindLabel
      patch.fallbackIsFood = preview.imageKind === 'food'
      if (this.data.previewBroken && this.data.form.image) {
        patch['form.imageSrc'] = preview.imageSrc
      }
    }
    this.setData(patch)
  },

  onCategoryChange(e) {
    const index = Number(e.detail.value) || 0
    const category = services.CATEGORIES[index]
    this.setData({
      categoryIndex: index,
      'form.category': category
    })
    this.refreshFallback(Object.assign({}, this.data.form, { category: category }))
  },

  onToggleAllergen(e) {
    const name = e.currentTarget.dataset.name
    this.setData({
      allergens: this.data.allergens.map(function (item) {
        return item.name === name ? { name: item.name, checked: !item.checked } : item
      })
    })
  },

  /** 选图 → 压缩到 200KB 内 → 上传 → 回填路径 */
  onPickImage() {
    const self = this
    if (this.data.uploading) return
    imageUtil
      .choose()
      .then(function (path) {
        if (!path) return null
        self.setData({ uploading: true })
        return imageUtil.prepare(path).then(function (prepared) {
          if (prepared.over) {
            wx.showToast({ title: '图片偏大，可能影响加载速度', icon: 'none' })
          }
          return services.uploadImage(prepared.path).then(function (res) {
            self.setData({
              'form.image': res.fileID,
              'form.imageSrc': res.url || res.fileID,
              previewBroken: false,
              imageText: imageUtil.sizeText(prepared.size),
              uploading: false
            })
          })
        })
      })
      .catch(function (err) {
        self.setData({ uploading: false })
        wx.showToast({ title: err.message || '图片处理失败', icon: 'none' })
      })
  },

  onRemoveImage() {
    this.setData({ 'form.image': '', 'form.imageSrc': '', previewBroken: false, imageText: '' })
  },

  /** 实拍图预览加载失败（例如临时链接已过期）：预览退回本地兜底图，但不改动已上传的图片字段 */
  onPreviewError() {
    const form = this.data.form
    if (!form.image) return
    if (this.data.previewBroken) return
    const fallback = this.data.fallbackPreview
    if (!fallback || form.imageSrc === fallback) return
    this.setData({ 'form.imageSrc': fallback, previewBroken: true })
  },

  /** 兜底图本身加载失败时退回通用分类插画，避免破图或循环加载 */
  onFallbackError() {
    if (this.data.fallbackPreview === dishUtil.CATEGORY_ILLUSTRATION['素菜']) return
    this.setData({ fallbackPreview: dishUtil.CATEGORY_ILLUSTRATION['素菜'] })
  },

  onSave() {
    const self = this
    if (this.data.saving) return
    const form = this.data.form
    if (!String(form.name).trim()) {
      wx.showToast({ title: '请填写菜品名称', icon: 'none' })
      return
    }
    if (!(Number(form.kcal) > 0)) {
      wx.showToast({ title: '请填写热量（kcal）', icon: 'none' })
      return
    }

    const payload = {
      id: form.id || undefined,
      name: String(form.name).trim(),
      category: form.category,
      portion: String(form.portion).trim(),
      kcal: Number(form.kcal),
      protein: Number(form.protein) || 0,
      fat: Number(form.fat) || 0,
      carb: Number(form.carb) || 0,
      sodium: Number(form.sodium) || 0,
      image: form.image,
      // 没自定义 emoji 时按分类给默认值，保证列表兜底视觉一致
      emoji: dishUtil.CATEGORY_EMOJI[form.category] || '',
      enabled: form.enabled !== false,
      allergens: this.data.allergens
        .filter(function (item) {
          return item.checked
        })
        .map(function (item) {
          return item.name
        })
    }

    this.setData({ saving: true })
    services
      .saveDish(payload)
      .then(function () {
        wx.showToast({ title: '已保存', icon: 'success' })
        setTimeout(function () {
          self.setData({ saving: false })
          wx.navigateBack()
        }, 500)
      })
      .catch(function (err) {
        self.setData({ saving: false })
        wx.showToast({ title: err.message || '保存失败', icon: 'none' })
      })
  },

  onRetry() {
    this.load()
  }
})
