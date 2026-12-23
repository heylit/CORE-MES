import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { AcikSiparisSatirlariCevabi, IadeSevki, IadeSevkleriCevabi, IadeSikayeti, IadeSikayetleriCevabi, KonumlarCevabi, MalKabulAyrintiCevabi, MalKabulCevabi, MalKabullerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { iadeEksigi, iadeGirdisi } from './MusteriIadesi.tsx';
import { DEPOCU, MUDUR, ac, json, sunucuKur } from './test-ortak.tsx';

// 4892: müşteri iadesinde müşteri belgede, geldiği sevk ve neden kalemde seçilir. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const SEVK: IadeSevki = {
  hareketId: 71, zaman: '2026-11-20T10:00:00+03:00', miktar: '10', iadeEdilen: '4', kalan: '6', partiId: 40, partiEtiketi: 'ORN-LT-40', parcaRevizyonu: 'B', sonKullanma: '2027-05-01',
  uretimEmriId: 120, emirNo: 'ORN-UE-120', siparisNo: 'ORN-SS-9', irsaliyeNo: 'ORN-IRS-5', musteriBelli: true,
};
const ELLE: IadeSevki = { ...SEVK, hareketId: 72, partiEtiketi: 'ORN-LT-41', sonKullanma: null, kalan: '3', siparisNo: null, irsaliyeNo: null, musteriBelli: false };
const SIKAYET: IadeSikayeti = { kimlik: 'ncr-a1', no: 'NCR-2026-0031', tarih: '2026-11-18', parcaNo: 'ORN-MM-1', miktar: 3, tanim: 'Müşteri çapı büyük bildirdi', musteriBelli: false };
const BOS = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
const OZET = { id: 950, tur: 'mamul', kod: 'ORN-MM-1', ad: 'Örnek mil', onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' };
const FIRMALAR = { firmalar: [{ id: 4, kod: 'ORN-M4', ad: 'ORN Müşteri A' }, { id: 8, kod: 'ORN-M8', ad: 'ORN Müşteri B' }] } as unknown as FirmaSecimCevabi;

function kur(ek: Record<string, (g: unknown) => Response> = {}, kisi = DEPOCU) {
  return sunucuKur(kisi, {
    'GET /stok/konumlar': () => json(200, BOS satisfies KonumlarCevabi),
    'GET /stok/mal-kabuller': () => json(200, BOS satisfies MalKabullerCevabi),
    'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
    'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: null }),
    'POST /stok/mal-kabul-taslagi/kaydet': () => json(200, { surum: 1, guncellendi: '2026-11-21T10:00:00+03:00' }),
    'GET /stok/malzemeler/950/ozet': () => json(200, { ozet: OZET }),
    'GET /musteri-tedarikci/firmalar/secim': () => json(200, FIRMALAR),
    'GET /stok/iade-sevkleri': () => json(200, { satirlar: [SEVK, ELLE], sinirda: false } satisfies IadeSevkleriCevabi),
    'GET /stok/iade-sikayetleri': () => json(200, { satirlar: [] } satisfies IadeSikayetleriCevabi),
    'POST /stok/mal-kabul': () => json(200, { belge: { id: 5, no: 'MK-000005' }, hareketIdler: [] } as unknown as MalKabulCevabi),
    ...ek,
  });
}
const yaz = (alan: HTMLElement, value: string) => fireEvent.change(alan, { target: { value } });
async function musteriSec(ad: string) {
  yaz(await screen.findByRole('combobox', { name: /^Müşteri/ }), 'ORN');
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(ad) }));
}
const sevkAlani = () => screen.getByLabelText<HTMLSelectElement>(/^Hangi sevkten geldi/);
const kabulDugmesi = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Kabul et' });
async function iadeFormu() {
  ac('/stok/mal-kabul');
  yaz(await screen.findByLabelText('Tür'), 'iade');
  await musteriSec('ORN Müşteri A');
  yaz(await screen.findByRole('combobox', { name: /^Malzeme/ }), '950');
  yaz(await screen.findByLabelText(/^Sayılan miktar/), '2');
  await waitFor(() => expect(within(sevkAlani()).getAllByRole('option')).toHaveLength(4));
}

