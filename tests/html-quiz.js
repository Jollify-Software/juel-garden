// Browser test of a quiz on a texture="html" card with html-input (src/HtmlInput.ts, src/HtmlQuiz.ts): Jollify's
// VR presentations put a deck's `::: quiz` on a stop's card (DOCUMENT-ROUNDS-FIXES-PLAN W9.1, QUESTIONS §68 Q1).
// The answer stays hidden until checked (no `right` class, no explanation, the right choice's pixels on the card not
// green); a tap on the card (a real mouse click on the canvas, picked through to the content) chooses and checks;
// one key works it all (Space or Enter: a short press steps, a held one chooses or checks); keys go to the card the
// camera faces, and are left alone when it faces away. The choices are mixed as a deck's are (seeded by the question).
// Run after a build: npm run test:html-quiz.
const { run } = require("./harness");

const html = `
<style>.card { box-sizing: border-box; width: 100%; height: 100%; padding: 30px; background: rgb(20, 30, 60); color: white; font: 34px/1.2 sans-serif; }</style>
<garden-scene>
  <garden-camera type="free" position="0 1.5 -3"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-plane id="card" width="3" height="2" position="0 1.5 0" texture="html" html-size="960 640" html-unlit html-input>
    <div class="card"><h1>Planets</h1>
      <div class="garden-quiz" data-answer="1" data-no-shuffle>
        <p>Which planet is the largest?</p>
        <ol class="garden-quiz-choices"><li>Mars</li><li>Jupiter</li><li>Venus</li></ol>
        <p class="garden-quiz-check">Check</p>
        <p class="garden-quiz-result"></p>
        <blockquote class="garden-quiz-why">More than twice the others together.</blockquote>
      </div>
    </div>
  </garden-plane>
  <garden-plane id="many" width="3" height="2" position="0 1.5 -8" rotation="0 180 0" texture="html" html-size="960 640" html-input>
    <div class="garden-quiz" data-answer="0,2" data-no-shuffle><p>Which are planets?</p>
      <ol class="garden-quiz-choices"><li>Mars</li><li>The Moon</li><li>Venus</li></ol><p class="garden-quiz-check">Check</p><p class="garden-quiz-result"></p></div>
  </garden-plane>
  <garden-plane id="mixed" width="3" height="2" position="9 1.5 0" texture="html" html-size="960 640" html-input>
    <div><div class="garden-quiz" data-answer="1"><p>Which of these is a mammal?</p>
      <ol class="garden-quiz-choices"><li>Snake</li><li>Whale</li><li>Eagle</li><li>Frog</li></ol><p class="garden-quiz-check">Check</p><p class="garden-quiz-result"></p></div>
    <div class="garden-quiz" data-answer="0"><p>Is the Sun a star?</p>
      <ol class="garden-quiz-choices"><li>Yes</li><li>No</li></ol><p class="garden-quiz-check">Check</p><p class="garden-quiz-result"></p></div></div>
  </garden-plane>
</garden-scene>`;

