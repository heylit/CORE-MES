import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PAY, fazlaSayimOrtami, type Ad } from './elle-payi-fazla-ortak.test.ts';

// 5106: fazla sayım geri alınınca fazlanın eksisi kapanır, haklı üyeler payını tam sayar.
for (const kanal of ['ret', 'terminal'] as const) describe(`5106 bölünmüş işte geri alınan fazla sayım, ${kanal} kanalı (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const { uyarilar, sayimYaz, basla, aileKur, payiSay, fazlaSay, eksi } = fazlaSayimOrtami(kanal, 'stok_elle_payi_geri');

  test('L6: fazla sayım geri alınınca haklı üyeler tam sayar, eksi kalmaz', async () => {
    for (const [op, elle] of [[20, '45'], [20, '10'], [20, null], [10, '45']] as const) for (const fazla of ['kol', 'ust'] as const) {
      const a = await aileKur(elle, op);
      await payiSay(a, fazla);
      await fazlaSay(a[fazla]);
      if (kanal === 'terminal') { await sayimYaz(a[fazla], -1); uyarilar.splice(0); }
      for (const ad of (Object.keys(PAY) as Ad[]).filter((x) => x !== fazla)) await payiSay(a, ad);
      assert.equal(await eksi(a), 0, `OP ${op}, elle ${elle ?? 'yok'}, ${fazla}`);
    }
  });

  // Üye adedine dönünce hangi türü geri aldığı fark etmez. Ret kanalında fazlası hiç yazılmaz.
  if (kanal === 'terminal') for (const [op, elle] of [[20, '45'], [20, '10'], [10, '45']] as const) for (const [yazilan, alinan] of [['saglam', 'hurda'], ['hurda', 'hurda'], ['hurda', 'saglam']] as const) test(`L6: OP ${op}, elle ${elle}; fazlası ${yazilan} yazılır, sonra ${alinan} geri alınır, eksi kalmaz`, async () => {
    const a = await aileKur(elle, op);
    await basla(a.kol, op);
    await sayimYaz(a.kol, 1);
    await sayimYaz(a.kol, 1, 'hurda');
    assert.deepEqual(uyarilar.splice(0), [], 'payını uyarısız sayar');
    await fazlaSay(a.kol, yazilan);
    await sayimYaz(a.kol, -1, alinan);
    uyarilar.splice(0);
    assert.equal(await eksi(a), 0);
    for (const ad of ['kardes', 'ust'] as const) await payiSay(a, ad);
    assert.equal(await eksi(a), 0, 'hepsi sayıldı');
  });

  if (kanal === 'terminal') test('L6: fazladan önce azaltılıp yeniden artırılan sayı, geri alınan fazlanın eksisini gizlemez', async () => {
    const a = await aileKur('10');
    await basla(a.ust, 20);
    await sayimYaz(a.ust, -1);
    await sayimYaz(a.ust, 3);
    await sayimYaz(a.ust, 1, 'hurda');
    uyarilar.splice(0);
    await fazlaSay(a.ust);
    await sayimYaz(a.ust, -1, 'hurda');
    uyarilar.splice(0);
    for (const ad of ['kol', 'kardes'] as const) await payiSay(a, ad);
    assert.equal(await eksi(a), 0);
  });
});
