// 关系档位：把人格卡里的关系阶段落成可读的数值/档位，群聊与私聊共用同一份。
// 数值 → 档位 → 行为提示（桥接注入），清理规则与识海类似：久无互动且很淡的删掉。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 测试可以用 QQ_BRIDGE_DATA 指到临时目录；生产不设这个变量就是原来的 data/。
const DATA_ROOT = process.env.QQ_BRIDGE_DATA || path.join(ROOT, 'data');
const DIR = path.join(DATA_ROOT, '关系');
const FILE = path.join(DIR, 'relations.json');

export const STAGES = ['陌生', '熟悉', '信任', '暧昧', '亲密', '恋人'];

const DEFAULTS = {
  owner: { stage: '恋人', closeness: 80, possessiveness: 60, trust: 85 },
  group: { stage: '熟悉', closeness: 35, possessiveness: 0, trust: 40 }
};

export function relationsFile() { return FILE; }

export function loadRelations() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return { people: {}, updatedAt: 0 };
  }
}

export function saveRelations(data) {
  fs.mkdirSync(DIR, { recursive: true });
  data.updatedAt = Date.now();
  fs.writeFileSync(FILE, JSON.stringify(data, null, 1) + '\n', 'utf8');
  try { writeRelationsMarkdown(data); } catch {}
  return data;
}

/** 给人看的只读视图：关系.md（机器人读的是 relations.json，不受影响）。 */
export function writeRelationsMarkdown(data = loadRelations()) {
  const people = data.people ?? {};
  const lines = ['# 关系档位（只读，自动生成）', '', '> 机器人读的是 relations.json；这份只是给人看的排版。', ''];
  const names = Object.keys(people);
  if (!names.length) lines.push('（还没有记录）');
  for (const name of names) {
    const r = people[name];
    const label = name === 'owner' ? '老爸（owner）' : name;
    lines.push(`## ${label}`, '');
    lines.push(`- 档位：**${r.stage ?? '未知'}**`);
    lines.push(`- 亲密度：${r.closeness ?? '?'} / 100`);
    lines.push(`- 关注度：${r.possessiveness ?? '?'} / 100`);
    lines.push(`- 信任：${r.trust ?? '?'} / 100`);
    if (r.updatedAt) lines.push(`- 最后更新：${new Date(r.updatedAt).toLocaleString('zh-CN', { hour12: false })}`);
    if (r.note) lines.push(`- 备注：${r.note}`);
    lines.push('');
  }
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, '关系.md'), lines.join('\n') + '\n', 'utf8');
  return path.join(DIR, '关系.md');
}

export function getRelation(person = 'owner') {
  const data = loadRelations();
  const base = DEFAULTS[person] ?? DEFAULTS.group;
  return { ...base, lastSeen: Date.now(), ...(data.people?.[person] ?? {}) };
}

/** 更新某人关系；数值夹在 0-100，档位按阈值从数值推出来。 */
export function updateRelation({ person = 'owner', stage, closeness, possessiveness, trust, note = '' }) {
  const data = loadRelations();
  data.people ??= {};
  const cur = { ...(DEFAULTS[person] ?? DEFAULTS.group), ...(data.people[person] ?? {}) };
  cur.pending = { closeness: 0, trust: 0, possessiveness: 0, ...(cur.pending ?? {}) };
  if (typeof closeness === 'number') { cur.closeness = Math.max(0, Math.min(100, Math.round(closeness))); cur.pending.closeness = 0; }
  if (typeof possessiveness === 'number') { cur.possessiveness = Math.max(0, Math.min(100, Math.round(possessiveness))); cur.pending.possessiveness = 0; }
  if (typeof trust === 'number') { cur.trust = Math.max(0, Math.min(100, Math.round(trust))); cur.pending.trust = 0; }
  if (stage && STAGES.includes(stage)) cur.stage = stage;
  else cur.stage = stageFromCloseness(cur.closeness);
  if (note) cur.note = String(note).slice(0, 120);
  cur.updatedAt = Date.now();
  cur.lastSeen = Date.now();
  data.people[person] = cur;
  saveRelations(data);
  return cur;
}

export function stageFromCloseness(n = 0) {
  if (n >= 85) return '恋人';
  if (n >= 70) return '亲密';
  if (n >= 50) return '暧昧';
  if (n >= 30) return '信任';
  if (n >= 12) return '熟悉';
  return '陌生';
}

/** 把数值翻成定性的话：记忆和提示词都不报数字。 */
export function relationNarrative(r = getRelation('owner')) {
  const close = r.closeness >= 85 ? '黏得厉害' : r.closeness >= 70 ? '很亲近' : r.closeness >= 50 ? '有点暧昧' : r.closeness >= 30 ? '熟了' : '还客气';
  const poss = r.possessiveness >= 100 ? '关注度很高' : r.possessiveness >= 70 ? '关注度偏高' : r.possessiveness >= 40 ? '会在意' : r.possessiveness >= 15 ? '偶尔留意' : '不太会在意';
  const trust = r.trust >= 85 ? '很信他' : r.trust >= 60 ? '信他' : r.trust >= 35 ? '还在观察' : '留着心';
  return { close, poss, trust };
}

