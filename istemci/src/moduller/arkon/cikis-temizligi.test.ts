import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Arkon çıkışta yerel verisini siler (karar 102 a): gönderilmemiş kayıt kuyruğu ve kuyruğun işaret ettiği belgeler kalır.
// Gerçek veri katmanı (store.ts) sunucu kipinde; IndexedDB ve fetch sahte.
const STORE_YOLU = '../../../../arkon/web/src/data/store.ts';
const TEMIZLIK_YOLU = '../../../../arkon/web/src/data/yerel-temizlik.ts';
interface Depo {
  init(): Promise<unknown>;
  kipKur(k: 'ortak' | 'kisisel'): Promise<void>;
  status(): { memory: boolean; kip: string | null; pending: number; baskasi: number; silinir: string };
  Log: { add(tur: string, satir: Record<string, unknown>, onceki?: number): Promise<unknown>; bekleyenler(): Promise<{ tur: string; satir: Record<string, unknown>; durum: string; onceki?: number; neden: string | null; yenidenDenenir: boolean; anahtar: unknown }[]>; kararCoz(a: unknown, yol: string): Promise<boolean> };
  Server: { flush(): Promise<void> };
  DB: { put(s: string, v: unknown, k?: string): Promise<void>; del(s: string, k: string): Promise<void> };
  Cache: { put(k: string, v: unknown): Promise<void> };
  Auth: { logout(): Promise<void>; login(id: string, pin: string): Promise<unknown> };
  local: { all(s: string): Promise<{ op?: unknown }[]>; get(s: string, k: string): Promise<unknown>; put(s: string, v: unknown, k?: string): Promise<unknown> };
}
interface Temizlik { yerelVeriyiTemizle(ls: Storage, idb: unknown): Promise<void>; bekleyenKuyrukVar(idb: unknown): Promise<boolean> }

type Anahtar = number | string;
interface SahteDepo { yol?: string; otomatik: boolean; sira: number; kayit: Map<Anahtar, unknown> }
const sirala = (a: Anahtar, b: Anahtar): number => (typeof a === typeof b ? (a < b ? -1 : a > b ? 1 : 0) : typeof a === 'number' ? -1 : 1);

// Tek veritabanı ('arkon-mes'); çok depolu işlem, sürümsüz açılışta yoksa upgradeneeded + iptal.
function sahteIndexedDb() {
  class SahteIstek { result: unknown; error: unknown = null; transaction: { abort(): void } | null = null; onsuccess: (() => void) | null = null; onerror: (() => void) | null = null; onupgradeneeded: (() => void) | null = null }
  const depolar = new Map<string, SahteDepo>();
  let var_ = false;
  const vt = {
    get objectStoreNames() { return Object.assign([...depolar.keys()], { contains: (n: string) => depolar.has(n) }); },
    createObjectStore(n: string, ayar?: { keyPath?: string; autoIncrement?: boolean }) { depolar.set(n, { yol: ayar?.keyPath, otomatik: !!ayar?.autoIncrement, sira: 0, kayit: new Map() }); },
    close() {},
    transaction(adlar: string | string[]) {
      const liste = typeof adlar === 'string' ? [adlar] : adlar;
      let bekleyen = 0; let bitti = false;
      const islem = { oncomplete: null as (() => void) | null, onerror: null as (() => void) | null, error: null, objectStore: (n: string) => nesne(n) };
      const kontrol = () => setTimeout(() => { if (bekleyen === 0 && !bitti) { bitti = true; islem.oncomplete?.(); } }, 0);
      const istek = (f: () => unknown): SahteIstek => { const r = new SahteIstek(); r.result = f(); bekleyen++; setTimeout(() => { r.onsuccess?.(); bekleyen--; kontrol(); }, 0); return r; };
      const nesne = (n: string) => {
        if (!liste.includes(n)) throw new Error('işlem kapsamı dışı depo: ' + n);
        const d = depolar.get(n)!;
        const yaz = (v: unknown, k?: Anahtar): Anahtar => {
          const a: Anahtar = k ?? (d.yol ? (v as Record<string, Anahtar>)[d.yol]! : ++d.sira);
          d.kayit.set(a, structuredClone(v)); return a;
        };
        const sirali = () => [...d.kayit.keys()].sort(sirala);
        return {
          get: (k: Anahtar) => istek(() => structuredClone(d.kayit.get(k))),
          getAll: () => istek(() => sirali().map((k) => structuredClone(d.kayit.get(k)))),
          getAllKeys: () => istek(() => sirali()),
          count: () => istek(() => d.kayit.size),
          put: (v: unknown, k?: Anahtar) => istek(() => yaz(v, k)),
          add: (v: unknown) => istek(() => yaz(v)),
          delete: (k: Anahtar) => istek(() => { d.kayit.delete(k); }),
          clear: () => istek(() => { d.kayit.clear(); }),
        };
      };
      kontrol();
      return islem;
    },
  };
  return {
    IDBRequest: SahteIstek,
    depolar,
    varMi: () => var_,
    hazirla(adlar: string[]) { var_ = true; adlar.forEach((n) => vt.createObjectStore(n, n === 'outbox' ? { autoIncrement: true } : undefined)); },
    indexedDB: {
      open(_ad: string, surum?: number) {
        const r = new SahteIstek(); r.result = vt;
        setTimeout(() => {
          let iptal = false;
          if (!var_) {
            r.transaction = { abort() { iptal = true; } };
            if (surum === undefined) { r.onupgradeneeded?.(); if (iptal) { r.error = new Error('AbortError'); r.onerror?.(); return; } }
            else r.onupgradeneeded?.();
            var_ = true;
          }
          r.onsuccess?.();
        }, 0);
        return r;
      },
    },
  };
}

