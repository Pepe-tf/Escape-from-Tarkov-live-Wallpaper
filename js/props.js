// The game's own main menu scenes, drawn in 3D in front of the background.
//
// In the game every menu background is a small 3D scene: the background
// video on a big box or curved screen, and in front of it a prop lit by the
// scene's lights (the ending's dog tag on its ball chain, the Lightkeeper's
// amulet, the drone, the radio on its cord, the Labs keycard), with extras
// such as the blurred foreground of the ending skylines, lens flares and dust.
// import-menu-props.py copies each scene out of the game install into
// props/<scene>.js, with the props' own animation clips and lights, and
// props/scenes.js holds each scene's camera and the surface its
// video plays on. This file plays those animations and draws the scene with
// WebGL from the scene's own camera. It also lays the background video over
// the same surface the game plays it on, so the framing matches the game.
// The background shifts a little with the mouse; the props stay where the
// game's camera puts them (a prop that flies, the Cyberpunk drone, is framed
// a little wider so it stays on screen). Nothing in the scene follows the
// mouse: the amulet and the drone only drift in the slow wobble their physics
// settings in the game give them.
(function () {
    "use strict";

    const canvas = document.getElementById("props-canvas");
    if (!canvas) return;
    const gl =
        canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true }) ||
        canvas.getContext("experimental-webgl", { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!gl) {
        canvas.style.display = "none";
        return;
    }

    const MAX_BONES = 24;
    const MAX_LIGHTS = 8;
    // How the scene follows the mouse, as all twelve of the game's menu
    // scenes set it up. The menu camera sits in a container that a script
    // moves between the menu's screens (TubeEnvironmentCameraMotion turns it,
    // HorizontalEnvironmentCameraMotion slides it to markers 140 units to
    // either side); the mouse moves the camera itself, through the
    // PhysicsSimulator on it. That one is the same in every scene: the mouse's
    // sideways position times -0.1 sets the camera's sideways position (so
    // it slides up to 0.1 units, away from the mouse, and the scene drifts
    // toward it). Its other input, 0.5 on the forward axis, can't be the
    // mouse: pulling the camera back would show the top and bottom edges of
    // the Woods and Miami backdrops, which end less than a degree past the
    // view. The props, with their lights, flares and dust, sit in the
    // scene's layout outside the camera's container, so they move with the
    // scene, the nearer ones further than the background behind them. The
    // scripts are compiled code; these values are read from the scenes.
    const CAMERA_SLIDE = 0.1; // scene units, with the mouse at the edge of the screen
    // The game's camera framing is set for 16:9.
    const GAME_ASPECT = 16 / 9;

    // How bright each scene's props are (a number, or red, green and blue).
    // Drawn from the scene files alone, some props come out brighter or
    // darker than the game's menu shows them, so each scene is matched to
    // screenshots of the menu. Props only, never the background. "ambient"
    // scales the AMBIENT stand-in, and "grade" is a color matrix applied
    // after the exposure: three rows, each giving one output channel (red,
    // green, blue) as a mix of the drawn red, green and blue.
    //
    // Woods gets no ambient light: its level's ambient is zero, and its sky
    // reflection was never generated (the level has no baked lighting), so
    // the game's deferred reflection pass has no sky to add. The branch is
    // lit by its three lamps and its material's own cubemap alone. The menu
    // shows its needles a duller grey-green and its twigs a warmer tan than
    // they draw in, so its grade is fitted to the needle and twig colors of
    // a screenshot of the menu.
    const IDENTITY3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const PROP_LOOK = {
        "for-humanity": { exposure: 0.92 },
        "and-survived": { exposure: 0.78 },
        "didnt-escape": { exposure: 0.72 },
        "server-room": { exposure: [1.8, 1.6, 1.5] },
        unheard: { exposure: [1.45, 1.55, 1.7] },
        factory: { exposure: [1.7, 1.6, 1.6] },
        miami: { exposure: [0.84, 0.82, 0.66] },
        woods: {
            ambient: 0,
            exposure: [0.92, 0.84, 0.9],
            grade: [
                [1.04, 0.1, -0.16],
                [0.34, 0.66, 0],
                [0.16, 0.28, 0.64],
            ],
        },
    };


    // How soft and how bright a 3D menu's backdrop is drawn: a blur (in
    // pixels on a 1080p screen) and a brightness. The game's Labs menu shows
    // the room far softer and darker than its panorama textures are, which
    // also hides the corners of the box the room is painted on.
    const BACKDROP_LOOK = {
        labs: { blur: 14, gain: [0.8, 0.8, 0.82] },
    };

    // The menu levels have no ambient light (the game's ambient probe is
    // all zeros there); this much of the scene's sky colour stands in for
    // the light the game picks up from the level loaded behind the menu.
    const AMBIENT = 0.6;

    const ext = {
        aniso:
            gl.getExtension("EXT_texture_filter_anisotropic") ||
            gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic"),
        uint32: gl.getExtension("OES_element_index_uint"),
        // Half floats for the bloom, which works on light brighter than white.
        half: gl.getExtension("OES_texture_half_float"),
        halfLinear: gl.getExtension("OES_texture_half_float_linear"),
        halfTarget: gl.getExtension("EXT_color_buffer_half_float"),
    };
    // Read once: a gl.getParameter call waits for the GPU to catch up.
    const MAX_ANISO = ext.aniso ? Math.min(8, gl.getParameter(ext.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1;

    // ---- Math (column-major 4x4, Unity's left-handed axes) ----------------------

    const m4 = {
        identity() {
            const m = new Float32Array(16);
            m[0] = m[5] = m[10] = m[15] = 1;
            return m;
        },
        mul(a, b, out) {
            out = out || new Float32Array(16);
            for (let c = 0; c < 4; c++) {
                const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
                out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
                out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
                out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
                out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
            }
            return out;
        },
        trs(t, q, s, out) {
            out = out || new Float32Array(16);
            const [x, y, z, w] = q;
            const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
            out[0] = (1 - 2 * (yy + zz)) * s[0];
            out[1] = 2 * (xy + wz) * s[0];
            out[2] = 2 * (xz - wy) * s[0];
            out[3] = 0;
            out[4] = 2 * (xy - wz) * s[1];
            out[5] = (1 - 2 * (xx + zz)) * s[1];
            out[6] = 2 * (yz + wx) * s[1];
            out[7] = 0;
            out[8] = 2 * (xz + wy) * s[2];
            out[9] = 2 * (yz - wx) * s[2];
            out[10] = (1 - 2 * (xx + yy)) * s[2];
            out[11] = 0;
            out[12] = t[0];
            out[13] = t[1];
            out[14] = t[2];
            out[15] = 1;
            return out;
        },
        invert(m) {
            const inv = new Float32Array(16);
            const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3], a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
            const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11], a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
            const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
            const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
            const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
            const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
            let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
            if (!det) return m4.identity();
            det = 1 / det;
            inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
            inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
            inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
            inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
            inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
            inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
            inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
            inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
            inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
            inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
            inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
            inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
            inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
            inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
            inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
            inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
            return inv;
        },
        // Left-handed perspective: the camera looks down +z, like Unity's.
        // shiftX moves the picture sideways, in screen widths over two.
        perspective(fovY, aspect, near, far, shiftX) {
            const f = 1 / Math.tan((fovY * Math.PI) / 360);
            const m = new Float32Array(16);
            m[0] = f / aspect;
            m[5] = f;
            m[8] = shiftX || 0;
            m[10] = (far + near) / (far - near);
            m[11] = 1;
            m[14] = (-2 * far * near) / (far - near);
            return m;
        },
        det3(m) {
            return (
                m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2])
            );
        },
    };

    const quat = {
        mul(a, b) {
            return [
                a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
                a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
                a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
                a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
            ];
        },
        conj(q) {
            return [-q[0], -q[1], -q[2], q[3]];
        },
        axisAngle(axis, angle) {
            const s = Math.sin(angle / 2);
            return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
        },
        // Rotation part of a column-major matrix (scale removed).
        fromMatrix(m) {
            const sx = Math.hypot(m[0], m[1], m[2]) || 1, sy = Math.hypot(m[4], m[5], m[6]) || 1, sz = Math.hypot(m[8], m[9], m[10]) || 1;
            const r00 = m[0] / sx, r10 = m[1] / sx, r20 = m[2] / sx;
            const r01 = m[4] / sy, r11 = m[5] / sy, r21 = m[6] / sy;
            const r02 = m[8] / sz, r12 = m[9] / sz, r22 = m[10] / sz;
            const tr = r00 + r11 + r22;
            let x, y, z, w;
            if (tr > 0) {
                const s = Math.sqrt(tr + 1) * 2;
                w = s / 4; x = (r21 - r12) / s; y = (r02 - r20) / s; z = (r10 - r01) / s;
            } else if (r00 > r11 && r00 > r22) {
                const s = Math.sqrt(1 + r00 - r11 - r22) * 2;
                w = (r21 - r12) / s; x = s / 4; y = (r01 + r10) / s; z = (r02 + r20) / s;
            } else if (r11 > r22) {
                const s = Math.sqrt(1 + r11 - r00 - r22) * 2;
                w = (r02 - r20) / s; x = (r01 + r10) / s; y = s / 4; z = (r12 + r21) / s;
            } else {
                const s = Math.sqrt(1 + r22 - r00 - r11) * 2;
                w = (r10 - r01) / s; x = (r02 + r20) / s; y = (r12 + r21) / s; z = s / 4;
            }
            return [x, y, z, w];
        },
    };

    // Euler angles in degrees, turned in the order an animation curve keeps
    // (Unity's RotationOrder, named by the axis turned first): 0 XYZ, 1 XZY,
    // 2 YZX, 3 YXZ, 4 ZXY (Unity's own, the default), 5 ZYX. Clips made in
    // other programs keep theirs; the Woods pine branch's is XYZ.
    const EULER_ORDERS = ["xyz", "xzy", "yzx", "yxz", "zxy", "zyx"];
    quat.euler = function (x, y, z, order) {
        const d = Math.PI / 180;
        const q = {
            x: quat.axisAngle([1, 0, 0], x * d),
            y: quat.axisAngle([0, 1, 0], y * d),
            z: quat.axisAngle([0, 0, 1], z * d),
        };
        const o = EULER_ORDERS[order != null ? order : 4] || "zxy";
        return quat.mul(quat.mul(q[o[2]], q[o[1]]), q[o[0]]);
    };
    quat.normalize = function (q) {
        const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
        return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
    };
    quat.rotate = function (q, v) {
        const p = quat.mul(quat.mul(q, [v[0], v[1], v[2], 0]), quat.conj(q));
        return [p[0], p[1], p[2]];
    };

    // ---- Shaders ------------------------------------------------------------------

    const VERTEX = `
        attribute vec3 aPos;
        attribute vec3 aNormal;
        attribute vec4 aTangent;
        attribute vec2 aUV;
        attribute vec4 aBoneIndex;
        attribute vec4 aBoneWeight;
        uniform mat4 uModel;
        uniform mat4 uViewProj;
        uniform float uSkinned;
        uniform mat4 uBones[${MAX_BONES}];
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying vec4 vTangent;
        varying vec2 vUV;
        void main() {
            mat4 m = uModel;
            if (uSkinned > 0.5) {
                m = uBones[int(aBoneIndex.x)] * aBoneWeight.x + uBones[int(aBoneIndex.y)] * aBoneWeight.y +
                    uBones[int(aBoneIndex.z)] * aBoneWeight.z + uBones[int(aBoneIndex.w)] * aBoneWeight.w;
            }
            vec4 world = m * vec4(aPos, 1.0);
            mat3 n = mat3(m[0].xyz, m[1].xyz, m[2].xyz);
            vWorld = world.xyz;
            vNormal = n * aNormal;
            vTangent = vec4(n * aTangent.xyz, aTangent.w);
            vUV = aUV;
            gl_Position = uViewProj * world;
        }`;

    // EFT's prop shader, "p0/Reflective/Bumped Specular SMap", and the
    // light model of its deferred light shader (Unity's BRDF1, gamma
    // variant), ported from the shader assets. The menu renders in gamma
    // space, so the colours are used as they are.
    const FRAGMENT = `
        precision highp float;
        uniform sampler2D uMain;
        uniform sampler2D uNormal;
        uniform sampler2D uSpec;
        uniform samplerCube uCube;
        uniform vec4 uFlags; // normal map, spec map, cubemap, unlit
        uniform vec4 uColor;
        uniform vec4 uST;
        uniform vec3 uSpecColor;
        uniform vec3 uReflect;
        uniform vec3 uEmissive; // Standard shader emission, already brought into 0..1
        uniform vec3 uGloss; // _Glossness, _Specularness, _NormalIntensity
        uniform vec4 uVals; // _SpecVals.xy, _DefVals.xy
        uniform vec3 uCamPos;
        uniform vec3 uAmbSky;
        uniform vec3 uAmbEquator;
        uniform vec3 uAmbGround;
        uniform vec4 uLightPos[${MAX_LIGHTS}];
        uniform vec4 uLightColor[${MAX_LIGHTS}];
        uniform vec4 uLightDir[${MAX_LIGHTS}]; // forward, tan(half spot angle) (0: not a spot)
        uniform float uLightCount;
        uniform float uBlend; // 0 opaque, 1 cutout, 2 alpha, 3 additive
        uniform float uCutoff;
        uniform vec3 uExposure;
        uniform vec4 uGlass; // EFT/BumpedGlass: _FresPow, _FresAdd, _Specular, _Shininess
        uniform float uBloomPass; // drawing the bloom's source: only light above the threshold
        uniform vec3 uBloom;
        uniform mat3 uGrade; // rows uploaded as columns, so color * uGrade applies them
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying vec4 vTangent;
        varying vec2 vUV;

        void main() {
            vec4 tex = texture2D(uMain, vUV * uST.xy + uST.zw);
            if (uBlend > 0.5 && uBlend < 1.5 && tex.a < uCutoff) discard;
            if (uBloomPass > 0.5) {
                // See-through surfaces neither add to the bloom nor hide it.
                gl_FragColor = vec4(uBloom, uBlend > 1.5 ? 0.0 : 1.0);
                return;
            }
            if (uFlags.w > 0.5) {
                // Unlit: the texture as it is, tinted.
                vec4 c = tex * uColor;
                if (uBlend > 2.5) gl_FragColor = vec4(c.rgb * c.a, 0.0);
                else if (uBlend > 1.5) gl_FragColor = vec4(c.rgb * c.a, c.a);
                else gl_FragColor = vec4(c.rgb, 1.0);
                return;
            }
            vec3 N = normalize(vNormal);
            if (uFlags.x > 0.5) {
                vec3 T = normalize(vTangent.xyz - N * dot(N, vTangent.xyz));
                vec3 B = cross(N, T) * (vTangent.w < 0.0 ? -1.0 : 1.0);
                vec3 t = texture2D(uNormal, vUV).xyz * 2.0 - 1.0;
                t.xy *= uGloss.z;
                N = normalize(T * t.x + B * t.y + N * t.z);
            }
            vec3 V = normalize(uCamPos - vWorld);
            if (uBlend > 3.5) {
                // EFT/BumpedGlass, ported from its shader. The glass has no
                // colour of its own and is blended One One, so it only adds
                // light: its cubemap through the warm _ReflectColor, and a
                // Blinn-Phong highlight (exponent _Shininess * 128) through
                // _SpecColor from each light drawn per pixel. Both are
                // weighted by a Fresnel term, pow(1 - N.V, _FresPow) +
                // _FresAdd, times the texture's alpha and _Specular, so the
                // glass is faint face-on and bright along its rim. Being
                // drawn forward, it gets no highlight from the lights set
                // "Not Important" (a negative range here).
                float f = (pow(clamp(1.0 - dot(N, V), 0.0, 1.0), uGlass.x) + uGlass.y) * tex.a * uGlass.z;
                vec3 glass = uFlags.z > 0.5 ? textureCube(uCube, reflect(-V, N)).rgb * uReflect * f : vec3(0.0);
                for (int i = 0; i < ${MAX_LIGHTS}; i++) {
                    if (float(i) >= uLightCount) break;
                    if (uLightPos[i].w < 0.0) continue;
                    vec3 L;
                    float att = 1.0;
                    if (uLightColor[i].w > 0.5) {
                        L = -normalize(uLightDir[i].xyz);
                    } else {
                        vec3 d = uLightPos[i].xyz - vWorld;
                        float d2 = dot(d, d);
                        L = d * inversesqrt(max(d2, 1e-8));
                        float x = d2 / max(uLightPos[i].w * uLightPos[i].w, 1e-6);
                        att = x < 1.0 ? (1.0 / (1.0 + 25.0 * x)) * clamp((1.0 - x) * 5.0, 0.0, 1.0) : 0.0;
                    }
                    float nh = max(dot(N, normalize(L + V)), 0.0);
                    glass += pow(nh, uGlass.w * 128.0) * f * uGloss.x * uLightColor[i].rgb * att * uSpecColor;
                }
                gl_FragColor = vec4(glass * uExposure, 0.0);
                return;
            }
            if (dot(N, V) < 0.0 && uBlend > 1.5) N = -N;
            float nv = abs(dot(N, V));

            float fres = 0.5 * pow(1.0 - clamp(dot(V, N), 0.0, 1.0), 2.0);
            float specF = 0.5 * (uVals.x + uVals.y * fres);
            float diffF = uVals.z + uVals.w * fres;
            float mask = uBlend > 1.5 ? 1.0 : tex.a;
            vec3 diffColor = clamp(tex.rgb * uColor.rgb * diffF, 0.0, 1.0);
            vec3 specColor = clamp(mask * uGloss.x * specF * uSpecColor, 0.0, 1.0);
            float smoothness = clamp((uFlags.y > 0.5 ? texture2D(uSpec, vUV).r : 0.5) * uGloss.y, 0.0, 1.0);

            // The menu levels have no ambient light of their own; a little
            // of the scene's sky colour keeps the shadow side readable.
            float up = N.y;
            vec3 ambient = up > 0.0 ? mix(uAmbEquator, uAmbSky, up) : mix(uAmbEquator, uAmbGround, -up);
            vec3 color = diffColor * ambient;
            float pr = 1.0 - smoothness;
            if (uFlags.z > 0.5) {
                // Rougher surfaces see a blurrier cubemap, picked the way
                // Unity picks the reflection's mip level.
                float mip = pr * (1.7 - 0.7 * pr) * 6.0;
                color += mask * textureCube(uCube, reflect(-V, N), mip).rgb * uReflect * specF;
            }

            float a = max(pr * pr, 0.002);
            float a2 = a * a;
            bool hasSpec = dot(specColor, specColor) > 0.0;
            // Light passing through a see-through surface from behind, such as
            // a bulb's own light through its glass.
            vec3 transmit = vec3(0.0);
            bool seeThrough = uBlend > 1.5 && uBlend < 2.5;
            for (int i = 0; i < ${MAX_LIGHTS}; i++) {
                if (float(i) >= uLightCount) break;
                vec3 L;
                float att = 1.0;
                if (uLightColor[i].w > 0.5) {
                    L = -normalize(uLightDir[i].xyz);
                } else {
                    vec3 d = uLightPos[i].xyz - vWorld;
                    float d2 = dot(d, d);
                    L = d * inversesqrt(max(d2, 1e-8));
                    // Unity's point light falloff texture.
                    float x = d2 / max(uLightPos[i].w * uLightPos[i].w, 1e-6);
                    att = x < 1.0 ? (1.0 / (1.0 + 25.0 * x)) * clamp((1.0 - x) * 5.0, 0.0, 1.0) : 0.0;
                    if (uLightDir[i].w > 0.0) {
                        // Spot: Unity's default cookie, a soft disc across the cone.
                        vec3 f = normalize(uLightDir[i].xyz);
                        float c = dot(-L, f);
                        float r = c > 0.0 ? sqrt(max(1.0 - c * c, 0.0)) / c / uLightDir[i].w : 2.0;
                        att *= 1.0 - smoothstep(0.5, 1.0, r);
                    }
                }
                vec3 lc = uLightColor[i].rgb * att;
                vec3 H = normalize(L + V);
                float nl = clamp(dot(N, L), 0.0, 1.0);
                float nh = clamp(dot(N, H), 0.0, 1.0);
                float lh = clamp(dot(L, H), 0.0, 1.0);
                float fd90 = 0.5 + 2.0 * lh * lh * pr;
                float diffTerm = (1.0 + (fd90 - 1.0) * pow(1.0 - nl, 5.0)) * (1.0 + (fd90 - 1.0) * pow(1.0 - nv, 5.0)) * nl;
                float vis = 0.5 / (nl * (nv * (1.0 - a) + a) + nv * (nl * (1.0 - a) + a) + 1e-5);
                float dd = (nh * a2 - nh) * nh + 1.0;
                float D = 0.31831 * a2 / (dd * dd + 1e-7);
                float specTerm = hasSpec ? sqrt(max(vis * D * 3.14159, 1e-4)) * nl : 0.0;
                vec3 F = specColor + (1.0 - specColor) * pow(1.0 - lh, 5.0);
                color += diffColor * lc * diffTerm + specTerm * lc * F;
                if (seeThrough) transmit += lc * clamp(-dot(N, L), 0.0, 1.0);
            }
            transmit *= 0.1 * tex.rgb * uColor.rgb;
            color += uEmissive;
            color *= uExposure;
            color = clamp(color * uGrade, 0.0, 1.0);
            if (uBlend > 2.5) {
                gl_FragColor = vec4(color * tex.a, 0.0);
            } else if (uBlend > 1.5) {
                float alpha = tex.a * uColor.a;
                gl_FragColor = vec4(min(color * alpha + transmit, 1.0), alpha);
            } else {
                gl_FragColor = vec4(color, 1.0);
            }
        }`;

    // Soft round sprites for the lens flares and the dust.
    const GLOW_VERTEX = `
        attribute vec3 aPos;
        attribute vec4 aColor;
        attribute float aSize;
        uniform mat4 uViewProj;
        uniform float uPx;
        varying vec4 vColor;
        void main() {
            vec4 c = uViewProj * vec4(aPos, 1.0);
            gl_Position = c;
            gl_PointSize = c.w > 0.0 ? clamp(aSize * uPx / c.w, 1.0, 512.0) : 0.0;
            vColor = aColor;
        }`;
    const GLOW_FRAGMENT = `
        precision mediump float;
        varying vec4 vColor;
        void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            float a = exp(-d * d * 5.0) * clamp(1.0 - d, 0.0, 1.0);
            gl_FragColor = vec4(vColor.rgb * a * vColor.a, 0.0);
        }`;

    // The background video on the screen mesh it plays on in the game: the
    // video is the material's emission, scaled by the scene's emission colour
    // (Unheard plays it at half brightness), plus the noise clip that Unheard
    // and Cyberpunk add on top in blue.
    const SCREEN_VERTEX = `
        attribute vec3 aPos;
        attribute vec2 aUV;
        uniform mat4 uViewProj;
        varying vec2 vUV;
        void main() {
            vUV = aUV;
            gl_Position = uViewProj * vec4(aPos, 1.0);
        }`;
    const SCREEN_FRAGMENT = `
        precision mediump float;
        uniform sampler2D uVideo;
        uniform sampler2D uNoise;
        uniform vec4 uCrop; // the part of the game's video the file keeps: left, bottom, right, top
        uniform vec3 uEmission;
        uniform vec3 uNoiseTint;
        uniform float uFlash;
        varying vec2 vUV;
        void main() {
            vec2 f = (vUV - uCrop.xy) / (uCrop.zw - uCrop.xy);
            vec3 c = texture2D(uVideo, vec2(f.x, 1.0 - f.y)).rgb * uEmission;
            c += texture2D(uNoise, vec2(vUV.x, 1.0 - vUV.y)).rgb * uNoiseTint;
            // Lightning brightens the picture, as weather.js does for the DOM video.
            c *= 1.0 + uFlash * 1.9;
            gl_FragColor = vec4(c, 1.0);
        }`;

    // The menu camera's post effects, ported from its shaders: chromatic
    // aberration (amount 0.005) and FilmicNoise grain (0.15, PrismGrain).
    const POST_VERTEX = `
        attribute vec2 aPos;
        varying vec2 vUV;
        void main() {
            vUV = aPos * 0.5 + 0.5;
            gl_Position = vec4(aPos, 0.0, 1.0);
        }`;
    const POST_FRAGMENT = `
        precision highp float;
        uniform sampler2D uScene;
        uniform sampler2D uGrain;
        uniform vec2 uShift;
        uniform float uGrainAmount;
        uniform vec3 uRand;
        varying vec2 vUV;
        void main() {
            vec2 c = vUV - 0.5;
            vec4 base = texture2D(uScene, vUV);
            vec3 col = vec3(texture2D(uScene, c * uShift.x + 0.5).r, base.g, texture2D(uScene, c * uShift.y + 0.5).b);
            if (uGrainAmount > 0.0) {
                float rnd = fract(sin(dot(vUV + vec2(uRand.x, uRand.z + uRand.y), vec2(12.9898, 78.233))) * 43758.5469);
                vec3 grain = rnd * texture2D(uGrain, vUV + rnd).rgb;
                col += grain * min(col, vec3(uGrainAmount));
            }
            gl_FragColor = vec4(col, 1.0);
        }`;

    // Soft focus for the 3D menus' backdrops: a Gaussian blur (nine taps
    // folded into five linear samples) along one direction, scaled by a gain.
    // With a zero step it copies.
    const BLUR_FRAGMENT = `
        precision mediump float;
        uniform sampler2D uTex;
        uniform vec2 uStep;
        uniform vec3 uGain;
        varying vec2 vUV;
        void main() {
            vec3 c = texture2D(uTex, vUV).rgb * 0.2270270;
            c += (texture2D(uTex, vUV + uStep * 1.3846154).rgb + texture2D(uTex, vUV - uStep * 1.3846154).rgb) * 0.3162162;
            c += (texture2D(uTex, vUV + uStep * 3.2307692).rgb + texture2D(uTex, vUV - uStep * 3.2307692).rgb) * 0.0702703;
            gl_FragColor = vec4(c * uGain, 1.0);
        }`;

    function compile(type, source) {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
    }

    function link(vs, fs, attribs) {
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
        gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        const A = {};
        for (const name of attribs) A[name] = gl.getAttribLocation(p, name);
        const U = {};
        const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < n; i++) {
            const info = gl.getActiveUniform(p, i);
            U[info.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(p, info.name);
        }
        return { program: p, A: A, U: U };
    }

    let main, glow, screenProg, postProg, blurProg;
    try {
        main = link(VERTEX, FRAGMENT, ["aPos", "aNormal", "aTangent", "aUV", "aBoneIndex", "aBoneWeight"]);
        glow = link(GLOW_VERTEX, GLOW_FRAGMENT, ["aPos", "aColor", "aSize"]);
        screenProg = link(SCREEN_VERTEX, SCREEN_FRAGMENT, ["aPos", "aUV"]);
        postProg = link(POST_VERTEX, POST_FRAGMENT, ["aPos"]);
        blurProg = link(POST_VERTEX, BLUR_FRAGMENT, ["aPos"]);
    } catch (e) {
        console.error("props: shader failed", e);
        canvas.style.display = "none";
        return;
    }
    const A = main.A;
    const U = main.U;
    gl.useProgram(main.program);
    gl.uniform1i(U.uMain, 0);
    gl.uniform1i(U.uNormal, 1);
    gl.uniform1i(U.uSpec, 2);
    gl.uniform1i(U.uCube, 3);
    const glowBuffer = gl.createBuffer();
    const quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.useProgram(screenProg.program);
    gl.uniform1i(screenProg.U.uVideo, 0);
    gl.uniform1i(screenProg.U.uNoise, 1);
    gl.useProgram(postProg.program);
    gl.uniform1i(postProg.U.uScene, 0);
    gl.uniform1i(postProg.U.uGrain, 1);
    gl.useProgram(blurProg.program);
    gl.uniform1i(blurProg.U.uTex, 0);
    gl.useProgram(main.program);

    // ---- Resources ------------------------------------------------------------------

    function decode(b64, Type) {
        if (typeof b64 !== "string") return b64 instanceof Type ? b64 : new Type(b64);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Type(bytes.buffer);
    }

    // Scene files keep their mesh arrays packed (see "Packing" in
    // import-menu-props.py): deflated, bytes laid out plane by plane, often
    // delta coded, positions and UVs as 16-bit steps between a low and a high
    // value, tangents at 8 bits. This turns them back into the arrays the
    // rest of this file reads.
    const PACKED = { u8: Uint8Array, i8: Int8Array, u16: Uint16Array, i16: Int16Array, u32: Uint32Array, f32: Float32Array };

    async function inflate(b64) {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    async function unpackArray(p, Out) {
        const T = PACKED[p.pack];
        const planes = await inflate(p.z);
        const w = T.BYTES_PER_ELEMENT;
        const n = planes.length / w;
        let bytes = planes;
        if (w > 1) {
            bytes = new Uint8Array(planes.length);
            for (let b = 0; b < w; b++) {
                const off = b * n;
                for (let i = 0; i < n; i++) bytes[i * w + b] = planes[off + i];
            }
        }
        const v = new T(bytes.buffer);
        if (p.d) {
            // Delta coded: add each value to the one before it. The typed
            // array wraps the sums round exactly as they were stored.
            const c = p.c || 1;
            for (let i = c; i < v.length; i++) v[i] += v[i - c];
        }
        if (p.lo) {
            const c = p.lo.length;
            const out = new Float32Array(v.length);
            for (let i = 0; i < v.length; i++) {
                const a = i % c;
                out[i] = p.lo[a] + (v[i] / 65535) * (p.hi[a] - p.lo[a]);
            }
            return out;
        }
        if (p.snorm && Out === Int16Array && T === Int8Array) {
            const out = new Int16Array(v.length);
            for (let i = 0; i < v.length; i++) out[i] = Math.round((v[i] * 32767) / 127);
            return out;
        }
        return v instanceof Out ? v : new Out(v);
    }

    async function unpackModel(src) {
        const jobs = [];
        const unpack = function (obj, key, Out) {
            const p = obj && obj[key];
            if (p && typeof p === "object" && p.pack) jobs.push(unpackArray(p, Out).then((a) => (obj[key] = a)));
        };
        const arrays = function (mesh) {
            unpack(mesh, "position", Float32Array);
            unpack(mesh, "normal", Int16Array);
            unpack(mesh, "tangent", Int16Array);
            unpack(mesh, "uv", Float32Array);
            unpack(mesh, "boneIndex", Uint8Array);
            unpack(mesh, "boneWeight", Uint8Array);
            unpack(mesh, "index", mesh.indexType === "u32" ? Uint32Array : Uint16Array);
        };
        for (const mesh of src.meshes || []) arrays(mesh);
        if (src.screen) arrays(src.screen);
        await Promise.all(jobs);
    }

    function buffer(data, target) {
        const b = gl.createBuffer();
        gl.bindBuffer(target || gl.ARRAY_BUFFER, b);
        gl.bufferData(target || gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        return b;
    }

    const isPow2 = (v) => (v & (v - 1)) === 0;

    function loadImage(src) {
        return new Promise(function (resolve, reject) {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
        });
    }

    // 1x1 stand-ins until a texture has loaded.
    function solidTexture(rgba) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba));
        return t;
    }
    const WHITE = solidTexture([255, 255, 255, 255]);
    const FLAT = solidTexture([128, 128, 255, 255]);
    const BLACK_CUBE = (function () {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
        for (let i = 0; i < 6; i++) {
            gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
        }
        return t;
    })();

    // The props keep their reflection mask in the colour texture's alpha,
    // with full colour under alpha 0. An <img> is stored premultiplied, which
    // would wipe that colour, so decode to an ImageBitmap without
    // premultiplying where the browser can.
    async function decodeTexture(src) {
        if (window.createImageBitmap && window.fetch) {
            try {
                const blob = await (await fetch(src)).blob();
                return await createImageBitmap(blob, {
                    premultiplyAlpha: "none",
                    colorSpaceConversion: "none",
                    imageOrientation: "flipY", // Unity UVs start at the bottom
                });
            } catch (e) {
                // fall back to an <img>
            }
        }
        const img = await loadImage(src);
        img.needsFlip = true;
        return img;
    }

    // `clamp` keeps a texture from wrapping round at its edges: the
    // backdrops are painted in panels side by side, and a wrapped edge draws
    // a thin line of the far side of the panel along each seam.
    async function texture2D(src, clamp) {
        const img = await decodeTexture(src);
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !!img.needsFlip);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        const pow2 = isPow2(img.width) && isPow2(img.height);
        if (img.close) img.close();
        if (pow2) {
            gl.generateMipmap(gl.TEXTURE_2D);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, clamp ? gl.CLAMP_TO_EDGE : gl.REPEAT);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, clamp ? gl.CLAMP_TO_EDGE : gl.REPEAT);
            if (ext.aniso) {
                gl.texParameterf(gl.TEXTURE_2D, ext.aniso.TEXTURE_MAX_ANISOTROPY_EXT, MAX_ANISO);
            }
        } else {
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return t;
    }

    function textureFromCanvas(c) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // canvas rows run top-down, UVs bottom-up
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        if (isPow2(c.width) && isPow2(c.height)) {
            gl.generateMipmap(gl.TEXTURE_2D);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
            if (ext.aniso) {
                gl.texParameterf(gl.TEXTURE_2D, ext.aniso.TEXTURE_MAX_ANISOTROPY_EXT, MAX_ANISO);
            }
        } else {
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return t;
    }

    // The reflection environment of a scene, made from its own light: the
    // ambient colours from below to above, and a soft highlight toward each
    // lamp as seen from the props. Every reflective material uses it.
    function makeEnvironment(scene, lights, nodes, camera) {
        const S = 32;
        const amb = scene.ambient || { sky: [0.2, 0.22, 0.25], equator: [0.1, 0.1, 0.12], ground: [0.05, 0.05, 0.05], intensity: 1 };
        const ai = (amb.intensity || 1) * 1.1;
        let c = [0, 0, 0];
        let count = 0;
        for (const n of nodes) {
            if (!n.prop) continue;
            c[0] += n.world[12];
            c[1] += n.world[13];
            c[2] += n.world[14];
            count++;
        }
        if (count) c = c.map((v) => v / count);
        else c = [camera[12] + camera[8] * 3, camera[13] + camera[9] * 3, camera[14] + camera[10] * 3];
        const sources = [];
        for (const l of lights) {
            if (!(l.intensity > 0)) continue;
            const w = nodes[l.node].world;
            let d;
            let k = 1;
            if (l.type === "directional") {
                d = [-w[8], -w[9], -w[10]];
            } else {
                d = [w[12] - c[0], w[13] - c[1], w[14] - c[2]];
                const x = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) / Math.max(l.range * l.range, 1e-4);
                k = x < 1 ? Math.max(0.15, (1 / (1 + 25 * x)) * Math.min(1, (1 - x) * 5)) : 0.1;
            }
            const len = Math.hypot(d[0], d[1], d[2]) || 1;
            const e = Math.min(l.intensity, 4) * k;
            sources.push({ d: [d[0] / len, d[1] / len, d[2] / len], c: l.color.map((v) => v * e) });
        }
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        const data = new Uint8Array(S * S * 4);
        for (let f = 0; f < 6; f++) {
            for (let y = 0; y < S; y++) {
                for (let x = 0; x < S; x++) {
                    const u = (2 * (x + 0.5)) / S - 1;
                    const v = (2 * (y + 0.5)) / S - 1;
                    // The direction WebGL samples for this texel of face f.
                    let d = [[1, -v, -u], [-1, -v, u], [u, 1, v], [u, -1, -v], [u, -v, 1], [-u, -v, -1]][f];
                    const len = Math.hypot(d[0], d[1], d[2]);
                    d = [d[0] / len, d[1] / len, d[2] / len];
                    const up = d[1];
                    const from = amb.equator;
                    const to = up > 0 ? amb.sky : amb.ground;
                    const m = Math.abs(up);
                    let r = (from[0] + (to[0] - from[0]) * m) * ai;
                    let g = (from[1] + (to[1] - from[1]) * m) * ai;
                    let b = (from[2] + (to[2] - from[2]) * m) * ai;
                    for (const s of sources) {
                        const dd = d[0] * s.d[0] + d[1] * s.d[1] + d[2] * s.d[2];
                        if (dd <= 0) continue;
                        const h = Math.pow(dd, 40) * 1.4 + Math.pow(dd, 5) * 0.22;
                        r += s.c[0] * h;
                        g += s.c[1] * h;
                        b += s.c[2] * h;
                    }
                    const o = (y * S + x) * 4;
                    data[o] = Math.min(255, r * 255);
                    data[o + 1] = Math.min(255, g * 255);
                    data[o + 2] = Math.min(255, b * 255);
                    data[o + 3] = 255;
                }
            }
            gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
        }
        gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return t;
    }

    async function textureCube(srcs) {
        const imgs = await Promise.all(srcs.map(loadImage));
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
        imgs.forEach(function (img, i) {
            gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        });
        gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return t;
    }

    // ---- Video textures ------------------------------------------------------------

    function videoTexture() {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0]));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return { tex: t, source: null, time: -1, ready: false };
    }
    const bgVideo = videoTexture();
    const noiseVideo = videoTexture();
    // Set when the browser refuses video pixels to WebGL (a file:// page in
    // some browsers); the video then stays a DOM element laid over its screen.
    let videoBlocked = false;

    // The videos run at 30 frames a second or less, so a frame is uploaded
    // only when the video has a new one: the browser reports each new frame
    // through requestVideoFrameCallback. (currentTime moves on every screen
    // refresh, between frames too.) If those reports stop coming while the
    // video plays, uploads go back to following currentTime.
    function watchFrames(slot, video) {
        slot.fresh = true;
        slot.freshAt = performance.now();
        slot.watched = !!(video && video.requestVideoFrameCallback);
        if (!slot.watched) return;
        const onFrame = function () {
            if (slot.source !== video) return;
            slot.fresh = true;
            slot.freshAt = performance.now();
            video.requestVideoFrameCallback(onFrame);
        };
        video.requestVideoFrameCallback(onFrame);
    }

    function uploadVideo(slot, video) {
        if (slot.source !== video) {
            slot.source = video;
            slot.ready = false;
            slot.time = -1;
            watchFrames(slot, video);
        }
        if (!video || video.readyState < 2 || videoBlocked) return slot.ready;
        if (slot.ready && video.currentTime === slot.time) return true;
        if (slot.ready && slot.watched && !slot.fresh && performance.now() - slot.freshAt < 250) return true;
        slot.fresh = false;
        gl.bindTexture(gl.TEXTURE_2D, slot.tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        try {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
        } catch (e) {
            console.warn("props: the background video can't go into WebGL here, keeping it as a DOM video", e);
            videoBlocked = true;
            slot.ready = false;
            return false;
        }
        slot.time = video.currentTime;
        slot.ready = true;
        return true;
    }

    // The noise clip Unheard and Cyberpunk lay over their screen.
    let noiseElement = null;
    function noiseClip(play) {
        if (!play) {
            if (noiseElement && !noiseElement.paused) noiseElement.pause();
            return null;
        }
        if (!noiseElement) {
            noiseElement = document.createElement("video");
            noiseElement.muted = true;
            noiseElement.loop = true;
            noiseElement.playsInline = true;
            noiseElement.preload = "auto";
            noiseElement.src = "effects/noise.webm";
            noiseElement.addEventListener("error", () => (noiseElement.failed = true));
        }
        if (noiseElement.failed) return null;
        if (noiseElement.paused) noiseElement.play().catch(function () {});
        return noiseElement;
    }

    // The frame is drawn into this target first, then through the post pass.
    const target = makeTarget(true);
    function ensureTarget(w, h) {
        return sizeTarget(target, w, h);
    }

    function makeTarget(depth, hdr) {
        return { fb: gl.createFramebuffer(), tex: gl.createTexture(), depth: depth ? gl.createRenderbuffer() : null, hdr: !!hdr, w: 0, h: 0, ok: false };
    }

    function sizeTarget(target, w, h) {
        if (target.w === w && target.h === h) return target.ok;
        target.w = w;
        target.h = h;
        gl.bindTexture(gl.TEXTURE_2D, target.tex);
        if (target.hdr && !ext.half) return (target.ok = false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, target.hdr ? ext.half.HALF_FLOAT_OES : gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (target.depth) {
            gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
            gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.tex, 0);
        if (target.depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, target.depth);
        target.ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return target.ok;
    }

    let grainTexture = null;
    let grainLoading = false;
    function grain() {
        if (!grainTexture && !grainLoading && window.MenuProps && window.MenuProps.grain) {
            grainLoading = true;
            texture2D(window.MenuProps.grain).then((t) => (grainTexture = t), () => {});
        }
        return grainTexture;
    }

    // Upload a scene's meshes and textures once.
    const prepared = {};

    // The box round a mesh's vertices, in the mesh's own space, as corners.
    // Some of the game's meshes keep four values per normal; the shader
    // reads three, so the fourth is dropped (older scene files have them).
    function normals(n, count) {
        if (n.length !== count * 4) return n;
        const out = new Int16Array(count * 3);
        for (let i = 0; i < count; i++) {
            out[i * 3] = n[i * 4];
            out[i * 3 + 1] = n[i * 4 + 1];
            out[i * 3 + 2] = n[i * 4 + 2];
        }
        return out;
    }

    function meshBounds(p) {
        const lo = [Infinity, Infinity, Infinity];
        const hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < p.length; i += 3) {
            for (let a = 0; a < 3; a++) {
                if (p[i + a] < lo[a]) lo[a] = p[i + a];
                if (p[i + a] > hi[a]) hi[a] = p[i + a];
            }
        }
        if (!(lo[0] <= hi[0])) return [[0, 0, 0]];
        const corners = [];
        for (let i = 0; i < 8; i++) corners.push([i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]);
        return corners;
    }

    function prepareModel(id) {
        if (prepared[id]) return prepared[id];
        const src = window.MenuProps.models[id];
        const model = { src: src, meshes: [], materials: src.materials, textures: {}, ready: false };
        for (const mesh of src.meshes) {
            const positions = decode(mesh.position, Float32Array);
            const m = {
                name: mesh.name,
                // Kept for measuring how far the backdrop reaches (see backdropCover).
                points: mesh.skin ? null : positions,
                position: buffer(positions),
                bounds: meshBounds(positions),
                normal: mesh.normal ? buffer(normals(decode(mesh.normal, Int16Array), positions.length / 3)) : null,
                tangent: mesh.tangent ? buffer(decode(mesh.tangent, Int16Array)) : null,
                uv: mesh.uv ? buffer(decode(mesh.uv, Float32Array)) : null,
                boneIndex: mesh.boneIndex ? buffer(decode(mesh.boneIndex, Uint8Array)) : null,
                boneWeight: mesh.boneWeight ? buffer(decode(mesh.boneWeight, Uint8Array)) : null,
                indexType: mesh.indexType === "u32" ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
                submeshes: mesh.submeshes,
                draws: mesh.draws || [],
                skin: mesh.skin
                    ? { bones: mesh.skin.bones, bindposes: mesh.skin.bindposes.map((b) => new Float32Array(b)) }
                    : null,
            };
            if (m.indexType === gl.UNSIGNED_INT && !ext.uint32) continue;
            m.index = buffer(decode(mesh.index, mesh.indexType === "u32" ? Uint32Array : Uint16Array), gl.ELEMENT_ARRAY_BUFFER);
            model.meshes.push(m);
        }
        if (src.screen && (src.screen.indexType !== "u32" || ext.uint32)) {
            const idx = decode(src.screen.index, src.screen.indexType === "u32" ? Uint32Array : Uint16Array);
            const sp = decode(src.screen.position, Float32Array);
            // How far the screen is from the camera (a curved one's radius).
            const far = [];
            for (let i = 0; i < sp.length; i += 3) far.push(Math.hypot(sp[i], sp[i + 2]));
            far.sort((a, b) => a - b);
            model.screen = {
                depth: far.length ? far[far.length >> 1] : 4,
                position: buffer(sp),
                uv: buffer(decode(src.screen.uv, Float32Array)),
                index: buffer(idx, gl.ELEMENT_ARRAY_BUFFER),
                indexType: src.screen.indexType === "u32" ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
                count: idx.length,
                emission: src.screen.emission || [1, 1, 1],
                noise: src.screen.noise || null,
            };
        }
        const jobs = Object.keys(src.textures).map(async function (key) {
            const t = src.textures[key];
            try {
                const tex = t.cube ? await textureCube(t.cube) : t.canvas ? textureFromCanvas(t.canvas) : await texture2D(t.src, /\|background$/.test(key));
                // Freed while it was loading: the scene is gone.
                if (model.freed) gl.deleteTexture(tex);
                else model.textures[key] = tex;
            } catch (e) {
                console.warn("props: texture failed", key, e);
            }
        });
        Promise.all(jobs).then(function () {
            model.ready = true;
            requestFrame();
        });
        prepared[id] = model;
        return model;
    }

    // Only the scene on screen keeps its meshes and textures on the GPU and
    // its data in memory; going back to a scene loads it again. Random and
    // the auto change would otherwise collect every scene's textures.
    function freeModel(id) {
        const model = prepared[id];
        if (!model) return;
        delete prepared[id];
        model.freed = true;
        for (const m of model.meshes) {
            for (const k of ["position", "normal", "tangent", "uv", "boneIndex", "boneWeight", "index"]) if (m[k]) gl.deleteBuffer(m[k]);
        }
        if (model.screen) for (const k of ["position", "uv", "index"]) gl.deleteBuffer(model.screen[k]);
        for (const t of Object.values(model.textures)) if (t) gl.deleteTexture(t);
        model.textures = {};
        // Builders (made in the page) stay; a scene file is read again next time.
        if (!(window.MenuProps.builders && window.MenuProps.builders[id])) {
            delete window.MenuProps.models[id];
            delete loadingScripts[id];
            const s = document.querySelector(`script[data-scene="${id}"]`);
            if (s) s.remove();
        }
    }

    const loadingScripts = {};

    function loadSceneScript(id) {
        if (window.MenuProps.models && window.MenuProps.models[id]) return Promise.resolve();
        const build = window.MenuProps.builders && window.MenuProps.builders[id];
        if (build) {
            try {
                window.MenuProps.models[id] = build();
                return Promise.resolve();
            } catch (e) {
                return Promise.reject(e);
            }
        }
        if (!loadingScripts[id]) {
            loadingScripts[id] = new Promise(function (resolve, reject) {
                const s = document.createElement("script");
                s.dataset.scene = id;
                s.src = window.MenuProps.scenes[id].file || `props/${id}.js`;
                s.onload = function () {
                    const model = window.MenuProps.models[id];
                    if (!model) return reject(new Error("no model in " + s.src));
                    unpackModel(model).then(resolve, reject);
                };
                s.onerror = function (e) {
                    delete loadingScripts[id];
                    reject(e);
                };
                document.head.appendChild(s);
            });
        }
        return loadingScripts[id];
    }

    // ---- Scene state -------------------------------------------------------------------

    let current = null;
    let width = 0;
    let height = 0;
    let running = false;
    let rafId = null;
    let lastTime = 0;
    let clock = 0;
    let frozen = false; // debugging: hold the animations at one moment

    const settings = () => window.WallpaperSettings || {};
    const SEASONAL = /nyball/i;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    function setupScene(id, propOnly) {
        const scene = window.MenuProps.scenes[id];
        if (current && current.id !== id) freeModel(current.id);
        const model = prepareModel(id);
        const src = model.src;
        const nodes = src.nodes.map((n) => ({
            name: n.name,
            parent: n.parent,
            t: n.t.slice(),
            r: n.r.slice(),
            s: n.s.slice(),
            rest: { t: n.t.slice(), r: n.r.slice() },
            hidden: !!n.hidden,
            // The New Year ornament on the Woods branch is a seasonal extra the
            // game shows only around New Year; the menu has the bare branch.
            removed: SEASONAL.test(n.name),
            prop: !!n.prop,
            logo: !!n.logo,
            st: null,
            physics: n.physics ? makePhysics(n) : null,
            motion: n.motion || null,
            labCamera: n.labCamera || null,
            anchor: n.anchor || null,
            world: m4.identity(),
        }));
        // The menu logo is a small group (the decal and, in some scenes, an
        // animated title beside it). The clock covers that spot, so the whole
        // group stays hidden. Siblings directly under the scene root are
        // separate objects, so they are left alone.
        nodes.forEach(function (n) {
            if (!n.logo || n.parent < 0 || nodes[n.parent].parent < 0) return;
            for (const o of nodes) if (o.parent === n.parent) o.logo = true;
        });
        const lights = (src.lights || [])
            .filter((l) => !propOnly || nodes[l.node].prop)
            .map((l) => Object.assign({}, l, { current: l.intensity }));
        const lightByNode = {};
        lights.forEach((l) => (lightByNode[l.node] = l));
        current = {
            id: id,
            scene: scene,
            model: model,
            nodes: nodes,
            lights: lights,
            lightByNode: lightByNode,
            propOnly: propOnly,
            flares: propOnly ? [] : (src.flares || []).map((f) => Object.assign({}, f, { lightRef: f.light != null ? src.lights[f.light] : null })),
            dust: propOnly ? null : makeDust(src.dust),
            camera: new Float32Array(scene.camera.matrix),
        };
        updateWorld();
        current.reach = flightReach();
        current.cover = backdropCover();
        current.logoDepth = logoDepth();
        current.logoArt = findLogoArt(src, nodes);
        current.logoCenter = logoCenter();
        current.logoNormals = logoNormals();
        if (environment) gl.deleteTexture(environment);
        environment = makeEnvironment(scene, lights, nodes, current.camera);
        current.env = environment;
        requestFrame();
    }
    let environment = null;

    // A prop that flies along an animated path (the Cyberpunk drone) is kept
    // in view: this is how far it reaches over its whole flight, seen from the
    // camera, as x/z and y/z. Spinning parts (the rotors, on clips under a
    // second long) may run over the edge. Props that only hang or turn (the
    // chains, the radio's cord, the branch, which run off the edge on purpose)
    // are left as the game frames them.
    function flightReach() {
        const { model, nodes } = current;
        const anims = model.src.anims || [];
        const candidates = new Set();
        const spinning = new Set();
        for (const a of anims) {
            for (const tr of a.tracks) {
                if (tr.prop === "position" && nodes[tr.node].prop) candidates.add(tr.node);
                if ((tr.prop === "rotation" || tr.prop === "euler") && a.stop - a.start < 1) spinning.add(tr.node);
            }
        }
        if (!candidates.size) return null;
        const spins = function (i) {
            for (let k = i; k >= 0; k = nodes[k].parent) if (spinning.has(k)) return true;
            return false;
        };
        const parts = [];
        for (const mesh of model.meshes) {
            if (mesh.skin) continue;
            for (const d of mesh.draws) {
                if (nodes[d.node].prop && !nodes[d.node].logo && !spins(d.node)) parts.push({ node: d.node, bounds: mesh.bounds, boxes: [] });
            }
        }
        const view = m4.invert(current.camera);
        const length = Math.max(0.001, ...anims.map((a) => a.stop - a.start));
        const path = {};
        for (const k of candidates) path[k] = [];
        const saved = clock;
        const STEPS = 64;
        for (let i = 0; i < STEPS; i++) {
            clock = (i / STEPS) * length;
            applyAnimations();
            updateWorld();
            for (const k of candidates) path[k].push(nodes[k].world.slice(12, 15));
            for (const p of parts) {
                const toView = m4.mul(view, nodes[p.node].world);
                const box = [Infinity, -Infinity, Infinity, -Infinity];
                for (const c of p.bounds) {
                    const v = transform(toView, c);
                    if (v[2] < 0.05) continue;
                    box[0] = Math.min(box[0], v[0] / v[2]);
                    box[1] = Math.max(box[1], v[0] / v[2]);
                    box[2] = Math.min(box[2], v[1] / v[2]);
                    box[3] = Math.max(box[3], v[1] / v[2]);
                }
                if (box[0] <= box[1]) p.boxes.push(box);
            }
        }
        clock = saved;
        applyAnimations();
        updateWorld();
        // Only the nodes that really travel (some clips key a still position).
        const fliers = new Set(
            [...candidates].filter(function (k) {
                const ps = path[k];
                return ps.some((q) => Math.hypot(q[0] - ps[0][0], q[1] - ps[0][1], q[2] - ps[0][2]) > 0.2);
            })
        );
        if (!fliers.size) return null;
        const flying = function (i) {
            for (let k = i; k >= 0; k = nodes[k].parent) if (fliers.has(k)) return true;
            return false;
        };
        const reach = { left: 0, right: 0, bottom: 0, top: 0 };
        let any = false;
        for (const p of parts) {
            if (!flying(p.node)) continue;
            for (const b of p.boxes) {
                reach.left = Math.min(reach.left, b[0]);
                reach.right = Math.max(reach.right, b[1]);
                reach.bottom = Math.min(reach.bottom, b[2]);
                reach.top = Math.max(reach.top, b[3]);
                any = true;
            }
        }
        return any ? reach : null;
    }

    // The props' camera, widened just enough that a flying prop stays on
    // screen all the way along its path.
    function keepInView(fit, aspect) {
        const r = current.reach;
        if (!r) return fit;
        const tanV = Math.tan((fit.fov * Math.PI) / 360);
        const tanH = tanV * aspect;
        const m = 0.97;
        const zoom = Math.max(1, r.right / (m * tanH), -r.left / (m * tanH), r.top / (m * tanV), -r.bottom / (m * tanV));
        return { fov: (Math.atan(tanV * Math.min(zoom, 1.5)) * 360) / Math.PI, shift: fit.shift };
    }

    // How far in front of the camera the scene's menu logo stands. The clock
    // takes the logo's place on screen and moves with the mouse as the logo
    // does (see render).
    function logoDepth() {
        if (current.propOnly) return null;
        const view = m4.invert(current.camera);
        let sum = 0;
        let count = 0;
        for (const mesh of current.model.meshes) {
            for (const d of mesh.draws) {
                const n = current.nodes[d.node];
                if (!n || !n.logo) continue;
                const w = n.world;
                const z = view[2] * w[12] + view[6] * w[13] + view[10] * w[14] + view[14];
                if (z > 0.1) {
                    sum += z;
                    count++;
                }
            }
        }
        return count ? sum / count : null;
    }

    // Where the logo stands: the middle of its drawn parts.
    function logoCenter() {
        const sum = [0, 0, 0];
        let count = 0;
        for (const mesh of current.model.meshes) {
            for (const d of mesh.draws) {
                const n = current.nodes[d.node];
                if (!n || !n.logo) continue;
                for (let i = 0; i < 3; i++) sum[i] += n.world[12 + i];
                count++;
            }
        }
        return count ? sum.map((v) => v / count) : null;
    }

    // Which way the logo faces at each of its corners (top left, top
    // right, bottom right, bottom left, as the camera sees it). The decal's
    // normals lean down and to the left, and differ across it, which is how
    // the light falls across the logo.
    function logoNormals() {
        const src = current.model.src;
        const sums = [0, 1, 2, 3].map(() => [0, 0, 0]);
        const verts = [];
        for (const mesh of src.meshes) {
            for (const d of mesh.draws) {
                const n = current.nodes[d.node];
                if (!n || !n.logo || !mesh.normal || mesh.skin) continue;
                // The decal itself, not a title animated beside it (Miami).
                const art = current.logoArt && current.logoArt.material;
                if (art && !d.materials.some((mi) => src.materials[mi] === art)) continue;
                const pos = decode(mesh.position, Float32Array);
                const nrm = decode(mesh.normal, Int16Array);
                const w = n.world;
                for (let v = 0; v * 3 + 2 < pos.length && v * 3 + 2 < nrm.length; v++) {
                    const p = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
                    const q = [nrm[v * 3] / 32767, nrm[v * 3 + 1] / 32767, nrm[v * 3 + 2] / 32767];
                    verts.push({
                        p: [0, 1, 2].map((i) => w[i] * p[0] + w[4 + i] * p[1] + w[8 + i] * p[2] + w[12 + i]),
                        n: [0, 1, 2].map((i) => w[i] * q[0] + w[4 + i] * q[1] + w[8 + i] * q[2]),
                    });
                }
            }
        }
        if (!verts.length) return null;
        const view = m4.invert(current.camera);
        const cam = (p) => [0, 1].map((i) => view[i] * p[0] + view[4 + i] * p[1] + view[8 + i] * p[2] + view[12 + i]);
        const at = verts.map((v) => cam(v.p));
        const cx = at.reduce((s, a) => s + a[0], 0) / at.length;
        const cy = at.reduce((s, a) => s + a[1], 0) / at.length;
        verts.forEach(function (v, i) {
            const right = at[i][0] >= cx;
            const up = at[i][1] >= cy;
            const k = up ? (right ? 1 : 0) : right ? 2 : 3;
            for (let j = 0; j < 3; j++) sums[k][j] += v.n[j];
        });
        return sums.map(function (s) {
            const len = Math.hypot(s[0], s[1], s[2]);
            return len > 1e-6 ? s.map((v) => v / len) : [0, 0, -1];
        });
    }

    // How tall a view the panorama around the camera fills: the largest
    // tangent of the half angle above and below the middle of the view that
    // it still covers, across the directions a 16:9 view looks in, with the
    // camera's slide allowed for. Worked out from the panorama's vertices
    // (a straight edge between two of them only reaches further), in
    // columns of 12 degrees so stacked rings of different detail are read
    // together. Scenes with a video background cover the screen their own
    // way, so this is for the 3D panoramas only.
    function backdropCover() {
        if (current.propOnly || current.scene.video) return Infinity;
        const view = m4.invert(current.camera);
        const maxAz = Math.atan(Math.tan((current.scene.camera.fov * Math.PI) / 360) * GAME_ASPECT) + 0.05;
        const cols = new Map();
        for (const mesh of current.model.meshes) {
            if (!mesh.points) continue;
            for (const d of mesh.draws) {
                const n = current.nodes[d.node];
                if (!n || n.prop || n.hidden || n.removed || n.logo) continue;
                const m = m4.mul(view, n.world);
                const p = mesh.points;
                for (let i = 0; i < p.length; i += 3) {
                    const x = m[0] * p[i] + m[4] * p[i + 1] + m[8] * p[i + 2] + m[12];
                    const y = m[1] * p[i] + m[5] * p[i + 1] + m[9] * p[i + 2] + m[13];
                    const z = m[2] * p[i] + m[6] * p[i + 1] + m[10] * p[i + 2] + m[14];
                    // Only the far backdrop, not the logo plane in front of it.
                    if (z <= 0 || Math.hypot(x, z) < 3) continue;
                    const az = Math.atan2(x, z);
                    if (Math.abs(az) > maxAz) continue;
                    const key = Math.round((az * 180) / Math.PI / 12);
                    let c = cols.get(key);
                    if (!c) cols.set(key, (c = { top: -Infinity, bottom: Infinity, r: Infinity }));
                    c.top = Math.max(c.top, y / z);
                    c.bottom = Math.min(c.bottom, y / z);
                    c.r = Math.min(c.r, Math.hypot(x, z));
                }
            }
        }
        let cover = Infinity;
        for (const c of cols.values()) {
            const slide = c.r / (c.r + CAMERA_SLIDE);
            cover = Math.min(cover, c.top * slide, -c.bottom * slide);
        }
        return cover * 0.99;
    }

    // The view for this screen, as the vertical half angle's tangent and a
    // sideways shift. A screen wider than 16:9 sees more at the sides. A
    // narrower one keeps the game's 16:9 width by seeing more above and
    // below, as far as the panorama reaches; past that it is cropped at the
    // sides instead, keeping the right edge where it is, as the game's
    // ScreenPositionAnchor keeps the props in the screen's corner.
    function frameFor(scene, aspect) {
        const tanV0 = Math.tan((scene.camera.fov * Math.PI) / 360);
        const want = tanV0 * Math.max(1, GAME_ASPECT / aspect);
        const cover = current && current.cover != null ? current.cover : Infinity;
        const tanV = Math.min(want, Math.max(tanV0, cover));
        if (tanV >= want) return { tanV: tanV, shift: 0 };
        const tanH = tanV * aspect;
        return { tanV: tanV, shift: -(tanV0 * GAME_ASPECT - tanH) / tanH };
    }

    // ---- Animation clips (the game's own keyframes) ---------------------------------

    function evalCurve(c, t) {
        if (c.v !== undefined) return c.v;
        if (c.k) {
            // Streamed keys: [time, a, b, c, d] per key; the segment after a
            // key is ((a*dt + b)*dt + c)*dt + d.
            const k = c.k;
            const n = k.length / 5;
            let lo = 0;
            let hi = n - 1;
            if (t <= k[0]) return k[4];
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (k[mid * 5] <= t) lo = mid;
                else hi = mid - 1;
            }
            const o = lo * 5;
            const dt = t - k[o];
            return ((k[o + 1] * dt + k[o + 2]) * dt + k[o + 3]) * dt + k[o + 4];
        }
        if (c.s) {
            const f = clamp((t - c.t0) * c.rate, 0, c.s.length - 1);
            const i = Math.floor(f);
            const j = Math.min(i + 1, c.s.length - 1);
            return c.s[i] + (c.s[j] - c.s[i]) * (f - i);
        }
        return 0;
    }

    // The Labs security camera (EnvironmentLabCameraAnimator) turns to look
    // at the mouse pointer, as in the game's menu, but only partly: its pan
    // and tilt stay within the limits saved with it, around the pose it has
    // in the scene (8 degrees to the right and 18 to the left, 7 up or down),
    // and it turns no faster than its saved turning speed, easing in over
    // the 0.3 seconds saved next to that speed, so it trails the pointer. It
    // looks at the pointer's spot one scene unit in front of the viewer,
    // between the viewer and the camera. Its lens pulls back while it turns
    // and settles forward when it stops.
    const LAB_CAMERA_DEPTH = 1;
    const LAB_CAMERA_LAG = 0.3;

    // The angle of a rotation about one axis (0 x, 2 z), in degrees.
    function axisAngleOf(q, axis) {
        return (2 * Math.atan2(q[axis], q[3]) * 180) / Math.PI;
    }

    function aimLabCamera(n, cam, nodes) {
        const rad = Math.PI / 180;
        const pan = nodes[cam.pan];
        const tilt = nodes[cam.tilt];
        const lens = nodes[cam.lens];
        if (!pan || !tilt) return;
        let s = n.camState;
        if (!s) {
            const restPan = axisAngleOf(pan.rest.r, 2);
            const restTilt = axisAngleOf(tilt.rest.r, 0);
            s = n.camState = {
                pan: restPan,
                tilt: restTilt,
                panRange: (cam.panRange || [-8, 18]).map((v) => restPan + v),
                tiltRange: (cam.tiltRange || [-7, 7]).map((v) => restTilt + v),
                lens: 1,
                t: clock,
            };
        }
        const dt = clamp(clock - s.t, 0, 0.1);
        s.t = clock;

        // The pointer's spot, out from the menu camera along its ray.
        const aspect = canvas.width / Math.max(1, canvas.height);
        const f = frameFor(current.scene, aspect);
        const follow = settings().parallax !== false;
        const px = follow ? pointer.x : 0;
        const py = follow ? pointer.y : 0;
        const d = LAB_CAMERA_DEPTH;
        const local = [(px - f.shift) * f.tanV * aspect * d, py * f.tanV * d, d];
        const c = current.camera;
        const target = [0, 1, 2].map((i) => c[i] * local[0] + c[4 + i] * local[1] + c[8 + i] * local[2] + c[12 + i]);

        // Seen from the tilt joint, in the frame of the mount the pan turns in.
        const w = n.world;
        const tw = tilt.world;
        const v = [target[0] - tw[12], target[1] - tw[13], target[2] - tw[14]];
        const scale = Math.hypot(w[0], w[1], w[2]) || 1;
        const lx = (w[0] * v[0] + w[1] * v[1] + w[2] * v[2]) / scale;
        const ly = (w[4] * v[0] + w[5] * v[1] + w[6] * v[2]) / scale;
        const lz = (w[8] * v[0] + w[9] * v[1] + w[10] * v[2]) / scale;
        // The lens points along the tilt joint's +y.
        const panTarget = clamp(Math.atan2(-lx, ly) / rad, s.panRange[0], s.panRange[1]);
        const tiltTarget = clamp(Math.asin(clamp(lz / (Math.hypot(lx, ly, lz) || 1), -1, 1)) / rad, s.tiltRange[0], s.tiltRange[1]);

        const maxStep = Math.max(cam.speed || 14, 1) * dt;
        const ease = 1 - Math.exp(-dt / LAB_CAMERA_LAG);
        const step = (cur, aim) => cur + clamp((aim - cur) * ease, -maxStep, maxStep);
        const prevPan = s.pan;
        const prevTilt = s.tilt;
        s.pan = step(s.pan, panTarget);
        s.tilt = step(s.tilt, tiltTarget);
        const turning = Math.abs(s.pan - prevPan) + Math.abs(s.tilt - prevTilt) > 2 * dt;
        s.lens = clamp(s.lens + (turning ? -dt * 1.5 : dt * 0.8), 0, 1);
        pan.r = quat.axisAngle([0, 0, 1], s.pan * rad);
        tilt.r = quat.axisAngle([1, 0, 0], s.tilt * rad);
        if (lens && cam.lensFrom && cam.lensTo) {
            const k = s.lens * s.lens * (3 - 2 * s.lens);
            lens.t = cam.lensFrom.map((v, i) => v + (cam.lensTo[i] - v) * k);
        }
    }

    function applyAnimations() {
        const { nodes, model } = current;
        // Procedural motion: a steady spin and/or a restless swing about an axis.
        for (const n of nodes) {
            const m = n.motion;
            if (!m) continue;
            let a = (m.speed || 0) * clock + (m.phase || 0);
            if (m.amount) {
                const t = clock * (m.rate || 0.5) * 6.2832;
                a += m.amount * (Math.sin(t) * 0.65 + Math.sin(t * 2.3 + 1.1) * 0.25 + Math.sin(t * 5.1 + 0.3) * 0.1);
            }
            n.r = quat.mul(n.rest.r, quat.axisAngle(m.axis, a));
        }
        for (const n of nodes) if (n.labCamera) aimLabCamera(n, n.labCamera, nodes);
        for (const anim of model.src.anims || []) {
            const length = Math.max(anim.stop - anim.start, 1e-3);
            const t = anim.start + (anim.loop ? clock % length : Math.min(clock, length));
            for (const track of anim.tracks) {
                const n = nodes[track.node];
                const v = track.curves.map((c) => evalCurve(c, t));
                switch (track.prop) {
                    case "position":
                        n.t = v;
                        break;
                    case "rotation":
                        n.r = quat.normalize(v);
                        break;
                    case "euler":
                        n.r = quat.euler(v[0], v[1], v[2], track.order);
                        break;
                    case "scale":
                        n.s = v;
                        break;
                    case "active":
                        n.hidden = v[0] < 0.5;
                        break;
                    case "light.intensity": {
                        const l = current.lightByNode[track.node];
                        if (l) l.animated = v[0];
                        break;
                    }
                    default:
                        if (track.prop.indexOf("material._MainTex_ST.") === 0) {
                            if (!n.st) n.st = [1, 1, 0, 0];
                            n.st[+track.prop.slice(-1)] = v[0];
                        }
                }
            }
        }
    }

    function updateLights() {
        for (const l of current.lights) {
            l.current = l.animated !== undefined ? l.animated : l.intensity;
        }
    }

    // ---- Physics (the amulet and the drone) -------------------------------------------

    // The game's PhysicsSimulator settings: the weight hangs from a point
    // above it and drifts in a slow wobble on each axis, and a sideways
    // mouse move gives it a push (see stepPhysics).
    function makePhysics(n) {
        const p = n.physics;
        return {
            wobble: p.wobble || [],
            offset: p.offset || [0, 0, 0],
            mouseX: p.mouseX || 0,
            angle: [0, 0, 0],
            vel: [0, 0, 0],
        };
    }

    // Unity's "Mouse X" input: the mouse's sideways movement since the last
    // frame, at the axis's default sensitivity of 0.1 per pixel. `pointer` is
    // where the pointer is, from -1 to 1 across the screen, y up.
    let mouseX = 0;
    let lastClientX = null;
    const pointer = { x: 0, y: 0 };
    window.addEventListener("mousemove", function (e) {
        if (lastClientX !== null) mouseX += (e.clientX - lastClientX) * 0.1;
        lastClientX = e.clientX;
        pointer.x = clamp((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1, -1, 1);
        pointer.y = clamp(1 - (e.clientY / Math.max(1, window.innerHeight)) * 2, -1, 1);
    });

    function stepPhysics(dt) {
        // The game's PhysicsSimulator on the bulb, the amulet and the drone
        // pushes the swing with "Mouse X" times its saved factor (-0.00035,
        // on the roll axis), in degrees per frame, so a sideways mouse move
        // nudges the prop. Taken as a push to the swing's speed here.
        const push = settings().parallax !== false && dt > 0 ? (mouseX * Math.PI) / 180 / Math.max(dt, 1 / 240) : 0;
        mouseX = 0;
        for (const n of current.nodes) {
            const ph = n.physics;
            if (!ph) continue;
            if (ph.mouseX && push) ph.vel[2] += ph.mouseX * push;
            const target = [0, 0, 0];
            for (const w of ph.wobble) {
                const t = clock * w.speed * 6.283 + w.seed;
                const noise = Math.sin(t) * 0.6 + Math.sin(t * 2.31 + 1.7) * 0.3 + Math.sin(t * 4.7 + 0.4) * 0.1;
                target[clamp(w.axis, 0, 2)] += noise * w.amount * 40;
            }
            for (let a = 0; a < 3; a++) {
                const k = 7;
                ph.vel[a] += (k * (target[a] - ph.angle[a]) - 1.6 * ph.vel[a]) * dt;
                ph.vel[a] = clamp(ph.vel[a], -3, 3);
                ph.angle[a] = clamp(ph.angle[a] + ph.vel[a] * dt, -0.6, 0.6);
            }
            const q = quat.mul(quat.mul(quat.axisAngle([0, 1, 0], ph.angle[1]), quat.axisAngle([1, 0, 0], ph.angle[0])), quat.axisAngle([0, 0, 1], ph.angle[2]));
            // Swing about the point it hangs from (offset = node - pivot).
            const off = ph.offset;
            const moved = quat.rotate(q, off);
            n.t = [n.t[0] - off[0] + moved[0], n.t[1] - off[1] + moved[1], n.t[2] - off[2] + moved[2]];
            n.r = quat.mul(q, n.r);
        }
    }

    function updateWorld() {
        const nodes = current.nodes;
        const local = new Float32Array(16);
        const frame = anchorFrame();
        for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i];
            m4.trs(n.t, n.r, n.s, local);
            if (n.parent >= 0) m4.mul(nodes[n.parent].world, local, n.world);
            else n.world.set(local);
            if (n.anchor && frame) anchorNode(n.world, frame);
        }
    }

    // The game's ScreenPositionAnchor, on the Woods branch, the Labs camera
    // and Miami's mask: it keeps the prop at the same spot near the screen's
    // corner whatever the screen's shape. Here the prop (with its lights)
    // keeps the place it has on a 16:9 screen, as a share of the screen's
    // width and height, at the same distance from the camera.
    function anchorFrame() {
        const aspect = canvas.width / Math.max(1, canvas.height);
        if (Math.abs(aspect - GAME_ASPECT) < 0.001) return null;
        const f = frameFor(current.scene, aspect);
        const tanV0 = Math.tan((current.scene.camera.fov * Math.PI) / 360);
        return { tanV0: tanV0, tanH16: tanV0 * GAME_ASPECT, tanV: f.tanV, tanH: f.tanV * aspect, shift: f.shift, view: m4.invert(current.camera), cam: current.camera };
    }

    function anchorNode(w, a) {
        const v = a.view;
        const x = w[12], y = w[13], z = w[14];
        const cx = v[0] * x + v[4] * y + v[8] * z + v[12];
        const cy = v[1] * x + v[5] * y + v[9] * z + v[13];
        const cz = v[2] * x + v[6] * y + v[10] * z + v[14];
        if (cz <= 0.01) return;
        const dx = (cx / cz / a.tanH16 - a.shift) * a.tanH * cz - cx;
        const dy = (cy / cz / a.tanV0) * a.tanV * cz - cy;
        const c = a.cam;
        w[12] += c[0] * dx + c[4] * dy;
        w[13] += c[1] * dx + c[5] * dy;
        w[14] += c[2] * dx + c[6] * dy;
    }

    // ---- Dust (the server room) --------------------------------------------------------

    function makeDust(boxes) {
        if (!boxes || !boxes.length) return null;
        const parts = [];
        // The game's LocalDustParticles settings: how many, their colour,
        // size range and speed. They are lit by the scene's lights.
        for (const box of boxes) {
            const sizes = box.sizes || [0.02, 0.09];
            for (let i = 0; i < (box.count || 240); i++) {
                parts.push({
                    base: [0, 1, 2].map((a) => box.center[a] + (Math.random() - 0.5) * box.size[a]),
                    phase: Math.random() * 100,
                    speed: (0.05 + Math.random() * 0.12) * (box.speed || 1),
                    size: sizes[0] + Math.random() * (sizes[1] - sizes[0]),
                    color: box.color || [1, 1, 1, 1],
                    box: box,
                });
            }
        }
        return parts;
    }

    // ---- Camera ------------------------------------------------------------------------

    // The menu camera for this screen, framed as frameFor says. With
    // `propOnly` false this is the background's
    // camera, zoomed in just enough that a flat video screen still covers the
    // screen when the background moves with the mouse. (A curved screen plays
    // its video full screen instead; see drawFullVideo.)
    function cameraFor(scene, aspect, propOnly) {
        const frame = frameFor(scene, aspect);
        let tanV = frame.tanV;
        const surface = !propOnly && flatSurface(scene);
        if (surface) {
            const cam = new Float32Array(scene.camera.matrix);
            const view = m4.invert(cam);
            let zoom = 1;
            let depth = 0;
            const pts = surface.points.map(function (p) {
                const v = transform(view, p);
                depth += v[2];
                return { x: v[0] / v[2], y: v[1] / v[2], u: p[3], v: p[4] };
            });
            depth /= pts.length;
            const tanH = tanV * aspect;
            // Room for the camera's slide, which moves the screen by its
            // share of the depth.
            const reach = CAMERA_SLIDE / Math.max(depth, 0.1);
            const margin = 1.01 + reach / tanH;
            const marginY = 1.01;
            const uv = videoUV();
            const H = homography(pts.map((p) => [p.u, p.v, p.x, p.y]));
            if (H) {
                for (let i = 0; i <= 8; i++) {
                    const f = i / 8;
                    const left = applyH(H, uv[0], uv[1] + f * (uv[3] - uv[1]));
                    const right = applyH(H, uv[2], uv[1] + f * (uv[3] - uv[1]));
                    const bottom = applyH(H, uv[0] + f * (uv[2] - uv[0]), uv[1]);
                    const top = applyH(H, uv[0] + f * (uv[2] - uv[0]), uv[3]);
                    if (left[0] < 0) zoom = Math.max(zoom, (margin * tanH) / -left[0]);
                    if (right[0] > 0) zoom = Math.max(zoom, (margin * tanH) / right[0]);
                    if (bottom[1] < 0) zoom = Math.max(zoom, (marginY * tanV) / -bottom[1]);
                    if (top[1] > 0) zoom = Math.max(zoom, (marginY * tanV) / top[1]);
                }
            }
            tanV /= Math.min(zoom, 3);
        }
        return { fov: (Math.atan(tanV) * 360) / Math.PI, shift: frame.shift };
    }

    // A flat video screen can be laid over exactly. The curved screens of
    // the Unheard and Cyberpunk scenes can't, so those keep the plain
    // full-screen video.
    function flatSurface(scene) {
        if (!scene.video) return null;
        if (scene.videoFlat === undefined) {
            const view = m4.invert(new Float32Array(scene.camera.matrix));
            const pts = scene.video.points.map(function (p) {
                const v = transform(view, p);
                return [p[3], p[4], v[0] / v[2], v[1] / v[2]];
            });
            const H = homography(pts);
            let err = H ? 0 : Infinity;
            if (H) {
                for (const q of pts) {
                    const r = applyH(H, q[0], q[1]);
                    err = Math.max(err, Math.abs(r[0] - q[2]), Math.abs(r[1] - q[3]));
                }
            }
            scene.videoFlat = err < 0.01;
        }
        return scene.videoFlat ? scene.video : null;
    }

    function transform(m, p) {
        return [
            m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
            m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
            m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
        ];
    }

    // Least-squares homography from (u, v) to (x, y), as a row-major 3x3
    // with the last entry 1.
    function homography(pairs) {
        const N = new Float64Array(64);
        const b = new Float64Array(8);
        for (const [u, v, x, y] of pairs) {
            const rows = [
                [[u, v, 1, 0, 0, 0, -u * x, -v * x], x],
                [[0, 0, 0, u, v, 1, -u * y, -v * y], y],
            ];
            for (const [r, rhs] of rows) {
                for (let i = 0; i < 8; i++) {
                    b[i] += r[i] * rhs;
                    for (let j = 0; j < 8; j++) N[i * 8 + j] += r[i] * r[j];
                }
            }
        }
        // Gaussian elimination with partial pivoting.
        for (let c = 0; c < 8; c++) {
            let piv = c;
            for (let r = c + 1; r < 8; r++) if (Math.abs(N[r * 8 + c]) > Math.abs(N[piv * 8 + c])) piv = r;
            if (Math.abs(N[piv * 8 + c]) < 1e-12) return null;
            if (piv !== c) {
                for (let j = 0; j < 8; j++) {
                    const t = N[c * 8 + j];
                    N[c * 8 + j] = N[piv * 8 + j];
                    N[piv * 8 + j] = t;
                }
                const t = b[c];
                b[c] = b[piv];
                b[piv] = t;
            }
            for (let r = c + 1; r < 8; r++) {
                const f = N[r * 8 + c] / N[c * 8 + c];
                if (!f) continue;
                for (let j = c; j < 8; j++) N[r * 8 + j] -= f * N[c * 8 + j];
                b[r] -= f * b[c];
            }
        }
        const h = new Float64Array(9);
        for (let r = 7; r >= 0; r--) {
            let s = b[r];
            for (let j = r + 1; j < 8; j++) s -= N[r * 8 + j] * h[j];
            h[r] = s / N[r * 8 + r];
        }
        h[8] = 1;
        return h;
    }

    function applyH(h, u, v) {
        const w = h[6] * u + h[7] * v + h[8];
        return [(h[0] * u + h[1] * v + h[2]) / w, (h[3] * u + h[4] * v + h[5]) / w];
    }

    // The part of the game's video our encode keeps (left, bottom, right, top).
    function videoUV() {
        const scene = settings().scene || {};
        return Array.isArray(scene.uv) && scene.uv.length === 4 ? scene.uv : [0, 0, 1, 1];
    }

    // Lay the background video on the screen surface the game plays it on.
    let mappedVideo = null;

    function mapVideo(viewProj) {
        const scene = current && current.scene;
        const s = settings();
        const video = document.querySelector("#bg-layer video");
        const want = !!(video && scene && flatSurface(scene) && !current.propOnly && s.scene && s.scene.type === "video");
        // (Only used when WebGL can't read the video; see render().)
        if (!want) {
            if (mappedVideo) unmapVideo();
            return;
        }
        const pts = [];
        for (const p of scene.video.points) {
            const c = [
                viewProj[0] * p[0] + viewProj[4] * p[1] + viewProj[8] * p[2] + viewProj[12],
                viewProj[1] * p[0] + viewProj[5] * p[1] + viewProj[9] * p[2] + viewProj[13],
                viewProj[3] * p[0] + viewProj[7] * p[1] + viewProj[11] * p[2] + viewProj[15],
            ];
            if (c[2] <= 0) continue;
            pts.push([p[3], p[4], ((c[0] / c[2]) * 0.5 + 0.5) * width, (0.5 - (c[1] / c[2]) * 0.5) * height]);
        }
        const H = pts.length >= 4 ? homography(pts) : null;
        if (!H) return;
        // Element pixels -> the video's UVs -> screen.
        const uv = videoUV();
        const EW = 1000;
        const EH = 1000;
        const a = [(uv[2] - uv[0]) / EW, 0, uv[0], 0, -(uv[3] - uv[1]) / EH, uv[3], 0, 0, 1];
        const M = new Float64Array(9);
        for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) {
                M[r * 3 + c] = H[r * 3] * a[c] + H[r * 3 + 1] * a[3 + c] + H[r * 3 + 2] * a[6 + c];
            }
        }
        const f = (v) => (Math.abs(v) < 1e-12 ? 0 : +v.toPrecision(9));
        const transformCss = `matrix3d(${f(M[0])},${f(M[3])},0,${f(M[6])},${f(M[1])},${f(M[4])},0,${f(M[7])},0,0,1,0,${f(M[2])},${f(M[5])},0,${f(M[8])})`;
        if (mappedVideo !== video) {
            if (mappedVideo) unmapVideo();
            Object.assign(video.style, {
                inset: "auto",
                left: "0px",
                top: "0px",
                width: EW + "px",
                height: EH + "px",
                objectFit: "fill",
                transformOrigin: "0 0",
            });
            mappedVideo = video;
            window.SceneCamera.mapped = true;
            window.dispatchEvent(new Event("scenecamera:change"));
        }
        if (video.style.transform !== transformCss) video.style.transform = transformCss;
    }

    function unmapVideo() {
        if (mappedVideo) {
            for (const k of ["inset", "left", "top", "width", "height", "objectFit", "transformOrigin", "transform"]) mappedVideo.style[k] = "";
        }
        mappedVideo = null;
        window.SceneCamera.mapped = false;
        window.dispatchEvent(new Event("scenecamera:change"));
    }

    window.SceneCamera = { mapped: false, logoPx: null };

    function publishLogo(px) {
        const was = window.SceneCamera.logoPx;
        if (px === was || (px !== null && was !== null && Math.abs(px - was) < 0.01)) return;
        window.SceneCamera.logoPx = px;
        window.dispatchEvent(new Event("scenecamera:change"));
    }

    // ---- Drawing ----------------------------------------------------------------------

    function bindAttrib(loc, buf, size, type, normalized) {
        if (loc < 0) return;
        if (buf) {
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, size, type, normalized, 0, 0);
        } else {
            gl.disableVertexAttribArray(loc);
        }
    }

    function color(material, key, fallback) {
        return (material && material.colors && material.colors[key]) || fallback;
    }
    function float(material, key, fallback) {
        const v = material && material.floats && material.floats[key];
        return typeof v === "number" ? v : fallback;
    }

    function hiddenInHierarchy(nodes, i) {
        while (i >= 0) {
            if (nodes[i].hidden || nodes[i].removed) return true;
            i = nodes[i].parent;
        }
        return false;
    }

    const BLEND = { opaque: 0, cutout: 1, alpha: 2, add: 3, glass: 4 };

    function setMaterial(model, material, st) {
        const tex = (material && material.textures) || {};
        const mainTex = model.textures[tex._MainTex] || model.textures[tex._EmissionMap];
        const normal = model.textures[tex._BumpMap];
        const spec = model.textures[tex._SpecMap];
        // The material's own cubemap from the game (EFT's props reflect a
        // soft studio light, which is what makes the metal read light grey);
        // the environment built from the scene's lights stands in only when
        // a material's cubemap is missing.
        const cube = tex._Cube ? model.textures[tex._Cube] || current.env : null;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, mainTex || WHITE);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, normal || FLAT);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, spec || WHITE);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube || BLACK_CUBE);
        const unlit = !!(material && material.unlit);
        gl.uniform4f(U.uFlags, normal ? 1 : 0, spec ? 1 : 0, cube ? 1 : 0, unlit ? 1 : 0);
        let c = color(material, "_Color", [1, 1, 1, 1]);
        // The UI-style unlit shaders ignore their colour; sprites and the
        // legacy ones use it.
        if (unlit && material.shader && material.shader.indexOf("Unlit/") === 0) c = [1, 1, 1, 1];
        gl.uniform4fv(U.uColor, c);
        const baseST = (material && material.st && material.st._MainTex) || [1, 1, 0, 0];
        gl.uniform4fv(U.uST, st || baseST);
        gl.uniform3fv(U.uSpecColor, color(material, "_SpecColor", [0.5, 0.5, 0.5, 1]).slice(0, 3));
        gl.uniform3fv(U.uReflect, color(material, "_ReflectColor", [0, 0, 0, 0]).slice(0, 3));
        const glassy = material && material.blend === "glass";
        gl.uniform3f(U.uGloss, float(material, glassy ? "_Gloss" : "_Glossness", 1), float(material, "_Specularness", 1), float(material, "_NormalIntensity", 1));
        gl.uniform4f(U.uGlass, float(material, "_FresPow", 1), float(material, "_FresAdd", 0), float(material, "_Specular", 1), float(material, "_Shininess", 0.2));
        const sv = color(material, "_SpecVals", [1.1, 2, 0, 0]);
        const dv = color(material, "_DefVals", [1, 0.4, 0, 0]);
        gl.uniform4f(U.uVals, sv[0], sv[1], dv[0], dv[1]);
        gl.uniform1f(U.uBlend, BLEND[(material && material.blend) || "opaque"]);
        gl.uniform1f(U.uCutoff, float(material, "_Cutoff", 0.5));
        gl.uniform3fv(U.uEmissive, unlit ? [0, 0, 0] : emissive(material));
        gl.uniform3fv(U.uBloom, unlit ? [0, 0, 0] : bloomSource(material));
    }

    // How much of a material's emission rises above the bloom threshold, as
    // the game's bloom picks it out: the color scaled by how far its
    // brightest channel is past the threshold (0.9 in the menus).
    let bloomThreshold = 0.9;
    function bloomSource(material) {
        if (!material || !/^Standard/.test(material.shader || "")) return [0, 0, 0];
        const e = (material.colors && material.colors._EmissionColor) || [0, 0, 0];
        const peak = Math.max(e[0], e[1], e[2]);
        if (peak <= bloomThreshold) return [0, 0, 0];
        const k = (peak - bloomThreshold) / peak;
        return [e[0] * k, e[1] * k, e[2] * k];
    }
    function hasBloomSource(model) {
        if (model._bloomSource === undefined) model._bloomSource = model.materials.some((m) => bloomSource(m)[0] + bloomSource(m)[1] + bloomSource(m)[2] > 0);
        return model._bloomSource;
    }

    // Unity's Standard shader adds _EmissionColor on top of the lighting.
    // Bright HDR values (the Factory bulb's filament is about 580, 300, 120)
    // are brought into range with an exposure curve that keeps their hue,
    // so a hot filament reads warm white instead of clipping to flat white.
    function emissive(material) {
        if (!material) return [0, 0, 0];
        if (material._emissive) return material._emissive;
        const e = (material.colors && material.colors._EmissionColor) || [0, 0, 0];
        const peak = Math.max(e[0], e[1], e[2]);
        let out = [0, 0, 0];
        // Emission past white clips on screen as it does in the game's HDR
        // frame (Factory's filament, 581, 301, 120, shows white hot); the
        // bloom carries the rest.
        if (!/^Standard/.test(material.shader || "") || peak <= 0.001) out = [0, 0, 0];
        else out = [0, 1, 2].map((i) => clamp(e[i], 0, 1));
        material._emissive = out;
        return out;
    }

    function drawMesh(model, mesh, draw, pass) {
        const nodes = current.nodes;
        const node = nodes[draw.node];
        if (hiddenInHierarchy(nodes, draw.node) || node.logo) return;
        if (current.propOnly && !node.prop) return;
        if (current.hideProps && node.prop) return;
        if (sceneLayer && (sceneLayer === "prop") !== !!node.prop) return;
        const wanted = mesh.submeshes.some(function (sm, i) {
            const mat = model.materials[draw.materials[Math.min(i, draw.materials.length - 1)]];
            return mat && (pass === 0) === (BLEND[mat.blend || "opaque"] <= 1);
        });
        if (!wanted) return;
        const vp = node.prop ? sceneViewProj.prop : sceneViewProj.rest;
        if (sceneViewProj.bound !== vp) {
            gl.uniformMatrix4fv(U.uViewProj, false, vp);
            sceneViewProj.bound = vp;
            const look = (node.prop && PROP_LOOK[current.id]) || {};
            const e = look.exposure || 1;
            gl.uniform3fv(U.uExposure, typeof e === "number" ? [e, e, e] : e);
            setAmbient(look.ambient != null ? look.ambient : 1);
            gl.uniformMatrix3fv(U.uGrade, false, look.grade ? look.grade.flat() : IDENTITY3);
        }
        if (mesh.skin) {
            const bones = new Float32Array(MAX_BONES * 16);
            mesh.skin.bones.forEach(function (b, i) {
                if (i >= MAX_BONES) return;
                const world = b >= 0 ? nodes[b].world : node.world;
                bones.set(m4.mul(world, mesh.skin.bindposes[i]), i * 16);
            });
            gl.uniformMatrix4fv(U.uBones, false, bones);
            gl.uniform1f(U.uSkinned, 1);
        } else {
            gl.uniform1f(U.uSkinned, 0);
            gl.uniformMatrix4fv(U.uModel, false, node.world);
        }
        gl.frontFace(m4.det3(node.world) < 0 ? gl.CCW : gl.CW);

        bindAttrib(A.aPos, mesh.position, 3, gl.FLOAT, false);
        bindAttrib(A.aNormal, mesh.normal, 3, gl.SHORT, true);
        bindAttrib(A.aTangent, mesh.tangent, 4, gl.SHORT, true);
        bindAttrib(A.aUV, mesh.uv, 2, gl.FLOAT, false);
        bindAttrib(A.aBoneIndex, mesh.skin ? mesh.boneIndex : null, 4, gl.UNSIGNED_BYTE, false);
        bindAttrib(A.aBoneWeight, mesh.skin ? mesh.boneWeight : null, 4, gl.UNSIGNED_BYTE, true);
        if (!mesh.tangent && A.aTangent >= 0) gl.vertexAttrib4f(A.aTangent, 1, 0, 0, 1);
        if (!mesh.normal && A.aNormal >= 0) gl.vertexAttrib3f(A.aNormal, 0, 0, -1);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index);
        const bytes = mesh.indexType === gl.UNSIGNED_INT ? 4 : 2;

        mesh.submeshes.forEach(function (sm, i) {
            const matIndex = draw.materials[Math.min(i, draw.materials.length - 1)];
            if (matIndex < 0) return;
            const material = model.materials[matIndex];
            if (material && /DustParticles/.test(material.shader || "")) return;
            const blend = BLEND[(material && material.blend) || "opaque"];
            if ((pass === 0) !== (blend <= 1)) return;
            setMaterial(model, material, node.st);
            if (blend === 3 || blend === 4) gl.blendFunc(gl.ONE, gl.ONE);
            // The glass shader culls its back faces; other see-through
            // surfaces are drawn from both sides.
            if (pass === 1) {
                if (blend === 4) gl.enable(gl.CULL_FACE);
                else gl.disable(gl.CULL_FACE);
            }
            else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            gl.drawElements(gl.TRIANGLES, sm.count, mesh.indexType, sm.start * bytes);
        });
    }

    // The flare strength of Factory's bulb (see drawGlows).
    const FLARE_STRENGTH = 0.229;

    function drawGlows(viewProj, pxPerUnit) {
        const data = [];
        const add = (p, c, a, size) => data.push(p[0], p[1], p[2], c[0], c[1], c[2], a, size);
        for (const f of current.flares) {
            const n = current.nodes[f.node];
            if (hiddenInHierarchy(current.nodes, f.node)) continue;
            if (current.hideProps && n.prop) continue;
            const l = f.lightRef ? current.lights.find((x) => x.node === f.lightRef.node) : null;
            const c = l ? l.color : [1, 1, 1];
            const k = l ? clamp(l.current / Math.max(l.intensity, 0.01), 0, 2) : 1;
            if (k < 0.02) continue;
            const w = n.world;
            // How strong the flare shows, against Factory's bulb, whose glow
            // is matched to the game's menu. The Unheard amulet's is about an
            // eighth of it, and the game's menu shows no glow there at all, so
            // a flare that weak isn't drawn.
            const s = f.strength != null ? clamp(f.strength / FLARE_STRENGTH, 0, 1) : 1;
            if (s < 0.25) continue;
            const b = clamp(f.brightness, 0.3, 1.5) * s;
            // The big lamp flares (Factory's bulb, the Unheard lamp) also get
            // a wide soft halo, standing in for the game's bloom around them
            // where the bloom itself isn't drawn.
            if (f.size > 1.2 && !bloomDrawn) add([w[12], w[13], w[14]], c, 0.3 * k * b, 0.75 * f.size);
            add([w[12], w[13], w[14]], c, 0.55 * k * b, 0.35);
            add([w[12], w[13], w[14]], [1, 1, 1], 0.5 * k * s, 0.08);
        }
        if (current.dust) {
            for (const d of current.dust) {
                const t = clock * d.speed + d.phase;
                const p = [
                    d.base[0] + Math.sin(t * 0.7) * 0.25,
                    d.base[1] + Math.sin(t * 0.5 + 1.3) * 0.15,
                    d.base[2] + Math.sin(t * 0.6 + 2.1) * 0.25,
                ];
                const tw = 0.5 + 0.5 * Math.sin(t * 3.1);
                // Lit like the game's LocalDustParticlesLighted: the scene's
                // lights at the particle, on top of a little ambient.
                let lr = 0.08, lg = 0.08, lb = 0.1;
                for (const l of current.lights) {
                    if (l.current <= 0.01 || l.type === "directional") continue;
                    const w = current.nodes[l.node].world;
                    const x = ((p[0] - w[12]) ** 2 + (p[1] - w[13]) ** 2 + (p[2] - w[14]) ** 2) / Math.max(l.range * l.range, 1e-4);
                    if (x >= 1) continue;
                    const att = (l.current / (1 + 25 * x)) * Math.min(1, (1 - x) * 5);
                    lr += l.color[0] * att;
                    lg += l.color[1] * att;
                    lb += l.color[2] * att;
                }
                const k = Math.min(1.5, Math.max(lr, lg, lb));
                const c = d.color;
                add(p, [c[0] * Math.min(lr, 1.5) / k, c[1] * Math.min(lg, 1.5) / k, c[2] * Math.min(lb, 1.5) / k], (0.08 + 0.12 * tw) * Math.min(1, k) * c[3], d.size * 0.7);
            }
        }
        if (!data.length) return;
        gl.useProgram(glow.program);
        gl.uniformMatrix4fv(glow.U.uViewProj, false, viewProj);
        gl.uniform1f(glow.U.uPx, pxPerUnit);
        gl.bindBuffer(gl.ARRAY_BUFFER, glowBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
        for (const k of Object.keys(A)) if (A[k] >= 0) gl.disableVertexAttribArray(A[k]);
        gl.enableVertexAttribArray(glow.A.aPos);
        gl.vertexAttribPointer(glow.A.aPos, 3, gl.FLOAT, false, 32, 0);
        gl.enableVertexAttribArray(glow.A.aColor);
        gl.vertexAttribPointer(glow.A.aColor, 4, gl.FLOAT, false, 32, 12);
        gl.enableVertexAttribArray(glow.A.aSize);
        gl.vertexAttribPointer(glow.A.aSize, 1, gl.FLOAT, false, 32, 28);
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.drawArrays(gl.POINTS, 0, data.length / 8);
        gl.disableVertexAttribArray(glow.A.aPos);
        gl.disableVertexAttribArray(glow.A.aColor);
        gl.disableVertexAttribArray(glow.A.aSize);
        gl.useProgram(main.program);
    }

    // The framebuffer the frame is drawn into and its clear alpha.
    let frameBuffer = null;
    let frameClearAlpha = 0;

    function render() {
        const { model, lights, scene } = current;
        const aspect = canvas.width / Math.max(1, canvas.height);
        const near = Math.max(0.05, scene.camera.near);

        // The game's camera, moved with the mouse. In every menu scene the
        // mouse script moves the camera's container, and the props (with
        // their lights, flares and dust) sit in the scene's layout outside
        // it, so they move on screen with the background. The props keep the
        // view that frames them, the background the one that keeps its
        // screen covered.
        const p = window.SceneParallax || { x: 0, y: 0 };
        const shift = m4.identity();
        if (settings().parallax !== false) shift[12] = -p.x * CAMERA_SLIDE;
        const camWorld = m4.mul(current.camera, shift);
        const propFit = keepInView(cameraFor(scene, aspect, true), aspect);
        const propViewProj = m4.mul(m4.perspective(propFit.fov, aspect, near, 500, propFit.shift), m4.invert(camWorld));
        // The logo is part of the scene, so the camera's slide moves it on
        // screen by the slide over the logo's distance. scene.js moves the
        // clock, which stands in the logo's place, by the same amount: here
        // in CSS pixels for a mouse at the edge of the screen.
        const tanH = Math.tan((propFit.fov * Math.PI) / 360) * aspect;
        publishLogo(current.logoDepth ? (CAMERA_SLIDE / current.logoDepth / tanH) * (window.innerWidth / 2) : null);
        clockFrame = { tanH: tanH, tanV: tanH / aspect, shift: propFit.shift || 0, viewProj: propViewProj, drawn: false };
        updateClockCard();
        const fit = cameraFor(scene, aspect, current.propOnly);
        const viewProj = m4.mul(m4.perspective(fit.fov, aspect, near, 500, fit.shift), m4.invert(camWorld));
        const flash = (window.SceneLight && window.SceneLight.flash) || 0;

        // The background video on its screen in the scene, when the browser
        // lets WebGL read it; otherwise the DOM video laid over the screen.
        const s = settings();
        const video = document.querySelector("#bg-layer video");
        const onScreen = !!(model.screen && !current.propOnly && s.scene && s.scene.type === "video" && video && uploadVideo(bgVideo, video));
        // The older menus have no video: their panorama is part of the scene.
        const fullScene = !current.propOnly && !!(s.scene && s.scene.type === "scene");
        current.hideProps = !current.drawProps;
        showDomVideo(video, !onScreen);
        if (onScreen || fullScene) {
            if (mappedVideo) unmapVideo();
            if (!window.SceneCamera.mapped) {
                window.SceneCamera.mapped = true;
                window.dispatchEvent(new Event("scenecamera:change"));
            }
        } else {
            mapVideo(viewProj);
            if (!mappedVideo && window.SceneCamera.mapped) {
                window.SceneCamera.mapped = false;
                window.dispatchEvent(new Event("scenecamera:change"));
            }
        }
        const noise = onScreen && model.screen.noise ? noiseClip(true) : noiseClip(false);
        const noiseOn = !!(noise && uploadVideo(noiseVideo, noise));
        const opaque = onScreen || fullScene;
        const post = opaque && ensureTarget(canvas.width, canvas.height);

        // Kept here rather than read back with gl.getParameter, which would
        // stall the frame until the GPU has caught up.
        frameBuffer = post ? target.fb : null;
        frameClearAlpha = opaque ? 1 : 0;
        gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuffer);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, frameClearAlpha);
        gl.depthMask(true);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        if (onScreen && flatSurface(scene)) drawScreen(model.screen, viewProj, noiseOn, flash);
        else if (onScreen) drawFullVideo(model.screen, video, noiseOn, flash);
        if (model.ready && (current.drawProps || fullScene)) drawScene(model, lights, scene, propViewProj, viewProj, camWorld, flash, propFit);
        if (post) drawPost();
        showClockInScene(clockFrame.drawn);
    }

    function showDomVideo(video, show) {
        if (!video) return;
        const opacity = show ? "" : "0";
        if (video.style.opacity !== opacity) video.style.opacity = opacity;
    }

    // A curved screen (Unheard, Cyberpunk) is one of four panels round the
    // camera, each playing its own clip, and the game's camera sees one panel
    // with part of the next beside it. The wallpaper plays one clip, so it
    // shows it full screen like the page video, cropped to fill and moved with
    // the mouse the same way, with the props in front where the game has them.
    let fullQuad = null;
    const IDENTITY = m4.identity();

    function drawFullVideo(screen, video, noiseOn, flash) {
        if (!fullQuad) {
            fullQuad = {
                position: gl.createBuffer(),
                uv: gl.createBuffer(),
                index: buffer(new Uint16Array([0, 1, 2, 0, 2, 3]), gl.ELEMENT_ARRAY_BUFFER),
                indexType: gl.UNSIGNED_SHORT,
                count: 6,
            };
        }
        const w = window.innerWidth || canvas.width;
        const h = window.innerHeight || canvas.height;
        // object-fit: cover, at the scene's object-position.
        const va = (video.videoWidth || 16) / (video.videoHeight || 9);
        const uw = Math.min(1, w / h / va);
        const uh = Math.min(1, va / (w / h));
        const focus = String((settings().scene || {}).focus || "50% 50%")
            .split(/\s+/)
            .map((v) => (isNaN(parseFloat(v)) ? 0.5 : parseFloat(v) / 100));
        const u0 = (1 - uw) * focus[0];
        const top = 1 - (1 - uh) * (focus.length > 1 ? focus[1] : 0.5);
        // The page's parallax transform: translate, then scale about the centre.
        // Moved sideways as far as the camera's slide moves the screen, and
        // enlarged just enough to keep the screen covered.
        const p = window.SceneParallax || { x: 0, y: 0 };
        const on = settings().parallax !== false;
        const tanH = Math.tan((cameraFor(current.scene, w / h, true).fov * Math.PI) / 360) * (w / h);
        const reach = CAMERA_SLIDE / Math.max(screen.depth || 4, 0.1) / tanH;
        const k = on ? 1.005 + reach : 1;
        const dx = on ? p.x * reach : 0;
        const dy = 0;
        gl.bindBuffer(gl.ARRAY_BUFFER, fullQuad.position);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-k + dx, -k + dy, 0, k + dx, -k + dy, 0, k + dx, k + dy, 0, -k + dx, k + dy, 0]), gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, fullQuad.uv);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([u0, top - uh, u0 + uw, top - uh, u0 + uw, top, u0, top]), gl.DYNAMIC_DRAW);
        fullQuad.emission = screen.emission;
        fullQuad.noise = screen.noise;
        drawScreen(fullQuad, IDENTITY, noiseOn, flash, [0, 0, 1, 1]);
    }

    function drawScreen(screen, viewProj, noiseOn, flash, crop) {
        for (const k of Object.keys(A)) if (A[k] >= 0) gl.disableVertexAttribArray(A[k]);
        gl.useProgram(screenProg.program);
        gl.uniformMatrix4fv(screenProg.U.uViewProj, false, viewProj);
        gl.uniform4fv(screenProg.U.uCrop, crop || videoUV());
        gl.uniform3fv(screenProg.U.uEmission, screen.emission);
        gl.uniform3fv(screenProg.U.uNoiseTint, noiseOn && screen.noise ? screen.noise : [0, 0, 0]);
        gl.uniform1f(screenProg.U.uFlash, flash);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, bgVideo.tex);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, noiseOn ? noiseVideo.tex : bgVideo.tex);
        gl.bindBuffer(gl.ARRAY_BUFFER, screen.position);
        gl.enableVertexAttribArray(screenProg.A.aPos);
        gl.vertexAttribPointer(screenProg.A.aPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, screen.uv);
        gl.enableVertexAttribArray(screenProg.A.aUV);
        gl.vertexAttribPointer(screenProg.A.aUV, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, screen.index);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.BLEND);
        gl.drawElements(gl.TRIANGLES, screen.count, screen.indexType, 0);
        gl.disableVertexAttribArray(screenProg.A.aPos);
        gl.disableVertexAttribArray(screenProg.A.aUV);
        gl.useProgram(main.program);
    }

    function drawPost() {
        const post = (current.scene && current.scene.post) || {};
        const lens = settings().lensEffects !== false;
        const a = typeof post.chromaticAberration === "number" ? post.chromaticAberration : 0.005;
        const g = grain();
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        for (const k of Object.keys(A)) if (A[k] >= 0) gl.disableVertexAttribArray(A[k]);
        gl.useProgram(postProg.program);
        gl.uniform2f(postProg.U.uShift, 1 + a, 1 - a);
        gl.uniform1f(postProg.U.uGrainAmount, lens && g ? (typeof post.grain === "number" ? post.grain : 0.15) : 0);
        gl.uniform3f(postProg.U.uRand, Math.floor(Math.random() * 1000), Math.floor(Math.random() * 1000), (clock / 20) % 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, target.tex);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, g || target.tex);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
        gl.enableVertexAttribArray(postProg.A.aPos);
        gl.vertexAttribPointer(postProg.A.aPos, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disableVertexAttribArray(postProg.A.aPos);
        gl.useProgram(main.program);
    }

    // The props are drawn with the game's still camera, the rest of the scene
    // (the panoramas, the blurred foreground) with the background's camera.
    let sceneViewProj = { prop: null, rest: null, bound: null };

    // The ambient stand-in (see AMBIENT) for this frame, scaled per scene.
    let sceneAmbient = null;
    function setAmbient(k) {
        if (!sceneAmbient) return;
        gl.uniform3fv(U.uAmbSky, sceneAmbient[0].map((v) => v * k));
        gl.uniform3fv(U.uAmbEquator, sceneAmbient[1].map((v) => v * k));
        gl.uniform3fv(U.uAmbGround, sceneAmbient[2].map((v) => v * k));
    }

    function drawScene(model, lights, scene, propViewProj, viewProj, camWorld, flash, fit) {
        gl.useProgram(main.program);
        sceneViewProj = { prop: propViewProj, rest: viewProj, bound: null };
        gl.uniform3f(U.uCamPos, camWorld[12], camWorld[13], camWorld[14]);

        const amb = scene.ambient || { sky: [0.2, 0.22, 0.25], equator: [0.1, 0.1, 0.12], ground: [0.05, 0.05, 0.05], intensity: 1 };
        const ai = (amb.intensity || 1) * (1 + flash * 1.5);
        sceneAmbient = [amb.sky, amb.equator, amb.ground].map((c) => c.map((v) => v * ai * AMBIENT));
        setAmbient(1);

        const pos = new Float32Array(MAX_LIGHTS * 4);
        const col = new Float32Array(MAX_LIGHTS * 4);
        const dir = new Float32Array(MAX_LIGHTS * 4);
        let count = 0;
        const lit = lights
            .filter((l) => l.current > 0.01 && !hiddenInHierarchy(current.nodes, l.node))
            .sort((a, b) => b.current - a.current)
            .slice(0, MAX_LIGHTS - 1);
        for (const l of lit) {
            const w = current.nodes[l.node].world;
            // A light set "Not Important" carries a negative range (see the glass).
            pos.set([w[12], w[13], w[14], Math.max(l.range, 0.1) * (l.mode === 2 ? -1 : 1)], count * 4);
            const k = l.current;
            col.set([l.color[0] * k, l.color[1] * k, l.color[2] * k, l.type === "directional" ? 1 : 0], count * 4);
            const spot = l.type === "spot" ? Math.tan((clamp(l.spotAngle || 30, 1, 179) * Math.PI) / 360) : 0;
            dir.set([w[8], w[9], w[10], spot], count * 4);
            count++;
        }
        if (flash > 0.01) {
            // Lightning: a cold light from behind the camera, high up.
            pos.set([0, 0, 0, 1], count * 4);
            col.set([0.75 * flash * 3, 0.82 * flash * 3, flash * 3, 1], count * 4);
            dir.set([camWorld[8] - camWorld[4] * 0.8, camWorld[9] - camWorld[5] * 0.8, camWorld[10] - camWorld[6] * 0.8, 0], count * 4);
            count++;
        }
        gl.uniform4fv(U.uLightPos, pos);
        gl.uniform4fv(U.uLightColor, col);
        gl.uniform4fv(U.uLightDir, dir);
        gl.uniform1f(U.uLightCount, count);
        gl.uniform3f(U.uExposure, 1, 1, 1);
        gl.uniformMatrix3fv(U.uGrade, false, IDENTITY3);

        const soft = !current.propOnly && BACKDROP_LOOK[current.id];
        const out = frameBuffer;
        const w = Math.max(1, Math.round(canvas.width / 2));
        const h = Math.max(1, Math.round(canvas.height / 2));
        if (soft && sizeTarget(softA, w, h) && sizeTarget(softB, w, h)) {
            // The backdrop at half size, blurred, laid down; then the props.
            gl.bindFramebuffer(gl.FRAMEBUFFER, softA.fb);
            gl.viewport(0, 0, w, h);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            drawLayer(model, "rest");
            blurBackdrop(soft, out);
            gl.clear(gl.DEPTH_BUFFER_BIT);
            drawLayer(model, "prop");
        } else {
            drawLayer(model, null);
        }
        const bloom = !current.propOnly && scene.post && scene.post.bloom;
        bloomDrawn = !!bloom && hasBloomSource(model) && drawBloom(model, bloom, out);
        const pxPerUnit = canvas.height / 2 / Math.tan((fit.fov * Math.PI) / 360);
        drawGlows(propViewProj, pxPerUnit);
        gl.depthMask(true);
    }

    // The menu camera's bloom, ported for the light the props give off
    // themselves (Factory's filament glows at 581, 301, 120, far past white,
    // as the camera renders in HDR). Like the game's bloom it takes what is
    // brighter than the threshold, halves it down a pyramid of ever smaller
    // and softer copies, adds them back up, and lays the sum over the frame
    // at the profile's intensity. Without half-float textures the props keep
    // only their soft flare halos.
    const BLOOM_LEVELS = 5;
    // The profile stores the bloom's intensity but not its filter, so the
    // pyramid here is scaled to match the glow around Factory's filament.
    const BLOOM_GAIN = 0.55;
    // The bright parts are drawn at half the screen's size and halved again
    // to start the pyramid, each halving averaging 2x2 pixels, so a thin hot
    // filament feeds the bloom the same light wherever it sits between
    // pixels. Drawn straight at a quarter size it fell in and out of the
    // pixels as the bulb swung, and the glow around it pulsed.
    const bloomSrc = makeTarget(true, true);
    const bloomLevels = [];
    for (let i = 0; i < BLOOM_LEVELS; i++) bloomLevels.push({ a: makeTarget(false, true), b: makeTarget(false, true) });
    let bloomDrawn = false;
    function drawBloom(model, settings, out) {
        let w = Math.max(1, Math.ceil(canvas.width / 2));
        let h = Math.max(1, Math.ceil(canvas.height / 2));
        if (!sizeTarget(bloomSrc, w, h)) return false;
        w = Math.max(1, Math.ceil(w / 2));
        h = Math.max(1, Math.ceil(h / 2));
        for (const level of bloomLevels) {
            if (!sizeTarget(level.a, w, h) || !sizeTarget(level.b, w, h)) return false;
            w = Math.max(1, Math.ceil(w / 2));
            h = Math.max(1, Math.ceil(h / 2));
        }
        bloomThreshold = typeof settings.threshold === "number" ? settings.threshold : 0.9;
        gl.bindFramebuffer(gl.FRAMEBUFFER, bloomSrc.fb);
        gl.viewport(0, 0, bloomSrc.w, bloomSrc.h);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.clearColor(0, 0, 0, frameClearAlpha);
        gl.uniform1f(U.uBloomPass, 1);
        sceneViewProj.bound = null;
        drawingBloom = true;
        drawLayer(model, null);
        drawingBloom = false;
        gl.uniform1f(U.uBloomPass, 0);

        for (const k of Object.keys(A)) if (A[k] >= 0) gl.disableVertexAttribArray(A[k]);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.useProgram(blurProg.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
        gl.enableVertexAttribArray(blurProg.A.aPos);
        gl.vertexAttribPointer(blurProg.A.aPos, 2, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0);
        const one = [1, 1, 1];
        function pass(src, dst, dx, dy, gain, add) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : out);
            gl.viewport(0, 0, dst ? dst.w : canvas.width, dst ? dst.h : canvas.height);
            if (add) {
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.ONE, gl.ONE);
            } else gl.disable(gl.BLEND);
            gl.uniform2f(blurProg.U.uStep, dx / src.w, dy / src.h);
            gl.uniform3fv(blurProg.U.uGain, gain);
            gl.bindTexture(gl.TEXTURE_2D, src.tex);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        // Down: each level half the size of the one before, softened. The
        // first is half the size of the source, so its single filtered read
        // per pixel is the average of the 2x2 source pixels under it.
        let src = bloomSrc;
        for (const level of bloomLevels) {
            pass(src, level.a, 0, 0, one);
            pass(level.a, level.b, 1, 0, one);
            pass(level.b, level.a, 0, 1, one);
            src = level.a;
        }
        // Up: each level added into the next larger one.
        for (let i = BLOOM_LEVELS - 1; i > 0; i--) pass(bloomLevels[i].a, bloomLevels[i - 1].a, 0, 0, one, true);
        const k = (typeof settings.intensity === "number" ? settings.intensity : 0.08) * BLOOM_GAIN;
        pass(bloomLevels[0].a, null, 0, 0, [k, k, k], true);

        gl.disable(gl.BLEND);
        gl.disableVertexAttribArray(blurProg.A.aPos);
        gl.useProgram(main.program);
        sceneViewProj.bound = null;
        return true;
    }

    // Draw the scene's meshes, or only its props ("prop") or only the rest.
    let sceneLayer = null;
    let drawingBloom = false;
    function drawLayer(model, layer) {
        sceneLayer = layer;
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        for (const mesh of model.meshes) for (const d of mesh.draws) drawMesh(model, mesh, d, 0);
        // The clock stands where the logo does: behind what is nearer, under
        // the see-through parts drawn next.
        if (layer !== "rest" && !drawingBloom) drawClock();
        gl.enable(gl.BLEND);
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE);
        for (const mesh of model.meshes) for (const d of mesh.draws) drawMesh(model, mesh, d, 1);
        gl.depthMask(true);
        sceneLayer = null;
    }

    // Blur the half-size backdrop in softA (a Gaussian about look.blur pixels
    // wide on a 1080p screen, in passes along each axis), then draw it over
    // the whole frame into `out` at look.gain.
    const softA = makeTarget(true);
    const softB = makeTarget(false);
    function blurBackdrop(look, out) {
        for (const k of Object.keys(A)) if (A[k] >= 0) gl.disableVertexAttribArray(A[k]);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        gl.useProgram(blurProg.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
        gl.enableVertexAttribArray(blurProg.A.aPos);
        gl.vertexAttribPointer(blurProg.A.aPos, 2, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0);
        const one = [1, 1, 1];
        function pass(src, dst, dx, dy, gain) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : out);
            gl.viewport(0, 0, dst ? dst.w : canvas.width, dst ? dst.h : canvas.height);
            gl.uniform2f(blurProg.U.uStep, dx / src.w, dy / src.h);
            gl.uniform3fv(blurProg.U.uGain, gain);
            gl.bindTexture(gl.TEXTURE_2D, src.tex);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        // One pass at step s blurs by 1.69 s half-size pixels; passes add up
        // as the root of the sum of their squares.
        const sigma = ((look.blur || 0) * canvas.height) / 1080 / 2 / 1.69;
        let left = sigma * sigma;
        let step = 1;
        while (left > 0.01) {
            const s = Math.min(step, Math.sqrt(left));
            pass(softA, softB, s, 0, one);
            pass(softB, softA, 0, s, one);
            left -= s * s;
            step = Math.min(step * 1.6, 3);
        }
        pass(softA, null, 0, 0, look.gain || one);
        gl.disableVertexAttribArray(blurProg.A.aPos);
        gl.useProgram(main.program);
        sceneViewProj.bound = null;
    }

    function frame(time) {
        rafId = null;
        if (!running || !current) return;
        const dt = Math.min((time - lastTime) / 1000, 0.1);
        lastTime = time;
        if (!frozen) clock += dt;
        for (const n of current.nodes) {
            if (n.physics) {
                n.t = n.rest.t.slice();
                n.r = n.rest.r.slice();
            }
        }
        applyAnimations();
        stepPhysics(frozen ? 0 : dt);
        updateLights();
        updateWorld();
        render();
        rafId = window.WallpaperFrame(frame);
    }

    function requestFrame() {
        if (running && rafId === null) {
            lastTime = performance.now();
            rafId = window.WallpaperFrame(frame);
        }
    }

    function resize() {
        width = window.innerWidth;
        height = window.innerHeight;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        requestFrame();
    }

    // ---- The clock, in the scene ------------------------------------------------------

    // The game's menu logo is part of the scene: it stands a few units in
    // front of the camera, moves with the camera's slide, and the props
    // nearer the camera hang in front of it. The clock takes the logo's place,
    // so in a menu scene it is drawn the same way. The page's date and time
    // are painted onto a card where the page lays them out, and the card
    // stands at the logo's distance, sized to cover the same spot on screen.
    // It is drawn after the solid parts of the scene, so whatever is nearer
    // covers it, and the page's own text is hidden meanwhile. Over the night
    // skyline, or when no scene is drawn, the page shows it as before.
    //
    // In the Logo style (the default) the clock also takes that menu's logo
    // look. Its letters are filled with the colours of the menu's own logo
    // texture, the ESCAPE FROM line for the date and TARKOV for the time,
    // worn at the edges like the logo's lettering, and the card is drawn with
    // the logo's material, so the scene's lights fall on it as they fall on
    // the logo. The Classic style keeps the page's metal lettering, unlit.
    const clockCard = {
        canvas: document.createElement("canvas"),
        scratch: document.createElement("canvas"),
        tex: null,
        key: "",
        ready: false,
        image: null,
        imageSrc: "",
        rect: null,
        mesh: null,
        material: null,
    };
    let clockFrame = { drawn: false };
    const CLOCK_PAD = 32; // CSS pixels round the text, for its shadow and slant
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => (clockCard.key = ""));

    // What the colours can't carry over from a logo: the Cyberpunk logo's
    // brush lettering leans forward, and Miami's letters have a pink rim
    // (the logo's own pink) on their lower right edges.
    const LOGO_ACCENTS = {
        "eft_logo_cyberpunk|color": { slant: 0.2 },
        "eft_logo_miami|color": { rim: [187, 77, 116], rimOffset: [0.035, 0.03] },
    };

    const logoStyles = {};

    // The look of a menu's logo, worked out once from its texture: a fill for
    // each line of lettering and, when the logo glows, the glow's colour.
    function logoStyle() {
        const art = current && current.logoArt;
        if (!art) return null;
        let entry = logoStyles[art.key];
        if (!entry) {
            entry = logoStyles[art.key] = { status: "loading" };
            loadImage(art.src)
                .then(function (img) {
                    Object.assign(entry, analyseLogo(img), { status: "ready", accent: LOGO_ACCENTS[art.key] || {} });
                    clockCard.key = "";
                    requestFrame();
                })
                .catch(function (e) {
                    entry.status = "failed";
                    console.warn("props: logo look failed", e);
                });
        }
        return entry.status === "ready" ? entry : null;
    }

    // The scene's logo: the texture and material of its decal.
    function findLogoArt(src, nodes) {
        let found = null;
        for (const mesh of src.meshes) {
            for (const d of mesh.draws) {
                if (!nodes[d.node] || !nodes[d.node].logo) continue;
                for (const mi of d.materials) {
                    const mat = src.materials[mi];
                    const key = mat && mat.textures && mat.textures._MainTex;
                    const tex = key && src.textures[key];
                    if (!tex || !tex.src) continue;
                    const art = { key: key, src: tex.src, material: mat };
                    if (/eftlogo/i.test(mat.name || "")) return art;
                    if (!found) found = art;
                }
            }
        }
        return found;
    }

    function makeCanvas(w, h) {
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w));
        c.height = Math.max(1, Math.round(h));
        return c;
    }

    function analyseLogo(img) {
        const W = img.naturalWidth;
        const H = img.naturalHeight;
        const source = makeCanvas(W, H);
        const sctx = source.getContext("2d", { willReadFrequently: true });
        sctx.drawImage(img, 0, 0);
        const px = sctx.getImageData(0, 0, W, H).data;
        // The solid lettering alone, without the dark shadow round it, to
        // spread into the gaps.
        const solid = makeCanvas(W, H);
        const solidData = sctx.getImageData(0, 0, W, H);
        for (let i = 3; i < solidData.data.length; i += 4) solidData.data[i] = solidData.data[i] >= 128 ? 255 : 0;
        solid.getContext("2d").putImageData(solidData, 0, 0);

        // Rows of lettering: the logo's lines, or its one block split where
        // the solid lettering thins out between ESCAPE FROM and TARKOV (the
        // soft shadow round the letters fills that gap, so it isn't counted).
        const cover = new Float32Array(H);
        for (let y = 0; y < H; y++) {
            let s = 0;
            for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] >= 128) s++;
            cover[y] = s / W;
        }
        const typicalOf = (band) => {
            const sorted = Array.from(cover.subarray(band[0], band[1])).sort((a, b) => a - b);
            return sorted[sorted.length >> 1];
        };
        // A line without its ragged ends (TARKOV's lower edge breaks up into
        // the skyline), so the fill is the lettering's body.
        const trim = (band) => {
            let [y0, y1] = band;
            const floor = typicalOf(band) * 0.35;
            while (y1 - y0 > 8 && cover[y0] < floor) y0++;
            while (y1 - y0 > 8 && cover[y1 - 1] < floor) y1--;
            return [y0, y1];
        };
        const runs = [];
        let start = -1;
        for (let y = 0; y <= H; y++) {
            const on = y < H && cover[y] > 0.04;
            if (on && start < 0) start = y;
            if (!on && start >= 0) {
                if (y - start > 8) runs.push([start, y]);
                start = -1;
            }
        }
        if (!runs.length) runs.push([0, H]);
        let date, time;
        if (runs.length >= 2) {
            date = runs[0];
            time = runs.slice(1).reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
        } else {
            const [y0, y1] = runs[0];
            const h = y1 - y0;
            const typical = typicalOf(runs[0]);
            let cut = -1;
            let low = Infinity;
            for (let y = y0 + Math.round(h * 0.12); y < y0 + Math.round(h * 0.45); y++) {
                if (cover[y] < low) {
                    low = cover[y];
                    cut = y;
                }
            }
            if (cut > 0 && low < typical * 0.6) {
                date = [y0, cut];
                time = [cut, y1];
            } else {
                // A logo without the ESCAPE FROM line (Miami): the date takes
                // the top of TARKOV.
                date = [y0, y0 + Math.round(h * 0.4)];
                time = [y0, y1];
            }
        }

        // A fill for one line: the lettering's colours, spread into the gaps
        // between the letters so the fill is solid.
        function fill(band) {
            const [y0, y1] = trim(band);
            const h = y1 - y0;
            let x0 = W;
            let x1 = 0;
            for (let x = 0; x < W; x++) {
                let s = 0;
                for (let y = y0; y < y1; y++) s += px[(y * W + x) * 4 + 3];
                if (s / (h * 255) > 0.03) {
                    x0 = Math.min(x0, x);
                    x1 = Math.max(x1, x + 1);
                }
            }
            if (x1 <= x0) {
                x0 = 0;
                x1 = W;
            }
            const w = x1 - x0;
            const out = makeCanvas(w, h);
            const o = out.getContext("2d");
            // Underneath, each row's colour where the lettering is solid.
            const rows = makeCanvas(1, h);
            const rctx = rows.getContext("2d");
            const rowData = rctx.createImageData(1, h);
            let last = null;
            const filled = [];
            for (let y = 0; y < h; y++) {
                let r = 0;
                let g = 0;
                let b = 0;
                let n = 0;
                for (let x = x0; x < x1; x++) {
                    const k = ((y0 + y) * W + x) * 4;
                    if (px[k + 3] < 128) continue;
                    r += px[k];
                    g += px[k + 1];
                    b += px[k + 2];
                    n++;
                }
                if (n) last = [r / n, g / n, b / n];
                filled[y] = n ? last : null;
            }
            let next = last || [128, 128, 128];
            for (let y = h - 1; y >= 0; y--) {
                if (filled[y]) next = filled[y];
                else filled[y] = next;
            }
            for (let y = 0; y < h; y++) rowData.data.set([filled[y][0], filled[y][1], filled[y][2], 255], y * 4);
            rctx.putImageData(rowData, 0, 0);
            o.drawImage(rows, 0, 0, w, h);
            // Then the lettering itself, blurred wide and narrow, keeping the
            // blur's colour but not its fade.
            for (const radius of [16, 4]) {
                const t = makeCanvas(w, h);
                const tctx = t.getContext("2d", { willReadFrequently: true });
                tctx.filter = `blur(${radius}px)`;
                tctx.drawImage(solid, x0, y0, w, h, 0, 0, w, h);
                const id = tctx.getImageData(0, 0, w, h);
                for (let i = 3; i < id.data.length; i += 4) id.data[i] = id.data[i] > 24 ? 255 : 0;
                tctx.putImageData(id, 0, 0);
                o.drawImage(t, 0, 0);
            }
            // And the solid lettering on top, as it is.
            const t = makeCanvas(w, h);
            const tctx = t.getContext("2d", { willReadFrequently: true });
            tctx.drawImage(source, x0, y0, w, h, 0, 0, w, h);
            const id = tctx.getImageData(0, 0, w, h);
            for (let i = 3; i < id.data.length; i += 4) {
                const a = Math.min(1, Math.max(0, (id.data[i] / 255 - 0.45) / 0.4));
                id.data[i] = Math.round(a * a * (3 - 2 * a) * 255);
            }
            tctx.putImageData(id, 0, 0);
            o.drawImage(t, 0, 0);
            return out;
        }

        // The faint edge round the lettering: a dark shadow on most logos, a
        // light glow on the Server Room's.
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let i = 0; i < px.length; i += 4) {
            const a = px[i + 3] / 255;
            if (a < 0.03 || a > 0.4) continue;
            r += px[i] * a;
            g += px[i + 1] * a;
            b += px[i + 2] * a;
            n += a;
        }
        const halo = n ? [r / n, g / n, b / n] : [0, 0, 0];
        const peak = Math.max(halo[0], halo[1], halo[2]);
        const glow = 0.2126 * halo[0] + 0.7152 * halo[1] + 0.0722 * halo[2] > 60 ? halo.map((v) => Math.round((v * 230) / peak)) : null;

        return { date: fill(date), time: fill(time), glow: glow };
    }

    // Wear for the lettering: fine specks and a few scratches, the same every
    // time so the clock doesn't shimmer as it ticks.
    function paintWear(ctx, x0, y0, w, h, scale) {
        let seed = 7919;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "destination-out";
        const specks = Math.round(((w * h) / (scale * scale)) * 0.004);
        for (let i = 0; i < specks; i++) {
            ctx.globalAlpha = 0.45 + rand() * 0.55;
            ctx.beginPath();
            ctx.arc(x0 + rand() * w, y0 + rand() * h, (0.35 + rand() * rand() * 1.4) * scale, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.lineWidth = 0.6 * scale;
        const scratches = Math.round(((w * h) / (scale * scale)) / 9000);
        for (let i = 0; i < scratches; i++) {
            const x = x0 + rand() * w;
            const y = y0 + rand() * h;
            const len = (8 + rand() * 30) * scale;
            const ang = (rand() - 0.5) * 1.2;
            ctx.globalAlpha = 0.5 + rand() * 0.4;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
            ctx.stroke();
        }
        ctx.restore();
    }

    function clockParts() {
        const parts = [];
        for (const id of ["current-date", "current-time"]) {
            const el = document.getElementById(id);
            if (!el || el.hidden) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            // Without the page's own slide (scene.js), which is off in a scene.
            const m = /translate3d\(([-\d.]+)px/.exec(el.style.transform || "");
            const dx = m ? parseFloat(m[1]) : 0;
            const style = getComputedStyle(el);
            let text = el.textContent.trim();
            if (style.textTransform === "uppercase") text = text.toUpperCase();
            parts.push({ id: id, el: el, style: style, text: text, left: r.left - dx, top: r.top, width: r.width, height: r.height });
        }
        return parts;
    }

    function clockStyleName() {
        const display = document.querySelector(".status-display");
        return display && display.classList.contains("style-classic") ? "classic" : "logo";
    }

    // Measuring the page's clock (its box and computed style) every frame
    // makes the browser redo its layout every frame, so it is measured again
    // only when the page changes (the time ticking over, a setting, a resize),
    // and once a second besides.
    let clockPartsCache = null;
    let clockPartsAt = 0;
    let clockPageChanged = true;
    new MutationObserver(() => (clockPageChanged = true)).observe(document.documentElement, {
        subtree: true,
        attributes: true,
        characterData: true,
        childList: true,
    });
    window.addEventListener("resize", () => (clockPageChanged = true));
    let clockInputs = null;

    function updateClockCard() {
        if (!current || !current.logoDepth) {
            clockCard.ready = false;
            return;
        }
        const now = performance.now();
        if (clockPageChanged || !clockPartsCache || now - clockPartsAt > 1000) {
            clockPartsCache = clockParts();
            clockPartsAt = now;
            clockPageChanged = false;
        }
        // Nothing has changed since the card was last made: keep it.
        const inputs = [clockPartsCache, current.id, clockCard.key, canvas.width, logoStyle()];
        if (clockCard.ready && clockInputs && inputs.every((v, i) => v === clockInputs[i])) return;
        clockInputs = null;
        clockCard.ready = false;
        const parts = clockPartsCache;
        if (!parts.length) return;
        let styleName = clockStyleName();
        const look = styleName === "logo" ? logoStyle() : null;
        if (styleName === "logo" && !look) {
            // Until the logo's look is ready (or if the scene has no logo
            // texture), the classic lettering stands in.
            if (current.logoArt && logoStyles[current.logoArt.key] && logoStyles[current.logoArt.key].status === "loading") return;
            styleName = "classic";
        }
        if (styleName === "classic") {
            const src = (/url\(["']?(.*?)["']?\)/.exec(parts[0].style.backgroundImage) || [])[1] || "";
            if (src && src !== clockCard.imageSrc) {
                clockCard.imageSrc = src;
                clockCard.image = new Image();
                clockCard.image.onload = () => (clockCard.key = "");
                clockCard.image.src = src;
            }
            if (src && !(clockCard.image && clockCard.image.complete && clockCard.image.naturalWidth)) return;
        }
        const dpr = canvas.width / Math.max(1, window.innerWidth);
        const key = [styleName, current.id, dpr.toFixed(3), window.innerWidth, window.innerHeight]
            .concat(parts.map((p) => [p.text, p.left.toFixed(1), p.top.toFixed(1), p.width.toFixed(1), p.style.fontSize, p.style.opacity, p.style.filter].join("|")))
            .join("#");
        if (key !== clockCard.key) {
            paintClockCard(parts, dpr, look);
            clockCard.key = key;
            clockCard.material = clockMaterial(styleName);
        }
        clockCard.ready = !!clockCard.tex;
        if (clockCard.ready) clockInputs = [clockPartsCache, current.id, clockCard.key, canvas.width, logoStyle()];
    }

    // The card's material: the logo's own (its shader, colour and lighting)
    // with the card as its texture, or plain unlit for the Classic style.
    function clockMaterial(styleName) {
        const logo = current.logoArt && current.logoArt.material;
        if (styleName === "logo" && logo) {
            return Object.assign({}, logo, { textures: { _MainTex: "clock" }, st: null, blend: "alpha" });
        }
        return { name: "clock", shader: "Unlit/Transparent", unlit: true, blend: "alpha", textures: { _MainTex: "clock" } };
    }

    function paintClockCard(parts, dpr, look) {
        const left = Math.min(...parts.map((p) => p.left)) - CLOCK_PAD;
        const top = Math.min(...parts.map((p) => p.top)) - CLOCK_PAD;
        const right = Math.max(...parts.map((p) => p.left + p.width)) + CLOCK_PAD;
        const bottom = Math.max(...parts.map((p) => p.top + p.height)) + CLOCK_PAD;
        const c = clockCard.canvas;
        const t = clockCard.scratch;
        c.width = t.width = Math.max(1, Math.ceil((right - left) * dpr));
        c.height = t.height = Math.max(1, Math.ceil((bottom - top) * dpr));
        const ctx = c.getContext("2d");
        const tctx = t.getContext("2d");
        ctx.clearRect(0, 0, c.width, c.height);
        const accent = (look && look.accent) || {};
        for (const p of parts) {
            const st = p.style;
            const size = parseFloat(st.fontSize) || 16;
            tctx.setTransform(1, 0, 0, 1, 0, 0);
            tctx.globalCompositeOperation = "source-over";
            tctx.globalAlpha = 1;
            tctx.clearRect(0, 0, t.width, t.height);
            tctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
            if ("letterSpacing" in tctx) tctx.letterSpacing = st.letterSpacing === "normal" ? "0px" : st.letterSpacing;
            tctx.textAlign = "left";
            tctx.textBaseline = "alphabetic";
            const mt = tctx.measureText(p.text);
            const asc = mt.fontBoundingBoxAscent || size * 0.8;
            const desc = mt.fontBoundingBoxDescent || size * 0.2;
            const baseline = p.top + (p.height - asc - desc) / 2 + asc;
            // Brush lettering leans forward about its baseline.
            const slant = accent.slant || 0;
            tctx.setTransform(dpr, 0, -slant * dpr, dpr, (-left + slant * baseline) * dpr, -top * dpr);
            tctx.fillStyle = "#fff";
            tctx.fillText(p.text, p.left, baseline);
            tctx.globalCompositeOperation = "source-in";
            if (look) {
                // The logo's line, stretched over the lettering's ink.
                const fillArt = p.id === "current-date" ? look.date : look.time;
                const x0 = p.left - (mt.actualBoundingBoxLeft || 0);
                const x1 = p.left + (mt.actualBoundingBoxRight || mt.width);
                const y0 = baseline - (mt.actualBoundingBoxAscent || asc);
                const y1 = baseline + (mt.actualBoundingBoxDescent || 0);
                tctx.drawImage(fillArt, x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
                tctx.globalCompositeOperation = "source-over";
                const reach = slant * (baseline - y0);
                paintWear(tctx, (x0 - left - 4) * dpr, (y0 - top - 4) * dpr, (x1 - x0 + reach + 8) * dpr, (y1 - y0 + 8) * dpr, dpr * (size / 110));
            } else {
                // The page's metal texture where the page puts it
                // (background-clip: text, at its own size and position).
                const img = clockCard.image;
                if (img && img.naturalWidth) {
                    const pos = st.backgroundPosition.split(/\s+/).map((v) => parseFloat(v) || 0);
                    tctx.drawImage(img, p.left + pos[0], p.top + (pos[1] || 0), img.naturalWidth, img.naturalHeight);
                }
            }
            // Onto the card with the page's opacity, and its shadow or the
            // logo's own edge.
            ctx.globalAlpha = parseFloat(st.opacity) || 1;
            let filter = st.filter && st.filter !== "none" ? st.filter : "none";
            if (look) {
                const k = dpr;
                const chain = [];
                if (accent.rim) {
                    const [ox, oy] = accent.rimOffset || [0.03, 0.03];
                    chain.push(`drop-shadow(${(ox * size * k).toFixed(1)}px ${(oy * size * k).toFixed(1)}px 0 rgb(${accent.rim.join(",")}))`);
                }
                if (look.glow) chain.push(`drop-shadow(0 0 ${(size * 0.07 * k).toFixed(1)}px rgba(${look.glow.join(",")}, 0.5))`);
                chain.push(`drop-shadow(0 ${(2 * k).toFixed(1)}px ${(size * 0.09 * k).toFixed(1)}px rgba(0, 0, 0, 0.6))`);
                chain.push(`drop-shadow(0 0 ${(2 * k).toFixed(1)}px rgba(0, 0, 0, 0.45))`);
                filter = chain.join(" ");
            }
            ctx.filter = filter;
            ctx.drawImage(t, 0, 0);
            ctx.filter = "none";
            ctx.globalAlpha = 1;
        }
        if (!clockCard.tex) clockCard.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, clockCard.tex);
        // Straight alpha, as the scene's own textures are kept.
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        clockCard.rect = [left, top, right, bottom];
    }

    // The card, at the logo's distance, covering the spot on screen the page
    // gives the clock (as the camera sees it before its slide), drawn with
    // the scene's own shader.
    function drawClock() {
        const f = clockFrame;
        if (!clockCard.ready || !f.viewProj || !clockCard.rect || !clockCard.material) return;
        const W = Math.max(1, window.innerWidth);
        const H = Math.max(1, window.innerHeight);
        const z = current.logoDepth;
        const c = current.camera;
        const corner = (x, y) => {
            const cx = ((x / W) * 2 - 1 - f.shift) * f.tanH * z;
            const cy = (1 - (y / H) * 2) * f.tanV * z;
            return [0, 1, 2].map((i) => c[i] * cx + c[4 + i] * cy + c[8 + i] * z + c[12 + i]);
        };
        const [l, t, r, b] = clockCard.rect;
        if (!clockCard.mesh) {
            clockCard.mesh = {
                position: gl.createBuffer(),
                normal: gl.createBuffer(),
                uv: buffer(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1])),
                index: buffer(new Uint16Array([0, 1, 2, 0, 2, 3]), gl.ELEMENT_ARRAY_BUFFER),
            };
        }
        const mesh = clockCard.mesh;
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.position);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...corner(l, t), ...corner(r, t), ...corner(r, b), ...corner(l, b)]), gl.DYNAMIC_DRAW);
        // As the logo is drawn: not a prop, so none of the props' own look.
        // The scene's lights fall on it as they fall on the logo, at the
        // logo's spot: the card is moved there for the light and back again
        // for the camera, wherever the page puts the clock.
        const corners = [corner(l, t), corner(r, b)];
        const at = [0, 1, 2].map((i) => (corners[0][i] + corners[1][i]) / 2);
        const to = current.logoCenter || at;
        const move = m4.identity();
        const back = m4.identity();
        for (let i = 0; i < 3; i++) {
            move[12 + i] = to[i] - at[i];
            back[12 + i] = at[i] - to[i];
        }
        gl.uniformMatrix4fv(U.uViewProj, false, m4.mul(f.viewProj, back));
        sceneViewProj.bound = null;
        gl.uniform3fv(U.uExposure, [1, 1, 1]);
        setAmbient(1);
        gl.uniformMatrix3fv(U.uGrade, false, IDENTITY3);
        gl.uniform1f(U.uSkinned, 0);
        gl.uniformMatrix4fv(U.uModel, false, move);
        bindAttrib(A.aPos, mesh.position, 3, gl.FLOAT, false);
        const normals = current.logoNormals;
        if (normals) {
            gl.bindBuffer(gl.ARRAY_BUFFER, mesh.normal);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(normals.flat()), gl.DYNAMIC_DRAW);
            bindAttrib(A.aNormal, mesh.normal, 3, gl.FLOAT, false);
        } else {
            bindAttrib(A.aNormal, null);
        }
        bindAttrib(A.aTangent, null);
        bindAttrib(A.aUV, mesh.uv, 2, gl.FLOAT, false);
        bindAttrib(A.aBoneIndex, null);
        bindAttrib(A.aBoneWeight, null);
        // Facing as the logo does, corner by corner (or the camera).
        if (!normals && A.aNormal >= 0) gl.vertexAttrib3f(A.aNormal, 0, 0, -1);
        if (A.aTangent >= 0) gl.vertexAttrib4f(A.aTangent, 1, 0, 0, 1);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index);
        setMaterial({ textures: { clock: clockCard.tex } }, clockCard.material, null);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        gl.enable(gl.CULL_FACE);
        f.drawn = true;
    }

    // Hide the page's clock text while the scene draws it, and show it again
    // when it doesn't (scene.js keeps the page's own slide off meanwhile).
    // Set on the elements themselves, so a stale stylesheet can't leave both
    // clocks showing; hidden, the text still lays the clock out.
    function showClockInScene(on) {
        if (!!window.SceneCamera.clockInScene === on) return;
        window.SceneCamera.clockInScene = on;
        for (const id of ["current-date", "current-time"]) {
            const el = document.getElementById(id);
            if (el) el.style.visibility = on ? "hidden" : "";
        }
        window.dispatchEvent(new Event("scenecamera:change"));
    }

    // ---- Wiring ---------------------------------------------------------------------

    let wantedKey = null;

    async function update() {
        const s = settings();
        const scene = s.scene || {};
        const id = scene.prop || null;
        const known = !!(id && window.MenuProps && window.MenuProps.scenes && window.MenuProps.scenes[id]);
        const propOnly = scene.type === "builtin";
        const drawProps = s.menuProps !== false;
        // A game background keeps its camera (and the video framing) with the
        // props switched off; the night skyline only needs it for the prop.
        const needed = known && (drawProps || !propOnly);
        canvas.style.display = needed ? "" : "none";
        if (!needed || s.paused) {
            running = false;
            if (!needed) {
                if (current) freeModel(current.id);
                current = null;
                publishLogo(null);
                showClockInScene(false);
                unmapVideo();
                showDomVideo(document.querySelector("#bg-layer video"), true);
                noiseClip(false);
            }
            return;
        }
        const key = id + "|" + (propOnly ? "prop" : "scene");
        wantedKey = key;
        if (!current || current.key !== key) {
            try {
                await loadSceneScript(id);
            } catch (e) {
                console.warn("props: could not load", id, e);
                return;
            }
            if (wantedKey !== key) return; // the background changed meanwhile
            setupScene(id, propOnly);
            current.key = key;
        }
        current.drawProps = drawProps;
        if (!running) {
            running = true;
            requestFrame();
        }
    }

    window.__props = {
        get current() {
            return current;
        },
        look: PROP_LOOK,
        backdrop: BACKDROP_LOOK,
        clock: clockCard,
        logoStyles: logoStyles,
        // Hold the animations at a time in seconds, or let them run (null).
        freeze(t) {
            frozen = t != null;
            if (frozen) clock = t;
        },
    };

    window.addEventListener("resize", resize);
    window.addEventListener("wallpaper:paused", update);
    window.addEventListener("wallpaper:properties", update);
    window.addEventListener("wallpaper:scene", update);
    document.addEventListener("DOMContentLoaded", function () {
        resize();
        update();
    });
})();
