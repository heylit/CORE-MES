// 4323 a: sipariş kaleminin teslim takvimi kuralları; sunucu kaydı ve sipariş formu aynı işlevleri kullanır. Adet kartın birimindedir,
// ondalık metin (en çok üç basamak); kayan nokta kullanılmaz.
export interface TakvimSatiriGirdisi { adet: string; termin: string }

export const TAKVIM_TOPLAMI_TUTMUYOR = 'Teslim takviminin toplamı kalem miktarına eşit olmalı.';
export const TAKVIM_TERMINI_TAKVIMDEN = 'Kalemin termini teslim takviminden gelir (en geç teslim günü); kalemde ayrıca termin girilmez.';
export const TAKVIM_SIPARISTEN_ONCE = 'Teslim günü sipariş tarihinden önce.';

// Adet sözleşmede en çok üç ondalıklı pozitif sayıdır (miktarSemasi); binde birlik tamsayıya çevrilir. Dosya zod taşımaz (istemci de
// değer olarak ithal eder), bu yüzden ondalik.ts yerine bu dar çevirici kullanılır.
const binde = (v: string): bigint => {
  const [tam = '0', kesir = ''] = v.trim().split('.');
  return BigInt(tam === '' ? '0' : tam) * 1000n + BigInt(`${kesir}000`.slice(0, 3));
};

// Kalemin termini takvimin en geç günüdür; boş takvimde null (kalem kendi ya da siparişin terminini izler).
export const takvimTermini = (takvim: readonly TakvimSatiriGirdisi[]): string | null =>
  takvim.reduce<string | null>((g, t) => (g === null || t.termin > g ? t.termin : g), null);

export const takvimToplamiTutar = (miktar: string, takvim: readonly TakvimSatiriGirdisi[]): boolean =>
  takvim.reduce((t, x) => t + binde(x.adet), 0n) === binde(miktar);

// Uyarıyla geç (Risk t3): sipariş tarihinden önceki teslim günü kaydı durdurmaz; ekran satırda uyarır. Uyarılan satırların sırası (0'dan).
export const siparistenOnceSatirlar = (siparisTarihi: string, takvim: readonly TakvimSatiriGirdisi[]): number[] =>
  takvim.flatMap((t, i) => (t.termin < siparisTarihi ? [i] : []));

// Boş takvim kuralsızdır. Doluysa toplam kalem miktarına eşit olmalı; kalemde termin gelirse yalnız en geç takvim günü olabilir
// (form siparişin terminiyle aynıysa boş gönderir).
export function takvimReddi(miktar: string, takvim: readonly TakvimSatiriGirdisi[], termin: string | null): string | null {
  if (takvim.length === 0) return null;
  if (!takvimToplamiTutar(miktar, takvim)) return TAKVIM_TOPLAMI_TUTMUYOR;
  return termin !== null && termin !== takvimTermini(takvim) ? TAKVIM_TERMINI_TAKVIMDEN : null;
}