let sunucuAcik = true;
let istekler: { yontem: string; yol: string; govde: unknown }[] = [];
let sahte: ReturnType<typeof sahteIndexedDb>;
function fetchKur(): void {
  istekler = [];
  vi.stubGlobal('fetch', vi.fn(async (girdi: string, ayar?: { method?: string; body?: string }) => {
    if (!sunucuAcik) throw new TypeError('ağ yok');
    const url = new URL(girdi), yontem = ayar?.method ?? 'GET';
    istekler.push({ yontem, yol: url.pathname, govde: ayar?.body ? JSON.parse(ayar.body) : undefined });
    const don = (durum: number, govde: unknown): Response => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
    if (url.pathname === '/api/health') return don(200, { app: 'arkon-mes' });
    if (url.pathname === '/api/me') return don(200, { id: '1', name: 'Ali', role: 'prep', wcs: [], active: true });
    if (url.pathname === '/api/logout') return don(200, { ok: true });
    if (url.pathname === '/api/login') return don(200, { token: 't2', user: { id: '1', name: 'Ali', role: 'prep', wcs: [] } });
    if (url.pathname.startsWith('/api/doc/pkgs/') && yontem === 'PUT') return don(200, { u: 1 });
    if (/^\/api\/log\/(events|counts|meas)$/.test(url.pathname)) return don(200, { ok: true });
    return don(404, null);
  }));
}

function yerelAyarKur(): void {
  localStorage.clear();
  const yaz = (k: string, v: unknown) => localStorage.setItem('arkon:' + k, JSON.stringify(v));
  yaz('server', 'http://sunucu.test');
  yaz('session', { token: 't', srv: 'http://sunucu.test', user: { id: '1', name: 'Ali', role: 'prep' } });
  yaz('theme', 'dark');
  yaz('station', 'CNC-1');
  yaz('machine', 'CNC-1-M2');
  yaz('tezgahCagrisi:IST-1', 'ORN-T01|2026-04-10T09:00:00.000Z');
  yaz('cihaz', '0f8e2a4c-1b3d-4e5f-8a9b-0c1d2e3f4a5b');
  yaz('opName', 'Ali Veli');
  yaz('lastUser', '1');
  yaz('usersCache', [{ id: '1', name: 'Ali' }]);
}
const ls = (k: string): unknown => JSON.parse(localStorage.getItem('arkon:' + k) ?? 'null');

// Bağlantı gelince kuyruk 50 ms sonra boşaltılır ve sahte depo da zamanlayıcıyla cevap verir: biri sonraki teste taşarsa o testin deposuna yazar.
const asilBekleme = globalThis.setTimeout;
const asilIptal = globalThis.clearTimeout;
type Saat = ReturnType<typeof setTimeout>;
const acikSaatler = new Set<Saat>();
function saatKur(f: () => void, ms = 0): Saat {
  const saat = asilBekleme(() => { acikSaatler.delete(saat); f(); }, ms);
  if (ms < 1000) acikSaatler.add(saat);
  return saat;
}
function saatIptal(saat: Saat): void { acikSaatler.delete(saat); asilIptal(saat); }
async function sakinles(): Promise<void> {
  for (let sakin = 0; sakin < 3; sakin = acikSaatler.size === 0 ? sakin + 1 : 0) await new Promise((r) => { asilBekleme(r, 5); });
}

