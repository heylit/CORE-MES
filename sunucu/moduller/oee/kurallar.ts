// OEE kuralları (kart #1330). Saf: veritabanı ve saat yok. Süreler dakika, tutarlar TRY.
import type { OEE_KAYNAKLARI, OeeOlcusu } from '#paylasilan/sozlesme/oee.ts';

const DK_MS = 60_000;

export interface Aralik { bas: number; bit: number }

// OE-01: aralıkların [bas, bit) penceresine düşen süresi (dakika). Takvim aralıkları sıralı ve örtüşmezdir (vardiya sözleşmesi).
export function penceredekiDakika(araliklar: readonly Aralik[], bas: number, bit: number): number {
  let ms = 0;
  for (const a of araliklar) ms += Math.max(0, Math.min(a.bit, bit) - Math.max(a.bas, bas));
  return ms / DK_MS;
}

// Kişinin bir makinedeki payı: o makinedeki yüzdesinin, bütün makine atamalarının yüzde toplamına oranı (OE-05).
// Yüzde zamanın bölüşümüdür: 3 makineye eşit atanmış kişi her makinede 1/3 sayılır. Toplamı sıfır olan kişinin payı yoktur.
export function kisiPaylari(atamalar: readonly { kisiId: number; makineId: number; yuzde: number }[]): Map<number, { kisiId: number; pay: number }[]> {
  const toplam = new Map<number, number>();
  for (const a of atamalar) toplam.set(a.kisiId, (toplam.get(a.kisiId) ?? 0) + a.yuzde);
  const sonuc = new Map<number, { kisiId: number; pay: number }[]>();
  for (const a of atamalar) {
    const t = toplam.get(a.kisiId) ?? 0;
    if (!(t > 0) || !(a.yuzde > 0)) continue;
    sonuc.set(a.makineId, [...(sonuc.get(a.makineId) ?? []), { kisiId: a.kisiId, pay: a.yuzde / t }]);
  }
  return sonuc;
}

export interface SayimAni { an: number; saglam: number; hurda: number; red: number; kararBekleyen: number; standartSaniye: number; suresizSaglam: number }
export interface VardiyaDisi { calismaDk: number; standartDk: number; saglam: number; hurda: number; red: number }
export interface Ayrim {
  ici: Pick<HamOlcu, 'calismaDk' | 'standartDk' | 'saglam' | 'hurda' | 'red' | 'kararBekleyen' | 'suresizSaglam'>;
  disi: VardiyaDisi;
}

// Sıralı ve örtüşmeyen iki aralık listesinin kesişen süresi (ms).
function kesisenMs(a: readonly Aralik[], b: readonly Aralik[]): number {
  let ms = 0;
  for (const x of a) for (const y of b) ms += Math.max(0, Math.min(x.bit, y.bit) - Math.max(x.bas, y.bas));
  return ms;
}

// OE-16 (kullanıcı kararı 644 a): çalışma ve sayım vardiya takvimiyle kesişir; takvim dışında kalan (vardiya dışı, mola, planlı duruş)
// OEE'ye girmez, ayrıca döner. Sayım anı aralığın iki ucu dahil içeridedir: vardiyanın son anında bitirilen parça vardiyanındır.
// Takvim bilinmiyorsa (null) ayrılamaz: hepsi içeride sayılır, planlı süre zaten bilinmediğinden oranlar null kalır.
export function vardiyaIleAyir(plan: readonly Aralik[] | null, kullanimlar: readonly Aralik[], sayimlar: readonly SayimAni[]): Ayrim {
  const toplamMs = kullanimlar.reduce((t, k) => t + Math.max(0, k.bit - k.bas), 0);
  const iciMs = plan === null ? toplamMs : kesisenMs(kullanimlar, plan);
  const iceride = (an: number) => plan === null || plan.some((a) => an >= a.bas && an <= a.bit);
  const ici = { calismaDk: iciMs / DK_MS, standartDk: 0, saglam: 0, hurda: 0, red: 0, kararBekleyen: 0, suresizSaglam: 0 };
  const disi = { calismaDk: (toplamMs - iciMs) / DK_MS, standartDk: 0, saglam: 0, hurda: 0, red: 0 };
  for (const s of sayimlar) {
    const h = iceride(s.an) ? ici : disi;
    h.standartDk += s.standartSaniye / 60;
    h.saglam += s.saglam;
    h.hurda += s.hurda;
    h.red += s.red;
    if (h !== ici) continue;
    ici.kararBekleyen += s.kararBekleyen;
    ici.suresizSaglam += s.suresizSaglam;
  }
  return { ici, disi };
}

