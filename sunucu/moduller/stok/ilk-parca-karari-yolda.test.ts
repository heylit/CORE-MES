// 5327 ikinci dilim: ilk parça kararı yoldaki teslimin kalitesini de çevirir. Yoldaki parça gönderenin satırında durur; ölçü hem teslimin
// kalitesi hem yer ve kalite başına bakiyedir, toplam bu hatada temiz görünür.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import { kararinTeslimleri, kararsizYolda, yoldaKararsizIletisi } from './kurallar.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

describe('İlk parça kararı yoldaki parçaya', () => {
  const { alindi, basla, denge, ekle, emirAc, fasonFirma, gonder, hareketleri, isEmriNo, istek, kisi, makineEkle, o, olur, statu, tx, yeniFreze, yer } = ayrilanParcaOrtami('ilk_parca_yolda');
  const bekleyen = async (e: Emir, adet: number, refakatPartisiId?: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId }), { kararBekliyor: true }));
  };
  const karar = async (e: Emir, ne: 'onay' | 'ret'): Promise<string | undefined> => {
    const y = await kisi('yonetici');
    const { uyari } = await tx((db) => kararliSayimiSonuclandir(db, y.id, e.id, ne));
    await denge();
    return uyari;
  };
  const yerde = async (konum: number): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ k: string; m: number }>(
    'SELECT kalite_durumu AS k, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar > 0 GROUP BY 1', [yer.hm, konum, statu.get(10)])).map((r) => [r.k, r.m]));
  const kalitesi = async (teslim: { id: number }): Promise<string> => (await o().vt.sorgu<{ k: string }>('SELECT kalite_durumu AS k FROM stok_teslim WHERE id = $1', [teslim.id]))[0]!.k;
  const yola = (e: Emir, adet: number, uretimEmriId: number | null = e.id) => gonder(e, adet, { kaliteDurumu: 'karar_bekliyor', uretimEmriId });

  for (const [ne, hal] of [['onay', 'serbest'], ['ret', 'red']] as const) {
    test(`K1, K2: 8 bekleyenin 3'ü yolda, ${ne}: yerdeki 5 ve yoldaki 3 aynı kararı alır; teslim alınınca hedefte de öyledir`, async () => {
      await yeniFreze();
      const a = await emirAc(20);
      await basla(a.id);
      await bekleyen(a, 8);
      const t = await yola(a, 3);
      assert.equal(await karar(a, ne), undefined);
      assert.deepEqual([await yerde(a.ist.konum), await kalitesi(t)], [{ [hal]: 8 }, hal]);
      await alindi({ ...t, surum: t.surum + 1 }, 3);
      assert.deepEqual([await yerde(a.ist.konum), await yerde(yer.freze.konum)], [{ [hal]: 5 }, { [hal]: 3 }]);
    });
  }
  test("K3: 8'in hepsi iki teslimde yolda, ikisi de çevrilir", async () => {
    await yeniFreze();
    const a = await emirAc(20);
    await basla(a.id);
    await bekleyen(a, 8);
    const [t1, t2] = [await yola(a, 5), await yola(a, 3)];
    await karar(a, 'onay');
    assert.deepEqual([await kalitesi(t1), await kalitesi(t2), await yerde(a.ist.konum)], ['serbest', 'serbest', { serbest: 8 }]);
  });
  test("K16, K17: iki iş aynı yer ve lotta, A'nın 3'ü yolda: B'nin kararı yoldakine dokunmaz, A'nınki yoldakini de çevirir", async () => {
    await yeniFreze();
    const a = await emirAc(20);
    const b = await emirAc(20, { ist: { ...a.ist, makine: await makineEkle(a.ist.id) }, parti: a.parti });
    await basla(b.id);
    await bekleyen(b, 4);
    await basla(a.id);
    await bekleyen(a, 8);
    const t = await yola(a, 3);
    await karar(b, 'onay');
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['karar_bekliyor', { serbest: 4, karar_bekliyor: 8 }]);
    await karar(a, 'ret');
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['red', { serbest: 4, red: 8 }]);
  });
  // A 8 saydı, 3'ü A'nın adıyla yolda.
  const ucuYolda = async (g: Parameters<typeof gonder>[2] = {}): Promise<{ a: Emir; t: Awaited<ReturnType<typeof gonder>> }> => {
    await yeniFreze();
    const a = await emirAc(20);
    await basla(a.id);
    await bekleyen(a, 8);
    return { a, t: await gonder(a, 3, { kaliteDurumu: 'karar_bekliyor', ...g }) };
  };
  const kapat = (t: { id: number }, yol: 'teslim-al' | 'iptal-et' | 'reddet', govde: Record<string, unknown>) =>
    istek(yol === 'iptal-et' ? 'yonetici' : 'alan', 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, govde);

  test("K5: karardan sonra yoldan geri dönen parça kaynakta yeni kalitesiyle durur", async () => {
    const { a, t } = await ucuYolda();
    await karar(a, 'ret');
    assert.equal((await kapat(t, 'iptal-et', { surum: t.surum + 1 })).durum, 200);
    assert.deepEqual(await yerde(a.ist.konum), { red: 8 });
    await denge();
  });
  test('K6: çevrilmiş teslim eksik alınır; alınan da kalan da yeni kalitededir', async () => {
    const { a, t } = await ucuYolda();
    await karar(a, 'onay');
    await alindi({ ...t, surum: t.surum + 1 }, 2);
    assert.deepEqual([await yerde(a.ist.konum), await yerde(yer.freze.konum)], [{ serbest: 6 }, { serbest: 2 }]);
  });
  test('K7: teslimi karardan önce açmış alıcı eski kaliteyle kapatamaz', async () => {
    const { a, t } = await ucuYolda();
    await karar(a, 'ret');
    assert.equal((await kapat(t, 'teslim-al', { surum: t.surum, alinan: '3' })).durum, 409);
    assert.deepEqual([await yerde(a.ist.konum), await yerde(yer.freze.konum)], [{ red: 8 }, {}]);
  });
  test('K8: karar ile teslim alma aynı anda: hangisi önce biterse bitsin parçanın hepsi kararı alır', async () => {
    for (let i = 0; i < 6; i += 1) {
      const { a, t } = await ucuYolda();
      const y = await kisi('yonetici');
      const kararla = () => kilitlenmedeYinele(o().vt, (db) => kararliSayimiSonuclandir(db, y.id, a.id, 'ret'));
      const al = () => kapat(t, 'teslim-al', { surum: t.surum, alinan: '3' });
      const [alma] = i % 2 === 0 ? await Promise.all([al(), kararla()]) : (await Promise.all([kararla(), al()])).reverse() as [Awaited<ReturnType<typeof al>>, unknown];
      if (alma.durum === 409) await alindi({ ...t, surum: t.surum + 1 }, 3);
      else assert.equal(alma.durum, 200);
      assert.deepEqual([await yerde(a.ist.konum), await yerde(yer.freze.konum)], [{ red: 5 }, { red: 3 }], `tur ${String(i)}`);
      await denge();
    }
  });
  test('K12: depoya giden teslim de çevrilir, depoda karar bekleyen kalmaz', async () => {
    const { a, t } = await ucuYolda({ hedef: { konumId: yer.depo.konum } });
    await karar(a, 'onay');
    await alindi({ ...t, surum: t.surum + 1 }, 3);
    assert.deepEqual([await yerde(a.ist.konum), await yerde(yer.depo.konum)], [{ serbest: 5 }, { serbest: 3 }]);
  });
  test('K11, K13: yolda bekleyen yokken karar satır başına tek hareket yazar; yoldaki serbest parçaya dokunmaz', async () => {
    await yeniFreze();
    const a = await emirAc(20);
    await basla(a.id);
    await bekleyen(a, 3);
    await karar(a, 'onay');
    const t = await gonder(a, 3);
    await bekleyen(a, 5);
    const once = (await hareketleri([a.id])).length;
    await karar(a, 'ret');
    assert.equal((await hareketleri([a.id])).length - once, 1);
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['serbest', { serbest: 3, red: 5 }]);
    await alindi(t, 3);
    assert.deepEqual([await yerde(a.ist.konum), await yerde(yer.freze.konum)], [{ red: 5 }, { serbest: 3 }]);
  });
  test("K18: A'nın parçası B'nin adıyla yolda: B'nin kararı ona geçmez, A'nınki çevirir", async () => {
    await yeniFreze();
    const a = await emirAc(20);
    const b = await emirAc(20);
    await basla(a.id);
    await bekleyen(a, 8);
    const t = await yola(a, 8, b.id);
    await basla(b.id);
    await bekleyen(b, 8);
    await karar(b, 'onay');
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum), await yerde(b.ist.konum)], ['karar_bekliyor', { karar_bekliyor: 8 }, { serbest: 8 }]);
    await karar(a, 'ret');
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum), await yerde(b.ist.konum)], ['red', { red: 8 }, { serbest: 8 }]);
  });
  test('K9: iki lotlu işte bir lotun parçası yolda: tek karar her lotu kendi satırında çevirir', async () => {
    await yeniFreze();
    const a = await emirAc(20);
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '10', konumId: a.ist.konum }] }));
    const ikinci = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
    const kartAc = async (partiId: number) => (await olur(istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: a.id, partiId }))).refakat.id;
    const [k1, k2] = [await kartAc(a.parti), await kartAc(ikinci)];
    await basla(a.id);
    await bekleyen(a, 5, k1);
    await bekleyen(a, 4, k2);
    const t = await gonder(a, 3, { kaliteDurumu: 'karar_bekliyor', partiId: ikinci });
    await karar(a, 'ret');
    const lotlar = await o().vt.sorgu<{ parti: number; k: string; m: number }>(
      'SELECT parti_id::int AS parti, kalite_durumu AS k, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 ORDER BY parti_id', [yer.hm, statu.get(10)]);
    assert.deepEqual([await kalitesi(t), lotlar], ['red', [{ parti: a.parti, k: 'red', m: 5 }, { parti: ikinci, k: 'red', m: 4 }]]);
    await alindi({ ...t, surum: t.surum + 1 }, 3);
    assert.deepEqual([await yerde(a.ist.konum), await yerde(yer.freze.konum)], [{ red: 6 }, { red: 3 }]);
  });
  test('K14: SmartES yönetimindeki işte de yoldaki parça kararı alır', async () => {
    const { a, t } = await ucuYolda();
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu("UPDATE uretim_emri SET acilis_kaynagi = 'smartes', smartes_no = 'ORN-SM' WHERE id = $1", [a.id]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    await karar(a, 'ret');
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['red', { red: 8 }]);
  });
  test('T-i: karar bekleyen parça fasoncuya yola çıkarılamaz', async () => {
    await yeniFreze();
    const a = await emirAc(20);
    await basla(a.id);
    await bekleyen(a, 8);
    const firmaId = await fasonFirma();
    const konumId = await ekle('SELECT id FROM stok_konum WHERE firma_id = $1', [firmaId]);
    const c = await istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: yer.hm, miktar: '3', statuId: statu.get(10), partiId: a.parti, kaliteDurumu: 'karar_bekliyor', kaynak: { istasyonId: a.ist.id }, hedef: { konumId }, uretimEmriId: a.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.deepEqual([c.durum, await yerde(a.ist.konum)], [400, { karar_bekliyor: 8 }]);
  });
  test('T-k: parça yoldayken sayı, yerde duranın altına düşürülemez; karar yoldakini yine çevirir', async () => {
    const { a, t } = await ucuYolda();
    await bekleyen(a, -5);
    await assert.rejects(bekleyen(a, -1));
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['karar_bekliyor', { karar_bekliyor: 3 }]);
    await karar(a, 'onay');
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['serbest', { serbest: 3 }]);
  });
  test('T-e: ilk karar yoldakini onayladı, iş yeniden saydı: ikinci karar yalnız yeni sayılanı çevirir', async () => {
    const { a, t } = await ucuYolda();
    await karar(a, 'onay');
    await bekleyen(a, 4);
    await karar(a, 'ret');
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['serbest', { serbest: 8, red: 4 }]);
  });
  test('sayımın bir kısmı kartlı, bir kısmı kartsız: tek karar, iki kısma da sığmayan ama toplama sığan teslimi çevirir', async () => {
    await yeniFreze();
    const a = await emirAc(20);
    await basla(a.id);
    await bekleyen(a, 4);
    const kart = (await olur(istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: a.id, partiId: a.parti }))).refakat.id;
    await bekleyen(a, 4, kart);
    const t = await yola(a, 5);
    assert.equal(await karar(a, 'ret'), undefined);
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['red', { red: 8 }]);
  });
  test('işi yazılmamış teslimin lotunu bu iş ürettiyse karar onu da çevirir', async () => {
    await yeniFreze();
    const a = await emirAc(20);
    await basla(a.id);
    await bekleyen(a, 8);
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_parti DISABLE TRIGGER USER');
      await db.sorgu('UPDATE stok_parti SET uretim_emri_id = $2 WHERE id = $1', [a.parti, a.id]);
      await db.sorgu('ALTER TABLE stok_parti ENABLE TRIGGER USER');
    });
    const t = await yola(a, 3, null);
    assert.equal(await karar(a, 'ret'), undefined);
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['red', { red: 8 }]);
  });
  test('parçası kilo ile izlenen işte de uyarı parça sayısını söyler', async () => {
    await yeniFreze();
    const a = await emirAc(20, { birim: '0.5' });
    await basla(a.id);
    await bekleyen(a, 8);
    await yola(a, 1.5, null);
    assert.equal(await karar(a, 'ret'), yoldaKararsizIletisi('3'));
  });
  test('iki adımın parçası aynı yerde bekliyorken bir adımın kararı öteki adımın yoldaki parçasını çevirmez', async () => {
    await yeniFreze();
    const a = await emirAc(20);
    const op = await kisi('operator');
    const [bir, iki] = [await isEmriNo(a.id, 10), await isEmriNo(a.id, 20)];
    const say = (isEmriId: number, adet: number, secenek: { kararBekliyor: true } | { ilkParca: 'gerekmez' } = { kararBekliyor: true }) =>
      tx((db) => emirSayim(db, op, a.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ...secenek, isEmriId }));
    // OP 20'nin beklettiği 5 parça OP 10'un sağlam parçasından sayılır; OP 10'un bekleyen 3 parçası yanlarında durur.
    await tx((db) => emirBaslat(db, op, a.id, undefined, undefined, bir));
    await say(bir, 5, { ilkParca: 'gerekmez' });
    await alindi(await gonder(a, 5), 5);
    await tx((db) => emirBaslat(db, op, a.id, undefined, undefined, iki));
    await say(iki, 5);
    await say(bir, 3);
    await alindi(await yola(a, 3), 3);
    const t = await gonder({ ...a, ist: yer.freze }, 2, { kaliteDurumu: 'karar_bekliyor', statuId: statu.get(20)!, hedef: { istasyonId: yer.depo.id } });
    const y = await kisi('yonetici');
    await tx((db) => kararliSayimiSonuclandir(db, y.id, a.id, 'ret', bir));
    await denge();
    assert.deepEqual([await yerde(yer.freze.konum), await kalitesi(t)], [{ red: 3 }, 'karar_bekliyor']);
    await tx((db) => kararliSayimiSonuclandir(db, y.id, a.id, 'onay', iki));
    await denge();
    assert.equal(await kalitesi(t), 'serbest');
  });
  test('kararın ucu: yolda çevrilemeyen uyarıyla döner; aynı anda alma, iptal ve ret kilitlenme cevabı vermez, karar bir kez yazılır', async () => {
    const ucla = async (e: Emir) => istek<{ adet: number; uyari?: string }>('yonetici', 'POST', `/kalite-merkezi/ilk-parca/${String(e.id)}/karar`, { karar: 'ret', isEmriId: await isEmriNo(e.id, 10), gerekce: 'ORN gerekçe' });
    const adsiz = await ucuYolda({ uretimEmriId: null });
    assert.partialDeepStrictEqual((await olur(ucla(adsiz.a))), { adet: 8, uyari: yoldaKararsizIletisi('3') });
    for (const [yol, ek] of [['teslim-al', { alinan: '3' }], ['iptal-et', {}], ['reddet', { neden: 'ORN neden' }]] as const) {
      for (const once of [true, false]) {
        const { a, t } = await ucuYolda();
        const kapanis = () => kapat(t, yol, { surum: t.surum, ...ek });
        const [k, x] = once ? await Promise.all([ucla(a), kapanis()]) : (await Promise.all([kapanis(), ucla(a)])).reverse() as [Awaited<ReturnType<typeof ucla>>, Awaited<ReturnType<typeof kapat>>];
        assert.equal(k.durum, 200, yol);
        assert.ok(x.durum === 200 || (x.durum === 409 && await kalitesi(t) === 'red'), `${yol} ${String(x.durum)}`);
        const [ev, freze] = [await yerde(a.ist.konum), await yerde(yer.freze.konum)];
        assert.deepEqual([(ev['red'] ?? 0) + (freze['red'] ?? 0), ev['karar_bekliyor'], freze['karar_bekliyor']], [8, undefined, undefined], yol);
        assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1', [a.id]))!.n, 1);
        await denge();
      }
    }
  });
  test("K4, T-d: işi yazılmamış, satın alma lotundaki teslim kimsenin kararıyla çevrilmez", async () => {
    await yeniFreze();
    const a = await emirAc(20);
    await basla(a.id);
    await bekleyen(a, 8);
    const t = await yola(a, 3, null);
    assert.equal(await karar(a, 'onay'), yoldaKararsizIletisi('3'));
    assert.deepEqual([await kalitesi(t), await yerde(a.ist.konum)], ['karar_bekliyor', { serbest: 5, karar_bekliyor: 3 }]);
  });
});

