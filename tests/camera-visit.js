// Browser test of `room-names` and `visit-menu`: the name of the room walked into shows for a few seconds, the inner one
// where a room is inside another, on the storey you're on, in round and L-shaped rooms; Start again goes back to where
// the visit began (a tour: its first stop); Close is there only with `?closable` in the address, and closes the window
// or, with `?closable=back`, goes back to the page the scene was opened from. Neither shows without its attribute.
// Run after a build: node tests/camera-visit.js
const { run } = require("./harness");

const camera = attributes => `<garden-camera id="cam" type="free" ${attributes} position="0 1.6 -12" rotation="0 10 0" ellipsoid="0.4 0.8 0.4"></garden-camera>`;
const rooms = `
  <garden-structure doorways="none">
    <garden-room id="library" label="Library &amp; maps" position="0 0 0" width="10" depth="10" height="3"></garden-room>
    <garden-room id="booth" label="Booth" position="3 0 3" width="2" depth="2" height="2.5"></garden-room>
    <garden-room id="plain" position="20 0 0" width="6" depth="6" height="3"></garden-room>
    <garden-room id="tower" label="Tower" type="rotunda" position="40 0 0" width="10" height="3"></garden-room>
    <garden-room id="ell" label="Long hall" type="polygon" position="60 0 0" points="-6 -4, 6 -4, 6 0, 0 0, 0 4, -6 4" height="3"></garden-room>
    <garden-room id="above" label="Gallery" position="0 3.2 0" width="10" depth="10" height="3"></garden-room>
  </garden-structure>`;
const scene = attributes => `<garden-scene>${camera(attributes)}<garden-light></garden-light>${rooms}</garden-scene>`;

run(scene("hint room-names visit-menu"), async ({ page, check, open }) => {
    const ready = () => page.waitForFunction(() => ["library", "tower", "ell", "above"].every(id => document.getElementById(id)?.mesh) && document.getElementById("cam").camera);
    await ready();
    await page.waitForTimeout(800);
    const shown = () => page.evaluate(() => { const e = document.querySelector(".garden-room-name"); return e?.style.opacity == "1" ? e.textContent : ""; });
    const stand = async (x, y, z, wait = 250) => {
        await page.evaluate(([x, y, z]) => document.getElementById("cam").camera.position.set(x, y, z), [x, y, z]);
        await page.waitForTimeout(wait);
        return shown();
    };
    const where = () => page.evaluate(() => { const c = document.getElementById("cam").camera; return [...c.position.asArray(), c.rotation.y * 180 / Math.PI].map(n => Math.round(n * 10) / 10).join(" "); });
    const start = await where();

    check("outside, no name", await shown() == "", await shown());
    check("walking in names the room", await stand(-2, 1.6, 0) == "Library & maps", await shown());
    check("a room inside it is the one named", await stand(3, 1.6, 3) == "Booth", await shown());
    check("the floor above has its own name", await stand(0, 4.8, 0) == "Gallery", await shown());
    check("a round room", await stand(43, 1.6, 0) == "Tower", await shown());
    check("an L-shaped room", await stand(57, 1.6, 2) == "Long hall", await shown());
    await stand(0, 1.6, -12, 1400);
    await page.waitForTimeout(3200);
    check("the name goes after a few seconds", await shown() == "", await shown());
    check("the corner an L-shaped room leaves out isn't in it", await stand(63, 1.6, 2) == "", await shown());
    check("nor the corner of a round room's box", await stand(44.6, 1.6, 4.6) == "", await shown());
    check("a room with no name says nothing", await stand(20, 1.6, 0) == "", await shown());
    check("it takes no clicks", await page.locator(".garden-room-name").evaluate(e => getComputedStyle(e).pointerEvents) == "none");

    check("no Close in a page with nowhere to go", await page.locator(".garden-close").count() == 0);
    const box = await page.locator(".garden-start-again").boundingBox();
    check("Start again is big enough to press", box.height >= 44 && box.width >= 44, JSON.stringify(box));
    check("(control) moved away from the start", await where() != start, await where());
    await page.click(".garden-start-again");
    await page.waitForTimeout(300);
    check("Start again goes back, facing as at first", await where() == start, `${await where()} (want ${start})`);
    check("...with the words on how to move again", await page.locator(".garden-camera-hint").count() == 1 && await page.locator(".garden-camera-hint").evaluate(e => e.style.opacity) == "1");
    await page.locator(".garden-start-again").focus();
    await stand(5, 1.6, -9);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    check("...by the keyboard too", await where() == start, await where());

    await open(scene("hint"));
    await ready();
    await stand(-2, 1.6, 0);
    check("without the attributes, neither", await page.locator(".garden-room-name, .garden-visit-menu").count() == 0);

    // A tour: Start again flies to its first stop.
    await open(`<garden-scene><garden-camera id="cam" type="free" visit-menu><garden-waypoint waypoints=".stop" offset="0 1.6 0" speed="8"></garden-waypoint></garden-camera>
        <garden-light></garden-light><garden-box class="stop" position="0 0 0"></garden-box><garden-box class="stop" position="0 0 8"></garden-box><garden-box class="stop" position="0 0 16"></garden-box></garden-scene>`);
    await page.waitForFunction(() => document.querySelector("garden-waypoint").stopCount == 3);
    await page.evaluate(() => document.querySelector("garden-waypoint").go(2));
    await page.waitForTimeout(1200);
    const stop = () => page.evaluate(() => `${document.querySelector("garden-waypoint").index} ${Math.round(document.getElementById("cam").camera.globalPosition.z)}`);
    check("(control) a tour at its last stop", await stop() == "2 16", await stop());
    await page.click(".garden-start-again");
    await page.waitForTimeout(1200);
    check("Start again goes to a tour's first stop", await stop() == "0 0", await stop());

    // Close: back to the page it came from, or the window closed.
    const at = page.url();
    // On the page and on the context: the harness's own page route answers first for the page, and a popup has only the context's.
    for (const at of [page, page.context()]) await at.route("**/shut.html*", route => route.fulfill({ status: 200, contentType: "text/html",
        body: `<!DOCTYPE html><html><head><script src="/dist/juel-garden.js"></script></head><body><garden-scene>${camera("visit-menu")}</garden-scene></body></html>` }));
    const runtime = require("fs").readFileSync(require("path").join(__dirname, "..", "dist", "juel-garden.js"));
    await page.context().route("**/dist/juel-garden.js", route => route.fulfill({ status: 200, contentType: "text/javascript", body: runtime }));
    await page.evaluate(() => location.assign("/shut.html?closable=back"));
    await page.click(".garden-close");
    await page.waitForURL(at, { timeout: 8000 }).catch(() => {});
    check("Close goes back with ?closable=back", page.url() == at, page.url());
    const [popup] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => { window.open("/shut.html?closable"); })]);
    await popup.waitForSelector(".garden-close");
    await Promise.all([popup.waitForEvent("close"), popup.click(".garden-close").catch(() => {})]);
    check("Close closes a window opened with ?closable", popup.isClosed());
});
