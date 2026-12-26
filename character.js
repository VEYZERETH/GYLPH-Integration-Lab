'use strict';
// Veyzereth's rigged model inside the game: clip choice, skinned drawing, hand positions.
const MODEL_FILE = 'GYLPH_Master_Character_v6.glb', MODEL_SCALE = 1.35;
const GS_CLIPS = ['GS Overhead hack','GS Horizontal cleave','GS Reverse cleave','GS Rising slash','GS Heavy finisher'];
const FIST_CLIPS = ['Jab','Cross punch 13','Hook punch','Jump kick','Jump spin kick'];
// Five distinct flight silhouettes. Joint offsets are additive over the real GLB clips.
const FLIGHT_POSES = {
  'aura-hover': {
    Chest:[-.035,0,0], UpperChest:[-.035,0,0],
    LeftUpperArm:[0,0,-.24], RightUpperArm:[0,0,.24],
    LeftLowerArm:[-.08,0,-.08], RightLowerArm:[-.08,0,.08],
    LeftUpperLeg:[.10,0,0], RightUpperLeg:[.10,0,0],
    LeftLowerLeg:[-.16,0,0], RightLowerLeg:[-.16,0,0]
  },
  'aura-cruise': {
    Spine:[-.10,0,0], Chest:[-.22,0,0], UpperChest:[-.16,0,0],
    LeftUpperArm:[.08,0,-.38], RightUpperArm:[.08,0,.38],
    LeftLowerArm:[-.12,0,-.12], RightLowerArm:[-.12,0,.12],
    LeftUpperLeg:[-.10,0,0], RightUpperLeg:[-.10,0,0],
    LeftLowerLeg:[-.06,0,0], RightLowerLeg:[-.06,0,0]
  },
  'aura-burst': {
    Spine:[-.18,0,0], Chest:[-.34,0,0], UpperChest:[-.22,0,0],
    LeftUpperArm:[.18,0,-.52], RightUpperArm:[.18,0,.52],
    LeftLowerArm:[-.18,0,-.10], RightLowerArm:[-.18,0,.10],
    LeftUpperLeg:[-.18,0,0], RightUpperLeg:[-.18,0,0],
    LeftLowerLeg:[.16,0,0], RightLowerLeg:[.16,0,0]
  },
  jetpack: {
    Spine:[-.045,0,0], Chest:[-.08,0,0], UpperChest:[-.045,0,0],
    LeftUpperArm:[-.04,0,-.22], RightUpperArm:[-.04,0,.22],
    LeftLowerArm:[-.24,0,-.08], RightLowerArm:[-.24,0,.08],
    LeftUpperLeg:[.12,0,0], RightUpperLeg:[.12,0,0],
    LeftLowerLeg:[-.20,0,0], RightLowerLeg:[-.20,0,0]
  },
  elemental: {
    Spine:[-.08,0,0], Chest:[-.12,0,0], UpperChest:[-.08,0,0],
    LeftUpperArm:[-.18,0,-.48], RightUpperArm:[-.18,0,.48],
    LeftLowerArm:[-.10,0,-.18], RightLowerArm:[-.10,0,.18],
    LeftUpperLeg:[.06,0,0], RightUpperLeg:[.06,0,0],
    LeftLowerLeg:[-.12,0,0], RightLowerLeg:[-.12,0,0]
  }
};
// s = what the player is doing. Returns the clip for the legs/body, and one for the upper body.
// "at" (0..1) ties a clip to a game timer; "rate" plays it in a loop.
function pickClip(s) {
  const c = (name, o) => ({name, rate:1, ...o});
  if (s.seated) return {body:c('Seated')};
  if (s.roll > 0) return {body:c('Forward roll', {at:1-s.roll/.5})};
  if (s.slide > 0) return {body:c('Slide in', {at:Math.min(1, (.7-s.slide)/.35)})};
  const flight = FLIGHT_POSES[s.flightMode] ? s.flightMode : null;
  let body = flight ? c('Idle') : !s.grounded ? c('Jump takeoff', {at:.55})
    : s.speed > 4 && !s.crouched ? c('Sprint', {rate:Math.max(.7, Math.min(1.8, s.speed/8))})
    : s.speed > .5 ? c(s.crouched ? 'Crouch walk' : 'Walk', {rate:Math.max(.6, s.speed/2.5)})
    : s.crouched || s.fours ? c('Crouch') : s.landed > 0 ? c('Jump landing', {at:1-s.landed/.25}) : c('Idle');
  const still = s.grounded && s.speed <= .5 && !s.crouched;
  const base = {body, ...(flight ? {flight} : {})};
  const whole = x => still ? {body:x, ...(flight ? {flight} : {})} : {...base, upper:x};
  if (s.parry) return whole(c(s.weapon === 'great' ? 'GS Parry' : 'Block', {at:.4}));
  if (s.block) return whole(c(s.weapon === 'great' ? 'GS Block' : 'Block', {at:.5}));
  if (s.great !== null) return whole(c(GS_CLIPS[s.great], {at:s.progress}));
  if (s.strike !== null) return whole(c(FIST_CLIPS[s.strike], {at:s.progress}));
  if (s.swing > 0) return whole(c('Sword slash', {at:1-s.swing}));
  if (s.weapon === 'great') return still ? {...base, body:c('GS Guard low')} : base;
  if (s.weapon === 'fist') return still ? {...base, body:c('Fists up')} : base;
  if (s.weapon === 'gun') return {...base, upper:s.reload > 0 ? c('Pistol reload', {at:s.reload})
    : c(s.pitch > .35 ? 'Pistol aim up' : s.pitch < -.35 ? 'Pistol aim down' : 'Pistol aim')};
  return base;
}
class SkinnedHero {
  static async load(renderer) {
    const res = await fetch(MODEL_FILE);
    if (!res.ok) throw new Error('model file missing (' + res.status + ')');
    const hero = new SkinnedHero(renderer, loadGLB(await res.arrayBuffer()));
    await hero.upload();
    return hero;
  }
  constructor(renderer, model) {
    this.r = renderer; this.model = model; this.time = 0; this.now = null; this.prev = null; this.fade = 1;
    this.clips = Object.fromEntries(model.clips.map(c => [c.name, c]));
  }
  async upload() {
    const gl = this.r.gl, prog = this.prog = gl.createProgram();
    const add = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(prog, s); };
    add(gl.VERTEX_SHADER, `attribute vec3 p,n; attribute vec2 uv; attribute vec4 ji,w;
      uniform mat4 m, bone[${this.model.bones}]; uniform float grow; varying vec2 t; varying float l, dist;
      void main(){ mat4 b=bone[int(ji.x)]*w.x+bone[int(ji.y)]*w.y+bone[int(ji.z)]*w.z+bone[int(ji.w)]*w.w;
        vec3 nn=normalize(mat3(b)*n); gl_Position=m*(b*vec4(p,1.)+vec4(nn*grow,0.));
        t=uv; l=.65+.45*max(dot(nn,normalize(vec3(.4,.85,.3))),0.); dist=gl_Position.w; }`);
    add(gl.FRAGMENT_SHADER, `precision mediump float; uniform sampler2D tex; uniform vec4 tint; uniform float al, fs;
      varying vec2 t; varying float l, dist;
      void main(){ vec3 c=mix(texture2D(tex,t).rgb*l, tint.rgb, tint.a);
        gl_FragColor=vec4(mix(c, vec3(.56,.816,.91), clamp((dist-fs)/420.,0.,1.)), al); }`);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const u = n => gl.getUniformLocation(prog, n);
    this.u = {m:u('m'), bone:u('bone[0]'), grow:u('grow'), tint:u('tint'), al:u('al'), fs:u('fs')};
    const needsUint32 = this.model.prims.some(pr => pr.index instanceof Uint32Array);
    if (needsUint32 && !gl.getExtension('OES_element_index_uint'))
      throw new Error('device does not support 32-bit model indices');
    const buffer = (data, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
    this.parts = [];
    for (const pr of this.model.prims) {
      const bitmap = await createImageBitmap(this.model.image(pr.material.pbrMetallicRoughness.baseColorTexture.index));
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      this.parts.push({tex, count:pr.index.length, type: pr.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
        index:buffer(pr.index, gl.ELEMENT_ARRAY_BUFFER),
        attrs:[['p',pr.pos,3],['n',pr.nor,3],['uv',pr.uv,2],['ji',pr.joints,4],['w',pr.weights,4]]
          .map(([a,d,size]) => ({loc:gl.getAttribLocation(prog, a), size, buf:buffer(d)}))});
    }
  }
  // advance the animation; changes of clip are blended over a short time
  update(state, dt) {
    const want = pickClip(state), key = want.body.name + '|' + (want.upper ? want.upper.name : '') + '|' + (want.flight || '');
    if (!this.now || key !== this.key) { this.prev = this.now && {...this.now, time:this.time}; this.fade = this.prev ? 0 : 1; this.key = key; this.time = 0; }
    this.now = want; this.time += dt; this.fade = Math.min(1, this.fade + dt/.14);
    const layer = (x, time) => { const clip = this.clips[x.name], len = this.model.length(clip);
      return {clip, time: x.at !== undefined ? Math.max(0, Math.min(.999, x.at))*len : (time*x.rate) % len}; };
    const body = layer(want.body, this.time);
    this.joints = this.model.pose(body.clip, body.time, true, {
      upper: want.upper && layer(want.upper, this.time),
      adjustments: want.flight ? FLIGHT_POSES[want.flight] : null,
      from: this.fade < 1 && {...layer(this.prev.body, this.prev.time), upper: this.prev.upper && layer(this.prev.upper, this.prev.time), adjustments: this.prev.flight ? FLIGHT_POSES[this.prev.flight] : null, w:this.fade}});
  }
  place(p, yaw) {
    const k = MODEL_SCALE;
    this.matrix = M.mul(at(p.x, p.y, p.z, 0, yaw + Math.PI), [k,0,0,0, 0,k,0,0, 0,0,k,0, 0,0,0,1]);
    return this.matrix;
  }
  // a bone in world space, without the model's scale
  bone(name) {
    const m = M.mul(this.matrix, this.model.bone(name));
    for (const c of [0,4,8]) { const l = Math.hypot(m[c],m[c+1],m[c+2]) || 1; for (let i = 0; i < 3; i++) m[c+i] /= l; }
    return m;
  }
  // weapon placed in a hand: our weapons point -z, the clips hold them along the hand's +z
  held(side) {
    const h = this.bone(side + 'Hand'), o = side === 'Right' ? [-.004,.013,-.006] : [.005,.021,-.016];
    const at_ = [0,1,2].map(i => h[12+i] + (h[i]*o[0] + h[4+i]*o[1] + h[8+i]*o[2])*MODEL_SCALE);
    return [-h[0],-h[1],-h[2],0, h[4],h[5],h[6],0, -h[8],-h[9],-h[10],0, ...at_,1];
  }
  draw(alpha = 1, grow = 0, tint = null) {
    const gl = this.r.gl, u = this.u;
    gl.useProgram(this.prog);
    if (alpha < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
    gl.uniformMatrix4fv(u.m, false, M.mul(this.r.vp, this.matrix)); gl.uniformMatrix4fv(u.bone, false, this.joints);
    gl.uniform1f(u.grow, grow/MODEL_SCALE); gl.uniform4fv(u.tint, tint || [0,0,0,0]); gl.uniform1f(u.al, alpha); gl.uniform1f(u.fs, this.r.fog);
    for (const part of this.parts) {
      for (const a of part.attrs) { gl.bindBuffer(gl.ARRAY_BUFFER, a.buf); gl.enableVertexAttribArray(a.loc); gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, 0, 0); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.index); gl.bindTexture(gl.TEXTURE_2D, part.tex);
      gl.drawElements(gl.TRIANGLES, part.count, part.type, 0);
    }
    for (const part of this.parts) for (const a of part.attrs) gl.disableVertexAttribArray(a.loc);
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.useProgram(this.r.prog);   // hand the graphics chip back to the world renderer
  }
}
