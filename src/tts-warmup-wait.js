// 面板「启用语音模型」（可选项，不随「启动全部」自动拉起）把 GPT-SoVITS 放后台加载时，launcher 会写 tts-warmup.json。
// 桥接在标记有效期内等 TTS 真正就绪（端口已监听 + /health loaded）再发 /say，
// 避免加载窗口内语音合成失败被降级成文字（2026-12-26）。
import fs from 'node:fs';

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {object} o
 * @param {string} o.file       launcher 写的 tts-warmup.json 绝对路径
 * @param {string} o.ttsUrl     say 地址（如 http://127.0.0.1:3211/say），/health 取同源
 * @param {Function} [o.log]    日志函数
 * @return {Promise<boolean>}   是否等到了就绪（false=没有标记/已过期/加载失败或取消/超时）
 */
export async function waitForTtsWarmup({
  file,
  ttsUrl,
  log = () => {},
  timeoutMs = 60000,
  pollMs = 300,
  fetchImpl = (...args) => fetch(...args),
  sleep = defaultSleep,
  now = () => Date.now(),
} = {}) {
  const startedAt = now();
  let rec;
  try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return false; }
  const exp = Number(rec?.expiresAt || 0);
  if (!exp || exp <= startedAt) return false;
  let healthUrl;
  try { healthUrl = new URL('/health', ttsUrl).toString(); } catch { return false; }
  const deadline = Math.min(exp, startedAt + timeoutMs);
  log(`[voice] 语音模型后台加载中，等就绪再合成（最多 ${((deadline - startedAt) / 1000).toFixed(0)}s）`);
  const probe = async () => {
    try {
      const r = await fetchImpl(healthUrl, { signal: AbortSignal.timeout(1500) });
      if (r && r.ok) {
        const j = await r.json().catch(() => null);
        if (j && j.ok !== false && j.model_loaded !== false && j.guard?.state === 'loaded' && !j.busy) return true;
      }
    } catch {}
    return false;
  };
  let tries = 0;
  while (now() < deadline) {
    const marker = fs.existsSync(file);
    if (await probe()) {
      log(`[voice] 语音模型已就绪（等了 ${((now() - startedAt) / 1000).toFixed(1)}s），按语音合成`);
      return true;
    }
    // 标记刚被 launcher 清掉：它是在「就绪后」才删标记的 —— 上面这次探测若也没中就说明
    // 加载失败/被停止，不再等；若刚好就绪（探测成功）上面已经 return true 了。
    if (!marker) break;
    tries++;
    await sleep(tries < 12 ? pollMs : 600);
  }
  log(`[voice] 等语音模型就绪结束（${((now() - startedAt) / 1000).toFixed(1)}s），本次按原逻辑继续`);
  return false;
}
