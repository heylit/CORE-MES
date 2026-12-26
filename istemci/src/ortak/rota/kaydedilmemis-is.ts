import { useLayoutEffect } from 'react';

// Kaydedilmemiş işi olan ekranlar; korumanın kendisi kabukta tektir (ayrilma-uyarisi.tsx), ekran yalnız adını bildirir.
const kirliler = new Map<object, string>();
export const kirliAdlar = (): string[] => [...new Set(kirliler.values())];

// Ekranda yazılıp kaydedilmeyen bir şey varken tarayıcının Geri ve İleri düğmesi, telefonun geri hareketi, sayfanın yenilenmesi ve
// kapanması önce sorar. `ad` soruda görünür. Kayıttan hemen sonraki dönüş sorulmasın diye bildirim çizimle birlikte işlenir.
export function useAyrilmaUyarisi(ad: string, kirli: boolean): void {
  useLayoutEffect(() => {
    if (!kirli) return undefined;
    const kimlik = {};
    kirliler.set(kimlik, ad);
    return () => { kirliler.delete(kimlik); };
  }, [ad, kirli]);
}
