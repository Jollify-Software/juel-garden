import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MorphTarget } from "@babylonjs/core/Morph/morphTarget";
import { MorphTargetManager } from "@babylonjs/core/Morph/morphTargetManager";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { customElement, property } from "lit/decorators.js";
import { GardenElement } from "../GardenElement";
import { GardenMesh } from "../GardenMesh";
import { resolveElements } from "../Utils/resolveElements";

/**
 * A morph target on its parent mesh (Babylon's `MorphTarget`): a second shape for the same
 * vertices, blended in by `influence` (0, the mesh as built, to 1, the new shape; live, and a
 * `<garden-animation morph="name" property="influence">` animates it). A balloon blowing up,
 * a squash and stretch, a face pulling an expression, a blob that wobbles.
 *
 * The shape, from any of these (together, in this order):
 * - `from="#id"` -- another element's mesh, with the same vertices (a copy made in an editor,
 *   or a `<garden-sphere visible="false">` built with the same `segments`).
 * - `inflate` -- each vertex moved out along its normal by that many metres (negative: in).
 * - `jitter` -- a random amount added to every coordinate: `"0.4"` between 0 and 0.4,
 *   `"-0.2 0.2"` between those; `seed` (a number) makes it the same every time.
 *
 * `name` (default `morph` and its index) names it for `<garden-animation morph>`. Normals are
 * worked out for the new shape, so the light falls on it as it should. Several `<garden-morph>`
 * children make several targets, blended together.
 *
 * @example
 * ```html
 * <garden-sphere diameter="2" segments="16">
 *   <garden-morph name="lumpy" jitter="0.4" seed="1" influence="0.25"></garden-morph>
 *   <garden-animation event="load" morph="lumpy" property="influence" type="float"
 *       from="0" to="120" loop="true" speed="60" easing="sine" keyframes="0 0, 60 1, 120 0"></garden-animation>
 * </garden-sphere>
 * ```
 *
 * @category Components
 */
@customElement("garden-morph")
export class GardenMorph extends GardenElement {
    @property() name: string;
    @property({ type: Number }) influence: number;

    /** The Babylon morph target, once made. */
    target: MorphTarget = null;
    private mesh: Mesh = null;
    private shapeKey = "";

    /** `influence` alone changes the target in place; a new shape is made again. */
    protected get handlesChanges() {
        return true;
    }

    async updated() {
        this.beginBuild();
        try {
            await GardenElement.whenDocumentReady();
            let parent = this.parentElement as GardenMesh;
            if (!parent || !("mesh" in parent)) {
                console.warn("<garden-morph> belongs inside a mesh element.");
                return;
            }
            await parent.whenReady;
            if (parent.mesh)
                await this.applyTo(parent.mesh);
        } finally {
            this.endBuild();
        }
    }

    /**
     * Makes (or updates) the target on `mesh`: its parent calls this again when it builds a new
     * mesh, so the shape follows a rebuild.
     */
    async applyTo(mesh: Mesh) {
        let key = [this.getAttribute("from"), this.getAttribute("inflate"), this.getAttribute("jitter"), this.getAttribute("seed"), this.name].join("|");
        if (this.target && this.mesh == mesh && key == this.shapeKey && !mesh.isDisposed()) {
            this.target.influence = this.influenceValue;
            return;
        }
        this.removeTarget();
        let base = mesh.getVerticesData(VertexBuffer.PositionKind);
        if (!base)
            return;
        let positions = Float32Array.from(base);

        let fromSel = this.getAttribute("from");
        if (fromSel) {
            let fromEl = resolveElements<GardenMesh>(fromSel)[0];
            await fromEl?.whenReady;
            let other = fromEl?.mesh?.getVerticesData(VertexBuffer.PositionKind);
            if (!other || other.length != positions.length)
                console.warn(`<garden-morph from="${fromSel}">: ${other ? "a different number of vertices" : "no mesh there"}.`);
            else
                positions.set(other);
        }
        let inflate = Number(this.getAttribute("inflate"));
        if (this.hasAttribute("inflate") && inflate) {
            let normals = mesh.getVerticesData(VertexBuffer.NormalKind);
            if (normals)
                for (let i = 0; i < positions.length; i++)
                    positions[i] += normals[i] * inflate;
        }
        let jitter = (this.getAttribute("jitter") ?? "").trim().split(/\s+/).filter(w => w).map(Number);
        if (jitter.length && jitter.every(Number.isFinite)) {
            let [lo, hi] = jitter.length > 1 ? jitter : [0, jitter[0]];
            let random = this.hasAttribute("seed") ? GardenMorph.seeded(Number(this.getAttribute("seed"))) : Math.random;
            for (let i = 0; i < positions.length; i++)
                positions[i] += lo + (hi - lo) * random();
        }

        let indices = mesh.getIndices();
        let normals: number[] = [];
        VertexData.ComputeNormals(positions, indices, normals);
        let manager = mesh.morphTargetManager ?? (mesh.morphTargetManager = new MorphTargetManager(mesh.getScene()));
        let name = this.name?.trim() || "morph" + manager.numTargets;
        let target = new MorphTarget(name, this.influenceValue, mesh.getScene());
        target.setPositions(positions);
        target.setNormals(normals);
        manager.addTarget(target);
        this.target = target;
        this.mesh = mesh;
        this.shapeKey = key;
    }

    private get influenceValue(): number {
        return Number.isFinite(this.influence) ? this.influence : 0;
    }

    /** Mulberry32: the same numbers for the same seed. */
    static seeded(seed: number): () => number {
        let a = seed | 0;
        return () => {
            a |= 0; a = a + 0x6D2B79F5 | 0;
            let t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    private removeTarget() {
        if (this.target && this.mesh && !this.mesh.isDisposed())
            this.mesh.morphTargetManager?.removeTarget(this.target);
        this.target = null;
        this.mesh = null;
    }

    protected dispose() {
        this.removeTarget();
        super.dispose();
    }
}
