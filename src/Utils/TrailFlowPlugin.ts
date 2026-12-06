import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Material } from "@babylonjs/core/Materials/material";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { Scene } from "@babylonjs/core/scene";
import { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";

/**
 * A standard material plugin for a trail (`<garden-trail src>`): its image flows from the
 * head to the tail, tinted from a front colour to a back colour, and the tail breaks up and
 * fades through drifting noise. It reads the trail's own UVs (`u` round the trail, `v` from
 * the tail at 0 to the head at 1), so the material's diffuse texture is the image.
 */
export class TrailFlowPlugin extends MaterialPluginBase {
    /** Seconds the material has been drawn. */
    time = 0;
    /** How fast the image flows to the tail (its widths a second). */
    speed = 0.3;
    /** Multiplies the colour and the alpha. */
    brightness = 3;
    /** How far along (0 head, 1 tail) the trail stays whole before the noise eats it. */
    fade = 0.5;
    front = Color3.White();
    back = Color3.Black();
    /** Where along the trail it has become the back colour. */
    stop = 0.7;
    noiseSpeed = 1;
    noiseScale = 2;
    noiseBias = 1.1;
    /** How the noise drifts: back along the trail and across it. */
    drift = 0.5;

    constructor(material: Material) {
        super(material, "TrailFlow", 200, { TRAILFLOW: false });
        this._enable(true);
    }

    prepareDefines(defines: any) {
        defines["TRAILFLOW"] = true;
    }

    getClassName() {
        return "TrailFlowPlugin";
    }

    getUniforms() {
        return {
            ubo: [
                { name: "trailFlowTime", size: 1, type: "float" },
                { name: "trailFlowSpeed", size: 1, type: "float" },
                { name: "trailFlowBrightness", size: 1, type: "float" },
                { name: "trailFlowFade", size: 1, type: "float" },
                { name: "trailFlowFront", size: 3, type: "vec3" },
                { name: "trailFlowBack", size: 3, type: "vec3" },
                { name: "trailFlowStop", size: 1, type: "float" },
                { name: "trailFlowNoise", size: 4, type: "vec4" },
            ],
            fragment: `#ifdef TRAILFLOW
                uniform float trailFlowTime;
                uniform float trailFlowSpeed;
                uniform float trailFlowBrightness;
                uniform float trailFlowFade;
                uniform vec3 trailFlowFront;
                uniform vec3 trailFlowBack;
                uniform float trailFlowStop;
                uniform vec4 trailFlowNoise;
            #endif`,
        };
    }

    bindForSubMesh(uniformBuffer: UniformBuffer, scene: Scene) {
        this.time += scene.getEngine().getDeltaTime() / 1000;
        uniformBuffer.updateFloat("trailFlowTime", this.time);
        uniformBuffer.updateFloat("trailFlowSpeed", this.speed);
        uniformBuffer.updateFloat("trailFlowBrightness", this.brightness);
        uniformBuffer.updateFloat("trailFlowFade", this.fade);
        uniformBuffer.updateColor3("trailFlowFront", this.front);
        uniformBuffer.updateColor3("trailFlowBack", this.back);
        uniformBuffer.updateFloat("trailFlowStop", this.stop);
        uniformBuffer.updateFloat4("trailFlowNoise", this.noiseSpeed, this.noiseScale, this.noiseBias, this.drift);
    }

    getCustomCode(shaderType: string) {
        if (shaderType != "fragment")
            return null;
        return {
            CUSTOM_FRAGMENT_DEFINITIONS: `
                #ifdef TRAILFLOW
                // Value noise from a sine hash, smoothly blended between the corners of its cell: -1 to 1.
                float trailFlowHash(vec3 p) {
                    return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
                }
                float trailFlowValueNoise(vec3 p) {
                    vec3 i = floor(p);
                    vec3 f = fract(p);
                    f = f * f * (3.0 - 2.0 * f);
                    float a = mix(trailFlowHash(i), trailFlowHash(i + vec3(1.0, 0.0, 0.0)), f.x);
                    float b = mix(trailFlowHash(i + vec3(0.0, 1.0, 0.0)), trailFlowHash(i + vec3(1.0, 1.0, 0.0)), f.x);
                    float c = mix(trailFlowHash(i + vec3(0.0, 0.0, 1.0)), trailFlowHash(i + vec3(1.0, 0.0, 1.0)), f.x);
                    float d = mix(trailFlowHash(i + vec3(0.0, 1.0, 1.0)), trailFlowHash(i + vec3(1.0, 1.0, 1.0)), f.x);
                    return mix(mix(a, b, f.y), mix(c, d, f.y), f.z) * 2.0 - 1.0;
                }
                #endif
            `,
            CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
                #ifdef TRAILFLOW
                #ifdef DIFFUSE
                // 0 at the head, 1 at the tail; 0 at the edges, 1 down the middle.
                float trailAlong = 1.0 - vDiffuseUV.y;
                float trailAcross = 1.0 - abs(2.0 * vDiffuseUV.x - 1.0);
                baseColor = texture2D(diffuseSampler, vec2(trailAlong - trailFlowTime * trailFlowSpeed, trailAcross));
                baseColor.rgb *= mix(trailFlowFront, trailFlowBack, clamp(trailAlong / max(trailFlowStop, 0.0001), 0.0, 1.0));
                baseColor *= trailFlowBrightness;
                vec3 trailDrift = trailFlowTime * trailFlowNoise.x * vec3(-trailFlowNoise.w, trailFlowNoise.w, 0.0);
                float trailEaten = trailFlowValueNoise((vec3(trailAlong, trailAcross, 0.0) + trailDrift) * trailFlowNoise.y);
                float trailKeep = clamp(trailEaten + trailFlowNoise.z + trailFlowFade - trailAlong, 0.0, 1.0);
                baseColor.a = min(baseColor.a, clamp(trailKeep - trailAlong, 0.0, 1.0));
                #endif
                #endif
            `,
            CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
                #ifdef TRAILFLOW
                #ifdef DIFFUSE
                color = baseColor;
                #endif
                #endif
            `,
        };
    }
}
