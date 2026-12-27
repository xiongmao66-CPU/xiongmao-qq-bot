import {visibleCursor} from './conversation-policy.js';

// The wire budget is measured in JS code units (including JSON escapes).
// Serialize each candidate once. Only three scalar fields change on append.
export function makeSnapshot(st, { context, unread, recent, now, clock, age, compact }) {
  if (context.inlineWakeMessages === false || (!unread && !recent)) return null;
  function size(name, fallback, min, max) {
    const value = Number(context[name] ?? fallback);
    return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
  }
  const maxChars = size('wakeMaxChars', 6000, 500, 20000);
  const maxUnread = size('wakeMessageLimit', 12, 1, 100);
  const maxRecent = size('wakeRecentLimit', 4, 0, 20);
  const newest = st.unread.findLast(m => m && !m.isSelf);
  const newestAgo = newest && age(newest.time, now);
  const cursor = visibleCursor(st);
  const packet = {
    messages: [], recent: [], now: clock(now), ...(newestAgo ? {newestAgo} : {}),
    unreadCount: st.unread.length, includedUnreadCount: 0, readThroughSeq: cursor,
    partial: st.unread.length > 0
  };
  let used = JSON.stringify(packet).length;
  const seen = new Set(st.modelSeenSeqs || []);
  function add(field, msg) {
    const item = compact(msg, {now});
    const list = packet[field];
    const count = packet.messages.length + Number(field === 'messages');
    const partial = count < packet.unreadCount;
    if (Number.isSafeInteger(item.seq) && item.seq > 0) seen.add(item.seq);
    let through = packet.readThroughSeq;
    while (through < st.lastUnreadSeq && seen.has(through + 1)) through++;
    const cost = JSON.stringify(item).length + Number(list.length > 0)
      + String(count).length - String(packet.includedUnreadCount).length
      + String(through).length - String(packet.readThroughSeq).length
      + Number(!partial) - Number(!packet.partial);
    if (used + cost > maxChars) {
      if (!st.modelSeenSeqs?.has(item.seq)) seen.delete(item.seq);
      return false;
    }
    used += cost;
    list.push(item);
    packet.includedUnreadCount = count;
    packet.readThroughSeq = through;
    packet.partial = partial;
    return true;
  }
  if (unread) for (const msg of st.unread.slice(0, maxUnread)) if (!add('messages',msg)) break;
  if (recent && maxRecent) {
    const outstanding = new Set(st.unread.map(m=>m.seq));
    for (let i=st.recentMessages.length-1; i>=0 && packet.recent.length<maxRecent; i--) {
      const msg = st.recentMessages[i];
      if (Number.isSafeInteger(msg.seq) && outstanding.has(msg.seq)) continue;
      if (!add('recent',msg)) break;
    }
    packet.recent.reverse();
  }
  return packet;
}

// Preserve whole entries and their section headings. Never mutate stored notes.
export function boundNotes(block, budget = 700) {
  if (block.length <= budget) return block;
  const groups = [];
  for (const row of block.split('\n')) {
    if (row.startsWith('【')) groups.push({head:row, rows:[], picked:[]});
    else if (groups.length && row.startsWith('- ')) groups.at(-1).rows.push(row);
  }
  let remaining = budget + 1;
  while (groups.some(g=>g.rows.length)) {
    for (const g of groups) {
      const row = g.rows.pop(); if (!row) continue;
      const cost = row.length + 1 + (g.picked.length ? 0 : g.head.length + 1);
      if (cost > remaining) continue;
      remaining -= cost; g.picked.unshift(row);
    }
  }
  return groups.flatMap(g=>g.picked.length ? [g.head,...g.picked] : []).join('\n');
}

export function allowedMemory(item, key, owner, sensitive) {
  if (!item) return false;
  const source = String(item.sourceKey ?? item.key ?? '');
  if (/^group:/.test(source) && source !== key) return false;
  if (/^private:/.test(source) && source !== key) return false;
  if (owner) return true;
  if (item.private === true || ['private','owner'].includes(item.visibility) || item.scope === 'private') return false;
  if (Array.isArray(item.tags) && item.tags.some(x=>['私密','亲密','仅本人'].includes(x))) return false;
  return !sensitive([item.text,item.title,item.content,item.标题,item.内容,...(Array.isArray(item.refs) ? item.refs : [])].filter(Boolean).join(' '));
}
