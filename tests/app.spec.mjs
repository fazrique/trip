// End-to-end checks for the trip app. index.html is served from disk at https://trip.test/ and every
// network call the app makes (sync server, AI, currency, map tiles, geocoder) is mocked, so the suite
// is fast, offline and never touches the real server.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const API = "https://api.test";
const html = fs.readFileSync(path.join(here, "..", "index.html"), "utf8").replace(/https:\/\/[^"']*\b(railway|onrender)\.[^"']*/g, API);
const PNG1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const CODE = "testtrip";

// a fake sync server kept in memory per test
function fakeServer() {
  const s = { version: 0, state: null, loc: { people: {}, meet: null }, inbox: { items: [] }, puts: [] };
  s.route = async (page, extra = {}) => {
    await page.route(/^https:\/\/trip\.test\/(\?[^#]*)?$/, r => r.fulfill({ contentType: "text/html", body: html }));
    await page.route(/api\.test\/t\/[A-Za-z0-9_-]+$/, async r => {
      if (r.request().method() === "PUT") { const b = r.request().postDataJSON(); s.version++; s.state = b.state; return r.fulfill({ json: { version: s.version } }); }
      r.fulfill({ json: { version: s.version, state: s.state } });
    });
    await page.route(/api\.test\/push\/key$/, r => r.fulfill({ json: { key: "BNoKeyNeededInTests" } }));
    await page.route(/api\.test\/t\/[A-Za-z0-9_-]+\/push$/, async r => { const b = r.request().postDataJSON(); s.pushSubs = s.pushSubs || []; if (r.request().method() === "PUT") s.pushSubs.push(b); else s.pushSubs = s.pushSubs.filter(x => x.sub.endpoint !== b.sub.endpoint); r.fulfill({ json: { ok: true, count: s.pushSubs.length + 1 } }); });
    await page.route(/api\.test\/t\/[A-Za-z0-9_-]+\/notify$/, async r => { s.notifies = s.notifies || []; s.notifies.push(r.request().postDataJSON()); r.fulfill({ json: { sent: 2, dropped: 0 } }); });
    await page.route(/api\.test\/t\/[A-Za-z0-9_-]+\/loc$/, async r => {
      if (r.request().method() === "PUT") { const b = r.request().postDataJSON(); s.puts.push(b);
        if (b.lat) s.loc.people[b.name] = { lat: b.lat, lon: b.lon, acc: b.acc || 0, at: Date.now() };
        if (b.stop) delete s.loc.people[b.name];
        if ("meet" in b) s.loc.meet = b.meet ? { ...b.meet, by: b.name, at: Date.now() } : null; }
      r.fulfill({ json: s.loc });
    });
    await page.route(/api\.test\/t\/[A-Za-z0-9_-]+\/inbox$/, async r => {
      if (r.request().method() === "PUT") { const d = r.request().postDataJSON().dismiss || []; s.inbox.items = s.inbox.items.filter(x => !d.includes(x.id)); }
      r.fulfill({ json: s.inbox });
    });
    await page.route(/api\.test\/ai\/ask$/, async r => { const q = JSON.parse(r.request().postData() || "{}").question || ""; r.fulfill({ json: { answer: `Ideas near ${/I'm at ([^,]+)/.exec(q)?.[1] || "here"}: Meiji Shrine (15 min walk, free)` } }); });
    await page.route(/api\.test\/ai\/lens$/, r => { const b = r.request().postDataJSON(); r.fulfill({ json: b.question ? { kind: "menu", title: "Ramen shop menu", english: "Tonkotsu ramen ¥980\nGyoza ¥400", answer: `You asked: ${b.question}. The tonkotsu is the house special.`, prices: [{ item: "Tonkotsu ramen", local: "¥980", home: "≈ RM 29" }] } : { kind: "machine", title: "Ticket machine", english: "Press English, then choose fare", answer: "Top-left button switches to English.", prices: [] } }); });
    await page.route(/api\.test\/ai\/receipt$/, r => r.fulfill({ json: { name: "Ichiran ramen", amount: 1200, currency: "JPY", date: "", note: "", items: [{ name: "Tonkotsu ramen", amount: 700 }, { name: "Gyoza", amount: 300 }, { name: "Beer", amount: 100 }] } }));   // 1100 of items + 100 service
    await page.route(/open\.er-api\.com/, r => r.fulfill({ json: { result: "success", rates: { JPY: 33.5, MYR: 1, USD: 0.21 } } }));
    await page.route(/bigdatacloud/, r => r.fulfill({ json: { city: "Shibuya", countryName: "Japan", countryCode: "JP" } }));
    await page.route(/tile\.openstreetmap\.org/, r => r.fulfill({ contentType: "image/png", body: PNG1 }));
    await page.route(/cdnjs\.cloudflare\.com\/ajax\/libs\/leaflet/, r => {   // offline stand-in for the map library
      const css = r.request().url().endsWith(".css");
      r.fulfill({ contentType: css ? "text/css" : "application/javascript", body: css ? "" : LEAFLET_STUB });
    });
    await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ contentType: "text/css", body: "" }));
    await page.route(/overpass-api\.de/, r => /subway_entrance/.test(r.request().postData() || "") ? r.fulfill({ json: { elements: [   // station exits around Tawaramachi: exit 3 is the one toward Senso-ji
        { type: "node", id: 1, lat: 35.7105, lon: 139.7905, tags: { railway: "subway_entrance", ref: "1" } }, { type: "node", id: 2, lat: 35.7120, lon: 139.7940, tags: { railway: "subway_entrance", ref: "3" } }, { type: "node", id: 3, lat: 35.7100, lon: 139.7890, tags: { railway: "subway_entrance", name: "West" } } ] } })
      : !/railway/.test(r.request().postData() || "") ? r.fulfill({ json: { elements: [   // what's near me: places
      { type: "node", id: 21, lat: 35.6618, lon: 139.7010, tags: { name: "Ichiran Shibuya", amenity: "restaurant", cuisine: "ramen", opening_hours: "24/7" } },
      { type: "way", id: 22, center: { lat: 35.6630, lon: 139.7030 }, tags: { name: "Uobei Sushi", amenity: "restaurant", cuisine: "sushi" } },
      { type: "node", id: 23, lat: 35.6600, lon: 139.6990, tags: { amenity: "fast_food", brand: "Yoshinoya" } } ] } }) : r.fulfill({ json: { elements: [
      { type: "node", id: 1, lat: 35.6580, lon: 139.7016, tags: { name: "Shibuya", railway: "station", station: "subway" } },
      { type: "node", id: 2, lat: 35.6582, lon: 139.7018, tags: { name: "Shibuya", public_transport: "stop_position", train: "yes" } },
      { type: "node", id: 3, lat: 35.6610, lon: 139.7005, tags: { name: "Shibuya Sta. (bus)", highway: "bus_stop", route_ref: "51;72" } },
      // 13 more bus stops right next door + a JR station 1.2 km out: the station must still make the list (the old code cut to the 12 nearest)
      ...Array.from({ length: 13 }, (_, i) => ({ type: "node", id: 100 + i, lat: 35.6612 + 0.0003 * (i + 1), lon: 139.7005, tags: { name: `Dogenzaka ${i + 1}`, highway: "bus_stop" } })),
      { type: "node", id: 4, lat: 35.6720, lon: 139.7005, tags: { name: "Harajuku", railway: "station", train: "yes" } },
      { type: "relation", id: 10, tags: { type: "route", route: "subway", ref: "G", name: "Ginza Line", colour: "#f39700" }, members: [{ type: "node", ref: 1 }] },
      { type: "relation", id: 11, tags: { type: "route", route: "train", ref: "JY", name: "Yamanote Line", colour: "#9acd32" }, members: [{ type: "node", ref: 2 }] } ] } }));
    await page.route(/nominatim\.openstreetmap\.org/, r => { const q = decodeURIComponent(new URL(r.request().url()).searchParams.get("q") || ""); r.fulfill({ json: /nowhere/i.test(q) ? [] : [{ lat: "35.7148", lon: "139.7967", display_name: "Senso-ji, Asakusa, Tokyo" }] }); });
    await page.route(/routing\.openstreetmap\.de/, r => r.fulfill({ json: { code: "Ok", routes: [{ duration: 3900, distance: 5200, geometry: { type: "LineString", coordinates: [[139.7005, 35.6612], [139.72, 35.68], [139.7967, 35.7148]] },
      legs: [{ steps: [{ maneuver: { type: "depart" }, name: "Koen-dori", distance: 300 }, { maneuver: { type: "turn", modifier: "left" }, name: "Meiji-dori", distance: 1200 }, { maneuver: { type: "turn", modifier: "slight right" }, name: "", distance: 3700 }, { maneuver: { type: "arrive" }, name: "", distance: 0 }] }] }] } }));
    await page.route(/api\.transitous\.org/, r => { const u = new URL(r.request().url());
      if (u.pathname.endsWith("/reverse-geocode")) return r.fulfill({ json: (u.searchParams.get("place") || "").startsWith("35.658") ? [{ id: "jp-rail_Shibuya", name: "Shibuya", lat: 35.6581, lon: 139.7016, type: "STOP" }, { id: "jp-bus_0636", name: "Shibuya-ekimae", lat: 35.6583, lon: 139.7019, type: "STOP" }, { id: "jp-far", name: "Far", lat: 35.70, lon: 139.70, type: "STOP" }] : [] });
      if (u.pathname.endsWith("/stoptimes")) { const id = u.searchParams.get("stopId"), at = m => new Date(Date.now() + m * 60000).toISOString(); const dep = (m, mode, line, head, extra = {}) => ({ place: { departure: at(m), scheduledDeparture: at(m) }, mode, displayName: line, headsign: head, routeColor: "fa2d18", tripId: `${line}-${m}`, ...extra });
        return r.fulfill({ json: { stopTimes: id === "jp-rail_Shibuya" ? [dep(3, "SUBWAY", "G", "Asakusa", { realTime: true }), dep(-5, "SUBWAY", "G", "Gone"), dep(9, "RAIL", "JY", "Shinjuku"), dep(14, "SUBWAY", "G", "Asakusa", { cancelled: true }), dep(21, "SUBWAY", "Z", "Oshiage")] : id === "jp-bus_0636" ? [dep(2, "BUS", "都01", "Shimbashi")] : [] } }); }
      const empty = (u.searchParams.get("fromPlace") || "").startsWith("3.1"); r.fulfill({ json: { itineraries: empty ? [] : [
      { duration: 3300, startTime: "2026-12-29T03:22:00Z", endTime: "2026-12-29T04:17:00Z", transfers: 0, legs: [
        { mode: "WALK", duration: 540, distance: 600, from: { name: "START" }, to: { name: "Shibuya" }, startTime: "2026-12-29T03:22:00Z", endTime: "2026-12-29T03:31:00Z", legGeometry: { points: "_zocgT_hrrgrA~p@vcA", precision: 7 } },
        { mode: "SUBWAY", duration: 1920, from: { name: "Shibuya" }, to: { name: "Tawaramachi", lat: 35.7110, lon: 139.7915 }, startTime: "2026-12-29T03:31:00Z", endTime: "2026-12-29T04:03:00Z", routeShortName: "G", routeLongName: "Ginza Line", headsign: "Asakusa", routeColor: "ff9500", routeTextColor: "000000", agencyName: "Tokyo Metro", legGeometry: { points: "_zocgT_hrrgrA~p@vcAosE_{Tg}Gol", precision: 7 } },
        { mode: "WALK", duration: 840, distance: 900, from: { name: "Tawaramachi" }, to: { name: "END" }, startTime: "2026-12-29T04:03:00Z", endTime: "2026-12-29T04:17:00Z", legGeometry: { points: "_zocgT_hrrgrA~p@vcA", precision: 7 } } ] },
      { duration: 3900, startTime: "2026-12-29T03:25:00Z", endTime: "2026-12-29T04:30:00Z", transfers: 1, legs: [ { mode: "WALK", duration: 300, from: { name: "START" }, to: { name: "Shibuya" }, startTime: "2026-12-29T03:25:00Z", endTime: "2026-12-29T03:30:00Z", legGeometry: { points: "", precision: 7 } }, { mode: "RAIL", duration: 1500, from: { name: "Shibuya" }, to: { name: "Ueno" }, startTime: "2026-12-29T03:30:00Z", endTime: "2026-12-29T03:55:00Z", routeShortName: "JY", routeColor: "9acd32", legGeometry: { points: "", precision: 7 } }, { mode: "BUS", duration: 1200, from: { name: "Ueno" }, to: { name: "END" }, startTime: "2026-12-29T04:10:00Z", endTime: "2026-12-29T04:30:00Z", routeShortName: "S1", routeColor: "cc0000", legGeometry: { points: "", precision: 7 } } ] } ] } }); });
    for (const [re, body] of Object.entries(extra)) await page.route(new RegExp(re), r => r.fulfill({ json: body }));
  };
  return s;
}
// just enough of Leaflet's API for the app's map code to run
const LEAFLET_STUB = `window.L = { map: (id) => { const m = { id, setView: () => m, getZoom: () => 15, fitBounds: () => m, on: () => m, invalidateSize: () => m }; return m; },
  tileLayer: () => ({ addTo: () => {} }), layerGroup: () => { const g = { addTo: (m) => { g.id = m.id; return g; }, clearLayers: () => { if (g.id) document.querySelectorAll("#" + g.id + " .trail-line, #" + g.id + " .pin").forEach(e => e.remove()); }, addLayer: (l) => { if (l.el && g.id) document.querySelector("#" + g.id).appendChild(l.el); } }; return g; },
  marker: (ll, o) => { const el = document.createElement("div"); el.innerHTML = o.icon.html; document.querySelector("#whereMap").appendChild(el); return { el: el.firstChild || el }; }, divIcon: o => o,
  polyline: (pts, o) => { const el = document.createElement("div"); el.className = "trail-line"; el.dataset.n = pts.length; el.dataset.color = (o && o.color) || ""; document.querySelector("#whereMap").appendChild(el); return { el }; } };`;

async function open(page, s, { me = "Zac", people = ["Zac", "Aina"] } = {}) {
  await s.route(page);
  await page.goto("https://trip.test/#" + CODE);
  await page.evaluate(m => localStorage.setItem("me", m), me);
  await page.reload();
  if (await page.locator("#onb").isVisible()) await page.click("#onbGo");                      // welcome screen on a blank first open
  await page.click("[data-t=people]");
  for (const p of people) { await page.fill("#pName", p); await page.click("#pAdd"); }
}

test("tabs render and people can be added", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  for (const t of ["plan", "money", "pack", "gps", "tools", "ask", "people"]) { await page.click(`[data-t=${t}]`); await expect(page.locator(`#tab-${t}`)).toBeVisible(); }
  await expect(page.locator("#people .chip")).toHaveCount(2);
  await expect(page.locator("#meHint")).toContainText("You're Zac");
});

test("stops: add via form, inline add on a day, delete", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=plan]");
  await page.fill("#sName", "Shibuya Sky"); await page.fill("#sTime", "14:30"); await page.click("#sAdd");
  await expect(page.locator("#plan .stop")).toHaveCount(1);
  await expect(page.locator("#plan .stop")).toContainText("Shibuya Sky");
  await page.click("[data-addday]"); await page.fill("#iName", "Ramen"); await page.press("#iName", "Enter");
  await expect(page.locator("#plan .stop:not(.bkline)")).toHaveCount(2);
  await expect(page.locator("#iName")).toHaveValue("");                                   // draft cleared, form stays open
  page.once("dialog", d => d.accept());
  await page.locator("[data-sdel]").first().click();
  await expect(page.locator("#plan .stop:not(.bkline)")).toHaveCount(1);
});

