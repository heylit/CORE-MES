import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istasyonLotKarari } from './disari.ts';
import { type Ayrilan, hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5728: her hatalı ayırma payını ayrı yukarı yuvarlar. Verilen malzeme bütün işin tek seferdeki ihtiyacına yetiyorsa kalanın sayımı durmaz, uyarmaz
// ve stoğu eksiye düşürmez; bir binde bile az verilmişse uyarır. Aynı dizi iki yönde de koşar. Veriler uydurmadır.
type Karar = 'kabul' | 'sartli_kabul' | 'hurda' | 'red' | 'rework';
type Adim = { say: number } | { ayir: number } | { karar: Karar; kacinci: number };
type Sonuc = { uyari: string[]; eksi: number };
describe('5728: hatalı parça ayrılmış işte yuvarlama', { timeout: 280_000 }, () => {
  const t = hataliElleOrtami('stok_hatali_yuvarlama', { lotlu: true });
  const ihtiyac = (adet: number, birim: string): number => Math.ceil(adet * Number(birim) * 1000 - 1e-6);
  const eksiler = async (malzeme: number): Promise<number> => (await t.o().sahip.tek<{ m: number }>('SELECT COALESCE(round(sum(miktar) * 1000), 0)::int AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [malzeme]))!.m;
  const partisi = async (malzeme: number): Promise<number> => (await t.o().sahip.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [malzeme]))!.p;
  const ayir = async (emir: number, adet: number): Promise<{ h: Ayrilan; uyari: string | null }> => {
    const c = await t.istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean; uyari: string | null }>('operator', 'POST', `/uretim-emirleri/${String(emir)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { h: { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi }, uyari: c.govde.uyari };
  };
  // Elde kalan yetmezse eksik, ayırma anında da söylenebilir (-H'nin payı ayrılamaz).
  const eksikMi = (u: string): boolean => /eksik|yetmiyor|boşta/.test(u);
  const eksikler = (): string[] => t.uyarilar.splice(0).filter(eksikMi);
  // İlk parça başlatmayla sayılır.
  const uygula = async (emir: number, malzeme: number, adimlar: readonly Adim[]): Promise<Sonuc> => {
    t.uyarilar.splice(0);
    t.kanalSec('terminal');
    await t.basla(emir);
    const ayrilan: Ayrilan[] = [], uyari: string[] = [];
    let eksi = 0;
    for (const a of adimlar) {
      if ('say' in a) await t.sayimYaz(emir, a.say);
      else if ('ayir' in a) { const c = await ayir(emir, a.ayir); ayrilan.push(c.h); if (c.uyari !== null && eksikMi(c.uyari)) uyari.push(c.uyari); }
      else await t.karar(ayrilan[a.kacinci]!, a.karar);
      uyari.push(...eksikler());
      eksi = Math.min(eksi, await eksiler(malzeme));
    }
    return { uyari, eksi };
  };
  const kos = async (birim: string, adet: number, az: number, adimlar: readonly Adim[]): Promise<Sonuc & { ham: number }> => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: birim, adet, stok: ((ihtiyac(adet, birim) - az) / 1000).toFixed(3) });
    return { ...await uygula(x.id, x.ham, adimlar), ham: Math.round(await t.toplam(x.ham) * 1000) };
  };
  const ikiYonde = async (birim: string, adet: number, adimlar: readonly Adim[], not = ''): Promise<void> => {
    const tam = await kos(birim, adet, 0, adimlar);
    assert.deepEqual([tam.uyari, tam.eksi], [[], 0], `${not} tamken`);
    for (const az of [1, 2]) {
      const r = await kos(birim, adet, az, adimlar);
      assert.ok(r.uyari.length > 0, `${not} ${String(az)} binde az: uyarmalı`);
    }
  };
  const DIZILER: [string, number, Adim[]][] = [
    ['bir ayırma, kalan tek seferde', 9, [{ ayir: 1 }, { say: 7 }]],
    ['iki ayrı ayırma', 9, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }]],
    ['tek ayırmada iki parça', 9, [{ ayir: 2 }, { say: 6 }]],
    ['üç ayırma sayımların arasında', 9, [{ say: 1 }, { ayir: 1 }, { say: 2 }, { ayir: 1 }, { ayir: 1 }, { say: 1 }, { say: 1 }]],
    ['ret verilmiş', 9, [{ ayir: 1 }, { ayir: 1 }, { karar: 'red', kacinci: 0 }, { say: 6 }]],
    ['biri kabul, biri ret, biri bekler', 9, [{ ayir: 1 }, { ayir: 1 }, { ayir: 1 }, { karar: 'kabul', kacinci: 0 }, { karar: 'red', kacinci: 1 }, { say: 5 }]],
    ['biri şartlı, biri bekler', 9, [{ ayir: 1 }, { ayir: 1 }, { karar: 'sartli_kabul', kacinci: 0 }, { say: 6 }]],
    ['biri hurda, biri bekler', 9, [{ ayir: 1 }, { ayir: 1 }, { karar: 'hurda', kacinci: 0 }, { say: 6 }]],
    ['karar sayımdan sonra', 9, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }, { karar: 'kabul', kacinci: 0 }, { karar: 'hurda', kacinci: 1 }]],
  ];
  for (const birim of ['1.3333', '0.0175', '2.1234', '0.0005', '1.25']) for (const [ad, adet, adimlar] of DIZILER) test(`${birim} kg, ${ad}: tamken temiz, azken uyarır`, () => ikiYonde(birim, adet, adimlar));

  // Verilen malzeme çoğalmaz, azalmaz: hurda olmayan dizide işlenen, ayrılan ve kalan toplamı verilendir.
  test('0,001 kaybolmaz', async () => {
    for (const birim of ['1.3333', '0.0175']) assert.equal((await kos(birim, 9, 0, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }, { karar: 'red', kacinci: 0 }])).ham, ihtiyac(9, birim));
  });

  test('yeniden işlemeye giden parça', async () => {
    const son: Adim[] = [{ ayir: 1 }, { ayir: 1 }, { karar: 'rework', kacinci: 0 }, { say: 5 }, { ayir: 1 }];
    assert.equal((await kos('1.3333', 9, 0, son)).uyari.length, 0, 'son hatalı kalan malzemeyi alır (5753)');
    assert.ok((await kos('1.3333', 9, 1, son)).uyari.length > 0, '1 gram azken uyarır');
    assert.equal((await kos('1.3333', 9, 0, son.map((a) => ('karar' in a ? { ...a, karar: 'kabul' as const } : a)))).uyari.length, 0);
    // Bilinen sınır (5728/KOD.md): yeniden işlenen parça sayılana kadar bu hesapta yarımdır, 1 gram eksik söylenmez. Bugünkü değer.
    const az: Adim[] = [{ ayir: 1 }, { ayir: 2 }, { say: 1 }, { say: 2 }, { karar: 'rework', kacinci: 1 }, { karar: 'kabul', kacinci: 0 }, { say: 1 }];
    assert.deepEqual([(await kos('1.3333', 8, 1, az)).uyari.length, (await kos('1.3333', 8, 2, az)).uyari.length > 0], [0, true]);
  });
  // Adıma takılan malzeme (13 parça, her birine 1,3846 kg; verilen 18 kg): en sonda ayrılana kalan verilir, artık ve eksik kalmaz.
  test('takılan malzemede en son hatalı', async () => {
    t.kanalSec('ret');
    const x = await t.kur({ adet: 13, stok: '13', adimlar: [{ op: 10, ham: '1', ikinci: '1.3846' }, { op: 20 }, { op: 30 }] });
    const s = await uygula(x.id, x.ikinci, [{ ayir: 1 }, { ayir: 1 }, { say: 9 }, { ayir: 1 }]);
    const duran = await t.o().sahip.sorgu<{ k: string; n: number }>('SELECT kalite_durumu AS k, count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1', [x.ikinci]);
    assert.deepEqual([s, duran], [{ uyari: [], eksi: 0 }, [{ k: 'karar_bekliyor', n: 3 }]]);
  });

  // Lotu reddedilip bölünen işte hatalı parça kırmızıdan ayrılır (5625): kalan da kırmızıda aranır, 5,333 kg kalan dört parçanın 5,334 kg'ını karşılar.
  test('reddedilip bölünen işte en son ayrılan, kırmızıda kalanı alır', async () => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: '12.000' });
    await t.basla(x.id);
    await t.sayimYaz(x.id, 8);
    await t.bitir(x.id);
    const a = (await t.o().sahip.tek<{ id: number; sira: number; surum: number; ist: number }>(
      `SELECT a.id, a.sira, e.surum, k.istasyon_id AS ist FROM uretim_emri e JOIN uretim_emirleri_is_emri a ON a.uretim_emri_id = e.id AND a.op_no = 20, stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE e.id = $1 AND b.malzeme_id = $2 AND b.miktar > 0`, [x.id, x.ham]))!;
    await t.tx((db) => istasyonLotKarari(db, { uretimEmriId: x.id, isEmriId: a.id, istasyonId: a.ist, kisiId: t.yonetici(), adet: '9', karar: 'ret', lotNo: 'ORN-RET', redler: [] }));
    const c = await t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/bol`, { adimSira: a.sira, adet: 4, surum: a.surum, birlesmeOpNo: 30 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.hataliylaKolsuz(x.id, 5);
    await t.hataliylaKolsuz(c.govde.altEmirId, 4);
    assert.deepEqual(await t.o().sahip.sorgu("SELECT kalite_durumu AS k, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY id", [x.ham]), [{ k: 'karar_bekliyor', m: '6.667' }, { k: 'karar_bekliyor', m: '5.333' }]);
  });

  // 5735: reddedilen parça stoktan çıksa da payı bu işten ayrılmıştır.
  test('kırmızı parça stoktan çıktıktan sonra kalan sayılır', async () => {
    for (const az of [0, 1]) {
      t.kanalSec('ret');
      const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: ((12_000 - az) / 1000).toFixed(3) });
      await uygula(x.id, x.ham, [{ ayir: 1 }, { ayir: 1 }, { karar: 'red', kacinci: 0 }]);
      const s = (await t.o().sahip.tek<{ konum: number; parti: number; miktar: string }>("SELECT konum_id AS konum, parti_id::int AS parti, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ham]))!;
      const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ham, konumId: s.konum, partiId: s.parti, kaliteDurumu: 'red', miktar: s.miktar, cikisNedeni: 'fire', aciklama: 'ORN' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await t.sayimYaz(x.id, 6);
      assert.equal(eksikler().length, az, `${String(az)} binde az`);
    }
  });

  let z = 5728;
  const zar = (n: number): number => { z = (Math.imul(z, 1664525) + 1013904223) >>> 0; return Math.floor((z / 2 ** 32) * n); };
  for (let n = 0; n < 20; n += 1) {
    const birim = (['0.0175', '1.3333', '2.1234', '12.3456'] as const)[zar(4)]!, adet = 3 + zar(10), adimlar: Adim[] = [], acik: number[] = [];
    let kalan = adet - 1, ayirma = 0;
    while (kalan > 0) {
      const m = zar(4);
      if (m === 0 && ayirma < 4) { const a = 1 + zar(Math.min(2, kalan)); adimlar.push({ ayir: a }); acik.push(ayirma); ayirma += 1; kalan -= a; }
      else if (m === 1 && acik.length > 0) adimlar.push({ karar: (['kabul', 'hurda', 'red'] as const)[zar(3)]!, kacinci: acik.splice(zar(acik.length), 1)[0]! });
      else { const a = 1 + zar(Math.min(3, kalan)); adimlar.push({ say: a }); kalan -= a; }
    }
    test(`rastgele ${String(n)}: ${birim} kg, ${String(adet)} adet`, () => ikiYonde(birim, adet, adimlar, JSON.stringify(adimlar)));
  }

  for (const az of [0, 1]) test(`terminal dışında sayım ${az === 0 ? 'yazılır' : 'durur'}`, async () => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: az === 0 ? '12' : '11.999' });
    await t.basla(x.id);
    await ayir(x.id, 1); await ayir(x.id, 1);
    if (az === 0) await t.sayimYaz(x.id, 6); else await assert.rejects(t.sayimYaz(x.id, 6), t.eksikDer('eksik'));
    assert.equal(await eksiler(x.ham), 0);
    if (az !== 0) return;
    // Sayım geri alınıp yeniden yazılınca sonuç aynıdır.
    const once = await t.stok(x.ham);
    await t.sayimYaz(x.id, -6); await t.sayimYaz(x.id, 6);
    assert.deepEqual([await t.stok(x.ham), t.uyarilar.splice(0)], [once, []]);
  });

  test('sonda yazılan hurda stoğu eksiye düşürmez', async () => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: '12' });
    t.kanalSec('terminal');
    await t.basla(x.id);
    await ayir(x.id, 1); await ayir(x.id, 1);
    await t.sayimYaz(x.id, 5);
    await t.sayimYaz(x.id, 1, 'hurda');
    assert.deepEqual([eksikler(), await eksiler(x.ham)], [[], 0]);
  });

  test('yeniden işlemede ikinci kez ayrılan parça', async () => {
    for (const az of [0, 1]) {
      t.kanalSec('ret');
      const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: az === 0 ? '12' : '11.999' });
      t.kanalSec('terminal');
      await t.basla(x.id);
      const { h } = await ayir(x.id, 1); await ayir(x.id, 1);
      await t.karar(h, 'rework');
      await t.hataliylaKolsuz(h.kol, 1);
      await t.sayimYaz(x.id, 6);
      assert.equal(eksikler().length > 0, az === 1, String(az));
    }
  });

  // Takılan malzemenin kesri asıl malzemeninkinden farklıdır.
  for (const [a, b] of [['5', '0.0175'], ['1.3333', '1'], ['1.3333', '0.7077']] as const) test(`takılan malzeme: ${a} ve ${b} kg`, async () => {
    for (const az of [0, 1]) {
      t.kanalSec('ret');
      const x = await t.kur({ adet: 9, stok: (ihtiyac(9, a) / 1000).toFixed(3), adimlar: [{ op: 10, ham: a }, { op: 20, ikinci: b }, { op: 30 }] });
      const duran = Math.round(await t.toplam(x.ikinci) * 1000);
      const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ikinci, konumId: x.konum, partiId: await partisi(x.ikinci), miktar: ((duran - ihtiyac(9, b) + az) / 1000).toFixed(3), cikisNedeni: 'diger', aciklama: 'ORN', uretimEmriId: x.id });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await t.say(x.id, 9);
      const r = await uygula(x.id, x.ikinci, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }]);
      assert.equal(r.uyari.length > 0, az === 1, JSON.stringify([az, r]));
    }
  });

  // Partilere aşağı yuvarlanarak bölünür: bir binde kardeşte fazla durabilir.
  for (const elle of [null, '4']) for (const karar of elle === null ? [null, 'red', 'rework', 'hurda'] as const : [null, 'rework', 'hurda'] as const) for (const once of [0, 1]) test(`bölünmüş iş, ${elle === null ? '' : 'bir kısmı elle verilmiş, '}${karar ?? 'kararsız'}, ${once === 0 ? 'ilk' : 'son'} parti`, async () => {
    for (const az of [0, 2]) {
      t.kanalSec('ret');
      const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: az === 0 ? '12' : '11.998' });
      if (elle !== null) await t.verildi(x, elle);
      const [p, q] = await t.dagit(x.id, [5, 4]) as [number, number];
      const adimlar: Adim[] = [{ ayir: 1 }, { ayir: 1 }, ...(karar === null ? [] : [{ karar, kacinci: 0 }]), { say: 2 }], uyari: string[] = [];
      let eksi = 0;
      for (const e of once === 0 ? [p, q] : [q, p]) { const r = await uygula(e, x.ham, e === p ? adimlar : [{ say: 3 }]); uyari.push(...r.uyari); eksi = Math.min(eksi, r.eksi); }
      if (az === 0) assert.deepEqual([uyari, eksi], [[], 0]); else assert.ok(uyari.length > 0, 'azken uyarmalı');
    }
  });

  test('hepsi hatalı ayrılır: malzeme ayrılan paylarda durur', async () => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: '1.3333', adet: 3, stok: '4' });
    const r = await uygula(x.id, x.ham, [{ ayir: 1 }, { ayir: 1 }]);
    assert.deepEqual([r, await t.toplam(x.ham), await eksiler(x.ham)], [{ uyari: [], eksi: 0 }, 4, 0]);
  });
});
