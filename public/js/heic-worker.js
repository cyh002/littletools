// Decodes HEIC/HEIF photos (iPhone) to RGBA pixels with libheif (WASM), off the main thread.
// Classic worker so importScripts can load the vendored build; its files are served from /vendor.
importScripts('/vendor/libheif.js');

let lib;
const load = () => (lib ??= fetch('/vendor/libheif.wasm')
  .then((r) => { if (!r.ok) throw Error('HEIC decoder failed to load'); return r.arrayBuffer(); })
  .then((wasmBinary) => libheif({ wasmBinary }))
  .catch((e) => { lib = null; throw e; }));

async function decode(buffer) {
  const mod = await load();
  const decoder = new mod.HeifDecoder();
  const images = decoder.decode(new Uint8Array(buffer));
  if (!images.length) throw Error('No image found in this HEIC file');
  try {
    const img = images[0]; // the primary image; bursts and depth maps are ignored
    const width = img.get_width(), height = img.get_height();
    const data = new Uint8ClampedArray(width * height * 4);
    await new Promise((resolve, reject) => img.display({ data, width, height }, (r) => (r ? resolve() : reject(Error('HEIC decode failed')))));
    return { width, height, data };
  } finally {
    for (const i of images) i.free?.();
  }
}

self.onmessage = async ({ data: { id, buffer } }) => {
  try {
    const out = await decode(buffer);
    self.postMessage({ id, ...out }, [out.data.buffer]);
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
