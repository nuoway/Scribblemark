# Scribblemark v0.2 菜单与快捷键清单

## 1. 范围与约定

本文定义 v0.2 可交付的原生应用菜单、命令 ID、快捷键和上下文状态。v0.3 以后才实现的命令只列在“预留快捷键”中，不进入 v0.2 菜单，避免出现大量不可用入口。

图片插入属于 `v0.2.2`；图片粘贴/拖入、替换、重新定位、文件管理器定位、复制图片和复制 Markdown 路径属于 `v0.2.3`，通过直接操作图片节点或右键菜单触发，不新增全局快捷键。公式、提示框和目录属于 `v0.2.4` 规划。未实现命令保留 ID 和快捷键，但菜单构建器按交付能力集过滤，不显示灰色且永久不可用的入口。

快捷键记号：

- `⌘`：macOS Command。
- `⌥`：macOS Option / Alt。
- `⌃`：macOS Control。
- `⇧`：Shift。
- `Mod`：文档中的通用写法，macOS 为 `⌘`，Windows/Linux 为 `Ctrl`。
- `—`：不分配全局快捷键。

全局规则：

1. 每个菜单项必须有稳定命令 ID，不允许菜单、快捷键和命令面板各自实现业务逻辑。
2. 快捷键冲突时，以原生菜单注册为主；浏览器演示由统一键盘分发器模拟同一命令。
3. 无当前文档时，文档相关命令灰显；无工作区时，文件树和搜索命令灰显。
4. 文本输入框获得焦点时，仅保留全局导航、保存和关闭快捷键，其余可打印字符不拦截。
5. 菜单显示跟随中文/英文切换；底层命令 ID 不翻译。
6. 两级以上菜单不承载无法撤销的破坏性动作；删除文件必须二次确认。

## 2. 菜单结构总览

| 一级菜单 | v0.2 内容 |
| --- | --- |
| Scribblemark / App | 关于、设置、隐藏、退出 |
| 文件 / File | 新建、打开、快速打开、最近文件、保存、另存为、移动、定位、属性、删除、导出、打印、关闭 |
| 编辑 / Edit | 撤销、剪贴板、复制转换、选择范围、查找替换、表情符号 |
| 段落 / Paragraph | 标题、列表、引用、代码块、表格、公式块、提示框、分隔线、目录 |
| 格式 / Format | 加粗、斜体、下划线、行内代码、删除线、链接、图片、清除格式 |
| 视图 / View | 侧栏、文件/大纲/文档/搜索、源码、专注、打字机、状态栏、字数、缩放、全屏、置顶 |
| 主题 / Theme | 内置主题、自定义 CSS、重载主题 |
| 帮助 / Help | 快速开始、快捷键、Markdown 参考、更新日志、反馈、隐私、关于 |

## 3. 应用菜单

macOS 使用系统 App 菜单；Windows/Linux 将“设置、关于、退出”放入文件或帮助菜单。

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `app.about` | 关于 Scribblemark / About Scribblemark | — | — | 打开关于面板 |
| `app.settings` | 设置… / Settings… | `⌘,` | `Ctrl+,` | 打开设置 |
| `app.hide` | 隐藏 Scribblemark / Hide | `⌘H` | — | 系统原生隐藏 |
| `app.hideOthers` | 隐藏其他 / Hide Others | `⌘⌥H` | — | 系统原生隐藏其他应用 |
| `app.showAll` | 全部显示 / Show All | — | — | 系统原生恢复窗口 |
| `app.quit` | 退出 Scribblemark / Quit | `⌘Q` | `Alt+F4` | 有未保存内容时先保存或提示 |

