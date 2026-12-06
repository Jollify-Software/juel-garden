import { Color3 } from "@babylonjs/core/Maths/math.color";
import { ProceduralTexture } from "@babylonjs/core/Materials/Textures/Procedurals/proceduralTexture";
import { BrickProceduralTexture } from "@babylonjs/procedural-textures/brick/brickProceduralTexture";
import { WoodProceduralTexture } from "@babylonjs/procedural-textures/wood/woodProceduralTexture";
import { MarbleProceduralTexture } from "@babylonjs/procedural-textures/marble/marbleProceduralTexture";
import { GrassProceduralTexture } from "@babylonjs/procedural-textures/grass/grassProceduralTexture";
import { RoadProceduralTexture } from "@babylonjs/procedural-textures/road/roadProceduralTexture";
import { CloudProceduralTexture } from "@babylonjs/procedural-textures/cloud/cloudProceduralTexture";
import { FireProceduralTexture } from "@babylonjs/procedural-textures/fire/fireProceduralTexture";
import { StarfieldProceduralTexture } from "@babylonjs/procedural-textures/starfield/starfieldProceduralTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { SubMesh } from "@babylonjs/core/Meshes/subMesh";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import { customElement, property } from "lit/decorators.js";
import { Vector3Convert } from "../Converters/Vector3Convert";
import { GardenElement } from "../GardenElement";
import { layWallFit, WallFit } from "../Utils/Mesh/wallFit";

/**
 * A single texture slot on a <garden-material> parent, e.g.
 * <garden-material slot="inside"><garden-texture src="fresco.jpg" center="0.5 0.4" rotation="90"></garden-texture></garden-material>.
 * Builds a plain Babylon Texture from its own attributes -- it doesn't touch any mesh
 * or material itself, `<garden-material>` reads `.texture` (keyed by `.type`) once this
 * element is built. `center`/`rotation` are exposed as raw values (not applied to the
 * Texture automatically) for a parent mesh that needs to bake them into custom UVs
 * itself -- see GardenRoof's dome, which can't rely on Babylon's default per-mesh UVs.
 *
 * Attributes: `type` (which slot on the parent `<garden-material>` this fills,
 * default `"diffuse"`), `src`, `center` (a `Vector2`-ish offset), `rotation`
 * (degrees), `u-scale`/`v-scale` (repeat count across the mesh face), `size` (the picture's
 * real size in metres, across and up, `"1.5 1"`, one number for both: the repeat is worked out
 * from the mesh that wears it, so bricks are the same size on a short wall and a long one,
 * whatever the mesh's own UV layout; it wins over `u-scale`/`v-scale`),
 * `sampling` (`nearest` for crisp texels -- pixel art, or a lookup table a shader
 * reads -- `bilinear`, or `trilinear`, Babylon's default), `wrap` (`repeat`, the
 * default, `clamp` or `mirror`; two words for u and v), `mipmaps="false"`,
 * `invert-y="false"` (the image the right way up for a glTF-style UV layout, or a
 * lookup table). `level` (its strength, Babylon's `level`, default 1); `uv-set` (which of
 * the mesh's UV sets it reads, 0 the first: a lightmap baked in Blender is usually on the
 * second, `uv-set="1"`). `uniform` (instead of `type`) gives it to a shader material's
 * sampler of that name. `type="lightmap"` with `shadow`: the lightmap darkens what's under it
 * as a shadow map does (Babylon's `useLightmapAsShadowmap`), instead of adding light.
 *
 * `fit`: the picture shown once, whole and centred, keeping its own shape, on the face that wears
 * it, with `background` (a CSS colour, default white, which a material's `colour` then tints)
 * round it, instead of stretched to the face. Drawn onto a canvas the face's shape (measured as
 * `size` is, {@link metresPerUv}) once the picture has loaded, so the edges round it are the
 * background, not the picture's edge pixels smeared. For a face whose UVs run 0..1 across it: a box's
 * (a `<garden-room walls-upright>` wall), a plane's. On a wall whose element says how it lies
 * (`wallFit`: a polygon or round room's walls, a room with `<garden-wall>` slots, a free-standing
 * `<garden-wall>`, a `<garden-box wall>`), the picture is laid on the wall itself instead
 * ({@link layWallFit}): centred on each face, inside and out, upright, at its own shape, as large as fits
 * the face, with the background round it; `turn` does nothing there. `size`, `u-scale` and `v-scale` win
 * over it; without it nothing changes. See {@link fitPicture}.
 *
 * `has-alpha`: the picture's transparent parts are cut out of the face (Babylon's `hasAlpha`).
 *
 * `procedural` (instead of `src`): a picture a shader draws, Babylon's procedural textures --
 * `brick`, `wood`, `marble`, `grass`, `road`, `cloud`, `fire`, `starfield` -- `resolution` pixels
 * square, tuned by `procedural-` attributes after Babylon's own property names
 * (`procedural-number-of-bricks-width="20"`). See {@link procedural}.
 *
 * @category Components
 */
