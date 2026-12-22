// 手机控制 MCP（stdio）——「进阶 4：给她一台手机」。
//
// 通过本机 adb 操作已连接（或 scrcpy 已连接）的安卓设备：
//   看屏幕 / 点击 / 滑动 / 按键 / 输入英文 / 打开 App。
// 安全边界：
//   · 只操作 config.phone.serial 指定的那台设备，不碰别的 adb 设备；
//   · 输入中文需要设备装 ADBKeyboard（没装会明确报错，不静默丢字）；
//   · 不提供卸载 App、清数据、改系统设置这类动作。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadConfig() {
  try {
    let t = fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8');
    if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
    return JSON.parse(t);
  } catch { return {}; }
}

function phoneCfg() {
  const c = loadConfig().phone ?? {};
  return {
    adbPath: typeof c.adbPath === 'string' && c.adbPath.trim() ? c.adbPath : 'C:\\Scrcpy\\adb.exe',
    serial: typeof c.serial === 'string' ? c.serial.trim() : '',
    shotDir: typeof c.shotDir === 'string' && c.shotDir.trim() ? path.resolve(c.shotDir) : path.join(ROOT, 'data', '手机截图'),
    maxLongEdge: Number(c.maxLongEdge) > 0 ? Number(c.maxLongEdge) : 1400,
    maxModelBytes: Number(c.maxModelBytes) > 0 ? Number(c.maxModelBytes) : 1572864,
    ffmpegPath: typeof c.ffmpegPath === 'string' && c.ffmpegPath.trim() ? c.ffmpegPath : path.join(ROOT, 'tools', 'ffmpeg', 'ffmpeg.exe')
  };
}

function adb(args, { timeoutMs = 20000, raw = false } = {}) {
  const c = phoneCfg();
  const full = [...(c.serial ? ['-s', c.serial] : []), ...args];
  return execFileSync(c.adbPath, full, { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, encoding: raw ? 'buffer' : 'utf8' });
}

function devices() {
  const out = adb(['devices', '-l']);
  return out.split('\n').slice(1).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [serial, state] = l.split(/\s+/);
    return { serial, state, raw: l };
  });
}

/** 解析屏幕尺寸（优先 wm size 的 Override size）。 */
function screenSize() {
  let out = '';
  try { out = adb(['shell', 'wm', 'size']); } catch {}
  const m = /Override size:\s*(\d+)x(\d+)/.exec(out) || /Physical size:\s*(\d+)x(\d+)/.exec(out);
  if (!m) return null;
  return { width: Number(m[1]), height: Number(m[2]) };
}

const KEYCODES = {
  back: 4, home: 3, recents: 187, menu: 82,
  enter: 66, delete: 67, tab: 61, escape: 111, space: 62,
  power: 26, wakeup: 224, sleep: 223,
  volume_up: 24, volume_down: 25, mute: 164,
  up: 19, down: 20, left: 21, right: 22,
  play_pause: 85, camera: 27
};

/** 截图 -> 压缩为模型可吃的 jpg（必要时用 ffmpeg 缩放）。 */
function screenshotForModel() {
  const c = phoneCfg();
  const png = adb(['exec-out', 'screencap', '-p'], { timeoutMs: 30000, raw: true });
  if (!png || png.length < 100) throw new Error('截图失败（设备可能锁屏或断连）');
  fs.mkdirSync(c.shotDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
  const pngPath = path.join(c.shotDir, `shot-${stamp}.png`);
  fs.writeFileSync(pngPath, png);
  let jpgPath = path.join(c.shotDir, 'last.jpg');
  try {
    execFileSync(c.ffmpegPath, ['-y', '-loglevel', 'error', '-i', pngPath, '-vf', `scale='min(${c.maxLongEdge},iw)':-2`, '-frames:v', '1', '-q:v', '3', jpgPath], { timeout: 20000, stdio: 'ignore' });
  } catch {
    jpgPath = pngPath; // 没 ffmpeg 就退回原图
  }
  const buf = fs.readFileSync(jpgPath);
  if (buf.length > c.maxModelBytes) throw new Error(`截图太大（${(buf.length / 1048576).toFixed(1)}MB），转换失败`);
  return { data: buf.toString('base64'), mimeType: jpgPath.endsWith('.jpg') ? 'image/jpeg' : 'image/png', pngPath, jpgPath, bytes: buf.length };
}

export function createServer() {
const server = new McpServer({ name: 'phone', version: '0.1.0' });

server.tool(
  'phone_status',
  '看手机状态：连着没、屏幕分辨率、电量、当前前台 App。要操作手机前先看这个。',
  {},
  async () => {
    try {
      const list = devices();
      const dev = list.find((d) => d.state === 'device') ?? list[0] ?? null;
      const size = dev ? screenSize() : null;
      let battery = null;
      let focus = null;
      if (dev) {
        try {
          const b = adb(['shell', 'dumpsys', 'battery']);
          const m = /level:\s*(\d+)/.exec(b);
          if (m) battery = Number(m[1]);
        } catch {}
        try {
          const w = adb(['shell', 'dumpsys', 'window']);
          const m = /mCurrentFocus=Window\{[^}]*\s([^}\s]+)\}/.exec(w) || /mFocusedApp=.*?\s([A-Za-z0-9_.]+)\//.exec(w);
          if (m) focus = m[1];
        } catch {}
      }
      return { content: [{ type: 'text', text: JSON.stringify({ devices: list.map((d) => ({ serial: d.serial, state: d.state })), configuredSerial: phoneCfg().serial || '(未指定，取第一台)', screen: size, battery, foreground: focus }, null, 2) }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `看不了手机：${e?.message ?? e}（检查 adb 路径和 USB/无线调试）` }], isError: true };
    }
  }
);

