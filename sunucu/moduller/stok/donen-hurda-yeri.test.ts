import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { donenParcaOrtami } from './donen-parca-ortak.test.ts';
import type { Emir } from './sartli-fason-ortak.test.ts';

// 5534: dönen parçanın bir kısmı istasyondayken araya hurda ya da fire girince sonraki sayım istasyonda kalandan fazlasını kabulden alır; istasyonda
// olmayan parçayı orada sayılmış saymaz. Emir 10 adettir. Veriler uydurmadır (ORN-).
for (const lotlu of [false, true]) describe(`dönen parçada araya giren hurda (üretim lotu ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 300_000 }, () => {
  const t = donenParcaOrtami(lotlu ? 'stok_donen_hurda_yeri_l' : 'stok_donen_hurda_yeri');
  before(async () => {
    if (lotlu) await t.o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true'::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [(await t.kisi('yonetici')).id]);
  });
  const kur = async (istasyonda: number): Promise<Emir> => { const e = await t.hazir(); if (istasyonda > 0) await t.istasyona(e, istasyonda); await t.baslat(e); return e; };
  const yer = async (e: Emir, istasyon: number, kabul = 0): Promise<void> =>
    assert.deepEqual(await t.stokta(e), { ...(istasyon > 0 ? { istasyon } : {}), ...(kabul > 0 ? { kabul } : {}) });
  const bitti = async (e: Emir, saglam: number): Promise<void> => { await t.kapat(e); await yer(e, saglam); };

  // İşin (ya da verilen partisinin) sıradaki operasyonları OP 10'un istasyonuna alınır: parça fasona oradan gönderilmişti.
  const ilkIstasyona = async (e: Emir, isi = e.id): Promise<{ konum: number; istasyon: number }> => {
    const ilk = await t.sonIstasyon(e, 10), kod = `DHY${String(isi)}`;
    const makine = await t.ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [kod, ilk.istasyon]);
    await t.o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [isi, makine, ilk.istasyon]);
    await t.o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [isi, ilk.istasyon]);
    return ilk;
  };
  test('6 parça istasyondayken 3 sağlam, 1 hurda, 6 sağlam: kabulde parça kalmaz', async () => {
    const e = await kur(6);
    await t.say(e, 3);
    await t.hurda(e, 1);
    await yer(e, 5, 4);
    await t.say(e, 2);
    await yer(e, 5, 4);
    await t.say(e, 1);
    await yer(e, 6, 3);
    await t.say(e, 3);
    await bitti(e, 9);
  });

  test('hurda en başta, en sonda ya da bütün parça istasyondayken girilince de yer doğrudur', async () => {
    const bas = await kur(6);
    await t.hurda(bas, 1);
    await t.say(bas, 9);
    await bitti(bas, 9);
    const son = await kur(6);
    await t.say(son, 9);
    await t.hurda(son, 1);
    await bitti(son, 9);
    const hepsi = await kur(10);
    await t.say(hepsi, 3);
    await t.hurda(hepsi, 1);
    await t.say(hepsi, 6);
    await bitti(hepsi, 9);
  });

  test('kabulden düşen hurda istasyondakini azaltmaz', async () => {
    const e = await kur(4);
    await t.say(e, 4);
    await t.hurda(e, 2);
    await yer(e, 4, 4);
    await t.istasyona(e, 1);
    await t.say(e, 1);
    await yer(e, 5, 3);
    await t.say(e, 3);
    await bitti(e, 8);
  });

  test('geri alınan hurdanın parçası istasyonda sayılır', async () => {
    const e = await kur(6);
    await t.say(e, 3);
    await t.hurda(e, 2);
    await t.hurda(e, -1);
    await yer(e, 5, 4);
    await t.say(e, 2);
    await yer(e, 5, 4);
    await t.say(e, 4);
    await bitti(e, 9);
  });

  test('istasyondan elle fire çıkan parça da oradan düşülür', async () => {
    const e = await kur(6);
    await t.say(e, 3);
    await t.fire(e, (await t.sonIstasyon(e)).konum, 1);
    await t.say(e, 6);
    await t.hurda(e, 1);
    await bitti(e, 9);
  });

  for (const sonra of [false, true]) test(`hatalı ayrılıp hurda olan parça da istasyondan çıkmıştır (karar ${sonra ? 'sayımdan sonra' : 'araya girer'})`, async () => {
    const e = await kur(5);
    await t.say(e, 3);
    const h = await t.hatali(e.id, 2);
    if (!sonra) await t.karar(h, 'hurda', { adet: 2, beklenenAdet: 2 });
    await t.say(e, 5);
    if (sonra) await t.karar(h, 'hurda', { adet: 2, beklenenAdet: 2 });
    await bitti(e, 8);
  });

  test('hatalı ayrılıp kabul edilen parçadan sonra da kabulde parça kalmaz', async () => {
    const e = await kur(5);
    await t.say(e, 3);
    await t.karar(await t.hatali(e.id, 2), 'kabul', { adet: 2, beklenenAdet: 2 });
    await t.say(e, 5);
    await bitti(e, 10);
  });

  test('yeniden işlemede bir kısmı hurda olan parça istasyondan bir kez düşülür', async () => {
    const e = await kur(6);
    await t.say(e, 2);
    const h = await t.hatali(e.id, 3);
    await t.karar(h, 'rework', { beklenenAdet: 3 });
    const kol = await t.kolBaslat(h.kol, e);
    await t.hurda(kol, 2);
    await t.say(kol, 1);
    await t.kapat(kol);
    await t.kolAdimi(h.kol, e, 1);
    await t.say(e, 5);
    await bitti(e, 8);
  });

  test('yeniden işlenen parti açıkken ana iş sayılır, partinin bir kısmı hurdadır: ikisi de yerini doğru düşer', async () => {
    const e = await kur(7);
    await t.say(e, 2);
    const h = await t.hatali(e.id, 3);
    await t.karar(h, 'rework', { beklenenAdet: 3 });
    const kol = await t.kolBaslat(h.kol, e);
    await t.hurda(kol, 1);
    await t.say(e, 3);
    await t.hurda(kol, 1);
    await t.say(kol, 1);
    await t.kapat(kol);
    await t.kolAdimi(h.kol, e, 1);
    await t.say(e, 2);
    await bitti(e, 8);
  });

  test('yeniden işlenen partiden yeniden ayrılıp hurda olan parça da istasyondan bir kez düşülür', async () => {
    const e = await kur(6);
    await t.say(e, 2);
    const h = await t.hatali(e.id, 3);
    await t.karar(h, 'rework', { beklenenAdet: 3 });
    const kol = await t.kolBaslat(h.kol, e);
    await t.say(kol, 3);
    await t.kapat(kol);
    await t.kolBaslat(h.kol, e);
    await t.say(kol, 1);
    await t.karar(await t.hatali(kol.id, 2), 'hurda', { adet: 2, beklenenAdet: 2 });
    await t.kapat(kol);
    await t.say(e, 5);
    await bitti(e, 8);
  });

  test('yeniden işlenen partinin kendi adıyla getirdiği parça ana işin istasyondaki payını azaltmaz', async () => {
    const e = await kur(4);
    const h = await t.hatali(e.id, 3);
    await t.karar(h, 'rework', { beklenenAdet: 3 });
    const kol = await t.kolBaslat(h.kol, e);
    await t.istasyona({ ...e, id: h.kol }, 3);
    await t.hurda(kol, 1);
    await t.say(kol, 2);
    await t.kapat(kol);
    await t.kolAdimi(h.kol, e, 2);
    await yer(e, 6, 3);
    await t.say(e, 4);
    await yer(e, 6, 3);
    await t.say(e, 3);
    await bitti(e, 9);
  });

  test('yeniden işlenen parti getirdiğini sayıp ana işin parçasını hurdaya çıkarır: ana iş o parçayı istasyonda aramaz', async () => {
    const e = await kur(4);
    const h = await t.hatali(e.id, 3);
    await t.karar(h, 'rework', { beklenenAdet: 3 });
    await t.kolAdimi(h.kol, e, 3);
    const kol = { ...e, id: h.kol, adet: 0 };
    await t.istasyona(kol, 2);
    await t.kolBaslat(h.kol, e);
    await t.say(kol, 2);
    await t.hurda(kol, 1);
    await yer(e, 5, 4);
    await t.say(e, 5);
    await yer(e, 7, 2);
    await t.kapat(kol);
    await t.say(e, 2);
    await bitti(e, 9);
  });

  test('yeniden işlenen partinin başka istasyonda saydığı, ana işin istasyondaki payını azaltmaz', async () => {
    const e = await kur(4);
    const h = await t.hatali(e.id, 3);
    await t.karar(h, 'rework', { beklenenAdet: 3 });
    await t.kolAdimi(h.kol, e, 3);
    const kol = { ...e, id: h.kol, adet: 0 }, ilk = await ilkIstasyona(e, h.kol);
    await t.teslimEt(kol, { istasyonId: ilk.istasyon }, 2);
    await t.baslat(kol);
    await t.say(kol, 2);
    await yer(e, 6, 4);
    await t.say(e, 5);
    await yer(e, 7, 3);
    await t.say(kol, 1);
    await t.kapat(kol);
    await t.say(e, 2);
    await bitti(e, 10);
  });

  test('son operasyon ilk operasyonun istasyonundaysa hurda sayılmamış parçadan, kabuldekinden düşer', async () => {
    const e = await t.hazir();
    await ilkIstasyona(e);
    await t.istasyona(e, 4);
    await t.baslat(e);
    await t.say(e, 4);
    await t.hurda(e, 1);
    await yer(e, 4, 5);
    await t.say(e, 5);
    await bitti(e, 9);
  });

  test('hepsi hatalı ayrılan parçanın tekrarı başka istasyonda sayılır: hurda önceki istasyonda kalandan düşer', async () => {
    const e = await kur(10), eski = await t.sonIstasyon(e);
    await t.karar(await t.hatali(e.id, 10), 'rework', { beklenenAdet: 10 });
    const yeni = await ilkIstasyona(e);
    await t.baslat(e);
    await t.say(e, 10);
    await t.kapat(e);
    const yerleri = async (yenide: number, eskide: number): Promise<void> => {
      const l = await t.o().vt.sorgu<{ konum: number; m: number }>('SELECT konum_id AS konum, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id = $2 GROUP BY 1 HAVING sum(miktar) <> 0', [e.malzeme, e.parti]);
      assert.deepEqual([yeni.konum, eski.konum].map((k) => l.find((x) => x.konum === k)?.m ?? 0), [yenide, eskide]);
    };
    await t.baslat(e);
    await t.say(e, 3);
    await yerleri(3, 7);
    await t.hurda(e, 2);
    await yerleri(3, 5);
    await t.say(e, 5);
    await yerleri(8, 0);
  });

  test('bölünen işte bir partinin hurdası ötekinin parçasının yerini değiştirmez', async () => {
    const e = await t.hazir();
    await t.istasyona(e, 6);
    const [a, b] = await t.bolunmus(e, [5, 5]);
    for (const k of [a!, b!]) { await t.ayriTezgah(k); await t.baslat(k); }
    await t.say(a!, 2);
    await t.hurda(b!, 2);
    await t.say(a!, 3);
    await t.say(b!, 3);
    await t.kapat(a!);
    await t.kapat(b!);
    await yer(e, 8);
  });
});
