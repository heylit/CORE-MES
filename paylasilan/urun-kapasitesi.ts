// Ürün kapasite planının tek hesabı (5548): sunucu talebi, yükü ve takvim dakikasını verir, ekran bu saf fonksiyonlarla sonuç çıkarır.
// Zod taşımaz: istemci değer olarak ithal eder (eslint.config.js `ZODSUZ`).
// Yük istasyonda ay ay işlenir: o ayın işi ve önceki aylardan devreden iş birlikte beklemededir. İstasyonun süresi yetmezse bekleyen bütün
// işlere yükleri oranında bölünür (VARSAYIM: teslim önceliği yok), işlenmeyen sonraki aya devreder.

export interface HesapIstasyonu {
  id: number;
  // Etkinlik uygulanmış dakika; bilinmiyorsa null (0 değildir).
  kapasiteDk: readonly (number | null)[];
  // Tezgâhlardan birinin takvimi bilinmiyor: gerçek süre bundan az olamaz.
  altSinir: boolean;
}
export interface HesapOperasyonu {
  istasyonId: number | null;
  fason: boolean;
  // Teslim ayına göre ürün adedi ve o adedin istasyon dakikası; süresi bilinmeyen adet ikisine de girmez.
  adet: readonly number[];
  yukDk: readonly number[];
  suresizAdet: number;
  // Bir ürünün bu operasyondaki işleme dakikası (hazırlıksız); bilinmiyorsa null.
  birimDk: number | null;
}
export interface HesapUrunu {
  id: number;
  talep: readonly number[];
  oplar: readonly HesapOperasyonu[];
  // Hesaba giremeyen talep ya da görülemeyen kaynak: açık çıkmasa da "yetişir" denemez.
  bilinmeyenVar: boolean;
}
export interface HesapAyari { paylas: boolean; oneUret: boolean }

export interface OperasyonSonucu {
  // Ay sonunda, teslimi o aya kadar olan işlenmemiş ürün adedi.
  kalan: number[];
  // O ay istasyonun bu operasyona ayırdığı dakika.
  dusenDk: number[];
  // O ay yapılabilecek ürün adedi; süre ya da kapasite bilinmiyorsa null.
  yapilabilir: (number | null)[];
  // O ay teslim edilecek adedin önceki boş aylarda yapılmış kısmı.
  onceden: number[];
  // Aynı ayda istasyonun öteki ürünlere verdiği dakika.
  oteki: number[];
  // İstasyon o ay bekleyen işlerin hepsine yetmedi ve başka ürün de bekliyordu.
  paylasildi: boolean[];
}
export type UrunDurumu = 'bos' | 'yetisir' | 'gec' | 'eksik' | 'bilinmiyor';
export interface UrunSonucu {
  durum: UrunDurumu;
  acik: number[];
  karsilanan: number[];
  // Karşılananın önceki boş aylarda bütün operasyonları yapılmış kısmı.
  onceden: number[];
  sonAcik: number;
  enAcik: number;
  // İlk açık veren ayın sırası.
  ilkAcik: number | null;
  // Açık veren aylarda sınırlayan istasyonlar, en çok eksik bırakan önce; açık yoksa en dolu istasyon.
  darbogazlar: number[];
  paylasilan: number[];
  fasonVar: boolean;
  oplar: OperasyonSonucu[];
}

const PAY = 1e-6;
// Yarım parçanın altındaki açık ekranda 0 yazılır, açık sayılmaz.
const EN_AZ_ACIK = 0.5;
const topla = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
const sifirlar = (n: number): number[] => Array.from({ length: n }, () => 0);

interface Is { urun: number; op: HesapOperasyonu; sonuc: OperasyonSonucu; kalanOran: number[] }

