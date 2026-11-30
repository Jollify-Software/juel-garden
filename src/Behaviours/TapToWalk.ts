import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { Node } from "@babylonjs/core/node";
import { Observer } from "@babylonjs/core/Misc/observable";
import { Scene } from "@babylonjs/core/scene";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { GardenElement } from "../GardenElement";
import { IBehaviourTarget } from "../IBehaviourTarget";
import { elementOfNode } from "../Utils/picking";
import { PointerClaims } from "../Utils/PointerClaims";
import { PressKind, StuckWatch, classifyPress, steerTowards, tapModeOf } from "../Utils/tapWalk";

/** Who may tap: nobody, fingers only, or a mouse and pen as well. */
export type TapMode = "never" | "touch" | "always";

/** How {@link TapToWalk.go} walks there. */
export interface WalkToOptions {
    /** Stops this close, in metres (default 0.25 to a point, `walk-tap-near` to a thing). */
    within?: number;
    /** A share of the walking speed, 0 to 1 (default 1): `0.5` strolls there. */
    speed?: number;
    /** True runs, false walks; left out, it runs when further than `walk-tap-run`. */
    run?: boolean;
    /** Shows the marker at the goal (default: as `walk-tap-marker`). */
    marker?: boolean;
}

/** What a tap landed on (the `detail` of `garden-walk-tap`). */
export interface WalkTapHit {
    /** Where on the ground (or the thing) the tap landed, in world space. */
    point: Vector3;
    /** The element hit, or null for a mesh no element built (scenery made in code). */
    element: HTMLElement | null;
    mesh: AbstractMesh;
    /** `ground`: it walks to the point; `thing` (not one of `walk-tap-ground`): it walks up to the thing, which may move. */
    kind: "ground" | "thing";
    /** True when a finger held down started it, false for a tap. */
    hold: boolean;
}

interface Goal {
    where: () => Vector3;
    within: number;
    speed: number;
    run?: boolean;
    marker: boolean;
}

interface Press {
    id: number;
    x0: number;
    y0: number;
    x: number;
    y: number;
    t0: number;
    moved: number;
    kind: PressKind;
    lastPick: number;
}

/** How often a held finger looks again for the ground under it (ms). */
const RepickEvery = 120;

/**
 * Tap (or hold) to walk, for a `walk` element (see {@link "Behaviours/BehaviourWalk"!BehaviourWalk}):
 * tap the ground and the walker walks there and stops, with a small ring where you tapped;
 * hold a finger down and it keeps walking towards the ground under the finger. On
 * `element.walker.tap`.
 *
 * It lives alongside the walker's keys, stick and pads, and a `free-look` follow camera: a
 * drag still looks round (a tap is a short press that hardly moves; a hold is one that stays
 * still for 300 ms), any key or stick takes over from a tap at once, and a finger held down to
 * walk is the walker's, so the camera lets go of it and a second finger can look round.
 *
 * Tapping a thing (an element that isn't one of `walk-tap-ground`) walks up to it and stops
 * `walk-tap-near` metres short, following it if it moves. Without `walk-tap-ground` every tap
 * is on the ground. The walker's own meshes, the sky and anything over `walk-tap-reach` metres
 * from the camera can't be tapped.
 *
 * Fires on the walking element (both bubble): `garden-walk-tap` before it sets off
 * (`detail`: {@link WalkTapHit}; `preventDefault()` keeps it still, so a page can send it
 * somewhere else with `go()`), and `garden-walk-arrive` when it gets there (`detail: { position }`).
 * A key or stick, `stop()`, being disabled, a teleport or getting stuck against something stops
 * it without arriving.
 *
 * @category Behaviours
 */
export class TapToWalk {
    /** The ring at the goal (made on first use), for a page to restyle. */
    marker: Mesh = null;
    /** True while a finger is held down to walk. */
    holding = false;
    /** Metres short of a tapped thing to stop (`walk-tap-near`, default 1). */
    near = 1;
    /** Runs to a goal further than this, in metres (`walk-tap-run`; 0, the default, never). */
    runBeyond = 0;
    /** Taps further than this from the camera, in metres, are ignored (`walk-tap-reach`, default 60). */
    reach = 60;
    /** The elements that are ground (`walk-tap-ground`, a selector); null: everything is. */
    ground: string = null;
    /** Shows the marker at a tapped goal (`walk-tap-marker`, default true). */
    showMarker = true;
    /** The marker's colour, `#rrggbb` (`walk-tap-colour`, default white). */
    colour = "#ffffff";

