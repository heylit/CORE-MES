import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { bekleyenSartli } from './servis/bekleyen-sarti.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5831: sırasız sayımda ürünün şartlısı, işin aldığı şartlı malzemenin adedidir: ne eksik (şart kaybolmaz) ne fazla (sağlam parça şartlı olmaz).
// sartli: 7 parçalık malzemenin şartlı kabul edilmiş adedi, kalanı sağlamdır. Beklenen: üründe [serbest, şartlı, karar bekleyen, kırmızı]. Veriler uydurmadır (ORN-).
describe('şartlı malzemeyle sırasız sayımda ürünün şartı (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_sartli_karisik_sirasiz');
  const HALLER = ['serbest', 'sartli', 'karar_bekliyor', 'red'] as const;
  const DIZILER: readonly (readonly [number, string, readonly number[]])[] = [
    [7, '10?2 30+2 20+3 20+1 30+3 10+3 30+2 20+3 10+2 10onay', [0, 7, 0, 0]],
    [7, '10?3 10ret 30+1 30+2 10+2 20+2 20+1 20+3 30+1 10+2 20+1 30+3', [0, 4, 0, 3]],
    [7, '20+3 10+3 30h1 30+3 20+4 10+4 30+3', [0, 6, 0, 0]],
    [7, '10+3 10-1 20+3 30+1 10+3 20+2 30+4 10+2 20+2 30+2', [0, 7, 0, 0]],
    [1, '10+1 30+1 30+3 10+3 10+3 30+2 20+2 30+1 20+5', [6, 1, 0, 0]],
    [4, '10+1 30+2 10+2 10+2 10+2 20+1 30+2 30+3 20+6', [3, 4, 0, 0]],
    [4, '30+3 10+1 10+2 10+3 30+1 30+3 20+3 20?2 20+2 10+1 20onay', [3, 4, 0, 0]],
    [4, '20+1 20+2 10+3 10+1 10?1 10+1 30+2 10+1 20+4 30+5 10onay', [3, 4, 0, 0]],
    [5, '10?1 10+2 10+1 30+2 30+3 10+3 30+1 20+3 20+1 20+3 30+1 10onay', [2, 5, 0, 0]],
  ];
  const urunu = async (e: Emir): Promise<number[]> => {
    const u = await t.o().vt.sorgu<{ k: KaliteDurumu; m: number }>(
      `SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar <> 0 GROUP BY 1`, [e.id, t.yer.hm]);
    return HALLER.map((k) => u.find((x) => x.k === k)?.m ?? 0);
  };
  for (const lotlu of [false, true]) for (const [sartli, d, beklenen] of DIZILER) test(`${String(sartli)} şartlı: ${d} (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    const e = await t.ac(lotlu ? { lotlu: true } : {});
    await t.hamHali(e, 'sartli', sartli);
    await t.hamKalsin(e, 7 - sartli);
    await t.yurut(e, d);
    assert.deepEqual(await urunu(e), beklenen);
  });
  // Kalitenin üründe elle yazdığı: E1 bir parçanın şartını kaldırır, G1 aynı lotta geri koyar; K1 serbesti kırmızıya alır, D1 kırmızıyı şartlı bırakır. Sonda i: karara iş de yazılmıştır.
  const ELLE_KARAR: Record<string, readonly [KaliteDurumu, KaliteDurumu]> = { E: ['sartli', 'serbest'], G: ['serbest', 'sartli'], K: ['serbest', 'red'], D: ['red', 'sartli'] };
  const elle = async (e: Emir, adim: string): Promise<void> => {
    const [nereden, hedef] = ELLE_KARAR[adim[0]!]!, isle = adim.endsWith('i'), { id } = await t.kisi('yonetici');
    const [yer] = await t.o().vt.sorgu<{ partiId: number; konumId: number }>(
      `SELECT b.parti_id::int AS "partiId", b.konum_id::int AS "konumId" FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.statu_id IS NULL AND b.kalite_durumu = $3 AND b.miktar > 0
        ORDER BY EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.parti_id = b.parti_id AND h.aciklama = 'ORN karar') DESC, b.parti_id LIMIT 1`, [e.id, t.yer.hm, nereden]);
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: yer!.partiId, hedef, aciklama: 'ORN karar', satirlar: [{ konumId: yer!.konumId, statuId: null, kaliteDurumu: nereden, miktar: String(parseInt(adim.slice(1), 10)) }], ...(isle ? { uretimEmriId: e.id } : {}) }));
  };
  // Kaldırılan şart sonraki sayımda ve kararda geri gelmez; geri konan ise kaldırılmamış gibidir. İkisi de kaldırılmayan parçanın şartını silmez.
  const ELLE: readonly (readonly [string, readonly number[]])[] = [
    ['30+3 20+7 10+7 E2 30+4', [2, 5, 0, 0]],
    ['10?3 30+2 30+2 10+1 10onay 20+2 30+3 E1 20+5 10+3', [1, 6, 0, 0]],
    ['20+3 10+1 30+3 30+3 20+3 30?1 20+1 E1 G1 10+6 30onay', [0, 7, 0, 0]],
    ['20+3 10+1 30?2 30onay 10+2 30+1 20+2 30?3 30+1 20+2 E2 G2 10+4 30onay', [0, 7, 0, 0]],
    ['20+3 30+2 20+2 30+3 10+3 20+1 30?2 10+4 20+1 E3 30onay', [3, 4, 0, 0]],
    ['20+3 30+2 20+2 30+3 10+3 20+1 30?2 10+4 20+1 E3 G3 30onay', [0, 7, 0, 0]],
    ['20+3 30+2 20+2 30+3 10+3 20+1 30?2 10+4 20+1 E3i 30onay', [3, 4, 0, 0]],
    ['10+2 10+1 10+3 10+1 30?1 30+3 20+2 30+3 E2 20+5 30onay', [2, 5, 0, 0]],
    ['10+3 30+2 30+3 20+3 20?3 E2 30+2 20+1 10+4 20onay', [2, 5, 0, 0]],
    // Üç adımda başa dönen karar da kaldırılmamış gibidir.
    ['20+2 30+3 20+3 10+3 20+2 30+3 E1 K1 D1 10?1 30+1 10+3 10onay', [0, 7, 0, 0]],
    ['10+1 10+1 20+1 20+3 30+2 E2 K2 D2 20+1 30+2 30?3 20+2 10+5 30onay', [0, 7, 0, 0]],
  ];
  for (const lotlu of [false, true]) for (const [d, beklenen] of ELLE) test(`elle kaldırılan ve geri konan şart: ${d} (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    const e = await t.ac(lotlu ? { lotlu: true } : {});
    await t.hamHali(e, 'sartli', 7);
    await t.hamKalsin(e, 0);
    for (const adim of d.split(' ')) await (/^[EGKD]/.test(adim) ? elle(e, adim) : t.yurut(e, adim));
    assert.deepEqual(await urunu(e), beklenen);
  });
  // İş karardan önce bölünürse ürünün hesabı bir daha yapılmaz: bekleyenin şartı geldiği anda yazılmış olmalıdır.
  for (const lotlu of [false, true]) test(`üründe karar bekleyenin şartı parçası gelince yazılır (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    const e = await t.ac(lotlu ? { lotlu: true } : {});
    await t.hamHali(e, 'sartli', 7);
    await t.hamKalsin(e, 0);
    await t.yurut(e, '20+3 30+2 20+2 30+3 10+3 20+1 30?2 10+4 20+1');
    assert.deepEqual(await urunu(e), [0, 5, 2, 0]);
    const { malzemeId } = await t.urunYeri(e);
    assert.equal(await t.tx((db) => bekleyenSartli(db, { malzemeId, statuId: null }, [e.id])), 2000n);
  });
});
