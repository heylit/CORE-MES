import type { TakipIsi } from '#paylasilan/sozlesme/is-takibi.ts';
import { isinYeri, kuyrukIsiMi, planEtiketi, tmiPlani, yayinda, type PlanReferansi, type PlanliPaket } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { bolunmusMu, kontrolLotu, parcaNumarasi } from '../../../../../../arkon/web/src/data/parca.ts';
import type { Pkg, Result, User } from '../../../../../../arkon/shared/model.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { gunAySaat, sayi } from '../cekirdek/bicim.ts';
import type { IstasyonSatiri } from '../cekirdek/tesis.ts';
import { aramayaUyar, kapsamdaMi, terminMetni, yapilacakVarMi, type Kapsam, type Yapilacak } from './kurallar.ts';

// 5559: tek tahtanın saf kuralları. İki veri birleşir: iş takibi (durum, malzeme, eylem; iş başına bir satır) ve istasyon sırası (paketler;
// bölünmüş işte pay başına bir satır). Anahtar pakettir; paketi okunmamış iş kendi kimliğiyle durur.
export type Dizilim = 'istasyon' | 'makine' | 'kisi' | 'durum';
export const DIZILIMLER: readonly Dizilim[] = ['istasyon', 'makine', 'kisi', 'durum'];
export type KartTuru = 'is' | 'pay' | 'butun' | 'disi';
export interface TahtaIsi { anahtar: string; tur: KartTuru; p: Pkg | null; r: Result | null; s: TakipIsi | null }

const tmiAlani = (p: PlanliPaket): PlanliPaket['tmi'] => p.tmi;
export const isEmriKimligi = (p: Pkg): number | null => p.tmi?.isEmriId ?? null;
const turu = (p: Pkg): KartTuru => (bolunmusMu(p) ? 'butun' : parcaNumarasi(p) !== null || kontrolLotu(p) !== null ? 'pay' : isEmriKimligi(p) !== null ? 'is' : 'disi');
export const bittiMi = (i: TahtaIsi): boolean => i.r?.state === 'done' || (i.p !== null && tmiAlani(i.p)?.bitti === true);
const takipAnahtari = (id: number): string => `is:${String(id)}`;

// Sıra sütunlarının işleri: her paket bir kart; paketi hiç olmayan iş de kaybolmaz. Biten paketin işi takipte bir süre daha görünür,
// ondan ikinci kart açılmaz.
export function tahtaIsleri(paketler: readonly Pkg[], sonuclar: Readonly<Record<string, Result>>, takip: readonly TakipIsi[], bitenler = false): TahtaIsi[] {
  const takipte = new Map(takip.map((s) => [s.isEmriId, s]));
  const paketli = new Set(paketler.map(isEmriKimligi));
  const l = paketler.map((p): TahtaIsi => ({ anahtar: p.id, tur: turu(p), p, r: sonuclar[p.id] ?? null, s: takipte.get(isEmriKimligi(p) ?? -1) ?? null }));
  return [
    ...l.filter((i) => bitenler || !bittiMi(i)),
    ...takip.filter((s) => !paketli.has(s.isEmriId)).map((s): TahtaIsi => ({ anahtar: takipAnahtari(s.isEmriId), tur: 'is', p: null, r: null, s })),
  ];
}
// Durum sütunlarının işleri: iş başına bir kart. Bölünmüş işin sırası paylarındadır, kartı paket taşımaz.
export function durumIsleri(takip: readonly TakipIsi[], paketler: readonly Pkg[], sonuclar: Readonly<Record<string, Result>>): TahtaIsi[] {
  const paketi = new Map(paketler.filter((p) => turu(p) === 'is').map((p) => [isEmriKimligi(p), p]));
  return takip.map((s) => {
    const p = paketi.get(s.isEmriId) ?? null;
    return { anahtar: p?.id ?? takipAnahtari(s.isEmriId), tur: 'is', p, r: p === null ? null : sonuclar[p.id] ?? null, s };
  });
}

