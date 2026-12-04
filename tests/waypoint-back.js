// Browser test of back() on <garden-waypoint>: after a host page moves the camera away from the stops
// (a look from above), back() flies to the stop you're on, from where the camera is, and fires
// `waypoint-changed`; at the start that is the first stop. Control: next() from the same place goes
// on to the second stop (what a host's "Next" did before back() existed).
// Run after a build: node tests/waypoint-back.js.
const { run } = require("./harness");

const scene = `
<garden-scene>
  <garden-camera type="free" position="0 1.6 -8">
    <garden-waypoint waypoints="#a #b #c" offset="0 1.6 0" speed="8" dwell="0" loop="false"></garden-waypoint>
  </garden-camera>
  <garden-light></garden-light>
  <garden-ground width="80" height="80"></garden-ground>
  <garden-cylinder id="a" height="0.2" diameter="1.5" position="0 0.1 -8"></garden-cylinder>
  <garden-cylinder id="b" height="0.2" diameter="1.5" position="8 0.1 4"></garden-cylinder>
  <garden-cylinder id="c" height="0.2" diameter="1.5" position="-8 0.1 4"></garden-cylinder>
</garden-scene>`;

run(scene, async ({ page, check, open }) => {
    const ready = () => page.waitForFunction(() => Array.isArray(document.querySelector("garden-waypoint").waypoints), null, { timeout: 30000 });
    const index = () => page.evaluate(() => document.querySelector("garden-waypoint").index);
    // The camera's world position, rounded to 0.1 m.
    const at = () => page.evaluate(() => {
        const c = document.querySelector("garden-scene").scene.activeCamera;
        c.computeWorldMatrix(true);
        const p = c.globalPosition;
        return [p.x, p.y, p.z].map(v => Math.round(v * 10) / 10).join(" ");
    });
    // As the app's editor does for its Overview: the camera put high above, looking down.
    const lookFromAbove = () => page.evaluate(() => {
        const c = document.querySelector("garden-scene").scene.activeCamera;
        c.position.set(0, 30, -25);
        c.setTarget(new c.position.constructor(0, 0, 0));
    });
    const settle = () => page.waitForTimeout(1500);

    await ready();
    await page.evaluate(() => { window.changes = []; document.addEventListener("waypoint-changed", e => window.changes.push(e.detail.index)); });
    check("starts on the first stop", await index() === 0 && await at() === "0 1.7 -8", await at());

    await lookFromAbove();
    check("the camera is away (above)", await at() === "0 30 -25", await at());
    await page.evaluate(() => document.querySelector("garden-waypoint").back());
    await page.waitForTimeout(80);
    const midway = await at();
    check("back() flies from where the camera is (still high up just after)", Number(midway.split(" ")[1]) > 5, midway);
    await settle();
    check("back(): still the first stop", await index() === 0);
    check("…and the camera is on it again", await at() === "0 1.7 -8", await at());
    check("…fired waypoint-changed with index 0", await page.evaluate(() => JSON.stringify(window.changes)) === "[0]", await page.evaluate(() => JSON.stringify(window.changes)));

    await page.evaluate(() => document.querySelector("garden-waypoint").next());
    await settle();
    check("next() after back(): the second stop", await index() === 1 && await at() === "8 1.7 4", await at());
    await lookFromAbove();
    await page.evaluate(() => document.querySelector("garden-waypoint").back());
    await settle();
    check("back() on the second stop flies back to it", await index() === 1 && await at() === "8 1.7 4", await at());

    // Control: from the look from above at the start, next() skips the first stop.
    await open(scene);
    await ready();
    await lookFromAbove();
    await page.evaluate(() => document.querySelector("garden-waypoint").next());
    await settle();
    check("control: next() from above goes on to the second stop, not the first", await index() === 1 && await at() === "8 1.7 4", await at());
});