test("money: equal split, who-chips and balances", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=money]");
  await page.fill("#eName", "Dinner"); await page.fill("#ePrice", "100"); await page.click("#eAdd");
  await expect(page.locator("#expenses .exp")).toHaveCount(1);
  await expect(page.locator("#balances")).toContainText("Zac");
  await expect(page.locator("#balances")).toContainText("gets back RM 50.00");
  await expect(page.locator("#balances")).toContainText("owes RM 50.00");
});

test("money: split by item with uneven shares", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=money]");
  await page.fill("#eName", "Lunch"); await page.fill("#ePrice", "90"); await page.click("#eSplit");
  await expect(page.locator("#eShares")).toBeVisible();
  await page.fill('#eShares input[data-sh="Aina"]', "60");
  await page.click("#eAdd");
  await expect(page.locator("#expenses .exp").first()).toContainText("Aina 60.00");
  await expect(page.locator("#balances")).toContainText("gets back RM 60.00");                 // Zac paid 90, owes himself 30
});

test("money: receipt photo fills the form in local currency", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=money]");
  await page.setInputFiles("#rcpImg", { name: "r.png", mimeType: "image/png", buffer: PNG1 });
  await expect(page.locator("#eName")).toHaveValue("Ichiran ramen", { timeout: 10000 });
  await expect(page.locator("#ePrice")).toHaveValue("1200");
  await expect(page.locator("#eCur")).toHaveText("JPY");
});

