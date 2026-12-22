// 小蓝鱼的大平层 —— 表现层几何。
//
// 这一层只做一件事：把 home-state.js 的状态画出来。
// 家具位置、站位、门洞尺寸与 src/home-state.js 的 HOME_LAYOUT 对齐（1 单位 = 1 米）。
// 不在这里做行为决定，也不改任何状态。
import * as THREE from './vendor/three.module.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const W = 13.2;
const D = 9.0;
const H = 2.8;
const T = 0.16; // 墙厚

// ── 小工具 ────────────────────────────────────────────────────────────────
function rndFactory(seed = 7) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const rnd = rndFactory(20261106);

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.85,
    metalness: opts.metalness ?? 0,
    envMapIntensity: opts.env ?? 0.45,
    ...opts.extra
  });
}
function metal(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color, roughness: opts.roughness ?? 0.32, metalness: opts.metalness ?? 0.85, envMapIntensity: 1
  });
}

function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = opts.anisotropy ?? 8;
  if (opts.repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return t;
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function roundedGeo(w, h, d, r = 0.03) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  const rr = Math.min(r, w / 2 - 0.001, h / 2 - 0.001);
  s.moveTo(x + rr, y);
  s.lineTo(x + w - rr, y);
  s.quadraticCurveTo(x + w, y, x + w, y + rr);
  s.lineTo(x + w, y + h - rr);
  s.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  s.lineTo(x + rr, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - rr);
  s.lineTo(x, y + rr);
  s.quadraticCurveTo(x, y, x + rr, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 5 });
  g.translate(0, 0, -d / 2);
  return g;
}

function addMesh(parent, geo, material, x = 0, y = 0, z = 0, ry = 0, name = '') {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (ry) m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  if (name) m.name = name;
  parent.add(m);
  return m;
}
function box(parent, w, h, d, material, x, y, z, ry = 0) {
  return addMesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z, ry);
}
function rbox(parent, w, h, d, r, material, x, y, z, ry = 0) {
  return addMesh(parent, roundedGeo(w, h, d, r), material, x, y, z, ry);
}
function cyl(parent, rTop, rBottom, h, material, x, y, z, seg = 16) {
  return addMesh(parent, new THREE.CylinderGeometry(rTop, rBottom, h, seg), material, x, y, z);
}

// Refined furniture primitives: dimensions include the bevel, so layout bounds stay stable.
function furnitureSoftBox(parent, w, h, d, r, material, x, y, z, ry = 0) {
  const bevel = Math.min(r * 0.5, w * 0.2, h * 0.2, d * 0.2);
  const iw = w - bevel * 2; const ih = h - bevel * 2;
  const cr = Math.max(0.001, Math.min(r - bevel, iw / 2 - 0.001, ih / 2 - 0.001));
  const shape = new THREE.Shape();
  const left = -iw / 2; const bottom = -ih / 2;
  shape.moveTo(left + cr, bottom);
  shape.lineTo(left + iw - cr, bottom);
  shape.quadraticCurveTo(left + iw, bottom, left + iw, bottom + cr);
  shape.lineTo(left + iw, bottom + ih - cr);
  shape.quadraticCurveTo(left + iw, bottom + ih, left + iw - cr, bottom + ih);
  shape.lineTo(left + cr, bottom + ih);
  shape.quadraticCurveTo(left, bottom + ih, left, bottom + ih - cr);
  shape.lineTo(left, bottom + cr);
  shape.quadraticCurveTo(left, bottom, left + cr, bottom);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: d - bevel * 2, steps: 1, bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 5
  });
  geometry.translate(0, 0, -d / 2 + bevel);
  return addMesh(parent, geometry, material, x, y, z, ry);
}

// A single continuous seam, instead of many tiny stitch meshes.
function furniturePiping(parent, w, h, r, material, x, y, z, tube = 0.004) {
  const points = [];
  for (const [cx, cy, angle] of [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI], [w / 2 - r, -h / 2 + r, Math.PI * 1.5]]) {
    for (let i = 0; i <= 5; i++) {
      const a = angle + i / 5 * Math.PI / 2;
      points.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0));
    }
  }
  const curve = new THREE.CatmullRomCurve3(points, true, 'centripetal');
  return addMesh(parent, new THREE.TubeGeometry(curve, 64, tube, 4, true), material, x, y, z);
}

function furnitureTop(parent, w, d, h, r, material, x, y, z) {
  const top = furnitureSoftBox(parent, w, d, h, r, material, x, y, z);
  top.rotation.x = -Math.PI / 2;
  return top;
}

// A continuous textile surface with restrained folds; used for a draped sofa throw.
function furnitureThrow(parent, material, x, y, z) {
  const geometry = new THREE.PlaneGeometry(0.48, 0.8, 12, 18);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const u = positions.getX(i); const v = positions.getY(i);
    const hang = Math.max(0, -v - 0.1);
    positions.setXYZ(i, u, -hang * 1.05 + 0.009 * Math.sin(u * 54) + 0.006 * Math.cos(v * 24), -v + hang * 0.15);
  }
  geometry.computeVertexNormals();
  const mesh = addMesh(parent, geometry, material, x, y, z);
  mesh.rotation.y = Math.PI + 0.06;
  return mesh;
}

// ── 贴图 ──────────────────────────────────────────────────────────────────
// Shared, deterministic detail maps: built once, never in the render loop.
function furnitureSurfaces(M, quality) {
  const random = rndFactory(4318);
  const grain = canvasTex(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#f4f0e9'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 145; i++) {
      const x = random() * w;
      ctx.strokeStyle = `rgba(92,65,39,${0.025 + random() * 0.065})`;
      ctx.lineWidth = 0.5 + random() * 1.4;
      ctx.beginPath(); ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + 12, h * 0.3, x - 10, h * 0.7, x + 3, h);
      ctx.stroke();
    }
  });
  const weave = canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f6f3ee'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 4) {
      ctx.fillStyle = 'rgba(65,57,48,.07)'; ctx.fillRect(i, 0, 1, h);
      ctx.fillStyle = 'rgba(65,57,48,.05)'; ctx.fillRect(0, i, w, 1);
      for (let j = 0; j < h; j += 4) {
        ctx.fillStyle = `rgba(255,255,255,${0.15 + random() * 0.3})`;
        ctx.fillRect(i + ((j / 4) % 2), j, 2, 1);
      }
    }
  }, {repeat: [3, 3]});
  for (const key of ['oak', 'oakLight', 'walnut', 'darkWood']) {
    M[key].map = grain;
    if (quality !== 'low') { M[key].bumpMap = grain; M[key].bumpScale = 0.003; }
  }
  for (const key of ['linen', 'linenBlue', 'fabric', 'fabricBlue', 'fabricCream', 'fabricOchre']) {
    M[key].map = weave;
    if (quality !== 'low') { M[key].bumpMap = weave; M[key].bumpScale = 0.004; }
  }
}

function woodFloorTexture() {
  return canvasTex(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#c9a97c';
    ctx.fillRect(0, 0, w, h);
    const plank = 128;
    for (let y = 0; y < h; y += plank) {
      const offset = (y / plank) % 2 ? 0 : 190;
      for (let x = -offset; x < w; x += 360) {
        const shade = 190 + Math.floor(rnd() * 32);
        ctx.fillStyle = `rgb(${shade + 8},${Math.floor(shade * 0.78)},${Math.floor(shade * 0.52)})`;
        ctx.fillRect(x, y, 358, plank - 2);
        ctx.strokeStyle = 'rgba(88,58,32,.22)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, 358, plank - 2);
        // 木纹
        for (let i = 0; i < 14; i++) {
          ctx.strokeStyle = `rgba(100,64,32,${0.03 + rnd() * 0.05})`;
          ctx.lineWidth = 1 + rnd() * 1.4;
          ctx.beginPath();
          const yy = y + 8 + rnd() * (plank - 16);
          ctx.moveTo(x + 8, yy);
          ctx.bezierCurveTo(x + 100, yy + rnd() * 6 - 3, x + 240, yy + rnd() * 8 - 4, x + 350, yy + rnd() * 4 - 2);
          ctx.stroke();
        }
      }
    }
    // 整体压暗一点点
    ctx.fillStyle = 'rgba(60,40,20,.04)';
    ctx.fillRect(0, 0, w, h);
  }, { repeat: [1.6, 1.1] });
}

function tileTexture(base, line, n = 4) {
  return canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const s = w / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        ctx.fillStyle = `rgba(255,255,255,${0.012 + rnd() * 0.03})`;
        ctx.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
      }
    }
    ctx.strokeStyle = line;
    ctx.lineWidth = 3;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(w, i * s); ctx.stroke();
    }
  }, { repeat: [3, 3] });
}

function rugTexture(main, border, accent) {
  return canvasTex(512, 384, (ctx, w, h) => {
    ctx.fillStyle = main; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = border; ctx.fillRect(12, 12, w - 24, h - 24);
    ctx.fillStyle = main; ctx.fillRect(26, 26, w - 52, h - 52);
    ctx.strokeStyle = accent; ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      ctx.strokeRect(44 + i * 12, 44 + i * 9, w - 88 - i * 24, h - 88 - i * 18);
    }
    // 2026-12-02（复核修复 S2）：house 的地毯最内圈有一道青色描边（three-app.js:612
    // rgba(103,232,249,.45)），room 原来没有，这是复核实测「该有青的地方也没有」之一。
    ctx.strokeStyle = 'rgba(103,232,249,0.62)'; ctx.lineWidth = 7;
    ctx.strokeRect(44 + 3 * 12 + 9, 44 + 3 * 9 + 7, w - 88 - 3 * 24 - 18, h - 88 - 3 * 18 - 14);
    // 织纹
    for (let i = 0; i < 2500; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.015 + rnd() * 0.03})`;
      ctx.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
  });
}

function artTexture(kind = 0) {
  return canvasTex(512, 384, (ctx, w, h) => {
    const sky = ['#cfe2ee', '#e8d5bd', '#1d3b57', '#e3e8e2'][kind % 4];
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    if (kind % 4 === 0) {
      // 海面与鲸
      ctx.fillStyle = '#9dbfd6'; ctx.fillRect(0, h * 0.52, w, h * 0.48);
      ctx.fillStyle = '#6f93ad'; ctx.beginPath();
      ctx.ellipse(w * 0.57, h * 0.58, 92, 30, -0.08, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(w * 0.78, h * 0.54); ctx.lineTo(w * 0.9, h * 0.42); ctx.lineTo(w * 0.9, h * 0.63); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f4f0e8'; ctx.beginPath(); ctx.arc(w * 0.2, h * 0.22, 34, 0, TAU); ctx.fill();
    } else if (kind % 4 === 1) {
      ctx.fillStyle = '#b9785c'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ead5b8'; ctx.beginPath(); ctx.arc(w * 0.52, h * 0.46, 96, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2c3e50'; ctx.fillRect(w * 0.18, h * 0.72, w * 0.64, 14);
    } else if (kind % 4 === 2) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#16263d'); g.addColorStop(1, '#3f5d78');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.7})`;
        ctx.fillRect(rnd() * w, rnd() * h * 0.8, 1.6, 1.6);
      }
      ctx.fillStyle = '#f7df9b'; ctx.beginPath(); ctx.arc(w * 0.72, h * 0.24, 36, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = '#e9e3d8'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#8b9b86'; ctx.lineWidth = 2;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath(); ctx.moveTo(60 + i * 58, h - 40); ctx.quadraticCurveTo(90 + i * 58, 90, 70 + i * 58, 30); ctx.stroke();
      }
      ctx.fillStyle = '#5f7d59';
      for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.ellipse(70 + i * 46, 90 + rnd() * 130, 26, 9, rnd() * 2, 0, TAU); ctx.fill(); }
    }
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, w - 10, h - 10);
  });
}

function noteTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f2e7c9'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d9c7a0'; ctx.fillRect(0, 0, w, 16);
    ctx.fillStyle = '#5b5b5b';
    ctx.font = '20px "PingFang SC", sans-serif';
    ctx.fillText('今天也要好好吃饭', 18, 62);
    ctx.fillText('冰箱里有小鱼干', 18, 100);
    ctx.fillStyle = '#d77a7a';
    ctx.beginPath(); ctx.arc(w - 38, h - 42, 9, 0, TAU); ctx.fill();
  });
}

function screenTexture(kind = 'tv') {
  return canvasTex(kind === 'tv' ? 512 : 384, kind === 'tv' ? 288 : 240, (ctx, w, h) => {
    if (kind === 'tv') {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#22415f'); g.addColorStop(0.6, '#4e7f9c'); g.addColorStop(1, '#c7a06b');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath(); ctx.ellipse(w * 0.68, h * 0.34, 50, 20, -0.2, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(20,40,60,.6)';
      ctx.beginPath(); ctx.ellipse(w * 0.42, h * 0.62, 92, 26, 0.05, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.16)';
      ctx.fillRect(0, h * 0.78, w, h * 0.22);
    } else {
      ctx.fillStyle = '#101820'; ctx.fillRect(0, 0, w, h);
      const colors = ['#7fd1ff', '#ffd37f', '#8ef2c8', '#ff9db5'];
      ctx.font = '14px monospace';
      for (let i = 0; i < 16; i++) {
        ctx.fillStyle = colors[i % colors.length];
        const indent = 12 + (i % 3) * 18;
        ctx.fillText(`${'  '.repeat(i % 3)}${['const', 'let', 'function', 'return', 'if', 'await'][i % 6]} ${['home', 'fish', 'warm', 'sleep', 'love', 'sea'][i % 6]}${i}`, indent, 26 + i * 14);
      }
    }
  });
}

function memoryBoardTexture(lines = []) {
  return canvasTex(512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#6b5742'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.02 + rnd() * 0.03})`;
      ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
    const colors = ['#f4e7c9', '#f7d6d0', '#d9e8d2', '#d7e2f2'];
    const text = lines.length ? lines : ['她的小屋', '今天也要好好吃饭', '记得回消息'];
    text.slice(-4).forEach((t, i) => {
      const x = 44 + (i % 2) * 220;
      const y = 52 + Math.floor(i / 2) * 150;
      ctx.save();
      ctx.translate(x + 80, y + 50);
      ctx.rotate((i % 2 ? -1 : 1) * 0.025);
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(-80, -48, 160, 108);
      ctx.fillStyle = '#55504a';
      ctx.font = '17px "PingFang SC", sans-serif';
      wrapText(ctx, String(t).slice(0, 30), 0, -18, 138, 22, 3);
      ctx.fillStyle = 'rgba(0,0,0,.15)';
      ctx.beginPath(); ctx.arc(0, 45, 3, 0, TAU); ctx.fill();
      ctx.restore();
    });
  });
}
function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  let line = '';
  let n = 0;
  for (const ch of Array.from(text)) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x - maxWidth / 2, y);
      line = ch;
      y += lineHeight;
      n += 1;
      if (n >= maxLines) return;
    } else line = test;
  }
  if (line) ctx.fillText(line, x - maxWidth / 2, y);
}

// 2026-12-02（风格移植）：环境贴图（PMREM 用）的四段渐变，照 STYLE-SPEC §3 / three-app.js:51-75。
// 关键在地平线亮带：45% #0a1420 → 55% #101a26 这段比上下都亮，金属件上那条水平反光就来自它；
// 缺了这段，金属会退化成纯色块。最后叠一层极淡的青色径向光晕 rgba(120,220,255,.16)，
// 只让法线朝上的面留一点冷调。整张是 512×256 等距圆柱，交给 PMREMGenerator 转 cubemap。
function envGradientTexture() {
  return canvasTex(512, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#03060b');
    g.addColorStop(0.45, '#0a1420');
    g.addColorStop(0.55, '#101a26');
    g.addColorStop(1, '#020408');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.59, 10, w * 0.5, h * 0.59, 260);
    glow.addColorStop(0, 'rgba(120,220,255,.16)');
    glow.addColorStop(1, 'rgba(120,220,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  });
}

// 2026-11-12：背景改成按昼夜取的**纯色**（原来是一张 1024x512 的天空贴图，
// 球面上会露出天/海的分界线，而且每次时间变化都要重画+重传整张纹理）。
// 2026-12-02（风格移植）：四色按 STYLE-SPEC §2 压到 house 的暗底一族。
// 依据 three-app.js:47（0x04070b 夜）/ :2547（0x0a1018 日）。room 室外视野更大，
// 比 house 各抬 2~4 个色阶，否则天空球会和背景糊成一整块死黑、远山轮廓消失。
// 2026-12-02（风格移植）：这张表是 scene.background 的真实来源 —— updateEnvironment 每帧用
// skySolidHex(h) 覆盖背景，所以只改 world.js:501 的初始值会被冲掉（实测 18:00 背景是
// 0x2a1e1c 暖棕，不是设定的 0x080c14）。四个时段统一压到 house 的深蓝黑基调，
// 保留时段间的极轻微差异（夜间最暗、白天略提）以免完全失去时间感。
// 2026-12-03（用户反馈夜晚感太重）：白天档由 0x080c14 提到 0x1a2533 —— 仍是深蓝灰，
// 但已能一眼分出「这是白天」。夜间/黎明/黄昏保持原值。
const SKY_SOLID = { night: 0x04070b, dawn: 0x0b1018, dusk: 0x0a0f1a, day: 0x1a2533 };
export function skySolidHex(hour = 14) {
  const h = ((hour % 24) + 24) % 24;
  if (h < 5 || h >= 21) return SKY_SOLID.night;
  if (h < 7.5) return SKY_SOLID.dawn;
  if (h < 17.5) return SKY_SOLID.day;
  return SKY_SOLID.dusk;
}

function skyTexture(hour) {
  const h = ((hour % 24) + 24) % 24;
  return canvasTex(1024, 512, (ctx, w, hgt) => {
    const night = h < 5 || h >= 21;
    const dawn = h >= 5 && h < 7.5;
    const dusk = h >= 17.5 && h < 21;
    let top; let mid; let low;
    if (night) { top = '#050b17'; mid = '#0b1930'; low = '#1a2c44'; }
    else if (dawn) { top = '#3d4f78'; mid = '#a9778f'; low = '#f0b07c'; }
    else if (dusk) { top = '#4e5b7d'; mid = '#c58a7a'; low = '#f4c08a'; }
    else { top = '#6fa9d8'; mid = '#b9d8ee'; low = '#e8f1f4'; }
    const g = ctx.createLinearGradient(0, 0, 0, hgt * 0.66);
    g.addColorStop(0, top); g.addColorStop(0.55, mid); g.addColorStop(1, low);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, hgt * 0.66);
    // 海
    const sea = ctx.createLinearGradient(0, hgt * 0.62, 0, hgt);
    sea.addColorStop(0, night ? '#0b1a2b' : (dawn || dusk ? '#5f728e' : '#4c7d99'));
    sea.addColorStop(1, night ? '#050d16' : '#1b3d52');
    ctx.fillStyle = sea; ctx.fillRect(0, hgt * 0.62, w, hgt * 0.38);
    // 海平线亮带
    ctx.fillStyle = night ? 'rgba(120,170,220,.12)' : 'rgba(255,235,200,.35)';
    ctx.fillRect(0, hgt * 0.615, w, 3);
    // 波纹
    for (let i = 0; i < 80; i++) {
      ctx.strokeStyle = `rgba(255,255,255,${0.03 + rnd() * 0.06})`;
      ctx.lineWidth = 1;
      const y = hgt * 0.66 + rnd() * hgt * 0.32;
      const x = rnd() * w;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 8 + rnd() * 40, y); ctx.stroke();
    }
    // 太阳/月亮
    const t = (h - 6) / 12;
    if (night) {
      ctx.fillStyle = 'rgba(235,240,255,.92)';
      ctx.beginPath(); ctx.arc(w * 0.72, hgt * 0.22, 20, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(235,240,255,.12)';
      ctx.beginPath(); ctx.arc(w * 0.72, hgt * 0.22, 44, 0, TAU); ctx.fill();
      for (let i = 0; i < 120; i++) {
        ctx.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.7})`;
        ctx.fillRect(rnd() * w, rnd() * hgt * 0.55, 1.5, 1.5);
      }
    } else {
      const sx = w * (0.12 + t * 0.76);
      const sy = hgt * (0.5 - Math.sin(Math.max(0.02, Math.min(1, t)) * Math.PI) * 0.34);
      const warm = dawn || dusk;
      const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, warm ? 120 : 80);
      glow.addColorStop(0, warm ? 'rgba(255,220,160,.95)' : 'rgba(255,250,230,.9)');
      glow.addColorStop(1, 'rgba(255,220,160,0)');
      ctx.fillStyle = glow; ctx.fillRect(sx - 140, sy - 140, 280, 280);
      ctx.fillStyle = warm ? '#ffe1ad' : '#fff8e8';
      ctx.beginPath(); ctx.arc(sx, sy, warm ? 26 : 18, 0, TAU); ctx.fill();
    }
    // 云
    for (let i = 0; i < 10; i++) {
      const cx = rnd() * w;
      const cy = hgt * (0.08 + rnd() * 0.3);
      const cw = 60 + rnd() * 150;
      ctx.fillStyle = night ? 'rgba(160,190,230,.07)' : `rgba(255,255,255,${0.12 + rnd() * 0.16})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw, 10 + rnd() * 12, 0, 0, TAU);
      ctx.ellipse(cx + cw * 0.4, cy - 8, cw * 0.55, 8 + rnd() * 10, 0, 0, TAU);
      ctx.fill();
    }
    // 远山
    ctx.fillStyle = night ? 'rgba(10,20,34,.7)' : 'rgba(70,96,110,.28)';
    ctx.beginPath();
    ctx.moveTo(0, hgt * 0.63);
    for (let x = 0; x <= w; x += 60) ctx.lineTo(x, hgt * 0.63 - Math.sin(x * 0.008) * 16 - rnd() * 7);
    ctx.lineTo(w, hgt * 0.65); ctx.lineTo(0, hgt * 0.65); ctx.closePath(); ctx.fill();
  }, { anisotropy: 4 });
}

