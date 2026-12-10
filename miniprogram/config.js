/**
 * 全局配置
 *
 * USE_CLOUD = false：使用本地 Mock 数据服务，无需开通云开发，用微信开发者工具打开即可运行（默认）
 * USE_CLOUD = true ：使用微信云开发，需要先在开发者工具里开通云开发环境，
 *                   并把 CLOUD_ENV 填成真实环境 ID，再上传部署 cloudfunctions/api
 *
 * ⚠️ 切换顺序很重要：先部署云函数、建好集合、播种数据（见 docs/阶段2-云开发部署指南.md 的 Step 3~5），
 *    最后再把这个开关改成 true。否则小程序一启动就会因为「云函数不存在」报错，容易误判成代码问题。
 *
 * SUBSCRIBE_TEMPLATE_ID：订餐提醒的一次性订阅消息模板 ID。
 *   在「微信公众平台 - 功能 - 订阅消息」申请（推荐类目：食堂/餐饮服务 - 订餐提醒），
 *   审核通过后把模板 ID 填在这里；留空则跳过订阅授权，不影响订餐流程。
 */
module.exports = {
  // 云函数已部署、集合已初始化（cloud1-d1g0mv73v9783ee8b）
  USE_CLOUD: true,
  // 云开发环境 ID（环境名称可自定义，ID 唯一且不可修改）
  CLOUD_ENV: 'cloud1-d1g0mv73v9783ee8b',
  SUBSCRIBE_TEMPLATE_ID: '',
  VERSION: '1.2.0',
  APP_NAME: '企业职工膳食管理服务'
}
