import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { GardenMesh } from "./GardenMesh";

/**
 * A choose-the-answer quiz on a `texture="html"` card with `html-input` (see {@link "HtmlInput"!HtmlInput}):
 * the content's `.garden-quiz` elements, as Parterre writes a VR presentation's `::: quiz`:
 *
 * ```html
 * <div class="garden-quiz" data-answer="1">
 *   <p>Which planet is the largest?</p>
 *   <ol class="garden-quiz-choices"><li>Mars</li><li>Jupiter</li><li>Venus</li></ol>
 *   <p class="garden-quiz-check">Check</p>
 *   <p class="garden-quiz-result"></p>
 *   <blockquote class="garden-quiz-why">Jupiter is more than twice the mass of the others together.</blockquote>
 * </div>
 * ```
 *
 * `data-answer` holds the right choices, 0-based (`"0,2"`: several, and then each is chosen or not, right only when
 * exactly those are chosen; one: choosing another replaces it), as a deck's `<juel-quiz>`. The choices are mixed
 * as a deck's are, seeded by the question so every screen (and the deck) shows the same order; two or fewer keep
 * theirs, and `data-no-shuffle` keeps the written order (see {@link shuffle}). `data-answer` counts in the written
 * order; {@link answer}, {@link chosen} and the event's indices count in the order shown. Nothing shows which is
 * right until the quiz is checked: then the right choices get the class `right`, a wrong choice `wrong`, the quiz
 * `checked` and `is-right` or `is-wrong`, the result line says so (with the right answer when it was wrong), the
 * explanation (`.garden-quiz-why`) shows, and the check button says "Try again", which clears it. A chosen choice
 * has `chosen`; the one the keys are on has `at`. The mesh element fires `garden-quiz-checked` (detail
 * `{ right, chosen }`). A default look comes with it (a `<style id="garden-quiz-style">`, all in `:where()`, so any
 * page rule wins).
 *
 * **Input.** A tap (or a click, or a headset controller's trigger) on a choice chooses it; on the check button,
 * checks (or tries again). **One key works it all**, for switch users, whose single switch sends one key: Space and
 * Enter do the same thing, so either alone is enough.
 * - A short press moves the highlight (`at`) on: through the choices, then the check button, then round again.
 * - A press held for {@link holdMs} (600 ms; `data-hold="ms"` on the quiz for another time) does what the highlight
 *   is on: chooses that choice (with one right answer the highlight then goes to the check button, so the next hold
 *   checks), or checks, or tries again. It happens while the key is still down, when the time is up, so the person
 *   knows when to let go; the key's repeats are ignored.
 *
 * So a single switch answers with: press, press (to the answer), hold (choose), hold (check). Step-and-hold was
 * chosen over the other one-switch schemes because it needs no timing beyond "hold a moment" and never moves on
 * its own: automatic scanning (the highlight moving every second or so, a press choosing) punishes slow reactions
 * and races a show's speaker; and two keys (Space to move, Enter to choose) leave out the user who has one switch.
 * A two-switch user can still step with one key and hold the other.
 *
 * In a show that one switch moves through (`<garden-waypoint one-switch>`, which sets {@link onward}), the highlight
 * has one more place after the check button, a "Next" button (`.garden-quiz-next`) added to the quiz at the first key
 * press: held there, the show goes on, so nobody is kept at a question. Without such a show there is none.
 *
 * The keys go to the quiz the camera is facing within {@link reach} scene units (a VR stop's card ahead of you), and
 * only then: elsewhere Space and Enter are left alone, as are keys typed in a form field or with Ctrl, Alt or Meta.
 *
 * @category Core
 */
export class HtmlQuiz {
    /** How long a press is held to choose, in milliseconds (unless the quiz's `data-hold` says). */
    static holdMs = 600;
    /** How near (scene units) the camera must be to a quiz's card for the keys to work it. */
    static reach = 6;
    /** How far off the centre of view (degrees) a quiz's card may be for the keys to work it. */
    static facingDegrees = 50;

    /** Goes on to what's next after a quiz, set by a `<garden-waypoint one-switch>`; null: a quiz has no "Next". */
    static onward: (() => void) | null = null;

    private static quizzes = new Set<HtmlQuiz>();
    private static wired = new WeakMap<HTMLElement, HtmlQuiz>();
    private static listening = false;
    /** The key held down now, its quiz and its hold timer. */
    private static press: { key: string; quiz: HtmlQuiz; timer: ReturnType<typeof setTimeout>; held: boolean } | null = null;

    readonly answer: number[];
    readonly multiple: boolean;
    /** The chosen choices' indices. */
    readonly chosen = new Set<number>();
    /** Where the keys' highlight is: an index into {@link stops}, or -1 (nowhere yet). */
    at = -1;
    checked = false;

