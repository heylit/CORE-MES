import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5024: sayımda kullanılmış elle verilen malzeme geri alınamaz. 9 parça, 5 kg/parça. K numaraları kabul maddeleridir. Veriler uydurmadır.
interface Sonuc { mesaj?: string }
const uyar = (c: { durum: number; govde: Sonuc }, metin: RegExp): void => { assert.equal(c.durum, 409, JSON.stringify(c.govde)); assert.match(c.govde.mesaj ?? '', metin); };

describe('5024 sayımda kullanılmış elle malzemenin geri alınması (gerçek PostgreSQL)', () => {
  const { basla, bitir, denkMi, istek, kanalSec, kolAyir, kur, o, pay, say, sayimYaz, stok, toplam, verildi } = ellePayiOrtami('stok_elle_geri_al');
  const geriAl = (id: number) => istek<Sonuc>('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, {});
  const topluGeriAl = (...hareketIdler: number[]) => istek<Sonuc>('yonetici', 'POST', '/stok/hareketler/geri-al', { hareketIdler });
  const duzelt = (id: number, miktar: string) => istek<Sonuc & { hareketIdler: number[] }>('yonetici', 'POST', `/stok/hareketler/${String(id)}/akis-duzelt`, { eylem: 'miktar', miktar, neden: 'ORN düzeltme' });
  const tamam = (c: { durum: number; govde: unknown }): void => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const hareketSayisi = async (k: Dizi): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [k.ham]))!.n;
  // Denetimden önce, kullanılmışken azaltılmış çıkış.
  const eskidenAzalt = (id: number, miktar: number): Promise<void> => o().sahip.tx(async (db) => {
    await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
    await db.sorgu('UPDATE stok_hareketi SET miktar = $2 WHERE id = $1', [id, miktar]);
    await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
  });
  // Üç parça sayılmış, iş sürüyor.
  const ucSayili = async (k: Dizi): Promise<void> => { await basla(k.id); await sayimYaz(k.id, 2); };
  const kalaniSay = async (k: Dizi, adet: number): Promise<void> => { await sayimYaz(k.id, adet); await bitir(k.id); await say(k.id, 9); await say(k.id, 9); };

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K1: hepsi sayılmış; geri alma reddedilir, bakiye ve hareket değişmez', async () => {
      const k = await kur();
      const h = await verildi(k, '45');
      await say(k.id, 9);
      const once = [await stok(k.ham), await hareketSayisi(k)];
      uyar(await geriAl(h), /^Bu malzemenin 45 kg kadarı sayımda kullanıldı; geri alınamaz\. Lot yanlışsa/);
      assert.deepEqual([await stok(k.ham), await hareketSayisi(k)], once);
      await say(k.id, 9); await say(k.id, 9);
      await denkMi(k);
    });

    test('K2, K3, K21: üçü sayılmış; iletide yazan kadar geri alınır, bir fazlası alınmaz, kalan sayımla stok biter', async () => {
      const k = await kur();
      const h = await verildi(k, '45');
      await ucSayili(k);
      uyar(await geriAl(h), /15 kg kadarı sayımda kullanıldı; en çok 30 kg geri alınabilir/);
      uyar(await duzelt(h, '14'), /en çok 30 kg/);
      tamam(await duzelt(h, '15'));
      assert.equal(await toplam(k.ham), 30);
      await kalaniSay(k, 6);
      await denkMi(k);
    });

    test('K4, K5: hiç sayılmamışken ve sayım geri alınınca geri alınır', async () => {
      const k = await kur();
      tamam(await geriAl(await verildi(k, '45')));
      const h = await verildi(k, '45');
      await ucSayili(k);
      uyar(await geriAl(h), /en çok 30/);
      await sayimYaz(k.id, -3);
      tamam(await geriAl(h));
      assert.equal(await toplam(k.ham), 45);
    });

    test('K6: iki çıkıştan biri geri alınır, ikisi birden alınmaz; toplu geri alma hiçbirini yazmaz', async () => {
      const k = await kur();
      const otuz = await verildi(k, '30'), onBes = await verildi(k, '15');
      await ucSayili(k);
      const once = await stok(k.ham);
      uyar(await topluGeriAl(otuz, onBes), /en çok 30/);
      assert.deepEqual(await stok(k.ham), once);
      tamam(await topluGeriAl(otuz));
      uyar(await geriAl(onBes), /geri alınamaz/);
      await kalaniSay(k, 6);
      await denkMi(k);
    });

    test('K7, K19: fazla verilenin fazlası geri alınır; artırma ve önceden açığı olan işte artırma reddedilmez', async () => {
      const k = await kur({ stok: '60' });
      const h = await verildi(k, '50');
      await say(k.id, 9);
      uyar(await duzelt(h, '44'), /en çok 5 kg/);
      const c = await duzelt(h, '45');
      tamam(c);
      // Denetimden önce kullanılmışken geri alınmış iş: açığı var, artırılabilir.
      const m = await kur();
      const on = await verildi(m, '10');
      await say(m.id, 9);
      await eskidenAzalt(on, 6);
      await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 4, now()) ON CONFLICT DO NOTHING", [m.ham, m.konum]);
      tamam(await duzelt(on, '7'));
    });

    test('K8: hurda sayımı da kullanılmıştır', async () => {
      const k = await kur({ stok: '50' });
      const h = await verildi(k, '50');
      await ucSayili(k); await sayimYaz(k.id, 1, 'hurda');
      uyar(await geriAl(h), /20 kg kadarı sayımda kullanıldı; en çok 30 kg/);
    });

    test('K11, K20: reçetede olmayan malzeme sayımdan sonra da geri alınır', async () => {
      const k = await kur({ stok: '45' });
      await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 8, now())", [k.ikinci, k.konum]);
      const h = await verildi(k, '8', k.id, k.ikinci);
      await say(k.id, 9);
      tamam(await geriAl(h));
      assert.equal(await toplam(k.ikinci), 8);
    });

    test('K12, K21: kesirli tüketimde iletide yazan miktar gerçekten geri alınır; çubuktan pay alınan adetli malzemede de kesirlidir', async () => {
      const k = await kur({ birAdet: '0.3333', stok: '10' });
      const h = await verildi(k, '3');
      await basla(k.id); await sayimYaz(k.id, 1);
      const c = await geriAl(h);
      uyar(c, /en çok \d/);
      const enCok = Number(/en çok ([\d.]+)/.exec(c.govde.mesaj ?? '')![1]);
      uyar(await duzelt(h, (3 - enCok - 0.001).toFixed(3)), /en çok/);
      tamam(await duzelt(h, (3 - enCok).toFixed(3)));
      const m = await kur({ birAdet: '0.4', stok: '4', birim: 'adet' });
      const dort = await verildi(m, '4');
      await ucSayili(m);
      uyar(await geriAl(dort), /en çok 2\.8 adet geri alınabilir/);
      uyar(await duzelt(dort, '1.199'), /en çok/);
      tamam(await duzelt(dort, '1.2'));
    });

    test('K14: stoktakiyle birlikte kullanılan; sayım önce stoktan alır, elle verilen kullanılmadıysa geri alınır', async () => {
      const k = await kur();
      const h = await verildi(k, '10');
      await basla(k.id); await sayimYaz(k.id, 6);
      assert.equal(await toplam(k.ham), 35, 'yedi parça stoktan geçti');
      tamam(await geriAl(h));
      await kalaniSay(k, 2);
      await denkMi(k);
      const m = await kur();
      const on = await verildi(m, '10');
      await basla(m.id); await sayimYaz(m.id, 7);
      uyar(await geriAl(on), /5 kg kadarı sayımda kullanıldı; en çok 5 kg/);
    });

    test('K16: fire payı kullanılmış sayılmaz, gerçekten sayılan kadarı kalır', async () => {
      const k = await kur({ stok: '60' });
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fire_payi_yuzde = 10 WHERE uretim_emri_id = $1', [k.id]);
      const h = await verildi(k, '49.5');
      await say(k.id, 9);
      uyar(await geriAl(h), /45 kg kadarı sayımda kullanıldı; en çok 4\.5 kg/);
      tamam(await duzelt(h, '45'));
      await say(k.id, 9); await say(k.id, 9);
      await denkMi(k, 15);
    });

    test('K17: ikinci adımın malzemesi ve dallı rota', async () => {
      for (const dalli of [false, true]) {
        const k = await kur({ ikinciOp: 20, dalli });
        const ham = await verildi(k, '45'), h = await verildi(k, '18', k.id, k.ikinci);
        await say(k.id, 9);
        tamam(await geriAl(h));
        const yeniden = await verildi(k, '18', k.id, k.ikinci);
        await basla(k.id); await sayimYaz(k.id, 3);
        uyar(await geriAl(yeniden), /8 kg kadarı sayımda kullanıldı; en çok 10 kg/);
        uyar(await geriAl(ham), /geri alınamaz/);
        tamam(await duzelt(yeniden, '8'));
        await sayimYaz(k.id, 5); await bitir(k.id); await say(k.id, 9);
        await denkMi(k); await denkMi(k, 0, k.ikinci);
      }
    });

    test('R2: açığı önceden olan işte yalnız bu işlemin büyüttüğü kadarı kolun kullanılmamış payından çekilir', async () => {
      const k = await kur();
      const h = await verildi(k, '45');
      const kol = await kolAyir(k.id, 1, 2);
      await say(k.id, 7);
      await eskidenAzalt(h, 42);
      tamam(await duzelt(h, '33'));
      assert.equal(await pay(kol, k.ham), 1);
    });

    test('K18: iptal edilmiş işte kullanılan geri alınmaz, ileti sayımı geri almayı önermez', async () => {
      const k = await kur();
      const h = await verildi(k, '45');
      await ucSayili(k);
      await bitir(k.id);
      await o().sahip.tx(async (db) => {
        await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
        await db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [k.id]);
        await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
      });
      const c = await geriAl(h);
      uyar(c, /en çok 30 kg geri alınabilir\.$/);
    });

    test('R1: parçası işlenmiş gelen kola verilen; kullanımı işlenmiş hâlde sayılır', async () => {
      const k = await kur({ stok: '70' });
      await say(k.id, 9);
      const kol = await kolAyir(k.id, 2, 5);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 20 WHERE malzeme_id = $1 AND statu_id IS NOT NULL', [k.ham]);
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [k.ham, kol]);
      await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 20 WHERE malzeme_id = $1 AND uretim_emri_id = $2', [k.ham, k.id]);
      const h = await verildi(k, '25', kol);
      await say(kol, 5);
      uyar(await geriAl(h), /5 kg kadarı sayımda kullanıldı; en çok 20 kg/);
      tamam(await duzelt(h, '5'));
      assert.equal((await stok(k.ham)).null, 20);
    });

    test('kola geçmiş kullanılmamış pay geri çekilir, ana işin kullandığı kalır', async () => {
      const k = await kur();
      const h = await verildi(k, '45');
      const kol = await kolAyir(k.id, 1, 2);
      await say(k.id, 7);
      uyar(await geriAl(h), /35 kg kadarı sayımda kullanıldı; en çok 10 kg/);
      tamam(await duzelt(h, '35'));
      await say(kol, 2);
      await say(kol, 2);
      await say(k.id, 7); await say(k.id, 9);
      await denkMi(k);
    });

    test('ana işe katılmış kola verilen: kullanımı katıldığı işte sayılır, geri alınamaz', async () => {
      const k = await kur({ stok: '45' });
      const kol = await kolAyir(k.id, 1, 2);
      const h = await verildi(k, '10', kol);
      await say(k.id, 7); await say(kol, 2);
      await say(kol, 2); await say(k.id, 7);
      uyar(await geriAl(h), /10 kg kadarı sayımda kullanıldı; geri alınamaz/);
      await say(k.id, 9);
      await denkMi(k);
    });
  });
});

describe('5024 kabul edilen hatalı parçanın elle malzemesi (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_elle_geri_al_hatali');
  test('hatalı adımı kalite kararıyla geçen parça da kullanılmıştır; hepsi ya da bir kısmı geri alınamaz', async () => {
    const x = await t.kur();
    const h = await t.verildi(x, '45');
    await t.karar(await t.hataliylaKolsuz(x.id), 'kabul');
    uyar(await t.istek<Sonuc>('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {}), /45 kg kadarı sayımda kullanıldı; geri alınamaz/);
    await t.kalaniSay(x.id, 9);
    await t.denkMi(x);
  });
});

describe('5024 fasona gönderilmiş parçanın elle malzemesi (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_elle_geri_al_fason');
  test('K9: gönderilen de gönderilmeyen de kullanılmıştır', async () => {
    const x = await t.isKur();
    const h = await t.verildi(x.k, '45');
    await t.say(x.k.id, 9);
    assert.equal(await t.gidis(x, 4), 0);
    const c = await t.istek<Sonuc>('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {});
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual(await t.firmada(x), [[10, 20]]);
    assert.equal(await t.elleKalan(x), 25);
  });
});
