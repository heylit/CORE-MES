// 5195: emrin henüz verilmemiş malzemesi, saf. Brüt ihtiyaç dört hanelidir, verilen toplamın üç haneye yukarı yuvarlanmışıdır; hesap
// on binde tam sayıyla ve toplam üzerinden yapılır ki tamamı verilmiş işte yuvarlama artığı kalıp yeniden istenmesin.
export interface KalanSatiri { malzemeNo: number; opNo: number; kalan: number }

const onBinde = (n: number): number => Math.round(n * 10_000);

// Emre verilen, malzemeyi isteyen adımlara op sırasıyla sayılır (stok adimaVerilen kuralı). İhtiyacı aşan verilen başka malzemeyi ve başka emri
// kapatmaz. Tamamı verilmiş adım da 0 kalanla döner: ekran satırları rotanın adımlarıyla sırayla eşler.
export function kalanIhtiyac(ihtiyac: readonly { malzemeNo: number; opNo: number; brut: string }[], verilen: ReadonlyMap<number, number>): KalanSatiri[] {
  const adimlar = new Map<number, Map<number, number>>();
  for (const x of ihtiyac) {
    const m = adimlar.get(x.malzemeNo) ?? new Map<number, number>();
    m.set(x.opNo, (m.get(x.opNo) ?? 0) + Number(x.brut));
    adimlar.set(x.malzemeNo, m);
  }
  const sonuc: KalanSatiri[] = [];
  for (const [malzemeNo, m] of adimlar) {
    let kalanVerilen = Math.max(0, onBinde(verilen.get(malzemeNo) ?? 0));
    for (const [opNo, brut] of [...m].sort(([a], [b]) => a - b)) {
      const gereken = onBinde(brut);
      const dusen = Math.min(kalanVerilen, gereken);
      kalanVerilen -= dusen;
      sonuc.push({ malzemeNo, opNo, kalan: (gereken - dusen) / 10_000 });
    }
  }
  return sonuc;
}
