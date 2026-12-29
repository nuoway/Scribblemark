# Scribblemark v0.2 技术拆解

## 1. 目标

v0.2 要把当前“可编辑 Markdown 的桌面原型”重构为“命令驱动的桌面写作工作台”，交付四类能力：

1. 原生应用菜单与统一命令系统。
2. 完整文件生命周期和安全的本地文件操作。
3. 文件/大纲/文档/搜索四类导航，以及源码/专注/打字机视图。
4. 可发现的 Markdown 格式、段落、查找替换、导出、主题和帮助能力。

不在 v0.2 实现：多窗口、全文索引、DOCX/EPUB、Pandoc、版本历史、插件系统。

图片资产作为 `v0.2.2` 独立切片，先验证文件导入、相对路径和协议边界；`v0.2.3` 完成粘贴/拖入、图片操作、缺失恢复和文件迁移路径重写；公式、提示框、目录与图片排版进入 `v0.2.4`。相关命令和菜单 ID 保留在《菜单与快捷键清单》中，未实现前不渲染为不可用入口。

## 2. 当前基线

现有工程已经具备：

- Tauri 2.12、React 18、TypeScript、Vite 6。
- TipTap 3 + `@tiptap/markdown` 直接编辑。
- Zustand 工作区和偏好状态。
- Rust 工作区路径校验、原子保存、新建文件。
- Tauri 原生文件/文件夹选择和原生打印。
- 浏览器 localStorage 适配器。
- 中英文、深浅主题、自定义 CSS、命令面板、HTML 导出。

当前主要结构问题：

- `App.tsx` 同时承担布局、快捷键、命令定义、导出和弹窗编排。
- 顶栏、命令面板和键盘事件分别维护动作，新增菜单后会形成三套入口。
- 工作区状态只有单文档模型，没有 UI 面板状态和多文档抽象。
- 无原生菜单声明层，无菜单状态同步。
- 无单元测试基础设施。

## 3. 目标模块结构

### 3.1 v0.2 依赖与懒加载

当前生产 JS bundle 约 723KB（gzip 约 231KB），主要来自 TipTap、ProseMirror 和 Markdown 序列化。v0.2 核心新增依赖和加载策略如下：

| 依赖 | 交付切片 | 用途 | 加载策略 | 预期影响 |
| --- | --- | --- | --- | --- |
| `@codemirror/state`、`@codemirror/view`、`@codemirror/commands`、`@codemirror/lang-markdown` | v0.2 | 源码模式 | `import()` 懒加载独立 chunk | 首屏无影响；预计源码 chunk 80–130KB，gzip 25–40KB |
| 自研 `FocusDecoration` / `Typewriter` / `FindReplace` | v0.2 | 写作模式与查找替换 | 随主 chunk | 小体积；插件本身不做重量级解析 |
| `@tiptap/extension-task-list` / `@tiptap/extension-task-item` | v0.2 | 任务列表 | 随主 chunk | 小体积 |
| `katex` | v0.2.4 | 公式渲染 | 公式块首次出现时动态加载；CSS 按需注入 | 主 chunk 不增加；公式 chunk 约 280–340KB，gzip 75–95KB |
| 自研 `Callout` / `TableOfContents` | v0.2.4 | 提示框与目录 | 随主 chunk | 小体积 |
| 图片处理命令 | v0.2.2 | 复制、校验、受限读取 | Rust 命令；前端复用现有 TipTap Image 节点与轻量路径模块 | 前端无第三方依赖 |
| 图片工作流 | v0.2.3 | 粘贴/拖入、右键操作、缺失节点、路径重写 | React NodeView + 原始字节 IPC + 系统剪贴板 API | 前端无新增依赖 |

v0.2 构建预算：

| Chunk | 预算 |
| --- | --- |
| 首屏 JS（gzip） | ≤ 280KB |
| 源码模式 JS（gzip） | ≤ 45KB |
| 公式 JS + CSS（gzip，v0.2.4） | ≤ 120KB |
| CSS（gzip） | ≤ 30KB |

实施要求：

- 源码模式和公式组件必须通过 `React.lazy` 或动态 `import()` 引入，不能静态打进首屏。
- `katex` 不进入应用启动路径，只在公式节点实际渲染时加载。
- Vite 构建后输出 chunk manifest，用于检查依赖是否进入错误 chunk。
- 超过构建预算时优先回收后续排版增强，而不是关闭源码模式懒加载。

