import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { Miniflare } from "miniflare";

const root = fileURLToPath(new URL("..", import.meta.url));

async function json(response) {
  const text = await response.text();
  assert.ok(text, `${response.status}: empty response`);
  const body = JSON.parse(text);
  assert.equal(response.ok, true, `${response.status}: ${JSON.stringify(body)}`);
  return body;
}

test("built Worker completes the account, event and guest-order journey on D1", async () => {
  const mf = new Miniflare({
    compatibilityDate: "2026-05-22",
    compatibilityFlags: ["nodejs_compat"],
    modules: true,
    modulesRules: [{ type: "ESModule", include: ["**/*.js"] }],
    scriptPath: `${root}/dist/server/index.js`,
    d1Databases: { DB: "tablechoice-test" },
  });

  try {
    const origin = "http://tablechoice.test";
    const guestPageResponse = await mf.dispatchFetch(`${origin}/`);
    const guestPage = await guestPageResponse.text();
    assert.equal(guestPageResponse.ok, true);
    assert.match(guestPage, /TableChoice/);
    assert.match(guestPage, /Find your party/);

    const email = `organiser-${crypto.randomUUID()}@example.test`;
    const signUpResponse = await mf.dispatchFetch(`${origin}/api/auth`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ action: "signup", displayName: "Test Organiser", email, password: "correct-horse-tablechoice" }),
    });
    const signUp = await json(signUpResponse);
    assert.equal(signUp.user.email, email);
    const cookie = signUpResponse.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie?.startsWith("tablechoice_session="));

    const organiserPageResponse = await mf.dispatchFetch(`${origin}/?view=organizer&create=1`, { headers: { cookie } });
    const organiserPage = await organiserPageResponse.text();
    assert.equal(organiserPageResponse.ok, true);
    assert.match(organiserPage, /Test Organiser/);
    assert.match(organiserPage, /Create an event/);

    const eventDate = "2030-07-10";
    const eventResponse = await mf.dispatchFetch(`${origin}/api/events`, {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify({
        partyName: "Integration Party",
        eventDate,
        venueName: "Test Restaurant",
        responseDeadline: "2030-07-01",
        accessCode: "TABLE10",
        starters: ["Soup"],
        mains: ["Pie", "Pasta"],
        desserts: ["Cheesecake"],
        hotDrinks: ["Tea", "Coffee"],
      }),
    });
    const created = await json(eventResponse);
    assert.equal(created.event.partyName, "Integration Party");

    const found = await json(await mf.dispatchFetch(`${origin}/api/events?party=Integration%20Party&date=${eventDate}`));
    assert.equal(found.event.id, created.event.id);

    await json(await mf.dispatchFetch(`${origin}/api/orders`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ eventId: created.event.id, guestName: "Alex Guest", guestEmail: "alex@example.test", starter: "Soup", main: "Pie", dessert: "Cheesecake", hotDrink: "Tea", dietaryNotes: "Vegetarian" }),
    }));

    const orders = await json(await mf.dispatchFetch(`${origin}/api/orders?eventId=${created.event.id}&code=TABLE10`));
    assert.equal(orders.orders.length, 1);
    assert.equal(orders.orders[0].guestName, "Alex Guest");
    assert.equal(orders.orders[0].main, "Pie");
  } finally {
    await mf.dispose();
  }
});
