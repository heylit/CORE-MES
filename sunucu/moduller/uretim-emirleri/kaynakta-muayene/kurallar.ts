import type { TamMuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import { muayeneBekleyenAsimi, muayeneBekleyenDegisti } from '../kurallar.ts';

export const MUAYENE_ADIMI_DEGIL = 'Bu adım kaynağında muayene adımı değil.';
export const FIRMADA_BURADAN_DEGIL = 'Firmadaki muayenenin kararı fason görevinden verilir.';
export const KARAR_YERI_YOK = 'Muayene bitmiş; yeni karar yazılmaz.';
export const KURULUS_YOK = 'Kuruluşu yazın.';
export const TARIH_ILERI = 'Muayene tarihi gelecekte olamaz.';
export const RET_NEDENI_YOK = 'Ret nedenini seçin.';
export const KARAR_YOK = 'Karar bulunamadı.';
export const KARAR_GERI_ALINMIS = 'Bu karar geri alınmış.';
export const RANDEVU_DEGISTI = 'Randevu bu arada değişti; pencereyi kapatıp yeniden açın.';
export const RANDEVU_GECMISTE = 'Randevu geçmişte olamaz.';
export const RANDEVU_EMIR_IPTAL = 'Emir iptal edildi.';
export const RANDEVU_IS_KATILDI = 'İş başka partiye katıldı.';
export const RANDEVU_YOK = 'Açık randevu yok.';
export const BELGE_KARARLI = 'Kararı verilmiş muayenenin belgesi kaldırılamaz; yanına yenisi eklenir.';
export const BELGE_KARARI_YOK = 'Belge yalnız yazılacak karara ya da yazılmış bir karara eklenir.';
export const GERI_EMIR_BITTI = 'Emir bitmiş; muayene kararı geri alınamaz.';
export const geriSonrakiBasladi = (opNo: number): string => `OP ${String(opNo)} başladı ya da parçası gönderildi; muayene kararı geri alınamaz.`;
export const eksikBelgeMetni = (eksik: readonly string[]): string => `İstenen belge yüklenmeden kabul yazılmaz. Eksik: ${eksik.join(', ')}.`;

export interface KararSorusu {
  tanim: TamMuayeneTanimi; bekleyen: number; siradaki: number; yuklenen: readonly (string | null)[]; bugun: string;
  g: { bekleyen: number; kararNo: number; kabul: number; red: number; kurulus: string | null; muayeneTarihi: string; hurdaNedeniKodu?: string | null | undefined };
}
export type KararIhlali = { metin: string; alan: string | null };
// Kabul, o kararın kendi belgesini ister; hepsi ret olan kararda belge aranmaz.
export function kararIhlali({ tanim, bekleyen, siradaki, yuklenen, bugun, g }: KararSorusu): KararIhlali | null {
  if (g.bekleyen !== bekleyen || g.kararNo !== siradaki) return { metin: muayeneBekleyenDegisti(bekleyen), alan: null };
  if (g.kabul + g.red > bekleyen) return { metin: muayeneBekleyenAsimi(bekleyen), alan: 'kabul' };
  if (tanim.yapan !== 'kalite' && g.kurulus === null) return { metin: KURULUS_YOK, alan: 'kurulus' };
  if (g.muayeneTarihi > bugun) return { metin: TARIH_ILERI, alan: 'muayeneTarihi' };
  if (g.red > 0 && !g.hurdaNedeniKodu) return { metin: RET_NEDENI_YOK, alan: 'hurdaNedeniKodu' };
  const eksik = g.kabul > 0 ? tanim.belgeler.filter((b) => !yuklenen.includes(b)) : [];
  return eksik.length > 0 ? { metin: eksikBelgeMetni(eksik), alan: null } : null;
}
