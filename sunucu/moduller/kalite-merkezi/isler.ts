import { isTanimi } from '#cekirdek/zamanlayici.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { dfSuresiDolanlariAskiyaAl } from './tedarikci-degerlendirmesi/servis.ts';

// 4513 D5: Şartlı onaylı tedarikçinin DF süresi (30 gün) geçince firma Askıda olur. Saatlik; gün tesis saatine göre, satırlar kilitli.
export const isler = [
  isTanimi({ ad: 'kalite-merkezi-td-df-suresi', aralikMs: 60 * 60_000, calis: async (db) => { await dfSuresiDolanlariAskiyaAl(db, tesisGunu(Date.now())); } }),
];
