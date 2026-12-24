import type { Gecerlilik, KararKodu, OgeTuru } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { seriUyumu } from './kurallar.ts';
import type { KosulSonucu } from './kurallar.ts';

// DY-31 ve DY-32: kapanışın seri ve üretim kanıtı. Üretim emri, revizyon ve seri kayıtları çağırandan gelir; burada veritabanı ve saat yok.

// Emrin değişen öğeye göre hâli. 'ilgisiz': emir başka bir rotayla açılmış, değişiklik ona dokunmuyor.
export type RevizyonHali = 'yeni' | 'eski' | 'ilgisiz' | 'bilinmiyor';

export interface UretimIzi {
  id: number;
  emirNo: string;
  malzemeNo: number;
  bitti: boolean;
  // Partilere dağıtılmış ana emir: serisi onda kalabilir, üretim kanıtı partilerindendir.
  ustKayit: boolean;
  // Rota değişikliği bu emre geçirilebilir mi: açık ve bölünmemiş emir. Emre sabitlenen çizim hiçbir emirde değişmez (3755).
  rotasiDegisir: boolean;
  acilma: string;
  baslamaGunu: string | null;
  rotaRevizyonId: number | null;
  cizimRevizyonId: number | null;
  // Sağlam adetle biten adımların en son başlayanının başlama anı; biten adım yoksa null.
  sonBitenBaslama: string | null;
}

// Emre sabitlenen öğe (rota, parça çizimi) emrin revizyonuyla karşılaştırılır; yayından önce bitmiş iş emir sonradan yeni rotaya geçirilse
// de eskidir. Sabitlenmeyen (NC, kontrol planı, PFMEA, markalama, model)
// yayından sonra başlayan işte yenidir. Yeni revizyonu henüz yayınlanmamış çizimle üretim yapılamaz: hep eski.
export type KanitOgesi =
  | { tip: 'rota'; yeniId: number; rotaIdleri: ReadonlyMap<number, number> }
  | { tip: 'cizim'; yeniId: number; siralar: ReadonlyMap<number, number> }
  | { tip: 'zaman' }
  | { tip: 'yayinlanmadi' };

export const SABITLENEN_OGELER: readonly OgeTuru[] = ['rota', 'cizim'];

export const sonraMi = (an: string, esik: string): boolean => Date.parse(an) >= Date.parse(esik);

export function ogeHali(o: KanitOgesi, e: Pick<UretimIzi, 'rotaRevizyonId' | 'cizimRevizyonId'>, yayindanSonra: boolean | null): RevizyonHali {
  // Emrin revizyonu yeni olsa da işi yayından önce yapılmışsa emir sonradan geçirilmiştir.
  const sabitliYeni: RevizyonHali = yayindanSonra === false ? 'eski' : 'yeni';
  switch (o.tip) {
    case 'rota': {
      const kendi = e.rotaRevizyonId === null ? undefined : o.rotaIdleri.get(e.rotaRevizyonId);
      const yeni = o.rotaIdleri.get(o.yeniId);
      if (e.rotaRevizyonId === null || kendi === undefined || yeni === undefined) return 'bilinmiyor';
      if (kendi !== yeni) return 'ilgisiz';
      // Aynı rotada sonradan açılan revizyon değişikliği de taşır.
      return e.rotaRevizyonId >= o.yeniId ? sabitliYeni : 'eski';
    }
    case 'cizim': {
      const kendi = e.cizimRevizyonId === null ? undefined : o.siralar.get(e.cizimRevizyonId);
      const yeni = o.siralar.get(o.yeniId);
      return kendi === undefined || yeni === undefined ? 'bilinmiyor' : kendi >= yeni ? sabitliYeni : 'eski';
    }
    case 'zaman': return yayindanSonra === null ? 'bilinmiyor' : yayindanSonra ? 'yeni' : 'eski';
    case 'yayinlanmadi': return 'eski';
  }
}

