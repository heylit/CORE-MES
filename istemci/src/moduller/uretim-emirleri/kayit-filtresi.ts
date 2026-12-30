import {
  URETIM_AKISI_ASAMALARI, URETIM_AKISI_ASAMA_ADLARI, URETIM_AKISI_KAYNAKLARI, URETIM_AKISI_KAYNAK_ADLARI,
  type UretimAkisiAraligi, type UretimAkisiAsamasi, type UretimAkisiKaynagi,
} from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import { gunMetni } from './gorunum.ts';

// 5658: Kayıtlar'ın üç görünümünün (Saat sırası, Emre göre, Refakat) ortak süzgeci. Adrestedir: emre girip dönen, bağlantıyı paylaşan ve görünüm
// değiştiren aynı kayıtları görür. Süzmeyi üçünde de sunucu yapar; ekran yalnız sorguyu kurar.
export interface KayitFiltresi {
  aralik: UretimAkisiAraligi;
  // Yalnız "Tarih aralığı"nda dolu; tesis günüyle, iki uç dahil.
  bas: string;
  bit: string;
  asama: UretimAkisiAsamasi | '';
  kaynak: UretimAkisiKaynagi | '';
  sorunlu: boolean;
}
export const KAYIT_FILTRESIZ: KayitFiltresi = { aralik: 'tumu', bas: '', bit: '', asama: '', kaynak: '', sorunlu: false };
export const ARALIKLAR: readonly { deger: UretimAkisiAraligi; baslik: string }[] = [
  { deger: '24s', baslik: 'Son 24 saat' }, { deger: '7g', baslik: 'Son 7 gün' }, { deger: '30g', baslik: 'Son 30 gün' }, { deger: 'tumu', baslik: 'Tümü' }, { deger: 'ozel', baslik: 'Tarih aralığı' },
];

const gunOku = (d: string | null): string => (d !== null && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '');
// Adresteki tanınmayan değer yok sayılır.
export function kayitFiltresiOku(adres: URLSearchParams): KayitFiltresi {
  const aralik = ARALIKLAR.find((a) => a.deger === adres.get('aralik'))?.deger ?? 'tumu';
  return {
    aralik, bas: aralik === 'ozel' ? gunOku(adres.get('bas')) : '', bit: aralik === 'ozel' ? gunOku(adres.get('bit')) : '',
    asama: URETIM_AKISI_ASAMALARI.find((a) => a === adres.get('asama')) ?? '', kaynak: URETIM_AKISI_KAYNAKLARI.find((k) => k === adres.get('kaynak')) ?? '',
    sorunlu: adres.get('sorunlu') === '1',
  };
}
export function kayitFiltresiYaz(adres: URLSearchParams, f: KayitFiltresi): URLSearchParams {
  const y = new URLSearchParams(adres);
  for (const k of ['aralik', 'bas', 'bit', 'asama', 'kaynak', 'sorunlu']) y.delete(k);
  if (f.aralik !== 'tumu') y.set('aralik', f.aralik);
  if (f.aralik === 'ozel') { y.set('bas', f.bas); y.set('bit', f.bit); }
  if (f.asama !== '') y.set('asama', f.asama);
  if (f.kaynak !== '') y.set('kaynak', f.kaynak);
  if (f.sorunlu) y.set('sorunlu', '1');
  return y;
}

// Eksik ya da ters aralıkla istek gitmez; ileti Bitiş alanındadır.
export const gunHatasi = (f: KayitFiltresi): string | null =>
  (f.aralik !== 'ozel' ? null : f.bas === '' || f.bit === '' ? 'İki tarihi de seçin' : f.bit < f.bas ? 'Bitiş başlangıçtan önce olamaz' : null);

export interface KayitCipi { anahtar: string; baslik: string; kalan: KayitFiltresi }
export function kayitCipleri(f: KayitFiltresi): KayitCipi[] {
  const aralik = f.aralik === 'ozel' ? (gunHatasi(f) === null ? `${gunMetni(f.bas)} - ${gunMetni(f.bit)}` : 'Tarih aralığı') : ARALIKLAR.find((a) => a.deger === f.aralik)!.baslik;
  return [
    ...(f.aralik === 'tumu' ? [] : [{ anahtar: 'aralik', baslik: aralik, kalan: { ...f, aralik: 'tumu' as const, bas: '', bit: '' } }]),
    ...(f.asama === '' ? [] : [{ anahtar: 'asama', baslik: `Aşama: ${URETIM_AKISI_ASAMA_ADLARI[f.asama]}`, kalan: { ...f, asama: '' as const } }]),
    ...(f.kaynak === '' ? [] : [{ anahtar: 'kaynak', baslik: `Kaynak: ${URETIM_AKISI_KAYNAK_ADLARI[f.kaynak]}`, kalan: { ...f, kaynak: '' as const } }]),
    ...(f.sorunlu ? [{ anahtar: 'sorunlu', baslik: 'Yalnız sorunlu', kalan: { ...f, sorunlu: false } }] : []),
  ];
}

export function kayitSorgusu(f: KayitFiltresi, emirId: number | undefined, ara: string): URLSearchParams {
  const q = new URLSearchParams();
  if (emirId !== undefined) q.set('emirId', String(emirId));
  q.set('aralik', f.aralik);
  if (f.aralik === 'ozel') { q.set('bas', f.bas); q.set('bit', f.bit); }
  if (f.sorunlu) q.set('sorunlu', '1');
  if (f.asama !== '') q.set('asama', f.asama);
  if (f.kaynak !== '') q.set('kaynak', f.kaynak);
  if (ara !== '') q.set('ara', ara);
  return q;
}