describe('4892 müşteri iadesi formu', () => {
  it('müşteri, sevk ve neden seçilmeden kabul edilmez; seçilince gövdede müşteri, sevk ve neden gider, son kullanma sevkten önerilir', async () => {
    const istekler = kur();
    ac('/stok/mal-kabul');
    yaz(await screen.findByLabelText('Tür'), 'iade');
    expect(await screen.findByText('İadeyi gönderen müşteriyi seçin.')).toBeTruthy();
    expect(kabulDugmesi().disabled).toBe(true);
    cleanup();
    await iadeFormu();
    expect(istekler.some((i) => i.yol === '/stok/iade-sevkleri?malzemeId=950&firmaId=4')).toBe(true);
    expect(screen.getByText(/^Kalem 1: geldiği sevki seçin/)).toBeTruthy();
    yaz(sevkAlani(), '71');
    expect(screen.getByText('Kalem 1: iade nedenini seçin.')).toBeTruthy();
    expect(screen.getByText(/Lot ORN-LT-40 · Rev B · Emir ORN-UE-120 · Sipariş ORN-SS-9 · İrsaliye ORN-IRS-5 · kalan [0-9]+ adet · SKT 01\.05\.2027/)).toBeTruthy();
    yaz(screen.getByLabelText(/^İade nedeni/), 'hatali');
    expect(screen.getByText('Uygunsuzluk kaydı kabulle birlikte açılır.')).toBeTruthy();
    await waitFor(() => expect(kabulDugmesi().disabled).toBe(false));
    fireEvent.click(kabulDugmesi());
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
    const g = istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')!.govde;
    expect(g).toMatchObject({ tur: 'iade', musteriFirmaId: 4, satirlar: [{ malzemeId: 950, miktar: '2', sonKullanma: '2027-05-01', iade: { neden: 'hatali', sevkHareketId: 71 } }] });
  });

  it('"Sevk bulunamadı" ve "Diğer" açıklama ister; sevk kimliği null gider', async () => {
    const istekler = kur();
    await iadeFormu();
    yaz(sevkAlani(), 'yok');
    yaz(screen.getByLabelText(/^İade nedeni/), 'yanlis_fazla');
    expect(screen.getByText('Uygunsuzluk yalnız kontrolde kusur çıkarsa açılır.')).toBeTruthy();
    expect(screen.getByText('Kalem 1: açıklama yazın.')).toBeTruthy();
    expect(kabulDugmesi().disabled).toBe(true);
    yaz(screen.getByLabelText(/^İade açıklaması/), 'etiketsiz geldi');
    fireEvent.click(kabulDugmesi());
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
    expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')!.govde).toMatchObject({ satirlar: [{ iade: { neden: 'yanlis_fazla', sevkHareketId: null, aciklama: 'etiketsiz geldi' } }] });
  });

  it('kalanı aşan miktar ve müşterisi kayıtta olmayan sevk uyarır; kişinin yazdığı son kullanma ezilmez', async () => {
    kur();
    await iadeFormu();
    fireEvent.change(screen.getByLabelText('Son kullanma tarihi'), { target: { value: '2028-01-01' } });
    yaz(sevkAlani(), '71');
    expect(screen.getByLabelText<HTMLInputElement>('Son kullanma tarihi').value).toBe('2028-01-01');
    expect(screen.queryByText(/en çok 6 adet iade/)).toBeNull();
    yaz(screen.getByLabelText(/^Sayılan miktar/), '7');
    expect(screen.getByText(/Bu sevkten en çok 6 adet iade alınabilir/)).toBeTruthy();
    expect(document.querySelector('.tc-stok-bilgi')?.textContent).toMatch(/kalan 6 adet/);
    yaz(sevkAlani(), '72');
    expect(screen.getByText(/Bu sevkin müşterisi kayıtta yok/)).toBeTruthy();
  });

  it('müşteri değişince eski müşterinin sevki seçili kalmaz', async () => {
    let bMusterisi = false;
    kur({ 'GET /stok/iade-sevkleri': () => json(200, { satirlar: bMusterisi ? [] : [SEVK, ELLE], sinirda: false } satisfies IadeSevkleriCevabi) });
    await iadeFormu();
    yaz(sevkAlani(), '71');
    yaz(screen.getByLabelText(/^İade nedeni/), 'hatali');
    bMusterisi = true;
    await musteriSec('ORN Müşteri B');
    expect(await screen.findByText('Bu müşteriye bu malzemeden iade alınabilecek sevk yok.')).toBeTruthy();
    await waitFor(() => expect(sevkAlani().value).toBe(''));
    expect(kabulDugmesi().disabled).toBe(true);
  });

  it('başka türe geçilince iade bilgisi gönderilmez', async () => {
    const istekler = kur();
    await iadeFormu();
    yaz(sevkAlani(), '71');
    yaz(screen.getByLabelText(/^İade nedeni/), 'hatali');
    yaz(screen.getByLabelText('Tür'), 'diger');
    expect(screen.queryByLabelText(/^Hangi sevkten/)).toBeNull();
    expect(screen.queryByRole('combobox', { name: /^Müşteri/ })).toBeNull();
    fireEvent.click(kabulDugmesi());
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
    const g = istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')!.govde as { musteriFirmaId?: number; satirlar: { iade?: unknown }[] };
    expect(g.musteriFirmaId).toBeUndefined();
    expect(g.satirlar[0]!.iade).toBeUndefined();
  });

  it('açık şikâyet varsa sorulur ama zorunlu değildir; seçilince gövdede gider, yeni uygunsuzluk açılmayacağı yazar', async () => {
    const istekler = kur({ 'GET /stok/iade-sikayetleri': () => json(200, { satirlar: [SIKAYET, { ...SIKAYET, kimlik: 'ncr-a2', no: 'NCR-2026-0032', parcaNo: null, musteriBelli: true }] } satisfies IadeSikayetleriCevabi) });
    await iadeFormu();
    const alan = await screen.findByLabelText<HTMLSelectElement>('Bu iade için açılmış müşteri şikâyeti');
    expect(istekler.some((i) => i.yol === '/stok/iade-sikayetleri?malzemeId=950&firmaId=4')).toBe(true);
    expect(within(alan).getAllByRole('option').map((x) => x.textContent)).toEqual([
      'Yok', 'NCR-2026-0031 · 18.11.2026 · 3 adet · Müşteri çapı büyük bildirdi', 'NCR-2026-0032 · 18.11.2026 · 3 adet · parça no yazılmamış · Müşteri çapı büyük bildirdi']);
    yaz(sevkAlani(), '71');
    yaz(screen.getByLabelText(/^İade nedeni/), 'hatali');
    await waitFor(() => expect(kabulDugmesi().disabled).toBe(false));
    yaz(alan, 'ncr-a2');
    expect(screen.queryByText(/bu müşterinin olduğundan emin olun/)).toBeNull();
    yaz(alan, 'ncr-a1');
    expect(screen.getByText(/bu müşterinin olduğundan emin olun/)).toBeTruthy();
    expect(screen.getByText(/yeni uygunsuzluk açılmaz/)).toBeTruthy();
    expect(screen.queryByText('Uygunsuzluk kaydı kabulle birlikte açılır.')).toBeNull();
    fireEvent.click(kabulDugmesi());
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')).toBe(true));
    expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')!.govde).toMatchObject({ satirlar: [{ iade: { neden: 'hatali', sevkHareketId: 71, sikayetKimligi: 'ncr-a1' } }] });
  });

  it('açık şikâyet yoksa alan çıkmaz; liste okunamazsa söylenir ve kabul durmaz', async () => {
    kur();
    await iadeFormu();
    expect(screen.queryByLabelText('Bu iade için açılmış müşteri şikâyeti')).toBeNull();
    cleanup();
    kur({ 'GET /stok/iade-sikayetleri': () => json(400, { kod: 'DOGRULAMA', mesaj: 'ORN hata' }) });
    await iadeFormu();
    yaz(sevkAlani(), '71');
    yaz(screen.getByLabelText(/^İade nedeni/), 'hatali');
    expect(await screen.findByText(/^Açık müşteri şikâyetleri okunamadı/)).toBeTruthy();
    await waitFor(() => expect(kabulDugmesi().disabled).toBe(false));
  });

  it('taslak müşteriyi ve iade alanlarını taşır; iade alanı olmayan eski taslak da açılır', async () => {
    const satir = { kart: '950', miktar: '2', elleMiktar: true, konumId: '', tedarikciPartiNo: '', dokumNo: '', sertifikaNo: '', sonKullanma: '', sertifikaAdi: '', ambalajTur: '', ambalajOlcu: '', ambalajSayisi: '', ambalajIci: '',
      siparisSatirId: '', siparisEtiketi: '', hizmetKarti: '', fasonIsEmriId: '', sevkKalemiId: '' };
    const taslak = (govde: object) => () => json(200, { taslak: { govde: { tur: 'iade', irsaliye: 'ORN-IRS-7', ...govde }, surum: 2, guncellendi: '2026-11-21T10:00:00+03:00' } });
    kur({ 'GET /stok/mal-kabul-taslagi': taslak({ musteri: { id: 4, ad: 'ORN Müşteri A' }, satirlar: [{ ...satir, iadeNedeni: 'nakliye_hasari', iadeSevki: '71', iadeAciklama: 'köşesi ezik' }] }) });
    ac('/stok/mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
    await waitFor(() => expect(sevkAlani().value).toBe('71'));
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: /^Müşteri/ }).value).toBe('ORN Müşteri A');
    expect(screen.getByLabelText<HTMLInputElement>(/^İade açıklaması/).value).toBe('köşesi ezik');
    cleanup();
    kur({ 'GET /stok/mal-kabul-taslagi': taslak({ satirlar: [satir] }) });
    ac('/stok/mal-kabul');
    fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
    expect(await screen.findByText('İadeyi gönderen müşteriyi seçin.')).toBeTruthy();
  });
});

