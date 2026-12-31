import type { Sonuc } from '#paylasilan/sozlesme/kalibrasyon.ts';
import { ESKI_SURUM_ILETISI } from '#paylasilan/hata.ts';
import type { FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { SONUC_METNI, SONUC_SECIN, gunOncesi, tarihMetni, type KalibrasyonDegeri } from './gosterim.ts';

// "Alet ekle" ve "Kalibrasyon kaydet" formlarının eksikleri ve özeti (5502). Asıl denetim sunucudadır (sunucu/moduller/kalibrasyon/kurallar.ts).
export const ESKI_TARIH_SINIRI_GUN = 3650;
const EN_COK_PERIYOT = 3650;
export type KalibrasyonHatalari = Partial<Record<'sonuc' | 'tarih', string>>;

export function kalibrasyonHatalari(d: KalibrasyonDegeri, bugun: string): KalibrasyonHatalari {
  return {
    ...(d.sonuc === '' ? { sonuc: SONUC_SECIN } : {}),
    ...(d.tarih > bugun ? { tarih: 'İleri tarih yazılmaz.' } : d.tarih !== '' && d.tarih < gunOncesi(bugun, ESKI_TARIH_SINIRI_GUN) ? { tarih: '10 yıldan eski tarih yazılmaz.' } : {}),
  };
}

export function kalibrasyonSatirlari(d: KalibrasyonDegeri, h: KalibrasyonHatalari): FormOzetSatiri[] {
  return [
    { ad: 'Sonuç', deger: d.sonuc === '' ? null : `${SONUC_METNI[d.sonuc as Sonuc]}${d.sonuc === 'uygunsuz' ? ', kullanım dışı' : ''}`, zorunlu: true, git: 'sonuc' },
    d.tarih === '' ? { ad: 'Tarih', deger: 'bugün', varsayilan: 'yazılmadı', git: 'tarih' } : { ad: 'Tarih', deger: tarihMetni(d.tarih), git: 'tarih', ...(h.tarih === undefined ? {} : { varsayilan: 'hatalı' }) },
    { ad: 'Sertifika no', deger: d.sertifikaNo.trim() || null, git: 'sertifika' },
  ];
}

export interface AletDegerleri { no: string; turId: string; ad: string; aralik: string; yer: string; periyot: string }
export type AletHatalari = Partial<Record<'no' | 'turId' | 'periyot', string>>;

/** Seçenekte olmayan tür (silinmiş) seçilmemiş sayılır: ekranda boş görünen kimlik gitmez. */
export function aletHatalari(d: AletDegerleri, turler: readonly { deger: string }[]): AletHatalari {
  const p = d.periyot.trim();
  return {
    ...(d.no.trim() === '' ? { no: 'Alet numarası zorunlu.' } : {}),
    ...(turler.some((t) => t.deger === d.turId) ? {} : { turId: 'Tür seçin.' }),
    ...(p === '' ? { periyot: 'Kalibrasyon periyodu zorunlu.' } : /^\d{1,9}$/.test(p) && Number(p) >= 1 && Number(p) <= EN_COK_PERIYOT ? {} : { periyot: `Periyot 1 ile ${String(EN_COK_PERIYOT)} gün arasında tam sayı olmalı.` }),
  };
}

/** Yalnız zorunlular: isteğe bağlı satırlar pencereyi eskisinden uzatıyordu. */
export function aletSatirlari(d: AletDegerleri, h: AletHatalari, turler: readonly { deger: string; baslik: string }[], yeni: boolean): FormOzetSatiri[] {
  const p = d.periyot.trim();
  return [
    { ad: 'Alet no', deger: d.no.trim() || null, zorunlu: true, git: 'no' },
    { ad: 'Tür', deger: turler.find((t) => t.deger === d.turId)?.baslik ?? null, zorunlu: true, git: 'turId' },
    { ad: 'Periyot', deger: p === '' ? null : `${yeni && p === '365' ? 'varsayılan ' : ''}${p} gün`, zorunlu: true, git: 'periyot', ...(h.periyot === undefined ? {} : { varsayilan: 'hatalı' }) },
  ];
}

/** Cevabı gelmeyen deneme yazılmış olabilir; ardından gelen ret ("bu no var", "kimlik kullanılmış") tek başına kişiyi yanıltır. */
export function kayitIletisi(hata: string | null, cevapsiz: boolean, sonHataCevapsiz: boolean, yer: string): string | null {
  if (hata === null || hata === ESKI_SURUM_ILETISI) return hata;
  if (sonHataCevapsiz) return `Cevap gelmedi, kayıt yazılmış olabilir. ${yer} bakın; yoksa yeniden kaydedin.`;
  return cevapsiz ? `${hata} Önceki denemenin cevabı gelmemişti; kayıt yazılmış olabilir, ${yer.toLocaleLowerCase('tr-TR')} bakın.` : hata;
}
