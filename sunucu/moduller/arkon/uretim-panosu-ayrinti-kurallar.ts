import { CIZELGE_HALLERI, type CizelgeHali, type MakineCizelgesi } from '#paylasilan/sozlesme/uretim-panosu-ayrinti.ts';
import { araliklariBirlestir, kesisimDakika } from './kurallar.ts';

// 5338: makinenin gün çizelgesi (saf). Kayıtlar sahibi modüllerden gelir; burada eksen seçilir, üst üste binen kesilir.
const SAAT = 3_600_000;
const GUN = 24 * SAAT;
interface Aralik { bas: number; bit: number }
export interface CizelgeGirdisi {
  simdi: number;
  // Tesisin gün başı.
  gunBasi: number;
  // Dün ve bugün başlayan vardiyalar.
  vardiyalar: readonly Aralik[];
  // okumaBasi ile simdi arasındaki çalışma.
  calisma: readonly Aralik[];
  // Terminalden girilen duruş ve duraklatma, gerçek başlangıcıyla. bit null: sürüyor.
  aralar: readonly { hal: 'planli-durus' | 'durdu' | 'durakli'; bas: number; bit: number | null; neden: string | null }[];
  // Takvimdeki planlı duruşlar, takvimBasi'ndan başlayarak.
  takvim: readonly (Aralik & { baslik: string })[]; takvimBasi: number;
  // Arızalı ya da bakımda olan makine; beri bilinmiyorsa çizilmez.
  kapali: { hal: 'ariza' | 'bakim'; beri: number | null } | null;
  plan: readonly (Aralik & { isEmriId: number })[];
}

// Gece yarısından önce başlamış vardiya sürüyorsa çizelge onun başından başlar.
const geceVardiyasi = (g: Pick<CizelgeGirdisi, 'vardiyalar' | 'gunBasi' | 'simdi'>): Aralik | undefined => g.vardiyalar.find((v) => v.bas < g.gunBasi && v.bit > g.simdi);
export const okumaBasi = (g: Pick<CizelgeGirdisi, 'vardiyalar' | 'gunBasi' | 'simdi'>): number => geceVardiyasi(g)?.bas ?? g.gunBasi;

// Günün ilk vardiyası ile ilk kaydından erken olanı; ikisi de yoksa gün başı. Plan geceyi aşarsa 24.00'te kesilir.
function eksen(g: CizelgeGirdisi): Aralik {
  const kayitlar = [...g.calisma.map((a) => a.bas), ...g.aralar.map((a) => Math.max(a.bas, g.gunBasi))];
  const bugunku = g.vardiyalar.filter((v) => v.bas >= g.gunBasi);
  const adaylar = [...kayitlar, ...bugunku.map((v) => v.bas)];
  const bas = geceVardiyasi(g)?.bas ?? (adaylar.length === 0 ? g.gunBasi : Math.min(...adaylar, g.simdi));
  const bit = Math.max(g.simdi, Math.min(g.gunBasi + GUN, Math.max(...bugunku.map((v) => v.bit), ...g.plan.map((p) => p.bit), g.simdi)));
  const saateGore = (ms: number, yuvarla: (n: number) => number): number => g.gunBasi + yuvarla((ms - g.gunBasi) / SAAT) * SAAT;
  const basi = saateGore(bas, Math.floor);
  return { bas: basi, bit: Math.max(saateGore(bit, Math.ceil), basi + SAAT) };
}

const kirp = (a: Aralik, bas: number, bit: number): Aralik[] => { const y = { bas: Math.max(a.bas, bas), bit: Math.min(a.bit, bit) }; return y.bit > y.bas ? [y] : []; };
const cikar = (l: readonly Aralik[], cikan: readonly Aralik[]): Aralik[] =>
  cikan.reduce<Aralik[]>((kalan, c) => kalan.flatMap((a) => [...kirp(a, a.bas, c.bas), ...kirp(a, c.bit, a.bit)]), [...l]);

export function cizelgeKur(g: CizelgeGirdisi): Omit<MakineCizelgesi, 'an'> {
  const e = eksen(g);
  const an = (ms: number): string => new Date(ms).toISOString();
  const arizasi = g.kapali === null || g.kapali.beri === null ? [] : [{ hal: g.kapali.hal, bas: g.kapali.beri, bit: null, neden: null }];
  const kayitli = [...g.aralar, ...arizasi].filter((a) => (a.bit ?? g.simdi) > e.bas);
  const gecen = g.takvim.filter((d) => d.bas < g.simdi && d.bit > e.bas);
  const aralik = (a: { bas: number; bit: number | null }): Aralik => ({ bas: a.bas, bit: Math.min(a.bit ?? g.simdi, g.simdi) });

  const katmanlar: Readonly<Record<CizelgeHali, readonly Aralik[]>> = {
    calisti: g.calisma,
    'planli-durus': [...gecen.map(aralik), ...g.aralar.filter((a) => a.hal === 'planli-durus').map(aralik)],
    durdu: g.aralar.filter((a) => a.hal === 'durdu').map(aralik), durakli: g.aralar.filter((a) => a.hal === 'durakli').map(aralik),
    ariza: arizasi.filter((a) => a.hal === 'ariza').map(aralik), bakim: arizasi.filter((a) => a.hal === 'bakim').map(aralik),
  };
  let dolu: Aralik[] = [];
  const seritler = CIZELGE_HALLERI.flatMap((hal) => {
    const gorunen = cikar(araliklariBirlestir(katmanlar[hal].flatMap((a) => kirp(a, e.bas, g.simdi))), dolu);
    dolu = araliklariBirlestir([...dolu, ...gorunen]);
    return gorunen.map((a) => ({ hal, ...a }));
  }).sort((a, b) => a.bas - b.bas);

  // Çalışılan ya da bir duruşun içinde kalan mola ayrı satır olmaz; duruşun satırında dakikası yazar.
  const molalar = araliklariBirlestir(g.takvim);
  const ortulu = [...g.calisma, ...kayitli.map(aralik)];
  const satirlar = [
    ...kayitli.map((a) => ({ ...a, planliDk: a.hal === 'planli-durus' || a.bas < g.takvimBasi ? null : Math.round(kesisimDakika(molalar, a.bas, a.bit ?? g.simdi)) })),
    ...gecen.filter((d) => cikar(kirp(aralik(d), e.bas, g.simdi), ortulu).length > 0)
      .map((d) => ({ hal: 'planli-durus' as const, bas: d.bas, bit: d.bit > g.simdi ? null : d.bit, neden: d.baslik, planliDk: null })),
  ].sort((a, b) => a.bas - b.bas);
  return {
    bas: an(e.bas), bit: an(e.bit),
    seritler: seritler.map((s) => ({ hal: s.hal, bas: an(s.bas), bit: an(s.bit) })),
    duruslar: satirlar.map((s) => ({ hal: s.hal, bas: an(s.bas), bit: s.bit === null ? null : an(s.bit), neden: s.neden, planliDk: s.planliDk })),
    planlar: g.plan.flatMap((p) => kirp(p, g.simdi, e.bit).map((a) => ({ isEmriId: p.isEmriId, bas: an(a.bas), bit: an(a.bit) }))),
  };
}
