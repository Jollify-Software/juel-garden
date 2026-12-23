import { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector";

/** One side of a flight, for {@link stairRailing}. */
export interface RailedSide {
    /** Where the flight's edge is (x, z), `share` of the way up it (0 to 1), `inset` metres in from the side of the steps. */
    at(share: number, inset: number): Vector2;
}

/** The handrail's height above the front edge of each step, metres. */
const RailHeight = 0.9;
/** The unseen guard goes higher than the handrail: someone dropping down a step at a run would be carried over the top of it. */
const GuardHeight = 1.6;
/** Posts and handrail stand this far in from the ends of the steps, so a wall beside the flight doesn't hide them. */
const Inset = 0.05;
/** Posts are no nearer together than this: the inner end of a tight curve has very short steps. */
const LeastGap = 0.2;

/**
 * A railing up the sides of a flight of stairs: a post on each step and a round handrail along their tops. Used by
 * {@link "Components/Prefab/Stairs"!GardenStairs} for its `railing` attribute. `rail` is what's seen; `guard` is an
 * unseen panel along the very ends of the steps, from the flight to above the handrail, for a camera to collide with: it
 * takes nothing off the width there is to walk on.
 *
 * @category Shape Functions
 */
export function stairRailing(scene: Scene, height: number, steps: number, sides: RailedSide[]): { rail: Mesh, guard: Mesh } {
    let stepHeight = height / steps;
    // Along the front edges of the steps, at the handrail's height above them.
    let railAt = (share: number) => RailHeight + stepHeight + (height - stepHeight) * share;
    let parts: Mesh[] = [];
    let positions: number[] = [], indices: number[] = [];

    for (let side of sides) {
        let path: Vector3[] = [];
        for (let i = 0; i <= steps; i++) {
            let share = i / steps;
            let p = side.at(share, Inset);
            path.push(new Vector3(p.x, railAt(share), p.y));

            let edge = side.at(share, 0);
            positions.push(edge.x, height * share, edge.y, edge.x, railAt(share) - RailHeight + GuardHeight, edge.y);
            if (i < steps) {
                // Both ways round, so it stops someone from either side of it.
                let a = positions.length / 3 - 2;
                indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3);
            }
        }
        parts.push(MeshBuilder.CreateTube("rail", { path, radius: 0.03, tessellation: 8, cap: Mesh.CAP_ALL }, scene));

        let last: Vector2 = null;
        for (let i = 0; i < steps; i++) {
            let share = (i + .5) / steps;
            let p = side.at(share, Inset);
            if (last && Vector2.Distance(last, p) < LeastGap)
                continue;
            last = p;
            let foot = stepHeight * (i + 1), tall = railAt(share) - foot;
            let post = MeshBuilder.CreateCylinder("post", { height: tall, diameter: 0.03, tessellation: 6 }, scene);
            post.position.set(p.x, foot + tall / 2, p.y);
            parts.push(post);
        }
    }

    let rail = Mesh.MergeMeshes(parts, true, true);
    rail.name = "stairs-railing";
    let material = new StandardMaterial("stairs-railing", scene);
    material.diffuseColor = Color3.FromHexString("#3b3f45");
    material.specularColor = new Color3(0.2, 0.2, 0.2);
    material.maxSimultaneousLights = 8;
    rail.material = material;

    let guard = new Mesh("stairs-guard", scene);
    let data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.applyToMesh(guard);
    guard.isVisible = false;
    guard.isPickable = false;
    return { rail, guard };
}
