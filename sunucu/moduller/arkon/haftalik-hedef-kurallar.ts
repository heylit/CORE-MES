import type { HaftalikHedef } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { NEDEN, kaynakAnahtari, type GunPayi, type Kaynak, type KaynakBilgisi } from './gunluk-hedef-kurallar.ts';

// 4712: haftanın üretim hedefi, Günlük hedef'in gün paylarından; saf. Hedefi olmayan yer null ve nedendir, sıfır ya da yüzde uydurulmaz.

export interface HaftaGunu {
  tarih: string;
  gelecek: boolean;
  // Gün başı görüntüsü alınmış mı; alınmamış günün hedefi sonradan hesaplanmaz.
  gunAlindi: boolean;
  paylar: readonly GunPayi[];
  // Kişi -> o gün atandığı makineler.
  kisiMakineleri: ReadonlyMap<number, readonly number[]>;
}
export interface HaftaIsi { emirId: number; emirNo: string; parca: string | null; opNo: number; opAd: string; haftaBasiKalani: number }
export interface HaftalikHedefGirdisi {
  ilkKayit: string | null;
  gunler: readonly HaftaGunu[];
  isler: ReadonlyMap<number, HaftaIsi>;
  makineler: ReadonlyMap<number, KaynakBilgisi>;
  kisiler: ReadonlyMap<number, KaynakBilgisi>;
}

const PLAN_YOK = 'Planda iş yok';
const EKSIK_EN_COK = 6;

interface IsGunu { hedef: number | null; yapilan: number }
// Kapsamdaki paylar iş başına: bölünmüş işin hedefi parçalarının toplamı, plandakinden başka makinede yapılanı da işin yapılanıdır.
function isBasina(paylar: readonly GunPayi[]): Map<number, IsGunu> {
  const m = new Map<number, IsGunu>();
  for (const p of paylar) {
    const x = m.get(p.isEmriId) ?? { hedef: null, yapilan: 0 };
    m.set(p.isEmriId, { hedef: p.hedef === null ? x.hedef : (x.hedef ?? 0) + p.hedef, yapilan: x.yapilan + p.yapilan });
  }
  return m;
}

type Hucre = HaftalikHedef['kaynaklar'][number]['gunler'][number];
function hucre(gun: HaftaGunu, paylar: readonly GunPayi[]): Hucre {
  const isler = [...isBasina(paylar).values()];
  const hedefli = isler.filter((x) => x.hedef !== null);
  const topla = (l: readonly IsGunu[]): number => l.reduce((t, x) => t + x.yapilan, 0);
  const neden = hedefli.length > 0 || gun.gelecek ? null : !gun.gunAlindi ? NEDEN.kayitYok : paylar.find((p) => p.neden !== null)?.neden ?? PLAN_YOK;
  return {
    hedef: hedefli.length === 0 ? null : hedefli.reduce((t, x) => t + (x.hedef ?? 0), 0),
    yapilan: topla(hedefli), hedefsiz: topla(isler.filter((x) => x.hedef === null)), neden,
  };
}

// Yetişmeyen parça ertesi günün planına yeniden girer; işin haftalık hedefi hafta başındaki kalanını aşmaz, aşan adet devredendir.
function isHedefleri(g: HaftalikHedefGirdisi, gunPaylari: readonly (readonly GunPayi[])[]): Map<number, { hedef: number; devreden: number }> {
  const duz = new Map<number, number>();
  for (const paylar of gunPaylari) for (const [id, x] of isBasina(paylar)) if (x.hedef !== null) duz.set(id, (duz.get(id) ?? 0) + x.hedef);
  return new Map([...duz].map(([id, t]) => {
    const hedef = Math.min(t, g.isler.get(id)?.haftaBasiKalani ?? t);
    return [id, { hedef, devreden: t - hedef }];
  }));
}

