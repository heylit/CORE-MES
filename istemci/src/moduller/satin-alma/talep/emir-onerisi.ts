import type { EmirMalzemeOnerisi, EmirOnerileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';

// 5442: emir önerisinin formla karşılaştırması. Önerilen miktarı sunucu hesaplar; burada yalnız formda yazılı olan düşülür.
// `oneri`: kalem öneriden eklendiyse o anki öneri; kişi kalemin emrini ya da kartını değiştirince kalkar.
export interface OneriBilgisi { emirId: string; miktar: number }
export interface OneriKalemi { kart: { no: number } | null; isEmriId: number | null; emirId: string; miktar: string; oneri: OneriBilgisi | null }
type Oku = (miktar: string) => number | null;

export const ONERI_ANAHTARI = ['satin-alma', 'emir-onerileri'] as const;
const yuvarla = (x: number): number => Math.round(x * 10_000) / 10_000;
export const sayi = (x: number): string => x.toLocaleString('tr-TR', { maximumFractionDigits: 4 });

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
export const satirUyarilari = (s: EmirMalzemeOnerisi): string[] => [
  ...(s.baskaEmir > 0 ? [`Başka emre bağlı ${sayi(s.baskaEmir)} ${s.birim} açık alım var; öneriden düşüldü.`] : []),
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
