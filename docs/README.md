# OpenScreen 研究文档

研究日期: 2026-04-06
当前研究分支: `docs`

本目录用于记录对 OpenScreen 项目的结构、运行链路、代码热点和工程风险的分析结果。

文档索引:

- `docs/project-research.md`: 面向项目整体的深入研究，覆盖架构、录制/编辑/导出链路、数据模型、测试现状与改进建议。
- `docs/codebase-map.md`: 面向代码阅读和后续维护的模块地图，按目录和关键文件梳理职责与复杂度热点。
- `docs/architecture-diagrams.md`: 面向沟通和快速上手的架构图与模块依赖图，包含运行时拓扑、数据流、导出链路和关键依赖边界。
- `docs/roadmap.md`: 基于当前代码现状整理的重构优先级路线图，按安全、复杂度、测试和产品演进分阶段规划。

建议阅读顺序:

1. 先看 `docs/project-research.md`，建立整体认知。
2. 再看 `docs/codebase-map.md`，快速定位代码入口和后续修改落点。
3. 最后看 `docs/architecture-diagrams.md`，用图示方式回顾系统结构和依赖关系。
4. 如果要开始治理代码，再看 `docs/roadmap.md`，明确重构优先级和推进顺序。
