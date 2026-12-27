// Conversation-local rules, with no dependency on the bridge singleton.
import fs from 'node:fs';

export function audienceFor(key, owner) {
  if (/^group:[1-9]\d*$/.test(key)) return 'group';
  return /^[1-9]\d*$/.test(String(owner)) && key === 'private:' + owner ? 'owner' : 'other';
}

// Keep the preview side-effect free. Only an accepted, current delivery can
// supply a cursor. A later tool read is not part of this particular snapshot.
export function acceptSnapshot(st, packet, visibleThrough) {
  if (!packet.messages.length) return;
  const through = Math.min(packet.readThroughSeq, visibleThrough, packet.messages.at(-1).seq);
  if (Number.isSafeInteger(through) && through > (st.lastReadThroughSeq || 0)) {
    st.wakeSnapshotSeq = Math.max(st.wakeSnapshotSeq || 0, through);
  }
}

export function rewindSnapshot(st, fromSeq) {
  st.wakeSnapshotSeq = Math.min(st.wakeSnapshotSeq || 0, fromSeq - 1);
  st.modelSeenSeqs = new Set([...(st.modelSeenSeqs || [])].filter(seq => seq < fromSeq));
  st.wakeRevision = (st.wakeRevision || 0) + 1;
}

// Skip a missing prefix in constant time, then advance through contiguous receipts only.
export function visibleCursor(st, additional = []) {
  const seen = new Set(st.modelSeenSeqs || []);
  for (const msg of additional) if (Number.isSafeInteger(msg?.seq) && msg.seq > 0) seen.add(msg.seq);
  const last = Number.isSafeInteger(st.lastUnreadSeq) ? st.lastUnreadSeq : 0;
  let first = Infinity;
  for (const m of st.unread) if (Number.isSafeInteger(m?.seq) && m.seq > 0) first = Math.min(first, m.seq);
  const prior = Number.isSafeInteger(st.lastReadThroughSeq) ? st.lastReadThroughSeq : 0;
  let through = Math.max(prior, Math.min(first - 1, last));
  while (through < last && seen.has(through + 1)) through++;
  return through;
}

// Read bounded bytes, not the entire lifetime log. A leading partial UTF-8
// record is discarded; never use a broken line as evidence of activity.
export function recentToolLines(file, limit = 80, maxBytes = 128 * 1024) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes - 1);
    const buf = Buffer.alloc(size - start);
    let used = 0;
    while (used < buf.length) {
      const n = fs.readSync(fd, buf, used, buf.length - used, start + used);
      if (n === 0) break;
      used += n;
    }
    const data = buf.subarray(0, used);
    const boundary = start ? data.indexOf(10) + 1 : 0;
    if (start && !boundary) return [];
    return data.toString('utf8', boundary).split(/\r?\n/).filter(Boolean).slice(-limit);
  } finally { fs.closeSync(fd); }
}
