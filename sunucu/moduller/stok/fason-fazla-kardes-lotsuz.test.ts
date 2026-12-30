import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5665: kardeşin parçası lotsuzken 4 adetlik parti onayla 6 ya da 9 gönderir; fazla kardeşin satırından çıkar. Dönüş nasıl bölünürse bölünsün
// yazılır, kardeş 5 parçasını sonra gönderip alır, istasyonda yalnız onaylanan fazla kadar eksi kalır. Veriler uydurmadır.
for (const hal of ['kardeş ayar açılmadan sayılmış', 'kardeşin malzemesi yarım verilip sayılmış'] as const) describe(`lot akışında fazla giden parti, ${hal}`, { timeout: 280_000 }, () => {
  const onceden = hal === 'kardeş ayar açılmadan sayılmış';
  const t = fasonOrtami(`stok_fazla_kardes_${onceden ? 'onceden' : 'yarim'}`, { lotlu: !onceden });
  t.kanaliAyarla('terminal');
  const akis = (acik: boolean) => t.o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', $1::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [JSON.stringify(acik), t.yonetici()]);
  // İşlenen parçanın yer ve operasyon başına toplamı.
  const stok = async (x: FasonIsi): Promise<string[]> => (await t.o().sahip.sorgu<{ s: string }>(
    `SELECT concat_ws(' ', CASE WHEN k.firma_yeri THEN 'firma' ELSE k.tur END, split_part(s.kaynak_adim, '-o', 2), sum(b.miktar)::float8) AS s FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN recete_rota_statu s ON s.id = b.statu_id
      WHERE b.malzeme_id = $1 GROUP BY k.firma_yeri, k.tur, s.kaynak_adim HAVING sum(b.miktar) <> 0 ORDER BY 1`, [x.k.ham])).map((r) => r.s);
  const kur = async () => {
    if (onceden) await akis(false);
    const x = await t.isKur({ kontrol: 'rota', ...(onceden ? { stok: '25' } : {}) });
    const [a, b] = await t.dagit(x.k.id, [5, 4]) as [number, number];
    if (onceden) {
      await t.say(a, 5);
      await akis(true);
      await t.lotluVer(b, x.k.ham, '20');
    } else {
      await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 15 WHERE id = (SELECT b.id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND p.uretim_emri_id = $2 AND b.miktar > 15 LIMIT 1)', [x.k.ham, a]);
      await t.say(a, 5);
    }
    await t.say(b, 4);
    const isi = async (id: number): Promise<FasonIsi> => ({ ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, 20) });
    return { x, xa: await isi(a), xb: await isi(b) };
  };
  for (const [adet, donusler] of [[6, [6]], [6, [3, 3]], [6, [5, 1]], [9, [9]], [9, [4, 5]]] as const) test(`${adet} gider, ${donusler.join(' + ')} döner`, async () => {
    const g = await kur();
    await t.gidis(g.xb, adet, { engelOnayi: true });
    for (const n of donusler) await t.donusYazildi(g.xb, n);
    assert.deepEqual(await stok(g.x), [`istasyon 10 ${String(45 - 5 * adet)}`, `kabul 20 ${String(5 * adet)}`].filter((s) => !s.endsWith(' 0')));
    assert.equal(await t.gidis(g.xa, 5), 0);
    await t.donusYazildi(g.xa, 5);
    assert.deepEqual(await stok(g.x), [`istasyon 10 ${String(20 - 5 * adet)}`, `kabul 20 ${String(5 * adet + 25)}`]);
  });
});
