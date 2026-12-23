import { Camera } from "@babylonjs/core/Cameras/camera";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Viewport } from "@babylonjs/core/Maths/math.viewport";
import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { customElement, property } from "lit/decorators.js";
import { CameraJump } from "../CameraTypes/CameraJump";
import { CameraFall } from "../CameraTypes/CameraFall";
import { CameraHint } from "../CameraTypes/CameraHint";
import { CameraRoomNames, CameraVisitMenu } from "../CameraTypes/CameraVisit";
import { CameraRun } from "../CameraTypes/CameraRun";
import { goToPlace, Place, placesIn } from "../CameraTypes/CameraPlaces";
import { CameraJumpButton } from "../CameraTypes/CameraJumpButton";
import { CameraTouchMove } from "../CameraTypes/CameraTouchMove";
import { ThumbPad } from "../Utils/ThumbPad";
import { ThumbstickRegistry } from "../Utils/ThumbstickRegistry";
import { CameraTypeStrategies } from "../CameraTypes/CameraTypeStrategies";
import { Vector3Convert } from "../Converters/Vector3Convert";
import { GardenElement } from "../GardenElement";
import { GardenMesh } from "../GardenMesh";
import { GardenScene } from "./Scene";

/**
 * The scene's camera -- exactly one belongs inside `<garden-scene>`, as a
 * sibling of `<garden-light>`. Which Babylon camera actually gets built is
 * chosen by `type`, delegated to {@link CameraTypeStrategies}:
 *
 * - `"arc"` (default) -- an orbiting `ArcRotateCamera` ({@link "CameraTypes/ArcCameraStrategy"!ArcCameraStrategy}).
 * - `"free"` -- WASD/touch-joystick free-fly, with optional `collisions`
 *   ({@link "CameraTypes/FreeCameraStrategy"!FreeCameraStrategy}).
 * - `"follow"` -- a spring-damped third-person chase camera locked to
 *   `target` ({@link "CameraTypes/FollowCameraStrategy"!FollowCameraStrategy}).
 * - `"device"` -- turns with the phone or tablet it's on (a phone in a viewer);
 *   a free camera on a desktop ({@link "CameraTypes/DeviceCameraStrategy"!DeviceCameraStrategy}).
 *
 * Attributes: `type`, `position`, `speed`, `target` (an element selector, for
 * `type="follow"` or any type exposing `chaseTarget`; for `type="arc"`, the
 * point it orbits, `"x y z"`, or an element to follow), `radius`,
 * `alpha`/`beta` (`type="arc"`: its angles round and down from the top, in
 * radians, as Babylon's ArcRotateCamera; with them `position` isn't needed),
 * `beta-lower`/`beta-upper` and `radius-lower`/`radius-upper` (its limits),
 * `bounce` (`type="arc"`: zoomed to a radius limit, it springs back a little,
 * as Babylon's `useBouncingBehavior`),
 * `height-offset`, `rotation-offset`, `look-offset`, `camera-stiffness`,
 * `camera-damping`, `free-look`, `look-pad`, `look-speed` (the last eight are `type="follow"`-specific), `ellipsoid`/`touch`
 * and `keys` (`"arrows"` or `"none"`: not W/A/S/D) (`type="free"`-specific).
 *
 * `touch` (`type="free"`): on a touch screen, `true` (the default) lets the visitor walk without
 * keys: tap the floor to glide there, or use the thumbstick that a touch at the bottom left puts
 * under the thumb (it shows faded when the scene opens, then fades out until touched); drag
 * elsewhere to look. `always` does the same with a mouse (a tap is a click), `false` turns it off,
 * `joysticks` is Babylon's on-screen joysticks instead ({@link CameraTouchMove}).
 *
 * `jump` (a `type="free"` camera, or any other built on Babylon's `FreeCamera`): Space jumps.
 * Its value is the height in metres (`jump="1.2"`; empty or bare, 1). With `collisions` it
 * bumps its head on ceilings and lands on what's below, as a visitor walking round a venue
 * would. Only while standing, and not while typing in a form field ({@link CameraJump}).
 *
 * `jump-button` (with `jump`): a Jump button on the screen, for a visitor with no Space bar. Bare or
 * `true`, on a touch screen only; `always`, with a mouse too; `false` or left out, none. Not on a
 * camera with a `viewport` or `controls="false"` ({@link CameraJumpButton}).
 *
 * `fall` (a camera built on Babylon's `FreeCamera`, with `collisions`): falls this many metres a second, at any frame rate. The scene's
 * `gravity` is a drop per frame, so on a fast screen it beats a slow walk's smaller step, and the camera can't climb stairs.
 * Walking off the edge of the world, it goes back to where it started.
 *
 * `hint` (a `type="free"` camera): a line of words on how to move, until the visitor has taken a few
 * steps or for 15 seconds. Bare, the words suit the device; or `hint="Your own words"`; `false` or left
 * out, none. Not on a camera with a `viewport` or `controls="false"` ({@link CameraHint}).
 *
 * `room-names` (a `type="free"` camera): the name of the room the visitor walks into (`<garden-room label="Library">`), at the
 * top of the screen for a few seconds ({@link CameraRoomNames}).
 *
 * `visit-menu` (a `type="free"` camera): Start again, back to where the visit began ({@link startAgain}), and, in a page opened
 * with `?closable` or `?closable=back` in its address, Close ({@link CameraVisitMenu}). Both opt-in, and not on a camera with
 * a `viewport` or `controls="false"`. With `go-to` as well, Go to…: a list of the scene's named places, rooms with a `label`
 * and anything solid with a `place="Block C"` ({@link goTo}).
 *
 * `run` (a `type="free"` camera): holding Shift goes that many times faster (bare: 3; {@link CameraRun}).
 *
 * **The keys work from the start.** Babylon reads the keyboard from the canvas, so in a page that's only
 * a scene the camera takes the focus as it attaches. Not in a frame or an `embedded` scene, where the
 * focus belongs to the page around it, and never from something the visitor is already in.
 *
 * `rotation` (degrees, `"x y z"`) turns a `free` (or other non-orbiting)
 * camera: `"0 90 0"` looks along +x, `"90 0 0"` straight down.
 *
 * **More than one camera** (a picture-in-picture view, a rear-view mirror, an
 * overhead map): give the extra camera a `viewport`, `"x y width height"` as
 * fractions of the canvas measured from its bottom-left corner, as Babylon's
 * `Viewport` (`"0.75 0.75 0.25 0.25"` is the top-right quarter). Every camera
 * with a viewport is drawn over the main one (the first without), in document
 * order, and pointer picking stays with the main camera. A camera with a
 * viewport takes no mouse or keyboard input unless it has `controls`;
 * `controls="false"` stops any camera taking input. `layer-mask` (a number,
 * `0x...` hex allowed) is the camera's Babylon `layerMask`: it sees only
 * meshes whose `layer-mask` shares a bit with it (a roof hidden from the
 * overhead camera but not from the player's).
 *
 * With `parent`, the meshes inside a camera ride with it (a player's avatar
 * seen in the overhead view, a held lamp).
 *
 * `ortho` makes it an orthographic camera (no perspective: a map, a 2D game, a
 * HUD). Bare, one unit is one pixel of the canvas, centred, as Babylon's
 * default; `ortho="5"` shows 5 units above and below the centre, and as many
 * across as the canvas's shape allows, kept as it's resized.
 *
 * **A HUD** (a crosshair, a gun sight, a cockpit frame): a second camera with
 * `viewport="0 0 1 1"`, `ortho` and its own `layer-mask` is drawn over the main
 * one, and sees only the meshes on its layer -- give those the same `layer-mask`,
 * and the main camera a mask without that bit (or leave both at their defaults:
 * the default `layer-mask` of meshes and cameras is `0x0FFFFFFF`, so a HUD on
 * `0x20000000` is seen by the HUD camera alone).
 *
 * @example
 * ```html
 * <garden-camera type="follow" target="#car" radius="8" height-offset="3"></garden-camera>
 * ```
 *
 * `fov-mode` (any perspective type): which way the camera's field of view is held. `vertical` (the
 * default, as Babylon) keeps what's seen top to bottom, so a tall phone sees less across;
 * `horizontal` keeps what's seen across; `fit` holds it along the screen's narrower side (across on a
 * portrait phone, top to bottom on a landscape screen), kept as the screen turns or is resized. A
 * card or a sign that fills a landscape view then still fits across a portrait phone.
 *
 * `inertia` (any type, 0 to 1): how much speed it keeps each frame, Babylon's `inertia` (unset, 0.9).
 * Lower is a shorter glide when a key is let go; a held key's pace falls with it (it settles at
 * `speed` / (1 - inertia) a frame), so a walk-through that wants a short glide at the same pace
 * sets both: `inertia="0.7"` with three times the `speed`.
 *
 * `near` and `far` (metres, any type) are the clip planes; Babylon's near plane of 1 m
 * clips a small model seen from close by:
 *
 * @example
 * ```html
 * <garden-camera type="arc" radius="1" near="0.01" target="0 0.3 0"></garden-camera>
 * ```
 *
 * @category Components
 */