// Emir ancak bütün değişen öğelerde yeniyse yenidir; öğesi yazılmamış kalemde yayın anı ölçüdür.
export function birlesikHal(haller: readonly RevizyonHali[]): RevizyonHali {
  if (haller.includes('eski')) return 'eski';
  if (haller.includes('bilinmiyor')) return 'bilinmiyor';
  return haller.includes('yeni') ? 'yeni' : 'ilgisiz';
}
export const kalemHali = (ogeler: readonly KanitOgesi[], e: UretimIzi, yayindanSonra: boolean | null): RevizyonHali =>
  birlesikHal((ogeler.length === 0 ? [{ tip: 'zaman' as const }] : ogeler).map((o) => ogeHali(o, e, yayindanSonra)));

export interface KanitKalemi {
  kalemId: number;
  malzemeId: number;
  // Yeni parça numarası alan kalemde yeni kartın kimliği; kart açılmadıysa null.
  yeniParca: { malzemeId: number | null } | null;
  ogeler: readonly KanitOgesi[];
}

// Emrin işi yayından sonra mı yapıldı; biten adımı yoksa bilinmez.
const isSonraMi = (e: UretimIzi, yayin: string): boolean | null => (e.sonBitenBaslama === null ? null : sonraMi(e.sonBitenBaslama, yayin));
// Yayından önce markalanan seri eskidir. Sonra markalananda ölçü markalama değil işin anıdır: eski işin serisi geç markalanabilir.
export const seriIsiSonraMi = (sonra: boolean, e: UretimIzi, yayin: string): boolean | null => (sonra ? isSonraMi(e, yayin) : false);

// Son ürünün serisinde bütün kalemler: son ürünün kendi kalemi emrinden, bileşen kalemi son ürüne bağlı bileşen emrinden okunur. Hiç
// üretilmemiş (iptal edilmiş) bileşen emrinden parça gelmemiştir, sayılmaz; hiç kalmazsa bileşen stoktandır ve revizyonu bilinmez.
export function sonUrunHali(kalemler: readonly KanitKalemi[], e: UretimIzi, bilesenler: readonly UretimIzi[], markalamaSonra: boolean, yayin: string): RevizyonHali {
  const uretilen = bilesenler.filter((b) => b.sonBitenBaslama !== null);
  return birlesikHal(kalemler.map((k): RevizyonHali => {
    const yeniId = k.yeniParca?.malzemeId ?? null;
    if (k.yeniParca !== null && e.malzemeNo === yeniId) return 'yeni';
    if (k.malzemeId === e.malzemeNo) return k.yeniParca === null ? kalemHali(k.ogeler, e, seriIsiSonraMi(markalamaSonra, e, yayin)) : 'eski';
    const eskiler = uretilen.filter((b) => b.malzemeNo === k.malzemeId);
    const yeniler = yeniId === null ? [] : uretilen.filter((b) => b.malzemeNo === yeniId);
    if (eskiler.length + yeniler.length === 0) return 'bilinmiyor';
    return birlesikHal([...yeniler.map(() => 'yeni' as const), ...eskiler.map((b) => (k.yeniParca === null ? kalemHali(k.ogeler, b, isSonraMi(b, yayin)) : 'eski' as const))]);
  }));
}

// "Kalanları yeni revizyona geçir" kararı rotayı ve çizimi emre kendiliğinden geçirmez; geçirilmeyen emrin serisi uyumsuz kalır. Satır
// yapılabilecek işi söylesin diye geçirilemeyen emir ayrılır.
export type Gecirilmedi = 'gecirilebilir' | 'gecirilemez' | null;
export function gecirilmedi(karar: EmirKarari | undefined, ogeler: readonly KanitOgesi[], e: UretimIzi): Gecirilmedi {
  if (karar?.kod !== 'kalanlari_gecir') return null;
  const eskide = (tip: 'rota' | 'cizim') => ogeler.some((o) => o.tip === tip && ogeHali(o, e, null) === 'eski');
  if (eskide('cizim')) return 'gecirilemez';
  return eskide('rota') ? (e.rotasiDegisir ? 'gecirilebilir' : 'gecirilemez') : null;
}

