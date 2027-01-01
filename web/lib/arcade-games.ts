/**
 * 语文《拼出个字》 & 英语《单词炼金坊》纯确定性游戏题库与规则
 * - 0 延迟、0 Token 消耗、100% 确定性判分
 * - 《拼出个字》灵感来自 HKUDS/Game-Anything（MIT）中的 hanzi 形声造字机制
 */

export interface HanziRound {
  id: string;
  targetChar: string;
  pinyin: string;
  meaning: string;
  sampleWord: string; // e.g. "（  ）澈"
  semanticRadical: string; // 形旁
  phoneticRadical: string; // 声旁
  explain: string;
  semanticOptions: { radical: string; meaning: string }[];
  phoneticOptions: string[];
}

interface RawHanzi {
  char: string;
  pinyin: string;
  meaning: string;
  sampleWord: string;
  sem: string;
  semMeaning: string;
  pho: string;
  explain: string;
}

const HANZI_BANK: RawHanzi[] = [
  { char: "清", pinyin: "qīng", meaning: "纯净、没有杂质的水", sampleWord: "（　）澈", sem: "氵", semMeaning: "与水有关", pho: "青", explain: "「氵」表水，「青」表读音，合起来指水色纯净。" },
  { char: "晴", pinyin: "qíng", meaning: "天空无云、有太阳", sampleWord: "（　）朗", sem: "日", semMeaning: "与太阳有关", pho: "青", explain: "「日」表太阳，「青」表读音，太阳出来了就是晴天。" },
  { char: "情", pinyin: "qíng", meaning: "内心的感受和感情", sampleWord: "心（　）", sem: "忄", semMeaning: "与心意有关", pho: "青", explain: "「忄（心）」表情感，「青」表读音。" },
  { char: "睛", pinyin: "jīng", meaning: "人或动物看东西的器官", sampleWord: "眼（　）", sem: "目", semMeaning: "与眼睛有关", pho: "青", explain: "「目」表眼睛，「青」表读音。" },
  { char: "请", pinyin: "qǐng", meaning: "有礼貌地请求或邀请", sampleWord: "（　）问", sem: "讠", semMeaning: "与说话有关", pho: "青", explain: "「讠（言）」表说话礼貌，「青」表读音。" },
  { char: "跑", pinyin: "pǎo", meaning: "双脚快速向前移动", sampleWord: "奔（　）", sem: "⻊", semMeaning: "与脚有关", pho: "包", explain: "「⻊（足）」表用脚动作，「包」表读音。" },
  { char: "泡", pinyin: "pào", meaning: "水里冒出的气体球", sampleWord: "水（　）", sem: "氵", semMeaning: "与水有关", pho: "包", explain: "「氵」表水，「包」表读音，水里包着气就是泡泡。" },
  { char: "抱", pinyin: "bào", meaning: "用双臂搂住", sampleWord: "拥（　）", sem: "扌", semMeaning: "与手有关", pho: "包", explain: "「扌（手）」表用手动作，「包」表读音。" },
  { char: "饱", pinyin: "bǎo", meaning: "吃足了饭，不饿了", sampleWord: "吃（　）", sem: "饣", semMeaning: "与食物有关", pho: "包", explain: "「饣（食）」表吃东西，「包」表读音。" },
  { char: "炮", pinyin: "pào", meaning: "能发射的武器或鞭炮", sampleWord: "鞭（　）", sem: "火", semMeaning: "与火有关", pho: "包", explain: "「火」表点火炸响，「包」表读音。" },
  { char: "湖", pinyin: "hú", meaning: "陆地上大片积水", sampleWord: "西（　）", sem: "氵", semMeaning: "与水有关", pho: "胡", explain: "「氵」表水，「胡」表读音。" },
  { char: "蝴", pinyin: "hú", meaning: "会飞的彩色昆虫", sampleWord: "（　）蝶", sem: "虫", semMeaning: "与昆虫有关", pho: "胡", explain: "「虫」表昆虫类，「胡」表读音。" },
  { char: "妈", pinyin: "mā", meaning: "母亲的亲切称呼", sampleWord: "爸（　）", sem: "女", semMeaning: "与女性有关", pho: "马", explain: "「女」表女性，「马」表读音。" },
  { char: "吗", pinyin: "ma", meaning: "放在句末表示疑问", sampleWord: "好（　）？", sem: "口", semMeaning: "与嘴/说话有关", pho: "马", explain: "「口」表语气词说话，「马」表读音。" },
  { char: "城", pinyin: "chéng", meaning: "用土石筑起的城市", sampleWord: "长（　）", sem: "土", semMeaning: "与土地有关", pho: "成", explain: "「土」表土石建筑，「成」表读音。" },
  { char: "诚", pinyin: "chéng", meaning: "说话真实不欺骗", sampleWord: "（　）实", sem: "讠", semMeaning: "与说话有关", pho: "成", explain: "「讠」表言语，「成」表读音，说到做到就是诚实。" },
];