test("pack: add, tick by swipe, filter", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=pack]");
  await page.fill("#kName", "Passport"); await page.click("#kAdd");
  await expect(page.locator("#pack label")).toHaveCount(1);
  const box = await page.locator("#pack label").boundingBox();
  await page.mouse.move(box.x + 20, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + box.height / 2, { steps: 8 }); await page.mouse.up();   // swipe right = done
  await expect(page.locator("#pack label.done")).toHaveCount(1);
});

test("where's everyone: share spot, meet point, list distances", async ({ page }) => {
  const s = fakeServer(); s.loc.people.Aina = { lat: 35.6612, lon: 139.704, acc: 8, at: Date.now() - 180000 };
  await open(page, s);
  await page.click("[data-t=gps]");                                                                   // map opens by itself
  await expect(page.locator("#whereList")).toContainText("Aina");
  await page.click("#whereShare");
  await expect(page.locator("#whereStatus")).toHaveText("sharing live");
  await expect.poll(() => s.puts.some(p => p.name === "Zac" && p.lat)).toBe(true);
  await expect(page.locator("#whereList")).toContainText("m away");
  page.once("dialog", d => d.accept("Hachiko"));
  await page.click("#whereMeet");
  await expect(page.locator("#whereList")).toContainText("Meet: Hachiko");
  await expect(page.locator("#whereMap .pin.meet")).toHaveCount(1);
  await page.click("#whereMeetClear");
  await expect(page.locator("#whereList")).not.toContainText("Meet:");
  await page.click("#whereShare");
  await expect.poll(() => s.puts.some(p => p.stop)).toBe(true);
});

test("bookings: email inbox tray → Add sets dates, Ignore dismisses", async ({ page }) => {
  const s = fakeServer();
  s.inbox.items = [
    { id: "a", type: "flight", title: "AirAsia X D7 522 KUL → HND", ref: "ABC123", start: "2027-03-12T23:30", end: "2027-03-13T07:10", mail: { subject: "Your booking", by: "Zac" } },
    { id: "b", type: "hotel", title: "APA Hotel Shinjuku", start: "2027-03-13", end: "2027-03-16", mail: { subject: "Agoda", by: "Aina" } }];
  await open(page, s);
  await page.click("[data-t=plan]");
  await expect(page.locator("#bkInbox")).toContainText("Found in email (2)");
  await page.click('[data-inadd="a"]');
  await expect(page.locator("#bkList")).toContainText("AirAsia X");
  await expect(page.locator("#from")).toHaveValue("2027-03-12");
  await page.click('[data-inign="b"]');
  await expect(page.locator("#bkInbox")).toBeHidden();
  await expect(page.locator("#plan .bkline")).toHaveCount(1);                                   // flight shows on its day
});

test("currency: GPS abroad switches trip + entry currency, undo works", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=gps]"); await page.click("#nearGo");
  await expect(page.locator("#toast")).toContainText("prices now in JPY");
  await expect(page.locator("#curSel")).toHaveValue("JPY");
  await page.click("#undoBtn");
  await expect(page.locator("#curSel")).toHaveValue("");
});

