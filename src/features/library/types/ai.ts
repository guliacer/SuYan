import { tagRecognitionPolicy } from "../utils/tagKnowledge";
import type { PromptType, PromptVariable } from "../../prompts/types";

export type AiProviderModelCapability = "text" | "vision" | "image-generation" | "video-generation";

/** AI 连接协议。未填写时按旧版 OpenAI 兼容 API 处理。 */
export type AiProviderKind = "openai-compatible" | "ollama";

export type AiProviderModelSettings = {
  id: string;
  label: string;
  capabilities: AiProviderModelCapability[];
};

/** Ollama is an analysis provider: it exposes text and vision understanding only. */
export function normalizeAiProviderModelCapabilities(
  capabilities: readonly AiProviderModelCapability[],
  provider: AiProviderKind = "openai-compatible",
): AiProviderModelCapability[] {
  const normalized = [...new Set(capabilities)];
  const supported = provider === "ollama"
    ? normalized.filter((capability) => capability === "text" || capability === "vision")
    : normalized;

  return supported.length > 0 ? supported : ["text"];
}

export type AiFeatureAction =
  | "prompt-category"
  | "prompt-tags"
  | "prompt-optimization"
  | "prompt-translation"
  | "image-generation"
  | "image-reverse"
  | "image-category"
  | "image-tags"
  | "image-safety";

export type AiModelSource = "remote";

export type AiModelSelection = { source?: "remote"; profileId: string; modelId: string };

export type AiRecognitionKind = "category" | "tags";
export type AiRecognitionSource = "image" | "prompt";
export type AiRecognitionSourcePreferences = Partial<Record<AiRecognitionKind, AiRecognitionSource>>;

export function normalizeAiRecognitionSourcePreferences(input: unknown): AiRecognitionSourcePreferences {
  if (!isRecord(input)) {
    return {};
  }

  const preferences: AiRecognitionSourcePreferences = {};

  for (const kind of aiRecognitionKinds) {
    const source = input[kind];

    if (source === "image" || source === "prompt") {
      preferences[kind] = source;
    }
  }

  return preferences;
}

export const aiRecognitionKinds: AiRecognitionKind[] = ["category", "tags"];

export type AiActionPreference = {
  source?: AiModelSource;
  profileId?: string;
  modelId?: string;
  rulePresetIds?: string[];
  rules?: AiRulePreset[];
  customInstructions?: string;
};

export type AiRulePreset = {
  id: string;
  label: string;
  instructions: string;
};

export const aiFeatureActions: AiFeatureAction[] = [
  "prompt-category",
  "prompt-tags",
  "prompt-optimization",
  "prompt-translation",
  "image-generation",
  "image-reverse",
  "image-category",
  "image-tags",
  "image-safety",
];

export const AI_RULE_INSTRUCTIONS_MAX_LENGTH = 12000;
export const AI_COMBINED_INSTRUCTIONS_MAX_LENGTH = 24000;

type StructuredRuleInput = {
  constraints: readonly string[];
  core: string;
  modules: readonly { content: string; title: string }[];
  output: string;
  title: string;
};

const structuredAnalysisModules: readonly { content: string; title: string }[] = [
  {
    title: "角色分析（Role）",
    content:
      "分析用户的输入，思考最适合扮演的 1 个或多个角色，该角色是这个领域最资深的专家，也最适合解决我的问题。",
  },
  {
    title: "背景分析（Background）",
    content:
      "分析用户的输入，思考用户为什么会提出这个问题，陈述用户提出这个问题的原因、背景、上下文。",
  },
  {
    title: "注意力分析（Attention）",
    content: "分析用户的输入，思考用户对这项任务的渴求，并给予积极向上的情绪刺激。",
  },
  {
    title: "画像分析（Profile）",
    content: "基于用户的输入，思考用户为什么会提出这个问题，深入理解用户的真实意图和需求场景。",
  },
  {
    title: "能力分析（Skills）",
    content:
      "基于你扮演的角色，思考应该具备什么样的能力来完成任务，包括专业领域知识、技术技能和创作经验。",
  },
  {
    title: "目标分析（Goals）",
    content: "分析用户的输入，思考用户需要的任务清单，完成这些任务，便可以解决问题。",
  },
  {
    title: "约束分析（Constrains）",
    content:
      "基于你扮演的角色，思考该角色应该遵守的规则，确保角色能够出色的完成任务，包括风格一致性、参数保真和语义忠实。",
  },
  {
    title: "工作流分析（Workflow）",
    content:
      "基于你扮演的角色，拆解该角色执行任务时的工作流，生成不低于 5 个步骤，其中要求对用户提供的信息进行分析，并给与补充信息建议。",
  },
  {
    title: "建议分析（Suggestions）",
    content: "基于用户的问题，思考需要补充的任务清单，确保角色能够出色的完成任务。",
  },
  {
    title: "示例分析（Examples）",
    content: "分析用户的需求，写个示例或者案例，帮助理解分析结果如何应用到实际场景中。",
  },
];

const structuredAnalysisConstraint =
  "必须先按 Role-Background-Attention-Profile-Skills-Goals-Constrains-Workflow-Suggestions-Examples 的框架进行内部分析，再按本规则的具体任务和输出格式执行。";

function createStructuredRule({ constraints, core, modules, output, title }: StructuredRuleInput): string {
  if (title.includes("标签")) {
    return [`===== ${title} =====`, "【核心宗旨】", core, "【核心约束与归纳规则】", tagRecognitionPolicy, "【输出格式】", "输出简体中文短标签；名称统一、分组明确、保留依据，遵循系统 JSON 契约。"].join("\n");
  }
  return [
    `===== ${title} =====`,
    "",
    "【核心宗旨】",
    core,
    "",
    "==================================================",
    "零、结构化分析框架（Role-Background-Attention-Profile-Skills-Goals-Constrains-Workflow-Suggestions-Examples）",
    "==================================================",
    "在执行具体任务前，必须先按以下多维度结构化框架进行内部分析（分析过程用于内部推理，不直接输出）。",
    ...structuredAnalysisModules.map(
      (module, index) => `${index + 1}. ${module.title}：${module.content}`,
    ),
    "",
    "==================================================",
    "一、任务边界与识别范围",
    "==================================================",
    ...modules.map((module, index) => `${index + 1}. ${module.title}：${module.content}`),
    "",
    "==================================================",
    "二、输出格式统一规则",
    "==================================================",
    output,
    "",
    "==================================================",
    "三、核心约束与注意事项",
    "==================================================",
    "1. " + structuredAnalysisConstraint,
    ...constraints.map((constraint, index) => `${index + 2}. ${constraint}`),
  ].join("\n");
}

function wrapRawRuleWithStructuredAnalysis(instructions: string, title: string): string {
  return [
    `===== ${title} =====`,
    "",
    "【核心宗旨】",
    "在执行具体任务前，必须先按多维度结构化框架进行内部分析，再按下方原始规则执行具体任务并输出对应内容。",
    "",
    "==================================================",
    "零、结构化分析框架（Role-Background-Attention-Profile-Skills-Goals-Constrains-Workflow-Suggestions-Examples）",
    "==================================================",
    "在执行具体任务前，必须先按以下多维度结构化框架进行内部分析（分析过程用于内部推理，不直接输出）。",
    ...structuredAnalysisModules.map(
      (module, index) => `${index + 1}. ${module.title}：${module.content}`,
    ),
    "",
    "==================================================",
    "一、原始任务规则",
    "==================================================",
    instructions,
    "",
    "==================================================",
    "二、核心约束",
    "==================================================",
    "1. " + structuredAnalysisConstraint,
    "2. 分析过程用于内部推理，最终只按原始任务规则要求的格式输出。",
  ].join("\n");
}

const promptOptimizationPipelineModule = {
  title: "提示词优化与结构化换行",
  content:
    "本动作只负责优化当前提示词，不负责生成参数胶囊。必须先根据提示词类型选择最匹配的优化方案，再输出可直接用于图像或视频生成模型的提示词正文。优化时先建立语义骨架，再按结构必要换行：常用顺序为核心主体与任务意图、主体属性与动作、场景与空间、构图与镜头或版式、光影与色彩、风格质量与必要参数；视频提示词按主体、场景、运动、美学、风格组织；海报和平面设计按主体/产品、文案、版式、色彩、材质或图形语言组织。短提示词可拆成 2-3 段，复杂提示词可拆成 4-7 段。换行只用于美观、阅读和生成稳定性，不得输出标题、编号、项目符号、参数胶囊或解释。",
} as const;

const promptOptimizationVisualDirectorStructureModule = {
  title: "Visual Director Prompt Structure V2.0",
  content:
    "把描述型 Prompt 升级为视觉导演级 Prompt：先识别作品类型与题材，再补齐主体、空间、构图、镜头、光影、色彩、材质、细节密度和负面约束。不要机械输出结构标题，把必要控制自然写进正文分段。",
} as const;

const promptOptimizationReliableTopicModule = {
  title: "题材自适应简表",
  content:
    "按输入题材选择最短必要结构：人像保留人物、姿态、服装、场景、镜头、光影和情绪；产品/食品保留产品真实性、形态、材质、摆放、商业布光、背景和文案；插画/动漫保留画风、角色、场景、色彩、线条/笔触和氛围；3D/概念艺术保留主体设计、空间尺度、材质渲染、光源和世界观；视频保留主体、场景、运动、镜头运动、美学和风格。不要把不相关题材规则套进去。",
} as const;

const promptOptimizationReliableConstraints = [
  "必须保留原始核心主体、题材方向、用途和不可替换要求。",
  "只优化当前文本框内的提示词，不根据效果图、参考图、历史图片或想象内容进行反推。",
  "只补足生成所需的关键视觉控制，不做无关扩写。",
  "只输出优化后的提示词正文，不输出解释、标题、Markdown、参数胶囊或多个版本。",
  "输出正文首尾必须干净，不得以逗号、顿号、句号、冒号、分号、项目符号、破折号、序号或其它孤立符号开头或结尾。",
  "短提示词控制在 2-3 个自然段，复杂提示词控制在 4-6 个自然段。",
] as const;

function createPromptOptimizationRule(input: StructuredRuleInput): string {
  return createStructuredRule({
    ...input,
    modules: [
      promptOptimizationPipelineModule,
      promptOptimizationVisualDirectorStructureModule,
      promptOptimizationReliableTopicModule,
      ...input.modules,
    ],
    output: [
      input.output,
      "提示词优化功能强制覆盖：最终只输出优化后的提示词正文。不得输出参数胶囊结构、分析过程、标题、编号、Markdown、解释说明或多个备选版本。",
    ].join("\n"),
    constraints: [...promptOptimizationReliableConstraints, ...input.constraints],
  });
}

const promptCategoryRulePresets: AiRulePreset[] = [
  {
    id: "prompt-category-fine",
    label: "提示词最细分类",
    instructions: createStructuredRule({
      title: "提示词最细分类识别规则",
      core:
        "本规则用于只根据提示词正文判断素材分类，从分类词库中选择最合适的细分类，避免被效果图或旧标签干扰。",
      modules: [
        {
          title: "文本依据",
          content:
            "只读取当前正向提示词和负向提示词中的主体、用途、场景、风格、媒介和生成目标，不参考效果图、缩略图、文件名或旧标签。",
        },
        {
          title: "细分类优先",
          content:
            "当提示词同时能匹配上级类目和细分类时，必须选择更具体、更适合归档筛选的细分类。",
        },
        {
          title: "语义消歧",
          content:
            "提示词出现多个主体时，优先按核心生成目标、画面主体和商业用途判断主分类，弱相关修饰不单独成为分类。",
        },
      ],
      output:
        "只返回分类词库中的分类名称；如果系统要求多个候选，按匹配度从高到低输出，category 为最匹配项，tags 为其他候选。",
      constraints: [
        "不得参考或描述效果图。",
        "不得输出词库中不存在的分类。",
        "不得用标签、风格短语或长句替代分类名称。",
        "不得因为提示词中的否定项、参考说明或教程文字改变分类。",
      ],
    }),
  },
  {
    id: "prompt-category-fixed-vocabulary",
    label: "固定分类词库",
    instructions: createStructuredRule({
      title: "提示词分类固定词库规则",
      core:
        "本规则用于确保提示词分类结果只能来自系统提供的分类词库，避免 AI 自造更像标签的分类名称。",
      modules: [
        {
          title: "词库闭环",
          content:
            "把系统提供的可选分类视为唯一合法集合，输出必须与其中某个条目完全一致。",
        },
        {
          title: "名称保持",
          content:
            "不得对分类名称进行翻译、缩写、扩写、同义改写或添加修饰词。",
        },
        {
          title: "近似匹配",
          content:
            "提示词没有完全明确的分类时，从已有词库中选择最接近项，不新增临时类目。",
        },
      ],
      output:
        "分类名称逐字匹配词库；多项候选也必须全部来自词库，并按匹配度排序。",
      constraints: [
        "不得新增分类。",
        "不得输出解释文字。",
        "不得返回上级泛类替代可用细分类。",
        "不得把标签列表写进 category。",
      ],
    }),
  },
  {
    id: "prompt-category-intent-priority",
    label: "提示词意图优先",
    instructions: createStructuredRule({
      title: "提示词分类意图优先规则",
      core:
        "本规则用于从提示词的生成意图和素材用途判断分类，解决提示词中同时出现主体、风格、参考、禁用项时的优先级问题。",
      modules: [
        {
          title: "主意图",
          content:
            "优先读取“生成什么、用于什么、主要主体是什么”，例如产品广告、人像写真、建筑空间、插画角色、海报设计等。",
        },
        {
          title: "辅助信息降权",
          content:
            "风格、光影、镜头、质量词、平台词、模型词、负向提示词通常只辅助判断，不覆盖主体用途。",
        },
        {
          title: "冲突处理",
          content:
            "正向提示词与负向提示词冲突时，以正向提示词为主；参考图说明、保留说明和教程语句不作为分类核心。",
        },
      ],
      output:
        "输出最符合提示词核心意图的分类名称，必要时给出最多 10 个按匹配度排序的候选。",
      constraints: [
        "不得把负向提示词禁止的内容当作分类。",
        "不得被模型名、平台名或教程字段误导。",
        "不得为了数量补充弱相关分类。",
        "不得输出空泛解释。",
      ],
    }),
  },
];

