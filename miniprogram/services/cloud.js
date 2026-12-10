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
  /** 重算菜谱份数计数（防超卖闸门对账） */
  rebuildCounters: function () {
    return call('rebuildCounters')
  },
  /**
   * 上传菜品图片
   *
   * 不直传 wx.cloud.uploadFile：免费额度的云存储权限只允许「仅创建者可读写」，
   * 直传后其他职工读不到图。改为读成 base64 交给云函数写入（云函数有管理员权限），
   * 展示时由云函数换临时链接，见 cloudfunctions/api 的 uploadDishImage。
   */
  uploadImage: function (tempFilePath, ext) {
    return new Promise(function (resolve, reject) {
      if (!tempFilePath) {
        reject(new Error('缺少图片文件'))
        return
      }
      let fs = null
      try {
        fs = wx.getFileSystemManager()
      } catch (err) {
        fs = null
      }
      if (!fs || !fs.readFile) {
        reject(new Error('当前环境不支持读取本地文件'))
        return
      }
      const suffix = ext || (String(tempFilePath).match(/\.(\w+)$/) || [])[1] || 'jpg'
      fs.readFile({
        filePath: tempFilePath,
        encoding: 'base64',
        success: function (res) {
          call('uploadDishImage', { base64: res.data, ext: suffix })
            .then(function (data) {
              // fileID 用于保存到菜品记录，url 是可立即渲染的临时链接
              resolve({ fileID: data.fileID, url: data.url || '' })
            })
            .catch(function (err) {
              reject(new Error((err && err.message) || '图片上传失败'))
            })
        },
        fail: function () {
          reject(new Error('读取图片失败'))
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
