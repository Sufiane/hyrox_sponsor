// Usage: PARAMS='{"chest":0.8,...}' node optimize-athlete-model.mjs <Superhero_Male_FullBody.gltf> <out.glb>
// Slims the Superhero mesh (bone-weighted warp + joints/IBM rebuilt), flattens the face to a smooth ellipsoid, drops textures.
// Needs @gltf-transform/{core,extensions,functions}@4.3.0, meshoptimizer@0.25.0, three@0.188.0 (not project deps).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, quantize, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { Matrix4, Vector3, Quaternion } from 'three';
await MeshoptEncoder.ready;
const P = JSON.parse(process.env.PARAMS ?? '{}');
const K = {
  chest: 0.8,
  chestZ: 0.88,
  pelvis: 0.94,
  legX: 0.93,
  thigh: 0.86,
  calf: 0.9,
  upperarm: 0.68,
  lowerarm: 0.74,
  hand: 0.78,
  ...P,
};
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
const root = doc.getRoot();
for (const n of root.listNodes()) if (['Eyebrows', 'Eyes'].includes(n.getName())) n.dispose();
for (const m of root.listMaterials()) {
  m.setBaseColorTexture(null);
  m.setNormalTexture(null);
  m.setMetallicRoughnessTexture(null);
  m.setOcclusionTexture(null);
  m.setEmissiveTexture(null);
}
for (const t of root.listTextures()) t.dispose();
await doc.transform(prune());
const meshNode = root.listNodes().find((n) => n.getMesh() && n.getSkin());
const skin = meshNode.getSkin();
const joints = skin.listJoints();
const names = joints.map((j) => j.getName());
const idx = Object.fromEntries(names.map((n, i) => [n, i]));
const wpos = joints.map((j) => new Vector3(...j.getWorldTranslation()));
const side = (n) => (n.endsWith('_l') ? 1 : n.endsWith('_r') ? -1 : 0);
const childOf = { upperarm: 'lowerarm', lowerarm: 'hand', thigh: 'calf', calf: 'foot' };
const kOf = { upperarm: K.upperarm, lowerarm: K.lowerarm, thigh: K.thigh, calf: K.calf };
const ZC = -0.02;
const shiftArm = (1 - K.chest) * 0.212;
function group(n) {
  if (/^spine_0\d$/.test(n)) return 'torso';
  if (n === 'pelvis') return 'pelvis';
  if (n === 'Head' || n === 'root' || n === 'Armature') return 'head';
  if (/(clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(n)) return 'arm';
  if (/(thigh|calf|foot|ball)/.test(n)) return 'leg';
  return 'head';
}
function thin(p, j, n) {
  const base = n.replace(/_[lr]$/, '');
  const child = childOf[base];
  if (!child) return p;
  const a = wpos[j],
    b = wpos[idx[child + n.slice(base.length)]];
  const axis = b.clone().sub(a);
  const len = axis.length();
  axis.divideScalar(len);
  const rel = p.clone().sub(a);
  const along = rel.dot(axis);
  const radial = rel.clone().addScaledVector(axis, -along);
  const t = Math.min(1, Math.max(0, along / len));
  // fade thinning in at the joint ends so seams close smoothly
  const k = 1 + (kOf[base] - 1) * Math.min(1, Math.min(t, 1 - t) * 6 + 0.7);
  return a.clone().addScaledVector(axis, along).add(radial.multiplyScalar(k));
}
function T(p, j) {
  const n = names[j];
  const g = group(n);
  const q = p.clone();
  if (g === 'torso') {
    q.x *= K.chest;
    q.z = ZC + (q.z - ZC) * K.chestZ;
    return q;
  }
  if (g === 'pelvis') {
    q.x *= K.pelvis;
    q.z = ZC + (q.z - ZC) * 0.95;
    return q;
  }
  if (g === 'arm') {
    let r = thin(q, j, n);
    if (/^(hand|index|middle|ring|pinky|thumb)/.test(n)) {
      const wrist = wpos[idx['hand' + n.slice(-2)]];
      r = wrist.clone().add(q.clone().sub(wrist).multiplyScalar(K.hand));
    }
    r.x -= side(n) * shiftArm;
    return r;
  }
  if (g === 'leg') {
    const r = thin(q, j, n);
    r.x *= K.legX;
    return r;
  }
  return q;
}
const prim = meshNode
  .getMesh()
  .listPrimitives()
  .find((pr) => pr.getAttribute('JOINTS_0'));
const pos = prim.getAttribute('POSITION'),
  jt = prim.getAttribute('JOINTS_0'),
  wt = prim.getAttribute('WEIGHTS_0');
const nv = pos.getCount();
const out = [];
const v = [0, 0, 0],
  ji = [0, 0, 0, 0],
  wi = [0, 0, 0, 0];
for (let i = 0; i < nv; i++) {
  pos.getElement(i, v);
  jt.getElement(i, ji);
  wt.getElement(i, wi);
  const p = new Vector3(...v);
  const acc = new Vector3();
  let ws = 0;
  for (let k = 0; k < 4; k++) {
    if (wi[k] > 0) {
      acc.addScaledVector(T(p, ji[k]), wi[k]);
      ws += wi[k];
    }
  }
  out.push(ws > 0 ? acc.divideScalar(ws) : p);
}
// faceless head: project head vertices onto a smooth ellipsoid
const HC = new Vector3(0, 1.665, -0.012),
  HR = new Vector3(0.092, 0.121, 0.106);
const headW = new Float32Array(nv);
for (let i = 0; i < nv; i++) {
  jt.getElement(i, ji);
  wt.getElement(i, wi);
  let w = 0;
  for (let k = 0; k < 4; k++) {
    if (names[ji[k]] === 'Head') w += wi[k];
  }
  headW[i] = w;
}
const nrm = prim.getAttribute('NORMAL');
for (let i = 0; i < nv; i++) {
  const p = out[i];
  const blend = Math.min(1, Math.max(0, (p.y - 1.575) / 0.05)) * (headW[i] > 0.5 ? 1 : 0);
  if (blend <= 0) continue;
  const d = p.clone().sub(HC);
  const e = new Vector3(d.x / HR.x, d.y / HR.y, d.z / HR.z);
  const L = e.length();
  const onSurf = new Vector3(HC.x + d.x / L, HC.y + (d.y / L) * 1, HC.z + d.z / L); // normalized-direction point on unit ellipsoid scaled below
  const dir = e.clone().normalize();
  const target = new Vector3(HC.x + dir.x * HR.x, HC.y + dir.y * HR.y, HC.z + dir.z * HR.z);
  out[i] = p.clone().lerp(target, blend);
  const nn = new Vector3(dir.x / HR.x, dir.y / HR.y, dir.z / HR.z).normalize();
  const cur = [0, 0, 0];
  nrm.getElement(i, cur);
  nrm.setElement(i, [
    cur[0] + (nn.x - cur[0]) * blend,
    cur[1] + (nn.y - cur[1]) * blend,
    cur[2] + (nn.z - cur[2]) * blend,
  ]);
}
for (let i = 0; i < nv; i++) pos.setElement(i, [out[i].x, out[i].y, out[i].z]);
// move joints + recompute inverse bind matrices
const meshWorld = new Matrix4().fromArray(meshNode.getWorldMatrix());
const newPos = joints.map((j, i) => T(wpos[i], i));
const parentNew = new Map();
const order = [];
(function walk(n) {
  order.push(n);
  for (const c of n.listChildren()) walk(c);
})(root.listScenes()[0].listChildren()[0]);
const worldNew = new Map();
for (const n of root.listScenes()[0].listChildren())
  (function walk(node, parentW) {
    const old = new Matrix4().fromArray(node.getWorldMatrix());
    const ji2 = joints.indexOf(node);
    const W = old.clone();
    if (ji2 >= 0) {
      const q = new Quaternion(),
        s = new Vector3(),
        t = new Vector3();
      old.decompose(t, q, s);
      W.compose(newPos[ji2], q, s);
    }
    const local = parentW ? parentW.clone().invert().multiply(W) : W.clone();
    const t = new Vector3(),
      q = new Quaternion(),
      s = new Vector3();
    local.decompose(t, q, s);
    if (ji2 >= 0) node.setTranslation([t.x, t.y, t.z]);
    worldNew.set(node, W);
    for (const c of node.listChildren()) walk(c, W);
  })(n, null);
const ibmAcc = skin.getInverseBindMatrices();
joints.forEach((j, i) => {
  const ibm = worldNew.get(j).clone().invert().multiply(meshWorld);
  ibmAcc.setElement(i, ibm.toArray());
});
await doc.transform(
  prune(),
  dedup(),
  quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, excludeAttributes: ['POSITION'] }),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);
await io.write(process.argv[3], doc);
console.log(
  'ok',
  root.listMeshes().map((m) => m.getName()),
);
