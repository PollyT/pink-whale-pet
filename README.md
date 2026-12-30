# 粉粉鱼桌宠 · Pink Whale Pet for DSH

给 DeepSeek Harness Desktop 的初版粉发美少女版大肥鱼桌宠（粉色系服装与配色）。平时是一块紧凑的桌面小挂件：**左边是几枚独立的像素风漫画思考泡泡，中间是角色，右边是操作**。只有会话有了结果，上方才弹出结果泡泡；结果泡泡不会自动消失，会一直留在那里直到你手动收起。其余时间用像素泡泡和角色头顶的状态小标签陪着你。

![紧凑布局：左侧思考泡泡、中间角色与状态标签、右侧操作](docs/preview-compact.png)

*平时只占 432 × 270；上图为示意会话，浅粉底色是预览用的，实际窗口背景透明。*

![结果泡泡：会话完成后上方弹出，显示最新回复和收起提示](docs/preview-result.png)

*完成、失败或需要你确认时，上方弹出结果泡泡，一直保留到点右侧的小扫帚收起。示意图沿用 0.9.5，图右下角仍是旧的倒计时文案；当前版本显示的是「点扫帚收起」。*

![新对话：输入泡泡里写明将加入的当前项目](docs/preview-new-chat.png)

*点右侧的对话泡泡加号按钮，在输入泡泡里写好第一句话；发送后会在当前项目里创建新会话。*

## 能做什么

- **平时很紧凑**：窗口收起后只有 **432 × 270**（比上一版少约 22% 面积）。左侧只显示近 3 个会话，**每条各是一枚独立的像素风漫画思考泡泡**——134×36px、2px 浅粉阶梯轮廓、浅粉底、近白像素高光和硬边偏移阴影，里面是方形状态点和会话标题，右侧伸出方块像素尾巴指向角色。三枚泡泡边缘稀疏地点缀了 2 颗浅粉像素爱心和 2 个浅粉像素蝴蝶结（Host 内部仍跟踪最多 8 个以接住结果泡泡）。中间是粉发角色（292×244px）和头顶的状态小标签；右侧、贴近角色处是一枚小品牌标和三枚 32px 圆形像素图标按钮：对话泡泡加号（新建对话）、窗口穿出箭头（回到 DSH）、小扫帚（清空结果泡泡），每枚都有悬停提示和读屏名称。退出收在角色右上角的一枚小小的粉色 `×` 里，平时低对比度，悬停/聚焦时稍微明显一点。
- **状态小标签更清楚**：角色头顶会显示「陪着你呀」「让我想一想…」「正在忙呀」「等你确认一下」「做好啦！」「呜…出错了」，并随状态变色、配一个小圆点。标签现在是 12px 字、固定宽度居中，文字不再用半像素偏移；六个状态都放得下。思考状态改为暖粉色，不脉动、不飘紫色粒子。
- **在当前项目开新对话**：点右侧的对话泡泡加号按钮，上方弹出新对话输入泡泡，里面写明将加入的项目名。输入第一句话按发送后，插件通过 DSH 在当前项目的 workspace 里创建新会话并发出这句话；泡泡收起，新会话出现在左侧思考泡泡里，后续结果照常弹结果泡泡。
- **有结果才冒泡**：只有会话从进行中变成 **已完成 / 失败了 / 等你确认** 时，才从上方弹出结果泡泡。普通工作中、思考中、空闲时只更新左侧思考泡泡的状态点和角色动画，不占上方空间。
- **结果泡泡不自动消失**：完成、失败或等你确认的泡泡会一直保留，窗口保持所需高度，直到你点右侧的小扫帚统一收起。展开输入、发送失败或等待处理都不会让它过期；在该泡泡里发送回复成功后，对应会话的泡泡会收起，等这一轮有了新结果再冒出来。
- **点泡泡直接回复**：完成、失败或空闲状态的结果泡泡点开后可以输入，Enter 发送、Shift+Enter 换行。发送成功后泡泡立即收起，角色进入思考状态；下一次有结果再冒出来。失败时原因会留在泡泡里。
- **回到完整界面**：右侧的窗口箭头图标把 DSH Desktop 切回前台，不改变当前会话；任意泡泡右上角箭头和「等你确认」里的「去处理」则同时切换到该泡泡对应的会话。审批和提问必须在 DSH 里处理。
- **有结果的状态动画**：待机、思考中、工作中、等你确认、完成、失败各有独立的透明动画；完成时跳起并冒爱心，失败时低落变暗。工作中头顶会浮出三个工具泡泡，背景是 **baby pink**，扳手、齿轮、本子和铅笔保留原色；思考中只保留托腮、歪头、问号、眨眼和回落，不再飘彩色或紫色泡泡；成功/失败动画优先播放约 5–6 秒，再回到当前任务状态（[工作时预览](docs/preview-working.png)）。
- **思考泡泡就是入口**：点左侧某枚思考泡泡——如果该会话正显示结果泡泡，就展开那个结果泡泡；否则把 DSH 带到前台并切到该会话。结果泡泡里的打开箭头和「去处理」也会切到它对应的会话。悬停会显示当前状态和最近动作。
- **能拖、能关、能穿透**：按住角色可以拖到任意一块已连接的显示器，位置自动保存；透明空白区域不拦截点击；角色右上角的小粉色 `×` 关闭本次桌宠；系统开启「减少动效」时保留静态角色和状态提示。