## 4. 文件菜单

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `file.new` | 新建文件 / New File | `⌘N` | `Ctrl+N` | 在当前工作区新建 Markdown |
| `file.open` | 打开文件… / Open File… | `⌘O` | `Ctrl+O` | 原生单文件选择器 |
| `file.openFolder` | 打开文件夹… / Open Folder… | `⌘⇧O` | `Ctrl+Shift+O` | 原生目录选择器 |
| `file.quickOpen` | 快速打开… / Quick Open… | `⌘P` | `Ctrl+P` | 文件 + 命令混合面板 |
| `file.recentFiles` | 最近文件 / Recent Files | — | — | 二级菜单，最多 20 项 |
| `file.recentWorkspaces` | 最近工作区 / Recent Workspaces | — | — | 二级菜单，最多 10 项 |
| `file.save` | 保存 / Save | `⌘S` | `Ctrl+S` | 原子保存当前文档 |
| `file.saveAs` | 另存为… / Save As… | `⌘⇧S` | `Ctrl+Shift+S` | 原生保存对话框 |
| `file.move` | 移动到… / Move To… | — | — | 仅允许工作区内目录 |
| `file.reveal` | 在文件管理器中显示 / Reveal in File Manager | — | — | Finder / Explorer / 文件管理器 |
| `file.showInSidebar` | 在侧边栏中定位 / Show in Sidebar | — | — | 切到文件视图并选中当前文件 |
| `file.properties` | 文档属性 / File Properties | — | — | 打开属性侧面板 |
| `file.trash` | 删除… / Delete… | — | — | 移入系统废纸篓，二次确认 |
| `file.export` | 导出… / Export… | — | — | 打开导出中心 |
| `file.exportHtml` | 导出为 HTML / Export as HTML | — | — | 导出中心默认选中 HTML |
| `file.exportPdf` | 导出为 PDF / Export as PDF | — | — | 打开系统打印/PDF 流程 |
| `file.print` | 打印… / Print… | `⌘⌥P` | `Ctrl+Alt+P` | 原生打印对话框 |
| `file.close` | 关闭窗口 / Close Window | `⌘W` | `Ctrl+W` | 有未保存内容时先保存或提示 |

### 文件菜单状态规则

- 无工作区：`file.new` 触发打开文件夹，而不是创建孤立文件。
- 无文档：`file.save`、`file.saveAs`、`file.move`、`file.reveal`、`file.properties`、`file.trash`、`file.export*`、`file.print` 灰显。
- 保存中：`file.save` 显示进行中并暂时禁用，避免重复写入。
- 只读文件：保存和移动灰显，仍允许另存为和导出。
- 文件被外部修改：保存前比较磁盘内容；发现差异时暂停写入，并提示“重新载入 / 保留我的版本 / 另存为”。
- 文件被外部移动或删除：保留编辑器内容，提示“关闭文件 / 另存为”，禁止在冲突未解决时继续保存或切换文件。
- 最近文件和最近工作区在菜单重建前校验路径；不存在的记录自动移除。

## 5. 编辑菜单

### 5.1 基础编辑

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `edit.undo` | 撤销 / Undo | `⌘Z` | `Ctrl+Z` | 编辑器事务或原生输入撤销 |
| `edit.redo` | 重做 / Redo | `⌘⇧Z` | `Ctrl+Y`；Linux `Ctrl+Shift+Z` | 重做 |
| `edit.cut` | 剪切 / Cut | `⌘X` | `Ctrl+X` | 标准剪贴板 |
| `edit.copy` | 复制 / Copy | `⌘C` | `Ctrl+C` | 标准剪贴板 |
| `edit.copyImage` | 拷贝图片 / Copy Image | — | — | v0.2.3 已实现：图片右键菜单将位图作为 PNG 写入系统剪贴板 |
| `edit.paste` | 粘贴 / Paste | `⌘V` | `Ctrl+V` | 智能粘贴 Markdown；剪贴板含图片文件时导入为工作区相对路径图片 |
| `edit.selectAll` | 全选 / Select All | `⌘A` | `Ctrl+A` | 当前编辑器全选 |
| `edit.selectLine` | 选择当前行 / Select Line | — | — | 选择光标所在行 |
| `edit.selectParagraph` | 选择当前段落 / Select Paragraph | — | — | 选择当前块 |
| `edit.selectBlock` | 选择当前块 / Select Block | — | — | 表格、代码块等按整块选择 |

