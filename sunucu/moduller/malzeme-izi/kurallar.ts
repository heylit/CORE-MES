import type { GidecekSatiri, Hal, HalGirdisi, IhtiyacOzeti, StokGrubu } from '#paylasilan/sozlesme/malzeme-izi.ts';

// Malzeme 360 (kart 1296). Saf: veritabanı yok. Kurallar MIZ-<n> numarasıyla KURAL-TEST.md'dedir.

// MIZ-1 (1278 a): bakiye satırının tek hâli, öncelik sırasıyla. Kalite kararı konumdan önce gelir: karantinadaki karar bekleyen satır
// "kalite bekliyor", kabul gözündeki red satır "red"dir. Statü almış ya da istasyondaki parça üretimdedir; serbest ve emre
// ayrılmış miktar rezervedir.
export function hal(g: HalGirdisi): Hal {
  if (g.konumTuru === 'hurda') return 'hurda';
  if (g.kaliteDurumu === 'karar_bekliyor') return 'kalite_bekliyor';
  if (g.kaliteDurumu === 'red' || g.konumTuru === 'karantina') return 'red';
  if (g.kaliteDurumu === 'sartli') return 'sartli';
  if (g.konumTuru === 'kabul') return 'kabul';
  if (g.konumTuru === 'fason' || g.konumTuru === 'yolda' || g.konumTuru === 'sevkiyat') return 'fason';
  if (g.statuId !== null || g.konumTuru === 'istasyon' || g.konumTuru === 'uretim_cikisi') return 'uretimde';
  if (g.rezerveMi) return 'rezerve';
  return 'serbest';
}

// MIZ-2: stok grupları sabit sırayla ve yalnız sıfırdan farklı olanlar; grup başına toplam numeric metin olarak toplanır.
const GRUP_SIRASI: readonly StokGrubu[] = ['kullanilabilir', 'kalite', 'fason', 'yolda', 'hurda', 'diger'];
export function grupDagilimi(satirlar: readonly { grup: StokGrubu; toplam: string }[]): { grup: StokGrubu; miktar: string }[] {
  const toplam = new Map<StokGrubu, number>();
  for (const s of satirlar) toplam.set(s.grup, (toplam.get(s.grup) ?? 0) + Number(s.toplam));
  return GRUP_SIRASI.flatMap((g) => {
    const m = toplam.get(g);
    return m === undefined || m === 0 ? [] : [{ grup: g, miktar: miktarMetni(m) }];
  });
}

// Binde üç basamak (stok miktar ölçeği); kayan nokta artığı yazılmaz.
export const miktarMetni = (m: number): string => String(Math.round(m * 1000) / 1000);

// MRP hesabının bir malzemeye düşen satırları (çözücünün cevabı). Aynı kart hem üretilen ürün hem alt malzeme ise iki satır gelir.
export interface IhtiyacSatiri {
  brut: number; serbest: number | null; disarida: number | null; acikSiparis: number | null; net: number | null; emniyetPayi: number | null; eksikTarihi: string | null;
  isler: readonly { emirId: number; emirNo: string; gun: string | null; miktar: number; acilanKod: string | null }[];
}

// MIZ-3: ihtiyaç özeti hesabın kendi sayılarıdır; yeniden hesaplanmaz. Serbest, sipariş ve fasondaki kartındır, iki satırda aynıdır.
export function ihtiyacOzeti(satirlar: readonly IhtiyacSatiri[]): IhtiyacOzeti | null {
  const ilk = satirlar[0];
  if (ilk === undefined) return null;
  const topla = (l: readonly (number | null)[]): string | null => (l.some((x) => x === null) ? null : miktarMetni(l.reduce<number>((t, x) => t + x!, 0)));
  const metin = (m: number | null): string | null => (m === null ? null : miktarMetni(m));
  const eksik = topla(satirlar.map((s) => s.net));
  return {
    verilecek: miktarMetni(satirlar.reduce((t, s) => t + s.brut, 0)),
    serbest: metin(ilk.serbest), siparis: metin(ilk.acikSiparis), fasonda: metin(ilk.disarida),
    eksik, kritikPayi: eksik === null ? null : miktarMetni(satirlar.reduce((t, s) => t + (s.emniyetPayi ?? 0), 0)),
    eksikTarihi: satirlar.flatMap((s) => (s.eksikTarihi === null ? [] : [s.eksikTarihi])).sort()[0] ?? null,
  };
}

// MIZ-4: iş başına tek satır; ihtiyaç işlerin, ayrılan stoğun kaydından. Günü belli iş önce, sonra planda olmayan, en sonda yalnız ayrılanı olan.
export function gidecekSatirlari(satirlar: readonly IhtiyacSatiri[], ayrilanlar: readonly { emirId: number; emirNo: string | null; miktar: string }[]): GidecekSatiri[] {
  const isler = new Map<number, { emirNo: string | null; gun: string | null; miktar: number | null; ayrilan: string | null; urunler: Set<string> }>();
  for (const i of satirlar.flatMap((s) => s.isler)) {
    const x = isler.get(i.emirId) ?? { emirNo: i.emirNo, gun: null, miktar: 0, ayrilan: null, urunler: new Set<string>() };
    x.miktar = (x.miktar ?? 0) + i.miktar;
    if (i.gun !== null && (x.gun === null || i.gun < x.gun)) x.gun = i.gun;
    if (i.acilanKod !== null) x.urunler.add(i.acilanKod);
    isler.set(i.emirId, x);
  }
  for (const a of ayrilanlar) {
    const x = isler.get(a.emirId) ?? { emirNo: a.emirNo, gun: null, miktar: null, ayrilan: null, urunler: new Set<string>() };
    isler.set(a.emirId, { ...x, ayrilan: miktarMetni(Number(a.miktar)) });
  }
  const sira = (x: GidecekSatiri): string => x.gun ?? (x.verilecek === null ? '~~' : '~');
  return [...isler].map(([emirId, x]) => ({
    emirId, emirNo: x.emirNo, gun: x.gun, verilecek: x.miktar === null ? null : miktarMetni(x.miktar), ayrilan: x.ayrilan, urunler: [...x.urunler],
  })).sort((a, b) => (sira(a) < sira(b) ? -1 : sira(a) > sira(b) ? 1 : (a.emirNo ?? '').localeCompare(b.emirNo ?? '', 'tr') || a.emirId - b.emirId));
}
