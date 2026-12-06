import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { GUI3DManager } from "@babylonjs/gui/3D/gui3DManager";
import { Container3D } from "@babylonjs/gui/3D/controls/container3D";
import { CylinderPanel } from "@babylonjs/gui/3D/controls/cylinderPanel";
import { MeshButton3D } from "@babylonjs/gui/3D/controls/meshButton3D";
import { PlanePanel } from "@babylonjs/gui/3D/controls/planePanel";
import { ScatterPanel } from "@babylonjs/gui/3D/controls/scatterPanel";
import { SpherePanel } from "@babylonjs/gui/3D/controls/spherePanel";
import { StackPanel3D } from "@babylonjs/gui/3D/controls/stackPanel3D";
import { VolumeBasedPanel } from "@babylonjs/gui/3D/controls/volumeBasedPanel";
import { customElement } from "lit/decorators.js";
import { Color3Convert } from "../Converters/Color3Convert";
import { Vector3Convert } from "../Converters/Vector3Convert";
import { GardenElement } from "../GardenElement";

/**
 * A 3D menu: its child mesh elements (shapes or models) laid out as buttons on a curved or flat
 * panel in the scene, pressed with the pointer or a VR controller (Babylon's 3D GUI: a
 * `GUI3DManager`, a panel, a `MeshButton3D` per child).
 *
 * Attributes: `shape` (`cylinder`, the default: a curved wall round its centre; `sphere`; `plane`;
 * `scatter`; `stack`), `radius` (cylinder and sphere, default 5), `margin` (between buttons, default
 * 0), `columns` (default 10) or `rows`, `orientation` (`face-origin` (default), `face-origin-reversed`,
 * `face-forward`, `face-forward-reversed`), `position` (the panel's place against its anchor: its
 * parent mesh if it has one, else the scene's origin).
 *
 * Each child is a button. By default it swells a little under the pointer and shrinks as it's
 * pressed; on the child, `button-part` (part of its name: the part that lights and moves; default
 * the whole), `button-colour` (that part's colour at rest: its material is copied and recoloured),
 * `hover-colour` (its colour under the pointer) and `press-offset` (`"x y z"`: how far it moves
 * while pressed) replace those. A press fires `garden-press`, a release `garden-release` and a
 * click `click` on the child element.
 *
 * `element.panel` is Babylon's panel, `element.buttons` its buttons.
 *
 * @example
 * ```html
 * <garden-panel3d shape="cylinder" margin="0.75" position="0 0 -1.5">
 *   <garden-mesh-model src="push-button.glb" button-part="Cylinder" button-colour="0.5 0.19 0"
 *       hover-colour="0.25 0 0" press-offset="0 -0.21 0" onclick="go()"></garden-mesh-model>
 *   <garden-box size="1" onclick="stop()"></garden-box>
 * </garden-panel3d>
 * ```
 *
 * @category Components - GUI
 */
@customElement("garden-panel3d")
export class GardenPanel3D extends GardenElement {
    panel: VolumeBasedPanel | Container3D = null;
    buttons: MeshButton3D[] = [];
    private anchor: TransformNode = null;

    /** One 3D GUI manager (and utility layer) for each scene. */
    private static managers = new WeakMap<Scene, GUI3DManager>();
    static managerFor(scene: Scene): GUI3DManager {
        let manager = GardenPanel3D.managers.get(scene);
        if (!manager) {
            manager = new GUI3DManager(scene);
            GardenPanel3D.managers.set(scene, manager);
        }
        return manager;
    }