// Bir istasyonun bütün işleri; kapasitesi bilinmeyen ayda hiçbir iş işlenmiş sayılmaz ve o ay sonuç vermez.
function istasyonuIsle(kapasite: readonly (number | null)[], isler: readonly Is[], ay: number, oneUret: boolean): void {
  const bekleyen = (i: Is, t: number): number => (i.op.yukDk[t] ?? 0) * i.kalanOran[t]!;
  for (let t = 0; t < ay; t += 1) {
    const k = kapasite[t] ?? 0;
    const istenen = isler.map((i) => { let n = 0; for (let d = 0; d <= t; d += 1) n += bekleyen(i, d); return n; });
    const toplam = topla(istenen);
    const oran = toplam > k + PAY ? k / toplam : 1;
    let bos = Math.max(0, k - toplam);
    const adetler = isler.map((i) => topla(i.op.adet.slice(0, t + 1).map((a, d) => a * i.kalanOran[d]!)));
    isler.forEach((i, x) => {
      const adet = adetler[x]!;
      i.sonuc.onceden[t] = (i.op.adet[t] ?? 0) * (1 - i.kalanOran[t]!);
      for (let d = 0; d <= t; d += 1) i.kalanOran[d]! *= 1 - oran;
      i.sonuc.dusenDk[t] = istenen[x]! * oran;
      i.sonuc.kalan[t] = adet * (1 - oran);
      i.sonuc.paylasildi[t] = oran < 1 && isler.some((y, z) => y.urun !== i.urun && istenen[z]! > PAY);
    });
    const kendi = new Map<number, { dk: number; hazirlik: number; birim: number | null }>();
    isler.forEach((i, x) => {
      const o = kendi.get(i.urun) ?? { dk: 0, hazirlik: 0, birim: 0 };
      kendi.set(i.urun, {
        dk: o.dk + istenen[x]! * oran, hazirlik: o.hazirlik + Math.max(0, istenen[x]! - adetler[x]! * (i.op.birimDk ?? 0)),
        birim: o.birim === null || i.op.birimDk === null ? null : o.birim + i.op.birimDk,
      });
    });
    const islenen = toplam * oran;
    for (const [x, i] of isler.entries()) {
      const o = kendi.get(i.urun)!;
      i.sonuc.oteki[t] = islenen - o.dk;
      if (kapasite[t] == null || i.op.birimDk === null) continue;
      // Bekleyen işin hazırlığı da süreden yer: adet, işlenen adetle aynı ölçüdedir.
      if (oran < 1 && istenen[x]! > PAY) i.sonuc.yapilabilir[t] = i.op.birimDk > 0 ? adetler[x]! * oran : null;
      else i.sonuc.yapilabilir[t] = o.birim !== null && o.birim > 0 ? Math.max(0, k - (islenen - o.dk) - o.hazirlik) / o.birim : null;
    }
    for (let d = t + 1; oneUret && d < ay && bos > PAY; d += 1) {
      const ileri = isler.map((i) => bekleyen(i, d));
      const n = topla(ileri);
      if (n <= PAY) continue;
      const o = Math.min(1, bos / n);
      isler.forEach((i, x) => { i.kalanOran[d]! *= 1 - o; i.sonuc.dusenDk[t]! += ileri[x]! * o; });
      bos -= n * o;
    }
  }
}

function isleriIsle(urunler: readonly HesapUrunu[], istasyonlar: ReadonlyMap<number, HesapIstasyonu>, ay: number, oneUret: boolean): Map<number, OperasyonSonucu[]> {
  const gruplar = new Map<number, Is[]>();
  const sonuclar = new Map<number, OperasyonSonucu[]>();
  for (const u of urunler) {
    sonuclar.set(u.id, u.oplar.map((op) => {
      const sonuc: OperasyonSonucu = {
        kalan: sifirlar(ay), onceden: sifirlar(ay), dusenDk: sifirlar(ay), yapilabilir: Array.from({ length: ay }, () => null), oteki: sifirlar(ay), paylasildi: Array.from({ length: ay }, () => false),
      };
      if (op.istasyonId !== null && !op.fason) {
        const l = gruplar.get(op.istasyonId) ?? [];
        l.push({ urun: u.id, op, sonuc, kalanOran: Array.from({ length: ay }, () => 1) });
        gruplar.set(op.istasyonId, l);
      }
      return sonuc;
    }));
  }
  for (const [id, isler] of gruplar) istasyonuIsle(istasyonlar.get(id)?.kapasiteDk ?? [], isler, ay, oneUret);
  return sonuclar;
}