// ── 世界构建 ──────────────────────────────────────────────────────────────
export function createWorld(renderer, { quality = 'balanced' } = {}) {
  const scene = new THREE.Scene();
  // 2026-11-12：背景纯色（昼夜各一个），不再用天空贴图
  // 2026-12-02（风格移植）：底色与雾换成 /viz/house 的深色霓虹基调。
  // 参照 STYLE-SPEC §0：house 背景 0x04070b + 同色指数雾（three-app.js:47-48）。
  // 但 room 尺度 30–90m 必须保留线性 Fog（§2 实算：FogExp2 d=0.008 时 60m 只衰减 20.6%，
  // 压到能让 88m 达 95.5% 时 30m 已糊 30.2%），故只换颜色与近远界，不换类型。
  scene.background = new THREE.Color(SKY_SOLID.day);   // 2026-12-03：初始值同样跟 SKY_SOLID 同步
  scene.fog = new THREE.Fog(0x0a1018, 26, 88);
  const root = new THREE.Group();
  scene.add(root);

  const textures = {
    wood: woodFloorTexture(),
    tileKitchen: tileTexture('#e7e2d8', '#c8c0b2', 4),
    tileBath: tileTexture('#dfe5e5', '#b9c4c4', 5),
    tileBalcony: tileTexture('#cbbba4', '#a8937a', 5),
    rugLiving: rugTexture('#8d9ba8', '#5d6b78', '#d9d2c4'),
    rugBed: rugTexture('#b3a5a0', '#7c6d6b', '#e9dfd2'),
    note: noteTexture(),
    tv: screenTexture('tv'),
    desk: screenTexture('desk'),
    memory: memoryBoardTexture()
  };

  const M = {
    // 2026-12-02（风格移植）：整表按 STYLE-SPEC §5 从「明亮写实」改为「深色霓虹」。
    // 三条依据：① rough 默认 0.85 → 0.5 量级（house three-app.js 材质默认 rough 0.5）；
    // ② metal 默认 0 → 0.2~0.45（house 默认 0.45，墙/布面例外保持低金属）；
    // ③ 墙/顶/地底色从米白/暖灰压到蓝黑灰，靠后面的霓虹线脚提亮。
    // 注意：不能改成 transparent:true —— app.js:103 会让透明材质整体退出 mergeStaticScene。
    wall: mat(0x2b3644, { roughness: 0.62, metalness: 0.18, env: 0.30 }),
    wallWarm: mat(0x2e3742, { roughness: 0.64, metalness: 0.16, env: 0.26 }),
    ceiling: mat(0x1a212b, { roughness: 0.72, metalness: 0.10, env: 0.18 }),
    base: mat(0x151b23, { roughness: 0.55, metalness: 0.32, env: 0.35 }),
    oak: mat(0x8a6742, { roughness: 0.52, metalness: 0.12, env: 0.40 }),
    oakLight: mat(0xa17a50, { roughness: 0.54, metalness: 0.12, env: 0.40 }),
    walnut: mat(0x4e3526, { roughness: 0.48, metalness: 0.14, env: 0.42 }),
    darkWood: mat(0x33241a, { roughness: 0.5, metalness: 0.18, env: 0.38 }),
    white: mat(0xb9c2cc, { roughness: 0.46, metalness: 0.22, env: 0.45 }),
    cream: mat(0xa8b0ba, { roughness: 0.5, metalness: 0.18, env: 0.42 }),
    linen: mat(0x8b94a0, { roughness: 0.72, metalness: 0.06, env: 0.32 }),
    linenBlue: mat(0x5f7b96, { roughness: 0.7, metalness: 0.08, env: 0.36 }),
    navy: mat(0x1c2a3d, { roughness: 0.56, metalness: 0.2, env: 0.4 }),
    blue: mat(0x36608f, { roughness: 0.5, metalness: 0.2, env: 0.42 }),
    teal: mat(0x2c5a58, { roughness: 0.52, metalness: 0.16, env: 0.4 }),
    brass: metal(0xc8a468, { roughness: 0.28, metalness: 0.95, env: 1.2 }),
    steel: metal(0xa8b4c0, { roughness: 0.22, metalness: 0.95, env: 1.2 }),
    black: mat(0x0d1014, { roughness: 0.4, metalness: 0.35, env: 0.5 }),
    dark: mat(0x171b21, { roughness: 0.46, metalness: 0.3, env: 0.48 }),
    stone: mat(0x8f939b, { roughness: 0.34, metalness: 0.25, env: 0.6 }),
    stoneDark: mat(0x4a4f57, { roughness: 0.38, metalness: 0.3, env: 0.55 }),
    plant: mat(0x2f5c3c, { roughness: 0.66, metalness: 0.08, env: 0.3 }),
    plantLight: mat(0x4a7d4c, { roughness: 0.66, metalness: 0.08, env: 0.3 }),
    soil: mat(0x2a2118, { roughness: 0.9 }),
    terracotta: mat(0x8a553f, { roughness: 0.62, metalness: 0.12, env: 0.38 }),
    ceramic: mat(0x9fb4b8, { roughness: 0.18, metalness: 0.4, env: 0.9 }),
    fabric: mat(0x646d78, { roughness: 0.76, metalness: 0.06, env: 0.3 }),
    fabricBlue: mat(0x4a647f, { roughness: 0.74, metalness: 0.08, env: 0.34 }),
    fabricCream: mat(0x9aa0a6, { roughness: 0.76, metalness: 0.06, env: 0.3 }),
    fabricOchre: mat(0x8f6a3e, { roughness: 0.72, metalness: 0.08, env: 0.34 }),
    glass: new THREE.MeshPhysicalMaterial({
      // 2026-12-02（风格移植）：opacity 0.14 → 0.05（house 窗玻璃 0.035，§5）；
      // 深色底上过透的玻璃会变成一层灰膜，压到 0.05 才是"几乎只剩反光"的观感。
      color: 0x8fc4e8, transparent: true, opacity: 0.05, roughness: 0.04, metalness: 0,
      side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6
    }),
    glassFrost: new THREE.MeshPhysicalMaterial({
      color: 0xd7e6e4, transparent: true, opacity: 0.42, roughness: 0.5, metalness: 0,
      side: THREE.DoubleSide, depthWrite: false
    }),
    mirror: metal(0xdde9ee, { roughness: 0.06, metalness: 1 }),
    screen: new THREE.MeshStandardMaterial({
      map: textures.tv, emissive: 0xffffff, emissiveMap: textures.tv, emissiveIntensity: 0.55,
      roughness: 0.35, metalness: 0.2
    }),
    deskScreen: new THREE.MeshStandardMaterial({
      map: textures.desk, emissive: 0xffffff, emissiveMap: textures.desk, emissiveIntensity: 0.35,
      roughness: 0.35
    }),
    bulb: new THREE.MeshBasicMaterial({ color: 0xffd9a0 }),
    bulbOff: new THREE.MeshBasicMaterial({ color: 0xbfb6a8 }),
    bulbWarm: new THREE.MeshBasicMaterial({ color: 0xffe3b8 })
  };

  furnitureSurfaces(M, quality);

  const world = {
    scene,
    root,
    textures,
    mats: M,
    hotspots: [],
    walls: [],
    labels: new THREE.Group(),
    lamps: [],
    lampMaterials: [],
    sun: null,
    hemi: null,
    sky: null,
    quality,
    roomCenters: {},
    ceiling: null,
    tvScreen: null,
    deskScreen: null,
    clockHands: [],
    memoryMesh: null,
    lastSkyKey: ''
  };
  scene.add(world.labels);

  buildShell(world, M, textures);
  buildKitchen(world, M);
  buildDining(world, M);
  buildLiving(world, M, textures);
  buildBedroom(world, M, textures);
  buildBathroom(world, M);
  buildCorridor(world, M);
  buildLaundry(world, M);
  buildBalcony(world, M);
  buildFoyer(world, M);
  buildSky(world, M, renderer);
  buildLights(world, M);
  buildLabels(world, M);

  world.setCeilingVisible = (visible) => {
    if (world.ceiling) world.ceiling.visible = visible;
  };
  world.setLabelsVisible = (visible) => { world.labels.visible = visible; };
  // 俯瞰时把挡在镜头和角色之间的墙变成半透明，像一个剖开的娃娃屋。
  // 第一人称/她的视角保持实体墙，遮挡由 3D 深度自然处理。
  // 2026-11-12：**去掉开墙（cutaway）机制**。墙永远是实体材质，不再随镜头角度变透明。
  // 函数签名保持不变（app.js 每帧都会调），这样：
  //   · 之前被判成"挡住视线"的墙，下一帧就被还原；
  //   · 热重载/切视角时不会留下半透明的墙。
  world.updateCutaway = () => {
    for (const w of world.walls) {
      if (w.mesh.material !== w.material) w.mesh.material = w.material;
      if (w.mesh.castShadow !== true) w.mesh.castShadow = true;
    }
  };

  // ───────────────────────────── 霓虹线脚层（2026-12-02 风格移植）─────────────
  // 依据 STYLE-SPEC §5/§6：house 的"深色霓虹"主要不是光照，而是贴在结构线脚上的琥珀细线。
  // 硬规则（§0 结论 4/5）：0xf0b878 只贴建筑/家具轮廓；0x67e8f9 只给屏幕/她/交互，不用于建筑。
  // 写法固定 MeshBasicMaterial({color, transparent:true, opacity})，不用 AdditiveBlending、
  // 不设 toneMapped:false，线厚 0.012，opacity 0.10~0.35。
  // 2026-12-02：色值不再凭规范猜，改为对 cmp-vizh3d.png 三维视口做像素采样后的实测值。
  // 采样结果（排除 HUD 与标签牌区域，步长 2px）：青色系最高频 #266e85（38,110,133）×437，
  // 琥珀系最高频 #c6b08e（198,176,142）×36。即 house 用的是**低饱和暗青**与**暖灰金**，
  // 而不是 three-app.js 源码里的 0x67e8f9 / 0xf0b878 原值 —— 那两个是 sRGB 线性色，
  // 经 ACES tonemap + 暗底混合后落地就是这个观感。这里直接按落地值取。
  // 2026-12-02（复核修复 S1）：此前这里写的是对参考截图采样到的「落地值」0xc6b08e / 0x266e85。
  // 但 /room 与 /viz/house 两个页面都跑 ACES（app.js:83-84 ACESFilmic + exposure 1.04；
  // viz/house/three-app.js:39-40 同为 ACES + 0.95）⇒ 用一个已经过 tonemap 的颜色再走一遍，
  // 等于压暗两次：0xc6b08e 落地成灰米 #cdbfa5（饱和 0.34→0.19），0x266e85 落地成 #007692（亮度腰斩），
  // 这正是复核报告实测「青色 0.717% vs 参考 4.868%、琥珀 13.4% vs 参考 1.97%」的成因。
  // 改回 three-app.js 源码原值 + STYLE-SPEC.md:774 的规范值。
  const NEON_AMBER = 0xf0b878;
  const NEON_CYAN = 0x67e8f9;
  const neonLine = (w, h, d, color, opacity) => new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
  );
  // ① 墙顶霓虹：每段墙的顶面向内收 0.02，贴一条 0.012 厚的琥珀线
  for (const w of world.walls) {
    const m = w.mesh;
    if (!m || !m.geometry) continue;
    const p = m.geometry.parameters || {};
    const len = (m.geometry.type === 'BoxGeometry') ? (w.axis === 'x' ? p.width : p.depth) : null;
    if (!len || len < 0.25) continue;
    const h = p.height || 0;
    if (h < 0.8) continue;                    // 只给通高墙，矮挡边不贴
    // 2026-12-02（复核修复 S2-d）：house 用青色标「内部分隔/结构」、琥珀标「建筑外轮廓」。
    // 复核报告实测 room 四个区 cyan 都是 0.000%，这里按同一语义分色：贴外墙的顶线用琥珀，
    // 室内隔断（她房间/卫生间/家政间的墙）顶线用青色。
    const onEdge = (w.axis === 'x')
      ? (Math.abs(m.position.z) < 0.25 || Math.abs(m.position.z - D) < 0.25)
      : (Math.abs(m.position.x) < 0.25 || Math.abs(m.position.x - W) < 0.25);
    const line = neonLine(w.axis === 'x' ? len - 0.03 : 0.012, 0.012, w.axis === 'x' ? 0.012 : len - 0.03,
      onEdge ? NEON_AMBER : NEON_CYAN, onEdge ? 0.62 : 0.55);
    line.position.copy(m.position);
    line.position.y = h + 0.008;              // 墙顶之上
    line.rotation.copy(m.rotation);
    world.root.add(line);
  }
  // ② 家具顶沿：给每件家具的包围盒顶面贴一条琥珀细线（§6 说这是 80% 的霓虹感来源）
  const bb = new THREE.Box3();
  world.root.updateMatrixWorld(true);
  const furnGroups = [];
  world.root.traverse((o) => {
    if (!o.isGroup) return;
    if (o === world.labels || o === world.root) return;
    let isFurn = false;
    o.children.forEach((c) => { if (c.isMesh && c.geometry) isFurn = true; });
    if (isFurn && o.children.length >= 2) furnGroups.push(o);
  });
  for (const g of furnGroups) {
    bb.setFromObject(g);
    const sx = bb.max.x - bb.min.x, sz = bb.max.z - bb.min.z, topY = bb.max.y;
    if (sx < 0.12 || sz < 0.12) continue;
    if (sx > 6 && sz > 6) continue;           // 整屋级不贴
    if (topY < 0.12 || topY > 2.9) continue;
    const line = neonLine(sx * 0.94, 0.012, 0.014, NEON_AMBER, 0.58);
    line.position.set((bb.min.x + bb.max.x) / 2, topY + 0.007, bb.max.z - 0.012);
    world.root.add(line);
    // 2026-12-02（复核修复 S2）：侧沿原传 NEON_AMBER，与下面 ③ 的「青色细线」注释不一致；
    // 改为青色，让每个有家具的房间都带一点冷光，补上复核实测「四区 cyan = 0.000%」的缺口。
    const line2 = neonLine(0.014, 0.012, sz * 0.94, NEON_CYAN, 0.40);
    line2.position.set(bb.max.x - 0.012, topY + 0.007, (bb.min.z + bb.max.z) / 2);
    world.root.add(line2);
  }
  // ③ 地面轮廓冷光：沿楼板四周贴一圈 0.10 的青色细线（只给"边界"，不下压室内）
  for (const [x, z, w2, d2] of [
    [W / 2, 0.012, W - 0.06, 0.014], [W / 2, D - 0.012, W - 0.06, 0.014],
    [0.012, D / 2, 0.014, D - 0.06], [W - 0.012, D / 2, 0.014, D - 0.06]
  ]) {
    // 2026-12-02（复核修复 S2）：地面轮廓本就是「冷光边界」，注释写青色，原代码误传琥珀。
    const l = neonLine(w2, 0.006, d2, NEON_CYAN, 0.45);
    l.position.set(x, 0.012, z);
    world.root.add(l);
  }
  world.neon = { amber: NEON_AMBER, cyan: NEON_CYAN, count: world.root.children.length };

  world.updateEnvironment = (opts = {}) => updateEnvironment(world, opts);
  world.setMemoryNotes = (lines) => setMemoryNotes(world, lines);
  world.setScreenState = (kind, on) => setScreenState(world, kind, on);
  world.setClock = (hour, minute) => setClock(world, hour, minute);

  return world;
}

