"""拼音归一化、注音与校验工具。"""
from __future__ import annotations

import re
from functools import lru_cache

from common import SOURCE_DIR, load_json

TONE_MARKS = {
    "ā": ("a", 1), "á": ("a", 2), "ǎ": ("a", 3), "à": ("a", 4),
    "ē": ("e", 1), "é": ("e", 2), "ě": ("e", 3), "è": ("e", 4),
    "ī": ("i", 1), "í": ("i", 2), "ǐ": ("i", 3), "ì": ("i", 4),
    "ō": ("o", 1), "ó": ("o", 2), "ǒ": ("o", 3), "ò": ("o", 4),
    "ū": ("u", 1), "ú": ("u", 2), "ǔ": ("u", 3), "ù": ("u", 4),
    "ǖ": ("ü", 1), "ǘ": ("ü", 2), "ǚ": ("ü", 3), "ǜ": ("ü", 4),
    "ń": ("n", 2), "ň": ("n", 3), "ǹ": ("n", 4), "ḿ": ("m", 2),
    "m̀": ("m", 4),
}
MARK_TO_TONE = {k: v[1] for k, v in TONE_MARKS.items()}
HANZI_RE = re.compile(r"^[\u3400-\u4dbf\u4e00-\u9fff]$")
HANZI_RUN_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]+")

