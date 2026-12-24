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
  // Sürebilir: bitmedi, iptal ya da arşiv değil.
  acik: boolean;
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
  // Son adımı bitmeden iptal edildi: ondan bitmiş parça çıkmamıştır.
  yarimKaldi: boolean;
}

// Emre sabitlenen öğe (rota, parça çizimi) emrin revizyonuyla karşılaştırılır. Yeni rota değişiklik emrinden önce yürürlüğe girmiş olabilir:
// o rota yürürlükteyken açılan emir baştan yenidir. Rota yürürlüğe girmeden yapılan iş, emir sonradan geçirilse de eskidir. Sabitlenmeyen (NC, kontrol planı, PFMEA, markalama, model)
// yayından sonra başlayan işte yenidir. Yeni revizyonu henüz yayınlanmamış çizimle üretim yapılamaz: hep eski.
export type KanitOgesi =
  // yururluk: revizyonun yürürlüğe alındığı an; hiç alınmadıysa null.
  | { tip: 'rota'; yeniId: number; rotaIdleri: ReadonlyMap<number, number>; yururluk: ReadonlyMap<number, string | null> }
  // yayin: revizyonun yayınlandığı an.
  | { tip: 'cizim'; yeniId: number; siralar: ReadonlyMap<number, number>; yayin: ReadonlyMap<number, string | null> }
  | { tip: 'zaman' }
  | { tip: 'yayinlanmadi' };

export const SABITLENEN_OGELER: readonly OgeTuru[] = ['rota', 'cizim'];

export const sonraMi = (an: string, esik: string): boolean => Date.parse(an) >= Date.parse(esik);

// Yeni rotayı ya da çizimi taşıyan emrin yayından önce yapılmış işi hangi revizyonla yapıldı. Revizyon yürürlüğe girdikten sonra ama yayından önce yapılmış
// iş, emir daha önce açıldıysa geçişten önce de sonra da olabilir: geçiş anı kayıtlı değildir.
function oncekiIsinRevizyonu(yururluk: string | null | undefined, e: Pick<UretimIzi, 'acilma' | 'sonBitenBaslama'>): RevizyonHali {
  if (yururluk == null || e.sonBitenBaslama === null) return 'bilinmiyor';
  if (sonraMi(e.acilma, yururluk)) return 'yeni';
  return sonraMi(e.sonBitenBaslama, yururluk) ? 'bilinmiyor' : 'eski';
}

