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

// Kaydın yalnız bir parçasını yazan ekran için. Kaydın başka yerini başkası değiştirdiyse yazılan korunur ve güncel sürümle gider;
// yalnız bu ekranın yazdığı parça değiştiyse açılıştaki kayıt kalır, sunucu reddeder. `acik`: ekranda kaydedilmemiş taslak var.
export function useAcilisParcasi<T>(canli: T, parca: (kayit: T) => unknown, acik = true): AcilisKaydi<T> {
  const [kopya, kopyaYaz] = useState(canli);
  if (!acik && kopya !== canli) kopyaYaz(canli);
  const ayni = !acik || kopya === canli || JSON.stringify(parca(kopya)) === JSON.stringify(parca(canli));
  return { kayit: ayni ? canli : kopya, yeni: ayni ? null : canli ?? null, al: kopyaYaz };
}

export interface AcilisFormu<T> {
  kayit: T;
  anahtar: number;
  yenile: (() => void) | undefined;
  // İki adımlı kayıtta ilk adımın cevabı: alanlar durur, sonraki adım bu sürümle gider.
  al: (kayit: T) => void;
}

// Alanlarını tek tek `useState` ile tutan form için: "Kaydı yenile" formu `anahtar` ile güncel kayıttan yeniden kurar.
// `yenile` yalnız kayıt değişmişse vardır; formun hata iletisinin yanında gösterilir.
export function useAcilisFormu<T>(canli: T, secenek?: Parameters<typeof useAcilisKaydi<T>>[1]): AcilisFormu<T> {
  const { kayit, yeni, al } = useAcilisKaydi(canli, secenek);
  const [anahtar, anahtarYaz] = useState(0);
  return { kayit, anahtar, al, yenile: yeni === null ? undefined : () => { al(yeni); anahtarYaz((n) => n + 1); } };
}
