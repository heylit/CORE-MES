import type { BekleyenDegisiklik } from '../tipler.ts';

// 4402: "Planı güncelle"nin basmadan önceki özeti ve sonucundaki yeni emir sayımı. Saf.

// Yeni emir: plan kurulduğunda çalışmada olmayan emir; kayıtlı planın hesabında (J) yoktur, planda işi de yoktur (sunucu
// motor/degerlendir.js yeniEmirler ile aynı ölçü). J'si olmayan eski kayıtta yerleşmeme kaydı da yoktur. Emir listesi Kokpit'inkidir:
// biten ve adımı olmayan emir orada yoktur.
export function yeniEmirleri(cozum: object | null, emirler: readonly { id: string }[]): Set<string> {
  if (cozum === null) return new Set();
  const plan = cozum as { ops?: unknown; fail?: unknown; J?: unknown };
  const izli = new Set<string>();
  const ops = typeof plan.ops === 'object' && plan.ops !== null ? Object.values(plan.ops as Record<string, { job?: unknown } | null>) : [];
  for (const r of ops) if (r && typeof r.job === 'string') izli.add(r.job);
  const J = typeof plan.J === 'object' && plan.J !== null ? plan.J as Record<string, unknown> : null;
  if (J === null && Array.isArray(plan.fail)) for (const id of plan.fail) { const s = String(id), i = s.lastIndexOf('.'); if (i > 0) izli.add(s.slice(0, i)); }
  return new Set(emirler.map((e) => e.id).filter((id) => !izli.has(id) && !(J !== null && Object.hasOwn(J, id))));
}

export const BUTUN_ISLER = 'Rota ya da ayar değişti; bütün işlerin saati yeniden hesaplanır, sıra korunur. Sıranın da değişmesi için Baştan kur.';
const NEDEN_EN_COK = 2;

// Bekleyen satırların istediği işler: '*' bütün işlerdir (sunucu planUygula). Yeni emirler sayılır, kalan emirlerin saati yeniden hesaplanır;
// neden o emirleri isteyen satırların adıdır (en çok iki). Boş parça yazılmaz.
// Bu basışta işlenecek yeni emirler: '*' bütün yeni emirleri işler, değilse yalnız bekleyen satırların istediklerini (sunucu planUygula).
export function islenecekYeniler(liste: readonly BekleyenDegisiklik[], yeni: ReadonlySet<string>): Set<string> {
  const isler = new Set(liste.flatMap((b) => b.isler));
  return isler.has('*') ? new Set(yeni) : new Set([...yeni].filter((id) => isler.has(id)));
}
export function guncellemeOzeti(liste: readonly BekleyenDegisiklik[], yeni: ReadonlySet<string>): string {
  const isler = new Set(liste.flatMap((b) => b.isler));
  const hepsi = isler.has('*');
  const yeniSay = islenecekYeniler(liste, yeni).size;
  const parca: string[] = yeniSay > 0 ? [`${String(yeniSay)} yeni emir yerleşecek`] : [];
  if (hepsi) return [...parca, BUTUN_ISLER].join(' · ');
  const oteki = new Set([...isler].filter((id) => !yeni.has(id)));
  if (oteki.size > 0) {
    const neden = [...new Set(liste.filter((b) => b.isler.some((id) => oteki.has(id))).map((b) => b.ne.trim()).filter(Boolean))];
    const ek = neden.length > NEDEN_EN_COK ? ` +${String(neden.length - NEDEN_EN_COK)}` : '';
    parca.push(`${String(oteki.size)} emrin saatleri yeniden hesaplanacak${neden.length > 0 ? ` (${neden.slice(0, NEDEN_EN_COK).join(', ')}${ek})` : ''}`);
  }
  return [...parca, 'sıra korunur'].join(' · ');
}

// Güncellemenin sonucunda yeni emirler: bütün adımları planda olan yerleşti, en az bir adımı planda olmayan yerleşemedi (Engeller nedenini söyler).
export interface YeniEmirSonucu { yerlesti: number; yerlesemedi: number }
export function yeniEmirSonucu(yeni: ReadonlySet<string>, sonra: { emirler: readonly { id: string; durum: string }[] }): YeniEmirSonucu {
  let yerlesti = 0, yerlesemedi = 0;
  for (const e of sonra.emirler) if (yeni.has(e.id)) { if (e.durum === 'plansiz') yerlesemedi++; else yerlesti++; }
  return { yerlesti, yerlesemedi };
}
