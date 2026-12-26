import type { KaynakAdlari } from '../kaynak-kodu.tsx';
import { calisilir, ekMesailer, ekMesaiTezgahiMi, haftaGunu, normalVardiyadaMi, planIsleri, vardiyalar, type EkMesai, type PlanIsi, type Takvim, type Vardiya } from '../maliyet/kurallar.ts';
import type { PlanlamaCalismasi, Tezgah } from '../tipler.ts';
import { ufukGunu } from '../ufuk-olcegi.ts';

// Kapasite: tezgâhın, grubun ya da kişinin bir gün ya da hafta içinde açık saatinin ne kadarının dolu olduğu.
export type Kaynak = 'tezgah' | 'grup' | 'kisi';
export type Boy = 'gun' | 'hafta';
export type Suzgec = 'hepsi' | 'dolu' | 'ek';
export const GUN_ADEDI = 14;
export const HAFTA_ADEDI = 8;
// Bu yüzdeden sonra tezgâhta boş yer kalmamış sayılır.
export const TAM_DOLU = 98;
const ACIK_ESIGI = 0.05;

export interface Aralik { a: number; b: number; bugun: boolean }
export interface PlanliEkMesai { e: EkMesai; i: number }
// yuzde null: o aralıkta çalışma saati yok. plansiz: aralık planın son gününden sonradır.
export interface KapasiteHucresi extends Aralik { acik: number; dolu: number; yuzde: number | null; plansiz: boolean; ek: PlanliEkMesai[] }
export interface KapasiteSatiri { id: string; ad: string; alt: string; tezgahlar: Tezgah[]; h: KapasiteHucresi[]; enCok: number; isler: PlanIsi[] }

const HAFTA = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
// Haftalar pazartesi başlar; ilk aralık bugünü ya da bu haftayı kapsar.
export function araliklar(D: PlanlamaCalismasi['D'], simdi: number, boy: Boy): Aralik[] {
  const bugun = Math.floor(simdi / 24); const n = boy === 'gun' ? 1 : 7;
  const ilk = boy === 'gun' ? bugun : bugun - HAFTA.indexOf(haftaGunu(D, bugun));
  return Array.from({ length: boy === 'gun' ? GUN_ADEDI : HAFTA_ADEDI }, (_, i) => ({ a: (ilk + i * n) * 24, b: (ilk + (i + 1) * n) * 24, bugun: i === 0 }));
}

// Geçmiş saat ne açık ne dolu sayılır: ilk aralık şimdiden başlar.
export function hucreKur(T: Takvim, tezgahlar: readonly Tezgah[], isler: readonly PlanIsi[], ek: readonly PlanliEkMesai[], x: Aralik, simdi: number): KapasiteHucresi {
  let acik = 0, dolu = 0;
  for (const t of tezgahlar) {
    const W = T.M[t.id]?.rw ?? []; const a = Math.max(x.a, simdi);
    acik += calisilir(W, a, x.b);
    for (const r of isler) if (r.m === t.id && r.C > a && r.S < x.b) dolu += calisilir(W, Math.max(r.S, a), Math.min(r.C, x.b));
  }
  const plansiz = x.a >= ufukGunu() * 24;
  return { ...x, acik, dolu, plansiz, yuzde: acik > ACIK_ESIGI && !plansiz ? Math.min(100, Math.round((dolu / acik) * 100)) : null, ek: ek.filter(({ e }) => tezgahlar.some((t) => t.id === e.m) && e.gun * 24 >= x.a && e.gun * 24 < x.b) };
}

function grupAlti(l: readonly Tezgah[]): string {
  const t = l.filter((x) => ekMesaiTezgahiMi(x.id)).length; const k = l.length - t;
  return [t > 0 ? `${String(t)} tezgâh` : '', k > 0 ? `${String(k)} kişi` : ''].filter(Boolean).join(', ');
}
// Kimliği sayı olan vardiya sırasıyla, ötekiler kendi adıyla okunur; "Gündüz" ile "Gündüz vardiyası" aynı yazılır.
export function vardiyaAdi(id: string): { yalin: string; i: string } {
  if (/^\d+$/.test(id)) return { yalin: `${id}. vardiya`, i: `${id}. vardiyayı` };
  const ad = id.replace(/\s*vardiya(sı)?$/i, '');
  return { yalin: `${ad} vardiyası`, i: `${ad} vardiyasını` };
}

