import type { EmirDurumu, KapanisAsamasi, KapanisOnayi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';

export const anahtarlar = {
  hepsi: ['uretim-emirleri'] as const,
  liste: (durum: EmirDurumu | '') => ['uretim-emirleri', 'liste', durum] as const,
  bitenler: (durum: EmirDurumu | '', ara: string, sayfa: number, sira: Siralama | null = null) => ['uretim-emirleri', 'bitenler', durum, ara, sayfa, sira] as const,
  ayrinti: (id: number) => ['uretim-emirleri', 'ayrinti', id] as const,
  altParcaEkle: (id: number) => ['uretim-emirleri', 'alt-parca-ekle', id] as const,
  ozet: ['uretim-emirleri', 'ozet'] as const,
  akis: (id: number) => ['uretim-emirleri', 'akis', id] as const,
  refakatKartlari: (id: number) => ['uretim-emirleri', 'refakat-kartlari', id] as const,
  adimli: (id: number) => ['uretim-emirleri', 'adimli', id] as const,
  isAcma: (id: number) => ['uretim-emirleri', 'is-acma', id] as const,
  bekleyenIsler: ['uretim-emirleri', 'bekleyen-isler'] as const,
  isAcmaAramasi: (ara: string) => ['uretim-emirleri', 'is-acma-arama', ara] as const,
  telafi: (id: number) => ['uretim-emirleri', 'telafi', id] as const,
  fisler: (id: number) => ['uretim-emirleri', 'fisler', id] as const,
  mrp: (id: number) => ['uretim-emirleri', 'mrp', id] as const,
  hazirlik: (id: number) => ['uretim-emirleri', 'hazirlik', id] as const,
  hazirlikMaddeleri: ['uretim-emirleri', 'hazirlik-maddeleri'] as const,
  adimMatrisi: (emirler: string | null = null) => ['uretim-emirleri', 'adim-matrisi', emirler] as const,
  adimDurumu: (id: number) => ['uretim-emirleri', 'adim-durumu', id] as const,
  fasonFirmalari: ['uretim-emirleri', 'fason-firmalari'] as const,
  siradakiFason: (id: number) => ['uretim-emirleri', 'siradaki-fason', id] as const,
  muayeneBelgeleri: (id: number, isEmriId: number) => ['uretim-emirleri', 'muayene-belgeleri', id, isEmriId] as const,
  kaynaktaMuayene: (isEmriId: number) => ['uretim-emirleri', 'kaynakta-muayene', isEmriId] as const,
  emrinMuayeneleri: (emirId: number) => ['uretim-emirleri', 'emrin-muayeneleri', emirId] as const,
  yapilanMuayeneler: (baslangic: string, bitis: string) => ['uretim-emirleri', 'kaynakta-muayene', 'yapilan', baslangic, bitis] as const,
  kapanislar: (asama: KapanisAsamasi | '', ara: string, sayfa: number, onay: KapanisOnayi | null = null, sira: Siralama | null = null) =>
    ['uretim-emirleri', 'kapanislar', asama, ara, sayfa, onay, sira] as const,
  kapanis: (id: number) => ['uretim-emirleri', 'kapanis', id] as const,
  uretimAkisi: (sorgu: string) => ['uretim-emirleri', 'uretim-akisi', sorgu] as const,
};