// 墙 + 门洞/窗洞
function buildShell(world, M, textures) {
  const p = world.root;

  // 地板
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({
    // 2026-12-02（风格移植）：rough 0.78 → 0.42、metal 0 → 0.28、env 0.18 → 0.55，
    // 并把底色压到 0x6b5a48 让木纹在暗场里呈"打蜡反光"而不是一块亮面。
    map: textures.wood, color: 0x6b5a48, roughness: 0.42, metalness: 0.28, envMapIntensity: 0.55
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(W / 2, 0, D / 2);
  floor.receiveShadow = true;
  p.add(floor);

  // 不同房间的地砖（略高于木地板）
  const tilePlane = (x0, z0, x1, z1, tex, repX, repY) => {
    const t = tex.clone();
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY);
    t.colorSpace = THREE.SRGBColorSpace;
    // 2026-12-02（风格移植）：瓷砖同步压深提金属，避免暗场里地砖比墙还亮。
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), new THREE.MeshStandardMaterial({ map: t, color: 0x8a8478, roughness: 0.4, metalness: 0.24, envMapIntensity: 0.5 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set((x0 + x1) / 2, 0.008, (z0 + z1) / 2);
    m.receiveShadow = true;
    p.add(m);
  };
  // 2026-11-12：厨房+餐厅已合并成一间，地砖铺满整块
  tilePlane(0, 0, 4.2, 7.6, textures.tileKitchen, 4, 7);
  tilePlane(10.8, 5.6, 13.2, 8.2, textures.tileBath, 2.6, 2.8);
  tilePlane(8.4, 5.6, 10.8, 7.6, textures.tileKitchen, 2.4, 2.0);
  tilePlane(0, 7.6, 8.2, 9.0, textures.tileBalcony, 8, 1.4);

  // 建筑外的屋顶/地面：让大平层落在土地上，而不是浮在海面
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 26),
    new THREE.MeshStandardMaterial({ color: 0x8e8a80, roughness: 1, metalness: 0, envMapIntensity: 0.05 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(W / 2, -0.055, -2.6);
  ground.position.z = -2.0;
  ground.receiveShadow = false; // 2026-11-12：避免阴影相机范围外整片发黑
  p.add(ground);
  world.ground = ground;
  // 海面
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 60),
    new THREE.MeshStandardMaterial({ color: 0x355b70, roughness: 0.72, metalness: 0.05, envMapIntensity: 0.4 })
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(W / 2, -0.16, 34);
  p.add(sea);
  world.sea = sea;

  // 基础墙体：holes = {from,to,sill,head,type}
  const wallX = (z, from, to, holes = []) => {
    const hs = holes.slice().sort((a, b) => a.from - b.from);
    let cursor = from;
    const seg = (a, b, y0, y1) => {
      if (b - a < 0.001 || y1 - y0 < 0.001) return;
      const mesh = box(p, b - a, y1 - y0, T, M.wall, (a + b) / 2, (y0 + y1) / 2, z);
      world.walls.push({ mesh, axis: 'x', fixed: z, from: a, to: b, material: M.wall });
    };
    for (const h of hs) {
      seg(cursor, h.from, 0, H);
      seg(h.from, h.to, 0, h.sill || 0);
      seg(h.from, h.to, h.head ?? H, H);
      cursor = h.to;
    }
    seg(cursor, to, 0, H);
    for (const h of hs) addOpeningX(world, M, z, h);
  };
  const wallZ = (x, from, to, holes = []) => {
    const hs = holes.slice().sort((a, b) => a.from - b.from);
    let cursor = from;
    const seg = (a, b, y0, y1) => {
      if (b - a < 0.001 || y1 - y0 < 0.001) return;
      const mesh = box(p, T, y1 - y0, b - a, M.wall, x, (y0 + y1) / 2, (a + b) / 2);
      world.walls.push({ mesh, axis: 'z', fixed: x, from: a, to: b, material: M.wall });
    };
    for (const h of hs) {
      seg(cursor, h.from, 0, H);
      seg(h.from, h.to, 0, h.sill || 0);
      seg(h.from, h.to, h.head ?? H, H);
      cursor = h.to;
    }
    seg(cursor, to, 0, H);
    for (const h of hs) addOpeningZ(world, M, x, h);
  };

  // 外墙
  wallX(0, 0, W, [
    { from: 1.2, to: 2.8, sill: 0.95, head: 2.25, type: 'window' },
    { from: 10.2, to: 11.9, sill: 1.55, head: 2.35, type: 'window' }
  ]);
  wallX(7.6, 0, 4.8, [{ from: 1.0, to: 2.7, sill: 0.85, head: 2.35, type: 'window' }]);
  wallX(7.6, 7.8, 8.2);
  wallX(8.2, 10.8, 13.2);
  wallX(7.6, 8.4, 10.8, [{ from: 9.2, to: 10.0, sill: 1.05, head: 2.2, type: 'window' }]);
  // 阳台推拉门（整面玻璃）
  addSlider(world, M, 4.8, 7.8, 7.6);
  wallZ(0, 0, 7.6, [
    { from: 2.25, to: 3.65, sill: 0.9, head: 2.35, type: 'window' },
    { from: 5.8, to: 6.7, sill: 0, head: 2.1, type: 'door' }
  ]);
  wallZ(13.2, 0, 8.2, [
    { from: 1.0, to: 3.0, sill: 0.75, head: 2.35, type: 'window' },
    { from: 6.2, to: 7.2, sill: 1.5, head: 2.2, type: 'windowFrost' }
  ]);
  // 内墙
  wallZ(8.4, 0, 4.4);
  wallZ(8.4, 5.6, 7.6);
  wallX(4.4, 8.4, 13.2, [{ from: 8.7, to: 9.6, sill: 0, head: 2.1, type: 'door' }]);
  wallZ(10.8, 5.6, 8.2);
  wallX(5.6, 10.8, 13.2, [{ from: 11.9, to: 12.8, sill: 0, head: 2.1, type: 'door' }]);

  // 天花板（俯瞰时隐藏）
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.96, side: THREE.DoubleSide }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(W / 2, H, D / 2);
  ceil.receiveShadow = true;
  ceil.visible = false;
  p.add(ceil);
  world.ceiling = ceil;

  // 踢脚线：主要墙脚一圈（薄、深色）
  const skirt = (x0, z0, x1, z1) => box(p, x1 - x0 || 0.025, 0.09, z1 - z0 || 0.025, M.base, (x0 + x1) / 2, 0.045, (z0 + z1) / 2);
  skirt(0.02, 0.02, W - 0.02, 0.035);
  skirt(0.02, 0.02, 0.035, 7.58);
  skirt(0.02, 7.58, 4.8, 7.585);
  skirt(0.02, 4.38, 8.38, 4.405);
  skirt(8.42, 5.62, 10.78, 5.645);
  skirt(10.82, 5.62, 13.18, 5.645);

  // 门外的小平台（视觉锚点）
  const threshold = box(p, 0.9, 0.02, 0.18, M.stoneDark, 0.08, 0.01, 6.25);
  threshold.receiveShadow = true;
}

function addOpeningX(world, M, z, h) {
  if (!h.type || h.type === 'door') return addDoorFrame(world, M, 'x', z, h);
  addWindow(world, M, 'x', z, h);
}
function addOpeningZ(world, M, x, h) {
  if (!h.type || h.type === 'door') return addDoorFrame(world, M, 'z', x, h);
  addWindow(world, M, 'z', x, h);
}

function addDoorFrame(world, M, axis, fixed, h) {
  const p = world.root;
  const frame = M.oak;
  const w = h.to - h.from;
  const head = h.head ?? 2.1;
  const t = 0.05;
  if (axis === 'x') {
    box(p, w, t, T + 0.03, frame, (h.from + h.to) / 2, head + t / 2, fixed);
    box(p, t, head, T + 0.03, frame, h.from + t / 2, head / 2, fixed);
    box(p, t, head, T + 0.03, frame, h.to - t / 2, head / 2, fixed);
  } else {
    box(p, T + 0.03, t, w, frame, fixed, head + t / 2, (h.from + h.to) / 2);
    box(p, T + 0.03, head, t, frame, fixed, head / 2, h.from + t / 2);
    box(p, T + 0.03, head, t, frame, fixed, head / 2, h.to - t / 2);
  }
}

function addWindow(world, M, axis, fixed, h) {
  const p = world.root;
  const glass = h.type === 'windowFrost' ? M.glassFrost : M.glass;
  const w = h.to - h.from;
  const hh = h.head - h.sill;
  const cy = (h.sill + h.head) / 2;
  const frame = M.dark;
  const t = 0.045;
  if (axis === 'x') {
    const cx = (h.from + h.to) / 2;
    const glassMesh = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.04, hh - 0.04), glass);
    glassMesh.position.set(cx, cy, fixed);
    p.add(glassMesh);
    box(p, w + 0.06, t, 0.08, frame, cx, h.sill, fixed);
    box(p, w + 0.06, t, 0.08, frame, cx, h.head, fixed);
    box(p, t, hh, 0.08, frame, h.from, cy, fixed);
    box(p, t, hh, 0.08, frame, h.to, cy, fixed);
    box(p, 0.03, hh, 0.03, frame, cx, cy, fixed);
    box(p, w + 0.1, 0.035, 0.2, M.base, cx, h.sill - 0.02, fixed);
  } else {
    const cz = (h.from + h.to) / 2;
    const glassMesh = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.04, hh - 0.04), glass);
    glassMesh.rotation.y = Math.PI / 2;
    glassMesh.position.set(fixed, cy, cz);
    p.add(glassMesh);
    box(p, 0.08, t, w + 0.06, frame, fixed, h.sill, cz);
    box(p, 0.08, t, w + 0.06, frame, fixed, h.head, cz);
    box(p, 0.08, hh, t, frame, fixed, cy, h.from);
    box(p, 0.08, hh, t, frame, fixed, cy, h.to);
    box(p, 0.03, hh, 0.03, frame, fixed, cy, cz);
    box(p, 0.2, 0.035, w + 0.1, M.base, fixed, h.sill - 0.02, cz);
  }
}

function addSlider(world, M, x0, x1, z) {
  const p = world.root;
  const frame = M.dark;
  box(p, x1 - x0, 0.06, 0.09, frame, (x0 + x1) / 2, 0.03, z);
  box(p, x1 - x0, 0.06, 0.09, frame, (x0 + x1) / 2, 2.24, z);
  box(p, 0.06, 2.2, 0.09, frame, x0, 1.14, z);
  box(p, 0.06, 2.2, 0.09, frame, x1, 1.14, z);
  box(p, 0.045, 2.1, 0.055, frame, (x0 + x1) / 2, 1.1, z);
  // 2026-11-12：原来固定扇宽 2.9、中心偏右 0.3，右边缘顶到 8.05（洞口只到 7.8），
  // 活动扇中心在 5.2、宽 1.44，左边缘伸到 4.48（洞口从 4.8 起）——两片都压回框内。
  const fixedW = (x1 - x0) * 0.52;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(fixedW, 2.1), M.glass);
  glass.position.set(x1 - fixedW / 2 - 0.06, 1.12, z + 0.01);
  p.add(glass);
  // 半开的推拉扇
  const pane = new THREE.Group();
  box(pane, (x1 - x0) * 0.48, 2.08, 0.04, M.glass, 0, 1.1, 0);
  box(pane, (x1 - x0) * 0.48, 0.04, 0.05, frame, 0, 0.07, 0);
  box(pane, (x1 - x0) * 0.48, 0.04, 0.05, frame, 0, 2.13, 0);
  box(pane, 0.04, 2.08, 0.05, frame, -(x1 - x0) * 0.24, 1.1, 0);
  box(pane, 0.04, 2.08, 0.05, frame, (x1 - x0) * 0.24, 1.1, 0);
  pane.position.set(x0 + 0.06 + ((x1 - x0) * 0.48) / 2, 0, z - 0.035);
  p.add(pane);
}

// ── 家具 ──────────────────────────────────────────────────────────────────
function addHotspot(world, x, z, radius, data) {
  const geo = new THREE.CylinderGeometry(radius, radius, 1.25, 10);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  m.position.set(x, 0.62, z);
  m.userData.hotspot = data;
  m.name = `hotspot:${data.title}`;
  world.root.add(m);
  world.hotspots.push(m);
  return m;
}

function buildKitchen(world, M) {
  const p = world.root;
  // Joinery stays inside the original worktop footprint. The reveals, inset
  // doors and recessed plinth give the cabinet mass a readable construction.
  const panel = (parent, width, height, x, y, z) => {
    rbox(parent, width, height, 0.034, 0.016, M.cream, x, y, z);
    rbox(parent, width - 0.085, height - 0.085, 0.008, 0.012, M.white, x, y, z + 0.019);
    box(parent, 0.2, 0.018, 0.025, M.brass, x, y + height * 0.33, z + 0.044);
  };
  const ring = (radius, tube, material, x, y, z) => {
    const mesh = addMesh(p, new THREE.TorusGeometry(radius, tube, 6, 24), material, x, y, z);
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  };
  const counterTop = M.stone;
  box(p, 3.6, 0.56, 0.58, M.cream, 2.1, 0.43, 0.58);
  box(p, 3.6, 0.16, 0.025, M.cream, 2.1, 0.79, 0.3025);
  for (const x of [0.3125, 3.8875]) box(p, 0.025, 0.16, 0.58, M.cream, x, 0.79, 0.58);
  box(p, 3.46, 0.13, 0.47, M.darkWood, 2.1, 0.085, 0.53);
  // Four stone pieces form a real sink opening instead of covering the bowl.
  rbox(p, 0.59, 0.045, 0.62, 0.009, counterTop, 0.585, 0.9, 0.58);
  rbox(p, 2.39, 0.045, 0.62, 0.009, counterTop, 2.715, 0.9, 0.58);
  box(p, 0.64, 0.045, 0.09, counterTop, 1.2, 0.9, 0.315);
  box(p, 0.64, 0.045, 0.11, counterTop, 1.2, 0.9, 0.835);
  box(p, 3.6, 0.09, 0.025, counterTop, 2.1, 0.96, 0.286);
  // A fine shadow gap separates the counter and doors; every front is aligned.
  box(p, 3.55, 0.022, 0.018, M.darkWood, 2.1, 0.855, 0.878);
  for (let i = 0; i < 4; i++) panel(p, 0.872, 0.65, 0.765 + i * 0.89, 0.5, 0.885);

  // Recessed stainless basin, separate rolled rim, drain and gooseneck faucet.
  rbox(p, 0.61, 0.018, 0.4, 0.008, M.steel, 1.2, 0.785, 0.57);
  box(p, 0.018, 0.125, 0.4, M.steel, 0.9, 0.848, 0.57);
  box(p, 0.018, 0.125, 0.4, M.steel, 1.5, 0.848, 0.57);
  box(p, 0.6, 0.125, 0.018, M.steel, 1.2, 0.848, 0.375);
  box(p, 0.6, 0.125, 0.018, M.steel, 1.2, 0.848, 0.765);
  for (const x of [0.886, 1.514]) box(p, 0.032, 0.013, 0.436, M.steel, x, 0.929, 0.57);
  for (const z of [0.36, 0.78]) box(p, 0.6, 0.013, 0.032, M.steel, 1.2, 0.929, z);
  cyl(p, 0.032, 0.032, 0.004, M.dark, 1.2, 0.797, 0.57, 20);
  ring(0.029, 0.004, M.steel, 1.2, 0.802, 0.57);
  cyl(p, 0.039, 0.039, 0.018, M.brass, 1.2, 0.934, 0.31, 20);
  const tapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.2, 0.94, 0.31), new THREE.Vector3(1.2, 1.17, 0.31),
    new THREE.Vector3(1.2, 1.24, 0.4), new THREE.Vector3(1.2, 1.2, 0.52),
    new THREE.Vector3(1.2, 1.12, 0.53)
  ]);
  addMesh(p, new THREE.TubeGeometry(tapCurve, 16, 0.017, 8, false), M.brass, 0, 0, 0);
  rbox(p, 0.075, 0.018, 0.024, 0.006, M.brass, 1.26, 1.0, 0.31);

  // Flush induction top with a narrow brushed trim and readable cooking zones.
  // 2026-12-02（几何修复）：原中心 x=2.90、罩体宽 0.82（2.49~3.31）压住北窗
  // （wallX(0) 洞口 x1.2~2.8 / sill0.95 / head2.25）右段 0.31m。整组东移 0.30m 到 3.20，
  // 罩体收窄到 0.62（2.89~3.51）彻底让开窗洞；灶面 0.74（2.83~3.57）仍在台面内。
  rbox(p, 0.74, 0.018, 0.51, 0.008, M.steel, 3.2, 0.93, 0.58);
  box(p, 0.71, 0.012, 0.48, M.black, 3.2, 0.944, 0.58);
  for (let ix = 0; ix < 2; ix++) for (let iz = 0; iz < 2; iz++) {
    ring(0.075, 0.003, M.stoneDark, 3.04 + ix * 0.3, 0.953, 0.46 + iz * 0.23);
  }
  for (let i = 0; i < 3; i++) box(p, 0.032, 0.002, 0.009, M.steel, 3.12 + i * 0.075, 0.953, 0.77);
  // Hood now has its own opening between the upper cabinets, not through them.
  rbox(p, 0.62, 0.12, 0.48, 0.02, M.steel, 3.2, 1.72, 0.4);
  rbox(p, 0.27, 0.86, 0.25, 0.012, M.steel, 3.2, 2.19, 0.4);
  box(p, 0.55, 0.012, 0.35, M.dark, 3.2, 1.654, 0.42);
  box(p, 0.40, 0.008, 0.22, M.steel, 3.2, 1.646, 0.4);
  for (const x of [2.93, 3.47]) cyl(p, 0.028, 0.028, 0.008, M.bulbWarm, x, 1.646, 0.56);
  // 2026-11-30：原来这组吊柜宽 2.1、从 x=0.30 铺到 2.40，正挡在北窗（墙洞 x1.2~2.8、
  // sill 0.95 / head 2.25）前面约 1.2m，窗上半部整块被柜门遮死（实测占位盒 x0.30~2.40 y1.58~2.30）。
  // 缩到窗左侧的 0.10~1.10 一列两门，窗洞与抽油烟机罩（x2.765~3.035）之间留空。
  box(p, 1.0, 0.72, 0.34, M.cream, 0.6, 1.94, 0.42);
  for (let i = 0; i < 2; i++) panel(p, 0.46, 0.674, 0.345 + i * 0.51, 1.94, 0.6);
  // 2026-12-02：右侧吊柜跟着灶台东移并收窄到 0.36（3.54~3.90），与烟罩 3.51 留 0.03 缝。
  box(p, 0.36, 0.72, 0.34, M.cream, 3.72, 1.94, 0.42);
  panel(p, 0.334, 0.674, 3.72, 1.94, 0.6);
  box(p, 0.98, 0.025, 0.36, M.oak, 0.6, 1.57, 0.42);
  box(p, 0.34, 0.025, 0.36, M.oak, 3.72, 1.57, 0.42);

  // West return: the same fronts turned toward the aisle.
  // 2026-12-02（几何修复）：台面 z1 原到 2.27、柜体到 2.25，正好啃进西窗
  // （wallZ(0) 洞 z2.25~3.65 / sill0.90 / head2.35）0.02m。中心 1.55→1.52 并
  // 把柜体 1.40→1.32、台面 1.44→1.40，z 落到 0.82~2.22，窗洞左界前留 0.03 余量。
  // 2026-12-02（几何修复）：L 角处回转台台面 z 从 0.82 起，与主操作台台面
  // （z0.27~0.89）在同一高度（y0.878~0.922）重叠 0.59 x 0.07，双层石板互穿、会闪面。
  // 回转台整体北移，台面改从 0.89（主台面前沿）起铺到 2.22，正好接缝不叠：
  // 台面长 1.33 中心 1.555、柜体 0.92~2.20 长 1.28 中心 1.56、踢脚 0.95~2.17。
  // 北端 2.22 仍让开西窗 z2.25。
  // 2026-12-02（二次）：台面接缝已对齐，但主操作台最左一扇门板（x0.765）的铜把手
  // 是 0.20 宽、z0.9165~0.9415，扎进回转台柜体（z0.92 起）0.0215。
  // 柜体南端退到 0.945（长 1.255 中心 1.5725），踢脚退到 0.975；台面仍从 0.89 起接缝。
  box(p, 0.6, 0.72, 1.255, M.cream, 0.58, 0.51, 1.5725);
  box(p, 0.48, 0.13, 1.195, M.darkWood, 0.53, 0.085, 1.5725);
  rbox(p, 0.64, 0.045, 1.33, 0.009, counterTop, 0.58, 0.9, 1.555);
  for (let i = 0; i < 2; i++) {
    const front = new THREE.Group();
    // 2026-12-02：抽屉面旋转后沿 z 铺开 ±0.337，原中心 1.24/1.94 使第二片到 2.277，
    // 越过西窗左界 2.25 有 0.03。门板宽收 0.674→0.62（半径 0.31）、中心 1.26/1.90：
    // 两片各 0.95~1.57 / 1.59~2.21，收在柜体（0.92~2.20）内，且让开窗洞。
    front.position.set(0.885, 0, 1.26 + i * 0.64);
    front.rotation.y = Math.PI / 2;
    p.add(front);
    panel(front, 0.62, 0.65, 0, 0.5, 0);
  }
  // Compact espresso machine: inset brewing bay and a separate drip tray.
  rbox(p, 0.28, 0.36, 0.26, 0.025, M.steel, 0.56, 1.1, 1.3);
  rbox(p, 0.215, 0.22, 0.013, 0.012, M.black, 0.56, 1.075, 1.437);
  box(p, 0.235, 0.018, 0.13, M.steel, 0.56, 0.94, 1.43);
  box(p, 0.16, 0.055, 0.06, M.dark, 0.56, 1.16, 1.465);
  cyl(p, 0.018, 0.018, 0.02, M.brass, 0.63, 1.24, 1.44).rotation.x = Math.PI / 2;
  cyl(p, 0.036, 0.032, 0.073, M.ceramic, 0.56, 0.985, 1.45, 20);
  ring(0.034, 0.004, M.ceramic, 0.56, 1.023, 1.45);
  // Open shelf with two discrete brass brackets.
  rbox(p, 0.18, 0.035, 1.26, 0.008, M.oak, 0.5, 1.52, 1.56);
  for (const z of [1.09, 2.05]) {
    box(p, 0.16, 0.018, 0.025, M.brass, 0.47, 1.49, z);
    box(p, 0.018, 0.13, 0.025, M.brass, 0.395, 1.43, z);
  }
  for (let i = 0; i < 5; i++) {
    const mugMat = i % 2 ? M.ceramic : M.fabricBlue;
    cyl(p, 0.045, 0.038, 0.09, mugMat, 0.5, 1.585, 1.05 + i * 0.24, 16);
    cyl(p, 0.035, 0.035, 0.002, M.dark, 0.5, 1.632, 1.05 + i * 0.24, 16);
  }
  // Refrigerator has a recessed gasket, separate door leaves and two handles.
  // 2026-12-02（几何修复）：原中心 z=2.70（体块 2.35~3.05）正压在西窗
  // （wallZ(0) 洞口 z2.25~3.65 / sill0.90 / head2.35）前 0.22m 处，1.90m 高的箱体把整窗封死。
  // 西墙 z3.65~5.8 是实心段，整组沿 +z 平移 1.40m 到中心 4.10（体块 3.75~4.45）：
  // 窗洞完全让开，南侧距鞋柜（z4.89）0.44m、东侧距餐桌（x1.35）0.24m。
  rbox(p, 0.72, 1.9, 0.7, 0.035, M.cream, 0.66, 0.95, 4.1);
  box(p, 0.02, 1.78, 0.66, M.dark, 1.023, 0.96, 4.1);
  rbox(p, 0.035, 0.88, 0.642, 0.012, M.steel, 1.045, 1.42, 4.1);
  rbox(p, 0.035, 0.83, 0.642, 0.012, M.steel, 1.045, 0.53, 4.1);
  for (const y of [1.32, 0.63]) {
    rbox(p, 0.035, 0.32, 0.028, 0.008, M.brass, 1.09, y, 3.85);
    for (const dy of [-0.12, 0.12]) box(p, 0.036, 0.018, 0.024, M.brass, 1.072, y + dy, 3.85);
  }
  box(p, 0.024, 0.045, 0.51, M.dark, 1.028, 0.04, 4.1);
  const notes = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), new THREE.MeshBasicMaterial({ map: world.textures.note, transparent: true }));
  notes.rotation.y = Math.PI / 2;
  notes.position.set(1.064, 1.42, 4.2);
  p.add(notes);
  for (let i = 0; i < 3; i++) {
    const dot = cyl(p, 0.02, 0.02, 0.008, [M.terracotta, M.blue, M.fabricOchre][i], 1.067, 1.62 + (i % 2) * 0.09, 4.23 - i * 0.15);
    dot.rotation.z = Math.PI / 2;
  }
  // Everyday countertop objects, deliberately sparse at room scale.
  cyl(p, 0.1, 0.065, 0.065, M.ceramic, 3.5, 0.96, 0.62, 24);
  for (let i = 0; i < 4; i++) {
    addMesh(p, new THREE.SphereGeometry(0.045, 10, 8), i % 2 ? M.terracotta : M.fabricOchre,
      3.44 + (i % 2) * 0.08, 1.005, 0.58 + Math.floor(i / 2) * 0.07);
  }
  rbox(p, 0.32, 0.022, 0.23, 0.01, M.oak, 2.0, 0.945, 0.62, 0.2);
  rbox(p, 0.14, 0.25, 0.1, 0.012, M.darkWood, 0.62, 1.055, 2.05);
  plant(world, 3.9, 3.3, 0.9);
  addHotspot(world, 1.5, 4.1, 0.45, { title: '冰箱', sub: '门上贴着一张便利贴：今天也要好好吃饭', room: 'kitchen', spot: 'fridge', label: '冰箱前' });
  addHotspot(world, 1.3, 1.45, 0.4, { title: '水槽', sub: '水龙头有点松，杯子倒扣在沥水架上', room: 'kitchen', spot: 'sink', label: '水槽前' });
  addHotspot(world, 3.15, 1.45, 0.4, { title: '灶台', sub: '锅还热着，台面上有一小撮盐', room: 'kitchen', spot: 'stove', label: '灶台前' });
}

