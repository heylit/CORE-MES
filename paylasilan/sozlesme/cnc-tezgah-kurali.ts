// CNC Kurulum'un tezgâh kimliği ve iş emriyle uyuşma kuralı: ekran düğmeyi buna göre kapatır, sunucu aynı kuralla reddeder.

// Makine kodu gömülü tezgâhın numarasıyla aynıysa gömülü kimliği alır; öteki makinenin kimliği `mk<makine id>`dir.
export const GOMULU_TEZGAHLAR: readonly { id: string; no: string }[] = [
  { id: 'f5a', no: 'OR-F1' }, { id: 'tfm', no: 'OR-TF1' }, { id: 'tcy', no: 'OR-T1' }, { id: 'ulathe', no: 'OR-T2' },
];
export const tezgahKimligi = (t: { makineId: number; kod: string }): string => GOMULU_TEZGAHLAR.find((g) => g.no === t.kod)?.id ?? `mk${String(t.makineId)}`;

// Takım yükü iş emrinin istasyonuna yazılır: başka istasyondaki tezgâhın magazini oraya yazılırsa yanlış takımın ömrü düşer.
// İstasyonu tanımsız makine karşılaştırılamaz; engellenmez, uyarılır.
export interface TezgahUyumu { engel: string | null; uyari: string | null }
export function tezgahUyumu(tezgah: { ad: string; istasyonId: number | null }, istasyon: { id: number; ad: string }): TezgahUyumu {
  if (tezgah.istasyonId === null) {
    return { engel: null, uyari: `${tezgah.ad} tezgâhının istasyonu tanımlı değil; iş emrinin istasyonuyla (${istasyon.ad}) karşılaştırılamadı.` };
  }
  if (tezgah.istasyonId === istasyon.id) return { engel: null, uyari: null };
  return { engel: `${tezgah.ad} iş emrinin istasyonunda (${istasyon.ad}) değil. Tezgâhı değiştirin ya da iş emrinin istasyonunu düzeltin.`, uyari: null };
}
