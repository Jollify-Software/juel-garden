import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsEventType, PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { PhysicsRaycastResult } from "@babylonjs/core/Physics/physicsRaycastResult";
import HavokPhysics from "@babylonjs/havok";
import { PhysicsViewer } from "@babylonjs/core/Debug/physicsViewer";
import { customElement, property } from "lit/decorators.js";
import { Vector3Convert } from "../Converters/Vector3Convert";
import { GardenElement } from "../GardenElement";

// Captured while the bundle's own <script> is executing -- the only moment
// document.currentScript points at juel-garden.js -- so the Havok WASM, which
// the build copies next to the bundle, can be found wherever the page lives.
const scriptSrc = (document.currentScript as HTMLScriptElement)?.src;
const defaultWasmUrl = scriptSrc
    ? new URL("HavokPhysics.wasm", scriptSrc).href
    : "HavokPhysics.wasm";

/** The element a physics body belongs to (set by {@link "GardenMesh"!GardenMesh.setMesh}). */
export function elementOfBody(body: PhysicsBody): GardenElement {
    return (<any>body?.transformNode)?.element ?? null;
}

/** The longest physics step taken, in seconds: a longer frame is split. Just over a 60th, so 60 frames a second takes one step each. */
export const LongestStep = 0.02;

/** What {@link GardenPhysics.raycast} hit. */
export interface RaycastHit {
    /** The element whose body was hit. */
    element: GardenElement;
    /** Where, in world space. */
    point: Vector3;
    /** The surface's normal there. */
    normal: Vector3;
    /** How far from the ray's start. */
    distance: number;
    /** For a mesh with a `grid` of copies, which copy; else undefined. */
    instance?: number;
    /** For a `physics-shape="mesh"` body, which of its triangles; else undefined. */
    triangle?: number;
}

/**
 * Turns on rigid-body physics for its `<garden-scene>`, using the
 * [Havok](https://doc.babylonjs.com/features/featuresDeepDive/physics/havokPlugin)
 * engine (WASM, loaded on demand -- scenes without this element never fetch
 * it). Shapes then opt in one by one with the `physics` attribute (see
 * {@link GardenMesh}).
 *
 * Attributes:
 * - `gravity` -- a `Vector3` in m/s², default `"0 -9.81 0"`. `"0 0 0"` for
 *   zero gravity (space, a ball floating inside a cube). Not the scene's own
 *   `gravity`, which only drives camera collisions.
 * - `timestep` -- seconds per physics step. Unset steps by each frame's real
 *   delta, a long frame in several short steps (see {@link LongestStep}); set
 *   (e.g. `"0.0166"`) for one fixed, repeatable step a frame.
 * - `rest-speed` -- the speed (units/s, and rad/s for spin) under which a
 *   dynamic body counts as stopped, default `0.05`. See `garden-rest` below.
 * - `rest-time` -- how long (seconds of physics time) every body must stay
 *   under `rest-speed` before it counts as at rest, default `0.2`. A body
 *   bouncing straight off a wall stops dead for one step before the bounce
 *   sends it back, which without this ended a turn-based game's shot while the
 *   ball was still moving. `0` rests on the first slow step (as before).
 * - `wasm` -- URL of `HavokPhysics.wasm`, default: next to `juel-garden.js`.
 * - `debug` -- draws every body's collision shape as a wireframe (Babylon's
 *   `PhysicsViewer`), bodies made later included, for working on a scene;
 *   `debug="moving"` leaves out static ones (floors, walls).
 *
 * Events (all bubble, so one listener on the scene catches every body):
 * - `garden-rest` on this element -- every dynamic body has come to a stop
 *   (and stayed stopped for `rest-time`) after something moved. Turn-based games use it as "the shot is over";
 *   {@link atRest} is the same state as a property.
 * - `garden-collide` on a dynamic body's element when it starts touching
 *   another body. `detail`: `{ other, point, normal, impulse }`.
 * - `garden-trigger-enter` / `garden-trigger-exit` on a `physics="trigger"`
 *   element when a body enters or leaves it. `detail`: `{ other }`.
 *
 * **Raycasts** ({@link raycast}): the first body a line between two points
 * hits, from the physics world rather than the meshes (cheaper than picking
 * with many bodies, and it sees what the physics sees) -- an aim line, a line
 * of sight, what's under the cursor or in front of a character.
 *
 * @example
 * ```html
 * <garden-scene>
 *   <garden-physics gravity="0 0 0"></garden-physics>
 *   <garden-sphere physics restitution="0.9" velocity="2 0 1"></garden-sphere>
 *   <garden-box physics="static" width="10" height="1" depth="10" position="0 -3 0"></garden-box>
 * </garden-scene>
 * ```
 *
 * @category Components
 */
