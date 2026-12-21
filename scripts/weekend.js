// 在 Node 进程内模拟两天及两种启动方式，不修改系统时间或设备缓存。
const assert = require('node:assert/strict')
const path = require('node:path')
const root = path.resolve(__dirname, '..', 'miniprogram')
const local = new Map([['mvp_orders','原有数据'], ['mvp_seeded_v2',true]])
const RealDate=Date
let clock, practice, application, view
global.Date = class extends RealDate {
  constructor(...args){super(...(args.length?args:[clock]))}
  static now(){return clock}
}
global.wx = {
  getLaunchOptionsSync(){return {query:practice?{rehearsal:'1'}:{}}},
  getStorageSync(k){return structuredClone(local.get(k)??'')},
  setStorageSync(k,v){local.set(k,structuredClone(v))},
  getStorageInfoSync(){return {keys:[...local.keys()]}},
  removeStorageSync(k){local.delete(k)},showToast(){}
}
global.App = a=>{application=a}
global.Page = p=>{view=p;p.setData=fields=>Object.assign(p.data,fields)}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
async function launch(day,isPractice,hour){
  clock = new RealDate(2026,11,day,hour,30).getTime()
  practice = isPractice
  for(const f of Object.keys(require.cache)) if(f.startsWith(root+path.sep))delete require.cache[f]
  const s = require(path.join(root,'services/index.js'))
  assert.equal(s.isCloud,false)
  require(path.join(root,'app.js'))
  application.onLaunch()
  await tick()
  return s
}
async function session(day,trial,hour){
  const s=await launch(day,trial,hour)
  const date='2026-12-'+day, tomorrow='2026-12-'+(day+1)
  assert.equal(await s.getCurrentUser(),null)
  await s.login('staff')
  const pre=(await s.getMyOrders()).find(o=>o.date===date&&o.mealType==='lunch')
  assert.equal(pre.status,'reserved')
  assert.equal(pre.total.kcal,694)
  assert.equal((await s.getMenu(pre.menuId)).dishIds.length,13)
  const m=(await s.getMenus(tomorrow)).find(o=>o.mealType==='lunch')
  assert.equal(m.dishIds.length,12)
  assert.equal(m.dishes.find(i=>i.id==='d21').conflictText,'花生')
  const next=await s.createOrder({menuId:m.id,items:['d01','d11','d15'].map(dishId=>({dishId,qty:1}))})
  assert.equal(next.total.kcal,489)
  assert.equal((await s.getIntakeRange(7)).at(-1).kcal,0)
  assert.equal((await s.getPendingIntake()).kcal,694)
  require(path.join(root,'pages/order-detail/order-detail.js'))
  for (const meal of [pre,next]) {
    view.onLoad({id:meal.id})
    view.onShow()
    await tick()
    assert.equal(view.data.qrCells.length,441)
    assert.equal(view.data.displayCode.replace(/\s/g,''),meal.pickupCode)
    if (process.env.DEMO_QR_CHECK==='1') console.log(JSON.stringify({cells:view.data.qrCells.map(c=>c.v),text:meal.pickupCode}))
  }
  await s.logout()
  await s.login('admin')
  require(path.join(root,'pages/admin-verify/admin-verify.js'))
  const panel=view
  panel.onShow()
  await tick()
  panel.onInput({detail:{value:pre.pickupCode}})
  panel.onQuery()
  await tick()
  assert.equal(panel.data.order.id,pre.id)
  panel.onVerify()
  await tick()
  assert.equal(panel.data.order.status,'completed')
  await s.logout()
  await s.login('staff')
  assert.equal((await s.getOrder(next.id)).status,'reserved')
  assert.equal((await s.getIntakeRange(7)).at(-1).kcal,694)
  assert.equal((await s.getPendingIntake()).orderCount,0)
  await s.createReview({orderId:pre.id,rating:4,tags:['口味好','偏咸']})
  await s.logout()
  await s.login('admin')
  assert.equal((await s.getReviewSummary(date)).avg,4)
  assert.equal((await s.getMenuStats(date)).summary.verifyRate,100)
  assert.equal((await s.getMenuStats(tomorrow)).summary.pending,1)
  const restarted=await launch(day,trial,hour+1)
  assert.equal((await restarted.getCurrentUser()).role,'admin')
  assert.equal((await restarted.getMenuStats(date)).summary.completed,1)
  console.log(date,trial?'排练':'普通编译',hour+'时，双订单、核销、营养、评价和同日重启通过')
}
async function main(){
  for (const day of [26,27]) {
    await session(day,true,8)
    await session(day,false,15)
  }
  assert.equal(local.get('mvp_orders'),'原有数据')
  assert.equal(local.get('mvp_seeded_v2'),true)
  const old=await launch(26,true,17)
  assert.equal((await old.getMenuStats('2026-12-26')).summary.completed,1)
  console.log('跨日、排练与普通编译数据隔离通过。')
}
main().catch(err=>{console.error(err);process.exitCode=1})
