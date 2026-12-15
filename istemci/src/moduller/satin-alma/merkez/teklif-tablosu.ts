import type { SartSatiri } from './teklif-sartlari.ts';
import type { PurchaseRequest } from './tipler.ts';
import { GIRIS_ALANLARI, type GirisAlani, type GirisTuru } from './toplu-teklif.ts';

// 4418 D9 (kullanıcı 06:17 "b"): teklif toplama sayfasında tek ortak tablo. Solda kalem, yanında ölçüt sütunu, sütunlarda tedarikçi;
// her kalem birkaç ölçüt satırıdır ("tablo içinde tablo"). Üstte tedarikçi satırı (cevap ve tedarikçi düğmeleri), altta teklif
// geneli (toplam, teslim, vade; öteki ayrıntılar kapalı satırda). Bu dosya yalnız satır sırasını kurar; hücreyi ekran çizer.
// 4510: birim fiyat tedarikçinin verdiği para birimi ve birimle ilk satırdır; altında vade ve iskonto sonrası bugünkü birim maliyet.
export type KalemOlcutu = 'fiyat' | 'bugun' | 'tutar' | 'secim';
export const OLCUT_ADI: Record<KalemOlcutu, string> = { fiyat: 'Birim fiyat', bugun: 'Bugünkü birim maliyet', tutar: 'Toplam', secim: 'Seçim' };
export type TabloSatiri =
  | { tur: 'firma'; anahtar: string }
  | { tur: 'kalem'; anahtar: string; kalemId: string; olcut: KalemOlcutu; ilk: boolean; son: boolean }
  | { tur: 'genel'; anahtar: string; sart: SartSatiri; ilk: boolean }
  | { tur: 'diger'; anahtar: string; sayi: number; acik: boolean }
  | { tur: 'giris-kalem'; anahtar: string; kalemId: string }
  | { tur: 'giris-sart'; anahtar: string; alan: GirisAlani | 'leadDate'; ad: string; girdi: GirisTuru | 'termin'; ilk: boolean }
  | { tur: 'giris-sonuc'; anahtar: string; sonuc: GirisSonucu; ad: string; ilk: boolean };
export type GirisSonucu = 'toplam' | 'tl' | 'net';
const GIRIS_SONUCLARI: readonly (readonly [GirisSonucu, string])[] = [['toplam', 'Toplam (teklif para biriminde)'], ['tl', 'TL karşılığı'], ['net', 'Net bugünkü maliyet']];

// 4451 (kullanıcı 13.12 madde 4): birim fiyat, toplam, teslim süresi, teslim tarihi, teslim şekli ve vade görünür; öteki ayrıntılar
// hem karşılaştırmada hem girişte kapalı "Diğer ayrıntılar" satırının altındadır. Sıra bu listenin sırasıdır.
const GORUNUR_SARTLAR: readonly string[] = ['toplam', 'termin', 'teslim-tarihi', 'teslim-sekli', 'odeme'];
// Para birimi fiyatın anlamını taşır; girişte görünür kalır (4451 varsayım 1).
const GORUNUR_GIRIS: readonly (GirisAlani | 'leadDate')[] = ['currency', 'leadDays', 'leadDate', 'deliveryTerm', 'payDays'];
/** Hata alanı girişte görünür satırda mı (fiyat ve basamak kalem satırındadır; "tarih" teslim tarihi ya da teklif tarihidir). */
export const girisAlaniGorunur = (alan: string): boolean => alan === 'fiyat' || alan === 'basamak' || alan === 'tarih' || (GORUNUR_GIRIS as readonly string[]).includes(alan);
const GIRIS_ADI: Partial<Record<GirisAlani | 'leadDate', string>> = { leadDays: 'Teslim süresi (gün)', leadDate: 'Teslim tarihi', payDays: 'Vade (gün)' };
const DIGER = (sayi: number, acik: boolean): TabloSatiri => ({ tur: 'diger', anahtar: 'diger', sayi, acik });

