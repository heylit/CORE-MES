import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { dilimOzeti, tutanlarTamam } from './tutan-olcum-ortak.test.ts';

// 5563 3b-1b: tutma, tutulan malzemeden yapılan parçaya ve ürüne geçer; sayım azaltılınca geri döner.
describe('5563 tutulan malzemeden yapılan parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = gecenKararOrtami('stok_tutan_malzeme');
  const { ac, adimaSay, alindi, basla, emirAc, gecir, gonder, kapat, karisik, kararVer, malKabul, o, op10, statu, tamir, uygunsuzlukAc, yeniFreze, yer } = t;
  const ozet = (hm = yer.hm): Promise<string[]> => dilimOzeti(o(), hm, { statu });
  const op20 = async (): Promise<string[]> => (await ozet()).filter((x) => x.startsWith('20:'));
  const urunOzeti = async (e: Emir): Promise<string[]> => dilimOzeti(o(), await t.ekle('SELECT malzeme_no AS id FROM uretim_emri WHERE id = $1', [e.id]), { emir: e.id });
  const tamam = (ne?: string): Promise<void> => tutanlarTamam(o(), ne);
  let sira = 0;
  const kimlik = (): string => `ORN-TM-${String(sira += 1)}`;
  // OP 20 taşınan parçaya yan malzeme katar; yan malzemenin lotu uygunsuzdur.
  const yanli = async (): Promise<{ e: Emir; u: string }> => {
    await yeniFreze();
    const e = await emirAc(20, { op20Ham: true }), u = kimlik();
    await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
    await uygunsuzlukAc(u, await malKabul({ ...e, ist: yer.freze }, '40'), undefined, undefined);
    return { e, u };
  };

  test('yan malzemesi uygunsuz ara operasyon: çıktı o kaydın tutmasındadır, azaltılınca girdi tutanıyla döner (11, 13)', async () => {
    const { e, u } = await yanli();
    await adimaSay(e, 20, 5);
    assert.deepEqual(await op20(), [`20:red 5 [uygunsuzluk ${u}:acik]`]);
    assert.deepEqual((await ozet()).filter((x) => !x.startsWith('20:')), [`red 35 [uygunsuzluk ${u}:acik]`]);
    await tamam('sayıldı');
    await adimaSay(e, 20, -2);
    assert.deepEqual(await ozet(), [`20:red 3 [uygunsuzluk ${u}:acik]`, `red 37 [uygunsuzluk ${u}:acik]`]);
    await tamam('azaltıldı');
    // Arada kapanan kayıt: dönen malzeme son hükmüyledir.
    await kapat(u, 'Hurda');
    await adimaSay(e, 20, -1);
    assert.deepEqual(await ozet(), [`20:red 2 [uygunsuzluk ${u}:birakmayan]`, `red 38 [uygunsuzluk ${u}:birakmayan]`]);
    await tamam('kapandı, azaltıldı');
  });

  test('parçanın kendisi ve yan malzemesi ayrı kayıtlarda tutulu: çıktıda iki tutan, adet bir kez (12)', async () => {
    const { e, u } = await yanli(), p = kimlik();
    await uygunsuzlukAc(p, e.parti, undefined, undefined);
    await adimaSay(e, 20, 5);
    assert.deepEqual(await op20(), [`20:red 5 [uygunsuzluk ${u}:acik,uygunsuzluk ${p}:acik]`]);
    await tamam('sayıldı');
    await adimaSay(e, 20, -5);
    const s = await ozet();
    assert.ok(s.includes(`10:red 20 [uygunsuzluk ${p}:acik]`), JSON.stringify(s));
    await tamam('bütünü azaltıldı');
  });

  test('zincir: kırmızı girdiyle sayılan parça sonraki operasyona ve ürüne tutanıyla geçer, sonra sayımlar azaltılır (33)', async () => {
    const { e, u } = await yanli();
    // OP 30 ayrı tezgahtadır: iki adım aynı anda sürer.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 30', [e.id, await t.makineEkle(yer.freze.id)]);
    await adimaSay(e, 20, 6);
    await t.adimaBasla(e, 30);
    await adimaSay(e, 30, 4);
    await tamam('ürün');
    assert.ok([...await urunOzeti(e), ...await ozet()].filter((x) => x.includes(`${u}:acik`)).length >= 2);
    await adimaSay(e, 30, -3);
    await tamam('OP 30 azaltıldı');
    await adimaSay(e, 20, -3);
    await tamam('OP 20 azaltıldı');
    await adimaSay(e, 30, 1);
    await tamam('yeniden sayıldı');
  });

  test('kırmızı girdiyle yapılan ürün: ürün girişi azaltılınca malzeme ve ürün tutanlarıyla kalır', async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 }), u = kimlik();
    await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
    await uygunsuzlukAc(u, e.parti, undefined, undefined);
    await adimaSay(e, 20, 6);
    assert.deepEqual(await urunOzeti(e), [`red 6 [uygunsuzluk ${u}:acik]`]);
    await adimaSay(e, 20, -2);
    assert.deepEqual([await urunOzeti(e), (await ozet()).filter((x) => x.startsWith('10:'))], [[`red 4 [uygunsuzluk ${u}:acik]`], [`10:red 16 [uygunsuzluk ${u}:acik]`]]);
    await tamam();
  });

  test('stoktan elle çıkan kırmızı parça: dilim azalır, bakiyeyi aşmaz (34)', async () => {
    const e = await ac({ opler: [10] });
    await adimaSay(e, 10, 6, true);
    await kararVer(e, 10, 'ret');
    await t.elleDus(e, 2, 'red');
    assert.deepEqual(await ozet(), ['10:red 4 [ilk_parca 10:acik]']);
    await tamam();
  });

  // Tutulan parçalı iş bölünür: tutan adetle birlikte bölünür, toplam değişmez (29).
  const tutanli = async (): Promise<{ e: Emir; u: string }> => {
    await yeniFreze();
    const e = await emirAc(12), u = kimlik();
    await op10(e, 12); await alindi(await gonder(e, 12), 12);
    await uygunsuzlukAc(u, e.parti, undefined, undefined);
    return { e, u };
  };
  const adedi = async (parca: string): Promise<number> => (await ozet()).filter((x) => x.includes(parca)).reduce((n, x) => n + Number(x.split(' ')[1]), 0);
  test('tutulan parçalı iş partilere dağıtılır, sayılır, biri kapanır (29)', async () => {
    const { e, u } = await tutanli(), once = await adedi(`${u}:acik`);
    const { altEmirIdleri } = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await t.surumu(e.id), partiler: [{ adet: 5 }, { adet: 7 }] }));
    assert.equal(await adedi(`${u}:acik`), once, 'dağıtma tutulan adedi değiştirmez');
    await tamam('dağıtıldı');
    const kol = { ...e, id: altEmirIdleri[0]! };
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 20', [kol.id, await t.makineEkle(yer.freze.id), yer.freze.id]);
    await basla(kol.id);
    await adimaSay(kol, 20, 3);
    await tamam('kol saydı');
    await tamir(u);
    await tamam('kapandı');
    assert.equal(await adedi(':acik'), 0);
  });
  test('bekleyen ve reddedilen parçalı işten kısmi fason ayrılır (29)', async () => {
    const e = await karisik({ adimlar: 4 });
    await tamam('kuruldu');
    const once = [...await ozet()].filter((x) => x.includes('ilk_parca'));
    await t.kismiFason(e.id, 2, await t.fasonFirma(), false);
    await tamam('ayrıldı');
    assert.deepEqual((await ozet()).filter((x) => x.includes('ilk_parca')), once);
    await kararVer(e, 10, 'ret');
    await tamam('reddedildi');
  });

  // Aynı tohum aynı diziyi verir. Kuralın reddettiği adım atlanır; yapılan her adımdan sonra kayıt stokla karşılaştırılır.
  for (const tohum of [1, 2, 3, 4, 5, 6]) {
    test(`rastgele dizi ${String(tohum)}: say, azalt, karar ver, uygunsuzluk aç ve kapat`, async () => {
      let x = tohum * 7919;
      const zar = (n: number): number => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor(x / 65536) % n; };
      const e = await karisik({ adimlar: tohum % 2 === 0 ? 4 : 2 }), acik: string[] = [], yapilan: string[] = [];
      const isler: [string, () => Promise<unknown>][] = [
        ['op10 say', () => adimaSay(e, 10, 1 + zar(3), zar(2) === 0)], ['op10 azalt', () => adimaSay(e, 10, -1 - zar(2), zar(2) === 0)],
        ['gecir', () => gecir(e, 1 + zar(2), zar(2) === 0 ? 'karar_bekliyor' : undefined)],
        ['op20 say', () => adimaSay(e, 20, 1 + zar(3), zar(3) === 0)], ['op20 say', () => adimaSay(e, 20, 1 + zar(3))], ['op20 azalt', () => adimaSay(e, 20, -1 - zar(2), zar(3) === 0)],
        ['karar', () => kararVer(e, zar(3) === 0 ? 20 : 10, zar(2) === 0 ? 'onay' : 'ret')],
        ['uygunsuzluk', async () => { const u = kimlik(); await uygunsuzlukAc(u, e.parti, 1 + zar(3), e); acik.push(u); }],
        ['kapat', async () => { const u = acik.shift(); if (u !== undefined) await (zar(2) === 0 ? tamir(u) : kapat(u, 'Hurda')); }],
      ];
      for (let i = 0; i < 14; i += 1) {
        const [ad, is] = isler[zar(isler.length)]!;
        try { await is(); } catch (h) {
          if (h instanceof UygulamaHatasi || (h instanceof assert.AssertionError && /"kod":/.test(h.message))) continue;
          throw h;
        }
        yapilan.push(ad);
        await tamam(yapilan.join(', '));
      }
      assert.ok(yapilan.length >= 5, yapilan.join(', '));
    });
  }
});
