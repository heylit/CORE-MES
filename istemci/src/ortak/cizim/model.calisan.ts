// Teknik resim çalışanı (4214 Dilim 3): eski çekirdek `window` üstüne yazar; çalışanda `window` yoktur, önce o kurulur (calisan-ortam.ts).
import './calisan-ortam.ts';
import { aktarilacaklar, modelHesapla, type HesapIstegi } from './model-hesap.ts';

export type CalisanIletisi = { id: number; tur: 'ara' } | { id: number; tur: 'sonuc'; sonuc: ReturnType<typeof modelHesapla> } | { id: number; tur: 'hata'; ileti: string };
const kapsam = globalThis as unknown as { onmessage: ((e: MessageEvent<{ id: number; g: HesapIstegi }>) => void) | null; postMessage(m: CalisanIletisi, aktar?: Transferable[]): void };

kapsam.onmessage = (e) => {
  const { id, g } = e.data;
  try {
    const sonuc = modelHesapla(g, () => kapsam.postMessage({ id, tur: 'ara' }));
    kapsam.postMessage({ id, tur: 'sonuc', sonuc }, aktarilacaklar(sonuc));
  } catch (h) {
    kapsam.postMessage({ id, tur: 'hata', ileti: h instanceof Error ? h.message : String(h) });
  }
};