test("sync: state round-trips through the server and a newer version is pulled", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await expect.poll(() => s.state && s.state.people.length).toBe(2);
  s.version += 5; s.state = { ...s.state, name: "Tokyo 🇯🇵", stops: [{ day: "Day 1", time: "09:00", name: "Tsukiji", votes: [] }] };
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator("#name")).toHaveValue("Tokyo 🇯🇵", { timeout: 15000 });
  await page.click("[data-t=plan]");
  await expect(page.locator("#plan .stop")).toContainText("Tsukiji");
});

test("onboarding: welcome on first open, then never again", async ({ page }) => {
  const s = fakeServer(); await s.route(page);
  await page.goto("https://trip.test/#" + CODE);
  await expect(page.locator("#onb")).toBeVisible();
  await expect(page.locator("#onb")).toContainText("Share the link");
  await page.click("#onbGo");
  await expect(page.locator("#onb")).toBeHidden();
  await expect(page.locator("#tab-people")).toBeVisible();
  await page.reload();
  await expect(page.locator("#onb")).toBeHidden();
});

test("onboarding: a friend opening a shared link is asked who they are", async ({ page }) => {
  const s = fakeServer(); s.version = 3; s.state = { name: "Tokyo", from: "", to: "", cur: "", days: 1, people: ["Zac", "Aina"], stops: [], expenses: [], pack: [], ai: null, budget: [], log: [], bookings: [] };
  await s.route(page);
  await page.goto("https://trip.test/#" + CODE);
  await expect(page.locator("#whoSheet")).toHaveClass(/open/, { timeout: 10000 });
  await expect(page.locator("#whoChips .chip")).toHaveCount(2);
  await page.fill("#whoNew", "Auzan"); await page.click("#whoAdd");
  await expect(page.locator("#whoSheet")).not.toHaveClass(/open/);
  await page.click("[data-t=people]");
  await expect(page.locator("#people .chip.me")).toContainText("Auzan (you)");
  await expect.poll(() => s.state.people.length).toBe(3);                                      // joined → synced to the group
});

test("fun money: typed steps → treat budget → logs an expense", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=gps]");
  await expect(page.locator("#walkBody")).toContainText("0 km");
  await page.fill("#walkSteps", "11200"); await page.click("#walkSet");
  await expect(page.locator("#walkBody")).toContainText("8.4 km");
  await expect(page.locator("#walkBody")).toContainText("RM 25.20");                              // 8.4 km × RM 3
  await page.click("#walkTreat");
  await expect(page.locator("#eName")).toHaveValue(/Treat/);
  await expect(page.locator("#ePrice")).toHaveValue("25.20");
  await page.click("#eAdd");
  await expect(page.locator("#expenses")).toContainText("Treat");
});

test("fun money: walk distance accumulates from location pings while sharing", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await page.evaluate(() => { window.__walkPollMs = 400; });                                      // poll fast in tests
  await page.click("[data-t=gps]"); await page.click("#whereShare");
  await expect(page.locator("#whereStatus")).toHaveText("sharing live");
  await context.setGeolocation({ latitude: 35.6620, longitude: 139.7005 });                      // ~280 m north
  await page.waitForTimeout(1500);
  await context.setGeolocation({ latitude: 35.6645, longitude: 139.7005 });                      // another ~280 m
  await page.waitForTimeout(1500);
  await page.click("[data-t=gps]");
  await expect(page.locator("#walkBody")).toContainText(/0\.[4-7] km/);
});

test("haggle: fixed-price country vs bargaining country", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=money]"); await page.selectOption("#curSel", "JPY");
  await page.click("[data-t=tools]");
  await page.fill("#hagPrice", "3000"); await page.fill("#hagItem", "yukata"); await page.click("#hagGo");
  await expect(page.locator("#hagOut")).toContainText("Fixed prices");
  await page.click("[data-t=money]"); await page.selectOption("#curSel", "THB"); await page.click("[data-t=tools]");
  await page.fill("#hagPrice", "1000"); await page.click("#hagGo");
  await expect(page.locator("#hagOut")).toContainText("Haggling is normal");
  await expect(page.locator("#hagOut")).toContainText("฿500");                                     // open at 50%
  await expect(page.locator("#hagOut")).toContainText("฿700");                                     // aim for 70%
  await expect(page.locator("#hagAi")).toBeVisible();
});

test("phrasebook: picks language from currency, shows big, switches language", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=money]"); await page.selectOption("#curSel", "JPY");
  await page.click("[data-t=tools]");
  await expect(page.locator("#phrLangs .chip.on")).toContainText("Japanese");
  await expect(page.locator("#phrList")).toContainText("ありがとうございます");
  await page.locator("#phrList .ph", { hasText: "Is this halal?" }).click();
  await expect(page.locator("#big")).toBeVisible();
  await expect(page.locator("#bigNat")).toHaveText("これはハラルですか？");
  await expect(page.locator("#bigRom")).toContainText("hararu");
  await page.locator("#big .en").click();
  await expect(page.locator("#big")).toBeHidden();
  await page.locator("#phrLangs .chip", { hasText: "Thai" }).click();
  await expect(page.locator("#phrList")).toContainText("ขอบคุณ");
  await expect(page.locator("#flag")).toHaveText("🇯🇵");
});

test("empty states: friendly cards with working actions", async ({ page }) => {
  const s = fakeServer(); await open(page, s, { me: "", people: [] });
  await page.click("[data-t=money]");
  await expect(page.locator("#expenses .empty")).toContainText("No expenses yet");
  await expect(page.locator("#balances .empty")).toContainText("Nothing to balance");
  await page.click("#balances [data-act=people]");                                                  // jumps to People tab
  await expect(page.locator("#tab-people")).toBeVisible();
  await expect(page.locator("#people .empty")).toContainText("Who's coming?");
  await page.click("[data-t=pack]");
  await expect(page.locator("#pack .empty")).toContainText("Nothing packed yet");
  await page.click("#pack [data-act=starter]");                                                     // fills the usual list
  await expect(page.locator("#pack label").first()).toBeVisible();
  await page.click("[data-t=plan]");
  await expect(page.locator("#plan .empty")).toContainText(/Nothing planned|Where are you going/);
  await page.click("#plan [data-act=ai]");
  await expect(page.locator("#aiBrief")).toBeFocused();
});

