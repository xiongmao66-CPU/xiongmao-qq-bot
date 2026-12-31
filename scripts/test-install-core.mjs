// 面板内置安装/更新逻辑回归（纯本地，不访问网络、不触碰真实安装目录）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as core from '../launcher/install-core.mjs';
import * as setup from '../installer/apply-update.mjs';

let pass = 0, failed = 0;
function t(name, fn) { try { fn(); pass++; console.log('✅ ' + name); } catch (e) { failed++; console.log('❌ ' + name + ' — ' + (e?.message ?? e)); } }
async function ta(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { failed++; console.log('❌ ' + name + ' — ' + (e?.message ?? e)); } }

t('Node 版本门槛与安装器一致', () => {
  assert.equal(core.checkNodeVersion('22.12.9').ok, false);
  assert.equal(core.checkNodeVersion('22.13.0').ok, true);
  assert.equal(core.checkNodeVersion('v24.22.1').ok, true);
  assert.equal(core.checkNodeVersion('abc').ok, false);
});

t('版本比较：只在新版大于当前版时提示更新', () => {
  assert.equal(core.isNewerVersion('v0.4.0', '0.3.1'), true);
  assert.equal(core.isNewerVersion('v0.3.1', '0.3.1'), false);
  assert.equal(core.isNewerVersion('v0.3.0', '0.3.1'), false);
  assert.equal(core.isNewerVersion('', '0.3.1'), false);
});

t('从 Release 资产里挑出源码包与校验文件', () => {
  const rel = { tag_name: 'v0.4.0', assets: [
    { name: 'xiongmao-qq-bot-setup.exe', browser_download_url: 'https://x/setup.exe', size: 12 },
    { name: 'xiongmao-qq-bot-source.zip', browser_download_url: 'https://x/src.zip', size: 34 },
    { name: 'SHA256SUMS.txt', browser_download_url: 'https://x/sums.txt', size: 5 },
  ] };
  const s = core.releaseSummary(rel);
  assert.equal(s.tag, 'v0.4.0');
  assert.equal(s.asset.url, 'https://x/src.zip');
  assert.equal(s.checksums.url, 'https://x/sums.txt');
  assert.equal(core.pickSourceAsset({ assets: [] }), null);
});

await ta('fetchLatestRelease 在 HTTP 失败时抛错', async () => {
  let called = 0;
  await assert.rejects(() => core.fetchLatestRelease({ fetchImpl: async () => { called++; return { ok: false, status: 503 }; } }), /HTTP 503/);
  assert.equal(called, 1);
});

t('受保护路径：配置/记忆/状态/密钥不覆盖，源码文件覆盖', () => {
  for (const p of ['config.json', 'scripts/privacy-rules.json', 'package-lock.json', 'data/日记/日记.jsonl', 'state/console-token',
    'launcher/.panel-token', 'launcher/.snowluma-auth.json', 'launcher/panel.config.json', 'launcher/tts-model.json',
    'node_modules/x/index.js', 'local-embed/models/a.onnx', 'roles/x.md', 'audio/x.wav', '.git/config', 'skills/xiongmao-tbgjx/insult-quotes.json']) {
    assert.equal(core.isProtected(p), true, p + ' 应受保护');
  }
  for (const p of ['package.json', 'src/bridge.js', 'launcher/index.html', 'launcher/server.mjs', 'launcher/install-core.mjs', 'start.bat', 'docs/SETUP.md']) {
    assert.equal(core.isProtected(p), false, p + ' 应可覆盖');
  }
});

t('installFromDir 只覆盖源码文件，跳过受保护文件', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-install-core-'));
  const src = path.join(tmp, 'src'), dst = path.join(tmp, 'dst');
  fs.mkdirSync(path.join(src, 'launcher'), { recursive: true });
  fs.mkdirSync(path.join(src, 'src'), { recursive: true });
  fs.writeFileSync(path.join(src, 'package.json'), '{"version":"0.4.0"}');
  fs.writeFileSync(path.join(src, 'src', 'bridge.js'), 'new-bridge');
  fs.writeFileSync(path.join(src, 'launcher', 'index.html'), 'new-index');
  fs.writeFileSync(path.join(src, 'config.json'), '{"evil":true}');
  fs.mkdirSync(path.join(src, 'data'), { recursive: true });
  fs.writeFileSync(path.join(src, 'data', 'keep.txt'), 'x');
  fs.mkdirSync(path.join(dst, 'data'), { recursive: true });
  fs.writeFileSync(path.join(dst, 'config.json'), '{"ownerQQ":"10001"}');
  fs.writeFileSync(path.join(dst, 'data', 'keep.txt'), 'user-data');
  const r = core.installFromDir(src, dst, { log: () => {} });
  assert.equal(r.copied, 3);
  assert.equal(r.skipped, 2);
  assert.equal(fs.readFileSync(path.join(dst, 'package.json'), 'utf8'), '{"version":"0.4.0"}');
  assert.equal(fs.readFileSync(path.join(dst, 'src', 'bridge.js'), 'utf8'), 'new-bridge');
  assert.equal(fs.readFileSync(path.join(dst, 'config.json'), 'utf8'), '{"ownerQQ":"10001"}');
  assert.equal(fs.readFileSync(path.join(dst, 'data', 'keep.txt'), 'utf8'), 'user-data');
  fs.rmSync(tmp, { recursive: true, force: true });
});

