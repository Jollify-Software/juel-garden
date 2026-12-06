import { Node } from "@babylonjs/core/node";
import { StaticSound } from "@babylonjs/core/AudioV2/abstractAudio/staticSound";
import { Tools } from "@babylonjs/core/Misc/tools";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { customElement, property } from "lit/decorators.js";
import { GardenElement } from "../GardenElement";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import "@babylonjs/core/Rendering/edgesRenderer";

/**
 * A positional (or ambient) audio source on Babylon's audio engine
 * (`AudioEngineV2`, see {@link "Components/Scene"!GardenScene.audioEngine}). Inside an element
 * with a mesh or node it is spatial: it follows that mesh every frame, so a
 * voice comes from a guide who is walking about. Directly inside
 * `<garden-scene>` (or with `ambient`) it plays at the same volume
 * everywhere.
 *
 * Attributes:
 * - `url`, `loop`, `autoplay`, `volume` (0-1, default 1).
 * - `ref-distance` -- the distance the volume starts to fall at (default 1).
 * - `rolloff` -- how fast it falls (default 1).
 * - `max-distance` (or the older `maxdistance`) -- beyond this it falls no
 *   further; only used by the `linear` model.
 * - `distance-model` -- `inverse`, `linear` or `exponential`. Setting only `max-distance`
 *   picks `linear`, as the old `<garden-sound>` did. **With neither, it's Babylon's own default,
 *   `linear` over 10 km, so the volume hardly falls at all:** for "louder nearer" say
 *   `distance-model="inverse"` or set `max-distance`.
 * - `directional="inner outer"` -- a cone in degrees, for a voice facing
 *   one way: full volume inside `inner`, fading to `directional-volume`
 *   (default 0) at `outer` and beyond. Points the way the parent faces.
 * - `panning` -- `equalpower` (Babylon's default, cheap) or `hrtf` (heard round the head,
 *   above and behind too, best on headphones).
 * - `show` -- draws the cone where it can be heard, for working on a scene: green inside
 *   `inner` (full volume), red out to `outer`, each a cone capped by a slice of a ball as long
 *   as `max-distance` (or `show="metres"`, default 10); without `directional`, one red ball.
 *   It follows the sound, and changes with it.
 * - The distances, the cone and the panning can change while it plays (a script or a
 *   slider setting the attribute); so can `volume` and `loop`.
 * - `play-on`, `stop-on` -- DOM event names that play or stop the sound
 *   when they reach the parent element (e.g. `play-on="garden-near"`, see
 *   {@link Proximity}), so an exhibit talks when you walk up to it with no
 *   code at all.
 * - `ambient` -- never spatial, even inside a mesh.
 * - `sync` -- a group name: sounds with the same `sync` (in the same scene) play
 *   together, sample-accurately -- parts of one piece of music, layers of an engine
 *   noise. With `autoplay` they wait until every one in the group has loaded, then
 *   start at once; `play()`, `stop()`, `pause()` and `resume()` on any one of them act
 *   on the whole group.
 *
 * Script API: {@link play}, {@link stop}, {@link pause}, {@link resume}, {@link group},
 * {@link attachTo} (re-parent it to another element or node), `playing`,
 * and the underlying Babylon {@link sound}. Fires `garden-sound-end`
 * (bubbling) when the sound finishes or is stopped.
 *
 * @example
 * ```html
 * <garden-box id="exhibit" near="#player" near-distance="4">
 *   <garden-sound url="talk.mp3" play-on="garden-near" stop-on="garden-far" ref-distance="2"></garden-sound>
 * </garden-box>
 * ```
 *
 * @category Components
 */
/** A bare attribute or any value but `"false"` is on (the old `loop="true"` still works). */
const flag = { fromAttribute: (value: string) => value != null && value != "false" };

