// Browser test of <garden-picture> (WALL-PICTURE-PLAN WP1): a framed picture to hang on a wall.
// (a) "framed": red-blue.png (200 x 100, red left, blue right), 1.2 m wide and no height, so 0.6 m high by its shape;
//     the frame (0.05 wide, 0.04 deep) round it; its back on the origin and its face to -z; a label card under its
//     right-hand corner. A ray from in front hits the picture, the left of it (as seen) red's side (u < 0.5: not
//     mirrored) and the right blue's.
// (b) "poster": frame="none", height="0.5": just the picture, 0.5 high, standing out `depth` from the wall; no label.
// (c) "red": frame="#ff0000": the frame is red.
// (d) "missing": a file that isn't there: garden-model-error, and a plain grey picture three quarters as high as wide
//     in its frame (a hole in the wall would be worse).
// Run after a build: node tests/picture.js   (CONTROL=1 serves the picture upside down in its frame: turned 180°
// about z, so the left is blue: the "not mirrored" lines must FAIL.)
const { run } = require("./harness");
const control = !!process.env.CONTROL;

// The events don't bubble: caught on the way down (capture), from the start, before any picture has built.
run(`<script>
    window.pictureEvents = {};
    document.addEventListener("garden-picture-ready", e => window.pictureEvents[e.target.id] = ["ready", e.detail], true);
    document.addEventListener("garden-model-error", e => window.pictureEvents[e.target.id] = ["error"], true);
</script>
<garden-scene>
    <garden-camera type="arc" position="0 0 -6"></garden-camera>
    <garden-light type="hemi"></garden-light>
    <garden-picture id="framed" src="/tests/fixtures/picture/red-blue.png" width="1.2" label="Red and blue, 2026" position="0 0 0"${control ? ' rotation="0 0 180"' : ""}></garden-picture>
    <garden-picture id="poster" src="/tests/fixtures/picture/red-blue.png" frame="none" width="1" height="0.5" position="3 0 0"></garden-picture>
    <garden-picture id="red" src="/tests/fixtures/picture/red-blue.png" frame="#ff0000" width="1" position="-3 0 0"></garden-picture>
    <garden-picture id="missing" src="/tests/fixtures/picture/none.png" width="1" position="0 -2 0"></garden-picture>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.evaluate(() => Promise.all([...document.querySelectorAll("garden-picture")].map(e => e.whenReady)));
    await frames(10);
    const built = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("garden-picture")].map(e => [e.id, !!e.mesh])));
    check("every picture is built, the missing one too (a grey picture)", JSON.stringify(built) == JSON.stringify({ framed: true, poster: true, red: true, missing: true }), JSON.stringify(built));

    // (a) Sizes, from the world bounding boxes (the frame box, and its picture and label).
    const box = (id, part) => page.evaluate(([id, part]) => {
        const root = document.getElementById(id).mesh;
        const m = part ? root.getChildMeshes(false).find(c => c.name.endsWith(part)) : root;
        if (!m) return null;
        m.computeWorldMatrix(true);
        const b = m.getBoundingInfo().boundingBox;
        const r = v => Math.round(v * 1000) / 1000;
        return { min: [r(b.minimumWorld.x), r(b.minimumWorld.y), r(b.minimumWorld.z)], max: [r(b.maximumWorld.x), r(b.maximumWorld.y), r(b.maximumWorld.z)] };
    }, [id, part]);
    const frame = await box("framed");
    check("framed: the frame is the picture plus 0.05 all round (1.3 x 0.7), its back on the origin, 0.04 deep",
        JSON.stringify(frame) == JSON.stringify({ min: [-0.65, -0.35, -0.04], max: [0.65, 0.35, 0] }), JSON.stringify(frame));
    const size = await page.evaluate(() => document.getElementById("framed").size);
    check("framed: no height given, so the picture's own shape sets it (1.2 x 0.6)", size.width == 1.2 && Math.abs(size.height - 0.6) < 1e-9, JSON.stringify(size));
    const picture = await box("framed", "-picture");
    check("framed: the picture is just in front of the frame's face", picture && picture.max[2] < -0.04 && picture.min[2] > -0.05, JSON.stringify(picture));
    const label = await box("framed", "-label");
    check("framed: a label card under the picture's right-hand corner", label && label.max[0] <= 0.65 + 1e-6 && label.min[0] > 0 && label.max[1] < -0.35, JSON.stringify(label));
    check("framed: fired garden-picture-ready with its size", JSON.stringify(await page.evaluate(() => window.pictureEvents.framed?.[0])) == '"ready"');

    // Seen from in front (-z): the left of the picture is red's side (u < 0.5), the right blue's.
    const hit = x => page.evaluate(x => {
        const scene = document.querySelector("garden-scene").scene;
        const ray = new BABYLON.Ray(new BABYLON.Vector3(x, 0, -5), new BABYLON.Vector3(0, 0, 1), 20);
        const pick = scene.pickWithRay(ray, m => m.name == "framed-picture");
        return pick?.hit ? Math.round(pick.getTextureCoordinates().x * 100) / 100 : null;
    }, x);
    // The camera looks along +z: its left is -x.
    const left = await hit(-0.4), right = await hit(0.4);
    check("framed: a ray from in front hits the picture", left !== null && right !== null, `${left} ${right}`);
    check("framed: not mirrored: its left is the picture's left (u < 0.5)", left !== null && left < 0.5, String(left));
    check("framed: not mirrored: its right is the picture's right (u > 0.5)", right !== null && right > 0.5, String(right));

    // (b) The poster: no frame, the picture itself is the mesh, 0.04 out from the wall, as high as asked.
    const poster = await page.evaluate(() => { const m = document.getElementById("poster").mesh; return { name: m.name, children: m.getChildMeshes().length }; });
    check("poster: frame=none is just the picture, no frame or label", poster.name == "poster" && poster.children == 0, JSON.stringify(poster));
    const posterBox = await box("poster");
    check("poster: 1 x 0.5, standing 0.04 out from the wall", JSON.stringify(posterBox) == JSON.stringify({ min: [2.5, -0.25, -0.04], max: [3.5, 0.25, -0.04] }), JSON.stringify(posterBox));

    // (c) A red frame.
    const red = await page.evaluate(() => document.getElementById("red").mesh.material.diffuseColor.toHexString());
    check("red: frame=\"#ff0000\" makes the frame red", red == "#FF0000", red);

    // (d) The missing picture.
    const missing = await page.evaluate(() => ({ event: window.pictureEvents.missing?.[0], size: document.getElementById("missing").size,
        grey: document.getElementById("missing").mesh.getChildMeshes(false).find(c => c.name.endsWith("-picture"))?.material?.diffuseTexture ? "texture" : "grey" }));
    check("missing: garden-model-error, a grey picture 1 x 0.75 in its frame",
        missing.event == "error" && missing.size.width == 1 && missing.size.height == 0.75 && missing.grey == "grey", JSON.stringify(missing));
});
