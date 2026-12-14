import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, getConfig, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { MalzemeIstegi, TeslimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { cihazTercihleriniSifirla } from '../../ortak/veri/cihaz-tercihi.ts';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { DEPOCU, json, sunucuKur } from './test-ortak.tsx';
import { TeslimPenceresi } from './TeslimPenceresi.tsx';

// Yüklü CI kabuğunda bu pencerenin ağ yığını (lot listesi, iki sıralı sepet isteği) 1 sn'lik varsayılanı aşabiliyor; beklemeler gerçek koşula bağlı, yalnız üst sınır geniş.
const ESKI_BEKLEME = getConfig().asyncUtilTimeout;
beforeAll(() => { configure({ asyncUtilTimeout: 8_000 }); });
afterAll(() => { configure({ asyncUtilTimeout: ESKI_BEKLEME }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); cihazTercihleriniSifirla(); try { localStorage.clear(); } catch { /* yok */ } });

const ISTEK: MalzemeIstegi = {
  id: 31, no: 'MI-ORN-0031', kaynakKimligi: 'k', malzemeId: 12, malzemeAd: 'Örnek çelik çubuk', miktar: '6.000', karsilanan: null, istasyonId: 4, istasyonAd: 'Örnek torna',
  uretimEmriId: null, aciklama: null, durum: 'acik', acilis: '2026-11-13T08:00:00Z', guncelleme: '2026-11-13T08:00:00Z', kisiAd: 'Örnek kişi', kapatanKisiAd: null, surum: 1,
  toplamaId: null, toplamaNo: null, yoldaTeslim: null,
};
const lot = (id: number, partiId: number, miktar: string, onerilen: string | null, sonKullanma: string | null = null) => ({
  bakiyeId: id, konumId: 100 + id, konumKod: `ORN-A0${String(id)}`, partiId, partiEtiketi: `ORN-L-000${String(id)}`, miktar, ilkGiris: `2026-09-1${String(id)}T08:00:00Z`, sonKullanma, onerilen,
});
const LOTLAR: TeslimLotlariCevabi = { veriYetersiz: false, yeterli: true, mevcut: '22.000', lotlar: [lot(1, 501, '4.000', '4.000'), lot(2, 502, '8.000', '2.000'), lot(3, 503, '10.000', null)] };
const LIFO: TeslimLotlariCevabi = { ...LOTLAR, lotlar: [lot(3, 503, '10.000', '6.000'), lot(2, 502, '8.000', null), lot(1, 501, '4.000', null)] };

function kur(yollar: Parameters<typeof sunucuKur>[1] = {}, kisi: Parameters<typeof sunucuKur>[0] = DEPOCU, istek: MalzemeIstegi = ISTEK) {
  const istekler = sunucuKur(kisi, {
    'GET /stok/malzemeler/12/teslim-lotlari': () => json(200, LOTLAR),
    'GET /stok/malzemeler/12/ozet': () => json(200, { ozet: { id: 12, tur: 'hammadde', kod: 'ORN-HM-0012', ad: 'Örnek çelik çubuk', onayDurumu: 'aktif', kullanilabilir: true, birim: 'boy' } }),
    ...yollar,
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const elle = vi.fn();
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><TeslimPenceresi istek={istek} kapat={() => undefined} elle={elle} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return { istekler, elle };
}
// waitFor koşulu gördüğü anda döner; o çizimin efektleri (useMutation'ın güncel işlevi alması) Scheduler'ın sıradaki turunda koşar.
// Yüklü CI'da tur gecikir; o arada tıklanan "Sepete at" boş satırlı eski işlevi koşar ("Verilecek lot seçilmedi"). Bir setImmediate
// turu beklenir: Scheduler'ın önceden kurduğu tur önce koşar.
const efektleriBekle = () => new Promise<void>((coz) => { setImmediate(coz); });
const okut = (kod: string) => { for (const key of [...kod, 'Enter']) fireEvent.keyDown(document.body, { key }); };
const teslimDugmesi = () => screen.getByRole('button', { name: /Teslim et/ });

describe('teslim penceresi (3187 a, 3191 a)', () => {
  it('oneri hazir gelir; okutulan lot onaylanir, okutulmayan elle onaylanir; iki parca tek komutla gider', async () => {
    const { istekler } = kur({
      'GET /stok/teslim-kutusu/kod-coz': () => json(200, { tur: 'malzeme', malzeme: { id: 12, kod: 'ORN-HM-0012', ad: 'Örnek çelik çubuk', birim: 'boy' }, parti: { id: 501, etiket: 'ORN-L-0001' }, yerler: [] }),
      'POST /stok/malzeme-istekleri/31/lotlarla-gonder': () => json(200, { teslim: { id: 1, no: 'TS-ORN-1' }, ekTeslimler: [{ id: 2, no: 'TS-ORN-2' }] }),
    });
    const oneri = await screen.findByRole('list', { name: 'Teslim önerisi' });
    expect(within(oneri).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Teslim önerisi · FIFO')).toBeTruthy();
    expect(teslimDugmesi().textContent).toContain('6 boy');
    okut('LOC:ORN-A01');
    expect((await screen.findByRole('alert')).textContent).toMatch(/konum etiketi/);
    okut('LOT:ORN-L-0001');
    expect(await screen.findByText(/ORN-L-0001 doğru\. Sıradaki: ORN-A02 · ORN-L-0002/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(within(oneri).getByRole('button', { name: /ORN-A02/ }));
    expect(screen.getByText('2 / 2 lot onaylı')).toBeTruthy();
    fireEvent.click(teslimDugmesi());
    expect(await screen.findByText('MI-ORN-0031 yola çıktı')).toBeTruthy();
    const gonderilen = istekler.find((i) => i.yol === '/stok/malzeme-istekleri/31/lotlarla-gonder')!.govde as { parcalar: unknown[] };
    expect(gonderilen.parcalar).toEqual([
      { konumId: 101, partiId: 501, miktar: '4.000', okutuldu: true },
      { konumId: 102, partiId: 502, miktar: '2.000', okutuldu: false },
    ]);
    expect(screen.getByText(/okutulmadı/)).toBeTruthy();
  });

  it('yanlis okutma soylenir: konum etiketi, baska malzeme; oneride olmayan lot uyarir ama alinir', async () => {
    let cozum: unknown = { tur: 'malzeme', malzeme: { id: 99, kod: 'ORN-HM-0099', ad: 'Başka malzeme', birim: 'kg' }, parti: { id: 900, etiket: 'ORN-L-0900' }, yerler: [] };
    kur({ 'GET /stok/teslim-kutusu/kod-coz': () => json(200, cozum) });
    await screen.findByRole('list', { name: 'Teslim önerisi' });
    okut('LOC:ORN-A01');
    expect((await screen.findByRole('alert')).textContent).toMatch(/konum etiketi/);
    okut('LOT:ORN-L-0900');
    expect((await screen.findByRole('alert')).textContent).toMatch(/başka malzemenin: Başka malzeme/);
    cozum = { tur: 'malzeme', malzeme: { id: 12, kod: 'ORN-HM-0012', ad: 'Örnek çelik çubuk', birim: 'boy' }, parti: { id: 503, etiket: 'ORN-L-0003' }, yerler: [] };
    okut('LOT:ORN-L-0003');
    expect(await screen.findByText(/ORN-L-0003 alındı ama öneride değil: FIFO sırasında önce ORN-L-0001/)).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Teslim önerisi' })).getAllByRole('listitem')).toHaveLength(1);
  });

  it('hizli liste butun lotlari gosterir, secim cihazda hatirlanir; sira degisince oneri yeniden kurulur', async () => {
    const { istekler } = kur({ 'GET /stok/malzemeler/12/teslim-lotlari': () => json(200, LOTLAR) });
    await screen.findByRole('list', { name: 'Teslim önerisi' });
    fireEvent.click(screen.getByRole('button', { name: 'Hızlı liste' }));
    const liste = screen.getByRole('list', { name: 'Verilebilir lotlar' });
    expect(within(liste).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Hızlı liste' }).getAttribute('aria-pressed')).toBe('true');
    cleanup();
    vi.unstubAllGlobals();
    kur({ 'GET /stok/malzemeler/12/teslim-lotlari': (/* sira lifo */) => json(200, LIFO) });
    expect(await screen.findByRole('list', { name: 'Verilebilir lotlar' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'LIFO' }));
    await waitFor(() => expect(teslimDugmesi().textContent).toContain('6 boy'));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Verilebilir lotlar' })).getAllByRole('listitem')[0]!.getAttribute('data-secili')).toBe(''));
    expect(istekler.length).toBeGreaterThan(0);
  });

  it('sepete at (3924 a): lotlar istekle ve istasyon hedefiyle sepete girer, teslim komutu gitmez', async () => {
    const { istekler } = kur({ 'POST /stok/sepet/satir-ekle': () => json(200, { satirlar: [] }) });
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Teslim önerisi' })).getAllByRole('listitem')).toHaveLength(2));
    await efektleriBekle();
    fireEvent.click(screen.getByRole('button', { name: 'Sepete at' }));
    expect(await screen.findByText('Sepetinize eklendi')).toBeTruthy();
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle')).toHaveLength(2));
    expect(istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle').map((i) => i.govde)).toEqual([
      { malzemeId: 12, miktar: '4.000', kaynakKonumId: 101, partiId: 501, hedef: { istasyonId: 4 }, istekId: 31 },
      { malzemeId: 12, miktar: '2.000', kaynakKonumId: 102, partiId: 502, hedef: { istasyonId: 4 }, istekId: 31 },
    ]);
    expect(await screen.findByText(/bu istekle ilişkilendirildi\. Sepeti şu istasyona teslim edin: .+; istasyon alınca istek kapanır/)).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('lotlarla-gonder'))).toBe(false);
  });

  it('4404 D5: lotlarla teslimde açılan kart varsayılan yazıcı olsa da basılmaz; düğme malzemeyle giden kartları Etiket Merkezi\'nde açar', async () => {
    cihazYazicisiKaydet('refakat', { yaziciId: 3, yaziciAd: 'Depo yazıcısı', sablonAnahtar: 'refakat-100x150', sablonAd: 'Refakat kartı 100x150' });
    const kart = (id: number, partiId: number) => ({ id, etiket: `ORN-UE-7-P${String(id)}`, partiId, durum: 'acik', birlestigi: null });
    const { istekler } = kur({
      'POST /stok/malzeme-istekleri/31/lotlarla-gonder': () => json(200, { teslim: { id: 1, no: 'TS-ORN-1' }, ekTeslimler: [{ id: 2, no: 'TS-ORN-2' }], acilanKartlar: [{ id: 70, etiket: 'ORN-UE-7-P70' }] }),
      'GET /stok/uretim-emirleri/7/refakat-partileri': () => json(200, { partiler: [kart(70, 501), kart(69, 502)] }),
      'POST /etiket-merkezi/sablonlar/refakat-100x150/bas': () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
    }, { ...DEPOCU, islemler: [...DEPOCU.islemler, 'sayfa.etiket-merkezi', 'etiket-merkezi.bas'] }, { ...ISTEK, uretimEmriId: 7 });
    const oneri = await screen.findByRole('list', { name: 'Teslim önerisi' });
    for (const b of within(oneri).getAllByRole('button', { name: /ORN-A0/ })) fireEvent.click(b);
    fireEvent.click(teslimDugmesi());
    expect(await screen.findByText(/Malzemeyle giden refakat kartı: ORN-UE-7-P70, ORN-UE-7-P69\./)).toBeTruthy();
    expect(screen.queryByText(/yazıcıya gönderildi/)).toBeNull();
    expect(istekler.filter((i) => i.yol === '/etiket-merkezi/sablonlar/refakat-100x150/bas')).toHaveLength(0);
    expect(screen.getByRole('button', { name: /Refakat kartını bas · 2 kart/ })).toBeTruthy();
  });

  it('3916: kartsiz lot reddinde kart donusturulur ve gonderim o lotun kartiyla yinelenir; ikinci kartsiz lot sirayla sorulur', async () => {
    const kartsiz = (partiId: number) => json(400, { kod: 'DOGRULAMA', mesaj: 'Lot etiketiyle emre teslim edilmez.', alan: 'refakatPartisiId', ayrinti: { kartsiz: { uretimEmriId: 7, partiId, malzemeId: 12 } } });
    let deneme = 0;
    let kart = 60;
    const { istekler } = kur({
      'POST /stok/malzeme-istekleri/31/lotlarla-gonder': () => { deneme += 1; return deneme === 1 ? kartsiz(501) : deneme === 2 ? kartsiz(502) : json(200, { teslim: { id: 1, no: 'TS-ORN-1' }, ekTeslimler: [{ id: 2, no: 'TS-ORN-2' }] }); },
      'POST /stok/refakat-partileri/ac': () => { kart += 1; return json(200, { refakat: { id: kart, etiket: `ORN-UE-7-P${String(kart)}` } }); },
    });
    const oneri = await screen.findByRole('list', { name: 'Teslim önerisi' });
    for (const b of within(oneri).getAllByRole('button', { name: /ORN-A0/ })) fireEvent.click(b);
    fireEvent.click(teslimDugmesi());
    expect(await screen.findByText('Lot ORN-L-0001')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Refakat kartına dönüştür' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/refakat-partileri/ac')).toHaveLength(1));
    expect(await screen.findByText('Lot ORN-L-0002 · 2. kartsız lot')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Refakat kartına dönüştür' }));
    expect(await screen.findByText('MI-ORN-0031 yola çıktı')).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/refakat-partileri/ac').map((i) => i.govde)).toEqual([{ uretimEmriId: 7, partiId: 501 }, { uretimEmriId: 7, partiId: 502 }]);
    const son = istekler.filter((i) => i.yol === '/stok/malzeme-istekleri/31/lotlarla-gonder').at(-1)!.govde as { parcalar: { partiId: number; refakatPartisiId?: number }[] };
    expect(son.parcalar.map((x) => [x.partiId, x.refakatPartisiId])).toEqual([[501, 61], [502, 62]]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('3924: emre bagli istekte sepete at kartsiz lotta karti donusturur; eklenmis lot yeniden eklenmez, kartli lot kartla eklenir', async () => {
    const kartsiz = json(400, { kod: 'DOGRULAMA', mesaj: 'Lot etiketiyle emre teslim edilmez.', alan: 'refakatPartisiId', ayrinti: { kartsiz: { uretimEmriId: 7, partiId: 502, malzemeId: 12 } } });
    let deneme = 0;
    const { istekler } = kur({
      'POST /stok/sepet/satir-ekle': () => { deneme += 1; return deneme === 2 ? kartsiz : json(200, { satirlar: [] }); },
      'POST /stok/refakat-partileri/ac': () => json(200, { refakat: { id: 61, etiket: 'ORN-UE-7-P61' } }),
    });
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Teslim önerisi' })).getAllByRole('listitem')).toHaveLength(2));
    await efektleriBekle();
    fireEvent.click(screen.getByRole('button', { name: 'Sepete at' }));
    expect(await screen.findByText('Lot ORN-L-0002')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Refakat kartına dönüştür' }));
    expect(await screen.findByText('Sepetinize eklendi')).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle').map((i) => (i.govde as { partiId: number; refakatPartisiId?: number }))
      .map((g) => [g.partiId, g.refakatPartisiId])).toEqual([[501, undefined], [502, undefined], [502, 61]]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('4475 D3: emirli istekte istasyondaki tek adim kendiliginden gider (secici yok); iki adimda liste acilir, bitmemis ilk secili', async () => {
    const adimlar = (isEmirleri: unknown[]) => () => json(200, { emir: { emirNo: 'UE-ORN-70', isEmirleri } });
    const EMIRLI = { ...ISTEK, uretimEmriId: 70 };
    const op = (id: number, opNo: number, istasyonId: number, durum: string) => ({ id, opNo, ad: `Adım ${String(opNo)}`, istasyon: { id: istasyonId, ad: istasyonId === 4 ? 'Örnek torna' : 'Örnek freze' }, durum });
    const gonderilen = async (istekler: { yol: string; govde?: unknown }[]) => {
      const oneri = await screen.findByRole('list', { name: 'Teslim önerisi' });
      for (const b of within(oneri).getAllByRole('button', { name: /ORN-A0/ })) fireEvent.click(b);
      await efektleriBekle();
      fireEvent.click(teslimDugmesi());
      await waitFor(() => expect(istekler.some((i) => i.yol.endsWith('/lotlarla-gonder'))).toBe(true));
      return istekler.find((i) => i.yol.endsWith('/lotlarla-gonder'))!.govde as { isEmriId?: number };
    };
    const yanit = { 'POST /stok/malzeme-istekleri/31/lotlarla-gonder': () => json(200, { teslim: { id: 1, no: 'TS-ORN-1' } }), 'GET /stok/uretim-emirleri/70/refakat-partileri': () => json(200, { partiler: [] }) };
    let { istekler } = kur({ ...yanit, 'GET /adimli-emirler/70': adimlar([op(701, 10, 4, 'bekliyor'), op(702, 20, 9, 'bekliyor')]) }, DEPOCU, EMIRLI);
    expect((await screen.findByText(/Adım: OP 10/)).textContent).toContain('OP 10 · Adım 10 · Örnek torna');
    expect(screen.queryByRole('group', { name: 'Hangi adıma' })).toBeNull();
    expect((await gonderilen(istekler)).isEmriId).toBe(701);
    cleanup();
    ({ istekler } = kur({ ...yanit, 'GET /adimli-emirler/70': adimlar([op(701, 10, 4, 'tamam'), op(703, 30, 4, 'bekliyor')]) }, DEPOCU, EMIRLI));
    const liste = await screen.findByRole('group', { name: 'Hangi adıma' });
    const radyo = (n: string) => within(within(liste).getByText(n).closest('label')!).getByRole('radio') as HTMLInputElement;
    expect([radyo('OP 10').checked, radyo('OP 30').checked]).toEqual([false, true]);
    fireEvent.click(radyo('OP 10'));
    expect((await gonderilen(istekler)).isEmriId).toBe(701);
  });

  it('4475 D3: emirsiz istekte adim sorulmaz, gonderimde adim yok', async () => {
    const { istekler } = kur({ 'POST /stok/malzeme-istekleri/31/lotlarla-gonder': () => json(200, { teslim: { id: 1, no: 'TS-ORN-1' } }) });
    const oneri = await screen.findByRole('list', { name: 'Teslim önerisi' });
    for (const b of within(oneri).getAllByRole('button', { name: /ORN-A0/ })) fireEvent.click(b);
    await efektleriBekle();
    fireEvent.click(teslimDugmesi());
    await waitFor(() => expect(istekler.some((i) => i.yol.endsWith('/lotlarla-gonder'))).toBe(true));
    expect(screen.queryByText(/^Adım: OP/)).toBeNull();
    expect('isEmriId' in (istekler.find((i) => i.yol.endsWith('/lotlarla-gonder'))!.govde as object)).toBe(false);
    expect(istekler.some((i) => i.yol.startsWith('/adimli-emirler'))).toBe(false);
  });

  it('serbest stok yoksa bos durum ve elle secim yolu', async () => {
    const { elle } = kur({ 'GET /stok/malzemeler/12/teslim-lotlari': () => json(200, { veriYetersiz: true, yeterli: false, mevcut: '0', lotlar: [] }) });
    expect(await screen.findByText(/verilebilir serbest stoğu yok/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Konumu elle seç' }));
    expect(elle).toHaveBeenCalled();
  });
});
