export interface QuickAction {
  title: string;
  description: string;
  gradient: string;
  href: string;
};

export const quickActions: QuickAction[] = [
  {
    title: "讲述一个故事",
    description: "用富有表现力的 AI 旁白让角色栩栩如生",
    gradient: "from-cyan-400 to-cyan-50",
    href: "/text-to-speech?text=在一座掩映于云雾缭绕群山之间的村庄里，住着一位年迈的钟表匠。他做的钟从不报出准确的时间，却总能道出真相。一个雨夜，一位陌生人走了进来，请他做一座能够显示自己未来的钟。",
  },
  {
    title: "录制一则广告",
    description: "用逼真的 AI 配音打造专业广告",
    gradient: "from-pink-400 to-pink-100",
    href: "/text-to-speech?text=隆重推出 BrightBean 咖啡——你尝过的最顺滑醇香的烘焙。精选自高海拔庄园，慢火烘焙至完美，每周新鲜直送到家。用一杯非凡咖啡唤醒每一天。今天就来试试 BrightBean，首袋免费畅享。",
  },
  {
    title: "执导一场电影",
    description: "为影视作品生成富有张力的对白",
    gradient: "from-violet-500 to-violet-100",
    href: "/text-to-speech?text=雨点猛烈地敲打着窗户，她转过身面对他。“你早就知道了，对不对？”她低声说道，声音几乎要崩溃。他向前一步，咬紧牙关。“我只是做了我必须做的事。”两人之间的沉默，比窗外的暴风雨还要震耳欲聋。",
  },
  {
    title: "为游戏角色配音",
    description: "用鲜活的角色配音打造沉浸式世界",
    gradient: "from-orange-400 to-orange-100",
    href: "/text-to-speech?text=听好了，冒险者。灰谷之境正在崩塌，永恒水晶已碎裂成七块。唯有你才能将它重新拼合。鼓起你的勇气，磨利你的利刃，到黎明之门来见我。时间已经不多了。",
  },
  {
    title: "介绍你的播客",
    description: "从第一秒就牢牢抓住你的听众",
    gradient: "from-blue-500 to-blue-100",
    href: "/text-to-speech?text=大家好，欢迎回到《好奇心》的又一期节目——在这里，我们一起探寻塑造世界的故事、科学与奇思妙想。我是你们的主持人，今天我们请到了一位非凡的嘉宾，他将彻底颠覆你以为自己所了解的一切。",
  },
  {
    title: "引导一次冥想",
    description: "为身心疗愈内容打造舒缓宁静的音频",
    gradient: "from-lime-400 to-lime-100",
    href: "/text-to-speech?text=闭上双眼，深深地吸一口气。轻轻地屏住……然后缓缓呼出。感受一天的重负正慢慢消融。随着每一次呼吸，你都更深地沉入平静之中。此刻，你无需身处别处。就在这里，就在当下。吸入安宁，呼出紧张。",
  },
];