// OE-17: pencere sınırına (tesis gece yarısı) tam denk gelen sayım tek pencereye düşer. Sınırda biten vardiya varsa sayım o vardiyanındır
// (OE-16: son anda bitirilen parça vardiyanındır): bitişteki sayım bu pencereye girer, başlangıçtaki önceki pencerenindir. Biten vardiya
// yoksa sayım başlayan pencerenindir. Böylece günlerin toplamı aralığın sonucuna eşittir. Takvim bilinmiyorsa sınırda biten vardiya da yoktur.
export function penceredekiSayimlar<S extends { an: number }>(plan: readonly Aralik[] | null, sayimlar: readonly S[], bas: number, bit: number): S[] {
  const vardiyaBiterMi = (an: number) => plan !== null && plan.some((a) => a.bit === an);
  return sayimlar.filter((s) => {
    if (s.an < bas || s.an > bit) return false;
    if (s.an === bas) return !vardiyaBiterMi(bas);
    if (s.an === bit) return vardiyaBiterMi(bit);
    return true;
  });
}

// Raporlar'ın vardiya süzgeci: vardiya sınırındaki sayım tek vardiyaya düşer. Sınırdan önce plan sürüyorsa biten vardiyanındır (OE-16:
// son anda bitirilen parça vardiyanındır), sürmüyorsa başlayan vardiyanın.
export function vardiyadakiSayimlar<S extends { an: number }>(plan: readonly Aralik[] | null, vardiya: readonly Aralik[], sayimlar: readonly S[]): S[] {
  return sayimlar.filter((s) => {
    const oncesiPlanli = plan !== null && plan.some((a) => a.bas < s.an && a.bit >= s.an);
    return vardiya.some((v) => (s.an > v.bas && s.an < v.bit) || (s.an === v.bit && oncesiPlanli) || (s.an === v.bas && !oncesiPlanli));
  });
}

// Vardiyanın [bas, bit) ile kesişen pencereleri; bitişi başlangıcından büyük olmayan vardiya ertesi güne taşar. gunBaslari pencereden
// önceki günü de içerir: önceki gün başlayan gece vardiyası pencereye taşar.
export function vardiyaPencereleri(vardiya: { baslangic: string; bitis: string }, gunBaslari: readonly number[], bas: number, bit: number): Aralik[] {
  const dakika = (saat: string): number => Number(saat.slice(0, 2)) * 60 + Number(saat.slice(3, 5));
  const uzunluk = (dakika(vardiya.bitis) - dakika(vardiya.baslangic) + 1440) % 1440 || 1440;
  return gunBaslari.map((g) => g + dakika(vardiya.baslangic) * DK_MS).map((b) => ({ bas: b, bit: b + uzunluk * DK_MS })).filter((v) => v.bit >= bas && v.bas <= bit);
}

export interface Iscilik { pay: number; mesaiDk: number | null; saatMaliyeti: number | null }

export interface HamOlcu {
  // false: makinenin iş merkezinde vardiya girilmemiş (OE-22). Üst düzey toplamda her zaman true.
  vardiyaTanimli: boolean;
  planliDk: number | null;
  takvimDk: number;
  calismaDk: number;
  standartDk: number;
  saglam: number;
  hurda: number;
  // Kalite kararıyla reddedilen adet: hurda gibi kalite kaybıdır (OE-15).
  red: number;
  // Kalite kararı bekleyen adet orana girmez; oranın yanında söylenir (4804 a).
  kararBekleyen: number;
  suresizSaglam: number;
  vardiyaDisi: VardiyaDisi;
  kisiPayi: number | null;
  makineMaliyeti: number | null;
  iscilikMaliyeti: number | null;
}

// OE-19: saat ücreti TRY'ye bugünün kuruyla çevrilir (proje maliyetiyle aynı kur); kuru olmayan para biriminde ücret bilinmez (null).
export function saatUcretiTl(birimMaliyet: string, paraBirimi: string, kurlar: ReadonlyMap<string, number>): number | null {
  const kur = kurlar.get(paraBirimi);
  return kur === undefined ? null : Number(birimMaliyet) * kur;
}

