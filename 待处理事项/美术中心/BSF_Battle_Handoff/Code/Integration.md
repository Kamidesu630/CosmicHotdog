# 战斗 HUD 接入 · Cocos Creator 3.8

将 `BattleState.ts` 放入项目脚本目录。每场战斗创建一个实例。模块只管理交互状态，实际节点、音频、震动、自动控制、背包与两种退出流程由项目接管。

```ts
import { BattleState } from './BattleState';

// 在已有控制器中创建。下列 this 方法替换为项目接口。
const hud = new BattleState({
    render: v => this.refreshHUD(v),
    setHudPaused: on => this.setPauseReason('HUD', on),
    openBag: closed => this.showBattleBag(closed),
    abandon: cancelled => this.requestAbandon(cancelled),
    saveAndExit: cancelled => this.requestSaveAndExit(cancelled),
});
```

构造时会立即调用 `render(v)`，使用传入的快照刷新。默认音效、音乐、震动开，摇杆手动，技能靠右，自动移动、自动技能关，12 格收起。已有设置可通过构造函数第二参数 `{ initial: { music: false } }` 传入。摇杆与自动移动默认双向联动，初始化冲突时以摇杆为准。设 `linkJoystickToAutoMove: false` 即可独立控制。自动技能始终单独切换。

| 按钮 | 绑定方法 |
| --- | --- |
| 暂停、关闭设置 | `openPause()`、`closePause()` |
| 设置的五行 | `toggleSetting(key)`，依次传 `sound`、`music`、`vibration`、`joystick`、`skillSide` |
| 自动移动、自动技能 | `toggleAutoMove()`、`toggleAutoSkill()` |
| 12 格展开与收起 | `toggleSlots()`，用 `v.slotsExpanded` 切换容器，格子数量取 `BattleState.SLOT_COUNT` |
| 局内背包 | `openBag()`。背包关闭或打开失败时调用 `closed()` |
| 放弃 | `requestExit('abandon')`，确认按钮绑定 `confirmExit('abandon')` |
| 保存并退出 | `requestExit('saveAndExit')`，确认按钮绑定 `confirmExit('saveAndExit')` |
| 取消确认 | `cancelExit()` 返回暂停设置 |

- 仅移动三个技能节点。用 `BattleState.skillXs(v.skillSide, [x1, x2, x3], centerX)` 得到三个局部 X。始终传右侧原始值，中心锚点的父节点可省略 `centerX`。保留 Y、图标方向和其他按钮位置。
- `v.overlay` 为 `none` 时接受局内控制。`pause` 显示设置，`confirmExit` 根据 `v.exitIntent` 显示对应确认文案，`leaving` 锁定操作，`bag` 交给项目背包。用全屏遮罩和 BlockInputEvents 阻止穿透。按钮只绑定一次点击事件，确认与原退出按钮错开位置。
- 只暂停战斗模拟和战斗输入，保持 UI 可用。暂停、确认和退出等待之间切换不会短暂恢复。背包打开时也申请暂停。用独立的 HUD 暂停来源，避免覆盖剧情等其他暂停。
- 两种退出各有独立回调。取消或失败时调用 `cancelled()` 回到暂停设置，异步异常也由项目捕获并执行该回调。成功后由项目处理场景切换，在宿主销毁时调用 `hud.dispose()` 归还 HUD 暂停并忽略迟到回调。模块不读写存档或执行结算。
