import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimMatrisiCevabi, HazirlikTopluGovdesi, IzlemeEmri, IzlemeListeCevabi, StatuTopluCevabi, StatuTopluGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { OKUYUCU, ac, filtrePaneli, json, sunucuKur } from './test-ortak.tsx';

// 3604, 3738, 5655: birçok adıma birden durum ya da hazırlık yazma emir listesindedir. Adım satırdaki şeritten, emrin hepsi numaranın kutusundan seçilir.
type Emir = AdimMatrisiCevabi['emirler'][number];
type Adim = Emir['adimlar'][number];
type Madde = Adim['maddeler'][number];
const madde = (m: Madde['madde'], hal: Madde['hal'], ham: Madde['ham'] = hal, elle: Madde['elle'] = null): Madde => ({ madde: m, hal, ham, elle });
const adim = (isEmriId: number, opNo: number, sistemStatusu: Adim['sistemStatusu'], elle: Adim['elle'] = null, maddeler: Adim['maddeler'] = []): Adim =>
  ({ isEmriId, opNo, ad: opNo === 10 ? 'Kesim' : opNo === 20 ? 'Tornalama' : 'Frezeleme', durum: 'bekliyor', hedef: 40, yapilan: sistemStatusu === 'bitti' ? 40 : 0, yuzde: 0, sistemStatusu, elle, sablondanFark: 0, maddeler });
const emir = (emirId: number, adimlar: Adim[], durum: Emir['durum'] = 'basladi'): Emir =>
  ({ emirId, emirNo: `UE-${String(emirId)}`, urun: { kod: `ORN-${String(emirId)}`, ad: 'Deneme ürün' }, durum, teslim: null, adimlar });
