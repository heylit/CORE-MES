import { gonderimUyarisi, istasyonsuzMu, rotaEksigi, type PlanliPaket } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import type { Plant } from '../cekirdek/tipler.ts';
import { kmDolduruldu, kmDoldurulabilir, kmPlanBagsiz } from './km-cizim.ts';
import { cizimBekliyor } from './malzeme-cizimi.ts';
import { type GondermeEtkileri, asilacakEksikler, calisiyorMu, durdurulanMaddeler, gerekceGecerli, gonderilemezMetni, uyarilacakMaddeler, isTuru, kmBagsizUyarisiGerekir, paketDenetimi, planYokUyarisiGerekir } from './kurallar.ts';
import { bolunmusMu } from '../../../../../../arkon/web/src/data/parca.ts';
import type { Pkg, Result } from './tipler.ts';

// 3362-1: takip tablosundan toplu terminale gönderme. Her paket tek paketteki "Terminale gönder" kapılarından aynı sırayla geçer
// (Hazirlik.tsx yayinla): eksik durdurur, kontrol planı yok uyarısı onay ister (1307 b), canlı planda olmayan iş onay ister (#1257). Toplu pencere uyarıları nedene göre toplar; onay yine paket ve uyarı başına tutulur (Risk K1).

// Gönderilebilir: taslak ya da terminalde olup değişikliği gönderilmemiş, işi bitmemiş paket. Malzeme çizimi olmadan terminale gitmiş
// paket de yeniden gönderilebilir: gönderim çizimi ekler (4526; dosyasız gitmiş paketler açılmadan toplu düzelir).
export const topluGonderilebilir = (p: Pick<Pkg, 'status' | 'dirty'> & Partial<Pick<Pkg, 'from' | 'files' | 'malzemeCizimleri'>>, r: Pick<Result, 'state'> | null | undefined): boolean =>
  r?.state !== 'done' && (p.status === 'draft' || p.dirty || cizimBekliyor(p));

export type GonderimUyariTuru = 'planYok' | 'kmBagsiz' | 'planDisi';
export interface GonderimUyarisiSatiri { tur: GonderimUyariTuru; neden: string }
export type GonderimHali =
  | { tur: 'engel'; neden: string }
  | { tur: 'bekliyor'; neden: string }
  | { tur: 'terminal'; uyarilar: GonderimUyarisiSatiri[]; eksik?: string[]; uyarili?: string[] };

export const KM_BAGSIZ_NEDENI = 'Ölçüler Kalite Merkezi balonlarına bağlı değil: operatör numune gönderince numune Kalite Merkezi\'ne açılmaz, kalitenin listesinde görünmez. Resmi planı Kalite Merkezi\'nden alın.';
export const PLAN_YOK_NEDENI = 'Kontrol planı olmayan iş yalnız onaylanırsa gider; onay kayda geçer.';

// Yalnız Gerekçeyle geç satırındaki eksikleri olan paket engel değildir; eksikleri hâlde taşınır, terminale gidecekse gerekçe ister (4212, 4471).
// Kaynağı (istasyonu) atanmamış iş engel değil beklemededir: planlama atayınca gider, gönderim sayısına girmez (4471).
export const KAYNAK_BEKLIYOR = 'Planlamada kaynak bekliyor';
export function gonderimHali(p: Pkg, tesis: Plant, etkiler: GondermeEtkileri = {}): GonderimHali {
  const v = paketDenetimi(p, tesis, etkiler);
  const asilacak = asilacakEksikler(v);
  if (asilacak === null && v.some((x) => !x.ok && !x.soft)) {
    if (istasyonsuzMu(p)) return { tur: 'bekliyor', neden: KAYNAK_BEKLIYOR };
    const rota = rotaEksigi(p), durdurulan = durdurulanMaddeler(v);
    return { tur: 'engel', neden: rota ?? (durdurulan ? gonderilemezMetni(durdurulan) : 'Paket eksik: Bilgiler, Kontrol planı ya da Adımlar sekmesine bakın.') };
  }
  const uyarili = uyarilacakMaddeler(v);
  const eksik = { ...(asilacak === null ? {} : { eksik: asilacak }), ...(uyarili.length > 0 ? { uyarili } : {}) };
  const uyarilar: GonderimUyarisiSatiri[] = planYokUyarisiGerekir(p) ? [{ tur: 'planYok', neden: PLAN_YOK_NEDENI }] : [];
  if (kmBagsizUyarisiGerekir(p)) uyarilar.push({ tur: 'kmBagsiz', neden: KM_BAGSIZ_NEDENI });
  const plan = gonderimUyarisi(p);
  if (plan) uyarilar.push({ tur: 'planDisi', neden: `${plan.neden} İşaretlenmezse gönderilmez.` });
  return { tur: 'terminal', uyarilar, ...eksik };
}
// Terminale eksikle gidecek iş gerekçe ister.
export const gerekceIster = (h: GonderimHali): boolean => h.tur === 'terminal' && (h.eksik?.length ?? 0) > 0;

