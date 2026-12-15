// Browser test of <garden-word-art> (jollify WORD-ART-PLAN WA7c): a Word art picture's letters made solid.
// (a) ring.svg, an older picture with every letter in one path: a square O, its middle a hole. The mesh is the size
//     its attributes say (2 m high, as wide, 0.5 m deep), standing on its origin; it is closed (every edge shared by
//     two triangles, once each way round), its faces turned out (the front to -z, the back to +z, the outer sides out,
//     the hole's sides into the hole), and a ray through the middle goes through while one through the ring hits.
// (b) Juel's own saved "Summer Fair / OPEN 8" in an arch (letters apart, from WA7b; Juel's stand-in test font, so
//     mostly boxes): its 15 letters, 1 m high, its face the recipe's red. "Hope Charity Shop and Café" in Poppins (an
//     older picture, one path): its 34 outlines are 24 pieces with 10 holes (o, p, e, a, o, p, a, d, a, é). (c) The gradient one: red at the top, gold at the bottom.
//     (d) The 3D edge one: its sides the edge's colour. (e) `colour` dresses it all, no picture colours. (f) A missing
//     file: `garden-model-error`, nothing built, no page error.
// Run after a build: node tests/word-art.js   (CONTROL=1 builds the ring with its hole as a piece of its own: the hole
// lines must FAIL.)
const { run } = require("./harness");
const control = !!process.env.CONTROL;

