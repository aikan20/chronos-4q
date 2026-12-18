/* ==========================================================================
   CHRONOS 4Q — 3D聖域コアエンジン (world-core.js)
   ファイル 4 / 6:
   - Three.js r128 完全互換（outputEncoding / PCFSoftShadowMap / 非互換API不使用）
   - カスタムGLSL星雲スカイドーム（集中/深淵/休憩/就寝/授業の5状態連動）
   - 放射グラデぼかし丸粒子テクスチャ（四角い粒子の完全排除）
   - 4象限大理石＋バンプマップ基礎・矢印スクロール街道・Q2水晶・Q4天球儀
   - 立体マント＆杖＆5節マフラーの旅人（紫銀学舎結界＝授業シールド対応）
   - 守護天使12種族×5段階成長・3進法無限位取り神格（最大14枚翼＆多層軌道）
   - InstancedMesh 神核オーブ（同時表示上限キャップからの溢れを凝縮表示）
   - iPad 4:3 自動引き安全カメラ・2本指ピンチズーム・ランドマーク拡張API
   ========================================================================== */

(function (global) {
  'use strict';

  /**
   * 3D聖域コントローラーを初期化するファクトリ関数
   * @param {Object} options - { canvasId, fallbackId, onSignboardTap, onCompanionTap, getInitialSnapshot }
   */
  function createWorld(options) {
    const opts = options || {};
    const canvas = document.getElementById(opts.canvasId || 'world-canvas');
    const fallbackEl = document.getElementById(opts.fallbackId || 'webgl-fallback');
    const Data = global.ChronosData;

    const callbacks = {
      onSignboardTap: typeof opts.onSignboardTap === 'function' ? opts.onSignboardTap : null,
      onCompanionTap: typeof opts.onCompanionTap === 'function' ? opts.onCompanionTap : null
    };

    // WebGL非対応時の安全なスタブ（タイマー・同期・モーダルは一切停止させない）
    function createStub() {
      if (fallbackEl) fallbackEl.classList.remove('hidden');
      return {
        available: false,
        scene: null,
        camera: null,
        renderer: null,
        textures: {},
        materials: {},
        helpers: {},
        registerLandmark: function () {},
        unregisterLandmark: function () {},
        refreshContent: function () {},
        rebuildCompanionSquad: function (totalTasks, cap) {
          return Data ? Data.computeCompanionRoster(totalTasks, cap) : null;
        },
        triggerEvolutionBurst: function () {},
        setCameraPreset: function () {},
        getCameraPreset: function () { return 'sketch'; },
        onResize: function () {},
        updateFrame: function () {},
        getLastRoster: function () { return null; },
        setCallbacks: function (cb) {
          if (cb && cb.onSignboardTap) callbacks.onSignboardTap = cb.onSignboardTap;
          if (cb && cb.onCompanionTap) callbacks.onCompanionTap = cb.onCompanionTap;
        }
      };
    }

    if (!canvas || typeof THREE === 'undefined' || !Data) {
      return createStub();
    }

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance'
      });
    } catch (err) {
      console.error('[CHRONOS 4Q] WebGL initialization failed:', err);
      return createStub();
    }

    // Three.js r128 互換設定（outputColorSpace / SRGBColorSpace は使用しない）
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(global.innerWidth, global.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const maxAniso = Math.min(8, (renderer.capabilities && renderer.capabilities.getMaxAnisotropy) ? renderer.capabilities.getMaxAnisotropy() : 1);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x030614);
    scene.fog = new THREE.FogExp2(0x050919, 0.014);

    const camera = new THREE.PerspectiveCamera(45, Math.max(0.5, global.innerWidth / Math.max(1, global.innerHeight)), 0.1, 280);

    // =========================================================================
    // 1. 共通1行ビルダー＆リソース安全破棄ヘルパー（world-landmarks.js とも共有）
    // =========================================================================
    function addMesh(parent, geo, mat, pos, rot, shadow, scale) {
      const mesh = new THREE.Mesh(geo, mat);
      if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
      if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
      if (scale !== undefined) {
        if (typeof scale === 'number') mesh.scale.setScalar(scale);
        else mesh.scale.set(scale[0], scale[1], scale[2]);
      }
      if (shadow) {
        mesh.castShadow = shadow === true || shadow === 'cast' || shadow === 'both';
        mesh.receiveShadow = shadow === 'receive' || shadow === 'both';
      }
      if (parent) parent.add(mesh);
      return mesh;
    }

    function wrapTextLine(ctx, text, maxWidth) {
      const chars = Array.from(String(text || ''));
      let line = '';
      for (let i = 0; i < chars.length; i++) {
        const test = line + chars[i];
        if (ctx.measureText(test).width > maxWidth) return line + '…';
        line = test;
      }
      return line;
    }

    function disposeList(list) {
      for (let i = 0; i < list.length; i++) {
        try {
          if (list[i] && typeof list[i].dispose === 'function') list[i].dispose();
        } catch (e) {}
      }
      list.length = 0;
    }

    // 動的スクラッチ変数（animate ループ内での new 生成をゼロにする）
    const _scratchVecA = new THREE.Vector3();
    const _scratchVecB = new THREE.Vector3();
    const _scratchColor = new THREE.Color();
    const _scratchDummy = new THREE.Object3D();

    // =========================================================================
    // 2. プロシージャル・テクスチャ工場（ぼかし丸光粒・矢印街道・大理石・魔法陣）
    // =========================================================================
    function makeGlowTexture(inner, mid, outer) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
      g.addColorStop(0, inner);
      g.addColorStop(0.28, mid);
      g.addColorStop(1, outer);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(c);
      return tex;
    }

    const softDotTex = makeGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.52)', 'rgba(255,255,255,0)');
    const glowGoldTex = makeGlowTexture('rgba(255,253,235,1)', 'rgba(251,191,36,0.48)', 'rgba(245,158,11,0)');
    const glowCyanTex = makeGlowTexture('rgba(235,251,255,1)', 'rgba(56,189,248,0.48)', 'rgba(2,132,199,0)');
    const glowRoseTex = makeGlowTexture('rgba(255,235,240,1)', 'rgba(244,63,94,0.52)', 'rgba(136,19,55,0)');
    const glowVioletTex = makeGlowTexture('rgba(248,240,255,1)', 'rgba(167,139,250,0.50)', 'rgba(76,29,149,0)');
    const glowIndigoTex = makeGlowTexture('rgba(238,242,255,1)', 'rgba(129,140,248,0.52)', 'rgba(55,48,163,0)');
    const glowEmeraldTex = makeGlowTexture('rgba(236,253,245,1)', 'rgba(52,211,153,0.48)', 'rgba(4,120,87,0)');

    function makeGlowSprite(tex, scale, opacity) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: opacity === undefined ? 0.85 : opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const sp = new THREE.Sprite(mat);
      sp.scale.set(scale, scale, 1);
      return sp;
    }

    function glowTexForHex(hex) {
      if (hex === 0x38bdf8 || hex === 0x22d3ee || hex === 0x60a5fa || hex === 0x2563eb) return glowCyanTex;
      if (hex === 0xf43f5e || hex === 0xfb7185) return glowRoseTex;
      if (hex === 0x34d399 || hex === 0x10b981 || hex === 0x2dd4bf) return glowEmeraldTex;
      if (hex === 0xc084fc || hex === 0xa78bfa || hex === 0x8b5cf6 || hex === 0x818cf8 || hex === 0x6366f1) return glowVioletTex;
      return glowGoldTex;
    }

    // 4象限大理石・金象嵌・バンプマップ生成
    function makeTileTextures(baseHex, midHex, veinHex, inlayHex, cornerGlyph) {
      const size = 512;
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const ctx = c.getContext('2d');
      const b = document.createElement('canvas');
      b.width = size; b.height = size;
      const bctx = b.getContext('2d');

      const grad = ctx.createRadialGradient(256, 256, 36, 256, 256, 380);
      grad.addColorStop(0, midHex);
      grad.addColorStop(1, baseHex);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      bctx.fillStyle = '#808080';
      bctx.fillRect(0, 0, size, size);

      // 大理石脈模様（疑似乱数で再現性のある高品位な模様）
      let seed = cornerGlyph.charCodeAt(0) * 197;
      function rand() {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      }

      ctx.save();
      for (let i = 0; i < 46; i++) {
        let vx = rand() * size;
        let vy = rand() * size;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        bctx.beginPath();
        bctx.moveTo(vx, vy);
        for (let s = 0; s < 5; s++) {
          vx += (rand() - 0.5) * 90;
          vy += (rand() - 0.5) * 90;
          ctx.lineTo(vx, vy);
          bctx.lineTo(vx, vy);
        }
        ctx.strokeStyle = veinHex;
        ctx.globalAlpha = 0.06 + rand() * 0.08;
        ctx.lineWidth = 1 + rand() * 2.4;
        ctx.stroke();

        bctx.strokeStyle = i % 2 === 0 ? '#656565' : '#969696';
        bctx.globalAlpha = 0.22;
        bctx.lineWidth = 1.5;
        bctx.stroke();
      }
      ctx.restore();

      // 目地
      ctx.strokeStyle = 'rgba(0,0,0,0.40)';
      ctx.lineWidth = 3;
      bctx.strokeStyle = '#303030';
      bctx.lineWidth = 5;
      for (let g = 1; g < 4; g++) {
        const p = (size / 4) * g;
        ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
        bctx.beginPath(); bctx.moveTo(p, 0); bctx.lineTo(p, size); bctx.stroke();
        bctx.beginPath(); bctx.moveTo(0, p); bctx.lineTo(size, p); bctx.stroke();
      }

      // 金象嵌フレーム＆天文学コンパス円
      ctx.strokeStyle = inlayHex;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 6;
      ctx.strokeRect(18, 18, size - 36, size - 36);
      ctx.globalAlpha = 0.34;
      ctx.lineWidth = 2;
      ctx.strokeRect(32, 32, size - 64, size - 64);

      bctx.strokeStyle = '#dadada';
      bctx.globalAlpha = 0.85;
      bctx.lineWidth = 6;
      bctx.strokeRect(18, 18, size - 36, size - 36);

      ctx.globalAlpha = 0.26;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(256, 256, 156, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(256, 256, 118, 0, Math.PI * 2); ctx.stroke();
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(256 + Math.cos(ang) * 118, 256 + Math.sin(ang) * 118);
        ctx.lineTo(256 + Math.cos(ang) * 156, 256 + Math.sin(ang) * 156);
        ctx.stroke();
      }

      // 四隅ダイヤ装飾＆ローマ数字透かし
      ctx.fillStyle = inlayHex;
      ctx.globalAlpha = 0.78;
      [[32, 32], [size - 32, 32], [32, size - 32], [size - 32, size - 32]].forEach(function (pt) {
        ctx.save(); ctx.translate(pt[0], pt[1]); ctx.rotate(Math.PI / 4);
        ctx.fillRect(-7, -7, 14, 14);
        ctx.restore();
      });

      ctx.globalAlpha = 0.16;
      ctx.font = 'bold 42px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cornerGlyph, 256, 256);

      const map = new THREE.CanvasTexture(c);
      map.encoding = THREE.sRGBEncoding;
      map.anisotropy = maxAniso;
      const bumpMap = new THREE.CanvasTexture(b);
      bumpMap.anisotropy = maxAniso;
      return { map: map, bumpMap: bumpMap };
    }

    // 矢印（シェブロン）模様スクロール街道テクスチャ
    function makeHighwayTexture(bgTop, bgBot, trimHex, chevHex) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 512;
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, 256, 0);
      g.addColorStop(0, trimHex);
      g.addColorStop(0.08, bgTop);
      g.addColorStop(0.5, bgBot);
      g.addColorStop(0.92, bgTop);
      g.addColorStop(1, trimHex);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 512);

      ctx.fillStyle = trimHex;
      ctx.fillRect(0, 0, 12, 512);
      ctx.fillRect(244, 0, 12, 512);

      ctx.strokeStyle = chevHex;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let y = 32; y < 512; y += 64) {
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(46, y + 26);
        ctx.lineTo(128, y - 6);
        ctx.lineTo(210, y + 26);
        ctx.stroke();

        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(28, y + 40);
        ctx.lineTo(228, y + 40);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 3.2);
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = maxAniso;
      return tex;
    }

    // 精密天文学曼荼羅・魔法陣テクスチャ
    function makeMandalaTexture(primaryHex, secondaryHex, bgAlpha) {
      const size = 512;
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, size, size);

      if (bgAlpha > 0) {
        const bg = ctx.createRadialGradient(256, 256, 20, 256, 256, 250);
        bg.addColorStop(0, `rgba(15, 23, 42, ${bgAlpha})`);
        bg.addColorStop(1, `rgba(2, 6, 23, ${bgAlpha * 0.9})`);
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(256, 256, 250, 0, Math.PI * 2); ctx.fill();
      }

      ctx.translate(256, 256);
      ctx.strokeStyle = primaryHex;
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, 0, 236, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, 212, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 146, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 82, 0, Math.PI * 2); ctx.stroke();

      for (let i = 0; i < 72; i++) {
        const ang = (i / 72) * Math.PI * 2;
        const inner = i % 6 === 0 ? 186 : i % 3 === 0 ? 198 : 204;
        ctx.lineWidth = i % 6 === 0 ? 3.5 : 1.5;
        ctx.strokeStyle = i % 6 === 0 ? primaryHex : secondaryHex;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
        ctx.lineTo(Math.cos(ang) * 212, Math.sin(ang) * 212);
        ctx.stroke();
      }

      ctx.strokeStyle = secondaryHex;
      ctx.lineWidth = 2.5;
      for (let s = 0; s < 3; s++) {
        ctx.save();
        ctx.rotate((s * Math.PI) / 6);
        ctx.strokeRect(-102, -102, 204, 204);
        ctx.restore();
      }

      ctx.fillStyle = primaryHex;
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2;
        ctx.save();
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(236, 0); ctx.lineTo(222, -8); ctx.lineTo(212, 0); ctx.lineTo(222, 8);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }

      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = maxAniso;
      return tex;
    }

    function makeFlutedMarbleTexture() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 512;
      const ctx = c.getContext('2d');
      for (let x = 0; x < 256; x++) {
        const f = 0.5 + 0.5 * Math.cos((x / 256) * Math.PI * 2 * 12);
        const v = Math.floor(210 + f * 38);
        ctx.fillStyle = `rgb(${v}, ${v - 2}, ${Math.min(255, v + 3)})`;
        ctx.fillRect(x, 0, 1, 512);
      }
      ctx.fillStyle = 'rgba(217, 165, 58, 0.58)';
      ctx.fillRect(0, 64, 256, 8);
      ctx.fillRect(0, 440, 256, 10);
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = maxAniso;
      return tex;
    }

    const marbleTex = makeFlutedMarbleTexture();
    const originDialTex = makeMandalaTexture('#fbbf24', '#94a3b8', 0.86);
    const goldenMandalaTex = makeMandalaTexture('#fef08a', '#f59e0b', 0.0);
    const astralMandalaTex = makeMandalaTexture('#bae6fd', '#818cf8', 0.0);
    const violetMandalaTex = makeMandalaTexture('#e9d5ff', '#8b5cf6', 0.0);

    // 共有マテリアルライブラリ
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, emissive: 0x78350f, emissiveIntensity: 0.22, metalness: 0.9, roughness: 0.22 });
    const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.26, roughness: 0.72 });
    const ivoryMarbleMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, map: marbleTex, roughness: 0.34, metalness: 0.14 });
    const obsidianMat = new THREE.MeshStandardMaterial({ color: 0x0a0d17, emissive: 0x3b0720, emissiveIntensity: 0.22, roughness: 0.24, metalness: 0.78 });
    const axisMat = new THREE.MeshStandardMaterial({ color: 0xca9a3b, emissive: 0x78350f, emissiveIntensity: 0.20, metalness: 0.88, roughness: 0.24 });

    // =========================================================================
    // 3. カスタムGLSL 宇宙星雲スカイドーム ＆ ぼかし丸星空（5状態連動）
    // =========================================================================
    const skyUniforms = {
      uTime: { value: 0 },
      uFocus: { value: 0 },
      uAbyss: { value: 1 },
      uSleep: { value: 0 },
      uClass: { value: 0 },
      uBreak: { value: 0 }
    };

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uFocus;
        uniform float uAbyss;
        uniform float uSleep;
        uniform float uClass;
        uniform float uBreak;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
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
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = p * 2.04 + vec2(1.7, 9.2);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);

          vec3 zenith = vec3(0.015, 0.025, 0.075);
          vec3 midSky = vec3(0.05, 0.065, 0.16);
          vec3 horizon = vec3(0.11, 0.085, 0.19);
          vec3 col = mix(horizon, midSky, smoothstep(0.35, 0.65, h));
          col = mix(col, zenith, smoothstep(0.60, 0.96, h));

          vec2 uv = d.xz / (abs(d.y) + 0.45);
          float n1 = fbm(uv * 1.15 + vec2(uTime * 0.008, -uTime * 0.005));
          float n2 = fbm(uv * 2.30 - vec2(uTime * 0.006, uTime * 0.009));
          float nebula = smoothstep(0.38, 0.85, n1 * 0.7 + n2 * 0.4) * smoothstep(0.05, 0.55, d.y + 0.25);
          col += mix(vec3(0.14, 0.22, 0.48), vec3(0.30, 0.15, 0.42), n2) * nebula * 0.44;

          vec2 dxz = d.xz / max(0.0001, length(d.xz));
          float q1Align = max(0.0, dot(dxz, normalize(vec2(1.0, -1.0))));
          float q1Glow = pow(q1Align, 3.0) * smoothstep(-0.15, 0.34, d.y) * smoothstep(0.78, 0.05, d.y);
          col += vec3(0.92, 0.62, 0.20) * q1Glow * (0.24 + uFocus * 0.30);

          float q3Align = max(0.0, dot(dxz, normalize(vec2(-1.0, 1.0))));
          float q3Glow = pow(q3Align, 3.2) * smoothstep(-0.2, 0.28, d.y) * smoothstep(0.68, 0.0, d.y);
          col += vec3(0.88, 0.14, 0.32) * q3Glow * (0.20 + uAbyss * 0.26);

          // 就寝シールド: 静かな蒼銀の夜空へ
          col = mix(col, col * vec3(0.65, 0.85, 1.25) + vec3(0.02, 0.08, 0.20) * nebula, uSleep * 0.55);
          // 授業シールド: 凛とした紫銀の学舎空へ
          col = mix(col, col * vec3(0.82, 0.76, 1.26) + vec3(0.12, 0.07, 0.26) * nebula, uClass * 0.52);
          // 休憩結界: 穏やかな翡翠オーラ
          col += vec3(0.03, 0.14, 0.11) * nebula * uBreak * 0.65;

          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(110, 36, 28), skyMat));

    // ぼかし丸テクスチャ星フィールド
    const starCount = 600;
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const starPalette = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xfef08a),
      new THREE.Color(0xbae6fd),
      new THREE.Color(0xe9d5ff)
    ];
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 1.45 - 0.45);
      const r = 56 + Math.random() * 38;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const col = starPalette[i % starPalette.length];
      starColors[i * 3] = col.r;
      starColors[i * 3 + 1] = col.g;
      starColors[i * 3 + 2] = col.b;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    const starPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        map: softDotTex,
        size: 0.82,
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    );
    scene.add(starPoints);

    // =========================================================================
    // 4. 三点照明＋聖域アクセントライト（ソフトシャドウ対応）
    // =========================================================================
    scene.add(new THREE.HemisphereLight(0xc7d8ff, 0x160f2e, 0.74));

    const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
    sunLight.position.set(16, 28, 10);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 4;
    sunLight.shadow.camera.far = 76;
    const sBound = 18;
    sunLight.shadow.camera.left = -sBound;
    sunLight.shadow.camera.right = sBound;
    sunLight.shadow.camera.top = sBound;
    sunLight.shadow.camera.bottom = -sBound;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
    rimLight.position.set(-18, 12, -16);
    scene.add(rimLight);

    const monumentLight = new THREE.PointLight(0xfbbf24, 2.5, 34, 1.4);
    monumentLight.position.set(11.0, 5.2, -11.0);
    scene.add(monumentLight);

    const abyssLight = new THREE.PointLight(0xf43f5e, 3.0, 28, 1.4);
    abyssLight.position.set(-8.6, 2.4, 8.6);
    scene.add(abyssLight);

    const crystalLight = new THREE.PointLight(0x38bdf8, 1.65, 18, 1.5);
    crystalLight.position.set(-6.2, 2.5, -6.2);
    scene.add(crystalLight);

    const runnerLight = new THREE.PointLight(0xfef08a, 1.6, 12, 1.8);
    scene.add(runnerLight);

    // =========================================================================
    // 5. 浮遊聖域の基礎盤（4象限大理石・金象嵌・外周星環・矢印街道）
    // =========================================================================
    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    addMesh(stageGroup, new THREE.BoxGeometry(22.6, 0.85, 22.6), darkStoneMat, [0, -0.82, 0], null, 'receive');
    addMesh(stageGroup, new THREE.CylinderGeometry(11.6, 1.4, 5.2, 8), darkStoneMat, [0, -3.85, 0], [0, Math.PI / 8, 0]);
    addMesh(stageGroup, new THREE.TorusGeometry(15.6, 0.16, 10, 8), brassMat, [0, -1.1, 0], [Math.PI / 2, 0, Math.PI / 8]);

    const rimTrimGeo = new THREE.BoxGeometry(22.9, 0.16, 0.22);
    [[0, -11.4, 0], [0, 11.4, 0], [11.4, 0, Math.PI / 2], [-11.4, 0, Math.PI / 2]].forEach(function (r) {
      addMesh(stageGroup, rimTrimGeo, brassMat, [r[0], -0.04, r[1]], [0, r[2], 0]);
    });

    const tileBoxGeo = new THREE.BoxGeometry(10.8, 0.46, 10.8);
    const qSpecs = [
      { x: 5.5, z: -5.5, tex: makeTileTextures('#161b2e', '#26293f', '#fbbf24', '#d9a441', 'I') },
      { x: -5.5, z: -5.5, tex: makeTileTextures('#0c1e33', '#163554', '#7dd3fc', '#38bdf8', 'II') },
      { x: -5.5, z: 5.5, tex: makeTileTextures('#1c0d19', '#2e1226', '#fb7185', '#e11d48', 'III') },
      { x: 5.5, z: 5.5, tex: makeTileTextures('#181330', '#271e4c', '#c4b5fd', '#a78bfa', 'IV') }
    ];
    qSpecs.forEach(function (qs) {
      const mat = new THREE.MeshStandardMaterial({
        map: qs.tex.map,
        bumpMap: qs.tex.bumpMap,
        bumpScale: 0.08,
        roughness: 0.42,
        metalness: 0.32
      });
      addMesh(stageGroup, tileBoxGeo, mat, [qs.x, -0.22, qs.z], null, 'receive');
    });

    // X / Z 軸の真鍮インレイ帯 ＋ 原点マンダラ文字盤
    addMesh(stageGroup, new THREE.BoxGeometry(22.6, 0.05, 0.20), axisMat, [0, 0.015, 0]);
    addMesh(stageGroup, new THREE.BoxGeometry(0.20, 0.05, 22.6), axisMat, [0, 0.015, 0]);

    const originDial = addMesh(
      stageGroup,
      new THREE.CircleGeometry(2.15, 64),
      new THREE.MeshBasicMaterial({ map: originDialTex, transparent: true, opacity: 0.92 }),
      [0, 0.032, 0],
      [-Math.PI / 2, 0, 0]
    );
    addMesh(stageGroup, new THREE.TorusGeometry(2.15, 0.045, 10, 64), brassMat, [0, 0.035, 0], [Math.PI / 2, 0, 0]);

    // 外周天球リング ＋ 浮遊岩塊
    const outerRing1 = addMesh(
      scene,
      new THREE.TorusGeometry(22.6, 0.09, 10, 128),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0x92400e, emissiveIntensity: 0.34, metalness: 0.9, roughness: 0.25, transparent: true, opacity: 0.42 }),
      [0, -0.45, 0],
      [Math.PI / 2, 0, 0]
    );
    const outerRing2 = addMesh(
      scene,
      new THREE.TorusGeometry(25.8, 0.06, 8, 128),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.20 }),
      [0, -0.95, 0],
      [Math.PI / 2, 0.08, 0]
    );

    const shardGeo = new THREE.DodecahedronGeometry(0.55, 0);
    const floatingShards = [];
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + 0.25;
      const rad = 20.5 + (i % 3) * 3.2;
      const sc = 0.72 + (i % 3) * 0.42;
      const shard = addMesh(
        scene,
        shardGeo,
        i % 2 === 0 ? darkStoneMat : obsidianMat,
        [Math.cos(ang) * rad, -1.8 + Math.sin(i * 1.9) * 2.5, Math.sin(ang) * rad],
        [i * 0.4, i * 0.9, i * 0.2],
        false,
        [sc, sc * (1.4 + (i % 2) * 0.7), sc]
      );
      floatingShards.push({ mesh: shard, baseY: shard.position.y, speed: 0.48 + (i % 4) * 0.16, phase: i * 1.1 });
    }

    // 黄金＆深淵の矢印（シェブロン）スクロール街道
    const goldenRoadTex = makeHighwayTexture('#2b1908', '#542d09', '#fbbf24', '#fef08a');
    const abyssRoadTex = makeHighwayTexture('#260714', '#480b23', '#e11d48', '#fb7185');

    const goldenRoad = addMesh(
      stageGroup,
      new THREE.PlaneGeometry(1.75, 11.4),
      new THREE.MeshStandardMaterial({ map: goldenRoadTex, emissive: 0xf59e0b, emissiveMap: goldenRoadTex, emissiveIntensity: 0.68, roughness: 0.28, metalness: 0.55 }),
      [4.15, 0.036, -4.15],
      [-Math.PI / 2, 0, -Math.PI / 4],
      'receive'
    );
    const abyssRoad = addMesh(
      stageGroup,
      new THREE.PlaneGeometry(1.75, 11.2),
      new THREE.MeshStandardMaterial({ map: abyssRoadTex, emissive: 0xe11d48, emissiveMap: abyssRoadTex, emissiveIntensity: 0.58, roughness: 0.40, metalness: 0.35 }),
      [-4.05, 0.034, 4.05],
      [-Math.PI / 2, 0, -Math.PI / 4],
      'receive'
    );

    // 街道ゲート（4等分マイルストーン）
    const wpBarGeo = new THREE.BoxGeometry(2.05, 0.07, 0.14);
    const wpPostGeo = new THREE.CylinderGeometry(0.06, 0.09, 0.42, 8);
    const wpGoalMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    for (let i = 1; i <= 4; i++) {
      const frac = i / 4;
      addMesh(stageGroup, wpBarGeo, i === 4 ? wpGoalMat : brassMat, [frac * 7.8, 0.055, -frac * 7.8], [0, -Math.PI / 4, 0]);
      [-1.08, 1.08].forEach(function (off) {
        const px = frac * 7.8 + off * 0.7071;
        const pz = -frac * 7.8 + off * 0.7071;
        addMesh(stageGroup, wpPostGeo, brassMat, [px, 0.21, pz], null, 'cast');
        const tip = makeGlowSprite(glowGoldTex, 0.56, i === 4 ? 0.96 : 0.65);
        tip.position.set(px, 0.48, pz);
        stageGroup.add(tip);
      });
    }

    // =========================================================================
    // 6. Q2 蒼晶の泉（-6.2, -6.2）＆ Q4 真鍮天球儀天文台（+6.5, +6.5）
    // =========================================================================
    const q2Group = new THREE.Group();
    q2Group.position.set(-6.2, 0, -6.2);
    scene.add(q2Group);
    addMesh(q2Group, new THREE.TorusGeometry(2.55, 0.14, 12, 48), brassMat, [0, 0.08, 0], [Math.PI / 2, 0, 0]);
    addMesh(
      q2Group,
      new THREE.CircleGeometry(2.5, 48),
      new THREE.MeshPhysicalMaterial({ color: 0x0c4a6e, emissive: 0x0284c7, emissiveIntensity: 0.45, roughness: 0.08, metalness: 0.6, clearcoat: 1.0 }),
      [0, 0.05, 0],
      [-Math.PI / 2, 0, 0]
    );

    const q2Cluster = new THREE.Group();
    const crysOuterMat = new THREE.MeshPhysicalMaterial({ color: 0x7dd3fc, emissive: 0x0369a1, emissiveIntensity: 0.48, roughness: 0.08, metalness: 0.25, clearcoat: 1.0, transparent: true, opacity: 0.82 });
    const crysCoreMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    [
      [0, 0, 4.3, 0.56, 0.04, -0.05],
      [0.95, 0.55, 2.8, 0.36, 0.22, -0.25],
      [-1.05, 0.62, 3.1, 0.40, 0.18, 0.28],
      [0.35, -1.1, 2.4, 0.34, -0.26, -0.14],
      [-0.55, -0.85, 2.1, 0.28, -0.20, 0.22],
      [1.55, -0.35, 1.65, 0.24, -0.12, -0.45],
      [-1.6, -0.25, 1.5, 0.24, 0.14, 0.46]
    ].forEach(function (s, idx) {
      const g = new THREE.Group();
      addMesh(g, new THREE.CylinderGeometry(s[3] * 0.65, s[3], s[2] * 0.72, 6), crysOuterMat, [0, s[2] * 0.36, 0], null, 'cast');
      addMesh(g, new THREE.ConeGeometry(s[3] * 0.65, s[2] * 0.35, 6), crysOuterMat, [0, s[2] * 0.89, 0]);
      addMesh(g, new THREE.OctahedronGeometry(s[3] * 0.34, 0), crysCoreMat, [0, s[2] * 0.45, 0], null, false, [1, s[2] * 0.75, 1]);
      g.position.set(s[0], 0.04, s[1]);
      g.rotation.set(s[4], idx * 0.7, s[5]);
      q2Cluster.add(g);
    });
    const q2Glow = makeGlowSprite(glowCyanTex, 5.2, 0.65);
    q2Glow.position.set(0, 2.2, 0);
    q2Cluster.add(q2Glow);
    q2Group.add(q2Cluster);

    const armBaseGroup = new THREE.Group();
    armBaseGroup.position.set(6.5, 0, 6.5);
    scene.add(armBaseGroup);
    addMesh(armBaseGroup, new THREE.CylinderGeometry(2.0, 2.35, 0.38, 12), darkStoneMat, [0, 0.19, 0], null, 'receive');
    addMesh(armBaseGroup, new THREE.CylinderGeometry(0.45, 0.85, 1.35, 12), brassMat, [0, 0.95, 0], null, 'cast');
    addMesh(
      armBaseGroup,
      new THREE.PlaneGeometry(4.8, 4.8),
      new THREE.MeshBasicMaterial({ map: astralMandalaTex, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
      [0, 0.04, 0],
      [-Math.PI / 2, 0, 0]
    );
    const armSphereGroup = new THREE.Group();
    armSphereGroup.position.set(0, 3.05, 0);
    const armMatViolet = new THREE.MeshStandardMaterial({ color: 0xc4b5fd, emissive: 0x6d28d9, emissiveIntensity: 0.45, metalness: 0.85, roughness: 0.18 });
    addMesh(armSphereGroup, new THREE.TorusGeometry(1.95, 0.06, 12, 64), brassMat);
    const armR2 = addMesh(armSphereGroup, new THREE.TorusGeometry(1.52, 0.05, 12, 56), armMatViolet, null, [Math.PI / 3, 0, 0]);
    const armR3 = addMesh(armSphereGroup, new THREE.TorusGeometry(1.08, 0.042, 10, 48), brassMat, null, [0, Math.PI / 4, 0]);
    addMesh(armSphereGroup, new THREE.OctahedronGeometry(0.36, 1), new THREE.MeshBasicMaterial({ color: 0xf5f3ff }));
    addMesh(armR2, new THREE.SphereGeometry(0.16, 16, 14), new THREE.MeshBasicMaterial({ color: 0xfef08a }), [1.52, 0, 0]);
    armSphereGroup.add(makeGlowSprite(glowVioletTex, 3.2, 0.72));
    armBaseGroup.add(armSphereGroup);

    // =========================================================================
    // 7. 上昇ボケ光粒 ＆ 深淵への紅蓮エフェクト流（すべて softDotTex）
    // =========================================================================
    const moteCount = 190;
    const moteGeo = new THREE.BufferGeometry();
    const motePos = new Float32Array(moteCount * 3);
    const moteSpeeds = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 38;
      motePos[i * 3 + 1] = Math.random() * 16;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 38;
      moteSpeeds[i] = 0.25 + Math.random() * 0.65;
    }
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteAttr = moteGeo.attributes.position;
    const moteMat = new THREE.PointsMaterial({
      map: softDotTex,
      color: 0xfef08a,
      size: 0.30,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    scene.add(new THREE.Points(moteGeo, moteMat));

    const emberCount = 60;
    const emberGeo = new THREE.BufferGeometry();
    const emberPos = new Float32Array(emberCount * 3);
    const emberPhase = new Float32Array(emberCount);
    for (let i = 0; i < emberCount; i++) emberPhase[i] = i / emberCount;
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberAttr = emberGeo.attributes.position;
    const emberPoints = new THREE.Points(
      emberGeo,
      new THREE.PointsMaterial({ map: softDotTex, color: 0xfb7185, size: 0.36, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    scene.add(emberPoints);

    // =========================================================================
    // 8. 立体マント＆杖＆5節マフラーの旅人（授業・就寝・休憩シールド対応）
    // =========================================================================
    const runnerGroup = new THREE.Group();
    scene.add(runnerGroup);

    const cloakMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x334155, emissiveIntensity: 0.14, roughness: 0.55, metalness: 0.12 });
    const innerRobeMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.2 });

    const tunicPts = [
      new THREE.Vector2(0.46, 0.28),
      new THREE.Vector2(0.32, 0.72),
      new THREE.Vector2(0.24, 1.15),
      new THREE.Vector2(0.34, 1.38),
      new THREE.Vector2(0.18, 1.50)
    ];
    addMesh(runnerGroup, new THREE.LatheGeometry(tunicPts, 18), cloakMat, null, null, 'cast');
    addMesh(runnerGroup, new THREE.TorusGeometry(0.29, 0.055, 10, 24), brassMat, [0, 1.42, 0], [Math.PI / 2, 0, 0]);
    addMesh(runnerGroup, new THREE.TorusGeometry(0.26, 0.04, 8, 24), brassMat, [0, 0.96, 0], [Math.PI / 2, 0, 0]);
    addMesh(runnerGroup, new THREE.SphereGeometry(0.25, 18, 16), cloakMat, [0, 1.72, 0.02], null, 'cast', [0.95, 1.05, 1.08]);
    addMesh(runnerGroup, new THREE.SphereGeometry(0.17, 14, 12), new THREE.MeshBasicMaterial({ color: 0x0b1120 }), [0, 1.70, -0.10]);
    const visorEyes = addMesh(runnerGroup, new THREE.BoxGeometry(0.18, 0.042, 0.05), new THREE.MeshBasicMaterial({ color: 0xfef08a }), [0, 1.72, -0.25]);

    const leftLeg = addMesh(runnerGroup, new THREE.CylinderGeometry(0.08, 0.065, 0.62, 10), innerRobeMat, [-0.12, 0.31, 0], null, 'cast');
    const rightLeg = addMesh(runnerGroup, new THREE.CylinderGeometry(0.08, 0.065, 0.62, 10), innerRobeMat, [0.12, 0.31, 0], null, 'cast');

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.30, 1.36, 0);
    addMesh(leftArmPivot, new THREE.CylinderGeometry(0.065, 0.05, 0.56, 10), cloakMat, [0, -0.24, 0]);
    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.30, 1.36, 0);
    addMesh(rightArmPivot, new THREE.CylinderGeometry(0.065, 0.05, 0.56, 10), cloakMat, [0, -0.24, 0]);
    addMesh(rightArmPivot, new THREE.CylinderGeometry(0.025, 0.02, 1.85, 8), brassMat, [0.04, -0.15, -0.18], [0.22, 0, 0]);
    const staffOrbMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    addMesh(rightArmPivot, new THREE.OctahedronGeometry(0.13, 0), staffOrbMat, [0.04, 0.80, -0.38]);
    const staffHalo = makeGlowSprite(glowGoldTex, 1.35, 0.85);
    staffHalo.position.set(0.04, 0.80, -0.38);
    rightArmPivot.add(staffHalo);
    runnerGroup.add(leftArmPivot, rightArmPivot);

    // 5節の波打つ光るマフラー
    const scarfSegments = [];
    for (let s = 0; s < 5; s++) {
      const seg = addMesh(
        runnerGroup,
        new THREE.BoxGeometry(0.28 - s * 0.03, 0.04, 0.34),
        new THREE.MeshStandardMaterial({
          color: s < 2 ? 0xfbbf24 : 0xfef08a,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.45 + s * 0.08,
          transparent: true,
          opacity: 0.92 - s * 0.1
        })
      );
      scarfSegments.push(seg);
    }

    const runnerMandala = addMesh(
      runnerGroup,
      new THREE.PlaneGeometry(1.55, 1.55),
      new THREE.MeshBasicMaterial({ map: goldenMandalaTex, transparent: true, opacity: 0.82, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      [0, 1.48, 0.36]
    );
    const runnerBaseHalo = addMesh(
      runnerGroup,
      new THREE.RingGeometry(0.58, 0.72, 36),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      [0, 0.05, 0],
      [-Math.PI / 2, 0, 0]
    );

    // カスタムGLSLフレネル結界ドーム（break=翡翠 / sleep=蒼 / class=紫銀）
    const shieldUniforms = {
      uColor: { value: new THREE.Color(0x38bdf8) },
      uTime: { value: 0 },
      uBandFreq: { value: 9.0 }
    };
    const shieldDome = addMesh(
      runnerGroup,
      new THREE.SphereGeometry(1.58, 32, 24),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: shieldUniforms,
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vViewDir;
          varying vec3 vLocalPos;
          void main() {
            vLocalPos = position;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uTime;
          uniform float uBandFreq;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          varying vec3 vLocalPos;
          void main() {
            float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.25);
            float scan = 0.7 + 0.3 * sin(vLocalPos.y * 14.0 - uTime * 3.8);
            float lat = step(0.92, abs(sin(vLocalPos.y * uBandFreq))) * 0.30;
            float alpha = clamp(fres * 0.86 * scan + lat * 0.38, 0.0, 0.92);
            gl_FragColor = vec4(uColor * 1.28, alpha);
          }
        `
      }),
      [0, 1.1, 0]
    );
    shieldDome.visible = false;

    // 授業シールド専用：二重回転の紫銀幾何学リング（就寝シールドの蒼球と一目で差別化）
    const classBarrierRings = new THREE.Group();
    classBarrierRings.position.set(0, 1.12, 0);
    const classRingMat = new THREE.MeshBasicMaterial({
      color: 0xc4b5fd,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const classRingOuter = addMesh(classBarrierRings, new THREE.TorusGeometry(1.78, 0.032, 8, 48), classRingMat, null, [Math.PI / 2, 0, 0]);
    const classRingInner = addMesh(classBarrierRings, new THREE.TorusGeometry(1.58, 0.024, 8, 6), classRingMat, null, [Math.PI / 4, 0.4, 0]);
    classBarrierRings.visible = false;
    runnerGroup.add(classBarrierRings);

    // 旅人の頭上ホログラム（最優先タスク変更時のみ再描画）
    const holoCanvas = document.createElement('canvas');
    holoCanvas.width = 768; holoCanvas.height = 112;
    const holoCtx = holoCanvas.getContext('2d');
    const holoTex = new THREE.CanvasTexture(holoCanvas);
    holoTex.encoding = THREE.sRGBEncoding;
    holoTex.anisotropy = maxAniso;
    const holoSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: holoTex, transparent: true }));
    holoSprite.position.set(0, 2.86, 0);
    holoSprite.scale.set(3.85, 0.56, 1);
    runnerGroup.add(holoSprite);

    let lastHoloText = '__INIT__';
    function refreshRunnerHoloTexture(activeTaskText, force) {
      const clean = String(activeTaskText || '').trim();
      if (!force && clean === lastHoloText) return;
      lastHoloText = clean;
      holoCtx.clearRect(0, 0, 768, 112);
      if (!clean) {
        holoTex.needsUpdate = true;
        return;
      }
      holoCtx.fillStyle = 'rgba(4, 8, 22, 0.84)';
      holoCtx.strokeStyle = 'rgba(251, 191, 36, 0.88)';
      holoCtx.lineWidth = 4;
      holoCtx.fillRect(16, 14, 736, 84);
      holoCtx.strokeRect(16, 14, 736, 84);
      holoCtx.fillStyle = '#fef3c7';
      holoCtx.font = 'bold 34px "Noto Sans JP", sans-serif';
      holoCtx.textAlign = 'center';
      holoCtx.textBaseline = 'middle';
      holoCtx.fillText(wrapTextLine(holoCtx, clean, 680), 384, 57);
      holoTex.needsUpdate = true;
    }

    // 走行トレイル（ぼかし丸光粒）
    const trailCount = 56;
    const trailGeo = new THREE.BufferGeometry();
    const trailPos = new Float32Array(trailCount * 3);
    const trailPhase = new Float32Array(trailCount);
    for (let i = 0; i < trailCount; i++) trailPhase[i] = i / trailCount;
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
    const trailAttr = trailGeo.attributes.position;
    const runnerTrailParticles = new THREE.Points(
      trailGeo,
      new THREE.PointsMaterial({ map: softDotTex, color: 0xfef08a, size: 0.36, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    scene.add(runnerTrailParticles);

    // =========================================================================
    // 9. 守護天使12種族×5段階成長 ＆ 3進法無限神格ビルダー（共有ジオメトリ）
    // =========================================================================
    function createSweptFeatherGeo(length, width) {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.quadraticCurveTo(length * 0.38, width * 1.15, length, width * 0.12);
      s.quadraticCurveTo(length * 0.52, -width * 0.45, 0, -width * 0.18);
      s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: false, curveSegments: 9 });
    }

    function createButterflyWingGeo(length, width) {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.bezierCurveTo(length * 0.3, width * 1.4, length * 1.05, width * 0.95, length * 0.96, width * 0.08);
      s.bezierCurveTo(length * 0.72, -width * 0.52, length * 0.25, -width * 0.42, 0, -width * 0.12);
      s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: false, curveSegments: 10 });
    }

    // 使い回す共有ジオメトリ（rebuild時に絶対に破棄しない）
    const sharedGeo = {
      primaryFeather: createSweptFeatherGeo(0.95, 0.22),
      secondaryFeather: createSweptFeatherGeo(0.72, 0.18),
      tertiaryFeather: createSweptFeatherGeo(0.48, 0.14),
      butterflyWing: createButterflyWingGeo(0.86, 0.34),
      bodySphere: new THREE.SphereGeometry(0.23, 16, 14),
      headSphere: new THREE.SphereGeometry(0.20, 16, 14),
      eyeSphere: new THREE.SphereGeometry(0.030, 8, 8),
      deityCore: new THREE.OctahedronGeometry(0.36, 1),
      deityHead: new THREE.SphereGeometry(0.26, 16, 14),
      coneEar: new THREE.ConeGeometry(0.06, 0.25, 8),
      coneSnout: new THREE.ConeGeometry(0.065, 0.20, 8),
      coneBeak: new THREE.ConeGeometry(0.044, 0.16, 8),
      coneHorn: new THREE.ConeGeometry(0.036, 0.40, 8),
      cylMuzzle: new THREE.CylinderGeometry(0.045, 0.075, 0.22, 8),
      hexShell: new THREE.CylinderGeometry(0.28, 0.31, 0.10, 6),
      haloR1: new THREE.TorusGeometry(0.19, 0.018, 8, 28),
      haloR2: new THREE.TorusGeometry(0.27, 0.014, 8, 28),
      haloR3: new THREE.TorusGeometry(0.35, 0.012, 8, 32),
      maneRing: new THREE.TorusGeometry(0.22, 0.055, 8, 20),
      crescent: new THREE.TorusGeometry(0.11, 0.02, 8, 20, Math.PI * 1.3),
      gemOct: new THREE.OctahedronGeometry(0.072, 0),
      pearlOct: new THREE.OctahedronGeometry(0.08, 0),
      mandalaPlane: new THREE.PlaneGeometry(2.35, 2.35),
      astrolabeR1: new THREE.TorusGeometry(1.18, 0.028, 8, 40),
      astrolabeR2: new THREE.TorusGeometry(1.52, 0.024, 8, 44),
      astrolabeR3: new THREE.TorusGeometry(1.88, 0.020, 8, 48),
      dimCage: new THREE.OctahedronGeometry(1.38, 0)
    };
    const sharedEyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    const sharedGemBrightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    const squadDisposables = []; // 再構築時に安全に dispose() する個別生成リソース一覧

    function trackDisposable(res) {
      if (res && typeof res.dispose === 'function') squadDisposables.push(res);
      return res;
    }

    function createCurvedTail(curvePts, radius, mat) {
      const vecs = curvePts.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); });
      const geo = trackDisposable(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vecs), 10, radius, 7, false));
      return new THREE.Mesh(geo, mat);
    }

    function createWingPivot(sideSign, wingMat, tipMat, scale, isButterfly) {
      const pivot = new THREE.Group();
      const inner = new THREE.Group();
      if (isButterfly) {
        const bw1 = addMesh(inner, sharedGeo.butterflyWing, wingMat, [0, 0.08, 0], [0, 0, 0.24]);
        const bw2 = addMesh(inner, sharedGeo.butterflyWing, tipMat, [0.02, -0.08, 0.03], [0, 0, -0.45], false, 0.72);
        bw1.matrixAutoUpdate = true; bw2.matrixAutoUpdate = true;
      } else {
        addMesh(inner, sharedGeo.primaryFeather, wingMat, [0, 0.06, 0], [0, 0, 0.24]);
        addMesh(inner, sharedGeo.secondaryFeather, tipMat, [0.02, -0.04, 0.03], [0, 0, -0.14]);
        addMesh(inner, sharedGeo.tertiaryFeather, wingMat, [0.02, -0.10, 0.05], [0, 0, -0.52]);
      }
      inner.scale.set(sideSign * scale, scale, scale);
      pivot.add(inner);
      return pivot;
    }

    // 守護天使12種族シルエット構築（5段階ビジュアル変化）
    function buildCompanionAngelMesh(angelData) {
      const species = angelData.species;
      const stage = angelData.stage; // 1..5
      const root = new THREE.Group();
      const isButterfly = species.trait === 'butterfly';

      const bodyMat = trackDisposable(new THREE.MeshPhysicalMaterial({
        color: species.bodyHex,
        emissive: species.accentHex,
        emissiveIntensity: 0.14 + stage * 0.06,
        roughness: 0.24,
        metalness: 0.18,
        clearcoat: 0.75
      }));
      const accentMat = trackDisposable(new THREE.MeshPhysicalMaterial({
        color: species.accentHex,
        emissive: species.accentHex,
        emissiveIntensity: 0.50,
        roughness: 0.15,
        metalness: 0.84,
        clearcoat: 1.0
      }));
      const wingMat = trackDisposable(new THREE.MeshStandardMaterial({
        color: species.wingHex,
        emissive: species.accentHex,
        emissiveIntensity: 0.36,
        roughness: 0.22,
        transparent: true,
        opacity: 0.90,
        side: THREE.DoubleSide
      }));

      const auraSprite = makeGlowSprite(glowTexForHex(species.accentHex), 1.45 + stage * 0.28, 0.44 + stage * 0.04);
      trackDisposable(auraSprite.material);
      root.add(auraSprite);

      // 本体・頭・瞳
      addMesh(root, sharedGeo.bodySphere, bodyMat, null, null, false, species.trait === 'whale' ? [0.95, 0.82, 1.55] : [0.88, 0.88, 1.36]);
      addMesh(root, sharedGeo.headSphere, bodyMat, [0, 0.17, -0.24]);
      addMesh(root, sharedGeo.eyeSphere, sharedEyeMat, [-0.075, 0.19, -0.40]);
      addMesh(root, sharedGeo.eyeSphere, sharedEyeMat, [0.075, 0.19, -0.40]);

      // 種族固有シルエットパーツ（全12種明確に差別化）
      const tailCountByStage = Math.max(1, Math.min(stage, 5));
      switch (species.trait) {
        case 'kitsune':
          addMesh(root, sharedGeo.coneSnout, bodyMat, [0, 0.13, -0.44], [-Math.PI / 2, 0, 0]);
          addMesh(root, sharedGeo.coneEar, accentMat, [-0.10, 0.39, -0.22], [0, 0, 0.14]);
          addMesh(root, sharedGeo.coneEar, accentMat, [0.10, 0.39, -0.22], [0, 0, -0.14]);
          for (let t = 0; t < tailCountByStage; t++) {
            const sp = tailCountByStage === 1 ? 0 : (t - (tailCountByStage - 1) / 2) * 0.20;
            root.add(createCurvedTail([[0, 0.02, 0.24], [sp * 0.7, 0.18, 0.48], [sp * 1.35, 0.46, 0.62]], 0.048, accentMat));
          }
          break;
        case 'owl':
          addMesh(root, sharedGeo.coneBeak, accentMat, [0, 0.14, -0.43], [-Math.PI / 2, 0, 0], false, 0.82);
          addMesh(root, sharedGeo.crescent, accentMat, [0, 0.37, -0.26], [0, 0, -0.5]);
          if (stage >= 2) root.add(createCurvedTail([[0, 0.0, 0.24], [0, 0.06, 0.48]], 0.055, wingMat));
          break;
        case 'wolf':
          addMesh(root, sharedGeo.cylMuzzle, bodyMat, [0, 0.12, -0.44], [-Math.PI / 2, 0, 0]);
          addMesh(root, sharedGeo.coneEar, accentMat, [-0.10, 0.38, -0.20], [0, 0, 0.16]);
          addMesh(root, sharedGeo.coneEar, accentMat, [0.10, 0.38, -0.20], [0, 0, -0.16]);
          root.add(createCurvedTail([[0, 0.02, 0.26], [0.06, 0.24, 0.56], [-0.04, 0.16, 0.86]], 0.054, accentMat));
          break;
        case 'dragon':
          root.add(createCurvedTail([[-0.08, 0.28, -0.20], [-0.17, 0.48, -0.10], [-0.23, 0.65, 0.02]], 0.025, accentMat));
          root.add(createCurvedTail([[0.08, 0.28, -0.20], [0.17, 0.48, -0.10], [0.23, 0.65, 0.02]], 0.025, accentMat));
          root.add(createCurvedTail([[0, 0, 0.22], [0.18, 0.12, 0.52], [-0.14, 0.26, 0.82], [0.08, 0.38, 1.06]], 0.056, accentMat));
          break;
        case 'griffin':
          addMesh(root, sharedGeo.maneRing, accentMat, [0, 0.17, -0.16]);
          addMesh(root, sharedGeo.coneBeak, accentMat, [0, 0.14, -0.43], [-Math.PI / 2, 0, 0], false, 0.88);
          root.add(createCurvedTail([[0, 0.02, 0.25], [0, 0.22, 0.55], [0, 0.42, 0.68]], 0.046, accentMat));
          break;
        case 'kirin':
          root.add(createCurvedTail([[-0.09, 0.28, -0.20], [-0.16, 0.52, -0.08], [-0.20, 0.72, 0.04]], 0.024, accentMat));
          root.add(createCurvedTail([[0.09, 0.28, -0.20], [0.16, 0.52, -0.08], [0.20, 0.72, 0.04]], 0.024, accentMat));
          root.add(createCurvedTail([[0, 0.04, 0.24], [0, 0.24, 0.58], [0, 0.18, 0.82]], 0.044, wingMat));
          break;
        case 'whale':
          addMesh(root, sharedGeo.crescent, accentMat, [0, 0.33, -0.18], [Math.PI / 2, 0, 0], false, 0.9);
          root.add(createCurvedTail([[0, 0.0, 0.26], [-0.22, 0.06, 0.62]], 0.050, accentMat));
          root.add(createCurvedTail([[0, 0.0, 0.26], [0.22, 0.06, 0.62]], 0.050, accentMat));
          break;
        case 'butterfly':
          root.add(createCurvedTail([[-0.06, 0.30, -0.32], [-0.14, 0.52, -0.44]], 0.014, accentMat));
          root.add(createCurvedTail([[0.06, 0.30, -0.32], [0.14, 0.52, -0.44]], 0.014, accentMat));
          break;
        case 'crane':
          addMesh(root, sharedGeo.coneBeak, accentMat, [0, 0.16, -0.48], [-Math.PI / 2, 0, 0], false, [0.65, 1.45, 0.65]);
          addMesh(root, sharedGeo.gemOct, accentMat, [0, 0.36, -0.24], null, false, 0.85);
          root.add(createCurvedTail([[0, 0.04, 0.26], [-0.08, -0.06, 0.64], [0.0, -0.14, 0.92]], 0.038, accentMat));
          if (stage >= 2) root.add(createCurvedTail([[0, 0.04, 0.26], [0.08, -0.06, 0.64], [0.04, -0.18, 0.90]], 0.036, wingMat));
          break;
        case 'turtle':
          addMesh(root, sharedGeo.hexShell, accentMat, [0, 0.18, 0.04], null, false, 1.05);
          root.add(createCurvedTail([[-0.08, 0.0, 0.26], [-0.16, 0.08, 0.54]], 0.040, accentMat));
          root.add(createCurvedTail([[0.08, 0.0, 0.26], [0.16, 0.08, 0.54]], 0.040, accentMat));
          break;
        case 'panther':
          addMesh(root, sharedGeo.coneEar, accentMat, [-0.11, 0.36, -0.22], [0, 0, 0.16], false, 0.82);
          addMesh(root, sharedGeo.coneEar, accentMat, [0.11, 0.36, -0.22], [0, 0, -0.16], false, 0.82);
          addMesh(root, sharedGeo.gemOct, sharedGemBrightMat, [-0.13, 0.08, -0.04], null, false, 0.42);
          addMesh(root, sharedGeo.gemOct, sharedGemBrightMat, [0.13, 0.08, 0.08], null, false, 0.42);
          root.add(createCurvedTail([[0, 0.02, 0.26], [0.16, 0.20, 0.58], [0, 0.44, 0.72]], 0.044, accentMat));
          break;
        case 'pegasus':
          addMesh(root, sharedGeo.coneHorn, accentMat, [0, 0.42, -0.34], [-0.62, 0, 0]);
          addMesh(root, sharedGeo.maneRing, wingMat, [0, 0.22, -0.18], [0.4, 0, 0], false, 0.85);
          root.add(createCurvedTail([[0, 0.05, 0.25], [0, 0.28, 0.56], [0, 0.18, 0.88]], 0.052, accentMat));
          break;
      }

      // 5段階進化光輪（Lv.1単一 / Lv.3二重 / Lv.5三重＋頭頂宝玉）
      const haloGroup = new THREE.Group();
      haloGroup.position.set(0, 0.54, -0.22);
      addMesh(haloGroup, sharedGeo.haloR1, accentMat, null, [Math.PI / 2, 0, 0]);
      if (stage >= 3) addMesh(haloGroup, sharedGeo.haloR2, accentMat, null, [Math.PI / 2, 0, 0]);
      if (stage >= 5) {
        addMesh(haloGroup, sharedGeo.haloR3, accentMat, null, [Math.PI / 2, 0, 0]);
        addMesh(haloGroup, sharedGeo.gemOct, sharedGemBrightMat, [0, 0.08, 0]);
      }
      root.add(haloGroup);

      // Lv.4〜5: 周囲に浮遊宝玉リング
      let orbRingGroup = null;
      if (stage >= 4) {
        orbRingGroup = new THREE.Group();
        const nOrbs = stage >= 5 ? 4 : 3;
        for (let k = 0; k < nOrbs; k++) {
          const a = (k / nOrbs) * Math.PI * 2;
          addMesh(orbRingGroup, sharedGeo.gemOct, sharedGemBrightMat, [Math.cos(a) * 0.62, 0.08, Math.sin(a) * 0.62], null, false, 0.65);
        }
        root.add(orbRingGroup);
      }

      // 翼（Lv.1〜3: 2枚翼 / Lv.4〜5: 4枚翼）
      const ws = 0.66 + stage * 0.13;
      const leftWingUpper = createWingPivot(-1, wingMat, accentMat, ws, isButterfly);
      leftWingUpper.position.set(-0.14, 0.14, -0.02);
      const rightWingUpper = createWingPivot(1, wingMat, accentMat, ws, isButterfly);
      rightWingUpper.position.set(0.14, 0.14, -0.02);
      root.add(leftWingUpper, rightWingUpper);

      let leftWingLower = null;
      let rightWingLower = null;
      if (stage >= 4) {
        leftWingLower = createWingPivot(-1, accentMat, wingMat, ws * 0.78, isButterfly);
        leftWingLower.position.set(-0.12, -0.02, 0.08);
        leftWingLower.rotation.z = 0.34;
        rightWingLower = createWingPivot(1, accentMat, wingMat, ws * 0.78, isButterfly);
        rightWingLower.position.set(0.12, -0.02, 0.08);
        rightWingLower.rotation.z = -0.34;
        root.add(leftWingLower, rightWingLower);
      }

      root.scale.setScalar(0.68 + (stage - 1) * 0.12);
      return { group: root, leftWingUpper: leftWingUpper, rightWingUpper: rightWingUpper, leftWingLower: leftWingLower, rightWingLower: rightWingLower, haloGroup: haloGroup, orbRingGroup: orbRingGroup, stage: stage, data: angelData };
    }

    // 上位神格（第1位6枚翼〜第5位/Ω14枚翼・位数連動プロシージャル光背）
    function buildDeifiedSovereignMesh(deityData) {
      const tier = Math.max(1, deityData.tier || 1);
      const root = new THREE.Group();

      const primaryMat = trackDisposable(new THREE.MeshPhysicalMaterial({
        color: deityData.primaryHex,
        emissive: deityData.primaryHex,
        emissiveIntensity: 0.56,
        roughness: 0.14,
        metalness: 0.88,
        clearcoat: 1.0
      }));
      const secondaryMat = trackDisposable(new THREE.MeshStandardMaterial({
        color: deityData.secondaryHex,
        emissive: deityData.secondaryHex,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        side: THREE.DoubleSide
      }));
      const wingMat = trackDisposable(new THREE.MeshStandardMaterial({
        color: deityData.wingHex,
        emissive: deityData.primaryHex,
        emissiveIntensity: 0.48,
        roughness: 0.18,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide
      }));

      const auraSprite = makeGlowSprite(glowTexForHex(deityData.primaryHex), 3.9 + Math.min(2.4, tier * 0.55), 0.72);
      trackDisposable(auraSprite.material);
      root.add(auraSprite);

      // コア・頭部・聖角・曲線尾
      addMesh(root, sharedGeo.deityCore, primaryMat, null, null, false, [0.9, 1.32, 1.12]);
      addMesh(root, sharedGeo.deityHead, wingMat, [0, 0.36, -0.24]);
      root.add(createCurvedTail([[-0.14, 0.50, -0.22], [-0.30, 0.86, -0.14], [-0.20, 1.16, 0.04]], 0.040, primaryMat));
      root.add(createCurvedTail([[0.14, 0.50, -0.22], [0.30, 0.86, -0.14], [0.20, 1.16, 0.04]], 0.040, primaryMat));

      const tCount = Math.max(2, Math.min(7, deityData.tailCount || 5));
      for (let t = 0; t < tCount; t++) {
        const off = (t - (tCount - 1) / 2) * 0.16;
        root.add(createCurvedTail(
          [[off * 0.5, 0, 0.22], [off * 1.4, 0.26, 0.65], [off * 2.1, 0.62 - Math.abs(off) * 0.28, 0.92]],
          0.048,
          t % 2 === 0 ? primaryMat : secondaryMat
        ));
      }

      // 光背マンダラ ＋ 位数に応じた追加幾何学オーナメント
      const mandalaGroup = new THREE.Group();
      mandalaGroup.position.set(0, 0.32, 0.22);
      const mandalaTex = tier === 1
        ? (deityData.haloStyle === 'astral' ? astralMandalaTex : deityData.haloStyle === 'crescent' ? violetMandalaTex : goldenMandalaTex)
        : (tier % 2 === 0 ? astralMandalaTex : goldenMandalaTex);
      const mandalaMat = trackDisposable(new THREE.MeshBasicMaterial({
        map: mandalaTex,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }));
      addMesh(mandalaGroup, sharedGeo.mandalaPlane, mandalaMat, null, null, false, 1 + Math.min(0.45, (tier - 1) * 0.12));

      // T2+: 三重アストロラーベリング / T3+: 交差銀河リング / T4+: 回転正八面体結界
      const extraRings = [];
      if (tier >= 2) extraRings.push(addMesh(mandalaGroup, sharedGeo.astrolabeR1, primaryMat, null, [0.4, 0.2, 0]));
      if (tier >= 3) extraRings.push(addMesh(mandalaGroup, sharedGeo.astrolabeR2, secondaryMat, null, [-0.5, 0.6, 0.2]));
      if (tier >= 4) {
        const cageMat = trackDisposable(new THREE.MeshBasicMaterial({ color: deityData.secondaryHex, wireframe: true, transparent: true, opacity: 0.55 }));
        extraRings.push(addMesh(root, sharedGeo.dimCage, cageMat, [0, 0.24, 0]));
      }
      if (tier >= 5) extraRings.push(addMesh(mandalaGroup, sharedGeo.astrolabeR3, wingMat, null, [Math.PI / 3, 0, 0]));
      root.add(mandalaGroup);

      // 翼（pair数 = T1:3対6枚 〜 T5/Ω:7対14枚）
      const pairCount = Math.max(3, Math.min(7, deityData.wingPairs || (2 + tier)));
      const wingPairs = [];
      for (let p = 0; p < pairCount; p++) {
        const frac = p / Math.max(1, pairCount - 1);
        const y = 0.42 - frac * 0.52;
        const z = -0.02 + frac * 0.20;
        const sc = (1.38 + (tier >= 2 ? 0.16 : 0)) - frac * 0.48;
        const tilt = -0.26 + frac * 0.72;
        const mA = p % 3 === 0 ? wingMat : p % 3 === 1 ? primaryMat : secondaryMat;
        const mB = p % 2 === 0 ? primaryMat : secondaryMat;
        const lw = createWingPivot(-1, mA, mB, sc, false);
        lw.position.set(-0.20, y, z); lw.rotation.z = tilt;
        const rw = createWingPivot(1, mA, mB, sc, false);
        rw.position.set(0.20, y, z); rw.rotation.z = -tilt;
        root.add(lw, rw);
        wingPairs.push({ lw: lw, rw: rw });
      }

      // 周囲を巡る聖宝玉
      const pearlGroup = new THREE.Group();
      const nPearls = Math.min(10, 5 + tier);
      for (let p = 0; p < nPearls; p++) {
        const ang = (p / nPearls) * Math.PI * 2;
        addMesh(pearlGroup, sharedGeo.pearlOct, sharedGemBrightMat, [Math.cos(ang) * (0.95 + tier * 0.08), 0.28 + Math.sin(ang * 2) * 0.18, Math.sin(ang) * (0.95 + tier * 0.08)]);
      }
      root.add(pearlGroup);

      const deityScale = 1.12 + Math.min(0.42, (tier - 1) * 0.12 + (deityData.orbitScaleBoost || 0));
      root.scale.setScalar(deityScale);
      return { group: root, mandalaGroup: mandalaGroup, pearlGroup: pearlGroup, wingPairs: wingPairs, extraRings: extraRings, tier: tier, data: deityData };
    }

    const companionSquadGroup = new THREE.Group();
    scene.add(companionSquadGroup);

    // 上限キャップからの溢れを凝縮する「神核オーブ」（InstancedMesh で軽量描画）
    const CORE_ORB_MAX = 24;
    const coreOrbMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.14, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
      CORE_ORB_MAX
    );
    coreOrbMesh.count = 0;
    coreOrbMesh.frustumCulled = false;
    for (let i = 0; i < CORE_ORB_MAX; i++) {
      _scratchDummy.position.set(0, -50, 0);
      _scratchDummy.updateMatrix();
      coreOrbMesh.setMatrixAt(i, _scratchDummy.matrix);
      _scratchColor.setHex(i % 2 === 0 ? 0xfef08a : 0x38bdf8);
      coreOrbMesh.setColorAt(i, _scratchColor);
    }
    coreOrbMesh.instanceMatrix.needsUpdate = true;
    if (coreOrbMesh.instanceColor) coreOrbMesh.instanceColor.needsUpdate = true;
    scene.add(coreOrbMesh);

    let activeAngelEntities = [];
    let activeDeityEntities = [];
    let activeOverflowCount = 0;
    let lastBuiltRosterSig = '';
    let lastRoster = null;

    function rebuildCompanionSquad(totalTasks, displayCap, force) {
      const roster = Data.computeCompanionRoster(totalTasks, displayCap);
      lastRoster = roster;
      if (!force && roster.signature === lastBuiltRosterSig) return roster;
      lastBuiltRosterSig = roster.signature;

      while (companionSquadGroup.children.length > 0) {
        companionSquadGroup.remove(companionSquadGroup.children[0]);
      }
      disposeList(squadDisposables);
      activeAngelEntities = [];
      activeDeityEntities = [];

      // 同時表示キャップで選抜された守護天使を配置
      roster.visibleAngels.forEach(function (angelData, idx) {
        const built = buildCompanionAngelMesh(angelData);
        companionSquadGroup.add(built.group);
        activeAngelEntities.push(Object.assign(built, { slotIndex: idx, totalInLayer: roster.visibleAngels.length }));
      });

      // 同時表示キャップで選抜された神格を位数ごとの層に配置
      const tierBuckets = {};
      roster.visibleDeities.forEach(function (d) {
        if (!tierBuckets[d.tier]) tierBuckets[d.tier] = [];
        tierBuckets[d.tier].push(d);
      });
      Object.keys(tierBuckets).forEach(function (tierKey) {
        const bucket = tierBuckets[tierKey];
        bucket.forEach(function (deityData, idx) {
          const built = buildDeifiedSovereignMesh(deityData);
          companionSquadGroup.add(built.group);
          activeDeityEntities.push(Object.assign(built, { slotIndex: idx, totalInLayer: bucket.length }));
        });
      });

      // 溢れた分を神核オーブで表現（最大24個）
      activeOverflowCount = Math.min(CORE_ORB_MAX, roster.overflowCount || 0);
      coreOrbMesh.count = activeOverflowCount;
      for (let i = 0; i < activeOverflowCount; i++) {
        const src = roster.overflowDeities[i] || roster.overflowAngels[i - roster.overflowDeities.length];
        const hex = src ? (src.primaryHex || (src.species && src.species.accentHex) || 0xfef08a) : 0xfef08a;
        _scratchColor.setHex(hex);
        coreOrbMesh.setColorAt(i, _scratchColor);
      }
      if (coreOrbMesh.instanceColor) coreOrbMesh.instanceColor.needsUpdate = true;

      return roster;
    }

    // 多段リング進化・神化・位上がりバースト演出
    const burstRings = [];
    for (let i = 0; i < 3; i++) {
      const m = addMesh(
        scene,
        new THREE.RingGeometry(0.45, 0.85, 56),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
        null,
        [-Math.PI / 2, 0, 0]
      );
      burstRings.push(m);
    }
    let evoBurstTimer = 0;
    let evoBurstScaleMax = 5.4;

    function triggerEvolutionBurst(mode) {
      // mode: false/'evolve' | true/'apotheosis' | 'major'
      const isMajor = mode === 'major';
      const isApotheosis = mode === true || mode === 'apotheosis' || isMajor;
      evoBurstTimer = isMajor ? 2.1 : 1.6;
      evoBurstScaleMax = isMajor ? 11.5 : isApotheosis ? 8.8 : 5.4;

      const palette = isMajor ? [0xfef08a, 0x38bdf8, 0xe879f9] : isApotheosis ? [0xfbbf24, 0xf43f5e, 0xfef08a] : [0x38bdf8, 0xfef08a, 0x38bdf8];
      burstRings.forEach(function (ring, idx) {
        ring.material.color.setHex(palette[idx]);
        ring.scale.setScalar(1.0);
        ring.material.opacity = idx === 0 || isApotheosis ? 0.95 : 0;
      });
    }

    // =========================================================================
    // 10. ランドマーク拡張プラグイン機構（ファイル5: world-landmarks.js 用）
    // =========================================================================
    const landmarks = [];
    let tapRegistry = [];

    function rebuildTapRegistry() {
      tapRegistry = [];
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        if (lm && Array.isArray(lm.tapObjects)) {
          for (let j = 0; j < lm.tapObjects.length; j++) {
            if (lm.tapObjects[j]) tapRegistry.push(lm.tapObjects[j]);
          }
        }
      }
    }

    function registerLandmark(landmark) {
      if (!landmark) return;
      unregisterLandmark(landmark.id);
      landmarks.push(landmark);
      rebuildTapRegistry();
    }

    function unregisterLandmark(id) {
      if (!id) return;
      for (let i = landmarks.length - 1; i >= 0; i--) {
        if (landmarks[i] && landmarks[i].id === id) landmarks.splice(i, 1);
      }
      rebuildTapRegistry();
    }

    // =========================================================================
    // 11. iPad(4:3) 安全オービットカメラ・2本指ピンチ・3Dタップ判定
    // =========================================================================
    function getSafeSketchDistance() {
      const aspect = camera.aspect || 1.33;
      if (aspect < 0.85) return 36.0; // スマホ縦
      if (aspect < 1.2) return 33.0;  // タブレット縦・正方形
      if (aspect < 1.55) return 30.5; // iPad横 4:3
      return 27.5;                    // PCワイド
    }

    const camCtrl = {
      mode: 'sketch',
      azimuth: 0.68,
      polar: 0.92,
      distance: getSafeSketchDistance(),
      target: new THREE.Vector3(0.4, 1.1, -0.4),
      goalAzimuth: 0.68,
      goalPolar: 0.92,
      goalDistance: getSafeSketchDistance(),
      goalTarget: new THREE.Vector3(0.4, 1.1, -0.4),
      dragging: false,
      lastX: 0,
      lastY: 0,
      movedDist: 0,
      pinchStartDist: 0,
      pinchStartCamDist: 0
    };

    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();

    function handle3DTap(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);

      // 登録ランドマークのタップ（誓約看板など）
      if (tapRegistry.length > 0) {
        const hits = raycaster.intersectObjects(tapRegistry, true);
        if (hits.length > 0) {
          let node = hits[0].object;
          while (node) {
            if (node.userData && node.userData.isSignboard) {
              if (callbacks.onSignboardTap) callbacks.onSignboardTap();
              return;
            }
            if (node.userData && typeof node.userData.onTap === 'function') {
              node.userData.onTap();
              return;
            }
            node = node.parent;
          }
        }
      }

      // 守護天使・神格タップ
      if (companionSquadGroup.children.length > 0) {
        if (raycaster.intersectObjects(companionSquadGroup.children, true).length > 0) {
          if (callbacks.onCompanionTap) callbacks.onCompanionTap();
        }
      }
    }

    canvas.addEventListener('mousedown', function (e) {
      camCtrl.dragging = true;
      camCtrl.lastX = e.clientX;
      camCtrl.lastY = e.clientY;
      camCtrl.movedDist = 0;
    });
    global.addEventListener('mousemove', function (e) {
      if (!camCtrl.dragging) return;
      const dx = e.clientX - camCtrl.lastX;
      const dy = e.clientY - camCtrl.lastY;
      camCtrl.lastX = e.clientX;
      camCtrl.lastY = e.clientY;
      camCtrl.movedDist += Math.hypot(dx, dy);
      camCtrl.goalAzimuth -= dx * 0.0068;
      camCtrl.goalPolar = Math.max(0.28, Math.min(1.42, camCtrl.goalPolar - dy * 0.006));
    });
    global.addEventListener('mouseup', function (e) {
      if (!camCtrl.dragging) return;
      camCtrl.dragging = false;
      if (camCtrl.movedDist < 8) handle3DTap(e.clientX, e.clientY);
    });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      camCtrl.goalDistance = Math.max(6.2, Math.min(54, camCtrl.goalDistance + e.deltaY * 0.016));
    }, { passive: false });

    canvas.addEventListener('touchstart', function (e) {
      if (e.touches.length === 1) {
        camCtrl.dragging = true;
        camCtrl.lastX = e.touches[0].clientX;
        camCtrl.lastY = e.touches[0].clientY;
        camCtrl.movedDist = 0;
      } else if (e.touches.length === 2) {
        camCtrl.dragging = false;
        camCtrl.pinchStartDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        camCtrl.pinchStartCamDist = camCtrl.goalDistance;
      }
    }, { passive: true });
    canvas.addEventListener('touchmove', function (e) {
      if (e.touches.length === 2 && camCtrl.pinchStartDist > 0) {
        const cur = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const ratio = camCtrl.pinchStartDist / Math.max(10, cur);
        camCtrl.goalDistance = Math.max(6.2, Math.min(54, camCtrl.pinchStartCamDist * ratio));
        return;
      }
      if (!camCtrl.dragging || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - camCtrl.lastX;
      const dy = e.touches[0].clientY - camCtrl.lastY;
      camCtrl.lastX = e.touches[0].clientX;
      camCtrl.lastY = e.touches[0].clientY;
      camCtrl.movedDist += Math.hypot(dx, dy);
      camCtrl.goalAzimuth -= dx * 0.008;
      camCtrl.goalPolar = Math.max(0.28, Math.min(1.42, camCtrl.goalPolar - dy * 0.007));
    }, { passive: true });
    canvas.addEventListener('touchend', function (e) {
      if (e.touches.length < 2) camCtrl.pinchStartDist = 0;
      if (!camCtrl.dragging) return;
      camCtrl.dragging = false;
      if (camCtrl.movedDist < 10 && e.changedTouches.length === 1) {
        handle3DTap(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
      }
    });

    function setCameraPreset(preset) {
      camCtrl.mode = preset;
      const aspectBoost = camera.aspect < 1.5 ? 2.6 : 0;
      if (preset === 'sketch') {
        camCtrl.goalAzimuth = 0.68;
        camCtrl.goalPolar = 0.92;
        camCtrl.goalDistance = getSafeSketchDistance();
        camCtrl.goalTarget.set(0.4, 1.1, -0.4);
      } else if (preset === 'signboard') {
        camCtrl.goalAzimuth = 0.25;
        camCtrl.goalPolar = 1.30;
        camCtrl.goalDistance = 8.6 + aspectBoost * 0.5;
        camCtrl.goalTarget.set(1.75, 2.35, -9.2);
      } else if (preset === 'monument') {
        // 円盤外の黄金FOXモニュメント＋右隣レベルメーター両方が美しく収まる視点
        camCtrl.goalAzimuth = -0.68;
        camCtrl.goalPolar = 1.14;
        camCtrl.goalDistance = 17.8 + aspectBoost;
        camCtrl.goalTarget.set(15.0, 3.8, -11.8);
      } else if (preset === 'abyss') {
        camCtrl.goalAzimuth = 2.40;
        camCtrl.goalPolar = 1.08;
        camCtrl.goalDistance = 12.6 + aspectBoost * 0.6;
        camCtrl.goalTarget.set(-8.6, 1.9, 8.6);
      } else if (preset === 'follow') {
        camCtrl.goalAzimuth = 0.52;
        camCtrl.goalPolar = 1.12;
        camCtrl.goalDistance = 8.2 + aspectBoost * 0.5;
        camCtrl.goalTarget.set(runnerGroup.position.x, 1.55, runnerGroup.position.z);
      }

      document.querySelectorAll('.cam-preset-btn').forEach(function (btn) {
        btn.classList.toggle('cam-preset-active', btn.dataset.preset === preset);
      });
    }

    function onResize() {
      const w = Math.max(1, global.innerWidth);
      const h = Math.max(1, global.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (camCtrl.mode === 'sketch') {
        camCtrl.goalDistance = getSafeSketchDistance();
      }
    }

    // =========================================================================
    // 12. コンテンツ更新・WebGLロスト復帰・フォント完了時リフレッシュ
    // =========================================================================
    let lastSnapshot = null;

    function refreshContent(snapshot) {
      if (snapshot) lastSnapshot = snapshot;
      const snap = lastSnapshot || {};
      refreshRunnerHoloTexture(snap.activeTaskText, true);
      if (typeof snap.completedTasksCount === 'number') {
        rebuildCompanionSquad(snap.completedTasksCount, snap.displayCap, false);
      }
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        if (lm && typeof lm.onRefresh === 'function') {
          try { lm.onRefresh(snap); } catch (e) {}
        }
      }
    }

    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
    }, false);
    canvas.addEventListener('webglcontextrestored', function () {
      try {
        lastBuiltRosterSig = '';
        refreshContent(lastSnapshot);
      } catch (err) {
        console.error('[CHRONOS 4Q] WebGL restore error:', err);
      }
    }, false);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        refreshContent(lastSnapshot);
      }).catch(function () {});
    }

    // =========================================================================
    // 13. 毎フレーム更新ループ（new 生成ゼロ・エラー安全ガード付き）
    // =========================================================================
    let loggedFrameError = false;

    function updateFrame(delta, elapsed, arg3, arg4) {
      try {
        let snap;
        if (arg3 && typeof arg3 === 'object') {
          snap = arg3;
          lastSnapshot = snap;
        } else {
          snap = Object.assign({}, lastSnapshot || {}, {
            actionState: arg3 || 'abyssPull',
            dailyRatio: typeof arg4 === 'number' ? arg4 : 0
          });
        }

        const actionState = snap.actionState || 'abyssPull';
        const dailyRatio = typeof snap.dailyRatio === 'number' ? snap.dailyRatio : 0;
        const isGloriousRun = actionState === 'running';
        const isPulling = actionState === 'abyssPull';
        const isBreakShield = actionState === 'breakShield';
        const isSleepShield = actionState === 'sleepShield';
        const isClassShield = actionState === 'classShield';

        const lk = Math.min(1, delta * 3.0);
        skyUniforms.uTime.value = elapsed;
        skyUniforms.uFocus.value += ((isGloriousRun ? 1 : 0) - skyUniforms.uFocus.value) * lk;
        skyUniforms.uAbyss.value += ((isPulling ? 1 : 0) - skyUniforms.uAbyss.value) * lk;
        skyUniforms.uSleep.value += ((isSleepShield ? 1 : 0) - skyUniforms.uSleep.value) * lk;
        skyUniforms.uClass.value += ((isClassShield ? 1 : 0) - skyUniforms.uClass.value) * lk;
        skyUniforms.uBreak.value += ((isBreakShield ? 1 : 0) - skyUniforms.uBreak.value) * lk;

        // 状態連動ライト・粒子トーン
        const targetMoteHex = isClassShield ? 0xc4b5fd : isSleepShield ? 0x7dd3fc : isBreakShield ? 0x6ee7b7 : isPulling ? 0xfda4af : 0xfef08a;
        _scratchColor.setHex(targetMoteHex);
        moteMat.color.lerp(_scratchColor, lk);

        goldenRoadTex.offset.y -= delta * (isGloriousRun ? 1.75 : 0.25);
        abyssRoadTex.offset.y += delta * (isPulling ? 1.50 : 0.30);

        // 旅人の現在地（1日目標 -0.92 〜 +1.0）
        const dist = Math.max(-0.92, Math.min(1.0, dailyRatio)) * 7.6;
        const targetX = dist * 0.7071;
        const targetZ = -dist * 0.7071;
        const rl = Math.min(1, delta * 4.5);
        runnerGroup.position.x += (targetX - runnerGroup.position.x) * rl;
        runnerGroup.position.z += (targetZ - runnerGroup.position.z) * rl;
        runnerLight.position.set(runnerGroup.position.x, runnerGroup.position.y + 2.4, runnerGroup.position.z);
        runnerGroup.rotation.y = Math.PI * 0.75;

        // 旅人ポーズ＆マフラー波形
        if (isGloriousRun) {
          const stride = Math.sin(elapsed * 11) * 0.62;
          leftLeg.rotation.x = stride; rightLeg.rotation.x = -stride;
          leftArmPivot.rotation.x = -stride * 0.75; rightArmPivot.rotation.x = stride * 0.35 - 0.35;
          runnerGroup.position.y = Math.abs(Math.sin(elapsed * 11)) * 0.14;
          staffOrbMat.color.setHex(0xfef08a);
          visorEyes.material.color.setHex(0xfef08a);
        } else if (isPulling) {
          leftLeg.rotation.x = -0.32; rightLeg.rotation.x = 0.22;
          leftArmPivot.rotation.x = -0.22; rightArmPivot.rotation.x = -0.15;
          runnerGroup.position.y = Math.sin(elapsed * 4.5) * 0.03;
          staffOrbMat.color.setHex(0xfb7185);
          visorEyes.material.color.setHex(0xfb7185);
        } else {
          leftLeg.rotation.x *= 0.9; rightLeg.rotation.x *= 0.9;
          leftArmPivot.rotation.x *= 0.9; rightArmPivot.rotation.x *= 0.9;
          runnerGroup.position.y = Math.sin(elapsed * 2.1) * 0.05;
          staffOrbMat.color.setHex(isClassShield ? 0xc4b5fd : isSleepShield ? 0x7dd3fc : 0x6ee7b7);
          visorEyes.material.color.copy(staffOrbMat.color);
        }

        for (let s = 0; s < scarfSegments.length; s++) {
          const wave = Math.sin(elapsed * (isGloriousRun ? 14 : 4.5) - s * 0.85) * (0.06 + s * 0.035);
          scarfSegments[s].position.set(wave, 1.40 - s * 0.07 + Math.cos(elapsed * 8 - s) * 0.02, 0.24 + s * (isGloriousRun ? 0.28 : 0.20));
          scarfSegments[s].rotation.x = -0.25 + wave * 0.4;
        }

        runnerMandala.rotation.z = elapsed * (isGloriousRun ? 1.5 : 0.4);
        runnerMandala.material.opacity = isGloriousRun ? 0.92 : isPulling ? 0.28 : 0.65;
        runnerBaseHalo.rotation.z = -elapsed * 0.6;

        // 3種シールド結界の切替（休憩=翡翠 / 就寝=蒼 / 授業=紫銀＋二重幾何学リング）
        const hasShield = isBreakShield || isSleepShield || isClassShield;
        shieldDome.visible = hasShield;
        classBarrierRings.visible = isClassShield;
        if (hasShield) {
          shieldUniforms.uTime.value = elapsed;
          shieldUniforms.uBandFreq.value = isClassShield ? 12.0 : 9.0;
          shieldUniforms.uColor.value.setHex(isClassShield ? 0x818cf8 : isSleepShield ? 0x38bdf8 : 0x34d399);
          if (isClassShield) {
            classRingOuter.rotation.z = elapsed * 0.8;
            classRingInner.rotation.y = -elapsed * 1.15;
            classRingInner.rotation.z = elapsed * 0.45;
          }
        }

        // 環境＆Q2/Q4アニメーション
        starPoints.rotation.y = elapsed * 0.008;
        originDial.rotation.z = -elapsed * 0.14;
        outerRing1.rotation.z = elapsed * 0.05;
        outerRing2.rotation.z = -elapsed * 0.035;
        q2Cluster.position.y = Math.sin(elapsed * 1.5) * 0.16;
        armSphereGroup.rotation.y = elapsed * 0.35;
        armR2.rotation.z = elapsed * 0.55;
        armR3.rotation.x = elapsed * 0.85;

        for (let i = 0; i < floatingShards.length; i++) {
          const fs = floatingShards[i];
          fs.mesh.position.y = fs.baseY + Math.sin(elapsed * fs.speed + fs.phase) * 0.45;
          fs.mesh.rotation.y += delta * 0.15;
        }

        for (let i = 0; i < moteCount; i++) {
          let y = moteAttr.getY(i) + delta * moteSpeeds[i];
          if (y > 16) y = 0.2;
          moteAttr.setY(i, y);
        }
        moteAttr.needsUpdate = true;

        // 深淵エフェクト粒子（停止時強く、シールド中は抑制）
        const emberActive = isPulling ? 0.65 : (isClassShield || isSleepShield) ? 0.14 : 0.28;
        for (let i = 0; i < emberCount; i++) {
          emberPhase[i] += delta * emberActive;
          if (emberPhase[i] > 1) emberPhase[i] -= 1;
          const p = emberPhase[i];
          const sx = (runnerGroup.position.x * 0.45) * (1 - p) + (-8.6) * p;
          const sz = (runnerGroup.position.z * 0.45) * (1 - p) + (8.6) * p;
          const swirl = (1 - p) * 0.9;
          emberAttr.setXYZ(
            i,
            sx + Math.sin(p * 12 + i * 1.7 + elapsed * 3) * swirl,
            0.35 + p * 1.55 + Math.cos(p * 10 + i) * 0.25,
            sz + Math.cos(p * 12 + i * 1.7 + elapsed * 3) * swirl
          );
        }
        emberAttr.needsUpdate = true;

        runnerTrailParticles.visible = isGloriousRun;
        if (isGloriousRun) {
          for (let i = 0; i < trailCount; i++) {
            trailPhase[i] += delta * 2.2;
            if (trailPhase[i] > 1) trailPhase[i] -= 1;
            const p = trailPhase[i];
            const backDist = p * 2.9;
            trailAttr.setXYZ(
              i,
              runnerGroup.position.x - backDist * 0.7071 + Math.sin(i * 2.1 + elapsed * 6) * 0.34 * p,
              runnerGroup.position.y + 0.35 + p * 0.75 + Math.cos(i * 1.7) * 0.2,
              runnerGroup.position.z + backDist * 0.7071 + Math.cos(i * 2.1 + elapsed * 6) * 0.34 * p
            );
          }
          trailAttr.needsUpdate = true;
        }

        // 守護天使＆多層ピラミッド神格の軌道更新
        const flapSpeed = isGloriousRun ? 13.5 : isPulling ? 9.5 : 5.2;
        const fl = Math.min(1, delta * 6);
        for (let idx = 0; idx < activeAngelEntities.length; idx++) {
          const ent = activeAngelEntities[idx];
          const orb = ent.data.orbit;
          const count = Math.max(1, ent.totalInLayer);
          const ang = (idx / count) * Math.PI * 2 + elapsed * (isGloriousRun ? orb.orbitSpeed * 1.45 : orb.orbitSpeed);
          const tx = runnerGroup.position.x + Math.cos(ang) * orb.baseRadius;
          const tz = runnerGroup.position.z + Math.sin(ang) * orb.baseRadius;
          const ty = orb.baseHeight + Math.sin(elapsed * 3.1 + idx * 1.7) * 0.18;

          ent.group.position.x += (tx - ent.group.position.x) * fl;
          ent.group.position.z += (tz - ent.group.position.z) * fl;
          ent.group.position.y += (ty - ent.group.position.y) * fl;
          ent.group.rotation.y = isGloriousRun ? Math.PI * 0.75 : -ang;

          const flap = Math.sin(elapsed * flapSpeed + idx * 1.3) * 0.48;
          ent.leftWingUpper.rotation.y = flap;
          ent.rightWingUpper.rotation.y = -flap;
          if (ent.leftWingLower && ent.rightWingLower) {
            ent.leftWingLower.rotation.y = flap * 0.85;
            ent.rightWingLower.rotation.y = -flap * 0.85;
          }
          ent.haloGroup.rotation.y = elapsed * 1.8;
          if (ent.orbRingGroup) ent.orbRingGroup.rotation.y = -elapsed * 2.2;
        }

        for (let idx = 0; idx < activeDeityEntities.length; idx++) {
          const d = activeDeityEntities[idx];
          const orb = d.data.orbit;
          const count = Math.max(1, d.totalInLayer);
          const ang = (idx / count) * Math.PI * 2 + elapsed * orb.orbitSpeed + (d.tier * 0.9);
          const tx = runnerGroup.position.x + Math.cos(ang) * orb.baseRadius;
          const tz = runnerGroup.position.z + Math.sin(ang) * orb.baseRadius;
          const ty = orb.baseHeight + Math.sin(elapsed * 1.85 + idx * 2.1 + d.tier) * 0.24;

          d.group.position.x += (tx - d.group.position.x) * Math.min(1, delta * 5);
          d.group.position.z += (tz - d.group.position.z) * Math.min(1, delta * 5);
          d.group.position.y += (ty - d.group.position.y) * Math.min(1, delta * 5);
          d.group.rotation.y = Math.PI * 0.75 + Math.sin(elapsed * 0.7 + idx) * 0.16;

          d.mandalaGroup.rotation.z = elapsed * (0.48 + d.tier * 0.08);
          d.pearlGroup.rotation.y = -elapsed * 1.05;
          for (let r = 0; r < d.extraRings.length; r++) {
            d.extraRings[r].rotation.x += delta * (0.38 + r * 0.15);
            d.extraRings[r].rotation.y += delta * (0.52 - r * 0.10);
          }
          for (let p = 0; p < d.wingPairs.length; p++) {
            const dFlap = Math.sin(elapsed * (flapSpeed * 0.65) + p * 0.55) * 0.40;
            d.wingPairs[p].lw.rotation.y = dFlap;
            d.wingPairs[p].rw.rotation.y = -dFlap;
          }
        }

        // 神核オーブ公転（上限キャップ超過分の凝縮表示・InstancedMesh）
        if (activeOverflowCount > 0) {
          const anchor = activeDeityEntities.length > 0 ? activeDeityEntities[0].group.position : runnerGroup.position;
          const ay = activeDeityEntities.length > 0 ? anchor.y + 0.6 : anchor.y + 2.5;
          for (let i = 0; i < activeOverflowCount; i++) {
            const a = (i / activeOverflowCount) * Math.PI * 2 + elapsed * 1.35;
            const r = 1.65 + (i % 3) * 0.28;
            _scratchDummy.position.set(
              anchor.x + Math.cos(a) * r,
              ay + Math.sin(elapsed * 2.6 + i * 1.4) * 0.35,
              anchor.z + Math.sin(a) * r
            );
            _scratchDummy.rotation.set(elapsed * 1.8 + i, elapsed * 2.1, 0);
            _scratchDummy.scale.setScalar(0.85 + Math.sin(elapsed * 4 + i) * 0.18);
            _scratchDummy.updateMatrix();
            coreOrbMesh.setMatrixAt(i, _scratchDummy.matrix);
          }
          coreOrbMesh.instanceMatrix.needsUpdate = true;
        }

        // 進化・神化・大合体リングバースト
        if (evoBurstTimer > 0) {
          evoBurstTimer = Math.max(0, evoBurstTimer - delta);
          const totalDur = evoBurstScaleMax > 10 ? 2.1 : 1.6;
          const prog = 1 - evoBurstTimer / totalDur;
          for (let i = 0; i < burstRings.length; i++) {
            const delayProg = Math.max(0, prog - i * 0.12);
            if (delayProg <= 0) continue;
            burstRings[i].position.set(runnerGroup.position.x, 0.25 + delayProg * (3.6 + i * 0.9), runnerGroup.position.z);
            burstRings[i].scale.setScalar(1.0 + delayProg * (evoBurstScaleMax - i * 1.4));
            burstRings[i].material.opacity = Math.max(0, (1 - delayProg) * 0.92);
          }
        }

        // 登録済み5大ランドマーク更新
        for (let i = 0; i < landmarks.length; i++) {
          const lm = landmarks[i];
          if (lm && typeof lm.onUpdate === 'function') {
            lm.onUpdate(delta, elapsed, snap, runnerGroup.position);
          }
        }

        // カメラ追従 & スムーズ補間
        if (camCtrl.mode === 'follow') {
          camCtrl.goalTarget.set(runnerGroup.position.x, 1.55, runnerGroup.position.z);
        }
        const ck = Math.min(1, delta * 6);
        camCtrl.azimuth += (camCtrl.goalAzimuth - camCtrl.azimuth) * ck;
        camCtrl.polar += (camCtrl.goalPolar - camCtrl.polar) * ck;
        camCtrl.distance += (camCtrl.goalDistance - camCtrl.distance) * ck;
        _scratchVecA.copy(camCtrl.goalTarget);
        camCtrl.target.lerp(_scratchVecA, ck);

        _scratchVecB.set(
          camCtrl.target.x + camCtrl.distance * Math.sin(camCtrl.polar) * Math.sin(camCtrl.azimuth),
          camCtrl.target.y + camCtrl.distance * Math.cos(camCtrl.polar),
          camCtrl.target.z + camCtrl.distance * Math.sin(camCtrl.polar) * Math.cos(camCtrl.azimuth)
        );
        camera.position.copy(_scratchVecB);
        camera.lookAt(camCtrl.target);

        renderer.render(scene, camera);
      } catch (err) {
        if (!loggedFrameError) {
          loggedFrameError = true;
          console.error('[CHRONOS 4Q] Render loop error:', err);
        }
      }
    }

    // 初期編成・初期視点
    const initSnap = typeof opts.getInitialSnapshot === 'function' ? opts.getInitialSnapshot() : null;
    if (initSnap) refreshContent(initSnap);
    else rebuildCompanionSquad(0, Data.DEFAULT_COMPANION_CAP, true);
    setCameraPreset('sketch');

    return {
      available: true,
      scene: scene,
      camera: camera,
      renderer: renderer,
      stageGroup: stageGroup,
      runnerGroup: runnerGroup,
      companionSquadGroup: companionSquadGroup,
      textures: {
        softDotTex: softDotTex,
        glowGoldTex: glowGoldTex,
        glowCyanTex: glowCyanTex,
        glowRoseTex: glowRoseTex,
        glowVioletTex: glowVioletTex,
        glowIndigoTex: glowIndigoTex,
        glowEmeraldTex: glowEmeraldTex,
        marbleTex: marbleTex,
        goldenMandalaTex: goldenMandalaTex,
        astralMandalaTex: astralMandalaTex,
        violetMandalaTex: violetMandalaTex
      },
      materials: {
        brassMat: brassMat,
        darkStoneMat: darkStoneMat,
        ivoryMarbleMat: ivoryMarbleMat,
        obsidianMat: obsidianMat,
        axisMat: axisMat
      },
      helpers: {
        addMesh: addMesh,
        makeGlowSprite: makeGlowSprite,
        wrapTextLine: wrapTextLine,
        glowTexForHex: glowTexForHex,
        maxAniso: maxAniso
      },
      registerLandmark: registerLandmark,
      unregisterLandmark: unregisterLandmark,
      refreshContent: refreshContent,
      rebuildCompanionSquad: rebuildCompanionSquad,
      triggerEvolutionBurst: triggerEvolutionBurst,
      setCameraPreset: setCameraPreset,
      getCameraPreset: function () { return camCtrl.mode; },
      onResize: onResize,
      updateFrame: updateFrame,
      getLastRoster: function () { return lastRoster; },
      setCallbacks: function (cb) {
        if (cb && cb.onSignboardTap) callbacks.onSignboardTap = cb.onSignboardTap;
        if (cb && cb.onCompanionTap) callbacks.onCompanionTap = cb.onCompanionTap;
      }
    };
  }

  global.ChronosWorldCore = {
    createWorld: createWorld
  };
})(window);
