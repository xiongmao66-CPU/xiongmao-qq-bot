// 首次向导与记忆导入导出回归测试（纯本地，不连接真实 QQ/DSH）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = await import('../launcher/setup-core.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-setup-'));
const project = path.join(tmp, 'project');
fs.mkdirSync(path.join(project, 'data', '记忆'), { recursive: true });
fs.mkdirSync(path.join(project, 'data', '日记'), { recursive: true });
fs.mkdirSync(path.join(project, 'data', '关系'), { recursive: true });

let pass = 0, failed = 0;
function t(name, fn) { try { fn(); pass++; console.log('✅ ' + name); } catch (e) { failed++; console.log('❌ ' + name + ' — ' + (e?.message ?? e)); } }
async function ta(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { failed++; console.log('❌ ' + name + ' — ' + (e?.message ?? e)); } }

await ta('Node 版本门槛：22.12 拒绝 22.13 接受', () => {
  assert.equal(core.checkNode('22.12.9').ok, false);
  assert.equal(core.checkNode('22.13.0').ok, true);
  assert.equal(core.checkNode('24.22.1').ok, true);
});

t('保存向导配置保留未知字段并正确解析名单', () => {
  const base = { keepMe: { a: 1 }, dsh: { baseUrl: 'http://127.0.0.1:3080', provider: 'p', model: 'm', custom: 7 }, snowluma: { httpUrl: 'http://127.0.0.1:3000', wsUrl: 'ws://127.0.0.1:3001' }, allow: { groups: ['123456'] } };
  fs.writeFileSync(path.join(project, 'config.json'), JSON.stringify(base));
  const merged = core.mergeSetupConfig(base, {
    dsh: { baseUrl: 'http://127.0.0.1:3080', provider: 'p2', model: 'm2', authToken: 'secret-dsh-token-1234' },
    snowluma: { httpUrl: 'http://127.0.0.1:3000', wsUrl: 'ws://127.0.0.1:3001', accessToken: 'secret-sl-token' },
    ownerQQ: '10001', allow: { private: '10001, 10002', groups: ['123456'] }, consolePort: '3210', allowAllWhenEmpty: false
  });
  assert.deepEqual(merged.keepMe, { a: 1 });
  assert.equal(merged.dsh.custom, 7);
  assert.equal(merged.dsh.authToken, 'secret-dsh-token-1234');
  assert.deepEqual(merged.allow.private, ['10001', '10002']);
  assert.deepEqual(merged.allow.groups, ['123456']);
  assert.equal(merged.ownerQQ, '10001');
  const red = core.redactConfig(merged);
  assert.ok(!JSON.stringify(red).includes('secret-dsh-token'));
  assert.ok(!JSON.stringify(red).includes('secret-sl-token'));
  assert.ok(red.dsh.authToken.endsWith('1234'));
});

t('向导配置拒绝非法 URL、QQ 号与端口', () => {
  assert.throws(() => core.mergeSetupConfig({}, { dsh: { baseUrl: 'ftp://x' }, ownerQQ: 'abc', consolePort: 80, allow: { private: ['not-a-qq'] } }), /baseUrl|QQ|consolePort/);
});

t('saveSetupConfig 同时保存面板路径配置与 SnowLuma 管理密码（密码不进 config.json）', () => {
  fs.writeFileSync(path.join(project, 'config.json'), JSON.stringify({ existing: true }));
  const r = core.saveSetupConfig(project, {
    ownerQQ: '10001', allow: { private: ['10001'] },
    panel: { qqExe: 'C:/QQ/QQ.exe', snowlumaDir: 'C:/OneBot/gateway', snowlumaWebuiPort: '5100' },
    snowlumaPassword: 'x-test-pass'
  });
  assert.ok(r.panelConfig && fs.existsSync(r.panelConfig));
  assert.ok(r.snowlumaAuth && fs.existsSync(r.snowlumaAuth));
  const panel = JSON.parse(fs.readFileSync(r.panelConfig, 'utf8'));
  assert.equal(panel.qqExe, 'C:/QQ/QQ.exe');
  assert.equal(panel.snowlumaDir, 'C:/OneBot/gateway');
  assert.equal(panel.snowlumaWebuiPort, 5100);
  const auth = JSON.parse(fs.readFileSync(r.snowlumaAuth, 'utf8'));
  assert.equal(auth.password, 'x-test-pass');
  const cfgText = fs.readFileSync(path.join(project, 'config.json'), 'utf8');
  assert.ok(!cfgText.includes('x-test-pass'), '密码不应写进 config.json');
  assert.ok(!cfgText.includes('snowlumaPassword'), '密码字段不应进 config.json');
});

