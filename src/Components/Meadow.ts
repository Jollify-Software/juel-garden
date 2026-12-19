import { Material } from "@babylonjs/core/Materials/material";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { customElement, property } from "lit/decorators.js";
import { GardenElement } from "../GardenElement";
import { GardenMesh } from "../GardenMesh";
import { flowerTuftTexture, grassTuftTexture, MeadowFlowerColours, tuftCard } from "../Nature/Meadow";
import { leafMaterial } from "../Nature/Trees";
import { seededRandom } from "../Utils/noise";

/**
 * Long grass and wild flowers over an area: tufts drawn in code ({@link grassTuftTexture},
 * {@link flowerTuftTexture}) on crossed cards, planted as thin instances, so tens of thousands
 * cost a draw call per kind. The flowers grow in drifts, each drift mostly one colour, as in a
 * real meadow. A visitor walks through it; it takes no clicks.
 *
 * Attributes: `width` and `depth` (the area, centred on `position`; default 20 by 20, or the whole
 * of `ground`), `ground` (a selector for a `<garden-ground>` or `<garden-height-map>`: the tufts
 * stand on it), `density` (tufts per square metre, default 3), `flowers` (the share of tufts that
 * are flowers, 0–1, default 0.15), `height` (a tuft's height in metres, default 0.45; each varies
 * round it), `grass-colours` and `flower-colours` (`#rrggbb` values separated by spaces), `seed`,
 * and `clear`: rectangles where nothing grows, `minX minZ maxX maxZ` in the scene's own
 * coordinates, separated by commas (a building's footprint, a path), so grass doesn't come up
 * through a floor. At most {@link GardenMeadow.MaxTufts} tufts: a bigger area is planted thinner.
 *
 * The planted kinds are `element.grass` and `element.flowerKinds` (meshes with thin instances, under
 * `getNode()`); `element.planted` counts them.
 *
 * @example
 * ```html
 * <garden-meadow ground="#field" density="4" flowers="0.2" clear="-5 -5 5 5"></garden-meadow>
 * <garden-meadow position="10 0 0" width="12" depth="8" flower-colours="#c8281e #f2c81e" seed="3"></garden-meadow>
 * ```
 *
 * @category Components
 */
@customElement("garden-meadow")
export class GardenMeadow extends GardenElement {
    /** The most tufts one meadow plants. */
    static MaxTufts = 60000;

    @property({ type: Number }) width: number;
    @property({ type: Number }) depth: number;
    @property() ground: string;
    @property({ type: Number }) density: number;
    @property({ type: Number }) flowers: number;
    @property({ type: Number }) height: number;
    @property({ type: Number }) seed: number;
    @property() clear: string;

    /** The grass tufts: one card, thin-instanced. */
    grass: Mesh = null;
    /** The flower tufts, one mesh per colour. */
    flowerKinds: Mesh[] = [];
    /** How many of each were planted. */
    planted = { grass: 0, flowers: 0 };

    protected unbuild() {
        this.disposeMeadow();
        super.unbuild();
    }

    protected dispose() {
        this.disposeMeadow();
        super.dispose();
    }

    /** Planted on the ground where it is, so under a new parent it's planted again. */
    protected moved() {
        this.disposeMeadow();
        this.updated();
    }

    private disposeMeadow() {
        let materials = new Set<Material>();
        for (let mesh of [this.grass, ...this.flowerKinds])
            if (mesh) {
                if (mesh.material) materials.add(mesh.material);
                mesh.dispose(false, false);
            }
        for (let material of materials)
            material.dispose(false, true);
        this.node?.dispose();
        this.node = null;
        this.grass = null;
        this.flowerKinds = [];
        this.planted = { grass: 0, flowers: 0 };
    }

