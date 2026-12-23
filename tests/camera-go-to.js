// Browser test of `go-to` and `run`: Go to… lists the scene's named places in order of name and stands the visitor in the
// one chosen, on the floor and clear of the furniture, or in front of a building, on ground, facing it; Shift goes three times
// as fast, and climbs stairs; neither is there unless asked for.
// Run after a build: node tests/camera-go-to.js
const { run } = require("./harness");

const camera = attributes => `<garden-camera id="cam" type="free" collisions ${attributes} position="0 1.6 -30" ellipsoid="0.4 0.8 0.4" near="0.05" speed="0.285" inertia="0.7" fall="5"></garden-camera>`;
const scene = attributes => `<garden-scene gravity="0 -0.4 0" collisions>${camera(attributes)}<garden-light></garden-light>
  <garden-ground width="400" height="200" colour="#7a9a6a" collisions></garden-ground>
  <garden-box id="ten" place="Block 10" position="60 5 0" width="20" depth="12" height="10" collisions></garden-box>
  <garden-box id="two" place="Block 2" position="60 5 -24" width="20" depth="12" height="10" collisions></garden-box>
  <garden-box id="desk" position="0 0.5 0" width="3" depth="3" height="1" collisions></garden-box>
  <garden-structure doorways="none" collisions>
    <garden-room id="library" label="Library" position="0 0 0" width="12" depth="12" height="3" collisions></garden-room>
    <garden-room id="gallery" label="Gallery" position="0 3.2 0" width="12" depth="12" height="3" collisions></garden-room>
    <garden-room id="plain" position="30 0 0" width="6" depth="6" height="3" collisions></garden-room>
    <garden-stairs id="stairs" position="-40 0 0" width="2" depth="8" height="4" collisions></garden-stairs>
  </garden-structure></garden-scene>`;

