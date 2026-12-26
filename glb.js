'use strict';
// Small glTF (.glb) reader: one skinned mesh plus its animation clips.
function loadGLB(buf) {
  const head = new DataView(buf), len = head.getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len))), bin = 28+len;
  const TYPES = {5121:[Uint8Array,255], 5123:[Uint16Array,65535], 5125:[Uint32Array,1], 5126:[Float32Array,1]};
  const SIZE = {SCALAR:1, VEC2:2, VEC3:3, VEC4:4, MAT4:16};
  const read = i => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], [T,max] = TYPES[a.componentType], n = SIZE[a.type];
    const start = bin+(v.byteOffset||0)+(a.byteOffset||0), stride = v.byteStride || n*T.BYTES_PER_ELEMENT;
    const out = a.normalized ? new Float32Array(a.count*n) : new T(a.count*n);
    for (let k = 0; k < a.count; k++) {
      const item = new T(buf.slice(start+k*stride, start+k*stride+n*T.BYTES_PER_ELEMENT));
      for (let c = 0; c < n; c++) out[k*n+c] = a.normalized ? item[c]/max : item[c];
    }
    return out;
  };
  // Some mobile WebGL 1 GPUs do not support 32-bit element indices.
  // This character has fewer than 65,536 vertices, so preserve every index
  // while converting a compatible Uint32 index buffer to Uint16.
  const readIndices = i => {
    const data = read(i);
    if (!(data instanceof Uint32Array)) return data;
    let max = 0;
    for (let k = 0; k < data.length; k++) if (data[k] > max) max = data[k];
    return max <= 65535 ? new Uint16Array(data) : data;
  };
  const prims = j.meshes[0].primitives.map(p => ({
    pos: read(p.attributes.POSITION), uv: read(p.attributes.TEXCOORD_0), nor: read(p.attributes.NORMAL),
    joints: new Float32Array(read(p.attributes.JOINTS_0)), weights: read(p.attributes.WEIGHTS_0),
    index: readIndices(p.indices), material: j.materials[p.material] }));
  const skin = j.skins[0], bind = read(skin.inverseBindMatrices);
  const clips = j.animations.map(a => ({name: a.name, raw: a, tracks: null}));
  const tracks = c => c.tracks || (c.tracks = c.raw.channels.map(ch => {
    const s = c.raw.samplers[ch.sampler];
    return {node: ch.target.node, path: ch.target.path, mode: s.interpolation || 'LINEAR', t: read(s.input), v: read(s.output)};
  }));
  const trs = (t,q,s) => {
    const [x,y,z,w] = q, [a,b,c] = s;
    return [(1-2*(y*y+z*z))*a, 2*(x*y+z*w)*a, 2*(x*z-y*w)*a, 0,
      2*(x*y-z*w)*b, (1-2*(x*x+z*z))*b, 2*(y*z+x*w)*b, 0,
      2*(x*z+y*w)*c, 2*(y*z-x*w)*c, (1-2*(x*x+y*y))*c, 0, t[0], t[1], t[2], 1];
  };
  const sample = (tr, time) => {
    const n = tr.path === 'rotation' ? 4 : 3, cubic = tr.mode === 'CUBICSPLINE', step = cubic ? n*3 : n, off = cubic ? n : 0;
    let i = 0; while (i < tr.t.length-2 && tr.t[i+1] <= time) i++;
    const next = Math.min(i+1, tr.t.length-1);
    let f = next === i ? 0 : Math.max(0, Math.min(1, (time-tr.t[i])/(tr.t[next]-tr.t[i])));
    if (tr.mode === 'STEP') f = f >= 1 ? 1 : 0;
    const a = i*step+off, b = next*step+off, out = [];
    let sign = 1;
    if (n === 4) { let d = 0; for (let c = 0; c < 4; c++) d += tr.v[a+c]*tr.v[b+c]; if (d < 0) sign = -1; }
    for (let c = 0; c < n; c++) out[c] = tr.v[a+c]*(1-f) + tr.v[b+c]*f*sign;
    if (n === 4) { const l = Math.hypot(...out); for (let c = 0; c < 4; c++) out[c] /= l; }
    return out;
  };
  const UPPER = /Spine|Chest|Neck|Head|Shoulder|UpperArm|LowerArm|Hand/;
  const names = Object.fromEntries(j.nodes.map((n,i) => [n.name, i]));
  const blank = () => j.nodes.map(n => ({translation:n.translation||[0,0,0], rotation:n.rotation||[0,0,0,1], scale:n.scale||[1,1,1]}));
  const qmul = (a,b) => [
    a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
    a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
    a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
    a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]
  ];
  const qaxis = (angle, axis) => { const h=angle*.5, s=Math.sin(h); return [axis[0]*s,axis[1]*s,axis[2]*s,Math.cos(h)]; };
  const qoffset = euler => qmul(qmul(qaxis(euler[0],[1,0,0]),qaxis(euler[1],[0,1,0])),qaxis(euler[2],[0,0,1]));
  const apply = (local, clip, time, only) => {
    for (const tr of tracks(clip)) if (local[tr.node][tr.path] && (!only || only.test(j.nodes[tr.node].name))) local[tr.node][tr.path] = sample(tr, time);
  };
  const build = (x) => { const local = blank(); apply(local, x.clip, x.time);
    if (x.upper) apply(local, x.upper.clip, x.upper.time, UPPER);
    if (x.adjustments) for (const [name,euler] of Object.entries(x.adjustments)) {
      const i=names[name]; if (i===undefined || !Array.isArray(euler) || euler.length!==3) continue;
      const q=qmul(local[i].rotation,qoffset(euler)), n=Math.hypot(...q)||1;
      local[i].rotation=q.map(v=>v/n);
    }
    return local; };
  let world = [];
  // joint matrices; options: upper = second clip, adjustments = additive local joint rotations, from = pose to blend out of
  const pose = (clip, time, inPlace, {upper, adjustments, from} = {}) => {
    const local = build({clip, time, upper, adjustments});
    if (from) {
      const old = build(from);
      local.forEach((l,i) => { for (const key of ['translation','rotation','scale']) {
        const a = old[i][key], b = l[key], flip = key === 'rotation' && a.reduce((s,v,c) => s+v*b[c], 0) < 0 ? -1 : 1;
        const out = b.map((v,c) => a[c]*(1-from.w) + v*from.w*flip);
        if (key === 'rotation') { const n = Math.hypot(...out) || 1; out.forEach((v,c) => out[c] = v/n); }
        l[key] = out; } });
    }
    const hips = skin.joints[0];
    if (inPlace) local[hips].translation = [j.nodes[hips].translation[0], local[hips].translation[1], j.nodes[hips].translation[2]];
    world = [];
    const walk = (i, parent) => {
      const l = local[i], own = j.nodes[i].matrix || trs(l.translation, l.rotation, l.scale);
      world[i] = parent ? M.mul(parent, own) : own;
      for (const c of j.nodes[i].children || []) walk(c, world[i]);
    };
    for (const i of j.scenes[j.scene||0].nodes) walk(i);
    const out = new Float32Array(skin.joints.length*16);
    skin.joints.forEach((n,k) => out.set(M.mul(world[n], Array.from(bind.subarray(k*16, k*16+16))), k*16));
    return out;
  };
  const bone = name => world[names[name]];
  const length = c => Math.max(...tracks(c).map(t => t.t[t.t.length-1]));
  const image = tex => { const im = j.images[j.textures[tex].source], v = j.bufferViews[im.bufferView];
    return new Blob([new Uint8Array(buf, bin+(v.byteOffset||0), v.byteLength)], {type: im.mimeType}); };
  return {prims, clips, pose, bone, length, image, bones: skin.joints.length};
}