function buildDining(world, M) {
  // 2026-12-02（用户指示）：餐桌由南侧 z=6.00 移回厨房区居中、略靠踢脚黑线（z=4.39）。
  // 厨房瓷砖区 x[0,4.2] z[0,7.6]，黑线以北可用到 z=4.39；桌心取 z=3.35：
  // 桌体 z2.90~3.80、南北两椅 z2.41~4.29，距黑线留 0.09m、距北侧柜体（到 1.55）留 0.86m。
  const p = world.root;
  // Rotate the rounded profile into the tabletop plane; regular rbox rounds XY.
  const slab = (parent, w, d, h, radius, material, x, y, z) => {
    const mesh = rbox(parent, w, d, h, radius, material, x, y, z);
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  };
  const rod = (parent, a, b, radius, material, bottomRadius = radius) => {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
    const axis = to.clone().sub(from);
    const center = from.clone().add(to).multiplyScalar(0.5);
    const mesh = cyl(parent, radius, bottomRadius, axis.length(), material, center.x, center.y, center.z, 12);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
    return mesh;
  };
  // A softly rounded oak top, dark edge shadow, four aprons and tapered legs.
  // 2026-12-02（用户指示）：餐桌由 z=4.9 移到 z=6.00 —— 黑线（skirt z=4.38~4.405）与南墙（z=7.58）
  // 之间的餐厅区中心是 (4.38+7.58)/2=3.33，地面「餐厅」标签也正在 z=3.35。原来桌心 4.9 偏北 1.1m，
  // 挤在黑线边上、南侧空出一大片。桌、椅、餐具、吊灯、点光、热点全部同步 +1.10。
  slab(p, 1.47, 0.87, 0.035, 0.11, M.walnut, 2.1, 0.713, 3.35);
  slab(p, 1.5, 0.9, 0.055, 0.12, M.oak, 2.1, 0.74, 3.35);
  for (const dz of [-0.32, 0.32]) box(p, 1.15, 0.095, 0.035, M.walnut, 2.1, 0.654, 3.35 + dz);
  for (const dx of [-0.57, 0.57]) box(p, 0.035, 0.095, 0.62, M.walnut, 2.1 + dx, 0.654, 3.35);
  for (const [x, z] of [[1.45, 2.98], [2.75, 2.98], [1.45, 3.72], [2.75, 3.72]]) {
    const top = [x + (2.1 - x) * 0.1, 0.708, z + (3.35 - z) * 0.14];
    rod(p, [x, 0.025, z], top, 0.038, M.walnut, 0.024);
    cyl(p, 0.025, 0.025, 0.028, M.brass, x, 0.02, z, 12);
  }
  // Bent plywood backs and upholstered seats replace the block chair backs.
  // Both anchors and seat elevation remain aligned to the original layout.
  const diningChair = (x, z, ry) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; p.add(g);
    slab(g, 0.44, 0.44, 0.047, 0.07, M.oak, 0, 0.449, 0);
    slab(g, 0.39, 0.37, 0.025, 0.065, M.linen, 0, 0.482, 0.018);
    slab(g, 0.374, 0.355, 0.036, 0.064, M.fabricCream, 0, 0.498, 0.018);
    for (const side of [-1, 1]) {
      rod(g, [side * 0.185, 0.025, 0.185], [side * 0.15, 0.43, 0.145], 0.024, M.walnut, 0.017);
      rod(g, [side * 0.185, 0.025, -0.195], [side * 0.17, 0.75, -0.17], 0.021, M.walnut, 0.018);
      box(g, 0.025, 0.057, 0.31, M.walnut, side * 0.165, 0.4, 0);
    }
    box(g, 0.32, 0.057, 0.025, M.walnut, 0, 0.4, 0.155);
    // Closed annular profile creates an actual 22 mm thick curved backrest.
    const shape = new THREE.Shape();
    for (let i = 0; i <= 16; i++) {
      const a = -0.64 + i / 16 * 1.28;
      const x = Math.sin(a) * 0.36, y = Math.cos(a) * 0.36 - 0.16;
      if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    }
    for (let i = 16; i >= 0; i--) {
      const a = -0.64 + i / 16 * 1.28;
      shape.lineTo(Math.sin(a) * 0.338, Math.cos(a) * 0.338 - 0.16);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, steps: 1, curveSegments: 1 });
    geo.translate(0, 0, -0.11);
    const back = addMesh(g, geo, M.oak, 0, 0.77, 0);
    back.rotation.x = -Math.PI / 2;
  };
  // 2026-12-02（几何修复）：南椅原 (2.1, 4.28)，靠背竖杆（rod 到 y0.75、z+0.17）
  // 顶到桌面下沿（y0.708）里 0.06 x 0.10，椅背戳穿桌板。南移 0.10 到 4.18：
  // 靠背最北 4.35，桌面南沿 4.45，留 0.10 缝；座面仍在桌下正常就位。
  diningChair(2.1, 2.63, 0);
  // 2026-12-02：北椅原 (2.1, 5.53)，靠背竖杆插进桌面下沿 0.06 x 0.10。北移 0.10 到 2.98。
  // 2026-12-02（餐桌南移至 6.00）：两椅随之 +1.10，间距与桌沿 0.05 保持不变。
  diningChair(2.1, 4.07, Math.PI);
  // Woven runner and ceramic place settings; no floating or intersecting dishes.
  slab(p, 1.12, 0.24, 0.005, 0.018, M.linenBlue, 2.1, 0.771, 3.35);
  cyl(p, 0.065, 0.095, 0.18, M.ceramic, 2.05, 0.865, 3.33, 24);
  cyl(p, 0.04, 0.065, 0.07, M.ceramic, 2.05, 0.99, 3.33, 24);
  for (let i = 0; i < 3; i++) {
    rod(p, [2.05, 0.99, 3.33], [2.05 + (i - 1) * 0.06, 1.19 - Math.abs(i - 1) * 0.025, 3.33], 0.006, M.plant);
    addMesh(p, new THREE.SphereGeometry(0.035, 10, 8), i % 2 ? M.fabricOchre : M.fabricBlue,
      2.05 + (i - 1) * 0.06, 1.19 - Math.abs(i - 1) * 0.025, 3.33);
  }
  for (const z of [3.10, 3.70]) {
    slab(p, 0.48, 0.28, 0.005, 0.022, M.linen, 2.1, 0.772, z);
    cyl(p, 0.113, 0.095, 0.012, M.ceramic, 2.1, 0.782, z, 24);
    const rim = addMesh(p, new THREE.TorusGeometry(0.111, 0.009, 6, 24), M.ceramic, 2.1, 0.79, z);
    rim.rotation.x = -Math.PI / 2;
    box(p, 0.013, 0.006, 0.155, M.steel, 1.92, 0.78, z);
    box(p, 0.014, 0.006, 0.16, M.steel, 2.28, 0.78, z);
  }
  // Layered pendant with inner lining, a rolled lip and ceiling rose.
  const shadeMat = M.dark.clone(); shadeMat.side = THREE.DoubleSide;
  const shade = addMesh(p, new THREE.ConeGeometry(0.24, 0.22, 24, 1, true), shadeMat, 2.1, 2.02, 3.35);
  const liningMat = M.cream.clone(); liningMat.side = THREE.DoubleSide;
  addMesh(p, new THREE.ConeGeometry(0.226, 0.203, 24, 1, true), liningMat, 2.1, 2.02, 3.35);
  const lip = addMesh(p, new THREE.TorusGeometry(0.235, 0.009, 6, 32), M.brass, 2.1, 1.912, 3.35);
  lip.rotation.x = -Math.PI / 2;
  const bulb = addMesh(p, new THREE.SphereGeometry(0.055, 12, 8), M.bulb, 2.1, 1.96, 3.35);
  cyl(p, 0.006, 0.006, 0.7, M.dark, 2.1, 2.5, 3.35);
  cyl(p, 0.065, 0.065, 0.025, M.dark, 2.1, 2.78, 3.35);
  world.lampMaterials.push(bulb.material);
  addHotspot(world, 3.2, 3.35, 0.45, { title: '餐桌', sub: '桌上有半杯凉掉的水，花瓶里的花该换了', room: 'kitchen', spot: 'dining', label: '餐桌边' });
}

function chair(world, x, z, ry, M) {
  const p = world.root;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  p.add(g);
  rbox(g, 0.44, 0.06, 0.44, 0.03, M.oak, 0, 0.45, 0);
  for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) {
    cyl(g, 0.018, 0.022, 0.45, M.walnut, dx, 0.225, dz);
  }
  rbox(g, 0.42, 0.42, 0.05, 0.03, M.oak, 0, 0.68, -0.2);
  rbox(g, 0.36, 0.06, 0.3, 0.02, M.fabricCream, 0, 0.49, 0.02);
}

