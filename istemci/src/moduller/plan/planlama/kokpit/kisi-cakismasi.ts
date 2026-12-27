import type { Derleme, OkunanPlan, PlanIslemi } from '../motor/kurallar.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { mesaiTakvimi } from './kurallar.ts';
import { personelUyarisi } from './personel-uyarisi.ts';
import { bitisYazisi } from './tablo.ts';

// 5291 (kullanıcı kararı b): personel ve yetkinlik kısıtı açıkken de plan, iki istasyonu tek bilen kişiye aynı saatte iki makine verebilir; motor
// yalnız toplam ve istasyon başına kişi sayar. Plan değişmez, Kokpit çakışan saatleri söyler. Her aralıkta süren işler, o saatte çalışan ve makineyi
// çalıştırabilen kişilere dağıtılır; herkese ayrı kişi düşmüyorsa çakışmadır. Aynı işlerin çakıştığı saatler tek kayıtta toplanır. Saf.
// `eksik`: o saatte o işlere bakabilenlerden eksik bildirilen kişi sayısı (kim olduğu bilinmez).
export interface KisiCakismasi { isler: string[]; kisiler: string[]; eksik: number; araliklar: { S: number; C: number }[] }

const ESIK = 1e-6, EN_KISA = 1 / 60;
// `bakar` baktığı tezgâhlar; `istasyonlar` bildiği istasyonlar; `W` çalıştığı saatler, sıralı.
interface Calisan { ad: string; bakar: ReadonlySet<string>; istasyonlar: ReadonlySet<string>; W: [number, number][] }
// Eksik bildirimi (`id` null) bir tezgâhın değil istasyonundur: eksik olan, o istasyonu bilen ve o saatte çalışan herhangi biri olabilir.
type Yuk = { id: string; m: string; op: number } | { id: null; istasyon: string; op: number };

const elKisisi = (m: string): string | null => /^kisi-(\d+)/.exec(m)?.[1] ?? null;
const nesneMi = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function calisanlar(c: PlanlamaCalismasi, cx: Derleme, tezgahlar: readonly string[], ilk: number, son: number): Calisan[] {
  const t = mesaiTakvimi(c), personel = c.D.personel ?? [];
  const listesi = new Map(personel.map((p) => [String(p.id), new Set((Array.isArray(p['makineler']) ? p['makineler'] : []).map(String).filter((m) => cx.M[m] !== undefined))]));
  const kayitli = new Set([...listesi.values()].flatMap((l) => [...l]));
  const bakan = (id: string | null, gruplar: ReadonlySet<string>) => (m: string): boolean => {
    const el = elKisisi(m);
    if (el !== null) return el === id;
    return kayitli.has(m) ? id !== null && listesi.get(id)?.has(m) === true : gruplar.has(cx.M[m]?.grup ?? '');
  };
  const vardiyasi = (p: (typeof personel)[number], d: number): [number, number] | null => {
    const v = t.kisiVardiyasi(d, p);
    return t.vardiyalari(d).includes(v) && !t.devamsiz.has(`${String(p.id)}@${String(d)}`) ? t.pencere(d, v) : null;
  };
  const l = personel.map((p): Calisan => ({
    ad: p.ad ?? String(p.id), bakar: new Set(tezgahlar.filter(bakan(String(p.id), new Set((p.gruplar ?? []).map(String))))),
    istasyonlar: new Set([...(p.gruplar ?? []).map(String), ...[...listesi.get(String(p.id)) ?? []].map((m) => cx.M[m]!.grup)]),
    W: Array.from({ length: son - ilk + 1 }, (_, i) => vardiyasi(p, ilk + i)).filter((w) => w !== null),
  }));
  // Ek mesaiye kalan kişi yalnız o tezgâha (makine listesi yoksa istasyonuna) bakar; izinliyse ya da kendi vardiyasıyla çakışıyorsa sayılmaz (motorla aynı).
  for (const e of [...c.ekMesai, ...c.olaylar.filter((x) => x['tip'] === 'mesai')]) {
    const m = String(e['m']), gun = Number(e['gun']), w = t.pencere(gun, String(e['vardiya']));
    if (w === null || cx.M[m] === undefined) continue;
    const grup = cx.M[m].grup, istasyonlar = new Set([grup]), bakar = new Set(tezgahlar.filter((x) => (kayitli.has(m) || elKisisi(m) !== null ? x === m : !kayitli.has(x) && elKisisi(x) === null && cx.M[x]?.grup === grup)));
    if (e['personel'] === undefined || e['personel'] === null) { l.push({ ad: 'Ek mesai operatörü', bakar, istasyonlar, W: [w] }); continue; }
    const p = personel.find((x) => String(x.id) === String(e['personel']));
    if (p === undefined || t.devamsiz.has(`${String(p.id)}@${String(gun)}`)) continue;
    if ([gun - 1, gun].some((d) => { const o = vardiyasi(p, d); return o !== null && o[0] < w[1] && w[0] < o[1]; })) continue;
    l.push({ ad: p.ad ?? String(p.id), bakar, istasyonlar, W: [w] });
  }
  return l;
}

