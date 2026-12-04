// Browser test of "Back to the card" on <garden-waypoint buttons>: after a drag turns the view well away from the
// stop's `look-at`, a button at the bottom middle says "Back to the card" (or `back-label`); pressing it turns the
// view back (back()) and the button goes. Controls: a small turn doesn't show it; a stop without `look-at` never does.
// Run after a build: node tests/waypoint-back-button.js.
const { run } = require("./harness");

const scene = label => `
<garden-scene>
  <garden-camera type="free" position="0 1.6 -8">
    <garden-waypoint waypoints="#a #b" offset="0 1.6 0" speed="8" dwell="0" loop="false" buttons${label}></garden-waypoint>
  </garden-camera>
  <garden-light></garden-light>
  <garden-ground width="80" height="80"></garden-ground>
  <garden-cylinder id="a" height="0.2" diameter="1.5" position="0 0.1 -8" look-at="0 1.7 0"></garden-cylinder>
  <garden-cylinder id="b" height="0.2" diameter="1.5" position="8 0.1 4"></garden-cylinder>
</garden-scene>`;

run(scene(""), async ({ page, check, open }) => {
    const ready = () => page.waitForFunction(() => Array.isArray(document.querySelector("garden-waypoint").waypoints) && document.querySelector(".garden-waypoint-back"), null, { timeout: 30000 });
    const shown = () => page.evaluate(() => { const b = document.querySelector(".garden-waypoint-back"); return b.style.display != "none" ? b.textContent : ""; });
    // As a drag does: the free camera's rotation turned round its upright axis.
    const turn = degrees => page.evaluate(d => { document.querySelector("garden-scene").scene.activeCamera.rotation.y += d * Math.PI / 180; }, degrees);
    // How far the view is from facing the look-at point (degrees).
    const off = () => page.evaluate(() => {
        const c = document.querySelector("garden-scene").scene.activeCamera;
        c.computeWorldMatrix();
        const f = c.getForwardRay(1).direction, p = c.globalPosition, t = { x: 0 - p.x, y: 1.7 - p.y, z: 0 - p.z };
        const l = Math.hypot(t.x, t.y, t.z);
        return Math.round(Math.acos((f.x * t.x + f.y * t.y + f.z * t.z) / l) * 180 / Math.PI);
    });
    const frames = () => page.waitForTimeout(300);

    await ready();
    await frames();
    check("starts facing the stop's look-at", await off() < 3, String(await off()));
    check("…no turn-back button", await shown() === "");

    await turn(20);
    await frames();
    check("control: a small turn (20°) doesn't show it", await shown() === "", String(await off()));

    await turn(70);
    await frames();
    check("turned well away (90°): \"Back to the card\" shows", await shown() === "Back to the card", String(await off()));
    const box = await page.evaluate(() => { const r = document.querySelector(".garden-waypoint-back").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, bottom: innerHeight - r.bottom, middle: Math.abs(r.x + r.width / 2 - innerWidth / 2) }; });
    check("…at the bottom middle", box.bottom > 10 && box.bottom < 40 && box.middle < 2, JSON.stringify(box));

    await page.mouse.click(box.x, box.y);
    await page.waitForTimeout(1500);
    check("pressing it turns the view back to the look-at", await off() < 3, String(await off()));
    check("…still on the first stop", await page.evaluate(() => document.querySelector("garden-waypoint").index) === 0);
    check("…and the button goes", await shown() === "");

    // Control: the second stop has no look-at, so turning there never shows it.
    await page.evaluate(() => document.querySelector("garden-waypoint").next());
    await page.waitForTimeout(1500);
    await turn(120);
    await frames();
    check("control: a stop without look-at never shows it", await shown() === "");

    // back-label words it.
    await open(scene(' back-label="Look at the slide"'));
    await ready();
    await frames();
    await turn(90);
    await frames();
    check("back-label sets its words", await shown() === "Look at the slide");
});
