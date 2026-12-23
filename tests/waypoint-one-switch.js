// Browser test of <garden-waypoint one-switch>: someone whose single switch sends one key (Space or Enter) goes
// through a whole show with it. On an ordinary stop a press, short or long, flies to the next; a press during the
// flight does nothing (a shaky second press skips no stop). At a stop whose card holds a quiz the keys answer it, and
// a "Next" beside Check goes on. Controls: without `one-switch` Space moves nothing and a quiz gets no "Next"; a key
// typed in a field, or on a focused button, doesn't move the show. Run after a build: node tests/waypoint-one-switch.js.
const { run } = require("./harness");

const scene = attributes => `
<input id="field"><button id="button">A button</button>
<garden-scene>
  <garden-camera type="free" position="0 1.6 0">
    <garden-waypoint waypoints="#a #b #c" offset="0 1.6 0" speed="4" dwell="0" loop="false" fade-others ${attributes}></garden-waypoint>
  </garden-camera>
  <garden-light></garden-light>
  <garden-cylinder id="a" height="0.2" diameter="1.5" position="0 0 0" look-at="#a-card"></garden-cylinder>
  <garden-plane id="a-card" width="3" height="2" position="0 1.6 3"></garden-plane>
  <garden-cylinder id="b" height="0.2" diameter="1.5" position="0 0 12" look-at="#b-card"></garden-cylinder>
  <garden-plane id="b-card" width="3" height="2" position="0 1.6 15" texture="html" html-size="960 640" html-input>
    <div class="garden-quiz" data-answer="1" data-no-shuffle><p>Which planet is the largest?</p>
      <ol class="garden-quiz-choices"><li>Mars</li><li>Jupiter</li></ol>
      <p class="garden-quiz-check">Check</p><p class="garden-quiz-result"></p></div>
  </garden-plane>
  <garden-cylinder id="c" height="0.2" diameter="1.5" position="0 0 24" look-at="#c-card"></garden-cylinder>
  <garden-plane id="c-card" width="3" height="2" position="0 1.6 27"></garden-plane>
</garden-scene>`;

run(scene("one-switch"), async ({ page, check, open }) => {
    const ready = async () => {
        await page.waitForFunction(() => Array.isArray(document.querySelector("garden-waypoint").waypoints)
            && !!document.querySelector(".garden-html-host .garden-quiz"), null, { timeout: 30000 });
        await page.waitForTimeout(800);
        await page.evaluate(() => { window.ends = 0; document.addEventListener("waypoint-end", () => window.ends++); });
    };
    const index = () => page.evaluate(() => document.querySelector("garden-waypoint").index);
    const landed = () => page.waitForFunction(() => {
        const s = document.querySelector("garden-scene").scene;
        return !s.getAnimatableByTarget(s.activeCamera);
    }, null, { timeout: 15000 }).then(() => page.waitForTimeout(700));
    const press = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); await page.waitForTimeout(60); };
    const quiz = () => page.evaluate(() => {
        const q = document.querySelector(".garden-html-host .garden-quiz");
        return { at: q.querySelector(".at")?.textContent.trim() ?? null, next: q.querySelectorAll(".garden-quiz-next").length,
            checked: q.classList.contains("checked"), right: q.classList.contains("is-right") };
    });

    await ready();
    await page.focus("#field");
    await press("Space", 60);
    await page.focus("#button");
    await press("Enter", 60);
    check("control: Space in a field and Enter on a focused button don't move the show", await index() === 0, String(await index()));
    await page.evaluate(() => document.activeElement.blur());

    check("before a key is used, the quiz has no Next", (await quiz()).next === 0);
    await press("Space", 60);
    await press("Space", 60);
    check("Space goes to the next stop, and a second press during the flight skips none", await index() === 1, String(await index()));
    await landed();

    // The quiz: Mars, Jupiter, Check, Next, round again.
    const places = [];
    for (let i = 0; i < 5; i++) { await press("Space", 60); places.push((await quiz()).at); }
    check("at the quiz, short presses go round: the answers, Check, Next", places.join() === "Mars,Jupiter,Check,Next,Mars", places.join());
    check("…and don't move the show", await index() === 1);
    await press("Space", 60);
    await press("Space", 900);
    await press("Space", 900);
    const answered = await quiz();
    check("held presses still answer it: Jupiter, checked, right", answered.checked && answered.right && answered.next === 1, JSON.stringify(answered));
    await press("Space", 60);
    check("one press on from Try again is Next, and it's still marked right", (await quiz()).at === "Next" && (await quiz()).right, JSON.stringify(await quiz()));
    await press("Space", 900);
    check("held on Next: on to the last stop, once", await index() === 2, String(await index()));
    await landed();
    await press("Enter", 60);
    check("Enter does the same: on the last stop, the show says it's the end", await index() === 2 && await page.evaluate(() => window.ends) === 1);

    // A held press on an ordinary stop goes on too, and only once.
    await open(scene("one-switch"));
    await ready();
    await press("Enter", 900);
    check("a held Enter on an ordinary stop goes on one stop", await index() === 1, String(await index()));
    await landed();
    // Leaving a quiz without answering it.
    for (let i = 0; i < 4; i++) await press("Enter", 60);
    await press("Enter", 900);
    check("a quiz can be left unanswered by its Next", await index() === 2 && !(await quiz()).checked, String(await index()));

    // Control: without it, as before.
    await open(scene(""));
    await ready();
    await press("Space", 60);
    check("control: without one-switch Space moves nothing", await index() === 0);
    await page.keyboard.press("PageDown");
    await landed();
    const plain = [];
    for (let i = 0; i < 4; i++) { await press("Space", 60); plain.push((await quiz()).at); }
    check("control: …and the quiz has no Next", plain.join() === "Mars,Jupiter,Check,Mars" && (await quiz()).next === 0, plain.join());
});