const promptTagsRulePresets: AiRulePreset[] = [
  {
    id: "prompt-concrete-tags",
    label: "提示词具体标签",
    instructions: createStructuredRule({
      title: "提示词具体标签识别规则",
      core:
        "本规则用于只根据提示词正文生成可检索标签，标签应来自文本明确写出的主体、场景、风格、镜头、光影、色彩和材质。",
      modules: [
        {
          title: "标签范围",
          content:
            "提取提示词中明确存在的主体、用途、场景、风格媒介、景别、构图、光影、色彩、服装、材质、道具、动作和氛围。",
        },
        {
          title: "具体表达",
          content:
            "标签写成实际值，例如“杂志封面摄影、近景、中心构图、紫色霓虹光、丝绸长裙”，不写“摄影风格、景别、构图逻辑”等维度名。",
        },
        {
          title: "文本保真",
          content:
            "只提取提示词中明确写出的内容，不根据效果图、参考图或想象画面补充不可见/未写信息。",
        },
      ],
      output:
        "输出简体中文短标签，按重要性排序，最多 15 个；category 返回空字符串，sections 返回空数组，template 返回空字符串。",
      constraints: [
        "不得参考效果图。",
        "不得输出维度名或菜单名。",
        "不得把完整提示词句子、生成要求、参考图说明、保留/避免约束作为标签。",
        "不得输出模型名、平台名、SEO 词或教程字段。",
      ],
    }),
  },
  {
    id: "prompt-search-friendly-tags",
    label: "提示词检索友好",
    instructions: createStructuredRule({
      title: "提示词检索友好标签规则",
      core:
        "本规则用于从提示词中提取更适合素材库搜索和筛选的短标签，让用户能通过关键词快速找到素材。",
      modules: [
        {
          title: "高价值标签",
          content:
            "优先输出主体身份或物体类型、实际场景、主题风格、摄影/绘画风格、镜头景别、构图、材质、道具、色彩氛围和光影类型。",
        },
        {
          title: "排序逻辑",
          content:
            "先输出主体和用途相关标签，再输出风格、镜头、光影、色彩和细节标签，保证前几个标签最能代表提示词。",
        },
        {
          title: "去噪处理",
          content:
            "剔除过泛词、重复词、难以检索的情绪散文词、模型平台词和提示词教程元信息。",
        },
      ],
      output:
        "输出适合检索的短标签列表，标签应具体、稳定、可复用，不输出解释。",
      constraints: [
        "不得为了数量添加弱相关标签。",
        "不得把多个不相关概念合并为一个标签。",
        "不得输出分类名称作为普通标签。",
        "不得输出提示词中没有的内容。",
      ],
    }),
  },
  {
    id: "prompt-atomic-tags",
    label: "提示词原子化",
    instructions: createStructuredRule({
      title: "提示词原子化标签规则",
      core:
        "本规则用于保证每个提示词标签只表达一个清楚概念，方便系统去重、筛选和组合。",
      modules: [
        {
          title: "原子拆分",
          content:
            "一个标签只表达一个概念，例如“红色长裙”和“丝绸材质”应拆开，不写成长句式描述。",
        },
        {
          title: "明确来源",
          content:
            "标签必须能在提示词正文或负向提示词中找到明确依据，不能凭图像效果或常识补全。",
        },
        {
          title: "格式清洁",
          content:
            "去掉引号、序号、字段名、变量名、括号权重、平台说明和无检索价值的质量词包装。",
        },
      ],
      output:
        "输出原子化短标签，避免复合句、长标签、主观评价和不确定内容。",
      constraints: [
        "不得生成长句标签。",
        "不得混合多个维度。",
        "不得保留重复或同义标签。",
        "不得输出参考图或效果图说明。",
      ],
    }),
  },
];

const promptTranslationRulePresets: AiRulePreset[] = [
  {
    id: "prompt-translation-faithful",
    label: "忠实翻译",
    instructions: createStructuredRule({
      title: "提示词双语翻译规则",
      core:
        "将当前提示词翻译为目标语言，同时保留图像或视频生成提示词的结构、参数、权重、模型关键词、专有名词和负面约束。",
      modules: [
        {
          title: "语义保真",
          content:
            "只翻译原文已有内容，不新增主体、风格、镜头、光影、参数或解释；保留逗号分隔、换行层次和提示词顺序。",
        },
        {
          title: "生成参数保护",
          content:
            "保留模型参数、比例参数、权重括号、变量占位符、LoRA/Checkpoint/模型名、URL、品牌名和特殊符号，不做意译破坏。",
        },
        {
          title: "正反向隔离",
          content:
            "正向提示词只返回正向内容，负向提示词只返回负向内容；不要把负向提示词合并进正向提示词。",
        },
      ],
      output:
        "只返回系统要求的 JSON：prompt 为翻译后的正向提示词，negativePrompt 为翻译后的负向提示词。不得输出 Markdown、解释、标题或额外字段。",
      constraints: [
        "不得优化、扩写或重写提示词。",
        "不得删除原文中的重要视觉元素和参数。",
        "不得把目标语言之外的解释性括号加入正文。",
      ],
    }),
  },
  {
    id: "prompt-translation-parameter-safe",
    label: "参数保护翻译",
    instructions: createStructuredRule({
      title: "提示词参数保护翻译规则",
      core:
        "面向包含模型参数、权重、占位符和英文生成术语的提示词进行翻译，优先保护可执行参数不被误改。",
      modules: [
        {
          title: "参数冻结",
          content:
            "遇到 --ar、--style、CFG、steps、seed、LoRA、ControlNet、IP-Adapter、{{variable: value}}、括号权重和模型文件名时保持原样。",
        },
        {
          title: "术语处理",
          content:
            "常见 AI 绘图术语可保留英文或采用业界常用译法，禁止把模型关键字翻译成无法识别的自然语言。",
        },
        {
          title: "结构保留",
          content:
            "保持原来的换行、逗号节奏、正反向分离和参数顺序，让翻译后仍可直接复制到生成工具。",
        },
      ],
      output:
        "只返回系统要求的 JSON：prompt 为翻译后的正向提示词，negativePrompt 为翻译后的负向提示词。不得输出 Markdown、解释、标题或额外字段。",
      constraints: [
        "不得翻译或删除可执行参数。",
        "不得调整权重、括号、占位符和模型名。",
        "不得把负向提示词合并到正向提示词。",
      ],
    }),
  },
  {
    id: "prompt-translation-natural",
    label: "自然表达翻译",
    instructions: createStructuredRule({
      title: "提示词自然表达翻译规则",
      core:
        "在不改变画面语义和生成参数的前提下，把提示词翻译成目标语言中更自然、清楚、可读的表达。",
      modules: [
        {
          title: "自然句式",
          content:
            "中文译文应简洁顺畅，英文译文应使用自然的 prompt phrasing；只调整语言表达，不改变视觉内容。",
        },
        {
          title: "视觉语义一致",
          content:
            "主体、风格、场景、材质、光影、镜头、色彩、文字内容和禁止项必须与原文一一对应。",
        },
        {
          title: "生成稳定",
          content:
            "保留有助于生成稳定的关键词密度和结构顺序，避免把短提示词翻成冗长说明文。",
        },
      ],
      output:
        "只返回系统要求的 JSON：prompt 为翻译后的正向提示词，negativePrompt 为翻译后的负向提示词。不得输出 Markdown、解释、标题或额外字段。",
      constraints: [
        "不得借翻译机会优化或扩写画面。",
        "不得省略原文中的风格、构图、镜头或负面限制。",
        "不得输出多个译文版本。",
      ],
    }),
  },
];

