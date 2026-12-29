import { fasonMu, type EmirDurumu, type KokpitIsi, type KokpitModeli } from './kurallar.ts';
import { acikSaat, YUK_SAATI, type IsSatiri } from './is-gorunumu.ts';
import { SU_AN_ADI, suAn, type SuAn } from './tablo.ts';
import type { SiraliKart, SiraSatiri } from './plan-sirasi.ts';

// 4568: Plan sırasının bakışları (Üretim emirleri, Siparişler, İstasyonlar) ve kipleri (Tablo, Kanban). Saf kurallar: satırlar Plan sırası
// listesinin sırasından (elle sıra, sonra plan başlangıcı) gelir; aşama sahadan ve plandan (is-gorunumu) okunur, uydurulmaz.
export type SiraBakisi = 'emir' | 'siparis' | 'istasyon' | 'kaynak';
export type SiraKipi = 'tablo' | 'kanban';
export interface SiraTercihi { bakis: SiraBakisi; kip: SiraKipi }
export const SIRA_BAKISLARI: readonly (readonly [SiraBakisi, string])[] = [['emir', 'Emirler'], ['siparis', 'Siparişler'], ['istasyon', 'İstasyonlar'], ['kaynak', 'Makine ve kişi']];
export const SIRA_KIPLERI: readonly (readonly [SiraKipi, string])[] = [['tablo', 'Tablo'], ['kanban', 'Kanban']];
export const ILK_TERCIH: SiraTercihi = { bakis: 'emir', kip: 'tablo' };
export const TERCIH_ANAHTARI = 'coremes.kokpit-plan-sirasi-bakis';

// Bozuk ya da eski kayıt ilk tercihe düşer; tanınmayan alan yok sayılır.
export function tercihCoz(ham: string | null): SiraTercihi {
  if (!ham) return ILK_TERCIH;
  try {
    const v = JSON.parse(ham) as Partial<Record<keyof SiraTercihi, unknown>>;
    const bakis = SIRA_BAKISLARI.find(([k]) => k === v.bakis)?.[0] ?? ILK_TERCIH.bakis;
    const kip = SIRA_KIPLERI.find(([k]) => k === v.kip)?.[0] ?? ILK_TERCIH.kip;
    return { bakis, kip };
  } catch { return ILK_TERCIH; }
}

// Emir ve sipariş aşaması (kanban sütunu). Sırada: planlı ve başlamamış; Üretimde: bir adımı başlamış; Fasonda: sıradaki adımı fasonda;
// Bitti: bugün ya da önce bütün adımları bitmiş.
export type SiraAsamasi = 'plansiz' | 'sirada' | 'uretimde' | 'fason' | 'bitti';
export const SIRA_ASAMALARI: readonly SiraAsamasi[] = ['plansiz', 'sirada', 'uretimde', 'fason', 'bitti'];
export const SIRA_ASAMA_ADI: Readonly<Record<SiraAsamasi, string>> = { plansiz: 'Plansız', sirada: 'Sırada', uretimde: 'Üretimde', fason: 'Fasonda', bitti: 'Bitti' };

