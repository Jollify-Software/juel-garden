import { Bone } from "@babylonjs/core/Bones/bone";
import { BoneIKController } from "@babylonjs/core/Bones/boneIKController";
import { BoneLookController } from "@babylonjs/core/Bones/boneLookController";
import { BoneAxesViewer } from "@babylonjs/core/Debug/boneAxesViewer";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Tools } from "@babylonjs/core/Misc/tools";
import { customElement } from "lit/decorators.js";
import { Vector3Convert } from "../Converters/Vector3Convert";
import { GardenElement } from "../GardenElement";
import { resolveElements } from "../Utils/resolveElements";

/** Where a bone aims: a moving element's mesh, or a fixed point in the world. */
type Aim = { node?: TransformNode, point?: Vector3 };

/**
 * One bone of its parent `<garden-mesh-model>`'s skeleton (`name`, or `index` in the skeleton),
 * steered live while the model's own animation plays:
 *
 * - `look-at`: the bone turns to face a target -- a head that watches the player, an eye, a
 *   turret (Babylon's `BoneLookController`). The target is an element (`look-at="#ball"`, followed
 *   as it moves) or a point (`"x y z"`, world). `adjust-yaw`, `adjust-pitch`, `adjust-roll`
 *   (degrees) turn the bone's own axes to face forwards first, as a rig needs; `min-yaw`/`max-yaw`
 *   and `min-pitch`/`max-pitch` (degrees) limit how far it turns; `slerp` (0 to 1) eases it round
 *   instead of snapping.
 * - `reach`: inverse kinematics on the bone and its parent -- an arm (upper and lower) or a leg
 *   bends so the bone's end reaches the target (Babylon's `BoneIKController`, two bones). `reach`
 *   is an element or a point, as above; `pole` (an element or a point) is where the elbow or knee
 *   points, `pole-angle` (degrees) turns it round the reach, `max-angle` (degrees, default 180)
 *   limits how straight it gets, `bend-axis` (`"x y z"`, the bone's, default its z), `slerp`.
 * - `show-axes`: draws the bone's axes (with `reach`, its parent's too): red x, green y, blue z;
 *   its value scales them (default 1).
 *
 * Any change sets it up again. `element.bone` is the Babylon bone, `element.controller` the
 * controller.
 *
 * @example
 * ```html
 * <garden-mesh-model src="dude.babylon" scale="0.1 0.1 0.1">
 *   <garden-animation type="skeleton" from="0" to="100" loop event="load"></garden-animation>
 *   <garden-bone index="7" look-at="#ball" adjust-yaw="90" adjust-roll="90"></garden-bone>
 *   <garden-bone index="14" reach="#cup" pole="0 10 -5" pole-angle="180" show-axes></garden-bone>
 * </garden-mesh-model>
 * <garden-sphere id="ball" diameter="0.5" position="0 6 -6"></garden-sphere>
 * ```
 *
 * @category Components
 */
@customElement("garden-bone")
export class GardenBone extends GardenElement {
    bone: Bone = null;
    controller: BoneLookController | BoneIKController = null;
    private viewers: BoneAxesViewer[] = [];
    /** The skinned mesh's world transform, as the controllers need it (see setUp). */
    private space: TransformNode = null;

    protected get handlesChanges() {
        return true;
    }

    async updated() {
        this.beginBuild();
        try {
            // The last set-up's controller, axes and per-frame work go first.
            this.unbuild();
            await GardenElement.whenDocumentReady();
            let model = this.parentElement as any;
            if (!model || !(model.matches("garden-mesh-model") || "skeleton" in model)) {
                console.warn("<garden-bone> belongs inside a <garden-mesh-model>.");
                return;
            }
            await model.whenReady;
            await this.setUp(model);
        } finally {
            this.endBuild();
        }
    }

