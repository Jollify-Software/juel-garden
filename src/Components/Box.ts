import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { customElement, property } from "lit/decorators.js";
import { GardenMesh } from "../GardenMesh";
import { WallFit } from "../Utils/Mesh/wallFit";

/**
 * A rectangular prism, via Babylon's `MeshBuilder.CreateBox`.
 *
 * Attributes: `width`, `height`, `depth` (plus everything {@link GardenMesh}
 * already provides -- `position`, `rotation`, `colour`, `texture`, ...). `wall`: the box is a
 * straight wall, so a `<garden-texture fit>` picture lies as on a wall ({@link wallFit}): once on
 * each of its two broad faces, centred, upright and at its own shape, with its ends and top plain.
 * Without it a fitted picture is fitted to every face.
 *
 * @example
 * ```html
 * <garden-box width="2" height="1" depth="1" position="0 0.5 0" colour="#4CC3D9"></garden-box>
 * ```
 *
 * @category Components
 */
@customElement("garden-box")
export class GardenBox extends GardenMesh {
    @property({ type: Boolean }) wall: boolean;

    /**
     * With `wall`: a straight wall along the box's longer side ({@link WallFit}), its broad faces the two
     * the picture shows on. Null without it.
     */
    get wallFit(): WallFit | null {
        if (!this.hasAttribute("wall") || this.getAttribute("wall") == "false")
            return null;
        let options: any = this.buildOptions();
        let w = options.width ?? options.size ?? 1, h = options.height ?? options.size ?? 1, d = options.depth ?? options.size ?? 1;
        let points = w >= d ? [new Vector3(-w / 2, 0, 0), new Vector3(w / 2, 0, 0)] : [new Vector3(0, 0, -d / 2), new Vector3(0, 0, d / 2)];
        return { faces: [{ points, closed: false }], bottom: -h / 2, top: h / 2, thickness: Math.min(w, d) };
    }

    updated() {
        let scene = this.getScene();
        let options = this.buildOptions();
        this.setMesh(
            MeshBuilder.CreateBox("box", options, scene)
        );
        super.updated();
    }
}