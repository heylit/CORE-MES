import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { artanOrtami, ARTAN_ILETISI } from './artan-ortak.test.ts';
import type { Db } from '#cekirdek/db.ts';
import { artanIhtiyacParcalari } from './disari.ts';
import { artanSatirlari } from './servis/artan-kapisi.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { statuTasi } from './servis/uretim.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';

// 4985: bitmiş işten artan işlenmiş parça o işin adıyla durur; başka iş onu onaysız gönderemez, alamaz, ayıramaz ve sayımda harcayamaz.
describe('stok: bitmiş işten artan parçanın kapıları (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, almadanSay, artanlar, artanli, ayrilan, bakiye, basla, denge, durumYaz, freze, gecti, isAc, istasyon, istek, kisi, kisiler, liste, lotAc, o, okut, olur, paylar, reddedildi, say, statu, tx, ver, yolla } = artanOrtami('artanparca');
  const ayir = (emir: number, miktar: number, kim: string) =>
    istek(kim, 'POST', '/stok/rezerve-et', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: emir, miktar: String(miktar) });

  // SmartES ya da tezgâhtan gelen sayım: terminal kanalında değildir.
  const makineSay = async (id: number, adet: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => emirSayim(db, op, id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' }));
  };
  // Hangi işin olduğu yazılmadan çıkan işlenmiş parça (hurda, numune).
  const issizCikis = (konumId: number, partiId: number, adet: number) => o().vt.tx(async (db) => {
    const y = { malzemeId: yer.hm, partiId };
    await bakiyeDegistir(db, { ...y, konumId, statuId: statu.get(10)!, fark: BigInt(-1000 * adet) });
    await hareketYaz(db, hareket({ ...y, miktar: String(adet), tur: 'cikis', cikisNedeni: 'fire', kisiId: kisiler.get('yonetici')!, kaynakKonumId: konumId, kaynakStatuId: statu.get(10)!, partiSecimi: 'kisi' }));
  });

  test('K27: başka iş artanı gönderemez, okutup alamaz; stok ve ayrılan değişmez', async () => {
    const { a, b, ist, l1 } = await artanli();
    await reddedildi(yolla(b.id, 1, l1, { istasyonId: ist.id }), 400, ARTAN_ILETISI);
    await reddedildi(okut(a.id, l1, ist, 1, b.id), 400, ARTAN_ILETISI);
    assert.deepEqual([await artanlar(), await ayrilan(b.id), await bakiye(ist.konum, l1)], [[[a.id, ist.konum, l1, 3]], 0, 3]);
    await denge();
  });
  test('K28: "Emre ayır" artanı ayıramaz, yetkisi olan da', async () => {
    const { a, b, ist, l1 } = await artanli();
    await reddedildi(ayir(b.id, 1, 'yonetici'), 400, /Bu operasyonda bitmiş işten artan 3 parça var; Planlama "Başka işe ver" ile verir\. Ayrılabilen: 0\./u);
    assert.deepEqual([await artanlar(), await ayrilan(b.id)], [[[a.id, ist.konum, l1, 3]], 0]);
  });
  test('K29: iş yazılmadan taşınan artan yeni yerinde de eski işindir; bir kısmı taşınınca ikisi de', async () => {
    const { a, b, ist, l1 } = await artanli();
    await alindi(await gecti(yolla(a.id, 2, l1, { istasyonId: ist.id }, { emirsiz: true })), 2);
    assert.deepEqual((await artanlar()).sort((x, y) => x[1] - y[1]), [[a.id, ist.konum, l1, 1], [a.id, freze().konum, l1, 2]].sort((x, y) => x[1]! - y[1]!));
    await reddedildi(yolla(b.id, 1, l1, { istasyonId: freze().id }, { hedef: yer.depo.id }), 400, ARTAN_ILETISI);
    await denge();
  });
  test('K1, K5: onaysız sayım artanı harcamaz; işin kendi parçası varsa önce o düşer', async () => {
    // B'nin parçası da aynı hammadde lotundan işlenir: iki işin parçası aynı satırda durur.
    const { a, b, l1, ist } = await artanli({ nerede: 'freze', uretilen: 2 });
    await alindi(await gecti(yolla(b.id, 2, l1, { istasyonId: ist.id })), 2);
    await almadanSay(b, 3);
    assert.deepEqual([await bakiye(freze().konum, l1), await bakiye(freze().konum, null), await artanlar()], [3, -1, [[a.id, freze().konum, l1, 3]]]);
    await denge();
  });
  test('5077: artanın yanında başka açık işin parçası da durursa üçüncü iş artanı onaysız gönderemez; onlar kendi parçasını gönderir', async () => {
    const { a, b, l1, l2, ist } = await artanli({ nerede: 'freze', uretilen: 3 });
    await alindi(await gecti(yolla(b.id, 3, l1, { istasyonId: ist.id })), 3);
    const c = await isAc(3, ist, l2, []);
    const gonder = (e: number, adet: number) => yolla(e, adet, l1, { istasyonId: freze().id }, { hedef: ist.id });
    for (const adet of [1, 3]) await reddedildi(gonder(c.id, adet), 400, ARTAN_ILETISI);
    // Kendi payından fazlasında ileti emir seçtirir.
    assert.equal((await gonder(b.id, 4)).durum, 400);
    assert.deepEqual([await artanlar(), await bakiye(freze().konum, l1)], [[[a.id, freze().konum, l1, 3]], 6]);
    await olur(ver(a.id, c.id, 1, { konum: freze().konum, parti: l1 }));
    await gecti(gonder(b.id, 3));
    assert.equal((await gonder(c.id, 2)).durum, 400, 'yalnız onaylanan kadar');
    await gecti(gonder(c.id, 1));
    assert.deepEqual(await artanlar(), [[a.id, freze().konum, l1, 2]]);
    await denge();
  });
  test('5077: teslim almadan sayan işin yerde duran parçası da korunur; ayrılanı düşmüş olsa da', async () => {
    const { a, b, l1, l2, ist } = await artanli({ uretilen: 3 });
    const c = await isAc(3, ist, l2, []);
    await almadanSay(b, 3);
    assert.equal(await ayrilan(b.id), 0);
    await reddedildi(yolla(c.id, 1, l1, { istasyonId: ist.id }), 400, ARTAN_ILETISI);
    assert.deepEqual(await artanlar(), [[a.id, ist.konum, l1, 3]]);
    await gecti(yolla(b.id, 3, l1, { istasyonId: ist.id }));
  });
  test('5077: onaylı eksi yazılmayan eski sayımda da öteki işin duran parçası korunur', async () => {
    const { a: k, b, l1, l2, ist } = await artanli({ nerede: 'freze', uretilen: 3 });
    await alindi(await gecti(yolla(b.id, 3, l1, { istasyonId: ist.id })), 3);
    const [k0, c] = [await isAc(1, ist, l2), await isAc(3, ist, l2, [])];
    await durumYaz(k0.id, 'bitti');
    // B, bitmiş K0'ın lotsuz 3 parçasını saymış; kendi 3 parçası lotta durur, ayrılanı düşmüştür.
    await tx(async (db) => {
      const y = { malzemeId: yer.hm, miktar: '3', kisiId: kisiler.get('yonetici')!, partiId: null, partiSecimi: null };
      const konumda = { malzemeId: yer.hm, konumId: freze().konum, partiId: null, statuId: statu.get(10)!, kaliteDurumu: 'serbest' } as const;
      await hareketYaz(db, hareket({ ...y, tur: 'giris', girisKaynagi: 'uretim', uretimEmriId: k0.id, hedefKonumId: freze().konum, hedefStatuId: statu.get(10)!, hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { ...konumda, fark: 3000n });
      await hareketYaz(db, hareket({ ...y, tur: 'cikis', cikisNedeni: 'uretime_sarf', uretimEmriId: b.id, kaynakKonumId: freze().konum, kaynakStatuId: statu.get(10)!, kaynakKaliteDurumu: 'serbest', onayliEksi: false }));
      await bakiyeDegistir(db, { ...konumda, fark: -3000n });
    });
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = ANY($1::int[]) AND statu_id = $2', [[k0.id, k.id, b.id], statu.get(10)]);
    await reddedildi(yolla(c.id, 1, l1, { istasyonId: freze().id }, { hedef: ist.id }), 400, ARTAN_ILETISI);
    assert.deepEqual((await artanlar()).filter((x) => x[0] === k.id), [[k.id, freze().konum, l1, 3]]);
  });
  test('K8: aynı yerdeki iki lotun artanı ayrı satırdır, seçilen lottan verilir', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 2), await lotAc(ist.konum, 4)];
    const [a, c, b] = [await isAc(2, ist, l1), await isAc(1, ist, l2), await isAc(3, ist, l2, [])];
    for (const e of [a, c]) await durumYaz(e.id, 'bitti');
    assert.deepEqual(await artanlar(), [[a.id, ist.konum, l1, 2], [c.id, ist.konum, l2, 1]]);
    await olur(ver(c.id, b.id, 1, { konum: ist.konum, parti: l2 }));
    assert.deepEqual([await artanlar(), await paylar(l2, ist.konum)], [[[a.id, ist.konum, l1, 2]], [[b.id, 1]]]);
  });
  test('K9: işin kendi açık eksisi kadarı artan değildir', async () => {
    const { a, b, ist, l1 } = await artanli({ artan: 3 });
    await durumYaz(a.id, 'basladi');
    await say(a.id, 2);
    await durumYaz(a.id, 'bitti');
    assert.deepEqual([await bakiye(freze().konum, null), await artanlar()], [-2, [[a.id, ist.konum, l1, 1]]]);
    await reddedildi(ver(a.id, b.id, 2, { konum: ist.konum, parti: l1 }), 409, /burada artan 1;/u);
    await olur(ver(a.id, b.id, 1, { konum: ist.konum, parti: l1 }));
    await alindi(await gecti(yolla(a.id, 2, l1, { istasyonId: ist.id })), 2);
    assert.deepEqual([await bakiye(freze().konum, null), await artanlar(), await ayrilan(b.id)], [0, [], 1]);
    await denge();
  });
  test('K13: kimsenin adına yazılmamış işlenmiş parça artan değildir; ayrılabilir', async () => {
    const { a, b, ist, l1, l2 } = await artanli();
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', 2, now())", [yer.hm, ist.konum, l2, statu.get(10)]);
    assert.deepEqual(await artanlar(), [[a.id, ist.konum, l1, 3]]);
    await reddedildi(ayir(b.id, 3, 'yonetici'), 400, /Ayrılabilen: 2\./u);
    await olur(ayir(b.id, 2, 'yonetici'));
    assert.equal(await ayrilan(b.id), 2);
  });
  test('K17: yoldaki artan verilmez; alınınca yerinde verilir', async () => {
    const { a, b, ist, l1 } = await artanli();
    const t = await gecti(yolla(a.id, 2, l1, { istasyonId: ist.id }, { emirsiz: true }));
    assert.deepEqual(await artanlar(), [[a.id, ist.konum, l1, 1]]);
    await reddedildi(ver(a.id, b.id, 2, { konum: ist.konum, parti: l1 }), 409, /burada artan 1;/u);
    await alindi(t, 2);
    await olur(ver(a.id, b.id, 2, { konum: freze().konum, parti: l1 }));
    await denge();
  });
  test('K31: parça önceki istasyondayken verilir; eksi teslim alınınca kapanır', async () => {
    const { a, b, ist, l1 } = await artanli();
    await almadanSay(b, 3);
    const c = await olur(ver(a.id, b.id, 3, { konum: ist.konum, parti: l1 }));
    assert.deepEqual([c.eksiKalan, await bakiye(freze().konum, null), await ayrilan(b.id)], [true, -3, 0]);
    await alindi(await gecti(yolla(b.id, 3, l1, { istasyonId: ist.id })), 3);
    assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l1), await artanlar()], [0, 0, []]);
    await denge();
  });
  test('K34: işlem öncesinde B\'ye ayrılmış artan onay istemez', async () => {
    const { b, ist, l1 } = await artanli();
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, statu_id, miktar) VALUES ($1, $2, $3, 3)', [yer.hm, b.id, statu.get(10)]);
    assert.deepEqual([await artanlar(), await paylar(l1, ist.konum)], [[], [[b.id, 3]]]);
    await alindi(await gecti(yolla(b.id, 3, l1, { istasyonId: ist.id })), 3);
    await almadanSay(b, 3);
    assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l1)], [0, 0]);
    await denge();
  });
  test('K39: kapalı iki işin satırından kimin olduğu yazılmadan çıkan parça sonra kapanandan düşer', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 9);
    const [a, c, b] = [await isAc(3, ist, l), await isAc(3, ist, l), await isAc(3, ist, l, [])];
    await durumYaz(a.id, 'bitti');
    await durumYaz(c.id, 'bitti');
    await issizCikis(ist.konum, l, 4);
    assert.deepEqual(await artanlar(), [[a.id, ist.konum, l, 2]]);
    await reddedildi(yolla(b.id, 1, l, { istasyonId: ist.id }), 400, ARTAN_ILETISI);
  });
  test('K40: artan iş yazılmadan çıkar, yerine B\'nin kendi parçası gelir; artan yoktur, B onaysız sayar', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 6);
    const a = await isAc(3, ist, l);
    await durumYaz(a.id, 'bitti');
    await issizCikis(ist.konum, l, 3);
    const b = await isAc(3, ist, l);
    assert.deepEqual([await artanlar(), await paylar(l, ist.konum)], [[], [[b.id, 3]]]);
    await alindi(await gecti(yolla(b.id, 3, l, { istasyonId: ist.id })), 3);
    await almadanSay(b, 3);
    assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l)], [0, 0]);
    await denge();
  });
  test('K10: ana iş kapanıp kolu sürerken ya da kol kapanıp ana iş sürerken parça artan değildir', async () => {
    const { a, b, ist, l1 } = await artanli();
    const kol = async (ust: number, alt: number | null) => o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu('UPDATE uretim_emri SET ust_emir_id = $2::int, bolunme_sira = CASE WHEN $2::int IS NOT NULL THEN 1 END WHERE id = $1', [ust, alt]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    for (const [alt, ust] of [[a.id, b.id], [b.id, a.id]] as const) {
      await kol(alt, ust);
      assert.deepEqual(await artanlar(), [], `${String(alt)} kol`);
      await kol(alt, null);
      assert.deepEqual(await artanlar(), [[a.id, ist.konum, l1, 3]]);
    }
    await durumYaz(b.id, 'iptal');
    await kol(b.id, a.id);
    assert.deepEqual(await artanlar(), [[a.id, ist.konum, l1, 3]], 'ailenin tamamı kapalı');
  });
  test('K16, K38: karar bekleyen parça listede yoktur; şartlı parça şartlı satırıyla verilir', async () => {
    const { a, b, ist, l1 } = await artanli();
    const cevir = (kaynak: 'serbest' | 'karar_bekliyor', hedef: 'karar_bekliyor' | 'sartli', miktar: bigint) => tx((db) =>
      kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: ist.konum, partiId: l1, statuId: statu.get(10)!, kaynak, hedef, miktar, uretimEmriId: null, aciklama: 'ORN karar' }));
    await cevir('serbest', 'karar_bekliyor', 2000n);
    assert.deepEqual(await artanlar(), [[a.id, ist.konum, l1, 1]]);
    await cevir('karar_bekliyor', 'sartli', 2000n);
    const satirlar = (await liste()).satirlar.filter((x) => x.malzemeId === yer.hm);
    assert.deepEqual(satirlar.map((x) => [x.kaliteDurumu, x.eskiEmirId, Number(x.miktar)]).sort(), [['sartli', a.id, 2], ['serbest', a.id, 1]]);
    await olur(ver(a.id, b.id, 2, { konum: ist.konum, parti: l1 }, { kalite: 'sartli' }));
    assert.deepEqual([await artanlar(), await ayrilan(b.id)], [[[a.id, ist.konum, l1, 1]], 2]);
    await denge();
  });
  test('K35: B artanı onaydan önce harcamışsa, sonra gelen kendi parçası artan sayılmaz', async () => {
    const { b, ist, l1 } = await artanli({ nerede: 'freze' });
    await tx((db) => statuTasi(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, partiId: l1, kaynakKonumId: freze().konum, hedefKonumId: freze().konum, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(20)!, miktar: 3000n, aciklama: 'ORN eski sayım', uretimEmriId: b.id }));
    assert.deepEqual(await artanlar(), []);
    const c = await isAc(3, ist, l1);
    await alindi(await gecti(yolla(c.id, 3, l1, { istasyonId: ist.id })), 3);
    assert.deepEqual(await artanlar(), []);
    await almadanSay(c, 3);
    assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l1)], [0, 0]);
  });
  test('K2, K23: parçası eksik iş uyarı alır ve durdurulursa nedeni artanı söyler; iş malzemesi onu göstermez', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    const ayar = (deger: string) => o().sahip.sorgu("UPDATE ayar SET deger = $1::jsonb WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'", [JSON.stringify(deger)]);
    await basla(b.id);
    await ayar('durdur');
    try {
      await assert.rejects(say(b.id, 3), /Burada bitmiş işten artan 3 parça var; kullanmak için Planlama onayı gerekir\./u);
    } finally { await ayar('gec'); }
    assert.deepEqual([await artanlar(), await bakiye(freze().konum, null)], [[[a.id, freze().konum, l1, 3]], 0]);
    const istasyonda = async () => (await olur(istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(freze().id)}`))).isler
      .filter((x) => x.uretimEmriId === b.id && x.opNo === 20).flatMap((x) => x.malzemeler.map((m) => [Number(m.istasyonda), m.yerler.reduce((t, y) => t + Number(y.miktar), 0)]));
    assert.deepEqual(await istasyonda(), [[0, 0]]);
    await olur(ver(a.id, b.id, 3, { konum: freze().konum, parti: l1 }));
    assert.deepEqual(await istasyonda(), [[3, 0]]);
    await say(b.id, 3);
    assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l1)], [0, 0]);
    await denge();
  });
  test('K15: makineden gelen sayım durmaz; iş kendi adına eksiye düşer, artan yerinde kalır', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    await basla(b.id);
    await makineSay(b.id, 3);
    assert.deepEqual([await bakiye(freze().konum, null), await artanlar()], [-3, [[a.id, freze().konum, l1, 3]]]);
    await denge();
  });
  test('K30: satın alma lotundaki artan, ihtiyaç hesabına son operasyonu ve adediyle gider; verilince listeden çıkar', async () => {
    const { a, b, ist, l1 } = await artanli();
    const benim = async () => (await artanIhtiyacParcalari(o().vt)).filter((x) => x.uretimEmriId === a.id).map((x) => [x.sonOpNo, x.adet, x.kalite, x.engel, x.statulu]);
    assert.deepEqual(await benim(), [[10, 3, 'serbest', null, true]]);
    await olur(ver(a.id, b.id, 2, { konum: ist.konum, parti: l1 }));
    assert.deepEqual(await benim(), [[10, 1, 'serbest', null, true]]);
  });
  test('K25: liste, kapı ve onayın sorgu sayısı iş ve satır sayısıyla artmaz', async () => {
    const say2 = async (): Promise<number> => {
      let n = 0;
      const sayan = new Proxy(o().vt as Db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      await artanSatirlari(sayan, [yer.hm]);
      return n;
    };
    await artanli();
    const ilk = await say2();
    for (let i = 0; i < 3; i += 1) await artanli();
    assert.equal(await say2(), ilk);
  });
});
