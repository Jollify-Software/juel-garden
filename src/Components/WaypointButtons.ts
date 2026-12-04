import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";

/** What the buttons drive: a {@link "Components/Waypoint"!GardenWaypoint}. */
export interface WaypointStepper {
    next(): void;
    previous(): void;
    /** Back to the current stop's view (after a drag turned it away). */
    back(): void;
    /** Whether a drag has turned the view away from the current stop's `look-at`. */
    turnedAway(): boolean;
    /** The words on the turn-back button. */
    readonly backLabel: string;
    readonly index: number;
    readonly loop: boolean;
    readonly stopCount: number;
}

/**
 * Big on-screen Previous and Next buttons (`<garden-waypoint buttons>`), as a slide deck's ‹ ›, for a
 * show watched on a tablet or phone with no keys. They sit at the middle of the left and right edges,
 * white on a dark disc so they read on a pale wall and against the sky. Each takes its own press, so the
 * scene doesn't read it as a tap on a stop or the start of a look. With `loop="false"`, Previous on the
 * first stop and Next on the last are shown faded (and say so to a screen reader), and Next there shows
 * "The end" for a moment. When a drag has turned the view away from the stop's `look-at`, a third button at the
 * bottom middle, "Back to the card" (`back-label`), turns it back. Hidden while another camera is active,
 * which is how they go away in a headset.
 *
 * @category Components
 */
export class WaypointButtons {
    readonly previous: HTMLButtonElement;
    readonly next: HTMLButtonElement;
    /** "Back to the card": shown while the view has turned away from the stop's `look-at`. */
    readonly back: HTMLButtonElement;
    /** "The end", shown for a moment after Next on the last stop. */
    readonly note: HTMLDivElement;
    private observer: Observer<Scene>;
    private noteTimer: ReturnType<typeof setTimeout> | undefined;

    constructor(host: HTMLElement, private stepper: WaypointStepper, private camera: Camera, private scene: Scene) {
        this.previous = this.button(host, "previous", "Previous", "left:16px", "M15 5l-7 7 7 7", () => stepper.previous());
        this.next = this.button(host, "next", "Next", "right:16px", "M9 5l7 7-7 7", () => stepper.next());
        this.back = this.button(host, "back", stepper.backLabel, "left:50%", "", () => stepper.back());
        // A pill with words at the bottom middle, not a disc at the side.
        Object.assign(this.back.style, { top: "auto", bottom: "24px", transform: "translateX(-50%)", width: "auto", height: "48px",
            padding: "0 20px", borderRadius: "24px", font: "600 18px/1 system-ui,sans-serif", display: "none" });
        this.back.textContent = stepper.backLabel;
        let note = this.note = document.createElement("div");
        note.className = "garden-waypoint-end";
        note.setAttribute("role", "status");
        note.style.cssText = `position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);padding:12px 24px;border-radius:12px;
            background:rgba(0,0,0,.6);color:#fff;font:600 24px/1.3 system-ui,sans-serif;z-index:12;pointer-events:none;display:none;`;
        host.appendChild(note);
        this.update();
        this.observer = scene.onBeforeRenderObservable.add(() => this.show());
    }

    private button(host: HTMLElement, name: string, label: string, side: string, path: string, act: () => void) {
        let button = document.createElement("button");
        button.type = "button";
        button.className = `garden-waypoint-${name}`;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.style.cssText = `position:fixed;${side};top:50%;transform:translateY(-50%);width:64px;height:64px;padding:0;margin:0;
            border-radius:50%;background:rgba(0,0,0,.4);border:2px solid rgba(255,255,255,.75);color:#fff;touch-action:none;z-index:12;
            user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;cursor:pointer;display:flex;
            align-items:center;justify-content:center;`;
        button.innerHTML = `<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2.5"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
        button.addEventListener("pointerdown", e => {
            e.preventDefault(); // keeps the focus where it was, so the clicker's keys still go to the scene
            e.stopPropagation();
            act();
        });
        // A keyboard press on the button, or a screen reader's: pointers have already acted, on the way down.
        button.addEventListener("click", e => { if (e.detail == 0) act(); });
        host.appendChild(button);
        return button;
    }

    /** Fades the button at an end of an order that has ends; call after each move. */
    update() {
        const s = this.stepper;
        const ends = !s.loop && s.stopCount > 0;
        for (const [button, atEnd] of [[this.previous, ends && s.index <= 0], [this.next, ends && s.index >= s.stopCount - 1]] as const) {
            button.style.opacity = atEnd ? "0.35" : "1";
            button.setAttribute("aria-disabled", String(atEnd));
        }
    }

    /** Says "The end" for a moment. */
    showEnd() {
        this.note.textContent = "The end";
        this.note.style.display = "block";
        clearTimeout(this.noteTimer);
        this.noteTimer = setTimeout(() => this.note.style.display = "none", 2000);
    }

    private show() {
        let ours = this.scene.activeCamera == this.camera;
        let display = ours ? "flex" : "none";
        for (const b of [this.previous, this.next])
            if (b.style.display != display) b.style.display = display;
        let back = ours && this.stepper.turnedAway() ? "flex" : "none";
        if (this.back.style.display != back) this.back.style.display = back;
    }

    dispose() {
        clearTimeout(this.noteTimer);
        this.scene.onBeforeRenderObservable.remove(this.observer);
        this.previous.remove();
        this.next.remove();
        this.back.remove();
        this.note.remove();
    }
}