function buildLiving(world, M, textures) {
  const p = world.root;
  // 地毯
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.4), new THREE.MeshStandardMaterial({ map: textures.rugLiving, roughness: 0.98, envMapIntensity: 0.12 }));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(6.3, 0.014, 2.9);
  rug.receiveShadow = true;
  p.add(rug);

  // 电视柜：细边橡木框、内退底座与奶油色分格门板。
  for (const x of [5.35, 7.25]) for (const z of [0.23, 0.49]) cyl(p, 0.018, 0.023, 0.12, M.walnut, x, 0.06, z, 10);
  furnitureSoftBox(p, 2.2, 0.30, 0.42, 0.025, M.oak, 6.3, 0.27, 0.36);
  furnitureTop(p, 2.22, 0.44, 0.035, 0.04, M.oakLight, 6.3, 0.437, 0.36);
  box(p, 2.08, 0.25, 0.012, M.darkWood, 6.3, 0.27, 0.577);
  for (const x of [5.60, 7.0]) {
    furnitureSoftBox(p, 0.63, 0.245, 0.025, 0.012, M.cream, x, 0.27, 0.589);
    box(p, 0.22, 0.014, 0.018, M.brass, x, 0.33, 0.61);
  }
  // 中间的开放格与层板，书脊从阴影槽里露出。
  box(p, 0.68, 0.018, 0.035, M.oakLight, 6.3, 0.25, 0.592);
  for (let i = 0; i < 3; i++) box(p, 0.29 - i * 0.015, 0.024, 0.025, [M.teal, M.linen, M.terracotta][i], 6.21, 0.28 + i * 0.026, 0.598);
  furnitureSoftBox(p, 0.18, 0.045, 0.035, 0.008, M.black, 6.49, 0.29, 0.60);
  // 电视
  box(p, 1.78, 1.02, 0.055, M.black, 6.3, 1.2, 0.27);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.68, 0.92), M.screen);
  screen.position.set(6.3, 1.2, 0.3);
  p.add(screen);
  world.tvScreen = screen;
  box(p, 0.075, 0.28, 0.045, M.dark, 6.3, 0.59, 0.28);
  furnitureTop(p, 0.48, 0.22, 0.025, 0.035, M.dark, 6.3, 0.468, 0.3);
  // 音箱
  for (const x of [5.2, 7.4]) {
    cyl(p, 0.05, 0.06, 0.5, M.dark, x, 0.25, 0.3);
  }

  // 沙发：独立软包、退台底框、连续包边。坐垫顶面仍为 y=0.48。
  // 2026-12-02（用户指示）：整组再北移 0.72m —— 原 z=4.38 时沙发正压在地毯南沿/踢脚黑线
  // （skirt z=4.38~4.405，地毯 1.7~4.1）上。移到 3.66 后沙发 z 跨度 3.23~4.09，整组落在地毯内、
  // 完全越过黑线。茶几与落地灯按同一组同步北移，保持坐-茶几-电视的动线间距不变。
  const sx = 6.3; const sz = 3.60;
  furnitureSoftBox(p, 2.0, 0.25, 0.86, 0.055, M.navy, sx, 0.245, sz);
  furnitureSoftBox(p, 1.92, 0.055, 0.78, 0.018, M.walnut, sx, 0.105, sz);
  furnitureSoftBox(p, 2.08, 0.46, 0.16, 0.06, M.navy, sx, 0.5, sz + 0.4);
  for (let i = 0; i < 2; i++) {
    const cx = sx - 0.48 + i * 0.96;
    furnitureSoftBox(p, 0.925, 0.18, 0.72, 0.075, M.fabricBlue, cx, 0.39, sz - 0.055);
    const seam = furniturePiping(p, 0.927, 0.722, 0.05, M.linenBlue, cx, 0.405, sz - 0.055);
    seam.rotation.x = -Math.PI / 2;
    const back = new THREE.Group(); back.position.set(cx, 0.585, sz + 0.29); back.rotation.x = 0.10; p.add(back);
    furnitureSoftBox(back, 0.925, 0.36, 0.19, 0.07, M.fabricBlue, 0, 0, 0);
    furniturePiping(back, 0.86, 0.30, 0.055, M.linenBlue, 0, 0, -0.097, 0.003);
  }
  for (const dx of [-1.02, 1.02]) {
    furnitureSoftBox(p, 0.16, 0.5, 0.82, 0.05, M.navy, sx + dx, 0.4, sz);
    furnitureSoftBox(p, 0.20, 0.08, 0.86, 0.035, M.fabricBlue, sx + dx, 0.66, sz);
  }
  for (const [dx, dz] of [[-0.85, -0.32], [0.85, -0.32], [-0.85, 0.32], [0.85, 0.32]]) {
    cyl(p, 0.027, 0.018, 0.12, M.walnut, sx + dx, 0.06, sz + dz, 10);
    cyl(p, 0.019, 0.019, 0.025, M.brass, sx + dx, 0.015, sz + dz, 10);
  }
  // 抱枕有滚边，薄毯沿坐垫前缘自然垂下。
  for (const [dx, angle, fabric] of [[-0.59, -0.14, M.fabricOchre], [0.58, 0.13, M.fabricCream]]) {
    const pillow = new THREE.Group(); pillow.position.set(sx + dx, 0.625, sz + 0.17); pillow.rotation.set(-0.12, angle, angle * 0.5); p.add(pillow);
    furnitureSoftBox(pillow, 0.36, 0.34, 0.13, 0.08, fabric, 0, 0, 0);
    furniturePiping(pillow, 0.31, 0.29, 0.055, M.linen, 0, 0, -0.066, 0.003);
  }
  furnitureThrow(p, M.linenBlue, sx + 0.65, 0.495, sz - 0.11);
  // 落地灯
  const lampBase = cyl(p, 0.16, 0.18, 0.03, M.dark, 7.82, 0.015, 3.55);
  cyl(p, 0.015, 0.02, 1.55, M.brass, 7.82, 0.78, 3.55);
  const shade2 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.26, 24, 1, true), M.fabricCream);
  shade2.position.set(7.82, 1.6, 3.55);
  shade2.material.side = THREE.DoubleSide;
  p.add(shade2);
  const bulb2 = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), M.bulb);
  bulb2.position.set(7.82, 1.56, 3.55);
  p.add(bulb2);
  world.lampMaterials.push(bulb2.material);

  // 茶几：椭圆角实木桌面、内退边线与下层置物板。
  furnitureTop(p, 1.16, 0.6, 0.055, 0.13, M.oakLight, 6.3, 0.4, 2.38);
  furnitureTop(p, 1.04, 0.48, 0.025, 0.10, M.walnut, 6.3, 0.363, 2.38);
  furnitureTop(p, 0.93, 0.40, 0.026, 0.08, M.oak, 6.3, 0.15, 2.38);
  for (const [dx, dz] of [[-0.43, -0.18], [0.43, -0.18], [-0.43, 0.18], [0.43, 0.18]]) cyl(p, 0.028, 0.018, 0.36, M.walnut, 6.3 + dx, 0.19, 2.38 + dz, 12);
  // 独立封面、书页、杯口与杯柄。
  for (const [x, y, z, angle, cover] of [[6.05, 0.451, 2.31, 0.18, M.terracotta], [6.07, 0.486, 2.32, -0.08, M.fabricBlue]]) {
    const book = new THREE.Group(); book.position.set(x, y, z); book.rotation.y = angle; p.add(book);
    box(book, 0.25, 0.026, 0.18, M.linen, 0, 0, 0);
    box(book, 0.265, 0.005, 0.195, cover, 0, 0.016, 0);
    box(book, 0.265, 0.005, 0.195, cover, 0, -0.016, 0);
    box(book, 0.009, 0.032, 0.195, cover, -0.13, 0, 0);
  }
  // 2026-12-02：杯身/杯盖/杯把/杯垫原本落在 z=3.9 / 3.72，而茶几桌面只在 z 2.8~3.4，
  // 等于四件小物件悬在沙发前上空（下一轮北移后更明显）。现在统一落到碟心 z=2.43 上。
  cyl(p, 0.069, 0.066, 0.009, M.ceramic, 6.55, 0.435, 2.43, 24);
  cyl(p, 0.045, 0.038, 0.085, M.ceramic, 6.55, 0.48, 2.43, 24);
  cyl(p, 0.036, 0.036, 0.002, M.darkWood, 6.55, 0.523, 2.43, 24);
  const handle = addMesh(p, new THREE.TorusGeometry(0.029, 0.008, 6, 16), M.ceramic, 6.601, 0.486, 2.43);
  furnitureSoftBox(p, 0.16, 0.02, 0.06, 0.012, M.dark, 6.5, 0.439, 2.58, -0.2);
  // 小植物
  const pot = cyl(p, 0.055, 0.045, 0.09, M.terracotta, 6.0, 0.4725, 2.50);
  for (let i = 0; i < 4; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), M.plantLight);
    leaf.scale.set(0.5, 1.3, 0.5);
    leaf.position.set(6.0 + Math.cos(i) * 0.04, 0.5725 + i * 0.015, 2.50 + Math.sin(i) * 0.03);
    leaf.rotation.z = (i - 1.5) * 0.3;
    p.add(leaf);
  }

  // 书架（东墙）：开放的柜体，背板在东侧，书脊朝向客厅。
  // 2026-12-02（captain 复核）：bx 原 8.2，背板 bx+0.135+半厚 = 8.347，越 wallZ(8.4) 客厅侧内表面
  // 8.32 达 0.027m。收到 8.16：背板 8.307，留 0.013 余量。
  const bx = 8.16; const bz = 1.75;
  box(p, 0.024, 2.08, 1.42, M.darkWood, bx + 0.135, 1.075, bz);
  for (const z of [bz - 0.705, bz + 0.705]) box(p, 0.3, 2.15, 0.04, M.oak, bx, 1.075, z);
  box(p, 0.3, 0.04, 1.45, M.oakLight, bx, 2.13, bz);
  box(p, 0.3, 0.07, 1.45, M.oak, bx, 0.07, bz);
  for (let i = 0; i < 4; i++) {
    const shelfY = 0.35 + i * 0.48;
    box(p, 0.3, 0.032, 1.38, M.oak, bx, shelfY, bz);
    let cursor = bz - 0.58;
    for (let j = 0; j < 6; j++) {
      const bw = 0.045 + rnd() * 0.035; const bh = 0.20 + rnd() * 0.11;
      const colors = [M.terracotta, M.blue, M.fabricOchre, M.teal, M.linen, M.navy];
      box(p, 0.20, bh, bw, colors[(i + j) % colors.length], bx - 0.02, shelfY + bh / 2 + 0.017, cursor + bw / 2);
      box(p, 0.004, 0.012, bw * 0.65, M.linen, bx - 0.122, shelfY + bh - 0.026, cursor + bw / 2);
      cursor += bw + 0.014;
    }
    if (i % 2 === 0) {
      box(p, 0.19, 0.045, 0.27, M.teal, bx - 0.02, shelfY + 0.040, bz + 0.39);
      box(p, 0.18, 0.035, 0.24, M.linen, bx - 0.025, shelfY + 0.08, bz + 0.37);
    }
  }
  cyl(p, 0.045, 0.075, 0.18, M.ceramic, bx - 0.02, 1.90, bz + 0.43, 24);
  cyl(p, 0.035, 0.035, 0.025, M.ceramic, bx - 0.02, 2.0, bz + 0.43, 24);
  // 饮水机
  // 2026-12-02（用户指示）：靠到沙发西端。沙发组实测 x[5.18,7.42] z[3.03,4.15]，
  // 机身中心放 (4.75, 4.62)：机身 0.42 宽 -> x4.54~4.96、z4.41~4.83，
  // 离沙发西沿 0.22m、离沙发南沿 0.26m，正好靠住沙发角；
  // 该带（x4.4~7.6 / z4.3~5.4）经 _free_space2.mjs 扫描 307 个 0.56x0.56 空位，无遮挡。
  box(p, 0.4, 0.95, 0.4, M.white, 4.75, 0.48, 4.62);
  box(p, 0.34, 0.06, 0.34, M.steel, 4.75, 0.98, 4.62);
  cyl(p, 0.12, 0.14, 0.3, M.blue, 4.75, 1.15, 4.62);
  cyl(p, 0.04, 0.04, 0.06, M.ceramic, 4.93, 0.9, 4.62);
  for (let i = 0; i < 2; i++) cyl(p, 0.035, 0.035, 0.09, M.ceramic, 4.75 + (i ? 0.1 : -0.1), 0.85, 4.74);
  // 大绿植
  // 2026-11-30：原来在 (8.0, 6.85)，实测枝叶 AABB x7.22~8.76 / z6.12~7.60，
  // 正压在阳台推拉门洞（addSlider x4.8~7.8，z=7.6）的右端 x7.22~7.8 上，门开不全。
  // 挪到客厅东南角 (7.55, 6.25)：枝叶 6.77~8.33 x 5.52~7.00，离门洞左界 7.8 留 0.8m。
  // 2026-12-02（几何修复）：原 (7.55, 6.25) scale1.35，叶尖 AABB x7.10~8.43 ——
  // 东侧叶片越过 wallZ(8.4, 5.6~7.6) 内表面 8.32 达 0.11m，整丛插进 0.16 厚的隔墙里
  // （该墙另一侧是家政间，晾衣架 x8.39 起）。西移 0.15 到 7.40：叶尖 6.95~8.28，
  // 离墙内表面留 0.04，也不再碰晾衣架。
  plant(world, 7.40, 6.25, 1.35);
  plant(world, 4.55, 1.0, 1.1);

  // 挂画（卧室墙外侧）
  const art = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.75), new THREE.MeshStandardMaterial({ map: artTexture(0), roughness: 0.8 }));
  art.rotation.y = -Math.PI / 2;
  // 2026-11-29：原来挂在 x=8.405（墙中心线 8.4），画本身埋进墙体 0.075m。
  // wallZ(8.4) 厚 T=0.16，客厅在 x<8.4 一侧，内表面 = 8.4-0.08 = 8.32，画贴 8.308、框中心 8.300。
  // 2026-11-30：画原在 8.308，落在画框（box 厚 0.04、中心 8.3 → 8.28~8.32）体内，
  // 渲染只剩一整块胡桃木。框朝客厅的面是 8.28，画移到 8.276。
  art.position.set(8.276, 1.65, 3.35);
  p.add(art);
  box(p, 0.04, 0.8, 1.05, M.walnut, 8.3, 1.65, 3.35);

  addHotspot(world, 6.3, 3.60, 0.55, { title: '沙发', sub: '靠垫陷下去一小块，毯子卷在扶手上', room: 'living', spot: 'sofa', label: '沙发上' });
  addHotspot(world, 5.18, 4.62, 0.4, { title: '饮水机', sub: '温水按键有点松，杯架上只剩一只杯子', room: 'living', spot: 'water', label: '饮水机旁' });
  addHotspot(world, 7.85, 1.75, 0.45, { title: '书架', sub: '第三层夹着一张手写的便签', room: 'living', spot: 'shelf', label: '书架前' });
  addHotspot(world, 6.3, 1.3, 0.5, { title: '电视', sub: '屏幕里在放海，声音开得很小', room: 'living', spot: 'tv', label: '电视前' });
  addHotspot(world, 6.3, 2.38, 0.4, { title: '茶几', sub: '杯子剩半杯，书翻到一半扣着', room: 'living', spot: 'sofa', label: '茶几旁' });
}

function buildBedroom(world, M, textures) {
  const p = world.root;
  // 地毯
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.7), new THREE.MeshStandardMaterial({ map: textures.rugBed, roughness: 0.98, envMapIntensity: 0.1 }));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(11.1, 0.014, 2.95);
  rug.receiveShadow = true;
  p.add(rug);

  // 床：退台底框、床垫包边与分层床品，维持原有床面高度。
  furnitureSoftBox(p, 2.3, 0.20, 2.15, 0.025, M.walnut, 11.5, 0.21, 1.25);
  box(p, 2.14, 0.09, 1.99, M.darkWood, 11.5, 0.09, 1.25);
  furnitureSoftBox(p, 2.1, 0.22, 1.95, 0.08, M.linen, 11.5, 0.43, 1.3);
  for (const y of [0.385, 0.475]) {
    const seam = furniturePiping(p, 2.102, 1.952, 0.055, M.white, 11.5, y, 1.3, 0.005);
    seam.rotation.x = -Math.PI / 2;
  }
  furnitureSoftBox(p, 2.16, 0.14, 1.45, 0.07, M.fabricCream, 11.5, 0.57, 1.62);
  // 一片连续布面形成细小褶皱；褶皱高度限制在一厘米以内。
  const quiltGeo = new THREE.PlaneGeometry(2.08, 1.37, 24, 20);
  const quiltPositions = quiltGeo.attributes.position;
  for (let i = 0; i < quiltPositions.count; i++) {
    const u = quiltPositions.getX(i); const v = quiltPositions.getY(i);
    const fade = Math.sin((u / 2.08 + 0.5) * Math.PI) * Math.sin((v / 1.37 + 0.5) * Math.PI);
    quiltPositions.setXYZ(i, u, 0.008 * Math.sin(u * 19 + v * 8) * fade, -v);
  }
  quiltGeo.computeVertexNormals();
  addMesh(p, quiltGeo, M.fabricCream, 11.5, 0.641, 1.62);
  furnitureSoftBox(p, 2.16, 0.035, 0.20, 0.015, M.white, 11.5, 0.65, 0.97);
  furnitureSoftBox(p, 2.16, 0.05, 0.55, 0.04, M.fabricOchre, 11.5, 0.665, 2.10);
  for (const z of [1.91, 2.28]) box(p, 2.08, 0.003, 0.014, M.linen, 11.5, 0.692, z);
  for (let i = 0; i < 2; i++) {
    const pillow = new THREE.Group(); pillow.position.set(11.04 + i * 0.90, 0.655, 0.60); pillow.rotation.y = i ? -0.04 : 0.035; p.add(pillow);
    furnitureSoftBox(pillow, 0.72, 0.18, 0.42, 0.085, M.white, 0, 0, 0);
    const seam = furniturePiping(pillow, 0.722, 0.422, 0.065, M.linen, 0, 0.0, 0, 0.003);
    seam.rotation.x = -Math.PI / 2;
  }
  // 床头木框内嵌竖向软包，不增加床头占地。
  furnitureSoftBox(p, 2.34, 1.0, 0.1, 0.045, M.walnut, 11.5, 0.62, 0.2);
  for (let i = 0; i < 6; i++) furnitureSoftBox(p, 0.36, 0.77, 0.075, 0.055, M.fabricBlue, 10.55 + i * 0.38, 0.68, 0.235);
  for (const x of [10.5, 12.5]) for (const z of [0.3, 2.28]) cyl(p, 0.03, 0.025, 0.15, M.walnut, x, 0.075, z, 12);
  // 鲸鱼玩偶
  const wh = new THREE.Group();
  wh.position.set(12.15, 0.72, 1.05);
  wh.rotation.y = -0.6;
  p.add(wh);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 14), M.fabricBlue);
  body.scale.set(1.3, 0.9, 0.85);
  wh.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), M.linen);
  belly.scale.set(1.0, 0.62, 0.55);
  belly.position.set(0.01, -0.06, 0.06);
  wh.add(belly);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.22, 3), M.fabricBlue);
  tail.rotation.z = Math.PI / 2;
  tail.position.set(-0.22, 0.03, 0);
  wh.add(tail);
  for (const dz of [-0.065, 0.065]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), M.black);
    eye.position.set(0.14, 0.02, dz);
    wh.add(eye);
  }
  // 床头柜：薄桌面、抽屉阴缝与实木脚。
  furnitureSoftBox(p, 0.46, 0.37, 0.46, 0.024, M.oak, 10.1, 0.305, 0.55);
  furnitureTop(p, 0.48, 0.48, 0.025, 0.04, M.oakLight, 10.1, 0.502, 0.55);
  box(p, 0.415, 0.30, 0.008, M.darkWood, 10.1, 0.305, 0.783);
  for (const y of [0.225, 0.385]) {
    furnitureSoftBox(p, 0.397, 0.142, 0.018, 0.01, M.cream, 10.1, y, 0.791);
    box(p, 0.11, 0.012, 0.018, M.brass, 10.1, y + 0.025, 0.81);
  }
  for (const x of [9.93, 10.27]) for (const z of [0.38, 0.72]) cyl(p, 0.016, 0.013, 0.13, M.walnut, x, 0.065, z, 10);
  // 台灯
  cyl(p, 0.06, 0.08, 0.22, M.ceramic, 10.1, 0.59, 0.55);
  const shade3 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.2, 20, 1, true), M.fabricCream);
  shade3.position.set(10.1, 0.76, 0.55);
  shade3.material.side = THREE.DoubleSide;
  p.add(shade3);
  const bulb3 = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), M.bulb);
  bulb3.position.set(10.1, 0.72, 0.55);
  p.add(bulb3);
  world.lampMaterials.push(bulb3.material);
  // 书、杯子（床边水）
  box(p, 0.2, 0.03, 0.15, M.terracotta, 9.98, 0.53, 0.72, 0.3);
  cyl(p, 0.035, 0.032, 0.1, M.glass, 10.3, 0.56, 0.65);

  // 书桌（西墙）：圆角实木桌面、内收桌腿和浅抽屉。
  furnitureTop(p, 1.2, 0.55, 0.05, 0.07, M.oakLight, 8.85, 0.74, 3.1);
  box(p, 1.06, 0.08, 0.035, M.walnut, 8.85, 0.675, 2.87);
  box(p, 1.06, 0.08, 0.035, M.walnut, 8.85, 0.675, 3.33);
  for (const [x, z] of [[8.34, 2.89], [9.36, 2.89], [8.34, 3.31], [9.36, 3.31]]) cyl(p, 0.026, 0.018, 0.72, M.walnut, x, 0.36, z, 12);
  furnitureSoftBox(p, 0.31, 0.12, 0.42, 0.012, M.oak, 8.46, 0.65, 3.1);
  box(p, 0.018, 0.014, 0.16, M.brass, 8.62, 0.665, 3.1);
  // 显示器脚与屏幕都落在桌面内，朝向仍与原来相同。
  // 2026-12-02（用户指示「电脑桌的上的物品摆放不合理」）：这一整段会被下面那段
  // 「绕桌面中心转 -90° + 沿 +x 推出」的 Group 收进去，最终世界坐标满足
  //   final_x = 11.86 - Z,  final_z = X - 5.75
  // 原显示器落在 final_z=2.759（书桌 z2.5~3.7 的北端），桌子中间空着、物品全挤在西侧。
  // 这里按最终位置重排：显示器居中靠墙、键盘在显示器正前方、鼠标与杯子分列两侧、
  // 纸本移到角落。下面所有坐标都是「组内坐标」，注释里标了对应的最终世界坐标。
  // 2026-12-02（用户指示「电脑桌的键盘和电脑屏幕摆放参考我的电脑桌面」）：
  // 按用户真实桌面重排 —— 显示器居中靠墙、键盘在正前方居中、鼠标在键盘右手边。
  // 该段会被下面「绕桌面中心转 -90 度 + 沿 +x 推出」的 Group 收进去，最终世界坐标满足
  //   final_x = 11.86 - Z,  final_z = X - 5.75
  // 桌子世界范围 x 8.485~9.035（墙侧 8.485 / 坐人侧 9.035）、z 2.50~3.70；
  // 人坐在 +x 侧朝 -x，其右手边是 -z 方向（所以鼠标要放在较小的 z 上）。
  // 下面全部是组内坐标，行末注释标了对应世界坐标。
  //
  // 显示器：世界 z 居中 3.10、靠墙 x≈8.60；屏 0.44 宽 / 0.32 高 / 0.03 厚；
  // 屏幕下沿压到 0.797（桌面 0.765，留 3cm），屏面法线朝世界 +x 正对人。
  furnitureTop(p, 0.16, 0.14, 0.018, 0.025, M.dark, 8.85, 0.775, 3.26);      // 底座 → final (8.60, 3.10)
  box(p, 0.06, 0.135, 0.14, M.dark, 8.85, 0.838, 3.26);                       // 立柱 → final (8.60, 3.10)
  furnitureSoftBox(p, 0.46, 0.32, 0.03, 0.012, M.black, 8.85, 0.955, 3.26);   // 机身 → final (8.60, 3.10)
  const dscreen = new THREE.Mesh(new THREE.PlaneGeometry(0.442, 0.316), M.deskScreen);
  // 原来 rotation.y = PI/2，叠加 Group 的 -90 度后净旋转为 0，屏面法线朝世界 +z（侧对桌面）；
  // 改成 PI，净旋转仍是 0 但法线翻到 +x，正对坐在东侧的人。
  dscreen.rotation.y = Math.PI;
  dscreen.position.set(8.85, 0.955, 3.243);   // final (8.617, 3.10)，在机身正面前 0.017
  p.add(dscreen);
  world.deskScreen = dscreen;
  // 桌垫 + 键盘：键盘长边沿世界 z（左右），摆在显示器正前方居中；原来 0.15x0.30 是立着的。
  furnitureTop(p, 0.50, 0.34, 0.005, 0.035, M.navy, 8.85, 0.769, 3.02);    // 桌垫 → final (8.84, 3.10)
  furnitureTop(p, 0.44, 0.145, 0.016, 0.012, M.dark, 8.85, 0.784, 3.00);   // 键盘 → final (8.86, 3.10)
  for (let row = 0; row < 4; row++) box(p, 0.36, 0.004, 0.022, M.steel, 8.85, 0.796, 3.045 - row * 0.028);
  // 鼠标：键盘右手边（世界 z 更小），鼠标垫不在这一侧，直接放桌面。
  furnitureSoftBox(p, 0.06, 0.025, 0.10, 0.022, M.dark, 8.50, 0.786, 3.06); // 鼠标 → final (8.80, 2.75)
  // 杯子挪到近身右前角，纸本挪到靠墙左侧，白色小物按照片放在显示器右下。
  cyl(p, 0.045, 0.04, 0.1, M.ceramic, 8.37, 0.82, 2.91, 20);               // 杯子 → final (8.95, 2.62)
  cyl(p, 0.035, 0.035, 0.002, M.darkWood, 8.37, 0.871, 2.91, 20);
  const deskCupHandle = addMesh(p, new THREE.TorusGeometry(0.026, 0.007, 6, 16), M.ceramic, 8.42, 0.825, 2.91);
  box(p, 0.14, 0.025, 0.20, M.terracotta, 8.63, 0.78, 3.24, 0.12);         // 纸本 → final (8.62, 2.88)
  box(p, 0.13, 0.018, 0.19, M.linen, 8.63, 0.784, 3.24, 0.12);
  furnitureSoftBox(p, 0.10, 0.05, 0.12, 0.02, M.white, 9.10, 0.792, 3.31); // 白色小物 → final (8.55, 3.35)
  // 椅子
  // 2026-12-02（几何修复）：椅子座面 x9.13~9.57 横跨书桌两条桌腿（x9.15~9.19 / 9.36），
  // 座面下沿 0.42 压在桌腿顶 0.45 上 0.03。东移 0.08 到 9.43：座面 9.21 起，让开西侧桌腿。
  chair(world, 9.43, 3.1, -Math.PI / 2, M);

  // 2026-11-12：书桌原来长边沿 x（横在房间中间、桌面探出墙面），改成贴西墙、长边沿 z。
  // 做法是把这段建出来的桌子零件整体绕桌面中心转 -90°，再贴到 x=8.7；椅子单独留在桌前。
  // 2026-11-29：旋转后屏幕落点 x=8.68 比 wallZ(8.4) 内表面 8.48 还靠里 0.2m 的一部分被吃掉，
  // 实测屏幕背面嵌进墙 0.021m。旋转完把整组沿 +x 顶出来一点，让屏幕正面离开墙面。
  {
    const parts = [];
    const tmp = new THREE.Vector3();
    for (const child of [...p.children]) {
      if (!child.isMesh) continue;
      child.getWorldPosition(tmp);
      if (tmp.x > 8.2 && tmp.x < 9.46 && tmp.z > 2.55 && tmp.z < 3.65 && tmp.y < 1.45) parts.push(child);
    }
    if (parts.length) {
      const pivot = new THREE.Vector3(8.85, 0, 3.1);
      const g = new THREE.Group();
      g.position.set(8.68, 0, 3.1);
      p.add(g);
      for (const m of parts) {
        p.remove(m);
        m.position.sub(pivot);
        g.add(m);
      }
      g.rotation.y = -Math.PI / 2;
      // 2026-11-29：整组沿 +x 推出 0.06m（8.68 → 8.74），屏幕背面 8.459+0.06=8.519 > 内表面 8.48，不再嵌墙。
      // 2026-12-02（复核修复 G3）：独立复核实测桌面组最西点仍在 x=8.465，比 wallZ(8.4)
      // 内表面 8.48 还靠西 0.015m（桌面 1.2 长边沿 z，转 90° 后原宽度成了 x 方向厚度的一半量）。
      // 再东移 0.015 到 8.755。
      g.position.x += 0.080;
    }
  }
  // 台灯
  // 2026-12-02（用户指示重排书桌）：台灯原来落在世界 (8.62, 3.29)，正好顶在显示器左上角、
  // 底座与屏体互相插入。挪到桌面左后角 (8.62, 3.45)：离屏体（z 到 3.26）留 0.13，仍在桌面内。
  cyl(p, 0.06, 0.07, 0.02, M.dark, 8.62, 0.78, 3.45);
  cyl(p, 0.012, 0.014, 0.4, M.brass, 8.62, 0.98, 3.45);
  const shade4 = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.14, 18, 1, true), M.fabricCream);
  shade4.position.set(8.62, 1.16, 3.45);
  p.add(shade4);
  // 衣柜（南墙）：实木外框与内嵌门板，窄阴缝、长拉手。
  // 2026-12-02（captain 复核）：整组原中心 z=4.2、进深 0.36 → 背面 4.38，
  // 越她房间南墙 wallX(4.4) 室内侧内表面 4.32 达 0.06m（柜背嵌进 0.16 厚墙体）。
  // 整组沿 -z 平移 0.07（4.2→4.13、4.015→3.945、4.005→3.935、3.986→3.916、3.965→3.895），
  // 背面落到 4.31，离内表面 4.32 留 0.01；柜门与拉手全部同移，层间阴缝不变。
  furnitureSoftBox(p, 1.6, 2.15, 0.36, 0.02, M.oak, 12.15, 1.075, 4.13);
  box(p, 1.45, 0.09, 0.29, M.darkWood, 12.15, 0.05, 4.13);
  box(p, 1.50, 2.0, 0.01, M.darkWood, 12.15, 1.08, 3.945);
  for (let i = 0; i < 2; i++) {
    const x = 11.77 + i * 0.76;
    furnitureSoftBox(p, 0.735, 1.97, 0.025, 0.013, M.white, x, 1.08, 3.935);
    furnitureSoftBox(p, 0.64, 1.76, 0.009, 0.008, M.cream, x, 1.1, 3.916);
    box(p, 0.018, 0.34, 0.024, M.brass, 12.1 + i * 0.10, 1.1, 3.895);
  }
  box(p, 1.57, 0.025, 0.02, M.oakLight, 12.15, 2.13, 3.935);
  // 窗帘
  for (const z of [0.95, 3.05]) {
    const cur = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 2.2), new THREE.MeshStandardMaterial({ color: 0xa9b8c8, roughness: 0.98, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    cur.rotation.y = Math.PI / 2;
    cur.position.set(13.08, 1.5, z + (z < 2 ? 0.25 : -0.25));
    p.add(cur);
  }
  cyl(p, 0.018, 0.018, 2.4, M.brass, 13.08, 2.45, 2.0).rotation.x = Math.PI / 2;
  // 挂画、洞洞板
  const art = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.68), new THREE.MeshStandardMaterial({ map: artTexture(2), roughness: 0.8 }));
  art.rotation.y = Math.PI / 2;
  // 2026-11-29：卧室在 x>8.4 一侧，内表面 = 8.4+0.08 = 8.48，画贴 8.492、框中心 8.500。
  // 2026-11-30：画原在 8.492，落在画框（中心 8.5、厚 0.04 → 8.48~8.52）体内。
  // 框朝卧室的面是 8.52，画移到 8.524。
  art.position.set(8.524, 1.65, 1.1);
  p.add(art);
  box(p, 0.04, 0.74, 0.98, M.walnut, 8.5, 1.65, 1.1);
  // 记忆板（走廊/房间的旧留言）
  const mem = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.6), new THREE.MeshStandardMaterial({ map: textures.memory, roughness: 0.9 }));
  mem.rotation.y = Math.PI / 2;
  // 2026-11-29：同上，贴卧室侧内表面 8.492。
  mem.position.set(8.492, 1.45, 3.85);
  p.add(mem);
  world.memoryMesh = mem;

  addHotspot(world, 11.4, 1.32, 0.6, { title: '床', sub: '被子有点皱，鲸鱼玩偶在左边，床头放着半杯水', room: 'her_room', spot: 'bed', label: '床上' });
  addHotspot(world, 9.32, 3.1, 0.45, { title: '书桌', sub: '屏幕还亮着，杯子里剩半杯凉茶', room: 'her_room', spot: 'desk', label: '书桌前' });
  addHotspot(world, 12.1, 3.4, 0.4, { title: '衣柜', sub: '柜门没关严，露出一截蓝白的裙角', room: 'her_room', spot: 'wardrobe', label: '衣柜前' });
  addHotspot(world, 12.55, 2.75, 0.4, { title: '窗边', sub: '能看见海，窗台上有一小盆多肉', room: 'her_room', spot: 'window', label: '窗边' });
}

