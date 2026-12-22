import { CSG } from "@babylonjs/core/Meshes/csg";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { customElement, property } from "lit/decorators.js";
import { Vector3Convert } from "../../Converters/Vector3Convert";
import { GardenElement } from "../../GardenElement";
import { GardenMesh } from "../../GardenMesh";
import { GardenRoom } from "./Room";
import { Modifier } from "../../Modifiers/Modifier";

/**
 * Cuts a doorway-shaped hole into one or more other meshes via CSG, wherever
 * a hand-placed opening is needed (e.g. a rotated or curved join that
 * `<garden-structure>`'s automatic bounding-box detection can't handle --
 * see {@link "Components/Prefab/Structure"!GardenStructure}).
 *
 * Attributes: `window` (a window, not a door: see {@link window}), `between` (selector of the mesh(es) to cut into, see
 * {@link "Utils/resolveElements"!resolveElements}), `type` (`"square"`, the only type today; any
 * other value warns and cuts nothing),
 * `width`, `height` (default room wall height minus 1), `depth` (default
 * double wall thickness), `position`, `rotation` (degrees: the hole through a wall that stands at an angle).
 *
 * @example
 * ```html
 * <garden-opening between="#r1 #r2" position="0 1 -4" width="2" height="2" depth="0.4"></garden-opening>
 * ```
 *
 * @category Components - Prefabs
 */
@customElement("garden-opening")
export class GardenDoorway extends GardenMesh {
    /**
     * How far the cutter's base is dropped below its `position`, so it clears a
     * room floor (a ~0.2-thick slab whose top is at y = 0) entirely rather than
     * slicing through it at floor level. A cut that stops at or just above the
     * floor top leaves the box's bottom cap (wall material) sitting at floor
     * level, and it shows as a white strip along the threshold wherever the
     * floor -- round, in a rotunda -- doesn't quite reach the doorway jamb.
     * Dropping the whole cap below the slab hides it; the doorway just needs a
     * modest `depth` so only a thin sill's worth of floor goes with it.
     */
    static readonly SILL_DROP = 0.25;

    @property() type: string;
    @property() between: string;
    /**
     * Currently has no effect. It once raised the cutter (0.2 instead of 0.01)
     * to leave a step at the threshold, but commit 4f7f43b replaced that with
     * the fixed offset now in {@link updated}, and nothing has read it since.
     */
    @property({ type: Boolean }) step: boolean;
    /**
     * A window (a hole with a sill), not a way through: a `<garden-structure doorways="except-drawn">`
     * doesn't count it as the drawn door between the rooms it names, so their shared wall keeps its
     * automatic doorway. The cut itself is the same.
     */
    @property({ type: Boolean }) window: boolean;
    @property({ type: Number }) width: number;
    @property({ type: Number }) height: number;
    @property({ type: Number }) depth: number;

    @property({ converter: Vector3Convert.fromString }) position: Vector3;

    constructor() {
        super();
        this.step = false;
        this.window = false;
        this.type = "square";
        this.width = 3;
        this.height = GardenRoom.WallHeight - 1;
        this.depth = GardenRoom.WallThickness * 2;
    }

    async updated() {
        if (!this.between)
            return;

        this.beginBuild();
        try {
            let scene = this.getScene();

            switch (this.type) {
                case "square":
                    this.mesh = MeshBuilder.CreateBox("opening", {
                        width: this.width,
                        // Taller by SILL_DROP; the shift below moves only the base
                        // down (clear of the floor), the visible opening is unchanged.
                        height: this.height + GardenDoorway.SILL_DROP,
                        depth: this.depth
                    }, scene);
                    break;

                default:
                    console.warn(`<garden-opening> has unrecognized type "${this.type}"; nothing is cut.`);
                    return;
            }
            if (this.position) {
                this.mesh.position = this.position.add(
                    new Vector3(0, 0.5 - GardenDoorway.SILL_DROP / 2, 0)
                );
            }

            let { rotation } = Modifier.transformOf(this);
            if (rotation)
                this.mesh.rotation = rotation;

            this.mesh.isVisible = false;
            let thisCsg = CSG.FromMesh(this.mesh);

            // `between` may reference elements later in the document (e.g. a room cut
            // against stairs that haven't been parsed yet), so wait for the document to
            // finish before resolving it.
            if (document.readyState === 'loading') {
                await new Promise<void>(resolve =>
                    document.addEventListener('DOMContentLoaded', () => resolve(), { once: true })
                );
            }

            let targets = await GardenElement.resolveReady<GardenMesh>(this.between);

            for (let el of targets) {
                let thatCsg = CSG.FromMesh(el.mesh);
                let mat = el.getMaterial();
                el.setMesh(
                    thatCsg.subtract(thisCsg).toMesh(el.id, mat, scene, true)
                );
                // CSG.subtract().toMesh() doesn't reliably keep each submesh pointing
                // at the material it started on (see GardenRoom.fixMaterialIndices) --
                // without this the freshly cut doorway reveal can come out wearing the
                // floor's material. GardenStructure does the same after its own cuts.
                if (el instanceof GardenRoom)
                    el.fixMaterialIndices();
            }
        } finally {
            this.endBuild();
        }
    }
}