import type { OkunanPlan } from '../motor/kurallar.ts';
import { rotayaUyar, type BirakmaYeri } from './istasyon-sirasi.ts';
import type { KokpitEmri, KokpitIsi, KokpitModeli } from './kurallar.ts';

// 5518: Gantt'ta işin üstüne bırakılan iş o makinenin sırasına girer (saat kilitlenmez), boş saate bırakılan o saate sabitlenir. Yer burada
// yalnız istenir: saati motor dizince kurar, sonucu şerit yazar.
type Isler = Readonly<Record<string, KokpitIsi>>;
type Yer = { komsu: string; once: boolean };

// Çok dar çubuğun bırakma alanı en az bu kadar noktadır; yoksa gün ölçeğinde sol ve sağ yarı seçilemez.
export const BIRAKMA_EN_AZ = 12;
const E = 0.02;
const yerinde = (x: KokpitIsi): boolean => x.basladi || x.kilitli;

// İstasyon sırasına giremeyen iş (bölünmüş pay, süren, durdurulan) işin üstünde de bırakıldığı saate sabitlenir.
export const sirayaGirer = (x: KokpitIsi): boolean => !x.basladi && x.bitti !== true && !x.fason && x.pay === undefined && x.durdurmaBekliyor !== true;

// İmlecin altındaki iş ve yakın kenarı. Kendi yerinin üstü ve biten iş boş sayılır. px: bir saatin eni.
export function ustundekiIs(isler: Isler, tezgah: string, isId: string, saat: number, px: number): Yer | null {
  const kendi = isler[isId];
  if (kendi?.m === tezgah && saat >= kendi.S && saat <= kendi.C) return null;
  let en: { id: string; uzak: number; once: boolean } | null = null;
  for (const y of Object.values(isler)) {
    if (y.m !== tezgah || y.id === isId || y.bitti === true || y.fason) continue;
    const son = Math.max(y.C, y.S + BIRAKMA_EN_AZ / px);
    if (saat < y.S || saat > son) continue;
    const once = saat - y.S <= son - saat, uzak = Math.min(saat - y.S, son - saat);
    if (en === null || uzak < en.uzak) en = { id: y.id, uzak, once };
  }
  return en === null ? null : { komsu: en.id, once: en.once };
}

// Başlamış ya da sabit işin önüne geçilmez: iş ardına, ona bitişik başka sabit iş varsa zincirin sonuna girer.
export function sabitinArdi(isler: Isler, isId: string, yer: Yer): Yer & { sabit?: true } {
  const h = isler[yer.komsu];
  if (h === undefined || !yerinde(h)) return yer;
  const l = Object.values(isler).filter((y) => y.m === h.m && y.id !== isId && y.bitti !== true).sort((a, b) => a.S - b.S);
  let son = h;
  for (const y of l.slice(l.indexOf(h) + 1)) { if (!yerinde(y) || y.S > son.C + E) break; son = y; }
  return { komsu: son.id, once: false, sabit: true };
}

export const ORTAK_SABIT = 'İş canlı planda sabitlenmiş.';
// Bırakmadan önce bilinen ret; son söz sunucunundur.
export function sirayaRet(isler: Isler, emirler: Iterable<Pick<KokpitEmri, 'id' | 'adimlar'>>, ortakSabit: ReadonlySet<string>, isId: string, yer: BirakmaYeri): string | null {
  if (ortakSabit.has(isId)) return ORTAK_SABIT;
  return rotayaUyar(isler, emirler, isId, yer) ? null : 'Aynı emrin önceki ya da sonraki adımı bu sıraya izin vermez.';
}
// Özetteki "Sabitle" ve "Sabitlemeyi çöz" neden kapalı; açıksa null.
export function sabitlemeNedeni(x: KokpitIsi, simdi: number, ortak: boolean, ortakYetki: boolean): string | null {
  if (x.bitti === true || x.basladi) return 'Başlamış iş yerinde kalır';
  if (x.pay !== undefined) return 'Bölünmüş adım buradan sabitlenmez; parçayı tahtada taşıyın';
  if (x.kilitli) return ortak && !ortakYetki ? 'Canlı plandaki sabitlemeyi çözmek plan kilitleme yetkisi ister' : null;
  return x.S < simdi ? 'Başlama saati geçmiş; önce yeni saate taşıyın' : null;
}

// Dizildikten sonra: iş nerede, istenen işin yanında mı; değilse nedeni.
export interface SonSiralama { isId: string; tezgah: string; komsu: string; once: boolean; onceki: number }
export interface SiraSonucu { isId: string; komsu: string; once: boolean; S: number; tezgah: string; tuttu: boolean; neden: string | null }
type Model = Pick<KokpitModeli, 'isler' | 'emirler'>;
export function siraSonucu(m: Model, p: Pick<OkunanPlan, 'warn'> | null, son: SonSiralama, ad: (isId: string) => string): SiraSonucu | null {
  const x = m.isler[son.isId], h = m.isler[son.komsu];
  if (!x) return null;
  const l = Object.values(m.isler).filter((y) => y.m === x.m && y.bitti !== true).sort((a, b) => a.S - b.S);
  const i = l.indexOf(x), j = h === undefined ? -1 : l.indexOf(h);
  const tuttu = x.m === son.tezgah && (j < 0 || (son.once ? i === j - 1 : i === j + 1));
  return { isId: x.id, komsu: son.komsu, once: son.once, S: x.S, tezgah: x.m, tuttu, neden: tuttu ? null : tutmamaNedeni(m, p, x, ad) };
}
function tutmamaNedeni(m: Model, p: Pick<OkunanPlan, 'warn'> | null, x: KokpitIsi, ad: (isId: string) => string): string {
  const adimlar = m.emirler.find((e) => e.id === x.job)?.adimlar ?? [], op = (id: string): string => `${String(adimlar.findIndex((a) => a.id === id) + 1)}. adımı`;
  // En geç biten önceki adım işin başlangıcını tutuyorsa neden odur; sabitse ayrıca söylenir.
  const onceki = (adimlar.find((a) => a.id === x.id)?.onculler ?? []).flatMap(([id]) => m.isler[id] ?? []).sort((a, b) => b.C - a.C)[0];
  if (onceki !== undefined && onceki.C >= x.S - 1) return `emrin ${op(onceki.id)}${onceki.kilitli ? ' sabit, onu' : 'nı'} bekliyor`;
  const w = p?.warn.find((y) => y.t === 'sira' && y.id === x.id)?.txt;
  if (w !== undefined) return w.slice(w.indexOf('; ') + 2).replace(/[^\s;,()]+\.\d+/g, (id) => (m.isler[id] ? ad(id) : id));
  return 'planlama boşluğa sığan başka işi araya aldı';
}
