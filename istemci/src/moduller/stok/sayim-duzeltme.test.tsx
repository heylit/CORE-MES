import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { GOZ_DEGISTI_NEDENI } from '#paylasilan/sayim-yigini.ts';
import type {
  KonumAyrintiCevabi, KonumlarCevabi, SayimFarki, SayimFarklariCevabi, SifirlamaAdaylariCevabi, SifirlamaSatiri, SonDuzeltmelerCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type * as CsvModulu from '../../ortak/veri/csv.ts';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';

const csvIndirSahte = vi.hoisted(() => vi.fn());
vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<typeof CsvModulu>(), csvIndir: csvIndirSahte }));

// Sayım ve düzeltme sayfası (3417 a).
const ONAYCI: Kullanici = { id: 7, ad: 'Deneme Müdür', islemler: ['sayfa.stok', 'stok.sayim', 'stok.sayim-onayla'] };
const YALNIZ_ONAYCI: Kullanici = { id: 8, ad: 'Deneme Onaycı', islemler: ['sayfa.stok', 'stok.sayim-onayla'] };
const KONUM: KonumAyrintiCevabi = {
  konum: { id: 41, kod: 'A-01-1', tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 3 },
  raf: null, haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90,
  bakiyeler: [{
    id: 501, malzemeId: 921, malzemeAd: 'Deneme flanş', konumId: 41, konumKod: 'A-01-1', partiId: 77, partiEtiketi: 'LOT-DENEME-77', miktar: '10.000',
    ilkGiris: '2026-10-28T09:00:00+03:00', ambalaj: null, statuId: null, kaliteDurumu: 'serbest',
  }, {
    id: 502, malzemeId: 922, malzemeAd: 'Deneme statülü mil', konumId: 41, konumKod: 'A-01-1', partiId: 78, partiEtiketi: 'LOT-DENEME-78', miktar: '2.000',
    ilkGiris: '2026-10-28T09:00:00+03:00', ambalaj: null, statuId: 3, kaliteDurumu: 'serbest',
  }, {
    id: 503, malzemeId: 923, malzemeAd: 'Deneme karantina burç', konumId: 41, konumKod: 'A-01-1', partiId: 79, partiEtiketi: 'LOT-DENEME-79', miktar: '1.000',
    ilkGiris: '2026-10-28T09:00:00+03:00', ambalaj: null, statuId: null, kaliteDurumu: 'karar_bekliyor',
  }],
};
const KONUMLAR: KonumlarCevabi = { satirlar: [{ ...KONUM.konum, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0 }], toplam: 1, sayfa: 1, sayfaBoyu: 200 };
const OZET = { ozet: { id: 930, tur: 'sarf', kod: 'ORN-SF-0930', ad: 'Örnek eldiven', onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } };
const satir = (o: Partial<SifirlamaSatiri>): SifirlamaSatiri => ({
  konumId: 41, konumKod: 'A-01-1', depoKod: 'ANA', partiId: 77, partiEtiketi: 'LOT-DENEME-77', miktar: '10.000', statuId: null, kaliteDurumu: 'serbest', engel: null, ...o,
});
const ADAYLAR: SifirlamaAdaylariCevabi = {
  malzemeId: 921, malzemeAd: 'Deneme flanş', kod: 'ORN-HM-0921', birim: 'adet', rezerveler: [], ayirmaIstekleri: [],
  satirlar: [satir({}), satir({ konumId: 42, konumKod: 'B-02-1', partiId: null, partiEtiketi: null, miktar: '4.000' }), satir({ konumId: 43, konumKod: 'C-01-1', statuId: 3, engel: 'statude', miktar: '2.000' })],
};
const fark = (o: Partial<SayimFarki>): SayimFarki => ({
  id: 9, konumId: 41, konumKod: 'A-01-1', depoId: 1, malzemeId: 921, malzemeAd: 'Deneme flanş', partiId: 77, partiEtiketi: 'LOT-DENEME-77', sistemMiktar: '10.000',
  sayilanMiktar: '0.000', fark: '-10', guncelMiktar: '10.000', sayanKisiId: 5, sayanAd: 'Deneme Depocu', sayimZamani: '2026-11-18T09:00:00+03:00', durum: 'bekliyor',
  kararAd: null, kararZamani: null, kararNotu: null, hareketId: null, surum: 1, kaynak: 'sifirlama', neden: 'kayip', aciklama: 'ORN açıklama', dortGozsuz: false, acikEmirNo: null, baskaDurumda: false,
  statuId: null, kaliteDurumu: 'serbest', yalnizRet: false, ayiranlar: [], notlar: [], ...o,
});
const FARKLAR: SayimFarklariCevabi = {
  dortGoz: true,
  farklar: [fark({}), fark({ id: 10, sayanKisiId: 7, sayanAd: 'Deneme Müdür', kaynak: 'sayim', neden: null, aciklama: null, sayilanMiktar: '7.000', fark: '-3' }), fark({ id: 11, malzemeAd: 'Deneme mil' })],
  esikler: [{ depoId: 1, depoKod: 'ANA', depoAd: 'Ana depo', esikYuzde: '0.00', surum: 4 }],
};
const SON: SonDuzeltmelerCevabi = {
  kesildi: false,
  satirlar: [{
    hareketId: 70, fisNo: 'SE-000012', zaman: '2026-11-18T10:00:00+03:00', konumId: 41, konumKod: 'A-01-1', malzemeId: 921, malzemeAd: 'Deneme flanş', partiEtiketi: 'LOT-DENEME-77',
    fark: '-10', kaynak: 'sifirlama', neden: 'kayip', sayanAd: 'Deneme Depocu', onaylayanAd: 'Deneme Müdür', geriAlindi: false, dortGozsuz: false, statuId: null, kaliteDurumu: 'serbest',
  }],
};
const sekmeAdlari = () => within(screen.getByRole('tablist', { name: 'Sayım ve düzeltme' })).getAllByRole('tab').map((t) => t.textContent?.trim());

