// 5511: sayımın ve hurdanın girdisi, sırası gelen satırların hangisinden önce alınır (saf).
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';

export const kullanilabilirMi = (k: KaliteDurumu): boolean => k === 'serbest' || k === 'sartli';
const KALITE_SIRASI: Record<KaliteDurumu, number> = { serbest: 0, sartli: 0, karar_bekliyor: 1, red: 2 };

interface Satir { konumId: number; partiId: number | null; partiEmriId: number | null; kaliteDurumu: KaliteDurumu; kendi?: true }
// katilanlar: işe birleşmiş kollar. okutulan: kişinin bu sayımda okuttuğu lotun partileri; baslatilan: kişinin işi başlatırken okuttuğu lotlarınki. Sistemin
// istasyonda kendisinin bulduğu lot ikisine de girmez. isinNeti: yalnız işin oraya bıraktığının alındığı yer mi.
export interface AlanIs { uretimEmriId: number; katilanlar: readonly number[]; hamMadde: boolean; okutulan: readonly number[]; baslatilan: readonly number[]; isinNeti: (konumId: number) => boolean }

// Birlikte sıralanan satırlar aynı adı alır: söylenmiş lot ve pay. Kişinin söylediği lot öteki lotlarla yer değiştirmez. İşin bütün lotları, birleşmiş kolunki
// de, birdir. Üst işin lotu ayrıdır: kol kendi kusurlusunu bitirmeden üstün sağlamına geçmez. Hiçbir işe ayrılmamış ham madde işinkiyle birdir: sağlamı
// istasyonda dururken işe verilmiş ama reddedilmiş lot harcanmaz. Emre bağlı olmayan lottaki yarı mamulün işe ayrılmamış sağlamı ise başka işin olabilir;
// kusurlusu yalnız işin payıdır.
const adi = (x: Satir, is: AlanIs): string => {
  const parti = x.partiId ?? 0, soylenen = is.okutulan.includes(parti) ? 'okutulan' : is.baslatilan.includes(parti) ? 'baslatilan' : '';
  const isin = x.partiEmriId === null ? is.hamMadde || x.kendi === true || !kullanilabilirMi(x.kaliteDurumu) || is.isinNeti(x.konumId)
    : x.partiEmriId === is.uretimEmriId || is.katilanlar.includes(x.partiEmriId);
  return `${String(x.konumId)}:${soylenen}:${isin ? 'isin' : x.partiEmriId === null ? 'ayrilmamis' : 'ustun'}`;
};
// Reddedilen ya da kararı beklenen parça, sağlamı dururken işlenmiş sayılmaz: birlikte sıralananlarda önce kullanılabilir olan, sonra kararı bekleyen, en son
// reddedilen alınır. Aynı kalitedekilerin, adların ve yerlerin sırası değişmez.
export function kullanilabilirOnce<T extends Satir>(satirlar: readonly T[], is: AlanIs): T[] {
  if (satirlar.every((x) => kullanilabilirMi(x.kaliteDurumu))) return [...satirlar];
  const adlar = new Map<string, T[]>();
  for (const x of satirlar) adlar.set(adi(x, is), [...(adlar.get(adi(x, is)) ?? []), x]);
  for (const l of adlar.values()) l.sort((a, b) => KALITE_SIRASI[a.kaliteDurumu] - KALITE_SIRASI[b.kaliteDurumu]);
  return satirlar.map((x) => adlar.get(adi(x, is))!.shift()!);
}
// Alt işin kararsız ya da reddedilmiş parçası sona ayrılır, önce kararı beklenen. Kişinin söylediği lot yerinde kalır.
export function altParcaSona<T extends Satir>(satirlar: readonly T[], g: { altIsler: readonly number[]; soylenen: readonly number[] }): { once: T[]; sona: T[] } {
  const sonda = (x: T): boolean => !kullanilabilirMi(x.kaliteDurumu) && x.partiEmriId !== null && g.altIsler.includes(x.partiEmriId) && !g.soylenen.includes(x.partiId ?? 0);
  return { once: satirlar.filter((x) => !sonda(x)), sona: satirlar.filter(sonda).sort((a, b) => KALITE_SIRASI[a.kaliteDurumu] - KALITE_SIRASI[b.kaliteDurumu]) };
}
// Yerinde bulunamayan alt parçanın kararı, alt işin başka yerde duran parçasındandır: önce sağlam, sonra şartlı, kararı beklenen, reddedilen. onceki: aynı
// yoldan daha önce sayılmış olan, yazıldığı kaliteyle; sayımı azaltılan parça sıranın ortasından eksilmiş olabilir. Alt işte karşılığı olmayan sağlam sayılır.
const PAY_SIRASI = ['serbest', 'sartli', 'karar_bekliyor', 'red'] as const;
export function altParcaPaylari(duranlar: readonly { kalite: KaliteDurumu; miktar: bigint }[], onceki: Record<KaliteDurumu, bigint>, eksik: bigint, gelecegi: KaliteDurumu = 'serbest'): { kalite: KaliteDurumu; miktar: bigint }[] {
  const paylar: { kalite: KaliteDurumu; miktar: bigint }[] = [], acik = { serbest: 0n, sartli: 0n, karar_bekliyor: 0n, red: 0n };
  const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
  for (const d of duranlar) acik[d.kalite] += d.miktar;
  // Sağlam sayılıp karşılığı bulunmayan alt işte hiç yoktu, duranı eksiltmez; ötekilerin kalitesi sonradan kararla değişmiştir.
  let atla = 0n, kalan = eksik;
  for (const kalite of PAY_SIRASI) {
    const m = enAz(onceki[kalite], acik[kalite]);
    acik[kalite] -= m;
    if (kalite !== 'serbest') atla += onceki[kalite] - m;
  }
  for (const kalite of PAY_SIRASI) {
    const atlanan = enAz(atla, acik[kalite]), miktar = enAz(kalan, acik[kalite] - atlanan);
    atla -= atlanan; kalan -= miktar;
    if (miktar > 0n) paylar.push({ kalite, miktar });
  }
  return kalan > 0n ? [...paylar, { kalite: gelecegi, miktar: kalan }] : paylar;
}
export function altParcaIletileri(g: { bekleyen: string | null; red: string | null }): string[] {
  return [
    ...(g.bekleyen === null ? [] : [`Alt parçanın ${g.bekleyen} adedi kalite kararını bekliyor; ürün de bekler.`]),
    ...(g.red === null ? [] : [`Alt parçanın ${g.red} adedi reddedilmiş; ürün kırmızı girdi.`]),
  ];
}
// Sayım, kişinin söylemediği sağlam lottan düştü; işe verilmiş uygunsuz lot da istasyonda duruyor. Parçanın hangisinden işlendiğini yalnız sayan bilir.
// okutulur: sayım okutulan karttan düşer. Yan malzemenin kartı sayımda okutulmaz.
export interface UygunsuzLot { ad: string; red: boolean; bekleyen: boolean }
export function uygunsuzMalzemeIletisi(lotlar: readonly UygunsuzLot[], okutulur: boolean): string {
  const durum = [...(lotlar.some((l) => l.red) ? ['reddedilmiş'] : []), ...(lotlar.some((l) => l.bekleyen) ? ['kararı beklenen'] : [])].join(' ya da ');
  return `İstasyonda bu işin ${durum} malzemesi var (${lotlar.map((l) => l.ad).join(', ')}). Parçayı ondan işlediyseniz ${okutulur ? 'sayımı geri alın, malzeme kartını okutup yeniden sayın' : 'kaliteye bildirin'}.`;
}
