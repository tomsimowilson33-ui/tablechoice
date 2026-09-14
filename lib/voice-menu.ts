import { menuItemValue, type MenuItem } from "./menu";

const AGE_RESTRICTED_DRINK = /\b(?:alcohol|wine|beer|ale|lager|stout|cider|vodka|rum|gin|tequila|whisk(?:e)?y|bourbon|brandy|champagne|prosecco|cocktails?|liqueur|schnapps|spirits?)\b/i;

export function isAgeRestrictedDrinkChoice(value: string) {
  return AGE_RESTRICTED_DRINK.test(value);
}

function voiceTokens(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token);
}

function containsSequence(haystack: string[], needle: string[]) {
  if (!needle.length || needle.length > haystack.length) return false;
  return haystack.some((_, start) => needle.every((token, index) => haystack[start + index] === token));
}

export function matchSpokenMenuItems(transcript: string, options: MenuItem[], excludeAgeRestricted = false) {
  const spokenTokens = voiceTokens(transcript);
  if (!spokenTokens.length) return [];
  const spokenSet = new Set(spokenTokens);
  return options
    .filter((item) => item.name && !/^(?:enabled|none|not required)$/i.test(item.name.trim()))
    .filter((item) => !excludeAgeRestricted || !isAgeRestrictedDrinkChoice(`${item.name} ${item.description ?? ""}`))
    .filter((item) => {
      const itemTokens = voiceTokens(item.name);
      if (!itemTokens.length) return false;
      if (containsSequence(spokenTokens, itemTokens)) return true;
      const overlap = itemTokens.filter((token) => spokenSet.has(token)).length / itemTokens.length;
      return itemTokens.length >= 2 && overlap >= 0.75;
    })
    .sort((left, right) => right.name.length - left.name.length)
    .filter((item, index, matches) => !matches.slice(0, index).some((earlier) => voiceTokens(earlier.name).join(" ").includes(voiceTokens(item.name).join(" "))))
    .map(menuItemValue);
}
