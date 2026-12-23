// Browser test of <garden-stairs railing>: none unless asked for, up the side asked for whichever way the flight bends,
// standing on the steps, kept when a doorway cuts the stairs, gone when switched off, and (with `collisions`) in a
// camera's way at the side but not up the middle, even of the narrowest flight a plan gives (0.9 m).
// Run after a build: node tests/stairs-railing.js (a picture goes to its temp folder)
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(os.tmpdir(), "juel-garden-stairs-railing");
const ORIGIN = "http://juel-garden.test";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const TYPES = { ".js": "text/javascript", ".wasm": "application/wasm" };
const PAGE = `<!doctype html><body style="margin:0"><script src="/dist/juel-garden.js"></script>
<garden-scene style="width:100vw;height:100vh;display:block"><garden-camera type="free" collisions fall="5" position="4 9 -14" target="4 1 4"></garden-camera><garden-light></garden-light>
<garden-ground width="80" height="80" colour="#88aa77" collisions></garden-ground>
<garden-stairs id="plain" position="-14 0 0" width="2" height="3" depth="6" collisions></garden-stairs>
<garden-stairs id="both" position="-6 0 0" width="2" height="3" depth="6" railing="both" collisions></garden-stairs>
<garden-stairs id="narrow" position="0 0 0" width="0.9" height="3" depth="6" railing collisions></garden-stairs>
<garden-stairs id="curvedright" position="6 0 0" width="1.6" height="3" curvature="120" inner-radius="2" railing="right" collisions></garden-stairs>
<garden-stairs id="curvedleft" position="18 0 0" width="0.9" height="3" curvature="200" inner-radius="0.6" turn="left" railing="both" collisions></garden-stairs>
</garden-scene></body>`;