t('parseChecksums 解析 SHA256SUMS 与 hashes', () => {
  const h = 'a'.repeat(64);
  const m = core.parseChecksums(h + '  xiongmao-qq-bot-source.zip\n' + 'b'.repeat(64) + ' *other.zip\n');
  assert.equal(m['xiongmao-qq-bot-source.zip'], h);
  assert.equal(m['other.zip'], 'b'.repeat(64));
});

t('extractZip 解压出顶层目录', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-install-zip-'));
  const src = path.join(tmp, 'pack', 'xiongmao-qq-bot-main');
  fs.mkdirSync(path.join(src, 'src'), { recursive: true });
  fs.writeFileSync(path.join(src, 'package.json'), '{}');
  fs.writeFileSync(path.join(src, 'src', 'a.js'), '1');
  const zip = path.join(tmp, 's.zip');
  // 用 bsdtar 打包，避免额外依赖
  execFileSync('tar', ['-a', '-cf', zip, '-C', path.join(tmp, 'pack'), 'xiongmao-qq-bot-main'], { windowsHide: true });
  const out = core.extractZip(zip, path.join(tmp, 'out'));
  assert.ok(fs.existsSync(path.join(out, 'package.json')));
  assert.ok(fs.existsSync(path.join(out, 'src', 'a.js')));
  fs.rmSync(tmp, { recursive: true, force: true });
});

await ta('installLatest：假 fetch 走完 下载→校验→解压→覆盖→npm(跳过)', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-install-latest-'));
  const project = path.join(tmp, 'project');
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, 'config.json'), '{"keep":true}');
  const pack = path.join(tmp, 'pack');
  const srcRoot = path.join(pack, 'xiongmao-qq-bot-main');
  fs.mkdirSync(path.join(srcRoot, 'launcher'), { recursive: true });
  fs.writeFileSync(path.join(srcRoot, 'package.json'), '{"version":"9.9.9"}');
  fs.writeFileSync(path.join(srcRoot, 'launcher', 'index.html'), 'new');
  fs.writeFileSync(path.join(srcRoot, 'config.json'), '{"overwrite":true}');
  const zip = path.join(tmp, 'xiongmao-qq-bot-source.zip');
  execFileSync('tar', ['-a', '-cf', zip, '-C', pack, 'xiongmao-qq-bot-main'], { windowsHide: true });
  const zbytes = fs.readFileSync(zip);
  const sums = core.sha256File(zip) + '  xiongmao-qq-bot-source.zip\n';
  const fetchImpl = async (url) => {
    if (String(url).includes('/releases/latest')) return { ok: true, json: async () => ({ tag_name: 'v9.9.9', assets: [
      { name: 'xiongmao-qq-bot-source.zip', browser_download_url: 'https://example.test/src.zip' },
      { name: 'SHA256SUMS.txt', browser_download_url: 'https://example.test/sums.txt' } ] }) };
    if (String(url) === 'https://example.test/src.zip') return { ok: true, arrayBuffer: async () => zbytes };
    if (String(url) === 'https://example.test/sums.txt') return { ok: true, text: async () => sums };
    return { ok: false, status: 404 };
  };
  const r = await core.installLatest({ projectRoot: project, fetchImpl, skipNpm: true });
  assert.equal(r.ok, true);
  assert.equal(r.tag, 'v9.9.9');
  assert.equal(fs.readFileSync(path.join(project, 'package.json'), 'utf8'), '{"version":"9.9.9"}');
  assert.equal(fs.readFileSync(path.join(project, 'launcher', 'index.html'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(project, 'config.json'), 'utf8'), '{"keep":true}');
  fs.rmSync(tmp, { recursive: true, force: true });
});

