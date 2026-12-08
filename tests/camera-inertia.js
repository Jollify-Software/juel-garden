// Browser test of `inertia` on <garden-camera>: Babylon's `inertia` (how much speed the camera keeps
// each frame), set when the camera is built and on a change. Unset keeps Babylon's 0.9, so a camera
// that never names it (a game's) glides as it always did. The glide after a push is measured too: at
// 0.7 a free camera coasts about a third as far as at 0.9. Run after a build.
const { run } = require("./harness");

const scene = camera => `<garden-scene>
    ${camera}
    <garden-light type="hemispheric"></garden-light>
    <garden-box width="1" height="1" depth="1" position="0 0 10"></garden-box>
</garden-scene>`;

run(scene(`<garden-camera id="cam" type="free" position="0 1 0" inertia="0.7"></garden-camera>`),
async ({ page, check, frames, open }) => {
    // One push of 0.1 along z, as a key press gives, then the distance coasted once it settles.
    const coast = () => page.evaluate(async () => {
        const c = document.getElementById("cam").camera, z0 = c.position.z;
        c.cameraDirection.z += 0.1;
        for (let i = 0; i < 120; i++) await new Promise(r => requestAnimationFrame(r));
        return c.position.z - z0;
    });
    const inertia = () => page.evaluate(() => document.getElementById("cam").camera.inertia);

    await frames(10);
    let value = await inertia();
    check("inertia sets the camera's inertia", Math.abs(value - 0.7) < 1e-9, String(value));
    const short = await coast();

    // A change applies.
    value = await page.evaluate(async () => {
        const el = document.getElementById("cam");
        el.setAttribute("inertia", "0.5");
        await new Promise(r => setTimeout(r, 50));
        return el.camera.inertia;
    });
    check("a change to inertia applies", Math.abs(value - 0.5) < 1e-9, String(value));

    // An arc camera takes it too.
    await open(scene(`<garden-camera id="cam" type="arc" alpha="0.6" beta="1.1" radius="5" target="0 0 0" inertia="0.6"></garden-camera>`));
    value = await inertia();
    check("an arc camera takes inertia", Math.abs(value - 0.6) < 1e-9, String(value));

    // Control: without it, Babylon's 0.9, and a longer glide.
    await open(scene(`<garden-camera id="cam" type="free" position="0 1 0"></garden-camera>`));
    await frames(10);
    value = await inertia();
    check("control: without inertia, the camera keeps Babylon's 0.9", Math.abs(value - 0.9) < 1e-9, String(value));
    const long = await coast();
    check("at 0.7 the glide after a push is about a third of 0.9's", short > 0 && long > 0 && short / long > 0.25 && short / long < 0.45,
        `0.7: ${short.toFixed(3)} m, 0.9: ${long.toFixed(3)} m`);
});
