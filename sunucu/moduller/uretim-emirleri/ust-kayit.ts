import type { Db } from '#cekirdek/db.ts';
import { ustKaydinKapanisi } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4282 madde 6 (Risk p3/p4): partinin durumunu bitti ya da iptal yapan her yol sonunda çağırır. Parti partilere dağıtılmış bir ana emrin
// (üst kayıt) partisiyse ve üst kaydın bütün doğrudan partileri kapandıysa üst kayıt kapanır: biri bittiyse sağlamsız 'bitti', hepsi iptalse
// 'iptal'. Bitiş olayı verilmez (stok, sevkiyat ve kapanış partilerin bitişinden yazar; üretim iki kez sayılmaz). Üst kaydın kendisi de
// partiyse (partiden yeniden dağıtılmış) kapanış bir üste yürür. Kilit: komutlar üstü partiden önce kilitler (ustuOnceKilitle).
export async function ustKaydiKapat(db: Db, partiId: number): Promise<void> {
  const parti = await s.ustEmirBul(db, partiId);
  if (parti === null || parti.ustEmirId === null) return;
  // Üst kayıt olmayan üst kilitlenmez: komut stoğu yazmıştır, üstün sayımı ise önce üstü sonra stoğu kilitler; burada kilit beklemek karşılıklı
  // beklemeye yol açar. Üst kayıt olanı komut stoktan önce kilitlemiştir.
  if ((await s.ustEmirBul(db, parti.ustEmirId))?.ustKayit !== true) return;
  const ust = await s.ustEmirBul(db, parti.ustEmirId, true);
  if (ust === null || !ust.ustKayit || ust.durum === 'bitti' || ust.durum === 'iptal') return;
  const k = ustKaydinKapanisi(await s.ustKaydinPartileri(db, ust.id));
  if (k === null || (await s.ustKaydiKapanisYaz(db, ust.id, k)) === null) return;
  await ustKaydiKapat(db, ust.id);
}

// 4695: bitmiş partisi yeniden açılınca kapanmış üst kayıtlar aşağıdan yukarı açılır; açık (ya da üst kayıt olmayan) üstte durur.
export async function ustKaydiAc(db: Db, partiId: number): Promise<void> {
  const ustId = (await s.ustEmirBul(db, partiId))?.ustEmirId ?? null;
  if (ustId === null || (await s.ustKaydiYenidenAc(db, ustId)) === null) return;
  await ustKaydiAc(db, ustId);
}
