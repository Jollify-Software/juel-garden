// Browser test of `outline` and <garden-outline>: Babylon's SelectionOutlineLayer round a mesh
// always, while the pointer is over it, or when tapped (Shift adds or takes off; a tap on nothing
// clears); a model is outlined whole; colour and thickness; garden-outline events; removal.
// Run after a build: npm run test:outline.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" alpha="-1.5708" beta="1.5708" radius="14" target="0 0 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-outline colour="#00ffff" thickness="3"></garden-outline>
  <garden-box id="always" size="1.5" position="-4.5 2 0" outline></garden-box>
  <garden-box id="hover" size="1.5" position="-1.5 2 0" outline="hover"></garden-box>
  <garden-box id="a" size="1.5" position="1.5 2 0" outline="pick"></garden-box>
  <garden-box id="b" size="1.5" position="4.5 2 0" outline="pick"></garden-box>
  <garden-mesh-model id="model" src="/examples/assets/hinged-box.glb" position="0 -2.5 0" outline="pick" loading-screen="false"></garden-mesh-model>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.waitForFunction(() => document.getElementById("model").getPart?.("Base"));
    await frames(5);
    const state = () => page.evaluate(() => {
        const scene = document.querySelector("garden-scene").scene;
        const layer = scene.effectLayers.find(l => l.getClassName() == "SelectionOutlineLayer");
        return { outlined: customElements.get("garden-outline").outlined(scene).map(e => e.id).sort().join(),
            colour: layer?.outlineColor.toHexString(), thickness: layer?.outlineThickness, selected: layer?._selection?.length ?? null };
    });
    // Screen point of an element's middle.
    const at = id => page.evaluate(id => {
        const el = document.getElementById(id), scene = document.querySelector("garden-scene").scene, BABYLON = window.BABYLON;
        const node = id == "model" ? el.getPart("Base") : el.mesh;
        const c = node.getBoundingInfo().boundingBox.centerWorld, engine = scene.getEngine();
        const p = BABYLON.Vector3.Project(c, BABYLON.Matrix.Identity(), scene.getTransformMatrix(),
            scene.activeCamera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight()));
        const rect = engine.getRenderingCanvas().getBoundingClientRect();
        return { x: rect.left + p.x * rect.width / engine.getRenderWidth(), y: rect.top + p.y * rect.height / engine.getRenderHeight() };
    }, id);
    let s = await state();
    check("<garden-outline colour thickness>; outline (bare) is always on", s.colour == "#00FFFF" && s.thickness == 3 && s.outlined == "always", JSON.stringify(s));

    let p = await at("hover");
    await page.mouse.move(p.x, p.y);
    await frames(3);
    s = await state();
    check("outline=\"hover\": on while the pointer is over it", s.outlined == "always,hover", JSON.stringify(s));
    await page.mouse.move(5, 5);
    await frames(3);
    check("…and off when it leaves", (await state()).outlined == "always");

    await page.evaluate(() => { window.__events = []; document.addEventListener("garden-outline", e => __events.push(e.target.id + " " + e.detail.on)); });
    // Quick taps (Babylon calls the second a double tap) count as taps.
    p = await at("a");
    await page.mouse.click(p.x, p.y);
    await frames(3);
    check("outline=\"pick\": a tap outlines it", (await state()).outlined == "a,always");
    p = await at("b");
    await page.keyboard.down("Shift");
    await page.mouse.click(p.x, p.y);
    await frames(3);
    check("Shift-tap adds another", (await state()).outlined == "a,always,b");
    p = await at("a");
    await page.mouse.click(p.x, p.y);
    await page.keyboard.up("Shift");
    await frames(3);
    check("Shift-tap on an outlined one takes it off", (await state()).outlined == "always,b");
    p = await at("model");
    await page.mouse.click(p.x, p.y);
    await frames(3);
    s = await state();
    check("a tap on a model's part outlines the model (alone)", s.outlined == "always,model", JSON.stringify(s));
    await page.mouse.click(5, 5);
    await frames(3);
    check("a tap on nothing clears the picks", (await state()).outlined == "always");
    const events = await page.evaluate(() => __events);
    check("garden-outline events", events.join() == "a true,b true,a false,b false,model true,model false", events.join());

    await page.evaluate(() => { document.getElementById("always").remove(); document.getElementById("a").setAttribute("outline", "always"); });
    await frames(3);
    check("removed: no outline; changed to always: on", (await state()).outlined == "a");
});