function haftaToplami(g: HaftalikHedefGirdisi, sec: (gun: HaftaGunu) => readonly GunPayi[]): Omit<HaftalikHedef['kaynaklar'][number], 'tur' | 'id' | 'kod' | 'ad' | 'istasyon' | 'makineler'> {
  const paylar = g.gunler.map(sec);
  const gunler = g.gunler.map((gun, i) => hucre(gun, paylar[i] ?? []));
  const isler = [...isHedefleri(g, paylar).values()];
  const topla = (f: (c: Hucre) => number): number => gunler.reduce((t, c) => t + f(c), 0);
  return {
    hedef: isler.length === 0 ? null : isler.reduce((t, x) => t + x.hedef, 0), devreden: isler.reduce((t, x) => t + x.devreden, 0),
    yapilan: topla((c) => c.yapilan), hedefsiz: topla((c) => c.hedefsiz), gunler,
  };
}

function eksikler(g: HaftalikHedefGirdisi): HaftalikHedef['eksikler'] {
  const butun = g.gunler.flatMap((x) => x.paylar);
  return [...isHedefleri(g, g.gunler.map((x) => x.paylar))].flatMap(([isEmriId, { hedef }]) => {
    const is = g.isler.get(isEmriId);
    const kendi = butun.filter((p) => p.isEmriId === isEmriId);
    // Hedefi olmayan günde yapılan da işi ilerletir: yapılmış iş eksik görünmez.
    const yapilan = kendi.reduce((t, p) => t + p.yapilan, 0);
    if (is === undefined || yapilan >= hedef) return [];
    const kaynaklar = new Map(kendi.filter((p) => p.hedef !== null).map((p) => [kaynakAnahtari(p.kaynak), p.kaynak]));
    const kaynak = [...kaynaklar.values()].map((k) => (k.tur === 'makine' ? g.makineler.get(k.id)?.kod : g.kisiler.get(k.id)?.ad)).filter((x) => x !== undefined).join(', ');
    return [{ isEmriId, emirId: is.emirId, emirNo: is.emirNo, parca: is.parca, opNo: is.opNo, opAd: is.opAd, kaynak, hedef, yapilan }];
  }).sort((a, b) => (b.hedef - b.yapilan) - (a.hedef - a.yapilan) || a.isEmriId - b.isEmriId).slice(0, EKSIK_EN_COK);
}

export function haftaninHedefi(g: HaftalikHedefGirdisi): HaftalikHedef {
  const { gunler, ...toplam } = haftaToplami(g, (gun) => gun.paylar);
  const payli = (sec: (gun: HaftaGunu) => readonly GunPayi[]): boolean => g.gunler.some((gun) => sec(gun).length > 0);
  const makineSatirlari = [...g.makineler].flatMap(([id, b]) => {
    const sec = (gun: HaftaGunu) => gun.paylar.filter((p) => p.kaynak.tur === 'makine' && p.kaynak.id === id);
    return payli(sec) ? [{ tur: 'makine' as const, id, kod: b.kod, ad: b.ad, istasyon: b.istasyon, makineler: [], ...haftaToplami(g, sec) }] : [];
  });
  // Kişi satırı Günlük hedef'teki gibidir: kendi işleri ve o gün atandığı makinelerin işleri.
  const kisiSatirlari = [...g.kisiler].flatMap(([id, b]) => {
    const benim = (gun: HaftaGunu, k: Kaynak): boolean => (k.tur === 'kisi' ? k.id === id : (gun.kisiMakineleri.get(id) ?? []).includes(k.id));
    const sec = (gun: HaftaGunu) => gun.paylar.filter((p) => benim(gun, p.kaynak));
    if (!payli(sec)) return [];
    const makineler = [...new Set(g.gunler.flatMap((gun) => gun.kisiMakineleri.get(id) ?? []))].flatMap((m) => g.makineler.get(m)?.kod ?? []);
    return [{ tur: 'kisi' as const, id, kod: b.kod, ad: b.ad, istasyon: b.istasyon, makineler, ...haftaToplami(g, sec) }];
  });
  return {
    ilkKayit: g.ilkKayit, ...toplam,
    gunler: g.gunler.map((gun, i) => {
      const c = gunler[i]!;
      return { tarih: gun.tarih, hal: gun.gelecek ? 'gelecek' as const : !gun.gunAlindi ? 'kayit-yok' as const : c.hedef === null ? 'plansiz' as const : 'kayit' as const, ...c };
    }),
    kaynaklar: [...makineSatirlari, ...kisiSatirlari], eksikler: eksikler(g),
  };
}
