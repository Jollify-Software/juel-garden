// Browser test of <garden-material water>: Babylon's WaterMaterial, its numbers, a bump
// texture child, what it reflects (a selector, or bare for everything else), and the look
// changing in place. Run after a build: npm run test:water-material.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" alpha="4.712389" beta="0.785398" radius="30" target="0 0 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-box id="rock" size="2" position="0 2 0"></garden-box>
  <garden-sphere id="buoy" diameter="1" position="4 1 0"></garden-sphere>
  <garden-ground id="sea" width="40" height="40" subdivisions="16">
    <garden-material id="water" water render-size="256" colour="0.1 0.1 0.6" colour-blend="0.3" wind-force="-15" wind-direction="1 1"
        wave-height="1.3" wave-length="0.1" bump-height="0.1" reflect="#rock">
      <garden-texture type="bump" src="/examples/assets/dunes.png"></garden-texture>
    </garden-material>
  </garden-ground>
  <garden-ground id="pond" width="10" height="10" position="30 0 0">
    <garden-material id="all" water reflect></garden-material>
  </garden-ground>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.waitForFunction(() => document.getElementById("sea").mesh?.material?.getClassName() == "WaterMaterial"
        && document.getElementById("water").material.getRenderList().length > 0 && document.getElementById("all").material.getRenderList().length > 0, null, { timeout: 15000 });
    await frames(10);
    const got = await page.evaluate(() => {
        const m = document.getElementById("water").material;
        return { colour: m.waterColor.asArray(), blend: m.colorBlendFactor, wind: m.windForce, dir: [m.windDirection.x, m.windDirection.y],
            height: m.waveHeight, length: m.waveLength, bump: m.bumpHeight, size: m.renderTargetSize.x,
            bumpTex: !!m.bumpTexture && m.bumpTexture === document.querySelector("#water garden-texture").texture,
            list: m.getRenderList().map(x => x.element?.id ?? x.name), worn: document.getElementById("sea").mesh.material === m };
    });
    check("a WaterMaterial with the numbers and colour", got.worn && JSON.stringify(got.colour.map(c => +c.toFixed(2))) == "[0.1,0.1,0.6]" && got.blend == 0.3 && got.wind == -15
        && got.dir.join() == "1,1" && got.height == 1.3 && got.length == 0.1 && got.bump == 0.1 && got.size == 256, JSON.stringify(got));
    check("a <garden-texture type=\"bump\"> child is its bump map", got.bumpTex, JSON.stringify(got));
    check("reflect=\"#rock\": just the rock", got.list.join() == "rock", JSON.stringify(got));
    const all = await page.evaluate(() => document.getElementById("all").material.getRenderList().map(x => x.element?.id ?? x.name));
    check("bare reflect: every other mesh, not its own water", all.includes("rock") && all.includes("buoy") && all.includes("sea") && !all.includes("pond"), JSON.stringify(all));

    const before = await page.evaluate(() => { window.__water = document.getElementById("water").material; const el = document.getElementById("water"); el.setAttribute("wind-force", "5"); el.setAttribute("colour", "#00ff00"); el.setAttribute("wind-direction", "0 -1"); });
    await frames(5);
    const live = await page.evaluate(() => { const m = document.getElementById("water").material; return { same: m === window.__water, wind: m.windForce, colour: m.waterColor.asArray(), dir: [m.windDirection.x, m.windDirection.y] }; });
    check("wind-force, colour and wind-direction change in place", live.same && live.wind == 5 && live.colour.join() == "0,1,0" && live.dir.join() == "0,-1", JSON.stringify(live));

    await page.evaluate(() => document.getElementById("water").setAttribute("reflect", "#buoy"));
    await page.waitForFunction(() => { const m = document.getElementById("sea").mesh.material; return m !== window.__water && m.getRenderList?.().length; }, null, { timeout: 10000 });
    const after = await page.evaluate(() => ({ list: document.getElementById("sea").mesh.material.getRenderList().map(x => x.element?.id), old: !document.querySelector("garden-scene").scene.materials.includes(window.__water) }));
    check("a new reflect: a new material reflecting the buoy, the old one gone", after.list.join() == "buoy" && after.old, JSON.stringify(after));
});
