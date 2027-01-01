import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Axis } from "@babylonjs/core/Maths/math.axis";
import { CharacterSupportedState, PhysicsCharacterController } from "@babylonjs/core/Physics/v2/characterController";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Observer } from "@babylonjs/core/Misc/observable";
import { Scene } from "@babylonjs/core/scene";
import { Tools } from "@babylonjs/core/Misc/tools";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { GardenElement } from "../GardenElement";
import { IBehaviourTarget } from "../IBehaviourTarget";
import { GardenPhysics } from "../Components/Physics";
import { turnYaw } from "../Utils/turnYaw";
import { WalkInput } from "./WalkInput";
import { TapToWalk } from "./TapToWalk";
import { Vector3Convert } from "../Converters/Vector3Convert";

/**
 * The state of a `walk` behaviour, on its element as `element.walker`.
 * A game reads `speed` (e.g. to pick an animation) and sets `enabled` to
 * take control away for a cutscene or while the player is carried.
 *
 * @category Behaviours
 */
export class Walker {
    /** When false the walker ignores input and stops moving the mesh: a game can move it itself. Turning it back on carries on from wherever the mesh now is. */
    enabled = true;
    /** Horizontal speed actually moved last frame, units/second (0 against a wall). */
    speed = 0;
    /** True while running (Shift, gamepad B, or the touch joystick pushed to its rim). */
    running = false;
    /** The direction of travel, radians about Y; 0 faces +Z. */
    heading = 0;
    /** The Havok character controller, when the scene has `<garden-physics>`. */
    controller: PhysicsCharacterController = null;
    /** The input in use (keyboard, gamepad, touch joystick). */
    input: WalkInput;
    /** Tap (or hold) to walk ({@link TapToWalk}): `mode`, `go()`, `stop()`, `goal`. There even when `walk-tap` is off, so a game can switch it on. */
    tap: TapToWalk;

    /** True while it's off the ground (falling, or in a jump). With `<garden-physics>` only. */
    inAir = false;
    /** Jumps now if it's standing and has `walk-jump` (or from code with a height: `jump(1.2)`). */
    jump(height?: number) {
        this._jumpAsked = height ?? -1;
    }
    /** @internal */ _jumpAsked = 0;

    /** @internal */ _dispose: () => void = () => {};

    /** Moves the walker (and its character controller) to `position` and stops it (a tapped goal too). */
    teleport(position: Vector3) {
        this._target.position.copyFrom(position);
        this.tap?.stop();
        this._resync?.();
    }

    /** @internal */ _target: IBehaviourTarget;
    /** @internal */ _tapAttribute: string;
    /** @internal */ _resync: () => void;
}

/**
 * A walking player: WASD/arrow keys, a gamepad's left stick, or an on-screen
 * thumb pad on touch screens. Movement is relative to the camera -- push
 * "up" and the character walks away from the camera -- and the mesh turns
 * smoothly to face the way it is going. Pair it with
 * `<garden-camera type="follow" target="#id" free-look>` (the camera stays
 * where it is round the player instead of swinging behind on every turn; drag
 * to look round).
 *
 * Ground and walls:
 * - With a `<garden-physics>` in the scene, Havok's character controller
 *   walks it up slopes and steps, against walls, and pushes dynamic bodies.
 *   The capsule is sized from the mesh (or `walk-height`/`walk-radius`).
 *   Floors need `physics="static"`.
 * - Otherwise with `terrain="#height-map"` (see {@link "Behaviours/BehaviourTerrain"!BehaviourTerrain}) it
 *   follows the ground; with `collisions` it slides along meshes with
 *   `collisions` (Babylon's `moveWithCollisions`) and falls under the
 *   scene's `gravity`.
 * - Otherwise it moves flat, in x and z only.
 *
 * Attributes: `walk-speed` (units/second, default `2`), `walk-run-speed`
 * (default `5`), `walk-turn` (degrees/second, default `540`),
 * `walk-facing-offset` (degrees, for a model whose front isn't +Z, like
 * `drive-facing-offset`), `walk-height`/`walk-radius` (the capsule),
 * `walk-joystick` (`auto`: on touch screens, the default; `always`; `never`).
 *
 * Jumping (with `<garden-physics>`): `walk-jump` (metres high, bare `1`) jumps on Space or a
 * gamepad's A button, once per press, only while standing; `walker.jump()` from code (a touch
 * button). `walk-gravity` (`"0 -18 0"`) is the walker's own gravity, for a snappier fall than
 * the scene's; `walk-air-speed` (default the walk speed) how fast it can be steered in the air.
 * `walker.inAir` says it's off the ground; `garden-jump` and `garden-land` fire on the element.
 *
 * Tap to walk (see {@link "Behaviours/TapToWalk"!TapToWalk}): `walk-tap` (`touch`: fingers
 * only; bare or `always`: a mouse too; off by default) walks it to where you tap and stops,
 * or towards a finger held down, with a ring where you tapped. `walk-tap-ground` (a selector:
 * the elements that are ground; a tap on anything else walks up to that thing),
 * `walk-tap-near` (metres short of a thing to stop, default `1`), `walk-tap-run` (runs to a
 * goal further than this, default `0`, never), `walk-tap-marker="false"` (no ring),
 * `walk-tap-colour` (the ring's, default white), `walk-tap-reach` (metres from the camera,
 * default `60`). A key or stick takes over at once; a drag still turns a `free-look` camera.
 *
 * Script API: `element.walker` ({@link Walker}): `speed`, `running`,
 * `heading`, `enabled`, `teleport()`, `tap` (`mode`, `go(to, options)`, `stop()`, `goal`).
 *
 * @example
 * ```html
 * <garden-mesh-model id="player" src="robot.glb" height="1.8" walk walk-speed="2" terrain="#dunes"></garden-mesh-model>
 * <garden-camera type="follow" target="#player" free-look radius="6" height-offset="3"></garden-camera>
 * ```
 *
 * @category Behaviours
 */
