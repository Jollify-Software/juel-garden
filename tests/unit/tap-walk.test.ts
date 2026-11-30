// Tap-to-walk's pure parts (src/Utils/tapWalk.ts, src/Utils/PointerClaims.ts): telling a tap
// from a hold and a drag, steering to a goal and slowing on arrival, noticing a walker that's
// stuck, and reading the walk-tap attribute. No engine, no scene.
import { test } from "node:test";
import assert from "node:assert/strict";
import { StuckWatch, classifyPress, steerTowards, tapModeOf } from "../../src/Utils/tapWalk";
import { PointerClaims } from "../../src/Utils/PointerClaims";

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test("a short press that hardly moves is a tap", () => {
    assert.equal(classifyPress(120, 3, true), "tap");
});

test("a press lifted after a while without moving is still a tap (it walks there)", () => {
    assert.equal(classifyPress(900, 2, true), "tap");
});

test("a press that moves past the slop is a drag (the camera's), lifted or not", () => {
    assert.equal(classifyPress(80, 30, false), "drag");
    assert.equal(classifyPress(80, 30, true), "drag");
});

test("a press held still past the hold time is a hold; before it, still undecided", () => {
    assert.equal(classifyPress(299, 4, false), "pending");
    assert.equal(classifyPress(300, 4, false), "hold");
});

test("a hold stays a hold when the finger then moves, and a drag stays a drag", () => {
    assert.equal(classifyPress(800, 200, false, "hold"), "hold");
    assert.equal(classifyPress(800, 0, true, "drag"), "drag");
});

test("the hold time and slop can be changed", () => {
    assert.equal(classifyPress(150, 4, false, "pending", { holdTime: 100 }), "hold");
    assert.equal(classifyPress(50, 15, false, "pending", { slop: 20 }), "pending");
});

test("steerTowards points straight at the goal at full push when it's far", () => {
    const s = steerTowards({ x: 0, z: 0 }, { x: 3, z: 4 });
    assert.equal(s.arrived, false);
    close(s.distance, 5);
    close(s.x, 0.6);
    close(s.z, 0.8);
});

test("steerTowards eases down near the goal, but not below a third", () => {
    const near = steerTowards({ x: 0, z: 0 }, { x: 0, z: 0.65 }, 0.25, 0.8);
    close(Math.hypot(near.x, near.z), 0.5);
    const nearer = steerTowards({ x: 0, z: 0 }, { x: 0, z: 0.3 }, 0.25, 0.8);
    close(Math.hypot(nearer.x, nearer.z), 1 / 3);
});

test("steerTowards arrives within the stopping distance, and pushes no more", () => {
    const s = steerTowards({ x: 1, z: 1 }, { x: 1.1, z: 1.1 }, 0.25);
    assert.equal(s.arrived, true);
    assert.equal(s.x, 0);
    assert.equal(s.z, 0);
    // Standing on it exactly.
    assert.equal(steerTowards({ x: 2, z: 2 }, { x: 2, z: 2 }, 0).arrived, true);
});

test("StuckWatch: a walker that keeps moving is never stuck", () => {
    const w = new StuckWatch(1.5, 0.1);
    for (let i = 0; i < 100; i++)
        assert.equal(w.update({ x: i * 0.05, z: 0 }, 0.05), false);
});

test("StuckWatch: a walker that stays put for the time is stuck, and reset starts again", () => {
    const w = new StuckWatch(1.5, 0.1);
    let stuck = false;
    for (let i = 0; i < 40 && !stuck; i++)
        stuck = w.update({ x: 1, z: 1 }, 0.05);
    assert.equal(stuck, true);
    w.reset();
    assert.equal(w.update({ x: 1, z: 1 }, 0.05), false);
});

test("StuckWatch: jiggling on the spot (less than the distance) still counts as stuck", () => {
    const w = new StuckWatch(1, 0.1);
    let stuck = false;
    for (let i = 0; i < 30 && !stuck; i++)
        stuck = w.update({ x: (i % 2) * 0.04, z: 0 }, 0.05);
    assert.equal(stuck, true);
});

test("tapModeOf reads the walk-tap attribute", () => {
    assert.equal(tapModeOf(null), "never");
    assert.equal(tapModeOf("never"), "never");
    assert.equal(tapModeOf("false"), "never");
    assert.equal(tapModeOf(""), "always");
    assert.equal(tapModeOf("true"), "always");
    assert.equal(tapModeOf(" Always "), "always");
    assert.equal(tapModeOf("touch"), "touch");
    assert.equal(tapModeOf("auto"), "touch");
    assert.equal(tapModeOf("nonsense"), "never");
});

test("PointerClaims: a claimed pointer is held until released", () => {
    assert.equal(PointerClaims.has(7), false);
    PointerClaims.claim(7);
    assert.equal(PointerClaims.has(7), true);
    assert.equal(PointerClaims.has(8), false);
    PointerClaims.release(7);
    assert.equal(PointerClaims.has(7), false);
});
