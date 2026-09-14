export type MenuItem = {
  name: string;
  description?: string;
  price?: string;
  dietary?: string[];
};

export type MenuOptions = {
  starters: MenuItem[];
  mains: MenuItem[];
  desserts: MenuItem[];
  hotDrinks: MenuItem[];
};

export type MenuCourseKey = keyof MenuOptions;

const CATEGORY_ALIASES: Record<MenuCourseKey, string[]> = {
  starters: ["starter", "starters", "appetiser", "appetisers", "appetizer", "appetizers", "small plate", "small plates", "snack", "snacks", "to start", "first course", "entree", "entrees", "entrée", "entrées"],
  mains: ["main", "mains", "main course", "main courses", "large plate", "large plates", "from the grill", "grill", "burgers", "pizza", "pizzas", "pasta", "seafood", "classics"],
  desserts: ["dessert", "desserts", "pudding", "puddings", "sweet", "sweets", "sweet treats", "to finish"],
  hotDrinks: ["drink", "drinks", "beverage", "beverages", "soft drink", "soft drinks", "non alcoholic", "non-alcoholic", "mocktails", "cocktail", "cocktails", "beer", "beers", "wine", "wines", "spirits", "tea & coffee", "tea and coffee", "coffee & tea", "coffee and tea", "hot drink", "hot drinks", "tea", "coffee"],
};

const PRICE_AT_END = /(?:\s|^)((?:(?:A|AU|NZ|US)?\$|£|€)\s*\d{1,3}(?:[.,]\d{1,2})?(?:\s*\/\s*(?:(?:A|AU|NZ|US)?\$|£|€)?\s*\d{1,3}(?:[.,]\d{1,2})?)?(?:\s*(?:each|half dozen|one dozen|per person|\([^)]{1,60}\)))?|\d{1,3}(?:[.,]\d{1,2})?(?:\s*\/\s*\d{1,3}(?:[.,]\d{1,2})?)?|MKT|MP)\s*$/i;
const SKIP_LINE = /^(?:menu|food menu|our menu|download menu|à la carte|a la carte|home|book(?: a table)?|contact|privacy|opening hours?|allergens?|allergy information|find us|sign up|subscribe|back to top|prices?|served with|sides?)$/i;
const DISCLAIMER_LINE = /(?:please (?:ask|inform|note)|allerg(?:y|ies|en)|may contain|cross.?contamination|discretionary service|subject to availability|menu may change|surcharge|credit,? debit|\bmenu\b.*\bper person\b)/i;
const IGNORED_SECTION = /^(?:sides?|bread(?: and sides)?|add to your experience|additional cheese course|cheese course|supplements?)$/i;
const LOCATION_LINE = /(?:,\s*(?:NSW|QLD|VIC|WA|SA|TAS|NT|ACT)\b|\b(?:New South Wales|Queensland|Victoria|Western Australia|South Australia|Tasmania|Australia)\s*$)/i;