function buildBathroom(world, M) {
  const p = world.root;
  // 洗手台
  // 2026-12-02（几何修复）：整组从东墙挪到南墙（wallX(8.2, 10.8~13.2) 无洞口）。
  // 原来贴东墙、中心 z=6.5，柜体 z6.0~7.0 正落在卫生间门（wallX(5.6) 洞 x11.9~12.8）
  // 东半边的通行带上：门洞 0.90m 只剩 11.90~12.47 = 0.57m 净宽，开门就是一堵台面。
  // 东墙又被磨砂窗（z6.2~7.2 / sill1.5 / head2.2）占掉，镜子夹在门与窗之间只剩
  // z≤6.17 一条缝，镜子只能偏到 5.92、离开盆心 0.58m。南墙两端是空的：
  // 淋浴玻璃在 x≤12.01，卫生间东段 x12.01~13.12 有 1.11m 实墙可用。
  // 新位置：柜体 0.95(x) × 0.55(z) 中心 (12.60, 7.845)，台面 1.00 × 0.60 中心 z 7.82，
  // 后背贴南墙内表面 8.12，西边离淋浴玻璃 0.09；门洞 11.9~12.8 前 1.9m 全空。
  box(p, 0.95, 0.82, 0.55, M.cream, 12.6, 0.41, 7.845);
  box(p, 1.0, 0.05, 0.6, M.stone, 12.6, 0.86, 7.82);
  box(p, 0.55, 0.08, 0.48, M.ceramic, 12.6, 0.92, 7.83);
  box(p, 0.42, 0.02, 0.4, M.steel, 12.6, 0.96, 7.82);
  cyl(p, 0.018, 0.02, 0.24, M.brass, 12.6, 1.06, 8.03);
  const spout2 = cyl(p, 0.015, 0.015, 0.2, M.brass, 12.6, 1.16, 7.93);
  spout2.rotation.x = Math.PI / 2;
  box(p, 0.91, 0.65, 0.016, M.darkWood, 12.6, 0.43, 7.552);
  for (const y of [0.27, 0.585]) {
    rbox(p, 0.88, 0.295, 0.025, 0.009, M.oakLight, 12.6, y, 7.54);
    box(p, 0.23, 0.016, 0.035, M.brass, 12.6, y + 0.09, 7.518);
  }
  // 镜子
  // 2026-12-02（几何修复）：跟洗手台一起挪到南墙，正对盆心 12.60，不再挤在东墙门与窗之间。
  // 框厚 0.04 中心 z=8.10（8.08~8.12，贴墙内表面），镜面在框朝室内的一面 8.078、朝 -z。
  box(p, 0.50, 0.9, 0.04, M.brass, 12.6, 1.55, 8.1);
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.82), M.mirror);
  mirror.rotation.y = Math.PI;
  mirror.position.set(12.6, 1.55, 8.078);
  p.add(mirror);
  // 马桶（西侧）
  // 2026-12-02（用户指示「马桶的建模不贴合现实生活」）：原版是「一个扁球 + 一个圆环 + 一块
  // 贴在西墙上的薄板当水箱」，没有底座、没有盖、水箱薄得像片纸，俯视像金属碗扣在方块上。
  // 重建为：落地基座（收腰）→ 盆体（椭圆截面）→ 座圈 → 闭合盖 → 靠墙水箱（带盖与冲水按钮）
  // → 水箱与盆体的连接颈。西墙内表面 x=10.88，水箱背面贴 x=10.90。
  const base = cyl(p, 0.135, 0.175, 0.26, M.ceramic, 11.36, 0.13, 6.15);   // 落地基座
  base.scale.z = 1.15;
  const bodyBowl = cyl(p, 0.215, 0.150, 0.22, M.ceramic, 11.38, 0.31, 6.15); // 盆体
  bodyBowl.scale.z = 1.18;
  furnitureSoftBox(p, 0.26, 0.11, 0.30, 0.05, M.ceramic, 11.12, 0.36, 6.15);   // 连接颈（圆角）
  // 2026-12-02（二次）：原来水箱是纯直方块 + 平顶盖，特写里像一块灰色水泥块。
  // 改成带圆角的陶瓷体、收窄到 0.18 宽、顶盖略外挑，接近真实挂墙水箱。
  furnitureSoftBox(p, 0.18, 0.36, 0.44, 0.055, M.ceramic, 11.03, 0.60, 6.15);  // 水箱（圆角陶瓷）
  furnitureSoftBox(p, 0.21, 0.045, 0.47, 0.02, M.ceramic, 11.01, 0.803, 6.15); // 水箱盖（外挑）
  furnitureSoftBox(p, 0.03, 0.075, 0.34, 0.012, M.ceramic, 10.955, 0.845, 6.15); // 盖前缘小立边
  cyl(p, 0.028, 0.028, 0.012, M.steel, 11.00, 0.828, 6.15);                // 冲水按钮
  const seat = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.030, 10, 26), M.ceramic);
  seat.rotation.x = -Math.PI / 2;
  seat.position.set(11.40, 0.418, 6.15);
  seat.scale.y = 1.14;
  p.add(seat);
  const lid = cyl(p, 0.196, 0.196, 0.022, M.ceramic, 11.40, 0.440, 6.15);   // 闭合盖
  lid.scale.z = 1.14;
  // 淋浴
  box(p, 0.02, 2.1, 0.95, M.glass, 12.0, 1.05, 7.6);
  box(p, 0.95, 2.1, 0.02, M.glass, 11.5, 1.05, 7.13);
  // 2026-12-02（复核修复 G5）：立柱高 2.15、中心 y=1.07 时下沿 -0.005，入地 5mm。
  // 抬到 1.0775 让下沿落在 y=0.005。
  box(p, 0.04, 2.15, 0.04, M.steel, 12.0, 1.0775, 7.13);
  box(p, 0.04, 2.15, 0.04, M.steel, 12.0, 1.0775, 8.1);
  cyl(p, 0.02, 0.025, 0.5, M.steel, 11.05, 1.9, 7.6);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 20), M.steel);
  head.position.set(11.35, 2.1, 7.6);
  head.rotation.z = 0.15;
  p.add(head);
  box(p, 0.9, 0.03, 0.85, M.stoneDark, 11.5, 0.015, 7.6);
  // 毛巾
  for (const z of [5.95, 6.35]) {
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.55, 0.3), M.linenBlue);
    // 2026-12-02（复核修复 G2）：毛巾中心原 x=10.88 恰好等于 wallZ(10.8) 家政间侧内表面，
    // 板厚 0.03 所以有一半（0.015m）插进墙里。东移到 10.90，整块落在室内。
    towel.position.set(10.90, 1.3, z);
    p.add(towel);
    box(p, 0.02, 0.02, 0.36, M.steel, 10.9, 1.6, z);
  }
  // 浴室垫、小植物
  const bathmat = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), new THREE.MeshStandardMaterial({ color: 0xc8d2d0, roughness: 1 }));
  bathmat.rotation.x = -Math.PI / 2;
  // 2026-12-02：垫子移到新洗手台前。
  bathmat.position.set(12.6, 0.015, 7.3);
  p.add(bathmat);
  // 2026-12-02（几何修复）：原 (13.0, 7.0) scale0.55，叶尖 AABB x12.69~13.32，
  // 越过东墙内表面 13.12 达 0.12m，整丛嵌在 wallZ(13.2) 墙里；且压在洗手台
  // （z5.975~7.025）柜体上。挪到洗手台与淋浴玻璃之间的东南空地 (12.55, 7.65)：
  // 2026-12-02（二次）：洗手台后来整组挪到南墙 (12.6, 7.845)，上面这个位置的花盆
  // （12.44~12.66 x 7.54~7.76）会顶进新柜体里。改放到淋浴与东墙之间的东北角：
  // 二次修正：上一条落到 (12.75, 6.20)，正堵在卫生间门（洞 x11.9~12.8 / z5.6）
  // 进门 0.35m 的通行带上。再南移到东北角 (12.78, 6.95)：叶尖 12.47~13.09 x 6.64~7.26，
  // 离门洞 0.55m 以上、离东墙内表面 13.12 留 0.03、离淋浴玻璃（到 12.02）与
  // 洗手台（z7.40 起）都不碰；高 0.87 低于东磨砂窗台 1.50，不挡窗。
  plant(world, 12.78, 6.95, 0.55);

  // 2026-12-02：洗手台随柜体挪到南墙，热区跟进。
  addHotspot(world, 12.6, 7.45, 0.45, { title: '洗手台', sub: '镜子上有一点水汽，牙杯里插着两支牙刷', room: 'bathroom', spot: 'sink', label: '洗手台前' });
  addHotspot(world, 11.9, 6.2, 0.38, { title: '马桶', sub: '旁边放着手机，看来刚才在这里坐了一会儿', room: 'bathroom', spot: 'toilet', label: '马桶边' });
  addHotspot(world, 11.5, 7.1, 0.4, { title: '淋浴', sub: '喷头还挂着水珠，地漏上有一小撮头发', room: 'bathroom', spot: 'shower', label: '淋浴间' });
}

function buildCorridor(world, M) {
  const p = world.root;
  // 长条地毯
  const runner = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.72), new THREE.MeshStandardMaterial({ color: 0x7d8ea0, roughness: 1 }));
  runner.rotation.x = -Math.PI / 2;
  runner.position.set(10.6, 0.014, 5.0);
  p.add(runner);
  // 画廊墙
  const arts = [1, 3, 0, 2];
  for (let i = 0; i < 4; i++) {
    // 2026-12-02（用户指示「四幅挂画改到这面墙的居中位置」）：这面墙（z=4.4）的可用段
    // 是门洞右界 9.60 到东端内表面 13.12，中心 = 11.36。四幅画外框总宽 4*0.64 + 3*0.08 = 2.80，
    // 起点 = 11.36 - 2.80/2 + 0.32 = 10.28（首框 9.96~10.60，末框 12.44~13.08），两端各留 0.36。
    // 原来从 9.95 起、中心 11.03，整体偏西 0.33。
    const x = 10.28 + i * 0.72;
    const art = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.42), new THREE.MeshStandardMaterial({ map: artTexture(arts[i]), roughness: 0.8 }));
    // 2026-11-30：原来画贴在 z=4.485，正好是画框（box 厚 0.03、中心 4.5 → 4.485~4.515）
    // 朝墙的那一面；且 rotation.y=PI 让画面法线朝 -z 对着墙。结果四幅画全被框挡成四块木板。
    // 画框朝走廊（z 增大方向）的面是 4.515，画挪到 4.517 并转正朝 +z。
    art.position.set(x, 1.55, 4.517);
    art.rotation.y = 0;
    p.add(art);
    box(p, 0.64, 0.5, 0.03, M.walnut, x, 1.55, 4.5);
    // 小射灯
    const spot = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), M.bulb);
    spot.position.set(x, 1.9, 4.62);
    p.add(spot);
  }
  // 边柜 + 花瓶
  // 2026-11-30：原来边柜在 x12.15 / z5.48，实测 AABB x11.70~12.60、z5.38~5.58——
  // ① 正压在卫生间门洞（wallX(5.6) 的 x11.9~12.8）下半部 0.70m，开门会撞柜；
  // ② z 到 5.58 已越进 wallX(5.6) 墙体内表面 5.52 有 0.06。
  // 沿走廊西移挂到 z=5.6 那面墙的 10.8~11.9 段上：x 11.2、z 5.42（柜背 5.52 正好贴墙内表面），
  // 让开门洞 11.9~12.8 并留出 0.25m 通行余量。
  rbox(p, 0.9, 0.5, 0.2, 0.02, M.oak, 11.25, 0.25, 5.42);
  cyl(p, 0.07, 0.09, 0.24, M.ceramic, 11.25, 0.62, 5.42);
  for (let i = 0; i < 5; i++) {
    const twig = cyl(p, 0.006, 0.008, 0.36, M.darkWood, 11.25 + (i - 2) * 0.02, 0.88, 5.42);
    twig.rotation.z = (i - 2) * 0.12;
  }
  // 壁灯
  for (const x of [9.9, 11.8]) {
    box(p, 0.16, 0.05, 0.08, M.brass, x, 2.05, 4.55);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), M.bulbWarm);
    bulb.position.set(x, 1.99, 4.58);
    p.add(bulb);
    world.lampMaterials.push(bulb.material);
  }
  addHotspot(world, 9.8, 4.68, 0.5, { title: '画廊墙', sub: '四幅画，最右边那幅是蓝鲸，画框有点歪', room: 'corridor', spot: 'gallery', label: '画廊墙前' });
}

