// Writes tests/fixtures/arm.babylon: a strip skinned to a chain of bones standing up the y axis,
// "root" at the origin, "upper" on it, "lower" 1 up and "hand" 1 above that (each bone's length 1),
// for <garden-bone>'s look-at and reach. Run: node tests/fixtures/make-arm-babylon.js
const fs = require("fs");
const path = require("path");

const at = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const positions = [], normals = [], indices = [], matricesIndices = [], matricesWeights = [];
[[0, 1], [1, 2], [2, 3]].forEach(([y, bone], row) => {
    for (const x of [-0.1, 0.1]) {
        positions.push(x, y, 0);
        normals.push(0, 0, -1);
        matricesIndices.push(bone, 0, 0, 0);
        matricesWeights.push(1, 0, 0, 0);
    }
    if (row > 0) {
        const a = (row - 1) * 2, b = row * 2;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
});
const scene = {
    meshes: [{
        name: "arm", id: "arm", position: [0, 0, 0], rotation: [0, 0, 0], scaling: [1, 1, 1],
        isVisible: true, isEnabled: true, checkCollisions: false, billboardMode: 0, receiveShadows: false,
        positions, normals, indices, skeletonId: 0, matricesIndices, matricesWeights, numBoneInfluencers: 4,
    }],
    skeletons: [{
        name: "rig", id: 0,
        bones: [
            { name: "root", index: 0, parentBoneIndex: -1, matrix: at(0, 0, 0), length: 0 },
            { name: "upper", index: 1, parentBoneIndex: 0, matrix: at(0, 0, 0), length: 1 },
            { name: "lower", index: 2, parentBoneIndex: 1, matrix: at(0, 1, 0), length: 1 },
            { name: "hand", index: 3, parentBoneIndex: 2, matrix: at(0, 1, 0), length: 1 },
        ],
    }],
};
fs.writeFileSync(path.join(__dirname, "arm.babylon"), JSON.stringify(scene));
