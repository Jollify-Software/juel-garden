import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import earcut from "earcut";
import { customElement, property } from "lit/decorators.js";
import { GardenMesh } from "../GardenMesh";
import { contourArea, nestContours, readWordArtLetters, readWordArtLook, type WordArtContour, type WordArtLook } from "../Utils/wordArtShapes";

/**
 * A Word art made solid (jollify WORD-ART-PLAN WA7c): the letters of a Word art picture (an SVG made by Juel's
 * `juel.wordArt`, as the Jollify app saves it in `assets/word-art/`), extruded into one mesh, for a venue's sign or a
 * game's title. It reads the outlines the picture already has, so it needs no font.
 *
 * Attributes:
 * - `src`: the picture's URL (same origin, or one that allows CORS).
 * - `height`: the words' height in metres (default 1); the width follows the picture.
 * - `width`: the words' width in metres instead (the height follows), as a sign along a line is sized. With both, the
 *   words are as big as fits in both.
 * - `depth`: how deep the letters are, in metres (default a fifth of the height).
 * - plus the common {@link GardenMesh} set: `position`, `rotation`, `scale`, `physics`… A `colour` (or a
 *   `<garden-material>`) dresses every face in it instead of the picture's colours.
 *
 * The words stand upright on the element's origin (their bottom middle, half their depth in front of it and half
 * behind), their face towards -z, as a sign faces a
 * camera placed in front of it. The face is the recipe's fill (a gradient fill as colours along its angle), front and
 * back; the sides are the 3D edge's colour if it has one, else the fill darkened. An outline, a glow and a shadow are a
 * flat picture's: the scene's own lights and shadows stand for them.
 *
 * Fires `garden-word-art-ready` (detail `{ letters, pieces, holes }`: the solid pieces and the holes through them) once built, `garden-model-error` (detail `{ error }`)
 * when the picture can't be read. `element.whenReady` resolves after either.
 * @example
 * ```html
 * <garden-word-art src="assets/word-art/Summer Fair.svg" height="1" depth="0.2" position="0 2 5"></garden-word-art>
 * ```
 * @category Components
 */
@customElement("garden-word-art")
export class GardenWordArt extends GardenMesh {
    @property() src: string;
    @property({ type: Number }) height = 1;
    @property({ type: Number }) width: number;
    @property({ type: Number }) depth: number;

    /** The recipe read from the picture (null for an SVG with none). */
    look: WordArtLook | null = null;
    private loading = 0;
    private material?: StandardMaterial;

    async updated(changed?: Map<string, unknown>) {
        if (changed && !["src", "height", "width", "depth"].some(k => changed.has(k)) && this.mesh) {
            super.updated();
            return;
        }
        const ticket = ++this.loading;
        this.beginBuild();
        try {
            if (!this.src) throw new Error("no src");
            const response = await fetch(new URL(this.src, document.baseURI).href);
            if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
            const svg = await response.text();
            if (ticket !== this.loading) return;
            this.look = readWordArtLook(svg);
            const letters = readWordArtLetters(svg);
            if (!letters.length) throw new Error("no outlines in it");
            const built = this.build(letters);
            this.setMesh(built.mesh);
            super.updated();
            this.dispatchEvent(new CustomEvent("garden-word-art-ready", { detail: { letters: letters.length, pieces: built.pieces, holes: built.holes } }));
        } catch (error) {
            console.warn(`<garden-word-art> couldn't make "${this.src}": ${error}`);
            this.dispatchEvent(new CustomEvent("garden-model-error", { detail: { error } }));
        } finally {
            if (ticket === this.loading) this.endBuild();
        }
    }

    /** One mesh of every letter's pieces, sized and coloured. */
    private build(letters: WordArtContour[][]): { mesh: Mesh, pieces: number, holes: number } {
        const points = letters.flat(2);
        const minX = Math.min(...points.map(p => p.x)), maxX = Math.max(...points.map(p => p.x));
        const minY = Math.min(...points.map(p => p.y)), maxY = Math.max(...points.map(p => p.y));
        const bw = (maxX - minX) || 1, bh = (maxY - minY) || 1, midX = (minX + maxX) / 2;
        // Metres a picture unit: by the height, the width, or as big as fits in both.
        const byHeight = this.hasAttribute("height") || !(this.width > 0) ? (this.height > 0 ? this.height : 1) / bh : Infinity;
        const byWidth = this.width > 0 ? this.width / bw : Infinity;
        const s = Math.min(byHeight, byWidth);
        const depth = this.depth > 0 ? this.depth : bh * s / 5;
        // ExtrudePolygon lays a shape on x and z, its top at y = 0 and the rest down to y = -depth: the picture's x is x,
        // its up (y down) is z.
        const shape = (c: WordArtContour) => {
            // Its sides face out only for one winding (as <garden-polygon> finds): counter-clockwise in x, z, and a hole
            // the same way (ExtrudePolygon turns a hole's sides itself, to face into the hole). Flipping the picture's
            // y (down) to z (up) turns its winding round, so a contour with a positive area there is clockwise here.
            const v = c.map(p => new Vector3((p.x - midX) * s, 0, (maxY - p.y) * s));
            return contourArea(c) > 0 ? v.reverse() : v;
        };
        const scene = this.getScene();
        const parts: Mesh[] = [];
        let holes = 0;
        for (const letter of letters)
            for (const piece of nestContours(letter)) {
                holes += piece.holes.length;
                parts.push(MeshBuilder.ExtrudePolygon(`${this.id || "word-art"}-piece`, {
                    shape: shape(piece.outer), holes: piece.holes.map(h => shape(h)), depth, updatable: true,
                }, scene, earcut));
            }
        const mesh = parts.length > 1 ? Mesh.MergeMeshes(parts, true, true) : parts[0];
        mesh.name = this.id || "word-art";
        this.stand(mesh, depth);
        if (!this.hasAttribute("colour")) this.paint(mesh, (minX + maxX) / 2, (minY + maxY) / 2, maxX - minX, maxY - minY, s, midX, maxY);
        return { mesh, pieces: parts.length, holes };
    }