@customElement("garden-texture")
export class GardenTexture extends GardenElement {
    @property() type: string;
    @property() src: string;
    @property({ converter: Vector3Convert.fromString }) center: Vector3;
    // Named `angle` (not `rotation`) -- GardenElement already declares `rotation: Vector3`
    // for positioning this element's own (unused, textures have no node) transform.
    @property({ attribute: "rotation", type: Number }) angle: number;
    // How many times the image repeats across its mesh face, e.g. a small brick-tile
    // photo meant to repeat several times over a wall rather than stretch once across
    // it. Left at Babylon's own default (1, no repeat) when unset.
    @property({ type: Number, attribute: "u-scale" }) uScale: number;
    @property({ type: Number, attribute: "v-scale" }) vScale: number;
    // Degrees to turn the picture on a plain mesh, about its middle. Separate from `rotation`,
    // which only a dome reads (it bakes that into its own UVs): `turn` leaves a dome alone, and unset
    // changes nothing. For a face whose mesh lays the picture sideways: Babylon's box does on its x faces.
    @property({ type: Number }) turn: number;
    // The picture's real size in metres, across and up: see the class comment and fitToSize.
    @property() size: string;
    // Shown once, whole, keeping its shape, with `background` round it: see the class comment and fitPicture.
    @property({ type: Boolean }) fit: boolean;
    @property() background: string;

    @property() sampling: string;
    @property() wrap: string;

    texture: Texture;
    private sizing?: { scene: Scene; observer: Observer<Scene> };
    private fitting?: { scene: Scene; observer: Observer<Scene> };

    /** Babylon's sampling modes and address modes by name. */
    private static samplingModes: { [name: string]: number } = {
        nearest: Texture.NEAREST_SAMPLINGMODE, bilinear: Texture.BILINEAR_SAMPLINGMODE, trilinear: Texture.TRILINEAR_SAMPLINGMODE,
    };
    private static wrapModes: { [name: string]: number } = {
        repeat: Texture.WRAP_ADDRESSMODE, clamp: Texture.CLAMP_ADDRESSMODE, mirror: Texture.MIRROR_ADDRESSMODE,
    };

    get centerU(): number {
        return this.center?.x ?? 0.5;
    }
    get centerV(): number {
        return this.center?.y ?? 0.5;
    }
    get rotationRadians(): number {
        return (this.angle ?? 0) * Math.PI / 180;
    }

    /** The material slots a `type` names (`diffuse` -> `diffuseTexture`). */
    private static slots = ["diffuse", "bump", "reflection", "emissive", "specular", "opacity", "ambient", "lightmap", "refraction"];

    /** Textures a `<garden-texture>` built: disposing a mesh's own material leaves them alone. */
    static owned = new WeakSet<object>();

    updated() {
        let sampling = GardenTexture.samplingModes[(this.sampling ?? "").trim().toLowerCase()] ?? Texture.TRILINEAR_SAMPLINGMODE;
        let texture = this.hasAttribute("procedural") ? this.procedural() : this.fits ? this.fitPicture(sampling) : this.plain(sampling);
        if (this.wrap) {
            let [u, v = u] = this.wrap.trim().toLowerCase().split(/[\s,]+/).map(w => GardenTexture.wrapModes[w] ?? Texture.WRAP_ADDRESSMODE);
            texture.wrapU = u;
            texture.wrapV = v;
        }
        if (this.uScale)
            texture.uScale = this.uScale;
        if (this.vScale)
            texture.vScale = this.vScale;
        if (this.turn)
            texture.wAng = this.turn * Math.PI / 180;
        let level = Number(this.getAttribute("level"));
        if (this.hasAttribute("level") && Number.isFinite(level))
            texture.level = level;
        if (this.hasAttribute("has-alpha") && this.getAttribute("has-alpha") != "false")
            texture.hasAlpha = true;
        let uvSet = Number(this.getAttribute("uv-set"));
        if (this.hasAttribute("uv-set") && Number.isInteger(uvSet) && uvSet >= 0)
            texture.coordinatesIndex = uvSet;
        this.fitToSize(texture);
        this.wearInstead(texture);
    }

