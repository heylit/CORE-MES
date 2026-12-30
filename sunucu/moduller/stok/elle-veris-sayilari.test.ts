import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { defterFarklariCevabi, type ElleVerisSayilari } from '#paylasilan/sozlesme/stok.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 2522 dilim 0: elle verişin dört sayısı. Kurulum elle-payi-ortak.test.ts dosyasındadır; veriler uydurmadır.
describe('2522 elle verilen malzemenin sayıları (gerçek PostgreSQL)', () => {
  const { o, istek, kur, verildi, dagit, say, stok, surum } = ellePayiOrtami('stok_elle_veris_sayilari');
  const oku = async (): Promise<number[]> => {
    const c = await istek('yonetici', 'GET', '/stok/defter-farklari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const s: ElleVerisSayilari = defterFarklariCevabi.parse(c.govde).elleVeris!;
    assert.equal(s.gun, 30);
    return [s.kayit, s.is, s.acikIs, s.payAlanParti];
  };
  const eskit = async (hareketId: number, gun: number): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE stok_hareketi SET zaman = now() - make_interval(days => $2) WHERE id = $1', [hareketId, gun]);
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
  };

  test('T1, T2: boş, iki veriş, geri alınan, 29 ve 31 gün önceki, bölünen ve biten iş; okuma stoğu değiştirmez, yetkisiz göremez', async () => {
    assert.deepEqual(await oku(), [0, 0, 0, 0]);
    assert.equal((await istek('planlama', 'GET', '/stok/defter-farklari')).durum, 403);

    // Geri alınan veriş hiçbir sayıya girmez.
    const b = await kur();
    const geri = await verildi(b, '5');
    assert.deepEqual(await oku(), [1, 1, 1, 0]);
    assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${geri}/geri-al`, {})).durum, 200);
    assert.deepEqual(await oku(), [0, 0, 0, 0]);

    // 30 günden eski veriş yalnız açık iş sayısındadır.
    const c = await kur();
    const eski = await verildi(c, '5');
    await eskit(eski, 29);
    assert.deepEqual(await oku(), [1, 1, 1, 0]);
    await eskit(eski, 31);
    assert.deepEqual(await oku(), [0, 0, 1, 0]);

    // Aynı işe iki veriş iki kayıt, bir iştir.
    const a = await kur();
    await verildi(a, '4');
    await verildi(a, '6');
    const once = await stok(a.ham);
    assert.deepEqual(await oku(), [2, 1, 2, 0]);
    assert.deepEqual(await stok(a.ham), once);

    // Bölünen işin partileri pay alır; ana iş kendi verilenini bölüştürdüğü için pay almış sayılmaz.
    const [p1, p2] = await dagit(a.id, [3, 2, 4]) as [number, number, number];
    assert.deepEqual(await oku(), [2, 1, 2, 3]);
    // İptal edilen partinin payı ana işe döner: ne parti ne ana iş sayılır.
    const iptal = await istek('yonetici', 'POST', `/adimli-emirler/${p2}/iptal`, { surum: await surum(p2) });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    assert.deepEqual(await oku(), [2, 1, 2, 2]);
    // Biten parti sayılmaz; ana iş ve kalan parti sürer.
    for (let op = 10; op <= 30; op += 10) await say(p1, 3);
    assert.deepEqual(await oku(), [2, 1, 2, 1]);

    // Sayımın kendi düşümü elle veriş değildir; biten iş açık iş sayısından çıkar, son 30 günde kalır.
    const d = await kur();
    await verildi(d, '45');
    const [kayit, is, acik] = await oku() as [number, number, number];
    for (let op = 10; op <= 30; op += 10) await say(d.id, 9);
    assert.deepEqual(await oku(), [kayit, is, acik - 1, 1]);
    const e = await kur({ ikinciOp: 20 });
    await say(e.id, 9);
    await say(e.id, 9);
    assert.ok(await o().sahip.tek("SELECT 1 FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'cikis' AND cikis_nedeni = 'uretime_sarf' AND is_emri_id IS NOT NULL AND kaynak_statu_id IS NULL LIMIT 1", [e.id]));
    assert.deepEqual(await oku(), [kayit, is, acik - 1, 1]);
  });
});
