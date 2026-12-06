// Browser test of the god rays sample's pieces: <garden-god-rays> (a VolumetricLightScattering
// post-process from a mesh, its numbers live), <garden-texture procedural>, `billboard`,
// `has-alpha`, `bounding-box`, and <garden-boolean>'s chained cuts, keep-materials and transform.
// Run after a build: npm run test:god-rays.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" alpha="-1.570796" beta="1.2" radius="20" target="0 1 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-box id="slot1" size="8" position="-15 3 20" visible="false"></garden-box>
  <garden-box id="slot2" size="8" position="-15 3 20" rotation="0 45 0" visible="false"></garden-box>
  <garden-cylinder id="drum" height="10" diameter="11" tessellation="16" position="-15 3 20" visible="false">
    <garden-boolean id="cut" subtract="slot1 #slot2" position="15 -1 -20" scale="1 0.8 1">
      <garden-material><garden-texture id="bricks" type="diffuse" procedural="brick" resolution="128" procedural-number-of-bricks-width="20" procedural-brick-color="#a03020"></garden-texture></garden-material>
    </garden-boolean>
  </garden-cylinder>
  <garden-box id="a" size="4" position="5 0 0">
    <garden-boolean id="two" subtract="b" keep-materials position="0 0 5">
      <garden-material slot="0" colour="#663399"></garden-material>
      <garden-material slot="1" colour="#33cc33"></garden-material>
    </garden-boolean>
  </garden-box>
  <garden-box id="b" size="4" position="5 1 0" rotation="0 22.5 0"></garden-box>
  <garden-plane id="sun" size="2" position="0 2 0" billboard>
    <garden-material emissive-colour="#ffffff"><garden-texture type="diffuse" src="/examples/assets/dunes.png" has-alpha></garden-texture></garden-material>
  </garden-plane>
  <garden-plane id="card" size="1" position="3 0 0" billboard="y"></garden-plane>
  <garden-ground id="floor" width="50" height="50" position="0 -2 0" bounding-box></garden-ground>
  <garden-god-rays id="rays" source="#sun" samples="50" exposure="0.1" decay="0.96815" weight="0.98767" density="0.996"></garden-god-rays>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.waitForFunction(() => document.getElementById("rays").postProcesses.length && document.getElementById("cut").mesh && document.getElementById("two").mesh?.material?.subMaterials, null, { timeout: 15000 });
    await frames(10);
    const got = await page.evaluate(() => {
        const rays = document.getElementById("rays").postProcesses[0], sun = document.getElementById("sun").mesh;
        const cut = document.getElementById("cut").mesh, two = document.getElementById("two").mesh, bricks = document.getElementById("bricks").texture;
        return { cls: rays.getClassName(), mesh: rays.mesh === sun, samples: rays._volumetricLightScatteringPass ? null : null,
            exposure: rays.exposure, decay: rays.decay, weight: rays.weight, density: rays.density, camera: rays.getCamera() === document.querySelector("garden-scene").scene.activeCamera,
            cutAt: cut.position.asArray(), cutScale: cut.scaling.asArray().map(v => +v.toFixed(3)), cutFaces: cut.getTotalIndices() / 3,
            drumFaces: document.getElementById("drum").mesh.getTotalIndices() / 3,
            twoAt: two.position.asArray(), subs: two.material.subMaterials.map(m => m.diffuseColor.toHexString()), subMeshes: two.subMeshes.map(s => s.materialIndex),
            bricks: "numberOfBricksWidth" in bricks && "jointColor" in bricks, width: bricks.numberOfBricksWidth, brick: bricks.brickColor.toHexString(), size: bricks.getSize().width,
            billboard: sun.billboardMode, card: document.getElementById("card").mesh.billboardMode, alpha: sun.material.diffuseTexture.hasAlpha,
            box: document.getElementById("floor").mesh.showBoundingBox };
    });
    check("god rays: a VolumetricLightScatteringPostProcess from the source's mesh on the main camera", got.cls == "VolumetricLightScatteringPostProcess" && got.mesh && got.camera, JSON.stringify(got));
    check("god rays: exposure, decay, weight, density", got.exposure == 0.1 && got.decay == 0.96815 && got.weight == 0.98767 && got.density == 0.996, JSON.stringify(got));
    check("boolean: two cuts in turn, moved from the parent by position, scale multiplied", got.cutAt.join() == "0,2,0" && got.cutScale.join() == "1,0.8,1" && got.cutFaces > got.drumFaces, JSON.stringify(got));
    check("boolean keep-materials: the slot materials, both used", got.twoAt.join() == "5,0,5" && got.subs.join() == "#663399,#33CC33" && new Set(got.subMeshes).size == 2, JSON.stringify(got));
    check("procedural=\"brick\": a BrickProceduralTexture with its settings", got.bricks && got.width == 20 && got.brick == "#A03020" && got.size == 128, JSON.stringify(got));
    check("billboard (all, and y) and has-alpha", got.billboard == 7 && got.card == 2 && got.alpha, JSON.stringify(got));
    check("bounding-box", got.box, JSON.stringify(got));

    await page.evaluate(() => { window.__rays = document.getElementById("rays").postProcesses[0]; document.getElementById("rays").setAttribute("exposure", "0.4"); });
    await frames(3);
    const live = await page.evaluate(() => { const pp = document.getElementById("rays").postProcesses[0]; return { same: pp === window.__rays, exposure: pp.exposure }; });
    check("exposure changes in place", live.same && live.exposure == 0.4, JSON.stringify(live));

    const gone = await page.evaluate(async () => {
        const el = document.getElementById("rays"), pp = el.postProcesses[0], camera = pp.getCamera();
        el.remove();
        await new Promise(r => setTimeout(r, 100));
        return { left: camera._postProcesses.filter(Boolean).includes(pp), list: el.postProcesses.length };
    });
    check("removed: off the camera", !gone.left && gone.list == 0, JSON.stringify(gone));
});
