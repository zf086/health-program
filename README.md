# 企业职工膳食管理服务小程序 · 本地演示版

职工可以查看菜谱、设置过敏提醒、预订餐食，取餐后查看营养记录并评价。食堂管理员可以发布菜谱、确认取餐，按菜品统计备餐份数。

**[下载演示版 ZIP](https://github.com/zf086/health-program/archive/refs/heads/demo/graduation.zip)** · [运行方法](#运行方法) · [演示步骤](#演示步骤) · [开发分支](https://github.com/zf086/health-program/tree/feature/ui-redesign)

本分支 `demo/graduation` 使用本地模拟数据，适合在微信开发者工具中演示。无需开通云开发或部署云函数。两种身份在同一个模拟器内切换，数据不会同步到另一台设备。

| 职工选餐 | 营养记录 | 食堂管理 |
| :---: | :---: | :---: |
| ![按日期和餐次浏览菜谱](docs/screenshots/menu.png) | ![已领餐订单的营养估算](docs/screenshots/nutrition.png) | ![管理员查看今日取餐情况](docs/screenshots/admin.png) |

以上截图来自项目开发期间，日期、选择的菜品和订单状态以当次演示为准。

## 运行方法

1. 下载本页的演示版 ZIP 并解压。仓库首页默认展示 `main`，从首页下载前请先切换到 `demo/graduation`。
2. 安装并登录[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)。首次登录和加载基础库可能需要联网。
3. 选择「小程序」里的「导入」，打开直接包含 `project.config.json` 的目录。不要单独导入 `miniprogram` 子目录。
4. 仓库使用占位值 `touristappid`。如工具要求 AppID，请在导入界面选择独立测试号。不要提交本机标识或使用正式项目的 AppID。
5. 选择编译模式并编译。进入「我的」后选择职工身份，姓名留空即可使用预设账号。

| 编译模式 | 用途 |
| --- | --- |
| 排练（独立数据） | 先练习下单、确认取餐和评价，不影响普通编译的进度。 |
| 普通编译 | 用于正式演示。开始前检查今天的午餐仍处于「待取餐」。 |

若看不到排练模式，可添加自定义编译条件，启动页面填 `pages/index/index`，启动参数填 `rehearsal=1`。切换模式或跨日后重新编译。同一天、同一模式下重开会保留进度。

## 演示步骤

1. **查看今日午餐。** 在「订单」找到约 694 千卡的待取餐订单，记下当前显示的六位取餐码，包括开头的零。
2. **预订明日午餐。** 在「食堂」查看宫保鸡丁的花生过敏提醒，改选米饭、香菇滑鸡、蒜蓉西兰花各一份，合计约 489 千卡。提交后保留明天的订单。
3. **确认今天的取餐。** 从「我的」切换为食堂管理员，打开「扫码核销」，手动输入第一步记录的取餐码。查询并核对日期、餐次和菜品后，点击「确认核销」。
4. **核对结果。** 切回职工，在「营养」查看今天已取餐的 1 单、约 694 千卡，并在「订单」评价。管理员可在「备餐统计」分别查看今天的 4 份和明天的 3 份。

营养记录按订单的用餐日期统计，只计入已确认取餐的订单。数值来自菜品与份量估算，无法判断实际吃了多少。过敏提醒依赖录入的配料信息。

## 目录与测试

| 路径 | 内容 |
| --- | --- |
| [project.config.json](project.config.json) | 项目入口和编译模式 |
| [miniprogram/pages](miniprogram/pages) | 职工端和食堂管理端的 14 个页面 |
| [miniprogram/services](miniprogram/services) | 本地数据和订单处理 |
| [miniprogram/utils](miniprogram/utils) | 日期、营养估算、二维码和演示数据隔离 |
| [scripts](scripts) | 离线检查脚本 |

使用模拟器演示无需另装 Node.js。若要运行自动检查，可用 Node.js 22 或 24 在项目根目录执行以下命令，无需安装第三方依赖。

```sh
node scripts/e2e-mock.js
node scripts/qr-selftest.js
node scripts/ui-flow.js
node scripts/static-check.js
node scripts/check-verification.js
node scripts/weekend.js
```

这些脚本检查订餐、二维码、页面交互、项目结构、核销和跨日数据隔离。换电脑后仍需在微信开发者工具中试运行。

## 使用范围

仅用于毕业设计展示和学习交流，未授权商用。请使用虚构资料。本分支不提供线上身份认证、支付或跨设备同步，请勿直接用于生产环境或合并到正式发布分支。