const biliniyorMu = (i: HesapIstasyonu | undefined): i is HesapIstasyonu => i !== undefined && i.kapasiteDk.every((k) => k !== null);

interface EnCok { acik: number; istasyon: number | null; paylasildi: boolean }
function urunSonucu(u: HesapUrunu, oplar: OperasyonSonucu[], istasyonlar: ReadonlyMap<number, HesapIstasyonu>, ay: number): UrunSonucu {
  const olculen = u.oplar.flatMap((op, i) => {
    const istasyon = op.istasyonId === null || op.fason ? undefined : istasyonlar.get(op.istasyonId);
    return biliniyorMu(istasyon) && op.adet.some((a) => a > PAY) ? [{ istasyon, op, sonuc: oplar[i]! }] : [];
  });
  // Alt sınır kapasiteyle açık ispatlanamaz: eksik takvimli tezgâh da çalışıyor olabilir.
  const kesin = olculen.filter((o) => !o.istasyon.altSinir);
  const enCok = (l: typeof olculen, t: number): EnCok => l.reduce<EnCok>(
    (e, o) => (o.sonuc.kalan[t]! > e.acik + PAY ? { acik: o.sonuc.kalan[t]!, istasyon: o.istasyon.id, paylasildi: o.sonuc.paylasildi[t]! } : e),
    { acik: 0, istasyon: null, paylasildi: false });
  const acik = sifirlar(ay), karsilanan = sifirlar(ay);
  const onceden = sifirlar(ay).map((_, t) => { const l = olculen.filter((o) => o.op.adet[t]! > PAY); return l.length === 0 ? 0 : Math.min(...l.map((o) => o.sonuc.onceden[t]!)); });
  const agirlik = new Map<number, number>();
  const paylasilan = new Set<number>();
  let altSinirAcigi = false;
  for (let t = 0; t < ay; t += 1) {
    const e = enCok(kesin, t);
    acik[t] = e.acik >= EN_AZ_ACIK ? e.acik : 0;
    karsilanan[t] = Math.max(0, (t === 0 ? 0 : acik[t - 1]!) + (u.talep[t] ?? 0) - acik[t]!);
    const altSinirla = enCok(olculen, t).acik;
    if (altSinirla >= EN_AZ_ACIK && altSinirla > e.acik + PAY) altSinirAcigi = true;
    if (e.istasyon === null || acik[t] === 0) continue;
    agirlik.set(e.istasyon, (agirlik.get(e.istasyon) ?? 0) + e.acik);
    if (e.paylasildi) paylasilan.add(e.istasyon);
  }
  const doluluk = new Map<number, number>();
  for (const o of olculen) {
    for (let t = 0; t < ay; t += 1) {
      const k = o.istasyon.kapasiteDk[t]!;
      const dolu = o.sonuc.dusenDk[t]! + o.sonuc.oteki[t]!;
      if (k > 0 && o.op.adet[t]! > PAY) doluluk.set(o.istasyon.id, Math.max(doluluk.get(o.istasyon.id) ?? 0, dolu / k));
    }
  }
  const sirali = (m: ReadonlyMap<number, number>): number[] => [...m].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
  const enAcik = Math.max(0, ...acik);
  const sonAcik = acik.at(-1) ?? 0;
  const ilk = acik.findIndex((x) => x > 0);
  const bilinmeyen = u.bilinmeyenVar || altSinirAcigi || u.oplar.some((op) => op.suresizAdet > PAY
    || (!op.fason && op.adet.some((a) => a > PAY) && !biliniyorMu(op.istasyonId === null ? undefined : istasyonlar.get(op.istasyonId))));
  const isVar = topla(u.talep) > PAY || u.oplar.some((op) => op.suresizAdet > PAY || op.adet.some((a) => a > PAY));
  return {
    durum: sonAcik > 0 ? 'eksik' : enAcik > 0 ? (bilinmeyen ? 'bilinmiyor' : 'gec') : bilinmeyen ? 'bilinmiyor' : isVar ? 'yetisir' : 'bos',
    acik, karsilanan, onceden, sonAcik, enAcik, ilkAcik: ilk < 0 ? null : ilk,
    darbogazlar: agirlik.size > 0 ? sirali(agirlik) : sirali(doluluk).slice(0, 1),
    paylasilan: [...paylasilan], fasonVar: u.oplar.some((op) => op.fason), oplar,
  };
}

