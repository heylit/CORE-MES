import { useState } from 'react';

export interface AcilisKaydi<T> {
  // Formun açıldığı andaki kayıt: ilk değerler de gönderilen sürüm de yalnız buradan okunur.
  kayit: T;
  // Kayıt açılıştan sonra değiştiyse yeni hali, değişmediyse null. "Kaydı yenile" yalnız bu varken gösterilir.
  yeni: NonNullable<T> | null;
  // Kopyayı değiştirir. "Kaydı yenile" çağırır (alanlarla birlikte); iki adımlı kayıtta ilk adımın cevabı da böyle alınır.
  al: (kayit: T) => void;
}

const kendiSurumu = (kayit: unknown): unknown => (kayit as { surum?: unknown }).surum;

// Ekrandaki kayıt form açıkken arkada yenilenir (bağlantı dönüşü, başka yazma). Form eski alanları yenilenen kaydın sürümüyle
// gönderirse sunucu çakışmayı göremez ve başkasının yazdığı silinir; bu yüzden sürüm alanlarla aynı kopyadan gider.
export function useAcilisKaydi<T>(
  canli: T, { acik = true, surumu = kendiSurumu }: { acik?: boolean; surumu?: (kayit: NonNullable<T>) => unknown } = {},
): AcilisKaydi<T> {
  const [kopya, kopyaYaz] = useState({ kayit: canli, acik });
  // Kapalıyken de ekranda duran pencere, her açılışta güncel kayıtla başlar.
  const degisti = kopya.acik !== acik;
  if (degisti) kopyaYaz({ kayit: canli, acik });
  const kayit = degisti ? canli : kopya.kayit;
  const yeni = canli !== null && canli !== undefined && kayit !== null && kayit !== undefined && surumu(canli) !== surumu(kayit) ? canli : null;
  return { kayit, yeni, al: (k) => { kopyaYaz({ kayit: k, acik }); } };
}
