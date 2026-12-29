import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { SAYIM_YENIDEN_YAZILDI_OLAYI } from '../../../../../../arkon/web/src/data/biten-is.ts';
import type { HataliCevabi, HataliIptalAdayiCevabi, HataliIptalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { arkonAc, OPERATOR, sunucuKur, teslimiOnayla, type Deneme, type Istek } from '../test-ortak.tsx';

// 4721: aynı istasyona iki cihaz bağlıyken öteki cihazın başlatması ve sayımı bu ekrana gelir; bu ekran onları ikinci kez kaydetmez.
// Paket ve kişi adları uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1', kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'stok.istek'] } };
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const ID = 'tmi-ie-72';
const KART = { id: 4, uretimEmriId: 72, etiket: 'UE-DENEME-72-P4', lotNo: 'LT-4', malzemeKod: null, malzemeAd: null, birim: null, verilen: '10', istasyondaSatirVar: true, sayilan: null, sinir: null };
const yer = (konumId: number, kod: string, istasyonId: number) => ({ konumId, kod, ad: null, istasyonId });
const YOLDAKI = { id: 71, no: 'TS-000071', malzemeId: 9, malzemeAd: 'Deneme yarı mamul', miktar: '3', partiId: null, statuId: null, kaynak: yer(2, 'IST-0', 3), hedef: yer(1, 'IST-1', 4),
  uretimEmriId: 72, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme Kişi', kapatanAd: null, aliciAd: null, gonderim: '2026-12-22T08:00:00.000Z', kapanis: null, surum: 1 };
const TESLIM = { ...YOLDAKI, id: 70, no: 'TS-000070', malzemeId: 1, miktar: '5' };
type Satir = { state?: string; delta?: number; kind?: string };

function kur(tmiEk: Record<string, unknown> = {}) {
  const h = { surum: 1, saglam: 0, sonuc: null as Record<string, unknown> | null, iletiler: [] as unknown[], kartlar: [] as unknown[] | null, gelenler: [] as unknown[], yolda: [] as (typeof YOLDAKI)[], sonraki: false, kalkti: false, isEmriId: null as number | null, sonucBeklet: null as Promise<void> | null, yazimBeklet: null as Promise<void> | null, hal: null as string | null, kopuk: false, sayimReddi: false, reddedilen: 0, coresuz: false };
  const paket = () => ({
    id: ID, no: 'UE-DENEME-72', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
    target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
    status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: h.coresuz ? undefined : { emirId: 72, oncullu: true, saglam: h.saglam, ...(h.hal === null ? {} : { hal: h.hal }), ...(h.isEmriId === null ? {} : { isEmriId: h.isEmriId }), ...tmiEk },
  });
  const belgeler = {
    get pkgs() {
      const ek = { ...paket(), id: 'tmi-ie-73', no: 'UE-DENEME-73', tmi: { emirId: 73, oncullu: true, saglam: 0 } };
      return [...(h.kalkti ? [] : [{ kimlik: ID, surum: h.surum, govde: paket() }]), ...(h.sonraki ? [{ kimlik: ek.id, surum: h.surum, govde: ek }] : [])];
    },
    get results() { return h.sonuc === null ? [] : [{ kimlik: ID, surum: h.surum, govde: h.sonuc }]; },
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
  };
  const istekler = sunucuKur(ISTASYONLU, {
    belgeler,
    kayitEkle: (tur, satirlar) => {
      if (tur === 'counts') { h.saglam += (satirlar as Satir[]).reduce((t, s) => t + (s.kind === 'good' ? s.delta ?? 0 : 0), 0); h.surum++; }
      return { eklenen: satirlar.length };
    },
  });
  const yazimlar: string[] = [];
  const asil = globalThis.fetch;
  const cevap = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
    if (yol === '/arkon/iletiler' && (istek?.method ?? 'GET') === 'GET') return cevap({ son: h.surum, iletiler: h.iletiler.splice(0) });
    if (yol === '/arkon/refakat-kartlari') { istekler.push({ yontem: 'GET', yol, govde: null }); return h.kartlar === null ? new Response('{"mesaj":"Okunamadı"}', { status: 500 }) : cevap({ kartlar: h.kartlar }); }
    if (yol === '/stok/teslim-kutusu') return cevap({ gelenler: h.gelenler, gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 4, kod: 'IST-1', ad: 'Deneme tezgah' }], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] });
    if (yol === '/stok/teslim-kutusu/is-malzemeleri') return cevap({ isler: [] });
    if (yol === '/stok/teslim-kutusu/istasyon-sepetleri') {
      istekler.push({ yontem: 'GET', yol, govde: null });
      const parca = { malzemeId: 9, kod: 'DN-1', ad: 'Deneme parça', birim: 'adet', partiId: null, statuId: null, miktar: String(h.saglam), koken: 'uretim', sonraki: null, sonrakiYok: 'son-adim' };
      return cevap({ istasyon: { id: 4, kod: 'IST-1', ad: 'Deneme tezgah' }, gelen: { bekleyen: [], yolda: h.yolda.filter((t) => String(t.uretimEmriId) === new URL(adres, 'http://tmi.yerel').searchParams.get('uretimEmriId')) }, cikan: h.saglam > 0 ? [parca] : [], edilen: [] });
    }
    if (h.kopuk && yol === '/arkon/kayitlar/counts/ekle') throw new TypeError('Failed to fetch');
    if (h.sayimReddi && yol === '/arkon/kayitlar/counts/ekle') { h.reddedilen++; return new Response(JSON.stringify({ kod: 'GECERSIZ', mesaj: 'Deneme reddi' }), { status: 422 }); }
    if (yol === '/stok/teslim-kutusu/kod-coz') return cevap({ tur: 'malzeme', malzeme: { id: 1, kod: null, ad: null, birim: 'adet' }, parti: null, yerler: [], refakat: { id: 4, qr: 'RP:4', etiket: 'UE-DENEME-72-P4', uretimEmriId: 72 }, gelenler: h.gelenler, kartSatirlari: [] });
    if (yol === '/stok/teslimler/70/teslim-al') { istekler.push({ yontem: 'POST', yol, govde: null }); h.gelenler = []; h.kartlar = [KART]; return cevap({ teslim: TESLIM }); }
    if (yol === '/uretim-emirleri/72/hatali-kayitlari/iptal-adayi') {
      return cevap({ kayit: { id: 31, adet: 1, hurdaNedeni: { kod: 'TK', ad: 'Takım kırılması' }, zaman: '2026-12-01T08:00:00.000Z' }, engel: null, bitis: '2099-01-01T00:00:00.000Z' } satisfies HataliIptalAdayiCevabi);
    }
    if (yol === '/uretim-emirleri/72/hatali') {
      istekler.push({ yontem: 'POST', yol, govde: null });
      return cevap({ kayitId: 31, hedefEmir: { id: 73, emirNo: 'UE-DENEME-72-K1' }, kolAcildi: true, uyari: null, karantinaLotu: { id: 41, lotNo: 'UL-2600007-H' }, saglamLotu: { id: 42, lotNo: 'UL-2600007-A' } } satisfies HataliCevabi);
    }
    if (yol === '/uretim-emirleri/72/hatali-kayitlari/31/iptal') { istekler.push({ yontem: 'POST', yol, govde: null }); return cevap({ kayitId: 31, karantinaLotu: null } satisfies HataliIptalCevabi); }
    if (yol === '/uretim-emirleri/terminal-kurallari') {
      const satir = (anahtar: string) => ({ ayar: { anahtar, tur: 'secim', deger: 'durdur', baslik: 'B', aciklama: 'A', secenekler: [] }, guncelleyen: null, zaman: null });
      return cevap({ ayarlar: [satir('uretim-emirleri.onceki-teslim-gecisi'), satir('uretim-emirleri.terminal-kartsiz-baslatma')], maddeler: [], yazabilir: false });
    }
    if (yol === `/arkon/belgeler/results/${ID}` && h.sonucBeklet !== null) await h.sonucBeklet;
    if (h.kopuk && yol === '/arkon/kayitlar/events/ekle') throw new TypeError('Failed to fetch');
    if (yol === `/arkon/belgeler/results/${ID}/yaz` && h.yazimBeklet !== null) { yazimlar.push(yol); await h.yazimBeklet; }
    if (yol === `/arkon/belgeler/results/${ID}/yaz`) { h.sonuc = (JSON.parse(String(istek?.body)) as { govde: Record<string, unknown> }).govde; h.surum++; }
    return asil(adres, istek);
  });
  // Öteki cihaz: sunucunun verisi değişir, bu cihaza bildirimi gelir.
  const oteki = (ek: { saglam?: number; sonuc?: Record<string, unknown> }) => {
    h.surum++;
    if (ek.saglam !== undefined) { h.saglam = ek.saglam; h.iletiler.push({ type: '$log', kind: 'counts', machines: ['IST-1'] }); }
    if (ek.sonuc) { h.sonuc = { id: ID, no: 'UE-DENEME-72', good: 0, scrap: 0, state: 'running', ...ek.sonuc }; h.iletiler.push({ type: '$db', store: 'results', id: ID }); }
  };
  return { h, istekler, oteki, yazimlar };
}

