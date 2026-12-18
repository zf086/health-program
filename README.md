# 企业职工膳食管理服务小程序

毕业设计《企业职工膳食管理服务小程序设计》的项目代码。

面向企业职工食堂场景，把「发布菜谱 → 职工订餐 → 取餐核销 → 营养统计 → 评价反哺配餐」串成一个闭环：职工可以看菜谱、订餐、出示取餐二维码、查看营养摄入并评价本餐；食堂管理员可以发布菜谱、扫码核销、查看备餐与评价统计。

![项目预览](docs/preview.svg)

## 目录

- [主要功能](#主要功能)
- [快速开始](#快速开始)
- [技术栈](#技术栈)
- [目录结构](#目录结构)
- [数据模型](#数据模型)
- [运行模式与部署](#运行模式与部署)
- [自检与测试](#自检与测试)
- [常见问题](#常见问题)
- [问题排查记录](docs/问题排查记录.md)
- [版本](#版本)
- [已知限制与合规](#已知限制与合规)
- [项目信息](#项目信息)

## 主要功能

| 角色 | 功能 |
|---|---|
| 职工 | 每日菜谱浏览：菜品缩略图、份量、热量、三大营养素、钠、过敏原、**评分与评价数** |
| 职工 | 在线订餐：菜品加减、实时营养小计与推荐量对比、过敏原冲突提醒、生成取餐码 |
| 职工 | 取餐码：6 位数字 + **取餐二维码**（管理员可直接扫码核销） |
| 职工 | 我的订单：状态流转、待评价标记、取消订单、评价入口 |
| 职工 | 本餐评价：1~5 星 + 快捷标签（口味/份量/温度/偏咸…）+ 200 字补充说明 |
| 职工 | 营养摄入统计：今日摄入对比推荐量、近 7 天能量趋势、三大营养素供能比 |
| 职工 | 个人档案：身高体重、活动量、过敏原，自动计算每日推荐摄入量 |
| 管理员 | 菜品库管理：新增 / 编辑菜品（名称、分类、份量、五项营养、过敏原）、**上传实拍图**（自动压到 200 KB 内）、停用而非删除 |
| 管理员 | 发布菜谱：日期、餐次、截止时间、份数上限、多选菜品（带缩略图） |
| 管理员 | 核销取餐码：**扫码核销** + 手动输入兜底，本次核销记录 |
| 管理员 | 备餐与核销统计：预订数、已核销、待取餐、核销率、菜品份数排行（含评分） |
| 管理员 | 评价概览：平均分、标签分布（偏咸/偏油等可直接指导配餐）、最近评价 |

统计口径为**已核销订单**：核销后营养数据自动更新，评价也只能针对已核销的订单提交。

## 快速开始

1. 用微信开发者工具**导入仓库根目录**（`D:\wechat\health-miniprogram`），不要导入 `miniprogram` 子目录——根目录的 `project.config.json` 已配置好 `miniprogramRoot`。
2. 点击「编译」即可运行。默认使用本地演示数据，**无需开通云开发、无需安装任何依赖**。
3. 演示账号：在「我的 → 去登录」页面直接选择身份即可（职工 / 食堂管理员）。

预置数据：22 道菜品、10 天三餐菜谱、2 个演示账号（职工「张晓」，过敏原含花生；管理员「李管理」）、15 条历史已核销订单、15 条历史评价（留了 3 单未评价，用于演示评价流程）。

演示时如果数据被改乱，用开发者工具「清缓存 → 清除数据缓存」后重新编译即可重新播种（内部按 `mvp_seeded_v2` 标记判断，版本升级会自动重建）。切换身份用「我的 → 切换角色」。

## 技术栈

- **前端**：原生微信小程序（WXML / WXSS / JS），无第三方依赖、无 npm 构建
- **数据层**：`miniprogram/services` 双适配器——`mock.js`（本地 `wx.setStorage`，默认）与 `cloud.js`（云函数），接口签名一致，切换只需改 `config.js` 的 `USE_CLOUD`
- **后端（可选）**：微信云开发云函数 `cloudfunctions/api`，Node.js + wx-server-sdk
- **营养模型**：Mifflin-St Jeor 公式计算基础代谢率，乘活动系数得每日能量消耗；供能比 15% / 25% / 60%；钠上限 2000 mg
- **二维码**：`miniprogram/utils/qrcode.js` 自研编码器（QR 版本 1 / 纠错 M，21×21），不引入第三方库
- **菜品图片**：管理员在小程序内上传，`utils/image.js` 压缩到 200 KB 内；本地演示模式用 `wx.getFileSystemManager().saveFile` 转存到本地用户目录；云开发模式因免费额度限制存储读权限，改为「读成 base64 → 云函数写入云存储 → 云函数换临时链接渲染」（`uploadDishImage`），不依赖付费套餐

两个刻意的架构决策：

- **数据层双适配器**：页面只依赖 `services/index.js`，底层是 `mock` 还是 `cloud` 由 `config.js` 一个开关决定。好处是答辩现场不依赖网络与云环境，正式上线又不用改任何页面代码。
- **不引入第三方库**：无 npm、无构建链路，`utils/` 里的二维码、营养计算、图片压缩都是自研或系统 API 封装，主包体积与可讲解性都更可控。

## 目录结构

```
miniprogram/
  pages/        14 个页面（菜谱、订餐、订单、订单详情、评价、统计、我的、登录、档案、管理端 5 个）
  services/     数据服务层：index.js 统一出口、mock.js 本地实现、cloud.js 云函数实现、seed.js 演示数据
  utils/        date 日期、nutrition 营养模型、dish 菜品视觉、review 评价规则、qrcode 二维码、subscribe 订阅消息、image 图片压缩
  images/tabbar/  tabBar 图标（81×81，未选中/选中两套）
  config.js     全局配置（是否启用云开发、环境 ID、订阅消息模板 ID）
cloudfunctions/api/   云函数（单入口 action 路由，权限校验在服务端）
scripts/        tabBar 图标生成、二维码自检、端到端回归（本地 / 云函数）、预览图生成
docs/           界面预览图、阶段 1 交付说明、阶段 2 云开发部署指南
```

## 数据模型

云开发模式下是 6 个集合；本地演示模式用等价的 `wx.setStorage` 键（`mvp_users`、`mvp_dishes`…），字段完全一致，所以两种模式可以无缝切换。

| 集合 | 关键字段 | 说明 |
|---|---|---|
| `users` | `openid`（云开发下为自动写入的 `_openid`）、`role`（`staff`/`admin`）、`name`、`dept`、`gender`、`age`、`height`、`weight`、`activity`、`allergens[]` | 用户与个人档案；`role` 只由服务端判定，前端不可自选 |
| `dishes` | `id`、`name`、`category`、`portion`、`kcal`、`protein`、`fat`、`carb`、`sodium`、`allergens[]`、`emoji`、`image`、`enabled`、`ratingAvg`、`ratingCount` | 菜品库，营养按「每份」计；`image` 为云存储 fileID 或本地路径 |
| `menus` | `id`（`menu_2026-12-10_lunch`）、`date`、`mealType`、`mealLabel`、`dishIds[]`、`deadline`、`maxCount` | 每日餐次菜谱，一天三餐各一条 |
| `orders` | `menuId`、`date`、`mealType`、`items[]`、`total`、`status`（`reserved`/`completed`/`cancelled`）、`pickupCode`、`createdAt`、`verifiedAt` | `items[]` 与 `total` 是**营养快照**，见下方设计说明 |
| `reviews` | `orderId`、`userName`、`date`、`mealType`、`dishIds[]`、`rating`（1~5）、`tags[]`、`content`、`createdAt` | 一单一评；冗余存 `dishIds` 便于按菜品聚合 |
| `sessions` | `active`、`loginAt` | 云端登录态，`_openid` 由云开发自动写入 |

关系：`users 1—n orders`；`menus 1—n orders`；`menus n—n dishes`（经 `dishIds`）；`orders 1—1 reviews`。

建议索引（云开发控制台建）：`menus.date`、`orders.menuId`、`orders._openid`、`orders.pickupCode`、`reviews.orderId`、`reviews.date`、`dishes.id`。

三个值得写进论文的设计取舍：

- **订单存营养快照**，而不是只存 `dishId` 去关联查询：菜品营养值事后被修正，历史订单的统计口径不会漂移，已核销的营养数据始终是「当时吃的那一份」。
- **菜品停用而非删除**：`menus.dishIds` 与订单快照都引用 `dishId`，物理删除会让历史菜谱与统计解析不出来。
- **评分聚合到 `dishes`**（`ratingAvg`/`ratingCount`）：菜谱页、订餐页直接读菜品文档，不必为每道菜再查一次评价表；评价写入时增量更新（`avg' = (avg×count + rating) / (count+1)`）。

## 运行模式与部署

| 模式 | 开关 | 数据存哪 | 适用场景 |
|---|---|---|---|
| 本地演示（默认） | `config.USE_CLOUD = false` | `wx.setStorage` 本地缓存 | 开发调试、答辩演示，零依赖、零配置 |
| 云开发 | `USE_CLOUD = true` + 填 `CLOUD_ENV` | 云数据库 / 云存储 | 正式运行、多人共享数据 |

切换到云开发的步骤（完整步骤、权限/索引配置与验收清单见 [`docs/阶段2-云开发部署指南.md`](docs/阶段2-云开发部署指南.md)，提审清单见 [`docs/阶段1-体验补齐说明.md`](docs/阶段1-体验补齐说明.md)）：

1. 开发者工具开通云开发，环境 ID 填入 `miniprogram/config.js` 的 `CLOUD_ENV`，`USE_CLOUD` 改为 `true`
2. 右键 `cloudfunctions/api` → 上传并部署（云端安装依赖）
3. 在云函数测试面板依次执行 `{"action":"initCollections"}`（建 7 个集合）与 `{"action":"ensureSeed"}`（播种菜品与菜谱），两者都幂等
4. 7 个集合权限全部设为**所有用户不可读写**（只有云函数能访问），前端不直连数据库
5. 建索引：`menus.date`、`orders.menuId`、`orders._openid`、`reviews.date`、`reviews.orderId`（唯一）、`dishes.id`（唯一），以及 **`orders.pickupCode`（唯一，P0）**
6. 云函数环境变量 `ADMIN_OPENIDS` 填管理员 openid（逗号分隔），或建 `admins` 集合写入 `{ openid }`
7. 云存储建 `dish-images/` 目录，权限设为「所有用户可读、仅创建者可写」；订阅消息模板 ID 同时填入 `config.SUBSCRIBE_TEMPLATE_ID` 与云函数环境变量

## 自检与测试

不需要微信开发者工具，Node 即可跑：

```bash
node scripts/e2e-mock.js     # 本地数据层回归：93 项，覆盖订餐规则、越权、核销、统计、评价、菜品库
node scripts/e2e-cloud.js    # 云函数回归：94 项，用内存版 wx-server-sdk 跑通 cloudfunctions/api
node scripts/qr-selftest.js  # 二维码编码自检：11 项（定位/定时图形、RS 伴随式、格式信息 BCH）
node scripts/ui-flow.js      # 选餐流程与 UI 交互回归：首页选菜、草稿持久化、登录认领、订单确认、取餐凭证、营养统计
```

`e2e-cloud.js` 除了验证云函数的权限与业务逻辑，还会逐字段比对 `cloudfunctions/api/seed.js` 与 `miniprogram/services/seed.js` 两份演示数据，防止两端漂移。

生成资源（改动配色或菜品后可重跑）：

```bash
node scripts/gen-ui-assets.js                            # 重新生成 tabBar 线性图标、首页山水插画、22 道菜品插画（需本机 Chrome/Edge，可用 CHROME_PATH 指定）
node scripts/gen-qr-matrix.js 482913 > .tmp/qr.json      # 预览图用的二维码矩阵
python scripts/gen-preview.py                            # 重新生成 docs/preview.svg
```

## 常见问题

| 现象 | 常见原因 | 处理 |
|---|---|---|
| 开发者工具正常，真机请求全部失败 | 未配置 request 合法域名（须 ICP 备案 + HTTPS） | 用云开发模式可绕开域名问题；自建后端必须配域名 |
| 上传的菜品图重启后变回 emoji | 存的是 `tempFilePath`，临时文件已失效 | 统一走 `services.uploadImage`（内部 `saveFile` / `cloud.uploadFile`） |
| 点「扫码核销」无反应或提示权限错误 | 隐私保护指引未声明摄像头，或用户此前拒绝过授权 | 公众平台声明摄像头用途；引导用户到「我 - 设置 - 隐私」重新授权 |
| 云开发模式下一进入就提示未登录 / 云函数报错 | 云函数未部署、`CLOUD_ENV` 填错、或没上传 `api` | 重新部署 `cloudfunctions/api`，核对环境 ID 与集合权限 |
| 演示数据错乱（订单、评价对不上） | 本地缓存是旧版本的数据结构 | 「清缓存 → 清除数据缓存」后重新编译，会按 `mvp_seeded_v2` 重新播种 |
| iPhone 底部按钮被小黑条挡住 | 没做安全区适配 | `padding-bottom: calc(40rpx + env(safe-area-inset-bottom))` |
| 列表滚动卡顿 | `setData` 传了整页大对象 | 只 set 变化的字段；长列表分页或虚拟列表 |
| 上传时提示包体积超限 | 图片塞进了主包 | 图片一律走云存储，主包只放代码与 tabBar 图标 |
| 云模式登录成功但页面仍显示未登录 | 云函数写入未带 `_openid`（云函数 `add` 不会自动写入） | 检查 `users` / `sessions` 写入是否显式带上 `_openid` |
| 左侧找不到 `CLOUDFUNCTIONS` 分组 | 项目导入的是 `miniprogram` 子目录，或 AppID 与云环境不一致 | 重新导入仓库根目录，并核对 `project.config.json` 的 `appid` |

云开发部署期的完整踩坑记录（12 个问题、根因与解法）见 [`docs/问题排查记录.md`](docs/问题排查记录.md)。

## 版本

- **v1.2.0** — 阶段 2「接入真实后端」：云开发环境部署落地（集合初始化与播种脚本化）、修复云函数写入未带 `_openid` 导致登录失败、引导期管理员自动授权 + `whoami` 诊断动作、菜品图片改为云函数代理（免费额度下也能全员可见）、云函数端自动化测试（82 项）、部署指南与验收清单。
- **v1.1.0** — 阶段 1「补齐体验」：菜品库管理与图片上传、菜品缩略图与评分、tabBar 图标、扫码核销 + 取餐二维码、订餐提醒订阅消息、菜品评价与反馈、骨架屏；登录改为云模式下由服务端判定角色。详见 [`docs/阶段1-体验补齐说明.md`](docs/阶段1-体验补齐说明.md)。
- **v1.0.0** — 首个版本，完成 MVP 阶段全部核心功能。

## 已知限制与合规

- 菜品图片由管理员自行上传（`菜品库 → 编辑 → 上传实拍图`）。没有配图的菜品会用「分类配色 + emoji」兜底，不会出现破图；「菜品库」页可按「未配图」筛选，一次性补齐。
- 免费额度的云存储不支持「所有用户可读」（需付费个人版），因此图片读写均经云函数代理、用临时链接渲染（有效期 2 小时）。图片量大或需要长期直链时，再考虑升级套餐或改用 CDN。
- 本地演示模式的图片存在手机本地用户目录（`wxfile://usr/...`），换设备或清除小程序数据会丢失；正式环境请切到云开发模式，图片走云存储。
- 取餐二维码按 QR 标准实现并做了结构自检，但**仍建议在真机上用另一台手机扫一次**确认（编码器未在真机环境验证过）。
- 核销扫码与图片上传都需要相机/相册权限：正式提审前必须在「微信公众平台 - 设置 - 服务内容声明 - 用户隐私保护指引」中声明**摄像头、相册**用途，否则相关接口会被拒绝。
- 管理员上传的菜品图属于用户生成内容，正式运营建议在云函数里接 `security.imgSecCheck` 做图片内容安全检测。
- 订餐提醒需要申请一次性订阅消息模板，把模板 ID 填到 `config.SUBSCRIBE_TEMPLATE_ID`；未配置时静默跳过，不影响订餐。
- `cloudfunctions/api` 已实现但尚未在真实云开发环境部署验证（含管理员白名单、订阅消息下发、云存储上传）。
- 未接入支付：个人主体无法开通微信支付，改为不涉及金额的订餐流程。
- 评价文字为用户生成内容，正式运营需配套审核（人工或内容安全接口），当前只做了长度与标签白名单约束。

提审前请逐条对照 [`docs/阶段1-体验补齐说明.md`](docs/阶段1-体验补齐说明.md) 第五节的提审清单（隐私指引、类目资质、UGC 审核、iOS 虚拟支付、测试账号）。

## 项目信息

| 项 | 内容 |
|---|---|
| 题目 | 《企业职工膳食管理服务小程序设计》 |
| 作者 | 知风 |
| 指导教师 | 林沣 |
| 学校 | 广东工商职业技术大学 |
| 院系 | 健康学院 |
| 完成时间 | 2026-12 |
| 许可 | 仅用于毕业设计答辩与学习交流，未授权商用 |
