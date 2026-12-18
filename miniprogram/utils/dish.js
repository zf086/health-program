/**
 * 菜品视觉辅助
 *
 * 菜品数据本身只存营养与分类信息，视觉呈现（缩略图底色、图片兜底）在这里统一计算，
 * 页面不需要各自维护映射表；云开发模式下同样生效。
 *
 * 图片来源优先级（写实菜品图版本）：
 * 1. 管理员上传的实拍图（d.image / d.imageUrl，云开发下为云存储 fileID + 临时链接）；
 * 2. 本地写实菜品图（/images/food/dXX.jpg，按 22 个标准菜名匹配，AI 生成的示意图）；
 * 3. 原分类插画（22 道预置菜品各有专属插画，其余按分类取通用插画）。
 *
 * 加载失败时用 degradeImage() 逐级降级（实拍图 → 写实示意图 → 插画兜底），
 * 已是插画时原样返回，保证不会无限触发 error 循环。
 * 本地图片路径只用于渲染，绝不回写数据库：保存菜品仍只提交 uploadImage 返回的 fileID。
 */

/** 分类配色：底色浅、文字色深，与全站自然色板一致 */
const TONES = {
  主食: { bg: '#F7EDDD', fg: '#9A6A2E' },
  荤菜: { bg: '#F8E5DE', fg: '#B0513C' },
  素菜: { bg: '#E8F1E5', fg: '#116550' },
  汤羹: { bg: '#E8EFF0', fg: '#3D6B73' },
  水果: { bg: '#F6EAD8', fg: '#A0662C' },
  饮品: { bg: '#EAF1EC', fg: '#3F7663' },
  蛋奶: { bg: '#FAF0DC', fg: '#9C7828' }
}

const DEFAULT_TONE = { bg: '#F1F4EF', fg: '#606F68' }

/** 分类兜底 emoji（保留字段：历史数据与「新增菜品」保存时仍会写入，界面不再展示） */
const CATEGORY_EMOJI = {
  主食: '🍚',
  荤菜: '🍖',
  素菜: '🥬',
  汤羹: '🍲',
  水果: '🍎',
  饮品: '🥛',
  蛋奶: '🥚'
}

/** 菜名 → 本地写实菜品图编号（22 道预置菜品，与 services/seed.js 的菜名一一对应） */
const FOOD_IMAGES = {
  '米饭': 'd01',
  '杂粮饭': 'd02',
  '馒头': 'd03',
  '鲜肉包子': 'd04',
  '小米粥': 'd05',
  '水煮鸡蛋': 'd06',
  '牛奶': 'd07',
  '豆浆': 'd08',
  '红烧肉': 'd09',
  '清蒸鲈鱼': 'd10',
  '香菇滑鸡': 'd11',
  '番茄炒蛋': 'd12',
  '麻婆豆腐': 'd13',
  '清炒时蔬': 'd14',
  '蒜蓉西兰花': 'd15',
  '凉拌黄瓜': 'd16',
  '紫菜蛋花汤': 'd17',
  '冬瓜排骨汤': 'd18',
  '苹果': 'd19',
  '香蕉': 'd20',
  '宫保鸡丁': 'd21',
  '虾仁滑蛋': 'd22'
}

/** 图片来源类型文案（管理员菜品库标记用） */
const IMAGE_KIND_LABEL = {
  photo: '实拍图',
  food: '示意图',
  illustration: '插画兜底'
}

/** 22 道预置菜品：每道一张专属插画（三级兜底） */
const PRESET_DISH_IDS = [
  'd01', 'd02', 'd03', 'd04', 'd05', 'd06', 'd07', 'd08', 'd09', 'd10', 'd11',
  'd12', 'd13', 'd14', 'd15', 'd16', 'd17', 'd18', 'd19', 'd20', 'd21', 'd22'
]

/** 管理员新增的菜品没有实拍图 / 写实图时，按分类使用通用插画 */
const CATEGORY_ILLUSTRATION = {
  主食: '/images/dishes/cat-staple.png',
  荤菜: '/images/dishes/cat-meat.png',
  素菜: '/images/dishes/cat-veg.png',
  汤羹: '/images/dishes/cat-soup.png',
  水果: '/images/dishes/cat-fruit.png',
  饮品: '/images/dishes/cat-drink.png',
  蛋奶: '/images/dishes/cat-dairy.png'
}