// Ayrı iş: paylar tek iş sayılır; bölünmüşün bütünü ve biten iş sayılmaz.
export const isSayisi = (l: readonly TahtaIsi[]): number =>
  new Set(l.filter((i) => i.tur !== 'butun' && !bittiMi(i)).map((i) => String(i.s?.isEmriId ?? (i.p && isEmriKimligi(i.p)) ?? i.anahtar))).size;

// İşin yeri. Sıra verisi önce gelir: sıra ve saha ataması orada yazılır.
export function isYeri(i: TahtaIsi): { istasyon: string; makine: string | null; kisi: string | null } {
  if (i.p !== null) {
    const y = isinYeri(i.p);
    return { istasyon: i.p.machine, makine: i.p.mc || null, kisi: y?.tur === 'kisi' ? String(y.id) : null };
  }
  const kisi = i.s?.makine == null ? i.s?.kisiler[0]?.id : undefined;
  return { istasyon: i.s?.istasyon ?? '', makine: i.s?.makine ?? null, kisi: kisi === undefined ? null : String(kisi) };
}

export interface Suzgec { kapsam: Kapsam; yapilacak: Yapilacak | null; ara: string }
const kucuk = (x: string): string => x.trim().toLocaleLowerCase('tr-TR');
const paketteGecer = (p: Pkg | null, ara: string): boolean => p !== null && kucuk(`${p.no} ${p.op || ''} ${p.partNo || ''} ${p.part || ''} ${p.machine} ${p.mc ?? ''}`).includes(kucuk(ara));
// Durumu bilinmeyen iş (yalnız istasyon sırasında olan) kişiye ve yapılacağa bağlanamaz: yalnız Tümü'nde görünür.
export const suzgeceUyar = (i: TahtaIsi, g: Suzgec): boolean =>
  (i.s === null ? g.kapsam === 'hepsi' && g.yapilacak === null : kapsamdaMi(i.s, g.kapsam) && (g.yapilacak === null || yapilacakVarMi(i.s, g.yapilacak)))
  && (g.ara.trim() === '' || (i.s !== null && aramayaUyar(i.s, g.ara)) || paketteGecer(i.p, g.ara));

export interface TahtaSutunu {
  id: string; ad: string; alt: string; isler: TahtaIsi[];
  // Bırakma yeri: istasyon sırası, makine ya da kişi. Verilmeyen sütun hedef değildir.
  istasyon?: string; hedef?: { tur: 'makine' | 'kisi'; kod: string; ad: string; st?: string };
  // Başlama ve bitiş tahmininin vardiyası.
  takvim?: string;
}
// Görünen istasyonlar: açık olanlar ve kapatılmış ama işi kalmış olanlar.
export const gorunenIstasyonlar = (hepsi: readonly IstasyonSatiri[], isler: readonly TahtaIsi[], wc: string, kendi: string | null): IstasyonSatiri[] => {
  const isli = new Set(isler.map((i) => isYeri(i).istasyon));
  return hepsi.filter((x) => (!wc || x.wc === wc) && (x.active || isli.has(x.id))).sort((a, b) => Number(b.id === kendi) - Number(a.id === kendi));
};
export function sahipsizSutunu(isler: readonly TahtaIsi[], tanimli: ReadonlySet<string>): TahtaSutunu[] {
  const l = isler.filter((i) => i.tur !== 'butun' && !tanimli.has(isYeri(i).istasyon));
  return l.length === 0 ? [] : [{ id: '-', ad: 'Atanmamış', alt: 'İstasyonu tanımsız', isler: l }];
}
export const istasyonSutunlari = (istasyonlar: readonly IstasyonSatiri[], isler: readonly TahtaIsi[]): TahtaSutunu[] =>
  istasyonlar.map((x) => ({ id: x.id, ad: x.id, alt: [x.name, x.wcName].filter((m) => m !== '').join(' · '), istasyon: x.id, takvim: x.id, isler: isler.filter((i) => isYeri(i).istasyon === x.id) }));