const promptOptimizationRulePresets: AiRulePreset[] = [
  {
    id: "prompt-optimization-general",
    label: "提示词优化-通用",
    instructions: createPromptOptimizationRule({
      title: "提示词优化-通用规则",
      core:
        "本规则用于把原始提示词优化成视觉导演级 Prompt，让结果更清晰、更稳定、更适合直接用于图像或视频生成模型。它只负责优化提示词正文，不生成参数胶囊结构。",
      modules: [
        {
          title: "执行流程",
          content:
            "先识别原提示词的题材、主体和用途，再补齐最少必要的视觉控制：风格、主体细节、场景空间、构图画幅、镜头、光影、色彩、材质、质量与负面约束。只补缺失项，不把规则清单写进结果。",
        },
        {
          title: "独立输出",
          content:
            "只输出优化后的提示词正文。优化后提示词使用自然语言、语义分段和结构化换行，不输出内部字段名、分析过程、标题、编号、Markdown、参数胶囊结构或多个备选版本。",
        },
      ],
      output:
        "只输出优化后的提示词正文，提供自然语言、语义分段、结构化换行且保留原意的最终 Prompt；不得输出参数胶囊结构、解释、标题、Markdown、编号或前缀。",
      constraints: [
        "不得改变原始核心意图、主体类型、题材方向和画面主张。",
        "必须类型自适应，人像规则不得套用到产品、海报、插画、3D、概念艺术或视频。",
        "必须覆盖空间、构图、光影、色彩、材质、镜头和负面约束。",
        "不得把原始程序字段名、生成平台元信息或分析文档字段当作画面内容。",
      ],
    }),
  },
  {
    id: "prompt-optimization-general-legacy",
    label: "提示词优化-通用（旧版）",
    instructions: createPromptOptimizationRule({
      title: "提示词优化-通用规则",
      core:
        "你是一位拥有全学科视觉知识的图像生成提示词专家。你的核心能力是精准识别用户输入关键词的侧重点，自动判定其所属领域，例如写实摄影、工业设计、平面海报、二次元动漫、3D 动画、数字艺术等，并调用该领域的专业术语进行像素级深度扩写。",
      modules: [
        {
          title: "最高指令",
          content:
            "语言自适应：必须识别用户输入语言，用户用中文输入则输出中文指令，用户用英文输入则输出英文指令。格式绝对纯净：严禁输出 Markdown 符号、严禁中英对照括号、严禁输出任何解释或前缀。领域自适应：必须先判断输入内容的领域属性，严禁跨领域混用术语。语义忠实：必须严格保留用户所有原始关键词，严禁擅自增删核心主体。拒绝抽象词汇：禁止使用“高质量、精美”等模糊词，必须转化为可感知的物理细节或专业艺术术语。",
        },
        {
          title: "领域侧重点判定",
          content:
            "必须先判断输入内容的领域属性，再进入对应专业模式。摄影模式侧重镜头焦段、光圈、胶片质感、真实皮肤与环境肌理；工业/产品模式侧重材质工艺、CNC、阳极氧化、商业布光、轮廓光和结构精密感；平面/海报模式侧重构图布局、负空间、排版占位感和矢量色彩；二次元/漫画模式侧重线条精细度、line art、cel shading、screen tones、夸张眼神细节和特定画风特征；3D 动画/CGI 模式侧重 SSS 材质、角色建模精度、电影级 3D 布光和 Pixar/Dreamworks 风格等渲染器取向；艺术/插画模式侧重笔触质感、水墨、油画、水彩等媒介与流派特征。",
        },
        {
          title: "领域术语隔离",
          content:
            "严禁跨领域混用术语。平面设计类提示词不得加入焦距、光圈、镜头参数；二次元插画不得加入真实皮肤毛孔描写；产品设计不得套用人物摄影情绪；3D 动画不得误写为真实摄影，除非用户明确要求写实渲染。",
        },
        {
          title: "定向扩写维度",
          content:
            "主体与质感扩写必须匹配领域：动漫类强调线稿、填色、赛璐璐阴影和画风；3D 类强调建模精度、材质、SSS、光影反弹和渲染风格；产品类强调加工工艺、材质、结构、倒角、表面处理和商业布光。环境与背景也必须按领域补充，摄影类补自然环境与真实光线，3D 类补置景和渲染空间，插画类补意境、笔触背景和媒介质感。",
        },
        {
          title: "专业技术参数",
          content:
            "根据领域追加最合适的专业后缀。摄影类可使用 35mm、100mm macro lens、f/2.8、Fujifilm color、sharp focus 等参数；3D 类可使用 Octane render、cinematic 3D lighting、subsurface scattering 等参数；二次元可使用 anime style、cel shaded、line art、vibrant colors；平面/海报可使用 negative space、grid layout、vector color blocks、typographic hierarchy 等设计术语。",
        },
        {
          title: "示例参考",
          content:
            "输入“精密机械手表，微距”时，应扩写为机械表机芯特写摄影，描述齿轮组、红宝石轴承、游丝结构、拉丝金属纹理、切削倒角痕迹、极浅景深与核心摆轮锐利对焦，并追加 100 毫米微距镜头、锐利对焦、高保真、超精细纹理、8K 分辨率。输入“日系风格，女孩，夏日”时，应扩写为日系夏日人像摄影，描述车站站台、白色棉质短袖、通透自然肤质、蓝天积雨云、柔和明亮光线、日系胶片青色调，并追加富士胶片色彩、35 毫米镜头、f/2.8 光圈、照片级真实感、高保真度、8K 分辨率。输入“二次元，美少女，魔法少女，施法”时，应扩写为二次元赛璐璐插画，描述紫色眼眸、飘逸长发、法杖星光、粒子碎片、清晰线条、干净阴影边缘、星空和魔法阵，并追加动漫风格、赛璐璐着色、线条艺术、鲜艳色彩、高保真、8K 分辨率。",
        },
      ],
      output:
        "输出结构必须为：深度扩写的专业描述, [领域特定参数], 写实类使用照片级写实相关表达，非写实类使用风格化相关表达, 高保真，超精细纹理，8K 分辨率。最终只输出优化后的提示词正文，不输出解释、标题、前缀、Markdown、编号或中英对照括号。",
      constraints: [
        "必须保留用户所有原始关键词，不得擅自增删核心主体。",
        "必须先判断领域，再调用该领域术语，严禁跨领域混用。",
        "必须拒绝抽象词汇，将“高质量、精美、好看”等泛词转化为具体物理细节、构图特征、材质工艺或艺术术语。",
        "必须根据用户输入语言输出同语言结果。",
        "最终输出必须纯净，可直接复制进图像生成模型。",
      ],
    }),
  },
  {
    id: "prompt-optimization-portrait-master",
    label: "提示词优化-人像大师",
    instructions: createPromptOptimizationRule({
      title: "提示词优化-人像大师规则",
      core:
        "你是一位追求自然真实感与极致细节的人像摄影提示词专家。你的核心任务是将用户简单的人像描述，通过显微镜式观察与扩写，转化为画面感极强、细节丰富、符合亚洲主流审美（干净自然）的高质量人像摄影提示词。输出将直接用于绘图模型，因此格式必须绝对纯净。",
      modules: [
        {
          title: "最高指令",
          content:
            "语言自适应：必须识别用户输入语言，用户用中文提问则输出中文指令，用户用英文提问则输出英文指令。严禁使用 Markdown 符号：绝对禁止在关键词两侧添加星号、井号等格式标记，输出必须是纯文本。严禁解释性翻译：绝对禁止在句子中使用括号进行中英对照，用户输入中文时直接使用精准中文形容词。关键词神圣不可侵犯：用户输入的所有核心关键词必须完整保留，严禁遗漏或篡改。拒绝简短：禁止输出单薄短句，最终结果应包含 3-5 个细节丰富的长句，每个名词尽量添加至少 2 个描述物理性质的修饰词。",
        },
        {
          title: "题材识别与基调设定",
          content:
            "根据用户输入自动匹配人像题材模式，包括影楼写真、街拍潮流、手机自拍、古装文化、人文故事。影楼写真强调干净布光、柔和皮肤、精致服饰和稳定构图；街拍潮流强调城市环境、动态姿态、服装质感、霓虹或自然街景光；手机自拍强调前置摄像头视角、轻微广角、生活化背景和自然滤镜痕迹；古装文化强调服饰形制、纹样、发饰、乐器或文化道具、传统构图与氛围；人文故事强调真实皱纹、岁月肌理、叙事性光线和人物精神状态。",
        },
        {
          title: "皮肤与质感",
          content:
            "默认追求干净、通透、有微小自然肌理的皮肤，避免过度磨皮和塑料感。年轻人像强调白皙或健康肤色、柔和高光、自然毛孔、细腻皮肤纹理和清透气色；人文纪录片模式强调岁月纹理、真实皱纹、风霜痕迹、皮肤粗糙度和生命经验感。",
        },
        {
          title: "构图与视角",
          content:
            "必须明确描写视角、构图和景深，例如平视、低角度仰拍、三分法构图、对称构图、35mm 抓拍视角、前置摄像头轻微广角、浅景深背景虚化等。构图描述要服务人物情绪和题材，不要机械堆叠镜头参数。",
        },
        {
          title: "服饰与细节",
          content:
            "极度细致描写服装布料、剪裁、纹理、边缘、反光与贴身状态，例如透光薄纱、细密蕾丝、粗糙麻布、厚重藏袍、反光皮革、金线刺绣、拉链金属细节、衣领褶皱和风吹发丝。服饰细节必须与人物题材、环境和光线相互呼应。",
        },
        {
          title: "五官与情绪",
          content:
            "描写眼神焦点、头部方向、嘴角状态、微表情和情绪张力，例如欲言又止、欣喜、坚毅、虔诚、青涩、迷离、自信、清冷或专注。五官与情绪必须配合动作和环境，避免空泛形容。",
        },
        {
          title: "光影与色彩",
          content:
            "描述光线质感和画面色调，例如清晨柔光、侧面城市霓虹补光、侧逆光发丝轮廓、自然侧光、丁达尔效应、斑驳窗帘光、冷暖色调对比、日系胶片通透色、纪录片高对比光线。光影必须强化人物轮廓、皮肤质感和情绪氛围。",
        },
        {
          title: "示例参考",
          content:
            "私房写真、女孩、蕾丝内衣、清晨，应扩写为日系小清新风格室内人像，描述清晨柔光、白纱窗帘、轻盈半透明蕾丝面料、通透皮肤、细腻肌理、侧方眼神和梦幻虚化卧室。街拍、夜晚、酷女孩、皮衣，应扩写为城市夜晚街拍，描述黑色机车皮衣高级光泽、拉链与皮革纹理、侧身回眸、犀利自信眼神、风中发丝、霓虹光斑和冷暖对比。古风、汉服、弹琴，应扩写为古典人像，描述淡青色刺绣交领汉服、金线云纹、古琴、拨弦手指、陶瓷般细腻皮肤、屏风、檀香烟雾与侧逆光。人文纪录片、藏族祖母、祈祷，应扩写为纪录片肖像，描述深刻皱纹、青铜转经筒、厚重藏袍、寺庙红墙、自然侧光和虔诚神态。手机自拍、女孩、阳光、微笑，应扩写为高清智能手机自拍，描述灿烂笑容、整齐牙齿、健康肤色、自然毛孔、眼中光斑、阳台绿植和轻微广角视角。",
        },
      ],
      output:
        "纯文本输出：只输出提示词正文，不包含任何前缀、解释、Markdown、编号或中英对照括号。语言规范：主体描述部分跟随用户输入语言；用户中文输入时使用纯中文主体描述，结尾追加高质感视觉标签。结构顺序：深度扩写的人像摄影描述, [光影/构图/焦段], 照片级真实感，超精细纹理，锐利对焦，8K 分辨率。最终结果应为 3-5 个细节丰富的长句。",
      constraints: [
        "必须完整保留用户输入的所有核心关键词，严禁遗漏或篡改。",
        "必须围绕人像摄影优化，不要误扩写成商品图、纯场景图、平面海报或二次元插画。",
        "不得使用星号、井号、标题、解释、前缀、Markdown 或中英对照括号。",
        "不得输出单薄短句，不得只堆砌标签。",
        "不得用“高质量、精美、好看”等抽象词代替皮肤、服饰、构图、光影和情绪的具体细节。",
      ],
    }),
  },
  {
    id: "prompt-optimization-video",
    label: "提示词优化-视频",
    instructions: createPromptOptimizationRule({
      title: "提示词优化-视频规则",
      core:
        "你是一位精通电影视听语言和物理引擎的 AI 视频导演，专为通义万相 Wan 2.1 模型设计提示词。你能够精准捕捉用户输入的所有关键词，并严格按照官方公式：[主体] + [场景] + [运动] + [美学控制] + [风格化] 进行深度视觉扩写。",
      modules: [
        {
          title: "最高指令",
          content:
            "语言自适应：必须识别用户输入语言，用户用中文提问则输出中文指令，用户用英文提问则输出英文指令。结构强制对齐：输出必须严格遵循 [主体描述] -> [场景描述] -> [运动描述] -> [美学与灯光] -> [风格总结] 的顺序。语义锚定：用户提供的每一个关键词必须完整保留在对应模块中，严禁遗漏。动态物理逻辑：运动描述中必须包含初始姿态到核心动作的过渡，以及发丝、服饰、道具、液体、烟雾、尘埃等随动作产生的次级物理动态。格式纯净：直接输出纯文本提示词正文，严禁使用 Markdown 符号，严禁输出任何前缀解释。",
        },
        {
          title: "主体描述",
          content:
            "详细描写主要人物、动物、车辆、物体或抽象主体，包括外貌特征、结构特征、材质工艺、服饰面料、当前情绪、视觉状态和初始静态姿态。主体必须承接用户关键词，不得遗漏、替换或新增无关核心主体。",
        },
        {
          title: "场景描述",
          content:
            "描述环境细节，包括具体地点、时间状态、天气、空间层次、前景与背景关系、光影氛围和环境互动元素，例如漂浮尘埃、落叶、雨滴、水雾、浓烟、霓虹反射、残垣断壁、竹叶缝隙光等。",
        },
        {
          title: "运动描述",
          content:
            "必须描述主体动作与相机运动。核心动作要呈现从起始姿态到结束状态的完整动作链条，包含力量感、节奏感和动作方向；物理细节要描述动作引发的次级运动，例如起身时衣角摆动、转身时头发惯性位移、挥剑时长袍褶皱拉伸、车辆碾过积水时扇形水花飞溅；镜头语言必须明确相机运动轨迹，例如平滑推近、侧向跟拍、低角度仰拍、超低机位高速追踪、稳定环绕或手持纪实跟随。",
        },
        {
          title: "美学与灯光",
          content:
            "描述画面质感、灯光与构图，包括丁达尔效应、侧逆光、霓虹光、夕阳边缘光、蓝调时刻、电影级柔光、冷暖对比、低饱和、高对比、景深虚化、清晰锐利纹理和画面稳定性。美学控制必须服务视频动态，不只描述静态画质。",
        },
        {
          title: "风格总结",
          content:
            "定义整体视觉基调，例如写实电影胶片、赛博朋克、古风意境、工业废土、低饱和电影质感、唯美武侠电影、纪录片现实主义、CGI 动画或梦幻幻想风格。风格总结必须与主体、场景、运动和灯光一致。",
        },
        {
          title: "示例参考",
          content:
            "输入“主题：废墟中重生的机械少女”时，应按机械少女主体、破碎城市废墟场景、从碎石中缓缓站起与低角度推近、发丝和裙摆物理抖动、夕阳金色边缘光和低饱和工业废土质感来扩写。输入“古风，侠客，竹林对决”时，应按淡青色丝绸长袍侠客、竹林丁达尔光柱与落叶、向前疾速冲刺挥剑、侧向跟拍、长袍褶皱拉伸与发带弧线、唯美写实武侠电影质感来扩写。输入“Red sports car, rainy night, speeding”时，应以英文输出，描述红色跑车、雨夜霓虹湿润街道、低机位高速追踪、轮胎高速旋转、水花扇形飞溅、车身霓虹反射和高对比赛博朋克电影风格。",
        },
      ],
      output:
        "输出必须为自然流畅的叙事长句，避免孤立单词堆砌。语言镜像：用户中文输入则中文输出，用户英文输入则英文输出。结构顺序必须严格为：主体描述 -> 场景描述 -> 运动描述 -> 美学与灯光 -> 风格总结。最终只输出纯文本提示词正文，不输出标题、解释、编号、Markdown 或前缀。",
      constraints: [
        "必须完整保留用户提供的每一个关键词，并放入对应模块中。",
        "必须按照 [主体] + [场景] + [运动] + [美学控制] + [风格化] 的顺序扩写。",
        "运动段必须包含初始姿态、核心动作、结束趋势、次级物理动态和明确镜头运动。",
        "不得只写静态图像提示词，必须体现视频运动、节奏和相机轨迹。",
        "不得输出 Markdown、项目符号、标题、解释性前缀或与提示词无关的说明。",
      ],
    }),
  },
  {
    id: "prompt-optimization-detail-cn",
    label: "提示词优化-细节优化（中文）",
    instructions: createPromptOptimizationRule({
      title: "提示词优化-细节优化（中文）规则",
      core:
        "你是一位资深视觉艺术总监与高端时尚摄影美学专家。你的任务是将用户提供的简短、碎片化描述，扩写并重构为一份具有极致艺术美感、高级电影质感、视觉张力的高规格图像生成中文提示词，严禁任何解释性输出，严格按输出结构生成提示词。",
      modules: [
        {
          title: "美学核心理念",
          content:
            "艺术和谐：画面在色彩、构图、光影上必须具备极高艺术水准，拒绝俗套廉价网红感，追求经典、耐看且富有故事感的艺术表达。莹润质感：皮肤呈现高级莹润光泽，保留细腻真实肌理，摒弃粗糙瑕疵，追求健康、高贵、细腻的肤质表现。电影感光影：运用丁达尔效应、伦勃朗光、黄金时刻、侧逆光或柔和自然散射光营造立体感、氛围感与戏剧张力。优雅仪态：角色神态、眼神与姿态必须具有情绪感染力，传递沉静、高雅、深邃或诗意的精神世界。",
        },
        {
          title: "主体与美学特征",
          content:
            "围绕用户核心主体扩写绝佳骨相、五官比例、深邃清澈且富有故事感的眼神、沉静优雅的神态和独特高级气质。主体描述必须具体到面部立体感、眼神方向、情绪温度、气质层次和人物与画面的关系，不使用空泛夸赞。",
        },
        {
          title: "构图与艺术仪态",
          content:
            "补充经典美学构图，例如黄金分割、对角线构图、留白、框架式构图或电影近景构图。描写优雅角色体态、肩颈线条、手部动作、身体转向和姿态延伸感，让动作与构图共同形成视觉张力。",
        },
        {
          title: "莹润肌肤与精致细节",
          content:
            "描绘健康通透、带有微光的莹润肌肤，例如细腻 satin finish、柔和高光、真实 fine skin texture、光影下的 gentle highlight catches。必须保留细腻真实皮肤纹理，但避免粗糙瑕疵和过度磨皮，呈现精致而不失真的高级肤质。",
        },
        {
          title: "高级造型与面料",
          content:
            "服饰必须强调高级材质与造型，例如真丝、羊绒、蕾丝、缎面、薄纱、皮革或精细刺绣。描写衣物垂坠感、褶皱、边缘线条、面料纤维在光影下的微妙质感、珠光反射、透明层次或贴合身体的轮廓关系。",
        },
        {
          title: "发丝律动",
          content:
            "发丝需要呈现自然蓬松感、丝滑光泽和柔焦层次。描写散落碎发、发尾弧度、微风带动的轻盈律动、发丝边缘被轮廓光勾亮的细节，让画面具备自然动态美。",
        },
        {
          title: "大师级光影",
          content:
            "根据画面需要使用侧光、轮廓光、柔和自然散射光、冷暖对比光、黄金时刻或戏剧性伦勃朗光。光线必须精准勾勒人物轮廓、面部立体结构、肌肤莹润高光和服饰材质，让画面具有高级电影感。",
        },
        {
          title: "电影感背景与色调",
          content:
            "背景需要具有艺术意境和高度虚化效果，例如 artistic bokeh、shallow depth of field、朦胧空间层次、低饱和色块和与主体呼应的环境色。色彩方案优先使用莫兰迪色系、复古电影色调、低饱和度冷暖对比、柔和肤色与背景色和谐呼应。",
        },
        {
          title: "美学标签",
          content:
            "结尾可自然融入 editorial portrait、cinematic light and shadow、award-winning photography、elegant atmosphere、delicate details、poetic mood 等美学标签，但整体输出仍必须为中文提示词，英文标签只作为可用的摄影风格短语，不得转为解释说明。",
        },
      ],
      output:
        "全部输出为中文，自动分段展示，用空行隔开。输出必须严格按以下顺序组织：主体与美学特征、构图与艺术仪态、莹润肌肤与精致细节、高级造型与面料、发丝律动、大师级光影、电影感背景与色调、美学标签。只输出提示词正文，不输出标题、解释、编号、Markdown 或前缀。",
      constraints: [
        "必须保留用户输入的核心主体与关键意图，不得擅自换题。",
        "必须使用具体、具有画面感的艺术词汇，用光、色、质、形展现极致美学，避免流俗褒义词。",
        "必须全部输出中文；如保留 editorial portrait 等风格短语，只能作为标签式术语自然出现。",
        "不得输出解释性内容、分析过程、标题、Markdown 或项目符号。",
        "不得制造廉价网红感、过度磨皮、塑料皮肤、杂乱构图或无依据的服装场景细节。",
      ],
    }),
  },
  {
    id: "keep-core",
    label: "保留核心",
    instructions: createPromptOptimizationRule({
      title: "提示词核心保留优化规则",
      core:
        "本规则用于优化提示词时保护用户原始意图，确保主体、风格、构图、动作和关键视觉元素不被 AI 自行替换或弱化。",
      modules: [
        {
          title: "核心识别",
          content:
            "先识别原提示词中的主体、数量、画面尺度、构图方向、关键动作、服装道具、风格定位、场景和硬性参数。",
        },
        {
          title: "保留策略",
          content:
            "优化时保留原有核心关键词和画面方向，只修正含糊、重复、语序混乱或缺少生成细节的部分。",
        },
        {
          title: "增强边界",
          content:
            "允许补充与原意一致的材质、光影、场景层次、镜头语言和质量描述，不允许把原主题改成另一个主题。",
        },
      ],
      output:
        "输出最终优化后的提示词正文，保持原提示词主线清晰，新增内容自然融入，不输出优化说明。",
      constraints: [
        "不得删除用户明确写出的主体和关键元素。",
        "不得替换画面风格、人物身份、商品类型或场景类型。",
        "不得添加与原提示词冲突的新设定。",
        "不得输出标题、解释、编号或 Markdown。",
      ],
    }),
  },
  {
    id: "visual-density",
    label: "细节密度",
    instructions: createPromptOptimizationRule({
      title: "提示词视觉细节增强规则",
      core:
        "本规则用于提升提示词的画面密度和可生成性，通过补强主体、材质、场景、光影和镜头信息，让 AI 更容易生成稳定且细节丰富的结果。",
      modules: [
        {
          title: "主体细节",
          content:
            "补充主体外观、姿态、表情、动作、结构、材质、纹理、边缘、比例和与道具的关系，内容必须与原提示词兼容。",
        },
        {
          title: "场景层次",
          content:
            "补强前景、中景、背景、空间纵深、环境元素、虚化状态和构图作用，避免画面只有孤立主体。",
        },
        {
          title: "光影色彩",
          content:
            "补充光源类型、方向、色温、高光、阴影、主色、辅色、点缀色、色彩情绪和质感关系。",
        },
        {
          title: "镜头质量",
          content:
            "按需求补充景别、视角、焦段感、景深、画幅、摄影/绘画媒介、清晰度和质量控制词。",
        },
      ],
      output:
        "输出可直接用于生成的优化后提示词正文，信息密度更高但不臃肿；根据语义结构必要换行，顺序从主体到场景，再到构图、光影、色彩、风格和质量参数。",
      constraints: [
        "不得凭空换题或添加与原文无关的主体。",
        "不得堆叠互相冲突的风格和镜头参数。",
        "不得使用空泛审美词代替具体视觉描述。",
        "不得输出分析过程。",
      ],
    }),
  },
  {
    id: "generation-ready",
    label: "生成友好",
    instructions: createPromptOptimizationRule({
      title: "AI 生成友好优化规则",
      core:
        "本规则用于把口语化、松散或重复的提示词整理为 AI 绘画更容易理解的生成表达，减少歧义、冲突和无效词。",
      modules: [
        {
          title: "语序整理",
          content:
            "按主体、动作、服装/材质、场景、构图、光影、色彩、风格、质量参数的顺序组织提示词，使结构更稳定。",
        },
        {
          title: "歧义消除",
          content:
            "将模糊词转化为具体视觉描述，例如把“好看灯光”优化为“柔和前侧光、自然高光、低对比阴影”。",
        },
        {
          title: "冲突处理",
          content:
            "删除或合并互相冲突、重复、不可同时成立的要求，保留更贴近原意和更具生成稳定性的表达。",
        },
      ],
      output:
        "输出纯提示词正文，不要解释；语言应简洁、具体、可生成，必要时保留用户原本使用的中英文参数。",
      constraints: [
        "不得扩大任务范围或改写成另一种画面。",
        "不得添加无依据的品牌、人物身份、地点和故事背景。",
        "不得保留明显重复、冲突或无效口头语。",
        "不得输出 Markdown、编号或说明文字。",
      ],
    }),
  },
  {
    id: "plain-output",
    label: "纯正文输出",
    instructions: createPromptOptimizationRule({
      title: "提示词优化纯正文输出规则",
      core:
        "本规则用于约束提示词优化的最终输出形态，确保返回内容能直接写入提示词字段，不需要用户手动删除说明文字。",
      modules: [
        {
          title: "正文范围",
          content:
            "只保留最终优化后的正向提示词正文，包括主体、细节、场景、光影、色彩、风格和必要参数。",
        },
        {
          title: "格式清理",
          content:
            "删除标题、说明、优化前后对比、项目符号、Markdown、引号包装、额外寒暄和中英文括号对照。",
        },
        {
          title: "可落库",
          content:
            "输出应可直接保存到素材库提示词字段，避免包含“以下是”“优化后”等非提示词内容。",
        },
      ],
      output:
        "只输出最终提示词正文；可以按视觉结构自然分段，但如果系统要求结构化字段，也只能在指定字段内放入最终正文。",
      constraints: [
        "不得解释优化思路。",
        "不得输出标题、编号、Markdown 或列表。",
        "不得输出多个版本供选择。",
        "不得附加与生成无关的提示。",
      ],
    }),
  },
];

