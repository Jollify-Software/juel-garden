import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Observer } from "@babylonjs/core/Misc/observable";
import { Scene } from "@babylonjs/core/scene";
import type { GardenRoom } from "../Components/Prefab/Room";

/** A room's walls on the ground, in the room's own coordinates: a ring of corners, or an ellipse or rectangle by its size. */
export interface Footprint {
    ring?: { x: number, z: number }[];
    width: number;
    depth: number;
    round: boolean;
}

/** Whether a point on the ground (in the room's own coordinates) is inside its walls. */
export function insideFootprint(shape: Footprint, x: number, z: number): boolean {
    if (shape.ring && shape.ring.length > 2) {
        let inside = false;
        for (let i = 0, j = shape.ring.length - 1; i < shape.ring.length; j = i++) {
            let a = shape.ring[i], b = shape.ring[j];
            if ((a.z > z) != (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x)
                inside = !inside;
        }
        return inside;
    }
    let across = x / (shape.width / 2), along = z / (shape.depth / 2);
    return shape.round ? across * across + along * along < 1 : Math.abs(across) < 1 && Math.abs(along) < 1;
}

/**
 * The name of the room a visitor walks into (`<garden-camera room-names>`, a room's name being its `label`), shown for
 * a few seconds at the top of the screen: from inside, bare walls don't say which room they are. A room inside another
 * is the one named; a room with no `label` is passed over. Hidden while another camera is active, so not in a headset.
 * See {@link "Components/Camera"!GardenCamera}.
 *
 * @category Camera Types
 */
export class CameraRoomNames {
    /** How long a name stays. */
    static readonly Seconds = 4;
    /** Out of a room for this long (ms) before walking back in names it again, so a doorway's edge doesn't repeat it. */
    static readonly Away = 1000;

    readonly element: HTMLDivElement;
    /** The page's own say (`visible`): false keeps it hidden whichever camera is active. */
    private wanted = true;
    /** The room last named, until it has been left for {@link CameraRoomNames.Away}. */
    private room: GardenRoom | null = null;
    private leftAt = 0;
    private until = 0;
    private observer: Observer<Scene>;

    constructor(host: HTMLElement, private camera: FreeCamera, private scene: Scene) {
        let line = this.element = document.createElement("div");
        line.className = "garden-room-name";
        line.setAttribute("role", "status");
        // White on a dark band, as the words on how to move are; big, to read from an armchair.
        line.style.cssText = `position:fixed;left:50%;top:72px;transform:translateX(-50%);max-width:calc(100% - 32px);box-sizing:border-box;
            padding:10px 24px;border-radius:999px;background:rgba(0,0,0,.65);color:#fff;font:600 28px/1.3 system-ui,sans-serif;text-align:center;
            pointer-events:none;user-select:none;-webkit-user-select:none;z-index:11;transition:opacity .4s;opacity:0;`;
        host.appendChild(line);
        this.observer = scene.onBeforeRenderObservable.add(() => this.frame());
    }

    /** Shows or hides it, for a page that has views of its own. */
    set visible(v: boolean) {
        this.wanted = v;
        this.show();
    }

    /** Names the room the visitor is in again, as if they had just walked in. */
    again() {
        this.room = null;
    }

    /** The labelled room the camera is in, the smallest when one is inside another. */
    roomHere(): GardenRoom | null {
        let at = this.camera.globalPosition, found: GardenRoom | null = null, size = Infinity;
        for (let el of Array.from(document.querySelectorAll<GardenRoom>("garden-room[label]"))) {
            if (!el.getAttribute("label")?.trim() || !el.mesh || el.mesh.getScene() != this.scene)
                continue;
            let shape = el.footprint;
            let p = Vector3.TransformCoordinates(at, Matrix.Invert(el.mesh.getWorldMatrix()));
            // From a little below its floor (a sunken step) to the top of its walls.
            if (shape.width * shape.depth < size && p.y > -0.5 && p.y < el.height && insideFootprint(shape, p.x, p.z)) {
                found = el;
                size = shape.width * shape.depth;
            }
        }
        return found;
    }

    private frame() {
        if (this.scene.activeCamera == this.camera) {
            let now = performance.now(), here = this.roomHere();
            if (here && here != this.room) {
                this.element.textContent = here.getAttribute("label").trim();
                this.until = now + CameraRoomNames.Seconds * 1000;
                this.room = here;
            }
            if (here)
                this.leftAt = now;
            else if (this.room && now - this.leftAt > CameraRoomNames.Away)
                this.room = null;
        }
        this.show();
    }

    private show() {
        let shown = this.wanted && this.scene.activeCamera == this.camera && performance.now() < this.until;
        let opacity = shown ? "1" : "0";
        if (this.element.style.opacity != opacity)
            this.element.style.opacity = opacity;
    }

    dispose() {
        this.scene.onBeforeRenderObservable.remove(this.observer);
        this.element.remove();
    }
}

/**
 * What closes this page, from its address: `?closable` (the app that opened the window says it may close it) closes the
 * window, `?closable=back` goes back to the page it was opened from, on the same site. Null without the flag: a scene
 * opened any other way has nowhere of its own to go. The same flag as Jetty's.
 */
export function closeFrom(win: Window = window): (() => void) | null {
    let flag = new URLSearchParams(win.location.search).get("closable");
    if (flag == null)
        return null;
    if (flag != "back")
        return () => win.close();
    let from = win.document.referrer;
    return from && new URL(from).origin == win.location.origin ? () => win.location.assign(from) : null;
}

/**
 * Start again and Close, at the top left of the screen (`<garden-camera visit-menu>`), for someone being shown round who
 * has lost their way or had enough. Start again goes back to where the visit began (a tour's first stop, with a
 * `<garden-waypoint>`); Close is there only when the page has somewhere to close to ({@link closeFrom}). They take the
 * press themselves, so the scene doesn't read it as a tap on the floor. Hidden while another camera is active.
 * With `<garden-camera go-to>`, Go to… beside them: a list of the scene's named places ({@link placesIn}).
 * See {@link "Components/Camera"!GardenCamera}.
 *
 * @category Camera Types
 */
export class CameraVisitMenu {
    readonly element: HTMLDivElement;
    /** The page's own say (`visible`): false keeps it hidden whichever camera is active. */
    private wanted = true;
    private observer: Observer<Scene>;

    /** The list of places, while it's open. */
    private list: HTMLDivElement | null = null;
    private opener: HTMLButtonElement;

    constructor(host: HTMLElement, startAgain: () => void, private camera: FreeCamera, private scene: Scene, private places: { all(): string[], go(index: number): void } | null = null) {
        let bar = this.element = document.createElement("div");
        bar.className = "garden-visit-menu";
        bar.style.cssText = `position:fixed;left:16px;top:16px;display:flex;gap:8px;z-index:12;`;
        this.add("Start again", "garden-start-again", startAgain);
        if (places) {
            this.opener = this.add("Go to…", "garden-go-to", () => this.list ? this.shut(true) : this.open());
            this.opener.setAttribute("aria-expanded", "false");
            this.opener.style.display = "none";
        }
        let close = closeFrom();
        if (close)
            this.add("Close", "garden-close", close);
        host.appendChild(bar);
        this.observer = scene.onBeforeRenderObservable.add(() => this.show());
    }

    /** Go to… is there once the scene has two places or more to choose between. */
    countPlaces() {
        if (this.opener)
            this.opener.style.display = this.places.all().length > 1 ? "" : "none";
    }

    private open() {
        let list = this.list = document.createElement("div");
        list.className = "garden-places";
        list.setAttribute("role", "group");
        list.setAttribute("aria-label", "Go to");
        list.style.cssText = `position:absolute;left:0;top:52px;width:max-content;min-width:200px;max-width:min(360px,calc(100vw - 32px));max-height:calc(100vh - 100px);
            overflow:auto;box-sizing:border-box;padding:6px;border-radius:14px;background:rgba(0,0,0,.82);border:2px solid rgba(255,255,255,.75);`;
        this.places.all().forEach((name, i) => {
            let item = document.createElement("button");
            item.type = "button";
            item.textContent = name;
            item.style.cssText = `display:block;width:100%;min-height:44px;padding:8px 14px;margin:0;border:0;border-radius:8px;background:none;color:#fff;
                font:16px/1.3 system-ui,sans-serif;text-align:left;cursor:pointer;touch-action:manipulation;`;
            item.addEventListener("pointerenter", () => item.style.background = "rgba(255,255,255,.18)");
            item.addEventListener("pointerleave", () => item.style.background = "none");
            item.addEventListener("click", () => { this.shut(false); this.places.go(i); });
            list.appendChild(item);
        });
        // A press or a scroll in the list is the list's own, not the scene's.
        for (let type of ["pointerdown", "wheel"])
            list.addEventListener(type, e => e.stopPropagation());
        this.element.appendChild(list);
        this.opener.setAttribute("aria-expanded", "true");
        window.addEventListener("pointerdown", this.away, true);
        window.addEventListener("keydown", this.escape, true);
        (list.firstElementChild as HTMLElement)?.focus();
    }

    /** Shuts the list; `back` puts the focus on its button, and going somewhere gives the keys back to the scene. */
    private shut(back: boolean) {
        if (!this.list) return;
        this.list.remove();
        this.list = null;
        this.opener.setAttribute("aria-expanded", "false");
        window.removeEventListener("pointerdown", this.away, true);
        window.removeEventListener("keydown", this.escape, true);
        if (back) this.opener.focus();
        else this.scene.getEngine().getRenderingCanvas()?.focus({ preventScroll: true });
    }
    private away = (e: Event) => {
        if (!this.element.contains(e.target as Node)) this.shut(false);
    };
    /** Escape shuts the list and nothing else (in a presentation it would leave the page as well). */
    private escape = (e: KeyboardEvent) => {
        if (e.key != "Escape") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.shut(true);
    };

    private add(words: string, name: string, press: () => void): HTMLButtonElement {
        let button = document.createElement("button");
        button.type = "button";
        button.className = name;
        button.textContent = words;
        // White on dark, as the Jump button, and tall enough for a stiff finger.
        button.style.cssText = `min-height:44px;padding:0 18px;margin:0;border-radius:22px;background:rgba(0,0,0,.55);border:2px solid rgba(255,255,255,.75);
            color:#fff;font:600 16px/1 system-ui,sans-serif;touch-action:manipulation;user-select:none;-webkit-user-select:none;
            -webkit-tap-highlight-color:transparent;cursor:pointer;`;
        // Keeps the focus where it was, so the arrows still go to the scene.
        button.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); });
        button.addEventListener("click", press);
        this.element.appendChild(button);
        return button;
    }

    /** Shows or hides it, for a page that has views of its own. */
    set visible(v: boolean) {
        this.wanted = v;
        this.show();
    }

    private show() {
        let display = this.wanted && this.scene.activeCamera == this.camera ? "flex" : "none";
        if (display == "none" && this.list)
            this.shut(false);
        if (this.element.style.display != display)
            this.element.style.display = display;
    }

    dispose() {
        this.shut(false);
        this.scene.onBeforeRenderObservable.remove(this.observer);
        this.element.remove();
    }
}
