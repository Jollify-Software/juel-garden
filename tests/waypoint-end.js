// Browser test of `loop="false"` on <garden-waypoint>: the order has ends. Next on the last stop and
// Previous on the first stay put and fire `waypoint-end` ({ index, direction }); the next-stop ring isn't
// shown on the last stop. Control: without `loop`, Next on the last stop still goes round to the first.
// Run after a build: node tests/waypoint-end.js.
const { run } = require("./harness");

const scene = loop => `
<garden-scene>
  <garden-camera position="0 1.6 -8">
    <garden-waypoint waypoints="#a #b #c" offset="0 1.6 0" speed="8" dwell="0"${loop}></garden-waypoint>
  </garden-camera>
  <garden-light></garden-light>
  <garden-ground width="80" height="80"></garden-ground>
  <garden-cylinder id="a" height="0.2" diameter="1.5" position="0 0.1 -8"></garden-cylinder>
  <garden-cylinder id="b" height="0.2" diameter="1.5" position="8 0.1 4"></garden-cylinder>
  <garden-cylinder id="c" height="0.2" diameter="1.5" position="-8 0.1 4"></garden-cylinder>
</garden-scene>`;

run(scene(' loop="false"'), async ({ page, check, open }) => {
    const ready = () => page.waitForFunction(() => Array.isArray(document.querySelector("garden-waypoint").waypoints), null, { timeout: 30000 });
    const index = () => page.evaluate(() => document.querySelector("garden-waypoint").index);
    const ring = () => page.evaluate(() => document.querySelector("garden-scene").scene.getMeshByName("waypoint-next")?.isEnabled() ?? null);
    const press = async key => {
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press(key);
        await page.waitForTimeout(100);
    };
    await ready();
    await page.evaluate(() => { window.ends = []; document.addEventListener("waypoint-end", e => window.ends.push(e.detail)); });
    const ends = () => page.evaluate(() => JSON.stringify(window.ends));
    check('loop="false" is read as off', await page.evaluate(() => document.querySelector("garden-waypoint").loop) === false);
    check("starts at the first stop, the ring shown", await index() === 0 && await ring() === true, String(await ring()));

    await press("ArrowLeft");
    check("Previous on the first stop stays there", await index() === 0);
    check("…and fires waypoint-end, direction -1", await ends() === JSON.stringify([{ index: 0, direction: -1 }]), await ends());

    await press("ArrowRight");
    await press("ArrowRight");
    check("Next twice: the last stop (c)", await index() === 2);
    check("…the next-stop ring isn't shown on the last stop", await ring() === false, String(await ring()));
    await press("PageDown");
    check("Next on the last stop stays there (no going round)", await index() === 2);
    check("…and fires waypoint-end, direction 1", (await ends()).endsWith(JSON.stringify({ index: 2, direction: 1 }) + "]"), await ends());
    await press("ArrowLeft");
    check("Previous from the last: b, the ring back", await index() === 1 && await ring() === true, String(await ring()));

    // Control: without loop="false", Next on the last stop still goes round.
    await open(scene(""));
    await ready();
    await press("ArrowRight");
    await press("ArrowRight");
    await press("ArrowRight");
    check("control: by default Next on the last stop goes round to the first", await index() === 0);
    check("control: by default the ring shows on the last stop's next (the first)", await ring() === true);
});