// Uyarı kutusunun anahtarı paket ve uyarı türüdür: aynı paketin iki uyarısı ayrı onaylanır.
export const uyariAnahtari = (id: string, tur: GonderimUyariTuru): string => `${id}:${tur}`;
// Toplu pencere aynı nedeni bir kez sorar. Nedeni farklı olan uyarı (planda hiç yok, taslakta, başka kaynakta) ayrı kümede kalır:
// tek kutu farklı bir durumu fark ettirmeden onaylatmaz.
export const UYARI_ADLARI: Readonly<Record<GonderimUyariTuru, string>> = {
  planYok: 'Kontrol planı yok', kmBagsiz: 'Kalite Merkezi\'ne bağlı değil', planDisi: 'Canlı planda değil',
};
const UYARI_SIRASI = Object.keys(UYARI_ADLARI) as GonderimUyariTuru[];
export interface UyariKumesi<S> { tur: GonderimUyariTuru; neden: string; satirlar: { anahtar: string; satir: S }[] }
export function uyariKumeleri<S extends { p: Pick<Pkg, 'id'>; h: GonderimHali }>(l: readonly S[]): UyariKumesi<S>[] {
  const kumeler = new Map<string, UyariKumesi<S>>();
  for (const satir of l) {
    if (satir.h.tur !== 'terminal') continue;
    for (const { tur, neden } of satir.h.uyarilar) {
      const k = `${tur}:${neden}`;
      const kume = kumeler.get(k) ?? { tur, neden, satirlar: [] };
      kume.satirlar.push({ anahtar: uyariAnahtari(satir.p.id, tur), satir });
      kumeler.set(k, kume);
    }
  }
  return [...kumeler.values()].sort((a, b) => UYARI_SIRASI.indexOf(a.tur) - UYARI_SIRASI.indexOf(b.tur));
}
// Paket ancak bütün uyarıları işaretliyse gider (Risk K1).
export function gidecekMi(id: string, h: GonderimHali, onaylar: ReadonlySet<string>, gerekceler: ReadonlyMap<string, string> = new Map()): boolean {
  if (h.tur !== 'terminal') return false;
  if (gerekceIster(h) && !(onaylar.has(eksikAnahtari(id)) && gerekceGecerli(gerekceler.get(id) ?? ''))) return false;
  return h.uyarilar.every((u) => onaylar.has(uyariAnahtari(id, u.tur)));
}
// Terminale gitmeyen paketin nedeni: engelin kendi cümlesi, yoksa verilmeyen onaylar.
export function gitmemeNedeni(id: string, h: GonderimHali, onaylar: ReadonlySet<string>, gerekceler: ReadonlyMap<string, string> = new Map()): string {
  if (h.tur !== 'terminal') return h.neden;
  const onaysiz = h.uyarilar.filter((u) => !onaylar.has(uyariAnahtari(id, u.tur))).map((u) => UYARI_ADLARI[u.tur]);
  const eksik = gerekceIster(h) && !(onaylar.has(eksikAnahtari(id)) && gerekceGecerli(gerekceler.get(id) ?? '')) ? [`Gerekçe yazılmadı, eksik: ${(h.eksik ?? []).join(', ')}`] : [];
  return [...eksik, ...(onaysiz.length ? [`Onaylanmadı: ${onaysiz.join(', ')}`] : [])].join(' · ') || 'Bu arada değişti';
}
export const eksikAnahtari = (id: string): string => `${id}:eksik`;
export interface GonderimSayilari { terminal: number; eksikle?: number }
export function gonderimSayilari(l: readonly { p: Pick<Pkg, 'id'>; h: GonderimHali }[], onaylar: ReadonlySet<string>, gerekceler: ReadonlyMap<string, string> = new Map()): GonderimSayilari {
  let terminal = 0, eksikle = 0;
  for (const { p, h } of l) if (gidecekMi(p.id, h, onaylar, gerekceler)) { terminal++; if (gerekceIster(h)) eksikle++; }
  return { terminal, ...(eksikle ? { eksikle } : {}) };
}
export function gonderDugmesi(s: GonderimSayilari, paketle = false): string {
  return s.terminal ? `${String(s.terminal)} ${paketle ? 'paketi' : 'işi'} gönder` : `Gönderilecek ${paketle ? 'paket' : 'iş'} yok`;
}

