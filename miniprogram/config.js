/**
 * 全局配置
 *
 * USE_CLOUD = false：使用本地 Mock 数据服务，无需开通云开发，用微信开发者工具打开即可运行（默认）
 * USE_CLOUD = true ：使用微信云开发，需要先在开发者工具里开通云开发环境，
 *                   并把 CLOUD_ENV 填成真实环境 ID，再上传部署 cloudfunctions/api
 */
module.exports = {
  USE_CLOUD: false,
  CLOUD_ENV: '',
  VERSION: '1.0.0-mvp',
  APP_NAME: '企业职工膳食管理服务'
}