// Yükleri kişilere dağıtır (yük artırma yolu, en büyük akış). Dağıtılamayan her yük için ona yolu olan işler ve kişiler bir çakışmadır: o işlere o
// kişilerden başkası bakamaz; aynı kişileri bekleyen dağıtılamamış işler tek çakışmadır. Bakacak kimsenin
// kalmadığı iş (kişisi olmayan, izinli ya da eksik istasyon) bu uyarının konusu değildir: orada kimse iki işte değildir.
function dagitilamayan(yukler: readonly Yuk[], kisiler: readonly Calisan[]): Omit<KisiCakismasi, 'araliklar'>[] {
  const bos = kisiler.map(() => 1), pay = yukler.map(() => kisiler.map(() => 0)), bakar = yukler.map((y) => kisiler.map((k) => (y.id === null ? k.istasyonlar.has(y.istasyon) : k.bakar.has(y.m))));
  const yol = (i: number, n: number, gorulen: Set<number>): number => {
    for (let j = 0; j < kisiler.length; j++) {
      if (!bakar[i]![j] || gorulen.has(j)) continue;
      gorulen.add(j);
      if (bos[j]! > ESIK) { const a = Math.min(n, bos[j]!); bos[j]! -= a; pay[i]![j]! += a; return a; }
      for (let q = 0; q < yukler.length; q++) {
        if (q === i || pay[q]![j]! <= ESIK) continue;
        const a = yol(q, Math.min(n, pay[q]![j]!), gorulen);
        if (a > 0) { pay[q]![j]! -= a; pay[i]![j]! += a; return a; }
      }
    }
    return 0;
  };
  const acik: number[] = [];
  yukler.forEach((y, i) => { for (let n = y.op; n > ESIK;) { const a = yol(i, n, new Set()); if (!(a > 0)) { acik.push(i); break; } n -= a; } });
  const gruplar: { isler: Set<number>; kisiler: Set<number> }[] = [];
  for (const i of acik) {
    if (gruplar.some((g) => g.isler.has(i))) continue;
    const isler = new Set([i]), kume = new Set<number>();
    for (const q of isler) kisiler.forEach((_, j) => { if (bakar[q]![j] && !kume.has(j)) { kume.add(j); yukler.forEach((__, z) => { if (pay[z]![j]! > ESIK || (acik.includes(z) && bakar[z]![j])) isler.add(z); }); } });
    gruplar.push({ isler, kisiler: kume });
  }
  return gruplar.map((g) => ({
    isler: [...g.isler].flatMap((i) => yukler[i]!.id ?? []).sort(), eksik: [...g.isler].reduce((n, i) => n + (yukler[i]!.id === null ? yukler[i]!.op : 0), 0),
    kisiler: [...new Set([...g.kisiler].map((j) => kisiler[j]!.ad))].sort((a, b) => a.localeCompare(b, 'tr')),
  })).filter((g) => g.isler.length > 1 && g.kisiler.length - g.eksik > ESIK);
}