    private async setUp(model: any) {
        let skeleton = model.skeleton;
        if (!skeleton) {
            console.warn("<garden-bone>: the model has no skeleton.");
            return;
        }
        let name = this.getAttribute("name");
        let bone: Bone = name != null ? skeleton.bones.find((b: Bone) => b.name == name) : skeleton.bones[Number(this.getAttribute("index"))];
        if (!bone) {
            console.warn(`<garden-bone ${name != null ? `name="${name}"` : `index="${this.getAttribute("index")}"`}>: no such bone.`);
            return;
        }
        // The skinned mesh: the bones' matrices are relative to it.
        let root: AbstractMesh = model.mesh;
        let mesh: TransformNode = [root, ...(root?.getChildMeshes(false) ?? [])].find(m => m?.skeleton === skeleton) ?? root;
        let scene = model.getScene();
        let degrees = (attr: string, fallback?: number) => {
            let v = Number(this.getAttribute(attr));
            return this.hasAttribute(attr) && this.getAttribute(attr).trim() != "" && Number.isFinite(v) ? Tools.ToRadians(v) : fallback;
        };
        let number = (attr: string, fallback?: number) => {
            let v = Number(this.getAttribute(attr));
            return this.hasAttribute(attr) && this.getAttribute(attr).trim() != "" && Number.isFinite(v) ? v : fallback;
        };
        // The controllers measure the bones in the world when made (the IK its two bones'
        // lengths): bring the model's matrices, top down, and the skeleton's up to date first,
        // or a model scaled since it loaded is measured at its file's size.
        let chain: TransformNode[] = [];
        for (let node: any = mesh; node; node = node.parent)
            chain.unshift(node);
        for (let node of chain)
            node.computeWorldMatrix(true);
        skeleton.computeAbsoluteMatrices(true);
        // Babylon's bone controllers take the mesh's own `scaling` for its whole scale, but a
        // model's scale is on its holder, above the skinned mesh: they get a stand-in node,
        // outside the hierarchy, holding the skinned mesh's whole world transform, kept up each frame.
        let skinned = mesh;
        let space = new TransformNode("bone-space", scene);
        space.rotationQuaternion = new Quaternion();
        let follow = () => {
            skinned.getWorldMatrix().decompose(space.scaling, space.rotationQuaternion, space.position);
            space.computeWorldMatrix(true);
        };
        follow();
        this.space = space;
        mesh = space;
        let lookAt = await this.aim("look-at");
        let reach = await this.aim("reach");
        if (this.parentElement !== model)
            return; // moved or removed while waiting
        this.bone = bone;

        if (lookAt) {
            let target = lookAt.point?.clone() ?? lookAt.node.getAbsolutePosition().clone();
            let options: any = {
                adjustYaw: degrees("adjust-yaw"), adjustPitch: degrees("adjust-pitch"), adjustRoll: degrees("adjust-roll"),
                minYaw: degrees("min-yaw"), maxYaw: degrees("max-yaw"), minPitch: degrees("min-pitch"), maxPitch: degrees("max-pitch"),
                slerpAmount: number("slerp"),
            };
            for (let key of Object.keys(options))
                if (options[key] === undefined) delete options[key];
            let look = new BoneLookController(mesh, bone, target, options);
            this.controller = look;
            this.observe(scene.onBeforeRenderObservable, () => {
                follow();
                if (lookAt.node)
                    look.target.copyFrom(lookAt.node.getAbsolutePosition());
                look.update();
            });
        } else if (reach) {
            let pole = await this.aim("pole");
            let options: any = { poleAngle: degrees("pole-angle"), maxAngle: degrees("max-angle"), slerpAmount: number("slerp"),
                bendAxis: Vector3Convert.fromString(this.getAttribute("bend-axis")) ?? undefined };
            if (reach.node) options.targetMesh = reach.node;
            if (pole?.node) options.poleTargetMesh = pole.node;
            for (let key of Object.keys(options))
                if (options[key] === undefined) delete options[key];
            let ik = new BoneIKController(mesh, bone, options);
            if (reach.point) ik.targetPosition.copyFrom(reach.point);
            if (pole?.point) ik.poleTargetPosition.copyFrom(pole.point);
            if (options.maxAngle !== undefined) ik.maxAngle = options.maxAngle;
            this.controller = ik;
            this.observe(scene.onBeforeRenderObservable, () => { follow(); ik.update(); });
        }

        if (this.hasAttribute("show-axes") && this.getAttribute("show-axes") != "false") {
            let size = number("show-axes", 1);
            let bones = reach && bone.getParent() ? [bone, bone.getParent()] : [bone];
            this.viewers = bones.map(b => new BoneAxesViewer(scene, b, skinned as any, size));
            this.observe(scene.onBeforeRenderObservable, () => this.viewers.forEach(v => v.update()));
        }
    }

    /** An attribute's aim: an element (its mesh, once built) or a point; null when unset. */
    private async aim(attr: string): Promise<Aim> {
        let text = this.getAttribute(attr)?.trim();
        if (!text)
            return null;
        let words = text.split(/[\s,]+/);
        if (words.length == 3 && words.every(w => Number.isFinite(Number(w))))
            return { point: new Vector3(...words.map(Number) as [number, number, number]) };
        let el = resolveElements<any>(text)[0];
        if (!el) {
            console.warn(`<garden-bone ${attr}="${text}">: no element there.`);
            return null;
        }
        await el.whenReady;
        let node: TransformNode = el.mesh ?? el.getNode?.();
        return node ? { node } : null;
    }

    private teardown() {
        for (let viewer of this.viewers.splice(0))
            viewer.dispose();
        this.space?.dispose();
        this.space = null;
        this.controller = null;
        this.bone = null;
    }

    protected unbuild() {
        this.teardown();
        super.unbuild();
    }

    protected dispose() {
        this.teardown();
        super.dispose();
    }
}
