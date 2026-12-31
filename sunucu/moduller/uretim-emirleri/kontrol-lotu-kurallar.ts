// 5682: kalite operasyonunun parçası kontrol lotlarına bölünür; her lot ayrı muayene edilir ve ayrı karar alır. Lot numarası operasyonda bir kez
// kullanılır: bağlantısı kesik terminalin eski lota yazdığı sayım, sonradan açılan başka lota düşmesin.
// Terminal paketinde lot numarası plandaki payın yerinde durur; plan payı bu sayıya ulaşmaz, ikisi karışmaz.
export const ILK_KONTROL_LOTU_NO = 1001;
export const kontrolLotuNumarasiMi = (no: number | null | undefined): no is number => typeof no === 'number' && no >= ILK_KONTROL_LOTU_NO;
export const KONTROL_LOTU_ILETILERI = {
  lotsuz: 'Bu operasyon kontrol lotlarına bölündü; kaydı lotun kartından girin.',
  lotKapandi: 'Bu kontrol lotu artık yok: operasyonun lotları birleştirildi ya da değişti. Kaydı işin bugünkü kartından girin.',
} as const;
export const lotlardanAzIletisi = (enCok: number): string =>
  enCok > 0 ? `Kontrol lotu karara bağlanmış parça ayrılamaz; en çok ${String(enCok)} adet ayrılabilir.` : 'Kontrol lotlarının hepsi karara bağlandı; adet ayrılamaz.';

export const lottaYokIletisi = (adet: number, sayilmis: boolean): string =>
  sayilmis ? `Bu kontrol lotunda sayılmış ${String(adet)} parça var; daha çoğu ayrılamaz.` : `Bu kontrol lotunda sayılmamış ${String(adet)} parça kaldı; daha çoğu ayrılamaz.`;

export const siradakiLotNo = (kullanilan: readonly number[]): number => Math.max(ILK_KONTROL_LOTU_NO - 1, ...kullanilan) + 1;

export interface DengelenenLot { no: number; adet: number; kararli: boolean; sayilan: number }
const ayrilabilir = (l: DengelenenLot): number => (l.kararli ? 0 : Math.max(0, l.adet - l.sayilan));
export const lotlardanAyrilabilir = (lotlar: readonly DengelenenLot[]): number => lotlar.reduce((t, l) => t + ayrilabilir(l), 0);

// Operasyonun adedi lotların dışındaki bir nedenle değişince (iş bölünür, kolu geri katılır, önceki operasyonda hurda çıkar) lotlar ona uyar:
// karara bağlanmış lotun ve sayılmış parçanın adedi değişmez. Azalma sondan alınır; karşılanamayan kısım `eksik` döner. Artış karar
// verilmemiş son lota, yoksa yeni lota yazılır. Adedi 0 olan lot kapanır.
export function lotlariDengele(lotlar: readonly DengelenenLot[], adet: number, yeniNo: number): { lotlar: { no: number; adet: number }[]; eksik: number } {
  const sonuc = lotlar.map((l) => ({ ...l }));
  let fark = adet - sonuc.reduce((t, l) => t + l.adet, 0);
  if (fark > 0) {
    const son = sonuc.findLast((l) => !l.kararli);
    if (son === undefined) sonuc.push({ no: yeniNo, adet: fark, kararli: false, sayilan: 0 });
    else son.adet += fark;
    fark = 0;
  }
  for (const l of [...sonuc].reverse()) {
    const dusen = Math.min(-fark, ayrilabilir(l));
    if (dusen <= 0) continue;
    l.adet -= dusen;
    fark += dusen;
    const onceki = sonuc.findLast((o) => o !== l && !o.kararli && o.adet > 0 && sonuc.indexOf(o) < sonuc.indexOf(l));
    if (fark === 0 && l.adet === 1 && l.sayilan === 0 && onceki !== undefined) {
      onceki.adet += 1;
      l.adet = 0;
    }
  }
  return { lotlar: sonuc.map(({ no, adet: a }) => ({ no, adet: a })), eksik: fark === 0 ? 0 : -fark };
}

// Ret, lotun adedi kadar parçayı istasyonda duranlardan kırmızıya alır; stok hangi parçanın hangi lottan olduğunu bilmez. Lotun parçası
// gelmeden karar verilirse öteki lotun kabul edilmiş ama sayılmamış parçası kırmızıya geçerdi. duran: istasyondaki serbest parça ve
// yeniden sunulan lotun kendi kırmızısı; stokta izlenmeyen işte null.
export function lotunEksikParcasi(g: { duran: number | null; otekiKabulSayilmamis: number; buLotSayilmamis: number }): number {
  return g.duran === null ? 0 : Math.max(0, g.otekiKabulSayilmamis + g.buLotSayilmamis - g.duran);
}

// Lotun bugünkü hâli. adet: hatalı ayrılanı da taşıyan bütün adet, plandaki payınki gibi; ayrilan kola gitmiştir ve yalnız kendi lotundan
// düşer. Operasyonun adedi başka nedenle değiştiyse fark lotlariDengele kuralıyla dağıtılır.
// kabul: son kararı kabul olan lot.
export interface KontrolLotuKaydi { kararli: boolean; kabul: boolean; saglam: number; hurda: number }
export interface KontrolLotuHali { no: number; sira: number; toplam: number; adet: number; ayrilan: number; kararli: boolean; kabul: boolean; saglam: number; hurda: number }
export function lotlarinHali(
  g: { lotlar: readonly { no: number; adet: number }[]; ayrilanlar: ReadonlyMap<number, number>; durumlar: ReadonlyMap<number, KontrolLotuKaydi>; hedef: number; yeniNo: number },
): { lotlar: KontrolLotuHali[]; eksik: number; ayrilabilir: number } {
  const ayrilan = (no: number): number => g.ayrilanlar.get(no) ?? 0;
  const kayit = (no: number): KontrolLotuKaydi => g.durumlar.get(no) ?? { kararli: false, kabul: false, saglam: 0, hurda: 0 };
  const dengelenen = (l: { no: number; adet: number }): DengelenenLot => ({ ...l, kararli: kayit(l.no).kararli, sayilan: kayit(l.no).saglam + kayit(l.no).hurda });
  const net = g.lotlar.map((l) => dengelenen({ no: l.no, adet: Math.max(0, l.adet - ayrilan(l.no)) }));
  const { lotlar, eksik } = lotlariDengele(net, g.hedef, g.yeniNo);
  const duran = lotlar.map((l) => ({ ...l, ayrilan: ayrilan(l.no) })).filter((l) => l.adet + l.ayrilan > 0);
  return {
    lotlar: duran.map((l, i) => ({ no: l.no, sira: i + 1, toplam: duran.length, adet: l.adet + l.ayrilan, ayrilan: l.ayrilan, ...kayit(l.no) })), eksik,
    ayrilabilir: lotlardanAyrilabilir(lotlar.map(dengelenen)),
  };
}
// Hatalı ayrılan parça kendi lotundan çıkar; lotta olandan çoğu ötekinden eksilirdi.
export function lottanAyirmaIhlali(l: KontrolLotuHali, adet: number, saglamdan: boolean): string | null {
  const enCok = Math.max(0, saglamdan ? l.saglam : l.adet - l.ayrilan - l.saglam - l.hurda);
  return adet <= enCok ? null : lottaYokIletisi(enCok, saglamdan);
}
export const lottaSayilmamis = (l: KontrolLotuHali): number => Math.max(0, l.adet - l.ayrilan - l.saglam - l.hurda);