const satirlar = (l: Istek[], tur: string) => l.filter((i) => i.yol === `/arkon/kayitlar/${tur}/ekle`).flatMap((i) => (i.govde as { satirlar: Satir[] }).satirlar);
const yazilanSonuclar = (l: Istek[]) => l.filter((i) => i.yol === `/arkon/belgeler/results/${ID}/yaz`);
const sayi = () => document.querySelector('.tc-ie-sayi > b')?.textContent;
const durum = () => within(screen.getByRole('group', { name: 'İş durumu' }));
const bekle = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));
const ARA = { timeout: 10000 };
const arti = () => fireEvent.click(screen.getAllByRole('button', { name: /İyi \+1/ })[0]!);

async function ac(istekler: Istek[]): Promise<void> {
  arkonAc('/uretim-terminali');
  expect(await screen.findByRole('heading', { name: /UE-DENEME-72/ }, ARA)).toBeTruthy();
  await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/refakat-kartlari')).toBe(true); }, ARA);
  await bekle(300);
}

describe('4721 aynı istasyonda iki cihaz', () => {
  it('öteki cihaz başlatıp sayınca ekran durumu ve sayıyı alır; bu cihaz kayıt ve sonuç yazmaz', async () => {
    const { istekler, oteki } = kur();
    await ac(istekler);
    expect(durum().getByRole('button', { name: /Başlat/ })).toBeTruthy();
    oteki({ saglam: 1, sonuc: { state: 'running', good: 1 } });
    await waitFor(() => { expect(sayi()).toBe('1'); }, ARA);
    expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy();
    await bekle(2000);
    expect(satirlar(istekler, 'events')).toEqual([]);
    expect(satirlar(istekler, 'counts')).toEqual([]);
    expect(yazilanSonuclar(istekler)).toEqual([]);
  }, 40000);

  it('iki cihaz birlikte sayınca ekran sunucudaki toplamı gösterir; sonraki sayım bir adettir, Geri al yalnız onu düşer', async () => {
    const { h, istekler, oteki } = kur();
    await ac(istekler);
    oteki({ sonuc: { state: 'running' } });
    await waitFor(() => { expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy(); }, ARA);
    await waitFor(() => { expect(document.querySelector('.tc-ie-buyuk')?.hasAttribute('data-kilitli')).toBe(false); }, ARA);
    arti();
    await waitFor(() => { expect(satirlar(istekler, 'counts')).toHaveLength(1); }, ARA);
    // Öteki cihaz aynı anda iki adet saydı; sonuç belgesi kendi sayısını taşır, toplam sunucudadır.
    oteki({ saglam: h.saglam + 2, sonuc: { state: 'running', good: 2 } });
    await waitFor(() => { expect(sayi()).toBe('3'); }, ARA);
    arti();
    await waitFor(() => { expect(sayi()).toBe('4'); });
    oteki({ saglam: h.saglam + 1 });
    await waitFor(() => { expect(sayi()).toBe('5'); }, ARA);
    fireEvent.click(screen.getAllByRole('button', { name: /^Geri al/ })[0]!);
    await waitFor(() => { expect(sayi()).toBe('4'); });
    await waitFor(() => { expect(satirlar(istekler, 'counts').map((s) => s.delta)).toEqual([1, 1, -1]); }, ARA);
    expect(h.saglam).toBe(4);
  }, 40000);

  it('öteki cihazın sayımı sınır okunduktan sonra ekrana gelirse iki kez sayılmaz: "Adıma girenden fazla" sorulmaz, parça yazılır', async () => {
    const { h, istekler, oteki } = kur({ hatali: 0 });
    h.isEmriId = 720;
    h.saglam = 2;
    const once = globalThis.fetch;
    const okunan: number[] = [];
    let kopuk = false;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/adimli-emirler/72/is-emirleri/720/giren-siniri')) return once(adres, istek);
      if (kopuk) throw new TypeError('Failed to fetch');
      okunan.push(h.saglam);
      return new Response(JSON.stringify({ giren: 8, sayilan: h.saglam, kesin: true }), { status: 200 });
    });
    await ac(istekler);
    oteki({ sonuc: { state: 'running', good: 2 } });
    await waitFor(() => { expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy(); }, ARA);
    await waitFor(() => { expect(document.querySelector('.tc-ie-buyuk')?.hasAttribute('data-kilitli')).toBe(false); }, ARA);
    arti();
    await waitFor(() => { expect(satirlar(istekler, 'counts')).toHaveLength(1); }, ARA);
    // Ötekinin üç parçası CORE'dadır, iletisi daha gelmemiştir.
    h.saglam += 3;
    await waitFor(() => { expect(okunan).toContain(6); }, ARA);
    kopuk = true;
    expect(sayi()).toBe('3');
    oteki({ saglam: h.saglam });
    await waitFor(() => { expect(sayi()).toBe('6'); }, ARA);
    arti();
    await waitFor(() => { expect(satirlar(istekler, 'counts')).toHaveLength(2); }, ARA);
    expect(screen.queryByRole('dialog', { name: 'Adıma girenden fazla' })).toBeNull();
    // Sınır yine geçerlidir: sekizinciden sonraki parça sorulur.
    arti();
    await waitFor(() => { expect(sayi()).toBe('8'); }, ARA);
    arti();
    expect((await screen.findByRole('dialog', { name: 'Adıma girenden fazla' }, ARA)).textContent).toContain('Adıma giren 8, sayılan 9 olur.');
  }, 60000);

  it('öteki cihaz tam iş açılırken saydıysa ilk sınır okuması da onu iki kez saymaz', async () => {
    const { h, istekler, oteki } = kur({ hatali: 0 });
    h.isEmriId = 720;
    h.saglam = 2;
    h.sonuc = { id: ID, no: 'UE-DENEME-72', good: 2, scrap: 0, state: 'running' };
    const once = globalThis.fetch;
    let okunan = 0;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/adimli-emirler/72/is-emirleri/720/giren-siniri')) return once(adres, istek);
      okunan += 1;
      if (okunan > 1) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ giren: 7, sayilan: 5, kesin: true }), { status: 200 });
    });
    await ac(istekler);
    await waitFor(() => { expect(okunan).toBeGreaterThan(0); }, ARA);
    expect(sayi()).toBe('2');
    oteki({ saglam: 5 });
    await waitFor(() => { expect(sayi()).toBe('5'); }, ARA);
    await waitFor(() => { expect(document.querySelector('.tc-ie-buyuk')?.hasAttribute('data-kilitli')).toBe(false); }, ARA);
    arti();
    await waitFor(() => { expect(satirlar(istekler, 'counts')).toHaveLength(1); }, ARA);
    expect(screen.queryByRole('dialog', { name: 'Adıma girenden fazla' })).toBeNull();
  }, 40000);

  it('adımda ayrı duran hurda varken hızlı girilen parça da sınırda sorulur', async () => {
    const { h, istekler, oteki } = kur({ hatali: 0 });
    h.isEmriId = 720;
    h.saglam = 2;
    const once = globalThis.fetch;
    let okunan = 0;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/adimli-emirler/72/is-emirleri/720/giren-siniri')) return once(adres, istek);
      okunan += 1;
      return new Response(JSON.stringify({ giren: 7, sayilan: 3 + h.saglam, kesin: true }), { status: 200 });
    });
    await ac(istekler);
    oteki({ sonuc: { state: 'running', good: 2 } });
    await waitFor(() => { expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy(); }, ARA);
    await waitFor(() => { expect(document.querySelector('.tc-ie-buyuk')?.hasAttribute('data-kilitli')).toBe(false); }, ARA);
    await waitFor(() => { expect(okunan).toBeGreaterThan(0); }, ARA);
    for (const n of ['3', '4']) { arti(); await waitFor(() => { expect(sayi()).toBe(n); }, ARA); }
    arti();
    expect((await screen.findByRole('dialog', { name: 'Adıma girenden fazla' }, { timeout: 1500 })).textContent).toContain('Adıma giren 7, sayılan 8 olur.');
  }, 40000);

  it('bölünmüş işin payında öteki payların sayımı sınırı gevşetmez: hızlı girilen ikinci parça da sorulur', async () => {
    // Payın paketi adımın sağlamını taşımaz.
    const { h, istekler, oteki } = kur({ hatali: 0, saglam: undefined });
    h.isEmriId = 720;
    const once = globalThis.fetch;
    let okunan = 0;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/adimli-emirler/72/is-emirleri/720/giren-siniri')) return once(adres, istek);
      okunan += 1;
      return new Response(JSON.stringify({ giren: 14, sayilan: 13 + h.saglam, kesin: true }), { status: 200 });
    });
    await ac(istekler);
    oteki({ sonuc: { state: 'running' } });
    await waitFor(() => { expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy(); }, ARA);
    await waitFor(() => { expect(document.querySelector('.tc-ie-buyuk')?.hasAttribute('data-kilitli')).toBe(false); }, ARA);
    expect(okunan).toBeGreaterThan(0);
    arti();
    await waitFor(() => { expect(sayi()).toBe('1'); }, ARA);
    arti();
    expect((await screen.findByRole('dialog', { name: 'Adıma girenden fazla' }, { timeout: 1500 })).textContent).toContain('Adıma giren 14, sayılan 15 olur.');
  }, 40000);

  it('okuma sürerken bu cihazda sayılan parça ekrandan silinmez', async () => {
    const { h, istekler, oteki } = kur();
    await ac(istekler);
    oteki({ saglam: 1, sonuc: { state: 'running', good: 1 } });
    await waitFor(() => { expect(sayi()).toBe('1'); }, ARA);
    let birak = () => undefined as void;
    h.sonucBeklet = new Promise<void>((r) => { birak = r; });
    const once = istekler.length;
    oteki({ saglam: 2, sonuc: { state: 'running', good: 2 } });
    await waitFor(() => { expect(istekler.slice(once).some((i) => i.yol === `/arkon/belgeler/pkgs/${ID}`)).toBe(true); }, ARA);
    arti();
    await waitFor(() => { expect(sayi()).toBe('2'); });
    h.sonucBeklet = null;
    birak();
    await bekle(300);
    expect(sayi()).toBe('2');
    await waitFor(() => { expect(sayi()).toBe('3'); }, ARA);
    expect(satirlar(istekler, 'counts').map((s) => s.delta)).toEqual([1]);
  }, 40000);
});