// Bütün ürünler; `paylas` kapalıyken her ürün istasyonları tek başına kullanıyormuş gibi sayılır.
export function urunKapasiteSonuclari(
  urunler: readonly HesapUrunu[], istasyonListesi: readonly HesapIstasyonu[], ay: number, ayar: HesapAyari,
): Map<number, UrunSonucu> {
  const istasyonlar = new Map(istasyonListesi.map((i) => [i.id, i]));
  const isle = (l: readonly HesapUrunu[]) => isleriIsle(l, istasyonlar, ay, ayar.oneUret);
  const oplar = ayar.paylas ? isle(urunler) : new Map(urunler.flatMap((u) => [...isle([u])]));
  return new Map(urunler.map((u) => [u.id, urunSonucu(u, oplar.get(u.id) ?? [], istasyonlar, ay)]));
}

// Yetişmeyenler önce: ay penceresinin sonunda eksik kalan, sonra geriden gelen, sonra sonucu bilinmeyen; içinde açığı büyük olan önce.
const SIRA: Record<UrunDurumu, number> = { eksik: 0, gec: 1, bilinmiyor: 2, yetisir: 3, bos: 4 };
// Sonucu eksik olsa da geri kaldığı kesin olan ürün, geriden gelenlerle birlikte durur.
const sirasi = (u: UrunSonucu): number => SIRA[u.durum === 'bilinmiyor' && u.enAcik > 0 ? 'gec' : u.durum];
export const urunSirasi = (a: UrunSonucu, b: UrunSonucu): number => sirasi(a) - sirasi(b) || b.sonAcik - a.sonAcik || b.enAcik - a.enAcik;

// Tek vardiyanın bir iş gününde çıkardığı adet; kullanıcının tablosundaki ölçü (480 dk x etkinlik / dk-adet).
export const VARDIYA_DK = 480;
export const vardiyaAdedi = (vardiya: number, gun: number, tezgah: number, etkinlik: number, dkAdet: number): number | null =>
  (dkAdet > 0 ? (vardiya * VARDIYA_DK * gun * tezgah * etkinlik) / dkAdet : null);

const AY = /^(\d{4})-(0[1-9]|1[0-2])$/;
export const ayMi = (x: string): boolean => AY.test(x);
export const aySirasi = (ay: string): number => { const [y, a] = ay.split('-').map(Number) as [number, number]; return y * 12 + a - 1; };
export const aydanSonra = (ay: string, n: number): string => {
  const s = aySirasi(ay) + n;
  return `${String(Math.floor(s / 12)).padStart(4, '0')}-${String((s % 12) + 1).padStart(2, '0')}`;
};

