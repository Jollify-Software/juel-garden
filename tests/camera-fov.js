// Browser test of `fov-mode` on <garden-camera>: on a portrait phone (390 x 844), a card 1.8 m wide
// seen from 2.2 m fits across with fov-mode="fit"; the control, Babylon's default (vertical held),
// shows only its middle, so the card runs off both sides. Turned to landscape, "fit" holds the view
// top to bottom again. Run after a build.
const { run } = require("./harness");

const scene = mode => `<garden-scene>
    <garden-camera id="cam" type="free" position="0 0 -2.2" ${mode}></garden-camera>
    <garden-light type="hemispheric"></garden-light>
    <garden-box id="card" width="1.8" height="1.2" depth="0.02" colour="#ff0000"></garden-box>
</garden-scene>`;

run(scene(`fov-mode="fit"`), async ({ page, check, frames, open }) => {
    // Red pixels in the canvas's left and right edge columns, and in all (the clear colour is 51, 51, 76).
    const card = () => page.evaluate(async () => {
        const s = document.querySelector("garden-scene").scene, engine = s.getEngine();
        await s.whenReadyAsync();
        s.render();
        const w = engine.getRenderWidth(), h = engine.getRenderHeight(), px = await engine.readPixels(0, 0, w, h);
        const red = i => px[i] > 120 && px[i + 1] < 80 && px[i + 2] < 80;
        let edges = 0, all = 0;
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                if (!red(i)) continue;
                all++;
                if (x < 2 || x > w - 3) edges++;
            }
        return { w, h, edges, all };
    });
    const mode = () => page.evaluate(() => document.getElementById("cam").camera.fovMode);

    await frames(10);
    check("fit on a portrait screen holds the view across", await mode() == 1, `fovMode ${await mode()}`);
    const fitted = await card();
    check("the card fits across a portrait phone with fit", fitted.all > 1000 && fitted.edges == 0, JSON.stringify(fitted));

    await page.setViewportSize({ width: 844, height: 390 });
    await frames(10);
    check("turned to landscape, fit holds it top to bottom again", await mode() == 0, `fovMode ${await mode()}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await frames(10);
    check("and back to portrait, across", await mode() == 1, `fovMode ${await mode()}`);

    await open(scene(`fov-mode="horizontal"`));
    await frames(10);
    check("horizontal holds it across", await mode() == 1, `fovMode ${await mode()}`);

    // Control: Babylon's default, the view held top to bottom, runs the card off both sides.
    await open(scene(``));
    await frames(10);
    check("control: without fov-mode, the view is held top to bottom", await mode() == 0, `fovMode ${await mode()}`);
    const cut = await card();
    check("control: the card runs off both sides without fit", cut.edges > 100, JSON.stringify(cut));
}, { viewport: { width: 390, height: 844 } });
