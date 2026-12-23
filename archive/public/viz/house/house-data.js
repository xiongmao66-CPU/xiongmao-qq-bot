/* TA · 大平层 —— 数据适配层（只读）
 * ---------------------------------------------------------------------------
 * 这一个文件负责把「鲲澜的真实状态」和「这套户型图纸」拼成 Lysmor houseviz
 * 前端认识的两个对象：plan / state。
 *
 * 为什么要这一层：
 *   - 原版 houseviz 的 plan 来自 /plan.json（静态图纸），state 来自 /api/house。
 *   - 鲲澜这边图纸在 ./plan.json（按 src/home-state.js:HOME_LAYOUT 生成），
 *     状态在 /api/viz/house（src/viz-api.mjs，只读）。
 *   - /api/viz/house 只提供 size / rooms(bounds) / spots；slab、windows、doors、
 *     furniture、zones 只有本地图纸有。两个来源合并才是完整 plan。
 *
 * 边界（和 houseviz/server.py 的设计一致）：
 *   - 这里只 GET，不 POST，不写任何状态。
 *   - 观看者不产生「被观察」事件，也不影响她去哪。
 * ------------------------------------------------------------------------- */
(() => {
  'use strict';

  const PLAN_URL = './plan.json';
  const STATE_URL = '/api/viz/house';

  // 图纸缓存：只取一次，之后合并只读缓存
  let planCache = null;
  let planPromise = null;

  function safeJson(url, opt) {
    return fetch(url, Object.assign({ cache: 'no-store' }, opt || {}))
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }

  // 室外地图：不是大平层的一部分
  const OUTDOOR_ROOMS = new Set(['garden', 'yard']);

  /** bounds [x0,z0,x1,z1] → Lysmor rect [x,z,w,h] */
  function boundsToRect(b) {
    if (!Array.isArray(b) || b.length !== 4) return null;
    const [x0, z0, x1, z1] = b.map(Number);
    if (![x0, z0, x1, z1].every(Number.isFinite)) return null;
    return [Math.min(x0, x1), Math.min(z0, z1), Math.abs(x1 - x0), Math.abs(z1 - z0)];
  }

  /**
   * 合并 plan：本地图纸为骨架，API 的房间名/边界/spots 覆盖上去。
   * API 报的房间如果在本地图纸里没有（户型改了），追加进去，绝不丢房间。
   */
  function mergePlan(local, apiPlan) {
    const plan = Object.assign({}, local || {});
    plan.rooms = Array.isArray(plan.rooms) ? plan.rooms.slice() : [];
    plan.furniture = Array.isArray(plan.furniture) ? plan.furniture : [];
    plan.windows = Array.isArray(plan.windows) ? plan.windows : [];
    plan.doors = Array.isArray(plan.doors) ? plan.doors : [];

    if (apiPlan) {
      const size = apiPlan.size;
      if (size && Number.isFinite(Number(size.w)) && Number.isFinite(Number(size.d))) {
        plan.size = [Number(size.w), Number(size.d)];
        if (!Array.isArray(plan.slab) || plan.slab.length !== 4) plan.slab = [0, 0, plan.size[0], plan.size[1]];
      }
      const rooms = Array.isArray(apiPlan.rooms) ? apiPlan.rooms : [];
      const byId = {};
      for (const r of plan.rooms) byId[r.id] = r;
      for (const r of rooms) {
        if (!r || !r.id) continue;
        const rect = boundsToRect(r.bounds);
        if (!rect) continue;
        if (OUTDOOR_ROOMS.has(r.id)) {
          // 星露谷里的院子/小路是室外地图，不在大平层楼板里：
          // 画进来会把整张户型图撑到画布外，3D 里还会给院子围一圈墙。
          // 单独记下来，将来要画院子再用。
          plan.outdoor = plan.outdoor || [];
          plan.outdoor.push({ id: r.id, name: r.name || r.id, rect });
          continue;
        }
        const hit = byId[r.id];
        if (hit) {
          hit.rect = rect;
          if (r.name) hit.name = r.name;
        } else {
          const added = { id: r.id, name: r.name || r.id, rect, floor: 'stone' };
          plan.rooms.push(added);
          byId[r.id] = added;
        }
      }
      if (apiPlan.spots && typeof apiPlan.spots === 'object') {
        plan.spots = Object.assign({}, apiPlan.spots, plan.spots || {});
      }
    }

    // 兜底：图纸怎么坏都要能画
    if (!Array.isArray(plan.size) || plan.size.length !== 2) plan.size = [13.2, 9];
    if (!Array.isArray(plan.slab) || plan.slab.length !== 4) plan.slab = [0, 0, plan.size[0], plan.size[1]];
    if (!plan.spots || typeof plan.spots !== 'object') plan.spots = {};
    return plan;
  }

  /** 载入完整 plan（本地图纸 + API 房间覆盖），只拉一次 */
  function loadPlan() {
    if (planCache) return Promise.resolve(planCache);
    if (planPromise) return planPromise;
    planPromise = Promise.all([safeJson(PLAN_URL), safeJson(STATE_URL)]).then(([local, api]) => {
      const apiPlan = api && api.plan ? api.plan : null;
      planCache = mergePlan(local, apiPlan);
      // API 已经给过一次 state，直接留着给首帧用，省一次往返
      if (api && api.ok !== false) planCache.__firstState = api;
      return planCache;
    }).catch(() => {
      // 图纸都读不到：返回一个最小可用盘面，不让页面白屏
      planCache = {
        name: 'fallback', size: [13.2, 9], slab: [0, 0, 13.2, 9], height: 2.8,
        rooms: [], windows: [], doors: [], furniture: [], zones: [], spots: {},
      };
      return planCache;
    });
    return planPromise;
  }

  /**
   * 拉一次真实状态。返回值原样是 /api/viz/house 的 JSON。
   * 失败时返回 null，调用方保持上一帧（与原版 poll 行为一致）。
   */
  async function loadState() {
    const data = await safeJson(STATE_URL);
    if (!data || data.ok === false) return null;
    return data;
  }

  /** 首帧复用 loadPlan 里顺带拿到的 state，避免重复请求 */
  function takeFirstState() {
    const s = planCache && planCache.__firstState;
    if (s) { try { delete planCache.__firstState; } catch (e) { planCache.__firstState = null; } }
    return s || null;
  }

  /**
   * 她此刻的位置 [x,z]。
   * 优先级：正在走的路线插值 > API 直接给的 pos > 房间兜底中心。
   * 这样「她位置与 /api/viz/house 一致」：没有路线时严格用 API 的 pos。
   */
  function herPos(state, plan, routePosFn, t) {
    const h = state && state.her;
    if (!h) return [plan.size[0] / 2, plan.size[1] / 2];
    const route = Array.isArray(h.route) ? h.route : [];
    const t0 = h.route_at_s != null ? h.route_at_s : null;
    if (route.length > 1 && t0 != null && Number(h.speed) > 0) {
      return routePosFn(route, t0, Number(h.speed), t);
    }
    if (Array.isArray(h.pos) && h.pos.length === 2 &&
        Number.isFinite(Number(h.pos[0])) && Number.isFinite(Number(h.pos[1]))) {
      return [Number(h.pos[0]), Number(h.pos[1])];
    }
    if (route.length) return route[route.length - 1].slice();
    return [plan.size[0] / 2, plan.size[1] / 2];
  }

  /** 当前时刻（秒）：API 的 now 是毫秒，now_s 是秒；统一走 now_s 免得差 1000 倍 */
  function serverSkew(data) {
    if (!data) return 0;
    const s = Number(data.now_s);
    if (Number.isFinite(s) && s > 0) return s - Date.now() / 1000;
    const ms = Number(data.now);
    if (Number.isFinite(ms) && ms > 0) return ms / 1000 - Date.now() / 1000;
    return 0;
  }

  window.VizHouse = {
    PLAN_URL, STATE_URL,
    loadPlan, loadState, takeFirstState, herPos, serverSkew, mergePlan, boundsToRect,
  };
})();