### 5.2 剪贴板转换与查找

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `edit.copyPlain` | 复制为纯文本 / Copy as Plain Text | — | — | 去除标记和富文本 |
| `edit.copyMarkdown` | 复制为 Markdown / Copy as Markdown | `⌘⇧C` | `Ctrl+Shift+C` | 从当前选区生成 Markdown |
| `edit.copyHtml` | 复制为 HTML / Copy as HTML | — | — | 从当前选区生成 HTML |
| `edit.pastePlain` | 粘贴为纯文本 / Paste as Plain Text | `⌘⇧V` | `Ctrl+Shift+V` | 清理外部格式 |
| `edit.find` | 查找… / Find… | `⌘F` | `Ctrl+F` | 打开查找浮层 |
| `edit.replace` | 查找和替换… / Find and Replace… | `⌘⌥F` | `Ctrl+Alt+F` | 展开替换行 |
| `edit.symbols` | 表情与符号 / Emoji & Symbols | `⌃⌘Space` | `Win+.`；Linux `Ctrl+.` | 系统符号面板 |

## 6. 段落菜单

### 6.1 标题与正文

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `paragraph.h1` | 一级标题 / Heading 1 | `⌘1` | `Ctrl+1` | 切换 H1 |
| `paragraph.h2` | 二级标题 / Heading 2 | `⌘2` | `Ctrl+2` | 切换 H2 |
| `paragraph.h3` | 三级标题 / Heading 3 | `⌘3` | `Ctrl+3` | 切换 H3 |
| `paragraph.h4` | 四级标题 / Heading 4 | `⌘4` | `Ctrl+4` | 切换 H4 |
| `paragraph.h5` | 五级标题 / Heading 5 | `⌘5` | `Ctrl+5` | 切换 H5 |
| `paragraph.h6` | 六级标题 / Heading 6 | `⌘6` | `Ctrl+6` | 切换 H6 |
| `paragraph.body` | 正文 / Paragraph | `⌘0` | `Ctrl+0` | 切换普通段落 |
| `paragraph.promote` | 提升标题级别 / Promote Heading | `⌘=` | `Ctrl+=` | H3 → H2，正文不处理 |
| `paragraph.demote` | 降低标题级别 / Demote Heading | `⌘-` | `Ctrl+-` | H2 → H3，正文不处理 |

### 6.2 块与结构

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `paragraph.table` | 表格 / Table | `⌘⌥T` | `Ctrl+Alt+T` | v0.2：插入可编辑表格 |
| `paragraph.codeBlock` | 代码块 / Code Block | `⌘⇧K` | `Ctrl+Shift+K` | v0.2：插入带语言标签的代码块 |
| `paragraph.mathBlock` | 公式块 / Math Block | `⌘⇧M` | `Ctrl+Shift+M` | v0.2.4：插入 KaTeX 块公式 |
| `paragraph.callout` | 提示框 / Callout | — | — | v0.2.4：二级菜单选择 note/tip/warning/danger |
| `paragraph.quote` | 引用 / Blockquote | `⌘⌥Q` | `Ctrl+Alt+Q` | 切换引用块 |
| `paragraph.horizontalRule` | 水平分割线 / Horizontal Rule | — | — | 插入分割线 |
| `paragraph.toc` | 内容目录 / Table of Contents | — | — | v0.2.4：插入基于标题的目录 |