beforeEach(() => {
  acikSaatler.clear();
  vi.stubGlobal('setTimeout', saatKur);
  vi.stubGlobal('clearTimeout', saatIptal);
  sunucuAcik = true;
  yerelAyarKur();
  sahte = sahteIndexedDb();
  vi.stubGlobal('indexedDB', sahte.indexedDB);
  vi.stubGlobal('IDBRequest', sahte.IDBRequest);
  fetchKur();
  vi.resetModules();
});
afterEach(async () => { await sakinles(); vi.unstubAllGlobals(); });

async function depo(kip?: 'ortak' | 'kisisel'): Promise<Depo> {
  const { AKStore } = (await import(/* @vite-ignore */ STORE_YOLU)) as { AKStore: Depo };
  if (kip) await AKStore.kipKur(kip);
  await AKStore.init();
  return AKStore;
}
async function temizlik(): Promise<Temizlik> { return (await import(/* @vite-ignore */ TEMIZLIK_YOLU)) as Temizlik; }

describe('Arkon çıkışında yerel veri temizliği', () => {
  it('çıkışta outbox dışındaki bütün depolar ve kişiye ait anahtarlar silinir; kuyruk ve kuyruğun belgesi kalır', async () => {
    const d = await depo();
    await d.DB.put('pkgs', { id: 'p2', no: 'eski' }); // sunucuya gitti, yalnız cihaz aynasında
    await d.Cache.put('k', 1);
    sunucuAcik = false;
    await d.DB.put('pkgs', { id: 'p1', no: 'gonderilmemis' }); // kuyrukta
    await d.DB.del('pkgs', 'p3'); // kuyrukta, belgesi yok

    await d.Auth.logout();

    expect((await d.local.all('outbox')).map((o) => o.op).sort()).toEqual(['del', 'put']);
    expect(await d.local.get('pkgs', 'p1')).toEqual({ id: 'p1', no: 'gonderilmemis' });
    expect(await d.local.get('pkgs', 'p2')).toBeUndefined();
    expect(await d.local.all('cache')).toEqual([]);
    for (const k of ['session', 'opName', 'lastUser', 'usersCache']) expect(ls(k)).toBeNull();
    expect(ls('server')).toBe('http://sunucu.test');
    expect(ls('theme')).toBe('dark');
    expect(ls('station')).toBe('CNC-1');
    // Eski sürümden kalan makine bağı çıkışta silinir; cihazın kimliği kişi değişince kalır.
    expect(ls('machine')).toBeNull();
    expect(ls('cihaz')).toBe('0f8e2a4c-1b3d-4e5f-8a9b-0c1d2e3f4a5b');
    // 4398 D2: tezgâh duruşunun amir çağrısı makinenindir; vardiya değişip kişi çıkınca aynı duruş için ikinci çağrı açılmaz.
    expect(ls('tezgahCagrisi:IST-1')).toBe('ORN-T01|2026-04-10T09:00:00.000Z');
  });

  it('aynı kişi yeniden girince kuyruktaki kayıt temizlikten sağ çıkmış belgeyle sunucuya gider', async () => {
    const d = await depo();
    sunucuAcik = false;
    await d.DB.put('pkgs', { id: 'p1', no: 'gonderilmemis' });
    await d.Auth.logout();
    sunucuAcik = true;
    istekler = [];

    await d.Auth.login('1', '1234');
    await vi.waitFor(() => expect(istekler.some((i) => i.yontem === 'PUT' && i.yol === '/api/doc/pkgs/p1')).toBe(true));
    expect(istekler.find((i) => i.yol === '/api/doc/pkgs/p1')?.govde).toEqual({ id: 'p1', no: 'gonderilmemis' });
  });

  it('sunucusuz yerel kipte çıkış yerel kaydı silmez: orada kaydın tek kopyası cihazdadır', async () => {
    localStorage.removeItem('arkon:server');
    localStorage.removeItem('arkon:session');
    sunucuAcik = false; // sayfayı sunan adreste de Arkon sunucusu yok
    const d = await depo();
    await d.local.put('pkgs', { id: 'p9', no: 'yerel' });

    await d.Auth.logout();

    expect(await d.local.get('pkgs', 'p9')).toEqual({ id: 'p9', no: 'yerel' });
  });

  it('yeni eklenen depo da kapsanır; kuyruk öğesinin sürüm/taban kaydı da kalır', async () => {
    const { yerelVeriyiTemizle } = await temizlik();
    sahte.hazirla(['outbox', 'pkgs', 'kv', 'surumler', 'yeni_depo']);
    const yaz = (n: string, k: Anahtar, v: unknown) => sahte.depolar.get(n)!.kayit.set(k, v);
    yaz('outbox', 1, { op: 'put', store: 'pkgs', id: 'p1', uid: '7' });
    yaz('outbox', 2, { op: 'put', store: 'kv', id: 'ayar', uid: '7' });
    yaz('pkgs', 'p1', { id: 'p1' }); yaz('pkgs', 'p2', { id: 'p2' });
    yaz('kv', 'ayar', { a: 1 }); yaz('kv', 'users', []);
    yaz('surumler', 'pkgs\u0000p1', { u: 3 }); yaz('surumler', 'pkgs\u0000p2', { u: 4 });
    yaz('yeni_depo', 'x', 1);

    await yerelVeriyiTemizle(localStorage, sahte.indexedDB);

    const anahtarlar = (n: string) => [...sahte.depolar.get(n)!.kayit.keys()];
    expect(anahtarlar('outbox')).toEqual([1, 2]);
    expect(anahtarlar('pkgs')).toEqual(['p1']);
    expect(anahtarlar('kv')).toEqual(['ayar']);
    expect(anahtarlar('surumler')).toEqual(['pkgs\u0000p1']);
    expect(anahtarlar('yeni_depo')).toEqual([]);
  });

  it('veritabanı hiç yoksa hata vermez ve boş veritabanı yaratmaz; yerel ayar yine temizlenir', async () => {
    const { yerelVeriyiTemizle } = await temizlik();
    await expect(yerelVeriyiTemizle(localStorage, sahte.indexedDB)).resolves.toBeUndefined();
    expect(sahte.varMi()).toBe(false);
    expect(ls('opName')).toBeNull();
  });
});

