# 架构基线（协议 v0.1–v0.5）

## 目标

固定边界和契约，允许内容灵活替换。采用 React DOM 操作界面与 React Three Fiber 场景组合，保持纯前端、单人浏览器游戏范围。

直接在 React 外维护 Three.js 会增加生命周期管理；全 3D 界面会增加文本与触控成本。首版采用 React Three Fiber 管理 Three.js，用 DOM 显示按钮、文字与结算。

首个可运行版本已按本文实现（v0.1）。与最初草案的差异在对应小节以「实现说明」标出。迭代 1 在此基础上做了向后兼容的增量扩展（协议 v0.2，见「内容协议」）。

## 数据流

关卡 JSON → 配置校验 → LevelDefinition → 规则引擎 → GameState → DOM 与 3D 场景。

React 派发用户事件；界面与场景消费同一份状态。动画完成不决定通关，不用帧率决定扣血。计时器、音效、随机数和网络请求不进入纯规则函数。

技巧判定（v0.2）由表现层的小游戏完成：用 `performance.now()` 时间戳（而非帧数）判断，结果只以 `'success' | 'fail'` 随 ACT 事件传入引擎。引擎本身仍然没有计时器。

实时战斗（v0.3）分两层：`src/game/fight.ts` 是纯函数的战斗模拟，`stepFight(def, state, input, dtMs)` 按 10 ms 子步推进并返回新状态与事件，随机数是状态里带种子的生成器；`src/ui/FightArena.tsx` 拥有时钟（`requestAnimationFrame` 中的 `performance.now()` 差值，单帧最多 100 ms，辅助模式乘 0.65）和输入设备。规则引擎看不到战斗状态，只接收结果：每次被击中一个 `HIT` 事件，打赢时一个 `FIGHT_WON` 事件。

迭代 5 的进阶技巧也只在模拟里：战斗可选 `counter`（极限闪避／格挡提前露出破绽、跳过下一次卡纸，每轮一次）与 `heavyPull`（提前松手时普通拽出生效，持续按住 `FIGHT_RULES.heavyPullMs` 后自动完成重拽；弱点先缩回或恰在蓄力完成时缩回，则记一次 `pinch` 命中）。输入多了一个可选的 `pull`（拽出键是否按住）；不传时拽出命令仍是立即的普通拽出。结算统计、个人记录与音效都只读取每帧的战斗事件（`FightArena` 的 `onFrame`），不反馈给规则。

迭代 7 的困难模式同样不改协议和关卡：`src/game/fightCatalog.ts` 的 `HARD_VARIANTS` 把 Boss 战映射到它的困难版本（`printer-boss-hard`、`vending-boss-hard`，与普通版本一样登记在 `FIGHTS`／`ARENA_FIGHTS` 里），`GameShell` 在困难模式下只为 Boss 阶段换上困难版本（`fightIdFor`）。模拟多了两个可选项，都只有困难版本使用：`counter.extra`（极限防御是额外的破绽，不跳过下一次卡纸；有破绽开着时卡纸会等它关闭）和纸招式的 `thenMs`（下一招在这一招开始后这么久就开始，不等纸落地）。

第二个 Boss（售货机）用开放场地战斗：`src/game/arena.ts` 的 `stepArena(def, state, input, dtMs)` 与 `fight.ts` 同样是纯函数、10 ms 子步、带种子的随机数，但玩家在一块 2D 地面（x 横向、y 远离镜头）上自由移动，而不是在三条通道之间切换。3D 场景只负责画出这块地面，同一份状态也能画成俯视的 2D 画面（无 WebGL 时使用）。输入是持续的移动向量加上 `attack`／`dash` 两个按键；Boss 的每个招式都是地面上先预警、后生效的形状，预警开始时瞄准、之后不再跟随。它对规则引擎的接口与通道战斗相同：每次被击中一个 `HIT`，打赢时一个 `FIGHT_WON`。

