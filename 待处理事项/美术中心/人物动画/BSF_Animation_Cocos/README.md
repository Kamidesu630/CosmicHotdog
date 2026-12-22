# 生化特工队 · Creator 3.8 序列帧接入

`BSFSequence.ts` 播放独立 PNG。每个角色预载一套身体和前景手帧，两个角色共用同一份武器目录。无需安装 Spine。组件负责显示和切帧，角色移动、碰撞和状态机由项目控制。

## 1. 复制文件

将 `BSFSequence.ts` 复制到项目 `assets/scripts/`，将交付包里的 `Airborne`、`Marine`、`Weapons` 三个目录复制到 `assets/resources/BSF_Animation/`。保留大小写及两位数帧号。

```text
assets/
├── scripts/BSFSequence.ts
└── resources/BSF_Animation/
    ├── Airborne/
    │   ├── WeaponAnchors.json
    │   ├── Idle/
    │   │   ├── Body/00.png …
    │   │   └── Hand/00.png …
    │   ├── Run/…
    │   └── Death/…
    ├── Marine/…
    └── Weapons/
        ├── rifle_1.png
        └── …
```

1. 在 Creator 中批量设置 PNG 为 **sprite-frame** 类型，保留原始画布和透明边距。将裁切类型设为 None，首次验证时关闭图集旋转与额外缩放。JSON 保持默认导入。资源路径由组件补全，PNG 使用 `/spriteFrame` 子资源名。
2. 在 Canvas 下创建空节点，将它的坐标放在角色脚底。添加 `BSFSequence` 组件。确保节点所在层对 UI 相机可见，避免外层 Mask 裁掉伸出角色画布的装备。
3. 在检查器中将 `hero` 设为 `Airborne` 或 `Marine`，将 `initialWeapon` 设为 `rifle_1` 或其他文件名，空字符串会空手出场。勾选 `faceLeft` 可向左出场。角色配置在节点首次激活时读取，每名角色使用独立节点或预制体。
4. 预览场景。初始动作是 `Idle`。统一缩放宿主节点即可调整显示大小。例如以可见高 448 为参考，缩放设为 `100 / 448` 约可得到 100 个设计单位。实际屏幕像素还受 Canvas 适配和设备分辨率影响。

## 2. 接入逻辑

以下片段放在已有控制器中。假设它与 `BSFSequence` 挂在同一节点且脚本位于同一目录。

```ts
import { BSFSequence } from './BSFSequence';

// 在控制器的异步方法内调用
const actor = this.node.getComponent(BSFSequence)!;
actor.play('Run');
actor.setFacingLeft(true);
const applied = await actor.equip('submachine_gun_3');
if (applied) console.log('装备已更新');
```

| 需求 | 调用或事件 |
| --- | --- |
| 待机、奔跑 | `actor.play('Idle')`、`actor.play('Run')`。反复调用同一动作会继续播放 |
| 倒地并停帧 | `actor.play('Death')`。最后一帧显示满一个帧间隔后发出一次 `bsf-finished`，参数为 `'Death'`，保留尾帧 |
| 重播、复活 | `actor.play('Death', true)` 重新倒地。复活时调用 `actor.play('Idle', true)` |
| 向右、向左 | `actor.setFacingLeft(false)`、`actor.setFacingLeft(true)` |
| 空手 | `await actor.equip('')` |
| 读取播放状态 | `actor.ready`、`actor.currentAction`、`actor.currentFrame`。帧号从 0 开始 |
| 初始化 | 在宿主节点监听 `bsf-ready` 和 `bsf-error`。若组件已完成加载，可直接读取 `actor.ready` |

武器 ID 由 `shotgun`、`rifle`、`submachine_gun`、`machine_gun`、`sniper_rifle` 与 `_1` 到 `_5` 组成，共 25 个。首次装备会异步加载，加载期间原图保持显示。快速连点时只有最后一项生效，过时请求返回 `false`。无效 ID 和加载失败会抛出异常，业务层可使用 `try/catch` 记录错误。建议在 `bsf-ready` 后进行动态换装。若要在激活前指定初始装备，可直接设置 `initialWeapon`。

## 3. 对齐规则

动态子树 `BSFVisual` 的子节点按 **Body → Weapon → Hand** 排列。身体原画含双手。前景手层覆盖在装备上，空手或该帧 `visible` 为 false 时同时隐藏装备和手部覆片。镜像时只翻转 `BSFVisual`，宿主节点的缩放、坐标与其他子节点保持不变。

| 图层 | 画布 | 左上原点参考点 | UITransform 锚点 |
| --- | --- | --- | --- |
| Body、Hand | 512 × 512 | (256, 480) | (0.5, 0.0625) |
| Weapon | 640 × 256 | (208, 160) | (0.325, 0.375) |

`WeaponAnchors.json` 的每个动作包含 `fps`、`loop`、`frames`。每帧读取 `x`、`y`、`rotation`、`visible`，左上为原点，角度按顺时针计。局部位置为 `(x - 256, 480 - y)`，节点角度为 `-rotation`。例如挂点 (274, 303) 对应局部位置 (18, 177)。请勿再减一次武器参考点。两个角色各有自己的逐帧坐标。

## 4. 性能与现场验收

- 组件首次加载本角色所有动作，以内存换取切动作时的连续显示。32 帧 × 两层 × 512² × 4 字节约为 64 MiB，单件武器约 0.625 MiB。该值按未压缩 RGBA8 原尺寸估算，不含 mipmap、解码缓存和动态图集。相同资源路径由 Creator 缓存复用。
- 本组件保留本次已访问的武器资源，销毁时对持有的 SpriteFrame 成对调用 `decRef()`。仅关闭节点会保留缓存。低内存平台可按角色分包或按动作分批加载，先测实际驻留量。
- 首次接入只导入上列目录。预览图、源图和另外的整张序列帧图集无需重复放入 resources。
- 在目标 Web 和原生构建中分别实测两人换装、左右翻转、快速切换、空手、死亡尾帧和复活。检查手部遮挡、边缘透明、层级、加载耗时和绘制调用。若出现资源找不到，优先检查目录大小写与 PNG 导入类型。

## 验证范围

已通过 TypeScript 5.4.5 与 `@cocos/creator-types` 3.8.8 官方声明的严格类型检查。模拟环境读取了两份实际 WeaponAnchors.json，核对了 128 张角色分层帧及 25 张武器图的路径和 PNG 尺寸，并覆盖两名角色的切帧、镜像、连续换装、空手、死亡停帧及资源引用计数。模拟环境与 Creator 渲染器独立，尚未在 Creator 编辑器、Web 构建或真机中运行。
