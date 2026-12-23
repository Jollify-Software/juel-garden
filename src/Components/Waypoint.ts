import { Animation } from "@babylonjs/core/Animations/animation";
import { Camera } from "@babylonjs/core/Cameras/camera";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import type { PointerInfo } from "@babylonjs/core/Events/pointerEvents";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import { customElement, property } from "lit/decorators.js";
import { StaticConvert } from "../Converters/StaticConvert";
import { Vector3Convert } from "../Converters/Vector3Convert";
import { GardenElement } from "../GardenElement";
import { GardenMesh } from "../GardenMesh";
import { HtmlQuiz } from "../HtmlQuiz";
import { HtmlTexture } from "../HtmlTexture";
import { tween } from "../Utils/tween";
import { WaypointButtons } from "./WaypointButtons";

/**
 * Flies the parent camera between a set of target elements when the user
 * clicks one, or looks at one and holds still, animating position along the
 * way -- the mechanism behind the library's "educational VR tour" examples
 * (see the README's Waypoints example) and the Jollify app's VR presentations.
 * Must be a child of `<garden-camera>`.
 *
 * Attributes: `waypoints` (a selector resolving the tour stops, see
 * {@link "Utils/resolveElements"!resolveElements}), `offset` (a `Vector3` added to every stop's
 * position, e.g. eye height; none if unset), `speed` (the fly-to
 * animation's speed ratio: 1, the default, takes about 3.3 s, 2 twice as
 * fast; headsets want 2 or more), `dwell` (look-and-hold: milliseconds of
 * looking at a stop before flying there, with a reticle filling at the
 * centre of view meanwhile; 1500 by default, 0 turns it off),
 * `highlight-next` (a glowing ring round the next stop in order; on by
 * default, `highlight-next="false"` turns it off), `keys` (PageDown and
 * ArrowRight fly to the next stop, PageUp and ArrowLeft to the previous one,
 * which is what presentation clickers send; on by default, `keys="false"`
 * turns it off; keys typed into a form field or editable text, or pressed
 * with Ctrl, Alt or Meta, are left alone), `one-switch` (for people with a single switch,
 * which sends one key: a press of Space or Enter, short or long, flies to the next stop, and
 * a quiz in view, which those keys answer, gets a "Next" of its own, see
 * {@link "HtmlQuiz"!HtmlQuiz}; presses during a flight are taken but do nothing, so a shaky
 * second press skips no stop; off by default, and not together with a camera that jumps on Space).
 *
 * A stop with a `panorama` attribute (the URL of an equirectangular, 2:1, 360° photo) puts
 * that photo all round the viewer while they stand there: a dome at the sky's distance, behind
 * everything in the scene (the ground and the other stops stay in front of it), fading in as
 * they set off for the stop and out as they leave for one without it (a Jollify VR
 * presentation's photo scene, `![scene](photos/beach.jpg)`). {@link panoramaShown} is the URL
 * on show, for tests and UIs.
 *
 * A stop with a `look-at` attribute (a selector, or an `"x y z"` point) is faced on
 * arrival, the camera turning as it flies, and at start on the first stop; without
 * one the camera aims at the scene's origin as it sets off, or looks level (+Z) when
 * the origin is straight below or above it (Parterre's slide platforms look at their
 * panels; its first automatic platform is at the origin).
 *
 * With `fade-others`, a stop's `look-at` element (a selector: Parterre's card of words) is drawn
 * only while you're at that stop or flying to it; the other stops' fade out as you set off, and
 * are switched off (so they can't be picked). Stops in a row each face back along it, so without
 * this the next card up the line shows through the one you're reading (a Jollify VR
 * presentation, W9.5). Opt-in: without it every element stays as drawn.
 *
 * Methods: {@link next} and {@link previous} fly along the order;
 * {@link go} flies to a stop by its index; {@link back} flies to the stop you're on again,
 * from wherever the camera has been moved. Each move fires
 * `waypoint-changed` with `{ index }`. With `loop="false"` the order has ends: Next on
 * the last stop and Previous on the first stay put and fire `waypoint-end` with
 * `{ index, direction }` (1 past the last, -1 before the first), so a host page can say
 * "The end"; the next-stop ring isn't shown on the last stop.
 *
 * @category Components
 */
