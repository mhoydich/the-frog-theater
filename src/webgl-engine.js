// The Frog Theater — WebGL2 Painterly Living-Canvas Engine (7 Acts)
// Features: 2.5D soft-depth parallax, full-bleed heavily-blurred drifting side extensions,
// real-time river ripple FBO, Act II anatomical wolf-to-profile-frog SDF shadow morph,
// true Boids wingbeat flocking, breathing hill + stroke-by-stroke ink botanicals,
// cymatic moon rings + flow-field smoke, curl-noise starry breath + pond reflections,
// Act VII glowing penny + lit sailing origami paper boats, subtle painterly bloom, film grain,
// and sumi-e ink-bleed dissolve transitions.

class FrogWebGLEngine {
  constructor(canvas, assets, content, onError) {
    this.canvas = canvas;
    this.assets = assets;
    this.content = content;
    this.onError = onError || (() => {});

    this.gl = null;
    this.ready = false;
    this.paused = false;
    this.reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.isMobile = window.innerWidth < 820 || ("ontouchstart" in window && navigator.maxTouchPoints > 0 && window.innerWidth < 1024);

    this.dpr = 1;
    this.width = 1;
    this.height = 1;
    this.resScale = this.isMobile ? 0.82 : 1.0;

    // Scene state (0..6, -1 = foyer)
    this.actIndex = -1;
    this.prevActIndex = -1;
    this.time = 0;
    this.lastFrameTime = 0;
    this.avgDt = 1 / 60;

    // Dissolve transition
    this.dissolve = 1.0;
    this.dissolveActive = false;
    this.dissolveStart = 0;
    this.dissolveDuration = 0.92;

    // Framing
    this.storyOpen = true;
    this.layoutShift = 0;
    this.layoutShiftTarget = 0;
    this.paintRect = { x0: 0, y0: 0, w: 1, h: 1 };

    // Parallax
    this.parallaxTarget = { x: 0, y: 0 };
    this.parallax = { x: 0, y: 0 };

    // Act 1: River
    this.riverListen = 0;
    this.riverListenTarget = 0;
    this.riverHoldPos = { u: 0.66, v: 0.77 };
    this.riverDropTimer = 0;
    this.rippleIdx = 0;
    this.pendingDrops = [];

    // Act 2: Door & Lantern
    this.lantern = { u: 0.553, v: 0.595 };
    this.lanternTarget = { u: 0.553, v: 0.595 };
    this.doorMorph = 0.08; // 0 = wolf, 1 = seated profile frog

    // Act 3: Birds (Boids)
    this.boids = [];
    this.birdsBurst = 0;
    this.maxBoids = this.isMobile ? 42 : 76;

    // Act 4: Hill
    this.hillHold = 0;
    this.hillHoldTarget = 0;
    this.hillBreathPhase = 0;
    this.plants = [];
    this.plantsDirty = true;
    this.pollen = [];

    // Act 5: Moons
    this.moonGlow = [0, 0, 0, 0, 0];
    this.smokeRibbons = [];

    // Act 6: Breath
    this.breathActive = true;
    this.breathCycleTime = 0;
    this.breathVal = 0;
    this.exhaleEnergy = 0;
    this.breathParticles = [];
    this.fireflies = [];
    this.moths = [];

    // Act 7: The Penny & lit sailing paper boats
    this.pennyPos = { u: 0.343, v: 0.668 };
    this.pennyVisible = 1.0;
    this.pennyGlow = 1.0;
    this.paperBoats = []; // persists while room is open!

    this._initGL();
  }

