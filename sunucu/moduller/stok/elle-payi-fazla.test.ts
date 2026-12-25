import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';

// 5106: bölünmüş işte payından fazla sayan üye eksiği kendi üstünde taşır; haklı üyeler payını tam ve uyarısız sayar.
// Üst iş 9 parça, 5 kg/parça: üst 4, kol 3, kardeş 2. L numaraları kabul maddeleridir.
const PAY = { ust: 4, kol: 3, kardes: 2 } as const;
type Ad = keyof typeof PAY;
type Aile = Record<Ad, number> & { k: Dizi; op: 10 | 20 };
for (const kanal of ['ret', 'terminal'] as const) describe(`5106 bölünmüş işte fazla sayım, ${kanal} kanalı (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const { kanalSec, o, kim, kur, verildi, dagit, kolAyir, yolla, uyarilar, sayimYaz, basla, say } = ellePayiOrtami(`stok_elle_payi_fazla_${kanal}`);
  before(() => { kanalSec(kanal); });

  // op 10: iş ilk adımda bölünür, sayım hammaddeden düşer; op 20: OP 10'da `yapilan` parça sayılmıştır.
  const aileKur = async (elle: string | null, op: 10 | 20 = 20, yapilan = 9, g: Parameters<typeof kur>[0] = {}): Promise<Aile> => {
    const k = await kur({ stok: String(yapilan * 5), ...g });
    if (elle !== null) await verildi(k, elle);
    if (op === 20) await say(k.id, yapilan);
    uyarilar.splice(0);
    const sira = op / 10;
    return { k, op, ust: k.id, kol: await kolAyir(k.id, sira, PAY.kol), kardes: await kolAyir(k.id, sira, PAY.kardes) };
  };
  const payiSay = async (a: Aile, ad: Ad): Promise<void> => {
    await basla(a[ad], a.op);
    if (PAY[ad] > 1) await sayimYaz(a[ad], PAY[ad] - 1);
    assert.deepEqual(uyarilar.splice(0), [], `${ad} payını uyarısız sayar`);
  };
  const EKSIK = /5 eksik/;
  // Fazla sayım: ret kanalında yazılmaz, terminalde uyarıyla yazılır.
  const fazlaSay = async (emir: number, tur: 'saglam' | 'hurda' = 'saglam'): Promise<void> => {
    if (kanal === 'ret') { await assert.rejects(sayimYaz(emir, 1, tur), EKSIK); return; }
    await sayimYaz(emir, 1, tur);
    const u = uyarilar.splice(0);
    assert.equal(u.length, 1);
    assert.match(u[0]!, EKSIK);
  };
  const eksi = async (a: Aile): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [a.k.ham]))!.m;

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
