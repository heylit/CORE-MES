import type { KopruIstemcisi, OkumaSonucu } from './kopru.ts';
import { donemli, ISO_ZAMAN } from './fatura-cari-sozlesmesi.ts';
import { ilkMetin, ilkSayi, ISO_TARIH, kayitNumarasi, tamSayi } from './kurallar.ts';
import type { Sayfa } from './kurallar.ts';

// 4419 S5: Logo'da sonradan değişen belge başlıkları (talep, alış ve satış siparişi, satış teklifi) ve satış teklifi listesi; yalnız GET.
// Yardımcı tarafı araclar/logo-yardimcisi/EkDegisenler.cs. Sütun eşlemesi DOĞRULANMADI (Sorgular.DegisenDogrulanmadi): CAPIBLOCK_MODIFIEDDATE'in her
// değişiklikte yazıldığı irsaliye ve fatura ile aynı varsayımdır; canlıda ilk okumada Logo ekranıyla karşılaştırılır.
// Satırlar burada yoktur: değişen belgenin içeriği türün var olan içerik okumasıyla alınır.

// Tür adları logo_ayna tür adlarıyla aynıdır.
export const DEGISEN_TURLERI = ['satin-alma-talebi', 'satin-alma-siparisi', 'satis-siparisi', 'satis-teklifi'] as const;
export type DegisenTuru = (typeof DEGISEN_TURLERI)[number];

const DEGISEN_KOKU: Readonly<Record<DegisenTuru, string>> = {
  'satin-alma-talebi': '/api/DemandFiche',
  'satin-alma-siparisi': '/api/PurchaseOrder',
  'satis-siparisi': '/api/SalesOrder',
  'satis-teklifi': '/api/SalesOffer',
};
export const SATIS_TEKLIFI_LISTESI_YOLU = '/api/SalesOffer/list';

// Sıra (değişme zamanı, kayıt no); after o andan sonra değişenleri, eşit zamanda since'tan büyük kayıtları verir (Risk k3: aynı saniyede geç yazılan
// küçük kayıt no kaçmaz). Sayfa doluysa `sonraki` null değildir: imleç son satırın (degisme, logoKayitNo) çiftidir, aynı from ile devam edilir.
export const degisenYolu = (tur: DegisenTuru, sonra: string, since: number, from: string): string =>
  `${DEGISEN_KOKU[tur]}/changed?after=${encodeURIComponent(sonra)}&since=${since}&from=${encodeURIComponent(from)}`;
export const satisTeklifListesiYolu = (since: number, from: string): string => `${SATIS_TEKLIFI_LISTESI_YOLU}?since=${since}&from=${encodeURIComponent(from)}`;

export interface DegisenBasligi {
  logoKayitNo: number;
  no: string;
  tarih: string;
  // Talepte cari, para ve net yoktur (null).
  cariKodu: string | null;
  cariAdi: string | null;
  dovizTuru: number | null;
  net: string | null;
  // Logo'nun ham durum kodu (alış siparişinde 1 öneri, 4 sevk edilebilir); çevrilmez.
  durum: number;
  iptal: boolean;
  // Yardımcının saat dilimiyle ISO; değişmemiş kayıtta (yalnız listede) null.
  degisme: string | null;
}
// Kayıt numarası dönem tablosunundur (satış teklifi firma tablosudur; dönem yine açık dönemdir): firma ya da dönem yoksa sayfa okunmamış sayılır.
export interface DegisenSayfasi extends Sayfa<DegisenBasligi> { firma: number; donem: number }

function baslikAyikla(o: Record<string, unknown>): DegisenBasligi | null {
  const logoKayitNo = kayitNumarasi(o, ['logicalRef']);
  const no = ilkMetin(o, ['number'], 40);
  const tarih = ilkMetin(o, ['date'], 10);
  const durum = tamSayi(ilkSayi(o, ['status']));
  if (logoKayitNo === null || no === null || tarih === null || !ISO_TARIH.test(tarih) || durum === null || typeof o['cancelled'] !== 'boolean') return null;
  const degisme = ilkMetin(o, ['modifiedAt'], 40);
  if (degisme !== null && (!ISO_ZAMAN.test(degisme) || Number.isNaN(Date.parse(degisme)))) return null;
  const doviz = tamSayi(ilkSayi(o, ['currencyType']));
  const net = ilkSayi(o, ['netAmount']);
  return {
    logoKayitNo, no, tarih, cariKodu: ilkMetin(o, ['arpCode'], 64), cariAdi: ilkMetin(o, ['arpName'], 200), dovizTuru: doviz !== null && doviz >= 0 ? doviz : null,
    net: net === null ? null : String(net), durum, iptal: o['cancelled'] === true, degisme,
  };
}

// Cevap { firm, period, data, next }. Ayıklanamayan tek satır bile sayfayı okunmamış sayar (imleç ilerlemez; fatura kuralı). Değişenlerde
// değişme zamanı zorunludur: yoksa imleç kurulamaz.
export const satisTeklifSayfasiniAyikla = (govde: unknown): DegisenSayfasi | null => donemli(govde, baslikAyikla);
export const degisenSayfasiniAyikla = (govde: unknown): DegisenSayfasi | null => donemli(govde, (o) => {
  const b = baslikAyikla(o);
  return b !== null && b.degisme !== null ? b : null;
});

// Sayfanın imleci: son satırın (degisme, logoKayitNo) çifti; boş sayfada null (imleç olduğu yerde kalır).
export function degisenImleci(s: DegisenSayfasi): { sonra: string; since: number } | null {
  const son = s.kayitlar[s.kayitlar.length - 1];
  return son === undefined || son.degisme === null ? null : { sonra: son.degisme, since: son.logoKayitNo };
}

// bos verilirse ucun 404'ü (ucu olmayan eski yardımcı) bu boş sayfa sayılır: otomatik alma değişen okumadan turunu sürdürür (4515).
export const degisenOku = (kopru: KopruIstemcisi, tur: DegisenTuru, sonra: string, since: number, from: string, bos?: DegisenSayfasi): Promise<OkumaSonucu<DegisenSayfasi>> =>
  kopru.ekOku(degisenYolu(tur, sonra, since, from), degisenSayfasiniAyikla, bos);
export const BOS_DEGISEN_SAYFASI: DegisenSayfasi = Object.freeze({ kayitlar: [], sonraki: null, firma: 1, donem: 1 }) as DegisenSayfasi;
export const satisTeklifListesiOku = (kopru: KopruIstemcisi, since: number, from: string): Promise<OkumaSonucu<DegisenSayfasi>> =>
  kopru.ekOku(satisTeklifListesiYolu(since, from), satisTeklifSayfasiniAyikla);
