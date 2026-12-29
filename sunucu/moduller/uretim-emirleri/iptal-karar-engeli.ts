import type { Db } from '#cekirdek/db.ts';
import { kurulBekleyenler } from './hatali-kurul.ts';
import type { KararBekleyen } from './kurallar.ts';
import { bekleyenler as onerisiBekleyenler } from './rework-onerisi/sorgular.ts';
import { kararsizHatalilar } from './sorgular.ts';

// 5489: iptal edilecek emirlerin (hatalı parçayı taşıyan parti) kararsız adedi, neyi beklediğine göre. Komutta emirler kilitliyken okunur:
// karar, öneri onayı ve ayırmanın geri alınması aynı emri kilitler.
export async function kararBekleyenler(db: Db, emirIdleri: readonly number[]): Promise<Map<number, KararBekleyen>> {
  const kayitlar = await kararsizHatalilar(db, emirIdleri);
  const idler = kayitlar.map((k) => k.id);
  const [imzada, onerili] = [await kurulBekleyenler(db, idler), await onerisiBekleyenler(db, idler)];
  const sonuc = new Map<number, KararBekleyen>();
  for (const k of kayitlar) {
    const b = sonuc.get(k.hedefEmirId) ?? { karar: 0, oneri: 0, imza: 0 };
    b[imzada.has(k.id) ? 'imza' : onerili.has(k.id) ? 'oneri' : 'karar'] += k.adet;
    sonuc.set(k.hedefEmirId, b);
  }
  return sonuc;
}
