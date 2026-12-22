// 2026-11-13：群聊模型降级链——loadChainState/saveChainState 落盘实现（供 bridge 引用）。
import fs from 'node:fs';
import path from 'node:path';
import { emptyState, normalizeState } from './model-chain.js';

/** 读链状态；文件不存在/损坏一律返回空状态（绝不因此卡住群聊）。 */
export function loadChainState(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return normalizeState(raw);
  } catch { return emptyState(); }
}

/** 原子写链状态（先写临时文件再 rename，避免断电写坏）。 */
export function saveChainState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch { return false; }
}