export const makineSutunlari = (istasyonlar: readonly IstasyonSatiri[], isler: readonly TahtaIsi[]): TahtaSutunu[] => istasyonlar.flatMap((x) => {
  const l = isler.filter((i) => i.tur !== 'butun' && isYeri(i).istasyon === x.id);
  const kodlar = new Set(x.mcs.map((m) => m.id));
  const belirsiz = l.filter((i) => !kodlar.has(isYeri(i).makine ?? ''));
  return [
    ...x.mcs.map((m): TahtaSutunu => ({ id: `makine:${x.id}:${m.id}`, ad: m.id, alt: `${m.name || m.id} · ${x.id}`, takvim: x.id, hedef: { tur: 'makine', kod: m.id, ad: m.id, st: x.id }, isler: l.filter((i) => isYeri(i).makine === m.id) })),
    ...(belirsiz.length > 0 ? [{ id: `makine:${x.id}:-`, ad: `${x.id} · makinesiz`, alt: 'Makinesi belli olmayan ya da kişiye bağlı işler', takvim: x.id, isler: belirsiz }] : []),
  ];
});
// Görünen istasyonlara atanmış kişiler ve kişiye bağlı işi olan herkes; listede olmayan kişi kimlikle görünür.
export function kisiSutunlari(kisiler: readonly User[], istasyonlar: readonly string[], isler: readonly TahtaIsi[]): TahtaSutunu[] {
  const gorunen = new Set(istasyonlar);
  const sutun = (id: string, ad: string, l: readonly string[]): TahtaSutunu => ({ id: `kisi:${id}`, ad, alt: l.join(', ') || 'İstasyon ataması yok', hedef: { tur: 'kisi', kod: id, ad }, isler: [] });
  const sonuc = new Map<string, TahtaSutunu>();
  for (const u of kisiler) {
    const l = [...new Set([u.st, ...(u.sts ?? [])].filter((x): x is string => !!x && gorunen.has(x)))];
    if (l.length > 0) sonuc.set(u.id, sutun(u.id, u.name, l));
  }
  for (const i of isler) {
    const y = isYeri(i);
    if (i.tur === 'butun' || y.kisi === null || !gorunen.has(y.istasyon)) continue;
    const k = sonuc.get(y.kisi) ?? sutun(y.kisi, kisiler.find((u) => u.id === y.kisi)?.name ?? i.s?.kisiler.find((x) => String(x.id) === y.kisi)?.ad ?? `Kişi ${y.kisi}`, []);
    k.isler.push(i);
    sonuc.set(y.kisi, k);
  }
  return [...sonuc.values()].sort((a, b) => b.isler.length - a.isler.length || a.ad.localeCompare(b.ad, 'tr'));
}

/* Taşıma hedefi. Süzgeç ya da makine sütunu istasyonun bazı işlerini gizler; gizli iş yerinden oynamaz. İş, bırakıldığı kartın önüne;
   boşluğa bırakılınca görünen son kartın hemen arkasına girer. `serit` istasyonun bütün listesidir. Dönen kimliğin önüne konur
   (undefined: listenin sonu), null: taşınacak yer yok. */
