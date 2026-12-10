/**
 * wx-server-sdk 的内存版替身（仅用于本地测试云函数逻辑）
 *
 * 为什么需要它：cloudfunctions/api 里的业务逻辑（权限校验、订单快照、评分聚合）
 * 在没有云环境的情况下完全没被执行过，一旦上线才发现问题成本很高。
 * 这里用内存集合模拟云数据库的常用 API，让云函数可以在 Node 里直接跑。
 *
 * 覆盖范围（只实现 cloudfunctions/api 实际用到的能力）：
 * - database().collection(name) / createCollection(name)
 * - where / limit / orderBy / get / count / add / doc().get / doc().update
 * - command.in / command.neq / command.eq
 * - getWXContext()、openapi.subscribeMessage.send
 *
 * 与真实云开发的差异（测试时要注意）：
 * - 集合不存在时 get/count 会抛错，与线上行为一致（线上需先在控制台建集合）；
 * - 没有 20 条默认上限、没有权限规则、没有并发控制；
 * - _id 为自增字符串，真实环境是随机 ID。
 */

function clone(value) {
  if (value === null || typeof value !== 'object') return value
  return JSON.parse(JSON.stringify(value))
}

class FakeCommand {
  constructor(type, value) {
    this.type = type
    this.value = value
  }
}

const command = {
  in: function (values) {
    return new FakeCommand('in', values)
  },
  neq: function (value) {
    return new FakeCommand('neq', value)
  },
  eq: function (value) {
    return new FakeCommand('eq', value)
  },
  gt: function (value) {
    return new FakeCommand('gt', value)
  },
  lt: function (value) {
    return new FakeCommand('lt', value)
  },
  /** 原子自增/自减：真实云开发由数据库保证原子性，这里顺序执行即可 */
  inc: function (value) {
    return new FakeCommand('inc', value)
  }
}

function matchField(value, condition) {
  if (condition instanceof FakeCommand) {
    switch (condition.type) {
      case 'in':
        // 数组字段命中任一元素也算匹配（与云开发行为一致）
        if (Array.isArray(value)) {
          return value.some(function (v) {
            return condition.value.indexOf(v) >= 0
          })
        }
        return condition.value.indexOf(value) >= 0
      case 'neq':
        return value !== condition.value
      case 'eq':
        return value === condition.value
      case 'gt':
        return value > condition.value
      case 'lt':
        return value < condition.value
      default:
        return false
    }
  }
  if (Array.isArray(value)) return value.indexOf(condition) >= 0
  return value === condition
}

function applyUpdate(doc, data) {
  Object.keys(data || {}).forEach(function (key) {
    const value = data[key]
    if (value instanceof FakeCommand) {
      if (value.type === 'inc') {
        const base = typeof doc[key] === 'number' ? doc[key] : 0
        doc[key] = base + value.value
      }
      return
    }
    doc[key] = clone(value)
  })
}

function matchDoc(doc, condition) {
  return Object.keys(condition || {}).every(function (key) {
    return matchField(doc[key], condition[key])
  })
}

class Query {
  constructor(coll, condition) {
    this.coll = coll
    this.condition = condition || {}
    this._limit = 100
    this._order = null
  }

  where(condition) {
    const next = new Query(this.coll, Object.assign({}, this.condition, condition))
    next._limit = this._limit
    return next
  }

  limit(n) {
    this._limit = Number(n) || 100
    return this
  }

  orderBy(field, direction) {
    this._order = { field: field, direction: direction || 'asc' }
    return this
  }

  _matched() {
    const self = this
    return this.coll.docs.filter(function (doc) {
      return matchDoc(doc, self.condition)
    })
  }

  async get() {
    let list = this._matched()
    if (this._order) {
      const field = this._order.field
      const desc = this._order.direction === 'desc'
      list = list.slice().sort(function (a, b) {
        const av = a[field]
        const bv = b[field]
        if (av === bv) return 0
        return (av > bv ? 1 : -1) * (desc ? -1 : 1)
      })
    }
    return { data: list.slice(0, this._limit).map(clone) }
  }

