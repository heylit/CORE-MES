import type { KmNumuneKurali } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { KmAdimHali, KmAdimTuru, KmEmirAdimi, KmEmirKaliteSatiri, KmEmirNumunesi, KmEmirPartisi, KmKaliteIsi, KmPlanKilidi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { AQL_SINIFLARI, olcumSonucu, type AqlSinifi, type MuayenePlani } from '../kurallar.ts';

export interface KaliteBalonu { id: number; no: number; kritik: boolean; sinif: string | null; alt: string | null; ust: string | null }
// Parçası bilinen ölçümün son değeri: aynı parti, sıra ve balonda tek satır.
export interface ParcaOlcumu { parti: number | null; sira: number; balonId: number; deger: string | null; nitel: 'gecer' | 'gecmez' | null }
export interface SirasizOlcum { parti: number | null; balonId: number; adet: number }
export interface LotKarariOzeti { parti: number | null; no: string; sonuc: 'Kabul' | 'Ret'; kisi: string | null; tarih: string | null }
// Lotun son kararı, reddedildiği anlar ve (yeniden sunulan lotta) karara sunulan adet.
export interface LotGecmisi { karar: LotKarariOzeti; retler: string[]; adet: number | null }
export interface AdimPartisi { no: number | null; adet: number; sayilan: number | null; lot?: { sira: number; toplam: number } | null }

// Bölünmüş adımın sayımı partisini taşımayabilir (makinesiz sayım). Bitmiş adımda her parti o kadar fazla sayılmış olabilir: ölçülmemiş parçası
// sessiz kalmasın. Süren adımda partinin sayımı değişmez, bilinmeyen adet ayrıca söylenir.
export function partiSayimlari(partiler: readonly AdimPartisi[], sayilan: number | null, bitti: boolean): { partiler: AdimPartisi[]; partisiz: number } {
  const partisiz = Math.max(0, (sayilan ?? 0) - partiler.reduce((t, p) => t + (p.sayilan ?? 0), 0));
  return { partisiz, partiler: partiler.map((p) => (bitti && partisiz > 0 ? { ...p, sayilan: Math.max(p.sayilan ?? 0, Math.min(p.adet, (p.sayilan ?? 0) + partisiz)) } : p)) };
}
// Sırası yazılan ölçüm işin o anki partisine ve adedine düşmelidir; yoksa hiçbir numuneye sayılmaz.
export const parcaYeriVar = (partiler: readonly Pick<AdimPartisi, 'no' | 'adet'>[], parti: number | null, sira: number): boolean =>
  partiler.some((p) => p.no === parti && sira <= p.adet);

// Kontrol lotunun sınıfı ölçünün kendi önemidir: kritik işaretli ölçü Kritik, önemli karakteristik (SC) Majör, kalanı Minör.
export const balonSinifi = (b: Pick<KaliteBalonu, 'kritik' | 'sinif'>): AqlSinifi => (b.kritik ? 'Kritik' : b.sinif === 'SC' ? 'Majör' : 'Minör');

export const kuralinBalonlari = (k: Pick<KmNumuneKurali, 'balonlar'>, balonlar: readonly KaliteBalonu[]): KaliteBalonu[] =>
  balonlar.filter((b) => k.balonlar === 'hepsi' || (k.balonlar === 'kritik' ? b.kritik : k.balonlar.includes(b.no)));

// Kontrol lotunda ölçülecek ölçüler: emrin ya da parçanın lot kuralının seçimi. Adımda karşılığı kalmamış seçim hiçbir ölçüyü çıkarmaz;
// sıkılaştırılmış muayenede seçim geçmez, bütün ölçüler istenir.
export function lotOlcuSecimi(kural: Pick<KmNumuneKurali, 'balonlar'> | undefined, siki: boolean, balonlar: readonly KaliteBalonu[]): { balonlar: readonly KaliteBalonu[]; cikarilan: boolean } {
  const secilen = kural === undefined ? [] : kuralinBalonlari(kural, balonlar);
  if (secilen.length === 0 || secilen.length === balonlar.length) return { balonlar, cikarilan: false };
  return siki ? { balonlar, cikarilan: true } : { balonlar: secilen, cikarilan: false };
}

type Numuneler = Pick<KmEmirPartisi, 'kumeler'> & { numuneler: { sira: number; kume: number }[] };
function kumele(parcalar: ReadonlyMap<number, ReadonlySet<number>>, balonlar: readonly KaliteBalonu[]): Numuneler {
  const kumeler: number[][] = [], yerler = new Map<string, number>();
  const numuneler = [...parcalar].filter(([, s]) => s.size > 0).sort(([x], [y]) => x - y).map(([sira, s]) => {
    const kume = balonlar.filter((b) => s.has(b.id)).map((b) => b.id), anahtar = kume.join();
    if (!yerler.has(anahtar)) { yerler.set(anahtar, kumeler.length); kumeler.push(kume); }
    return { sira, kume: yerler.get(anahtar)! };
  });
  return { kumeler, numuneler };
}

// Üretim adımında ölçülecek parçalar. Süre ve vardiya kuralı hangi parçaya düşeceğini önceden söylemez; AQL yalnız kalite adımında uygulanır.
export function uretimNumuneleri(kurallar: readonly KmNumuneKurali[], balonlar: readonly KaliteBalonu[], adet: number): Numuneler {
  const parcalar = new Map<number, Set<number>>();
  for (const k of kurallar) {
    const idler = kuralinBalonlari(k, balonlar).map((b) => b.id);
    const siralar = adet < 1 ? [] : k.ne === 'ilk' ? [1] : k.ne === 'son' ? [adet] : k.ne === 'her' && k.n !== undefined ? Array.from({ length: Math.floor(adet / k.n) }, (_, i) => (i + 1) * k.n!) : [];
    for (const s of siralar) { const kume = parcalar.get(s) ?? new Set<number>(); for (const id of idler) kume.add(id); parcalar.set(s, kume); }
  }
  return kumele(parcalar, balonlar);
}
// Kontrol lotunun numuneleri: her ölçü sınıfının istediği kadar parçada ölçülür. Planı olmayan küçük lotta her parça ölçülür.
export function lotNumuneleri(plan: MuayenePlani | null, balonlar: readonly KaliteBalonu[], adet: number): Numuneler {
  const n = new Map(plan?.siniflar.map((s) => [s.sinif, Math.min(s.n, adet)]) ?? AQL_SINIFLARI.map((s) => [s, adet]));
  const parcalar = new Map<number, Set<number>>();
  for (const b of balonlar) for (let i = 1; i <= (n.get(balonSinifi(b)) ?? 0); i += 1) { const kume = parcalar.get(i) ?? new Set<number>(); kume.add(b.id); parcalar.set(i, kume); }
  return kumele(parcalar, balonlar);
}

export interface PartiGirdisi {
  parti: AdimPartisi; numuneler: Numuneler; plan: MuayenePlani | null; kalite: boolean; basladi: boolean;
  // Kontrol lotunun numunesinde istenen ölçüler.
  istenen?: readonly KaliteBalonu[];
  balonlar: ReadonlyMap<number, KaliteBalonu>; olcumler: readonly ParcaOlcumu[]; sirasiz: readonly SirasizOlcum[]; karar: LotKarariOzeti | null;
}
// Uygunluk balonun bugünkü sınırından hesaplanır: sınır değiştiyse kayıttaki eski sonuç taşınmaz (ilk parça ölçüsüyle aynı).
export function partiHesabi(g: PartiGirdisi): KmEmirPartisi {
  const olculen = new Map<number, Map<number, boolean>>();
  for (const o of g.olcumler) {
    const b = g.balonlar.get(o.balonId);
    const s = b === undefined ? null : olcumSonucu(b, { deger: o.deger ?? undefined, nitel: o.nitel ?? undefined });
    if (s === null || 'ret' in s) continue;
    olculen.set(o.sira, (olculen.get(o.sira) ?? new Map<number, boolean>()).set(o.balonId, s.uygun));
  }
  const numuneler = g.numuneler.numuneler.map((n): KmEmirNumunesi => {
    const kume = g.numuneler.kumeler[n.kume]!, sonuc = kume.map((id) => olculen.get(n.sira)?.get(id));
    return { ...n, hal: sonuc.includes(false) ? 'bozuk' : sonuc.every((x) => x === undefined) ? 'bos' : sonuc.includes(undefined) ? 'eksik' : 'tamam', eksik: sonuc.filter((x) => x === undefined).length };
  });
  const tam = (n: KmEmirNumunesi): boolean => n.eksik === 0;
  // Kalite adımına parça lot olarak gelir. Üretim adımında ilk parça sayılmadan ölçülür: onayı sayımdan önce istenir.
  const geldi = (n: KmEmirNumunesi): boolean => g.basladi && (g.kalite || n.sira <= Math.max(1, g.parti.sayilan ?? 1));
  const eksikler = numuneler.filter((n) => geldi(n) && !tam(n));
  // Hangi parçada ölçüldüğü yazılmamış ölçüm (terminal) sayaca girmez ama ölçülmüştür: o kadar parça yeniden istenmez.
  const eksikBalon = new Map<number, number>();
  for (const n of eksikler) for (const id of g.numuneler.kumeler[n.kume]!) if (olculen.get(n.sira)?.get(id) === undefined) eksikBalon.set(id, (eksikBalon.get(id) ?? 0) + 1);
  for (const s of g.sirasiz) if (eksikBalon.has(s.balonId)) eksikBalon.set(s.balonId, eksikBalon.get(s.balonId)! - s.adet);
  const siniflar = g.plan === null ? null : g.plan.siniflar.map((s) => {
    const sinifta = (b: KaliteBalonu): boolean => balonSinifi(b) === s.sinif;
    // Adımda ölçüsü olup hiçbiri seçilmemiş sınıf ölçülmüş ve kusursuz görünmesin.
    const istenmedi = g.istenen !== undefined && !g.istenen.some(sinifta) && [...g.balonlar.values()].some(sinifta);
    // Bir parçada aynı sınıftan birkaç ölçü sınır dışıysa parça o sınıfta bir kez sayılır.
    const bulunan = [...olculen.values()].filter((p) => [...p].some(([id, uygun]) => !uygun && sinifta(g.balonlar.get(id)!))).length;
    return { sinif: s.sinif, n: istenmedi ? null : Math.min(s.n, g.parti.adet), ac: s.ac, bulunan: istenmedi && bulunan === 0 ? null : bulunan };
  });
  const { parti: _p, ...karar } = g.karar ?? { parti: null };
  return {
    ...g.parti, lot: g.parti.lot ?? null, siniflar, kumeler: g.numuneler.kumeler, numuneler, yapilan: numuneler.filter(tam).length, sinirDisi: numuneler.filter((n) => n.hal === 'bozuk').length,
    olculecek: Math.min(eksikler.length, Math.max(0, ...eksikBalon.values())), karar: g.karar === null ? null : karar as KmEmirPartisi['karar'], yeniden: null,
  };
}

export function adimHali(a: {
  tur: KmAdimTuru; balon: number; planli: boolean; durduruldu: boolean; basladi: boolean; partiler: readonly KmEmirPartisi[];
}): { hal: KmAdimHali; halAdedi: number | null } {
  const tek = (hal: KmAdimHali) => ({ hal, halAdedi: null });
  if (a.tur === 'fason') return tek('gkk');
  if (a.tur === 'muayene') return tek('muayene');
  const kararlar = a.partiler.map((p) => p.karar);
  if (kararlar.some((k) => k?.sonuc === 'Ret')) return tek('ret');
  if (a.tur === 'kalite' && kararlar.length > 0 && kararlar.every((k) => k !== null)) return tek('kabul');
  if (a.durduruldu) return tek('durduruldu');
  if (a.balon === 0) return tek('olcu-yok');
  if (!a.planli) return tek('plan-yok');
  const olculecek = a.partiler.reduce((t, p) => t + (p.karar === null ? p.olculecek : 0), 0);
  if (olculecek > 0) return { hal: 'olculecek', halAdedi: olculecek };
  if (a.tur === 'kalite' && a.basladi) return tek('karar');
  if (a.basladi && a.partiler.every((p) => p.yapilan === p.numuneler.length)) return tek('olculdu');
  return tek(a.basladi ? 'suruyor' : 'sirada');
}

// Karar numune planına dayanır: karardan sonra plan değişmez. Reddedilen lot yeniden sunulacaksa öteki partiler sürse de plan durur.
export function planKilidi(durum: KmEmirAdimi['durum'], partiler: readonly Pick<KmEmirPartisi, 'karar'>[]): KmPlanKilidi | null {
  if (partiler.some((p) => p.karar?.sonuc === 'Ret')) return 'ret';
  if (partiler.length > 0 && partiler.every((p) => p.karar !== null)) return 'kararli';
  return durum === 'tamam' ? 'bitti' : null;
}

type IsAdimi = Pick<KmEmirAdimi, 'opNo' | 'durum' | 'hal' | 'halAdedi'>;
const ISLER: Partial<Record<KmAdimHali, KmKaliteIsi['kod']>> = { 'plan-yok': 'plan-yok', durduruldu: 'durduruldu', olculecek: 'olculecek', karar: 'karar', ret: 'ret' };
// Sıradaki kalite işi: önce süren ve sıradaki adımlar. Bitmiş adımın ölçülmemiş parçası ilerlemiştir; başka iş yoksa yazılır.
export function siradakiKaliteIsi(olcu: number, adimlar: readonly IsAdimi[]): KmKaliteIsi {
  const olculenler = adimlar.filter((a) => a.hal !== 'gkk' && a.hal !== 'muayene');
  if (olculenler.length > 0 && olcu === 0) return { kod: 'olcu-yok', opNo: null, adet: null };
  const ilk = (l: readonly IsAdimi[]) => l.find((a) => ISLER[a.hal] !== undefined);
  const a = ilk(olculenler.filter((x) => x.durum !== 'tamam' || x.hal === 'ret' || x.hal === 'karar'));
  if (a !== undefined) return { kod: ISLER[a.hal]!, opNo: a.opNo, adet: a.halAdedi };
  const biten = olculenler.find((x) => x.durum === 'tamam' && x.hal === 'olculecek');
  if (biten !== undefined) return { kod: 'olculmedi', opNo: biten.opNo, adet: biten.halAdedi };
  const bitti = olculenler.length > 0 && olculenler.every((x) => x.hal === 'kabul' || x.hal === 'olculdu' || x.durum === 'tamam');
  return { kod: bitti ? 'bitti' : 'uretim', opNo: null, adet: null };
}
export const kaliteIsiVar = (is: KmKaliteIsi): boolean => is.kod !== 'bitti' && is.kod !== 'uretim';
export const planEksigi = (s: Pick<KmEmirKaliteSatiri, 'olcu' | 'planli' | 'olculen'>): boolean => s.olculen > 0 && (s.olcu === 0 || s.planli < s.olculen);

export function lotHali(adimlar: readonly Pick<KmEmirAdimi, 'tur' | 'terminalde' | 'partiler'>[]): KmEmirKaliteSatiri['lot'] {
  const kalite = adimlar.filter((a) => a.tur === 'kalite'), partiler = kalite.flatMap((a) => a.partiler);
  const kararlar = partiler.flatMap((p) => (p.karar === null ? [] : [p.karar.sonuc]));
  const hal = kalite.length === 0 ? 'adim-yok' : kararlar.includes('Ret') ? 'ret' : kararlar.length > 0 ? 'kabul' : kalite.some((a) => a.terminalde) ? 'verilmedi' : 'gonderilmedi';
  return { hal, kararli: kararlar.length, toplam: partiler.length };
}

// Terminalin lot kararı kaydın kaynak anahtarında paketini taşır: iş emri ve (bölünmüş işte) partisi oradan okunur.
const PAKET = /^tmi-ie-(\d{1,9})(?:-p(\d{1,9}))?:/;
export function kararinPaketi(kaynakAnahtari: unknown): { isEmriId: number; parti: number | null } | null {
  const m = typeof kaynakAnahtari === 'string' ? PAKET.exec(kaynakAnahtari) : null;
  return m === null ? null : { isEmriId: Number(m[1]), parti: m[2] === undefined ? null : Number(m[2]) };
}
// Aynı partinin son kararı geçerlidir (reddedilen lot ayıklanıp yeniden sunulabilir); numara yıl içinde artar.
export function lotGecmisleri(govdeler: readonly Record<string, unknown>[]): Map<number, LotGecmisi[]> {
  const metin = (v: unknown): string => (typeof v === 'string' ? v : '');
  const son = new Map<string, LotGecmisi & { isEmriId: number }>();
  for (const g of [...govdeler].sort((x, y) => metin(x['tarih']).localeCompare(metin(y['tarih'])) || metin(x['no']).localeCompare(metin(y['no']), 'tr', { numeric: true }))) {
    const p = kararinPaketi(g['kaynakAnahtari']);
    if (p === null || (g['karar'] !== 'Kabul' && g['karar'] !== 'Ret')) continue;
    const anahtar = `${String(p.isEmriId)}:${String(p.parti)}`, an = metin(g['kararAni']) || metin(g['yazildi']);
    const retler = [...(son.get(anahtar)?.retler ?? []), ...(g['karar'] === 'Ret' && an !== '' ? [an] : [])];
    son.set(anahtar, { isEmriId: p.isEmriId, retler, adet: g['yenidenSunum'] === true && typeof g['N'] === 'number' ? g['N'] : null, karar: { parti: p.parti, no: metin(g['no']), sonuc: g['karar'], kisi: metin(g['muayeneci']) || null, tarih: metin(g['tarih']) || null } });
  }
  const sonuc = new Map<number, LotGecmisi[]>();
  for (const { isEmriId, ...l } of son.values()) sonuc.set(isEmriId, [...(sonuc.get(isEmriId) ?? []), l]);
  return sonuc;
}
// Son kararın dayandığı ölçüm turu; reddedilen lot yeniden sunulunca ölçüm bir sonraki turda yazılır.
export const kararinTuru = (l: LotGecmisi | undefined): number => (l === undefined ? 0 : l.retler.length - (l.karar.sonuc === 'Ret' && l.retler.length > 0 ? 1 : 0));
