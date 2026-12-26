import { SURE_KOVALARI_MS } from '#cekirdek/istek-olcumu.ts';
import type { UcBoyutu, UcSayaci } from '#cekirdek/istek-olcumu.ts';
import { ucKalibi } from '#cekirdek/sorun-bildirimi.ts';
import type { MenuSayfasi } from '#paylasilan/ekran-yollari.ts';
import type { AcilmayanSayfa, AcilmayanSayfalarCevabi, HizFarki, HizOlcusu, HizSatiri } from '#paylasilan/sozlesme/performans.ts';

// ---- Ölçme: sürecin artan sayaçlarından saatlik satır ----
export interface UcOlcusu { yontem: string; yol: string; istek: number; toplamMs: number; dilimler: number[]; hata: number; sorgu: number }

const API_ONEKI = '/api/';
const YONTEMLER: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const ucAnahtari = (u: Pick<UcOlcusu, 'yontem' | 'yol'>): string => `${u.yontem} ${u.yol}`;

// Sınıf başına ayrı sayaçlar uç başına birleşir. Yalnız uygulamanın uçları: eşleşmeyen adres ve ekran dosyaları hız ölçüsü değildir.
export function ucAnligi(
  sayaclar: readonly Pick<UcSayaci, 'yontem' | 'yol' | 'sinif' | 'sayi' | 'toplamMs' | 'kovalar'>[], boyutlar: readonly Pick<UcBoyutu, 'yontem' | 'yol' | 'toplamSorgu'>[],
): UcOlcusu[] {
  const uclar = new Map<string, UcOlcusu>();
  for (const s of sayaclar) {
    if (s.yol?.startsWith(API_ONEKI) !== true || !YONTEMLER.has(s.yontem)) continue;
    const yol = ucKalibi(s.yol) ?? s.yol;
    const u = uclar.get(ucAnahtari({ yontem: s.yontem, yol })) ?? { yontem: s.yontem, yol, istek: 0, toplamMs: 0, dilimler: s.kovalar.map(() => 0), hata: 0, sorgu: 0 };
    u.istek += s.sayi;
    u.toplamMs += s.toplamMs;
    u.dilimler = u.dilimler.map((n, i) => n + (s.kovalar[i] ?? 0));
    if (s.sinif === '5xx') u.hata += s.sayi;
    uclar.set(ucAnahtari(u), u);
  }
  for (const b of boyutlar) {
    const u = b.yol === null ? undefined : uclar.get(ucAnahtari({ yontem: b.yontem, yol: ucKalibi(b.yol) ?? b.yol }));
    if (u !== undefined) u.sorgu += b.toplamSorgu;
  }
  return [...uclar.values()];
}

export function ucFarki(onceki: readonly UcOlcusu[], simdiki: readonly UcOlcusu[]): UcOlcusu[] {
  const eski = new Map(onceki.map((u) => [ucAnahtari(u), u]));
  return simdiki.flatMap((u) => {
    const e = eski.get(ucAnahtari(u));
    if (e === undefined) return u.istek > 0 ? [u] : [];
    const f = {
      ...u, istek: u.istek - e.istek, toplamMs: u.toplamMs - e.toplamMs, dilimler: u.dilimler.map((n, i) => n - (e.dilimler[i] ?? 0)), hata: u.hata - e.hata, sorgu: u.sorgu - e.sorgu,
    };
    return f.istek > 0 ? [f] : [];
  });
}

// ---- Okuma ----
// Dilim sayılarından yüzdelik: değer, düştüğü dilimin içine sayıyla orantılı yerleştirilir. Sınırsız son dilimde bilinen tek şey alt
// sınırdır, o yazılır.
export function yaklasikYuzdelik(dilimler: readonly number[], pay: number): number | null {
  const toplam = dilimler.reduce((a, b) => a + b, 0);
  if (toplam === 0) return null;
  const hedef = pay * toplam;
  let gecen = 0;
  for (const [i, n] of dilimler.entries()) {
    if (n > 0 && gecen + n >= hedef) {
      const alt = SURE_KOVALARI_MS[i - 1] ?? 0;
      const ust = SURE_KOVALARI_MS[i];
      return ust === undefined ? alt : Math.round(alt + ((hedef - gecen) / n) * (ust - alt));
    }
    gecen += n;
  }
  return null;
}

// Ekranda ortanca, uçta %95 dilimi karşılaştırılır: yüzden az istekte o dilimi birkaç yavaş istek belirler.
export const EN_AZ_OLCU = { ekran: 30, uc: 100 } as const;
const enAzOlcu = (o: Pick<HizOlcusu, 'ortalamaMs'>): number => (o.ortalamaMs === null ? EN_AZ_OLCU.ekran : EN_AZ_OLCU.uc);
const FARK_KATI = 1.5;
const FARK_MS = 200;
// Yüzdelik dilimden okunduğu için dilim sınırını azıcık geçen uç iki kat yavaşlamış görünebilir; kesin olan ortalama da aynı yöne en
// az bu kadar oynamadan fark söylenmez.
const ORTALAMA_KATI = 1.2;

