import type { KaynakTakvimi } from '#paylasilan/sozlesme/vardiya.ts';
import { aydanSonra, aySirasi } from '#paylasilan/urun-kapasitesi.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { isSuresi, kurulumBekliyor, numuneliAdet, vardiyasiTanimsiz, type PlanNumunesi } from './kurallar.ts';

const DAKIKA = 60_000;
export const gunEkle = (t: string, n: number): string => new Date(Date.parse(`${t}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const topla = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);

// ---------- aylar ----------
export interface AyPenceresi { ay: string; bas: number; bit: number }
export const ayPencereleri = (buAy: string, adet: number): AyPenceresi[] => Array.from({ length: adet }, (_, i) => {
  const ay = aydanSonra(buAy, i);
  return { ay, bas: tesisGunBasi(`${ay}-01`), bit: tesisGunBasi(`${aydanSonra(ay, 1)}-01`) };
});

// Teslimin ayı: geçmişte kalan ilk aya "gecikmiş" girer; terminsiz ve son aydan sonraki hiçbir aya yazılmaz.
export type AyYeri = { tur: 'ay'; sira: number; gecikmis: boolean } | { tur: 'terminsiz' } | { tur: 'sonraki' };
export function ayYeri(termin: string | null, buAy: string, ay: number): AyYeri {
  if (termin === null) return { tur: 'terminsiz' };
  const sira = aySirasi(termin.slice(0, 7)) - aySirasi(buAy);
  return sira >= ay ? { tur: 'sonraki' } : { tur: 'ay', sira: Math.max(0, sira), gecikmis: sira < 0 };
}

// ---------- emri açılmamış sipariş ----------
export interface KalemEmri { emirId: number; durum: string; adet: number; saglam: number | null; takvimId: number | null }
export interface KalemTelafisi { kaynakEmirId: number; durum: string; adet: number; saglam: number | null }
export interface KalemTalebi {
  miktar: number; termin: string | null; takvim: readonly { id: number; adet: number; termin: string }[];
  emirler: readonly KalemEmri[]; telafiler: readonly KalemTelafisi[];
  // Emirsiz kalemin depodan çıkmış adedi.
  sevkler: readonly { takvimId: number | null; adet: number }[];
}
// Emrin kalemden karşıladığı: açık emir adedi kadar; biten emir kapanış sağlamı, artı telafisinin getirdiği (en çok emrin adedi kadar).
// Taslak emir ve taslak telafi henüz iş değildir, karşılamaz.
export function emrinKarsiladigi(e: KalemEmri, telafiler: readonly KalemTelafisi[]): number {
  if (e.durum === 'taslak') return 0;
  if (e.durum !== 'bitti') return e.adet;
  const telafi = telafiler.filter((t) => t.kaynakEmirId === e.emirId && t.durum !== 'taslak').map((t) => (t.durum === 'bitti' ? t.saglam ?? t.adet : t.adet));
  return Math.min(e.adet, (e.saglam ?? e.adet) + topla(telafi));
}
export interface AcilmamisTeslim { termin: string | null; adet: number }
// Düşüm önce kendi teslimini, artanı en erken teslimi karşılar; hiçbir teslim eksiye inmez.
export function acilmamisTeslimler(k: KalemTalebi): { teslimler: AcilmamisTeslim[]; taslak: number } {
  const takvimAdedi = topla(k.takvim.map((t) => t.adet));
  const teslimler = [
    ...k.takvim.map((t) => ({ id: t.id as number | null, termin: t.termin as string | null, adet: t.adet })),
    ...(k.miktar > takvimAdedi ? [{ id: null, termin: k.termin, adet: k.miktar - takvimAdedi }] : []),
  ].sort((a, b) => (a.termin ?? '9999').localeCompare(b.termin ?? '9999'));
  let artan = 0;
  for (const d of [...k.emirler.map((e) => ({ takvimId: e.takvimId, adet: emrinKarsiladigi(e, k.telafiler) })), ...k.sevkler]) {
    const kendi = d.takvimId === null ? undefined : teslimler.find((t) => t.id === d.takvimId);
    const alinan = Math.min(kendi?.adet ?? 0, d.adet);
    if (kendi !== undefined) kendi.adet -= alinan;
    artan += d.adet - alinan;
  }
  teslimleriDus(teslimler, artan);
  const acik = teslimler.filter((t) => t.adet > 0).map(({ termin, adet }) => ({ termin, adet }));
  return { teslimler: acik, taslak: Math.min(topla(acik.map((t) => t.adet)), topla(k.emirler.map((e) => (e.durum === 'taslak' ? e.adet : 0)))) };
}
// Sıralı teslimlerden verilen adedi düşer; düşülemeyen kalanı döner.
export function teslimleriDus(teslimler: readonly { adet: number }[], adet: number): number {
  let kalan = adet;
  for (const t of teslimler) {
    const n = Math.min(t.adet, kalan);
    t.adet -= n;
    kalan -= n;
  }
  return kalan;
}

// ---------- yük ----------
// Kalan işin ürün adedi: adım alt parça için çok adet işler (çarpan) ya da kolların parçasını da yapar.
export function urunKarsiligi(p: { kalan: number; adimAdedi: number; adet: number; carpan: number }): number {
  if (p.kalan <= 0 || p.adimAdedi <= 0) return 0;
  return p.adimAdedi > p.adet * p.carpan + 1e-9 ? (p.adet * p.kalan) / p.adimAdedi : Math.min(p.adet, p.kalan / p.carpan);
}

export interface YukAdimi { ayarDk: number | null; dkAdet: number | null; cevrimdeParca: number; hizOrani: number }
// İstasyon dakikası: hazırlık bölünmez, işleme hız oranına bölünür. Süresi bilinmeyen adım null.
export function yukDakikasi(a: YukAdimi, adet: number, hazirlik: boolean): number | null {
  const isleme = isSuresi(null, a.dkAdet, adet, a.cevrimdeParca);
  if (isleme === null) return null;
  return adet > 0 ? (hazirlik ? a.ayarDk ?? 0 : 0) + isleme / a.hizOrani : 0;
}
// Emrin adımında işlenecek adet: kalan; AQL kuralı olan kalite adımında numunenin işlenmemişi.
export const islenecekAdet = (kalan: number, adimAdedi: number, numune: PlanNumunesi | undefined): number =>
  (numune === undefined ? kalan : Math.max(numuneliAdet(adimAdedi, numune) - (adimAdedi - kalan), 0));
// Hazırlık yalnız kurulumu yapılmamış adımda kalandır; çalışmayan adımda sayılmış parça kurulumun yapıldığını gösterir.
export const hazirlikKaldi = (a: { calisiyor: boolean; islenen: number; islenenAdet?: number; sonSayimAni?: string | null; sonKurulumAni?: string | null }): boolean =>
  (a.calisiyor ? kurulumBekliyor(a) : a.islenen <= 0);
// Emri açılmamış adet hurda payıyla büyür (malzeme ihtiyacındaki gibi bölerek); yüzde yüz fire anlamsızdır, pay eklenmez.
export const fireliAdet = (adet: number, fireYuzde: number): number => (fireYuzde > 0 && fireYuzde < 100 ? adet / (1 - fireYuzde / 100) : adet);

// ---------- kapasite ----------
export interface IstasyonAylari { gun: (number | null)[]; takvimDk: (number | null)[]; tezgahGun: (number | null)[]; bosCumartesi: (number | null)[]; takvimsiz: number }
const cumartesiMi = (tarih: string): boolean => new Date(`${tarih}T00:00:00Z`).getUTCDay() === 6;
export interface TakvimParcasi { bas: number; bit: number }
// Takvimin tek okuması gün sınırlıdır; dönem ardışık, üst üste binmeyen parçalara bölünür. Bitiş günü dahildir (calismaTakvimleri gibi).
export const takvimParcalari = (bas: string, son: string, enCokGun: number): { baslangic: string; bitis: string }[] => {
  const sonuc: { baslangic: string; bitis: string }[] = [];
  for (let b = bas; b <= son; b = gunEkle(b, enCokGun)) {
    const s = gunEkle(b, enCokGun - 1);
    sonuc.push({ baslangic: b, bitis: s < son ? s : son });
  }
  return sonuc;
};
// Çalışma aralıkları ay sınırlarına kesilir; şimdiden öncesi sayılmaz. Gece vardiyasının ertesi güne taşan kısmı iki parçada da görünür, bu
// yüzden aralık parçanın kendi günlerine de kesilir.
export function istasyonAylari(kaynaklar: readonly (readonly { takvim: KaynakTakvimi | null; parca: TakvimParcasi }[])[], paylar: readonly number[], aylar: readonly AyPenceresi[], simdi: number): IstasyonAylari {
  const dk = aylar.map(() => 0);
  const gunler = aylar.map(() => new Set<string>());
  const tezgahGun = aylar.map(() => 0), bosCumartesi = aylar.map(() => 0);
  const sira = new Map(aylar.map((a, i) => [a.ay, i]));
  let takvimsiz = 0;
  kaynaklar.forEach((parcalar, x) => {
    // Vardiyası bütün parçalarda tanımsızsa bilinmez; bir parçada tanımlıysa öteki parçanın sıfırı gerçektir.
    if (parcalar.every((p) => vardiyasiTanimsiz(p.takvim))) { takvimsiz += 1; return; }
    for (const { takvim, parca } of parcalar) {
      if (takvim === null) continue;
      const pay = paylar[x] ?? 1;
      for (const g of takvim.gunler) {
        const i = sira.get(g.tarih.slice(0, 7));
        if (i === undefined) continue;
        if (g.dakika > 0) { gunler[i]!.add(g.tarih); tezgahGun[i]! += pay; }
        // Tatil, kapalı gün, izin ve ayrılmış kişinin günü çalışılacak Cumartesi değildir; bugün de sayılmaz, bir kısmı geçmiştir.
        else if (cumartesiMi(g.tarih) && g.kapali == null && g.izinli !== true && g.ayrildi !== true && tesisGunBasi(g.tarih) > simdi) bosCumartesi[i]! += pay;
      }
      for (const a of takvim.araliklar) {
        const bas = Math.max(Date.parse(a.baslangic), parca.bas, simdi), bit = Math.min(Date.parse(a.bitis), parca.bit);
        if (bas >= bit) continue;
        for (const [i, ay] of aylar.entries()) {
          if (ay.bit <= bas) continue;
          if (ay.bas >= bit) break;
          dk[i]! += ((Math.min(bit, ay.bit) - Math.max(bas, ay.bas)) / DAKIKA) * pay;
        }
      }
    }
  });
  const bilinen = kaynaklar.length > takvimsiz;
  const yaz = (l: readonly number[]): (number | null)[] => l.map((n) => (bilinen ? n : null));
  return { gun: yaz(gunler.map((g) => g.size)), takvimDk: yaz(dk), tezgahGun: yaz(tezgahGun), bosCumartesi: yaz(bosCumartesi), takvimsiz };
}

// ---------- etkinlik ----------
// Kullanılabilirlik Yıl'ın okuduğu orandır (%); kayıt yoksa programın varsayılanı 85. Yalnız bu sayı okunur, çalışmanın para alanları çıkmaz.
export const VARSAYILAN_KULLANILABILIRLIK = 85;
export function kullanilabilirlikOku(calisma: unknown): { oran: number; varsayilan: boolean } {
  const nesne = (x: unknown): Record<string, unknown> | null => (x !== null && typeof x === 'object' ? x as Record<string, unknown> : null);
  const v = Number(nesne(nesne(nesne(calisma)?.['D'])?.['maliyetSis'])?.['verim']);
  return Number.isFinite(v) && v > 0 && v <= 100 ? { oran: v / 100, varsayilan: false } : { oran: VARSAYILAN_KULLANILABILIRLIK / 100, varsayilan: true };
}
export interface IstasyonOlcusu { performans: number | null; kalite: number | null; suresizSaglam: number; calismaDk: number }
// Birkaç saatlik işin hızı üç aylık ortalama sayılmaz (VARSAYIM: bir haftalık tek vardiya).
export const EN_AZ_OLCUM_DK = 40 * 60;
// Gerçekleşende hız = performans x kalite; ölçü eksikse (az iş, standart süresi olmayan sağlam) istasyonun plan verimi kullanılır.
export function hizOrani(planVerimi: number, olcu: IstasyonOlcusu | undefined, gerceklesen: boolean): { oran: number; olcum: 'olculdu' | 'yetersiz' | 'kapsam-disi' | null; olcumSaat: number | null } {
  if (!gerceklesen) return { oran: planVerimi, olcum: null, olcumSaat: null };
  if (olcu === undefined) return { oran: planVerimi, olcum: 'kapsam-disi', olcumSaat: null };
  const oran = (olcu.performans ?? 0) * (olcu.kalite ?? 0), olcumSaat = olcu.calismaDk / 60;
  return oran > 0 && olcu.suresizSaglam === 0 && olcu.calismaDk >= EN_AZ_OLCUM_DK ? { oran, olcum: 'olculdu', olcumSaat } : { oran: planVerimi, olcum: 'yetersiz', olcumSaat };
}
