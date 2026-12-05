// Browser test of <garden-lod> (levels of detail on a mesh: a plainer mesh from a distance, an
// empty level for nothing) and `grid-instances` (a grid's copies as Babylon instances, each
// choosing its own level). Run after a build: npm run test:lod.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" alpha="1.570796" beta="1.570796" radius="10" target="0 0 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-sphere id="ball" diameter="1" segments="32" position="0 0 0" grid="3 1 1" grid-spacing="30 0 0" grid-instances instance-colours="#ff0000 #00ff00">
    <garden-lod id="mid" distance="15"><garden-sphere id="mid-mesh" diameter="1" segments="8"></garden-sphere></garden-lod>
    <garden-lod id="far" distance="40"><garden-sphere id="far-mesh" diameter="1" segments="3"></garden-sphere></garden-lod>
    <garden-lod id="none" distance="60"></garden-lod>
  </garden-sphere>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.waitForFunction(() => document.getElementById("ball").mesh?.getLODLevels().length == 3, null, { timeout: 10000 });
    await frames(3);
    const got = await page.evaluate(() => {
        const ball = document.getElementById("ball"), mesh = ball.mesh;
        return { levels: mesh.getLODLevels().map(l => [l.distanceOrScreenCoverage, l.mesh?.id ?? l.mesh?.name ?? null, l.mesh ? l.mesh.element?.id : null]),
            instances: mesh.instances.length, parented: mesh.instances.every(i => i.parent === mesh), visible: mesh.isVisible,
            xs: mesh.instances.map(i => i.position.x), owner: mesh.instances[0].element === ball,
            colours: mesh.instances.map(i => i.instancedBuffers.color.asArray().slice(0, 3).join()) };
    });
    check("three levels (Babylon keeps them farthest first), the farthest empty", JSON.stringify(got.levels.map(l => [l[0], l[2]])) == JSON.stringify([[60, null], [40, "far-mesh"], [15, "mid-mesh"]]), JSON.stringify(got));
    check("grid-instances: 3 Babylon instances, children of the hidden mesh, 30 m apart", got.instances == 3 && got.parented && !got.visible && got.xs.join() == "0,30,60" && got.owner, JSON.stringify(got));
    check("instance-colours on instances", got.colours.join("|") == "1,0,0|0,1,0|1,0,0", JSON.stringify(got));

    // Each copy picks its own level by its distance from the camera (at z = 10 looking at the origin).
    const pick = () => page.evaluate(() => {
        const mesh = document.getElementById("ball").mesh, camera = document.querySelector("garden-scene").scene.activeCamera;
        return mesh.instances.map(i => { const l = i.sourceMesh.getLOD(camera, i.getBoundingInfo().boundingSphere); return l ? (l.element?.id ?? l.name) : null; });
    });
    let levels = await pick();
    check("each copy its own level: 10 m the mesh, 32 m mid, 61 m none", levels.join() == "ball,mid-mesh,", JSON.stringify(levels));

    // The level meshes are drawn only as levels: nothing is drawn at their own place.
    const drawn = await page.evaluate(() => {
        const scene = document.querySelector("garden-scene").scene;
        scene.render();
        return scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length).map(m => m.element?.id ?? m.name);
    });
    check("a level's own mesh isn't drawn on its own", !drawn.includes("far-mesh"), JSON.stringify(drawn));

    // distance changes at once; a removed level goes.
    await page.evaluate(() => document.getElementById("mid").setAttribute("distance", "35"));
    await frames(3);
    levels = await pick();
    check("distance changes at once (mid from 35 m: the 32 m copy is itself again)", levels.join() == "ball,ball,", JSON.stringify(levels));
    await page.evaluate(() => document.getElementById("none").remove());
    await frames(3);
    levels = await pick();
    check("a removed empty level: the far copy is drawn as the far level", levels.join() == "ball,ball,far-mesh", JSON.stringify(levels));

    // coverage: the distances are shares of the screen.
    await page.evaluate(() => document.getElementById("ball").setAttribute("coverage", ""));
    await frames(30);
    const cov = await page.evaluate(() => { const m = document.getElementById("ball").mesh; return { n: m.getLODLevels().length, cov: m.useLODScreenCoverage, inst: m.instances.length, disposed: m.isDisposed() }; });
    check("coverage: Babylon's useLODScreenCoverage, the levels kept on a rebuilt mesh", cov.n == 2 && cov.cov && cov.inst == 3, JSON.stringify(cov));
});
