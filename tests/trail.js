// Browser test of <garden-trail>: a TrailMesh behind its parent mesh, its shape from the
// attributes, the flowing look (TrailFlowPlugin) when `src` is set, live changes, paused,
// a <garden-material> child, and removal. Run after a build: npm run test:trail.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" alpha="1" beta="1" radius="12" target="0 0 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-box id="box" size="0.4" position="0 0.5 -5">
    <garden-trail id="flow" diameter="0.5" length="300" segments="60" sections="2" taper="false"
        src="/examples/assets/dunes.png" colour-front="0.96 0 0" colour-back="#ffff00" sampling="nearest"></garden-trail>
  </garden-box>
  <garden-sphere id="ball" diameter="0.5" position="3 1 0">
    <garden-trail id="plain" colour="#00ff00" opacity="0.5"></garden-trail>
  </garden-sphere>
  <garden-sphere id="other" diameter="0.5" position="-3 1 0">
    <garden-trail id="own"><garden-material id="mat" colour="#0000ff"></garden-material></garden-trail>
  </garden-sphere>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.waitForFunction(() => ["flow", "plain", "own"].every(id => document.getElementById(id).trail));
    await page.waitForFunction(() => { const t = document.getElementById("flow").trail; return t.material.isReady(t); }, null, { timeout: 15000 });
    await frames(5);
    const got = await page.evaluate(() => {
        const el = document.getElementById("flow"), t = el.trail, m = t.material;
        return { cls: t.getClassName(), vertices: t.getTotalVertices(), generator: t._generator === document.getElementById("box").mesh,
            element: t.element === el, pickable: t.isPickable, plugin: el.flow?.getClassName(), front: el.flow.front.asArray(), back: el.flow.back.asArray(),
            sampling: m.diffuseTexture.samplingMode, blend: m.needAlphaBlending(), lit: m.disableLighting };
    });
    check("a TrailMesh behind its parent, 3 x 61 vertices for sections=2 segments=60", got.cls == "TrailMesh" && got.vertices == 3 * 61 && got.generator && got.element && !got.pickable, JSON.stringify(got));
    check("src: the flowing look (TrailFlowPlugin), colours from 'r g b' and #hex", got.plugin == "TrailFlowPlugin" && got.front.join() == "0.96,0,0" && got.back.join() == "1,1,0" && got.blend && got.lit, JSON.stringify(got));
    check("sampling=\"nearest\"", got.sampling == 1, JSON.stringify(got));

    const plain = await page.evaluate(() => { const m = document.getElementById("plain").trail.material; return { e: m.emissiveColor.asArray(), a: m.alpha, blend: m.needAlphaBlending(), flow: document.getElementById("plain").flow }; });
    check("colour and opacity: an unlit trail of one colour", plain.e.join() == "0,1,0" && plain.a == 0.5 && plain.blend && !plain.flow, JSON.stringify(plain));
    check("a <garden-material> child is its material", await page.evaluate(() => document.getElementById("own").trail.material === document.getElementById("mat").material));

    // The head follows the mesh: move it and the last ring is round the new place.
    const head = async () => page.evaluate(() => {
        const t = document.getElementById("flow").trail, p = t.getVerticesData("position"), n = p.length / 3;
        let x = 0, z = 0;
        for (let i = n - 3; i < n; i++) { x += p[3 * i]; z += p[3 * i + 2]; }
        return { x: x / 3, z: z / 3 };
    });
    await page.evaluate(() => document.getElementById("box").mesh.position.set(4, 0.5, 2));
    await frames(3);
    let h = await head();
    check("the trail's head follows its mesh", Math.abs(h.x - 4) < 0.3 && Math.abs(h.z - 2) < 0.3, JSON.stringify(h));

    // A look change is in place; a shape change makes a new trail.
    const before = await page.evaluate(() => { const el = document.getElementById("flow"); window.__trail = el.trail; el.setAttribute("flow-speed", "0.8"); el.setAttribute("colour-front", "#0000ff"); });
    await frames(3);
    let live = await page.evaluate(() => { const el = document.getElementById("flow"); return { same: el.trail === window.__trail, speed: el.flow.speed, front: el.flow.front.asArray() }; });
    check("flow-speed and colours change in place", live.same && live.speed == 0.8 && live.front.join() == "0,0,1", JSON.stringify(live));
    await page.evaluate(() => document.getElementById("flow").setAttribute("segments", "30"));
    await page.waitForFunction(() => document.getElementById("flow").trail !== window.__trail, null, { timeout: 5000 });
    let rebuilt = await page.evaluate(() => ({ old: window.__trail.isDisposed(), vertices: document.getElementById("flow").trail.getTotalVertices() }));
    check("a shape change makes a new trail and drops the old", rebuilt.old && rebuilt.vertices == 3 * 31, JSON.stringify(rebuilt));

    // paused: the trail stops growing where it is.
    await page.evaluate(() => document.getElementById("flow").setAttribute("paused", ""));
    await frames(3);
    const frozen = await head();
    await page.evaluate(() => document.getElementById("box").mesh.position.set(-4, 0.5, -2));
    await frames(5);
    h = await head();
    check("paused: it stays where it is", Math.abs(h.x - frozen.x) < 1e-6 && Math.abs(h.z - frozen.z) < 1e-6, JSON.stringify({ frozen, h }));
    await page.evaluate(() => document.getElementById("flow").removeAttribute("paused"));
    await frames(5);
    h = await head();
    check("...and goes on when it goes", Math.abs(h.x + 4) < 0.3 && Math.abs(h.z + 2) < 0.3, JSON.stringify(h));

    // Removed: the trail and its own material go.
    const gone = await page.evaluate(async () => {
        const el = document.getElementById("plain"), t = el.trail, m = t.material;
        el.remove();
        await new Promise(r => setTimeout(r, 100));
        return { mesh: t.isDisposed(), material: !document.querySelector("garden-scene").scene.materials.includes(m) };
    });
    check("removed: its trail and material are disposed", gone.mesh && gone.material, JSON.stringify(gone));
});