# 轻声词表：pypinyin 单独标注时常常给本调，这里按《现代汉语词典》常用读法修正。
# 仅影响词语和例句的注音，不改变单字读音组。
NEUTRAL_PHRASES: dict[str, list[str]] = {
    "妈妈": ["mā", "ma"],
    "爸爸": ["bà", "ba"],
    "哥哥": ["gē", "ge"],
    "姐姐": ["jiě", "jie"],
    "弟弟": ["dì", "di"],
    "妹妹": ["mèi", "mei"],
    "爷爷": ["yé", "ye"],
    "奶奶": ["nǎi", "nai"],
    "叔叔": ["shū", "shu"],
    "朋友": ["péng", "you"],
    "朋友们": ["péng", "you", "men"],
    "好朋友": ["hǎo", "péng", "you"],
    "小朋友": ["xiǎo", "péng", "you"],
    "地方": ["dì", "fang"],
    "窗户": ["chuāng", "hu"],
    # 多音字在具体词语中的读音
    "很长": ["hěn", "cháng"],
    "长短": ["cháng", "duǎn"],
    "长跑": ["cháng", "pǎo"],
    "长大": ["zhǎng", "dà"],
    "成长": ["chéng", "zhǎng"],
    "生长": ["shēng", "zhǎng"],
    "两只": ["liǎng", "zhī"],
    "三只": ["sān", "zhī"],
    "几只": ["jǐ", "zhī"],
    "两只小猫": ["liǎng", "zhī", "xiǎo", "māo"],
    "一行": ["yì", "háng"],
    "排成一行": ["pái", "chéng", "yì", "háng"],
    "得回家": ["děi", "huí", "jiā"],
    "就得": ["jiù", "děi"],
    "总得": ["zǒng", "děi"],
    "得亏": ["děi", "kuī"],
    "得走": ["děi", "zǒu"],
    "得去": ["děi", "qù"],
    "得买": ["děi", "mǎi"],
    "得努力": ["děi", "nǔ", "lì"],
    "跑得很快": ["pǎo", "de", "hěn", "kuài"],
    "画得很好看": ["huà", "de", "hěn", "hǎo", "kàn"],
    "我们得": ["wǒ", "men", "děi"],
    "他跑得": ["tā", "pǎo", "de"],
    # “中”作“达到目标”义时读 zhòng
    "猜中": ["cāi", "zhòng"],
    "猜中了": ["cāi", "zhòng", "le"],
    "中奖": ["zhòng", "jiǎng"],
    "中奖了": ["zhòng", "jiǎng", "le"],
    "打中": ["dǎ", "zhòng"],
    "看中": ["kàn", "zhòng"],
    # “子”在“独生子”中读本调
    "独生子": ["dú", "shēng", "zǐ"],
    # “教”作“传授”义时读 jiāo
    "教课": ["jiāo", "kè"],
    "教书": ["jiāo", "shū"],
    "教他": ["jiāo", "tā"],
    "教我": ["jiāo", "wǒ"],
    "教我们": ["jiāo", "wǒ", "men"],
    # “相”在“相同、相似、相信、互相”中读 xiāng
    "相同": ["xiāng", "tóng"],
    "相似": ["xiāng", "sì"],
    "相信": ["xiāng", "xìn"],
    "互相": ["hù", "xiāng"],
    # “种”表类别时读 zhǒng
    "这种": ["zhè", "zhǒng"],
    "各种": ["gè", "zhǒng"],
    "种子": ["zhǒng", "zi"],
    "品种": ["pǐn", "zhǒng"],
    "种类": ["zhǒng", "lèi"],
    # “重”表又一次时读 chóng
    "重做": ["chóng", "zuò"],
    "重新": ["chóng", "xīn"],
    "重复": ["chóng", "fù"],
    "相片": ["xiàng", "piàn"],
    "师傅": ["shī", "fu"],
    "什么": ["shén", "me"],
    "怎么": ["zěn", "me"],
    "那么": ["nà", "me"],
    "这么": ["zhè", "me"],
    "多么": ["duō", "me"],
    "时候": ["shí", "hou"],
    "东西": ["dōng", "xi"],
    "衣服": ["yī", "fu"],
    "喜欢": ["xǐ", "huan"],
    "知道": ["zhī", "dao"],
    "认识": ["rèn", "shi"],
    "休息": ["xiū", "xi"],
    "告诉": ["gào", "su"],
    "意思": ["yì", "si"],
    "事情": ["shì", "qing"],
    "眼睛": ["yǎn", "jing"],
    "耳朵": ["ěr", "duo"],
    "头发": ["tóu", "fa"],
    "月亮": ["yuè", "liang"],
    "星星": ["xīng", "xing"],
    "桌子": ["zhuō", "zi"],
    "椅子": ["yǐ", "zi"],
    "房子": ["fáng", "zi"],
    "杯子": ["bēi", "zi"],
    "孩子": ["hái", "zi"],
    "名字": ["míng", "zi"],
    "地方": ["dì", "fang"],
    "漂亮": ["piào", "liang"],
    "谢谢": ["xiè", "xie"],
    "对不起": ["duì", "bu", "qǐ"],
    "没关系": ["méi", "guān", "xi"],
    "不客气": ["bú", "kè", "qi"],
    "舒服": ["shū", "fu"],
    "早上": ["zǎo", "shang"],
    "晚上": ["wǎn", "shang"],
    "石头": ["shí", "tou"],
    "木头": ["mù", "tou"],
    "馒头": ["mán", "tou"],
    "这里": ["zhè", "lǐ"],
    "那里": ["nà", "lǐ"],
    "哪里": ["nǎ", "lǐ"],
    "差不多": ["chà", "bu", "duō"],
    "来不及": ["lái", "bu", "jí"],
    "了不起": ["liǎo", "bu", "qǐ"],
    "玻璃": ["bō", "li"],
    "明白": ["míng", "bai"],
    "暖和": ["nuǎn", "huo"],
    "凉快": ["liáng", "kuai"],
    "学生": ["xué", "sheng"],
    "小学生": ["xiǎo", "xué", "shēng"],
    "中学生": ["zhōng", "xué", "shēng"],
    "先生": ["xiān", "sheng"],
    "医生": ["yī", "sheng"],
    "儿子": ["ér", "zi"],
    "女儿": ["nǚ", "ér"],
    "我们": ["wǒ", "men"],
    "你们": ["nǐ", "men"],
    "他们": ["tā", "men"],
    "她们": ["tā", "men"],
    "人们": ["rén", "men"],
    "觉得": ["jué", "de"],
    "慢慢地": ["màn", "màn", "de"],
    "轻轻地": ["qīng", "qīng", "de"],
    "认真地": ["rèn", "zhēn", "de"],
    "高兴地": ["gāo", "xìng", "de"],
    "大声地": ["dà", "shēng", "de"],
    "跑得快": ["pǎo", "de", "kuài"],
    "跳得高": ["tiào", "de", "gāo"],
    "写得好": ["xiě", "de", "hǎo"],
    "说得好": ["shuō", "de", "hǎo"],
    "飞得高": ["fēi", "de", "gāo"],
    "长得高": ["zhǎng", "de", "gāo"],
    "好吃": ["hǎo", "chī"],
    "好看": ["hǎo", "kàn"],
    "好听": ["hǎo", "tīng"],
    "好玩": ["hǎo", "wán"],
}
_OVERRIDE_KEYS = sorted(NEUTRAL_PHRASES, key=len, reverse=True)