server.tool(
  'phone_screenshot',
  '截一张手机当前屏幕（返回图片本身）。想看看现在手机是什么样、某个 App 打开了没、要点哪个按钮时用。',
  {},
  async () => {
    try {
      const shot = screenshotForModel();
      return { content: [
        { type: 'text', text: `截图 ${new Date().toLocaleTimeString('zh-CN')}（原图 ${path.basename(shot.pngPath)}）` },
        { type: 'image', data: shot.data, mimeType: shot.mimeType }
      ] };
    } catch (e) {
      return { content: [{ type: 'text', text: `截图失败：${e?.message ?? e}` }], isError: true };
    }
  }
);

server.tool(
  'phone_tap',
  '点手机屏幕上的一个位置（坐标以手机屏幕像素为准，用 phone_screenshot 看准再点）。',
  {
    x: z.number().int().min(0),
    y: z.number().int().min(0)
  },
  async ({ x, y }) => {
    try {
      const size = screenSize();
      if (size && (x >= size.width || y >= size.height)) {
        return { content: [{ type: 'text', text: `坐标越界：屏幕是 ${size.width}x${size.height}` }], isError: true };
      }
      adb(['shell', 'input', 'tap', String(x), String(y)]);
      return { content: [{ type: 'text', text: `点了 (${x}, ${y})` }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `点击失败：${e?.message ?? e}` }], isError: true };
    }
  }
);

server.tool(
  'phone_swipe',
  '在手机上滑一下（比如刷视频、翻页、下拉通知）。',
  {
    x1: z.number().int().min(0), y1: z.number().int().min(0),
    x2: z.number().int().min(0), y2: z.number().int().min(0),
    durationMs: z.number().int().min(50).max(5000).optional().describe('滑动时长，默认 300ms')
  },
  async ({ x1, y1, x2, y2, durationMs }) => {
    try {
      adb(['shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(durationMs ?? 300)]);
      return { content: [{ type: 'text', text: `从 (${x1},${y1}) 滑到 (${x2},${y2})` }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `滑动失败：${e?.message ?? e}` }], isError: true };
    }
  }
);

server.tool(
  'phone_key',
  '按手机上的键：back/home/recents/enter/delete/power/volume_up/volume_down/up/down 等。',
  {
    key: z.enum(['back', 'home', 'recents', 'menu', 'enter', 'delete', 'tab', 'escape', 'space', 'power', 'wakeup', 'sleep', 'volume_up', 'volume_down', 'mute', 'up', 'down', 'left', 'right', 'play_pause'])
  },
  async ({ key }) => {
    try {
      adb(['shell', 'input', 'keyevent', String(KEYCODES[key] ?? 4)]);
      return { content: [{ type: 'text', text: `按了 ${key}` }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `按键失败：${e?.message ?? e}` }], isError: true };
    }
  }
);

server.tool(
  'phone_type',
  '往手机输入框里打字（只支持英文/数字/符号；中文需要设备装 ADBKeyboard，没装会提示你）。',
  { text: z.string().min(1).max(200) },
  async ({ text }) => {
    try {
      if (/[^\x00-\x7F]/.test(text)) {
        return { content: [{ type: 'text', text: '这段里有中文/全角字符，adb 直接输入会丢字。需要先给手机装 ADBKeyboard 并切换输入法；或者用手机自带输入法手动打。' }], isError: true };
      }
      adb(['shell', 'input', 'text', text.replace(/\s/g, '%s')]);
      return { content: [{ type: 'text', text: '打好了' }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `输入失败：${e?.message ?? e}` }], isError: true };
    }
  }
);

server.tool(
  'phone_open',
  '打开手机上的一个 App（按包名，比如 com.ss.android.ugc.aweme）。不知道包名就先用 phone_status 看前台、或让我帮你查。',
  { package: z.string().min(3).max(100) },
  async ({ package: pkg }) => {
    try {
      adb(['shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1']);
      return { content: [{ type: 'text', text: `打开了 ${pkg}` }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `打开失败：${e?.message ?? e}（包名可能不对）` }], isError: true };
    }
  }
);
return server;
}

// —— 2026-11-17：MCP 合并 ——
// 注册逻辑抽成 createServer()，由 src/mcp-http-host.js 在同一个进程里按
// StreamableHTTP 端点复用；直接 node src/mcp-xxx.js 仍然是 stdio 服务，
// 所以 kl 的配置随时能退回 command 模式（这里不用改）。
if (!globalThis.__mcpHostMode) {
  await createServer().connect(new StdioServerTransport());
}


// （stdio 入口已移到上面的守卫里）