test("pull to refresh: drag down from the top syncs and toasts", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  const drag = (y0, y1) => page.evaluate(([a, b]) => { const mk = (y) => new Touch({ identifier: 1, target: document.body, clientX: 180, clientY: y }); const ev = (t, y) => document.body.dispatchEvent(new TouchEvent(t, { bubbles: true, cancelable: true, touches: t === "touchend" ? [] : [mk(y)], changedTouches: [mk(y)] })); ev("touchstart", a); for (let y = a; y <= b; y += 20) ev("touchmove", y); ev("touchend", b); }, [y0, y1]);
  // short drag: nothing happens
  await drag(100, 150);
  await expect(page.locator("#ptr")).not.toHaveClass(/show/);
  // server has newer state → a full pull picks it up
  s.version = 5; s.state = { ...s.state, people: ["Zac", "Aina", "Tasya"] };
  await drag(100, 320);
  await expect(page.locator(".toast")).toContainText("Updated from the group");
  await expect(page.locator("#people")).toContainText("Tasya");
  // again with nothing new
  await drag(100, 320);
  await expect(page.locator(".toast")).toContainText("Up to date");
});

test("breadcrumb trail: fixes while sharing become today's route, drawn on the map", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await page.evaluate(() => { window.__walkPollMs = 400; });
  await page.click("[data-t=gps]");
  await expect(page.locator("#trailBody")).toContainText("No route yet today");
  await expect(page.locator("#trailShow")).toBeDisabled();
  await page.click("#whereShare");
  await expect(page.locator("#whereStatus")).toHaveText("sharing live");
  await context.setGeolocation({ latitude: 35.6612, longitude: 139.7005 }); await page.waitForTimeout(700);
  await context.setGeolocation({ latitude: 35.6630, longitude: 139.7005 }); await page.waitForTimeout(700);
  await context.setGeolocation({ latitude: 35.6648, longitude: 139.7020 }); await page.waitForTimeout(700);
  await expect(page.locator("#trailBody")).toContainText(/0\.[5-9] km|1\.0 km/);
  await expect(page.locator("#trailBody")).toContainText("points");
  await page.click("#trailShow");
  await expect(page.locator("#whereMap .trail-line")).toHaveAttribute("data-n", /^[3-4]$/);
  await expect(page.locator("#trailShow")).toHaveText("Hide route");
  await page.reload(); await page.click("[data-t=gps]");                                        // survives reload
  await expect(page.locator("#trailBody")).toContainText("points");
});

test("undo: removing a stop, a person or today's route shows an Undo toast that restores it", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  page.on("dialog", d => d.dismiss());                                                          // no confirm() dialogs any more — a dismissed one would make the steps below fail
  await page.click("[data-t=plan]");
  await page.fill("#sName", "Shibuya Sky"); await page.click("#sAdd");
  await page.locator("[data-sdel]").first().click();
  await expect(page.locator("#plan .stop:not(.bkline)")).toHaveCount(0);
  await expect(page.locator("#toast")).toContainText("Shibuya Sky removed");
  await page.click("#undoBtn");
  await expect(page.locator("#plan .stop:not(.bkline)")).toHaveCount(1);
  await page.click("[data-t=people]");
  await page.locator("#people .chip .x").last().click();
  await expect(page.locator("#people .chip")).toHaveCount(1);
  await page.click("#undoBtn");
  await expect(page.locator("#people .chip")).toHaveCount(2);
  const today = new Date().toISOString().slice(0, 10);
  await page.evaluate(k => localStorage.setItem("trail", JSON.stringify({ [k]: [[35.66, 139.70, Date.now() - 60000], [35.665, 139.70, Date.now()]] })), today);
  await page.reload(); await page.click("[data-t=gps]");
  await expect(page.locator("#trailBody")).toContainText("points");
  await page.click("#trailClear");
  await expect(page.locator("#trailBody")).toContainText("No route yet today");
  await page.click("#undoBtn");
  await expect(page.locator("#trailBody")).toContainText("points");
});

test("get around: nearest stations merge platforms and show their lines; Walk routes in-app", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await context.grantPermissions(["geolocation"], { origin: "https://trip.test" }); await context.setGeolocation({ latitude: 35.6612, longitude: 139.7005 });
  await page.click("[data-t=gps]");
  await page.click("#transitGo");
  await expect(page.locator("#transitBody .st-line")).toHaveCount(7);                             // Shibuya (station + stop position merged), Harajuku, and the nearest bus stops
  const sta = page.locator("#transitBody .st-line").filter({ hasText: "🚇" }), bus = page.locator("#transitBody .st-line").filter({ hasText: "Shibuya Sta. (bus)" });
  await expect(sta).toContainText("Shibuya"); await expect(sta).toContainText("min walk");
  await expect(sta.locator(".ln")).toHaveCount(2);                                                 // Ginza + Yamanote, from both merged nodes
  await expect(sta.locator(".ln")).toContainText(["G", "JY"]);
  await expect(bus.locator(".ln")).toHaveCount(2);                                                 // 51 and 72 from route_ref
  await sta.locator("a[data-rt]").click();                                                               // Walk to the station → in-app walking route, not Maps
  await expect(page.locator("#rtBody")).toBeVisible();
  await expect(page.locator("#rtSum")).toContainText("1 h 5 min"); await expect(page.locator("#rtSum")).toContainText("5.2 km");
  await expect(page.locator("#rtSteps .rt-step")).toHaveCount(4);
  await expect(page.locator("#rtSteps")).toContainText("Turn left onto Meiji-dori");
  await expect(page.locator("#rtMap .trail-line")).toHaveCount(1);
  await expect(page.locator("#rtMaps")).toHaveAttribute("href", /travelmode=walking/);
});

test("in-app transit: itineraries with lines and times, tap to switch, empty area falls back to Maps", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await context.grantPermissions(["geolocation"], { origin: "https://trip.test" }); await context.setGeolocation({ latitude: 35.6612, longitude: 139.7005 });
  await page.click("[data-t=gps]");
  await page.click("#rtModes [data-m=transit]");
  await page.fill("#transitTo", "Senso-ji"); await page.click("#transitDir");
  await expect(page.locator("#rtSum")).toContainText("55 min"); await expect(page.locator("#rtSum")).toContainText("no transfers");
  await expect(page.locator("#rtSum .rt-it")).toHaveCount(2);
  await expect(page.locator("#rtSteps .rt-leg:not(#rtExit)")).toHaveCount(3);
  await expect(page.locator("#rtSteps")).toContainText("→ Asakusa"); await expect(page.locator("#rtSteps")).toContainText("Tokyo Metro");
  await expect(page.locator("#rtMap .trail-line")).toHaveCount(3);
  await expect(page.locator("#rtMap .trail-line").nth(1)).toHaveAttribute("data-color", "#ff9500");
  await page.locator("#rtSum .rt-it").nth(1).click();                                              // second itinerary: 1 transfer, JY + bus
  await expect(page.locator("#rtSum")).toContainText("1 transfer"); await expect(page.locator("#rtSteps")).toContainText("S1");
  await expect(page.locator("#rtMaps")).toHaveAttribute("href", /travelmode=transit/);
  await context.setGeolocation({ latitude: 3.139, longitude: 101.6869 });                            // KL: no open timetable data → honest fallback
  await page.fill("#transitTo", "KLCC"); await page.click("#transitDir");
  await expect(page.locator("#rtSum")).toContainText("No timetable here yet");
  await page.fill("#transitTo", "nowhere at all"); await page.click("#transitDir");
  await expect(page.locator("#rtSum")).toContainText("Couldn't find");
});

