import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { TeklifAyrintiCevabi, TeklifFormuCevabi, TeklifFormuVerisiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { TeklifFormuAyari } from './TeklifFormuAyari.tsx';
import { TeklifFormuKagidi, type FormVerisi } from './TeklifFormuKagidi.tsx';
import { TeklifFormuPenceresi } from './TeklifFormuPenceresi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { FORM_SOZLERI, alanlariDoldur, formSayisi, formTarihi, hitap, kdvOraniOku } from './teklif-formu.ts';

vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

const KURUM = { unvan: 'Deneme Kurum A.Ş.', adres: 'Deneme adres', telefon: '0000', eposta: 'deneme@ornek.invalid', vergi: 'Deneme VD 1' };
const ICERIK = {
  baslik: 'TEKLİF FORMU', giris: 'Sayın {YETKILI},\n{TEKLIF_NO} teklifimiz {GECERLILIK} tarihine kadar geçerlidir.',
  sartlar: ['Deneme şart 1', 'Deneme şart 2'], imza1: 'Hazırlayan', imza2: 'Müşteri onayı', alt: '',
};
const AYAR = {
  kurum: KURUM, kurumSurum: 1,
  sablonlar: [
    { id: 1, ad: 'Standart teklif', dil: 'tr', varsayilan: true, icerik: ICERIK, surum: 1 },
    { id: 2, ad: 'Quotation (English)', dil: 'en', varsayilan: false, icerik: { ...ICERIK, baslik: 'QUOTATION', giris: '', sartlar: [], imza1: '', imza2: '' }, surum: 1 },
  ],
} satisfies TeklifFormuCevabi;
const FORM_VERISI = {
  musteri: { ad: 'Deneme Musteri A', adres: 'Deneme Mah.\nDeneme İl', vergiDairesi: 'Deneme VD', vergiNo: '2' },
  araToplam: '400.00', iskontoTutari: '40.00', kdvHaric: '360.00', kdvOrani: '20', kdvTutari: '72.00', genelToplam: '432.00', metin: null,
} satisfies TeklifFormuVerisiCevabi;
const SURUM = {
  surumNo: 1, iskontoOrani: '10.00', teslimGun: 14, terminTarihi: null, odemeKosulu: '30 gün', gecerlilik: '2026-11-01', aciklama: null, olusturma: '2026-10-02T09:00:00+03:00',
  fiyatlar: [{ satirId: 11, birimFiyat: '10.0000', iskontoluFiyat: '9.0000', tutar: '360.00', birimFiyati: null }], toplam: '360.00', iskontoOnaylayan: null, iskontoOnayAni: null,
  kdvOrani: null, kdvTutari: null, genelToplam: null,
};
const TEKLIF = {
  id: 21, no: 'TK-2026-0021', durum: 'verildi', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, baslik: 'Deneme braket ihtiyacı', paraBirimi: 'TRY',
  istenenTarih: null, aciklama: null, not: null, kabulSurumu: null, siparisId: null, siparisteSurumNo: null, sonSurumNo: 1, olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, surum: 4, olusturanId: 3, arsiv: null, rfqId: null, rfqNo: null,
  satirlar: [{ id: 11, sira: 1, malzemeNo: 31, malzemeKodu: 'DNM-001', malzemeAdi: 'Deneme Mil', aciklamalar: [], tanim: 'Deneme Mil 20mm', birim: 'adet', miktar: '40.000', yerlilikOrani: '62.50', siparisBirimi: null }],
  surumler: [SURUM], kdvSecenekleri: { oranlar: ['0.00', '1.00', '10.00', '20.00'], genel: '20.00' },
} satisfies TeklifAyrintiCevabi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown }

function sunucuKur(kullanici: Kullanici, ozel: (yontem: string, yol: string, govde: unknown) => Response | undefined = () => undefined) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    const oz = ozel(yontem, yol, govde);
    if (oz) return oz;
    if (yol === '/kurum-logosu') return json(200, { logo: null });
    if (yol === '/siparisler/teklif-formu') return json(200, AYAR);
    if (yol.startsWith('/siparisler/teklifler/21/form?')) return json(200, FORM_VERISI);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}

function sar(dugum: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici>{dugum}</BildirimSaglayici></QueryClientProvider>);
}

const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yonetici', islemler: ['ayarlar.yaz', 'siparisler.fiyat-oku'] };

beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.querySelectorAll('.tc-tf-baski').forEach((d) => d.remove()); });

