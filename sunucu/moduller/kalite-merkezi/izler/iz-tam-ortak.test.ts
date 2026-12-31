import assert from 'node:assert/strict';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { izFarki } from '../kurallar.ts';

// 5364: kaydın her farklı yazılışının bir izi vardır, izi yazan kaydı yazandır. Hangi yolun yazdığına bakmaz: yolun denemesi koşar,
// sonunda bu denetler. `elleEklenen`: denemenin servisi atlayıp SQL ile açtığı kayıtlar (koleksiyon/kimlik).
export async function izleriDenetle(o: TestVeritabani, elleEklenen: readonly string[] = []): Promise<number> {
  const yazilanlar = await o.sahip.sorgu<{ koleksiyon: string; kimlik: string; govde: Record<string, unknown> | null; yazan: string }>(
    `SELECT x.koleksiyon, x.kimlik, x.govde, k.ad AS yazan
       FROM (SELECT koleksiyon, kimlik, govde, surum, yazan_id FROM kalite_merkezi_belge_gecmisi
             UNION ALL SELECT koleksiyon, kimlik, govde, surum, degistiren_id FROM kalite_merkezi_belge) x JOIN kisi k ON k.id = x.yazan_id
      WHERE x.koleksiyon <> 'iz' ORDER BY x.surum`);
  const izler = await o.sahip.sorgu<{ kayit: string; kim: string }>(
    "SELECT (govde->>'col') || '/' || (govde->>'id') AS kayit, govde->>'kim' AS kim FROM kalite_merkezi_belge WHERE koleksiyon = 'iz' AND govde->>'islem' <> 'FAI paketi oluşturma' ORDER BY surum");
  const son = new Map<string, Record<string, unknown> | null>(), beklenen = new Map<string, string[]>(), olan = new Map<string, string[]>();
  for (const y of yazilanlar) {
    const kayit = `${y.koleksiyon}/${y.kimlik}`, once = son.get(kayit) ?? null;
    son.set(kayit, y.govde);
    if (elleEklenen.includes(kayit)) continue;
    if (once === null || y.govde === null || izFarki(y.koleksiyon, once, y.govde).length > 0) beklenen.set(kayit, [...beklenen.get(kayit) ?? [], y.yazan]);
  }
  for (const i of izler) if (!elleEklenen.includes(i.kayit)) olan.set(i.kayit, [...olan.get(i.kayit) ?? [], i.kim]);
  assert.deepEqual(Object.fromEntries([...olan].sort()), Object.fromEntries([...beklenen].sort()));
  return beklenen.size;
}
