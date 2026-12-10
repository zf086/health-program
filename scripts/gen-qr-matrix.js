/**
 * 输出指定取餐码的二维码矩阵（JSON），供 docs/preview.svg 生成脚本使用
 * 用法：node scripts/gen-qr-matrix.js 482913 > .tmp/qr.json
 */

const path = require('path')
const qr = require(path.join(__dirname, '..', 'miniprogram', 'utils', 'qrcode.js'))

const text = process.argv[2] || '482913'
const result = qr.create(text)
const matrix = result.modules.map(function (row) {
  return row.map(function (cell) {
    return cell ? 1 : 0
  })
})
process.stdout.write(JSON.stringify(matrix))
