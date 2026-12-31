import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { Taslak } from './durum.ts';

// Föydeki çizim rafı (3242 d): yeni kart kaydedilmeden 3B model ve PDF seçilir, kart kaydedilince Çizim Merkezi'ne gider ve karta
// bağlanır. Dosyalar yalnız bu pencerede durur (taslakla saklanmaz): sayfa yenilenirse yeniden seçilir.

export type CizimTuru = 'teknik-resim' | '3b-model';
export type CizimDurumu = 'bekler' | 'gidiyor' | 'yayinda' | 'taslak' | 'hata';

export interface BekleyenCizim {
  anahtar: string;
  dosya: File;
  tur: CizimTuru;
  durum: CizimDurumu;
  oran: number;
  hata: string | null;
  belgeId: number | null;
  // Başka grubun alanına bırakılıp kendi grubuna geçen dosya; bir sonraki eklemeye kadar vurgulanır (3305).
  tasindi: boolean;
  // 3479: dosyada elle düzenlenen teknik resim no ve revizyon; null iken kartın o anki alanları gider.
  elle: { resimNo: string; rev: string } | null;
}

// Teknik resim PDF, 3B model STEP ya da IGES (3D Atölyesi'nin ölçebildiği biçimler). Öteki biçimler kayıttan sonra kartın dosya panelinden eklenir.
export function cizimTuru(ad: string): CizimTuru | null {
  const uzanti = ad.toLowerCase().split('.').pop() ?? '';
  if (uzanti === 'pdf') return 'teknik-resim';
  if (['step', 'stp', 'iges', 'igs'].includes(uzanti)) return '3b-model';
  return null;
}

// Gönderim sırası (5824): kartın ilk modeli yayına girer. Süre hesabı bazı cepleri IGES'te okuyamadığı için aynı parçanın STEP'i önce
// gider; IGES sona kalır, ötekilerin seçim sırası değişmez.
const igesMi = (ad: string): boolean => /\.(iges|igs)$/i.test(ad);
export function gonderimSirasi<T extends { dosya: File }>(liste: readonly T[]): T[] {
  return [...liste.filter((x) => !igesMi(x.dosya.name)), ...liste.filter((x) => igesMi(x.dosya.name))];
}

export const CIZIM_KABULU = '.pdf,.step,.stp,.iges,.igs';

// Raf iki gruba ayrılır (3305 a): kullanıcı türü grup başlığından okur; dosyanın türü yine uzantıdan gelir (`cizimTuru`). Sıra Resimler paneliyle aynıdır.
export interface CizimGrubu { tur: CizimTuru; ad: string; cumlede: string; bicim: string; kabul: string; birak: string; simge: 'cube' | 'ruler' }
export const CIZIM_GRUPLARI: readonly CizimGrubu[] = [
  { tur: '3b-model', ad: '3B model', cumlede: '3B model', bicim: 'STEP, IGES', kabul: '.step,.stp,.iges,.igs', birak: 'STEP ya da IGES bırak', simge: 'cube' },
  { tur: 'teknik-resim', ad: 'Teknik resim', cumlede: 'teknik resim', bicim: 'PDF', kabul: '.pdf', birak: 'PDF bırak', simge: 'ruler' },
];

// Raf yalnız teknik resim no'su olan türlerde (yarı mamul, mamul) çıkar: dosya o numarayla gider.
export function rafVar(d: Taslak, b: KuralBaglami): boolean {
  if (!K.isGen(d, b)) return false;
  return K.turAdimlari(d, b).some((a) => a.alanlar?.some((x) => x.k === 'resim'));
}

const metin = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

// Dosyanın gideceği teknik resim no ve revizyon: kartın o anki alanları (taşıma anında okunur, değişirse rafta da değişir).
export function cizimHedefi(d: Taslak): { resimNo: string | null; rev: string | null } {
  return { resimNo: metin(d.g.resim), rev: metin(d.g.rev) };
}

// Tek dosyanın gideceği no ve revizyon: elle düzenlendiyse o, yoksa kartınki.
export function dosyaHedefi(d: Taslak, c: Pick<BekleyenCizim, 'elle'>): { resimNo: string | null; rev: string | null } {
  return c.elle ? { resimNo: metin(c.elle.resimNo), rev: metin(c.elle.rev) } : cizimHedefi(d);
}

export const hedefMetni = (h: { resimNo: string | null; rev: string | null }): string => `${h.resimNo ?? 'resim no yok'} · Rev ${h.rev ?? '—'}`;

// Aynı ad ve boyutta dosya iki kez eklenmez; desteklenmeyen biçim adıyla döner. Tür her zaman uzantıdan gelir: başka grubun
// alanına bırakılan dosya kendi grubuna geçer ve `tasinan`da adıyla döner.
export function cizimEkle(
  liste: readonly BekleyenCizim[], dosyalar: readonly File[], hedef?: CizimTuru,
): { liste: BekleyenCizim[]; reddedilen: string[]; tasinan: string[] } {
  const yeni = liste.map((c) => (c.tasindi ? { ...c, tasindi: false } : c));
  const reddedilen: string[] = [];
  const tasinan: string[] = [];
  for (const dosya of dosyalar) {
    const tur = cizimTuru(dosya.name);
    if (!tur) { reddedilen.push(dosya.name); continue; }
    const anahtar = `${dosya.name}|${String(dosya.size)}`;
    if (yeni.some((c) => c.anahtar === anahtar)) continue;
    const tasindi = hedef !== undefined && hedef !== tur;
    if (tasindi) tasinan.push(dosya.name);
    yeni.push({ anahtar, dosya, tur, durum: 'bekler', oran: 0, hata: null, belgeId: null, tasindi, elle: null });
  }
  return { liste: yeni, reddedilen, tasinan };
}

// Taşınan dosyaların bilgi iletisi: tek dosyada adıyla, çokta sayıyla.
export function tasimaIletisi(tasinan: readonly string[], liste: readonly BekleyenCizim[]): string | null {
  if (tasinan.length === 0) return null;
  const ad = tasinan[0]!;
  const grup = CIZIM_GRUPLARI.find((g) => g.tur === liste.find((c) => c.dosya.name === ad)?.tur);
  if (tasinan.length === 1 && grup) return `${ad} ${grup.cumlede} olarak alındı.`;
  return `${String(tasinan.length)} dosya kendi grubuna alındı.`;
}

// Uzun adı uzantısı görünecek biçimde ortadan kısaltır (dar karede "…_Rev-B.step" okunur).
export function ortadanKisalt(ad: string, azami = 28): string {
  if (ad.length <= azami) return ad;
  const nokta = ad.lastIndexOf('.');
  const son = nokta > 0 ? ad.slice(Math.max(nokta - 6, 0)) : ad.slice(-8);
  return `${ad.slice(0, Math.max(azami - son.length - 1, 4))}…${son}`;
}
