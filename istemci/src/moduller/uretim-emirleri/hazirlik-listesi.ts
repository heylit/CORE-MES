import type { HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { MADDELER, adimMaddesi, emirKapali, kalemAnahtari, tekDokunusEylemi, type Kalem, type MaddeEylemi, type MatrisAdimi, type MatrisEmri, type MatrisMaddesi } from './adim-matrisi.ts';

// 4292: Hazırlık listesi. Satır açık üretim adımı, sütun hazırlık maddesi. Adım Durumu matrisinin okuduğu uçtan beslenir (sunucu değişmez).
// Gerekmeyen madde sayılmaz ve çizilmez; elle "hazır değil" yazılmışsa gerekmeyen de görünür (elle değer gizlenmez, 4285 V1 ile aynı).
export const gerekliMi = (m: MatrisMaddesi): boolean => (m.hal !== 'gerekmez' && m.ham !== 'gerekmez') || m.elle !== null;
export const eksikMi = (m: MatrisMaddesi): boolean => gerekliMi(m) && (m.elle === null ? m.hal === 'eksik' : m.elle.tur === 'eksik');

export const adimGerekliler = (a: MatrisAdimi): MatrisMaddesi[] => MADDELER.flatMap((md) => { const m = adimMaddesi(a, md); return m !== null && gerekliMi(m) ? [m] : []; });
export const adimEksikSayisi = (a: MatrisAdimi): number => adimGerekliler(a).filter(eksikMi).length;

// Bitmiş adım hazırlık sormaz; kapalı emir listede yok.
export const acikAdimMi = (a: MatrisAdimi): boolean => a.durum !== 'tamam';

export interface ListeSuzgeci { arama: string; yalnizEksik: boolean }
export const BOS_LISTE_SUZGECI: ListeSuzgeci = { arama: '', yalnizEksik: false };
export interface EmirGrubu { emir: MatrisEmri; kalemler: Kalem[] }

const uyar = (e: MatrisEmri, a: MatrisAdimi, arama: string): boolean => {
  if (arama === '') return true;
  const metin = `${e.emirNo} ${e.urun.kod} ${e.urun.ad} op ${String(a.opNo)} ${a.ad}`.toLocaleLowerCase('tr');
  return metin.includes(arama);
};

export function listeGruplari(emirler: readonly MatrisEmri[], s: ListeSuzgeci): EmirGrubu[] {
  const arama = s.arama.trim().toLocaleLowerCase('tr');
  return emirler.flatMap((e) => {
    if (emirKapali(e)) return [];
    const kalemler = e.adimlar
      .filter((a) => acikAdimMi(a) && uyar(e, a, arama) && (!s.yalnizEksik || adimEksikSayisi(a) > 0))
      .map((a): Kalem => ({ anahtar: kalemAnahtari(e.emirId, a.isEmriId), emir: e, adim: a }));
    return kalemler.length === 0 ? [] : [{ emir: e, kalemler }];
  });
}

// 4627: "Operasyona göre" görünümü. Aynı süzülmüş adımlar şablonun türüyle (operasyon türü) gruplanır; grup sırası tür listesinin sırası,
// türü bilinmeyen adım (eski veri ya da türsüz) "Varsayılan" grubunda en sonda. Grup içinde sıra emir no, sonra OP no.
export type ListeGorunumu = 'emir' | 'operasyon';
export const gorunumOku = (d: string | null): ListeGorunumu => (d === 'operasyon' ? 'operasyon' : 'emir');
export interface TurBilgisi { operasyonTipiId: number | null; ad: string }
export interface TurGrubu { tur: TurBilgisi; kalemler: Kalem[] }
export function operasyonGruplari(emirGruplari: readonly EmirGrubu[], turler: readonly TurBilgisi[]): TurGrubu[] {
  const kova = new Map<number | null, Kalem[]>();
  const bilinen = new Set(turler.map((t) => t.operasyonTipiId));
  for (const g of emirGruplari) for (const k of g.kalemler) {
    const id = k.adim.operasyonTipiId ?? null;
    const anahtar = bilinen.has(id) ? id : null;
    kova.set(anahtar, [...(kova.get(anahtar) ?? []), k]);
  }
  const sirali = [...turler.filter((t) => t.operasyonTipiId !== null), ...turler.filter((t) => t.operasyonTipiId === null)];
  return sirali.flatMap((t) => {
    const kalemler = kova.get(t.operasyonTipiId) ?? [];
    return kalemler.length === 0 ? [] : [{ tur: t, kalemler }];
  });
}

// Sütunlar yalnız görünen adımlardan en az birinde gereken maddeler; sıra hazırlık maddesi tanımındaki sıradır.
export function listeSutunlari(gruplar: readonly { kalemler: readonly Kalem[] }[]): HazirlikMaddesi[] {
  const gerekli = new Set<HazirlikMaddesi>();
  for (const g of gruplar) for (const k of g.kalemler) for (const m of adimGerekliler(k.adim)) gerekli.add(m.madde);
  return MADDELER.filter((m) => gerekli.has(m));
}

// Terminale gönderilmemiş adım her satırda eksik görünür; sayımda ayrıca yazılır ki öteki eksikler onun altında kaybolmasın (Arayüz B4).
export interface ListeSayimi { adim: number; eksikAdim: number; eksikHucre: number; terminal: number }
export function listeSayimi(gruplar: readonly { kalemler: readonly Kalem[] }[]): ListeSayimi {
  let adim = 0; let eksikAdim = 0; let eksikHucre = 0; let terminal = 0;
  for (const g of gruplar) for (const k of g.kalemler) {
    adim += 1;
    const eksikler = adimGerekliler(k.adim).filter(eksikMi);
    eksikHucre += eksikler.length;
    terminal += eksikler.filter((m) => m.madde === 'yayin').length;
    if (eksikler.length > 0) eksikAdim += 1;
  }
  return { adim, eksikAdim, eksikHucre, terminal };
}
export const sayimMetni = (s: ListeSayimi): string =>
  `${String(s.adim)} adım, ${String(s.eksikAdim)} adımda ${String(s.eksikHucre)} eksik${s.terminal > 0 ? ` (${String(s.terminal)} tanesi Terminal)` : ''}`;

// Hücreye dokunuş: elle yazılmış değer kalkar (sistem değerine döner); değilse eksik ile hazır arasında geçer. Ayrı geri al düğmesi yoktur ki sütun genişlemesin.
export const hucreEylemi = (m: MatrisMaddesi): MaddeEylemi | null => (m.elle !== null ? 'geri' : tekDokunusEylemi(m));
export const hucreAnahtari = (anahtar: string, madde: HazirlikMaddesi): string => `${anahtar}|${madde}`;