t('saveSetupConfig 支持面板机器人 QQ 号（botQQ）校验', () => {
  const r = core.saveSetupConfig(project, { ownerQQ: '10001', allow: { private: ['10001'] }, panel: { botQQ: '1000000001' } });
  assert.ok(r.panelConfig && fs.existsSync(r.panelConfig));
  assert.equal(JSON.parse(fs.readFileSync(r.panelConfig, 'utf8')).botQQ, '1000000001');
  assert.throws(() => core.saveSetupConfig(project, { panel: { botQQ: 'abc' } }), /QQ/);
});

t('saveSetupConfig 创建备份并可读取回', () => {
  fs.writeFileSync(path.join(project, 'config.json'), JSON.stringify({ existing: true }));
  const r = core.saveSetupConfig(project, { ownerQQ: '10001', allow: { private: ['10001'] } });
  assert.ok(r.backup && fs.existsSync(r.backup));
  const saved = JSON.parse(fs.readFileSync(path.join(project, 'config.json'), 'utf8'));
  assert.equal(saved.existing, true);
  assert.equal(saved.ownerQQ, '10001');
  assert.deepEqual(saved.allow.private, ['10001']);
});

t('记忆导出 → 导入 roundtrip，替换模式备份且不覆盖配置', () => {
  fs.writeFileSync(path.join(project, 'data', '记忆', 'mind_graph.json'), JSON.stringify({ nodes: [{ id: 'a', text: '记得的事' }], edges: [] }));
  fs.writeFileSync(path.join(project, 'data', '日记', '日记.jsonl'), JSON.stringify({ text: '今天' }) + '\n');
  fs.writeFileSync(path.join(project, 'data', '关系', 'relations.json'), JSON.stringify({ people: {} }));
  fs.writeFileSync(path.join(project, 'config.json'), JSON.stringify({ ownerQQ: '10001' }));
  const pkg = core.createMemoryExport(project, {});
  assert.equal(pkg.format, 'xiongmao-memory-export');
  assert.equal(pkg.files.length, 3);
  const serialized = JSON.stringify(pkg);
  assert.ok(!serialized.includes('authToken'));
  fs.writeFileSync(path.join(project, 'data', '记忆', 'mind_graph.json'), JSON.stringify({ nodes: [], edges: [] }));
  const r = core.importMemoryPackage(project, {}, pkg, { replace: true });
  assert.equal(r.files, 3);
  assert.ok(r.backup && fs.existsSync(path.join(r.backup, '记忆', 'mind_graph.json')));
  const restored = JSON.parse(fs.readFileSync(path.join(project, 'data', '记忆', 'mind_graph.json'), 'utf8'));
  assert.equal(restored.nodes[0].text, '记得的事');
  assert.equal(JSON.parse(fs.readFileSync(path.join(project, 'config.json'), 'utf8')).ownerQQ, '10001');
});

t('分享导出含隐私提示字段', () => {
  const pkg = core.createMemoryExport(project, {});
  assert.ok(pkg.note.includes('隐私'));
});

t('拒绝路径穿越、未知目录、重复路径与坏包', () => {
  const good = core.createMemoryExport(project, {});
  const base = JSON.parse(JSON.stringify(good));
  for (const badPath of ['../evil.json', '记忆/../../evil.json', '配置/config.json', '记忆//x', '记忆/./x', 'C:/x', '记忆\\..\\x', '其他/x']) {
    const bad = structuredClone(base); bad.files = [{ path: badPath, data: 'eA==' }];
    assert.throws(() => core.importMemoryPackage(project, {}, bad), /非法|穿越|未知|格式|越界|重复/);
  }
  const dup = structuredClone(base); dup.files.push({ ...dup.files[0] });
  assert.throws(() => core.importMemoryPackage(project, {}, dup), /重复/);
  assert.throws(() => core.importMemoryPackage(project, {}, { format: 'else', version: 1, files: [] }), /有效/);
  const bad64 = structuredClone(base); bad64.files[0].data = '!!!!';
  assert.throws(() => core.importMemoryPackage(project, {}, bad64), /base64/);
});

await ta('环境检测回执不泄露令牌，且能报告未就绪', async () => {
  const cfg = { dsh: { baseUrl: 'http://127.0.0.1:3080', authToken: 'T0P-SECRET' }, snowluma: { httpUrl: 'http://127.0.0.1:3000', wsUrl: 'ws://127.0.0.1:3099', accessToken: 'SL-SECRET' } };
  const env = await core.checkEnvironment(cfg, { probeTcp: async () => false, probeHttp: async () => ({ ok: false, error: 'down' }), nodeVersion: '24.22.1' });
  assert.equal(env.ready, false);
  assert.ok(!JSON.stringify(env).includes('T0P-SECRET'));
  assert.ok(!JSON.stringify(env).includes('SL-SECRET'));
  assert.ok(env.checks.some(c => c.id === 'dsh' && c.ok === false));
  assert.equal(env.node.ok, true);
});

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
console.log('\n' + pass + '/' + (pass + failed) + ' 通过');
process.exit(failed ? 1 : 0);
