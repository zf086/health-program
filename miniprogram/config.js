/**
 * 全局配置
 *
 * USE_CLOUD = false：使用本地 Mock 数据服务，无需开通云开发，用微信开发者工具打开即可运行（默认）
 * USE_CLOUD = true ：使用微信云开发，需要先在开发者工具里开通云开发环境，
 *                   并把 CLOUD_ENV 填成真实环境 ID，再上传部署 cloudfunctions/api
 *
 * SUBSCRIBE_TEMPLATE_ID：订餐提醒的一次性订阅消息模板 ID。
 *   在「微信公众平台 - 功能 - 订阅消息」申请（推荐类目：食堂/餐饮服务 - 订餐提醒），
 *   审核通过后把模板 ID 填在这里；留空则跳过订阅授权，不影响订餐流程。
 */
module.exports = {
  USE_CLOUD: false,
  CLOUD_ENV: '',
  SUBSCRIBE_TEMPLATE_ID: '',
  VERSION: '1.1.0',
  APP_NAME: '企业职工膳食管理服务'
}
