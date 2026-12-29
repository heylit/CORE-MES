import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import type { IsSatiri } from './is-gorunumu.ts';
import type { KokpitEmri, KokpitIsi } from './kurallar.ts';

// 4818: istasyonda elle verilen kalıcı sıra (çalışmanın w.istSira'sı: tezgâh -> iş kimlikleri). Kuyruk plan saatiyle görünür; bırakılan iş
// saat kilitlemeden sıraya girer. Son söz sunucunundur (istasyon-sirasi-kurallar.ts): başlamış, biten, kilitli ve bölünmüş işi listeden düşürür.
type Isler = Readonly<Record<string, KokpitIsi>>;
export type IstasyonSiralari = ReadonlyMap<string, readonly string[]>;

export function istasyonSiralari(c: Pick<PlanlamaCalismasi, 'w'>): Map<string, string[]> {
  const v = (c.w as Record<string, unknown> | undefined)?.['istSira'];
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return new Map();
  return new Map(Object.entries(v).flatMap(([m, l]) => {
    const idler = Array.isArray(l) ? [...new Set(l.filter((x): x is string => typeof x === 'string' && x !== ''))] : [];
    return idler.length > 0 ? [[m, idler] as const] : [];
  }));
}
// İş, listesindeki tezgâhta duruyorsa elle sıradadır.
export const elleSiradaMi = (s: IstasyonSiralari, x: Pick<IsSatiri, 'tezgah' | 'isId'>): boolean => x.tezgah !== null && (s.get(x.tezgah) ?? []).includes(x.isId);

const sirali = (isler: Isler, tezgah: string): KokpitIsi[] => Object.values(isler).filter((x) => x.m === tezgah && x.bitti !== true).sort((a, b) => a.S - b.S);
const oynar = (x: KokpitIsi): boolean => !x.basladi && !x.kilitli && !x.fason && x.pay === undefined;

// Bırakılan yer: tezgâhtaki bir işin önü ya da arkası; komsu null ise verilen saatten sonra başlayan ilk işin önü (yoksa sonu).
export type BirakmaYeri = { tezgah: string } & ({ komsu: string; once: boolean } | { komsu: null; baslangic: number });
export interface IstasyonIstegi { komut: Extract<TaslakKomutu, { tur: 'istasyon-sira' }>; isler: string[]; konum: number }

// Sıra: önündeki işler listeye girer (yerleri kesinleşir), arkasındakiler kuralla dizilir. Elle sıradaki bir işin önündeki boşluğa girmiş
// işler listeye alınmaz: alınsaydı sıradaki işi geciktirebilirlerdi. Yer değişmiyorsa null; iş listede zaten o yerdeyse (hazır olmayı bekliyor) 'sirada'.
// Kişinin sabitlediği iş zaten o yerdeyse de komut gider: sabitleme kalkar (5518).
export function istasyonaBirak(isler: Isler, siralar: IstasyonSiralari, isId: string, yer: BirakmaYeri): IstasyonIstegi | 'sirada' | null {
  const x = isler[isId];
  if (!x) return null;
  const kuyruk = sirali(isler, yer.tezgah).filter((y) => y.id !== isId);
  const i = yer.komsu === null ? kuyruk.findIndex((y) => y.S >= yer.baslangic - 1e-9) : kuyruk.findIndex((y) => y.id === yer.komsu);
  if (i < 0 && yer.komsu !== null) return null;
  const konum = i < 0 ? kuyruk.length : yer.komsu !== null && !yer.once ? i + 1 : i;
  const eski = x.m === yer.tezgah ? kuyruk.filter((y) => y.S < x.S).length : null;
  if (eski === konum && !x.kilitli) return null;
  const liste = (siralar.get(yer.tezgah) ?? []).filter((id) => id !== isId), listede = new Set(liste);
  const onde = kuyruk.slice(0, konum), ondeki = new Set(onde.map((y) => y.id));
  const sonListeli = onde.findLastIndex((y) => listede.has(y.id));
  const katilan = onde.slice(sonListeli + 1).filter(oynar).map((y) => y.id);
  const sira = [...liste.filter((id) => ondeki.has(id)), ...katilan, isId, ...liste.filter((id) => !ondeki.has(id))];
  const once = siralar.get(yer.tezgah);
  if (!x.kilitli && once?.length === sira.length && once.every((id, k) => id === sira[k])) return 'sirada';
  const arada = eski === null ? kuyruk.slice(konum) : kuyruk.slice(Math.min(eski, konum), Math.max(eski, konum));
  return { komut: { tur: 'istasyon-sira', tezgah: yer.tezgah, isId, sira }, isler: [...new Set([x.job, ...arada.map((y) => y.job)])], konum };
}