export function arkasi(serit: readonly Pkg[], p: Pkg, komsu: Pkg): string | undefined {
  const l = serit.filter((x) => x.id !== p.id);
  return l[l.findIndex((x) => x.id === komsu.id) + 1]?.id;
}
export function birakmaYeri(serit: readonly Pkg[], gorunen: readonly Pkg[], p: Pkg, ustundeki: string | null): string | undefined | null {
  const seritte = new Set(serit.map((x) => x.id));
  const adaylar = (l: readonly Pkg[]) => l.filter((x) => x.id !== p.id && seritte.has(x.id));
  const i = ustundeki === null ? -1 : gorunen.findIndex((x) => x.id === ustundeki);
  const once = i < 0 ? undefined : adaylar(gorunen.slice(i))[0];
  if (once !== undefined) return once.id;
  const son = adaylar(gorunen).at(-1);
  return son === undefined ? null : arkasi(serit, p, son);
}
// Yukarı ve Aşağı yalnız sırası aynı yere yazılan komşuyu atlar: istasyon sırası, plan taslağı ya da paketin kendi sırası.
const siraYeri = (p: Pkg): string => {
  if (kuyrukIsiMi(p)) return 'kuyruk';
  const d = tmiPlani(p);
  return d === null ? 'paket' : `plan:${d.kaynak?.tur ?? ''}:${String(d.kaynak?.id ?? '')}`;
};
export const komsular = (gorunen: readonly Pkg[], p: Pkg): Pkg[] => gorunen.filter((x) => x.id === p.id || (x.machine === p.machine && siraYeri(x) === siraYeri(p)));
// En başa: plan kilitli ya da dondurulmuş işi yerinde tutar, sunucu üstünden geçirmez; o işin altındaki ilk görünen yer. Yer yoksa null.
export function enBasaYeri(serit: readonly Pkg[], gorunen: readonly Pkg[], p: Pkg): string | null {
  const yer = serit.findIndex((x) => x.id === p.id);
  const sabitMi = (x: Pkg): boolean => tmiPlani(x)?.sabit !== undefined;
  if (yer < 0 || sabitMi(p)) return null;
  const alt = serit.slice(0, yer).findLastIndex(sabitMi);
  const adaylar = new Set(serit.slice(alt + 1, yer).map((x) => x.id));
  return komsular(gorunen, p).find((x) => adaylar.has(x.id))?.id ?? null;
}

export type KartTonu = 'calisiyor' | 'durdu' | 'hazir' | 'gonderilmedi' | 'malzeme' | 'onceki' | 'bitti';
export interface DurumSozu { ton: KartTonu; soz: string; simge?: SimgeAdi; tam: string }
const surenler: Readonly<Record<string, readonly [KartTonu, SimgeAdi, string]>> = {
  running: ['calisiyor', 'play', 'Çalışıyor'], setup: ['calisiyor', 'wrench', 'Ayarda'], paused: ['durdu', 'pause', 'Duraklı'], stopped: ['durdu', 'alert', 'Durdu'],
  calisiyor: ['calisiyor', 'play', 'Çalışıyor'], durakli: ['durdu', 'pause', 'Duraklı'], durdu: ['durdu', 'alert', 'Durdu'],
};
const suren = (hal: string, biten: number, hedef: number): DurumSozu | null => {
  const x = surenler[hal];
  return x === undefined ? null : { ton: x[0], simge: x[1], soz: `${sayi(biten)}/${sayi(hedef)}`, tam: `${x[2]}, ${sayi(hedef)} adedin ${sayi(biten)} adedi bitti` };
};
const yalin = (ton: KartTonu, soz: string): DurumSozu => ({ ton, soz, tam: soz });
function malzemeBekler(s: TakipIsi): DurumSozu {
  const m = s.malzeme;
  if (m === null) return yalin('malzeme', 'Malzeme bekliyor');
  if (m.durum === 'okunamadi' || m.eksik === null) return yalin('malzeme', 'Malzeme okunamadı');
  if (m.acikIstek !== null) return yalin('malzeme', `${sayi(m.eksik)} istendi`);
  if ((m.gelecek ?? 0) > 0) return yalin('malzeme', `${sayi(m.gelecek!)} yolda`);
  return yalin('malzeme', `${sayi(m.eksik)} eksik`);
}
// Kartın durum sözü: renk tek başına bilgi taşımaz. Pay kendi sayımıyla konuşur; başlamamış payda işin sütunu yazar, işin bütününün
// malzeme adedi paya yazılmaz.
export function durumSozu(i: TahtaIsi, oncekiOp: number | null): DurumSozu {
  const { s, p, r } = i;
  if (i.tur === 'butun') return yalin('onceki', 'Bölündü');
  if (bittiMi(i)) return { ton: 'bitti', simge: 'check', soz: 'Bitti', tam: 'Bitti' };
  if (s !== null && i.tur !== 'pay') {
    if (s.sutun === 'simdi') return suren(s.durum, s.biten, s.hedef) ?? yalin('hazir', 'Şimdi');
    if (s.sutun === 'gonderilmedi') return yalin('gonderilmedi', 'Gönderilmedi');
    if (s.sutun === 'malzeme') return malzemeBekler(s);
    if (s.sutun === 'onceki') return yalin('onceki', oncekiOp === null ? 'Önceki adımda' : `Önce OP${String(oncekiOp)}`);
    return yalin('hazir', 'Başlayabilir');
  }
  const kendi = r === null ? null : suren(r.state, r.good, p?.target ?? 0);
  if (kendi !== null) return kendi;
  if (p !== null && !yayinda(p)) return yalin('gonderilmedi', 'Gönderilmedi');
  if (s?.sutun === 'malzeme') return yalin('malzeme', 'Malzeme bekliyor');
  if (s?.sutun === 'onceki') return yalin('onceki', oncekiOp === null ? 'Önceki adımda' : `Önce OP${String(oncekiOp)}`);
  return s === null ? yalin('hazir', 'Terminalde') : yalin('hazir', 'Başlayabilir');
}