@customElement("garden-waypoint")
export class GardenWaypoint extends GardenElement {
    @property() waypoints: GardenMesh[];
    @property({ converter: Vector3Convert.fromString }) offset: Vector3;
    @property({ type: Number }) speed: number;
    /** Look-and-hold time in ms (0: off). */
    @property({ type: Number }) dwell: number = 1500;
    /** A glowing ring round the next stop in order. */
    @property({ attribute: "highlight-next", converter: (v: string | null) => v !== "false" }) highlightNext: boolean = true;
    /** PageDown/ArrowRight: next stop, PageUp/ArrowLeft: previous (presentation clickers). */
    @property({ converter: (v: string | null) => v !== "false" }) keys: boolean = true;
    /** Space or Enter: next stop, or a quiz's own "Next" (bare or `"true"`; `"false"` or absent: those keys are left alone). */
    @property({ attribute: "one-switch", converter: (v: string | null) => v != null && v !== "false" }) oneSwitch: boolean = false;
    /** After the last stop, the first (and before the first, the last); `"false"`: the order has ends. */
    @property({ converter: (v: string | null) => v !== "false" }) loop: boolean = true;
    /** Big Previous and Next buttons on the screen, as a deck's ‹ › (bare or `"true"`; `"false"` or absent: none). */
    @property({ converter: (v: string | null) => v != null && v !== "false" }) buttons: boolean = false;
    /** With `buttons`, the words on the button that turns you back to the stop's `look-at` after a drag has turned the view away. */
    @property({ attribute: "back-label" }) backLabel: string = "Back to the card";
    /** Only the current stop's `look-at` element is drawn; the others' fade out (bare or `"true"`; `"false"` or absent: all drawn). */
    @property({ attribute: "fade-others", converter: (v: string | null) => v != null && v !== "false" }) fadeOthers: boolean = false;
    /** The on-screen buttons, while built with `buttons`. */
    stepButtons: WaypointButtons | null = null;
    /** How many stops the order has (0 until built). */
    get stopCount() { return Array.isArray(this.waypoints) ? this.waypoints.length : 0; }
    index: number = 0;
    prevWaypoint: GardenMesh;
    /** How far the look-and-hold reticle has filled, 0 to 1 (for tests and UIs). */
    dwellProgress: number = 0;
    private reticle: Mesh;
    private nextRing: Mesh;
    /** Whether the reticle is hidden now, because the centre of view is on a card of words. */
    private reticleOff = false;
    private looking: GardenMesh | undefined;
    private lookedMs = 0;
    /** The stops are being resolved: a second update meanwhile (another property set before the document was ready) leaves them to it. */
    private resolving = false;
    /** The `waypoints` selector last given, kept to build again after removal for good. */
    private selector: string;
    /** What a build added to the scene, for {@link dispose}. */
    private built: { scene: Scene, pointer: Observer<PointerInfo>, frame: Observer<Scene> } | null = null;
    /** The reticle's and next-stop ring's meshes. */
    private markers: Mesh[] = [];
    /** The stops' 360° photos (`panorama`), one dome per URL, made when first needed. */
    private domes = new Map<string, Mesh>();
    /** Each dome's latest fade, by URL. */
    private fades = new Map<string, number>();
    /** The `panorama` of the stop you're on or flying to, or "" (none). */
    panoramaShown = "";
    /** Seconds a stop's photo takes to fade in or out. */
    static readonly PanoramaFade = 1;
    /** With `fade-others`, each `look-at` element's latest fade. */
    private lookFades = new Map<Element, number>();
    /** Seconds a stop's `look-at` element takes to fade in or out, with `fade-others`. */
    static readonly LookAtFade = 0.5;

    connectedCallback() {
        super.connectedCallback();
        // On the window, bubbling: a scene in an iframe gets keys while the iframe has focus,
        // and a host page handler that calls preventDefault() first wins.
        window.addEventListener("keydown", this.onKeyDown);
        window.addEventListener("keydown", this.onSwitch);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        window.removeEventListener("keydown", this.onKeyDown);
        window.removeEventListener("keydown", this.onSwitch);
        if (HtmlQuiz.onward === this.onward) HtmlQuiz.onward = null;
    }

