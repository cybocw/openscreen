# OpenScreen 项目深入研究

## 1. 研究范围与结论摘要

本次研究基于 2026-04-06 的仓库状态，对 OpenScreen 的 Electron 主进程、React 渲染层、录制链路、编辑器状态模型、时间线交互、实时预览、导出系统、持久化格式和工程化现状做了通读和归纳。

核心结论:

- 这是一个面向产品演示/讲解视频场景的桌面录屏与轻量后期编辑工具，可以理解为开源版 Screen Studio 风格产品。
- 项目采用 Electron + React + TypeScript 单仓模式，主进程负责系统能力和文件访问，Renderer 负责 UI，PixiJS 负责高性能预览，WebCodecs 负责导出编码。
- 应用虽然只有一个 Renderer 入口，但实际上通过 `windowType` 切分为三个工作窗口: HUD 录制悬浮层、录制源选择器、编辑器。
- 业务主线非常清晰: 录制素材 -> 写入 recordings 目录和 session manifest -> 进入编辑器 -> 保存 `.openscreen` 项目 -> 导出 MP4/GIF。
- 代码复杂度明显集中在少数超大文件，尤其是 `src/components/video-editor/VideoEditor.tsx`、`src/components/video-editor/timeline/TimelineEditor.tsx`、`src/components/video-editor/VideoPlayback.tsx`、`src/components/video-editor/SettingsPanel.tsx` 和 `electron/ipc/handlers.ts`。
- 工程层面已经有不错的文件访问边界控制与项目格式归一化，但仍存在明显风险点，例如 `electron/windows.ts` 中编辑器窗口开启了 `webSecurity: false`，以及预览渲染与导出渲染存在逻辑双份实现的维护成本。

## 2. 项目定位与技术栈

### 2.1 产品定位

从 README、窗口设计和编辑功能判断，OpenScreen 的目标不是替代完整 NLE，而是覆盖以下高频工作流:

- 快速录制桌面演示、软件操作、产品介绍视频
- 在录屏后做轻量剪辑而不是复杂轨道剪辑
- 为讲解视频补充自动聚焦、镜头缩放、裁剪、背景、注释、摄像头布局等演示强化能力
- 输出适合分享的 MP4 或 GIF

### 2.2 技术栈概览

- 桌面壳层: Electron
- 前端框架: React 18 + TypeScript
- 构建: Vite + `tsc`
- UI 基础: Tailwind CSS + Radix UI
- 实时预览渲染: PixiJS
- 时间线: `dnd-timeline`
- 视频导出: WebCodecs `VideoDecoder` / `VideoEncoder`
- 视频封装: `mediabunny`
- GIF 导出: `gif.js`
- 视频解析辅助: `web-demuxer`
- 代码质量: Biome
- 单元测试: Vitest
- E2E: Playwright

### 2.3 关键 npm scripts

`package.json` 中最重要的脚本如下:

- `npm run dev`: 启动前端开发环境
- `npm run build-vite`: 执行 TypeScript 检查并打 Vite 包
- `npm run build`: 构建桌面应用并交给 `electron-builder`
- `npm run lint`: 使用 Biome 做静态检查
- `npm test`: 使用 Vitest 执行测试
- `npm run test:e2e`: 运行 Playwright 端到端测试

注意: 仓库声明的引擎版本为 Node `22.22.1` 和 npm `10.9.4`，而本次研究环境实际为 Node `24.14.1` 与 npm `11.11.0`。依赖可以安装，但存在可复现性和环境一致性风险。

## 3. 代码组织与运行时架构

### 3.1 顶层目录职责

- `electron/`: Electron 主进程、窗口创建、预加载脚本、IPC 注册与主进程国际化
- `src/`: Renderer 应用代码
- `src/components/launch/`: HUD 和录制源选择相关 UI
- `src/components/video-editor/`: 编辑器主体、设置面板、时间线、预览、导出 UI
- `src/lib/exporter/`: 导出所需的解码、合成、编码、封装实现
- `src/hooks/`: 录制、设备、编辑历史等 React hooks
- `src/contexts/`: i18n、快捷键等全局上下文
- `tests/`: Playwright E2E 测试

### 3.2 单入口、多窗口

`src/App.tsx` 是 Renderer 的唯一入口，但它根据 URL 查询参数 `windowType` 决定渲染哪一个窗口内容:

- `hud-overlay` -> `LaunchWindow`
- `source-selector` -> `SourceSelector`
- `editor` -> `VideoEditor`

这意味着项目在代码组织上是一个前端应用，但在产品运行时是三个窗口共同协作的桌面工具。

