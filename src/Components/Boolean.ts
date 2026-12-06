import { Material } from "@babylonjs/core/Materials/material";
import { MultiMaterial } from "@babylonjs/core/Materials/multiMaterial";
import { CSG } from "@babylonjs/core/Meshes/csg";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { customElement, property } from "lit/decorators.js";
import { GardenElement } from "../GardenElement";
import { GardenMesh } from "../GardenMesh";

/**
 * A CSG (constructive solid geometry) operation between this element's parent
 * mesh and other meshes by id -- `subtract`/`subtractTo`/`intersect`, via
 * Babylon's `CSG`.
 *
 * Attributes: `subtract` (ids of meshes to cut out of the parent, space-separated, taken in
 * turn: `subtract="slot1 slot2 slot3"`; the result is this element's own mesh), `subtractto` (id
 * of a mesh to subtract *this* element's parent from, mutating that other element instead),
 * `intersect` (ids of meshes to intersect the parent with, in turn). The result stands where the
 * parent does, moved from there by this element's own `position` and turned by its `rotation`;
 * its `scale` multiplies the parent's. The operands stay as they are (hide them with
 * `visible="false"`).
 *
 * `keep-materials`: each face keeps the material of the mesh it came from (a `MultiMaterial`):
 * the parent's, then each operand's, in order, unless `<garden-material slot="0">`,
 * `slot="1"`... children of this element give them; otherwise a plain `<garden-material>` child
 * dresses the whole result.
 *
 * The operands may appear anywhere in the document (before or after this element): the
 * operation waits for the document to finish parsing and for every mesh to be built. An id that
 * names no mesh logs a warning. `whenReady` waits for the result.
 *
 * @example
 * ```html
 * <garden-cylinder id="drum" height="10" diameter="11" visible="false">
 *   <garden-boolean subtract="slot1 slot2" position="0 -5 0" scale="1 0.8 1"></garden-boolean>
 * </garden-cylinder>
 * <garden-box id="box" size="4">
 *   <garden-boolean subtract="ball" keep-materials position="-12 0 0">
 *     <garden-material slot="0" colour="#663399"></garden-material>
 *     <garden-material slot="1" colour="#33cc33"></garden-material>
 *   </garden-boolean>
 * </garden-box>
 * ```
 *
 * @category Components
 */
@customElement("garden-boolean")
export class GardenBoolean extends GardenMesh {
    @property() subtract: string;
    @property() subtractTo: string;
    @property() intersect: string;

    async updated() {
        this.beginBuild();
        try {
            await new Promise(resolve => setTimeout(resolve));
            await GardenElement.whenDocumentReady();
            let parent = this.parentElement as GardenMesh;
            if (!parent || !("mesh" in parent))
                return;
            let ids = (this.subtract || this.subtractTo || this.intersect || "").trim().split(/\s+/).filter(w => w).map(w => w.replace(/^#/, ""));
            let operands: GardenMesh[] = [];
            for (let id of ids) {
                let other = document.getElementById(id) as GardenMesh;
                if (other && !other.mesh)
                    await other.whenReady;
                if (!other?.mesh) {
                    console.warn(`garden-boolean: no mesh with id "${id}"`);
                    return;
                }
                operands.push(other);
            }
            if (!operands.length)
                return;
            await parent.whenReady;
            let scene = this.getScene();
            let keep = this.hasAttribute("keep-materials") && this.getAttribute("keep-materials") != "false";

            if (this.subtractTo) {
                let other = operands[0];
                let result = CSG.FromMesh(other.mesh).subtract(CSG.FromMesh(parent.mesh));
                other.setMesh(result.toMesh(other.id || "csg", keep ? await this.materials([other.mesh, parent.mesh]) : null, scene, keep));
                return;
            }
            let csg = CSG.FromMesh(parent.mesh);
            for (let other of operands)
                csg = this.subtract ? csg.subtract(CSG.FromMesh(other.mesh)) : csg.intersect(CSG.FromMesh(other.mesh));
            let material = keep ? await this.materials([parent.mesh, ...operands.map(o => o.mesh)]) : null;
            let result = csg.toMesh(this.id || "csg", material, scene, keep);
            // The cut stands where the parent did; this element's own position and rotation
            // move it from there and its scale multiplies the parent's.
            let at = result.position.clone(), turn = result.rotation.clone(), size = result.scaling.clone();
            this.setMesh(result);
            result.position = this.position ? at.add(this.position) : at;
            result.rotation = this.rotation ? turn.add(this.rotation) : turn;
            result.scaling = this.scale ? size.multiply(this.scale) : size;
        } finally {
            this.endBuild();
        }
    }

    /** `keep-materials`: slot-tagged children, else each source mesh's own, as one MultiMaterial. */
    private async materials(sources: Mesh[]): Promise<MultiMaterial> {
        let slots = Array.from(this.querySelectorAll(":scope > garden-material[slot]")) as any[];
        await Promise.all(slots.map(el => el.whenReady));
        let multi = new MultiMaterial(this.id || "csg-materials", this.getScene());
        sources.forEach((mesh, n) => {
            let slotted = slots.find(el => Number(el.getAttribute("slot")) == n)?.material as Material;
            multi.subMaterials.push(slotted ?? mesh.material);
        });
        return multi;
    }
}
