import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { customElement, property } from "lit/decorators.js";
import { GardenMesh } from "../GardenMesh";
import { cssColour as colourOf } from "../Utils/cssColour";

/**
 * A framed picture, to hang on a wall (Jollify's "Picture on a wall", WALL-PICTURE-PLAN WP1): a gallery's painting, a
 * museum's photograph, a poster in a hall. Its back is on the element's origin and its face towards -z (as
 * `<garden-word-art>` faces), so `position` is a point on the wall's surface and `rotation` turns it to face the room.
 *
 * Attributes:
 * - `src`: the picture's URL (same origin, or one that allows CORS).
 * - `width`: the picture's width in metres, inside the frame (default 1).
 * - `height`: its height in metres; left out, the picture's own shape sets it (a picture that can't be read: three
 *   quarters of the width).
 * - `frame`: the frame's colour (default a dark wood brown, `#3b2a1a`); `none` for no frame (a poster).
 * - `frame-width`: how wide the frame is round the picture, in metres (default 0.05).
 * - `depth`: how far it stands out from the wall, in metres (default 0.04).
 * - `label`: words on a small card under the picture's right-hand corner (its name, as a museum's label gives it).
 * - plus the common {@link GardenMesh} set: `position`, `rotation`, `scale`…
 *
 * The picture is lit by the scene and glows a little of its own, so it reads in a dim room. Fires
 * `garden-picture-ready` (detail `{ width, height }`: the picture's size inside the frame, in metres) once built, and
 * `garden-model-error` (detail `{ error }`) when the picture can't be read: the frame is built round a plain grey
 * picture then. `element.whenReady` resolves after either.
 * @example
 * ```html
 * <garden-picture src="pictures/harbour.jpg" width="1.2" label="The Harbour, 1898" position="0 1.6 4.9"></garden-picture>
 * ```
 * @category Components
 */
@customElement("garden-picture")
export class GardenPicture extends GardenMesh {
    /** The default frame colour: a dark wood. */
    static readonly DefaultFrame = "#3b2a1a";
    /** The label card's size, in metres. */
    static readonly LabelWidth = 0.3;
    static readonly LabelHeight = 0.11;

    @property() src: string;
    @property({ type: Number }) width = 1;
    @property({ type: Number }) height: number;
    @property() frame: string;
    @property({ type: Number, attribute: "frame-width" }) frameWidth = 0.05;
    @property({ type: Number }) depth = 0.04;
    @property() label: string;

    /** The picture's size inside the frame as built, in metres. */
    size: { width: number, height: number } | null = null;
    private loading = 0;

    async updated(changed?: Map<string, unknown>) {
        if (changed && !["src", "width", "height", "frame", "frameWidth", "depth", "label"].some(k => changed.has(k)) && this.mesh) {
            super.updated();
            return;
        }
        const ticket = ++this.loading;
        this.beginBuild();
        const scene = this.getScene();
        let texture: Texture | null = null, error: unknown = null;
        try {
            if (!this.src) throw new Error("no src");
            texture = await loadTexture(new URL(this.src, document.baseURI).href, scene);
        } catch (e) {
            error = e;
        }
        try {
            if (ticket !== this.loading) { texture?.dispose(); return; }
            const width = this.width > 0 ? this.width : 1;
            const shape = texture?.getSize();
            const height = this.height > 0 ? this.height : shape?.width ? width * shape.height / shape.width : width * 0.75;
            this.size = { width, height };
            this.setMesh(this.build(scene, texture, width, height));
            super.updated();
            if (error) {
                console.warn(`<garden-picture> couldn't show "${this.src}": ${error}`);
                this.dispatchEvent(new CustomEvent("garden-model-error", { detail: { error } }));
            } else this.dispatchEvent(new CustomEvent("garden-picture-ready", { detail: { width, height } }));
        } finally {
            if (ticket === this.loading) this.endBuild();
        }
    }

