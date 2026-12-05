import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { TrailMesh } from "@babylonjs/core/Meshes/trailMesh";
import { customElement } from "lit/decorators.js";
import { Color3Convert } from "../Converters/Color3Convert";
import { GardenElement } from "../GardenElement";
import { GardenMesh } from "../GardenMesh";
import { TrailFlowPlugin } from "../Utils/TrailFlowPlugin";
import { GardenMaterial } from "./Material";

/**
 * A trail left behind its parent mesh as it moves (Babylon's `TrailMesh`): a sword's swish, a
 * comet's tail, a racing car's light streak.
 *
 * Attributes:
 * - `diameter` (default 1: the trail's width, edge to edge, is twice this), `length` (default
 *   60: how many frames it trails back), `segments` (default `length`: fewer is cheaper),
 *   `sections` (default 4: round the trail; `2` makes a flat ribbon, edge to edge along the
 *   mesh's own x), `taper="false"` (the same width all along; by default it narrows to the tail).
 * - `colour` (default white) and `opacity`: an unlit trail of one colour.
 * - `src`: an image that **flows** down the trail from head to tail, and the tail breaks up and
 *   fades through drifting noise (see {@link TrailFlowPlugin}): `flow-speed` (default 0.3),
 *   `brightness` (default 3), `colour-front`/`colour-back` (default white and black) and
 *   `colour-stop` (default 0.7: how far back it has become the back colour), `fade` (default
 *   0.5: how far back it stays whole), `noise-speed` (1), `noise-scale` (2), `noise-bias` (1.1)
 *   and `noise-drift` (0.5). These, `colour` and `opacity` change at once. `sampling`
 *   (`nearest`, `bilinear` or the default `trilinear`): `nearest` keeps a thin-lined image
 *   crisp and broken up far away, where the others blur it into a solid ribbon.
 * - `paused` stops it growing (it stays where it is) until the attribute goes.
 * - Or a `<garden-material>` child for a material of your own.
 *
 * `element.trail` is the Babylon `TrailMesh`, `element.flow` the plugin when `src` is set.
 * A rebuilt parent mesh takes its trail with it.
 *
 * @example
 * ```html
 * <garden-box size="0.4" orbit orbit-angle="0.01">
 *   <garden-trail diameter="0.5" length="300" segments="60" sections="2" taper="false"
 *       src="trail.png" colour-front="#f50000" colour-back="#ffff00"></garden-trail>
 * </garden-box>
 * ```
 *
 * @category Components
 */
@customElement("garden-trail")
export class GardenTrail extends GardenElement {
    /** The Babylon trail, once made. */
    trail: TrailMesh = null;
    /** The flowing look, when `src` is set. */
    flow: TrailFlowPlugin = null;
    private generator: AbstractMesh = null;
    private shapeKey = "";
    private ownMaterial: StandardMaterial = null;

    /** The look changes in place; a new shape (or a new parent mesh) makes the trail again. */
    protected get handlesChanges() {
        return true;
    }

    async updated() {
        this.beginBuild();
        try {
            await GardenElement.whenDocumentReady();
            let parent = this.parentElement as GardenMesh;
            if (!parent || !("mesh" in parent)) {
                console.warn("<garden-trail> belongs inside a mesh element.");
                return;
            }
            await parent.whenReady;
            if (parent.mesh)
                await this.applyTo(parent.mesh);
        } finally {
            this.endBuild();
        }
    }

    /** Makes the trail behind `mesh`, or updates its look; its parent calls this again for a new mesh. */
    async applyTo(mesh: AbstractMesh) {
        let materialEl = this.querySelector(":scope > garden-material") as GardenMaterial;
        let key = ["diameter", "length", "segments", "sections", "taper", "src", "sampling", "invert-y"].map(a => this.getAttribute(a)).join("|") + "|" + !!materialEl;
        if (!(this.trail && this.generator == mesh && key == this.shapeKey && !this.trail.isDisposed() && !mesh.isDisposed())) {
            this.removeTrail();
            let length = this.number("length", 60);
            this.trail = new TrailMesh(this.id || "trail", mesh, mesh.getScene(), {
                diameter: this.number("diameter", 1),
                length,
                segments: this.number("segments", length),
                sections: Math.max(2, Math.round(this.number("sections", 4))),
                doNotTaper: this.getAttribute("taper") == "false",
            });
            this.trail.isPickable = false;
            (<any>this.trail).element = this;
            this.generator = mesh;
            this.shapeKey = key;
            if (materialEl) {
                await materialEl.whenReady;
                this.trail.material = materialEl.material;
            } else {
                this.trail.material = this.ownMaterial = this.makeMaterial(mesh);
            }
        }
        this.applyLook();
        if (this.hasAttribute("paused") && this.getAttribute("paused") != "false")
            this.trail.stop();
        else
            this.trail.start();
    }

    private makeMaterial(mesh: AbstractMesh): StandardMaterial {
        let scene = mesh.getScene();
        let material = new StandardMaterial((this.id || "trail") + "-material", scene);
        material.disableLighting = true;
        material.backFaceCulling = false;
        let src = this.getAttribute("src");
        if (src) {
            let sampling = { nearest: Texture.NEAREST_SAMPLINGMODE, bilinear: Texture.BILINEAR_SAMPLINGMODE }[this.getAttribute("sampling")?.trim().toLowerCase()] ?? Texture.TRILINEAR_SAMPLINGMODE;
            material.diffuseTexture = new Texture(src, scene, false, this.getAttribute("invert-y") == "true", sampling);
            material.transparencyMode = Material.MATERIAL_ALPHABLEND;
            this.flow = new TrailFlowPlugin(material);
        }
        return material;
    }

    /** The colours and the flow's numbers, onto what is there. */
    private applyLook() {
        let material = this.ownMaterial;
        if (!material)
            return;
        let colour = this.colourOf("colour") ?? Color3.White();
        material.emissiveColor = colour;
        material.diffuseColor = colour;
        let opacity = this.number("opacity", 1);
        material.alpha = opacity;
        if (!this.flow)
            material.transparencyMode = opacity < 1 ? Material.MATERIAL_ALPHABLEND : null;
        let flow = this.flow;
        if (flow) {
            flow.speed = this.number("flow-speed", 0.3);
            flow.brightness = this.number("brightness", 3);
            flow.fade = this.number("fade", 0.5);
            flow.front = this.colourOf("colour-front") ?? Color3.White();
            flow.back = this.colourOf("colour-back") ?? Color3.Black();
            flow.stop = this.number("colour-stop", 0.7);
            flow.noiseSpeed = this.number("noise-speed", 1);
            flow.noiseScale = this.number("noise-scale", 2);
            flow.noiseBias = this.number("noise-bias", 1.1);
            flow.drift = this.number("noise-drift", 0.5);
        }
    }

    private number(name: string, fallback: number): number {
        let value = Number(this.getAttribute(name));
        return this.hasAttribute(name) && this.getAttribute(name).trim() != "" && Number.isFinite(value) ? value : fallback;
    }

    private colourOf(name: string): Color3 {
        let text = this.getAttribute(name)?.trim();
        if (!text)
            return null;
        return text.startsWith("#") ? Color3.FromHexString(text.slice(0, 7)) : Color3Convert.fromString(text);
    }

    private removeTrail() {
        this.trail?.stop();
        this.trail?.dispose(false, false);
        this.ownMaterial?.diffuseTexture?.dispose();
        this.ownMaterial?.dispose();
        this.trail = null;
        this.flow = null;
        this.ownMaterial = null;
        this.generator = null;
    }

    protected dispose() {
        this.removeTrail();
        super.dispose();
    }
}
