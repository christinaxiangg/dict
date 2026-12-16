# 变更日志

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的基本格式，版本号遵循语义化版本。日期格式为 `YYYY-MM-DD`。

## [0.1.0] - 2026-12-16

首个可运行版本：完成数据管线、3500 字目录、93 字样板内容、前端全部页面、PWA 离线、自动化测试与文档。

### 新增 · 数据与脚本

- `scripts/import.py`：导入《通用规范汉字表》一级字表 3500 字、HSK 2025 分级与词汇、部首、拼音音节与敏感词，生成 `data/source/*.json`；支持 `--dry-run` 与 `--refresh`，幂等。
- `scripts/generate.py`：从 `data/authoring/*.yaml` 生成单字 `draft`（自动注音，含“一/不”变调与常见轻声），为其余字生成占位初稿；不覆盖 `checked` / `published`。
- `scripts/validate.py`：基于 JSON Schema 2020-12 与内容规则校验 3500 字，输出 `reports/validation.json` 与 `reports/validation.md`；支持 `--char`、`--level`、`--dry-run`。
- `scripts/review.py`：本地审核工作流（列出、通过为 `checked`/`published`、退回、重新打开、全部完成条目通过），支持 `--dry-run`。
- `scripts/build.py`：只打包 `published` 条目，生成带内容哈希的索引、`manifest.json`、单字 JSON、分片、词表分片、部首数据与 `reports/build.json`；清理过期生成文件，构建幂等。
- `scripts/make_audio.py`：按数字调音节生成 1002 个演示 MP3（Edge TTS `zh-CN-XiaoxiaoNeural`）与音频清单。
- `scripts/make_icons.py`：生成 PWA 图标与 apple-touch-icon。
- 93 字人工原创样稿（`data/authoring/seed.yaml`，含“行”“好”“乐”“长”等多音字），经 `review.py` 审核发布；其余 3407 字为占位草稿。
- 自托管 93 个汉字的 `hanzi-writer-data` 笔顺 JSON，附 Arphic Public License 文本。

### 新增 · 前端

- Vite + Vue 3 + TypeScript + Pinia + Vue Router（hash 模式）应用，纯中文界面，暖纸色 + 深青绿 `#0f6b66` + 朱红 `#b23a2b` 视觉风格。
- 首页：搜索框、示例词、按级别学（进度）、部首入口、设置（拼音开关、离线说明）。
- 搜索页：汉字 / 带调拼音 / 数字声调 / 无声调 / `v`·`u:`·`ü` 等价匹配；同声调优先排序；输入建议与结果键盘导航；多字词语卡片（朗读例句）与组成字；部首查字；空结果与未收录提示；分页加载更多。
- 单字页：≥96px 大字、读音标签页（方向键/Home/End）、释义、笔顺（播放、逐笔、跟写、错误红线与提示、跳过、退出、减少动态效果适配）、词语与例句、点字小卡片（同部首连续切换、Esc 归还焦点、查看详情）、音节 MP3 朗读与失败提示、注音开关持久化、收藏、按级别或部首的上一个/下一个、未发布“编写中”与未收录提示、离线条目未缓存提示。
- 分级页：级别切换、进度条、字块网格、查看对勾、只看未查看开关、全部查看后的空状态。
- 部首页：225 个部首按笔画分组与常用前 20；部首详情按剩余笔画分组、进度与筛选。
- 收藏与记录页：收藏 / 最近查过 / 已查看 / 离线缓存四个标签页，方向键与 Home/End 切换、清空确认对话框、单条删除、只读本地存储。
- 快速收藏：桌面右键、移动端长按字块即可收藏/取消收藏，不跳转页面。
- 本地存储封装：统一 `hz-` 前缀，异常/配额不足自动退回内存并保持读写一致。
- PWA：`vite-plugin-pwa` 预缓存应用外壳、manifest、带哈希索引、部首数据与授权文本；运行时缓存策略 `hz-chars`（NetworkFirst）、`hz-strokes`/`hz-audio`（CacheFirst）、`hz-words`/`hz-shards`（StaleWhileRevalidate）；离线提示条。
- 本地审核页 `#/review`：Vite 开发服务器中间件提供校验结果与稿件的读取/操作接口，正式构建中自动禁用并提示。
- 无障碍：语义化标签、跳转链接、焦点可见与归还、`role="dialog"` + `aria-modal`、44px 触控目标、`prefers-reduced-motion`，并通过 axe-core 零 critical / serious 检查。

### 新增 · 测试、文档与部署

- Vitest 单元测试（5 个文件、57 个用例）：拼音归一化与排序、搜索与排序、localStorage 封装与降级、收藏/最近/已查看/拼音仓库、3500 个单字 JSON 的 Schema 校验与发布状态检查。
- Playwright E2E 测试：搜索、单字页、浏览与收藏、离线刷新、无障碍扫描、360×740 移动端布局与触控。
- 文档：`README.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`LICENSE`、`LICENSES.md`、`data/source/raw/README.md`、`data/source/level-decisions.md`。
- GitHub Actions：`ci.yml`（数据校验与构建幂等、类型检查、单元测试、构建、E2E）与 `deploy.yml`（构建并发布 `web/dist` 到 GitHub Pages）。

### 已知限制

- 仅 93 字完成发布，3407 字为占位初稿，等待按级别继续撰写与审核。
- 单字音频为 Edge TTS 演示音频，授权未定；正式上线前需确认条款或替换。
- 笔顺数据与大陆规范可能存在差异，需人工逐字比对。
- 配图尚未引入（`image` 均为 `null`）。
- 页面反馈邮箱与 Issue 仓库地址为占位配置，上线前需替换。
- 未执行 50 字人工抽检、真实设备性能与 iOS Safari 实机回归。