```text
desktop/src/
  app/
    AppShell.tsx
    AppProviders.tsx
  commands/
    types.ts
    registry.ts
    context.ts
    appCommands.ts
    fileCommands.ts
    editCommands.ts
    paragraphCommands.ts
    formatCommands.ts
    viewCommands.ts
    themeCommands.ts
    helpCommands.ts
    shortcutRouter.ts
    nativeMenuBridge.ts
  menu/
    menuSpec.ts
    browserMenuBar.tsx
  features/
    editor/
      MarkdownEditor.tsx
      extensions/
      source-mode/
      find-replace/
      word-count/
    files/
      FileTree.tsx
      DocumentList.tsx
      FileProperties.tsx
      ExportCenter.tsx
    search/
      SearchSidebar.tsx
    settings/
      SettingsDialog.tsx
      ThemeGallery.tsx
    help/
      HelpDialog.tsx
  platform/
    types.ts
    desktop.ts
    browser.ts
    menu.ts
    window.ts
  stores/
    useWorkspaceStore.ts
    usePreferencesStore.ts
    useUiStore.ts
  styles/
    themes/
```

```text
desktop/src-tauri/src/
  lib.rs
  commands/
    mod.rs
    workspace.rs
    file_operations.rs
    menu.rs
    window.rs
    config.rs
```

原则：Rust 负责文件系统、系统菜单、系统窗口和平台能力；React 负责命令语义、编辑器状态和 UI。

## 4. 命令系统

### 4.1 命令描述

```ts
export type CommandId =
  | "file.new"
  | "file.open"
  | "file.save"
  | "view.sourceMode"
  | "format.bold"
  | string;

export interface CommandDescriptor {
  id: CommandId;
  category: "file" | "edit" | "paragraph" | "format" | "view" | "theme" | "help";
  label: Record<Language, string>;
  keywords: Record<Language, string[]>;
  shortcut?: ShortcutSpec;
  icon?: IconName;
  isEnabled(ctx: CommandContext): boolean;
  isChecked?(ctx: CommandContext): boolean;
  run(ctx: CommandContext): Promise<void> | void;
}
```

命令 ID 是稳定协议：

- 原生菜单菜单项 ID 使用同一字符串。
- 命令面板索引使用同一字符串。
- 快捷键分发使用同一字符串。
- 测试和埋点使用同一字符串。

### 4.2 命令上下文

```ts
interface CommandContext {
  workspace: WorkspaceApi;
  editor: EditorCommandApi;
  dialogs: DialogApi;
  preferences: PreferencesApi;
  platform: PlatformAdapter;
  ui: UiApi;
}
```

上下文通过 getter 构建，避免命令注册时捕获旧状态。

### 4.3 执行管线

```text
Menu / Shortcut / Palette / Topbar
  ↓
CommandDispatcher.execute(id)
  ↓
isEnabled 检查
  ↓
防重入锁
  ↓
Command.run(context)
  ↓
toast / dialog / state update
```

要求：

- 执行中命令按 ID 加锁，禁止重复触发。
- 未捕获异常统一转为可本地化的错误 toast。
- 带确认动作只从 dispatcher 进入，避免绕过确认。
- 命令执行完成后同步菜单 enabled/checked 状态。

### 4.4 快捷键与原生菜单

采用“原生菜单事件 + 前端 ShortcutRouter”双入口、单一命令分发器的路径：

- 桌面端：菜单项继续声明 accelerator；点击菜单进入原生菜单事件，键盘按键优先由前端 `ShortcutRouter` 分发。
- 两个入口最终都调用同一个命令 ID，并通过时间戳去重，避免 accelerator 与 router 同时触发时执行两次。
- 浏览器端：`ShortcutRouter` 监听 keydown，将组合键映射到命令 ID。
- TipTap 中与菜单重复的内置快捷键关闭，例如加粗、斜体、保存等，避免双重执行。
- 编辑器内部 Tab/Shift+Tab 等不具备菜单意义的局部按键继续由 ProseMirror keymap 处理。
- 对话框打开时由 `KeyboardScope` 禁用编辑器快捷键。

### 4.5 Accelerator 降级路径

Tauri 2 的菜单 API 在 macOS、Windows 和 Linux 的 accelerator 行为存在平台差异。为避免真实平台快捷键失效，v0.2 采用可配置执行器：

```ts
type ShortcutMode = "native-first" | "router-first" | "router-only";
```

执行规则：

| 平台 | 默认模式 | 说明 |
| --- | --- | --- |
| macOS | `router-first` | 原生菜单作为入口展示；键盘由 `ShortcutRouter` 分发，降低系统保留键和菜单 accelerator 差异风险 |
| Windows / Linux | `router-first` | 菜单项显示快捷键；键盘由统一 router 处理 |
| 浏览器演示 | `router-only` | 与桌面回归共享同一映射表 |
| 调试模式 | `router-only` | 用于定位“快捷键无响应”或“双触发”问题 |