### 6.3 列表与插入位置

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `paragraph.orderedList` | 有序列表 / Ordered List | `⌘⇧[` | `Ctrl+Shift+[` | 切换有序列表 |
| `paragraph.unorderedList` | 无序列表 / Bullet List | `⌘⇧]` | `Ctrl+Shift+]` | 切换无序列表 |
| `paragraph.taskList` | 任务列表 / Task List | `⌘⇧X` | `Ctrl+Shift+X` | 切换任务列表 |
| `paragraph.indent` | 增加缩进 / Indent | — | — | 列表内 `Tab`；菜单可点击 |
| `paragraph.outdent` | 减少缩进 / Outdent | — | — | 列表内 `Shift+Tab`；菜单可点击 |
| `paragraph.insertAbove` | 在上方插入段落 / Insert Paragraph Above | `⌘⇧↵` | `Ctrl+Shift+Enter` | 当前块上方插入段落 |
| `paragraph.insertBelow` | 在下方插入段落 / Insert Paragraph Below | `⌘↵` | `Ctrl+Enter` | 当前块下方插入段落 |

## 7. 格式菜单

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `format.bold` | 加粗 / Bold | `⌘B` | `Ctrl+B` | 切换加粗 |
| `format.italic` | 斜体 / Italic | `⌘I` | `Ctrl+I` | 切换斜体 |
| `format.underline` | 下划线 / Underline | `⌘U` | `Ctrl+U` | 切换下划线 |
| `format.inlineCode` | 行内代码 / Inline Code | `⌘E` | `Ctrl+E` | 切换行内代码 |
| `format.strikethrough` | 删除线 / Strikethrough | `⌘⌥X` | `Ctrl+Alt+X` | 切换删除线 |
| `format.link` | 超链接… / Hyperlink… | `⌘L` | `Ctrl+L` | 插入或编辑链接 |
| `format.linkOpen` | 打开链接 / Open Link | — | — | 仅选区在链接内时启用 |
| `format.linkCopy` | 复制链接地址 / Copy Link | — | — | 仅选区在链接内时启用 |
| `format.linkRemove` | 移除链接 / Remove Link | — | — | 仅选区在链接内时启用 |
| `format.image` | 插入图片… / Insert Image… | `⌘⇧I` | `Ctrl+Shift+I` | v0.2.2 已实现：打开图片选择器并复制到工作区资产 |
| `format.imageReplace` | 替换图片… / Replace Image… | — | — | v0.2.3 已实现：图片缺失时显示“重新定位”，右键菜单触发 |
| `format.imageReveal` | 在文件管理器中显示图片 / Reveal Image | — | — | v0.2.3 已实现：仅桌面端本地图片可操作时启用 |
| `format.imageCopyPath` | 复制 Markdown 路径 / Copy Markdown Path | — | — | v0.2.3 已实现：从图片右键菜单复制相对路径 |
| `format.clear` | 清除格式 / Clear Formatting | `⌘\` | `Ctrl+\` | 清除行内格式，不影响块结构 |

## 8. 视图菜单

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `view.toggleSidebar` | 显示/隐藏侧边栏 / Toggle Sidebar | `⌘⇧L` | `Ctrl+Shift+L` | 保持上次视图 |
| `view.outline` | 大纲 / Outline | `⌘⇧1` | `Ctrl+Shift+1` | 打开大纲视图 |
| `view.documents` | 文档列表 / Document List | `⌘⇧2` | `Ctrl+Shift+2` | 打开文档列表 |
| `view.files` | 文件树 / File Tree | `⌘⇧3` | `Ctrl+Shift+3` | 打开文件树 |
| `view.search` | 搜索 / Search | `⌘⇧F` | `Ctrl+Shift+F` | 打开搜索侧栏 |
| `view.sourceMode` | 源码模式 / Source Code Mode | `⌘/` | `Ctrl+/` | 整篇切换源码 |
| `view.focusMode` | 专注模式 / Focus Mode | `F8` | `F8` | 弱化非当前段落 |
| `view.typewriterMode` | 打字机模式 / Typewriter Mode | `F9` | `F9` | 光标保持垂直中部 |
| `view.statusBar` | 显示状态栏 / Show Status Bar | — | — | 勾选状态 |
| `view.wordCount` | 字数统计 / Word Count | `⌘⇧U` | `Ctrl+Shift+U` | 打开统计浮层 |
| `view.fullscreen` | 切换全屏 / Toggle Fullscreen | `⌃⌘F` | `F11` | 原生全屏 |
| `view.alwaysOnTop` | 保持窗口在最前端 / Always on Top | — | — | 勾选状态 |
| `view.zoomReset` | 实际大小 / Actual Size | `⌘⇧0` | `Ctrl+Shift+0` | 文档缩放恢复 100% |
| `view.zoomIn` | 放大 / Zoom In | `⌘⇧+` | `Ctrl+Shift++` | 文档放大 10% |
| `view.zoomOut` | 缩小 / Zoom Out | `⌘⇧-` | `Ctrl+Shift+-` | 文档缩小 10% |
| `view.devTools` | 开发者工具 / Developer Tools | `⌥⌘I` | `F12` | 仅开发构建可见 |

### 视图状态规则

- 专注模式和打字机模式是互不排斥的独立开关。
- 源码模式和直接编辑模式共用文档状态，同一时间只显示一个编辑面。
- 缩放只作用于编辑内容区域，不缩放菜单、侧栏和状态栏。
- `view.statusBar`、`view.alwaysOnTop` 为勾选菜单项。
- 多窗口切换命令属于 v0.3，v0.2 不展示。

## 9. 主题菜单

| 命令 ID | 菜单项 | 快捷键 | 行为 |
| --- | --- | --- | --- |
| `theme.paper` | Paper | — | 浅色纸张主题 |
| `theme.graphite` | Graphite | — | 深色主题 |
| `theme.newsprint` | Newsprint | — | 低对比纸张主题 |
| `theme.forest` | Forest | — | Scribblemark 绿色主题 |
| `theme.slate` | Slate | — | 深灰蓝主题 |
| `theme.customCss` | 编辑自定义 CSS… / Edit Custom CSS… | — | 打开 CSS 编辑面板 |
| `theme.reload` | 重载主题 / Reload Theme | — | 重新加载当前主题 token |

主题菜单是 radio 组，同一时间只允许一个主题选中。自定义 CSS 作为主题之上的可选覆盖，不改变主题选择。

## 10. 帮助菜单

| 命令 ID | 菜单项 | macOS | Windows/Linux | 行为 |
| --- | --- | --- | --- | --- |
| `help.quickStart` | 快速开始 / Quick Start | — | — | 打开内置快速开始 |
| `help.shortcuts` | 键盘快捷键 / Keyboard Shortcuts | `F1` | `F1` | 打开快捷键速查 |
| `help.markdown` | Markdown 参考 / Markdown Reference | — | — | 打开内置语法参考 |
| `help.releaseNotes` | 更新日志 / Release Notes | — | — | 打开本地版本记录 |
| `help.reportIssue` | 反馈问题 / Report Issue | — | — | 打开项目 Issue 页面前需确认 |
| `help.privacy` | 隐私说明 / Privacy | — | — | 打开本地隐私说明 |
| `help.about` | 关于 Scribblemark / About | — | — | 版本、构建号、平台信息 |

## 11. 编辑器右键菜单

右键菜单只暴露当前上下文可用的命令，不新增独立业务逻辑。

| 分组 | 菜单项 |
| --- | --- |
| 剪贴板 | 剪切、复制、粘贴、粘贴为纯文本 |
| 格式 | 加粗、斜体、行内代码、链接、清除格式 |
| 选区 | 选择当前行、当前段落、当前块 |
| 查找 | 在文档中查找、查找和替换 |
| 表格 | 上方插入行、下方插入行、左侧插入列、右侧插入列、删除行、删除列 |
| 图片 | 替换图片、在文件管理器中显示、复制图片路径 |

## 12. 快捷键冲突与取舍

### 12.1 与 Typora 不同的快捷键

| 能力 | Typora | Scribblemark v0.2 | 原因 |
| --- | --- | --- | --- |
| 命令面板 | 无统一面板 | `Mod+K` | 保留 Scribblemark 现有习惯 |
| 插入超链接 | `Ctrl+K` | `Mod+L` | 避免与命令面板冲突 |
| 显示/隐藏侧栏 | `Ctrl+Shift+L` | `Mod+Shift+L` | 与 Typora 对齐 |
| 清除格式 | `Ctrl+\` | `Mod+\` | 侧栏改用 `Mod+Shift+L` 后释放 |
| 引用 | `Ctrl+Shift+Q` | `Mod+Alt+Q` | macOS 的 `⌘⇧Q` 属于系统退出快捷键 |
| 行内代码 | `Ctrl+Shift+\`` | `Mod+E` | 避免键盘布局差异；保留 `Mod+Shift+\`` 作为别名 |
| 删除线 | `Alt+Shift+5` | `Mod+Alt+X` | 跨平台一致，避免输入法布局差异 |
| 任务列表 | `Ctrl+Shift+X` | `Mod+Shift+X` | 与 Typora 对齐 |
| 打印 | `Alt+Shift+P` | `Mod+Alt+P` | 平台一致并避开快速打开 |