    async updated() {
        let scene = this.getScene();
        if (!scene || this.node) return;
        this.beginBuild();
        try {
            let ground: Mesh & { getHeightAtCoordinates?(x: number, z: number): number } = null;
            if (this.ground) {
                await GardenElement.whenDocumentReady();
                let [groundEl] = await GardenElement.resolveReady<GardenMesh>(this.ground);
                ground = groundEl?.mesh;
                if (!ground)
                    console.warn(`<garden-meadow ground="${this.ground}"> names no ground; planting on the flat.`);
            }
            let box = ground?.getBoundingInfo().boundingBox;
            let centre = this.position?.clone()
                ?? (box ? new Vector3(box.centerWorld.x, 0, box.centerWorld.z) : Vector3.Zero());
            let width = this.width > 0 ? this.width : box ? box.maximumWorld.x - box.minimumWorld.x : 20;
            let depth = this.depth > 0 ? this.depth : box ? box.maximumWorld.z - box.minimumWorld.z : 20;
            let density = this.density >= 0 ? this.density : 3;
            let share = Math.min(1, Math.max(0, this.flowers >= 0 ? this.flowers : 0.15));
            let height = this.height > 0 ? this.height : 0.45;
            let seed = this.seed ?? 1;
            let clear = this.clearings();
            let heightAt = (x: number, z: number) => {
                let y = ground?.getHeightAtCoordinates?.(x, z);
                return Number.isFinite(y) ? y : (ground ? box.maximumWorld.y : centre.y);
            };

            let node = this.node = new TransformNode(this.id || "meadow", scene);
            (<any>node).element = this;
            node.position.copyFrom(centre);

            let grassShades = this.colours("grass-colours");
            let flowerColours = this.colours("flower-colours") ?? MeadowFlowerColours;
            let card = (name: string, texture: ReturnType<typeof grassTuftTexture>) => {
                let mesh = tuftCard(scene, name, height * 1.3, height);
                let material = leafMaterial(scene, texture, name);
                // Its normals point up on both faces: two-sided lighting would turn them down on the back, and darken it.
                material.twoSidedLighting = false;
                mesh.material = material;
                mesh.parent = node;
                (<any>mesh).element = this;
                return mesh;
            };
            this.grass = card("meadow-grass", grassTuftTexture(scene, { seed: seed + 2, shades: grassShades }));
            this.flowerKinds = flowerColours.map((colour, i) =>
                card(`meadow-flowers-${i}`, flowerTuftTexture(scene, colour, { seed: seed * 5 + i, shades: grassShades })));

            // An even scatter: one tuft in each cell of a grid, somewhere in it.
            let wanted = width * depth * density;
            let cell = Math.sqrt(width * depth / Math.min(wanted, GardenMeadow.MaxTufts));
            if (wanted > GardenMeadow.MaxTufts)
                console.warn(`<garden-meadow>: ${Math.round(wanted)} tufts is too many; planting ${GardenMeadow.MaxTufts} over the area.`);
            let rand = seededRandom(seed * 7919 + 11);
            // Drifts: where flowers grow, and which colour, change slowly across the meadow.
            let phase = [rand(), rand(), rand(), rand()].map(p => p * 100);
            let drift = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.11 + phase[0]) * Math.sin(z * 0.13 + phase[1]);
            let hue = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.045 + z * 0.03 + phase[2]) * Math.cos(z * 0.05 - x * 0.02 + phase[3]);
            let grassAt: number[] = [], flowersAt: number[][] = flowerColours.map(() => []);
            let matrix = new Matrix(), turn = new Quaternion(), scale = new Vector3(), at = new Vector3();
            if (Number.isFinite(cell) && cell > 0)
                for (let gx = -width / 2; gx < width / 2; gx += cell)
                    for (let gz = -depth / 2; gz < depth / 2; gz += cell) {
                        let x = gx + rand() * cell, z = gz + rand() * cell;
                        let s = 0.7 + rand() * 0.6, tall = 0.8 + rand() * 0.45, yaw = rand() * Math.PI * 2, pick = rand(), colourPick = rand();
                        if (x > width / 2 || z > depth / 2) continue;
                        let wx = centre.x + x, wz = centre.z + z;
                        if (clear.some(([x0, z0, x1, z1]) => wx >= x0 && wx <= x1 && wz >= z0 && wz <= z1)) continue;
                        Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, turn);
                        scale.set(s, s * tall, s);
                        at.set(x, heightAt(wx, wz) - centre.y, z);
                        Matrix.ComposeToRef(scale, turn, at, matrix);
                        let flower = flowerColours.length && pick < share * 2 * drift(wx, wz);
                        let list = flower
                            ? flowersAt[Math.min(flowerColours.length - 1, Math.floor((hue(wx, wz) * 0.7 + colourPick * 0.3) * flowerColours.length))]
                            : grassAt;
                        for (let i = 0; i < 16; i++) list.push(matrix.m[i]);
                    }

            let plant = (mesh: Mesh, matrices: number[]) => {
                if (!matrices.length) {
                    mesh.setEnabled(false);
                    return 0;
                }
                mesh.thinInstanceSetBuffer("matrix", new Float32Array(matrices), 16, true);
                mesh.thinInstanceRefreshBoundingInfo(false);
                mesh.freezeWorldMatrix();
                return matrices.length / 16;
            };
            this.planted.grass = plant(this.grass, grassAt);
            this.planted.flowers = this.flowerKinds.reduce((n, mesh, i) => n + plant(mesh, flowersAt[i]), 0);
        } finally {
            this.endBuild();
        }
    }

    /** An attribute's `#rrggbb` list, or undefined for the default. */
    private colours(name: string): string[] {
        let list = (this.getAttribute(name) ?? "").trim().split(/[\s,]+/).filter(c => /^#[0-9a-f]{6}$/i.test(c));
        return list.length ? list : undefined;
    }

    /** `clear` as `[minX, minZ, maxX, maxZ]` rectangles; a malformed one is left out, with a warning. */
    private clearings(): number[][] {
        let rects: number[][] = [];
        for (let part of (this.clear ?? "").split(",").map(p => p.trim()).filter(Boolean)) {
            let n = part.split(/\s+/).map(Number);
            if (n.length != 4 || n.some(v => !Number.isFinite(v))) {
                console.warn(`<garden-meadow clear>: "${part}" isn't four numbers (minX minZ maxX maxZ); left out.`);
                continue;
            }
            rects.push([Math.min(n[0], n[2]), Math.min(n[1], n[3]), Math.max(n[0], n[2]), Math.max(n[1], n[3])]);
        }
        return rects;
    }
}