// DY-32: kalemin parçası yeni revizyonla üretildi mi: sağlam adetle biten en az bir adım. Yeni parça numarasının her üretimi yenidir.
// Biten iş var ama revizyonu bilinmiyorsa null.
export function kalemUretimKaniti(k: KanitKalemi, izler: readonly UretimIzi[], yayin: string): boolean | null {
  if (k.yeniParca !== null) {
    const yeniId = k.yeniParca.malzemeId;
    return yeniId !== null && izler.some((e) => !e.ustKayit && e.malzemeNo === yeniId && e.sonBitenBaslama !== null);
  }
  const haller = izler.flatMap((e) => (e.ustKayit || e.malzemeNo !== k.malzemeId || e.sonBitenBaslama === null ? []
    : [kalemHali(k.ogeler, e, isSonraMi(e, yayin))]));
  if (haller.includes('yeni')) return true;
  return haller.includes('bilinmiyor') ? null : false;
}

// Emrin markalanmış serilerinin özeti (hurda hariç), eşik anından öncesi ve sonrası ayrı satır.
export interface SeriOzeti {
  uretimEmriId: number;
  sonra: boolean;
  enKucukSira: number;
  enBuyukSira: number;
  saglamEnBuyukSira: number | null;
  // Seri sırası malzeme başına mı sayılıyor; emir ya da yıl başına sayaçta aynı sıra birden çok kez geçer.
  malzemeSayaci: boolean;
}

export interface EmirKarari { kod: KararKodu; verilme: string }
// Bu kararlardan sonra emrin eski revizyonla bitmesi kabul edilmiştir.
const ESKIYLE_KABUL: readonly KararKodu[] = ['eskiyle_tamamla', 'eskiyle_tamamla_sapma', 'islem_yok', 'eski_yedek'];

// Serilerin ayrıldığı an: kararı verilmiş emirde karar, öbürlerinde yayın.
export const seriEsigi = (karar: EmirKarari | undefined, yayin: string): string => karar?.verilme ?? yayin;

// Seri geçerliliği dışında emrin eşikten sonraki serilerinden yeni revizyon beklenir mi. Karar bekleyen emir kararlar koşulundadır.
export function yeniBeklenir(
  g: Exclude<Gecerlilik, { tur: 'seri' }>, e: UretimIzi, karar: EmirKarari | undefined, kararBekliyor: boolean, yayin: string,
): boolean {
  if (kararBekliyor) return false;
  if (karar !== undefined) return !ESKIYLE_KABUL.includes(karar.kod);
  if (g.tur === 'tarih') return e.baslamaGunu !== null && e.baslamaGunu >= g.tarih;
  return sonraMi(e.acilma, yayin);
}

const EMIR_SINIRI = 3;
export function emirListesi(nolar: readonly string[]): string {
  const tekil = [...new Set(nolar)].sort((a, b) => a.localeCompare(b, 'tr'));
  const artan = tekil.length - EMIR_SINIRI;
  return `${tekil.slice(0, EMIR_SINIRI).join(', ')}${artan > 0 ? ` ve ${artan} emir daha` : ''}`;
}

type SeriSonucu = 'uyumlu' | 'uyumsuz' | 'bilinmiyor';

// DY-31, seri geçerliliği: DY-16 kuralı emrin en küçük ve en büyük serisine uygulanır; ikisi uyuyorsa aradakiler de uyar.
export function seriGrubuUyumu(o: SeriOzeti, hal: RevizyonHali, ilkSeri: number, sapmali: boolean): SeriSonucu {
  if (hal === 'ilgisiz') return 'uyumlu';
  // Yayından önce markalanmış ve sınırın altındaki seri eskidir; emirde revizyon yazmasa da uyar.
  if (hal === 'bilinmiyor' && !o.sonra && o.enBuyukSira < ilkSeri) return 'uyumlu';
  if (!o.malzemeSayaci && !sapmali) return 'bilinmiyor';
  const yeniRevizyonla = hal === 'bilinmiyor' ? null : hal === 'yeni';
  const haller = [o.enKucukSira, o.enBuyukSira].map((seri) => seriUyumu({ sapmali, ilkSeri, seri, yeniRevizyonla }));
  return haller.includes('uyumsuz') ? 'uyumsuz' : haller.includes('bilinmiyor') ? 'bilinmiyor' : 'uyumlu';
}

