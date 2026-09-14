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

const PASSWORD_PROOF_ITERATIONS = 310_000;
const PASSWORD_PROOF_VERSION = "pbkdf2-sha256-client-v1";

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomHex(length = 24) {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(length)));
}

async function passwordCredentials(password, salt = randomHex(), iterations = PASSWORD_PROOF_ITERATIONS, version = PASSWORD_PROOF_VERSION) {
  assert.equal(iterations, PASSWORD_PROOF_ITERATIONS);
  assert.equal(version, PASSWORD_PROOF_VERSION);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt.match(/.{2}/g).map((pair) => Number.parseInt(pair, 16))), iterations },
    key,
    256,
  );
  return { passwordProof: bytesToHex(new Uint8Array(bits)), passwordSalt: salt, passwordVersion: version };
}

test("built Worker completes the account, event and guest-order journey on D1", async () => {
  const mf = new Miniflare({
    compatibilityDate: "2026-05-22",
    compatibilityFlags: ["nodejs_compat"],
    modules: true,
    modulesRules: [{ type: "ESModule", include: ["**/*.js"] }],
    scriptPath: `${root}/dist/server/index.js`,
    d1Databases: { DB: "tablechoice-test" },
    bindings: { AUTH_PEPPER: "integration-test-pepper-is-not-a-production-secret" },
  });

  try {
    const origin = "http://tablechoice.test";
    const guestPageResponse = await mf.dispatchFetch(`${origin}/`);
    const guestPage = await guestPageResponse.text();
    assert.equal(guestPageResponse.ok, true);
    assert.match(guestPage, /TableChoice/);
    assert.match(guestPage, /Find your party/);
    assert.equal(guestPageResponse.headers.get("x-content-type-options"), "nosniff");
    assert.match(guestPageResponse.headers.get("content-security-policy") ?? "", /default-src 'self'/);

    const email = `organiser-${crypto.randomUUID()}@example.test`;
    const password = "correct-horse-tablechoice";
    const signUpResponse = await mf.dispatchFetch(`${origin}/api/auth`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ action: "signup", displayName: "Test Organiser", email, ...(await passwordCredentials(password)) }),
    });
    const signUp = await json(signUpResponse);
    assert.equal(signUp.user.email, email);
    let cookie = signUpResponse.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie?.startsWith("tablechoice_session="));

    await json(await mf.dispatchFetch(`${origin}/api/auth`, { method: "DELETE", headers: { origin, cookie } }));
    const challenge = await json(await mf.dispatchFetch(`${origin}/api/auth?email=${encodeURIComponent(email)}`));
    const loginResponse = await mf.dispatchFetch(`${origin}/api/auth`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ action: "login", email, ...(await passwordCredentials(password, challenge.challenge.salt, challenge.challenge.iterations, challenge.challenge.version)) }),
    });
    const login = await json(loginResponse);
    assert.equal(login.user.email, email);
    cookie = loginResponse.headers.get("set-cookie")?.split(";")[0];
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
        mealType: "dinner",
        menuUrl: "https://restaurant.example/menu.pdf",
        menus: [
          { label: "Dinner menu", kind: "dinner", url: "https://restaurant.example/dinner.pdf" },
          { label: "Drinks menu", kind: "drinks", url: "https://restaurant.example/drinks.pdf" },
          { label: "Dessert menu", kind: "dessert", url: "https://restaurant.example/desserts.pdf" },
        ],
        invitedGuests: ["Alex Guest", "Jamie Guest"],
        restaurantEmail: "bookings@restaurant.example",
        responseDeadline: "2030-07-01",
        accessCode: "TABLE10",
        starters: [{ name: "Soup", description: "Roasted tomato and basil", price: "$12", dietary: ["Vegetarian"] }],
        mains: [{ name: "Pie", description: "Mushroom, leek and mash", price: "$24", dietary: ["Vegetarian"] }, { name: "Pasta", price: "$22" }],
        desserts: [{ name: "Cheesecake", description: "Berries and cream", price: "$11" }],
        hotDrinks: [{ name: "Tea", price: "$4" }, { name: "Coffee", price: "$5" }],
      }),
    });
    const created = await json(eventResponse);
    assert.equal(created.event.partyName, "Integration Party");
    assert.equal(created.event.mealType, "dinner");
    assert.deepEqual(created.event.menus.map((menu) => menu.kind), ["dinner", "drinks", "dessert"]);
    assert.deepEqual(created.event.invitedGuests, ["Alex Guest", "Jamie Guest"]);
    assert.equal(created.event.restaurantEmail, "bookings@restaurant.example");
    assert.deepEqual(created.event.enabledCourses, ["starter", "main", "dessert", "hotDrink"]);
    assert.deepEqual(created.event.mains[0], { name: "Pie", description: "Mushroom, leek and mash", price: "$24", dietary: ["Vegetarian"] });

    const found = await json(await mf.dispatchFetch(`${origin}/api/events?party=Integration%20Party&date=${eventDate}`));
    assert.equal(found.event.id, created.event.id);
    assert.deepEqual(found.event.invitedGuests, []);
    assert.equal(found.event.restaurantEmail, null);

    await json(await mf.dispatchFetch(`${origin}/api/orders`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ eventId: created.event.id, guestName: "Alex Guest", guestEmail: "alex@example.test", starter: "- Soup — $12", main: "- Pie — $24\n- Pasta — $22", dessert: "Cheesecake — $11", hotDrink: "Tea — $4", dietaryNotes: "Vegetarian" }),
    }));

    const orders = await json(await mf.dispatchFetch(`${origin}/api/orders?eventId=${created.event.id}&code=TABLE10`));
    assert.equal(orders.orders.length, 1);
    assert.equal(orders.orders[0].guestName, "Alex Guest");
    assert.equal(orders.orders[0].main, "- Pie — $24\n- Pasta — $22");

    const updated = await json(await mf.dispatchFetch(`${origin}/api/events`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify({ id: created.event.id, partyName: "Integration Party Updated", eventDate, venueName: "Test Restaurant", mealType: "dinner", menus: created.event.menus, responseDeadline: "2030-07-02", enabledCourses: created.event.enabledCourses, invitedGuests: ["Alex Guest", "Jamie Guest", "Sam Guest"], restaurantEmail: "events@restaurant.example" }),
    }));
    assert.equal(updated.event.partyName, "Integration Party Updated");
    assert.equal(updated.event.invitedGuests.length, 3);
    assert.equal(updated.event.restaurantEmail, "events@restaurant.example");

    const pdfBytes = new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF");
    const uploadedMenu = await json(await mf.dispatchFetch(`${origin}/api/menu-document?fileName=test-menu.pdf`, { method: "POST", headers: { origin, cookie, "content-type": "application/pdf" }, body: pdfBytes }));
    const downloadedMenu = await mf.dispatchFetch(`${origin}${uploadedMenu.documentUrl}`, { headers: { cookie } });
    assert.equal(downloadedMenu.status, 200, await downloadedMenu.clone().text());
    assert.equal(downloadedMenu.headers.get("content-type"), "application/pdf");
    assert.deepEqual(new Uint8Array(await downloadedMenu.arrayBuffer()), pdfBytes);

    const focusedEvent = await json(await mf.dispatchFetch(`${origin}/api/events`, {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify({ partyName: "Focused Party", eventDate: "2030-08-10", venueName: "Focused Restaurant", mealType: "lunch", accessCode: "FOCUS10", menuUrl: `${origin}${uploadedMenu.documentUrl}`, enabledCourses: ["main", "dessert"] }),
    }));
    assert.deepEqual(focusedEvent.event.enabledCourses, ["main", "dessert"]);
    assert.equal(focusedEvent.event.mealType, "lunch");
    assert.equal(focusedEvent.event.menus.length, 1);
    const guestMenuDownload = await mf.dispatchFetch(`${origin}${uploadedMenu.documentUrl}`);
    assert.equal(guestMenuDownload.status, 200);

    await json(await mf.dispatchFetch(`${origin}/api/orders`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ eventId: focusedEvent.event.id, guestName: "Taylor Guest", main: "Grilled fish with chips", dessert: "None", dietaryNotes: "None" }),
    }));
    const focusedOrders = await json(await mf.dispatchFetch(`${origin}/api/orders?eventId=${focusedEvent.event.id}&code=FOCUS10`));
    assert.equal(focusedOrders.orders[0].starter, "Not required");
    assert.equal(focusedOrders.orders[0].main, "- Grilled fish with chips");
    assert.equal(focusedOrders.orders[0].dessert, "None");

    const deleted = await json(await mf.dispatchFetch(`${origin}/api/events`, { method: "DELETE", headers: { "content-type": "application/json", origin, cookie }, body: JSON.stringify({ id: focusedEvent.event.id }) }));
    assert.equal(deleted.deleted, true);
    const deletedLookup = await mf.dispatchFetch(`${origin}/api/events?id=${focusedEvent.event.id}`);
    assert.equal(deletedLookup.status, 404);

    const deletedAccount = await json(await mf.dispatchFetch(`${origin}/api/account`, {
      method: "DELETE",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify({ confirmation: "DELETE" }),
    }));
    assert.equal(deletedAccount.deleted, true);
    const currentUser = await json(await mf.dispatchFetch(`${origin}/api/auth`));
    assert.equal(currentUser.user, null);
    const accountEventLookup = await mf.dispatchFetch(`${origin}/api/events?id=${created.event.id}`);
    assert.equal(accountEventLookup.status, 404);
  } finally {
    await mf.dispose();
  }
});
