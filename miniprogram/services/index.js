/**
 * 数据服务统一出口
 *
 * 页面只依赖这里暴露的方法，不关心底层是本地 Mock 还是云开发。
 * 所有方法统一返回 Promise，同步抛出的错误会被转换成 rejected Promise，
 * 页面可以用 .catch() 统一处理。
 */

const config = require('../config.js')
const mock = require('./mock.js')
const cloud = require('./cloud.js')
const seed = require('./seed.js')

const adapter = config.USE_CLOUD ? cloud : mock

const METHODS = [
  'init',
  'ensureSeed',
  'login',
  'getCurrentUser',
  'logout',
  'getProfile',
  'saveProfile',
  'getDishes',
  'saveDish',
  'setDishEnabled',
  'rebuildCounters',
  'uploadImage',
  'getMenus',
  'getMenu',
  'createOrder',
  'getMyOrders',
  'getOrder',
  'cancelOrder',
  'verifyOrder',
  'lookupOrder',
  'createReview',
  'getOrderReview',
  'getMyReviews',
  'getReviewSummary',
  'getIntakeRange',
  'getPendingIntake',
  'publishMenu',
  'getMenuStats'
]

function wrap(name) {
  return function () {
    const args = arguments
    if (typeof adapter[name] !== 'function') {
      return Promise.reject(new Error('当前数据服务未实现：' + name))
    }
    try {
      return Promise.resolve(adapter[name].apply(adapter, args))
    } catch (err) {
      return Promise.reject(err)
    }
  }
}

const api = {
  isCloud: config.USE_CLOUD,
  version: config.VERSION,
  CATEGORIES: seed.CATEGORIES,
  ALLERGEN_OPTIONS: seed.ALLERGEN_OPTIONS
}

METHODS.forEach(function (name) {
  api[name] = wrap(name)
})

module.exports = api