// Emrin işleri adım sırasıyla verilir (isSatirlari). Planda yeri olmayan emir Plansız; hiç bitmemiş iş kalmadıysa Bitti.
export function emirAsamasi(durum: EmirDurumu, isler: readonly Pick<IsSatiri, 'asama' | 'adimNo'>[]): SiraAsamasi {
  if (durum === 'plansiz') return 'plansiz';
  const kalan = isler.filter((x) => x.asama !== 'bitti');
  if (kalan.length === 0) return isler.length === 0 ? 'sirada' : 'bitti';
  if (kalan.some((x) => x.asama === 'uretimde')) return 'uretimde';
  const ilk = [...kalan].sort((a, b) => a.adimNo - b.adimNo)[0]!;
  if (ilk.asama === 'fason') return 'fason';
  if (kalan.some((x) => x.asama === 'plansiz')) return 'plansiz';
  return 'sirada';
}
const AGIR: Readonly<Record<SiraAsamasi, number>> = { bitti: 0, sirada: 1, fason: 2, uretimde: 3, plansiz: 4 };
const enIleri = (l: readonly SiraAsamasi[]): SiraAsamasi => (l.length > 0 && l.every((a) => a === 'bitti') ? 'bitti' : l.reduce<SiraAsamasi>((d, a) => (a !== 'bitti' && AGIR[a] > AGIR[d] ? a : d), 'sirada'));
// Siparişin aşaması plandaki emirlerinden gelir: biri üretimdeyse Üretimde, hepsi bitmişse Bitti. Plansız emri aşamayı değiştirmez (kartta
// sayıyla yazar); yalnız bitmiş ve plansız emri kalan sipariş bitmiş sayılmaz. Hepsi plansızsa başlamamıştır.
export function siparisAsamasi(l: readonly SiraAsamasi[]): Exclude<SiraAsamasi, 'plansiz'> {
  const a = enIleri(l.filter((x) => x !== 'plansiz'));
  return a === 'plansiz' || (a === 'bitti' && l.includes('plansiz')) ? 'sirada' : a;
}
export const SIPARIS_ASAMALARI = ['sirada', 'uretimde', 'fason', 'bitti'] as const;
export const SIPARIS_ASAMA_ADI: Readonly<Record<(typeof SIPARIS_ASAMALARI)[number], string>> = { sirada: 'Başlamadı', uretimde: 'Üretimde', fason: 'Fasonda', bitti: 'Bitti' };

export const islerEmreGore = (isler: readonly IsSatiri[]): Map<string, IsSatiri[]> => {
  const k = new Map<string, IsSatiri[]>();
  for (const x of isler) { const l = k.get(x.job); if (l) l.push(x); else k.set(x.job, [x]); }
  return k;
};

// Emir satırının aşaması (kanban): satırın tek emri; çok emirli satırda (siparişsiz kart) emirlerinin aşaması.
export function satirAsamasi(s: Pick<SiraSatiri, 'emirler'>, isler: ReadonlyMap<string, readonly IsSatiri[]>): SiraAsamasi {
  return enIleri(s.emirler.map((e) => emirAsamasi(e.durum, isler.get(e.id) ?? [])));
}

// Sipariş satırı: kart başına bir satır (siparişsiz emir kendi satırı). Sıra, Plan sırasındaki kart sırasıdır.
export interface SiparisSatiri {
  anahtar: string; kart: string;
  sira: string | null; elle: boolean;
  no: string; musteri: string | null; siparissiz: boolean;
  emirSayisi: number; adet: number;
  termin: number | null; bitis: number | null;
  durum: EmirDurumu; gecikme: number | null;
  asama: (typeof SIPARIS_ASAMALARI)[number];
  // Emirlerinin aşaması, Plan sırasındaki sırayla (karttaki noktalar); plansiz: planda yeri olmayan emir sayısı.
  emirAsamalari: { no: string; asama: SiraAsamasi; gec: boolean }[]; plansiz: number;
  // Emir satırları (açılınca), Plan sırasındaki sırayla.
  satirlar: SiraSatiri[];
}
const enErken = (l: readonly (number | null)[]): number | null => { const x = l.filter((v): v is number => v !== null); return x.length > 0 ? Math.min(...x) : null; };
const enGec = (l: readonly (number | null)[]): number | null => { const x = l.filter((v): v is number => v !== null); return x.length > 0 ? Math.max(...x) : null; };
const DURUM_AGIR: Readonly<Record<EmirDurumu, number>> = { gec: 3, risk: 2, plansiz: 1, iyi: 0 };