// ---------- elle yazılan plan (5548 D2) ----------
export const AZAMI_PLAN_ADEDI = 9_999_999;
// Ay sırası -> adet; sıra bu aydan sayılır, geçmiş ay eksidir.
export type AyAdedi = ReadonlyMap<number, number>;
// Plan adedinin hangi teslim ayının siparişi için olduğu.
export interface PlanBagi { teslim: number; plan: number; adet: number }
export interface YerlesenPlan {
  baglar: PlanBagi[];
  // Siparişi aşan yazılmış adet, planlandığı ayda.
  tahmin: Map<number, number>;
  // Plan yazıldıktan sonra o teslim ayına eklenen sipariş (yeni sipariş ya da termin değişikliği).
  eklenen: Map<number, number>;
  // Geçerli plan adedi: bağlı adetler ve tahmin.
  ay: Map<number, number>;
}
const arttir = (m: Map<number, number>, k: number, n: number): void => { m.set(k, (m.get(k) ?? 0) + n); };
// Geçmiş ayın adedi, siparişteki gecikmiş adet gibi, bu aya girer.
export function buAyaKatla(m: AyAdedi): Map<number, number> {
  const s = new Map<number, number>();
  for (const [k, n] of m) if (n > PAY) arttir(s, Math.max(0, k), n);
  return s;
}
const sirayla = (m: AyAdedi): { ay: number; adet: number }[] => [...m].map(([ay, adet]) => ({ ay, adet })).sort((a, b) => a.ay - b.ay);

// Yazılan plan bir kez okunmaz: üretim, iptal, yeni sipariş ve termin değişimi plana, ait olduğu teslim ayından işlenir. Ay ay hesap yetmez:
// başka aya kaydırılan adet üretilince planı düşmez, kaydırılan aya gelen yeni sipariş de tahmin sanılıp gizlenirdi.
export function planiYerlestir(yazilan: AyAdedi, yazarkenGelen: AyAdedi, simdiGelen: AyAdedi): YerlesenPlan {
  const plan = sirayla(buAyaKatla(yazilan)), g0 = buAyaKatla(yazarkenGelen), g1 = buAyaKatla(simdiGelen);
  const teslimler = sirayla(g0);
  let baglar: PlanBagi[] = [];
  // Önce zamanında yapılabilenler eşlenir, sonra artan sipariş artan plana: geç kalan adet en az çıkar, yeniden kaydetmek onu büyütmez.
  for (const zamaninda of [true, false]) {
    for (const t of teslimler) {
      for (const p of plan) {
        if (zamaninda && p.ay > t.ay) break;
        const n = Math.min(t.adet, p.adet);
        if (n <= PAY) continue;
        baglar.push({ teslim: t.ay, plan: p.ay, adet: n });
        t.adet -= n;
        p.adet -= n;
      }
    }
  }
  const tahmin = new Map(plan.filter((p) => p.adet > PAY).map((p) => [p.ay, p.adet]));
  const eklenen = new Map<number, number>();
  for (const teslim of [...new Set([...g0.keys(), ...g1.keys()])].sort((a, b) => a - b)) {
    let fark = (g1.get(teslim) ?? 0) - (g0.get(teslim) ?? 0);
    for (const b of baglar.filter((x) => x.teslim === teslim).sort((x, y) => x.plan - y.plan)) {
      if (fark >= -PAY) break;
      const n = Math.min(b.adet, -fark);
      b.adet -= n;
      fark += n;
    }
    if (fark <= PAY) continue;
    eklenen.set(teslim, fark);
    for (const [ay, adet] of [...tahmin].sort((a, b) => a[0] - b[0])) {
      const n = Math.min(adet, fark);
      if (n <= PAY) continue;
      baglar.push({ teslim, plan: ay, adet: n });
      tahmin.set(ay, adet - n);
      fark -= n;
    }
    if (fark > PAY) baglar.push({ teslim, plan: teslim, adet: fark });
  }
  baglar = baglar.filter((b) => b.adet > PAY);
  for (const [ay, adet] of tahmin) if (adet <= PAY) tahmin.delete(ay);
  const ay = new Map<number, number>();
  for (const b of baglar) arttir(ay, b.plan, b.adet);
  for (const [k, n] of tahmin) arttir(ay, k, n);
  return { baglar, tahmin, eklenen, ay };
}

