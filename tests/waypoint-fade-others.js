// Browser test of <garden-waypoint fade-others> (W9.5): stops in a row each look at a card standing
// ahead of them, facing back along the row, so the next card up the line shows through the one
// you're reading. With fade-others only the current stop's look-at card is drawn: on the first
// stop at once, and after go(n) the old card has faded out and is switched off (so it can't be
// picked) while the new one is on. Control: the same scene without fade-others draws every card.
// Run after a build: node tests/waypoint-fade-others.js.
const { run } = require("./harness");

const scene = attribute => `
<garden-scene>
  <garden-camera position="0 1.6 0">
    <garden-waypoint waypoints="#a #b #c" offset="0 1.6 0" speed="6" dwell="0" ${attribute}></garden-waypoint>
  </garden-camera>
  <garden-light></garden-light>
  <garden-ground width="80" height="80"></garden-ground>
  <garden-cylinder id="a" height="0.2" diameter="2" position="0 0.1 0" look-at="#a-card"></garden-cylinder>
  <garden-cylinder id="b" height="0.2" diameter="2" position="5 0.1 0" look-at="#b-card"></garden-cylinder>
  <garden-cylinder id="c" height="0.2" diameter="2" position="10 0.1 0" look-at="#c-card"></garden-cylinder>
  <garden-plane id="a-card" position="0 1.25 2.2" width="1.8" height="1.2" colour="#ff0000"></garden-plane>
  <garden-plane id="b-card" position="2.8 1.25 0" rotation="0 -90 0" width="1.8" height="1.2" colour="#00ff00"></garden-plane>
  <garden-plane id="c-card" position="7.8 1.25 0" rotation="0 -90 0" width="1.8" height="1.2" colour="#0000ff"></garden-plane>
</garden-scene>`;

const cards = page => page.evaluate(() => ["a", "b", "c"].map(id => {
    const m = document.querySelector(`#${id}-card`).mesh;
    return `${id}:${m.isEnabled() ? "on" : "off"}@${Math.round(m.visibility * 100) / 100}`;
}).join(" "));

const ready = page => page.waitForFunction(() => document.querySelector("garden-scene").scene?.getFrameId() > 10
    && ["a", "b", "c"].every(id => document.querySelector(`#${id}-card`).mesh), null, { timeout: 30000 });

run(scene("fade-others"), async ({ page, check, open }) => {
    await ready(page);
    await page.waitForTimeout(300);
    let s = await cards(page);
    check("on the first stop only its card is drawn", s === "a:on@1 b:off@0 c:off@0", s);

    await page.evaluate(() => document.querySelector("garden-waypoint").go(2));
    await page.waitForTimeout(1200);
    s = await cards(page);
    check("after going to the third stop only its card is drawn (the first faded out, switched off)", s === "a:off@0 b:off@0 c:on@1", s);

    await page.evaluate(() => document.querySelector("garden-waypoint").go(1));
    await page.waitForTimeout(1200);
    s = await cards(page);
    check("back to the second stop: only its card", s === "a:off@0 b:on@1 c:off@0", s);

    // Control: the same scene without fade-others.
    await open(scene(""));
    await ready(page);
    await page.evaluate(() => document.querySelector("garden-waypoint").go(2));
    await page.waitForTimeout(1200);
    s = await cards(page);
    check("control: without fade-others every card stays drawn", s === "a:on@1 b:on@1 c:on@1", s);
});