export function siparisSatirlari(sk: readonly SiraliKart[], satirlar: readonly SiraSatiri[], isler: ReadonlyMap<string, readonly IsSatiri[]>): SiparisSatiri[] {
  const kartin = new Map<string, SiraSatiri[]>();
  for (const s of satirlar) { const l = kartin.get(s.kart); if (l) l.push(s); else kartin.set(s.kart, [s]); }
  let n = 0;
  return sk.map((k): SiparisSatiri => {
    const emirler = k.emirler;
    const durum = emirler.reduce<EmirDurumu>((d, e) => (DURUM_AGIR[e.durum] > DURUM_AGIR[d] ? e.durum : d), 'iyi');
    const gecikme = enGec(emirler.map((e) => (e.gecikme !== null && e.gecikme > 0 ? e.gecikme : null)));
    const siparissiz = k.k.siparis === null;
    const emirAsamalari = emirler.map((e) => ({ no: e.no, asama: emirAsamasi(e.durum, isler.get(e.id) ?? []), gec: e.durum === 'gec' }));
    return {
      anahtar: `s:${k.k.kok}`, kart: k.k.kok, sira: k.planli ? String(++n) : null, elle: k.elle,
      no: siparissiz ? emirler[0]?.no ?? k.k.kok : k.k.siparis?.no ?? '—', musteri: k.k.siparis?.musteri ?? null, siparissiz,
      emirSayisi: emirler.length, adet: emirler.reduce((t, e) => t + e.adet, 0),
      termin: enErken(emirler.map((e) => e.termin)), bitis: enGec(emirler.map((e) => e.bitis)), durum, gecikme,
      asama: siparisAsamasi(emirAsamalari.map((x) => x.asama)), emirAsamalari, plansiz: emirAsamalari.filter((x) => x.asama === 'plansiz').length,
      satirlar: kartin.get(k.k.kok) ?? [],
    };
  });
}

// İstasyon: tezgâh grubu (planın istasyonu); grubu olmayan tezgâh kendi koduyla. Plansız ve Fason ayrı istasyondur.
export interface IstasyonIsi extends IsSatiri { istasyon: string; kuyruk: number | null }
export interface Istasyon { anahtar: string; ad: string; alt: string | null; isler: IstasyonIsi[]; tezgahSayisi: number; kaynak?: KuyrukKaynagi }
// 4766: Makine ve kişi. Kuyruk bir tezgâhtır (makine ya da kişinin o istasyondaki el tezgâhı); grup istasyonudur. Yük bilinmiyorsa null.
export interface KuyrukKaynagi { grup: string; grupAdi: string; tur: 'makine' | 'kisi' | 'plansiz'; tezgah: string | null; suan: SuAn | null; yuk: number | null; yukToplam: boolean; not: string | null }
export const PLANSIZ_ISTASYON = '_plansiz', FASON_ISTASYON = '_fason';

// Bugün biten iş kuyruğa girmez (kuyruk yapılacak işi gösterir). Kuyruk no istasyonun planlı işlerinin başlangıç sırasıdır; plansızda null.
export function istasyonlar(m: Pick<KokpitModeli, 'tezgahlar'>, isler: readonly IsSatiri[]): Istasyon[] {
  const tez = new Map(m.tezgahlar.map((t) => [t.id, t]));
  const anahtarOf = (x: IsSatiri): string => {
    if (x.tezgah === null) return PLANSIZ_ISTASYON;
    if (fasonMu(x.tezgah)) return FASON_ISTASYON;
    const t = tez.get(x.tezgah);
    return t?.grup ? `g:${t.grup}` : `t:${x.tezgah}`;
  };
  const kova = new Map<string, IsSatiri[]>();
  for (const x of isler) {
    if (x.asama === 'bitti') continue;
    const k = anahtarOf(x), l = kova.get(k);
    if (l) l.push(x); else kova.set(k, [x]);
  }
  // Sütun sırası: Plansız, modeldeki tezgâh sırasıyla ilk görülen istasyonlar, Fason.
  const sira: string[] = [PLANSIZ_ISTASYON];
  const bilgi = new Map<string, { ad: string; tezgahlar: string[] }>();
  for (const t of m.tezgahlar) {
    if (fasonMu(t.id)) continue;
    const k = t.grup ? `g:${t.grup}` : `t:${t.id}`;
    const b = bilgi.get(k);
    if (b) b.tezgahlar.push(t.kod); else { bilgi.set(k, { ad: t.grup ? t.grupAdi ?? t.grup : t.kod, tezgahlar: [t.kod] }); sira.push(k); }
  }
  for (const k of kova.keys()) if (!sira.includes(k) && k !== FASON_ISTASYON) sira.push(k);
  sira.push(FASON_ISTASYON);
  const l: Istasyon[] = [];
  for (const k of sira) {
    const ham = kova.get(k);
    if (!ham || ham.length === 0) continue;
    const sirali = [...ham].sort((a, b) => (a.S ?? Infinity) - (b.S ?? Infinity) || a.emirNo.localeCompare(b.emirNo, 'tr') || a.adimNo - b.adimNo);
    let n = 0;
    const b = bilgi.get(k);
    l.push({
      anahtar: k,
      ad: k === PLANSIZ_ISTASYON ? 'Plansız' : k === FASON_ISTASYON ? 'Fason' : b?.ad ?? k.slice(2),
      alt: k === PLANSIZ_ISTASYON ? 'Planda yeri yok' : k === FASON_ISTASYON ? 'Firmada' : b && b.tezgahlar.length > 1 ? `${String(b.tezgahlar.length)} tezgâh` : null,
      tezgahSayisi: b?.tezgahlar.length ?? 0,
      isler: sirali.map((x) => ({ ...x, istasyon: k, kuyruk: x.S === null ? null : ++n })),
    });
  }
  return l;
}

