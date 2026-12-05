import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { customElement } from "lit/decorators.js";
import { GardenMesh } from "../GardenMesh";

/**
 * A cylinder (or, with a low `tessellation`, a prism -- see {@link "Components/Prefab/Column"!GardenColumn}
 * and the roof cone in {@link "Components/Prefab/House"!GardenHouse}), via Babylon's `MeshBuilder.CreateCylinder`.
 *
 * Attributes: `diameter`, `height`, `tessellation`, `diameter-top` and `diameter-bottom`
 * (a cone, or a cut-off one, with `diameter-top="0"`) (plus the common
 * {@link GardenMesh} set).
 *
 * @example
 * ```html
 * <garden-cylinder diameter="1" height="1.5" position="1 0.75 -3" colour="#FFC65D"></garden-cylinder>
 * ```
 *
 * @category Components
 */
@customElement("garden-cylinder")
export class GardenCylinder extends GardenMesh {
    updated() {
        let scene = this.getScene();
        let options = this.buildOptions();
        this.setMesh(
            MeshBuilder.CreateCylinder(this.id ?? "cylinder", options, scene)
        );
        super.updated();
    }
}