@customElement("garden-physics")
export class GardenPhysics extends GardenElement {
    @property({ converter: Vector3Convert.fromString }) gravity: Vector3;
    @property({ type: Number }) timestep: number;
    @property({ type: Number, attribute: "rest-speed" }) restSpeed = 0.05;
    @property({ type: Number, attribute: "rest-time" }) restTime = 0.2;
    @property() wasm: string;

    plugin: HavokPlugin;

    /** The loaded Havok WASM module. */
    havok: any;

    /** True while every dynamic body is stopped. */
    atRest = true;

    /**
     * Resolves with the plugin once Havok is loaded and the scene's physics is on. A scene
     * removed for good and added back is a new scene: this is then a new Promise, for the
     * physics started in it.
     */
    ready: Promise<HavokPlugin>;
    private _resolveReady: (plugin: HavokPlugin) => void;

    private _dynamicBodies = new Set<PhysicsBody>();
    /** How long (s of physics time) every body has been under `rest-speed`, while not yet at rest. */
    private _stillFor = 0;
    private _started = false;
    /** The Babylon scene the physics was started in. */
    private _builtScene: Scene;

    constructor() {
        super();
        this.newReady();
    }

    private newReady() {
        this.ready = new Promise(resolve => { this._resolveReady = resolve; });
    }

    /**
     * Removed for good, the physics stays on in its scene (as before). But when that scene
     * was disposed too (its `<garden-scene>` removed for good), the element starts again in
     * the new scene when it is added back, with a new {@link ready}, so its meshes wait for it.
     */
    protected dispose() {
        super.dispose();
        if (this._started && this._builtScene?.isDisposed) {
            this._started = false;
            this._builtScene = null;
            this.plugin = null;
            this._dynamicBodies.clear();
            this.atRest = true;
            this._stillFor = 0;
            this.newReady();
        }
    }

    /**
     * The first body the straight line from `from` to `to` hits (world space), or null.
     * `ignore` leaves out one element's body (the one doing the looking); `triggers`
     * counts `physics="trigger"` sensors too; `collideWith` (bits) hits only bodies in those
     * `physics-group`s (a shot that passes through glass, a sight line that sees only
     * players). The hit gives the `element`, the `point` and surface `normal`, the
     * `distance` from `from`, for a `grid` of copies the `instance` index of the one hit,
     * and for a `physics-shape="mesh"` body the `triangle` hit.
     */
    raycast(from: Vector3, to: Vector3, options: { ignore?: GardenElement, triggers?: boolean, collideWith?: number } = {}): RaycastHit | null {
        let engine: any = this.getScene()?.getPhysicsEngine();
        if (!engine) return null;
        let result = new PhysicsRaycastResult();
        let ignoreBody = (<any>options.ignore)?.physicsAggregate?.body;
        let query: any = { shouldHitTriggers: !!options.triggers, ignoreBody };
        if (options.collideWith != null) query.collideWith = options.collideWith >>> 0;
        engine.raycastToRef(from, to, result, query);
        if (!result.hasHit) return null;
        let triangle = result.triangleIndex;
        return {
            element: elementOfBody(result.body),
            point: result.hitPointWorld.clone(),
            normal: result.hitNormalWorld.clone(),
            distance: Vector3.Distance(from, result.hitPointWorld),
            instance: result.bodyIndex,
            triangle: triangle != null && triangle >= 0 ? triangle : undefined,
        };
    }

    /** The `<garden-physics>` of the scene `el` is in, or null if it has none. */
    static forElement(el: GardenElement): GardenPhysics {
        return el.getSceneEl()?.querySelector("garden-physics") ?? null;
    }

    /** Called by {@link GardenMesh} for each dynamic body it creates or disposes. */
    trackDynamic(body: PhysicsBody, track: boolean) {
        if (track) {
            this._dynamicBodies.add(body);
        } else {
            this._dynamicBodies.delete(body);
        }
    }

