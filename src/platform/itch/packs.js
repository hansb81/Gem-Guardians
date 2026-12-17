// itch 빌드의 에셋 묶음(docs/itch.md §2, tools/pack-itch.mjs). itch는 압축 해제 후 파일 1,000개 제한이라
// assets/·config/를 packs/<이름>.bin으로 묶고, 게임이 요청하는 상대 경로는 packs/index.json으로 찾는다.
// fetch는 여기서 감싸 게임 코드를 그대로 두고, Image.src는 resolveAssetUrl(src/platform/index.js) -> assetUrl.
// index.json이 없으면(vite dev --mode itch) 아무것도 안 감싸고 원래 파일을 읽는다.

let index = null; // { 'assets/ui/x.png': { pack, off, len, type } }
let baseHref = '';
const packs = new Map(); // 팩 이름 -> Promise<ArrayBuffer> (같은 팩을 동시에 여러 번 요청해도 한 번만 받는다)
const blobUrls = new Map(); // 경로 -> Promise<string>
let rawFetch = null;

// 게임이 요청한 주소 -> index 키. 상대 경로·같은 origin 절대 경로 모두 문서 기준 상대 경로로(쿼리·해시는 버린다).
export function packKey(input, base) {
  if (typeof input !== 'string' && !(input instanceof URL)) return null;
  const u = new URL(input, base);
  u.search = '';
  u.hash = '';
  return u.href.startsWith(base) ? decodeURI(u.href.slice(base.length)) : null;
}

function packBuffer(name) {
  let p = packs.get(name);
  if (!p) {
    p = rawFetch(`packs/${name}.bin`).then((r) => {
      if (!r.ok) throw new Error(`pack ${name}: ${r.status}`);
      return r.arrayBuffer();
    });
    p.catch(() => packs.delete(name)); // 실패하면 다음 요청 때 다시 받는다
    packs.set(name, p);
  }
  return p;
}

async function entryBlob(e) {
  const buf = await packBuffer(e.pack);
  return new Blob([new Uint8Array(buf, e.off, e.len)], { type: e.type });
}

export async function initPacks() {
  if (index || typeof fetch !== 'function') return;
  rawFetch = fetch.bind(globalThis);
  baseHref = new URL('.', document.baseURI).href;
  try {
    const r = await rawFetch('packs/index.json');
    if (!r.ok) return;
    index = await r.json();
  } catch {
    return;
  }
  globalThis.fetch = (input, init) => {
    const e = index[packKey(input, baseHref)];
    if (!e) return rawFetch(input, init);
    return entryBlob(e).then((blob) => new Response(blob, { headers: { 'Content-Type': e.type } }));
  };
}

// 이미지 주소: 팩 안이면 blob URL(경로별 한 번), 아니면 그대로.
export function assetUrl(path) {
  const e = index?.[packKey(path, baseHref)];
  if (!e) return Promise.resolve(path);
  let p = blobUrls.get(path);
  if (!p) {
    // 팩을 못 받으면 원래 경로(없는 파일 -> img.onerror -> 그 그림만 실패 처리)
    p = entryBlob(e).then((b) => URL.createObjectURL(b), () => (blobUrls.delete(path), path));
    blobUrls.set(path, p);
  }
  return p;
}
