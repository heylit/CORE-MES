import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 4214 (canlı hata): yeni ekran (tembel kip) paket listesini hazır çizim verisi (`derived`) olmadan alır. Liste kopyasına dayanan yazım
// çakışınca (409) üç yollu birleştirmede taban hazır verisizdir: sunucudaki hazır veri taban sayılır. Yayının yeni hazır verisi kaybolmaz,
// değiştirmeyen yazım onu silmez ve hazır veri için çakışma uyarısı çıkmaz. Gerçek veri katmanı (store.ts); IndexedDB ve fetch sahte.
const STORE_YOLU = '../../../../arkon/web/src/data/store.ts';
interface Depo { init(): Promise<unknown>; tembelKur(): void; DB: { all(s: string): Promise<unknown[]>; get(s: string, k: string): Promise<unknown>; put(s: string, v: unknown): Promise<void> } }

type Anahtar = number | string;
interface SahteDepo { yol?: string; otomatik: boolean; sira: number; kayit: Map<Anahtar, unknown> }
const sirala = (a: Anahtar, b: Anahtar): number => (typeof a === typeof b ? (a < b ? -1 : a > b ? 1 : 0) : typeof a === 'number' ? -1 : 1);

// store.ts'nin kullandığı kadarı: open + onupgradeneeded, tek depolu işlem, get/getAll/getAllKeys/put/add/delete/clear.
function sahteIndexedDb(): { indexedDB: unknown; IDBRequest: unknown } {
  class SahteIstek { result: unknown; onsuccess: (() => void) | null = null; onerror: (() => void) | null = null; onupgradeneeded: (() => void) | null = null }
  const depolar = new Map<string, SahteDepo>();
  const vt = {
    objectStoreNames: { contains: (n: string) => depolar.has(n) },
    createObjectStore(n: string, ayar?: { keyPath?: string; autoIncrement?: boolean }) { depolar.set(n, { yol: ayar?.keyPath, otomatik: !!ayar?.autoIncrement, sira: 0, kayit: new Map() }); },
    transaction(n: string) {
      const d = depolar.get(n)!;
      const islem = { oncomplete: null as (() => void) | null, onerror: null as (() => void) | null, error: null, objectStore: () => nesne };
      const istek = (f: () => unknown): SahteIstek => { const r = new SahteIstek(); r.result = f(); return r; };
      const yaz = (v: unknown, k?: Anahtar): Anahtar => {
        const a: Anahtar = k ?? (d.yol ? (v as Record<string, Anahtar>)[d.yol]! : ++d.sira);
        d.kayit.set(a, structuredClone(v)); return a;
      };
      const sirali = () => [...d.kayit.keys()].sort(sirala);
      const nesne = {
        get: (k: Anahtar) => istek(() => structuredClone(d.kayit.get(k))),
        getAll: () => istek(() => sirali().map((k) => structuredClone(d.kayit.get(k)))),
        getAllKeys: () => istek(() => sirali()),
        put: (v: unknown, k?: Anahtar) => istek(() => yaz(v, k)),
        add: (v: unknown) => istek(() => yaz(v)),
        delete: (k: Anahtar) => istek(() => { d.kayit.delete(k); }),
        clear: () => istek(() => { d.kayit.clear(); }),
      };
      setTimeout(() => islem.oncomplete?.(), 0);
      return islem;
    },
  };
  return {
    IDBRequest: SahteIstek,
    indexedDB: {
      open() {
        const r = new SahteIstek(); r.result = vt;
        setTimeout(() => { r.onupgradeneeded?.(); r.onsuccess?.(); }, 0);
        return r;
      },
    },
  };
}

const ESKI = { 'eski+imza': { kind: 'step', fa: 1, V: {} } };
let surum = 3;
let belge: Record<string, unknown> = {};
let yazilanlar: { taban: string | null; govde: Record<string, unknown> }[] = [];
let listeSorgulari: string[] = [];
function fetchKur(): void {
  vi.stubGlobal('fetch', vi.fn(async (girdi: string, ayar?: { method?: string; body?: string }) => {
    const url = new URL(girdi), yontem = ayar?.method ?? 'GET';
    const don = (durum: number, govde: unknown): Response => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
    if (url.pathname === '/api/health') return don(200, { app: 'arkon-mes' });
    if (url.pathname === '/api/me') return don(200, { id: '1', name: 'Deneme', role: 'prep', wcs: [], active: true });
    if (url.pathname === '/api/doc/pkgs' && yontem === 'GET') {
      listeSorgulari.push(url.searchParams.get('hazirsiz') ?? '');
      const { derived: _d, ...hafif } = belge;
      return don(200, [{ id: 'p1', u: surum, d: url.searchParams.get('hazirsiz') === '1' ? hafif : belge }]);
    }
    if (url.pathname === '/api/doc/pkgs/p1' && yontem === 'PUT') {
      const govde = JSON.parse(ayar!.body!) as Record<string, unknown>, taban = url.searchParams.get('base');
      yazilanlar.push({ taban, govde });
      if (Number(taban) !== surum) return don(409, { error: 'çakışma', cur: { u: surum, d: belge } });
      belge = 'derived' in govde ? govde : { ...govde, derived: belge['derived'] }; surum++; return don(200, { u: surum });
    }
    return don(404, null);
  }));
}