export function ogeHali(o: KanitOgesi, e: Pick<UretimIzi, 'rotaRevizyonId' | 'cizimRevizyonId' | 'acilma' | 'sonBitenBaslama'>, yayindanSonra: boolean | null): RevizyonHali {
  switch (o.tip) {
    case 'rota': {
      const kendi = e.rotaRevizyonId === null ? undefined : o.rotaIdleri.get(e.rotaRevizyonId);
      const yeni = o.rotaIdleri.get(o.yeniId);
      if (e.rotaRevizyonId === null || kendi === undefined || yeni === undefined) return 'bilinmiyor';
      if (kendi !== yeni) return 'ilgisiz';
      // Aynı rotada sonradan açılan revizyon değişikliği de taşır.
      if (e.rotaRevizyonId < o.yeniId) return 'eski';
      return yayindanSonra === false ? oncekiIsinRevizyonu(o.yururluk.get(e.rotaRevizyonId), e) : 'yeni';
    }
    case 'cizim': {
      const kendi = e.cizimRevizyonId === null ? undefined : o.siralar.get(e.cizimRevizyonId);
      const yeni = o.siralar.get(o.yeniId);
      if (e.cizimRevizyonId === null || kendi === undefined || yeni === undefined) return 'bilinmiyor';
      if (kendi < yeni) return 'eski';
      // Sabitlenen çizim değişmez, ama çizimsiz açılan emre işi bittikten sonra da yazılabilir (3755).
      return yayindanSonra === false ? oncekiIsinRevizyonu(o.yayin.get(e.cizimRevizyonId), e) : 'yeni';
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

// Son ürünün içine parçası girmiş olabilecek bileşen emirleri.
export const uretilenBilesenler = (bilesenler: readonly UretimIzi[]): UretimIzi[] => bilesenler.filter((b) => b.sonBitenBaslama !== null && !b.yarimKaldi);

// Son ürünün serisinde bütün kalemler: son ürünün kendi kalemi emrinden, bileşen kalemi son ürüne bağlı bileşen emrinden okunur. Hiç
// üretilmemiş ya da yarım kalmış (iptal edilmiş) bileşen emrinden parça gelmemiştir, sayılmaz; hiç kalmazsa bileşen stoktandır ve revizyonu bilinmez.
export function sonUrunHali(kalemler: readonly KanitKalemi[], e: UretimIzi, bilesenler: readonly UretimIzi[], markalamaSonra: boolean, yayin: string): RevizyonHali {
  const uretilen = uretilenBilesenler(bilesenler);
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
export const gecirilmedi = (karar: EmirKarari | undefined, ogeler: readonly KanitOgesi[], e: UretimIzi): Gecirilmedi =>
  (karar?.kod === 'kalanlari_gecir' ? eskideKalis(ogeler, e) : null);
// Emrin eski revizyonu artık değişebilir mi: eski çizim hiçbir emirde değişmez, bölünmüş ya da bitmiş emrin rotası da değişmez.
export function eskideKalis(ogeler: readonly KanitOgesi[], e: UretimIzi): Gecirilmedi {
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
// Kapanış kaydında satır sınırı yok; liste yine de sınırlı dursun.
const KAYIT_EMIR_SINIRI = 50;
export function emirListesi(nolar: readonly string[], sinir: number = EMIR_SINIRI): string {
  const tekil = [...new Set(nolar)].sort((a, b) => a.localeCompare(b, 'tr'));
  const artan = tekil.length - sinir;
  return `${tekil.slice(0, sinir).join(', ')}${artan > 0 ? ` ve ${artan} emir daha` : ''}`;
}

type SeriSonucu = 'uyumlu' | 'uyumsuz' | 'bilinmiyor';

// DY-31, seri geçerliliği: DY-16 kuralı emrin en küçük ve en büyük serisine uygulanır; ikisi uyuyorsa aradakiler de uyar.
export function seriGrubuUyumu(o: SeriOzeti, hal: RevizyonHali, ilkSeri: number, sapmali: boolean): SeriSonucu {
  if (hal === 'ilgisiz') return 'uyumlu';
  // Yayından önce markalanmış ve sınırın altındaki seri değişiklikten öncedir; emrin revizyonu ne olursa olsun uyar.
  if (hal !== 'eski' && !o.sonra && o.enBuyukSira < ilkSeri) return 'uyumlu';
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

// kilitli: serinin emri eski revizyonda ve bu artık değiştirilemez; koşul kendiliğinden tamamlanamaz, yönetici gerekçeyle aşabilir (DY-29).
// suruyor: serinin emri ya da bileşen emri açık; bilinmeyen revizyon iş bitince ya da emre yazılınca belli olabilir, beklenir.
export function uyumsuzSeriKosulu(sonuclar: readonly { emirNo: string; sonuc: SeriSonucu; gecirilmedi?: Gecirilmedi; kilitli?: boolean; suruyor?: boolean }[]): KosulSonucu {
  const nolar = (s: SeriSonucu) => sonuclar.filter((x) => x.sonuc === s).map((x) => x.emirNo);
  const uyumsuz = nolar('uyumsuz');
  const bilinmeyen = nolar('bilinmiyor');
  const beklenen = sonuclar.some((x) => x.sonuc === 'bilinmiyor' && x.suruyor === true);
  const bilinmeyenKaydi = `Hangi revizyonla yapıldığı bilinmeyen seri: ${emirListesi(bilinmeyen, KAYIT_EMIR_SINIRI)}`;
  if (uyumsuz.length > 0) {
    const eskide = (g: Gecirilmedi) => sonuclar.filter((x) => x.sonuc === 'uyumsuz' && x.gecirilmedi === g).map((x) => x.emirNo);
    const [gecer, gecmez] = [eskide('gecirilebilir'), eskide('gecirilemez')];
    const yol = [
      ...(gecer.length === 0 ? [] : [` Kararı "yeni revizyona geçir" olan emrin rotası hâlâ eski (${emirListesi(gecer)}); emre yenisini geçirin.`]),
      ...(gecmez.length === 0 ? [] : [` Kararı "yeni revizyona geçir" olan emrin revizyonu artık değiştirilemez (${emirListesi(gecmez)}); kalan adedi yeni emirle üretin, eski revizyonlu seri hurdaya ayrılmadan koşul tamamlanmaz.`]),
    ].join('');
    return {
      durum: 'eksik', ayrinti: `Geçerliliğe uymayan seri var: ${emirListesi(uyumsuz)}.${yol}`,
      asilabilir: !beklenen && sonuclar.every((x) => x.sonuc !== 'uyumsuz' || x.kilitli === true),
      kayit: `Geçerliliğe uymayan seri: ${emirListesi(uyumsuz, KAYIT_EMIR_SINIRI)}${bilinmeyen.length > 0 ? `; ${bilinmeyenKaydi}` : ''}`,
    };
  }
  if (bilinmeyen.length > 0) return { durum: 'bilinmiyor', ayrinti: `Hangi revizyonla yapıldığı bilinmeyen seri var: ${emirListesi(bilinmeyen)}.`, asilabilir: !beklenen, kayit: bilinmeyenKaydi };
  return { durum: 'tamam', ayrinti: null };
}

// DY-32: seri geçerliliğinde sınırdan başlayan sağlam bir seri yeni revizyonla ve emri bitmiş olmalı.
export function seriUretimKosulu(gruplar: readonly { ozet: SeriOzeti; hal: RevizyonHali; bitti: boolean; suruyor?: boolean }[], ilkSeri: number): KosulSonucu {
  const adaylar = gruplar.filter((g) => g.ozet.malzemeSayaci && (g.ozet.saglamEnBuyukSira ?? 0) >= ilkSeri);
  if (adaylar.some((g) => g.hal === 'yeni' && g.bitti)) return { durum: 'tamam', ayrinti: null };
  if (adaylar.some((g) => g.hal === 'yeni')) return { durum: 'eksik', ayrinti: 'Yeni revizyonlu serinin üretim emri bitmedi.' };
  if (adaylar.some((g) => g.hal === 'bilinmiyor')) {
    return { durum: 'bilinmiyor', ayrinti: 'Serilerin hangi revizyonla yapıldığı kayıtlı değil.', asilabilir: !adaylar.some((g) => g.hal === 'bilinmiyor' && g.suruyor === true) };
  }
  return { durum: 'eksik', ayrinti: `${ilkSeri} ve sonrası seri yeni revizyonla henüz markalanmadı.` };
}

// Tarih ve tüm geçerliliğinde değişikliğin en az bir parçasında yeni revizyonla biten operasyon yeter.
export function operasyonUretimKosulu(kanitlar: readonly (boolean | null)[]): KosulSonucu {
  if (kanitlar.includes(true)) return { durum: 'tamam', ayrinti: null };
  if (kanitlar.includes(null)) return { durum: 'bilinmiyor', ayrinti: 'Biten işlerin hangi revizyonla yapıldığı kayıtlı değil.', asilabilir: true };
  return { durum: 'eksik', ayrinti: 'Yeni revizyonla biten operasyon yok.' };
}