// 3362-2: benzer paketten doldurma. Aday yalnız en az bir kez gönderilmiş pakettir (V4); sıra: aynı parça ve aynı OP, aynı parça
// başka OP, aynı iş türü ve istasyonda başka parça. Aynı paket ve aynı iş emrinin kendi paketi aday olmaz.
export type AdayDerecesi = 'ayni-op' | 'ayni-parca' | 'ayni-tur';
export interface BenzerAday { p: Pkg; derece: AdayDerecesi }
const DERECE_SIRASI: Readonly<Record<AdayDerecesi, number>> = { 'ayni-op': 0, 'ayni-parca': 1, 'ayni-tur': 2 };
const parcaAnahtari = (p: Pick<Pkg, 'malzemeNo' | 'partNo'>): string | null =>
  typeof p.malzemeNo === 'number' ? `m${String(p.malzemeNo)}` : p.partNo ? `p${p.partNo}` : null;
const opNo = (p: Pkg): number | null => (typeof p.tmi?.opNo === 'number' ? p.tmi.opNo : null);

export function benzerAdaylar(hedef: Pkg, paketler: readonly Pkg[]): BenzerAday[] {
  const parca = parcaAnahtari(hedef), op = opNo(hedef), tur = isTuru(hedef);
  const l: BenzerAday[] = [];
  for (const p of paketler) {
    if (p.id === hedef.id || typeof p.publishedAt !== 'number') continue;
    const ayniParca = parca !== null && parcaAnahtari(p) === parca;
    if (ayniParca && p.rev === hedef.rev && op !== null && opNo(p) === op && p.tmi?.isEmriId === hedef.tmi?.isEmriId) continue;
    const derece: AdayDerecesi | null = ayniParca && op !== null && opNo(p) === op ? 'ayni-op'
      : ayniParca && isTuru(p) === tur ? 'ayni-parca'
        : isTuru(p) === tur && p.machine === hedef.machine && hedef.machine !== '' ? 'ayni-tur' : null;
    if (derece !== null) l.push({ p, derece });
  }
  return l.sort((a, b) => DERECE_SIRASI[a.derece] - DERECE_SIRASI[b.derece] || (b.p.publishedAt ?? 0) - (a.p.publishedAt ?? 0));
}
export const enIyiAday = (hedef: Pkg, paketler: readonly Pkg[]): BenzerAday | null => benzerAdaylar(hedef, paketler)[0] ?? null;