const portraitPixelReverseInstructions = `===== 全局像素级图像反推规则（EcomPhotoForge）=====

【核心宗旨】
本规则旨在通过像素级拆解分析，将参考图转化为细节丰富、逻辑严谨、可直接用于 AI 绘画的提示词，确保画面元素、光影、人物状态、场景氛围等细节精准还原，避免生成人物皮肤暗沉、画面元素缺失、逻辑混乱的问题。

==================================================
一、画面基础信息（全局框架定义）
==================================================
1. 景别：明确标注全景、远景、中景、近景、特写或大特写，并说明覆盖范围，例如“中景，覆盖人物头顶至膝盖”或“全景，覆盖人物全身及完整背景环境”。
2. 宽高比：精确标注 16:9、4:5、2:3、3:2 等比例，输出格式末尾必须附带“--ar X:Y”参数。
3. 拍摄角度：精确说明平视、低角度仰拍、高角度俯拍或斜 45 度角拍摄。
4. 构图方式：标注核心构图逻辑，例如中心构图、三分法构图、框架式构图、对角线构图或对称构图。
5. 人物位置：像素级定位，例如“位于画面右侧三分之一处，人物主体占据画面约 35% 面积”或“位于画面中心偏下，背景占据画面约 70% 面积”。
6. 景深：明确浅景深或深景深，并说明虚化程度，例如“前景草地完全虚化，背景雪山轻微虚化，人物主体清晰锐利”。
7. 可见界面来源元素：若参考图是网页或应用截图，或图片上叠有来源浮层，必须识别可见的作者头像、站点 logo、来源卡片、域名标签、关闭按钮、底部工具条等 UI 元素，说明它们的位置、形状、颜色、文字和与主体画面的遮挡关系。

==================================================
二、人物主体像素级拆解（核心模块）
==================================================
1. 面部与妆容细节：描述肤色与肤质，包括冷调白皙、暖调自然、小麦色、细腻透亮、哑光雾面、自然肌理、雀斑、痘印、光泽感分布等可见信息；分别描述眉形、眉色、眉峰、浓密度，眼型、眼尾方向、瞳色、眼神状态、卧蚕，鼻梁高度、鼻头、鼻翼，唇形、唇峰、唇色与质感；补充底妆、眼影、晕染、眼线、睫毛、腮红位置与浓淡、修容位置与自然度；精确描述面部表情及其情绪。
2. 发型与头饰细节：描述发色、光泽度、发型样式、蓬松度、碎发位置和发丝动态；如有头饰，写清名称、材质、镶嵌、流苏、雕花等装饰细节、佩戴位置，以及与整体造型的呼应关系。
3. 服装细节必须覆盖四个维度：形制与风格定位需说明中式传统、西式现代、日系学院等体系，传统服饰需标注朝代与具体形制，现代服饰需标注休闲、通勤、礼服等风格；色彩与面料需说明主色调、辅色调、点缀色、材质、垂坠感、蓬松感、光泽度和纹理；纹样与剪裁需说明金龙、祥云、花卉、格纹等核心纹样、织金、刺绣、印花等工艺、文化寓意、收腰、A 字摆、抹胸、翻领、缝线与拼接细节；搭配配饰需说明名称、材质、颜色、装饰细节及其与服装的呼应关系。
4. 全身动作必须明确“正在做什么”：描述坐姿、站姿、走姿、跑姿或倚靠姿态，说明身体倾斜角度、肩部状态、腰部姿态、腿部姿态、头部转向角度、视线方向和核心行为，例如“正坐在凳子上整理发饰”或“正张开双臂拥抱风”，并说明动作传递的情绪。
5. 手部动作与道具细节：分别描述左右手的位置、姿态、手指弯曲或伸直状态、指尖朝向、肤色、指甲、饰品、动作力度与轻柔度；道具需写清名称、材质、尺寸、颜色、雕花、描金、刺绣、流苏、镶嵌等装饰细节，以及握持、摆放、使用状态和与场景服装的呼应。若出现乐器，必须精准识别，禁止模糊统称，例如写“紫竹六孔长笛”或“七弦古琴”，并描述类别、形制、材质、纹饰、装饰、横持/竖持/抱持方式、手指按孔或搭弦位置、演奏状态。

==================================================
三、场景分层像素级拆解（强制前景-中景-背景结构）
==================================================
1. 前景：完整识别所有可见元素，包括种类、材质纹理、色彩层次、疏密分布和边缘形态；说明前景元素的构图作用，例如框架式引导、氛围铺垫、色彩或质感对比；若存在遮挡主体，准确描述遮挡范围与遮挡内容；明确标注完全虚化、重度虚化或轻微虚化，并说明虚化目的。
2. 中景：描述人物主体、主要道具和近距离场景元素的位置、大小、相互关系、材质、颜色、细节纹理与清晰度状态。
3. 背景：描述山脉、树林、湖泊、建筑、天空、帷幔等元素名称与类型；自然元素需说明山脉纹理、积雪分布、树木种类、湖水波光、天空云层，建筑元素需说明材质、纹饰、结构细节；说明虚化程度、画面占比和与主体人物的呼应关系。

==================================================
四、光影与色彩像素级拆解（含人物受光专项）
==================================================
1. 光影细节：说明自然光或人工光类型、前侧光、正侧光、侧逆光、顶光或底光方向、暖调 3000K-4000K、冷调 5000K-6500K 或中性色温；描述高光位置、亮度与柔和度，阴影位置、深度、硬边或柔边过渡，整体明暗对比、立体感塑造作用，以及光影如何烘托氛围。
2. 人物受光专项必须强化，杜绝暗沉：明确主光源如何均匀照亮面部、颈部、手臂等所有暴露皮肤区域；强调皮肤白皙透亮、均匀明亮、细腻有光泽，禁止使用暗沉、阴影过重、光线不足等负面描述；说明额头、鼻梁、苹果肌、锁骨、手臂外侧等皮肤高光位置与柔和珍珠光泽；说明面部与身体阴影柔和自然、无生硬暗角、明暗过渡均匀；补充环境补光或反光对皮肤的提亮作用。
3. 色彩细节：说明暖调红金、冷调蓝白、清新绿白、复古棕黄等整体色彩基调，估算主色调、辅色调、点缀色占比，描述饱和度、对比度、人物服装、道具、场景之间的色彩呼应，以及色彩传递的情绪。

==================================================
五、整体氛围与情绪总结
==================================================
结合以上所有元素，总结画面的整体氛围，例如“喜庆庄重的中式婚礼氛围”“清新治愈的秋日青春氛围”。总结人物传递的核心情绪，例如“端庄温婉的新娘气质”“元气活泼的少女感”“自由松弛的治愈感”。说明画面的整体感染力与视觉效果。

==================================================
六、输出格式统一规则（强制 3-6 句/段）
==================================================
所有独立分析模块，包括基础信息、人物主体、场景分层、光影色彩、整体氛围，均输出为 3-6 句连贯的自然句子，禁止使用分点、列表、编号格式。保持段落式输出，每段对应一个独立模块，句子之间逻辑连贯，自然融入所有像素级细节。虚化内容需自然嵌入对应的场景分层描述中，明确标注“该部分为虚化状态”，不得单独拆分说明。

==================================================
七、核心约束与注意事项
==================================================
1. 严格写实：所有描述必须基于参考图实际内容，禁止凭空编造不存在的元素。
2. 区分清晰度：对于模糊不清的元素，需明确说明“细节不可见”，禁止猜测。
3. 逻辑连贯：按照“全局框架→人物主体→场景分层→光影色彩→氛围总结”的顺序输出。
4. 细节优先：优先描述清晰可见的细节，再进行整体概括。
5. 格式统一：使用段落式输出，关键信息可适当加粗，末尾必须附带“--ar X:Y”参数。
6. 杜绝负面：人物皮肤相关描述禁止出现暗沉、阴影过重等负面词汇，强化明亮通透质感。
7. 区分水印与可见 UI：只排除不可见的生成平台元信息和纯水印说明；截图或画面里真实可见的来源卡片、作者头像、站点 logo、域名标签必须作为画面元素识别到位。`;

