// narb-fast.mjs — 预加载：用 --expose-internals 的 require(internal) 替换 native requireBuiltin
// 版本无关：依次从 DSH_INSTALL_DIR / DSH_BIN / argv[1] 反推 node_modules 根。
// 来源：C:\bot-workspace\notes\kl启动加速方案-20261124.md 第三节「版本无关版」shim。
// 只覆写 addon.requireBuiltin，保留 getBindingInfo / isAllowedInternalId / default。
import { createRequire } from 'node:module'
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

function anchors() {
  const list = [process.env.DSH_INSTALL_DIR, process.env.DSH_BIN, process.argv[1]]
  return list.filter((p) => typeof p === 'string' && p.length > 0)
}

function nodeModulesRoot() {
  for (const anchor of anchors()) {
    let dir
    try { dir = realpathSync(anchor) } catch { continue }
    for (let i = 0; i < 8; i++) {
      if (existsSync(join(dir, 'node-addon-require-builtin', 'package.json'))) return dir
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
  }
  return null
}

if (process.execArgv.includes('--expose-internals')) {
  const root = nodeModulesRoot()
  if (root) {
    const req = createRequire(pathToFileURL(join(root, 'noop.js')))
    let addon
    try { addon = req('node-addon-require-builtin') } catch {}
    if (addon && typeof addon.requireBuiltin === 'function') {
      const cache = new Map()
      const fast = (id) => {
        const hit = cache.get(id)
        if (hit !== undefined) return hit
        const mod = req(id)
        cache.set(id, mod)
        return mod
      }
      Object.defineProperty(addon, 'requireBuiltin', { value: fast, writable: true, configurable: true, enumerable: true })
      // F4：addon.default 是另一个对象，单独覆写，避免有消费者从 default 取到未加速的原函数
      const dflt = addon.default
      if (dflt && typeof dflt === 'object' && typeof dflt.requireBuiltin === 'function') {
        Object.defineProperty(dflt, 'requireBuiltin', { value: fast, writable: true, configurable: true, enumerable: true })
      }
      if (process.env.DSH_NARB_DEBUG === '1') console.error('[narb-fast] patched via ' + root)
    } else if (process.env.DSH_NARB_DEBUG === '1') {
      console.error('[narb-fast] addon not found under ' + root)
    }
  } else if (process.env.DSH_NARB_DEBUG === '1') {
    console.error('[narb-fast] no node_modules root resolved from ' + anchors().join(' | '))
  }
}
