// Browser test of the particle and lighting pieces of the fire and GPU particle samples:
// <garden-particle gpu> (a GPUParticleSystem, active-count), emitter-shape, an `effect` set
// from `effects-url` moved to `emitter`; <garden-pipeline bloom-scale>; and a physically based
// <garden-material metallic roughness>. Run after a build: npm run test:particles-gpu.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" alpha="1" beta="0.8" radius="20" target="0 0 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-box id="fountain" size="0.1">
    <garden-particle id="gpu" gpu capacity="100000" active-count="20000" emitrate="5000" emitter-shape="sphere 1"
        url="/examples/assets/dunes.png" maxlifetime="2" event="load"></garden-particle>
  </garden-box>
  <garden-particle id="cone" emitter="3 0 0" emitter-shape="cone 0.5 30" url="/examples/assets/dunes.png" event="load"></garden-particle>
  <garden-pipeline bloom="1" bloom-scale="0.25"></garden-pipeline>
  <garden-plane id="floor" size="10" rotation="90 0 0"><garden-material colour="#333333" metallic="0" roughness="0.8" back-faces></garden-material></garden-plane>
</garden-scene>`, async ({ page, check, frames, open }) => {
    await page.waitForFunction(() => document.getElementById("gpu").particleSystem && document.getElementById("cone").particleSystem);
    await frames(30);
    const got = await page.evaluate(() => {
        const gpu = document.getElementById("gpu"), ps = gpu.particleSystem, cone = document.getElementById("cone").particleSystem;
        const pipeline = document.querySelector("garden-pipeline").pipeline, floor = document.getElementById("floor").mesh.material;
        return { cls: ps.getClassName(), onGpu: gpu.onGpu, capacity: ps.getCapacity(), active: ps.activeParticleCount,
            shape: ps.particleEmitterType.getClassName(), radius: ps.particleEmitterType.radius, started: ps.isStarted(),
            cone: cone.particleEmitterType.getClassName(), coneAngle: +(cone.particleEmitterType.angle * 180 / Math.PI).toFixed(1),
            bloomScale: pipeline.bloomScale, pbr: floor.getClassName(), metallic: floor.metallic, roughness: floor.roughness, culling: floor.backFaceCulling };
    });
    check("gpu: a GPUParticleSystem with its capacity and active-count", got.cls == "GPUParticleSystem" && got.onGpu && got.capacity == 100000 && got.active == 20000 && got.started, JSON.stringify(got));
    check("emitter-shape=\"sphere 1\" and \"cone 0.5 30\"", got.shape == "SphereParticleEmitter" && got.radius == 1 && got.cone == "ConeParticleEmitter" && got.coneAngle == 30, JSON.stringify(got));
    check("<garden-pipeline bloom-scale>", got.bloomScale == 0.25, JSON.stringify(got));
    check("metallic/roughness: a PBRMetallicRoughnessMaterial", got.pbr == "PBRMetallicRoughnessMaterial" && got.metallic == 0 && got.roughness == 0.8 && !got.culling, JSON.stringify(got));

    await page.evaluate(() => document.getElementById("gpu").setAttribute("active-count", "5000"));
    await frames(5);
    check("active-count changes (the system is built again)", await page.evaluate(() => document.getElementById("gpu").particleSystem.activeParticleCount) == 5000);

    // effects-url: Babylon's sets from the game's own folder. The set served here is one
    // system made in the page, so the test asks nothing of Babylon's server.
    const json = await page.evaluate(() => {
        const scene = document.querySelector("garden-scene").scene, B = window.BABYLON;
        const ps = new B.ParticleSystem("own-fire", 100, scene);
        ps.particleTexture = new B.Texture("/examples/assets/dunes.png", scene);
        const set = { systems: [ps.serialize()] };
        ps.dispose();
        return JSON.stringify(set);
    });
    const requested = [];
    await page.route("**/own-sets/systems/*.json", route => { requested.push(route.request().url()); route.fulfill({ status: 200, contentType: "application/json", body: json }); });
    await page.evaluate(() => {
        const el = document.createElement("garden-particle");
        el.id = "fire";
        el.setAttribute("effect", "fire");
        el.setAttribute("effects-url", "/own-sets/");
        el.setAttribute("emitter", "1 2 3");
        document.querySelector("garden-scene").appendChild(el);
    });
    await page.waitForFunction(() => document.getElementById("fire").effectSet, null, { timeout: 10000 });
    const fire = await page.evaluate(() => { const s = document.getElementById("fire").effectSet.systems[0]; return { name: s.name, emitter: s.emitter.asArray() }; });
    check("effect from effects-url, moved to emitter", requested.length == 1 && /\/own-sets\/systems\/fire\.json$/.test(requested[0]) && fire.name == "own-fire" && fire.emitter.join() == "1,2,3", JSON.stringify({ requested, fire }));
});
