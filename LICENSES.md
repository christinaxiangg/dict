# 授权与来源说明

本项目区分代码、原创内容、上游数据与第三方素材，各自适用不同条款。如无特别说明，转载或再分发时请保留本文件与 `web/public/licenses/` 下的授权文本。

## 1. 代码

- `scripts/`、`web/src/`、`web/e2e/`、配置文件与文档：**MIT License**，全文见根目录 [`LICENSE`](LICENSE)。

## 2. 原创内容

- `data/authoring/seed.yaml` 中人工撰写的释义、词语、例句，以及由 `scripts/generate.py` 生成到 `data/chars/` 的对应内容：**CC BY-SA 4.0**（署名—相同方式共享 4.0 国际）。
- 贡献内容即表示同意以 CC BY-SA 4.0 发布，并确认内容为原创或已获得可再分发的授权。

## 3. 上游基础数据

原始资料保存在 `data/source/raw/`，由 `scripts/import.py` 转换为 `data/source/*.json`，详细来源见 [`data/source/raw/README.md`](data/source/raw/README.md)。

| 资料 | 用途 | 来源与说明 |
| --- | --- | --- |
| 《通用规范汉字表》一级字表 3500 字 | 字表与码点顺序 | [shengdoushi/common-standard-chinese-characters-table](https://github.com/shengdoushi/common-standard-chinese-characters-table) 开源转录 |
| HSK 2025 认读字表与词汇表 | 分级、词语卡片、词语注音 | [ofou/hsk](https://github.com/ofou/hsk) 发布包 |
| 汉字拼音、笔画、部首、结构 | 基础属性参考 | [mapull/chinese-dictionary](https://github.com/mapull/chinese-dictionary)，MIT License |

分级与收字决策记录在 [`data/source/level-decisions.md`](data/source/level-decisions.md)。

## 4. 笔顺数据

- `web/public/strokes/*.json` 来自 npm 包 `hanzi-writer-data@2.0.1`（[chanind/hanzi-writer-data](https://github.com/chanind/hanzi-writer-data)），仅提取当前已发布汉字的笔顺数据。
- 适用 **Arphic Public License**，授权全文见 [`web/public/licenses/ARPHICPL.TXT`](web/public/licenses/ARPHICPL.TXT)。
- 笔顺数据可能与大陆笔顺规范存在差异，发布新字前需人工比对并在审核记录中标注例外。

## 5. 音频

- `web/public/audio/*.mp3` 由 `scripts/make_audio.py` 调用 Edge TTS（`zh-CN-XiaoxiaoNeural`）生成，**仅作为演示音频**使用，尚未确认可再分发的授权条款。
- 正式上线前应替换为自录音频或条款明确允许再分发的语音合成音频，并同步更新音频清单与授权记录。
- 词语与例句朗读使用浏览器内置的 `speechSynthesis`，不随项目分发音频文件。

## 6. 图标与字体

- 站点图标由 `scripts/make_icons.py` 使用系统自带中文字体绘制，生成结果位于 `web/public/icons/`。
- 页面正文使用系统中文字体栈，不内嵌或分发字体文件。

## 7. 前端依赖

前端依赖及其许可证见 `web/package-lock.json` 对应的 npm 包元数据，主要包括 Vue（MIT）、Vue Router（MIT）、Pinia（MIT）、hanzi-writer（MIT）、vite-plugin-pwa（MIT）、Workbox（MIT）等。