### 12.2 系统保留与避免项

- 不使用 `⌘⇧Q`：macOS 系统退出快捷键。
- 不使用 `⌘Space`：系统聚焦搜索。
- 不使用 `⌘Tab`：系统应用切换。
- 不使用 `⌘H` 作为应用内命令：保留系统隐藏窗口。
- 不使用单独的字母作为全局命令，避免和中文输入法、拼写检查冲突。

## 13. v0.3+ 预留快捷键

以下快捷键在 v0.3 设计阶段预留，不在 v0.2 菜单出现。

| 能力 | 预留快捷键 | 说明 |
| --- | --- | --- |
| 新建窗口 | `Mod+Shift+N` | 与新建文件区分 |
| 保存全部 | `Mod+Alt+S` | 多窗口模型落地后启用 |
| 切换窗口 | macOS `Mod+\``；Windows `Ctrl+Tab` | 多窗口循环 |
| 行内公式 | `Mod+Alt+M` | 与公式块区分 |
| 脚注 | 无 | 通过段落菜单 |
| 链接引用 | 无 | 通过段落菜单 |
| 智能标点 | 无 | 设置开关 |
| 导入 | 无 | 文件菜单二级 |
| 检查更新 | 无 | 帮助菜单 |

## 14. 命令可用性矩阵