/** Fiyat görmeyende birim fiyat ve toplam satırı yoktur (3401-1 a); teklif geneli satırlarını teklifSartlari zaten süzer. */
export function teklifTablosuSatirlari(r: PurchaseRequest, sartlar: readonly SartSatiri[], fiyatGorur: boolean, digerAcik = false): TabloSatiri[] {
  const olcutler: KalemOlcutu[] = fiyatGorur ? ['fiyat', 'bugun', 'tutar', 'secim'] : ['secim'];
  const kalemler = (r.items ?? []).flatMap((k): TabloSatiri[] => olcutler.map((o, i) => ({
    tur: 'kalem', anahtar: `k-${k.id}-${o}`, kalemId: k.id, olcut: o, ilk: i === 0, son: i === olcutler.length - 1,
  })));
  const gorunur = GORUNUR_SARTLAR.flatMap((a) => sartlar.filter((x) => x.anahtar === a));
  const diger = sartlar.filter((x) => !GORUNUR_SARTLAR.includes(x.anahtar));
  const genel = gorunur.map((x, i): TabloSatiri => ({ tur: 'genel', anahtar: `g-${x.anahtar}`, sart: x, ilk: i === 0 }));
  const gizli = digerAcik ? diger.map((x): TabloSatiri => ({ tur: 'genel', anahtar: `g-${x.anahtar}`, sart: x, ilk: false })) : [];
  return [{ tur: 'firma', anahtar: 'firma' }, ...kalemler, ...genel, ...(diger.length ? [DIGER(diger.length, digerAcik), ...gizli] : [])];
}
/** 4451: giriş kipi (tek tedarikçinin teklifi): kalem başına birim fiyat satırı, altında görünür şartlar ve toplam; öteki şartlar
 *  ve TL sonuçları "Diğer ayrıntılar" altında. Termin gün ya da tarih olarak girilir (teklif tarihinden sayılır). */
export function girisSatirlari(r: PurchaseRequest, digerAcik = false): TabloSatiri[] {
  const kalemler = (r.items ?? []).map((k): TabloSatiri => ({ tur: 'giris-kalem', anahtar: `gk-${k.id}`, kalemId: k.id }));
  const hepsi = GIRIS_ALANLARI.flatMap(([alan, ad, girdi]): { alan: GirisAlani | 'leadDate'; ad: string; girdi: GirisTuru | 'termin' }[] => [
    { alan, ad: GIRIS_ADI[alan] ?? ad, girdi },
    ...(alan === 'leadDays' ? [{ alan: 'leadDate' as const, ad: GIRIS_ADI.leadDate ?? 'Teslim tarihi', girdi: 'termin' as const }] : []),
  ]);
  const sart = (x: (typeof hepsi)[number], ilk: boolean): TabloSatiri => ({ tur: 'giris-sart', anahtar: `gs-${x.alan}`, alan: x.alan, ad: x.ad, girdi: x.girdi, ilk });
  const gorunur = GORUNUR_GIRIS.flatMap((a) => hepsi.filter((x) => x.alan === a)).map((x, i) => sart(x, i === 0));
  const diger = hepsi.filter((x) => !GORUNUR_GIRIS.includes(x.alan));
  const sonuc = (x: (typeof GIRIS_SONUCLARI)[number], ilk: boolean): TabloSatiri => ({ tur: 'giris-sonuc', anahtar: `gr-${x[0]}`, sonuc: x[0], ad: x[1], ilk });
  const [toplam, ...ekSonuclar] = GIRIS_SONUCLARI;
  const gizli = digerAcik ? [...diger.map((x) => sart(x, false)), ...ekSonuclar.map((x) => sonuc(x, false))] : [];
  return [{ tur: 'firma', anahtar: 'firma' }, ...kalemler, ...gorunur, sonuc(toplam!, true), DIGER(diger.length + ekSonuclar.length, digerAcik), ...gizli];
}
/** 4451 madde 5: kalem kalem karşılaştırma; her kalemin altında tedarikçi başına bir satır (alt alta). */
export interface KalemKalemSatiri { anahtar: string; kalemId: string; firmaId: string }
export function kalemKalemSatirlari(r: PurchaseRequest, firmaIdleri: readonly string[]): KalemKalemSatiri[] {
  return (r.items ?? []).flatMap((k) => firmaIdleri.map((f) => ({ anahtar: `kk-${k.id}-${f}`, kalemId: k.id, firmaId: f })));
}
/** Satırın biçim türü (ortak Tablo `satirTuru`): kalem bloğunun ilk ve son satırı, tedarikçi ve genel bölümün başı. */
export function satirBicimi(x: TabloSatiri): string {
  if (x.tur === 'firma') return 'firma';
  if (x.tur === 'diger') return 'diger';
  if (x.tur === 'genel') return x.ilk ? 'genel genel-ilk' : 'genel';
  if (x.tur === 'giris-kalem') return 'kalem kalem-ilk kalem-son giris';
  if (x.tur === 'giris-sart') return x.ilk ? 'genel genel-ilk giris' : 'genel giris';
  if (x.tur === 'giris-sonuc') return x.ilk ? 'genel genel-ilk sonuc' : 'genel sonuc';
  return ['kalem', x.ilk ? 'kalem-ilk' : '', x.son ? 'kalem-son' : '', x.olcut === 'secim' ? 'secim' : ''].filter(Boolean).join(' ');
}