    /** Babylon's procedural textures by `procedural`'s name. */
    private static proceduralKinds: { [name: string]: new (name: string, size: number, scene: any) => ProceduralTexture } = {
        brick: BrickProceduralTexture, wood: WoodProceduralTexture, marble: MarbleProceduralTexture,
        grass: GrassProceduralTexture, road: RoadProceduralTexture, cloud: CloudProceduralTexture,
        fire: FireProceduralTexture, starfield: StarfieldProceduralTexture,
    };

    /**
     * `procedural`: a picture drawn by a shader instead of loaded (Babylon's procedural textures):
     * `brick`, `wood`, `marble`, `grass`, `road`, `cloud`, `fire` or `starfield`, `resolution`
     * pixels square (default 256). Its settings are `procedural-` attributes named after Babylon's
     * properties: `procedural-number-of-bricks-width="20"`, `procedural-brick-color="#a03020"`
     * (a number, a `#rrggbb` colour or `"r g b"`).
     */
    private procedural(): Texture {
        let kind = this.getAttribute("procedural").trim().toLowerCase();
        let Kind = GardenTexture.proceduralKinds[kind];
        if (!Kind) {
            console.warn(`<garden-texture procedural="${kind}">: one of ${Object.keys(GardenTexture.proceduralKinds).join(", ")}.`);
            Kind = BrickProceduralTexture;
        }
        let resolution = Number(this.getAttribute("resolution"));
        let texture = new Kind(this.id || kind, resolution > 0 ? resolution : 256, this.getScene());
        for (let attr of Array.from(this.attributes)) {
            if (!attr.name.startsWith("procedural-"))
                continue;
            let key = attr.name.slice("procedural-".length).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            let text = attr.value.trim();
            let words = text.split(/[\s,]+/);
            let value: any = text.startsWith("#") ? Color3.FromHexString(text.slice(0, 7))
                : words.length == 3 && words.every(w => Number.isFinite(Number(w))) ? new Color3(...words.map(Number) as [number, number, number])
                : Number(text);
            if (!(key in texture))
                console.warn(`<garden-texture procedural="${kind}"> has no ${key}.`);
            else if (value instanceof Color3 || Number.isFinite(value))
                (texture as any)[key] = value;
        }
        GardenTexture.owned.add(texture);
        return texture;
    }

    /** The picture as it is, stretched over the face (Babylon's own `Texture`). */
    private plain(sampling: number): Texture {
        let texture = new Texture(this.src, this.getScene(), this.getAttribute("mipmaps") == "false",
            this.getAttribute("invert-y") != "false", sampling);
        GardenTexture.owned.add(texture);
        return texture;
    }

    /** Rebuilt for a change: every material slot holding the old texture gets `texture`. */
    private wearInstead(texture: Texture) {
        let old = this.texture;
        this.texture = texture;
        if (old && old != texture) {
            for (let material of this.getScene()?.materials ?? [])
                for (let type of GardenTexture.slots)
                    if (material[type + "Texture"] == old)
                        material[type + "Texture"] = texture;
            old.dispose();
        }
    }

    /** `fit` asked for (and not `fit="false"`), with no `size`, `u-scale` or `v-scale` to repeat it. */
    get fits(): boolean {
        return this.hasAttribute("fit") && this.getAttribute("fit") != "false"
            && !GardenTexture.parseSize(this.size) && !this.uScale && !this.vScale;
    }

    /** The longest side, in pixels, of a canvas {@link fitPicture} draws (and the least the picture is drawn at). */
    static FIT_MAX = 2048;
    static FIT_MIN = 256;
    static FIT_VECTOR = 1024;

