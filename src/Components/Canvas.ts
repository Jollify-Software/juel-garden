import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector2 } from "@babylonjs/core/Maths/math.vector";
import { customElement, property } from 'lit/decorators.js';
import { Vector2Convert } from '../Converters/Vector2Convert';
import { GardenMesh } from "../GardenMesh";

/**
 * Draws onto a `DynamicTexture` and applies it as the mesh's diffuse texture
 * -- either its own plane (built here) or, when nested inside another mesh
 * element, that parent's surface. Use this (not `<garden-text>`, which is a
 * screen-space HUD row inside `<garden-info>`) for text or SVG drawn directly
 * onto a mesh's own surface in-world.
 *
 * Attributes: `content` (`"text"|"svg"`), `font`, `background`, `foreground`
 * (space-separated per-line colours for multi-line text), `point` (a
 * `Vector2` draw origin), `canvas` (a `Vector2` texture size, default
 * `512 256`), `lighting="false"` (unlit: the canvas shows its own colours
 * whichever way the scene's light falls, so a sign's white words stay white,
 * as `<garden-material lighting="false">` and `texture="html"`'s `html-unlit`
 * do; without it the surface is lit like any other, as before). Text content
 * is the element's own text/SVG markup.
 *
 * @category Components
 */
@customElement("garden-canvas")
export class GardenCanvas extends GardenMesh {
    @property() content: string;
    @property() font: string;
    @property() background: string;
    @property() foreground: string;
    @property({ converter: Vector2Convert.fromString }) point: Vector2;
    @property({ converter: Vector2Convert.fromString }) canvas: Vector2;
    /** `"false"`: unlit, the canvas in its own colours (a sign); anything else, or none: lit, as before. */
    @property() lighting: string;

    fontSize: number;

    constructor() {
        super();
        this.content = "text";
        this.font = "bold 44px monospace";
        this.background = "transparent";
        this.foreground = "red";
        this.point = new Vector2();
        this.canvas = new Vector2(512, 256);
    }

    /** The texture the last build drew on. */
    private drawn: DynamicTexture;
    /** This canvas turned its material's lighting off (`lighting="false"`), so it turns it on again when that goes. */
    private madeUnlit = false;
    /** The material's emissive colour before this canvas made it unlit. */
    private litEmissive: Color3;

    updated() {
        setTimeout(() => {
        let scene = this.getScene();
        let mesh: Mesh;
        if ('mesh' in this.parentElement) {
            mesh = (<GardenMesh>this.parentElement).mesh;
        } else {
            let options = this.buildOptions();
            options['sideOrientation'] = Mesh.DOUBLESIDE
            this.setMesh(
                MeshBuilder.CreatePlane(this.id ?? "canvas", options, scene)
            );
            mesh = this.mesh;
        }

        let mat: StandardMaterial;
        if (mesh.material) {
            mat = mesh.material as StandardMaterial;
        } else {
            mat = new StandardMaterial('mat', scene);
            mesh.material = mat;
        }
        // Built again for a change, the last build's texture goes (on a mesh's material it
        // would otherwise stay in the scene, one more per change).
        if (this.drawn && scene.textures.includes(this.drawn))
            this.drawn.dispose();
        let canvas = this.drawn = new DynamicTexture('canvas', {
            width: this.canvas.x,
            height: this.canvas.y
        }, scene);
        mat.diffuseTexture = canvas;
        // Unlit, a StandardMaterial is its emissive colour × the diffuse texture: white emissive shows the
        // canvas as drawn (white words stay white, the background its own colour), as `html-unlit` does. The
        // texture stays diffuse, so a transparent background still cuts out.
        if (this.lighting == "false") {
            if (!this.madeUnlit)
                this.litEmissive = mat.emissiveColor.clone();
            mat.disableLighting = true;
            mat.emissiveColor = Color3.White();
            this.madeUnlit = true;
        } else if (this.madeUnlit) {
            mat.disableLighting = false;
            mat.emissiveColor = this.litEmissive;
            this.madeUnlit = false;
        }
        if (this.background == "transparent") {
            canvas.hasAlpha = true;
        }

        let fontParts = this.font.split(' ');
        for (let f of fontParts) {
            if (f.endsWith("px")) {
                this.fontSize = parseFloat(f);
            }
        }

        this.drawOnCanvas(canvas);

        super.updated();
    });
    }

    /** The text content's lines, from `point` down, each in its `foreground` colour; the first clears to `background`. */
    private drawLines(canvas: DynamicTexture) {
        let lines = this.textContent.trim().split('\n');
        // A copy: moving `point` itself put the text lower on every rebuild.
        let p = this.point.clone();
        p.y += 50;
        let colours = this.foreground.split(' ');
        for (var i = 0; i < lines.length; i++) {
            let txt = lines[i].trim();
            let clear = i == 0 ? this.background : null;
            canvas.drawText(txt, p.x + 10, p.y, this.font,
                colours && colours[i] ? colours[i] : this.foreground, clear, true, true);
            p.y += this.fontSize;
        }
    }

    /**
     * A web font (`font` naming an `@font-face` family, such as a brand's font on a sign) that hasn't loaded yet
     * draws in the fallback, and a canvas doesn't redraw by itself: once the font has loaded, the same texture is
     * cleared and drawn again, unless a rebuild or another font has replaced it meanwhile. A font already there,
     * or one the page doesn't declare, draws once, as before.
     */
    private redrawWhenFontLoads(canvas: DynamicTexture) {
        const fonts = typeof document != 'undefined' ? document.fonts : undefined;
        if (!fonts) return;
        const font = this.font, text = this.textContent.trim() || ' ';
        let ready = true;
        try { ready = fonts.check(font, text); } catch { return; }
        if (ready) return;
        fonts.load(font, text).then(() => {
            if (this.drawn !== canvas || this.font !== font || !this.isConnected) return;
            const size = canvas.getSize();
            canvas.getContext().clearRect(0, 0, size.width, size.height);
            this.drawLines(canvas);
        }).catch(() => { /* the fallback stays */ });
    }

    drawOnCanvas(canvas: DynamicTexture) {
        switch (this.content) {
            case 'text':
                this.drawLines(canvas);
                this.redrawWhenFontLoads(canvas);
                break;
            case 'svg':
                var svg = new Blob([this.innerHTML], {type: 'image/svg+xml'});
                var DOMURL = window.URL || window.webkitURL;
                let ctx = canvas.getContext();
                var url = DOMURL.createObjectURL(svg);
                let img = new Image();
                img.onload = () => {
                    if (this.background == "transparent") {
                        ctx.clearRect(0, 0, this.canvas.x, this.canvas.y);
                    } else {
                        ctx.fillStyle = this.background;
                        ctx.fillRect(0, 0, this.canvas.x, this.canvas.y);
                    }
                   ctx.drawImage(img, this.point.x, this.point.y);
                   canvas.update();
                   DOMURL.revokeObjectURL(url);
                }
                img.src = url;
                break;
        }
    }
    
}