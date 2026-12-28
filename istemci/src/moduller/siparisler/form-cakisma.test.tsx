import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { FormSablonlariCevabi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { SiparisAyrintisi, SiparisFormuMetniCevabi, TeklifAyrintiCevabi, TeklifFormuCevabi, TeklifFormuVerisiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { acikFormSinavi, baskaYerSinavi, baskasiYazarkenKaydet, cakismaSunucusu, type CakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { RfqFormSablonlari } from './RfqFormSablonlari.tsx';
import { SiparisFormuPenceresi } from './SiparisFormuPenceresi.tsx';
import { TeklifFormuAyari } from './TeklifFormuAyari.tsx';
import { TeklifFormuPenceresi } from './TeklifFormuPenceresi.tsx';
import { TeklifProjesiPenceresi } from './TeklifProjesiPenceresi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { SABLONLAR } from './test-ortak.tsx';

// Teklif ve sipariş formunun şablonu, belgeye özel metni ve teklifin projesi düzenlenirken aynı kaydı başkası değiştirir.
vi.mock('./FormOnizleme.tsx', () => ({ FormOnizleme: () => null }));
beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const KISI: Kullanici = { id: 1, ad: 'Deneme Yonetici', islemler: ['ayarlar.yaz', 'siparisler.fiyat-oku', 'siparisler.yaz'] };
const ICERIK = { baslik: 'TEKLİF FORMU', giris: '', sartlar: ['Deneme şart'], imza1: '', imza2: '', alt: '' };
const KURUM = { unvan: 'Deneme Kurum', adres: '', telefon: '', eposta: '', vergi: '' };
const sablon = (id: number, ad: string, varsayilan: boolean) => ({ id, ad, dil: 'tr' as const, tur: 'teklif' as const, varsayilan, icerik: ICERIK, surum: 1 });
const AYAR: TeklifFormuCevabi = { kurum: KURUM, kurumSurum: 1, sablonlar: [sablon(1, 'Standart', true), sablon(2, 'Kısa', false)] };
const SURUM: TeklifAyrintiCevabi['surumler'][number] = {
  surumNo: 1, iskontoOrani: '0.00', teslimGun: 14, terminTarihi: null, odemeKosulu: null, gecerlilik: null, aciklama: null, olusturma: '2026-10-02T09:00:00+03:00',
  fiyatlar: [{ satirId: 11, birimFiyat: '10.0000', iskontoluFiyat: '10.0000', tutar: '400.00', birimFiyati: null }], toplam: '400.00', iskontoOnaylayan: null, iskontoOnayAni: null,
  onay: { gerekir: false, indirim: null, tutar: null }, kdvOrani: null, kdvTutari: null, genelToplam: null,
};
const PROJELER = [{ id: 31, kod: 'ORN-P1', ad: 'ORN bir' }, { id: 32, kod: 'ORN-P2', ad: 'ORN iki' }, { id: 33, kod: 'ORN-P3', ad: 'ORN üç' }] as const;
const TEKLIF: TeklifAyrintiCevabi = {
  id: 21, no: 'TK-2026-0021', durum: 'verildi', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, baslik: 'Deneme', paraBirimi: 'TRY', istenenTarih: null, aciklama: null, not: null,
  kabulSurumu: null, siparisId: null, siparisteSurumNo: null, sonSurumNo: 1, olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, surum: 4, olusturanId: 3, arsiv: null, rfqId: null, rfqNo: null,
  satirlar: [{ id: 11, sira: 1, malzemeNo: null, malzemeKodu: null, malzemeAdi: null, aciklamalar: [], tanim: 'Deneme Mil', birim: 'adet', miktar: '40.000', yerlilikOrani: null, siparisBirimi: null }],
  surumler: [SURUM], kdvSecenekleri: { oranlar: ['20.00'], genel: '20.00' }, proje: PROJELER[0],
};
const FORM_VERISI: TeklifFormuVerisiCevabi = {
  musteri: { ad: 'Deneme Musteri A', adres: null, vergiDairesi: null, vergiNo: null }, araToplam: '400.00', iskontoTutari: '0.00', kdvHaric: '400.00', kdvOrani: '20', kdvTutari: '80.00', genelToplam: '480.00',
  metin: null, surum: 4, hazirlayan: null, musteriReferansi: null,
};
const SIPARIS: SiparisAyrintisi = {
  id: 5, no: 'SS-2026-0005', durum: 'onayli', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, musteriSiparisNo: null, siparisTarihi: '2026-10-01', termin: null, paraBirimi: 'TRY',
  kdvOrani: '20.00', odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null, araToplam: '0.00', kdvTutari: '0.00', genelToplam: '0.00', iptalNedeni: null,
  olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, onayZamani: null, surum: 3, arsiv: null, satirlar: [],
};
const SIPARIS_METNI: SiparisFormuMetniCevabi = { metin: null, surum: 3, degisir: true };
const SIPARIS_AYARI: TeklifFormuCevabi = { ...AYAR, sablonlar: [{ ...sablon(9, 'Sipariş onayı', true), tur: 'siparis' }] };
const metin = (baslik: string) => ({ dil: 'tr' as const, icerik: { ...ICERIK, baslik } });

const CEVAPLAR: Record<string, unknown> = {
  '/oturum': { kullanici: KISI }, '/kurum-logosu': { logo: null }, '/siparisler/teklif-formu': AYAR, '/siparisler/siparis-formu': SIPARIS_AYARI, '/siparisler/5/form-metni': SIPARIS_METNI,
  '/siparisler/teklifler/21': TEKLIF, '/siparisler/teklifler/proje-secenekleri?firmaId=7': { projeler: PROJELER }, '/siparisler/rfq-form-sablonlari': SABLONLAR,
};
const FORM_YOLU = /^\/siparisler\/teklifler\/21\/form\?/;

function kur(ekran: ReactElement, s: Parameters<typeof cakismaSunucusu>[0]): CakismaSunucusu {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    const govde = FORM_YOLU.test(yol) ? FORM_VERISI : CEVAPLAR[yol];
    return new Response(JSON.stringify(govde ?? { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }), { status: govde === undefined ? 404 : 200 });
  }));
  const d = cakismaSunucusu(s);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider>);
  return d;
}
const degistir = (alan: RegExp, deger: string) => { fireEvent.change(screen.getByLabelText(alan), { target: { value: deger } }); };
const bas = (ad: string) => () => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const degeri = (d: string) => () => { screen.getByDisplayValue(d); };

