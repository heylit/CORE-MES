import type { EmirMalzemeOnerisi, EmirOnerileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { bekleniyorMetni, sayi, terminGecti } from './bekleyen-alim.ts';

export { sayi };

// 5442: emir önerisinin formla karşılaştırması. Önerilen miktarı sunucu hesaplar; burada yalnız formda yazılı olan düşülür.
// `oneri`: kalem öneriden eklendiyse o anki öneri; kişi kalemin emrini ya da kartını değiştirince kalkar.
export interface OneriBilgisi { emirId: string; miktar: number }
export interface OneriKalemi { kart: { no: number } | null; isEmriId: number | null; emirId: string; miktar: string; oneri: OneriBilgisi | null }
type Oku = (miktar: string) => number | null;

export const ONERI_ANAHTARI = ['satin-alma', 'emir-onerileri'] as const;
const yuvarla = (x: number): number => Math.round(x * 10_000) / 10_000;

export const ayniKalem = (k: OneriKalemi, emirId: string, malzemeNo: number): boolean => k.isEmriId === null && k.emirId === emirId && k.kart?.no === malzemeNo;
export const formdaki = (kalemler: readonly OneriKalemi[], emirId: string, malzemeNo: number, oku: Oku): number =>
  yuvarla(kalemler.filter((k) => ayniKalem(k, emirId, malzemeNo)).reduce((t, k) => t + (oku(k.miktar) ?? 0), 0));
export const eklenecek = (oneri: number, formda: number): number => Math.max(0, yuvarla(oneri - formda));

// Emre bağlı olmayan ya da başka birimle verilmiş alımın bu emre gelip gelmeyeceği bilinmez: kişi bakıp tek tek ekler.
export const topluAtlanir = (s: EmirMalzemeOnerisi): boolean => s.bagsiz > 0 || s.baskaBirim.length > 0;

const ACIK: Record<EmirMalzemeOnerisi['acik'][number]['tur'], string> = { talep: 'bu emre açık talep', siparis: 'bu emre siparişte', kalite: 'girişte kalite kararı bekliyor' };
export const satirAciklamasi = (s: EmirMalzemeOnerisi): string => {
  const parcalar = [
    ...(s.hesap === undefined ? [] : [`gereken ${sayi(s.hesap.gereken)}`, ...(s.hesap.verilen > 0 ? [`verilen ${sayi(s.hesap.verilen)}`] : []), ...(s.hesap.stoktan > 0 ? [`stoktan ${sayi(s.hesap.stoktan)}`] : [])]),
    ...s.acik.map((a) => `${ACIK[a.tur]} ${sayi(a.miktar)} (${a.no})`),
  ].join(' · ');
  return parcalar.charAt(0).toLocaleUpperCase('tr-TR') + parcalar.slice(1);
};
type BaskaAlim = NonNullable<EmirMalzemeOnerisi['baskaAlimlar']>['satirlar'][number];
const EMIR_ONU: Record<BaskaAlim['emirHali'], string> = { iptal: 'İptal edilen ', bitti: 'Biten ', acik: '', suruyor: '' };
const alimMetni = (a: BaskaAlim, birim: string, bugun: string): string => {
  const emir = `${EMIR_ONU[a.emirHali]}${a.emirNo} için`;
  if (a.tur === 'talep') return `${emir} açılan ${a.no} talebinde ${sayi(a.miktar)} ${birim} var`;
  if (a.tur === 'kalite') return `${emir} gelen ${sayi(a.miktar)} ${birim} girişte kalite kararı bekliyor (${a.no})`;
  return `${emir} verilen ${a.no} siparişinden ${bekleniyorMetni({ miktar: a.miktar, birim, termin: a.termin }, bugun)}`;
};
// Uzun listede önce gelmeme riski olan (termini geçen), sonra emri iptal edilen alım okunur.
const GOSTERILEN_ALIM = 3;
const gecikti = (a: BaskaAlim, bugun: string): boolean => a.tur === 'siparis' && terminGecti(a.termin, bugun);
export const gecikenAlimVar = (s: EmirMalzemeOnerisi, bugun: string): boolean => (s.baskaAlimlar?.satirlar ?? []).some((a) => gecikti(a, bugun));
function baskaAlimUyarilari(s: EmirMalzemeOnerisi, bugun: string): string[] {
  if (s.baskaAlimlar === undefined) return [];
  const { dusulen, satirlar } = s.baskaAlimlar;
  const sira = (a: BaskaAlim): number => (gecikti(a, bugun) ? 0 : a.emirHali === 'iptal' ? 1 : 2);
  const sirali = [...satirlar].sort((a, b) => sira(a) - sira(b));
  const kalan = sirali.slice(GOSTERILEN_ALIM);
  // Alımın bir kısmı kendi emrinin ihtiyacıysa "düşüldü" satıra değil, gerçekten düşülen miktarla sona yazılır.
  const hepsiDustu = dusulen >= s.baskaEmir;
  const son = hepsiDustu ? '; öneriden düşüldü.' : '.';
  return [
    ...sirali.slice(0, GOSTERILEN_ALIM).map((a) => `${alimMetni(a, s.birim, bugun)}${son}`),
    ...(kalan.length > 0 ? [`Ve ${String(kalan.length)} alım daha, toplam ${sayi(yuvarla(kalan.reduce((t, a) => t + a.miktar, 0)))} ${s.birim}${son}`] : []),
    ...(hepsiDustu ? [] : [`Öneriden ${sayi(dusulen)} ${s.birim} düşüldü; gerisi kendi emrine gerekli ya da bu emrin ihtiyacından fazla.`]),
    ...(s.miktar === 0 && gecikenAlimVar(s, bugun) ? ['Bekleyen malın termini geçti. Gelmeyecekse satın alma kalanı siparişten düşsün; o zaman miktar yeniden önerilir.'] : []),
  ];
}
export const satirUyarilari = (s: EmirMalzemeOnerisi, bugun: string): string[] => [
  ...baskaAlimUyarilari(s, bugun),
  ...(s.anaIs > 0 ? [`Ana işe bağlı ${sayi(s.anaIs)} ${s.birim} açık alım var; öneriden düşüldü.`] : []),
  ...(s.bagsiz > 0 ? [`Emre bağlı olmayan ${sayi(s.bagsiz)} ${s.birim} açık alım var; düşülmedi.`] : []),
  ...s.baskaBirim.map((b) => `${sayi(b.miktar)} ${b.birim} açık alım başka birimle verilmiş; düşülmedi.`),
];

export interface Azalan { kod: string; birim: string; once: number; simdi: number; formda: number }
// Gönderirken yeniden okunan öneri: kalem eklendiğinden beri azalmış ve formdaki miktar yeni önerinin üstünde kalmışsa kişiye söylenir.
export function azalanOneriler(kalemler: readonly OneriKalemi[], emirId: string, cevap: EmirOnerileriCevabi, oku: Oku): Azalan[] {
  const { malzeme } = cevap;
  if (malzeme.durum !== 'hesaplandi') return [];
  return malzeme.satirlar.flatMap((s) => {
    const onceler = kalemler.filter((k) => ayniKalem(k, emirId, s.malzeme.no) && k.oneri !== null).map((k) => k.oneri!.miktar);
    if (onceler.length === 0) return [];
    const once = Math.max(...onceler);
    const formda = formdaki(kalemler, emirId, s.malzeme.no, oku);
    return s.miktar < once && formda > s.miktar ? [{ kod: s.malzeme.kod, birim: s.birim, once, simdi: s.miktar, formda }] : [];
  });
}
export const azalmaMetni = (l: readonly Azalan[]): string =>
  `Siz formdayken ihtiyaç azaldı: ${l.map((x) => `${x.kod} ${sayi(x.once)} yerine ${sayi(x.simdi)} ${x.birim} (formda ${sayi(x.formda)})`).join('; ')}. Miktarı düzeltin ya da böyle göndermek için yeniden basın.`;
