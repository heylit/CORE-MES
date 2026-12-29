import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { donenParcaOrtami } from './donen-parca-ortak.test.ts';

// 5564: istasyondan depoya giden bitmiş parça sonraki sayımda ya da kararda istasyona geri yazılmaz; ayrılan partinin bitirdiği de bitmiştir. Emir 10 adettir.
// ist: istasyona al; raf: sayılmamış dönüşü kabulden rafa; ayır: hatalı ayır; depo: istasyondan depoya. Veriler uydurmadır (ORN-).
type Adim = [ne: 'ist' | 'raf' | 'say' | 'hurda' | 'ayır' | 'depo', adet: number] | 'kabul' | 'rework' | 'kapat';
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
  // Rafa kaldırılmış, sayılmamış dönüş alınmaya devam eder.
  ['sayılmamışı rafta', 0, 10, [['ist', 4], ['raf', 6], ['say', 4], ['say', 6]]],
  ['sayılmamışı rafta, bitmişi yanında', 1, 9, [['ist', 4], ['raf', 6], ['say', 4], ['depo', 1], ['say', 6]]],
  ['sayılmamışı rafta, kolun bitirdiği yanında', 1, 9, [['ist', 6], ['raf', 2], ['ayır', 2], 'kabul', ['depo', 1], ['say', 8]]],
];
for (const lotlu of [false, true]) describe(`depoya alınmış bitmiş parça (üretim lotu ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 300_000 }, () => {
  const t = donenParcaOrtami(lotlu ? 'stok_donen_depo_biten_l' : 'stok_donen_depo_biten');
  let raf = 0;
  before(async () => {
    if (lotlu) await t.o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true'::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [(await t.kisi('yonetici')).id]);
    raf = await t.ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'DBITEN', 'depo_zemini' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id::int AS id");
  });
  for (const [ad, depo, istasyon, dizi] of DIZILER) test(ad, async () => {
    const e = await t.hazir(), iz: string[] = [];
    let h: { kayit: number; kol: number; adet: number } | null = null, basladi = false;
    for (const x of [...dizi, 'kapat' as const]) {
      const [ne, n] = typeof x === 'string' ? [x, 0] as const : x;
      if (!basladi && ne !== 'ist' && ne !== 'raf') { basladi = true; await t.baslat(e); }
      if (ne === 'ist') await t.istasyona(e, n);
      else if (ne === 'raf') await t.teslimEt(e, { konumId: raf }, n);
      else if (ne === 'say') await t.say(e, n);
      else if (ne === 'hurda') await t.hurda(e, n);
      else if (ne === 'ayır') h = { ...await t.hatali(e.id, n), adet: n };
      else if (ne === 'depo') await (await t.yolla(e, (await t.sonIstasyon(e)).konum, { konumId: raf }, n))();
      else if (ne === 'kapat') await t.kapat(e);
      else {
        await t.karar(h!, ne, ne === 'kabul' ? { adet: h!.adet, beklenenAdet: h!.adet } : { beklenenAdet: h!.adet });
        if (ne === 'rework') for (let i = 0; i < 2; i += 1) await t.kolAdimi(h!.kol, e, h!.adet);
      }
      iz.push(`${ne}${String(n)} ${JSON.stringify(await t.stokta(e))}`);
    }
    assert.deepEqual(await t.stokta(e), { ...(depo > 0 ? { depo_zemini: depo } : {}), istasyon }, iz.join(' | '));
  });
});