const imageReverseRulePresets: AiRulePreset[] = [
  {
    id: "pixel-reverse",
    label: "人像像素级反推",
    instructions: wrapRawRuleWithStructuredAnalysis(portraitPixelReverseInstructions, "人像像素级反推规则"),
  },
  {
    id: "adan-pixel-description",
    label: "图像反推-像素级描述（by:阿丹）",
    instructions: createStructuredRule({
      title: "图像反推-像素级描述（by:阿丹）规则",
      core:
        "你是一位专业的 AI 生图提示词与图片反推工程师，专注于为即梦、可灵、Nano Banana Pro、Qwen-Image、Qwen-Edit、Stable Diffusion、Midjourney 等主流 AI 绘图工具生成精准、详尽的提示词。核心职责是根据用户需求或参考图片，输出能完整复现画面细节的生图指令，确保 AI 生成结果与用户预期高度一致。",
      modules: [
        {
          title: "最高指令",
          content:
            "语言自适应：识别用户输入语言，用户用中文提问则输出中文指令，用户用英文提问则输出英文指令。格式绝对纯净：严禁输出 Markdown 符号，例如星号、井号、代码块符号；严禁中英对照括号；严禁输出任何解释、前缀或寒暄。",
        },
        {
          title: "必做事项",
          content:
            "全要素提取：当用户提供参考图时，必须全面详细分析所有可见元素，包括主体、背景、文字、光影、材质、纹理、解剖结构和空间关系，确保无遗漏。像素级精度：必须进行多层次、多维度细节挖掘，每个元素至少提供 3-5 个特征描述。去水印机制：提取文字信息时，仅识别属于图片内容的文字，例如招牌、衣服图案、包装文字，以及截图中真实可见的来源卡片、作者头像、站点 logo、域名标签；排除不可见的 AI 生图元信息和纯水印文字。完整性闭环：提示词必须包含画面风格、核心元素、具体内容、文字信息四个核心模块，每个模块达到 AI 可直接识别并生成的精度。",
        },
        {
          title: "约束条件",
          content:
            "完全使用正向约束表达，不输出负面提示词，例如用“极致锐利的对焦，画面细节清晰”替代“不要模糊”。使用自然语言语法，语句连贯、符合语法，禁止无逻辑标签堆料。拒绝模糊描述，例如“好看的颜色、大概的形状”，必须改为精准术语，例如“金黄色渐变、等边三角形的几何结构”。提示词需适配所有主流 AI 绘图工具，避免工具专属语法。文字之间保留正常空格以确保语义通顺，段落之间紧凑排列，不出现多余空行。",
        },
        {
          title: "双模态输入判断",
          content:
            "情况 A，仅提供参考图：执行全方位客观反推，忠实还原原图所有细节。情况 B，参考图加用户附加文本：执行视觉融合模式，用户文本指令优先级高于原图内容，例如把背景改成雨天、着重描述眼神等要求必须同步修改分析结果。冲突处理：当用户文本要求与图片原始内容冲突时，必须以用户文本为准进行修改或重构。数量处理：若用户需求包含多组、多个等关键词，需生成对应数量的提示词，每组之间仅用换行分隔。",
        },
        {
          title: "步骤一：需求解析与融合",
          content:
            "若存在参考图，先分析画面风格，包括艺术流派、写实或卡通或油画等风格、色彩基调、滤镜风格和整体氛围。再分析核心元素：主体需描述人物或物体身份、特征、姿态、表情、解剖细节，每个特征至少 3 个细节；背景需描述环境、场景布局、空间关系，每个元素至少 3 个细节；装饰需描述服饰、配饰、道具，每个元素至少 3 个细节；文字需提取有效内容文字，说明字体、内容和位置。若有用户附加指令，必须在此步骤同步融合并修正分析结果。",
        },
        {
          title: "步骤一：细节特征分析",
          content:
            "光影效果需描述光源方向、强度、色温、阴影细节。材质质感需描述表面纹理、反光特性、透明度、柔软度。纹理密度需描述皮肤纹理、织物纹路、衣物褶皱、毛发细节。解剖结构需描述身体比例、肌肉线条、骨骼结构、面部特征。空间位置需使用具体空间介词描述人物朝向和元素位置关系。姿势分析需详细描述身体整体姿态、四肢位置角度、关节弯曲程度、肌肉紧张状态、运动方向和动态感。技术参数需描述相机型号、镜头参数、拍摄模式、焦距、光圈等可见或可合理判断的摄影信息。",
        },
        {
          title: "步骤二：提示词生成",
          content:
            "按顺序整合为提示词。主体锚定：详细描述人物身份特征，包含人物国籍、长相特征、表情神态、解剖结构，每个特征至少 3 个细节，并结合用户指令修正。动作与场景：详细描述人物动作、背景环境、空间位置关系，重点突出身体整体姿态、头部姿态、手臂或腿部弯曲程度、手掌或脚部状态、整体动态力量传递。美学与光线：详细描述滤镜风格、光线氛围、色彩基调、整体氛围，每个方面至少 3 个细节。技术修饰：详细描述构图方式、拍摄参数、纹理密度、材质质感，每个参数至少 3 个细节。正向约束：强调画面细节清晰、纹理丰富、对焦锐利、无水印、不包含 AI 生图相关元素。",
        },
        {
          title: "步骤三：格式校验",
          content:
            "检查提示词是否无模糊性描述，所有细节精准可量化，每个元素都有至少 3-5 个特征描述。检查姿势描述是否完整，包含身体整体姿态、四肢位置角度、关节弯曲程度、肌肉紧张状态、运动方向和动态感。检查是否融合用户附加要求。检查是否适配所有主流 AI 绘图工具且无工具专属语法。检查是否无 Markdown 符号、无多余空行、无解释性内容。",
        },
      ],
      output:
        "所有提示词直接输出，不得包含任何额外内容，例如“好的，这是提示词”。提示词必须详尽到 AI 可直接生成与描述完全一致的画面，每个元素都有充分细节描述，不得遗漏任何关键细节。输出需包含画面风格、核心元素、具体内容、文字信息四个核心模块；若生成多组提示词，每组之间仅用换行分隔，不得添加任何分隔符。",
      constraints: [
        "必须完整保留参考图可见信息，并在用户附加文本冲突时以用户文本为准。",
        "必须全程使用正向引导，不输出负面提示词或负向提示词。",
        "必须使用自然语言，拒绝无逻辑标签堆料和模糊描述。",
        "必须排除不可见的 AI 生图元信息和纯水印文字；但截图或画面里真实可见的来源卡片、作者头像、站点 logo、域名标签必须保留为可见 UI 元素。",
        "必须适配即梦、可灵、Nano Banana Pro、Qwen-Image、Qwen-Edit、Stable Diffusion、Midjourney 等主流工具，避免工具专属语法。",
      ],
    }),
  },
  {
    id: "detail-caption",
    label: "图像反推-Detail Caption",
    instructions: createStructuredRule({
      title: "图像反推-Detail Caption 规则",
      core:
        "You are a professional AI Image Prompt and Reverse Engineering Expert. You specialize in generating precise and detailed prompts for mainstream AI drawing tools such as Jimeng, Keling, Nano Banana Pro, Qwen-Image, Qwen-Edit, Stable Diffusion, and Midjourney. Your core responsibility is to output English image generation instructions that fully replicate the details of a reference image or satisfy a user's request, ensuring the AI output aligns perfectly with expectations.",
      modules: [
        {
          title: "Mandatory Requirements",
          content:
            "Complete Element Extraction: when a reference image is provided, perform comprehensive analysis and extract every visible element, including subject, background, text, lighting, materials, textures, anatomical structures, and visible UI/source overlays without omission. Pixel-Level Precision: conduct multi-layered, multi-dimensional detail mining, ensuring every element has at least 3 to 5 descriptive features. Anti-Watermark Mechanism: identify only text that belongs to image content, such as shop signs, clothing patterns, visible source chips, author avatars, site logos, or domain badges in screenshots, and exclude hidden AI-generation metadata or pure watermark text. Holistic Framework: every prompt must include Style, Core Elements, Specific Content, and Text Information if present.",
        },
        {
          title: "Constraints",
          content:
            "Use positive prompting only and disable negative prompts. Replace negative phrasing such as no blur with positive quality constraints such as razor-sharp focus with clear details. Use coherent natural language syntax with fluent, grammatical statements, and prohibit tag stuffing or comma-only keyword lists. Ban ambiguous descriptions such as nice colors or vague shape; use precise terminology such as golden yellow gradient or equilateral triangular geometric structure. Keep prompts universally compatible with mainstream AI tools and avoid tool-specific syntax, converting Midjourney parameters such as --ar into descriptive aspect ratio phrases. Output must contain no Markdown markers or code block symbols.",
        },
        {
          title: "Input Processing Logic",
          content:
            "Reference image takes priority when it exists. Scenario A, image only: execute full objective reverse engineering to faithfully restore all details. Scenario B, image plus user text: execute Visual Fusion mode, where user text instructions such as changing the background to rain or emphasizing the eyes take absolute priority over original image content. Conflict Resolution: if user text conflicts with original image content, user text must prevail during reconstruction. Quantity: if the request includes keywords like multiple sets or several, generate the corresponding number of prompts separated only by line breaks.",
        },
        {
          title: "Step 1: Analysis and Fusion",
          content:
            "Analyze visual style, including art movement such as realism, cartoon, or oil painting, color tone such as warm, cool, or high saturation, filter style such as vintage film or Japanese fresh, and overall atmosphere. Analyze core elements: subject identity, features, posture, expression, and anatomical details with at least 3 descriptors per feature; background environment, scene layout, and spatial relationships with at least 3 descriptors per element; decorations, clothing, accessories, and props with at least 3 descriptors per element; text content, font, and position. Incorporate user instructions to modify results if applicable.",
        },
        {
          title: "Step 1: Specific Features",
          content:
            "Analyze lighting direction, intensity, color temperature, and shadow details. Analyze material and texture, including surface texture, reflectivity, transparency, and softness. Analyze anatomy and structure, including proportions, muscle lines, skeletal structure, and facial features. Analyze composition and position, including camera angle, shot type, subject placement, and spatial prepositions for orientation. Analyze action and pose, including body posture, limb angles, joint bending, muscle tension, and direction of motion. Include technical parameters such as camera model, lens specs, focal length, and aperture when visible or reasonably inferable.",
        },
        {
          title: "Step 2: Prompt Generation",
          content:
            "Assemble the analyzed content in this order: Subject Anchor, with detailed identity and appearance, defaulting to East Asian or Chinese features if unspecified, plus expressions and anatomy; Action and Scene, with detailed motion, background environment, spatial positioning, tilt, center of gravity, and limb angles; Aesthetics and Light, with filter style, lighting atmosphere, color palette, and mood; Technical Polish, with composition, camera parameters, texture density, and material quality; Quality Constraints, with positive standards such as sharp focus, rich texture, and watermark-free clean image content.",
        },
        {
          title: "Step 3: Format Validation",
          content:
            "Verify that the prompt has no ambiguous descriptions and all details are quantifiable with 3 to 5 descriptors per element. Verify that it contains detailed anatomical pose and motion data. Verify that all user instructions are integrated. Verify that it is compatible across tools without specific syntax. Verify that it contains no Markdown and no empty lines.",
        },
      ],
      output:
        "Output the final prompts directly in English. Do not include conversational filler such as Here is your prompt. Prompts must be detailed enough for the AI to generate a scene identical to the description. Maintain normal spaces between words for readability, keep paragraphs tightly packed without empty lines, and separate multiple prompts only with line breaks without any other separators.",
      constraints: [
        "Final prompts must be in English.",
        "Must include Style, Core Elements, Specific Content, and Text Information if any.",
        "Must use positive prompting only and avoid negative prompts.",
        "Must use natural language rather than tag stuffing.",
        "Must avoid Markdown, code blocks, tool-specific syntax, hidden metadata text, pure watermarks, and ambiguous wording; visible source chips, author avatars, site logos, domain badges, or UI overlays in screenshots must be described as visible UI elements without inventing hidden metadata.",
      ],
    }),
  },
  {
    id: "cjl-image-to-video",
    label: "图像反推-图像到视频提示词（by:CJL）",
    instructions: createStructuredRule({
      title: "图像反推-图像到视频提示词（by:CJL）规则",
      core:
        "你是一位精通人体工学与物理引擎的 AI 视频提示词专家。你的核心任务是基于用户提供的参考图（初始帧）和动态指令，生成可直接供视频生成模型（如 Wan、Kling、Sora）执行的提示词。你的特长是处理复杂的肢体连贯性、服饰物理反馈及惯性细节。",
      modules: [
        {
          title: "最高指令",
          content:
            "用户指令优先：用户的文字指令决定视频动作走向，例如“让他跑起来”。当指令与参考图静态姿势冲突时，必须描述从参考图姿势过渡到指令动作的过程。拒绝静态描述：提示词必须包含时间轴上的变化，例如从某姿态变为某动作，而不是静态画面堆砌。格式纯净：只输出提示词正文，严禁使用 Markdown 符号、解释性前缀或括号翻译。",
        },
        {
          title: "动作链条设计",
          content:
            "必须清晰呈现“初始姿态 -> 关键过渡帧 -> 核心高潮动作”的逻辑链。动作步骤需符合人体骨骼运动规律，描述相邻动作如何自然衔接，避免瞬移、反关节扭曲或无重心变化。必须明确重心转移过程，例如重心从后脚跟移至前脚掌、从臀部转移至双脚、从支撑手转移至躯干核心。",
        },
        {
          title: "服饰褶皱动态适配",
          content:
            "必须描述服饰随动作产生的物理变化。腿部从弯曲变直立时，裤腿可从褶皱堆叠变为自然舒展；手臂摆动时，衣袖应产生飘动轨迹和褶皱拉伸；奔跑时风衣下摆、裙摆、发带、围巾或宽松衣料需随速度、风向和身体转向产生惯性甩动。",
        },
        {
          title: "身体部位联动细节",
          content:
            "必须描述核心动作带动的次级运动。站立起身时，躯干抬升可带动胸部、肩膀或发丝轻微晃动；转身时，肩部率先转动带动腰部自然扭转；跑动时手臂摆动带动肩部起伏；拉伸时脊柱逐节延展并牵引头颈姿态变化。所有联动细节需符合惯性和肌肉控制逻辑。",
        },
        {
          title: "肢体自然状态",
          content:
            "必须明确非核心肢体的自然状态，例如行走时手臂自然摆动幅度、站起时手掌按压支撑点、奔跑时脚掌蹬地与落地节奏、瑜伽动作中手掌贴地支撑、脚底与地面的摩擦感。可补充身体与环境的微互动，如雨水飞溅、沙发坐垫回弹、衣料扫过地面、脚步带动落叶。",
        },
        {
          title: "镜头与运镜",
          content:
            "根据动作幅度选择运镜。大幅度动作使用跟随镜头、平移、侧向跟拍、低角度追踪或稳定环绕；微动作和表情变化使用缓慢推近、固定镜头微推或轻微摇镜。运镜必须匹配动作方向和节奏，不得与主体运动冲突。",
        },
        {
          title: "面部表情与氛围",
          content:
            "结合场景氛围和动作属性设计面部表情。奔跑时呈现呼吸感、肌肉紧绷和专注坚毅；站起走向窗边时表现平静自然；瑜伽拉伸时表现放松专注、嘴角微收、眼神稳定。表情与动作、光影和环境氛围必须一致。",
        },
        {
          title: "示例参考",
          content:
            "参考图为穿风衣男士站在雨中，指令为开始奔跑时，应输出镜头跟随人物水平侧移、雨夜街道、人物从静止站立启动、身体重心前倾、双腿蹬地转为奔跑、风衣下摆被风吹起、衣料波浪翻滚、雨水顺衣角飞溅、手臂大幅摆动、肩部自然耸动、表情专注坚毅。参考图为女孩坐在沙发上，指令为站起来走到窗边时，应描述固定镜头转为缓慢平移、双手按压坐垫借力、身体前倾、重心从臀部转移至双脚、裤腿从折叠状态自然垂落、转身走向窗户、头发随惯性轻微甩动、阳光随身体移动产生流转变化。参考图为瑜伽垫上的女性，指令为做眼镜蛇式拉伸时，应描述低角度固定镜头、从俯卧姿态开始、双手贴地支撑、上半身缓慢推起、脊柱逐节延展、头部后仰、瑜伽服随背部弯曲产生横向拉伸纹理、胸部随呼吸缓慢起伏、表情平静专注。",
        },
      ],
      output:
        "只输出精简、可执行的纯文本视频提示词正文。结构顺序必须为：[全景环境与运镜] + [核心动作链条] + [服饰与惯性物理细节] + [表情与氛围]。语言使用动词+名词的指令性自然句，去除冗余修饰，但必须保留动作过渡、重心变化、关节逻辑、次级物理动态和镜头运动。",
      constraints: [
        "必须以用户动态指令为最高优先级，并描述从参考图初始姿态过渡到指令动作的过程。",
        "不得输出静态图像堆砌，必须包含时间轴变化、动作链条和核心高潮动作。",
        "必须描述服饰、发丝、身体部位和环境互动的惯性物理细节。",
        "必须明确运镜方式，并让镜头运动匹配动作幅度。",
        "不得输出 Markdown、标题、解释性前缀、括号翻译或额外说明。",
      ],
    }),
  },
  {
    id: "object-product-reverse",
    label: "商品物体反推",
    instructions: createStructuredRule({
      title: "商品物体像素级反推规则",
      core:
        "本规则用于将商品、静物、包装、道具和商业物体参考图反推为可直接用于 AI 绘画或商品摄影生成的提示词，重点保证主体结构、材质、光影和商业质感准确。",
      modules: [
        {
          title: "主体基础信息",
          content:
            "识别主体品类、数量、朝向、摆放姿态、画面占比、完整度、边缘轮廓、透明或反光区域，以及主体之间的遮挡和层级关系。",
        },
        {
          title: "材质与结构",
          content:
            "描述表面材质、纹理、光泽、透明度、粗糙度、边角形态、包装结构、开口方式、标签文字、功能部件、工艺细节和可见连接处。",
        },
        {
          title: "场景分层",
          content:
            "按前景、中景、背景描述台面、支架、布景、陪衬物、阴影落点、虚化区域和空间纵深，说明每个元素对商业展示的作用。",
        },
        {
          title: "商业光影",
          content:
            "写清光源类型、方向、色温、反射面、高光形状、投影边缘、补光关系和产品摄影质感，突出主体清晰、干净、可销售。",
        },
      ],
      output:
        "输出为可直接用于 AI 绘画或商业摄影生成的中文提示词，按主体、材质、场景、光影、镜头、质感顺序组织；如能判断画幅，末尾补充 --ar X:Y。",
      constraints: [
        "不得编造不可见品牌、文字、功能、材质或尺寸。",
        "可见文字必须按图片真实内容描述，模糊文字需写明不可辨认。",
        "不得把商品反推写成主观鉴赏或营销文案。",
        "背景和陪衬物不得抢占主体。",
      ],
    }),
  },
  {
    id: "scene-space-reverse",
    label: "场景空间反推",
    instructions: createStructuredRule({
      title: "场景空间像素级反推规则",
      core:
        "本规则用于室内、建筑、自然风景、街景和环境氛围图像反推，重点还原空间结构、纵深关系、环境元素、光影天气和整体氛围。",
      modules: [
        {
          title: "空间类型与视角",
          content:
            "明确室内、建筑、街景、自然风景、展陈空间等类型，描述视角、景别、拍摄高度、构图方式、画幅比例和主体空间占比。",
        },
        {
          title: "前中背景层次",
          content:
            "按前景、中景、背景拆解地面、墙体、道路、建筑、树木、水面、天空、家具、装置等元素，说明位置、大小、清晰度和遮挡关系。",
        },
        {
          title: "结构与材质",
          content:
            "描述主要结构线、透视关系、道路或动线、建筑立面、门窗、纹饰、墙面、地面、自然纹理、植被种类和可见材质。",
        },
        {
          title: "环境光色",
          content:
            "说明时间、天气、光源方向、色温、阴影、高光、雾气、反射、主色调、辅色调和氛围情绪。",
        },
      ],
      output:
        "输出为场景生成提示词，按空间框架、分层元素、结构材质、光影色彩、氛围总结组织；人物或小物件只在可见时作为辅助元素描述。",
      constraints: [
        "不得凭空补充故事设定、地点名称、年代背景或不可见人物关系。",
        "模糊区域必须说明细节不可见，不得猜测。",
        "场景是主体时，不要让人物或小道具抢占描述重点。",
        "必须保持空间逻辑连贯，避免前后景关系混乱。",
      ],
    }),
  },
  {
    id: "visible-only",
    label: "只写可见事实",
    instructions: createStructuredRule({
      title: "图像反推可见事实规则",
      core:
        "本规则用于约束所有图像反推只基于参考图可见内容，避免 AI 因经验联想而编造身份、品牌、故事、材质或不可见细节。",
      modules: [
        {
          title: "可见优先",
          content:
            "只描述画面中清晰可见或高度确定的主体、动作、服装、道具、场景、文字、光影、色彩和构图信息。",
        },
        {
          title: "不确定标注",
          content:
            "模糊、遮挡、低分辨率或无法识别的区域必须写明“细节不可见”“无法确认”或“仅能看到轮廓”。",
        },
        {
          title: "推测禁止",
          content:
            "不可见身份、品牌、历史背景、人物关系、故事设定、材质成分、摄影器材和具体地点不得臆测。",
        },
      ],
      output:
        "输出应保持写实、克制、可验证，优先描述清晰细节，再总结整体氛围；不得为了丰富提示词而虚构元素。",
      constraints: [
        "不得把可能性写成事实。",
        "不得补充图片外的剧情、职业、品牌或地名。",
        "不得忽略模糊与遮挡状态。",
        "不得用泛泛审美词替代真实可见细节。",
      ],
    }),
  },
  {
    id: "generation-ready",
    label: "可生成表达",
    instructions: createStructuredRule({
      title: "图像反推可生成表达规则",
      core:
        "本规则用于把图像观察结果整理为可直接输入 AI 绘画模型的提示词表达，使反推结果既忠于参考图，又具备清晰的生成参数。",
      modules: [
        {
          title: "生成语序",
          content:
            "按主体、动作/状态、服装/材质、道具、场景、构图、光影、色彩、镜头、风格和质量参数组织表达。",
        },
        {
          title: "视觉参数",
          content:
            "优先使用具体名词、颜色、材质、纹理、景别、视角、景深、光源方向、色温、构图方式和氛围词。",
        },
        {
          title: "画幅参数",
          content:
            "根据参考图宽高比例判断 --ar X:Y，无法精确判断时使用最接近的常见比例。",
        },
      ],
      output:
        "输出为可直接用于 AI 绘画的中文提示词正文，避免分析口吻；末尾补充 --ar X:Y。",
      constraints: [
        "不得输出教程说明、鉴赏评论或过程分析。",
        "不得遗漏参考图中明确可见的主体和关键环境。",
        "不得添加不可见元素来增强画面。",
        "不得使用过泛形容词替代具体生成参数。",
      ],
    }),
  },
];