function buildLaundry(world, M) {
  const p = world.root;
  // 洗衣机
  // 2026-12-02（用户指示）：原版是「一个纯白方块 + 贴在左侧面的一片门环」，门只占正面下半 0.29 高度、
  // 控制面板是贴在侧面的黑条，俯视看就是一块白砖。重建为滚筒机：内缩踢脚 + 机身 + 顶台面
  // + 正面控制面板（旋钮/显示屏/程序条）+ 正圆舱门（外圈橡胶环 + 玻璃 + 把手）。
  // 注意机器正面朝 -x（走廊/家政间开门方向），机身 x 10.1~10.7、z 5.85~6.45。
  box(p, 0.54, 0.06, 0.54, M.dark, 10.4, 0.03, 6.15);            // 踢脚（内缩）
  box(p, 0.6, 0.80, 0.6, M.white, 10.4, 0.46, 6.15);             // 机身
  box(p, 0.62, 0.03, 0.62, M.steel, 10.4, 0.875, 6.15);          // 顶台面
  box(p, 0.02, 0.19, 0.56, M.dark, 10.09, 0.755, 6.15);          // 正面控制面板底板
  const dial = cyl(p, 0.035, 0.035, 0.022, M.steel, 10.076, 0.755, 5.97);   // 程序旋钮
  dial.rotation.z = Math.PI / 2;
  box(p, 0.012, 0.055, 0.13, M.dark, 10.075, 0.755, 6.22);       // 显示屏
  box(p, 0.008, 0.012, 0.13, M.bulb, 10.072, 0.735, 6.22);       // 屏幕亮条
  const doorRing = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.042, 10, 28), M.steel);
  doorRing.rotation.y = Math.PI / 2;
  doorRing.position.set(10.088, 0.395, 6.15);                    // 舱门外圈
  p.add(doorRing);
  // 2026-12-02（二次）：只放一片透明玻璃时渲染出来是「黑洞」——后面没有内筒，看得见的是空腔。
  // 补上真正的滚筒：深色内筒底 + 亮钢内圈 + 玻璃，三层由深到浅。
  const drumBack = new THREE.Mesh(new THREE.CircleGeometry(0.165, 26),
    new THREE.MeshStandardMaterial({ color: 0x2c3238, roughness: 0.55, metalness: 0.6 }));
  drumBack.rotation.y = -Math.PI / 2;
  drumBack.position.set(10.055, 0.395, 6.15);
  p.add(drumBack);
  const drumRing = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.016, 8, 26), M.steel);
  drumRing.rotation.y = Math.PI / 2;
  drumRing.position.set(10.062, 0.395, 6.15);
  p.add(drumRing);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.178, 28), M.glass);
  glass.rotation.y = -Math.PI / 2;
  glass.position.set(10.074, 0.395, 6.15);                       // 舱门玻璃
  p.add(glass);
  box(p, 0.035, 0.05, 0.09, M.steel, 10.07, 0.395, 6.37);        // 门把手
  box(p, 0.02, 0.012, 0.30, M.white, 10.089, 0.50, 6.15);        // 舱门上沿装饰条
  // 2026-12-02（用户指示）：「蓝红绿的那个圆柱是在悬空的」—— 三瓶洗衣液原在 x≈9.35 / y=0.86，
  // 那个位置没有任何支撑面（洗衣机在 x10.4），确实是悬空的。改到机顶台面（顶面 y=0.89）上，
  // 三瓶并排 z 间距 0.13，避开门把手与旋钮的竖直投影。
  for (let i = 0; i < 3; i++) {
    const bx = 10.34 + i * 0.06;
    cyl(p, 0.045, 0.05, 0.20, [M.blue, M.terracotta, M.teal][i], bx, 0.995, 6.15 + (i - 1) * 0.13);
    cyl(p, 0.018, 0.018, 0.03, M.dark, bx, 1.11, 6.15 + (i - 1) * 0.13);   // 瓶盖
  }
  // 晾衣架
  const rack = new THREE.Group();
  // 2026-11-29：原来 8.85，挂杆与最左衣物伸到 x=8.375/8.39，穿进 wallZ(8.4) 内表面 8.48。
  // 右移到 8.97，挂杆 8.495~9.445、衣物 8.50~8.72，全部落在家政间内。
  // 2026-11-30：原来中心 8.97、挂杆长 0.95（8.495~9.445），杆和衣服正压住家政间小窗
  // （wallX(7.6) 墙洞 x9.2~10.0、sill 1.05 / head 2.2）的 x9.2~9.445、y1.05~1.51 一块。
  // 杆缩到 0.72，中心左移到 8.76：挂杆 8.40~9.12 全部落在窗洞左边界 9.2 之外，背靠 wallZ(8.4) 内表面 8.48。
  // 2026-12-02（captain 复核）：原 (8.76, 7.05)，实测 AABB x8.395 z7.28~7.545，
  // 西越 wallZ(8.4) 内表面 8.48 达 0.085m、南越 wallX(7.6) 内表面 7.52 达 0.030m。
  // 东南移 (8.92, 7.00)：挂杆 x8.56~9.28、z6.75~7.25，离两面内表面均留 >0.07。
  rack.position.set(8.92, 0, 7.00);
  p.add(rack);
  box(rack, 0.72, 0.02, 0.02, M.steel, 0, 1.5, 0);
  box(rack, 0.72, 0.02, 0.02, M.steel, 0, 1.1, 0);
  for (const dx of [-0.345, 0.345]) {
    box(rack, 0.02, 1.5, 0.02, M.steel, dx, 0.75, 0);
    box(rack, 0.02, 0.02, 0.5, M.steel, dx, 1.5, 0.25);
  }
  for (let i = 0; i < 4; i++) {
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.35), new THREE.MeshStandardMaterial({ color: [0x8fa3b8, 0xe1d6c4, 0x6f89a5, 0xc99a62][i], roughness: 0.98, side: THREE.DoubleSide }));
    // 2026-11-30：衣物原来按 0.22 步距从 -0.35 排到 0.31，杆缩短后要同步收进 8.40~9.12。
    cloth.position.set(-0.255 + i * 0.17, 1.28, 0.03);
    rack.add(cloth);
  }
  // 家政间小窗
  addHotspot(world, 9.7, 6.5, 0.55, { title: '洗衣机', sub: '还有二十多分钟才洗完，滚筒里转着几件蓝白色的衣服', room: 'laundry', spot: 'washer', label: '洗衣机前' });
}

function buildBalcony(world, M) {
  const p = world.root;
  // 玻璃栏板
  const railGlass = M.glass;
  for (let x = 0.1; x < 8.1; x += 1.0) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 1.0), railGlass);
    g.position.set(x + 0.49, 0.55, 8.96);
    p.add(g);
    box(p, 0.035, 1.0, 0.035, M.steel, x, 0.55, 8.96);
  }
  box(p, 8.1, 0.05, 0.05, M.steel, 4.05, 1.06, 8.96);
  // 2026-11-12：侧面栏板原来两片 0.98 宽、中心 8.14/8.84，第二片伸到 z=9.33，
  // 越过阳台尽头（z=9.0）戳进墙里。改成两片 0.64 宽、中心 7.95/8.63，正好铺满 7.63~8.95。
  // 2026-11-29：原来 7.95 的这片刻度铺到 z=7.63，撞进 wallX(7.6,7.8,8.2) 墙垛（7.52~7.68）0.05m。
  // 改成从 7.68 起铺到 8.96，两片中心 8.00 / 8.64。
  for (const zc of [8.0, 8.64]) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 1.0), railGlass);
    g.rotation.y = Math.PI / 2;
    g.position.set(8.16, 0.55, zc);
    p.add(g);
  }
  // 2026-11-29：跟上面栏板一起让出墙垛，z 从 7.70 到 8.96。
  box(p, 0.05, 0.05, 1.26, M.steel, 8.16, 1.06, 8.33);
  // 躺椅
  const lounge = new THREE.Group();
  // 2026-12-02：原 (7.45, 8.35) 旋转 -0.3 后 AABB x6.73~8.17 / z7.90~8.98，
  // 后沿越南栏板 8.96、东沿越侧栏板 8.16。实测收到 (7.40, 8.25)：x6.68~8.12 / z7.80~8.93。
  lounge.position.set(7.40, 0, 8.25);
  lounge.rotation.y = -0.3;
  p.add(lounge);
  // Slatted timber chaise, raised backrest and fitted outdoor cushion.
  for (const z of [-0.235, 0.235]) rbox(lounge, 1.35, 0.09, 0.055, 0.018, M.oak, 0, 0.3, z);
  for (let i = 0; i < 9; i++) rbox(lounge, 0.13, 0.035, 0.48, 0.012, M.oakLight, -0.6 + i * 0.15, 0.35, 0);
  for (const [dx, dz] of [[-0.55, -0.2], [0.55, -0.2], [-0.55, 0.2], [0.55, 0.2]]) {
    cyl(lounge, 0.033, 0.022, 0.29, M.oak, dx, 0.16, dz, 10);
    cyl(lounge, 0.024, 0.024, 0.026, M.brass, dx, 0.025, dz, 10);
  }
  rbox(lounge, 0.9, 0.075, 0.46, 0.03, M.fabricCream, 0.16, 0.4, 0);
  const back = new THREE.Group(); back.position.set(-0.28, 0.38, 0); back.rotation.z = -0.48; lounge.add(back);
  rbox(back, 0.43, 0.045, 0.48, 0.018, M.oak, -0.215, 0, 0);
  rbox(back, 0.42, 0.08, 0.45, 0.035, M.fabricCream, -0.215, 0.055, 0);
  rbox(back, 0.15, 0.075, 0.36, 0.035, M.fabricBlue, -0.32, 0.125, 0);
  rbox(lounge, 0.28, 0.018, 0.48, 0.008, M.fabricBlue, 0.37, 0.447, 0);
  for (const z of [-0.252, 0.252]) rbox(lounge, 0.6, 0.035, 0.035, 0.012, M.oak, 0.05, 0.52, z);
  // 小边桌
  // 2026-12-02：植物 B 移到 x1.85 后，边桌原 (2.4, 8.45) 与它 x 上叠 0.16m。
  // 东移 0.45 到 2.85，桌沿 2.63~3.07，与植物 B（到 2.34）留 0.29m。
  cyl(p, 0.22, 0.22, 0.035, M.oak, 2.85, 0.55, 8.45);
  cyl(p, 0.03, 0.05, 0.55, M.steel, 2.85, 0.28, 8.45);
  cyl(p, 0.045, 0.04, 0.09, M.ceramic, 2.85, 0.62, 8.45);
  // 植物
  // 2026-11-30：原来 (0.75, 8.25, 1.3) 的叶尖 AABB 伸到 z7.422，穿进厨房阳台窗
  // （wallX(7.6) 洞 x1.0~2.7）玻璃 0.18m，并压住窗洞 x1.0~1.446 一段。
  // 略缩到 0.95 并南移到 (0.80, 8.35)：叶尖 7.78~8.92，全在窗内侧（墙内表面 7.68）之内。
  // 2026-12-02（几何修复）：原 (0.80, 8.35) 叶尖 x0.33~1.31，右段压在南窗
  // （wallX(7.6) 洞 x1.0~2.7 / sill0.85）前，1.05 高的枝叶把窗左下角 0.31m 遮住。
  // 西移到 0.50：叶尖 0.03~0.97，全落在窗洞左界之前；阳台西端 x=0 无墙无栏，不挡路。
  // 2026-12-02（captain 复核）：原 0.50，叶尖 AABB x0.032，越 wallZ(0) 阳台侧内表面 0.08 达 0.049m。
  // 东移 0.06 到 0.56：叶尖 0.092~1.03，离内表面留 0.012。
  plant(world, 0.56, 8.35, 0.95);
  // 2026-12-02（几何修复）：原 (1.45, 8.8)，叶尖 AABB x0.95~1.94 / z8.30~9.28——
  // ① z1 越过阳台南界 9.0 达 0.28m，穿过栏板玻璃（z8.96）戳到楼板外；
  // ② 与植物 A（0.80, 8.35，x0.33~1.31）在 x 上重叠 0.36、z 上重叠 0.58，两丛叶球互穿。
  // 移到 (1.85, 8.35)：叶尖 1.35~2.34 x 7.85~8.83，全在栏板内，与 A 留 0.04 缝。
  plant(world, 1.85, 8.35, 0.95);
  // 2026-11-30：原来 (5.6, 7.95) 的叶尖 AABB z 到 7.512，蹭在阳台推拉门洞（z=7.6）面上。
  // 南移 0.2m 到 8.15：叶尖 7.71~8.51，完全落在门洞内侧。
  // 2026-12-02（几何修复）：原 (5.6, 8.15)，与植物 D（6.0, 8.45）在 x 叠 0.57、z 叠 0.51，
  // 两丛叶球互穿。C 西移 0.75 到 (4.85, 8.15)：叶尖 4.41~5.19 x 7.71~8.51，与 D 留 0.18m。
  plant(world, 4.85, 8.15, 0.8);
  // 2026-11-30：原来在 (7.9, 7.85)，实测 AABB x7.27~8.48 / z7.40~8.39 —— 一边压住
  // 阳台推拉门右端，一边穿进 wallX(7.6, 7.8~8.2) 墙垛和 wallZ(8.4) 内表面。
  // 挪到阳台西段 (6.0, 8.45)：枝叶 5.37~6.63 x 7.95~8.95，四面都在阳台里，也不碰躺椅（6.73 起）。
  // 2026-12-02：叶尖原到 z8.99，越过栏板玻璃（z8.96）0.03m。北移到 8.33：
  // 实测叶尖 7.88~8.93，收在栏板内侧。
  plant(world, 6.0, 8.33, 1.0);
  // 串灯
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffdca8 });
  for (let i = 0; i < 20; i++) {
    const x = 0.35 + i * 0.39;
    const y = 2.2 - Math.sin((i / 19) * Math.PI) * 0.18 - 0.12;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 5), bulbMat);
    b.position.set(x, y, 8.93);
    p.add(b);
  }
  // 晒衣绳
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 4.0, 4), M.steel);
  line.rotation.z = Math.PI / 2;
  line.position.set(4.2, 2.0, 8.85);
  p.add(line);
  addHotspot(world, 3.0, 8.45, 0.5, { title: '阳台栏杆', sub: '风从海那边过来，栏杆上有一点盐霜', room: 'balcony', spot: 'rail', label: '栏杆边' });
  addHotspot(world, 7.6, 8.4, 0.45, { title: '躺椅', sub: '搭着一条蓝毯子，扶手上放着半杯柠檬水', room: 'balcony', spot: 'chair', label: '躺椅上' });
  addHotspot(world, 1.2, 8.2, 0.45, { title: '花盆', sub: '薄荷长得有点疯，叶子上还挂着水', room: 'balcony', spot: 'plant', label: '花盆边' });
}

function buildFoyer(world, M) {
  const p = world.root;
  // 鞋柜
  box(p, 0.3, 0.9, 0.8, M.cream, 0.25, 0.45, 5.3);
  box(p, 0.32, 0.04, 0.82, M.oak, 0.25, 0.92, 5.3);
  // Inset fronts and shadow reveals on the entry shoe cabinet.
  box(p, 0.014, 0.76, 0.74, M.darkWood, 0.405, 0.46, 5.3);
  for (const z of [5.115, 5.485]) {
    rbox(p, 0.025, 0.716, 0.35, 0.008, M.cream, 0.42, 0.46, z);
    box(p, 0.035, 0.015, 0.13, M.brass, 0.448, 0.67, z);
  }
  box(p, 0.25, 0.07, 0.73, M.darkWood, 0.25, 0.045, 5.3);
  // 镜子
  // 2026-11-30：原来整组镜子在 z=6.2，而入户门洞就在 wallZ(0) 的 z5.8~6.7 ——
  // 镜子（宽 0.55）+ 木框（宽 0.61）正好悬在门洞里，背后没有墙；从门外能直接看到镜框背板
  // 挂在门中间（实测框 z5.895~6.505、门洞 5.8~6.7 完全重合）。
  // 移到鞋柜正上方 z=5.3（框 4.995~5.605），这一段 x=0 墙是实心（门洞从 5.8 起，
  // 西窗到 3.65 止），既贴得住墙也符合「鞋柜上挂穿衣镜」的用法。
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.9), M.mirror);
  mirror.rotation.y = Math.PI / 2;
  // 镜面原在 0.42，落在镜框（中心 0.43、厚 0.03 → 0.415~0.445）体内。
  // 框朝玄关（x 增大方向）的面是 0.445，镜面移到 0.448。
  mirror.position.set(0.448, 1.6, 5.3);
  p.add(mirror);
  box(p, 0.03, 0.96, 0.61, M.walnut, 0.43, 1.6, 5.3);
  // 地垫
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.55), new THREE.MeshStandardMaterial({ color: 0x6b6f6a, roughness: 1 }));
  mat.rotation.x = -Math.PI / 2;
  mat.position.set(0.8, 0.016, 6.25);
  p.add(mat);
  // 钥匙碗
  cyl(p, 0.07, 0.06, 0.035, M.ceramic, 0.25, 0.94, 5.1);
  // 挂钩
  // 2026-11-30：原来横杆在 (1.2, 1.7, 7.5)、外套在 (1.05, 1.35, 7.46)——
  // 那面是 wallX(7.6) 的厨房阳台窗（洞 x1.0~2.7、sill0.85/head2.35），
  // 等于把挂钩和外套挂在窗玻璃上，而且 z7.5 已出玄关（z≤7.2）0.3m。
  // 改挂到入户门内侧的西墙（wallZ(0)、门洞 5.8~6.7 之外）的实心段：
  // 横杆沿 z 走 6.70~7.20，正好夹在入户门边（门洞到 6.7）与玄关南界 7.2 之间，贴墙内表面 x=0.08。
  box(p, 0.03, 0.03, 0.5, M.brass, 0.115, 1.7, 6.95);
  for (let i = 0; i < 3; i++) {
    cyl(p, 0.008, 0.008, 0.12, M.brass, 0.14, 1.65, 6.75 + i * 0.15);
  }
  const coat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.3), M.fabricBlue);
  coat.position.set(0.17, 1.35, 6.95);
  p.add(coat);
  addHotspot(world, 0.95, 6.25, 0.5, { title: '门口', sub: '门垫上有一点点沙，钥匙挂在旁边的钩子上', room: 'foyer', spot: 'door', label: '门口' });
  addHotspot(world, 0.85, 5.4, 0.4, { title: '鞋柜', sub: '最上层放着一双白色小皮鞋，鞋尖朝外', room: 'foyer', spot: 'shoe', label: '鞋柜旁' });
}