### 3.3 主进程职责分层

主进程的职责主要分布在以下文件:

- `electron/main.ts`
  - 应用启动和生命周期管理
  - 菜单与托盘
  - 未保存项目保护
  - 权限初始化
  - recordings 目录准备
- `electron/windows.ts`
  - 创建 HUD、Editor、Source Selector 三类窗口
- `electron/preload.ts`
  - 暴露 `window.electronAPI`，作为 Renderer 与主进程的受控桥接层
- `electron/ipc/handlers.ts`
  - 桌面源枚举、文件读写、项目保存/加载、录制结果持久化、路径审批、快捷键落盘等核心能力

### 3.4 三窗口职责

#### HUD Overlay

- 小尺寸、透明、无边框、常驻顶层
- 用于录制前后的操作控制
- 类似一个录制悬浮工具条

#### Source Selector

- 负责选择桌面录制源
- 透明窗口，单次交互感较强

#### Editor

- 主编辑工作区
- 负责预览、时间线、设置面板、导出与项目保存
- 默认最大化打开

## 4. 录制链路分析

录制逻辑主要集中在 `src/hooks/useScreenRecorder.ts`。

### 4.1 录制流程

1. 用户选择桌面源
2. Renderer 通过 `navigator.mediaDevices.getUserMedia()` 获取屏幕流
3. 如果启用系统音频和麦克风，会通过 `AudioContext` 进行混音
4. 如果启用 webcam，会额外录制一路摄像头视频
5. 录制期间通过 `MediaRecorder` 生成 WebM 数据
6. 停止录制后，对主视频调用 `fixWebmDuration` 修正时长元数据
7. Renderer 调用 `window.electronAPI.storeRecordedSession(...)`
8. 主进程将素材和元信息写入 `userData/recordings`
9. Renderer 更新当前 recording session，后续编辑器可直接消费

### 4.2 录制产物

主进程会生成一组录制会话文件:

- `recording-<timestamp>.webm`: 主屏幕视频
- `recording-<timestamp>-webcam.webm`: 可选的摄像头录制
- `recording-<timestamp>.session.json`: 会话清单
- `recording-<timestamp>.webm.cursor.json`: 鼠标轨迹遥测数据

这套设计非常关键，因为它说明项目并不是只保留一个视频文件，而是把编辑增强所需的信息也保留下来，特别是自动缩放建议依赖的 cursor telemetry。

### 4.3 录制链路的产品价值

相比纯录屏软件，OpenScreen 在录制阶段就为后续编辑埋好了数据基础:

- 录制源信息由桌面源选择阶段确定
- 光标轨迹可以驱动后续镜头聚焦建议
- 摄像头被单独录制，便于后期灵活布局而不是写死进主画面

## 5. 编辑器状态模型

`src/components/video-editor/VideoEditor.tsx` 是整个项目最重要的编排中心。它负责把素材、时间线、预览、设置面板、导出和项目持久化串联起来。

### 5.1 编辑器中的核心状态对象

OpenScreen 不是多轨道编辑器，而是围绕一段主视频加一组区间型变换进行编辑。主要状态包括:

- `zoomRegions`: 缩放区间，包含放大倍数、聚焦点、聚焦模式
- `trimRegions`: 裁剪掉的时间区间
- `speedRegions`: 变速区间
- `annotationRegions`: 注释区间，可为文本、图片、图形
- `cropRegion`: 画面裁剪区域
- `padding`, `borderRadius`, `shadowIntensity`, `motionBlurAmount`, `showBlur`: 视觉效果参数
- `aspectRatio`: 画面比例
- `webcamLayoutPreset`, `webcamMaskShape`, `webcamPosition`: 摄像头布局和遮罩参数
- `wallpaper`: 背景图、纯色或渐变
- `exportFormat`, `exportQuality`, `gifFrameRate`, `gifLoop`, `gifSizePreset`: 导出设置

这套模型有两个明显特征:

- 它偏向声明式的效果集合，而不是时间线轨道拼接
- 它可以同时为实时预览和导出提供输入

### 5.2 撤销/重做

撤销重做由 `src/hooks/useEditorHistory.ts` 提供。编辑器把高频操作收敛到统一历史记录机制中，这对于复杂交互是必要的，但也意味着 `VideoEditor.tsx` 既承担状态存储，又承担调度和历史写入，复杂度会持续升高。

### 5.3 SettingsPanel 的角色

`src/components/video-editor/SettingsPanel.tsx` 实际上是编辑器右侧配置中心，职责远不止“设置面板”。它承担了以下几类功能:

