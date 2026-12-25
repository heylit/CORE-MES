import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';
import { BITIS_GERI_ALINDI_NEDENI, BOSTA_KALMADI_NEDENI, EMIR_BITTI_NEDENI } from './kurallar.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { akisAyarla, emirlerinKapanistaBirakilani, hareketYaz, rezerveArtir, rezerveKilidi, sonBitisteKalkanAyrilan } from './sorgular.ts';

// 5098: biten işin bitişi geri alınınca, bitişte kalkan malzeme ayırması boşta duran kadar geri gelir. A 6, B 3 adetliktir; ikisinin parçası aynı
// lottadır. Rota: OP 10 torna, OP 20 freze. Veriler uydurmadır (ORN-).
// Ekranda okunan metinlerin sonu; öncesinde "OP n bitmiş" uyarısı olabilir.
const GERI_AL_AYIRMA = {
  yok: 'Emir yeniden açıldı.', tam: 'Emir yeniden açıldı; malzeme ayırması geri geldi.',
  eksik: 'Malzeme ayırmasının tamamı geri gelmedi, arada başka işe gitti; gerekiyorsa malzemeyi yeniden isteyin.',
};

describe('stok: bitişi geri alınan işin malzeme ayırması (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, almadanSay, ayrilan, basla, bitir, denge, isAc, isEmriNo, istasyon, istek, kisi, kolAyir, lotAc, o, olur, say, statu, tx, yeniFreze } = kapaliEmirOrtami('stokbitisgeri');
  // Giriş yeri seçilmemiş adım teslim alınmadan sayılınca parçayı önceki istasyondan alır (4338).
  const girissiz = async (e: Emir): Promise<Emir> => {
    await o().sahip.sorgu('DELETE FROM rota_is_emri_yeri WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [e.id]);
    return e;
  };
  const kur = async (): Promise<{ a: Emir; b: Emir; ist: Yer; l: number }> => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 20);
    return { a: await girissiz(await isAc(6, ist, l)), b: await girissiz(await isAc(3, ist, l)), ist, l };
  };
  // OP 20 sayılmadan ya da eksik biter, OP 30 hiç sayılmadan biter: emir de biter.
  const kapat = async (e: Emir): Promise<void> => { while (await durum(e) !== 'bitti') { await basla(e.id).catch(() => null); await bitir(e.id); } };
  const eksikBitir = async (e: Emir, sayilan = 0): Promise<void> => { await basla(e.id); if (sayilan > 0) await say(e.id, sayilan); await kapat(e); };
  const geriAl = async (e: Emir, op = 20): Promise<string | null> => {
    const ie = await isEmriNo(e.id, op);
    return (await olur(istek<{ uyari: string | null }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(ie)}/bitisi-geri-al`, {}))).uyari;
  };
  const durum = async (e: Emir): Promise<string> => (await o().vt.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [e.id]))!.d;
  // Ham ayrılan emir açılırken yazılır; burada doğrudan yazılır.
  const hamAyir = (e: Emir, miktar: string) => tx((db) => rezerveArtir(db, { malzemeId: yer.hm, statuId: null, uretimEmriId: e.id, miktar }));
  const ham = async (e: Emir): Promise<number> => Number((await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id IS NULL', [yer.hm, e.id]))!.m);
  const kaldir = (e: Emir, miktar: string): Promise<unknown> => olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.id, miktar, neden: 'Deneme' }));
  const birakilan = async (e: Emir): Promise<number> => Number((await emirlerinKapanistaBirakilani(o().vt, [e.id], { bitti: EMIR_BITTI_NEDENI, geri: BITIS_GERI_ALINDI_NEDENI, kalmadi: BOSTA_KALMADI_NEDENI }))[0]?.miktar ?? 0);
  const eksi = async (): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [yer.hm]))!.n;
  // Emrin adına, sayım dışında stoktan çıkış.
  const cik = async (e: Emir, partiId: number | null, konumId: number, statuId: number | null, m: number): Promise<void> => {
    const kisiId = (await kisi('yonetici')).id;
    await tx(async (db) => {
      await akisAyarla(db, 'emir');
      await hareketYaz(db, hareket({ tur: 'cikis', malzemeId: yer.hm, miktar: String(m), kisiId, partiId, partiSecimi: partiId === null ? null : 'kisi', kaynakKonumId: konumId, kaynakStatuId: statuId, kaynakKaliteDurumu: 'serbest', cikisNedeni: 'fire', uretimEmriId: e.id }));
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId, partiId, statuId, kaliteDurumu: 'serbest', fark: BigInt(-m * 1000) });
      await akisAyarla(db, '');
    });
  };
  const kalkan = async (e: Emir): Promise<[string, number][]> =>
    (await sonBitisteKalkanAyrilan(o().vt, e.id, EMIR_BITTI_NEDENI, BITIS_GERI_ALINDI_NEDENI)).map((x) => [x.statuId === null ? 'ham' : 'islenmis', Number(x.miktar)]);

  test('Y1: sayılmadan biten işin ayrılanı bütünüyle geri gelir; başka iş onu alamaz', async () => {
    const { a, b } = await kur();
    await eksikBitir(a);
    assert.deepEqual([await durum(a), await ayrilan(a.id)], ['bitti', 0]);
    assert.ok((await geriAl(a))?.endsWith(GERI_AL_AYIRMA.tam));
    assert.deepEqual([await durum(a), await ayrilan(a.id), await ayrilan(b.id)], ['basladi', 6, 3]);
    await almadanSay(b, 3);
    await say(a.id, 6);
    assert.equal(await eksi(), 0);
    await denge();
  });
  test('Y2, Y3: arada başka işin saydığı geri gelmez, onun payı değişmez', async () => {
    for (const [fazla, kalan] of [[2, 4], [6, 0]] as const) {
      const { a, b } = await kur();
      await eksikBitir(a);
      await almadanSay(b, 3 + fazla);
      const once = await eksi();
      assert.ok((await geriAl(a))?.endsWith(GERI_AL_AYIRMA.eksik));
      assert.deepEqual([await ayrilan(a.id), await eksi()], [kalan, once]);
      await denge();
    }
  });
  test('Y4, Y10: yinelenen bitiş ve geri alma ayrılanı büyütmez; son bitişte kalkan yoksa eskisi dirilmez', async () => {
    const { a } = await kur();
    await eksikBitir(a);
    await geriAl(a);
    await kapat(a);
    assert.deepEqual([await ayrilan(a.id), await birakilan(a)], [0, 6]);
    await geriAl(a);
    assert.equal(await ayrilan(a.id), 6);
    await kaldir(a, '6');
    await kapat(a);
    assert.ok((await geriAl(a))?.endsWith(GERI_AL_AYIRMA.yok), 'elle kaldırılan geri gelmez');
    assert.equal(await ayrilan(a.id), 0);
    // Geri almada hiç gelmemişse de sonraki geri alma onu aramaz.
    const y = await kur();
    await eksikBitir(y.a);
    await almadanSay(y.b, 9);
    await geriAl(y.a);
    await kapat(y.a);
    assert.equal(await birakilan(y.a), 6);
    await say(y.b.id, -6);
    assert.ok((await geriAl(y.a))?.endsWith(GERI_AL_AYIRMA.yok));
    assert.equal(await ayrilan(y.a.id), 0);
  });
  test('Y5: eksik sayılıp biten işin yalnız sayılmayanı geri gelir; kısmen gelen ikinci bitişte bir kez bırakılmış sayılır', async () => {
    const { a, b } = await kur();
    await eksikBitir(a, 2);
    await almadanSay(b, 4);
    await geriAl(a);
    assert.equal(await ayrilan(a.id), 3);
    await kapat(a);
    assert.deepEqual([await ayrilan(a.id), await birakilan(a)], [0, 6], 'sayılan ikisi OP 20 çıktısı, dördü sayılmayan');
  });
  test('Y7: emir bitmeden geri alınan adım ayrılanı değiştirmez', async () => {
    const { a } = await kur();
    await basla(a.id);
    await say(a.id, 2);
    await bitir(a.id);
    const once = await ayrilan(a.id);
    assert.equal(await geriAl(a), null);
    assert.deepEqual([await durum(a), once, await ayrilan(a.id)], ['basladi', 4, 4]);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_rezerve_kaydi WHERE uretim_emri_id = $1 AND neden = $2', [a.id, BITIS_GERI_ALINDI_NEDENI]))!.n, 0);
  });
  test('Y8: birleşen kolun ayrılanı üste geçer; üstün bitişi geri alınınca hepsi gelir, öteki işinki değişmez', async () => {
    const { a, b } = await kur();
    const kol = { ...a, id: await kolAyir(a.id, 2, 30) };
    assert.deepEqual([await ayrilan(a.id), await ayrilan(kol.id)], [4, 2]);
    await basla(kol.id);
    await say(kol.id, 1);
    await bitir(kol.id);
    const once = await ayrilan(a.id);
    assert.equal(await ayrilan(kol.id), 0);
    await eksikBitir(a);
    assert.ok((await geriAl(a))?.endsWith(GERI_AL_AYIRMA.tam));
    assert.deepEqual([once, await ayrilan(a.id), await ayrilan(kol.id), await ayrilan(b.id)], [5, 5, 0, 3]);
  });
  test('Y9: iki iş aynı anda geri alınınca toplam boştakini aşmaz', async () => {
    const { a, b, ist, l } = await kur();
    const c = await girissiz(await isAc(3, ist, l));
    await eksikBitir(a);
    await eksikBitir(b);
    await almadanSay(c, 7);
    await Promise.all([geriAl(a), geriAl(b)]);
    assert.equal(await ayrilan(a.id) + await ayrilan(b.id), 5);
    await denge();
  });
  test('Y9: başka iş boştakini ayırırken geri alınan iş onu bekler, kalanla yetinir', async () => {
    const { a, b } = await kur();
    await eksikBitir(a);
    let bitti = false;
    const alinan = await tx(async (db) => {
      await rezerveKilidi(db, yer.hm);
      const p = geriAl(a).finally(() => { bitti = true; });
      await setTimeout(400);
      assert.equal(bitti, false, 'ayırma kilidini bekler');
      await rezerveArtir(db, { malzemeId: yer.hm, statuId: statu.get(10)!, uretimEmriId: b.id, miktar: '4' });
      return { p };
    });
    assert.ok((await alinan.p)?.endsWith(GERI_AL_AYIRMA.eksik));
    assert.deepEqual([await ayrilan(a.id), await ayrilan(b.id)], [2, 7]);
  });
  test('Y9: biri geri alırken öteki sayar: ötekinin sayımı ve payı bozulmaz', async () => {
    for (let i = 0; i < 4; i += 1) {
      const { a, b } = await kur();
      await eksikBitir(a);
      await basla(b.id);
      await Promise.all([geriAl(a), say(b.id, 3)]);
      assert.deepEqual([await ayrilan(a.id), await ayrilan(b.id), await eksi()], [6, 0, 0]);
      await denge();
    }
  });
  test('V3: geri gelmeden açılmış eski işte yalnız son bitişinki gelir; bitmemiş işte hiçbiri', async () => {
    const { a } = await kur();
    await eksikBitir(a);
    await geriAl(a);
    // 5098 öncesinde geri alma kayda yazılmaz, ayrılan gelmezdi.
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_rezerve_kaydi DISABLE TRIGGER USER');
      await db.sorgu('DELETE FROM stok_rezerve_kaydi WHERE uretim_emri_id = $1 AND neden = $2', [a.id, BITIS_GERI_ALINDI_NEDENI]);
      await db.sorgu('ALTER TABLE stok_rezerve_kaydi ENABLE TRIGGER USER');
    });
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 2 WHERE uretim_emri_id = $1', [a.id]);
    await geriAl(a, 30);
    await bitir(a.id, await isEmriNo(a.id, 20));
    assert.equal(await durum(a), 'basladi');
    assert.equal(await geriAl(a), null);
    assert.equal(await ayrilan(a.id), 2);
    for (const op of [20, 30]) await bitir(a.id, await isEmriNo(a.id, op));
    assert.equal(await durum(a), 'bitti');
    await geriAl(a);
    assert.equal(await ayrilan(a.id), 2);
  });
  test('E3: işin kapalıyken kullandığı geri gelene eklenmez', async () => {
    const { a, ist, l } = await kur();
    await eksikBitir(a);
    await isAc(3, ist, l);
    await cik(a, l, ist.konum, statu.get(10)!, 2);
    assert.deepEqual(await kalkan(a), [['islenmis', 4]]);
  });
  test('Y6, E6: ham ve işlenmiş ayrılan birlikte gelir; biri eksikse uyarı eksik der', async () => {
    for (const alinan of [0, 2]) {
      const { a, b } = await kur();
      await hamAyir(a, '4');
      await eksikBitir(a);
      assert.deepEqual([await ayrilan(a.id), await ham(a)], [0, 0]);
      if (alinan > 0) await almadanSay(b, 3 + alinan);
      assert.ok((await geriAl(a))?.endsWith(alinan > 0 ? GERI_AL_AYIRMA.eksik : GERI_AL_AYIRMA.tam));
      assert.deepEqual([await ayrilan(a.id), await ham(a)], [6 - alinan, 4]);
    }
  });
  test('Y11: karar bekleyen parça boşta sayılmaz', async () => {
    const { a, l } = await kur();
    await eksikBitir(a);
    // Bakiye hareketle birlikte değişir: serbestten 4 parça karar bekler.
    const kisiId = (await kisi('yonetici')).id;
    const ist = (await o().vt.tek<{ k: number }>("SELECT konum_id AS k FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar > 0", [yer.hm, statu.get(10)]))!.k;
    const satir = { malzemeId: yer.hm, konumId: ist, partiId: l, statuId: statu.get(10)! };
    await tx(async (db) => {
      await akisAyarla(db, 'emir');
      await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: yer.hm, miktar: '4', kisiId, partiId: l, partiSecimi: 'kisi', kaynakKonumId: ist, hedefKonumId: ist, kaynakStatuId: satir.statuId, hedefStatuId: satir.statuId, kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: 'karar_bekliyor' }));
      await bakiyeDegistir(db, { ...satir, kaliteDurumu: 'serbest', fark: -4000n });
      await bakiyeDegistir(db, { ...satir, kaliteDurumu: 'karar_bekliyor', fark: 4000n });
      await akisAyarla(db, '');
    });
    assert.ok((await geriAl(a))?.endsWith(GERI_AL_AYIRMA.eksik));
    assert.equal(await ayrilan(a.id), 2);
  });
  test('Y12: statüde başka işin eksisi varken geri gelen o kadar azdır', async () => {
    const { a, b, ist } = await kur();
    await eksikBitir(a);
    await cik(b, null, ist.konum, statu.get(10)!, 2);
    assert.ok((await geriAl(a))?.endsWith(GERI_AL_AYIRMA.eksik));
    assert.deepEqual([await ayrilan(a.id), await ayrilan(b.id)], [4, 3]);
  });
  test('5023: kapanışta bırakılan ham, işlenmişin sayısına girmez', async () => {
    const { a } = await kur();
    await hamAyir(a, '4');
    await eksikBitir(a);
    assert.equal(await birakilan(a), 6);
  });
  test('E6: ham eksik, işlenmiş tam gelirse uyarı yine eksik der', async () => {
    const { a, b } = await kur();
    await hamAyir(a, '4');
    await eksikBitir(a);
    await hamAyir(b, '9');
    assert.ok((await geriAl(a))?.endsWith(GERI_AL_AYIRMA.eksik));
    assert.deepEqual([await ham(a), await ayrilan(a.id)], [2, 6]);
  });
  test('E3: kapalıyken kullanılan ham da düşülür', async () => {
    const { a, ist, l } = await kur();
    await hamAyir(a, '4');
    await eksikBitir(a);
    await cik(a, l, ist.konum, null, 2);
    assert.deepEqual(await kalkan(a), [['ham', 2], ['islenmis', 6]]);
  });
  test('E3: kapalıyken yalnız yer değiştiren parça düşülmez', async () => {
    const { a, ist, l } = await kur();
    await eksikBitir(a);
    const kisiId = (await kisi('yonetici')).id;
    const st = statu.get(10)!;
    await tx(async (db) => {
      await akisAyarla(db, 'emir');
      await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: yer.hm, miktar: '4', kisiId, partiId: l, partiSecimi: 'kisi', kaynakKonumId: ist.konum, hedefKonumId: yer.freze.konum, kaynakStatuId: st, hedefStatuId: st, kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: 'serbest', uretimEmriId: a.id }));
      for (const [konumId, fark] of [[ist.konum, -4000n], [yer.freze.konum, 4000n]] as const) await bakiyeDegistir(db, { malzemeId: yer.hm, konumId, partiId: l, statuId: st, kaliteDurumu: 'serbest', fark });
      await akisAyarla(db, '');
    });
    assert.deepEqual(await kalkan(a), [['islenmis', 6]]);
  });
});
