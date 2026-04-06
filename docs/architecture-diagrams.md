# OpenScreen 架构图与模块依赖图

本文档补充可视化视角，重点回答三个问题:

- 运行时到底有哪些进程和窗口，它们如何协作
- 录制、编辑、导出三条主链路如何流转
- 代码层面哪些模块依赖最强，后续改动应该优先看哪里

## 1. 运行时总览

```mermaid
flowchart TB
    User[User]
    subgraph ElectronApp[OpenScreen Electron App]
        Main[Main Process\n`electron/main.ts`]
        Preload[Preload Bridge\n`electron/preload.ts`]
        HUD[HUD Overlay Window\n`windowType=hud-overlay`]
        Selector[Source Selector Window\n`windowType=source-selector`]
        Editor[Editor Window\n`windowType=editor`]
    end

    subgraph LocalSystem[Local OS / Filesystem]
        Desktop[Desktop Sources]
        MediaDevices[Microphone / Camera / System Audio]
        Recordings[`userData/recordings`]
        Shortcuts[`userData/shortcuts.json`]
        ProjectFiles[`.openscreen` project files]
    end

    User --> HUD
    User --> Selector
    User --> Editor

    HUD --> Preload
    Selector --> Preload
    Editor --> Preload
    Preload --> Main

    Main --> Desktop
    Main --> Recordings
    Main --> Shortcuts
    Main --> ProjectFiles
    Editor --> MediaDevices
```

解读:

- OpenScreen 在代码上是单 Renderer 入口，但运行时是一个主进程加三个窗口。
- 主进程负责文件系统、桌面源、项目保存、录制落盘、快捷键持久化等系统级能力。
- Editor 窗口既依赖主进程能力，也直接依赖浏览器媒体能力，例如 `getUserMedia`、`MediaRecorder`、`AudioContext`。

## 2. 窗口与进程职责分解

```mermaid
flowchart LR
    Main[Main Process]
    HUD[HUD Overlay]
    Selector[Source Selector]
    Editor[Editor]

    Main -->|create / show / menu / tray| HUD
    Main -->|create / close / source flow| Selector
    Main -->|create / menu / unsaved protection| Editor

    HUD -->|open source picker| Selector
    HUD -->|open editor after capture| Editor
    Selector -->|selected source metadata| HUD
    Editor -->|load/save/export requests| Main
```

职责摘要:

- `HUD Overlay`
  - 录制入口
  - 展示录制状态
  - 负责把用户带入 source selector 或 editor
- `Source Selector`
  - 枚举桌面源
  - 返回用户选中的屏幕/窗口
- `Editor`
  - 预览
  - 时间线编辑
  - 项目保存/加载
  - 导出 MP4/GIF
- `Main Process`
  - 管生命周期、菜单、托盘、权限和 IPC
  - 统一持久化素材与项目

## 3. 录制链路图

```mermaid
sequenceDiagram
    participant User
    participant Selector as Source Selector
    participant Editor as Renderer / useScreenRecorder
    participant Browser as Browser Media APIs
    participant Main as IPC Handlers
    participant FS as recordings directory

    User->>Selector: 选择桌面源
    Selector-->>Editor: 返回 source id / display info
    Editor->>Browser: getUserMedia(screen)
    Editor->>Browser: getUserMedia(mic / webcam)
    Editor->>Browser: AudioContext 混音
    Editor->>Browser: MediaRecorder 开始录制
    Browser-->>Editor: WebM chunks
    User->>Editor: 停止录制
    Editor->>Editor: fixWebmDuration + 组装 cursor telemetry
    Editor->>Main: storeRecordedSession(...)
    Main->>FS: 写入 screen/webcam/session/cursor 文件
    Main-->>Editor: 返回 RecordingSession
    Editor-->>User: 进入可编辑状态
```

录制产物依赖关系:

```text
screen.webm
webcam.webm (optional)
session.json
cursor.json
    -> 共同组成一次 recording session
    -> 被 VideoEditor / auto zoom suggestion / project persistence 继续消费
```