@customElement("garden-camera")
export class GardenCamera extends GardenElement {
    @property() type: string;
    @property({ type: Number }) speed: number;
    @property({ converter: Vector3Convert.fromString }) position: Vector3;
    @property({ converter: Vector3Convert.fromString }) ellipsoid: Vector3;
    @property() touch: string;
    /** Space jumps, this high in metres (empty: 1); see the class notes. */
    @property() jump: string;
    /** A Jump button on the screen: bare or `true` on a touch screen, `always` with a mouse too; see the class notes. */
    @property({ attribute: "jump-button" }) jumpButtonMode: string;
    /** Falls this many metres a second, at any frame rate, in place of the scene's per-frame `gravity`; see the class notes. */
    @property({ type: Number }) fall: number;
    /** Words on how to move, for a while (bare: the device's own); see the class notes. */
    @property() hint: string;
    /** Names the room walked into, for a few seconds; see the class notes. */
    @property({ attribute: "room-names", converter: (v: string | null) => v != null && v !== "false" }) roomNames: boolean = false;
    /** Start again and Close on the screen; see the class notes. */
    @property({ attribute: "visit-menu", converter: (v: string | null) => v != null && v !== "false" }) visitMenu: boolean = false;
    /**
     * The near clip plane, in metres (the camera's `minZ`). Babylon's default is 1, which
     * clips a small model seen from close by; `near="0.01"` shows a 60 cm model from 1 m.
     * Unset leaves the default. A change applies to the camera in place.
     */
    @property({ type: Number }) near: number;
    /** The far clip plane, in metres (the camera's `maxZ`, default 10000). A change applies in place. */
    @property({ type: Number }) far: number;
    /** Which way the field of view is held: `vertical` (default), `horizontal` or `fit` (the narrower side); see the class notes. */
    @property({ attribute: "fov-mode" }) fovMode: string;
    /**
     * How much of its speed the camera keeps from one frame to the next (Babylon's `inertia`,
     * 0 to 1). Unset leaves Babylon's 0.9: a long glide after a key is let go. A walk-through
     * of a venue may want a shorter one (`inertia="0.7"`); a held key then settles at a third of
     * the speed it did at 0.9, so scale `speed` with it to keep the pace.
     */
    @property({ type: Number }) inertia: number;

