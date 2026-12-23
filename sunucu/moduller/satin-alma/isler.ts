import { isTanimi } from '#cekirdek/zamanlayici.ts';
import { bitenYoksaymalariKapat, hatirlatmalariYenile } from './servis.ts';

// 2432: hatırlatmalar 15 dakikada bir yenilenir; iz satin_alma_hatirlatma'dadır (açılış, kapanış) ve bildirim kaydındadır.
// 4905: ihtiyacı biten malzemenin ön talep yoksayması 5 dakikada bir kapanır, silinen karar denetim kaydına yazılır.
export const isler = [
  isTanimi({ ad: 'satin-alma-hatirlatma', aralikMs: 15 * 60_000, calis: async (db) => { await hatirlatmalariYenile(db); } }),
  isTanimi({ ad: 'satin-alma-yoksayma-bitisi', aralikMs: 5 * 60_000, txDisi: async (vt) => { await bitenYoksaymalariKapat(vt); } }),
];
