import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const vite = await createServer({
  appType: "custom",
  configFile: false,
  root,
  resolve: { alias: { "@": root } },
  server: { middlewareMode: true },
});

after(async () => {
  await vite.close();
});

async function readCssTree(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const contents = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        return readCssTree(entryPath);
      }
      return entry.name.endsWith(".css") ? readFile(entryPath, "utf8") : "";
    }),
  );
  return contents.join("\n");
}

test("emits the TableChoice visual system and mobile layout", async () => {
  const css = await readCssTree(path.join(root, "dist"));

  assert.match(css, /\.story-panel/);
  assert.match(css, /\.orders-table/);
  assert.match(css, /\.venue-results/);
  assert.match(css, /\.provider-attribution/);
  assert.match(css, /\.toolbar-actions/);
  assert.match(css, /\.event-brand/);
  assert.match(css, /\.menu-upload/);
  assert.match(css, /@media print/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

test("forwards progress semantics to the primitive", async () => {
  const { Progress } = await vite.ssrLoadModule("/components/ui/progress.tsx");
  const html = renderToStaticMarkup(React.createElement(Progress, { value: 37 }));

  assert.match(html, /aria-valuenow="37"/);
  assert.match(html, /aria-valuetext="37%"/);
  assert.match(html, /data-state="loading"/);
});

test("emits chart themes for the starter's media dark mode", async () => {
  const { ChartStyle } = await vite.ssrLoadModule("/components/ui/chart.tsx");
  const html = renderToStaticMarkup(
    React.createElement(ChartStyle, {
      id: "contract",
      config: {
        latency: { theme: { light: "#ffffff", dark: "#000000" } },
      },
    }),
  );

  assert.match(html, /\[data-chart=contract\]/);
  assert.match(html, /@media \(prefers-color-scheme: dark\)/);
  assert.doesNotMatch(html, /\.dark/);
});

test("renders sidebar skeletons deterministically", async () => {
  const { SidebarMenuSkeleton } = await vite.ssrLoadModule(
    "/components/ui/sidebar.tsx",
  );
  const first = renderToStaticMarkup(React.createElement(SidebarMenuSkeleton));
  const second = renderToStaticMarkup(React.createElement(SidebarMenuSkeleton));

  assert.equal(first, second);
  assert.match(first, /--skeleton-width:70%/);
});

test("separates menu text into complete structured items", async () => {
  const { parseMenuText } = await vite.ssrLoadModule("/lib/menu-reader-client.ts");
  const menu = parseMenuText("Starters\nTomato soup £7.50\nRoasted tomato, basil, sourdough (V)\nMains\nMushroom pie £16.00\nLeek, thyme and mash (VG)\nDesserts\nLemon tart £8.00");

  assert.deepEqual(menu.starters, [{ name: "Tomato soup", description: "Roasted tomato, basil, sourdough (V)", price: "£7.50", dietary: ["Vegetarian"] }]);
  assert.deepEqual(menu.mains, [{ name: "Mushroom pie", description: "Leek, thyme and mash (VG)", price: "£16.00", dietary: ["Vegan"] }]);
  assert.deepEqual(menu.desserts, [{ name: "Lemon tart", price: "£8.00" }]);
});

test("removes broken replacement characters from imported menu text", async () => {
  const { parseMenuEditor } = await vite.ssrLoadModule("/lib/menu.ts");
  const [item] = parseMenuEditor("Roasted red pepper and walnut dip� | garlic olive� | $7.50");
  assert.equal(item.name.includes("�"), false);
  assert.equal(item.description.includes("�"), false);
});

test("keeps manually entered item descriptions and prices together", async () => {
  const { parseMenuEditor, menuItemValue, parseMenuText } = await vite.ssrLoadModule("/lib/menu.ts");
  const [item] = parseMenuEditor("Grilled salmon | Lemon butter, greens and potatoes | $34");
  assert.deepEqual(item, { name: "Grilled salmon", description: "Lemon butter, greens and potatoes", price: "$34" });
  assert.equal(menuItemValue(item), "Grilled salmon — $34");

  const imported = parseMenuText("SNACKS\nÀ LA CARTE\nCrispy croquette\nherb mayonnaise\n$14 (two per serve)\nCaviar\ncrème fraîche\n10g-$95\n20g-$190\nMAINS\nRicotta raviolo\nblack garlic\nJerusalem artichoke\n$60\nDESSERTS\nLemon tart\n$18\nSIDES\nGarden salad\n$12");
  assert.deepEqual(imported.starters[0], { name: "Crispy croquette", description: "herb mayonnaise", price: "$14 (two per serve)" });
  assert.deepEqual(imported.starters[1], { name: "Caviar", description: "crème fraîche", price: "$95 (10g)" });
  assert.equal(imported.starters.some((item) => item.name.startsWith("20g")), false);
  assert.deepEqual(imported.mains[0], { name: "Ricotta raviolo", description: "black garlic Jerusalem artichoke", price: "$60" });
  assert.deepEqual(imported.desserts, [{ name: "Lemon tart", price: "$18" }]);
});

test("matches spoken choices to official menu wording", async () => {
  const { isAgeRestrictedDrinkChoice, matchSpokenMenuItems, resolveSpeechAlternatives, resolveSpokenMenuChoice } = await vite.ssrLoadModule("/lib/voice-menu.ts");
  const options = [
    { name: "Chicken Taco", price: "$8" },
    { name: "Beef Tacos", price: "$9" },
    { name: "Fresh Lime Soda", price: "$5" },
    { name: "Crispy Calamari", description: "Lemon and herbs", price: "$14" },
  ];
  assert.deepEqual(matchSpokenMenuItems("Could I have the chicken taco and beef taco please", options), ["Chicken Taco — $8", "Beef Tacos — $9"]);
  assert.deepEqual(matchSpokenMenuItems("fresh lime sodas", options), ["Fresh Lime Soda — $5"]);
  assert.deepEqual(resolveSpokenMenuChoice("option two", options).matches, ["Beef Tacos — $9"]);
  assert.deepEqual(resolveSpokenMenuChoice("crispy calamari", options).matches, ["Crispy Calamari — $14"]);
  assert.equal(resolveSpokenMenuChoice("pepperoni pizza", options).status, "unmatched");
  assert.deepEqual(resolveSpeechAlternatives(["crispy calorie", "crispy calamari"], options).matches, ["Crispy Calamari — $14"]);
  assert.deepEqual(matchSpokenMenuItems("cheese wine pairing", [{ name: "Cheese wine pairing", price: "$36" }], true), []);
  assert.equal(isAgeRestrictedDrinkChoice("House wine"), true);
  assert.equal(isAgeRestrictedDrinkChoice("Fresh lime soda"), false);
});

test("voice entry only inserts verified restaurant menu wording", async () => {
  const appSource = await readFile(new URL("../app/table-choice-app.tsx", import.meta.url), "utf8");
  assert.match(appSource, /recognition\.maxAlternatives = 5/);
  assert.match(appSource, /resolveSpeechAlternatives\(transcripts, menuItems, true\)/);
  assert.match(appSource, /Nothing was added/);
  assert.match(appSource, /Description: \$\{item\.description\}/);
  assert.doesNotMatch(appSource, /appendCourseValues\(course, matched\.length \? matched : \[transcript\]\)/);
});

test("finds a restaurant's linked menu and reads structured website menu data", async () => {
  const { discoverMenuCandidates, discoverMenuUrls, isMenuDirectoryPage, menuLinks } = await vite.ssrLoadModule("/lib/menu-discovery.ts");
  const { extractMenuOptionsFromHtml } = await vite.ssrLoadModule("/lib/menu-extraction.ts");
  const homepage = '<main><a href="/documents/dinner-menu.pdf">Dinner menu</a><a href="/documents/drinks-menu.pdf">Drinks menu</a><a href="/desserts">Dessert menu</a></main>';
  assert.deepEqual(discoverMenuUrls(homepage, "https://restaurant.example/visit").sort(), ["https://restaurant.example/documents/dinner-menu.pdf", "https://restaurant.example/documents/drinks-menu.pdf", "https://restaurant.example/desserts"].sort());
  assert.equal(discoverMenuCandidates(homepage, "https://restaurant.example/visit").find((candidate) => candidate.label === "Drinks menu")?.kind, "drinks");

  const locationPage = '<a href="/home-1">FRESHWATER</a><a href="/about-1">COLLAROY</a>';
  assert.deepEqual(discoverMenuCandidates(locationPage, "https://restaurant.example/", "Freshie Mex - Collaroy Pittwater Road").map((candidate) => candidate.url), ["https://restaurant.example/about-1"]);

  const noisyPage = '<h2>Dinner Menu</h2><a href="/menus/pre-theatre.pdf">VIEW &gt;</a><h2>Our Story</h2><a href="/story">Read More</a><h2>Bennelong Bar</h2><a href="/book-the-bar">BOOK THE BENNELONG BAR</a><h2>Wine Menu</h2><a href="/downloads/wine-list.pdf" aria-label="Bennelong Wine List">Download</a><a href="/contact/">Reservations</a>';
  const noisyCandidates = discoverMenuCandidates(noisyPage, "https://restaurant.example/");
  assert.deepEqual(noisyCandidates.filter((candidate) => candidate.isMenu).map((candidate) => candidate.label).sort(), ["Bennelong Wine List", "Dinner Menu"].sort());
  assert.equal(noisyCandidates.some((candidate) => candidate.url.endsWith("/story")), false);
  assert.equal(noisyCandidates.some((candidate) => candidate.url.endsWith("/book-the-bar")), false);
  assert.equal(noisyCandidates.some((candidate) => candidate.url.endsWith("/contact/")), false);

  const directoryPage = '<a href="/menu/">View Menu</a><h2>Choice Menu</h2><a href="/uploads/choice-menu.pdf">VIEW &gt;</a><h2>Drinks Menu</h2><a href="/uploads/drinks-menu.pdf">VIEW &gt;</a>';
  const directoryUrl = new URL("https://restaurant.example/menu/");
  assert.equal(isMenuDirectoryPage(menuLinks(directoryPage, directoryUrl), directoryUrl), true);

  const menuPage = `<script type="application/ld+json">${JSON.stringify({
    "@type": "Menu",
    hasMenuSection: [{
      "@type": "MenuSection",
      name: "Mains",
      hasMenuItem: [
        { "@type": "MenuItem", name: "Garden risotto", description: "Peas, herbs and parmesan (V)", offers: { price: "18.50", priceCurrency: "GBP" } },
        { "@type": "MenuItem", name: "Roast chicken", description: "Potatoes and seasonal greens", offers: { price: "24", priceCurrency: "GBP" } },
        { "@type": "MenuItem", name: "Grilled fish", description: "Lemon, capers and salad", offers: { price: "26", priceCurrency: "GBP" } },
      ],
    }],
  })}</script>`;
  const options = extractMenuOptionsFromHtml(menuPage);
  assert.deepEqual(options.mains[0], { name: "Garden risotto", description: "Peas, herbs and parmesan (V)", price: "£18.50", dietary: ["Vegetarian"] });
  assert.equal(options.mains.length, 3);

  const plainOptions = extractMenuOptionsFromHtml('<h1>Dinner Menu</h1><h2>Mains</h2><p>Market snapper <span>42</span></p><p>Garden risotto <span>28.5</span></p>', "dinner");
  assert.deepEqual(plainOptions.mains.map((item) => [item.name, item.price]), [["Market snapper", "42"], ["Garden risotto", "28.5"]]);
  const { matchSpokenMenuItems } = await vite.ssrLoadModule("/lib/voice-menu.ts");
  assert.deepEqual(matchSpokenMenuItems("market snapper", plainOptions.mains), ["Market snapper — 42"]);
});

test("keeps multi-item guest choices separate and excludes None from venue totals", async () => {
  const { bulletChoiceDraft, choiceTotal, splitChoiceItems } = await vite.ssrLoadModule("/lib/choices.ts");
  assert.equal(bulletChoiceDraft("Soup $12\nBread $4"), "- Soup $12\n- Bread $4");
  assert.deepEqual(splitChoiceItems("- Soup $12\n- Bread $4"), ["Soup $12", "Bread $4"]);
  assert.deepEqual(splitChoiceItems("None"), []);
  assert.equal(choiceTotal("- Soup $12\n- Bread $4"), 16);
});

test("uses a full-width workspace only while a guest is choosing a meal", async () => {
  const appSource = await readFile(new URL("../app/table-choice-app.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(appSource, /const mealFocus = activeTab === "guest" && guestMealActive/);
  assert.match(appSource, /!mealFocus && <aside className="story-panel">/);
  assert.match(appSource, /<GuestFlow onMealFlowChange=\{setGuestMealActive\}/);
  assert.match(css, /\.page-grid\.meal-focus \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(css, /\.page-grid\.meal-focus \.app-tabs \{ max-width: 1480px; \}/);
});

test("hides the guest save action until a saved meal is edited", async () => {
  const appSource = await readFile(new URL("../app/table-choice-app.tsx", import.meta.url), "utf8");

  assert.match(appSource, /const \[hasUnsavedChanges, setHasUnsavedChanges\] = useState\(true\)/);
  assert.match(appSource, /setSubmitted\(true\);\s*setHasUnsavedChanges\(false\)/);
  assert.match(appSource, /function markGuestDraftChanged\(\) \{\s*setHasUnsavedChanges\(true\);\s*setSubmitted\(false\)/);
  assert.match(appSource, /\{hasUnsavedChanges && <Button className="primary-button" type="submit"/);
});