// Form şablonu
const sablonlu = (yeni: Partial<TeklifFormuCevabi>, yaz: RegExp) => async () => {
  const g = { ...AYAR, ...yeni };
  const d = kur(<TeklifFormuAyari />, { oku: (y) => y === '/siparisler/teklif-formu', yeni: g, yaz, yeniSurum: 2, cevap: () => g });
  await screen.findByLabelText(/^Form başlığı/);
  return d;
};
const SABLON_YAZ = /\/sablonlar\/1\/kaydet$/;
const sablonAlani = { yaz: () => { degistir(/^Form başlığı/, 'BENİM BAŞLIĞIM'); }, kaydet: bas('Şablonu kaydet') };
acikFormSinavi('Teklif formu şablonu', {
  ...sablonAlani, gorur: degeri('BAŞKASININ BAŞLIĞI'),
  ac: sablonlu({ sablonlar: [{ ...AYAR.sablonlar[0]!, surum: 2, icerik: { ...ICERIK, baslik: 'BAŞKASININ BAŞLIĞI' } }, AYAR.sablonlar[1]!] }, SABLON_YAZ),
});
// "Varsayılan yap" şablonun metnine dokunmaz ama sürümünü ilerletir.
baskaYerSinavi('Teklif formu şablonu', {
  ...sablonAlani, ac: sablonlu({ sablonlar: [{ ...AYAR.sablonlar[0]!, surum: 2, varsayilan: false }, { ...AYAR.sablonlar[1]!, surum: 2, varsayilan: true }, ].reverse() }, SABLON_YAZ),
});
it('"Varsayılan yap" çakışırsa bildirim çıkar; formun hata kutusu açılmaz, yeniden basınca yazılır', async () => {
  const d = await sablonlu({ sablonlar: [AYAR.sablonlar[0]!, { ...AYAR.sablonlar[1]!, surum: 2 }] }, /\/sablonlar\/2\/varsayilan-yap$/)();
  fireEvent.click(screen.getByRole('button', { name: /^Kısa/ }));
  expect(await baskasiYazarkenKaydet('uyarıdan sonra yeniden Kaydet', d, bas('Varsayılan yap'))).toEqual([409, 200]);
  expect(screen.getByText('Şablonu o sırada başkası değiştirdi. Liste yenilendi; yeniden basın.')).toBeTruthy();
  expect(document.querySelector('.tc-kayit-hatasi')).toBeNull();
});
const KURUM_YAZ = /\/kurum\/kaydet$/;
acikFormSinavi('Teklif formu firma bilgileri', {
  ac: sablonlu({ kurumSurum: 2, kurum: { ...KURUM, unvan: 'Başkasının Ünvanı' } }, KURUM_YAZ),
  yaz: () => { degistir(/^Telefon/, '0000'); }, kaydet: bas('Firma bilgilerini kaydet'), gorur: degeri('Başkasının Ünvanı'),
});

// RFQ form şablonu
const RFQ_SORUSU = /^Ticari şartlar 1: soru/;
acikFormSinavi('RFQ form şablonu', {
  ac: async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T09:00:00+03:00'));
    const [ilk, ...oteki] = SABLONLAR.sablonlar as [FormSablonlariCevabi['sablonlar'][number], ...FormSablonlariCevabi['sablonlar']];
    const bolumler = ilk.icerik.bolumler.map((b, i) => (i === 0 ? { ...b, sorular: b.sorular.map((q, j) => (j === 0 ? { ...q, metin: 'Başkasının sorusu' } : q)) } : b));
    const yeni = { ...SABLONLAR, sablonlar: [{ ...ilk, surum: ilk.surum + 1, icerik: { ...ilk.icerik, bolumler } }, ...oteki] };
    const d = kur(<RfqFormSablonlari />, { oku: (y) => y === '/siparisler/rfq-form-sablonlari', yeni, yaz: /\/rfq-form-sablonlari\/rfq\/kaydet$/, yeniSurum: ilk.surum + 1 });
    await screen.findByLabelText(RFQ_SORUSU);
    return d;
  },
  // Şablon listesi 5 dakika taze sayılır; form daha uzun açık kalır.
  yaz: () => { vi.setSystemTime(new Date('2026-10-20T09:06:00+03:00')); degistir(RFQ_SORUSU, 'Benim sorum'); }, kaydet: bas('Şablonu kaydet'), gorur: degeri('Başkasının sorusu'),
});

