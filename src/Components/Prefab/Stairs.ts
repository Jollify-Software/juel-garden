import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { PolygonMeshBuilder } from "@babylonjs/core/Meshes/polygonMesh";
import { Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { GardenMesh } from "../../GardenMesh";
import earcut from "earcut";
import { ShapeFunctions } from "../../ShapeFunctions";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Utility } from "../../Utility";
import { StairsFunctions, StepType } from "../../ShapeFunctions/Stairs";
import { customElement, property } from "lit/decorators.js";
import { stairRailing } from "../../ShapeFunctions/StairRailing";

/**
 * A flight of stairs, straight or curved, generated procedurally (see
 * {@link StairsFunctions}). The whitelisted way to punch an automatic floor
 * opening into a `<garden-room>` sibling under a shared `<garden-structure>`
 * (see {@link "Components/Prefab/Structure"!GardenStructure}).
 *
 * Attributes: `width`, `height`, `depth`, `curvature` (degrees -- when set,
 * builds a curved staircase instead of a straight one; `depth` is ignored in
 * that case), and for a curved one `inner-radius` (metres from the middle of the
 * curve to the inner end of the steps, 3) and `turn` (`right`, the default, or
 * `left`: which way it bends for someone climbing it). `railing` puts a railing up them: `both` sides, or the `left` or
 * `right` for someone climbing (none unless asked for); with `collisions` it stops a camera walking off that side.
 *
 * Both start at the middle of the bottom step's front edge and set off towards +z.
 *
 * @example
 * ```html
 * <garden-stairs id="s1" width="4" height="5" depth="20"></garden-stairs>
 * ```
 *
 * @category Components - Prefabs
 */
@customElement("garden-stairs")
export class GardenStairs extends GardenMesh {
    @property({ type: Number }) width: number = 4;
    @property({ type: Number }) height: number = 4;
    @property({ type: Number }) depth: number = 4;
    @property({ type: Number }) curvature: number;
    @property({ type: Number, attribute: "inner-radius" }) innerRadius: number;
    @property({ type: String }) turn: string;
    @property({ type: String }) railing: string;

    constructor() {
        super();
        this.width = 4;
        this.height = 4;
        this.depth = 4;
    }

    updated() {
        let scene = this.getScene();
        let mesh: Mesh;

        if (this.curvature) {
            mesh = StairsFunctions.curved(scene, this.height, this.width, StepType.STEP_HEIGHT, 2, .2, this.curvature, this.curveRadius(), this.turnsLeft());
        } else {
            mesh = StairsFunctions.straight(scene, this.width, this.height, this.depth, StepType.STEP_HEIGHT, 2, .2, true);
            //this.straightStairs();
        }

        if (mesh) {
            this.setMesh(
                mesh
            );
        }
    }

    /** Every mesh the flight gets has its railing: a doorway cut where the stairs meet a wall gives it a new one. */
    setMesh(mesh: Mesh) {
        this.addRailing(mesh);
        super.setMesh(mesh);
    }

    /** `railing`: a railing up one side or both, as parts of the flight's own mesh, so it moves and goes with it. */
    private addRailing(mesh: Mesh) {
        let which = this.railing?.trim().toLowerCase();
        let sides = ({ "": [-1, 1], both: [-1, 1], left: [-1], right: [1] } as Record<string, number[]>)[which];
        if (!sides || !(this.height > 0))
            return;
        let { rail, guard } = stairRailing(this.getScene(), this.height, this.stepCount(),
            sides.map(side => ({ at: (share: number, inset: number) => this.edgeAt(side, share, inset) })));
        for (let part of [rail, guard]) {
            part.parent = mesh;
            (<any>part).element = this;
        }
        guard.checkCollisions = this.hasAttribute("collisions");
    }

    /** How many steps the flight has: none higher than 0.2 m. */
    private stepCount(): number {
        return Math.max(Math.ceil(this.height / .2 - 1e-6), 1);
    }

    /** A point on the left (-1) or right (1) edge of the flight for someone climbing it, in its own space (x, z), `inset` metres in. */
    private edgeAt(side: number, share: number, inset: number): Vector2 {
        if (!this.curvature)
            return new Vector2(side * (this.width / 2 - inset), this.depth * share);
        // The inner end of the steps is on the side it bends towards.
        let inner = (side < 0) == this.turnsLeft();
        return this.onCurve(inner ? this.curveRadius() + inset : this.curveRadius() + this.width - inset, this.curvature * share);
    }

    private curveRadius(): number {
        return this.innerRadius >= 0 ? this.innerRadius : 3;
    }

    private turnsLeft(): boolean {
        return (this.turn ?? "").trim().toLowerCase() == "left";
    }

