import { CreateCapsule } from "@babylonjs/core/Meshes/Builders/capsuleBuilder";
import { customElement } from "lit/decorators.js";
import { GardenMesh } from "../GardenMesh";

/**
 * A capsule (a cylinder with rounded ends), upright, via Babylon's `CreateCapsule`: a stand-in
 * character, a pill, a rounded post.
 *
 * Attributes: `height` (end to end, default 2), `radius` (default 0.25), `tessellation`
 * (round it, default 16), `subdivisions` (along it, default 2), `cap-subdivisions` (each end's,
 * default 6), plus the common {@link GardenMesh} set. With `physics` its shape is a capsule.
 *
 * @example
 * ```html
 * <garden-capsule height="1.8" radius="0.6" position="3 0.9 -8" walk walk-jump="1.5"></garden-capsule>
 * ```
 *
 * @category Components
 */
@customElement("garden-capsule")
export class GardenCapsule extends GardenMesh {
    updated() {
        let num = (name: string) => {
            let v = Number(this.getAttribute(name));
            return this.hasAttribute(name) && Number.isFinite(v) ? v : undefined;
        };
        let options: any = {
            height: num("height"), radius: num("radius"), tessellation: num("tessellation"),
            subdivisions: num("subdivisions"), capSubdivisions: num("cap-subdivisions"),
        };
        for (let key in options)
            if (options[key] === undefined) delete options[key];
        this.setMesh(CreateCapsule(this.id || "capsule", options, this.getScene()) as any);
        super.updated();
    }
}
