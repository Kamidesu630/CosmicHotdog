# AI 协作编码规则（强制）

## 1. 编码与终端
- 所有脚本、配置、文档统一使用 `UTF-8` 编码（无 BOM 或有 BOM 均可）。
- PowerShell 写文件必须显式使用 `Set-Content -Encoding utf8`。
- 终端输出与查看文件时也必须使用 UTF-8，避免中文乱码。

## 2. 中文注释规范
- 注释必须使用可读简体中文，例如 `/** 摇杆节点 */`。
- 禁止提交未知编码文本、`??`、乱码占位符。
- 新增变量必须有简短中文注释，明确用途，禁止只写英文缩写。

## 3. AI 改动后自检
- 每次 AI 生成或修改后，必须检查注释可读性。
- 推荐命令：`Get-Content -Encoding utf8 <文件路径>`。
- 发现乱码必须立即按 UTF-8 重存，提交前再次复检。

## 4. 性能优先（默认策略）
- 方案默认以性能优先：对象池、事件驱动、按需更新、减少无效 `update`。
- 在功能正确与可维护前提下，优先低开销实现。

### 4.1 简单简洁，只做必要编码（强制）
- 在满足功能正确、性能与可维护要求的前提下，代码尽可能简单、直接、简洁。
- 优先沿用项目现有写法和公共方法，只做当前需求所必需的改动。
- 不增加没有实际需求的抽象、封装、防御分支或加载流程，不为假设中的未来需求提前编码。
- 能直接调用现有方法完成的功能，不额外增加包装、任务组合或等待依赖；仅在确有依赖关系时等待。

## 5. 数值参数与 `@property`
- 业务数值（速度、范围、时间、伤害、偏移等）默认使用普通私有变量。
- 默认禁止把业务数值暴露到 Inspector，避免场景覆盖导致代码改动失效。
- 仅在明确需要策划或美术高频调参时，才允许使用 `@property`。

## 6. 禁止兜底式编程（强制）
- 禁止使用 `?.`（optional chaining）访问节点或关键对象。
- 允许使用 `&&`、`||`，但不得用来掩盖结构性依赖缺失或异步时序问题。

### 6.1 节点/组件访问约束（新增）
- 禁止新增“过度防御”判断：例如获取固定节点/组件后立刻补一层 `if (!node) return`、`if (!comp) return`、`if (!node || !node.isValid) return` 这类模板化写法。
- 在已确定的 UI 结构中，主要容器通过 `this.views['容器名']` 获取，其下子节点可直接使用 `getChildByName(...).getComponent(...)`，不额外增加模板化判空。
- 节点、组件、固定配置字段默认直取直用，不为“理论上可能为空”额外补防御分支。
- 仅在“明确存在异步销毁、跨帧竞争、外部不稳定输入”的代码路径中，才允许保留必要的最小判断；禁止机械式全量兜底。

### 6.2 日志与报错边界（新增）
- “禁止静默吞错”重点指：禁止用 `?.`、滥用 `&&` / `||`、`if (!xx) return` 这类写法掩盖结构性错误（尤其是固定 UI 层级、关键对象依赖）。
- 结构性依赖缺失（如固定节点不存在、关键组件缺失）应直接暴露错误，优先让运行时报错定位，不要改成静默返回。
- 业务预期内分支（如未登录、用户取消授权、无榜单数据）默认不打 `console.warn`，按正常流程返回状态即可。
- `console.warn` 只用于“真正异常且需要排查”的场景：接口失败、状态码异常、数据协议不合法、进入不该进入的分支。
- 同一链路避免层层重复告警：能在上层统一打印一次的，不要在每个子函数重复打印。
- 若调用方已明确处理失败并给出可定位信息，下层可直接返回失败态，不强制重复打印日志。

### 6.3 防御分支最小化（新增）
- 默认尽可能减少“防御性判空后返回”的分支，避免把真实问题改写成静默失败。
- 禁止滥用 `return` 做机械式提前退出，尤其是固定结构访问后的习惯性判空返回。
- 禁止机械式新增：`if (!xx) return`、`if (!xx) return null`、`if (!xx) return false`、`if (!xx) continue`。
- 对固定结构（固定节点、固定组件、固定配置字段）优先直接使用，让异常在现场抛出并暴露调用栈。
- 仅在明确存在外部不稳定输入（网络响应、跨端能力差异、异步竞态）的路径，才允许保留最小必要判断。
- 同一层内不要叠加多层“空值兜底”分支；确需保留时，只保留离风险最近的一层。

