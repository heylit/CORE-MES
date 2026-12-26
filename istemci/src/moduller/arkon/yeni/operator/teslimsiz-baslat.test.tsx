import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { depoModulu } from '../veri/depo.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4697 D2: önceki adımın parçası bu istasyonda teslim alınmamışken Başlat, ayar Uyarıyla geç ya da Direkt geç ise etiket sormaz; uyarıyı
// sunucu döndürür. Paket ve kişi adları uydurmadır.

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

type Kip = 'durdur' | 'uyar' | 'direkt';
const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const TESLIMSIZ = 'Önceki adımın parçası bu istasyonda teslim alınmadan iş başladı; parça gelince teslim alın.';
const KARTSIZ_RET = 'Malzeme kartı okutulmadan iş başlamaz.';
// Aynı malzemeden birden çok lot varken başlık "Hangi lotla?" olur.
const PENCERE = /^(Malzeme kartını okut|Hangi lotla\?)$/;
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paket = (oncullu: boolean) => ({
  id: 'tmi-ie-42', no: 'UE-DENEME-42', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 20 · Freze', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 42, ...(oncullu ? { oncullu: true } : {}) },
});
const kart = (id: number, istasyondaSatirVar = true) => ({
  id, uretimEmriId: 42, etiket: `UE-DENEME-42-P${String(id)}`, lotNo: `LT-${String(id)}`, malzemeKod: null, malzemeAd: null, birim: null, verilen: '10',
  istasyondaSatirVar, sayilan: null, sinir: null,
});
type Olay = { cid: string; state?: string };
const baslatmalar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle')
  .flatMap((i) => (i.govde as { satirlar?: Olay[] }).satirlar ?? []).filter((e) => e.state === 'running');

function kur(g: { kip: () => Kip | null; kartsiz?: 'durdur' | 'gec'; oncullu?: boolean; kartlar?: () => ReturnType<typeof kart>[] | null; cevap?: (satirlar: Olay[]) => unknown }): Istek[] {
  const p = paket(g.oncullu ?? true);
  const istekler = sunucuKur(ISTASYONLU, {
    belgeler: { pkgs: [{ kimlik: p.id, surum: 1, govde: p }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] },
    kayitEkle: (tur, satirlar) => (tur === 'events' ? g.cevap?.(satirlar as unknown as Olay[]) : undefined) as never,
  });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    if (String(adres).includes('/arkon/refakat-kartlari')) {
      istekler.push({ yontem: 'GET', yol: '/arkon/refakat-kartlari', govde: null });
      const l = g.kartlar?.() ?? (g.kartlar ? null : []);
      return l === null ? new Response('{"mesaj":"Okunamadı"}', { status: 500 }) : new Response(JSON.stringify({ kartlar: l }), { status: 200 });
    }
    if (!String(adres).endsWith('/uretim-emirleri/terminal-kurallari')) return asil(adres, istek);
    const deger = g.kip();
    if (deger === null) return new Response('{}', { status: 500 });
    const satir = (anahtar: string, d: string) => ({ ayar: { anahtar, tur: 'secim', deger: d, baslik: 'B', aciklama: 'A', secenekler: [] }, guncelleyen: null, zaman: null });
    return new Response(JSON.stringify({ ayarlar: [satir('uretim-emirleri.onceki-teslim-gecisi', deger), satir('uretim-emirleri.terminal-kartsiz-baslatma', g.kartsiz ?? 'durdur')], maddeler: [], yazabilir: false }), { status: 200 });
  });
  return istekler;
}

const pencere = () => screen.queryByRole('dialog', { name: PENCERE });
// Ayar ve kart listesi okunana kadar bekler.
async function ekraniAc(istekler: Istek[]): Promise<void> {
  arkonAc('/uretim-terminali');
  expect(await screen.findByRole('heading', { name: /UE-DENEME-42/ }, { timeout: 10000 })).toBeTruthy();
  await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/refakat-kartlari')).toBe(true); }, { timeout: 10000 });
  await new Promise((r) => { setTimeout(r, 200); });
}
async function baslat(istekler: Istek[]): Promise<void> {
  if (screen.queryByRole('heading', { name: /UE-DENEME-42/ }) === null) await ekraniAc(istekler);
  const dugme = () => within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ }) as HTMLButtonElement;
  await waitFor(() => { expect(dugme().disabled).toBe(false); }, { timeout: 10000 });
  fireEvent.click(dugme());
}

