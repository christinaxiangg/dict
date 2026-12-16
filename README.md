# 汉字小字典

面向中文初学者的免费、纯中文、手机优先的静态汉字字典。覆盖《通用规范汉字表》一级字表 **3500 字**的检索与浏览，提供分级、部首、拼音查字，单字页包含读音切换、释义、词语、例句、笔顺动画与跟写练习，并支持收藏、最近查过、已查看记录和离线使用。

> 这是一个**无后端**的纯静态站点：所有数据在构建时生成，用户数据只保存在浏览器 `localStorage` 中，不注册、不投放广告、不接入第三方统计。

## 当前状态

| 项目 | 状态 |
| --- | --- |
| 字表目录 | 3500 字全部可检索、可按级别和部首浏览 |
| 已发布完整条目 | **93 字**（人工撰写、脚本校验、人工审核后发布，含多音字） |
| 占位初稿 | 3407 字，标识为 `draft`，不打包进前端内容；页面提示“这个字的内容正在编写中” |
| 单字音频 | 1002 个音节演示 MP3（Edge TTS 生成，**上线前需确认授权或替换**） |
| 笔顺数据 | 93 个已发布汉字的笔顺 JSON（`hanzi-writer-data`，Arphic Public License） |
| 词表 | 11295 条（HSK 大纲词汇 + 已发布词语/例句），按首字分片 |

内容按级别分批审核发布，发布流程与规范见 [`CONTRIBUTING.md`](CONTRIBUTING.md)，授权说明见 [`LICENSES.md`](LICENSES.md)。

## 功能

- **查字**：汉字、带声调拼音（`hǎo`）、数字声调（`hao3`、`HAO3`）、无声调拼音（`hao`）、`v`/`u:`/`ü` 等价输入；输入部首（如 `彳`）可查到含该部首的字（如 `行`）；支持键盘方向键选择建议与结果。
- **多字词语**：搜索“好吃”等词语时显示词语卡片（读音、级别、例句朗读）与组成字，词语里每个字都可点开小卡片。
- **单字页**：≥96px 大字、读音标签页（`xíng` / `háng`）、释义、笔顺播放/逐笔/跟写（错误红线提示、跳过、退出）、词语与例句、点字弹出小卡片并可连续切换同部首字、上一个/下一个。
- **朗读**：单字按读音播放预取的音节 MP3；词语和例句优先使用浏览器 `speechSynthesis`，没有中文语音或离线时隐藏按钮并给出提示。
- **浏览**：首页按级别学（进度、只看未查看）、分级页、部首列表（225 部，按笔画分组）与部首详情（按剩余笔画分组）。
- **收藏与记录**：收藏、最近查过、已查看、离线缓存四个标签页；支持右键/长按快速收藏、清空确认、移除单条；数据保存在 `localStorage`（键名统一 `hz-` 前缀，读写异常有兜底）。
- **离线与 PWA**：应用外壳预缓存；打开过的单字页断网刷新仍可查看（内容、笔顺、音频、索引按策略缓存）；未缓存字在断网时显示“尚未缓存”与缓存列表入口。
- **体验与无障碍**：18px 正文、360px 起响应式无横向滚动、44px 触控目标、可见焦点、`prefers-reduced-motion`、弹层焦点管理、axe-core 自动检查零 critical / serious 问题、纯中文界面、无 `innerHTML`、外链 `rel="noopener noreferrer"`。

## 技术栈

- 前端：Vite + Vue 3 + TypeScript、Vue Router（hash 模式，`#/`）、Pinia、`hanzi-writer`（自托管笔顺数据）、`vite-plugin-pwa`（Workbox）、`@axe-core/playwright`、Vitest、Playwright。
- 数据脚本：Python 3（`pypinyin`、`jsonschema`、`PyYAML`、`Pillow`、`edge-tts`）。

## 目录结构

```text
.
├─ scripts/                 数据导入、初稿生成、校验、审核、构建、音频与图标脚本
├─ data/
│  ├─ authoring/            人工撰写稿件（seed.yaml）与模板
│  ├─ chars/                3500 个单字 JSON（93 已发布 + 3407 占位草稿）
│  ├─ schema/               character.schema.json（JSON Schema 2020-12）
│  └─ source/               由 import.py 生成的字表、分级、部首、词汇、音节与敏感词
├─ reports/                 validation.json / validation.md / build.json
├─ web/
│  ├─ public/
│  │  ├─ audio/             音节演示音频与 manifest.json
│  │  ├─ strokes/           已发布汉字的笔顺 JSON
│  │  ├─ icons/             PWA 与 apple-touch 图标
│  │  ├─ licenses/          ARPHICPL.TXT
│  │  └─ data/              构建产物：索引、manifest、单字、分片、词表、部首
│  ├─ src/                  Vue 应用（pages / components / stores / lib / styles）
│  ├─ e2e/                  Playwright 端到端与无障碍测试
│  └─ vite.config.ts        PWA 配置 + 开发期本地审核页中间件
├─ .github/workflows/       CI（校验 + 单元测试 + E2E）与 GitHub Pages 部署
├─ requirements.txt         Python 依赖
├─ LICENSE / LICENSES.md    代码与内容/素材授权说明
└─ CONTRIBUTING.md / CHANGELOG.md
```