    async updated() {
        this.beginBuild();
        this.unbuild();
        try {
            await GardenElement.whenDocumentReady();
            let scene = this.getScene();
            let manager = GardenPanel3D.managerFor(scene);
            let words = (this.getAttribute("shape") ?? "cylinder").trim().toLowerCase();
            let panel: any = words == "sphere" ? new SpherePanel() : words == "plane" ? new PlanePanel()
                : words == "scatter" ? new ScatterPanel() : words == "stack" ? new StackPanel3D() : new CylinderPanel();
            panel.name = this.id || "panel3d";
            manager.addControl(panel);
            let num = (name: string) => {
                let v = this.getAttribute(name);
                return v != null && v.trim() != "" && Number.isFinite(Number(v)) ? Number(v) : null;
            };
            if (num("margin") != null) panel.margin = num("margin");
            if (num("radius") != null && "radius" in panel) panel.radius = num("radius");
            if (num("columns") != null && "columns" in panel) panel.columns = num("columns");
            if (num("rows") != null && "rows" in panel) panel.rows = num("rows");
            let orientation = { "face-origin": Container3D.FACEORIGIN_ORIENTATION, "face-origin-reversed": Container3D.FACEORIGINREVERSED_ORIENTATION,
                "face-forward": Container3D.FACEFORWARD_ORIENTATION, "face-forward-reversed": Container3D.FACEFORWARDREVERSED_ORIENTATION }[this.getAttribute("orientation") ?? ""];
            if (orientation != null && "orientation" in panel) panel.orientation = orientation;
            let parent = this.parentElement as any;
            if (parent?.mesh) {
                await parent.whenReady;
                panel.linkToTransformNode(parent.mesh);
            } else {
                this.anchor = new TransformNode(this.id || "panel3d-anchor", scene);
                panel.linkToTransformNode(this.anchor);
            }
            let at = Vector3Convert.fromString(this.getAttribute("position"));
            if (at) panel.position = at;
            this.panel = panel;

            let children = Array.from(this.children).filter(c => typeof (c as any).setMesh == "function") as any[];
            await Promise.all(children.map(c => c.whenReady));
            panel.blockLayout = true;
            for (let child of children)
                if (child.mesh)
                    this.addButton(panel, child);
            panel.blockLayout = false;
        } finally {
            this.endBuild();
        }
    }

    private addButton(panel: any, el: any) {
        let mesh: AbstractMesh = el.mesh;
        let button = new MeshButton3D(mesh as any, (el.id || "button") + "-" + this.buttons.length);
        let partName = el.getAttribute("button-part");
        let part: AbstractMesh = partName ? [mesh, ...mesh.getChildMeshes(false)].find(m => m.name.includes(partName)) ?? null : null;
        let colourOf = (attr: string): Color3 => {
            let text = el.getAttribute(attr)?.trim();
            return !text ? null : text.startsWith("#") ? Color3.FromHexString(text.slice(0, 7)) : Color3Convert.fromString(text);
        };
        let rest = colourOf("button-colour"), hover = colourOf("hover-colour");
        let target = part ?? mesh;
        let setColour = (colour: Color3) => {
            let material: any = target.material;
            if (!material || !colour) return;
            if ("albedoColor" in material) material.albedoColor = colour.clone();
            else if ("diffuseColor" in material) material.diffuseColor = colour.clone();
        };
        if ((rest || hover) && target.material) {
            target.material = target.material.clone((target.material.name || "button") + "-" + this.buttons.length);
            let original: any = target.material;
            let start: Color3 = rest ?? (original.albedoColor ?? original.diffuseColor)?.clone();
            setColour(start);
            if (hover) {
                button.pointerEnterAnimation = () => setColour(hover);
                button.pointerOutAnimation = () => setColour(start);
            }
        }
        let offset = Vector3Convert.fromString(el.getAttribute("press-offset"));
        if (offset) {
            let home = target.position.clone();
            button.pointerDownAnimation = () => target.position.copyFrom(home.add(offset));
            button.pointerUpAnimation = () => target.position.copyFrom(home);
        }
        button.onPointerDownObservable.add(() => el.dispatchEvent(new CustomEvent("garden-press", { bubbles: true })));
        button.onPointerUpObservable.add(() => el.dispatchEvent(new CustomEvent("garden-release", { bubbles: true })));
        button.onPointerClickObservable.add(() => el.dispatchEvent(new CustomEvent("click", { bubbles: true })));
        panel.addControl(button);
        this.buttons.push(button);
    }

    protected unbuild() {
        // The buttons' meshes are their elements': Babylon's GUI would dispose them with their
        // buttons and the panel, so they are let go first (back to the scene's root).
        for (let button of this.buttons.splice(0)) {
            let node = (<any>button)._node as TransformNode;
            if (node && !node.isDisposed()) {
                node.parent = null;
                for (let mesh of [node as AbstractMesh, ...node.getChildMeshes(false)])
                    delete (<any>mesh).reservedDataStore?.GUI3D;
            }
            (<any>button)._node = null;
            (this.panel as any)?.removeControl?.(button);
            button.dispose();
        }
        if (this.panel) {
            GardenPanel3D.managers.get(this.getScene())?.removeControl(this.panel);
            // The panel's own node, not the buttons' meshes: those are their elements'.
            this.panel = null;
        }
        this.anchor?.dispose();
        this.anchor = null;
        super.unbuild();
    }

    protected dispose() {
        this.unbuild();
        super.dispose();
    }
}
