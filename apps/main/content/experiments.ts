type ExperimentPreview = {
  title: string;
  description: string;
  image?: { src: string; alt: string };
};

export const experimentPreviews = {
  "ai-solution-lab": {
    title: "原型工作台",
    description: "将一句话的模糊需求，细化成可交互原型。",
    image: {
      src: "/home/morning/workbench-preview.webp",
      alt: "AI 工作台的实际界面：从业务想法开始梳理需求",
    },
  },
  "ui-lab": {
    title: "UI 实验室",
    description: "不同模型和 Skill，会组合出怎样的页面？",
    image: {
      src: "/home/morning/ui-lab-preview.webp",
      alt: "UI 实验室的实际界面：并排比较同一工作台的两种设计方法",
    },
  },
  "mahjong-tutorial": {
    title: "卡五星实战教学",
    description: "通过八节互动练习，体验三人卡五星的牌理与选择。",
  },
  "ai-life-comics": {
    title: "亲子漫画",
    description: "孩子生活里的点滴，编织成一格格漫画。",
    image: {
      src: "/projects/ai-life-comics/nose/nose-magic.webp",
      alt: "小麦子的生活漫画：把洗鼻子画成一场彩虹冒险",
    },
  },
} satisfies Record<string, ExperimentPreview>;

type ExperimentId = keyof typeof experimentPreviews;

/** 按希望访客浏览的顺序排列。 */
const directoryOrder = ["ai-solution-lab", "ui-lab", "ai-life-comics", "mahjong-tutorial"] as const satisfies readonly ExperimentId[];

export const experimentDirectory: readonly (ExperimentPreview & { workId: ExperimentId })[] = directoryOrder.map((workId) => ({
  workId,
  ...experimentPreviews[workId],
}));
