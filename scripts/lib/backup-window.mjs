import fs from 'node:fs';
import path from 'node:path';

// Match maybeBackup() in the bridge: a cycle starts at 05:00 local time.
export function backupDay(now = new Date()) {
  const d = new Date(now);
  if (d.getHours() < 5) d.setDate(d.getDate() - 1);
  const two = n => String(n).padStart(2, '0');
  return String(d.getFullYear()) + two(d.getMonth()+1) + two(d.getDate());
}

export function inspectBackup(root, now, recordedDay, stat = fs.statSync) {
  const day = backupDay(now);
  const files = ['mind_graph.json', '会话摘要.jsonl', '日记.jsonl', 'social-v2.json'];
  const missing = files.filter(name => {
    try {
      const file = stat(path.join(root,'data','备份',day,name));
      return !file.isFile() || !file.size;
    } catch { return true; }
  });
  const matched = recordedDay === day;
  const detail = [day + ' 周期（05:00 切换）', (files.length - missing.length) + '/' + files.length + ' 非空',
    !matched && '完成标记不一致', missing.length && '缺失或为空：' + missing.join('、')].filter(Boolean).join('，');
  return {day, missing, detail, ok:matched && missing.length === 0};
}