/** 桥接注入用的一行字（定性，不报数值）。 */
export function relationLine(person = 'owner') {
  const r = getRelation(person);
  const d = relationNarrative(r);
  return `【关系】对${person === 'owner' ? '老爸' : person}：${r.stage}（${d.close}，${d.poss}）`;
}

/** 记进识海的关系叙述：带上「一路怎么走过来」的层次感。 */
export function relationStory(r = getRelation('owner')) {
  const d = relationNarrative(r);
  const arc = {
    陌生: '还只是刚认识',
    熟悉: '从生疏慢慢熟了',
    信任: '从客气到愿意信他',
    暧昧: '从熟人走到有点说不清',
    亲密: '从暧昧走到亲近',
    恋人: '从养父女一路走到恋人'
  }[r.stage] ?? '一路走过来';
  return `和老爸的关系：${arc}。现在${d.close}、${d.poss}，${d.trust}。`;
}

/** 按聊天动态微调：小数先攒着，攒够 1 才落到整数上；每天只按"真正落下去的量"计上限。 */
export function bumpRelation({ person = 'owner', closeness = 0, trust = 0, possessiveness = 0, note = '' } = {}) {
  const data = loadRelations();
  data.people ??= {};
  const cur = { ...(DEFAULTS[person] ?? DEFAULTS.group), ...(data.people[person] ?? {}) };
  const day = new Date().toLocaleDateString('sv-SE');
  const budget = cur.budget && cur.budget.day === day ? cur.budget : { day, closeness: 0, trust: 0, possessiveness: 0 };
  const pending = { closeness: 0, trust: 0, possessiveness: 0, ...(cur.pending ?? {}) };
  const capClose = 6, capTrust = 4, capPoss = 5;

  // 为什么不再直接 val+delta：增量多是 0.03 / 0.2 这种小数，四舍五入会把它整个吃掉，
  // 结果"每天聊一百句一点不涨、预算却被扣光"。现在小数攒在 pending 里，攒够整数才落盘；
  // 每日上限按落下去的整数算，超出的整数直接丢弃（上限是硬上限，不跨天补发）。
  const step = (val, delta, used, cap, frac) => {
    let p = (Number(frac) || 0) + (Number(delta) || 0);
    const whole = Math.trunc(p);
    let next = val;
    let nextUsed = Number(used) || 0;
    if (whole !== 0) {
      const room = whole > 0 ? Math.max(0, cap - nextUsed) : Math.max(0, cap + nextUsed);
      const move = Math.sign(whole) * Math.min(Math.abs(whole), room);
      const raw = val + move;
      next = Math.max(0, Math.min(100, raw));
      nextUsed += next - val;
      p -= whole;                 // 整数部分不管落没落下去都清掉
      if (next !== raw) p = 0;    // 顶到 0/100 就别再攒了
    }
    return { next, used: nextUsed, pending: p };
  };

  const a = step(Number(cur.closeness) || 0, closeness, budget.closeness, capClose, pending.closeness);
  const b = step(Number(cur.trust) || 0, trust, budget.trust, capTrust, pending.trust);
  const c = cur.pinnedPossessiveness
    ? { next: Number(cur.possessiveness) || 100, used: budget.possessiveness, pending: 0 }
    : step(Number(cur.possessiveness) || 0, possessiveness, budget.possessiveness, capPoss, pending.possessiveness);

  const tidy = (n) => Math.round(n * 1000) / 1000;
  cur.closeness = Math.round(a.next);
  cur.trust = Math.round(b.next);
  cur.possessiveness = Math.round(c.next);
  cur.budget = { day, closeness: tidy(a.used), trust: tidy(b.used), possessiveness: tidy(c.used) };
  cur.pending = { closeness: tidy(a.pending), trust: tidy(b.pending), possessiveness: tidy(c.pending) };
  cur.stage = stageFromCloseness(cur.closeness);
  cur.updatedAt = Date.now();
  cur.lastSeen = Date.now();
  if (note) cur.note = String(note).slice(0, 120);
  data.people[person] = cur;
  saveRelations(data);
  return cur;
}

/** 清理：90 天没互动、亲密度 < 30 的非 owner 条目删掉；owner 永不删。 */
export function pruneRelations({ days = 90, minCloseness = 30, now = Date.now(), dryRun = false } = {}) {
  const data = loadRelations();
  const people = data.people ?? {};
  const kept = {};
  let removed = 0;
  for (const [name, r] of Object.entries(people)) {
    const last = Number(r.lastSeen || r.updatedAt || 0);
    const idleDays = last ? (now - last) / 86400000 : 999;
    const drop = name !== 'owner' && idleDays > days && Number(r.closeness || 0) < minCloseness;
    if (drop) { removed += 1; continue; }
    kept[name] = r;
  }
  if (!dryRun && removed) {
    data.people = kept;
    saveRelations(data);
  }
  return { before: Object.keys(people).length, after: Object.keys(kept).length, removed, dryRun };
}
