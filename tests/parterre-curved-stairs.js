// End to end: curved stairs drawn on a plan (`data-curve`) -> parterre -> the page in Chrome. The steps can be seen and
// climbed, whichever way they bend, and the floor above is cut to their curve and nowhere else. Needs the sibling
// parterre checkout and dotnet; run after a build: node tests/parterre-curved-stairs.js (pictures go to its temp folder)
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const PARTERRE = path.resolve(ROOT, "..", "parterre");
const OUT = path.join(os.tmpdir(), "juel-garden-parterre-curved-stairs");
const ORIGIN = "http://parterre.test";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm" };


// A pair of grand curved stairs, one the mirror of the other (126 degrees, 5 m wide), a small near-spiral and a turned one,
// all in one tall hall with a room over the whole of it.
const PLAN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800">
<g data-fixture="level" data-level="0" data-height="4.5">
<rect data-fixture="room" data-id="hall" x="0" y="0" width="1200" height="800"/>
<rect data-fixture="stairs" data-id="west" data-up="north" data-curve="126" data-turns="right" data-width="5" x="100" y="100" width="260" height="400"/>
<rect data-fixture="stairs" data-id="east" data-up="north" data-curve="126" data-turns="left" data-width="5" x="500" y="100" width="260" height="400"/>
<rect data-fixture="stairs" data-id="spiral" data-up="east" data-curve="300" data-turns="left" data-width="1.6" x="900" y="100" width="70" height="70"/>
<rect data-fixture="stairs" data-id="turned" data-up="south" data-curve="90" data-turns="left" data-width="2" x="900" y="400" width="80" height="80" transform="rotate(30 940 440)"/>
</g>
<g data-fixture="level" data-level="1"><rect data-fixture="room" data-id="up" data-height="4" x="0" y="0" width="1200" height="800"/></g>
</svg>`;

const results = [];
function check(name, ok, info = "") {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info ? "  -- " + info : ""}`);
}