防双触发规则：

1. `ShortcutRouter` 处理键后记录 `lastCommandId + timestamp`。
2. 80ms 内来自不同入口的同名命令被判定为重复触发并丢弃。
3. 原生菜单事件执行时记录相同标记，用于反向去重。
4. 如果未来切换为 `native-first`，以命令 ID + 时间戳去重作为统一闸门。

验证矩阵：

| 用例 | 验证结果 |
| --- | --- |
| 菜单点击 | 只执行一次 |
| 快捷键按下 | 只执行一次，事件源为 router |
| 菜单 accelerator 与 router 同时触发 | 80ms 内同名事件去重 |
| 中文输入法组合键 | 可打印字符不拦截，全局命令不误触 |
| 对话框打开 | 编辑器快捷键禁用，Esc/Enter 正常 |
| 快捷键无效 | 事件日志显示命令 ID、事件源和时间戳 |

风险验证：

- 自动化验证 `⌘B` 只切换一次格式。
- 自动化验证 `⌘Z` 不被菜单和编辑器重复撤销。
- 在 macOS 与 Windows 各做一轮真实按键回归。

## 5. 原生菜单桥

### 5.1 菜单规格

前端持有唯一菜单树：

```ts
interface MenuItemSpec {
  id: string;
  label: string;
  accelerator?: string;
  kind: "normal" | "separator" | "checkbox" | "radio" | "submenu";
  enabled?: boolean;
  checked?: boolean;
  children?: MenuItemSpec[];
}
```

启动流程：

```text
React 初始化
  → 读取语言和菜单状态
  → configure_app_menu(MenuItemSpec[])
  → Rust 构建原生菜单
  → 点击菜单项 emit("native-menu-command", { id })
  → 前端 CommandDispatcher.execute(id)
```

### 5.2 动态状态

- 语言、文档状态、保存状态、视图模式和主题变化时，前端重新生成菜单规格并整棵重建原生菜单。
- 当前实现优先保证状态一致性；菜单差量更新作为后续性能优化项，不改变菜单 ID 协议。

### 5.3 平台差异

| 平台 | 菜单实现 |
| --- | --- |
| macOS | App 菜单 + 系统菜单栏；设置和关于使用系统约定位置 |
| Windows | 窗口菜单栏；设置和退出放文件菜单 |
| Linux | 窗口菜单栏；行为与 Windows 接近 |
| 浏览器演示 | 渲染轻量菜单按钮，读同一份 MenuItemSpec |

## 6. 状态模型

### 6.1 工作区状态

扩展现有 `useWorkspaceStore`：

```ts
interface WorkspaceState {
  rootPath: string | null;
  rootName: string;
  mode: "folder" | "single-file" | "browser-demo";
  files: FileEntry[];
  activePath: string | null;
  activeName: string;
  content: string;
  savedContent: string;
  saveState: SaveState;
  loading: boolean;
  error: string | null;
}
```

新增动作：

- `saveAs`
- `moveActiveFile`
- `trashActiveFile`
- `revealActiveFile`
- `openProperties`
- `refreshAfterFileMutation`
- `openRecent`

### 6.2 UI 状态

新增 `useUiStore`：

```ts
interface UiState {
  sidebarPanel: "files" | "outline" | "documents" | "search";
  sidebarVisible: boolean;
  sidebarWidth: number;
  sourceMode: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  statusBarVisible: boolean;
  zoom: number;
  overlay:
    | null
    | "quick-open"
    | "command-palette"
    | "find-replace"
    | "word-count"
    | "export"
    | "settings"
    | "help"
    | "file-properties";
}
```

### 6.3 偏好状态

扩展 `usePreferencesStore`：

```ts
interface PreferencesState {
  themeId: ThemeId;
  language: Language;
  customCss: string;
  spellcheck: boolean;
  smartPunctuation: boolean;
  zoom: number;
  recentFiles: RecentFile[];
  recentWorkspaces: RecentWorkspace[];
}
```

迁移规则：

- 现有 `theme: "dark"` 映射到 `graphite`。
- 现有 `theme: "light"` 映射到 `paper`。
- 现有 `sidebarTab: "files" | "outline"` 直接保留。
- 最近文件与最近工作区使用 localStorage，键为 `scribblemark.recent-files` 和 `scribblemark.recent-workspaces`；当前实现不依赖 `recent.json`。
- 新字段缺省时写入默认值，不阻塞启动。

## 7. 文件系统能力

### 7.1 新增 Rust 命令

```text
open_workspace(root_path)
open_single_file(file_path)
refresh_workspace()
existing_paths(paths)
read_workspace_file(path)
save_workspace_file(path, content, expected_content)
save_workspace_file_as(path, target_path)
move_workspace_file(path, target_directory)
trash_workspace_file(path)
reveal_workspace_file(path)
workspace_file_properties(path)
```

