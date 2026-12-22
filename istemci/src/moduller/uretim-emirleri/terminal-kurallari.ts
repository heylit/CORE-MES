import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AlismaGecisleriCevabi, AlismaKisiKartiGovdesi, TerminalEtkisi, TerminalGecisGovdesi, TerminalKuraliAyari, TerminalKuraliSatiri, TerminalKurallariCevabi,
  TerminalMaddeSatiri, TerminalOnAyari,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';

// 4213: Üretim Terminali başlatma ve bitirme kuralları. Arkon Ayarlar › Üretim satırları çizer, terminal kipi okur; okuma ve yazma burada.
const ANAHTAR = ['uretim-emirleri', 'terminal-kurallari'] as const;
export const KARTSIZ_BASLATMA_AYARI = 'uretim-emirleri.terminal-kartsiz-baslatma' satisfies TerminalKuraliAyari;
// 4697: önceki adımın parçası eksikken sonraki adımın başlaması (durdur, uyar, direkt).
export const ONCEKI_HATALI_AYARI = 'uretim-emirleri.onceki-hatali-gecisi' satisfies TerminalKuraliAyari;
export const ONCEKI_TESLIM_AYARI = 'uretim-emirleri.onceki-teslim-gecisi' satisfies TerminalKuraliAyari;
export const OTOMATIK_ISTEK_AYARI = 'uretim-emirleri.terminal-otomatik-malzeme-istegi' satisfies TerminalKuraliAyari;
export const FAZLA_SAYIM_STOGU_AYARI = 'uretim-emirleri.fazla-sayim-stogu' satisfies TerminalKuraliAyari;

export function useTerminalKurallari(etkin = true) {
  return useQuery({ queryKey: ANAHTAR, queryFn: () => api.get<TerminalKurallariCevabi>('/uretim-emirleri/terminal-kurallari'), enabled: etkin, staleTime: 60_000 });
}

// Sunucuda hata ya da kayıt yoksa terminal bugünkü davranışla (Durdur) kalır: kip kendiliğinden gevşemez.
export function kartsizSorarakMi(c: TerminalKurallariCevabi | undefined): boolean {
  return c?.ayarlar.find((x) => x.ayar.anahtar === KARTSIZ_BASLATMA_AYARI)?.ayar.deger === 'sor';
}

// 4697 D2: "Önceki adımın parçası teslim alınmadı" satırı Durdur değil mi. Okunamazsa Durdur.
export function oncekiTeslimGecerMi(c: TerminalKurallariCevabi | undefined): boolean {
  const d = c?.ayarlar.find((x) => x.ayar.anahtar === ONCEKI_TESLIM_AYARI)?.ayar.deger;
  return d === 'uyar' || d === 'direkt';
}

// 4213-2: kipli sunucu engellerinin kipi. Okunamazsa Durdur: terminal engeli bugünkü gibi önceden gösterir, son söz sunucunun.
export const MAKINE_AYRIMI_AYARI = 'uretim-emirleri.terminal-makine-ayrimi' satisfies TerminalKuraliAyari;
// 4693 D2: emirde seçili olmayan makinede başlatma. Sunucu denetler; terminal yalnız aynı şeyi iki kez sormamak için okur.
export const EMIR_MAKINESI_DISI_AYARI = 'uretim-emirleri.terminal-emir-makinesi-disi' satisfies TerminalKuraliAyari;
// 4213-3: yalnız terminalin sorduğu engeller; sunucu denetlemez.
export const HEDEF_ASIMI_AYARI = 'uretim-emirleri.terminal-hedef-asimi' satisfies TerminalKuraliAyari;
export const EKSIK_BITIRME_AYARI = 'uretim-emirleri.terminal-eksik-bitirme' satisfies TerminalKuraliAyari;
export const TALIMAT_EKSIGI_AYARI = 'uretim-emirleri.terminal-talimat-eksigi' satisfies TerminalKuraliAyari;
// 4471 D2: beklemedeki emirde başlatma ve devam. Sunucu da denetler; terminal Durdurur'da düğmeleri önceden kapatır.
export const EMIR_BEKLEMEDE_AYARI = 'uretim-emirleri.terminal-emir-beklemede' satisfies TerminalKuraliAyari;
export type TerminalKipi = 'durdur' | 'sor' | 'gec';
// 4213-3: yalnız terminalin sorduğu engellerde okunamayan kip o engelin 4213 öncesi davranışıdır (yoksa).
export function terminalKipi(c: TerminalKurallariCevabi | undefined, anahtar: TerminalKuraliAyari, yoksa: TerminalKipi = 'durdur'): TerminalKipi {
  const d = c?.ayarlar.find((x) => x.ayar.anahtar === anahtar)?.ayar.deger;
  return d === 'durdur' || d === 'sor' || d === 'gec' ? d : yoksa;
}

