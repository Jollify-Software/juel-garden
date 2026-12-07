// Browser test of a box room's open sides (W10.3: a market stand open to the aisle). `open="south"` leaves the south
// wall out, so a ray from outside through the south side reaches the far wall; the east and west walls run on to the
// open edge; the walls left keep their own colours. A room with no `open` still has all four. Run after a build:
// npm run test:room-open.
const { run } = require("./harness");

run(`
<garden-scene>
  <garden-camera type="free" position="0 1.6 -10"></garden-camera>
  <garden-light></garden-light>
  <garden-room id="stand" position="0 0 0" width="4" depth="3" height="2.5" open="south"
    north-color="#ff0000" east-color="#00ff00" south-color="#0000ff" west-color="#ffff00"></garden-room>
  <garden-room id="shut" position="10 0 0" width="4" depth="3" height="2.5"></garden-room>
</garden-scene>`, async ({ page, check }) => {
    await page.waitForFunction(() => ["stand", "shut"].every(id => document.getElementById(id).mesh));
    await page.waitForTimeout(300);

    // A horizontal ray at head height from in front of the south side, pointing north; the first wall it hits.
    const hit = (x, z0) => page.evaluate(([x, z0]) => {
        const scene = document.querySelector("garden-scene").scene;
        const V = scene.activeCamera.position.constructor;
        const Ray = scene.activeCamera.getForwardRay().constructor;
        const ray = new Ray(new V(x, 1.2, z0), new V(0, 0, 1), 50);
        const pick = scene.pickWithRay(ray, m => m === document.getElementById(x < 5 ? "stand" : "shut").mesh);
        return pick?.hit ? Math.round(pick.pickedPoint.z * 100) / 100 : null;
    }, [x, z0]);

    const stand = await hit(0, -10);
    check("through the open south side to the north wall", stand !== null && stand > 1, `first hit at z=${stand}`);
    const shut = await hit(10, -10);
    check("a room with no open side stops the ray at its south wall", shut !== null && shut < -1, `first hit at z=${shut}`);

    // The east wall runs on to the open south edge (z = -1.5), not stopping a wall's thickness short of it.
    const eastEnd = await page.evaluate(() => {
        const mesh = document.getElementById("stand").mesh;
        mesh.computeWorldMatrix(true);
        let minZ = Infinity;
        for (const sub of mesh.subMeshes) {
            const box = sub.getBoundingInfo().boundingBox;
            if (box.minimumWorld.x > 1.5 && box.maximumWorld.y > 1) minZ = Math.min(minZ, box.minimumWorld.z);
        }
        return Math.round(minZ * 100) / 100;
    });
    check("the east wall reaches the open edge", eastEnd <= -1.49, `east wall from z=${eastEnd}`);

    const colours = await page.evaluate(() => {
        const mesh = document.getElementById("stand").mesh;
        return mesh.subMeshes.map(sub => {
            const box = sub.getBoundingInfo().boundingBox;
            const cy = (box.minimumWorld.y + box.maximumWorld.y) / 2;
            const cx = (box.minimumWorld.x + box.maximumWorld.x) / 2;
            const cz = (box.minimumWorld.z + box.maximumWorld.z) / 2;
            const side = cy < 0.5 ? "floor" : cx > 1.5 ? "east" : cx < -1.5 ? "west" : cz > 1 ? "north" : "south";
            return [side, mesh.material.subMaterials[sub.materialIndex].diffuseColor.toHexString()];
        });
    });
    const by = Object.fromEntries(colours);
    check("no south wall is built", !("south" in by), JSON.stringify(colours));
    check("the walls left keep their colours", by.north === "#FF0000" && by.east === "#00FF00" && by.west === "#FFFF00", JSON.stringify(colours));
});