describe('4721 sonuç belgesi giderken', () => {
  it('öteki cihazın bildirimi burada verilen durumu eskisine döndürmez; belge gidince okunur', async () => {
    const { h, istekler, oteki, yazimlar } = kur();
    h.kartlar = [KART];
    h.sonuc = { id: ID, no: 'UE-DENEME-72', good: 0, scrap: 0, state: 'queued' };
    await ac(istekler);
    let birak = () => undefined as void;
    h.yazimBeklet = new Promise<void>((r) => { birak = r; });
    fireEvent.click(durum().getByRole('button', { name: /Başlat/ }));
    await waitFor(() => { expect(yazimlar).toHaveLength(1); }, ARA);
    oteki({ saglam: 2 });
    await bekle(2500);
    expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy();
    expect(sayi()).toBe('0');
    h.yazimBeklet = null;
    birak();
    await waitFor(() => { expect(sayi()).toBe('2'); }, ARA);
    expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy();
    expect(satirlar(istekler, 'events').map((s) => s.state)).toEqual(['running']);
  }, 40000);
});

describe('4727 işin CORE’daki hâli', () => {
  it('sonuç belgesi eski kalmışsa terminal işi CORE’daki hâliyle açar; kayıt ve sonuç yazmaz', async () => {
    const { h, istekler } = kur();
    h.hal = 'running';
    h.sonuc = { id: ID, no: 'UE-DENEME-72', good: 0, scrap: 0, state: 'queued' };
    await ac(istekler);
    expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy();
    await bekle(2000);
    expect(satirlar(istekler, 'events')).toEqual([]);
    expect(yazilanSonuclar(istekler)).toEqual([]);
  }, 40000);

  it('başlatma kaydı gitmeden terminal yeniden açılırsa iş çalışıyor kalır', async () => {
    const { h, istekler } = kur();
    h.kartlar = [KART];
    h.hal = 'queued';
    await ac(istekler);
    h.kopuk = true;
    fireEvent.click(durum().getByRole('button', { name: /Başlat/ }));
    await waitFor(() => { expect(yazilanSonuclar(istekler)).toHaveLength(1); }, ARA);
    cleanup();
    await ac(istekler);
    expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy();
  }, 40000);

  it('başlatma kaydı gitmeden ve sonuç belgesi hiç yazılmadan yeniden açılırsa da iş çalışıyor açılır (4754, kayıtsız cihaz)', async () => {
    const { h, istekler } = kur();
    h.kartlar = [KART];
    h.hal = 'queued';
    await ac(istekler);
    h.kopuk = true;
    fireEvent.click(durum().getByRole('button', { name: /Başlat/ }));
    await waitFor(() => { expect(yazilanSonuclar(istekler)).toHaveLength(1); }, ARA);
    cleanup();
    await bekle(300);
    h.sonuc = null;
    await ac(istekler);
    expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy();
  }, 40000);

  it('aynı emrin öteki adımının hâli ekrandaki işe yazılmaz, kendininki yazılır', async () => {
    const { h, istekler } = kur();
    h.sonuc = { id: ID, no: 'UE-DENEME-72', good: 0, scrap: 0, state: 'running' };
    await ac(istekler);
    const ileti = (pkgId: string) => { h.surum++; h.iletiler.push({ type: '$durum', machine: 'IST-1', orderNo: 'UE-DENEME-72', state: 'stopped', pkgId }); };
    ileti('tmi-ie-99');
    await bekle(2500);
    expect(durum().getByRole('button', { name: /Durdur/ })).toBeTruthy();
    ileti(ID);
    await waitFor(() => { expect(durum().queryByRole('button', { name: /Durdur/ })).toBeNull(); }, ARA);
    expect(satirlar(istekler, 'events')).toEqual([]);
  }, 40000);
});