### 7.2 安全规则

- 所有既有文件先 canonicalize，再做工作区边界判断。
- 移动目标目录必须 canonicalize 且位于当前工作区内。
- 废弃“用户输入路径直接拼接”；路径只能来自系统对话框或已验证的工作区快照。
- 删除必须走系统废纸篓，Rust 侧禁止直接 `remove_file` 当前文档。
- 自动保存和手动保存都携带上次读入的 `expectedContent`。Rust 在原子写入前读取磁盘内容并比较：不一致时返回 `externalModified`，文件不存在时返回 `externalDeleted`，不会先覆盖再提示。
- 工作区使用 `notify` 原生递归监听；Rust 侧 300ms 防抖，前端 320ms 合并刷新。事件只接受当前工作区根路径。
- 文件无本地未保存修改时，外部变化静默重载；本地存在未保存修改时进入冲突状态。
- 冲突未解决前阻止保存、切换文件、关闭窗口和退出。状态栏保留“磁盘已更改”入口。
- 只读文件、目录冲突和跨卷移动返回结构化错误码。

### 7.3 另存为语义

- 目标位于当前工作区：保存后更新 activePath 并刷新文件树。
- 目标位于工作区外：用户通过原生保存对话框显式授权；保存后切换到以目标父目录为根的单文件模式。
- 目标已存在：使用系统覆盖确认，确认后才允许写入。
- 不允许把另存为变成静默覆盖。

### 7.4 删除与移动后的 UI

- 删除成功后刷新快照，优先选中原文件相邻项，否则选择第一项。
- 移动成功后更新路径、相对路径、最近文件记录和文件树位置。
- 任何失败保留当前编辑内容，不清空 activePath。

### 7.5 最近文件

- 存储于 WebView 的 localStorage；键为 `scribblemark.recent-files` 和 `scribblemark.recent-workspaces`。
- 最近文件记录：绝对路径、显示名、相对路径、工作区名、工作区路径、最近打开时间。
- 最近工作区记录：绝对路径、显示名、最近打开时间。
- 旧最近文件记录缺少 `rootPath` 时，用父目录补齐并按绝对路径去重。
- 原生菜单在“快速打开”之后生成“最近文件”和“最近工作区”子菜单；空列表显示禁用占位项。
- 菜单重建前通过 `existing_paths(paths)` 批量校验；已删除或已移动的记录自动移除。
- 最多 20 个最近文件、10 个最近工作区。
- 不记录文档正文或标题。

### 7.6 外部变更与冲突

状态机：

| 场景 | 行为 |
| --- | --- |
| 无本地未保存修改，磁盘内容变化 | 静默应用磁盘内容 |
| 有本地未保存修改，磁盘内容变化 | 打开冲突对话框，保留两侧内容 |
| 自动保存前发现磁盘变化 | 取消写入，打开冲突对话框 |
| 文件被外部移动或删除 | 保留内存文本，提供关闭文件或另存为 |
| 选择从磁盘重新载入 | 覆盖编辑器当前内容并恢复已保存状态 |
| 选择保留我的版本 | 用户明确确认后强制写入本地内容 |
| 选择另存为 | 通过原生保存对话框写入新路径，并切换 activePath |

冲突对话框正文、按钮、状态栏标记均接入中英文 copy。外部删除时不允许直接保存回已不存在的源路径；另存为通过 `validate_save_source` 允许源文件已不存在，但仍限制目标路径合法。

## 8. 导航与侧边栏

### 8.1 四种面板

| 面板 | 数据源 | v0.2 行为 |
| --- | --- | --- |
| 文件 | workspace snapshot | 文件树、当前项定位、新建 |
| 大纲 | 当前 Markdown 标题 | 点击滚动到标题 |
| 文档 | workspace snapshot | 平铺列表，按相对路径排序 |
| 搜索 | 文件/路径匹配 | 文件名和路径搜索，不读正文 |

### 8.2 搜索

v0.2：

- 输入防抖 120ms。
- 对 `name` 和 `relativePath` 做大小写不敏感模糊匹配。
- 支持键盘上下选择、Enter 打开。
- 结果数量上限 100。

v0.3 再增加：

- Rust 内容扫描。
- 命中行和上下文片段。
- 取消令牌与结果分组。
- SQLite FTS5 索引。

### 8.3 侧边栏状态

- 宽度 200–420px，默认 240px。
- 折叠后保留宽度。
- 面板切换保留各自滚动位置。
- 当前文件变化时，文件树只做 reveal，不强制关闭其他面板。