    /**
     * `fit`: a canvas texture the shape of the face that wears it, filled with `background`, with the
     * picture drawn whole and centred on it at its own shape. Starts as the background alone; once the
     * picture has loaded and a mesh wears the texture (looked for each frame, as {@link fitToSize} does,
     * for at most 600 frames), the canvas takes the face's shape and the picture is drawn. A picture
     * that can't be loaded as an image (a `.ktx2`, say) is shown as without `fit`, stretched, with a warning.
     */
    private fitPicture(sampling: number): DynamicTexture {
        let scene = this.getScene();
        if (this.fitting) {
            this.fitting.scene.onBeforeRenderObservable.remove(this.fitting.observer);
            this.fitting = undefined;
        }
        let invertY = this.getAttribute("invert-y") != "false";
        let texture = new DynamicTexture("fit " + this.src, { width: 4, height: 4 }, scene,
            this.getAttribute("mipmaps") != "false", sampling, undefined, invertY);
        GardenTexture.owned.add(texture);
        // Clamped: a repeat would bleed the far edge's background in, which is the same colour, but
        // a picture drawn right to an edge would bleed into the other side.
        texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
        let background = (this.background ?? "").trim() || "white";
        let paint = (width: number, height: number, image?: HTMLImageElement, picture?: { width: number; height: number }, at?: number) => {
            if (texture.getSize().width != width || texture.getSize().height != height)
                texture.scaleTo(width, height);
            let ctx = texture.getContext() as CanvasRenderingContext2D;
            ctx.fillStyle = background;
            ctx.fillRect(0, 0, width, height);
            if (image && picture) {
                ctx.imageSmoothingEnabled = sampling != Texture.NEAREST_SAMPLINGMODE;
                ctx.drawImage(image, at ?? (width - picture.width) / 2, at ?? (height - picture.height) / 2, picture.width, picture.height);
            }
            texture.update(invertY);
        };
        paint(4, 4);

        let image = new Image();
        image.crossOrigin = "anonymous";
        image.onerror = () => {
            if (this.texture != texture)
                return;
            console.warn(`<garden-texture fit>: "${this.src}" couldn't be loaded as a picture, so it is stretched over the face.`);
            let stretched = this.plain(sampling);
            stretched.wrapU = texture.wrapU;
            stretched.wrapV = texture.wrapV;
            stretched.wAng = texture.wAng;
            this.wearInstead(stretched);
        };
        image.onload = () => {
            if (this.texture != texture)
                return;
            // A picture's own size (an SVG with only a viewBox has none: taken as square).
            let iw = image.naturalWidth || 512, ih = image.naturalHeight || 512;
            let quarter = Math.round(((this.turn ?? 0) % 180 + 180) % 180) == 90;
            // The picture at its own size, but at least FIT_MIN (FIT_VECTOR for an SVG, which draws as
            // sharp at any size and is often small: 150 px high, in Chrome, with only a viewBox), and the
            // canvas at most FIT_MAX on its longer side.
            let least = /\.svg([?#]|$)|^data:image\/svg/i.test(this.src.trim()) ? GardenTexture.FIT_VECTOR : GardenTexture.FIT_MIN;
            let grow = Math.max(1, least / Math.max(iw, ih));
            let pw = iw * grow, ph = ih * grow;
            let frames = 0;
            // A wall's mesh the picture was laid on ({@link layWallFit}), and the element that built it: a
            // structure's cut replaces the mesh, and the picture is laid again on the new one.
            let laid: { element: any; mesh: AbstractMesh; kU: number; kV: number } | null = null;
            let lay = (mesh: AbstractMesh, element: any, kU: number, kV: number) => {
                let fit: WallFit | null = element?.wallFit;
                if (!fit)
                    return;
                let material: any = mesh.material;
                layWallFit(mesh as any, fit, iw / ih, kU, kV, index =>
                    GardenTexture.wears(material?.subMaterials ? material.subMaterials[index] : material, texture));
                laid = { element, mesh, kU, kV };
            };
            let observer = scene.onBeforeRenderObservable.add(() => {
                if (this.texture != texture) {
                    scene.onBeforeRenderObservable.remove(observer);
                    return;
                }
                if (laid) {
                    let mesh: AbstractMesh = laid.element.mesh;
                    if (mesh && mesh != laid.mesh && !mesh.isDisposed() && GardenTexture.wornOn(mesh, texture))
                        lay(mesh, laid.element, laid.kU, laid.kV);
                    return;
                }
                let found = GardenTexture.wearer(scene, texture);
                if (!found && ++frames < 600)
                    return;
                let element = (<any>found?.mesh)?.element;
                if (found && element?.wallFit) {
                    // A wall: the picture with a border of background round it, laid on each of its faces
                    // (layWallFit), upright of itself, so `turn` has nothing to do. Watched from here on.
                    let border = Math.round(Math.max(pw, ph) / 8);
                    let shrink = Math.min(1, GardenTexture.FIT_MAX / (Math.max(pw, ph) + 2 * border));
                    let [w, h, b] = [pw, ph, border].map(n => Math.max(1, Math.round(n * shrink)));
                    try {
                        paint(w + 2 * b, h + 2 * b, image, { width: w, height: h }, b);
                    } catch (e) {
                        console.warn(`<garden-texture fit>: "${this.src}" couldn't be drawn (${e}).`);
                    }
                    texture.wAng = 0;
                    lay(found.mesh, element, (w + 2 * b) / w, (h + 2 * b) / h);
                    this.fitted = { width: w + 2 * b, height: h + 2 * b };
                    return;
                }
                scene.onBeforeRenderObservable.remove(observer);
                if (this.fitting?.observer == observer)
                    this.fitting = undefined;
                // The face's shape, across over up as the picture lies on it; with none found, the picture's own.
                let aspect = found ? (quarter ? found.v / found.u : found.u / found.v) : iw / ih;
                if (!isFinite(aspect) || aspect <= 0)
                    aspect = iw / ih;
                let cw = Math.max(pw, ph * aspect), ch = Math.max(ph, pw / aspect);
                let shrink = Math.min(1, GardenTexture.FIT_MAX / Math.max(cw, ch));
                cw = Math.max(1, Math.round(cw * shrink));
                ch = Math.max(1, Math.round(ch * shrink));
                // Whole: as large as fits the canvas, at the picture's shape.
                let scale = Math.min(cw / iw, ch / ih);
                try {
                    paint(cw, ch, image, { width: iw * scale, height: ih * scale });
                } catch (e) {
                    console.warn(`<garden-texture fit>: "${this.src}" couldn't be drawn (${e}).`);
                }
                this.fitted = { width: cw, height: ch };
            });
            this.fitting = { scene, observer };
        };
        image.src = this.src;
        this.fitted = undefined;
        return texture;
    }

    /** With `fit`, the canvas the picture was drawn on, once it has been (for a test or a page to wait on). */
    fitted?: { width: number; height: number };

    /**
     * Metres per unit of UV on the first mesh found wearing `texture` (or, in a multi-material room,
     * every submesh whose material does, measured together), as {@link metresPerUv}; null when none
     * wears it yet.
     */
    static wornBy(scene: Scene, texture: Texture): { u: number; v: number } | null {
        let found = GardenTexture.wearer(scene, texture);
        return found ? { u: found.u, v: found.v } : null;
    }

    /** {@link wornBy}, with the mesh found. */
    static wearer(scene: Scene, texture: Texture): { u: number; v: number; mesh: AbstractMesh } | null {
        for (let mesh of scene.meshes) {
            let material: any = mesh.material;
            if (!material || mesh.isDisposed())
                continue;
            let found: { u: number; v: number } | null = null;
            if (material.subMaterials) {
                // All of them at once: once <garden-structure> has cut a doorway (CSG), a wall's
                // material is on several submeshes, the doorway's small reveal often first. Measured
                // alone, the reveal set the repeat for the whole wall, and stretched it (Ickworth's
                // Rotunda: 1.5 repeats round a 107 m ring); together, the area-weighted median is the wall's.
                let subs = (mesh.subMeshes ?? []).filter(sub => GardenTexture.wears(material.subMaterials[sub.materialIndex], texture));
                if (subs.length)
                    found = GardenTexture.metresPerUv(mesh, subs);
            } else if (GardenTexture.wears(material, texture))
                found = GardenTexture.metresPerUv(mesh);
            if (found)
                return { ...found, mesh };
        }
        return null;
    }

    /** Whether `material` has `texture` in one of its slots. */
    static wears(material: any, texture: Texture): boolean {
        return !!material && GardenTexture.slots.some(type => material[type + "Texture"] == texture);
    }

    /** Whether `mesh`'s material, or one of its submaterials, has `texture`. */
    static wornOn(mesh: AbstractMesh, texture: Texture): boolean {
        let material: any = mesh.material;
        return material?.subMaterials ? material.subMaterials.some((m: any) => GardenTexture.wears(m, texture)) : GardenTexture.wears(material, texture);
    }

    /** `size` as metres across and up, or null when unset or not one or two numbers above 0. */
    static parseSize(size: string | null | undefined): { across: number; up: number } | null {
        let parts = (size ?? "").trim().split(/[\s,]+/).filter(Boolean).map(Number);
        if (parts.length < 1 || parts.length > 2 || parts.some(n => !isFinite(n) || n <= 0))
            return null;
        return { across: parts[0], up: parts[parts.length - 1] };
    }

    /**
     * Metres per unit of UV along u and along v, over the triangles of `subMesh` (or of several
     * submeshes together; all of `mesh`'s when none), in world space: a box face's UVs run 0..1 over
     * the face, a polygon wall's run one per metre, a swept wall's 0..1 along its whole path. The
     * area-weighted median, not the mean: a wall's thin top and ends (and a dome's steep rim, and a
     * doorway's reveal) lay the picture very differently from the faces people look at, and they
     * mustn't pull the answer. Null when the mesh has no UVs or no triangle with any area.
     */
    static metresPerUv(mesh: AbstractMesh, subMesh?: SubMesh | SubMesh[]): { u: number; v: number } | null {
        let positions = mesh.getVerticesData(VertexBuffer.PositionKind), uvs = mesh.getVerticesData(VertexBuffer.UVKind), indices = mesh.getIndices();
        if (!positions || !uvs || !indices)
            return null;
        let world = mesh.computeWorldMatrix(true);
        let at = (i: number) => Vector3.TransformCoordinates(new Vector3(positions![i * 3], positions![i * 3 + 1], positions![i * 3 + 2]), world);
        let ranges = subMesh == null ? [{ start: 0, end: indices.length }]
            : (Array.isArray(subMesh) ? subMesh : [subMesh]).map(s => ({ start: s.indexStart, end: s.indexStart + s.indexCount }));
        let faces: { u: number; v: number; w: number }[] = [];
        for (let { start, end } of ranges)
        for (let t = start; t + 2 < end; t += 3) {
            let [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
            let p0 = at(a), e1 = at(b).subtract(p0), e2 = at(c).subtract(p0);
            let du1 = uvs[b * 2] - uvs[a * 2], dv1 = uvs[b * 2 + 1] - uvs[a * 2 + 1];
            let du2 = uvs[c * 2] - uvs[a * 2], dv2 = uvs[c * 2 + 1] - uvs[a * 2 + 1];
            let det = du1 * dv2 - du2 * dv1, w = Vector3.Cross(e1, e2).length() / 2;
            if (Math.abs(det) < 1e-9 || w < 1e-9)
                continue;
            // How far the surface moves for one unit of u, and of v (the inverse of the UV Jacobian).
            let dPdu = e1.scale(dv2).subtract(e2.scale(dv1)).scale(1 / det);
            let dPdv = e2.scale(du1).subtract(e1.scale(du2)).scale(1 / det);
            faces.push({ u: dPdu.length(), v: dPdv.length(), w });
        }
        if (!faces.length)
            return null;
        let median = (key: "u" | "v") => {
            let sorted = [...faces].sort((a, b) => a[key] - b[key]), half = sorted.reduce((sum, f) => sum + f.w, 0) / 2, run = 0;
            for (let f of sorted)
                if ((run += f.w) >= half)
                    return f[key];
            return sorted[sorted.length - 1][key];
        };
        return { u: median("u"), v: median("v") };
    }

    /**
     * With `size`, sets the repeat from the first mesh found wearing `texture` (or the submesh whose
     * material does, in a multi-material room), measured as {@link metresPerUv}: a box face 4 m wide
     * with a 1.5 m picture repeats it 4 / 1.5 times; a polygon wall, laid in metres, 1 / 1.5 times per
     * unit. Babylon scales the mesh's own u and v before it turns the picture, so with `turn` a
     * quarter (90 or 270), the picture's across runs along v and its up along u. Looked for each
     * frame until a mesh has it, for at most 600 frames (a room builds after its texture).
     */
    private fitToSize(texture: Texture) {
        if (this.sizing) {
            this.sizing.scene.onBeforeRenderObservable.remove(this.sizing.observer);
            this.sizing = undefined;
        }
        let size = GardenTexture.parseSize(this.size), scene = this.getScene();
        if (!size || !scene)
            return;
        let quarter = Math.round(((this.turn ?? 0) % 180 + 180) % 180) == 90;
        let frames = 0;
        let observer = scene.onBeforeRenderObservable.add(() => {
            let found = GardenTexture.wornBy(scene, texture);
            if (found) {
                texture.uScale = found.u / (quarter ? size!.up : size!.across);
                texture.vScale = found.v / (quarter ? size!.across : size!.up);
            }
            if (found || ++frames >= 600) {
                scene.onBeforeRenderObservable.remove(observer);
                if (this.sizing?.observer == observer)
                    this.sizing = undefined;
            }
        });
        this.sizing = { scene, observer };
    }
}