// 4766: Makine ve kişi: istasyon grubu, içinde önce makineleri, sonra kişileri; işi olmayan da görünür. Kişi, planın ona açtığı el tezgâhıdır
// (istasyon başına bir tane, 4300): iki istasyonda çalışan kişi iki grupta da durur, her birinde o istasyondaki işleriyle.
export interface PlanKisisi { id: string; ad: string; vardiya: string | null; makineler: readonly string[]; izinli: (gun: number) => boolean }
export type KaynakModeli = Pick<KokpitModeli, 'isler' | 'tezgahlar' | 'simdi' | 'acik'> & Partial<Pick<KokpitModeli, 'durus'>>;
const elKisisi = (id: string): string | null => /^kisi-(\d+)/.exec(id)?.[1] ?? null;
const durusta = (m: KaynakModeli, t: string): boolean => (m.durus?.[t] ?? []).some((d) => d.a <= m.simdi && m.simdi < d.b);
function yuk(m: KaynakModeli, tezgah: string, isler: readonly KokpitIsi[]): number | null {
  const ufuk = m.simdi + YUK_SAATI, acik = acikSaat(m.acik[tezgah], m.simdi, ufuk);
  return acik > 0 ? isler.reduce((s, x) => s + acikSaat(m.acik[tezgah], Math.max(x.S, m.simdi), Math.min(x.C, ufuk)), 0) / acik : null;
}

