import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { canliPlanIhtiyaclari } from '../plan/disari.ts';
import { artanOrtami } from './artan-ortak.test.ts';
import { ihtiyacaVerilen } from './disari.ts';
import * as sorgular from './sorgular.ts';
import { hareketYaz } from './sorgular.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { numuneTeslimi } from './servis/dis-akis.ts';
import { isMalzemeleri, statuTasi } from './servis/uretim.ts';

// 4985: artan parçaya dokunan öteki yollar ve onaydan sonraki okumalar.
describe('stok: artan parçanın öteki yolları (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, almadanSay, artanlar, artanli, ayrilan, bakiye, denge, durumYaz, ekle, fasonFirma, geriAl, isEmriNo, istek, istasyon, kisi, kisiler, kismiFason, liste, lotAc, isAc, o, olur, paylar, reddedildi, say, statu, tx, ver } = artanOrtami('artanyollar');
  // A'nın artanı eski lotta, açık B'nin kendi 3 parçası yeni lotta; ikisi de tornadadır. A'nın lotunda hammadde kalmaz.
  const ayriLotlu = async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 3), await lotAc(ist.konum, 30)];
    const [a, b] = [await isAc(3, ist, l1), await isAc(3, ist, l2)];
    await durumYaz(a.id, 'bitti');
    return { a, b, ist, l1, l2 };
  };
  // Emrin çizim revizyonu çizim belgesiyle gelir (kısıt).
  const cizim = async (e: number, kod: string): Promise<void> => {
    const kisi = kisiler.get('yonetici');
    const belge = await ekle("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [kisi]);
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, kisi]);
    const rev = await ekle("INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, yukleyen_id) VALUES ($1, 1, $2, 'pdf', $3) RETURNING id", [belge, ozet, kisi]);
    await o().sahip.sorgu('UPDATE uretim_emri SET parca_revizyon_kodu = $2, parca_cizim_belge_id = $3, parca_cizim_revizyon_id = $4 WHERE id = $1', [e, kod, belge, rev]);
  };
  test('numune: B kendi parçasını gönderir, artana dokunmaz', async () => {
    const { a, b, ist, l1, l2 } = await ayriLotlu();
    const isEmriId = await isEmriNo(b.id, 10);
    const n = await tx((db) => numuneTeslimi(db, { uretimEmriId: b.id, isEmriId, istasyonId: ist.id, kisiId: kisiler.get('operator')!, adet: 1, kaynakKimligi: randomUUID(), hedefIstasyonId: yer.freze.id }));
    assert.ok('teslim' in n, JSON.stringify(n));
    const t = await o().vt.tek<{ p: number }>('SELECT parti_id AS p FROM stok_teslim WHERE id = $1', [n.teslim.id]);
    assert.deepEqual([t!.p, await artanlar()], [l2, [[a.id, ist.konum, l1, 3]]]);
  });
  test('numune: B parçası yokken artan numune olmaz', async () => {
    const { a, b, ist, l1 } = await artanli();
    const isEmriId = await isEmriNo(b.id, 10);
    const n = await tx((db) => numuneTeslimi(db, { uretimEmriId: b.id, isEmriId, istasyonId: ist.id, kisiId: kisiler.get('operator')!, adet: 1, kaynakKimligi: randomUUID(), hedefIstasyonId: yer.freze.id }));
    assert.deepEqual([Object.keys(n), await artanlar()], [['atlandi'], [[a.id, ist.konum, l1, 3]]]);
  });
  test('5077 numune: artanın yanındaki açık işin parçası üçüncü işin numunesi olmaz', async () => {
    const { a, b, ist, l1, l2 } = await artanli({ uretilen: 3 });
    const c = await isAc(3, ist, l2, []);
    const numune = async (e: number) => {
      const isEmriId = await isEmriNo(e, 10);
      return Object.keys(await tx((db) => numuneTeslimi(db, { uretimEmriId: e, isEmriId, istasyonId: ist.id, kisiId: kisiler.get('operator')!, adet: 1, kaynakKimligi: randomUUID(), hedefIstasyonId: yer.freze.id })));
    };
    assert.deepEqual([await numune(c.id), await numune(b.id), await artanlar()], [['atlandi'], ['teslim'], [[a.id, ist.konum, l1, 3]]]);
  });
  test('K27 fason: B kendi parçasını gönderir, yetmeyeni artandan almaz', async () => {
    const { a, b, ist, l1, l2 } = await ayriLotlu();
    const gonder = async (adet: number) => {
      const kol = await kismiFason(b.id, adet, await fasonFirma(), false);
      return (await olur(istek<{ tasinamayan: number | null }>('yonetici', 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(await isEmriNo(kol, 20))}/fason-gidis`, { adet }))).tasinamayan;
    };
    // B'nin tornadaki parçasından ikisi başka yere gider; fasona gidecek ikinin biri yoktur.
    await tx((db) => statuTasi(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, partiId: l2, kaynakKonumId: ist.konum, hedefKonumId: ist.konum, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(30)!, miktar: 2000n, aciklama: 'ORN', uretimEmriId: b.id }));
    const t = await gonder(2);
    assert.deepEqual([t, await artanlar(), await bakiye(ist.konum, l1), await bakiye(ist.konum, l2)], [1, [[a.id, ist.konum, l1, 3]], 3, 0]);
    await denge();
  });
  test('üst kayıt açık görünse de kolları kapalıysa kolun parçası artandır', async () => {
    const { a, b, ist, l1 } = await artanli();
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1', [b.id]);
      await db.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [a.id, b.id]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    assert.deepEqual(await artanlar(), [[a.id, ist.konum, l1, 3]]);
  });
  test('K30: Malzeme İhtiyacı artanı B\'nin brütünden düşer; hurda alanındaki düşmez', async () => {
    const { a, b, ist, l1 } = await artanli({ b: 5 });
    for (const e of [a, b]) await cizim(e.id, 'ORN-A');
    const satir = async () => {
      const x = (await olur(istek<MrpIhtiyaciCevabi>('yonetici', 'GET', '/plan/mrp-ihtiyaci'))).satirlar.find((y) => y.malzeme.id === yer.hm)!;
      return x.hazirLotlar.map((h) => [h.emirId, h.opNo, h.adet, h.dusulen, h.neden]);
    };
    assert.deepEqual(await satir(), [[b.id, 10, 3, 3, null]], String(a.id));
    const hurda = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'HRD-ORN2', 'hurda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    await tx((db) => statuTasi(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, partiId: l1, kaynakKonumId: ist.konum, hedefKonumId: hurda, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(10)!, miktar: 1000n, aciklama: 'ORN' }));
    assert.deepEqual(await satir(), [[b.id, 10, 2, 2, null]]);
  });
  // 5151 A6: X onayın verildiği iş, Y ihtiyaçta parçanın sayıldığı (erken teslimli) iş. İşler 5 adet, parça 3 adet.
  for (const lotlu of [true, false]) test(`5151 A6: onay bekleyen ${lotlu ? 'satın alma lotundaki' : 'lotsuz'} artan ön talepten düşer; onay kendi işinde sayıyı değiştirmez`, async () => {
    const { a, b, ist, l1 } = lotlu ? await artanli({ b: 5 }) : { ...await lotsuzArtan(5), l1: null };
    const y = await isAc(5, ist, await lotAc(ist.konum, 1), []);
    for (const e of [a, b, y]) await cizim(e.id, lotlu ? 'ORN-A6L' : 'ORN-A6'); // öteki denemenin işi bu parçaya aday olmasın
    const adet = async (e: number) => (await o().vt.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [e]))!.adet;
    const teslim = (e: number, gun: string) => o().sahip.sorgu('UPDATE uretim_emri SET teslim = $2 WHERE id = $1', [e, gun]);
    const canlida = async (...emirler: number[]) => {
      await o().sahip.sorgu('DELETE FROM plan_yerlesimi');
      await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id)
        SELECT i.id, i.makine_id, now(), now() + interval '1 hour', $2 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = ANY($1) AND i.makine_id IS NOT NULL`, [emirler, kisiler.get('yonetici')]);
    };
    const hazir = async () => (await tx((db) => canliPlanIhtiyaclari(db))).find((x) => x.malzemeNo === yer.hm);
    // Rafta ve işlerde verilmiş malzeme yok: ihtiyaç yalnız adetten ve hazır parçadan gelir.
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [yer.hm]);
    const verilen = async (e: number) => (await tx((db) => ihtiyacaVerilen(db, [e]))).reduce((t, x) => t + Number(x.miktar), 0);
    const tam = async (e: number) => await adet(e) - await verilen(e);
    const miktar = async () => (await hazir())?.miktar ?? 0;
    const onayla = () => olur(ver(a.id, b.id, 3, { konum: lotlu ? ist.konum : yer.freze.konum, parti: l1 }));

    await teslim(b.id, '2027-01-10');
    await teslim(y.id, '2027-02-10');
    await canlida(b.id);
    const bTam = await tam(b.id);
    assert.deepEqual([await miktar(), (await hazir())?.hazirParca], [bTam - 3, 3], '(a) X = Y, canlıda');
    // Parça erken teslimli Y'ye sayılır; X canlıdayken tam ister, Y canlıdayken Y düşer.
    await teslim(y.id, '2026-12-30');
    const yTam = await tam(y.id);
    assert.equal(await miktar(), bTam, '(b) Y canlıda değil');
    await canlida(y.id);
    assert.equal(await miktar(), yTam - 3, '(c) X canlıda değil');
    await onayla();
    assert.equal(await miktar(), yTam, '(c) parça X\'e verildi, Y yeniden ister');
    await canlida(b.id);
    assert.deepEqual([await miktar(), (await hazir())?.hazirParca], [bTam - 3, undefined], '(a, b) onaydan sonra X\'ten bir kez düşer');
  });
  test('K7 operasyon: beklemeyen işe verilmez', async () => {
    const { a, b, ist, l1 } = await artanli();
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET op_no = 11 WHERE uretim_emri_id = $1 AND op_no = 10', [b.id]);
    await reddedildi(ver(a.id, b.id, 1, { konum: ist.konum, parti: l1 }), 409, /bu operasyondan çıkan parçayı beklemiyor/u);
    assert.deepEqual([await artanlar(), await ayrilan(b.id)], [[[a.id, ist.konum, l1, 3]], 0]);
  });
  test('K7 çizim: revizyonu farklı işe verilmez, eşitse verilir', async () => {
    const { a, b, ist, l1 } = await artanli();
    const y = { konum: ist.konum, parti: l1 };
    await cizim(a.id, 'ORN-A');
    for (const kod of [null, 'ORN-B']) {
      if (kod !== null) await cizim(b.id, kod);
      await reddedildi(ver(a.id, b.id, 1, y), 409, /Çizim revizyonu farklı/u);
    }
    await cizim(b.id, 'ORN-A');
    await olur(ver(a.id, b.id, 1, y));
  });
  test('K17: hurda alanındaki artan nedeniyle görünür, sunucu vermez', async () => {
    const { a, b, ist, l1 } = await artanli();
    const hurda = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'HRD-ORN', 'hurda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    await tx((db) => statuTasi(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, partiId: l1, kaynakKonumId: ist.konum, hedefKonumId: hurda, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(10)!, miktar: 3000n, aciklama: 'ORN' }));
    assert.deepEqual((await liste()).satirlar.filter((x) => x.malzemeId === yer.hm).map((x) => [x.konumId, x.engel]), [[hurda, 'Parça hurda alanında.']]);
    await reddedildi(ver(a.id, b.id, 1, { konum: hurda, parti: l1 }), 409, /hurda alanında/u);
  });
  test('geri alma geri alınmaz, parça kendi işine verilmez', async () => {
    const { a, b, ist, l1 } = await artanli();
    const y = { konum: ist.konum, parti: l1 };
    await reddedildi(ver(a.id, a.id, 1, y), 400, /zaten bu işin/u);
    const id = (await olur(ver(a.id, b.id, 1, y))).devirId!;
    await olur(geriAl(id));
    const geri = await ekle('SELECT id FROM stok_artan_devri WHERE geri_alinan_id = $1', [id]);
    await reddedildi(geriAl(geri), 409, /Geri alma geri alınmaz/u);
    assert.deepEqual(await artanlar(), [[a.id, ist.konum, l1, 3]]);
  });
  test('kapanış sırası: önce biten önce', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 9);
    const [a, c] = [await isAc(3, ist, l), await isAc(3, ist, l)];
    await durumYaz(c.id, 'iptal');
    await durumYaz(a.id, 'bitti');
    assert.deepEqual((await artanlar()).map((x) => x[0]), [c.id, a.id]);
    assert.deepEqual((await paylar(l, ist.konum)).map((x) => x[0]), [c.id, a.id]);
  });
  // Lotsuz hammaddeden işlenip frezeye varmış, bitmiş A'nın 3 parçası; B açıktır.
  const lotsuzArtan = async (bAdedi = 3) => {
    const ist = await istasyon('talasli');
    await tx(async (db) => {
      await hareketYaz(db, hareket({ malzemeId: yer.hm, partiId: null, miktar: '3', kisiId: kisiler.get('yonetici')!, tur: 'giris', girisKaynagi: 'mal_kabul', hedefKonumId: ist.konum }));
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId: ist.konum, partiId: null, statuId: null, fark: 3000n, ilkGiris: null });
    });
    const a = await isAc(3, ist, null as never);
    const b = await isAc(bAdedi, ist, await lotAc(ist.konum, 40), []);
    await tx((db) => statuTasi(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, partiId: null, kaynakKonumId: ist.konum, hedefKonumId: yer.freze.konum, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(10)!, miktar: 3000n, aciklama: 'ORN' }));
    await durumYaz(a.id, 'bitti');
    return { a, b, ist };
  };
  test('K8: lotsuz artan listelenir, verilir; sonra sayım eksi yazmaz', async () => {
    const { a, b } = await lotsuzArtan();
    assert.deepEqual(await artanlar(), [[a.id, yer.freze.konum, null, 3]]);
    await olur(ver(a.id, b.id, 3, { konum: yer.freze.konum, parti: null }));
    await almadanSay(b, 3);
    assert.deepEqual([await artanlar(), await bakiye(yer.freze.konum, null), await ayrilan(b.id)], [[], 0, 0]);
    await denge();
  });
  test('5049: iş yazılmadan hâl değiştiren artan, eski operasyonda stok kalmasa da sahibini korur', async () => {
    const { a, ist, l1 } = await artanli();
    await tx((db) => statuTasi(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, partiId: l1, kaynakKonumId: ist.konum, hedefKonumId: ist.konum, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(30)!, miktar: 3000n, aciklama: 'ORN' }));
    assert.deepEqual([await artanlar(), await artanlar(30)], [[], [[a.id, ist.konum, l1, 3]]]);
  });
  test('5049: stokta parçası kalmayan operasyonun geçmişi okunmaz', async () => {
    const { a, ist, l1 } = await artanli();
    await tx((db) => statuTasi(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, partiId: l1, kaynakKonumId: ist.konum, hedefKonumId: ist.konum, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(30)!, miktar: 3000n, aciklama: 'ORN', uretimEmriId: a.id }));
    const okunan = await sorgular.artanHareketleri(o().vt, [yer.hm]);
    assert.deepEqual(okunan.map((h) => [h.uretimEmriId, h.kaynak, h.hedef?.statuId]), [[a.id, null, statu.get(30)]]);
    assert.deepEqual(await artanlar(30), [[a.id, ist.konum, l1, 3]]);
  });
  test('5049: terminal listesi malzemenin geçmişini bir istekte bir kez okur', async () => {
    const { b } = await lotsuzArtan();
    await almadanSay(b, 3);
    let okuma = 0;
    await tx(async (db) => {
      const sayan = new Proxy(db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (String(x[0]).includes('WITH RECURSIVE canli(')) okuma += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      await isMalzemeleri(sayan, await kisi('operator'), yer.freze.id);
    });
    assert.equal(okuma, 1);
  });
  test('K1, K8: onaysız sayım lotsuz artanı harcamaz; sonradan verilebilir', async () => {
    const { a, b } = await lotsuzArtan();
    await almadanSay(b, 3);
    // Artan, B'nin eksisiyle aynı satırdadır; bakiye sıfır görünse de onay bekler.
    assert.deepEqual(await artanlar(), [[a.id, yer.freze.konum, null, 3]]);
    const c = await olur(ver(a.id, b.id, 3, { konum: yer.freze.konum, parti: null }));
    assert.deepEqual([c.eksiKalan, await artanlar(), await bakiye(yer.freze.konum, null), await ayrilan(b.id)], [false, [], 0, 0]);
    await denge();
  });
  test('K20, K8: terminal, eksinin gizlediği artanı da söyler ve onayını ister', async () => {
    const { a, b } = await lotsuzArtan();
    await almadanSay(b, 3);
    const yolu = `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(yer.freze.id)}`;
    const artani = async () => (await olur(istek<IsMalzemeleriCevabi>('operator', 'GET', yolu))).isler.find((x) => x.uretimEmriId === b.id && x.opNo === 20)?.malzemeler.find((m) => m.tasinan)?.artan;
    assert.deepEqual(await artani(), { miktar: '3', statuId: statu.get(10), bildirildi: null });
    await olur(istek('operator', 'POST', '/stok/artan-parcalar/onay-iste', { istasyonId: yer.freze.id, uretimEmriId: b.id, opNo: 20, malzemeId: yer.hm }));
    assert.notEqual((await artani())!.bildirildi, null);
    await olur(ver(a.id, b.id, 3, { konum: yer.freze.konum, parti: null }));
    assert.equal(await artani(), undefined);
  });
  test('K2, K8: durdurulan sayımın nedeni, bir kısmı gizlenen artanı bütün söyler', async () => {
    const { a, b } = await lotsuzArtan();
    await almadanSay(b, 1);
    const ayar = (deger: string) => o().sahip.sorgu("UPDATE ayar SET deger = $1::jsonb WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'", [JSON.stringify(deger)]);
    await ayar('durdur');
    try {
      await assert.rejects(say(b.id, 2), /Burada bitmiş işten artan 3 parça var/u);
    } finally { await ayar('gec'); }
    assert.deepEqual([await artanlar(), await bakiye(yer.freze.konum, null)], [[[a.id, yer.freze.konum, null, 3]], 2]);
  });
  test('K5, K8: gizlenen artanın bir kısmı verilir; fazlası verilmez, kalanı listede durur', async () => {
    const { a, b } = await lotsuzArtan();
    const y = { konum: yer.freze.konum, parti: null };
    await almadanSay(b, 3);
    await reddedildi(ver(a.id, b.id, 4, y), 409, /artan 3; daha fazlası verilemez/u);
    const c = await olur(ver(a.id, b.id, 2, y));
    assert.deepEqual([c.eksiKalan, await artanlar(), await bakiye(yer.freze.konum, null)], [true, [[a.id, yer.freze.konum, null, 1]], 0]);
    await reddedildi(geriAl(c.devirId!), 409, /bu parçayı kullandı/u);
    await denge();
  });
  test('K8, K18: gizlenen artan başka işe verilir ve geri alınır; öteki işin eksisi yerinde kalır', async () => {
    const { a, b, ist } = await lotsuzArtan();
    const c = await isAc(3, ist, await lotAc(ist.konum, 40), []);
    const y = { konum: yer.freze.konum, parti: null };
    await almadanSay(b, 3);
    const { devirId, eksiKalan } = await olur(ver(a.id, c.id, 3, y));
    assert.deepEqual([eksiKalan, await artanlar(), await ayrilan(c.id)], [false, [], 3]);
    await reddedildi(ver(a.id, b.id, 1, y), 409, /artan parça kalmamış/u);
    await olur(geriAl(devirId!));
    assert.deepEqual([await artanlar(), await ayrilan(c.id), await bakiye(yer.freze.konum, null)], [[[a.id, yer.freze.konum, null, 3]], 0, 0]);
    assert.equal((await olur(ver(a.id, b.id, 3, y))).eksiKalan, false);
    await denge();
  });
  test('K6, K24: gizlenen artan aynı anda iki işe verilemez', async () => {
    const { a, b, ist } = await lotsuzArtan();
    const c = await isAc(3, ist, await lotAc(ist.konum, 40), []);
    await almadanSay(b, 3);
    const l = await Promise.all([b.id, c.id].map((e) => ver(a.id, e, 3, { konum: yer.freze.konum, parti: null })));
    assert.deepEqual(l.map((x) => x.durum).sort(), [200, 409], JSON.stringify(l.map((x) => x.govde)));
    assert.deepEqual(await artanlar(), []);
    await denge();
  });
  test('K34: gizlenen artan önceden başka açık işe ayrılmışsa listelenmez', async () => {
    const { b, ist } = await lotsuzArtan();
    const c = await isAc(3, ist, await lotAc(ist.konum, 40), []);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, statu_id, miktar) VALUES ($1, $2, $3, 2)', [yer.hm, c.id, statu.get(10)]);
    await almadanSay(b, 3);
    assert.deepEqual((await artanlar()).map((x) => x[3]), [1]);
  });
  test('K30: eksinin gizlediği artan ihtiyaçtan ikinci kez düşmez ve "Emre ayır" ile ayrılmaz', async () => {
    const { a, b, ist } = await lotsuzArtan();
    const c = await isAc(3, ist, await lotAc(ist.konum, 40), []);
    for (const e of [a, b, c]) await cizim(e.id, 'ORN-K30');
    const hazir = async () => (await olur(istek<MrpIhtiyaciCevabi>('yonetici', 'GET', '/plan/mrp-ihtiyaci'))).satirlar.filter((y) => y.malzeme.id === yer.hm).flatMap((x) => x.hazirLotlar).reduce((t, h) => t + (h.dusulen ?? 0), 0);
    assert.equal(await hazir(), 3);
    await almadanSay(b, 3);
    assert.deepEqual([await hazir(), (await artanlar()).map((x) => x[3])], [0, [3]]);
    const r = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/rezerve-et', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: c.id, miktar: '1' });
    assert.notEqual(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(await ayrilan(c.id), 0);
  });
  test('onaydan sonra işin payını okuyan her sorgu parçayı yeni işte görür', async () => {
    const { a, b, ist, l1 } = await artanli();
    const s = statu.get(10)!;
    const oku = async () => {
      const db = o().vt;
      const topla = (l: { miktar: string }[]): number => l.reduce((t, x) => t + Number(x.miktar), 0);
      const parti = await sorgular.konumdakiPartiHareketleri(db, { malzemeId: yer.hm, konumId: ist.konum, statuId: s, partiler: [l1] });
      const pay = await sorgular.statudekiEmirPaylari(db, { malzemeId: yer.hm, konumId: ist.konum, statuId: s });
      return Promise.all([a.id, b.id].map(async (e) => [
        topla(await sorgular.emrinKabuldekiNeti(db, yer.hm, [e], { statuId: s, konumId: ist.konum })), topla((await sorgular.emirlerinParcaYerleri(db, [e])).filter((x) => x.konumId === ist.konum && x.statuId === s)),
        topla(parti.filter((x) => x.uretimEmriId === e)), topla(pay.filter((x) => x.uretimEmriId === e)),
      ]));
    };
    assert.deepEqual(await oku(), [[3, 3, 3, 3], [0, 0, 0, 0]]);
    await olur(ver(a.id, b.id, 2, { konum: ist.konum, parti: l1 }));
    assert.deepEqual(await oku(), [[1, 1, 1, 1], [2, 2, 2, 2]]);
  });
  test('onaydan sonra lotsuz parça da yeni işin ürünüdür', async () => {
    const { a, b } = await lotsuzArtan();
    const oku = () => Promise.all([a.id, b.id].map(async (e) => (await sorgular.birimlerinLotsuzUrunleri(o().vt, { birimler: [{ id: e, uyeler: [e] }], malzemeId: yer.hm, haricStatuId: null, onceKonumId: yer.freze.konum, aile: [e] }))
      .filter((x) => x.konumId === yer.freze.konum).map((x) => Number(x.emrinki))));
    await olur(ver(a.id, b.id, 2, { konum: yer.freze.konum, parti: null }));
    assert.deepEqual((await oku())[1], [2]);
  });
});
