import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmGirisAyrintisi, KmGirisGkkGovdesi, KmGirisKaydi, KmGkkKontrolu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { kmAc, MUHENDIS, type TestKayitlari } from '../test-ortak.tsx';

// Saat sabit: alet kalibrasyonunun durumu ve bugünün tarihi güne bağlıdır. Yalnız Date sahtedir. Kayıtlar ve adlar uydurmadır.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-03-04T10:00:00+03:00')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

const KAYIT: KmGirisKaydi = {
  malKabulSatirId: 11, gkkNo: null, gkkTuru: 'hammadde', malKabulNo: 'ORN-MK-1', zaman: '2026-03-02T08:00:00.000Z', malzemeId: 901, malzemeKod: 'ORN-HM-1', malzemeAd: 'ORN levha', birim: 'adet',
  partiId: 4, partiEtiketi: 'ORN-LT-1', sertifikaVar: true, tedarikciAdi: 'ORN Tedarikçi', siparisNo: 'ORN-SA-1', miktar: '120.000', durum: 'gkk_bekliyor',
  kabulMiktar: null, hataliMiktar: null, gkkKisiAd: null, gkkZaman: null, karar: null, ncrNo: null, kararKisiAd: null, kararZaman: null, not: null,
  parcaNo: 'ORN-P-9', olcu: '20×110×240 mm', emirNo: 'ORN-UE-9 +1', projeKodu: 'ORN.P9', musteriAdi: 'ORN Müşteri', irsaliyeNo: 'ORN-IRS-9',
};
const AYRINTI: KmGirisAyrintisi = {
  kartTuru: 'Hammadde', kartTuruKodu: 'hammadde', gkkNoBicimi: 'GKK-HM-2026-0001', cinsi: 'ORN cins', kalite: 'ORN 6082', form: 'Levha', durum: null, yuzey: null, standartlar: ['ORN STD 1'], tolerans: null,
  istenenSertifikalar: ['ORN 3.1'], mensei: null, olculer: [{ ad: 'Kalınlık', deger: '20 mm' }], resimNo: null, revizyon: null, islemler: [], dokumNo: 'ORN-D-1', tedarikciPartiNo: null, sertifikaNo: 'ORN-SRT-1', kontrol: null,
  kunye: { irsaliyeTarihi: '2026-03-01', musteriSiparisNo: 'ORN-PO-1', parcaAdi: 'ORN gövde', parcaRev: 'B', kritik: true, anahtarSayisi: 2 },
};
const SON: NonNullable<KmGirisAyrintisi['sonSinirlar']> = { gkkNo: 'ORN-GKK-7', kimya: [{ ad: 'Si', alt: '0,7', ust: '1,3' }, { ad: 'Fe', alt: null, ust: '0,5' }], sertlik: { birim: 'HB', alt: '90', ust: null }, iletkenlik: null };
const CIHAZLAR = [
  { _id: 'a1', kod: 'ORN-KMP-1', ad: 'Kumpas', kalibrasyonDurumu: 'gecerli', kalibrasyonVadesi: '2026-12-01', kalibrasyonKalanGun: 200 },
  { _id: 'a2', kod: 'ORN-MIK-2', ad: 'Mikrometre', kalibrasyonDurumu: 'gecmis', kalibrasyonVadesi: '2026-01-01', kalibrasyonKalanGun: -60 },
  { _id: 'a3', kod: 'ORN-ESK-3', ad: 'Eski kumpas', kalibrasyonDurumu: 'kullanim-disi' },
];
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Secenek { kayit?: Partial<KmGirisKaydi>; ayrinti?: Partial<KmGirisAyrintisi>; ek?: TestKayitlari; gkkCevabi?: () => { durum: number; sonraki: KmGirisKaydi } }
async function formuAc({ kayit: k = {}, ayrinti: a = {}, ek = {}, gkkCevabi }: Secenek = {}) {
  let kayit: KmGirisKaydi = { ...KAYIT, ...k };
  const ayrinti = { ...AYRINTI, ...a };
  const s = kmAc('giris-kontrolu', MUHENDIS, { dev: CIHAZLAR, ...ek });
  const asil = s.fetch.getMockImplementation()!;
  const gonderilen: KmGirisGkkGovdesi[] = [];
  s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if (yol === '/kalite-merkezi/giris/bekleyenler') return json(200, { kayitlar: [kayit] });
    if (yol === '/kalite-merkezi/giris/11') return json(200, { kayit, ayrinti });
    if (yol === '/kalite-merkezi/giris/11/gkk') {
      gonderilen.push(JSON.parse(String(istek?.body)) as KmGirisGkkGovdesi);
      if (gkkCevabi) { const c = gkkCevabi(); kayit = c.sonraki; return json(c.durum, { mesaj: 'ORN çakışma' }); }
      kayit = { ...kayit, gkkNo: 'ORN-GKK-8', durum: 'kapandi', kabulMiktar: gonderilen[0]!.kabul, hataliMiktar: gonderilen[0]!.hatali };
      return json(200, { kayit, ayrinti });
    }
    return asil(adres, istek);
  });
  if (kayit.durum === 'karar_bekliyor') fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
  fireEvent.click(await screen.findByText('ORN-MK-1'));
  const pencere = within(await screen.findByRole('dialog', { name: /^Giriş kontrolü · ORN-MK-1/ }));
  return { s, gonderilen, pencere };
}
const yaz = (etiket: string, deger: string) => { fireEvent.change(screen.getByLabelText(etiket), { target: { value: deger } }); };
const isaretle = (grup: string, ad: 'Uygun' | 'Uygun değil') => { fireEvent.click(within(screen.getByRole('group', { name: grup })).getByRole('button', { name: ad })); };
const kaydet = async (gonderilen: KmGirisGkkGovdesi[]) => {
  fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
  fireEvent.click(within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => { expect(gonderilen.length).toBeGreaterThan(0); });
  return gonderilen[0]!.kontrol!;
};
const deger = (ad: string) => screen.getByText(ad, { selector: '.tc-km-gf-kunye dt' }).nextElementSibling?.textContent;
const sonucDugmesi = (ad: RegExp) => within(screen.getByRole('group', { name: 'GKK sonucu' })).getByRole('button', { name: ad });