### 6.4 UI 脚本结构与初始化约定（新增）
- 承担界面、图标、按钮等 UI 展示职责的脚本，默认继承 `BaseWindow`；纯调度器、数据标记、空间计算等非 UI 组件可直接继承 `Component`。
- `BaseWindow` UI 脚本的构造函数必须预注册通过 `views` 获取的主要容器节点：`this.views['容器名'] = null`。`BaseView` 只会填充已预注册的节点名；容器内子节点无需全部注册到 `views`。
- UI 节点按主要容器分组访问：主要容器使用 `this.views['容器名']`，对应子节点允许使用 `getChildByName(...)`，例如 `this.views['left'].getChildByName('equip_1')`；更深层子节点可沿固定层级继续获取。
- 尽可能保留预制体、场景中的现有节点名称，不为统一使用 `views` 或解决子节点重名而批量改名。子节点重名时，通过所属容器和固定层级区分。
- 直接注册到 `views` 的节点名称应在当前视图内唯一；存在重名时，优先注册其名称唯一的上级容器，再通过 `getChildByName(...)` 定位。仅在现有层级无法明确区分或业务确有需要时，才做必要的节点改名。
- UI 初始化参数统一使用单个 `data` 对象传递。参数较多或含义不直观时，定义对应的初始化数据接口，不使用多个位置参数。
- `initUI(data)` 仅负责调用 `super.initUI(data)` 与 `this.addListener(data)`，不直接承载节点缓存、状态初始化或其他业务逻辑。
- 节点缓存、事件绑定、初始展示状态及初始化业务逻辑统一放入 `private addListener(data)`；无初始化数据时使用 `private addListener()`。

## 7. TypeScript 工具链
- 项目必须保留本地 `typescript`（`devDependencies`）锁版本。
- 统一类型检查命令：`npm run typecheck`（`tsc -p tsconfig.typecheck.json --noEmit`）。
- 可选全局安装 `typescript`，但不得替代项目本地依赖。
- 非必要不写函数返回类型；优先依赖 TypeScript 自动推导，仅在公共接口、返回类型不直观或容易误解时显式标注。
- 默认禁止新增冗余 `void`：普通具体函数不写 `: void`；独立调用不写 `void 函数调用()`；不使用的参数不写 `void 参数;`。
- 必须保留语义所需的 `void`：`Promise<void>`、回调类型 `() => void`、接口或抽象方法声明等类型约束；不得机械删除。

## 8. Cocos-MCP 使用与连接（新增重点）

### 8.1 固定地址与项目配置
- 当前项目 MCP 地址固定为：`http://127.0.0.1:3000/mcp`。
- 项目级配置文件：`./.mcp.json`，必须保留：
  - `mcpServers.cocos-creator.type = "http"`
  - `mcpServers.cocos-creator.url = "http://127.0.0.1:3000/mcp"`
- 插件配置文件：`./.cocos-mcp-config.json`（当前端口 `3000`、`autoStart=true`）。

### 8.2 启动步骤（每次新会话先做）
1. 打开 Cocos Creator，确保扩展 `extensions/cocos-mcp` 已启用。
2. 在面板中启动 MCP Server（Control Panel -> Start）。
3. 验证端口监听：`3000`。

### 8.3 Codex 侧绑定步骤（避免新对话失联）
1. 查看是否已注册：
   - `codex mcp list`
2. 若未注册，执行：
   - `codex mcp add cocos-mcp --url http://127.0.0.1:3000/mcp`
3. 再次确认：
   - `codex mcp list`
   - 预期：`cocos-mcp` 为 `enabled`。

### 8.4 MCP 验活标准
- `initialize` 必须成功，且返回 `serverInfo.name = cocos-mcp-server`。
- `tools/list` 必须返回工具列表（当前应为 16 个工具）。
- 若失败，必须显式报错原因（端口占用、服务未启动、会话头缺失等），禁止静默跳过。

### 8.5 常用 MCP 方法清单
- 场景节点：`query_nodes`、`create_nodes`、`modify_nodes`
- 组件查询与修改：`query_components`、`modify_components`
- 场景操作：`operate_current_scene`
- 资源操作：`operate_assets`、`operate_prefab_assets`、`node_linked_prefabs_operations`
- 类型查询：`get_available_asset_types`、`get_available_component_types`、`get_assets_by_type`
- 工程设置：`operate_project_settings`
- 脚本文本：`operate_scripts_and_text`
- 场景执行：`execute_scene_code`
- 图片资产：`generate_image_asset`

---

执行以上规则的目标：
- 保证中文注释长期可读（无乱码）。
- 保证 AI 协作行为一致（性能优先、显式错误处理、无兜底写法）。
- 保证每次新对话都能快速恢复并使用 Cocos-MCP 能力。
