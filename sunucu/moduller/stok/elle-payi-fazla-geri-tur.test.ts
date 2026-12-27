import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { fazlaSayimOrtami } from './elle-payi-fazla-ortak.test.ts';

// 5106: geri alınan fazla sayım, sayım türüne göre; süresi sınıra dayandığı için elle-payi-fazla-geri.test.ts'ten ayrıdır.
for (const bolum of [0, 1]) describe(`5106 bölünmüş işte geri alınan fazla sayımın türü, terminal kanalı, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { uyarilar, sayimYaz, basla, aileKur, payiSay, fazlaSay, eksi } = fazlaSayimOrtami('terminal', `stok_elle_payi_geri_tur_${bolum}`);

  // Üye adedine dönünce hangi türü geri aldığı fark etmez. Ret kanalında fazlası hiç yazılmaz.
  for (const [op, elle] of [[20, '45'], [20, '10'], [10, '45']] as const) for (const [yazilan, alinan] of [['saglam', 'hurda'], ['hurda', 'hurda'], ['hurda', 'saglam']] as const) test(`L6: OP ${op}, elle ${elle}; fazlası ${yazilan} yazılır, sonra ${alinan} geri alınır, eksi kalmaz`, async () => {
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

  test('L6: fazladan önce azaltılıp yeniden artırılan sayı, geri alınan fazlanın eksisini gizlemez', async () => {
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
