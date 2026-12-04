import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { SubMesh } from "@babylonjs/core/Meshes/subMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";

/**
 * One stretch of wall a fitted picture is centred on: a run of its centreline (mesh-local, on the
 * floor plane) with no sharp corner in it. A `closed` face goes all the way round (a rotunda's ring),
 * and its picture is centred on the point of the ring furthest south (-z).
 */
export interface WallFitFace {
    points: Vector3[];
    closed: boolean;
}

/**
 * How a wall-shaped mesh shows a `<garden-texture fit>` picture (see {@link layWallFit}): its faces, the
 * height its broad faces show (mesh-local y, `bottom` to `top`; anything below `bottom`, a wall's base
 * sunk into a floor, isn't counted) and its thickness. A `<garden-room>` that isn't a plain box, a
 * free-standing `<garden-wall>` and a `<garden-box wall>` give one as `wallFit`.
 *
 * @category Utilities
 */
export interface WallFit {
    faces: WallFitFace[];
    bottom: number;
    top: number;
    thickness: number;
}

/** A turn sharper than this (degrees) starts a new face: a polygon's corner, not a curve's step. */
export const WALL_FIT_CORNER = 20;

/**
 * A centreline as faces: split at every corner sharper than {@link WALL_FIT_CORNER}. A closed loop with
 * no such corner (a ring) is one closed face; `edges` makes every edge a face of its own (a polygon room,
 * whose edges each show the picture, as a box room's four walls do).
 */
export function wallFitFaces(points: Vector3[], closed: boolean, edges = false): WallFitFace[] {
    let pts = points.filter((p, i) => i == 0 || Vector3.Distance(p, points[i - 1]) > 1e-4);
    if (closed && pts.length > 2 && Vector3.Distance(pts[0], pts[pts.length - 1]) < 1e-4)
        pts.pop();
    if (pts.length < 2)
        return [];
    let n = pts.length;
    let turn = (i: number) => {
        let a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
        let u = b.subtract(a), v = c.subtract(b);
        u.y = v.y = 0;
        if (u.length() < 1e-9 || v.length() < 1e-9)
            return 0;
        let cos = Vector3.Dot(u.normalize(), v.normalize());
        return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
    };
    let corners: number[] = [];
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++)
        if (edges || turn(i) > WALL_FIT_CORNER)
            corners.push(i);
    if (!closed) {
        let faces: WallFitFace[] = [], start = 0;
        for (let c of corners.concat([n - 1])) {
            faces.push({ points: pts.slice(start, c + 1).map(p => p.clone()), closed: false });
            start = c;
        }
        return faces;
    }
    if (!corners.length)
        return [{ points: pts.map(p => p.clone()), closed: true }];
    let faces: WallFitFace[] = [];
    for (let k = 0; k < corners.length; k++) {
        let from = corners[k], to = corners[(k + 1) % corners.length], run: Vector3[] = [];
        for (let i = from; ; i = (i + 1) % n) {
            run.push(pts[i].clone());
            if (i == to && run.length > 1)
                break;
        }
        faces.push({ points: run, closed: false });
    }
    return faces;
}

/** A face's runs, with how far along the face each starts. */
function segments(face: WallFitFace) {
    let pts = face.closed ? face.points.concat([face.points[0]]) : face.points;
    let runs: { a: Vector3; b: Vector3; t: Vector3; from: number; length: number }[] = [];
    let along = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
        let a = pts[i], b = pts[i + 1], d = b.subtract(a);
        d.y = 0;
        let length = d.length();
        if (length < 1e-9)
            continue;
        runs.push({ a, b, t: d.scale(1 / length), from: along, length });
        along += length;
    }
    let total = along;
    // Where its picture is centred, as a distance along it: the middle, or a ring's southmost point.
    let centre = total / 2;
    if (face.closed) {
        let best = Infinity;
        for (let r of runs)
            for (let k = 0; k <= 8; k++) {
                let p = Vector3.Lerp(r.a, r.b, k / 8);
                if (p.z < best - 1e-9) {
                    best = p.z;
                    centre = r.from + r.length * k / 8;
                }
            }
    }
    return { runs, total, centre };
}

/**
 * Lays a `<garden-texture fit>` picture on the broad faces of a wall: on each face (see {@link WallFitFace})
 * it is centred along the face and up its height, upright and the right way round from either side, as
 * large as fits the face (its length less the wall's thickness, so a mitred inside corner doesn't cut it)
 * and its height, at `aspect` (across over up). The canvas has a border of background round the picture:
 * `kU` and `kV` are the canvas's size over the picture's, across and up. Every other face (the top, the
 * bottom, the ends, a doorway's sides) is laid on the border, so with a clamped texture it shows the
 * background. Only the triangles of the submeshes `wears` names are laid; the rest keep their UVs.
 *
 * A broad face's normals are made level (its picture lit evenly from foot to top).
 * Each triangle gets vertices of its own (a swept wall shares a vertex between its side and its top), so
 * the vertex data is rebuilt, the triangles in the same order and the submeshes over the same ranges.
 *
 * @category Utilities
 */