run(scene("hint room-names visit-menu go-to run"), async ({ page, check, open }) => {
    const ready = () => page.waitForFunction(() => ["library", "gallery", "ten", "stairs"].every(id => document.getElementById(id)?.mesh) && document.getElementById("cam").camera);
    await ready();
    await page.waitForSelector(".garden-go-to", { state: "visible", timeout: 10000 });
    const at = () => page.evaluate(() => { const c = document.getElementById("cam").camera, d = c.getDirection(BABYLON.Vector3.Forward()); return { x: +c.position.x.toFixed(1), y: +c.position.y.toFixed(1), z: +c.position.z.toFixed(1), dx: +d.x.toFixed(1), dz: +d.z.toFixed(1) }; });
    const go = async name => { await page.click(".garden-go-to"); await page.locator(".garden-places button", { hasText: name }).first().click(); await page.waitForTimeout(700); return at(); };

    const words = await page.evaluate(() => document.getElementById("cam").moveHint?.element.textContent ?? "");
    // The harness is a touch screen, with no Shift to hold; the words for keys are checked in the app's walk (n56-c7).
    check("on a touch screen the words on how to move leave Shift out", /Tap the floor/.test(words) && !/Shift/.test(words), words);
    await page.click(".garden-go-to");
    const names = await page.locator(".garden-places button").allTextContents();
    check("Go to… lists the named places in order, 2 before 10, and no unnamed room", names.join() == "Block 2,Block 10,Gallery,Library", names.join());
    const box = await page.locator(".garden-places button").first().boundingBox();
    check("each big enough to press", box.height >= 44, JSON.stringify(box));
    await page.keyboard.press("Escape");
    check("Escape shuts it", await page.locator(".garden-places").count() == 0);
    await page.click(".garden-go-to");
    await page.mouse.click(700, 500);
    check("so does a press anywhere else", await page.locator(".garden-places").count() == 0);

    const library = await go("Library");
    check("a room: inside it, on the floor", Math.abs(library.x) < 6 && Math.abs(library.z) < 6 && Math.abs(library.y - 1.6) < .15, JSON.stringify(library));
    check("...and not in the desk in the middle of it", Math.max(Math.abs(library.x), Math.abs(library.z)) >= 2, JSON.stringify(library));
    check("...and its name shows", await page.locator(".garden-room-name").evaluate(e => e.style.opacity == "1" && e.textContent) == "Library");
    const gallery = await go("Gallery");
    check("a room upstairs: on its own floor", Math.abs(gallery.y - 4.8) < .15 && Math.abs(gallery.x) < 6, JSON.stringify(gallery));
    const block = await go("Block 10");
    const outside = Math.abs(block.x - 60) > 10 || Math.abs(block.z) > 6;
    check("a building: outside it, on the ground", outside && Math.abs(block.y - 1.6) < .15, JSON.stringify(block));
    check("...not in the building next door", Math.abs(block.x - 60) > 10 || Math.abs(block.z + 24) > 6, JSON.stringify(block));
    check("...far enough off to see it, with nothing between", Math.max(Math.abs(block.x - 60) - 10, Math.abs(block.z) - 6) > 7, JSON.stringify(block));
    check("...facing it", (60 - block.x) * block.dx + (0 - block.z) * block.dz > 5, JSON.stringify(block));
    await page.click(".garden-start-again");
    await page.waitForTimeout(300);
    check("Start again still goes back to the start", (await at()).z == -30, JSON.stringify(await at()));

    // Shift, with real keys: metres covered in the same time.
    const walk = async (keys, ms, from) => {
        await page.evaluate(p => { const c = document.getElementById("cam").camera; c.position.set(...p); c.rotation.set(0, 0, 0); c.cameraDirection.setAll(0); }, from);
        await page.waitForTimeout(300);
        const a = await page.evaluate(() => document.getElementById("cam").camera.position.asArray());
        const t = await page.evaluate(() => performance.now());
        for (const k of keys) await page.keyboard.down(k);
        await page.waitForTimeout(ms);
        const [b, s] = await page.evaluate(() => [document.getElementById("cam").camera.position.asArray(), performance.now()]);
        for (const k of [...keys].reverse()) await page.keyboard.up(k);
        return { pace: Math.hypot(b[0] - a[0], b[2] - a[2]) / ((s - t) / 1000), y: b[1] };
    };
    await page.locator("canvas").first().focus();
    const slow = await walk(["ArrowUp"], 1500, [-100, 1.6, -80]), fast = await walk(["Shift", "ArrowUp"], 1500, [-100, 1.6, -80]), after = await walk(["ArrowUp"], 1500, [-100, 1.6, -80]);
    check("Shift goes about three times as fast", fast.pace / slow.pace > 2.4 && fast.pace / slow.pace < 3.6, `${slow.pace.toFixed(1)} and ${fast.pace.toFixed(1)} m/s`);
    check("...and only while it's held", Math.abs(after.pace / slow.pace - 1) < .25, `${after.pace.toFixed(1)} m/s`);
    await page.evaluate(() => { const c = document.getElementById("cam").camera; c.position.set(-40, 1.6, -4); c.rotation.set(0, 0, 0); });
    await page.waitForTimeout(300);
    await page.keyboard.down("Shift"); await page.keyboard.down("ArrowUp");
    const top = await page.evaluate(async () => { const c = document.getElementById("cam").camera; let top = 0; const until = performance.now() + 4000; while (performance.now() < until) { top = Math.max(top, c.position.y); await new Promise(requestAnimationFrame); } return top; });
    await page.keyboard.up("ArrowUp"); await page.keyboard.up("Shift");
    check("stairs can be climbed at that pace", top > 5.3, top.toFixed(2));

    await open(scene("hint visit-menu"));
    await ready();
    await page.waitForTimeout(600);
    check("without the attributes, no Go to… and nothing listening for Shift", await page.locator(".garden-go-to").count() == 0 && await page.evaluate(() => !document.getElementById("cam").runner));
});