## 4. 编辑器内部模块依赖图

```mermaid
flowchart TB
    Editor[VideoEditor]

    History[useEditorHistory]
    Persistence[projectPersistence]
    Playback[VideoPlayback]
    Settings[SettingsPanel]
    Timeline[TimelineEditor]
    ExportUI[ExportDialog / export state]
    Shortcuts[ShortcutsContext]
    Session[RecordingSession media]

    Editor --> History
    Editor --> Persistence
    Editor --> Playback
    Editor --> Settings
    Editor --> Timeline
    Editor --> ExportUI
    Editor --> Shortcuts
    Editor --> Session

    Timeline --> Shortcuts
    Settings --> Shortcuts
    Playback --> Session
    Persistence --> Session
```

关键说明:

- `VideoEditor` 是编排枢纽，几乎所有高价值模块都围绕它组织。
- `TimelineEditor` 和 `SettingsPanel` 主要负责“修改状态”。
- `VideoPlayback` 主要负责“消费状态并预览结果”。
- `projectPersistence` 负责“把状态稳定地落盘和恢复”。
- `useEditorHistory` 横切影响很多编辑动作，因此任何新增编辑能力都要考虑 undo/redo。

## 5. 编辑器状态模型图

```mermaid
flowchart LR
    Media[Media Inputs\nscreen / webcam / cursor telemetry]
    Regions[Temporal Regions\nzoom / trim / speed / annotation]
    Visual[Visual Config\ncrop / padding / blur / shadow / roundness / wallpaper]
    Layout[Layout Config\naspect ratio / webcam layout / webcam mask]
    Export[Export Config\nformat / quality / gif settings]

    Media --> EditorState[Editor State]
    Regions --> EditorState
    Visual --> EditorState
    Layout --> EditorState
    Export --> EditorState

    EditorState --> Playback[VideoPlayback]
    EditorState --> Save[projectPersistence]
    EditorState --> Exporters[videoExporter / gifExporter]
```

这里的设计思想不是轨道式剪辑，而是“单段主素材 + 一组声明式变换”。

这使项目在以下场景下效率很高:

- 产品演示视频
- UI 操作讲解
- 带自动聚焦的录屏讲解

但如果未来要做复杂多轨道编辑，这套模型会遇到扩展边界。

## 6. 时间线模块依赖图

```mermaid
flowchart TB
    TimelineEditor[TimelineEditor]
    Dnd[dnd-timeline]
    Keyframes[KeyframeMarkers]
    ZoomUtils[zoomSuggestionUtils]
    Shortcuts[shortcut helpers]
    Rows[Row / Item / Subrow / TimelineWrapper]

    TimelineEditor --> Dnd
    TimelineEditor --> Keyframes
    TimelineEditor --> ZoomUtils
    TimelineEditor --> Shortcuts
    TimelineEditor --> Rows
```

时间线承担的不是单纯展示，而是几类交互规则的组合:

- 可视范围缩放与滚动
- playhead 拖动
- region 新增、拖拽、拉伸
- overlap 检测
- annotation 选择切换
- 自动 zoom 建议
- 快捷键驱动删除与创建

因此它更像“编辑规则引擎 + UI 壳层”。

## 7. 预览与导出双渲染结构

```mermaid
flowchart LR
    State[Editor State]
    Playback[VideoPlayback\nPixiJS preview]
    FrameRenderer[frameRenderer\nOffscreen composition]
    MP4[videoExporter + VideoEncoder + mediabunny]
    GIF[gifExporter + gif.js]

    State --> Playback
    State --> FrameRenderer
    FrameRenderer --> MP4
    FrameRenderer --> GIF
```

这是当前代码库里最值得长期关注的依赖关系之一:

- `VideoPlayback` 负责实时交互体验
- `frameRenderer` 负责最终导出合成
- 两者都要理解同一套编辑语义

潜在风险:

