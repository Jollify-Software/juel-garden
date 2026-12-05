import { Camera } from "@babylonjs/core/Cameras/camera";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VolumetricLightScatteringPostProcess } from "@babylonjs/core/PostProcesses/volumetricLightScatteringPostProcess";
import { customElement } from "lit/decorators.js";
import { GardenElement } from "../GardenElement";
import { resolveElements } from "../Utils/resolveElements";
import { GardenCamera } from "./Camera";

/**
 * God rays: shafts of light streaming from a bright mesh past whatever stands in front of it --
 * sun through trees, a glowing window in a dark hall, a portal (Babylon's
 * `VolumetricLightScatteringPostProcess`).
 *
 * Attributes: `source` (the light: an element whose mesh shines, e.g. a billboard plane with an
 * emissive material and a picture with alpha; the rays take its shape), `samples` (default 100:
 * fewer is cheaper and streakier), `ratio` (the size of the rays' picture against the screen,
 * default 1; 0.5 is cheaper), `exposure` (how bright, default 0.3), `decay` (how fast the rays die
 * away, default 0.96815), `weight` (default 0.58767), `density` (default 0.926), `camera` (a
 * selector; default the main camera, the first without a `viewport`). The four numbers change
 * at once; anything else builds it again.
 *
 * `element.postProcesses` are Babylon's, one per camera.
 *
 * @example
 * ```html
 * <garden-plane id="sun" size="2" billboard position="0 8 30">
 *   <garden-material emissive-colour="#ffffff"></garden-material>
 * </garden-plane>
 * <garden-god-rays source="#sun" exposure="0.2"></garden-god-rays>
 * ```
 *
 * @category Components
 */
@customElement("garden-god-rays")
export class GardenGodRays extends GardenElement {
    postProcesses: VolumetricLightScatteringPostProcess[] = [];
    private builtWith = "";

    protected get handlesChanges() {
        return true;
    }

    async updated() {
        let key = ["source", "samples", "ratio", "camera"].map(a => this.getAttribute(a)).join("|");
        if (this.postProcesses.length && key == this.builtWith) {
            this.applyNumbers();
            return;
        }
        this.beginBuild();
        this.removeAll();
        this.builtWith = key;
        try {
            await GardenElement.whenDocumentReady();
            let sourceEl = resolveElements<any>(this.getAttribute("source") ?? "")[0];
            if (!sourceEl) {
                console.warn(`<garden-god-rays source="${this.getAttribute("source") ?? ""}">: no element there.`);
                return;
            }
            await sourceEl.whenReady;
            let mesh: Mesh = sourceEl.mesh;
            if (!mesh) {
                console.warn("<garden-god-rays>: its source has no mesh.");
                return;
            }
            let scene = this.getScene();
            let samples = Number(this.getAttribute("samples"));
            let ratio = Number(this.getAttribute("ratio"));
            for (let camera of await this.cameras()) {
                let pp = new VolumetricLightScatteringPostProcess(this.id || "god-rays", ratio > 0 ? ratio : 1, camera, mesh,
                    samples > 0 ? Math.round(samples) : 100, Texture.BILINEAR_SAMPLINGMODE, scene.getEngine(), false, scene);
                this.postProcesses.push(pp);
            }
            this.applyNumbers();
        } finally {
            this.endBuild();
        }
    }

    private applyNumbers() {
        let num = (name: string) => {
            let v = this.getAttribute(name);
            return v != null && v.trim() != "" && Number.isFinite(Number(v)) ? Number(v) : null;
        };
        for (let pp of this.postProcesses) {
            pp.exposure = num("exposure") ?? pp.exposure;
            pp.decay = num("decay") ?? pp.decay;
            pp.weight = num("weight") ?? pp.weight;
            pp.density = num("density") ?? pp.density;
        }
    }

    /** `camera`, else the main one (the first without a viewport). */
    private async cameras(): Promise<Camera[]> {
        let sceneEl = this.closest("garden-scene");
        let els = this.getAttribute("camera")
            ? resolveElements<GardenCamera>(this.getAttribute("camera"))
            : (Array.from(sceneEl?.querySelectorAll("garden-camera") ?? []) as GardenCamera[]).filter(el => !el.hasAttribute("viewport")).slice(0, 1);
        await Promise.all(els.map(el => el.updateComplete));
        let cameras = els.map(el => el.camera).filter(Boolean);
        if (!cameras.length && this.getScene().activeCamera)
            cameras.push(this.getScene().activeCamera);
        return cameras;
    }

    private removeAll() {
        for (let pp of this.postProcesses.splice(0))
            for (let camera of [...(pp.getCamera() ? [pp.getCamera()] : [])])
                pp.dispose(camera);
    }

    protected dispose() {
        this.removeAll();
        super.dispose();
    }
}