run(html, async ({ page, check, frames }) => {
    // The card drawn again after a change (or 5 s, whichever is first: a change that draws nothing new mustn't hang it).
    const drawn = () => page.evaluate(() => new Promise(r => {
        document.getElementById("card").addEventListener("garden-html-rendered", () => setTimeout(r, 100), { once: true });
        setTimeout(r, 5000);
    }));
    await page.waitForFunction(() => ["card", "many", "mixed"].every(id => document.getElementById(id).mesh?.material?.diffuseTexture?.getSize().width > 4), null, { timeout: 20000 });
    await page.waitForTimeout(800);
    await frames(5);

    // The quiz's state, read off its classes.
    const state = sel => page.evaluate(sel => {
        const q = document.querySelector(sel);
        const lis = Array.from(q.querySelectorAll(".garden-quiz-choices > li"));
        const why = q.querySelector(".garden-quiz-why");
        return {
            chosen: lis.map((li, i) => li.classList.contains("chosen") ? i : -1).filter(i => i >= 0),
            right: lis.map((li, i) => li.classList.contains("right") ? i : -1).filter(i => i >= 0),
            wrong: lis.map((li, i) => li.classList.contains("wrong") ? i : -1).filter(i => i >= 0),
            at: [...lis, q.querySelector(".garden-quiz-check")].findIndex(el => el.classList.contains("at")),
            checked: q.classList.contains("checked"), isRight: q.classList.contains("is-right"),
            result: q.querySelector(".garden-quiz-result").textContent, button: q.querySelector(".garden-quiz-check").textContent.trim(),
            why: why ? getComputedStyle(why).display != "none" : null,
        };
    }, sel);
    const card = ".garden-html-host .card .garden-quiz";

    // The screen point over an element of the card's content: the content box's point to a texture point, then a
    // search of the screen for the pick that lands there (no assumption about which way the plane's UVs run).
    const screenPoint = text => page.evaluate(text => {
        const host = document.querySelector(".garden-html-host .card").parentElement, box = host.getBoundingClientRect();
        const el = Array.from(host.querySelectorAll(".garden-quiz-choices > li, .garden-quiz-check")).find(e => e.textContent.trim() == text);
        const r = el.getBoundingClientRect();
        const u = (r.left + r.width / 2 - box.left) / box.width, v = 1 - (r.top + r.height / 2 - box.top) / box.height;
        const scene = document.querySelector("garden-scene").scene, mesh = document.getElementById("card").mesh;
        // The plane's corners by their texture points, so (u, v) is found on it whichever way its UVs run.
        const pos = mesh.getVerticesData("position"), uvs = mesh.getVerticesData("uv");
        const corner = (cu, cv) => { for (let i = 0; i < uvs.length / 2; i++) if (Math.round(uvs[2 * i]) == cu && Math.round(uvs[2 * i + 1]) == cv) return new BABYLON.Vector3(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]); };
        const p00 = corner(0, 0), p10 = corner(1, 0), p01 = corner(0, 1);
        const local = p00.add(p10.subtract(p00).scale(u)).add(p01.subtract(p00).scale(v));
        const world = BABYLON.Vector3.TransformCoordinates(local, mesh.getWorldMatrix());
        const engine = scene.getEngine(), w = engine.getRenderWidth(), h = engine.getRenderHeight();
        const n = BABYLON.Vector3.TransformCoordinates(world, scene.getTransformMatrix());
        const canvas = engine.getRenderingCanvas(), cr = canvas.getBoundingClientRect();
        const x = (n.x + 1) / 2 * cr.width, y = (1 - n.y) / 2 * cr.height;
        // Checked by a pick there: it lands on the card at that texture point.
        const pick = scene.pick(x * w / cr.width, y * h / cr.height, m => m == mesh);
        const uv = pick.hit ? pick.getTextureCoordinates() : null;
        return { x: cr.left + x, y: cr.top + y, d: uv ? Math.hypot(uv.x - u, uv.y - v) : 1 };
    }, text);
    // The card texture's pixel at the middle of a choice.
    const pixelOf = text => page.evaluate(text => {
        const host = document.querySelector(".garden-html-host .card").parentElement, box = host.getBoundingClientRect();
        const el = Array.from(host.querySelectorAll(".garden-quiz-choices > li")).find(e => e.textContent.trim() == text);
        const r = el.getBoundingClientRect();
        const t = document.getElementById("card").mesh.material.diffuseTexture, { width, height } = t.getSize();
        // Near the choice's right end, past its words.
        const fx = (r.right - 20 - box.left) / box.width, fy = (r.top + r.height / 2 - box.top) / box.height;
        return Array.from(t.getContext().getImageData(Math.floor(fx * width), Math.floor(fy * height), 1, 1).data);
    }, text);
    const green = px => px[1] > 120 && px[1] > px[0] + 50;

    const s0 = await state(card);
    check("before checking: no answer shown (no right/wrong, no explanation, nothing chosen)",
        s0.right.length == 0 && s0.wrong.length == 0 && s0.why === false && !s0.checked && s0.chosen.length == 0, JSON.stringify(s0));
    const before = await pixelOf("Jupiter");
    check("before checking: the right choice isn't green on the card", !green(before), JSON.stringify(before));

    // --- By tap: Mars (wrong), then Check.
    const mars = await screenPoint("Mars");
    check("the card's choices are on screen", !!mars && mars.d < 0.03, JSON.stringify(mars));
    let wait = drawn();
    await page.mouse.click(mars.x, mars.y);
    await wait;
    const s1 = await state(card);
    check("a tap on Mars chooses it, and still shows no answer", s1.chosen.join() == "0" && s1.right.length == 0 && s1.why === false, JSON.stringify(s1));
    const checkAt = await screenPoint("Check");
    wait = drawn();
    await page.mouse.click(checkAt.x, checkAt.y);
    await wait;
    const s2 = await state(card);
    check("a tap on Check marks it: Jupiter right, Mars wrong, the explanation shown",
        s2.checked && !s2.isRight && s2.right.join() == "1" && s2.wrong.join() == "0" && s2.why === true && /Not quite: the answer is Jupiter/.test(s2.result), JSON.stringify(s2));
    const after = await pixelOf("Jupiter");
    check("after checking: the right choice is green on the card", green(after), JSON.stringify(after));
    check("the check button says Try again", s2.button == "Try again", s2.button);
    wait = drawn();
    await page.mouse.click(checkAt.x, checkAt.y);
    await wait;
    const s3 = await state(card);
    check("a tap on Try again clears it", !s3.checked && s3.chosen.length == 0 && s3.right.length == 0 && s3.result == "", JSON.stringify(s3));

    // --- By one key only. Short presses step; a held one chooses, then checks.
    const tap = async key => { await page.keyboard.down(key); await page.waitForTimeout(80); await page.keyboard.up(key); await page.waitForTimeout(60); };
    const hold = async key => { await page.keyboard.down(key); await page.waitForTimeout(900); await page.keyboard.up(key); await page.waitForTimeout(60); };
    await page.evaluate(() => document.activeElement?.blur?.());
    // Try again left the highlight on the first choice: one press moves it to Jupiter.
    await tap("Space");
    const k1 = await state(card);
    check("Space (short): the highlight moves on, nothing chosen", k1.at == 1 && k1.chosen.length == 0, JSON.stringify(k1));
    await hold("Space");
    const k2 = await state(card);
    check("Space (held): chooses Jupiter, and the highlight goes to Check; still no answer shown",
        k2.chosen.join() == "1" && k2.at == 3 && !k2.checked && k2.right.length == 0 && k2.why === false, JSON.stringify(k2));
    await hold("Space");
    const k3 = await state(card);
    check("Space (held) on Check: checked, right", k3.checked && k3.isRight && k3.result == "Right!" && k3.why === true, JSON.stringify(k3));
    // The same with Enter alone (Try again, then step, step, hold, hold).
    await hold("Enter");
    const k4 = await state(card);
    check("Enter (held) on Try again: cleared, highlight on the first choice", !k4.checked && k4.chosen.length == 0 && k4.at == 0, JSON.stringify(k4));
    await tap("Enter");
    await tap("Enter");
    await tap("Enter");
    await tap("Enter");
    const k5 = await state(card);
    check("Enter (short) steps round: choices, Check, back to the first", k5.at == 0, JSON.stringify(k5));
    await hold("Enter");
    await hold("Enter");
    const k6 = await state(card);
    check("Enter alone answers it: Mars chosen and checked, wrong", k6.checked && !k6.isRight && k6.wrong.join() == "0" && k6.right.join() == "1", JSON.stringify(k6));
    await hold("Enter");

    // Facing away (the other card is behind, 8 m off, out of reach): Space and Enter are left alone.
    const away = await page.evaluate(() => {
        const cam = document.querySelector("garden-scene").scene.activeCamera;
        cam.rotation.y = Math.PI / 2;
        let prevented = null;
        const e = new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });
        window.dispatchEvent(e);
        prevented = e.defaultPrevented;
        window.dispatchEvent(new KeyboardEvent("keyup", { key: " ", code: "Space", bubbles: true, cancelable: true }));
        cam.rotation.y = 0;
        return prevented;
    });
    const k7 = await state(card);
    check("facing away: Space isn't taken and the quiz doesn't move", away === false && k7.at == 0 && !k7.checked, JSON.stringify({ away, k7 }));

    // Several right answers: each chosen or not, right only when exactly those are chosen.
    const many = await page.evaluate(() => {
        const el = document.getElementById("many"), host = document.querySelector(".garden-html-host .garden-quiz[data-answer='0,2']").parentElement;
        const box = host.getBoundingClientRect();
        const at = text => {
            const t = Array.from(host.querySelectorAll(".garden-quiz-choices > li, .garden-quiz-check")).find(e => e.textContent.trim() == text);
            const r = t.getBoundingClientRect();
            return JuelGarden.HtmlInput.clickAt(el, (r.left + 5 - box.left) / box.width, 1 - (r.top + r.height / 2 - box.top) / box.height);
        };
        at("Mars"); at("Venus");
        const quiz = JuelGarden.HtmlQuiz.of(host.querySelector(".garden-quiz"));
        const chosen = [...quiz.chosen].sort().join();
        at("Check");
        return { chosen, right: quiz.root.classList.contains("is-right") };
    });
    check("several answers: both chosen by tap, checked right", many.chosen == "0,2" && many.right, JSON.stringify(many));

    // Mixed as a deck's quiz is (P1): juel's QuizState gives "Which of these is a mammal?" with four choices the order
    // 0,2,3,1, so the card shows Snake, Eagle, Frog, Whale, and the key (Whale, written 1) is the fourth place. Two
    // choices keep their order; data-no-shuffle (the cards above) keeps the written one.
    const mixed = await page.evaluate(() => {
        const roots = Array.from(document.querySelectorAll(".garden-html-host .garden-quiz"));
        const mammal = roots.find(r => /mammal/.test(r.textContent)), sun = roots.find(r => /Sun/.test(r.textContent));
        const words = r => Array.from(r.querySelectorAll(".garden-quiz-choices > li")).map(li => li.textContent.trim()).join();
        const quiz = JuelGarden.HtmlQuiz.of(mammal), planets = roots.find(r => /largest/.test(r.textContent));
        const out = { shown: words(mammal), order: mammal.dataset.order, answer: quiz?.answer.join(), sun: words(sun), sunAnswer: JuelGarden.HtmlQuiz.of(sun)?.answer.join(), written: words(planets) };
        mammal.querySelectorAll(".garden-quiz-choices > li")[3].click();
        mammal.querySelector(".garden-quiz-check").click();
        out.right = mammal.classList.contains("is-right");
        out.marked = Array.from(mammal.querySelectorAll(".garden-quiz-choices > li.right")).map(li => li.textContent.trim()).join();
        quiz.reset();
        mammal.querySelectorAll(".garden-quiz-choices > li")[0].click();
        quiz.check();
        out.wrong = mammal.querySelector(".garden-quiz-result").textContent;
        return out;
    });
    check("four choices are mixed as the deck mixes them (Snake, Eagle, Frog, Whale)", mixed.shown == "Snake,Eagle,Frog,Whale" && mixed.order == "0,2,3,1", JSON.stringify(mixed));
    check("the key follows the mixing: Whale (written 1) is the right one, in the fourth place", mixed.answer == "3" && mixed.right && mixed.marked == "Whale" && /the answer is Whale/.test(mixed.wrong), JSON.stringify(mixed));
    check("two choices keep their order", mixed.sun == "Yes,No" && mixed.sunAnswer == "0", JSON.stringify(mixed));
    check("data-no-shuffle keeps the written order", mixed.written == "Mars,Jupiter,Venus", JSON.stringify(mixed));
}, { viewport: { width: 1000, height: 700 } });