@customElement("garden-sound")
export class GardenSound extends GardenElement {
    @property() url: string;
    @property({ converter: flag }) loop: boolean;
    @property({ converter: flag }) autoplay: boolean;
    @property({ type: Number }) volume: number;

    /** The Babylon sound, once loaded (see {@link whenReady}). */
    sound: StaticSound;

    private _built: string;
    private _listeners: [EventTarget, string, EventListener][] = [];

    /** True while the sound is playing. */
    get playing(): boolean {
        return (this.sound?.activeInstancesCount ?? 0) > 0;
    }

    /** Its `updated()` handles later changes in place. */
    protected get handlesChanges() {
        return true;
    }

    updated() {
        // Changing loop/volume shouldn't reload the file.
        if (this.sound) {
            this.sound.loop = this.loop;
            this.sound.volume = this.volume ?? 1;
            // So do the distances, the cone and the panning: set on the playing sound.
            if (this._spatial)
                this.applySpatial();
        }
        if (!this.url || this._built == this.url)
            return;
        this._built = this.url;
        this.beginBuild();
        this.build(this.url)
            .catch(err => console.error(`<garden-sound> couldn't load ${this.url}`, err))
            .finally(() => this.endBuild());
    }

    private async build(url: string) {
        let sceneEl = this.getSceneEl();
        if (!sceneEl)
            return;
        let audio = await sceneEl.audioEngine();
        await GardenElement.whenDocumentReady();

        let parent = this.parentElement as GardenElement;
        let spatial = !this.hasAttribute("ambient") && parent && parent.localName != "garden-scene"
            && typeof (parent as any).getNode == "function";
        let options: any = { loop: this.loop, volume: this.volume ?? 1, spatialEnabled: spatial };

        let sound = await audio.createSoundAsync(this.id || "sound", url, options);
        if (this._built != url) {
            sound.dispose();
            return;
        }
        this.sound?.dispose();
        this.sound = sound;
        sound.onEndedObservable.add(() => {
            if (!this.playing)
                this.dispatchEvent(new CustomEvent("garden-sound-end", { bubbles: true }));
        });

        this._spatial = spatial;
        if (spatial) {
            // Set after creation: Babylon 8 ignores most spatial* creation options.
            this.applySpatial();
            await parent.whenReady;
            this.attachTo(parent);
        }

        // A new `url` builds again: the last build's listeners go first, so each event plays once.
        this.unlisten();
        this.listen("play-on", () => this.play());
        this.listen("stop-on", () => this.stop());

        if (this.syncGroup) {
            // The last of the group to load starts the ones that autoplay, all at once.
            let group = this.group();
            if (group.every(el => el.sound))
                GardenSound.together(group.filter(el => el.autoplay), el => el.playOne());
        } else if (this.autoplay) {
            this.play();
        }
    }

    /** True once built as a spatial sound (inside an element with a node, not `ambient`). */
    private _spatial = false;

    /**
     * The spatial attributes, set on the sound: `ref-distance`, `rolloff`, `max-distance`,
     * `distance-model`, `directional` and `directional-volume`, `panning`. Run at the build
     * and again on any change, so they're live.
     */
    private applySpatial() {
        let spatial = this.sound?.spatial as any;
        if (!spatial)
            return;
        let num = (name: string) => this.hasAttribute(name) && Number.isFinite(Number(this.getAttribute(name)))
            ? Number(this.getAttribute(name)) : undefined;
        let maxDistance = num("max-distance") ?? num("maxdistance");
        let model = this.getAttribute("distance-model") as any
            ?? (maxDistance != null ? "linear" : undefined);
        let options: any = {
            minDistance: num("ref-distance"),
            rolloffFactor: num("rolloff"),
            maxDistance: maxDistance,
            distanceModel: model,
        };
        let panning = this.getAttribute("panning")?.trim().toLowerCase();
        if (panning)
            options.panningModel = panning == "hrtf" ? "HRTF" : "equalpower";
        let cone = this.getAttribute("directional")?.trim().split(/\s+/).map(Number);
        if (cone?.length && Number.isFinite(cone[0])) {
            options.coneInnerAngle = Tools.ToRadians(cone[0]);
            options.coneOuterAngle = Tools.ToRadians(cone[1] ?? cone[0] * 2);
            options.coneOuterVolume = num("directional-volume") ?? 0;
            options.orientation = new Vector3(0, 0, 1);
        } else if (this._cone) {
            // `directional` taken away: all round again.
            options.coneInnerAngle = options.coneOuterAngle = Math.PI * 2;
            options.coneOuterVolume = 0;
        }
        this._cone = !!options.coneInnerAngle && options.coneInnerAngle < Math.PI * 2;
        for (let key in options)
            if (options[key] !== undefined && spatial[key] !== options[key])
                spatial[key] = options[key];
        this.showCones();
    }

