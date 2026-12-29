import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { donenParcaOrtami } from './donen-parca-ortak.test.ts';

// 5564: istasyondan depoya giden bitmiş parça sonraki sayımda ya da kararda istasyona geri yazılmaz; ayrılan partinin bitirdiği de bitmiştir. Emir 10 adettir.
// ist: istasyona al; raf: sayılmamış dönüşü kabulden rafa; ayır: hatalı ayır; depo: istasyondan depoya. Veriler uydurmadır (ORN-).
// depo2: ikinci depoya; geri: depodan istasyona; taşı: ilk depodan ikinciye; yol: depoya gönder, teslim alma ('al' alır); rafyol: aynısı kabuldeki sayılmamış dönüşle;
// bekler: karar bekleyen sayım.
type Karar = 'kabul' | 'rework' | 'sartli_kabul';
type Adim = [ne: 'ist' | 'raf' | 'say' | 'bekler' | 'hurda' | 'ayır' | 'raf2' | 'depo' | 'depo2' | 'geri' | 'taşı' | 'yol' | 'rafyol', adet: number] | Karar | 'al' | 'onay' | 'ret';
const DIZILER: [ad: string, depo: number, istasyon: number, dizi: Adim[]][] = [
  ['kabul, 1 depoya', 1, 6, [['ist', 6], ['hurda', 3], ['ayır', 4], 'kabul', ['depo', 1], ['say', 3]]],
  ['yeniden işle, 1 depoya', 1, 6, [['ist', 6], ['hurda', 3], ['ayır', 4], 'rework', ['depo', 1], ['say', 3]]],
  ['kabul, 2 depoya', 2, 5, [['ist', 6], ['hurda', 3], ['ayır', 4], 'kabul', ['depo', 2], ['say', 3]]],
  ['kabul, hepsi depoya', 4, 3, [['ist', 6], ['hurda', 3], ['ayır', 4], 'kabul', ['depo', 4], ['say', 1], ['say', 2]]],
  ['sayım, 2 depoya, sonra kabul', 2, 8, [['ist', 6], ['say', 3], ['ayır', 4], ['depo', 2], 'kabul', ['say', 3]]],
  ['sayım, 2 depoya, sonra yeniden işle', 2, 8, [['ist', 6], ['say', 3], ['ayır', 4], ['depo', 2], 'rework', ['say', 3]]],
  ['kabulde parça yokken kabul', 2, 8, [['ist', 10], ['say', 3], ['ayır', 4], ['depo', 2], 'kabul', ['say', 3]]],
  ['kabulde parça yokken yeniden işle', 2, 8, [['ist', 10], ['say', 3], ['ayır', 4], ['depo', 2], 'rework', ['say', 3]]],
  ['sonradan hurda', 1, 5, [['ist', 6], ['hurda', 3], ['ayır', 4], 'kabul', ['depo', 1], ['hurda', 1], ['say', 2]]],
  ['azaltıp yeniden sayma', 1, 6, [['ist', 6], ['hurda', 3], ['ayır', 4], 'kabul', ['depo', 1], ['say', 3], ['say', -3], ['say', 3]]],
  ['bitmeden önce, hepsi istasyonda', 1, 6, [['ist', 10], ['hurda', 3], ['ayır', 4], 'kabul', ['depo', 1], ['say', 3]]],
  ['iki parti ayrılır, ikincisi beklerken depoya', 1, 6, [['ist', 6], ['hurda', 3], ['ayır', 2], ['ayır', 2], 'kabul', ['depo', 1], ['say', 3], 'kabul']],
  ['iki depoya', 2, 5, [['ist', 6], ['hurda', 3], ['ayır', 4], 'kabul', ['depo', 1], ['depo2', 1], ['say', 3]]],
  ['iki depoya, sayılmamışı ikincide', 2, 8, [['ist', 6], ['raf2', 2], ['ayır', 2], 'kabul', ['depo', 1], ['depo2', 1], ['say', 8]]],
  ['depoya giden oradan başka depoya geçmiş', 1, 6, [['ist', 6], ['hurda', 3], ['ayır', 4], 'kabul', ['depo', 1], ['taşı', 1], ['say', 3]]],
  ['depoya giderken yolda', 1, 6, [['ist', 6], ['hurda', 3], ['ayır', 4], 'kabul', ['yol', 1], ['say', 3], 'al']],
  ['depodan geri gelmiş', 1, 6, [['ist', 6], ['hurda', 3], ['ayır', 4], 'kabul', ['depo', 1], ['geri', 1], ['say', 3], ['depo', 1]]],
  ['karar bekleyen sayım, onay', 1, 9, [['ist', 6], ['ayır', 2], 'kabul', ['bekler', 3], ['depo', 1], 'onay', ['say', 5]]],
  ['karar bekleyen sayım, ret', 1, 9, [['ist', 6], ['ayır', 2], 'kabul', ['bekler', 3], ['depo', 1], 'ret', ['say', 5]]],
  ['şartlı kabul', 1, 6, [['ist', 6], ['hurda', 3], ['ayır', 4], 'sartli_kabul', ['depo', 1], ['say', 3]]],
  ['iki parti, depodakinin hepsi başka depoya', 3, 7, [['ist', 6], ['ayır', 4], ['ayır', 2], 'kabul', ['depo', 3], ['taşı', 3], 'kabul', ['say', 4]]],
  ['iki parti yeniden işle, depodakinin hepsi başka depoya', 3, 7, [['ist', 6], ['ayır', 4], ['ayır', 2], 'rework', ['depo', 3], ['taşı', 3], 'rework', ['say', 4]]],
  ['depodakinin biri başka depoya, sonra ana iş sayar', 7, 3, [['ist', 6], ['say', 7], ['depo', 7], ['taşı', 1], ['say', 3]]],
  // Sonradan çıkan hurda istasyonda duran sayılmamıştandır, depodaki bitmişten düşmez.
  ['kabul edilen depoda, ana işte hurda', 6, 2, [['ist', 10], ['ayır', 6], 'kabul', ['depo', 6], ['hurda', 2], ['say', 2]]],
  ['yeniden işlenen depoda, ana işte hurda', 6, 2, [['ist', 10], ['ayır', 6], 'rework', ['depo', 6], ['hurda', 2], ['say', 2]]],
  ['kabul edilen iki depoda, ana işte hurda', 6, 2, [['ist', 6], ['ayır', 6], 'kabul', ['depo', 6], ['taşı', 2], ['hurda', 2], ['say', 2]]],
  // Sayılmamış dönüş yoldayken sayılır: yerine depodaki bitmiş parça alınmaz, kol bitirmiş olsa da.
  ['kabul edilen depoda, sayılmamışı yolda', 8, 2, [['ist', 6], ['rafyol', 4], ['ayır', 4], 'kabul', ['depo', 4], ['say', 6], 'al']],
  ['yeniden işlenen depoda, sayılmamışı yolda', 8, 2, [['ist', 6], ['rafyol', 4], ['ayır', 4], 'rework', ['depo', 4], ['say', 6], 'al']],
  // Rafa kaldırılmış, sayılmamış dönüş alınmaya devam eder.
  ['sayılmamışı rafta', 0, 10, [['ist', 4], ['raf', 6], ['say', 4], ['say', 6]]],
  ['sayılmamışı rafta, bitmişi yanında', 1, 9, [['ist', 4], ['raf', 6], ['say', 4], ['depo', 1], ['say', 6]]],
  ['sayılmamışı rafta, kolun bitirdiği yanında', 1, 9, [['ist', 6], ['raf', 2], ['ayır', 2], 'kabul', ['depo', 1], ['say', 8]]],
];
for (const lotlu of [false, true]) describe(`depoya alınmış bitmiş parça (üretim lotu ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 300_000 }, () => {
  const t = donenParcaOrtami(lotlu ? 'stok_donen_depo_biten_l' : 'stok_donen_depo_biten');
  let raf = 0, raf2 = 0;
  before(async () => {
    if (lotlu) await t.o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true'::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [(await t.kisi('yonetici')).id]);
    raf = await t.ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'DBITEN', 'depo_zemini' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id::int AS id");
    raf2 = await t.ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'DBITEN2', 'depo_zemini' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id::int AS id");
  });
  for (const [ad, depo, istasyon, dizi] of DIZILER) test(ad, async () => {
    const e = await t.hazir(), iz: string[] = [], ayrilan: { kayit: number; kol: number; adet: number }[] = [], istasyondan = (await t.sonIstasyon(e)).konum;
    let basladi = false, yolda: (() => Promise<void>) | null = null;
    const karar = async (k: Karar): Promise<void> => {
      const h = ayrilan.shift()!;
      await t.karar(h, k as 'kabul', k === 'rework' ? { beklenenAdet: h.adet } : { adet: h.adet, beklenenAdet: h.adet });
      if (k === 'rework') for (let i = 0; i < 2; i += 1) await t.kolAdimi(h.kol, e, h.adet);
    };
    for (const x of dizi) {
      const [ne, n] = typeof x === 'string' ? [x, 0] as const : x;
      if (!basladi && !['ist', 'raf', 'raf2'].includes(ne)) { basladi = true; await t.baslat(e); }
      switch (ne) {
        case 'ist': await t.istasyona(e, n); break;
        case 'raf': case 'raf2': await t.teslimEt(e, { konumId: ne === 'raf' ? raf : raf2 }, n); break;
        case 'say': await t.say(e, n); break;
        case 'bekler': await t.o().vt.tx(async (db) => emirSayim(db, await t.kisi('operator'), e.id, sayimGovdesi.parse({ tur: 'saglam', adet: n }), { ilkParca: 'gerekmez', kararBekliyor: true })); break;
        case 'onay': case 'ret': await t.o().vt.tx(async (db) => kararliSayimiSonuclandir(db, (await t.kisi('yonetici')).id, e.id, ne)); break;
        case 'hurda': await t.hurda(e, n); break;
        case 'ayır': ayrilan.push({ ...await t.hatali(e.id, n), adet: n }); break;
        case 'depo': case 'depo2': await (await t.yolla(e, istasyondan, { konumId: ne === 'depo' ? raf : raf2 }, n))(); break;
        case 'yol': yolda = await t.yolla(e, istasyondan, { konumId: raf }, n); break;
        case 'rafyol': {
          const y = (await t.o().sahip.tek<{ konum: number; statu: number | null }>("SELECT konum_id AS konum, statu_id AS statu FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.parti_id = $2 AND k.tur = 'kabul' AND b.miktar > 0", [e.malzeme, e.parti]))!;
          yolda = await t.yolla(e, y.konum, { konumId: raf }, n, y.statu);
          break;
        }
        case 'al': await yolda!(); break;
        case 'geri': await (await t.yolla(e, raf, { istasyonId: (await t.sonIstasyon(e)).istasyon }, n))(); break;
        case 'taşı': await (await t.yolla(e, raf, { konumId: raf2 }, n))(); break;
        case 'kabul': case 'rework': case 'sartli_kabul': await karar(ne); break;
      }
      iz.push(`${ne}${String(n)} ${JSON.stringify(await t.stokta(e))}`);
    }
    await t.kapat(e);
    iz.push(`kapat ${JSON.stringify(await t.stokta(e))}`);
    assert.deepEqual(await t.stokta(e), { ...(depo > 0 ? { depo_zemini: depo } : {}), istasyon }, iz.join(' | '));
  });
  test('ayrılan partinin sayımı depodakinden aza inip yeniden artar', async () => {
    const e = await t.hazir();
    await t.istasyona(e, 10);
    await t.baslat(e);
    const h = await t.hatali(e.id, 4);
    await t.karar(h, 'rework', { beklenenAdet: 4 });
    await t.kolAdimi(h.kol, e, 4);
    const k = await t.kolBaslat(h.kol, e);
    await t.say(k, 4);
    await (await t.yolla(e, (await t.sonIstasyon(e)).konum, { konumId: raf }, 3))();
    await t.say(k, -2);
    await t.say(k, 2);
    await t.say(e, 6);
    await t.kapat(k);
    await t.kapat(e);
    assert.deepEqual(await t.stokta(e), { depo_zemini: 3, istasyon: 7 });
  });
  // Kolun bitirdiği üst işin adıyla depoya gider; ana işin karar bekleyen sayımı istasyonda kalan parçayı bekleyene çevirir, yeri aynı kalsa da.
  test('kabul edilenin bir kısmı depodayken karar bekleyen sayımın hepsi istasyonda bekler', async () => {
    const e = await t.hazir();
    await t.istasyona(e, 6);
    await t.baslat(e);
    await t.hurda(e, 3);
    const h = await t.hatali(e.id, 4);
    await t.karar(h, 'kabul', { adet: 4, beklenenAdet: 4 });
    await (await t.yolla(e, (await t.sonIstasyon(e)).konum, { konumId: raf }, 1))();
    await t.o().vt.tx(async (db) => emirSayim(db, await t.kisi('operator'), e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 3 }), { ilkParca: 'gerekmez', kararBekliyor: true }));
    const bekleyen = await t.o().vt.sorgu<{ tur: string; m: number }>("SELECT k.tur, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.kalite_durumu = 'karar_bekliyor' GROUP BY 1 HAVING sum(b.miktar) <> 0", [e.malzeme]);
    assert.deepEqual(bekleyen, [{ tur: 'istasyon', m: 3 }]);
    assert.deepEqual(await t.stokta(e), { depo_zemini: 1, istasyon: 6 });
  });
});
