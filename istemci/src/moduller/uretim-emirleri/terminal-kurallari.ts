import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TerminalKuraliAyari, TerminalKuraliSatiri, TerminalKurallariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';

// 4213: Üretim Terminali başlatma ve bitirme kuralları. Arkon Ayarlar › Üretim satırları çizer, terminal kipi okur; okuma ve yazma burada.
const ANAHTAR = ['uretim-emirleri', 'terminal-kurallari'] as const;
export const KARTSIZ_BASLATMA_AYARI = 'uretim-emirleri.terminal-kartsiz-baslatma' satisfies TerminalKuraliAyari;
export const OTOMATIK_ISTEK_AYARI = 'uretim-emirleri.terminal-otomatik-malzeme-istegi' satisfies TerminalKuraliAyari;

export function useTerminalKurallari(etkin = true) {
  return useQuery({ queryKey: ANAHTAR, queryFn: () => api.get<TerminalKurallariCevabi>('/uretim-emirleri/terminal-kurallari'), enabled: etkin, staleTime: 60_000 });
}

// Sunucuda hata ya da kayıt yoksa terminal bugünkü davranışla (Durdur) kalır: kip kendiliğinden gevşemez.
export function kartsizSorarakMi(c: TerminalKurallariCevabi | undefined): boolean {
  return c?.ayarlar.find((x) => x.ayar.anahtar === KARTSIZ_BASLATMA_AYARI)?.ayar.deger === 'sor';
}

// 4213-2: kipli sunucu engellerinin kipi. Okunamazsa Durdur: terminal engeli bugünkü gibi önceden gösterir, son söz sunucunun.
export const MAKINE_AYRIMI_AYARI = 'uretim-emirleri.terminal-makine-ayrimi' satisfies TerminalKuraliAyari;
export const CNC_KURULUMU_AYARI = 'uretim-emirleri.terminal-cnc-kurulumu' satisfies TerminalKuraliAyari;
// 4213-3: yalnız terminalin sorduğu engeller; sunucu denetlemez.
export const HEDEF_ASIMI_AYARI = 'uretim-emirleri.terminal-hedef-asimi' satisfies TerminalKuraliAyari;
export const EKSIK_BITIRME_AYARI = 'uretim-emirleri.terminal-eksik-bitirme' satisfies TerminalKuraliAyari;
export const TALIMAT_EKSIGI_AYARI = 'uretim-emirleri.terminal-talimat-eksigi' satisfies TerminalKuraliAyari;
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
    onSuccess: async () => {
      bildir('tamam', 'Terminal kuralı kaydedildi.');
      await istemci.invalidateQueries({ queryKey: ANAHTAR });
    },
    onError: async (h) => {
      bildir('hata', hataIletisi(h, 'Kural kaydedilemedi.'));
      await istemci.invalidateQueries({ queryKey: ANAHTAR });
    },
  });
}
