import type { KodCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { api } from '../../../../ortak/veri/api.ts';

// Formdaki lot, stokta lot okutması gibi (`LOT:`, paylasilan/kod-sozlugu.ts) çözülür.
export const lotuCoz = (lot: string): Promise<KodCozCevabi> => api.get<KodCozCevabi>(`/stok/kod-coz?kod=${encodeURIComponent(`LOT:${lot}`)}`);
