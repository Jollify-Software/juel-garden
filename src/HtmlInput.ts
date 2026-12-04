import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import type { PointerInfo } from "@babylonjs/core/Events/pointerEvents";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import type { GardenMesh } from "./GardenMesh";
import { HtmlQuiz } from "./HtmlQuiz";

/**
 * Taps on a `texture="html"` surface reach its content (`html-input` on the mesh element): a
 * tap, a click or a headset controller's trigger on the mesh (down and up again in place: a
 * drag to look round isn't one) finds the point on the surface, the element of the content drawn
 * there, and dispatches a `click` on it (bubbling, with `clientX`/`clientY` in the content's
 * hidden host), so the content's own `click` listeners work as on a page. The mesh element then
 * fires `garden-html-click` (detail `{ target, x, y }`: the element and the point in CSS pixels
 * of the content box). A quiz in the content (`.garden-quiz`, {@link HtmlQuiz}) is wired up too:
 * its answers are tapped or pointed at, and Space or Enter work it.
 *
 * Content laid out with `html-size` maps straight onto the surface (the texture is that box,
 * scaled); the content's own size works too.
 *
 * @category Core
 */
export class HtmlInput {
    /** The elements with `html-input` whose content is wired, live or not (checked at tap time). */
    private static elements = new Set<GardenMesh>();
    /** One pointer observer per scene. */
    private static observers = new WeakMap<Scene, Observer<PointerInfo>>();
    /** Each element's content, as {@link attach} last saw it. */
    private static contents = new WeakMap<GardenMesh, HTMLElement>();

    /**
     * Wires `element`'s `content` (its HTML texture's, parked in its host): taps on the mesh reach it, and any
     * `.garden-quiz` in it works. Called after each draw; again for the same content it only wires what's new.
     */
    static attach(element: GardenMesh, content: HTMLElement) {
        HtmlInput.contents.set(element, content);
        HtmlInput.elements.add(element);
        const scene = element.getScene();
        if (scene && !HtmlInput.observers.has(scene)) {
            HtmlInput.observers.set(scene, scene.onPointerObservable.add(info => HtmlInput.onPointer(scene, info),
                PointerEventTypes.POINTERDOWN | PointerEventTypes.POINTERUP));
            scene.onDisposeObservable.addOnce(() => HtmlInput.observers.delete(scene));
        }
        for (const quiz of Array.from(content.querySelectorAll<HTMLElement>(".garden-quiz")))
            HtmlQuiz.wire(quiz, element);
        if (content.matches(".garden-quiz"))
            HtmlQuiz.wire(content, element);
    }

    /** The `html-input` element whose mesh `mesh` is (or is part of), if any. */
    static elementOf(mesh: AbstractMesh | null | undefined): GardenMesh | undefined {
        for (const el of Array.from(HtmlInput.elements)) {
            if (!el.isConnected) {
                HtmlInput.elements.delete(el);
                continue;
            }
            if (el.mesh && mesh && (el.mesh == mesh || mesh.isDescendantOf(el.mesh)))
                return el;
        }
        return undefined;
    }

    /** The press under way: where it went down, on which card, and the point picked there. */
    private static down: { id: number; x: number; y: number; time: number; element: GardenMesh; u: number; v: number } | null = null;
    /** A tap moves less than this (CSS pixels) between down and up; more is a drag to look round. */
    static tapSlop = 10;
    /** A tap is up within this (ms) of going down; longer is a hold. */
    static tapMs = 800;

    /**
     * A tap: down on an `html-input` card (the pick made then: a mouse's, a finger's or a controller ray's) and up
     * again near where it went down, soon. Read off POINTERDOWN and POINTERUP, not Babylon's POINTERTAP, which a
     * scene with any unmasked pointer observer (a tour's) holds back for a double-tap's time and can lose.
     */
    private static onPointer(scene: Scene, info: PointerInfo) {
        const e = info.event as PointerEvent;
        if (info.type == PointerEventTypes.POINTERDOWN) {
            HtmlInput.down = null;
            const pick = info.pickInfo?.hit ? info.pickInfo : scene.pick(scene.pointerX, scene.pointerY);
            const element = pick?.hit ? HtmlInput.elementOf(pick.pickedMesh) : undefined;
            const uv = element?.hasAttribute("html-input") ? pick.getTextureCoordinates() : null;
            if (element && uv)
                HtmlInput.down = { id: e?.pointerId ?? 0, x: e?.clientX ?? 0, y: e?.clientY ?? 0, time: performance.now(), element, u: uv.x, v: uv.y };
        } else if (info.type == PointerEventTypes.POINTERUP) {
            const down = HtmlInput.down;
            HtmlInput.down = null;
            if (!down || (e?.pointerId ?? 0) != down.id || performance.now() - down.time > HtmlInput.tapMs
                || Math.hypot((e?.clientX ?? 0) - down.x, (e?.clientY ?? 0) - down.y) > HtmlInput.tapSlop)
                return;
            HtmlInput.clickAt(down.element, down.u, down.v);
        }
    }

    /**
     * A click on `element`'s content at texture point (`u`, `v`) (0 to 1, `v` up, as Babylon's
     * texture coordinates): the element drawn there gets a `click`. Returns it (or null: none there).
     * For tests and hosts with their own picking.
     */
    static clickAt(element: GardenMesh, u: number, v: number): HTMLElement | null {
        const content = HtmlInput.contents.get(element);
        const host = content?.parentElement;
        if (!content || !host)
            return null;
        const box = host.getBoundingClientRect();
        const x = u * box.width, y = (1 - v) * box.height;
        const target = HtmlInput.hit(content, box.left + x, box.top + y);
        if (!target)
            return null;
        target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: box.left + x, clientY: box.top + y }));
        element.dispatchEvent(new CustomEvent("garden-html-click", { detail: { target, x, y }, bubbles: true, composed: true }));
        return target;
    }

    /**
     * The element of `content` drawn at client point (`x`, `y`): the last (innermost, latest drawn) one whose box
     * holds it. Found from the boxes rather than `elementFromPoint`, which skips the hidden host and stops at the
     * window's edge (the content box can be bigger than a phone's screen).
     */
    static hit(content: HTMLElement, x: number, y: number): HTMLElement | null {
        let found: HTMLElement | null = null;
        for (const el of [content, ...Array.from(content.querySelectorAll<HTMLElement>("*"))]) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
                && getComputedStyle(el).display != "none")
                found = el;
        }
        return found;
    }
}
