/**
 * 云开发数据服务
 *
 * 与 services/mock.js 接口完全一致，所有请求统一走 cloudfunctions/api 云函数。
 * 前端不直连云数据库，权限校验、openid 获取都在云函数里完成。
 *
 * 启用方式：config.USE_CLOUD = true，填好 CLOUD_ENV，上传部署 cloudfunctions/api
 */

function call(action, payload) {
  return wx.cloud
    .callFunction({
      name: 'api',
      data: { action: action, payload: payload || {} }
    })
    .then(function (res) {
      const result = res && res.result
      if (!result) throw new Error('云函数未返回结果')
      if (result.ok === false) throw new Error(result.errMsg || '请求失败')
      return result.data
    })
}

module.exports = {
  init: function () {
    return true
  },
  ensureSeed: function () {
    return call('ensureSeed')
  },
  login: function (role, name) {
    return call('login', { role: role, name: name })
  },
  getCurrentUser: function () {
    return call('getCurrentUser')
  },
  logout: function () {
    return call('logout')
  },
  getProfile: function () {
    return call('getProfile')
  },
  saveProfile: function (profile) {
    return call('saveProfile', profile)
  },
  getDishes: function () {
    return call('getDishes')
  },
  saveDish: function (payload) {
    return call('saveDish', payload)
  },
  setDishEnabled: function (dishId, enabled) {
    return call('setDishEnabled', { dishId: dishId, enabled: enabled })
  },
  /**
   * 上传菜品图片到云存储
   *
   * 云存储权限建议设为「所有用户可读、仅创建者可写」，
   * 这样前端可以直接用返回的 fileID 展示，写入仍受限制。
   */
  uploadImage: function (tempFilePath, ext) {
    return new Promise(function (resolve, reject) {
      if (!tempFilePath) {
        reject(new Error('缺少图片文件'))
        return
      }
      const suffix = ext || (String(tempFilePath).match(/\.(\w+)$/) || [])[1] || 'jpg'
      const cloudPath =
        'dish-images/' + Date.now() + '_' + Math.floor(Math.random() * 100000) + '.' + suffix
      wx.cloud.uploadFile({
        cloudPath: cloudPath,
        filePath: tempFilePath,
        success: function (res) {
          resolve(res.fileID)
        },
        fail: function (err) {
          reject(new Error((err && err.errMsg) || '图片上传失败'))
        }
      })
    })
  },
  getMenus: function (date) {
    return call('getMenus', { date: date })
  },
  getMenu: function (menuId) {
    return call('getMenu', { menuId: menuId })
  },
  createOrder: function (payload) {
    return call('createOrder', payload)
  },
  getMyOrders: function () {
    return call('getMyOrders')
  },
  getOrder: function (orderId) {
    return call('getOrder', { orderId: orderId })
  },
  cancelOrder: function (orderId) {
    return call('cancelOrder', { orderId: orderId })
  },
  verifyOrder: function (pickupCode) {
    return call('verifyOrder', { pickupCode: pickupCode })
  },
  lookupOrder: function (pickupCode) {
    return call('lookupOrder', { pickupCode: pickupCode })
  },
  createReview: function (payload) {
    return call('createReview', payload)
  },
  getOrderReview: function (orderId) {
    return call('getOrderReview', { orderId: orderId })
  },
  getMyReviews: function () {
    return call('getMyReviews')
  },
  getReviewSummary: function (date) {
    return call('getReviewSummary', { date: date })
  },
  getIntakeRange: function (days) {
    return call('getIntakeRange', { days: days })
  },
  getPendingIntake: function () {
    return call('getPendingIntake')
  },
  publishMenu: function (payload) {
    return call('publishMenu', payload)
  },
  getMenuStats: function (date) {
    return call('getMenuStats', { date: date })
  }
}
