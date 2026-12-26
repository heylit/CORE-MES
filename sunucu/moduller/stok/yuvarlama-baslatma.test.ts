import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { adimHedefleri } from './servis/uretim.ts';

// 5167: 1,6666 kg'lık parçada bölünen her iş kendi toplamını yukarı yuvarlar. O 1-2 gram, başlatmada malzeme eksiği sayılmaz; katılmış kolun
// içinde hurda olan parça da işin sonraki adımının hedefinden düşer. Bir parça gerçekten eksikse uyarı ve ret sürer.
describe('5167 yuvarlama başlatmada ve katılmış kolda (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_yuvarlama_baslatma');
  const sorgu = <T>(sql: string, p: unknown[]): Promise<T[]> => t.o().sahip.sorgu(sql, p) as Promise<T[]>;
  const istekler = async (malzeme: number): Promise<number> => (await sorgu<{ n: number }>('SELECT count(*)::int AS n FROM stok_malzeme_istegi WHERE malzeme_id = $1', [malzeme]))[0]!.n;

  // 4 parça 6,667 kg; partiler ayrı ayrı yukarı yuvarlanır (1 + 2 + 1: 1,667 + 3,334 + 1,667). İstek, istasyonda bir parçalık malzeme yoksa açılır.
  for (const kanal of ['ret', 'terminal'] as const) for (const [bol, stok, n] of [[[1, 2, 1], '6.667', 0], [[1, 1, 2], '6.667', 0], [[1, 2, 1], '6.662', 1], [[1, 1, 2], '6.662', 0], [[1, 2, 1], '5.001', 1]] as const)
    test(`${kanal}: ${bol.join(' + ')} parti, depoda ${stok} kg: ${stok === '6.667' ? 'uyarı ve istek yok' : 'gerçek eksik görünür'}`, async () => {
      t.kanalSec(kanal);
      try {
        const x = await t.kur({ birAdet: '1.6666', stok, adet: 4 });
        const p = await t.dagit(x.id, [...bol]);
        await t.say(p[0]!, bol[0]); await t.say(p[1]!, bol[1]);
        const sayim = t.say(p[2]!, bol[2]);
        if (stok === '6.667' || kanal === 'terminal') await sayim; else await assert.rejects(sayim, /eksik/);
        // Ret isteği de geri alır; terminalde sayım yazılır, istek ve uyarı kalır.
        if (kanal === 'terminal') assert.equal(await istekler(x.ham), n);
        if (stok === '6.667') { for (const [i, e] of p.entries()) await t.kalaniSay(e, bol[i]!); await t.denkMi(x); }
        else if (kanal === 'terminal') assert.ok(t.uyarilar.length > 0);
      } finally { t.kanalSec('ret'); t.uyarilar.length = 0; }
    });

  for (const k of ['hurda', 'kabul'] as const) for (const kanal of ['ret', 'terminal'] as const) test(`${kanal}: OP 10'da 1 hurda, 2 parça ayrı kolda, kolda 1 hatalı ${k}: iş kalan parçayla biter`, async () => {
    t.kanalSec(kanal);
    try {
      const x = await t.kur({ birAdet: '1.6666', stok: '6.667', adet: 4 });
      await t.say(x.id, 3, 1);
      const kol = await t.kolAyir(x.id, 2, 2);
      await t.basla(kol);
      const h = await t.hatali(kol, 1);
      await t.bitir(kol);
      await t.karar(h, k);
      const son = k === 'kabul' ? 3 : 2;
      await t.say(x.id, 1);
      await t.say(x.id, son);
      await t.denkMi(x);
    } finally { t.kanalSec('ret'); }
  });

  test('katılmış kolun hurdası yalnız katıldığı adımdan sonrasının geçmişidir', async () => {
    const x = await t.kur({ adet: 4 });
    const kol = await t.kolAyir(x.id, 2, 2, 30);
    await t.say(x.id, 4);
    await t.say(kol, 1, 1);
    const hurda = async (op: number): Promise<number> => (await t.tx((db) => adimHedefleri(db, [x.id], op))).flatMap((h) => h.hurdalar).length;
    assert.deepEqual([await hurda(20), await hurda(30)], [0, 1]);
  });
});
