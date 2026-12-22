import earcut from "earcut";
import { CSG } from "@babylonjs/core/Meshes/csg";
import { Matrix, Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { customElement, property } from "lit/decorators.js";
import { GardenElement } from "../../GardenElement";
import { GardenMesh } from "../../GardenMesh";
import { GardenRoom } from "./Room";
import { GardenStairs } from "./Stairs";
import { GardenWall } from "./Wall";
import { resolveElements } from "../../Utils/resolveElements";

type Axis = "x" | "y" | "z";
const AXES: Axis[] = ["x", "y", "z"];

interface AxisOverlap {
    lo: number;
    hi: number;
    gap: number; // > 0: separated by this much; <= 0: overlapping by -gap
}

/**
 * Groups mesh-based children (rooms, stairs, ...) and automatically cuts an opening
 * wherever two of them touch, instead of requiring a hand-placed <garden-opening>
 * for every join. A pair is considered "touching" when their world bounding boxes
 * meet almost exactly on one axis (the shared wall/floor plane) while genuinely
 * overlapping on the other two -- as opposed to merely sharing a corner or edge,
 * which is too ambiguous to cut sensibly.
 *
 * The cut itself uses fixed opening-* dimensions (matching <garden-opening>'s own
 * defaults) rather than the raw overlap on every axis: shapes like stairs and rooms
 * often barely overlap in world space where they actually meet (e.g. a stairway's
 * bounding box only grazes a room's floor level), so deriving the doorway height
 * from that overlap would produce a sliver instead of something walkable. The
 * vertical extent is instead anchored to the higher of the two floor levels and
 * grown upward by opening-height, which is what a real doorway does.
 *
 * Caveat: the box-vs-box detection only works for axis-aligned, box-ish geometry
 * (rooms, stairs). A `<garden-wall>` is handled separately (see tryWallCrossing) --
 * its own centreline is walked against each other child's box and a doorway cut
 * where it pierces one -- so a curved wall running into a room joins without a
 * hand-placed opening. A curved flight cuts the floor above it to its own shape but never
 * a doorway: what its box touches says nothing about where it goes. Other shapes (a
 * dome roof) still need a hand-placed <garden-opening>.
 *
 * Floor/ceiling joins (the touch axis is "y") are handled separately from wall joins
 * (see tryFloorOpening): two rooms simply stacked on top of each other do *not* get an
 * automatic opening between them just because their floor/ceiling happen to touch --
 * unlike a shared wall, a shared floor doesn't imply anything should walk through it.
 * An opening is only cut where a whitelisted vertical connector (currently just
 * <garden-stairs>) actually reaches into a room's floor. Stairs turned about the upright
 * axis cut a hole turned with them, the size of the stairs.
 *
 * Attributes: `opening-width`, `opening-height`, `opening-depth` (the fixed
 * cut dimensions used at every detected join), `tolerance` (how close two
 * bounding boxes must be to count as touching), and `doorways`: `auto` (the
 * default) cuts a doorway at every wall join as above; `none` cuts none, for a
 * plan whose doors are all drawn as `<garden-opening>`s (a museum map: several
 * doors in one wall, a wide arch, a wall with no door at all); `except-drawn`
 * cuts one at every wall join except between two children that a
 * `<garden-opening>` already names together in its `between` (a door drawn on
 * their shared wall: one hole, the drawn one). Stairs still punch their floor
 * openings either way.
 *
 * @example
 * ```html
 * <garden-structure>
 *   <garden-room id="r1"></garden-room>
 *   <garden-room id="r2" position="0 0 -16"></garden-room>
 *   <garden-roof type="dome"></garden-roof>
 * </garden-structure>
 * ```
 *
 * @category Components - Prefabs
 */
@customElement("garden-structure")
export class GardenStructure extends GardenElement {
    // Whitelist of tag names allowed to punch a floor opening in a room (see
    // tryFloorOpening) -- <garden-stairs> is the only one today, but this is where a
    // future ramp/ladder element would be added.
    private static readonly FLOOR_OPENING_TAGS = ["garden-stairs"];

    @property({ type: Number, attribute: "opening-width" }) openingWidth: number;
    @property({ type: Number, attribute: "opening-height" }) openingHeight: number;
    @property({ type: Number, attribute: "opening-depth" }) openingDepth: number;
    @property({ type: Number }) tolerance: number;
    /**
     * `auto` (default): a doorway at every wall join; `none`: only floor openings for stairs, the doors are drawn;
     * `except-drawn`: a doorway at every wall join but those between two children a `<garden-opening>` names together.
     */
    @property() doorways: "auto" | "none" | "except-drawn";
    /** For `except-drawn`: each pair of children a `<garden-opening>`'s `between` names together. */
    private drawnPairs = new Set<string>();

    constructor() {
        super();
        this.openingWidth = 3;
        this.openingHeight = GardenRoom.WallHeight - 1;
        this.openingDepth = GardenRoom.WallThickness * 2;
        this.tolerance = 0.05;
        this.doorways = "auto";
    }

    async updated() {
        super.updated();

        this.beginBuild();
        try {
            // Children may not be parsed into the light DOM yet -- a custom element's
            // connectedCallback (and Lit's first updated()) can fire as soon as its own
            // start tag is parsed, before its nested content is. Wait for the document
            // to finish before trusting this.children, same as <garden-opening> does.
            if (document.readyState === 'loading') {
                await new Promise<void>(resolve =>
                    document.addEventListener('DOMContentLoaded', () => resolve(), { once: true })
                );
            }

            // <garden-roof> is excluded here: a roof spanning the whole structure touches
            // every room it covers almost exactly at the roofline (its base sits right at
            // wall-top height), which the touch-detection below would mistake for a join
            // and carve a doorway-sized opening into -- not what a roof needs.
            let children = (<Element[]>Array.prototype.slice.call(this.children))
                .filter((el): el is GardenMesh => el instanceof GardenMesh && !el.matches("garden-roof"));

            await Promise.all(children.map(el => el.whenReady));

            this.connectors = children.filter(el => !(el instanceof GardenRoom) && !(el instanceof GardenWall) && !!el.mesh);
            this.drawnPairs = this.doorways === "except-drawn" ? this.pairsWithDrawnOpenings(children) : new Set();

            for (let i = 0; i < children.length; i++) {
                for (let j = i + 1; j < children.length; j++) {
                    this.connect(children[i], children[j]);
                }
            }
        } finally {
            this.endBuild();
        }
    }

    /** The same key for a pair whichever way round, by the children's places in the structure. */
    private pairKey(a: GardenMesh, b: GardenMesh): string {
        let [i, j] = [this.order.get(a) ?? -1, this.order.get(b) ?? -1].sort((x, y) => x - y);
        return `${i}:${j}`;
    }
    private order = new Map<GardenMesh, number>();

    /**
     * Every pair of these children that one `<garden-opening>` (anywhere in the document) names together in its
     * `between`: a drawn door on their shared wall. A `<garden-opening window>` is no way through, so it doesn't count.
     */
    private pairsWithDrawnOpenings(children: GardenMesh[]): Set<string> {
        this.order = new Map(children.map((el, i) => [el, i]));
        let pairs = new Set<string>();
        let root = this.getRootNode() as ParentNode;
        for (let opening of Array.from(root.querySelectorAll?.("garden-opening[between]:not([window])") ?? [])) {
            let named = resolveElements<Element>(opening.getAttribute("between") ?? "", root)
                .filter((el): el is GardenMesh => children.includes(el as GardenMesh));
            for (let i = 0; i < named.length; i++)
                for (let j = i + 1; j < named.length; j++)
                    pairs.add(this.pairKey(named[i], named[j]));
        }
        return pairs;
    }

    private connect(a: GardenMesh, b: GardenMesh) {
        if (!a.mesh || !b.mesh)
            return;

        a.mesh.computeWorldMatrix(true);
        b.mesh.computeWorldMatrix(true);

        if (this.tryFloorOpening(a, b))
            return;

        // Drawn doors only: no wall joins at all (stairs above still cut their floors).
        if (this.doorways === "none")
            return;

        // A curved flight's box is mostly empty: where it meets a wall says nothing about where the stairs do.
        if ([a, b].some(el => el instanceof GardenStairs && el.curvature))
            return;

        // A door is drawn between these two: their shared wall keeps only that one.
        if (this.drawnPairs.has(this.pairKey(a, b)))
            return;

        if (this.tryWallCrossing(a, b))
            return;

        if (this.tryCurvedRoomJoin(a, b))
            return;

        let aBox = a.mesh.getBoundingInfo().boundingBox;
        let bBox = b.mesh.getBoundingInfo().boundingBox;

        let overlap = {} as Record<Axis, AxisOverlap>;
        for (let axis of AXES) {
            let lo = Math.max(aBox.minimumWorld[axis], bBox.minimumWorld[axis]);
            let hi = Math.min(aBox.maximumWorld[axis], bBox.maximumWorld[axis]);
            overlap[axis] = { lo, hi, gap: lo - hi };
        }

        // Any axis where the boxes are genuinely separated means these two don't touch at all.
        if (AXES.some(axis => overlap[axis].gap > this.tolerance))
            return;

        // The touch axis is the one where the boxes meet almost exactly (gap ~ 0). If more
        // than one axis qualifies, they only share a corner/edge -- too ambiguous to cut.
        let touchAxes = AXES.filter(axis => overlap[axis].gap > -this.tolerance);
        if (touchAxes.length !== 1)
            return;

        let touchAxis = touchAxes[0];

        // Floor/ceiling touches are handled exclusively by tryFloorOpening above -- a plain
        // wall-style cut here would treat any two stacked rooms as joined just because their
        // floor and ceiling happen to meet, which isn't a real connection between them.
        if (touchAxis === "y")
            return;

        let otherAxes = AXES.filter(axis => axis !== touchAxis);

        // The remaining axes must actually overlap (not just also be near-touching),
        // otherwise the two shapes are aligned but not adjacent.
        if (otherAxes.some(axis => overlap[axis].hi <= overlap[axis].lo))
            return;

        this.cut(a, b, touchAxis, otherAxes, overlap, aBox.minimumWorld, bBox.minimumWorld);
    }

    /**
     * Cuts a floor opening wherever a whitelisted vertical connector (currently just
     * <garden-stairs>) reaches into a room's floor slab, regardless of whether their
     * bounding boxes merely "touch" in the wall-join sense above -- a staircase has to
     * genuinely overlap a room's floor level to connect to it (its top/bottom lands at
     * the floor, it doesn't just graze it), which the touch-based algorithm isn't suited
     * to detect. Returns true only when it actually cut an opening; false in every other
     * case (including a room/stairs pair that isn't a floor case at all -- e.g. entrance
     * stairs meeting a room through a wall), so the caller still runs the normal wall-join
     * check on this pair instead of assuming it's already been handled.
     */
    private tryFloorOpening(a: GardenMesh, b: GardenMesh): boolean {
        let room: GardenRoom, connector: GardenMesh;
        if (a instanceof GardenRoom && !(b instanceof GardenRoom) && GardenStructure.FLOOR_OPENING_TAGS.some(tag => b.matches(tag))) {
            room = a; connector = b;
        } else if (b instanceof GardenRoom && !(a instanceof GardenRoom) && GardenStructure.FLOOR_OPENING_TAGS.some(tag => a.matches(tag))) {
            room = b; connector = a;
        } else {
            return false;
        }

        let roomBox = room.mesh.getBoundingInfo().boundingBox;
        let connBox = connector.mesh.getBoundingInfo().boundingBox;

        // The room's floor sits at its own local y = 0, i.e. its world position -- see
        // GardenRoom/createDomeRoof's own "flat base at local y = 0" convention.
        let floorY = room.position?.y ?? 0;
        let floorMin = floorY - room.thickness / 2 - this.tolerance;
        let floorMax = floorY + room.thickness / 2 + this.tolerance;
        // Not actually a floor case (e.g. this is <garden-stairs> entering the room through
        // a wall, like a building's entrance stairs) -- fall through to the normal wall-join
        // check below instead of claiming/skipping this pair.
        if (connBox.maximumWorld.y < floorMin || connBox.minimumWorld.y > floorMax)
            return false;

        let overlapX = { lo: Math.max(roomBox.minimumWorld.x, connBox.minimumWorld.x), hi: Math.min(roomBox.maximumWorld.x, connBox.maximumWorld.x) };
        let overlapZ = { lo: Math.max(roomBox.minimumWorld.z, connBox.minimumWorld.z), hi: Math.min(roomBox.maximumWorld.z, connBox.maximumWorld.z) };
        // Require *meaningfully* more than zero overlap, not just hi > lo: a connector that
        // merely touches a room at a wall boundary (e.g. entrance stairs meeting a room's
        // outer wall) can come out with a razor-thin "overlap" of a fraction of a micron from
        // floating-point noise in the bounding box coordinates, which read as genuine overlap
        // under a strict hi > lo check and wrongly claimed the pair here instead of letting it
        // fall through to the normal wall-join logic.
        if (overlapX.hi - overlapX.lo <= this.tolerance || overlapZ.hi - overlapZ.lo <= this.tolerance)
            return false;

        let curve = this.curvedFootprint(connector);
        this.cutFloor(room, floorY, overlapX, overlapZ, curve ? null : this.turnedFootprint(connector), curve);
        return true;
    }

    /** A curved flight's outline from above, in the world's (x, z); null for anything else. */
    private curvedFootprint(el: GardenMesh): Vector2[] | null {
        let outline = el instanceof GardenStairs ? el.footprint() : null;
        if (!outline)
            return null;
        let world = el.mesh.getWorldMatrix();
        return outline.map(p => {
            let at = Vector3.TransformCoordinates(new Vector3(p.x, 0, p.y), world);
            return new Vector2(at.x, at.z);
        });
    }

    /** An outline (x, z) as a solid from `bottom` to `top`. */
    private prism(outline: Vector2[], bottom: number, top: number): Mesh {
        // Always the same way round: the other way it comes out inside out, and the cut takes all but the hole.
        let area = outline.reduce((sum, p, i) => { let q = outline[(i + 1) % outline.length]; return sum + p.x * q.y - q.x * p.y; }, 0);
        if (area < 0)
            outline = [...outline].reverse();
        let mesh = MeshBuilder.ExtrudePolygon("structure-floor-opening-curved", {
            shape: outline.map(p => new Vector3(p.x, 0, p.y)), depth: top - bottom
        }, this.getScene(), earcut);
        mesh.position.y = top;
        mesh.isVisible = false;
        return mesh;
    }

    /**
     * Where a connector stands when it's turned to an angle: its own width, depth and centre, and its turn (radians).
     * Its world box is then bigger than it is, and a hole that size leaves gaps to fall through beside the stairs. Null
     * when it's square to the axes (a quarter turn too), whose world box is exact.
     */
    private turnedFootprint(el: GardenMesh): { width: number, depth: number, x: number, z: number, yaw: number } | null {
        let world = el.mesh.getWorldMatrix();
        let along = Vector3.TransformNormal(new Vector3(1, 0, 0), world);
        let up = Vector3.TransformNormal(new Vector3(0, 1, 0), world);
        let yaw = Math.atan2(-along.z, along.x);
        let offSquare = Math.abs(yaw - Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2));
        // Tipped over as well: not a flight standing on a floor, so its box has to do.
        if (offSquare < 1e-3 || Math.abs(up.x) + Math.abs(up.z) > 1e-3)
            return null;
        let box = el.mesh.getBoundingInfo().boundingBox;
        let size = box.maximum.subtract(box.minimum);
        let centre = Vector3.TransformCoordinates(box.maximum.add(box.minimum).scale(.5), world);
        return {
            width: size.x * along.length(),
            depth: size.z * Vector3.TransformNormal(new Vector3(0, 0, 1), world).length(),
            x: centre.x, z: centre.z, yaw
        };
    }

    private cutFloor(room: GardenRoom, floorY: number, overlapX: Pick<AxisOverlap, "lo" | "hi">, overlapZ: Pick<AxisOverlap, "lo" | "hi">,
        turned: { width: number, depth: number, x: number, z: number, yaw: number } | null = null, curve: Vector2[] | null = null) {
        let scene = this.getScene();
        let width = overlapX.hi - overlapX.lo;
        let depth = overlapZ.hi - overlapZ.lo;
        let centerX = (overlapX.lo + overlapX.hi) / 2;
        let centerZ = (overlapZ.lo + overlapZ.hi) / 2;

        let cutter = MeshBuilder.CreateBox("structure-floor-opening", {
            width, height: room.thickness * 4, depth
        }, scene);
        cutter.position = new Vector3(centerX, floorY, centerZ);
        cutter.isVisible = false;

        let hole = CSG.FromMesh(cutter);
        if (turned) {
            // The part of the turned stairs that is within the room, so the hole keeps off the walls as an upright one does.
            let own = MeshBuilder.CreateBox("structure-floor-opening-turned", {
                width: turned.width, height: room.thickness * 4, depth: turned.depth
            }, scene);
            own.position = new Vector3(turned.x, floorY, turned.z);
            own.rotation = new Vector3(0, turned.yaw, 0);
            own.isVisible = false;
            hole = CSG.FromMesh(own).intersect(hole);
            own.dispose();
        }
        if (curve) {
            // Only where the steps are: the box round a curved flight takes in the floor inside the curve too.
            let own = this.prism(curve, floorY - room.thickness * 2, floorY + room.thickness * 2);
            hole = CSG.FromMesh(own).intersect(hole);
            own.dispose();
        }

        let mat = room.getMaterial();
        let mesh: Mesh = CSG.FromMesh(room.mesh).subtract(hole).toMesh(room.id, mat, scene, true);
        room.setMesh(mesh);
        // CSG.subtract().toMesh() doesn't reliably preserve which submesh belonged to
        // which original wall -- see GardenRoom.fixMaterialIndices for the empirical
        // case this was written against.
        room.fixMaterialIndices();

        cutter.dispose();
    }

    /**
     * Cut a doorway where a `<garden-wall>` centreline pierces another child's box.
     * The box-vs-box test in connect() can't see this: a curved wall's bounding box
     * is a big rectangle that doesn't follow where the wall actually runs.
     *
     * Only fires when exactly one of the pair is a `<garden-wall>`. Walks the wall's
     * world-space centreline; for every segment with one end inside the other mesh's
     * (x,z) box footprint and one end outside, binary-searches the crossing point and
     * cuts an opening-sized hole through both the wall and that mesh there. Returns
     * true only when it actually cut something -- otherwise the caller still runs the
     * normal box-vs-box check (a plain straight wall butting a wall face perpendicular
     * is handled fine by that).
     */
    private tryWallCrossing(a: GardenMesh, b: GardenMesh): boolean {
        let wall: GardenWall, other: GardenMesh;
        if (a instanceof GardenWall && !(b instanceof GardenWall)) { wall = a; other = b; }
        else if (b instanceof GardenWall && !(a instanceof GardenWall)) { wall = b; other = a; }
        else return false;

        let line = wall.centreline();
        if (!line || line.length < 2 || !wall.mesh || !other.mesh)
            return false;

        let world = wall.mesh.getWorldMatrix();
        let pts = line.map(p => Vector3.TransformCoordinates(p, world));

        let box = other.mesh.getBoundingInfo().boundingBox;
        let min = box.minimumWorld, max = box.maximumWorld;
        let m = this.tolerance;
        // Footprint test only (x,z) -- a wall spans the full height, so "does it reach
        // into the room" is a plan-view question.
        let inside = (p: Vector3) =>
            p.x >= min.x - m && p.x <= max.x + m && p.z >= min.z - m && p.z <= max.z + m;

        let floorY = (other instanceof GardenRoom ? other.position?.y : undefined) ?? min.y;

        let hits: Vector3[] = [];
        for (let i = 0; i < pts.length - 1; i++) {
            let p0 = pts[i], p1 = pts[i + 1];
            let in0 = inside(p0);
            if (in0 === inside(p1))
                continue; // both inside (a partition) or both outside (a miss)

            let lo = 0, hi = 1;
            for (let k = 0; k < 24; k++) {
                let mid = (lo + hi) / 2;
                if (inside(Vector3.Lerp(p0, p1, mid)) === in0) lo = mid;
                else hi = mid;
            }
            let hit = Vector3.Lerp(p0, p1, (lo + hi) / 2);
            if (!hits.some(q => Vector3.Distance(q, hit) < this.openingWidth))
                hits.push(hit);
        }

        if (hits.length === 0)
            return false;

        for (let hit of hits)
            this.cutDoorway(other, wall, hit, floorY);
        return true;
    }

    /**
     * Cut a doorway where a curved room's wall outline runs up against another
     * room. `tryWallCrossing` only covers a `<garden-wall>` piercing a room;
     * this covers the room-to-room case the box-vs-box test can't, because a
     * curved-slot room or a rotunda has a bounding box that bulges past where
     * its wall actually is.
     *
     * Fires when at least one of the pair is a `GardenRoom` carrying a stored
     * `wallLoop` (built by buildWithWallSlots / buildRotunda / buildPolygon -- a plain box room
     * has none and falls through to the box test). Walks that loop in world
     * space; a run of loop points sitting in the thin shell around the other
     * room's outline (its own `wallLoop` if it has one, else its box) is a
     * shared wall, and one opening is cut at the run's midpoint. Returns true
     * whenever a curved room was involved -- the loop walk is a superset of what
     * the box test could do for it, so the caller must not also run that.
     */
    private tryCurvedRoomJoin(a: GardenMesh, b: GardenMesh): boolean {
        let curved =
            (a instanceof GardenRoom && a.wallLoop) ? a :
            (b instanceof GardenRoom && b.wallLoop) ? b : null;
        if (!curved || !curved.mesh)
            return false;

        let other = curved === a ? b : a;
        if (!other.mesh)
            return true;

        let aBox = curved.mesh.getBoundingInfo().boundingBox;
        let bBox = other.mesh.getBoundingInfo().boundingBox;
        // Stacked storeys (no vertical overlap) are never a wall join.
        if (Math.max(aBox.minimumWorld.y, bBox.minimumWorld.y) >= Math.min(aBox.maximumWorld.y, bBox.maximumWorld.y) - this.tolerance)
            return true;

        // wallLoop is an open ring: close it here, or the last corner -> first
        // corner side (a slot room's west wall, a polygon room's last edge) is
        // never walked, and never joins.
        let closed = (ring: Vector3[], world: Matrix) => {
            let pts = ring.map(p => Vector3.TransformCoordinates(p, world));
            return pts.concat([pts[0].clone()]);
        };
        let loop = closed(curved.wallLoop!, curved.mesh.getWorldMatrix());
        let otherLoop = (other instanceof GardenRoom && other.wallLoop)
            ? closed(other.wallLoop, other.mesh.getWorldMatrix())
            : null;

        let shell = this.tolerance * 4;
        let inBox = (p: Vector3, pad: number) =>
            p.x >= bBox.minimumWorld.x - pad && p.x <= bBox.maximumWorld.x + pad &&
            p.z >= bBox.minimumWorld.z - pad && p.z <= bBox.maximumWorld.z + pad;
        let touching = (p: Vector3) => otherLoop
            ? this.distToPolylineXZ(p, otherLoop) <= shell
            : (inBox(p, shell) && !inBox(p, -shell));

        // For each loop segment, find the stretch that runs against the other room's
        // outline and, if it's long enough to be a real shared wall (not a grazed
        // corner), cut one doorway at its midpoint. Sampling per segment -- rather
        // than per vertex -- keeps the doorway centred on the *shared* span even when
        // the neighbour only covers part of a long straight side.
        const SAMPLES = 12;
        // A shared wall shorter than this is a grazed corner, not a doorway.
        let minRun = Math.max(this.tolerance * 6, this.openingWidth * 0.4);
        let doorways: Vector3[] = [];
        for (let i = 0; i < loop.length - 1; i++) {
            let p0 = loop[i], p1 = loop[i + 1];
            let firstT = -1, lastT = -1;
            for (let s = 0; s <= SAMPLES; s++) {
                let t = s / SAMPLES;
                if (touching(Vector3.Lerp(p0, p1, t))) {
                    if (firstT < 0) firstT = t;
                    lastT = t;
                }
            }
            if (firstT < 0)
                continue;

            let start = Vector3.Lerp(p0, p1, firstT);
            let end = Vector3.Lerp(p0, p1, lastT);
            if (Vector3.Distance(start, end) < minRun)
                continue;

            let mid = Vector3.Lerp(start, end, 0.5);
            if (!doorways.some(q => Vector3.Distance(q, mid) < this.openingWidth))
                doorways.push(mid);
        }

        if (doorways.length === 0)
            return true;

        let floorY = this.doorwayBase(curved, aBox.minimumWorld.y, other, bBox.minimumWorld.y);
        for (let at of doorways)
            if (!this.opensOntoDrop(curved, other, at.x, floorY, at.z))
                this.cutDoorway(curved, other, at, floorY);
        return true;
    }

    /** Shortest distance from a point to a polyline, in the XZ plane (walls span all Y). */
    private distToPolylineXZ(p: Vector3, pts: Vector3[]): number {
        let best = Infinity;
        for (let i = 0; i < pts.length - 1; i++) {
            let ax = pts[i].x, az = pts[i].z;
            let bx = pts[i + 1].x - ax, bz = pts[i + 1].z - az;
            let len2 = bx * bx + bz * bz;
            let t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - ax) * bx + (p.z - az) * bz) / len2)) : 0;
            best = Math.min(best, Math.hypot(p.x - (ax + bx * t), p.z - (az + bz * t)));
        }
        return best;
    }

    /** This structure's children that aren't rooms or walls: what could stand under a doorway above the floor (stairs). */
    private connectors: GardenMesh[] = [];
    /** Floors this much apart (metres), or more, are different storeys: a step or a dais is less. */
    static readonly STOREY_STEP = 1;

    /**
     * A doorway between two rooms on different floor levels, at `x`, `z` and `base` high, that would open onto a drop:
     * nothing in the structure reaches its threshold. An upper gallery beside a tall hall shares a wall with it, and a
     * room above another its corner of one; neither is a way through, unless stairs come up to it there. A door
     * wanted there anyway (a bridge outside the structure) is drawn, with `<garden-opening>`.
     */
    private opensOntoDrop(a: GardenMesh, b: GardenMesh, x: number, base: number, z: number): boolean {
        if (!(a instanceof GardenRoom) || !(b instanceof GardenRoom))
            return false;
        if (Math.abs((a.position?.y ?? 0) - (b.position?.y ?? 0)) < GardenStructure.STOREY_STEP)
            return false;
        return !this.connectors.some(el => {
            el.mesh.computeWorldMatrix(true);
            let { minimumWorld: min, maximumWorld: max } = el.mesh.getBoundingInfo().boundingBox;
            let reach = this.openingWidth;
            let edge = el instanceof GardenStairs ? el.topEdge() : null;
            if (edge) {
                // A curved flight arrives at its top step, not anywhere round its box.
                let [p, q] = edge.map(e => Vector3.TransformCoordinates(new Vector3(e.x, 0, e.y), el.mesh.getWorldMatrix()));
                let along = q.subtract(p), length = along.x * along.x + along.z * along.z;
                let t = length > 0 ? Math.max(0, Math.min(1, ((x - p.x) * along.x + (z - p.z) * along.z) / length)) : 0;
                return Math.abs(max.y - base) < GardenStructure.STOREY_STEP / 2 &&
                    Math.hypot(x - p.x - along.x * t, z - p.z - along.z * t) <= reach;
            }
            return Math.abs(max.y - base) < GardenStructure.STOREY_STEP / 2 &&
                x >= min.x - reach && x <= max.x + reach && z >= min.z - reach && z <= max.z + reach;
        });
    }

    private cutDoorway(first: GardenMesh, second: GardenMesh, at: Vector3, floorY: number) {
        let scene = this.getScene();
        // Square in plan so it carves a clean opening whatever angle the walls meet at.
        let cutter = MeshBuilder.CreateBox("structure-wall-opening", {
            width: this.openingWidth,
            height: this.openingHeight,
            depth: this.openingWidth
        }, scene);
        cutter.position = new Vector3(at.x, floorY + this.openingHeight / 2, at.z);
        cutter.isVisible = false;

        let cutterCsg = CSG.FromMesh(cutter);
        for (let el of [first, second]) {
            let mesh: Mesh = CSG.FromMesh(el.mesh).subtract(cutterCsg).toMesh(el.id, el.getMaterial(), scene, true);
            el.setMesh(mesh);
            if (el instanceof GardenRoom)
                el.fixMaterialIndices();
        }

        cutter.dispose();
    }

    /**
     * How far below a room's floor top a doorway's cut goes: none. The cut stops at the
     * floor's top, so the threshold is level with both floors and never shows the ground.
     * It was a 5 cm groove, which left a lip at the far wall's face that a walking
     * camera's ellipsoid can't climb: walkers stopped in every doorway (jollify W10.4).
     */
    static readonly THRESHOLD_GROOVE = 0;

    /**
     * Where a doorway between `a` and `b` starts: just under the higher of their floor
     * tops (a box room's slab is centred on its floor level, so its top is half a
     * thickness up; a rotunda's, polygon's or slotted room's top is at its level). For
     * anything that isn't a room (stairs) its lowest point, as before. It used to be
     * the slabs' bottoms, which cut the higher slab right through: a slot to the
     * ground under every doorway.
     */
    private doorwayBase(a: GardenMesh, aMinY: number, b: GardenMesh, bMinY: number): number {
        let top = (el: GardenMesh, minY: number) => el instanceof GardenRoom
            ? (el.position?.y ?? 0) + (el.wallLoop ? 0 : el.thickness / 2) - GardenStructure.THRESHOLD_GROOVE
            : minY;
        return Math.max(top(a, aMinY), top(b, bMinY));
    }

    private cut(a: GardenMesh, b: GardenMesh, touchAxis: Axis, otherAxes: Axis[],
        overlap: Record<Axis, AxisOverlap>, aMin: Vector3, bMin: Vector3) {
        let scene = this.getScene();
        let size = { x: 0, y: 0, z: 0 };
        let center = { x: 0, y: 0, z: 0 };

        // Through both rooms' walls, however thick (a venue's 1.5 m walls), never less than opening-depth.
        let walls = (el: GardenMesh) => el instanceof GardenRoom ? el.walls : 0;
        let through = walls(a) + walls(b);
        size[touchAxis] = through > this.openingDepth ? through + 0.02 : this.openingDepth;
        center[touchAxis] = (overlap[touchAxis].lo + overlap[touchAxis].hi) / 2;

        for (let axis of otherAxes) {
            if (axis === "y") {
                let floor = this.doorwayBase(a, aMin.y, b, bMin.y);
                size.y = this.openingHeight;
                center.y = floor + this.openingHeight / 2;
            } else {
                let extent = overlap[axis].hi - overlap[axis].lo;
                size[axis] = Math.min(this.openingWidth, extent);
                center[axis] = (overlap[axis].lo + overlap[axis].hi) / 2;
            }
        }

        if (this.opensOntoDrop(a, b, center.x, center.y - size.y / 2, center.z))
            return;

        let cutter = MeshBuilder.CreateBox("structure-opening", {
            width: size.x, height: size.y, depth: size.z
        }, scene);
        cutter.position = new Vector3(center.x, center.y, center.z);
        cutter.isVisible = false;

        let cutterCsg = CSG.FromMesh(cutter);
        for (let el of [a, b]) {
            let mat = el.getMaterial();
            let mesh: Mesh = CSG.FromMesh(el.mesh).subtract(cutterCsg).toMesh(el.id, mat, scene, true);
            el.setMesh(mesh);
            // Same submesh/materialIndex scrambling as tryFloorOpening/cutFloor above --
            // see GardenRoom.fixMaterialIndices.
            if (el instanceof GardenRoom)
                el.fixMaterialIndices();
        }

        cutter.dispose();
    }
}