test("glance mode: big screen shows next stop, group and spend; ?glance opens it on load", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  await page.evaluate(d => localStorage.setItem("placeChk", d), today);                            // the once-a-day GPS country check would flip prices to JPY mid-test
  await page.fill("#from", today); await page.locator("#from").dispatchEvent("change");
  await page.click("[data-t=plan]"); await page.fill("#sName", "Teamlab"); await page.fill("#sTime", "23:59"); await page.click("#sAdd");
  await page.click("[data-t=money]"); if (await page.locator("#eCur").isVisible() && await page.locator("#eCur").textContent() !== "RM") await page.click("#eCur");   // GPS mock says Japan → entry currency flipped to JPY; type RM here
  await page.fill("#eName", "Ramen"); await page.fill("#ePrice", "60"); await page.click("#eAdd");
  await page.click("[data-t=tools]"); await page.click("#glanceOn");
  await expect(page.locator("#glance")).toBeVisible();
  await expect(page.locator("#glTime")).toHaveText(/^\d\d:\d\d$/);
  await expect(page.locator("#glNext")).toContainText("Teamlab");
  await expect(page.locator("#glSpent")).toContainText("RM 60.00 today");
  await expect(page.locator("#glGroup")).toContainText(/sharing/);
  expect(page.url()).toContain("glance=1");
  await page.click("#glance");
  await expect(page.locator("#glance")).toBeHidden(); expect(page.url()).not.toContain("glance");
  await page.goto("https://trip.test/?glance=1#" + CODE);
  await expect(page.locator("#glance")).toBeVisible();
  await expect(page.locator("#glNext")).toContainText("Teamlab");
});

test("settle up: Mark paid records the transfer, balances go square, spend total unchanged, undo restores", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=money]");
  await page.fill("#eName", "Dinner"); await page.fill("#ePrice", "100"); await page.click("#eAdd");         // Zac paid, Aina owes 50
  await expect(page.locator("#settle .settle")).toHaveCount(1); await expect(page.locator("#settle")).toContainText("Aina → Zac");
  await page.click("#settle [data-paid]");
  await expect(page.locator("#settle")).toContainText("All square");
  await expect(page.locator("#expenses .exp.settled")).toContainText("Aina paid Zac");
  await expect(page.locator("#expenses .exp.settled")).toContainText("RM 50.00");
  await expect(page.locator("#expenses")).toContainText("Total");
  await expect(page.locator("#expenses .bal").first()).toContainText("RM 100.00");                              // the transfer is not spending
  await expect(page.locator("#balances")).not.toContainText("owes");
  await expect(page.locator("#toast")).toContainText("marked paid"); await page.click("#toast button");       // undo
  await expect(page.locator("#expenses .exp.settled")).toHaveCount(0);
  await expect(page.locator("#settle .settle")).toHaveCount(1);
});

test("receipt items: tick who had what, service charge split in ratio, shares land on the expense", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=money]");
  await page.setInputFiles("#rcpImg", { name: "r.png", mimeType: "image/png", buffer: PNG1 });
  await expect(page.locator("#rcpItems")).toBeVisible({ timeout: 10000 });
  await expect(page.locator("#rcpItems .rit")).toHaveCount(3);
  await expect(page.locator("#rcpItems")).toContainText("Tax / service (¥100)");
  await page.locator('.rit:has-text("Tonkotsu") [data-w="Zac"]').click();                                       // ramen 700 → Zac
  await page.locator('.rit:has-text("Beer") [data-w="Aina"]').click();                                          // beer 100 → Aina; gyoza 300 shared
  await page.click("#rcpApply");
  await expect(page.locator("#eShares")).toBeVisible();
  await expect(page.locator('#eShares input[data-sh="Zac"]')).toHaveValue("927");                              // (700+150) × 1200/1100, whole yen
  await expect(page.locator('#eShares input[data-sh="Aina"]')).toHaveValue("");                                // the last person takes the remainder
  await expect(page.locator("#rcpStatus")).toContainText("Split by 3 items across 2 people");
  await page.click("#eAdd");
  await expect(page.locator("#expenses .exp").first()).toContainText("Ichiran ramen");
  await expect(page.locator("#expenses .exp").first()).toContainText("Zac 27.67");                             // 927 ¥ at 33.5
  await expect(page.locator("#expenses .exp").first()).toContainText("Aina 8.15");                             // 273 ¥ — adds up to 1200
});

test("get around: stations carry a type, chips filter by metro / bus", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await context.grantPermissions(["geolocation"], { origin: "https://trip.test" }); await context.setGeolocation({ latitude: 35.6612, longitude: 139.7005 });
  await page.click("[data-t=gps]"); await page.click("#transitGo");
  await expect(page.locator("#stTypes .chip")).toHaveCount(4);                                                  // All · Metro 1 · Train 1 · Bus 14
  await expect(page.locator("#stTypes")).toContainText("Metro"); await expect(page.locator("#stTypes")).toContainText("Train"); await expect(page.locator("#stTypes")).toContainText("Bus");
  await expect(page.locator('#transitBody .st-line[data-mode="metro"]')).toContainText("Metro ·");
  await expect(page.locator('#transitBody .st-line[data-mode="train"]')).toContainText("Harajuku");               // 1.2 km away, behind 14 bus stops, still shown in All
  await page.click('#stTypes [data-st="train"]');
  await expect(page.locator("#transitBody .st-line")).toHaveCount(1);
  await expect(page.locator("#transitBody .st-line")).toContainText("Train · 1.2 km");
  await page.click('#stTypes [data-st="bus"]');
  await expect(page.locator("#transitBody .st-line")).toHaveCount(8);                                            // capped at 8 per type
  await expect(page.locator("#transitBody .st-line").first()).toContainText("Shibuya Sta. (bus)");            // nearest bus stop first
  await page.click('#stTypes [data-st="all"]');
  await expect(page.locator("#transitBody .st-line")).toHaveCount(7);
  await page.locator("#transitBody .st-line").first().locator("a[data-rt]").click();                          // a route is open too
  await expect(page.locator("#rtBody")).toBeVisible();
  await expect(page.locator("#transitClose")).toBeVisible(); await page.click("#transitClose");               // ✕ clears the stations and the route together
  await expect(page.locator("#transitBody .st-line")).toHaveCount(0); await expect(page.locator("#stTypes")).toHaveCount(0);
  await expect(page.locator("#transitBody")).toContainText("Nearest train, metro"); await expect(page.locator("#rtBody")).toBeHidden();
  await expect(page.locator("#transitClose")).toBeHidden(); await expect(page.locator("#transitGo")).toHaveText("Stations near me");
  await page.click("#transitGo"); await expect(page.locator("#stTypes .chip")).toHaveCount(4);                 // and it works again after
});