// OE-06: makine maliyeti = planlı saat x istasyonun saat maliyeti. Planlı süre ya da maliyet yoksa null.
export function makineMaliyeti(planliDk: number | null, saatMaliyeti: number | null): number | null {
  return planliDk === null || saatMaliyeti === null ? null : (planliDk / 60) * saatMaliyeti;
}

// OE-07: işçilik = makineye atanmış her kişinin mesaisi x payı x saat maliyeti. Ataması olmayan makinenin işçiliği bilinmez (null);
// bir kişinin mesaisi ya da maliyeti bilinmiyorsa toplam da bilinmez.
export function iscilikMaliyeti(kisiler: readonly Iscilik[]): number | null {
  if (kisiler.length === 0) return null;
  let toplam = 0;
  for (const k of kisiler) {
    if (k.mesaiDk === null || k.saatMaliyeti === null) return null;
    toplam += (k.mesaiDk / 60) * k.pay * k.saatMaliyeti;
  }
  return toplam;
}

export const kisiPayiToplami = (kisiler: readonly Iscilik[]): number | null => (kisiler.length === 0 ? null : kisiler.reduce((t, k) => t + k.pay, 0));

// OE-20: çok günlük pencerede atama her gün o gün geçerli olanla sayılır. İşçilik günlerin toplamıdır (gün içinde OE-07); ataması
// olmayan gün işçilik getirmez, hiçbir gün ataması yoksa işçilik bilinmez. Kişi payı günlerin süreyle ağırlıklı ortalamasıdır;
// tek günlük pencerede OE-05 ile aynıdır.
export interface GunlukIscilik { sureDk: number; kisiler: readonly Iscilik[] }
export function donemIsciligi(gunler: readonly GunlukIscilik[]): { kisiPayi: number | null; iscilikMaliyeti: number | null } {
  const atamali = gunler.filter((g) => g.kisiler.length > 0);
  if (atamali.length === 0) return { kisiPayi: null, iscilikMaliyeti: null };
  let maliyet: number | null = 0;
  for (const g of atamali) {
    const m = iscilikMaliyeti(g.kisiler);
    maliyet = maliyet === null || m === null ? null : maliyet + m;
  }
  const sure = gunler.reduce((t, g) => t + g.sureDk, 0);
  const kisiPayi = sure > 0 ? gunler.reduce((t, g) => t + (kisiPayiToplami(g.kisiler) ?? 0) * g.sureDk, 0) / sure : null;
  return { kisiPayi, iscilikMaliyeti: maliyet };
}

const bolum = (pay: number, payda: number | null): number | null => (payda === null || !(payda > 0) ? null : pay / payda);
const yuvarla = (x: number | null, basamak: number): number | null => (x === null ? null : Math.round(x * 10 ** basamak) / 10 ** basamak);

// OE-10 (kullanıcı kararı, 4675): sayımı olup çalışma kaydı hiç olmayan makinede performans, OEE ve TEEP hesaplanmaz, üst toplama girmez.
// Üretimsiz makine (standart 0) eksik sayılmaz: OEE'si gerçek sıfırdır. Çalışma planlı süreden uzunsa kullanılabilirlik %100'ü aşardı;
// bu kayıtta kullanılabilirlik de hesaplanmaz. Çalışma takvimle kesiştiğinden (OE-16) bu kol takvim tutarsızlığına karşı korumadır.
const planliSureEksikMi = (h: Pick<HamOlcu, 'planliDk' | 'calismaDk'>): boolean => h.planliDk !== null && h.calismaDk > h.planliDk;
// OE-22 önce gelir: vardiyası girilmemiş makine veri eksik diye ikinci kez sayılmaz.
export const veriEksikMi = (h: Pick<HamOlcu, 'vardiyaTanimli' | 'planliDk' | 'calismaDk' | 'standartDk'>): boolean =>
  h.vardiyaTanimli && ((h.standartDk > 0 && !(h.calismaDk > 0)) || planliSureEksikMi(h));

