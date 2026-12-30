import type { AdimStatusu, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { STATU } from './adim-durumu.ts';
import { BOS_SUZGEC, type Suzgec } from './adim-matrisi.ts';

// 5655: Üretim Emirleri tek listedir; ne gösterileceği "Filtre" ile seçilir ve adreste durur (emirden Geri aynı listeyi açar). Durum süzgeci ve
// sayıları otomatik duruma bakar: elle yazılan durum yalnız görünümdür, emri süzgeçten düşürmez.
export type Goster = 'acik' | 'bekleyen' | 'bitenler';
export type AcikDurum = 'taslak' | 'planli' | 'basladi' | 'duran';
export type BitenDurum = 'bitti' | 'iptal';
export type Isaret = 'beklemede' | 'parca-kalmadi' | 'parca-rev' | 'smartes-gitmeyen';
export interface EmirFiltresi { goster: Goster; durum: AcikDurum | BitenDurum | ''; isaretler: readonly Isaret[]; adim: Suzgec }

export const GOSTER_ADI: Readonly<Record<Goster, string>> = { acik: 'Açık', bekleyen: 'Bekleyen işi olan', bitenler: 'Biten' };
export const ACIK_DURUMLAR: readonly { deger: AcikDurum; baslik: string; uyar: (e: IzlemeEmri) => boolean }[] = [
  { deger: 'taslak', baslik: 'Taslak', uyar: (e) => e.durum === 'taslak' },
  { deger: 'planli', baslik: 'Planlı', uyar: (e) => e.durum === 'planli' },
  { deger: 'basladi', baslik: 'Üretimde', uyar: (e) => e.durum === 'basladi' },
  { deger: 'duran', baslik: 'Duran', uyar: (e) => e.durum === 'basladi' && (e.canli?.calisma === 'durakli' || e.canli?.calisma === 'durdu') },
];
export const BITEN_DURUMLAR: readonly { deger: BitenDurum; baslik: string }[] = [{ deger: 'bitti', baslik: 'Bitti' }, { deger: 'iptal', baslik: 'İptal' }];
// Bekletme durum değil işarettir (3050 a): bekleyen emir Planlı ya da Üretimde sayısında da kalır. "Parça kalmadı" sıradaki adıma sağlam parça
// kalmayan emirdir; operatörün durdurduğu iş "Duran"dadır. SmartES'e gitmeyeni ekran sayar (rozetler ayrı okunur).
export const ISARETLER: readonly { deger: Isaret; baslik: string; simge: 'pause' | 'alert' | 'file' | 'upload'; uyar: ((e: IzlemeEmri) => boolean) | null }[] = [
  { deger: 'beklemede', baslik: 'Beklemede', simge: 'pause', uyar: (e) => e.bekletme != null },
  { deger: 'parca-kalmadi', baslik: 'Parça kalmadı', simge: 'alert', uyar: (e) => e.parcaKalmadi != null },
  { deger: 'smartes-gitmeyen', baslik: "SmartES'e gitmeyen", simge: 'upload', uyar: null },
  { deger: 'parca-rev', baslik: 'Parça revizyonu seçilmemiş', simge: 'file', uyar: (e) => e.parcaRevizyonuSecimGerekli === true },
];
export const ADIM_ISARETLERI = [
  { alan: 'yalnizElle', kod: 'elle', baslik: 'Elle durumu olan adım' },
  { alan: 'yalnizSorunlu', kod: 'sorunlu', baslik: 'Sorunlu adım' },
  { alan: 'yalnizHazirlikEksik', kod: 'eksik', baslik: 'Hazırlığı eksik adım' },
] as const;

const liste = (deger: string | null): string[] => (deger ?? '').split(',').filter((x) => x !== '');
// Adresteki tanınmayan değer yok sayılır; biten listede yalnız durum süzülür (sunucuda sayfalıdır, işaret ve adım süzgeci onda çalışmaz).
export function filtreOku(adres: URLSearchParams, bekleyenGorur: boolean): EmirFiltresi {
  const gorunum = adres.get('gorunum');
  const goster: Goster = gorunum === 'bitenler' ? 'bitenler' : gorunum === 'bekleyen' && bekleyenGorur ? 'bekleyen' : 'acik';
  const cip = liste(adres.get('cip'));
  if (goster === 'bitenler') return { goster, durum: BITEN_DURUMLAR.find((d) => cip.includes(d.deger))?.deger ?? '', isaretler: [], adim: BOS_SUZGEC };
  const statu = adres.get('adim') ?? '';
  const adim = liste(adres.get('adim-isareti'));
  return {
    goster, durum: ACIK_DURUMLAR.find((d) => cip.includes(d.deger))?.deger ?? '', isaretler: ISARETLER.filter((i) => cip.includes(i.deger)).map((i) => i.deger),
    adim: { statu: Object.hasOwn(STATU, statu) ? (statu as AdimStatusu) : '', yalnizElle: adim.includes('elle'), yalnizSorunlu: adim.includes('sorunlu'), yalnizHazirlikEksik: adim.includes('eksik') },
  };
}
// Süzgeç değişince liste baştan okunur (`sayfa` düşer); arama kalır.
export function filtreYaz(adres: URLSearchParams, f: EmirFiltresi): URLSearchParams {
  const y = new URLSearchParams(adres);
  for (const k of ['gorunum', 'cip', 'adim', 'adim-isareti', 'sayfa']) y.delete(k);
  if (f.goster !== 'acik') y.set('gorunum', f.goster);
  const cip = [...(f.durum === '' ? [] : [f.durum]), ...f.isaretler];
  if (cip.length > 0) y.set('cip', cip.join(','));
  if (f.adim.statu !== '') y.set('adim', f.adim.statu);
  const adim = ADIM_ISARETLERI.filter((i) => f.adim[i.alan]).map((i) => i.kod);
  if (adim.length > 0) y.set('adim-isareti', adim.join(','));
  return y;
}
// Göster değişince öteki gösterimde anlamı olmayan süzgeç taşınmaz.
export const gosterSec = (f: EmirFiltresi, goster: Goster): EmirFiltresi =>
  (goster === f.goster ? f : goster === 'bitenler' || f.goster === 'bitenler' ? { goster, durum: '', isaretler: [], adim: BOS_SUZGEC } : { ...f, goster });

export interface FiltreCipi { anahtar: string; baslik: string; kalan: EmirFiltresi }
// Seçilen her süzgeç tabloda çip olarak görünür; çip yalnız kendi süzgecini kaldırır.
export function filtreCipleri(f: EmirFiltresi): FiltreCipi[] {
  const durum = [...ACIK_DURUMLAR, ...BITEN_DURUMLAR].find((d) => d.deger === f.durum);
  return [
    ...(f.goster === 'acik' ? [] : [{ anahtar: 'goster', baslik: GOSTER_ADI[f.goster], kalan: gosterSec(f, 'acik') }]),
    ...(durum ? [{ anahtar: 'durum', baslik: durum.baslik, kalan: { ...f, durum: '' as const } }] : []),
    ...ISARETLER.filter((i) => f.isaretler.includes(i.deger)).map((i) => ({ anahtar: i.deger, baslik: i.baslik, kalan: { ...f, isaretler: f.isaretler.filter((x) => x !== i.deger) } })),
    ...(f.adim.statu === '' ? [] : [{ anahtar: 'statu', baslik: `Adım: ${STATU[f.adim.statu].ad}`, kalan: { ...f, adim: { ...f.adim, statu: '' as const } } }]),
    ...ADIM_ISARETLERI.filter((i) => f.adim[i.alan]).map((i) => ({ anahtar: i.kod, baslik: i.baslik, kalan: { ...f, adim: { ...f.adim, [i.alan]: false } } })),
  ];
}
export const FILTRESIZ: EmirFiltresi = { goster: 'acik', durum: '', isaretler: [], adim: BOS_SUZGEC };
