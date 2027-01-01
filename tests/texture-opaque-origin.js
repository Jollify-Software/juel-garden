// A picture with a plain (relative) address in a sandboxed frame with no origin of its own (`self.origin` is "null"),
// as a venue shared from a site is. There every picture counts as another site's, so WebGL may only draw one that was
// asked for with crossOrigin and came with a CORS header: asked for without, the floor was black.
// On a page with an origin it must still draw; and on a page opened from disk, where Chrome refuses such a request, it must
// still be asked for without (whether it's drawn there is up to Chrome). Run after a build: npm run test:texture-opaque-origin. Control: on a dist built before
// Scene.ts looked at the origin, exactly the sandboxed line must FAIL.
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
// One flat colour, so a pixel of the floor says whether the picture is on it.
const GREEN = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#20c040"/></svg>`;

/** A plane that fills the view, lit by its own picture; says what colour the middle of the canvas is, once it's green or after 8 s. */
const page = script => `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="${script}"></script></head><body>
<garden-scene><garden-camera position="0 0 -2"></garden-camera><garden-light></garden-light>
<garden-plane width="20" height="20"><garden-material><garden-texture src="green.svg"></garden-texture></garden-material></garden-plane></garden-scene>
<script>
const started = Date.now();
// Read as soon as a frame is drawn: the canvas is cleared once it has been shown.
const look = () => {
    if (window.result) return;
    const gl = document.querySelector("canvas").getContext("webgl2"), px = new Uint8Array(4);
    gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const green = px[1] > 60 && px[1] > px[0] * 2 && px[1] > px[2] * 1.5;
    if (!green && Date.now() - started < 8000) return;
    window.result = { origin: self.origin, green, pixel: [...px].join(" ") };
    if (parent != window) parent.postMessage(window.result, "*");
};
const waiting = setInterval(() => {
    const scene = document.querySelector("garden-scene").scene;
    if (scene) { clearInterval(waiting); scene.onAfterRenderObservable.add(look); }
}, 50);
</script></body></html>`;

const results = [];
const check = (name, ok, info = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info ? "  -- " + info : ""}`); };

(async () => {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, "http://x").pathname;
        const send = (type, body) => { res.writeHead(200, { "Content-Type": type, "Access-Control-Allow-Origin": "*" }); res.end(body); };
        if (url == "/scene.html") return send("text/html", page("/dist/juel-garden.js"));
        if (url == "/framed.html") return send("text/html", `<iframe sandbox="allow-scripts" src="/scene.html" style="width:400px;height:300px"></iframe><script>addEventListener("message", e => window.result = e.data);</script>`);
        if (url == "/green.svg") return send("image/svg+xml", GREEN);
        if (url == "/dist/juel-garden.js") return send("text/javascript", fs.readFileSync(path.join(ROOT, "dist", "juel-garden.js")));
        res.writeHead(404); res.end();
    });
    await new Promise(r => server.listen(0, "127.0.0.1", r));
    const disk = fs.mkdtempSync(path.join(os.tmpdir(), "juel-garden-"));
    fs.writeFileSync(path.join(disk, "green.svg"), GREEN);
    fs.writeFileSync(path.join(disk, "scene.html"), page(pathToFileURL(path.join(ROOT, "dist", "juel-garden.js")).href));
    const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: [...require("./gpu").GPU_ARGS] });
    const refused = [];
    const colour = async address => {
        const tab = await browser.newPage({ viewport: { width: 400, height: 300 } });
        tab.on("console", m => { if (/blocked by CORS/i.test(m.text())) refused.push(m.text().slice(0, 160)); });
        await tab.goto(address);
        await tab.waitForFunction(() => window.result, null, { timeout: 20000 }).catch(() => {});
        const result = await tab.evaluate(() => window.result);
        await tab.close();
        return result;
    };
    const site = `http://127.0.0.1:${server.address().port}`;
    try {
        const own = await colour(`${site}/scene.html`);
        check("on a page with an origin, the picture is on the floor", own?.green && own.origin == site, JSON.stringify(own));
        const framed = await colour(`${site}/framed.html`);
        check("the frame really has no origin", framed?.origin == "null", framed?.origin);
        check("in a sandboxed frame with no origin, the picture is on the floor", framed?.green, framed?.pixel);
        refused.length = 0;
        const file = await colour(pathToFileURL(path.join(disk, "scene.html")).href);
        check("opened from disk, the picture isn't refused", file?.origin == "null" && !refused.length, refused[0] ?? "");
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(disk, { recursive: true, force: true });
    }
    const failed = results.filter(r => !r).length;
    console.log(`\n${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