    /** The node the sound follows (the parent's), for `show`'s cones. */
    private _node: Node = null;
    /** `show`'s meshes, and what they were built for (so a change rebuilds them only when it must). */
    private _shown: Mesh[] = [];
    private _shownKey = "";

    /** `show`: the inner and outer cones (or a ball), as long as the sound reaches; see the class's description. */
    private showCones() {
        let spatial = this.sound?.spatial;
        let show = this.getAttribute("show");
        let on = show != null && show != "false" && !!this._node && !!spatial;
        let length = Number(show) > 0 ? Number(show)
            : (this.hasAttribute("max-distance") || this.hasAttribute("maxdistance")) ? spatial?.maxDistance : 10;
        let inner = Tools.ToDegrees(spatial?.coneInnerAngle ?? Math.PI * 2);
        let outer = Tools.ToDegrees(spatial?.coneOuterAngle ?? Math.PI * 2);
        let key = on ? [length, inner, outer, this._node.uniqueId].join() : "";
        if (key == this._shownKey)
            return;
        this._shownKey = key;
        this.hideCones();
        if (!on)
            return;
        let scene = this.getScene();
        let make = (degrees: number, colour: Color3, alpha: number) => {
            if (!(degrees > 0))
                return;
            let mesh = degrees >= 360
                ? CreateSphere("sound-reach", { diameter: length * 2, segments: 32 }, scene)
                : GardenSound.coneMesh(degrees / 2, length, scene);
            let material = new StandardMaterial("sound-reach", scene);
            material.disableLighting = true;
            material.emissiveColor = colour;
            material.alpha = alpha;
            material.backFaceCulling = false;
            mesh.material = material;
            mesh.isPickable = false;
            mesh.enableEdgesRendering();
            mesh.edgesWidth = 3;
            mesh.edgesColor = colour.toColor4();
            mesh.parent = this._node;
            this._shown.push(mesh);
        };
        if (this._cone) {
            make(Math.min(inner, 360), Color3.Green(), 0.15);
            make(Math.min(outer, 360), Color3.Red(), 0.1);
        } else {
            make(360, Color3.Red(), 0.1);
        }
    }