    private constructor(readonly root: HTMLElement, readonly element: GardenMesh) {
        const written = (root.dataset.answer ?? "").split(",").map(s => s.trim()).filter(s => /^\d+$/.test(s)).map(Number);
        const order = HtmlQuiz.shuffle(root);
        // The key is written in the source order: turned into places on the card.
        this.answer = written.map(i => order.indexOf(i)).filter(i => i >= 0).sort((a, b) => a - b);
        this.multiple = this.answer.length > 1 || root.hasAttribute("data-multiple");
        root.addEventListener("click", this.onClick);
    }

    /** Wires `root` (a `.garden-quiz`) on `element`'s card, once; returns its quiz. */
    static wire(root: HTMLElement, element: GardenMesh): HtmlQuiz {
        let quiz = HtmlQuiz.wired.get(root);
        if (quiz)
            return quiz;
        quiz = new HtmlQuiz(root, element);
        HtmlQuiz.wired.set(root, quiz);
        HtmlQuiz.quizzes.add(quiz);
        HtmlQuiz.addStyle();
        if (!HtmlQuiz.listening) {
            HtmlQuiz.listening = true;
            // Capture: ahead of the page's own handlers (a camera's jump on Space).
            window.addEventListener("keydown", HtmlQuiz.onKeyDown, true);
            window.addEventListener("keyup", HtmlQuiz.onKeyUp, true);
        }
        return quiz;
    }

    /**
     * Mixes the choices as a deck's `<juel-quiz>` does, so a quiz shows the same order on a card as in the deck:
     * seeded by the question's words (FNV-1a, then mulberry32 and Fisher–Yates, as juel's `QuizState`), so every
     * screen agrees; two or fewer choices (yes/no) keep their order, and so does a quiz with `data-no-shuffle`.
     * Moves the `<li>`s and returns the order shown, as source indices (also kept in `data-order`).
     */
    static shuffle(root: HTMLElement): number[] {
        const list = root.querySelector<HTMLElement>(".garden-quiz-choices");
        const items = list ? Array.from(list.children).filter((el): el is HTMLElement => el.tagName == "LI") : [];
        const order = items.map((_, i) => i);
        if (list && items.length > 2 && !root.hasAttribute("data-no-shuffle")) {
            const question = Array.from(root.children).find(el => !el.matches("ul, ol, blockquote, script, template, .garden-quiz-check, .garden-quiz-result"));
            const next = HtmlQuiz.random(HtmlQuiz.hashSeed(question?.textContent?.trim() ?? ""));
            for (let i = order.length - 1; i > 0; i--) {
                const j = Math.floor(next() * (i + 1));
                [order[i], order[j]] = [order[j], order[i]];
            }
            for (const i of order)
                list.appendChild(items[i]);
        }
        root.dataset.order = order.join(",");
        return order;
    }