const results = [];
function check(name, ok, info = "") {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info ? "  -- " + info : ""}`);
}
const limit = setTimeout(() => { console.log("FAIL  ran past its time limit"); process.exit(1); }, 75000);

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: [...require("./gpu").GPU_ARGS] });
    try {
        const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
        await page.route(ORIGIN + "/**", route => {
            const at = new globalThis.URL(route.request().url()).pathname, f = path.join(ROOT, at);
            if (at == "/") return route.fulfill({ status: 200, body: PAGE, contentType: "text/html" });
            if (!f.startsWith(ROOT) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
            route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || "application/octet-stream" });
        });
        const errors = [];
        page.on("pageerror", e => errors.push(e.message));
        await page.goto(ORIGIN + "/", { waitUntil: "load" });
        await page.waitForFunction(() => document.querySelector("garden-scene").scene?.getFrameId() > 20, null, { timeout: 30000 });
        await page.waitForTimeout(500);

        const rails = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("garden-stairs")].map(el => {
            const kids = el.mesh.getChildMeshes(), rail = kids.find(m => m.name == "stairs-railing"), guard = kids.find(m => m.name == "stairs-guard");
            if (!rail) return [el.id, null];
            const v = rail.getVerticesData("position"), own = el.mesh.getBoundingInfo().boundingBox;
            const xs = v.filter((_, i) => i % 3 == 0), ys = v.filter((_, i) => i % 3 == 1);
            return [el.id, { x: [Math.min(...xs), Math.max(...xs)].map(n => +n.toFixed(2)), y: [Math.min(...ys), Math.max(...ys)].map(n => +n.toFixed(2)), flight: +own.maximum.y.toFixed(2), stops: guard.checkCollisions, seen: guard.isVisible }];
        })));
        const first = await rails();
        check("no railing unless it's asked for", first.plain === null);
        check("both: up each side, just inside the steps, from the first step to a handrail above the top", first.both && Math.abs(first.both.x[0] + .98) < .02 && Math.abs(first.both.x[1] - .98) < .02 && first.both.y[0] >= .19 && Math.abs(first.both.y[1] - 3.93) < .03, JSON.stringify(first.both));
        check("the flight's own mesh is no bigger for it (what a floor's opening is cut from)", first.both?.flight === 3);
        check("the unseen guard stops a camera, and isn't seen", first.both?.stops === true && first.both?.seen === false);
        check("curved to the right, railing on the right: along the inner end only", first.curvedright && first.curvedright.x[0] > -.5, JSON.stringify(first.curvedright));

        // Which side, measured: every handrail point is the inner radius from the middle of the curve.
        const inner = await page.evaluate(() => {
            const el = document.getElementById("curvedright"), v = el.mesh.getChildMeshes().find(m => m.name == "stairs-railing").getVerticesData("position");
            const middle = 2 + .8, r = []; // a right-hand curve's middle is to the right of its first step
            for (let i = 0; i < v.length; i += 3) r.push(Math.hypot(v[i] - middle, v[i + 2]));
            return [Math.min(...r), Math.max(...r)].map(n => +n.toFixed(2));
        });
        check("...at the inner radius all the way round", inner[0] > 1.98 && inner[1] < 2.12, JSON.stringify(inner));

        // A camera the size a walk-through's is: sideways off the middle of the flight, then up the middle of it.
        const push = (id, share, side) => page.evaluate(async ([id, share, side]) => {
            const V = BABYLON.Vector3, el = document.getElementById(id), cam = document.querySelector("garden-camera").camera, scene = cam.getScene();
            const world = el.mesh.computeWorldMatrix(true), point = (s, k) => { const a = el.edgeAt(-1, s, 0), b = el.edgeAt(1, s, 0); return V.TransformCoordinates(new V(a.x + (b.x - a.x) * k, el.height * s + 1.9, a.y + (b.y - a.y) * k), world); };
            cam.checkCollisions = true; cam.applyGravity = false; cam.ellipsoid = new V(.4, .8, .4); cam.inertia = 0;
            cam.position.copyFrom(point(share, .5)); cam.cameraDirection.set(0, 0, 0);
            const to = point(share, side < 0 ? -1.5 : 2.5), from = cam.position.clone(), step = to.subtract(from).normalize().scale(.05);
            for (let i = 0; i < 60; i++) { cam.cameraDirection.addInPlace(step); await new Promise(r => scene.onAfterRenderObservable.addOnce(r)); }
            return +V.Distance(new V(cam.position.x, 0, cam.position.z), new V(from.x, 0, from.z)).toFixed(2);
        }, [id, share, side]);
        const off = { plain: await push("plain", .5, 1), left: await push("both", .5, -1), right: await push("both", .5, 1) };
        check("a visitor walks off the side with no railing, and not off a side with one", off.plain > 1.5 && off.left < .7 && off.right < .7, JSON.stringify(off));

        const climb = id => page.evaluate(async id => {
            const V = BABYLON.Vector3, el = document.getElementById(id), cam = document.querySelector("garden-camera").camera, scene = cam.getScene(), world = el.mesh.computeWorldMatrix(true);
            const mid = s => { const a = el.edgeAt(-1, s, 0), b = el.edgeAt(1, s, 0); return V.TransformCoordinates(new V((a.x + b.x) / 2, 0, (a.y + b.y) / 2), world); };
            cam.checkCollisions = true; cam.applyGravity = true; cam.ellipsoid = new V(.4, .8, .4); cam.inertia = 0;
            const start = mid(0), next = mid(.02), back = start.subtract(next.subtract(start).normalize().scale(.7));
            cam.position.set(back.x, 1.6, back.z); cam._needMoveForGravity = true;
            let aim = 0, n = 0;
            while (aim <= 1 && n++ < 1200) {
                const to = mid(aim), dx = to.x - cam.position.x, dz = to.z - cam.position.z, far = Math.hypot(dx, dz);
                if (far < .2) { aim += .04; continue; }
                // 3 m a second by the clock, as the fall goes: 5 cm at 60 frames. By the frame, one drawn slowly fell more than it walked, and stood at the first step.
                const pace = Math.min(scene.getEngine().getDeltaTime() * .003, .15);
                cam.cameraDirection.addInPlace(new V(dx / far * pace, 0, dz / far * pace));
                await new Promise(r => scene.onAfterRenderObservable.addOnce(r));
            }
            return { up: aim > 1, eyes: +cam.position.y.toFixed(2), frames: n };
        }, id);
        for (const id of ["narrow", "curvedleft"]) {
            const got = await climb(id);
            check(`${id}: 0.9 m wide with a railing each side, it can still be climbed`, got.up && got.eyes > 4.2, JSON.stringify(got));
        }

        // A new mesh for the flight (as a doorway's cut gives it) and a change of mind.
        const after = await page.evaluate(async () => {
            const el = document.getElementById("both"), count = () => el.mesh.getScene().meshes.filter(m => m.element == el && /^stairs-(railing|guard)$/.test(m.name)).length;
            el.setMesh(el.mesh.clone("cut", null, true));
            const cut = count();
            el.setAttribute("railing", "left"); await el.updateComplete; await new Promise(r => setTimeout(r, 300));
            const left = count();
            el.removeAttribute("railing"); await el.updateComplete; await new Promise(r => setTimeout(r, 300));
            return { cut, left, off: count() };
        });
        check("one railing after a doorway's cut, one after a change of side, none once it's switched off", after.cut == 2 && after.left == 2 && after.off == 0, JSON.stringify(after));

        await page.evaluate(() => { const c = document.querySelector("garden-camera").camera; c.checkCollisions = c.applyGravity = false; c.position.set(8, 5, -8); c.setTarget(new BABYLON.Vector3(8, 1.5, 3)); });
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(OUT, "railings.png") });
        check("no page errors", !errors.length, errors.join(" | "));
    } finally {
        await browser.close();
    }
    clearTimeout(limit);
    const failed = results.filter(r => !r).length;
    console.log(`\n${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
})().catch(err => { console.error(err); process.exit(1); });
