// <garden-texture fit>: a picture shown once keeps its own shape on a wall, whole and centred, with the
// wall's colour round it, instead of being stretched to the wall (Luke, QUESTIONS §73 Q4: Priya's round
// logo showed as a wide oval). A box room (walls-upright, as Parterre draws one) 10 m by 2.8 m walls: a
// picture twice as wide as tall on the north wall, one twice as tall as wide on the south wall. The
// pictures' top halves are red and bottom halves green, so the test also sees which way up they are.
// It measures the picture on screen across and up through the middle of the view (a wall square to
// the camera keeps its shape on screen) and reads the wall beside it.
//   node tests/texture-fit.js
// The control: FIT_CONTROL=1 leaves `fit` off, as old pages are, and the checks of shape and of the
// wall round the picture fail (the picture is stretched over the whole wall).
const zlib = require("zlib");
const { run } = require("./harness");

const CONTROL = !!process.env.FIT_CONTROL;

/** A PNG `w` by `h`, its top half red and bottom half green, as a data: URL. */
function png(w, h) {
    const T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = b => { let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (t, d) => { const a = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), s = Buffer.alloc(4); l.writeUInt32BE(d.length); s.writeUInt32BE(crc(a)); return Buffer.concat([l, a, s]); };
    const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
    const rows = [];
    for (let y = 0; y < h; y++) {
        const r = [0];
        for (let x = 0; x < w; x++) r.push(y < h / 2 ? 230 : 20, y < h / 2 ? 20 : 210, 20);
        rows.push(Buffer.from(r));
    }
    const file = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head),
        chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
    return "data:image/png;base64," + file.toString("base64");
}

const fit = CONTROL ? "" : " fit";
// A round logo, as Priya's: an SVG with only a viewBox (no width or height).
const SVG = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#e02020"/></svg>');
const HTML = `
<garden-scene>
  <garden-camera type="free"></garden-camera>
  <garden-light></garden-light>
  <garden-room id="room" width="10" depth="16" height="3" walls-upright>
    <garden-material slot="north" spec-colour="#000000"><garden-texture id="wide" src="${png(64, 32)}"${fit} background="#e0dcd3"></garden-texture></garden-material>
    <garden-material slot="south" spec-colour="#000000"><garden-texture id="tall" src="${png(32, 64)}"${fit} background="#e0dcd3"></garden-texture></garden-material>
    <garden-material slot="east" spec-colour="#000000"><garden-texture id="plain" src="${png(64, 32)}"></garden-texture></garden-material>
    <garden-material slot="west" spec-colour="#000000"><garden-texture id="round" src="${SVG}"${fit} background="#e0dcd3"></garden-texture></garden-material>
  </garden-room>
</garden-scene>`;

run(HTML, async ({ page, check }) => {
    if (CONTROL)
        await page.waitForTimeout(2500);
    else
        await page.waitForFunction(() => ["wide", "tall", "round"].every(id => document.getElementById(id).fitted), null, { timeout: 20000 });

    // From `from`, looking at `to`: the picture's extent across and up through the middle of the view (in
    // pixels), whether its top is red and its bottom green, and the colour of the wall just beside it.
    const look = (from, to) => page.evaluate(async ([from, to]) => {
        const scene = document.querySelector("garden-scene").scene, camera = scene.activeCamera, engine = scene.getEngine();
        engine.stopRenderLoop();
        const V = camera.position.constructor;
        camera.position = new V(...from);
        camera.setTarget(new V(...to));
        for (let i = 0; i < 5; i++) scene.render();
        const canvas = engine.getRenderingCanvas(), w = canvas.width, h = canvas.height;
        const px = await engine.readPixels(0, 0, w, h); // RGBA, bottom row first
        const at = (x, y) => { const i = (y * w + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
        const picture = c => Math.max(...c) - Math.min(...c) > 80;
        const run = (n, get) => { let first = -1, last = -1; for (let i = 0; i < n; i++) if (picture(get(i))) { if (first < 0) first = i; last = i; } return { first, last }; };
        // A row a little above the middle: the middle row is where red meets green.
        const row = (h >> 1) + 20, across = run(w, x => at(x, row)), up = run(h, y => at(w >> 1, y));
        const top = at(w >> 1, Math.round(up.last - (up.last - up.first) * 0.2)), bottom = at(w >> 1, Math.round(up.first + (up.last - up.first) * 0.2));
        const beside = across.first > 30 ? at(across.first - 25, row) : null;
        return { across: across.last - across.first + 1, up: up.last - up.first + 1, top, bottom, beside, first: across.first, last: across.last, w };
    }, [from, to]);

    const say = r => `${r.across} x ${r.up} px (${(r.across / r.up).toFixed(2)}), top ${r.top}, bottom ${r.bottom}, beside ${r.beside}`;
    const upright = r => r.top[0] > 2 * r.top[1] && r.bottom[1] > 2 * r.bottom[0];
    const wall = c => !!c && Math.max(...c) - Math.min(...c) < 40 && Math.min(...c) > 60;

    // The north wall's inner face is 7.8 m from the room's middle, its outer face 8 m.
    const north = await look([0, 1.5, 0], [0, 1.5, 10]);
    check("a wide picture on a wall keeps its shape (2:1)", Math.abs(north.across / north.up - 2) < 0.2, say(north));
    check("it is upright", upright(north), say(north));
    check("the wall round it is the wall's colour, not the picture stretched", wall(north.beside), say(north));
    check("it is centred", Math.abs((north.first + north.last) / 2 - north.w / 2) < 6, say(north));

    const outside = await look([0, 1.5, 16], [0, 1.5, 8]);
    check("from outside the wall it keeps its shape too", Math.abs(outside.across / outside.up - 2) < 0.2, say(outside));
    check("and is upright from outside", upright(outside), say(outside));

    const south = await look([0, 1.5, 0], [0, 1.5, -10]);
    check("a tall picture keeps its shape (1:2)", Math.abs(south.across / south.up - 0.5) < 0.06, say(south));
    check("with the wall either side of it", wall(south.beside), say(south));

    // The west wall is 15.6 m long and 4.8 m from the middle: a round logo stays round, not a wide oval.
    const west = await look([0, 1.5, 0], [-10, 1.5, 0]);
    check("a round SVG logo stays round", west.up > 100 && Math.abs(west.across / west.up - 1) < 0.1, say(west));
    check("with the wall either side of the logo", wall(west.beside), say(west));

    // Without `fit`, nothing changes: Babylon's own texture, stretched.
    const plain = await page.evaluate(() => document.getElementById("plain").texture.getClassName());
    check("a picture without fit is a plain texture, as before", plain == "Texture", plain);
});
