import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { verilenOrtami } from './verilen-ortak.test.ts';

// 5023: malzemeyi çeken adım bitince ve eksik biten partide yeniden malzeme istenmez; adım yarımken bölünen iş; saat ekranının uyarısı.
// Ölçü [brüt, verilen, stoktan, alınacak]; 9 adet x 5 kg. K numaraları kabul maddeleridir. Veriler uydurmadır.
describe('5023 emre verilen: biten adım, eksik biten parti, yarım adımda bölme (gerçek PostgreSQL)', () => {
  const t = verilenOrtami(ellePayiOrtami('verilen_kapanis'));
  const { kur, say, basla, sayimYaz, bitir, dagit, kolAyir, istek, o, oku, satirlar, olcu } = t;
  const isEmri = async (id: number, op: number): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, op]))!.id;
  const bitisiGeriAl = async (id: number, op = 10): Promise<void> => {
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${id}/is-emirleri/${await isEmri(id, op)}/bitisi-geri-al`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  const elleKaldir = async (malzemeId: number, uretimEmriId: number): Promise<void> => {
    const statuId = (await o().sahip.tek<{ id: number }>('SELECT statu_id AS id FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [uretimEmriId, malzemeId]))!.id;
    const c = await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId, statuId, uretimEmriId, neden: 'Deneme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  test('K30: saat ekranı bütünüyle çekilen işte "Malzeme stoğu yetersiz" demez, gerçek eksikte der', async () => {
    const yetersiz = async (id: number): Promise<boolean> => {
      const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
      const uyarilar = (await oku<{ uyarilar: unknown[] }>('/saat/uyarilar')).uyarilar.map((u) => JSON.stringify(u));
      return uyarilar.some((u) => u.includes(no) && u.includes('Malzeme stoğu yetersiz'));
    };
    const k = await kur();
    await say(k.id, 9);
    assert.equal(await yetersiz(k.id), false, 'OP10 bitti');
    const e = await kur({ stok: '30' });
    assert.equal(await yetersiz(e.id), true, 'gerçek eksik');
    await basla(e.id); await sayimYaz(e.id, 3);
    const [a, b] = await dagit(e.id, [2, 3]) as [number, number];
    // İstasyondaki stok kullanılabilir sayılmaz.
    await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1) WHERE malzeme_id = $1 AND statu_id IS NULL", [e.ham]);
    assert.deepEqual([await yetersiz(a), await yetersiz(b)], [false, true], 'kalan 10 kg birine yeter, ötekine yetmez');
  });

  test('K31: fire payı adım sürerken durur, adım bitince kapanır, bitiş geri alınınca döner', async () => {
    const k = await kur({ stok: '60' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fire_payi_yuzde = 10 WHERE uretim_emri_id = $1 AND op_no = 10', [k.id]);
    await olcu(k, [50, 0, 50, 0]);
    await basla(k.id); await sayimYaz(k.id, 8);
    await olcu(k, [50, 45, 5, 0]);
    await sayimYaz(k.id, -1);
    await olcu(k, [50, 40, 10, 0]);
    await bitir(k.id);
    await olcu(k, [50, 40, 0, 0], 'adım bitti');
    await bitisiGeriAl(k.id);
    await olcu(k, [50, 40, 10, 0], 'bitiş geri alındı');
    const f = await kur({ stok: '45' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET fire_yuzde = 10 WHERE malzeme_no = $1', [f.ham]);
    await say(f.id, 9);
    await olcu(f, [49.5, 45, 0, 0], 'malzeme satırı fireli');
    const kol = await kolAyir(f.id, 2, 3);
    assert.deepEqual(await satirlar(f.ham, [f.id, kol]), { [f.id]: [49.5, 45, 0, 0] }, 'kol ayrıldı');
    const d = await kur({ stok: '45' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET fire_yuzde = 10 WHERE malzeme_no = $1', [d.ham]);
    await say(d.id, 9);
    const [a, b] = await dagit(d.id, [6, 3]) as [number, number];
    await say(a, 6);
    assert.deepEqual(await satirlar(d.ham, [d.id, a, b]), { [d.id]: [49.5, 45, 0, 0] }, 'dağıtıldı');
  });

  test('K31b: aynı malzeme başka adımda da isteniyorsa o kısım kalır', async () => {
    const k = await kur({ stok: '45' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET fire_yuzde = 10 WHERE malzeme_no = $1', [k.ham]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) VALUES ($1, $2, 2)', [await isEmri(k.id, 20), k.ham]);
    await say(k.id, 9);
    await olcu(k, [67.5, 45, 0, 18]);
  });

  test('K31c: elle kaldırılan ayrılan, adım bitse de yeniden istenir', async () => {
    const k = await kur();
    await say(k.id, 9);
    const kol = await kolAyir(k.id, 2, 3);
    await elleKaldir(k.ham, kol);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [45, 30, 0, 15] });
  });

  test('K32: eksik biten partinin bıraktığı malzeme yeniden istenmez', async () => {
    const k = await kur();
    await say(k.id, 9);
    const [a, b] = await dagit(k.id, [6, 3]) as [number, number];
    await say(a, 5); await say(a, 5);
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [a]))!.durum, 'bitti');
    assert.deepEqual(await satirlar(k.ham, [k.id, a, b]), { [k.id]: [45, 45, 0, 0] });
  });

  test('K32d: eksik biten partinin bitişi geri alınıp yeniden bitince bıraktığı bir kez sayılır (5098)', async () => {
    for (const gitti of [false, true]) {
      const k = await kur();
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [6, 3]) as [number, number];
      await say(a, 5); await say(a, 5);
      // Bıraktığı parça arada reddedilmişse geri gelmez; yine bırakılmış sayılır.
      if (gitti) await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'red' WHERE statu_id IS NOT NULL AND miktar > 0 AND malzeme_id = $1", [k.ham]);
      await bitisiGeriAl(a, 30);
      await bitir(a);
      assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [a]))!.durum, 'bitti');
      assert.deepEqual(await satirlar(k.ham, [k.id, a, b]), { [k.id]: [45, 45, 0, 0] }, gitti ? 'parça gitti' : 'parça duruyor');
      await elleKaldir(k.ham, b);
      const c = await oku<{ emirler: { emirId: number; hammadde: { malzemeNo: number; verilen: string }[] }[] }>(`/recete-rota/malzeme-ihtiyaci?emir=${k.id}`);
      const verilen = c.emirler.find((e) => e.emirId === k.id)!.hammadde.find((h) => h.malzemeNo === k.ham)!.verilen;
      assert.equal(Number(verilen), 30, 'kardeşin elle kaldırılanını örtmez');
    }
  });

  test('K32b: eksik biten partinin bıraktığı, kardeşin elle kaldırılan ayrılanını örtmez', async () => {
    const k = await kur();
    const [a, b] = await dagit(k.id, [6, 3]) as [number, number];
    await say(a, 6); await say(b, 3);
    await say(a, 6); await say(a, 2);
    assert.deepEqual((await satirlar(k.ham, [b]))[b], [15, 15, 0, 0]);
    await elleKaldir(k.ham, b);
    assert.deepEqual((await satirlar(k.ham, [b]))[b], [15, 0, 0, 15]);
  });

  test('K32c: eksik biten iş yeniden açılınca bırakılan malzeme boştaysa yine ayrılır, eksik sayılmaz (5098)', async () => {
    const k = await kur();
    await say(k.id, 9); await say(k.id, 9); await say(k.id, 6);
    await bitisiGeriAl(k.id, 30);
    await olcu(k, [45, 45, 0, 0]);
  });

  test('K33: ilk adım yarımken kol ayrılır', async () => {
    const k = await kur();
    await basla(k.id); await sayimYaz(k.id, 3);
    const kol = await kolAyir(k.id, 2, 3);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [45, 20, 25, 0] });
    await sayimYaz(k.id, 5); await bitir(k.id);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [45, 45, 0, 0] });
    const e = await kur();
    await basla(e.id); await sayimYaz(e.id, 3);
    const kol2 = await kolAyir(e.id, 1, 3);
    assert.deepEqual(await satirlar(e.ham, [e.id, kol2]), { [e.id]: [30, 20, 10, 0], [kol2]: [15, 0, 15, 0] });
  });

  test('K34: ilk adım yarımken dağıtılır; her parti kendi kalanını ister', async () => {
    const k = await kur();
    await basla(k.id); await sayimYaz(k.id, 3);
    const [a, b] = await dagit(k.id, [2, 3]) as [number, number];
    assert.deepEqual(await satirlar(k.ham, [k.id, a, b]), { [k.id]: [20, 20, 0, 0], [a]: [10, 0, 10, 0], [b]: [15, 0, 15, 0] });
    await say(a, 2); await say(b, 3);
    assert.deepEqual(await satirlar(k.ham, [k.id, a, b]), { [k.id]: [20, 20, 0, 0], [a]: [10, 10, 0, 0], [b]: [15, 15, 0, 0] });
  });

  test('K34b: fire paylı ilk adım yarımken dağıtılır; ana işin payı kendi adımı bitince kapanır', async () => {
    const k = await kur({ stok: '60' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET fire_yuzde = 10 WHERE malzeme_no = $1', [k.ham]);
    await basla(k.id); await sayimYaz(k.id, 3);
    const [a, b] = await dagit(k.id, [2, 3]) as [number, number];
    assert.deepEqual(await satirlar(k.ham, [k.id, a, b]), { [k.id]: [22, 20, 2, 0], [a]: [11, 0, 11, 0], [b]: [16.5, 0, 16.5, 0] });
    await bitir(k.id);
    assert.deepEqual((await satirlar(k.ham, [k.id]))[k.id], [22, 20, 0, 0]);
  });

  test('K35: kol ayrıldıktan sonra ana işin ilk adım sayımı azalır', async () => {
    const k = await kur();
    await basla(k.id); await sayimYaz(k.id, 8);
    const kol = await kolAyir(k.id, 2, 3);
    await sayimYaz(k.id, -2);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [45, 35, 10, 0] });
  });
});