## 9. 编辑器能力

### 9.1 TipTap 扩展清单

现有：

- StarterKit
- TableKit
- Image
- Placeholder
- Markdown

v0.2 新增：

- Underline
- TaskList
- TaskItem
- Callout 自定义节点
- MathBlock 自定义节点
- TableOfContents 自定义节点或静态目录节点
- FocusDecoration 插件
- Typewriter 插件
- FindReplace 插件

### 9.2 序列化兼容

| 能力 | Markdown 表示 |
| --- | --- |
| 加粗/斜体/删除线 | 标准 Markdown |
| 下划线 | `<u>…</u>` |
| 行内代码 | 反引号 |
| 任务列表 | `- [ ]` / `- [x]` |
| 公式块 | `$$ … $$` |
| 提示框 | GFM 风格 `> [!NOTE]` 等 |
| 目录 | 独立 `[TOC]` 块 |
| 表格 | GFM 表格 |
| 图片 | 相对路径 Markdown 图片 |

原则：不引入 Scribblemark 专属不可读二进制块。无法标准表达的格式使用内联 HTML，并在保存后回归解析。

### 9.3 源码模式

新增 CodeMirror 6：

- `@codemirror/state`
- `@codemirror/view`
- `@codemirror/commands`
- `@codemirror/lang-markdown`
- 懒加载为独立 chunk

切换流程：

```text
TipTap → getMarkdown() → workspace.content → CodeMirror
CodeMirror 输入 → workspace.updateContent()
切回 TipTap → setContent(content, contentType: "markdown")
```

v0.2 保证内容、撤销历史和自动保存不丢失；不承诺跨模式精确光标像素位置。切回时优先定位到同一标题或相同文本位置。

### 9.4 专注模式

- ProseMirror Decoration 给当前块添加 `is-focus-block` 类。
- CSS 降低其他块透明度。
- 监听 selection 和 doc change，rAF 节流更新。
- 不修改文档内容和撤销栈。

### 9.5 打字机模式

- 监听 transaction 和 selection。
- 输入后测量光标 `coordsAtPos`。
- 将光标位置平滑滚动到编辑区中部 48%–52% 区间。
- 用户主动滚动后暂停 2 秒，避免抢夺滚动控制。

### 9.6 查找替换

- Finding 插件保存 query、options 和 match ranges。
- Decoration 高亮全部命中，当前命中使用独立样式。
- 替换使用一个 ProseMirror transaction，确保一次撤销。
- 支持大小写、全词、正则编译错误提示。

### 9.7 字数统计

统计源使用当前 Markdown 原文：

- 中英文字数：复用现有 CJK 规则。
- 字符数：含空格、不含空格。
- 行数、段落数。
- 选区字数。
- 阅读时长：中文 400 字/分钟，拉丁文 220 词/分钟。

点击状态栏字数打开浮层，`Esc` 关闭。

### 9.8 图片

`v0.2.2` 已实现图片导入与受限读取的最小闭环：

- 前端菜单和命令面板调用原生选择器；Rust `import_workspace_image` 验证源文件并复制到当前工作区 `assets/images/`。
- 文件名使用 slug + 内容短哈希；内容相同的重复导入复用已有文件。
- Markdown 只保存文档相对路径，路径段按 URL 规则转义；DOM 显示时才转换为协议 URL。
- TipTap 节点的 `src` 属性保持 Markdown 相对路径，`getMarkdown()` 与便携 HTML 导出不会写回显示协议地址。
- Rust 注册 `scribblemark-asset` 自定义协议，只读取当前工作区 `assets/images/`。
- 不启用全用户目录范围的 Tauri asset protocol scope。

协议校验顺序：

1. 当前工作区必须存在。
2. URL 路径只做一次 UTF-8 百分号解码。
3. 只接受 `assets/images/` 前缀，拒绝空段、`.`、`..`、反斜杠和控制字符。
4. 规范化目标路径，确认仍位于规范化后的资产目录内，阻止 symlink 逃逸。
5. 只允许 `png/jpg/jpeg/gif/webp`，并要求文件签名与扩展名对应的 MIME 一致。
6. 元数据或实际读取超过 10MB 时拒绝，响应包含 `nosniff` 且不缓存。

CSP 只增加 Scribblemark 自有协议来源，不开放 `file:`、用户目录或远程图片：

```text
img-src 'self' asset: http://asset.localhost scribblemark-asset: http://scribblemark-asset.localhost blob: data:
```

已覆盖的安全测试：