describe('4754 sayım gönderilmeden terminal yeniden açılınca', () => {
  // CORE 13 saymış, belge 13; bağlantı yokken bir adet basılır ve terminal belge yazılmadan yeniden açılır.
  const yenidenAc = async () => {
    const k = kur();
    k.h.saglam = 13;
    k.h.sonuc = { id: ID, no: 'UE-DENEME-72', good: 13, scrap: 0, state: 'running', at: 1 };
    await ac(k.istekler);
    expect(sayi()).toBe('13');
    k.h.kopuk = true;
    arti();
    await waitFor(() => { expect(sayi()).toBe('14'); });
    await bekle(300);
    cleanup();
    // Kapanırken yazılan sonuç belgesi sunucuya varmamış sayılır.
    await waitFor(() => { expect(yazilanSonuclar(k.istekler)).toHaveLength(1); });
    await bekle(300);
    k.h.sonuc = { id: ID, no: 'UE-DENEME-72', good: 13, scrap: 0, state: 'running', at: 1 };
    await ac(k.istekler);
    return k;
  };

  it('ekran bekleyen adedi gösterir; kayıt gidince sayı aynı kalır, ikinci sayım yazılmaz', async () => {
    const { h, istekler } = await yenidenAc();
    expect(sayi()).toBe('14');
    expect(h.saglam).toBe(13);
    h.kopuk = false;
    await waitFor(() => { expect(h.saglam).toBe(14); }, { timeout: 15000 });
    await bekle(2500);
    expect(sayi()).toBe('14');
    expect(satirlar(istekler, 'counts').map((s) => s.delta)).toEqual([1]);
  }, 40000);

  // Hurda sayımı yalnız CORE'a bağlı olmayan işte terminalden yazılır; CORE işinde Hatalı kalite kolunu açar.
  it('belge ekrandan gerideyken bekleyen sağlam ve hurda, basılmadan önce ekranda görünen sayının üstüne eklenir', async () => {
    const { h, istekler } = kur();
    const belge = (good: number, scrap: number) => ({ id: ID, no: 'UE-DENEME-72', good, scrap, state: 'running', at: 1 });
    const hurda = () => document.querySelector('.tc-ie-adetler > [data-tur="hatali"]')?.textContent;
    const terminaliAc = async () => { arkonAc('/uretim-terminali'); expect(await screen.findByRole('heading', { name: /UE-DENEME-72/ }, ARA)).toBeTruthy(); await bekle(500); };
    h.coresuz = true;
    h.sonuc = belge(13, 4);
    await terminaliAc();
    expect([sayi(), hurda()]).toEqual(['13', 'Hurda4']);
    h.kopuk = true;
    fireEvent.click(screen.getAllByRole('button', { name: /Toplu giriş/ })[0]!);
    const p = within(await screen.findByRole('dialog', { name: 'Toplu giriş' }));
    fireEvent.change(p.getByLabelText('Toplu sağlam'), { target: { value: '2' } });
    fireEvent.change(p.getByLabelText('Toplu hurda'), { target: { value: '1' } });
    fireEvent.click(p.getByRole('button', { name: 'Hurda nedenini seç' }));
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect([sayi(), hurda()]).toEqual(['15', 'Hurda5']); });
    await bekle(300);
    cleanup();
    await waitFor(() => { expect(yazilanSonuclar(istekler)).toHaveLength(1); });
    await bekle(300);
    h.sonuc = belge(11, 1);
    await terminaliAc();
    expect([sayi(), hurda()]).toEqual(['15', 'Hurda5']);
  }, 40000);

  it('kuyruk gidince öteki cihazın saydığı da görünür', async () => {
    const { h } = await yenidenAc();
    h.saglam = 16;
    h.kopuk = false;
    await waitFor(() => { expect(h.saglam).toBe(17); }, { timeout: 15000 });
    await waitFor(() => { expect(sayi()).toBe('17'); }, ARA);
  }, 40000);

  it('bekleyen kayıt reddedilirse sayı CORE’un saydığına döner', async () => {
    const { h, istekler } = await yenidenAc();
    h.sayimReddi = true;
    h.kopuk = false;
    await waitFor(() => { expect(h.reddedilen).toBe(1); }, { timeout: 15000 });
    await waitFor(() => { expect(sayi()).toBe('13'); }, ARA);
    await bekle(2500);
    expect(sayi()).toBe('13');
    expect(satirlar(istekler, 'counts')).toEqual([]);
  }, 40000);
});