def clean(s: str) -> str:
    """把部分数据源中的 IPA ɡ 统一为拉丁 g。"""
    return s.replace("ɡ", "g").strip()


def is_hanzi(ch: str) -> bool:
    return bool(HANZI_RE.match(ch))


def strip_tone(syllable: str) -> str:
    s = clean(syllable).lower()
    out = []
    for ch in s:
        if ch in TONE_MARKS:
            out.append(TONE_MARKS[ch][0])
        else:
            out.append(ch)
    return "".join(out).replace("u:", "ü")


def tone_number(syllable: str) -> int:
    for ch in clean(syllable):
        if ch in MARK_TO_TONE:
            return MARK_TO_TONE[ch]
    return 0


def to_numeric(syllable: str) -> str:
    """带调拼音转数字调：xíng → xing2，de → de，lǜ → lv4。"""
    s = clean(syllable).lower()
    tone = 0
    out = []
    for ch in s:
        if ch in TONE_MARKS:
            base, tone = TONE_MARKS[ch]
            out.append(base)
        else:
            out.append(ch)
    base = "".join(out).replace("ü", "v").replace("u:", "v")
    return f"{base}{tone}" if tone else base


@lru_cache(maxsize=1)
def valid_syllables() -> frozenset[str]:
    path = SOURCE_DIR / "syllables.json"
    data = load_json(path)
    return frozenset(clean(x).lower() for x in data)


def is_valid_syllable(syllable: str) -> bool:
    s = clean(syllable).lower()
    if not s:
        return False
    valid = valid_syllables()
    if s in valid:
        return True
    # 儿化：huār、yīdiǎnr 等
    if s.endswith("r") and s[:-1] in valid:
        return True
    # 叹词、拟声词中的鼻音等
    if s in {"n", "ng", "m", "hm", "hng", "ê"}:
        return True
    return False


def equivalent_reading(reading: str, char: str, actual: str) -> bool:
    """判断词语/例句中某字的实际读音是否符合读音组的本调。"""
    r, a = clean(reading), clean(actual)
    if r == a:
        return True
    # “一”“不”按实际变调标注，但读音组仍按本调建立
    if char == "一" and r == "yī" and a in {"yī", "yí", "yì"}:
        return True
    if char == "不" and r == "bù" and a in {"bù", "bú"}:
        return True
    # 轻声不标调：本调为第一至四声的字在词语中可读轻声（如 学生 xué sheng、早上 zǎo shang）
    if tone_number(a) == 0 and tone_number(r) in {1, 2, 3, 4} and strip_tone(a) == strip_tone(r):
        return True
    return False