// gorunen: Kokpit araması ve süzgecinden geçen işler, kartları belirler. Yük, uyarı ve durum plandaki bütün işlerden gelir; süzgeç bunları
// azaltmaz.
export function kaynaklar(m: KaynakModeli, gorunen: readonly IsSatiri[], kisi: readonly PlanKisisi[]): Istasyon[] {
  const isler = gorunen.filter((x) => x.asama !== 'bitti'), tum = Object.values(m.isler), planli = tum.filter((x) => x.bitti !== true);
  const kisiler = new Map(kisi.map((k) => [k.id, k]));
  const bakan = new Map<string, PlanKisisi[]>();
  for (const k of kisi) for (const t of k.makineler) bakan.set(t, [...(bakan.get(t) ?? []), k]);
  const kuyruk = (l: readonly IsSatiri[], k: string): IstasyonIsi[] => {
    let n = 0;
    return [...l].sort((a, b) => (a.S ?? Infinity) - (b.S ?? Infinity) || a.emirNo.localeCompare(b.emirNo, 'tr') || a.adimNo - b.adimNo).map((x) => ({ ...x, istasyon: k, kuyruk: x.S === null ? null : ++n }));
  };
  const yerli = m.tezgahlar.filter((t) => !fasonMu(t.id));
  const grupOf = (t: (typeof yerli)[number]): readonly [string, string] => (t.grup ? [`g:${t.grup}`, t.grupAdi ?? t.grup] : [`t:${t.id}`, t.kod]);
  // Kişinin aynı saatteki işleri: öteki el tezgâhlarındaki işler ve tek bakanı olduğu makinelerin işleri.
  const uyar = (k: PlanKisisi, x: IsSatiri): string | undefined => {
    if (x.S === null || x.C === null || x.tezgah === null) return undefined;
    const S = x.S, C = x.C, acik = m.acik[x.tezgah];
    const y = planli.find((z) => z.m !== x.tezgah
      && (elKisisi(z.m) === k.id || (k.makineler.includes(z.m) && bakan.get(z.m)?.length === 1)) && Math.min(C, z.C) > Math.max(S, z.S) && acikSaat(acik, Math.max(S, z.S), Math.min(C, z.C)) > 0.01);
    if (y) { const t = yerli.find((z) => z.id === y.m); return `Aynı saatte ${elKisisi(y.m) === null ? t?.kod ?? 'makine' : t?.grupAdi ?? 'başka istasyon'} işi de onda`; }
    for (let g = Math.floor(S / 24); g * 24 < C; g++) if (k.izinli(g) && acikSaat(acik, Math.max(S, g * 24), Math.min(C, g * 24 + 24)) > 0.01) return 'İzinli gününe düşüyor';
    return undefined;
  };
  const gruplar = new Map<string, Istasyon[]>();
  for (const el of [false, true]) for (const t of yerli) {
    const kisiId = elKisisi(t.id);
    if ((kisiId !== null) !== el) continue;
    const [grup, grupAdi] = grupOf(t), k = kisiId === null ? undefined : kisiler.get(kisiId), kendi = isler.filter((x) => x.tezgah === t.id), anahtar = `t:${t.id}`;
    const oteki = el ? yerli.filter((y) => y.id !== t.id && elKisisi(y.id) === kisiId).map((y) => y.grupAdi ?? y.kod) : [];
    const baktigi = (k?.makineler ?? []).map((y) => yerli.find((z) => z.id === y)?.kod).filter((y) => y !== undefined);
    const durum = suAn(tum, t.id, durusta(m, t.id));
    const satir: Istasyon = {
      anahtar, ad: k?.ad ?? t.kod, alt: el ? k?.vardiya ?? 'Vardiyası yok' : t.ad !== t.kod ? t.ad || null : null, tezgahSayisi: 1,
      isler: kuyruk(k ? kendi.map((x) => { const u = uyar(k, x); return u ? { ...x, uyari: u } : x; }) : kendi, anahtar),
      kaynak: {
        grup, grupAdi, tur: el ? 'kisi' : 'makine', tezgah: t.id,
        // Kişinin yükü bütün istasyonlarındaki işleridir; vardiyası tektir.
        yuk: yuk(m, t.id, planli.filter((x) => (el ? elKisisi(x.m) === kisiId : x.m === t.id))),
        yukToplam: oteki.length > 0,
        // Kişinin boşta olduğu bilinmez (makine başında ya da başka istasyonda olabilir); yalnız çalışan işi yazılır.
        suan: el && durum !== 'calisiyor' ? null : durum,
        not: el ? [oteki.length > 0 ? `Ayrıca: ${oteki.join(', ')}` : null, baktigi.length > 0 ? `Baktığı: ${baktigi.join(', ')}` : null].filter(Boolean).join(' · ') || null : bakan.get(t.id)?.map((y) => y.ad).join(', ') ?? null,
      },
    };
    gruplar.set(grup, [...(gruplar.get(grup) ?? []), satir]);
  }
  const plansiz = isler.filter((x) => x.tezgah === null && !x.fason);
  return [
    ...(plansiz.length > 0 ? [{ anahtar: PLANSIZ_ISTASYON, ad: 'Plansız', alt: 'Planda yeri yok', isler: kuyruk(plansiz, PLANSIZ_ISTASYON), tezgahSayisi: 0, kaynak: { grup: PLANSIZ_ISTASYON, grupAdi: 'Plansız', tur: 'plansiz' as const, tezgah: null, suan: null, yuk: null, yukToplam: false, not: null } }] : []),
    ...[...gruplar.values()].flat(),
  ];
}
// Grup başlığındaki sayım: "3 makine · 2 kişi · 7 iş".
export function grupSayimi(l: readonly Istasyon[], isli = true): string {
  const say = (t: KuyrukKaynagi['tur']): number => l.filter((s) => s.kaynak?.tur === t).length, isSay = l.reduce((t, s) => t + s.isler.length, 0);
  return [say('makine') > 0 ? `${String(say('makine'))} makine` : null, say('kisi') > 0 ? `${String(say('kisi'))} kişi` : null, isli ? `${String(isSay)} iş` : null].filter(Boolean).join(' · ');
}

