import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Scene } from "@babylonjs/core/scene";
import type { GardenMesh } from "../GardenMesh";
import type { GardenRoom } from "../Components/Prefab/Room";
import { pickAlong } from "../Utils/picking";
import { insideFootprint } from "./CameraVisit";

/** Somewhere a visitor can go by name. */
export interface Place {
    name: string;
    element: GardenMesh;
}

/** Room to stand: this far from anything, metres. */
const Clear = 0.6;

/**
 * Every named place in a scene, in order of name: a `<garden-room label="Library">` to stand in, and anything solid with
 * a `place="Block C"` (a building at site scale) to stand in front of.
 */
export function placesIn(scene: Scene): Place[] {
    return Array.from(document.querySelectorAll<GardenMesh>("garden-room[label], [place]"))
        .map(element => ({ element, name: (element.getAttribute("place") ?? element.getAttribute("label") ?? "").trim() }))
        .filter(p => p.name && p.element.mesh?.getScene() == scene)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
}

/**
 * Puts the camera at a place, on its feet: inside a room, as near its middle as there is floor to stand on, facing the
 * longest way; or outside a solid thing, on the side nearest `from`, facing it. It goes straight there: a flight across a
 * whole site goes through every wall on the way, and turns stomachs.
 */
export function goToPlace(camera: FreeCamera, scene: Scene, place: Place, from: Vector3) {
    let eyes = camera.ellipsoid.y * 2;
    let to = place.element.hasAttribute("place") ? outside(scene, place.element, from, eyes) : inside(scene, place.element as GardenRoom, eyes);
    camera.cameraDirection.setAll(0);
    camera.cameraRotation.setAll(0);
    camera.position.copyFrom(to.at);
    camera.setTarget(to.look);
}

/** The first thing under a point, or null with nothing within `reach` metres. */
function under(scene: Scene, x: number, y: number, z: number, reach: number): number | null {
    return pickAlong(scene, new Vector3(x, y, z), new Vector3(0, -1, 0), reach, { sprites: false })?.point.y ?? null;
}

/** The directions round a point, 45 degrees apart. */
const Round = Array.from({ length: 8 }, (_, i) => new Vector3(Math.sin(i * Math.PI / 4), 0, Math.cos(i * Math.PI / 4)));

/** How far it is to something from a point, at most `reach` metres. */
function ahead(scene: Scene, at: Vector3, way: Vector3, reach: number): number {
    return pickAlong(scene, at, way, reach, { sprites: false })?.distance ?? reach;
}

function inside(scene: Scene, room: GardenRoom, eyes: number): { at: Vector3, look: Vector3 } {
    let world = room.mesh.computeWorldMatrix(true), shape = room.footprint;
    // The middle, then further and further out from it: furniture, stairs or a hole in the floor may be in the way.
    let spots: { x: number, z: number }[] = [{ x: 0, z: 0 }];
    for (let ring = 1; ring <= 4; ring++)
        for (let way of Round)
            spots.push({ x: way.x * shape.width / 2 * ring / 5, z: way.z * shape.depth / 2 * ring / 5 });
    spots = spots.filter(p => insideFootprint(shape, p.x, p.z));
    let height = Math.max(room.height - 0.1, eyes);
    let place = (p: { x: number, z: number }) => Vector3.TransformCoordinates(new Vector3(p.x, 0, p.z), world);
    let free = spots.map(place).find(p => {
        // Looked at from under the ceiling, the first thing down is the floor, and nothing is beside it at the waist.
        let floor = under(scene, p.x, p.y + height, p.z, height + 0.5);
        return floor != null && Math.abs(floor - p.y) < 0.3
            && Round.every(way => ahead(scene, new Vector3(p.x, p.y + 0.9, p.z), way, Clear) >= Clear);
    });
    let at = free ?? place(spots[0] ?? { x: 0, z: 0 });
    at.y += eyes;
    let far = Round.map(way => ({ way, far: ahead(scene, at, way, 100) })).reduce((a, b) => b.far > a.far + 0.1 ? b : a);
    return { at, look: at.add(far.way) };
}

function outside(scene: Scene, element: GardenMesh, from: Vector3, eyes: number): { at: Vector3, look: Vector3 } {
    element.mesh.computeWorldMatrix(true);
    let { minimumWorld: low, maximumWorld: high } = element.mesh.getBoundingInfo().boundingBox;
    let middle = low.add(high).scale(0.5);
    let tall = high.y - low.y, wide = high.x - low.x, deep = high.z - low.z;
    // Far enough off to see it, by how wide that side is and how tall; nearer where something else is in the way.
    let sides = [
        { x: 0, z: -1, half: deep / 2, face: wide }, { x: 0, z: 1, half: deep / 2, face: wide },
        { x: -1, z: 0, half: wide / 2, face: deep }, { x: 1, z: 0, half: wide / 2, face: deep },
    ].flatMap(side => [1, 0.6, 0.3].map(share => {
        let off = Math.max(4, Math.min(40, Math.max(tall * 1.2, side.face * 0.8)) * share);
        return { share, x: middle.x + side.x * (side.half + off), z: middle.z + side.z * (side.half + off) };
    }));
    let away = (p: { x: number, z: number }) => Math.hypot(p.x - from.x, p.z - from.z);
    // The best distance on any side before a nearer one, and of those the side towards where the visit began.
    sides.sort((a, b) => b.share - a.share || away(a) - away(b));
    let ground = (p: { x: number, z: number }) => under(scene, p.x, high.y + 50, p.z, tall + 60);
    let stands: { x: number, y: number, z: number } | null = null;
    for (let side of sides) {
        // On ground about as high as its own foot, with nothing built there, and nothing between the two.
        let y = ground(side);
        if (y == null || Math.abs(y - low.y) > 1.5)
            continue;
        let eye = new Vector3(side.x, y + eyes, side.z);
        let seen = pickAlong(scene, eye, new Vector3(middle.x - eye.x, 0, middle.z - eye.z), 200, { sprites: false });
        if (seen && seen.mesh != element.mesh)
            continue;
        stands = { x: side.x, y, z: side.z };
        break;
    }
    let { x, y, z } = stands ?? { x: sides[0].x, y: low.y, z: sides[0].z };
    let at = new Vector3(x, y + eyes, z);
    return { at, look: new Vector3(middle.x, at.y + Math.min(tall / 4, 3), middle.z) };
}
