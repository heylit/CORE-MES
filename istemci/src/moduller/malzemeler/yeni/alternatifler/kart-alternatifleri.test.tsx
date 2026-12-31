import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { KartAlternatifleriCevabi, KartZarfiCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import type { KatalogKarti } from '../tipler.ts';
import { YETKISIZ, type MalzemeYetkisi } from '../yetki.ts';
import { OKUYAN, YONETICI, json, sunucuKur, yeniIstemci } from '../test-ortak.tsx';
import { KartAlternatifleri } from './KartAlternatifleri.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 3463-1: kart föyündeki Alternatifler bölümü (ORN- örnek veri).
const kart = (no: number, kod: string): KatalogKarti => ({
  kimlik: `k${no}`, no, surum: 1, kayit: { id: `k${no}`, tur: 'hammadde', form: 'cubuk', com: { kod, ad: `ORN çubuk ${kod}`, birim: 'm' } },
} as unknown as KatalogKarti);
const ANA = kart(1, 'ORN-HM-0142');
const KOPYA = kart(2, 'ORN-HM-0988');
const ZARF: KartZarfiCevabi = {
  kart: { no: 1, kod: 'ORN-HM-0142', ad: 'ORN çubuk C45 Ø50', aile: 'metal', sinif: 'celik' },
  zarf: {
    kapali: false, gerekce: null, kapaliKaynak: null, sartliAcik: false, sartliKaynak: null,
    kalite: { istenen: 'C45', acik: true, secenekler: [{ deger: '42CrMo4', tur: 'ust', notu: null }], kaynak: { kapsamTuru: 'kart', kapsam: '1' }, sinir: true },
    durum: { istenen: null, acik: true, secenekler: [], kaynak: null, sinir: false },
    form: 'cubuk', olcu: [{ anahtar: 'd', istenen: 50, enAz: 50, enCok: 55, sinirKaynak: { kapsamTuru: 'kart', kapsam: '1' } }],
    pay: { tur: 'yuzde', deger: 15, enAzMm: 3, kaynak: null },
    boy: { anahtar: 'l', istenen: 3000, uzunKesilir: true, kaynak: null, enAz: null, enCok: null, sinirKaynak: null },
    yuzey: { istenen: null, serbest: false, kaynak: null, secenekler: [], sinir: false },
  },
  kartlar: [3, 4, 5, 6, 7].map((no) => ({
    no, kod: `ORN-HM-01${String(no)}0`, ad: `ORN aday ${String(no)}`, kalite: 'C45', durum: null, form: 'cubuk', olcu: { d: 52, l: 3000 }, sonuc: 'icinde' as const, nedenler: [],
  })),
};
const BOLUM: KartAlternatifleriCevabi = {
  siniri: [
    { id: 11, kapsamTuru: 'kart', kapsam: '1', nitelik: 'kalite', degerler: [{ deger: 'C45', tur: 'tam' }, { deger: '42CrMo4', tur: 'ust' }], alt: null, ust: null, surum: 1 },
    { id: 12, kapsamTuru: 'kart', kapsam: '1', nitelik: 'd', degerler: null, alt: 50, ust: 55, surum: 3 },
  ],
  esdegerler: [], setler: [], secili: [], genisEsik: 50, hesap: '2026-11-22T18:00:00Z',
};
// 3572-1: bir set (iki uyan kart, biri tekil satırlı), bir elle kart, bir önerilmeyen.
const SET: KartAlternatifleriCevabi['setler'][number] = {
  id: 7, ad: 'ORN Kalın çubuk', tur: 'tam', sira: 0, kullanimYerleri: ['talep', 'satin_alma', 'uretim'], notu: 'ORN fazla talaş', genisOnay: false, kosul: { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null }, onaylar: [], onaySayisi: 0, ortakKart: null,
  nitelikler: [{ nitelik: 'form', kip: null, degerler: ['cubuk'], alt: null, ust: null, payAlt: null, payUst: null }, { nitelik: 'd', kip: null, degerler: null, alt: 50, ust: 56, payAlt: null, payUst: null }],
  uyanSayisi: 2, surum: 2, guncelleme: '2026-11-22T18:00:00Z',
  uyanlar: [
    { no: 3, kod: 'ORN-HM-0130', ad: 'ORN aday 3', neden: 'd 52', yeni: true, durum: 'gecer' },
    { no: 4, kod: 'ORN-HM-0140', ad: 'ORN aday 4', neden: 'd 52', yeni: false, durum: 'tekil' },
  ],
};
const SECILI: KartAlternatifleriCevabi['secili'] = [
  { alternatifNo: 4, kod: 'ORN-HM-0140', ad: 'ORN aday 4', iptal: false, onerilmez: false, tur: 'ust', sira: 1, kullanimYerleri: ['talep'], notu: null, setler: [7], kuraldan: true, surum: 1 },
  { alternatifNo: 5, kod: 'ORN-HM-0150', ad: 'ORN aday 5', iptal: false, onerilmez: true, tur: null, sira: null, kullanimYerleri: null, notu: 'ORN sertlik tutmadı', setler: [], kuraldan: true, surum: 2 },
];
const DOLU: KartAlternatifleriCevabi = { ...BOLUM, setler: [SET], secili: SECILI, esdegerler: [{ no: 9, kod: 'ORN-HM-0990', ad: 'ORN kopya' }] };
const yollar = (ek = {}) => ({
  'GET /malzeme-alternatifleri/zarf/1': () => json(200, ZARF),
  'GET /malzeme-alternatifleri/kart/1': () => json(200, BOLUM),
  ...ek,
});
// Sihirbaza gidilirse varılan adres ekrana yazılır (4629: ekle ve düzenle artık gitmez).
function Varis() {
  const k = useLocation();
  return <p data-testid="varis">{`${k.pathname}${k.search} ${String((k.state as { alternatifSeti?: { id: number } } | null)?.alternatifSeti?.id ?? '')}`}</p>;
}
const sar = (icerik: React.ReactNode) => (
  <QueryClientProvider client={yeniIstemci()}><BildirimSaglayici><MemoryRouter initialEntries={['/malzemeler']}>
    <Routes><Route path="/malzemeler" element={icerik} /><Route path="/malzemeler/yeni" element={<Varis />} /></Routes>
  </MemoryRouter></BildirimSaglayici></QueryClientProvider>
);
const ac = (yetki: MalzemeYetkisi) => render(sar(<KartAlternatifleri kart={ANA} kartlar={[ANA, KOPYA]} yetki={yetki} ac={vi.fn()} />));
const TANIM: MalzemeYetkisi = { ...YETKISIZ, oku: true, yaz: true, tanimYaz: true };

const satirKodlari = () => screen.getAllByRole('row').slice(1).map((r) => within(r).queryAllByText(/^ORN-HM-|^ORN Kalın/)[0]?.textContent ?? '');

describe('Kart föyünde alternatifler (3463-1, 3572-1)', () => {
  test('okuyan Ana seti kaynağıyla ve kuraldan gelenleri tek tabloda görür; düzenleme düğmesi yok', async () => {
    sunucuKur(YONETICI, yollar());
    ac({ ...YETKISIZ, oku: true });
    // Kalite kodu harf büyüklüğüyle düz yazılır, tür ayrı rozette.
    expect(await screen.findByText('42CrMo4')).toBeTruthy();
    expect(screen.getByText('üst muadil')).toBeTruthy();
    expect(screen.getByText('50 – 55 mm')).toBeTruthy();
    expect(screen.getByText('Çap')).toBeTruthy();
    expect(screen.getAllByText('Kartın kuralı').length).toBeGreaterThan(0);
    expect(screen.getByText('Alternatifler (5)')).toBeTruthy();
    expect(screen.getAllByText('Kuraldan')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /sınırını düzenle/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kart bağla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Alternatif ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Önerilmesin' })).toBeNull();
  });

  test('kabul sınırları okunamazsa bunu söyler, "kalite yok" demez; Yenile yeniden okur', async () => {
    let dustu = true;
    sunucuKur(YONETICI, yollar({ 'GET /malzeme-alternatifleri/zarf/1': () => (dustu ? json(500, { kod: 'SUNUCU', mesaj: '' }) : json(200, ZARF)) }));
    ac({ ...YETKISIZ, oku: true });
    const kutu = await screen.findByText('Kabul sınırları okunamadı');
    expect(screen.queryByText(/Kartta kalite yok/)).toBeNull();
    dustu = false;
    fireEvent.click(within(kutu.closest<HTMLElement>('[role="alert"]')!).getByRole('button'));
    expect(await screen.findByText('42CrMo4')).toBeTruthy();
  });

  test('K4 sırası: set ve elle kart kullanıcının sırasıyla, kuraldan gelen sete uyanı ve elle ekleneni tekrar etmez, önerilmeyen ve eşdeğer altta', async () => {
    sunucuKur(YONETICI, yollar({ 'GET /malzeme-alternatifleri/kart/1': () => json(200, DOLU) }));
    ac({ ...YETKISIZ, oku: true });
    expect(await screen.findByText('Alternatifler (6)')).toBeTruthy();
    expect(satirKodlari()).toEqual(['ORN Kalın çubuk', 'ORN-HM-0140', 'ORN-HM-0160', 'ORN-HM-0170', 'ORN-HM-0150', 'ORN-HM-0990']);
    expect(screen.getByText('ORN Kalın çubuk setine de uyar; bu satır geçer')).toBeTruthy();
    expect(screen.getByText('Neden: ORN sertlik tutmadı')).toBeTruthy();
    expect(screen.getByText('Hiçbir yerde')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '2 kart uyuyor · 1 yeni' }));
    expect(screen.getByText('tekil satır geçer')).toBeTruthy();
  });

  test('tanım yazan kuraldan geleni nedenle önerilmesin diye işaretler ve önerilmeyeni sürümüyle geri alır', async () => {
    const istekler = sunucuKur(YONETICI, yollar({
      'GET /malzeme-alternatifleri/kart/1': () => json(200, DOLU),
      'POST /malzeme-alternatifleri/secili/onerilmesin': () => json(200, { tamam: true }),
      'POST /malzeme-alternatifleri/secili/kaldir': () => json(200, { tamam: true }),
    }));
    ac(TANIM);
    expect(await screen.findByText('Alternatifler (6)')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Önerilmesin' })[0]!);
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText('Neden'), { target: { value: 'ORN çapak' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Önerilmesin' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/secili/onerilmesin')?.govde).toEqual({ anaNo: 1, alternatifNo: 6, neden: 'ORN çapak' }));
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/secili/kaldir')?.govde).toEqual({ anaNo: 1, alternatifNo: 5, surum: 2 }));
  });

  test('sıra okları bütün sırayı gönderir; elle kart yukarı alınınca setin önüne geçer', async () => {
    const istekler = sunucuKur(YONETICI, yollar({
      'GET /malzeme-alternatifleri/kart/1': () => json(200, DOLU), 'POST /malzeme-alternatifleri/sira': () => json(200, { tamam: true }),
    }));
    ac(TANIM);
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-HM-0140 yukarı' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/sira')?.govde).toEqual({
      anaNo: 1, ogeler: [{ tur: 'kart', no: 4 }, { tur: 'set', no: 7 }],
    }));
  });

  test('4629: Alternatif ekle ve Düzenle sihirbaza gitmez, tek ekran formu pencerede açar; Düzenle formu dolu açar', async () => {
    sunucuKur(YONETICI, yollar({
      'GET /malzeme-alternatifleri': () => json(200, { kurallar: [], kaliteMuadilleri: [], durumMuadilleri: [] }),
      'GET /malzeme-alternatifleri/kart/1': () => json(200, { ...BOLUM, setler: [SET] }),
    }));
    ac(TANIM);
    expect(screen.queryByRole('button', { name: 'Boş alternatif kartı' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Alternatif ekle' }));
    const yeni = await screen.findByRole('dialog', { name: 'Alternatif ekle' });
    expect(await within(yeni).findByRole('group', { name: 'Kalite' })).toBeTruthy();
    expect(within(yeni).queryByRole('button', { name: 'Malzeme' })).toBeTruthy();
    expect(screen.queryByTestId('varis')).toBeNull();
    cleanup();
    ac(TANIM);
    fireEvent.click(await screen.findByRole('button', { name: 'ORN Kalın çubuk düzenle' }));
    const duzen = await screen.findByRole('dialog', { name: 'Alternatifi değiştir' });
    expect(((await within(duzen).findByLabelText('En az (mm)')) as HTMLInputElement).value).toBe('50');
    expect(((within(duzen).getByLabelText('En çok (mm)')) as HTMLInputElement).value).toBe('56');
    expect(screen.queryByTestId('varis')).toBeNull();
  });

  test('3593: uyanı olmayan alternatif kartı sınır olarak gider yazar; Kopyala aynı formdaki kartlara gönderir', async () => {
    const bos = { ...SET, uyanSayisi: 0, uyanlar: [] };
    const istekler = sunucuKur(YONETICI, yollar({
      'GET /malzeme-alternatifleri/kart/1': () => json(200, { ...BOLUM, setler: [bos] }),
      'POST /malzeme-alternatifleri/setler/7/kopyala': () => json(200, { kopyalar: [{ hedefNo: 2, id: 9, uyanSayisi: 0 }] }),
    }));
    ac(TANIM);
    expect(await screen.findByText('Uyan kart yok; teklif ve siparişe sınır olarak gider.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Kalın çubuk başka malzemelere kopyala' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByLabelText(/ORN-HM-0988/));
    fireEvent.click(within(pencere).getByRole('button', { name: '1 karta kopyala' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/setler/7/kopyala')?.govde).toEqual({ surum: 2, hedefler: [{ no: 2, surum: 1 }], genisOnay: false }));
  });

  test('hammadde dışı kartta Set ekle kapalı ve nedenli; Kart ekle sınır dışı kartı uyarıyla ekler', async () => {
    const sarf = { ...ANA, kayit: { ...ANA.kayit, tur: 'sarf' } } as unknown as KatalogKarti;
    const istekler = sunucuKur(YONETICI, yollar({ 'POST /malzeme-alternatifleri/secili/kaydet': () => json(200, { tamam: true }) }));
    render(sar(<KartAlternatifleri kart={sarf} kartlar={[sarf, KOPYA]} yetki={TANIM} ac={vi.fn()} />));
    expect(((await screen.findByRole('button', { name: 'Alternatif ekle' })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/alternatif kartı kurulamaz/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Kart ekle' })[0]!);
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: /ORN-HM-0988/ }));
    expect(within(pencere).getByText(/kabul sınırının dışında/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şartlı' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Ekle' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/secili/kaydet')?.govde).toEqual({
      anaNo: 1, alternatifNo: 2, tur: 'sartli', kullanimYerleri: ['talep', 'satin_alma', 'uretim'], notu: null,
    }));
  });

  test('tanım yazan ölçü aralığını sürümüyle kaydeder', async () => {
    const istekler = sunucuKur(YONETICI, yollar({ 'POST /malzeme-alternatifleri/siniri/kaydet': () => json(200, { tamam: true }) }));
    ac(TANIM);
    fireEvent.click(await screen.findByRole('button', { name: 'Çap sınırını düzenle' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText('En çok (mm)'), { target: { value: '56,5' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/siniri/kaydet')?.govde).toEqual({
      kapsamTuru: 'kart', kapsam: '1', nitelik: 'd', degerler: null, alt: 50, ust: 56.5, surum: 3,
    }));
  });

  test('kartın sınırında harf, belirsiz nokta ve ters aralık alanda durur, boş uç gibi gitmez', async () => {
    const istekler = sunucuKur(YONETICI, yollar({ 'POST /malzeme-alternatifleri/siniri/kaydet': () => json(200, { tamam: true }) }));
    ac(TANIM);
    fireEvent.click(await screen.findByRole('button', { name: 'Çap sınırını düzenle' }));
    const p = within(await screen.findByRole('dialog'));
    const giden = () => istekler.filter((i) => i.yol === '/malzeme-alternatifleri/siniri/kaydet');
    for (const [kutu, metin, hatali] of [['En çok (mm)', 'abc', 'En çok (mm)'], ['En çok (mm)', '1.250', 'En çok (mm)'], ['En çok (mm)', '40', 'En az (mm)']] as const) {
      fireEvent.change(p.getByLabelText(kutu), { target: { value: metin } });
      fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
      expect(p.getByLabelText(hatali).getAttribute('aria-invalid'), metin).toBe('true');
    }
    expect(giden()).toEqual([]);
    fireEvent.change(p.getByLabelText('En çok (mm)'), { target: { value: '' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(giden().map((i) => i.govde)).toMatchObject([{ alt: 50, ust: null }]));
  });

  test('kartın sınırı sürümüyle kaldırılır; şartlı kart rozetle, kapalı zarf notla görünür', async () => {
    const zarf = { ...ZARF, zarf: { ...ZARF.zarf!, kapali: true, gerekce: 'ORN gerekçe' }, kartlar: [{ ...ZARF.kartlar[0]!, sonuc: 'sartli' as const, nedenler: ['Kalite şartlı'] }] };
    const istekler = sunucuKur(YONETICI, yollar({
      'GET /malzeme-alternatifleri/zarf/1': () => json(200, zarf),
      'POST /malzeme-alternatifleri/siniri/12/kaldir': () => json(200, { tamam: true }),
    }));
    ac(TANIM);
    expect(await screen.findByText(/Alternatif kapalı/)).toBeTruthy();
    expect(screen.getAllByText('Şartlı').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Çap sınırını düzenle' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kartın sınırını kaldır' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/siniri/12/kaldir')?.govde).toEqual({ surum: 3 }));
  });

  test('eşdeğer kart onay penceresiyle bağlanır', async () => {
    const istekler = sunucuKur(YONETICI, yollar({ 'POST /malzeme-alternatifleri/esdeger/bagla': () => json(200, { tamam: true }) }));
    ac(TANIM);
    fireEvent.change(await screen.findByLabelText('Eşdeğer kartın kodu (aynı malzeme, farklı kart)'), { target: { value: 'ORN-HM-0988' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kart bağla' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/birbirinin yerine sınırsız kabul edilir/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bağla' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/esdeger/bagla')?.govde).toEqual({ kartNo: 1, esdegerNo: 2 }));
  });
});

// 4280 D6a: koşullu set; Nerede altında koşul özeti, kullanım izi (onay ayrıntısı yalnız tanım yazana).
const ONAY: KartAlternatifleriCevabi['setler'][number]['onaylar'][number] = {
  id: 31, setId: 7, firmaId: 3, firmaAd: 'ORN Firma', mamulNo: null, mamulKod: null, onayNo: 'ORN-ONAY-1', baslangic: '2026-12-01', bitis: null,
  miktarSiniri: 100, ozet: 'ORN özet', ozetDegisti: false, iptalZamani: null, surum: 1,
};
const KOSULLU = { ...SET, kosul: { kosullar: [{ tur: 'musteri' as const, mamulNo: null, firmaId: 3, operasyon: null, ad: 'ORN Firma' }], ekIslem: null, onayGerekir: true, bitis: null, miktarSiniri: null }, onaylar: [ONAY], onaySayisi: 1 };
const IZ = {
  setId: 7, toplam: '17.5', satirlar: [
    { emirId: 41, emirNo: 'ORN-UE-0041', anaKod: 'ORN-HM-0142', alternatifKod: 'ORN-HM-0130', onayId: 31, kullanim: '12', kaynak: 'emir', zaman: '2026-12-02T08:00:00Z' },
    { emirId: 42, emirNo: 'ORN-UE-0042', anaKod: 'ORN-HM-0142', alternatifKod: 'ORN-HM-0130', onayId: null, kullanim: '5.5', kaynak: 'satın alma', zaman: '2026-12-03T08:00:00Z' },
  ],
};

describe('Kart föyünde koşul özeti ve kullanım izi (4280 D6a)', () => {
  test('Nerede altında koşul özeti ve onay sayısı; Kullanım izi emir listesini onay numarasıyla açar', async () => {
    const istekler = sunucuKur(YONETICI, yollar({
      'GET /malzeme-alternatifleri/kart/1': () => json(200, { ...BOLUM, setler: [KOSULLU] }),
      'GET /uretim-emirleri/alternatif-kullanimlari': () => json(200, IZ),
    }));
    ac(TANIM);
    const ozet = await screen.findByText('müşteri ORN Firma · müşteri onayıyla · 1 müşteri onayı');
    expect(ozet.getAttribute('data-alan')).toBe('kosul-ozeti');
    // İz kapalıyken sorgu gitmez.
    expect(istekler.some((i) => i.yol.startsWith('/uretim-emirleri/alternatif-kullanimlari'))).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Kullanım izi' }));
    expect(await screen.findByText('2 emirde kullanıldı · toplam 17,5')).toBeTruthy();
    expect(istekler.find((i) => i.yol.startsWith('/uretim-emirleri/alternatif-kullanimlari'))?.yol).toBe('/uretim-emirleri/alternatif-kullanimlari?setId=7');
    const liste = screen.getByRole('list', { name: 'Kullanım izi' });
    expect(within(liste).getByText('ORN-UE-0041')).toBeTruthy();
    expect(within(liste).getByText(/ORN-HM-0142 yerine ORN-HM-0130 · 12 · onay ORN-ONAY-1 · emir · 02.12.2026 \d{2}:\d{2}$/)).toBeTruthy();
    expect(within(liste).getByText(/5,5 · satın alma/).textContent).not.toMatch(/onay/);
  });

  test('kullanılmamış sette iz "Henüz kullanılmadı" der', async () => {
    sunucuKur(YONETICI, yollar({
      'GET /malzeme-alternatifleri/kart/1': () => json(200, { ...BOLUM, setler: [SET] }),
      'GET /uretim-emirleri/alternatif-kullanimlari': () => json(200, { setId: 7, toplam: '0', satirlar: [] }),
    }));
    ac(TANIM);
    fireEvent.click(await screen.findByRole('button', { name: 'Kullanım izi' }));
    expect(await screen.findByText('Henüz kullanılmadı.')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Kullanım izi' })).toBeNull();
  });

  test('onay ayrıntısını görmeyen okuyan yalnız onay sayısını görür; Kullanım izi düğmesi yok (d3-1)', async () => {
    const istekler = sunucuKur(OKUYAN, yollar({
      'GET /malzeme-alternatifleri/kart/1': () => json(200, { ...BOLUM, setler: [{ ...KOSULLU, onaylar: [] }] }),
    }));
    ac({ ...YETKISIZ, oku: true });
    expect(await screen.findByText(/1 müşteri onayı/)).toBeTruthy();
    expect(screen.queryByText('ORN-ONAY-1')).toBeNull();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('button', { name: 'Kullanım izi' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/uretim-emirleri/alternatif-kullanimlari'))).toBe(false);
  });
});

acikFormSinavi('Kabul sınırı penceresi', {
  ac: async () => {
    sunucuKur(YONETICI, yollar());
    // Sınır iki okumadan gelir: değerler zarftan, sürüm kartın sınırlarından.
    const yeniZarf: KartZarfiCevabi = { ...ZARF, zarf: { ...ZARF.zarf!, olcu: [{ ...ZARF.zarf!.olcu[0]!, enCok: 58 }] } };
    const zarf = cakismaSunucusu({ oku: (y) => y === '/malzeme-alternatifleri/zarf/1', yeni: yeniZarf, yaz: /asla$/, yeniSurum: 0 });
    const d = cakismaSunucusu({
      oku: (y) => y === '/malzeme-alternatifleri/kart/1', yeni: { ...BOLUM, siniri: [BOLUM.siniri[0]!, { ...BOLUM.siniri[1]!, ust: 58, surum: 4 }] }, yaz: /siniri\/kaydet$/, yeniSurum: 4,
    });
    ac(TANIM);
    fireEvent.click(await screen.findByRole('button', { name: 'Çap sınırını düzenle' }));
    return { istekler: d.istekler, get okunan() { return Math.min(d.okunan, zarf.okunan); }, baskasiYazar: () => { zarf.baskasiYazar(); d.baskasiYazar(); } };
  },
  yaz: () => { fireEvent.change(screen.getByLabelText('En az (mm)'), { target: { value: '49' } }); },
  kaydet: () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kaydet' })); },
  gorur: () => { expect(screen.getByLabelText<HTMLInputElement>('En çok (mm)').value).toBe('58'); },
});