| 上下文 | 可用的文档命令 | 禁用的主要命令 |
| --- | --- | --- |
| 未打开工作区 | 新建、打开文件、打开文件夹、设置、帮助 | 保存、导出、移动、属性、文件树 |
| 打开工作区但无文档 | 新建、打开文件、快速打开、搜索、选择主题 | 保存、格式、段落、源码、专注、导出 |
| 普通编辑 | 全部编辑、格式、段落、视图 | 图片替换、链接打开等选择态命令 |
| 图片选中 | 图片替换、复制图片、显示图片 | 文本格式命令 |
| 链接选区 | 打开、复制、编辑、移除链接 | 图片命令 |
| 只读文件 | 导出、查找、视图切换、另存为 | 保存、移动、删除 |
| 保存中 | 视图切换、帮助 | 再次保存、保存并关闭 |
| 模态对话框打开 | Esc、确认、取消 | 编辑器与文件命令 |

## 15. 验收清单

- 所有 v0.2 菜单项都能在命令面板中通过中文和英文名称搜到。
- 菜单快捷键、命令面板快捷键提示和实际行为一致。
- macOS 与 Windows 的 `Mod`、重做、全屏、符号面板映射正确。
- 对话框打开时不会误触编辑器快捷键。
- 菜单切换语言后，选中状态、禁用状态和快捷键提示不丢失。
- 所有删除、移动、外部冲突路径都有明确确认或恢复机制。
- 同一动作不从菜单、快捷键和命令面板重复执行。
