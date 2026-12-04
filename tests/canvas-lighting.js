// Browser test of <garden-canvas lighting="false"> (Parterre's signs: white words on a dark card). Lit, a canvas's
// white words read grey under the scene's light (jollify walkthrough 2026-12-03 FINDINGS, "The signs' white words
// look grey"). Unlit, the sign shows its own colours on screen: the words white, the card its own #264653. The
// default stays lit (a canvas without the attribute is as before), and taking the attribute off lights it again.
// Run after a build: npm run test:canvas-lighting.
const { run } = require("./harness");

// Two signs side by side, as Parterre writes them, under a hemispheric light from above: the left one as before
// (lit), the right one unlit. The text is a row of solid blocks, so the words cover a good part of the sign.
const sign = (id, extra) => `<garden-plane id="${id}-plane" width="2" height="1" position="${id == "lit" ? -1.2 : 1.2} 0 0">` +
    `<garden-canvas id="${id}" canvas="512 256" point="24 30" font="bold 120px sans-serif" background="#264653" foreground="white"${extra}>` +
    `████</garden-canvas></garden-plane>`;
const html = `
<garden-scene>
  <garden-camera type="free" position="0 0 -4"></garden-camera>
  <garden-light type="hemi" intensity="0.7"></garden-light>
  ${sign("lit", "")}
  ${sign("unlit", ' lighting="false"')}
</garden-scene>`;

run(html, async ({ page, check, frames }) => {
    await page.waitForFunction(() => ["lit", "unlit"].every(id => document.getElementById(id).mesh?.material?.diffuseTexture
        || document.getElementById(id + "-plane").mesh?.material?.diffuseTexture), null, { timeout: 20000 });
    await page.waitForTimeout(800);
    await frames(5);

    // On screen, over each sign: its brightest pixel (the words) and a pixel of the card below them.
    const read = () => page.evaluate(() => new Promise(resolve => {
        const scene = document.querySelector("garden-scene").scene, engine = scene.getEngine();
        scene.onAfterRenderObservable.addOnce(() => {
            const gl = engine._gl, w = engine.getRenderWidth(), h = engine.getRenderHeight();
            const px = new Uint8Array(w * h * 4);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
            const V3 = scene.activeCamera.position.constructor, m = scene.getTransformMatrix();
            const out = {};
            for (const id of ["lit", "unlit"]) {
                const mesh = document.getElementById(id + "-plane").mesh;
                mesh.computeWorldMatrix(true);
                // World corners to screen pixels, y from the top.
                const corners = mesh.getBoundingInfo().boundingBox.vectorsWorld.map(v => {
                    const n = V3.TransformCoordinates(v, m);
                    return { x: (n.x + 1) / 2 * w, y: (1 - n.y) / 2 * h };
                });
                const x0 = Math.max(0, Math.floor(Math.min(...corners.map(c => c.x)))), x1 = Math.min(w - 1, Math.ceil(Math.max(...corners.map(c => c.x))));
                const y0 = Math.max(0, Math.floor(Math.min(...corners.map(c => c.y)))), y1 = Math.min(h - 1, Math.ceil(Math.max(...corners.map(c => c.y))));
                const at = (x, y) => { const i = ((h - 1 - y) * w + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
                let words = [0, 0, 0];
                // Inside the sign's edges, so the scene's clear colour round it isn't counted.
                for (let y = y0 + 4; y < y1 - 4; y++)
                    for (let x = x0 + 4; x < x1 - 4; x++) {
                        const c = at(x, y);
                        if (c[0] + c[1] + c[2] > words[0] + words[1] + words[2]) words = c;
                    }
                // The card: near the sign's bottom edge, in the middle (the words are on its upper half).
                const card = at(Math.round((x0 + x1) / 2), Math.round(y1 - (y1 - y0) * 0.1));
                out[id] = { words, card, box: [x0, y0, x1, y1] };
            }
            resolve(out);
        });
    }));
    const got = await read();
    console.log("     ", JSON.stringify(got));
    const white = c => c.every(v => v >= 250);
    const near = (c, want) => c.every((v, i) => Math.abs(v - want[i]) <= 3);
    check('lighting="false": the words are white on screen', white(got.unlit.words), JSON.stringify(got.unlit.words));
    check('lighting="false": the card is its own #264653 (38, 70, 83) on screen', near(got.unlit.card, [38, 70, 83]), JSON.stringify(got.unlit.card));
    check("control: without it the sign is lit as before (its white words read grey)", !white(got.lit.words), JSON.stringify(got.lit.words));

    const flags = await page.evaluate(() => ["lit", "unlit"].map(id => {
        const el = document.getElementById(id);
        return (el.mesh?.material ?? document.getElementById(id + "-plane").mesh.material).disableLighting;
    }));
    check("the unlit sign's material has lighting off, the default one's on", flags[0] === false && flags[1] === true, JSON.stringify(flags));

    // Taking the attribute off lights it again, with no more canvas textures than before.
    const again = await page.evaluate(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const el = document.getElementById("unlit"), scene = el.getScene();
        const canvases = () => scene.textures.filter(t => t.name == "canvas").length;
        const before = canvases();
        el.removeAttribute("lighting");
        await wait(500);
        const mat = el.mesh?.material ?? document.getElementById("unlit-plane").mesh.material;
        return { disableLighting: mat.disableLighting, emissive: mat.emissiveColor.asArray(), before, after: canvases() };
    });
    check("lighting removed: lit again (its emissive colour back to black), no extra texture", again.disableLighting === false && again.emissive.join() == "0,0,0" && again.after == again.before, JSON.stringify(again));
});