// DY-31, tarih ve tüm geçerliliği: yeni revizyon beklenen emirde eşikten sonra markalanan seri yeni revizyonla olmalı.
export function emirSerisiUyumu(o: SeriOzeti, hal: RevizyonHali, beklenir: boolean): SeriSonucu {
  if (!o.sonra || !beklenir || hal === 'yeni' || hal === 'ilgisiz') return 'uyumlu';
  return hal === 'eski' ? 'uyumsuz' : 'bilinmiyor';
}

export function uyumsuzSeriKosulu(sonuclar: readonly { emirNo: string; sonuc: SeriSonucu; gecirilmedi?: Gecirilmedi }[]): KosulSonucu {
  const nolar = (s: SeriSonucu) => sonuclar.filter((x) => x.sonuc === s).map((x) => x.emirNo);
  const uyumsuz = nolar('uyumsuz');
  if (uyumsuz.length > 0) {
    const eskide = (g: Gecirilmedi) => sonuclar.filter((x) => x.sonuc === 'uyumsuz' && x.gecirilmedi === g).map((x) => x.emirNo);
    const [gecer, gecmez] = [eskide('gecirilebilir'), eskide('gecirilemez')];
    const yol = [
      ...(gecer.length === 0 ? [] : [` Kararı "yeni revizyona geçir" olan emrin rotası hâlâ eski (${emirListesi(gecer)}); emre yenisini geçirin.`]),
      ...(gecmez.length === 0 ? [] : [` Kararı "yeni revizyona geçir" olan emrin revizyonu artık değiştirilemez (${emirListesi(gecmez)}); kalan adedi yeni emirle üretin, eski revizyonlu seri hurdaya ayrılmadan koşul tamamlanmaz.`]),
    ].join('');
    return { durum: 'eksik', ayrinti: `Geçerliliğe uymayan seri var: ${emirListesi(uyumsuz)}.${yol}` };
  }
  const bilinmeyen = nolar('bilinmiyor');
  if (bilinmeyen.length > 0) return { durum: 'bilinmiyor', ayrinti: `Hangi revizyonla yapıldığı bilinmeyen seri var: ${emirListesi(bilinmeyen)}.` };
  return { durum: 'tamam', ayrinti: null };
}

// DY-32: seri geçerliliğinde sınırdan başlayan sağlam bir seri yeni revizyonla ve emri bitmiş olmalı.
export function seriUretimKosulu(gruplar: readonly { ozet: SeriOzeti; hal: RevizyonHali; bitti: boolean }[], ilkSeri: number): KosulSonucu {
  const adaylar = gruplar.filter((g) => g.ozet.malzemeSayaci && (g.ozet.saglamEnBuyukSira ?? 0) >= ilkSeri);
  if (adaylar.some((g) => g.hal === 'yeni' && g.bitti)) return { durum: 'tamam', ayrinti: null };
  if (adaylar.some((g) => g.hal === 'yeni')) return { durum: 'eksik', ayrinti: 'Yeni revizyonlu serinin üretim emri bitmedi.' };
  if (adaylar.some((g) => g.hal === 'bilinmiyor')) return { durum: 'bilinmiyor', ayrinti: 'Serilerin hangi revizyonla yapıldığı kayıtlı değil.' };
  return { durum: 'eksik', ayrinti: `${ilkSeri} ve sonrası seri yeni revizyonla henüz markalanmadı.` };
}

// Tarih ve tüm geçerliliğinde değişikliğin en az bir parçasında yeni revizyonla biten operasyon yeter.
export function operasyonUretimKosulu(kanitlar: readonly (boolean | null)[]): KosulSonucu {
  if (kanitlar.includes(true)) return { durum: 'tamam', ayrinti: null };
  if (kanitlar.includes(null)) return { durum: 'bilinmiyor', ayrinti: 'Biten işlerin hangi revizyonla yapıldığı kayıtlı değil.' };
  return { durum: 'eksik', ayrinti: 'Yeni revizyonla biten operasyon yok.' };
}
