// Build one offline document: Jupyter /files/ runs HTML with a sandboxed origin.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { Color, SRGBColorSpace } from 'three';

const read = file => readFileSync(file, 'utf8');
const model = 'docs/lab/models/panda/';
const chunks = [];
// Bake mesh transforms and normals once. Quantize only the drawing geometry, never FK.
for (let link = 0; link <= 7; ++link) {
  const data = readFileSync(model + 'link' + link + '.glb');
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, '');
  gltf.scene.updateMatrixWorld(true);
  const vertices = [], indices = [], seen = new Map();
  gltf.scene.traverse(obj => {
    if (!obj.isMesh) return;
    const g = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    g.applyMatrix4(obj.matrixWorld);
    g.scale(1000,1000,1000);
    const { position, normal, color } = toCreasedNormals(g, 35 * Math.PI / 180).attributes;
    const c = new Color();
    for (let i=0; i<position.count; i++) {
      const v = Buffer.alloc(12);
      c.setRGB(color.getX(i),color.getY(i),color.getZ(i),SRGBColorSpace);
      for (let j=0; j<3; j++) {
        v.writeInt16LE(Math.round(position.getComponent(i,j)*64),j*2);
        v.writeInt8(Math.round(normal.getComponent(i,j)*127),6+j);
        v[9+j] = Math.round([c.r,c.g,c.b][j]*255);
      }
      const key = v.toString('hex');
      if (!seen.has(key)) {
        seen.set(key, vertices.length);
        vertices.push(v);
      }
      indices.push(seen.get(key));
    }
  });
  if (vertices.length > 65535) throw Error('16 bit vertex range exceeded');
  chunks.push(Buffer.from(new Uint32Array([vertices.length, indices.length]).buffer),
    ...vertices,Buffer.from(new Uint16Array(indices).buffer));
}
const packed = gzipSync(Buffer.concat(chunks),{level:9}).toString('base64');
const result = await build({entryPoints:['lab-src/viewer.js'],bundle:true,format:'iife',
  minify:true,write:false,charset:'utf8',legalComments:'eof',target:'es2022'});
const licenses = ['docs/lab/IK-Show-LICENSE.txt', 'docs/lab/three-LICENSE.txt', model+'LICENSE.txt'].map(read);
const html = read('lab-src/viewer.html')
  .replace('<!--NOTICE-->', () => '<!-- Panda meshes from MuJoCo Menagerie via IK-Show, converted to indexed quantized geometry.\n' + licenses.join('\n').replaceAll('--','—') + ' -->')
  .replace('<!--GEOMETRY-->', () => '<script id="mesh" type="application/octet-stream">'+packed+'</script>')
  .replace('<!--SCRIPT-->', () => '<script>'+result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>');
writeFileSync('docs/notebooks/panda-view.html',html);
console.log('Offline viewer', Buffer.byteLength(html), 'bytes');