// Kopyalanabilen içerik alanları (Risk K2): onay, kayıt, kişi, yayın geçmişi, kalite ve ilk parça kararları, stok bağı taşınmaz.
// Resim ve kontrol planı yalnız aynı parça ve aynı revizyonda (V5; sunucu şablonundaki kural).
export type KopyaAlani = 'steps' | 'rules' | 'samp' | 'material' | 'resim' | 'plan';
export const KOPYA_ALANLARI: readonly { k: KopyaAlani; ad: string }[] = [
  { k: 'steps', ad: 'Adımlar' }, { k: 'rules', ad: 'Kurallar' }, { k: 'samp', ad: 'Numune planı' }, { k: 'material', ad: 'Malzeme notu' },
  { k: 'resim', ad: 'Resim ve dokümanlar' }, { k: 'plan', ad: 'Kontrol planı' },
];
export const ayniRevizyon = (hedef: Pkg, kaynak: Pkg): boolean =>
  parcaAnahtari(hedef) !== null && parcaAnahtari(hedef) === parcaAnahtari(kaynak) && hedef.rev !== '' && hedef.rev === kaynak.rev;
export function kopyaAcikMi(hedef: Pkg, kaynak: Pkg, k: KopyaAlani): boolean {
  if (k === 'resim' || k === 'plan') return ayniRevizyon(hedef, kaynak);
  if (k === 'material') return parcaAnahtari(hedef) !== null && parcaAnahtari(hedef) === parcaAnahtari(kaynak);
  return true;
}
// Hedef paket Kalite Merkezi'nden dolduysa (kmResim bağlı) resim ve kontrol planı varsayılan olarak alınmaz: kişi bilerek işaretlerse üzerine yazılır.
export const KM_DOLU_ALANLARI: ReadonlySet<KopyaAlani> = new Set<KopyaAlani>(['resim', 'plan']);
export const varsayilanKopya = (hedef: Pkg, kaynak: Pkg): Set<KopyaAlani> =>
  new Set(KOPYA_ALANLARI.map((x) => x.k).filter((k) => kopyaAcikMi(hedef, kaynak, k) && !(kmDolduruldu(hedef) && KM_DOLU_ALANLARI.has(k))));

// Paketin doldurulmuş içeriği: toplu doldurma yalnız boş taslağı doldurur, dolu paket tek tek açılır.
export const icerikDolu = (p: Pick<Pkg, 'steps' | 'samp' | 'rules'>): boolean => p.steps.length > 0 || (p.samp?.length ?? 0) > 0;

type Kural = { q?: Record<string, unknown> } & Record<string, unknown>;
const kayit = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

// Hedefin değişecek alanları. İlk parça seçimi hedefin kaynağından gelir (3689-2: Kalite Merkezi planı, geçişte rota): hedefinki kalır.
// Kontrol planı taşınmazsa numune kuralındaki ölçü kimlikleri hedefin planına göre süzülür; boş kalan kural bütün ölçüleri alır.
export function benzerKopya(hedef: Pkg, kaynak: Pkg, alanlar: ReadonlySet<KopyaAlani>): Partial<Pkg> {
  const acik = (k: KopyaAlani) => alanlar.has(k) && kopyaAcikMi(hedef, kaynak, k);
  const sonuc: Partial<Pkg> = {};
  if (acik('steps')) sonuc.steps = kaynak.steps.map((s) => ({ ...s }));
  if (acik('rules') && kayit(kaynak.rules)) {
    const r = structuredClone(kaynak.rules) as Kural;
    const hq = kayit(hedef.rules) && kayit(hedef.rules['q']) ? hedef.rules['q'] : null;
    const q: Record<string, unknown> = { ...(kayit(r.q) ? r.q : {}) };
    if (hq !== null && typeof hq['firstPiece'] === 'boolean') q['firstPiece'] = hq['firstPiece']; else delete q['firstPiece'];
    r.q = q;
    sonuc.rules = r;
  }
  if (acik('material')) sonuc.material = kaynak.material;
  if (acik('resim')) {
    sonuc.files = kaynak.files.map((f) => ({ ...f })); sonuc.primary = kaynak.primary;
    if (kaynak.readCfg !== undefined) sonuc.readCfg = structuredClone(kaynak.readCfg);
  }
  // Kontrol planı Kalite Merkezi balonlarıdır (789): aynı revizyonda resim bağıyla birlikte gelir.
  if (acik('plan')) {
    sonuc.plan = kaynak.plan.map((b) => ({ ...b })); sonuc['kmResim'] = kaynak['kmResim'] ?? null;
    // Paket başındaki "Kalite Merkezi'nden alındı" satırı artık yanlış olur: kaynak kopyadır.
    sonuc.otoKaynak = { ...hedef.otoKaynak, plan: { kaynak: 'sablon', etiket: `Benzer paketten alındı · ${kaynak.no}`, at: Date.now() } };
  }
  if (acik('samp')) {
    const plan = new Set((sonuc.plan ?? hedef.plan).map((b) => b.id));
    sonuc.samp = (kaynak.samp ?? []).map((s) => {
      if (!Array.isArray(s.items)) return { ...s, who: [...s.who] };
      const items = s.items.filter((i) => plan.has(i));
      return { ...s, who: [...s.who], items: items.length ? items : 'all' };
    });
  }
  return sonuc;
}

