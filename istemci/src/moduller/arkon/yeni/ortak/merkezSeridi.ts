import { createContext, useContext } from 'react';

// 4487: Üretim sayfası bağlantıyı, saati, vardiyayı ve tesis seçimini sekmelerin üstünde bir kez çizer. Sekme ekranı bu bağlamı
// görürse kendi üst bandını çizmez, tesis seçimini buradan okur. Bağlam yoksa (sayfa tek başına) eski davranış sürer.
export interface MerkezSeridi { wc: string; wcYaz: (v: string) => void }

export const MerkezSeridiBaglami = createContext<MerkezSeridi | null>(null);

export function useMerkezSeridi(): MerkezSeridi | null {
  return useContext(MerkezSeridiBaglami);
}
