// Node 离线检查，不装载 app.js、真实服务或云函数。
const assert = require('node:assert/strict')
const path = require('node:path')
const base = path.resolve(__dirname, '..', 'miniprogram')
const index = require.resolve(path.join(base, 'services', 'index.js'))
const service = {}
require.cache[index] = {exports: service, loaded: true, id: index, filename: index}
let page
global.Page = p => {page = p; p.setData = values => Object.assign(p.data,values)}
global.wx = {showToast(){}, scanCode: opts => opts.success({result:'PICKUP:001234'})}
require(path.join(base,'pages','admin-verify','admin-verify.js'))
const tick = () => new Promise(resolve => setImmediate(resolve))
const input = value => page.onInput({detail:{value}})
const order = pickupCode => ({status:'reserved',pickupCode,items:[],createdAt:1})
async function main(){
  const calls = []
  const A='001234', B='654321'
  service.lookupOrder = async c => order(c)
  service.verifyOrder = async c => {
    calls.push(c)
    return {...order(c),status:'completed',verifiedAt:2}
  }
  input(A)
  page.onQuery()
  await tick()
  assert.equal(page.data.order.pickupCode,A)
  input(B)
  assert.equal(page.data.order,null,'改码后仍残留旧订单')
  page.onVerify()
  await tick()
  assert.deepEqual(calls,[],'改码后未重新查询就核销')
  let finish
  service.lookupOrder = c => new Promise(resolve => {finish=()=>resolve(order(c))})
  page.onQuery()
  input(A)
  service.lookupOrder = async c => order(c)
  page.onQuery()
  await tick()
  finish()
  await tick()
  assert.equal(page.data.order.pickupCode,A,'旧查询晚到时覆盖了当前订单')
  page.data.code=B
  page.onVerify()
  await tick()
  assert.deepEqual(calls,[])
  page.onReset()
  service.lookupOrder = c => new Promise(resolve => {finish=()=>resolve(order(c))})
  input(B)
  page.onQuery()
  page.onReset()
  finish()
  await tick()
  assert.equal(page.data.order,null)
  assert.equal(page.data.code,'')
  service.lookupOrder=async c=>order(c)
  page.onScan()
  await tick()
  assert.equal(page.data.order.pickupCode,A)
  page.onVerify()
  page.onVerify()
  await tick()
  assert.deepEqual(calls,[A])
  assert.equal(page.data.order.status,'completed')
  console.log('核销检查通过，改码、异步查询、清空、扫码解析、前导零及重复点击均符合预期。')
}
main().catch(err=>{console.error(err);process.exitCode=1})