    /** A point of the curve in the stairs' own space (x, z): `radius` from its middle, `degrees` round from the bottom step. */
    private onCurve(radius: number, degrees: number): Vector2 {
        let side = this.turnsLeft() ? 1 : -1;
        let t = degrees * Math.PI / 180;
        return new Vector2(side * (Math.cos(t) * radius - this.curveRadius() - this.width / 2), Math.sin(t) * radius);
    }

    /** A curved flight's outline from above, in its own space (x, z); null for a straight one, which fills its box. */
    footprint(): Vector2[] | null {
        if (!this.curvature)
            return null;
        // The same number of straight pieces as it has steps, so the hole cut for it fits it exactly.
        let steps = this.stepCount();
        let inner: Vector2[] = [], outer: Vector2[] = [];
        for (let i = 0; i <= steps; i++) {
            let at = this.curvature * i / steps;
            inner.push(this.onCurve(this.curveRadius(), at));
            outer.push(this.onCurve(this.curveRadius() + this.width, at));
        }
        return [...outer, ...inner.reverse()];
    }

    /** The two ends of a curved flight's top step, in its own space (x, z); null for a straight one. */
    topEdge(): [Vector2, Vector2] | null {
        return this.curvature
            ? [this.onCurve(this.curveRadius(), this.curvature), this.onCurve(this.curveRadius() + this.width, this.curvature)]
            : null;
    }

    straightStairs() {
        let scene = this.getScene();
        
        let stepHeight = 0.5;

        let numSteps = (this.depth * 2) * stepHeight;
        let stepDepth = this.height / numSteps;

        let v: Vector2[] = [];
        let p = new Vector2(this.height, this.depth/ (numSteps * stepHeight));
        v.push(new Vector2(p.x, p.y));
        for (let i=0;i<numSteps;i++) {
            p = p.add(new Vector2(0, stepHeight));
            v.push(new Vector2(p.x, p.y));
            p = p.add(new Vector2(-stepDepth, 0));
            v.push(new Vector2(p.x, p.y));
        }
        v.push(new Vector2(0, 0));
        v.push(new Vector2(this.height, 0));
        
        const sb = new PolygonMeshBuilder("stairs", v, scene, earcut);
        let stairs = sb.build(false, this.width);
        stairs.position = new Vector3(this.width/2, 0, 0);
        var deg = 1.5708
        stairs.rotation = new Vector3(0, deg * 2, deg);
        this.setMesh(
            stairs
        );
    }

    curvedStairs() {
        let scene = this.getScene();       
        let stepHeight = 0.5;

        let numSteps = (this.depth * 2) * stepHeight;
        let stepDepth = this.height / numSteps;
        let positions = ShapeFunctions.curvedStairs(this.height, this.width, "poop", numSteps, stepHeight, this.curvature, 10, false, true)
        .flatMap(x => [ x.x, x.y, x.z]);

        let mesh = new Mesh("stairs", scene);
        var v = new VertexData();
        v.positions = positions;
        v.indices = Utility.range(positions.length / 3);
        v.applyToMesh(mesh);
        
        //stairs.position = new Vector3(this.width/2, 0, 0);
        //var deg = 1.5708
        //stairs.rotation = new Vector3(0, deg * 2, deg);
        this.setMesh(mesh);
    }

    curbStaors() {
        let scene = this.getScene();
        
        let stepHeight = 0.5;

        let numSteps = (this.depth * 2) * stepHeight;
        let stepDepth = this.height / numSteps;

        let v: Vector2[] = [];
        let p = new Vector2(this.height, this.depth/ (numSteps * stepHeight));
        v.push(new Vector2(p.x, p.y));
        for (let i=0;i<numSteps;i++) {
            p = p.add(new Vector2(0, stepHeight));
            v.push(new Vector2(p.x, p.y));
            p = p.add(new Vector2(-stepDepth, 0));
            v.push(new Vector2(p.x, p.y));
        }
        v.push(new Vector2(0, 0));
        v.push(new Vector2(this.height, 0));

        const myPath = [];
        for(let i = 0; i < 100; i++) {
            const point = new Vector3(i / 5 - 10, i / 5 - 10, 0);
            myPath.push(point); 
        }
        
        let stairs = MeshBuilder.ExtrudeShape("star", {
            shape: v.map(p => new Vector3(0, p.y, p.x)),
            scale: 0.5,
            rotation: Math.PI / 5,
            path: myPath,
            sideOrientation: Mesh.DOUBLESIDE,
            updatable: true}, scene);
        stairs.position = new Vector3(this.width/2, 0, 0);
        var deg = 1.5708
        stairs.rotation = new Vector3(0, deg * 2, deg);
        this.setMesh(
            stairs
        );
    }

}