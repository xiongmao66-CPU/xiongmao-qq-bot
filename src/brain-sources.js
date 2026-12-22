// brain-sources.js（2026-11-12）：把**我们已有的数据**翻译成上游脑图能吃的形状。
//
// 上游脑图的快照只认四路来源：ltm（长时账本）、rag（chunk/sum/ent/note）、persona（人格情绪）、diary。
// 我们本地没有 long-memory / memory-rag / persona 那三套，但对应的数据其实是有的，只是换了存放方式：
//
//   长时账本 ltm   ← 识海 mind_graph.json 的节点（kind/level/status/dueAt 都有）
//   摘要 sum       ← 会话摘要 digests.jsonl（按天归成 chunk，一条摘要是挂在该 chunk 下的 sum）
//   图谱 ent/rel   ← 识海节点的 tags + 节点之间的边
//   候选 note      ← 识海中 status=candidate 的条目（她自己推断、还没确认的）
//   情绪 persona   ← data/关系/relations.json（stage / closeness / trust / possessiveness）
//
// 设计约束：全部只读、全部 try/catch，任何一路坏了只让那一路空着，不影响桥接和脑图其余部分。
import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 86400000;
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const ymd = (t) => new Date(Number(t) || 0).toLocaleDateString('sv-SE');

export function createBrainSources({ root, dataDir = null, cfg = {}, loadGraph, strengthOf, log = () => {} }) {
  const ownerQQ = String(cfg?.ownerQQ || '');
  // dataDir 可覆盖：生产是 <项目>/data，测试给临时目录（原来写死 data/ 没法测）
  const DATA = dataDir || path.join(root, 'data');
  const digestFile = path.join(DATA, '记忆', '会话摘要.jsonl');
  const relationFile = path.join(DATA, '关系', 'relations.json');

  function readJson(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; }
  }

  function readNodes() {
    try {
      const g = loadGraph();
      return Array.isArray(g?.nodes) ? g.nodes : [];
    } catch (e) {
      log(`[brain] 识海读取失败（长时账本/图谱这次为空）：${e?.message ?? e}`);
      return [];
    }
  }

  function readDigests() {
    try {
      const raw = fs.readFileSync(digestFile, 'utf8');
      const out = [];
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        let r; try { r = JSON.parse(line); } catch { continue; }
        const text = clip(r?.text, 300);
        if (!text) continue;
        out.push({ at: Number(r.at) || 0, key: String(r.key || ''), kind: String(r.kind || 'digest'), text });
      }
      return out;
    } catch { return []; }
  }

  /**
   * 识海 → 长时账本条目（id 会用 ltm: 前缀，正是脑图 NODE_RE 认的形状）。
   *
   * 2026-11-12 同步调整：只有**当前可用**的记忆（active）才进账本。
   * - candidate（她自己推断、还没确认）→ 走 note（内省区），不冒充已确认的记忆
   * - superseded / invalidated（被取代、被判错）→ 不进球，它们已不是「现在的记忆」
   * 这样脑图上看到的就是「她此刻真的记得的东西」，和识海的状态机保持一致。
   */
  function ltmAdapter() {
    const all = readNodes().filter((n) => n && n.text);
    const items = all
      .filter((n) => {
        const st = String(n.status || 'active');
        return st === 'active' || st === 'confirmed';
      })
      .map((n) => ({
        id: n.id,
        text: clip(n.text, 300),
        cat: String(n.kind || 'note'),
        at: new Date((Number(n.created) || 0) * 1000).toISOString(),
        core: n.level === 'core',
        scope: 'private',
        sourceKey: ownerQQ ? `private:${ownerQQ}` : null,
        status: 'active',
        due: n.dueAt || null,
        _node: n,
      }));
    return {
      listPeople: () => (ownerQQ ? [{ userId: ownerQQ }] : []),
      personView: (uid) => (String(uid) === ownerQQ ? { name: '熊猫', items } : null),
      archiveKeys: () => (ownerQQ ? [`private:${ownerQQ}`] : []),
    };
  }

  /** 某条账本条目的遗忘曲线状态（牢固度/冻结），给脑图上的节点上色。 */
  function ltmDecayOf(it) {
    try {
      const st = strengthOf ? strengthOf(it?._node ?? {}) : null;
      if (!st) return null;
      return {
        R: Math.round(st.R * 1000) / 1000,
        S: Math.round(st.S * 10) / 10,
        frozen: !!st.frozen,
        exempt: !!st.exempt,
      };
    } catch { return null; }
  }

  /** 会话摘要 + 识海标签/边 → chunk / sum / ent / note 四类图节点。 */
  function ragAdapter() {
    const digests = readDigests();
    const nodes = readNodes();

    // 按天归块：同一天的摘要挂在一个 chunk 下
    const byDay = new Map();
    for (const d of digests) {
      const day = ymd(d.at);
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(d);
    }
    const chunks = [...byDay.entries()].map(([day, list]) => ({
      chunk_id: `d${day}`,
      key: list[0]?.key || null,
      t_start: Math.min(...list.map((x) => x.at)),
      t_end: Math.max(...list.map((x) => x.at)),
      day,
      title: `${day} 的对话`,
      n_msgs: list.length,
      speaker_names: ['熊猫', '鲲澜'],
    }));

    const summaries = digests.map((d, i) => ({
      summary_id: `s${i}_${d.at}`,
      key: d.key || null,
      chunk_id: `d${ymd(d.at)}`,
      day: ymd(d.at),
      t_end: d.at,
      title: clip(d.text, 20),
      summary: d.text,
      importance: null,
      valence: null,
    }));

    // 标签当实体，识海的边当实体关系 —— 这就是「图谱」那一片
    const tagCount = new Map();
    for (const n of nodes) for (const t of (n.tags || [])) {
      const key = clip(t, 24);
      if (key) tagCount.set(key, (tagCount.get(key) || 0) + 1);
    }
    const entities = [...tagCount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 80)
      .map(([name, count]) => ({ entity_id: name, name, type: 'tag', n: count }));

    const tagOf = new Map();
    for (const n of nodes) {
      const t = (n.tags || [])[0];
      if (n?.id && t) tagOf.set(n.id, clip(t, 24));
    }
    const relations = [];
    const seenRel = new Set();
    try {
      const g = loadGraph();
      for (const e of g?.edges ?? []) {
        if (!Array.isArray(e)) continue;
        const a = tagOf.get(e[0]);
        const b = tagOf.get(e[1]);
        if (!a || !b || a === b) continue;
        const sig = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seenRel.has(sig)) continue;
        seenRel.add(sig);
        relations.push({ src_id: a, dst_id: b, relation: '共现', key: ownerQQ ? `private:${ownerQQ}` : null });
        if (relations.length >= 160) break;
      }
    } catch {}

    // 候选记忆 → note（内省区：她自己推断、还没确认的那些）
    const notes = nodes
      .filter((n) => n && n.text && n.status === 'candidate')
      .slice(0, 60)
      .map((n) => ({
        note_id: n.id,
        text: clip(n.text, 200),
        cat: String(n.kind || 'note'),
        key: ownerQQ ? `private:${ownerQQ}` : null,
        created_at: (Number(n.created) || 0) * 1000,
        state: 'pending',
      }));

    return {
      enabled: () => true,
      graph: async () => ({
        ok: true,
        chunks,
        summaries,
        entities,
        summary_entities: [],
        relations,
        notes,
      }),
    };
  }

  /**
   * 日记：秀给脑图看的那份要 {t,title,text} 形状，而我们的 `data/日记/日记.jsonl` 是中文键。
   * 这里在 `state/brain/diary/index.jsonl` 生成一份兼容副本（源文件更新了才重写），
   * 原日记一个字节都不动。
   */
  function diaryDirCompat() {
    const outDir = path.join(root, 'state', 'brain', 'diary');
    const outFile = path.join(outDir, 'index.jsonl');
    const src = path.join(DATA, '日记', '日记.jsonl');
    try {
      const st = fs.statSync(src);
      let fresh = false;
      try { fresh = fs.statSync(outFile).mtimeMs >= st.mtimeMs; } catch {}
      if (!fresh) {
        const rows = [];
        for (const line of fs.readFileSync(src, 'utf8').split(/\r?\n/)) {
          if (!line.trim()) continue;
          let r; try { r = JSON.parse(line); } catch { continue; }
          const time = String(r['时间'] || '');
          const t = Date.parse(time.replace(/\//g, '-').replace(' ', 'T')) || 0;
          if (!t) continue;
          rows.push({ t, title: String(r['标题'] || ''), text: String(r['内容'] || '') });
        }
        rows.sort((a, b) => a.t - b.t);
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(outFile, rows.map((x) => JSON.stringify(x)).join('\n') + (rows.length ? '\n' : ''), 'utf8');
      }
      return outDir;
    } catch {
      return path.join(DATA, '日记'); // 转换失败就原样给，脑图那一路空着不影响别的
    }
  }

  /** 关系档位 → 人格「情绪」区（只喂数字，不喂聊天内容）。 */
  function personaAdapter() {
    const j = readJson(relationFile, null);
    const people = j?.people && typeof j.people === 'object' ? j.people : {};
    const rows = Object.entries(people).map(([id, v]) => ({ id, ...(v || {}) }));
    if (!rows.length) return null;
    const main = rows.find((r) => r.id === 'owner') || rows[0];
    return {
      console: {
        status: () => ({
          initialized: true,
          core: { traits: {}, character: {} },
          emotion: {
            core: {
              closeness: Number(main?.closeness) || 0,
              trust: Number(main?.trust) || 0,
              possessiveness: Number(main?.possessiveness) || 0,
            },
          },
        }),
        people: () => rows.map((r) => ({
          userId: r.id === 'owner' ? ownerQQ : String(r.id),
          name: r.id === 'owner' ? '熊猫' : String(r.id),
          stage: r.stage ?? null,
          intimacy: Number(r.closeness) || 0,
          trust: Number(r.trust) || 0,
          familiarity: Number(r.closeness) || 0,
          lastSeenAt: Number(r.lastSeen) || Number(r.updatedAt) || 0,
        })).filter((p) => /^\d{1,15}$/.test(String(p.userId))),
      },
    };
  }

  return { ltm: ltmAdapter, ltmDecayOf, rag: ragAdapter, persona: personaAdapter, diaryDir: diaryDirCompat };
}