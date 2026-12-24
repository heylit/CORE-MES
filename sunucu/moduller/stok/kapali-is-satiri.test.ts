import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { GelecekSepetCevabi, IstasyonSepetiCevabi, YerdekiStokCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Teslim, Yer } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { istasyonSepeti } from './servis/teslim.ts';

// 5000: bitmiş ya da iptal edilmiş işin eksisini kapatacak parçası kaynak yerin satırlarında işiyle görünür ve o işle gönderilir. Rota: OP 10 torna,
// OP 20 freze, OP 30. Veriler uydurmadır (ORN-).
type Satir = [is: number | null, miktar: number] | [is: number | null, miktar: number, kapali: 'bitti' | 'iptal'];
describe('stok: kapanmış işin parçası yerinde işiyle görünür (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, almadanSay, bakiye, basla, bitir, denge, dondu, durumYaz, ekle, emirAc, fasonFirma, gecti, girisKarari, isAc, istasyon, istek, kapaliVeAcik, kisi, kisiler, kismiFason, kolAyir, lotAc, o, olur, op10, ret, rezerve, say, statu, surumu, tx, yolla } = kapaliEmirOrtami('stokkapaliissatiri');

  const satirlari = (l: readonly { uretimEmriId?: number | null | undefined; miktar: string; kapaliIs?: 'bitti' | 'iptal' | undefined; partiId: number | null }[], parti?: number): Satir[] =>
    l.filter((x) => Number(x.miktar) > 0 && (parti === undefined || x.partiId === parti)).map((x) => (x.kapaliIs ? [x.uretimEmriId ?? null, Number(x.miktar), x.kapaliIs] : [x.uretimEmriId ?? null, Number(x.miktar)]));
  const sepetHam = async (ist: Yer) => (await olur(istek<IstasyonSepetiCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(ist.id)}`))).satirlar;
  const sepet = async (ist: Yer, parti?: number): Promise<Satir[]> => satirlari(await sepetHam(ist), parti);
  const yerdeki = async (konumId: number, parti?: number): Promise<Satir[]> =>
    satirlari((await olur(istek<YerdekiStokCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/yerdeki-stok?konumId=${String(konumId)}`))).satirlar, parti);
  const gelecek = async (ist: Yer) => (await olur(istek<GelecekSepetCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/sepet/gelecek?istasyonId=${String(ist.id)}`))).satirlar;
  const eksi = () => bakiye(yer.freze.konum, null);

  for (const durum of ['bitti', 'iptal'] as const) {
    test(`K1, K2, K3: ${durum} işin parçası açık işinkinin yanında kendi satırındadır, sonraki yeri eksinin durduğu istasyondur; gönderilip alınınca eksi kapanır`, async () => {
      const { a, b, ist, l1 } = await kapaliVeAcik({ durum });
      assert.deepEqual([await sepet(ist, l1), await yerdeki(ist.konum, l1)], [[[b.id, 3], [a.id, 1, durum]], [[b.id, 3], [a.id, 1, durum]]]);
      const x = (await sepetHam(ist)).find((s) => s.uretimEmriId === a.id)!;
      assert.deepEqual([x.sonraki?.istasyonId, x.sonraki?.opNo, x.koken, x.rezervPayi, Number(x.yolda)], [yer.freze.id, 20, 'uretim', true, 0]);
      const t = await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id }));
      assert.deepEqual([(t as Teslim & { uretimEmriId: number }).uretimEmriId, await sepet(ist, l1)], [a.id, [[b.id, 3]]]);
      await alindi(t, 1);
      assert.deepEqual([await eksi(), await sepet(ist, l1), await bakiye(yer.freze.konum, l1)], [0, [[b.id, 3]], 0]);
    });
  }
  test('K1: başka yere gidip istasyona geri gelmiş parça da gönderilecek satırdadır; burada işlenmeyi beklemez', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 1);
    const a = await isAc(1, ist, l);
    await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: ist.id }, { hedef: yer.depo.id })), 1);
    await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: yer.depo.id }, { hedef: ist.id })), 1);
    await almadanSay(a, 1);
    await durumYaz(a.id, 'bitti');
    assert.deepEqual((await sepetHam(ist)).map((x) => [x.uretimEmriId, x.kapaliIs, x.koken, x.sonraki?.istasyonId]), [[a.id, 'bitti', 'uretim', yer.freze.id]]);
  });
  test('K3: başlamış iş arşive alınınca bir bitmiş işle aynı satırda görünür', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 2);
    const [a, c] = [await isAc(1, ist, l), await isAc(1, ist, l)];
    for (const e of [a, c]) await almadanSay(e, 1);
    await durumYaz(a.id, 'bitti');
    const r = await istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(c.id)}/arsive-al`, { surum: await surumu(c.id), onay: true });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([await sepet(ist, l), await eksi()], [[[a.id, 1, 'bitti'], [c.id, 1, 'iptal']], -2]);
    assert.deepEqual((await sepetHam(ist)).map((x) => [x.uretimEmriId, x.sonraki?.istasyonId, x.sonrakiYok]), [[a.id, yer.freze.id, null], [c.id, yer.freze.id, null]]);
    assert.deepEqual((await gelecek(yer.freze)).map((x) => x.uretimEmriId), [a.id, c.id]);
    for (const e of [c, a]) await alindi(await gecti(yolla(e.id, 1, l, { istasyonId: ist.id })), 1);
    assert.deepEqual([await sepet(ist, l), await eksi()], [[], 0]);
  });
  test('K4, E6: işin yalnız eksisi kadarı işiyle görünür, artanı emirsizdir; emirsiz artan gidince işin satırı durur', async () => {
    const { a, b, ist, l1 } = await kapaliVeAcik({ a: 3, sayilan: 1 });
    assert.deepEqual(await sepet(ist, l1), [[b.id, 3], [a.id, 1, 'bitti'], [null, 2]]);
    await gecti(yolla(a.id, 2, l1, { istasyonId: ist.id }, { emirsiz: true, hedef: yer.depo.id }));
    assert.deepEqual(await sepet(ist, l1), [[b.id, 3], [a.id, 1, 'bitti']]);
  });
  test('E7: satırın tamamı işsiz gönderilirse bugünkü gibi geçer, eksi açık kalır', async () => {
    const { a, ist, l1 } = await kapaliVeAcik({ a: 3, sayilan: 1 });
    await alindi(await gecti(yolla(a.id, 3, l1, { istasyonId: ist.id }, { emirsiz: true })), 3);
    assert.deepEqual([await eksi(), (await sepet(ist, l1)).some(([e]) => e === a.id)], [-1, false]);
  });
  test('K5: eksisi olmayan bitmiş işin parçası bugünkü gibi emirsizdir', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 5);
    const [a, b] = [await isAc(2, ist, l), await isAc(3, ist, l)];
    await durumYaz(a.id, 'bitti');
    assert.deepEqual([await sepet(ist, l), await yerdeki(ist.konum, l)], [[[b.id, 3], [null, 2]], [[b.id, 3], [null, 2]]]);
  });
  test('K6, E8: yoldaki kadarı satırdan düşer; gönderim iptal ya da reddedilince satır bir kez geri gelir', async () => {
    const { a, b, ist, l1 } = await kapaliVeAcik({ a: 2 });
    for (const yol of ['iptal-et', 'reddet'] as const) {
      const t = await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id }));
      assert.deepEqual(await sepet(ist, l1), [[b.id, 3], [a.id, 1, 'bitti']]);
      await olur(istek(yol === 'reddet' ? 'alan' : 'yonetici', 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, { surum: t.surum, ...(yol === 'reddet' ? { neden: 'ORN neden' } : {}) }));
      assert.deepEqual(await sepet(ist, l1), [[b.id, 3], [a.id, 2, 'bitti']]);
    }
  });
  test('K7, E3, E4: açık işin ayrılanı bitmiş işlerin parçasını da kapsıyorsa onların payı yine ayrılır, açık işin kendi parçası durur', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 5);
    const [a, c, b] = [await isAc(1, ist, l), await isAc(1, ist, l), await isAc(3, ist, l)];
    for (const e of [a, c]) { await almadanSay(e, 1); await durumYaz(e.id, 'bitti'); }
    for (const ayrilan of [4, 5]) {
      await rezerve(b.id, ayrilan);
      assert.deepEqual([await sepet(ist, l), await yerdeki(ist.konum, l)], [[[b.id, 3], [a.id, 1, 'bitti'], [c.id, 1, 'bitti']], [[b.id, 3], [a.id, 1, 'bitti'], [c.id, 1, 'bitti']]], String(ayrilan));
    }
    await alindi(await gecti(yolla(c.id, 1, l, { istasyonId: ist.id })), 1);
    assert.deepEqual(await sepet(ist, l), [[b.id, 3], [a.id, 1, 'bitti']]);
    await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: ist.id })), 1);
    assert.deepEqual([await sepet(ist, l), await eksi()], [[[b.id, 3]], 0]);
    await denge();
  });
  test('K7: iki bitmiş işin de eksisi ve parçası varken satırdan biri işsiz gitmişse kalan 1 yalnız eski işindir', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 2);
    const [a, c] = [await isAc(1, ist, l), await isAc(1, ist, l)];
    for (const e of [a, c]) { await almadanSay(e, 1); await durumYaz(e.id, 'bitti'); }
    await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: ist.id }, { emirsiz: true, hedef: yer.depo.id })), 1);
    assert.deepEqual(await sepet(ist), [[a.id, 1, 'bitti']]);
  });
  test('K20: iki bitmiş iş kalan tek parçayı aynı anda gönderir; biri geçer, açık işin parçası çıkmaz', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 5);
    const [a, c, b] = [await isAc(1, ist, l), await isAc(1, ist, l), await isAc(3, ist, l)];
    for (const e of [a, c]) { await almadanSay(e, 1); await durumYaz(e.id, 'bitti'); }
    await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: ist.id }, { emirsiz: true, hedef: yer.depo.id })), 1);
    const cevaplar = await Promise.all([a, c].map((e) => yolla(e.id, 1, l, { istasyonId: ist.id })));
    assert.deepEqual([cevaplar.map((x) => x.durum).sort(), await sepet(ist, l)], [[200, 400], [[b.id, 3]]]);
  });
  test('E5: iki bitmiş işin de eksisi varken satır yalnız burada parçası olanındır', async () => {
    const [ist, baska] = [await istasyon('talasli'), await istasyon('talasli')];
    // Lottaki işlenmemiş 2 parça hâlsizdir.
    const [l, l2] = [await lotAc(ist.konum, 3), await lotAc(baska.konum, 1)];
    const [a, c] = [await isAc(1, baska, l2), await isAc(1, ist, l)];
    for (const e of [a, c]) { await almadanSay(e, 1); await durumYaz(e.id, 'bitti'); }
    assert.ok(a.id < c.id);
    assert.deepEqual([await sepet(ist), await sepet(baska)], [[[null, 2], [c.id, 1, 'bitti']], [[a.id, 1, 'bitti']]]);
  });
  // A'nın 2 parçası iki lottadır, 1'i sayılmıştır; ikinci lotta B'nin 3 parçası da vardır.
  const ikiLot = async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 1), await lotAc(ist.konum, 4)];
    const a = await isAc(2, ist, l1, [1, 1]);
    const b = await isAc(3, ist, l2);
    await almadanSay(a, 1);
    await durumYaz(a.id, 'bitti');
    return { a, b, ist, l1, l2 };
  };
  test('E1: aynı eksi bir yerin iki satırında birden görünmez; öteki lottaki parça emirsizdir', async () => {
    const { a, b, ist, l1, l2 } = await ikiLot();
    assert.deepEqual([await sepet(ist, l1), await sepet(ist, l2)], [[[a.id, 1, 'bitti']], [[b.id, 3], [null, 1]]]);
    await alindi(await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id })), 1);
    assert.deepEqual([await sepet(ist, l1), await sepet(ist, l2), await eksi()], [[], [[b.id, 3], [null, 1]], 0]);
  });
  test('E2: iki yerdeki parça da eksiyi kapatabilir; biri gönderilince öteki yerdeki satır kaybolur, eski ekrandan ikincisi reddedilir', async () => {
    const { a, b, ist, l1, l2 } = await ikiLot();
    await alindi(await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id }, { emirsiz: true, hedef: yer.depo.id })), 1);
    assert.deepEqual(await sepet(ist, l2), [[b.id, 3], [a.id, 1, 'bitti']]);
    await rezerve(b.id, 4);
    await gecti(yolla(a.id, 1, l2, { istasyonId: ist.id }));
    await ret(yolla(a.id, 1, l2, { istasyonId: ist.id }), 0);
    assert.deepEqual([await sepet(ist, l2), (await sepet(yer.depo)).some((x) => x.length === 3)], [[[b.id, 3]], false]);
  });
  test('K8: fasondan dönen parça mal kabul alanındayken yerdeki stokta işiyle görünür, gönderilince eksi kapanır', async () => {
    const op30 = await istasyon('talasli');
    const a = await emirAc(2, { op30 });
    await op10(a, 2);
    await alindi(await gecti(yolla(a.id, 1, a.parti, { istasyonId: a.ist.id })), 1);
    const kol = await kismiFason(a.id, 1, await fasonFirma());
    await dondu(kol, 1);
    await girisKarari(kol, { serbest: 1 });
    await basla(a.id);
    await say(a.id, 1);
    await bitir(a.id);
    await alindi(await gecti(yolla(a.id, 1, a.parti, { istasyonId: yer.freze.id }, { hedef: op30.id, op: 20 })), 1);
    await almadanSay(a, 2);
    await bitir(a.id);
    const kabul = await ekle("SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND k.tur = 'kabul' AND b.miktar > 0", [yer.hm, statu.get(20)]);
    assert.deepEqual([await yerdeki(kabul, a.parti), await bakiye(op30.konum, null, 20)], [[[a.id, 1, 'bitti']], -1]);
    await alindi(await gecti(yolla(a.id, 1, a.parti, { konumId: kabul }, { hedef: op30.id, op: 20 })), 1);
    assert.deepEqual([await yerdeki(kabul, a.parti), await bakiye(op30.konum, null, 20)], [[], 0]);
  });
  test('K18: biten kolun satırı geldiği işin adıyla duran parçadandır; süren ana işin eksisine gereken kadarı onda kalır', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 4);
    const a = await isAc(4, ist, l);
    const kol = await kolAyir(a.id, 2);
    await almadanSay({ ...a, id: kol }, 2);
    await durumYaz(kol, 'bitti');
    const kolunki = async () => (await sepet(ist, l)).filter(([e]) => e === kol);
    assert.deepEqual(await kolunki(), [[kol, 2, 'bitti']]);
    await alindi(await gecti(yolla(kol, 2, l, { istasyonId: ist.id })), 2);
    assert.deepEqual([await kolunki(), await eksi(), await bakiye(ist.konum, l)], [[], 0, 2]);
  });
  test('K18: aynı işten ayrılan iki kol geldikleri işin aynı parçasını iki kez almaz; satırdaki başka işin artığı kolun olmaz', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 2), await lotAc(ist.konum, 2)];
    const x = await isAc(1, ist, l1);
    const a = await isAc(3, ist, l1, [1, 2]);
    const kollar = [await kolAyir(a.id, 1), await kolAyir(a.id, 1)];
    for (const id of kollar) { await almadanSay({ ...a, id }, 1); await durumYaz(id, 'bitti'); }
    for (const e of [x, a]) await durumYaz(e.id, 'iptal');
    assert.deepEqual([await sepet(ist, l1), await sepet(ist, l2)], [[[kollar[0]!, 1, 'bitti'], [null, 1]], [[kollar[1]!, 1, 'bitti'], [null, 1]]]);
  });
  test('K22: eksi başka adımın hâlindeyse buradaki parça işe ayrılmaz', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 2);
    const a = await isAc(2, ist, l);
    await alindi(await gecti(yolla(a.id, 1, l, { istasyonId: ist.id })), 1);
    await almadanSay(a, 1);
    await durumYaz(a.id, 'bitti');
    assert.deepEqual([await eksi(), await sepet(ist, l)], [0, [[null, 1]]]);
  });
  test('E10: yeniden açılan iş bugünkü açık iş satırıyla bir kez görünür; sayı düşürülünce satır kaybolur, eski ekrandan gönderim reddedilir', async () => {
    const { a, b, ist, l1 } = await kapaliVeAcik();
    await durumYaz(a.id, 'basladi');
    assert.deepEqual(await sepet(ist, l1), [[a.id, 1], [b.id, 3]]);
    await say(a.id, -1);
    await durumYaz(a.id, 'bitti');
    await rezerve(b.id, 4);
    assert.deepEqual([await sepet(ist, l1), await eksi()], [[[b.id, 4]], 0]);
    await ret(yolla(a.id, 1, l1, { istasyonId: ist.id }), 0);
  });
  test('E12: iş sonra başka makineye alınmışsa sonraki yer rotadaki yerdir; orada alınınca da eksi kapanır', async () => {
    const { a, ist, l1 } = await kapaliVeAcik();
    const yeni = await istasyon('talasli');
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no IN (20, 30)', [a.id, yeni.makine, yeni.id]);
    assert.deepEqual((await sepetHam(ist)).filter((x) => x.uretimEmriId === a.id).map((x) => x.sonraki?.istasyonId), [yeni.id]);
    await alindi(await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id }, { hedef: yeni.id })), 1);
    assert.deepEqual([await eksi(), (await sepet(ist, l1)).some(([e]) => e === a.id)], [0, false]);
  });
  test('K13: sonraki istasyon önceki sepetten çeker; eksi kapanır, satır kaybolur', async () => {
    const { a, ist, l1 } = await kapaliVeAcik();
    const x = (await gelecek(yer.freze)).filter((s) => s.uretimEmriId === a.id);
    assert.deepEqual(x.map((s) => [s.kaynak.id, Number(s.miktar), s.kapaliIs]), [[ist.id, 1, 'bitti']]);
    await olur(istek<{ teslim: Teslim }>('yonetici', 'POST', '/stok/teslim-kutusu/sepet/cek', {
      istasyonId: yer.freze.id, kaynakIstasyonId: ist.id, malzemeId: yer.hm, partiId: l1, statuId: statu.get(10), miktar: '1', uretimEmriId: a.id, kaynakKimligi: randomUUID() }));
    assert.deepEqual([await eksi(), (await gelecek(yer.freze)).some((s) => s.uretimEmriId === a.id)], [0, false]);
  });
  test('K17: şartlı parça işe ayrılmaz', async () => {
    const { a, ist, l1 } = await kapaliVeAcik({ ayriLot: true });
    await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: ist.konum, partiId: l1, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: 1000n, uretimEmriId: a.id, aciklama: 'ORN' }));
    assert.deepEqual((await sepet(ist)).filter((x) => x.length === 3), []);
  });
  test('K16: kesirli birimde satır tam miktarı yazar', async () => {
    const e = await emirAc(2, { birim: '2.5' });
    await op10(e, 2);
    await basla(e.id);
    await say(e.id, 1);
    await durumYaz(e.id, 'bitti');
    assert.deepEqual((await sepet(e.ist)).filter((x) => x[0] === e.id), [[e.id, 2.5, 'bitti']]);
  });
  test('K19: iş sayısı ve satır sayısı sepetin sorgu sayısını artırmaz', async () => {
    const [ist, k] = [await istasyon('talasli'), await kisi('yonetici')];
    const olc = async (): Promise<number> => {
      let s = 0;
      const sayan = new Proxy(o().vt as Db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      await istasyonSepeti(sayan, k, ist.id);
      return s;
    };
    const lotlar = [await lotAc(ist.konum, 4), await lotAc(ist.konum, 4)];
    const isler = [];
    for (let i = 0; i < 6; i += 1) isler.push(await isAc(1, ist, lotlar[i % 2]!));
    const yok = await olc();
    await almadanSay(isler[0]!, 1);
    await durumYaz(isler[0]!.id, 'bitti');
    const bir = await olc();
    for (const e of isler.slice(1)) { await almadanSay(e, 1); await durumYaz(e.id, 'bitti'); }
    assert.equal((await sepet(ist)).filter((x) => x[2] === 'bitti').length, 6);
    const alti = await olc();
    console.log('SORGU', yok, bir, alti);
    assert.ok(alti <= bir, `${String(bir)} / ${String(alti)}`);
  });
  test('K20: "Teslim al" ile çekmede iki kişi aynı anda; biri geçer, eksiden fazlası çekilmez ve eksi bir kez kapanır', async () => {
    for (const durum of ['bitti', 'iptal'] as const) {
      const { a, ist, l1 } = await kapaliVeAcik({ a: 3, sayilan: 1, durum });
      const [kaynak, once] = [await bakiye(ist.konum, l1), await eksi()];
      const cek = (miktar: string) => istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/teslim-kutusu/sepet/cek', {
        istasyonId: yer.freze.id, kaynakIstasyonId: ist.id, malzemeId: yer.hm, partiId: l1, statuId: statu.get(10), miktar, uretimEmriId: a.id, kaynakKimligi: randomUUID() });
      assert.equal((await cek('2')).durum, 400);
      const l = await Promise.all([cek('1'), cek('1')]);
      assert.deepEqual(l.map((c) => c.durum).sort(), [200, 400], JSON.stringify(l.map((c) => c.govde)));
      assert.deepEqual([await eksi(), await bakiye(yer.freze.konum, l1), await bakiye(ist.konum, l1)], [once + 1, 0, kaynak - 1]);
      assert.equal((await cek('1')).durum, 400);
      await denge();
    }
  });
  test('E9: eksiyi kapatan aktarmanın iki yarısı da onayla bile geri alınmaz; kapanan parça yeniden görünmez', async () => {
    const { a, ist, l1 } = await kapaliVeAcik({ a: 3, sayilan: 1 });
    const once = await eksi();
    await alindi(await gecti(yolla(a.id, 1, l1, { istasyonId: ist.id })), 1);
    assert.deepEqual((await sepet(ist, l1)).filter((x) => x[0] === a.id), []);
    const h = await o().vt.sorgu<{ id: string }>("SELECT id FROM stok_hareketi WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND aciklama LIKE '%eksiyi kapatt%' ORDER BY id DESC LIMIT 2", [yer.hm, a.id]);
    assert.equal(h.length, 2);
    const geriAl = (id: string, ek = {}) => istek('yonetici', 'POST', `/stok/hareketler/${id}/geri-al`, { aciklama: 'ORN deneme', ...ek });
    for (const { id } of h) for (const ek of [{}, { eksiOnay: true }]) {
      const r = await geriAl(id, ek);
      assert.equal(r.durum, 409);
      assert.match((r.govde as { mesaj?: string }).mesaj ?? '', /eksi kapatma yazdı, geri alınmaz/);
    }
    assert.deepEqual([await eksi(), (await sepet(ist, l1)).filter((x) => x[0] === a.id)], [once + 1, []]);
    await denge();
  });
});