function cleanText(value: string, max = 240) {
  return value
    .normalize("NFKC")
    .replace(/[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[•·●▪◦]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanHeading(value: string) {
  return cleanText(value, 100).toLowerCase().replace(/[|:–—-]+$/g, "").replace(/\s+menu$/g, "").trim();
}

function courseForHeading(value: string): MenuCourseKey | null {
  const heading = cleanHeading(value);
  for (const key of Object.keys(CATEGORY_ALIASES) as MenuCourseKey[]) {
    if (CATEGORY_ALIASES[key].includes(heading)) return key;
  }
  return null;
}

function dietaryLabels(value: string) {
  const labels: string[] = [];
  const tests: Array<[RegExp, string]> = [
    [/(?:^|[\s(/,])vg(?:$|[\s)/,])|\bvegan\b/i, "Vegan"],
    [/(?:^|[\s(/,])v(?:$|[\s)/,])|\bvegetarian\b/i, "Vegetarian"],
    [/(?:^|[\s(/,])gf(?:$|[\s)/,])|\bgluten[- ]free\b/i, "Gluten-free"],
    [/(?:^|[\s(/,])df(?:$|[\s)/,])|\bdairy[- ]free\b/i, "Dairy-free"],
  ];
  for (const [pattern, label] of tests) if (pattern.test(value) && !labels.includes(label)) labels.push(label);
  return labels;
}

export function normalizeMenuItem(value: unknown): MenuItem | null {
  if (typeof value === "string") return parseMenuEditorLine(value);
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const name = typeof source.name === "string" ? cleanText(source.name, 120) : "";
  if (!name) return null;
  const description = typeof source.description === "string" ? cleanText(source.description, 360) : "";
  const price = typeof source.price === "string" ? cleanText(source.price, 32) : "";
  const suppliedDietary = Array.isArray(source.dietary)
    ? source.dietary.filter((item): item is string => typeof item === "string").map((item) => cleanText(item, 40)).filter(Boolean).slice(0, 8)
    : [];
  const dietary = [...new Set([...suppliedDietary, ...dietaryLabels(`${name} ${description}`)])];
  return { name, ...(description ? { description } : {}), ...(price ? { price } : {}), ...(dietary.length ? { dietary } : {}) };
}

function splitPrice(value: string) {
  const match = value.match(PRICE_AT_END);
  if (!match) return { name: cleanText(value, 120), price: "" };
  return { name: cleanText(value.slice(0, match.index), 120), price: cleanText(match[1], 32) };
}

export function parseMenuEditorLine(value: string): MenuItem | null {
  const line = cleanText(value, 520);
  if (!line) return null;
  const parts = line.split("|").map((part) => cleanText(part));
  if (parts.length > 1) {
    const [name, description = "", price = ""] = parts;
    return normalizeMenuItem({ name, description, price });
  }
  const separated = splitPrice(line);
  return normalizeMenuItem({ name: separated.name, price: separated.price });
}

export function menuItemToEditorLine(item: MenuItem) {
  return [item.name, item.description ?? "", item.price ?? ""].join(" | ").replace(/(?:\s*\|\s*)+$/g, "");
}

export function menuItemValue(item: MenuItem) {
  return item.price ? `${item.name} — ${item.price}` : item.name;
}

export function parseMenuEditor(value: string) {
  const seen = new Set<string>();
  const items: MenuItem[] = [];
  for (const line of value.split(/\r?\n/)) {
    const item = parseMenuEditorLine(line);
    if (!item) continue;
    const key = menuItemValue(item).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
    if (items.length >= 80) break;
  }
  return items;
}

export function parseStoredMenuItems(value: string) {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeMenuItem).filter((item): item is MenuItem => Boolean(item)).slice(0, 80);
  } catch {
    return [];
  }
}

function isDescription(value: string) {
  const words = value.split(/\s+/).length;
  return /^[a-z]/.test(value) || value.length > 58 || words > 10 || (value.match(/,/g)?.length ?? 0) >= 2 || dietaryLabels(value).length > 0;
}

function addItem(result: MenuOptions, course: MenuCourseKey, item: MenuItem) {
  const normalized = normalizeMenuItem(item);
  if (!normalized) return;
  const key = menuItemValue(normalized).toLowerCase();
  if (result[course].some((existing) => menuItemValue(existing).toLowerCase() === key)) return;
  if (result[course].length < 80) result[course].push(normalized);
}

export function parseMenuText(text: string): MenuOptions {
  const result: MenuOptions = { starters: [], mains: [], desserts: [], hotDrinks: [] };
  let active: MenuCourseKey | null = null;
  let pending: MenuItem | null = null;

  const commitPending = () => {
    if (active && pending) addItem(result, active, pending);
    pending = null;
  };

  const lines = text
    .split(/\r?\n/)
    .map((line) => cleanText(line, 520))
    .filter((line) => line.length >= 2);

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const nextCourse = courseForHeading(line);
    if (nextCourse) {
      commitPending();
      active = nextCourse;
      continue;
    }
    if (IGNORED_SECTION.test(cleanHeading(line))) {
      commitPending();
      active = null;
      continue;
    }
    if (!active || SKIP_LINE.test(line) || LOCATION_LINE.test(line)) continue;
    if (DISCLAIMER_LINE.test(line)) {
      commitPending();
      active = null;
      continue;
    }

    const weightedPrice = line.match(/^(\d+\s*g)\s*[-–]\s*((?:(?:A|AU|NZ|US)?\$|£|€)\s*\d{1,3}(?:[.,]\d{1,2})?)$/i);
    if (weightedPrice) {
      if (pending) {
        pending.price = `${cleanText(weightedPrice[2], 24)} (${cleanText(weightedPrice[1], 16)})`;
        commitPending();
      }
      continue;
    }

    const standalonePrice = splitPrice(line);
    if (!standalonePrice.name && standalonePrice.price && pending) {
      pending.price = standalonePrice.price;
      commitPending();
      continue;
    }

    const separated = splitPrice(line);
    if (separated.price) {
      commitPending();
      pending = normalizeMenuItem({ name: separated.name, price: separated.price });
      continue;
    }

    const priceAhead = lines.slice(index + 1, index + 5).some((nextLine) => {
      if (courseForHeading(nextLine) || IGNORED_SECTION.test(cleanHeading(nextLine))) return false;
      const nextPrice = splitPrice(nextLine);
      return (!nextPrice.name && Boolean(nextPrice.price)) || /^\d+\s*g\s*[-–]\s*(?:(?:A|AU|NZ|US)?\$|£|€)/i.test(nextLine);
    });
    if (pending && (isDescription(line) || priceAhead || Boolean(pending.price && !pending.description))) {
      pending.description = cleanText(`${pending.description ?? ""} ${line}`, 360);
      const labels = dietaryLabels(`${pending.name} ${pending.description}`);
      if (labels.length) pending.dietary = labels;
      continue;
    }

    commitPending();
    if (!SKIP_LINE.test(line) && line.length <= 160) pending = normalizeMenuItem({ name: line });
  }

  commitPending();
  return result;
}

export function emptyMenuOptions(): MenuOptions {
  return { starters: [], mains: [], desserts: [], hotDrinks: [] };
}

export function menuOptionCount(options: MenuOptions) {
  return Object.values(options).reduce((sum, items) => sum + items.length, 0);
}