- 裁剪、缩放、背景、阴影、模糊、annotation、webcam 布局规则容易双份维护
- 一旦实现细节不一致，就会出现“预览看起来对，导出结果不一样”

建议后续把共享的视觉计算规则继续往更底层抽离。

## 8. MP4 / GIF 导出流水线

### 8.1 MP4 导出

```mermaid
flowchart LR
    SourceVideo[Source video]
    Decoder[streamingDecoder\nweb-demuxer + VideoDecoder]
    Compose[frameRenderer]
    Encoder[VideoEncoder]
    Muxer[muxer / mediabunny]
    MP4[MP4 file]

    SourceVideo --> Decoder
    Decoder --> Compose
    Compose --> Encoder
    Encoder --> Muxer
    Muxer --> MP4
```

### 8.2 GIF 导出

```mermaid
flowchart LR
    SourceVideo[Source video]
    Decoder[streamingDecoder]
    Compose[frameRenderer]
    GifWorker[gif.js worker]
    GifFile[GIF file]

    SourceVideo --> Decoder
    Decoder --> Compose
    Compose --> GifWorker
    GifWorker --> GifFile
```

导出链路特点:

- 它不是 DOM 截图式导出，而是显式解码、合成、编码
- 技术路线更接近真正的视频处理流水线
- 后续继续提升画质或添加格式时，基础比较扎实

## 9. 持久化与安全边界图

```mermaid
flowchart TB
    Renderer[Renderer]
    Preload[preload bridge]
    IPC[ipc handlers]
    Approved[approvedPaths / trusted dirs]
    Files[local files]

    Renderer --> Preload
    Preload --> IPC
    IPC --> Approved
    Approved --> Files
```

边界解读:

- Renderer 不直接任意读取本地文件，而是通过 preload 暴露的受控 API 访问主进程能力
- 主进程会对部分媒体路径做 approve / allowlist 约束
- 项目加载时，会尝试仅批准项目目录和 recordings 目录中的相关素材

需要特别关注的点:

- `electron/windows.ts` 的 editor 窗口启用了 `webSecurity: false`
- 这会削弱渲染层默认的 Web 安全边界
- 如果后续支持更复杂的外部输入，需要重新评估

## 10. 代码热点依赖图

```text
VideoEditor.tsx
  |- TimelineEditor.tsx
  |- SettingsPanel.tsx
  |- VideoPlayback.tsx
  |- projectPersistence.ts
  |- useEditorHistory.ts
  |- exporter/*

electron/ipc/handlers.ts
  |- file dialogs
  |- project load/save
  |- recorded session storage
  |- path approval
  |- cursor telemetry
  |- shortcuts persistence

frameRenderer.ts
  |- annotationRenderer.ts
  |- exporter types
  |- shared visual rules with preview side
```

改动优先检查建议:

- 改录制: 先看 `src/hooks/useScreenRecorder.ts`、`electron/ipc/handlers.ts`
- 改编辑状态: 先看 `src/components/video-editor/VideoEditor.tsx`
- 改时间线行为: 先看 `src/components/video-editor/timeline/TimelineEditor.tsx`
- 改视觉效果: 同时看 `src/components/video-editor/VideoPlayback.tsx` 和 `src/lib/exporter/frameRenderer.ts`
- 改项目格式: 同时看 `src/components/video-editor/projectPersistence.ts` 和相关测试

## 11. 一句话总结

OpenScreen 的结构可以概括成:

```text
Electron 主进程负责系统边界
React 编辑器负责状态编排
Timeline + Settings 负责修改状态
PixiJS 预览负责即时反馈
WebCodecs 导出链路负责把视觉语义落成成品
```

也正因为如此，后续最值得持续治理的，是三个交汇点:

- `VideoEditor.tsx` 的状态编排复杂度
- `VideoPlayback.tsx` 与 `frameRenderer.ts` 的一致性
- `electron/ipc/handlers.ts` 的边界与可维护性
