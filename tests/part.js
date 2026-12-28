// Browser test of <garden-part> (one named part of a loaded model as an element: its own
// physics body, transform and <garden-texture> lightmap on its own material, a joint between
// two parts, and the part handed back when the element goes), <garden-capsule>, and `walk`'s
// jump (walk-jump on Space, once per press, walk-gravity, garden-jump / garden-land).
// Run after a build: npm run test:part.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-physics gravity="0 -9.8 0"></garden-physics>
  <garden-camera type="arc" position="0 6 -12"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-ground id="floor" width="40" height="40" physics="static"></garden-ground>
  <garden-mesh-model id="box" src="/examples/assets/hinged-box.glb" position="6 0 0" loading-screen="false">
    <garden-part id="base" name="Base" physics="static" physics-shape="box">
      <garden-texture type="lightmap" src="/examples/assets/dunes.png" uv-set="1" level="1.6" shadow invert-y="false"></garden-texture>
    </garden-part>
    <garden-part id="lid" name="lidpanel" physics mass="1" physics-shape="box" scale="1 1 1"></garden-part>
  </garden-mesh-model>
  <garden-joint id="hinge" type="hinge" between="#base #lid" pivot-a="0 0.5 0" pivot-b="0 0 0"></garden-joint>
  <garden-capsule id="p" height="1.8" radius="0.4" position="0 0.9 0" walk walk-jump="1.5" walk-gravity="0 -18 0"></garden-capsule>
</garden-scene>`, async ({ page, check, frames, sceneTime }) => {
    await page.waitForFunction(() => ["base", "lid"].every(id => document.getElementById(id).physicsAggregate)
        && document.getElementById("p").walker?.controller, null, { timeout: 20000 });
    await frames(10);
    const parts = await page.evaluate(() => {
        const base = document.getElementById("base"), lid = document.getElementById("lid"), model = document.getElementById("box");
        const m = base.mesh.material;
        return {
            same: base.mesh == model.getPart("Base") && lid.mesh == model.getPart("LidPanel"),
            element: base.mesh.element?.id, lidElement: lid.mesh.element?.id,
            baseMotion: base.physicsAggregate.body.getMotionType(), lidMotion: lid.physicsAggregate.body.getMotionType(),
            lightmap: !!m.lightmapTexture, shadow: m.useLightmapAsShadowmap, level: m.lightmapTexture?.level, uv: m.lightmapTexture?.coordinatesIndex,
            kept: m.getClassName(), hinge: !!document.getElementById("hinge").constraint,
        };
    });
    check("each part is the model's own mesh, and its element the part's", parts.same && parts.element == "base" && parts.lidElement == "lid", JSON.stringify(parts));
    check("physics on a part: a static base, a dynamic lid", parts.baseMotion == 0 && parts.lidMotion == 2, JSON.stringify(parts));
    check("a <garden-texture> lightmap on the part's own (PBR) material: level, uv-set, shadow", parts.kept == "PBRMaterial" && parts.lightmap && parts.shadow && parts.level == 1.6 && parts.uv == 1, JSON.stringify(parts));
    check("a <garden-joint> between two parts", parts.hinge, JSON.stringify(parts));

    const hit = await page.evaluate(() => {
        const physics = document.querySelector("garden-physics"), BABYLON = window.BABYLON;
        const base = document.getElementById("base").mesh.getBoundingInfo().boundingBox.centerWorld;
        const h = physics.raycast(new BABYLON.Vector3(base.x, base.y, base.z - 10), base.clone());
        return h?.element?.id;
    });
    check("a raycast names the part's element", hit == "base" || hit == "lid", hit);

    await page.evaluate(() => document.getElementById("lid").remove());
    await frames(3);
    const gone = await page.evaluate(() => {
        const part = document.getElementById("box").getPart("LidPanel");
        return { body: !!part.physicsBody, disposed: part.isDisposed(), element: part.element?.id };
    });
    check("removing a part element takes its body, leaves the part, gives it back to the model", !gone.body && !gone.disposed && gone.element == "box", JSON.stringify(gone));

    // The capsule: a capsule mesh and body, and the jump.
    const shape = await page.evaluate(() => { const el = document.getElementById("p"); const b = el.mesh.getBoundingInfo().boundingBox.extendSize; return [b.x, b.y].map(n => +n.toFixed(2)); });
    check("<garden-capsule height radius>", shape[0] == 0.4 && shape[1] == 0.9, JSON.stringify(shape));
    await page.evaluate(() => {
        window.__jumps = [];
        const p = document.getElementById("p");
        p.addEventListener("garden-jump", e => __jumps.push("jump " + e.detail.height));
        p.addEventListener("garden-land", () => __jumps.push("land"));
    });
    const y = () => page.evaluate(() => document.getElementById("p").mesh.position.y);
    const start = await y();
    await page.keyboard.down("Space");
    let top = start;
    let inAir = false;
    for (let i = 0; i < 25; i++) {
        await sceneTime(40);
        top = Math.max(top, await y());
        inAir ||= await page.evaluate(() => document.getElementById("p").walker.inAir);
    }
    await sceneTime(1200); // landed, Space still held
    const held = await page.evaluate(() => __jumps.slice());
    await page.keyboard.up("Space");
    check("Space jumps about walk-jump high (1.5 m)", top - start > 1.2 && top - start < 1.8, `rose ${(top - start).toFixed(2)} m`);
    check("walker.inAir while up", inAir, String(inAir));
    check("garden-jump then garden-land, and a held Space doesn't jump again", JSON.stringify(held) == JSON.stringify(["jump 1.5", "land"]), JSON.stringify(held));
    // From where it stands now, which is a little higher than before its first jump.
    const base2 = await y();
    await page.evaluate(() => document.getElementById("p").walker.jump(0.5));
    let top2 = base2;
    for (let i = 0; i < 20; i++) { await sceneTime(40); top2 = Math.max(top2, await y()); }
    check("walker.jump(height) from code", top2 - base2 > 0.3 && top2 - base2 < 0.7, `rose ${(top2 - base2).toFixed(2)} m`);
});
