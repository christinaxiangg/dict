# 参与贡献

感谢你愿意帮助把《汉字小字典》做得更准确、更好用。本项目面向中文初学者和儿童，内容质量与授权清晰是底线。

## 可以做什么

- **内容作者**：按规范撰写单字初稿、补全占位字，运行校验并自检。
- **审核人**：需要中文教学或编辑背景，负责一审/二审，检查读音、多音字、轻声与变调、释义是否易懂、例句是否自然、内容是否适合儿童。
- **技术维护**：脚本、前端、测试、构建部署与 Issue 处理。

建议先在 GitHub Issues 用“按级别认领”的方式领取任务（每字一个 Issue 或每 50 字一个批次），避免重复劳动。低级别（1–3 级）优先。

## 开发环境

```bash
pip install -r requirements.txt
cd web && npm install
```

常用命令：

```bash
python scripts/generate.py --dry-run --char 行
python scripts/validate.py --char 行
python scripts/build.py --dry-run
cd web && npm run typecheck && npm run test:unit && npm run build && npm run test:e2e
```

本地审核页：运行 `npm run dev` 后打开 `#/review`（仅开发服务器可用，正式构建只显示提示）。

## 内容规范

请以 [`data/authoring/template.yaml`](data/authoring/template.yaml) 为模板，在 `data/authoring/seed.yaml` 或新建的 `data/authoring/*.yaml`（顶层为 YAML 列表）中撰稿。发布前逐条核对：

1. **读音分组**：每个常用读音单独一组（`readings`），多音字不合并；暂不收生僻读音时在 `notes` 中说明。读音使用带调拼音（如 `xíng`、`háng`）。
2. **释义**：原创、陈述句收尾、每条不超过 **25 个汉字**，**不出现本字**；每组读音 1–3 条，按常用度排序。
3. **词语**：每组读音 2–4 个，必须**包含本字**且本字读音与本组一致，优先双音节、儿童熟悉的词。
4. **例句**：每组读音 1–2 句，每句不超过 **15 个汉字**，必须包含本字（读音一致），场景自然、不重复，避免疑问句、感叹句与敏感话题。
5. **用字范围**：词语和例句尽量只使用本级及以下字；超出本级的不同汉字最多 2 个（超过会触发 `superlevel` 警告，需人工确认）。
6. **敏感内容**：不得命中 `data/source/sensitive-words.txt`（命中会阻止发布，需人工复核）。
7. **拼音**：一般只需填写文本，`generate.py` 会自动注音（含 `一`/`不` 变调和常见轻声词）；个别语境读错时可写成 `{t: 文本, py: [逐字拼音，标点用 null]}` 或加 `overrides`。每个字与 `py` 必须一一对齐。
8. **授权**：释义、词语、例句必须为原创或已获得可再分发授权；图片需登记来源、作者、授权与链接（当前默认 `image: null`）。贡献内容同意按 CC BY-SA 4.0 发布（见 [`LICENSES.md`](LICENSES.md)）。
9. **审核字段**：`reviewedBy`、`reviewedAt` 只能由 `scripts/review.py` 在审核通过时写入，请勿在初稿中自行填写。

## 单字 JSON 格式

文件位于 `data/chars/<码点十六进制>.json`，由 `scripts/generate.py` 生成，Schema 见 [`data/schema/character.schema.json`](data/schema/character.schema.json)。

```json
{
  "char": "行",
  "level": "3",
  "radical": "彳",
  "strokes": 6,
  "readings": [
    {
      "pinyin": "xíng",
      "audio": "xing2",
      "meanings": [{ "t": "走路。", "py": ["zǒu", "lù", null] }],
      "words": [{ "t": "步行", "py": ["bù", "xíng"] }],
      "sentences": [{ "t": "我们步行回家。", "py": ["wǒ", "men", "bù", "xíng", "huí", "jiā", null] }]
    }
  ],
  "image": null,
  "status": "draft",
  "notes": "多音字说明"
}
```

- `status`：`draft`（初稿/占位）→ `checked`（已审）→ `published`（已发布）。`checked` 与 `published` 必须带 `reviewedBy` 和 `reviewedAt`（`YYYY-MM-DD`）。
- `audio`：数字调音节名（如 `xing2`），对应 `web/public/audio/xing2.mp3`；文件缺失会阻止发布。
- `py`：与 `t` 等长，汉字位置为带调拼音，标点/空格位置为 `null`。
- 占位初稿的 `notes` 以“占位初稿”开头，内容为空数组，不参与打包。

## 从初稿到发布