- 当前选中 zoom/trim/speed/annotation 的细粒度参数编辑
- 摄像头布局与遮罩形状切换
- 模糊、阴影、圆角、padding 等视觉效果控制
- 裁剪弹层与裁剪比例锁定
- 背景图、纯色、渐变、JPG 自定义上传
- 导出格式与参数面板
- 外链操作，如 bug 反馈和 GitHub star

几点值得记录:

- 这个文件 props 非常多，说明很多编辑状态仍然由上层 `VideoEditor.tsx` 持有，面板是一个高耦合的受控组件。
- 自定义背景图片仅接受 JPG/JPEG，并通过 `FileReader` 转成 data URL。
- 摄像头布局在竖屏比例下才开放 `vertical-stack`，说明该产品对展示视频的构图约束是经过设计的。
- crop 弹层支持数值编辑、比例预设、锁定比例和回滚快照，是一个相对完整的小型子系统。

### 5.4 TimelineEditor 的角色

`src/components/video-editor/timeline/TimelineEditor.tsx` 是时间线交互核心，职责包括:

- 基于 `dnd-timeline` 组织四条逻辑行: zoom、trim、annotation、speed
- 动态计算可视范围和时间刻度
- 支持拖拽、缩放、playhead 拖动和选中
- 约束 region 重叠关系
- 处理新增/删除快捷键
- 支持 keyframe marker
- 支持基于 cursor telemetry 的自动 zoom 建议

具体观察:

- zoom、trim、speed 区间都不允许真实重叠，annotation 则允许同一时刻存在多个对象。
- 时间线默认 region 长度使用“总时长 5% 与 1000ms 取较大值”的规则，兼顾短视频和长视频场景下的可操作性。
- `Tab` 可以在同一时刻重叠的 annotations 间轮换选择，且按 `zIndex` 排序，这个细节说明编辑器已经在考虑复杂注释叠加场景。
- `Delete` / `Backspace` / 自定义删除快捷键会根据当前选择删除 keyframe 或 region。
- 自动 zoom 建议是通过 `normalizeCursorTelemetry` 和 `detectZoomDwellCandidates` 在鼠标停留点上寻找聚焦区间，说明“自动镜头语言”是项目的重要产品卖点之一。

## 6. 实时预览链路

`src/components/video-editor/VideoPlayback.tsx` 是另一个复杂中心。

### 6.1 预览职责

它负责把编辑状态即时映射成屏幕上的最终效果，包括:

- 主视频显示
- 按缩放区间做镜头变换
- 光标自动跟随和强调
- 背景、裁剪、padding、圆角、阴影、模糊等视觉效果
- 摄像头画中画或竖向堆叠布局
- annotation overlay 的叠加

### 6.2 技术特征

- 使用 PixiJS 处理高性能预览
- 预览层已经按若干 util 拆分，例如 `zoomTransform.ts`、`cursorFollowUtils.ts`、`layoutUtils.ts`、`overlayUtils.ts`
- 尽管做了 util 分拆，主组件仍然很大，说明预览是产品体验的关键复杂区

### 6.3 一个重要维护风险

预览逻辑和导出逻辑都需要把同一套编辑状态转成最终画面，因此项目中同时存在:

- `VideoPlayback.tsx`: 面向实时交互的渲染实现
- `src/lib/exporter/frameRenderer.ts`: 面向导出的离屏合成实现

这意味着视觉规则很容易双份维护。只要其中一边对裁剪、阴影、模糊、摄像头布局或 annotation 的处理发生细微偏差，就可能出现“预览和导出不一致”。这是一个很值得长期治理的架构问题。

## 7. 导出系统分析

导出逻辑主要位于 `src/lib/exporter/`。

### 7.1 MP4 导出链路

相关文件:

- `streamingDecoder.ts`
- `frameRenderer.ts`
- `videoExporter.ts`
- `muxer.ts`

整体流程可以概括为:

1. 使用 `web-demuxer` + `VideoDecoder` 逐帧解码源视频
2. 使用 `FrameRenderer` 在离屏 canvas 上还原最终画面
3. 使用 `VideoEncoder` 编码为视频帧流
4. 使用 mediabunny 封装为 MP4

这个设计体现出两个优点:

- 导出不依赖浏览器页面截图，而是走较标准的帧级处理路径
- 未来继续扩展高质量导出、不同封装格式或更精确的时间处理会比较自然

### 7.2 GIF 导出链路

GIF 由 `gifExporter.ts` 负责，核心方式是:

