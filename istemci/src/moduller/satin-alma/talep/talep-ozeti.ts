// Talep formunun özeti (5502): gönderilmesi gerekenler ve eksik olanın yeri.
import { eksikNotu, type FormOzeti, type FormOzetSatiri } from '../../../ortak/arayuz/index.ts';
import { gunYaz } from './ortak.ts';

interface Girdiler {
  baslik: string;
  kategori: string;
  kategoriEksik: boolean;
  // null: formda başlık yazılmaz.
  talepBasligi: string | null;
  tarih: string;
  // null: formda bu alan yoktur.
  emir: string | null;
  proje: { ad: string | null; eksik: boolean; kaynak: string | null } | null;
  kalem: number;
  eksikKalem: number;
  cizim: number | null;
  denendi: boolean;
}

const bosNull = (m: string): string | null => (m.trim() === '' ? null : m.trim());

export function talepOzeti({ baslik, kategori, kategoriEksik, talepBasligi, tarih, emir, proje, kalem, eksikKalem, cizim, denendi }: Girdiler): FormOzeti {
  const satirlar: FormOzetSatiri[] = [
    { ad: 'Kategori', deger: bosNull(kategori), zorunlu: kategoriEksik, git: 'kategori' },
    ...(talepBasligi === null ? [] : [{ ad: 'Başlık', deger: bosNull(talepBasligi) === null ? null : 'yazıldı', zorunlu: true, git: 'baslik' }]),
    { ad: 'İhtiyaç tarihi', deger: gunYaz(tarih === '' ? null : tarih), git: 'tarih' },
    ...(emir === null ? [] : [{ ad: 'Üretim emri', deger: bosNull(emir), git: 'emir' }]),
    ...(proje === null ? [] : [{ ad: 'Proje', deger: proje.ad, zorunlu: proje.eksik, git: 'proje', ...(proje.ad !== null && proje.kaynak !== null ? { varsayilan: proje.kaynak } : {}) }]),
    { ad: eksikKalem > 0 && kalem > 1 ? `Kalemler (${String(kalem - eksikKalem)}/${String(kalem)} tamam)` : 'Kalemler', deger: eksikKalem > 0 ? null : `${String(kalem)} kalem`, zorunlu: true, git: 'kalemler' },
    ...(cizim === null ? [] : [{ ad: 'Çizim', deger: cizim === 0 ? null : `${String(cizim)} dosya`, git: 'cizim' }]),
  ];
  return { baslik, sonuc: `${String(kalem)} kalem`, ...eksikNotu(satirlar, denendi), satirlar };
}