    camera: Camera;

    constructor() {
        super();
        this.type = 'arc';
        this.speed = 0.4;
        this.ellipsoid = new Vector3(1, 1, 1);
        this.touch = 'true';
    }

    /** `"x y z"` as a point, or null for anything else (an element selector). */
    static point(value: string): Vector3 | null {
        let parts = value.trim().split(/[\s,]+/).map(Number);
        return parts.length == 3 && parts.every(Number.isFinite) ? new Vector3(parts[0], parts[1], parts[2]) : null;
    }

    getPosition() {
        return this.camera?.position;
    }

    /** The camera, for children of a `<garden-camera parent>` to ride on. */
    getNode(): TransformNode {
        return this.camera as any;
    }

    /** A `layer-mask` value: decimal or `0x` hex. */
    static mask(value: string): number {
        let n = Number(value.trim());
        return Number.isFinite(n) ? n >>> 0 : 0x0FFFFFFF;
    }

    /**
     * Puts the scene's cameras in order: when any has a `viewport`, the main camera (the first
     * without one) is drawn first and the viewport ones over it, in document order, with pointer
     * picking left to the main camera; with none, Babylon's single active camera as usual.
     */
    static arrange(sceneEl: Element, scene: Scene) {
        let els = Array.from(sceneEl.querySelectorAll("garden-camera")) as GardenCamera[];
        let built = els.filter(el => el.camera && !el.camera.isDisposed?.());
        let insets = built.filter(el => el.hasAttribute("viewport"));
        let main = built.find(el => !el.hasAttribute("viewport"));
        // Cameras a page put in scene.activeCameras itself are left alone unless this set them.
        let arranged = (<any>scene)._gardenArranged;
        if (!insets.length) {
            if (arranged)
                scene.activeCameras = [];
            (<any>scene)._gardenArranged = false;
            return;
        }
        (<any>scene)._gardenArranged = true;
        scene.activeCameras = (main ? [main.camera] : []).concat(insets.map(el => el.camera));
        if (main)
            scene.cameraToUseForPointers = main.camera;
    }