| 用例 | 预期 |
| --- | --- |
| 工作区内 `assets/images/demo.png` | 200 和正确 MIME |
| 工作区外路径、`..` 或 symlink 逃逸 | 403 |
| 伪装为图片的文本文件 | 415 |
| 超过 10MB 文件 | 413 |
| 工作区未打开 | 401 |
| URL 编码的中文文件名 | 解码后仍位于资产目录并可读取 |

`v0.2.3` 在同一安全边界上补齐：

- `AssetImageNodeView` 提供缺失占位、替换/重新定位与图片右键菜单。
- 粘贴和拖入先读取为 `File` 字节，再通过原始 IPC 发送；Rust 继续执行扩展名、签名、10MB 和资产目录校验。
- 移动或同工作区另存时，按新旧文档目录重写 `assets/images/` 相对路径；代码围栏和行内代码中的文本不改写。
- 另存到新工作区时，只复制能够通过受限资产解析和签名验证的图片，并在写入文档前完成复制。
- 复制图片通过受控读取命令取得字节，前端统一编码为 PNG 后写入系统剪贴板；复制路径仅写入 Markdown 相对路径。
- 浏览器演示端以纯 TypeScript 实现同一路径解析和重写规则，不访问真实用户目录。

图片尺寸/图注与 HTML 导出打包仍不在本版本；图片排版进入 `v0.2.4`，导出打包保留在 `v0.3`。

### 9.9 公式、提示框和目录

- 公式块使用 KaTeX 渲染，序列化为 `$$`。
- 提示框支持 note/tip/warning/danger，序列化为 GFM alert。
- 目录由 `[TOC]` 节点动态读取标题生成，不把生成结果写死进 Markdown。
- 三者都在单元测试中验证“解析 → 编辑 → 序列化 → 再解析”的稳定性。

## 10. 视图与应用窗口

### 10.1 缩放

- 仅调整编辑内容根字号，使用 CSS 自定义属性 `--editor-scale`。
- 范围 80%–200%，步进 10%。
- 不缩放侧栏和原生菜单。
- 偏好持久化；`实际大小` 恢复 100%。

### 10.2 全屏与置顶

新增 Tauri 窗口命令：

```text
set_fullscreen(enabled)
set_always_on_top(enabled)
```

浏览器端：

- 全屏调用 Fullscreen API。
- 置顶不可用，菜单项灰显并提示“浏览器演示不支持”。

### 10.3 状态栏

- 保存状态。
- 相对路径。
- 字数/行数。
- 当前模式：直接编辑/源码。
- 主题和编码。
- 外部冲突标记；点击可重新打开冲突对话框。
- 是否显示由偏好控制。

### 10.4 多窗口

不在 v0.2 实现。v0.2 的 `set_fullscreen`、`set_always_on_top` 只作用于当前主窗口；工作区 store、菜单 bridge 和偏好 store 应先避免硬编码单窗口假设，为 v0.3 留出接口，但 v0.2 菜单不显示“新建窗口/保存全部”。

## 11. 主题与设置

### 11.1 主题模型

```ts
interface ThemeDefinition {
  id: ThemeId;
  label: Record<Language, string>;
  appearance: "light" | "dark";
  tokens: Record<string, string>;
  editorCss?: string;
}
```

- 内置主题从 `styles/themes/` 静态导入。
- 主题切换写入 `data-theme-id`，同时覆盖 CSS token。
- 自定义 CSS 加载在编辑器作用域下，不覆盖应用 chrome。
- 语言和主题变化后同步刷新菜单勾选状态。

### 11.2 设置面板

分组：

- 外观：主题、自定义 CSS。
- 编辑器：默认视图、拼写检查、缩进。
- 快捷键：只读速查，v0.2 不支持自定义。
- 语言与地区：中文/English。
- 关于：版本、构建、隐私。

## 12. 导出与帮助

### 12.1 导出中心

- HTML：复用 `buildHtmlDocument`，增加主题 token、图片相对路径和工作区资源解析。
- PDF：调用现有原生 `print_active_window`。
- DOCX/EPUB：v0.3+ 占位，不在 v0.2 菜单启用。

状态：

- 选择格式。
- 选择目录和文件名。
- 导出中锁定重复提交。
- 成功后可定位输出文件。

### 12.2 帮助

- 帮助内容作为 Markdown 打包在前端。
- 使用只读 TipTap 或轻量渲染器展示。
- 快捷键速查从命令注册表自动生成，避免文档和实现不一致。
- Markdown 参考与支持语法表保持同源。

## 13. 国际化

- `i18n.ts` 扩展为按领域分组的 copy。
- 命令的 label/keywords 必须中英文完整。
- 原生菜单重建时读取当前语言。
- Rust 返回的错误改为稳定错误码：
  - `file_not_found`
  - `outside_workspace`
  - `file_exists`
  - `read_only`
  - `external_modified`
  - `unsupported_encoding`