const ELLE = { statu: 'malzeme', not: 'Gelmedi', kisiAdi: 'ORN-Kişi', zaman: '2026-11-23T08:00:00.000Z' } as const;
const ELLE_ONAY = { tur: 'hazir', gerekce: 'Program elde denendi', kisiAdi: 'ORN-Kişi', zaman: '2026-11-23T08:00:00.000Z' } as const;
const DURUMLAR = [
  emir(1, [adim(11, 10, 'bitti'), adim(12, 20, 'baslayabilir'), adim(13, 30, 'onceki', ELLE)]),
  emir(2, [adim(21, 10, 'uretimde'), adim(22, 20, 'beklemede')], 'planli'),
  emir(3, [adim(31, 20, 'beklemede'), adim(32, 30, 'beklemede')], 'planli'),
];
// CNC durduran, malzeme uyaran madde.
const HAZIRLIKLAR = [
  emir(1, [adim(11, 10, 'baslayabilir', null, [madde('cnc', 'eksik'), madde('malzeme', 'eksik')]), adim(12, 20, 'onceki', null, [madde('cnc', 'tamam'), madde('malzeme', 'muaf', 'eksik', ELLE_ONAY)])]),
  emir(2, [adim(21, 10, 'baslayabilir', null, [madde('cnc', 'eksik'), madde('malzeme', 'gerekmez')]), adim(22, 20, 'onceki', null, [madde('cnc', 'eksik'), madde('malzeme', 'eksik')])]),
];
const satir = (e: Emir): IzlemeEmri => ({
  id: e.emirId, emirNo: e.emirNo, parcaNo: e.urun.kod, parcaAd: e.urun.ad, adet: 40, durum: e.durum, istasyon: null, acan: { id: 7, ad: 'ORN-Planlama' }, acilma: '2026-11-20T08:00:00+00:00',
  baslama: null, bitis: null, iptal: null, saglamAdet: null,
});
const YAZAR = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.adim-durumu-yaz' as const] };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Yanit = (g: StatuTopluGovdesi | HazirlikTopluGovdesi) => StatuTopluCevabi;
const TAMAM: Yanit = (g) => ({ kalemler: g.kalemler.map((k) => ({
  emirId: k.emirId, isEmriId: k.isEmriId, sonuc: ('statu' in k ? k.statu === null : k.islem === 'kaldir') ? 'kaldirildi' as const : 'yazildi' as const, neden: null,
})) });
async function kur(veri: Emir[] = DURUMLAR, yanit: Yanit = TAMAM, adres = '/uretim-emirleri', toplu = true) {
  const yaz = (g: unknown) => json(200, yanit(g as StatuTopluGovdesi | HazirlikTopluGovdesi));
  const istekler = sunucuKur(YAZAR, {
    'GET /uretim-emirleri': () => json(200, { emirler: veri.map(satir) } satisfies IzlemeListeCevabi),
    'GET /adimli-emirler/adim-matrisi': () => json(200, { yazabilir: true, emirler: veri } satisfies AdimMatrisiCevabi),
    'POST /adimli-emirler/statu-toplu': yaz, 'POST /adimli-emirler/hazirlik-toplu': yaz,
  });
  ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], adres);
  await adimi(1, 20);
  if (toplu) fireEvent.click(screen.getByRole('button', { name: 'Toplu seç' }));
  return istekler;
}
const adimi = (emirId: number, op: number) => screen.findByRole('button', { name: new RegExp(`^UE-${String(emirId)}, OP ${String(op)} `) });
const adimaBas = async (emirId: number, op: number, olay: object = {}) => { fireEvent.click(await adimi(emirId, op), olay); };
const emriSec = (emirId: number) => { fireEvent.click(screen.getByRole('checkbox', { name: `UE-${String(emirId)}: bütün adımlarını seç` })); };
const bas = (ad: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const yaz = (etiket: string, value: string) => { fireEvent.change(screen.getByLabelText(etiket), { target: { value } }); };
const onay = () => screen.findByRole('region', { name: 'Yazma onayı' });
const posts = (istekler: Awaited<ReturnType<typeof kur>>) => istekler.filter((i) => i.yontem === 'POST');
const kimlikler = (istekler: Awaited<ReturnType<typeof kur>>) => posts(istekler).map((i) => i.kimlik);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('Listeden toplu durum yazma (3604, 5655)', () => {
  it('adım seçilir, yazmadan önce sayım gösterilir, onayla yazılır; kalan şeritte Geri al yeni komutla eski hâle döner', async () => {
    const istekler = await kur();
    await adimaBas(1, 20);
    expect(screen.getByText('1 adım seçili')).toBeTruthy();
    expect((await adimi(1, 20)).getAttribute('aria-pressed')).toBe('true');
    yaz('Elle durum', 'cizim');
    yaz('Not', 'Revizyon bekleniyor');
    bas('1 adıma yaz');
    expect(within(await onay()).getByText('1 seçili: 1 yazılır')).toBeTruthy();
    expect(posts(istekler)).toHaveLength(0);
    fireEvent.click(within(await onay()).getByRole('button', { name: '1 adıma yaz' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect(posts(istekler)[0]).toMatchObject({ yol: '/adimli-emirler/statu-toplu', govde: {
      kalemler: [{ emirId: 1, isEmriId: 12, statu: 'cizim', not: 'Revizyon bekleniyor', sistemStatusu: 'baslayabilir' }], calisanOnay: false,
    } });
    expect((await screen.findByText('Son yazım: 1 adım yazıldı.')).closest('[role="status"]')).toBeTruthy();
    bas('Geri al');
    await waitFor(() => { expect(posts(istekler)).toHaveLength(2); });
    expect(posts(istekler)[1]?.govde).toEqual({ kalemler: [{ emirId: 1, isEmriId: 12, statu: null, not: null, sistemStatusu: 'baslayabilir' }], calisanOnay: true });
    expect(kimlikler(istekler).every((k) => UUID.test(k ?? ''))).toBe(true);
    expect(new Set(kimlikler(istekler)).size).toBe(2);
    expect(await screen.findByText('Son yazım geri alındı.')).toBeTruthy();
  });

  it('emrin kutusu bütün adımlarını seçer; beklemedeki emir, biten ve çalışan adım atlanır, nedeni sayımda yazar; Vazgeç seçimi bırakmaz', async () => {
    const istekler = await kur();
    for (const e of [1, 2, 3]) emriSec(e);
    expect(screen.getByText('7 adım seçili')).toBeTruthy();
    yaz('Elle durum', 'talep');
    bas('7 adıma yaz');
    const o = await onay();
    expect(within(o).getByText('7 seçili: 2 yazılır, 5 atlanır (3 emir beklemede, 1 adım bitti, 1 adım şu an çalışıyor)')).toBeTruthy();
    expect(within(o).getByRole('list', { name: 'Atlanacak adımlar' })).toBeTruthy();
    fireEvent.click(within(o).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByText('7 adım seçili')).toBeTruthy();
    await adimaBas(1, 10);
    expect((screen.getByRole('checkbox', { name: 'UE-1: bütün adımlarını seç' }) as HTMLInputElement).indeterminate, 'bir adımı seçili değil').toBe(true);
    expect(posts(istekler)).toHaveLength(0);
  });

  it('Shift aynı emirde aradaki adımları da seçer; "Operasyonu seç" o OP\'yi bütün emirlerde seçer; Bitti seçimi bırakır', async () => {
    await kur();
    await adimaBas(1, 10);
    await adimaBas(1, 30, { shiftKey: true });
    expect(screen.getByText('3 adım seçili')).toBeTruthy();
    bas('Seçimi temizle');
    yaz('Operasyonu seç', '20');
    expect(screen.getByText('3 adım seçili')).toBeTruthy();
    bas('Bitti');
    expect(screen.queryByRole('region', { name: 'Toplu durum yazma' })).toBeNull();
    bas('Toplu seç');
    expect(screen.getByText('0 adım seçili')).toBeTruthy();
  });

  it('"Tümünü seç" yalnız süzgece uyan adımları alır; süzgeçten düşen seçim yazılmaz', async () => {
    const istekler = await kur();
    emriSec(2);
    fireEvent.click(within(filtrePaneli()).getByRole('checkbox', { name: 'Elle durumu olan adım' }));
    expect(screen.queryByText('UE-2')).toBeNull();
    expect(screen.getByText('0 adım seçili')).toBeTruthy();
    bas('Tümünü seç (1)');
    bas('Otomatiğe dön');
    fireEvent.click(within(await onay()).getByRole('button', { name: '1 adımı otomatiğe döndür' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect(posts(istekler)[0]?.govde).toEqual({ kalemler: [{ emirId: 1, isEmriId: 13, statu: null, not: null, sistemStatusu: 'onceki' }], calisanOnay: false });
  });

  it('aramayla listeden düşen satırın adımı seçili kalmaz, "Tümünü seç" ve "Operasyonu seç" onu almaz', async () => {
    const istekler = await kur();
    emriSec(2);
    expect(screen.getByText('2 adım seçili')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Emirlerde ara' }), { target: { value: 'UE-1' } });
    await waitFor(() => { expect(screen.queryByText('UE-2')).toBeNull(); });
    expect(screen.getByText('0 adım seçili')).toBeTruthy();
    yaz('Operasyonu seç', '20');
    expect(screen.getByText('1 adım seçili')).toBeTruthy();
    bas('Seçimi temizle');
    bas('Tümünü seç (3)');
    yaz('Elle durum', 'talep');
    bas('3 adıma yaz');
    fireEvent.click(within(await onay()).getByRole('button', { name: /adıma yaz$/ }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect((posts(istekler)[0]?.govde as StatuTopluGovdesi).kalemler.every((k) => k.emirId === 1)).toBe(true);
  });

  it('biten emrin adımı hiçbir yoldan seçilmez: kutusu, adımı, "Tümünü seç" ve "Operasyonu seç"', async () => {
    await kur([emir(1, [adim(11, 10, 'bitti'), adim(12, 20, 'baslayabilir')]), emir(2, [adim(21, 10, 'baslayabilir'), adim(22, 20, 'onceki')], 'bitti')]);
    expect((screen.getByRole('checkbox', { name: 'UE-2: bütün adımlarını seç' }) as HTMLInputElement).disabled).toBe(true);
    emriSec(2);
    await adimaBas(2, 20);
    expect(screen.getByText('0 adım seçili')).toBeTruthy();
    yaz('Operasyonu seç', '20');
    expect(screen.getByText('1 adım seçili')).toBeTruthy();
    bas('Seçimi temizle');
    bas('Tümünü seç (2)');
    expect(screen.getByText('2 adım seçili')).toBeTruthy();
    expect((await adimi(2, 10)).getAttribute('aria-pressed')).toBe('false');
  });

  it('elle durumu olmayan adım Otomatiğe dön sayımında atlanır', async () => {
    await kur();
    emriSec(1);
    bas('Otomatiğe dön');
    expect(within(await onay()).getByText('3 seçili: 1 yazılır, 2 atlanır (2 elle statü yok)')).toBeTruthy();
  });

  it('50 adımdan çok yazımda ek onay istenir; çizilmeyen sayfadaki emir de seçilir', async () => {
    const istekler = await kur(Array.from({ length: 60 }, (_, i) => emir(i + 1, [adim(1000 + i, 20, 'baslayabilir')])));
    bas('Tümünü seç (60)');
    yaz('Elle durum', 'siparis');
    bas('60 adıma yaz');
    const dugme = within(await onay()).getByRole('button', { name: '60 adıma yaz' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    fireEvent.click(within(await onay()).getByLabelText(/bu 50 adımdan çok/));
    fireEvent.click(dugme);
    await waitFor(() => { expect(posts(istekler).flatMap((i) => (i.govde as StatuTopluGovdesi).kalemler)).toHaveLength(60); });
  });

  it('durumu bu arada değişen adım seçili kalır, nedeni yazar; Yeniden dene onaya döner, kendiliğinden yazmaz', async () => {
    const istekler = await kur(DURUMLAR, (g) => ({ kalemler: g.kalemler.map((k) => ({ emirId: k.emirId, isEmriId: k.isEmriId, sonuc: 'eski' as const, neden: 'Adımın durumu bu arada değişti.' })) }));
    await adimaBas(1, 20);
    yaz('Elle durum', 'makine');
    bas('1 adıma yaz');
    fireEvent.click(within(await onay()).getByRole('button', { name: '1 adıma yaz' }));
    expect(within(await screen.findByRole('list', { name: 'Yazılamayan adımlar' })).getByText('UE-1 OP 20: Adımın durumu bu arada değişti.')).toBeTruthy();
    expect(screen.getByText('1 adım seçili')).toBeTruthy();
    bas('Yeniden dene');
    expect(await onay()).toBeTruthy();
    expect(posts(istekler)).toHaveLength(1);
  });

  it('toplu yazma kapalıyken adıma basmak penceresini açar; açıkken satıra basmak emri açmaz, seçer', async () => {
    await kur(DURUMLAR, TAMAM, '/uretim-emirleri', false);
    await adimaBas(1, 20);
    expect(await screen.findByRole('dialog', { name: /^UE-1 · OP 20 Tornalama/ })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' })[0]!);
    bas('Toplu seç');
    fireEvent.click(screen.getAllByText('Deneme ürün')[0]!);
    expect(screen.queryByText('Başka sayfa')).toBeNull();
    expect(screen.getByText('3 adım seçili')).toBeTruthy();
  });
});

describe('Listeden hazırlık maddesi yazma (3738, 5655)', () => {
  const maddeKur = async (m: string, yanit?: Yanit) => { const i = await kur(HAZIRLIKLAR, yanit); yaz('Ne yazılacak', m); return i; };

  it('madde seçilince şerit o maddenin hâlini gösterir; uyaran maddede tek dokunuş hemen yazar, Geri al elle değeri kaldırır', async () => {
    const istekler = await maddeKur('malzeme');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent).filter((h) => h !== '').at(3), 'dokunulacak sütun malzemenin yanındadır').toMatch(/^Hazırlık/);
    expect((await adimi(1, 10)).getAttribute('aria-label')).toBe('UE-1, OP 10 Kesim: Malzeme (girdi stoğu) Uyarı');
    expect((await adimi(1, 20)).getAttribute('aria-label')).toBe('UE-1, OP 20 Tornalama: Malzeme (girdi stoğu) Hazır, elle yazıldı');
    await adimaBas(2, 10);
    expect(posts(istekler), 'gerekmeyen maddeye dokunuş yazmaz').toHaveLength(0);
    await adimaBas(1, 10);
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect(posts(istekler)[0]).toMatchObject({ yol: '/adimli-emirler/hazirlik-toplu', govde: { madde: 'malzeme', kalemler: [{ emirId: 1, isEmriId: 11, islem: 'onayla', gerekce: null, sistemHali: 'eksik' }] } });
    expect(await screen.findByText('Son yazım (Malzeme (girdi stoğu)): 1 adım yazıldı.')).toBeTruthy();
    bas('Geri al');
    await waitFor(() => { expect(posts(istekler)).toHaveLength(2); });
    expect(posts(istekler)[1]?.govde).toEqual({ madde: 'malzeme', kalemler: [{ emirId: 1, isEmriId: 11, islem: 'kaldir', gerekce: null, sistemHali: 'eksik' }] });
    expect(kimlikler(istekler)[1]).not.toBe(kimlikler(istekler)[0]);
  });

  it('hazır adıma dokunmak elle onayı kaldırır, çünkü otomatik hâl eksiktir', async () => {
    const istekler = await maddeKur('malzeme');
    await adimaBas(1, 20);
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect((posts(istekler)[0]?.govde as HazirlikTopluGovdesi).kalemler).toEqual([{ emirId: 1, isEmriId: 12, islem: 'kaldir', gerekce: null, sistemHali: 'muaf' }]);
  });

  it('durduran maddede tek dokunuş önce en az 5 karakter gerekçe ister', async () => {
    const istekler = await maddeKur('cnc');
    await adimaBas(2, 10);
    const o = await onay();
    const dugme = within(o).getByRole('button', { name: '1 adımı onayla' }) as HTMLButtonElement;
    for (const [metin, kapali] of [['', true], ['dört', true], ['Program elde denendi', false]] as const) {
      fireEvent.change(within(o).getByLabelText('Gerekçe'), { target: { value: metin } });
      expect(dugme.disabled, metin).toBe(kapali);
    }
    expect(posts(istekler)).toHaveLength(0);
    fireEvent.click(dugme);
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect(posts(istekler)[0]?.govde).toEqual({ madde: 'cnc', kalemler: [{ emirId: 2, isEmriId: 21, islem: 'onayla', gerekce: 'Program elde denendi', sistemHali: 'eksik' }] });
  });

  it('toplu onayda hazır olan atlanır, tek gerekçe herkese gider; geri alma hepsini kaldırır', async () => {
    const istekler = await maddeKur('cnc');
    bas('Tümünü seç (4)');
    bas('Onayla');
    const o = await onay();
    expect(within(o).getByText('4 seçili: 3 yazılır, 1 atlanır (1 zaten hazır)')).toBeTruthy();
    fireEvent.change(within(o).getByLabelText('Gerekçe'), { target: { value: 'Revizyon sorgusu bekliyor' } });
    fireEvent.click(within(o).getByRole('button', { name: '3 adımı onayla' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    const kalemler = (i: number) => (posts(istekler)[i]?.govde as HazirlikTopluGovdesi).kalemler.map((k) => [k.isEmriId, k.islem, k.gerekce]);
    expect(kalemler(0)).toEqual([11, 21, 22].map((x) => [x, 'onayla', 'Revizyon sorgusu bekliyor']));
    await screen.findByText('Son yazım (NC program): 3 adım yazıldı.');
    bas('Geri al');
    await waitFor(() => { expect(posts(istekler)).toHaveLength(2); });
    expect(kalemler(1)).toEqual([11, 21, 22].map((x) => [x, 'kaldir', null]));
  });

  it('"Hepsini onayla" görünen eksikleri seçip onaya sunar; bayat kalem seçili kalır, Yeniden dene onaya döner', async () => {
    await maddeKur('malzeme', (g) => ({ kalemler: g.kalemler.map((k, i) => ({ emirId: k.emirId, isEmriId: k.isEmriId, ...(i === 0 ? { sonuc: 'eski' as const, neden: 'Maddenin hâli değişti.' } : { sonuc: 'yazildi' as const, neden: null }) })) }));
    bas('Hepsini onayla…');
    const o = await onay();
    expect(within(o).getByText('2 seçili: 2 yazılır')).toBeTruthy();
    expect(within(o).queryByLabelText('Gerekçe'), 'uyaran maddede gerekçe istenmez').toBeNull();
    fireEvent.click(within(o).getByRole('button', { name: '2 adımı onayla' }));
    expect(await screen.findByText('Son yazım (Malzeme (girdi stoğu)): 1 adım yazıldı, 1 durum değişti (yeniden deneyin).')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Yazılamayan adımlar' })).getByText('UE-1 OP 10: Maddenin hâli değişti.')).toBeTruthy();
    bas('Yeniden dene');
    expect(within(await onay()).getByText('1 seçili: 1 yazılır')).toBeTruthy();
  });

  it('Shift ile dokunuş seçer, yazmaz; "Elle değeri geri al" yalnız elle değeri olanı sayar', async () => {
    const istekler = await maddeKur('malzeme');
    await adimaBas(1, 10, { shiftKey: true });
    await adimaBas(1, 20, { shiftKey: true });
    expect(posts(istekler)).toHaveLength(0);
    bas('Elle değeri geri al');
    expect(within(await onay()).getByText('2 seçili: 1 yazılır, 1 atlanır (1 elle değer yok)')).toBeTruthy();
  });
});