// Tam sayı adedi ağırlıklara böler; yuvarlama artığı en büyük kesirli paylara gider, toplam aynı kalır. Kesirli artık son paya eklenir.
export function agirliklaDagit(toplam: number, agirliklar: readonly number[]): number[] {
  const hepsi = topla(agirliklar);
  if (hepsi <= 0 || toplam <= 0) return agirliklar.map(() => 0);
  const tam = Math.floor(toplam + PAY);
  const pay = agirliklar.map((a) => (tam * a) / hepsi);
  const sonuc = pay.map((x) => Math.floor(x + PAY));
  const sira = pay.map((x, i) => ({ i, kesir: x - sonuc[i]! })).filter((x) => agirliklar[x.i]! > 0).sort((a, b) => b.kesir - a.kesir || a.i - b.i);
  for (let n = tam - topla(sonuc), k = 0; n > 0; n -= 1, k += 1) sonuc[sira[k % sira.length]!.i]! += 1;
  const artik = toplam - tam;
  if (artik > PAY) sonuc[agirliklar.findLastIndex((a) => a > 0)]! += artik;
  return sonuc;
}

// ---------- denemeler (5548 D2): yalnız ekranda, hiçbir kayda dokunmaz ----------
export interface DenemeIstasyonu extends HesapIstasyonu {
  // Ay başına: etkinlik uygulanmamış dakika, tezgâhların çalıştığı günlerin toplamı ve çalışmadıkları Cumartesilerin toplamı (tezgâh-gün).
  takvimDk: readonly (number | null)[];
  tezgahGun: readonly (number | null)[];
  bosCumartesi: readonly (number | null)[];
  // Takvimi bilinen tezgâh ya da kişi.
  bilinenKaynak: number;
}
export interface Deneme { vardiya?: boolean; cumartesi?: boolean; tezgah?: boolean; fason?: boolean }
export const FASON_PAYI = 0.25;
const TAM_GUN_DK = 1440;
const bilinen = (l: readonly (number | null)[]): number => l.reduce<number>((a, b) => a + (b ?? 0), 0);

// İstasyonun bir tezgâh-gününde bugünkü ortalama dakikası; çalıştığı gün yoksa null.
export const gunlukDk = (i: DenemeIstasyonu): number | null => { const g = bilinen(i.tezgahGun); return g > 0 ? bilinen(i.takvimDk) / g : null; };
export type DenemeEngeli = 'uc-vardiya' | 'bos-cumartesi-yok' | 'kaynak-yok' | 'is-yok' | 'bilinmiyor';
export function denemeEngeli(i: DenemeIstasyonu, tur: keyof Deneme, isVar: boolean): DenemeEngeli | null {
  if (tur === 'fason') return isVar ? null : 'is-yok';
  const g = gunlukDk(i);
  if (g === null || !biliniyorMu(i)) return 'bilinmiyor';
  if (tur === 'vardiya') return g + VARDIYA_DK > TAM_GUN_DK + PAY ? 'uc-vardiya' : null;
  if (tur === 'cumartesi') return bilinen(i.bosCumartesi) > 0 ? null : 'bos-cumartesi-yok';
  return i.bilinenKaynak > 0 ? null : 'kaynak-yok';
}