    /**
     * Stands the words up: x stays x, the shape's z (up) becomes y, and the top face (+y) faces -z, the depth going
     * back (+z), centred on the origin. A proper turn ((x, y, z) to (x, z, -y)), so the triangles keep their winding.
     */
    private stand(mesh: Mesh, depth: number) {
        for (const kind of [VertexBuffer.PositionKind, VertexBuffer.NormalKind]) {
            const data = mesh.getVerticesData(kind);
            if (!data) continue;
            for (let i = 0; i < data.length; i += 3) {
                const y = data[i + 1], z = data[i + 2];
                data[i + 1] = z;
                data[i + 2] = kind === VertexBuffer.PositionKind ? -y - depth / 2 : -y;
            }
            mesh.setVerticesData(kind, data, true);
        }
        mesh.refreshBoundingInfo();
    }

    /** The picture's colours, as vertex colours: the fill (or its gradient) on front and back, the edge's on the sides. */
    private paint(mesh: Mesh, cx: number, cy: number, bw: number, bh: number, s: number, midX: number, maxY: number) {
        const look = this.look ?? {};
        const fill = colourOf(look.fill, new Color3(0.12, 0.37, 0.55));
        const to = look.gradient ? colourOf(look.gradient.to, fill) : null;
        const side = look.edge ? colourOf(look.edge.colour, fill.scale(0.6)) : fill.scale(0.6);
        // The gradient as Juel draws it (`renderWordArt`): across the words' box at its angle, 0 left to right.
        const t = (look.gradient?.angle || 0) * Math.PI / 180, c = Math.cos(t) / 2, sn = Math.sin(t) / 2;
        const x1 = cx - c * bw, y1 = cy - sn * bh, dx = 2 * c * bw, dy = 2 * sn * bh, len2 = dx * dx + dy * dy || 1;
        const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
        const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
        const colours = new Float32Array(positions.length / 3 * 4);
        for (let v = 0; v < positions.length / 3; v++) {
            let colour = side;
            if (Math.abs(normals[v * 3 + 2]) > 0.5) {
                colour = fill;
                if (to) {
                    // Back to the picture's units (y down) to find how far along the gradient it is.
                    const px = positions[v * 3] / s + midX, py = maxY - positions[v * 3 + 1] / s;
                    const f = Math.min(1, Math.max(0, ((px - x1) * dx + (py - y1) * dy) / len2));
                    colour = Color3.Lerp(fill, to, f);
                }
            }
            colours.set([colour.r, colour.g, colour.b, 1], v * 4);
        }
        mesh.setVerticesData(VertexBuffer.ColorKind, colours);
        if (!this.material || this.material.getScene() !== mesh.getScene()) {
            this.material = new StandardMaterial(`${mesh.name}-colours`, mesh.getScene());
            this.material.diffuseColor = Color3.White();
            this.material.specularColor = new Color3(0.15, 0.15, 0.15);
        }
        mesh.material = this.material;
    }
}

/** A CSS colour as a Babylon colour (a named colour, rgb() and #rgb too), or `otherwise`. */
function colourOf(text: string | undefined, otherwise: Color3): Color3 {
    if (!text) return otherwise;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return /^#[0-9a-f]{6}$/i.test(text) ? Color3.FromHexString(text) : otherwise;
    context.fillStyle = "#010203";
    context.fillStyle = text;
    const value = String(context.fillStyle);
    if (value === "#010203" && text.toLowerCase() !== "#010203") return otherwise;
    if (/^#[0-9a-f]{6}$/i.test(value)) return Color3.FromHexString(value);
    const rgb = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(value);
    return rgb ? new Color3(Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255) : otherwise;
}
