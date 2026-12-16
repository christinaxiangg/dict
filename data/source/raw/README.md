# 原始资料说明

本目录保存 `scripts/import.py` 使用的上游原始资料，均以 UTF-8 保存。

| 文件 | 内容 | 来源 | 备注 |
| --- | --- | --- | --- |
| `level-1.txt` | 《通用规范汉字表》一级字表 3500 字 | [shengdoushi/common-standard-chinese-characters-table](https://github.com/shengdoushi/common-standard-chinese-characters-table) | 国务院 2013 年公布字表的开源转录 |
| `characters.csv` | 2025 年 11 月 HSK 考试大纲认读字表 3088 字 | [ofou/hsk](https://github.com/ofou/hsk) 发布包 | 按级别整理，与官方查询系统逐行核对 |
| `vocabulary.csv` | 2025 年 11 月 HSK 考试大纲词汇 11000 条 | [ofou/hsk](https://github.com/ofou/hsk) 发布包 | 用于词语分级与词语卡片 |
| `char_base.json` | 汉字拼音、笔画、部首、结构 | [mapull/chinese-dictionary](https://github.com/mapull/chinese-dictionary) | MIT License；仅作基础属性参考，最终审核以人工为准 |

说明：

- 原始资料只用于生成 `data/source/*.json` 基础数据，**不会**直接作为释义、词语、例句上线。
- 释义、词语、例句由项目作者原创撰写，经脚本校验与人工审核后发布。
- 笔顺数据来自 [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data)，适用 Arphic Public License，授权文本见 `web/public/licenses/`。
- 单字读音音频由 `scripts/make_audio.py` 调用 Edge TTS 生成，仅用于本项目演示；正式上线前应按设计文档确认音频授权与替换方案。

运行 `python scripts/import.py --refresh` 可重新从上游下载原始文件（需要联网）。
