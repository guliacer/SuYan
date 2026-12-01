import type { RecommendationSite } from "../types/recommendationSites";

/** These three prompt sites keep their designated positions regardless of stars. */
export const PINNED_PROMPT_SITE_URL = "https://ai.wuyeshen.de5.net/";
export const SECOND_PINNED_PROMPT_SITE_URL = "https://pan.quark.cn/s/3b60f26d43a8";
export const THIRD_PINNED_PROMPT_SITE_URL = "https://freeshengtu.com/prompts";

function rankPinned(url: string): number {
  if (url === PINNED_PROMPT_SITE_URL) return 0;
  if (url === SECOND_PINNED_PROMPT_SITE_URL) return 1;
  if (url === THIRD_PINNED_PROMPT_SITE_URL) return 2;
  return 3;
}

export function orderPromptSiteRecommendations(
  items: readonly RecommendationSite[],
  starredUrls: ReadonlySet<string>,
): RecommendationSite[] {
  return items
    .map((site, index) => ({ site, index }))
    .sort((a, b) => {
      const pinOrder = rankPinned(a.site.url) - rankPinned(b.site.url);
      if (pinOrder !== 0) return pinOrder;
      const starOrder = Number(!starredUrls.has(a.site.url)) - Number(!starredUrls.has(b.site.url));
      return starOrder || a.index - b.index;
    })
    .map(({ site }) => site);
}
