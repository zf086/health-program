/**
 * 菜品视觉辅助
 *
 * 菜品数据本身只存营养与分类信息，视觉呈现（缩略图底色、兜底 emoji）在这里统一计算，
 * 页面不需要各自维护配色表；云开发模式下同样生效。
 *
 * 图片策略：
 * - 正式环境把菜品图片上传到云存储，把 fileID 写进 dishes.image，直接给 <image> 用；
 * - 没有图片或图片加载失败时，退化为「分类配色 + emoji」的色块，保证不会出现破图。
 *   这样即使不配置任何图片，界面也是完整的。
 */

/** 分类配色：底色浅、文字色深，保证对比度 */
const TONES = {
  主食: { bg: '#FFF3E0', fg: '#B4741A' },
  荤菜: { bg: '#FDECEC', fg: '#C0413A' },
  素菜: { bg: '#EAF6F4', fg: '#1E9C8A' },
  汤羹: { bg: '#EDF3FF', fg: '#3A6BC4' },
  水果: { bg: '#F3EEFF', fg: '#6B4FD8' },
  饮品: { bg: '#E8F7FB', fg: '#2A8FA8' },
  蛋奶: { bg: '#FFF7E0', fg: '#A9812B' }
}

const DEFAULT_TONE = { bg: '#F0F1F3', fg: '#5A6270' }

/** 分类兜底 emoji（菜品没配 emoji 时使用） */
const CATEGORY_EMOJI = {
  主食: '🍚',
  荤菜: '🍖',
  素菜: '🥬',
  汤羹: '🍲',
  水果: '🍎',
  饮品: '🥛',
  蛋奶: '🥚'
}

function toneOf(category) {
  return TONES[category] || DEFAULT_TONE
}

/** 给单个菜品补上视觉字段 */
function decorate(dish) {
  const d = dish || {}
  const tone = toneOf(d.category)
  return Object.assign({}, d, {
    emoji: d.emoji || CATEGORY_EMOJI[d.category] || '🍽',
    toneBg: tone.bg,
    toneFg: tone.fg,
    hasImage: !!d.image,
    // 云开发免费额度的云存储不可公开读，image 是 fileID 不能直接给 <image>，
    // 渲染统一用 imageSrc（云函数换好的临时链接）；本地演示模式没有 imageUrl，退回本地路径
    imageSrc: d.imageUrl || d.image || ''
  })
}

function decorateList(list) {
  return (list || []).map(decorate)
}

module.exports = {
  TONES,
  CATEGORY_EMOJI,
  toneOf,
  decorate,
  decorateList
}