// Menüdeki istasyon sayısı: tezgâh grubu; grubu olmayan tezgâh ve her fasoncu kendi başına.
export const grupSayisi = (l: KokpitModeli['tezgahlar']): number => new Set(l.map((t) => t.grup ?? t.id)).size;

// Gantt satırları: aynı kuyruklar tahtada. otekiler: kişinin öteki istasyonlarındaki el tezgâhları. uyarilar iş kimliğiyledir.
export interface KaynakSatiri { ad: string; alt: string; kisi: boolean; otekiler: readonly string[]; not: string | null; grup: string; suan: SuAn | null; yuk: number | null; sayi: number }
export interface KaynakGorunumu { sira: readonly string[]; satirlar: ReadonlyMap<string, KaynakSatiri>; uyarilar: ReadonlyMap<string, string> }
export function kaynakGorunumu(l: readonly Istasyon[]): KaynakGorunumu {
  const kisinin = new Map<string, string[]>();
  for (const { kaynak: k } of l) { const id = k?.tezgah ? elKisisi(k.tezgah) : null; if (id !== null) kisinin.set(id, [...(kisinin.get(id) ?? []), k!.tezgah!]); }
  const satirlar = new Map(l.flatMap((s): [string, KaynakSatiri][] => {
    const t = s.kaynak?.tezgah;
    if (t == null) return [];
    const id = elKisisi(t);
    return [[t, { ad: s.ad, alt: s.alt ?? '', kisi: id !== null, otekiler: id === null ? [] : kisinin.get(id)!.filter((x) => x !== t), not: id === null && s.kaynak!.not !== null ? `Bakan: ${s.kaynak!.not}` : s.kaynak!.not, grup: s.kaynak!.grupAdi, suan: s.kaynak!.suan, yuk: s.kaynak!.yuk, sayi: s.isler.length }]];
  }));
  return { sira: [...satirlar.keys()], satirlar, uyarilar: new Map(l.flatMap((s) => s.isler.flatMap((x) => (x.uyari ? [[x.isId, x.uyari] as const] : [])))) };
}
// Yük sütununun başlığı: plan düzeni, çok yüklü önce, az yüklü önce. Yükü hesaplanamayan iki yönde de sondadır.
export type YukSirasi = 'cok' | 'az' | null;
export const sonrakiYukSirasi = (y: YukSirasi): YukSirasi => (y === null ? 'cok' : y === 'cok' ? 'az' : null);
export function yukeGore(k: KaynakGorunumu, y: YukSirasi): readonly string[] {
  if (y === null) return k.sira;
  // İstasyonlar yerinde kalır, yük yalnız kendi istasyonunun içinde dizer.
  const grup = (id: string) => k.satirlar.get(id)!.grup, yer = new Map([...new Set(k.sira.map(grup))].map((g, i) => [g, i]));
  return [...k.sira].sort((a, b) => { const ara = yer.get(grup(a))! - yer.get(grup(b))!; if (ara !== 0) return ara; const p = k.satirlar.get(a)!.yuk, q = k.satirlar.get(b)!.yuk; return p === null || q === null ? Number(p === null) - Number(q === null) : y === 'cok' ? q - p : p - q; });
}
export const KAYNAK_CSV_BASLIKLARI = ['İstasyon', 'Makine / kişi', 'Açıklama', 'Şu an', '7 gün yük', 'İş'] as const;
export const kaynakCsv = (k: KaynakGorunumu): (string | number | null)[][] => k.sira.map((id) => {
  const s = k.satirlar.get(id)!;
  return [s.grup, s.ad, s.alt, s.suan === null ? null : SU_AN_ADI[s.suan], s.yuk === null ? null : `%${String(Math.round(s.yuk * 100))}${s.otekiler.length > 0 ? ' toplam' : ''}`, s.sayi];
});