## 要求

- **macOS 13 或更新版本**：当前随包 helper 是 Apple Silicon（arm64）构建，Intel Mac 需要用 `native/build.sh` 重新编译。
- **Windows 10 / 11 x64**：首次使用先在 PowerShell 运行一次 `native\windows\install-windows.ps1`，把 Electron 44.11.5 helper 安装到 `%LOCALAPPDATA%\Programs\PinkWhalePet`（约 370 MB）。这台 Windows 需要装有 DSH Desktop；不需要另装 Node、Python 或 pnpm。
- DeepSeek Harness Desktop `0.4.0-rc.1` 或同一大版本；`engines.dsh` 为 `^0.4.0-rc.1`。
- 插件运行时不需额外安装 Python 或 Node 依赖。macOS helper 只依赖系统 Cocoa / WebKit；Windows helper 使用安装脚本准备好的 Electron 运行时。

## 安装 / 更新

**Windows 首次安装**：在 PowerShell 运行一次（脚本会从 Electron 官方 GitHub release 下载并解压到 `%LOCALAPPDATA%\Programs\PinkWhalePet`，再复制本插件的 helper 源码；目标目录已有运行时则只刷新源码）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "<本文件夹>\native\windows\install-windows.ps1"
```

**macOS**：随包的 Apple Silicon helper 已编译在包内，不需要额外安装运行时。

然后把**本文件夹的绝对路径**填进 DSH Desktop 的 **插件 → 添加插件**（macOS 示例：`~/Library/CloudStorage/OneDrive-Personal/Yumi Axon/20-projects/2026-dsh-decor/pink-whale-pet`；Windows 填 `...\20-projects\2026-dsh-decor\pink-whale-pet`）。也可以由 DSH 的插件管理安装本地目录。

首次启用后，桌宠会出现在主屏工作区右下方；在 **插件 → 粉粉鱼桌宠** 里关掉开关即可移除窗口。修改了 `index.js` / `web/` 后，在插件页对该行关掉再打开一次（或重启 DSH）即可生效；修改了 Windows helper 源码后，先重新运行 `install-windows.ps1` 刷新 `%LOCALAPPDATA%\Programs\PinkWhalePet\resources\app`，再切换插件开关。如果点过角色右上角的小粉色 `×`，需要把插件开关关掉再打开（或重启 DSH）才会重新出现。

## 用法

| 想做什么 | 怎么做 |
|---|---|
| 新建对话 | 点右侧的对话泡泡加号图标 → 在上方弹出框里输入第一句话 → Enter；Esc 或 `×` 取消 |
| 回复会话 | 等结果泡泡弹出后点泡泡正文 → 输入 → Enter；Shift+Enter 换行；发送成功后泡泡收起 |
| 看完整界面 | 右侧的窗口箭头图标或泡泡右上角 `↗`；从某个泡泡进入时会切到它对应的会话 |
| 展开某个结果泡泡 | 点左侧对应的思考泡泡；它会有淡淡高亮和「点开结果泡泡」提示 |
| 处理审批 / 提问 | 「等你确认」泡泡会显示「去处理」；这类步骤必须在 DSH 里确认 |
| 收起结果泡泡 | 点右侧的小扫帚图标统一收起（不会自动收起）；在泡泡里成功发送回复后，该会话的泡泡也会收起 |
| 拖动角色 | 按住角色的头或身体直接拖，可跨显示器；松开后保存位置 |
| 看有哪些会话 | 左侧 3 枚像素思考泡泡常驻，边缘有小爱心和蝴蝶结；每枚里面的方块表示状态，工作中会脉动，思考中是暖粉方块且不闪，等待确认是琥珀色 |
| 关闭桌宠 | 点角色右上角的小粉色 `×`；本次不再自动出现，恢复方法见上面的「安装 / 更新」 |

## 状态与显示

| DSH 会话状态 | 思考泡泡方块 | 角色动画 | 头顶状态标签 | 上方结果泡泡 |
|---|---|---|---|---|
| 空闲 | 灰粉 | 待机呼吸 | 陪着你呀 | 不显示 |
| 收到消息 / 思考中 | 暖粉，静止 | 托腮思考，无彩色泡泡 | 让我想一想… | 不显示 |
| 工具调用 / 工作中 | 玫粉，脉动 | 敲键盘 + 三个 baby pink 工具泡泡 | 正在忙呀 | 不显示 |
| 等待审批 / 提问 / 阻塞 | 琥珀，脉动 | 捧手等待 + 沙漏 | 等你确认一下 | 「等你确认」+「去处理」，保留到手动收起 |
| 本轮完成 | 绿色 | 开心跳一下 + 爱心 | 做好啦！ | 「已完成」+ 最新回复，可点开回复，保留到手动收起 |
| 本轮出错 / 超长 / 中断 | 红色 | 低落、变暗 + 小叉 | 呜…出错了 | 「失败了」+ 失败原因，可点开回复，保留到手动收起 |

## 数据与隐私

- 状态来自 DSH Host 的会话事件；插件不读取屏幕、不发送遥测、不写入会话日志。
- 只有你在泡泡里写好内容并按发送时，才通过 DSH 的会话接口把这条文本排队发送到对应会话，沿用该会话原本的模型、工具和权限。
- 「新建对话」图标使用同一套 DSH 会话接口：在当前项目里创建会话，再把你的第一句话发进去；不会另开模型通道，也不会使用项目之外的目录。
- 等待审批或回答提问时，插件不会代你确认，也不会把普通回复当成审批结果；这些操作只在 DSH 完整界面里进行。
- 结果泡泡只保存在内存中，不会按时间过期；手动点小扫帚收起、会话从快照消失，或在该泡泡里成功发送回复后，会从窗口移除；左侧思考泡泡仍保留会话直到快照更新。草稿只保存在当前桌宠窗口内存里。
- 窗口位置保存在本机：macOS 用 `UserDefaults`，Windows 用 `%APPDATA%\PinkWhalePet\window.json`；Windows helper 的 Electron 运行数据与 Chromium 缓存也在 `%APPDATA%\PinkWhalePet`。调试日志写到系统临时目录的 `dsh-pink-whale-pet.log`（可用 `DSH_PINK_WHALE_LOG` 覆盖），不含消息正文。

## 已知限制

- 仅支持 macOS 与 Windows x64；Linux 不会启动 helper。Windows 版需要先运行 `install-windows.ps1`，Electron 运行时不随插件目录同步。
- Windows 版通过独立 Electron 透明窗口承载同一套页面。本次安装检查了透明置顶显示、页面按钮触发、点击穿透与紧凑/结果窗口切换；拖动和向真实会话发送文字没有在本次安装中逐一实测。跨不同缩放比例的多个显示器上的拖动没有在 Windows 上逐一实测；若窗口落入不顺手的屏幕位置，先把它拖回主屏。
- 右侧的「回到 DSH」窗口图标只负责把 DSH Desktop 带到前台，不改变当前会话；要跳到某个会话，请点它对应的思考泡泡，或结果泡泡里的 `↗` / 「去处理」。
- 左侧思考泡泡只显示 Host 快照里的前 3 个会话（Host 内部仍跟踪最多 8 个以显示结果泡泡）；更早的会话仍在 DSH 里。
- 结果泡泡只覆盖新的完成、失败和等待确认；从插件启动时就已经完成的旧会话不会补弹泡泡，只会列在左侧。
- 「当前项目」取自最近活跃的普通会话所在的 workspace；如果你同时开着多个项目、最近只在其中一个项目里没有发过消息，新对话仍可能落在上一个活跃项目。新会话使用该 workspace 的默认代理预设，不继承某个旧会话的单独模型或临时权限。
- 新对话的输入泡泡由你手动打开，没有自动收起倒计时；发送中会禁用输入，失败时保留文字并可直接重试或取消。
- 不支持图片、附件或语音回复；只发送当前泡泡里的纯文本。
- 如果桌宠被拖到屏幕最上方，上方可能没有足够空间展示结果泡泡；这时请把角色往下拖一点，或稍后从左侧思考泡泡查看。一次出现多个结果时，结果区最高 300px，超出部分可在窗口内滚动（不显示滚动条）。
- 它是社区二创「大肥鱼」的粉色改造形象，不是 DeepSeek 官方角色。

## 开发

目录：

```text
index.js                 Host 插件：订阅会话事件、维护状态、发送回复、切回 DSH 与目标会话队列
client.js                DSH 页面内的模块：接收桌宠选中的会话并调用原生 openSession
web/                     桌宠窗口的 HTML / CSS / JS 与粉色动画素材
native/PinkWhalePet.swift 透明置顶 AppKit + WKWebView helper 源码
native/build.sh          编译 arm64 helper 到 runtime/PinkWhalePet.app
native/windows/electron/ Windows Electron helper（main.js 窗口/通信/拖拽/点击穿透，preload.js 最小桥）
native/windows/install-windows.ps1 下载 Electron 44.11.5 并安装 Windows helper
native/windows/smoke-test.cjs 用合成快照和命名管道跑 Windows helper 自检（不会发送到真实会话）
tests/result-bubble-persistence.cjs 用 headless Chrome 回归检查结果泡泡不会按时间消失、只能手动收起
scripts/recolor_assets.py 从原始动画帧生成粉色 WebP/PNG 的脚本
scripts/make_brand_assets.py 从当前头像与待机静帧重生成 icon.png 和 docs/preview.svg
runtime/                 macOS 编译产物（PinkWhalePet.app）；Windows 运行时安装到 %LOCALAPPDATA%\Programs\PinkWhalePet
docs/                    插件详情图与本地化详情
locale/                  插件页标题与说明
```

关键点：

- 核心区固定 432 × 270；右侧操作列宽 80px、`right:66px`（按钮列 x=310–342，与左侧思考泡泡 x=6–140 的空隙接近），内含三枚居中的 32×32px 圆形像素图标按钮（20×20 像素网格、20px inline SVG、`shape-rendering="crispEdges"`）：对话泡泡加号（新建对话）、窗口穿出箭头（回到 DSH）、小扫帚（清空结果泡泡）；按钮共用 `.side-btn` 的主按钮、禁用、悬停和焦点样式，并各有 `title` 与 `aria-label`。结果泡泡没有 TTL；`state.resultBubbles` 只保存 `{ shownAt }`，由小扫帚触发的 `dismissAllBubbles` 负责手动清空。页面在结果泡泡出现/展开时计算所需高度，用 `resize` bridge 消息让原生窗口向上长高；点小扫帚收起后缩回 270。左侧思考泡泡用 `web/assets/thought-bubble.svg` 作 134×36 像素底：`#fff2f9` 浅粉底、`#f3bed5` 浅粉阶梯描边、近白内高光和低透明度硬边偏移阴影；三条各自是 `.thought-bubble` 按钮，间距 8px。边缘装饰由 `pixel-heart.svg` / `pixel-bow.svg` 提供，按列表位置固定分配：第一枚右上蝴蝶结、第二枚左侧爱心、第三枚左上爱心 + 右下蝴蝶结；装饰是 `aria-hidden` 且不接收鼠标，不参与命中区域。`.pet-status` 固定 112×26px，用布局居中（无 transform 和 backdrop-filter），12px 字、6px 圆点；`petStatus` 在 `updatePet` 里按状态更新文案与配色。
- Windows helper 的窗口宽度锁定为 432 DIP（最小 / 最大宽度都设为 `BASE_WIDTH`），`resizeWindow` 只改变结果泡泡所需高度，绝不从 `getBounds().width` 读回宽度再 `setBounds`；否则在 125% 缩放下反复伸缩会慢慢把窗口变宽，气泡和图标就会离角色越来越远。若旧窗口已经变宽，下一次 `resize` 或重载会纠正回 432。
- Windows 拖动也必须锁宽：`tickDrag` 不再调用 `win.setPosition`（在 125% 缩放下反复调用会让窗口变宽），而是在光标位置变化时用 `setBounds` 并始终传入常量 `BASE_WIDTH`；光标停住时直接跳过，拖动开始 / 结束再各校正一次宽度。
- Host 通过 `workspaceRegistry` 跟踪当前项目，并在 snapshot 里带上 `project { id, name, cwd }`。`create-session` / `create-session-result` bridge 消息负责新建对话：创建会话（当前项目 workspace 或同 cwd）、发送第一句话、把新会话加入思考泡泡列表；`newChatBtn`、`startCompose`、`sendCompose`、`handleCreateSessionResult` 在 `web/app.js` 里。
- 精确切会话由 Host 与 Client 两半配合：`open-dsh` 带会话 id 时，`PetHost.openDsh` 把目标放进 30 秒有效的内存队列（`openDsh(null)` 不排队）；Host 用 `ctx.connection.fetch.register` 暴露 `/api/pink-whale-pet.open-session`，Client 的 `client.js` 通过长轮询取到目标后调用 `ctx.uiWorkspace.openSession(sessionId)`，再回传确认。取件和确认都走 DSH 现有的所有者鉴权链路；没有改 DSH 安装包、没有使用 AppleScript。失败原因写到调试日志。
- Windows 上 Host 与 helper 不在 stdin 上通信，而是由 Host 生成一次性命名管道名（`\\.\pipe\dsh-pink-whale-pet-<pid>-<uuid>`），通过 `PINK_WHALE_IPC` 交给 helper；helper 用 `net.createServer` 监听，Host 用 `net.createConnection` 连接。消息仍是按行分隔的 JSON。`spawnHelper` 在交给 helper 的环境里删掉 `ELECTRON_RUN_AS_NODE`，否则 Electron 会退回 Node 模式。
- 拖动由页面 `pointerdown` 启动并捕获指针，只向原生发 `drag-start` / `drag-end`。原生用 `NSEvent.mouseLocation` 和 `NSEvent.pressedMouseButtons` 在全局屏幕坐标里按 120Hz 更新窗口，所以跨 Retina（2×）和非 Retina（1×）显示器时不会受 DOM `screenX/Y` 的缩放或原点跳变影响；鼠标松开由原生检测并保存位置。WKWebView 丢失 pointer capture 不再中止拖动，原生收尾会发 `drag-ended` 让页面清除抓取样式。`move-by` 仍被接受但会被忽略；不要把拖动交给 `NSView.mouseDown` 或 `performDrag`，WKWebView 的内部子视图会先吃掉鼠标事件。
- 小扫帚图标只清掉当前结果泡泡，不删除会话；角色右上角的小粉色 `×` 发 `quit-pet` 给 Host，Host 停止 helper 并抑制本次插件激活期间的自动重启。
- 重建 helper：`bash native/build.sh`。
- 重新生成粉色动画（需要 Python 3、Pillow、numpy；`--download` 会从固定版本补齐源帧）：

