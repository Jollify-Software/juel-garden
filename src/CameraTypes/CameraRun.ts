import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";

/**
 * Hold Shift to go faster (`<garden-camera run>`): a big site is slow to cross at a walk. The camera's `speed` is that
 * many times what it was for as long as Shift is down, so it still collides, falls and climbs as it does at a walk.
 * See {@link "Components/Camera"!GardenCamera}.
 *
 * @category Camera Types
 */
export class CameraRun {
    /** How many times faster, when `run` doesn't say. */
    static readonly Times = 3;

    /** The speed at a walk while Shift is down; null when it isn't. */
    private walk: number | null = null;

    /** Any key says whether Shift is down with it, so one let go outside the page isn't held for ever. */
    private onKey = (e: KeyboardEvent) => this.hold(e.shiftKey);
    private onBlur = () => this.hold(false);

    constructor(private camera: FreeCamera, private times: number = CameraRun.Times) {
        window.addEventListener("keydown", this.onKey);
        window.addEventListener("keyup", this.onKey);
        window.addEventListener("blur", this.onBlur);
    }

    private hold(down: boolean) {
        if (down == (this.walk != null))
            return;
        if (down) {
            this.walk = this.camera.speed;
            this.camera.speed = this.walk * this.times;
        } else {
            this.camera.speed = this.walk;
            this.walk = null;
        }
    }

    dispose() {
        this.hold(false);
        window.removeEventListener("keydown", this.onKey);
        window.removeEventListener("keyup", this.onKey);
        window.removeEventListener("blur", this.onBlur);
    }
}
