// 5476 ve 5720'nin kenar durumları: ayrı ilerleyen ve katılacak kol, iptal, yarış, çıkmış ürün, aynı parçayı işleyen başka iş. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import { emirBitir, emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { dagitilanIsOrtami } from './dagitilan-is-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

const BOS = [0, 0, 0, 0];
describe('5476 dağıtılan işin kararı, kenar durumlar (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = dagitilanIsOrtami('dagitilan_kenar');
  const { adimaBasla, adimaSay, ayrilanlar, bitirBekleyerek, bol, defter, halde, isEmriNo, istek, kisi, kur, makineEkle, o, olur, sayilan, say, surumu, urunleri, yap, yer, yurut } = t;
  const durumlari = async (l: readonly Emir[]): Promise<string[]> => {
    const s = await o().vt.sorgu<{ id: number; durum: string }>('SELECT id::int, durum FROM uretim_emri WHERE id = ANY($1::int[])', [l.map((x) => x.id)]);
    return l.map((x) => s.find((y) => y.id === x.id)!.durum);
  };
  test('D5, D17: ayrı ilerleyen kol ve kendi payını sayan ana iş', async () => {
    for (const ne of ['ret', 'onay']) {
      const e = await sayilan(), kol = await bol(e, 12, null);
      await yap(kol, 12);
      await yap(e, 23);
      await yurut(e, `10${ne}`);
      assert.deepEqual([await urunleri([e, kol]), await halde(10), await halde(20)], [ne === 'ret' ? [[14, 0, 9], [12, 0, 0]] : [[23, 0, 0], [12, 0, 0]], BOS, BOS], ne);
    }
  });
  test('D5: katılacağı operasyonu olan kol katılmadan sayılır, sonra ana işin kararı gelir', async () => {
    for (const ne of ['ret', 'onay']) {
      const e = await sayilan(), kol = await bol(e, 12, 30);
      await say(kol, 20, 12);
      await yurut(e, `10${ne}`);
      assert.deepEqual([await halde(10), await halde(20)], [ne === 'ret' ? [14, 0, 9, 0] : [23, 0, 0, 0], [12, 0, 0, 0]], ne);
    }
  });
  test('D6: partide ayrılan hatalı parçanın kolu ayrı hesaptır', async () => {
    const { e, p } = await kur([10, 16]);
    await say(p[0]!, 20, 7);
    const h = await t.ayir(p[0]!.id, 3);
    await yurut(e, '10ret');
    assert.deepEqual([await halde(10), await halde(20)], [[19, 0, 9, 0], [7, 0, 0, 0]]);
    await t.reworkYap(h, 3);
    // Yeniden işlenen parça OP 20'yi geçip partiye katılır.
    const kol = { ...p[0]!, id: h.kol };
    await say(kol, 20, 3);
    await bitirBekleyerek(kol, 20);
    await say(p[0]!, 30, 10);
    await yap(p[1]!, 16);
    assert.deepEqual([await urunleri(p), await halde(10), await halde(20)], [[[10, 0, 0], [16, 0, 0]], [0, 0, 9, 0], BOS]);
  });
  test('D6: hatalı parçanın kolu onaylanan parçadan pay almaz', async () => {
    const { e, p } = await kur([10, 16]);
    await say(p[0]!, 20, 7);
    const h = await t.ayir(p[0]!.id, 3), l = [e, ...p, { ...p[0]!, id: h.kol }];
    // Kolun 3'ü partinin kendi ayrılanından geçmiştir.
    assert.deepEqual(await ayrilanlar(l), [0, 0, 16, 3]);
    await yurut(e, '10onay');
    assert.deepEqual(await ayrilanlar(l), [0, 2, 23, 3]);
  });
  test('ölçüm yüzünden ayrılan parça dağıtımdan sonra sağlam denince partilere ayrılır', async () => {
    const e = await t.ac({ baslat: 10 });
    await yurut(e, '10+20');
    await t.olc(e, true);
    await yurut(e, '10+6');
    const a = await t.dogru(await t.olc(e, false));
    await bitirBekleyerek(e, 10);
    const p = await t.dagit(e, [8, 12]);
    assert.deepEqual([a.ayrilacak, await ayrilanlar([e, ...p]), await halde(10)], [6, [0, 8, 12], [20, 6, 0, 0]]);
    await olur(t.karar(a.id, { karar: 'saglam', adet: 6 }));
    assert.deepEqual([await ayrilanlar([e, ...p]), await halde(10)], [[0, 10, 16], [26, 0, 0, 0]]);
  });
  test('D10: reddedilen parça şartlı kabul edilince ayrılan değişmez, partiler saydığında ürün kırmızı değildir', async () => {
    for (const sira of [[0, 1], [1, 0]]) {
      const { e, p } = await kur([10, 16]);
      await yurut(e, '10ret');
      await t.araCevir(e, 10, 'sartli', 9, 'red');
      assert.deepEqual(await ayrilanlar([e, ...p]), [0, 10, 16]);
      for (const op of [20, 30]) for (const i of sira) await say(p[i]!, op, [10, 25][i]!);
      const [a, b] = await urunleri(p);
      // Şartlı 9 hangi partide sayılırsa sayılsın kalan 26 serbesttir.
      assert.deepEqual([a!.map((x, i) => x + b![i]!), await halde(10), await halde(20)], [[26, 0, 0], BOS, BOS], String(sira));
    }
  });
  test('D10: uygunsuzluktayken onaylanan parça, uygunsuzluğu "kullan" diye kapanınca partilere ayrılır', async () => {
    const { e, p } = await kur([10, 16]);
    const parti = await t.ekle("SELECT parti_id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'karar_bekliyor' AND miktar > 0 ORDER BY id DESC LIMIT 1", [yer.hm, t.statu.get(10)!]);
    await t.uygunsuzlukAc('ncr-dagitilan', parti, 9, e);
    await yurut(e, '10onay');
    assert.deepEqual([await ayrilanlar([e, ...p]), await halde(10)], [[0, 10, 16], [26, 0, 9, 0]]);
    await t.kapat('ncr-dagitilan', 'Olduğu gibi kullan (müşteri onaylı)', (await t.sorulan('ncr-dagitilan')).map((x) => ({ partiId: x.partiId, miktar: x.redMiktar })));
    assert.deepEqual([await ayrilanlar([e, ...p]), await halde(10)], [[0, 13, 22], [35, 0, 0, 0]]);
  });
  test('D10: bir bölümü kabul edilen reddin kalanı yoldayken sayılırsa kırmızı kalır', async () => {
    const { e, p } = await kur([10, 16]);
    await yurut(e, '10ret');
    await t.araCevir(e, 10, 'serbest', 5, 'red');
    await t.gonder(e, 4, { kaliteDurumu: 'red', hedef: { istasyonId: yer.kalite.id } });
    for (const op of [20, 30]) for (const [i, n] of [[0, 11], [1, 20], [1, 4]] as const) await say(p[i]!, op, n);
    assert.deepEqual([await urunleri(p), await halde(20)], [[[11, 0, 0], [20, 0, 4]], BOS]);
  });
  test('D7: iptal edilen parti hesaba girmez', async () => {
    const { e, p } = await kur([10, 16]);
    await yap(p[1]!, 25);
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(p[0]!.id)}/iptal`, { surum: await surumu(p[0]!.id) }));
    await yurut(e, '10ret');
    assert.deepEqual([await urunleri(p), await halde(10)], [[[0, 0, 0], [16, 0, 9]], [10, 0, 0, 0]]);
  });
  test('kapanış: bütün partiler bekleyen parçayla biter, karar sonra gelir', async () => {
    for (const ne of ['ret', 'onay']) {
      const { e, p } = await kur([10, 16]);
      for (const [i, n] of [10, 25].entries()) for (const op of [20, 30]) { await say(p[i]!, op, n); await bitirBekleyerek(p[i]!, op); }
      assert.deepEqual([await durumlari([e, ...p]), await urunleri(p)], [['bitti', 'bitti', 'bitti'], [[10, 0, 0], [16, 9, 0]]]);
      await yurut(e, `10${ne}`);
      assert.deepEqual([await durumlari([e, ...p]), await urunleri(p)], [['bitti', 'bitti', 'bitti'], [[10, 0, 0], ne === 'ret' ? [16, 0, 9] : [25, 0, 0]]], ne);
    }
  });
  test('D8: karar ile partinin sayımı, azaltması ve bitirmesi aynı anda', async () => {
    const sayimi = async (p: Emir, op: number, adet: number): Promise<unknown> => {
      const operator = await kisi('operator'), isEmriId = await isEmriNo(p.id, op);
      return kilitlenmedeYinele(o().vt, (db) => operatorTerminaliyle(db, () => emirSayim(db, operator, p.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez', isEmriId })));
    };
    const bitir = async (p: Emir, op: number): Promise<unknown> => {
      const operator = await kisi('operator'), isEmriId = await isEmriNo(p.id, op);
      return kilitlenmedeYinele(o().vt, (db) => operatorTerminaliyle(db, () => emirBitir(db, operator, p.id, undefined, undefined, isEmriId)));
    };
    const a = await kur([10, 16]);
    for (const [i, n] of [10, 25].entries()) { await say(a.p[i]!, 20, n); await say(a.p[i]!, 30, 1); }
    await t.birlikte(t.emriTut(a.e), () => yurut(a.e, '10ret'), () => sayimi(a.p[0]!, 30, 9), () => sayimi(a.p[1]!, 30, 24));
    assert.deepEqual([await urunleri(a.p), await halde(10), await halde(20)], [[[10, 0, 0], [16, 0, 9]], BOS, BOS]);
    const b = await kur([10, 16]);
    await yap(b.p[0]!, 10);
    await yap(b.p[1]!, 25);
    await Promise.all([yurut(b.e, '10ret'), sayimi(b.p[1]!, 30, -5), bitir(b.p[0]!, 20)]);
    assert.deepEqual([await urunleri(b.p), await halde(20)], [[[10, 0, 0], [11, 0, 9]], [5, 0, 0, 0]]);
    await defter();
  });
  test('D12: kararı yetkisiz kişi veremez', async () => {
    const { e } = await kur([10, 16]);
    assert.equal((await istek('operator', 'POST', `/kalite-merkezi/ilk-parca/${String(e.id)}/karar`, { karar: 'ret', gerekce: 'ORN', isEmriId: await isEmriNo(e.id, 10) })).durum, 403);
  });
  test('D14: ret sonra kabul ya da şartlı kabul edilir', async () => {
    for (const ne of ['serbest', 'sartli'] as const) {
      const { e, p } = await kur([10, 16]);
      await yap(p[0]!, 10);
      await yap(p[1]!, 25);
      await yurut(e, '10ret');
      await t.urunuCevir(p[1]!, ne, 'red', 9);
      assert.deepEqual(await urunleri(p), [[10, 0, 0], [ne === 'serbest' ? 25 : 16, 0, 0]], ne);
    }
  });
  test('D18: ürünün bir bölümü ret gelmeden çıkmış', async () => {
    for (const [cikan, urun] of [[14, [2, 0, 9]], [16, [0, 0, 9]]] as const) {
      const { e, p } = await kur([10, 16]);
      await yap(p[0]!, 10);
      await yap(p[1]!, 25);
      await olur(istek('yonetici', 'POST', '/stok/cikis', { ...await t.urunYeri(p[1]!), miktar: String(cikan), cikisNedeni: 'numune', aciklama: 'ORN' }));
      await yurut(e, '10ret');
      assert.deepEqual(await urunleri(p), [[10, 0, 0], [...urun]]);
      await defter();
    }
  });
  test('D21: partilerin OP 20 si fason', async () => {
    const { e, p } = await kur([10, 8, 8], { fason: await t.fasonFirma() });
    for (const [i, n] of [10, 8, 8].entries()) { await t.fasonaGonder(p[i]!.id, n); await t.dondu(p[i]!.id, n); }
    await yurut(e, '10ret');
    for (const [i, n] of [10, 8, 8].entries()) await say(p[i]!, 30, n);
    assert.deepEqual([await urunleri(p), await halde(10)], [[[10, 0, 0], [8, 0, 0], [8, 0, 0]], [0, 0, 9, 0]]);
  });
  test('D21, 5701: dağıtımdan önce fasona giden ana işte kalır, partiler yalnız kendi parçalarını tutar', async () => {
    for (const ne of ['ret', 'onay']) {
      const e = await sayilan('10+26 10?9', { fason: await t.fasonFirma() });
      await t.fasonaGonder(e.id, 6);
      const p = await t.dagit(e, [10, 10]);
      assert.deepEqual(await ayrilanlar([e, ...p]), [6, 10, 10]);
      await yurut(e, `10${ne}`);
      for (const [x, n] of [[p[0]!, 10], [e, 6], [p[1]!, 10]] as const) {
        if (x !== e) await t.fasonaGonder(x.id, n);
        await t.dondu(x.id, n);
      }
      await t.partisi(e, e.id);
      for (const [x, n] of [[e, 6], [p[0]!, 10], [p[1]!, 10]] as const) await say(x, 30, n);
      assert.deepEqual([await urunleri([e, ...p]), await halde(10)], [[[6, 0, 0], [10, 0, 0], [10, 0, 0]], ne === 'ret' ? [0, 0, 9, 0] : [9, 0, 0, 0]], ne);
    }
  });
  test('E4: reddi olmayan dağıtım bugünkü gibidir', async () => {
    const e = await sayilan('10+35'), p = await t.dagit(e, [12, 23]);
    assert.deepEqual(await ayrilanlar([e, ...p]), [0, 12, 23]);
    await yap(p[0]!, 12);
    await yap(p[1]!, 23);
    assert.deepEqual(await urunleri(p), [[12, 0, 0], [23, 0, 0]]);
  });
  test('E6, E8: aynı istasyonda aynı parçayı işleyen başka iş, dağıtılan işin parçasını uyarısız almaz', async () => {
    for (const lotlu of [false, true]) for (const ne of ['bekliyor', 'ret', 'onay']) {
      const { e, p } = await kur([10, 16], lotlu ? { lotlu: true } : {});
      if (ne !== 'bekliyor') await yurut(e, `10${ne}`);
      const once = await ayrilanlar(p), b = await t.ac({ baslat: 10, ortak: e, ...(lotlu ? { lotlu: true } : {}) });
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [b.id, await makineEkle(yer.freze.id)]);
      await adimaSay(b, 10, 2, false);
      await adimaBasla(b, 20);
      assert.match(await adimaSay(b, 20, 8, false) ?? '', / 6 eksik/, `${ne} lotlu ${String(lotlu)}`);
      assert.deepEqual(await ayrilanlar(p), once, ne);
      if (lotlu) await t.ayarla('stok.uretim-lotu-akisi', null);
    }
  });
  // Doğrusu 26 serbest ürün ve OP 10'da 9 kırmızıdır: 19 sayan parti, kardeşinin saymadığı 3 sağlamı değil kırmızıyı alır.
  test('bilinen sınır 5737: payından fazla sayan parti, kardeşin sağlamı dururken kırmızıyı sayar', async () => {
    for (const lotlu of [true, false]) {
      const { e, p } = await kur([10, 16], lotlu ? { lotlu: true } : {});
      await yurut(e, '10ret');
      for (const op of [20, 30]) for (const [i, n] of [[0, 7], [1, 19]] as const) await say(p[i]!, op, n);
      assert.deepEqual([await urunleri(p), await halde(10), await halde(20)], [[[7, 0, 0], [16, 0, 3]], [3, 0, 6, 0], BOS], `lotlu ${String(lotlu)}`);
      if (lotlu) await t.ayarla('stok.uretim-lotu-akisi', null);
    }
  });
});
