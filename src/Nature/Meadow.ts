import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Scene } from "@babylonjs/core/scene";
import { seededRandom } from "../Utils/noise";

/** The meadow's grass when nothing else gives it shades: fresh greens, a few gone pale. */
export const MeadowGrassShades = ["#3f6a26", "#4f7a2c", "#5e8a34", "#6f9a3e", "#7fa848", "#93b45a", "#a7b86a"];

/** Wild flowers: poppy red, cornflower blue, buttercup yellow, ox-eye white and a field-scabious mauve. */
export const MeadowFlowerColours = ["#c8281e", "#4a6fd8", "#f2c81e", "#f4f1e8", "#9a6fc0"];

/** How {@link grassTuftTexture} and {@link flowerTuftTexture} draw. */
export interface TuftOptions {
    /** The blades' shades, picked at random. Default {@link MeadowGrassShades}. */
    shades?: string[];
    /** How many blades. Default 70 for grass, 26 under the flowers. */
    blades?: number;
    seed?: number;
}

/** Thin tapering blades rising from the card's bottom middle, leaning out, darker at their feet. */
function drawBlades(ctx: CanvasRenderingContext2D, size: number, rand: () => number, shades: string[], blades: number) {
    for (let i = 0; i < blades; i++) {
        let baseX = size / 2 + (rand() - 0.5) * size * 0.55;
        let height = size * (0.45 + rand() * 0.53);
        let lean = (rand() - 0.5) * size * 0.5 + (baseX - size / 2) * 0.6;
        let width = 2 + rand() * 3.5;
        let tipX = baseX + lean, tipY = size - height;
        let bendX = baseX + lean * 0.25, bendY = size - height * 0.55;
        let shade = shades[Math.floor(rand() * shades.length)];
        let fill = ctx.createLinearGradient(0, size, 0, tipY);
        fill.addColorStop(0, "#26401a");
        fill.addColorStop(0.35, shade);
        fill.addColorStop(1, shade);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(baseX - width, size);
        ctx.quadraticCurveTo(bendX - width * 0.6, bendY, tipX, tipY);
        ctx.quadraticCurveTo(bendX + width * 0.6, bendY, baseX + width, size);
        ctx.closePath();
        ctx.fill();
    }
}

/** A canvas as a texture with its transparent parts cut away (a PNG with `hasAlpha`, as {@link leafTexture}). */
function cardTexture(scene: Scene, canvas: HTMLCanvasElement): Texture {
    let texture = new Texture(canvas.toDataURL("image/png"), scene);
    texture.hasAlpha = true;
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    return texture;
}

/**
 * A tuft of grass on a transparent card, drawn in code: blades of mixed greens rising from the
 * card's bottom middle. For {@link tuftCard}s, as `<garden-meadow>` plants them.
 *
 * @example
 * ```ts
 * const card = tuftCard(scene, "grass", 0.6, 0.45);
 * card.material = leafMaterial(scene, grassTuftTexture(scene, { seed: 2 }), "grass");
 * ```
 *
 * @category Nature
 */
export function grassTuftTexture(scene: Scene, options: TuftOptions = {}): Texture {
    let size = 256;
    let canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    drawBlades(canvas.getContext("2d"), size, seededRandom(options.seed ?? 3), options.shades ?? MeadowGrassShades, options.blades ?? 70);
    return cardTexture(scene, canvas);
}

/**
 * Wild flowers in a tuft of grass, on a transparent card: a few stems, each topped with a head of
 * petals in `colour` round a yellow eye (a dark one on a red flower, as a poppy's), standing over
 * the blades.
 *
 * @example
 * ```ts
 * const poppies = flowerTuftTexture(scene, "#c8281e", { seed: 4 });
 * ```
 *
 * @category Nature
 */
export function flowerTuftTexture(scene: Scene, colour: string, options: TuftOptions = {}): Texture {
    let size = 256;
    let canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    let ctx = canvas.getContext("2d");
    let rand = seededRandom(options.seed ?? 7);
    let shades = options.shades ?? MeadowGrassShades;
    drawBlades(ctx, size, rand, shades, options.blades ?? 26);
    let petal = Color3.FromHexString(colour);
    let red = petal.r > 0.6 && petal.g < 0.35 && petal.b < 0.35;
    let heads = 3 + Math.floor(rand() * 4);
    for (let i = 0; i < heads; i++) {
        let baseX = size / 2 + (rand() - 0.5) * size * 0.3;
        let x = size / 2 + (rand() - 0.5) * size * 0.75, y = size * (0.06 + rand() * 0.4);
        ctx.strokeStyle = "#4c6e2a";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(baseX, size);
        ctx.quadraticCurveTo(baseX + (x - baseX) * 0.2, (size + y) / 2, x, y);
        ctx.stroke();
        let radius = 11 + rand() * 8, petals = 5 + Math.floor(rand() * 3), turn = rand() * Math.PI;
        ctx.fillStyle = colour;
        for (let p = 0; p < petals; p++) {
            let a = turn + (p / petals) * Math.PI * 2;
            ctx.beginPath();
            ctx.ellipse(x + Math.cos(a) * radius * 0.55, y + Math.sin(a) * radius * 0.45, radius * 0.55, radius * 0.32, a, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = red ? "#2a1a14" : "#e8b818";
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.25, 0, Math.PI * 2);
        ctx.fill();
    }
    return cardTexture(scene, canvas);
}

/**
 * Two cards crossed at right angles, `width` across and `height` tall, standing on y = 0: the shape a
 * tuft of grass or flowers is drawn on. Its normals point up, so a tuft is lit as the ground under it
 * is, whichever way it's turned. Give it a material with its back faces drawn (`leafMaterial`).
 *
 * @category Nature
 */
export function tuftCard(scene: Scene, name: string, width: number, height: number): Mesh {
    let w = width / 2, positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
    for (let [dx, dz] of [[1, 0], [0, 1]]) {
        let at = positions.length / 3;
        positions.push(-w * dx, 0, -w * dz, w * dx, 0, w * dz, w * dx, height, w * dz, -w * dx, height, -w * dz);
        uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
    let data = new VertexData();
    Object.assign(data, { positions, uvs, normals, indices });
    let mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    mesh.isPickable = false;
    return mesh;
}
