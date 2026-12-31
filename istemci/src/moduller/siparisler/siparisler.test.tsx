import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ESKI_SURUM_NEDENI, type HataGovdesi } from '#paylasilan/hata.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { LogoRozetCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { SiparisCarpaniCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { Proje, SiparisProjeleriCevabi } from '#paylasilan/sozlesme/projeler.ts';
import type { SiparisAcilisiCevabi } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import type { TeklifBelgeleriCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { SiparisAkisiCevabi, SiparisAsamalariCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type {
  AtolyeTaslaklariCevabi, BirimSecenekleriCevabi, MalzemeSecenekleriCevabi, PlanTaslaklariCevabi, Siparis, SiparisAyrintisi, SiparisListeSatiri, SiparisDonusumCevabi, SiparisRevizyonlariCevabi, Teklif, TeklifAyrintiCevabi, TeklifAyrintisi,
  OdemeSecenekleriCevabi,
  TeklifProjeSecenekleriCevabi,
} from '#paylasilan/sozlesme/siparisler.ts';
import type { BirlesikSiparisCevabi, BirlesikTeklifCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { kirliAdlar } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { sahteHesap } from '../../ortak/veri/gorunum-test-ortak.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { komutlar } from './komutlar.ts';
import { rotalar } from './rotalar.tsx';
import { ESKI_SURUM_ILETISI } from './yazma.ts';
import type { KagitVerisi } from './siparis-pdf.ts';
import { kayittanKagit } from './pdf-sutunu.tsx';

// Sipariş PDF'i ortak belge parçasıyla basılır; ekran testi yalnız formdaki değerlerin indirmeye gittiğini ölçer (belge siparis-pdf.test.ts).
const pdf = vi.hoisted(() => ({ indir: vi.fn<(v: KagitVerisi) => Promise<void>>(() => Promise.resolve()), klasore: vi.fn<(v: KagitVerisi) => void>() }));
vi.mock('./siparis-pdf.ts', async (asil) => {
  const gercek = await asil<{ siparisPdf: (v: KagitVerisi, id?: number | null) => Promise<Uint8Array> }>();
  return { ...gercek, siparisPdfIndir: pdf.indir, siparisPdf: (v: KagitVerisi, id?: number | null) => { pdf.klasore(v); return gercek.siparisPdf(v, id); } };
});
// 4457: sipariş onayı Carlito ile basılır (yerleşik yazı tipinde Türkçe harf yok); dosya depodan okunur.
vi.mock('../../ortak/pdf/yazi-tipi.ts', async () => {
  const { testFormYaziTipleri } = await import('./test-yazi-tipi.ts');
  return { yaziTipleriniYukle: () => Promise.resolve('yerlesik'), formYaziTipleriniYukle: () => Promise.resolve(testFormYaziTipleri()) };
});

const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku'];
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: KOK };
const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: [...KOK, 'siparisler.yaz'] };
const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yonetici', islemler: [...KOK, 'siparisler.yaz', 'siparisler.onayla', 'siparisler.fiyat-oku', 'finans.maliyet-oku'] };
// 180: fiyatı yalnız fiyat-oku olan görür ve girer; yetkisiz okuyana sunucu fiyat alanlarını boş döner.
const FIYAT_OKUYUCU: Kullanici = { ...OKUYUCU, islemler: [...KOK, 'siparisler.fiyat-oku'] };
const FIYATCI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'siparisler.fiyat-oku'] };

const SIPARIS_TASLAK = {
  id: 5, no: 'SS-2026-0005', durum: 'taslak', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, musteriSiparisNo: 'DM-100',
  siparisTarihi: '2026-10-01', termin: '2026-10-30', paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: '30 gün vadeli', aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null,
  araToplam: '1250.00', kdvTutari: '250.00', genelToplam: '1500.00', iptalNedeni: null,
  olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, onayZamani: null, surum: 2, arsiv: null,
} satisfies Siparis;
const SIPARIS_ONAYLI = { ...SIPARIS_TASLAK, id: 6, no: 'SS-2026-0006', durum: 'onayli', musteriSiparisNo: null, firmaAd: 'Deneme Musteri B', firmaId: 8, onayZamani: '2026-10-02T10:00:00+03:00' } satisfies Siparis;
// 4763: liste siparişleri ve eksiği yüzünden bekleyen Logo belgelerini birlikte taşır; buradaki satırların hepsi sipariş.
const listeSatiri = <S extends SiparisListeSatiri>(s: S) => ({ ...s, kaynak: 'core' as const, eksik: null });
const SIPARIS_LISTESI = {
  satirlar: [listeSatiri(SIPARIS_TASLAK), listeSatiri(SIPARIS_ONAYLI)], toplam: 2, sayfa: 1, sayfaBoyu: 50, kumeler: [], senkronOncesi: 0,
} satisfies BirlesikSiparisCevabi;
const SATIR = {
  id: 50, sira: 1, malzemeNo: 31, malzemeKodu: 'DNM-001', malzemeAdi: 'Deneme Braket', aciklamalar: ['Deneme aciklama 1', 'Deneme aciklama 2'], birim: 'adet', miktar: '100', birimFiyat: '12.5000',
  tutar: '1250.00', termin: null, aciklama: null, partiler: [], karsilama: 'uret' as const, emreBagli: false, revizyon: null, eskiRevizyonGerekcesi: null, siparisBirimi: null,
};
const AYRINTI_TASLAK = { ...SIPARIS_TASLAK, satirlar: [SATIR] } satisfies SiparisAyrintisi;
const AYRINTI_ONAYLI = { ...AYRINTI_TASLAK, durum: 'onayli', onayZamani: '2026-10-02T10:00:00+03:00', surum: 3 } satisfies SiparisAyrintisi;

const TEKLIF_SATIR = { id: 11, sira: 1, malzemeNo: null, malzemeKodu: null, malzemeAdi: null, aciklamalar: [] as string[], tanim: 'Deneme Mil 20mm', birim: null, miktar: '40', yerlilikOrani: null, siparisBirimi: null };
const TEKLIF = {
  id: 21, no: 'TK-2026-0021', durum: 'verildi', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, baslik: 'Deneme braket ihtiyacı', paraBirimi: 'TRY',
  istenenTarih: '2026-11-15', aciklama: 'Deneme açıklaması', not: null, kabulSurumu: null, siparisId: null, sonSurumNo: 1,
  olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, surum: 4, olusturanId: 3, arsiv: null, rfqId: null, rfqNo: null,
} satisfies Teklif;
// 4935: onay isteyen sürüm.
const ONAY_ISTER = { gerekir: true, indirim: null, tutar: null };
const SURUM_1 = {
  surumNo: 1, iskontoOrani: '10.00', teslimGun: 14, terminTarihi: null, odemeKosulu: '30 gün', gecerlilik: '2099-01-01', aciklama: 'Kaplama dahil',
  olusturma: '2026-10-02T09:00:00+03:00',
  fiyatlar: [{ satirId: 11, birimFiyat: '10.0000', iskontoluFiyat: '9.0000', tutar: '360.00', birimFiyati: null }], toplam: '360.00',
  iskontoOnaylayan: null, iskontoOnayAni: null, onay: { gerekir: false, indirim: null, tutar: null }, kdvOrani: null, kdvTutari: null, genelToplam: null,
};
const KDV_SECENEKLERI = { oranlar: ['0.00', '1.00', '10.00', '20.00'], genel: '20.00' };
const TEKLIF_VERILDI = { ...TEKLIF, siparisteSurumNo: null, kdvSecenekleri: KDV_SECENEKLERI, satirlar: [TEKLIF_SATIR], surumler: [SURUM_1] } satisfies TeklifAyrintisi;
const TEKLIF_YENI = { ...TEKLIF, siparisteSurumNo: null, kdvSecenekleri: KDV_SECENEKLERI, durum: 'yeni', sonSurumNo: null, satirlar: [TEKLIF_SATIR], surumler: [] } satisfies TeklifAyrintisi;
const TEKLIF_KABUL = { ...TEKLIF_VERILDI, durum: 'kabul', kabulSurumu: 1, surum: 5 } satisfies TeklifAyrintisi;
// Sunucunun fiyat yetkisi olmayana döndüğü biçim.
const AYRINTI_FIYATSIZ = { ...AYRINTI_TASLAK, araToplam: null, kdvTutari: null, genelToplam: null, satirlar: [{ ...SATIR, birimFiyat: null, tutar: null }] } satisfies SiparisAyrintisi;
const TEKLIF_FIYATSIZ = {
  ...TEKLIF_VERILDI, surumler: [{ ...SURUM_1, iskontoOrani: null, toplam: null, kdvTutari: null, genelToplam: null, fiyatlar: [{ satirId: 11, birimFiyat: null, iskontoluFiyat: null, tutar: null, birimFiyati: null }] }],
} satisfies TeklifAyrintiCevabi;
const TEKLIF_LISTESI = { satirlar: [{ ...TEKLIF, kaynak: 'core', eksik: null }], toplam: 1, sayfa: 1, sayfaBoyu: 50, kumeler: [], senkronOncesi: 0 } satisfies BirlesikTeklifCevabi;

const FIRMALAR = {
  firmalar: [
    { id: 7, kod: 'M-7', ad: 'Deneme Musteri A', tur: 'musteri', paraBirimi: 'TRY', vadeGunu: 30 },
    { id: 8, kod: null, ad: 'Deneme Musteri B', tur: 'ikisi', paraBirimi: 'TRY', vadeGunu: null },
  ],
} satisfies FirmaSecimCevabi;
// Satılan türlerin süzgeci sunucudadır; seçici gelen satırları olduğu gibi gösterir.
const MALZEMELER = {
  satirlar: [{ no: 31, kod: 'DNM-001', ad: 'Deneme Braket', tur: 'mamul', birim: 'adet', aciklamalar: ['Deneme aciklama 1'], yerlilikOrani: '62.50', revizyon: null }, { no: 32, kod: 'DNM-002', ad: 'Deneme Mil', tur: 'mamul', birim: 'adet', aciklamalar: [], yerlilikOrani: null, revizyon: null }],
  toplam: 2, sayfa: 1, sayfaBoyu: 50,
} satisfies MalzemeSecenekleriCevabi;

// 3400-2: Logo karşılığı olan birimler listelenir; karşılığı olmayan (mt) gösterilmez.
const BIRIMLER = { birimler: [{ kod: 'adet', logo: 'ADET' }, { kod: 'kg', logo: 'KG' }, { kod: 'mt', logo: null }] } satisfies BirimSecenekleriCevabi;

// 3272: onayda açılacak proje ve emirler (Üretim Emirleri'nin cevabı); bir kalem rotalı, biri rota bekler, biri üretilmez.
const ACILIS_SATIRI = {
  kalemId: 50, kalemSira: 1, partiId: null, malzemeNo: 31, malzemeKodu: 'DNM-001', malzemeAdi: 'Deneme Braket', emirTuru: 'seri', adet: 100,
  teslim: '2026-10-30', rota: { ad: 'Standart', harf: 'B' }, emir: null, atlama: null,
} satisfies SiparisAcilisiCevabi['satirlar'][number];
const ACILIS = {
  acik: true, adayProjeler: [], proje: { id: null, kod: 'SS_2026_0005', ad: 'Deneme Musteri A SS-2026-0005', bitis: '2026-10-30' },
  satirlar: [
    ACILIS_SATIRI,
    { ...ACILIS_SATIRI, kalemId: 51, kalemSira: 2, malzemeNo: 32, malzemeKodu: 'DNM-002', malzemeAdi: 'Deneme Mil', adet: 5, rota: null },
    { ...ACILIS_SATIRI, kalemId: 52, kalemSira: 3, malzemeNo: 33, malzemeKodu: 'DNM-003', malzemeAdi: 'Deneme Civata', adet: 8, rota: null, atlama: 'uretilmez' },
  ],
  eksikIslemler: [],
  geriAlmaUyarilari: [],
} satisfies SiparisAcilisiCevabi;

// 195 a: elle çarpan Plan uçlarında; kayıt yoksa geçerli null.
const CARPAN_YOK = { siparisId: 5, gecerli: null, gecmis: [] } satisfies SiparisCarpaniCevabi;
const CARPAN_KAYDI = { carpan: 1.5, gerekce: 'Deneme gerekce', kisiId: 4, kisiAdi: 'Deneme Planlamaci', zaman: '2026-10-03T09:00:00+03:00' };
const CARPAN_VAR = {
  siparisId: 5, gecerli: CARPAN_KAYDI, gecmis: [CARPAN_KAYDI, { ...CARPAN_KAYDI, carpan: 1.2, gerekce: 'Ilk deneme', zaman: '2026-10-02T09:00:00+03:00' }],
} satisfies SiparisCarpaniCevabi;
const PLANLAMACI: Kullanici = { id: 4, ad: 'Deneme Planlamaci', islemler: [...KOK, 'plan.yaz', 'siparisler.termin-onayla', 'finans.maliyet-oku'] };

// 4341: ödeme çeşitleri ve yöntemleri (Ayarlar > Siparişler); adlar sunucunun ilk listesiyle aynı.
const odemeSecenegi = (id: number, tur: 'cesit' | 'yontem', ad: string, vadeli = false) => ({ id, tur, ad, vadeli, aktif: true, sira: id, surum: 1 });
const ODEME_SECENEKLERI = {
  secenekler: [
    odemeSecenegi(1, 'cesit', 'Şimdi peşin'), odemeSecenegi(2, 'cesit', 'Terminde peşin'), odemeSecenegi(3, 'cesit', 'Terminden itibaren', true),
    odemeSecenegi(4, 'cesit', 'Şimdiden itibaren', true), odemeSecenegi(5, 'yontem', 'Açık hesap'), odemeSecenegi(6, 'yontem', 'Çek'),
    odemeSecenegi(7, 'yontem', 'Nakit'), odemeSecenegi(8, 'yontem', 'Havale / EFT'),
  ],
} satisfies OdemeSecenekleriCevabi;
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const hata = (durum: number, govde: HataGovdesi) => json(durum, govde);

interface Istek { yontem: string; yol: string; govde: unknown; baslik: Record<string, string> }
type Ozel = (yontem: string, yol: string, govde: unknown) => Response | Promise<Response> | undefined;

function sunucuKur(kullanici: Kullanici, ozel: Ozel = () => undefined) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde, baslik: (secenek?.headers ?? {}) as Record<string, string> });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    const oz = ozel(yontem, yol, govde);
    if (oz) return oz;
    if (yontem === 'GET') {
      if (yol.startsWith('/siparisler/teklifler/birlesik?')) return json(200, TEKLIF_LISTESI);
      if (yol === '/siparisler/teklifler/21') return json(200, TEKLIF_VERILDI);
      if (yol.startsWith('/siparisler/birlesik?')) return json(200, SIPARIS_LISTESI);
      if (yol === '/siparisler/5') return json(200, AYRINTI_TASLAK);
      if (yol === '/siparisler/6') return json(200, AYRINTI_ONAYLI);
      if (yol.startsWith('/musteri-tedarikci/firmalar/secim')) return json(200, FIRMALAR);
      if (yol.startsWith('/siparisler/malzeme-secenekleri')) return json(200, MALZEMELER);
      if (yol === '/siparisler/birim-secenekleri') return json(200, BIRIMLER);
      if (yol === '/siparisler/odeme-secenekleri') return json(200, ODEME_SECENEKLERI);
      if (yol === '/siparisler/teklif-onay-siniri') return json(200, { tutar: null, paraBirimi: 'TRY' });
      if (/^\/plan\/siparisler\/\d+\/carpan$/.test(yol)) return json(200, CARPAN_YOK);
      if (yol === '/uretim-emirleri/siparis-acilisi/5') return json(200, ACILIS);
      if (/^\/siparisler\/\d+\/surumler$/.test(yol)) return json(200, { revizyonlar: [] } satisfies SiparisRevizyonlariCevabi);
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}

// 3400-1: müşteri kutusuna yazılır, açılan listeden seçilir.
async function musteriSec(ad = 'Deneme Musteri A') {
  const kutu = await screen.findByRole('combobox', { name: /^Müşteri/ });
  fireEvent.focus(kutu);
  fireEvent.change(kutu, { target: { value: 'Deneme' } });
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(ad) }));
}

// Sipariş kaleminin kartı tek kutudan aranıp seçilir; ayrı pencere yoktur.
async function kartSec(ad = 'Deneme Braket', sira = 1) {
  const kutu = screen.getByRole('combobox', { name: new RegExp(`^Kalem ${String(sira)} malzeme adı`) });
  fireEvent.focus(kutu);
  fireEvent.change(kutu, { target: { value: 'Deneme' } });
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(ad) }));
}