type Karsilastirilan = Pick<HizOlcusu, 'sayi' | 'sureMs' | 'ortalamaMs'>;
const belirginMi = (kisa: Karsilastirilan, uzun: Karsilastirilan): boolean =>
  kisa.sureMs !== null && uzun.sureMs !== null && uzun.sureMs >= kisa.sureMs * FARK_KATI && uzun.sureMs - kisa.sureMs >= FARK_MS
  && (kisa.ortalamaMs === null || uzun.ortalamaMs === null || uzun.ortalamaMs >= kisa.ortalamaMs * ORTALAMA_KATI);

export function hizFarki(bu: Karsilastirilan, onceki: Karsilastirilan | null): HizFarki {
  if (onceki === null || onceki.sayi === 0) return 'yeni';
  if (bu.sayi < enAzOlcu(bu) || onceki.sayi < enAzOlcu(onceki)) return 'az';
  return belirginMi(onceki, bu) ? 'yavas' : belirginMi(bu, onceki) ? 'hizli' : 'ayni';
}

export interface UcToplami { istek: number; toplamMs: number; dilimler: number[]; hata: number; sorgu: number }
export const ucOlcusu = (t: UcToplami): HizOlcusu => ({
  sayi: t.istek, sureMs: yaklasikYuzdelik(t.dilimler, 0.95), ortalamaMs: t.istek === 0 ? null : Math.round(t.toplamMs / t.istek),
  sorguIstekBasina: t.istek === 0 ? null : Math.round((t.sorgu / t.istek) * 10) / 10, hata: t.hata, terk: null,
});

export interface EkranToplami { olculen: number; ortancaMs: number | null; hata: number; terk: number }
export const ekranOlcusu = (t: EkranToplami): HizOlcusu => ({
  sayi: t.olculen, sureMs: t.ortancaMs === null ? null : Math.round(t.ortancaMs), ortalamaMs: null, sorguIstekBasina: null, hata: t.hata, terk: t.terk,
});

const SIRA: Record<HizFarki, number> = { yavas: 0, ayni: 1, hizli: 1, az: 1, yeni: 1 };
// Yavaşlayan üstte, sonra en çok bekleten.
export function hizSatirlari(bu: readonly { yontem: string | null; yol: string; olcu: HizOlcusu }[], onceki: readonly { yontem: string | null; yol: string; olcu: HizOlcusu }[]): HizSatiri[] {
  const anahtar = (s: { yontem: string | null; yol: string }): string => `${s.yontem ?? ''} ${s.yol}`;
  const eski = new Map(onceki.map((s) => [anahtar(s), s.olcu]));
  return bu.map((s) => {
    const o = eski.get(anahtar(s)) ?? null;
    return { yontem: s.yontem, yol: s.yol, fark: hizFarki(s.olcu, o), bu: s.olcu, onceki: o };
  }).sort((a, b) => SIRA[a.fark] - SIRA[b.fark] || (b.bu.sureMs ?? -1) - (a.bu.sureMs ?? -1) || b.bu.sayi - a.bu.sayi || anahtar(a).localeCompare(anahtar(b)));
}

// ---- Hiç açılmayan sayfalar (5203) ----
const GUN_MS = 86_400_000;
// Süresi geçen satır silindiği için en eski satır, uzun tatilde saklama süresinden bu kadar yeni olabilir.
const TATIL_PAYI_GUN = 14;

// Kaydın kaç günlük olduğu en eski satırdan okunur; sürenin dolduğunu tablonun yaşı da doğrular. Tablonun yaşı tek başına yetmez:
// "sıfırdan başla" satırları siler, tablo durur.
export function kayitSuresi(k: { tabloAcildi: Date; ilk: Date }, simdi: Date, hedefGun: number): NonNullable<AcilmayanSayfalarCevabi['kayit']> {
  const gecen = (an: Date): number => Math.max(0, Math.floor((simdi.getTime() - an.getTime()) / GUN_MS));
  const tamam = gecen(k.tabloAcildi) >= hedefGun && gecen(k.ilk) >= hedefGun - TATIL_PAYI_GUN;
  return { gun: tamam ? hedefGun : Math.min(gecen(k.ilk), hedefGun - 1), hedefGun, tamam };
}

// Menüde olmayan alt ekranın (kaydın kendisi, düzenleme) açılması, menüdeki en yakın üst sayfanın kullanıldığını gösterir.
export function acilmayanSayfalar(sayfalar: readonly MenuSayfasi[], acilanKaliplar: Iterable<string>): AcilmayanSayfa[] {
  const yollar = new Set(sayfalar.map((s) => s.yol));
  const acilan = new Set<string>();
  for (const kalip of acilanKaliplar) {
    let yol = kalip;
    while (yol !== '' && !yollar.has(yol)) yol = yol.slice(0, Math.max(0, yol.lastIndexOf('/')));
    if (yol !== '') acilan.add(yol);
  }
  return sayfalar.filter((s) => !acilan.has(s.yol)).map((s) => ({ ...s, altAcik: [...acilan].some((a) => a.startsWith(`${s.yol}/`)) }));
}
