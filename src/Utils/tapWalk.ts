/**
 * The pure parts of tap-to-walk (see {@link "Behaviours/TapToWalk"!TapToWalk}): telling a tap
 * from a hold and a drag, the way to steer towards a goal and slow down on arrival, and
 * noticing when a walker has stopped getting any closer. No Babylon, so they're unit-tested.
 *
 * @category Utilities
 */

/** How a press on the screen is read. */
export type PressKind = "pending" | "tap" | "hold" | "drag";

/** When a press becomes a tap, a hold or a drag. */
export interface PressTiming {
    /** A press held this long (ms) without moving much is a hold. Default 300. */
    holdTime?: number;
    /** A press that moves further than this (CSS px) is a drag. Default 12. */
    slop?: number;
}

/**
 * What a press is so far: `elapsed` ms since it went down, `moved` px at most from where it
 * went down, `ended` once the finger has lifted, `kind` what it was read as last time.
 *
 * - Moved more than `slop` before it became a hold: a drag (the camera's, to look round).
 * - Still down after `holdTime` without moving much: a hold (it walks towards the finger).
 *   A hold stays a hold, however the finger moves after.
 * - Lifted without moving much: a tap (it walks there), however long it was.
 */
export function classifyPress(elapsed: number, moved: number, ended: boolean, kind: PressKind = "pending", timing: PressTiming = {}): PressKind {
    if (kind != "pending")
        return kind;
    let slop = timing.slop ?? 12, holdTime = timing.holdTime ?? 300;
    if (moved > slop)
        return "drag";
    if (ended)
        return "tap";
    return elapsed >= holdTime ? "hold" : "pending";
}

/** A point on the ground (x and z; y is up). */
export interface GroundPoint {
    x: number;
    z: number;
}

/**
 * The way to go from `from` to `to` this frame, in x and z: a direction whose length is how
 * hard to push (0 to 1). Full speed until `slowWithin` metres from stopping, then easing down
 * (never below a third, so it doesn't creep), and `arrived` once within `within` metres.
 */
export function steerTowards(from: GroundPoint, to: GroundPoint, within = 0.25, slowWithin = 0.8): { x: number, z: number, distance: number, arrived: boolean } {
    let dx = to.x - from.x, dz = to.z - from.z;
    let distance = Math.hypot(dx, dz);
    if (distance <= within || distance < 1e-6)
        return { x: 0, z: 0, distance, arrived: true };
    let push = slowWithin > 0 ? Math.min(1, Math.max(1 / 3, (distance - within) / slowWithin)) : 1;
    return { x: dx / distance * push, z: dz / distance * push, distance, arrived: false };
}

/**
 * Notices a walker that is being steered but isn't getting anywhere (against a wall, or
 * caught on something): `update()` returns true once it hasn't moved `by` metres from where
 * it last did for `seconds`. It watches the walker, not the distance to the goal, so a goal
 * that moves (a finger held down, a thing that walks on) doesn't count as stuck.
 */
export class StuckWatch {
    private from: GroundPoint = null;
    private since = 0;

    constructor(private seconds = 1.5, private by = 0.1) {}

    /** Starts again, for a new goal. */
    reset() {
        this.from = null;
        this.since = 0;
    }

    /** Where the walker is now, and the time since the last call; true when stuck. */
    update(at: GroundPoint, dt: number): boolean {
        if (!this.from || Math.hypot(at.x - this.from.x, at.z - this.from.z) >= this.by) {
            this.from = { x: at.x, z: at.z };
            this.since = 0;
            return false;
        }
        this.since += dt;
        return this.since >= this.seconds;
    }
}

/**
 * Reads a `walk-tap` attribute: absent, `never` or `false` is off; `touch` (or `auto`) takes
 * fingers only, so a mouse still only looks round; bare, `true` or `always` takes a mouse or
 * pen as well.
 */
export function tapModeOf(value: string | null): "never" | "touch" | "always" {
    if (value == null)
        return "never";
    let v = value.trim().toLowerCase();
    if (v == "" || v == "true" || v == "always")
        return "always";
    if (v == "touch" || v == "auto")
        return "touch";
    return "never";
}