async function ac(): Promise<Depo> {
  vi.resetModules();
  const { AKStore } = (await import(/* @vite-ignore */ STORE_YOLU)) as { AKStore: Depo };
  AKStore.tembelKur();
  await AKStore.init();
  return AKStore;
}

const cakismalar: unknown[] = [];
const dinle = (e: Event): void => { cakismalar.push((e as CustomEvent).detail); };
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('arkon:server', JSON.stringify('http://sunucu.test'));
  localStorage.setItem('arkon:session', JSON.stringify({ token: 't', srv: 'http://sunucu.test', user: { id: '1', name: 'Deneme', role: 'prep' } }));
  const s = sahteIndexedDb();
  vi.stubGlobal('indexedDB', s.indexedDB);
  vi.stubGlobal('IDBRequest', s.IDBRequest);
  surum = 3; belge = { id: 'p1', not: 'ilk', derived: ESKI }; yazilanlar = []; listeSorgulari = []; cakismalar.length = 0;
  window.addEventListener('arkon-cakisma', dinle);
  fetchKur();
});
afterEach(() => { window.removeEventListener('arkon-cakisma', dinle); vi.unstubAllGlobals(); });

describe('hazırsız liste kopyasıyla çakışan yazım (4214)', () => {
  it('liste hazırsız istenir; yayının yeni hazır verisi çakışma birleştirmesinde korunur, uyarı çıkmaz', async () => {
    const depo = await ac();
    const [kopya] = (await depo.DB.all('pkgs')) as Record<string, unknown>[];
    expect(listeSorgulari).toEqual(['1']);
    expect(kopya && 'derived' in kopya).toBe(false);
    belge = { ...belge, not: 'öteki cihaz' }; surum = 4;
    const YENI = { 'yeni+imza': { kind: 'step', fa: 2, V: {} } };
    await depo.DB.put('pkgs', { ...kopya, status: 'published', derived: YENI });
    expect(yazilanlar.map((y) => y.taban)).toEqual(['3', '4']);
    expect(belge).toEqual({ id: 'p1', not: 'öteki cihaz', status: 'published', derived: YENI });
    expect(cakismalar).toEqual([]);
  });

  it('hazır veriyi değiştirmeyen yazım çakışınca hazır veriyi göndermez (sunucu korur), uyarı çıkmaz', async () => {
    const depo = await ac();
    const [kopya] = (await depo.DB.all('pkgs')) as Record<string, unknown>[];
    belge = { ...belge, not: 'öteki cihaz' }; surum = 4;
    await depo.DB.put('pkgs', { ...kopya, durum: 'basladi' });
    expect(yazilanlar.at(-1)?.govde).toEqual({ id: 'p1', not: 'öteki cihaz', durum: 'basladi' });
    expect(belge).toEqual({ id: 'p1', not: 'öteki cihaz', durum: 'basladi', derived: ESKI });
    expect(cakismalar).toEqual([]);
  });
});

// 4718: sunucu lot kararına ve numune teslimine yazarken damga basar; yazan terminal damgayı bellekteki kopyadan göremezdi.
describe('sunucunun damgaladığı belge (4718)', () => {
  it.each([['results', true], ['requests', true], ['downs', false]] as const)('%s yazıldıktan sonraki ilk okuma sunucunun gövdesini alır: %s', async (depoAdi, damgali) => {
    let govde: Record<string, unknown> = {}, u = 1;
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (girdi: string, ayar?: { method?: string; body?: string }) => {
      if (new URL(girdi).pathname !== `/api/doc/${depoAdi}/b1`) return asil(girdi, ayar);
      if (ayar?.method === 'PUT') { govde = { ...(JSON.parse(ayar.body!) as object), damga: 'D-1' }; u++; return new Response(JSON.stringify({ u })); }
      return new Response(JSON.stringify({ u, d: govde }));
    }));
    const depo = await ac();
    await depo.DB.put(depoAdi, { id: 'b1' });
    expect(await depo.DB.get(depoAdi, 'b1')).toEqual(damgali ? { id: 'b1', damga: 'D-1' } : { id: 'b1' });
  });
});