describe('4721 sayımdan sonra çıkan sepet', () => {
  const sepetOkumasi = (l: Istek[]) => l.filter((i) => i.yol === '/stok/teslim-kutusu/istasyon-sepetleri').length;
  // Sepet kendiliğinden dakikada bir okunur; aşağıdaki beklemeler ondan çok kısadır.
  const KISA = { timeout: 6000 };
  const bekliyor = (n: number) => waitFor(() => { expect(document.querySelector('.tc-akis [data-adim="et"]')?.textContent).toContain(n === 0 ? 'Parça yok' : `${String(n)} `); }, KISA);
  const calisan = async () => {
    const k = kur();
    k.h.sonuc = { id: ID, no: 'UE-DENEME-72', good: 0, scrap: 0, state: 'running' };
    await ac(k.istekler);
    await bekliyor(0);
    return k;
  };

  it('bu cihazın sayımı yazılınca sepet yeniden okunur; art arda sayım her adette ayrı okuma açmaz', async () => {
    const { h, istekler } = await calisan();
    const once = sepetOkumasi(istekler);
    for (let i = 0; i < 4; i++) arti();
    await waitFor(() => { expect(h.saglam).toBe(4); }, ARA);
    await bekliyor(4);
    expect(sepetOkumasi(istekler) - once).toBeLessThanOrEqual(2);
  }, 40000);

  it('öteki cihazın sayımı da sepeti yeniler; başka istasyonun kaydı okuma açmaz', async () => {
    const { h, istekler, oteki } = await calisan();
    const once = sepetOkumasi(istekler);
    h.surum++; h.iletiler.push({ type: '$log', kind: 'counts', machines: ['IST-2'] });
    await bekle(3500);
    expect(sepetOkumasi(istekler)).toBe(once);
    oteki({ saglam: 3 });
    await bekliyor(3);
  }, 40000);

  it('bağlantı yokken bekleyen sayım gönderilince sepet yenilenir', async () => {
    const { h } = await calisan();
    h.kopuk = true;
    arti();
    await bekle(1500);
    expect(h.saglam).toBe(0);
    h.kopuk = false;
    await waitFor(() => { expect(h.saglam).toBe(1); }, { timeout: 15000 });
    await bekliyor(1);
  }, 40000);

  it('reddedilen sayım yeniden denenip yazılınca sepet yenilenir', async () => {
    const { h } = await calisan();
    h.saglam = 2;
    window.dispatchEvent(new CustomEvent(SAYIM_YENIDEN_YAZILDI_OLAYI, { detail: { kind: 'counts', cid: 'ORN-1', row: {} } }));
    await bekliyor(2);
  }, 40000);
});