const DEFAULT_ILLUSTRATION = '/images/dishes/cat-veg.png'

function toneOf(category) {
  return TONES[category] || DEFAULT_TONE
}

/** 按菜名匹配本地写实菜品图；匹配不到返回空串 */
function getFoodImage(dish) {
  if (!dish || !dish.name) return ''
  const name = String(dish.name).trim()
  if (!Object.prototype.hasOwnProperty.call(FOOD_IMAGES, name)) return ''
  return '/images/food/' + FOOD_IMAGES[name] + '.jpg'
}

/** 本地原创插画路径（最终兜底） */
function illustrationOf(dish) {
  const d = dish || {}
  const id = String(d.id || '')
  if (PRESET_DISH_IDS.indexOf(id) >= 0) {
    return '/images/dishes/' + id + '.png'
  }
  return CATEGORY_ILLUSTRATION[d.category] || DEFAULT_ILLUSTRATION
}

/** 给单个菜品补上视觉字段 */
function decorate(dish) {
  const d = dish || {}
  const tone = toneOf(d.category)
  const uploadSrc = d.imageUrl || d.image || ''
  const foodSrc = getFoodImage(d)
  const illustrationSrc = illustrationOf(d)

  let imageSrc = illustrationSrc
  let fallbackSrc = illustrationSrc
  let imageKind = 'illustration'
  if (uploadSrc) {
    // 管理员上传了实拍图：优先渲染实拍图，失败后依次回退写实示意图 / 插画
    imageSrc = uploadSrc
    fallbackSrc = foodSrc || illustrationSrc
    imageKind = 'photo'
  } else if (foodSrc) {
    // 未上传实拍图：使用本地写实菜品图作为示意图，失败后回退插画
    imageSrc = foodSrc
    fallbackSrc = illustrationSrc
    imageKind = 'food'
  }

  return Object.assign({}, d, {
    emoji: d.emoji || CATEGORY_EMOJI[d.category] || '🍽',
    toneBg: tone.bg,
    toneFg: tone.fg,
    // hasImage 只表示「管理员是否上传过实拍图」，菜品库「未配图」筛选依赖它
    hasImage: !!d.image,
    imageKind: imageKind,
    imageKindLabel: IMAGE_KIND_LABEL[imageKind],
    uploadSrc: uploadSrc,
    foodSrc: foodSrc,
    illustrationSrc: illustrationSrc,
    fallbackSrc: fallbackSrc,
    // 云开发免费额度的云存储不可公开读，image 是 fileID 不能直接给 <image>，
    // 渲染统一用 imageSrc（云函数换好的临时链接）；本地演示模式退回本地路径
    imageSrc: imageSrc
  })
}

/**
 * 图片加载失败时逐级降级（image 的 binderror 调用）
 * 实拍图失败 → 写实示意图（有则用）→ 插画兜底；已是插画时原样返回，避免循环加载。
 */
function degradeImage(dish) {
  const d = dish || {}
  if (d.uploadSrc && d.imageSrc === d.uploadSrc) {
    const next = d.foodSrc || d.illustrationSrc
    const kind = d.foodSrc ? 'food' : 'illustration'
    return Object.assign({}, d, {
      imageSrc: next,
      fallbackSrc: d.illustrationSrc,
      imageKind: kind,
      imageKindLabel: IMAGE_KIND_LABEL[kind]
    })
  }
  if (d.foodSrc && d.imageSrc === d.foodSrc) {
    return Object.assign({}, d, {
      imageSrc: d.illustrationSrc,
      fallbackSrc: d.illustrationSrc,
      imageKind: 'illustration',
      imageKindLabel: IMAGE_KIND_LABEL.illustration
    })
  }
  return d
}

function decorateList(list) {
  return (list || []).map(decorate)
}

module.exports = {
  TONES,
  CATEGORY_EMOJI,
  FOOD_IMAGES,
  IMAGE_KIND_LABEL,
  PRESET_DISH_IDS,
  CATEGORY_ILLUSTRATION,
  toneOf,
  getFoodImage,
  illustrationOf,
  decorate,
  degradeImage,
  decorateList
}