    /** What a quiz's "Next" does, with `one-switch`. */
    private onward = () => this.next();

    /** With `one-switch`, Space or Enter goes on. A quiz in view has taken its keys already (it listens first, and prevents them). */
    private onSwitch = (e: KeyboardEvent) => {
        if (!this.oneSwitch || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key !== " " && e.code !== "Space" && e.key !== "Enter") return;
        if (!Array.isArray(this.waypoints) || !this.waypoints.length) return;
        // A button or link that has the focus keeps its own Space and Enter, as a field does.
        const t = (e.composedPath?.()[0] ?? e.target) as HTMLElement;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName ?? ""))) return;
        e.preventDefault();
        const camera = (<any>this.parentElement)?.camera as Camera | undefined;
        if (e.repeat || (camera && this.getScene().getAnimatableByTarget(camera))) return;
        this.next();
    };

    /** next()/previous() from the keys a presentation clicker sends (see `keys`). */
    private onKeyDown = (e: KeyboardEvent) => {
        if (!this.keys || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
        const step = e.key === "PageDown" || e.key === "ArrowRight" ? 1
            : e.key === "PageUp" || e.key === "ArrowLeft" ? -1 : 0;
        if (!step || !this.waypoints?.length || typeof this.waypoints === "string") return;
        // The real target, inside any shadow root (focus in a component's own input counts).
        const t = (e.composedPath?.()[0] ?? e.target) as HTMLElement;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName ?? ""))) return;
        e.preventDefault();
        if (step > 0) this.next(); else this.previous();
    };

    async updated() {
        if (this.oneSwitch) HtmlQuiz.onward = this.onward;
        else if (HtmlQuiz.onward === this.onward) HtmlQuiz.onward = null;
        if (this.resolving)
            return;
        // A new selector builds; otherwise only an element added back after removal for good
        // (which disposed the last build) builds again from the one it had.
        if (typeof this.waypoints === 'string')
            this.selector = this.waypoints;
        else if (this.built || !this.selector)
            return;

        // Read before any await: by the time this one resumes, another update may have
        // replaced the string with the resolved stops (the `n.trim is not a function` race).
        const selector = this.selector;
        this.resolving = true;
        this.beginBuild();
        try {
            // Waypoints are resolved by id from anywhere in the document, so we can't
            // proceed until the whole document has actually been parsed.
            if (document.readyState === 'loading') {
                await new Promise<void>(resolve =>
                    document.addEventListener('DOMContentLoaded', () => resolve(), { once: true })
                );
            }

            this.waypoints = await GardenElement.resolveReady<GardenMesh>(selector);

            let scene = this.getScene();
            // On the first stop, facing its `look-at` as arriving there would (a selector waits
            // for its element: a platform's panel is built after the platform).
            const first = this.waypoints[this.index];
            const look = first?.getAttribute("look-at")?.trim();
            if (look && !/^[-+\d.eE\s]+$/.test(look))
                await GardenElement.resolveReady(look).catch(() => undefined);
            this.setPosition(first.getPosition(), this.lookPointOf(first));

            this.disposeBuilt();
            this.showPanorama(first, 0, scene);
            if (this.fadeOthers) {
                // Every stop's look-at element built (panels are made after their platforms), then only the first's drawn.
                await Promise.all(this.waypoints.map(stop => this.lookSelectorOf(stop))
                    .filter(Boolean).map(s => GardenElement.resolveReady(s!).catch(() => undefined)));
                this.showLookAts(0, scene);
            }
            const pointer = scene.onPointerObservable.add((pointerInfo) => {
                switch (pointerInfo.type) {
                    case PointerEventTypes.POINTERDOWN:
                        if (pointerInfo.pickInfo.hit) {
                            let wp = this.stopOf(pointerInfo.pickInfo.pickedMesh);
                            if (wp) this.go(this.waypoints.indexOf(wp));
                        }
                        break;
                }
            });

            this.buildMarkers();
            const camera = (<any>this.parentElement)?.camera as Camera | undefined;
            if (this.buttons && camera)
                this.stepButtons = new WaypointButtons(document.body, this, camera, scene);
            // ArrowLeft/ArrowRight are Previous/Next here: a free camera's own arrow keys would also step it
            // sideways off its stop (a fast run of presses left the show looking at nothing, W9.2).
            const free = camera as any;
            if (this.keys && free && Array.isArray(free.keysLeft) && Array.isArray(free.keysRight)) {
                free.keysLeft = free.keysLeft.filter((k: number) => k !== 37);
                free.keysRight = free.keysRight.filter((k: number) => k !== 39);
            }
            const frame = scene.onBeforeRenderObservable.add(() => this.onFrame());
            this.built = { scene, pointer, frame };
        } finally {
            this.resolving = false;
            this.endBuild();
        }
    }

    /** Removed for good: its observers, reticle and next-stop ring leave the scene. */
    protected dispose() {
        this.disposeBuilt();
        super.dispose();
    }

    private disposeBuilt() {
        if (!this.built)
            return;
        // The scene it was built in: once removed, getScene() finds none up the page.
        const scene = this.built.scene;
        scene.onPointerObservable.remove(this.built.pointer);
        scene.onBeforeRenderObservable.remove(this.built.frame);
        this.built = null;
        this.stepButtons?.dispose();
        this.stepButtons = null;
        for (const m of [...this.markers, ...this.domes.values()])
            if (!m.isDisposed()) m.dispose(false, true);
        this.markers = [];
        this.domes.clear();
        this.panoramaShown = "";
        this.reticle = null;
        this.reticleOff = false;
        this.nextRing = null;
    }

    /** The stop a picked mesh belongs to (its own mesh, or one of its children). */
    /** The stop whose platform `mesh` is (or is part of); a tap there goes to it. */
    stopOf(mesh: AbstractMesh | null | undefined): GardenMesh | undefined {
        for (let m = mesh; m; m = m.parent instanceof AbstractMesh ? m.parent : null) {
            const wp = this.waypoints.find(x => x.mesh == m);
            if (wp) return wp;
        }
        return undefined;
    }

    /** The reticle (a faint ring and a disc that grows as you hold) and the next-stop ring. */
    private buildMarkers() {
        const scene = this.getScene();
        const camera = (<Camera>(<any>this.parentElement).camera);
        const unlit = (name: string, colour: string, alpha: number) => {
            const mat = new StandardMaterial(name, scene);
            mat.disableLighting = true;
            mat.emissiveColor = Color3.FromHexString(colour);
            mat.alpha = alpha;
            mat.backFaceCulling = false;
            return mat;
        };
        if (this.dwell > 0 && camera) {
            // Just beyond the near plane (Babylon's default minZ is 1: at 1 it would be clipped),
            // sized to the distance so it covers the same small angle (about 2.3 degrees).
            const d = Math.max(1, camera.minZ) * 1.5;
            const ring = MeshBuilder.CreateTorus("waypoint-reticle-ring", { diameter: 0.04 * d, thickness: 0.004 * d, tessellation: 32 }, scene);
            ring.rotation.x = Math.PI / 2;
            ring.material = unlit("waypoint-reticle-ring", "#ffffff", 0.6);
            this.reticle = MeshBuilder.CreateDisc("waypoint-reticle", { radius: 0.018 * d, tessellation: 32 }, scene);
            this.reticle.material = unlit("waypoint-reticle", "#ffffff", 0.85);
            this.reticle.scaling.setAll(0.001);
            // Dark edges just behind the white ring and disc, so the reticle reads on a white
            // platform or wall as well as on the sky (text panels and platforms are often pale).
            const outline = MeshBuilder.CreateTorus("waypoint-reticle-outline", { diameter: 0.04 * d, thickness: 0.009 * d, tessellation: 32 }, scene);
            outline.rotation.x = Math.PI / 2;
            outline.material = unlit("waypoint-reticle-outline", "#1a1a1a", 0.5);
            const edge = MeshBuilder.CreateDisc("waypoint-reticle-edge", { radius: 0.0215 * d, tessellation: 32 }, scene);
            edge.material = unlit("waypoint-reticle-edge", "#1a1a1a", 0.6);
            for (const m of [outline, ring, edge, this.reticle]) {
                m.isPickable = false;
                m.renderingGroupId = 1;
                m.parent = camera;
            }
            outline.position.z = d * 1.002;
            ring.position.z = d;
            this.reticle.position.z = d * 0.999;
            // The edge grows with the disc: a child of it, a little behind.
            edge.parent = this.reticle;
            edge.position.z = d * 0.0005;
            this.markers.push(outline, ring, edge, this.reticle);
        }
        if (this.highlightNext) {
            this.nextRing = MeshBuilder.CreateTorus("waypoint-next", { diameter: 1.6, thickness: 0.08, tessellation: 48 }, scene);
            this.nextRing.material = unlit("waypoint-next", "#ffd166", 0.9);
            this.nextRing.isPickable = false;
            this.markers.push(this.nextRing);
            this.placeNextRing();
        }
    }

    private placeNextRing() {
        if (!this.nextRing || !this.waypoints?.length) return;
        const next = this.waypoints[(this.index + 1) % this.waypoints.length];
        this.nextRing.setEnabled(this.waypoints.length > 1 && (this.loop || this.index < this.waypoints.length - 1));
        this.nextRing.position = next.getPosition().add(new Vector3(0, 0.05, 0));
    }

    /** Each frame: what's at the centre of view, and how long it's been there. */
    private onFrame() {
        const scene = this.getScene();
        if (this.nextRing?.isEnabled()) {
            const t = performance.now() / 1000;
            this.nextRing.scaling.setAll(1 + 0.08 * Math.sin(t * 2.5));
            this.placeNextRing();
        }
        if (!(this.dwell > 0) || !scene.activeCamera) return;
        const pick = scene.pickWithRay(scene.activeCamera.getForwardRay(200), m => m.isPickable && m.isEnabled());
        const wp = pick?.hit ? this.stopOf(pick.pickedMesh) : undefined;
        // On a card of words that isn't a stop, the reticle steps aside so it isn't drawn over them.
        const onCard = !!pick?.hit && !wp && HtmlTexture.onMesh(pick.pickedMesh);
        if (onCard != this.reticleOff) {
            this.reticleOff = onCard;
            for (const m of this.markers)
                if (m !== this.nextRing) m.setEnabled(!onCard);
        }
        const current = this.waypoints[this.index];
        if (!wp || wp === current || wp !== this.looking) {
            this.looking = wp && wp !== current ? wp : undefined;
            this.lookedMs = 0;
        } else {
            this.lookedMs += scene.getEngine().getDeltaTime();
        }
        this.dwellProgress = this.looking ? Math.min(1, this.lookedMs / this.dwell) : 0;
        this.reticle?.scaling.setAll(Math.max(0.001, this.dwellProgress));
        if (this.looking && this.dwellProgress >= 1) {
            const target = this.looking;
            this.looking = undefined;
            this.lookedMs = 0;
            this.dwellProgress = 0;
            this.go(this.waypoints.indexOf(target));
        }
    }

    /** Flies to stop `index` (in `waypoints` order), leaving the current stop's orbit and joining the new one's. */
    go(index: number) {
        if (!this.waypoints?.length || index < 0 || index >= this.waypoints.length || index === this.index) return;
        const wp = this.waypoints[index];
        this.prevWaypoint = this.waypoints[this.index];
        if ('leave' in this.prevWaypoint) {
            (<any>this.prevWaypoint).leave(
                (<Camera>(<any>this.parentElement).camera)
            );
        }
        // Fly to the target's current (world-space) position first, and
        // only join its orbit once we've actually arrived -- entering the
        // orbit reparents the camera, so doing it before the fly-to
        // animation finishes would have the animation tween a value that's
        // suddenly local-to-the-pivot instead of world-space, causing a
        // jump and then a runaway drift.
        this.moveToPosition(wp.getPosition(), () => {
            if ('enter' in wp) {
                (<any>wp).enter((<Camera>(<any>this.parentElement).camera));
            }
        }, () => wp.getPosition(), this.lookPointOf(wp));
        this.index = index;
        this.stepButtons?.update();
        this.placeNextRing();
        this.showPanorama(wp, GardenWaypoint.PanoramaFade);
        this.showLookAts(GardenWaypoint.LookAtFade);
        this.dispatchEvent(new CustomEvent("waypoint-changed", { detail: { index }, bubbles: true, composed: true }));
    }

    /** `stop`'s `look-at` when it is a selector (not an `"x y z"` point), else undefined. */
    private lookSelectorOf(stop: Element | undefined): string | undefined {
        const value = stop?.getAttribute("look-at")?.trim();
        return value && !/^[-+\d.eE\s]+$/.test(value) ? value : undefined;
    }

    /**
     * With `fade-others`: fades the current stop's `look-at` element in over `seconds` and every
     * other stop's out, switching those off once faded (W9.5). Does nothing without it.
     */
    private showLookAts(seconds: number, scene = this.getScene()) {
        if (!this.fadeOthers || !scene || !this.waypoints?.length) return;
        const current = this.lookSelectorOf(this.waypoints[this.index]);
        const shown = current ? document.querySelector(current) : null;
        this.waypoints.forEach(stop => {
            const selector = this.lookSelectorOf(stop);
            const element = selector ? document.querySelector(selector) as GardenMesh | null : null;
            const mesh = element?.mesh;
            if (!element || !mesh) return;
            const parts = [mesh as AbstractMesh].concat(mesh.getChildMeshes(false));
            const to = element === shown ? 1 : 0;
            const from = mesh.isEnabled() ? mesh.visibility : 0;
            if (from === to && mesh.isEnabled() === (to === 1)) return;
            mesh.setEnabled(true);
            // A newer fade of this element (a quick Next, Next) takes over from this one.
            const fade = (this.lookFades.get(element) ?? 0) + 1;
            this.lookFades.set(element, fade);
            const set = (v: number) => { for (const part of parts) part.visibility = v; };
            const done = () => { if (this.lookFades.get(element) === fade && to === 0) mesh.setEnabled(false); };
            if (seconds <= 0) { set(to); done(); return; }
            tween(scene, seconds, k => { if (this.lookFades.get(element) === fade) set(from + (to - from) * k); }).then(done);
        });
    }

    /**
     * Flies back to the stop you're on, from wherever the camera is now (a host page looked from
     * above, or a drag turned it away), facing the stop's `look-at` again. At the start that is the
     * first stop, so a host's "Next" from its own view can begin the show there rather than skip it.
     * Fires `waypoint-changed` as {@link go} does.
     */
    back() {
        if (!Array.isArray(this.waypoints) || !this.waypoints.length) return;
        const wp = this.waypoints[this.index];
        const camera = <Camera>(<any>this.parentElement).camera;
        if (!wp || !camera) return;
        // Out of the stop's orbit first (if joined), so the fly starts from the camera's world position.
        if ('leave' in wp) (<any>wp).leave(camera);
        // A host may have moved it this frame: the world matrix (globalPosition) is only redone at render.
        camera.computeWorldMatrix();
        const from = camera.globalPosition.clone();
        this.moveToPosition(wp.getPosition(), () => {
            if ('enter' in wp) (<any>wp).enter(camera);
        }, () => wp.getPosition(), this.lookPointOf(wp), from);
        this.stepButtons?.update();
        this.showPanorama(wp, GardenWaypoint.PanoramaFade);
        this.dispatchEvent(new CustomEvent("waypoint-changed", { detail: { index: this.index }, bubbles: true, composed: true }));
    }

    /**
     * Whether the view has turned well away (over {@link TurnedAwayDegrees}) from the current stop's
     * `look-at`, and isn't flying: a drag has looked round. False for a stop without `look-at`. The
     * on-screen buttons show "Back to the card" ({@link backLabel}) then, which calls {@link back}.
     */
    turnedAway(): boolean {
        if (!Array.isArray(this.waypoints) || !this.waypoints.length) return false;
        const wp = this.waypoints[this.index];
        const look = wp && this.lookPointOf(wp);
        const camera = (<any>this.parentElement)?.camera as Camera | undefined;
        if (!look || !camera) return false;
        if (this.getScene().getAnimatableByTarget(camera)) return false; // flying (and turning) to a stop
        camera.computeWorldMatrix();
        const to = look.subtract(camera.globalPosition);
        if (to.lengthSquared() < 1e-6) return false;
        return Vector3.Dot(camera.getForwardRay(1).direction, to.normalize()) < Math.cos(GardenWaypoint.TurnedAwayDegrees * Math.PI / 180);
    }
    /** How far (degrees) the view turns from a stop's `look-at` before "Back to the card" shows. */
    static readonly TurnedAwayDegrees = 40;

    /**
     * Flies the camera from the current stop (or `from`, a world position) to `position` (plus
     * `offset`). With `follow`, the end of the fly is moved to `follow()` every frame, so a stop
     * that moves while you fly (an orbiting platform) is where you land, not where it was when
     * the fly began.
     */
    moveToPosition(position: Vector3, onComplete?: () => void, follow?: () => Vector3 | undefined, lookAt?: Vector3, from?: Vector3) {
        let scene = this.getScene();
        let camera = (<Camera>(<any>this.parentElement).camera);
        // Unset `offset` means no offset, as in setPosition.
        let offset = this.offset ?? Vector3.Zero();
        // A stop with `look-at`: turn to face it while flying (not in a headset, whose head decides).
        let turn: Animation | null = null;
        let free = camera as any;
        if (lookAt && free.rotation && !free.rotationQuaternion) {
            let dir = lookAt.subtract(position.add(offset));
            let from = (free.rotation as Vector3).clone();
            let to = new Vector3(Math.atan2(-dir.y, Math.sqrt(dir.x * dir.x + dir.z * dir.z)), Math.atan2(dir.x, dir.z), 0);
            // Turn the short way round.
            to.y = from.y + Math.atan2(Math.sin(to.y - from.y), Math.cos(to.y - from.y));
            turn = new Animation("turn", "rotation", 30, Animation.ANIMATIONTYPE_VECTOR3, Animation.ANIMATIONLOOPMODE_CYCLE, false);
            turn.setKeys([{ frame: 0, value: from }, { frame: 100, value: to }]);
        } else {
            this.lookAtOrigin();
        }
        let anime = new Animation("anime", "position", 30, Animation.ANIMATIONTYPE_VECTOR3, Animation.ANIMATIONLOOPMODE_CYCLE, false);
        anime.setKeys([
            {
                frame: 0,
                value: from ?? this.waypoints[this.index].getPosition().add(offset)
            },
            {
                frame: 100,
                value: position.add(offset)
            }
        ]);
        camera.animations = [];
        camera.animations.push(anime);
        if (turn)
            camera.animations.push(turn);
        let speedRatio = this.speed > 0 ? this.speed : 1.0;
        let tracking: Observer<Scene> | null = null;
        if (follow) {
            const end = anime.getKeys()[1];
            tracking = scene.onBeforeRenderObservable.add(() => {
                const p = follow();
                if (p) end.value = p.add(offset);
            });
        }
        scene.beginAnimation(camera, 0, 100, false, speedRatio, () => {
            if (tracking) scene.onBeforeRenderObservable.remove(tracking);
            onComplete?.();
        });
    }

    /**
     * Fades `stop`'s 360° photo (its `panorama`) in over `seconds`, and any other out; a stop
     * without one fades them all out. Unlit, so the photo looks as taken; not pickable, so
     * look-and-hold and taps go through it to the stops.
     */
    private showPanorama(stop: Element | undefined, seconds: number, scene = this.getScene()) {
        const url = stop?.getAttribute("panorama")?.trim() ?? "";
        if (url === this.panoramaShown || !scene) return;
        this.panoramaShown = url;
        let dome = url ? this.domes.get(url) : undefined;
        if (url && !dome) {
            dome = MeshBuilder.CreateSphere(`waypoint-panorama-${this.domes.size}`, { diameter: 900, segments: 32, sideOrientation: Mesh.BACKSIDE }, scene);
            dome.infiniteDistance = true;
            dome.isPickable = false;
            const material = new StandardMaterial(`waypoint-panorama-${this.domes.size}`, scene);
            // As loaded, not flipped (invertY false): on Babylon's sphere, seen from inside, the photo is
            // then the right way up and the right way round (tests/waypoint-panorama.js looks up and turns).
            const texture = new Texture(url, scene, false, false);
            material.emissiveTexture = texture;
            material.diffuseColor = Color3.Black();
            material.specularColor = Color3.Black();
            material.disableLighting = true;
            material.fogEnabled = false;
            material.backFaceCulling = false;
            dome.material = material;
            dome.visibility = 0;
            this.domes.set(url, dome);
        }
        for (const [key, mesh] of this.domes) {
            const from = mesh.visibility, to = key === url ? 1 : 0;
            if (from === to) continue;
            mesh.setEnabled(true);
            // A newer fade of this dome (a quick Next, Next) takes over from this one.
            const fade = (this.fades.get(key) ?? 0) + 1;
            this.fades.set(key, fade);
            tween(scene, seconds, k => { if (this.fades.get(key) === fade) mesh.visibility = from + (to - from) * k; }).then(() => {
                if (this.fades.get(key) === fade && to === 0) mesh.setEnabled(false);
            });
        }
    }

    /**
     * Where to face on arriving at `stop`: its `look-at` attribute, a selector (an element's
     * position) or an `"x y z"` point; undefined without one (the camera aims at the origin).
     */
    lookPointOf(stop: Element): Vector3 | undefined {
        let value = stop?.getAttribute("look-at")?.trim();
        if (!value)
            return undefined;
        if (/^[-+\d.eE\s]+$/.test(value))
            return Vector3Convert.fromString(value);
        let target = document.querySelector(value) as any;
        return target?.getPosition?.() ?? undefined;
    }

    /** Puts the camera on a stop (plus `offset`), facing `lookAt` when given, else the origin. */
    setPosition(pos: Vector3, lookAt?: Vector3) {
        if (this.offset)
            pos = pos.add(this.offset);

        (<any>this.parentElement).setPosition(pos);
        let camera = (<any>this.parentElement).camera;
        if (lookAt && camera && 'setTarget' in camera)
            camera.setTarget(lookAt);
        else
            this.lookAtOrigin();
    }

    // A fresh FreeCamera keeps whatever rotation it was constructed with (facing
    // Babylon's default +Z) -- nothing ever points it at the scene, so simply
    // teleporting it to a waypoint can leave it staring at empty sky instead of
    // whatever that stop is meant to show. The waypoint markers/content in these
    // tours tend to sit near the world origin, so aiming there on every move is a
    // reasonable default look direction without needing a per-waypoint "look at".
    // A stop at (or right above) the origin would aim the camera straight down at it:
    // then it looks level, ahead (+Z), instead.
    lookAtOrigin() {
        let camera = (<any>this.parentElement).camera;
        if (!camera || !('setTarget' in camera))
            return;
        let at = camera.position as Vector3;
        let level = Math.hypot(at.x, at.z) < 0.5 * Math.abs(at.y) || Math.hypot(at.x, at.z) < 0.01;
        camera.setTarget(level ? new Vector3(at.x, at.y, at.z + 1) : Vector3.Zero());
    }

    /** Flies to the next stop in order (after the last, the first; with `loop="false"`, stays and fires `waypoint-end`). */
    next() {
        if (!this.waypoints?.length) return;
        if (!this.loop && this.index >= this.waypoints.length - 1) return this.end(1);
        this.go((this.index + 1) % this.waypoints.length);
    }

    /** Flies to the previous stop in order (before the first, the last; with `loop="false"`, stays and fires `waypoint-end`). */
    previous() {
        if (!this.waypoints?.length) return;
        if (!this.loop && this.index <= 0) return this.end(-1);
        this.go((this.index - 1 + this.waypoints.length) % this.waypoints.length);
    }

    private end(direction: 1 | -1) {
        if (direction > 0) this.stepButtons?.showEnd();
        this.dispatchEvent(new CustomEvent("waypoint-end", { detail: { index: this.index, direction }, bubbles: true, composed: true }));
    }
}
