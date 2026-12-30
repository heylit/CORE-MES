// 5504: miktarı yazılı kaydın yalnız eksiği kadar katılan dönüş ve kayıt kilitte beklerken doğan lot.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { uygunsuzlukLotuKilidi } from './sorgular.ts';
import { BIRAK, soyOrtami, type SoyIsi } from './uygunsuzluk-soy-ortak.test.ts';

describe('5504 kısmi katılma ve kilit sırası (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = soyOrtami('stok_uyg_soy_kismi');
  const { ac, ayir, kapandi, kaydet, kur, toplam, ver } = t;
  const sartli = async (x: SoyIsi): Promise<number> => (await t.o().vt.tek<{ m: number }>("SELECT coalesce(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'sartli'", [x.hm]))!.m;
  // 40'ın 38'i kırmızı, 2'si kararını bekler; kayıt 39 ister.
  const eksikli = async (ad: string) => {
    const x = await kur(true, { sayilan: 14 }), k = await ayir(x.a.id, 2), g = { lot: x.lt.no, miktar: 39 }, c = await ac(ad, g);
    assert.deepEqual(await toplam(x), [0, 2, 38]);
    return { x, k, g, c };
  };
  test('kabul edilen 2 parçanın 1\'i kayda katılır; kalan serbesttir, kişi onu sonraki istasyona göndermesi gerektiğini görür', async () => {
    const { x, k, g, c } = await eksikli('kismi');
    const { uyari } = await t.olur(t.istek<{ uyari: string }>('yonetici', 'POST', `/kalite-merkezi/hatali/${String(k.kayit)}/karar`, { karar: 'kabul', ncrKimlik: `h-${String(k.kayit)}`, ciddiyet: 'Minör', not: 'ORN' }));
    assert.deepEqual(await toplam(x), [1, 0, 39]);
    assert.match(uyari, /kararı verilen 1 adet \S+ uygunsuzluğuna katıldı.*Kalan 1 adet serbest girdi; kaydın miktarı doldu.*sonraki istasyona elle gönderin/s);
    await kapandi('kismi', g, c.surum, BIRAK);
    assert.deepEqual(await toplam(x), [40, 0, 0]);
  });
  test('şartlı kabul edilen 2 parçanın 1\'i katılınca kapanışta ikisi de şartlıdır', async () => {
    const { x, k, g, c } = await eksikli('kismi-s');
    await t.hataliKarari(k, 'sartli_kabul');
    assert.deepEqual([await toplam(x), await sartli(x)], [[0, 0, 39], 1]);
    await kapandi('kismi-s', g, c.surum, BIRAK);
    assert.deepEqual([await toplam(x), await sartli(x)], [[38, 0, 0], 2]);
  });
  test('kayıt lotun kilidinde beklerken aynı lottan başka işe verilen parça da ayrılır', async () => {
    const x = await kur(true, { b: 0 });
    let kayit: ReturnType<typeof kaydet> | undefined;
    await t.o().sahip.tx(async (db) => {
      await uygunsuzlukLotuKilidi(db, [x.lt.parti]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      kayit = kaydet('kilit', { lot: x.lt.no });
      kayit.catch(() => undefined);
      await kilitteBekleyenler(t.o().sahip, pid, 1);
      await ver(x.b, x.lt.parti, 7);
    });
    assert.equal((await kayit!).durum, 200);
    assert.deepEqual(await toplam(x), [0, 0, 40]);
  });
  test('defter ve parça geçişi tutar', () => t.tutarli(false));
});