// Teklife ve siparişe özel metin
function TeklifSayfasi({ ekran }: { ekran: (t: TeklifAyrintiCevabi) => ReactElement }) {
  const t = useQuery({ queryKey: anahtarlar.teklif(21), queryFn: () => api.get<TeklifAyrintiCevabi>('/siparisler/teklifler/21') });
  return t.data ? ekran(t.data) : null;
}
const teklifMetni = (yeni: Partial<TeklifFormuVerisiCevabi>) => async () => {
  const d = kur(<TeklifSayfasi ekran={(t) => <TeklifFormuPenceresi acik kapat={() => undefined} teklif={t} surum={SURUM} />} />, {
    oku: (y) => y === '/siparisler/teklifler/21' || FORM_YOLU.test(y), yeni: (y: string) => (FORM_YOLU.test(y) ? { ...FORM_VERISI, surum: 5, ...yeni } : { ...TEKLIF, surum: 5 }),
    yaz: /\/21\/form-metni-kaydet$/, yeniSurum: 5, cevap: () => ({ ...TEKLIF, surum: 6 }),
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Formu düzenle' }));
  await screen.findByLabelText(/^Form başlığı/);
  return d;
};
const teklifAlani = { yaz: () => { degistir(/^Form başlığı/, 'BENİM BAŞLIĞIM'); }, kaydet: bas('Bu teklif için kaydet') };
acikFormSinavi('Teklife özel form metni', { ...teklifAlani, ac: teklifMetni({ metin: metin('BAŞKASININ BAŞLIĞI') }), gorur: degeri('BAŞKASININ BAŞLIĞI') });
baskaYerSinavi('Teklife özel form metni', { ...teklifAlani, ac: teklifMetni({}) });

const siparisMetni = (yeni: Partial<SiparisFormuMetniCevabi>) => async () => {
  const d = kur(<SiparisFormuPenceresi acik kapat={() => undefined} siparis={SIPARIS} fiyatGorur />, {
    oku: (y) => y === '/siparisler/5/form-metni', yeni: { ...SIPARIS_METNI, surum: 4, ...yeni }, yaz: /\/5\/form-metni-kaydet$/, yeniSurum: 4, cevap: () => ({ ...SIPARIS_METNI, surum: 5 }),
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Formu düzenle' }));
  await screen.findByLabelText(/^Form başlığı/);
  return d;
};
const siparisAlani = { ...teklifAlani, kaydet: bas('Bu sipariş için kaydet') };
acikFormSinavi('Siparişe özel form metni', { ...siparisAlani, ac: siparisMetni({ metin: metin('BAŞKASININ BAŞLIĞI') }), gorur: degeri('BAŞKASININ BAŞLIĞI') });
baskaYerSinavi('Siparişe özel form metni', { ...siparisAlani, ac: siparisMetni({}) });

// Teklifin projesi
const projeli = (yeni: Partial<TeklifAyrintiCevabi>) => async () => {
  const d = kur(<TeklifSayfasi ekran={(t) => <TeklifProjesiPenceresi acik kapat={() => undefined} teklif={t} />} />, {
    oku: (y) => y === '/siparisler/teklifler/21', yeni: { ...TEKLIF, surum: 5, ...yeni }, yaz: /\/21\/proje$/, yeniSurum: 5,
  });
  await screen.findByRole('option', { name: /ORN-P3/ });
  return d;
};
const projeAlani = { yaz: () => { degistir(/^Proje(?! adı)/, '33'); }, kaydet: () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kaydet' })); } };
acikFormSinavi('Teklifin projesi', { ...projeAlani, ac: projeli({ proje: PROJELER[1] }), gorur: () => { if (screen.getByLabelText<HTMLSelectElement>(/^Proje(?! adı)/).value !== '32') throw new Error('proje yenilenmedi'); } });
baskaYerSinavi('Teklifin projesi', { ...projeAlani, ac: projeli({ aciklama: 'Başkasının notu' }) });
it('Teklifin projesi açıkken bir kalemin projesini başkası değiştirirse onun seçtiği silinmez', async () => {
  const d = await projeli({ satirlar: [{ ...TEKLIF.satirlar[0]!, proje: PROJELER[1] }] })();
  projeAlani.yaz();
  expect(await baskasiYazarkenKaydet('arkada yenilendi', d, projeAlani.kaydet)).toEqual([409]);
});
