// Browser test: a <garden-waypoint> with `keys` (the default) takes ArrowLeft/ArrowRight as Previous/Next, so its
// free camera doesn't also step sideways on them (a fast run of presses left a VR show looking at nothing, W9.2).
// On the last stop of an order with ends, ArrowRight held does nothing to the camera. Controls: W/A/S/D still walk;
// with keys="false" the arrows are the camera's again.
// Run after a build: node tests/waypoint-arrows.js.
const { run } = require("./harness");

const scene = keys => `
<garden-scene>
  <garden-camera type="free" position="0 1.6 -8">
    <garden-waypoint waypoints="#a #b" offset="0 1.6 0" speed="8" dwell="0" loop="false"${keys}></garden-waypoint>
  </garden-camera>
  <garden-light></garden-light>
  <garden-ground width="80" height="80"></garden-ground>
  <garden-cylinder id="a" height="0.2" diameter="1.5" position="0 0.1 -8"></garden-cylinder>
  <garden-cylinder id="b" height="0.2" diameter="1.5" position="8 0.1 4"></garden-cylinder>
</garden-scene>`;

run(scene(""), async ({ page, check, open }) => {
    const ready = () => page.waitForFunction(() => Array.isArray(document.querySelector("garden-waypoint").waypoints), null, { timeout: 30000 });
    const at = () => page.evaluate(() => { const c = document.querySelector("garden-scene").scene.activeCamera; c.computeWorldMatrix(); const p = c.globalPosition; return [p.x, p.z]; });
    const moved = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const hold = async key => {
        await page.evaluate(() => document.activeElement?.blur());
        await page.locator("canvas").first().focus().catch(() => {});
        await page.keyboard.down(key);
        await page.waitForTimeout(400);
        await page.keyboard.up(key);
        await page.waitForTimeout(600);
    };

    await ready();
    await page.waitForTimeout(500);
    await hold("ArrowRight");
    await page.waitForTimeout(1000);
    check("ArrowRight: on to the last stop", await page.evaluate(() => document.querySelector("garden-waypoint").index) === 1);
    const last = await at();
    await hold("ArrowRight");
    const after = await at();
    check("ArrowRight held on the last stop doesn't move the camera", moved(last, after) < 0.05, JSON.stringify([last, after]));
    await hold("d");
    check("control: D still walks", moved(after, await at()) > 0.3, JSON.stringify(await at()));

    await open(scene(' keys="false"'));
    await ready();
    await page.waitForTimeout(500);
    const start = await at();
    await hold("ArrowRight");
    check("control: with keys=\"false\" ArrowRight walks the camera", moved(start, await at()) > 0.3, JSON.stringify([start, await at()]));
});