export function layWallFit(mesh: Mesh, fit: WallFit, aspect: number, kU: number, kV: number, wears: (materialIndex: number) => boolean) {
    let indices = mesh.getIndices(), positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!indices || !positions || !fit.faces.length)
        return;
    let kinds = mesh.getVerticesDataKinds();
    let data: { [kind: string]: { from: ArrayLike<number>; stride: number; to: number[] } } = {};
    for (let kind of kinds) {
        let from = mesh.getVerticesData(kind);
        let buffer = mesh.getVertexBuffer(kind);
        if (from && buffer)
            data[kind] = { from, stride: buffer.getSize(), to: [] };
    }
    if (!data[VertexBuffer.UVKind])
        data[VertexBuffer.UVKind] = { from: new Float32Array((positions.length / 3) * 2), stride: 2, to: [] };
    let uvs = data[VertexBuffer.UVKind];
    let normals = mesh.getVerticesData(VertexBuffer.NormalKind);

    let height = Math.max(fit.top - fit.bottom, 1e-6), middle = (fit.top + fit.bottom) / 2;
    let faces = fit.faces.map(face => {
        let s = segments(face);
        let width = Math.min(Math.max(s.total - (face.closed ? 0 : fit.thickness), 0.05), height * aspect);
        return { ...s, closed: face.closed, width, high: width / aspect };
    });

    let subs = (mesh.subMeshes ?? []).map(sub => ({ materialIndex: sub.materialIndex, indexStart: sub.indexStart, indexCount: sub.indexCount }));
    let laid = (index: number) => {
        let sub = subs.find(s => index >= s.indexStart && index < s.indexStart + s.indexCount);
        return sub ? wears(sub.materialIndex) : subs.length == 0;
    };
    let at = (i: number) => new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    let out: number[] = [];
    for (let t = 0; t + 2 < indices.length; t += 3) {
        let corners = [indices[t], indices[t + 1], indices[t + 2]];
        let place: ((p: Vector3) => [number, number]) | null = null;
        // A broad face's vertices face straight out: a swept wall's tip up or down at its edges (they're
        // shared with its top and bottom), which shaded its picture dark at the foot and bright at the top.
        let level = false, normalOf = new Vector3(0, 0, 1);
        if (laid(t)) {
            let [p0, p1, p2] = corners.map(at);
            let normal = Vector3.Cross(p1.subtract(p0), p2.subtract(p0));
            if (normals) {
                // Face the way its vertices' normals do (Babylon's winding convention isn't assumed).
                let n = new Vector3(0, 0, 0);
                for (let c of corners) n.addInPlace(new Vector3(normals[c * 3], normals[c * 3 + 1], normals[c * 3 + 2]));
                if (Vector3.Dot(normal, n) < 0) normal.scaleInPlace(-1);
            }
            if (normal.length() > 1e-12) {
                normal.normalize();
                if (Math.abs(normal.y) < 0.5) {
                    let flat = new Vector3(normal.x, 0, normal.z).normalize();
                    let centroid = p0.add(p1).add(p2).scale(1 / 3);
                    // The run it lies along: near it, and square to it (a doorway's side isn't).
                    let best: { face: typeof faces[0]; run: typeof faces[0]["runs"][0]; along: number; square: number } | null = null, cost = Infinity;
                    for (let face of faces)
                        for (let run of face.runs) {
                            let rel = centroid.subtract(run.a);
                            let along = Math.max(0, Math.min(run.length, rel.x * run.t.x + rel.z * run.t.z));
                            let dx = rel.x - run.t.x * along, dz = rel.z - run.t.z * along;
                            let square = Math.abs(flat.x * -run.t.z + flat.z * run.t.x);
                            let c = Math.hypot(dx, dz) + 10 * (1 - square);
                            if (c < cost) {
                                cost = c;
                                best = { face, run, along, square };
                            }
                        }
                    normalOf = flat;
                    if (best && best.square > 0.7) {
                        let { face, run } = best;
                        // Across runs to the viewer's right, seen from the side this face looks out to.
                        let right = new Vector3(-flat.z, 0, flat.x);
                        let sign = Vector3.Dot(right, run.t) >= 0 ? 1 : -1;
                        level = true;
                        place = p => {
                            let rel = p.subtract(run.a);
                            let s = run.from + rel.x * run.t.x + rel.z * run.t.z - face.centre;
                            if (face.closed)
                                s = ((s % face.total) + face.total * 1.5) % face.total - face.total / 2;
                            return [0.5 + sign * s / (face.width * kU), 0.5 + (p.y - middle) / (face.high * kV)];
                        };
                    }
                }
            }
            // Not a broad face: the border, which a clamped texture shows as the background.
            place ??= () => [0, 0];
        }
        for (let c of corners) {
            for (let kind in data) {
                let { from, stride, to } = data[kind];
                if (kind == VertexBuffer.UVKind && place) {
                    let [u, v] = place(at(c));
                    to.push(u, v);
                } else if (kind == VertexBuffer.NormalKind && level) {
                    let n = new Vector3(from[c * 3], 0, from[c * 3 + 2]);
                    if (n.length() < 0.1)
                        n = new Vector3(normalOf.x, 0, normalOf.z);
                    n.normalize();
                    to.push(n.x, n.y, n.z);
                } else
                    for (let k = 0; k < stride; k++)
                        to.push(from[c * stride + k]);
            }
            out.push(out.length);
        }
    }
    for (let kind in data)
        mesh.setVerticesData(kind, data[kind].to, mesh.getVertexBuffer(kind)?.isUpdatable() ?? false, data[kind].stride);
    mesh.setIndices(out, out.length);
    if (subs.length) {
        mesh.subMeshes = [];
        for (let s of subs)
            SubMesh.AddToMesh(s.materialIndex, s.indexStart, s.indexCount, s.indexStart, s.indexCount, mesh);
    }
}