## 本地运行

环境要求：Python 3.12+、Node.js 22+（或 20.19+）、npm。

```bash
# 1. 安装 Python 依赖（建议使用虚拟环境）
pip install -r requirements.txt

# 2. 校验内容并构建前端数据（幂等，可重复运行）
python scripts/validate.py
python scripts/build.py

# 3. 启动前端开发服务器
cd web
npm install
npm run dev
```

开发服务器地址以终端输出为准（Vite 默认 `http://localhost:5173/`）。路由使用 hash 模式，例如：

- 首页 `#/`
- 搜索 `#/search?q=hao3`、`#/search?q=好吃`、`#/search?q=彳`
- 单字 `#/char/行`
- 分级 `#/level/1`（1–6 级、`ext`）
- 部首 `#/radical`、`#/radical/彳`
- 收藏与记录 `#/saved`、`#/saved?tab=favorites|recent|viewed|cache`
- 本地审核页 `#/review`（仅开发服务器可用，正式构建中只显示提示）

生产构建与本地预览：

```bash
cd web
npm run build
npm run preview
```

`vite.config.ts` 使用相对 `base: './'`，`web/dist` 可部署在任意静态主机的任意子路径下。

## 数据生产与发布流程

原则：**大模型或作者只写初稿，脚本挡住机械错误，人工审核后才发布。**

| 步骤 | 命令 | 说明 |
| --- | --- | --- |
| 1. 导入基础数据 | `python scripts/import.py [--dry-run] [--refresh]` | 从 `data/source/raw/`（或 `--refresh` 重新下载）生成 `data/source/*.json`；幂等 |
| 2. 撰写初稿 | 编辑 `data/authoring/seed.yaml` 或新增 `data/authoring/*.yaml` | 格式见 `data/authoring/template.yaml`；可只写文本，由脚本自动注音（含“一/不”变调与常见轻声） |
| 3. 生成单字 JSON | `python scripts/generate.py [--dry-run] [--char 行]` | 生成 `draft`；其余字自动补占位初稿；**绝不覆盖 `checked` / `published`** |
| 4. 校验 | `python scripts/validate.py [--char 行] [--level 1] [--dry-run]` | 输出 `reports/validation.json`（机器可读）与 `reports/validation.md`（摘要）；`--char` 可重复 |
| 5. 人审与发布 | `python scripts/review.py --list`<br>`python scripts/review.py --char 行 --approve --status checked --reviewer 陈老师`<br>`python scripts/review.py --char 行 --approve --status published --reviewer 陈老师 --date 2026-12-16` | 也可在开发服务器打开 `#/review` 查看校验结果并操作；支持 `--reject --reason`、`--reopen`、`--dry-run`、`--all-complete` |
| 6. 构建前端数据 | `python scripts/build.py [--dry-run] [--skip-validate]` | 先自动校验；只打包 `published` 条目，生成索引、manifest、分片、词表、部首数据与 `reports/build.json` |

其他辅助脚本：

- `python scripts/make_audio.py [--dry-run] [--force] [--only xing2,hang2]`：用 Edge TTS 生成缺失的音节演示音频。
- `python scripts/make_icons.py`：用 Pillow 与系统中文字体重新生成站点图标。

### 校验规则摘要

- **阻止构建**：字表不齐、重复、JSON Schema 不合法、级别非法、`checked`/`published` 缺 `reviewedBy`/`reviewedAt`、索引生成失败等。
- **阻止发布该字**：词语/例句不含本字、读音与本组不一致、释义含本字或超过 25 字、例句超过 15 字、拼音与文本长度或标点不对齐、非法音节、汉字超出 3500 字表、敏感词命中、音频文件缺失、部首非法等。
- **警告（人工决定）**：超级别用字超过 2 个、二跳循环释义、重复内容、笔画数与基础数据不一致等。

当前基线（`reports/validation.json`）：阻止构建 0、阻止发布 3407（全部为占位初稿）、警告 65（`circular_two_hop` 12、`superlevel` 53）。

## 数据产物

`scripts/build.py` 输出到 `web/public/data/`：

- `index.<hash>.json`：紧凑索引，仅含搜索/浏览所需字段（`c` 字、`p` 读音、`n` 数字调/音频键、`l` 级别、`o` 级别序、`r` 部首、`s` 笔画、`h` 是否有已发布内容）；文件名带内容哈希，可长期缓存。当前约 268 KB。
- `manifest.json`：构建清单（`buildId`、索引哈希与字节数、各目录统计、全部已发布字与分片清单）。
- `chars/<hex>.json`：仅 `published` 的完整单字数据（已去除审核备注等内部字段）；每字约 0.8 KB，远低于 2 KB 预算。
- `shards/<hex>.json`：按码点每 256 字分片的已发布单字数据。
- `words/<hex>.json`：按首字分片的词表，共 2622 个分片，含拼音对齐与可找到的例句（最多 2 句）。
- `radicals.json`：225 个部首（笔画数、字数）与最常用 20 部。

