import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-teklifler-4418.veri.ts';

// 5123 ve 5125 ekran testinin sentetik verisi (ORN-): fason ön talep, hizmet talebi ve teklifleri. Veritabanına yazılmaz.
export const HIZMET_TALEBI = '00000000-0000-4000-8000-000000512301';
const K = ['00000000-0000-4000-8000-000051230101', '00000000-0000-4000-8000-000051230102', '00000000-0000-4000-8000-000051230103'] as const;
const NO = 'ST-ORN-0512';
const BASLIK = 'ORN kaplama ve taşlama hizmeti';
const NOTU = 'ORN flanş montajdan önce kaplanacak; parça fabrikadan alınacak.';

const KAYIT = {
  ...TALEPLER[0], id: HIZMET_TALEBI, no: NO, baslik: BASLIK, notlar: NOTU, uretimEmriNo: 'ORN-UE-0031', ihtiyacTarihi: '2099-01-05', rfqNo: 'RFQ-ORN-0512',
  proje: { id: 1, kod: 'ORN-PRJ-01', ad: 'ORN pompa projesi' }, cizimSayisi: 2,
  kalemler: [
    { id: K[0], katalogId: null, ad: 'ORN çinko nikel kaplama', ozellik: '8-12 mikron, tuz testi raporu ile', miktar: '120', birim: 'adet', kategori: 'Hizmet' },
    { id: K[1], katalogId: null, ad: 'ORN silindirik taşlama', ozellik: '', miktar: '40', birim: 'adet', kategori: 'Hizmet' },
    { id: K[2], katalogId: null, ad: 'ORN ısıl işlem', ozellik: '', miktar: '12', birim: 'adet', kategori: 'Hizmet' },
  ],
  kalemBaglari: [
    { kalemId: K[0], uygulanan: { no: 9, kod: 'ORN-YM-0009', ad: 'ORN bağlantı flanşı', revizyon: 'B' }, fason: { emirNo: 'ORN-UE-0031', opNo: 30, adim: 'Kaplama', firmaAdi: null, isEmriId: 501, uretimEmriId: 31, firmaId: null } },
    { kalemId: K[1], uygulanan: { no: 10, kod: 'ORN-YM-0010', ad: 'ORN tahrik mili', revizyon: null }, fason: null },
    { kalemId: K[2], uygulanan: null, fason: { emirNo: 'ORN-UE-0031', opNo: 40, adim: 'Isıl işlem', firmaAdi: null, isEmriId: 502, uretimEmriId: 31, firmaId: null } },
  ],
  teklifler: [{ ...(TALEPLER[0]!['teklifler'] as Record<string, unknown>[])[0], fiyatlar: [
    { kalemId: K[0], birimFiyat: '42', iskontoYuzdesi: null, terminGun: null, enAzMiktar: null, basamaklar: [], alternatif: null, alternatifSonucu: null }] }],
};
const SATIR = {
  id: HIZMET_TALEBI, no: NO, baslik: BASLIK, durum: 'teklif_isteniyor', ihtiyacTarihi: '2099-01-05', olusturma: '2026-12-01T08:00:00Z', uretimEmriNo: 'ORN-UE-0031',
  kaynak: 'fason', talepEdenAdi: 'Deneme talep', benim: false, oncelik: 'normal', kategori: 'Hizmet', teklifOzeti: { soruldu: 3, fiyatVeren: 1 }, rfqNo: 'RFQ-ORN-0512', siparisler: [],
  kalemler: KAYIT.kalemler.map((k) => ({ id: k.id, ad: k.ad, miktar: k.miktar, birim: k.birim, kartBekliyor: false, uygulanan: null, fasonAdim: null })),
};
const ON_TALEP = {
  kaynak: 'fason', isEmriId: 501, uretimEmriId: 31, emirNo: 'ORN-UE-0031', opNo: 30, adim: 'Kaplama', parca: { no: 9, kod: 'ORN-YM-0009', ad: 'ORN bağlantı flanşı' },
  urun: 'ORN bağlantı flanşı', miktar: 120, birim: 'adet', gerekenTarih: '2099-01-05', terminGun: 4, firmaAdi: null,
};
export const HIZMET_KARTI = { no: 11, kod: 'ORN-HZ-0011', ad: 'ORN çinko nikel kaplama', birim: 'adet', kategori: null, katalogId: null, tur: 'hizmet' };

export async function hizmetVerisi(page: Page): Promise<void> {
  const acilis = acilisCevabi.parse({ kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: [KAYIT], tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR });
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis }));
  await page.route('**/api/satin-alma-on-talepleri', (r) => r.fulfill({ json: { onTalepler: [ON_TALEP], yoksayilanlar: [] } }));
  await page.route('**/api/satin-alma-taleplerim?*', (r) => r.fulfill({ json: { talepler: [SATIR], toplam: 1 } }));
  await page.route('**/api/satin-alma-taleplerim/*/surec', (r) => r.fulfill({ json: { talepId: HIZMET_TALEBI, satinAlmaGorur: true, fiyatGorur: true, teklifler: null, siparisler: [], gecmis: [] } }));
  await page.route(`**/api/satin-alma-talepleri/${HIZMET_TALEBI}/cizimler*`, (r) => r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } }));
  await page.route('**/api/satin-alma-malzeme-secenekleri?*', (r) => {
    const s = new URL(r.request().url()).searchParams;
    const ara = (s.get('ara') ?? '').toLocaleLowerCase('tr-TR');
    const hepsi = s.get('tur') === 'hizmet' ? [HIZMET_KARTI, { ...HIZMET_KARTI, no: 12, kod: 'ORN-HZ-0012', ad: 'ORN silindirik taşlama' }]
      : [{ ...HIZMET_KARTI, no: 9, kod: 'ORN-YM-0009', ad: 'ORN bağlantı flanşı', tur: 'yarimamul' }];
    return r.fulfill({ json: { malzemeler: hepsi.filter((k) => `${k.kod} ${k.ad}`.toLocaleLowerCase('tr-TR').includes(ara)) } });
  });
}
