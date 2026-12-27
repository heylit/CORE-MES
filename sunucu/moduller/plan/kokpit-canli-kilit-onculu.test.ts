import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { GUN_MS, kokpitCanliOrtami } from './kokpit-canli-ortak.test.ts';

// Ayrı dosyada durur ki öteki eşitlik testleriyle yan yana koşsun. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): Kokpit ile canlı aynı planı gösterir', () => {
  const { c, tamam, yeniAdim, isEmirleriAc, planla, calismaOku, calismaKaydet, ortamAl, istasyon, ist, operatorler, canliAyni } = kokpitCanliOrtami();

  test('5299: Kokpit\'te kilitten önce biten öncül canlıda da kilitten önce biter', async () => {
    // KZ-06'nın atölyesi (degerlendirme.test.ts): üç operatör, üç istasyonda ikişer tezgâh, gündüz tek vardiya; şimdi pazartesi 09.00.
    let pazartesi = Date.parse(`${tesisGunu(Date.now())}T09:00:00+03:00`) + GUN_MS;
    while (new Date(pazartesi).getUTCDay() !== 1) pazartesi += GUN_MS;
    mock.timers.setTime(pazartesi);
    const s = ortamAl().sahip, sonraki = (n: number) => tesisGunu(pazartesi + n * GUN_MS);
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'ON-IM', ad: 'ORN öncül merkezi', aciklama: null });
    const vardiya = (await s.tek<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('ORN tek', '08:00', '16:00') RETURNING id"))!.id;
    await s.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 5) g', [merkez.id, vardiya]);
    const makineler: string[] = [];
    for (const ad of ['10', '20', '30']) {
      istasyon[ad] = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: `ON-${ad}`, ad: `ORN ${ad}`, isMerkeziId: merkez.id })).id;
      for (const n of ['0', '1']) makineler.push(String((await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: `ON-${ad}${n}`, ad: `ORN ${ad}${n}`, istasyonId: istasyon[ad] })).id));
    }
    await operatorler(['1', '2', '3'].map(() => ({ vardiya, istasyonlar: ['10', '20', '30'] })));
    // Emir: adet, terminine kalan gün, öncelik, adımlar [istasyon, ayar dk, birim dk].
    const emirler: [number, number, 1 | 2 | 3, [string, number, number][]][] = [
      [4, 7, 1, [['20', 0, 10], ['30', 90, 20]]], [10, 1, 2, [['10', 90, 10]]], [20, 3, 3, [['10', 90, 30]]], [20, 1, 1, [['20', 0, 30]]],
      [10, 1, 3, [['20', 90, 10], ['20', 60, 10], ['10', 90, 20]]], [4, 2, 3, [['30', 60, 30], ['30', 0, 30]]]];
    for (const [adet, gun, oncelik, adimlar] of emirler) {
      await isEmirleriAc(adimlar.map(([ad, ayarSuresiDk, birimSureDk], k) => yeniAdim({ ad: `ORN işlem ${String(k + 1)}`, kaynak: ist(ad), ayarSuresiDk, birimSureDk, ...(k > 0 ? { bilesenler: [] } : {}) })), adet, sonraki(gun), { oncelik });
    }
    await planla();
    const { calisma, surum } = await calismaOku();
    const D = calisma['D'] as { meta: { baslangic: string }; siparisler: { id: string }[] };
    const sonEmir = D.siparisler.map((x) => String(x.id)).sort((a, b) => Number(a) - Number(b)).at(-1)!;
    const [oncul, kilitli] = Object.keys(calisma.plan!.ops).filter((id) => id.startsWith(`${sonEmir}.`)).sort() as [string, string];
    const S = (pazartesi - Date.parse(`${D.meta.baslangic}T00:00:00+03:00`)) / 3_600_000 - 9 + 39;
    await calismaKaydet({ ...calisma, kapali: [], kisitSurum: 2, w: { famK: 0.3, mat: 'sert', dondurma: 0, sure: 0.001 }, locks: { [kilitli]: { m: makineler[4]!, S } } }, surum);
    const calismaSurumu = await planla(), ops = (await calismaOku()).calisma.plan!.ops;
    assert.equal(ops[kilitli]!.S, S);
    assert.ok(ops[oncul]!.C <= S, `Kokpit'te öncül kilitten önce biter: ${String(ops[oncul]!.C)} / ${String(S)}`);
    const canli = await canliAyni(calismaSurumu, 'öncül kilide yetişir');
    const yer = [...canli.values()].filter((y) => y.emirNo === [...canli.values()].find((x) => x.kilitli)!.emirNo);
    const [k, o] = [yer.find((y) => y.kilitli)!, yer.find((y) => !y.kilitli)!];
    assert.ok(Date.parse(o.bitis) <= Date.parse(k.baslangic), `canlıda öncül ${o.bitis}, kilit ${k.baslangic}`);
  });
});
