// 图库：把「聊天里收到的图」存进她的相册（2026-11-12 补的通路）。
// 用 QQ_BRIDGE_DATA 指到临时目录，绝不碰真图库。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kunlan-gallery-'));
process.env.QQ_BRIDGE_DATA = tmp;
const cache = path.join(tmp, 'media-cache');
fs.mkdirSync(cache, { recursive: true });

// 两张假图（内容是 1x1 PNG 的字节，够用）。2026-11-19 起图库按内容哈希去重，
// 两张必须内容不同，否则第二张会被判成"已经在图库里"——这里故意用两个不同字节。
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001', 'hex');
const PNG2 = Buffer.concat([PNG, Buffer.from([0x00])]);
fs.writeFileSync(path.join(cache, 'AAA111.jpg'), PNG);
fs.writeFileSync(path.join(cache, 'BBB222.png'), PNG2);
// 让 BBB222 更新一点，作为「最近收到的那张」
const later = new Date(Date.now() + 5000);
fs.utimesSync(path.join(cache, 'BBB222.png'), later, later);

const mod = await import('../src/mcp-gallery.js');
const { listChatImages, saveChatToGallery, cfgGallery } = mod;

let pass = 0;
const cases = [];
function check(name, fn) {
  try { fn(); pass += 1; cases.push(['✔', name]); } catch (e) { cases.push(['✘', name + ' —— ' + (e?.message ?? e)]); }
}
const idx = () => {
  try { return fs.readFileSync(path.join(cfgGallery().dir, '图库.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse); } catch { return []; }
};

check('能列出聊天缓存里的图（新的在前）', () => {
  const items = listChatImages(5);
  assert.equal(items.length, 2);
  assert.equal(items[0].文件, 'BBB222.png');
});

const r1 = saveChatToGallery({ reason: '他发的第一张' });
check('不填 file 时存最近收到的这张', () => {
  assert.equal(r1.ok, true);
  assert.equal(r1.用的这张, 'BBB222.png');
  const e = idx()[0];
  assert.equal(e.理由, '他发的第一张');
  assert.equal(e.来源, '聊天/BBB222.png');
});

check('存进来的文件真的落进图库目录', () => {
  const e = idx()[0];
  assert.ok(fs.existsSync(path.join(cfgGallery().dir, e.文件)));
});

const r2 = saveChatToGallery({ file: 'AAA111.jpg', reason: '这张也留', preferredName: '他拍的那张' });
check('指定 file 能存另一张并改名', () => {
  assert.equal(r2.ok, true);
  assert.equal(r2.entry.文件, '他拍的那张.jpg');
  assert.equal(idx().length, 2);
});

check('缓存里没有的图会明确拒绝并给出最近列表', () => {
  const bad = saveChatToGallery({ file: 'nope.png', reason: 'x' });
  assert.equal(bad.ok, false);
  assert.ok(Array.isArray(bad.recent));
});

check('路径穿越被挡（../ 只能取 basename）', () => {
  const bad = saveChatToGallery({ file: '../../config.json', reason: 'x' });
  assert.equal(bad.ok, false);
});

check('缓存为空时给清楚的提示', () => {
  fs.rmSync(cache, { recursive: true, force: true });
  const empty = saveChatToGallery({ reason: 'x' });
  assert.equal(empty.ok, false);
  assert.match(empty.reason, /还没有收到过图片/);
});

fs.rmSync(tmp, { recursive: true, force: true });

for (const [mark, name] of cases) console.log(mark, name);
const failed = cases.filter((c) => c[0] === '✘').length;
console.log(`\n${pass}/${cases.length} 通过`);
if (failed) process.exitCode = 1;