describe('4697 teslim alınmamış parçayla başlatma (Üretim Terminali)', () => {
  it.each(['uyar', 'direkt'] as const)('"%s": etiket sorulmaz, başlatma kartsız ve gerekçesiz gider; uyarı yalnız sunucu döndürürse görünür', async (kip) => {
    const istekler = kur({ kip: () => kip, cevap: (s) => ({ eklenen: s.length, uyarilar: kip === 'uyar' ? s.map((x) => ({ cid: x.cid, ileti: TESLIMSIZ })) : [] }) });
    await baslat(istekler);
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
    expect(pencere()).toBeNull();
    for (const alan of ['refakatPartisiId', 'kartsizGerekce', 'kartsizIzinId']) expect(baslatmalar(istekler)[0]).not.toHaveProperty(alan);
    if (kip === 'uyar') expect((await screen.findAllByText(new RegExp(TESLIMSIZ), {}, { timeout: 10000 })).length).toBeGreaterThan(0);
    else expect(screen.queryByText(new RegExp(TESLIMSIZ))).toBeNull();
  }, 40000);

  it.each([
    ['ayar Durdur; kartsız başlatma kuralı Uyarır olsa da', { kip: (): Kip => 'durdur', kartsiz: 'gec' as const }],
    ['ayar okunamadı', { kip: (): Kip | null => null }],
    ['adımın öncülü yok (ilk adımın hammaddesi), kartsız başlatma kuralı Durdurur', { kip: (): Kip => 'direkt', oncullu: false }],
    ['istasyonda aynı malzemeden birden çok lot teslim alınmış', { kip: (): Kip => 'direkt', kartlar: () => [kart(4), kart(5)] }],
  ])('%s: pencere açılır', async (_ad, g) => {
    const istekler = kur(g);
    await baslat(istekler);
    expect(await screen.findByRole('dialog', { name: PENCERE }, { timeout: 10000 })).toBeTruthy();
    expect(baslatmalar(istekler)).toEqual([]);
  }, 40000);

  it.each([
    ['öncülü olmayan adımda kartsız başlatma kuralı Uyarır', { kip: (): Kip => 'durdur', kartsiz: 'gec' as const, oncullu: false }],
    ['kart listesi okunamadı: lotu sunucu arar', { kip: (): Kip => 'direkt', kartlar: () => null }],
  ])('4706 %s: pencere açılmaz, iş kartsız gider', async (_ad, g) => {
    const istekler = kur(g);
    await baslat(istekler);
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
    expect(pencere()).toBeNull();
    expect(baslatmalar(istekler)[0]).not.toHaveProperty('refakatPartisiId');
  }, 40000);

  it('istasyonda tek malzeme teslim alınmışsa ayar ne olursa olsun iş onun kaydıyla başlar', async () => {
    const istekler = kur({ kip: () => 'direkt', kartlar: () => [kart(4)] });
    await baslat(istekler);
    await waitFor(() => { expect(baslatmalar(istekler)[0]).toMatchObject({ refakatPartisiId: 4 }); }, { timeout: 10000 });
  }, 40000);

  // Ayarın asıl hâli: parça önceki istasyonda; sunucu kartı `istasyondaSatirVar: false` ile döndürür.
  it('kart başka istasyondaysa iş ona bağlanmadan, kartsız başlar', async () => {
    const istekler = kur({ kip: () => 'uyar', kartlar: () => [kart(4, false)] });
    await baslat(istekler);
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
    expect(baslatmalar(istekler)[0]).not.toHaveProperty('refakatPartisiId');
    expect(pencere()).toBeNull();
  }, 40000);

  it.each(['bağlantı ekran açıkken kesildi', 'terminal yerel kipte'])('4706 çevrimdışı terminal (%s): ayar geçiyorsa pencere açılmaz, iş başlar; lotu bağlantı gelince sunucu arar', async (hal) => {
    const istekler = kur({ kip: () => 'direkt' });
    await ekraniAc(istekler);
    if (hal === 'terminal yerel kipte') {
      const depo = await depoModulu();
      const durum = depo.status();
      vi.spyOn(depo, 'status').mockReturnValue({ ...durum, mode: 'local' });
    } else vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    await baslat(istekler);
    const durum = () => within(screen.getByRole('group', { name: 'İş durumu' }));
    await waitFor(() => { expect((durum().getByRole('button', { name: /Durdur/ }) as HTMLButtonElement).disabled).toBe(false); }, { timeout: 10000 });
    expect(pencere()).toBeNull();
  }, 40000);

  it('istasyondaki tek malzeme biliniyorsa liste yeniden okunamasa da iş onun kaydıyla başlar', async () => {
    let liste: ReturnType<typeof kart>[] | null = [kart(4)];
    const istekler = kur({ kip: () => 'uyar', kartlar: () => liste });
    await ekraniAc(istekler);
    liste = null;
    await baslat(istekler);
    await waitFor(() => { expect(baslatmalar(istekler)[0]).toMatchObject({ refakatPartisiId: 4 }); }, { timeout: 10000 });
  }, 40000);

  it('parça kart listesinin son okunmasından sonra teslim alındıysa Başlat listeyi yeniden okur ve iş onun kaydıyla başlar', async () => {
    let liste: ReturnType<typeof kart>[] = [];
    const istekler = kur({ kip: () => 'uyar', kartlar: () => liste });
    await ekraniAc(istekler);
    liste = [kart(4)];
    await baslat(istekler);
    await waitFor(() => { expect(baslatmalar(istekler)[0]).toMatchObject({ refakatPartisiId: 4 }); }, { timeout: 10000 });
  }, 40000);

  it('terminal açıkken ayar Durdur\'a çekilirse ilk Başlat reddedilir, sonraki Başlat etiket penceresini açar', async () => {
    let kip: Kip = 'uyar';
    const istekler = kur({ kip: () => kip, cevap: (s) => ({ eklenen: 0, reddedilen: s.map((x) => ({ cid: x.cid, ileti: KARTSIZ_RET })) }) });
    await ekraniAc(istekler);
    kip = 'durdur';
    await baslat(istekler);
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, { timeout: 10000 });
    expect((await screen.findAllByText(new RegExp(KARTSIZ_RET), {}, { timeout: 10000 })).length).toBeGreaterThan(0);
    await waitFor(() => { expect(document.querySelector('.tc-ie-buyuk')?.hasAttribute('data-kilitli')).toBe(false); }, { timeout: 5000 });
    await baslat(istekler);
    expect(await screen.findByRole('dialog', { name: PENCERE }, { timeout: 10000 })).toBeTruthy();
    expect(baslatmalar(istekler)).toHaveLength(1);
  }, 40000);
});
