const NONE_VALUES = new Set(["none", "not required"]);

export function isNoChoice(value: string) {
  return NONE_VALUES.has(value.trim().toLowerCase());
}

export function splitChoiceItems(value: string) {
  if (!value || isNoChoice(value)) return [];
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-\u2022]\s*/, "").trim())
    .filter(Boolean);
}

export function normalizeChoiceList(value: string, maxItems = 12, maxItemLength = 160) {
  if (isNoChoice(value)) return "None";
  const items = splitChoiceItems(value)
    .slice(0, maxItems)
    .map((item) => item.slice(0, maxItemLength));
  return items.length ? items.map((item) => `- ${item}`).join("\n") : null;
}

export function bulletChoiceDraft(value: string) {
  if (isNoChoice(value)) return "";
  if (!value.trim() || /^\s*-?\s*$/.test(value)) return "- ";
  return value
    .split(/\r?\n/)
    .map((line) => {
      const item = line.replace(/^\s*[-\u2022]\s*/, "");
      return `- ${item}`;
    })
    .join("\n");
}

export function choiceTotal(value: string) {
  return splitChoiceItems(value).reduce((total, item) => {
    const matches = [...item.matchAll(/(?:A\$|AU\$|\$|\u00a3|\u20ac)\s*(\d+(?:\.\d{1,2})?)/gi)];
    const match = matches.at(-1);
    return total + (match ? Number(match[1]) : 0);
  }, 0);
}
