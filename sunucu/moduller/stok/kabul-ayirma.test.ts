import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';
import { bekleyenEmirler, bekleyenlereDagit, emirAcildiYansit } from './servis/uretim.ts';
import { ihtiyacaVerilen } from './servis/verilen.ts';
import * as sorgular from './sorgular.ts';

// 5028: mal kabul, gelen malzemeyi bekleyen işe yalnız gerçekten eksiği kadar ayırır; bölünmüş işte de. 9 adet x 5 kg.
// K numaraları kabul maddeleri, T numaraları bakışın test satırlarıdır. Veriler uydurmadır.
describe('5028 mal kabulde ayırma (gerçek PostgreSQL)', () => {
  const t = ellePayiOrtami('kabul_ayirma');
  const { kur, say, basla, sayimYaz, bitir, dagit, kolAyir, verildi, istek, o, tx, yonetici } = t;
  const iste = async (id: number): Promise<void> => { await tx((db) => sorgular.emirRezerveIstegiYaz(db, id, yonetici())); };
  // Depodan ayrılmış malzemesi olan ve mal kabulde bekleyen iş. İstasyondaki stok kullanılabilir sayılmaz.
  const isle = async (g: Parameters<typeof kur>[0] & { ayrilan?: string } = {}): Promise<Dizi> => {
    const { ayrilan = '45', ...ek } = g;
    const k = await kur(ek);
    await iste(k.id);
    if (ayrilan !== '0') await ayir(k, ayrilan);
    return k;
  };
  const ayir = (k: Dizi, miktar: string, id = k.id): Promise<void> => tx((db) => sorgular.rezerveArtir(db, { malzemeId: k.ham, statuId: null, uretimEmriId: id, miktar })) as Promise<unknown> as Promise<void>;
  const hamAyrilan = async (ham: number): Promise<Record<number, number>> => Object.fromEntries((await o().sahip.sorgu<{ e: number; m: number }>(
    'SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar > 0 ORDER BY 1', [ham])).map((x) => [x.e, x.m]));
  const kayitSayisi = async (ham: number): Promise<number> => (await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_rezerve_kaydi WHERE malzeme_id = $1 AND neden = 'Mal kabul'", [ham]))!.n;
  // Malzeme kartındaki bekleyenler listesi (K10) kabulde ayrılanla aynıdır. Döner: emir başına ayrılan.
  const kabul = async (ham: number, miktar = '60'): Promise<Record<number, number>> => {
    const liste = Object.fromEntries((await tx((db) => bekleyenEmirler(db, ham))).map((x) => [x.uretimEmriId, Number(x.bekleyen) / 1000]));
    const c = await istek<{ rezerveFisi?: { satirlar: { uretimEmriId: number; miktar: string }[] } | null }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ayrilan = Object.fromEntries((c.govde.rezerveFisi?.satirlar ?? []).map((x) => [x.uretimEmriId, Number(x.miktar)]));
    if (Object.values(liste).reduce((a, b) => a + b, 0) <= Number(miktar)) assert.deepEqual(ayrilan, liste, 'liste ile kabul');
    return ayrilan;
  };
  const isEmri = async (id: number, op: number): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, op]))!.id;
  const bitisiGeriAl = async (id: number, op: number): Promise<void> => {
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${id}/is-emirleri/${await isEmri(id, op)}/bitisi-geri-al`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const elleKaldir = async (ham: number, id: number): Promise<void> => {
    const statuId = (await o().sahip.tek<{ id: number }>('SELECT statu_id AS id FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND statu_id IS NOT NULL', [id, ham]))!.id;
    const c = await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: ham, statuId, uretimEmriId: id, neden: 'Deneme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const yarim = async (k: Dizi): Promise<void> => { await basla(k.id); await sayimYaz(k.id, 3); };

  test('K1 (T1): ilk adımı sayılmış ve bölünmüş işe yeniden malzeme ayrılmaz', async () => {
    const diziler: [string, (k: Dizi) => Promise<unknown>][] = [
      ['bölünmemiş', (k) => say(k.id, 9)],
      ['kol', async (k) => { await say(k.id, 9); return kolAyir(k.id, 2, 3); }],
      ['sürerken 4+2', async (k) => { await say(k.id, 9); await basla(k.id); await sayimYaz(k.id, 2); return dagit(k.id, [4, 2]); }],
      ['6+3', async (k) => { await say(k.id, 9); return dagit(k.id, [6, 3]); }],
      ['yarım adımda kol', async (k) => { await yarim(k); return kolAyir(k.id, 2, 3); }],
      ['ilk adımdan önce 6+3', (k) => dagit(k.id, [6, 3])],
    ];
    for (const [ne, bol] of diziler) {
      const k = await isle();
      await bol(k);
      assert.deepEqual(await kabul(k.ham), {}, ne);
      assert.equal(await kayitSayisi(k.ham), 0, ne);
    }
  });

  test('K2 (T2): gerçek eksik ayrılır, bölünmüşse eksiği olan partiye', async () => {
    const k = await isle({ stok: '35', ayrilan: '35' });
    await yarim(k);
    assert.deepEqual(await kabul(k.ham), { [k.id]: 10 });
    const e = await isle({ stok: '35', ayrilan: '35' });
    await yarim(e);
    const [a, b] = await dagit(e.id, [2, 3]) as [number, number];
    assert.deepEqual(await kabul(e.ham), { [a]: 4, [b]: 6 });
  });

  test('K3 (T3): gelen, üretmeyen ana işe değil gerçekten eksik işe gider', async () => {
    const k = await isle();
    await say(k.id, 9);
    await dagit(k.id, [6, 3]);
    const ikinci = await kur({ stok: '0' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $1 WHERE malzeme_no = $2', [k.ham, ikinci.ham]);
    await iste(ikinci.id);
    assert.deepEqual(await kabul(k.ham, '30'), { [ikinci.id]: 30 });
  });

  test('rezerve isteyen iptal edilmiş ya da bitmiş işe ayrılmaz', async () => {
    for (const [durum, alanlar] of [['iptal', 'iptal = now()'], ['bitti', 'baslama = now(), bitis = now(), saglam_adet = 0']] as const) {
      const k = await isle({ stok: '0', ayrilan: '0' });
      await o().sahip.sorgu(`UPDATE uretim_emri SET durum = '${durum}', ${alanlar} WHERE id = $1`, [k.id]);
      assert.deepEqual(await kabul(k.ham), {}, durum);
      assert.deepEqual(await hamAyrilan(k.ham), {}, durum);
    }
  });

  test('K4 (T4): elle verilen de karşılanmıştır', async () => {
    const k = await isle();
    await verildi(k, '10');
    await yarim(k);
    assert.deepEqual(await kabul(k.ham), {});
    const e = await isle();
    await verildi(e, '10');
    const [a] = await dagit(e.id, [5, 4]) as [number, number];
    await say(a, 5);
    assert.deepEqual(await kabul(e.ham), {});
  });

  test('aynı malzeme sonraki adımda da isteniyorsa yalnız o adımın karşılanmayanı ayrılır', async () => {
    const k = await isle({ stok: '55' });
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) VALUES ($1, $2, 2)', [await isEmri(k.id, 20), k.ham]);
    await verildi(k, '10');
    await say(k.id, 9);
    assert.deepEqual(await kabul(k.ham), { [k.id]: 8 });
  });

  test('K5 (T4): fire payı adım sürerken beklenir, bitince beklenmez, bitiş geri alınınca döner', async () => {
    const k = await isle({ stok: '60' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fire_payi_yuzde = 10 WHERE uretim_emri_id = $1 AND op_no = 10', [k.id]);
    const bekleyen = async (): Promise<number[]> => (await tx((db) => bekleyenEmirler(db, k.ham))).map((x) => Number(x.bekleyen) / 1000);
    await basla(k.id); await sayimYaz(k.id, 7);
    assert.deepEqual(await bekleyen(), [5]);
    await bitir(k.id);
    assert.deepEqual(await kabul(k.ham), {});
    await bitisiGeriAl(k.id, 10);
    assert.deepEqual(await bekleyen(), [5]);
  });

  test('K6 (T5): kaybolan işlenmiş parça için ham malzeme ayrılmaz; eksik ihtiyaçta görünür', async () => {
    const k = await isle();
    await say(k.id, 9);
    const kol = await kolAyir(k.id, 2, 3);
    await elleKaldir(k.ham, kol);
    assert.deepEqual(await kabul(k.ham), {}, 'kol');
    assert.equal((await tx((db) => ihtiyacaVerilen(db, [k.id])))[0]!.miktar, '30');
    const e = await isle();
    await say(e.id, 9);
    const [, b] = await dagit(e.id, [6, 3]) as [number, number];
    await elleKaldir(e.ham, b);
    assert.deepEqual(await kabul(e.ham), {}, 'dağıtılmış ana iş');
    const f = await isle();
    await say(f.id, 9);
    const [c] = await dagit(f.id, [6, 3]) as [number, number];
    await say(c, 6); await say(c, 2);
    await bitisiGeriAl(c, 30);
    assert.deepEqual(await kabul(f.ham), {}, 'kısa bitip yeniden açılan parti');
  });

  test('T6: aynı anda iki kabul, eksiği bir kez ayırır', async () => {
    const k = await isle({ stok: '0', ayrilan: '35' });
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) SELECT $1, id, 'serbest', 200, now() FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1", [k.ham]);
    let birak!: () => void;
    const kapi = new Promise<void>((r) => { birak = r; });
    let ayirdi!: () => void;
    const ayrildi = new Promise<void>((r) => { ayirdi = r; });
    const ilk = tx(async (db) => { await bekleyenlereDagit(db, yonetici(), [k.ham]); ayirdi(); await kapi; });
    await ayrildi;
    let pid = 0;
    const ikinci = tx(async (db) => { pid = (await db.tek<{ p: number }>('SELECT pg_backend_pid() AS p'))!.p; await bekleyenlereDagit(db, yonetici(), [k.ham]); });
    // İkincisi ayırma kilidinde beklerken birincisi yazar.
    for (let i = 0; i < 100; i += 1) {
      if (pid !== 0 && (await o().sahip.tek<{ v: boolean }>('SELECT EXISTS (SELECT 1 FROM pg_locks WHERE pid = $1 AND NOT granted) AS v', [pid]))!.v) break;
      await new Promise((r) => { setTimeout(r, 20); });
    }
    birak();
    await Promise.all([ilk, ikinci]);
    assert.deepEqual(await hamAyrilan(k.ham), { [k.id]: 45 });
  });

  test('T6: kabul ile sayım ve kabul ile dağıtma aynı anda: kilitlenme yok, ayrılan ihtiyacı aşmaz', async () => {
    for (const ne of ['sayım', 'dağıtma'] as const) {
      const k = await isle({ stok: '45', ayrilan: '35' });
      await yarim(k);
      await Promise.all([
        istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k.ham, miktar: '60' }] }).then((c) => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); }),
        ne === 'sayım' ? sayimYaz(k.id, 2) : dagit(k.id, [2, 3]),
      ]);
      const ayrili = (await o().sahip.tek<{ m: number }>('SELECT coalesce(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1', [k.ham]))!.m;
      assert.ok(ayrili <= 45, `${ne}: ${String(ayrili)}`);
    }
  });

  test('5117: sayılan işi bekleyen kabul malzemeyi kilitli tutmaz; ters malzeme sıralı iki kabul de birbirini beklemez', async () => {
    const [k, m] = [await isle({ stok: '0', ayrilan: '35' }), await isle({ stok: '0', ayrilan: '35' })];
    for (const x of [k, m]) await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) SELECT $1, id, 'serbest', 200, now() FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1", [x.ham]);
    let kabuller: Promise<unknown> | undefined;
    // Sayım önce işi, sonra malzemenin ayırma kilidini alır.
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [k.id]);
      kabuller = Promise.all([[k.ham, m.ham], [m.ham, k.ham]].map((l) => tx((d) => bekleyenlereDagit(d, yonetici(), l))));
      kabuller.catch(() => undefined);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      await sorgular.rezerveKilidi(db, k.ham);
    });
    await kabuller;
    assert.deepEqual([await hamAyrilan(k.ham), await hamAyrilan(m.ham)], [{ [k.id]: 45 }, { [m.id]: 45 }]);
  });

  test('T8: kol katıldıktan sonra bölünmemişle aynı', async () => {
    const k = await isle();
    await say(k.id, 9);
    const kol = await kolAyir(k.id, 2, 3);
    await say(kol, 3); await say(k.id, 6);
    assert.deepEqual(await kabul(k.ham), {});
  });

  test('T10, T11: ilk adım kısa biterse ya da hurda çıkarsa kalan istenmez; kısa biten yeniden açılınca istenir', async () => {
    const k = await isle({ stok: '35', ayrilan: '35' });
    await say(k.id, 7);
    assert.deepEqual(await kabul(k.ham), {});
    const e = await isle({ stok: '35', ayrilan: '35' });
    await say(e.id, 7);
    await bitisiGeriAl(e.id, 10);
    assert.deepEqual(await kabul(e.ham), { [e.id]: 10 });
    const h = await isle();
    await basla(h.id); await sayimYaz(h.id, 4); await sayimYaz(h.id, 2, 'hurda');
    assert.deepEqual(await kabul(h.ham), {});
  });

  test('K9 (T12): açılışta "Stoktan rezerve et" bütün ihtiyacı bir kez ayırır', async () => {
    const k = await kur({ stok: '0' });
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) SELECT $1, id, 'serbest', 100, now() FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1", [k.ham]);
    for (let i = 0; i < 2; i += 1) await tx((db) => emirAcildiYansit(db, { uretimEmriId: k.id, kisiId: yonetici(), stoktanRezerve: true }));
    assert.deepEqual(await hamAyrilan(k.ham), { [k.id]: 45 });
  });

  test('K11 (T14): kesirli birimde yuvarlamadan ayırma doğmaz', async () => {
    const k = await isle({ birAdet: '0.3333', stok: '3', ayrilan: '3' });
    await yarim(k);
    const kol = await kolAyir(k.id, 2, 3);
    assert.deepEqual(await kabul(k.ham), {}, String(kol));
    await sayimYaz(k.id, 5); await bitir(k.id);
    assert.deepEqual(await kabul(k.ham), {});
  });

  test('K12 (T14): sorgu sayısı bekleyen iş sayısıyla artmaz', async () => {
    const sayac = async (n: number): Promise<number> => {
      const ilk = await kur({ stok: '0' });
      const idler = [ilk.id];
      for (let i = 1; i < n; i += 1) {
        const k = await kur({ stok: '0' });
        await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $1 WHERE malzeme_no = $2', [ilk.ham, k.ham]);
        idler.push(k.id);
      }
      return tx(async (db) => {
        let sayi = 0;
        const sayan = new Proxy(db, { get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          return typeof d === 'function' && (ad === 'sorgu' || ad === 'tek') ? (...a: unknown[]) => { sayi += 1; return (d as (...x: unknown[]) => unknown).apply(h, a); } : d;
        } });
        assert.equal((await bekleyenEmirler(sayan, ilk.ham, new Set(idler))).length, n);
        return sayi;
      });
    };
    const iki = await sayac(2);
    assert.ok(iki > 0);
    assert.equal(await sayac(6), iki);
  });
});