export function useTerminalKuraliYaz() {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: ({ satir, deger }: { satir: TerminalKuraliSatiri; deger: boolean | string }) => {
      const beklenen = satir.ayar.deger;
      if (beklenen === null) throw new Error('Ayarın saklanan değeri okunamadı; sayfayı yenileyin.');
      return api.post<TerminalKuraliSatiri>(`/uretim-emirleri/terminal-kurallari/${satir.ayar.anahtar}/degistir`, { deger, beklenen }, { istekKimligi: yeniIstekKimligi() });
    },
    onSuccess: async (c) => {
      bildir('tamam', c.ayar.anahtar.includes('.elle-engel-') ? 'Elle giriş kuralı kaydedildi.' : 'Terminal kuralı kaydedildi.');
      await istemci.invalidateQueries({ queryKey: ANAHTAR });
    },
    onError: async (h) => {
      bildir('hata', hataIletisi(h, 'Kural kaydedilemedi.'));
      await istemci.invalidateQueries({ queryKey: ANAHTAR });
    },
  });
}

// 4273 (karar 07.12 madde 1-3): hazırlık maddesinin etkisi ve ön ayar; ikisi de yalnız yönetici (sunucu denetler).
export function useMaddeEtkisiYaz() {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: ({ madde, etki }: { madde: TerminalMaddeSatiri; etki: TerminalEtkisi }) =>
      api.post<TerminalMaddeSatiri>(`/uretim-emirleri/terminal-kurallari/madde/${madde.kod}/etki`, { etki, surum: madde.surum }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: async () => { bildir('tamam', 'Terminal kuralı kaydedildi.'); await istemci.invalidateQueries({ queryKey: ANAHTAR }); },
    onError: async (h) => { bildir('hata', hataIletisi(h, 'Kural kaydedilemedi.')); await istemci.invalidateQueries({ queryKey: ANAHTAR }); },
  });
}
export function useOnAyar() {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (on: TerminalOnAyari) => api.post<{ degisen: string[] }>('/uretim-emirleri/terminal-kurallari/on-ayar', { on }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: async (c) => {
      bildir('tamam', c.degisen.length === 0 ? 'Değişen satır yok.' : `${String(c.degisen.length)} satır değişti.`);
      await istemci.invalidateQueries({ queryKey: ANAHTAR });
    },
    onError: async (h) => { bildir('hata', hataIletisi(h, 'Ön ayar uygulanamadı.')); await istemci.invalidateQueries({ queryKey: ANAHTAR }); },
  });
}
// 4273: madde etkisi (terminal ön gösterimi). Okunamazsa çağıranın verdiği kodlu davranış (uyaran madde Uyarır, öteki Durdurur); son söz sunucunun.
export const maddeEtkisi = (c: TerminalKurallariCevabi | undefined, kod: string, yoksa: TerminalEtkisi = 'durdur'): TerminalEtkisi =>
  c?.maddeler.find((m) => m.kod === kod)?.etki ?? yoksa;
// 4273 madde 6: Gerekçeyle geç'te terminalin sorduğu engelin gerekçesi sunucuya yazılır; yazılamazsa iş yapılmaz (Risk w).
export function terminalGecisYaz(emirId: number, g: TerminalGecisGovdesi): Promise<unknown> {
  return api.post(`/uretim-emirleri/${String(emirId)}/terminal-gecis`, g, { istekKimligi: yeniIstekKimligi() });
}

// 4271 (karar 07.12 madde 1), 4273: ortak cihazda kişi kartı satırı Uyarır iken kart istenmez; geçiş sunucuya iz olarak yazılır.
export const KISI_KARTI_AYARI = 'uretim-emirleri.terminal-kisi-karti' satisfies TerminalKuraliAyari;
export function kisiKartiUyarir(c: TerminalKurallariCevabi | undefined): boolean {
  return terminalKipi(c, KISI_KARTI_AYARI) === 'gec';
}
export function alismaKisiKartiYaz(emirId: number, isEmriId: number | null, eylem: AlismaKisiKartiGovdesi['eylem']): Promise<unknown> {
  return api.post(`/uretim-emirleri/${String(emirId)}/alisma-kisi-karti`, { isEmriId, eylem }, { istekKimligi: yeniIstekKimligi() });
}
export function useAlismaGecisleri(onceki: number | null, etkin = true) {
  return useQuery({
    queryKey: ['uretim-emirleri', 'alisma-gecisleri', onceki], enabled: etkin,
    queryFn: () => api.get<AlismaGecisleriCevabi>(`/uretim-emirleri/alisma-gecisleri${onceki === null ? '' : `?onceki=${String(onceki)}`}`),
  });
}