    private _mode: TapMode;
    private current: Goal = null;
    private press: Press = null;
    private stuck = new StuckWatch();
    private listening = new AbortController();
    private frame: Observer<Scene>;
    private scene: Scene;
    private markerAge = 0;
    private markerFading = -1;
    private markerAt = new Vector3();

    /**
     * `el` is the walking element, `target` what it moves, `enabled` whether the walker takes
     * input now. Reads the `walk-tap-*` attributes from `el`.
     */
    constructor(private el: GardenElement, private target: IBehaviourTarget, private enabled: () => boolean) {
        this.scene = el.getScene();
        this._mode = tapModeOf(el.getAttribute("walk-tap"));
        let num = (name: string, fallback: number) => el.hasAttribute(name) && el.getAttribute(name).trim() != "" ? Number(el.getAttribute(name)) : fallback;
        this.near = num("walk-tap-near", 1);
        this.runBeyond = num("walk-tap-run", 0);
        this.reach = num("walk-tap-reach", 60);
        this.ground = el.getAttribute("walk-tap-ground") || null;
        this.showMarker = (el.getAttribute("walk-tap-marker") ?? "true").trim().toLowerCase() != "false";
        this.colour = el.getAttribute("walk-tap-colour") || "#ffffff";

        let canvas = this.scene.getEngine().getRenderingCanvas();
        let signal = this.listening.signal;
        canvas?.addEventListener("pointerdown", e => this.down(e), { signal });
        window.addEventListener("pointermove", e => this.move(e), { signal });
        window.addEventListener("pointerup", e => this.up(e, false), { signal });
        window.addEventListener("pointercancel", e => this.up(e, true), { signal });
        this.frame = this.scene.onBeforeRenderObservable.add(() => this.tick());
    }

    /** Who may tap: `never`, `touch` (fingers only) or `always` (a mouse and pen too). Settable; `never` stops it. */
    get mode(): TapMode {
        return this._mode;
    }

    set mode(mode: TapMode) {
        this._mode = mode == "touch" || mode == "always" ? mode : "never";
        if (this._mode == "never") {
            this.letGo();
            this.stop();
        }
    }

    /** Where it's walking to now (a copy), or null. */
    get goal(): Vector3 | null {
        return this.current ? this.current.where().clone() : null;
    }

    /** True while it has somewhere to go. */
    get walking(): boolean {
        return !!this.current;
    }

    /**
     * Walks to `to`: a point, a node (followed as it moves) or a function giving a point each
     * frame. Works whatever the `mode`, so a game can lead the walker from code.
     */
    go(to: Vector3 | TransformNode | (() => Vector3), options: WalkToOptions = {}) {
        let node = !(to instanceof Vector3) && typeof to != "function";
        let fixed = to instanceof Vector3 ? to.clone() : null;
        let where = fixed ? () => fixed : typeof to == "function" ? to as () => Vector3 : () => (<TransformNode>to).getAbsolutePosition();
        this.current = {
            where,
            within: options.within ?? (node ? this.near : 0.25),
            speed: Math.max(0, Math.min(1, options.speed ?? 1)),
            run: options.run,
            marker: options.marker ?? this.showMarker,
        };
        this.stuck.reset();
        if (this.current.marker)
            this.popMarker();
        else
            this.fadeMarker();
    }

    /** Stops walking to the goal (it doesn't fire `garden-walk-arrive`). */
    stop() {
        this.current = null;
        this.fadeMarker();
    }

