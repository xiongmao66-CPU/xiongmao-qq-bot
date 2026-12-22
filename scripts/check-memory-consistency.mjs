// 关系/记忆/日记一致性检查：关系档位变了，识海里的「关系状态」节点要跟着改，别留下旧说法。
// 用法：node scripts/check-memory-consistency.mjs [--apply]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const REL = path.join(ROOT, 'data', '关系', 'relations.json');
const GRAPH = path.join(ROOT, 'data', '记忆', 'mind_graph.json');
const DIARY = path.join(ROOT, 'data', '日记', '日记.jsonl');
const apply = process.argv.includes('--apply');

const rel = (() => { try { return JSON.parse(fs.readFileSync(REL, 'utf8')).people?.owner ?? {}; } catch { return {}; } })();
const stage = rel.stage ?? '未知';
const closeness = rel.closeness ?? '?';
const possessiveness = rel.possessiveness ?? '?';
// 按定性叙述比对（记忆里不报数值）
const close = closeness >= 85 ? '黏得厉害' : closeness >= 70 ? '很亲近' : closeness >= 50 ? '有点暧昧' : closeness >= 30 ? '熟了' : '还客气';
const poss = possessiveness >= 70 ? '占有欲很强' : possessiveness >= 40 ? '会吃醋' : possessiveness >= 15 ? '偶尔酸一下' : '不太会吃醋';
const trust = (rel.trust ?? 0) >= 85 ? '很信他' : (rel.trust ?? 0) >= 60 ? '信他' : (rel.trust ?? 0) >= 35 ? '还在观察' : '留着心';
const arc = { 陌生: '还只是刚认识', 熟悉: '从生疏慢慢熟了', 信任: '从客气到愿意信他', 暧昧: '从熟人走到有点说不清', 亲密: '从暧昧走到亲近', 恋人: '从养父女一路走到恋人' }[stage] ?? '一路走过来';
const want = `和老爸的关系：${arc}。现在${close}、${poss}，${trust}。`;

const graph = (() => { try { return JSON.parse(fs.readFileSync(GRAPH, 'utf8')); } catch { return { nodes: [], edges: [] }; } })();
const statusNodes = (graph.nodes ?? []).filter((n) => (n.tags ?? []).includes('关系状态'));
const stale = statusNodes.filter((n) => String(n.text ?? '').trim() !== want);
const related = (graph.nodes ?? []).filter((n) => /养父女|女儿|恋人|亲密|占有欲|关系状态/.test(String(n.text ?? '')) && !statusNodes.includes(n));

let diaryHits = 0;
try {
  const lines = fs.readFileSync(DIARY, 'utf8').split('\n').filter(Boolean).slice(-40);
  for (const l of lines) {
    const e = JSON.parse(l);
    if (/养父女|女儿|恋人|关系|占有欲/.test(`${e.标题 ?? ''} ${e.内容 ?? ''}`)) diaryHits += 1;
  }
} catch {}

console.log(`关系档位：${stage}（亲密 ${closeness} / 占有 ${possessiveness}）`);
console.log(`识海「关系状态」节点：${statusNodes.length} 条，过时 ${stale.length} 条`);
console.log(`其他提及关系阶段的节点：${related.length} 条；最近日记里提及关系：${diaryHits} 条`);

if (!apply) {
  console.log('dry-run：不改文件（加 --apply 才写入）');
  process.exit(0);
}

if (stale.length && statusNodes.length) {
  const n = statusNodes[0];
  n.text = want;
  n.updated = Math.floor(Date.now() / 1000);
  saveGraph(graph); // 走统一保存：同时重建识海.md，避免 json/md 不同步
  console.log(`已更新关系状态节点 ${n.id}`);
} else if (!statusNodes.length) {
  console.log('识海里没有关系状态节点（由桥接在档位变化时创建）');
}