// 4423: kalemin ikincil alanları (termin bağlantısı, üretim çeşidi, takvim, bağlı rozeti) satırın kapalı ayrıntısındadır.
function ayrintiAc(sira = 1) { fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Kalem ${String(sira)} ayrıntı`) })); }

// 5045: arama tablonun üstündeki kutudadır ve sunucuda bütün kayıtlarda arar.
async function ustteAra(liste: 'Siparişlerde' | 'Tekliflerde', deger: string) {
  fireEvent.change(await screen.findByRole('searchbox', { name: `${liste} ara` }), { target: { value: deger } });
}
// Sütun menüsünü açıp süzgeç kutusuna yazar (yüklü sayfada süzer).
async function sutunAra(sutun: string, deger: string) {
  fireEvent.click(await screen.findByRole('button', { name: `${sutun} sütunu` }));
  fireEvent.change(screen.getByRole('searchbox', { name: `${sutun} süzgeci` }), { target: { value: deger } });
  fireEvent.keyDown(screen.getByRole('searchbox', { name: `${sutun} süzgeci` }), { key: 'Enter' });
}

function Arama() { return <p data-testid="arama" hidden>{useLocation().search}</p>; }
// Tarayıcının geri ve ileri tuşları: bellek yönlendiricisinin geçmişinde gezer.
function Gecmis() {
  const git = useNavigate();
  return (
    <p hidden>
      <button type="button" data-testid="geri" onClick={() => { void git(-1); }} />
      <button type="button" data-testid="ileri" onClick={() => { void git(1); }} />
    </p>
  );
}

function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Arama />
          <Gecmis />
          <Routes>
            {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

const oturumCozuldu = async (istekler: Istek[]) => {
  await waitFor(() => expect(istekler.map((i) => i.yol)).toContain('/oturum'));
  await new Promise((coz) => setTimeout(coz, 20));
};
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');
// 4457 D5: sipariş içi sekmeli; ikincil işlemler başlıktaki "Diğer işlemler" menüsündedir.
const sekmeAc = async (ad: string) => { fireEvent.click(await screen.findByRole('tab', { name: new RegExp(`^${ad}`) })); };
const menuDugmesi = () => screen.queryByRole('button', { name: /: diğer işlemler$/ });
async function menudenSec(ad: string) {
  fireEvent.click(await screen.findByRole('button', { name: /: diğer işlemler$/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: ad }));
}
// Menü yoksa (yetkisiz ya da işlem yok) öğe de yoktur; varsa açılıp öğeler okunur.
function menuOgeleri(): string[] {
  const d = menuDugmesi();
  if (d === null) return [];
  fireEvent.click(d);
  const adlar = screen.queryAllByRole('menuitem').map((o) => o.textContent ?? '');
  fireEvent.click(d);
  return adlar;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Satış siparişleri listesi', () => {
  it('sipariş no, firma, termin, tutar ve durum görünür; açık siparişte kalan gün yazılır', async () => {
    const istekler = sunucuKur(FIYAT_OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    const satir = within(screen.getAllByRole('row').find((s) => s.textContent?.includes('SS-2026-0005'))!);
    expect(satir.getByText('DM-100')).toBeTruthy();
    expect(satir.getByText('Deneme Musteri A')).toBeTruthy();
    expect(satir.getByText('30.10.2026')).toBeTruthy();
    expect(satir.getByText('1.500,00 TRY')).toBeTruthy();
    expect(satir.getByText('Taslak')).toBeTruthy();
    expect(satir.getByText(/gün (kaldı|gecikti)|bugün/)).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/siparisler/birlesik?'))).toBe(true);
  });

  it('3768: Firma kodu (bizim kodumuz) sütunu yalnız görünen bir satırda kod varken çizilir; teklif listesi de aynı', async () => {
    const kodlu = { ...SIPARIS_LISTESI, satirlar: [listeSatiri({ ...SIPARIS_TASLAK, firmaKodu: 'ORN' }), listeSatiri(SIPARIS_ONAYLI)] } satisfies BirlesikSiparisCevabi;
    let kodVar = false;
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => {
      if (yontem === 'GET' && yol.startsWith('/siparisler/birlesik?') && kodVar) return json(200, kodlu);
      if (yontem === 'GET' && yol.startsWith('/siparisler/teklifler/birlesik?')) return json(200, TEKLIF_LISTESI);
      return undefined;
    });
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    expect(screen.queryByRole('columnheader', { name: 'Firma kodu' })).toBeNull();
    cleanup();
    kodVar = true;
    ac('/siparisler');
    expect(await screen.findByRole('columnheader', { name: 'Firma kodu' })).toBeTruthy();
    expect(screen.getByText('ORN')).toBeTruthy();
    cleanup();
    ac('/siparisler/teklifler');
    await screen.findByText('Deneme braket ihtiyacı');
    expect(screen.queryByRole('columnheader', { name: 'Firma kodu' })).toBeNull();
  });

  it('fiyat yetkisi olmayan listede tutar sütununu görmez (180)', async () => {
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol.startsWith('/siparisler/birlesik?')
      ? json(200, { ...SIPARIS_LISTESI, satirlar: SIPARIS_LISTESI.satirlar.map((x) => ({ ...x, araToplam: null, kdvTutari: null, genelToplam: null })) })
      : undefined));
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: /Tutar/ })).toBeNull());
    expect(screen.getByText('Deneme Musteri A')).toBeTruthy();
  });

  it('durum sekmesi ve arama isteğe süzgeç olarak gider; Tümü durum göndermez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    fireEvent.click(screen.getByRole('tab', { name: 'Onaylı' }));
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/siparisler/birlesik?') && i.yol.includes('durum=onayli'))).toBe(true));
    await ustteAra('Siparişlerde', 'dm-1');
    await waitFor(() => expect(istekler.some((i) => i.yol.includes('ara=dm-1'))).toBe(true));
    fireEvent.click(screen.getByRole('tab', { name: 'Tümü' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?')).at(-1)!.yol).not.toContain('durum='));
  });

  it('3425 a: sekmeler arşivdekileri istemez; Arşiv sekmesi yalnız arşivi ister ve arşivleyeni gösterir', async () => {
    const arsivdeki = { ...SIPARIS_ONAYLI, id: 9, no: 'SS-2026-0009', durum: 'iptal', arsiv: { an: '2026-11-18T09:20:00+03:00', kisi: 'Deneme Yonetici' } } satisfies Siparis;
    const istekler = sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol.startsWith('/siparisler/birlesik?') && yol.includes('arsiv=evet')
      ? json(200, { ...SIPARIS_LISTESI, satirlar: [listeSatiri(arsivdeki)], toplam: 1 } satisfies BirlesikSiparisCevabi)
      : undefined));
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    expect(istekler.find((i) => i.yol.startsWith('/siparisler/birlesik?'))!.yol).toContain('arsiv=hayir');
    fireEvent.click(screen.getByRole('tab', { name: 'Arşiv' }));
    await screen.findByText('SS-2026-0009');
    const son = istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?')).at(-1)!.yol;
    expect(son).toContain('arsiv=evet');
    expect(son).not.toContain('durum=');
    expect(screen.getByRole('columnheader', { name: 'Arşivleyen' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Durum' })).toBeNull();
    expect(screen.getByText('Deneme Yonetici')).toBeTruthy();
  });

  it('firma süzgeci seçilen firmanın kimliğini gönderir (adla eşleme yok)', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    fireEvent.click(screen.getByRole('button', { name: 'Firma sütunu' }));
    const kutu = screen.getByRole('combobox', { name: /^Firma/ });
    fireEvent.focus(kutu);
    fireEvent.change(kutu, { target: { value: 'Deneme' } });
    fireEvent.click(await screen.findByRole('option', { name: /Deneme Musteri A/ }));
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/siparisler/birlesik?') && i.yol.includes('firmaId=7'))).toBe(true));
    expect(istekler.some((i) => i.yol.startsWith('/musteri-tedarikci/firmalar/secim') && i.yol.includes('tur=musteri'))).toBe(true);
  });

  it('Yeni sipariş düğmesi yalnız siparisler.yaz olana görünür', async () => {
    const okuyucu = sunucuKur(OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    await oturumCozuldu(okuyucu);
    expect(screen.queryByRole('button', { name: 'Yeni sipariş' })).toBeNull();
    cleanup();

    sunucuKur(YAZAR);
    ac('/siparisler');
    expect(await screen.findByRole('button', { name: 'Yeni sipariş' })).toBeTruthy();
  });
});

describe('Satış siparişi ayrıntısı', () => {
  it('kalemler, tutarlar ve taslak uyarısı görünür', async () => {
    sunucuKur(FIYAT_OKUYUCU);
    ac('/siparisler/5');
    await screen.findByText('Deneme Braket');
    expect(screen.getByText('DNM-001')).toBeTruthy();
    expect(screen.getByText('100 adet')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'No' })).toBeTruthy();
    expect(screen.getByText('12,50 TRY')).toBeTruthy();
    expect(screen.getByText('Genel toplam').closest('div')!.textContent).toContain('1.500,00 TRY');
    expect(screen.getByText('Taslak sipariş')).toBeTruthy();
  });

  it('3773 b: onaylayamayan taslakta onaylayanı ve İşlerim yolunu görür; onaylayan görmez', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/5');
    const not = (await screen.findByText('Taslak sipariş')).closest('p')!;
    expect(not.textContent).toContain('Onaylayan: siparişleri onaylama yetkisi olan kişiler.');
    expect(not.textContent).toContain('İşlerim listesinde "Onay bekleyen sipariş"');
    cleanup();
    sunucuKur(YONETICI);
    ac('/siparisler/5');
    const yonetici = (await screen.findByText('Taslak sipariş')).closest('p')!;
    expect(yonetici.textContent).not.toContain('Onaylayan:');
  });

  it('3244 b: kalem termini tarihle ve işaretle görünür; partiler adet ve çeşitle, partisiz kalem Seri', async () => {
    const partili = { ...AYRINTI_TASLAK, satirlar: [
      { ...SATIR, partiler: [{ id: 1, emirTuru: 'fai', adet: '10.000', rotaId: null }, { id: 2, emirTuru: 'seri', adet: '90.000', rotaId: null }] },
      { ...SATIR, id: 12, sira: 2, termin: '2026-11-20' },
    ] } satisfies SiparisAyrintisi;
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, partili) : undefined));
    ac('/siparisler/5');
    await screen.findByText('10 FAI');
    expect(screen.getByText('90 Seri')).toBeTruthy();
    expect(screen.getByText('Sipariş termini')).toBeTruthy();
    expect(screen.getByText('Elle')).toBeTruthy();
    expect(screen.getByText('Seri')).toBeTruthy();
  });

  it('kalemde kartın adı ve Açıklama 1-3 görünür (2120)', async () => {
    sunucuKur(FIYAT_OKUYUCU);
    ac('/siparisler/5');
    await screen.findByText('Deneme Braket');
    expect(screen.getByText('Deneme aciklama 1 · Deneme aciklama 2')).toBeTruthy();
  });

  it('fiyat yetkisi olmayan kalem ve miktarı görür; fiyat, tutar ve toplamlar gizlenir (180)', async () => {
    const istekler = sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, AYRINTI_FIYATSIZ) : undefined));
    ac('/siparisler/5');
    await screen.findByText('Deneme Braket');
    await oturumCozuldu(istekler);
    expect(screen.getByText('100 adet')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Birim fiyat' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Tutar' })).toBeNull();
    // 3401-1 a: toplam, ceza ve vade yerinde kilitle çizilir; sayı yok, gereken yetki yazılı. 4457 D5: özet bilgide tutar ve ödeme,
    // Kalemler sekmesinde genel toplam; Koşullar sekmesinde vade, ceza ve tavan.
    const kilit = 'Yetkiniz yok: Sipariş fiyatını görür';
    expect(screen.getAllByLabelText(kilit)).toHaveLength(3);
    expect(within(screen.getByText('Genel toplam').closest('div')!).getByLabelText(kilit)).toBeTruthy();
    expect(screen.getByText(/Birim fiyat ve tutar sütunları yetkinizde değil/)).toBeTruthy();
    await sekmeAc('Koşullar');
    for (const ad of ['Ödeme vadesi', 'Gecikme cezası', 'Ceza tavanı']) expect(within(screen.getByText(ad).closest('div')!).getByLabelText(kilit)).toBeTruthy();
  });

  it('fiyatı olmayan kalem varsa fiyatı gören taslakta onay öncesi uyarı görür (201 a)', async () => {
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, AYRINTI_FIYATSIZ) : undefined));
    ac('/siparisler/5');
    expect(await screen.findByText('1 kalemin fiyatı yok')).toBeTruthy();
    expect(screen.getByText('Genel toplam').closest('div')!.textContent).toContain('—');
  });

  it('okuma yetkisi tek başına hiçbir işlem düğmesi göstermez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler/5');
    await screen.findByText('Deneme Braket');
    await oturumCozuldu(istekler);
    for (const ad of ['Düzenle', 'Onayla', 'Tamamlandı olarak kapat', 'Siparişi iptal et']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    expect(menuOgeleri()).toEqual([]);
  });

  it('yazan taslağı düzenler ama onay düğmesi görmez', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/5');
    expect(await screen.findByRole('button', { name: 'Düzenle' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
  });

  it('e-postadaki Onayla siparişi açıp Onayla düğmesine odaklanır; pencere ve onay kendiliğinden açılmaz (3431 a)', async () => {
    const istekler = sunucuKur(YONETICI, () => undefined);
    ac('/siparisler/5?eylem=onayla');
    const dugme = await screen.findByRole('button', { name: 'Onayla' });
    await waitFor(() => { expect(document.activeElement).toBe(dugme); });
    await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe(''); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  it('onay penceresi sürümü gönderir; cevap ekrana işlenir ve taslak düğmeleri gider', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/5/onayla' ? json(200, AYRINTI_ONAYLI) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Onayla, proje ve 2 emri aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/5/onayla', govde: { surum: 2 } });
    // 4457 D5: onaylıda ana düğme Tamamlandı olarak kapat; SIP-40: Düzenle taslak formunu değil yeni sürüm formunu açar (menüde).
    expect(await screen.findByRole('button', { name: 'Tamamlandı olarak kapat' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(screen.getByText('Onaylı')).toBeTruthy();
    // 4576 a: onayı geri almak menüde değil başlıkta görünür düğmedir.
    expect(menuOgeleri()).toEqual(['Düzenle (yeni sürüm)', 'Siparişi iptal et']);
    expect(screen.getByRole('button', { name: 'Onayı geri al' }).getAttribute('aria-disabled')).toBeNull();
  });

  it('sunucunun ret iletisi pencerede gösterilir', async () => {
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/5/onayla'
      ? hata(409, { kod: 'CAKISMA', mesaj: 'Onaylı sipariş onaylanamaz.' })
      : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Onayla, proje ve 2 emri aç' }));
    expect((await within(pencere).findByRole('alert')).textContent).toBe('Onaylı sipariş onaylanamaz.');
  });

  it('3411 a: türünün yürürlükte rotası olmadığı için Seri rotasıyla açılacak emirler özette sayıyla söylenir', async () => {
    const acilis = { ...ACILIS, satirlar: [
      ACILIS_SATIRI,
      { ...ACILIS_SATIRI, kalemId: 51, kalemSira: 2, emirTuru: 'numune' as const, rota: { ad: 'Seri', harf: 'B', seriyeDustu: true } },
    ] };
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, acilis) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    expect(await within(pencere).findByText('1 emir Seri rotasıyla açılır')).toBeTruthy();
  });

  it('4323 D3c: onay penceresi teslim takvimli kalemin partilerini sayar ve listeler; rota bekleyen kalemin partileri rota gelince açılır diye söylenir', async () => {
    const takvim = [{ id: 401, adet: '30', termin: '2026-10-10' }, { id: 402, adet: '70.000', termin: '2026-10-30' }];
    const acilis = { ...ACILIS, satirlar: [{ ...ACILIS_SATIRI, takvim }, { ...ACILIS.satirlar[1]!, takvim: [{ id: 403, adet: '2', termin: '2026-10-20' }, { id: 404, adet: '3', termin: '2026-10-30' }] }, ACILIS.satirlar[2]!] };
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, acilis) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    expect(await within(pencere).findByText('2 emir partilere dağıtılır')).toBeTruthy();
    const not = within(pencere).getByText('Teslim takvimine göre partiler').closest('div')!;
    const maddeler = within(not).getAllByRole('listitem').map((l) => l.textContent);
    expect(maddeler).toEqual([
      'Kalem 1: 30 adet 10.10.2026 · 70 adet 30.10.2026',
      'Kalem 2: 2 adet 20.10.2026 · 3 adet 30.10.2026 (rota bekliyor: partiler rota yürürlüğe girince açılır)',
    ]);
  });

  it('4323 D3c: takvimsiz ve tek satırlı takvimli kalemde not ve sayı yok (bugünkü tek emir)', async () => {
    const acilis = { ...ACILIS, satirlar: [{ ...ACILIS_SATIRI, takvim: [{ id: 401, adet: '100', termin: '2026-10-30' }] }, ACILIS.satirlar[1]!] };
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, acilis) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    await within(pencere).findByText('1 emir dolu');
    expect(within(pencere).queryByText(/partilere dağıtılır/)).toBeNull();
    expect(within(pencere).queryByText('Teslim takvimine göre partiler')).toBeNull();
  });

  it('3272: onay penceresi açılacak projeyi, emir sayısını ve rota bekleyeni gösterir (3427-3 b: emir tablosu yok); proje no değişince gövdeye girer', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/5/onayla' ? json(200, AYRINTI_ONAYLI) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    const kod = await within(pencere).findByLabelText(/Proje no/);
    expect((kod as HTMLInputElement).value).toBe('SS_2026_0005');
    expect(within(pencere).getByText('1 proje açılır')).toBeTruthy();
    expect(within(pencere).getByText('1 emir dolu')).toBeTruthy();
    expect(within(pencere).getByText('1 emir rota bekliyor')).toBeTruthy();
    expect(within(pencere).getByText(/DNM-002 için yürürlükte rota yok/)).toBeTruthy();
    expect(within(pencere).queryByText('Onaylayınca açılacak emirler')).toBeNull();
    expect(within(pencere).queryByText('Standart · Rev B')).toBeNull();
    fireEvent.change(kod, { target: { value: 'ss_ozel.1' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla, proje ve 2 emri aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/5/onayla', govde: { surum: 2, projeKodu: 'SS_OZEL.1' } });
  });

  // 5666: ALT1 üründe 1, ALT2 üründe 2; ALT2'nin içinde ALT3 vardır. ALT1'in stoğu yeter, ALT2'ninki yetmez.
  const dugum = (dugum: string, malzemeNo: number, oran: number) => ({ dugum, ustDugum: dugum.split('.').slice(0, -1).join('.'), katman: dugum.split('.').length - 1, malzemeNo, oran, engel: null });
  const ALTLI = {
    ...ACILIS, satirlar: [{ ...ACILIS_SATIRI, altParcalar: { ileti: null, dugumler: [dugum('0.1', 41, 1), dugum('0.2', 42, 2), dugum('0.2.1', 43, 4)] } }],
    altParcaStogu: [
      { malzemeNo: 41, kod: 'DNM-041', ad: 'Deneme Alt 1', serbest: 100, bekleyen: 0 }, { malzemeNo: 42, kod: 'DNM-042', ad: 'Deneme Alt 2', serbest: 30, bekleyen: 12 },
      { malzemeNo: 43, kod: 'DNM-043', ad: null, serbest: 0, bekleyen: 0 },
    ],
  } satisfies SiparisAcilisiCevabi;
  const karsilama = (kap: HTMLElement, kod: string) => within(kap).getByRole('combobox', { name: `Kalem 1 ${kod} karşılama` }) as HTMLSelectElement;

  it('5666: onay penceresi alt parçaları gereken, serbest stok ve varsayılanla gösterir; değişen seçim eksiği yazar, gövdeye yalnız dokunulan girer', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, ALTLI)
      : yontem === 'POST' && yol === '/siparisler/5/onayla' ? json(200, AYRINTI_ONAYLI) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    const tablo = await within(pencere).findByRole('table', { name: 'Kalem 1 · DNM-001 · 100 adet alt parçaları' });
    expect(['DNM-041', 'DNM-042', 'DNM-043'].map((k) => karsilama(tablo, k).value)).toEqual(['stok', 'uret', 'uret']);
    expect(within(tablo).getByText('öteki işler 12 bekliyor')).toBeTruthy();
    expect(within(tablo).getByText('400')).toBeTruthy();
    fireEvent.change(karsilama(tablo, 'DNM-042'), { target: { value: 'stok' } });
    expect(within(tablo).getByText('170 eksik')).toBeTruthy();
    expect(within(tablo).getByText('Üst parçası stoktan, gerekmiyor')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla, proje ve 1 emri aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toEqual({ surum: 2, altParcaSecimleri: [{ kalemId: 50, partiId: null, malzemeNo: 42, secim: 'stok' }] });
  });

  it('5666: seçim yalnız dokunulan kalemin ve partinin satırında değişir, gövdeye onunla gider', async () => {
    const altParcalar = { ileti: null, dugumler: [dugum('0.1', 42, 1)] };
    const uclu = { ...ALTLI, satirlar: [
      { ...ACILIS_SATIRI, partiId: 7, emirTuru: 'fai' as const, adet: 40, altParcalar }, { ...ACILIS_SATIRI, partiId: 8, adet: 60, altParcalar },
      { ...ACILIS_SATIRI, kalemId: 51, kalemSira: 2, partiId: 8, adet: 50, altParcalar },
    ] };
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, uclu)
      : yontem === 'POST' && yol === '/siparisler/5/onayla' ? json(200, AYRINTI_ONAYLI) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    const kutular = () => within(pencere).getAllByRole('combobox', { name: /DNM-042 karşılama$/ }) as HTMLSelectElement[];
    await waitFor(() => expect(kutular().map((k) => k.value)).toEqual(['uret', 'uret', 'uret']));
    fireEvent.change(kutular()[1]!, { target: { value: 'stok' } });
    expect(kutular().map((k) => k.value)).toEqual(['uret', 'stok', 'uret']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla, proje ve 3 emri aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ altParcaSecimleri: [{ kalemId: 50, partiId: 8, malzemeNo: 42, secim: 'stok' }] });
  });

  it('5666: onayın uyarıları pencerede kalır, kişi kapatınca gider', async () => {
    const uyari = 'Kalem 1: DNM-041 alt parçası emre eklenemedi: rotası yürürlükte değil.';
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/5/onayla' ? json(200, { ...AYRINTI_ONAYLI, acilisUyarilari: [uyari] }) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    fireEvent.click(await within(await screen.findByRole('dialog', { name: 'Siparişi onayla' })).findByRole('button', { name: 'Onayla, proje ve 2 emri aç' }));
    const sonuc = await screen.findByRole('dialog', { name: 'Sipariş onaylandı' });
    expect(within(sonuc).getByRole('listitem').textContent).toBe(uyari);
    expect(screen.queryByText('Sipariş onaylandı; proje ve emirler açıldı.')).toBeNull();
    fireEvent.click(within(sonuc).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sipariş onaylandı' })).toBeNull());
  });

  it('5666: emre giremeyen alt parça satırda ve altında nedeniyle yazar; stoktan seçilince uyarı kalkar', async () => {
    const engelli = { ...ALTLI, satirlar: [{ ...ACILIS_SATIRI, altParcalar: { ileti: null, dugumler: [{ ...dugum('0.1', 42, 1), dugum: null, engel: 'rotası yürürlükte değil' }] } }] };
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, engelli) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    expect(await within(pencere).findByText(/^DNM-042: rotası yürürlükte değil\. Bu emir yalnız ürünün kendi adımlarıyla açılır/)).toBeTruthy();
    expect(within(pencere).getByText('Emre giremez')).toBeTruthy();
    fireEvent.change(karsilama(pencere, 'DNM-042'), { target: { value: 'stok' } });
    expect(within(pencere).queryByText('Emre giremez')).toBeNull();
    expect(within(pencere).getByText('70 eksik')).toBeTruthy();
  });

  it('5666: bir parça emre giremezse ötekiler "Üretilmeyecek" ve eksik adetle yazar; engelli parça stoktan seçilince yine üretilir', async () => {
    const engelli = { ...ALTLI, satirlar: [{ ...ACILIS_SATIRI, altParcalar: { ileti: null, dugumler: [dugum('0.1', 42, 1), dugum('0.1.1', 43, 1), { ...dugum('0.2', 41, 2), dugum: null, engel: 'rotası yürürlükte değil' }] } }] };
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, engelli) : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    const yol = /Bu parçayı "Stoktan" yaparsanız ötekiler bu emirde üretilir\.$/;
    expect(await within(pencere).findByText(yol)).toBeTruthy();
    // 41: 200 gerekli, 100 serbest; 42: 100 gerekli, 30 serbest. 43 üst parçasıyla birlikte üretilmez, stoktan da beklenmez.
    expect(within(pencere).getAllByText('Üretilmeyecek')).toHaveLength(2);
    expect(within(pencere).getAllByText(/ eksik$/).map((x) => x.textContent)).toEqual(['100 eksik', '70 eksik']);
    fireEvent.change(karsilama(pencere, 'DNM-041'), { target: { value: 'stok' } });
    expect(within(pencere).queryByText('Üretilmeyecek')).toBeNull();
    expect(within(pencere).queryByText(yol)).toBeNull();
    expect(within(pencere).getAllByText(/ eksik$/).map((x) => x.textContent)).toEqual(['100 eksik']);
  });

  it('3272: onaylı siparişin "Proje ve emirler" kartı açılmış emirleri, rota bekleyeni ve atlananı gösterir; emir no sondan kısalır', async () => {
    const emirli = {
      ...ACILIS, proje: { id: 9, kod: 'SS_2026_0006', ad: 'Deneme', bitis: null },
      satirlar: [
        { ...ACILIS_SATIRI, emir: { id: 70, no: 'ORN-A-SS_2026_0006-DNM001-26-11-001', durum: 'taslak', rotaBekliyor: false, altParca: { uretilen: 2, stoktan: 1 } } },
        { ...ACILIS.satirlar[1]!, emir: { id: 71, no: 'ORN-A-SS_2026_0006-DNM002-26-11-002', durum: 'taslak', rotaBekliyor: true } },
        ACILIS.satirlar[2]!,
      ],
    } satisfies SiparisAcilisiCevabi;
    // AYRINTI_ONAYLI taslağın onaylı hâlidir (id 5).
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, emirli) : undefined));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    const tablo = await screen.findByRole('table', { name: 'Siparişin emirleri' });
    expect(within(tablo).getByText('Rota bekliyor')).toBeTruthy();
    expect(within(tablo).getByText('2 alt parça bu emirde, 1 alt parça stoktan')).toBeTruthy();
    expect(within(tablo).getByText('Taslak')).toBeTruthy();
    expect(within(tablo).getByText('Üretilmez, emir açılmaz')).toBeTruthy();
    expect(within(tablo).getByText('ORN-A-SS_2026_0006-DNM001-26-11-001')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /emirleri aç|[Pp]roje aç/ })).toBeNull();
  });

  it('4323 D3c: "Proje ve emirler" kartı takvimli kalemin teslim aralığını ve satır sayısını, dağıtılamayan kalemin uyarısını gösterir', async () => {
    const takvim = [{ id: 401, adet: '30', termin: '2026-10-10' }, { id: 402, adet: '70', termin: '2026-10-30' }];
    const uyari = "Kalem 2: teslim takvimi partileri açılamadı (Emrin rotası bekleniyor); emri Bölme'den dağıtın.";
    const emirli = {
      ...ACILIS, proje: { id: 9, kod: 'SS_2026_0006', ad: 'Deneme', bitis: null },
      satirlar: [
        { ...ACILIS_SATIRI, takvim, emir: { id: 70, no: 'ORN-A-SS_2026_0006-DNM001-26-11-001', durum: 'taslak', rotaBekliyor: false } },
        { ...ACILIS.satirlar[1]!, takvim, dagitimUyarisi: uyari, emir: { id: 71, no: 'ORN-A-SS_2026_0006-DNM002-26-11-002', durum: 'taslak', rotaBekliyor: true } },
      ],
    } satisfies SiparisAcilisiCevabi;
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, emirli) : undefined));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    const tablo = await screen.findByRole('table', { name: 'Siparişin emirleri' });
    expect(within(tablo).getAllByText('10.10.2026 – 30.10.2026')).toHaveLength(2);
    expect(within(tablo).getAllByText('2 teslim')).toHaveLength(2);
    const kutu = screen.getByText('Teslim takvimi partileri açılamadı').closest('div')!;
    expect(within(kutu).getByRole('listitem').textContent).toBe(uyari);
  });

  it('3272-1 b: proje ve emir açma yetkisi eksikse pencere eksik yetkiyi söyler ve onay düğmesi pasiftir', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5'
      ? json(200, { ...ACILIS, eksikIslemler: ['projeler.yaz'] } satisfies SiparisAcilisiCevabi)
      : undefined));
    ac('/siparisler/5');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi onayla' });
    expect((await within(pencere).findByRole('alert')).textContent).toContain('projeler.yaz');
    const dugme = within(pencere).getByRole('button', { name: 'Onayla, proje ve 2 emri aç' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    fireEvent.click(dugme);
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  it('iptal nedeni olmadan istek gitmez; nedenle gövdede gider', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/6/iptal'
      ? json(200, { ...AYRINTI_ONAYLI, durum: 'iptal', iptalNedeni: 'Deneme neden' } satisfies SiparisAyrintisi)
      : undefined));
    ac('/siparisler/6');
    await menudenSec('Siparişi iptal et');
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi iptal et' });
    expect(within(pencere).getByText(/Planlanmış, başlamış ya da malzeme bağlanmış emir varsa iptal edilemez/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Siparişi iptal et' }));
    expect((await within(pencere).findByRole('alert')).textContent).toBe('İptal nedeni zorunlu.');
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/İptal nedeni/), { target: { value: 'Deneme neden' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Siparişi iptal et' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toEqual({ surum: 3, neden: 'Deneme neden' });
    await screen.findByText('Sipariş iptal edildi');
  });

  it('onayı geri alma nedensiz gitmez; nedenle gövdede gider; yalnız onaylayan yapar, yazan pasif düğmede nedenini görür (SIP-19, 4576 a)', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/6/onay-geri-al'
      ? json(200, { ...AYRINTI_ONAYLI, durum: 'taslak', onayZamani: null, surum: 4 } satisfies SiparisAyrintisi)
      : undefined));
    ac('/siparisler/6');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayı geri al' }));
    const pencere = await screen.findByRole('dialog', { name: 'Onayı geri al' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayı geri al' }));
    expect((await within(pencere).findByRole('alert')).textContent).toBe('Onayı geri alma nedeni zorunlu.');
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/Geri alma nedeni/), { target: { value: 'Deneme termin' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayı geri al' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/6/onay-geri-al', govde: { surum: 3, neden: 'Deneme termin' } });
    cleanup();
    const yazanIstekleri = sunucuKur(YAZAR);
    ac('/siparisler/6');
    await screen.findByRole('heading', { name: /SS-2026-0005/ });
    await oturumCozuldu(yazanIstekleri);
    expect(menuOgeleri()).not.toContain('Onayı geri al');
    const pasif = screen.getByRole('button', { name: 'Onayı geri al' });
    expect(pasif.getAttribute('aria-disabled')).toBe('true');
    expect(pasif.getAttribute('title')).toMatch(/onay yetkisi gerekir/);
    fireEvent.click(pasif);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yazmalar(yazanIstekleri)).toHaveLength(0);
  });

  it('3272-2: talebi ya da tamamlanmış hazırlığı olan emir geri alma ve iptal penceresinde uyarıyla görünür; düğme açık kalır', async () => {
    const uyarili = {
      ...ACILIS, proje: { id: 9, kod: 'SS_2026_0006', ad: 'Deneme', bitis: null },
      geriAlmaUyarilari: [{ emirId: 70, emirNo: 'ORN-A-SS_2026_0006-DNM001-26-11-001', nedenler: ['talep', 'hazirlik'] }],
    } satisfies SiparisAcilisiCevabi;
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, uyarili) : undefined));
    ac('/siparisler/6');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayı geri al' }));
    let pencere = await screen.findByRole('dialog', { name: 'Onayı geri al' });
    const geriAl = await within(pencere).findByText(/malzeme talebi var, hazırlık maddesi tamamlanmış/);
    expect(geriAl.closest('[role="status"]')?.textContent).toMatch(/^Bu emirler kalemden çözülür/);
    expect((within(pencere).getByRole('button', { name: 'Onayı geri al' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await menudenSec('Siparişi iptal et');
    pencere = await screen.findByRole('dialog', { name: 'Siparişi iptal et' });
    expect((await within(pencere).findByText(/satın almada açık kalır/)).closest('[role="status"]')?.textContent).toMatch(/^Bu emirler iptal olur/);
  });

  it('3272-2: yalnız hazırlık nedeninde iptal uyarısı talepten söz etmez', async () => {
    const hazirlik = {
      ...ACILIS, proje: { id: 9, kod: 'SS_2026_0006', ad: 'Deneme', bitis: null },
      geriAlmaUyarilari: [{ emirId: 70, emirNo: 'ORN-A-SS_2026_0006-DNM001-26-11-001', nedenler: ['hazirlik'] }],
    } satisfies SiparisAcilisiCevabi;
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, hazirlik) : undefined));
    ac('/siparisler/6');
    await menudenSec('Siparişi iptal et');
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi iptal et' });
    const uyari = (await within(pencere).findByText(/hazırlık maddesi tamamlanmış/)).closest('[role="status"]');
    expect(uyari?.textContent).toMatch(/^Bu emirler iptal olur/);
    expect(uyari?.textContent).not.toMatch(/tale[pb]/i);
  });

  it('3272-3: geri alma uyarısı yalnız emirde olanı söyler (yalnız talep, yalnız hazırlık)', async () => {
    const cevap = (nedenler: ('talep' | 'hazirlik')[]) => ({
      ...ACILIS, proje: { id: 9, kod: 'SS_2026_0006', ad: 'Deneme', bitis: null },
      geriAlmaUyarilari: [{ emirId: 70, emirNo: 'ORN-A-SS_2026_0006-DNM001-26-11-001', nedenler }],
    } satisfies SiparisAcilisiCevabi);
    const uyari = async (nedenler: ('talep' | 'hazirlik')[]) => {
      cleanup();
      sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5' ? json(200, cevap(nedenler)) : undefined));
      ac('/siparisler/6');
      fireEvent.click(await screen.findByRole('button', { name: 'Onayı geri al' }));
      const pencere = await screen.findByRole('dialog', { name: 'Onayı geri al' });
      return (await within(pencere).findByText(/Emir taslak kalır/)).textContent ?? '';
    };
    const talep = await uyari(['talep']);
    expect(talep).toMatch(/; talep emirde durur/);
    expect(talep).not.toMatch(/hazırlık/);
    const hazirlik = await uyari(['hazirlik']);
    expect(hazirlik).toMatch(/; hazırlık emirde durur/);
    expect(hazirlik).not.toMatch(/tale[pb]/i);
    expect(await uyari(['talep', 'hazirlik'])).toMatch(/; talep ve hazırlık emirde durur/);
  });

  it('onayı geri alınmış siparişte emre bağlı kalem işaretlenir ve uyarı görünür', async () => {
    const geriAlinmis = { ...AYRINTI_TASLAK, satirlar: [{ ...SATIR, emreBagli: true }] } satisfies SiparisAyrintisi;
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, geriAlinmis) : undefined));
    ac('/siparisler/5');
    expect(await screen.findByText('Onay geri alındı')).toBeTruthy();
    expect(screen.getAllByText('Emre bağlı').length).toBeGreaterThan(0);
  });

  it('onaylı siparişi kapatır', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/6/kapat'
      ? json(200, { ...AYRINTI_ONAYLI, durum: 'kapandi' } satisfies SiparisAyrintisi)
      : undefined));
    ac('/siparisler/6');
    fireEvent.click(await screen.findByRole('button', { name: 'Tamamlandı olarak kapat' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi tamamlandı olarak kapat' });
    expect(within(pencere).getByText(/satış raporlarında ve beklenen tahsilatta kalır/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamamlandı olarak kapat' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/6/kapat', govde: { surum: 3 } });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tamamlandı olarak kapat' })).toBeNull());
    expect(screen.getByText('Tamamlandı')).toBeTruthy();
  });
});

// 3429-1 a (A, B, C): siparişin akışı, aşama rozeti ve kapatma kapısı. Akış Akış modülünün cevabıdır; ekran yalnız gösterir.
const AKIS_KALEMI = {
  id: 50, sira: 1, malzemeKodu: 'DNM-001', malzemeAdi: 'Deneme Braket', birim: 'adet', miktar: 100, termin: '2026-10-20', uretilir: true, karsilama: 'uret' as const,
  emirler: [{ id: 70, no: 'UE-ORN-0070', durum: 'bitti', adet: 100, planBitis: '2026-10-15T14:00:00.000Z', saglam: 100 }],
  planBitis: '2026-10-15T14:00:00.000Z', uretilen: 100, sevkEdilen: 60, yolda: 20, terminRiski: null,
} satisfies SiparisAkisiCevabi['kalemler'][number];
const AKIS = {
  siparisId: 6, asama: 'kismi-sevk', fatura: 'yok', faturaSayisi: 0,
  kalemler: [AKIS_KALEMI],
  kapanisEksikleri: ['Kalem 1: teslim edilen 60 / 100, 20 yolda.', 'Fatura kesilmedi.'], terminRiski: null, iptalEngeli: 'sevk', iptalSevkIsleri: [],
} satisfies SiparisAkisiCevabi;

describe('Siparişin akışı ve kapatma kapısı (3429-1 a)', () => {
  const akisli = (akis: SiparisAkisiCevabi, kapat?: (govde: unknown) => Response | undefined, kisi: Kullanici = YONETICI) => sunucuKur(kisi, (yontem, yol, govde) => {
    // Örnek ayrıntının kimliği 5'tir (taslaktan türer); sayfa adresi 6.
    if (yontem === 'GET' && /^\/akis\/siparisler\/[56]$/.test(yol)) return json(200, akis);
    if (yontem === 'GET' && yol.startsWith('/akis/siparis-asamalari?')) return json(200, { asamalar: [{ siparisId: 6, asama: akis.asama, terminRiski: akis.terminRiski }] } satisfies SiparisAsamalariCevabi);
    if (yontem === 'POST' && yol === '/siparisler/6/kapat') return kapat?.(govde) ?? json(200, { ...AYRINTI_ONAYLI, durum: 'kapandi' } satisfies SiparisAyrintisi);
    return undefined;
  });

  it('onaylı siparişte akış bölümü emir, plan, üretilen ve teslimi gösterir; başlıkta aşama rozeti', async () => {
    akisli(AKIS);
    ac('/siparisler/6');
    await sekmeAc('Üretim');
    expect(await screen.findByText('UE-ORN-0070')).toBeTruthy();
    expect(screen.getByText('60 / 100')).toBeTruthy();
    expect(screen.getByText(/20 yolda/)).toBeTruthy();
    expect(screen.getByText('Kesilmedi')).toBeTruthy();
    expect(screen.getAllByText('Kısmi sevk').length).toBeGreaterThan(0);
  });

  it('4827: siparişten fazla sevke alınan kalem başlıkta ve kalem tablosunda görünür; fazla yoksa rozet yok', async () => {
    const fazla = { istenen: '100', gerceklesen: '103', birim: 'adet', fazla: '3', bildirilen: 0, durum: 'acik' as const, kabul: null };
    akisli(AKIS);
    ac('/siparisler/6');
    await screen.findAllByText('Kısmi sevk');
    expect(screen.queryByText(/^Fazla \+/)).toBeNull();
    cleanup();
    akisli({ ...AKIS, kalemler: [{ ...AKIS_KALEMI, fazla }] });
    ac('/siparisler/6');
    await waitFor(() => expect(screen.getAllByText('Fazla +3 adet')).toHaveLength(2));
    expect(screen.getAllByText('Fazla +3 adet')[1]!.closest('td')?.dataset['baslik']).toBe('Kalem');
  });

  it('4391 madde 8: partilere dağıtılmış ana emir durum yerine "N parti, X adet" başlığıdır, partileri hemen ardından gelir', async () => {
    const parti = (id: number, durum: 'planli' | 'basladi') => ({ id, no: `UE-ORN-0080/${String(id - 80)}`, durum, adet: 50, planBitis: null, saglam: null, ustKayit: false, ustEmirId: 80, partiOzeti: null });
    akisli({ ...AKIS, kalemler: [{ ...AKIS_KALEMI, emirler: [
      { id: 80, no: 'UE-ORN-0080', durum: 'planli', adet: 0, planBitis: null, saglam: null, ustKayit: true, ustEmirId: null, partiOzeti: { parti: 2, adet: 100 } },
      { id: 79, no: 'UE-ORN-0079', durum: 'bitti', adet: 10, planBitis: null, saglam: 10, ustKayit: false, ustEmirId: null, partiOzeti: null },
      parti(81, 'basladi'), parti(82, 'planli'),
    ] }] });
    ac('/siparisler/6');
    await sekmeAc('Üretim');
    const tablo = await screen.findByRole('table', { name: 'Kalemlerin akışı' });
    const hucre = within(tablo).getByText('UE-ORN-0080').closest('.tc-sp-akis-emirler') as HTMLElement;
    expect([...hucre.querySelectorAll('.tc-sp-akis-emir')].map((e) => e.textContent)).toEqual([
      'UE-ORN-00802 parti, 100 adet', 'UE-ORN-0080/1Üretimde', 'UE-ORN-0080/2Planlı', 'UE-ORN-0079Bitti',
    ]);
  });

  it('3429-3 F: stoktan karşılanan kalemin emir hücresi yolu söyler, şeritte üretilen sayılmaz', async () => {
    akisli({ ...AKIS, kalemler: [AKIS_KALEMI, { ...AKIS_KALEMI, id: 51, sira: 2, uretilir: false, karsilama: 'stok', emirler: [], planBitis: null, uretilen: null, sevkEdilen: 0, yolda: 0 }] });
    ac('/siparisler/6');
    await sekmeAc('Üretim');
    const tablo = await screen.findByRole('table', { name: 'Kalemlerin akışı' });
    expect(within(tablo).getByText('Stoktan')).toBeTruthy();
    expect(within(tablo).getByText('0 / 100')).toBeTruthy();
    expect(screen.queryByText(/kalemin sevki izlenmez/)).toBeNull();
  });

  it('4930: yalnız stoktan ya da satın alınarak karşılanan siparişte Sevk adımı ve teslim edilen gerçek sayıyı gösterir; izlenmeyen kalemde sayı uydurulmaz', async () => {
    const stoktan = { ...AKIS_KALEMI, uretilir: false, karsilama: 'stok' as const, emirler: [], planBitis: null, uretilen: null, miktar: 10, sevkEdilen: 10, yolda: 0 };
    const sevkAdimi = async () => within(await screen.findByRole('list', { name: 'SS-2026-0005 aşamaları' })).getByText('Sevk').closest('li') as HTMLElement;
    akisli({ ...AKIS, asama: 'sevk-tamam', kalemler: [stoktan, { ...stoktan, id: 51, sira: 2, karsilama: 'satin-al', sevkEdilen: 4, yolda: 2 }] });
    ac('/siparisler/6');
    await waitFor(async () => expect((await sevkAdimi()).textContent).toContain('1 / 2'));
    await sekmeAc('Üretim');
    const tablo = await screen.findByRole('table', { name: 'Kalemlerin akışı' });
    expect(within(tablo).getByText('10 / 10')).toBeTruthy();
    expect(within(tablo).getByText('4 / 10')).toBeTruthy();
    expect(within(tablo).getByText('2 yolda')).toBeTruthy();
    cleanup();
    akisli({ ...AKIS, asama: 'sevk-tamam', kalemler: [stoktan] });
    ac('/siparisler/6');
    await waitFor(async () => expect((await sevkAdimi()).className).toContain('tc-asama-bitti'));
    cleanup();
    akisli({ ...AKIS, asama: 'onayli', kalemler: [{ ...stoktan, karsilama: 'uret', sevkEdilen: 0 }] });
    ac('/siparisler/6');
    await waitFor(async () => expect((await sevkAdimi()).textContent).toBe('Sevk—'));
    await sekmeAc('Üretim');
    expect(await screen.findByText(/kalemin sevki izlenmez/)).toBeTruthy();
  });

  it('başlamış ama bitmemiş sevk ve üretim şeritte kısmi görünür; tam/toplam sayısı kalır', async () => {
    akisli({ ...AKIS, kalemler: [{ ...AKIS_KALEMI, uretilen: 30, sevkEdilen: 0, yolda: 20 }] });
    ac('/siparisler/6');
    // 4457 D5: şerit sayfanın üstünde (ortak aşama şeridi); sıradaki adım ilk tamamlanmamış adımdır, sayılar adımın altında.
    const serit = await screen.findByRole('list', { name: 'SS-2026-0005 aşamaları' });
    const adim = (ad: string) => within(serit).getByText(ad).closest('li') as HTMLElement;
    await waitFor(() => expect(adim('Üretim').getAttribute('aria-current')).toBe('step'));
    expect(within(adim('Üretim')).getByText('0 / 1')).toBeTruthy();
    expect(within(adim('Sevk')).getByText('0 / 1')).toBeTruthy();
    expect(adim('Sevk').className).toContain('tc-asama-bekliyor');
    expect(adim('Fatura').className).toContain('tc-asama-bekliyor');
  });

  it('şerit Emir, Plan, Üretim ve Sevk değerlerini ve hallerini sayar; iptal edilmiş emirli kalem emirsiz sayılır', async () => {
    const iptalli = { ...AKIS_KALEMI, id: 51, sira: 2, emirler: [{ id: 71, no: 'UE-ORN-0071', durum: 'iptal' as const, adet: 100, planBitis: null, saglam: null }], planBitis: null, uretilen: null, sevkEdilen: 0, yolda: 0 };
    const tam = { ...AKIS_KALEMI, sevkEdilen: 100, yolda: 0 };
    const durumlar = async (kalemler: SiparisAkisiCevabi['kalemler']) => {
      cleanup();
      akisli({ ...AKIS, kalemler });
      ac('/siparisler/6');
      const serit = await screen.findByRole('list', { name: 'SS-2026-0005 aşamaları' });
      await waitFor(() => expect(within(serit).getByText('Fatura').closest('li')!.textContent).toContain('Kesilmedi'));
      return ['Emir', 'Plan', 'Üretim', 'Sevk', 'Fatura'].map((ad) => {
        const li = within(serit).getByText(ad).closest('li') as HTMLElement;
        return `${ad} ${li.textContent?.replace(ad, '') ?? ''} ${/tc-asama-(bitti|sirada|bekliyor)/.exec(li.className)?.[1] ?? '?'}`;
      });
    };
    expect(await durumlar([tam, iptalli])).toEqual(['Emir 1 / 2 sirada', 'Plan 1 / 2 bekliyor', 'Üretim 1 / 2 bekliyor', 'Sevk 1 / 2 bekliyor', 'Fatura Kesilmedi bekliyor']);
    expect(await durumlar([tam])).toEqual(['Emir 1 / 1 bitti', 'Plan 1 / 1 bitti', 'Üretim 1 / 1 bitti', 'Sevk 1 / 1 bitti', 'Fatura Kesilmedi sirada']);
    expect(await durumlar([iptalli])).toEqual(['Emir 0 / 1 sirada', 'Plan 0 / 1 bekliyor', 'Üretim 0 / 1 bekliyor', 'Sevk 0 / 1 bekliyor', 'Fatura Kesilmedi bekliyor']);
  });

  it('5657: bitişi bilinmeyen kalemde nedeni yazar; yerleşen emrin gecikmesi "en az" ile kalır', async () => {
    akisli({ ...AKIS, terminRiski: 3, kalemler: [{ ...AKIS_KALEMI, planBitis: null, planEksikAdim: 2, terminRiski: 3 }] });
    ac('/siparisler/6');
    await sekmeAc('Üretim');
    expect(await screen.findByText('2 adım planda değil')).toBeTruthy();
    expect(screen.getByText('en az 3 gün geç')).toBeTruthy();
  });

  it('3429-2 D: plan bitişi termini aşan kalemde gün farkı, başlıkta ve listede termin riski rozeti', async () => {
    const riskli = { ...AKIS, terminRiski: 3, kalemler: [{ ...AKIS_KALEMI, planBitis: '2026-10-23T09:00:00.000Z', terminRiski: 3 }] };
    akisli(riskli);
    ac('/siparisler/6');
    await sekmeAc('Üretim');
    expect(await screen.findByText('3 gün geç')).toBeTruthy();
    expect(screen.getAllByText('Termin riski · 3 gün').length).toBe(1);
    cleanup();
    akisli(riskli);
    ac('/siparisler');
    expect(await screen.findByText('Termin riski · 3 gün')).toBeTruthy();
    cleanup();
    akisli(AKIS);
    ac('/siparisler/6');
    await screen.findByRole('list', { name: 'SS-2026-0005 aşamaları' });
    expect(screen.queryByText(/Termin riski/)).toBeNull();
  });

  it('4457 D5: sipariş içi sayaçlı sekmeler; Kalemler sekmesinde sevk edilen, yolda ve kalan akıştan; özet bilgide sevk edilen kalem', async () => {
    akisli(AKIS);
    ac('/siparisler/6');
    const kalemSekmesi = await screen.findByRole('tab', { name: /^Kalemler/ });
    expect(kalemSekmesi.getAttribute('aria-selected')).toBe('true');
    expect(kalemSekmesi.textContent).toContain('1');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Üretim/ }).textContent).toContain('1'));
    expect(screen.getByRole('tab', { name: /^Koşullar/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Sürümler/ }).textContent).toContain('1');
    const tablo = screen.getByRole('table', { name: 'Sipariş kalemleri' });
    const satir = within(within(tablo).getByText('Deneme Braket').closest('tr')!);
    expect(satir.getByText('60 adet')).toBeTruthy();
    expect(satir.getByText('20 yolda')).toBeTruthy();
    expect(satir.getByText('40 adet')).toBeTruthy();
    expect(screen.getByText('Kalemler', { selector: 'dt' }).nextElementSibling!.textContent).toBe('1 kalem · 0 sevk edildi');
    cleanup();
    akisli({ ...AKIS, kalemler: [{ ...AKIS_KALEMI, sevkEdilen: 100, yolda: 0 }] });
    ac('/siparisler/6');
    await waitFor(() => expect(screen.getByText('Kalemler', { selector: 'dt' }).nextElementSibling!.textContent).toBe('1 kalem · 1 sevk edildi'));
  });

  it('4457 D5: ana düğme duruma göre tek; ötekiler menüde; iptalde şerit yerine not', async () => {
    const IPTAL = { ...AYRINTI_ONAYLI, durum: 'iptal', iptalNedeni: 'Deneme neden', surum: 4 } satisfies SiparisAyrintisi;
    const KAPANDI = { ...AYRINTI_ONAYLI, durum: 'kapandi', surum: 4 } satisfies SiparisAyrintisi;
    const ana = () => [...document.querySelectorAll('.tc-sp-ana')].map((d) => d.textContent);
    sunucuKur(YONETICI);
    ac('/siparisler/5');
    await screen.findByText('Taslak sipariş');
    expect(ana()).toEqual(['Onayla']);
    cleanup();
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/6' ? json(200, IPTAL) : undefined));
    ac('/siparisler/6');
    await screen.findByText('Sipariş iptal edildi');
    expect(ana()).toEqual(['Arşive kaldır']);
    expect(screen.queryByRole('list', { name: 'SS-2026-0005 aşamaları' })).toBeNull();
    expect(menuOgeleri()).toEqual([]);
    cleanup();
    akisli(AKIS);
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/6' ? json(200, KAPANDI) : undefined));
    ac('/siparisler/6');
    await screen.findByText('Tamamlandı');
    expect(ana()).toEqual([]);
  });

  it('4457 D5: sevki ölçülmeyen kalemde (üretilmeyen kart, karşılama üret) Kalemler sekmesinde sevk ve kalan boş', async () => {
    akisli({ ...AKIS, kalemler: [{ ...AKIS_KALEMI, uretilir: false, karsilama: 'uret', emirler: [], planBitis: null, uretilen: null, sevkEdilen: 0, yolda: 0 }] });
    ac('/siparisler/6');
    const serit = await screen.findByRole('list', { name: 'SS-2026-0005 aşamaları' });
    await waitFor(() => expect(within(serit).getByText('Fatura').closest('li')!.textContent).toContain('Kesilmedi'));
    const satir = screen.getByRole('table', { name: 'Sipariş kalemleri' }).querySelector('tbody tr') as HTMLElement;
    expect(within(satir).getByText('Deneme Braket')).toBeTruthy();
    expect(within(satir).queryByText('0 adet')).toBeNull();
    expect(within(satir).queryByText(/yolda/)).toBeNull();
  });

  it('4457 D5: şerit taslakta Onay sırada; üretilen kalemi yoksa Emir, Plan ve Üretim gerekmedi, sıra Sevk', async () => {
    sunucuKur(YONETICI);
    ac('/siparisler/5');
    const taslakSerit = await screen.findByRole('list', { name: 'SS-2026-0005 aşamaları' });
    expect(within(taslakSerit).getByText('Onay').closest('li')!.getAttribute('aria-current')).toBe('step');
    cleanup();
    akisli({ ...AKIS, kalemler: [{ ...AKIS_KALEMI, uretilir: false, karsilama: 'stok', emirler: [], planBitis: null, uretilen: null, sevkEdilen: 0, yolda: 0 }] });
    ac('/siparisler/6');
    const serit = await screen.findByRole('list', { name: 'SS-2026-0005 aşamaları' });
    const adim = (ad: string) => within(serit).getByText(ad).closest('li') as HTMLElement;
    await waitFor(() => expect(adim('Sevk').getAttribute('aria-current')).toBe('step'));
    for (const ad of ['Emir', 'Plan', 'Üretim']) expect(adim(ad).textContent).toContain('Gerekmedi');
  });

  it('4457 D5: Üretim sekmesi sayacı iptal ve ana kayıt (parti başlığı) emirlerini saymaz; Proje ve emirler kapanmış siparişte de var', async () => {
    akisli({ ...AKIS, kalemler: [{ ...AKIS_KALEMI, emirler: [
      { id: 80, no: 'UE-ORN-0080', durum: 'planli', adet: 0, planBitis: null, saglam: null, ustKayit: true, ustEmirId: null, partiOzeti: { parti: 1, adet: 100 } },
      { id: 81, no: 'UE-ORN-0080/1', durum: 'bitti', adet: 100, planBitis: null, saglam: 100, ustKayit: false, ustEmirId: 80, partiOzeti: null },
      { id: 71, no: 'UE-ORN-0071', durum: 'iptal', adet: 100, planBitis: null, saglam: null, ustKayit: false, ustEmirId: null, partiOzeti: null },
    ] }] });
    ac('/siparisler/6');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Üretim/ }).textContent).toMatch(/^Üretim1 /));
    cleanup();
    akisli(AKIS);
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/6' ? json(200, { ...AYRINTI_ONAYLI, durum: 'kapandi', surum: 4 } satisfies SiparisAyrintisi) : undefined));
    ac('/siparisler/6');
    await screen.findByText('Tamamlandı');
    expect(screen.getByRole('tab', { name: /^Proje ve emirler/ })).toBeTruthy();
  });

  it('taslakta akış istenmez ve bölüm çizilmez', async () => {
    const istekler = sunucuKur(YONETICI);
    ac('/siparisler/5');
    await screen.findByText('Taslak sipariş');
    expect(screen.queryByRole('tab', { name: /^Üretim/ })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/akis/'))).toBe(false);
  });

  it('eksik varken kapatma eksikleri listeler, gerekçesiz göndermez, gerekçeyi gövdeyle yollar', async () => {
    const istekler = akisli(AKIS);
    ac('/siparisler/6');
    fireEvent.click(await screen.findByRole('button', { name: 'Tamamlandı olarak kapat' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi tamamlandı olarak kapat' });
    expect(await within(pencere).findByText('Kalem 1: teslim edilen 60 / 100, 20 yolda.')).toBeTruthy();
    expect(within(pencere).getByText('Fatura kesilmedi.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamamlandı olarak kapat' }));
    expect(await within(pencere).findByText('Eksikle kapatmak için gerekçe zorunlu.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Kapanış gerekçesi/ }), { target: { value: 'Müşteri kalanı istemedi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamamlandı olarak kapat' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/6/kapat', govde: { surum: 3, neden: 'Müşteri kalanı istemedi' } });
  });

  it('4929: ürünü sevk edilmiş sipariş iptalde neden sormaz, gideni yazar ve kapatmaya götürür', async () => {
    const istekler = akisli(AKIS);
    ac('/siparisler/6');
    await menudenSec('Siparişi iptal et');
    const engel = await screen.findByRole('dialog', { name: 'Sipariş iptal edilemez' });
    expect(within(engel).getByText('Kalem 1: 80 / 100 adet depodan çıktı (60 teslim edildi, 20 yolda)')).toBeTruthy();
    expect(within(engel).queryByRole('textbox')).toBeNull();
    fireEvent.click(within(engel).getByRole('button', { name: 'Kapatma penceresini aç' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi tamamlandı olarak kapat' });
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Kapanış gerekçesi/ }), { target: { value: 'Müşteri kalanı istemedi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamamlandı olarak kapat' }));
    await waitFor(() => expect(yazmalar(istekler).map((i) => i.yol)).toEqual(['/siparisler/6/kapat']));
  });

  it('4929: ürünü sevk işindeyken iptal işi numarasıyla gösterir ve işe götürür; sevkiyat yetkisi yoksa düğme yerine kime söyleneceğini yazar', async () => {
    const isli = { ...AKIS, iptalEngeli: 'sevk-isi' as const, iptalSevkIsleri: [{ isId: 14, tarih: '2026-10-07' }, { isId: 15, tarih: '2026-10-08' }] };
    akisli(isli);
    ac('/siparisler/6');
    await menudenSec('Siparişi iptal et');
    const yetkisiz = await screen.findByRole('dialog', { name: 'Sipariş şimdi iptal edilemez' });
    expect(within(yetkisiz).getByText('Sevk işi #14, 07.10.2026')).toBeTruthy();
    expect(within(yetkisiz).getByText('Sevk işi #15, 08.10.2026')).toBeTruthy();
    expect(within(yetkisiz).getByText(/sevkiyat sorumlusundan isteyin/)).toBeTruthy();
    expect(within(yetkisiz).queryByRole('button', { name: '#14 işine git' })).toBeNull();
    cleanup();
    akisli(isli, undefined, { ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.sevkiyat'] });
    ac('/siparisler/6');
    await menudenSec('Siparişi iptal et');
    const engel = await screen.findByRole('dialog', { name: 'Sipariş şimdi iptal edilemez' });
    expect(within(engel).queryByText(/sevkiyat sorumlusundan isteyin/)).toBeNull();
    fireEvent.click(within(engel).getByRole('button', { name: '#14 işine git' }));
    await waitFor(() => expect(screen.getByTestId('arama').textContent).toBe('?tarih=2026-10-07&is=14'));
    cleanup();
    akisli({ ...AKIS, iptalEngeli: null });
    ac('/siparisler/6');
    await menudenSec('Siparişi iptal et');
    expect(within(await screen.findByRole('dialog', { name: 'Siparişi iptal et' })).getByRole('textbox', { name: /İptal nedeni/ })).toBeTruthy();
  });

  it('teslimat ve fatura tamamsa pencere bunu söyler ve gerekçesiz kapatır', async () => {
    const istekler = akisli({ ...AKIS, asama: 'faturalandi', fatura: 'tam', faturaSayisi: 1, kapanisEksikleri: [] });
    ac('/siparisler/6');
    fireEvent.click(await screen.findByRole('button', { name: 'Tamamlandı olarak kapat' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi tamamlandı olarak kapat' });
    expect(await within(pencere).findByText('Teslimat ve fatura tamam')).toBeTruthy();
    expect(within(pencere).queryByRole('textbox', { name: /Kapanış gerekçesi/ })).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamamlandı olarak kapat' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ govde: { surum: 3 } });
    expect((yazmalar(istekler)[0]?.govde as { neden?: string }).neden).toBeUndefined();
  });

  describe('5819: kapatma penceresindeki üretim emirleri', () => {
    const TAMAM = { ...AKIS, asama: 'faturalandi', fatura: 'tam', faturaSayisi: 1, kapanisEksikleri: [] } satisfies SiparisAkisiCevabi;
    const olacak = (emirId: number, nedenler: ('talep' | 'hazirlik')[] = []) => ({ emirId, emirNo: `ORN-E${String(emirId)}`, malzemeAdi: 'Deneme Braket', nedenler });
    let gonderilen: unknown;
    const kutusu = (p: HTMLElement) => within(p).queryByRole('checkbox', { name: 'Taslak emirleri de iptal et' }) as HTMLInputElement | null;
    const kapatVeOku = async (p: HTMLElement) => {
      fireEvent.click(within(p).getByRole('button', { name: 'Tamamlandı olarak kapat' }));
      await waitFor(() => { expect(gonderilen).toBeDefined(); });
      return (gonderilen as { emirleriIptalEt: boolean }).emirleriIptalEt;
    };
    const ac5819 = async (akis: SiparisAkisiCevabi, kapanis: SiparisAcilisiCevabi['kapanis'] | null | 'bekler', iptalEdilenEmirler?: string[]) => {
      gonderilen = undefined;
      sunucuKur(YONETICI, (yontem, yol, govde) => (yontem === 'POST' ? (gonderilen = govde, json(200, { ...AYRINTI_ONAYLI, durum: 'kapandi', ...(iptalEdilenEmirler && { iptalEdilenEmirler }) }))
        : yol === '/siparisler/6' ? json(200, AYRINTI_ONAYLI)
          : yol === '/akis/siparisler/6' ? json(200, akis)
            : yol === '/uretim-emirleri/siparis-acilisi/5' || yol === '/uretim-emirleri/siparis-acilisi/6' ? (kapanis === null ? json(500, {}) : kapanis === 'bekler' ? new Promise<Response>(() => undefined) : json(200, { ...ACILIS, kapanis })) : undefined));
      ac('/siparisler/6');
      fireEvent.click(await screen.findByRole('button', { name: 'Tamamlandı olarak kapat' }));
      return screen.findByRole('dialog', { name: 'Siparişi tamamlandı olarak kapat' });
    };

    it('iptal olacak ve açık kalacak emirleri nedeniyle yazar; talep cümlesi bir kez, emir yeni sekmede, gerekçe listelerin altında', async () => {
      const pencere = await ac5819(AKIS, {
        iptalOlacak: [olacak(70, ['talep']), olacak(71, ['talep', 'hazirlik'])],
        acikKalacak: [
          { emirId: 80, emirNo: 'ORN-E80', malzemeAdi: 'Deneme Mil', durum: 'basladi', neden: null },
          { emirId: 81, emirNo: 'ORN-E81', malzemeAdi: null, durum: 'taslak', neden: 'istasyon' },
        ],
      });
      const iptal = await within(pencere).findByRole('group', { name: 'Bu emirler iptal olur' });
      expect(within(iptal).getAllByRole('listitem').map((x) => x.textContent)).toEqual([
        'ORN-E70 · Deneme Braket · malzeme talebi var', 'ORN-E71 · Deneme Braket · malzeme talebi var, hazırlık maddesi tamamlanmış',
      ]);
      expect(within(iptal).getAllByText(/satın almada açık kalır/)).toHaveLength(1);
      const kalan = within(pencere).getByRole('group', { name: 'Bu emirler açık kalır' });
      expect(within(kalan).getAllByRole('listitem').map((x) => x.textContent)).toEqual([
        'ORN-E80 · Deneme Mil · Başladı', 'ORN-E81 · Taslak, malzemesi istasyona gönderildi',
      ]);
      const bag = within(kalan).getByRole('link', { name: 'ORN-E80' });
      expect([bag.getAttribute('href'), bag.getAttribute('target')]).toEqual(['/uretim-emirleri/80', '_blank']);
      const gerekce = within(pencere).getByRole('textbox', { name: /Kapanış gerekçesi/ });
      expect(kalan.compareDocumentPosition(gerekce) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('beşten uzun listede ilk beşi ve kalan sayıyı yazar; iletide sunucunun iptal ettiği sayı görünür', async () => {
      const pencere = await ac5819(TAMAM, { iptalOlacak: [1, 2, 3, 4, 5, 6, 7].map((n) => olacak(n)), acikKalacak: [] }, ['ORN-E1', 'ORN-E2']);
      const iptal = await within(pencere).findByRole('group', { name: 'Bu emirler iptal olur' });
      expect(within(iptal).getByText('+2 emir')).toBeTruthy();
      expect(within(pencere).queryByText(/satın almada açık kalır/)).toBeNull();
      expect(within(pencere).queryByRole('group', { name: 'Bu emirler açık kalır' })).toBeNull();
      expect(within(pencere).getByText('Teslimat ve fatura tamam')).toBeTruthy();
      expect(within(pencere).queryByText(/Sipariş doğrudan kapanır/)).toBeNull();
      expect(await kapatVeOku(pencere)).toBe(true);
      expect(await screen.findByText('Sipariş tamamlandı olarak kapandı. 2 üretim emri iptal oldu.')).toBeTruthy();
    });

    it('iptal olacak emir yoksa pencere ve ileti bugünkü gibidir; emirler okunamazsa bunu yazar, kapatma durmaz', async () => {
      const bos = await ac5819(TAMAM, { iptalOlacak: [], acikKalacak: [] });
      expect(await within(bos).findByText(/Sipariş doğrudan kapanır/)).toBeTruthy();
      expect(within(bos).queryByRole('group')).toBeNull();
      expect(kutusu(bos)).toBeNull();
      expect(await kapatVeOku(bos)).toBe(false);
      expect(await screen.findByText('Sipariş tamamlandı olarak kapandı.')).toBeTruthy();
      cleanup();
      const bekleyen = await ac5819(TAMAM, 'bekler');
      expect(within(bekleyen).getByText('Üretim emirleri okunuyor…')).toBeTruthy();
      expect(kutusu(bekleyen)?.checked).toBe(true);
      cleanup();
      const okunamayan = await ac5819(TAMAM, null);
      expect(await within(okunamayan).findByText('Üretim emirleri okunamadı. Kutu işaretliyse başlamamış olanlar iptal olur.')).toBeTruthy();
      expect(within(okunamayan).queryByText(/Sipariş doğrudan kapanır/)).toBeNull();
      expect((within(okunamayan).getByRole('button', { name: 'Tamamlandı olarak kapat' }) as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(kutusu(okunamayan)!);
      expect(await kapatVeOku(okunamayan)).toBe(false);
    });

    it('kutu işaretli gelir; kaldırılınca başlık değişir, talep cümlesi kalkar, iptal istenmez; vazgeçip açınca yine işaretlidir', async () => {
      const pencere = await ac5819(TAMAM, { iptalOlacak: [olacak(70, ['talep'])], acikKalacak: [] });
      await within(pencere).findByRole('group', { name: 'Bu emirler iptal olur' });
      expect(kutusu(pencere)!.checked).toBe(true);
      fireEvent.click(kutusu(pencere)!);
      const kalan = within(pencere).getByRole('group', { name: 'Bu taslak emirler açık kalır' });
      expect(within(kalan).getByRole('listitem').textContent).toContain('ORN-E70');
      expect(within(pencere).queryByText(/satın almada açık kalır/)).toBeNull();
      fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
      fireEvent.click(screen.getByRole('button', { name: 'Tamamlandı olarak kapat' }));
      const yeniden = await screen.findByRole('dialog', { name: 'Siparişi tamamlandı olarak kapat' });
      expect(kutusu(yeniden)!.checked).toBe(true);
      fireEvent.click(kutusu(yeniden)!);
      expect(await kapatVeOku(yeniden)).toBe(false);
      expect(await screen.findByText('Sipariş tamamlandı olarak kapandı.')).toBeTruthy();
    });
  });

  it('4899: teslimat ve fatura tamamsa sayfa kapatmayı önerir; biri eksikse önermez; onaylayamayana kimin kapatacağını yazar', async () => {
    const TAMAM = { ...AKIS, asama: 'faturalandi', fatura: 'tam', faturaSayisi: 1, kapanisEksikleri: [] } satisfies SiparisAkisiCevabi;
    akisli(TAMAM);
    ac('/siparisler/6');
    expect(await screen.findByText(/ile kapatılabilir/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tamamlandı olarak kapat' })).toBeTruthy();
    for (const eksik of [{ ...TAMAM, kapanisEksikleri: ['Kalem 1: teslim edilen 60 / 100.'] }, { ...TAMAM, fatura: 'kismi' as const }]) {
      cleanup();
      akisli(eksik);
      ac('/siparisler/6');
      await screen.findByText('Faturalandı');
      expect(screen.queryByText(/ile kapatılabilir|Teslimat ve fatura tamam/)).toBeNull();
    }
    cleanup();
    akisli(TAMAM, undefined, YAZAR);
    ac('/siparisler/6');
    expect(await screen.findByText(/onay yetkisi olan kişi kapatır/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tamamlandı olarak kapat' })).toBeNull();
  });

  it('4899: kapanmış ve arşivdeki siparişte kapatma önerisi çıkmaz; sevki izlenmeyen kalem varsa "teslimat tamam" denmez', async () => {
    const TAMAM = { ...AKIS, asama: 'faturalandi', fatura: 'tam', faturaSayisi: 1, kapanisEksikleri: [] } satisfies SiparisAkisiCevabi;
    const kur = (s: Partial<SiparisAyrintisi>) => sunucuKur(YONETICI, (yontem, yol) => (yontem !== 'GET' ? undefined
      : yol === '/siparisler/6' ? json(200, { ...AYRINTI_ONAYLI, ...s })
        : /^\/akis\/siparisler\/[56]$/.test(yol) ? json(200, TAMAM) : undefined));
    kur({ durum: 'kapandi' });
    ac('/siparisler/6');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Üretim/ }).textContent).toMatch(/^Üretim1/));
    expect(screen.queryByText('Teslimat ve fatura tamam')).toBeNull();
    cleanup();
    kur({ arsiv: { an: '2026-10-05T10:00:00+03:00', kisi: 'Deneme Yonetici' } });
    ac('/siparisler/6');
    await screen.findByText('Faturalandı');
    expect(screen.queryByText('Teslimat ve fatura tamam')).toBeNull();
    cleanup();
    akisli({ ...TAMAM, kalemler: [{ ...AKIS_KALEMI, uretilir: false }] });
    ac('/siparisler/6');
    expect(await screen.findByText('Fatura tamam')).toBeTruthy();
    expect(screen.getByText(/Sevki izlenmeyen kalem var/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tamamlandı olarak kapat' }));
    expect(within(await screen.findByRole('dialog', { name: 'Siparişi tamamlandı olarak kapat' })).getByText(/Sevki izlenmeyen kalem var/)).toBeTruthy();
    expect(screen.queryByText('Teslimat ve fatura tamam')).toBeNull();
  });

  it('sunucu gerekçe isterse ileti pencerede görünür', async () => {
    akisli({ ...AKIS, kapanisEksikleri: [] }, () => json(400, { kod: 'DOGRULAMA', mesaj: 'Eksikle kapatmak için gerekçe yazın: Fatura kesilmedi.', alan: 'neden' } satisfies HataGovdesi));
    ac('/siparisler/6');
    fireEvent.click(await screen.findByRole('button', { name: 'Tamamlandı olarak kapat' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi tamamlandı olarak kapat' });
    await within(pencere).findByText('Teslimat ve fatura tamam');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamamlandı olarak kapat' }));
    expect(await within(pencere).findByText(/Eksikle kapatmak için gerekçe yazın/)).toBeTruthy();
  });

  it('listede onaylı satırın aşaması durumun yanında; aşama tek istekle görünen sayfadan', async () => {
    const istekler = akisli(AKIS);
    ac('/siparisler');
    expect(await screen.findByText('Kısmi sevk')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/akis/siparis-asamalari?')).map((i) => i.yol)).toEqual(['/akis/siparis-asamalari?idler=6']);
  });
});

describe('Onaylı siparişin yeni sürümü (SIP-40, 3427-4 a)', () => {
  const REV = {
    revizyonlar: [
      {
        revNo: 2, gerekce: 'Deneme aciklama eklendi', kisi: 'Deneme Yonetici', an: '2026-10-05T10:00:00+03:00', logoGitmisti: true, kaynakSurumNo: null,
        degisiklikler: [{ alan: 'aciklama', kalemSira: 1, eski: null, yeni: 'Kaplamali', fiyat: false }],
      },
      {
        revNo: 1, gerekce: 'Deneme musteri termini', kisi: 'Deneme Yonetici', an: '2026-10-04T10:00:00+03:00', logoGitmisti: false, kaynakSurumNo: null,
        degisiklikler: [
          { alan: 'termin', kalemSira: null, eski: '2026-10-30', yeni: '2026-11-05', fiyat: false },
          { alan: 'birimFiyat', kalemSira: 1, eski: '12.5000', yeni: '13', fiyat: true },
        ],
      },
    ],
  } satisfies SiparisRevizyonlariCevabi;

  it('onaylı siparişte Düzenle yeni sürüm formunu açar: müşteri, tarih, para birimi ve kalem kilitli, miktar açık; neden zorunlu; gövde gerekçe ve sürümle gider', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/5') return json(200, AYRINTI_ONAYLI);
      if (yontem === 'GET' && yol.startsWith('/logo/belge-durumlari?')) return json(200, { durumlar: [{ id: 5, durum: 'logoda', kayitNo: 'ORN-1', neden: null, elle: false }] } satisfies LogoRozetCevabi);
      return yontem === 'POST' && yol === '/siparisler/5/yeni-surum' ? json(200, { ...AYRINTI_ONAYLI, surum: 4 } satisfies SiparisAyrintisi) : undefined;
    });
    ac('/siparisler/6');
    await menudenSec('Düzenle (yeni sürüm)');
    expect(await screen.findByRole('heading', { name: 'Yeni sürüm: SS-2026-0005' })).toBeTruthy();
    expect(await screen.findByText(/Kaydedince Logo'daki kaydı elle güncellemeniz gerekir/)).toBeTruthy();
    expect((screen.getByLabelText('Müşteri') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Sipariş tarihi/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Para birimi/) as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Kalem 1 miktar/) as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByRole('button', { name: 'Kalem ekle' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /^Kalem 1 malzeme adı/ })).toBeNull();
    const fiyat = screen.getByLabelText(/^Kalem 1 birim fiyat/) as HTMLInputElement;
    expect(fiyat.disabled).toBe(false);
    fireEvent.change(fiyat, { target: { value: '13' } });
    fireEvent.click(screen.getByRole('button', { name: /^Yeni sürümü kaydet/ }));
    expect(await screen.findByText('Neden değiştiğini yazın (en az 3 harf).')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fiyat.focus();
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Özet' })).getByText('Değişiklik nedeni'));
    expect(document.activeElement).toBe(screen.getByLabelText(/^Neden değişti/));
    fireEvent.change(screen.getByLabelText(/^Neden değişti/), { target: { value: 'Deneme fiyat farki' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yeni sürümü kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({
      yol: '/siparisler/5/yeni-surum',
      govde: { surum: 3, gerekce: 'Deneme fiyat farki', firmaId: 7, satirlar: [{ id: 50, malzemeNo: 31, miktar: '100', birimFiyat: '13' }] },
    });
  });

  it('Düzenle yalnız onaylayana; taslakta düzenleme eski yolundan gider; yeni sürüm adresi onaysız siparişte açılmaz', async () => {
    sunucuKur(YONETICI);
    ac('/siparisler/5');
    await screen.findByText('Taslak sipariş');
    // 4457 D5: taslakta onaylayanın ana düğmesi Onayla, Düzenle menüdedir (taslak formu).
    expect(menuOgeleri().filter((a) => a.startsWith('Düzenle'))).toEqual(['Düzenle']);
    cleanup();
    const yazan = sunucuKur(YAZAR);
    ac('/siparisler/6');
    await screen.findByRole('heading', { name: /SS-2026-0005/ });
    await oturumCozuldu(yazan);
    expect(screen.queryByRole('button', { name: /^Düzenle/ })).toBeNull();
    expect(menuOgeleri().filter((a) => a.startsWith('Düzenle'))).toEqual([]);
    cleanup();
    sunucuKur(YONETICI);
    ac('/siparisler/5/yeni-surum');
    expect(await screen.findByText('Yalnız onaylı sipariş yeni sürümle düzenlenir.')).toBeTruthy();
  });

  it('sürüm geçmişi yeniden eskiye: kim, ne zaman, neden, ne değişti; Logo uyarısı; fiyatı görmeyene yalnız "değişti"', async () => {
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5/surumler' ? json(200, REV) : undefined));
    ac('/siparisler/6');
    await sekmeAc('Sürümler');
    const rev1 = await screen.findByRole('listitem', { name: 'Rev 1' });
    expect(within(rev1).getByText('Deneme musteri termini')).toBeTruthy();
    expect(within(rev1).getByText('Termin: 30.10.2026 → 05.11.2026')).toBeTruthy();
    expect(within(rev1).getByText('Kalem 1 birim fiyat: 12,50 TRY → 13,00 TRY')).toBeTruthy();
    const rev2 = screen.getByRole('listitem', { name: 'Rev 2' });
    expect(within(rev2).getByText("Logo'da elle güncellenmeli")).toBeTruthy();
    expect(within(rev2).getByText('Kalem 1 açıklama: — → Kaplamali')).toBeTruthy();
    expect(screen.getByRole('listitem', { name: 'Rev 0' })).toBeTruthy();
    cleanup();
    const gizli = { revizyonlar: [{ ...REV.revizyonlar[1]!, degisiklikler: [{ alan: 'birimFiyat', kalemSira: 1, eski: null, yeni: null, fiyat: true }] }] } satisfies SiparisRevizyonlariCevabi;
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5/surumler' ? json(200, gizli) : undefined));
    ac('/siparisler/6');
    await sekmeAc('Sürümler');
    expect(await screen.findByText('Kalem 1 birim fiyat değişti')).toBeTruthy();
  });
});

describe('İptal edilen siparişi silme (3425 a)', () => {
  const IPTAL = { ...AYRINTI_ONAYLI, id: 7, no: 'SS-2026-0007', durum: 'iptal', iptalNedeni: 'Deneme neden', surum: 4 } satisfies SiparisAyrintisi;
  const ARSIVDE = { ...IPTAL, surum: 5, arsiv: { an: '2026-11-18T09:20:00+03:00', kisi: 'Deneme Yonetici' } } satisfies SiparisAyrintisi;

  it('Arşive kaldır yalnız iptal edilmiş siparişte ve onay yetkilisine çıkar', async () => {
    sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/7' ? json(200, IPTAL) : undefined));
    ac('/siparisler/6');
    await screen.findByRole('button', { name: 'Tamamlandı olarak kapat' });
    expect(menuOgeleri()).toContain('Siparişi iptal et');
    expect(screen.queryByRole('button', { name: 'Arşive kaldır' })).toBeNull();
    cleanup();
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/7' ? json(200, IPTAL) : undefined));
    ac('/siparisler/7');
    await screen.findByText('Sipariş iptal edildi');
    expect(screen.queryByRole('button', { name: 'Arşive kaldır' })).toBeNull();
  });

  it('Arşive kaldır kaydı silmediğini söyler, bildirimle listeye döner', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/7') return json(200, IPTAL);
      if (yontem === 'POST' && yol === '/siparisler/7/arsivle') return json(200, ARSIVDE);
      return undefined;
    });
    ac('/siparisler/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Arşive kaldır' }));
    const pencere = await screen.findByRole('dialog', { name: 'Siparişi arşive kaldır' });
    expect(within(pencere).getByText(/Kayıt kalıcı silinmez/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Arşive kaldır' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/7/arsivle', govde: { surum: 4 } });
    expect(await screen.findByText('SS-2026-0007 arşive kaldırıldı.')).toBeTruthy();
    await screen.findByRole('tab', { name: 'Arşiv' });
  });

  it('arşivdeki sipariş yalnız Arşivden çıkar gösterir; istek sürümle gider', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/7') return json(200, ARSIVDE);
      if (yontem === 'POST' && yol === '/siparisler/7/arsivden-cikar') return json(200, { ...IPTAL, surum: 6 });
      return undefined;
    });
    ac('/siparisler/7');
    expect(await screen.findByText('Sipariş arşivde')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Arşive kaldır' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Arşivden çıkar' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/7/arsivden-cikar', govde: { surum: 5 } });
    await waitFor(() => expect(screen.queryByText('Sipariş arşivde')).toBeNull());
    expect(await screen.findByText('Sipariş arşivden çıkarıldı.')).toBeTruthy();
  });

  it('onay yetkisi olmayan kişi arşivdeki siparişte Arşivden çıkar görmez', async () => {
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/7' ? json(200, ARSIVDE) : undefined));
    ac('/siparisler/7');
    expect(await screen.findByText('Sipariş arşivde')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Arşivden çıkar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arşive kaldır' })).toBeNull();
  });
});

describe('Sipariş ayrıntısında projeler (176 a)', () => {
  const PROJECI: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.projeler', 'projeler.yaz'] };
  const PROJE = {
    id: 90, kod: 'PRJ.90', ad: 'Deneme proje', durum: 'aktif', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, siparisId: 5,
    baslangic: null, bitis: '2026-10-30', bitisBagli: true, aciklama: null, olusturma: '2026-10-03T09:00:00+03:00', guncelleme: null, surum: 1,
    statu: null, ilerleme: null,
  } satisfies Proje;
  const projeler = (yontem: string, yol: string) => {
    // AYRINTI_ONAYLI taslağın kimliğini (5) taşır; /siparisler/6 onu döndürür.
    if (yontem === 'GET' && yol === '/projeler/siparis/5') return json(200, { projeler: [PROJE] } satisfies SiparisProjeleriCevabi);
    if (yontem === 'POST' && yol === '/projeler/siparisten/5/ac') return json(200, { ...PROJE, id: 91, kod: 'PRJ.91' });
    return undefined;
  };

  it('proje okuma yetkisi olmayana bölüm görünmez ve projeler sorulmaz', async () => {
    const istekler = sunucuKur(YONETICI, projeler);
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    await oturumCozuldu(istekler);
    expect(screen.queryByText('Projeler')).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/projeler'))).toBe(false);
  });

  // Kartın düğmesi eksiğe göre değişir; emirler ve projeler ayrı ayrı verilir.
  const DOLU_SATIR = { ...ACILIS_SATIRI, emir: { id: 70, no: 'ORN-E1', durum: 'taslak' as const, rotaBekliyor: false } };
  const ACIK_PROJE = { id: 90, kod: 'PRJ.90', ad: 'Deneme proje', bitis: null };
  const kart = (acilis: Partial<SiparisAcilisiCevabi>, liste: Proje[]) => (yontem: string, yol: string) => {
    if (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5') return json(200, { ...ACILIS, ...acilis });
    if (yontem === 'GET' && yol === '/projeler/siparis/5') return json(200, { projeler: liste } satisfies SiparisProjeleriCevabi);
    return projeler(yontem, yol);
  };
  const EMIRCI: Kullanici = { ...PROJECI, islemler: [...PROJECI.islemler, 'uretim-emirleri.emir-ac'] };
  const ACMA_DUGMESI = /emirleri aç|[Pp]roje aç/;

  it.each([
    ['proje ve emirler tam', { proje: ACIK_PROJE, satirlar: [DOLU_SATIR] }, [PROJE]],
    ['proje bitmiş, açılacak emir yok', { satirlar: [DOLU_SATIR] }, [{ ...PROJE, durum: 'tamamlandi' as const }]],
  ])('5127: %s: açma düğmesi yoktur', async (_ad, acilis, liste) => {
    const istekler = sunucuKur(EMIRCI, kart(acilis, liste));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    await screen.findByText('PRJ.90');
    await screen.findByRole('table', { name: 'Siparişin emirleri' });
    await oturumCozuldu(istekler);
    expect(screen.queryByRole('button', { name: ACMA_DUGMESI })).toBeNull();
  });

  it.each([
    ['projesi var, emri eksik', 'Eksik emirleri aç', { proje: ACIK_PROJE }, [PROJE]],
    ['projesi de emri de yok', 'Proje ve emirleri aç', {}, []],
    ['projesi yok, açılacak emir yok', 'Proje aç', { satirlar: [ACILIS.satirlar[2]!] }, []],
    ['tek projesi iptal, açılacak emir yok', 'Proje aç', { satirlar: [ACILIS.satirlar[2]!] }, [{ ...PROJE, durum: 'iptal' as const }]],
  ])('5127: %s: tek düğme "%s" eksikleri açar', async (_ad, metin, acilis, liste) => {
    const ozel = kart(acilis, liste);
    const istekler = sunucuKur(EMIRCI, (yontem, yol) => (yontem === 'POST' && yol === '/uretim-emirleri/siparis-acilisi/5/ac'
      ? json(200, { projeId: 90, acilan: 0, baglanan: 0, uyarilar: [] }) : ozel(yontem, yol)));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    fireEvent.click(await screen.findByRole('button', { name: metin }));
    expect(screen.getAllByRole('button', { name: ACMA_DUGMESI })).toHaveLength(1);
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.yol).toBe('/uretim-emirleri/siparis-acilisi/5/ac');
  });

  it('5666: açılacak emrin alt parçası varsa "Eksik emirleri aç" önce seçimi gösterir; açılınca düğme kalksa da uyarı pencerede kalır', async () => {
    let acildi = false;
    const ozel = kart({}, [PROJE]);
    const altli = { ...ACILIS, proje: ACIK_PROJE, satirlar: [{ ...ACILIS_SATIRI, altParcalar: { ileti: null, dugumler: [{ dugum: '0.1', ustDugum: '0', katman: 1, malzemeNo: 41, oran: 1, engel: null }] } }], altParcaStogu: [{ malzemeNo: 41, kod: 'DNM-041', ad: null, serbest: 0, bekleyen: 0 }] };
    const istekler = sunucuKur(EMIRCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/uretim-emirleri/siparis-acilisi/5') return json(200, acildi ? { ...altli, satirlar: [DOLU_SATIR] } : altli);
      if (yontem === 'POST' && yol === '/uretim-emirleri/siparis-acilisi/5/ac') { acildi = true; return json(200, { projeId: 90, acilan: 1, baglanan: 0, uyarilar: ['Kalem 1: DNM-041 stoktan karşılanacak, 100 adet eksik.'] }); }
      return ozel(yontem, yol);
    });
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    fireEvent.click(await screen.findByRole('button', { name: 'Eksik emirleri aç' }));
    const pencere = await screen.findByRole('dialog', { name: 'Eksik emirleri aç' });
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(await within(pencere).findByRole('combobox', { name: 'Kalem 1 DNM-041 karşılama' }), { target: { value: 'stok' } });
    fireEvent.click(within(pencere).getByRole('button', { name: '1 emri aç' }));
    const sonuc = await screen.findByRole('dialog', { name: 'Emirler açıldı' });
    expect(within(sonuc).getByRole('listitem').textContent).toBe('Kalem 1: DNM-041 stoktan karşılanacak, 100 adet eksik.');
    expect(screen.queryByText(/^1 emir açıldı\. Kalem 1/)).toBeNull();
    expect(yazmalar(istekler)[0]!.govde).toEqual({ altParcaSecimleri: [{ kalemId: 50, partiId: null, malzemeNo: 41, secim: 'stok' }] });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Eksik emirleri aç' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Emirler açıldı' })).toBeTruthy();
  });

  it('5453: emirsiz geçen "Rework" partisi kartta nedeniyle durur, açılış bildirimi onu da söyler ve düğme onun için çıkmaz', async () => {
    const rework = { ...ACILIS_SATIRI, kalemId: 53, emirTuru: 'rework' as const, rota: null, atlama: 'rework' as const };
    const ozel = kart({ satirlar: [ACILIS_SATIRI, rework] }, []);
    sunucuKur(EMIRCI, (yontem, yol) => (yontem === 'POST' && yol === '/uretim-emirleri/siparis-acilisi/5/ac'
      ? json(200, { projeId: 90, acilan: 1, baglanan: 0, uyarilar: ['Kalem 1: 5 adet Rework partisi için emir açılmadı.'] }) : ozel(yontem, yol)));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    expect(await screen.findByText('Rework türünde yeni emir açılmaz')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ACMA_DUGMESI }));
    expect(await screen.findByText('1 emir açıldı. Kalem 1: 5 adet Rework partisi için emir açılmadı.')).toBeTruthy();
  });

  it('5453: birden çok kalemde uyarı varsa bildirim sayısını söyler, nedenler kartta kalır', async () => {
    const ozel = kart({}, []);
    sunucuKur(EMIRCI, (yontem, yol) => (yontem === 'POST' && yol === '/uretim-emirleri/siparis-acilisi/5/ac'
      ? json(200, { projeId: 90, acilan: 1, baglanan: 0, uyarilar: ['Birinci uyarı.', 'İkinci uyarı.'] }) : ozel(yontem, yol)));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    fireEvent.click(await screen.findByRole('button', { name: ACMA_DUGMESI }));
    expect(await screen.findByText('1 emir açıldı. 2 kalemde uyarı var; nedeni kartta.')).toBeTruthy();
  });

  it('5127: emir açma yetkisi olmayan, projesi olan siparişte eksik emir için düğme görmez', async () => {
    const istekler = sunucuKur(PROJECI, kart({ proje: ACIK_PROJE }, [PROJE]));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    await screen.findByText('PRJ.90');
    await oturumCozuldu(istekler);
    expect(screen.queryByRole('button', { name: ACMA_DUGMESI })).toBeNull();
  });

  it('emir açma yetkisi olmayan, projesiz siparişte projeyi formdan açar; gövde firmasız gider', async () => {
    const istekler = sunucuKur(PROJECI, kart({}, []));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    fireEvent.click(await screen.findByRole('button', { name: 'Proje aç' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/^Proje no/), { target: { value: 'prj.91' } });
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'Deneme proje 2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Projeyi aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const istek = yazmalar(istekler)[0]!;
    expect(istek.yol).toBe('/projeler/siparisten/5/ac');
    expect(istek.govde).toEqual({ kod: 'PRJ.91', ad: 'Deneme proje 2', baslangic: null, bitis: '2026-10-30', aciklama: null });
  });

  it('5502: siparişten proje: ad ve bitiş siparişten önerilir; proje no yazılmadan istek gitmez, imleç oraya gider', async () => {
    const istekler = sunucuKur(PROJECI, kart({}, []));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    fireEvent.click(await screen.findByRole('button', { name: 'Proje aç' }));
    const pencere = within(await screen.findByRole('dialog'));
    const onerilen = pencere.getByLabelText<HTMLInputElement>(/^Ad/).value;
    expect(onerilen).toMatch(/ \S+$/);
    fireEvent.click(pencere.getByRole('button', { name: 'Projeyi aç (1 eksik)' }));
    expect(await pencere.findByText('Proje no yazın.')).toBeTruthy();
    const no = pencere.getByLabelText(/^Proje no/);
    expect(document.activeElement).toBe(no);
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(no, { target: { value: 'prj.91' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Projeyi aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toEqual({ kod: 'PRJ.91', ad: onerilen, baslangic: null, bitis: '2026-10-30', aciklama: null });
  });

  it('4974: "Projeyi aç"a çift basış tek istek gönderir; reddedilince yeniden basış aynı istek kimliğiyle gider', async () => {
    let cevap = () => json(500, { kod: 'SUNUCU', mesaj: 'ORN hata' });
    const istekler = sunucuKur(PROJECI, (yontem, yol) => (yontem === 'POST' ? cevap() : kart({}, [])(yontem, yol)));
    ac('/siparisler/6');
    await sekmeAc('Proje ve emirler');
    fireEvent.click(await screen.findByRole('button', { name: 'Proje aç' }));
    const pencere = await screen.findByRole('dialog');
    const listeSayisi = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === '/projeler/siparis/5').length;
    const once = listeSayisi();
    fireEvent.change(within(pencere).getByLabelText(/^Proje no/), { target: { value: 'prj.91' } });
    const form = pencere.querySelector('form')!;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(await within(pencere).findByRole('alert')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(1);
    await waitFor(() => expect(listeSayisi()).toBeGreaterThan(once));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Projeyi aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    const [ilk, ikinci] = yazmalar(istekler).map((i) => i.baslik[ISTEK_KIMLIGI_BASLIGI]);
    expect(ilk).toMatch(/^[0-9a-f-]{36}$/);
    expect(ikinci).toBe(ilk);
    expect(within(pencere).queryByText(/Proje açılmış olabilir/)).toBeNull();
    cevap = () => json(422, { kod: 'GECERSIZ', mesaj: 'ORN kimlik reddi' });
    await waitFor(() => expect((within(pencere).getByRole('button', { name: 'Projeyi aç' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Projeyi aç' }));
    expect(await within(pencere).findByText(/Proje açılmış olabilir/)).toBeTruthy();
    expect(within(pencere).queryByText('ORN kimlik reddi')).toBeNull();
  });

  it('taslak siparişte proje açma düğmesi yoktur', async () => {
    sunucuKur(PROJECI, (yontem, yol) => (yontem === 'GET' && yol === '/projeler/siparis/5' ? json(200, { projeler: [] }) : undefined));
    ac('/siparisler/5');
    // 4457 D5: taslakta Proje ve emirler sekmesi yoktur (proje onaylı siparişten açılır).
    await screen.findByText('Taslak sipariş');
    expect(screen.queryByRole('tab', { name: /^Proje ve emirler/ })).toBeNull();
    expect(screen.queryByRole('button', { name: ACMA_DUGMESI })).toBeNull();
  });
});

// 815 (699/3 a): plana yalnız emrin önceliği girer; çarpan verilmez, eski kayıtlar yalnız geçmiş olarak okunur.
describe('Sipariş ayrıntısında çarpan geçmişi (815)', () => {
  const carpanVar: Ozel = (yontem, yol) => (yontem === 'GET' && yol === '/plan/siparisler/5/carpan' ? json(200, CARPAN_VAR) : undefined);

  it('geçmiş gerekçe ve kişiyle salt okunur görünür; planlamacı da müdür de çarpan veremez, yazma ve bant isteği gitmez', async () => {
    for (const kisi of [PLANLAMACI, YONETICI]) {
      const istekler = sunucuKur(kisi, carpanVar);
      ac('/siparisler/6');
      await sekmeAc('Üretim');
      const kart = (await screen.findByRole('heading', { name: 'Öncelik çarpanı geçmişi' })).closest('section')!;
      expect(await within(kart).findByText('Ilk deneme')).toBeTruthy();
      expect(within(kart).getByText('Deneme gerekce')).toBeTruthy();
      expect(within(kart).getByText('×1,2')).toBeTruthy();
      expect(within(kart).getByText(/yalnız üretim emrinin önceliği girer/)).toBeTruthy();
      await oturumCozuldu(istekler);
      expect(screen.queryByRole('button', { name: 'Çarpan ver' })).toBeNull();
      expect(yazmalar(istekler)).toHaveLength(0);
      expect(istekler.some((i) => i.yol.includes('/bant'))).toBe(false);
      cleanup();
    }
  });

  it('çarpan okuma yetkisi olmayana kart çizilmez, istek gitmez (237 a); fiyat görmek ve plan yazmak tek başına yetmez (3401-1 a)', async () => {
    for (const kisi of [OKUYUCU, FIYAT_OKUYUCU, { ...OKUYUCU, islemler: [...KOK, 'plan.yaz'] } satisfies Kullanici]) {
      const istekler = sunucuKur(kisi);
      ac('/siparisler/6');
      await sekmeAc('Üretim');
      await oturumCozuldu(istekler);
      expect(screen.queryByRole('heading', { name: 'Öncelik çarpanı geçmişi' })).toBeNull();
      expect(istekler.some((i) => i.yol.startsWith('/plan/'))).toBe(false);
      cleanup();
    }
  });

  it('geçmişi olmayan siparişte kart çizilmez', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...KOK, 'siparisler.fiyat-oku', 'finans.maliyet-oku'] });
    ac('/siparisler/6');
    await sekmeAc('Üretim');
    await waitFor(() => expect(istekler.some((i) => i.yol === '/plan/siparisler/5/carpan')).toBe(true));
    expect(screen.queryByRole('heading', { name: 'Öncelik çarpanı geçmişi' })).toBeNull();
  });
});

describe('4423 yeni kayıt listenin sayfasında', () => {
  const arama = () => screen.getByTestId('arama').textContent;

  it('yazamayan ?yeni=1 ile de listeyi görür: form ve Yeni düğmesi yoktur (sipariş ve teklif)', async () => {
    sunucuKur(OKUYUCU);
    ac('/siparisler?yeni=1');
    expect(await screen.findByRole('heading', { name: 'Satış siparişleri' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Yeni satış siparişi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni sipariş' })).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU);
    ac('/siparisler/teklifler?yeni=1');
    expect(await screen.findByRole('heading', { name: 'Teklifler' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Yeni teklif' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni teklif' })).toBeNull();
  });

  it('Yeni sipariş formu listenin yerinde açar; değişiksiz Vazgeç sormadan listeye döner', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni sipariş' }));
    const form = await screen.findByRole('region', { name: 'Yeni satış siparişi' });
    expect(arama()).toBe('?yeni=1');
    expect(screen.queryByRole('heading', { name: 'Satış siparişleri' })).toBeNull();
    await within(form).findByRole('combobox', { name: /^Müşteri/ });
    fireEvent.click(within(form).getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByRole('heading', { name: 'Satış siparişleri' })).toBeTruthy();
    expect(arama()).toBe('');
    expect(screen.queryByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' })).toBeNull();
  });

  it('Yeni geçmişe yazılır: geri listeye döner, ileri formu boş açar', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni sipariş' }));
    const kutu = await within(await screen.findByRole('region', { name: 'Yeni satış siparişi' })).findByRole('combobox', { name: /^Müşteri/ });
    fireEvent.change(kutu, { target: { value: 'Deneme' } });
    fireEvent.click(screen.getByTestId('geri'));
    expect(await screen.findByRole('heading', { name: 'Satış siparişleri' })).toBeTruthy();
    expect(arama()).toBe('');
    fireEvent.click(screen.getByTestId('ileri'));
    const form = await screen.findByRole('region', { name: 'Yeni satış siparişi' });
    expect(arama()).toBe('?yeni=1');
    expect((await within(form).findByRole('combobox', { name: /^Müşteri/ }) as HTMLInputElement).value).toBe('');
  });

  it('yazılmış siparişte kapatma sorar; Vazgeç formda bırakır, "Kaydetmeden çık" listeye döner', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler?yeni=1');
    await screen.findByRole('region', { name: 'Yeni satış siparişi' });
    expect(kirliAdlar()).toEqual([]);
    await musteriSec();
    expect(kirliAdlar()).toEqual(['Yeni satış siparişi']);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni satış siparişi: kapat' }));
    const soru = await screen.findByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' });
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByRole('region', { name: 'Yeni satış siparişi' })).toBeTruthy();
    expect(arama()).toBe('?yeni=1');
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Özet' })).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' })).getByRole('button', { name: 'Kaydetmeden çık' }));
    expect(await screen.findByRole('heading', { name: 'Satış siparişleri' })).toBeTruthy();
    expect(arama()).toBe('');
  });

  it('Yeni teklif Teklifler sayfasında açılır; Vazgeç listeye döner', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler/teklifler');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni teklif' }));
    const form = await screen.findByRole('region', { name: 'Yeni teklif' });
    expect(arama()).toBe('?yeni=1');
    fireEvent.click(await within(form).findByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByRole('heading', { name: 'Teklifler' })).toBeTruthy();
    expect(arama()).toBe('');
  });

  it('eski adresler ve Ctrl K komutları formu listenin sayfasında açar; toplu yükleme adresi listeye döner', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler/yeni');
    expect(await screen.findByRole('region', { name: 'Yeni satış siparişi' })).toBeTruthy();
    expect(arama()).toBe('?yeni=1');
    cleanup();
    sunucuKur(FIYATCI);
    ac('/siparisler/teklifler/yeni');
    expect(await screen.findByRole('region', { name: 'Yeni teklif' })).toBeTruthy();
    cleanup();
    sunucuKur({ ...FIYATCI, islemler: [...FIYATCI.islemler, 'siparisler.toplu-yukle'] });
    ac('/siparisler/toplu-yukleme');
    expect(await screen.findByRole('heading', { name: 'Satış siparişleri' })).toBeTruthy();
    expect(arama()).toBe('');
    expect(screen.queryByText(/Toplu yükleme/)).toBeNull();
    expect(komutlar.filter((k) => k.anahtar.endsWith('-yeni')).map((k) => k.yol)).toEqual(['/siparisler?yeni=1', '/siparisler/teklifler?yeni=1']);
  });
});

describe('Yeni satış siparişi', () => {
  it('müşteri ve kart tek kutudan yazılıp kimlikle seçilir (ikinci seçim yok); gövde tekrar korumalı gider ve ayrıntıya geçilir', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
    await kartSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '1,5' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 birim fiyat/), { target: { value: '12,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));

    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const istek = yazmalar(istekler)[0]!;
    expect(istek.yol).toBe('/siparisler/ekle');
    expect(istek.govde).toMatchObject({
      firmaId: 7, termin: '2026-12-31', paraBirimi: 'TRY', kdvOrani: '20',
      satirlar: [{ malzemeNo: 31, miktar: '1.5', birimFiyat: '12.5', termin: null, aciklama: null }],
    });
    expect(Object.keys(istek.baslik).map((k) => k.toLowerCase())).toContain(ISTEK_KIMLIGI_BASLIGI.toLowerCase());
    await screen.findByText('Taslak sipariş');
  });

  it('4026 kayıttan sonra formun PDF\'i siparişin klasörüne kişinin hakkıyla eklenir; fiyatı görmeyende eklenmez', async () => {
    const DOSYACI: Kullanici = { ...FIYATCI, islemler: [...FIYATCI.islemler, 'sayfa.ortak-dosyalar'] };
    pdf.klasore.mockClear();
    const istekler = sunucuKur(DOSYACI, (yontem, yol) => {
      if (yontem === 'POST' && yol === '/siparisler/ekle') return json(200, { ...AYRINTI_TASLAK, onaylayan: 'ORN Onaylayan' });
      if (yol === `/ortak-dosyalar/kayit/siparis/${String(AYRINTI_TASLAK.id)}`) return json(200, { klasorId: 11 });
      if (yol === `/ortak-dosyalar/kayit/siparis/${String(AYRINTI_TASLAK.id)}/fiyatli-formlar-ac`) return json(200, { klasorId: 12 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/12/yukle') return json(200, {});
      return undefined;
    });
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
    await kartSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 birim fiyat/), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/ortak-dosyalar/klasorler/12/yukle')).toBe(true), { timeout: 5000 });
    expect(istekler.find((i) => i.yol === '/ortak-dosyalar/klasorler/12/yukle')?.govde).toMatchObject({ ad: `Satış siparişi ${AYRINTI_TASLAK.no}.pdf` });
    // 5820: klasördeki PDF'in "Onaylayan"ı kaydın cevabındandır.
    expect(pdf.klasore.mock.calls.map(([v]) => v.onaylayan)).toEqual(['ORN Onaylayan']);
    expect(await screen.findByText("Sipariş formunun PDF'i sipariş klasöründe Fiyatlı formlar'a eklendi.")).toBeTruthy();

    cleanup();
    // Test2 N1: klasörler açık ve yazılabilir olsa da fiyat görmeyen (planlama rolleri gibi) fiyatsız PDF'i yüklemez.
    const istekler2 = sunucuKur({ ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.ortak-dosyalar'] }, (yontem, yol) => {
      if (yontem === 'POST' && yol === '/siparisler/ekle') return json(200, AYRINTI_FIYATSIZ);
      if (yol === `/ortak-dosyalar/kayit/siparis/${String(AYRINTI_FIYATSIZ.id)}`) return json(200, { klasorId: 11 });
      if (yol.endsWith('/fiyatli-formlar-ac')) return json(200, { klasorId: 12 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol.endsWith('/yukle')) return json(200, {});
      return undefined;
    });
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
    await kartSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler2)).toHaveLength(1));
    await screen.findByText('Taslak sipariş');
    // Ayrıntı sayfası kendi dosya kartı için klasörü okuyabilir; yükleme yapılmaz.
    expect(istekler2.some((i) => i.yol.endsWith('/yukle') || i.yol.endsWith('/fiyatli-formlar-ac') || i.yol.startsWith('/dosyalar'))).toBe(false);
    expect(screen.queryByText(/PDF/)).toBeNull();
  });

  it('4038 (Test2 I3) siparişin klasörü yoksa Fiyatlı formlar açtırılmaz, PDF yüklenmez ve nedeni söylenir', async () => {
    const istekler = sunucuKur({ ...FIYATCI, islemler: [...FIYATCI.islemler, 'sayfa.ortak-dosyalar'] }, (yontem, yol) => {
      if (yontem === 'POST' && yol === '/siparisler/ekle') return json(200, AYRINTI_TASLAK);
      if (yol === `/ortak-dosyalar/kayit/siparis/${String(AYRINTI_TASLAK.id)}`) return json(200, { klasorId: null });
      if (yol.endsWith('/fiyatli-formlar-ac')) return json(200, { klasorId: 12 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol.endsWith('/yukle')) return json(200, {});
      return undefined;
    });
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
    await kartSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 birim fiyat/), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    expect(await screen.findByText("Sipariş klasörü bulunamadığı için PDF Ortak Dosyalar'a eklenmedi.", {}, { timeout: 5000 })).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/fiyatli-formlar-ac') || i.yol.endsWith('/yukle'))).toBe(false);
  });

  it('4026 yükleme hata verirse sipariş kayıtlı kalır, "eklenemedi" denir (Test2 N2); Ortak Dosyalar hakkı yoksa hiç sorulmaz (N3)', async () => {
    const istekler = sunucuKur({ ...FIYATCI, islemler: [...FIYATCI.islemler, 'sayfa.ortak-dosyalar'] }, (yontem, yol) => {
      if (yontem === 'POST' && yol === '/siparisler/ekle') return json(200, AYRINTI_TASLAK);
      if (yol === `/ortak-dosyalar/kayit/siparis/${String(AYRINTI_TASLAK.id)}`) return json(200, { klasorId: 11 });
      if (yol.endsWith('/fiyatli-formlar-ac')) return json(200, { klasorId: 12 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol.endsWith('/yukle')) return json(500, { kod: 'SUNUCU', mesaj: 'Deneme sunucu hatası.' } satisfies HataGovdesi);
      return undefined;
    });
    const doldurVeAc = async () => {
      ac('/siparisler/yeni');
      await musteriSec();
      fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
      await kartSec();
      fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '2' } });
      fireEvent.change(screen.getByLabelText(/^Kalem 1 birim fiyat/), { target: { value: '10' } });
      fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    };
    await doldurVeAc();
    expect(await screen.findByText(/^Sipariş formunun PDF'i Ortak Dosyalar'a eklenemedi: Deneme sunucu hatası/, {}, { timeout: 5000 })).toBeTruthy();
    expect(await screen.findByText('Taslak sipariş')).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/yukle'))).toBe(true);

    cleanup();
    const istekler2 = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_TASLAK) : undefined));
    await doldurVeAc();
    await screen.findByText('Taslak sipariş');
    expect(await screen.findByText("Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi.")).toBeTruthy();
    expect(istekler2.some((i) => i.yol.startsWith('/ortak-dosyalar') || i.yol.startsWith('/dosyalar'))).toBe(false);
  });

  it('fiyat yetkisi olmayan fiyat alanını görmez; kalem fiyatsız gider (201 a)', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_FIYATSIZ) : undefined));
    ac('/siparisler/yeni');
    await oturumCozuldu(istekler);
    expect(screen.queryByLabelText(/^Kalem 1 birim fiyat/)).toBeNull();
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
    await kartSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ malzemeNo: 31, miktar: '3', birimFiyat: null }] });
  });

  it('3244 b: termin gün yazılınca tarih, tarih yazılınca gün hesaplanır; kalem termini siparişten dolu gelir', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Sipariş tarihi/), { target: { value: '2026-11-14' } });
    fireEvent.change(screen.getByLabelText('Termin süresi (gün)'), { target: { value: '45' } });
    expect((screen.getByLabelText(/^Termin( \*)?$/) as HTMLInputElement).value).toBe('2026-12-29');
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2027-01-13' } });
    expect((screen.getByLabelText('Termin süresi (gün)') as HTMLInputElement).value).toBe('60');
    await kartSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '100' } });
    expect((screen.getByLabelText(/^Kalem 1 termin/) as HTMLInputElement).value).toBe('2027-01-13');
    ayrintiAc();
    expect(screen.getByText('Sipariş termini')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ siparisTarihi: '2026-11-14', termin: '2027-01-13', satirlar: [{ termin: null }] });
  });

  it('3429-4 (E b): kalem siparişte partilere bölünmez; tek seri emir açılır, bölme üretim emrinde', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText('Termin süresi (gün)'), { target: { value: '45' } });
    await kartSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '100' } });
    expect(screen.queryByRole('button', { name: 'Parti ekle' })).toBeNull();
    expect(screen.queryByLabelText(/^Kalem 1 parti/)).toBeNull();
    ayrintiAc();
    const cesit = screen.getByLabelText('Kalem 1 üretim çeşidi');
    expect(within(cesit).getByText('100 Seri')).toBeTruthy();
    expect(within(cesit).getByText(/Onayda tek emir açılır; FAI, numune gibi partiler üretim emrinde bölünür\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ partiler: [] }] });
  });

  it('3429-3 F: kalemin karşılama yolu seçilir; Stoktan seçilince üretim çeşidi gizlenir, gövdede yol gider ve parti gitmez', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText('Termin süresi (gün)'), { target: { value: '45' } });
    await kartSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '7' } });
    const yol = screen.getByLabelText(/^Kalem 1 karşılama/) as HTMLSelectElement;
    expect(yol.value).toBe('uret');
    ayrintiAc();
    expect(screen.getByText(/^Onayda tek emir açılır/)).toBeTruthy();
    fireEvent.change(yol, { target: { value: 'stok' } });
    expect(screen.queryByLabelText('Kalem 1 üretim çeşidi')).toBeNull();
    expect(screen.getByText('Emir açılmaz; onayda eldeki stok kadar depoya ayırma isteği açılır. Eksik kalan için istek açılmaz.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ karsilama: 'stok', partiler: [] }] });
  });

  it('3429-3 F: ticari mal kartında "Üret" sunulmaz, yol "Stoktan" olur (sunucu bu kalemde emir açmaz)', async () => {
    const ticari = { ...MALZEMELER, satirlar: [{ no: 33, kod: 'DNM-003', ad: 'Deneme Rulman', tur: 'ticari', birim: 'adet', aciklamalar: [], yerlilikOrani: null, revizyon: null }], toplam: 1 } satisfies MalzemeSecenekleriCevabi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol.startsWith('/siparisler/malzeme-secenekleri')) return json(200, ticari);
      return yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_TASLAK) : undefined;
    });
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText('Termin süresi (gün)'), { target: { value: '45' } });
    await kartSec('Deneme Rulman');
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '7' } });
    const yol = screen.getByLabelText(/^Kalem 1 karşılama/) as HTMLSelectElement;
    expect(yol.value).toBe('stok');
    expect([...yol.options].map((o) => o.value)).toEqual(['stok', 'satin-al']);
    expect(screen.queryByLabelText('Kalem 1 üretim çeşidi')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ malzemeNo: 33, karsilama: 'stok', partiler: [] }] });
  });

  it('3427-3 a, 3429-4: eski kayıttaki partiler ve elle seçilmiş rota salt okunur görünür, değişmeden geri gider', async () => {
    const rotali = { ...AYRINTI_TASLAK, satirlar: [
      { ...SATIR, partiler: [{ id: 1, emirTuru: 'fai', adet: '10.000', rotaId: 2 }, { id: 2, emirTuru: 'seri', adet: '90.000', rotaId: null }] },
    ] } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, rotali)
      : yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, rotali) : undefined));
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    ayrintiAc();
    const cesit = screen.getByLabelText('Kalem 1 üretim çeşidi');
    expect([within(cesit).getByText('10 FAI'), within(cesit).getByText('90 Seri')]).toHaveLength(2);
    expect(within(cesit).getByText('Eski kayıt: partiler değişmeden kalır; yeni bölme üretim emrinde yapılır. Elle seçilmiş rota korunur.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Parti ekle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ partiler: [{ emirTuru: 'fai', adet: '10', rotaId: 2 }, { emirTuru: 'seri', adet: '90', rotaId: null }] }] });
  });

  it('onaylı siparişin düzenleme adresi çıkışsız kalmaz: siparişe dönülür, onaylayabilen yeni sürüme geçer', async () => {
    const onayli = { ...AYRINTI_TASLAK, durum: 'onayli' } satisfies SiparisAyrintisi;
    const kur = (kim: Kullanici) => { sunucuKur(kim, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, onayli) : undefined)); ac('/siparisler/5/duzenle'); };
    kur(FIYATCI);
    expect((await screen.findByRole('link', { name: 'Siparişe dön' })).getAttribute('href')).toBe('/siparisler/5');
    expect(screen.queryByRole('link', { name: 'Yeni sürümle düzenle' })).toBeNull();
    cleanup();
    kur({ ...FIYATCI, islemler: [...FIYATCI.islemler, 'siparisler.onayla'] });
    expect((await screen.findByRole('link', { name: 'Yeni sürümle düzenle' })).getAttribute('href')).toBe('/siparisler/5/yeni-surum');
  });

  it('4763: Logo\'dan terminsiz alınan sipariş formda boş terminle açılır, termin girilmeden kaydedilmez, girilince gider', async () => {
    const terminsiz = { ...AYRINTI_TASLAK, termin: null } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, terminsiz)
      : yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    const termin = screen.getByLabelText<HTMLInputElement>(/^Termin/, { selector: 'input[type="date"]' });
    expect(termin.value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    expect(await screen.findByText('Termin zorunlu.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(termin, { target: { value: '2026-11-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ termin: '2026-11-20' });
  });

  it('4515 D5b (2 a): Logo\'dan alınmış onay bekleyen kartlı kalem formda uyarıyla açılır, kayıt durmaz', async () => {
    const uyarili = { ...AYRINTI_TASLAK, satirlar: [{ ...SATIR, kartUyarisi: 'Kart onay bekliyor (Logo\'dan alındı).' }] } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, uyarili)
      : yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, uyarili) : undefined));
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    expect(await screen.findByText('Kart onay bekliyor (Logo\'dan alındı).')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
  });

  it('3429-4 Arayüz: eski partili kalemde miktar değişince kayıt durur, "Partileri kaldır" tek seri emre çevirir', async () => {
    const partili = { ...AYRINTI_TASLAK, satirlar: [
      { ...SATIR, partiler: [{ id: 1, emirTuru: 'fai', adet: '10.000', rotaId: null }, { id: 2, emirTuru: 'seri', adet: '90.000', rotaId: null }] },
    ] } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, partili)
      : yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, partili) : undefined));
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    ayrintiAc();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    expect(await screen.findByText('Miktar eski partilerle tutmuyor; "Partileri kaldır" ile kalemi tek seri emre çevirin.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Partileri kaldır' }));
    const cesit = screen.getByLabelText('Kalem 1 üretim çeşidi');
    expect(within(cesit).getByText('120 Seri')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Partileri kaldır' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ miktar: '120', partiler: [] }] });
  });

  it('kalem kartı yeni seçime kadar kalır: yazıp seçmeyince önceki kart gider, ipucu söyler; seçilen kart başka satırda yinelenmez', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
    await kartSec();
    const kutu = screen.getByRole('combobox', { name: /^Kalem 1 malzeme adı/ }) as HTMLInputElement;
    const kod = screen.getByRole('combobox', { name: /^Kalem 1 malzeme kodu/ }) as HTMLInputElement;
    expect([kod.value, kutu.value]).toEqual(['DNM-001', 'Deneme Braket']);
    fireEvent.change(kutu, { target: { value: 'baska' } });
    expect(screen.getByText('Seçmezseniz Deneme Braket kalır.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ malzemeNo: 31, miktar: '2' }] });
  });

  it('3244 b: kalem termini elle değişince "Elle" olur ve gövdede gider; "Siparişe bağla" geri bağlar', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    ayrintiAc();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 termin/), { target: { value: '2026-10-20' } });
    expect(screen.getByText('Elle')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Siparişe bağla' }));
    expect(screen.getByText('Sipariş termini')).toBeTruthy();
    expect((screen.getByLabelText(/^Kalem 1 termin/) as HTMLInputElement).value).toBe('2026-10-30');
    fireEvent.change(screen.getByLabelText(/^Kalem 1 termin/), { target: { value: '2026-10-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ termin: '2026-10-20' }] });
  });

  it('boş zorunlu alanlar istemcide yakalanır; istek gitmez', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/yeni');
    fireEvent.click(await screen.findByRole('button', { name: /^Taslak aç/ }));
    expect(await screen.findByText('Firma seçin.')).toBeTruthy();
    expect(screen.getByText('Malzeme kartı seçin.')).toBeTruthy();
    expect(screen.getByText('Termin zorunlu.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  it('sunucunun alan hatası ilgili alanda görünür', async () => {
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/ekle'
      ? hata(422, { kod: 'GECERSIZ', mesaj: 'Firma müşteri değil.', alan: 'firmaId' })
      : undefined));
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
    await kartSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    expect(await screen.findByText('Firma müşteri değil.')).toBeTruthy();
  });

  it('taslak düzenlemede kayıt dolu açılır ve güncelleme açılış sürümünü taşır', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    expect((screen.getByLabelText(/^Müşteri sipariş no/) as HTMLInputElement).value).toBe('DM-100');
    expect((screen.getByLabelText(/^Kalem 1 miktar/) as HTMLInputElement).value).toBe('100');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({
      yol: '/siparisler/5/guncelle', govde: { surum: 2, firmaId: 7, musteriSiparisNo: 'DM-100', satirlar: [{ malzemeNo: 31, miktar: '100', birimFiyat: '12.5' }] },
    });
  });

  it('emre bağlı kalemde miktar ve kart kilitli, silinemez; kimliğiyle gider (SIP-19)', async () => {
    const ikinci = { ...SATIR, id: 51, sira: 2, miktar: '20' };
    const geriAlinmis = { ...AYRINTI_TASLAK, satirlar: [{ ...SATIR, emreBagli: true }, ikinci] } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/5') return json(200, geriAlinmis);
      return yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, geriAlinmis) : undefined;
    });
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    expect((screen.getByLabelText(/^Kalem 1 miktar/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Kalem 2 miktar/) as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByRole('button', { name: 'Kalem 1 sil' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Kalem 2 sil' })).toBeTruthy();
    ayrintiAc();
    expect(screen.getByText('Üretim emri açıldı; yalnız termin değişir.')).toBeTruthy();
    // Kilitli kalemde kart arama kutusu yok, kart metni salt okunur; bağsız kalemde kutu var.
    expect(screen.queryByRole('combobox', { name: /^Kalem 1 malzeme adı/ })).toBeNull();
    expect(screen.getByRole('combobox', { name: /^Kalem 2 malzeme adı/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ id: 50, miktar: '100' }, { id: 51, miktar: '20' }] });
  });

  it('ödeme vadesi gün olarak gider; boşsa null, kesirli değer istemcide yakalanır (205 a)', async () => {
    const vadeli = { ...AYRINTI_TASLAK, odemeVadesiGun: 60 } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/5') return json(200, vadeli);
      return yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, vadeli) : undefined;
    });
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    const vade = (await screen.findByLabelText(/^Ödeme vadesi/)) as HTMLInputElement;
    expect(vade.value).toBe('60');
    // E-9: plan sırası vadeyi henüz okumaz; ipucu bunu söyler, yalnız proje maliyeti kullanır.
    expect(screen.getByTitle('Proje maliyeti finansmanı bu vadeden hesaplar; plan sırası henüz okumaz.')).toBeTruthy();
    fireEvent.change(vade, { target: { value: '30,5' } });
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    expect(await screen.findByText('Ödeme vadesi tam gün olmalı.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(vade, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ odemeVadesiGun: 90 });
  });

  it('4341 T5 (Risk r3): eski serbest metinli, vadesi boş sipariş başka alan değişince kaydedilir; ödeme koşulu ve vade aynen gider', async () => {
    // 3400-4 biçimli eski metin seçime çözülür ("..., çek ile" -> Çek); seçiciye dokunulmadıkça yeniden yazılmaz, vade önerilmez.
    const eski = { ...AYRINTI_TASLAK, odemeKosulu: 'Terminden itibaren 30 gün vadeli, çek ile', odemeVadesiGun: null } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/5') return json(200, eski);
      return yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, eski) : undefined;
    });
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    expect(screen.getByLabelText<HTMLSelectElement>('Ödeme çeşidi').value).toBe('3');
    expect(screen.getByLabelText<HTMLSelectElement>('Ödeme yöntemi').value).toBe('6');
    expect((await screen.findByLabelText<HTMLInputElement>(/^Ödeme vadesi/)).value).toBe('');
    fireEvent.change(screen.getByLabelText(/^Müşteri sipariş no/), { target: { value: 'DM-101' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ musteriSiparisNo: 'DM-101', odemeKosulu: 'Terminden itibaren 30 gün vadeli, çek ile', odemeVadesiGun: null });
  });

  it('4341: siparişte ödeme çeşidi ve yöntemi Ayarlar listesinden seçilir; vadeli çeşit seçilince boş vade önerilir ve değiştirilebilir', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    const cesit = screen.getByLabelText<HTMLSelectElement>('Ödeme çeşidi');
    expect([...cesit.options].map((o) => o.text)).toEqual(['Belirtilmedi', 'Şimdi peşin', 'Terminde peşin', 'Terminden itibaren … vadeli', 'Şimdiden itibaren … vadeli', 'Diğer (elle yazılır)']);
    expect([...screen.getByLabelText<HTMLSelectElement>('Ödeme yöntemi').options].map((o) => o.text)).toEqual(['Belirtilmedi', 'Açık hesap', 'Çek', 'Nakit', 'Havale / EFT']);
    fireEvent.change(cesit, { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Vade'), { target: { value: '45' } });
    fireEvent.change(screen.getByLabelText('Ödeme yöntemi'), { target: { value: '6' } });
    expect(screen.getByText('Formda: Terminden itibaren 45 gün vadeli, Çek')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/^Ödeme vadesi/).value).toBe('45');
    fireEvent.change(screen.getByLabelText(/^Ödeme vadesi/), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ odemeKosulu: 'Terminden itibaren 45 gün vadeli, Çek', odemeVadesiGun: 50 });
  });

  it('4341: ödeme seçenekleri alınamazsa sipariş formu açılmaz, hata ve yeniden dene görünür', async () => {
    sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/odeme-secenekleri'
      ? hata(500, { kod: 'SUNUCU', mesaj: 'Beklenmeyen hata.' }) : undefined));
    ac('/siparisler/yeni');
    expect(await screen.findByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
    expect(screen.queryByLabelText('Ödeme çeşidi')).toBeNull();
  });

  it('düzenleme ceza alanlarını korur; boşaltılan alan null gider', async () => {
    // Sunucu numeric metni "1.000" biçiminde verir; belirsiz sayı sanılıp düzenleme kilitlenmemeli.
    const cezali = { ...AYRINTI_TASLAK, cezaOraniGun: '0.100', cezaTavaniOrani: '10.00', satirlar: [{ ...SATIR, miktar: '1.000' }] } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/5') return json(200, cezali);
      return yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, cezali) : undefined;
    });
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    expect(((await screen.findByLabelText(/^Gecikme cezası/)) as HTMLInputElement).value).toBe('0,1');
    fireEvent.change(screen.getByLabelText(/^Ceza tavanı/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ cezaOraniGun: '0.1', cezaTavaniOrani: null });
  });
});

describe('Fiyat görmeyen yazarda ceza ve vade (3401-2 a)', () => {
  it('ceza ve vade alanları yerine kilit çizilir; kayıtta gönderilmez (null), zorunlu denetimine takılmaz', async () => {
    const cezali = { ...AYRINTI_TASLAK, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/5') return json(200, cezali);
      return yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, cezali) : undefined;
    });
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    await oturumCozuldu(istekler);
    expect(screen.queryByLabelText(/^Gecikme cezası/)).toBeNull();
    expect(screen.queryByLabelText(/^Ceza tavanı/)).toBeNull();
    expect(screen.queryByLabelText(/^Ödeme vadesi/)).toBeNull();
    expect(screen.getAllByLabelText('Yetkiniz yok: Sipariş fiyatını görür').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null });
  });
});

// 4457 D3: teklif sayfasında da ikincil işler başlıktaki "Diğer işlemler" menüsündedir (menudenSec yukarıda, D5).
// `bekle`: menü oturum ve yetki çözülünce çizilir; öğe beklenen yerde düğme beklenir.
async function teklifMenuOgeleri(bekle = false): Promise<string[]> {
  const dugme = bekle ? await screen.findByRole('button', { name: /: diğer işlemler$/ }) : screen.queryByRole('button', { name: /: diğer işlemler$/ });
  if (dugme === null) return [];
  fireEvent.click(dugme);
  const ogeler = (await screen.findAllByRole('menuitem')).map((o) => o.textContent?.trim() ?? '');
  fireEvent.click(dugme);
  return ogeler;
}

describe('Teklifler', () => {
  it('liste firma, istenen teslim, son sürüm ve durumu gösterir; sekme süzgeç gönderir', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler/teklifler');
    await screen.findByText('Deneme braket ihtiyacı');
    const satir = within(screen.getAllByRole('row').find((s) => s.textContent?.includes('TK-2026-0021'))!);
    expect(satir.getByText('Deneme Musteri A')).toBeTruthy();
    expect(satir.getByText('15.11.2026')).toBeTruthy();
    expect(satir.getByText('Sürüm 1')).toBeTruthy();
    expect(satir.getByText('Müşteride')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Kabul edildi' }));
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/siparisler/teklifler/birlesik?') && i.yol.includes('durum=kabul'))).toBe(true));
  });

  it('föy sürüm fiyatlarını, toplamı ve koşulları sunucudan gösterir; geçmişte sürüm listelenir', async () => {
    sunucuKur(FIYAT_OKUYUCU);
    ac('/siparisler/teklifler/21');
    await screen.findAllByText('Deneme Mil 20mm');
    expect(screen.getAllByText('10,00 TRY').length).toBeGreaterThan(0);
    expect(screen.getAllByText('9,00 TRY').length).toBeGreaterThan(0);
    expect(screen.getAllByText('360,00 TRY').length).toBeGreaterThan(0);
    expect(screen.getAllByText('14 gün')).toHaveLength(2); // başlık bilgisinde ve koşullarda (4457 D3)
    expect(screen.getByText('Kaplama dahil')).toBeTruthy();
    expect(screen.getByText('Teklif müşteride')).toBeTruthy();
    // 4457 D3: sürümler kendi sekmesinde.
    fireEvent.click(screen.getByRole('tab', { name: /Sürümler/ }));
    expect(await screen.findByText('İlk sürüm')).toBeTruthy();
  });

  it('3829 dilim 4a: RFQ\'dan hazırlanan teklifte dayandığı RFQ bağlantısı görünür; RFQ\'suz teklifte görünmez', async () => {
    const rfqli = { ...TEKLIF_VERILDI, rfqId: 41, rfqNo: 'RFQ-2026-041' } satisfies TeklifAyrintisi;
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, rfqli) : undefined));
    ac('/siparisler/teklifler/21');
    expect((await screen.findByRole('link', { name: 'RFQ-2026-041' })).getAttribute('href')).toBe('/siparisler/rfq/41');
    cleanup();
    sunucuKur(FIYAT_OKUYUCU);
    ac('/siparisler/teklifler/21');
    await screen.findAllByText('Deneme Mil 20mm');
    expect(screen.queryByText(/Dayandığı RFQ/)).toBeNull();
  });

  it('3829 dilim 4b: teklifte son sürümün dayandığı belgeler ve sonradan değişen belge uyarısı görünür; açıklamanın satır sonları korunur', async () => {
    const rfqli = { ...TEKLIF_VERILDI, rfqId: 41, rfqNo: 'RFQ-2026-041', aciklama: 'Deneme satir 1\n\nMüşteriye açık sorular:\nDeneme soru' } satisfies TeklifAyrintisi;
    const belgeler = {
      rfqId: 41, sonradanEklenen: 1,
      surumler: [{ surumNo: 1, belgeler: [
        { dosyaId: 5, ad: 'ORN-cizim.pdf', tur: 'cizim', musteriRev: 'Rev C', dosyaSurumu: 1, guncelSurum: 2, degisti: true },
        { dosyaId: 6, ad: 'ORN-sartname.pdf', tur: 'sartname', musteriRev: null, dosyaSurumu: 1, guncelSurum: 1, degisti: false },
      ] }],
    } satisfies TeklifBelgeleriCevabi;
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, rfqli);
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21/belgeler') return json(200, belgeler);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    expect(await screen.findByText('Sürüm 1 dayandığı belgeler: ORN-cizim.pdf Rev C (s1), ORN-sartname.pdf (s1)')).toBeTruthy();
    expect(screen.getByText('Belge değişti: ORN-cizim.pdf s1 → s2. RFQ klasörüne sonradan 1 belge eklendi')).toBeTruthy();
    expect(screen.getByText(/Deneme satir 1/).className).toContain('tc-sp-not');
    cleanup();
    // Klasörü görmeyen ya da sürümü olmayan teklifte belge satırı hiç çizilmez.
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, rfqli);
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21/belgeler') return json(200, { rfqId: 41, surumler: null, sonradanEklenen: null } satisfies TeklifBelgeleriCevabi);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    await screen.findByRole('link', { name: 'RFQ-2026-041' });
    expect(screen.queryByText(/dayandığı belgeler/)).toBeNull();
  });

  it('3635: sürüm geçmişinde her satır listedeki bir önceki sürümle karşılaştırılır (numara atlasa da); ilk sürümde fark yoktur', async () => {
    const S2 = { ...SURUM_1, surumNo: 3, teslimGun: 10 };
    const S3 = { ...S2, surumNo: 5, odemeKosulu: '60 gün' };
    const uc = { ...TEKLIF_VERILDI, sonSurumNo: 5, surumler: [SURUM_1, S2, S3] } satisfies TeklifAyrintisi;
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, uc) : undefined));
    ac('/siparisler/teklifler/21');
    fireEvent.click(await screen.findByRole('tab', { name: /Sürümler/ }));
    const gecmis = within(screen.getByRole('tabpanel'));
    expect(await gecmis.findByRole('button', { name: 'Sürüm 3 ile farkı göster' })).toBeTruthy();
    expect(gecmis.getByRole('button', { name: 'Sürüm 1 ile farkı göster' })).toBeTruthy();
    expect(gecmis.getByText('İlk sürüm')).toBeTruthy();
    expect(gecmis.queryByRole('button', { name: /Sürüm 2 ile/ })).toBeNull();
    fireEvent.click(gecmis.getByRole('button', { name: 'Sürüm 3 ile farkı göster' }));
    const pencere = await screen.findByRole('dialog', { name: /Sürüm 3 → Sürüm 5/ });
    expect(pencere.textContent).toMatch(/30 gün → 60 gün/);
    expect(pencere.textContent).not.toMatch(/14 gün/);
  });

  it('fiyat yetkisi olmayan sürümün koşullarını görür, fiyatlarını ve sürüm formunu görmez (180, 201 a)', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, TEKLIF_FIYATSIZ) : undefined));
    ac('/siparisler/teklifler/21');
    await screen.findAllByText('Deneme Mil 20mm');
    await oturumCozuldu(istekler);
    expect(screen.getAllByText('14 gün')).toHaveLength(2);
    expect(screen.queryByRole('columnheader', { name: 'Birim fiyat' })).toBeNull();
    expect(screen.queryByText('Toplam (KDV hariç)')).toBeNull();
    expect(screen.queryByLabelText(/^Deneme Mil 20mm birim fiyat/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Müşteri kabulünü kaydet' })).toBeTruthy();
    expect(await teklifMenuOgeleri()).not.toContain('Yeni sürüm ver');
    // 3245 d: teklif formu fiyat basar; fiyat yetkisi olmayana düğme yoktur.
    expect(screen.queryByRole('button', { name: 'Teklif formu' })).toBeNull();
  });

  it('4457 D3: başlıkta teklif no ve müşteri; müşterideki teklifin tek ana işi kabul, öteki işler menüde; kalemler ve sürümler sayılı sekmede', async () => {
    const istekler = sunucuKur(FIYATCI);
    ac('/siparisler/teklifler/21');
    expect(await screen.findByRole('heading', { name: 'TK-2026-0021 · Deneme Musteri A' })).toBeTruthy();
    await oturumCozuldu(istekler);
    expect(screen.getByRole('button', { name: 'Müşteri kabulünü kaydet' }).className).toContain('tc-tk-ana');
    expect(await teklifMenuOgeleri(true)).toEqual(['Düzenle', 'Revizyon iste', 'Projeyi değiştir', 'Arşivle', 'Reddet']);
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Kalemler1 (1)', 'Sürümler1 (1)']);
    // Talep kalemi ve sürüm fiyatı tek tabloda.
    const tablo = screen.getByRole('table', { name: 'Teklif kalemleri' });
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Kalem', 'Malzeme kartı', 'Miktar', 'Birim fiyat', 'İskontolu fiyat', 'Tutar']);
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  // Test bakışı (4457 D3): başlık bilgisi, duruma göre ana iş ve sürüm fiyat sütunları.
  const bilgiDegeri = (ad: string) => screen.getByText(ad, { selector: 'dt' }).nextElementSibling as HTMLElement;
  const teklifKur = (kullanici: Kullanici, teklif: TeklifAyrintisi) => sunucuKur(kullanici, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, teklif) : undefined));

  it('4457 D3: fiyat yetkisi olmayanda başlıktaki tutar kilitli, fiyat sütunları yerine kilit notu', async () => {
    const istekler = teklifKur(YAZAR, TEKLIF_VERILDI);
    ac('/siparisler/teklifler/21');
    await screen.findByRole('heading', { name: 'TK-2026-0021 · Deneme Musteri A' });
    await oturumCozuldu(istekler);
    expect(within(bilgiDegeri('Tutar (KDV dahil)')).getByLabelText(/^Yetkiniz yok:/)).toBeTruthy();
    expect(screen.queryByText('360,00 TRY')).toBeNull();
    expect(screen.getByText(/^Birim fiyat ve tutar sütunları yetkinizde değil/)).toBeTruthy();
  });

  it('4457 D3: revizyon istenen teklifte ana iş "Düzenle"; menüde tekrar yok', async () => {
    const istekler = teklifKur(FIYATCI, { ...TEKLIF_VERILDI, durum: 'revizyon', not: 'Deneme revizyon notu' });
    ac('/siparisler/teklifler/21');
    await screen.findByText('Deneme revizyon notu');
    await oturumCozuldu(istekler);
    expect((await screen.findByRole('button', { name: 'Düzenle' })).className).toContain('tc-tk-ana');
    const ogeler = await teklifMenuOgeleri();
    for (const ad of ['Düzenle', 'Yeni sürüm ver']) expect(ogeler).not.toContain(ad);
  });

  it('4457 D3: kabulden sonra verilen sürüm onay beklerken kabul kaydı yok; onaylayanın ana işi "Teklifi onayla"', async () => {
    const surum2 = { ...SURUM_1, surumNo: 2, iskontoOrani: '15.00', onay: ONAY_ISTER, olusturma: '2026-10-05T09:00:00+03:00' };
    const teklif = { ...TEKLIF_VERILDI, durum: 'kabul', kabulSurumu: 1, sonSurumNo: 2, surumler: [SURUM_1, surum2] } satisfies TeklifAyrintisi;
    const istekler = teklifKur({ ...FIYATCI, islemler: [...FIYATCI.islemler, 'siparisler.iskonto-onayla'] }, teklif);
    ac('/siparisler/teklifler/21');
    expect((await screen.findByRole('button', { name: 'Teklifi onayla' })).className).toContain('tc-tk-ana');
    await oturumCozuldu(istekler);
    expect(screen.queryByRole('button', { name: 'Sürüm 2 kabulünü kaydet' })).toBeNull();
    expect(await teklifMenuOgeleri(true)).not.toContain('Sürüm 2 kabulünü kaydet');
  });

  it('4457 D3: siparişe dönmüş teklifte "kart yok" rozeti yok; kabul edilen sürüm başlıkta "· kabul edilen"', async () => {
    const istekler = teklifKur(FIYATCI, { ...TEKLIF_VERILDI, durum: 'siparis', kabulSurumu: 1, siparisId: 5, siparisteSurumNo: 1 });
    ac('/siparisler/teklifler/21');
    await screen.findByRole('heading', { name: 'TK-2026-0021 · Deneme Musteri A' });
    await oturumCozuldu(istekler);
    expect(bilgiDegeri('Sürüm').textContent).toMatch(/^1 · kabul edilen · /);
    expect(screen.queryByText('1 kalemde kart yok')).toBeNull();
    cleanup();
    teklifKur(FIYATCI, TEKLIF_VERILDI);
    ac('/siparisler/teklifler/21');
    expect(await screen.findByText('1 kalemde kart yok')).toBeTruthy();
    expect(bilgiDegeri('Sürüm').textContent).not.toContain('kabul edilen');
  });

  it('4457 D3: iskontosuz sürümde "İskontolu fiyat" sütunu yok; Tutar hücresinde kalemin tutarı', async () => {
    const surum = { ...SURUM_1, iskontoOrani: '0.00', fiyatlar: [{ ...SURUM_1.fiyatlar[0]!, iskontoluFiyat: '10.0000', tutar: '400.00' }], toplam: '400.00' };
    const istekler = teklifKur(FIYATCI, { ...TEKLIF_VERILDI, surumler: [surum] });
    ac('/siparisler/teklifler/21');
    const tablo = await screen.findByRole('table', { name: 'Teklif kalemleri' });
    await oturumCozuldu(istekler);
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Kalem', 'Malzeme kartı', 'Miktar', 'Birim fiyat', 'Tutar']);
    expect(within(tablo).getAllByRole('row')[1]?.lastElementChild?.textContent).toBe('400,00 TRY');
  });

  it('fiyatı gören okuyucu teklif formunu açar (3245 d)', async () => {
    sunucuKur(FIYAT_OKUYUCU);
    ac('/siparisler/teklifler/21');
    fireEvent.click(await screen.findByRole('button', { name: 'Teklif formu' }));
    expect(await screen.findByRole('dialog', { name: /Teklif formu · TK-2026-0021 · Sürüm 1/ })).toBeTruthy();
  });

  it('okuyan teklifte işlem düğmesi ve sürüm formu görmez', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler/teklifler/21');
    await screen.findAllByText('Deneme Mil 20mm');
    await oturumCozuldu(istekler);
    for (const ad of ['Müşteri kabulünü kaydet', 'Revizyon iste', 'Reddet', 'Teklif formu', 'Teklif ver', 'Yeni sürüm ver']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
  });

  it('yeni teklifte ilk sürüm: virgüllü fiyat noktalı gider, önceki sürüm yokken form boş açılır', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_YENI);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, TEKLIF_VERILDI);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    // 3301: ayrıntıda "Teklif hazırla" kartı yok; "Teklif ver" kademeli sayfayı termin ve fiyatta açar.
    fireEvent.click(await screen.findByRole('button', { name: 'Teklif ver' }));
    const birim = await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/);
    expect((birim as HTMLInputElement).value).toBe('');
    // Fiyatsız kalem varken kademeden geçilmez; nedeni özette yazar.
    expect((screen.getByRole('button', { name: 'Teklifi ver' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('1 kalemin birim fiyatı yok; fiyat girilince teklif verilir.')).toBeTruthy();
    fireEvent.change(birim, { target: { value: '1.250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
    // Hata kutunun altında yazar, imleç oraya gider: uzun formda ekran dışında kalmaz.
    expect(await screen.findByText(/^Noktanın binlik/)).toBeTruthy();
    expect(document.activeElement).toBe(birim);
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(birim, { target: { value: '10,5' } });
    // İskonto yokken iskontosuz tutar ayrıca yazmaz.
    expect(within(screen.getByRole('complementary', { name: 'Özet' })).getByText('420,00 TRY')).toBeTruthy();
    expect(screen.queryByText('İskontosuz tutar')).toBeNull();
    fireEvent.change(await screen.findByLabelText('Teslim süresi (gün)'), { target: { value: '14' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({
      yol: '/siparisler/teklifler/21/surum-ver',
      govde: { surum: 4, fiyatlar: [{ satirId: 11, birimFiyat: '10.5' }], iskontoOrani: '0', teslimGun: 14, odemeKosulu: null, gecerlilik: null, aciklama: null },
    });
    // Sürüm verilince teklif formu aynı sayfada açılır; "Teklife git" ayrıntıya döner.
    expect(await screen.findByRole('dialog', { name: /Teklif formu · TK-2026-0021 · Sürüm 1/ })).toBeTruthy();
    expect(screen.getByText('Sürüm 1 verildi')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Kapat' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Teklife git' }));
    await screen.findByText('Teklif müşteride');
  });

  it('3461: KDV oranı önceki sürümden seçili gelir, finansın oranlarından değişir; özet KDV dahil tutarı yazar, oran sürümle gider', async () => {
    const kdvli = { ...TEKLIF_VERILDI, surumler: [{ ...SURUM_1, kdvOrani: '10.00', kdvTutari: '36.00', genelToplam: '396.00' }] } satisfies TeklifAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, kdvli);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, kdvli);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    // Sürüm föyü: KDV hariç toplam, KDV ve KDV dahil genel toplam.
    expect(await screen.findByText('KDV (%10)')).toBeTruthy();
    // 4457 D3: KDV dahil tutar başlık bilgisinde ve föyün genel toplamında.
    expect(screen.getAllByText('396,00 TRY')).toHaveLength(2);
    cleanup();
    ac('/siparisler/teklifler/21/teklif-ver');
    const kdv = await screen.findByLabelText(/^KDV oranı/) as HTMLSelectElement;
    expect(kdv.value).toBe('10.00');
    expect([...kdv.options].map((x) => x.textContent)).toEqual(['Seçin', '%20', '%10', '%1', '%0']);
    // 40 x 10 = 400, %10 iskonto 360, %20 KDV dahil 432.
    fireEvent.change(kdv, { target: { value: '20.00' } });
    const ozet = within(screen.getByRole('complementary', { name: 'Özet' }));
    expect(ozet.getByText('KDV dahil (%20)')).toBeTruthy();
    expect(ozet.getByText('432,00 TRY')).toBeTruthy();
    // Yapışkan çubukta satırlar çizilmez, not kalır.
    expect(ozet.getByText('%10 iskontolu, KDV hariç. KDV dahil 432,00 TRY.')).toBeTruthy();
    fireEvent.change(kdv, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sürüm 2 olarak ver (1 eksik)' }));
    expect(await screen.findByText('KDV oranı zorunlu.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(kdv, { target: { value: '20.00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sürüm 2 olarak ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/surum-ver', govde: { kdvOrani: '20.00', iskontoOrani: '10' } });
  });

  it('3461: sürümde kalmış, bugün geçerli olmayan oran listede durur ve seçili gelir; finans oranı yokken kutu oranı "20,5" biçiminde açar', async () => {
    const eskiOran = { ...TEKLIF_VERILDI, surumler: [{ ...SURUM_1, kdvOrani: '18.00', kdvTutari: '64.80', genelToplam: '424.80' }] } satisfies TeklifAyrintisi;
    let cevap: TeklifAyrintisi = eskiOran;
    sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, cevap) : undefined));
    ac('/siparisler/teklifler/21/teklif-ver');
    const kdv = await screen.findByLabelText(/^KDV oranı/) as HTMLSelectElement;
    expect(kdv.value).toBe('18.00');
    expect([...kdv.options].map((x) => x.textContent)).toEqual(['Seçin', '%20', '%18', '%10', '%1', '%0']);
    cleanup();
    cevap = { ...eskiOran, kdvSecenekleri: { oranlar: [], genel: null }, surumler: [{ ...SURUM_1, kdvOrani: '20.50', kdvTutari: '73.80', genelToplam: '433.80' }] };
    ac('/siparisler/teklifler/21/teklif-ver');
    expect((await screen.findByLabelText(/^KDV oranı \(%\)/) as HTMLInputElement).value).toBe('20,5');
  });

  it('3461: finansta geçerli KDV oranı yoksa oran elle yazılır; oransız eski sürümün föyü yalnız KDV hariç toplamı yazar', async () => {
    const oransiz = { ...TEKLIF_VERILDI, kdvSecenekleri: { oranlar: [], genel: null } } satisfies TeklifAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, oransiz);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, oransiz);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    expect(await screen.findByText('Toplam (KDV hariç)')).toBeTruthy();
    expect(screen.getByText('KDV oranı girilmemiş (eski sürüm)')).toBeTruthy();
    expect(screen.queryByText(/^KDV \(%/)).toBeNull();
    cleanup();
    ac('/siparisler/teklifler/21/teklif-ver');
    const kdv = await screen.findByLabelText(/^KDV oranı \(%\)/) as HTMLInputElement;
    expect(kdv.value).toBe('');
    fireEvent.change(kdv, { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sürüm 2 olarak ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ govde: { kdvOrani: '18' } });
  });

  it('4341 ödeme çeşidi Ayarlar listesinden seçilir: vadede süre ve gün ya da ay; süre hatalıysa gitmez, metin olarak gider', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_YENI);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, TEKLIF_VERILDI);
      return undefined;
    });
    ac('/siparisler/teklifler/21/teklif-ver');
    fireEvent.change(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '10' } });
    fireEvent.change(await screen.findByLabelText('Teslim süresi (gün)'), { target: { value: '14' } });
    const odeme = screen.getByLabelText('Ödeme çeşidi') as HTMLSelectElement;
    expect([...odeme.options].map((o) => o.text)).toEqual(['Belirtilmedi', 'Şimdi peşin', 'Terminde peşin', 'Terminden itibaren … vadeli', 'Şimdiden itibaren … vadeli', 'Diğer (elle yazılır)']);
    expect(screen.queryByLabelText('Vade')).toBeNull();
    fireEvent.change(odeme, { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Vade'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver (1 eksik)' }));
    expect((await screen.findAllByText('Vade süresi 1 ile 999 arasında tam sayı olmalı.')).length).toBeGreaterThan(0);
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Vade'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Vade birimi'), { target: { value: 'ay' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ odemeKosulu: 'Terminden itibaren 2 ay vadeli' });
  });

  it('3327 önceki sürümün ödeme koşulu seçime geri dolar; düz metin "Diğer" olur ve elle yazılan metin gider', async () => {
    const vadeli = { ...TEKLIF_VERILDI, surumler: [{ ...SURUM_1, odemeKosulu: 'Terminden itibaren 45 gün vadeli' }] } satisfies TeklifAyrintisi;
    sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, vadeli) : undefined));
    ac('/siparisler/teklifler/21/teklif-ver');
    await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/);
    expect((await screen.findByLabelText<HTMLSelectElement>('Ödeme çeşidi')).value).toBe('3');
    expect(screen.getByLabelText<HTMLInputElement>('Vade').value).toBe('45');
    expect(screen.getByLabelText<HTMLSelectElement>('Vade birimi').value).toBe('gun');
    cleanup();
    // SURUM_1'in koşulu bu biçimde değil ("30 gün"): Diğer ve metniyle gelir; metin değişince gönderimde o gider.
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver' ? json(200, TEKLIF_VERILDI) : undefined));
    ac('/siparisler/teklifler/21/teklif-ver');
    await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/);
    expect((await screen.findByLabelText<HTMLSelectElement>('Ödeme çeşidi')).value).toBe('diger');
    const metin = screen.getByLabelText<HTMLInputElement>('Ödeme koşulu metni');
    expect(metin.value).toBe('30 gün');
    fireEvent.change(metin, { target: { value: '%50 avans, kalan teslimde' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sürüm 2 olarak ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ odemeKosulu: '%50 avans, kalan teslimde' });
  });

  it('3400-4, 4341: ödeme yöntemi Ayarlar listesinden seçilir ve metne eklenir, formda nasıl yazacağı görünür; eski "..., çek ile" metni seçime geri dolar', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_YENI);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, TEKLIF_VERILDI);
      return undefined;
    });
    ac('/siparisler/teklifler/21/teklif-ver');
    fireEvent.change(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '10' } });
    fireEvent.change(await screen.findByLabelText('Teslim süresi (gün)'), { target: { value: '14' } });
    const yontem = screen.getByLabelText('Ödeme yöntemi') as HTMLSelectElement;
    expect([...yontem.options].map((o) => o.text)).toEqual(['Belirtilmedi', 'Açık hesap', 'Çek', 'Nakit', 'Havale / EFT']);
    fireEvent.change(screen.getByLabelText('Ödeme çeşidi'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Vade'), { target: { value: '60' } });
    fireEvent.change(yontem, { target: { value: '6' } });
    expect(screen.getByText('Formda: Terminden itibaren 60 gün vadeli, Çek')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ odemeKosulu: 'Terminden itibaren 60 gün vadeli, Çek' });
    cleanup();
    const cekli = { ...TEKLIF_VERILDI, surumler: [{ ...SURUM_1, odemeKosulu: 'Terminden itibaren 60 gün vadeli, çek ile' }] } satisfies TeklifAyrintisi;
    sunucuKur(FIYATCI, (y, yol) => (y === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, cekli) : undefined));
    ac('/siparisler/teklifler/21/teklif-ver');
    await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/);
    expect((await screen.findByLabelText<HTMLSelectElement>('Ödeme yöntemi')).value).toBe('6');
    expect(screen.getByLabelText<HTMLSelectElement>('Ödeme çeşidi').value).toBe('3');
    expect(screen.getByLabelText<HTMLInputElement>('Vade').value).toBe('60');
  });

  it('verilmiş teklifte yeni sürüm formu önceki değerlerle dolu açılır', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler/teklifler/21/teklif-ver');
    const birim = await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/);
    expect((birim as HTMLInputElement).value).toBe('10');
    // Verilmiş teklifte talep kilitlidir: kademe 1-2 nedenini ve kalemleri gösterir.
    expect(screen.getByText(/kalemler teklifte "Düzenle"den değişir/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Kalem 1 tanım/)).toBeNull();
    // Kilitli talepte müşteri bölümü çizilmez; düğmesi de yoktur.
    expect(within(screen.getByRole('navigation', { name: 'Teklif bölümleri' })).getAllByRole('button').map((b) => b.textContent))
      .toEqual(['Kalemler', 'Fiyat ve termin', 'Koşullar']);
    expect((await screen.findByLabelText('Teslim süresi (gün)') as HTMLInputElement).value).toBe('14');
    expect((screen.getByLabelText('İskonto (%)') as HTMLInputElement).value).toBe('10');
    expect(screen.getByRole('button', { name: 'Sürüm 2 olarak ver' })).toBeTruthy();
  });

  it('müşteri kabulü son sürüm numarasıyla kaydedilir', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/teklifler/21/kabul' ? json(200, TEKLIF_KABUL) : undefined));
    ac('/siparisler/teklifler/21');
    fireEvent.click(await screen.findByRole('button', { name: 'Müşteri kabulünü kaydet' }));
    const pencere = await screen.findByRole('dialog', { name: 'Müşteri kabulünü kaydet' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kabulü kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/kabul', govde: { surum: 4, surumNo: 1 } });
    expect(await screen.findByRole('button', { name: 'Satış siparişine dönüştür' })).toBeTruthy();
    expect(screen.getByText('Müşteri sürüm 1 teklifini kabul etti')).toBeTruthy();
  });

  it('4935 SIP-2: süresi geçmiş sürümün kabulü gerekçe ister; gerekçe teklifin sayfasında yalnız kendi sürümünde görünür', async () => {
    const not = 'Sürüm 1 uyarıyla kabul edildi. Gerekçe: ORN geç kayıt';
    const gecmis = { ...TEKLIF_VERILDI, surumler: [{ ...SURUM_1, gecerlilik: '2020-01-31' }] } satisfies TeklifAyrintisi;
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/teklifler/21/kabul' ? json(200, { ...TEKLIF_KABUL, not })
      : yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, { ...gecmis, not: 'Sürüm 9 uyarıyla verildi. Gerekçe: ORN eski' }) : undefined));
    ac('/siparisler/teklifler/21');
    fireEvent.click(await screen.findByRole('button', { name: 'Müşteri kabulünü kaydet' }));
    expect(screen.queryByText(/ORN eski/)).toBeNull();
    const pencere = await screen.findByRole('dialog', { name: 'Müşteri kabulünü kaydet' });
    expect(within(pencere).getByText('Geçerlilik tarihi geçmiş: 31.01.2020.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kabulü kaydet' }));
    expect(await within(pencere).findByText('Devam etmek için gerekçe yazın.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/^Devam gerekçesi/), { target: { value: 'ORN geç kayıt' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kabulü kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toEqual({ surum: 4, surumNo: 1, gerekce: 'ORN geç kayıt' });
    expect(await screen.findByText(not)).toBeTruthy();
  });

  it('291 a: müdür onayı bekleyen teklifte yazar onaylayamaz; müdür onaylar, teklif müşteriye gider', async () => {
    const bekleyen = { ...TEKLIF_VERILDI, durum: 'onay-bekliyor', surumler: [{ ...SURUM_1, iskontoOrani: '15.00', onay: ONAY_ISTER }] } satisfies TeklifAyrintisi;
    const onayli = {
      ...bekleyen, durum: 'verildi', surum: 5, surumler: [{ ...bekleyen.surumler[0]!, iskontoOnaylayan: 'Deneme Mudur', iskontoOnayAni: '2026-10-20T09:00:00+03:00' }],
    } satisfies TeklifAyrintisi;
    const yaniti = (yontem: string, yol: string) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, bekleyen);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/iskonto-onayla') return json(200, onayli);
      return undefined;
    };
    sunucuKur(YAZAR, yaniti);
    ac('/siparisler/teklifler/21');
    expect(await screen.findByText('Müdür onayı bekliyor', { selector: 'strong' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Teklifi onayla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Müşteri kabulünü kaydet' })).toBeNull();
    cleanup();
    const MUDUR: Kullanici = { id: 5, ad: 'Deneme Mudur', islemler: [...KOK, 'siparisler.iskonto-onayla'] };
    const istekler = sunucuKur(MUDUR, yaniti);
    // 3431 a: e-postadaki Onayla teklifi açıp Teklifi onayla düğmesine odaklanır; pencere açılmaz, adresten eylem silinir.
    ac('/siparisler/teklifler/21?eylem=onayla');
    const iskontoDugmesi = await screen.findByRole('button', { name: 'Teklifi onayla' });
    await waitFor(() => { expect(document.activeElement).toBe(iskontoDugmesi); });
    await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe(''); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yazmalar(istekler)).toHaveLength(0);
    cleanup();
    ac('/siparisler/teklifler/21');
    fireEvent.click(await screen.findByRole('button', { name: 'Teklifi onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Teklifi onayla' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/iskonto-onayla', govde: { surum: 4 } });
    expect(await screen.findByText('Onaylayan: Deneme Mudur')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Teklifi onayla' })).toBeNull();
  });

  it('4935: %0 iskontolu, tutardan ve fiyat indiriminden bekleyen teklif nedenini yazar ve ekrandan onaylanır; fiyat görmeyen nedeni görmez', async () => {
    const tutar = { tutar: '120000.00', sinir: '100000.00', paraBirimi: 'TRY', kur: null, sinirKuru: null, kurGunu: null, kurEski: false };
    const bekleyen = { ...TEKLIF_VERILDI, durum: 'onay-bekliyor', surumler: [{ ...SURUM_1, iskontoOrani: '0.00', onay: { gerekir: true, indirim: '12.50', tutar } }] } satisfies TeklifAyrintisi;
    const mudur: Kullanici = { id: 5, ad: 'Deneme Mudur', islemler: [...KOK, 'siparisler.fiyat-oku', 'siparisler.iskonto-onayla'] };
    const kur = (kisi: Kullanici, t: unknown) => sunucuKur(kisi, (yontem, yol) => (yol === '/siparisler/teklifler/21' ? json(200, t)
      : yontem === 'POST' && yol === '/siparisler/teklifler/21/iskonto-onayla' ? json(200, { ...bekleyen, durum: 'verildi' }) : undefined));
    const istekler = kur(mudur, bekleyen);
    ac('/siparisler/teklifler/21');
    fireEvent.click(await screen.findByRole('button', { name: 'Teklifi onayla' }));
    const NEDEN = /fiyat, önce verilen en yüksek fiyatın %12,5 altında, sınır %10; iskontosuz toplam \D*120\.000,00\D*, sınır \D*100\.000,00/;
    const pencere = await screen.findByRole('dialog', { name: 'Teklifi onayla' });
    expect(within(pencere).getByText(NEDEN)).toBeTruthy();
    expect(screen.getAllByText(NEDEN)).toHaveLength(2);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    cleanup();
    kur({ ...mudur, islemler: [...KOK, 'siparisler.iskonto-onayla'] }, { ...bekleyen, surumler: [{ ...bekleyen.surumler[0]!, iskontoOrani: null, onay: { gerekir: true, indirim: null, tutar: null } }] });
    ac('/siparisler/teklifler/21');
    expect(await screen.findByText(/nedenini fiyat yetkisi olan görür/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Teklifi onayla' })).toBeTruthy();
  });

  it('4935: sürüm formu onaya neyin gideceğini yazar; tutar sınırı girilmemişse bunu söyler', async () => {
    for (const [sinir, metin] of [
      [{ tutar: null, paraBirimi: 'TRY' }, 'Tutar sınırı girilmedi; yalnız %10 üstü iskonto ya da önceki fiyata göre %10 üstü indirim müdür onayına gider.'],
      [{ tutar: '100000.00', paraBirimi: 'EUR' }, /^Müdür onayına gider: .* toplamı \D*100\.000,00\D* üstü teklif\.$/],
    ] as const) {
      sunucuKur(FIYATCI, (yontem, yol) => (yontem !== 'GET' ? undefined : yol === '/siparisler/teklif-onay-siniri' ? json(200, sinir)
        : yol === '/siparisler/teklifler/21' ? json(200, TEKLIF_VERILDI) : undefined));
      ac('/siparisler/teklifler/21/teklif-ver');
      expect(await screen.findByText(metin)).toBeTruthy();
      cleanup();
    }
  });

  it('revizyon ve red notsuz gitmez; notla gövdede gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/teklifler/21/reddet'
      ? json(200, { ...TEKLIF_VERILDI, durum: 'red', not: 'Fiyat yüksek' } satisfies TeklifAyrintisi)
      : undefined));
    ac('/siparisler/teklifler/21');
    await menudenSec('Reddet');
    const pencere = await screen.findByRole('dialog', { name: 'Teklifi reddet' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Reddet' }));
    expect((await within(pencere).findByRole('alert')).textContent).toBe('Not zorunlu.');
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/Red gerekçesi/), { target: { value: 'Fiyat yüksek' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Reddet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/reddet', govde: { surum: 4, not: 'Fiyat yüksek' } });
    await screen.findByText('Teklif reddedildi');
  });

  it('4576 a: müşteri kabulü gerekçeyle geri alınır; siparişe dönmüş teklifte pencere bağlı siparişin iptalini söyler', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_KABUL);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/kabul-geri-al') return json(200, { ...TEKLIF_VERILDI, surum: 6, not: 'Yanlış kayıt' } satisfies TeklifAyrintisi);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    await menudenSec('Kabulü geri al');
    const pencere = await screen.findByRole('dialog', { name: 'Müşteri kabulünü geri al' });
    expect(within(pencere).getByText(/Kabul edilen sürüm 1 kabulsüz olur/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kabulü geri al' }));
    expect((await within(pencere).findByRole('alert')).textContent).toBe('Not zorunlu.');
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/Geri alma gerekçesi/), { target: { value: 'Yanlış kayıt' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kabulü geri al' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/kabul-geri-al', govde: { surum: 5, not: 'Yanlış kayıt' } });
    expect(await screen.findByRole('button', { name: 'Müşteri kabulünü kaydet' })).toBeTruthy();
    cleanup();
    const siparisliAc = async (siparisDurumu: 'onayli' | 'iptal') => {
      cleanup();
      sunucuKur(YAZAR, (yontem, yol) => {
        if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, { ...TEKLIF_KABUL, durum: 'siparis', siparisId: 5, siparisteSurumNo: 1, surum: 6 } satisfies TeklifAyrintisi);
        if (yontem === 'GET' && yol === '/siparisler/5') return json(200, { ...AYRINTI_ONAYLI, durum: siparisDurumu } satisfies SiparisAyrintisi);
        return undefined;
      });
      ac('/siparisler/teklifler/21');
      await menudenSec('Kabulü geri al');
      return screen.findByRole('dialog', { name: 'Müşteri kabulünü geri al' });
    };
    // Bağlı sipariş açıkken düğme kapalı, neden ve siparişe bağlantı pencerede; iptal edilmişse açık.
    let siparisli = await siparisliAc('onayli');
    expect(await within(siparisli).findByText(/açık \(onaylı\)/)).toBeTruthy();
    expect((within(siparisli).getByRole('button', { name: 'Kabulü geri al' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(siparisli).getByRole('link', { name: 'Siparişe git' }).getAttribute('href')).toBe('/siparisler/5');
    siparisli = await siparisliAc('iptal');
    expect(await within(siparisli).findByText(/iptal edildi\. Kabul geri alınır/)).toBeTruthy();
    expect((within(siparisli).getByRole('button', { name: 'Kabulü geri al' }) as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, TEKLIF_KABUL) : undefined));
    ac('/siparisler/teklifler/21');
    await screen.findByText('Müşteri sürüm 1 teklifini kabul etti');
    expect(menuOgeleri()).not.toContain('Kabulü geri al');
  });

  it('kabul edilen teklif siparişe dönüşür: gövde tekrar korumalı gider, açılan taslak siparişe geçilir', async () => {
    const donus = { teklif: { ...TEKLIF_KABUL, durum: 'siparis', siparisId: 5, surum: 6 }, siparisId: 5 } satisfies SiparisDonusumCevabi;
    const istekler = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_KABUL);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/siparise-donustur') return json(200, donus);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    fireEvent.click(await screen.findByRole('button', { name: 'Satış siparişine dönüştür' }));
    const pencere = await screen.findByRole('dialog', { name: 'Satış siparişine dönüştür' });
    // İstenen teslim tarihi terminin başlangıç önerisidir.
    expect((within(pencere).getByLabelText(/^Termin/) as HTMLInputElement).value).toBe('2026-11-15');
    fireEvent.change(within(pencere).getByLabelText(/^Sipariş tarihi/), { target: { value: '2026-10-20' } });
    fireEvent.change(within(pencere).getByLabelText('Müşteri sipariş no'), { target: { value: 'DM-9' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslak sipariş aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const istek = yazmalar(istekler)[0]!;
    expect(istek.yol).toBe('/siparisler/teklifler/21/siparise-donustur');
    // 3461: oransız sürümde KDV finansın genel oranıyla seçili gelir.
    expect(istek.govde).toEqual({ surum: 5, musteriSiparisNo: 'DM-9', siparisTarihi: '2026-10-20', termin: '2026-11-15', kdvOrani: '20.00' });
    expect(Object.keys(istek.baslik).map((k) => k.toLowerCase())).toContain(ISTEK_KIMLIGI_BASLIGI.toLowerCase());
    await screen.findByText('Taslak sipariş');
    expect(screen.getByRole('heading', { name: /SS-2026-0005/ })).toBeTruthy();
  });

  it('3461: siparişe dönüştürme penceresi kabul edilen sürümün KDV oranıyla açılır; başka oran seçilince uyarır ve seçilen oran gider', async () => {
    const kdvli = { ...TEKLIF_KABUL, surumler: [{ ...SURUM_1, kdvOrani: '10.00', kdvTutari: '36.00', genelToplam: '396.00' }] } satisfies TeklifAyrintisi;
    const donus = { teklif: { ...kdvli, durum: 'siparis', siparisId: 5, surum: 6 }, siparisId: 5 } satisfies SiparisDonusumCevabi;
    const istekler = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, kdvli);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/siparise-donustur') return json(200, donus);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    fireEvent.click(await screen.findByRole('button', { name: 'Satış siparişine dönüştür' }));
    const pencere = await screen.findByRole('dialog', { name: 'Satış siparişine dönüştür' });
    const kdv = within(pencere).getByLabelText(/^KDV oranı/) as HTMLSelectElement;
    expect(kdv.value).toBe('10.00');
    expect(within(pencere).getByText('Kabul edilen teklifte %10.')).toBeTruthy();
    expect(within(pencere).queryByRole('status')).toBeNull();
    // Teklifteki orandan ayrılan oran uyarıyla yazılır.
    fireEvent.change(kdv, { target: { value: '20.00' } });
    expect(within(pencere).getByRole('status').textContent).toBe('Kabul edilen teklifte %10; siparişe %20 yazılacak.');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslak sipariş aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/siparise-donustur', govde: { kdvOrani: '20.00' } });
  });

  it('3767: siparişe dönüştürmede termin kabul edilen sürümün termini gelir, müşterinin istediği tarih değil', async () => {
    const terminli = { ...TEKLIF_KABUL, istenenTarih: '2026-12-20', surumler: [{ ...SURUM_1, terminTarihi: '2026-12-17' }] } satisfies TeklifAyrintisi;
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, terminli) : undefined));
    ac('/siparisler/teklifler/21');
    fireEvent.click(await screen.findByRole('button', { name: 'Satış siparişine dönüştür' }));
    const pencere = await screen.findByRole('dialog', { name: 'Satış siparişine dönüştür' });
    expect((within(pencere).getByLabelText(/^Termin/) as HTMLInputElement).value).toBe('2026-12-17');
    expect(within(pencere).getByText('Kabul edilen teklifte 17.12.2026.')).toBeTruthy();
  });

  it('kartsız satır için uyarı yazılır ve kart bağlama kimlikle gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_KABUL);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/satirlar/11/kart-bagla') {
        return json(200, { ...TEKLIF_KABUL, satirlar: [{ ...TEKLIF_SATIR, malzemeNo: 31, malzemeKodu: 'DNM-001', malzemeAdi: 'Deneme Braket', aciklamalar: ['Deneme aciklama 1'] }] } satisfies TeklifAyrintisi);
      }
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    expect((await screen.findByText(/1 satırda malzeme seçilmedi/))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Deneme Mil 20mm için malzeme seç' }));
    const secici = await screen.findByRole('dialog', { name: 'Malzeme kartı seç' });
    fireEvent.click(await within(secici).findByText('Deneme Braket'));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/satirlar/11/kart-bagla', govde: { surum: 5, malzemeNo: 31 } });
    await waitFor(() => expect(screen.queryByText(/satırda malzeme seçilmedi/)).toBeNull());
    // 2120: bağlanan kartın kodu, adı ve açıklaması satırda görünür.
    const satir = screen.getByText('DNM-001').closest('tr')!;
    expect(within(satir).getByText('Deneme Braket')).toBeTruthy();
    expect(within(satir).getByText('Deneme aciklama 1')).toBeTruthy();
  });

  const KARTLI_SATIR = { ...TEKLIF_SATIR, malzemeNo: 31, malzemeKodu: 'DNM-001', malzemeAdi: 'Deneme Braket' };
  const kartDugmeleri = () => screen.queryAllByRole('button', { name: /için malzeme (seç|değiştir)$/ }).map((x) => x.getAttribute('aria-label'));

  it('4687: kartı seçilmiş kalemde satırda malzeme arama yok, kartsız kalemde var', async () => {
    const istekler = teklifKur(FIYATCI, { ...TEKLIF_VERILDI, satirlar: [KARTLI_SATIR, { ...TEKLIF_SATIR, id: 12, sira: 2, tanim: 'Deneme Pul' }] });
    ac('/siparisler/teklifler/21');
    await screen.findByText('DNM-001');
    await oturumCozuldu(istekler);
    expect(kartDugmeleri()).toEqual(['Deneme Pul için malzeme seç']);
  });

  it('4687: sürüm verilmiş teklifte kart "Diğer işlemler" menüsünden değişir', async () => {
    const teklif = { ...TEKLIF_VERILDI, satirlar: [KARTLI_SATIR] } satisfies TeklifAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, teklif);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/satirlar/11/kart-bagla') return json(200, teklif);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    await screen.findByText('DNM-001');
    await oturumCozuldu(istekler);
    expect(await teklifMenuOgeleri(true)).toContain('Malzeme kartını değiştir');
    fireEvent.click(screen.getByRole('button', { name: /: diğer işlemler$/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Malzeme kartını değiştir' }));
    const pencere = await screen.findByRole('dialog', { name: 'Malzeme kartını değiştir' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Deneme Mil 20mm için malzeme değiştir' }));
    const secici = await screen.findByRole('dialog', { name: 'Malzeme kartı seç' });
    expect(screen.queryByRole('dialog', { name: 'Malzeme kartını değiştir' })).toBeNull();
    fireEvent.click(await within(secici).findByText('Deneme Braket'));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/satirlar/11/kart-bagla', govde: { surum: 4, malzemeNo: 31 } });
  });

  it.each([['logoda', true], ['sirada', false]] as const)('4687: Logo durumu "%s" olan teklifte kart penceresinin Logo notu: %s', async (durum, notVar) => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, { ...TEKLIF_VERILDI, satirlar: [KARTLI_SATIR] });
      if (yontem === 'GET' && yol.startsWith('/logo/belge-durumlari?')) return json(200, { durumlar: [{ id: 21, durum, kayitNo: null, neden: null, elle: false }] } satisfies LogoRozetCevabi);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    await screen.findByText('DNM-001');
    await oturumCozuldu(istekler);
    fireEvent.click(await screen.findByRole('button', { name: /: diğer işlemler$/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Malzeme kartını değiştir' }));
    const pencere = await screen.findByRole('dialog', { name: 'Malzeme kartını değiştir' });
    if (notVar) expect(await within(pencere).findByText(/Logo'daki teklifin malzemesi değişmez/)).toBeTruthy();
    else expect(within(pencere).queryByRole('note')).toBeNull();
  });

  it.each([
    ['fiyatı verilmemiş teklif ("Düzenle" açık)', FIYATCI, { ...TEKLIF_YENI, satirlar: [KARTLI_SATIR] }],
    ['kartlı kalemi olmayan teklif', FIYATCI, TEKLIF_VERILDI],
    ['reddedilmiş teklif', FIYATCI, { ...TEKLIF_VERILDI, durum: 'red' as const, satirlar: [KARTLI_SATIR] }],
    ['siparişe dönmüş teklif', FIYATCI, { ...TEKLIF_VERILDI, durum: 'siparis' as const, kabulSurumu: 1, siparisId: 5, siparisteSurumNo: 1, satirlar: [KARTLI_SATIR] }],
    ['yazma yetkisi olmayan', FIYAT_OKUYUCU, { ...TEKLIF_VERILDI, satirlar: [KARTLI_SATIR] }],
  ])('4687: menüde "Malzeme kartını değiştir" yok: %s', async (_ad, kisi, teklif) => {
    const istekler = teklifKur(kisi, teklif);
    ac('/siparisler/teklifler/21');
    await screen.findByRole('heading', { name: 'TK-2026-0021 · Deneme Musteri A' });
    await oturumCozuldu(istekler);
    const menu = screen.queryByRole('button', { name: /diğer işlemler/i });
    if (menu !== null) fireEvent.click(menu);
    expect(screen.queryByRole('menuitem', { name: 'Malzeme kartını değiştir' })).toBeNull();
    if (teklif.durum === 'yeni') expect(screen.getByRole('menuitem', { name: 'Düzenle' })).toBeTruthy();
  });

  it('yeni teklif talebi: firma kimlikle, kartsız satır tanımla gider; istek kimliği taşır', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/teklifler/ekle' ? json(200, TEKLIF_YENI) : undefined));
    ac('/siparisler/teklifler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ihtiyacı' } });
    // Kademe 1 kayıt yapmaz: yalnız talep bilgileri denetlenir, kalemlere geçilir.
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 tanım/), { target: { value: 'Deneme Mil 20mm' } });
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    // 3400-2: kartsız kalemde birim Logo karşılığı olan birimlerden seçilir.
    const birim = screen.getByLabelText(/^Kalem 1 birim/) as HTMLSelectElement;
    await waitFor(() => expect(within(birim).queryByRole('option', { name: 'kg' })).toBeTruthy());
    expect(within(birim).queryByRole('option', { name: 'mt' })).toBeNull();
    fireEvent.change(birim, { target: { value: 'kg' } });
    expect(screen.getByText('Logo: KG')).toBeTruthy();
    // 3400-3: kartsız kalemde yerlilik elle girilir; aralık dışı reddedilir.
    fireEvent.change(screen.getByLabelText(/^Kalem 1 yerlilik/), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: /^Talebi aç/ }));
    expect((await screen.findAllByText(/Yerlilik oranı 0 ile 100 arasında/)).length).toBeGreaterThan(0);
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/^Kalem 1 yerlilik/), { target: { value: '40,5' } });
    fireEvent.click(screen.getByRole('button', { name: /^Talebi aç/ }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const istek = yazmalar(istekler)[0]!;
    expect(istek.yol).toBe('/siparisler/teklifler/ekle');
    expect(istek.govde).toEqual({
      firmaId: 7, baslik: 'Deneme braket ihtiyacı', paraBirimi: 'TRY', istenenTarih: null, aciklama: null,
      satirlar: [{ malzemeNo: null, tanim: 'Deneme Mil 20mm', miktar: '40', birim: 'kg', yerlilikOrani: '40.5', siparisBirimiId: null, aciklama: null, musteriKodu: null }],
    });
    expect(Object.keys(istek.baslik).map((k) => k.toLowerCase())).toContain(ISTEK_KIMLIGI_BASLIGI.toLowerCase());
    await screen.findByText('Teklif müşteride');
  });

  it('3301-2: sürüm verilirken sunucu reddi düğmenin üstünde yazar; eski sürümde yeniden yükleme iletisi, genel retde sunucunun iletisi', async () => {
    const dene = async (cevap: Response, beklenen: string) => {
      sunucuKur(FIYATCI, (yontem, yol) => {
        if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_YENI);
        if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return cevap;
        return undefined;
      });
      ac('/siparisler/teklifler/21/teklif-ver');
      fireEvent.change(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '10' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Teklifi ver' }));
      const uyari = await screen.findByText(beklenen);
      expect(uyari.closest('[role="alert"]')).toBeTruthy();
      cleanup();
    };
    await dene(hata(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti.', ayrinti: { neden: ESKI_SURUM_NEDENI } }), ESKI_SURUM_ILETISI);
    await dene(hata(400, { kod: 'GECERSIZ', mesaj: 'Deneme sunucu reddi.' }), 'Deneme sunucu reddi.');
  });

  it('3301-2, 5502: yeni teklif talebinde eksik alan kendi kutusunda ve özette yazar, imleç oraya gider', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ihtiyacı' } });
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 tanım/), { target: { value: 'Deneme Mil 20mm' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    fireEvent.change(await screen.findByLabelText(/^Kalem 2 tanım/), { target: { value: 'Deneme Flans' } });
    fireEvent.click(screen.getByRole('button', { name: /^Talebi aç/ }));
    expect(await screen.findAllByText('Miktar zorunlu.')).toHaveLength(1);
    const miktar = screen.getByLabelText(/^Kalem 2 miktar/);
    expect([miktar.getAttribute('aria-invalid'), document.activeElement]).toEqual(['true', miktar]);
    expect(screen.getByText('Kalemler (1/2 tamam)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Talebi aç (1 eksik)' })).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  // 4457: yeni teklif tek formdur; fiyat yetkisi olan kalem fiyatını ve koşulları aynı formda girer, tek düğmeyle talep açılır ve sürüm verilir.
  const yeniTeklifKur = (surumVer: () => Response = () => json(200, TEKLIF_VERILDI)) => sunucuKur(FIYATCI, (yontem, yol) => {
    if (yontem === 'POST' && yol === '/siparisler/teklifler/ekle') return json(200, TEKLIF_YENI);
    if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return surumVer();
    if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_VERILDI);
    return undefined;
  });
  const yeniTeklifDoldur = async (fiyat: string) => {
    ac('/siparisler/teklifler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ihtiyacı' } });
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 tanım/), { target: { value: 'Deneme Mil 20mm' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    if (fiyat !== '') fireEvent.change(screen.getByLabelText(/^Kalem 1 birim fiyat/), { target: { value: fiyat } });
  };

  it('4457: yeni teklif tek form; "Kaydet, fiyata geç" ve bölüm düğmeleri yok; fiyat, koşullar ve tutar aynı formda', async () => {
    const istekler = yeniTeklifKur();
    ac('/siparisler/teklifler/yeni');
    const bolge = await screen.findByRole('region', { name: 'Yeni teklif' });
    await within(bolge).findByRole('button', { name: /^Teklifi kaydet/ });
    expect(screen.queryByRole('button', { name: 'Kaydet, fiyata geç' })).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Teklif bölümleri' })).toBeNull();
    expect(screen.getByText('Birim fiyat (TRY)')).toBeTruthy();
    expect(screen.getByLabelText('İskonto (%)')).toBeTruthy();
    expect(screen.getByLabelText('Teslim süresi (gün)')).toBeTruthy();
    expect(screen.getByLabelText('Geçerlilik tarihi')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Teklifi kaydet/ }));
    expect(await screen.findAllByText('Firma seçin.')).toHaveLength(1);
    expect(yazmalar(istekler)).toHaveLength(0);
    cleanup();
    yeniTeklifKur();
    await yeniTeklifDoldur('10');
    fireEvent.change(screen.getByLabelText('İskonto (%)'), { target: { value: '10' } });
    const ozet = within(screen.getByRole('complementary', { name: 'Özet' }));
    expect(ozet.getByText('Teklif tutarı').nextElementSibling?.textContent).toBe('360,00 TRY');
    expect(ozet.getByText('%10 iskontolu, KDV hariç.')).toBeTruthy();
    expect(ozet.getByText('400,00 TRY')).toBeTruthy();
  });

  it('4457: bütün kalemler fiyatlıysa "Teklifi kaydet" talebi açar ve aynı sırayla ilk sürümü verir; teklifin sayfasına gider', async () => {
    const istekler = yeniTeklifKur();
    await yeniTeklifDoldur('12,5');
    fireEvent.change(screen.getByLabelText('Teslim süresi (gün)'), { target: { value: '14' } });
    fireEvent.change(screen.getByLabelText('Geçerlilik tarihi'), { target: { value: '2099-01-01' } });
    fireEvent.change(screen.getByLabelText('Müşteriye not'), { target: { value: 'Deneme müşteri notu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    const [ekle, surum] = yazmalar(istekler);
    expect(ekle?.yol).toBe('/siparisler/teklifler/ekle');
    expect(ekle?.govde).not.toHaveProperty('fiyatlar');
    expect(surum?.yol).toBe('/siparisler/teklifler/21/surum-ver');
    expect(surum?.govde).toMatchObject({
      surum: TEKLIF_YENI.surum, fiyatlar: [{ satirId: TEKLIF_YENI.satirlar[0]!.id, birimFiyat: '12.5' }], teslimGun: 14, kdvOrani: '20', planTaslagi: null,
      gecerlilik: '2099-01-01', aciklama: 'Deneme müşteri notu',
    });
    expect(await screen.findByText(/açıldı, sürüm 1 verildi\./)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Yeni teklif' })).toBeNull());
  });

  it('4457: fiyatsız kalem varsa yalnız talep açılır, neden önceden yazar; sürüm isteği gitmez', async () => {
    const istekler = yeniTeklifKur();
    await yeniTeklifDoldur('');
    expect(screen.getByText('1 kalem fiyatsız: yalnız talep açılır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.yol).toBe('/siparisler/teklifler/ekle');
    expect(await screen.findByText(/fiyatsız kalem olduğu için sürüm verilmedi/)).toBeTruthy();
  });

  it('4457: sürüm sunucuda düşerse teklif açık kalır, neden bildirilir ve teklifin sayfasına gidilir (talep ikinci kez açılmaz)', async () => {
    const istekler = yeniTeklifKur(() => hata(400, { kod: 'GECERSIZ', mesaj: 'Deneme sürüm reddi.' }));
    await yeniTeklifDoldur('10');
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi kaydet' }));
    expect(await screen.findByText(/açıldı ama sürüm verilemedi: Deneme sürüm reddi\./)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Yeni teklif' })).toBeNull());
    expect(yazmalar(istekler).map((i) => i.yol)).toEqual(['/siparisler/teklifler/ekle', '/siparisler/teklifler/21/surum-ver']);
  });

  it('4457: fiyat yetkisi olmayan yeni teklifte fiyat sütunu ve koşullar yok; yalnız talep açılır, sürüm isteği gitmez', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'POST' && yol === '/siparisler/teklifler/ekle') return json(200, TEKLIF_YENI);
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_YENI);
      return undefined;
    });
    ac('/siparisler/teklifler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ihtiyacı' } });
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 tanım/), { target: { value: 'Deneme Mil 20mm' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    expect(screen.queryByLabelText(/^Kalem 1 birim fiyat/)).toBeNull();
    expect(screen.queryByText(/^Birim fiyat/)).toBeNull();
    expect(screen.queryByLabelText('İskonto (%)')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Teklifi kaydet' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.yol).toBe('/siparisler/teklifler/ekle');
    expect(yazmalar(istekler).some((i) => i.yol.endsWith('/surum-ver'))).toBe(false);
  });

  it('4457: geçersiz fiyat istek göndermeden kalemin altında yazar', async () => {
    const istekler = yeniTeklifKur();
    await yeniTeklifDoldur('1.234');
    fireEvent.click(screen.getByRole('button', { name: /^Teklifi kaydet/ }));
    const fiyat = screen.getByLabelText(/^Kalem 1 birim fiyat/);
    await waitFor(() => expect([fiyat.getAttribute('aria-invalid'), document.activeElement]).toEqual(['true', fiyat]));
    expect(screen.getByText(/^Noktanın binlik mi ondalık mı olduğu belli değil/)).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  // Test bakışı (4457 D1): iki kalemli form; sunucu satırları farklı sırada dönse de her kalem kendi fiyatını alır.
  const ikiKalemliTeklif = { ...TEKLIF_YENI, satirlar: [{ ...TEKLIF_SATIR, id: 12, sira: 2, tanim: 'Deneme Flans', miktar: '5' }, TEKLIF_SATIR] };
  const ikinciKalem = async (fiyat: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    fireEvent.change(await screen.findByLabelText(/^Kalem 2 tanım/), { target: { value: 'Deneme Flans' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 2 miktar/), { target: { value: '5' } });
    if (fiyat !== '') fireEvent.change(screen.getByLabelText(/^Kalem 2 birim fiyat/), { target: { value: fiyat } });
  };

  it('4457: iki kalemde her kalem kendi fiyatını alır; sunucu satırları ters sırada dönse de fiyat sıradaki kaleme gider', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'POST' && yol === '/siparisler/teklifler/ekle') return json(200, ikiKalemliTeklif);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, TEKLIF_VERILDI);
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_VERILDI);
      return undefined;
    });
    await yeniTeklifDoldur('10');
    await ikinciKalem('20');
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler)[1]?.govde).toMatchObject({ fiyatlar: [{ satirId: 11, birimFiyat: '10' }, { satirId: 12, birimFiyat: '20' }] });
  });

  it('4457: kalemlerden biri fiyatsızken özetteki teklif tutarı yok; hepsi fiyatlıyken toplam', async () => {
    yeniTeklifKur();
    await yeniTeklifDoldur('10');
    await ikinciKalem('');
    const teklifTutari = () => screen.getByText('Teklif tutarı').nextElementSibling?.textContent;
    expect(teklifTutari()).toBe('Tutar yok');
    fireEvent.change(screen.getByLabelText(/^Kalem 2 birim fiyat/), { target: { value: '20' } });
    expect(teklifTutari()).toBe('500,00 TRY');
  });

  it('4457: yeni teklifte koşul kuralı: teslim süresi tam sayı, iskonto belirsiz sayı olamaz; istek gitmez', async () => {
    const istekler = yeniTeklifKur();
    await yeniTeklifDoldur('10');
    fireEvent.change(screen.getByLabelText('Teslim süresi (gün)'), { target: { value: '2,5' } });
    fireEvent.click(screen.getByRole('button', { name: /^Teklifi kaydet/ }));
    expect((await screen.findAllByText('Teslim süresi gün olarak tam sayı yazılır.')).length).toBeGreaterThan(0);
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Teslim süresi (gün)'), { target: { value: '14' } });
    fireEvent.change(screen.getByLabelText('İskonto (%)'), { target: { value: '1.234' } });
    fireEvent.click(screen.getByRole('button', { name: /^Teklifi kaydet/ }));
    await waitFor(() => expect(screen.queryAllByText('Teslim süresi gün olarak tam sayı yazılır.')).toHaveLength(0));
    expect((await screen.findAllByText(/^Noktanın binlik mi ondalık mı olduğu belli değil/)).length).toBeGreaterThan(0);
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  it('4457: boş teslim süresi null, boş iskonto 0 gider; iskonto onaya düşerse "sürüm 1 onay bekliyor" yazar', async () => {
    const istekler = yeniTeklifKur(() => json(200, { ...TEKLIF_VERILDI, durum: 'onay-bekliyor' }));
    await yeniTeklifDoldur('10');
    fireEvent.change(screen.getByLabelText('İskonto (%)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler)[1]?.govde).toMatchObject({ teslimGun: null, iskontoOrani: '0', gecerlilik: null, aciklama: null });
    expect(await screen.findByText(`Teklif ${TEKLIF_VERILDI.no} açıldı; sürüm 1 onay bekliyor.`)).toBeTruthy();
    expect(screen.queryByText(/sürüm 1 verildi/)).toBeNull();
  });

  it('3301: iskontolu tutar özette yazar; sunucu termin alanını reddedince ileti görünür', async () => {
    sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_YENI);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return hata(400, { kod: 'GECERSIZ', mesaj: 'Deneme termin reddi.', alan: 'istenenTermin' });
      return undefined;
    });
    ac('/siparisler/teklifler/21/teklif-ver');
    fireEvent.change(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '10' } });
    fireEvent.change(await screen.findByLabelText('İskonto (%)'), { target: { value: '10' } });
    const ozet = within(screen.getByRole('complementary', { name: 'Özet' }));
    expect(ozet.getByText('360,00 TRY')).toBeTruthy();
    expect(ozet.getByText('400,00 TRY')).toBeTruthy();
    expect(ozet.getByText(/^%10 iskontolu, KDV hariç\./)).toBeTruthy();
    fireEvent.change(await screen.findByLabelText('Teslim süresi (gün)'), { target: { value: '14' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
    expect((await screen.findAllByText(/Deneme termin reddi\./)).length).toBeGreaterThan(0);
  });

  it('5502: kalem listesinin bütününe verilen ret fiyat formunun başında yazar, girilenler durur', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_YENI);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return hata(400, { kod: 'DOGRULAMA', mesaj: 'ORN liste reddi', alan: 'fiyatlar' });
      return undefined;
    });
    ac('/siparisler/teklifler/21/teklif-ver');
    const birim = await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/);
    fireEvent.change(birim, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(await screen.findByText('ORN liste reddi')).toBeTruthy();
    expect((birim as HTMLInputElement).value).toBe('10');
  });

  it('5652: başkası araya sürüm verince yazılan fiyat ve koşul durur, dokunulmayan alan yeni sürümden gelir; yeniden verince yeni sürüm numarası gider', async () => {
    let kayit: TeklifAyrintisi = TEKLIF_VERILDI;
    let cevap = () => hata(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti.', ayrinti: { neden: ESKI_SURUM_NEDENI } });
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, kayit);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return cevap();
      return undefined;
    });
    ac('/siparisler/teklifler/21/teklif-ver');
    const kutu = async (ad: string | RegExp) => await screen.findByLabelText(ad) as HTMLInputElement;
    fireEvent.change(await kutu(/^Deneme Mil 20mm birim fiyat/), { target: { value: '17,35' } });
    fireEvent.change(await kutu('Teslim süresi (gün)'), { target: { value: '21' } });
    kayit = { ...TEKLIF_VERILDI, surum: 9, sonSurumNo: 2, surumler: [SURUM_1, { ...SURUM_1, surumNo: 2, iskontoOrani: '5.00', teslimGun: 30, fiyatlar: [{ ...SURUM_1.fiyatlar[0]!, birimFiyat: '9.0000' }] }] };
    fireEvent.click(screen.getByRole('button', { name: 'Sürüm 2 olarak ver' }));
    expect(await screen.findByText(/^Siz yazarken bu teklife sürüm 2 verildi\. Yazdıklarınız duruyor/)).toBeTruthy();
    expect((await kutu(/^Deneme Mil 20mm birim fiyat/)).value).toBe('17,35');
    expect((await kutu('Teslim süresi (gün)')).value).toBe('21');
    expect((await kutu('İskonto (%)')).value).toBe('5');
    expect(screen.getByText('Önceki: 9,00 TRY')).toBeTruthy();
    expect(screen.queryByText(ESKI_SURUM_ILETISI)).toBeNull();
    cevap = () => json(200, kayit);
    fireEvent.click(screen.getByRole('button', { name: 'Sürüm 3 olarak ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler)[1]?.govde).toMatchObject({ surum: 9, fiyatlar: [{ satirId: 11, birimFiyat: '17.35' }], teslimGun: 21 });
  });

  it('5652: talebi kaydetmek yazılan fiyatı silmez; kalem yeni kimlikle dönse de aynı kalemde kalır. Kaydedilmemiş talepte sürüm verilmez, neden yazar', async () => {
    let kayit: TeklifAyrintisi = TEKLIF_YENI;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, kayit);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/guncelle') { kayit = { ...TEKLIF_YENI, surum: 5, satirlar: [{ ...TEKLIF_SATIR, id: 77 }] }; return json(200, kayit); }
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, kayit);
      return undefined;
    });
    ac('/siparisler/teklifler/21/teklif-ver');
    const fiyat = async () => await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/) as HTMLInputElement;
    fireEvent.change(await fiyat(), { target: { value: '17,35' } });
    fireEvent.change(screen.getByLabelText('Açıklama'), { target: { value: 'ORN not' } });
    expect(await screen.findByText(/Önce talebi kaydedin; sürüm kayıtlı kalemlere verilir\./)).toBeTruthy();
    const ver = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Teklifi ver' });
    expect(ver().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Talebi kaydet' }));
    await waitFor(() => expect(ver().disabled).toBe(false));
    expect((await fiyat()).value).toBe('17,35');
    expect(screen.queryByText(/^Siz yazarken/)).toBeNull();
    fireEvent.click(ver());
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler)[1]?.govde).toMatchObject({ surum: 5, fiyatlar: [{ satirId: 77, birimFiyat: '17.35' }] });
  });

  it('5652: talep kaydında alınmayan fiyatın notu görünür yere kaydırılır', async () => {
    let kayit: TeklifAyrintisi = TEKLIF_YENI;
    sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, kayit);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/guncelle') { kayit = { ...TEKLIF_YENI, surum: 5, satirlar: [{ ...TEKLIF_SATIR, id: 77, malzemeNo: null, tanim: 'ORN başka kalem' }] }; return json(200, kayit); }
      return undefined;
    });
    const kaydirilan: (string | null)[] = [];
    const eski = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Element.prototype.scrollIntoView = function (this: Element) { kaydirilan.push(this.textContent); };
    try {
      ac('/siparisler/teklifler/21/teklif-ver');
      fireEvent.change(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '17,35' } });
      fireEvent.change(screen.getByLabelText('Açıklama'), { target: { value: 'ORN not' } });
      fireEvent.click(screen.getByRole('button', { name: 'Talebi kaydet' }));
      const not = await screen.findByText(/17,35/, { selector: '[role=status]' });
      await waitFor(() => expect(kaydirilan).toContain(not.textContent));
    } finally {
      if (eski === undefined) delete (Element.prototype as Partial<Element>).scrollIntoView; else Object.defineProperty(Element.prototype, 'scrollIntoView', eski);
    }
  });

  it('5652: talepte yazarken başkası sürüm verirse talep değişikliğinin alınmadığı yazar, fiyat formu kilitli kalmaz', async () => {
    let kayit: TeklifAyrintisi = TEKLIF_YENI;
    sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, kayit);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/guncelle') return hata(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti.', ayrinti: { neden: ESKI_SURUM_NEDENI } });
      return undefined;
    });
    ac('/siparisler/teklifler/21/teklif-ver');
    fireEvent.change(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '17,35' } });
    fireEvent.change(screen.getByLabelText('Açıklama'), { target: { value: 'ORN not' } });
    // Başkası yalnız talebi değiştirdi: yazılan talep de fiyat da durur.
    kayit = { ...TEKLIF_YENI, surum: 5 };
    fireEvent.click(screen.getByRole('button', { name: 'Talebi kaydet' }));
    expect(await screen.findByText(ESKI_SURUM_ILETISI)).toBeTruthy();
    await new Promise((coz) => { setTimeout(coz, 30); });
    expect((screen.getByLabelText('Açıklama') as HTMLTextAreaElement).value).toBe('ORN not');
    kayit = { ...TEKLIF_VERILDI, surum: 6 };
    fireEvent.click(screen.getByRole('button', { name: 'Talebi kaydet' }));
    expect(await screen.findByText(/talepte kaydetmediğiniz değişiklik alınmadı/)).toBeTruthy();
    expect((screen.getByLabelText(/^Deneme Mil 20mm birim fiyat/) as HTMLInputElement).value).toBe('17,35');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Sürüm 2 olarak ver' }).disabled).toBe(false);
  });

  it('3301: onay bekleyen sürümde sonuç nedenini yazar; teklif formu açılmaz', async () => {
    sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF_YENI);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, { ...TEKLIF_VERILDI, durum: 'onay-bekliyor' } satisfies TeklifAyrintisi);
      return undefined;
    });
    ac('/siparisler/teklifler/21/teklif-ver');
    fireEvent.change(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '10' } });
    fireEvent.change(await screen.findByLabelText('Teslim süresi (gün)'), { target: { value: '14' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
    expect(await screen.findByText('Sürüm 1 onay bekliyor')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Teklif formu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yazdır / PDF' })).toBeNull();
  });

  it('teklif kalemi yazarak seçilir, ayrı seçim düğmesi yoktur: tanım kart adıyla dolar, başka ad yazıp seçince kart değişir, seçmeden yazılan tanım kartı korur', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/teklifler/yeni');
    const tanim = await screen.findByLabelText(/^Kalem 1 tanım/);
    expect(screen.queryByRole('button', { name: /^(Listeden seç|Malzemeyi değiştir)$/ })).toBeNull();
    const sec = async (yazilan: string, ad: string) => {
      fireEvent.focus(tanim);
      fireEvent.change(tanim, { target: { value: yazilan } });
      fireEvent.click(await screen.findByRole('option', { name: new RegExp(ad) }));
    };
    await sec('Deneme', 'Deneme Braket');
    expect((tanim as HTMLInputElement).value).toBe('Deneme Braket');
    await sec('Deneme M', 'Deneme Mil');
    expect((tanim as HTMLInputElement).value).toBe('Deneme Mil');
    expect((screen.getByRole('combobox', { name: /^Kalem 1 malzeme kodu/ }) as HTMLInputElement).value).toBe('DNM-002');
    fireEvent.change(tanim, { target: { value: 'Deneme özel ölçü' } });
    expect(await screen.findByText('Seçmezseniz kart kalır, tanım yazdığınız gibi gider.')).toBeTruthy();
    expect((screen.getByRole('combobox', { name: /^Kalem 1 malzeme kodu/ }) as HTMLInputElement).value).toBe('DNM-002');
  });

  it('malzemeden seçilen kalemde tanım istenmez: boş tanımla talep açılır, kartın adı gider; malzemesiz kalemde tanım zorunlu', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/teklifler/ekle' ? json(200, TEKLIF_YENI) : undefined));
    ac('/siparisler/teklifler/yeni');
    await musteriSec();
    // Fiyat yetkisi olmayanın talebi "Talebi aç" ile biter; fiyat alanı yoktur (3829).
    expect(screen.getByRole('button', { name: /^Talebi aç/ })).toBeTruthy();
    expect(screen.queryByLabelText('İskonto (%)')).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ihtiyacı' } });
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: /^Talebi aç/ }));
    expect((await screen.findAllByText('Malzeme seçin ya da tanımı yazın.')).length).toBeGreaterThan(0);
    expect(yazmalar(istekler)).toHaveLength(0);
    const kutu = screen.getByLabelText(/^Kalem 1 tanım/);
    fireEvent.focus(kutu);
    fireEvent.change(kutu, { target: { value: 'Deneme' } });
    fireEvent.click(await screen.findByRole('option', { name: /Deneme Braket/ }));
    const tanim = screen.getByLabelText(/^Kalem 1 tanım \(isteğe bağlı\)/) as HTMLInputElement;
    expect(tanim.required).toBe(false);
    fireEvent.change(tanim, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /^Talebi aç/ }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ malzemeNo: 31, tanim: 'Deneme Braket', miktar: '40' }] });
  });

  it('3400-1: kalem tanımına yazınca kartlar listelenir; seçilen kartın birimi ve yerliliği karttan gelir, kart birimsiz gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/teklifler/ekle' ? json(200, TEKLIF_YENI) : undefined));
    ac('/siparisler/teklifler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ihtiyacı' } });
    const tanim = await screen.findByRole('combobox', { name: /^Kalem 1 tanım/ });
    // Kartsızken elle girilen oran, oranlı kart seçilince gövdeye gitmez (kartın oranı sunucuda yazılır).
    fireEvent.change(screen.getByLabelText(/^Kalem 1 yerlilik/), { target: { value: '30' } });
    // Tek harfte arama yapılmaz.
    fireEvent.focus(tanim);
    fireEvent.change(tanim, { target: { value: 'D' } });
    await new Promise((r) => { setTimeout(r, 400); });
    expect(istekler.some((i) => i.yol.startsWith('/siparisler/malzeme-secenekleri'))).toBe(false);
    fireEvent.change(tanim, { target: { value: 'Deneme' } });
    const secenek = await screen.findByRole('option', { name: /Deneme Braket/ });
    expect(secenek.textContent).toMatch(/%62,5 yerli/);
    expect(istekler.some((i) => i.yol.startsWith('/siparisler/malzeme-secenekleri') && i.yol.includes('ara=Deneme'))).toBe(true);
    fireEvent.click(secenek);
    expect((tanim as HTMLInputElement).value).toBe('Deneme Braket');
    expect((screen.getByLabelText(/^Kalem 1 birim/) as HTMLInputElement).value).toBe('adet');
    expect((screen.getByLabelText(/^Kalem 1 yerlilik/) as HTMLInputElement).value).toBe('62,5');
    expect(screen.getByText('Karttan')).toBeTruthy();
    // Kartlı kalemde başka metin yazınca da aranır (ayrı seçim penceresi yok); seçilmezse kart kalır, tanım yazıldığı gibi gider.
    fireEvent.change(tanim, { target: { value: 'Deneme Braket özel' } });
    await waitFor(() => expect(istekler.some((i) => i.yol.includes('ara=Deneme+Braket') || i.yol.includes('ara=Deneme%20Braket'))).toBe(true));
    expect(screen.getByText('Karttan')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ malzemeNo: 31, tanim: 'Deneme Braket özel', miktar: '40', birim: null, yerlilikOrani: null }] });
  });

  it('3400-2: Logo karşılığı hiç yoksa bütün aktif birimler listelenir; listede olmayan kayıtlı birim düzenlemede seçili kalır', async () => {
    const LOGOSUZ = { birimler: [{ kod: 'adet', logo: null }, { kod: 'kg', logo: null }] } satisfies BirimSecenekleriCevabi;
    const KUTULU = { ...TEKLIF_YENI, satirlar: [{ ...TEKLIF_SATIR, birim: 'kutu' }] } satisfies TeklifAyrintisi;
    sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/birim-secenekleri') return json(200, LOGOSUZ);
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, KUTULU);
      return undefined;
    });
    ac('/siparisler/teklifler/21/duzenle');
    const birim = await screen.findByLabelText(/^Kalem 1 birim/) as HTMLSelectElement;
    await waitFor(() => expect(within(birim).queryByRole('option', { name: 'kg' })).toBeTruthy());
    expect([...birim.options].map((o) => o.value)).toEqual(['', 'kutu', 'adet', 'kg']);
    expect(birim.value).toBe('kutu');
  });

  it('3400-1: müşteri kutusuna yazmak seçimi bırakır; seçilmeyen müşteriyle kayıt reddedilir', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/yeni');
    await musteriSec();
    const kutu = screen.getByRole('combobox', { name: /^Müşteri/ }) as HTMLInputElement;
    expect(kutu.value).toBe('M-7 · Deneme Musteri A');
    expect(screen.getByText('Seçili müşteri')).toBeTruthy();
    fireEvent.change(kutu, { target: { value: 'Deneme Musteri' } });
    expect(screen.getByText('Listeden seçin; yazılan metin kaydedilmez.')).toBeTruthy();
    // Liste açıkken Escape yalnız listeyi kapatır: tarayıcının arama kutusunu silmesi engellenir.
    await screen.findByRole('listbox');
    expect(fireEvent.keyDown(kutu, { key: 'Escape' })).toBe(false);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(kutu.value).toBe('Deneme Musteri');
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ihtiyacı' } });
    fireEvent.click(screen.getByRole('button', { name: /^Talebi aç/ }));
    expect((await screen.findAllByText('Firma seçin.')).length).toBeGreaterThan(0);
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/musteri-tedarikci/firmalar/secim') && i.yol.includes('ara=Deneme') && i.yol.includes('tur=musteri'))).toBe(true));
  });

});

describe('Teklif silme ve arşiv (3419 a)', () => {
  const yeniTeklif = (yontem: string, yol: string) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, TEKLIF_YENI) : undefined);

  it('fiyatı verilmemiş teklifte "Teklifi sil" açana ve onay yetkilisine çizilir; başka yazara ve fiyatlı teklifte çizilmez', async () => {
    for (const [kullanici, gorur] of [[YAZAR, true], [YONETICI, true], [{ ...YAZAR, id: 9 }, false], [OKUYUCU, false]] as const) {
      const istekler = sunucuKur(kullanici, yeniTeklif);
      ac('/siparisler/teklifler/21');
      await screen.findAllByText('Deneme Mil 20mm');
      await oturumCozuldu(istekler);
      const ogeler = await teklifMenuOgeleri();
      expect(ogeler.includes('Teklifi sil')).toBe(gorur);
      expect(ogeler).not.toContain('Arşivle');
      cleanup();
    }
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/21');
    await screen.findAllByText('Deneme Mil 20mm');
    await oturumCozuldu(istekler);
    const ogeler = await teklifMenuOgeleri();
    expect(ogeler).not.toContain('Teklifi sil');
    expect(ogeler).toContain('Arşivle');
  });

  it('silme penceresi silinecekleri ve geri alınamazlığı söyler; sürümle gider, bildirimle listeye döner', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => yeniTeklif(yontem, yol)
      ?? (yontem === 'POST' && yol === '/siparisler/teklifler/21/sil' ? json(200, { id: 21, no: 'TK-2026-0021' }) : undefined));
    ac('/siparisler/teklifler/21');
    await menudenSec('Teklifi sil');
    const pencere = await screen.findByRole('dialog', { name: 'TK-2026-0021 silinsin mi?' });
    expect(within(pencere).getByText('1 kalem')).toBeTruthy();
    expect(within(pencere).getByText('Bu işlem geri alınamaz.')).toBeTruthy();
    expect(within(pencere).getByText(/"Reddet" kullanın/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sil' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/sil', govde: { surum: 4 } });
    expect(await screen.findByText('TK-2026-0021 silindi.')).toBeTruthy();
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/siparisler/teklifler/birlesik?'))).toBe(true));
  });

  it('arşiv nedeni seçilmeden Arşivle pasif; nedenle ve boş not null olarak gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/teklifler/21/arsivle'
      ? json(200, { ...TEKLIF_VERILDI, surum: 5, arsiv: { an: '2026-11-18T09:00:00+03:00', kisi: 'Deneme Yazar', neden: 'deneme', not: null } }) : undefined));
    ac('/siparisler/teklifler/21');
    await menudenSec('Arşivle');
    const pencere = await screen.findByRole('dialog', { name: 'TK-2026-0021 arşivlensin mi?' });
    const dugme = within(pencere).getByRole('button', { name: 'Arşivle' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/^Neden/), { target: { value: 'deneme' } });
    expect(dugme.disabled).toBe(false);
    fireEvent.click(dugme);
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/arsivle', govde: { surum: 4, neden: 'deneme', not: null } });
  });

  it('reddedilmiş teklif de arşivlenir; yazılan not kırpılıp gövdede gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, { ...TEKLIF_VERILDI, durum: 'red', not: 'Fiyat yüksek' });
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/arsivle') return json(200, TEKLIF_VERILDI);
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    await menudenSec('Arşivle');
    const pencere = await screen.findByRole('dialog', { name: 'TK-2026-0021 arşivlensin mi?' });
    fireEvent.change(within(pencere).getByLabelText(/^Neden/), { target: { value: 'tekrar' } });
    fireEvent.change(within(pencere).getByLabelText(/^Not/), { target: { value: '  TK-2026-0022 ile aynı  ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Arşivle' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/arsivle', govde: { surum: 4, neden: 'tekrar', not: 'TK-2026-0022 ile aynı' } });
  });

  it('arşivdeki teklif salt okunur: nedeni ve kişisi yazar, yalnız "Arşivden çıkar" kalır', async () => {
    const arsivli = { ...TEKLIF_VERILDI, arsiv: { an: '2026-11-18T09:00:00+03:00', kisi: 'Deneme Yazar', neden: 'yanlis-firma', not: 'Deneme notu' } } satisfies TeklifAyrintisi;
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, arsivli);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/arsivden-cikar') return json(200, { ...TEKLIF_VERILDI, surum: 6 });
      return undefined;
    });
    ac('/siparisler/teklifler/21');
    expect(await screen.findByText(/Yanlış firma · Deneme Yazar/)).toBeTruthy();
    await oturumCozuldu(istekler);
    for (const ad of ['Müşteri kabulünü kaydet', 'Revizyon iste', 'Reddet', 'Yeni sürüm ver', 'Arşivle', 'Teklifi sil']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    expect(await teklifMenuOgeleri()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Arşivden çıkar' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/arsivden-cikar', govde: { surum: 4 } });
  });

  it('Arşiv sekmesi durum göndermeden arşivdekileri ister; nedeni ve arşivleyeni sütunda gösterir', async () => {
    const arsivliSatir = { ...TEKLIF, arsiv: { an: '2026-11-18T09:00:00+03:00', kisi: 'Deneme Yazar', neden: 'tekrar', not: null } } satisfies Teklif;
    const istekler = sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol.includes('arsiv=evet')
      ? json(200, { ...TEKLIF_LISTESI, satirlar: [{ ...arsivliSatir, kaynak: 'core', eksik: null }] } satisfies BirlesikTeklifCevabi) : undefined));
    ac('/siparisler/teklifler');
    await screen.findByText('Deneme braket ihtiyacı');
    expect(istekler.find((i) => i.yol.startsWith('/siparisler/teklifler/birlesik?'))?.yol).not.toContain('arsiv=evet');
    fireEvent.click(screen.getByRole('tab', { name: 'Arşiv' }));
    expect(await screen.findByRole('columnheader', { name: 'Arşiv' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Firma kodu' })).toBeNull();
    expect(screen.getByText('Tekrar açılmış')).toBeTruthy();
    const istek = istekler.filter((i) => i.yol.includes('arsiv=evet')).at(-1)!;
    expect(istek.yol).not.toContain('durum=');
  });
});

describe('Teklif termin ve fiyat (44)', () => {
  // 4457: "Planda dene" kalktı; sürüm her zaman elle (fiyat, termin, koşullar) verilir, plan taslağı gitmez.
  const SATISCI: Kullanici = { id: 9, ad: 'Deneme Satisci', islemler: [...KOK, 'siparisler.yaz', 'siparisler.fiyat-oku', 'siparisler.termin-dene', 'finans.maliyet-oku'] };
  const KARTLI_SATIR = { ...TEKLIF_SATIR, malzemeNo: 31, malzemeKodu: 'DNM-001', malzemeAdi: 'Deneme Braket', aciklamalar: ['Deneme aciklama 1'], birim: 'adet' };
  const TEKLIF_KARTLI = { ...TEKLIF_YENI, satirlar: [KARTLI_SATIR] } satisfies TeklifAyrintisi;

  const kur = (kullanici: Kullanici, teklif: TeklifAyrintisi = TEKLIF_KARTLI) => sunucuKur(kullanici, (yontem, yol) => {
    if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, teklif);
    if (yontem === 'GET' && yol === '/siparisler/teklifler/21/plan-taslaklari') return json(200, { taslaklar: [] } satisfies PlanTaslaklariCevabi);
    if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, TEKLIF_VERILDI);
    return undefined;
  });

  it('4457: termin denemesi yetkisi olan satışçıda da "Planda dene" ve plan şeridi yok; termin-denemesi istenmez', async () => {
    const istekler = kur(SATISCI);
    ac('/siparisler/teklifler/21/teklif-ver');
    expect(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Planda dene' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kaydet ve planda dene' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Kâr oranı' })).toBeNull();
    expect(istekler.some((i) => i.yol.includes('termin-denemesi') || i.yol.includes('adet-denemesi'))).toBe(false);
  });

  // Teslim süresi bugünden termine takvim günüdür; bugün sabitlenir (2099-06-20, İstanbul).
  const bugunSabit = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2099-06-20T09:00:00Z')); };
  const TALEPLI = { ...TEKLIF_KARTLI, istenenTarih: '2099-07-20' } satisfies TeklifAyrintisi;

  it('3326 koşullar ve gönder, plansız: ilk sürümde termin talepteki tarihten başlar; süre termini, termin süreyi doldurur', async () => {
    bugunSabit();
    try {
      const istekler = kur(SATISCI, TALEPLI);
      ac('/siparisler/teklifler/21/teklif-ver');
      fireEvent.change(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '11' } });
      const termin = await screen.findByLabelText<HTMLInputElement>('Termin tarihi');
      const sure = screen.getByLabelText<HTMLInputElement>('Teslim süresi (gün)');
      expect(termin.value).toBe('2099-07-20');
      expect(sure.value).toBe('30');
      fireEvent.change(sure, { target: { value: '10' } });
      expect(termin.value).toBe('2099-06-30');
      fireEvent.change(termin, { target: { value: '2099-07-05' } });
      expect(sure.value).toBe('15');
      fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
      await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
      expect(yazmalar(istekler)[0]?.govde).toMatchObject({ teslimGun: 15, terminTarihi: '2099-07-05', planTaslagi: null });
    } finally { vi.useRealTimers(); }
  });

  it('fiyat ve termin elle girilir; sürüm plan taslağı olmadan gider', async () => {
    const istekler = kur(SATISCI);
    ac('/siparisler/teklifler/21/teklif-ver');
    fireEvent.change(await screen.findByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '11' } });
    fireEvent.change(await screen.findByLabelText('Termin tarihi'), { target: { value: '2099-08-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ fiyatlar: [{ satirId: 11, birimFiyat: '11' }], terminTarihi: '2099-08-01', planTaslagi: null });
  });

  it('63 b: termin onayı bekleyen teklifte plancı termini onaylar; plan taslakları görünür', async () => {
    const bekleyen = { ...TEKLIF_VERILDI, durum: 'onay-bekliyor', surumler: [{ ...SURUM_1, iskontoOrani: '5.00', terminTarihi: '2099-07-05' }] } satisfies TeklifAyrintisi;
    const TASLAK = {
      id: 3, teklifId: 21, surumNo: 1, tur: 'satis', gorunum: 'onay-bekliyor', planSurumu: '412', gecerlilik: '2099-06-30', istenenTermin: '2099-07-05', yerlesim: 'geriye', baslangic: null, planTermini: '2099-07-14',
      termin: '2099-07-05', karOrani: null, maliyetToplami: null, kayanSayisi: 1, gecikenSayisi: 1, onayGerekli: true, onaylayan: null, onayAni: null,
      olusturan: 'Deneme Satisci', olusturma: '2026-10-21T09:00:00+03:00',
    } satisfies PlanTaslaklariCevabi['taslaklar'][number];
    const istekler = sunucuKur(PLANLAMACI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, bekleyen);
      if (yontem === 'GET' && yol === '/siparisler/teklifler/21/plan-taslaklari') return json(200, { taslaklar: [TASLAK] } satisfies PlanTaslaklariCevabi);
      if (yontem === 'POST' && yol === '/siparisler/teklifler/21/termin-onayla') return json(200, TEKLIF_VERILDI);
      if (yontem === 'GET' && yol === '/siparisler/satis-taslaklari') return json(200, { taslaklar: [] } satisfies AtolyeTaslaklariCevabi);
      return undefined;
    });
    ac('/siparisler/teklifler/21?eylem=onayla');
    expect(await screen.findByText('Termin onayı bekliyor')).toBeTruthy();
    expect(screen.queryByText('Müdür onayı bekliyor')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Plan taslakları/ }));
    expect(await screen.findByText('Plancı onayı bekliyor')).toBeTruthy();
    // 3431 a: e-postadaki Onayla, plan taslakları yüklenince Termini onayla düğmesine odaklanır; pencere açılmaz.
    await waitFor(() => { expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Termini onayla' })); });
    await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe(''); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Termini onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Termini onayla' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/termin-onayla', govde: { surum: 4 } });
  });
});

// 3359-1: başlıktaki cari hazırlığı, belgenin Logo durumu (belge-durumlari) gelmeden ya da hata dönmeden sorulmaz;
// Logo'daki belge için boşuna sorulmasın. Cevaplar uydurmadır.
describe('Başlıkta cari Logo hazırlığı belgenin Logo durumunu bekler (3359-1)', () => {
  function logoKur(): { istekler: Istek[]; coz: (r: Response) => void } {
    const istekler = sunucuKur(FIYAT_OKUYUCU);
    const onceki = globalThis.fetch;
    let coz: (r: Response) => void = () => undefined;
    const bekleyen = new Promise<Response>((c) => { coz = c; });
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (yol.startsWith('/logo/belge-durumlari?')) { istekler.push({ yontem: 'GET', yol, govde: undefined, baslik: {} }); return bekleyen; }
      if (yol.startsWith('/logo/cari-hazirligi?')) { istekler.push({ yontem: 'GET', yol, govde: undefined, baslik: {} }); return json(200, { durum: 'cari-yok', neden: null }); }
      return onceki(adres, secenek);
    }));
    return { istekler, coz };
  }
  const hazirlikSorulan = (istekler: Istek[]) => istekler.filter((i) => i.yol.startsWith('/logo/cari-hazirligi?')).map((i) => i.yol);

  // 4764: siparişte kendi teklifinin Logo sırası da bakılsın diye sipariş kimliği gider; rozet ve uyarı aynı tek isteği paylaşır.
  for (const [ad, adres, belge, soru] of [
    ['satış siparişi', '/siparisler/5', 5, '/logo/cari-hazirligi?firma=7&siparis=5'], ['teklif', '/siparisler/teklifler/21', 21, '/logo/cari-hazirligi?firma=7'],
  ] as const) {
    it(`${ad}: Logo durumu beklenirken sorulmaz; "Sırada" gelince sorulur`, async () => {
      const { istekler, coz } = logoKur();
      ac(adres);
      await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/logo/belge-durumlari?'))).toBe(true));
      await screen.findAllByText(/Deneme/);
      await new Promise((r) => setTimeout(r, 30));
      expect(hazirlikSorulan(istekler)).toEqual([]);
      coz(json(200, { durumlar: [{ id: belge, durum: 'sirada', kayitNo: null, neden: null }] }));
      await waitFor(() => expect(hazirlikSorulan(istekler)).toEqual([soru]));
      expect(await screen.findByText('Logo cari yok')).toBeTruthy();
    });

    it(`${ad}: Logo durumu okunamazsa yine sorulur`, async () => {
      const { istekler, coz } = logoKur();
      ac(adres);
      coz(json(500, { kod: 'IC_HATA', mesaj: 'Deneme hata' }));
      await waitFor(() => expect(hazirlikSorulan(istekler)).toEqual([soru]));
    });
  }
});

// 4764: teklif formu ve sipariş ayrıntısı CRM durumunu gerçekten bağlar; kuralların kendisi musteri-crm.test.tsx'tedir.
describe('Teklif formunda ve sipariş ayrıntısında müşterinin Logo CRM durumu (4764)', () => {
  it('yeni teklifte müşteri aramasında "Yalnız CRM\'i olanlar" süzgeci vardır; yeni siparişte yoktur', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler/teklifler/yeni');
    fireEvent.focus(await screen.findByRole('combobox', { name: /^Müşteri/ }));
    expect(await screen.findByRole('checkbox', { name: 'Yalnız CRM\'i olanlar' })).toBeTruthy();
    cleanup();
    ac('/siparisler/yeni');
    fireEvent.focus(await screen.findByRole('combobox', { name: /^Müşteri/ }));
    await screen.findByRole('option', { name: /Deneme Musteri A/ });
    expect(screen.queryByRole('checkbox', { name: 'Yalnız CRM\'i olanlar' })).toBeNull();
  });

  const ARSIV = { an: '2026-11-18T09:20:00+03:00', kisi: 'Deneme Yonetici' };
  for (const [ad, ek, yazar] of [
    ['açık', {}, true], ['iptal', { durum: 'iptal', iptalNedeni: 'Deneme neden' }, false], ['arşivdeki', { durum: 'iptal', iptalNedeni: 'Deneme neden', arsiv: ARSIV }, false],
    ['arşive kalkmış taslak', { arsiv: ARSIV }, false],
  ] as const) {
    it(`${ad} siparişte teklifi CRM bekliyorsa bant ${yazar ? 'yazar' : 'yazmaz'}`, async () => {
      sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => {
        if (yontem !== 'GET') return undefined;
        if (yol === '/siparisler/5') return json(200, { ...AYRINTI_TASLAK, ...ek } satisfies SiparisAyrintisi);
        if (yol.startsWith('/logo/belge-durumlari?')) return json(200, { durumlar: [{ id: 5, durum: 'sirada', kayitNo: null, neden: null, elle: false }] });
        if (yol.startsWith('/logo/cari-hazirligi?')) return json(200, { durum: 'yok', neden: null, teklifGider: true, engel: null });
        return undefined;
      });
      ac('/siparisler/5');
      // Rozet aynı cevabı okur; göründüyse bandın verisi de gelmiştir.
      expect(await screen.findByText('Logo: CRM bekliyor')).toBeTruthy();
      const bant = screen.queryAllByRole('status').filter((e) => e.textContent.startsWith('Müşterinin CRM kaydı yok; teklif Logo\'ya gitmediği için'));
      expect(bant).toHaveLength(yazar ? 1 : 0);
    });
  }
});

describe('3438 a: kalem yürürlükteki revizyonu seçer', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const rev = (yururlukte: boolean) => ({ etiket: yururlukte ? 'R02' : 'R01', yururlukte, yururluktekiNo: 42, yururluktekiKodu: 'ORN-MM-2', yururluktekiEtiketi: 'R02' });
  const ESKI = { no: 41, kod: 'ORN-MM-1', ad: 'ORN Mil', tur: 'mamul', birim: 'adet', aciklamalar: [], yerlilikOrani: null, revizyon: rev(false) };
  const YENI = { ...ESKI, no: 42, kod: 'ORN-MM-2', revizyon: rev(true) };
  const secenekler = (satirlar: (typeof ESKI)[]) => json(200, { satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50 } satisfies MalzemeSecenekleriCevabi);

  it('eski revizyon seçilince yürürlükteki seçilir; "Eski revizyonu kullan" gerekçe ister ve gerekçe gövdede gider', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol.startsWith('/siparisler/malzeme-secenekleri')) return secenekler(yol.includes('ORN-MM-2') ? [YENI] : [ESKI]);
      return yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_TASLAK) : undefined;
    });
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
    await kartSec('ORN Mil');
    expect(await screen.findByText('ORN-MM-1 (R01) yürürlükte değil; yürürlükteki ORN-MM-2 (R02) seçildi.')).toBeTruthy();
    expect((screen.getByRole('combobox', { name: /^Kalem 1 malzeme kodu/ }) as HTMLInputElement).value).toBe('ORN-MM-2');
    expect(screen.queryByLabelText(/^Kalem 1 eski revizyon gerekçesi/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Eski revizyonu kullan' }));
    expect(screen.getByText('R01 yürürlükte değil')).toBeTruthy();
    expect((screen.getByRole('combobox', { name: /^Kalem 1 malzeme kodu/ }) as HTMLInputElement).value).toBe('ORN-MM-1');
    const gerekce = screen.getByLabelText(/^Kalem 1 eski revizyon gerekçesi/) as HTMLInputElement;
    // Yeni kalemde zorunlu (yıldız) ve sunucu sınırıyla aynı uzunlukta.
    expect(gerekce.required).toBe(true);
    expect(gerekce.maxLength).toBe(300);
    fireEvent.change(gerekce, { target: { value: 'Müşteri R01 istedi' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ malzemeNo: 41, eskiRevizyonGerekcesi: 'Müşteri R01 istedi' }] });
  });

  it('ayrıntıda rozet Kod sütununda, gerekçe kırılan Kalem sütununda durur', async () => {
    const gerekce = 'Müşteri bu revizyonu istedi; çizim onayı bekleniyor';
    const ayrinti = { ...AYRINTI_TASLAK, satirlar: [{ ...SATIR, malzemeKodu: 'ORN-MM-1', revizyon: rev(false), eskiRevizyonGerekcesi: gerekce }] } satisfies SiparisAyrintisi;
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, ayrinti) : undefined));
    ac('/siparisler/5');
    const rozet = await screen.findByText('R01 yürürlükte değil');
    expect(rozet.closest('td')?.textContent).not.toContain(gerekce);
    const metin = screen.getByText(`Eski revizyon gerekçesi: ${gerekce}`);
    expect(metin.closest('td')?.textContent).toContain('Deneme Braket');
  });

  it('yürürlükteki kartla kalem gerekçe göndermez', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
      if (yontem === 'GET' && yol.startsWith('/siparisler/malzeme-secenekleri')) return secenekler([YENI]);
      return yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI_TASLAK) : undefined;
    });
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-31' } });
    await kartSec('ORN Mil');
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const kalem = (yazmalar(istekler)[0]?.govde as { satirlar: Record<string, unknown>[] }).satirlar[0];
    expect(kalem?.['malzemeNo']).toBe(42);
    expect('eskiRevizyonGerekcesi' in (kalem ?? {})).toBe(false);
  });

  // 3637: kabul edilmiş ve siparişe dönmüş teklife de sürüm verilir; kabul ve sipariş yerinde kalır, fiyatlar "Siparişe uygula" ile geçer.
  describe('3637 kabul sonrası sürüm', () => {
    const SATIR_KARTLI = { ...TEKLIF_SATIR, malzemeNo: 31, malzemeKodu: 'DNM-001', malzemeAdi: 'Deneme Braket' };
    const SURUM_2 = {
      ...SURUM_1, surumNo: 2, iskontoOrani: '10.00', odemeKosulu: '45 gün', olusturma: '2026-10-05T09:00:00+03:00',
      fiyatlar: [{ satirId: 11, birimFiyat: '9.0000', iskontoluFiyat: '8.1000', tutar: '324.00', birimFiyati: null }], toplam: '324.00', kdvOrani: '20.00', kdvTutari: '64.80', genelToplam: '388.80',
    };
    const KABUL_1 = { ...TEKLIF_KABUL, satirlar: [SATIR_KARTLI], surumler: [SURUM_1, SURUM_2] } satisfies TeklifAyrintisi;
    const SIPARISTE = { ...KABUL_1, durum: 'siparis', siparisId: 6, siparisteSurumNo: 1, surum: 6 } satisfies TeklifAyrintisi;
    const KABUL_2 = { ...SIPARISTE, kabulSurumu: 2, surum: 7 } satisfies TeklifAyrintisi;

    it('kabul edilmiş teklifte yeni sürüm verilir, Reddet yok; kabul edilmemiş yeni sürümün kabulü kaydedilir', async () => {
      const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
        if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, KABUL_1);
        if (yontem === 'POST' && yol === '/siparisler/teklifler/21/kabul') return json(200, { ...KABUL_1, kabulSurumu: 2, surum: 6 });
        return undefined;
      });
      ac('/siparisler/teklifler/21');
      // 4457 D3: kabul edilmiş teklifin ana işi siparişe dönüştürmek; yeni sürümün kabulü menüde.
      await screen.findByRole('button', { name: 'Satış siparişine dönüştür' });
      const ogeler = await teklifMenuOgeleri(true);
      expect(ogeler).toContain('Yeni sürüm ver');
      expect(ogeler).not.toContain('Reddet');
      expect(screen.getByText('Sürüm 2 müşteri kabulü bekliyor')).toBeTruthy();
      await menudenSec('Sürüm 2 kabulünü kaydet');
      const pencere = await screen.findByRole('dialog', { name: 'Müşteri kabulünü kaydet' });
      fireEvent.click(within(pencere).getByRole('button', { name: 'Kabulü kaydet' }));
      await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
      expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/kabul', govde: { surum: 5, surumNo: 2 } });
    });

    it('4687: kabul edilmiş teklifte "Yeni sürüm ver" sayfayı açar; kabul edilen kalemlerin son fiyatı ve koşuluyla dolar, kalemleri farklı yeni sürüm karışmaz; kabul yerinde kalır', async () => {
      // Sürüm 2 başka kalemlerle verildi, müşteri sürüm 1'i kabul etti: geçerli kalem sürüm 1'inkidir.
      const farkli = {
        ...KABUL_1, sonSurumNo: 2, eskiSatirlar: [{ ...SATIR_KARTLI, id: 12, miktar: '99.000' }],
        surumler: [{ ...SURUM_1, iskontoOrani: '3.00' }, { ...SURUM_2, fiyatlar: [{ satirId: 12, birimFiyat: '7.0000', iskontoluFiyat: '7.0000', tutar: '693.00', birimFiyati: null }] }],
      } satisfies TeklifAyrintisi;
      const istekler = sunucuKur(FIYATCI, (yontem, yol) => {
        if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, farkli);
        if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, { ...farkli, sonSurumNo: 3, surum: 6, surumler: [...farkli.surumler, { ...SURUM_1, surumNo: 3 }] } satisfies TeklifAyrintisi);
        return undefined;
      });
      ac('/siparisler/teklifler/21');
      await menudenSec('Yeni sürüm ver');
      expect((await screen.findByLabelText<HTMLInputElement>(/^Deneme Mil 20mm birim fiyat/)).value).toBe('10');
      expect(screen.getByLabelText<HTMLInputElement>('İskonto (%)').value).toBe('3');
      expect(screen.getByText('Önceki: 10,00 TRY')).toBeTruthy();
      expect(screen.getByText('Kabulden sonra kalem ve miktar değişmez; yalnız fiyat ve koşullar değişir.')).toBeTruthy();
      fireEvent.change(screen.getByLabelText(/^Deneme Mil 20mm birim fiyat/), { target: { value: '8' } });
      fireEvent.click(screen.getByRole('button', { name: 'Sürüm 3 olarak ver' }));
      await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
      expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/teklifler/21/surum-ver', govde: { surum: 5, fiyatlar: [{ satirId: 11, birimFiyat: '8' }], iskontoOrani: '3' } });
      expect(await screen.findByText(/Kabul edilen sürüm 1 yerinde kalır; müşteri yeni sürümü kabul edince teklifte kaydedin/)).toBeTruthy();
    });

    it('4687: siparişteki teklifte sayfa son sürümden dolar; iskontosu sınırı aşan sürüm "verildi" değil "onay bekliyor" yazar, form açılmaz', async () => {
      sunucuKur(FIYATCI, (yontem, yol) => {
        if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, { ...SIPARISTE, sonSurumNo: 2 });
        if (yontem === 'POST' && yol === '/siparisler/teklifler/21/surum-ver') return json(200, { ...SIPARISTE, sonSurumNo: 3, surum: 7, surumler: [...SIPARISTE.surumler, { ...SURUM_2, surumNo: 3, iskontoOrani: '15.00', onay: ONAY_ISTER }] } satisfies TeklifAyrintisi);
        return undefined;
      });
      ac('/siparisler/teklifler/21/teklif-ver');
      const ver = await screen.findByRole('button', { name: 'Sürüm 3 olarak ver' });
      // Aynı kalemlerle iki sürüm var: sayfa sonuncusunun (sürüm 2) fiyatı ve iskontosuyla dolar.
      expect(screen.getByLabelText<HTMLInputElement>(/^Deneme Mil 20mm birim fiyat/).value).toBe('9');
      expect(screen.getByLabelText<HTMLInputElement>('İskonto (%)').value).toBe('10');
      fireEvent.click(ver);
      expect(await screen.findByText('Sürüm 3 onay bekliyor')).toBeTruthy();
      expect(screen.getByText('Sürüm 3 verildi; onay bekliyor.')).toBeTruthy();
      expect(screen.getByText(/Kabul edilen sürüm 1 ve sipariş yerinde kalır/)).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Teklif formu' })).toBeNull();
    });

    it('iskontosu sınırı aşan yeni sürümün kabulü müdür onayından sonra kaydedilir', async () => {
      for (const [iskontoOnaylayan, acik] of [[null, false], ['Deneme Müdür', true]] as const) {
        const iskontoOnayAni = acik ? '2026-10-20T09:00:00+03:00' : null;
        const t = { ...KABUL_1, surumler: [SURUM_1, { ...SURUM_2, iskontoOrani: '15.00', onay: ONAY_ISTER, iskontoOnaylayan, iskontoOnayAni }] } satisfies TeklifAyrintisi;
        sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, t) : undefined));
        ac('/siparisler/teklifler/21');
        expect((await teklifMenuOgeleri(true)).includes('Sürüm 2 kabulünü kaydet')).toBe(acik);
        cleanup();
      }
    });

    it('4687: reddedilmiş ve arşivdeki teklifte sürüm sayfası nedenini yazar', async () => {
      const arsiv = { an: '2026-11-18T09:00:00+03:00', kisi: 'Deneme Yazar', neden: 'deneme', not: null } satisfies TeklifAyrintisi['arsiv'];
      for (const [t, ileti] of [[{ ...KABUL_1, durum: 'red' }, /^Bu teklife sürüm verilmez/], [{ ...KABUL_1, arsiv }, 'Arşivdeki teklife sürüm verilmez.']] as const) {
        sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, t) : undefined));
        ac('/siparisler/teklifler/21/teklif-ver');
        expect(await screen.findByText(ileti)).toBeTruthy();
        cleanup();
      }
    });

    it('siparişe dönmüş teklifte sürüm düğmesi durur; sipariş eski sürümde uyarısı ve Siparişe uygula yalnız kabul edilen sürüm farklıysa ve onay yetkisi varsa', async () => {
      sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, KABUL_2) : undefined));
      ac('/siparisler/teklifler/21');
      expect(await screen.findByRole('button', { name: 'Siparişe uygula' })).toBeTruthy();
      expect(await teklifMenuOgeleri(true)).toContain('Yeni sürüm ver');
      expect(screen.getByText('Sipariş eski sürümde')).toBeTruthy();
      fireEvent.click(screen.getByRole('tab', { name: /Sürümler/ }));
      expect(await screen.findByText('Siparişte')).toBeTruthy();
    });

    it('elle değiştirilmiş siparişte (sürüm bağı yok) Siparişe uygula açıktır ve nedeni uyarıda yazar', async () => {
      sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, { ...KABUL_2, siparisteSurumNo: null }) : undefined));
      ac('/siparisler/teklifler/21');
      expect(await screen.findByRole('button', { name: 'Siparişe uygula' })).toBeTruthy();
      expect(screen.getByText('Sipariş elle değiştirilmiş')).toBeTruthy();
      expect(screen.queryByText('Sipariş eski sürümde')).toBeNull();
    });

    it('onay yetkisi olmayan yazarda ve sipariş zaten kabul edilen sürümdeyken Siparişe uygula çizilmez', async () => {
      sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, KABUL_2) : undefined));
      ac('/siparisler/teklifler/21');
      expect(await teklifMenuOgeleri(true)).toContain('Yeni sürüm ver');
      expect(screen.queryByRole('button', { name: 'Siparişe uygula' })).toBeNull();
      cleanup();
      sunucuKur(YONETICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, { ...KABUL_2, siparisteSurumNo: 2 }) : undefined));
      ac('/siparisler/teklifler/21');
      expect(await teklifMenuOgeleri(true)).toContain('Yeni sürüm ver');
      expect(screen.queryByRole('button', { name: 'Siparişe uygula' })).toBeNull();
    });

    it('Siparişe uygula: fark ve gerekçe görünür, gerekçesiz gönderilmez; gövde teklif ve sipariş sürümüyle gider', async () => {
      const donus = { teklif: { ...KABUL_2, siparisteSurumNo: 2, surum: 8 }, siparisId: 6 } satisfies SiparisDonusumCevabi;
      const istekler = sunucuKur(YONETICI, (yontem, yol) => {
        if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, KABUL_2);
        if (yontem === 'GET' && yol === '/siparisler/6') return json(200, AYRINTI_ONAYLI);
        if (yontem === 'POST' && yol === '/siparisler/teklifler/21/siparise-uygula') return json(200, donus);
        return undefined;
      });
      ac('/siparisler/teklifler/21');
      fireEvent.click(await screen.findByRole('button', { name: 'Siparişe uygula' }));
      const pencere = await screen.findByRole('dialog', { name: 'Siparişe uygula · sürüm 2' });
      expect(await within(pencere).findByText(/Para değişir/)).toBeTruthy();
      expect(within(pencere).getByText(/1\.250,00 TRY → 324,00 TRY/)).toBeTruthy();
      expect(within(pencere).getByText('30 gün vadeli → 45 gün')).toBeTruthy();
      const gonder = within(pencere).getByRole('button', { name: 'Siparişe uygula' });
      expect((gonder as HTMLButtonElement).disabled).toBe(true);
      fireEvent.change(within(pencere).getByLabelText(/^Gerekçe/), { target: { value: 'Müşteri yeni fiyatı kabul etti' } });
      expect((gonder as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(gonder);
      await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
      expect(yazmalar(istekler)[0]).toMatchObject({
        yol: '/siparisler/teklifler/21/siparise-uygula', govde: { surum: 7, siparisSurum: 3, surumNo: 2, gerekce: 'Müşteri yeni fiyatı kabul etti' },
      });
      expect(Object.keys(yazmalar(istekler)[0]?.baslik ?? {}).map((k) => k.toLowerCase())).toContain(ISTEK_KIMLIGI_BASLIGI.toLowerCase());
    });
  });
});

describe('Sipariş formu ve özeti (3903 E, 5502)', () => {
  it('bölümler sırayla, kalem satır içinde tutarıyla; özet tutarı, KDV\'yi ve yazılanları gösterir', async () => {
    sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/5' ? json(200, AYRINTI_TASLAK) : undefined));
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    const kutu = screen.getByRole('complementary', { name: 'Özet' });
    const ozet = within(kutu);
    expect(await ozet.findByText('1.500,00 TRY')).toBeTruthy();
    expect(ozet.getByText('250,00 TRY')).toBeTruthy();
    expect(kutu.querySelectorAll('[data-durum="eksik"]')).toHaveLength(0);
    expect(ozet.getByRole('button', { name: 'Kaydet' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Sipariş bölümleri' })).toBeNull();
    expect(screen.queryByRole('button', { name: /ayrıntısını (aç|kapat)/ })).toBeNull();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Sipariş bilgileri', 'Kalemler']);
    expect(screen.getByText('Sözleşme ve ödeme').closest('details')?.open).toBe(true);
    const kalem = within(screen.getByRole('listitem', { name: 'Kalem 1' }));
    expect(kalem.getByLabelText('Kalem 1 tutar').textContent).toBe('1.250,00');
    expect(kalem.getByLabelText(/^Kalem 1 miktar/)).toBeTruthy();
    expect(kalem.getByLabelText(/^Kalem 1 karşılama/)).toBeTruthy();
  });

  it('yeni siparişte eksikler özette ve düğmede yazar, satıra basınca alana gidilir; PDF indir formdaki değerlerle taslak PDF ister', async () => {
    pdf.indir.mockClear();
    const istekler = sunucuKur(FIYATCI);
    ac('/siparisler/yeni');
    await oturumCozuldu(istekler);
    const kutu = screen.getByRole('complementary', { name: 'Özet' });
    expect([...kutu.querySelectorAll('[data-durum="eksik"] span')].map((x) => x.textContent)).toEqual(['Müşteri', 'Termin', 'Kalemler']);
    expect(within(kutu).getByRole('button', { name: 'Taslak aç (3 eksik)' })).toBeTruthy();
    const alanlar = [['Müşteri', /^Müşteri( \*)?$/], ['Termin', /^Termin( \*)?$/], ['Kalemler', /^Kalem 1 malzeme kodu/]] as const;
    for (const [satir, alan] of alanlar) {
      fireEvent.click(within(kutu).getByText(satir));
      expect(document.activeElement, satir).toBe(screen.getByLabelText(alan));
    }
    expect(screen.queryByRole('button', { name: 'Yazdır / PDF' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'PDF indir' }));
    await waitFor(() => { expect(pdf.indir).toHaveBeenCalledTimes(1); });
    expect(pdf.indir.mock.calls[0]![0]).toMatchObject({ no: null, firma: null, fiyatGorur: true, kalemler: [{ ad: 'Kart seçilmedi' }] });
  });

  it('özette yazmayan alan hatalıysa düğmede sayılır, satırı o alana götürür', async () => {
    const istekler = sunucuKur(FIYATCI);
    ac('/siparisler/yeni');
    await oturumCozuldu(istekler);
    const kutu = within(screen.getByRole('complementary', { name: 'Özet' }));
    const alanlar = [['Sipariş tarihi', /^Sipariş tarihi/, ''], ['Ödeme vadesi', /^Ödeme vadesi/, 'abc'], ['Gecikme cezası', /^Gecikme cezası/, '1.234'], ['Ceza tavanı', /^Ceza tavanı/, '1.234']] as const;
    for (const [i, [satir, alan, value]] of alanlar.entries()) {
      expect(kutu.queryByText(satir)).toBeNull();
      fireEvent.change(screen.getByLabelText(alan), { target: { value } });
      expect(kutu.getByRole('button', { name: `Taslak aç (${String(4 + i)} eksik)` })).toBeTruthy();
      fireEvent.click(kutu.getByText(satir));
      expect(document.activeElement, satir).toBe(screen.getByLabelText(alan));
    }
  });

  it('telefonda "Sözleşme ve ödeme" kapalı başlar, özeti yazılanı söyler; özet satırı bölümü açar', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const istekler = sunucuKur(FIYATCI);
    ac('/siparisler/yeni');
    await oturumCozuldu(istekler);
    const bolum = screen.getByText('Sözleşme ve ödeme').closest('details')!;
    expect(bolum.open).toBe(false);
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Özet' })).getByText('Ödeme'));
    expect(bolum.open).toBe(true);
    expect(bolum.contains(document.activeElement)).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Gecikme cezası/), { target: { value: '0,5' } });
    fireEvent.change(screen.getByLabelText(/^Ödeme vadesi/), { target: { value: '60' } });
    expect(bolum.querySelector('summary')!.textContent).toContain('ceza günde %0,5 · vade 60 gün');
  });

  it('fiyat yetkisi olmayan özette tutar görmez', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/yeni');
    await oturumCozuldu(istekler);
    const ozet = within(screen.getByRole('complementary', { name: 'Özet' }));
    expect(ozet.queryByText('Genel toplam')).toBeNull();
    expect(ozet.queryByText(/TRY|fiyatsız|KDV/)).toBeNull();
    pdf.indir.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'PDF indir' }));
    await waitFor(() => { expect(pdf.indir).toHaveBeenCalledTimes(1); });
    expect(pdf.indir.mock.calls[0]![0].fiyatGorur).toBe(false);
  });
});

describe('Satış listeleri veri ızgarası (3903-2)', () => {
  afterEach(() => { tabloTercihleriniSifirla(); });

  it('sipariş listesi ızgaradır: sütun menüsü ve genişlik tutamağı var; başlık menüsündeki süzgeç yüklü sayfada süzer; sayfa boyu isteğe gider', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    expect(screen.getByRole('button', { name: 'Firma sütunu' })).toBeTruthy();
    expect(screen.getByRole('separator', { name: 'Firma sütun genişliği' })).toBeTruthy();
    // 5045: sütun süzgeçleri yüklü sayfada süzer; üstteki kutu sunucuda bütün kayıtlarda arar (sayfa notu yok).
    await sutunAra('Durum', 'onaylı');
    await waitFor(() => expect(screen.queryByText('SS-2026-0005')).toBeNull());
    expect(screen.getByText('SS-2026-0006')).toBeTruthy();
    expect(screen.getByText(/bu sayfadaki 2 satırda süzer: 1 satır uyuyor/)).toBeTruthy();
    await sutunAra('Durum', 'yok-boyle');
    expect(await screen.findByText('Sütun süzgecine uyan sipariş yok.')).toBeTruthy();
    await sutunAra('Durum', '');
    await ustteAra('Siparişlerde', 'yok-boyle');
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/siparisler/birlesik?') && i.yol.includes('ara=yok-boyle'))).toBe(true));
    expect(screen.queryByText(/bu sayfadaki/)).toBeNull();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Sayfa boyu' }), { target: { value: '100' } });
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/siparisler/birlesik?') && i.yol.includes('sayfaBoyu=100'))).toBe(true));
  });

  it('kayıtlı görünüm aramayı, durumu ve sayfa boyunu saklar; Varsayılan temizler, kayıtlı görünüm geri kurar', async () => {
    const istekler = sunucuKur(OKUYUCU);
    sahteHesap().kur(fetch);
    ac('/siparisler/teklifler');
    await screen.findByText('Deneme braket ihtiyacı');
    fireEvent.click(screen.getByRole('tab', { name: 'Müşteride' }));
    await ustteAra('Tekliflerde', 'braket');
    await waitFor(() => expect(istekler.some((i) => i.yol.includes('ara=braket') && i.yol.includes('durum=verildi'))).toBe(true));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Sayfa boyu' }), { target: { value: '100' } });
    // Şerit kayıtlı görünüm yokken kapalıdır; "Tablo seçenekleri" menüsünün ilk öğesi açar (4424).
    expect(screen.queryByRole('group', { name: 'Teklifler: kayıtlı görünümler' })).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: 'Görünümü kaydet' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Teklifler: kayıtlı görünümler' })).getByRole('button', { name: /Görünümü kaydet/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'Verilen braketler' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await screen.findByRole('button', { name: 'Verilen braketler' });
    fireEvent.click(await screen.findByRole('button', { name: 'Varsayılan' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/siparisler/teklifler/birlesik?')).at(-1)!.yol).not.toContain('ara='));
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Tekliflerde ara' }).value).toBe('');
    expect(screen.getByRole('tab', { name: 'Tümü' }).getAttribute('aria-selected')).toBe('true');
    // Sayfa boyu seçimi sayfalamadadır ve sunucunun döndürdüğü boyu gösterir; saklanan boy istekten okunur.
    expect(istekler.filter((i) => i.yol.startsWith('/siparisler/teklifler/birlesik?')).at(-1)!.yol).not.toContain('sayfaBoyu=100');
    fireEvent.click(screen.getByRole('button', { name: 'Verilen braketler' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/siparisler/teklifler/birlesik?')).at(-1)!.yol).toContain('ara=braket'));
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Tekliflerde ara' }).value).toBe('braket');
    expect(screen.getByRole('tab', { name: 'Müşteride' }).getAttribute('aria-selected')).toBe('true');
    expect(istekler.filter((i) => i.yol.startsWith('/siparisler/teklifler/birlesik?')).at(-1)!.yol).toContain('sayfaBoyu=100');
  });
});

describe('4424 ve 5045 liste araç satırı ve arama', () => {
  afterEach(() => { tabloTercihleriniSifirla(); });

  it('okuyucu: arama kutusu, sekmeler ve Tablo seçenekleri aynı araç satırında; Yeni sipariş yok', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    await oturumCozuldu(istekler);
    const sekmeler = screen.getByRole('tablist');
    const secenekler = screen.getByRole('group', { name: 'Tablo seçenekleri' });
    expect(sekmeler.closest('.tc-tablo-arac')).not.toBeNull();
    expect(sekmeler.closest('.tc-tablo-arac')).toBe(secenekler.closest('.tc-tablo-arac'));
    expect(screen.getByRole('searchbox', { name: 'Siparişlerde ara' }).closest('.tc-tablo-arac')).toBe(sekmeler.closest('.tc-tablo-arac'));
    expect(screen.queryByRole('button', { name: 'Yeni sipariş' })).toBeNull();
  });

  it('Görünümü kaydet menüdedir; basınca şerit açılır ve menüdeki öğe kalkar', async () => {
    sunucuKur(OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    const menu = () => within(screen.getByRole('group', { name: 'Tablo seçenekleri' }));
    fireEvent.click(await menu().findByRole('button', { name: 'Görünümü kaydet' }));
    expect(screen.getByRole('group', { name: 'Satış siparişleri: kayıtlı görünümler' })).toBeTruthy();
    expect(menu().queryByRole('button', { name: 'Görünümü kaydet' })).toBeNull();
  });

  it('yazarken tek istek: art arda yazılan harfler bir kez aranır', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    const kutu = screen.getByRole('searchbox', { name: 'Siparişlerde ara' });
    for (const v of ['s', 'ss', 'ss-2']) fireEvent.change(kutu, { target: { value: v } });
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/siparisler/birlesik?') && i.yol.includes('ara=ss-2'))).toBe(true));
    const aramalar = istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?') && i.yol.includes('ara='));
    expect(aramalar.map((i) => new URLSearchParams(i.yol.split('?')[1]).get('ara'))).toEqual(['ss-2']);
  });

  it('firma temizlenince firmaId istekten kalkar', async () => {
    // 4470: açık öneri listesinde Escape önce listeyi kapatır; süzgeç penceresi ikinci Escape ile kapanır.
    const kapatFirma = () => {
      fireEvent.keyDown(screen.getByRole('combobox', { name: /^Firma/ }), { key: 'Escape' });
      const kalan = screen.queryByRole('combobox', { name: /^Firma/ });
      if (kalan) fireEvent.keyDown(kalan, { key: 'Escape' });
    };
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    fireEvent.click(screen.getByRole('button', { name: 'Firma sütunu' }));
    const kutu = screen.getByRole('combobox', { name: /^Firma/ });
    fireEvent.focus(kutu);
    fireEvent.change(kutu, { target: { value: 'Deneme' } });
    fireEvent.click(await screen.findByRole('option', { name: /Deneme Musteri A/ }));
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?')).at(-1)!.yol).toContain('firmaId=7'));
    fireEvent.change(screen.getByRole('combobox', { name: /^Firma/ }), { target: { value: '' } });
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?')).at(-1)!.yol).not.toContain('firmaId='));
    kapatFirma();

    // Süzgeç çipinden kaldırma ve "Tümünü temizle" de firmayı sunucu isteğinden çıkarır.
    const firmaSec = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Firma sütunu' }));
      const k = screen.getByRole('combobox', { name: /^Firma/ });
      fireEvent.focus(k);
      fireEvent.change(k, { target: { value: 'Deneme' } });
      fireEvent.click(await screen.findByRole('option', { name: /Deneme Musteri A/ }));
      await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?')).at(-1)!.yol).toContain('firmaId=7'));
      kapatFirma();
    };
    await firmaSec();
    fireEvent.click(await screen.findByRole('button', { name: /^Firma süzgecini kaldır/ }));
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?')).at(-1)!.yol).not.toContain('firmaId='));
    await firmaSec();
    await sutunAra('Durum', 'taslak');
    fireEvent.click(await screen.findByRole('button', { name: 'Tümünü temizle' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?')).at(-1)!.yol).not.toContain('firmaId='));
  });

  it('üçüncü sayfadayken arama, firma ve sayfa boyu birinci sayfaya döner', async () => {
    const istekler = sunucuKur(OKUYUCU, (yontem, yol) => {
      if (yontem !== 'GET' || !yol.startsWith('/siparisler/birlesik?')) return undefined;
      const p = new URLSearchParams(yol.split('?')[1]);
      return json(200, { ...SIPARIS_LISTESI, toplam: 150, sayfa: Number(p.get('sayfa') ?? '1'), sayfaBoyu: Number(p.get('sayfaBoyu') ?? '50') } satisfies BirlesikSiparisCevabi);
    });
    const sonIstek = () => new URLSearchParams(istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?')).at(-1)!.yol.split('?')[1]);
    const ucuncuye = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Son sayfa' }));
      await waitFor(() => expect(sonIstek().get('sayfa')).toBe('3'));
    };
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');

    await ucuncuye();
    await ustteAra('Siparişlerde', 'ss');
    await waitFor(() => expect(sonIstek().get('ara')).toBe('ss'));
    expect(sonIstek().get('sayfa') ?? '1').toBe('1');
    await ustteAra('Siparişlerde', '');
    await waitFor(() => expect(sonIstek().get('ara')).toBeNull());

    await ucuncuye();
    fireEvent.click(screen.getByRole('button', { name: 'Firma sütunu' }));
    const kutu = screen.getByRole('combobox', { name: /^Firma/ });
    fireEvent.focus(kutu);
    fireEvent.change(kutu, { target: { value: 'Deneme' } });
    fireEvent.click(await screen.findByRole('option', { name: /Deneme Musteri A/ }));
    await waitFor(() => expect(sonIstek().get('firmaId')).toBe('7'));
    expect(sonIstek().get('sayfa') ?? '1').toBe('1');
    fireEvent.change(screen.getByRole('combobox', { name: /^Firma/ }), { target: { value: '' } });
    await waitFor(() => expect(sonIstek().get('firmaId')).toBeNull());

    await ucuncuye();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Sayfa boyu' }), { target: { value: '100' } });
    await waitFor(() => expect(sonIstek().get('sayfaBoyu')).toBe('100'));
    expect(sonIstek().get('sayfa') ?? '1').toBe('1');
  });
});

describe('4423-D5 satış tablolarında PDF sütunu', () => {
  it('sipariş satırının PDF düğmesi kayıttan basar (formdaki kâğıtla aynı veri), listede kalır', async () => {
    pdf.indir.mockClear();
    const istekler = sunucuKur(FIYAT_OKUYUCU);
    ac('/siparisler');
    await screen.findByText('SS-2026-0005');
    expect(screen.getByRole('columnheader', { name: 'PDF' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'SS-2026-0005 sipariş PDF' }));
    await waitFor(() => { expect(pdf.indir).toHaveBeenCalledTimes(1); });
    expect(istekler.some((i) => i.yol === '/siparisler/5')).toBe(true);
    expect(pdf.indir.mock.calls[0]![0]).toMatchObject({
      no: 'SS-2026-0005', firma: 'Deneme Musteri A', musteriSiparisNo: 'DM-100', siparisTarihi: '2026-10-01', termin: '2026-10-30', odemeKosulu: '30 gün vadeli', fiyatGorur: true,
      kalemler: [{ kod: 'DNM-001', ad: 'Deneme Braket', birim: 'adet', termin: null }],
      ozet: { kalemSayisi: 1, fiyatsiz: 0, araToplam: '1250.00', genelToplam: '1500.00' },
    });
    expect(screen.getByRole('table', { name: 'Satış siparişleri' })).toBeTruthy();
    expect(screen.getByText('SS-2026-0006')).toBeTruthy();
  });

  it('fiyatı görmeyen sipariş PDF\'ini tutarsız alır', async () => {
    pdf.indir.mockClear();
    sunucuKur(OKUYUCU);
    ac('/siparisler');
    fireEvent.click(await screen.findByRole('button', { name: 'SS-2026-0005 sipariş PDF' }));
    await waitFor(() => { expect(pdf.indir).toHaveBeenCalledTimes(1); });
    expect(pdf.indir.mock.calls[0]![0].fiyatGorur).toBe(false);
  });

  it('teklif satırının PDF düğmesi teklif formu penceresini açar; fiyatı görmeyende sütun yok', async () => {
    sunucuKur(FIYAT_OKUYUCU);
    ac('/siparisler/teklifler');
    await screen.findByText('Deneme braket ihtiyacı');
    fireEvent.click(screen.getByRole('button', { name: `${TEKLIF.no} teklif formu PDF` }));
    expect(await screen.findByRole('dialog', { name: new RegExp(`^Teklif formu · ${TEKLIF.no} · Sürüm 1`) })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Teklifler' })).toBeTruthy();
    cleanup();

    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler/teklifler');
    await screen.findByText('Deneme braket ihtiyacı');
    await oturumCozuldu(istekler);
    expect(screen.queryByRole('columnheader', { name: 'PDF' })).toBeNull();
  });

  it('kabul edilmiş teklifte PDF kabul edilen sürümün formunu açar (son sürüm değil)', async () => {
    const kabullu = { ...TEKLIF_VERILDI, durum: 'kabul', kabulSurumu: 1, sonSurumNo: 2, surumler: [SURUM_1, { ...SURUM_1, surumNo: 2 }] } satisfies TeklifAyrintisi;
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, kabullu) : undefined));
    ac('/siparisler/teklifler');
    fireEvent.click(await screen.findByRole('button', { name: `${TEKLIF.no} teklif formu PDF` }));
    expect(await screen.findByRole('dialog', { name: new RegExp(`^Teklif formu · ${TEKLIF.no} · Sürüm 1`) })).toBeTruthy();
    cleanup();
    const kabulsuz = { ...kabullu, durum: 'verildi', kabulSurumu: null } satisfies TeklifAyrintisi;
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/teklifler/21' ? json(200, kabulsuz) : undefined));
    ac('/siparisler/teklifler');
    fireEvent.click(await screen.findByRole('button', { name: `${TEKLIF.no} teklif formu PDF` }));
    expect(await screen.findByRole('dialog', { name: new RegExp(`^Teklif formu · ${TEKLIF.no} · Sürüm 2`) })).toBeTruthy();
  });

  it('kayıttan kâğıt: kalem termini siparişinkiyle aynıysa yazılmaz, ayrıysa ya da takvimliyse yazılır; sipariş birimi korunur', () => {
    const kagit = kayittanKagit({
      ...AYRINTI_TASLAK,
      satirlar: [
        { ...SATIR, id: 1, termin: AYRINTI_TASLAK.termin },
        { ...SATIR, id: 2, termin: '2026-11-15' },
        { ...SATIR, id: 3, termin: null, teslimTakvimi: [{ id: 1, sira: 1, adet: '40', termin: '2026-11-20' }, { id: 2, sira: 2, adet: '60', termin: '2026-12-05' }] },
        { ...SATIR, id: 4, siparisBirimi: { id: 9, ad: 'kutu', katsayi: '10', miktar: '10', birimFiyat: '125.0000' } },
      ],
    }, true);
    expect(kagit.kalemler.map((k) => k.termin)).toEqual([null, '2026-11-15', '2026-12-05', null]);
    expect(kagit.kalemler[3]).toMatchObject({ miktar: '10', birim: 'kutu' });
    expect(kagit.kalemler[3]!.birimFiyat).not.toBe('');
  });

  it('sürümü olmayan teklifte PDF düğmesi yok', async () => {
    sunucuKur(FIYAT_OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol.startsWith('/siparisler/teklifler/birlesik?')
      ? json(200, { ...TEKLIF_LISTESI, satirlar: [{ ...TEKLIF, sonSurumNo: null, kaynak: 'core', eksik: null }] } satisfies BirlesikTeklifCevabi)
      : undefined));
    ac('/siparisler/teklifler');
    await screen.findByText('Deneme braket ihtiyacı');
    expect(screen.queryByRole('button', { name: `${TEKLIF.no} teklif formu PDF` })).toBeNull();
  });
});

describe('4423 D3 sipariş formu düzeni', () => {
  it('Sözleşme ve ödeme: ceza, tavan, vade, ödeme çeşidi ve yöntemi tek eşit ızgarada; açıklama ayrı', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler/yeni');
    const bolum = (await screen.findByText('Sözleşme ve ödeme')).closest('details')!;
    const izgara = within(bolum).getByLabelText(/^Gecikme cezası/).closest('.tc-fizgara-esit');
    expect(izgara).not.toBeNull();
    for (const ad of [/^Ceza tavanı/, /^Ödeme vadesi/, /^Ödeme çeşidi/, /^Ödeme yöntemi/]) expect(within(bolum).getByLabelText(ad).closest('.tc-fizgara-esit')).toBe(izgara);
    expect(within(bolum).getByLabelText(/^Açıklama/).closest('.tc-fizgara-esit')).toBeNull();
  });

  it('fiyat görmeyen: kalem tablosunda Birim fiyat ve Tutar sütunu yok; ticari şartlar kilit notuyla aynı satırda', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/yeni');
    const kalemler = await screen.findByRole('group', { name: 'Kalem' });
    expect(within(kalemler).queryByText('Birim fiyat')).toBeNull();
    expect(within(kalemler).queryByText('Tutar')).toBeNull();
    expect(screen.queryByLabelText(/^Kalem 1 birim fiyat/)).toBeNull();
    expect(screen.queryByLabelText('Kalem 1 tutar')).toBeNull();
    const izgara = screen.getByRole('group', { name: 'Ticari şartlar' }).closest('.tc-fizgara-esit');
    expect(izgara).not.toBeNull();
    expect(screen.getByLabelText(/^Ödeme çeşidi/).closest('.tc-fizgara-esit')).toBe(izgara);
  });

  it('boş miktar hücrede hata verir, odak o hücreye gider; istek gitmez', async () => {
    const istekler = sunucuKur(FIYATCI);
    ac('/siparisler/yeni');
    await musteriSec();
    fireEvent.change(screen.getByLabelText('Termin süresi (gün)'), { target: { value: '45' } });
    await kartSec();
    fireEvent.click(screen.getByRole('button', { name: /^Taslak aç/ }));
    expect(await screen.findByText('Miktar zorunlu.')).toBeTruthy();
    const miktar = screen.getByLabelText(/^Kalem 1 miktar/);
    await waitFor(() => { expect(document.activeElement).toBe(miktar); });
    expect(miktar.closest('li')?.getAttribute('aria-label')).toBe('Kalem 1');
    expect(yazmalar(istekler)).toHaveLength(0);
  });
});

describe('4423 D4 teklif formu düzeni', () => {
  it('yeni teklif: başlık alanları tek hizalı ızgarada; kalemler ortak kalem tablosunda, satış birimi sütunu yalnız uyan birim varken', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler/teklifler?yeni=1');
    const konu = await screen.findByLabelText(/^Konu/);
    const izgara = konu.closest('.tc-fizgara');
    expect(izgara).not.toBeNull();
    for (const ad of [/^İstenen teslim tarihi/, /^Para birimi/, /^Açıklama/]) expect(screen.getByLabelText(ad).closest('.tc-fizgara')).toBe(izgara);
    const kalemler = screen.getByRole('group', { name: 'Kalem' });
    for (const b of ['Malzeme kodu', 'Ad ya da tanım', 'Açıklama', 'Miktar', 'Birim', 'Yerlilik (%)']) expect(within(kalemler).getAllByText(b)).toHaveLength(1);
    expect(within(kalemler).queryByText('Satış birimi')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Kalem 1 açıklama' })).toBeTruthy();
  });
});

// 4612 a (D3b): siparişin projesi formda seçilir, kalem ayrı projeye alınır; ayrıntıda proje bağlantısı ve ayrı kalem projesi görünür.
describe('4612 a: siparişte proje', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  const P1 = { id: 31, kod: '26-ORN-001', ad: 'ORN set siparisi' };
  const P2 = { id: 32, kod: '26-ORN-002', ad: 'ORN ayri is' };
  const PROJELI = {
    ...AYRINTI_TASLAK, proje: P1,
    satirlar: [{ ...SATIR, proje: P1 }, { ...SATIR, id: 51, sira: 2, proje: P2 }],
  } satisfies SiparisAyrintisi;
  // Siparişin projesi listede, kalem projesi listede değil (kayıtlı seçim yine görünür).
  const SECENEKLER = { projeler: [P1, { id: 33, kod: '26-ORN-003', ad: 'ORN diger is' }] } satisfies TeklifProjeSecenekleriCevabi;
  const kur = (ayrinti: SiparisAyrintisi = PROJELI) => sunucuKur(FIYATCI, (yontem, yol) => {
    if (yontem === 'GET' && yol === '/siparisler/5') return json(200, ayrinti);
    if (yontem === 'GET' && yol === '/siparisler/teklifler/proje-secenekleri?firmaId=7') return json(200, SECENEKLER);
    return yontem === 'POST' && yol === '/siparisler/5/guncelle' ? json(200, ayrinti) : undefined;
  });

  it('düzenlemede kayıtlı projeler seçili açılır; kalem ayrı yeni projeye alınır, ad gövdeyle gider', async () => {
    const istekler = kur();
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    const proje = screen.getByRole('combobox', { name: /^Proje(?! adı)/ }) as HTMLSelectElement;
    await waitFor(() => expect(proje.value).toBe('31'));
    const kalem2 = screen.getByLabelText(/^Kalem 2 proje/) as HTMLSelectElement;
    expect(kalem2.value).toBe('32');
    expect(within(kalem2).getAllByRole('option').map((o) => o.textContent)).toEqual(['Aynı', 'Ayrı yeni proje', '26-ORN-001 · ORN set siparisi', '26-ORN-003 · ORN diger is', '26-ORN-002 · ORN ayri is']);
    fireEvent.change(screen.getByLabelText(/^Kalem 1 proje/), { target: { value: 'yeni' } });
    fireEvent.change(screen.getByLabelText(/^Proje adı/), { target: { value: 'ORN yeni ad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const govde = yazmalar(istekler)[0]?.govde as { projeId?: number; projeAdi?: string; satirlar: Record<string, unknown>[] };
    expect([govde.projeId, govde.projeAdi]).toEqual([31, 'ORN yeni ad']);
    expect(govde.satirlar[0]).toMatchObject({ ayriProje: true });
    expect(govde.satirlar[0]).not.toHaveProperty('projeId');
    expect(govde.satirlar[1]).toMatchObject({ projeId: 32 });
  });

  it('emre bağlı kalemin projesi seçilemez; seçilmeyen kalem projesi gövdede gitmez', async () => {
    const istekler = kur({ ...PROJELI, satirlar: [{ ...SATIR, proje: P1, emreBagli: true }] });
    ac('/siparisler/5/duzenle');
    await screen.findByText('Düzenle: SS-2026-0005');
    const kalem = screen.getByLabelText(/^Kalem 1 proje/) as HTMLSelectElement;
    expect(kalem.disabled).toBe(true);
    expect(screen.getByText('Üretim emrine bağlı; proje değişmez.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const govde = yazmalar(istekler)[0]?.govde as { satirlar: Record<string, unknown>[] };
    expect(govde.satirlar[0]).not.toHaveProperty('projeId');
    expect(govde.satirlar[0]).not.toHaveProperty('ayriProje');
  });

  it('Test D3 bulgu 6: onaylı siparişin yeni sürümünde proje salt okunur; gövdede proje alanları gitmez', async () => {
    const onayli = { ...AYRINTI_ONAYLI, proje: P1, satirlar: AYRINTI_ONAYLI.satirlar.map((k) => ({ ...k, proje: P2 })) } satisfies SiparisAyrintisi;
    const istekler = sunucuKur(YONETICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/5') return json(200, onayli);
      if (yontem === 'GET' && yol.startsWith('/siparisler/teklifler/proje-secenekleri')) return json(200, SECENEKLER);
      return yontem === 'POST' && yol === '/siparisler/5/yeni-surum' ? json(200, { ...onayli, surum: 4 } satisfies SiparisAyrintisi) : undefined;
    });
    ac('/siparisler/6');
    await menudenSec('Düzenle (yeni sürüm)');
    expect(await screen.findByRole('heading', { name: 'Yeni sürüm: SS-2026-0005' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: /^Proje(?! adı)/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Neden değişti/), { target: { value: 'Deneme fiyat farki' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yeni sürümü kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const govde = yazmalar(istekler)[0]?.govde as Record<string, unknown> & { satirlar: Record<string, unknown>[] };
    expect(govde).not.toHaveProperty('projeId');
    expect(govde).not.toHaveProperty('projeAdi');
    for (const k of govde.satirlar) {
      expect(k).not.toHaveProperty('projeId');
      expect(k).not.toHaveProperty('ayriProje');
    }
  });

  it('ayrıntıda proje bağlantısı ve ayrı kalemin projesi görünür; hepsi aynı projedeyse Proje sütunu yok', async () => {
    kur();
    ac('/siparisler/5');
    const baglanti = await screen.findByRole('link', { name: '26-ORN-001 · ORN set siparisi' });
    expect(baglanti.getAttribute('href')).toBe('/projeler/31');
    expect(screen.getByRole('columnheader', { name: 'Proje' })).toBeTruthy();
    expect(screen.getByText('26-ORN-002')).toBeTruthy();
    cleanup();
    kur({ ...PROJELI, satirlar: [{ ...SATIR, proje: P1 }] });
    ac('/siparisler/5');
    await screen.findByRole('link', { name: '26-ORN-001 · ORN set siparisi' });
    expect(screen.queryByRole('columnheader', { name: 'Proje' })).toBeNull();
  });
});