    /**
     * @internal The way to go this frame from `position` (x and z, length 0 to 1), and whether
     * to run, or null with no goal. Called by the walker when no key or stick is pushed.
     */
    steer(position: Vector3, dt: number): { direction: Vector3, run: boolean } | null {
        let g = this.current;
        if (!g)
            return null;
        let to = g.where();
        let s = steerTowards(position, to, g.within);
        if (s.arrived) {
            this.current = null;
            this.fadeMarker();
            this.el.dispatchEvent(new CustomEvent("garden-walk-arrive", { bubbles: true, detail: { position: position.clone() } }));
            return null;
        }
        if (this.stuck.update(position, dt)) {
            this.stop();
            return null;
        }
        let run = g.run ?? (this.runBeyond > 0 && s.distance > this.runBeyond);
        return { direction: new Vector3(s.x * g.speed, 0, s.z * g.speed), run };
    }

    /** What's under the screen point (`clientX`, `clientY`, CSS pixels on the page), as a tap would read it. */
    pickAt(clientX: number, clientY: number): Omit<WalkTapHit, "hold"> | null {
        let scene = this.scene;
        let camera = scene.cameraToUseForPointers ?? scene.activeCamera;
        let canvas = scene.getEngine().getRenderingCanvas();
        if (!camera || !canvas)
            return null;
        let rect = canvas.getBoundingClientRect();
        let ray = scene.createPickingRay(clientX - rect.left, clientY - rect.top, null, camera);
        let own = this.target instanceof Node ? this.target : null;
        // The ground named by walk-tap-ground takes taps even when it isn't pickable: big ground
        // meshes are often made unpickable to keep the scene's own picking cheap.
        let isGround = (m: AbstractMesh) => { let el = this.ground ? elementOfNode(m) : null; return !!el && safeMatches(el, this.ground!); };
        let info = scene.pickWithRay(ray, (m: AbstractMesh) => (m.isPickable || isGround(m)) && m.isVisible && m.isEnabled() && !m.infiniteDistance
            && m != this.marker && !(own && (m == own || m.isDescendantOf(own))));
        if (!info?.hit || info.distance > this.reach || !info.pickedMesh)
            return null;
        let mesh = info.pickedMesh;
        let element = elementOfNode(mesh);
        let point = info.pickedPoint?.clone() ?? ray.origin.add(ray.direction.scale(info.distance));
        let thing = !!this.ground && !!element && !safeMatches(element, this.ground);
        return { point, element, mesh, kind: thing ? "thing" : "ground" };
    }

    /** Lets go of the page and the scene, and removes the marker. */
    dispose() {
        this.listening.abort();
        this.letGo();
        this.frame?.remove();
        this.frame = null;
        this.current = null;
        this.marker?.material?.dispose();
        this.marker?.dispose();
        this.marker = null;
    }

    // ---- Pointers ---------------------------------------------------------------------

    private accepts(e: PointerEvent): boolean {
        if (this._mode == "never" || !this.enabled())
            return false;
        if (this._mode == "touch")
            return e.pointerType == "touch";
        return e.pointerType == "touch" || e.button == 0;
    }

