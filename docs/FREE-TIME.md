# 自由时间（freePlay）

> 没人找它的时候，它自己找点事做。
> 实现：`src/bridge.js` 的 `maybeFreePlayWake()`（由主循环的 setInterval 定时调用），状态文件 `state/freeplay.json`，日志前缀 `[自由时间]`。
> 日记不在这里：日记时间由独立的 `maybeDiaryWake()` 调度，见 [§9 日记时间](#9-日记时间独立调度)。

## 1. 它是什么

每天最多 3 次，桥接在「安静、配额还没用完、时间合适」的时候，按权重挑一个主题，通过内部接口 `POST /api/console/notify-ai` 叫醒 AI，让它自己用工具做事。做完不用汇报。

五个主题：**图库、手机、B站、星露谷、空间**。

> 2026-12-26 起，**写日记从自由时间主题池中拆出**，改为独立的日记时间调度（每日上限仍为 5 次，独立状态文件 `state/diary-wake.json`）。自由时间只剩上面 5 个主题，配额仍是每天 3 次；两者只共享 60 秒防撞冷却，不共享配额。详见 [§9](#9-日记时间独立调度)。

## 2. 一次「命中」要同时满足的条件

调度器每分钟检查一次。下面的顺序就是代码里的判断顺序，任一不满足即返回、**不消耗配额**：

| # | 条件 | 说明 |
|---|---|---|
| 1 | 开关 | `socialV2.freePlay.enabled === false` 直接返回；配置缺失时也返回（`!cfgS`）。 |
| 2 | 免打扰 | 本地时间 01:00–08:00 不触发。 |
| 3 | 配额 | `quota = min(perDay, passedSlots) - count`，必须 > 0。`passedSlots`：05:00–11:59 → 1，12:00–17:59 → 2，18:00–次日 04:59 → 3。 |
| 4 | 间隔 | 距上次成功触发不足 `minGapMinutes`（默认 120，最小 10）不触发。 |
| 5 | 会话就绪 | owner 私聊会话必须存在，且不在忙（`isConversationBusyV2` 为假）。 |
| 6 | 安静 | 最近 `activityQuietMinutes`（默认 15，最小 1）分钟内，**任何会话**有来信或 AI 发言都跳过。 |
| 7 | 无未读 | owner 私聊有未读消息就跳过。 |
| 8 | 随机或保底 | 非保底：每分钟只有 25% 机会（`Math.random() > 0.25` 就返回）。保底：当天 `count === 0` 且已过 10:00，跳过随机判断，强制触发一次。 |
| 9 | 防撞冷却 | 距上一次成功发出的主动唤醒（自由时间或日记时间）不足 60 秒就跳过。只共享这 60 秒冷却，不共享配额。 |

命中之后：

1. 按权重选主题；如果和上一次主题相同，重掷一次。
2. 拼接主题提示词 + 统一的「先看现在适不适合」尾句。
3. `POST /api/console/notify-ai`，带 `x-console-token`，body 为 `{ key: "private:<ownerQQ>", message }`。
4. **只有返回成功**才写状态：`count += 1`、`lastAt = now`、`slots[当前时段] = true`、`slotCounts[当前时段] += 1`、`lastActivity = 主题名`。

## 3. 配额与逻辑日

- `perDay` 默认 3（最小 1）。三个配额段：
  - 早：05:00–12:00
  - 中：12:00–18:00
  - 晚：18:00–次日 04:00
- 逻辑日以 **05:00** 为界：凌晨 00:00–04:59 算前一天。
- `quota = min(perDay, passedSlots) - count`：前面没做的可以补到后面。例如 13:00 时 passedSlots=2，若一次没做，quota=2。
- 免打扰 01:00–08:00 在配额计算之前返回，所以凌晨 01:00–04:59 实际不会触发。
- 新的一天（`rec.day !== 逻辑日`）时状态重置为 `{ day, count: 0, lastAt: 0 }`。

## 4. 五个主题

总权重 80。权重只是被选中的概率，不代表次数上限。

### 图库（权重 20）

> 【自由时间·图库】没人找你。翻翻自己的图库，或他的相册，挑一张有感觉的存进自己图库，写一句为什么留。不用汇报。

用常驻的 gallery 工具。

### 手机（权重 20）

> 【自由时间·手机】没人找你。先调用 qq_load_tools(groups=["phone"]) 加载手机分组，再看看手机，刷一会儿也行，看到什么想说的记一句；别装东西、别碰支付。

依赖 `mcp-phone`（ADB）与 `dsh-bili-eyes` 之外的 phone MCP 端点；先按需加载 phone 分组。

### B站（权重 15）

> 【自由时间·B站】没人找你。先调用 qq_load_tools(groups=["bili"]) 加载 B站 分组，再去 B站 逛一圈：首页推荐、顺着逛或搜点想看的；挑一条最想跟他说的，说说好在哪，附上链接。不用报告逛了什么，别点赞/评论一堆。

依赖 `dsh-bili-eyes` 插件提供的 `bili_*` 工具；先按需加载 bili 分组。

### 星露谷（权重 10）

> 【自由时间·星露谷】没人找你。先调用 qq_load_tools(groups=["junimo"]) 加载星露谷分组，再去玩会儿星露谷：junimo_game_launch → junimo_load_save slot 0 → 做点农活/逛逛 → 玩完 sleep 存档。不用每步汇报。

依赖 `dsh-junimo` 的 `mcp__junimo__*` / `junimo_*` 工具；先按需加载 junimo 分组。流程固定四步：启动 → 读 0 号存档 → 干活/逛逛 → sleep 存档。

### 空间（权重 10）

> 【自由时间·空间】没人找你。看看他的 QQ 空间，有合适的就点赞或接一句评论；别人的空间碰不到。

用常驻的 `qq_zone_*` 工具，只作用于主人的空间。

### 统一尾句（每条主题都会追加）

> 【先看现在适不适合】如果这会儿正在和他聊天（有未读消息，或刚聊完没冷下来），就跳过这次自由时间，别硬插进来；即使做了，也别把游戏、图库这些事和正在聊的内容说岔了、撞了。

## 5. 按需加载（qq_load_tools）

私聊预设 `qq-chat-v2` 的 `private-chat-tool-trim` 插件，默认把下面几组从模型可见清单里摘掉，省 schema token：

| 分组 | 包含 |
|---|---|
| junimo | `mcp__junimo__*`、`junimo_*`，以及 `junimo_doctor` / `junimo_focus` / `junimo_game_launch` / `junimo_load_save` |
| bili | `bili_*` |
| phone | `mcp__phone__*` |
| senders | `mcp__snowluma__qq_reply` / `qq_send_burst` / `qq_send_private_message` / `qq_send_group_message`（与 `qq_send_message` 重叠） |

- 调用 `qq_load_tools(groups=["junimo"|"bili"|"phone"|"senders"|"all"])` 恢复，本会话内一直可用。
- 加载状态是内存态：桥接/kl 重启或跨天会话重建后要重新加载，提示词里已要求每次先调。
- 被隐藏的工具若被直接调用，guard 会返回提示。
- 群聊与其它预设不受这个裁剪影响。

## 6. 状态文件与日志

`state/freeplay.json`（示例）：

```json
{
  "day": "2026-12-23",
  "count": 1,
  "lastAt": 1798003556841,
  "slots": { "中": true },
  "lastActivity": "B站",
  "slotCounts": { "早": 0, "中": 1, "晚": 0 }
}
```

| 字段 | 含义 |
|---|---|
| day | 逻辑日（YYYY-MM-DD，以 05:00 为界） |
| count | 当天已触发次数 |
| lastAt | 上次成功触发的时间戳（毫秒） |
| slots | 哪些时段命中过（早 / 中 / 晚） |
| lastActivity | 上次主题，用于连两次同主题时重掷 |
| slotCounts | 每个时段各命中几次 |

日志（`state/bridge.log`）：

```
[自由时间] 本次主题：B站
[自由时间] 已叫她自己去用用功能（今天第 1/3 次）
[自由时间] 叫醒失败：<原因>
[自由时间] 今日汇总：<进度>
```

每晚 22:00 记一行「今日汇总」；启动 15 秒后也会打印一行进度。状态查询 `freeplayStatusText()` 输出形如：`今日进度：早 05:00-12:00 ✅ ｜ 中 12:00-18:00 ✅ ｜ 晚 18:00-04:00 ✅（已 3/3，剩 0 次）`。

## 7. 配置

`config.json` → `socialV2.freePlay`：

```json
"freePlay": {
  "enabled": true,
  "perDay": 3,
  "minGapMinutes": 120,
  "quiet": "01:00-08:00"
}
```

| 键 | 默认 | 说明 |
|---|---|---|
| enabled | — | false 时直接返回；不写这个键时视为启用（只要 freePlay 对象存在）。 |
| perDay | 3 | 每天上限，最小 1。 |
| minGapMinutes | 120 | 两次之间最小间隔，最小 10。 |
| activityQuietMinutes | 15 | 最近这段时间有聊天就跳过，最小 1；线上未显式配置，用默认值。 |
| quiet | — | 代码里按 01:00–08:00 硬编码判断，改这个字符串不改变免打扰时段。 |

## 8. 已知边界

- 免打扰时段（01:00–08:00）和 `quiet` 配置项没有联动，改配置不生效。
- 状态文本 `freeplayStatusText()` 里的「/3」是硬编码的，改 `perDay` 后文本仍显示 3，实际调度按配置值。
- 叫醒失败（接口非 2xx 或 ok=false）不计数，也不更新 lastAt，下一次检查会再试。
- 随机判断用的是每分钟一次的 25% 机会，不是「每天固定 25% 概率」。

## 9. 日记时间（独立调度）

> 2026-12-26 起，日记不再属于自由时间主题池：由 `src/bridge.js` 的 `maybeDiaryWake()` 独立调度，纯规则在 `src/diary-wake-schedule.js`，状态文件 `state/diary-wake.json`，日志前缀 `[日记时间]`。

- **为什么拆开**：以前日记只是自由时间六个主题之一（权重 25%），被抽中才写，且会占掉当天 3 次自由时间中的一次。用户约定的口径是「日记和自由时间分开独立计算」，所以拆成两套配额、两套状态。
- **写入上限不变**：`config.json` → `diary.maxPerDay` 仍是 **5**（一天最多写 5 条）；自由时间 `socialV2.freePlay.perDay` 仍是 **3**，主题只剩上面 5 个。
- **三段目标**：逻辑日同样以 05:00 为界；早段（05:00–12:00）目标 1 次，中段（12:00–18:00）累计到 2 次，晚段（18:00–次日 04:00）累计到 `maxPerDay`（5 次）。前面没写的可以补到后面。
- **安静与间隔**：默认 `minGapMinutes: 120`、`activityQuietMinutes: 15`，01:00–08:00 免打扰。跳过不消耗配额。
- **防打扰只看主人私聊和机器人自己的发言**：主人私聊的最近来信/最近回复、以及机器人自己在其它会话的最近发言都算「刚聊完」；**静默群里别人闲聊不算**，否则日记会被永久饿死（这是拆分实现时的实测踩坑，回归测试已覆盖）。
- **会话就绪/忙碌/未读**：owner 私聊会话不存在、任一会话正忙、或私聊有未读，都跳过本次。
- **只共享 60 秒冷却**：日记与自由时间共用 `PROACTIVE_WAKE_SHARED_COOLDOWN_MS = 60000` 的防撞冷却；不共享配额、不写对方的计数文件。
- **成功才记账**：`POST /api/console/notify-ai` 返回成功后才写 `state/diary-wake.json`（`day / count / lastAt / slots / slotCounts`）；失败不扣次数。
- **提示词**：`【日记时间】…` 独立开头，不再出现「自由时间·日记」；用常驻的 diary / memory 工具，不经过按需加载。

`config.json` → `diary`（模板见 `config.example.json`）：

```json
"diary": {
  "maxPerDay": 5,
  "wake": {
    "enabled": true,
    "minGapMinutes": 120,
    "activityQuietMinutes": 15
  }
}
```

日志（`state/bridge.log`）：

```
[日记时间] 叫她写日记（今日第 1/5 次，晚段）
[日记时间] 已叫她写日记（今天第 1/5 次，晚段）
[日记时间] 叫醒失败：<原因>
```