export function kapasiteSatirlari({ c, T, simdi, kaynak, boy, adlar }: { c: PlanlamaCalismasi; T: Takvim; simdi: number; kaynak: Kaynak; boy: Boy; adlar: KaynakAdlari }): KapasiteSatiri[] {
  const l = araliklar(c.D, simdi, boy); const isler = planIsleri(c).filter((r) => !r.fas && Number.isFinite(r.S) && Number.isFinite(r.C)); const ek = ekMesailer(c).map((e, i) => ({ e, i }));
  const makine = c.D.tezgahlar.filter((t) => ekMesaiTezgahiMi(t.id));
  const kumeler: { id: string; ad: string; alt: string; tezgahlar: Tezgah[] }[] = [];
  if (kaynak === 'grup') {
    const g = new Map<string, Tezgah[]>();
    // Kişiyle yürüyen iş de grubunun yüküdür.
    for (const t of c.D.tezgahlar) { const k = t.grup == null ? '' : String(t.grup); g.set(k, [...(g.get(k) ?? []), t]); }
    for (const [k, tezgahlar] of g) kumeler.push({ id: k, ad: k === '' ? 'Grubu olmayan' : adlar.grup(k), alt: grupAlti(tezgahlar), tezgahlar });
  } else {
    for (const t of kaynak === 'tezgah' ? makine : c.D.tezgahlar.filter((x) => !ekMesaiTezgahiMi(x.id))) {
      const ad = adlar.kaynak(t.id); const alt = t.ad ?? '';
      kumeler.push({ id: t.id, ad, alt: alt === ad ? '' : alt, tezgahlar: [t] });
    }
  }
  return kumeler.map((k): KapasiteSatiri => {
    const kendi = isler.filter((r) => k.tezgahlar.some((t) => t.id === r.m)); const h = l.map((x) => hucreKur(T, k.tezgahlar, kendi, ek, x, simdi));
    return { ...k, h, isler: kendi, enCok: Math.max(0, ...h.map((x) => x.yuzde ?? 0)) };
  }).sort((x, y) => y.h.reduce((s, z) => s + z.dolu, 0) - x.h.reduce((s, z) => s + z.dolu, 0) || x.ad.localeCompare(y.ad, 'tr'));
}

export const suzgeceUyar = (r: KapasiteSatiri, s: Suzgec): boolean => (s === 'hepsi' ? true : s === 'dolu' ? r.enCok >= TAM_DOLU : r.h.some((x) => x.ek.length > 0));
export function kapasiteAra(l: readonly KapasiteSatiri[], q: string, emirNo: (job: string) => string): KapasiteSatiri[] {
  const k = (s: string): string => s.toLocaleLowerCase('tr-TR'); const a = k(q.trim());
  return l.filter((r) => [r.ad, r.alt, ...r.isler.map((x) => emirNo(x.job))].some((s) => k(s).includes(a)));
}
// 0 boş, 1 az dolu, 2 yarıdan çok, 3 dolmak üzere, 4 tam dolu.
export const doluKademesi = (y: number): 0 | 1 | 2 | 3 | 4 => (y >= TAM_DOLU ? 4 : y >= 85 ? 3 : y >= 50 ? 2 : y > 0 ? 1 : 0);
// Plana alınmamış siparişin yükü doluluğa girmez; biten ve iptal edilen sayılmaz.
export function planDisiSiparis(c: PlanlamaCalismasi, biten: ReadonlySet<string>): number {
  const planda = new Set(planIsleri(c).map((r) => r.job));
  return c.D.siparisler.filter((s) => s.iptal !== true && !biten.has(s.id) && !planda.has(s.id)).length;
}
export const hucreIsleri = (r: KapasiteSatiri, x: Aralik): PlanIsi[] => r.isler.filter((y) => y.C > x.a && y.S < x.b).sort((p, q) => p.S - q.S);

// Gece yarısını geçen vardiya ertesi gün biter.
function vardiyaBitisi(v: Vardiya, gun: number): number {
  const [s = 0, d = 0] = v.bit.split(':').map(Number);
  return gun * 24 + s + d / 60 + (v.bit <= v.bas ? 24 : 0);
}
// Tezgâhın o gün kapalı olan ve daha bitmemiş, ek mesaiyle açılabilecek vardiyaları.
export const acilabilirVardiyalar = (c: PlanlamaCalismasi, m: string, gun: number, simdi: number): Vardiya[] =>
  !ekMesaiTezgahiMi(m) ? [] : vardiyalar(c.D, gun).filter((v) => vardiyaBitisi(v, gun) > simdi && !ekMesailer(c).some((e) => e.m === m && e.gun === gun && e.vardiya === v.id) && !normalVardiyadaMi(c, m, gun, v.id));

const birOku = <T extends string>(l: readonly T[], x: string | null): T => l.find((y) => y === x) ?? l[0]!;
export const kaynakOku = (x: string | null): Kaynak => birOku(['tezgah', 'grup', 'kisi'], x);
export const sureOku = (x: string | null): Boy | 'yil' => birOku(['gun', 'hafta', 'yil'], x);