    /** A 32-bit FNV-1a hash of a string (juel's `hashSeed`). */
    private static hashSeed(text: string): number {
        let h = 0x811c9dc5;
        for (let i = 0; i < text.length; i++) {
            h ^= text.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        return h >>> 0;
    }

    /** mulberry32, a small seeded random number source (juel's `QuizState`). */
    private static random(seed: number): () => number {
        let a = seed >>> 0;
        return () => {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /** The quiz wired on `root`, if any. */
    static of(root: HTMLElement): HtmlQuiz | undefined {
        return HtmlQuiz.wired.get(root);
    }

    get choices(): HTMLElement[] {
        return Array.from(this.root.querySelectorAll<HTMLElement>(".garden-quiz-choices > li"));
    }

    get checkButton(): HTMLElement | null {
        return this.root.querySelector<HTMLElement>(".garden-quiz-check");
    }

    /** The "Next" button, once a key has been pressed in a show that one switch moves through ({@link onward}). */
    get nextButton(): HTMLElement | null {
        return this.root.querySelector<HTMLElement>(".garden-quiz-next");
    }

    /** Where a short press moves the highlight: the choices, the check button and any "Next"; once checked, not the choices. */
    get stops(): HTMLElement[] {
        const buttons = [this.checkButton, this.nextButton].filter((el): el is HTMLElement => !!el);
        return this.checked ? buttons : [...this.choices, ...buttons];
    }

    /** Adds "Next" beside the check button, or takes it away, as {@link onward} is set or not. */
    private offerNext() {
        const next = this.nextButton;
        if (!HtmlQuiz.onward) {
            next?.remove();
            return;
        }
        if (next)
            return;
        const button = document.createElement("p"), check = this.checkButton;
        button.className = "garden-quiz-next";
        button.textContent = "Next";
        if (check) check.after(button);
        else this.root.append(button);
    }

    private onClick = (e: Event) => {
        const target = e.target as HTMLElement;
        const check = this.checkButton;
        if (check && (target == check || check.contains(target))) {
            this.at = this.stops.indexOf(check);
            this.activate(check);
            return;
        }
        const next = this.nextButton;
        if (next && (target == next || next.contains(target))) {
            this.activate(next);
            return;
        }
        const li = target.closest?.("li");
        const index = li ? this.choices.indexOf(li as HTMLElement) : -1;
        if (index >= 0) {
            this.at = this.stops.indexOf(li as HTMLElement);
            this.activate(li as HTMLElement);
        }
    };

    /** A short press: the highlight on to the next stop (from nowhere, the first). */
    step() {
        const stops = this.stops;
        if (!stops.length)
            return;
        this.at = (this.at + 1) % stops.length;
        this.show();
    }

    /** A held press: does what the highlight is on (nowhere yet: steps there first). */
    choose() {
        const stops = this.stops;
        if (this.at < 0 || this.at >= stops.length) {
            this.step();
            return;
        }
        this.activate(stops[this.at]);
    }

    /** Chooses a choice, or checks (tries again on a checked quiz), or goes on. */
    private activate(stop: HTMLElement) {
        if (stop == this.nextButton) {
            // Nothing highlighted when they come back to it.
            this.at = -1;
            this.show();
            HtmlQuiz.onward?.();
            return;
        }
        if (stop == this.checkButton) {
            if (this.checked) this.reset();
            else this.check();
            return;
        }
        const index = this.choices.indexOf(stop);
        if (index < 0 || this.checked)
            return;
        if (this.multiple) {
            if (this.chosen.has(index)) this.chosen.delete(index);
            else this.chosen.add(index);
        } else {
            this.chosen.clear();
            this.chosen.add(index);
            // One answer: the next thing to do is Check, so the highlight goes there.
            const check = this.checkButton;
            if (check) this.at = this.stops.indexOf(check);
        }
        this.show();
    }

    /** Marks it: right and wrong choices, the result, the explanation. Nothing chosen: says to choose first. */
    check() {
        const result = this.root.querySelector<HTMLElement>(".garden-quiz-result");
        if (!this.chosen.size) {
            if (result) result.textContent = this.multiple ? "Choose your answers first." : "Choose an answer first.";
            return;
        }
        this.checked = true;
        const right = this.chosen.size == this.answer.length && this.answer.every(i => this.chosen.has(i));
        if (result) {
            const answers = this.answer.map(i => this.choices[i]?.textContent?.trim()).filter(Boolean);
            result.textContent = right ? "Right!"
                : `Not quite: the answer ${answers.length > 1 ? "is " + answers.slice(0, -1).join(", ") + " and " + answers[answers.length - 1] : "is " + (answers[0] ?? "")}.`;
        }
        this.at = 0;
        this.show(right);
        this.element.dispatchEvent(new CustomEvent("garden-quiz-checked", { detail: { right, chosen: [...this.chosen].sort() }, bubbles: true, composed: true }));
    }

    /** Try again: nothing chosen, nothing marked, the highlight on the first choice. */
    reset() {
        this.checked = false;
        this.chosen.clear();
        const result = this.root.querySelector<HTMLElement>(".garden-quiz-result");
        if (result) result.textContent = "";
        this.at = this.choices.length ? 0 : -1;
        this.show();
    }

    /** The state as classes (and the check button's words), which redraws the card. */
    private show(right = this.checked && this.root.classList.contains("is-right")) {
        const choices = this.choices, stops = this.stops;
        choices.forEach((li, i) => {
            li.classList.toggle("chosen", this.chosen.has(i));
            li.classList.toggle("right", this.checked && this.answer.includes(i));
            li.classList.toggle("wrong", this.checked && this.chosen.has(i) && !this.answer.includes(i));
        });
        for (const el of [...choices, this.checkButton, this.nextButton].filter(Boolean) as HTMLElement[])
            el.classList.toggle("at", stops[this.at] == el);
        this.root.classList.toggle("checked", this.checked);
        this.root.classList.toggle("is-right", this.checked && right);
        this.root.classList.toggle("is-wrong", this.checked && !right);
        const check = this.checkButton;
        if (check) {
            check.dataset.label ??= check.textContent?.trim() || "Check";
            const words = this.checked ? "Try again" : check.dataset.label;
            if (check.textContent != words) check.textContent = words;
        }
    }

    /** The quiz the keys work now: the one whose card the camera faces most squarely, within reach. */
    static active(): HtmlQuiz | undefined {
        let best: HtmlQuiz | undefined, bestDot = Math.cos(HtmlQuiz.facingDegrees * Math.PI / 180);
        for (const quiz of Array.from(HtmlQuiz.quizzes)) {
            if (!quiz.root.isConnected || !quiz.element.isConnected) {
                if (!quiz.element.isConnected) HtmlQuiz.quizzes.delete(quiz);
                continue;
            }
            const mesh = quiz.element.mesh, camera = mesh?.getScene()?.activeCamera;
            if (!mesh || !camera || !mesh.isEnabled())
                continue;
            camera.computeWorldMatrix();
            const to = mesh.getBoundingInfo().boundingBox.centerWorld.subtract(camera.globalPosition);
            const distance = to.length();
            if (distance > HtmlQuiz.reach || distance < 1e-6)
                continue;
            const dot = Vector3.Dot(camera.getForwardRay(1).direction, to.scale(1 / distance));
            if (dot >= bestDot) {
                best = quiz;
                bestDot = dot;
            }
        }
        return best;
    }

    private static isKey(e: KeyboardEvent) {
        return (e.key == " " || e.code == "Space" || e.key == "Enter") && !e.ctrlKey && !e.altKey && !e.metaKey;
    }

    private static typing(e: KeyboardEvent) {
        const t = (e.composedPath?.()[0] ?? e.target) as HTMLElement;
        return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName ?? ""));
    }

    private static onKeyDown = (e: KeyboardEvent) => {
        if (!HtmlQuiz.isKey(e) || HtmlQuiz.typing(e))
            return;
        const press = HtmlQuiz.press;
        if (press && press.key == e.key) {
            // The key's own repeats while held (and a second down without an up): ignored, but not scrolling the page.
            e.preventDefault();
            return;
        }
        if (e.repeat || e.defaultPrevented)
            return;
        const quiz = HtmlQuiz.active();
        if (!quiz)
            return;
        e.preventDefault();
        quiz.offerNext();
        const hold = Number(quiz.root.dataset.hold) > 0 ? Number(quiz.root.dataset.hold) : HtmlQuiz.holdMs;
        const next = { key: e.key, quiz, held: false, timer: undefined as any };
        next.timer = setTimeout(() => {
            next.held = true;
            next.quiz.choose();
        }, hold);
        HtmlQuiz.press = next;
    };

    private static onKeyUp = (e: KeyboardEvent) => {
        const press = HtmlQuiz.press;
        if (!press || press.key != e.key)
            return;
        HtmlQuiz.press = null;
        clearTimeout(press.timer);
        e.preventDefault();
        if (!press.held)
            press.quiz.step();
    };

    /** The default look, once per page: choices as boxes, the highlight a thick gold edge, right green, wrong red. */
    private static addStyle() {
        if (document.getElementById("garden-quiz-style"))
            return;
        const style = document.createElement("style");
        style.id = "garden-quiz-style";
        style.textContent = `
:where(.garden-quiz) :where(.garden-quiz-choices) { list-style: none; padding: 0; margin: .3em 0; }
:where(.garden-quiz-choices) > :where(li) { border: 4px solid rgba(127, 127, 127, .6); border-radius: 14px; padding: .1em .5em; margin: 0 0 .25em; }
:where(.garden-quiz-choices) > :where(li)::before { content: "\\25CB  "; }
:where(.garden-quiz-choices) > :where(li.chosen) { background: rgba(127, 127, 127, .35); }
:where(.garden-quiz-choices) > :where(li.chosen)::before { content: "\\25CF  "; }
:where(.garden-quiz-choices) > :where(li.right) { background: rgba(42, 157, 143, .85); border-color: #2a9d8f; }
:where(.garden-quiz-choices) > :where(li.wrong) { background: rgba(231, 111, 81, .85); border-color: #e76f51; }
:where(.garden-quiz) :where(.garden-quiz-check) { display: inline-block; border: 4px solid rgba(127, 127, 127, .6); border-radius: 14px; padding: .05em .8em; margin: .1em 0; font-weight: bold; }
:where(.garden-quiz) :where(.garden-quiz-next) { display: inline-block; border: 4px solid rgba(127, 127, 127, .6); border-radius: 14px; padding: .05em .8em; margin: .1em 0 .1em .4em; font-weight: bold; }
:where(.garden-quiz) :where(.at) { border-color: #ffd166; border-width: 6px; }
:where(.garden-quiz) :where(.garden-quiz-result):empty { display: none; }
:where(.garden-quiz) :where(.garden-quiz-why) { display: none; }
:where(.garden-quiz.checked) :where(.garden-quiz-why) { display: block; }
`;
        document.head.appendChild(style);
    }
}