- 按导出时间线逐帧生成 canvas 内容
- 将帧送入 `gif.js` worker
- 按 frame rate 和尺寸 preset 输出 GIF

`SettingsPanel.tsx` 中也可以看到 GIF 导出暴露了:

- 帧率选择
- 尺寸预设
- 是否循环

### 7.3 导出层的核心价值

导出系统不是简单转码，而是把编辑器里的视觉语义真正落盘成成品视频。也就是说，OpenScreen 的真正核心壁垒不只是录制，而是“把演示风格参数变成输出画面”的能力。

## 8. 数据持久化与文件格式

### 8.1 `.openscreen` 项目格式

项目持久化位于 `src/components/video-editor/projectPersistence.ts`。

当前项目版本:

- `PROJECT_VERSION = 2`

数据形态大致为:

```json
{
  "version": 2,
  "media": {
    "screenVideoPath": "...",
    "webcamVideoPath": "..."
  },
  "editor": {
    "wallpaper": "...",
    "zoomRegions": [],
    "trimRegions": [],
    "speedRegions": [],
    "annotationRegions": [],
    "cropRegion": { "x": 0, "y": 0, "width": 1, "height": 1 },
    "aspectRatio": "16:9"
  }
}
```

### 8.2 兼容与归一化设计

`projectPersistence.ts` 的一个优点是做了较系统的 normalize:

- 支持从旧的 `videoPath` 字段恢复到新的 `media` 结构
- 支持将文件路径和 `file://` URL 做互转
- 对 zoom、trim、speed、annotation、crop 等字段做边界收敛
- 对枚举型配置做 fallback

这使项目文件具备一定的向后兼容和容错能力。

### 8.3 附加持久化点

除 `.openscreen` 项目外，项目还会把其他用户态数据保存在不同位置:

- 录制素材: `app.getPath("userData")/recordings`
- 快捷键: `app.getPath("userData")/shortcuts.json`
- 某些 Renderer 偏好: `localStorage`

## 9. IPC、安全边界与桌面能力

### 9.1 做得比较好的部分

`electron/ipc/handlers.ts` 中存在比较明确的路径审批机制:

- 用户通过文件选择器显式选中的路径会被加入 approved set
- 项目加载时会尝试只批准项目目录和 recordings 目录中的相关媒体
- 某些读取操作会拒绝超出允许范围的路径

这说明作者已经意识到 Electron 应用不应该无边界读取本机文件。

### 9.2 明显风险点

`electron/windows.ts` 中编辑器窗口配置了:

- `nodeIntegration: false`
- `contextIsolation: true`
- 但同时 `webSecurity: false`

前两项是加分项，但 `webSecurity: false` 会降低渲染层的 Web 安全边界，是当前最值得记录的风险点之一。如果应用后续引入更多外部资源、富文本或可注入内容，这会放大攻击面。

### 9.3 权限处理

主进程在 `electron/main.ts` 中显式放行了以下权限:

- `media`
- `audioCapture`
- `microphone`
- `videoCapture`
- `camera`

同时在 macOS 上关闭了 `MacCatapLoopbackAudioForScreenShare` 相关特性，以适配开发态录屏音频权限限制。这说明项目对跨平台录制的现实问题有一定经验沉淀。

## 10. 国际化、快捷键与用户体验细节

### 10.1 国际化

项目同时覆盖 Renderer 和 Main 两套 i18n:

- Renderer: `src/contexts/I18nContext.tsx`、`src/i18n/config.ts`
- Main: `electron/i18n.ts`

已支持语言:

- `en`
- `zh-CN`
- `es`

这使得菜单、对话框和编辑器界面可以保持一致的多语言体验。

### 10.2 快捷键

- 编辑器由 `ShortcutsProvider` 统一管理快捷键上下文
- 自定义快捷键配置存储到 Electron `userData/shortcuts.json`
- 时间线中很多操作都支持自定义快捷键触发

### 10.3 字体与演示体验

`src/App.tsx` 在初始化时会加载自定义字体，结合 annotation 和品牌化背景能力，说明项目非常关注“输出视频的观感”，而不仅仅是功能完成。

## 11. 测试与工程现状

### 11.1 现有测试覆盖

当前仓库中可以看到以下测试类型:

- 单元测试
  - `src/lib/exporter/gifExporter.test.ts`
  - `src/lib/exporter/streamingDecoder.test.ts`
  - `src/lib/exporter/gradientParser.test.ts`
  - `src/lib/__tests__/frameStepNavigation.test.ts`
  - `src/lib/compositeLayout.test.ts`
  - `src/hooks/useCameraDevices.test.ts`
  - `src/components/video-editor/projectPersistence.test.ts`
