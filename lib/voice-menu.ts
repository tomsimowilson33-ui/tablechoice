import { menuItemValue, type MenuItem } from "./menu";

const AGE_RESTRICTED_DRINK = /\b(?:alcohol|wine|beer|ale|lager|stout|cider|vodka|rum|gin|tequila|whisk(?:e)?y|bourbon|brandy|champagne|prosecco|cocktails?|liqueur|schnapps|spirits?)\b/i;
const VOICE_FILLER = new Set(["a", "an", "and", "also", "can", "could", "for", "have", "i", "id", "ill", "item", "like", "me", "my", "of", "one", "please", "the", "to", "want", "with", "would"]);
const OPTION_NUMBERS: Record<string, number> = {
  one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4,
  five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8,
  nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12,
  thirteen: 13, thirteenth: 13, fourteen: 14, fourteenth: 14, fifteen: 15, fifteenth: 15,
  sixteen: 16, sixteenth: 16, seventeen: 17, seventeenth: 17, eighteen: 18, eighteenth: 18,
  nineteen: 19, nineteenth: 19, twenty: 20, twentieth: 20,
};

export type VoiceMenuCandidate = { item: MenuItem; value: string; score: number };
export type VoiceMenuResolution = {
  status: "matched" | "ambiguous" | "unmatched";
  transcript: string;
  matches: string[];
  candidates: VoiceMenuCandidate[];
};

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

function meaningfulTokens(value: string) {
  return voiceTokens(value).filter((token) => !VOICE_FILLER.has(token));
}

function containsSequence(haystack: string[], needle: string[]) {
  if (!needle.length || needle.length > haystack.length) return false;
  return haystack.some((_, start) => needle.every((token, index) => haystack[start + index] === token));
}

function editDistance(left: string, right: string) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[right.length];
}

function tokenSimilarity(left: string, right: string) {
  if (left === right) return 1;
  const longest = Math.max(left.length, right.length);
  if (longest < 4) return 0;
  return Math.max(0, 1 - editDistance(left, right) / longest);
}

function scoreMenuItem(transcript: string, item: MenuItem) {
  const spoken = meaningfulTokens(transcript);
  const itemTokens = meaningfulTokens(item.name);
  if (!spoken.length || !itemTokens.length) return 0;
  if (containsSequence(spoken, itemTokens)) return 1;

  const similarities = itemTokens.map((itemToken) => Math.max(...spoken.map((spokenToken) => tokenSimilarity(itemToken, spokenToken))));
  const coverage = similarities.reduce((total, score) => total + score, 0) / similarities.length;
  const strongCoverage = similarities.filter((score) => score >= 0.78).length / similarities.length;
  const lengthPenalty = Math.max(0, spoken.length - itemTokens.length * 2) * 0.025;
  return Math.max(0, Math.min(0.99, coverage * 0.72 + strongCoverage * 0.28 - lengthPenalty));
}

function availableItems(options: MenuItem[], excludeAgeRestricted: boolean) {
  return options
    .filter((item) => item.name && !/^(?:enabled|none|not required)$/i.test(item.name.trim()))
    .filter((item) => !excludeAgeRestricted || !isAgeRestrictedDrinkChoice(`${item.name} ${item.description ?? ""}`));
}

function optionNumber(transcript: string) {
  const normalized = voiceTokens(transcript).join(" ");
  const numeric = normalized.match(/\b(?:option|number)\s+(\d{1,2})\b/);
  if (numeric) return Number(numeric[1]);
  const word = normalized.match(/\b(?:option|number)\s+(one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth|ten|tenth|eleven|eleventh|twelve|twelfth|thirteen|thirteenth|fourteen|fourteenth|fifteen|fifteenth|sixteen|sixteenth|seventeen|seventeenth|eighteen|eighteenth|nineteen|nineteenth|twenty|twentieth)\b/);
  return word ? OPTION_NUMBERS[word[1]] : 0;
}

export function resolveSpokenMenuChoice(transcript: string, options: MenuItem[], excludeAgeRestricted = false): VoiceMenuResolution {
  const cleanTranscript = transcript.replace(/\s+/g, " ").trim();
  const items = availableItems(options, excludeAgeRestricted);
  if (!cleanTranscript || !items.length) return { status: "unmatched", transcript: cleanTranscript, matches: [], candidates: [] };

  const requestedOption = optionNumber(cleanTranscript);
  if (requestedOption > 0 && requestedOption <= items.length) {
    const item = items[requestedOption - 1];
    return { status: "matched", transcript: cleanTranscript, matches: [menuItemValue(item)], candidates: [{ item, value: menuItemValue(item), score: 1 }] };
  }

  const spokenTokens = meaningfulTokens(cleanTranscript);
  const exactItems = items
    .filter((item) => containsSequence(spokenTokens, meaningfulTokens(item.name)))
    .sort((left, right) => meaningfulTokens(right.name).length - meaningfulTokens(left.name).length)
    .filter((item, index, matches) => !matches.slice(0, index).some((earlier) => containsSequence(meaningfulTokens(earlier.name), meaningfulTokens(item.name))));
  if (exactItems.length) {
    return {
      status: "matched",
      transcript: cleanTranscript,
      matches: exactItems.map(menuItemValue),
      candidates: exactItems.map((item) => ({ item, value: menuItemValue(item), score: 1 })),
    };
  }

  const ranked = items
    .map((item) => ({ item, value: menuItemValue(item), score: scoreMenuItem(cleanTranscript, item) }))
    .sort((left, right) => right.score - left.score);
  const best = ranked[0];
  const runnerUp = ranked[1];
  if (best && best.score >= 0.82 && (!runnerUp || best.score - runnerUp.score >= 0.12 || runnerUp.score < 0.72)) {
    return { status: "matched", transcript: cleanTranscript, matches: [best.value], candidates: [best] };
  }
  if (best && best.score >= 0.66) {
    const candidates = ranked.filter((candidate) => candidate.score >= Math.max(0.6, best.score - 0.12)).slice(0, 3);
    return { status: "ambiguous", transcript: cleanTranscript, matches: [], candidates };
  }
  return { status: "unmatched", transcript: cleanTranscript, matches: [], candidates: [] };
}

export function resolveSpeechAlternatives(transcripts: string[], options: MenuItem[], excludeAgeRestricted = false) {
  const resolutions = [...new Set(transcripts.map((transcript) => transcript.replace(/\s+/g, " ").trim()).filter(Boolean))]
    .map((transcript) => resolveSpokenMenuChoice(transcript, options, excludeAgeRestricted));
  return resolutions.find((resolution) => resolution.status === "matched")
    ?? resolutions.find((resolution) => resolution.status === "ambiguous")
    ?? resolutions[0]
    ?? { status: "unmatched" as const, transcript: "", matches: [], candidates: [] };
}

export function matchSpokenMenuItems(transcript: string, options: MenuItem[], excludeAgeRestricted = false) {
  return resolveSpokenMenuChoice(transcript, options, excludeAgeRestricted).matches;
}
