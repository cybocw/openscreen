# OpenScreen 重构优先级路线图

本文档不是产品 roadmap，而是基于当前代码结构和工程风险整理出的技术治理路线图。

目标有四个:

- 先降低明显风险
- 再控制核心模块复杂度
- 同步补齐测试与一致性验证
- 最后为后续功能扩展留出更稳定的结构空间

## 1. 现状判断

结合现有研究，当前最值得优先处理的问题主要集中在四类:

### 1.1 安全边界

- `electron/windows.ts` 中 editor 窗口开启了 `webSecurity: false`
- Renderer 虽然通过 preload + IPC 访问系统能力，但后续引入更多外部资源时仍有放大风险
- 主进程路径审批逻辑已经存在，但还需要更系统的测试兜底

### 1.2 复杂度集中

- `src/components/video-editor/VideoEditor.tsx`
- `src/components/video-editor/VideoPlayback.tsx`
- `src/components/video-editor/SettingsPanel.tsx`
- `src/components/video-editor/timeline/TimelineEditor.tsx`
- `electron/ipc/handlers.ts`

这些文件都承担了过多职责，新增功能时很容易继续膨胀。

### 1.3 预览与导出一致性风险

- `VideoPlayback.tsx` 和 `src/lib/exporter/frameRenderer.ts` 同时实现了大量视觉规则
- 一旦其中一边修改没有同步到另一边，就可能出现预览与导出不一致

### 1.4 测试覆盖缺口

当前测试更偏底层工具与导出模块，明显不足的区域包括:

- IPC handlers
- 录制链路集成行为
- 编辑器高复杂交互
- 预览与导出一致性

## 2. 优先级原则

建议按下面顺序推进，而不是同时大范围重构:

1. 先做高收益、低破坏的安全和边界治理
2. 再拆最容易阻塞后续开发的大文件
3. 在拆分过程中同步补测试，避免“越改越不敢动”
4. 最后再考虑更大范围的抽象统一和能力扩张

## 3. 分阶段路线图

## Phase 0: 建立基线

目标:

- 让当前系统的行为可验证
- 为后续重构提供回归基线

建议动作:

- 固定并记录推荐开发环境，优先与 `package.json` 的 Node / npm `engines` 对齐
- 在 `docs/` 中持续维护架构和模块说明，避免认知只留在代码里
- 给现有 lint、test、build 建立最小回归命令清单
- 补一个最基础的 smoke build，例如 `npm run build-vite`

完成标志:

- 新同学拿到仓库后可以按文档完成依赖安装和最小验证
- 每次重构前后都能快速确认基础行为是否被破坏

## Phase 1: 安全与边界治理

目标:

- 收紧 Electron 渲染层边界
- 明确哪些本地资源是允许被读取的

建议动作:

1. 评估 `webSecurity: false` 的真实必要性
   - 优先确认是为了解决本地媒体访问、跨源文件预览，还是历史遗留
   - 尽量恢复默认 `webSecurity`，把特殊能力收敛到 preload + IPC

2. 细化主进程文件访问策略
   - 统一梳理项目文件、录制文件、用户选择文件三类来源
   - 明确 approved path 的生命周期和清理策略

3. 给关键 IPC 加测试
   - 项目加载允许/拒绝路径
   - 二进制文件读取边界
   - cursor telemetry 读取边界

完成标志:

- editor 窗口的安全配置有明确说明，最好能移除 `webSecurity: false`
- 路径访问边界可被自动化测试覆盖

## Phase 2: 拆分 `VideoEditor.tsx`

目标:

- 降低编辑器控制塔的认知负担
- 减少状态和 UI 的直接耦合

建议拆分方向:

- `useProjectLifecycle`
  - 项目打开、保存、另存为、未保存拦截
- `useEditorSelection`
  - 当前选中 zoom/trim/annotation/speed/keyframe 的状态
- `usePlaybackState`
  - 播放、暂停、seek、当前时间、帧步进
- `useExportState`
  - 导出参数、导出状态、导出按钮行为
- `useEditorRegions`
  - zoom/trim/speed/annotation 的增删改与统一历史接入

原则:

