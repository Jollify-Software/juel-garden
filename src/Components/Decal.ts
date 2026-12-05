import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateDecal } from "@babylonjs/core/Meshes/Builders/decalBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import { Tools } from "@babylonjs/core/Misc/tools";
import { customElement } from "lit/decorators.js";
import { Vector3Convert } from "../Converters/Vector3Convert";
import { GardenElement } from "../GardenElement";
import { resolveElements } from "../Utils/resolveElements";
import "@babylonjs/core/Rendering/edgesRenderer";

/**
 * A decal: a picture projected onto a mesh's surface, wrapping over its shape and moving with it
 * (a skinned, animated model too) -- a sticker, a bullet hole, a footprint, a label on a shirt
 * (Babylon's `CreateDecal`, in local mode).
 *
 * The picture is `src` (its transparent parts left clear) or a `<garden-material>` child.
 * `size` (`"width height depth"`, default `"1 1 1"`: the depth is how far through the surface it
 * reaches), `angle` (degrees, turning it about the way it faces), `cull-back-faces` (default on;
 * `"false"` also paints faces turned away, round the far side of a thin part).
 *
 * - **Placed:** inside a mesh element (or a `<garden-mesh-model>`), `at` (`"x y z"`, a point on the
 *   surface, world) and `normal` (`"x y z"`, the way the decal faces, default towards the camera).
 * - **A brush:** `brush` paints where the pointer is over the meshes of `on` (a selector; default
 *   its parent's): the decal follows the pointer, facing the camera (`normal="surface"` to face
 *   out of the surface instead), and a click (or tap) stamps a copy there and fires
 *   `garden-decal` (`detail`: `mesh`, `point`, `normal`). `projector` (its value the lines' width,
 *   default 1) draws the box it projects through while the pointer is over a mesh.
 *
 * Changing `size`, `angle` or `cull-back-faces` re-projects it; `element.decal` is the decal's
 * mesh, `element.stamps` the stamped copies (removed with the element), `clear()` takes them off.
 *
 * @example
 * ```html
 * <garden-mesh-model id="dude" src="dude.babylon">
 *   <garden-decal brush src="label.png" size="7.5 7.5 30" projector="20"></garden-decal>
 * </garden-mesh-model>
 * <garden-box size="2"><garden-decal at="0 0 -1" normal="0 0 -1" src="logo.png"></garden-decal></garden-box>
 * ```
 *
 * @category Components
 */
@customElement("garden-decal")
export class GardenDecal extends GardenElement {
    /** The decal's mesh: the brush's preview, or the placed decal. */
    decal: Mesh = null;
    /** Copies the brush stamped. */
    stamps: Mesh[] = [];
    private ownMaterial: StandardMaterial = null;
    private projectorBox: Mesh = null;
    private targets: AbstractMesh[] = [];
    private last: { mesh: AbstractMesh, point: Vector3, normal: Vector3 } = null;
    private builtWith = "";

    protected get handlesChanges() {
        return true;
    }

    async updated() {
        let key = ["src", "brush", "on", "at", "normal", "projector"].map(a => this.getAttribute(a)).join("|");
        if (this.builtWith == key && (this.decal || this.hasAttribute("brush"))) {
            // size, angle, cull-back-faces: project again where it is.
            if (this.last)
                this.project(this.last.mesh, this.last.point, this.last.normal);
            this.sizeProjector();
            return;
        }
        this.beginBuild();
        this.unbuild();
        this.builtWith = key;
        try {
            await GardenElement.whenDocumentReady();
            let scene = this.getScene();
            await this.makeMaterial();
            let parent = this.parentElement as any;
            let onText = this.getAttribute("on");
            let els: any[] = onText ? resolveElements<any>(onText) : parent && "mesh" in parent ? [parent] : [];
            await Promise.all(els.map(el => el.whenReady));
            this.targets = els.flatMap(el => el.mesh ? [el.mesh as AbstractMesh, ...el.mesh.getChildMeshes(false)] : []);

            if (this.hasAttribute("brush") && this.getAttribute("brush") != "false") {
                this.makeProjector();
                this.observe(scene.onPointerObservable, info => {
                    if (info.type == PointerEventTypes.POINTERMOVE)
                        this.follow();
                    else if (info.type == PointerEventTypes.POINTERTAP && (info.event as PointerEvent).button === 0)
                        this.stamp();
                });
            } else {
                let at = Vector3Convert.fromString(this.getAttribute("at"));
                let mesh = this.targets.find(m => m.getTotalVertices() > 0);
                if (!at || !mesh) {
                    console.warn("<garden-decal>: `at` and a mesh to put it on (inside a mesh element, or `on`), or `brush`.");
                    return;
                }
                let normal = Vector3Convert.fromString(this.getAttribute("normal"))
                    ?? scene.activeCamera.getForwardRay().direction.negate();
                this.project(mesh, at, normal.normalize());
            }
        } finally {
            this.endBuild();
        }
    }

