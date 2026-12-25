import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirDevam, emirSayim } from '../uretim-emirleri/disari.ts';
import { sayimEksisiOrtami } from './sayim-eksi-ortak.test.ts';

// 5013: kendiliğinden kapanma yolu kalmamış eksi satır sayımla kapanır. K, A ve H numaraları kabul maddeleridir. Veriler uydurmadır.
describe('5013 eksiye düşmüş işlem görmüş satırın sayımı (gerçek PostgreSQL)', () => {
  const t = sayimEksisiOrtami('stok_sayim_eksi');
  const { alindi, basla, bekleyenler, bitir, denge, durumYaz, ekranda, eksili, emirAc, emirNo, frezede, gonder, isEmriNo, istek, kapali, kisi, o, olur, onayla, op10, op10Surer, reddet, say, saydir, sayVeOnayla, statu, topluOnay, tornadaki, tx, uyar, yer, yolla, gozOku } = t;

  test('K1: iş gerçekten bitmiş, OP 10 satırı eksi, OP 20 satırı artı; ikisine 0 yazılır, onaylanır: stok, eksi ve ayrılan kalmaz', async () => {
    const e = await eksili(3);
    await bitir(e.id); await basla(e.id); await say(e.id, 2); await bitir(e.id);
    assert.equal((await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [e.id]))!.d, 'bitti');
    assert.deepEqual(await frezede(), [[10, 'lotsuz', -3], [20, 'lotsuz', 1]]);
    assert.equal(await ekranda(), 'sayilir');
    uyar(await saydir([20, null, '0']), 409, /"OP 10" parçası da var; ikisini aynı kayıtta sayın/);
    uyar(await saydir([10, null, '0']), 409, /"OP 20" parçası da var; ikisini aynı kayıtta sayın/);
    assert.deepEqual(await olur(saydir([10, null, '0'], [20, null, '0'])), { hareketIdler: [], farkSayisi: 0, onayaGiden: 2 });
    const [f10, f20] = (await bekleyenler()).toSorted((a, b) => Number(a.sistemMiktar) - Number(b.sistemMiktar));
    assert.deepEqual([f10!.fark, f20!.fark, f10!.yalnizRet, f20!.yalnizRet], ['3', '-1', false, false]);
    assert.match(f10!.notlar.join('|'), /Eksi satır kapatılıyor.*ters fark/);
    assert.doesNotMatch(f20!.notlar.join('|'), /Eksi satır/);
    const c = await olur(topluOnay([f20!, f10!]));
    assert.deepEqual(c.sonuclar.map((x) => x.ileti), [null, null]);
    assert.deepEqual(await frezede(), []);
    assert.equal((await denge()).ayrilan, null);
  });

  test('K3: bekleyen teslim varken sayılmaz ve istenmez; teslim alınınca kendiliğinden kapanır', async () => {
    const e = await eksili();
    const g = await gonder(e, 3);
    await durumYaz(e.id, 'bitti');
    assert.match(await ekranda(), /^teslim alınmamış parça var/);
    uyar(await saydir([10, null, '0'], [20, null, '3']), 409, /OP 10\) sayılmaz: teslim alınmamış parça var;/);
    assert.equal((await olur(saydir([20, null, '3']))).onayaGiden, 0);
    await alindi(g, 3);
    assert.equal(await ekranda(), 'yok');
  });

  test('K4: işin OP 10 sayımı sürüyorsa ya da parçası önceki yerde duruyorsa sayılmaz, ileti iş numarasını yazar; iş bitince sayılır', async () => {
    const e = await emirAc(5);
    await op10(e, 5);
    await basla(e.id); await say(e.id, 3);
    const no = await emirNo(e.id);
    assert.equal(await ekranda(), `${no} işinin parçası ${(await o().vt.tek<{ k: string }>('SELECT kod AS k FROM stok_konum WHERE id = $1', [e.ist.konum]))!.k} yerinde duruyor; teslim alınınca bu satır kapanır.`);
    await op10Surer(e.id, 9);
    uyar(await saydir([10, null, '0'], [20, null, '3']), 409, new RegExp(`${no} açık; OP 10 sayımı bu satırı kapatır`));
    for (const d of ['bitti', 'iptal'] as const) { await durumYaz(e.id, d); assert.equal(await ekranda(), 'sayilir'); }
    await sayVeOnayla([10, null, '0'], [20, null, '3']);
    assert.deepEqual(await frezede(), [[20, 'lotsuz', 3]]);
  });

  test('K6, K7: göz gerçekte 3 parça: fark 3 ile eksinin toplamıdır, onaya gider; eksi sayı girilemez', async () => {
    await kapali();
    assert.equal((await saydir([10, null, '-1'], [20, null, '3'])).durum, 400);
    await olur(saydir([10, null, '3'], [20, null, '3']));
    const [f] = await bekleyenler();
    assert.deepEqual([f!.sistemMiktar, f!.sayilanMiktar, f!.fark], ['-3.000', '3.000', '6']);
    await olur(onayla(f!));
    assert.deepEqual(await frezede(), [[10, 'lotsuz', 3], [20, 'lotsuz', 3]]);
    await denge();
  });

  test('K8: sayımdan sonra iş yeniden açılır ya da teslim gönderilirse onay reddedilir, nedeni yazar; toplu onayda da', async () => {
    const e = await kapali();
    await olur(saydir([10, null, '0'], [20, null, '3']));
    const [f] = await bekleyenler();
    await durumYaz(e.id, 'basladi');
    uyar(await onayla(f!), 409, /^Sayımdan sonra durum değişti: .* yerinde duruyor; .* Farkı reddedin\.$/);
    const g = await gonder(e, 3);
    await durumYaz(e.id, 'bitti');
    uyar(await onayla(f!), 409, /teslim alınmamış parça var/);
    const c = await olur(topluOnay([f!]));
    assert.match(c.sonuclar[0]!.ileti ?? '', /teslim alınmamış parça var/);
    assert.deepEqual(await frezede(), [[10, 'lotsuz', -3], [20, 'lotsuz', 3]]);
    // K9: satır kendiliğinden kapandı; onay ikinci kez yazmaz.
    await alindi(g, 3);
    uyar(await onayla(f!), 409, /miktarı değişti; farkı reddedip/);
    const once = await denge();
    await reddet(f!);
    assert.deepEqual([await denge(), await ekranda()], [once, 'yok']);
  });

  test('K9: sayımdan sonra başka iş aynı satıra yazarsa onay reddedilir; yeniden sayılınca kapanır', async () => {
    await kapali();
    await olur(saydir([10, null, '0'], [20, null, '3']));
    const [f] = await bekleyenler();
    await kapali(2);
    uyar(await onayla(f!), 409, /miktarı değişti/);
    await reddet(f!);
    await sayVeOnayla([10, null, '0'], [20, null, '5']);
    assert.deepEqual(await frezede(), [[20, 'lotsuz', 5]]);
  });

  test('K10, H1: reddedilen satır olduğu gibi kalır; ötekinin farkı onaylanmışsa eksi satır yeniden sayılıp kapanır', async () => {
    await kapali();
    await olur(saydir([10, null, '0'], [20, null, '1']));
    const [f10, f20] = (await bekleyenler()).toSorted((a, b) => Number(a.sistemMiktar) - Number(b.sistemMiktar));
    await olur(onayla(f20!));
    await reddet(f10!);
    assert.deepEqual(await frezede(), [[10, 'lotsuz', -3], [20, 'lotsuz', 1]]);
    await sayVeOnayla([10, null, '0'], [20, null, '1']);
    assert.deepEqual(await frezede(), [[20, 'lotsuz', 1]]);
  });

  test('A1: eşit ve ters iki satır (OP 10 -3, OP 20 +3) ikisi de 0 sayılır; ikisi de onaylanabilir, onaylayan ters farkı görür', async () => {
    await kapali();
    await olur(saydir([10, null, '0'], [20, null, '0']));
    const l = await bekleyenler();
    assert.deepEqual(l.map((f) => f.yalnizRet), [false, false]);
    for (const f of l) assert.match(f.notlar.join('|'), /ters fark/);
    for (const f of l) await olur(onayla(f));
    assert.deepEqual(await frezede(), []);
  });

  test('A2: sayımla kapanan eksi işin sonraki tesliminde ikinci kez kapanmaz; stok gelen kadar artar', async () => {
    const e = await kapali();
    await sayVeOnayla([10, null, '0'], [20, null, '3']);
    await durumYaz(e.id, 'basladi');
    assert.equal(await tornadaki(e), 3);
    await alindi(await gonder(e, 3), 3);
    assert.deepEqual(await frezede(), [[10, 'lotlu', 3], [20, 'lotsuz', 3]]);
    assert.equal(await tornadaki(e), 0);
  });

  test('A4: onaydan sonra bitiş geri alınıp sayım 3\'ten 1\'e inerse geri verilen 2 parça artı satır olur; sayılıp kapatılır', async () => {
    const e = await eksili(4, 3);
    await bitir(e.id);
    // Bitmemiş işin önceki yerdeki parçası da sayılıp kapatılır ki satır sayılabilsin.
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [yer.hm, e.ist.konum, statu.get(10)]);
    assert.equal(await ekranda(), 'sayilir');
    await sayVeOnayla([10, null, '0'], [20, null, '3']);
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(await isEmriNo(e.id, 20))}/bitisi-geri-al`, {}));
    await tx(async (db) => emirDevam(db, (await kisi('operator')), e.id));
    await tx(async (db) => emirSayim(db, await kisi('yonetici'), e.id, { tur: 'saglam', adet: -2 }));
    assert.deepEqual(await frezede(), [[10, 'lotsuz', 2], [20, 'lotsuz', 1]]);
    await sayVeOnayla([10, null, '0'], [20, null, '1']);
    assert.deepEqual(await frezede(), [[20, 'lotsuz', 1]]);
  });

  test('K11: lotlu ve lotsuz eksi satır ayrı sayılır', async () => {
    await kapali();
    const lot = (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', -2, now())", [yer.hm, yer.freze.konum, lot, statu.get(10)]);
    uyar(await saydir([10, null, '0'], [20, null, '3']), 409, /ikisini aynı kayıtta sayın/);
    await olur(saydir([10, null, '0'], [10, lot, '0'], [20, null, '3']));
    assert.deepEqual((await bekleyenler()).map((f) => f.fark).toSorted(), ['2', '3']);
  });

  test('H2, H3: satırda açık işin payı da varsa sayılmaz; başka işin artısı eksiyi gizliyorsa istisna çalışmaz', async () => {
    await kapali();
    const acik = await eksili(2);
    assert.match(await ekranda(), new RegExp(`^${await emirNo(acik.id)} işinin parçası`));
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 1 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [yer.hm, yer.freze.konum, statu.get(10)]);
    const g = await gozOku();
    assert.equal(g.bakiyeler.find((x) => x.malzemeId === yer.hm && x.statuId === statu.get(10))!.sayilmazNedeni, undefined);
    assert.equal((await olur(yolla(g, [10, null, '1'], [20, null, '5']))).onayaGiden, 0);
  });
});
