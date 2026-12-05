import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Observer } from "@babylonjs/core/Misc/observable";
import { PointerEventTypes, PointerInfo } from "@babylonjs/core/Events/pointerEvents";
import { Scene } from "@babylonjs/core/scene";
import { SelectionOutlineLayer } from "@babylonjs/core/Layers/selectionOutlineLayer";
import { customElement, property } from "lit/decorators.js";
import { GardenElement } from "../GardenElement";

/** One scene's outline layer and who is outlined in it. */
interface SceneOutlines {
    layer: SelectionOutlineLayer;
    /** Elements outlined now, and why: `always`, `hover` or `pick`. */
    shown: Map<GardenElement, Set<string>>;
    /** Elements asking for an outline, with their mode. */
    members: Map<GardenElement, string>;
    pointer: Observer<PointerInfo>;
    hovered: GardenElement;
}

/**
 * A crisp outline round chosen meshes, drawn over everything (Babylon's
 * `SelectionOutlineLayer`): what can be grabbed, the disk that's selected, the thing the
 * pointer is over. Any mesh or model asks for one with its `outline` attribute:
 * - `outline` (bare, or `always`) -- outlined all the time;
 * - `outline="hover"` -- while the pointer is over it;
 * - `outline="pick"` -- a tap or click outlines it (and only it); with Shift held, a tap adds
 *   it or takes it off again; a tap on nothing, or on something without `outline="pick"`, clears
 *   them. `garden-outline` fires on it (`detail.on`) as it comes and goes.
 * A model is outlined whole (all its parts together, one outline round them).
 *
 * This element (one per scene, optional) sets how the outline looks: `colour` (default
 * orange, `#ff8000`), `thickness` (default 2), `occlusion` (0 to 1: how much fainter it is where
 * something is in front, default 0.8), `texture-ratio` (the layer's size against the screen,
 * default 1). Without it the outline has those defaults.
 *
 * Script API: `GardenOutline.outlined(scene)` lists the elements outlined; `GardenOutline.set(el,
 * on)` outlines (or not) any element with `outline` from code.
 *
 * @example
 * ```html
 * <garden-outline colour="#00ffff" thickness="3"></garden-outline>
 * <garden-mesh-model src="crate.glb" outline="pick"></garden-mesh-model>
 * <garden-sphere outline="hover"></garden-sphere>
 * ```
 *
 * @category Components
 */
@customElement("garden-outline")
export class GardenOutline extends GardenElement {
    @property() colour: string;
    @property({ type: Number }) thickness: number;
    @property({ type: Number }) occlusion: number;

    private static scenes = new WeakMap<Scene, SceneOutlines>();

    protected get handlesChanges() {
        return true;
    }

    updated() {
        let scene = this.getScene();
        if (!scene)
            return;
        let ratio = Number(this.getAttribute("texture-ratio"));
        let state = GardenOutline.stateOf(scene, Number.isFinite(ratio) && ratio > 0 ? ratio : undefined);
        GardenOutline.style(state.layer, this);
    }

    private static style(layer: SelectionOutlineLayer, el: GardenOutline) {
        let colour = el?.colour?.trim();
        layer.outlineColor = colour ? Color3.FromHexString(colour.slice(0, 7)) : new Color3(1, 0.5, 0);
        layer.outlineThickness = el?.thickness > 0 ? el.thickness : 2;
        layer.occlusionStrength = Number.isFinite(el?.occlusion) ? el.occlusion : 0.8;
    }

    /** The scene's outline layer and its bookkeeping, made on first use. */
    private static stateOf(scene: Scene, ratio?: number): SceneOutlines {
        let state = GardenOutline.scenes.get(scene);
        if (state && ratio && state.layer["_options"]?.mainTextureRatio != ratio) {
            state.layer.dispose();
            state.layer = new SelectionOutlineLayer("outline", scene, { mainTextureRatio: ratio });
            GardenOutline.redraw(state);
        }
        if (!state) {
            let layer = new SelectionOutlineLayer("outline", scene, { mainTextureRatio: ratio ?? 1 });
            state = { layer, shown: new Map(), members: new Map(), pointer: null, hovered: null };
            GardenOutline.scenes.set(scene, state);
            GardenOutline.style(layer, scene.getEngine().getRenderingCanvas()?.closest("garden-scene")?.querySelector("garden-outline") as GardenOutline);
            state.pointer = scene.onPointerObservable.add(info => GardenOutline.onPointer(scene, state, info));
            scene.onDisposeObservable.addOnce(() => GardenOutline.scenes.delete(scene));
        }
        return state;
    }

    /** The element `outline` is set on that this mesh is (or is a part of), if any. */
    private static memberOf(state: SceneOutlines, mesh: AbstractMesh): GardenElement {
        for (let node: any = mesh; node; node = node.parent) {
            let el = node.element as GardenElement;
            if (el && state.members.has(el))
                return el;
        }
        return null;
    }