    /**
     * A cone of half-angle `half` degrees and `length` metres along +z from the origin, capped by
     * a slice of a ball of that radius: what a sound with that cone reaches.
     */
    static coneMesh(half: number, length: number, scene: any): Mesh {
        // Built by hand, not lathed: a lathe's tip and pole are rings of one point, whose
        // zero-sized triangles the edges renderer would draw as lines fanning out.
        let a = Tools.ToRadians(Math.min(179.9, half));
        let steps = Math.max(2, Math.ceil(a / (Math.PI / 32)));
        let around = 64;
        let positions: number[] = [0, 0, 0];  // 0: the tip
        for (let j = 0; j < steps; j++) {      // rings from the rim (phi = a) towards the pole
            let phi = a * (1 - j / steps);
            for (let k = 0; k < around; k++) {
                let t = (k / around) * Math.PI * 2;
                positions.push(length * Math.sin(phi) * Math.cos(t), length * Math.sin(phi) * Math.sin(t), length * Math.cos(phi));
            }
        }
        let pole = positions.length / 3;
        positions.push(0, 0, length);
        let ring = (j: number, k: number) => 1 + j * around + (k % around);
        let indices: number[] = [];
        for (let k = 0; k < around; k++) {
            indices.push(0, ring(0, k + 1), ring(0, k));
            for (let j = 0; j + 1 < steps; j++)
                indices.push(ring(j, k), ring(j, k + 1), ring(j + 1, k), ring(j + 1, k), ring(j, k + 1), ring(j + 1, k + 1));
            indices.push(ring(steps - 1, k), ring(steps - 1, k + 1), pole);
        }
        let normals: number[] = [];
        VertexData.ComputeNormals(positions, indices, normals);
        let data = new VertexData();
        data.positions = positions;
        data.indices = indices;
        data.normals = normals;
        let mesh = new Mesh("sound-reach", scene);
        data.applyToMesh(mesh);
        return mesh;
    }

    private hideCones() {
        for (let mesh of this._shown.splice(0)) {
            mesh.material?.dispose();
            mesh.dispose();
        }
    }
    private _cone = false;

    /** The `sync` group's name, or null. */
    private get syncGroup(): string {
        return this.getAttribute("sync")?.trim() || null;
    }

    /** Every `<garden-sound>` with the same `sync` in its scene (this one too); just this one without `sync`. */
    group(): GardenSound[] {
        let name = this.syncGroup;
        let scene = this.closest("garden-scene");
        if (!name || !scene)
            return [this];
        return (Array.from(scene.querySelectorAll("garden-sound")) as GardenSound[])
            .filter(el => el.syncGroup == name);
    }

    /**
     * Runs `act` on each sound in the same moment of the audio clock: Web Audio schedules
     * them against one `currentTime`, which doesn't move during a task, so they line up.
     */
    private static together(sounds: GardenSound[], act: (el: GardenSound) => void) {
        for (let el of sounds)
            if (el.sound) act(el);
    }

    private listen(attr: string, handler: () => void) {
        let names = this.getAttribute(attr)?.trim().split(/[\s,]+/).filter(Boolean) ?? [];
        let target = this.parentElement;
        for (let name of names) {
            let listener = () => handler();
            target.addEventListener(name, listener);
            this._listeners.push([target, name, listener]);
        }
    }

    /** Takes back the `play-on`/`stop-on` listeners {@link listen} added. */
    private unlisten() {
        for (let [target, name, listener] of this._listeners)
            target.removeEventListener(name, listener);
        this._listeners = [];
    }

    /** Makes the sound come from another element (its mesh or node) or a Babylon node; `null` makes it ambient. */
    attachTo(target: GardenElement | Node | null) {
        if (!this.sound)
            return;
        let node = target instanceof GardenElement ? target.getNode() : target;
        this.sound.spatial.attach(node ?? null);
        this._node = node ?? null;
        this.showCones();
    }

    /** Plays from the start (or, with `loop`, keeps looping). Plays once audio is unlocked if it isn't yet. */
    play() {
        GardenSound.together(this.group(), el => el.playOne());
    }

    stop() {
        GardenSound.together(this.group(), el => { if (el.playing) el.sound.stop(); });
    }

    pause() {
        GardenSound.together(this.group(), el => el.sound.pause());
    }

    resume() {
        GardenSound.together(this.group(), el => el.sound.resume());
    }

    /** Plays this one sound from the start, whatever its group. */
    private playOne() {
        if (!this.sound)
            return;
        this.sound.stop();
        this.sound.play();
    }

    protected dispose() {
        this.unlisten();
        this.hideCones();
        this._shownKey = "";
        this.sound?.dispose();
        this.sound = null;
        this._built = null;
        super.dispose();
    }
}