关卡阶段的 `fight.id` 可以引用两种战斗中的任何一种（`src/game/fightCatalog.ts` 合并两份登记表，ID 全局唯一，ID 本身就决定由哪种模拟运行），不需要新的协议版本；`HIT` 的命中种类 `HitKind` 是通道招式与场地招式的并集。`GameShell` 按 ID 挂载 `FightArena` 或 `ArenaFight`；`ArenaFight` 拥有场地战斗的时钟与键盘输入，有 WebGL 时把同一份状态画成固定斜俯视、跟随玩家的 3D 场地（`src/scenes/ArenaScene3D.tsx`，懒加载；减少动态效果时镜头固定俯瞰全场），否则或 3D 失败时用 `src/ui/arenaDraw.ts` 画成俯视 2D 画面。场地的 3D／2D 跟随 `SceneHost` 的「简化显示」开关（`onRender3DChange`）。触屏用虚拟摇杆和攻击／冲刺按钮，摇杆读数经 `src/ui/arenaInput.ts` 换算成移动向量。设备名称、结局状态与「出货／打印」字样按场景取自 `sceneCopy(sceneId)`。

## 目标文件与职责

| 位置 | 职责 |
| --- | --- |
| src/app/App.tsx | 应用装配；持有当前关卡，标题画面选关后重新挂载 `GameShell` |
| src/app/levelChoice.ts | 开局关卡的取舍（`?level` 链接 → 本机记住的选择 → 默认关卡），选关时写入地址栏与 localStorage |
| src/app/levels.ts | 关卡 JSON 登记与加载（调用校验） |
| src/game/contracts.ts | 配置、状态、事件、场景协议 |
| src/game/validateLevel.ts | 配置结构、引用与资源标识校验 |
| src/game/engine.ts | 初始状态、行动、结算和重开 |
| src/game/useGame.ts | useReducer 接入 |
| src/ui/feedback.ts | 由配置数据生成每步反馈文案 |
| src/ui/copy.ts | 跨关卡通用的界面文案 |
| src/ui/GameShell.tsx | 通用布局与阶段展示 |
| src/ui/ActionPanel.tsx | 行动按钮与事件派发（技巧行动带标记） |
| src/ui/skills.ts | 小游戏的纯函数规则（指针位置、绿区、连打窗口） |
| src/ui/SkillChallenge.tsx | 时机／连打小游戏界面，产出判定结果 |
| src/ui/BossHud.tsx | Boss 血条、「BOSS 出现」标题卡、浮动扣耐心提示 |
| src/game/fight.ts | 实时战斗的纯函数模拟（v0.3）：招式、技能、命中与胜负 |
| src/game/fights.ts | 已登记的战斗（招式编排与数值，含 Boss 的困难版本），供关卡 `fight.id` 引用与校验 |
| src/game/arena.ts | 开放场地战斗的纯函数模拟（第二个 Boss）：2D 地面上的自由移动、攻击与冲刺，地面预警形状（圆、扇形、长条），倒地弱点与拔电源 |
| src/game/arenaFights.ts | 已登记的开放场地战斗（售货机的两场热身战、Boss 战及其困难版本） |
| src/game/fightCatalog.ts | 两种战斗的合并 ID 表（供校验）、`fightKind(id)`，以及困难模式的 `HARD_VARIANTS`／`fightIdFor` |
| src/ui/ArenaFight.tsx | 开放场地战斗界面：时钟、键盘输入（WASD／方向键、J、K／空格、Esc）与触屏输入（摇杆、攻击、冲刺）、3D／2D 画面切换、读屏播报与音效，向上报告被击中与胜利 |
| src/ui/arenaDraw.ts | 场地战斗的俯视 2D 画面（canvas，纯绘制函数）：地面、插座、预警形状、Boss 朝向与弱点、玩家 |
| src/ui/arenaInput.ts | 触屏摇杆读数与按键到移动向量的换算（纯函数） |
| src/ui/FightArena.tsx | 战斗区域：时钟、键盘与触屏输入、渲染，向上报告被击中与胜利 |
| src/ui/fightEffects.ts | 战斗粒子特效（墨粉云、墨渍、碎纸、火花、伤害数字）：只读取战斗状态与事件，不影响规则 |
| src/ui/FightFxLayer.tsx | 特效 canvas 层：自有动画循环、尺寸适配、按绘制耗时自动降低粒子数量；减少动态效果或 `?fx=0` 时不挂载 |
| src/ui/ResultPanel.tsx | 结局、通关时间、被击中、个人最佳、改进建议、重开、Boss 练习与难度切换、分享结果 |
| src/ui/share.ts | 分享文字与链接（纯函数）、系统分享面板与复制到剪贴板 |
| src/ui/runStats.ts | 本局统计（由战斗事件累计）、时间格式与改进建议（纯函数） |
| src/ui/records.ts | 个人最佳（普通与困难分开）、Boss 练习与困难模式解锁，存于本机 localStorage，所有读写均容错 |
| src/ui/audio.ts | Web Audio 实时合成的音效与声音开关；`soundsFor` 把战斗状态变化与事件映射为音效（纯函数）；预警音效时让战斗音乐短暂让位，音乐播放时机器的低鸣静音 |
| src/ui/music/themes.ts | 每台机器的战斗主题（数据）：8 小节循环，鼓、贝斯、和弦、主旋律、额外五层；`themeFor`（打印机战斗用打印机主题，开放场地用售货机主题）、困难模式快 8% |
| src/ui/music/sequence.ts | 纯函数：战斗局面决定哪几层响（热身鼓＋贝斯，Boss 加和弦，第二阶段加主旋律，最后阶段加额外层）、把一层转成按秒计的音符 |
| src/ui/music/render.ts | 用 OfflineAudioContext 把一层预先渲染成无缝循环（尾音折回开头），渲染结果按页面缓存 |
| src/ui/music/music.ts | 战斗音乐播放器：五层同时循环、按局面淡入淡出、暂停／胜利即停、渲染晚于停止时不再播放（`nextAction` 纯函数）；`?probe=1` 时发布 `window.__musicProbe` |
| src/ui/music/useBattleMusic.ts | 两种战斗界面共用的 hook：开战说明期间预渲染，战斗进行时播放，阶段变化只换层不重启 |
| src/ui/TitleScreen.tsx | 标题画面：今日关卡、路线、开始游戏、Boss 练习与困难模式（解锁后）、辅助模式与声音 |
| src/ui/IntroSequence.tsx | 开场剧情（v0.4 `intro`）：逐字显示、插画、继续与跳过 |
| src/ui/Backdrop.tsx | 游戏窗口后的房间背景（装饰性 SVG），灯光随强度与结局切换；动效是 SVG 之外的独立小图层，按 GPU／软件渲染／减少动态效果分为 full／lite／off |
| src/scenes/catalog.ts | sceneId 与支持的 cue 清单（不依赖 React，供校验使用） |
| src/scenes/registry.ts | sceneId 到本地组件的白名单（懒加载） |
| src/scenes/SceneHost.tsx | 3D／简化显示切换、错误边界、上下文丢失处理 |
| src/scenes/SceneCanvas.tsx | 共享 Canvas 设置（像素比上限、按需渲染） |
| src/scenes/PrinterScene.tsx | 打印机模型与演出 |
| src/scenes/VendingScene.tsx | 售货机立绘（战斗旁）：与 3D 场地共用 `kit/VendingMachine`，按 cue、结局与 Boss 血量摆姿势（`portraitPose`） |
| src/scenes/ArenaScene3D.tsx | 场地战斗的 3D 画面：夜间走廊布景、地面预警、售货机与学生、粒子与冲击波、镜头跟随与震动；按 `ArenaFight` 逐帧送来的模拟步（`feed`）触发特效 |
| src/scenes/arenaAnim.ts | 3D 动画姿势的纯函数（不依赖 Three.js）：售货机的蓄力、跳砸弧线、倾倒与起身、断电、维护，学生的出拳、冲刺、受击；坐标换算 |
| src/scenes/kit/ | 3D 素材组件：`VendingMachine`（烤漆机身、灯箱、玻璃货架、LCD 表情 `face.ts`）、`Student`（走路、出拳、冲刺、受击、欢呼）、`HazardDecal`（预警形状着色器）、`Fx`（实例化粒子与冲击波）、`Bloom`（仅硬件 GPU）、程序生成的贴图与环境反射 |
| src/scenes/SceneErrorBoundary.tsx | 3D 画面出错时显示替代内容（立绘与场地共用） |
| src/scenes/FallbackScene.tsx | WebGL 不可用时的简化显示 |
| content/levels/*.json | 阶段、行动、数值和文案 |
| src/styles/tokens.css | 颜色、间距、字体、边框与动效变量 |
| public/ | 静态资源（当前仅 favicon） |
| tests/ | Vitest：配置、规则、反馈、小游戏规则与战斗平衡（脚本玩家见 tests/fightBot.ts） |
| tests/fixtures/printer-v0.1.json | 原 v0.1 关卡，保证旧协议仍可加载、玩法不变 |
| tests/fixtures/printer-v0.2.json | 迭代 1 的菜单式 v0.2 关卡，继续覆盖行动与技巧判定规则 |
| e2e/ | Playwright：针对生产构建（/dailyboss/）的浏览器流程验证 |
| .github/workflows/ci.yml | CI 与 GitHub Pages 部署 |

## 内容协议

> 写关卡请看 [关卡作者指南](LEVELS.md)：字段一览、可用的场景／cue／战斗／插画、每场战斗的固定文字，以及 `npm run check-level`。本节记录协议本身与各版本的增量。

关卡字段：schemaVersion、id、title、objective、sceneId、initialPatience、initialPhaseId、phases、endings。首版 schemaVersion 为 "0.1"。

- Phase：id、title、description、cue、actions。
- Action：id、label、patienceCost、target。
- Target：{ type: "phase", id } 或 { type: "resolve" }。
- Endings：perfect、normal、failure，每项包含 title 和 description。
- initialPatience 为正整数，patienceCost 为非负整数。
- 阶段 ID 在关卡内唯一，行动 ID 在所属阶段内唯一。
- 初始阶段和所有目标阶段必须存在；允许重试自循环，必须有可达的 resolve。
- sceneId 必须在注册表内，cue 必须由对应场景支持。
- JSON 不包含可执行脚本或求值表达式，不允许任意 URL 动态导入组件。
- 未支持的协议版本和不合法配置展示可读错误。

实现说明（校验额外保证）：拒绝任何未知字段；所有阶段必须可从初始阶段到达；从任一可达阶段出发都必须仍能到达 resolve（不允许死循环陷阱）；三个结局必须齐全。校验返回仅含已知字段的冻结副本。

### v0.2 增量字段（迭代 1）

`schemaVersion` 可为 `"0.1"` 或 `"0.2"`。以下字段均为可选，只允许出现在 v0.2 文件中（在 v0.1 文件中按未知字段拒绝，保证旧文件含义不变）：

- Phase `intensity`：`calm`｜`warning`｜`critical`。未声明时按位置推导（首个 calm、最后一个 critical、其余 warning），与 v0.1 一致。`critical` 阶段即 Boss 回合。
- Action `feedback`：行动成功后显示的打印机反应文案（非空字符串）。未提供时使用通用文案。
- Action `skill`：`{ type: "timing" | "mash", onFail: { patienceCost, target, feedback? } }`。带技巧的行动需要判定结果：成功走行动自身的 `patienceCost` 与 `target`，失败走 `onFail` 的消耗与目标。`onFail.target` 参与引用、可达性与陷阱检查。

升级方式：把 `schemaVersion` 改为 `"0.2"` 后按需添加上述字段；v0.1 文件无需修改即可继续使用。

### v0.3 增量字段（迭代 2）

`schemaVersion` 可为 `"0.3"`。v0.3 文件可以使用全部 v0.2 字段，另外：

- Phase `fight`：`{ id, target, feedback? }`。`id` 必须是 `src/game/fights.ts`（通道战斗）或 `src/game/arenaFights.ts`（开放场地战斗）中已登记的战斗（否则 `unknown-fight`）；`target` 是打赢后的去向（phase 或 resolve），参与引用、可达性与陷阱检查；`feedback` 是打赢后的文案。
- 战斗阶段不写 `actions`（同时出现时报错）；校验结果中它的 `actions` 为空数组。非战斗阶段仍必须有非空的 `actions`。
- `fight` 出现在 v0.1／v0.2 文件中按未知字段拒绝。

### v0.4 增量字段（迭代 4）

`schemaVersion` 可为 `"0.4"`。v0.4 文件可以使用全部 v0.3 字段，另外：

- Level `intro`（可选）：`{ tagline, beats }`。`tagline` 是标题画面上的一句话简介；`beats` 是开场剧情，1–6 段，每段 `{ text, art? }`，`art` 取 `clock | document | error | eyes`（通用插画）或 `school-clock | coin-slot | insert-coin | vending-eyes`（售货机的插画），任何关卡都能用。
- 没有 `intro` 的关卡不显示开场剧情，标题画面用 `objective` 代替简介。
- `intro` 出现在 v0.1–v0.3 文件中按未知字段拒绝。

### v0.5 增量字段（迭代 8，格式测试）

`schemaVersion` 可为 `"0.5"`。v0.5 文件可以使用全部 v0.4 字段，另外：

- Level `listed`（可选，布尔）：`false` 时关卡不出现在标题画面的副本列表里，仍可通过 `?level=<id>` 打开；打开时临时出现在列表末尾，但不会被记成「上次选的副本」。默认出现。
- Level `labels`（可选）：`{ device?, delivered?, status?: { perfect?, normal?, failure? } }`，替换场景对机器的叫法（`src/ui/copy.ts` 的 `SceneCopy`），每一项单独回退到场景的叫法。简化显示的无障碍名称仍属于场景。
- 两者出现在 v0.1–v0.4 文件中按未知字段拒绝。

关卡由 `src/app/levels.ts` 自动发现：`content/levels/*.json` 中的每个文件都会被加载，文件名必须等于 `id`，默认关卡排第一，其余按 ID 排序。`npm run check-level` 用同一个校验器检查任意文件。

## 固定运行接口

```ts
type GameEvent =
  | { type: 'ACT'; actionId: string; skill?: 'success' | 'fail' }
  | { type: 'HIT'; attack: HitKind } // v0.3
  // HitKind = 'paper' | 'toner' | 'pinch'（三通道，pinch 为迭代 5 的重拽夹手）
  //         | 'coins' | 'soda' | 'hop' | 'rattle' | 'topple'（开放场地，Boss #2）
  | { type: 'FIGHT_WON' } // v0.3
  | { type: 'RESTART'; phaseId?: string }; // phaseId：从该阶段开始新一局（Boss 练习），未知 ID 回到初始阶段
type Outcome = 'perfect' | 'normal' | 'failure';

interface GameState {
  phaseId: string;
  patience: number;
  patienceSpent: number;
  history: string[];
  turns: TurnRecord[]; // 实现说明：附带阶段上下文，供反馈与记录使用
  outcome: Outcome | null;
}

// patienceCost 为实际扣除值（技巧失败时为 onFail 的消耗）；skill 仅出现在技巧行动上
// 战斗回合：fight 为 'hit'（actionId 为攻击种类）或 'won'（actionId 为战斗 ID）；history 只记录行动
interface TurnRecord { phaseId: string; actionId: string; fight?: 'hit' | 'won'; patienceCost: number; patienceAfter: number; skill?: 'success' | 'fail' }
type Result<T> = { ok: true; value: T } | { ok: false; errors: ValidationIssue[] };
interface ValidationIssue { code: ValidationCode; path: string; message: string }

// 实现说明：场景清单作为参数传入，使校验不依赖 React／Three.js。
validateLevel(input: unknown, scenes: SceneCatalog): Result<LevelDefinition>;
createInitialState(level: LevelDefinition): GameState;
transition(level: LevelDefinition, state: GameState, event: GameEvent): GameState;
```

以下为首版结算设计，供实现与试玩验证：

1. 终局只接受重开；无效行动 ID 不改变状态。技巧行动缺少判定结果、或非技巧行动带有判定结果时，同样不改变状态。
2. 选择分支：技巧失败用 `onFail` 的消耗与目标，否则用行动自身的。合法行动先扣耐心，最低为 0，同时累计消耗并记录行动。
3. 耐心为 0 立即失败，优先于目标为 resolve 的成功判定。
4. 仍有耐心时，phase 目标切换阶段；resolve 目标结算成功。
5. 成功且累计消耗为 0 为完美，否则普通。
6. 重开恢复初始阶段与耐心、清空记录和结局。
7. 战斗阶段（v0.3）不接受 ACT。`HIT` 扣 1 耐心（同第 2–3 条，归零即失败）；`FIGHT_WON` 不扣耐心，按 `fight.target` 走第 4–5 条。两者在非战斗阶段和终局时都不改变状态。

## 改动边界

| 需求 | 修改位置 |
| --- | --- |
| 文案、行动、阶段、消耗和路径 | JSON，须通过协议校验 |
| 模型、配色、灯光和演出 | 场景组件与资源 |
| 新关卡（复用现有场景与战斗） | 只需 `content/levels/<id>.json`，见 [LEVELS.md](LEVELS.md) |
| 复用玩法的新 Boss | 新 JSON、新场景与注册项 |
| 新的技巧判定类型 | `SkillType`、校验、`src/ui/skills.ts` 与 `SkillChallenge`；引擎只看结果，无需改动 |
| 新的战斗或调整战斗数值 | `src/game/fights.ts`（登记即可被 JSON 引用），并在 tests/fight.test.ts 的平衡测试中验证 |
| 新的招式或技能 | `src/game/fight.ts`（模拟）、`FightArena`（显示与输入）与平衡测试；引擎只看 HIT／FIGHT_WON，无需改动 |
| 拖拽、物理碰撞等新机制 | 协议、引擎与表现层；另行设计 |

固定的是模块接口，不是永远不变的代码。不兼容协议变更须提升版本并说明迁移方式。

## 3D 与降级

- 场景读取 GameState、当前阶段 cue 和结局；不维护第二套游戏规则。
- 首版打印机由基础几何体搭建，避免依赖尚未取得的模型。
- 离线、队列、卡纸和结局映射独立演出。
- 场景额外接收 `bossHealth`（0–1，或 Boss 出现前为 null），由 Boss 回合进度推导，仅用于表现：每赢一回合盖板开得更大、纸被拉出更多、抖动更强。扣耐心时打印机抖动并向镜头射出一张纸（简化显示中为 CSS 动画）。
- 场景卸载时释放几何体、材质、纹理和动画资源（JSX 创建的对象由 React Three Fiber 释放；手动创建的材质在组件卸载时 dispose）。
- WebGL 不可用、资源失败或上下文丢失时显示简化场景，保留 DOM 行动和完整流程。
- 实现说明：React Three Fiber 卸载渲染器时会调用 `forceContextLoss()`，触发真实的 `webglcontextlost` 事件。SceneCanvas 在自身的 layout effect 清理中先移除监听器，因此主动卸载（如切换简化显示）不会被误报为渲染故障，挂载期间的真实上下文丢失仍会触发降级。
- 移动端限制像素比与特效数量，尊重减少动态效果偏好。性能预算在设备测试后确定。
- 实现说明：Three.js 位于懒加载分包，加载期间显示简化场景；减少动态效果时按需渲染（frameloop="demand"）。

## 验证

规则验证三种结局、无效行动、终局锁定、耐心下限及重开，以及技巧成功／失败分支和 v0.1 兼容。配置验证字段、引用、场景、成功路径和 v0.2 字段。浏览器验证电脑／手机流程、降级，以及用 Playwright 时钟精确控制时间的两种小游戏。视觉效果另行人工验收。