describe('Teklif formu biçimleri', () => {
  it('sayı dile göre ayrılır; yuvarlama yapılmaz, fiyatta sondaki sıfırlar atılır', () => {
    expect(formSayisi('1250.5', 'tr')).toBe('1.250,50');
    expect(formSayisi('1250.5', 'en')).toBe('1,250.50');
    expect(formSayisi('176.2250', 'tr', 'fiyat')).toBe('176,225');
    expect(formSayisi('420.0000', 'tr', 'fiyat')).toBe('420,00');
    expect(formSayisi('40.000', 'tr', 'miktar')).toBe('40');
    expect(formSayisi('-2583.00', 'tr')).toBe('-2.583,00');
    expect(formSayisi(null, 'tr')).toBe('—');
  });
  it('tarih dile göre yazılır, boş tarih tire olur', () => {
    expect(formTarihi('2026-11-01', 'tr')).toBe('01.11.2026');
    expect(formTarihi('2026-10-02T09:00:00+03:00', 'en')).toBe('02/10/2026');
    expect(formTarihi(null, 'tr')).toBe('—');
  });
  it('alanlar dolar, bilinmeyen süslü parantez kalır; ilgili yoksa hitap firmayadır', () => {
    const d = { musteri: 'M', yetkili: 'Y', teklifNo: 'T-1', gecerlilik: '01.11.2026', teslimGun: '14' };
    expect(alanlariDoldur('{MUSTERI} {YETKILI} {TEKLIF_NO} {GECERLILIK} {TESLIM_GUN} {BILINMEYEN}', d)).toBe('M Y T-1 01.11.2026 14 {BILINMEYEN}');
    expect(hitap('  Deneme Kisi ', 'F', 'tr')).toBe('Deneme Kisi');
    expect(hitap('', 'F', 'tr')).toBe('F yetkilisi');
    expect(hitap('', 'F', 'en')).toBe('F');
    expect(hitap('', null, 'en')).toBe('Sir or Madam');
  });
  it('KDV oranı virgülle de yazılır; 100 üstü ve harf geçersizdir', () => {
    expect(kdvOraniOku('20')).toBe('20');
    expect(kdvOraniOku(' 8,5 ')).toBe('8.5');
    expect(kdvOraniOku('101')).toBeNull();
    expect(kdvOraniOku('yirmi')).toBeNull();
  });
});

