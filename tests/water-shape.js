// Browser test of <garden-water shape>: a pool that isn't round lies flat, faces up and fills its own outline, whichever
// way round that's given; its ripples are the size a round pool's are; a new shape is taken up; round pools stay discs.
// Run after a build: npm run test:water-shape. SHOT=<file> keeps a picture.
const { run } = require("./harness");
const oval = (w, d, back) => { const p = Array.from({ length: 48 }, (_, i) => `${(Math.cos(i * Math.PI / 24) * w / 2).toFixed(3)} 0 ${(Math.sin(i * Math.PI / 24) * d / 2).toFixed(3)}`); return (back ? p.reverse() : p).join(", "); };

run(`
<garden-scene>
  <garden-camera type="arc" alpha="4.712389" beta="0.7" radius="34" target="0 0 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-ground width="60" height="60" colour="0.5 0.7 0.5"></garden-ground>
  <garden-water id="oval" position="-6 0.05 0" shape="${oval(10, 5)}" colour="#2060a0"></garden-water>
  <garden-water id="back" position="8 0.05 0" shape="${oval(10, 5, true)}" colour="#2060a0"></garden-water>
  <garden-water id="ell" position="0 0.05 -9" shape="-4 0 -3, 4 0 -3, 4 0 0, 0 0 0, 0 0 3, -4 0 3" colour="#2060a0"></garden-water>
  <garden-water id="round" position="0 0.05 9" radius="2.5" colour="#2060a0"></garden-water>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.waitForFunction(() => ["oval", "back", "ell", "round"].every(id => document.getElementById(id).water), null, { timeout: 15000 });
    await frames(10);
    const measure = id => page.evaluate(id => {
        const w = document.getElementById(id).water, m = w.mesh; m.computeWorldMatrix(true);
        const at = m.getVerticesData("position"), ix = m.getIndices(), world = m.getWorldMatrix(), V = m.position.constructor, p = i => V.TransformCoordinates(new V(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]), world);
        let area = 0, up = 0;
        for (let i = 0; i < ix.length; i += 3) { const [a, b, c] = [p(ix[i]), p(ix[i + 1]), p(ix[i + 2])], n = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z); area += Math.abs(n) / 2; up += Math.sign(n); }
        const b = m.getBoundingInfo().boundingBox, normal = m.getVerticesData("normal"), n = V.TransformNormal(new V(normal[0], normal[1], normal[2]), world);
        const t = w.material.bumpTexture;
        return { area: +area.toFixed(2), one: Math.abs(up) == ix.length / 3 ? Math.sign(up) : 0, n: +n.y.toFixed(2), x: [b.minimumWorld.x, b.maximumWorld.x].map(v => +v.toFixed(2)), z: [b.minimumWorld.z, b.maximumWorld.z].map(v => +v.toFixed(2)), y: +b.maximumWorld.y.toFixed(3), ripples: [t.uScale, t.vScale].map(v => +v.toFixed(2)) };
    }, id);
    const round = await measure("round"), one = await measure("oval"), back = await measure("back"), ell = await measure("ell");
    check("an oval fills its box, flat at its height", one.x.join() == "-11,-1" && one.z.join() == "-2.5,2.5" && one.y == 0.05 && Math.abs(one.area - Math.PI * 5 * 2.5) < 0.3, JSON.stringify(one));
    check("given the other way round, the same", back.area == one.area && back.one == one.one && back.n == one.n, JSON.stringify(back));
    check("it faces up, as a round pool does", round.one != 0 && one.one == round.one && ell.one == round.one, JSON.stringify([round.one, one.one, ell.one]));
    check("an L keeps its corner out of the water", Math.abs(ell.area - 36) < 0.01, JSON.stringify(ell));
    check("a wave is the size it is on a round pool: 5 m to a tile", one.ripples.join() == "2,1" && round.ripples.join() == "1,1", JSON.stringify([one.ripples, round.ripples]));
    // Seen from above, and not where the oval's box has a corner it doesn't fill.
    const seen = await page.evaluate(() => { const s = document.querySelector("garden-scene").scene, V = document.getElementById("oval").water.mesh.position.constructor, c = s.activeCamera, e = s.getEngine();
        const px = (x, z) => { const p = V.Project(new V(x, 0.05, z), c.getViewMatrix().constructor.Identity(), s.getTransformMatrix(), c.viewport.toGlobal(e.getRenderWidth(), e.getRenderHeight())); return [p.x / e.getRenderWidth(), p.y / e.getRenderHeight()]; };
        return { middle: px(-6, 0), corner: px(-10.7, 2.3), back: px(8, 0), ell: px(-2, -9), gap: px(2, -7.5) }; });
    const shot = await page.screenshot(process.env.SHOT ? { path: process.env.SHOT } : {});
    const colours = await page.evaluate(async ([png, seen]) => { const i = await createImageBitmap(await (await fetch("data:image/png;base64," + png)).blob()), c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0);
        const box = document.querySelector("garden-scene").scene.getEngine().getRenderingCanvas().getBoundingClientRect();
        return Object.fromEntries(Object.entries(seen).map(([k, [x, y]]) => { const [r, g, b] = c.getImageData(Math.round(box.left + x * box.width), Math.round(box.top + y * box.height), 1, 1).data; return [k, b > g + 15 ? "water" : "ground"]; })); }, [shot.toString("base64"), seen]);
    check("seen: water where it's drawn, ground where it isn't", JSON.stringify(colours) == JSON.stringify({ middle: "water", corner: "ground", back: "water", ell: "water", gap: "ground" }), JSON.stringify(colours));
    await page.evaluate(() => document.getElementById("oval").setAttribute("shape", "-1 0 -1, 1 0 -1, 1 0 1, -1 0 1"));
    await page.waitForFunction(() => document.getElementById("oval").water.mesh.getBoundingInfo().boundingBox.extendSize.x < 1.1, null, { timeout: 5000 });
    check("a new shape is taken up, the old water gone", (await measure("oval")).area == 4 && await page.evaluate(() => document.querySelector("garden-scene").scene.meshes.filter(m => m.name == "water").length) == 4);
});