    setPosition(position: Vector3) {
        this.camera.position = position;
    }
    /** A `position` change moves the camera; any other change builds it again. */
    protected get transformsInPlace() {
        return true;
    }

    applyTransform() {
        if (!this.camera || !this.position)
            return;
        // ArcRotateCamera recomputes .position from its alpha/beta/radius
        // every frame, so a plain assignment gets silently overwritten on
        // the next render. setPosition() re-derives those from the given
        // point (keeping the current target) instead.
        if ("setPosition" in this.camera)
            (<any>this.camera).setPosition(this.position);
        else
            this.camera.position = this.position;
        this.applyRotation();
    }

    /** A change of `near` or `far` alone (or with `position`) applies in place, keeping the camera's view. */
    protected shouldUpdate(changed: Map<PropertyKey, unknown>): boolean {
        if (this.hasUpdated && this.isConnected && this.camera && changed.size &&
            [...changed.keys()].some(key => key == "near" || key == "far") &&
            [...changed.keys()].every(key => key == "near" || key == "far" || key == "position")) {
            this.applyClipPlanes(true);
            if (changed.has("position"))
                this.applyTransform();
            return false;
        }
        return super.shouldUpdate(changed);
    }

    /** `near` and `far` onto the camera; with `reset`, one removed puts Babylon's default back. */
    private applyClipPlanes(reset = false) {
        if (!this.camera) return;
        if (this.near != null && Number.isFinite(this.near))
            this.camera.minZ = this.near;
        else if (reset)
            this.camera.minZ = 1;
        if (this.far != null && Number.isFinite(this.far))
            this.camera.maxZ = this.far;
        else if (reset)
            this.camera.maxZ = 10000;
    }

    /** `rotation` in degrees, for a camera that has its own (not an orbiting arc camera). */
    private applyRotation() {
        let value = this.getAttribute("rotation");
        if (!value || !this.camera || "alpha" in this.camera || !("rotation" in this.camera))
            return;
        (<any>this.camera).rotation = Vector3Convert.rotationString(value);
    }

    /** `ortho`: orthographic, in canvas pixels (bare) or with a half-height in units. */
    private applyOrtho(scene: Scene) {
        let camera = this.camera;
        camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
        let half = Number(this.getAttribute("ortho"));
        if (!this.getAttribute("ortho") || !(half > 0))
            return; // Babylon's own: the render size in pixels
        let engine = scene.getEngine();
        let fit = () => {
            let aspect = engine.getAspectRatio(camera) || 1;
            camera.orthoTop = half;
            camera.orthoBottom = -half;
            camera.orthoLeft = -half * aspect;
            camera.orthoRight = half * aspect;
        };
        fit();
        this.observe(engine.onResizeObservable, fit);
    }