export function kisiCakismalari(c: PlanlamaCalismasi, p: OkunanPlan | null, cx: Derleme): KisiCakismasi[] {
  if (p === null || personelUyarisi(c) !== null) return [];
  const bas = (r: PlanIslemi): number => Math.max(r.Su ?? r.S, cx.now);
  const isler = Object.values(p.ops).filter((r) => !r.fas && r.bitti !== true && (cx.M[r.m]?.op ?? 0) > ESIK && r.C > bas(r));
  if (isler.length < 2) return [];
  const parca = isler.flatMap((r) => cx.M[r.m]!.sw.flatMap(([a, b]) => { const S = Math.max(a, bas(r)), C = Math.min(b, r.C); return C - S > ESIK ? [{ S, C, r }] : []; })).sort((x, y) => x.S - y.S);
  if (parca.length < 2) return [];
  const ilk = Math.floor(parca[0]!.S / 24) - 1, son = Math.floor(parca.reduce((x, y) => Math.max(x, y.C), 0) / 24);
  const t = mesaiTakvimi(c), eksik = c.olaylar.filter((e) => nesneMi(e) && e['tip'] === 'eksik' && e['grup'] !== 'ayar').flatMap((e) => {
    const w = t.pencere(Number(e['gun']), String(e['vardiya']));
    return w === null ? [] : [{ S: w[0], C: w[1], y: { id: null, istasyon: String(e['grup']), op: Number(e['n']) || 0 } }];
  });
  const kisiler = calisanlar(c, cx, [...new Set(parca.map((x) => x.r.m))], ilk, son).filter((k) => k.W.length > 0 && (k.bakar.size > 0 || eksik.some((e) => k.istasyonlar.has(e.y.istasyon))));
  const sinirlar = [...new Set([...parca.flatMap((x) => [x.S, x.C]), ...kisiler.flatMap((k) => k.W.flat()), ...eksik.flatMap((e) => [e.S, e.C])])].sort((a, b) => a - b);
  const cikti = new Map<string, KisiCakismasi>();
  const pencereSirasi = kisiler.map(() => 0);
  let suren: typeof parca = [], sira = 0;
  for (let i = 0; i + 1 < sinirlar.length; i++) {
    const a = sinirlar[i]!, b = sinirlar[i + 1]!;
    while (sira < parca.length && parca[sira]!.S <= a + ESIK) suren.push(parca[sira++]!);
    suren = suren.filter((x) => x.C > a + ESIK);
    if (suren.length < 2) continue;
    const calisan = kisiler.filter((k, j) => {
      while ((k.W[pencereSirasi[j]!]?.[1] ?? Infinity) <= a + ESIK) pencereSirasi[j]!++;
      return (k.W[pencereSirasi[j]!]?.[0] ?? Infinity) <= a + ESIK;
    });
    const yukler: Yuk[] = [...eksik.filter((e) => e.S <= a + ESIK && e.C > a + ESIK).map((e) => e.y), ...suren.map((x) => ({ id: x.r.id, m: x.r.m, op: cx.M[x.r.m]!.op }))];
    for (const g of dagitilamayan(yukler, calisan)) {
      const anahtar = JSON.stringify(g.isler);
      if (!cikti.has(anahtar)) cikti.set(anahtar, { ...g, araliklar: [] });
      // Araya aynı kişilerin üçüncü işi girince ilk çiftin aralığı bölünmez: çakışma o sürede de sürer.
      for (const [k, y] of cikti) {
        const sonAralik = y.araliklar.at(-1);
        if (sonAralik !== undefined && a - sonAralik.C <= ESIK && y.isler.every((x) => g.isler.includes(x)) && (k === anahtar || y.kisiler.join() === g.kisiler.join())) sonAralik.C = b;
        else if (k === anahtar) y.araliklar.push({ S: a, C: b });
      }
    }
  }
  return [...cikti.values()].map((x) => ({ ...x, araliklar: x.araliklar.filter((r) => r.C - r.S > EN_KISA) })).filter((x) => x.araliklar.length > 0).sort((x, y) => x.araliklar[0]!.S - y.araliklar[0]!.S);
}

// Satırın yazıları. Kişi adları ilk aralığındır; "yalnız ... bakabiliyor" o saatte çalışanlar içindir (izinli ya da başka vardiyadaki sayılmaz).
export function cakismaYazisi(x: KisiCakismasi, zaman: (t: number) => string, isAdi: (id: string) => string): { saat: string; isler: string; neden: string } {
  const [ilk] = x.araliklar, l = x.isler.map(isAdi).sort((a, b) => a.localeCompare(b, 'tr', { numeric: true })), kisi = x.kisiler.join(', ');
  return {
    saat: `${ilk === undefined ? '' : `${zaman(ilk.S)}–${bitisYazisi(zaman, ilk.S, ilk.C)}`}${x.araliklar.length > 1 ? ` ve ${String(x.araliklar.length - 1)} aralık daha` : ''}`,
    isler: l.length > 1 ? `${l.slice(0, -1).join(', ')} ve ${l.at(-1) ?? ''}` : l.join(''),
    neden: x.kisiler.length === 1 && x.eksik === 0
      ? `${l.length === 2 ? 'İkisine' : 'Hepsine'} de o saatte yalnız ${kisi} bakabiliyor`
      : `${String(l.length)} iş, ${String(x.kisiler.length)} kişi${x.eksik > 0 ? ` (${String(x.eksik)} eksik bildirildi)` : ''}: ${kisi}`,
  };
}