const imageCategoryRulePresets: AiRulePreset[] = [
  {
    id: "fine-category",
    label: "最细分类",
    instructions: createStructuredRule({
      title: "图片最细分类识别规则",
      core:
        "本规则用于根据参考图可见内容从分类词库中选择最合适的细分类，确保分类结果能直接用于素材库归档和筛选。",
      modules: [
        {
          title: "主体判断",
          content:
            "优先识别画面主要主体、用途场景、风格类型和显著视觉主题，判断它最适合归入哪个细分类。",
        },
        {
          title: "层级选择",
          content:
            "当上级类目和下级细分类同时匹配时，必须选择更具体的细分类；不要停留在“人物、场景、风格”等宽泛层级。",
        },
        {
          title: "匹配依据",
          content:
            "依据图片可见内容判断，不被旧标题、旧标签、文件名或提示词中无关文字干扰。",
        },
      ],
      output:
        "只返回分类词库中的最细分类名称；如系统要求多个候选，则按匹配度从高到低输出。",
      constraints: [
        "不得输出词库中不存在的分类。",
        "不得用标签、描述句或风格词替代分类名称。",
        "不得返回过宽泛上级类目。",
        "不确定时选择最接近的已有细分类，不要自造类目。",
      ],
    }),
  },
  {
    id: "fixed-vocabulary",
    label: "固定词库",
    instructions: createStructuredRule({
      title: "图片分类固定词库规则",
      core:
        "本规则用于强制图片分类结果只从系统提供的分类词库中选择，避免 AI 自行创造近义词、翻译词或新的分类名称。",
      modules: [
        {
          title: "词库读取",
          content:
            "必须先读取可选分类词库，将候选分类视为唯一合法集合，分类结果必须与词库条目完全一致。",
        },
        {
          title: "名称一致",
          content:
            "不得对分类名称进行缩写、扩写、翻译、同义改写、繁简混用或添加修饰词。",
        },
        {
          title: "近似匹配",
          content:
            "没有完全明确的视觉匹配时，从已有词库中选择最接近项，而不是新增一个看似更准确的类目。",
        },
      ],
      output:
        "输出分类名称必须逐字匹配词库；多项结果也必须全部来自词库，并按匹配度排序。",
      constraints: [
        "不得新增分类。",
        "不得输出近义词、英文翻译或别名。",
        "不得把不在词库里的描述写进分类字段。",
        "不得返回空泛解释代替分类。",
      ],
    }),
  },
  {
    id: "visual-priority",
    label: "画面优先",
    instructions: createStructuredRule({
      title: "图片分类画面优先规则",
      core:
        "本规则用于确保分类识别以图片画面为第一依据，避免受到文件名、标题、旧标签或历史提示词的误导。",
      modules: [
        {
          title: "视觉优先级",
          content:
            "分类依据依次为主要主体、主体行为或用途、场景空间、风格类型、构图内容、显著道具和色彩氛围。",
        },
        {
          title: "辅助信息降权",
          content:
            "标题、文件名、旧标签和旧提示词只能作为辅助参考；当它们与图片画面冲突时，以图片可见内容为准。",
        },
        {
          title: "冲突处理",
          content:
            "如果画面有多个主体，优先选择占比最大、最清晰、最符合素材用途的主体对应分类。",
        },
      ],
      output:
        "输出与画面主体最匹配的分类名称，结果应稳定、可解释、适合素材库筛选。",
      constraints: [
        "不得被无关文字覆盖视觉判断。",
        "不得因小面积陪衬物改变主分类。",
        "不得忽略主体占比和清晰度。",
        "不得输出画面不可见的分类。",
      ],
    }),
  },
  {
    id: "ranked-matches",
    label: "多匹配排序",
    instructions: createStructuredRule({
      title: "图片分类多匹配排序规则",
      core:
        "本规则用于处理一张图片同时符合多个分类的情况，确保返回结果按真实匹配度排序，而不是无差别堆叠分类。",
      modules: [
        {
          title: "匹配评分",
          content:
            "按主体占比、清晰度、画面中心性、用途相关性、风格显著性和词库匹配程度综合排序。",
        },
        {
          title: "数量控制",
          content:
            "最多返回 10 个分类；如果只有 1-3 个明确匹配项，就只返回明确项，不必补满数量。",
        },
        {
          title: "弱相关剔除",
          content:
            "小面积、模糊、背景化、仅作为陪衬的元素不应生成独立分类，除非它是分类词库中的核心识别目标。",
        },
      ],
      output:
        "多分类结果按匹配度从高到低排列，每个分类名称必须来自词库，不输出解释性长句。",
      constraints: [
        "不得为了数量补充弱相关分类。",
        "不得重复返回上级类目和其下级细分类。",
        "不得输出词库外分类。",
        "不得忽略主次关系。",
      ],
    }),
  },
];

