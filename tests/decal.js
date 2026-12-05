// Browser test of <garden-decal>: a placed decal (at, normal) on its parent mesh, and a brush
// following the pointer over its targets, stamping on a click (garden-decal event), turned by
// `angle`, with its projector box; removal takes the stamps off. Also <garden-environment
// position>. Run after a build: npm run test:decal.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" alpha="-1.570796" beta="1.570796" radius="12" target="0 0 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-environment position="1 -3 0" ground-size="40" sky-size="60"></garden-environment>
  <garden-box id="crate" size="3">
    <garden-decal id="brush" brush size="1 1 4" projector="2" src="/examples/assets/dunes.png"></garden-decal>
  </garden-box>
  <garden-box id="block" size="2" position="5 0 0">
    <garden-decal id="placed" at="5 0 -1" normal="0 0 -1" size="1 1 1" src="/examples/assets/dunes.png"></garden-decal>
  </garden-box>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.waitForFunction(() => document.getElementById("placed").decal && document.querySelector("garden-environment").helper?.rootMesh, null, { timeout: 15000 });
    await frames(5);
    const placed = await page.evaluate(() => {
        const d = document.getElementById("placed").decal, block = document.getElementById("block").mesh;
        const env = document.querySelector("garden-environment").helper;
        return { parent: d.parent === block, faces: d.getTotalIndices() / 3, decal: d.isDecal, mat: !!d.material?.diffuseTexture, z: d.material.zOffset,
            root: env.rootMesh.position.asArray(), ground: +(env.ground.getBoundingInfo().boundingBox.extendSize.x * 2).toFixed(2) };
    });
    check("a placed decal: on its parent's mesh (local, so it moves with it), with its picture", placed.parent && placed.faces > 0 && placed.mat && placed.z == -2, JSON.stringify(placed));
    check("<garden-environment position>: centred there, at exactly ground-size", placed.root.join() == "1,-3,0" && placed.ground == 40, JSON.stringify(placed));

    // The brush: over the crate it shows the decal and the projector; a click stamps.
    const centre = await page.evaluate(() => { const r = document.querySelector("garden-scene").scene.getEngine().getRenderingCanvas().getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.move(centre.x - 5, centre.y + 5);
    await page.mouse.move(centre.x, centre.y);
    await frames(3);
    let brush = await page.evaluate(() => { const el = document.getElementById("brush"); return { decal: !!el.decal && el.decal.isVisible, parent: el.decal?.parent === document.getElementById("crate").mesh, projector: el.projectorBox?.visibility, scale: el.projectorBox?.scaling.asArray() }; });
    check("brush: the decal under the pointer, and the projector box (size)", brush.decal && brush.parent && brush.projector == 1 && brush.scale.join() == "1,1,4", JSON.stringify(brush));

    await page.evaluate(() => { window.__stamps = []; document.addEventListener("garden-decal", e => window.__stamps.push({ mesh: e.detail.mesh.element?.id, point: e.detail.point.asArray().map(v => +v.toFixed(2)) })); });
    await page.mouse.click(centre.x, centre.y);
    await frames(3);
    let stamped = await page.evaluate(() => ({ events: window.__stamps, stamps: document.getElementById("brush").stamps.length }));
    check("a click stamps a copy and fires garden-decal", stamped.stamps == 1 && stamped.events.length == 1 && stamped.events[0].mesh == "crate" && stamped.events[0].point[2] == -1.5, JSON.stringify(stamped));

    // angle re-projects the brush where it is (a new mesh).
    await page.evaluate(() => { window.__d = document.getElementById("brush").decal; document.getElementById("brush").setAttribute("angle", "45"); });
    await frames(3);
    let turned = await page.evaluate(() => { const el = document.getElementById("brush"); return { fresh: el.decal !== window.__d, roll: +(el.projectorBox.rotation.z * 180 / Math.PI).toFixed(1) }; });
    check("angle re-projects it and turns the projector", turned.fresh && turned.roll == 45, JSON.stringify(turned));

    // Off the crate: hidden.
    await page.mouse.move(5, 5);
    await frames(3);
    brush = await page.evaluate(() => { const el = document.getElementById("brush"); return { visible: el.decal?.isVisible, projector: el.projectorBox?.visibility }; });
    check("off the targets: the decal and projector hide", brush.visible === false && brush.projector == 0, JSON.stringify(brush));

    // Removed: decal, stamps and projector go.
    const gone = await page.evaluate(async () => {
        const el = document.getElementById("brush"), stamp = el.stamps[0], box = el.projectorBox;
        el.remove();
        await new Promise(r => setTimeout(r, 100));
        return { stamp: stamp.isDisposed(), box: box.isDisposed() };
    });
    check("removed: its stamps and projector are disposed", gone.stamp && gone.box, JSON.stringify(gone));
});
