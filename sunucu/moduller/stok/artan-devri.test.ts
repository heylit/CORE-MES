import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { artanOrtami } from './artan-ortak.test.ts';
import { stokDurumlari } from './kapanis.ts';
import { kopmaAraParcaCikar, kopmaAraParcalari } from './servis/smartes-kopma.ts';
import { emrinStatuNeti, lotSatiriHareketleri } from './sorgular.ts';

// 4985: bitmiş ya da iptal edilmiş işten artan işlenmiş parça yalnız Planlama onayıyla başka işe geçer; onay geri alınabilir.
describe('stok: artan parçayı onayla başka işe verme (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, almadanSay, artanlar, artanli, ayrilan, bakiye, basla, denge, durumYaz, freze, gecti, geriAl, hareketSayisi, hedefler, isAc, istasyon, istek, kisi, kolAyir, liste, lotAc, o, olur, reddedildi, say, statu, ver, yolla } = artanOrtami('artandevri');

  for (const durum of ['bitti', 'iptal'] as const) {
    test(`K1, K3, K11: ${durum} işin artanını B saymış ama almamıştır; onay eksiyi aynı işlemde kapatır`, async () => {
      const { a, b, l1 } = await artanli({ nerede: 'freze', durum });
      await almadanSay(b, 3);
      assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l1), await artanlar()], [-3, 3, [[a.id, freze().konum, l1, 3]]]);
      const c = await olur(ver(a.id, b.id, 3, { konum: freze().konum, parti: l1 }));
      assert.equal(c.eksiKalan, false);
      assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l1), await artanlar(), await ayrilan(b.id)], [0, 0, [], 0]);
      await denge();
    });
  }
  test('K4: önce onay, sonra sayım; eksi olmaz, ürün artanın lotundan sayılır', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    const c = await olur(ver(a.id, b.id, 3, { konum: freze().konum, parti: l1 }));
    assert.deepEqual([c.eksiKalan, await artanlar(), await ayrilan(b.id)], [false, [], 3]);
    // 5218: eksi kapanışının okuduğu satırda parça artık B'nindir.
    const satir = await lotSatiriHareketleri(o().vt, { emirler: [a.id, b.id], konumId: freze().konum, malzemeId: yer.hm, statuId: statu.get(10)!, partiId: l1 });
    assert.deepEqual([a, b].map((e) => satir.reduce((t, h) => (h.uretimEmriId === e.id ? t + Number(h.miktar) : t), 0)), [0, 3]);
    await almadanSay(b, 3);
    assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l1), await ayrilan(b.id)], [0, 0, 0]);
    assert.deepEqual(await o().vt.sorgu("SELECT parti_id AS p, sum(miktar)::int AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND hedef_statu_id = (SELECT id FROM recete_rota_statu WHERE kaynak_adim = 'orn-ke-20') GROUP BY 1", [b.id]), [{ p: l1, m: 3 }]);
    await denge();
  });
  test('K5: üç parçanın ikisi verilir; B üç sayınca biri eksi yazılır, kalan artan durur', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    await olur(ver(a.id, b.id, 2, { konum: freze().konum, parti: l1 }));
    await almadanSay(b, 3);
    assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l1), await artanlar()], [-1, 1, [[a.id, freze().konum, l1, 1]]]);
    await denge();
  });
  test('K6: artandan fazlası verilmez; aynı parça iki işe aynı anda verilince yalnız biri geçer', async () => {
    const { a, b, ist, l1 } = await artanli();
    const y = { konum: ist.konum, parti: l1 };
    await reddedildi(ver(a.id, b.id, 4, y), 409, /burada artan 3; daha fazlası verilemez/u);
    const iki = await artanli();
    const c = await Promise.all([ver(a.id, b.id, 3, y), ver(a.id, iki.b.id, 3, y)]);
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409], JSON.stringify(c.map((x) => x.govde)));
    assert.equal((await artanlar()).some(([e]) => e === a.id), false);
  });
  test('K7: kapalı, üst kayıt, başka ürün ya da revizyonu farklı ya da bilinmeyen işe verilmez; liste nedenini yazar', async () => {
    const { a, b, ist, l1 } = await artanli();
    const y = { konum: ist.konum, parti: l1 };
    assert.deepEqual((await hedefler(a.id)).find((x) => x.uretimEmriId === b.id)?.engel, null);
    const degis = async (atama: string, ileti: RegExp, listede = true): Promise<void> => {
      const once = (await o().sahip.tek<Record<string, unknown>>('SELECT durum, ust_kayit, malzeme_no, kaynak_rota_revizyonu_id FROM uretim_emri WHERE id = $1', [b.id]))!;
      const yaz = async (sql: string, p: readonly unknown[]): Promise<void> => {
        await o().sahip.tx(async (db) => { await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER'); await db.sorgu(sql, [...p]); await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER'); });
      };
      await yaz(`UPDATE uretim_emri SET ${atama} WHERE id = $1`, [b.id]);
      await reddedildi(ver(a.id, b.id, 1, y), 409, ileti);
      const satir = (await hedefler(a.id)).find((x) => x.uretimEmriId === b.id);
      assert.equal(satir === undefined ? null : ileti.test(satir.engel ?? ''), listede ? true : null, JSON.stringify(satir));
      await yaz('UPDATE uretim_emri SET durum = $2, ust_kayit = $3, malzeme_no = $4, kaynak_rota_revizyonu_id = $5 WHERE id = $1', [b.id, once['durum'], once['ust_kayit'], once['malzeme_no'], once['kaynak_rota_revizyonu_id']]);
    };
    await degis('ust_kayit = true', /partilere bölünmüş/u, false);
    await degis(`malzeme_no = ${String(yer.hm)}`, /başka ürünün işi/u, false);
    await degis('kaynak_rota_revizyonu_id = NULL', /Rota revizyonu bilinmiyor/u);
    await durumYaz(b.id, 'bitti');
    await reddedildi(ver(a.id, b.id, 1, y), 409, /açık değil/u);
  });
  test('K18, K36: sayılmadan geri alınan onay artana döner, ikinci kez alınmaz; sayıldıktan sonra ret', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    const y = { konum: freze().konum, parti: l1 };
    const once = await hareketSayisi();
    const ilk = (await olur(ver(a.id, b.id, 3, y))).devirId!;
    assert.deepEqual((await liste()).devirler.filter((d) => d.id === ilk).map((d) => [d.miktar, d.kisiAd]), [['3.000', 'Deneme planlama_proje']]);
    const c = await Promise.all([geriAl(ilk), geriAl(ilk)]);
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409]);
    assert.deepEqual([await artanlar(), await ayrilan(b.id), await hareketSayisi()], [[[a.id, freze().konum, l1, 3]], 0, once]);
    await reddedildi(geriAl(ilk), 409, /geri alınmış/u);
    const ikinci = (await olur(ver(a.id, b.id, 3, y))).devirId!;
    await almadanSay(b, 1);
    await reddedildi(geriAl(ikinci), 409, /bu parçayı kullandı ya da taşıdı.*Önce sayımı düşürün/u);
    await denge();
  });
  test('K12, K33: artanı verilmiş iş yeniden açılınca kalan onundur, verilen geri dönmez; geç sayımı eksiye düşer', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    await olur(ver(a.id, b.id, 1, { konum: freze().konum, parti: l1 }));
    await durumYaz(a.id, 'basladi');
    assert.deepEqual([await artanlar(), await ayrilan(b.id)], [[], 1]);
    await say(a.id, 3);
    assert.deepEqual([await bakiye(freze().konum, l1), await bakiye(freze().konum, null), await ayrilan(b.id)], [1, -1, 1]);
    await denge();
  });
  test('K32: parçayı alan iş de iptal edilince kalan onun artanıdır ve yeni onay ister', async () => {
    const { a, b, ist, l1 } = await artanli();
    const iki = await artanli({ artan: 1 });
    const y = { konum: ist.konum, parti: l1 };
    await olur(ver(a.id, b.id, 3, y));
    await durumYaz(b.id, 'iptal');
    assert.deepEqual((await artanlar()).filter((x) => x[2] === l1), [[b.id, ist.konum, l1, 3]]);
    await reddedildi(ver(a.id, iki.b.id, 1, y), 409, /artan parça kalmamış/u);
    await olur(ver(b.id, iki.b.id, 3, y));
    assert.equal((await artanlar()).some((x) => x[2] === l1), false);
  });
  test('K19: depo ve operatör onay veremez, geri alamaz', async () => {
    const { a, b, ist, l1 } = await artanli();
    const y = { konum: ist.konum, parti: l1 };
    const id = (await olur(ver(a.id, b.id, 1, y))).devirId!;
    for (const kim of ['depo', 'operator']) assert.deepEqual([(await ver(a.id, b.id, 1, y, { kim })).durum, (await geriAl(id, kim)).durum], [403, 403], kim);
  });
  test('K36: yoldaki parçanın ve eksi kapatmış parçanın onayı geri alınmaz', async () => {
    const { a, b, ist, l1 } = await artanli();
    const id = (await olur(ver(a.id, b.id, 3, { konum: ist.konum, parti: l1 }))).devirId!;
    const t = await gecti(yolla(b.id, 1, l1, { istasyonId: ist.id }));
    await reddedildi(geriAl(id), 409, /Parça yolda|kullandı ya da taşıdı/u);
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
    await olur(geriAl(id));
    const iki = await artanli({ nerede: 'freze' });
    await almadanSay(iki.b, 3);
    const kapanan = (await olur(ver(iki.a.id, iki.b.id, 3, { konum: freze().konum, parti: iki.l1 }))).devirId!;
    await reddedildi(geriAl(kapanan), 409, /Önce sayımı düşürün/u);
    await denge();
  });
  test('K24: onay ile sayım aynı anda; parça bir kez düşer, kilitlenme olmaz', async () => {
    for (let i = 0; i < 4; i += 1) {
      const { a, b, l1 } = await artanli({ nerede: 'freze' });
      await basla(b.id);
      const [c] = await Promise.all([ver(a.id, b.id, 3, { konum: freze().konum, parti: l1 }), say(b.id, 3)]);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await bakiye(freze().konum, null), await bakiye(freze().konum, l1), await ayrilan(b.id)], [0, 0, 0], `tur ${String(i)}`);
      await denge();
    }
  });
  test('K37: istasyondaki artan verilince bitmiş işin kapanışını tutan satır kalkar', async () => {
    const { a, b, ist, l1 } = await artanli();
    const kalan = async () => /istasyonda kalan/u.test((await stokDurumlari(o().vt, [a.id])).get(a.id)?.ayrinti ?? '');
    assert.equal(await kalan(), true);
    const { devirId } = await olur(ver(a.id, b.id, 3, { konum: ist.konum, parti: l1 }));
    assert.equal(await kalan(), false);
    await olur(geriAl(devirId!));
    assert.equal(await kalan(), true);
    await denge();
  });
  test('K41: aynı satırda onaydan sonraki hareket onaydan sonra, önceki önce okunur', async () => {
    const { a, b, ist, l1 } = await artanli();
    const y = { konum: ist.konum, parti: l1 };
    await olur(ver(a.id, b.id, 1, y));
    await alindi(await gecti(yolla(b.id, 1, l1, { istasyonId: ist.id })), 1);
    await olur(ver(a.id, b.id, 1, y));
    assert.deepEqual([await artanlar(), await ayrilan(b.id)], [[[a.id, ist.konum, l1, 1]], 2]);
    await almadanSay(b, 1);
    assert.deepEqual([await artanlar(), await ayrilan(b.id), await bakiye(ist.konum, l1)], [[[a.id, ist.konum, l1, 1]], 1, 2]);
    await denge();
  });
  // SmartES devreye alma ve kopma emrin parçasını statü netinden okur; seçtiği satırda başka bitmiş işin artanı durabilir.
  const net = async (e: number): Promise<number> => Number(await emrinStatuNeti(o().vt, { uretimEmriId: e, malzemeId: yer.hm, statuId: statu.get(10)! }));
  const kopma = async (e: number) => ({
    uretimEmriId: e,
    onler: [{ isEmriId: (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e]))!.id, oncekiOpNo: 10, istasyonId: freze().id }],
  });
  const kopar = async (e: number): Promise<void> => { const g = { ...await kopma(e), kisiId: (await kisi('yonetici')).id }; await o().vt.tx((db) => kopmaAraParcaCikar(db, g)); };
  test('onayla geçen parça yeni işin netindedir: SmartES kopması onu çıkarır, geri alınınca eski işe döner', async () => {
    const { a, b, l1 } = await artanli({ nerede: 'freze' });
    const { devirId } = await olur(ver(a.id, b.id, 3, { konum: freze().konum, parti: l1 }));
    assert.deepEqual([await net(a.id), await net(b.id)], [0, 3]);
    await olur(geriAl(devirId!));
    assert.deepEqual([await net(a.id), await net(b.id)], [3, 0]);
    await olur(ver(a.id, b.id, 3, { konum: freze().konum, parti: l1 }));
    assert.deepEqual((await kopmaAraParcalari(o().vt, await kopma(b.id))).map((x) => [Number(x.miktar), x.eksik]), [[3, null]]);
    await kopar(b.id);
    assert.deepEqual([await net(b.id), await bakiye(freze().konum, l1), await ayrilan(b.id)], [0, 0, 0]);
    await denge();
  });
  test('SmartES kopması başka bitmiş işin artanını çıkarmaz; aynı satırda da ayrı satırda da yalnız kendi parçasını alır', async () => {
    // B'nin ilk üç parçası A'nın artanıyla aynı lotta, son ikisi kendi lotundadır.
    const { a, b, ist, l1 } = await artanli({ b: 5, uretilen: 5 });
    await kopar(b.id);
    assert.deepEqual([await net(a.id), await net(b.id), await artanlar()], [3, 0, [[a.id, ist.konum, l1, 3]]]);
    await denge();
  });
  test('bölünmüş iş, geldiği işin önceki operasyonundan çıkan artanı alır; daha öncekini almaz', async () => {
    const { a, ist, l1 } = await artanli();
    const yeri = await istasyon('talasli');
    const lot = await lotAc(yeri.konum, 4);
    const ust = await isAc(4, yeri, lot);
    await alindi(await gecti(yolla(ust.id, 4, lot, { istasyonId: yeri.id })), 4);
    const kol = await kolAyir(ust.id, 2);
    assert.equal((await hedefler(a.id)).find((x) => x.uretimEmriId === kol)?.engel, null);
    const once = await ayrilan(kol);
    await olur(ver(a.id, kol, 2, { konum: ist.konum, parti: l1 }));
    assert.deepEqual([await artanlar(), await ayrilan(kol) - once], [[[a.id, ist.konum, l1, 1]], 2]);
    await denge();
    // OP 30'dan başlayan kolun önü OP 20 çıktısıdır.
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [kol]);
    await reddedildi(ver(a.id, kol, 1, { konum: ist.konum, parti: l1 }), 409, /bu operasyondan çıkan parçayı beklemiyor/u);
  });
});
