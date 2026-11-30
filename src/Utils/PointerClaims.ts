/**
 * Pointers (fingers, a mouse) that one control has taken for itself, so another listening on
 * the same canvas lets go of them: a walker held down to walk (tap-to-walk's hold) claims its
 * finger, and the follow camera stops turning with that finger, so a second finger can look
 * round while the first walks, like a controller's two sticks.
 *
 * @category Utils
 */
export module PointerClaims {
    const claimed = new Set<number>();

    /** Takes `pointerId` (a `PointerEvent.pointerId`). */
    export function claim(pointerId: number) {
        claimed.add(pointerId);
    }

    /** Lets it go again (the finger lifted). */
    export function release(pointerId: number) {
        claimed.delete(pointerId);
    }

    /** True while some control has it. */
    export function has(pointerId: number): boolean {
        return claimed.has(pointerId);
    }
}