// ── 植物 ──────────────────────────────────────────────────────────────────
function plant(world, x, z, scale = 1) {
  const p = world.root;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);
  p.add(g);
  const potH = 0.3;
  cyl(g, 0.16, 0.2, potH, M_forPot(world), 0, potH / 2, 0);
  cyl(g, 0.165, 0.165, 0.02, M_soil(world), 0, potH + 0.005, 0);
  const n = 7 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd() * 0.5;
    const len = 0.3 + rnd() * 0.35;
    const stem = cyl(g, 0.006, 0.009, len, M_stem(world), Math.cos(a) * 0.04, potH + len / 2, Math.sin(a) * 0.04);
    stem.rotation.z = Math.cos(a) * 0.35;
    stem.rotation.x = Math.sin(a) * 0.35;
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.1 + rnd() * 0.07, 10, 7), i % 3 ? M_leaf(world) : M_leafLight(world));
    leaf.scale.set(1.25, 0.22, 0.7);
    leaf.position.set(Math.cos(a) * (0.12 + len * 0.5), potH + len * 0.9, Math.sin(a) * (0.12 + len * 0.5));
    leaf.rotation.y = -a;
    leaf.rotation.z = 0.25 * (rnd() - 0.5);
    leaf.castShadow = true;
    g.add(leaf);
  }
}
function M_forPot(world) { return world.mats.terracotta; }
function M_soil(world) { return world.mats.soil; }
function M_stem(world) { return world.mats.plant; }
function M_leaf(world) { return world.mats.plant; }
function M_leafLight(world) { return world.mats.plantLight; }

// ── 天空、灯光、标签 ──────────────────────────────────────────────────────
function buildSky(world, M, renderer) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(46, 32, 20),
    new THREE.MeshBasicMaterial({ color: skySolidHex(14), side: THREE.BackSide, depthWrite: false, fog: false })
  );
  sky.rotation.y = Math.PI * 0.6;
  sky.renderOrder = -100;
  world.scene.add(sky);
  world.sky = sky;

  // 2026-11-12：环境贴图（PMREM）生成要几百毫秒，放在首帧之后做，
  // 先让屋子画出来，再补反射——不然一进页面会僵一下。
  setTimeout(() => {
    // 用天空做一个便宜的 PMREM 环境贴图：金属/玻璃有东西可反射。
    // 2026-12-02（风格移植）：环境贴图从「纯色球 + 一块暖色平面」换成 house 的四段渐变
    // （STYLE-SPEC §3 / three-app.js:51-75）。关键点：45%–55% 之间那段更亮的 #101a26 是
    // 地平线亮带 —— 金属件上那条水平反光就来自它，缺了这段金属会退化成纯色块。
    // 青色径向光晕 rgba(120,220,255,.16) 极淡，只在法线朝上的面留一点冷调。
    if (world.quality !== 'low') try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const envTex = envGradientTexture();
      envTex.mapping = THREE.EquirectangularReflectionMapping;
      const envSky = new THREE.Mesh(
        new THREE.SphereGeometry(30, 24, 16),
        new THREE.MeshBasicMaterial({ map: envTex, side: THREE.BackSide })
      );
      envScene.add(envSky);
      const rt = pmrem.fromScene(envScene, 0.06);
      world.scene.environment = rt.texture;
      world.envTexture = rt.texture;
      pmrem.dispose();
    } catch { /* 没有环境贴图也能看 */ }
  }, 900);

}

function buildLights(world, M) {
  const scene = world.scene;

  // 2026-12-02（风格移植）：灯光组按 STYLE-SPEC §4 重排成 house 的「低主光 + 暖聚光 + 冷补光」。
  // 旧版是单一 2.0 主光 + 一盏偏冷 hemi → 画面匀、平、浅。house 的做法是：
  //   · 环境暖（hemi 0xffd8b0 + amb 0x3a3028），冷只从 moonFill / 窗光进来 → 冷暖对冲；
  //   · 主光降到 0.9，亮度预算挪给 keySpot(1.4) 与 roomSpot(1.1) 两个暖聚光。
  const hemi = new THREE.HemisphereLight(0xffd8b0, 0x1a1410, 0.5);
  scene.add(hemi);
  world.hemi = hemi;

  // house 有 Ambient 打底（three-app.js:268），room 完全没有 —— 这是暗部死黑的主因。
  // 强度不在这里定死，交给 updateEnvironment 按昼夜算（§4.2 的 ambI * 0.32）。
  const amb = new THREE.AmbientLight(0x3a3028, 0.28);
  scene.add(amb);
  world.amb = amb;

  const sun = new THREE.DirectionalLight(0xdfefff, 0.9);
  sun.position.set(10, 16, 12);
  sun.target.position.set(6.4, 0, 4.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(world.quality === 'low' ? 1024 : 2048, world.quality === 'low' ? 1024 : 2048);
  // 2026-11-12：原来 ±14/15 盖不住屋后菜园和地台边缘，范围外会整片发黑
  sun.shadow.camera.left = -18;
  sun.shadow.camera.right = 18;
  sun.shadow.camera.top = 18;
  sun.shadow.camera.bottom = -18;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 45;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);
  world.sun = sun;

  // 主暖聚光（house three-app.js:282 keySpot）：客厅/餐厅上方，decay 1.2 偏低 → 光池铺得开。
  const keySpot = new THREE.SpotLight(0xffc890, 1.4, 18, 0.62, 0.55, 1.2);
  keySpot.position.set(6.0, 2.62, 3.2);
  keySpot.target.position.set(6.3, 0, 4.6);
  keySpot.castShadow = false;   // 已有 sun 一套阴影，再加一套面板里会明显掉帧
  scene.add(keySpot);
  scene.add(keySpot.target);
  world.keySpot = keySpot;

  // 冷补光（house :294 moonFill）：只从西北低角度进来，和暖光对冲出体积感。
  const moonFill = new THREE.DirectionalLight(0x8fb0d0, 0.28);
  moonFill.position.set(-8, 12, -8);
  scene.add(moonFill);
  world.moonFill = moonFill;

  // 第二盏暖聚光（house :298 roomSpot）：打在她的房间与走廊之间。
  const roomSpot = new THREE.SpotLight(0xffd7a8, 1.1, 11, 0.85, 0.6, 1.2);
  roomSpot.position.set(10.4, 2.62, 4.4);
  roomSpot.target.position.set(10.9, 0, 2.6);
  roomSpot.castShadow = false;
  scene.add(roomSpot);
  scene.add(roomSpot.target);
  world.roomSpot = roomSpot;

  // 室内灯：只开一组，全部由「灯开着/关着」控制。
  const specs = [
    ['living', 6.3, 2.46, 2.6, 14],
    ['living2', 6.3, 2.46, 5.2, 8],
    ['kitchen', 2.1, 2.5, 1.4, 12],
    ['dining', 2.1, 2.05, 3.35, 7],
    ['bedroom', 10.9, 2.5, 2.0, 11],
    ['corridor', 10.2, 2.5, 5.0, 6],
    ['bathroom', 12.0, 2.5, 6.9, 7],
    ['laundry', 9.6, 2.5, 6.5, 5],
    ['balcony', 4.2, 2.45, 8.3, 5]
  ];
  for (const [name, x, y, z, intensity] of specs) {
    const light = new THREE.PointLight(0xffd6a6, 0, 7.5, 2);
    light.position.set(x, y, z);
    light.userData.baseIntensity = intensity;
    scene.add(light);
    world.lamps.push(light);
  }
  // 落地灯/床头灯/台灯/吊灯的点光
  for (const [name, x, y, z, intensity] of [
    ['floor', 7.82, 1.56, 4.7, 6],
    ['bedside', 10.1, 0.8, 0.55, 3.2],
    ['desk', 8.62, 1.15, 3.48, 3],
    ['pendant', 2.1, 1.9, 3.35, 5]
  ]) {
    const light = new THREE.PointLight(0xffc98c, 0, 4.5, 2);
    light.position.set(x, y, z);
    light.userData.baseIntensity = intensity;
    scene.add(light);
    world.lamps.push(light);
  }

  // 2026-12-02（复核修复 S2-f）：house 给电视与显示器各加了一盏青色冷光点光源
  // （three-app.js:1352 tvGlow 0x67e8f9 / :1364 herLight 0x67e8f9），room 原来没有，
  // 这是复核实测「该有青的地方也没有」的第三条。这里补两盏，只染色不照明。
  for (const [px, py, pz, inten, dist] of [[6.3, 0.75, 0.62, 0.55, 2.6], [8.62, 1.10, 3.10, 0.40, 1.9]]) {
    const glow = new THREE.PointLight(0x67e8f9, inten, dist, 2);
    glow.position.set(px, py, pz);
    world.root.add(glow);
  }

  // 天花板上的嵌入式筒灯（只做视觉）
  for (const [x, z] of [[6.3, 2.6], [6.3, 5.2], [2.1, 1.4], [2.1, 4.9], [10.9, 2.0], [10.2, 5.0], [12.0, 6.9], [9.6, 6.5]]) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 18), M.bulbOff);
    disc.position.set(x, 2.785, z);
    world.root.add(disc);
    world.lampMaterials.push(disc.material);
  }
}

function buildLabels(world, M) {
  const rooms = [
    ['客厅', 6.3, 4.2, 1.3],
    ['厨房', 2.1, 1.6, 1.1],
    ['餐厅', 2.1, 4.85, 1.0],
    ['她的房间', 10.9, 2.9, 1.4],
    ['走廊', 11.2, 5.0, 0.9],
    ['卫生间', 12.0, 7.0, 1.0],
    ['家政间', 9.5, 6.6, 0.9],
    ['阳台', 4.3, 8.3, 1.0],
    ['玄关', 0.9, 6.0, 0.7]
  ];
  for (const [text, x, z, scale] of rooms) {
    const tex = canvasTex(512, 160, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(248,244,236,.02)';
      ctx.fillRect(0, 0, w, h);
      ctx.font = '600 64px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(44,48,52,.42)';
      ctx.fillText(text, w / 2 + 2, h / 2 + 2);
      ctx.fillStyle = 'rgba(250,248,242,.9)';
      ctx.fillText(text, w / 2, h / 2);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3 * scale, 0.4 * scale), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = 0;
    m.position.set(x, 0.022, z);
    world.labels.add(m);
  }
}

// ── 时间/灯/屏幕 ──────────────────────────────────────────────────────────
function updateEnvironment(world, { hour = 14, lamp = true, asleep = false, kind = 'idle' } = {}) {
  const h = ((hour % 24) + 24) % 24;
  const night = h < 6.5 || h >= 20.5;
  const dusk = h >= 16.8 && h < 20.5;
  const dawn = h >= 5.2 && h < 8;
  const day = !night && !dusk && !dawn;

  // 2026-11-12：夜间地面/海面原来直接黑成一片（只有 0.16 的环境光）。
  // 按昼夜给底色 + 一点自发光当"看得见的环境光"，避免地板出现大块纯黑。
  if (world.ground?.material) {
    // 2026-12-02（风格移植）：室外地面原先白天是 0x8e8a80（亮灰），是画面里最大的一块亮源，
    // 实测参考图三维区极暗（<40 亮度）占比 77.5%，我的成品只有 55.8%，差距主要在这里。
    // 压到 0x1c2026 / 0x24282e 后室外只靠雾与轮廓线成形。
    world.ground.material.color.setHex(night ? 0x14171c : (dusk || dawn ? 0x24262b : 0x1c2026));
    if (world.ground.material.emissive) world.ground.material.emissive.setHex(night ? 0x080a0e : 0x0a0c10);
  }
  if (world.sea?.material) {
    // 2026-12-02（风格移植）：海面同步压深，保留一点蓝但不再抢主体亮度。
    world.sea.material.color.setHex(night ? 0x0d1622 : 0x16232e);
    if (world.sea.material.emissive) world.sea.material.emissive.setHex(night ? 0x050a10 : 0x030508);
  }

  const skyKey = `${Math.floor(h * 20)}`;
  let shadowDirty = false;
  if (skyKey !== world.lastSkyKey) {
    world.lastSkyKey = skyKey;
    const hex = skySolidHex(h);
    if (world.sky?.material?.color) world.sky.material.color.setHex(hex);
    if (world.scene?.background?.isColor) world.scene.background.setHex(hex);
    shadowDirty = true;
  }

  // 太阳方向：6 点东、12 点南、18 点西
  const t = (h - 6) / 12;
  const ang = t * Math.PI;
  const elev = Math.sin(Math.max(0.02, Math.min(1, t)) * Math.PI);
  const sx = Math.cos(ang) * 18;
  const sy = 3 + elev * 14;
  const sz = 13;
  world.sun.position.set(sx, Math.max(2.5, sy), sz);
  if (night) {
    // 2026-12-02（风格移植）：夜间压到 house 的暗底（三-app.js:47-48 的 0x04070b 基调）。
    world.sun.color.set(0x8fb0d0);
    world.sun.intensity = 0.15;
    world.hemi.color.set(0x3a4a60);
    world.hemi.groundColor.set(0x12161c);
    world.hemi.intensity = 0.12;
    world.scene.fog.color.set(0x060a10);
    world.scene.background.setHex(0x05080d);
  } else if (dawn) {
    world.sun.color.set(0xffc79a);
    world.sun.intensity = 1.15;
    world.hemi.color.set(0xc8c4d8);
    world.hemi.groundColor.set(0x7a6a58);
    world.hemi.intensity = 0.34;
    // 2026-12-02（风格移植）：黎明雾原 0xcbb7b0 是亮暖灰，在暗场里整屏泛白，压到冷灰蓝。
    world.scene.fog.color.set(0x1c2530);
  } else if (dusk) {
    world.sun.color.set(0xffb187);
    world.sun.intensity = 1.25;
    world.hemi.color.set(0xc7b8c0);
    world.hemi.groundColor.set(0x6f5e50);
    world.hemi.intensity = 0.32;
    // 2026-12-02（风格移植）：黄昏雾原 0xc9a99a 同理压深，只留一点暖调。
    world.scene.fog.color.set(0x221d26);
  } else {
    // 2026-12-02（风格移植）：白天主光 2.45 → 0.90，压出深色霓虹的高对比暗场。
    // 依据 STYLE-SPEC §4 + 附录 B：house 白天 sun 0.9 / amb 0.9×0.32 / hemi ≈0.195。
    // 直接照搬 house 的 0.9 会把 room 压太黑（room 无 bloom 补光），故取 0.90 并把
    // hemi 提到 0.34 保留可读性，靠下面的环境光与霓虹线补回层次。
    // 2026-12-03（用户反馈「为什么还是黑夜的状态」）：这一档原本照搬 house 的 0.90，
    // 但那套数字是配合 bloom 后处理用的；room 没有 bloom，0.90 的白天看起来跟夜里差不多。
    // 提到 1.55，比原始 2.45 仍低得多（保住深色霓虹基调），但白天/夜晚的对比能看出来。
    world.sun.color.set(0xdfefff);
    world.sun.intensity = 1.55;
    world.hemi.color.set(0xffd8b0);
    world.hemi.groundColor.set(0x2a2420);
    world.hemi.intensity = 0.62;   // 2026-12-03：白天档半球光 0.34 -> 0.62

    world.scene.fog.color.set(0x0a1018);
    // 2026-12-03（用户反馈夜晚感太重）：这里原本写死 0x080c14，把上面 SKY_SOLID.day 的提亮
    // 整个盖掉（实测背景一直回退成近黑）。改为跟 SKY_SOLID.day 同源，单一真值。
    if (world.scene.background?.isColor) world.scene.background.setHex(SKY_SOLID.day);
  }
  world.sun.castShadow = !night && world.quality !== 'low';

  // 室内灯：白天只留一点，夜里按开关。
  // 2026-12-02（用户反馈修）：原来是 asleep ? 0 : lamp ? ... : 0 —— 三元第一项就把
  // 睡着时的一切降到 0，于是只要她在睡觉，点「开灯」不会点亮任何一盏灯
  // （实测：点击发出 {"action":"lamp","on":true}、服务端 ok/changed 均 true，
  //  但 17 盏点光源强度总和恒为 7.35、差值为 0；21:00 后本是她的睡眠时段，
  //  所以这个按钮在夜里 100% 无效）。
  // 改成开关优先：用户显式开灯就该亮，她睡着只把亮度压到 55%；
  // 她自己入睡时由 sleep 动作把 env.lamp 置 false，仍会全暗。
  const lampOn = lamp ? (night ? 1 : day ? 0.1 : 0.45) : 0;
  // 2026-12-03：环境光原来恒为 0.28（buildLights 里的初值），没有随昼夜变化。
  // 白天抬到 0.40、夜里压到 0.22，让明暗差更明显。
  if (world.amb) world.amb.intensity = night ? 0.22 : (dawn || dusk ? 0.30 : 0.40);

  const indoor = asleep ? lampOn * 0.55 : lampOn;
  for (const light of world.lamps) {
    light.intensity = (light.userData.baseIntensity || 0) * indoor;
  }
  for (const m of world.lampMaterials) {
    if (m.color) m.color.set(indoor > 0.15 ? 0xffd9a0 : 0x8f8b84);
  }
  // 电视/显示器：她真的在看时才亮（表现层只读 kind）。
  if (world.tvScreen) {
    const on = kind === 'tv' || kind === 'game' || kind === 'phone';
    world.tvScreen.material.emissiveIntensity = on ? 0.75 : 0.12;
  }
  if (world.deskScreen) {
    const on = kind === 'desk' || kind === 'help';
    world.deskScreen.material.emissiveIntensity = on ? 0.65 : 0.1;
  }
  return { shadowDirty };
}

function setMemoryNotes(world, lines) {
  if (!world.memoryMesh) return;
  const old = world.memoryMesh.material.map;
  const tex = memoryBoardTexture(Array.isArray(lines) ? lines : []);
  world.memoryMesh.material.map = tex;
  world.memoryMesh.material.needsUpdate = true;
  try { old?.dispose(); } catch { /* 忽略 */ }
}

function setScreenState(world, kind, on) {
  if (kind === 'tv' && world.tvScreen) world.tvScreen.material.emissiveIntensity = on ? 0.75 : 0.12;
  if (kind === 'desk' && world.deskScreen) world.deskScreen.material.emissiveIntensity = on ? 0.65 : 0.1;
}

function setClock(world, hour, minute) {
  if (world.clockHands.length < 2) return;
  const [h, m] = world.clockHands;
  h.rotation.z = -((hour % 12) + minute / 60) / 12 * TAU;
  m.rotation.z = -(minute / 60) * TAU;
}

// 让页面能根据 layout 画一个「相机预设」用的中心
export function roomCenter(id) {
  const map = {
    living: [6.3, 4.0], kitchen: [2.1, 3.7], dining: [2.1, 3.7], her_room: [10.8, 2.2],
    corridor: [10.8, 5.0], bathroom: [12.0, 6.9], laundry: [9.6, 6.6], balcony: [4.2, 8.3], foyer: [1.0, 6.2]
  };
  return map[id] || [6.3, 4.0];
}
