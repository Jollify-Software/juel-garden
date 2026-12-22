// Browser test of cuts that follow a turn: stairs at an angle cut a stairwell their own size in the floor above (not
// the box round them, which leaves gaps to fall through), and a turned <garden-opening> cuts a turned hole. Serves a
// small inline page. Run after a build: npm run test:turned-cuts. Same harness as rotunda.js.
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
        await page.route(ORIGIN + "/turned-cuts-test.html", route => route.fulfill({ status: 200, contentType: "text/html", body: `
<!DOCTYPE html><html><head><script src="/dist/juel-garden.js"></script></head><body>
<garden-scene>
  <garden-camera type="arc" position="0 10 -20"></garden-camera>
  <garden-light></garden-light>
  <garden-structure>
    <garden-room id="below" width="12" depth="12" height="4" position="0 0 0"></garden-room>
    <garden-room id="above" width="12" depth="12" height="4" position="0 4 0"></garden-room>
    <garden-stairs id="flight" width="2" depth="6" height="4" position="${(-3 * Math.SQRT1_2).toFixed(4)} 0 ${(-3 * Math.SQRT1_2).toFixed(4)}" rotation="0 45 0"></garden-stairs>
  </garden-structure>
  <garden-structure>
    <garden-room id="below90" width="12" depth="12" height="4" position="40 0 0"></garden-room>
    <garden-room id="above90" width="12" depth="12" height="4" position="40 4 0"></garden-room>
    <garden-stairs id="flight90" width="2" depth="6" height="4" position="37 0 0" rotation="0 90 0"></garden-stairs>
  </garden-structure>
  <garden-box id="slant" width="8" depth="0.4" height="3" position="80 1.5 0" rotation="0 45 0"></garden-box>
  <garden-opening between="#slant" position="80 1 0" rotation="0 45 0" width="2" height="1.75" depth="1"></garden-opening>
</garden-scene></body></html>` }));
        await page.goto(ORIGIN + "/turned-cuts-test.html", { waitUntil: "load" });
        await page.waitForFunction(() => document.querySelector("garden-scene").scene?.getFrameId() > 30, null, { timeout: 30000 });
        await page.waitForTimeout(2000);
        // Whether a mesh is met looking straight down (or, for the wall, square through it) at a point.
        const met = (id, from, way, length) => page.evaluate(([id, from, way, length]) => {
            const mesh = document.getElementById(id).mesh, V = mesh.position.constructor;
            const Ray = mesh.getScene().createPickingRay(0, 0, null, mesh.getScene().activeCamera).constructor;
            mesh.computeWorldMatrix(true);
            return mesh.getScene().pickWithRay(new Ray(new V(...from), new V(...way), length), m => m == mesh).hit;
        }, [id, from, way, length]);
        const floor = (id, x, z) => met(id, [x, 5, z], [0, -1, 0], 2);
        const d = Math.SQRT1_2;
        check("the stairwell is open over the turned stairs' middle", !await floor("above", 0, 0));
        check("open to near their top end", !await floor("above", 2.7 * d, 2.7 * d));
        check("open to near their side", !await floor("above", 0.8 * d, -0.8 * d));
        check("floor beside them, inside the box round them", await floor("above", 1.6 * d, -1.6 * d) && await floor("above", -1.6 * d, 1.6 * d));
        check("floor at the corners of the box round them", await floor("above", 2.6, -2.6) && await floor("above", -2.6, 2.6));
        check("a quarter turn is exact, as before", !await floor("above90", 42.7, 0.8) && await floor("above90", 40, 1.3) && await floor("above90", 43.3, 0));
        const wall = (along, y) => met("slant", [80 + along * d - 2 * d, y, -along * d - 2 * d], [d, 0, d], 4);
        check("a turned opening goes square through a turned wall", !await wall(0, 1) && !await wall(0.9, 1) && !await wall(-0.9, 1));
        check("and leaves the wall either side and over it", await wall(1.2, 1) && await wall(-1.2, 1) && await wall(0, 2.8));
        check("no page errors", errors.length == 0, JSON.stringify(errors));
    } finally {
        await browser.close();
    }
    const failed = results.filter(r => !r).length;
    console.log(`
${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
})().catch(err => { console.error(err); process.exit(1); });