test("get around: Next shows the coming departures at a stop, its own kind only, with a live tag", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await context.grantPermissions(["geolocation"], { origin: "https://trip.test" }); await context.setGeolocation({ latitude: 35.6612, longitude: 139.7005 });
  await page.click("[data-t=gps]"); await page.click("#transitGo");
  const metro = page.locator('#transitBody .st-line[data-mode="metro"]'); await expect(metro).toContainText("Shibuya");
  await metro.locator("a[data-dep]").click();
  const deps = page.locator("#transitBody .deps .dep"); await expect(deps).toHaveCount(3);                     // past one and the cancelled one dropped
  await expect(deps.nth(0)).toContainText("Asakusa"); await expect(deps.nth(0)).toContainText("3 min"); await expect(deps.nth(0)).toContainText("LIVE");
  await expect(deps.nth(1)).toContainText("Shinjuku"); await expect(deps.nth(1)).toContainText("9 min");
  await expect(deps.nth(2)).toContainText("Oshiage");
  await expect(page.locator("#transitBody .deps")).not.toContainText("Shimbashi");                              // the bus outside a metro station stays out
  await expect(page.locator("#transitBody .deps")).toContainText("As of");
  await expect(metro.locator("a[data-dep]")).toHaveText("Hide");
  await page.click('#stTypes [data-st="bus"]'); await expect(page.locator("#transitBody .deps")).toHaveCount(0); // panel belongs to its row
  await page.click('#stTypes [data-st="all"]'); await expect(page.locator("#transitBody .deps .dep")).toHaveCount(3);
  await metro.locator("a[data-dep]").click(); await expect(page.locator("#transitBody .deps")).toHaveCount(0);  // Hide closes it
  await page.locator('#transitBody .st-line[data-mode="train"] a[data-dep]').click();                         // Harajuku: not in the timetable mock
  await expect(page.locator("#transitBody .deps")).toContainText("isn't in the open timetable");
});

test("point & ask: a photo of a menu is read into the Ask log, question first, prices in RM, follow-up chips", async ({ page }) => {
  const s = fakeServer(); await open(page, s);
  await page.click("[data-t=ask]");
  await expect(page.locator("#lensBtn")).toBeVisible();
  await page.fill("#askQ", "what is good here");
  await page.setInputFiles("#lensImg", { name: "m.png", mimeType: "image/png", buffer: PNG1 });
  await expect(page.locator("#askLog .msg.u").last()).toContainText("📷 Photo: what is good here");
  const a = page.locator("#askLog .msg.a").last();
  await expect(a).toContainText("Ramen shop menu", { timeout: 10000 }); await expect(a).toContainText("You asked: what is good here");
  await expect(a).toContainText("Tonkotsu ramen — ¥980 (≈ RM 29)");
  await expect(page.locator("#askQ")).toHaveValue("");                                                        // the question went with the photo
  await expect(page.locator("#askSugg .chip").first()).toContainText("Which dish should I pick?");            // menu follow-ups
  await page.setInputFiles("#lensImg", { name: "t.png", mimeType: "image/png", buffer: PNG1 });              // no question: still reads it
  await expect(page.locator("#askLog .msg.a").last()).toContainText("Top-left button switches to English", { timeout: 10000 });
  await expect(page.locator("#askSugg .chip").first()).toContainText("Which button do I press?");
  await page.reload(); await page.click("[data-t=ask]");
  await expect(page.locator("#askLog")).toContainText("Ramen shop menu");                                    // kept in the Ask history
});

test("which car: the group's own boarding tips on transit legs, saved to the trip and kept on this phone", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await context.grantPermissions(["geolocation"], { origin: "https://trip.test" }); await context.setGeolocation({ latitude: 35.6612, longitude: 139.7005 });
  await page.click("[data-t=gps]"); await page.click("#rtModes [data-m=transit]");
  await page.fill("#transitTo", "Senso-ji"); await page.click("#transitDir");
  await expect(page.locator("#rtSteps .rt-leg:not(#rtExit)")).toHaveCount(3);
  const tip = page.locator("#rtSteps .car-tip"); await expect(tip).toHaveCount(1);                           // only the train leg, not the walks
  await expect(tip).toContainText("Which car?");
  await tip.locator("a").click();
  await expect(page.locator("#rtSteps .car-form")).toContainText("G → get off at Tawaramachi");
  await page.locator("#rtSteps .car-form [data-cf=save]").click(); await expect(page.locator(".toast")).toContainText("Which car number?");
  await page.fill("#cfCar", "3"); await page.fill("#cfOf", "6"); await page.selectOption("#cfPos", "front"); await page.fill("#cfWhy", "stairs to exit 3");
  await page.locator("#rtSteps .car-form [data-cf=save]").click();
  await expect(page.locator("#rtSteps .car-tip")).toContainText("Car 3 of 6 · front — stairs to exit 3");
  await expect(page.locator("#rtSteps .car-tip")).toContainText("edit");
  await expect.poll(() => s.state && s.state.cars && s.state.cars.length).toBe(1);                           // synced to the group
  expect(s.state.cars[0]).toMatchObject({ line: "G", stop: "Tawaramachi", car: "3", of: "6", pos: "front" });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("carTips")).length)).toBe(1);             // and kept on this phone across trips
  await page.locator("#rtSum .rt-it").nth(1).click(); await expect(page.locator("#rtSteps")).toContainText("S1");  // other itinerary: different legs, no tip yet
  await expect(page.locator("#rtSteps .car-tip")).toHaveCount(2); await expect(page.locator("#rtSteps .car-tip").first()).toContainText("Which car?");
});