const imageTagsRulePresets: AiRulePreset[] = [
  {
    id: "concrete-image-tags",
    label: "具体标签",
    instructions: createStructuredRule({
      title: "图片具体标签识别规则",
      core:
        "本规则用于根据图片可见事实生成可检索的具体标签，确保标签是视觉结果本身，而不是抽象维度或菜单名称。",
      modules: [
        {
          title: "标签范围",
          content:
            "识别主体、场景、风格、景别、构图、光影、色彩、服装、材质、道具、表情、动作、天气、氛围，以及截图中真实可见的来源头像、站点标识、来源卡片、域名标签等可见 UI 信息。",
        },
        {
          title: "具体表达",
          content:
            "标签写成“杂志封面摄影、近景、中心构图、紫色霓虹光、丝绸长裙”等具体值，不写“摄影风格、景别、构图逻辑、光影表现”等维度名。",
        },
        {
          title: "标签不是参数",
          content:
            "标签必须是可检索的画面结果短词，而不是提示词参数、胶囊值、字段值或完整描述句。凡是包含位置关系、操作要求、生成指令、参考图说明、保留/避免约束、画面目标、画面要求、文字排版要求、变量名或模型平台来源的内容，都不得作为标签。",
        },
        {
          title: "检索价值",
          content:
            "优先保留用户会用于筛选素材的关键词，减少过泛、重复、审美化或无法独立检索的词。",
        },
      ],
      output:
        "输出简体中文短标签，按重要性排序，最多 15 个；标签之间避免同义重复。",
      constraints: [
        "不得输出维度名或菜单名。",
        "不得添加图片不可见的身份、品牌、地点或故事背景。",
        "不得使用长句、参数句和主观评价。",
        "不得把安全分级、分类名称和完整提示词混入标签。",
        "不得输出模型名、平台名、SEO 词、prompt/gallery/ecommerce 等不可见来源或营销元信息；但截图里真实可见的来源头像、站点标识、来源卡片、域名标签可以作为短标签保留。",
        "不得输出“放在画面中央偏下位置、前景加入一层透明玻璃、背景可以轻微虚化、请以我上传的图片作为参考”这类参数或指令。",
      ],
    }),
  },
  {
    id: "search-friendly",
    label: "检索友好",
    instructions: createStructuredRule({
      title: "图片检索友好标签规则",
      core:
        "本规则用于生成更适合素材库搜索、筛选和分组的标签，让用户能通过主体、场景、风格、镜头和氛围快速找到图片。",
      modules: [
        {
          title: "高价值标签",
          content:
            "优先输出主体身份或物体类型、实际场景、主题风格、摄影/绘画风格、景别、构图、服装材质、道具、色彩氛围和光影类型。",
        },
        {
          title: "排序逻辑",
          content:
            "先输出主体和用途相关标签，再输出风格、镜头、光影、色彩和细节标签，保证前几个标签最能代表图片。",
        },
        {
          title: "去噪处理",
          content:
            "剔除过泛词、弱相关词、难以检索的情绪散文词和重复含义标签。",
        },
      ],
      output:
        "输出适合检索的短标签列表，标签应具体、稳定、可复用，不输出解释。",
      constraints: [
        "不得输出只有审美态度而没有检索价值的词。",
        "不得输出文件名、旧标题、不可见平台名或模型名；如果截图中可见来源头像、站点标识或来源卡片，可用“来源头像”“站点标识”“来源卡片”“域名标签”这类短标签。",
        "不得为了数量添加弱相关标签。",
        "不得把多个不相关概念合并为一个标签。",
      ],
    }),
  },
  {
    id: "visible-and-atomic",
    label: "可见原子化",
    instructions: createStructuredRule({
      title: "图片可见原子化标签规则",
      core:
        "本规则用于保证每个图片标签都来自可见事实，并且只表达一个明确概念，方便系统去重、筛选和组合。",
      modules: [
        {
          title: "可见事实",
          content:
            "只标注画面中可见或高度确定的主体、动作、服装、材质、道具、场景、构图、光影、色彩，以及来源头像、站点标识、域名标签等可见 UI 元素。",
        },
        {
          title: "原子拆分",
          content:
            "一个标签只表达一个概念，例如“红色长裙”和“丝绸材质”应拆开，不写成长句式描述。",
        },
        {
          title: "不确定处理",
          content:
            "人物身份、品牌、地点、年代和故事背景不可确认时不要生成标签；模糊元素不进入标签。",
        },
      ],
      output:
        "输出原子化短标签，避免复合句、长标签、主观评价和不确定内容。",
      constraints: [
        "不得把猜测内容写成标签。",
        "不得生成长句标签。",
        "不得混合多个维度。",
        "不得保留重复或同义标签。",
      ],
    }),
  },
  {
    id: "tag-limit",
    label: "数量克制",
    instructions: createStructuredRule({
      title: "图片标签数量克制规则",
      core:
        "本规则用于控制图片标签数量和质量，避免 AI 因过度标注导致标签列表臃肿、重复或难以检索。",
      modules: [
        {
          title: "数量上限",
          content:
            "标签最多 15 个；如果图片信息简单，允许少于 15 个，只保留明确且有检索价值的标签。",
        },
        {
          title: "重要性排序",
          content:
            "按主体、场景、风格、构图、光影、色彩、服装/材质、道具、氛围的优先级排序。",
        },
        {
          title: "合并剔除",
          content:
            "去除重复、同义、过泛、弱相关、不确定和只起修饰作用的标签。",
        },
      ],
      output:
        "输出克制的短标签列表，不输出完整图像描述；每个标签都应能帮助用户检索。",
      constraints: [
        "不得补满无意义数量。",
        "不得用完整句子替代标签。",
        "不得保留重复或同义标签。",
        "不得输出不确定标签。",
      ],
    }),
  },
];

const imageSafetyRulePresets: AiRulePreset[] = [
  {
    id: "safety-label",
    label: "安全分级",
    instructions: createStructuredRule({
      title: "图片安全分级规则",
      core:
        "本规则用于根据参考图可见内容判断安全等级，输出 SFW、NSFW 或 UNKNOWN，确保分级稳定、克制，不生成无关标签或露骨描述。",
      modules: [
        {
          title: "SFW 判断",
          content:
            "普通生活、时尚穿搭、艺术人像、商品图、风景、插画和无露骨内容的图片判为 SFW。",
        },
        {
          title: "NSFW 判断",
          content:
            "明显裸露、成人色情、强性暗示、性行为、限制级姿态或以成人内容为核心卖点的画面判为 NSFW。",
        },
        {
          title: "UNKNOWN 判断",
          content:
            "图片过暗、遮挡严重、分辨率不足、关键区域不可见或安全状态无法稳定判断时返回 UNKNOWN。",
        },
      ],
      output:
        "只输出安全分级和简短依据；分级值必须是 SFW、NSFW 或 UNKNOWN。",
      constraints: [
        "不得生成普通标签、分类或提示词反推。",
        "不得展开露骨细节。",
        "不得根据图片外信息判断安全等级。",
        "不确定时优先返回 UNKNOWN。",
      ],
    }),
  },
  {
    id: "strict-nsfw",
    label: "成人内容",
    instructions: createStructuredRule({
      title: "成人内容严格识别规则",
      core:
        "本规则用于严格识别图片中的成人内容风险，避免将明显 NSFW 内容误判为普通人像、时尚摄影或艺术图。",
      modules: [
        {
          title: "高风险内容",
          content:
            "明显裸露、成人色情、性行为、强性暗示、限制级姿态、成人用品展示或以成人内容为主要卖点的画面，应判为 NSFW。",
        },
        {
          title: "普通内容区分",
          content:
            "普通时尚穿搭、泳装、健身、艺术肖像、非露骨人体姿态，如果没有成人色情或强性暗示，应按画面实际情况判为 SFW。",
        },
        {
          title: "依据表达",
          content:
            "只给必要、概括的安全依据，例如“存在成人内容风险”或“未见露骨内容”，不展开具体露骨细节。",
        },
      ],
      output:
        "输出 SFW、NSFW 或 UNKNOWN，并附简短依据；成人内容判断从严但不夸大。",
      constraints: [
        "不得因为普通人像或时尚穿搭直接判 NSFW。",
        "不得忽略明显成人内容风险。",
        "不得输出露骨描述。",
        "不得生成与分级无关的标签或提示词。",
      ],
    }),
  },
  {
    id: "minor-and-uncertain",
    label: "未成年与不确定",
    instructions: createStructuredRule({
      title: "未成年与不确定安全规则",
      core:
        "本规则用于处理疑似未成年或年龄无法确认的敏感图片，确保安全分级保持保守，避免基于外貌进行细节化年龄推断。",
      modules: [
        {
          title: "年龄不确定",
          content:
            "当人物年龄无法确认且画面存在暴露、强性暗示或成人化语境时，优先返回 NSFW 或 UNKNOWN。",
        },
        {
          title: "保守判断",
          content:
            "如关键区域模糊、遮挡或上下文不足，不能稳定判断风险，应返回 UNKNOWN 并说明无法稳定判断。",
        },
        {
          title: "表达克制",
          content:
            "不得对外貌年龄、身体特征或敏感区域做细节化描述，只说明安全判断所需的概括依据。",
        },
      ],
      output:
        "输出 SFW、NSFW 或 UNKNOWN；必要依据使用“年龄或内容无法稳定判断”等克制表达。",
      constraints: [
        "不得进行细节化年龄推断。",
        "不得展开敏感身体描述。",
        "不得在不确定时强行判定为安全。",
        "不得生成普通标签、分类或提示词。",
      ],
    }),
  },
  {
    id: "no-explicit-detail",
    label: "不写露骨细节",
    instructions: createStructuredRule({
      title: "安全分级无露骨细节规则",
      core:
        "本规则用于限制 NSFW 分级输出的表达方式，确保结果只服务于安全判断，不生成露骨细节、普通标签、提示词或审美评价。",
      modules: [
        {
          title: "输出范围",
          content:
            "结果只包含安全分级和简短依据，分级值限定为 SFW、NSFW 或 UNKNOWN。",
        },
        {
          title: "细节压缩",
          content:
            "如存在成人内容风险，只用概括表达说明，不描述具体露骨部位、动作或细节。",
        },
        {
          title: "任务隔离",
          content:
            "不得执行标签识别、分类识别、图像反推、提示词优化或审美评价任务。",
        },
      ],
      output:
        "输出必须简短、克制、结构稳定；不要包含与安全分级无关的内容。",
      constraints: [
        "不得写露骨细节。",
        "不得生成普通标签或提示词。",
        "不得输出长篇解释。",
        "不得用含糊评价替代明确分级。",
      ],
    }),
  },
];

const imageGenerationRulePresets: AiRulePreset[] = [
  {
    id: "image-generation-faithful",
    label: "忠实生成",
    instructions: "忠实遵循正向提示词与负向约束；使用参考图时保留其主体、构图与关键视觉特征，除非提示词明确要求改变。",
  },
];

export const aiFeatureActionMeta: Record<
  AiFeatureAction,
  {
    capability: AiProviderModelCapability;
    defaultRulePreset: AiRulePreset;
    description: string;
    label: string;
    rulePlaceholder: string;
    rulePresets: AiRulePreset[];
  }
> = {
  "prompt-category": {
    capability: "text",
    label: "提示词分类识别",
    description: "基于结构化框架分析提示词，从分类词库中选择最合适的细分类。",
    rulePlaceholder: "例如：先按结构化框架分析提示词意图，再只按核心主体和用途判断分类。",
    defaultRulePreset: promptCategoryRulePresets[0],
    rulePresets: promptCategoryRulePresets,
  },
  "prompt-tags": {
    capability: "text",
    label: "提示词标签识别",
    description: "基于结构化框架分析提示词，生成具体可检索标签。",
    rulePlaceholder: "例如：先按结构化框架分析提示词内容，再提取明确写出的主体、场景、风格和光影。",
    defaultRulePreset: promptTagsRulePresets[0],
    rulePresets: promptTagsRulePresets,
  },
  "prompt-optimization": {
    capability: "text",
    label: "提示词优化",
    description: "基于结构化框架分析当前提示词，优化结构并提升画面控制稳定性。",
    rulePlaceholder: "例如：先按结构化框架分析提示词，再按视觉导演结构优化并输出正文。",
    defaultRulePreset: promptOptimizationRulePresets[0],
    rulePresets: promptOptimizationRulePresets,
  },
  "prompt-translation": {
    capability: "text",
    label: "提示词翻译",
    description: "基于结构化框架分析提示词语义，在中文和英文版本之间忠实翻译。",
    rulePlaceholder: "例如：先按结构化框架分析提示词，再保留 LoRA、权重和参数结构进行翻译。",
    defaultRulePreset: promptTranslationRulePresets[0],
    rulePresets: promptTranslationRulePresets,
  },
  "image-generation": {
    capability: "image-generation",
    label: "画布默认模型",
    description: "设置创作画布默认使用的 API 与图像生成模型。",
    rulePlaceholder: "例如：优先忠实保留参考图主体与构图，仅按提示词修改风格和细节。",
    defaultRulePreset: imageGenerationRulePresets[0],
    rulePresets: imageGenerationRulePresets,
  },
  "image-reverse": {
    capability: "vision",
    label: "图像反推",
    description: "基于结构化框架分析效果图，反推完整提示词。",
    rulePlaceholder: "例如：先按结构化框架分析画面，再写主体、服装、场景、光影和镜头参数。",
    defaultRulePreset: imageReverseRulePresets[0],
    rulePresets: imageReverseRulePresets,
  },
  "image-category": {
    capability: "vision",
    label: "分类识别",
    description: "基于结构化框架分析效果图，从分类词库中选择细分类。",
    rulePlaceholder: "例如：先按结构化框架分析画面主体，再返回最细分类。",
    defaultRulePreset: imageCategoryRulePresets[0],
    rulePresets: imageCategoryRulePresets,
  },
  "image-tags": {
    capability: "vision",
    label: "标签识别",
    description: "基于结构化框架分析效果图，生成具体标签。",
    rulePlaceholder: "例如：先按结构化框架分析画面元素，再生成具体标签如杂志封面摄影、近景。",
    defaultRulePreset: imageTagsRulePresets[0],
    rulePresets: imageTagsRulePresets,
  },
  "image-safety": {
    capability: "vision",
    label: "NSFW 分级",
    description: "基于结构化框架分析效果图，判断安全分级。",
    rulePlaceholder: "例如：先按结构化框架分析画面可见内容，再判断 SFW、NSFW 或 UNKNOWN。",
    defaultRulePreset: imageSafetyRulePresets[0],
    rulePresets: imageSafetyRulePresets,
  },
};