    /** The brush: the decal where the pointer is over a target, hidden when it isn't. */
    private follow() {
        let scene = this.getScene();
        let pick = scene.pick(scene.pointerX, scene.pointerY, m => this.targets.includes(m) && !(<any>m).isDecal);
        if (!pick?.hit) {
            if (this.decal) this.decal.isVisible = false;
            if (this.projectorBox) this.projectorBox.visibility = 0;
            this.last = null;
            return;
        }
        let normal = this.getAttribute("normal") == "surface"
            ? (pick.getNormal(true) ?? new Vector3(0, 0, -1))
            : scene.activeCamera.getForwardRay().direction.negate().normalize();
        this.project(pick.pickedMesh, pick.pickedPoint, normal);
    }

    private project(mesh: AbstractMesh, point: Vector3, normal: Vector3) {
        this.decal?.dispose();
        let size = Vector3Convert.fromString(this.getAttribute("size")) ?? new Vector3(1, 1, 1);
        let angle = Tools.ToRadians(Number(this.getAttribute("angle")) || 0);
        let cullBackFaces = this.getAttribute("cull-back-faces") != "false";
        mesh.computeWorldMatrix(true);
        let decal = CreateDecal("decal", mesh, { position: point, normal, angle, size, cullBackFaces, localMode: true });
        (<any>decal).isDecal = true;
        (<any>decal).element = this;
        decal.isPickable = false;
        decal.material = this.material();
        this.decal = decal;
        this.last = { mesh, point: point.clone(), normal: normal.clone() };
        if (this.projectorBox) {
            this.projectorBox.visibility = 1;
            this.projectorBox.position.copyFrom(point);
            let yaw = -Math.atan2(normal.z, normal.x) - Math.PI / 2;
            let pitch = Math.atan2(normal.y, Math.sqrt(normal.x * normal.x + normal.z * normal.z));
            this.projectorBox.rotation.set(pitch, yaw, angle);
        }
    }

    /** A copy of the brush's decal where it is now. */
    private stamp() {
        if (!this.decal || !this.decal.isVisible || !this.last)
            return;
        let copy = this.decal.clone("decal-stamp");
        (<any>copy).isDecal = true;
        this.stamps.push(copy);
        this.dispatchEvent(new CustomEvent("garden-decal", { bubbles: true, detail: { mesh: this.last.mesh, point: this.last.point.clone(), normal: this.last.normal.clone() } }));
    }

    /** Takes the stamped copies off. */
    clear() {
        for (let stamp of this.stamps.splice(0))
            stamp.dispose();
    }

    private material(): Material {
        let child = this.querySelector(":scope > garden-material") as any;
        return child?.material ?? this.ownMaterial;
    }

    private async makeMaterial() {
        let child = this.querySelector(":scope > garden-material") as any;
        if (child) {
            await child.whenReady;
            return;
        }
        let material = new StandardMaterial(this.id || "decal", this.getScene());
        let src = this.getAttribute("src");
        if (src) {
            let texture = new Texture(src, this.getScene());
            texture.hasAlpha = true;
            material.diffuseTexture = texture;
        }
        material.zOffset = -2; // drawn over the surface it lies on
        this.ownMaterial = material;
    }

    private makeProjector() {
        if (!this.hasAttribute("projector"))
            return;
        let box = CreateBox("decal-projector", { size: 1 }, this.getScene());
        let material = new StandardMaterial("decal-projector", this.getScene());
        material.alpha = 0;
        box.material = material;
        box.isPickable = false;
        box.enableEdgesRendering(0.99);
        box.edgesWidth = Number(this.getAttribute("projector")) || 1;
        box.edgesColor = new Color4(1, 1, 1, 1);
        box.visibility = 0;
        this.projectorBox = box;
        this.sizeProjector();
    }

    private sizeProjector() {
        let size = Vector3Convert.fromString(this.getAttribute("size")) ?? new Vector3(1, 1, 1);
        this.projectorBox?.scaling.copyFrom(size);
    }

    protected unbuild() {
        this.decal?.dispose();
        this.decal = null;
        this.projectorBox?.material?.dispose();
        this.projectorBox?.dispose();
        this.projectorBox = null;
        this.ownMaterial?.diffuseTexture?.dispose();
        this.ownMaterial?.dispose();
        this.ownMaterial = null;
        this.last = null;
        super.unbuild();
    }

    protected dispose() {
        this.clear();
        this.unbuild();
        super.dispose();
    }
}
