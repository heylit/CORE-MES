// 5563: kendi hatalı lotuna ayrılamayan parça reddedilince (5717) kırmızısını reddedilen hatalı kaydı tutar. Parça başına 5 birim, iş 9 parça. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';
import { dilimleriGuncelle, tutanlarTamam } from './tutan-olcum-ortak.test.ts';

// Lot akışı açıkken malzemesi sonradan gelen parça kendi hatalı lotuna taşınarak kırmızı olur.
for (const lotlu of [false, true]) describe(`5563 reddedilen ayrılmış parçanın tutma kaydı, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 240_000 }, () => {
  const t = bolunenKararOrtami(`tutan_ayrilan_red_${lotlu ? 'a' : 'k'}`, lotlu);
  afterEach(() => tutanlarTamam(t.o()));
  const kirmizi = async (malzemeId: number): Promise<{ kayitlar: string; m: number }[]> => {
    await dilimleriGuncelle(t.o());
    return t.o().sahip.sorgu(
      `SELECT (SELECT string_agg((x->>'tur') || ' ' || (x->>'kayit'), ',') FROM jsonb_array_elements(tutanlar) x) AS kayitlar, sum(miktar)::float8 AS m
         FROM stok_tutan_dilim WHERE malzeme_id = $1 AND kalite_durumu = 'red' GROUP BY 1 ORDER BY 1`, [malzemeId]);
  };

  test('art arda reddedilen iki kayıt kendi parçasını tutar', async () => {
    const x = await t.miktarlaAc(DUZ, '45');
    const [a, b] = await t.hataliylaBitir(x.id, 6, 1, 2);
    await t.kararVer(a!, 'red');
    assert.deepEqual(await kirmizi(x.ham), [{ kayitlar: `hatali ${String(a!.kayit)}`, m: 5 }]);
    await t.kararVer(b!, 'red');
    assert.deepEqual((await kirmizi(x.ham)).map((k) => k.m).sort((p, r) => p - r), [5, 10]);
  });

  test('karar anında bulunamayan pay malzeme gelince kırmızı olur, onu da aynı kayıt tutar', async () => {
    const x = await t.miktarlaAc(DUZ, '35');
    await t.basla(x.id); await t.sayimYaz(x.id, 5);
    const h = await t.hatali(x.id, 2);
    await t.bitir(x.id);
    await t.kararVer(h, 'red');
    await t.lotluVer(x.id, x.ham, '20');
    assert.deepEqual(await kirmizi(x.ham), [{ kayitlar: `hatali ${String(h.kayit)}`, m: 10 }]);
  });
});