    private down(e: PointerEvent) {
        if (this.press) {
            // A second finger while the first is undecided: a two-finger gesture, not a tap.
            if (this.press.kind == "pending")
                this.press.kind = "drag";
            return;
        }
        if (!this.accepts(e))
            return;
        let now = performance.now();
        this.press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: now, moved: 0, kind: "pending", lastPick: 0 };
    }

    private move(e: PointerEvent) {
        let p = this.press;
        if (!p || e.pointerId != p.id)
            return;
        p.x = e.clientX;
        p.y = e.clientY;
        p.moved = Math.max(p.moved, Math.hypot(p.x - p.x0, p.y - p.y0));
        p.kind = classifyPress(performance.now() - p.t0, p.moved, false, p.kind);
    }

    private up(e: PointerEvent, cancelled: boolean) {
        let p = this.press;
        if (!p || e.pointerId != p.id)
            return;
        let kind = cancelled ? "drag" : classifyPress(performance.now() - p.t0, p.moved, true, p.kind);
        // A hold ends where the finger was: the walker carries on there and stops.
        this.letGo();
        if (kind == "tap" && this.enabled())
            this.tapAt(e.clientX, e.clientY, false);
    }

    private letGo() {
        if (this.press && this.holding)
            PointerClaims.release(this.press.id);
        this.press = null;
        this.holding = false;
    }

    /** A tap (or the start of a hold) at a screen point: walks there unless a page says no. */
    private tapAt(x: number, y: number, hold: boolean): boolean {
        let hit = this.pickAt(x, y);
        if (!hit)
            return false;
        let detail: WalkTapHit = { ...hit, hold };
        if (!this.el.dispatchEvent(new CustomEvent("garden-walk-tap", { bubbles: true, cancelable: true, detail })))
            return false;
        this.goToHit(hit);
        return true;
    }

    private goToHit(hit: Omit<WalkTapHit, "hold">) {
        if (hit.kind == "thing") {
            let node = (<any>hit.element).getNode?.() as TransformNode ?? hit.mesh;
            this.go(node);
        } else
            this.go(hit.point);
    }

    // ---- Every frame ------------------------------------------------------------------

    private tick() {
        let dt = Math.min(this.scene.getEngine().getDeltaTime(), 50) / 1000;
        if (!this.enabled()) {
            // A cutscene, a carry: let go, and forget the goal.
            if (this.press) this.letGo();
            if (this.current) this.stop();
        }
        let p = this.press;
        if (p && p.kind == "pending")
            p.kind = classifyPress(performance.now() - p.t0, p.moved, false);
        if (p && p.kind == "hold") {
            let now = performance.now();
            if (!this.holding) {
                // The finger is the walker's now: the camera lets go of it.
                this.holding = true;
                PointerClaims.claim(p.id);
                p.lastPick = now;
                if (!this.tapAt(p.x, p.y, true)) {
                    // Nothing there, or the page said no: this finger doesn't walk.
                    this.letGo();
                }
            } else if (now - p.lastPick >= RepickEvery) {
                p.lastPick = now;
                let hit = this.pickAt(p.x, p.y);
                if (hit) {
                    this.goToHit(hit);
                    // The ring follows the finger without popping each time.
                    this.markerAge = Math.max(this.markerAge, 0.3);
                }
            }
        }
        this.drawMarker(dt);
    }

    // ---- The marker -------------------------------------------------------------------

    private popMarker() {
        if (!this.marker) {
            let m = this.marker = CreateTorus("walk-tap-marker", { diameter: 0.7, thickness: 0.07, tessellation: 40 }, this.scene);
            let material = new StandardMaterial("walk-tap-marker-m", this.scene);
            material.disableLighting = true;
            material.emissiveColor = colourOf(this.colour);
            material.fogEnabled = false;
            material.alpha = 0.9;
            m.material = material;
            m.isPickable = false;
            m.applyFog = false;
        }
        this.marker.setEnabled(true);
        this.markerAge = 0;
        this.markerFading = -1;
        (<StandardMaterial>this.marker.material).alpha = 0.9;
    }

    private fadeMarker() {
        if (this.marker?.isEnabled() && this.markerFading < 0)
            this.markerFading = 0;
    }

    private drawMarker(dt: number) {
        let m = this.marker;
        if (!m || !m.isEnabled())
            return;
        this.markerAge += dt;
        if (this.current)
            this.markerAt.copyFrom(this.current.where());
        m.position.set(this.markerAt.x, this.markerAt.y + 0.04, this.markerAt.z);
        // Pops in a little bigger, then breathes.
        let pop = 1 + 0.6 * Math.max(0, 1 - this.markerAge / 0.25);
        let s = pop * (1 + 0.06 * Math.sin(this.markerAge * 6));
        m.scaling.set(s, 1, s);
        if (this.markerFading >= 0) {
            this.markerFading += dt;
            let k = Math.min(1, this.markerFading / 0.35);
            (<StandardMaterial>m.material).alpha = 0.9 * (1 - k);
            if (k >= 1) {
                m.setEnabled(false);
                this.markerFading = -1;
            }
        }
    }
}

function safeMatches(el: Element, selector: string): boolean {
    try {
        return el.matches(selector);
    } catch {
        return false;
    }
}

function colourOf(hex: string): Color3 {
    try {
        return Color3.FromHexString(hex.length == 4 ? "#" + hex.slice(1).split("").map(c => c + c).join("") : hex);
    } catch {
        return Color3.White();
    }
}
