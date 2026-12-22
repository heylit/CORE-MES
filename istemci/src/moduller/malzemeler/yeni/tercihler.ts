import { useCallback, useState, useSyncExternalStore } from 'react';
import { gruplamaMi, type Gruplama } from './katalog/kategori.ts';
import type { BirimSistemi, KartKaydi } from './tipler.ts';

// K4 a (VARSAYIM, geri alma ucuz): yalnız kişisel kolaylıklar tarayıcıda kalır (3275 ile katalog gruplaması ve gizli sütunlar); ortak veri sunucudadır. Depo kapalıysa
// (gizli pencere) tercih bellekte yaşar, ekran yine çalışır.
const ANAHTAR = { birim: 'tmi-malzemeler-birim', son: 'tmi-malzemeler-son-kaliteler', taslak: 'tmi-malzemeler-yarim-taslak',
  alternatif: 'tmi-malzemeler-yarim-alternatif',
  gruplama: 'tmi-malzemeler-katalog-gruplama', sutunlar: 'tmi-malzemeler-katalog-gizli-sutunlar', turSutunlari: 'tmi-malzemeler-katalog-tur-sutunlari', agac: 'tmi-malzemeler-katalog-agac' } as const;

function oku<T>(anahtar: string, dogrula: (v: unknown) => v is T): T | null {
  try {
    const ham = localStorage.getItem(anahtar);
    if (ham === null) return null;
    const v: unknown = JSON.parse(ham);
    return dogrula(v) ? v : null;
  } catch {
    return null;
  }
}

function yaz(anahtar: string, deger: unknown): void {
  try {
    if (deger === null) localStorage.removeItem(anahtar);
    else localStorage.setItem(anahtar, JSON.stringify(deger));
  } catch { /* depo kapalı: bellekte kalır */ }
}

function useKalici<T>(anahtar: string, dogrula: (v: unknown) => v is T, ilk: T): [T, (v: T) => void] {
  const [deger, setDeger] = useState<T>(() => oku(anahtar, dogrula) ?? ilk);
  const degistir = useCallback((v: T) => { setDeger(v); yaz(anahtar, v); }, [anahtar]);
  return [deger, degistir];
}

const birimMi = (v: unknown): v is BirimSistemi => v === 'met' || v === 'imp';

// Birim düğmeleri üst başta, birimi kullanan ekranlar altta: hepsi aynı değeri görür (prototipte tek `UNITS`).
let birimDegeri: BirimSistemi | null = null;
const birimDinleyenler = new Set<() => void>();
const birimAnlik = (): BirimSistemi => (birimDegeri ??= oku(ANAHTAR.birim, birimMi) ?? 'met');
const birimDinle = (f: () => void) => { birimDinleyenler.add(f); return () => { birimDinleyenler.delete(f); }; };
function birimYaz(v: BirimSistemi): void {
  birimDegeri = v;
  yaz(ANAHTAR.birim, v);
  for (const f of birimDinleyenler) f();
}
export function useBirimSistemi(): [BirimSistemi, (v: BirimSistemi) => void] {
  return [useSyncExternalStore(birimDinle, birimAnlik, birimAnlik), birimYaz];
}

export interface SonKullanilan { fam: string; cls: string; grade: string; t: number }
const sonListesiMi = (v: unknown): v is SonKullanilan[] => Array.isArray(v) && v.every((x) => typeof x === 'object' && x !== null && 'grade' in x);
export const SON_KULLANILAN_SINIRI = 8;
export function sonaEkle(liste: readonly SonKullanilan[], yeni: Omit<SonKullanilan, 't'>, t: number): SonKullanilan[] {
  const kalan = liste.filter((x) => !(x.fam === yeni.fam && x.cls === yeni.cls && x.grade === yeni.grade));
  return [{ ...yeni, t }, ...kalan].slice(0, SON_KULLANILAN_SINIRI);
}
export const useSonKullanilanlar = () => useKalici<SonKullanilan[]>(ANAHTAR.son, sonListesiMi, []);

export interface YarimTaslak { d: KartKaydi; adim: number }
const taslakMi = (v: unknown): v is YarimTaslak | null =>
  v === null || (typeof v === 'object' && 'd' in v && typeof (v as { adim?: unknown }).adim === 'number');
export const useYarimTaslak = () => useKalici<YarimTaslak | null>(ANAHTAR.taslak, taslakMi, null);
// 4280: yarım alternatif ayrı anahtarda; yeni kartın yarım taslağını ezmez.
export const useYarimAlternatif = () => useKalici<YarimTaslak | null>(ANAHTAR.alternatif, taslakMi, null);

// 4520 a: tercihi olmayan düz liste görür; kayıtlı kişisel gruplama ve sütun tercihi korunur (varsayılan yalnız ilk değerdir).
export const useKatalogGruplama = () => useKalici<Gruplama>(ANAHTAR.gruplama, gruplamaMi, 'yok');
const metinListesiMi = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
// Güncelleme varsayılan gizli: süzgeç kutusu açıkken 1280'de öteki sütunlar yatay kaymadan sığsın (3275, Arayüz bakışı).
// 4350: katalogda varsayılan gizli sütunlar; "Sütun düzenini sıfırla" bunlara döner.
// 4520 a: varsayılan görünen Kod, Malzeme adı, Onay, Kalite, Form, Ölçü; 1280'de menü açıkken yatay kaymadan sığar.
export const VARSAYILAN_GIZLI: readonly string[] = [
  'guncelleme', 'degisiklik', 'resim', 'rev', 'musteri', 'erp', 'sinif', 'agirlik', 'dogrusal', 'tedarikci', 'tur', 'birim', 'logo', 'aile', 'form',
];
// 4715: tür sekmesinin sütun tercihi o türe özeldir; kaydı olmayan türde sekmenin kendi sütunları görünür.
const turGizliMi = (v: unknown): v is Record<string, string[]> => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every(metinListesiMi);
export const useTurGizliSutunlari = () => useKalici<Record<string, string[]>>(ANAHTAR.turSutunlari, turGizliMi, {});
export const useGizliSutunlar = () => useKalici<string[]>(ANAHTAR.sutunlar, metinListesiMi, [...VARSAYILAN_GIZLI]);
const acikMi = (v: unknown): v is boolean => typeof v === 'boolean';
export const useAgacAcik = () => useKalici<boolean>(ANAHTAR.agac, acikMi, false);
