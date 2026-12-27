import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { EKSIK, PAY, fazlaSayimOrtami, type Ad } from './elle-payi-fazla-ortak.test.ts';

// 5106: bölünmüş işte payından fazla sayan üye. Fazlanın geri alınması elle-payi-fazla-geri.test.ts dosyasındadır.
for (const kanal of ['ret', 'terminal'] as const) for (const bolum of [0, 1]) describe(`5106 bölünmüş işte fazla sayım, ${kanal} kanalı (gerçek PostgreSQL), ${bolum + 1}. bölüm`, { timeout: 240_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { o, kim, kur, verildi, dagit, yolla, uyarilar, sayimYaz, basla, say, aileKur, payiSay, fazlaSay, eksi } = fazlaSayimOrtami(kanal, `stok_elle_payi_fazla_${bolum}`);

  for (const [op, elle] of [[20, null], [20, '10'], [20, '45'], [10, '45']] as const) for (const fazla of ['kol', 'ust'] as const) test(`L1-L3: OP ${op}, elle ${elle ?? 'yok'}, ${fazla} 1 fazla sayar; yalnız o eksik görür`, async () => {
    const a = await aileKur(elle, op);
    for (const ad of [fazla, ...(Object.keys(PAY) as Ad[]).filter((x) => x !== fazla)]) {
      await payiSay(a, ad);
      if (ad === fazla) await fazlaSay(a[ad]);
    }
    assert.equal(await eksi(a), kanal === 'ret' ? 0 : -5);
  });

  test('L4: artan elle verileni fazla sayan alır, kimse durmaz', async () => {
    const a = await aileKur('50', 20, 10);
    await payiSay(a, 'kol');
    await sayimYaz(a.kol, 1);
    assert.doesNotMatch(uyarilar.splice(0).join(), EKSIK);
    for (const ad of ['kardes', 'ust'] as const) await payiSay(a, ad);
    assert.equal(await eksi(a), 0);
  });

  test('L23: ilk girişinde payından fazlasını birden sayan ikinci üye de sayabilir', async () => {
    const a = await aileKur(null);
    for (const ad of ['ust', 'kol'] as const) {
      await basla(a[ad], 20);
      if (kanal === 'ret') { await assert.rejects(sayimYaz(a[ad], PAY[ad]), /eksik/); continue; }
      await sayimYaz(a[ad], PAY[ad]);
      assert.match(uyarilar.splice(0).join(), /eksik/);
    }
    if (kanal === 'ret') return;
    await payiSay(a, 'kardes');
    assert.equal(await eksi(a), -10);
  });

  test('L7: partilere dağıtılmış işte de fazla sayan parti ötekinin payını almaz', async () => {
    const k = await kur();
    await verildi(k, '45');
    await say(k.id, 9);
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    await basla(a, 20);
    await sayimYaz(a, 4);
    await fazlaSay(a);
    await basla(b, 20);
    await sayimYaz(b, 3);
    assert.deepEqual(uyarilar.splice(0), []);
  });

  test('L17: kesirli kiloda ayrı yuvarlanan paylar haklı üyeyi kesmez', async () => {
    const a = await aileKur('15', 20, 9, { birAdet: '1.6666', stok: '15' });
    for (const ad of ['kol', 'kardes', 'ust'] as const) await payiSay(a, ad);
  });

  test('L9, L23: tek artanı aynı anda iki fazla sayandan biri alır; haklı üst tam sayar', async () => {
    const a = await aileKur('50', 20, 10);
    await payiSay(a, 'kol');
    await payiSay(a, 'kardes');
    let ikinci: Promise<unknown> | undefined;
    await yolla(async (db) => {
      await emirSayim(db, kim('operator'), a.kol, { tur: 'saglam', adet: 1 });
      ikinci = sayimYaz(a.kardes, 1).then(() => null, (h: unknown) => (h as Error).message);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
    });
    const cevap = await ikinci;
    assert.match(String(kanal === 'ret' ? cevap : uyarilar.splice(0)[0]), EKSIK);
    await payiSay(a, 'ust');
    assert.equal(await eksi(a), kanal === 'ret' ? 0 : -5);
  });

  test('L5: fazla hurda sayan da ötekilerin elle verilenini almaz', async () => {
    for (const op of [20, 10] as const) {
      const a = await aileKur('45', op);
      await payiSay(a, 'kol');
      await fazlaSay(a.kol, 'hurda');
      for (const ad of ['kardes', 'ust'] as const) await payiSay(a, ad);
      assert.equal(await eksi(a), kanal === 'ret' ? 0 : -5);
    }
  });
});