// Uygulamadan önce hedefte silinecekler (Arayüz 2): dolu alanın üzerine yazılırken pencere söyler.
export function silinecekler(hedef: Pkg, kopya: Partial<Pkg>): string[] {
  const l: string[] = [];
  if (kopya.steps && hedef.steps.length) l.push(`${String(hedef.steps.length)} adım`);
  if (kopya.samp && hedef.samp?.length) l.push(`${String(hedef.samp.length)} numune kuralı`);
  if (kopya.plan && hedef.plan.length) l.push(`${String(hedef.plan.length)} kontrol noktası`);
  if (kopya.files && hedef.files.length) l.push(`${String(hedef.files.length)} dosya`);
  if (kopya.material !== undefined && hedef.material.trim() !== '' && hedef.material !== kopya.material) l.push('malzeme notu');
  return l;
}
export function gelecekler(kopya: Partial<Pkg>): string[] {
  const l: string[] = [];
  if (kopya.steps) l.push(`${String(kopya.steps.length)} adım`);
  if (kopya.rules) l.push('kurallar');
  if (kopya.samp) l.push(`${String(kopya.samp.length)} numune kuralı`);
  if (kopya.plan) l.push(`${String(kopya.plan.length)} kontrol noktası`);
  if (kopya.files) l.push(`${String(kopya.files.length)} dosya`);
  if (kopya.material !== undefined) l.push('malzeme notu');
  return l;
}

// 4711: Hazırlık listesindeki "Terminale gönder" `?gonder=<iş emri kimliği>` ile gelir; pencere o işin gönderilebilir paketleriyle açılır
// (bölünmüş işte her payın paketi). Üretim tablosunun toplu seçimi (4714) aynı yolla gelir: `?gonder=12,15` ve `?toplu=<işlem>&isler=12,15`.
export const GONDER_PARAMETRESI = 'gonder';
export const TOPLU_PARAMETRESI = 'toplu';
export const ISLER_PARAMETRESI = 'isler';
export const TOPLU_ISLEMLER = ['benzer', 'km', 'km-yenile'] as const;
export type TopluIslem = (typeof TOPLU_ISLEMLER)[number];
// Sınır iş emri sayar: bölünmüş iş, pay sayısından bağımsız birdir.
export const AZAMI_TOPLU_IS = 200;
// Bozuk, boş, yinelenen ya da sınırı aşan liste okunmaz: eksik okunan bir liste yanlış işi gönderir.
export function isListesiOku(deger: string | null): number[] | null {
  if (deger === null || !/^[1-9]\d{0,9}(,[1-9]\d{0,9})*$/.test(deger)) return null;
  const l = deger.split(',').map(Number);
  return l.length > AZAMI_TOPLU_IS || new Set(l).size !== l.length ? null : l;
}
export const topluIslemOku = (deger: string | null): TopluIslem | null => TOPLU_ISLEMLER.find((x) => x === deger) ?? null;