const SEM_DISTRACTORS = [
  { radical: "氵", meaning: "与水有关" },
  { radical: "日", meaning: "与太阳有关" },
  { radical: "忄", meaning: "与心意有关" },
  { radical: "目", meaning: "与眼睛有关" },
  { radical: "讠", meaning: "与说话有关" },
  { radical: "扌", meaning: "与手有关" },
  { radical: "⻊", meaning: "与脚有关" },
  { radical: "火", meaning: "与火有关" },
  { radical: "虫", meaning: "与昆虫有关" },
  { radical: "土", meaning: "与土地有关" },
];

const PHO_POOL = ["青", "包", "胡", "马", "成", "巴", "方", "工"];

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateHanziRun(count = 5): HanziRound[] {
  const picked = shuffle(HANZI_BANK).slice(0, count);
  return picked.map((item, idx) => {
    const semDistractors = shuffle(SEM_DISTRACTORS.filter((d) => d.radical !== item.sem)).slice(0, 3);
    const semOptions = shuffle([{ radical: item.sem, meaning: item.semMeaning }, ...semDistractors]);
    const phoDistractors = shuffle(PHO_POOL.filter((p) => p !== item.pho)).slice(0, 3);
    const phoOptions = shuffle([item.pho, ...phoDistractors]);
    return {
      id: `hz-${idx}-${item.char}`,
      targetChar: item.char,
      pinyin: item.pinyin,
      meaning: item.meaning,
      sampleWord: item.sampleWord,
      semanticRadical: item.sem,
      phoneticRadical: item.pho,
      explain: item.explain,
      semanticOptions: semOptions,
      phoneticOptions: phoOptions,
    };
  });
}

export interface WordRound {
  id: string;
  word: string;
  phonetic: string;
  meaningZh: string;
  exampleEn: string;
  hint: string;
  tiles: { id: string; letter: string }[];
}

const WORD_BANK: Array<{
  word: string;
  phonetic: string;
  meaningZh: string;
  exampleEn: string;
  hint: string;
}> = [
  { word: "APPLE", phonetic: "/ˈæp.əl/", meaningZh: "苹果", exampleEn: "I eat an _____ every morning.", hint: "以 A 开头，中间有两个 P" },
  { word: "CLOUD", phonetic: "/klaʊd/", meaningZh: "云朵", exampleEn: "A white _____ is floating in the sky.", hint: "以 CL 开头，表示天上的云" },
  { word: "RIVER", phonetic: "/ˈrɪv.ər/", meaningZh: "河流", exampleEn: "The boat sails down the _____.", hint: "以 R 开头，结尾是 ER" },
  { word: "SMILE", phonetic: "/smaɪl/", meaningZh: "微笑", exampleEn: "She gave me a warm _____.", hint: "以 S 开头，末尾是不发音的 E" },
  { word: "PLANT", phonetic: "/plɑːnt/", meaningZh: "植物", exampleEn: "Water this little _____ every day.", hint: "以 PL 开头，表示花草植物" },
  { word: "MUSIC", phonetic: "/ˈmjuː.zɪk/", meaningZh: "音乐", exampleEn: "He likes listening to soft _____.", hint: "以 M 开头，五个字母" },
  { word: "HEART", phonetic: "/hɑːt/", meaningZh: "心脏；内心", exampleEn: "Listen to your _____.", hint: "中间藏着 EAR（耳朵）" },
  { word: "EARTH", phonetic: "/ɜːθ/", meaningZh: "地球", exampleEn: "We live on planet _____.", hint: "以 E 开头，结尾是 TH" },
  { word: "DREAM", phonetic: "/driːm/", meaningZh: "梦想；做梦", exampleEn: "Never give up on your _____.", hint: "以 DR 开头，表示梦想" },
  { word: "WATER", phonetic: "/ˈwɔː.tər/", meaningZh: "水", exampleEn: "Drink more _____ after running.", hint: "以 W 开头，结尾是 ER" },
  { word: "TRAIN", phonetic: "/treɪn/", meaningZh: "火车", exampleEn: "We took the fast _____ to Beijing.", hint: "TR + RAIN（雨）去掉一个 R" },
  { word: "GREEN", phonetic: "/ɡriːn/", meaningZh: "绿色", exampleEn: "Spring brings _____ leaves.", hint: "中间有两个 E" },
  { word: "FRIEND", phonetic: "/frend/", meaningZh: "朋友", exampleEn: "You are my best _____.", hint: "结尾刚好是 END（结束）" },
  { word: "BRIGHT", phonetic: "/braɪt/", meaningZh: "明亮的；聪明的", exampleEn: "The sun is very _____ today.", hint: "以 BR 开头，结尾是 IGHT" },
];

const EXTRA_LETTERS = "AEIOURLNSTDMPBHG";

export function generateWordRun(count = 5): WordRound[] {
  const picked = shuffle(WORD_BANK).slice(0, count);
  return picked.map((item, idx) => {
    const letters = item.word.split("");
    const distractors = shuffle(
      EXTRA_LETTERS.split("").filter((ch) => !letters.includes(ch))
    ).slice(0, 2);
    const tiles = shuffle([...letters, ...distractors]).map((letter, tIdx) => ({
      id: `wt-${idx}-${tIdx}-${letter}`,
      letter,
    }));
    return {
      id: `wd-${idx}-${item.word}`,
      ...item,
      tiles,
    };
  });
}