`buildId` 由全部输出内容决定，重复运行 `build.py` 不会产生差异（`changed` / `removed` 为空）。

## 测试与质量保障

```bash
# Python 端
python scripts/validate.py
python scripts/build.py --dry-run

# 前端
cd web
npm run typecheck        # vue-tsc 类型检查
npm run test:unit        # Vitest：拼音归一化与排序、搜索、localStorage 封装、Pinia 收藏仓库、JSON Schema 校验（57 个用例，5 个文件）
npm run build            # 生产构建 + PWA Service Worker
npm run test:e2e         # Playwright：6 个 spec，39 个用例
```

Playwright 首次运行前需要安装 Chromium：`npx playwright install chromium`（Linux CI 上用 `npx playwright install --with-deps chromium`）。

E2E 覆盖：

- `search.spec.ts`：首页建议与键盘选择、`hao3`/`hǎo`/`HAO3`/`hao` 等价、`v`/`u:`/`ü`、多字词语卡片与组成字小卡片、部首查字、键盘打开结果、空结果、分页加载更多。
- `char.spec.ts`：单字页信息与读音标签页键盘操作、正文小卡片（切换、Esc 归还焦点、点击外部关闭、查看详情）、键盘回车/空格打开、朗读音频请求与失败提示、笔顺逐笔/跟写/错误提示/跳过/退出、减少动态效果、注音开关持久化、收藏与取消、未发布与未收录提示、部首来源上下页。
- `browse.spec.ts`：1 级进度与对勾、只看未查看、右键快速收藏与再次右键取消、级别切换与无效级别、部首分组与“彳→行”、收藏/最近/已查看/离线缓存标签页、键盘方向键/Home/End、清空确认。
- `offline.spec.ts`：Service Worker 接管、断网刷新已缓存单字页（内容/笔顺/缓存列表）、断网未缓存提示与恢复联网、断网首页与拼音搜索。
- `a11y.spec.ts`：使用 axe-core 扫描首页、搜索、空结果、单字页（已发布/编写中）、分级、部首列表与详情、收藏四个标签页、本地审核页（正式构建门禁）、未收录字与 404 页面，要求零 critical 与零 serious 问题。
- `mobile.spec.ts`：360×740 触控视口下无横向溢出、底部导航、44px 触控目标、单字页大字与正文尺寸、小卡片不出屏、搜索/词语/收藏页布局。

## 持续集成与部署

- `.github/workflows/ci.yml`：推送到 `main` 或提交 Pull Request 时运行。`data` 任务执行 `validate.py`、`build.py` 并检查数据构建幂等；`web` 任务执行类型检查、单元测试、生产构建与 Playwright E2E。
- `.github/workflows/deploy.yml`：推送到 `main` 或手动触发时，重新校验并构建数据与前端，将 `web/dist` 发布到 GitHub Pages。首次使用需在仓库 Settings → Pages 中将 Source 设为 **GitHub Actions**。

如需部署到其他静态托管（对象存储、CDN、Nginx 等），只需上传 `web/dist` 目录；无需服务端路由重写（hash 路由 + 相对路径资源）。建议对 `assets/*`（带哈希）与 `audio/*`、`strokes/*` 设置长期缓存，对 `manifest.json` 与 `sw.js` 设置不缓存或短缓存。

## 已知限制与后续计划

- 当前仅 93 字完成撰写、审核与发布；其余 3407 字为占位初稿，页面会提示“正在编写中”，仍需按级别分批完成审核（1–3 级优先）。
- 单字音频为 Edge TTS 演示音频，授权未定；正式上线前须确认条款或替换为自录音频/可再分发音频。
- 笔顺数据来自 `hanzi-writer-data`，可能与大陆规范笔顺存在差异，需逐字人工比对并记录例外。
- 配图字段（`image`）已在 Schema 与页面中预留，当前均为 `null`，尚未引入图片。
- 浏览器 `speechSynthesis` 的中文语音因设备而异；没有中文语音或离线时，词语/例句朗读按钮会隐藏并显示提示。
- 50 字人工抽检、真实设备性能（LCP/CLS）与 iOS Safari 实机回归尚未执行，发布前应按设计文档补齐。

## 参与贡献

欢迎参与内容撰写、审核、技术改进与报错反馈，请先阅读 [`CONTRIBUTING.md`](CONTRIBUTING.md)。版本变更记录见 [`CHANGELOG.md`](CHANGELOG.md)。授权与来源见 [`LICENSES.md`](LICENSES.md)。
