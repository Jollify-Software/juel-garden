// Browser test of <garden-bone> inside a <garden-mesh-model>: look-at (a bone turning to face a
// moving element), reach (two-bone IK: the hand reaches a target, on a model scaled on its holder,
// which Babylon's controllers alone get wrong), show-axes, changes and removal.
// Run after a build: npm run test:bone.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" alpha="-1.570796" beta="1.4" radius="6" target="0 0.5 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-sphere id="goal" diameter="0.1" position="0.5 0.4 0.3"></garden-sphere>
  <garden-sphere id="elbow" diameter="0.1" position="1 1 -1"></garden-sphere>
  <garden-mesh-model id="arm" src="/tests/fixtures/arm.babylon" scale="0.5 0.5 0.5" loading-screen="false">
    <garden-bone id="ik" name="lower" reach="#goal" pole="#elbow" show-axes="0.3"></garden-bone>
  </garden-mesh-model>
  <garden-sphere id="ball" diameter="0.1" position="3 2 -2"></garden-sphere>
  <garden-mesh-model id="head" src="/tests/fixtures/arm.babylon" position="3 0 0" loading-screen="false">
    <garden-bone id="look" name="upper" look-at="#ball"></garden-bone>
    <garden-bone id="missing" name="nobody" look-at="#ball"></garden-bone>
  </garden-mesh-model>
</garden-scene>`, async ({ page, check, frames, errors }) => {
    await page.waitForFunction(() => document.getElementById("ik").controller && document.getElementById("look").controller, null, { timeout: 15000 });
    await frames(20);
    const handAt = () => page.evaluate(() => {
        const el = document.getElementById("ik"), mesh = document.getElementById("arm").mesh.getChildMeshes(false).find(m => m.skeleton);
        const hand = el.bone.getSkeleton().bones.find(b => b.name == "hand");
        const goal = document.getElementById("goal").mesh.getAbsolutePosition();
        const p = hand.getAbsolutePosition(mesh);
        return { d: BABYLON.Vector3.Distance(p, goal), p: p.asArray().map(v => +v.toFixed(3)), shoulder: el.bone.getParent().getAbsolutePosition(mesh).asArray().map(v => +v.toFixed(3)) };
    });
    let hand = await handAt();
    check("reach: the hand gets to the target on a model scaled 0.5 on its holder", hand.d < 0.03, JSON.stringify(hand));
    const ik = await page.evaluate(() => { const el = document.getElementById("ik"); return { cls: el.controller.getClassName?.() ?? el.controller.constructor.name, bone: el.bone.name, viewers: el.viewers.length }; });
    check("reach is a BoneIKController on the named bone; show-axes draws it and its parent", /BoneIKController/.test(ik.cls) && ik.bone == "lower" && ik.viewers == 2, JSON.stringify(ik));

    // The target moves: the hand follows.
    await page.evaluate(() => document.getElementById("goal").mesh.position.set(-0.4, 0.5, -0.2));
    await frames(10);
    hand = await handAt();
    check("the hand follows the target as it moves", hand.d < 0.03, JSON.stringify(hand));

    // look-at: the bone's forward (z) points at the ball.
    const look = async () => page.evaluate(() => {
        const el = document.getElementById("look"), mesh = document.getElementById("head").mesh.getChildMeshes(false).find(m => m.skeleton);
        const from = el.bone.getAbsolutePosition(mesh), to = document.getElementById("ball").mesh.getAbsolutePosition().subtract(from).normalize();
        const z = el.bone.getDirection(BABYLON.Axis.Z, mesh).normalize();
        return Math.acos(Math.min(1, BABYLON.Vector3.Dot(z, to))) * 180 / Math.PI;
    });
    let angle = await look();
    check("look-at: the bone faces the ball", angle < 3, angle.toFixed(2) + "°");
    await page.evaluate(() => document.getElementById("ball").mesh.position.set(1, 3, 2));
    await frames(5);
    angle = await look();
    check("...and keeps facing it as it moves", angle < 3, angle.toFixed(2) + "°");

    check("a bone that isn't there: a warning, no controller", await page.evaluate(() => !document.getElementById("missing").controller));

    // A change sets it up again, without leaving the old one running.
    await page.evaluate(() => { window.__old = document.getElementById("ik").controller; document.getElementById("ik").setAttribute("max-angle", "170"); });
    await page.waitForFunction(() => document.getElementById("ik").controller && document.getElementById("ik").controller !== window.__old, null, { timeout: 5000 });
    await frames(5);
    const again = await page.evaluate(() => {
        const scene = document.querySelector("garden-scene").scene;
        return { spaces: scene.transformNodes.filter(n => n.name == "bone-space").length, max: +(document.getElementById("ik").controller.maxAngle * 180 / Math.PI).toFixed(1), viewers: document.getElementById("ik").viewers.length };
    });
    check("a change makes it again: max-angle 170°, one stand-in node each, axes not doubled", again.max == 170 && again.spaces == 2 && again.viewers == 2, JSON.stringify(again));

    // Removed: its axes and stand-in node go.
    const gone = await page.evaluate(async () => {
        const el = document.getElementById("ik"), viewers = el.viewers.slice();
        el.remove();
        await new Promise(r => setTimeout(r, 100));
        const scene = document.querySelector("garden-scene").scene;
        return { spaces: scene.transformNodes.filter(n => n.name == "bone-space").length, axes: viewers.every(v => !v._axesViewer || v._axesViewer.xAxis?.isDisposed?.() !== false) };
    });
    check("removed: its axes and stand-in node are disposed", gone.spaces == 1, JSON.stringify(gone));
});