// OE-10b (kullanıcı kararı, 4675): hızı (performansı) %100'ü aşan makine toplamda kalır ve "Standart süre yanlış" uyarısı alır. Tesis yanlış
// süreyle şişmesin diye standart süresi, hızı %100 yapan değere (çalışma x kalite) kadar sayılır: %99'dan %101'e geçişte sıçrama olmaz.
type HizGirdisi = Pick<HamOlcu, 'vardiyaTanimli' | 'planliDk' | 'calismaDk' | 'standartDk' | 'saglam' | 'hurda' | 'red'>;
const tamHizDk = (h: HizGirdisi): number => h.calismaDk * (bolum(h.saglam, h.saglam + h.hurda + h.red) ?? 1);
export const standartAsildiMi = (h: HizGirdisi): boolean => h.vardiyaTanimli && !veriEksikMi(h) && h.standartDk > tamHizDk(h) * (1 + 1e-9);
const hiziSinirla = (h: HamOlcu): HamOlcu => (standartAsildiMi(h) ? { ...h, standartDk: tamHizDk(h) } : h);

// OE-02: OEE = sağlam standart süre / planlı süre; kullanılabilirlik = çalışma / planlı; kalite = sağlam / (sağlam + hurda + red) (OE-15);
// performans = OEE / (kullanılabilirlik x kalite). TEEP aynı payın takvim süresine oranıdır (OE-03). Payda yoksa ya da sıfırsa null.
// OE-08: birim maliyet = (makine + işçilik) / sağlam; ikisinden biri bilinmiyorsa ya da sağlam yoksa null.
export function olcuHesapla(h: HamOlcu): OeeOlcusu {
  const veriEksik = veriEksikMi(h);
  const kullanilabilirlik = planliSureEksikMi(h) ? null : bolum(h.calismaDk, h.planliDk);
  const kalite = bolum(h.saglam, h.saglam + h.hurda + h.red);
  const oee = veriEksik ? null : bolum(h.standartDk, h.planliDk);
  const performans = oee === null || kullanilabilirlik === null || kalite === null ? null : bolum(oee, kullanilabilirlik * kalite);
  const birim = h.makineMaliyeti === null || h.iscilikMaliyeti === null ? null : bolum(h.makineMaliyeti + h.iscilikMaliyeti, h.saglam);
  return {
    planliDk: yuvarla(h.planliDk, 1),
    takvimDk: yuvarla(h.takvimDk, 1)!,
    calismaDk: yuvarla(h.calismaDk, 1)!,
    standartDk: yuvarla(h.standartDk, 1)!,
    saglam: h.saglam,
    hurda: h.hurda,
    red: h.red,
    kararBekleyen: h.kararBekleyen,
    suresizSaglam: h.suresizSaglam,
    vardiyaDisi: {
      calismaDk: yuvarla(h.vardiyaDisi.calismaDk, 1)!,
      standartDk: yuvarla(h.vardiyaDisi.standartDk, 1)!,
      saglam: h.vardiyaDisi.saglam,
      hurda: h.vardiyaDisi.hurda,
      red: h.vardiyaDisi.red,
    },
    kullanilabilirlik: yuvarla(kullanilabilirlik, 4),
    veriEksik,
    performans: yuvarla(performans, 4),
    kalite: yuvarla(kalite, 4),
    oee: yuvarla(oee, 4),
    teep: veriEksik || !h.vardiyaTanimli ? null : yuvarla(bolum(h.standartDk, h.takvimDk), 4),
    kisiPayi: yuvarla(h.kisiPayi, 3),
    makineMaliyeti: yuvarla(h.makineMaliyeti, 2),
    iscilikMaliyeti: yuvarla(h.iscilikMaliyeti, 2),
    birimMaliyet: yuvarla(birim, 2),
  };
}

// Makine satırı: performans ve standart süre kayıttaki gibi (yanlışlık görünsün), OEE ve TEEP toplama giren sınırlı değerdir.
export function makineOlcusu(h: HamOlcu): OeeOlcusu & { standartAsildi: boolean } {
  const { oee, teep } = olcuHesapla(hiziSinirla(h));
  return { ...olcuHesapla(h), oee, teep, standartAsildi: standartAsildiMi(h) };
}

const toplaBilinen = (degerler: readonly (number | null)[]): number | null =>
  (degerler.some((d) => d === null) ? null : degerler.reduce<number>((t, d) => t + (d ?? 0), 0));