await ta('installLatest：校验和不匹配时拒绝覆盖', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-install-bad-'));
  const project = path.join(tmp, 'project');
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, 'package.json'), '{"version":"0.1.0"}');
  const zip = path.join(tmp, 'xiongmao-qq-bot-source.zip');
  fs.writeFileSync(zip, 'not a zip');
  const zbytes = fs.readFileSync(zip);
  const fetchImpl = async (url) => {
    if (String(url).includes('/releases/latest')) return { ok: true, json: async () => ({ tag_name: 'v9.9.9', assets: [
      { name: 'xiongmao-qq-bot-source.zip', browser_download_url: 'https://example.test/src.zip' },
      { name: 'SHA256SUMS.txt', browser_download_url: 'https://example.test/sums.txt' } ] }) };
    if (String(url) === 'https://example.test/src.zip') return { ok: true, arrayBuffer: async () => zbytes };
    if (String(url) === 'https://example.test/sums.txt') return { ok: true, text: async () => 'f'.repeat(64) + '  xiongmao-qq-bot-source.zip\n' };
    return { ok: false, status: 404 };
  };
  await assert.rejects(() => core.installLatest({ projectRoot: project, fetchImpl, skipNpm: true }), /校验失败/);
  assert.equal(fs.readFileSync(path.join(project, 'package.json'), 'utf8'), '{"version":"0.1.0"}');
  fs.rmSync(tmp, { recursive: true, force: true });
});


t('ensureLocalEmbedDeps：缺依赖时调用 npmInstall 补装，齐全时跳过', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-embed-deps-'));
  fs.mkdirSync(path.join(tmp, 'local-embed'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'local-embed', 'package.json'), '{"dependencies":{"@huggingface/transformers":"^4.3.2"}}');
  let called = 0;
  const fakeNpm = (dir) => { called++; fs.mkdirSync(path.join(dir, 'node_modules', '@huggingface', 'transformers'), { recursive: true }); fs.writeFileSync(path.join(dir, 'node_modules', '@huggingface', 'transformers', 'package.json'), '{}'); return { ok: true, output: '' }; };
  const r1 = core.ensureLocalEmbedDeps(tmp, { npmInstall: fakeNpm });
  assert.equal(r1.ok, true); assert.equal(r1.installed, true); assert.equal(called, 1);
  const r2 = core.ensureLocalEmbedDeps(tmp, { npmInstall: fakeNpm });
  assert.equal(r2.ok, true); assert.equal(r2.installed, false); assert.equal(called, 1);
  fs.rmSync(tmp, { recursive: true, force: true });
});


t('安装器辅助：记住上次安装目录（空/状态读写）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-setup-state-'));
  const fallback = path.join(tmp, 'default');
  assert.equal(setup.rememberInstallDir(tmp, fallback), fallback);
  const picked = path.join(tmp, 'my dir');
  setup.writeState(picked, '1.2.3', tmp);
  assert.equal(setup.rememberInstallDir(tmp, fallback), picked);
  assert.equal(setup.readState(tmp).version, '1.2.3');
  fs.rmSync(tmp, { recursive: true, force: true });
});

t('安装器辅助：覆盖旧安装时保护配置/数据，更新源码文件', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xiongmao-setup-overwrite-'));
  const src = path.join(tmp, 'src'), dst = path.join(tmp, 'dst');
  fs.mkdirSync(path.join(src, 'launcher'), { recursive: true });
  fs.mkdirSync(path.join(dst, 'data'), { recursive: true });
  fs.writeFileSync(path.join(src, 'package.json'), '{"version":"0.9.0"}');
  fs.writeFileSync(path.join(src, 'launcher', 'index.html'), 'new-ui');
  fs.writeFileSync(path.join(src, 'config.json'), '{"overwrite":true}');
  fs.writeFileSync(path.join(dst, 'package.json'), '{"version":"0.1.0"}');
  fs.writeFileSync(path.join(dst, 'config.json'), '{"keep":true}');
  fs.writeFileSync(path.join(dst, 'data', 'x.txt'), 'user');
  const r = setup.installFromDir(src, dst);
  assert.equal(r.copied, 2);
  assert.equal(fs.readFileSync(path.join(dst, 'package.json'), 'utf8'), '{"version":"0.9.0"}');
  assert.equal(fs.readFileSync(path.join(dst, 'launcher', 'index.html'), 'utf8'), 'new-ui');
  assert.equal(fs.readFileSync(path.join(dst, 'config.json'), 'utf8'), '{"keep":true}');
  assert.equal(fs.readFileSync(path.join(dst, 'data', 'x.txt'), 'utf8'), 'user');
  fs.rmSync(tmp, { recursive: true, force: true });
});

t('安装器辅助：快捷方式脚本指向 launcher\\launch-panel.vbs', () => {
  const ps = setup.makeShortcutPs1('C:/Apps/xiongmao-qq-bot');
  assert.ok(ps.includes('WScript.Shell'));
  assert.ok(ps.includes('launch-panel.vbs'));
  assert.ok(ps.includes('xiongmao-qq-bot'));
  const vbs = setup.makeLauncherVbs('C:/Apps/xiongmao-qq-bot');
  assert.ok(vbs.includes('server.mjs'));
  assert.ok(vbs.includes('http://127.0.0.1:3210/'));
  assert.ok(vbs.includes('WScript.Shell'));
});

console.log('\n' + pass + '/' + (pass + failed) + ' 通过');
process.exit(failed ? 1 : 0);