describe('Cihaz kipine göre yerel veri (karar 738 a, kart #739)', () => {
  it('ortak cihazda çıkış çizim dosyalarını ve ekran önbelleğini bırakır; kişiye ait veri yine silinir', async () => {
    const d = await depo('ortak');
    await d.local.put('blobs', new Uint8Array([1, 2]), 'h1');
    await d.local.put('blobzaman', { at: 1, n: 2 }, 'h1');
    await d.Cache.put('k', 1);
    await d.DB.put('pkgs', { id: 'p2', no: 'eski' });

    await d.Auth.logout();

    expect(Array.from(await d.local.get('blobs', 'h1') as Uint8Array)).toEqual([1, 2]);
    expect(await d.local.get('blobzaman', 'h1')).toEqual({ at: 1, n: 2 });
    expect((await d.local.all('cache')).length).toBe(1);
    expect(await d.local.get('pkgs', 'p2')).toBeUndefined();
    expect(ls('session')).toBeNull();
    expect(d.status()).toMatchObject({ kip: 'ortak', memory: false });
  });

  it('kişisel cihaz açılışta önceki veriyi (dosyalar dahil) siler ve bellekte çalışır; cihaz deposuna yazmaz', async () => {
    sahte.hazirla(['outbox', 'pkgs', 'blobs', 'blobzaman', 'cache', 'kv']);
    sahte.depolar.get('blobs')!.kayit.set('h1', new Uint8Array([1]));
    sahte.depolar.get('cache')!.kayit.set('k', { v: 1, at: 1 });
    sahte.depolar.get('pkgs')!.kayit.set('p1', { id: 'p1' });

    const d = await depo('kisisel');
    await d.DB.put('pkgs', { id: 'p3', no: 'yeni' });
    await d.Cache.put('k2', 1);

    expect(d.status()).toMatchObject({ kip: 'kisisel', memory: true });
    for (const n of ['blobs', 'cache', 'pkgs']) expect([...sahte.depolar.get(n)!.kayit.keys()]).toEqual([]);
    expect(ls('server')).toBe('http://sunucu.test');
    expect(ls('opName')).toBeNull();
  });

  it('gönderilmemiş kaydı olan kişisel cihaz o oturumda cihaz deposunu açık tutar; kayıt sunucuya gider', async () => {
    sahte.hazirla(['outbox', 'pkgs', 'blobs']);
    sahte.depolar.get('outbox')!.kayit.set(1, { op: 'put', store: 'pkgs', id: 'p1', uid: '1' });
    sahte.depolar.get('pkgs')!.kayit.set('p1', { id: 'p1', no: 'gonderilmemis' });
    sahte.depolar.get('blobs')!.kayit.set('h1', new Uint8Array([1]));

    const d = await depo('kisisel');

    expect(d.status()).toMatchObject({ kip: 'kisisel', memory: false });
    expect([...sahte.depolar.get('blobs')!.kayit.keys()]).toEqual([]);
    await vi.waitFor(() => expect(istekler.some((i) => i.yontem === 'PUT' && i.yol === '/api/doc/pkgs/p1')).toBe(true));
  });

  it('kuyruk sorusu veritabanı yoksa onu yaratmaz', async () => {
    const { bekleyenKuyrukVar } = await temizlik();
    expect(await bekleyenKuyrukVar(sahte.indexedDB)).toBe(false);
    expect(sahte.varMi()).toBe(false);
    sahte.hazirla(['outbox']);
    expect(await bekleyenKuyrukVar(sahte.indexedDB)).toBe(false);
    sahte.depolar.get('outbox')!.kayit.set(1, { op: 'put', store: 'pkgs', id: 'p1' });
    expect(await bekleyenKuyrukVar(sahte.indexedDB)).toBe(true);
  });
});

