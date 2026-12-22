// Browser test of <garden-meadow>: grass and wild flowers as thin instances of crossed cards, about
// `density` tufts per square metre inside the area, none inside a `clear` rectangle, standing on
// the ground (also a sloped height map), flowers about `flowers` of them and in the colours asked
// for, the same for a seed, cut-out cards that are drawn, and a removed meadow leaving nothing
// behind. Run after a build: node tests/meadow.js.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" position="0 30 -0.01"></garden-camera>
  <garden-light></garden-light>
  <garden-ground id="g" width="30" height="30"></garden-ground>
  <garden-meadow id="m1" position="0 0 0" width="20" depth="10" density="4" flowers="0.25" clear="-2 -2 2 2, 5 -5 10 0" seed="3"></garden-meadow>
  <garden-meadow id="m2" position="0 0 0" width="20" depth="10" density="4" flowers="0.25" clear="-2 -2 2 2, 5 -5 10 0" seed="3"></garden-meadow>
  <garden-meadow id="m3" ground="#g" density="1" flowers="0" seed="5"></garden-meadow>
  <garden-meadow id="m4" position="20 0 20" width="6" depth="6" flower-colours="#c8281e #f2c81e" flowers="1" grass-colours="#335522"></garden-meadow>
  <garden-meadow id="m5" position="-20 0 -20" width="4" depth="4" clear="nonsense"></garden-meadow>
