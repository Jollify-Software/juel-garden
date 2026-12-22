// Browser test of <garden-structure doorways>: by default two rooms sharing a wall get
// a doorway cut in the middle of it; with doorways="none" they get none, and a drawn
// <garden-opening> still cuts its door. Rays along x at the wall's middle and at the
// drawn door tell which; a ray down through each threshold must find a floor. Serves a small inline page. Run after a build:
// npm run test:doorways. Same harness as opening.js.
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "http://juel-garden.test";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".png": "image/png", ".jpg": "image/jpeg" };

const results = [];
function check(name, ok, info = "") {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info ? "  -- " + info : ""}`);
}

// Two 10 x 10 rooms side by side along x, sharing the wall at x = 0 (offset by `dz`).
const pair = (dz, a, b) => `
  <garden-room id="${a}" width="10" depth="10" height="4" position="-5 0 ${dz}"></garden-room>
  <garden-room id="${b}" width="10" depth="10" height="4" position="5 0 ${dz}"></garden-room>`;

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME, headless: true,
        args: [...require("./gpu").GPU_ARGS] });
    try {
        const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
        await page.route(ORIGIN + "/**", route => {
            const f = path.join(ROOT, decodeURIComponent(new globalThis.URL(route.request().url()).pathname));
            if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory())
                return route.fulfill({ status: 404, body: "" });
            route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: TYPES[path.extname(f).toLowerCase()] || "application/octet-stream" });
        });
        const errors = [];
        page.on("pageerror", e => errors.push(e.message));
        await page.route(ORIGIN + "/doorways-test.html", route => route.fulfill({ status: 200, contentType: "text/html", body: `
<!DOCTYPE html><html><head><script src="/dist/juel-garden.js"></script></head><body>
<garden-scene>
  <garden-camera type="arc" position="0 30 -40"></garden-camera>
  <garden-light></garden-light>
  <garden-structure>${pair(0, "auto-a", "auto-b")}
  </garden-structure>
  <garden-ground id="lawn" width="200" height="200" position="0 0 0"></garden-ground>
  <garden-structure>
    <garden-room id="mix-box" width="10" depth="10" height="4" position="-5 0 80"></garden-room>
    <garden-room id="mix-poly" type="polygon" points="-5 -5, 5 -5, 5 5, -5 5" height="4" position="5 0 80"></garden-room>
  </garden-structure>
  <garden-structure doorways="none">${pair(40, "none-a", "none-b")}
    <garden-opening between="#none-a #none-b" position="0 0 43" width="0.6" depth="2" height="3"></garden-opening>
  </garden-structure>
  <garden-structure doorways="except-drawn">${pair(-40, "ed-a", "ed-b")}
    <garden-room id="ed-c" width="10" depth="10" height="4" position="5 0 -30"></garden-room>
  </garden-structure>
  <garden-structure>
    <garden-room id="hall" width="10" depth="10" height="9" position="-5 0 160"></garden-room>
    <garden-room id="gallery" width="10" depth="10" height="4" position="5 4 160"></garden-room>
  </garden-structure>
  <garden-structure>
    <garden-room id="low-poly" type="polygon" points="-5 -5, 5 -5, 5 5, -5 5" height="4" position="-5 0 200"></garden-room>
    <garden-room id="over" width="10" depth="10" height="4" position="5 4 200"></garden-room>
  </garden-structure>
  <garden-structure>
    <garden-room id="stair-hall" width="10" depth="10" height="9" position="-5 0 240"></garden-room>
    <garden-room id="stair-gallery" width="10" depth="10" height="4" position="5 4 240"></garden-room>
    <garden-stairs id="flight" width="3" depth="6" height="4" position="-6.5 0 240" rotation="0 90 0"></garden-stairs>
  </garden-structure>
  <garden-opening between="#ed-a #ed-b" position="0 0 -37" width="0.6" depth="2" height="3"></garden-opening>
  <garden-opening window between="#ed-b #ed-c" position="8 1.5 -35" width="1" depth="2" height="1"></garden-opening>
