interface Slider {
  id: "temperature" | "topP" | "topK" | "repetitionPenalty";
  label: string;
  leftLabel: string;
  rightLabel: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
};

export const sliders: Slider[] = [
  {
    id: "temperature",
    label: "创造力",
    leftLabel: "稳定一致",
    rightLabel: "富有表现",
    min: 0.01,
    max: 2,
    step: 0.01,
    defaultValue: 0.8,
  },
  {
    id: "topP",
    label: "声音多样性",
    leftLabel: "平稳",
    rightLabel: "灵动",
    min: 0.01,
    max: 1,
    step: 0.01,
    defaultValue: 0.95,
  },
  {
    id: "topK",
    label: "表现幅度",
    leftLabel: "细腻",
    rightLabel: "戏剧化",
    min: 1,
    max: 10000,
    step: 100,
    defaultValue: 1000,
  },
  {
    id: "repetitionPenalty",
    label: "自然流畅度",
    leftLabel: "富有节奏",
    rightLabel: "富于变化",
    min: 1,
    max: 2,
    step: 0.1,
    defaultValue: 1.2,
  },
];

export function slidersForLanguage(language: "zh" | "en") {
  return language === "zh" ? sliders.filter(({ id }) => id !== "topK") : sliders;
}