(async () => {
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, "plan.svg"), PLAN);
    execFileSync("dotnet", ["run", "--project", path.join(PARTERRE, "Parterre.Cli"), "--",
        "--in", path.join(OUT, "plan.svg"), "--out", path.join(OUT, "scene.html"),
        "--scale", "0.1", "--garden", path.join(ROOT, "dist", "juel-garden.js")], { stdio: "inherit" });

    const browser = await chromium.launch({ executablePath: CHROME, headless: true,
        args: [...require("./gpu").GPU_ARGS] });
    try {
        const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
        await page.route(ORIGIN + "/**", route => {
            const f = path.join(OUT, decodeURIComponent(new globalThis.URL(route.request().url()).pathname));
            if (!f.startsWith(OUT) || !fs.existsSync(f) || fs.statSync(f).isDirectory())
                return route.fulfill({ status: 404, body: "" });
            route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: TYPES[path.extname(f).toLowerCase()] || "application/octet-stream" });
        });
        const errors = [];
        page.on("pageerror", e => errors.push("pageerror: " + e.message));
        page.on("console", m => { if (m.type() == "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
        await page.goto(ORIGIN + "/scene.html", { waitUntil: "load" });
        await page.waitForFunction(() => document.querySelector("garden-scene").scene?.getFrameId() > 30, null, { timeout: 30000 });
        await page.waitForTimeout(2000); // structure joins finish

        const ids = ["west", "east", "spiral", "turned"];
        const tags = await page.evaluate(ids => ids.map(id => document.getElementById(id)?.outerHTML.slice(0, 220)), ids);
        console.log(tags.join("\n"));
        for (const id of ids) {
            const got = await page.evaluate(id => {
                const el = document.getElementById(id), scene = el.mesh.getScene(), world = el.mesh.computeWorldMatrix(true);
                const at = (radius, degrees, y = 0) => { const p = el.onCurve(radius, degrees); return BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(p.x, y, p.y), world); };
                const owner = m => { while (m && !m.element) m = m.parent; return m?.element?.id || "(none)"; };
                const r = el.curveRadius(), w = el.width, whole = el.curvature, mid = r + w / 2;
                const down = p => { const hit = scene.pickWithRay(new BABYLON.Ray(new BABYLON.Vector3(p.x, 7, p.z), new BABYLON.Vector3(0, -1, 0), 20), m => m.isPickable && m.isEnabled()); return { on: hit?.hit ? owner(hit.pickedMesh) : "", y: hit?.hit ? hit.pickedPoint.y : null }; };
                const steps = [.04, .2, .4, .6, .8, .96].flatMap(s => [.1, .5, .9].map(a => { const d = down(at(r + w * a, whole * s)); return { s, a, ...d, off: d.y - 4.5 * s }; }));
                return { steps, inside: down(at(r - .3 - Math.min(r - .3, .3), whole / 2)), outside: down(at(r + w + .3, whole / 2)), r, w };
            }, id);
            const wrong = got.steps.filter(s => s.on != id || Math.abs(s.off) > .35);
            check(`${id}: from above, every part of the flight is there to see, at its height`, !wrong.length, JSON.stringify(wrong.slice(0, 3)));
            check(`${id}: the floor above stays either side of it`, got.outside.on == "up" && (got.r < .7 || got.inside.on == "up"), JSON.stringify([got.inside, got.outside, got.r, got.w]));
        }
        for (const id of ids) {
            const walk = await page.evaluate(async id => {
                const el = document.getElementById(id), world = el.mesh.computeWorldMatrix(true);
                const cam = document.querySelector("garden-camera").camera, scene = cam.getScene();
                const mid = el.curveRadius() + el.width / 2, whole = el.curvature;
                const at = degrees => { const p = el.onCurve(mid, degrees); return BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(p.x, 0, p.y), world); };
                const ahead = degrees => at(degrees).add(at(degrees).subtract(at(degrees - .1)).normalize().scale(2)); // off the end, straight on
                const back = at(0).subtract(at(.1).subtract(at(0)).normalize().scale(.8));
                cam.position.set(back.x, 1.6, back.z);
                cam.cameraDirection.set(0, 0, 0);
                let aim = 0, n = 0;
                return await new Promise(done => {
                    const o = scene.onBeforeRenderObservable.add(() => {
                        const to = aim >= whole ? ahead(whole) : at(aim);
                        const dx = to.x - cam.position.x, dz = to.z - cam.position.z, far = Math.hypot(dx, dz);
                        if (far < .5 && aim < whole) aim = Math.min(whole, aim + 40 / mid);
                        const over = aim >= whole && far < .3;
                        if (over || ++n > 2500) { scene.onBeforeRenderObservable.remove(o); return done({ over, y: +cam.position.y.toFixed(2), frames: n, aim: +(aim / whole).toFixed(2) }); }
                        cam.cameraDirection.addInPlace(new BABYLON.Vector3(dx / far * .05, 0, dz / far * .05));
                    });
                });
            }, id);
            check(`${id}: a visitor walks up it, off the top and onto the floor above`, walk.over && Math.abs(walk.y - 6.1) < .35, JSON.stringify(walk));
        }
        for (const [name, from, to] of [["hall", [55, 9, -30], [-6, 2, 8]], ["over", [-37, 26, -22], [-37, 0, 9]]]) {
            await page.evaluate(([from, to]) => {
                document.getElementById("up").mesh.setEnabled(false);
                const cam = document.querySelector("garden-camera").camera;
                cam.checkCollisions = false; cam.applyGravity = false;
                cam.position.set(...from); cam.setTarget(new BABYLON.Vector3(...to));
            }, [from, to]);
            await page.waitForTimeout(500);
            await page.screenshot({ path: path.join(OUT, name + ".png") });
        }
        check("no console errors", errors.length == 0, errors.join(" | "));
    } finally {
        await browser.close();
    }
    const failed = results.filter(r => !r).length;
    console.log(`
${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
})().catch(err => { console.error(err); process.exit(1); });