```bash
# 1. 写稿后生成/更新 draft（不会覆盖 checked / published）
python scripts/generate.py --char 好

# 2. 自检：修复全部“阻止发布”的问题，逐条确认警告
python scripts/validate.py --char 好
python scripts/validate.py --dry-run            # 只校验不写报告

# 3. 一审通过（审核人执行；可加 --dry-run 预览）
python scripts/review.py --char 好 --approve --status checked --reviewer 陈老师

# 4. 发布（build.py 只打包 published 条目）
python scripts/review.py --char 好 --approve --status published --reviewer 陈老师 --date 2026-12-16
python scripts/build.py

# 退回与重新打开
python scripts/review.py --char 好 --reject --reason "例句需要修改"
python scripts/review.py --char 好 --reopen
```

发布后条目视为冻结；需要修改时先 `--reopen` 回退，再走审核流程。所有脚本都支持 `--dry-run`，可重复运行；`generate.py` 不会覆盖 `checked` / `published` 条目。

### 校验项与处理方式

| 校验项 | 规则 | 不通过时 |
| --- | --- | --- |
| 完整性 | 3500 字齐全、无重复；已发布条目每个读音有释义、词语、例句 | 阻止构建 |
| 审核字段 | `checked` / `published` 必须有 `reviewedBy`、`reviewedAt` | 阻止构建 |
| 级别/部首 | `level` 为 1–6 或 `ext`；`radical` 在部首表内 | 阻止构建 / 阻止发布 |
| 目标字 | 词语和例句包含本字且读音与本组一致 | 阻止发布该字 |
| 释义 | 不超过 25 字、不出现本字、1–3 条 | 阻止发布该字 |
| 例句长度 | 不超过 15 字、1–2 句 | 阻止发布该字 |
| 拼音对齐 | `py` 与 `t` 等长、`null` 与标点/空格对齐、音节合法、属于本组读音、变调/轻声正确 | 阻止发布该字 |
| 收录范围 | 词语/例句汉字都在 3500 字表内 | 阻止发布该字 |
| 敏感词 | 命中 `data/source/sensitive-words.txt` | 阻止发布该字 |
| 音频存在 | `audio` 对应 `web/public/audio/<audio>.mp3` 存在 | 阻止发布该字 |
| 超级别用字 | 超出本级的不同汉字超过 2 个 | 警告，人工决定 |
| 循环释义 | 二跳循环（A 释义含 B，B 释义含 A） | 警告，人工决定 |
| 重复内容 | 同字词语/例句重复、跨字例句大量重复 | 警告 |
| 笔画数 | 与基础数据不一致 | 警告，人工确认 |

## 审核标准

- 多音字：默认读音是否为最常用读音；各读音的词语是否与读音匹配（如“行”的 `xíng` / `háng`）。
- 轻声与变调：`一`、`不` 的变调以及 `朋友`、`东西` 等轻声词是否符合普通话习惯。
- 释义：是否用儿童能懂的话解释，是否循环释义，是否含本字。
- 例句：是否自然、贴近儿童生活、不含广告/暴力/成人内容；避免说教和疑问、感叹语气。
- 笔顺：对照大陆规范逐字比对 `web/public/strokes/<字>.json` 的笔画数与顺序，差异记录在 `notes`。
- 音频：试听音节音频，确认没有多音字误读；当前为演示音频，上线前需确认授权。

## 技术贡献

- 保持纯中文界面（拼音、代码与命令除外）、正文不小于 18px、大字不小于 96px、触控目标不小于 44px。
- 不向 `v-html` / `innerHTML` 写入不可信内容；外部链接加 `rel="noopener noreferrer"`；`localStorage` 键名统一以 `hz-` 开头并处理异常。
- 修改前端后至少运行：

```bash
cd web
npm run typecheck
npm run test:unit
npm run build
npm run test:e2e
```

- 修改数据脚本或内容后至少运行：

```bash
python scripts/validate.py
python scripts/build.py
python scripts/build.py --dry-run   # 应无变更，确认幂等
```

- 新功能或修复请补充对应测试（拼音/存储/组件逻辑用 Vitest，主流程与无障碍用 Playwright），并更新 `CHANGELOG.md`。
- 提交 Pull Request 时说明改动范围、关联 Issue、已运行的检查；涉及新字发布时附上 `validate.py --char <字>` 的结果。

## 报错反馈

- 内容错误（读音、释义、例句、笔顺等）：通过页面上的“内容反馈”入口提交 Issue 或邮件，并注明字、读音与理由。
- 安全问题或隐私问题：请勿公开敏感细节，先联系维护者。
- 当前反馈邮箱与仓库地址为占位配置（`hanzi-dict@example.com` / `hanzi-dict/hanzi-dict`），正式上线前请替换为实际联系方式。
