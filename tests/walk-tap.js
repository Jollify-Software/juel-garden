// Browser test of tap-to-walk (`walk-tap`, src/Behaviours/TapToWalk.ts): a tap on the ground
// walks the walker there and stops it, with the ring; a tap on a thing walks up to it; a
// finger held down walks towards it and the camera lets go of that finger; a drag turns a
// free-look camera and doesn't walk; a key takes over; `walk-tap="touch"` ignores a mouse;
// `mode = "never"` stops listening; `garden-walk-tap` can be cancelled. Run after a build:
// npm run test:walk-tap.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="follow" target="#p" free-look radius="7" height-offset="4" look-pad="never"></garden-camera>
  <garden-light></garden-light>
  <garden-ground id="g" width="60" height="60" position="0 0 0"></garden-ground>
  <garden-box id="post" width="0.6" height="2" depth="0.6" position="5 1 8"></garden-box>
  <garden-box id="p" width="0.6" height="1.8" depth="0.4" position="0 0.9 0" walk walk-joystick="never"
      walk-tap="touch" walk-tap-ground="#g" walk-tap-colour="#ffcf5a"></garden-box>
</garden-scene>`, async ({ page, check }) => {
    // Where a world point is on the page (CSS px), from the camera as it is now.
    const screenOf = (x, y, z) => page.evaluate(([x, y, z]) => {
        const scene = document.querySelector("garden-scene").scene, cam = scene.activeCamera, engine = scene.getEngine();
        const w = engine.getRenderWidth(), h = engine.getRenderHeight();
        const v = BABYLON.Vector3.Project(new BABYLON.Vector3(x, y, z), BABYLON.Matrix.Identity(), scene.getTransformMatrix(), cam.viewport.toGlobal(w, h));
        const r = engine.getRenderingCanvas().getBoundingClientRect();
        return { x: r.left + v.x * r.width / w, y: r.top + v.y * r.height / h };
    }, [x, y, z]);
    const get = () => page.evaluate(() => {
        const el = document.getElementById("p"), m = el.mesh, t = el.walker.tap;
        return { x: +m.position.x.toFixed(2), z: +m.position.z.toFixed(2), speed: +el.walker.speed.toFixed(2),
            walking: t.walking, holding: t.holding, marker: !!t.marker && t.marker.isEnabled(),
            orbit: document.querySelector("garden-camera").camera.orbitAngle };
    });
    const settle = async (ms = 4000) => {
        const end = Date.now() + ms;
        while (Date.now() < end) { if (!(await get()).walking) return; await page.waitForTimeout(100); }
    };
    await page.evaluate(() => {
        window.arrived = 0; window.tapped = [];
        const p = document.getElementById("p");
        p.addEventListener("garden-walk-arrive", () => window.arrived++);
        p.addEventListener("garden-walk-tap", e => window.tapped.push(e.detail.kind));
    });
    await page.waitForTimeout(500);

    // A tap on the ground.
    let at = await screenOf(2, 0, 4);
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(150);
    let a = await get();
    check("a tap on the ground sets off, with the ring showing", a.walking && a.marker, JSON.stringify(a));
    await settle();
    await page.waitForTimeout(500);
    a = await get();
    check("…walks there and stops", Math.hypot(a.x - 2, a.z - 4) < 0.45 && a.speed < 0.05 && !a.walking, JSON.stringify(a));
    check("…fires garden-walk-tap (ground) and garden-walk-arrive", await page.evaluate(() => window.arrived == 1 && window.tapped[0] == "ground"));
    check("…and the ring fades away", !a.marker, JSON.stringify(a));

    // The ground named by walk-tap-ground takes taps even when it isn't pickable (big grounds
    // often aren't, to keep the scene's own picking cheap).
    await page.evaluate(() => { const s = document.querySelector("garden-scene").scene; const g = document.getElementById("g"); const mesh = g.getNode?.() ?? s.getMeshByName("g"); if (mesh) mesh.isPickable = false; window.groundWasPickable = !!mesh; });
    at = await screenOf(0.5, 0, 2);
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(150);
    a = await get();
    check("an unpickable walk-tap-ground still takes taps", (await page.evaluate(() => window.groundWasPickable)) && a.walking, JSON.stringify(a));
    await settle();
    await page.evaluate(() => { const s = document.querySelector("garden-scene").scene; const g = document.getElementById("g"); const mesh = g.getNode?.() ?? s.getMeshByName("g"); if (mesh) mesh.isPickable = true; });
    await page.waitForTimeout(300);

    // A tap on a thing walks up to it and stops short.
    at = await screenOf(5, 1, 8);
    await page.touchscreen.tap(at.x, at.y);
    await settle(5000);
    await page.waitForTimeout(400);
    a = await get();
    const gap = Math.hypot(a.x - 5, a.z - 8);
    check("a tap on a thing walks up to it, stopping about walk-tap-near short", gap > 0.7 && gap < 1.4,
        `gap ${gap.toFixed(2)}, kinds ${JSON.stringify(await page.evaluate(() => window.tapped))}`);

    // A drag turns the camera and doesn't walk.
    const cdp = await page.context().newCDPSession(page);
    const before = await get();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 400, y: 400, id: 1 }] });
    for (let d = 20; d <= 200; d += 20)
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 400 + d, y: 400, id: 1 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(600);
    let after = await get();
    check("a drag turns the free-look camera and doesn't walk",
        Math.abs(after.orbit - before.orbit) > 0.3 && Math.hypot(after.x - before.x, after.z - before.z) < 0.05 && !after.walking,
        JSON.stringify([before, after]));

    // A finger held down walks towards the ground under it, and the camera lets it go.
    // 4 m ahead of the walker the way the camera now looks (the drag turned it, so a fixed
    // world offset can land behind the camera, off the screen).
    const ahead = await page.evaluate(() => {
        const f = document.querySelector("garden-scene").scene.activeCamera.getForwardRay().direction, l = Math.hypot(f.x, f.z);
        return { x: f.x / l * 4, z: f.z / l * 4 };
    });
    at = await screenOf(a.x + ahead.x, 0, a.z + ahead.z);
    const pick = await page.evaluate(([x, y]) => !!document.getElementById("p").walker.tap.pickAt(x, y), [at.x, at.y]);
    check("the held point is on the ground on screen", pick && at.x > 0 && at.x < 1000 && at.y > 0 && at.y < 700, JSON.stringify(at));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y, id: 2 }] });
    await page.waitForTimeout(900);
    const orbitHeld = (await get()).orbit;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x + 60, y: at.y, id: 2 }] });
    await page.waitForTimeout(300);
    let held = await get();
    check("a finger held down walks", held.holding && held.walking && held.speed > 0.5, JSON.stringify(held));
    check("…and moving it doesn't turn the camera (the walker has that finger)", Math.abs(held.orbit - orbitHeld) < 0.01, `${orbitHeld} -> ${held.orbit}`);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await settle(6000);
    check("lifted, it carries on to where the finger was and stops", !(await get()).holding && !(await get()).walking);

    // A key takes over from a tap.
    a = await get();
    at = await screenOf(a.x + 6, 0, a.z + 6);
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(200);
    await page.keyboard.down("s");
    await page.waitForTimeout(100);
    await page.keyboard.up("s");
    check("a key takes over from a tap", !(await get()).walking);

    // walk-tap="touch": a mouse click only looks; mode never ignores fingers; a cancelled tap stays put.
    await page.waitForTimeout(500);
    a = await get();
    at = await screenOf(a.x + 3, 0, a.z + 3);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(300);
    check("walk-tap=\"touch\" ignores a mouse click", !(await get()).walking);
    await page.evaluate(() => document.getElementById("p").walker.tap.mode = "never");
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(300);
    check("mode = \"never\" ignores a tap", !(await get()).walking);
    await page.evaluate(() => {
        const p = document.getElementById("p");
        p.walker.tap.mode = "touch";
        p.addEventListener("garden-walk-tap", e => e.preventDefault(), { once: true });
    });
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(300);
    check("garden-walk-tap's preventDefault() keeps it still", !(await get()).walking);

    // go() from code, slowly, without the ring.
    await page.evaluate(() => {
        const p = document.getElementById("p"), m = p.mesh.position;
        p.walker.tap.go(new BABYLON.Vector3(m.x, 0, m.z + 3), { speed: 0.5, marker: false });
    });
    await page.waitForTimeout(700);
    a = await get();
    check("go() walks there from code at the speed asked, without the ring", a.walking && a.speed > 0.5 && a.speed < 1.4 && !a.marker, JSON.stringify(a));
});
