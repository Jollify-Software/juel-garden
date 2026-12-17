// Browser test of <garden-physics>'s rest check: "garden-rest" waits until every body has stayed
// under `rest-speed` for `rest-time` (0.2 s by default), not one slow step. A ball sent straight at
// a wall stops dead for one step as it bounces (Havok's contact takes its speed away, then the
// restitution gives it back the step after), and with no settle time that one step ended a
// turn-based game's shot while the ball was still flying back off the wall.
// Run after a build: npm run test:physics-rest.
const { run } = require("./harness");

const scene = restTime => `
<garden-scene>
  <garden-physics gravity="0 0 0" rest-speed="0.06"${restTime == null ? "" : ` rest-time="${restTime}"`}></garden-physics>
  <garden-camera position="0 3 -14"></garden-camera>
  <garden-light></garden-light>
  <garden-box id="wall" physics="static" restitution="0.8" friction="0.05" width="2" height="12" depth="12" position="6 0 0"></garden-box>
  <garden-sphere id="ball" physics restitution="0.9" friction="0.05" linear-damping="1.5" angular-damping="0.3" diameter="1" position="0 0 0"></garden-sphere>
</garden-scene>`;

// Shoots the ball straight at the wall at `speed` and watches every physics step for 1.5 s: did a
// step after the shot stop dead (the bounce), and did garden-rest fire while the ball was still
// going to move (a step faster than 0.5 after the rest)?
const shoot = (page, speed) => page.evaluate(speed => new Promise(resolve => {
    const physics = document.querySelector("garden-physics");
    const ball = document.getElementById("ball");
    const s = document.querySelector("garden-scene").scene;
    ball.teleport("0 0 0");
    setTimeout(() => {
        const body = ball.physicsAggregate.body;
        let steps = 0, deadStop = false, bounced = false, restAt = -1, movedAfterRest = 0;
        const onRest = () => { if (restAt < 0) restAt = steps; };
        physics.addEventListener("garden-rest", onRest);
        const o = s.onAfterPhysicsObservable.add(() => {
            steps++;
            const v = body.getLinearVelocity();
            if (steps > 1 && v.length() < physics.restSpeed && !bounced) deadStop = true;
            if (v.x < -0.5) bounced = true;
            if (restAt >= 0 && v.length() > 0.5) movedAfterRest = Math.max(movedAfterRest, +v.length().toFixed(2));
        });
        ball.setVelocity(`${speed} 0 0`);
        setTimeout(() => {
            s.onAfterPhysicsObservable.remove(o);
            physics.removeEventListener("garden-rest", onRest);
            resolve({ speed, steps, deadStop, bounced, restAt, movedAfterRest, atRest: physics.atRest });
        }, 1500);
    }, 300);
}), speed);

run(scene(null), async ({ page, check, open }) => {
    await page.waitForFunction(() => document.getElementById("ball").physicsAggregate && document.getElementById("wall").physicsAggregate);
    const restTime = await page.evaluate(() => document.querySelector("garden-physics").restTime);
    check("rest-time is 0.2 s by default", restTime === 0.2, String(restTime));

    // Head-on bounces at a few speeds: no garden-rest while the ball is still to fly back.
    let deadStops = 0;
    for (const speed of [10, 14, 20]) {
        const r = await shoot(page, speed);
        if (r.deadStop) deadStops++;
        check(`a head-on bounce at ${speed}: no garden-rest while the ball still moves`, r.bounced && r.movedAfterRest == 0, JSON.stringify(r));
    }
    // Whether this Havok build still stops a ball dead for a step as it bounces (what the settle
    // time is for); if it never does, the checks above would pass without it too.
    console.log(`      (bounces with a dead stop: ${deadStops} of 3)`);

    // And once it does stop, garden-rest comes.
    const rested = await page.evaluate(() => new Promise(resolve => {
        const physics = document.querySelector("garden-physics");
        if (physics.atRest) return resolve(true);
        physics.addEventListener("garden-rest", () => resolve(true), { once: true });
        setTimeout(() => resolve(false), 10000);
    }));
    check("garden-rest fires once the ball has stopped", rested);

    // rest-time="0": the old behaviour, a rest on the first slow step, which a head-on bounce has.
    await open(scene(0));
    await page.waitForFunction(() => document.getElementById("ball").physicsAggregate);
    const old = await shoot(page, 12);
    console.log(`      (rest-time="0", head-on at 12: ${old.deadStop ? "dead stop" : "no dead stop"}, ` +
        `${old.movedAfterRest ? `rested mid-bounce, then moved at ${old.movedAfterRest}` : "no early rest"})`);
    check("rest-time=\"0\" still reports a rest", await page.evaluate(() => new Promise(resolve => {
        const physics = document.querySelector("garden-physics");
        if (physics.atRest) return resolve(true);
        physics.addEventListener("garden-rest", () => resolve(true), { once: true });
        setTimeout(() => resolve(false), 10000);
    })));

    // The settle time is physics time: with the steps held back (a game's pause), a ball stopped
    // dead doesn't report a rest, however long the hold, until the steps run again.
    await open(scene(0.5));
    await page.waitForFunction(() => document.getElementById("ball").physicsAggregate);
    const held = await page.evaluate(() => new Promise(resolve => {
        const physics = document.querySelector("garden-physics");
        const ball = document.getElementById("ball");
        const s = document.querySelector("garden-scene").scene;
        let rests = 0;
        physics.addEventListener("garden-rest", () => rests++);
        ball.setVelocity("3 0 0");
        setTimeout(() => {
            const before = physics.atRest;
            const step = s._advancePhysicsEngineStep;
            s._advancePhysicsEngineStep = () => {};
            ball.setVelocity("0 0 0");
            setTimeout(() => {
                const whileHeld = rests;
                s._advancePhysicsEngineStep = step;
                const t0 = performance.now();
                physics.addEventListener("garden-rest", () => resolve({ before, whileHeld, after: rests, ms: Math.round(performance.now() - t0) }), { once: true });
                setTimeout(() => resolve({ before, whileHeld, after: rests, ms: -1 }), 3000);
            }, 1000);
        }, 200);
    }));
    check("moving: not at rest", held.before === false, JSON.stringify(held));
    check("no garden-rest while the steps are held, however long", held.whileHeld === 0, JSON.stringify(held));
    check("garden-rest once the steps run again, after the settle time", held.after === 1 && held.ms >= 400, JSON.stringify(held));
});