run(`<garden-scene>
    <garden-camera type="arc" position="0 1 -8"></garden-camera>
    <garden-light type="hemi"></garden-light>
    <garden-word-art id="ring" src="/tests/fixtures/word-art/${control ? "ring-control" : "ring"}.svg" height="2" depth="0.5" position="-3 0 0"></garden-word-art>
    <garden-word-art id="arch" src="/tests/fixtures/word-art/summer-fair-arch.svg" height="1" position="2 0 0"></garden-word-art>
    <garden-word-art id="gradient" src="/tests/fixtures/word-art/summer-fair-gradient.svg" height="1" position="2 1.5 0"></garden-word-art>
    <garden-word-art id="edge" src="/tests/fixtures/word-art/summer-fair-edge.svg" height="1" position="2 -1.5 0"></garden-word-art>
    <garden-word-art id="plain" src="/tests/fixtures/word-art/summer-fair-arch.svg" height="1" colour="#00ff00" position="2 3 0"></garden-word-art>
    <garden-word-art id="hope" src="/tests/fixtures/word-art/hope-cafe.svg" height="1" position="0 -3 0"></garden-word-art>
    <garden-word-art id="wide" src="/tests/fixtures/word-art/hope-cafe.svg" width="6" depth="0.1" position="0 -5 0"></garden-word-art>
    <garden-word-art id="boxed" src="/tests/fixtures/word-art/ring.svg" width="3" height="1" position="-3 -5 0"></garden-word-art>
    <garden-word-art id="missing" src="/tests/fixtures/word-art/none.svg"></garden-word-art>
</garden-scene>`, async ({ page, check, frames }) => {
    if (control) {
        // The ring with its middle drawn the same way round as the outside: nonzero fill makes it solid, and a
        // reader that took every contour as a piece would too. Served in place of ring.svg.
        await page.route("**/ring-control.svg", route => route.fulfill({ status: 200, contentType: "image/svg+xml",
            body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0L100 0L100 100L0 100ZM0 0L100 0L100 100L0 100Z"/></svg>' }));
        await page.reload();
        await page.waitForFunction(() => document.querySelector("garden-scene")?.scene?.getFrameId() > 10);
    }
    await page.evaluate(() => Promise.all([...document.querySelectorAll("garden-word-art")].map(e => e.whenReady)));
    await frames(10);
    const details = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("garden-word-art")].map(e => [e.id, !!e.mesh])));
    check("every picture that exists is built, the missing one isn't", JSON.stringify(details) == JSON.stringify({ ring: true, arch: true, gradient: true, edge: true, plain: true, hope: true, wide: true, boxed: true, missing: false }), JSON.stringify(details));

    // (a) The ring.
    const ring = await page.evaluate(() => {
        const m = document.getElementById("ring").mesh;
        const b = m.getBoundingInfo().boundingBox;
        const pos = m.getVerticesData("position"), nor = m.getVerticesData("normal"), idx = m.getIndices(), derived = [];
        BABYLON.VertexData.ComputeNormals(pos, idx, derived);
        // Closed and consistent: weld by position, then every directed edge has its reverse, once.
        const key = v => [0, 1, 2].map(k => Math.round(pos[v * 3 + k] * 1e4)).join(",");
        const edges = new Map();
        for (let t = 0; t < idx.length; t += 3)
            for (let e = 0; e < 3; e++) {
                const a = key(idx[t + e]), c = key(idx[t + (e + 1) % 3]);
                if (a == c) continue;
                edges.set(a + ">" + c, (edges.get(a + ">" + c) ?? 0) + 1);
            }
        let open = 0;
        for (const [k, n] of edges) { const [a, c] = k.split(">"); if (n != 1 || edges.get(c + ">" + a) != 1) open++; }
        // Each face's way out, by the triangles' winding (what culling goes by), averaged over the face's vertices.
        // (A side's corners are shared by two sides, so its normals average to about ±0.5 across, as polygon-winding.js
        // finds: the sign is what counts.)
        // A face's vertices: by where they are and which way their stored normal points (a side shares its corners'
        // places with the faces).
        const face = test => { let s = [0, 0, 0], n = 0;
            for (let v = 0; v < pos.length / 3; v++) if (test(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], nor[v * 3 + 2])) { for (let k = 0; k < 3; k++) s[k] += derived[v * 3 + k]; n++; }
            return n ? s.map(x => +(x / n).toFixed(2)) : null; };
        const e = 1e-3, z0 = b.minimum.z, z1 = b.maximum.z;
        return {
            size: [b.maximum.x - b.minimum.x, b.maximum.y - b.minimum.y, b.maximum.z - b.minimum.z].map(x => +x.toFixed(3)),
            bottom: +b.minimum.y.toFixed(3), middleX: +((b.minimum.x + b.maximum.x) / 2).toFixed(3), middleZ: +((b.minimum.z + b.maximum.z) / 2).toFixed(3),
            open, edges: edges.size,
            front: face((x, y, z, nz) => Math.abs(z - z0) < e && Math.abs(nz) > 0.5),
            back: face((x, y, z, nz) => Math.abs(z - z1) < e && Math.abs(nz) > 0.5),
            // In metres: the O is 2 wide, its middle from -0.4 to 0.4 (30..70 of 100, centred), 0.6 to 1.4 up.
            outerRight: face((x, y, z, nz) => Math.abs(x - 1) < e && Math.abs(nz) < 0.5),
            holeRight: face((x, y, z, nz) => Math.abs(x - 0.4) < e && y > 0.6 - e && y < 1.4 + e && Math.abs(nz) < 0.5),
        };
    });
    check("the ring is the size its attributes say, 2 m high, as wide, 0.5 m deep", JSON.stringify(ring.size) == "[2,2,0.5]", JSON.stringify(ring.size));
    check("…standing on its origin, its middle on it (across and through)", ring.bottom == 0 && ring.middleX == 0 && ring.middleZ == 0, `${ring.bottom}, ${ring.middleX}, ${ring.middleZ}`);
    const sizes = await page.evaluate(() => Object.fromEntries(["wide", "boxed"].map(id => {
        const b = document.getElementById(id).mesh.getBoundingInfo().boundingBox;
        return [id, [b.maximum.x - b.minimum.x, b.maximum.y - b.minimum.y, b.maximum.z - b.minimum.z].map(x => +x.toFixed(3))];
    })));
    check("width= sizes it by its width, the height following", sizes.wide[0] == 6 && sizes.wide[1] > 0.3 && sizes.wide[1] < 3 && sizes.wide[2] == 0.1, JSON.stringify(sizes.wide));
    check("width= and height= together: as big as fits in both (the square O 1 m)", JSON.stringify(sizes.boxed) == "[1,1,0.2]", JSON.stringify(sizes.boxed));
    check("…closed: every edge shared by two triangles, once each way round", ring.open == 0 && ring.edges > 0, `${ring.open} of ${ring.edges}`);
    check("…its front faces -z and its back +z", ring.front?.[2] < -0.9 && ring.back?.[2] > 0.9, JSON.stringify([ring.front, ring.back]));
    check("…its outer side faces out", ring.outerRight?.[0] > 0.25, JSON.stringify(ring.outerRight));
    check("…and the hole's side faces into the hole", ring.holeRight?.[0] < -0.25, JSON.stringify(ring.holeRight));
    const rays = await page.evaluate(() => {
        const scene = document.querySelector("garden-scene").scene, m = document.getElementById("ring").mesh;
        m.computeWorldMatrix(true);
        const hit = (x, y) => scene.pickWithRay(new BABYLON.Ray(new BABYLON.Vector3(x, y, -5), new BABYLON.Vector3(0, 0, 1), 20), mesh => mesh == m).hit;
        return { middle: hit(-3, 1), ring: hit(-3 - 0.7, 1) };
    });
    check("a ray through the O's middle goes through (the light comes through)", rays.middle === false, JSON.stringify(rays));
    check("…and one through the ring hits it", rays.ring === true, JSON.stringify(rays));

    // (b)–(e) Juel's own Word art.
    const ready = await page.evaluate(() => new Promise(resolve => {
        // Built already: build it again to hear its event.
        const e = document.getElementById("arch");
        e.addEventListener("garden-word-art-ready", ev => resolve(ev.detail), { once: true });
        e.height = 1.0001;
    }));
    check("Summer Fair / OPEN 8: its 15 letters, each a piece", ready.letters == 15 && ready.pieces >= 15, JSON.stringify(ready));
    const hope = await page.evaluate(() => new Promise(resolve => {
        const e = document.getElementById("hope");
        e.addEventListener("garden-word-art-ready", ev => resolve(ev.detail), { once: true });
        e.height = 1.0001;
    }));
    check("Hope Charity Shop and Café (Poppins, one path): 24 pieces with 10 holes", hope.pieces == 24 && hope.holes == 10, JSON.stringify(hope));
    await page.evaluate(() => document.getElementById("arch").whenReady);
    const looks = await page.evaluate(() => {
        const read = id => {
            const m = document.getElementById(id).mesh, b = m.getBoundingInfo().boundingBox;
            const pos = m.getVerticesData("position"), nor = m.getVerticesData("normal"), col = m.getVerticesData("color");
            const at = (test) => { let s = [0, 0, 0], n = 0;
                for (let v = 0; v < pos.length / 3; v++) if (test(v)) { for (let k = 0; k < 3; k++) s[k] += col[v * 4 + k]; n++; }
                return n ? s.map(x => Math.round(x / n * 255)) : null; };
            const front = v => nor[v * 3 + 2] < -0.5, h = b.maximum.y - b.minimum.y;
            return {
                height: +h.toFixed(3), coloured: !!col,
                face: col && at(front),
                top: col && at(v => front(v) && pos[v * 3 + 1] > b.maximum.y - h * 0.15),
                bottom: col && at(v => front(v) && pos[v * 3 + 1] < b.minimum.y + h * 0.15),
                sides: col && at(v => Math.abs(nor[v * 3 + 2]) < 0.5),
            };
        };
        return { arch: read("arch"), gradient: read("gradient"), edge: read("edge"), plain: read("plain") };
    });
    check("it is 1 m high", Math.abs(looks.arch.height - 1) < 0.01, String(looks.arch.height));
    check("its face is the recipe's red (#c0392b)", JSON.stringify(looks.arch.face) == "[192,57,43]", JSON.stringify(looks.arch.face));
    check("…its sides the red darkened", looks.arch.sides && looks.arch.sides[0] < 150 && looks.arch.sides[0] > 80, JSON.stringify(looks.arch.sides));
    const g = looks.gradient;
    check("a gradient from red to gold, top to bottom: red at the top, gold at the bottom",
        g.top[1] < 110 && g.bottom[1] > 170 && g.bottom[0] > 230, JSON.stringify([g.top, g.bottom]));
    check("a 3D edge's colour (#7a1f16) on the sides", JSON.stringify(looks.edge.sides) == "[122,31,22]", JSON.stringify(looks.edge.sides));
    const plain = await page.evaluate(() => { const m = document.getElementById("plain").mesh; return { coloured: !!m.getVerticesData("color"), diffuse: m.material?.diffuseColor?.toHexString() }; });
    check("colour= dresses it all instead of the picture's colours", !plain.coloured && plain.diffuse == "#00FF00", JSON.stringify(plain));
    await page.screenshot({ path: require("path").join(__dirname, "word-art.png") });
});