- 前端映射错误码到本地化文案。

## 14. 可访问性

- 原生菜单遵循系统键盘访问。
- 浏览器菜单栏支持方向键、Enter、Esc。
- 自定义浮层使用 `role="dialog"`、`aria-modal`、焦点圈定和恢复。
- 焦点可见环不依赖颜色单独表达。
- 支持 `prefers-reduced-motion`，关闭平滑滚动和弹层动画。
- 状态变化通过 `aria-live` 通知保存、导出和错误。

## 15. 测试策略

### 15.1 Rust

使用 `tempfile`：

- 拒绝工作区外读取、写入、移动、删除。
- 拒绝符号链接逃逸。
- 移动冲突、跨卷、目录不存在的错误。
- 废纸篓删除只能处理工作区内文件。
- 另存为覆盖和新建语义。
- 保存前磁盘内容不一致与源文件缺失。
- 最近文件损坏时安全回退。
- 最近路径批量存在性校验。
- 资产协议拒绝 `..`、symlink、工作区外路径、非图片 MIME 和超大文件。

### 15.2 前端单元测试

新增 Vitest：

- 命令注册表唯一 ID 检查。
- 每个命令中英文 label/keywords 完整性。
- 快捷键冲突检查。
- 菜单可用状态矩阵。
- 主题迁移和偏好迁移。
- 字数统计与阅读时长。
- 查找替换正则和撤销。

### 15.3 组件测试

- Quick Open 键盘导航。
- Settings 焦点圈定。
- Export Center 状态。
- File Properties 危险动作确认。
- Source Mode 内容往返。

### 15.4 手工回归

- macOS 原生菜单和快捷键。
- Windows 菜单栏、Ctrl 快捷键、文件管理器定位。
- 浏览器演示全部 P0 命令。
- 中文/英文切换后菜单、弹窗、错误提示。
- 最近文件和最近工作区子菜单的排序、失效路径清理和点击打开。
- 外部修改时无本地改动静默重载；有本地改动弹出冲突对话框。
- 外部移动或删除时内容保留，“关闭文件 / 另存为”可用。
- 大文档、多个图片、长表格、源码模式切换。

## 16. 发布清单

发布前必须完成以下检查，而不是只依赖单元测试：

| 类别 | 检查项 |
| --- | --- |
| 代码质量 | `pnpm build`、前端测试、Rust 测试、`git diff --check` 全部通过 |
| 依赖 | `pnpm-lock.yaml` 冻结安装成功；新增依赖只进入预期 chunk |
| 构建 | macOS Intel/Apple Silicon `.dmg` 与 Windows x64 NSIS/MSI 均成功生成 |
| CI | `desktop-ci.yml` 覆盖前端构建；Windows x64、macOS Intel、macOS Apple Silicon 均执行 Rust 测试和 Tauri release 编译 |
| 菜单 | 中英文名称、快捷键、可用状态、勾选状态、错误提示全部一致 |
| 文件 | 工作区内读取/保存/另存为/移动/删除；工作区外路径拒绝；删除进入废纸篓 |
| 编辑器 | 直接编辑、撤销、重做、源码往返、查找替换、专注模式、打字机模式不破坏文档 |
| 导航 | 文件树、大纲、文档列表、搜索和当前文件定位一致 |
| 导出 | HTML、PDF 成功；失败重试不破坏当前文档 |
| Pages | 站点和 `/app/` 演示可打开 |
| Pages 线框 | `docs/v0.2/wireframes.html` 发布后可逐屏访问 |
| 文档 | 产品方案、架构文档、快捷键清单、帮助内容和当前实现一致 |

发布检查顺序：

1. 本地测试和构建。
2. 三平台 CI 编译和安装包生成。
3. macOS Intel 与 Apple Silicon 手工启动回归。
4. Windows 真机完成文件生命周期、监听、废纸篓和打印冒烟回归。
5. Pages 构建和逐屏线框验证。
6. 产品文档、快捷键文档、帮助内容同步。
7. 记录版本号、构建号、平台、测试结果和已知限制。

## 17. 实施顺序

### 阶段 1：基础重构

- 建立 command types、registry、dispatcher。
- 抽取 `AppShell`、`useUiStore`。
- 建立 Vitest。
- 现有顶栏和命令面板迁移到 command ID。

验收：现有功能行为不回归，快捷键只执行一次。

### 阶段 2：原生菜单与文件操作

- 原生菜单 bridge。
- 菜单状态同步与中英文重建。
- 快速打开、最近文件。
- 另存为、移动、废纸篓删除、定位、属性。
- Rust 文件操作测试。

验收：文件菜单全部可用，所有路径边界测试通过。

