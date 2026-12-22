import { Color3 } from "@babylonjs/core/Maths/math.color";

/**
 * A CSS colour (a named colour, rgb() and #rgb too) as a Babylon colour, or `otherwise` when it isn't one: the
 * browser's own reading, through a canvas's `fillStyle`. Shared by `<garden-word-art>` and `<garden-picture>`.
 */
export function cssColour(text: string | undefined, otherwise: Color3): Color3 {
    if (!text) return otherwise;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return /^#[0-9a-f]{6}$/i.test(text) ? Color3.FromHexString(text) : otherwise;
    context.fillStyle = "#010203";
    context.fillStyle = text;
    const value = String(context.fillStyle);
    if (value === "#010203" && text.toLowerCase() !== "#010203") return otherwise;
    if (/^#[0-9a-f]{6}$/i.test(value)) return Color3.FromHexString(value);
    const rgb = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(value);
    return rgb ? new Color3(Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255) : otherwise;
}
