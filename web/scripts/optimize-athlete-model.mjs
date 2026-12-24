// Usage: node optimize-athlete-model.mjs <Superhero_Male_FullBody.gltf> <out.glb>
// Needs @gltf-transform/{core,extensions,functions}@4.3.0 and meshoptimizer@0.25.0 (not project deps).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, quantize, meshopt, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder': MeshoptEncoder,'meshopt.decoder': MeshoptDecoder});
const doc = await io.read(process.argv[2]);
const root = doc.getRoot();
for (const n of root.listNodes()) { if (n.getName()==='Eyebrows') n.dispose(); }
for (const m of root.listMaterials()) {
  m.setBaseColorTexture(null); m.setNormalTexture(null); m.setMetallicRoughnessTexture(null); m.setOcclusionTexture(null); m.setEmissiveTexture(null);
}
for (const t of root.listTextures()) t.dispose();
const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
const lin=(c)=>{c/=255;return c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4);};
const skin=[0xc8,0xa5,0x8c].map(lin), cloth=[0x24,0x2f,0x3c].map(lin);
const ratio=skin.map((v,i)=>cloth[i]/v);
for (const mesh of root.listMeshes()) {
  if (!mesh.getName().startsWith('Sphere')) continue;
  const prim = mesh.listPrimitives()[0];
  const pos = prim.getAttribute('POSITION'); const n = pos.getCount(); const v=[0,0,0];
  const col = new Float32Array(n*3);
  for (let i=0;i<n;i++){ pos.getElement(i,v); const y=v[1], ax=Math.abs(v[0]);
    const clamp=(x)=>Math.min(1,Math.max(0,x));
    col[i*3]=clamp(0.5+(y-0.68)*10); col[i*3+1]=clamp(0.5+(1.5-y)*10); col[i*3+2]=clamp(0.5+(0.215-Math.max(0,y-1.36)*1.5-ax)*10); }
  prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(col));
}
await doc.transform(prune(), dedup(), weld(), quantize({quantizePosition:14,quantizeNormal:10,quantizeTexcoord:12}), meshopt({encoder: MeshoptEncoder, level:'high'}));
await io.write(process.argv[3], doc);
for (const n of root.listNodes()) {}
console.log(root.listMeshes().map(m=>m.getName()+':'+m.listPrimitives().map(p=>p.getAttribute('POSITION').getCount())));