    private static onPointer(scene: Scene, state: SceneOutlines, info: PointerInfo) {
        let modes = new Set(state.members.values());
        if (info.type == PointerEventTypes.POINTERMOVE && modes.has("hover")) {
            let hit = scene.pick(scene.pointerX, scene.pointerY);
            let el = hit?.pickedMesh ? GardenOutline.memberOf(state, hit.pickedMesh) : null;
            if (el && state.members.get(el) != "hover")
                el = null;
            if (el != state.hovered) {
                if (state.hovered) GardenOutline.show(state, state.hovered, "hover", false);
                if (el) GardenOutline.show(state, el, "hover", true);
                state.hovered = el;
            }
        } else if ((info.type == PointerEventTypes.POINTERTAP || info.type == PointerEventTypes.POINTERDOUBLETAP) && modes.has("pick") && (info.event as PointerEvent).button == 0) {
            let picked = info.pickInfo?.hit ? info.pickInfo.pickedMesh : scene.pick(scene.pointerX, scene.pointerY)?.pickedMesh;
            let el = picked ? GardenOutline.memberOf(state, picked) : null;
            if (el && state.members.get(el) != "pick")
                el = null;
            let picks = [...state.shown].filter(([, why]) => why.has("pick")).map(([e]) => e);
            if ((info.event as PointerEvent).shiftKey) {
                if (el) GardenOutline.show(state, el, "pick", !picks.includes(el));
            } else {
                for (let other of picks)
                    if (other != el) GardenOutline.show(state, other, "pick", false);
                if (el) GardenOutline.show(state, el, "pick", true);
            }
        }
    }

    /** Turns one reason for an element's outline on or off, and draws the layer again if that changed it. */
    private static show(state: SceneOutlines, el: GardenElement, why: string, on: boolean) {
        let reasons = state.shown.get(el) ?? new Set<string>();
        let was = reasons.size > 0;
        if (on) reasons.add(why); else reasons.delete(why);
        if (reasons.size) state.shown.set(el, reasons); else state.shown.delete(el);
        if (was != reasons.size > 0) {
            GardenOutline.redraw(state);
            el.dispatchEvent(new CustomEvent("garden-outline", { bubbles: true, detail: { on: reasons.size > 0 } }));
        }
    }

    /** The layer's selection again, from who is outlined: each element's meshes as one group. */
    private static redraw(state: SceneOutlines) {
        state.layer.clearSelection();
        for (let el of state.shown.keys()) {
            let node = el.getNode() as AbstractMesh;
            if (!node || node.isDisposed?.())
                continue;
            let meshes = [node].concat(node.getChildMeshes?.(false) ?? []).filter(m => m.getTotalVertices?.() > 0 && m.isEnabled());
            if (meshes.length)
                state.layer.addSelection(meshes);
        }
    }

    /**
     * Called by a mesh element as it builds (and again after a model's parts load): joins the
     * scene's outlines with its `outline` mode, or leaves them.
     */
    static attach(el: GardenElement, scene: Scene) {
        let value = el.getAttribute("outline");
        let mode = value == null || value == "false" ? null : (value.trim() || "always").toLowerCase();
        let state = mode ? GardenOutline.stateOf(scene) : GardenOutline.scenes.get(scene);
        if (!state)
            return;
        if (!mode) {
            if (state.members.delete(el)) {
                state.shown.delete(el);
                GardenOutline.redraw(state);
            }
            return;
        }
        state.members.set(el, mode);
        let reasons = state.shown.get(el);
        // A new mode: what the old one showed goes.
        if (reasons) {
            for (let why of [...reasons]) if (why != mode && why != "code") reasons.delete(why);
            if (!reasons.size) state.shown.delete(el);
        }
        if (mode == "always")
            GardenOutline.show(state, el, "always", true);
        else
            GardenOutline.redraw(state);
        el.whenDisposed(removed => {
            if (removed) GardenOutline.detach(el, scene);
        });
    }

    /** The element leaves the outlines (removed for good). */
    static detach(el: GardenElement, scene: Scene) {
        let state = GardenOutline.scenes.get(scene);
        if (!state) return;
        state.members.delete(el);
        if (state.hovered == el) state.hovered = null;
        if (state.shown.delete(el))
            GardenOutline.redraw(state);
    }

    /** Outlines an element (which has `outline`) from code, or takes that away. */
    static set(el: GardenElement, on: boolean) {
        let scene = el.getScene();
        let state = scene && GardenOutline.scenes.get(scene);
        if (state?.members.has(el))
            GardenOutline.show(state, el, "code", on);
    }

    /** The elements outlined in a scene now. */
    static outlined(scene: Scene): GardenElement[] {
        return [...(GardenOutline.scenes.get(scene)?.shown.keys() ?? [])];
    }
}