describe('kararinTeslimleri', () => {
  const [A, B] = [1, 2];
  const yer = { konumId: 10, partiId: 1 };
  // Net, işin adıyla yola çıkanı düşülmüştür.
  const net = (uretimEmriId: number, n: number, yolda = 0) => ({ ...yer, uretimEmriId, net: String(n), yurutulen: String(n), yolda: String(yolda), yerinde: true });
  const satir = (miktar: number, serbest: number) => ({ ...yer, miktar: String(miktar), serbest: String(serbest) });
  const teslim = (id: number, miktar: number, sahibi: number | null) => ({ ...yer, id, miktar: String(miktar), sahibi });
  const al = (...p: Parameters<typeof kararinTeslimleri>) => kararinTeslimleri(...p).map((t) => t.id);

  test('teslim bölünmez: karara ya da işin payına sığmayan çevrilmez, sığan sonraki çevrilir', () => {
    assert.deepEqual(al([teslim(1, 5, A)], [satir(8, 3)], [net(A, 3, 5)], A, 4000n), []);
    assert.deepEqual(al([teslim(1, 5, A), teslim(2, 3, A)], [satir(8, 0)], [net(A, 0, 8)], A, 4000n), [2]);
    assert.deepEqual(al([teslim(1, 5, A), teslim(2, 3, A)], [satir(8, 0)], [net(A, 0, 8)], A, 8000n), [1, 2]);
  });
  test("işin adıyla giden ama payını aşan teslim onun değildir; parçası eksik duran iş kendi kararıyla çevirir", () => {
    // B hiç saymadan A'nın 8'ini kendi adıyla yola çıkardı.
    const durum = [[teslim(1, 8, B)], [satir(8, 0)], [net(A, 8), net(B, -8, 8)]] as const;
    assert.deepEqual(al(...durum, B, 8000n), []);
    assert.deepEqual(al(...durum, A, 8000n), [1]);
  });
  test('öteki işin kendi parçası yoldaysa kararı verilenin değildir; sahibi bilinmeyen teslime dokunulmaz', () => {
    assert.deepEqual(al([teslim(1, 4, B)], [satir(12, 8)], [net(A, 8), net(B, 0, 4)], A, 8000n), []);
    assert.deepEqual(al([teslim(1, 3, null)], [satir(8, 5)], [net(A, 8)], A, 8000n), []);
  });
  test('işin adıyla payından fazla giden kadar çevrilir: payı içinde kalan teslim öteki işin eksiğini kapatmaz', () => {
    // A'nın eksik 5'i B'nin payını aşan 2'si ile C'nin payı olmadan götürdüğü 3'tür; B'nin 5'lik teslimi ikisini birden taşımaz.
    const netler = [net(A, 8), net(B, -2, 5), net(3, -3, 3)];
    assert.deepEqual(al([teslim(1, 5, B), teslim(2, 3, 3)], [satir(11, 3)], netler, A, 8000n), [2]);
  });
  test("kararı verilen işin parçası yerinde duruyorsa öteki işin payını aşan teslimi onun değildir", () => {
    // Satırda hiçbir işe yazılmamış 3 parça vardı, B onu götürdü; A'nın 8'i yerindedir.
    assert.deepEqual(al([teslim(1, 3, B)], [satir(11, 8)], [net(A, 8), net(B, -3, 3)], A, 8000n), []);
  });
  test('uyarının adedi: yalnız işin adıyla ya da işi yazılmadan giden sayılır, kararın karşılıksız kısmını aşmaz', () => {
    const l = [teslim(1, 3, A), teslim(2, 2, null), teslim(3, 9, B)];
    assert.deepEqual([kararsizYolda(l, A, 10_000n), kararsizYolda(l, A, 4000n), kararsizYolda(l, A, 0n), kararsizYolda([l[2]!], A, 5000n)], [5000n, 4000n, 0n, 0n]);
  });
});