- 先抽 hooks，不急着做跨模块大重写
- 保持对外 props 和行为尽量稳定

完成标志:

- `VideoEditor.tsx` 变成编排层而不是业务逻辑堆栈
- 常见功能改动不需要在单文件里跨越数百行追逻辑

## Phase 3: 拆分 `SettingsPanel.tsx` 和 `TimelineEditor.tsx`

目标:

- 把“超大 UI 文件”拆成更明确的功能单元

### 3.1 `SettingsPanel.tsx`

建议拆分为:

- `EffectsPanel`
- `BackgroundPanel`
- `WebcamLayoutPanel`
- `CropEditorModal`
- `ExportSettingsPanel`
- `SelectedRegionInspector`

收益:

- props 更聚焦
- 每类设置更容易单独测试
- 后续新增功能不会都堆进一个文件

### 3.2 `TimelineEditor.tsx`

建议拆分为:

- `useTimelineRange`
- `useTimelineShortcuts`
- `useRegionCreationRules`
- `useZoomSuggestions`
- `TimelineToolbar`
- `TimelineCanvas`

收益:

- 把 UI 展示、键盘行为、创建规则、算法入口拆开
- 降低新增 region 类型时的改动爆炸范围

完成标志:

- 设置面板和时间线的“规则”与“视图”边界更清晰
- 每个子模块可以独立理解和独立测试

## Phase 4: 统一预览与导出视觉规则

目标:

- 减少 `VideoPlayback.tsx` 和 `frameRenderer.ts` 的双份规则
- 建立“看起来一样”和“导出出来也一样”的技术基础

建议动作:

1. 抽共享视觉计算层
   - crop 结果
   - webcam layout 结果
   - background / padding / roundness / shadow 的几何参数
   - annotation 布局与坐标换算

2. 约定预览层与导出层各自负责什么
   - 共享层只产出几何与样式参数
   - 预览层负责实时渲染适配
   - 导出层负责离屏逐帧合成

3. 补一致性测试
   - 关键视觉场景做 golden frame
   - 至少覆盖 crop、zoom、background、webcam、annotation

完成标志:

- 新增视觉效果时，不需要分别在两套系统里手工复制规则
- 预览和导出的差异可以通过测试尽早发现

## Phase 5: 强化录制与导出可靠性

目标:

- 提高真实用户工作流的稳定性

建议动作:

- 为 `useScreenRecorder.ts` 的关键状态流转补集成测试
- 为 session manifest 和 cursor telemetry 增加更多容错测试
- 为 GIF / MP4 导出补更接近真实输入素材的回归样例
- 增加“打开旧项目 -> 编辑 -> 再保存 -> 导出”的端到端回归路径

完成标志:

- 关键链路不只靠人工验证
- 回归问题能尽早在 CI 中暴露

## 4. 任务优先级清单

如果只能先做少量工作，建议按下面顺序开始:

1. 评估并尽量去掉 `webSecurity: false`
2. 为 `electron/ipc/handlers.ts` 增加路径边界测试
3. 从 `VideoEditor.tsx` 中抽出项目生命周期和导出状态 hooks
4. 拆 `SettingsPanel.tsx` 为多个子面板
5. 抽预览/导出共享视觉计算层
6. 给时间线快捷键和 region 创建规则补测试

## 5. 建议里程碑

### Milestone A: 可安全维护

- 安全边界更明确
- IPC 有基础测试
- 环境基线清楚

### Milestone B: 可持续开发

- `VideoEditor.tsx`、`SettingsPanel.tsx`、`TimelineEditor.tsx` 完成第一轮拆分
- 新需求接入成本明显下降

### Milestone C: 结果一致且可回归

- 预览与导出共享更多核心规则
- 关键视觉效果有自动化回归

### Milestone D: 为功能扩展留空间

- 可以更安心地扩展模板、品牌皮肤、更多 annotation 能力或更多导出选项

## 6. 一句话建议

这套代码最适合的治理方式不是“一次性大重构”，而是:

```text
先收边界
再拆控制塔
同步补测试
最后统一视觉规则
```

这样既不会打断当前产品可用性，也能逐步把后续开发从“依赖少数大文件硬扛”转向“有结构地演进”。
