# 腾讯广告 IAA 微信小游戏埋点上报清单

> 统计范围：当前项目中已经实际执行的腾讯广告行为上报代码。  
> 整理日期：2026-09-02。  
> 统一出口：`assets/script/framework/manager/sdkMgr.ts` 的 `track()`，仅在小游戏 SDK 已初始化时调用 `sdk.track(eventName, params)`。

## 上报事件与触发条件

| 事件 | 上报位置 | 触发条件 | 上报参数 / 说明 |
| --- | --- | --- | --- |
| `LEVEL_ENTER` | `assets/script/game/gameView.ts`，`enterCurrentBattle()` | 关卡地图初始化完成（`mapInitScript.waitUntilReady()`）后，每次进入战斗流程上报一次。 | `level_id`：当前地图 ID；`enter_level_id`：进入时的关卡进度；同时将本局完整观看激励广告次数清零。 |
| `LEVEL_LOSE` | `assets/script/game/gameView.ts`，`onGameOver()` | 战斗失败时，在失败 UI 清理前上报。 | `level_id`、`duration`、`enter_level_id`、`coin_amount`、`ad_cnt`。 |
| `LEVEL_PASS` | `assets/script/game/gameView.ts`，`onGameVictory()` | 战斗胜利时，在结算流程前上报。 | 同关卡结果参数；`enter_level_id` 固定为 `1`。 |
| `LEVEL_EXIT` | `assets/script/game/window/settingWindow.ts`，局内设置窗口的“返回主页 / 放弃”按钮 | 玩家在局内设置窗口主动放弃本局，且在清除关卡存档前上报。 | 同关卡结果参数。重试、保存后退出均不会上报 `LEVEL_EXIT`。 |
| `TUTORIAL_START` | `assets/script/game/gameView.ts`，`startNormalGame()` | 当前为第一关的新手用户，且新手教程窗口成功打开；`hasReportedTutorialStart` 为否。上报后立即持久化该标记，未通关退出再进入不会重复上报。 | 无业务参数。 |
| `TUTORIAL_FINISH` | `assets/script/game/gameView.ts`，`onGameVictory()` | 新手用户首次通关第一关，且 `hasCompletedTutorial` 为否。上报后持久化教程完成标记。 | 无业务参数。 |
| `AD_PLACEMENT_SHOW` | 见下方“激励广告展示位置” | 对应广告入口已展示给玩家时上报。 | `ad_placement_name`：广告位枚举值。 |
| `AD_CLICK` | `assets/script/framework/manager/sdkMgr.ts`，`playRewardedVideo()` | 任一已接入广告入口被点击，且准备调用小游戏激励视频 SDK 前上报。GM 无广告模式不播放广告，也不会上报。 | `ad_placement_name`。 |
| `AD_VIDEO_FINISH` | `assets/script/framework/manager/sdkMgr.ts`，激励视频回调 | SDK 回调为关闭且完整观看（`res.state === 'close' && res.isEnded`）时上报。中途关闭不报。 | `ad_placement_name`；若仍在战斗流程，本局 `ad_cnt` 加一。 |

## 激励广告展示位置

| 广告位 | 枚举值 | 展示上报位置及条件 | 点击播放位置 |
| --- | ---: | --- | --- |
| 复活 | `REVIVE = 1` | `overWindow.ts` 的 `refreshReviveButtonState()`：失败原因是英雄死亡，复活按钮展示。 | `overWindow.ts`：点击看广告复活。 |
| 金币 | `GOLD = 4` | `victoryWindow.ts` 的 `initUI()`：胜利结算窗口初始化并展示双倍金币入口。 | `victoryWindow.ts`：点击双倍奖励；`rewardAdPopUpWindow.ts`：金币奖励弹窗点击三倍领取。 |
| 加时 | `ADD_TIME = 5` | `overWindow.ts` 的 `refreshReviveButtonState()`：失败原因是倒计时结束，加时按钮展示。 | `overWindow.ts`：点击看广告加时 30 秒。 |
| 多倍领取 / 全领 | `MULTIPLIER_RECEIVE = 10` | `entrySelectWindow.ts`：词条候选卡片全部展示并允许选择时。 | `entrySelectWindow.ts`：点击一键全领。 |
| 刷新 | `REFRESH = 25` | `entrySelectWindow.ts`：免费刷新次数已为 0，广告刷新入口展示。 | `entrySelectWindow.ts`：免费次数耗尽后点击刷新。 |
| 彩色词条单选 | `OTHER = 68` | `entrySelectWindow.ts`：词条窗口为彩色词条模式，候选卡片展示完成时。 | `entrySelectWindow.ts`：首次选择彩色词条时播放广告。 |
| 体力奖励 | `OTHER = 68` | 当前奖励弹窗没有单独的 `AD_PLACEMENT_SHOW` 上报。 | `rewardAdPopUpWindow.ts`：体力奖励弹窗点击三倍领取。 |

说明：`LEVEL = 3` 枚举已保留，但商店“金币不足看广告直升等级”的旧逻辑目前整体处于注释状态，因此当前没有实际的展示、点击或完成上报。

## 关卡进度与结果字段

| 字段 | 取值规则 |
| --- | --- |
| `level_id` | 当前战斗地图 ID（`app.combatData.mapId`）。 |
| `enter_level_id` | 取当前波次在该关卡全部配置波次中的进度。波次配置键按数字升序统计；Boss 波同样计入总波次数。尚未进入任何波次时为 `0`，通关事件固定为 `1`，其余结果保留两位小数。示例：5 波普通怪加 1 波 Boss 共 6 波，Boss 波进行中为 `5 / 6 = 0.83`。 |
| `duration` | 本局已战斗秒数，取非负整数（`app.commonModel.battleElapsedSecond`）。 |
| `coin_amount` | 当前持有金币加本局战斗获得金币：`app.userModel.gold + app.combatData.battleGoldGain`。 |
| `ad_cnt` | 自本次 `LEVEL_ENTER` 起，在战斗流程内完整观看的激励视频次数；广告未完整观看、结算页广告及非战斗期间广告不计入。 |

当前波次由 `assets/script/game/battle/systems/spawn/enemySpawnSystems.ts` 在恢复存档波次、常规波次开始、Boss 波次开始时写入 `app.combatData.currentBattleWave`，战斗运行状态重置时清零。

## SDK 自动行为

微信 `HgSdk` 已在 `build-templates/wechatgame/HgSdk.js` 中集成。SDK 初始化后会自行处理应用启动与加载完成等自动行为；项目业务层未重复手动上报这类事件，以避免重复计数。

## 暂未接入的文档项

| 文档事件 / 字段 | 当前状态 | 原因或待确认信息 |
| --- | --- | --- |
| `REGISTER`、`RE_ACTIVE` | 未接入 | 需要服务端或 SDK 可判定的注册、回流身份口径。 |
| `SHARE` | 未接入 | 项目已有分享能力，但尚未在分享成功回调中调用腾讯广告事件。 |
| `ADD_TO_WISHLIST`、`SUBSCRIBE` | 未接入 | 当前未找到对应的玩家操作入口。 |
| `AD_IMPRESSION` | 未接入 | 当前接入的是激励视频，未找到可对应的非激励广告展示位。 |
| 首页、签到、礼包、排行榜等外围事件 | 未接入 | 需要先确认产品是否要求以及对应 UI 的有效触发口径。 |
| 关卡的章节、模式、道具、体力、等级等扩展字段 | 未接入 | 当前关卡事件只传已确认且有稳定来源的字段，避免编造业务口径。 |