const isinPaketleri = (paketler: readonly Pkg[], isler: readonly number[]): Pkg[] => { const k = new Set<unknown>(isler); return paketler.filter((p) => k.has(p.tmi?.isEmriId)); };
// Adresteki iş bölünmüşse parçalarının paketleri. Bölmesi kaldırılmış açık işin eski parçaları gelmez; bitmiş işte plan yoktur, parçalar kayıttan okunur.
export function isinParcalari(paketler: readonly Pkg[], kimlik: string): Pkg[] {
  const kok = /^(tmi-ie-\d+)(?:-p\d+)?$/.exec(kimlik)?.[1];
  const butun = paketler.find((p) => p.id === kok);
  if (kok === undefined || (butun !== undefined && !bolunmusMu(butun) && (butun as PlanliPaket).tmi?.bitti !== true)) return [];
  const no = (p: Pkg): number => Number(/-p(\d+)$/.exec(p.id)?.[1]);
  return paketler.filter((p) => p.id.startsWith(`${kok}-p`) && Number.isInteger(no(p))).sort((a, b) => no(a) - no(b));
}
export const islerinGonderilecekleri = (paketler: readonly Pkg[], sonuclar: Readonly<Record<string, Result>>, isler: readonly number[]): Pkg[] =>
  isinPaketleri(paketler, isler).filter((p) => topluGonderilebilir(p, sonuclar[p.id]));
export const TOPLU_UYAN: Readonly<Record<TopluIslem, (p: Pkg) => boolean>> = { benzer: (p) => p.status === 'draft', km: kmDoldurulabilir, 'km-yenile': (p) => p.status === 'draft' && kmPlanBagsiz(p) };
export const islerinDoldurulacaklari = (paketler: readonly Pkg[], isler: readonly number[], islem: TopluIslem): Pkg[] => isinPaketleri(paketler, isler).filter(TOPLU_UYAN[islem]);
const isKimligi = (p: Pkg): string => String(p.tmi?.isEmriId ?? p.id);
// Bölünmüş işin payları ayrı pakettir; iş ve paket sayısı farklıysa ikisi de yazılır.
const isSayisi = (l: readonly Pkg[]): number => new Set(l.map(isKimligi)).size;
// Bölünmüş işin payları ayrı pakettir: iş ve paket sayısı ayrılınca pencere paketle sayar.
export const paketleSayilir = (l: readonly Pkg[]): boolean => isSayisi(l) !== l.length;
export function secilenMetni(l: readonly Pkg[]): string {
  const n = isSayisi(l);
  return n === l.length ? `${String(n)} iş seçildi` : `${String(n)} iş, ${String(l.length)} paket seçildi`;
}

// Seçildikten sonra hâli değişen işler nedeniyle sayılır. Kişinin göremediği işin adı yazılmaz: yalnız paketi okunamayanlara eklenir.
export function atlananMetni(paketler: readonly Pkg[], sonuclar: Readonly<Record<string, Result>>, isler: readonly number[], alinan: readonly Pkg[], kalanNeden: string): string {
  const alinanlar = new Set(alinan.map((p) => p.tmi?.isEmriId));
  const sayac = new Map<string, number>();
  for (const id of isler) {
    if (alinanlar.has(id)) continue;
    const l = isinPaketleri(paketler, [id]);
    const neden = l.length === 0 ? 'paketi yok' : l.every((p) => p.status === 'done' || sonuclar[p.id]?.state === 'done') ? 'bitmiş' : l.some((p) => calisiyorMu(sonuclar[p.id])) ? 'başlamış'
      : l.some((p) => p.status === 'published') ? 'zaten gönderilmiş' : kalanNeden;
    sayac.set(neden, (sayac.get(neden) ?? 0) + 1);
  }
  const toplam = [...sayac.values()].reduce((t, n) => t + n, 0);
  return toplam === 0 ? '' : `${String(toplam)} iş atlandı: ${[...sayac].map(([ad, n]) => `${String(n)} ${ad}`).join(', ')}`;
}