describe('Sayım ve düzeltme sayfası (3417 a)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('sekmeler yetkiye göre: sayan dört sekmeyi, yalnız onaylayan onay ve son düzeltmeleri görür; eski adres onay sekmesine gider', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/konumlar': () => json(200, KONUMLAR) });
    ac('/stok/sayim-duzeltme');
    await screen.findByRole('tab', { name: /Göz say/ });
    expect(sekmeAdlari()).toEqual(['Göz say', 'Kartı sıfırla', 'Onay bekleyen', 'Son düzeltmeler']);
    cleanup();
    sunucuKur(YALNIZ_ONAYCI, { 'GET /stok/sayim-farklari': () => json(200, FARKLAR) });
    ac('/stok/sayim-duzeltme?sekme=say');
    await screen.findByRole('table', { name: 'Onay bekleyen sayım farkları' });
    expect(sekmeAdlari()).toEqual(['Onay bekleyen', 'Son düzeltmeler']);
    cleanup();
    sunucuKur(ONAYCI, { 'GET /stok/sayim-farklari': () => json(200, FARKLAR) });
    ac('/stok/sayim-onaylari');
    await screen.findByRole('table', { name: 'Onay bekleyen sayım farkları' });
    expect(screen.getByRole('tab', { name: /Onay bekleyen/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('göz say kör kalır; sistemde olmayan malzeme "Kayıt yok" satırıyla eklenir ve sayım gövdesine partisiz girer', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, KONUMLAR),
      'GET /stok/konumlar/41': () => json(200, KONUM),
      'GET /stok/malzemeler/930/ozet': () => json(200, OZET),
      'POST /stok/sayim': () => json(200, { hareketIdler: [], farkSayisi: 1, onayaGiden: 1 }),
    });
    ac('/stok/sayim-duzeltme?sekme=say');
    await screen.findByRole('option', { name: /A-01-1/ });
    fireEvent.change(screen.getByLabelText('Göz'), { target: { value: '41' } });
    const tablo = await screen.findByRole('table', { name: 'Sayılacak satırlar' });
    expect(within(tablo).queryByText('10')).toBeNull();
    expect(within(tablo).queryByText('Sistemde')).toBeNull();
    // 4997: işlem görmüş ve kalite kararı bekleyen satır da sayılır, durumu rozetle yazar; miktarı yazmaz.
    expect(within(tablo).getByLabelText('Sayılan Deneme flanş LOT-DENEME-77')).toBeTruthy();
    expect(within(tablo).getByLabelText(/^Sayılan Deneme statülü mil LOT-DENEME-78 ./)).toBeTruthy();
    expect(within(tablo).getByText('Karar bekliyor')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Sistemde olmayan malzeme ekle'), { target: { value: '930' } });
    const ekle = screen.getByRole('button', { name: /Sayıma ekle/ });
    await waitFor(() => expect((ekle as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(ekle);
    expect(await within(tablo).findByText('Kayıt yok')).toBeTruthy();
    fireEvent.change(within(tablo).getByLabelText('Sayılan Deneme flanş LOT-DENEME-77'), { target: { value: '9' } });
    fireEvent.change(within(tablo).getByLabelText('Sayılan Örnek eldiven'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /Sayımı kaydet/ }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/sayim')?.govde).toEqual({
      konumId: 41, okunanHareketId: 90, satirlar: [{ malzemeId: 921, partiId: 77, sayilanMiktar: '9' }, { malzemeId: 930, partiId: null, sayilanMiktar: '3' }],
    }));
  });

  // Seçim listesi ilk 200 gözü getirir; bağlantıyla gelinen göz bunun dışında olabilir.
  it('bağlantıyla gelinen göz seçim listesinin dışındaysa da kutuda adıyla görünür (kart 5290)', async () => {
    const baska = { ...KONUMLAR.satirlar[0]!, id: 99, kod: 'Z-09-9' };
    sunucuKur(DEPOCU, { 'GET /stok/konumlar': () => json(200, { ...KONUMLAR, satirlar: [baska] }), 'GET /stok/konumlar/41': () => json(200, KONUM) });
    ac('/stok/sayim-duzeltme?sekme=say&goz=41');
    await screen.findByRole('table', { name: 'Sayılacak satırlar' });
    await screen.findByRole('option', { name: /Z-09-9/ });
    const goz = screen.getByLabelText<HTMLSelectElement>('Göz');
    expect([goz.value, goz.selectedOptions[0]?.textContent]).toEqual(['41', 'A-01-1']);
    cleanup();
    sunucuKur(DEPOCU, { 'GET /stok/konumlar': () => json(200, KONUMLAR), 'GET /stok/konumlar/41': () => json(200, KONUM) });
    ac('/stok/sayim-duzeltme?sekme=say&goz=41');
    await screen.findByRole('table', { name: 'Sayılacak satırlar' });
    expect(screen.getAllByRole('option', { name: /A-01-1/ })).toHaveLength(1);
  });

  it('4997: göz değiştiyse yeniden açma düğmesi basılınca, Vazgeç\'te ve başka göz seçilince kalkar', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { ...KONUMLAR, satirlar: [...KONUMLAR.satirlar, { ...KONUMLAR.satirlar[0]!, id: 42, kod: 'B-02-1' }] }),
      'GET /stok/konumlar/41': () => json(200, KONUM), 'GET /stok/konumlar/42': () => json(200, { ...KONUM, konum: { ...KONUM.konum, id: 42 } }),
      'POST /stok/sayim': () => json(409, { kod: 'CAKISMA', mesaj: 'Deneme değişti', ayrinti: { neden: GOZ_DEGISTI_NEDENI } }),
    });
    ac('/stok/sayim-duzeltme?sekme=say');
    await screen.findByRole('option', { name: /A-01-1/ });
    fireEvent.change(screen.getByLabelText('Göz'), { target: { value: '41' } });
    const birak: (() => void)[] = [
      () => fireEvent.click(screen.getByRole('button', { name: 'Gözü yeniden aç' })),
      () => fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' })),
      () => fireEvent.change(screen.getByLabelText('Göz'), { target: { value: '42' } }),
    ];
    for (const b of birak) {
      fireEvent.change(await screen.findByLabelText('Sayılan Deneme flanş LOT-DENEME-77'), { target: { value: '9' } });
      fireEvent.click(screen.getByRole('button', { name: /Sayımı kaydet/ }));
      await screen.findByRole('button', { name: 'Gözü yeniden aç' });
      b();
      expect((await screen.findByLabelText<HTMLInputElement>('Sayılan Deneme flanş LOT-DENEME-77')).value).toBe('');
      expect(screen.queryByRole('button', { name: 'Gözü yeniden aç' })).toBeNull();
    }
  });

  it('kendiliğinden açılan tek göz, sayılmaya başlanınca malzeme başka göze taşınsa da değişmez (kart 5290)', async () => {
    const yer = { id: 1, malzemeId: 921, malzemeAd: 'Deneme flanş', konumId: 41, konumKod: 'A-01-1', konumAd: null };
    let yerler = [yer];
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, KONUMLAR), 'GET /stok/konumlar/41': () => json(200, KONUM),
      'GET /stok/konumlar/42': () => json(200, { ...KONUM, konum: { ...KONUM.konum, id: 42, kod: 'B-02-1' } }),
      'GET /stok/konum-malzemeleri': () => json(200, { satirlar: yerler, toplam: yerler.length, sayfa: 1, sayfaBoyu: 200 }),
      'GET /stok/malzemeler/921/ozet': () => json(200, { ozet: { ...OZET.ozet, id: 921, ad: 'Deneme flanş' } }),
      'POST /stok/sayim': () => json(200, { onayaGiden: 0 }),
    });
    ac('/stok/sayim-duzeltme?sekme=say&malzeme=921');
    fireEvent.change(await screen.findByLabelText('Sayılan Deneme flanş LOT-DENEME-77'), { target: { value: '9' } });
    yerler = [{ ...yer, id: 2, konumId: 42, konumKod: 'B-02-1' }];
    const okunan = () => istekler.filter((i) => i.yol.startsWith('/stok/konum-malzemeleri')).length;
    const once = okunan();
    act(() => { window.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(okunan()).toBeGreaterThan(once));
    await screen.findByRole('option', { name: /B-02-1/ });
    const gorunenGoz = () => screen.getByLabelText<HTMLSelectElement>('Göz').selectedOptions[0]?.textContent;
    expect(gorunenGoz()).toContain('A-01-1');
    fireEvent.click(await screen.findByRole('button', { name: /Sayımı kaydet/ }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/sayim')?.govde).toMatchObject({ konumId: 41 }));
    // Kayıttan sonra da ekranda hangi göz yazıyorsa sonraki sayım ona gider.
    const kutu = await screen.findByLabelText<HTMLInputElement>('Sayılan Deneme flanş LOT-DENEME-77');
    await waitFor(() => expect(kutu.value).toBe(''));
    fireEvent.change(kutu, { target: { value: '4' } });
    const yazan = gorunenGoz();
    fireEvent.click(screen.getByRole('button', { name: /Sayımı kaydet/ }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST' && i.yol === '/stok/sayim')).toHaveLength(2));
    const ikinci = istekler.filter((i) => i.yontem === 'POST' && i.yol === '/stok/sayim')[1]!.govde as { konumId: number };
    expect(yazan).toContain(ikinci.konumId === 41 ? 'A-01-1' : 'B-02-1');
  });

  it('kendiliğinden açılan göze yalnız kayıtsız malzeme eklenmişken de göz değişmez (kart 5290)', async () => {
    const yer = { id: 1, malzemeId: 921, malzemeAd: 'Deneme flanş', konumId: 41, konumKod: 'A-01-1', konumAd: null };
    let yerler = [yer];
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, KONUMLAR), 'GET /stok/konumlar/41': () => json(200, KONUM),
      'GET /stok/konumlar/42': () => json(200, { ...KONUM, konum: { ...KONUM.konum, id: 42, kod: 'B-02-1' } }),
      'GET /stok/konum-malzemeleri': () => json(200, { satirlar: yerler, toplam: yerler.length, sayfa: 1, sayfaBoyu: 200 }),
      'GET /stok/malzemeler/921/ozet': () => json(200, { ozet: { ...OZET.ozet, id: 921, ad: 'Deneme flanş' } }),
      'GET /stok/malzemeler/930/ozet': () => json(200, OZET), 'POST /stok/sayim': () => json(200, { onayaGiden: 0 }),
    });
    ac('/stok/sayim-duzeltme?sekme=say&malzeme=921');
    fireEvent.change(await screen.findByLabelText('Sistemde olmayan malzeme ekle'), { target: { value: '930' } });
    const ekle = screen.getByRole<HTMLButtonElement>('button', { name: /Sayıma ekle/ });
    await waitFor(() => expect(ekle.disabled).toBe(false));
    fireEvent.click(ekle);
    await screen.findByText('Kayıt yok');
    yerler = [{ ...yer, id: 2, konumId: 42, konumKod: 'B-02-1' }];
    act(() => { window.dispatchEvent(new Event('visibilitychange')); });
    await screen.findByRole('option', { name: /B-02-1/ });
    fireEvent.change(await screen.findByLabelText('Sayılan Örnek eldiven'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /Sayımı kaydet/ }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/sayim')?.govde).toMatchObject({ konumId: 41 }));
  });

  it('4997: malzeme bağlantısı yalnız malzemenin durduğu gözleri gösterir; tek gözse açar, hiç yoksa söyler', async () => {
    const yer = { id: 1, malzemeId: 921, malzemeAd: 'Deneme flanş', konumId: 41, konumKod: 'A-01-1', konumAd: null };
    let yerler = [yer];
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, { ...KONUMLAR, satirlar: [...KONUMLAR.satirlar, { ...KONUMLAR.satirlar[0]!, id: 42, kod: 'B-02-1' }] }),
      'GET /stok/konumlar/41': () => json(200, KONUM),
      'GET /stok/konum-malzemeleri': () => json(200, { satirlar: yerler, toplam: yerler.length, sayfa: 1, sayfaBoyu: 200 }),
      'GET /stok/malzemeler/921/ozet': () => json(200, { ozet: { ...OZET.ozet, id: 921, ad: 'Deneme flanş' } }),
    });
    ac('/stok/sayim-duzeltme?sekme=say&malzeme=921');
    expect(await screen.findByRole('table', { name: 'Sayılacak satırlar' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>('Göz').value).toBe('41');
    expect(screen.queryByRole('option', { name: /B-02-1/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bütün gözler' }));
    expect(await screen.findByRole('option', { name: /B-02-1/ })).toBeTruthy();
    cleanup();
    yerler = [];
    ac('/stok/sayim-duzeltme?sekme=say&malzeme=921');
    expect(await screen.findByText(/Deneme flanş: hiçbir gözde stok yok\./)).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Sayılacak satırlar' })).toBeNull();
  });

  it('kartı sıfırla: engelli satır seçilemez, neden seçilmeden gitmez; gövde seçilen satırları beklenen miktarla taşır', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/921/sifirlama': () => json(200, ADAYLAR),
      'GET /stok/malzemeler/921/ozet': () => json(200, { ozet: { ...OZET.ozet, id: 921, kod: 'ORN-HM-0921', ad: 'Deneme flanş' } }),
      'POST /stok/sifirla': () => json(200, { onayaGiden: 1 }),
    });
    ac('/stok/sayim-duzeltme?sekme=sifirla&malzeme=921');
    const tablo = await screen.findByRole('table', { name: 'Kartın bulunduğu gözler' });
    const kutular = within(tablo).getAllByRole('checkbox') as HTMLInputElement[];
    expect(kutular.map((k) => [k.checked, k.disabled])).toEqual([[true, false], [true, false], [false, true]]);
    expect(within(tablo).getByText(/Statüde/)).toBeTruthy();
    const gonder = screen.getByRole('button', { name: /satırı sıfırlamaya gönder/ }) as HTMLButtonElement;
    expect(gonder.textContent).toContain('2 satırı');
    expect(gonder.disabled).toBe(true);
    fireEvent.click(kutular[1]!);
    fireEvent.change(screen.getByLabelText(/^Neden/), { target: { value: 'kayip' } });
    expect(gonder.disabled).toBe(false);
    fireEvent.click(gonder);
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sifirla')?.govde).toEqual({
      malzemeId: 921, neden: 'kayip', aciklama: '', satirlar: [{ konumId: 41, partiId: 77, beklenenMiktar: '10.000' }],
    }));
  });

  it('kartı sıfırla: serbest stok emre ayrılmışsa gönderilemez ve neden söylenir', async () => {
    sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/921/sifirlama': () => json(200, { ...ADAYLAR, rezerveler: [{ uretimEmriId: 55, emirNo: 'ORN-UE-55', statuId: null, miktar: '3.000' }] } satisfies SifirlamaAdaylariCevabi),
      'GET /stok/malzemeler/921/ozet': () => json(200, { ozet: { ...OZET.ozet, id: 921 } }),
    });
    ac('/stok/sayim-duzeltme?sekme=sifirla&malzeme=921');
    expect(await within(await screen.findByRole('dialog', { name: 'Sayım ve düzeltme' })).findByText(/ORN-UE-55/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Neden/), { target: { value: 'kayip' } });
    expect((screen.getByRole('button', { name: /sıfırlamaya gönder/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('onay bekleyen: kutular boş gelir, seçim yokken toplu onay pasif; kendi sayımı seçilemez; seçilenler sürümle gider', async () => {
    const istekler = sunucuKur(ONAYCI, {
      'GET /stok/sayim-farklari': () => json(200, FARKLAR),
      'POST /stok/sayim-farklari/toplu-onayla': () => json(200, { ...FARKLAR, sonuclar: [{ id: 9, tamam: true, ileti: null }, { id: 11, tamam: true, ileti: null }] }),
    });
    ac('/stok/sayim-duzeltme?sekme=onay');
    const tablo = await screen.findByRole('table', { name: 'Onay bekleyen sayım farkları' });
    const kutular = within(tablo).getAllByRole('checkbox') as HTMLInputElement[];
    expect(kutular).toHaveLength(2);
    expect(kutular.every((k) => !k.checked)).toBe(true);
    expect(within(tablo).getByText('Kendi sayımınız')).toBeTruthy();
    expect(within(tablo).getAllByText(/Kayıp/).length).toBeGreaterThan(0);
    const toplu = screen.getByRole('button', { name: /Seçilenleri onayla/ }) as HTMLButtonElement;
    expect(toplu.disabled).toBe(true);
    kutular.forEach((k) => fireEvent.click(k));
    expect(toplu.disabled).toBe(false);
    fireEvent.click(toplu);
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sayim-farklari/toplu-onayla')?.govde).toEqual({ farklar: [{ id: 9, surum: 1 }, { id: 11, surum: 1 }] }));
  });

  it('4745 yazılar ayara göre: açıkken "ikinci yetkili", kapalıyken "onay yetkisi olan biri"', async () => {
    for (const [dortGoz, kim, yok] of [[true, 'ikinci yetkili', 'onay yetkisi olan biri'], [false, 'onay yetkisi olan biri', 'ikinci yetkili']] as const) {
      sunucuKur(DEPOCU, {
        'GET /stok/sayim-farklari': () => json(200, { ...FARKLAR, dortGoz } satisfies SayimFarklariCevabi),
        'GET /stok/malzemeler/921/sifirlama': () => json(200, ADAYLAR),
        'GET /stok/malzemeler/921/ozet': () => json(200, { ozet: { ...OZET.ozet, id: 921 } }),
      });
      ac('/stok/sayim-duzeltme?sekme=sifirla&malzeme=921');
      const pencere = await screen.findByRole('dialog', { name: 'Sayım ve düzeltme' });
      await within(pencere).findByRole('table', { name: 'Kartın bulunduğu gözler' });
      await waitFor(() => expect(within(pencere).getAllByText(new RegExp(`${kim} onaylayınca`))).toHaveLength(2));
      expect(within(pencere).queryByText(new RegExp(yok))).toBeNull();
      cleanup();
    }
  });

  it('4745 son düzeltmelerde tek kişinin onayı rozetle görünür', async () => {
    sunucuKur(ONAYCI, { 'GET /stok/sayim-duzeltmeleri': () => json(200, { ...SON, satirlar: [...SON.satirlar, { ...SON.satirlar[0]!, hareketId: 71, fisNo: 'SE-000013', dortGozsuz: true }] }) });
    ac('/stok/sayim-duzeltme?sekme=gecmis');
    const tablo = await screen.findByRole('table', { name: 'Son düzeltmeler' });
    expect(within(tablo).getAllByText('Tek kişi onayladı')).toHaveLength(1);
    expect(within(within(tablo).getByText('SE-000013').closest('tr')!).getByText('Tek kişi onayladı')).toBeTruthy();
  });

  it('son düzeltmeler: fiş, neden, sayan ve onaylayan görünür; dönem değişince yeniden okunur', async () => {
    const istekler = sunucuKur(ONAYCI, { 'GET /stok/sayim-duzeltmeleri': () => json(200, SON) });
    ac('/stok/sayim-duzeltme?sekme=gecmis');
    const tablo = await screen.findByRole('table', { name: 'Son düzeltmeler' });
    for (const metin of ['SE-000012', 'Kayıp', 'Deneme Depocu', 'Deneme Müdür']) expect(within(tablo).getByText(metin)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Dönem'), { target: { value: '7' } });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/sayim-duzeltmeleri?gun=7')).toBe(true));
  });

  it('4927 sayım listesi: form sütun sırasıyla iner, boş depoda dosya inmez; Göz say sekmesinde düğme yoktur', async () => {
    const bos = { satirlar: [] };
    const dolu = { satirlar: [{
      parcaAdi: 'Deneme flanş', raf: 'A-01-1', miktar: '70.500', malzemeCinsi: 'S235', olcu: 'Ø20×2000 mm', emirNo: 'ORN-1, ORN-2', malKabulNo: 'MK-ORN-1', proje: null, musteri: null,
      birim: 'kg', lotNo: '000123', stokKodu: 'ORN-HM-0921',
    }] };
    let cevap: object = bos;
    csvIndirSahte.mockClear();
    sunucuKur(DEPOCU, { 'GET /stok/konumlar': () => json(200, KONUMLAR), 'GET /stok/sayim-duzeltmeleri': () => json(200, SON), 'GET /stok/sayim-listesi': () => json(200, cevap) });
    ac('/stok/sayim-duzeltme');
    await screen.findByRole('tab', { name: /Göz say/ });
    expect(screen.queryByRole('button', { name: /Sayım listesi/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Son düzeltmeler' }));
    const dugme = await screen.findByRole('button', { name: 'Sayım listesi (form düzeni)' });
    fireEvent.click(dugme);
    await screen.findByText('Depoda hammadde yok.');
    expect(csvIndirSahte).not.toHaveBeenCalled();
    cevap = dolu;
    fireEvent.click(dugme);
    await waitFor(() => expect(csvIndirSahte).toHaveBeenCalledTimes(1));
    expect(csvIndirSahte.mock.calls[0]).toEqual(['ham-malzeme-sayim-listesi',
      ['Parça adı', 'Raf', 'Adet', 'Malzeme cinsi', 'Stok ölçüleri', 'İş emri no (malzemeye ayrılan)', 'GMR no', 'Proje', 'Müşteri', 'Birim', 'Lot', 'Stok kodu'],
      [['Deneme flanş', 'A-01-1', 70.5, 'S235', 'Ø20×2000 mm', 'ORN-1, ORN-2', 'MK-ORN-1', null, null, 'kg', '000123', 'ORN-HM-0921']]]);
  });
});