```bash
PINK_WHALE_FRAMES=/path/to/flat-frames python3 scripts/recolor_assets.py
# 或者：python3 scripts/recolor_assets.py --download
```

角色换色后，再重建插件图标和详情图：

```bash
python3 scripts/make_brand_assets.py
```

改完在 DSH 插件页开关一次「粉粉鱼桌宠」。调试窗口时可用环境变量 `PINK_WHALE_PREVIEW_BG=1` 把窗口背景临时设为不透明浅粉色，便于截图核对；正常启动不受影响。

## 致谢与许可

- 代码：MIT，`LICENSE`。
- 角色动画：来自 MIT 许可的 [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 动画，经 [QCYTSN/dsh-dafeiyu](https://github.com/QCYTSN/dsh-dafeiyu) 转成透明 WebP；本项目截取 6 组动作，把原冷色头发、服装和点缀重上色为粉发粉衣（保留肤色与绿色工具图标）；`thinking` 去掉了 100–203 帧那一段飘动的彩色泡泡，保留托腮、问号、眨眼与回落，`working` 的三个工具泡泡底色改为 baby pink、内部工具保留原色。完整来源和许可证见 `ASSET_LICENSE.md`。
- Windows helper 运行时：官方 [Electron 44.11.5](https://github.com/electron/electron/releases/tag/v44.11.5)（MIT），由安装脚本下载到本机用户程序目录；许可证随运行时目录的 `LICENSE` 和 `LICENSES.chromium.html` 保留。
- 角色「大肥鱼」是社区二创拟人形象，非 DeepSeek 官方角色；本项目为非官方插件。