</garden-scene>`, async ({ page, check, errors }) => {
    await page.waitForFunction(() => document.querySelector("garden-scene").scene?.getFrameId() > 10, null, { timeout: 30000 });
    const r = await page.evaluate(async () => {
        const els = ["m1", "m2", "m3", "m4", "m5"].map(id => document.getElementById(id));
        await Promise.all(els.map(e => e.whenReady));
        const scene = document.querySelector("garden-scene").scene;
        await new Promise(res => scene.onAfterRenderObservable.addOnce(() => res()));
        const active = new Set(scene.getActiveMeshes().data.filter(Boolean));
        // Every tuft's world position, from its thin-instance matrix.
        const tufts = el => [el.grass, ...el.flowerKinds].flatMap(mesh => {
            mesh.computeWorldMatrix(true);
            return mesh.thinInstanceGetWorldMatrices().map(w => w.multiply(mesh.getWorldMatrix())).map(w => ({ x: w.m[12], y: w.m[13], z: w.m[14] }));
        });
        const [m1, m2, m3, m4, m5] = els;
        const t1 = tufts(m1), t2 = tufts(m2), t3 = tufts(m3);
        const ground = document.getElementById("g").mesh;
        return {
            n1: m1.planted.grass + m1.planted.flowers, flowers1: m1.planted.flowers, kinds1: m1.flowerKinds.length,
            inside: t1.every(p => Math.abs(p.x) <= 10.01 && Math.abs(p.z) <= 5.01),
            cleared: t1.filter(p => (Math.abs(p.x) < 2 && Math.abs(p.z) < 2) || (p.x > 5 && p.x < 10 && p.z > -5 && p.z < 0)).length,
            same: JSON.stringify(t1) == JSON.stringify(t2),
            n3: m3.planted.grass, f3: m3.planted.flowers, onGround: Math.max(...t3.map(p => Math.abs(p.y - ground.getHeightAtCoordinates(p.x, p.z)))),
            kinds4: m4.flowerKinds.length, grass4: m4.planted.grass, flowers4: m4.planted.flowers,
            n5: m5.planted.grass + m5.planted.flowers,
            alphaTest: m1.grass.material.transparencyMode, twoSided: !m1.grass.material.backFaceCulling,
            drawn: [m1.grass, ...m1.flowerKinds].filter(m => active.has(m)).length,
            normalsUp: Array.from(m1.grass.getVerticesData("normal")).every((v, i) => (i % 3 == 1 ? v == 1 : v == 0)),
            pickable: m1.grass.isPickable,
        };
    });
    check("<garden-meadow> plants about `density` tufts per square metre, less what's cleared", r.n1 > 600 && r.n1 < 760, JSON.stringify(r));
    check("…all inside its area, and none inside a `clear` rectangle", r.inside && r.cleared == 0, `inside ${r.inside}, cleared ${r.cleared}`);
    check("…about `flowers` of them flowers, in the five default colours", r.flowers1 > r.n1 * 0.12 && r.flowers1 < r.n1 * 0.4 && r.kinds1 == 5, `${r.flowers1} of ${r.n1}, ${r.kinds1} kinds`);
    check("…the same for the same seed", r.same);
    check("with `ground` it covers the ground and stands on it; flowers=\"0\" is grass only", r.n3 > 800 && r.n3 < 1000 && r.f3 == 0 && r.onGround < 0.01, JSON.stringify({ n3: r.n3, f3: r.f3, onGround: r.onGround }));
    check("`flower-colours` gives the kinds, and flowers=\"1\" is mostly flowers", r.kinds4 == 2 && r.flowers4 > r.grass4, JSON.stringify({ kinds: r.kinds4, grass: r.grass4, flowers: r.flowers4 }));
    check("a malformed `clear` is left out and the meadow still grows", r.n5 > 30, String(r.n5));
    check("cut-out, two-sided cards, lit from above, drawn, and not in the way of clicks", r.alphaTest == 1 && r.twoSided && r.normalsUp && r.drawn > 0 && !r.pickable, JSON.stringify(r));

    // On a sloped height map.
    const slope = await page.evaluate(async () => {
        const c = document.createElement("canvas"); c.width = c.height = 64;
        const x = c.getContext("2d"); const g = x.createLinearGradient(0, 0, 64, 0); g.addColorStop(0, "#000"); g.addColorStop(1, "#fff");
        x.fillStyle = g; x.fillRect(0, 0, 64, 64);
        const sceneEl = document.querySelector("garden-scene");
        const hill = document.createElement("garden-height-map");
        hill.id = "hill"; hill.setAttribute("url", c.toDataURL("image/png")); hill.setAttribute("position", "60 0 0");
        hill.setAttribute("width", "20"); hill.setAttribute("height", "20"); hill.setAttribute("maxheight", "4"); hill.setAttribute("subdivisions", "40");
        sceneEl.appendChild(hill);
        const m = document.createElement("garden-meadow");
        m.setAttribute("ground", "#hill"); m.setAttribute("density", "0.5");
        sceneEl.appendChild(m);
        await new Promise(r => setTimeout(r, 300));
        await hill.whenReady; await m.whenReady;
        const mesh = hill.mesh;
        const ps = [m.grass, ...m.flowerKinds].flatMap(k => { k.computeWorldMatrix(true); return k.thinInstanceGetWorldMatrices().map(w => w.multiply(k.getWorldMatrix())); }).map(w => ({ x: w.m[12], y: w.m[13], z: w.m[14] }));
        const gaps = ps.map(p => Math.abs(p.y - mesh.getHeightAtCoordinates(p.x, p.z)));
        const ys = ps.map(p => p.y);
        const result = { n: ps.length, gap: Math.max(...gaps), rise: Math.max(...ys) - Math.min(...ys) };
        // Removing it leaves nothing behind.
        const scene = sceneEl.scene, before = scene.meshes.length;
        m.remove();
        await new Promise(r => setTimeout(r, 300));
        result.removed = before - scene.meshes.length;
        result.left = scene.meshes.filter(x => x.name.startsWith("meadow-") && !x.isDisposed() && x.element == m).length;
        return result;
    });
    check("on a sloped height map each tuft stands on the ground under it", slope.n > 50 && slope.gap < 0.05 && slope.rise > 2, JSON.stringify(slope));
    check("a removed meadow takes its meshes with it", slope.removed == 6 && slope.left == 0, JSON.stringify(slope));
    check("no page errors", errors.length == 0, errors.join("; "));
});
