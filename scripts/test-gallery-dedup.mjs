// 回归测试：图库按内容去重（2026-11-19）。
// 只测纯函数，不碰真实图库：用系统临时目录造两个同名内容不同的容器。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

globalThis.__mcpHostMode = true; // 阻止模块顶层去连 stdio
const mod = await import('../src/mcp-gallery.js');

test('同一张图换名字不影响判重（内容哈希）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-dedup-'));
  const gallery = path.join(tmp, 'gallery');
  fs.mkdirSync(gallery, { recursive: true });
  const src = path.join(tmp, 'a.jpg');
  const bytes = Buffer.from('fake-image-content-for-dedup-test');
  fs.writeFileSync(src, bytes);
  // 图库里先放一份（不同文件名）
  fs.writeFileSync(path.join(gallery, '已存过的名字.jpg'), bytes);
  const dup = mod.duplicateInGallery(gallery, src);
  assert.ok(dup, '应该识别为重复');
  assert.equal(dup.existing, '已存过的名字.jpg');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('不同内容不算重复', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-dedup2-'));
  const gallery = path.join(tmp, 'gallery');
  fs.mkdirSync(gallery, { recursive: true });
  fs.writeFileSync(path.join(gallery, 'x.jpg'), Buffer.from('one'));
  const src = path.join(tmp, 'b.jpg');
  fs.writeFileSync(src, Buffer.from('two'));
  assert.equal(mod.duplicateInGallery(gallery, src), null);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('首次调用会补建哈希索引文件', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-dedup3-'));
  const gallery = path.join(tmp, 'gallery');
  fs.mkdirSync(gallery, { recursive: true });
  fs.writeFileSync(path.join(gallery, 'only.jpg'), Buffer.from('only-one'));
  const src = path.join(tmp, 'c.jpg');
  fs.writeFileSync(src, Buffer.from('only-one'));
  mod.duplicateInGallery(gallery, src);
  assert.ok(fs.existsSync(path.join(gallery, '.sha256-index.json')), '应生成 .sha256-index.json');
  fs.rmSync(tmp, { recursive: true, force: true });
});
