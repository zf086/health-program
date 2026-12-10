/**
 * 图片处理
 *
 * 小程序对菜品图的约束：
 * 1. 单张建议 ≤ 200 KB（<image> 组件渲染与列表滚动都吃这个）；
 * 2. 原图可能是几 MB 的手机照片，必须先压缩再上传；
 * 3. wx.chooseMedia 拿到的是临时路径，重启后失效，必须转成持久路径（见 services.uploadImage）。
 */

const MAX_KB = 200

/** 读取文件大小（字节），失败返回 0 */
function fileSize(filePath) {
  return new Promise(function (resolve) {
    try {
      const fs = wx.getFileSystemManager()
      if (!fs || !fs.stat) {
        resolve(0)
        return
      }
      fs.stat({
        path: filePath,
        success: function (res) {
          resolve((res.stats && res.stats.size) || 0)
        },
        fail: function () {
          resolve(0)
        }
      })
    } catch (err) {
      resolve(0)
    }
  })
}

/** 压缩图片，失败时退回原图（不能让压缩问题挡住上传） */
function compress(filePath, quality) {
  return new Promise(function (resolve) {
    if (!wx.compressImage) {
      resolve(filePath)
      return
    }
    wx.compressImage({
      src: filePath,
      quality: quality,
      success: function (res) {
        resolve(res.tempFilePath || filePath)
      },
      fail: function () {
        resolve(filePath)
      }
    })
  })
}

/**
 * 选择一张图片
 * @returns {Promise<string|null>} 临时路径，用户取消时返回 null
 */
function choose() {
  return new Promise(function (resolve, reject) {
    if (!wx.chooseMedia) {
      reject(new Error('当前微信版本不支持选择图片，请升级微信'))
      return
    }
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: function (res) {
        const file = res.tempFiles && res.tempFiles[0]
        resolve(file ? file.tempFilePath : null)
      },
      fail: function (err) {
        const msg = String((err && err.errMsg) || '')
        if (msg.indexOf('cancel') >= 0) {
          resolve(null)
          return
        }
        reject(new Error('选择图片失败，请检查相册/相机权限'))
      }
    })
  })
}

/**
 * 压缩到目标体积
 * @returns {Promise<{path:string, size:number, over:boolean}>} over=true 表示压到最低质量仍超标
 */
function prepare(filePath) {
  const limit = MAX_KB * 1024
  return compress(filePath, 70)
    .then(function (path) {
      return fileSize(path).then(function (size) {
        return { path: path, size: size }
      })
    })
    .then(function (first) {
      if (!first.size || first.size <= limit) {
        return Object.assign({}, first, { over: false })
      }
      // 一次压不下去就换更低质量再试，仍然超标则交给调用方提示
      return compress(filePath, 40)
        .then(function (path) {
          return fileSize(path).then(function (size) {
            return { path: path, size: size, over: size > limit }
          })
        })
    })
}

function sizeText(size) {
  if (!size) return ''
  if (size < 1024) return size + ' B'
  return Math.round(size / 1024) + ' KB'
}

module.exports = {
  MAX_KB,
  choose,
  prepare,
  fileSize,
  sizeText
}
