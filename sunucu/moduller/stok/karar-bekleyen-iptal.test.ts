// 5489: kararı verilmemiş hatalı parçası olan parti iptal edilemez; iptal edilseydi karar yazılamaz, ayrılan parçanın ham maddesi stokta kalırdı.
// Lot akışı kapalı; açık hâli ve kurul imzası hatali-kurul/kurul.test.ts'tedir. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import type { Kayit } from './karar-eksisi-ortak.test.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';

const KARAR = (n: number) => `Bu partinin ${String(n)} parçası kalite kararı bekliyor; önce Kalite Merkezi'nde karar verin ya da ayırmayı geri alın.`;
const BASLAMIS = 'Yalnız hiç iş emri başlamamış taslak ya da planlı emir iptal edilir.';
const ONERI = (n: number) => `Bu partinin ${String(n)} parçası için rework önerisi planlama onayını bekliyor; önce onaylansın ya da öneri geri çekilsin.`;

describe('kararı bekleyen hatalı partinin iptali (gerçek PostgreSQL)', () => {
  const t = kapaliEmirOrtami('stok_karar_bekleyen_iptal');
  const { ayir, basla, ekle, emirAc, istek, kolAyir, o, olur, say, surumu, yer, yeniFreze } = t;

  // 8 parçalık iş, OP 10'da 6 sağlam, 2 hatalı ayrıldı.
  const kur = async (adet = 2) => {
    const e = await emirAc(8);
    await basla(e.id);
    await say(e.id, 8 - adet);
    return { id: e.id, k: await ayir(e.id, adet) };
  };
  const iptal = async (emir: number) => {
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(emir)}/iptal`, { surum: await surumu(emir) });
    return [c.durum, c.govde.mesaj ?? null];
  };
  const karar = (k: { kayit: number }, ne: HataliKarari, ek: object = {}) => istek<{ oneri?: ReworkOnerisi; kalan: { kayitId: number } | null }>('yonetici', 'POST', `/kalite-merkezi/hatali/${String(k.kayit)}/karar`,
    { karar: ne, ncrKimlik: randomUUID(), ciddiyet: 'Minör', not: null, ...ek });
  const oner = async (k: Kayit): Promise<ReworkOnerisi> => (await olur(karar(k, 'rework'))).oneri!;
  const onayla = async (oneri: ReworkOnerisi) => istek('planlama_proje', 'POST', `/rework-onerileri/${String(oneri.id)}/onayla`, { surum: oneri.surum, adim: {
    ad: 'ORN rework', operasyonTipiId: await ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KE-TIP'"), kaynak: null, ayarSuresiDk: '1', birimSureDk: '1', terminGun: null, aciklama: 'ORN' } });
  const ham = async (): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [yer.hm]))!.m);
  // Emirler, kayıtlar, öneriler ve stok; iki kurulum karşılaştırılabilsin diye kimliksiz.
  const hal = async (id: number) => ({
    emirler: await o().sahip.sorgu('SELECT id = $1 AS ana, adet, durum FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1 ORDER BY id', [id]),
    kayitlar: await o().sahip.sorgu('SELECT adet, karar, iptal_zamani IS NOT NULL AS iptal FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id', [id]),
    oneriler: await o().sahip.sorgu('SELECT r.durum FROM uretim_emirleri_rework_onerisi r JOIN uretim_emirleri_hatali_kaydi h ON h.id = r.hatali_kaydi_id WHERE h.uretim_emri_id = $1 ORDER BY r.id', [id]),
    stok: await o().sahip.sorgu('SELECT statu_id AS s, kalite_durumu AS q, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1, 2 HAVING sum(miktar) <> 0 ORDER BY 1 NULLS FIRST, 2', [yer.hm]),
  });
  const emirDurumu = async (id: number) => (await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [id]))!.d;

  test('K1, K5: iptal reddedilir, hiçbir şey değişmez; ön izleme aynı engeli verir, altlarıyla iptal de reddeder', async () => {
    const { id, k } = await kur();
    const once = await hal(id);
    assert.deepEqual(await iptal(k.kol), [409, KARAR(2)]);
    const on = await olur(istek<{ engel: string | null; surum: number }>('yonetici', 'GET', `/adimli-emirler/${String(k.kol)}/iptal-onizleme`));
    assert.equal(on.engel, KARAR(2));
    const altli = await istek('yonetici', 'POST', `/adimli-emirler/${String(k.kol)}/iptal`, { surum: on.surum, altlariyla: true, altEmirIdleri: [] });
    assert.deepEqual([altli.durum, altli.govde.mesaj], [409, KARAR(2)]);
    assert.deepEqual(await hal(id), once);
    assert.equal(await ham(), 34);
  });

  for (const ne of ['hurda', 'kabul', 'rework'] as const) test(`K2 (${ne}): reddedilen iptalden sonra karar, iptal hiç denenmemiş gibi işler`, async () => {
    const sonuc = async (dene: boolean) => {
      await yeniFreze();
      const { id, k } = await kur();
      if (dene) assert.equal((await iptal(k.kol))[0], 409);
      const oneri = (await olur(karar(k, ne))).oneri;
      if (oneri !== undefined) await olur(onayla(oneri));
      return { ...(await hal(id)), ham: await ham() };
    };
    const denendi = await sonuc(true);
    assert.deepEqual({ ...denendi, stok: null }, { ...(await sonuc(false)), stok: null });
    assert.equal((denendi.kayitlar[0] as { karar: string }).karar, ne);
    if (ne === 'hurda') assert.equal(denendi.ham, 32);
  });

  test('K3: ayırma geri alınınca parti kapanır, parça işe döner', async () => {
    const { id, k } = await kur();
    assert.equal((await iptal(k.kol))[0], 409);
    await olur(istek('operator', 'POST', `/uretim-emirleri/${String(id)}/hatali-kayitlari/${String(k.kayit)}/iptal`));
    assert.deepEqual((await hal(id)).emirler, [{ ana: true, adet: 8, durum: 'basladi' }, { ana: false, adet: 2, durum: 'iptal' }]);
    assert.deepEqual(await iptal(k.kol), [409, BASLAMIS]);
  });

  test('K4a, K4c: rework önerisi beklerken metin öneriyi söyler, öneri düşmez; geri çekilince karar metni, hurda partiyi kendisi kapatır', async () => {
    const { id, k } = await kur();
    const oneri = await oner(k);
    const once = await hal(id);
    assert.deepEqual(await iptal(k.kol), [409, ONERI(2)]);
    assert.deepEqual(await hal(id), once);
    assert.deepEqual(once.oneriler, [{ durum: 'bekliyor' }]);
    await olur(istek('yonetici', 'POST', `/rework-onerileri/${String(oneri.id)}/geri-cek`, { surum: oneri.surum, neden: null }));
    assert.deepEqual(await iptal(k.kol), [409, KARAR(2)]);
    await olur(karar(k, 'hurda'));
    assert.deepEqual(await iptal(k.kol), [409, BASLAMIS]);
    assert.equal(await ham(), 32);
  });

  test('K4b: onaylanmış rework partisi bugünkü nedenle iptal edilmez', async () => {
    const { k } = await kur();
    await olur(onayla(await oner(k)));
    assert.deepEqual(await iptal(k.kol), [409, BASLAMIS]);
  });

  test('K2: kabul verilmiş partide karar bekliyor denmez, bugünkü ret kalır', async () => {
    const { k } = await kur();
    await olur(karar(k, 'kabul'));
    assert.deepEqual(await iptal(k.kol), [409, BASLAMIS]);
  });

  test('K7: bütün iş hatalı ayrıldıysa bugünkü ret', async () => {
    const e = await emirAc(8);
    await basla(e.id);
    const k = await ayir(e.id, 8);
    assert.equal(k.kol, e.id);
    assert.deepEqual(await iptal(e.id), [409, BASLAMIS]);
  });

  test('K10: partinin bir kısmına karar verildiyse metin kalanı söyler; kalanın kararından sonra ham madde bir kez düşmüştür', async () => {
    const { k } = await kur();
    const { kalan } = await olur(karar(k, 'hurda', { adet: 1, beklenenAdet: 2 }));
    assert.deepEqual(await iptal(k.kol), [409, KARAR(1)]);
    await olur(karar({ kayit: kalan!.kayitId }, 'hurda', { beklenenAdet: 1 }));
    assert.equal(await ham(), 32);
  });

  test('K9: hatalı kaydı olmayan kol ve başlamamış emir bugünkü gibi iptal edilir; başka partinin bekleyen kararı engel değildir', async () => {
    const { id } = await kur();
    const kol = await kolAyir(id, 2);
    assert.deepEqual(await iptal(kol), [200, null]);
    const bos = await emirAc(4);
    assert.deepEqual(await iptal(bos.id), [200, null]);
    assert.deepEqual([await emirDurumu(kol), await emirDurumu(bos.id)], ['iptal', 'iptal']);
  });

  // İki istek üst emrin kilidi arkasında verilen sırayla bekler; önce gelen önce girer.
  const sirayla = async <A, B>(id: number, bir: () => Promise<A>, iki: () => Promise<B>): Promise<[A, B]> => {
    let ikisi: Promise<[A, B]> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const a = bir();
      await kilitteBekleyenler(o().sahip, pid, 1);
      const b = iki();
      await kilitteBekleyenler(o().sahip, pid, 2);
      ikisi = Promise.all([a, b]);
    });
    return ikisi!;
  };
  for (const ne of ['hurda', 'öneri onayı'] as const) for (const once of ['iptal', 'karar'] as const) {
    test(`K8 (${ne}, önce ${once}): aynı anda gelen iptal reddedilir, ${ne} geçer`, async () => {
      const { id, k } = await kur();
      const oneri = ne === 'hurda' ? null : await oner(k);
      const surum = await surumu(k.kol);
      const iptalEt = () => istek('yonetici', 'POST', `/adimli-emirler/${String(k.kol)}/iptal`, { surum });
      const kararla = (): Promise<{ durum: number }> => (oneri === null ? karar(k, 'hurda') : onayla(oneri));
      const [i, c] = once === 'iptal' ? await sirayla(id, iptalEt, kararla) : (await sirayla(id, kararla, iptalEt)).reverse() as [{ durum: number }, { durum: number }];
      assert.deepEqual([i.durum, c.durum], [409, 200], JSON.stringify([i, c]));
      assert.deepEqual((await hal(id)).kayitlar, [{ adet: 2, karar: ne === 'hurda' ? 'hurda' : 'rework', iptal: false }]);
      if (ne === 'hurda') assert.equal(await ham(), 32);
    });
  }
});