    /** `fov-mode`: the field of view held top to bottom, across, or along the narrower side (`fit`, kept on resize). */
    private applyFovMode(scene: Scene) {
        let camera = this.camera, mode = this.fovMode.trim().toLowerCase();
        if (mode == "horizontal")
            camera.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
        else if (mode == "fit") {
            let engine = scene.getEngine();
            let fit = () => {
                camera.fovMode = (engine.getAspectRatio(camera) || 1) < 1
                    ? Camera.FOVMODE_HORIZONTAL_FIXED
                    : Camera.FOVMODE_VERTICAL_FIXED;
            };
            fit();
            this.observe(engine.onResizeObservable, fit);
        }
        else
            camera.fovMode = Camera.FOVMODE_VERTICAL_FIXED;
    }

    /** Babylon reads the keys from the canvas: a page that's only a scene gives it the focus, unless the visitor is already in something. */
    private static takeKeys(sceneEl: GardenScene) {
        if (sceneEl.embedded || window.top != window || !sceneEl.canvas) return;
        let active = document.activeElement;
        if (active && active != document.body) return;
        sceneEl.canvas.focus({ preventScroll: true });
    }

    /** The `<garden-scene>` it was built in. */
    private sceneEl: Element;

    /** Was the scene's active camera when it was last disposed, so its rebuild is too. */
    private wasActive = false;

    protected unbuild() {
        this.disposeCamera();
        super.unbuild();
    }

    protected dispose() {
        this.disposeCamera();
        super.dispose();
    }

    /** Space's jump, for a camera with `jump`. */
    jumper: CameraJump;

    /** The on-screen button, for a camera with `jump-button`; a page can set its `visible`. */
    jumpButton: CameraJumpButton;

    /** The steady fall, for a camera with `fall`. */
    faller: CameraFall;

    /** The words on how to move, for a camera with `hint`; a page can set its `visible`. */
    moveHint: CameraHint;

    /** The name of the room walked into, for a camera with `room-names`; a page can set its `visible`. */
    roomNamer: CameraRoomNames;

    /** Start again and Close, for a camera with `visit-menu`; a page can set its `visible`. */
    visitButtons: CameraVisitMenu;

    /** Shift to go faster, for a camera with `run`. */
    runner: CameraRun;

    /** Where the visit began, for {@link startAgain}. */
    private began: { position: Vector3, rotation: Vector3 } | null = null;
    private showHint: (() => void) | null = null;

    /** Tap-to-walk and the fading thumbstick, for a `type="free"` camera on a touch screen. */
    touchMove: CameraTouchMove;

    private disposeCamera() {
        this.faller?.dispose();
        this.faller = null;
        this.moveHint?.dispose();
        this.moveHint = null;
        this.showHint = null;
        this.runner?.dispose();
        this.runner = null;
        this.roomNamer?.dispose();
        this.roomNamer = null;
        this.visitButtons?.dispose();
        this.visitButtons = null;
        this.began = null;
        this.jumpButton?.dispose();
        this.jumpButton = null;
        this.jumper?.dispose();
        this.jumper = null;
        this.touchMove?.dispose();
        this.touchMove = null;
        if (!this.camera) return;
        let scene = this.camera.getScene();
        this.wasActive = scene.activeCamera == this.camera;
        this.camera.detachControl();
        this.camera.dispose();
        this.camera = null;
        // Removed for good, it's already out of the document: arrange the scene it was in.
        if (this.sceneEl)
            GardenCamera.arrange(this.sceneEl, scene);
    }

    /** Whether `run` is asked for. */
    private get runs(): boolean {
        return this.hasAttribute("run") && this.getAttribute("run") != "false";
    }