</garden-scene></body></html>` }));
        await page.goto(ORIGIN + "/doorways-test.html", { waitUntil: "load" });
        await page.waitForFunction(() => document.querySelector("garden-scene").scene?.getFrameId() > 30, null, { timeout: 30000 });
        await page.waitForTimeout(2000);
        // From inside room a (x = -5), a ray east at head height: through a doorway it
        // reaches room b's far wall (inner face 9.8 m away), else the shared wall (~4.8).
        const east = (z) => page.evaluate((z) => {
            const scene = document.querySelector("garden-scene").scene;
            const V = scene.activeCamera.position.constructor;
            const Ray = scene.activeCamera.getForwardRay().constructor;
            const hit = scene.pickWithRay(new Ray(new V(-5, 1.2, z), new V(1, 0, 0), 100), m => m.isVisible && m.isPickable);
            return hit?.hit ? +hit.distance.toFixed(2) : null;
        }, z);
        const auto = await east(0), none = await east(40), drawn = await east(43);
        check("doorways auto (default): the shared wall has a doorway in its middle", auto > 9, String(auto));
        check("doorways=\"none\": no doorway in the middle", none != null && none < 5, String(none));
        check("doorways=\"none\": the drawn <garden-opening> is a door", drawn > 9, String(drawn));
        // except-drawn: a door drawn between ed-a and ed-b (the opening outside the structure, as Parterre writes it)
        // means no doorway in their wall's middle; ed-b | ed-c has only a window (no way through), so it keeps its own.
        const edMiddle = await east(-40), edDrawn = await east(-37);
        check("doorways=\"except-drawn\": a drawn door on the shared wall, so no doorway in its middle", edMiddle != null && edMiddle < 5, String(edMiddle));
        check("doorways=\"except-drawn\": the drawn door is a door", edDrawn > 9, String(edDrawn));
        const edNorth = await page.evaluate(() => {
            const scene = document.querySelector("garden-scene").scene;
            const V = scene.activeCamera.position.constructor;
            const Ray = scene.activeCamera.getForwardRay().constructor;
            const hit = scene.pickWithRay(new Ray(new V(5, 1.2, -40), new V(0, 0, 1), 100), m => m.isVisible && m.isPickable);
            return hit?.hit ? +hit.distance.toFixed(2) : null;
        });
        check("doorways=\"except-drawn\": a join with no drawn door (only a window) keeps its doorway", edNorth > 9, String(edNorth));
        // Rooms on different storeys: a gallery above a tall hall's floor, and a room over the wall of the one below, have
        // no doorway onto the drop (panel 2026-12-22, Sue and Nadia); stairs that reach the wall still get theirs.
        const west = (z, y) => page.evaluate(([z, y]) => {
            const scene = document.querySelector("garden-scene").scene;
            const V = scene.activeCamera.position.constructor;
            const Ray = scene.activeCamera.getForwardRay().constructor;
            const hit = scene.pickWithRay(new Ray(new V(5, y, z), new V(-1, 0, 0), 100), m => m.isVisible && m.isPickable);
            return hit?.hit ? +hit.distance.toFixed(2) : null;
        }, [z, y]);
        const drop = await west(160, 5.2), over = await west(200, 5.2), climbed = await west(240, 6);
        check("an upper room beside a tall hall: no doorway onto the drop", drop != null && drop < 5.1, String(drop));
        check("an upper room over a polygon room's wall: no doorway onto the drop", over != null && over < 5.1, String(over));
        check("stairs reach the upper room: its doorway is cut", climbed > 9, String(climbed));
        // Straight down through each doorway's threshold: a floor, never the ground under it
        // (the cut used to start at the slabs' bottoms and go right through the box's floor).
        const down = (x, z) => page.evaluate(([x, z]) => {
            const scene = document.querySelector("garden-scene").scene;
            const V = scene.activeCamera.position.constructor;
            const Ray = scene.activeCamera.getForwardRay().constructor;
            const owner = m => { while (m && !m.element) m = m.parent; return m?.element?.id; };
            const hit = scene.pickWithRay(new Ray(new V(x, 3, z), new V(0, -1, 0), 10), m => m.isVisible && m.isPickable);
            return hit?.hit ? owner(hit.pickedMesh) : null;
        }, [x, z]);
        for (const [name, x, z] of [["box | box", -0.1, 0], ["box | polygon, box side", -0.1, 80], ["box | polygon, polygon side", 0.1, 80]]) {
            const under = await down(x, z);
            check(`${name}: the threshold has a floor under it`, under != null && under != "lawn", String(under));
        }
        // The threshold between two box rooms is level with their floors (top 0.1: a box room's 0.2 slab is centred
        // on its position). A groove below it left a lip at the far wall's face that a walking camera's ellipsoid
        // can't climb: even 5 cm stopped it in the doorway (jollify W10.4).
        const level = await page.evaluate(() => {
            const scene = document.querySelector("garden-scene").scene;
            const V = scene.activeCamera.position.constructor;
            const Ray = scene.activeCamera.getForwardRay().constructor;
            return [-0.15, -0.05, 0.05, 0.15].map(x => {
                const hit = scene.pickWithRay(new Ray(new V(x, 3, 0), new V(0, -1, 0), 10), m => m.isPickable && m.name !== "lawn" && m.name !== "opening");
                return hit?.hit ? +hit.pickedPoint.y.toFixed(3) : null;
            });
        });
        check("box | box: the threshold is level with the floors (no groove to catch a walker)", level.every(y => y != null && Math.abs(y - 0.1) < 0.005), JSON.stringify(level));
        check("no page errors", errors.length == 0, JSON.stringify(errors));
    } finally {
        await browser.close();
    }
    const failed = results.filter(r => !r).length;
    console.log(`
${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
})().catch(err => { console.error(err); process.exit(1); });
