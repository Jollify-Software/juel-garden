// Browser test of <garden-model-viewer>'s limits: turn-limit, tilt-limit, zoom-in, zoom-out and
// pan="false" hold against long drags, the wheel, the keys, setView and a right-button drag,
// auto-rotate stays still while there's a turn-limit, and a viewer without them (the control) goes
// past every one of them. Run after a build; with --viewer on dist/juel-garden-viewer.js.
const { run } = require("./harness");

const deg = r => r * 180 / Math.PI;
const tag = attrs => `<garden-model-viewer id="viewer" src="/examples/assets/hinged-box.glb" wheel="zoom" ${attrs}
    style="width: 500px; height: 400px"></garden-model-viewer>`;

run(tag(`turn-limit="30" tilt-limit="10" zoom-in="1.5" zoom-out="1" pan="false" auto-rotate="90"`), async ({ page, check, frames, open }) => {
    const ready = async () => {
        await page.waitForFunction(() => document.getElementById("viewer")?.animationNames.length == 2);
        await frames(5);
    };
    const view = () => page.evaluate(() => document.getElementById("viewer").getView());
    const centre = () => page.evaluate(() => {
        const r = document.getElementById("viewer").getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    const drag = async (dx, dy, button = "left") => {
        const c = await centre();
        await page.mouse.move(c.x, c.y);
        await page.mouse.down({ button });
        for (let i = 1; i <= 20; i++) await page.mouse.move(c.x + dx * i / 20, c.y + dy * i / 20);
        await page.mouse.up({ button });
        await frames(40);
    };
    const wheel = async (dy, times = 12) => {
        const c = await centre();
        await page.mouse.move(c.x, c.y);
        for (let i = 0; i < times; i++) { await page.mouse.wheel(0, dy); await frames(2); }
        await frames(40);
    };
    /** Everything a person can do, as far as it goes: how far the view went from the start each way. */
    const pushed = async () => {
        const start = await view(), far = {};
        await drag(240, 0); await drag(240, 0); far.turnA = deg((await view()).alpha - start.alpha);
        for (let i = 0; i < 4; i++) await drag(-240, 0); far.turnB = deg((await view()).alpha - start.alpha);
        await drag(0, 190); await drag(0, 190); far.tiltA = deg((await view()).beta - start.beta);
        for (let i = 0; i < 3; i++) await drag(0, -190); far.tiltB = deg((await view()).beta - start.beta);
        await wheel(-240, 30); far.zoomIn = start.radius / (await view()).radius;
        await wheel(240, 60); far.zoomOut = (await view()).radius / start.radius;
        await drag(150, 60, "right");
        const t = (await view()).target;
        far.slid = Math.hypot(t.x - start.target.x, t.y - start.target.y, t.z - start.target.z) / start.radius;
        return far;
    };

    await ready();
    const before = await view();
    await page.waitForTimeout(500);
    check("auto-rotate stays still while there's a turn-limit", Math.abs((await view()).alpha - before.alpha) < 1e-6);
    const held = await pushed();
    const near = (a, b, by) => Math.abs(a - b) <= by;
    check("turn-limit=\"30\": drags stop 30° each way", near(Math.abs(held.turnA), 30, 0.1) && near(Math.abs(held.turnB), 30, 0.1) && held.turnA * held.turnB < 0, JSON.stringify(held));
    check("tilt-limit=\"10\": drags stop 10° up and down", near(Math.abs(held.tiltA), 10, 0.1) && near(Math.abs(held.tiltB), 10, 0.1) && held.tiltA * held.tiltB < 0, JSON.stringify(held));
    check("zoom-in=\"1.5\" and zoom-out=\"1\": the wheel stops there", near(held.zoomIn, 1.5, 0.01) && near(held.zoomOut, 1, 0.01), JSON.stringify(held));
    check("pan=\"false\": a right-button drag doesn't slide it", held.slid < 1e-6, String(held.slid));

    await page.focus("#viewer");
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowLeft");
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowDown");
    await frames(5);
    const keyed = await view();
    check("the arrow keys stop at the limits too", near(deg(keyed.alpha - before.alpha), 30, 0.1) && near(deg(keyed.beta - before.beta), 10, 0.1), JSON.stringify(keyed));
    const set = await page.evaluate(b => {
        const v = document.getElementById("viewer");
        v.setView({ alpha: b.alpha - 2, beta: b.beta - 1, radius: b.radius / 10 }, { ease: 0 });
        return v.getView();
    }, before);
    check("setView is kept within them", near(deg(set.alpha - before.alpha), -30, 0.1) && near(deg(set.beta - before.beta), -10, 0.1) && near(before.radius / set.radius, 1.5, 0.01), JSON.stringify(set));

    const lifted = await page.evaluate(async () => {
        const v = document.getElementById("viewer");
        for (const a of ["turn-limit", "tilt-limit", "pan", "zoom-in", "zoom-out"]) v.removeAttribute(a);
        await v.updateComplete;
        const c = v.camera;
        return { alpha: c.lowerAlphaLimit, beta: c.upperBetaLimit, pan: c.panningSensibility, out: c.upperRadiusLimit / c.radius };
    });
    check("taken away after load, the limits go", lifted.alpha === null && lifted.beta > 3 && lifted.pan > 0 && lifted.out > 3, JSON.stringify(lifted));

    await open(tag(""));
    await ready();
    const free = await pushed();
    check("control: with no limits, the same drags go past all of them", Math.max(Math.abs(free.turnA), Math.abs(free.turnB)) > 60
        && Math.max(Math.abs(free.tiltA), Math.abs(free.tiltB)) > 30 && free.zoomIn > 1.6 && free.zoomOut > 1.5 && free.slid > 0.01, JSON.stringify(free));
});