describe('4751 hatalı ayrılınca sepet ve kartlar', () => {
  const HATALI = '/uretim-emirleri/72/hatali', IPTAL = '/uretim-emirleri/72/hatali-kayitlari/31/iptal';
  // İki okuma da kendiliğinden dakikada birdir; bekleme ondan çok kısadır.
  const yenidenOkundu = (l: Istek[], yol: string) => waitFor(() => {
    const sonra = l.slice(l.findIndex((i) => i.yol === yol));
    expect(sonra[0]?.yol).toBe(yol);
    expect([sonra.some((i) => i.yol === '/stok/teslim-kutusu/istasyon-sepetleri'), sonra.some((i) => i.yol === '/arkon/refakat-kartlari')]).toEqual([true, true]);
  }, { timeout: 6000 });
  const calisan = async () => {
    const k = kur({ isEmriId: 72, hatali: 1 });
    k.h.sonuc = { id: ID, no: 'UE-DENEME-72', good: 0, scrap: 0, state: 'running' };
    await ac(k.istekler);
    await waitFor(() => { expect(k.istekler.some((i) => i.yol === '/stok/teslim-kutusu/istasyon-sepetleri')).toBe(true); }, ARA);
    await bekle(1000);
    return k.istekler;
  };

  it('hatalı kaydedilince lotun yeni numarası beklemeden okunur', async () => {
    const istekler = await calisan();
    fireEvent.click(screen.getByRole('button', { name: /^Hatalı$/ }));
    const p = within(await screen.findByRole('dialog', { name: 'Hatalı parça' }));
    fireEvent.click(p.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(p.getByRole('button', { name: /Kaliteye ayır/ }));
    await yenidenOkundu(istekler, HATALI);
  }, 40000);

  it('hatalı geri alınınca da okunur', async () => {
    const istekler = await calisan();
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    await waitFor(() => { expect(document.querySelector('[data-duzelt]:not(:has([data-kilitli]))')).not.toBeNull(); });
    const tus = await waitFor(() => { const b = screen.getByRole('button', { name: 'Hatalı eksi bir, Takım kırılması' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, ARA);
    fireEvent.click(tus);
    await yenidenOkundu(istekler, IPTAL);
  }, 40000);
});

describe('4721 teslim alınan malzeme', () => {
  const PENCERE = 'Malzeme kartını okut';
  const baslat = async () => {
    await waitFor(() => { expect((durum().getByRole('button', { name: /Başlat/ }) as HTMLButtonElement).disabled).toBe(false); }, ARA);
    fireEvent.click(durum().getByRole('button', { name: /Başlat/ }));
  };

  it('liste okunduktan sonra (başka cihazda da) alınan malzemeyle iş sorulmadan başlar', async () => {
    const { h, istekler } = kur();
    await ac(istekler);
    h.kartlar = [KART];
    await baslat();
    await waitFor(() => { expect(satirlar(istekler, 'events')[0]).toMatchObject({ state: 'running', refakatPartisiId: 4 }); }, ARA);
    expect(screen.queryByRole('dialog', { name: PENCERE })).toBeNull();
  }, 40000);

  it.each([['malzeme gerçekten yoksa', []], ['kart listesi okunamazsa', null]])('%s pencere yine açılır, iş başlamaz', async (_ad, liste) => {
    const { h, istekler } = kur();
    await ac(istekler);
    h.kartlar = liste;
    await baslat();
    expect(await screen.findByRole('dialog', { name: PENCERE }, ARA)).toBeTruthy();
    expect(satirlar(istekler, 'events')).toEqual([]);
  }, 40000);

  it('teslim alınınca kart listesi dakikası beklenmeden yeniden okunur', async () => {
    const { h, istekler } = kur();
    h.gelenler = [TESLIM];
    await ac(istekler);
    await bekle(1200);
    for (const c of ['R', 'P', ':', '4', 'Enter']) fireEvent.keyDown(document.body, { key: c });
    await teslimiOnayla();
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/stok/teslimler/70/teslim-al')).toBe(true); }, ARA);
    const alindi = istekler.findIndex((i) => i.yol === '/stok/teslimler/70/teslim-al');
    await waitFor(() => { expect(istekler.slice(alindi).filter((i) => i.yol === '/arkon/refakat-kartlari')).toHaveLength(1); }, ARA);
  }, 40000);
});

const bitir = async () => {
  const b = await waitFor(() => durum().getByRole('button', { name: /[Bb]itir/ }), ARA);
  fireEvent.click(b);
  fireEvent.click(b);
};
// 4808: iş bitince o emrin bu istasyona yoldaki, alınmamış teslimi bitiş özetinde de görünür ve oradan alınır.
describe('4808 biten işin alınmamış teslimi', () => {
  const paketOkuma = (i: { yol: string; yontem: string }) => i.yontem === 'GET' && /^\/arkon\/belgeler\/pkgs(\?|$)/.test(i.yol);
  const ozetKutusu = async () => within((await screen.findByText('İş emri tamamlandı', undefined, ARA)).closest('[role="dialog"]') as HTMLElement);
  const calisan = (h: ReturnType<typeof kur>['h'], good: number) => {
    h.yolda = [YOLDAKI];
    h.saglam = good;
    h.sonuc = { id: ID, no: 'UE-DENEME-72', good, scrap: 0, state: 'running', meas: {}, pins: [], at: Date.now() };
  };

  it('iş bitince özet alınmamış teslimi ve Teslim al düğmesini gösterir', async () => {
    const { h, istekler } = kur();
    calisan(h, 20);
    await ac(istekler);
    await bitir();
    const ozet = await ozetKutusu();
    const b = within(await ozet.findByRole('region', { name: 'Alınmamış teslim' }, ARA));
    expect(b.getByRole('listitem').textContent).toContain('TS-000071');
    expect(b.getByRole('button', { name: /Teslim al/ })).toBeTruthy();
    expect(ozet.getByRole('region', { name: 'Çıkan sepet' })).toBeTruthy();
  }, 40000);

  it('eksik bitirmede Devam et ile birlikte durur; sunucu biten işi listeden düşürünce ekran o işte, teslim o emirde kalır', async () => {
    const { h, istekler } = kur();
    calisan(h, 10);
    h.sonraki = true;
    h.isEmriId = 720;
    await ac(istekler);
    await bitir();
    const soru = within(await screen.findByRole('dialog', { name: 'Hedefe ulaşılmadı' }, ARA));
    fireEvent.click(soru.getByRole('button', { name: /[Bb]itir/ }));
    const ozet = await ozetKutusu();
    expect(await ozet.findByRole('region', { name: 'Alınmamış teslim' }, ARA)).toBeTruthy();
    expect(ozet.getByRole('button', { name: /Devam et/ })).toBeTruthy();
    h.kalkti = true;
    h.surum++;
    h.iletiler.push({ type: '$db', store: 'pkgs', id: ID });
    const once = istekler.filter(paketOkuma).length;
    await waitFor(() => { expect(istekler.filter(paketOkuma).length).toBeGreaterThan(once); }, ARA);
    await bekle(1000);
    expect(screen.queryByRole('heading', { name: /UE-DENEME-72/ })).not.toBeNull();
    expect(screen.queryByRole('heading', { name: /UE-DENEME-73/ })).toBeNull();
    expect(ozet.getByRole('region', { name: 'Alınmamış teslim' }).textContent).toContain('TS-000071');
  }, 40000);
});