    async updated() {
        // Engine settings are fixed once the world exists; later attribute
        // changes only update what can change live.
        if (this._started) {
            this.applySettings();
            return;
        }
        this._started = true;
        this.beginBuild();

        let scene = this._builtScene = this.getScene();
        let wasmUrl = this.wasm ?? defaultWasmUrl;
        // Started again in a new scene, the loaded module is used again.
        let havok = this.havok ??= await HavokPhysics({ locateFile: () => wasmUrl });

        this.plugin = new HavokPlugin(this.timestep == null, havok);
        scene.enablePhysics(this.gravity ?? new Vector3(0, -9.81, 0), this.plugin);
        this.applySettings();
        this.shortenSteps(scene);

        this.plugin.onTriggerCollisionObservable.add(ev => {
            let name = ev.type == PhysicsEventType.TRIGGER_ENTERED ? "garden-trigger-enter"
                : ev.type == PhysicsEventType.TRIGGER_EXITED ? "garden-trigger-exit"
                : null;
            if (!name) return;
            // Havok doesn't promise which side of the pair is the trigger.
            let a = elementOfBody(ev.collider), b = elementOfBody(ev.collidedAgainst);
            let [trigger, other] = a?.getAttribute("physics") == "trigger" ? [a, b] : [b, a];
            trigger?.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: { other } }));
        });

        scene.onAfterPhysicsObservable.add(() => this.checkRest());
        if (this.hasAttribute("debug"))
            this.showBodies();

        this._resolveReady(this.plugin);
        this.endBuild();
    }

    /**
     * Takes a long frame in several short steps. One long step among short ones (a busy phone or headset) makes
     * Havok's joints and contacts overshoot: a ragdoll was flung 40 m, a still stack of boxes leaned 18 degrees. The
     * observables still fire once a frame. Not with `timestep`, nor for a page that sets Babylon's own sub-step.
     */
    private shortenSteps(scene: Scene) {
        let engine = scene.getPhysicsEngine() as unknown as { _step(delta: number): void, getSubTimeStep(): number };
        let step = engine._step.bind(engine);
        engine._step = delta => {
            // Babylon takes at most 0.1 s a frame.
            let whole = Math.min(delta, 0.1);
            let count = this.timestep != null || engine.getSubTimeStep() > 0 ? 1 : Math.max(1, Math.ceil(whole / LongestStep - 1e-6));
            // (A `garden-collide` listener may have removed the scene part way through.)
            for (let i = 0; i < count && (i == 0 || !scene.isDisposed); i++) step(whole / count);
        };
    }

    /** `debug`: a wireframe on every body, checked twice a second for new ones. */
    private showBodies() {
        let scene = this.getScene();
        let viewer = new PhysicsViewer(scene);
        let shown = new Set<PhysicsBody>();
        let movingOnly = this.getAttribute("debug") == "moving";
        let check = () => {
            for (let node of (scene.transformNodes as any[]).concat(scene.meshes)) {
                let body = node.physicsBody as PhysicsBody;
                if (body && !shown.has(body) && !body.isDisposed &&
                    !(movingOnly && body.getMotionType() == PhysicsMotionType.STATIC)) {
                    shown.add(body);
                    viewer.showBody(body);
                }
            }
        };
        check();
        let timer = setInterval(check, 500);
        this.whenDisposed(() => { clearInterval(timer); viewer.dispose(); });
    }

    private applySettings() {
        let engine = this.getScene()?.getPhysicsEngine();
        if (!engine) return;
        if (this.gravity) engine.setGravity(this.gravity);
        if (this.timestep != null) engine.setTimeStep(this.timestep);
    }

    /**
     * True once Havok has put `body` to sleep. A sleeping body keeps
     * reporting the velocity it had when it fell asleep (often a slow spin
     * above `rest-speed`), so velocities alone never reach "at rest".
     */
    isAsleep(body: PhysicsBody): boolean {
        let id = (<any>body)._pluginData?.hpBodyId;
        if (!id) return false;
        let state = this.havok.HP_Body_GetActivationState(id)[1];
        return state == this.havok.ActivationState.INACTIVE;
    }

    private checkRest() {
        let moving = false;
        for (let body of this._dynamicBodies) {
            // A body disposed without being untracked (its element went some other way).
            if (body.isDisposed || !(<any>body)._pluginData) {
                this._dynamicBodies.delete(body);
                continue;
            }
            if (this.isAsleep(body))
                continue;
            if (body.getLinearVelocity().length() > this.restSpeed ||
                body.getAngularVelocity().length() > this.restSpeed) {
                moving = true;
                break;
            }
        }
        if (moving) {
            this.atRest = false;
            this._stillFor = 0;
        } else if (!this.atRest) {
            // Still for long enough? Counted in physics steps, so a game that holds the steps back
            // (a pause) doesn't count the time it held them.
            this._stillFor += this.stepSeconds();
            if (this._stillFor + 1e-6 < (this.restTime ?? 0)) return;
            this._stillFor = 0;
            this.atRest = true;
            this.dispatchEvent(new CustomEvent("garden-rest", { bubbles: true }));
        }
    }

    /** The length of the physics step just taken, in seconds (as Babylon worked it out for the step). */
    private stepSeconds(): number {
        if (this.timestep != null) return this.timestep;
        let scene = this.getScene();
        let sub = scene?.getPhysicsEngine()?.getSubTimeStep?.() ?? 0;
        if (sub > 0) return sub / 1000;
        // Unset, each frame's delta is stepped (the engine takes at most 0.1 s a step).
        let ms = scene?.getEngine().getDeltaTime() ?? 1000 / 60;
        return Math.min(0.1, Math.max(0.001, ms / 1000));
    }
}