// OE-04: üst düzey (istasyon, iş merkezi, tesis) makinelerin ham değerlerinin toplamıdır, oranların ortalaması değil.
// Bir makinenin planlı süresi ya da maliyeti bilinmiyorsa üst düzeyde de bilinmez: eksik toplam doğru gibi gösterilmez.
// Verisi eksik makine (OE-10) ve vardiyası girilmemiş makine (OE-22) üst düzeye hiç girmez; standart süresi aşan makine (OE-10b) sınırlı
// süresiyle girer.
export const ortalamayaGirenler = (hamlar: readonly HamOlcu[]): HamOlcu[] => hamlar.filter((h) => h.vardiyaTanimli && !veriEksikMi(h)).map(hiziSinirla);
export function topla(hamlar: readonly HamOlcu[]): HamOlcu {
  const sayi = (f: (h: HamOlcu) => number) => hamlar.reduce((t, h) => t + f(h), 0);
  const paylar = hamlar.map((h) => h.kisiPayi).filter((p): p is number => p !== null);
  return {
    vardiyaTanimli: true,
    planliDk: hamlar.length === 0 ? null : toplaBilinen(hamlar.map((h) => h.planliDk)),
    takvimDk: sayi((h) => h.takvimDk),
    calismaDk: sayi((h) => h.calismaDk),
    standartDk: sayi((h) => h.standartDk),
    saglam: sayi((h) => h.saglam),
    hurda: sayi((h) => h.hurda),
    red: sayi((h) => h.red),
    kararBekleyen: sayi((h) => h.kararBekleyen),
    suresizSaglam: sayi((h) => h.suresizSaglam),
    vardiyaDisi: {
      calismaDk: sayi((h) => h.vardiyaDisi.calismaDk),
      standartDk: sayi((h) => h.vardiyaDisi.standartDk),
      saglam: sayi((h) => h.vardiyaDisi.saglam),
      hurda: sayi((h) => h.vardiyaDisi.hurda),
      red: sayi((h) => h.vardiyaDisi.red),
    },
    kisiPayi: paylar.length === 0 ? null : paylar.reduce((t, p) => t + p, 0),
    makineMaliyeti: hamlar.length === 0 ? null : toplaBilinen(hamlar.map((h) => h.makineMaliyeti)),
    iscilikMaliyeti: hamlar.length === 0 ? null : toplaBilinen(hamlar.map((h) => h.iscilikMaliyeti)),
  };
}

// Maliyet görme yetkisi olmayana tutarlar boş döner (OE-09); oranlar ve süreler aynı kalır.
export const maliyetsiz = <O extends OeeOlcusu>(o: O): O => ({ ...o, makineMaliyeti: null, iscilikMaliyeti: null, birimMaliyet: null });