    /**
     * Back to where the visit began, facing the way it first faced, with the `hint` and the room's name shown again; with a
     * `<garden-waypoint>`, to its first stop. For a `type="free"` camera.
     */
    startAgain() {
        let tour = this.querySelector("garden-waypoint") as any;
        if (tour?.stopCount) {
            if (tour.index == 0) tour.back();
            else tour.go(0);
            return;
        }
        if (!this.began || !(this.camera instanceof FreeCamera)) return;
        this.camera.cameraDirection.setAll(0);
        this.camera.cameraRotation.setAll(0);
        this.camera.position.copyFrom(this.began.position);
        this.camera.rotation.copyFrom(this.began.rotation);
        this.showHint?.();
        this.roomNamer?.again();
    }

    /** The scene's named places, in order of name: what Go to… lists. */
    get places(): Place[] {
        return this.camera ? placesIn(this.camera.getScene()) : [];
    }

    /** Stands the visitor at a named place ({@link places}): in the room, or in front of the building. For a `type="free"` camera. */
    goTo(place: Place) {
        if (!(this.camera instanceof FreeCamera)) return;
        goToPlace(this.camera, this.camera.getScene(), place, this.began?.position ?? this.camera.position);
        this.roomNamer?.again();
    }

    async updated() {
        let sceneEl = this.parentElement as GardenScene
        let scene = sceneEl.scene
        this.sceneEl = sceneEl;

        this.camera = CameraTypeStrategies.build(this, scene);
        if (!this.camera) {
            console.warn(`<garden-camera> has unrecognized type "${this.type}".`);
            return;
        }
        if (this.wasActive) {
            scene.activeCamera = this.camera;
            this.wasActive = false;
        }

        // A target point. An arc camera takes it before `position`, which is then taken
        // round it (setPosition keeps the target and derives alpha, beta and radius);
        // a free or device camera moves first, then turns to look at it.
        let target = this.getAttribute("target");
        let point = target ? GardenCamera.point(target) : null;
        let aims = point && "setTarget" in this.camera && !("chaseTarget" in this.camera);
        let orbits = "setPosition" in this.camera;
        if (aims && orbits)
            (<any>this.camera).setTarget(point);

        if (!this.position)
            this.applyRotation();
        this.applyTransform();
        if (aims && !orbits)
            (<any>this.camera).setTarget(point);

        let opt = this.buildOptions();
        this.camera = Object.assign(this.camera, opt);
        if ("freeLook" in this.camera)
            (<any>this.camera).freeLook = this.hasAttribute("free-look");
        if ("lookPad" in this.camera && this.hasAttribute("look-pad"))
            (<any>this.camera).lookPad = this.getAttribute("look-pad");
        // An arc camera springs back a little from its zoom limits (Babylon's BouncingBehavior).
        if ("useBouncingBehavior" in this.camera)
            (<any>this.camera).useBouncingBehavior = this.hasAttribute("bounce") && this.getAttribute("bounce") != "false";
        if ("lookSpeed" in this.camera && this.hasAttribute("look-speed"))
            (<any>this.camera).lookSpeed = Number(this.getAttribute("look-speed"));
        if (this.inertia != null && !isNaN(this.inertia))
            this.camera.inertia = this.inertia;

        let viewport = this.getAttribute("viewport");
        if (viewport) {
            let [x, y, w, h] = viewport.trim().split(/[\s,]+/).map(Number);
            this.camera.viewport = new Viewport(x || 0, y || 0, w ?? 1, h ?? 1);
        }
        if (this.hasAttribute("layer-mask"))
            this.camera.layerMask = GardenCamera.mask(this.getAttribute("layer-mask"));
        if (this.hasAttribute("ortho"))
            this.applyOrtho(scene);
        if (this.near != null || this.far != null)
            this.applyClipPlanes();
        if (this.fovMode)
            this.applyFovMode(scene);
        GardenCamera.arrange(sceneEl, scene);

        let controls = this.getAttribute("controls");
        if (controls != "false" && (!viewport || controls != null)) {
            this.camera.attachControl(sceneEl.canvas, true);
            GardenCamera.takeKeys(sceneEl);
        }

        if (this.hasAttribute("jump") && this.camera instanceof FreeCamera) {
            let height = parseFloat(this.getAttribute("jump"));
            this.jumper = new CameraJump(this.camera, scene, Number.isFinite(height) && height > 0 ? height : 1);
            let button = this.getAttribute("jump-button")?.toLowerCase();
            if (button != null && button != "false" && controls != "false" && !viewport
                && (button == "always" || ThumbPad.touchScreen))
                this.jumpButton = new CameraJumpButton(document.body, this.jumper, this.camera, scene);
        }

        if (this.fall > 0 && this.camera instanceof FreeCamera)
            this.faller = new CameraFall(this.camera, scene, this.fall);

        let touch = (this.touch ?? "true").toLowerCase();
        if ((this.type ?? "").toLowerCase() == "free" && this.camera instanceof FreeCamera && controls != "false" && !viewport
            && (touch == "always" || (touch == "true" && CameraTouchMove.wanted()))
            && ThumbstickRegistry.controlling("camera").length == 0)
            this.touchMove = new CameraTouchMove(this.camera, scene, sceneEl.canvas, touch == "always");

        // After the touch walk, so the words name its stick only when there is one.
        let hint = this.getAttribute("hint");
        if (hint != null && hint.toLowerCase() != "false" && (this.type ?? "").toLowerCase() == "free" && this.camera instanceof FreeCamera
            && controls != "false" && !viewport) {
            let walker = this.camera;
            this.showHint = () => {
                this.moveHint?.dispose();
                this.moveHint = new CameraHint(document.body, hint || CameraHint.words(CameraTouchMove.wanted(), !!this.jumper, !!this.touchMove, this.runs), walker, scene);
            };
            this.showHint();
        }

        if ((this.type ?? "").toLowerCase() == "free" && this.camera instanceof FreeCamera && controls != "false" && !viewport) {
            this.began = { position: this.camera.position.clone(), rotation: this.camera.rotation.clone() };
            if (this.roomNames)
                this.roomNamer = new CameraRoomNames(document.body, this.camera, scene);
            if (this.runs) {
                let times = parseFloat(this.getAttribute("run"));
                this.runner = new CameraRun(this.camera, times > 0 ? times : undefined);
            }
            if (this.visitMenu) {
                let goTo = this.hasAttribute("go-to") && this.getAttribute("go-to") != "false";
                let shown: Place[] = [];
                let menu = this.visitButtons = new CameraVisitMenu(document.body, () => this.startAgain(), this.camera, scene,
                    goTo ? { all: () => (shown = this.places).map(p => p.name), go: i => this.goTo(shown[i]) } : null);
                if (goTo)
                    GardenElement.whenDocumentReady().then(() => scene.whenReadyAsync()).then(() => menu.countPlaces());
            }
        }

        if (target && !point && "setTarget" in this.camera && !("chaseTarget" in this.camera)) {
            // An arc camera orbiting an element: it follows the mesh.
            this.beginBuild();
            try {
                await GardenElement.whenDocumentReady();
                let [targetEl] = await GardenElement.resolveReady<GardenMesh>(target);
                if (targetEl?.mesh)
                    (<any>this.camera).setTarget(targetEl.mesh);
            } finally {
                this.endBuild();
            }
        }
        if (target && "chaseTarget" in this.camera) {
            this.beginBuild();
            try {
                // The target (e.g. a drivable car) can be declared after this camera in
                // the markup, so its element may not even exist yet -- wait for the whole
                // document before resolving by id, same as <garden-waypoint>.
                await GardenElement.whenDocumentReady();
                let [targetEl] = await GardenElement.resolveReady<GardenMesh>(target);
                if (targetEl?.mesh) {
                    (<any>this.camera).chaseTarget = targetEl.mesh;
                }
            } finally {
                this.endBuild();
            }
        }
    }
}