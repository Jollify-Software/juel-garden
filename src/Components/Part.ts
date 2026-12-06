import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Quaternion } from "@babylonjs/core/Maths/math.vector";
import { customElement, property } from "lit/decorators.js";
import { GardenElement } from "../GardenElement";
import { GardenMesh } from "../GardenMesh";
import { Vector3Convert } from "../Converters/Vector3Convert";
import { GardenMaterial } from "./Material";
import { GardenTexture } from "./Texture";

/**
 * One named part of a loaded model, as an element of its own: inside a `<garden-mesh-model>`,
 * `<garden-part name="Door">` stands for the model's part of that name (exactly, else in any
 * case), once it has loaded. A level made in Blender becomes a game level without taking it
 * apart: its floors static, its crates pushable, its door on a hinge.
 *
 * What it takes, for that part only:
 * - The physics attributes of any mesh (`physics`, `physics-shape`, `mass`, `friction`,
 *   `restitution`, groups, damping...; see {@link GardenMesh}): the part gets a body of its own,
 *   so `<garden-joint between="#frame #door">` joins two parts, and raycasts and collisions
 *   name the part's element. Leave `physics` off the model itself.
 * - `position`, `rotation` (degrees) and `scale`: the part's own, in its parent's space, as
 *   given (nothing of the model's attributes is added).
 * - `<garden-texture>` children go onto the part's own material (a glTF's PBR material too), each
 *   in its `type` slot: `<garden-texture type="lightmap" src="lightmap.jpg" uv-set="1" shadow>`
 *   adds a baked lightmap without replacing the material.
 * - `visible="false"`, `edges`, `visibility`, `layer-mask`, `rendering-group`, as on any mesh.
 *
 * Removing it takes the body away (and puts the part back as it was moved), never the part:
 * the part is the model's.
 *
 * @example
 * ```html
 * <garden-mesh-model src="level.glb">
 *   <garden-part name="Floor" physics="static" physics-shape="mesh">
 *     <garden-texture type="lightmap" src="lightmap.jpg" uv-set="1" level="1.6" shadow invert-y="false"></garden-texture>
 *   </garden-part>
 *   <garden-part name="Crate" physics mass="0.1" physics-shape="box"></garden-part>
 * </garden-mesh-model>
 * ```
 *
 * @category Components
 */
@customElement("garden-part")
export class GardenPart extends GardenMesh {
    /** The part's name in the model. */
    @property() name: string;

    /** How the part was before this element moved it, to put it back when the element goes. */
    private original: { position: any, rotation: any, quaternion: any, scaling: any } = null;
    /** The model the part belongs to (still known once this element has been removed). */
    private model: GardenElement = null;

    async updated() {
        this.beginBuild();
        try {
            await GardenElement.whenDocumentReady();
            let model = this.closest("garden-mesh-model") as any;
            if (!model) {
                console.warn("<garden-part> belongs inside a <garden-mesh-model>.");
                return;
            }
            this.model = model;
            await model.whenReady;
            await model.loaded;
            let part = model.getPart?.(this.name) as Mesh;
            if (!part) {
                console.warn(`<garden-part>: the model has no part named "${this.name}".`);
                return;
            }
            if (this.mesh && this.mesh != part)
                this.release();
            this.mesh = part;
            (<any>part).element = this;
            this.placePart(part);
            this.dressPart(part);
            this.applyMeshAttributes(part);
            if (this.hasAttribute("physics"))
                await this.attachPhysics(part);
        } finally {
            this.endBuild();
        }
    }

    /** `position`, `rotation` and `scale` onto the part, keeping how it was to put back later. */
    private placePart(part: Mesh) {
        this.original ??= {
            position: part.position.clone(), rotation: part.rotation.clone(),
            quaternion: part.rotationQuaternion?.clone() ?? null, scaling: part.scaling.clone(),
        };
        let position = Vector3Convert.fromString(this.getAttribute("position"));
        let rotation = this.hasAttribute("rotation") ? Vector3Convert.rotationString(this.getAttribute("rotation")) : null;
        let scale = Vector3Convert.fromString(this.getAttribute("scale"));
        if (position) part.position.copyFrom(position);
        if (rotation) {
            if (part.rotationQuaternion) part.rotationQuaternion = Quaternion.FromEulerVector(rotation);
            else part.rotation.copyFrom(rotation);
        }
        if (scale) part.scaling.copyFrom(scale);
        part.computeWorldMatrix(true);
    }

    /** `<garden-texture>` children onto the part's own material. */
    private dressPart(part: Mesh) {
        let material = part.material as any;
        if (!material)
            return;
        for (let textureEl of Array.from(this.querySelectorAll(":scope > garden-texture")) as GardenTexture[])
            if (textureEl.texture)
                GardenMaterial.wearTexture(material, textureEl);
    }

    /** Transforms are the part's own: nothing of the model's is added, and a body is moved with it. */
    applyTransform() {
        if (!this.mesh)
            return;
        this.placePart(this.mesh);
        if (this.physicsAggregate)
            this.teleport(this.mesh.position);
    }

    /** The part isn't this element's to rebuild: a change takes the body away and builds it again. */
    protected unbuild() {
        this.removePhysics();
        super.unbuild();
    }

    /** Hands the part back: no body, its own transform again, its element the model's. */
    private release() {
        this.removePhysics();
        let part = this.mesh;
        if (!part || part.isDisposed())
            return;
        if (this.original) {
            part.position.copyFrom(this.original.position);
            part.rotation.copyFrom(this.original.rotation);
            part.rotationQuaternion = this.original.quaternion;
            part.scaling.copyFrom(this.original.scaling);
            this.original = null;
        }
        if ((<any>part).element == this)
            (<any>part).element = this.model;
    }

    /** Removed for good: the body goes, the part stays (it's the model's). */
    protected dispose() {
        this.release();
        this.mesh = null;
        (GardenElement.prototype as any).dispose.call(this);
    }
}
