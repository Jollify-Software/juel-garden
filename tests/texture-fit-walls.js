// <garden-texture fit> on walls that aren't a box room's (Luke, QUESTIONS §73 addendum): a polygon room's
// edges of different lengths, a rotunda's ring, a free-standing swept <garden-wall> (straight, and an L) and a
// <garden-box wall>. Each shows the picture once per face, whole and centred, at its own shape, upright and the
// right way round, inside and out, with the wall's colour round it. The picture's quadrants are red (top left),
// magenta (top right), green (bottom left) and cyan (bottom right): its top is red-ish, its right half blue-ish.
// The test measures the picture on screen across and up through the middle of the view (a flat face square to
// the camera keeps its shape on screen) and reads its quadrants and the wall beside it.
//   node tests/texture-fit-walls.js
// The control is the library without this change (git stash the src change, npm run build, run this): the
// pictures are stretched or tiled, and the shape and wall-beside checks fail.
const zlib = require("zlib");
const { run } = require("./harness");

/** A PNG `w` by `h` in four quadrants (see above), as a data: URL. */
function png(w, h) {
    const T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = b => { let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (t, d) => { const a = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), s = Buffer.alloc(4); l.writeUInt32BE(d.length); s.writeUInt32BE(crc(a)); return Buffer.concat([l, a, s]); };
    const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
    const rows = [];
    for (let y = 0; y < h; y++) {
        const r = [0];
        for (let x = 0; x < w; x++) {
            const top = y < h / 2, right = x >= w / 2;
            r.push(top ? 230 : 20, top ? 20 : 210, right ? 210 : 20);
        }
        rows.push(Buffer.from(r));
    }
    const file = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head),
        chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
    return "data:image/png;base64," + file.toString("base64");
}

const WIDE = png(64, 32), SQUARE = png(32, 32);
const fitted = src => `<garden-material spec-colour="#000000"><garden-texture src="${src}" fit background="#e0dcd3"></garden-texture></garden-material>`;
const slot = (name, src) => `<garden-material slot="${name}" spec-colour="#000000"><garden-texture src="${src}" fit background="#e0dcd3"></garden-texture></garden-material>`;

// A polygon room: a 16 m south edge, a 10 m east edge, a 4 m north edge, a 12.6 m slant and a 6 m west edge.
const HTML = `
<garden-scene>
  <garden-camera type="free"></garden-camera>
  <garden-light></garden-light>
  <garden-room id="poly" type="polygon" height="3" points="-8 -5, 8 -5, 8 5, 4 5, -8 1">${slot("wall", WIDE)}</garden-room>
  <garden-room id="round" type="rotunda" width="20" height="3" position="40 0 0">${slot("wall", SQUARE)}</garden-room>
  <garden-wall id="straight" points="-5 0 0, 5 0 0" height="3" position="0 0 40">${fitted(WIDE)}</garden-wall>
  <garden-wall id="ell" points="-5 0 0, 5 0 0, 5 0 8" height="3" position="40 0 40">${fitted(WIDE)}</garden-wall>
  <garden-room id="cutpoly" type="polygon" height="3" position="0 0 80" points="-8 -5, 8 -5, 8 5, 4 5, -8 1">${slot("wall", WIDE)}</garden-room>
  <garden-opening between="#cutpoly" position="6 1 75" width="1.5" height="2" depth="0.6"></garden-opening>
  <garden-box id="box" wall width="10" height="3" depth="0.2" position="0 1.5 -40">${fitted(WIDE)}</garden-box>
</garden-scene>`;

