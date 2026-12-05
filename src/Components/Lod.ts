import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { customElement } from "lit/decorators.js";
import { GardenElement } from "../GardenElement";
import { GardenMesh } from "../GardenMesh";

/**
 * A level of detail for its parent mesh: from `distance` metres away (from the camera) the
 * parent is drawn as the mesh element inside this one instead, a plainer one with fewer
 * triangles; an empty `<garden-lod>` draws nothing from its distance on. Babylon's
 * `addLODLevel`. Copies of the parent (`grid` with `grid-instances`, or `<garden-replicate>`)
 * each pick their own level.
 *
 * The mesh inside is drawn only as the level (in the parent's place, with the parent's
 * transform); its own `position` doesn't count. `distance` changes at once. With
 * `coverage` on the parent mesh, `distance` is instead how much of the screen the mesh
 * covers (0 to 1: e.g. `0.1` from a tenth of the screen down), Babylon's `useLODScreenCoverage`.
 *
 * @example
 * ```html
 * <garden-torus-knot radial-segments="128" tubular-segments="64">
 *   <garden-lod distance="15"><garden-torus-knot radial-segments="32" tubular-segments="16"></garden-torus-knot></garden-lod>
 *   <garden-lod distance="45"><garden-torus-knot radial-segments="16" tubular-segments="8"></garden-torus-knot></garden-lod>
 *   <garden-lod distance="55"></garden-lod>
 * </garden-torus-knot>
 * ```
 *
 * @category Components
 */
@customElement("garden-lod")
export class GardenLod extends GardenElement {
    /** The level's mesh (null for an empty one) and the parent mesh it is a level of. */
    level: Mesh = null;
    private master: Mesh = null;

    protected get handlesChanges() {
        return true;
    }

    async updated() {
        this.beginBuild();
        try {
            await GardenElement.whenDocumentReady();
            let parent = this.parentElement as GardenMesh;
            if (!parent || !("mesh" in parent)) {
                console.warn("<garden-lod> belongs inside a mesh element.");
                return;
            }
            await parent.whenReady;
            if (parent.mesh)
                await this.applyTo(parent.mesh as Mesh);
        } finally {
            this.endBuild();
        }
    }

    /** Adds (or moves) this level on `master`; its parent calls this again for a new mesh. */
    async applyTo(master: Mesh) {
        let levelEl = Array.from(this.children).find(c => typeof (c as any).setMesh == "function") as GardenMesh;
        if (levelEl)
            await levelEl.whenReady;
        this.removeLevel();
        let level = (levelEl?.mesh as Mesh) ?? null;
        let distance = Number(this.getAttribute("distance"));
        if (!this.hasAttribute("distance") || !Number.isFinite(distance)) {
            console.warn(`<garden-lod distance="${this.getAttribute("distance") ?? ""}">: a distance, in metres (or a share of the screen with coverage).`);
            return;
        }
        master.useLODScreenCoverage = (master as any).element?.hasAttribute?.("coverage") ?? false;
        master.addLODLevel(distance, level);
        this.level = level;
        this.master = master;
    }

    private removeLevel() {
        if (this.master && !this.master.isDisposed()) {
            let entry = this.master.getLODLevels().find(l => l.mesh === this.level);
            if (entry)
                this.master.removeLODLevel(this.level);
        }
        // A disposed parent (rebuilt) keeps its claim on the level: Babylon would refuse it
        // to the new mesh as "a LOD level twice".
        if (this.level && (<any>this.level)._masterMesh?.isDisposed?.() !== false)
            (<any>this.level)._masterMesh = null;
        this.master = null;
        this.level = null;
    }

    protected dispose() {
        this.removeLevel();
        super.dispose();
    }
}
