import { isTanimi } from '#cekirdek/zamanlayici.ts';
import { haftalikRaporuBildir } from './haftalik-rapor/is.ts';

// 4318: haftalık rapor bildirimi 15 dakikada bir sınanır; gönderim Pazartesi 07:00'den sonraki ilk turdadır, hafta başına bir kez.
export const isler = [
  isTanimi({ ad: 'uretim-emirleri-haftalik-rapor', aralikMs: 15 * 60_000, calis: async (db) => { await haftalikRaporuBildir(db); } }),
];
