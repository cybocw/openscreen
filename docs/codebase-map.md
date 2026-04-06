# OpenScreen 代码地图

## 1. 推荐阅读顺序

如果是第一次接手这个项目，建议按下面顺序阅读:

1. `package.json`
2. `electron/main.ts`
3. `electron/windows.ts`
4. `electron/preload.ts`
5. `electron/ipc/handlers.ts`
6. `src/App.tsx`
7. `src/components/video-editor/VideoEditor.tsx`
8. `src/components/video-editor/VideoPlayback.tsx`
9. `src/components/video-editor/timeline/TimelineEditor.tsx`
10. `src/components/video-editor/SettingsPanel.tsx`
11. `src/lib/exporter/`
12. `src/components/video-editor/projectPersistence.ts`

这样可以先建立运行时框架，再进入编辑与导出核心。

## 2. 目录级地图

### `electron/`

- `main.ts`: 应用生命周期、菜单、托盘、权限、窗口调度
- `windows.ts`: 三类窗口的创建策略
- `preload.ts`: 暴露 `window.electronAPI`
- `ipc/handlers.ts`: 主进程能力聚合点
- `i18n.ts`: 主进程文案

### `src/components/launch/`

- `LaunchWindow.tsx`: HUD 录制入口与控制界面
- `SourceSelector.tsx`: 桌面源选择窗口

### `src/components/video-editor/`

- `VideoEditor.tsx`: 编辑器总编排
- `VideoPlayback.tsx`: 实时预览主组件
- `SettingsPanel.tsx`: 右侧参数与导出中心
- `AnnotationSettingsPanel.tsx`: 注释编辑子面板
- `ExportDialog.tsx`: 导出对话框
- `projectPersistence.ts`: 项目保存/加载格式
- `types.ts`: 编辑器核心类型定义

### `src/components/video-editor/timeline/`

- `TimelineEditor.tsx`: 时间线核心
- `TimelineWrapper.tsx`: `dnd-timeline` 包装层
- `Item.tsx` / `Row.tsx` / `Subrow.tsx`: 时间线 UI 基元
- `KeyframeMarkers.tsx`: keyframe 可视化与拖拽
- `zoomSuggestionUtils.ts`: 自动 zoom 建议算法

### `src/lib/exporter/`

- `streamingDecoder.ts`: 流式解码
- `frameRenderer.ts`: 离屏画面合成
- `videoExporter.ts`: 视频导出总流程
- `gifExporter.ts`: GIF 导出
- `muxer.ts`: MP4 封装
- `annotationRenderer.ts`: 注释绘制
- `types.ts`: 导出内部类型

### `src/hooks/`

- `useScreenRecorder.ts`: 录制链路核心
- `useEditorHistory.ts`: 撤销/重做
- `useCameraDevices.ts`: 摄像头设备发现

### `src/contexts/`

- `I18nContext.tsx`: 渲染层国际化
- `ShortcutsContext.tsx`: 快捷键上下文与配置

## 3. 关键数据流地图

### 录制到编辑

```text
SourceSelector / LaunchWindow
  -> useScreenRecorder
  -> MediaRecorder + AudioContext mix
  -> electronAPI.storeRecordedSession
  -> electron/ipc/handlers.ts
  -> userData/recordings/*.webm + *.session.json + *.cursor.json
  -> currentRecordingSession
  -> VideoEditor
```

### 编辑到导出

```text
VideoEditor state
  -> VideoPlayback (实时预览)
  -> projectPersistence (项目保存/恢复)
  -> videoExporter / gifExporter
  -> frameRenderer + decoder + encoder + muxer
  -> MP4 / GIF
```

## 4. 核心模块解读

### `VideoEditor.tsx`

这里像一个应用内控制塔，负责:

- 装配主视频和 webcam 视频
- 管理选中对象和编辑状态
- 协调时间线、预览、设置面板、导出面板
- 触发项目保存与恢复
- 串联撤销重做

修改这里时要特别小心，因为任何“只是加个小功能”的改动都可能影响多个子系统。

### `TimelineEditor.tsx`

这个文件最适合从“规则引擎”角度理解，而不是仅当作一个 UI 组件。它不仅画时间线，还定义了:

- 区间新增规则
- 区间重叠规则
- 时间范围缩放规则
- 快捷键行为
- 自动 zoom 推荐策略接入点

### `SettingsPanel.tsx`

这个文件既是参数面板，也是多个编辑功能的落点:

- zoom/trim/speed/annotation 的局部编辑入口
- 背景与视觉效果编辑入口
- crop modal 的 UI 入口
- 导出参数配置入口

如果后续要做功能拆分，这是优先级很高的重构点。

### `VideoPlayback.tsx` 与 `frameRenderer.ts`

这两个文件共同定义了“最终画面长什么样”，但一个面向实时预览，一个面向导出。后续任何视觉效果增强都最好同步检查这两处。

## 5. 复杂度热点

按大文件和职责密度看，后续开发最容易出问题的区域如下:

| 热点 | 原因 |
| --- | --- |
| `src/components/video-editor/VideoEditor.tsx` | 业务状态和调度集中 |
| `src/components/video-editor/timeline/TimelineEditor.tsx` | 交互规则多，用户操作路径复杂 |
| `src/components/video-editor/VideoPlayback.tsx` | 图形预览与布局逻辑复杂 |
| `src/components/video-editor/SettingsPanel.tsx` | 面板职责过广，props 太多 |
| `electron/ipc/handlers.ts` | 主进程能力面过宽 |
| `src/lib/exporter/frameRenderer.ts` | 视觉输出一致性风险高 |

## 6. 维护时的注意事项

- 任何与文件读取相关的修改，都要检查 `electron/ipc/handlers.ts` 里的 approved path 逻辑。
- 任何与编辑器视觉效果相关的修改，都要同时检查 `VideoPlayback.tsx` 和 `frameRenderer.ts`。
- 任何新增编辑区间类型的需求，都会同时影响:
  - `types.ts`
  - `VideoEditor.tsx`
  - `TimelineEditor.tsx`
  - `projectPersistence.ts`
  - 导出链路
- 任何新增快捷键，都可能影响 `ShortcutsContext.tsx`、时间线行为和设置面板提示。

## 7. 适合继续深挖的方向

如果后续还要继续做第二轮研究，建议优先深挖:

1. `VideoEditor.tsx` 的状态分层方式
2. `VideoPlayback.tsx` 与 `frameRenderer.ts` 的共享抽象机会
3. `electron/ipc/handlers.ts` 的安全边界与测试策略
4. 自动 zoom suggestion 的算法参数与效果质量
5. `.openscreen` 项目格式的兼容策略