describe('Kişisel cihazda gönderilmemiş üretim kaydı (4754)', () => {
  const SAAT = 3600e3;
  const disk = () => [...(sahte.depolar.get('outbox')?.kayit.values() ?? [])] as { op: string; kind: string; uid: string; row: Record<string, unknown> }[];
  const SAYIM = { kind: 'good', delta: 1, pkgId: 'tmi-ie-1', orderNo: 'ORN-UE-1' };
  const gidenler = () => istekler.filter((i) => i.yol === '/api/log/counts').flatMap((i) => i.govde as { cid: string; delta: number }[]);
  const yenile = async () => { vi.resetModules(); return depo('kisisel'); };
  const kopukSay = async () => { const d = await depo('kisisel'); sunucuAcik = false; await d.Log.add('counts', SAYIM, 23); return d; };

  it('bağlantı yokken basılan sayım yenilemeden sonra durur, bir kez gider ve cihazdan silinir; belge ve kişi adı cihaza yazılmaz', async () => {
    const d = await kopukSay();
    expect(d.status()).toMatchObject({ memory: true, pending: 1, silinir: 'yok' });
    await d.DB.put('pkgs', { id: 'p9', no: 'belge' });
    await vi.waitFor(() => expect(d.status()).toMatchObject({ pending: 2, silinir: 'belge' }));
    expect(disk().map((o) => [o.op, o.kind, o.uid, o.row['delta'], 'userName' in o.row])).toEqual([['log', 'counts', '1', 1, false]]);
    expect(sahte.depolar.get('pkgs')!.kayit.size + sahte.depolar.get('log_counts')!.kayit.size).toBe(0);

    const y = await yenile();
    expect((await y.Log.bekleyenler()).map((k) => [k.tur, k.satir['delta'], k.onceki, k.neden])).toEqual([['counts', 1, 23, null]]);
    expect(y.status()).toMatchObject({ memory: true, pending: 1, silinir: 'yok' });
    sunucuAcik = true;
    await vi.waitFor(async () => { await y.Server.flush(); expect(gidenler().map((x) => x.delta)).toEqual([1]); });
    // Basılmadan önceki sayı (23) yalnız cihazdadır, isteğe girmez.
    expect(gidenler().filter((x) => 'onceki' in x || Object.values(x).includes(23 as never))).toEqual([]);
    await vi.waitFor(() => expect(y.status().pending).toBe(0));
    expect(disk()).toEqual([]);
    expect(y.status().pending).toBe(0);
    expect(await (await yenile()).Log.bekleyenler()).toEqual([]);
  });

  it.each([
    ['durum', 'events', { state: 'stopped', reason: 'D-15', pkgId: 'tmi-ie-1' }],
    ['ölçüm', 'meas', { bal: 3, value: 12.5, pkgId: 'tmi-ie-1' }],
  ])('bağlantı yokken girilen %s kaydı da yenilemeden sonra durur, bir kez gider ve cihazdan silinir', async (_ad, tur, satir) => {
    const d = await depo('kisisel');
    sunucuAcik = false;
    await d.Log.add(tur, satir);
    expect(d.status()).toMatchObject({ pending: 1, silinir: 'yok' });
    expect(disk().map((o) => [o.op, o.kind, 'userName' in o.row])).toEqual([['log', tur, false]]);
    const y = await yenile();
    expect(await y.Log.bekleyenler()).toMatchObject([{ tur, satir, neden: null }]);
    sunucuAcik = true;
    const giden = () => istekler.filter((i) => i.yol === '/api/log/' + tur).flatMap((i) => i.govde as Record<string, unknown>[]);
    await vi.waitFor(async () => { await y.Server.flush(); expect(giden()).toEqual([expect.objectContaining(satir)]); });
    await vi.waitFor(() => expect(y.status().pending).toBe(0));
    expect(disk()).toEqual([]);
    expect(giden()).toHaveLength(1);
  });

  it('kayıtlı cihazda bekleyen belge de sayım da saklıdır: silinecek bir şey bildirilmez', async () => {
    const d = await depo('ortak');
    sunucuAcik = false;
    await d.Log.add('counts', SAYIM);
    await d.DB.put('pkgs', { id: 'p9', no: 'belge' });
    await vi.waitFor(() => expect(d.status()).toMatchObject({ pending: 2, silinir: 'yok' }));
  });

  it('bağlantı varken gönderilen sayım cihazda iz bırakmaz', async () => {
    const d = await depo('kisisel');
    await d.Log.add('counts', SAYIM);
    expect(gidenler()).toHaveLength(1);
    expect(disk()).toEqual([]);
  });

  it('başka kişi girerse kayıt onun oturumuyla gitmez, sahibini bekler', async () => {
    await kopukSay();
    sunucuAcik = true;
    localStorage.setItem('arkon:session', JSON.stringify({ token: 't2', srv: 'http://sunucu.test', user: { id: '2', name: 'Veli', role: 'prep' } }));
    vi.resetModules();
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (g: string, a?: RequestInit) => (new URL(g).pathname === '/api/me' ? new Response(JSON.stringify({ id: '2', name: 'Veli', role: 'prep', wcs: [], active: true }), { status: 200 }) : asil(g, a)));
    const d = await depo('kisisel');
    await d.Server.flush();
    expect(gidenler()).toEqual([]);
    expect(d.status().baskasi).toBe(1);
    expect(disk()).toHaveLength(1);
  });

  it('24 saatten uzun bekleyen kayıt gönderilmez, karar bekleyen olarak kalır; çözülünce cihazdan silinir', async () => {
    await kopukSay();
    const [anahtar, oge] = [...sahte.depolar.get('outbox')!.kayit.entries()][0]!;
    const yaslandir = (saat: number) => sahte.depolar.get('outbox')!.kayit.set(anahtar, { ...(oge as object), at: Date.now() - saat * SAAT });
    const retler: unknown[] = [];
    const dinle = (e: Event) => { retler.push((e as CustomEvent).detail); };
    window.addEventListener('arkon-rejected', dinle);
    try {
      yaslandir(25);
      sunucuAcik = true;
      const d = await yenile();
      await vi.waitFor(() => expect(retler).toHaveLength(1));
      await d.Server.flush();
      expect(gidenler()).toEqual([]);
      const [k] = await d.Log.bekleyenler();
      expect(k).toMatchObject({ durum: 'karar', yenidenDenenir: false });
      expect(k!.neden).toContain('24 saat');
      expect(retler).toEqual([expect.objectContaining({ kind: 'counts', bekledi: true, row: expect.objectContaining({ delta: 1 }) })]);
      expect(await (await yenile()).Log.bekleyenler()).toMatchObject([{ durum: 'karar' }]);
      expect(await d.Log.kararCoz(k!.anahtar, 'vazgec')).toBe(true);
      expect(disk()).toEqual([]);
      yaslandir(23);
      await yenile();
      await vi.waitFor(() => expect(gidenler()).toHaveLength(1));
    } finally { window.removeEventListener('arkon-rejected', dinle); }
  });

  it('cihaz deposu açılamazsa kayıt bellekte sürer ve silineceği bildirilir', async () => {
    vi.stubGlobal('indexedDB', { open() { throw new Error('kapalı'); } });
    const d = await kopukSay();
    expect(d.status()).toMatchObject({ pending: 1, silinir: 'hepsi' });
    expect(await d.Log.bekleyenler()).toHaveLength(1);
  });
});