- E2E 测试
  - `tests/e2e/gif-export.spec.ts`

### 11.2 测试分布特征

现有测试更多集中在:

- 底层工具函数
- 导出相关逻辑
- 项目持久化

相对欠缺的部分包括:

- 主进程 IPC handler 的系统性测试
- 录制链路的集成测试
- `VideoEditor` / `TimelineEditor` / `SettingsPanel` 这种高复杂 UI 的交互测试
- “预览结果与导出结果一致性”的验证

### 11.3 工程可维护性观察

项目整体可读性尚可，但复杂度高度集中，带来几个维护问题:

- 单文件体积过大，后续功能追加很容易引入状态耦合
- 预览与导出存在规则重复实现的可能
- Renderer 大量核心状态仍集中在 `VideoEditor.tsx`
- 主进程 IPC 职责面较宽，未来容易进一步膨胀

## 12. 关键热点文件

按代码规模和职责密度看，以下文件是后续维护时最需要谨慎处理的热点:

| 文件 | 角色 | 观察 |
| --- | --- | --- |
| `src/components/video-editor/VideoEditor.tsx` | 编辑器总编排 | 状态和事件高度集中，是整个应用的业务枢纽 |
| `src/components/video-editor/timeline/TimelineEditor.tsx` | 时间线交互核心 | 拖拽、缩放、快捷键、自动 zoom 建议都在这里 |
| `src/components/video-editor/VideoPlayback.tsx` | 实时预览核心 | Pixi 渲染、布局、视觉效果、光标逻辑集中 |
| `src/components/video-editor/SettingsPanel.tsx` | 参数与导出控制中心 | 表单与交互面广，props 多、耦合高 |
| `electron/ipc/handlers.ts` | 主进程能力总入口 | 文件读写、项目、录制、审批、快捷键均在此 |
| `src/lib/exporter/frameRenderer.ts` | 导出画面合成器 | 与实时预览之间存在规则同步风险 |
| `src/hooks/useScreenRecorder.ts` | 录制链路核心 hook | 多路媒体、混音、录制状态与收尾逻辑复杂 |

## 13. 改进建议

### 13.1 中短期建议

1. 先治理安全边界
   - 评估 `webSecurity: false` 的必要性，尽量收紧到默认安全配置
   - 把所有必须的本地文件访问继续收敛到 preload + IPC 白名单

2. 降低超大组件复杂度
   - 从 `VideoEditor.tsx` 中拆出独立的项目管理、导出管理、选中态管理、播放态管理 hooks
   - 把 `SettingsPanel.tsx` 拆成 effects、background、export、webcam、crop 等子面板
   - 把 `TimelineEditor.tsx` 进一步拆出快捷键控制、region 创建规则、自动 zoom 建议策略

3. 建立预览/导出一致性基线
   - 抽取共享的布局与视觉计算层，减少 `VideoPlayback.tsx` 和 `frameRenderer.ts` 双份规则
   - 为关键效果建立 golden-frame 测试

4. 强化测试
   - 给 IPC handlers 增加更细的单元测试或集成测试
   - 增加项目加载/保存回归测试
   - 为 zoom suggestion、annotation overlap、crop modal 等复杂交互补充测试

### 13.2 长期建议

- 如果后续功能继续扩张，建议逐步把“状态管理层”和“渲染层”剥离，减少 UI 文件直接承担业务规则。
- 如果未来考虑更多模板化输出、品牌皮肤、批量导出，当前的声明式编辑模型是可以继续演进的，但前提是先把核心规则抽象得更干净。

## 14. 总结

OpenScreen 的真正价值不只是录屏，而是把“演示型视频的视觉语言”产品化了: 自动聚焦、轻剪辑、背景包装、摄像头布局、注释和快速导出都围绕一个很明确的使用场景服务。

从代码角度看，这个项目已经具备清晰的业务主链和不错的技术选型，尤其是:

- 使用 Electron 处理桌面能力
- 使用 React 组织编辑 UI
- 使用 PixiJS 负责预览
- 使用 WebCodecs 构建导出流水线

但与此同时，项目也进入了一个典型的“第二阶段”维护区间: 功能已经够丰富，后续瓶颈会更多体现在架构治理、复杂度控制、安全边界与测试体系上。

如果后续要继续做深入改造，建议优先围绕以下三件事展开:

- 收紧安全边界
- 拆分超大核心文件
- 建立预览与导出的一致性测试基线
