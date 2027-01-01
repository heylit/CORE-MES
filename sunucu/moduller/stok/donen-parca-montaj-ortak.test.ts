// 5841: alt işin ayrılıp dönen parçası, ona sonradan verilen karar üst işe işlenirken bir kez sayılır; ham maddesi bekleyen kadarı üst işte de bekler.
// u10:9 üst işin sayımıdır, G alt parçayı üst işin istasyonuna taşır; ötekiler donen-parca-ham-maddesi-ortak'taki gibi. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { donenParcaOrtami } from './donen-parca-ham-maddesi-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';

const ALT = '20:9 30:9';
// S: alt işin OP 10'unda ayrılıp kabulle dönen, H: ham maddesi bekleyen alt parça; sonuç üst işin ürünü ya da parçası: serbest/şartlı/bekler/kırmızı.
const DIZILER: readonly (readonly [number, number, string, string])[] = [
  [3, 3, `${ALT} 40:+9 G u10:9 40:O`, '6/0/3/0'], [3, 3, `${ALT} 40:+9 G u10:9 u20:9 40:O u30:9`, '6/0/3/0'], [3, 3, `${ALT} 40:+9 40:O G u10:9`, '6/0/3/0'],
  [3, 9, `${ALT} 40:+9 G u10:9 40:O`, '0/0/9/0'], [3, 0, `${ALT} 40:+9 G u10:9 40:O`, '9/0/0/0'],
  [3, 0, `${ALT} 40:+9 G u10:9 40:R`, '0/0/0/9'], [3, 3, `${ALT} 40:+9 G u10:9 40:R`, '0/0/0/9'], [0, 3, `${ALT} 40:+9 G u10:9 40:R`, '0/0/0/9'],
  [3, 3, `${ALT} 40:+4 G u10:4 40:R 40:5 G u10:5`, '2/0/3/4'], [3, 3, `${ALT} 40:+4 G u10:4 40:O 40:5 G u10:5`, '6/0/3/0'], [3, 3, `${ALT} 40:+9 G u10:5 40:O u10:4`, '6/0/3/0'],
  // Ara operasyonun onayı.
  [3, 3, '20:+9 30:9 40:9 G u10:9 20:O', '6/0/3/0'],
];

// Bir işin ürününü hammadde yapan üst iş; sonuc ürünlerin stoktaki toplamıdır, istasyondaki alt parça sayılmaz.
export function montajOrtami(ad: string, lotlu: boolean) {
  const t = donenParcaOrtami(ad, lotlu);
  const sec = async <T extends object>(s: string, p: readonly unknown[]): Promise<T> => (await t.o().sahip.tek<T>(s, [...p]))!;
  const urunu = async (id: number): Promise<number> => (await sec<{ u: number }>('SELECT malzeme_no::int AS u FROM uretim_emri WHERE id = $1', [id])).u;
  const ustAc = async (alt: Is, altUrun: number): Promise<Is> => {
    const ust = await t.malzemesizAc({ ad: 'üst', malzemesiz: [], adimlar: [{ op: 10, ham: '1' }, { op: 20 }, { op: 30 }] });
    await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $1 WHERE malzeme_no = $2', [altUrun, ust.ham]);
    await t.o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [alt.id, ust.id]);
    return ust;
  };
  const tasi = async (urun: number, ust: Is): Promise<void> => {
    const { i } = await sec<{ i: number }>('SELECT istasyon_id::int AS i FROM stok_konum WHERE id = $1', [ust.konum]);
    const duranlar = await t.o().sahip.sorgu<{ p: number; k: number; q: string; m: string }>(
      'SELECT parti_id::int AS p, konum_id::int AS k, kalite_durumu AS q, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar > 0 AND konum_id <> $2', [urun, ust.konum]);
    for (const d of duranlar) {
      const c = await t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: urun, miktar: d.m, statuId: null, kaliteDurumu: d.q, partiId: d.p, kaynak: { konumId: d.k }, hedef: { istasyonId: i }, uretimEmriId: null, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((await t.istek('operator', 'POST', `/stok/teslimler/${String(c.govde.teslim.id)}/teslim-al`, { surum: c.govde.teslim.surum, alinan: d.m })).durum, 200);
    }
  };
  const sonuc = async (urunler: readonly number[], altUrun: number): Promise<string> => {
    const l = await t.o().sahip.sorgu<{ k: string; m: number; eksi: boolean }>(
      `SELECT kalite_durumu AS k, sum(miktar)::float8 AS m, bool_or(miktar < 0) AS eksi FROM stok_bakiye WHERE malzeme_id = ANY($1::int[]) AND NOT (malzeme_id = $2 AND statu_id IS NULL) GROUP BY 1`, [[...urunler], altUrun]);
    assert.ok(l.every((s) => !s.eksi), JSON.stringify(l));
    return ['serbest', 'sartli', 'karar_bekliyor', 'red'].map((k) => l.find((s) => s.k === k)?.m ?? 0).join('/');
  };
  return { ...t, sec, urunu, ustAc, tasi, montajSonucu: sonuc };
}

export const donenParcaMontajDenemeleri = (lotlu: boolean): void => { describe(`dönen parçalı alt işin kararı üst işe, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = montajOrtami(`donen_montaj_${lotlu ? 'l' : 'k'}`, lotlu);
  const { urunu, ustAc, tasi, montajSonucu: sonuc } = t;
  for (const [S, H, olaylar, beklenen] of DIZILER) test(`S${String(S)} H${String(H)}: ${olaylar}`, async () => {
    const alt = await t.ac(DUZ, H), altUrun = await urunu(alt.id), acilan = new Set<string>(), iz: string[] = [];
    if (S === 0) await t.say(alt.id, 10, 9);
    else for (const a of await t.hataliylaBitir(alt.id, 9 - S, S)) await t.karar(a, 'kabul');
    const ust = await ustAc(alt, altUrun), urunler = [altUrun, await urunu(ust.id)];
    for (const o of olaylar.split(' ')) {
      if (o === 'G') await tasi(altUrun, ust); else if (o.startsWith('u')) await t.olay(ust, o.slice(1), acilan); else await t.olay(alt, o, acilan);
      iz.push(`${o} ${await sonuc(urunler, altUrun)}`);
    }
    assert.equal(await sonuc(urunler, altUrun), beklenen, iz.join(' | '));
  });
}); };
