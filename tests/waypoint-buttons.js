// Browser test of `buttons` on <garden-waypoint>: big Previous and Next on the screen, as a deck's ‹ ›.
// Real clicks on them step along the order; with `loop="false"` the first stop's Previous and the
// last stop's Next are faded and aria-disabled, and Next on the last stop says "The end" and stays.
// Controls: without `buttons` there are none; taken out of the page, they go.
// Run after a build: node tests/waypoint-buttons.js.
const { run } = require("./harness");

const scene = extra => `
<garden-scene>
  <garden-camera position="0 1.6 -8">
    <garden-waypoint waypoints="#a #b #c" offset="0 1.6 0" speed="8" dwell="0"${extra}></garden-waypoint>
  </garden-camera>
  <garden-light></garden-light>
  <garden-ground width="80" height="80"></garden-ground>
  <garden-cylinder id="a" height="0.2" diameter="1.5" position="0 0.1 -8"></garden-cylinder>
  <garden-cylinder id="b" height="0.2" diameter="1.5" position="8 0.1 4"></garden-cylinder>
  <garden-cylinder id="c" height="0.2" diameter="1.5" position="-8 0.1 4"></garden-cylinder>
</garden-scene>`;

run(scene(' buttons loop="false"'), async ({ page, check, open }) => {
    const ready = () => page.waitForFunction(() => Array.isArray(document.querySelector("garden-waypoint").waypoints) && !!document.querySelector(".garden-waypoint-next"), null, { timeout: 30000 });
    const index = () => page.evaluate(() => document.querySelector("garden-waypoint").index);
    const state = () => page.evaluate(() => ["previous", "next"].map(n => { const b = document.querySelector(`.garden-waypoint-${n}`); return `${n} ${b.style.opacity} ${b.getAttribute("aria-disabled")} ${b.style.display}`; }).join(", "));
    const note = () => page.evaluate(() => { const n = document.querySelector(".garden-waypoint-end"); return n.style.display == "none" ? "" : n.textContent; });
    const tap = async name => {
        const box = await page.locator(`.garden-waypoint-${name}`).boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(150);
    };
    await ready();
    await page.waitForTimeout(300);
    check("two buttons on the screen, shown", await state() === "previous 0.35 true flex, next 1 false flex", await state());
    const sizes = await page.evaluate(() => ["previous", "next"].map(n => { const r = document.querySelector(`.garden-waypoint-${n}`).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.left), Math.round(r.right)]; }));
    const width = await page.evaluate(() => innerWidth);
    check("big (64 px), at the left and right edges", sizes[0][0] === 64 && sizes[0][1] < 40 && sizes[1][2] > width - 40, JSON.stringify(sizes));

    await tap("previous");
    check("Previous on the first stop: stays", await index() === 0);
    await tap("next");
    check("Next: b", await index() === 1);
    check("…both buttons full", await state() === "previous 1 false flex, next 1 false flex", await state());
    await tap("next");
    check("Next: c, the last", await index() === 2);
    check("…Next faded there", await state() === "previous 1 false flex, next 0.35 true flex", await state());
    await tap("next");
    check("Next on the last stop: stays (no going round)", await index() === 2);
    check("…and says \"The end\"", await note() === "The end", await note());
    await page.waitForTimeout(2300);
    check("…for a moment", await note() === "", await note());
    await tap("previous");
    check("Previous: b", await index() === 1);

    // Taken out of the page, the buttons go.
    await page.evaluate(() => document.querySelector("garden-waypoint").remove());
    await page.waitForTimeout(300);
    check("removed: no buttons left", await page.evaluate(() => document.querySelectorAll(".garden-waypoint-next, .garden-waypoint-previous, .garden-waypoint-end").length) === 0);

    // Control: without `buttons`, none.
    await open(scene(""));
    await page.waitForFunction(() => Array.isArray(document.querySelector("garden-waypoint").waypoints), null, { timeout: 30000 });
    await page.waitForTimeout(500);
    check("control: without buttons there are none", await page.evaluate(() => document.querySelectorAll(".garden-waypoint-next").length) === 0);
});