def _annotate_plain(run: str, use_override: bool) -> list[str]:
    from pypinyin import Style, pinyin

    result: list[str] = []
    i = 0
    n = len(run)
    while i < n:
        if use_override:
            matched = None
            for key in _OVERRIDE_KEYS:
                if run.startswith(key, i):
                    matched = key
                    break
            if matched is not None:
                result.extend(NEUTRAL_PHRASES[matched])
                i += len(matched)
                continue
        # 找到下一个可匹配的覆盖词，整段交给 pypinyin 以保留上下文
        next_hit = n
        if use_override:
            for key in _OVERRIDE_KEYS:
                pos = run.find(key, i + 1)
                if pos != -1 and pos < next_hit:
                    next_hit = pos
        if next_hit == i:
            next_hit = i + 1
        chunk = run[i:next_hit]
        for item in pinyin(chunk, style=Style.TONE, errors="default"):
            result.append(clean(item[0]))
        i = next_hit
    return result


_KEEP_YI_PREV = {"第", "十", "初", "统", "唯", "万"}


def _apply_yi_bu_sandhi(text: str, py: list[str | None]) -> None:
    """按实际语流给“一”“不”标变调：一 + 四声 → yí，一 + 一/二/三声 → yì；不 + 四声 → bú。

    序数（第一、十一）、词语末尾的“一”以及在固定词语中读本调的“一”保持不变。
    三声连读不做标注变化。
    """
    n = len(text)
    for i, ch in enumerate(text):
        if ch not in {"一", "不"} or py[i] is None:
            continue
        cur = py[i]
        if cur is None:
            continue
        cur = clean(cur)
        if ch == "一" and cur not in {"yī", "yí", "yì"}:
            continue
        if ch == "不" and cur not in {"bù", "bú"}:
            continue
        # 找下一个有读音的汉字
        j = i + 1
        while j < n and py[j] is None:
            j += 1
        if j >= n:
            continue
        if ch == "一":
            # 前一个字是“第、十、初”等，保持本调
            prev = i - 1
            while prev >= 0 and py[prev] is None:
                prev -= 1
            if prev >= 0 and text[prev] in _KEEP_YI_PREV:
                continue
            # “一月”是月份名称，读本调 yī yuè
            if text[j] == "月":
                continue
        nxt_tone = tone_number(py[j] or "")
        if nxt_tone == 0:
            continue
        if ch == "一":
            py[i] = "yí" if nxt_tone == 4 else "yì"
        else:
            py[i] = "bú" if nxt_tone == 4 else "bù"


def annotate(text: str, with_overrides: bool = True) -> list[str | None]:
    """给整段文本注音：汉字位置为拼音，标点与空格位置为 None。

    依次处理：短语覆盖（轻声、多音词）→ “一”“不”变调 → 返回与字符逐一对应的数组。
    """
    py: list[str | None] = [None] * len(text)
    for match in HANZI_RUN_RE.finditer(text):
        run = match.group(0)
        values = _annotate_plain(run, with_overrides) if with_overrides else _annotate_plain_no_override(run)
        if len(values) != len(run):
            raise ValueError(f"注音长度不一致：{run!r} → {values!r}")
        for offset, value in enumerate(values):
            py[match.start() + offset] = clean(value)
    _apply_yi_bu_sandhi(text, py)
    return py


def _annotate_plain_no_override(run: str) -> list[str]:
    from pypinyin import Style, pinyin

    result: list[str] = []
    for item in pinyin(run, style=Style.TONE, errors="default"):
        result.append(clean(item[0]))
    return result


def annotate_with_overrides(text: str, overrides: dict[str, list[str]] | None = None) -> list[str | None]:
    """带全局覆盖词的注音，并允许调用方传入局部覆盖（键为原词，值为逐字拼音）。"""
    base = annotate(text, with_overrides=True)
    if not overrides:
        return base
    for phrase, reading in overrides.items():
        if len(reading) != len(phrase):
            continue
        start = 0
        while True:
            idx = text.find(phrase, start)
            if idx == -1:
                break
            for j, py in enumerate(reading):
                base[idx + j] = py
            start = idx + len(phrase)
    return base