describe('4892 iade belgesinin ayrıntısı ve düzeltmesi', () => {
  const SATIR = {
    sira: 1, malzemeId: 950, malzemeAd: 'Örnek mil', sayilanMiktar: '2', partiId: 60, partiEtiketi: 'ORN-LT-60', partiBelgeleri: [], konumKod: 'KRN', hedefKonum: null, hareketId: 90, siparisSatirId: null, fason: null,
    logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: true, iade: { neden: 'hatali', aciklama: 'çap büyük', sevk: SEVK },
  };
  const belge = (ek: object = {}, satir: object = SATIR) => ({
    belge: { id: 5, no: 'MK-000005', tur: 'iade', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-11-21T10:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null, musteri: { id: 4, ad: 'ORN Müşteri A' }, ...ek },
    satirlar: [satir],
  }) as unknown as MalKabulAyrintiCevabi;

  it('ayrıntıda müşteri, neden ve geldiği sevk görünür; düzeltme aynı bilgilerle dolar ve belgenin kendi miktarını düşmeden sevk sorar', async () => {
    const istekler = kur({ 'GET /stok/mal-kabuller/5': () => json(200, belge()), 'POST /stok/mal-kabuller/5/duzelt': () => json(200, { belge: { id: 6, no: 'MK-000006' }, hareketIdler: [] }) }, MUDUR);
    ac('/stok/mal-kabul/5');
    expect(await screen.findByText(/müşteri iadesi: ORN Müşteri A/)).toBeTruthy();
    expect(screen.getByText('Hatalı: çap büyük')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Şikâyet' })).toBeNull();
    expect(screen.getByText(/Lot ORN-LT-40/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/iade-sevkleri?malzemeId=950&firmaId=4&duzeltilenId=5')).toBe(true));
    yaz(await screen.findByLabelText(/^Sayılan miktar/), '1');
    fireEvent.click(screen.getByRole('button', { name: 'Düzeltme belgesi aç' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabuller/5/duzelt')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/mal-kabuller/5/duzelt')!.govde).toMatchObject({ musteriFirmaId: 4, satirlar: [{ miktar: '1', iade: { neden: 'hatali', sevkHareketId: 71, aciklama: 'çap büyük' } }] });
  });

  it('şikâyete bağlı iadenin düzeltmesi bağı taşır; şikâyet artık seçilemiyorsa bağ düşer', async () => {
    const bagli = belge({}, { ...SATIR, iade: { ...SATIR.iade, sikayet: { kimlik: 'ncr-a1', no: 'NCR-2026-0031' } } });
    const duzelt = async (satirlar: IadeSikayeti[]) => {
      const istekler = kur({ 'GET /stok/mal-kabuller/5': () => json(200, bagli), 'GET /stok/iade-sikayetleri': () => json(200, { satirlar } satisfies IadeSikayetleriCevabi),
        'POST /stok/mal-kabuller/5/duzelt': () => json(200, { belge: { id: 6, no: 'MK-000006' }, hareketIdler: [] }) }, MUDUR);
      ac('/stok/mal-kabul/5');
      expect(await screen.findByRole('columnheader', { name: 'Şikâyet' })).toBeTruthy();
      expect(screen.getByText('NCR-2026-0031')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
      await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/iade-sikayetleri?malzemeId=950&firmaId=4&duzeltilenId=5')).toBe(true));
      if (satirlar.length > 0) await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>('Bu iade için açılmış müşteri şikâyeti').value).toBe('ncr-a1'));
      else await waitFor(() => expect(screen.getByText('Uygunsuzluk kaydı kabulle birlikte açılır.')).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: 'Düzeltme belgesi aç' }));
      await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabuller/5/duzelt')).toBe(true));
      cleanup();
      return (istekler.find((i) => i.yol === '/stok/mal-kabuller/5/duzelt')!.govde as { satirlar: { iade: { sikayetKimligi?: string } }[] }).satirlar[0]?.iade.sikayetKimligi;
    };
    expect(await duzelt([SIKAYET])).toBe('ncr-a1');
    expect(await duzelt([])).toBeUndefined();
  });

  it('bilgisi yazılmamış eski iadede düzeltme müşteriyi ister; tamamen iptal istemez', async () => {
    const istekler = kur({ 'GET /stok/mal-kabuller/5': () => json(200, belge({ musteri: null }, { ...SATIR, iade: null })), 'POST /stok/mal-kabuller/5/duzelt': () => json(200, { belge: { id: 6, no: 'MK-000006' }, hareketIdler: [] }) }, MUDUR);
    ac('/stok/mal-kabul/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
    expect(await screen.findByText('İadeyi gönderen müşteriyi seçin.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Düzeltme belgesi aç' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Belgeyi tamamen iptal et' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/mal-kabuller/5/duzelt')?.govde).toMatchObject({ satirlar: [] }));
  });
});

describe('4892 saf kurallar', () => {
  const M = { id: 4, ad: 'ORN' };
  it('gelmeyen (sıfır) kalem sorulmaz, eksik kalem sırasıyla söylenir', () => {
    expect(iadeEksigi(null, [{ miktar: '0' }])).toBeNull();
    expect(iadeEksigi(M, [{ miktar: '0' }, { miktar: '2', iadeSevki: '71' }])).toBe('Kalem 2: iade nedenini seçin.');
    expect(iadeEksigi(M, [{ miktar: '2', iadeSevki: '71', iadeNedeni: 'diger', iadeAciklama: '  ' }])).toBe('Kalem 1: açıklama yazın.');
    expect(iadeEksigi(M, [{ miktar: '2', iadeSevki: '71', iadeNedeni: 'hatali' }])).toBeNull();
  });
  it('yarım iade bilgisi gövdeye girmez', () => {
    expect(iadeGirdisi({ iadeNedeni: 'hatali', iadeSevki: '' })).toEqual({});
    expect(iadeGirdisi({ iadeNedeni: 'hatali', iadeSevki: '71', iadeAciklama: ' ' })).toEqual({ iade: { neden: 'hatali', sevkHareketId: 71 } });
  });
});
