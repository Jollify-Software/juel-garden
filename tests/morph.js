// Browser test of <garden-morph>: a morph target on any mesh from another mesh (`from`), an
// `inflate` along the normals, or a seeded `jitter`; `influence` live; animated by
// <garden-animation morph>; made again on the new mesh when its parent rebuilds; gone when removed.
// Run after a build: npm run test:morph.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="arc" alpha="1" beta="1" radius="12" target="0 0 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-sphere id="big" diameter="4" segments="8" visible="false"></garden-sphere>
  <garden-sphere id="ball" diameter="2" segments="8">
    <garden-morph id="grow" name="grow" from="#big" influence="0.5"></garden-morph>
    <garden-morph id="puff" name="puff" inflate="0.5"></garden-morph>
    <garden-morph id="lumps" name="lumps" jitter="0.4" seed="1"></garden-morph>
  </garden-sphere>
  <garden-sphere id="wobbly" diameter="2" segments="8" position="4 0 0">
    <garden-morph name="lumpy" jitter="-0.2 0.2"></garden-morph>
    <garden-animation event="load" morph="lumpy" property="influence" type="float" from="0" to="60" loop="true" speed="60" keyframes="0 0, 30 1, 60 0"></garden-animation>
  </garden-sphere>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.waitForFunction(() => document.getElementById("ball").mesh?.morphTargetManager?.numTargets == 3
        && document.getElementById("wobbly").mesh?.morphTargetManager?.numTargets == 1);
    await frames(5);
    const got = await page.evaluate(() => {
        const mesh = document.getElementById("ball").mesh, manager = mesh.morphTargetManager;
        const base = mesh.getVerticesData("position");
        const t = i => manager.getTarget(i), p = i => t(i).getPositions();
        const top = base.reduce((m, v, i) => i % 3 == 1 ? Math.max(m, v) : m, -Infinity);
        const topOf = arr => arr.reduce((m, v, i) => i % 3 == 1 ? Math.max(m, v) : m, -Infinity);
        let jitter = [Infinity, -Infinity];
        for (let i = 0; i < base.length; i++) { const d = p(2)[i] - base[i]; jitter = [Math.min(jitter[0], d), Math.max(jitter[1], d)]; }
        return { names: [0, 1, 2].map(i => t(i).name), influence: t(0).influence, top: +top.toFixed(2),
            fromTop: +topOf(p(0)).toFixed(2), puffTop: +topOf(p(1)).toFixed(2), jitter: jitter.map(n => +n.toFixed(2)),
            first: +(p(2)[0] - base[0]).toFixed(6), normals: !!t(0).getNormals() };
    });
    check("targets named, from another mesh (the 4 m sphere's top at 2)", got.names.join() == "grow,puff,lumps" && got.fromTop == 2 && got.top == 1, JSON.stringify(got));
    check("inflate moves out along the normals", got.puffTop == 1.5, JSON.stringify(got));
    check("jitter=\"0.4\": every coordinate moved 0 to 0.4; seeded (mulberry32(1)'s first number, 0.627...)", got.jitter[0] >= 0 && got.jitter[1] <= 0.4 && Math.abs(got.first / 0.4 - 0.6270739405881613) < 1e-5, JSON.stringify(got));
    check("influence from the attribute; normals made for the shape", got.influence == 0.5 && got.normals, JSON.stringify(got));

    await page.evaluate(() => document.getElementById("grow").setAttribute("influence", "0.9"));
    await frames(2);
    const live = await page.evaluate(() => ({ same: document.getElementById("ball").mesh.morphTargetManager.numTargets, influence: document.getElementById("grow").target.influence }));
    check("influence changes in place", live.same == 3 && live.influence == 0.9, JSON.stringify(live));

    const seen = new Set();
    for (let i = 0; i < 12; i++) {
        seen.add(await page.evaluate(() => +document.getElementById("wobbly").mesh.morphTargetManager.getTarget(0).influence.toFixed(1)));
        await page.waitForTimeout(80);
    }
    check("a <garden-animation morph> animates the influence", seen.size > 4, JSON.stringify([...seen]));

    await page.evaluate(() => document.getElementById("ball").setAttribute("diameter", "3"));
    await frames(10);
    await page.waitForFunction(() => document.getElementById("ball").mesh?.morphTargetManager?.numTargets == 3, null, { timeout: 5000 }).catch(() => {});
    const rebuilt = await page.evaluate(() => ({ n: document.getElementById("ball").mesh.morphTargetManager?.numTargets, mine: document.getElementById("puff").target != null }));
    check("the parent rebuilt: the targets are made again on its new mesh", rebuilt.n == 3 && rebuilt.mine, JSON.stringify(rebuilt));
    await page.evaluate(() => document.getElementById("lumps").remove());
    await frames(2);
    const left = await page.evaluate(() => document.getElementById("ball").mesh.morphTargetManager.numTargets);
    check("removing a <garden-morph> takes its target off", left == 2, String(left));
});