// Aralık listesini sıralar, örtüşen ve bitişik olanları birleştirir; boş aralık düşer.
export function aralikBirlestir(l: readonly Aralik[]): Aralik[] {
  const s: Aralik[] = [];
  for (const a of [...l].filter((x) => x.bit > x.bas).sort((x, y) => x.bas - y.bas)) {
    const son = s.at(-1);
    if (son !== undefined && a.bas <= son.bit) son.bit = Math.max(son.bit, a.bit);
    else s.push({ ...a });
  }
  return s;
}
export function aralikKesisimi(a: readonly Aralik[], b: readonly Aralik[]): Aralik[] {
  const s: Aralik[] = [];
  for (const x of aralikBirlestir(a)) for (const y of aralikBirlestir(b)) {
    const bas = Math.max(x.bas, y.bas), bit = Math.min(x.bit, y.bit);
    if (bit > bas) s.push({ bas, bit });
  }
  return aralikBirlestir(s);
}
export function aralikFarki(a: readonly Aralik[], b: readonly Aralik[]): Aralik[] {
  const cikan = aralikBirlestir(b);
  const s: Aralik[] = [];
  for (const x of aralikBirlestir(a)) {
    let k = x.bas;
    for (const y of cikan) {
      if (y.bit <= k || y.bas >= x.bit) continue;
      if (y.bas > k) s.push({ bas: k, bit: y.bas });
      k = Math.max(k, y.bit);
    }
    if (x.bit > k) s.push({ bas: k, bit: x.bit });
  }
  return s;
}
// OE-21 (4924): makinenin planlı süresinden duruşa giden kısım, nedeniyle. Makine o sırada başka iş çalıştıysa kayıp değildir. Aynı anda
// duran iki işte süre ilk durana yazılır: nedenlerin toplamı duruş süresidir. En çok beş neden, uzundan kısaya; öbürleri yalnız toplamda.
export const AZAMI_DURUS_NEDENI = 5;
export function durusKayiplari(
  plan: readonly Aralik[] | null, calisma: readonly Aralik[], duruslar: readonly (Aralik & { nedenId: number })[],
): { nedenler: { nedenId: number; dk: number }[]; toplamDk: number } {
  const sureler = new Map<number, number>();
  let sayilan: readonly Aralik[] = aralikBirlestir(calisma);
  for (const d of [...duruslar].sort((a, b) => a.bas - b.bas)) {
    const pay = aralikFarki(plan === null ? [d] : aralikKesisimi([d], plan), sayilan);
    if (pay.length === 0) continue;
    sureler.set(d.nedenId, (sureler.get(d.nedenId) ?? 0) + aralikMsToplami(pay));
    sayilan = aralikBirlestir([...sayilan, ...pay]);
  }
  // Devralınan makinede durdurma ile yeni başlatma arasında kalan saliseler 0,0 dakikadır; satır vermez.
  const nedenler = [...sureler].map(([nedenId, ms]) => ({ nedenId, dk: yuvarla(ms / DK_MS, 1)! })).filter((n) => n.dk > 0).sort((a, b) => b.dk - a.dk);
  return {
    nedenler: nedenler.slice(0, AZAMI_DURUS_NEDENI),
    toplamDk: yuvarla(nedenler.reduce((t, n) => t + n.dk, 0), 1)!,
  };
}

const aralikMsToplami = (l: readonly Aralik[]): number => l.reduce((t, a) => t + (a.bit - a.bas), 0);

export type OeeKaynagi = (typeof OEE_KAYNAKLARI)[number];
// Tezgâh çözücüsünün makine başına verdiği: OEE geçiş aralıkları, geçiş içinde tezgâhın çalıştığı ve bağlantısının olmadığı dilimler.
export interface TezgahDilimleri { gecisler: readonly Aralik[]; calisma: readonly Aralik[]; kopuk: readonly Aralik[] }

// 4400 (kart a): geçiş aralığı içinde çalışma tezgâhın 'çalışıyor' dilimlerinden, dışında terminal kullanımından gelir. Bağlantı yok
// diliminde çalışma terminalden alınır (Risk k2: tezgâh kapanınca bağlantı da kopar; bu süreyi plandan düşmek OEE'yi şişirirdi) ve
// veri boşluğu olarak ayrıca döner (planla kesişen kısmı; takvim yoksa pencere). Planlı süre değişmez. Geçiş pencereye değmiyorsa
// kullanımlar olduğu gibi döner: geçişsiz makinenin hesabı bugünkü hesaptır. Kaynak: pencere geçişin dışında terminal, tamamen içinde ve
// boşluksuz tezgâh, öbür hâller karma.
export function tezgahlaCalisma(
  kullanimlar: readonly Aralik[], tezgah: TezgahDilimleri | null, plan: readonly Aralik[] | null, bas: number, bit: number,
): { kullanimlar: readonly Aralik[]; kaynak: OeeKaynagi; veriBosluguMs: number } {
  const pencere = [{ bas, bit }];
  const g = tezgah === null ? [] : aralikKesisimi(tezgah.gecisler, pencere);
  if (g.length === 0 || tezgah === null) return { kullanimlar, kaynak: 'terminal', veriBosluguMs: 0 };
  const kopuk = aralikKesisimi(tezgah.kopuk, g);
  const calisma = aralikFarki(aralikKesisimi(tezgah.calisma, g), kopuk);
  const w = aralikBirlestir([
    ...aralikFarki(kullanimlar, g),
    ...calisma,
    ...aralikKesisimi(kullanimlar, kopuk),
  ]);
  const veriBosluguMs = aralikMsToplami(aralikKesisimi(kopuk, plan ?? pencere));
  const tamami = aralikMsToplami(g) >= bit - bas;
  return { kullanimlar: w, kaynak: tamami && veriBosluguMs === 0 ? 'tezgah' : 'karma', veriBosluguMs };
}
