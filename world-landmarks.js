/* ==========================================================================
   CHRONOS 4Q — 3D 5大ランドマーク建造物 (world-landmarks.js)
   ファイル 5 / 6:
   1. 極太ゴシック・映画タイトル風 3D立体軸文字（「頑張る」「結果」＋動的強調）
   2. 負の領域の深淵溶岩グラフィック（GLSL亀裂・InstancedMesh紅蓮トゲ）＋「一秒永遠」時計塔
   3. 円盤外・20世紀FOX風「目標まで」巨大モニュメント（16層立体文字・棚板・背面壁・4サーチライト）
   4. 仮装大賞モチーフ・3D縦型アナログ風レベルメーター（パターンB: GLSL絶対高さ連続液体＋黄金指針＋100%演出）
   5. 神聖な誓約看板（神殿アーチ・厚い真鍮額縁・聖火柱・聖光オーラ・3Dタップ対応）
   ※ Three.js r128 完全互換 / onUpdate 内の new 生成ゼロ / テキスト変更時のみ CanvasTexture 再描画
   ========================================================================== */

(function (global) {
  'use strict';

  /**
   * ChronosWorldCore.createWorld() が返した world へ5大建造物を装着する
   * @param {Object} world - ChronosWorldCore インスタンス
   */
  function attach(world) {
    if (!world || !world.available || !world.scene || typeof THREE === 'undefined') {
      return { attached: false };
    }

    const Data = global.ChronosData;
    const scene = world.scene;
    const camera = world.camera;
    const tex = world.textures;
    const mat = world.materials;
    const addMesh = world.helpers.addMesh;
    const makeGlowSprite = world.helpers.makeGlowSprite;
    const wrapTextLine = world.helpers.wrapTextLine;
    const maxAniso = world.helpers.maxAniso || 1;

    // 共通の軽量リソース
    const bronzeShadowMat = new THREE.MeshStandardMaterial({
      color: 0x16121b,
      roughness: 0.42,
      metalness: 0.85
    });
    const foxShelfGoldMat = new THREE.MeshStandardMaterial({
      color: 0xe5a93c,
      emissive: 0x78350f,
      emissiveIntensity: 0.24,
      roughness: 0.18,
      metalness: 0.92
    });
    const bedrockStoneMat = new THREE.MeshStandardMaterial({
      color: 0x0b1020,
      roughness: 0.82,
      metalness: 0.22
    });
    const rubyGlowMat = new THREE.MeshBasicMaterial({ color: 0xfb7185 });
    const brightGoldMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    /**
     * CanvasTexture をZ方向へ複数層スタックし、分厚い金属立体プレートを作るヘルパー
     * 奥層は暗ブロンズで影・厚みを作り、最前面だけ鮮やかなグラデーション文字で描画する
     */
    function buildExtrudedTextStack(planeW, planeH, layers, totalDepth, frontTex, backColorHex, parent) {
      const stackGroup = new THREE.Group();
      const geo = new THREE.PlaneGeometry(planeW, planeH);

      // 奥の厚み層（単一 alphaTest マテリアルを共有してドローコールを最小化）
      const depthMat = new THREE.MeshStandardMaterial({
        map: frontTex,
        color: backColorHex,
        alphaTest: 0.28,
        transparent: true,
        roughness: 0.36,
        metalness: 0.84,
        side: THREE.DoubleSide
      });

      const frontMat = new THREE.MeshBasicMaterial({
        map: frontTex,
        transparent: true,
        alphaTest: 0.12,
        side: THREE.DoubleSide
      });

      const safeLayers = Math.max(2, layers);
      for (let i = 0; i < safeLayers; i++) {
        const isFront = i === safeLayers - 1;
        const zOff = (i / (safeLayers - 1) - 0.5) * totalDepth;
        const mesh = new THREE.Mesh(geo, isFront ? frontMat : depthMat);
        mesh.position.z = zOff;
        stackGroup.add(mesh);
      }

      if (parent) parent.add(stackGroup);
      return { group: stackGroup, frontMat: frontMat, depthMat: depthMat };
    }

    /**
     * スクラッチ不要でY軸のみカメラを向かせる（鏡像や天地逆転を防ぎ常に読みやすい）
     */
    function faceCameraY(obj) {
      if (!camera || !obj) return;
      const dx = camera.position.x - obj.position.x;
      const dz = camera.position.z - obj.position.z;
      obj.rotation.y = Math.atan2(dx, dz);
    }

    // -------------------------------------------------------------------------
    // 1. 極太ゴシック・映画タイトル風 3D立体軸文字（「頑張る」「結果」＋動的強調）
    // -------------------------------------------------------------------------
    function createAxisLandmark() {
      const root = new THREE.Group();
      scene.add(root);

      const specs = [
        { key: 'effortPos', text: '頑張る ＋', pos: [12.8, 1.05, 0], fillTop: '#fffbeb', fillBot: '#f59e0b', edge: '#78350f', glowHex: 0xfbbf24, glowTex: tex.glowGoldTex, sign: 1, axis: 'effort' },
        { key: 'effortNeg', text: '頑張る −', pos: [-12.8, 1.05, 0], fillTop: '#ffe4e6', fillBot: '#e11d48', edge: '#4c0519', glowHex: 0xf43f5e, glowTex: tex.glowRoseTex, sign: -1, axis: 'effort' },
        { key: 'resultPos', text: '結果 ＋', pos: [0, 1.05, -12.8], fillTop: '#e0f2fe', fillBot: '#fbbf24', edge: '#1e3a8a', glowHex: 0x38bdf8, glowTex: tex.glowCyanTex, sign: 1, axis: 'result' },
        { key: 'resultNeg', text: '結果 −', pos: [0, 1.05, 12.8], fillTop: '#fecdd3', fillBot: '#be123c', edge: '#4c0519', glowHex: 0xfb7185, glowTex: tex.glowRoseTex, sign: -1, axis: 'result' }
      ];

      function makeAxisTex(spec) {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 192;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, 512, 192);

        // プレートなし・純粋な極太ゴシック文字の金属立体化
        ctx.font = '900 104px "Noto Sans JP", "Inter", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 18;
        ctx.strokeStyle = spec.edge;
        ctx.strokeText(spec.text, 256, 98);

        const g = ctx.createLinearGradient(0, 34, 0, 158);
        g.addColorStop(0, spec.fillTop);
        g.addColorStop(0.58, spec.fillBot);
        g.addColorStop(1, spec.edge);
        ctx.fillStyle = g;
        ctx.fillText(spec.text, 256, 98);

        const ct = new THREE.CanvasTexture(c);
        ct.encoding = THREE.sRGBEncoding;
        ct.anisotropy = maxAniso;
        return ct;
      }

      const items = [];
      const pedestalGeo = new THREE.CylinderGeometry(1.15, 1.48, 0.34, 8);
      const ringGeo = new THREE.TorusGeometry(1.22, 0.055, 8, 32);

      specs.forEach(function (sp) {
        const holder = new THREE.Group();
        holder.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
        root.add(holder);

        // 重厚な金属台座（床の縁の外側で宙に浮く礎）
        addMesh(holder, pedestalGeo, mat.darkStoneMat, [0, -1.02, 0], [0, Math.PI / 8, 0]);
        const ringMat = new THREE.MeshBasicMaterial({ color: sp.glowHex, transparent: true, opacity: 0.72 });
        addMesh(holder, ringGeo, ringMat, [0, -0.84, 0], [Math.PI / 2, 0, 0]);

        const textCanvasTex = makeAxisTex(sp);
        const textPivot = new THREE.Group();
        textPivot.position.set(0, 0.14, 0);
        holder.add(textPivot);

        const stack = buildExtrudedTextStack(3.4, 1.28, 8, 0.24, textCanvasTex, 0x261d14, textPivot);
        const halo = makeGlowSprite(sp.glowTex, 3.6, 0.48);
        halo.position.set(0, 0.08, -0.18);
        textPivot.add(halo);

        items.push({
          spec: sp,
          holder: holder,
          textPivot: textPivot,
          stack: stack,
          ringMat: ringMat,
          halo: halo,
          canvasTex: textCanvasTex,
          curScale: 1.0,
          curOpacity: 0.85
        });
      });

      function onRefresh() {
        // Webフォント読込完了後の鮮明化再描画
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const next = makeAxisTex(it.spec);
          it.stack.frontMat.map = next;
          it.stack.depthMat.map = next;
          if (it.canvasTex && it.canvasTex.dispose) it.canvasTex.dispose();
          it.canvasTex = next;
          it.stack.frontMat.needsUpdate = true;
          it.stack.depthMat.needsUpdate = true;
        }
      }

      function onUpdate(delta, elapsed, snap) {
        const state = (snap && snap.actionState) || 'abyssPull';
        const dailyRatio = Math.max(-1, Math.min(1, (snap && snap.dailyRatio) || 0));
        const k = Math.min(1, delta * 5.0);

        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const isPos = it.spec.sign > 0;
          let targetScale = 0.96;
          let targetOpacity = 0.72;
          let targetHalo = 0.34;
          let pulse = 0;

          if (state === 'running') {
            targetScale = isPos ? 1.26 : 0.78;
            targetOpacity = isPos ? 1.0 : 0.42;
            targetHalo = isPos ? 0.78 : 0.14;
            if (isPos) pulse = Math.sin(elapsed * 4.5) * 0.04;
          } else if (state === 'abyssPull') {
            targetScale = !isPos ? 1.28 : 0.80;
            targetOpacity = !isPos ? 1.0 : 0.45;
            targetHalo = !isPos ? 0.86 : 0.16;
            if (!isPos) pulse = Math.sin(elapsed * 6.0) * 0.05;
          } else if (state === 'classShield' || state === 'sleepShield') {
            targetScale = isPos ? 1.02 : 0.84;
            targetOpacity = isPos ? 0.88 : 0.48;
            targetHalo = isPos ? 0.42 : 0.16;
          } else {
            // breakShield
            targetScale = isPos ? 1.06 : 0.86;
            targetOpacity = isPos ? 0.90 : 0.50;
            targetHalo = isPos ? 0.48 : 0.18;
          }

          // 旅人の現在座標で + / - 側を軽く重み付け
          targetScale += (isPos ? dailyRatio : -dailyRatio) * 0.10;
          it.curScale += (targetScale + pulse - it.curScale) * k;
          it.curOpacity += (targetOpacity - it.curOpacity) * k;

          it.textPivot.scale.setScalar(it.curScale);
          it.textPivot.position.y = 0.14 + Math.sin(elapsed * 1.9 + i * 1.4) * 0.07;
          it.stack.frontMat.opacity = it.curOpacity;
          it.ringMat.opacity = it.curOpacity * 0.78;
          it.halo.material.opacity += (targetHalo - it.halo.material.opacity) * k;

          // Y軸だけカメラ正面へスムーズ指向（ワールド座標系ベースで計算）
          const dx = camera.position.x - it.holder.position.x;
          const dz = camera.position.z - it.holder.position.z;
          it.textPivot.rotation.y = Math.atan2(dx, dz);
        }
      }

      return { id: 'axis-titles', onRefresh: onRefresh, onUpdate: onUpdate };
    }

    // -------------------------------------------------------------------------
    // 2. 負の領域（Q3）深淵溶岩グラフィック ＋『一秒永遠』巨大時計塔
    // -------------------------------------------------------------------------
    function createAbyssLandmark() {
      const root = new THREE.Group();
      scene.add(root);

      // Q3床面（-5.5, 0.025, +5.5）に密着するカスタムGLSL灼熱溶岩亀裂オーバーレイ
      const lavaUniforms = {
        uTime: { value: 0 },
        uPull: { value: 1.0 },
        uShieldTint: { value: new THREE.Color(0x818cf8) },
        uShieldMix: { value: 0.0 }
      };
      const lavaMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: lavaUniforms,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uPull;
          uniform vec3 uShieldTint;
          uniform float uShieldMix;
          varying vec2 vUv;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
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
              p = p * 2.05 + vec2(3.1, 7.4);
              a *= 0.5;
            }
            return v;
          }

          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float edgeFade = smoothstep(1.05, 0.52, max(abs(p.x), abs(p.y)));
            float cornerDist = length(vUv - vec2(0.22, 0.78));
            float heatBias = smoothstep(0.95, 0.08, cornerDist);

            float n1 = fbm(vUv * 6.5 + vec2(uTime * 0.07, -uTime * 0.05));
            float n2 = fbm(vUv * 12.0 - vec2(uTime * 0.09, uTime * 0.06));
            // ひび割れ状に鋭い発光ラインを作る
            float ridge = 1.0 - abs(n1 * 2.0 - 1.0);
            float crack = pow(clamp(ridge * 0.85 + n2 * 0.25, 0.0, 1.0), 4.2);

            float pulse = 0.78 + 0.22 * sin(uTime * (2.6 + uPull * 1.4) + cornerDist * 9.0);
            vec3 hotCol = mix(vec3(0.75, 0.06, 0.20), vec3(1.0, 0.42, 0.08), clamp(crack * 1.4, 0.0, 1.0));
            hotCol = mix(hotCol, vec3(1.0, 0.90, 0.55), smoothstep(0.68, 0.96, crack));
            vec3 col = mix(hotCol, uShieldTint * 0.65, uShieldMix);

            float alpha = (crack * 0.82 + heatBias * 0.14) * edgeFade * pulse * (0.45 + uPull * 0.55);
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
          }
        `
      });
      addMesh(root, new THREE.PlaneGeometry(10.6, 10.6), lavaMat, [-5.5, 0.026, 5.5], [-Math.PI / 2, 0, 0]);

      // InstancedMesh: 黒曜石と紅蓮結晶のスパイク群（28本、1ドローコール）
      const spikeCount = 28;
      const spikeMesh = new THREE.InstancedMesh(
        new THREE.ConeGeometry(0.32, 1.95, 5),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x4c0519, emissiveIntensity: 0.48, roughness: 0.24, metalness: 0.78 }),
        spikeCount
      );
      const dummy = new THREE.Object3D();
      const sCol = new THREE.Color();
      for (let i = 0; i < spikeCount; i++) {
        const ring = i < 12 ? 0 : 1;
        const ang = (i / (ring === 0 ? 12 : 16)) * Math.PI * 2 + ring * 0.4;
        const rad = ring === 0 ? 3.55 + (i % 3) * 0.35 : 4.75 + (i % 2) * 0.45;
        let sx = -8.6 + Math.cos(ang) * rad;
        let sz = 8.6 + Math.sin(ang) * rad;
        // 街道中心線と床外縁から安全にクランプ
        sx = Math.max(-10.7, Math.min(-1.6, sx));
        sz = Math.max(1.6, Math.min(10.7, sz));
        const hScale = ring === 0 ? 0.65 + (i % 4) * 0.28 : 0.48 + (i % 3) * 0.22;
        dummy.position.set(sx, hScale * 0.78, sz);
        dummy.rotation.set((Math.sin(i * 2.3) * 0.28), i * 0.8, (Math.cos(i * 1.9) * 0.28));
        dummy.scale.set(0.8 + (i % 3) * 0.2, hScale, 0.8 + (i % 2) * 0.25);
        dummy.updateMatrix();
        spikeMesh.setMatrixAt(i, dummy.matrix);
        sCol.setHex(i % 4 === 0 ? 0x9f1239 : 0x160a1c);
        spikeMesh.setColorAt(i, sCol);
      }
      spikeMesh.instanceMatrix.needsUpdate = true;
      if (spikeMesh.instanceColor) spikeMesh.instanceColor.needsUpdate = true;
      spikeMesh.castShadow = true;
      root.add(spikeMesh);

      // 『一秒永遠』巨大深淵時計塔（高さ上限 y <= 5.2 厳守）
      const clockGroup = new THREE.Group();
      clockGroup.position.set(-8.6, 0, 8.6);
      root.add(clockGroup);

      // 黒曜石ベースリング
      addMesh(clockGroup, new THREE.CylinderGeometry(2.55, 2.95, 0.36, 8), mat.obsidianMat, [0, 0.18, 0], [0, Math.PI / 8, 0], 'receive');
      addMesh(clockGroup, new THREE.TorusGeometry(2.45, 0.08, 8, 48), new THREE.MeshBasicMaterial({ color: 0xf43f5e }), [0, 0.37, 0], [Math.PI / 2, 0, 0]);

      // ブラックホールコア & 降着円盤
      const coreGroup = new THREE.Group();
      coreGroup.position.set(0, 1.95, 0);
      clockGroup.add(coreGroup);

      addMesh(coreGroup, new THREE.SphereGeometry(1.12, 32, 24), new THREE.MeshBasicMaterial({ color: 0x010003 }));
      const photonRim = addMesh(
        coreGroup,
        new THREE.TorusGeometry(1.16, 0.07, 12, 56),
        new THREE.MeshBasicMaterial({ color: 0xffd1dc, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending })
      );
      const abyssAura = makeGlowSprite(tex.glowRoseTex, 6.8, 0.68);
      coreGroup.add(abyssAura);

      const diskUniforms = { uTime: { value: 0 }, uPull: { value: 1.0 } };
      const diskMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: diskUniforms,
        vertexShader: `
          varying vec3 vPos;
          void main() {
            vPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uPull;
          varying vec3 vPos;
          void main() {
            float r = length(vPos.xy);
            float t = clamp((r - 1.18) / 2.05, 0.0, 1.0);
            float ang = atan(vPos.y, vPos.x);
            float bands = 0.58 + 0.42 * (sin(ang * 5.0 + r * 5.8 - uTime * (2.6 + uPull * 1.8)) * 0.6 + sin(ang * 9.0 - r * 3.8 - uTime * 3.2) * 0.4);
            float edge = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.62, 1.0, t));
            vec3 col = mix(vec3(1.0, 0.88, 0.92), vec3(0.98, 0.20, 0.40), smoothstep(0.0, 0.45, t));
            col = mix(col, vec3(0.45, 0.08, 0.36), smoothstep(0.42, 1.0, t));
            gl_FragColor = vec4(col * (1.05 + uPull * 0.45), edge * bands * 0.92);
          }
        `
      });
      const accretionDisk = addMesh(coreGroup, new THREE.RingGeometry(1.18, 3.22, 68, 3), diskMat, null, [Math.PI / 2.6, 0.22, 0]);

      // 巨大時計リング・歯車・逆回転針
      const dialPivot = new THREE.Group();
      dialPivot.position.set(0, 1.95, 0);
      clockGroup.add(dialPivot);

      const clockRim = addMesh(dialPivot, new THREE.TorusGeometry(1.88, 0.11, 10, 48), bronzeShadowMat);
      addMesh(dialPivot, new THREE.TorusGeometry(1.68, 0.04, 8, 48), rubyGlowMat);

      // 12個の刻み歯車マーカー（InstancedMesh）
      const tickMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.34, 0.14), foxShelfGoldMat, 12);
      for (let t = 0; t < 12; t++) {
        const a = (t / 12) * Math.PI * 2;
        dummy.position.set(Math.cos(a) * 1.88, Math.sin(a) * 1.88, 0);
        dummy.rotation.set(0, 0, a + Math.PI / 2);
        dummy.scale.set(1, t % 3 === 0 ? 1.35 : 0.88, 1);
        dummy.updateMatrix();
        tickMesh.setMatrixAt(t, dummy.matrix);
      }
      tickMesh.instanceMatrix.needsUpdate = true;
      dialPivot.add(tickMesh);

      const handHour = new THREE.Group();
      addMesh(handHour, new THREE.BoxGeometry(0.12, 1.08, 0.08), rubyGlowMat, [0, 0.45, 0.12]);
      dialPivot.add(handHour);

      const handMin = new THREE.Group();
      addMesh(handMin, new THREE.BoxGeometry(0.07, 1.56, 0.08), brightGoldMat, [0, 0.68, 0.16]);
      dialPivot.add(handMin);

      // 『一秒永遠』立体刻印プレート（y = 4.45、重なり防止上限 y <= 5.2 厳守）
      function makeAbyssTitleTex() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 160;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, 512, 160);
        ctx.font = '900 102px "Noto Sans JP", "Inter", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 18;
        ctx.strokeStyle = '#3b0720';
        ctx.strokeText('一秒永遠', 256, 82);
        const g = ctx.createLinearGradient(0, 26, 0, 140);
        g.addColorStop(0, '#ffe4e6');
        g.addColorStop(0.55, '#fb7185');
        g.addColorStop(1, '#9f1239');
        ctx.fillStyle = g;
        ctx.fillText('一秒永遠', 256, 82);
        const ct = new THREE.CanvasTexture(c);
        ct.encoding = THREE.sRGBEncoding;
        ct.anisotropy = maxAniso;
        return ct;
      }

      let titleTex = makeAbyssTitleTex();
      const titlePivot = new THREE.Group();
      titlePivot.position.set(0, 4.45, 0);
      clockGroup.add(titlePivot);
      const titleStack = buildExtrudedTextStack(3.1, 0.98, 8, 0.22, titleTex, 0x2c0a18, titlePivot);

      function onRefresh() {
        const next = makeAbyssTitleTex();
        titleStack.frontMat.map = next;
        titleStack.depthMat.map = next;
        if (titleTex && titleTex.dispose) titleTex.dispose();
        titleTex = next;
      }

      function onUpdate(delta, elapsed, snap) {
        const state = (snap && snap.actionState) || 'abyssPull';
        const isPull = state === 'abyssPull';
        const isClass = state === 'classShield';
        const isSleep = state === 'sleepShield';
        const isShield = isClass || isSleep || state === 'breakShield';

        const lk = Math.min(1, delta * 3.0);
        lavaUniforms.uTime.value = elapsed;
        lavaUniforms.uPull.value += ((isPull ? 1.5 : isShield ? 0.15 : 0.55) - lavaUniforms.uPull.value) * lk;
        lavaUniforms.uShieldMix.value += ((isShield ? 0.72 : 0.0) - lavaUniforms.uShieldMix.value) * lk;
        if (isClass) lavaUniforms.uShieldTint.value.setHex(0x818cf8);
        else if (isSleep) lavaUniforms.uShieldTint.value.setHex(0x38bdf8);
        else lavaUniforms.uShieldTint.value.setHex(0x34d399);

        diskUniforms.uTime.value = elapsed;
        diskUniforms.uPull.value = lavaUniforms.uPull.value;
        accretionDisk.rotation.z = -elapsed * (isPull ? 2.2 : isShield ? 0.25 : 0.75);

        // 時計と『一秒永遠』文字をカメラへ滑らかに正対させる
        const dx = camera.position.x - clockGroup.position.x;
        const dz = camera.position.z - clockGroup.position.z;
        const faceYaw = Math.atan2(dx, dz);
        dialPivot.rotation.y = faceYaw;
        titlePivot.rotation.y = faceYaw;
        photonRim.rotation.y = faceYaw;

        // 停止引き戻し中は激しく逆回転＆脈動！シールド中は穏やかに抑制
        const handSpeed = isPull ? 3.8 : isShield ? 0.06 : 0.45;
        handMin.rotation.z += delta * handSpeed;
        handHour.rotation.z += delta * handSpeed * 0.22;
        clockRim.rotation.z = elapsed * (isPull ? -0.55 : -0.10);

        const sPulse = isPull ? 1.0 + Math.sin(elapsed * 7.0) * 0.045 : 0.96;
        titlePivot.scale.setScalar(sPulse);
        abyssAura.material.opacity = isPull ? 0.78 + Math.sin(elapsed * 5.0) * 0.14 : isShield ? 0.28 : 0.48;
      }

      return { id: 'abyss-clock', onRefresh: onRefresh, onUpdate: onUpdate };
    }

    // -------------------------------------------------------------------------
    // 3. 円盤外・20世紀FOX風「目標まで」巨大モニュメント（Step 4 全部入り）
    // -------------------------------------------------------------------------
    function createFoxMonumentLandmark() {
      const root = new THREE.Group();
      root.position.set(13.4, -0.6, -13.4);
      root.rotation.y = -Math.PI / 4;
      scene.add(root);

      // 逆角錐の暗い石土台（円盤外に堂々と浮かぶ基盤）
      addMesh(root, new THREE.CylinderGeometry(4.0, 0.75, 4.4, 8), bedrockStoneMat, [0, -2.2, 0], [0, Math.PI / 8, 0]);
      // 多段の真鍮＆大理石ピラミッド台座
      addMesh(root, new THREE.BoxGeometry(6.6, 0.65, 3.6), mat.darkStoneMat, [0, 0.32, 0], null, 'both');
      addMesh(root, new THREE.BoxGeometry(6.1, 0.42, 3.1), mat.ivoryMarbleMat, [0, 0.85, 0], null, 'both');
      addMesh(root, new THREE.BoxGeometry(5.6, 0.28, 2.7), foxShelfGoldMat, [0, 1.20, 0], null, 'both');

      // 背面壁（文字の透けを完全解消する濃いダークブロンズ階段状バックウォール）
      addMesh(root, new THREE.BoxGeometry(5.1, 4.85, 0.68), bronzeShadowMat, [0, 3.76, -0.58], null, 'both');
      addMesh(root, new THREE.BoxGeometry(4.4, 0.52, 0.72), bronzeShadowMat, [0, 6.42, -0.58], null, 'cast');
      addMesh(root, new THREE.BoxGeometry(5.3, 0.14, 0.86), foxShelfGoldMat, [0, 6.20, -0.54]);

      // 3段の文字を支える張り出し黄金棚板
      const shelfSpecs = [
        { y: 1.56, w: 5.2, d: 1.48 }, // 下段（目標タイトル）
        { y: 2.86, w: 4.5, d: 1.38 }, // 中段（「目標まで」）
        { y: 3.92, w: 4.1, d: 1.32 }  // 上段（特大日数数字）
      ];
      shelfSpecs.forEach(function (sh) {
        addMesh(root, new THREE.BoxGeometry(sh.w, 0.16, sh.d), foxShelfGoldMat, [0, sh.y, 0.08], null, 'both');
      });

      // 左右の階段状ピロン塔＋頂上ライト器具（計4基）
      const lightHeads = [];
      [-2.85, 2.85].forEach(function (px, sideIdx) {
        addMesh(root, new THREE.BoxGeometry(0.92, 4.6, 1.45), mat.ivoryMarbleMat, [px, 3.55, -0.15], null, 'both');
        addMesh(root, new THREE.BoxGeometry(1.06, 0.24, 1.62), foxShelfGoldMat, [px, 5.95, -0.15]);
        addMesh(root, new THREE.BoxGeometry(0.72, 1.1, 1.1), mat.darkStoneMat, [px, 6.55, -0.15], null, 'cast');
        // 各塔の前後2基、計4基の丸いライト器具
        [-0.35, 0.35].forEach(function (lz) {
          addMesh(root, new THREE.SphereGeometry(0.22, 14, 12), brightGoldMat, [px, 7.22, -0.15 + lz]);
          const sp = makeGlowSprite(tex.glowGoldTex, 1.8, 0.72);
          sp.position.set(px, 7.22, -0.15 + lz);
          root.add(sp);
          lightHeads.push({ sprite: sp, phase: sideIdx * 1.4 + lz * 2.0 });
        });
      });

      // 正面下から黄金文字を照らす強めのPointLight
      const upLight = new THREE.PointLight(0xffd275, 2.6, 18, 1.5);
      upLight.position.set(0, 1.8, 3.4);
      root.add(upLight);

      // 背面から斜め上空へ交差する4本の青白色サーチライト（文字正面を絶対に塞がない）
      const beamUniforms = { uTime: { value: 0 }, uIntensity: { value: 0.48 } };
      const beamMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: beamUniforms,
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uIntensity;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            float rim = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.35);
            float vFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.08, vUv.y);
            vec3 col = mix(vec3(0.88, 0.95, 1.0), vec3(0.38, 0.65, 0.98), vUv.y);
            gl_FragColor = vec4(col, rim * vFade * uIntensity);
          }
        `
      });

      const beamGeo = new THREE.ConeGeometry(1.45, 22, 24, 1, true);
      beamGeo.translate(0, 11, 0); // 底面ではなく頂点をピボットへ
      const beams = [];
      [
        { x: -3.2, z: -1.8, baseZ: -0.34, speed: 0.55, amp: 0.24, ph: 0.0 },
        { x: -1.9, z: -2.2, baseZ: -0.14, speed: 0.42, amp: 0.20, ph: 1.5 },
        { x: 1.9, z: -2.2, baseZ: 0.14, speed: 0.48, amp: 0.20, ph: 3.1 },
        { x: 3.2, z: -1.8, baseZ: 0.34, speed: 0.60, amp: 0.24, ph: 4.5 }
      ].forEach(function (cfg) {
        const pivot = new THREE.Group();
        pivot.position.set(cfg.x, 1.4, cfg.z);
        addMesh(pivot, beamGeo, beamMat, null, [0, 0, Math.PI]);
        pivot.rotation.z = cfg.baseZ;
        pivot.rotation.x = -0.18;
        root.add(pivot);
        beams.push({ pivot: pivot, cfg: cfg });
      });

      // 16層金属立体文字 CanvasTexture 群（残り日数 / 目標まで / 目標タイトル）
      function makeDaysTex(days) {
        const c = document.createElement('canvas');
        c.width = 768; c.height = 320;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, 768, 320);

        const numStr = String(Math.max(0, Math.floor(Number(days) || 0)));
        ctx.textBaseline = 'alphabetic';
        ctx.lineJoin = 'round';

        // 特大数字計測
        ctx.font = '900 228px "JetBrains Mono", "Inter", sans-serif';
        const numW = ctx.measureText(numStr).width;
        ctx.font = '900 68px "Noto Sans JP", sans-serif';
        const preW = ctx.measureText('あと').width;
        const sufW = ctx.measureText('日').width;
        const gap = 22;
        const totalW = preW + gap + numW + gap + sufW;
        const startX = (768 - totalW) * 0.5;
        const baseY = 248;

        const goldG = ctx.createLinearGradient(0, 42, 0, 258);
        goldG.addColorStop(0, '#fffdf5');
        goldG.addColorStop(0.45, '#fde047');
        goldG.addColorStop(0.85, '#f59e0b');
        goldG.addColorStop(1, '#b45309');

        ctx.textAlign = 'left';
        ctx.font = '900 68px "Noto Sans JP", sans-serif';
        ctx.lineWidth = 14; ctx.strokeStyle = '#3b2406';
        ctx.strokeText('あと', startX, baseY - 12);
        ctx.fillStyle = goldG; ctx.fillText('あと', startX, baseY - 12);

        ctx.font = '900 228px "JetBrains Mono", "Inter", sans-serif';
        ctx.lineWidth = 20; ctx.strokeStyle = '#291703';
        ctx.strokeText(numStr, startX + preW + gap, baseY);
        ctx.fillStyle = goldG; ctx.fillText(numStr, startX + preW + gap, baseY);

        ctx.font = '900 68px "Noto Sans JP", sans-serif';
        ctx.lineWidth = 14; ctx.strokeStyle = '#3b2406';
        ctx.strokeText('日', startX + preW + gap + numW + gap, baseY - 12);
        ctx.fillStyle = goldG; ctx.fillText('日', startX + preW + gap + numW + gap, baseY - 12);

        const ct = new THREE.CanvasTexture(c);
        ct.encoding = THREE.sRGBEncoding;
        ct.anisotropy = maxAniso;
        return ct;
      }

      function makeMidTex() {
        const c = document.createElement('canvas');
        c.width = 512; c.height = 128;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, 512, 128);
        ctx.font = '900 84px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round'; ctx.lineWidth = 14; ctx.strokeStyle = '#291703';
        ctx.strokeText('目標まで', 256, 68);
        const g = ctx.createLinearGradient(0, 20, 0, 114);
        g.addColorStop(0, '#fffef5'); g.addColorStop(0.6, '#fbbf24'); g.addColorStop(1, '#b45309');
        ctx.fillStyle = g;
        ctx.fillText('目標まで', 256, 68);
        const ct = new THREE.CanvasTexture(c);
        ct.encoding = THREE.sRGBEncoding;
        ct.anisotropy = maxAniso;
        return ct;
      }

      function makeGoalTex(title) {
        const c = document.createElement('canvas');
        c.width = 768; c.height = 160;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, 768, 160);
        const safeText = wrapTextLine(ctx, String(title || 'あと1ヶ月やり切る'), 700);
        ctx.font = '900 72px "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        // 長い目標名は自動縮小
        let fontSize = 72;
        while (ctx.measureText(safeText).width > 700 && fontSize > 38) {
          fontSize -= 4;
          ctx.font = `900 ${fontSize}px "Noto Sans JP", sans-serif`;
        }
        ctx.lineJoin = 'round'; ctx.lineWidth = 14; ctx.strokeStyle = '#291703';
        ctx.strokeText(safeText, 384, 84);
        const g = ctx.createLinearGradient(0, 32, 0, 134);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#fde047'); g.addColorStop(1, '#d97706');
        ctx.fillStyle = g;
        ctx.fillText(safeText, 384, 84);
        const ct = new THREE.CanvasTexture(c);
        ct.encoding = THREE.sRGBEncoding;
        ct.anisotropy = maxAniso;
        return ct;
      }

      let daysTex = makeDaysTex(30);
      let midTex = makeMidTex();
      let goalTex = makeGoalTex('あと1ヶ月やり切る');

      const daysStack = buildExtrudedTextStack(4.15, 1.72, 16, 0.88, daysTex, 0x2b1d0c, root);
      daysStack.group.position.set(0, 4.92, 0.14);

      const midStack = buildExtrudedTextStack(3.65, 0.90, 16, 0.82, midTex, 0x2b1d0c, root);
      midStack.group.position.set(0, 3.40, 0.16);

      const goalStack = buildExtrudedTextStack(4.85, 1.02, 16, 0.86, goalTex, 0x2b1d0c, root);
      goalStack.group.position.set(0, 2.22, 0.20);

      let lastSig = '';
      function onRefresh(snap) {
        const s = snap || {};
        const days = typeof s.daysRemaining === 'number'
          ? s.daysRemaining
          : (Data ? Data.computeDaysUntilJudgement(s.judgementDate) : 30);
        const title = String(s.goalTitle || 'あと1ヶ月やり切る');
        const sig = `${days}__${title}`;
        if (sig === lastSig) return;
        lastSig = sig;

        const nDays = makeDaysTex(days);
        daysStack.frontMat.map = nDays; daysStack.depthMat.map = nDays;
        if (daysTex && daysTex.dispose) daysTex.dispose();
        daysTex = nDays;

        const nMid = makeMidTex();
        midStack.frontMat.map = nMid; midStack.depthMat.map = nMid;
        if (midTex && midTex.dispose) midTex.dispose();
        midTex = nMid;

        const nGoal = makeGoalTex(title);
        goalStack.frontMat.map = nGoal; goalStack.depthMat.map = nGoal;
        if (goalTex && goalTex.dispose) goalTex.dispose();
        goalTex = nGoal;
      }

      function onUpdate(delta, elapsed, snap) {
        const state = (snap && snap.actionState) || 'abyssPull';
        const isFocus = state === 'running';
        const isPull = state === 'abyssPull';
        const isClass = state === 'classShield';
        const isSleep = state === 'sleepShield';

        beamUniforms.uTime.value = elapsed;
        const targetBeam = isFocus ? 0.62 : isPull ? 0.24 : isClass ? 0.44 : isSleep ? 0.30 : 0.46;
        beamUniforms.uIntensity.value += (targetBeam - beamUniforms.uIntensity.value) * Math.min(1, delta * 3.0);

        for (let i = 0; i < beams.length; i++) {
          const b = beams[i];
          b.pivot.rotation.z = b.cfg.baseZ + Math.sin(elapsed * b.cfg.speed + b.cfg.ph) * b.cfg.amp;
          b.pivot.rotation.x = -0.18 + Math.cos(elapsed * b.cfg.speed * 0.7 + b.cfg.ph) * 0.12;
        }

        for (let i = 0; i < lightHeads.length; i++) {
          lightHeads[i].sprite.material.opacity = 0.56 + Math.sin(elapsed * 2.4 + lightHeads[i].phase) * 0.16;
        }

        const targetUp = isFocus ? 3.1 : isPull ? 1.8 : 2.5;
        upLight.intensity += (targetUp - upLight.intensity) * Math.min(1, delta * 3.0);
      }

      return { id: 'fox-monument', onRefresh: onRefresh, onUpdate: onUpdate };
    }

    // -------------------------------------------------------------------------
    // 4. 仮装大賞モチーフ・3D縦型アナログ風レベルメーター建造物（パターンB）
    // -------------------------------------------------------------------------
    function createLevelMeterLandmark() {
      const root = new THREE.Group();
      root.position.set(17.2, -0.6, -9.6);
      root.rotation.y = -Math.PI / 4;
      scene.add(root);

      const TUBE_HEIGHT = 6.2;
      const TUBE_BOTTOM_Y = 0.95;
      const TUBE_RADIUS = 0.76;

      // 逆角錐の暗い石土台 ＋ 大理石＆真鍮八角台座
      addMesh(root, new THREE.CylinderGeometry(1.75, 0.42, 4.2, 8), bedrockStoneMat, [0, -2.1, 0], [0, Math.PI / 8, 0]);
      addMesh(root, new THREE.CylinderGeometry(1.42, 1.62, 0.55, 8), mat.darkStoneMat, [0, 0.27, 0], null, 'both');
      addMesh(root, new THREE.CylinderGeometry(1.16, 1.28, 0.40, 8), foxShelfGoldMat, [0, 0.75, 0], null, 'both');

      // 上部キャップ＋頂上祝祭ランプ
      const capY = TUBE_BOTTOM_Y + TUBE_HEIGHT;
      addMesh(root, new THREE.CylinderGeometry(1.08, 1.02, 0.34, 16), foxShelfGoldMat, [0, capY + 0.17, 0], null, 'cast');
      const crownLampMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      const crownLamp = addMesh(root, new THREE.SphereGeometry(0.36, 18, 16), crownLampMat, [0, capY + 0.62, 0]);
      const crownGlow = makeGlowSprite(tex.glowGoldTex, 2.4, 0.55);
      crownGlow.position.set(0, capY + 0.62, 0);
      root.add(crownGlow);

      // 真鍮の縦支柱4本＋強化中間リング
      const strutGeo = new THREE.CylinderGeometry(0.055, 0.055, TUBE_HEIGHT + 0.15, 8);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        addMesh(root, strutGeo, mat.brassMat, [Math.cos(a) * 0.90, TUBE_BOTTOM_Y + TUBE_HEIGHT * 0.5, Math.sin(a) * 0.90], null, 'cast');
      }
      addMesh(root, new THREE.TorusGeometry(0.84, 0.04, 8, 32), mat.brassMat, [0, TUBE_BOTTOM_Y + TUBE_HEIGHT * 0.5, 0], [Math.PI / 2, 0, 0]);
      addMesh(root, new THREE.TorusGeometry(0.84, 0.045, 8, 32), foxShelfGoldMat, [0, capY, 0], [Math.PI / 2, 0, 0]);

      // 透明ガラス管（r128互換: transparentのみ使用・transmission不使用）
      addMesh(
        root,
        new THREE.CylinderGeometry(TUBE_RADIUS, TUBE_RADIUS, TUBE_HEIGHT, 28, 1, true),
        new THREE.MeshPhysicalMaterial({
          color: 0xe0f2fe,
          roughness: 0.08,
          metalness: 0.15,
          transparent: true,
          opacity: 0.20,
          depthWrite: false,
          side: THREE.DoubleSide
        }),
        [0, TUBE_BOTTOM_Y + TUBE_HEIGHT * 0.5, 0]
      );

      // 絶対高さグラデーション連続液体バー（GLSL: 0%青緑 → 50%黄黄金 → 100%赤白熱）
      const liquidUniforms = {
        uTime: { value: 0 },
        uFill: { value: 0.01 },
        uHit100: { value: 0.0 }
      };
      const liquidGeo = new THREE.CylinderGeometry(0.60, 0.60, TUBE_HEIGHT, 24, 1, false);
      liquidGeo.translate(0, TUBE_HEIGHT * 0.5, 0); // 底面が y=0 になるようシフト
      const liquidMat = new THREE.ShaderMaterial({
        transparent: true,
        uniforms: liquidUniforms,
        vertexShader: `
          varying float vLocalY;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vLocalY = position.y / ${TUBE_HEIGHT.toFixed(2)};
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uFill;
          uniform float uHit100;
          varying float vLocalY;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            // 絶対高さ（現在の伸び量 vLocalY * uFill）で色を決定！
            // → 10%時は青緑のみ、50%付近で黄黄金、100%で初めて赤・白熱
            float absH = clamp(vLocalY * uFill, 0.0, 1.0);
            vec3 cBlue = vec3(0.08, 0.56, 0.96);
            vec3 cGreen = vec3(0.16, 0.86, 0.56);
            vec3 cGold = vec3(1.00, 0.78, 0.14);
            vec3 cRedHot = vec3(1.00, 0.24, 0.18);
            vec3 cWhite = vec3(1.00, 0.96, 0.82);

            vec3 col = mix(cBlue, cGreen, smoothstep(0.0, 0.34, absH));
            col = mix(col, cGold, smoothstep(0.32, 0.66, absH));
            col = mix(col, cRedHot, smoothstep(0.64, 0.94, absH));
            col = mix(col, cWhite, smoothstep(0.90, 1.00, absH) * 0.55);

            float wave = 0.88 + 0.12 * sin(absH * 28.0 - uTime * 4.2);
            float fres = 0.75 + 0.45 * pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 1.5);
            float flash = 1.0 + uHit100 * (0.45 + 0.45 * sin(uTime * 11.0));
            gl_FragColor = vec4(col * wave * fres * flash, 0.90);
          }
        `
      });
      const liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
      liquidMesh.position.y = TUBE_BOTTOM_Y;
      liquidMesh.scale.y = 0.01;
      root.add(liquidMesh);

      // パターンB: 純粋な総勉強時間（マイナス抜き）の淡い残光オーラバー＆消えない黄金指針リング
      const pureAuraGeo = new THREE.CylinderGeometry(0.68, 0.68, TUBE_HEIGHT, 20, 1, true);
      pureAuraGeo.translate(0, TUBE_HEIGHT * 0.5, 0);
      const pureAuraMesh = new THREE.Mesh(
        pureAuraGeo,
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.18,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      pureAuraMesh.position.y = TUBE_BOTTOM_Y;
      pureAuraMesh.scale.y = 0.01;
      root.add(pureAuraMesh);

      const pointerGroup = new THREE.Group();
      pointerGroup.position.y = TUBE_BOTTOM_Y + 0.05;
      addMesh(pointerGroup, new THREE.TorusGeometry(0.88, 0.052, 10, 36), foxShelfGoldMat, null, [Math.PI / 2, 0, 0]);
      addMesh(pointerGroup, new THREE.TorusGeometry(0.92, 0.022, 8, 36), brightGoldMat, null, [Math.PI / 2, 0, 0]);
      // 正面左右に飛び出す矢印マーカー（遠くからでも一目で純粋到達位置が分かる）
      addMesh(pointerGroup, new THREE.ConeGeometry(0.14, 0.30, 4), brightGoldMat, [-1.06, 0, 0.1], [0, 0, -Math.PI / 2]);
      addMesh(pointerGroup, new THREE.ConeGeometry(0.14, 0.30, 4), brightGoldMat, [1.06, 0, 0.1], [0, 0, Math.PI / 2]);
      const pointerGlow = makeGlowSprite(tex.glowGoldTex, 1.4, 0.55);
      pointerGlow.position.set(0, 0, 0.92);
      pointerGroup.add(pointerGlow);
      root.add(pointerGroup);

      // 軽量 0%〜100% 目盛り板（CanvasTexture 1枚を正面脇へ配置）
      function makeScaleTex() {
        const c = document.createElement('canvas');
        c.width = 192; c.height = 640;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, 192, 640);
        for (let pct = 0; pct <= 100; pct += 10) {
          const y = 608 - (pct / 100) * 576;
          const isMajor = pct === 0 || pct === 50 || pct === 100;
          ctx.strokeStyle = pct === 100 ? '#fef08a' : isMajor ? '#fbbf24' : 'rgba(186, 230, 253, 0.62)';
          ctx.lineWidth = isMajor ? 5 : 2.5;
          ctx.beginPath();
          ctx.moveTo(8, y);
          ctx.lineTo(isMajor ? 72 : 48, y);
          ctx.stroke();

          if (pct % 20 === 0 || pct === 50 || pct === 100) {
            ctx.fillStyle = pct === 100 ? '#fef08a' : isMajor ? '#fde68a' : '#cbd5e1';
            ctx.font = isMajor ? '900 34px "JetBrains Mono", monospace' : '700 24px "JetBrains Mono", monospace';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(`${pct}%`, 80, y);
          }
        }
        const ct = new THREE.CanvasTexture(c);
        ct.encoding = THREE.sRGBEncoding;
        ct.anisotropy = maxAniso;
        return ct;
      }

      const scalePlateTex = makeScaleTex();
      addMesh(
        root,
        new THREE.PlaneGeometry(1.18, TUBE_HEIGHT + 0.56),
        new THREE.MeshBasicMaterial({ map: scalePlateTex, transparent: true, opacity: 0.92, side: THREE.DoubleSide }),
        [1.46, TUBE_BOTTOM_Y + TUBE_HEIGHT * 0.5, 0.25]
      );

      // 100% 到達時の祝祭パーティクル（ぼかし丸 softDotTex 使用）
      const fxCount = 36;
      const fxGeo = new THREE.BufferGeometry();
      const fxPos = new Float32Array(fxCount * 3);
      const fxPhase = new Float32Array(fxCount);
      for (let i = 0; i < fxCount; i++) fxPhase[i] = i / fxCount;
      fxGeo.setAttribute('position', new THREE.BufferAttribute(fxPos, 3));
      const fxAttr = fxGeo.attributes.position;
      const fxPoints = new THREE.Points(
        fxGeo,
        new THREE.PointsMaterial({
          map: tex.softDotTex,
          color: 0xfef08a,
          size: 0.44,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      );
      fxPoints.visible = false;
      root.add(fxPoints);

      let curNetFill = 0.01;
      let curPureFill = 0.01;

      function onUpdate(delta, elapsed, snap) {
        const s = snap || {};
        const targetNet = Math.max(0.01, Math.min(1.0, Number(s.seasonNetRatio) || 0));
        const targetPure = Math.max(0.01, Math.min(1.0, Number(s.seasonPureRatio) || 0));
        const k = Math.min(1, delta * 3.8);

        curNetFill += (targetNet - curNetFill) * k;
        curPureFill += (targetPure - curPureFill) * k;

        liquidMesh.scale.y = curNetFill;
        liquidUniforms.uTime.value = elapsed;
        liquidUniforms.uFill.value = curNetFill;

        pureAuraMesh.scale.y = curPureFill;
        pointerGroup.position.y = TUBE_BOTTOM_Y + curPureFill * TUBE_HEIGHT;

        const reached = (Number(s.seasonNetRatio) || 0) >= 1.0;
        liquidUniforms.uHit100.value += ((reached ? 1.0 : 0.0) - liquidUniforms.uHit100.value) * Math.min(1, delta * 4);

        if (reached) {
          crownGlow.scale.setScalar(3.6 + Math.sin(elapsed * 9.0) * 0.65);
          crownGlow.material.opacity = 0.95;
          crownLamp.scale.setScalar(1.22 + Math.sin(elapsed * 9.0) * 0.14);
          fxPoints.visible = true;
          for (let i = 0; i < fxCount; i++) {
            fxPhase[i] += delta * 0.72;
            if (fxPhase[i] > 1) fxPhase[i] -= 1;
            const p = fxPhase[i];
            const ang = p * 7.0 + i * 1.3;
            const rad = 0.4 + p * 1.9;
            fxAttr.setXYZ(i, Math.cos(ang) * rad, capY + 0.5 + p * 2.8, Math.sin(ang) * rad);
          }
          fxAttr.needsUpdate = true;
        } else {
          crownGlow.scale.setScalar(1.9 + curNetFill * 0.9);
          crownGlow.material.opacity = 0.42 + curNetFill * 0.35;
          crownLamp.scale.setScalar(1.0);
          fxPoints.visible = false;
        }
      }

      return { id: 'level-meter', onUpdate: onUpdate };
    }

    // -------------------------------------------------------------------------
    // 5. 神聖な誓約看板アップグレード（神殿アーチ・厚真鍮額縁・聖火柱・聖光オーラ）
    // -------------------------------------------------------------------------
    function createSacredSignboardLandmark() {
      const root = new THREE.Group();
      root.position.set(1.75, 0, -9.2);
      root.rotation.y = 0.25;
      scene.add(root);

      // 重厚な二段石台座
      addMesh(root, new THREE.BoxGeometry(5.8, 0.36, 1.48), mat.darkStoneMat, [0, 0.18, 0], null, 'both');
      addMesh(root, new THREE.BoxGeometry(5.25, 0.28, 1.08), foxShelfGoldMat, [0, 0.48, 0], null, 'both');

      // 背面大理石パネル
      addMesh(root, new THREE.BoxGeometry(4.86, 3.44, 0.36), mat.ivoryMarbleMat, [0, 2.28, 0], null, 'both');

      // 厚い立体真鍮額縁（4辺フレーム＋四隅の装飾鋲）
      addMesh(root, new THREE.BoxGeometry(5.24, 0.22, 0.50), foxShelfGoldMat, [0, 3.96, 0.04], null, 'cast');
      addMesh(root, new THREE.BoxGeometry(5.24, 0.22, 0.50), foxShelfGoldMat, [0, 0.62, 0.04], null, 'cast');
      addMesh(root, new THREE.BoxGeometry(0.22, 3.56, 0.50), foxShelfGoldMat, [-2.51, 2.29, 0.04], null, 'cast');
      addMesh(root, new THREE.BoxGeometry(0.22, 3.56, 0.50), foxShelfGoldMat, [2.51, 2.29, 0.04], null, 'cast');
      const rivetGeo = new THREE.OctahedronGeometry(0.11, 0);
      [[-2.51, 3.96], [2.51, 3.96], [-2.51, 0.62], [2.51, 0.62]].forEach(function (pt) {
        addMesh(root, rivetGeo, brightGoldMat, [pt[0], pt[1], 0.30]);
      });

      // 神殿のアーチ（二重半円 TorusGeometry ＋ 中央キーストーン）
      const archOuter = addMesh(root, new THREE.TorusGeometry(2.58, 0.14, 10, 48, Math.PI), mat.ivoryMarbleMat, [0, 3.55, 0.02], null, 'cast', [1.0, 0.38, 1.0]);
      archOuter.rotation.z = 0;
      addMesh(root, new THREE.TorusGeometry(2.40, 0.07, 8, 44, Math.PI), foxShelfGoldMat, [0, 3.55, 0.10], null, false, [1.0, 0.36, 1.0]);
      addMesh(root, new THREE.BoxGeometry(0.50, 0.44, 0.44), foxShelfGoldMat, [0, 4.52, 0.06], null, 'cast');
      addMesh(root, new THREE.OctahedronGeometry(0.16, 0), brightGoldMat, [0, 4.80, 0.16]);

      // 左右の溝付き大理石聖火柱＋真鍮火皿＋揺らめく聖火スプライト
      const flames = [];
      [-2.92, 2.92].forEach(function (lx, idx) {
        addMesh(root, new THREE.CylinderGeometry(0.15, 0.21, 3.55, 12), mat.ivoryMarbleMat, [lx, 1.85, 0.10], null, 'cast');
        addMesh(root, new THREE.CylinderGeometry(0.32, 0.16, 0.22, 10), foxShelfGoldMat, [lx, 3.68, 0.10]);
        addMesh(root, new THREE.OctahedronGeometry(0.13, 0), brightGoldMat, [lx, 3.92, 0.10]);
        const fl = makeGlowSprite(tex.glowGoldTex, 1.55, 0.85);
        fl.position.set(lx, 4.02, 0.10);
        root.add(fl);
        flames.push({ sp: fl, ph: idx * 2.1 });
      });

      // 背後でゆっくり回転する控えめな聖光オーラ（文字の視認性を邪魔しない opacity）
      const backAura = addMesh(
        root,
        new THREE.PlaneGeometry(6.8, 6.8),
        new THREE.MeshBasicMaterial({
          map: tex.goldenMandalaTex,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        }),
        [0, 2.45, -0.34]
      );

      // 高解像度タスク看板フェイス（userData.isSignboard で3Dタップ起動を維持）
      const sbCanvas = document.createElement('canvas');
      sbCanvas.width = 1024;
      sbCanvas.height = 704;
      const sbCtx = sbCanvas.getContext('2d');
      const sbTex = new THREE.CanvasTexture(sbCanvas);
      sbTex.encoding = THREE.sRGBEncoding;
      sbTex.anisotropy = maxAniso;
      const sbFace = addMesh(root, new THREE.PlaneGeometry(4.56, 3.14), new THREE.MeshBasicMaterial({ map: sbTex }), [0, 2.28, 0.20]);
      sbFace.userData = { isSignboard: true };

      let lastSbSig = '';
      function redraw(snap, force) {
        const s = snap || {};
        const goalTitle = String(s.goalTitle || 'あと1ヶ月やり切る');
        const tasks = Array.isArray(s.tasks) ? s.tasks : [];
        const sig = `${goalTitle}__${tasks.map(function (t) { return (t.done ? '1' : '0') + ':' + t.text; }).join('|')}`;
        if (!force && sig === lastSbSig) return;
        lastSbSig = sig;

        const bg = sbCtx.createLinearGradient(0, 0, 0, 704);
        bg.addColorStop(0, '#0c1328');
        bg.addColorStop(1, '#060916');
        sbCtx.fillStyle = bg;
        sbCtx.fillRect(0, 0, 1024, 704);

        sbCtx.strokeStyle = '#d9a441';
        sbCtx.lineWidth = 10;
        sbCtx.strokeRect(20, 20, 984, 664);
        sbCtx.strokeStyle = 'rgba(254, 240, 138, 0.44)';
        sbCtx.lineWidth = 3;
        sbCtx.strokeRect(38, 38, 948, 628);

        sbCtx.fillStyle = '#fbbf24';
        sbCtx.font = 'bold 34px "Cinzel", Georgia, serif';
        sbCtx.textAlign = 'center';
        sbCtx.fillText('CHRONOS COVENANT ALTAR', 512, 102);

        sbCtx.fillStyle = '#ffffff';
        sbCtx.font = '900 46px "Noto Sans JP", sans-serif';
        sbCtx.fillText(wrapTextLine(sbCtx, goalTitle, 880), 512, 174);

        sbCtx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
        sbCtx.lineWidth = 3;
        sbCtx.beginPath();
        sbCtx.moveTo(76, 212);
        sbCtx.lineTo(948, 212);
        sbCtx.stroke();

        sbCtx.textAlign = 'left';
        sbCtx.font = '700 38px "Noto Sans JP", sans-serif';
        if (tasks.length === 0) {
          sbCtx.fillStyle = '#94a3b8';
          sbCtx.textAlign = 'center';
          sbCtx.fillText('タップして誓約タスクを刻む', 512, 420);
        } else {
          tasks.slice(0, 5).forEach(function (t, idx) {
            const y = 292 + idx * 78;
            sbCtx.fillStyle = t.done ? '#34d399' : '#fbbf24';
            sbCtx.fillText(t.done ? '✓' : '◆', 76, y);
            sbCtx.fillStyle = t.done ? '#64748b' : '#f1f5f9';
            sbCtx.fillText(wrapTextLine(sbCtx, t.text, 780), 136, y);
          });
        }
        sbTex.needsUpdate = true;
      }

      redraw({}, true);

      function onRefresh(snap) {
        redraw(snap, true);
      }

      function onUpdate(delta, elapsed) {
        backAura.rotation.z = elapsed * 0.14;
        for (let i = 0; i < flames.length; i++) {
          const f = flames[i];
          const flick = Math.sin(elapsed * 7.5 + f.ph) * 0.14 + Math.cos(elapsed * 13.0 + f.ph) * 0.06;
          f.sp.scale.set(1.52 + flick, 1.62 + flick * 1.3, 1);
          f.sp.material.opacity = 0.78 + flick * 0.6;
        }
      }

      return { id: 'sacred-signboard', tapObjects: [sbFace], onRefresh: onRefresh, onUpdate: onUpdate };
    }

    // 5大ランドマークすべてを登録
    world.registerLandmark(createAxisLandmark());
    world.registerLandmark(createAbyssLandmark());
    world.registerLandmark(createFoxMonumentLandmark());
    world.registerLandmark(createLevelMeterLandmark());
    world.registerLandmark(createSacredSignboardLandmark());

    return { attached: true };
  }

  global.ChronosLandmarks = {
    attach: attach
  };
})(window);