run(HTML, async ({ page, check }) => {
    await page.waitForFunction(() => [...document.querySelectorAll("garden-texture[fit]")].every(t => t.fitted), null, { timeout: 20000 })
        .catch(() => console.log("(not every picture says it was fitted: the control?)"));
    await page.waitForTimeout(500);

    // From `from`, looking at `to`: the picture's extent across (a row a little above the middle: the middle row
    // is where its halves meet) and up (the middle column), its quadrants, and the wall either side of it.
    const look = (from, to) => page.evaluate(async ([from, to]) => {
        const scene = document.querySelector("garden-scene").scene, camera = scene.activeCamera, engine = scene.getEngine();
        engine.stopRenderLoop();
        const V = camera.position.constructor;
        camera.position = new V(...from);
        camera.setTarget(new V(...to));
        for (let i = 0; i < 5; i++) scene.render();
        const canvas = engine.getRenderingCanvas(), w = canvas.width, h = canvas.height;
        const px = await engine.readPixels(0, 0, w, h); // RGBA, bottom row first
        const at = (x, y) => { const i = (Math.round(y) * w + Math.round(x)) * 4; return [px[i], px[i + 1], px[i + 2]]; };
        const picture = c => Math.max(...c) - Math.min(...c) > 45;
        const extent = (n, get, mid, gap = 0) => {
            // The run of picture pixels through `mid`, across a blurred line of up to `gap` pixels (where the
            // red and green halves meet, the blend is dull).
            if (!picture(get(mid))) return { first: -1, last: -1 };
            const reach = (from, step) => {
                let i = from, miss = 0;
                while (i + step >= 0 && i + step < n && miss <= gap) {
                    i += step;
                    if (picture(get(i))) miss = 0; else miss++;
                }
                return i - step * miss;
            };
            return { first: reach(mid, -1), last: reach(mid, 1) };
        };
        const row = (h >> 1) + 12, across = extent(w, x => at(x, row), w >> 1), up = extent(h, y => at(w >> 1, y), row, 12);
        const spanX = across.last - across.first, spanY = up.last - up.first;
        const quarter = (fx, fy) => at(across.first + spanX * fx, up.first + spanY * fy);
        return {
            across: across.first < 0 ? 0 : spanX + 1, up: up.first < 0 ? 0 : spanY + 1,
            topLeft: quarter(0.25, 0.75), topRight: quarter(0.75, 0.75), bottomLeft: quarter(0.25, 0.25),
            left: across.first > 30 ? at(across.first - 20, row) : null, right: across.last < w - 31 ? at(across.last + 20, row) : null,
            centre: across.first < 0 ? 0 : (across.first + across.last) / 2 - w / 2, middle: at(w >> 1, h >> 1), w,
        };
    }, [from, to]);

    const wall = c => !!c && Math.max(...c) - Math.min(...c) < 40 && Math.min(...c) > 60;
    const say = r => `${r.across} x ${r.up} px (${r.up ? (r.across / r.up).toFixed(2) : "-"}), top left ${r.topLeft}, top right ${r.topRight}, bottom left ${r.bottomLeft}, beside ${r.left} / ${r.right}, off centre ${r.centre}`;
    const shape = (r, want, tolerance = 0.1) => r.up > 40 && Math.abs(r.across / r.up - want) <= want * tolerance;
    const upright = r => r.topLeft[0] > 2 * r.topLeft[1] && r.bottomLeft[1] > 2 * r.bottomLeft[0];
    const unmirrored = r => r.topRight[2] > r.topLeft[2] + 40;
    const checkFace = async (name, from, to, want, { sides = "both", centred = true } = {}) => {
        const r = await look(from, to);
        check(`${name}: keeps its shape (${want}:1)`, shape(r, want), say(r));
        check(`${name}: upright and the right way round`, upright(r) && unmirrored(r), say(r));
        check(`${name}: the wall beside it, not the picture stretched`,
            (sides != "right" ? wall(r.left) : true) && (sides != "left" ? wall(r.right) : true), say(r));
        if (centred)
            check(`${name}: centred`, Math.abs(r.centre) < 8, say(r));
        return r;
    };

    // Polygon room (at the origin). The south edge's inner face is 0.2 in from z = -5.
    await checkFace("polygon, long south edge, inside", [0, 1.5, 2.5], [0, 1.5, -10], 2);
    await checkFace("polygon, long south edge, outside", [0, 1.5, -14], [0, 1.5, 0], 2);
    // The 4 m north edge (x 4..8): the picture is as wide as fits it (less the wall), still 2:1. Beside it on the
    // left is the slant's outer face; on the right, past the corner, the sky.
    await checkFace("polygon, short north edge, outside", [6, 1.5, 12], [6, 1.5, 0], 2, { sides: "left" });

    // The same room with a doorway cut in its south edge, off the picture: the cut makes the room a new mesh, and
    // the picture is laid on it again.
    const vertices = await page.evaluate(() => ["poly", "cutpoly"].map(id => document.getElementById(id).mesh.getTotalVertices()));
    check("the doorway cut the second room", vertices[0] != vertices[1], JSON.stringify(vertices));
    await checkFace("polygon with a doorway, south edge, inside", [0, 1.5, 82.5], [0, 1.5, 70], 2);
    await checkFace("polygon with a doorway, south edge, outside", [0, 1.5, 66], [0, 1.5, 80], 2);

    // Rotunda (centre 40 0 0, radius 10): once inside and once outside, both on its south side.
    await checkFace("rotunda, inside (south)", [40, 1.5, 0], [40, 1.5, -10], 1);
    await checkFace("rotunda, outside (south)", [40, 1.5, -24], [40, 1.5, 0], 1);
    const north = await look([40, 1.5, 0], [40, 1.5, 10]);
    check("rotunda: the picture is shown once, not again round the ring (north is plain wall)", north.across == 0 && wall(north.middle), JSON.stringify(north.middle));

    // Free-standing swept walls: both faces of a straight one, and the east run of an L (its own face).
    await checkFace("swept wall, south face", [0, 1.5, 30], [0, 1.5, 40], 2);
    await checkFace("swept wall, north face", [0, 1.5, 50], [0, 1.5, 40], 2);
    await checkFace("L wall, east run, outside", [55, 1.5, 44], [45, 1.5, 44], 2);

    // A <garden-box wall>: both broad faces, and its narrow end plain (no squeezed copy).
    await checkFace("box wall, south face", [0, 1.5, -50], [0, 1.5, -40], 2);
    await checkFace("box wall, north face", [0, 1.5, -30], [0, 1.5, -40], 2);
    const end = await look([8, 1.5, -40], [0, 1.5, -40]);
    check("box wall, east end: plain wall, no squeezed picture", end.across == 0 && wall(end.middle), JSON.stringify(end.middle));
});
