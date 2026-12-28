// Browser test of what must hold on slow, uneven frames (a busy phone or headset): a long frame's
// physics is taken in short steps, so a still stack stays straight; `timestep` and a page's own
// sub-step are left alone; a jump isn't taken for a landing. Frames are held up by a busy wait.
// Run after a build: npm run test:slow-frames.
const { run } = require("./harness");

const html = physics => `
<garden-scene>
  <garden-physics ${physics}></garden-physics>
  <garden-camera type="arc" position="0 4 -14"></garden-camera>
  <garden-light></garden-light>
  <garden-ground width="40" height="40" physics="static"></garden-ground>
  <garden-box id="stack" size="1" position="-1 0.5 5" grid="3 2 2" grid-spacing="1 1 1.5" physics mass="1"></garden-box>
  <garden-capsule id="p" height="1.8" radius="0.4" position="0 0.9 0" walk walk-jump="1.5" walk-gravity="0 -18 0"></garden-capsule>
</garden-scene>`;

run(html(""), async ({ page, check, sceneTime, open }) => {
    const ready = () => page.waitForFunction(() => document.getElementById("stack").physicsAggregate && document.getElementById("p").walker?.controller, null, { timeout: 20000 });
    // The steps the world takes for a frame of each length.
    const steps = lengths => page.evaluate(lengths => {
        const engine = document.querySelector("garden-scene").scene.getPhysicsEngine(), plugin = engine.getPhysicsPlugin(), real = plugin.executeStep;
        const taken = lengths.map(length => { const list = []; plugin.executeStep = d => list.push(+d.toFixed(4)); engine._step(length); return list; });
        plugin.executeStep = real;
        return taken;
    }, lengths);
    await ready();
    const [quick, slow, stall] = await steps([0.0167, 0.1, 3]);
    check("a frame at 60 a second is one step", quick.join() == "0.0167", quick.join());
    check("a long frame is several short ones, that add up to it", slow.length == 5 && slow.every(s => s == 0.02), slow.join());
    check("a stall counts for a tenth of a second, as Babylon has it", stall.join() == slow.join(), stall.join());
    await page.evaluate(() => document.querySelector("garden-scene").scene.getPhysicsEngine().setSubTimeStep(50));
    check("a page's own sub-step is left alone", (await steps([0.05]))[0].join() == "0.05");
    await page.evaluate(() => document.querySelector("garden-scene").scene.getPhysicsEngine().setSubTimeStep(0));

    // Every fourth frame takes 150 ms, the rest are quick.
    const tilt = await page.evaluate(() => new Promise(resolve => {
        const scene = document.querySelector("garden-scene").scene, stack = document.getElementById("stack").mesh;
        let frame = 0, worst = 0;
        const slow = scene.onBeforeRenderObservable.add(() => { if (frame++ % 4 == 0) for (const t = performance.now(); performance.now() - t < 150;); });
        const look = scene.onAfterRenderObservable.add(() => {
            for (const w of stack.thinInstanceGetWorldMatrices()) {
                const up = BABYLON.Vector3.TransformNormal(BABYLON.Vector3.Up(), w).normalize();
                worst = Math.max(worst, Math.acos(Math.min(1, up.y)) * 180 / Math.PI);
            }
            if (frame < 90) return;
            scene.onBeforeRenderObservable.remove(slow); scene.onAfterRenderObservable.remove(look);
            resolve(+worst.toFixed(2));
        });
    }));
    check("a still stack of boxes stays straight on uneven frames", tilt < 0.5, `leaned ${tilt} degrees`);

    const jump = await page.evaluate(() => new Promise(resolve => {
        const scene = document.querySelector("garden-scene").scene, el = document.getElementById("p"), from = el.mesh.position.y, heard = [];
        let top = from, frame = 0;
        el.addEventListener("garden-jump", () => heard.push("jump"));
        el.addEventListener("garden-land", () => heard.push("land"));
        scene.onBeforeRenderObservable.add(() => { for (const t = performance.now(); performance.now() - t < 130;); });
        scene.onAfterRenderObservable.add(() => { top = Math.max(top, el.mesh.position.y); if (++frame == 40) resolve({ rose: +(top - from).toFixed(2), heard }); });
        el.walker.jump(1.5);
    }));
    check("a jump on slow frames leaves the ground, and lands once", jump.rose > 0.9 && jump.heard.join() == "jump,land", JSON.stringify(jump));

    await open(html('timestep="0.01"'));
    await ready();
    check("`timestep` is still one fixed step a frame", (await steps([0.1]))[0].length == 1);
});