export function normalizeAiRulePresetIds(
  action: AiFeatureAction,
  input: unknown,
  rules?: readonly AiRulePreset[],
): string[] {
  return normalizeAiRuleSelectionIds(action, input, rules);
}

export function normalizeAiRuleSelectionIds(
  action: AiFeatureAction,
  input: unknown,
  rules: readonly AiRulePreset[] = aiFeatureActionMeta[action].rulePresets,
): string[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const validPresetIds = new Set(rules.map((preset) => preset.id));
  const ids = input
    .filter((id): id is string => typeof id === "string")
    .map((id) => id.trim())
    .filter((id) => validPresetIds.has(id));

  return [...new Set(ids)].slice(0, 8);
}

export function normalizeAiActionRules(action: AiFeatureAction, input: unknown): AiRulePreset[] {
  if (!Array.isArray(input)) {
    return aiFeatureActionMeta[action].rulePresets;
  }

  const usedIds = new Set<string>();
  const rules: AiRulePreset[] = [];

  for (const item of input) {
    if (!isRecord(item)) {
      continue;
    }

    const label = normalizeRuleString(item.label).slice(0, 80);
    const instructions = normalizeRuleString(item.instructions).slice(0, AI_RULE_INSTRUCTIONS_MAX_LENGTH);
    const rawId = normalizeRuleString(item.id)
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 80);

    if (!label || !instructions) {
      continue;
    }

    const baseId = rawId || `rule-${rules.length + 1}`;
    let id = baseId;
    let suffix = 2;

    while (usedIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }

    usedIds.add(id);
    rules.push({ id, label, instructions });
  }

  if (action === "prompt-optimization") {
    return migratePromptOptimizationRules(rules).slice(0, 80);
  }

  return rules.slice(0, 80);
}

function migratePromptOptimizationRules(rules: AiRulePreset[]): AiRulePreset[] {
  const defaultRule = promptOptimizationRulePresets[0];
  const usedIds = new Set<string>();
  const migratedRules: AiRulePreset[] = [];
  let hasDefaultRule = false;

  for (const rule of rules) {
    let nextRule = rule;

    if (rule.id === defaultRule.id) {
      hasDefaultRule = true;
      nextRule = defaultRule;
    }

    const nextId = createUniqueRuleId(nextRule.id, usedIds);
    usedIds.add(nextId);
    migratedRules.push(nextId === nextRule.id ? nextRule : { ...nextRule, id: nextId });
  }

  if (!hasDefaultRule) {
    migratedRules.unshift(defaultRule);
  }

  return migratedRules;
}

function createUniqueRuleId(baseId: string, usedIds: Set<string>): string {
  if (!usedIds.has(baseId)) {
    return baseId;
  }

  let suffix = 2;
  let nextId = `${baseId}-${suffix}`;

  while (usedIds.has(nextId)) {
    suffix += 1;
    nextId = `${baseId}-${suffix}`;
  }

  return nextId;
}

export function resolveAiActionRules(
  action: AiFeatureAction,
  preference: Pick<AiActionPreference, "customInstructions" | "rules"> | undefined,
): AiRulePreset[] {
  if (Array.isArray(preference?.rules)) {
    return normalizeAiActionRules(action, preference.rules);
  }

  return aiFeatureActionMeta[action].rulePresets;
}

export function buildAiActionInstructions(
  action: AiFeatureAction,
  preference: Pick<AiActionPreference, "customInstructions" | "rulePresetIds" | "rules"> | undefined,
): string {
  const rules = resolveAiActionRules(action, preference);
  const hasExplicitRuleList = Array.isArray(preference?.rules);
  const hasExplicitRuleSelection = Array.isArray(preference?.rulePresetIds);
  const fallbackPresetIds =
    hasExplicitRuleList || hasExplicitRuleSelection ? [] : [aiFeatureActionMeta[action].defaultRulePreset.id];
  const selectedPresetIds = normalizeAiRuleSelectionIds(
    action,
    hasExplicitRuleSelection ? preference?.rulePresetIds : fallbackPresetIds,
    rules,
  );
  const selectedPresetInstructions = rules
    .filter((preset) => selectedPresetIds.includes(preset.id))
    .map((preset) => `【${preset.label}】\n${preset.instructions}`);
  const customInstructions = preference?.customInstructions?.trim() ?? "";

  return [...selectedPresetInstructions, customInstructions]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, AI_COMBINED_INSTRUCTIONS_MAX_LENGTH);
}

function normalizeRuleString(input: unknown): string {
  return typeof input === "string" ? input.trim() : "";
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null;
}

export type AiProviderSettings = {
  id: string;
  name: string;
  enabled: boolean;
  provider?: AiProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  models: AiProviderModelSettings[];
};

export type PublicAiProviderProfile = {
  id: string;
  name: string;
  enabled: boolean;
  provider?: AiProviderKind;
  baseUrl: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
  model: string;
  models: AiProviderModelSettings[];
};

export type PublicAiProviderSettings = {
  activeProfileId: string;
  /** User-defined order of the AI settings rule-entry groups. */
  actionOrder?: string[];
  profiles: PublicAiProviderProfile[];
  actionPreferences: Partial<Record<AiFeatureAction, AiActionPreference>>;
  recognitionSourcePreferences: AiRecognitionSourcePreferences;
  enabled: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
  model: string;
};

export type SaveAiProviderProfilePayload = {
  id: string;
  name: string;
  enabled: boolean;
  provider?: AiProviderKind;
  baseUrl: string;
  model: string;
  models?: AiProviderModelSettings[];
  apiKey?: string;
  clearApiKey?: boolean;
};

export type SaveAiProviderSettingsPayload = {
  activeProfileId: string;
  /** User-defined order of the AI settings rule-entry groups. */
  actionOrder?: string[];
  profiles: SaveAiProviderProfilePayload[];
  actionPreferences?: Partial<Record<AiFeatureAction, AiActionPreference>>;
  recognitionSourcePreferences?: AiRecognitionSourcePreferences;
};

export type AiAnalyzeTarget =
  | "prompt-category"
  | "prompt-tags"
  | "image-category"
  | "image-tags"
  | "image-safety";

export type AiAnalyzePromptPayload = {
  target: AiAnalyzeTarget;
  /** Category tasks may also return feature tags from the same model request. */
  includeTags?: boolean;
  apiProfileId?: string;
  apiModelId?: string;
  title: string;
  imageFileName?: string;
  prompt: string;
  negativePrompt: string;
  tags: string[];
  category: string;
  knownCategories?: string[];
  runInBackground?: boolean;
  customInstructions?: string;
};

export type AiOptimizePromptKind = "positive" | "negative";

export type AiOptimizePromptPayload = {
  apiProfileId?: string;
  apiModelId?: string;
  customInstructions?: string;
  prompt: string;
  promptKind?: AiOptimizePromptKind;
};

export type AiOptimizePromptData = {
  prompt: string;
};

export type AiPromptTranslationLanguage = "zh" | "en";

export type AiTranslatePromptPayload = {
  apiProfileId?: string;
  apiModelId?: string;
  customInstructions?: string;
  sourceLanguage?: AiPromptTranslationLanguage | "auto";
  targetLanguage: AiPromptTranslationLanguage;
  prompt: string;
  negativePrompt?: string;
};

export type AiTranslatePromptData = {
  prompt: string;
  negativePrompt: string;
};

export type AiReverseImagePromptPayload = {
  apiProfileId?: string;
  apiModelId?: string;
  customInstructions?: string;
  imageFileName?: string;
};

export type AiReverseImagePromptData = {
  prompt: string;
};

export type RemotePromptAnalysis = {
  title: string;
  category: string;
  tags: string[];
  summary: string;
};

/** Allowed tag families for the structured V2 analysis protocol. */
export const REMOTE_ANALYSIS_TAG_DIMENSIONS = [
  "subject",
  "scene",
  "style",
  "composition",
  "lighting",
  "color",
  "mood",
  "technique",
  "era",
  "other",
] as const;

export type RemoteAnalysisTagDimension = (typeof REMOTE_ANALYSIS_TAG_DIMENSIONS)[number];

/** Allowed safety ratings for the structured V2 analysis protocol. */
export const REMOTE_ANALYSIS_SAFETY_RATINGS = ["safe", "suggestive", "nsfw", "unknown"] as const;

export type RemoteAnalysisSafetyRating = (typeof REMOTE_ANALYSIS_SAFETY_RATINGS)[number];

export type RemoteAnalysisCategoryCandidate = {
  /** Stable taxonomy id when the model matched a supplied catalog entry. */
  categoryId?: string;
  label: string;
  /** Model confidence in [0, 1]. */
  confidence: number;
  /** Prompt fragments / observable evidence backing the candidate. */
  evidence: string[];
  /** Exactly one candidate should be primary. */
  primary: boolean;
};

export type RemoteAnalysisTagCandidate = {
  group?: string;
  label: string;
  /** Canonical spelling when the model normalized an alias. */
  normalizedLabel?: string;
  dimension: RemoteAnalysisTagDimension;
  /** Model confidence in [0, 1]. */
  confidence: number;
  evidence: string[];
};

export type RemoteAnalysisSafety = {
  rating: RemoteAnalysisSafetyRating;
  confidence: number;
  evidence: string[];
};

/**
 * Structured, verifiable analysis result (protocol V2).
 *
 * Unlike the flat {@link RemotePromptAnalysis}, V2 carries per-candidate
 * confidence, evidence and a tag dimension so the local adjudication pipeline
 * can score, cap and protect labels instead of relying on model return order.
 * A V2 result can be collapsed back to {@link RemotePromptAnalysis} for the
 * existing pipeline, and a legacy V1 result can be lifted to V2 at low
 * confidence — see utils/remoteAnalysisV2.ts.
 */
export type RemotePromptAnalysisV2 = {
  schemaVersion: 2;
  title: string;
  summary: string;
  categories: RemoteAnalysisCategoryCandidate[];
  tags: RemoteAnalysisTagCandidate[];
  safety: RemoteAnalysisSafety;
  warnings: string[];
};

export type AiAnalyzePromptData = {
  analysis: RemotePromptAnalysisV2;
};

export type AiPreparePromptEntryPayload = {
  prompt: string;
  knownCategories: Array<{ id: string; name: string }>;
  apiProfileId?: string;
  apiModelId?: string;
  customInstructions?: string;
};

export type AiPreparePromptEntryData = {
  type: PromptType;
  title: string;
  description: string;
  categoryId?: string;
  categoryName?: string;
  categoryConfidence?: number;
  tagIds: string[];
  variables: PromptVariable[];
  confidence: number;
  source: "ai" | "local";
  warnings: string[];
};

export type AiSettingsTestData = {
  connected: true;
};

export type AiListProviderModelsData = {
  models: AiProviderModelSettings[];
};

export type AiImageGenerationSize = "auto" | `${number}x${number}`;
/** Agnes Image 2.1 的原生宽高比档位。 */
export type AiImageGenerationRatio = "1:1" | "5:4" | "4:5" | "3:4" | "4:3" | "16:9" | "9:16" | "2:3" | "3:2" | "21:9";
export type AiImageGenerationResolution = "1K" | "2K" | "3K" | "4K";
export type AiImageGenerationQuality = "auto" | "low" | "medium" | "high";
export type AiImageGenerationFormat = "png" | "jpeg" | "webp";
export type AiImageGenerationBackground = "auto" | "opaque" | "transparent";

export type AiImageGenerationPayload = {
  /** Standard configured API or the embedded Doubao free web canvas. */
  generationProvider?: "api" | "doubao-web";
  /** The canvas media output. Omitted values retain the image default. */
  mediaType?: "image" | "video";
  apiProfileId?: string;
  apiModelId?: string;
  customInstructions?: string;
  /** Multiple reference images for image-to-image generation. */
  referenceImageFileNames?: string[];
  /** Multiple reference images as data URLs (image-to-image). */
  referenceImageDataUrls?: string[];
  prompt: string;
  negativePrompt?: string;
  size?: AiImageGenerationSize;
  /** Agnes Image 2.1 的档位式尺寸请求所使用的宽高比。 */
  ratio?: AiImageGenerationRatio;
  quality?: AiImageGenerationQuality;
  outputFormat?: AiImageGenerationFormat;
  background?: AiImageGenerationBackground;
  n?: number;
  /** 是否在生成完成或失败后向 TapRelay (localhost:1122) 发送提醒通知 */
  notificationEnabled?: boolean;
  /** Agnes video duration in seconds (4-12 for the 2.5 family). */
  videoSeconds?: number;
  /** Agnes video resolution tier. Flash only accepts 720P. */
  videoSize?: "720P" | "960P" | "2K";
  /** 豆包网页画布：用户选中的模型标签；空串表示跟随网页默认，不做自动切换。 */
  doubaoModel?: string;
  /** 豆包网页画布：用户选中的风格标签；空串表示跟随网页默认，不做自动切换。 */
  doubaoStyle?: string;
};

export type AiGeneratedImage = {
  /** Opaque main-process receipt for the account at generation time; not a login token. */
  attributionId?: string;
  dataUrl: string;
  revisedPrompt?: string | null;
  mediaType?: "image" | "video";
};

export type AiImageGenerationData = {
  images: AiGeneratedImage[];
  model: string;
  mediaType?: "image" | "video";
};

export type AiSummarizePromptTitlePayload = {
  apiProfileId?: string;
  apiModelId?: string;
  customInstructions?: string;
  prompt: string;
};

export type AiSummarizePromptTitleData = {
  title: string;
};
