import { useRef } from 'react';
import { Dugme } from '../../../ortak/arayuz/index.ts';
import { useOkunanEski, type EskiTalepler } from './eski-talepler.ts';

const sayi = (n: number) => n.toLocaleString('tr-TR');

// Tablonun altındaki tek satır: listenin en yeni taleplerden kurulduğunu ve eskilerin nasıl katılacağını söyler. `araniyor`: arama ya da
// sütun süzgeci var. `sayili`: "Benim" seçiliyken sayı yazılmaz, sunucunun sayısı herkesin talebidir.
export function EskiTalepNotu({ eski, araniyor, sayili }: { eski: EskiTalepler; araniyor: boolean; sayili: boolean }) {
  const satir = useRef<HTMLDivElement>(null);
  const okunan = eski.yeni + useOkunanEski();
  if (eski.hal === 'yok') return null;
  const kalan = sayili ? `daha eski ${sayi(Math.max(eski.toplam - eski.yeni, 1))} talep var` : 'daha eski talepler de var';
  const metin = {
    okunmadi: `En yeni ${sayi(eski.yeni)} ${araniyor ? 'talepte arandı' : 'talep içinden gösteriliyor'}; ${kalan}.`,
    okunuyor: `Eski talepler okunuyor: ${sayi(okunan)} / ${sayi(Math.max(eski.toplam, okunan))}`,
    eksik: 'Eski taleplerin bir kısmı okunamadı; liste eksiktir.',
    tamam: araniyor ? 'Bütün taleplerde arandı.' : 'Bütün talepler listede.',
  }[eski.hal];
  const dugme = eski.hal === 'okunmadi' ? (araniyor ? 'Eskilerde de ara' : 'Eskileri de getir') : eski.hal === 'eksik' ? 'Yeniden dene' : null;
  return (
    // Basılan düğme kalkınca odak sayfanın başına düşmesin diye satır odağı alır.
    <div ref={satir} className="sa-tl-eski" role="status" tabIndex={-1}>
      <span>{metin}</span>
      {dugme !== null && <Dugme simge={eski.hal === 'eksik' ? 'rotate' : 'search'} onClick={() => { satir.current?.focus(); eski.oku(); }}>{dugme}</Dugme>}
    </div>
  );
}
