// 冷启动时选定当日的本地数据区。普通编译和「排练」各用一份，互不清空。
const date = require('./date.js')
let mode = 'show'
try {
  const options = wx.getLaunchOptionsSync && wx.getLaunchOptionsSync()
  if (options && options.query && options.query.rehearsal === '1') mode = 'practice'
} catch (err) {
  console.warn('未能读取编译参数，使用默认的本地演示数据')
}
module.exports = 'meal_demo_v1:' + date.today() + ':' + mode + ':'