test("push alerts: turn on sends the subscription, nudge reaches the group, off removes it", async ({ page, context }) => {
  const s = fakeServer(); await context.grantPermissions(["notifications"], { origin: "https://trip.test" });
  await page.addInitScript(() => { window.__fakePushSub = { endpoint: "https://push.example/abc", keys: { p256dh: "BPUB", auth: "AUTH" } }; });
  await open(page, s); await page.click("[data-t=gps]");
  await expect(page.locator("#pushBtn")).toHaveText("🔔 Alerts");
  await page.click("#pushBtn");
  await expect(page.locator("#pushBtn")).toHaveText("🔕 Alerts on");
  await expect.poll(() => s.pushSubs && s.pushSubs.length).toBe(1); expect(s.pushSubs[0]).toMatchObject({ name: "Zac", sub: { endpoint: "https://push.example/abc" } });
  await expect(page.locator(".toast")).toContainText("Alerts on — 2 devices");
  await page.click("#nudgeBtn"); await expect(page.locator("#nudgeRow")).toBeVisible();
  await page.fill("#nudgeText", "back at the hotel by 7?"); await page.click("#nudgeSend");
  await expect.poll(() => s.notifies && s.notifies.length).toBe(1); expect(s.notifies[0]).toMatchObject({ from: "Zac", title: "📣 Zac", body: "back at the hotel by 7?", tag: "nudge" });
  await expect(page.locator(".toast")).toContainText("Sent to 2 phones"); await expect(page.locator("#nudgeRow")).toBeHidden();
  await page.reload(); await page.click("[data-t=gps]"); await expect(page.locator("#pushBtn")).toHaveText("🔕 Alerts on");   // remembered per trip
  await page.click("#pushBtn"); await expect(page.locator("#pushBtn")).toHaveText("🔔 Alerts"); await expect.poll(() => s.pushSubs.length).toBe(0);
});

test("offline map: Save downloads the tiles around me into the tile cache and shows the count", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await context.grantPermissions(["geolocation"], { origin: "https://trip.test" }); await context.setGeolocation({ latitude: 35.6612, longitude: 139.7005 });
  await page.click("[data-t=gps]"); await expect(page.locator("#tilesStatus")).toHaveText("");
  await page.click("#nearGo"); await expect(page.locator("#nearBody")).toContainText("Shibuya", { timeout: 10000 });            // sets "here"
  await page.click("#tilesSave");
  await expect(page.locator(".toast")).toContainText("Map saved", { timeout: 30000 });
  const n = await page.evaluate(async () => (await (await caches.open("trip-tiles")).keys()).length);
  expect(n).toBeGreaterThan(150); expect(n).toBeLessThan(1500);                                                                  // 4 km box at zooms 13–16
  await expect(page.locator("#tilesStatus")).toContainText(`Offline map: ${n} tiles`); await expect(page.locator("#tilesStatus")).toContainText("Shibuya");
  await expect(page.locator("#tilesSave")).toHaveText("💾 Update offline map");
  const urls = await page.evaluate(async () => (await (await caches.open("trip-tiles")).keys()).map(r => r.url));
  expect(urls.every(u => /^https:\/\/tile\.openstreetmap\.org\/1[3-6]\/\d+\/\d+\.png$/.test(u))).toBe(true);
});

test("best exit: the station exit nearest the destination is named on the transit route", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await context.grantPermissions(["geolocation"], { origin: "https://trip.test" }); await context.setGeolocation({ latitude: 35.6612, longitude: 139.7005 });
  await page.click("[data-t=gps]"); await page.click("#rtModes [data-m=transit]");
  await page.fill("#transitTo", "Senso-ji"); await page.click("#transitDir");
  await expect(page.locator("#rtSteps .rt-leg")).toHaveCount(4);                                                                 // walk, train, walk + the exit hint
  await expect(page.locator("#rtExit")).toContainText("Take exit 3"); await expect(page.locator("#rtExit")).toContainText("closest of 3 exits to Senso-ji");
  await expect(page.locator("#rtExit")).toContainText("saves up to");
  await page.locator("#rtSum .rt-it").nth(1).click(); await expect(page.locator("#rtSteps")).toContainText("S1");               // bus leg last, its stop has no coordinates in the mock → no hint
  await expect(page.locator("#rtExit")).toHaveCount(0);
});

test("what's near me: places from OpenStreetMap on an in-app map, Walk draws the route — no Maps links", async ({ page, context }) => {
  const s = fakeServer(); await open(page, s);
  await context.grantPermissions(["geolocation"], { origin: "https://trip.test" }); await context.setGeolocation({ latitude: 35.6612, longitude: 139.7005 });
  await page.click("[data-t=gps]"); await page.click("#nearGo");
  await expect(page.locator("#nearBody")).toContainText("Shibuya, Japan", { timeout: 10000 });
  await expect(page.locator("#near a[href*='google']")).toHaveCount(0);
  await page.click('#near [data-nq="food"]');
  await expect(page.locator("#nearList .st-line")).toHaveCount(3);
  await expect(page.locator("#nearList .st-line").first()).toContainText("Ichiran Shibuya");
  await expect(page.locator("#nearList .st-line").first()).toContainText("ramen");
  await expect(page.locator("#nearList")).toContainText("Yoshinoya");                                           // unnamed fast food falls back to its brand
  await expect(page.locator("#nearMap .pin")).toHaveCount(4);                                                   // me + 3 places
  await page.click('#near [data-nq="cafe"]');                                                                    // switching type re-renders the card: the map must come back, not stay blank
  await expect(page.locator("#nearList .st-line")).toHaveCount(3);
  await expect(page.locator("#nearMap .pin")).toHaveCount(4);
  await page.click('#near [data-nq="food"]');
  await expect(page.locator("#nearList .st-line").first()).toContainText("Ichiran Shibuya");
  await page.locator("#nearList .st-line").first().locator("a.go").click();
  await expect(page.locator("#rtBody")).toBeVisible();
  await expect(page.locator("#transitTo")).toHaveValue("Ichiran Shibuya");
  await expect(page.locator("#rtSum")).toContainText("walking");
  await page.click("[data-t=plan]"); await page.fill("#sName", "Senso-ji"); await page.click("#sAdd");          // a plan stop's 🚇 routes in-app too
  await page.click("#plan .stop [data-goto]");
  await expect(page.locator("#tab-gps")).toBeVisible(); await expect(page.locator("#rtModes .chip.on")).toHaveText(/Transit/);
  await expect(page.locator("#rtSum")).toContainText("55 min");
  await page.click("[data-t=gps]"); await page.click("#nearAi");                                                 // ✨ asks the AI and shows the answer in Ask
  await expect(page.locator("#tab-ask")).toBeVisible();
  await expect(page.locator("#askLog")).toContainText("Ideas near Shibuya", { timeout: 10000 });
  await expect(page.locator("#askLog")).toContainText("Meiji Shrine");
  await page.click("[data-t=gps]"); await expect(page.locator("#nearClose")).toBeVisible(); await page.click("#nearClose");   // ✕ folds the card back up
  await expect(page.locator("#nearList")).toHaveCount(0); await expect(page.locator("#nearMap")).toHaveCount(0);
  await expect(page.locator("#nearBody")).toContainText("Uses your phone GPS"); await expect(page.locator("#nearClose")).toBeHidden();
  await expect(page.locator("#nearGo")).toHaveText("Find me");
  await page.click("#nearGo"); await expect(page.locator("#nearBody")).toContainText("Shibuya, Japan", { timeout: 10000 });   // and Find me works again after
});