### 阶段 3：导航与写作模式

- 四类侧栏。
- 文件名搜索。
- 源码模式。
- 专注模式、打字机模式、字数统计。
- 缩放、全屏、置顶、状态栏。

验收：直接编辑与源码往返不丢内容，视图模式不影响撤销。

### 阶段 4：编辑与排版

- 完整格式命令和快捷键。
- 段落插入命令。
- 图片插入与受限资源协议（v0.2.2）。
- 图片粘贴/拖入、节点操作、缺失恢复和文件迁移路径重写（v0.2.3）。
- 表格、公式、提示框、目录（后续排版切片）。
- 查找替换。
- 复制为 Markdown/HTML/纯文本。

验收：Markdown 往返稳定，格式命令不重复触发。

### 阶段 5：主题、导出、帮助和发布

- 主题库和设置面板。
- 导出中心。
- 快捷键速查和 Markdown 参考。
- 完整中英文回归。
- 构建、打包和 GitHub Pages 演示更新。

## 18. 主要风险

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 原生菜单 accelerator 与 TipTap keymap 双触发 | 一次按键执行两次 | 原生菜单事件与 ShortcutRouter 双入口统一分发；关闭重复 keymap；命令 ID + 时间戳去重 |
| 菜单状态同步频繁导致卡顿 | 输入时菜单闪烁或性能下降 | 只在上下文变化时重建整棵菜单；后续可做差量更新与 rAF 合并 |
| 另存为离开工作区破坏路径边界 | 后续读写失败 | 显式切换为单文件模式，重新建立根目录 |
| 废纸篓 API 平台差异 | 删除失败或不可恢复 | 各平台集成测试；失败时不修改 UI 状态 |
| 源码模式往返破坏 Markdown | 数据丢失 | getMarkdown/setContent 往返测试；切换前自动保存 |
| 自定义节点语法不兼容 | 文件在其他编辑器不可读 | 仅采用标准 Markdown/GFM/内联 HTML 表达 |
| 图片资产协议 scope 过宽 | 任意本地文件读取 | 自定义协议 + 工作区路径校验 + MIME/大小限制 |
| 设置和菜单越做越散 | 两套动作和状态 | 所有入口只走 CommandDispatcher |
| v0.2 范围过大 | 延迟发布 | 图片基础拆到 v0.2.2，图片工作流在 v0.2.3，公式/提示框/目录拆到 v0.2.4；按阶段验收 |

## 19. 开发完成定义

- `pnpm build`、前端测试、Rust 测试通过。
- Windows x64、macOS Intel、macOS Apple Silicon 通过 GitHub Actions 完成 release 编译和安装包生成。
- 可用的 macOS 真机完成 `.app` 启动冒烟；Windows 真机完成文件与菜单回归。
- 所有 v0.2 菜单命令都有中英文、快捷键、可用状态和错误处理。
- 命令面板、菜单、顶栏、快捷键不存在重复业务实现。
- 文件操作边界测试全部通过。
- GitHub Pages `/app/` 浏览器演示仍可运行。
- 产品文档、快捷键文档和用户帮助与实现一致。

## 20. 跨平台 CI 与 Release 构建方案

v0.2.1 起不再只验证前端，而是用 GitHub Actions 在目标平台上生成真实安装包：

| 目标 | Runner | Target | 安装包 |
| --- | --- | --- | --- |
| Windows x64 | `windows-latest` | `x86_64-pc-windows-msvc` | NSIS `.exe`、MSI `.msi` |
| macOS Intel | `macos-15-intel` | `x86_64-apple-darwin` | `.dmg` |
| macOS Apple Silicon | `macos-15` | `aarch64-apple-darwin` | `.dmg` |

`macos-15` 是 arm64 runner，Intel 必须使用 `macos-15-intel`。不要继续依赖已下线的 `macos-13` / `macos-14` 标签。

每个平台执行：

```bash
pnpm install --frozen-lockfile
cargo test --manifest-path src-tauri/Cargo.toml --lib --target <target>
pnpm tauri build --target <target> --no-bundle --ci
```

Release workflow 在推送与 `tauri.conf.json` 一致的 `v*` tag 时执行：

```bash
pnpm tauri build --target <target> --bundles <bundles> --ci
```

发布要求：

- tag、`tauri.conf.json` 版本和 `docs/releases/v<version>.md` 三者一致。
- macOS 使用 ad-hoc 签名；Windows 当前无代码签名。
- 安装包统一上传到 GitHub Release，并生成 `SHA256SUMS.txt`。
- CI 通过不等于真机验收；Windows 和 Intel Mac 仍需完成至少一轮手工冒烟。
- 不上传本地文件路径或测试工作区内容。
