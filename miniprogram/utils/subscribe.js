/**
 * 订阅消息
 *
 * 小程序的一次性订阅消息规则：
 * 1. 必须由用户点击行为触发（不能自动弹），所以只能在「提交订餐」这类按钮回调里调用；
 * 2. 用户同意一次，只能下发一条消息，用完后需要再次授权；
 * 3. 模板 ID 需要在「微信公众平台 - 订阅消息」里申请，审核通过后填到 config.js。
 *
 * 未配置模板 ID 时，这里会静默跳过，不影响主流程（本地演示不需要模板）。
 */

const config = require('../config.js')

const TEMPLATES = {
  orderReminder: config.SUBSCRIBE_TEMPLATE_ID || ''
}

function isEnabled(key) {
  return !!TEMPLATES[key]
}

/**
 * 请求订阅授权
 * @returns {Promise<{ok:boolean, reason:string}>} 不 reject，避免打断订餐主流程
 */
function request(key) {
  return new Promise(function (resolve) {
    const tmplId = TEMPLATES[key]
    if (!tmplId) {
      resolve({ ok: false, reason: 'template-not-configured' })
      return
    }
    if (!wx.requestSubscribeMessage) {
      resolve({ ok: false, reason: 'api-unsupported' })
      return
    }
    wx.requestSubscribeMessage({
      tmplIds: [tmplId],
      success: function (res) {
        resolve({ ok: res[tmplId] === 'accept', reason: res[tmplId] || 'unknown' })
      },
      fail: function (err) {
        resolve({ ok: false, reason: (err && err.errMsg) || 'request-failed' })
      }
    })
  })
}

module.exports = {
  TEMPLATES,
  isEnabled,
  request
}