    /** The frame (or, with none, the picture itself) with the picture and the label on it. */
    private build(scene: Scene, texture: Texture | null, width: number, height: number): Mesh {
        const name = this.id || "picture";
        const framed = (this.frame ?? "").trim().toLowerCase() !== "none";
        const rim = framed ? Math.max(this.frameWidth, 0) : 0;
        const depth = Math.max(this.depth > 0 ? this.depth : 0.04, 0.005);

        const picture = MeshBuilder.CreatePlane(`${name}-picture`, { width, height }, scene);
        const look = new StandardMaterial(`${name}-picture`, scene);
        if (texture) look.diffuseTexture = texture;
        else look.diffuseColor = new Color3(0.6, 0.6, 0.6);
        // A little light of its own, so a picture reads on a wall the lights barely reach; specular off (no glare).
        look.emissiveColor = new Color3(0.25, 0.25, 0.25);
        look.specularColor = Color3.Black();
        picture.material = look;

        let root: Mesh;
        if (framed) {
            root = MeshBuilder.CreateBox(name, { width: width + 2 * rim, height: height + 2 * rim, depth }, scene);
            // The box is centred on its middle: its back on the origin, its face `depth` in front (-z).
            root.bakeTransformIntoVertices(Matrix.Translation(0, 0, -depth / 2));
            const wood = new StandardMaterial(`${name}-frame`, scene);
            wood.diffuseColor = colourOf(this.frame, Color3.FromHexString(GardenPicture.DefaultFrame));
            wood.specularColor = new Color3(0.1, 0.1, 0.1);
            root.material = wood;
            picture.parent = root;
            // Just in front of the frame's face, so the two never fight for the same pixels.
            picture.position.z = -depth - 0.002;
        } else {
            root = picture;
            root.name = name;
            root.bakeTransformIntoVertices(Matrix.Translation(0, 0, -depth));
        }

        const words = (this.label ?? "").trim();
        if (words) {
            const card = labelCard(scene, `${name}-label`, words);
            card.parent = root;
            const w = GardenPicture.LabelWidth, h = GardenPicture.LabelHeight;
            // Under the picture's right-hand corner, a little clear of the frame, flat on the wall.
            card.position.set(width / 2 + rim - w / 2, -(height / 2 + rim) - 0.04 - h / 2, -0.006);
        }
        return root;
    }
}

/** Loads a picture as a texture; rejects when it can't be read. */
function loadTexture(url: string, scene: Scene): Promise<Texture> {
    return new Promise((resolve, reject) => {
        const texture: Texture = new Texture(url, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE,
            () => resolve(texture),
            (message, exception) => { texture.dispose(); reject(new Error(message || String(exception ?? "not loaded"))); });
    });
}

/** A small white card with `words` on it in dark letters, as large as fits: a museum's label. */
function labelCard(scene: Scene, name: string, words: string): Mesh {
    const w = GardenPicture.LabelWidth, h = GardenPicture.LabelHeight;
    const card = MeshBuilder.CreatePlane(name, { width: w, height: h }, scene);
    const px = 512, py = Math.round(px * h / w);
    const texture = new DynamicTexture(name, { width: px, height: py }, scene, true);
    const context = texture.getContext() as unknown as CanvasRenderingContext2D;
    context.fillStyle = "#fbfaf6";
    context.fillRect(0, 0, px, py);
    // Up to two lines, broken at a space, the font as big as lets the longer fit.
    const lines = twoLines(words);
    let size = Math.floor(py / (lines.length === 1 ? 2.2 : 3));
    const fits = () => { context.font = `${size}px Georgia, 'Times New Roman', serif`; return lines.every(l => context.measureText(l).width <= px * 0.9); };
    while (size > 10 && !fits()) size -= 2;
    context.fillStyle = "#2b2b2b";
    context.textAlign = "left";
    context.textBaseline = "middle";
    lines.forEach((line, i) => context.fillText(line, px * 0.05, py * (lines.length === 1 ? 0.5 : 0.33 + i * 0.36)));
    texture.update();
    const look = new StandardMaterial(name, scene);
    look.diffuseTexture = texture;
    look.emissiveColor = new Color3(0.3, 0.3, 0.3);
    look.specularColor = Color3.Black();
    card.material = look;
    return card;
}

/** Words as one line, or two broken at the space nearest the middle (a long name). */
function twoLines(words: string): string[] {
    if (words.length <= 28) return [words];
    const middle = words.length / 2;
    let best = -1;
    for (let i = 0; i < words.length; i++) if (words[i] === " " && (best < 0 || Math.abs(i - middle) < Math.abs(best - middle))) best = i;
    return best < 0 ? [words] : [words.slice(0, best), words.slice(best + 1)];
}

