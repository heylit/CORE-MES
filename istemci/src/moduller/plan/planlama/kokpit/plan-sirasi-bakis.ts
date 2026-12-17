import { fasonMu, type EmirDurumu, type KokpitModeli } from './kurallar.ts';
import type { IsSatiri } from './is-gorunumu.ts';
import type { SiraliKart, SiraSatiri } from './plan-sirasi.ts';

// 4568: Plan sırasının bakışları (Üretim emirleri, Siparişler, İstasyonlar) ve kipleri (Tablo, Kanban). Saf kurallar: satırlar Plan sırası
// listesinin sırasından (elle sıra, sonra plan başlangıcı) gelir; aşama sahadan ve plandan (is-gorunumu) okunur, uydurulmaz.
export type SiraBakisi = 'emir' | 'siparis' | 'istasyon';
export type SiraKipi = 'tablo' | 'kanban';
export interface SiraTercihi { bakis: SiraBakisi; kip: SiraKipi }
export const SIRA_BAKISLARI: readonly (readonly [SiraBakisi, string])[] = [['emir', 'Emirler'], ['siparis', 'Siparişler'], ['istasyon', 'İstasyonlar']];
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
// Siparişin aşaması emirlerinin en geride olanıdır: bir emri plansızsa Plansız; hepsi bitmişse Bitti; biri üretimdeyse Üretimde.
export function siparisAsamasi(l: readonly SiraAsamasi[]): SiraAsamasi {
  if (l.length === 0) return 'sirada';
  if (l.includes('plansiz')) return 'plansiz';
  if (l.every((a) => a === 'bitti')) return 'bitti';
  return l.reduce<SiraAsamasi>((d, a) => (a !== 'bitti' && AGIR[a] > AGIR[d] ? a : d), 'sirada');
}

export const islerEmreGore = (isler: readonly IsSatiri[]): Map<string, IsSatiri[]> => {
  const k = new Map<string, IsSatiri[]>();
  for (const x of isler) { const l = k.get(x.job); if (l) l.push(x); else k.set(x.job, [x]); }
  return k;
};

// Emir satırının aşaması (kanban): satırın tek emri; çok emirli satırda (siparişsiz kart) emirlerinin aşaması.
export function satirAsamasi(s: Pick<SiraSatiri, 'emirler'>, isler: ReadonlyMap<string, readonly IsSatiri[]>): SiraAsamasi {
  return siparisAsamasi(s.emirler.map((e) => emirAsamasi(e.durum, isler.get(e.id) ?? [])));
}

// Sipariş satırı: kart başına bir satır (siparişsiz emir kendi satırı). Sıra, Plan sırasındaki kart sırasıdır.
export interface SiparisSatiri {
  anahtar: string; kart: string;
  sira: string | null; elle: boolean;
  no: string; musteri: string | null; siparissiz: boolean;
  emirSayisi: number; adet: number;
  termin: number | null; bitis: number | null;
  durum: EmirDurumu; gecikme: number | null;
  asama: SiraAsamasi;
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
    return {
      anahtar: `s:${k.k.kok}`, kart: k.k.kok, sira: k.planli ? String(++n) : null, elle: k.elle,
      no: siparissiz ? emirler[0]?.no ?? k.k.kok : k.k.siparis?.no ?? '—', musteri: k.k.siparis?.musteri ?? null, siparissiz,
      emirSayisi: emirler.length, adet: emirler.reduce((t, e) => t + e.adet, 0),
      termin: enErken(emirler.map((e) => e.termin)), bitis: enGec(emirler.map((e) => e.bitis)), durum, gecikme,
      asama: siparisAsamasi(emirler.map((e) => emirAsamasi(e.durum, isler.get(e.id) ?? []))),
      satirlar: kartin.get(k.k.kok) ?? [],
    };
  });
}

// İstasyon: tezgâh grubu (planın istasyonu); grubu olmayan tezgâh kendi koduyla. Plansız ve Fason ayrı istasyondur.
export interface IstasyonIsi extends IsSatiri { istasyon: string; kuyruk: number | null }
export interface Istasyon { anahtar: string; ad: string; alt: string | null; isler: IstasyonIsi[]; tezgahSayisi: number }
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
