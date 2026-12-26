/*
 * GYLPH skeletal-character bridge (integration-lab prototype)
 * Loads the v6 GLB with Three.js, but renders it through the game's existing
 * WebGL context so the character shares the game's depth buffer and camera.
 * The original procedural character remains the automatic fallback.
 */
(() => {
  'use strict';

  const api = window.GYLPHCharacterIntegration = {
    state: 'loading',
    error: null,
    clipCount: 0,
    boneCount: 0,
    modelName: 'GYLPH_Master_Character_v6.glb'
  };

  const originalDrawPerson = window.drawPerson;
  if (typeof originalDrawPerson !== 'function' || typeof Renderer !== 'function') {
    api.state = 'error';
    api.error = 'The character bridge must load after engine.js and anim.js.';
    console.error('[GYLPH character]', api.error);
    return;
  }

  const BONE_LIMIT = 22;
  const TARGET_HEIGHT = 2.15;
  const ATTACK_NAMES = [
    'GS Overhead hack',
    'GS Horizontal cleave',
    'GS Reverse cleave',
    'GS Rising slash',
    'GS Heavy finisher'
  ];
  // The original combat controller currently completes these moves faster
  // than the authored clips. These initial playback rates fit the existing
  // combat windows without changing hit detection or damage rules.
  const ATTACK_RATES = [1.46, 1.42, 1.38, 1.46, 1.96];

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
      gl.deleteShader(shader);
      throw new Error(message);
    }
    return shader;
  }

  const SKIN_VERTEX = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec2 aUv;
    attribute vec4 aJoints;
    attribute vec4 aWeights;
    uniform mat4 uViewProjection;
    uniform mat4 uModel;
    uniform mat4 uBind;
    uniform mat4 uBindInverse;
    uniform mat4 uBones[22];
    varying vec2 vUv;
    varying vec3 vNormal;
    varying float vDistance;
    void main() {
      mat4 skin = uBones[int(aJoints.x)] * aWeights.x;
      skin += uBones[int(aJoints.y)] * aWeights.y;
      skin += uBones[int(aJoints.z)] * aWeights.z;
      skin += uBones[int(aJoints.w)] * aWeights.w;
      vec4 boundPosition = uBind * vec4(aPosition, 1.0);
      vec4 skinnedPosition = uBindInverse * skin * boundPosition;
      vec4 worldPosition = uModel * skinnedPosition;
      gl_Position = uViewProjection * worldPosition;
      vec3 skinnedNormal = mat3(uBindInverse) * mat3(skin) * mat3(uBind) * aNormal;
      vNormal = normalize(mat3(uModel) * skinnedNormal);
      vUv = aUv;
      vDistance = gl_Position.w;
    }
  `;

  const SKIN_FRAGMENT = `
    precision mediump float;
    uniform sampler2D uBaseMap;
    uniform vec4 uBaseColor;
    uniform float uFogStart;
    varying vec2 vUv;
    varying vec3 vNormal;
    varying float vDistance;
    void main() {
      vec4 texel = texture2D(uBaseMap, vUv) * uBaseColor;
      vec3 lightDirection = normalize(vec3(0.4, 0.85, 0.3));
      float light = 0.52 + 0.48 * max(dot(normalize(vNormal), lightDirection), 0.0);
      vec3 lit = texel.rgb * light;
      float fog = clamp((vDistance - uFogStart) / 420.0, 0.0, 1.0);
      gl_FragColor = vec4(mix(lit, vec3(0.56, 0.816, 0.91), fog), texel.a);
    }
  `;

  Renderer.prototype._gylphSkinProgram = function () {
    if (this._gylphSkin) return this._gylphSkin;
    const gl = this.gl;
    const vertex = compileShader(gl, gl.VERTEX_SHADER, SKIN_VERTEX);
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, SKIN_FRAGMENT);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program) || 'Unknown shader link error';
      gl.deleteProgram(program);
      throw new Error(message);
    }
    const attr = name => gl.getAttribLocation(program, name);
    const uni = name => gl.getUniformLocation(program, name);
    this._gylphSkin = {
      program,
      aPosition: attr('aPosition'),
      aNormal: attr('aNormal'),
      aUv: attr('aUv'),
      aJoints: attr('aJoints'),
      aWeights: attr('aWeights'),
      uViewProjection: uni('uViewProjection'),
      uModel: uni('uModel'),
      uBind: uni('uBind'),
      uBindInverse: uni('uBindInverse'),
      uBones: uni('uBones[0]'),
      uBaseMap: uni('uBaseMap'),
      uBaseColor: uni('uBaseColor'),
      uFogStart: uni('uFogStart')
    };
    return this._gylphSkin;
  };

  Renderer.prototype.uploadGylphSkinnedAsset = function (source) {
    const gl = this.gl;
    const shader = this._gylphSkinProgram();
    const geometry = source.geometry;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const uv = geometry.getAttribute('uv');
    const skinIndex = geometry.getAttribute('skinIndex');
    const skinWeight = geometry.getAttribute('skinWeight');
    const index = geometry.index;
    if (!position || !normal || !uv || !skinIndex || !skinWeight || !index) {
      throw new Error('The GLB mesh is missing a required skinning attribute.');
    }

    const indexArray = index.array;
    let maxIndex = 0;
    for (let i = 0; i < indexArray.length; i++) if (indexArray[i] > maxIndex) maxIndex = indexArray[i];
    if (maxIndex > 65535) throw new Error('This GLB needs 32-bit element indices, which this renderer does not enable.');

    const makeBuffer = (target, data) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(target, buffer);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return buffer;
    };
    const indices = Uint16Array.from(indexArray);
    const buffers = {
      position: makeBuffer(gl.ARRAY_BUFFER, position.array),
      normal: makeBuffer(gl.ARRAY_BUFFER, normal.array),
      uv: makeBuffer(gl.ARRAY_BUFFER, uv.array),
      joints: makeBuffer(gl.ARRAY_BUFFER, Uint16Array.from(skinIndex.array)),
      weights: makeBuffer(gl.ARRAY_BUFFER, skinWeight.array),
      indices: makeBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
    };

    const material = Array.isArray(source.material) ? source.material[0] : source.material;
    const color = material && material.color
      ? [material.color.r, material.color.g, material.color.b, material.opacity == null ? 1 : material.opacity]
      : [1, 1, 1, 1];
    let texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const image = material && material.map && material.map.image;
    try {
      if (image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255,255,255,255]));
    } catch (error) {
      gl.deleteTexture(texture);
      throw new Error('Could not upload the character base-colour texture: ' + error.message);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    return {
      shader,
      buffers,
      indexCount: indices.length,
      bindMatrix: new Float32Array(source.bindMatrix.elements),
      bindMatrixInverse: new Float32Array(source.bindMatrixInverse.elements),
      color,
      texture,
      boneCount: source.skeleton.bones.length,
      meshMatrix: new Float32Array(source.matrixWorld.elements)
    };
  };

  Renderer.prototype.drawGylphSkinnedAsset = function (asset, modelMatrix, boneMatrices) {
    const gl = this.gl;
    const s = asset.shader;
    gl.useProgram(s.program);

    const bindAttribute = (location, buffer, size, type, stride = 0) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, type, false, stride, 0);
    };
    bindAttribute(s.aPosition, asset.buffers.position, 3, gl.FLOAT);
    bindAttribute(s.aNormal, asset.buffers.normal, 3, gl.FLOAT);
    bindAttribute(s.aUv, asset.buffers.uv, 2, gl.FLOAT);
    bindAttribute(s.aJoints, asset.buffers.joints, 4, gl.UNSIGNED_SHORT);
    bindAttribute(s.aWeights, asset.buffers.weights, 4, gl.FLOAT);

    gl.uniformMatrix4fv(s.uViewProjection, false, this.vp);
    gl.uniformMatrix4fv(s.uModel, false, modelMatrix);
    gl.uniformMatrix4fv(s.uBind, false, asset.bindMatrix);
    gl.uniformMatrix4fv(s.uBindInverse, false, asset.bindMatrixInverse);
    gl.uniformMatrix4fv(s.uBones, false, boneMatrices);
    gl.uniform4fv(s.uBaseColor, asset.color);
    gl.uniform1f(s.uFogStart, 130);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, asset.texture);
    gl.uniform1i(s.uBaseMap, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, asset.buffers.indices);
    gl.drawElements(gl.TRIANGLES, asset.indexCount, gl.UNSIGNED_SHORT, 0);

    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    gl.useProgram(this.program);
  };

  let THREE = null;
  let mixer = null;
  let root = null;
  let skinnedMesh = null;
  let clipsByName = new Map();
  let activeAction = null;
  let activeClipName = '';
  let fitMatrix = null;
  let lastUpdate = performance.now();
  const rendererAssets = new WeakMap();
  const failedRenderers = new WeakSet();

  function findClip(name) {
    return clipsByName.get(name) || null;
  }

  function playClip(name, options = {}) {
    const clip = findClip(name);
    if (!clip || !mixer) return false;
    const loop = options.loop !== false;
    const speed = Number.isFinite(options.speed) ? options.speed : 1;
    if (activeClipName === name && activeAction) {
      activeAction.setEffectiveTimeScale(speed);
      return true;
    }
    const next = mixer.clipAction(clip);
    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(speed);
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.fadeIn(0.12).play();
    if (activeAction && activeAction !== next) activeAction.fadeOut(0.12);
    activeAction = next;
    activeClipName = name;
    return true;
  }

  function chooseAnimation(p, pose, hold) {
    const weapon = hold && hold.w;
    const greatSword = !!(weapon && weapon.type === 'melee' && weapon.look === 'great');

    if (greatSword) {
      if (hold.parrying) return {name:'GS Parry', loop:false, speed:1};
      if (hold.blocking) return {name:'GS Block', loop:true, speed:1};
      if (hold.swing > 0.08) {
        const move = Math.max(0, Math.min(4, Number(hold.attackIndex) || 0));
        return {name:ATTACK_NAMES[move], loop:false, speed:ATTACK_RATES[move]};
      }
    }

    if (p.roll > 0) return {name:'Forward roll', loop:false, speed:2.2};
    if (p.slide > 0) return {name:'Slide in', loop:false, speed:1.5};
    if (!p.grounded) return {name:'Jump takeoff', loop:false, speed:1};
    if (p.crouched) return {name:pose && pose.bob > 0.01 ? 'Crouch walk' : 'Crouch', loop:true, speed:1};

    if (hold && hold.fist) {
      if (hold.swing > 0.08) return {name:'Boxing', loop:false, speed:1};
      return {name:'Fists up', loop:true, speed:1};
    }
    if (weapon && weapon.type === 'melee') {
      if (hold.swing > 0.08) return {name:'Sword slash', loop:false, speed:1.2};
      if (hold.blocking || hold.parrying) return {name:'Sword block', loop:true, speed:1};
    } else if (weapon) {
      if (hold.reload > 0.05) return {name:'Pistol reload', loop:false, speed:1};
      if (hold.swing > 0.08) return {name:'Pistol shot', loop:false, speed:1};
      return {name:'Pistol ready', loop:true, speed:1};
    }

    if (pose && pose.bob > 0.01) return {name:p.running ? 'Sprint' : 'Walk', loop:true, speed:1};
    if (p.flying) return {name:'Idle', loop:true, speed:1};
    return {name:'Idle', loop:true, speed:1};
  }

  function makeFitMatrix(THREERef, sceneRoot) {
    sceneRoot.updateMatrixWorld(true);
    const bounds = new THREERef.Box3().setFromObject(sceneRoot);
    const size = bounds.getSize(new THREERef.Vector3());
    const center = bounds.getCenter(new THREERef.Vector3());
    if (!Number.isFinite(size.y) || size.y <= 0) throw new Error('The character model has invalid bounds.');
    const scale = TARGET_HEIGHT / size.y;
    // Column-major: uniform scale followed by a translation that places the
    // model's centre over the player origin and its feet on the ground.
    return new Float32Array([
      scale,0,0,0,
      0,scale,0,0,
      0,0,scale,0,
      -center.x*scale,-bounds.min.y*scale,-center.z*scale,1
    ]);
  }

  async function loadCharacter() {
    try {
      const [threeModule, loaderModule] = await Promise.all([
        import('three'),
        import('three/addons/loaders/GLTFLoader.js')
      ]);
      THREE = threeModule;
      const loader = new loaderModule.GLTFLoader();
      const url = new URL('./GYLPH_Master_Character_v6.glb', document.baseURI).href;
      const gltf = await new Promise((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
      });
      root = gltf.scene;
      if (!root) throw new Error('The GLB did not contain a scene.');
      root.updateMatrixWorld(true);
      root.traverse(object => {
        if (object.isSkinnedMesh && !skinnedMesh) skinnedMesh = object;
      });
      if (!skinnedMesh) throw new Error('No skinned mesh was found inside the GLB.');
      if (skinnedMesh.skeleton.bones.length > BONE_LIMIT) {
        throw new Error(`The model has ${skinnedMesh.skeleton.bones.length} bones; this integration shader supports ${BONE_LIMIT}.`);
      }
      fitMatrix = makeFitMatrix(THREE, root);

      const cleanedClips = (gltf.animations || []).map(source => {
        const clip = source.clone();
        // The game controller owns world movement. Remove Hips translation
        // from animation tracks to prevent root-motion double movement.
        clip.tracks = clip.tracks.filter(track => !/^Hips\.position$/i.test(track.name));
        clipsByName.set(clip.name, clip);
        return clip;
      });
      mixer = new THREE.AnimationMixer(root);
      api.clipCount = cleanedClips.length;
      api.boneCount = skinnedMesh.skeleton.bones.length;
      api.modelHeight = TARGET_HEIGHT;
      api.state = 'ready';
      playClip('Idle', {loop:true});
      console.info(`[GYLPH character] Ready: ${api.clipCount} clips, ${api.boneCount} bones.`);
    } catch (error) {
      api.state = 'error';
      api.error = error && error.message ? error.message : String(error);
      console.error('[GYLPH character] Falling back to the original player:', error);
    }
  }

  function isPlayerParts(parts) {
    return !!(parts && parts.pelvis && parts.neck && parts.shoulder && parts.sash);
  }

  function isBikePose(pose) {
    return !!(pose && pose.hl === 1.4 && pose.kl === -1.3 && pose.hr === 1.4 && pose.kr === -1.3);
  }

  function updateAndDraw(renderer, parts, p, pose, headTurn, headTilt, hold) {
    if (api.state !== 'ready') return originalDrawPerson(renderer, parts, p, pose, headTurn, headTilt, hold);
    // Keep the existing procedural rider until the vehicle-specific rig is ready.
    if (isBikePose(pose)) return originalDrawPerson(renderer, parts, p, pose, headTurn, headTilt, hold);

    let asset = rendererAssets.get(renderer);
    if (!asset) {
      try {
        asset = renderer.uploadGylphSkinnedAsset(skinnedMesh);
        rendererAssets.set(renderer, asset);
      } catch (error) {
        failedRenderers.add(renderer);
        api.state = 'render-error';
        api.error = error && error.message ? error.message : String(error);
        console.error('[GYLPH character] GPU upload failed; using procedural player:', error);
        return originalDrawPerson(renderer, parts, p, pose, headTurn, headTilt, hold);
      }
    }
    if (failedRenderers.has(renderer)) return originalDrawPerson(renderer, parts, p, pose, headTurn, headTilt, hold);

    // Calculate the old weapon transform without drawing the old body. This
    // keeps the existing weapon/combat code alive during the first integration.
    const body = originalDrawPerson({mesh(){}}, parts, p, pose, headTurn, headTilt, hold);

    const now = performance.now();
    const dt = Math.max(0, Math.min((now - lastUpdate) / 1000, 0.05));
    lastUpdate = now;
    const selected = chooseAnimation(p, pose, hold);
    playClip(selected.name, selected);
    mixer.update(dt);
    root.updateMatrixWorld(true);
    skinnedMesh.skeleton.update();

    const playerMatrix = at(p.x, p.y, p.z, 0, p.yaw || 0);
    const fitAndMesh = M.mul(fitMatrix, skinnedMesh.matrixWorld.elements);
    const modelMatrix = M.mul(playerMatrix, fitAndMesh);
    renderer.drawGylphSkinnedAsset(asset, modelMatrix, skinnedMesh.skeleton.boneMatrices);
    return body;
  }

  // Intercept only the main character's distinctive parts object. Enemy NPCs
  // and all other uses of drawPerson keep the original procedural renderer.
  window.drawPerson = function (renderer, parts, p, pose, headTurn, headTilt, hold) {
    if (!isPlayerParts(parts)) return originalDrawPerson(renderer, parts, p, pose, headTurn, headTilt, hold);
    return updateAndDraw(renderer, parts, p, pose, headTurn, headTilt, hold);
  };

  loadCharacter();
})();