describe('Teklif formu kâğıdı', () => {
  const veri: FormVerisi = {
    no: 'TK-1', surumNo: 2, tarih: '2026-10-02', gecerlilik: '2026-11-01', baslik: 'Deneme', paraBirimi: 'TRY', teslimGun: 14, terminTarihi: null, odemeKosulu: null, iskontoOrani: '0',
    satirlar: [{ id: 1, kod: null, ad: 'Deneme kalem', miktar: '2', birim: null, birimFiyat: '5.0000', iskontoluFiyat: '5.0000', tutar: '10.00', yerlilik: null }],
    musteri: { ad: 'Deneme Musteri', adres: null, vergiDairesi: null, vergiNo: null }, ilgili: '',
    toplam: { araToplam: '10.00', iskontoTutari: '0.00', kdvHaric: '10.00', kdvOrani: '20', kdvTutari: '2.00', genelToplam: '12.00' },
  };
  it('boş giriş ve şart basılmaz, onay alanları imza adı boşken de basılır; iskontosuz teklifte ara toplam ve iskonto satırı yoktur', () => {
    render(<TeklifFormuKagidi dil="tr" icerik={{ ...ICERIK, giris: '', sartlar: [], imza1: '', imza2: '' }} kurum={KURUM} logo={null} veri={veri} />);
    const kagit = screen.getByRole('article', { name: 'Teklif TK-1' });
    expect(kagit.getAttribute('data-theme')).toBe('light');
    expect(within(kagit).queryByText('Şartlar')).toBeNull();
    expect(within(kagit).queryByText('Ara toplam')).toBeNull();
    expect(within(kagit).queryByText('İskontolu')).toBeNull();
    expect(within(kagit).getByText('12,00 TRY')).toBeTruthy();
    // 4422: EkoTiger düzeninde üç imza kutusu imza adı boşken de basılır (onaylayan iskonto onayı yoksa boş); boş vergi dairesi basılmaz.
    expect([...kagit.querySelectorAll('.tc-tf2-imzalar h2')].map((h) => h.textContent)).toEqual(['Hazırlayan', 'Onaylayan', 'Müşteri onayı']);
    expect(within(kagit).queryByText('Vergi dairesi')).toBeNull();
    expect(within(kagit).getByText('Satış teklifi')).toBeTruthy();
    // Ödeme koşulu yoksa satır basılmaz.
    expect(within(kagit).queryByText('Ödeme')).toBeNull();
  });
  it('doküman kutusu yalnız doluyken antete basılır, kurum satırı alta iner; kod sütunu yalnız kodlu kalemde, birim ayrı sütundadır', () => {
    render(<TeklifFormuKagidi dil="tr" icerik={ICERIK} kurum={KURUM} logo={null} veri={veri} />);
    const bos = screen.getByRole('article', { name: 'Teklif TK-1' });
    expect(bos.querySelector('.tc-tf2-belge')).toBeNull();
    // Doküman kutusu yoksa antetin sağında firma bilgisi durur.
    expect(bos.querySelector('.tc-tf2-kurum')?.textContent).toContain('Deneme adres');
    expect(within(bos).getByRole('columnheader', { name: 'Açıklama' })).toBeTruthy();
    expect(within(bos).getByRole('columnheader', { name: 'Birim' })).toBeTruthy();
    cleanup();
    const belge = { no: 'ORN-F-01', yayin: '01.01.2026', revTarihi: '', revNo: '0' };
    const kodlu = { ...veri, satirlar: [{ ...veri.satirlar[0]!, kod: 'ORN-001', birim: 'adet' }] };
    render(<TeklifFormuKagidi dil="tr" icerik={{ ...ICERIK, belge }} kurum={KURUM} logo={null} veri={kodlu} />);
    const kagit = screen.getByRole('article', { name: 'Teklif TK-1' });
    const kutu = kagit.querySelector('.tc-tf2-bant');
    expect(kutu?.textContent).toContain('ORN-F-01');
    expect(kutu?.textContent).not.toContain('Rev. tarihi');
    expect(kagit.querySelector('.tc-tf2-kurum')).toBeNull();
    // Firma bilgisi "Teklifi veren" kutusuna iner.
    expect(within(kagit).getByText('Deneme adres')).toBeTruthy();
    expect(within(kagit).getByRole('columnheader', { name: 'Açıklama / Kod' })).toBeTruthy();
    expect(kagit.querySelector('.tc-tf2-kod')?.textContent).toBe('ORN-001');
    expect(within(kagit).getByRole('cell', { name: 'adet' })).toBeTruthy();
  });
  it('3400-3: yerlilik sütunu yalnız oranı olan kalem varken basılır; oransız kalemde hücre boştur', () => {
    render(<TeklifFormuKagidi dil="tr" icerik={ICERIK} kurum={KURUM} logo={null} veri={veri} />);
    expect(within(screen.getByRole('article', { name: 'Teklif TK-1' })).queryByRole('columnheader', { name: 'Yerlilik' })).toBeNull();
    cleanup();
    const yerli = { ...veri, satirlar: [{ ...veri.satirlar[0]!, yerlilik: '62.50' }, { ...veri.satirlar[0]!, id: 2, ad: 'Deneme kalem 2' }] };
    render(<TeklifFormuKagidi dil="tr" icerik={ICERIK} kurum={KURUM} logo={null} veri={yerli} />);
    const kagit = screen.getByRole('article', { name: 'Teklif TK-1' });
    expect(within(kagit).getByRole('columnheader', { name: 'Yerlilik' })).toBeTruthy();
    expect(within(kagit).getByRole('cell', { name: '%62,5' })).toBeTruthy();
  });

  it('İngilizce şablon etiketleri ve sayı biçimi İngilizcedir; giriş alanları teklifle dolar', () => {
    render(<TeklifFormuKagidi dil="en" icerik={{ ...ICERIK, giris: 'Dear {YETKILI}, {TEKLIF_NO}' }} kurum={KURUM} logo={null}
      veri={{ ...veri, ilgili: 'Deneme Kisi', musteri: { ...veri.musteri, vergiDairesi: 'Deneme VD' } }} />);
    expect(screen.getByText('Grand total')).toBeTruthy();
    expect(screen.getByText('12.00 TRY')).toBeTruthy();
    expect(screen.getByText('Dear Deneme Kisi, TK-1')).toBeTruthy();
    // 3356: imza başlıkları şablon diliyle; eski şablonun başlık gibi yazılmış imza adı ('Müşteri onayı') tekrar basılmaz, gerçek ad basılır.
    expect(screen.getByText('Customer approval')).toBeTruthy();
    expect(screen.getByText('Prepared by')).toBeTruthy();
    expect(screen.getByText('UNCLASSIFIED', { selector: 'td' })).toBeTruthy();
    expect(screen.getByText('Sales quotation').previousElementSibling?.textContent).toBe('Type');
    expect(screen.getByText('Deneme VD').previousElementSibling?.textContent).toBe('Tax office');
    // müşteri onayında imza adı yoksa müşteri firması
    expect(screen.getByText('Customer approval').parentElement?.querySelector('strong')?.textContent).toBe('Deneme Musteri');
    expect(screen.queryByText('Müşteri onayı')).toBeNull();
    expect(screen.getByText('Hazırlayan')).toBeTruthy();
  });
});

