// Browser test of a pinned <garden-info>'s inset (W12.13): it sits 12 px in from the canvas's
// corner, and a page with its own buttons over that corner moves it in further with
// `--garden-pin-inset-top` / `-left` (here on :root, as the Jollify editor's scene frame does).
// Run after a build: node tests/info-pin-inset.js. CONTROL=1 expects the old build's 12 px.
const { run } = require("./harness");

run(`<style>html, body { margin: 0; height: 100%; } garden-scene { display: block; height: 100%; }</style>
<garden-scene>
    <garden-camera type="arc"></garden-camera>
    <garden-light type="hemispheric"></garden-light>
    <garden-info id="dir" title="Directory" pin="top-left" open close-on-outside-click="false">
        <garden-text>Shops</garden-text>
    </garden-info>
</garden-scene>`,
async ({ page, check, frames }) => {
    const settle = () => page.evaluate(() => new Promise(r => setTimeout(r, 300)));
    await settle(); await frames(3);
    const at = () => page.evaluate(() => {
        const info = document.getElementById("dir"), r = info.panel.getBoundingClientRect();
        const c = document.querySelector("garden-scene").scene.getEngine().getRenderingCanvas().getBoundingClientRect();
        return { left: Math.round(r.left - c.left), top: Math.round(r.top - c.top), shown: info.panel.style.display };
    });
    const plain = await at();
    check("a pinned card sits 12 px in from the top-left corner", plain.left == 12 && plain.top == 12, JSON.stringify(plain));

    // The page sets an inset, then the card is shown again (the inset is read on show).
    await page.evaluate(() => {
        document.documentElement.style.setProperty("--garden-pin-inset-top", "56px");
        document.documentElement.style.setProperty("--garden-pin-inset-left", "20px");
        const info = document.getElementById("dir");
        info.hide(); info.show();
    });
    await frames(3);
    const moved = await at();
    check("--garden-pin-inset-top / -left move it in", moved.left == 20 && moved.top == 56, JSON.stringify(moved));
    check("it is still showing", moved.shown == "block", JSON.stringify(moved));
});
