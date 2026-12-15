/**
 * Reading a Word art picture (Juel's `juel.wordArt`, jollify WORD-ART-PLAN) for `<garden-word-art>`: its recipe
 * (the JSON in `<metadata><word-art>`) and its letters' outlines, which Juel saves as plain straight-line polygons
 * (`M x y L x y … Z`), each letter its own path from WA7b (`data-letter`/`data-word`), one path for all the letters
 * before that. Nothing here needs a font: the outlines are already drawn.
 * @module
 */

/** A point in the picture's own units (SVG: x right, y down). */
export interface WordArtPoint { x: number; y: number }
/** One closed outline. */
export type WordArtContour = WordArtPoint[];
/** An outline to make solid and the holes in it (an O's middle). */
export interface WordArtPiece { outer: WordArtContour; holes: WordArtContour[] }

/** What `<garden-word-art>` uses of a Word art's recipe (Juel's `WordArtRecipe`). */
export interface WordArtLook {
    lines?: string[];
    fill?: string;
    gradient?: { to: string; angle: number };
    edge?: { colour: string; depth: number; angle: number };
}

/** The recipe saved in a Word art picture, or null when it has none (any other SVG). */
export function readWordArtLook(svg: string): WordArtLook | null {
    const json = /<word-art\b[^>]*>([\s\S]*?)<\/word-art>/.exec(svg)?.[1];
    if (!json) return null;
    const text = json.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
    try {
        const look = JSON.parse(text);
        return look && typeof look === 'object' ? look : null;
    } catch {
        return null;
    }
}

/**
 * The letters' outlines, one list of contours a letter. A WA7b picture keeps each letter apart (in `<defs>` when it has
 * layers, else `data-letter` paths); an older one has every letter in one path, read as one "letter". Paths in a
 * pattern, a mask or a filter (stripes, a picture) aren't letters.
 */
export function readWordArtLetters(svg: string): WordArtContour[][] {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const inside = (p: Element, names: string) => !!p.parentElement?.closest(names);
    const all = Array.from(doc.querySelectorAll('path[d]')).filter(p => !inside(p, 'pattern, mask, filter, clipPath, metadata'));
    // Layered: the letters are the paths in <defs>, each drawn by every layer's <use>s. Plain: the paths themselves.
    const defined = all.filter(p => inside(p, 'defs'));
    const letters = defined.length ? defined : all;
    return letters.map(p => pathPolygons(p.getAttribute('d') ?? '')).filter(c => c.length);
}

/**
 * The closed polygons of an SVG path's `d`: absolute `M`, `L`, `H`, `V` and `Z` (what Juel writes), relative ones too.
 * A curve is followed to its end point only (Juel's Word art has none). Polygons of under three points are dropped.
 */
export function pathPolygons(d: string): WordArtContour[] {
    const out: WordArtContour[] = [];
    const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
    let current: WordArtContour = [];
    let x = 0, y = 0, startX = 0, startY = 0, command = '';
    const close = () => {
        // A last point back on the first adds nothing.
        if (current.length > 1) {
            const a = current[0], b = current[current.length - 1];
            if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) current.pop();
        }
        if (current.length >= 3) out.push(current);
        current = [];
    };
    const takes: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
    let i = 0;
    while (i < tokens.length) {
        if (/[a-zA-Z]/.test(tokens[i])) {
            command = tokens[i++];
            if (command === 'z' || command === 'Z') {
                close();
                x = startX; y = startY;
                continue;
            }
        }
        const lower = command.toLowerCase(), relative = command !== command.toUpperCase();
        const count = takes[lower];
        if (count === undefined || count === 0 || i + count > tokens.length) { i++; continue; }
        const n = tokens.slice(i, i + count).map(Number);
        i += count;
        if (lower === 'm') {
            close();
            x = relative ? x + n[0] : n[0]; y = relative ? y + n[1] : n[1];
            startX = x; startY = y;
            current.push({ x, y });
            // Pairs after a moveto are linetos.
            command = relative ? 'l' : 'L';
            continue;
        }
        if (lower === 'h') x = relative ? x + n[0] : n[0];
        else if (lower === 'v') y = relative ? y + n[0] : n[0];
        else { x = relative ? x + n[count - 2] : n[count - 2]; y = relative ? y + n[count - 1] : n[count - 1]; }
        current.push({ x, y });
    }
    close();
    return out;
}

/** Twice the signed area of a contour: positive when it winds clockwise on screen (x right, y down). */
export function contourArea(c: WordArtContour): number {
    let sum = 0;
    for (let i = 0; i < c.length; i++) {
        const a = c[i], b = c[(i + 1) % c.length];
        sum += a.x * b.y - b.x * a.y;
    }
    return sum;
}

/** Whether `p` is inside `c` (even-odd crossing). */
export function insideContour(p: WordArtPoint, c: WordArtContour): boolean {
    let inside = false;
    for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
        const a = c[i], b = c[j];
        if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

/**
 * A letter's contours sorted into solid pieces and their holes: a contour inside an even number of the others is a
 * piece (an O's ring, the dot of an i), inside an odd number a hole in the smallest piece round it (an O's middle;
 * a piece inside that hole, as in ®, is a piece again). Tiny slivers (under a millionth of the letter's box) go.
 */
export function nestContours(contours: WordArtContour[]): WordArtPiece[] {
    const box = contours.flat().reduce((b, p) => ({ minX: Math.min(b.minX, p.x), maxX: Math.max(b.maxX, p.x), minY: Math.min(b.minY, p.y), maxY: Math.max(b.maxY, p.y) }),
        { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
    const least = (box.maxX - box.minX) * (box.maxY - box.minY) * 1e-6;
    const kept = contours.filter(c => Math.abs(contourArea(c)) / 2 > least);
    const area = kept.map(c => Math.abs(contourArea(c)));
    // A point well inside each contour's edge (its first corner can sit on another's edge): the middle of its first
    // edge, nudged a hair to the side the contour's area is on.
    const probe = kept.map((c, k) => {
        const a = c[0], b = c[1], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, side = contourArea(c) > 0 ? 1 : -1;
        // Clockwise on screen (y down): the inside is on the right of the edge's direction.
        const nx = -(b.y - a.y) / len * side, ny = (b.x - a.x) / len * side;
        const step = Math.max(1e-6, Math.sqrt(area[k]) * 1e-4);
        return { x: mx + nx * step, y: my + ny * step };
    });
    const parents = kept.map((_, i) => kept.map((c, j) => j).filter(j => j !== i && area[j] > area[i] && insideContour(probe[i], kept[j])));
    const depth = parents.map(p => p.length);
    const pieces = new Map<number, WordArtPiece>();
    kept.forEach((c, i) => { if (depth[i] % 2 === 0) pieces.set(i, { outer: c, holes: [] }); });
    kept.forEach((c, i) => {
        if (depth[i] % 2 === 0) return;
        // Its piece: the smallest contour round it, one level out.
        const owner = parents[i].filter(j => depth[j] === depth[i] - 1).sort((a, b) => area[a] - area[b])[0];
        if (owner !== undefined) pieces.get(owner)?.holes.push(c);
    });
    return [...pieces.values()];
}