describe('GKK formu tam pencerede (5677)', () => {
  it('gelen malzemenin bütün künyesi tek tabloda; iş bağı olmayan malda o grup hiç çizilmez', async () => {
    await formuAc();
    expect(['Stok ölçüleri', 'Gelen adet', 'İrsaliye no ve tarihi', 'Müşteri', 'Müşteri sipariş no', 'İş emri', 'Parça numarası', 'Kritik parça', 'Anahtar özellik', 'Tedarikçi parti no'].map(deger)).toEqual([
      '20×110×240 mm', '120 adet', 'ORN-IRS-9 · 01.03.2026', 'ORN Müşteri', 'ORN-PO-1', 'ORN-UE-9 +1', 'ORN-P-9 rev B', 'Evet', '2 ölçü (KK)', '—',
    ]);
    cleanup();
    await formuAc({ kayit: { parcaNo: null, emirNo: null, projeKodu: null, musteriAdi: null }, ayrinti: { kunye: { irsaliyeTarihi: null, musteriSiparisNo: null, parcaAdi: null, parcaRev: null, kritik: null, anahtarSayisi: null } } });
    expect(screen.queryByText('Kullanılacağı iş')).toBeNull();
    expect(deger('İrsaliye no ve tarihi')).toBe('ORN-IRS-9');
  });

  it('alet, numune planı ve sahte parça kontrolü kayda gider; kullanım dışı alet seçilemez, kalibrasyonu geçmiş olan uyarır', async () => {
    const { gonderilen, pencere } = await formuAc({ ayrinti: { sonSinirlar: SON } });
    const alet = screen.getByLabelText('Kalınlık ölçü aleti');
    await waitFor(() => { expect(within(alet).getAllByRole('option').map((o) => o.textContent)).toEqual(['Seçin', 'ORN-KMP-1 Kumpas', 'ORN-MIK-2 Mikrometre (kalibrasyonu geçmiş)']); });
    fireEvent.change(alet, { target: { value: 'a2' } });
    expect(pencere.getByText('Kalibrasyonu geçmiş')).toBeTruthy();
    yaz('Kalınlık alt sınır', '20'); yaz('Kalınlık üst sınır', '21'); yaz('Kalınlık ölçülen', '20,2');
    expect(screen.getByText(/^120 adetten 13 adet ölçülür/)).toBeTruthy();
    yaz('Ölçülen adet', '5');
    expect(screen.getByText('Plan 13 adet istiyor, 5 adet ölçüldü.')).toBeTruthy();
    expect(screen.getByText(/sınırlar ORN-GKK-7 kaydından/)).toBeTruthy();
    yaz('Si sertifika', '1,02'); yaz('Fe sertifika', '0,31'); yaz('Sertlik kontrolü ölçülen', '96');
    fireEvent.click(sonucDugmesi(/^Kabul/));
    const k = await kaydet(gonderilen);
    expect(k.olcumler).toEqual([{ ad: 'Kalınlık', istenen: '20 mm', olculen: '20,2', alt: '20', ust: '21', sonuc: 'uygun', alet: { id: 'a2', kod: 'ORN-MIK-2', ad: 'Mikrometre', kalibrasyon: 'gecmis' } }]);
    expect(k.numunePlani).toEqual({ seviye: 'II', aql: '1.0', sikilik: 'Normal', planAdet: 13, olculenAdet: 5 });
    expect(k.dogrulama).toEqual({
      kimya: { standart: 'ORN STD 1', sekil: 'Sertifika ile standardın karşılaştırılması', sonuc: 'uygun', elementler: [
        { ad: 'Si', alt: '0,7', ust: '1,3', sertifika: '1,02', olculen: null }, { ad: 'Fe', alt: null, ust: '0,5', sertifika: '0,31', olculen: null },
      ] },
      sertlik: { birim: 'HB', alt: '90', ust: null, olculen: '96', sekil: 'Sertlik cihazı', sonuc: 'uygun' }, iletkenlik: null,
    });
  });

  it('yanıta yeniden basınca kalkar: sayaç artar, Kabul önerisi kalkar, kayıtta bakılmadı olur', async () => {
    const { gonderilen } = await formuAc({ ayrinti: { olculer: [] } });
    fireEvent.click(screen.getByRole('button', { name: 'Kalanı uygun' }));
    expect(sonucDugmesi(/^Kabul/).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Bütün kontroller yapıldı')).toBeTruthy();
    isaretle('İrsaliye ve sipariş uyumlu', 'Uygun');
    expect(screen.getByText('1 kontrol kaldı')).toBeTruthy();
    expect(sonucDugmesi(/^Kabul/).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(sonucDugmesi(/^Kabul/));
    expect((await kaydet(gonderilen)).bolumler[0]?.maddeler[0]).toEqual({ metin: 'İrsaliye ve sipariş uyumlu', sonuc: 'bakilmadi' });
  });

  it('sayı olmayan element değeri sessizce uygun olmaz; elle seçilene kadar bakılmadı kalır ve Kabul önerilmez', async () => {
    const { gonderilen } = await formuAc({ ayrinti: { olculer: [], sonSinirlar: { ...SON, sertlik: null } } });
    fireEvent.click(screen.getByRole('button', { name: 'Kalanı uygun' }));
    yaz('Si sertifika', '1,02');
    expect(screen.queryByRole('group', { name: 'Kimyasal bileşim sonuç' })).toBeNull();
    yaz('Fe sertifika', '<0,01');
    expect(screen.getByText('1 kontrol kaldı')).toBeTruthy();
    expect(sonucDugmesi(/^Kabul/).getAttribute('aria-pressed')).toBe('false');
    isaretle('Kimyasal bileşim sonuç', 'Uygun');
    expect(sonucDugmesi(/^Kabul/).getAttribute('aria-pressed')).toBe('true');
    expect((await kaydet(gonderilen)).dogrulama?.kimya).toMatchObject({ sonuc: 'uygun', elementler: [{ ad: 'Si' }, { ad: 'Fe', sertifika: '<0,01' }] });
  });

  it('sınır dışı element Kabul\'ü engellemez ama uyarır; tablonun sonucu elle değişmez', async () => {
    const { gonderilen } = await formuAc({ ayrinti: { sonSinirlar: SON } });
    yaz('Fe sertifika', '0,9');
    expect(screen.queryByRole('group', { name: 'Kimyasal bileşim sonuç' })).toBeNull();
    fireEvent.click(sonucDugmesi(/^Kabul/));
    expect(screen.getByText(/1 madde uygun değil işaretli; yine de kabul yazılabilir/)).toBeTruthy();
    expect((await kaydet(gonderilen)).dogrulama?.kimya?.sonuc).toBe('uygun_degil');
  });

  it('spektrometrede sınırla karşılaştırılan ölçülen satırıdır; sertifikaya dönülünce görünmeyen ölçüm kayda gitmez', async () => {
    const spektrometre = async () => {
      const { gonderilen } = await formuAc({ ayrinti: { sonSinirlar: SON } });
      yaz('Kimyasal bileşim doğrulama şekli', 'Spektrometre analizi');
      yaz('Si sertifika', '1,02'); yaz('Fe sertifika', '0,31'); yaz('Si ölçülen', '1,9'); yaz('Fe ölçülen', '0,3');
      fireEvent.click(sonucDugmesi(/^Kabul/));
      return gonderilen;
    };
    expect((await kaydet(await spektrometre())).dogrulama?.kimya).toMatchObject({ sonuc: 'uygun_degil', elementler: [{ ad: 'Si', olculen: '1,9' }, { ad: 'Fe', olculen: '0,3' }] });
    cleanup();
    const gonderilen = await spektrometre();
    yaz('Kimyasal bileşim doğrulama şekli', 'Sertifika ile standardın karşılaştırılması');
    expect(screen.queryByLabelText('Si ölçülen')).toBeNull();
    expect((await kaydet(gonderilen)).dogrulama?.kimya).toMatchObject({ sonuc: 'uygun', elementler: [{ ad: 'Si', sertifika: '1,02', olculen: null }, { ad: 'Fe', olculen: null }] });
  });

  it('yalnız spektrometrede yazılmış, sonra gizlenmiş ölçüm bölümü kayda sokmaz ve adsız element uyarısı vermez', async () => {
    const { gonderilen } = await formuAc();
    yaz('Kimyasal bileşim doğrulama şekli', 'Spektrometre analizi');
    yaz('1. element ölçülen', '0,4');
    yaz('Kimyasal bileşim doğrulama şekli', 'Sertifika ile standardın karşılaştırılması');
    fireEvent.click(sonucDugmesi(/^Kabul/));
    expect(await kaydet(gonderilen)).not.toHaveProperty('dogrulama');
  });

  it('ters element sınırı ve yinelenen element kaydı durdurur', async () => {
    const { gonderilen } = await formuAc();
    fireEvent.click(sonucDugmesi(/^Kabul/));
    const kapali = () => { fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" })); expect(screen.queryByRole('dialog', { name: "GKK'yı kaydet" })).toBeNull(); };
    yaz('1. element adı', 'Si'); yaz('Si en az', '2'); yaz('Si en çok', '1');
    kapali();
    yaz('Si en az', '0,5');
    yaz('2. element adı', 'si'); yaz('si en çok', '1');
    kapali();
    yaz('2. element adı', 'Fe');
    expect((await kaydet(gonderilen)).dogrulama?.kimya?.elementler.map((e) => e.ad)).toEqual(['Si', 'Fe']);
  });

  it('dokunulmayan ve sınırı da olmayan bölümler kayda girmez', async () => {
    const { gonderilen } = await formuAc();
    fireEvent.click(sonucDugmesi(/^Kabul/));
    const k = await kaydet(gonderilen);
    expect(k).not.toHaveProperty('dogrulama');
    expect(k).not.toHaveProperty('numunePlani');
    expect(k.olcumler[0]).not.toHaveProperty('alet');
  });

  it('kg ile gelen ve tek adetlik malda numune planı sorulmaz; kesirli miktarda uygun ve uygunsuz geleni tutar', async () => {
    await formuAc({ kayit: { miktar: '1.000' } });
    expect(screen.queryByLabelText('Muayene seviyesi')).toBeNull();
    cleanup();
    const { gonderilen } = await formuAc({ kayit: { birim: 'kg', miktar: '0.300' } });
    expect(screen.queryByLabelText('AQL')).toBeNull();
    expect(deger('Gelen miktar')).toBe('0,3 kg');
    yaz('Ölçülen adet', '2');
    fireEvent.click(sonucDugmesi(/^Kısmi kabul/));
    fireEvent.change(screen.getByLabelText(/^Uygunsuz miktar/), { target: { value: '0,1' } });
    expect(screen.getByText('0,2 kg')).toBeTruthy();
    const k = await kaydet(gonderilen);
    expect(gonderilen[0]).toMatchObject({ kabul: '0.2', hatali: '0.1' });
    expect(k.numunePlani).toEqual({ seviye: '', aql: '', sikilik: '', planAdet: null, olculenAdet: 2 });
  });

  it('sahte parça bölümü mamulde yoktur, istenirse eklenir; ölçü istemeyen formda ölçü sonradan açılır', async () => {
    await formuAc({ kayit: { gkkTuru: 'mamul' } });
    expect(screen.queryByRole('region', { name: 'Sahte parça kontrolü' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sahte parça kontrolü ekle' }));
    expect(screen.getByRole('region', { name: 'Sahte parça kontrolü' })).toBeTruthy();
    cleanup();
    await formuAc({ kayit: { gkkTuru: 'sarf' } });
    expect(screen.queryByRole('table', { name: 'Ölçümler' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ölçü ekle' }));
    expect(screen.getByLabelText('Kalınlık ölçülen')).toBeTruthy();
  });

  it('bölüm listesi eksik ve uygun değil sayısını bölümün yanında gösterir', async () => {
    await formuAc();
    isaretle('İrsaliye ve sipariş uyumlu', 'Uygun değil');
    const bolum = within(screen.getByRole('navigation', { name: 'Bölümler' })).getByRole('button', { name: /Belge ve gözle kontrol/ });
    expect(bolum.textContent).toMatch(/Uygun değil: 1.*Bakılmadı: 6/);
  });

  it('kapanan kayıt yazılan aleti, planı ve sahte parça sonucunu salt okunur gösterir; sonuç yeniden hesaplanmaz', async () => {
    const kontrol: KmGkkKontrolu = {
      sablon: { kod: 'GKK-01', rev: '00', ad: 'ORN form' }, bolumler: [], islemler: [], seriler: [],
      olcumler: [{ ad: 'Kalınlık', istenen: '20 mm', olculen: '20,2', alt: null, ust: null, sonuc: 'uygun', alet: { id: 'silinmis', kod: 'ORN-KMP-9', ad: 'Silinen kumpas', kalibrasyon: 'gecmis' } }],
      numunePlani: { seviye: 'II', aql: '1.0', sikilik: 'Normal', planAdet: 13, olculenAdet: 13 },
      dogrulama: { kimya: { standart: 'ORN STD 1', sekil: 'Spektrometre analizi', sonuc: 'uygun', elementler: [{ ad: 'Pb', alt: null, ust: '0,1', sertifika: null, olculen: '<0,01' }] }, sertlik: null, iletkenlik: null },
    };
    await formuAc({ kayit: { durum: 'karar_bekliyor', gkkNo: 'ORN-GKK-8', kabulMiktar: '110.000', hataliMiktar: '10.000' }, ayrinti: { kontrol, sonSinirlar: null } });
    for (const m of ['ORN-KMP-9 Silinen kumpas', 'Kalibrasyonu geçmiş', '<0,01', 'Spektrometre analizi', 'Muayene seviyesi II · AQL 1,0 · plan 13 adet · 13 adet ölçüldü']) expect(screen.getByText(m)).toBeTruthy();
    const bolum = within(screen.getByRole('region', { name: 'Sahte parça kontrolü' }));
    expect(bolum.getByText('Uygun')).toBeTruthy();
    expect(bolum.queryByRole('textbox')).toBeNull();
  });

  it.each([['uygun_degil', 'Uygun değil'], ['bakilmadi', 'Bakılmadı']] as const)('kapanan kayıtta sonuç yazıldığı gibi okunur (%s), değerler başka şey söylese de', async (sonuc, metin) => {
    const kontrol: KmGkkKontrolu = {
      sablon: { kod: 'GKK-01', rev: '00', ad: 'ORN form' }, bolumler: [], islemler: [], seriler: [], olcumler: [],
      dogrulama: { kimya: { standart: null, sekil: null, sonuc, elementler: [{ ad: 'Si', alt: '0,7', ust: '1,3', sertifika: '1', olculen: null }] }, sertlik: { birim: 'HB', alt: '90', ust: null, olculen: '96', sekil: null, sonuc }, iletkenlik: null },
    };
    await formuAc({ kayit: { durum: 'karar_bekliyor', gkkNo: 'ORN-GKK-8', kabulMiktar: '110.000', hataliMiktar: '10.000' }, ayrinti: { kontrol, sonSinirlar: null } });
    const bolum = within(screen.getByRole('region', { name: 'Sahte parça kontrolü' }));
    expect(bolum.getAllByText(metin)).toHaveLength(2);
    expect(bolum.queryByText('Uygun')).toBeNull();
  });

  it('409: başkası yazdıysa yazılanların silindiğini söyler ve kaydın son halini açar; yalnız formu değiştiyse yazılanlar durur', async () => {
    const { gonderilen } = await formuAc({ gkkCevabi: () => ({ durum: 409, sonraki: { ...KAYIT, gkkNo: 'ORN-GKK-8', durum: 'kapandi', kabulMiktar: '120.000', hataliMiktar: '0.000' } }) });
    fireEvent.click(sonucDugmesi(/^Kabul/));
    await kaydet(gonderilen);
    expect(await screen.findByText(/Yazdıklarınız silindi/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: "GKK'yı kaydet" })).toBeNull();
    cleanup();
    const ikinci = await formuAc({ gkkCevabi: () => ({ durum: 409, sonraki: KAYIT }) });
    yaz('Kalınlık ölçülen', '20,4');
    fireEvent.click(sonucDugmesi(/^Kabul/));
    await kaydet(ikinci.gonderilen);
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: "GKK'yı kaydet" })).toBeNull(); });
    expect(screen.queryByText(/Yazdıklarınız silindi/)).toBeNull();
    expect((screen.getByLabelText('Kalınlık ölçülen') as HTMLInputElement).value).toBe('20,4');
  });

  it('yazılmış form sorulmadan kapanmaz; dokunulmamış form doğrudan kapanır; kayıt bir kez gider', async () => {
    const { gonderilen } = await formuAc();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    fireEvent.click(await screen.findByText('ORN-MK-1'));
    fireEvent.change(await screen.findByLabelText('1. element en az'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Karar yazılmadı' })).getByRole('button', { name: 'Geri dön' }));
    yaz('1. element en az', '');
    fireEvent.click(sonucDugmesi(/^Kabul/));
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    const onay = within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' });
    fireEvent.click(onay); fireEvent.click(onay);
    expect((await screen.findAllByText(/ORN-GKK-8/)).length).toBeGreaterThan(0);
    expect(gonderilen).toHaveLength(1);
  });
});