// Karttaki plan işareti yalnız sıra planla aynı değilken çıkar; saha ataması kaynak farkı sayılmaz (kendi simgesi vardır).
export function planIsareti(p: Pkg | null, ref: PlanReferansi | undefined): { kisa: string; tam: string } | null {
  if (p === null) return null;
  const e = planEtiketi(p);
  if (e === 'planlanmadi') return { kisa: 'plansız', tam: 'Canlı planda yeri yok' };
  if (e === 'kaynak-farkli') return { kisa: 'başka yerde', tam: 'Plan bu işi başka makinede ya da kişide gösteriyor' };
  const n = tmiPlani(p)?.sira;
  return n != null && (ref?.tur === 'farkli' || ref?.tur === 'yeni') ? { kisa: `${String(n)}.`, tam: ref.metin } : null;
}
export function planSatiri(p: Pkg | null): string {
  const d = tmiPlani(p);
  if (p === null || d === null) return 'Plan bilgisi yok';
  if (!d.canli || d.sira === null) return d.taslakta === true ? 'Plan taslağında, canlıda değil' : 'Planda yeri yok';
  const saat = tmiAlani(p)?.planSaati;
  return `Planda ${String(d.sira)}.${saat == null ? '' : ` · ${gunAySaat(Date.parse(saat.baslangic))}`}`;
}

// Emir numarasının son üç hanesi yeter; görünen iki ayrı emir aynı kısaltmaya düşerse ikisi de uzun yazılır.
const kisalt = (no: string): string => (no.length > 7 ? `…${no.slice(-3)}` : no);
export function kisaNumaralar(isler: readonly TahtaIsi[]): (no: string) => string {
  const say = new Map<string, Set<string>>();
  for (const i of isler) { const no = isNo(i); say.set(kisalt(no), (say.get(kisalt(no)) ?? new Set()).add(no)); }
  return (no) => ((say.get(kisalt(no))?.size ?? 0) > 1 ? no : kisalt(no));
}
export const isNo = (i: TahtaIsi): string => i.s?.emirNo ?? i.p?.no ?? '';
export const opNo = (i: TahtaIsi): number | null => i.s?.opNo ?? i.p?.tmi?.opNo ?? null;
export const parcaAdi = (i: TahtaIsi): string => i.s?.parcaAd ?? i.s?.parcaNo ?? (i.p?.part || 'Adsız parça');
export function kartAdi(i: TahtaIsi): string {
  const no = i.p === null ? null : parcaNumarasi(i.p), lot = kontrolLotu(i.p), op = opNo(i);
  return `${isNo(i)}${op === null ? '' : ` OP ${String(op)}`}${lot !== null ? ` lot ${String(lot.sira)}` : no === null ? '' : ` parça ${String(no)}`}`;
}
export function terminYazisi(i: TahtaIsi): string {
  if (i.s !== null) return terminMetni(i.s.termin);
  const t = i.p?.due ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? terminMetni(t) : t === '' ? '—' : t;
}