// (dakika + 480 x tezgâh-gün) x (tezgâh-gün + boş Cumartesi) / tezgâh-gün x (n + 1) / n; etkinlik oranı değişmez.
export function denenenIstasyon(i: DenemeIstasyonu, d: Deneme): DenemeIstasyonu {
  const kapasiteDk = i.kapasiteDk.map((k, t) => {
    const dk = i.takvimDk[t], g = i.tezgahGun[t], c = i.bosCumartesi[t];
    if (k === null || dk == null || g == null || c == null) return k;
    // Bu ayda çalışılacak gün kalmamış, yalnız Cumartesi kalmış olabilir; o gün istasyonun ortalama günü kadardır.
    const gunluk = (g > 0 ? dk / g : gunlukDk(i) ?? 0) + (d.vardiya === true ? VARDIYA_DK : 0);
    const yeni = gunluk * (g + (d.cumartesi === true ? c : 0)) * (d.tezgah === true && i.bilinenKaynak > 0 ? (i.bilinenKaynak + 1) / i.bilinenKaynak : 1);
    const oran = dk > 0 ? k / dk : etkinligi(i);
    return yeni * oran;
  });
  return { ...i, kapasiteDk };
}
const etkinligi = (i: DenemeIstasyonu): number => { const dk = bilinen(i.takvimDk); return dk > 0 ? bilinen(i.kapasiteDk) / dk : 0; };

// Denenen istasyonların süresi ve seçili ürünün fasona verilen payı uygulanmış hesap girdisi.
export function denemeUygula(
  urunler: readonly HesapUrunu[], istasyonlar: readonly DenemeIstasyonu[], urunId: number, denemeler: ReadonlyMap<number, Deneme>,
): { urunler: readonly HesapUrunu[]; istasyonlar: readonly DenemeIstasyonu[] } {
  if (denemeler.size === 0) return { urunler, istasyonlar };
  const kalan = (o: HesapOperasyonu): number => (!o.fason && o.istasyonId !== null && denemeler.get(o.istasyonId)?.fason === true ? 1 - FASON_PAYI : 1);
  return {
    istasyonlar: istasyonlar.map((i) => { const d = denemeler.get(i.id); return d === undefined ? i : denenenIstasyon(i, d); }),
    urunler: urunler.map((u) => (u.id !== urunId ? u : { ...u, oplar: u.oplar.map((o) => { const k = kalan(o); return k === 1 ? o : { ...o, adet: o.adet.map((x) => x * k), yukDk: o.yukDk.map((x) => x * k) }; }) })),
  };
}

// İstasyonun ürüne her ay yettiği en uzun parça süresi (operasyonun bugünkü birim dakikasına oranı). Süre 0 iken de yetmiyorsa null, bugünkü
// süreyle yetiyorsa 1. Hazırlık kısalmaz.
export function yetenSureOrani(
  urunler: readonly HesapUrunu[], istasyon: HesapIstasyonu, ay: number, ayar: HesapAyari, urunId: number, op: number,
): number | null {
  if (!biliniyorMu(istasyon)) return null;
  const burada = (ayar.paylas ? urunler : urunler.filter((u) => u.id === urunId))
    .map((u) => ({ ...u, sira: u.oplar.map((_, x) => x).filter((x) => u.oplar[x]!.istasyonId === istasyon.id && !u.oplar[x]!.fason) })).filter((u) => u.sira.length > 0);
  const yeter = (oran: number): boolean => {
    const l = burada.map((u): HesapUrunu => ({
      ...u, oplar: u.sira.map((x) => {
        const o = u.oplar[x]!;
        if (u.id !== urunId || x !== op || o.birimDk === null) return o;
        const isleme = (t: number): number => Math.min(o.yukDk[t]!, o.adet[t]! * o.birimDk!);
        return { ...o, yukDk: o.yukDk.map((y, t) => y - isleme(t) * (1 - oran)), birimDk: o.birimDk * oran };
      }),
    }));
    return urunKapasiteSonuclari(l, [istasyon], ay, ayar).get(urunId)?.enAcik === 0;
  };
  if (yeter(1)) return 1;
  if (!yeter(0)) return null;
  let alt = 0, ust = 1;
  for (let n = 0; n < 14; n += 1) { const o = (alt + ust) / 2; if (yeter(o)) alt = o; else ust = o; }
  return alt;
}
