import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5628: bölünmüş işte bir parti saymadığı parçayı onayla fasona gönderir; aynı lotsuz satırda duran, öteki partinin saydığı parça yine bulunur
// ve gider. Veriler uydurmadır.
type Adim = readonly [0 | 1 | 2, 'say' | 'git' | 'don', number];
for (const lotlu of [false, true]) describe(`kardeşi saymadan göndermiş partinin gidişi (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 280_000 }, () => {
  const t = fasonOrtami(`stok_kardes_fazlasi_${lotlu ? 'acik' : 'kapali'}`, { lotlu });
  const stok = async (x: FasonIsi): Promise<string[]> => (await t.o().sahip.sorgu<{ s: string }>(
    `SELECT k.tur || ' ' || COALESCE((SELECT split_part(s.kaynak_adim, '-o', 2) FROM recete_rota_statu s WHERE s.id = b.statu_id), 'ham') || ' ' || sum(b.miktar)::float8 AS s
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 GROUP BY k.tur, b.statu_id HAVING sum(b.miktar) <> 0 ORDER BY 1`, [x.k.ham])).map((r) => r.s);
  // Her partinin ilk parçası sayılmıştır. Gidiş taşınamayan adet bırakmaz, dönüş yazılır.
  const kos = async (adimlar: readonly Adim[], elle = '0', adetler: readonly number[] = [5, 4]) => {
    const x = await t.isKur();
    if (elle !== '0') await t.verildi(x.k, elle);
    const emirler = await t.dagit(x.k.id, [...adetler]), isler: FasonIsi[] = [];
    for (const id of emirler) { isler.push({ ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, 20) }); await t.basla(id); }
    const yap = async ([i, ne, n]: Adim): Promise<void> => {
      if (ne === 'say') await t.sayimYaz(emirler[i]!, n);
      else if (ne === 'git') assert.equal(await t.gidis(isler[i]!, n, { engelOnayi: true }), 0, `${String(i)} partisinin ${String(n)} parçası taşınır`);
      else await t.donusYazildi(isler[i]!, n);
    };
    for (const a of adimlar) await yap(a);
    return { x, yap, isler };
  };
  test('kardeş dördünü saymadan gönderir; sayımı bitmiş partinin beşi de gider, eksi kardeşindir ve sayımıyla kapanır', async () => {
    const g = await kos([[1, 'git', 4], [0, 'say', 4], [0, 'git', 5]]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -15', 'istasyon ham 15', 'yolda 10 45']);
    for (const a of [[0, 'don', 5], [1, 'say', 3], [1, 'don', 4]] as const) await g.yap(a);
    assert.deepEqual(await stok(g.x), ['kabul 20 45']);
  });
  test('ikisi de eksik sayılmışken kısım kısım gider, sonra sayılır: hiçbir adet taşınamaz kalmaz', async () => {
    const g = await kos([[1, 'git', 3], [1, 'git', 1], [0, 'git', 2], [1, 'say', 1], [0, 'say', 3], [0, 'git', 3], [0, 'don', 5]]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -15', 'istasyon ham 15', 'kabul 20 25', 'yolda 10 20']);
    for (const a of [[1, 'say', 2], [0, 'say', 1], [1, 'don', 4]] as const) await g.yap(a);
    assert.deepEqual(await stok(g.x), ['kabul 20 45']);
  });
  test('kardeşin fazlası sayımıyla kapandıktan sonra parti yalnız kendi parçasını alır', async () => {
    const g = await kos([[1, 'git', 2], [1, 'say', 3], [0, 'say', 4], [0, 'git', 5]]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 10', 'yolda 10 35']);
    await g.yap([1, 'git', 2]);
    assert.deepEqual(await stok(g.x), ['yolda 10 45']);
  });
  test('elle verilen 45 kg: aynı dizi', async () => {
    const g = await kos([[1, 'git', 4], [0, 'say', 4], [0, 'git', 5], [0, 'don', 5], [1, 'say', 3], [1, 'don', 4]], '45');
    assert.deepEqual([await stok(g.x), await t.elleKalan(g.x)], [['kabul 20 45'], 0]);
  });
  test('üç parti: ikisi saymadan gönderir; birinin sayımı ötekinin eksisini kapatmaz, üçüncü sayılmış parçasını gönderir', async () => {
    const g = await kos([[1, 'git', 3], [2, 'git', 3], [1, 'say', 2], [0, 'say', 2], [0, 'git', 3]], '0', [3, 3, 3]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -10', 'istasyon ham 10', 'yolda 10 45']);
    for (const a of [[0, 'don', 3], [2, 'say', 2], [2, 'don', 3], [1, 'don', 3]] as const) await g.yap(a);
    assert.deepEqual(await stok(g.x), ['kabul 20 45']);
  });
  test('sayımı bitmiş iki parti aynı anda gönderir: kardeşin eksisi ikisinden de alınmaz, parça iki kez gitmez', async () => {
    const g = await kos([[2, 'git', 3], [0, 'say', 2], [1, 'say', 2]], '0', [3, 3, 3]);
    assert.deepEqual(await Promise.all([t.gidis(g.isler[0]!, 3), t.gidis(g.isler[1]!, 3)]), [0, 0]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -10', 'istasyon ham 10', 'yolda 10 45']);
  });
  test('eksik sayılmış iki parti onayla gönderir: ikisi de yalnız kendi parçasını alır, üçüncünün sayılmış parçası ona kalır', async () => {
    const g = await kos([[1, 'git', 3], [2, 'say', 2], [0, 'git', 3], [2, 'git', 3]], '0', [3, 3, 3]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -20', 'istasyon ham 20', 'yolda 10 45']);
    for (const a of [[2, 'don', 3], [0, 'say', 2], [1, 'say', 2], [0, 'don', 3], [1, 'don', 3]] as const) await g.yap(a);
    assert.deepEqual(await stok(g.x), ['kabul 20 45']);
  });
});