  async count() {
    return { total: this._matched().length }
  }

  async add(options) {
    const doc = Object.assign({ _id: this.coll.db.nextId() }, clone(options.data))
    // 重要：云函数里 collection.add 不会自动写入 _openid（只有客户端写入才会）。
    // 这里刻意不补，让测试能捕捉到"忘记手动写 _openid"这类 bug。
    this.coll.docs.push(doc)
    return { _id: doc._id }
  }

  async update(options) {
    const list = this._matched()
    list.forEach(function (doc) {
      applyUpdate(doc, options.data)
    })
    return { stats: { updated: list.length } }
  }

  async remove() {
    const list = this._matched()
    list.forEach(function (doc) {
      const index = doc.__coll.docs.indexOf(doc)
      if (index >= 0) doc.__coll.docs.splice(index, 1)
    })
    return { stats: { removed: list.length } }
  }
}

class Collection extends Query {
  constructor(db, name) {
    super(null, {})
    this.db = db
    this.name = name
    this.docs = db.store.get(name)
    this.coll = this
  }

  doc(id) {
    const self = this
    const target = this.docs.find(function (doc) {
      return doc._id === id
    })
    return {
      async get() {
        if (!target) {
          // 与真实云开发一致：文档不存在时抛错
          throw new Error('document.get:fail document does not exist')
        }
        return { data: clone(target) }
      },
      async update(options) {
        if (!target) {
          throw new Error('document.update:fail document does not exist')
        }
        applyUpdate(target, options.data)
        return { stats: { updated: 1 } }
      },
      async remove() {
        if (!target) throw new Error('document.remove:fail document does not exist')
        const index = self.docs.indexOf(target)
        if (index >= 0) self.docs.splice(index, 1)
        return { stats: { removed: 1 } }
      }
    }
  }
}

class Database {
  constructor() {
    this.store = new Map()
    this.context = { OPENID: 'fake_openid' }
    this.idSeq = 0
    this.command = command
  }

  nextId() {
    this.idSeq += 1
    return 'doc_' + this.idSeq
  }

  collection(name) {
    if (!this.store.has(name)) {
      // 真实云开发里集合不存在会报 -502005
      throw new Error('database collection not exists: ' + name)
    }
    return new Collection(this, name)
  }

  async createCollection(name) {
    if (!this.store.has(name)) this.store.set(name, [])
    return { errMsg: 'createCollection:ok' }
  }
}

function createCloud() {
  const db = new Database()
  const files = new Map()
  const cloud = {
    DYNAMIC_CURRENT_ENV: Symbol('DYNAMIC_CURRENT_ENV'),
    init() {},
    database() {
      return db
    },
    getWXContext() {
      return { OPENID: db.context.OPENID, APPID: 'fake_appid', UNIONID: '' }
    },
    /** 云存储上传（服务端调用） */
    async uploadFile(options) {
      const path = (options && options.cloudPath) || 'unknown'
      files.set(path, (options && options.fileContent) || Buffer.from(''))
      return { fileID: 'cloud://fake.env/' + path, statusCode: 200 }
    },
    /** 生成临时访问链接（免费额度下前端靠它渲染图片） */
    async getTempFileURL(options) {
      const list = (options && options.fileList) || []
      return {
        fileList: list.map(function (fileID) {
          const name = String(fileID).split('/').slice(-1)[0]
          return { fileID: fileID, tempFileURL: 'https://fake.tcb/' + name, status: 0 }
        })
      }
    },
    openapi: {
      subscribeMessage: {
        sent: [],
        async send(options) {
          if (cloud.__failSubscribe) throw new Error('43101 user refuse to accept the msg')
          cloud.openapi.subscribeMessage.sent.push(options)
          return { errCode: 0 }
        }
      }
    },
    // 测试辅助
    __db: db,
    __files: files,
    __setOpenid(openid) {
      db.context.OPENID = openid
    },
    __failSubscribe: false
  }
  return cloud
}

module.exports = { createCloud }