export function BehaviourWalk(el: GardenElement, target: IBehaviourTarget, attr: Attr[]) {
    // A GardenMesh re-applies its behaviours whenever an attribute changes:
    // keep one walker, moved onto the new target.
    let previous: Walker = (<any>el).walker;
    previous?._dispose();

    let scene = el.getScene();
    let engine = scene.getEngine();
    let num = (name: string, fallback: number) => el.hasAttribute(name) ? Number(el.getAttribute(name)) : fallback;
    let walkSpeed = num("walk-speed", 2);
    let jumpAttr = el.getAttribute("walk-jump");
    let jumpHeight = jumpAttr == null || jumpAttr == "false" ? 0 : (Number(jumpAttr) > 0 ? Number(jumpAttr) : 1);
    let ownGravity = Vector3Convert.fromString(el.getAttribute("walk-gravity"));
    let airSpeed = el.hasAttribute("walk-air-speed") ? num("walk-air-speed", walkSpeed) : null;
    let runSpeed = num("walk-run-speed", 5);
    let turnRate = Tools.ToRadians(num("walk-turn", 540));
    let facingOffset = Tools.ToRadians(num("walk-facing-offset", 0));

    let walker = new Walker();
    walker._target = target;
    walker.enabled = previous?.enabled ?? true;
    walker.heading = previous?.heading ?? target.rotation.y - facingOffset;
    walker.input = previous && !previous.input.disposed ? previous.input : new WalkInput(el.getSceneEl(), el.getAttribute("walk-joystick") ?? "auto", el);
    walker.tap = new TapToWalk(el, target, () => walker.enabled);
    // A rebuild for some other change keeps a mode the page set from code.
    if (previous?.tap && previous._tapAttribute == el.getAttribute("walk-tap"))
        walker.tap.mode = previous.tap.mode;
    walker._tapAttribute = el.getAttribute("walk-tap");
    (<any>el).walker = walker;

    let mesh = target instanceof AbstractMesh ? target : null;
    let velocity = Vector3.Zero();
    let lastPosition = target.position.clone();
    let fallSpeed = 0;
    let usesTerrain = el.hasAttribute("terrain");
    let collisions = el.hasAttribute("collisions") && mesh != null;

    // The capsule/ellipsoid, from the mesh's own size.
    let centreOffset = 0, height = num("walk-height", 1.8), radius = num("walk-radius", 0.4);
    if (mesh) {
        let { min, max } = mesh.getHierarchyBoundingVectors(true);
        if (max.y > min.y) {
            if (!el.hasAttribute("walk-height")) height = max.y - min.y;
            if (!el.hasAttribute("walk-radius")) radius = Math.max(0.1, Math.min(height / 2, Math.max(max.x - min.x, max.z - min.z) / 2));
            centreOffset = (min.y + max.y) / 2 - mesh.getAbsolutePosition().y;
        }
    }
    if (collisions) {
        mesh.ellipsoid = new Vector3(radius, height / 2, radius);
        mesh.ellipsoidOffset = new Vector3(0, centreOffset, 0);
    }

    /** The way the player wants to go, in world space (length 0-1): the keys and sticks, else a tapped goal. */
    let desiredDirection = (dt: number): Vector3 => {
        let { x, y } = walker.input.read();
        walker.running = walker.input.running;
        if (x || y)
            walker.tap.stop(); // a key or stick takes over from a tap
        else {
            let tapped = walker.tap.steer(target.position, dt);
            if (tapped)
                walker.running = tapped.run;
            return tapped?.direction ?? Vector3.Zero();
        }
        let camera = scene.activeCamera;
        let forward = camera ? camera.getDirection(Axis.Z) : new Vector3(0, 0, 1);
        forward.y = 0;
        if (forward.lengthSquared() < 1e-6)
            forward = camera ? camera.getDirection(Axis.Y) : new Vector3(0, 0, 1); // looking straight down
        forward.y = 0;
        forward.normalize();
        let right = Vector3.Cross(Axis.Y, forward);
        return forward.scale(y).addInPlace(right.scale(x));
    };

    let turnTowards = (direction: Vector3, dt: number) => {
        if (direction.lengthSquared() < 1e-4)
            return;
        walker.heading = turnYaw(walker.heading, Math.atan2(direction.x, direction.z), turnRate * dt);
        target.rotation.y = walker.heading + facingOffset;
        // Read by a type="follow" camera, as for `drive`.
        (<any>target).drivingHeading = walker.heading;
    };

    /** The horizontal velocity to move at this frame, eased towards what the input asks for. */
    let steer = (dt: number): Vector3 => {
        let direction = walker.enabled ? desiredDirection(dt) : Vector3.Zero();
        let magnitude = Math.min(1, direction.length());
        let wanted = magnitude > 0 ? direction.normalize().scale(magnitude * (walker.running ? runSpeed : walkSpeed)) : Vector3.Zero();
        let k = Math.min(1, dt * 10);
        velocity.x += (wanted.x - velocity.x) * k;
        velocity.z += (wanted.z - velocity.z) * k;
        if (wanted.lengthSquared() == 0 && velocity.lengthSquared() < 1e-4)
            velocity.setAll(0);
        turnTowards(magnitude > 0.05 ? wanted : Vector3.Zero(), dt);
        return velocity;
    };

    let observers: [any, Observer<Scene>][] = [];
    let measure = (dt: number) => {
        let p = target.position;
        let moved = Math.hypot(p.x - lastPosition.x, p.z - lastPosition.z);
        walker.speed = dt > 0 ? moved / dt : 0;
        lastPosition.copyFrom(p);
    };

    let physicsEl = GardenPhysics.forElement(el);
    if (physicsEl && mesh && !el.hasAttribute("physics")) {
        let down = new Vector3(0, -1, 0);
        let controller: PhysicsCharacterController;
        let jumpHeld = false;
        /** Seconds the walker has moved on since its jump (not the clock's: one slow frame would be over a landing's wait). */
        let sinceJump = Infinity;
        /** …and since it landed: it can touch down a little high, and sink the rest. That isn't another fall and landing. */
        let sinceLand = Infinity;
        let wasEnabled = walker.enabled;
        walker._resync = () => {
            controller?.setPosition(target.position.add(new Vector3(0, centreOffset, 0)));
            controller?.setVelocity(Vector3.Zero());
            velocity.setAll(0);
            lastPosition.copyFrom(target.position);
        };
        physicsEl.ready.then(() => {
            if ((<any>el).walker != walker)
                return;
            controller = walker.controller = new PhysicsCharacterController(
                target.position.add(new Vector3(0, centreOffset, 0)),
                { capsuleHeight: height, capsuleRadius: radius }, scene);
            let up = Axis.Y;
            observers.push([scene.onAfterPhysicsObservable, el.observe(scene.onAfterPhysicsObservable, () => {
                let dt = Math.min(engine.getDeltaTime(), 50) / 1000;
                if (!dt) return;
                if (!walker.enabled) {
                    wasEnabled = false;
                    return;
                }
                if (!wasEnabled) {
                    wasEnabled = true;
                    walker._resync();
                }
                let gravity = ownGravity ?? scene.getPhysicsEngine()?.gravity ?? new Vector3(0, -9.81, 0);
                let support = controller.checkSupport(dt, down);
                let supported = support.supportedState == CharacterSupportedState.SUPPORTED;
                let wanted = steer(dt);
                if (!supported && airSpeed != null && wanted.lengthSquared() > 0) {
                    let top = walker.running ? Math.max(airSpeed, runSpeed * airSpeed / walkSpeed) : airSpeed;
                    let length = wanted.length(), cap = top * Math.min(1, length / (walker.running ? runSpeed : walkSpeed));
                    wanted = wanted.scale(cap / length);
                }
                let current = controller.getVelocity();
                let forward = wanted.lengthSquared() > 0 ? wanted.normalizeToNew() : new Vector3(Math.sin(walker.heading), 0, Math.cos(walker.heading));
                let out: Vector3;
                // A jump: asked for by a fresh press (held keys don't jump again on landing) or by code.
                let pressed = jumpHeight > 0 && walker.input.jumping;
                let height = walker._jumpAsked > 0 ? walker._jumpAsked : walker._jumpAsked < 0 || (pressed && !jumpHeld) ? jumpHeight : 0;
                jumpHeld = pressed;
                walker._jumpAsked = 0;
                sinceJump += dt;
                sinceLand += dt;
                if (supported && height > 0) {
                    let u = Math.sqrt(2 * gravity.length() * height);
                    let surface = current.dot(up);
                    out = current.add(up.scale(u - surface));
                    if (wanted.lengthSquared() > 0)
                        out.set(wanted.x, out.y, wanted.z);
                    sinceJump = 0;
                    walker.inAir = true;
                    el.dispatchEvent(new CustomEvent("garden-jump", { bubbles: true, detail: { height } }));
                } else if (supported && sinceJump > 0.1) {
                    if (walker.inAir) {
                        walker.inAir = false;
                        sinceLand = 0;
                        el.dispatchEvent(new CustomEvent("garden-land", { bubbles: true }));
                    }
                    out = controller.calculateMovement(dt, forward, support.averageSurfaceNormal, current, support.averageSurfaceVelocity, wanted, up);
                    // Keep the horizontal speed on slopes (Babylon's character controller sample).
                    out.subtractInPlace(support.averageSurfaceVelocity);
                    if (out.dot(up) > 1e-3) {
                        let length = out.length();
                        out.normalizeFromLength(length);
                        let horizontal = length / support.averageSurfaceNormal.dot(up);
                        out = support.averageSurfaceNormal.cross(out).cross(up).scale(horizontal);
                    }
                    out.addInPlace(support.averageSurfaceVelocity);
                } else {
                    if (!supported && sinceLand > 0.2) walker.inAir = true;
                    out = controller.calculateMovement(dt, forward, up, current, Vector3.ZeroReadOnly, wanted, up);
                    out.addInPlace(up.scale(-out.dot(up)));
                    out.addInPlace(up.scale(current.dot(up)));
                    out.addInPlace(gravity.scale(dt));
                }
                controller.setVelocity(out);
                controller.integrate(dt, support, gravity);
                let p = controller.getPosition();
                target.position.set(p.x, p.y - centreOffset, p.z);
                measure(dt);
            })]);
        });
    } else {
        walker._resync = () => {
            velocity.setAll(0);
            fallSpeed = 0;
            lastPosition.copyFrom(target.position);
        };
        observers.push([scene.onBeforeRenderObservable, el.observe(scene.onBeforeRenderObservable, () => {
            let dt = Math.min(engine.getDeltaTime(), 50) / 1000;
            if (!dt) return;
            if (!walker.enabled) {
                lastPosition.copyFrom(target.position);
                walker.speed = 0;
                return;
            }
            let v = steer(dt);
            if (collisions) {
                let falling = !usesTerrain;
                if (falling) fallSpeed += scene.gravity.y * dt;
                let before = mesh.position.y;
                (<Mesh>mesh).moveWithCollisions(new Vector3(v.x * dt, falling ? fallSpeed * dt : 0, v.z * dt));
                // Landed (or hit something above): stop accelerating.
                if (falling && Math.abs(mesh.position.y - before) < Math.abs(fallSpeed * dt) * 0.5)
                    fallSpeed = 0;
            } else {
                target.position.x += v.x * dt;
                target.position.z += v.z * dt;
            }
            measure(dt);
        })]);
    }

    walker._dispose = () => {
        for (let [observable, observer] of observers)
            observable.remove(observer);
        walker.tap.dispose();
        walker.controller?.dispose();
        walker.controller = null;
    };

    // Removed for good: the character controller, the keyboard and the pad go too (a
    // rebuild for a change keeps them; the next BehaviourWalk takes them over).
    el.whenDisposed(removed => {
        if (removed && (<any>el).walker == walker) {
            walker._dispose();
            walker.input.dispose();
        }
    });
}