  _initGL() {
    const gl = this.canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance"
    });
    if (!gl) {
      this.onError("WebGL2 unavailable");
      return;
    }
    this.gl = gl;

    this.quadVao = gl.createVertexArray();
    gl.bindVertexArray(this.quadVao);
    const qBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this._compilePrograms();

    const nPaint = this.assets.paintings.length;
    this.paintTextures = new Array(nPaint).fill(null);
    this.maskTextures = new Array(nPaint).fill(null);
    this.blurTextures = new Array(nPaint).fill(null);
    this._loadTextures();
    this.facesTex = this._createRiverFacesTexture();
    this._initHillPlants();
    this._initBoids();
    this._initSmokeRibbons();
    this._initBreathWorld();
    this._initDynamicBuffers();
    this._initRippleFBOs();

    this.resize();
    this.ready = true;
  }

  _compileShader(type, src) {
    const gl = this.gl;
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error("Shader error:", gl.getShaderInfoLog(s), "\n", src);
      gl.deleteShader(s);
      return null;
    }
    return s;
  }

  _createProgram(vsSrc, fsSrc) {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error("Program link error:", gl.getProgramInfoLog(p));
      return null;
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return p;
  }

  _compilePrograms() {
    const FULL_VS = `#version 300 es
    layout(location=0) in vec2 aPos;
    out vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }`;

    const RIPPLE_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    out vec4 fragColor;
    uniform sampler2D uPrev;
    uniform vec2 uTexel;
    uniform vec3 uDrop;
    uniform float uTime;
    uniform float uClear;
    void main() {
      if (uClear > 0.5) {
        fragColor = vec4(0.5, 0.5, 0.0, 1.0);
        return;
      }
      vec2 cur = texture(uPrev, vUv).rg;
      float h = cur.r - 0.5;
      float hPrev = cur.g - 0.5;

      float hL = texture(uPrev, vUv - vec2(uTexel.x, 0.0)).r - 0.5;
      float hR = texture(uPrev, vUv + vec2(uTexel.x, 0.0)).r - 0.5;
      float hD = texture(uPrev, vUv - vec2(0.0, uTexel.y)).r - 0.5;
      float hU = texture(uPrev, vUv + vec2(0.0, uTexel.y)).r - 0.5;

      float nextH = ((hL + hR + hD + hU) * 0.5 - hPrev) * 0.986;
      float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
      nextH *= smoothstep(0.0, 0.08, edge);

      if (uDrop.z > 0.001) {
        float d = length(vUv - uDrop.xy);
        nextH += uDrop.z * exp(-d * d * 420.0);
      }

      nextH = clamp(nextH, -0.48, 0.48);
      fragColor = vec4(nextH + 0.5, h + 0.5, 0.0, 1.0);
    }`;

    const STAGE_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    out vec4 fragColor;

    uniform sampler2D uPaint;
    uniform sampler2D uMask;
    uniform sampler2D uRipple;
    uniform sampler2D uFaces;
    uniform sampler2D uPlants;
    uniform sampler2D uDoorClean;
    uniform sampler2D uBlur;
    uniform sampler2D uShadowSdf;

    uniform int uAct;
    uniform float uTime;
    uniform vec2 uRes;
    uniform vec4 uPaintRect; // x0, y0, w, h in screen UV (y=0 bottom, y=1 top)
    uniform vec2 uParallax;
    uniform float uReduced;

    uniform float uListen;      // Act 1
    uniform vec2 uLantern;      // Act 2
    uniform float uMorph;       // Act 2 (0=wolf, 1=seated profile frog)
    uniform float uBurst;       // Act 3
    uniform float uHillHold;    // Act 4
    uniform float uHillBreath;  // Act 4
    uniform float uMoonGlow[5]; // Act 5
    uniform float uBreathVal;   // Act 6
    uniform float uExhale;      // Act 6
    uniform vec2 uPennyPos;     // Act 7
    uniform float uPennyVis;    // Act 7

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = rot * p * 2.03 + vec2(1.7, 9.2);
        a *= 0.5;
      }
      return v;
    }

    vec2 parallaxUV(vec2 uv) {
      if (uReduced > 0.5) return uv;
      vec2 base = (uv - 0.5) * 0.964 + 0.5;
      float d0 = texture(uMask, base).r;
      vec2 p1 = base - uParallax * (d0 - 0.42) * 0.55;
      float d1 = texture(uMask, clamp(p1, 0.002, 0.998)).r;
      vec2 p2 = base - uParallax * (d1 - 0.42);
      return clamp(p2, 0.002, 0.998);
    }

    // Dim, heavily blurred, slowly drifting full-bleed extension of the same painting (no black panels!)
    vec3 sampleFullBleedBackdrop(vec2 screenUv) {
      vec2 drift = (uReduced > 0.5) ? vec2(0.0) :
        vec2(sin(uTime * 0.09) * 0.042, cos(uTime * 0.07) * 0.028);

      // Gentle cover-zoom mapping into the heavily blurred painting texture
      vec2 bUv = vec2(screenUv.x, 1.0 - screenUv.y);
      bUv = (bUv - 0.5) * 0.86 + 0.5 + drift - uParallax * 0.5;
      bUv = clamp(bUv, vec2(0.01), vec2(0.99));

      // Multi-tap extra silky atmospheric diffusion
      vec3 c = texture(uBlur, bUv).rgb * 0.44;
      c += texture(uBlur, clamp(bUv + vec2(0.04, 0.02), 0.01, 0.99)).rgb * 0.14;
      c += texture(uBlur, clamp(bUv - vec2(0.04, 0.02), 0.01, 0.99)).rgb * 0.14;
      c += texture(uBlur, clamp(bUv + vec2(0.02, -0.04), 0.01, 0.99)).rgb * 0.14;
      c += texture(uBlur, clamp(bUv - vec2(0.02, -0.04), 0.01, 0.99)).rgb * 0.14;

      // Subtle atmospheric dimness + gentle edge falloff so the foreground painting breathes into full-bleed space
      vec2 vc = screenUv - 0.5;
      float outerFall = clamp(1.0 - dot(vc, vc) * 0.65, 0.42, 1.0);
      return c * 0.46 * outerFall;
    }

    void main() {
      vec2 pUv = vec2(
        (vUv.x - uPaintRect.x) / uPaintRect.z,
        1.0 - (vUv.y - uPaintRect.y) / uPaintRect.w
      );

      // Wide, velvety soft feather edge so painting melts organically into the blurred drifting full-bleed sides
      float featherX = 0.055;
      float featherY = 0.022;
      float inX = smoothstep(-featherX * 0.35, featherX, pUv.x) * smoothstep(1.0 + featherX * 0.35, 1.0 - featherX, pUv.x);
      float inY = smoothstep(-featherY * 0.35, featherY, pUv.y) * smoothstep(1.0 + featherY * 0.35, 1.0 - featherY, pUv.y);
      float inFrame = inX * inY;

      vec3 wingCol = sampleFullBleedBackdrop(vUv);
      if (inFrame < 0.001) {
        fragColor = vec4(wingCol, 1.0);
        return;
      }

      vec2 uv = parallaxUV(clamp(pUv, 0.0, 1.0));
      vec3 mask = texture(uMask, uv).rgb;
      vec3 col = texture(uPaint, uv).rgb;

      // ================= ACT 1: THE FERRYMAN (RIVER) =================
      if (uAct == 0) {
        float waterMask = mask.g;
        float boatMask = mask.b;

        if (uReduced < 0.5) {
          float bobY = sin(uTime * 0.95) * 0.0038 + sin(uTime * 1.62 + 1.1) * 0.0014;
          float pitch = sin(uTime * 0.72 + 0.4) * 0.018;
          vec2 pivot = vec2(0.712, 0.652);
          vec2 dBoat = uv - pivot;
          float cp = cos(pitch), sp = sin(pitch);
          vec2 rotBoat = mat2(cp, -sp, sp, cp) * dBoat + pivot + vec2(0.0, bobY);
          float bMaskShifted = texture(uMask, clamp(rotBoat, 0.002, 0.998)).b;
          if (bMaskShifted > 0.04 || boatMask > 0.04) {
            vec3 mistBg = texture(uPaint, vec2(uv.x, clamp(uv.y - 0.055, 0.05, 0.64))).rgb;
            vec3 boatCol = texture(uPaint, clamp(rotBoat, 0.002, 0.998)).rgb;
            col = mix(col, mistBg, boatMask * 0.85);
            col = mix(col, boatCol, bMaskShifted);
          }
        }

        if (waterMask > 0.02 && uReduced < 0.5) {
          vec2 wUv = vec2(uv.x, clamp((uv.y - 0.66) / 0.34, 0.0, 1.0));
          vec2 eps = vec2(1.0 / 128.0);
          float hL = texture(uRipple, wUv - vec2(eps.x, 0.0)).r;
          float hR = texture(uRipple, wUv + vec2(eps.x, 0.0)).r;
          float hD = texture(uRipple, wUv - vec2(0.0, eps.y)).r;
          float hU = texture(uRipple, wUv + vec2(0.0, eps.y)).r;
          vec2 grad = vec2(hR - hL, hU - hD);

          float drift = sin(uv.y * 145.0 - uTime * 1.4 + noise(uv * 16.0) * 3.0) * 0.0011;
          vec2 refrUv = clamp(uv + grad * (0.048 + uListen * 0.036) * waterMask + vec2(drift * waterMask, 0.0), 0.002, 0.998);
          vec3 refrCol = texture(uPaint, refrUv).rgb;
          col = mix(col, refrCol, waterMask);

          float crest = clamp(dot(grad, vec2(0.55, -0.82)) * 4.2, -0.10, 0.20);
          col += vec3(0.95, 0.90, 0.82) * crest * waterMask * 0.28;

          float sunCol = exp(-pow((uv.x - 0.76) / 0.075, 2.0)) * smoothstep(0.665, 0.73, uv.y);
          float glintNoise = noise(vec2(uv.x * 46.0 + grad.x * 18.0, uv.y * 84.0 - uTime * 1.35));
          float glint = smoothstep(0.66, 0.93, glintNoise + abs(grad.y) * 4.5) * sunCol * waterMask;
          col += vec3(0.98, 0.64, 0.40) * glint * (0.34 + uListen * 0.18);

          float rippleEnergy = clamp(length(grad) * 14.0, 0.0, 1.0);
          float faceVis = uListen * waterMask * (0.42 + 0.58 * smoothstep(0.02, 0.42, rippleEnergy));
          if (faceVis > 0.01) {
            vec2 faceUv = vec2((uv.x - 0.36) / 0.62, (uv.y - 0.67) / 0.31);
            faceUv += grad * 0.08 + vec2(sin(uTime * 0.45 + uv.y * 8.0) * 0.010, 0.0);
            if (faceUv.x > 0.0 && faceUv.x < 1.0 && faceUv.y > 0.0 && faceUv.y < 1.0) {
              vec4 faceSample = texture(uFaces, faceUv);
              float edgeSoft = smoothstep(0.0, 0.14, faceUv.x) * smoothstep(1.0, 0.86, faceUv.x) *
                               smoothstep(0.0, 0.14, faceUv.y) * smoothstep(1.0, 0.86, faceUv.y);
              float inkAlpha = faceSample.a * faceVis * edgeSoft * 0.66;
              vec3 reflectionTint = mix(col * 0.58, vec3(0.94, 0.91, 0.85), faceSample.r);
              col = mix(col, reflectionTint, inkAlpha);
            }
          }
        } else if (waterMask > 0.02 && uListen > 0.01) {
          vec2 faceUv = vec2((uv.x - 0.36) / 0.62, (uv.y - 0.67) / 0.31);
          if (faceUv.x > 0.0 && faceUv.x < 1.0 && faceUv.y > 0.0 && faceUv.y < 1.0) {
            vec4 faceSample = texture(uFaces, faceUv);
            float inkAlpha = faceSample.a * uListen * waterMask * 0.54;
            vec3 reflectionTint = mix(col * 0.62, vec3(0.93, 0.90, 0.84), faceSample.r);
            col = mix(col, reflectionTint, inkAlpha);
          }
        }

        if (uReduced < 0.5) {
          float mistBand = exp(-pow((uv.y - 0.56) / 0.22, 2.0));
          float m1 = fbm(vec2(uv.x * 2.6 - uTime * 0.022, uv.y * 3.8));
          float m2 = fbm(vec2(uv.x * 4.4 + uTime * 0.014, uv.y * 5.2 + 3.1));
          float mist = smoothstep(0.38, 0.82, m1 * 0.65 + m2 * 0.35) * mistBand * (1.0 - mask.r * 0.65);
          col = mix(col, vec3(0.89, 0.88, 0.84), mist * 0.20);
        }
      }

      // ================= ACT 2: THE DOOR (LANTERN & BLURRED WOLF / SVG FROG MASK CROSS-FADE) =================
      else if (uAct == 1) {
        float wallMask = mask.g;
        float wetMask = mask.b;
        float morph = clamp(uMorph, 0.0, 1.0);
        float easeM = morph * morph * (3.0 - 2.0 * morph);

        float flk = (uReduced > 0.5) ? 1.0 :
          (0.93 + 0.05 * sin(uTime * 6.4) + 0.03 * sin(uTime * 12.7 + 1.4) + 0.025 * noise(vec2(uTime * 4.8, 2.3)));

        if (wallMask > 0.01) {
          float breath = (uReduced > 0.5) ? 0.0 : (sin(uTime * 1.18) * 0.5 + 0.5);

          // Gentle lantern-driven cast drift + organic breathing localized around chest/belly (no point morphing)
          vec2 wolfShift = vec2((0.56 - uLantern.x) * 0.028, (0.60 - uLantern.y) * 0.016);
          vec2 frogShift = vec2((0.76 - uLantern.x) * 0.024, (0.62 - uLantern.y) * 0.014);

          vec2 uvWolf = uv - wolfShift;
          vec2 dBW = uvWolf - vec2(0.72, 0.46);
          float bMaskW = exp(-dot(dBW, dBW) * 26.0);
          vec2 uvWolfBreath = clamp(uvWolf - dBW * (breath * 0.026 * bMaskW), 0.002, 0.998);

          vec2 uvFrog = uv - frogShift;
          vec2 dBF = uvFrog - vec2(0.74, 0.52);
          float bMaskF = exp(-dot(dBF, dBF) * 24.0);
          vec2 uvFrogBreath = clamp(uvFrog - dBF * (breath * 0.032 * bMaskF), 0.002, 0.998);

          // Wolf wall layer: authentic painted wolf shadow on damp stone with gentle breathing
          vec3 wolfWall = texture(uPaint, uvWolfBreath).rgb;

          // Frog wall layer: clean mossy stone wall darkened by blurred flipped SVG frog mask (G)
          // with its folded leg rendered as one slightly lighter curve (B)
          vec3 cleanWall = texture(uDoorClean, uv).rgb;
          vec2 frogGB = texture(uShadowSdf, uvFrogBreath).gb;
          float mistDrift = (uReduced > 0.5) ? 0.0 : (fbm(uvFrog * 9.5 + vec2(0.0, -uTime * 0.045)) - 0.5) * 0.06;
          float frogSoft = clamp(frogGB.x + mistDrift * smoothstep(0.05, 0.65, frogGB.x) * (1.0 - smoothstep(0.65, 0.95, frogGB.x)), 0.0, 1.0);
          float frogMask = max(0.0, frogSoft - frogGB.y * 0.36);

          float mistLow = smoothstep(0.56, 0.84, uv.y);
          vec3 shadowInk = mix(vec3(0.046, 0.066, 0.058), vec3(0.11, 0.145, 0.125), mistLow * 0.65);
          float frogAlpha = frogMask * (0.80 * (1.0 - 0.22 * mistLow));
          vec3 frogWall = mix(cleanWall, shadowInk, frogAlpha);

          // Pure cross-fade between the two soft/blurred shadow masks on the mossy wall
          vec3 morphedWall = mix(wolfWall, frogWall, easeM);
          col = mix(col, morphedWall, wallMask);

          // Subtle emerald wolf eye glint only when wolf dominates
          float eyeDist = length((uvWolfBreath - vec2(0.576, 0.244)) * vec2(0.8, 1.0));
          float eyeGlow = exp(-eyeDist * eyeDist * 22000.0) * (1.0 - smoothstep(0.10, 0.40, morph)) * wallMask;
          col += vec3(0.55, 0.86, 0.62) * eyeGlow * (0.45 + 0.22 * sin(uTime * 1.8));
        }

        // Dynamic lantern warm illumination & volumetric fog
        vec2 dL = (uv - uLantern) * vec2(0.8, 1.0);
        float distL = length(dL);
        float warmLight = exp(-distL * 2.9) * flk;
        float coreLight = exp(-distL * 14.0) * flk;

        col *= (0.78 + 0.42 * warmLight);
        col += vec3(0.95, 0.64, 0.28) * warmLight * 0.18;

        if (uReduced < 0.5) {
          float ang = atan(dL.y, dL.x);
          float rays = 0.5 + 0.5 * sin(ang * 7.0 + fbm(vec2(ang * 2.0, uTime * 0.12)) * 3.0);
          float fogCloud = fbm(vec2(uv.x * 3.2 - uTime * 0.04, uv.y * 3.8 + uTime * 0.015));
          float volFog = exp(-distL * 2.5) * (0.45 + 0.55 * rays) * smoothstep(0.30, 0.84, fogCloud) * flk;
          col += vec3(0.88, 0.68, 0.38) * volFog * 0.16;

          float lowMist = smoothstep(0.68, 0.86, uv.y) * smoothstep(0.95, 0.80, uv.y);
          float mNoise = fbm(vec2(uv.x * 4.5 + uTime * 0.055, uv.y * 5.0));
          col = mix(col, vec3(0.45, 0.54, 0.46) * (0.75 + 0.42 * warmLight), lowMist * mNoise * 0.22);
        }

        if (wetMask > 0.05) {
          float microStone = noise(uv * vec2(58.0, 92.0)) * noise(uv * vec2(26.0, 38.0));
          float wetSpec = smoothstep(0.24, 0.58, microStone) * exp(-distL * 2.5) * wetMask * flk;
          col += vec3(1.0, 0.72, 0.34) * wetSpec * 0.54;
        }

        col += vec3(1.0, 0.80, 0.46) * coreLight * 0.58;
        col += vec3(1.0, 0.94, 0.76) * exp(-distL * distL * 4200.0) * flk * 0.65;
      }

      // ================= ACT 3: THE BIRDS =================
      else if (uAct == 2) {
        vec2 hands = vec2(0.495, 0.448);
        vec2 dH = (uv - hands) * vec2(0.8, 1.0);
        float distH = length(dH);
        float ang = atan(dH.y, dH.x);

        float upward = smoothstep(0.22, -0.32, dH.y / (distH + 0.001));
        float fineRays = pow(0.5 + 0.5 * sin(ang * 24.0 + uTime * 0.12 * (1.0 - uReduced)), 6.0) * 0.65 +
                         pow(0.5 + 0.5 * sin(ang * 41.0 - uTime * 0.18 * (1.0 - uReduced)), 7.0) * 0.35;
        float rayEnv = exp(-distH * 2.7) * upward * (0.12 + uBurst * 0.32);
        col += vec3(0.95, 0.80, 0.48) * fineRays * rayEnv * (1.0 - mask.g * 0.85);

        float orbPulse = 1.0 + (uReduced > 0.5 ? 0.0 : 0.06 * sin(uTime * 1.9)) + uBurst * 0.42;
        col += vec3(1.0, 0.90, 0.66) * exp(-distH * distH * 360.0) * 0.16 * orbPulse;

        if (uv.y > 0.91 && uReduced < 0.5) {
          float w = sin(uv.y * 160.0 + uTime * 1.6) * 0.0015;
          col = mix(col, texture(uPaint, clamp(uv + vec2(w, 0.0), 0.002, 0.998)).rgb, smoothstep(0.91, 0.95, uv.y));
        }
      }

      // ================= ACT 4: THE HILL =================
      else if (uAct == 3) {
        float hillMask = mask.g;
        float breathAmp = (uReduced > 0.5) ? 0.0 : (0.0045 + uHillHold * 0.0095);
        float rise = uHillBreath * breathAmp * hillMask;

        vec2 hillUv = clamp(uv + vec2(0.0, rise), 0.002, 0.998);
        col = texture(uPaint, hillUv).rgb;

        vec2 plantUv = clamp(uv + vec2(sin(uTime * 0.9 + uv.y * 4.0) * 0.0020 * (1.0 - uv.y) * (1.0 - uReduced), rise * 1.06), 0.0, 1.0);
        vec4 plantSample = texture(uPlants, plantUv);
        col = mix(col, plantSample.rgb, plantSample.a);

        if (uReduced < 0.5) {
          float lowMist = smoothstep(0.70, 0.97, uv.y);
          float mDrift = fbm(vec2(uv.x * 3.0 - uTime * 0.025, uv.y * 4.0));
          col = mix(col, vec3(0.89, 0.90, 0.85), lowMist * smoothstep(0.45, 0.85, mDrift) * 0.16);
        }
      }

      // ================= ACT 5: THE FIVE MOONS =================
      else if (uAct == 4) {
        vec2 moons[5];
        moons[0] = vec2(0.236, 0.285);
        moons[1] = vec2(0.300, 0.154);
        moons[2] = vec2(0.500, 0.088);
        moons[3] = vec2(0.700, 0.154);
        moons[4] = vec2(0.762, 0.286);

        float modes[5];
        modes[0] = 3.0; modes[1] = 4.0; modes[2] = 5.0; modes[3] = 6.0; modes[4] = 7.0;

        float totalEnergy = 0.0;
        vec2 haloCenter = vec2(0.500, 0.282);
        vec2 dHalo = (uv - haloCenter) * vec2(0.8, 1.0);
        float rHalo = length(dHalo);
        float aHalo = atan(dHalo.y, dHalo.x);

        vec3 goldInk = vec3(0.95, 0.81, 0.50);
        vec3 ivoryBloom = vec3(1.0, 0.93, 0.76);

        for (int i = 0; i < 5; i++) {
          float g = uMoonGlow[i];
          totalEnergy += g;
          if (g > 0.004) {
            vec2 dm = (uv - moons[i]) * vec2(0.8, 1.0);
            float rm = length(dm);
            float am = atan(dm.y, dm.x);

            col += ivoryBloom * exp(-rm * rm * 280.0) * g * 0.52;

            float m = modes[i];
            float vib = (uReduced > 0.5) ? 0.0 : sin(uTime * (4.2 + float(i) * 1.15));
            for (int k = 0; k < 2; k++) {
              float baseR = 0.036 + float(k) * 0.024 + (1.0 - g) * 0.016;
              float cymR = baseR + 0.0042 * g * cos(m * am + float(k) * 1.2) * vib;
              float ring = exp(-pow((rm - cymR) / 0.0018, 2.0)) * g * (k == 0 ? 0.82 : 0.42);
              col += goldInk * ring;
            }

            float orbR = 0.118 + float(i) * 0.022;
            float orbCym = orbR + 0.0036 * g * cos(m * aHalo - uTime * 0.6 * (1.0 - uReduced)) * vib;
            float orbRing = exp(-pow((rHalo - orbCym) / 0.0016, 2.0)) * g * 0.46;
            col += goldInk * orbRing;
          }
        }

        col += goldInk * exp(-pow(rHalo - 0.095, 2.0) * 180.0) * (0.04 + min(0.24, totalEnergy * 0.12));
      }

      // ================= ACT 6: THE BREATH =================
      else if (uAct == 5) {
        float pondMask = mask.g;

        vec2 chest = vec2(0.49, 0.66);
        float dChest = length((uv - chest) * vec2(0.8, 1.0));
        col += vec3(0.84, 0.92, 0.76) * exp(-dChest * 8.5) * (0.04 + uBreathVal * 0.10);

        vec2 mouth = vec2(0.535, 0.495);
        float dMouth = length((uv - mouth) * vec2(0.8, 1.0));
        float plumeBoost = exp(-dMouth * 3.4) * smoothstep(0.54, 0.08, uv.y) * uExhale;
        col += vec3(0.92, 0.90, 0.72) * plumeBoost * 0.18;

        if (pondMask > 0.04 && uReduced < 0.5) {
          float w = sin(uv.y * 120.0 - uTime * 1.15 + noise(uv * 14.0) * 2.5) * 0.0018 * pondMask;
          vec3 pondCol = texture(uPaint, clamp(uv + vec2(w, 0.0), 0.002, 0.998)).rgb;
          col = mix(col, pondCol, pondMask * 0.85);
        }
      }

      // ================= ACT 7: THE PENNY =================
      else if (uAct == 6) {
        float waterMask = mask.g;
        float boatMask = mask.b;

        // Gentle bobbing of the dark ferryman boat
        if (uReduced < 0.5) {
          float bobY = sin(uTime * 0.85) * 0.0032;
          vec2 bUv = clamp(uv + vec2(0.0, bobY), 0.002, 0.998);
          float bM = texture(uMask, bUv).b;
          if (bM > 0.05) {
            col = mix(col, texture(uPaint, bUv).rgb, bM * 0.75);
          }
        }

        // Calm shimmering dusk river surface
        if (waterMask > 0.04 && uReduced < 0.5) {
          float w = sin(uv.y * 140.0 - uTime * 1.1 + noise(uv * 16.0) * 2.6) * 0.0016 * waterMask;
          col = mix(col, texture(uPaint, clamp(uv + vec2(w, 0.0), 0.002, 0.998)).rgb, waterMask * 0.88);
        }

        // Drifting river mist
        if (uReduced < 0.5) {
          float mistBand = exp(-pow((uv.y - 0.58) / 0.24, 2.0));
          float m1 = fbm(vec2(uv.x * 3.4 - uTime * 0.020, uv.y * 2.8));
          col = mix(col, vec3(0.76, 0.75, 0.70), smoothstep(0.42, 0.84, m1) * mistBand * 0.16);
        }

        // Glowing copper penny aura at live draggable uPennyPos
        if (uPennyVis > 0.02) {
          vec2 dp = (uv - uPennyPos) * vec2(1.786, 1.0);
          float dPenny = length(dp);
          float pulse = 0.88 + 0.12 * sin(uTime * 2.8 * (1.0 - uReduced));
          col += vec3(1.0, 0.62, 0.30) * exp(-dPenny * 18.0) * 0.45 * uPennyVis * pulse;
          col += vec3(1.0, 0.86, 0.56) * exp(-dPenny * dPenny * 3200.0) * 0.75 * uPennyVis * pulse;
        }
      }

      // ================= ACT 8 (ENCORE): AFTER CLOSING =================
      else if (uAct == 7) {
        float waterMask = mask.g;
        float boatMask = mask.b * smoothstep(0.78, 0.70, uv.y);

        // Gentle bobbing of the moored wooden skiff
        if (boatMask > 0.04 && uReduced < 0.5) {
          float bobY = sin(uTime * 0.78) * 0.0028;
          vec2 bUv = clamp(uv + vec2(0.0, bobY), 0.002, 0.998);
          col = mix(col, texture(uPaint, bUv).rgb, boatMask * 0.72);
        }

        // Calm glassy dawn pond ripples
        if (waterMask > 0.04 && uReduced < 0.5) {
          float w = sin(uv.y * 125.0 - uTime * 0.92 + noise(uv * 15.0) * 2.4) * 0.0015 * waterMask;
          col = mix(col, texture(uPaint, clamp(uv + vec2(w, 0.0), 0.002, 0.998)).rgb, waterMask * 0.85);
        }

        // Warm breathing glow of the brass lantern resting on the wet foreground stone
        float flk = (uReduced > 0.5) ? 1.0 :
          (0.92 + 0.05 * sin(uTime * 5.2) + 0.03 * sin(uTime * 10.9 + 0.8));
        vec2 dLan = (uv - vec2(0.395, 0.835)) * vec2(0.8, 1.0);
        float distLan = length(dLan);
        col += vec3(1.0, 0.74, 0.36) * exp(-distLan * 7.5) * 0.24 * flk;
        col += vec3(1.0, 0.90, 0.62) * exp(-distLan * distLan * 1600.0) * 0.36 * flk;

        // Soft reflected lantern shimmer on the water directly beneath
        vec2 dRef = (uv - vec2(0.41, 0.935)) * vec2(0.8, 1.0);
        col += vec3(0.98, 0.76, 0.42) * exp(-length(dRef) * 10.0) * 0.14 * flk * waterMask;

        // Pale fading crescent moon halo
        vec2 dMoon = (uv - vec2(0.692, 0.142)) * vec2(0.8, 1.0);
        col += vec3(0.96, 0.94, 0.86) * exp(-length(dMoon) * 14.0) * 0.14;

        // Soft sage dawn mist drifting over the distant reeds
        if (uReduced < 0.5) {
          float mistBand = exp(-pow((uv.y - 0.41) / 0.16, 2.0));
          float m1 = fbm(vec2(uv.x * 3.1 - uTime * 0.018, uv.y * 3.6));
          col = mix(col, vec3(0.82, 0.84, 0.80), smoothstep(0.42, 0.84, m1) * mistBand * 0.18);
        }
      }

      vec3 finalCol = mix(wingCol, col, inFrame);
      fragColor = vec4(finalCol, 1.0);
    }`;

    const BIRD_VS = `#version 300 es
    layout(location=0) in vec2 aPos;
    layout(location=1) in vec4 aColor;
    out vec4 vColor;
    void main() {
      vColor = aColor;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }`;

    const BIRD_FS = `#version 300 es
    precision highp float;
    in vec4 vColor;
    out vec4 fragColor;
    void main() {
      fragColor = vColor;
    }`;

    const PARTICLE_VS = `#version 300 es
    layout(location=0) in vec2 aPos;
    layout(location=1) in float aSize;
    layout(location=2) in vec4 aColor;
    layout(location=3) in float aKind;
    out vec4 vColor;
    out float vKind;
    void main() {
      vColor = aColor;
      vKind = aKind;
      gl_Position = vec4(aPos, 0.0, 1.0);
      gl_PointSize = aSize;
    }`;

    const PARTICLE_FS = `#version 300 es
    precision highp float;
    in vec4 vColor;
    in float vKind;
    out vec4 fragColor;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      float a = 0.0;
      if (vKind < 0.5) {
        a = pow(1.0 - r, 2.0);
      } else if (vKind < 1.5) {
        float core = exp(-r * r * 12.0);
        float cross = exp(-abs(p.x) * 12.0 - abs(p.y) * 2.5) + exp(-abs(p.y) * 12.0 - abs(p.x) * 2.5);
        a = clamp(core + cross * 0.65, 0.0, 1.0) * (1.0 - smoothstep(0.7, 1.0, r));
      } else if (vKind < 2.5) {
        a = exp(-r * r * 5.0);
      } else {
        float wL = length((p - vec2(-0.34, -0.04)) * vec2(1.4, 1.1));
        float wR = length((p - vec2( 0.34, -0.04)) * vec2(1.4, 1.1));
        float wing = smoothstep(0.64, 0.24, min(wL, wR));
        float body = smoothstep(0.22, 0.08, length(p * vec2(2.8, 1.2)));
        a = max(wing * 0.88, body);
      }
      fragColor = vec4(vColor.rgb, vColor.a * a);
    }`;

    const BLOOM_EXTRACT_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    out vec4 fragColor;
    uniform sampler2D uScene;
    void main() {
      vec3 c = texture(uScene, vUv).rgb;
      float luma = dot(c, vec3(0.299, 0.587, 0.114));
      float soft = smoothstep(0.84, 1.16, luma);
      fragColor = vec4(c * soft * vec3(1.02, 0.96, 0.86), 1.0);
    }`;

    const BLUR_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    out vec4 fragColor;
    uniform sampler2D uTex;
    uniform vec2 uDir;
    void main() {
      vec3 sum = texture(uTex, vUv).rgb * 0.227027;
      sum += texture(uTex, vUv + uDir * 1.384615).rgb * 0.316216;
      sum += texture(uTex, vUv - uDir * 1.384615).rgb * 0.316216;
      sum += texture(uTex, vUv + uDir * 3.230769).rgb * 0.070270;
      sum += texture(uTex, vUv - uDir * 3.230769).rgb * 0.070270;
      fragColor = vec4(sum, 1.0);
    }`;

    const COMPOSITE_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    out vec4 fragColor;
    uniform sampler2D uScene;
    uniform sampler2D uBloom;
    uniform float uTime;
    uniform float uDissolve;
    uniform float uReduced;

    float hash(vec2 p) {
      p = fract(p * vec2(234.34, 435.345));
      p += dot(p, p + 34.23);
      return fract(p.x * p.y);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.06 + vec2(4.1, 2.7);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 col = texture(uScene, vUv).rgb;
      vec3 bloom = texture(uBloom, vUv).rgb;

      col += bloom * 0.14;

      vec2 vc = vUv - 0.5;
      float vig = 1.0 - dot(vc, vc) * 0.34;
      col *= clamp(vig, 0.68, 1.0);

      if (uReduced < 0.5) {
        float g = hash(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5;
        col += g * 0.022;
      }

      if (uDissolve < 0.999) {
        if (uReduced > 0.5) {
          col = mix(vec3(0.05, 0.05, 0.045), col, smoothstep(0.0, 1.0, uDissolve));
        } else {
          float dist = length((vUv - vec2(0.5, 0.5)) * vec2(1.2, 1.0));
          float inkPattern = fbm(vUv * 5.2 + vec2(1.3, 2.1)) * 0.62 + dist * 0.52;
          float thresh = uDissolve * 1.48 - 0.12;
          float reveal = smoothstep(inkPattern - 0.14, inkPattern + 0.08, thresh);
          float rim = smoothstep(0.02, 0.42, reveal) * (1.0 - smoothstep(0.58, 0.98, reveal));
          vec3 inkPaper = vec3(0.045, 0.043, 0.040);
          col = mix(inkPaper, col, reveal);
          col += vec3(0.28, 0.20, 0.10) * rim * 0.35;
        }
      }

      fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`;

    this.progRipple = this._createProgram(FULL_VS, RIPPLE_FS);
    this.progStage = this._createProgram(FULL_VS, STAGE_FS);
    this.progBird = this._createProgram(BIRD_VS, BIRD_FS);
    this.progParticle = this._createProgram(PARTICLE_VS, PARTICLE_FS);
    this.progBloomExtract = this._createProgram(FULL_VS, BLOOM_EXTRACT_FS);
    this.progBlur = this._createProgram(FULL_VS, BLUR_FS);
    this.progComposite = this._createProgram(FULL_VS, COMPOSITE_FS);
  }

  _loadTextures() {
    const gl = this.gl;
    const makePlaceholder = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([18, 18, 16, 255]));
      return t;
    };

    const loadImgToTex = (dataUrl) => {
      const tex = makePlaceholder();
      if (!dataUrl) return tex;
      const img = new Image();
      img.onload = () => {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      };
      img.src = dataUrl;
      return tex;
    };

    for (let i = 0; i < this.assets.paintings.length; i++) {
      this.paintTextures[i] = loadImgToTex(this.assets.paintings[i]);
      this.maskTextures[i] = loadImgToTex(this.assets.masks[i]);
      this.blurTextures[i] = loadImgToTex(this.assets.blurs[i]);
    }
    this.doorCleanTex = loadImgToTex(this.assets.doorClean || this.assets.paintings[1]);
    this.shadowSdfTex = loadImgToTex(this.assets.shadowSdf);
  }

  _createRiverFacesTexture() {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);

    const drawInkFace = (cx, cy, rx, ry, style) => {
      ctx.save();
      ctx.translate(cx, cy);
      const halo = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx * 1.45);
      halo.addColorStop(0, "rgba(230, 224, 210, 0.52)");
      halo.addColorStop(0.55, "rgba(180, 178, 168, 0.22)");
      halo.addColorStop(1, "rgba(180, 178, 168, 0.0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 1.4, ry * 1.3, 0, 0, Math.PI * 2);
      ctx.fill();

      const faceGrad = ctx.createRadialGradient(-rx * 0.12, -ry * 0.14, rx * 0.1, 0, 0, rx);
      faceGrad.addColorStop(0, "rgba(242, 236, 222, 0.58)");
      faceGrad.addColorStop(0.7, "rgba(110, 114, 106, 0.34)");
      faceGrad.addColorStop(1, "rgba(42, 46, 42, 0.0)");
      ctx.fillStyle = faceGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(38, 42, 38, 0.56)";
      ctx.lineCap = "round";

      if (style === "frog") {
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(-rx * 0.44, -ry * 0.35, rx * 0.24, Math.PI * 0.9, Math.PI * 2.1);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(rx * 0.44, -ry * 0.35, rx * 0.24, Math.PI * 0.9, Math.PI * 2.1);
        ctx.stroke();
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-rx * 0.58, -ry * 0.30);
        ctx.quadraticCurveTo(-rx * 0.44, -ry * 0.20, -rx * 0.30, -ry * 0.30);
        ctx.moveTo(rx * 0.30, -ry * 0.30);
        ctx.quadraticCurveTo(rx * 0.44, -ry * 0.20, rx * 0.58, -ry * 0.30);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-rx * 0.62, ry * 0.15);
        ctx.quadraticCurveTo(0, ry * 0.44, rx * 0.62, ry * 0.15);
        ctx.stroke();
      } else {
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-rx * 0.52, -ry * 0.16);
        ctx.quadraticCurveTo(-rx * 0.32, -ry * 0.28, -rx * 0.12, -ry * 0.16);
        ctx.moveTo(rx * 0.12, -ry * 0.16);
        ctx.quadraticCurveTo(rx * 0.32, -ry * 0.28, rx * 0.52, -ry * 0.16);
        ctx.stroke();

        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-rx * 0.46, -ry * 0.04);
        ctx.quadraticCurveTo(-rx * 0.30, ry * 0.05, -rx * 0.14, -ry * 0.04);
        ctx.moveTo(rx * 0.14, -ry * 0.04);
        ctx.quadraticCurveTo(rx * 0.30, ry * 0.05, rx * 0.46, -ry * 0.04);
        ctx.stroke();

        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(0, -ry * 0.12);
        ctx.quadraticCurveTo(rx * 0.06, ry * 0.14, -rx * 0.04, ry * 0.22);
        ctx.stroke();

        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(-rx * 0.26, ry * 0.40);
        ctx.quadraticCurveTo(0, ry * 0.50, rx * 0.26, ry * 0.40);
        ctx.stroke();

        if (style === "elder") {
          ctx.strokeStyle = "rgba(42, 45, 42, 0.36)";
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(-rx * 0.92, -ry * 0.55);
          ctx.quadraticCurveTo(0, -ry * 0.92, rx * 0.92, -ry * 0.55);
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    drawInkFace(110, 118, 46, 54, "elder");
    drawInkFace(256, 134, 50, 44, "frog");
    drawInkFace(388, 108, 42, 52, "traveler");
    drawInkFace(184, 198, 36, 44, "dreamer");

    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  _initHillPlants() {
    this.plantCanvas = document.createElement("canvas");
    this.plantCanvas.width = 640;
    this.plantCanvas.height = 800;
    this.plantCtx = this.plantCanvas.getContext("2d");

    const gl = this.gl;
    this.plantsTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.plantsTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.plantCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const defs = [
      { x: 0.44, y: 0.562, h: 108, lean: -28, sway:  14, kind: "fern",   delay: 0.00 },
      { x: 0.49, y: 0.548, h: 146, lean: -16, sway:  10, kind: "umbel",  delay: 0.06 },
      { x: 0.55, y: 0.542, h: 162, lean:  18, sway: -12, kind: "daisy",  delay: 0.12 },
      { x: 0.62, y: 0.558, h: 124, lean:  32, sway: -14, kind: "fern",   delay: 0.18 },
      { x: 0.41, y: 0.574, h:  78, lean: -34, sway:  12, kind: "clover", delay: 0.24 },
      { x: 0.68, y: 0.582, h: 118, lean:  36, sway: -15, kind: "umbel",  delay: 0.30 },
      { x: 0.47, y: 0.556, h: 132, lean: -10, sway:  16, kind: "daisy",  delay: 0.36 },
      { x: 0.58, y: 0.550, h: 142, lean:  14, sway: -10, kind: "fern",   delay: 0.42 },
      { x: 0.74, y: 0.610, h:  92, lean:  42, sway: -12, kind: "clover", delay: 0.48 },
      { x: 0.43, y: 0.568, h:  98, lean: -24, sway:  11, kind: "umbel",  delay: 0.54 },
      { x: 0.52, y: 0.540, h: 174, lean:  -6, sway:  14, kind: "umbel",  delay: 0.60 },
      { x: 0.65, y: 0.570, h: 126, lean:  26, sway: -13, kind: "daisy",  delay: 0.66 },
      { x: 0.77, y: 0.638, h:  86, lean:  38, sway: -10, kind: "fern",   delay: 0.72 },
      { x: 0.51, y: 0.552, h: 106, lean:  20, sway:  -9, kind: "clover", delay: 0.78 },
      { x: 0.70, y: 0.596, h: 136, lean:  30, sway: -14, kind: "daisy",  delay: 0.84 },
      { x: 0.60, y: 0.560, h: 102, lean:  -8, sway:  12, kind: "fern",   delay: 0.90 }
    ];
    this.plants = defs.map((d) => ({ ...d, progress: 0 }));
    this.hillGrowth = 0;

    const pCount = this.isMobile ? 42 : 76;
    this.pollen = [];
    for (let i = 0; i < pCount; i++) {
      this.pollen.push({
        u: Math.random(),
        v: Math.random() * 0.88,
        vx: (Math.random() - 0.35) * 0.012,
        vy: -0.004 - Math.random() * 0.009,
        size: 3.5 + Math.random() * 6.5,
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  _redrawHillPlants() {
    const ctx = this.plantCtx;
    const W = 640, H = 800;
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const cubicPt = (u, x0, y0, x1, y1, x2, y2, x3, y3) => {
      const m = 1 - u;
      return [
        m*m*m*x0 + 3*m*m*u*x1 + 3*m*u*u*x2 + u*u*u*x3,
        m*m*m*y0 + 3*m*m*u*y1 + 3*m*u*u*y2 + u*u*u*y3
      ];
    };

    for (let i = 0; i < this.plants.length; i++) {
      const p = this.plants[i];
      if (p.progress <= 0.005) continue;

      const t = Math.min(1, p.progress);
      const sx = p.x * W, sy = p.y * H;
      const tipX = sx + p.lean * t, tipY = sy - p.h * t;
      const c1x = sx + p.sway * t, c1y = sy - p.h * 0.36 * t;
      const c2x = sx + (p.lean * 0.72 - p.sway * 0.45) * t, c2y = sy - p.h * 0.72 * t;

      const steps = 18;
      const maxStep = Math.max(1, Math.floor(steps * Math.min(1, t * 1.15)));
      ctx.strokeStyle = "rgba(42, 56, 34, 0.78)";
      ctx.beginPath();
      for (let s = 0; s <= maxStep; s++) {
        const u = s / steps;
        const [bx, by] = cubicPt(u, sx, sy, c1x, c1y, c2x, c2y, tipX, tipY);
        if (s === 0) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      }
      ctx.lineWidth = 1.65 - t * 0.35;
      ctx.stroke();

      const leafPairs = p.kind === "fern" ? 7 : 3;
      for (let k = 1; k <= leafPairs; k++) {
        const u = (k / (leafPairs + 1)) * 0.84;
        const leafProg = Math.max(0, Math.min(1, (t - u * 0.72) / 0.28));
        if (leafProg <= 0.02) continue;

        const [lx, ly] = cubicPt(u, sx, sy, c1x, c1y, c2x, c2y, tipX, tipY);
        const len = (p.kind === "fern" ? 18 : 13) * (1 - u * 0.48) * leafProg;

        for (let side = -1; side <= 1; side += 2) {
          ctx.strokeStyle = "rgba(50, 66, 38, 0.72)";
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.quadraticCurveTo(lx + side * len * 0.65, ly - len * 0.48, lx + side * len, ly - len * 0.14);
          ctx.stroke();

          if (p.kind === "clover" || p.kind === "fern") {
            ctx.fillStyle = "rgba(74, 96, 54, 0.30)";
            ctx.beginPath();
            ctx.ellipse(lx + side * len * 0.62, ly - len * 0.24, len * 0.36, len * 0.16, side * -0.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      const bloomT = Math.max(0, Math.min(1, (t - 0.66) / 0.34));
      if (bloomT > 0.02) {
        if (p.kind === "umbel") {
          for (let r = 0; r < 7; r++) {
            const ang = -Math.PI * 0.85 + (r / 6) * Math.PI * 0.70;
            const rl = (13 + (r % 2) * 5) * bloomT;
            const fx = tipX + Math.cos(ang) * rl, fy = tipY + Math.sin(ang) * rl;
            ctx.strokeStyle = "rgba(54, 68, 42, 0.60)";
            ctx.lineWidth = 0.9;
            ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(fx, fy); ctx.stroke();
            ctx.fillStyle = "rgba(244, 240, 224, 0.88)";
            ctx.beginPath(); ctx.arc(fx, fy, 2.4 * bloomT, 0, Math.PI * 2); ctx.fill();
          }
        } else if (p.kind === "daisy") {
          for (let r = 0; r < 7; r++) {
            const ang = (r / 7) * Math.PI * 2;
            ctx.save(); ctx.translate(tipX, tipY); ctx.rotate(ang);
            ctx.fillStyle = "rgba(246, 242, 226, 0.86)";
            ctx.strokeStyle = "rgba(74, 84, 58, 0.40)";
            ctx.lineWidth = 0.7;
            ctx.beginPath(); ctx.ellipse(5.8 * bloomT, 0, 5.0 * bloomT, 2.2 * bloomT, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
          }
          ctx.fillStyle = "rgba(196, 162, 86, 0.86)";
          ctx.beginPath(); ctx.arc(tipX, tipY, 2.8 * bloomT, 0, Math.PI * 2); ctx.fill();
        } else if (p.kind === "clover") {
          for (let r = 0; r < 3; r++) {
            const ang = -Math.PI * 0.5 + (r - 1) * 1.15;
            ctx.fillStyle = "rgba(82, 104, 58, 0.52)";
            ctx.strokeStyle = "rgba(44, 58, 36, 0.70)";
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.ellipse(tipX + Math.cos(ang) * 5.4 * bloomT, tipY + Math.sin(ang) * 5.4 * bloomT, 4.6 * bloomT, 3.6 * bloomT, ang, 0, Math.PI * 2);
            ctx.fill(); ctx.stroke();
          }
        }
      }
    }

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.plantsTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.plantCanvas);
    this.plantsDirty = false;
  }

  _initBoids() {
    this.boids = [];
    for (let i = 0; i < (this.isMobile ? 12 : 18); i++) {
      const ang = -Math.PI * 0.82 + Math.random() * Math.PI * 0.64;
      const dist = 0.14 + Math.random() * 0.24;
      this.boids.push({
        u: 0.495 + Math.cos(ang) * dist,
        v: 0.42 + Math.sin(ang) * dist * 0.85,
        vu: Math.cos(ang) * 0.08 + (Math.random() - 0.5) * 0.04,
        vv: Math.sin(ang) * 0.06 - 0.02,
        size: 0.011 + Math.random() * 0.009,
        wingPhase: Math.random() * Math.PI * 2,
        flapSpeed: 8.5 + Math.random() * 4.5,
        age: 1.5 + Math.random() * 3.0,
        maxAge: 16 + Math.random() * 10,
        tone: Math.random()
      });
    }
  }

  releaseBirds(count = 10) {
    this.birdsBurst = 1.0;
    const n = this.isMobile ? Math.min(7, count) : count;
    for (let i = 0; i < n; i++) {
      if (this.boids.length >= this.maxBoids) this.boids.shift();
      const spread = -Math.PI * 0.90 + Math.random() * Math.PI * 0.80;
      const speed = 0.14 + Math.random() * 0.19;
      const startR = 0.02 + Math.random() * 0.075;
      this.boids.push({
        u: 0.495 + Math.cos(spread) * startR,
        v: 0.448 + Math.sin(spread) * startR * 0.85,
        vu: Math.cos(spread) * speed,
        vv: Math.sin(spread) * speed - 0.05,
        size: 0.009 + Math.random() * 0.011,
        wingPhase: Math.random() * Math.PI * 2,
        flapSpeed: 10.0 + Math.random() * 5.5,
        age: Math.random() * 0.25,
        maxAge: 14 + Math.random() * 10,
        tone: Math.random()
      });
    }
  }

  _stepBoids(dt) {
    const boids = this.boids;
    const sepR = 0.055, aliR = 0.135, cohR = 0.17;
    for (let i = 0; i < boids.length; i++) {
      const b = boids[i];
      let sx = 0, sy = 0, ax = 0, ay = 0, cx = 0, cy = 0, sc = 0, ac = 0, cc = 0;
      for (let j = 0; j < boids.length; j++) {
        if (i === j) continue;
        const o = boids[j];
        const dx = b.u - o.u, dy = b.v - o.v, d2 = dx * dx + dy * dy;
        if (d2 < sepR * sepR && d2 > 0.000001) {
          const d = Math.sqrt(d2);
          sx += (dx / d) * (sepR - d); sy += (dy / d) * (sepR - d); sc++;
        }
        if (d2 < aliR * aliR) { ax += o.vu; ay += o.vv; ac++; }
        if (d2 < cohR * cohR) { cx += o.u; cy += o.v; cc++; }
      }
      if (sc > 0) { b.vu += (sx / sc) * 3.4 * dt; b.vv += (sy / sc) * 3.4 * dt; }
      if (ac > 0) { b.vu += ((ax / ac) - b.vu) * 1.6 * dt; b.vv += ((ay / ac) - b.vv) * 1.6 * dt; }
      if (cc > 0) { b.vu += ((cx / cc) - b.u) * 0.85 * dt; b.vv += ((cy / cc) - b.v) * 0.85 * dt; }

      const tu = 0.50 + Math.sin(this.time * 0.35 + i * 0.4) * 0.24;
      const tv = 0.23 + Math.cos(this.time * 0.28 + i * 0.3) * 0.09;
      b.vu += (tu - b.u) * 0.38 * dt;
      b.vv += (tv - b.v) * 0.42 * dt;

      if (b.u < 0.08) b.vu += 0.35 * dt;
      if (b.u > 0.92) b.vu -= 0.35 * dt;
      if (b.v < 0.06) b.vv += 0.35 * dt;
      if (b.v > 0.48) b.vv -= 0.42 * dt;

      const sp = Math.hypot(b.vu, b.vv);
      if (sp > 0.24) { b.vu = (b.vu / sp) * 0.24; b.vv = (b.vv / sp) * 0.24; }
      else if (sp < 0.07 && sp > 0.0001) { b.vu = (b.vu / sp) * 0.07; b.vv = (b.vv / sp) * 0.07; }

      b.u += b.vu * dt; b.v += b.vv * dt; b.age += dt;
      b.wingPhase += dt * b.flapSpeed * (b.vv < 0 ? 1.25 : 0.85);
      if (b.age > b.maxAge) {
        if (boids.length > (this.isMobile ? 14 : 20)) { boids.splice(i, 1); i--; }
        else { b.age = 0.5; b.u = 0.495; b.v = 0.445; b.vv = -0.14; }
      }
    }
  }

  _initSmokeRibbons() {
    const count = this.isMobile ? 8 : 13;
    this.smokeRibbons = [];
    for (let i = 0; i < count; i++) {
      const r = { pts: [], seed: i * 1.73, width: 0.008 + (i % 4) * 0.0035, alpha: 0.14 + (i % 3) * 0.05 };
      this._resetRibbon(r, true);
      this.smokeRibbons.push(r);
    }
  }

  _resetRibbon(r, scatter = false) {
    r.pts = [];
    const startU = 0.12 + Math.random() * 0.76;
    const startV = scatter ? (0.12 + Math.random() * 0.72) : (0.55 + Math.random() * 0.35);
    for (let s = 0; s < 22; s++) r.pts.push({ u: startU, v: startV + s * 0.003 });
    r.age = scatter ? Math.random() * 7 : 0;
    r.life = 9 + Math.random() * 7;
  }

  _flowField(u, v, t) {
    const eps = 0.004;
    const psi = (x, y) =>
      Math.sin(x * 5.2 + t * 0.28) * Math.cos(y * 4.4 - t * 0.21) * 0.6 +
      Math.cos((x + y) * 7.8 + t * 0.19) * 0.28;
    const dPsiDy = (psi(u, v + eps) - psi(u, v - eps)) / (2 * eps);
    const dPsiDx = (psi(u + eps, v) - psi(u - eps, v)) / (2 * eps);
    return { vu: dPsiDy * 0.018 + 0.010, vv: -dPsiDx * 0.016 - 0.018 };
  }

  _stepSmokeRibbons(dt) {
    for (let i = 0; i < this.smokeRibbons.length; i++) {
      const r = this.smokeRibbons[i];
      r.age += dt;
      if (r.age > r.life) { this._resetRibbon(r, false); continue; }
      const head = r.pts[0];
      const f = this._flowField(head.u, head.v, this.time + r.seed);
      head.u += f.vu * dt; head.v += f.vv * dt;
      for (let s = r.pts.length - 1; s >= 1; s--) {
        r.pts[s].u += (r.pts[s - 1].u - r.pts[s].u) * Math.min(1, dt * 8.5);
        r.pts[s].v += (r.pts[s - 1].v - r.pts[s].v) * Math.min(1, dt * 8.5);
      }
    }
  }

  _initBreathWorld() {
    const pCount = this.isMobile ? 120 : 230;
    this.breathParticles = [];
    for (let i = 0; i < pCount; i++) this.breathParticles.push(this._spawnBreathParticle(i % 4 === 0, true));

    const fCount = this.isMobile ? 14 : 24;
    this.fireflies = [];
    for (let i = 0; i < fCount; i++) {
      this.fireflies.push({
        u: 0.06 + Math.random() * 0.88, v: 0.16 + Math.random() * 0.60,
        phase: Math.random() * Math.PI * 2, speed: 0.7 + Math.random() * 1.1,
        drift: Math.random() * Math.PI * 2, size: 6 + Math.random() * 7
      });
    }

    const mCount = this.isMobile ? 5 : 8;
    this.moths = [];
    for (let i = 0; i < mCount; i++) {
      this.moths.push({
        u: 0.16 + Math.random() * 0.68, v: 0.12 + Math.random() * 0.56,
        ang: Math.random() * Math.PI * 2, phase: Math.random() * Math.PI * 2,
        size: 13 + Math.random() * 8
      });
    }
  }

  _spawnBreathParticle(isStar, scatter = false) {
    return {
      u: 0.535 + (Math.random() - 0.5) * (scatter ? 0.34 : 0.024),
      v: scatter ? (0.04 + Math.random() * 0.45) : (0.495 + (Math.random() - 0.5) * 0.018),
      age: scatter ? Math.random() * 7.5 : 0,
      life: 5.5 + Math.random() * 4.5,
      isStar,
      size: isStar ? (6 + Math.random() * 8) : (16 + Math.random() * 26),
      seed: Math.random() * 10
    };
  }

  _stepBreathWorld(dt) {
    if (this.breathActive) this.breathCycleTime = (this.breathCycleTime + dt) % 12.0;
    const ct = this.breathCycleTime;
    if (ct < 5.0) {
      this.breathVal = 0.5 - 0.5 * Math.cos((ct / 5.0) * Math.PI);
      this.exhaleEnergy = Math.max(0.18, this.exhaleEnergy - dt * 0.4);
    } else if (ct < 5.8) {
      this.breathVal = 1.0; this.exhaleEnergy = 0.22;
    } else if (ct < 11.2) {
      const u = (ct - 5.8) / 5.4;
      this.breathVal = 0.5 + 0.5 * Math.cos(u * Math.PI);
      this.exhaleEnergy = 0.30 + 0.70 * Math.sin(u * Math.PI);
    } else {
      this.breathVal = 0.0; this.exhaleEnergy = 0.18;
    }

    const speedBoost = 0.65 + this.exhaleEnergy * 0.95;
    for (let i = 0; i < this.breathParticles.length; i++) {
      const p = this.breathParticles[i];
      p.age += dt * (0.75 + this.exhaleEnergy * 0.55);
      if (p.age > p.life || p.v < -0.04 || p.u < 0.02 || p.u > 0.98) {
        this.breathParticles[i] = this._spawnBreathParticle(p.isStar, false);
        continue;
      }
      const eps = 0.005;
      const psi = (x, y) =>
        Math.sin(x * 6.8 + this.time * 0.34 + p.seed * 0.15) * Math.cos(y * 6.2 - this.time * 0.25) * 0.55 +
        Math.sin((x - y) * 10.4 + this.time * 0.45) * 0.22;
      const curlU = (psi(p.u, p.v + eps) - psi(p.u, p.v - eps)) / (2 * eps);
      const curlV = -(psi(p.u + eps, p.v) - psi(p.u - eps, p.v)) / (2 * eps);
      p.u += curlU * 0.022 * speedBoost * dt;
      p.v += (curlV * 0.018 - 0.056) * speedBoost * dt;
    }

    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      f.phase += dt * f.speed; f.drift += dt * 0.42;
      f.u = Math.max(0.05, Math.min(0.95, f.u + Math.cos(f.drift + i) * 0.008 * dt));
      f.v = Math.max(0.10, Math.min(0.78, f.v + Math.sin(f.drift * 1.3 + i * 2) * 0.007 * dt));
    }

    for (let i = 0; i < this.moths.length; i++) {
      const m = this.moths[i];
      m.phase += dt * 7.2; m.ang += Math.sin(this.time * 0.9 + i * 2.1) * 1.1 * dt;
      m.u += Math.cos(m.ang) * 0.026 * dt; m.v += Math.sin(m.ang) * 0.018 * dt;
      if (m.u < 0.12 || m.u > 0.88) m.ang = Math.PI - m.ang;
      if (m.v < 0.10 || m.v > 0.68) m.ang = -m.ang;
    }
  }

  /**
   * Act VII: Launch a lit folded paper boat onto the river (leaves one more light while room is open!).
   */
  launchPaperBoat(startU = null, startV = null) {
    const lane = this.paperBoats.length;
    const isEncore = this.actIndex === 7;
    const goRight = isEncore ? (startU !== null ? startU < 0.62 : (lane % 2 === 0)) : (lane % 3 !== 2);
    const u0 = startU !== null ? Math.max(0.14, Math.min(0.88, startU)) : (isEncore ? 0.56 : 0.39);
    const v0 = startV !== null
      ? Math.max(0.50, Math.min(0.94, startV))
      : (isEncore ? (0.76 + (lane % 4) * 0.04) : (0.806 + (lane % 4) * 0.022));
    const targetU = goRight
      ? (isEncore ? Math.min(0.90, u0 + 0.22 + (lane % 3) * 0.06) : (0.58 + (lane * 0.09) % 0.34))
      : (isEncore ? Math.max(0.12, u0 - 0.22 - (lane % 3) * 0.06) : (0.08 + (lane * 0.07) % 0.18));
    this.paperBoats.push({
      u: u0,
      v: v0,
      vx: goRight ? (0.020 + Math.random() * 0.010) : -(0.018 + Math.random() * 0.008),
      targetU,
      dir: goRight ? 1 : -1,
      phase: Math.random() * Math.PI * 2,
      scale: (isEncore ? 0.78 : 0.88) + (lane % 3) * 0.11,
      age: 0
    });
  }

  _stepPaperBoats(dt) {
    for (let i = 0; i < this.paperBoats.length; i++) {
      const b = this.paperBoats[i];
      b.age += dt;
      // Sail smoothly out across the water, then linger as a gentle drifting lantern light on the river!
      const distToRest = (b.targetU - b.u) * b.dir;
      const spd = distToRest > 0.04 ? b.vx : b.vx * 0.14;
      b.u += spd * dt;
      if (b.u > 0.94) { b.u = 0.94; b.dir = -1; b.vx = -Math.abs(b.vx); b.targetU = 0.64; }
      if (b.u < 0.05) { b.u = 0.05; b.dir = 1; b.vx = Math.abs(b.vx); b.targetU = 0.24; }
    }
  }

  _initDynamicBuffers() {
    const gl = this.gl;
    this.triVao = gl.createVertexArray();
    gl.bindVertexArray(this.triVao);
    this.triBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.triBuf);
    this.triData = new Float32Array(26000);
    gl.bufferData(gl.ARRAY_BUFFER, this.triData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8);
    gl.bindVertexArray(null);

    this.partVao = gl.createVertexArray();
    gl.bindVertexArray(this.partVao);
    this.partBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf);
    this.partData = new Float32Array(12000);
    gl.bufferData(gl.ARRAY_BUFFER, this.partData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 32, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 32, 28);
    gl.bindVertexArray(null);
  }

  _createFBO(w, h) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  _unbindAllTex() {
    const gl = this.gl;
    for (let i = 0; i < 8; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  _initRippleFBOs() {
    this.rippleFBOs = [this._createFBO(128, 128), this._createFBO(128, 128)];
    this._clearRipples();
  }

  _clearRipples() {
    const gl = this.gl;
    this._unbindAllTex();
    gl.useProgram(this.progRipple);
    gl.bindVertexArray(this.quadVao);
    gl.uniform1f(gl.getUniformLocation(this.progRipple, "uClear"), 1.0);
    for (let i = 0; i < 2; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rippleFBOs[i].fbo);
      gl.viewport(0, 0, 128, 128);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.uniform1f(gl.getUniformLocation(this.progRipple, "uClear"), 0.0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this._unbindAllTex();
  }

  resize() {
    if (!this.gl) return;
    const gl = this.gl;
    this.isMobile = window.innerWidth < 820;
    const maxDpr = this.isMobile ? 1.5 : 2.0;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr) * this.resScale;
    this.width = Math.max(2, Math.floor(window.innerWidth * this.dpr));
    this.height = Math.max(2, Math.floor(window.innerHeight * this.dpr));

    if (this.canvas.width !== this.width || this.canvas.height !== this.height) {
      this.canvas.width = this.width;
      this.canvas.height = this.height;
    }

    const destroyFBO = (o) => {
      if (!o) return;
      gl.deleteFramebuffer(o.fbo);
      gl.deleteTexture(o.tex);
    };
    destroyFBO(this.sceneFBO);
    destroyFBO(this.bloomA);
    destroyFBO(this.bloomB);

    this.sceneFBO = this._createFBO(this.width, this.height);
    const bw = Math.max(2, Math.floor(this.width / 4));
    const bh = Math.max(2, Math.floor(this.height / 4));
    this.bloomA = this._createFBO(bw, bh);
    this.bloomB = this._createFBO(bw, bh);
    this._updatePaintRect();
  }

  _updatePaintRect() {
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const viewAspect = vw / vh;
    const actMeta = (this.actIndex >= 0 && this.content.acts[this.actIndex]) ? this.content.acts[this.actIndex] : null;
    const paintAspect = actMeta && actMeta.aspect ? actMeta.aspect : 0.8;

    let w, h, x0, y0;
    if (paintAspect > 1.2) {
      // Wide landscape painting (Act VII The Penny): fills screen generously!
      if (viewAspect >= paintAspect) {
        h = 1.0;
        w = paintAspect / viewAspect;
        x0 = (1.0 - w) * 0.5;
        y0 = 0.0;
      } else {
        w = 1.0;
        h = Math.min(1.0, viewAspect / paintAspect * 1.05);
        x0 = 0.0;
        y0 = (1.0 - h) * 0.55;
      }
      this.layoutShiftTarget = 0;
    } else if (viewAspect >= paintAspect) {
      // 4:5 portrait painting on desktop landscape
      h = 1.0;
      w = paintAspect / viewAspect;
      const maxShift = Math.max(0, (1.0 - w) * 0.42);
      const shift = (vw >= 980 && this.storyOpen) ? Math.min(0.145, maxShift) : 0;
      this.layoutShiftTarget = shift;
      x0 = (1.0 - w) * 0.5 - this.layoutShift;
      y0 = 0.0;
    } else {
      // 4:5 painting on portrait phone
      w = 1.0;
      h = Math.min(1.0, viewAspect / paintAspect * 1.06);
      this.layoutShiftTarget = 0;
      x0 = 0.0;
      y0 = (1.0 - h) * 0.58;
    }
    this.paintRect = { x0, y0, w, h };
  }

  setStoryOpen(open) {
    this.storyOpen = !!open;
    this._updatePaintRect();
  }

  setAct(index, withDissolve = true) {
    this.prevActIndex = this.actIndex;
    this.actIndex = index;
    if (withDissolve) {
      this.dissolve = 0.0;
      this.dissolveActive = true;
      this.dissolveStart = performance.now();
    } else {
      this.dissolve = 1.0;
      this.dissolveActive = false;
    }
    if (index === 0) {
      this._clearRipples();
      this.dropRiverRipple(0.66, 0.77, 0.22);
    }
    if (index === 3) {
      this.plantsDirty = true;
    }
    if (index === 6) {
      this.pennyPos = { u: 0.343, v: 0.668 };
      this.pennyVisible = 1.0;
      // Boats persist while room is open; reset only when freshly entering from another room
      if (this.prevActIndex !== 6) {
        this.paperBoats = [];
      }
    }
    if (index === 7) {
      if (this.prevActIndex !== 7) {
        this.paperBoats = [];
        this.launchPaperBoat(0.64, 0.84);
        this.launchPaperBoat(0.76, 0.77);
      }
    }
    this._updatePaintRect();
  }

  clientToPaintUV(clientX, clientY) {
    const sx = clientX / Math.max(1, window.innerWidth);
    const sy = 1.0 - clientY / Math.max(1, window.innerHeight);
    const r = this.paintRect;
    return {
      u: (sx - r.x0) / Math.max(0.001, r.w),
      v: 1.0 - (sy - r.y0) / Math.max(0.001, r.h)
    };
  }

  paintUVToClient(u, v) {
    const r = this.paintRect;
    const sx = r.x0 + u * r.w;
    const sy = r.y0 + (1.0 - v) * r.h;
    return { x: sx * window.innerWidth, y: (1.0 - sy) * window.innerHeight };
  }

  _paintToClip(u, v) {
    const r = this.paintRect;
    const sx = r.x0 + u * r.w;
    const sy = r.y0 + (1.0 - v) * r.h;
    return [sx * 2.0 - 1.0, sy * 2.0 - 1.0];
  }

  setPointerNormalized(nx, ny) {
    this.parallaxTarget.x = Math.max(-1, Math.min(1, nx)) * 0.015;
    this.parallaxTarget.y = Math.max(-1, Math.min(1, ny)) * 0.012;
  }

  dropRiverRipple(u, v, strength = 0.28) {
    const wu = Math.max(0.06, Math.min(0.94, u));
    const wv = Math.max(0.08, Math.min(0.92, (v - 0.66) / 0.34));
    this.pendingDrops.push({ x: wu, y: wv, s: strength });
  }

  setRiverListening(active, u = null, v = null) {
    this.riverListenTarget = active ? 1.0 : 0.0;
    if (u !== null && v !== null) {
      this.riverHoldPos.u = Math.max(0.32, Math.min(0.92, u));
      this.riverHoldPos.v = Math.max(0.69, Math.min(0.94, v));
    }
  }

  setLanternUV(u, v) {
    this.lanternTarget.u = Math.max(0.18, Math.min(0.88, u));
    this.lanternTarget.v = Math.max(0.42, Math.min(0.84, v));
  }

  setHillHolding(active) { this.hillHoldTarget = active ? 1.0 : 0.0; }
  strikeMoon(idx) { if (idx >= 0 && idx < 5) this.moonGlow[idx] = 1.0; }
  toggleBreathGuide() { this.breathActive = !this.breathActive; return this.breathActive; }

  getBreathPhaseLabel() {
    const ct = this.breathCycleTime;
    if (ct < 5.0) return "Breathe in";
    if (ct < 5.8) return "Still";
    if (ct < 11.2) return "Breathe out";
    return "Rest";
  }

  stepAndRender(nowMs) {
    if (!this.ready || this.paused || this.actIndex < 0) return;
    if (!this.lastFrameTime) this.lastFrameTime = nowMs;
    const rawDt = (nowMs - this.lastFrameTime) * 0.001;
    this.lastFrameTime = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.time += dt;

    this.avgDt = this.avgDt * 0.94 + dt * 0.06;
    if (this.avgDt > 0.028 && this.resScale > 0.65) {
      this.resScale = Math.max(0.65, this.resScale - 0.08);
      this.resize();
      this.avgDt = 0.016;
    }

    this.layoutShift += (this.layoutShiftTarget - this.layoutShift) * Math.min(1, dt * 6.5);
    this._updatePaintRect();
    this.parallax.x += (this.parallaxTarget.x - this.parallax.x) * Math.min(1, dt * 3.8);
    this.parallax.y += (this.parallaxTarget.y - this.parallax.y) * Math.min(1, dt * 3.8);

    if (this.dissolveActive) {
      const elapsed = (nowMs - this.dissolveStart) * 0.001;
      this.dissolve = Math.min(1.0, elapsed / this.dissolveDuration);
      if (this.dissolve >= 1.0) this.dissolveActive = false;
    }

    if (this.actIndex === 0) {
      this.riverListen += (this.riverListenTarget - this.riverListen) * Math.min(1, dt * 2.4);
      if (!this.reducedMotion) {
        this.riverDropTimer -= dt;
        if (this.riverListenTarget > 0.5 && this.riverDropTimer <= 0) {
          this.dropRiverRipple(this.riverHoldPos.u + (Math.random() - 0.5) * 0.05, this.riverHoldPos.v + (Math.random() - 0.5) * 0.04, 0.24);
          this.riverDropTimer = 0.28;
        } else if (this.riverDropTimer <= 0) {
          this.dropRiverRipple(0.42 + Math.random() * 0.48, 0.70 + Math.random() * 0.22, 0.09);
          this.riverDropTimer = 1.4 + Math.random() * 1.4;
        }
        this._stepRipples();
      }
    } else if (this.actIndex === 1) {
      this.lantern.u += (this.lanternTarget.u - this.lantern.u) * Math.min(1, dt * 7.5);
      this.lantern.v += (this.lanternTarget.v - this.lantern.v) * Math.min(1, dt * 7.5);
      const targetMorph = Math.max(0, Math.min(1, (this.lantern.u - 0.46) / 0.30));
      this.doorMorph += (targetMorph - this.doorMorph) * Math.min(1, dt * 4.5);
    } else if (this.actIndex === 2) {
      this.birdsBurst = Math.max(0, this.birdsBurst - dt * 1.25);
      if (!this.reducedMotion) this._stepBoids(dt);
    } else if (this.actIndex === 3) {
      this.hillHold += (this.hillHoldTarget - this.hillHold) * Math.min(1, dt * 3.0);
      this.hillBreathPhase += dt * (this.hillHoldTarget > 0.5 ? 0.92 : 0.62);
      if (this.hillHoldTarget > 0.5) {
        this.hillGrowth = Math.min(1.55, this.hillGrowth + dt * 0.22);
        let grew = false;
        for (let i = 0; i < this.plants.length; i++) {
          const p = this.plants[i];
          const targetP = Math.max(0, Math.min(1, (this.hillGrowth - p.delay) / 0.55));
          if (targetP > p.progress + 0.004) { p.progress = targetP; grew = true; }
        }
        if (grew) this.plantsDirty = true;
      }
      if (this.plantsDirty) this._redrawHillPlants();
      if (!this.reducedMotion) {
        for (let i = 0; i < this.pollen.length; i++) {
          const pt = this.pollen[i];
          pt.u += (pt.vx + Math.sin(this.time * 0.6 + pt.phase) * 0.005) * dt;
          pt.v += pt.vy * dt;
          if (pt.v < -0.02) { pt.v = 0.86; pt.u = Math.random(); }
          if (pt.u > 1.02) pt.u = -0.02;
          if (pt.u < -0.02) pt.u = 1.02;
        }
      }
    } else if (this.actIndex === 4) {
      for (let i = 0; i < 5; i++) this.moonGlow[i] = Math.max(0, this.moonGlow[i] - dt * 0.13);
      if (!this.reducedMotion) this._stepSmokeRibbons(dt);
    } else if (this.actIndex === 5) {
      if (!this.reducedMotion) this._stepBreathWorld(dt);
      else if (this.breathActive) {
        this.breathCycleTime = (this.breathCycleTime + dt) % 12.0;
        const ct = this.breathCycleTime;
        this.breathVal = ct < 5.0 ? ct / 5.0 : (ct < 5.8 ? 1.0 : (ct < 11.2 ? 1.0 - (ct - 5.8) / 5.4 : 0.0));
        this.exhaleEnergy = (ct >= 5.8 && ct < 11.2) ? 0.65 : 0.15;
      }
    } else if (this.actIndex === 6 || this.actIndex === 7) {
      if (!this.reducedMotion) this._stepPaperBoats(dt);
    }

    this._renderFrame();
  }

  _stepRipples() {
    const gl = this.gl;
    const src = this.rippleFBOs[this.rippleIdx];
    const dst = this.rippleFBOs[1 - this.rippleIdx];
    const drop = this.pendingDrops.length ? this.pendingDrops.shift() : { x: 0, y: 0, s: 0 };

    this._unbindAllTex();
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, 128, 128);
    gl.useProgram(this.progRipple);
    gl.bindVertexArray(this.quadVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(gl.getUniformLocation(this.progRipple, "uPrev"), 0);
    gl.uniform2f(gl.getUniformLocation(this.progRipple, "uTexel"), 1 / 128, 1 / 128);
    gl.uniform3f(gl.getUniformLocation(this.progRipple, "uDrop"), drop.x, drop.y, drop.s);
    gl.uniform1f(gl.getUniformLocation(this.progRipple, "uTime"), this.time);
    gl.uniform1f(gl.getUniformLocation(this.progRipple, "uClear"), 0.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this._unbindAllTex();
    this.rippleIdx = 1 - this.rippleIdx;
  }

  _renderFrame() {
    const gl = this.gl;
    const act = this.actIndex;

    this._unbindAllTex();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFBO.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);

    gl.useProgram(this.progStage);
    gl.bindVertexArray(this.quadVao);

    const bindTex = (unit, tex, name) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(gl.getUniformLocation(this.progStage, name), unit);
    };

    bindTex(0, this.paintTextures[act], "uPaint");
    bindTex(1, this.maskTextures[act], "uMask");
    bindTex(2, this.rippleFBOs[this.rippleIdx].tex, "uRipple");
    bindTex(3, this.facesTex, "uFaces");
    bindTex(4, this.plantsTex, "uPlants");
    bindTex(5, this.doorCleanTex, "uDoorClean");
    bindTex(6, this.blurTextures[act], "uBlur");
    bindTex(7, this.shadowSdfTex, "uShadowSdf");

    gl.uniform1i(gl.getUniformLocation(this.progStage, "uAct"), act);
    gl.uniform1f(gl.getUniformLocation(this.progStage, "uTime"), this.time);
    gl.uniform2f(gl.getUniformLocation(this.progStage, "uRes"), this.width, this.height);
    gl.uniform4f(gl.getUniformLocation(this.progStage, "uPaintRect"),
      this.paintRect.x0, this.paintRect.y0, this.paintRect.w, this.paintRect.h);
    gl.uniform2f(gl.getUniformLocation(this.progStage, "uParallax"), this.parallax.x, this.parallax.y);
    gl.uniform1f(gl.getUniformLocation(this.progStage, "uReduced"), this.reducedMotion ? 1.0 : 0.0);

    gl.uniform1f(gl.getUniformLocation(this.progStage, "uListen"), this.riverListen);
    gl.uniform2f(gl.getUniformLocation(this.progStage, "uLantern"), this.lantern.u, this.lantern.v);
    gl.uniform1f(gl.getUniformLocation(this.progStage, "uMorph"), this.doorMorph);
    gl.uniform1f(gl.getUniformLocation(this.progStage, "uBurst"), this.birdsBurst);
    gl.uniform1f(gl.getUniformLocation(this.progStage, "uHillHold"), this.hillHold);
    gl.uniform1f(gl.getUniformLocation(this.progStage, "uHillBreath"), Math.sin(this.hillBreathPhase));
    gl.uniform1fv(gl.getUniformLocation(this.progStage, "uMoonGlow"), new Float32Array(this.moonGlow));
    gl.uniform1f(gl.getUniformLocation(this.progStage, "uBreathVal"), this.breathVal);
    gl.uniform1f(gl.getUniformLocation(this.progStage, "uExhale"), this.exhaleEnergy);
    gl.uniform2f(gl.getUniformLocation(this.progStage, "uPennyPos"), this.pennyPos.u, this.pennyPos.v);
    gl.uniform1f(gl.getUniformLocation(this.progStage, "uPennyVis"), this.pennyVisible);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (!this.reducedMotion) {
      if (act === 2) this._renderBoids();
      else if (act === 3) this._renderPollen();
      else if (act === 4) this._renderSmokeRibbons();
      else if (act === 5) this._renderBreathParticles();
      else if (act === 6 || act === 7) this._renderPaperBoats();
    } else if ((act === 6 || act === 7) && this.paperBoats.length) {
      this._renderPaperBoats();
    }

    // Bloom extract
    this._unbindAllTex();
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
    gl.viewport(0, 0, this.bloomA.w, this.bloomA.h);
    gl.useProgram(this.progBloomExtract);
    gl.bindVertexArray(this.quadVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
    gl.uniform1i(gl.getUniformLocation(this.progBloomExtract, "uScene"), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Separable Gaussian blur
    gl.useProgram(this.progBlur);
    gl.uniform1i(gl.getUniformLocation(this.progBlur, "uTex"), 0);

    this._unbindAllTex();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.uniform2f(gl.getUniformLocation(this.progBlur, "uDir"), 1.6 / this.bloomA.w, 0.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    this._unbindAllTex();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomB.tex);
    gl.uniform2f(gl.getUniformLocation(this.progBlur, "uDir"), 0.0, 1.6 / this.bloomA.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Final composite
    this._unbindAllTex();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.progComposite);
    gl.bindVertexArray(this.quadVao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "uScene"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "uBloom"), 1);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uTime"), this.time);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uDissolve"), this.dissolve);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "uReduced"), this.reducedMotion ? 1.0 : 0.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this._unbindAllTex();
  }

  _renderPaperBoats() {
    if (!this.paperBoats.length) return;
    const gl = this.gl;

    // 1. Origami folded paper hull triangles
    let idx = 0;
    const data = this.triData;
    const pushVert = (u, v, r, g, b, a) => {
      if (idx + 6 > data.length) return;
      const [cx, cy] = this._paintToClip(u, v);
      data[idx++] = cx; data[idx++] = cy;
      data[idx++] = r; data[idx++] = g; data[idx++] = b; data[idx++] = a;
    };

    // 2. Warm candlelights & shimmering river reflections
    let pIdx = 0;
    const pData = this.partData;
    const dpr = this.dpr;
    const pushPt = (u, v, size, r, g, b, a, kind) => {
      if (pIdx + 8 > pData.length) return;
      const [cx, cy] = this._paintToClip(u, v);
      pData[pIdx++] = cx; pData[pIdx++] = cy;
      pData[pIdx++] = size * dpr;
      pData[pIdx++] = r; pData[pIdx++] = g; pData[pIdx++] = b; pData[pIdx++] = a;
      pData[pIdx++] = kind;
    };

    for (let i = 0; i < this.paperBoats.length; i++) {
      const b = this.paperBoats[i];
      const bob = this.reducedMotion ? 0 : Math.sin(this.time * 1.9 + b.phase) * 0.0035;
      const u = b.u, v = b.v + bob;
      const s = 0.015 * b.scale;
      const sy = s * 1.78;
      const fadeIn = Math.min(1, b.age / 0.5);

      // Left hull trapezoid + right hull + central folded paper peak (classic origami boat!)
      const pL = [u - s * 1.25, v - sy * 0.24];
      const pR = [u + s * 1.25, v - sy * 0.24];
      const bL = [u - s * 0.80, v + sy * 0.20];
      const bR = [u + s * 0.80, v + sy * 0.20];
      const peak = [u, v - sy * 0.92];
      const midL = [u - s * 0.44, v - sy * 0.20];
      const midR = [u + s * 0.44, v - sy * 0.20];

      // Warm cream paper hull (shaded)
      pushVert(pL[0], pL[1], 0.93, 0.88, 0.76, 0.94 * fadeIn);
      pushVert(pR[0], pR[1], 0.84, 0.79, 0.67, 0.94 * fadeIn);
      pushVert(bL[0], bL[1], 0.80, 0.75, 0.63, 0.94 * fadeIn);

      pushVert(pR[0], pR[1], 0.84, 0.79, 0.67, 0.94 * fadeIn);
      pushVert(bR[0], bR[1], 0.74, 0.69, 0.58, 0.94 * fadeIn);
      pushVert(bL[0], bL[1], 0.80, 0.75, 0.63, 0.94 * fadeIn);

      // Folded central sail/peak catching candle glow
      pushVert(midL[0], midL[1], 0.98, 0.92, 0.78, 0.95 * fadeIn);
      pushVert(peak[0], peak[1], 1.00, 0.95, 0.82, 0.96 * fadeIn);
      pushVert(midR[0], midR[1], 0.90, 0.83, 0.68, 0.95 * fadeIn);

      // Flickering warm candle flame inside the folded paper boat + reflections in the dark river!
      const flk = 0.85 + 0.15 * Math.sin(this.time * 7.2 + b.phase * 3.0);
      pushPt(u, v - sy * 0.34, 24 * b.scale, 1.0, 0.76, 0.36, 0.72 * fadeIn * flk, 2.0);
      pushPt(u, v - sy * 0.34, 9 * b.scale,  1.0, 0.96, 0.78, 0.95 * fadeIn * flk, 1.0);

      // Soft shimmering water reflections stretching downward beneath each boat
      for (let r = 1; r <= 4; r++) {
        const rv = v + sy * (0.55 + r * 0.68);
        if (rv < 0.99) {
          const wShift = Math.sin(this.time * 2.4 + r * 1.4 + b.phase) * 0.004;
          pushPt(u + wShift, rv, (18 - r * 2.5) * b.scale, 1.0, 0.72, 0.34, (0.48 - r * 0.09) * fadeIn * flk, 2.0);
        }
      }
    }

    if (idx > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.progBird);
      gl.bindVertexArray(this.triVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.triBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, idx));
      gl.drawArrays(gl.TRIANGLES, 0, idx / 6);
    }

    if (pIdx > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(this.progParticle);
      gl.bindVertexArray(this.partVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pData.subarray(0, pIdx));
      gl.drawArrays(gl.POINTS, 0, pIdx / 8);
    }
  }

  _renderBoids() {
    const gl = this.gl;
    let idx = 0;
    const data = this.triData;
    const pushVert = (u, v, r, g, b, a) => {
      if (idx + 6 > data.length) return;
      const [cx, cy] = this._paintToClip(u, v);
      data[idx++] = cx; data[idx++] = cy;
      data[idx++] = r; data[idx++] = g; data[idx++] = b; data[idx++] = a;
    };

    for (let i = 0; i < this.boids.length; i++) {
      const b = this.boids[i];
      const ang = Math.atan2(b.vv, b.vu);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const flap = Math.sin(b.wingPhase);
      const s = b.size;
      const alpha = Math.max(0, Math.min(1, b.age / 0.35) * Math.min(1, (b.maxAge - b.age) / 2.2) * 0.88);
      const goldMix = Math.exp(-b.age * 1.4) * 0.65;
      const cr = 0.24 + b.tone * 0.08 + goldMix * 0.64;
      const cg = 0.28 + b.tone * 0.09 + goldMix * 0.50;
      const cb = 0.21 + b.tone * 0.05 + goldMix * 0.22;

      const xform = (lx, ly) => [b.u + (lx * ca - ly * sa), b.v + (lx * sa + ly * ca) * 0.8];
      const nose = xform(s * 0.95, 0), tail = xform(-s * 1.05, 0);
      const midL = xform(s * 0.15, -s * 0.22), midR = xform(s * 0.15, s * 0.22);
      const wingSweep = -s * (0.28 + flap * 0.24);
      const wingSpan = s * (1.28 + Math.abs(flap) * 0.22);
      const tipL = xform(wingSweep, -wingSpan * (0.65 + 0.35 * flap));
      const tipR = xform(wingSweep,  wingSpan * (0.65 - 0.35 * flap));
      const elbowL = xform(s * 0.22, -wingSpan * 0.45);
      const elbowR = xform(s * 0.22,  wingSpan * 0.45);

      pushVert(nose[0], nose[1], cr, cg, cb, alpha);
      pushVert(midL[0], midL[1], cr, cg, cb, alpha);
      pushVert(tail[0], tail[1], cr, cg, cb, alpha * 0.85);
      pushVert(nose[0], nose[1], cr, cg, cb, alpha);
      pushVert(tail[0], tail[1], cr, cg, cb, alpha * 0.85);
      pushVert(midR[0], midR[1], cr, cg, cb, alpha);

      pushVert(midL[0], midL[1], cr, cg, cb, alpha);
      pushVert(elbowL[0], elbowL[1], cr * 1.08, cg * 1.08, cb * 1.05, alpha);
      pushVert(tail[0], tail[1], cr, cg, cb, alpha * 0.7);
      pushVert(elbowL[0], elbowL[1], cr * 1.08, cg * 1.08, cb * 1.05, alpha);
      pushVert(tipL[0], tipL[1], cr * 1.15, cg * 1.15, cb * 1.08, alpha * 0.78);
      pushVert(midL[0], midL[1], cr, cg, cb, alpha * 0.85);

      pushVert(midR[0], midR[1], cr, cg, cb, alpha);
      pushVert(tail[0], tail[1], cr, cg, cb, alpha * 0.7);
      pushVert(elbowR[0], elbowR[1], cr * 0.92, cg * 0.92, cb * 0.92, alpha);
      pushVert(elbowR[0], elbowR[1], cr * 0.92, cg * 0.92, cb * 0.92, alpha);
      pushVert(midR[0], midR[1], cr, cg, cb, alpha * 0.85);
      pushVert(tipR[0], tipR[1], cr * 0.95, cg * 0.95, cb * 0.95, alpha * 0.78);
    }

    if (idx === 0) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.progBird);
    gl.bindVertexArray(this.triVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.triBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, idx));
    gl.drawArrays(gl.TRIANGLES, 0, idx / 6);
  }

  _renderSmokeRibbons() {
    const gl = this.gl;
    let idx = 0;
    const data = this.triData;
    const pushVert = (u, v, r, g, b, a) => {
      if (idx + 6 > data.length) return;
      const [cx, cy] = this._paintToClip(u, v);
      data[idx++] = cx; data[idx++] = cy;
      data[idx++] = r; data[idx++] = g; data[idx++] = b; data[idx++] = a;
    };

    for (let i = 0; i < this.smokeRibbons.length; i++) {
      const r = this.smokeRibbons[i];
      const lifeFade = Math.sin(Math.min(1, r.age / r.life) * Math.PI);
      if (lifeFade < 0.02) continue;
      const pts = r.pts;
      for (let s = 0; s < pts.length - 1; s++) {
        const p0 = pts[s], p1 = pts[s + 1];
        const t0 = s / (pts.length - 1), t1 = (s + 1) / (pts.length - 1);
        const du = p1.u - p0.u, dv = p1.v - p0.v, len = Math.hypot(du, dv) + 0.0001;
        const nx = -dv / len, ny = du / len;
        const w0 = r.width * Math.sin(t0 * Math.PI), w1 = r.width * Math.sin(t1 * Math.PI);
        const a0 = r.alpha * lifeFade * Math.sin(t0 * Math.PI), a1 = r.alpha * lifeFade * Math.sin(t1 * Math.PI);
        const cr = 0.90, cg = 0.87, cb = 0.79;
        pushVert(p0.u + nx * w0, p0.v + ny * w0, cr, cg, cb, a0);
        pushVert(p0.u - nx * w0, p0.v - ny * w0, cr, cg, cb, a0);
        pushVert(p1.u + nx * w1, p1.v + ny * w1, cr, cg, cb, a1);
        pushVert(p0.u - nx * w0, p0.v - ny * w0, cr, cg, cb, a0);
        pushVert(p1.u - nx * w1, p1.v - ny * w1, cr, cg, cb, a1);
        pushVert(p1.u + nx * w1, p1.v + ny * w1, cr, cg, cb, a1);
      }
    }

    if (idx === 0) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.progBird);
    gl.bindVertexArray(this.triVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.triBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, idx));
    gl.drawArrays(gl.TRIANGLES, 0, idx / 6);
  }

  _renderPollen() {
    const gl = this.gl;
    let idx = 0;
    const data = this.partData, dpr = this.dpr;
    for (let i = 0; i < this.pollen.length; i++) {
      const p = this.pollen[i];
      const [cx, cy] = this._paintToClip(p.u, p.v);
      const pulse = 0.45 + 0.35 * Math.sin(this.time * 1.1 + p.phase);
      data[idx++] = cx; data[idx++] = cy; data[idx++] = p.size * dpr;
      data[idx++] = 0.96; data[idx++] = 0.91; data[idx++] = 0.72;
      data[idx++] = pulse * (0.48 + this.hillHold * 0.28); data[idx++] = 0.0;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.progParticle);
    gl.bindVertexArray(this.partVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, idx));
    gl.drawArrays(gl.POINTS, 0, idx / 8);
  }

  _renderBreathParticles() {
    const gl = this.gl;
    let idx = 0;
    const data = this.partData, dpr = this.dpr, waterline = 0.805;

    const push = (u, v, size, r, g, b, a, kind) => {
      if (idx + 8 > data.length) return;
      const [cx, cy] = this._paintToClip(u, v);
      data[idx++] = cx; data[idx++] = cy; data[idx++] = size * dpr;
      data[idx++] = r; data[idx++] = g; data[idx++] = b; data[idx++] = a; data[idx++] = kind;
    };

    for (let i = 0; i < this.breathParticles.length; i++) {
      const p = this.breathParticles[i];
      const t = p.age / p.life;
      const env = Math.sin(Math.min(1, t) * Math.PI);
      if (env < 0.02) continue;
      if (p.isStar) {
        const twinkle = 0.55 + 0.45 * Math.sin(this.time * 4.2 + p.seed * 6.0);
        const a = env * twinkle * (0.68 + this.exhaleEnergy * 0.32);
        push(p.u, p.v, p.size * 1.25, 1.0, 0.95, 0.76, a, 1.0);
        const rv = waterline + (waterline - p.v) * 0.26;
        if (rv < 0.99) push(p.u + Math.sin(this.time * 2.2 + rv * 60.0) * 0.009, rv, p.size * 1.1, 0.94, 0.88, 0.68, a * 0.62, 1.0);
      } else {
        const a = env * (0.12 + this.exhaleEnergy * 0.11);
        push(p.u, p.v, p.size * (0.75 + t * 0.95), 0.86, 0.90, 0.78, a, 0.0);
        const rv = waterline + (waterline - p.v) * 0.24;
        if (rv < 0.99) push(p.u + Math.sin(this.time * 1.8 + rv * 48.0) * 0.012, rv, p.size * 0.85, 0.74, 0.82, 0.68, a * 0.58, 0.0);
      }
    }

    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      const glow = Math.pow(0.5 + 0.5 * Math.sin(f.phase), 2.0);
      const a = 0.22 + glow * 0.76;
      push(f.u, f.v, f.size * (0.85 + glow * 0.55), 1.0, 0.88, 0.50, a, 2.0);
      const rv = waterline + (waterline - f.v) * 0.28;
      if (rv < 0.99) push(f.u + Math.sin(this.time * 2.4 + f.phase) * 0.010, rv, f.size * 1.05, 0.96, 0.82, 0.46, a * 0.60, 2.0);
    }

    for (let i = 0; i < this.moths.length; i++) {
      const m = this.moths[i];
      const flutter = 0.76 + 0.24 * Math.abs(Math.sin(m.phase));
      push(m.u, m.v, m.size * 1.12 * flutter, 0.96, 0.93, 0.84, 0.76, 3.0);
      const rv = waterline + (waterline - m.v) * 0.26;
      if (rv < 0.99) push(m.u + Math.sin(this.time * 2.1 + i) * 0.009, rv, m.size * 0.9 * flutter, 0.85, 0.86, 0.74, 0.46, 3.0);
    }

    if (idx === 0) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.useProgram(this.progParticle);
    gl.bindVertexArray(this.partVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, idx));
    gl.drawArrays(gl.POINTS, 0, idx / 8);
  }
}

window.FrogWebGLEngine = FrogWebGLEngine;