describe('4422 EkoTiger düzeni', () => {
  const veri: FormVerisi = {
    no: 'TK-9', surumNo: 1, tarih: '2026-12-01', gecerlilik: '2026-12-31', baslik: 'ORN konu', paraBirimi: 'EUR', teslimGun: 30, terminTarihi: null,
    odemeKosulu: 'ORN 30 gün', iskontoOrani: '0',
    satirlar: [{ id: 1, kod: 'ORN-K-1', ad: 'ORN kalem', miktar: '3', birim: 'adet', birimFiyat: '10.0000', iskontoluFiyat: '10.0000', tutar: '30.00', yerlilik: null }],
    musteri: { ad: 'ORN Musteri', adres: null, vergiDairesi: null, vergiNo: null }, ilgili: '',
    toplam: { araToplam: '30.00', iskontoTutari: '0.00', kdvHaric: '30.00', kdvOrani: '20', kdvTutari: '6.00', genelToplam: '36.00' },
  };
  it('bölüm sırası; KDV ve teslim satırda; onaylayan iskonto onayını veren; gizlilik ve kontrolsüz kopya basılır', () => {
    render(<TeklifFormuKagidi dil="tr" icerik={ICERIK} kurum={KURUM} logo={null} veri={{ ...veri, onaylayan: 'ORN Kisi A' }} />);
    const k = screen.getByRole('article', { name: 'Teklif TK-9' });
    expect([...k.querySelectorAll('.tc-tf2-ikili h2')].map((h) => h.textContent).slice(0, 4)).toEqual(['Müşteri', 'Teklifi veren', 'Ödeme ve fiyat', 'Teslimat ve referans']);
    expect([...k.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual(
      ['#', 'Açıklama / Kod', 'Miktar', 'Birim', 'Birim fiyat', 'KDV %', 'Tutar (EUR)', 'Teslim']);
    const satir = k.querySelector<HTMLElement>('.tc-tf2-tablo tbody tr')!;
    expect(within(satir).getByRole('cell', { name: '%20' })).toBeTruthy();
    expect(within(satir).getByRole('cell', { name: '30 gün' })).toBeTruthy();
    expect(within(k).getByText('36,00 EUR')).toBeTruthy();
    expect(within(k).getByText('Onaylayan').parentElement?.querySelector('strong')?.textContent).toBe('ORN Kisi A');
    expect(within(k).getAllByText('TASNİF DIŞI').length).toBe(2);
    expect(within(k).getByText('KONTROLSÜZ KOPYA')).toBeTruthy();
  });
  it('termin varsa satırda termin; gizlenen teslim alanları sütunu kaldırır; KDV oranı yoksa (toplam yok) sütun yok', () => {
    render(<TeklifFormuKagidi dil="tr" icerik={ICERIK} kurum={KURUM} logo={null} veri={{ ...veri, terminTarihi: '2027-01-15' }} />);
    expect(within(screen.getByRole('article')).getByRole('cell', { name: '15.01.2027' })).toBeTruthy();
    cleanup();
    render(<TeklifFormuKagidi dil="tr" icerik={{ ...ICERIK, alanlar: { kosulTeslim: { durum: 'gizli' }, kosulTermin: { durum: 'gizli' } } }} kurum={KURUM} logo={null}
      veri={{ ...veri, toplam: null }} />);
    const k = screen.getByRole('article');
    expect(within(k).queryByRole('columnheader', { name: 'Teslim' })).toBeNull();
    expect(within(k).queryByRole('columnheader', { name: 'KDV %' })).toBeNull();
  });
  it('gizlilik derecesi ve alt uyarı şablondan gelir; boş ya da boşluksa dilin varsayılanı (Test bakışı madde 9)', () => {
    render(<TeklifFormuKagidi dil="tr" icerik={{ ...ICERIK, gizlilik: 'ORN HİZMETE ÖZEL', uyari: 'ORN BASILI KOPYA' }} kurum={KURUM} logo={null} veri={veri} />);
    let k = screen.getByRole('article');
    expect(within(k).getAllByText('ORN HİZMETE ÖZEL').length).toBe(2);
    expect(within(k).getByText('ORN BASILI KOPYA')).toBeTruthy();
    expect(within(k).queryByText('TASNİF DIŞI')).toBeNull();
    expect(within(k).queryByText('KONTROLSÜZ KOPYA')).toBeNull();
    cleanup();
    render(<TeklifFormuKagidi dil="en" icerik={{ ...ICERIK, gizlilik: '  ', uyari: '' }} kurum={KURUM} logo={null} veri={veri} />);
    k = screen.getByRole('article');
    expect(within(k).getAllByText('UNCLASSIFIED').length).toBe(2);
    expect(within(k).getByText(FORM_SOZLERI.en.kontrolsuzKopya)).toBeTruthy();
  });
});

describe('Teklif formu penceresi', () => {
  it('varsayılan şablonla açılır; KDV oranı ve sürüm sorguya gider, toplamlar sunucudan gelir', async () => {
    const istekler = sunucuKur(YONETICI);
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={TEKLIF} surum={SURUM} />);
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu · TK-2026-0021/ });
    await waitFor(() => expect(within(pencere).getByText('432,00 TRY')).toBeTruthy());
    expect((within(pencere).getByLabelText('Şablon') as HTMLSelectElement).value).toBe('1');
    // 3356: firmanın vergi dairesi sunucudan gelir, müşteri kutusunda vergi numarasından önce basılır.
    const musteri = within(pencere).getByRole('article').querySelector('.tc-tf2-ikili section')!;
    expect([...musteri.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Ünvan', 'Adres', 'Vergi dairesi', 'Vergi no']);
    expect(within(musteri as HTMLElement).getByText('Deneme VD')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/siparisler/teklifler/21/form?surumNo=1&kdvOrani=20')).toBe(true);
    // Basım kopyası gövdeye konur; ekranda gizlidir, basımda yalnız o çıkar.
    expect(document.body.querySelector(':scope > .tc-tf-baski .tc-tf-kagit')).not.toBeNull();

    fireEvent.change(within(pencere).getByLabelText('KDV oranı (%)'), { target: { value: '10' } });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/siparisler/teklifler/21/form?surumNo=1&kdvOrani=10')).toBe(true));
    fireEvent.change(within(pencere).getByLabelText('KDV oranı (%)'), { target: { value: '150' } });
    expect(within(pencere).getByText(/KDV oranı 0 ile 100 arasında/)).toBeTruthy();
    expect((within(pencere).getByRole('button', { name: 'Yazdır / PDF' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('3461: sürümün KDV oranıyla açılır; pencerede değiştirilen oran yalnız sorguya gider ve sürümden ayrıldığı uyarılır', async () => {
    const istekler = sunucuKur(YONETICI);
    const surum = { ...SURUM, kdvOrani: '10.00', kdvTutari: '36.00', genelToplam: '396.00' };
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={{ ...TEKLIF, surumler: [surum] }} surum={surum} />);
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu · TK-2026-0021/ });
    expect((within(pencere).getByLabelText('KDV oranı (%)') as HTMLInputElement).value).toBe('10');
    expect(within(pencere).getByText('Teklifte %10; burada değiştirmek teklifi değiştirmez.')).toBeTruthy();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/siparisler/teklifler/21/form?surumNo=1&kdvOrani=10')).toBe(true));
    expect(istekler.some((i) => i.yol.includes('kdvOrani=20'))).toBe(false);
    expect(within(pencere).queryByRole('status')).toBeNull();
    fireEvent.change(within(pencere).getByLabelText('KDV oranı (%)'), { target: { value: '20' } });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/siparisler/teklifler/21/form?surumNo=1&kdvOrani=20')).toBe(true));
    // Müşteriye giden form sürümden ayrılırsa pencere uyarır.
    expect(within(pencere).getByRole('status').textContent).toBe('Bu formda %20 yazacak; teklif sürümünde %10.');
    expect(istekler.filter((i) => i.yontem !== 'GET')).toHaveLength(0);
  });

  it('3461: pencere açıkken gösterilen sürüm değişirse oran yeni sürümün oranına döner', async () => {
    sunucuKur(YONETICI);
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const s1 = { ...SURUM, kdvOrani: '10.00', kdvTutari: '36.00', genelToplam: '396.00' };
    const s2 = { ...SURUM, surumNo: 2, kdvOrani: '20.00', kdvTutari: '72.00', genelToplam: '432.00' };
    const ciz = (s: typeof s1) => (
      <QueryClientProvider client={istemci}><BildirimSaglayici>
        <TeklifFormuPenceresi acik kapat={() => undefined} teklif={{ ...TEKLIF, surumler: [s1, s2] }} surum={s} />
      </BildirimSaglayici></QueryClientProvider>
    );
    const { rerender } = render(ciz(s1));
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu · TK-2026-0021/ });
    expect((within(pencere).getByLabelText('KDV oranı (%)') as HTMLInputElement).value).toBe('10');
    rerender(ciz(s2));
    await waitFor(() => expect((within(screen.getByRole('dialog', { name: /Teklif formu · TK-2026-0021/ })).getByLabelText('KDV oranı (%)') as HTMLInputElement).value).toBe('20'));
  });

  it('ilgili kişi hitaba girer, kaydedilmez; şablon değişince dil değişir; Yazdır basım penceresini açar', async () => {
    const istekler = sunucuKur(YONETICI);
    const yazdir = vi.fn();
    vi.stubGlobal('print', yazdir);
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={TEKLIF} surum={SURUM} />);
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
    await waitFor(() => expect(within(pencere).getByText(/Sayın Deneme Musteri A yetkilisi,/)).toBeTruthy());
    fireEvent.change(within(pencere).getByLabelText(/İlgili kişi/), { target: { value: 'Deneme Kisi' } });
    expect(within(pencere).getByText(/Sayın Deneme Kisi,/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(yazdir).toHaveBeenCalledOnce();
    expect(document.title).toBe('TK-2026-0021-S1');
    fireEvent(window, new Event('afterprint'));
    expect(document.title).not.toBe('TK-2026-0021-S1');
    fireEvent.change(within(pencere).getByLabelText('Şablon'), { target: { value: '2' } });
    expect(within(pencere).getByText('Grand total')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
    // Teklifi yazamayan metni düzenleyemez.
    expect(within(pencere).queryByLabelText(/^Form başlığı/)).toBeNull();
  });

  it('4026 basınca PDF teklifin RFQ klasörüne, RFQ\'suz teklifte müşteri klasörüne kişinin hakkıyla eklenir', async () => {
    vi.stubGlobal('print', vi.fn());
    const DOSYACI: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.ortak-dosyalar'] };
    const kur = () => sunucuKur(DOSYACI, (_yontem, yol) => {
      if (yol === '/ortak-dosyalar/kayit/firma/7') return json(200, { klasorId: 7 });
      if (yol === '/ortak-dosyalar/kayit/rfq/41') return json(200, { klasorId: 41 });
      if (yol === '/ortak-dosyalar/kayit/firma/7/fiyatli-formlar-ac') return json(200, { klasorId: 8 });
      if (yol === '/ortak-dosyalar/kayit/rfq/41/fiyatli-formlar-ac') return json(200, { klasorId: 9 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (/^\/ortak-dosyalar\/klasorler\/\d+\/yukle$/.test(yol)) return json(200, {});
      return undefined;
    });
    const bas = async (teklif: TeklifAyrintiCevabi) => {
      sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={teklif} surum={SURUM} />);
      const pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
      await waitFor(() => expect((within(pencere).getByRole('button', { name: 'Yazdır / PDF' }) as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır / PDF' }));
    };
    const istekler = kur();
    await bas(TEKLIF);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/ortak-dosyalar/klasorler/8/yukle')).toBe(true), { timeout: 5000 });
    const yukleme = istekler.find((i) => i.yol === '/ortak-dosyalar/klasorler/8/yukle');
    expect(yukleme?.govde).toMatchObject({ ad: 'Teklif TK-2026-0021 S1.pdf' });
    expect((yukleme?.govde as { ozet: string }).ozet).toMatch(/^[0-9a-f]{64}$/);
    expect(await screen.findByText("Teklif formunun PDF'i müşteri klasöründe Fiyatlı formlar'a eklendi.")).toBeTruthy();
    cleanup();
    const istekler2 = kur();
    await bas({ ...TEKLIF, rfqId: 41, rfqNo: 'RFQ-2026-001' });
    await waitFor(() => expect(istekler2.some((i) => i.yol === '/ortak-dosyalar/klasorler/9/yukle')).toBe(true), { timeout: 5000 });
    expect(istekler2.some((i) => i.yol.startsWith('/ortak-dosyalar/kayit/firma'))).toBe(false);
    expect(istekler2.find((i) => i.yol === '/ortak-dosyalar/kayit/rfq/41/fiyatli-formlar-ac')?.yontem).toBe('POST');
  });

  it('4026 klasöre yükleme 403 dönerse PDF eklenmedi denir, hata verilmez; ipucu yalnız hakkı olana (Test2 N1, N3)', async () => {
    vi.stubGlobal('print', vi.fn());
    const DOSYACI: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.ortak-dosyalar'] };
    sunucuKur(DOSYACI, (_yontem, yol) => {
      if (yol === '/ortak-dosyalar/kayit/firma/7') return json(200, { klasorId: 7 });
      if (yol === '/ortak-dosyalar/kayit/firma/7/fiyatli-formlar-ac') return json(200, { klasorId: 8 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/8/yukle') return json(403, { kod: 'YETKI_YOK', mesaj: 'Bu klasöre yazma yetkiniz yok.' } satisfies HataGovdesi);
      return undefined;
    });
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={TEKLIF} surum={SURUM} />);
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
    expect(await within(pencere).findByText(/Fiyatlı formlar’a da eklenir/)).toBeTruthy();
    await waitFor(() => expect((within(pencere).getByRole('button', { name: 'Yazdır / PDF' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(await screen.findByText("Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi.", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByText(/eklenemedi/)).toBeNull();
  });

  it('4026 a alt klasöre ekleyemeyende yükleme başlamaz (bayt gitmez); fiyat görmeyende Ortak Dosyalar hiç sorulmaz', async () => {
    vi.stubGlobal('print', vi.fn());
    const istekler = sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.ortak-dosyalar'] }, (_yontem, yol) => {
      if (yol === '/ortak-dosyalar/kayit/firma/7') return json(200, { klasorId: 7 });
      if (yol === '/ortak-dosyalar/kayit/firma/7/fiyatli-formlar-ac') return json(200, { klasorId: null });
      return undefined;
    });
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={TEKLIF} surum={SURUM} />);
    let pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
    await waitFor(() => expect((within(pencere).getByRole('button', { name: 'Yazdır / PDF' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(await screen.findByText("Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi.")).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/dosyalar') || i.yol.endsWith('/yukle'))).toBe(false);
    cleanup();
    const istekler2 = sunucuKur({ ...YONETICI, islemler: ['ayarlar.yaz', 'sayfa.ortak-dosyalar'] });
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={TEKLIF} surum={SURUM} />);
    pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
    await waitFor(() => expect((within(pencere).getByRole('button', { name: 'Yazdır / PDF' }) as HTMLButtonElement).disabled).toBe(false));
    expect(within(pencere).queryByText(/Fiyatlı formlar’a da eklenir/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(await screen.findByText("Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi.")).toBeTruthy();
    expect(istekler2.some((i) => i.yol.startsWith('/ortak-dosyalar') || i.yol.startsWith('/dosyalar'))).toBe(false);
  });

  it('4026 Ortak Dosyalar hakkı olmayanda basım olur, yükleme denenmez', async () => {
    const yazdir = vi.fn();
    vi.stubGlobal('print', yazdir);
    const istekler = sunucuKur(YONETICI);
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={TEKLIF} surum={SURUM} />);
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
    await waitFor(() => expect((within(pencere).getByRole('button', { name: 'Yazdır / PDF' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(yazdir).toHaveBeenCalledOnce();
    expect(within(pencere).queryByText(/Fiyatlı formlar’a da eklenir/)).toBeNull();
    expect(await screen.findByText("Hakkınız olmadığı için PDF Ortak Dosyalar'a eklenmedi.")).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/ortak-dosyalar') || i.yol.startsWith('/dosyalar'))).toBe(false);
  });

  it('3328 teklifi yazan metni düzenler: kâğıt hemen yansır, kaydetmeden basılır; "Bu teklif için kaydet" metni sürümle yazar', async () => {
    const istekler = sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'siparisler.yaz'] }, (yontem, yol) =>
      (yontem === 'POST' && yol === '/siparisler/teklifler/21/form-metni-kaydet' ? json(200, { ...TEKLIF, surum: 5 }) : undefined));
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={TEKLIF} surum={SURUM} />);
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
    const kaydet = await within(pencere).findByRole('button', { name: 'Bu teklif için kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(await within(pencere).findByLabelText(/^Form başlığı/), { target: { value: 'ÖZEL TEKLİF' } });
    fireEvent.click(within(pencere).getByRole('button', { name: '1. şartı sil' }));
    expect(within(pencere).getByText('Kaydedilmedi')).toBeTruthy();
    const kagit = within(pencere).getByRole('article', { name: 'Teklif TK-2026-0021' });
    expect(within(kagit).getByText('ÖZEL TEKLİF')).toBeTruthy();
    expect(within(kagit).queryByText('Deneme şart 1')).toBeNull();
    // Basım kopyası da düzenlenen metindir.
    expect(document.body.querySelector(':scope > .tc-tf-baski .tc-tf-baslik')?.textContent).toBe('ÖZEL TEKLİF');
    fireEvent.click(kaydet);
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({
      yol: '/siparisler/teklifler/21/form-metni-kaydet',
      govde: { surum: 4, metin: { dil: 'tr', icerik: { ...ICERIK, baslik: 'ÖZEL TEKLİF', sartlar: ['Deneme şart 2'] } } },
    });
  });

  // Pencere teklifi sayfadaki gibi sorgudan alır: kayıt cevabı sorguya yazılınca sonraki kayıt yeni sürümle gider.
  function SorguluPencere() {
    const t = useQuery({ queryKey: anahtarlar.teklif(21), queryFn: () => TEKLIF, staleTime: Infinity });
    return t.data ? <TeklifFormuPenceresi acik kapat={() => undefined} teklif={t.data} surum={SURUM} /> : null;
  }

  it('3328 art arda iki kayıtta ikincisi ilk kaydın döndürdüğü sürümle gider', async () => {
    let surum = 4;
    let kayitli: unknown = null;
    const istekler = sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'siparisler.yaz'] }, (yontem, yol, govde) => {
      if (yol.startsWith('/siparisler/teklifler/21/form?')) return json(200, { ...FORM_VERISI, metin: kayitli });
      if (yontem !== 'POST' || yol !== '/siparisler/teklifler/21/form-metni-kaydet') return undefined;
      kayitli = (govde as { metin: unknown }).metin;
      surum += 1;
      return json(200, { ...TEKLIF, surum });
    });
    sar(<SorguluPencere />);
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
    const baslik = await within(pencere).findByLabelText(/^Form başlığı/);
    fireEvent.change(baslik, { target: { value: 'BİRİNCİ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bu teklif için kaydet' }));
    await waitFor(() => expect(within(pencere).getByText('Bu teklife özel metin kayıtlı')).toBeTruthy());
    fireEvent.change(within(pencere).getByLabelText(/^Form başlığı/), { target: { value: 'İKİNCİ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bu teklif için kaydet' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2));
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => (i.govde as { surum: number }).surum)).toEqual([4, 5]);
  });

  it('3328 kayıtlı metin yokken "Şablona sıfırla" onaydan sonra sunucuya gitmez, taslağı atar; kabul edilmiş teklifte metin düzenlenmez', async () => {
    const istekler = sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'siparisler.yaz'] });
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={TEKLIF} surum={SURUM} />);
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
    fireEvent.change(await within(pencere).findByLabelText(/^Form başlığı/), { target: { value: 'GEÇİCİ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şablona sıfırla' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Şablona sıfırlansın mı?' })).getByRole('button', { name: 'Şablona sıfırla' }));
    expect((within(pencere).getByLabelText(/^Form başlığı/) as HTMLInputElement).value).toBe('TEKLİF FORMU');
    expect(within(pencere).queryByText('Kaydedilmedi')).toBeNull();
    await new Promise((r) => { setTimeout(r, 20); });
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
    cleanup();
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'siparisler.yaz'] });
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={{ ...TEKLIF, durum: 'kabul', kabulSurumu: 1 }} surum={SURUM} />);
    const kabul = await screen.findByRole('dialog', { name: /Teklif formu/ });
    await within(kabul).findByRole('article', { name: 'Teklif TK-2026-0021' });
    expect(within(kabul).queryByLabelText(/^Form başlığı/)).toBeNull();
    expect(within(kabul).queryByRole('button', { name: 'Bu teklif için kaydet' })).toBeNull();
  });

  it('3328 kayıtlı metinle açılır; "Şablona sıfırla" onayla kaydı kaldırır; başlık boşken kaydedilmez', async () => {
    const ozel = { dil: 'tr' as const, icerik: { ...ICERIK, baslik: 'KAYITLI BAŞLIK' } };
    const istekler = sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'siparisler.yaz'] }, (yontem, yol) => {
      if (yol.startsWith('/siparisler/teklifler/21/form?')) return json(200, { ...FORM_VERISI, metin: ozel });
      return yontem === 'POST' ? json(200, TEKLIF) : undefined;
    });
    sar(<TeklifFormuPenceresi acik kapat={() => undefined} teklif={TEKLIF} surum={SURUM} />);
    const pencere = await screen.findByRole('dialog', { name: /Teklif formu/ });
    expect(await within(pencere).findByText('Bu teklife özel metin kayıtlı')).toBeTruthy();
    expect(within(within(pencere).getByRole('article', { name: 'Teklif TK-2026-0021' })).getByText('KAYITLI BAŞLIK')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/^Form başlığı/), { target: { value: ' ' } });
    expect((within(pencere).getByRole('button', { name: 'Bu teklif için kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şablona sıfırla' }));
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Şablona sıfırlansın mı?' })).getByRole('button', { name: 'Şablona sıfırla' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ yol: '/siparisler/teklifler/21/form-metni-kaydet', govde: { surum: 4, metin: null } }));
  });
});

describe('Sistem Ayarları › Formlar › Teklif formu', () => {
  it('şablon kaydedilir: metin, alan çipi ve şart taslakta değişir, önizleme hemen yansır, gövde sürümle gider', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol, govde) => {
      if (yontem === 'POST' && yol === '/siparisler/teklif-formu/sablonlar/1/kaydet') {
        const g = govde as { ad: string; dil: 'tr'; icerik: typeof ICERIK };
        return json(200, { ...AYAR, sablonlar: [{ ...AYAR.sablonlar[0], ...g, surum: 2 }, AYAR.sablonlar[1]] });
      }
      return undefined;
    });
    sar(<TeklifFormuAyari />);
    const baslik = await screen.findByLabelText(/^Form başlığı/);
    const kaydet = screen.getByRole('button', { name: 'Şablonu kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(baslik, { target: { value: 'FİYAT TEKLİFİ' } });
    expect(screen.getByRole('heading', { level: 1, name: 'FİYAT TEKLİFİ' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Giriş metni'), { target: { value: 'Merhaba ' } });
    fireEvent.click(screen.getByRole('button', { name: '{MUSTERI} alanını ekle' }));
    expect((screen.getByLabelText('Giriş metni') as HTMLTextAreaElement).value).toBe('Merhaba {MUSTERI}');
    fireEvent.change(screen.getByLabelText('Yeni şart'), { target: { value: 'Deneme şart 3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    fireEvent.click(screen.getByRole('button', { name: '1. şartı sil' }));
    fireEvent.change(screen.getByLabelText('Doküman no'), { target: { value: 'ORN-F-01' } });
    expect(document.querySelector('.tc-tf2-bant')?.textContent).toContain('ORN-F-01');
    fireEvent.change(screen.getByLabelText(/^Gizlilik derecesi/), { target: { value: 'ORN GİZLİ' } });
    expect(document.querySelector('.tc-tf2-bant')?.textContent).toContain('ORN GİZLİ');
    fireEvent.change(screen.getByLabelText(/^Alt uyarı/), { target: { value: 'ORN BASILI KOPYA' } });
    expect(document.querySelector('.tc-tf2-alt')?.textContent).toContain('ORN BASILI KOPYA');
    expect(screen.getByText('Kaydedilmedi')).toBeTruthy();
    fireEvent.click(kaydet);
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({
      surum: 1, ad: 'Standart teklif', dil: 'tr', icerik: {
        ...ICERIK, baslik: 'FİYAT TEKLİFİ', giris: 'Merhaba {MUSTERI}', sartlar: ['Deneme şart 2', 'Deneme şart 3'],
        belge: { no: 'ORN-F-01', yayin: '', revTarihi: '', revNo: '' }, gizlilik: 'ORN GİZLİ', uyari: 'ORN BASILI KOPYA',
      },
    });
    await waitFor(() => expect(screen.queryByText('Kaydedilmedi')).toBeNull());
  });

  it('başlık boşken kaydedilmez; sürüm çakışması iletisi yazılır; varsayılan yap ve firma bilgisi kendi uçlarına gider', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => {
      if (yontem === 'POST' && yol === '/siparisler/teklif-formu/sablonlar/2/kaydet') return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başkası tarafından değişti.' } satisfies HataGovdesi);
      if (yontem === 'POST' && yol === '/siparisler/teklif-formu/sablonlar/2/varsayilan-yap') return json(200, AYAR);
      if (yontem === 'POST' && yol === '/siparisler/teklif-formu/kurum/kaydet') return json(200, AYAR);
      return undefined;
    });
    sar(<TeklifFormuAyari />);
    fireEvent.click(await screen.findByRole('button', { name: /Quotation \(English\)/ }));
    const baslik = screen.getByLabelText(/^Form başlığı/);
    fireEvent.change(baslik, { target: { value: ' ' } });
    expect(screen.getByText('Form başlığı boş olamaz.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Şablonu kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(baslik, { target: { value: 'QUOTE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Şablonu kaydet' }));
    await waitFor(() => expect(screen.getAllByText(/başkası tarafından değişti/).length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole('button', { name: 'Varsayılan yap' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/siparisler/teklif-formu/sablonlar/2/varsayilan-yap')).toBe(true));
    expect(istekler.find((i) => i.yol.endsWith('/varsayilan-yap'))?.govde).toEqual({ surum: 1 });

    fireEvent.change(screen.getByLabelText('Ünvan'), { target: { value: 'Deneme Kurum B' } });
    fireEvent.click(screen.getByRole('button', { name: 'Firma bilgilerini kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/siparisler/teklif-formu/kurum/kaydet')).toBe(true));
    expect(istekler.find((i) => i.yol === '/siparisler/teklif-formu/kurum/kaydet')?.govde).toEqual({ surum: 1, kurum: { ...KURUM, unvan: 'Deneme Kurum B' } });
  });
});