// Aynı tezgâhta bir öndeki ya da arkadaki yer değiştirebilen iş (↑ ↓); başlamış ve kilitli iş atlanır.
export function komsuIs(isler: Isler, isId: string, adim: -1 | 1): string | null {
  const x = isler[isId];
  if (!x) return null;
  const l = sirali(isler, x.m).filter((y) => y.id === isId || oynar(y));
  return l[l.findIndex((y) => y.id === isId) + adim]?.id ?? null;
}

// Rota: aynı emrin bu tezgâhtaki öncülünün önüne ya da ardılının arkasına bırakılmaz.
export function rotayaUyar(isler: Isler, emirler: Iterable<Pick<KokpitEmri, 'id' | 'adimlar'>>, isId: string, yer: BirakmaYeri): boolean {
  const x = isler[isId], ist = istasyonaBirak(isler, new Map(), isId, yer);
  if (!x || ist === null || ist === 'sirada') return true;
  const adimlar = new Map([...emirler].find((e) => e.id === x.job)?.adimlar.map((a) => [a.id, (a.onculler ?? []).map(([p]) => p)]) ?? []);
  const atalari = (id: string): Set<string> => { const y = new Set<string>(), bak = [id]; for (let a = bak.pop(); a !== undefined; a = bak.pop()) for (const p of adimlar.get(a) ?? []) if (!y.has(p)) { y.add(p); bak.push(p); } return y; };
  const kuyruk = sirali(isler, yer.tezgah).filter((y) => y.id !== isId && y.job === x.job), onde = new Set(sirali(isler, yer.tezgah).filter((y) => y.id !== isId).slice(0, ist.konum).map((y) => y.id));
  const ata = atalari(isId);
  return kuyruk.every((y) => (onde.has(y.id) ? !atalari(y.id).has(isId) : !ata.has(y.id)));
}

export function istasyonSirasiniKaldir(isler: Isler, siralar: IstasyonSiralari, tezgahlar: readonly string[]): { komut: TaslakKomutu; isler: string[] } | null {
  const l = tezgahlar.filter((m) => siralar.has(m)), emirler = [...new Set(l.flatMap((m) => siralar.get(m) ?? []).flatMap((id) => (isler[id] ? [isler[id].job] : [])))];
  return emirler.length === 0 ? null : { komut: { tur: 'istasyon-sira-kaldir', tezgahlar: l }, isler: emirler };
}

// Etkide adıyla yazılacak emirler: bu değişiklikle termini geçen ya da daha çok geciken. En geç kalan önce.
export function gecKalanlar(emirler: Iterable<Pick<KokpitEmri, 'id' | 'no' | 'termin' | 'bitis'>>, plan: unknown): { no: string; saat: number }[] {
  const ops = typeof plan === 'object' && plan !== null ? (plan as Record<string, unknown>)['ops'] : undefined;
  if (typeof ops !== 'object' || ops === null) return [];
  const son = new Map<string, number>();
  for (const r of Object.values(ops as Record<string, { job?: unknown; C?: unknown } | null>)) if (typeof r?.job === 'string' && typeof r.C === 'number') son.set(r.job, Math.max(son.get(r.job) ?? -Infinity, r.C));
  return [...emirler].flatMap((e) => {
    const C = son.get(e.id);
    if (C === undefined || e.termin === null || C <= e.termin + 0.05 || (e.bitis !== null && C <= Math.max(e.bitis, e.termin) + 0.05)) return [];
    return [{ no: e.no, saat: C - e.termin }];
  }).sort((a, b) => b.saat - a.saat);
}
