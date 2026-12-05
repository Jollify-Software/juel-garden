// Browser test of the debug-drawing pieces: <garden-material grid> (Babylon's GridMaterial and
// its attributes), `edges` (the edges renderer), `visibility`, `visible="false"`, a cone from
// <garden-cylinder diameter-top="0">, and <garden-scene clear-colour> (live).
// Run after a build: npm run test:grid-edges.
const { run } = require("./harness");

run(`
<garden-scene clear-colour="#000000">
  <garden-camera type="arc" alpha="1.57" beta="1.2" radius="20" target="0 0 0"></garden-camera>
  <garden-light type="hemi"></garden-light>
  <garden-sphere id="globe" diameter="10" visibility="0.2">
    <garden-material grid line-colour="#ff80ff" major-every="3" minor-visibility="0" grid-ratio="0.5" opacity="0.5" back-faces></garden-material>
  </garden-sphere>
  <garden-box id="edged" size="2" position="4 0 0" edges="#00ff00 3"></garden-box>
  <garden-box id="hidden" size="2" position="-4 0 0" visible="false"></garden-box>
  <garden-cylinder id="cone" diameter-top="0" diameter-bottom="4" height="3" position="0 4 0"></garden-cylinder>
</garden-scene>`, async ({ page, check, frames }) => {
    await page.waitForFunction(() => ["globe", "edged", "hidden", "cone"].every(id => document.getElementById(id).mesh));
    await frames(3);
    const got = await page.evaluate(() => {
        const $ = id => document.getElementById(id).mesh;
        const m = $("globe").material, e = $("edged");
        const bb = $("cone").getBoundingInfo().boundingBox, top = bb.maximumWorld.y;
        // The cone's widest vertex row is at the bottom: its top ring is a point.
        const pos = $("cone").getVerticesData("position");
        let topWidth = 0;
        for (let i = 0; i < pos.length; i += 3)
            if (pos[i + 1] > 1.49) topWidth = Math.max(topWidth, Math.hypot(pos[i], pos[i + 2]));
        return {
            grid: m.getClassName(), line: m.lineColor.toHexString(), major: m.majorUnitFrequency, minor: m.minorUnitVisibility,
            ratio: m.gridRatio, opacity: m.opacity, culling: m.backFaceCulling, visibility: $("globe").visibility,
            edges: !!e.edgesRenderer, edgesWidth: e.edgesWidth, edgesColour: e.edgesColor.toHexString(),
            hidden: $("hidden").isVisible, coneTop: +topWidth.toFixed(3), coneBottom: +bb.extendSizeWorld.x.toFixed(2),
            clear: document.querySelector("garden-scene").scene.clearColor.toHexString(),
        };
    });
    check("grid: a GridMaterial with line-colour, major-every, minor-visibility, grid-ratio, opacity, back-faces",
        got.grid == "GridMaterial" && got.line == "#FF80FF" && got.major == 3 && got.minor == 0 && got.ratio == 0.5 && got.opacity == 0.5 && !got.culling, JSON.stringify(got));
    check("visibility fades the mesh", got.visibility == 0.2, JSON.stringify(got));
    check("edges: the edges renderer, its width and colour", got.edges && got.edgesWidth == 3 && got.edgesColour == "#00FF00FF", JSON.stringify(got));
    check("visible=\"false\": built, not drawn", got.hidden === false, JSON.stringify(got));
    check("diameter-top=\"0\" diameter-bottom=\"4\": a cone", got.coneTop == 0 && got.coneBottom == 2, JSON.stringify(got));
    check("clear-colour", got.clear == "#000000FF", JSON.stringify(got));
    await page.evaluate(() => document.querySelector("garden-scene").setAttribute("clear-colour", "#ffffff"));
    await frames(2);
    const live = await page.evaluate(() => document.querySelector("garden-scene").scene.clearColor.toHexString());
    check("clear-colour changes live", live == "#FFFFFFFF", live);
});
