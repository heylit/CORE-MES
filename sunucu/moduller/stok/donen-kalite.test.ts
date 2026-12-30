import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { donenKaliteOrtami, type Hal } from './donen-kalite-ortak.test.ts';
import type { Kol } from './donen-parca-ortak.test.ts';
import { bekleyenCevirmeler } from './kurallar.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';
import { oncekiHaller } from './servis/donen-parca.ts';
import { statuCevir } from './servis/uretim.ts';
import { DONEN_GERI, URETIM_SAYIMI } from './sorgular.ts';

// 5420: son adımda karar beklerken sayılan fason dönüşü, sayım azaltılınca sayımdan önceki yerine, statüsüne ve kalitesine döner. Veriler uydurmadır (ORN-).
const cevirme = (ileri: boolean, kalite: KaliteDurumu, miktar: bigint, alinan = false, statuId: number | null = null) => ({ ileri, alinan, statuId, kalite, miktar });
describe('stok: istasyonda bekleyen parçanın önceki hâli', () => {
  const kisa = (l: ReturnType<typeof bekleyenCevirmeler>): string => l.map((x) => `${x.alinan ? 'alınan ' : ''}${x.kalite} ${String(x.miktar)}`).join(', ');
  test('en son çevrilen önce; kalite kararı en eskiyi, azaltma o kaliteye döneni kapatır', () => {
    const ileri = [cevirme(true, 'serbest', 3n), cevirme(true, 'sartli', 2n), cevirme(true, 'serbest', 1n)];
    assert.equal(kisa(bekleyenCevirmeler(ileri, null)), 'serbest 1, sartli 2, serbest 3');
    assert.equal(kisa(bekleyenCevirmeler([...ileri, cevirme(false, 'red', 4n)], null)), 'serbest 1, sartli 1');
    assert.equal(kisa(bekleyenCevirmeler([cevirme(true, 'sartli', 2n, false, 7), cevirme(true, 'serbest', 2n, false, 7), cevirme(false, 'sartli', 2n, false, 7)], null)), 'serbest 2');
  });
  test('alınırken çevrilen ile yerinde çevrilen ayrıdır; kaydı tutmayan dönüş en yeniyi kapatır', () => {
    const ileri = [cevirme(true, 'sartli', 2n, true), cevirme(true, 'sartli', 3n)];
    assert.equal(kisa(bekleyenCevirmeler([...ileri, cevirme(false, 'sartli', 2n, true)], null)), 'sartli 3');
    assert.equal(kisa(bekleyenCevirmeler([...ileri, cevirme(false, 'serbest', 4n, true)], null)), 'alınan sartli 1');
    assert.equal(kisa(bekleyenCevirmeler([cevirme(false, 'serbest', 4n)], null)), '');
  });
  test('uygunsuzluğun kırmızıya aldığı, kapanışta kendi kaydıyla döner; reddedilen kayıt karışmaz', () => {
    const ileri = [cevirme(true, 'sartli', 2n), cevirme(true, 'serbest', 3n)];
    assert.equal(kisa(bekleyenCevirmeler([...ileri, cevirme(false, 'red', 5n), cevirme(true, 'red', 5n)], null)), 'serbest 3, sartli 2');
    assert.equal(kisa(bekleyenCevirmeler([...ileri, cevirme(false, 'red', 3n), cevirme(true, 'red', 3n)], null)), 'serbest 3, sartli 2');
    assert.equal(kisa(bekleyenCevirmeler([ileri[0]!, cevirme(false, 'red', 2n), ileri[1]!, cevirme(false, 'red', 3n), cevirme(true, 'red', 3n)], null)), 'serbest 3');
    assert.equal(kisa(bekleyenCevirmeler([cevirme(true, 'red', 3n)], null)), '');
  });
  test('yalnız yerinde ve istenen statüden çevrilen döner; alınırken çevrilen ve başka statüden gelen kalana düşer', async () => {
    const satirlar = [cevirme(true, 'sartli', 2n, true), cevirme(true, 'sartli', 3n), cevirme(true, 'serbest', 4n, false, 7)].map((x) => ({ ...x, miktar: String(x.miktar) }));
    const db = { sorgu: (metin: string) => Promise.resolve(metin.includes('CROSS JOIN LATERAL') ? satirlar : [{ id: 1 }]) } as unknown as Db;
    const oku = (uyan: (statuId: number | null) => boolean) => oncekiHaller(db, { malzemeId: 1, konumId: 1, emirler: [1] }, { partiId: 1, statuId: null, kalite: 'karar_bekliyor' }, 9000n, uyan);
    assert.deepEqual(await oku((x) => x === null), { haller: [{ statuId: null, kalite: 'sartli', miktar: 3000n }], kalan: 6000n });
    assert.deepEqual(await oku((x) => x === 7), { haller: [{ statuId: 7, kalite: 'serbest', miktar: 4000n }], kalan: 5000n });
  });
});

const BOLUMLER = ['istasyon', 'kabul', 'oda', 'statülü', 'kol', 'uygunsuzluk', 'rastgele'] as const;

for (const bolum of BOLUMLER) describe(`stok: azaltılan sayımın dönen parçası önceki kalitesine döner (gerçek PostgreSQL), ${bolum}`, { timeout: 240_000 }, () => {
  const ortam = donenKaliteOrtami(`stok_donen_kalite_${String(BOLUMLER.indexOf(bolum))}`);
  const { o, istek, olur, denge, gonder, kabul, tekFason, sonIstasyon, baslat, bolunmus, ayriTezgah, surum, parti, statu, hal, say, karar, isle, teslim, donmus, ncrAc, ncrKapat, sira } = ortam;

  if (bolum === 'istasyon' || bolum === 'kabul' || bolum === 'oda') {
    // Parça sayılmadan önce bolum'de durur, sayılınca istasyondadır.
    const ist = (x: Hal, y: Hal): Hal => {
      const s: Hal = {};
      for (const [yer, h] of [['istasyon', x], [bolum, y]] as const) for (const [k, n] of Object.entries(h)) s[`${yer} ${k}`] = (s[`${yer} ${k}`] ?? 0) + n;
      return s;
    };
    test('K1, K2, K5: şartlı dönen parça karar beklerken sayılıp azaltılınca şartlı kalır', async () => {
      const e = await donmus({ sartli: 10 }, bolum);
      await baslat(e);
      await sira(e, [
        [[4, 'B'], ist({ karar_bekliyor: 4 }, { sartli: 6 })], [[-4, 'B'], ist({}, { sartli: 10 })],
        [[10, 'B'], ist({ karar_bekliyor: 10 }, {})], [[-3, 'B'], ist({ karar_bekliyor: 7 }, { sartli: 3 })], [[-7, 'B'], ist({}, { sartli: 10 })],
      ]);
    });
    test('K3: serbest dönen parça serbest kalır', async () => {
      const e = await donmus({ serbest: 10 }, bolum);
      await baslat(e);
      await sira(e, [[[4, 'B'], ist({ karar_bekliyor: 4 }, { serbest: 6 })], [[-4, 'B'], ist({}, { serbest: 10 })], [[10], ist({ serbest: 10 }, {})]]);
    });
    test('K6: serbest ve şartlı karışık dönüş, reddedilen karantinada', async () => {
      const e = await donmus({ serbest: 5, sartli: 3, red: 2 }, bolum);
      const red = { 'karantina red': 2 };
      await baslat(e);
      await sira(e, [
        [[7, 'B'], { ...ist({ karar_bekliyor: 7 }, { sartli: 1 }), ...red }], [[-2, 'B'], { ...ist({ karar_bekliyor: 5 }, { sartli: 3 }), ...red }],
        [[-5, 'B'], { ...ist({}, { serbest: 5, sartli: 3 }), ...red }], [[8], { ...ist({ serbest: 5, sartli: 3 }, {}), ...red }], [[-8], { ...ist({}, { serbest: 5, sartli: 3 }), ...red }],
      ]);
    });
    test('K7: ilk parça onayı dönenin şartını kaldırmaz; onaylanan, sonraki azaltmada yerinde kalır (5538 a)', async () => {
      const e = await donmus({ sartli: 10 }, bolum);
      await baslat(e);
      await sira(e, [
        [[4, 'B'], ist({ karar_bekliyor: 4 }, { sartli: 6 })], ['onay', ist({ sartli: 4 }, { sartli: 6 })],
        [[6, 'B'], ist({ sartli: 4, karar_bekliyor: 6 }, {})], [[-6, 'B'], ist({ sartli: 4 }, { sartli: 6 })],
      ]);
    });
    test('K8: reddedilen parça red kalır', async () => {
      const e = await donmus({ sartli: 10 }, bolum);
      await baslat(e);
      await sira(e, [
        [[4, 'B'], ist({ karar_bekliyor: 4 }, { sartli: 6 })], ['ret', ist({ red: 4 }, { sartli: 6 })],
        [[6, 'B'], ist({ red: 4, karar_bekliyor: 6 }, {})], [[-6, 'B'], ist({ red: 4 }, { sartli: 6 })],
      ]);
    });
    test('K9: dönenden fazla sayılan azaltılınca önce yeni yazılan düşer', async () => {
      const e = await donmus({ sartli: 10 }, bolum);
      await baslat(e);
      await sira(e, [
        [[12, 'B'], ist({ karar_bekliyor: 12 }, {})], [[-1, 'B'], ist({ karar_bekliyor: 11 }, {})],
        [[-3, 'B'], ist({ karar_bekliyor: 8 }, { sartli: 2 })], [[-8, 'B'], ist({}, { sartli: 10 })],
      ]);
    });
  }

  if (bolum === 'istasyon') {
    test('K4: karar beklemeyen sayımın ardından bekleyen sayım ve ikisinin azaltılması', async () => {
      const e = await donmus({ serbest: 5, sartli: 5 }, 'istasyon');
      await baslat(e);
      const bas = { 'istasyon serbest': 5, 'istasyon sartli': 5 };
      await sira(e, [
        [[6], bas], [[4, 'B'], { 'istasyon karar_bekliyor': 4, 'istasyon serbest': 1, 'istasyon sartli': 5 }],
        [[-2, 'B'], { 'istasyon karar_bekliyor': 2, 'istasyon serbest': 3, 'istasyon sartli': 5 }], [[-2, 'B'], bas], [[-6], bas],
      ]);
    });
    test('K12: eski azaltmanın serbeste çevirdiği parça bugünkü kalitesiyle döner', async () => {
      const e = await donmus({ sartli: 10 }, 'istasyon');
      await baslat(e);
      await say(e, 4, true);
      const { konum } = await sonIstasyon(e);
      await o().vt.tx((db) => statuCevir(db, ortam.kisiler.get('operator')!, {
        malzemeId: e.malzeme, konumId: konum, partiId: e.parti, kaynakStatuId: null, hedefStatuId: null, kaynakKalite: 'karar_bekliyor', hedefKalite: 'serbest',
        miktar: 4000n, aciklama: `${URETIM_SAYIMI}ORN · OP 30${DONEN_GERI}`, uretimEmriId: e.id,
      }));
      await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, duzeltme)
        SELECT emir_id, is_emri_id, kisi_id, istasyon_id, tur, -4, true FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'karar_bekliyor'`, [e.id]);
      const eski = { 'istasyon serbest': 4, 'istasyon sartli': 6 };
      assert.deepEqual(await hal(e), eski);
      await sira(e, [
        [[4, 'B'], { 'istasyon karar_bekliyor': 4, 'istasyon sartli': 6 }], [[-4, 'B'], eski],
        [[7, 'B'], { 'istasyon karar_bekliyor': 7, 'istasyon sartli': 3 }], [[-7, 'B'], eski],
      ]);
    });
  }

  if (bolum === 'statülü') {
    const statulu = (): void => adimStatusuCozucusuKaydet(async (_db, g) => (g.opNo >= 30 ? statu.get(20)! : null));
    for (const yer of ['istasyon', 'kabul'] as const) for (const kalite of ['serbest', 'sartli'] as const) test(`K10: son adımın kendi statüsü varken ${yer}, ${kalite}`, async () => {
      const e = await donmus({ [kalite]: 10 }, yer);
      statulu();
      await baslat(e);
      const bas = { [`${yer} ${kalite}`]: 10 };
      await sira(e, [
        [[4, 'B'], { 'istasyon* karar_bekliyor': 4, [`${yer} ${kalite}`]: 6 }], [[-4, 'B'], bas],
        [[4], { [`istasyon* ${kalite}`]: 4, [`${yer} ${kalite}`]: 6 }], [[-4], bas],
        [[10, 'B'], { 'istasyon* karar_bekliyor': 10 }], [[-3, 'B'], { 'istasyon* karar_bekliyor': 7, [`${yer} ${kalite}`]: 3 }], [[-7, 'B'], bas],
      ]);
    });
  }

  if (bolum === 'kol') {
    for (const yer of ['istasyon', 'kabul'] as const) {
      test(`K11: bölünen partiler üst işin şartlı parçasını sayar, azaltan yalnız kendisininkini geri verir (${yer})`, async () => {
        const e = await donmus({ sartli: 10 }, 'kabul');
        const [a, b] = await bolunmus(e, [6, 4]) as [Kol, Kol];
        for (const k of [a, b]) {
          await ayriTezgah(k);
          if (yer === 'istasyon') await teslim(k, 'sartli', { istasyonId: (await sonIstasyon(k)).istasyon }, k.adet);
          await baslat(k);
        }
        await say(a, 6, true); await say(b, 4, true);
        assert.deepEqual(await hal(e), { 'istasyon karar_bekliyor': 10 });
        await say(b, -4, true);
        assert.deepEqual(await hal(e), yer === 'istasyon' ? { 'istasyon karar_bekliyor': 6, 'istasyon sartli': 4 } : { 'istasyon karar_bekliyor': 6, 'kabul sartli': 4 });
        await say(a, -6, true);
        assert.deepEqual(await hal(e), { [`${yer} sartli`]: 10 });
        await denge();
      });
      test(`K11: üste katılan partiyle birlikte sayılan şartlı parça (${yer})`, async () => {
        const e = await tekFason('karantina');
        const c = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum: await surum(e.id) });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        for (const k of [await parti(e, c.govde.altEmirId, 4), { ...e, adet: 6 }]) {
          await gonder(k.id, k.op20, k.adet);
          await olur(kabul(k, k.op20, k.adet));
          await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(k.op20)}/karar`, { sartli: k.adet }));
        }
        if (yer === 'istasyon') await teslim(e, 'sartli', { istasyonId: (await sonIstasyon(e)).istasyon }, 10);
        await baslat(e);
        for (const [fark, bekleyen] of [[7, 7], [3, 10], [-4, 6], [-6, 0]] as const) {
          await say(e, fark, true);
          const h = await hal(e);
          assert.equal(h['istasyon karar_bekliyor'] ?? 0, bekleyen);
          assert.equal(h[`${yer} sartli`] ?? 0, 10 - bekleyen);
        }
        await denge();
      });
    }
  }

  if (bolum === 'uygunsuzluk') {
    const HALLER = { 'lotla': { isli: false }, 'iş emriyle': {}, 'iş emriyle 3 adet': { miktar: 3 } };
    for (const [ad, g] of Object.entries(HALLER)) for (const adetler of [{ sartli: 10 }, { serbest: 5, sartli: 5 }]) for (const yer of ['istasyon', 'kabul'] as const) {
      test(`uygunsuzluk açılıp kapandıktan sonra azaltılan parça önceki kalitesine döner: ${ad}, ${JSON.stringify(adetler)}, ${yer}`, async () => {
        const e = await donmus(adetler, yer);
        const bas = await hal(e);
        await baslat(e);
        const sayilmis = await isle(e, [8, 'B']);
        await ncrKapat(await ncrAc(e, g));
        assert.deepEqual(await hal(e), sayilmis, 'kapanış parçayı önceki hâline döndürür');
        await isle(e, [-3, 'B']);
        assert.deepEqual(await isle(e, [-5, 'B']), bas);
      });
    }
  }

  if (bolum === 'kol') {
    for (const adetler of [{ sartli: 10 }, { serbest: 5, sartli: 5 }]) test(`iki parti kabuldeki parçayı sayar, biri azaltır, öteki reddedilir: ${JSON.stringify(adetler)}`, async () => {
      const e = await donmus(adetler, 'kabul');
      const [a, b] = await bolunmus(e, [6, 4]) as [Kol, Kol];
      for (const k of [a, b]) { await ayriTezgah(k); await baslat(k); }
      await say(a, 4, true); await say(b, 4, true);
      const orta = await hal(e);
      assert.equal(orta['istasyon karar_bekliyor'], 8);
      await say(a, -4, true);
      await karar(b, 'ret');
      const son = await hal(e);
      // a serbestin 4'ünü, b kalan serbest 1 ile şartlıdan 3'ünü almıştı; a'nınki geri döndü.
      assert.deepEqual(son, 'serbest' in adetler ? { 'istasyon red': 4, 'kabul serbest': 4, 'kabul sartli': 2 } : { 'istasyon red': 4, 'kabul sartli': 6 });
      await denge();
    });
    test('aynı anda iki partinin azaltması ikisi de yazılır; aynı işte onay ile azaltmadan önce yazılan geçerlidir', async () => {
      const e = await donmus({ sartli: 10 }, 'kabul');
      const [a, b] = await bolunmus(e, [6, 4]) as [Kol, Kol];
      for (const k of [a, b]) { await ayriTezgah(k); await baslat(k); await say(k, 4, true); }
      await Promise.all([say(a, -4, true), say(b, -4, true)]);
      assert.deepEqual(await hal(e), { 'kabul sartli': 10 });
      await say(a, 4, true);
      const sonuc = await Promise.allSettled([karar(a, 'onay'), say(a, -4, true)]);
      assert.equal(sonuc[0].status, 'fulfilled');
      assert.deepEqual(await hal(e), sonuc[1].status === 'rejected' ? { 'istasyon sartli': 4, 'kabul sartli': 6 } : { 'kabul sartli': 10 });
      await denge();
    });
    for (const sonra of ['hatalı', 'bölme'] as const) test(`karar beklerken sayılan parçadan sonra ${sonra}: azaltma şartlıya döner`, async () => {
      const e = await donmus({ sartli: 10 }, 'istasyon');
      await baslat(e);
      await say(e, 4, true);
      if (sonra === 'hatalı') await ortam.hatali(e.id, 2); else await bolunmus(e, [3, 3]);
      await say(e, -2, true); await say(e, -2, true);
      assert.deepEqual(await hal(e), { 'istasyon sartli': 10 });
      await denge();
    });
  }

  if (bolum === 'rastgele') {
    // Tohum sabittir: düşen sıra aynen yeniden koşar.
    const uretec = (t: number) => (n: number): number => { t = (t * 1103515245 + 12345) % 2147483648; return Math.floor((t / 2147483648) * n); };
    for (const tohum of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) test(`K14: rastgele sayım ve azaltma, tohum ${String(tohum)}`, async () => {
      const r = uretec(tohum * 7919);
      const sartli = 1 + r(9);
      const e = await donmus({ serbest: 10 - sartli, sartli }, 'kabul');
      // Şartlının bir bölümü istasyona alınır; iki yerden birlikte sayılır.
      const alinan = r(sartli + 1);
      if (alinan > 0) await teslim(e, 'sartli', { istasyonId: (await sonIstasyon(e)).istasyon }, alinan);
      const bas = await hal(e);
      await baslat(e);
      let bekleyen = 0, saglam = 0;
      const iz: string[] = [];
      const yap = async (adet: number, b: boolean): Promise<void> => {
        if (adet === 0) return;
        iz.push(`${String(adet)}${b ? 'B' : ''}`);
        const h = await isle(e, b ? [adet, 'B'] : [adet]);
        if (b) bekleyen += adet; else saglam += adet;
        const topla = (k: string): number => Object.entries(h).filter(([x]) => x.endsWith(k)).reduce((t, [, n]) => t + n, 0);
        assert.equal(topla('karar_bekliyor'), bekleyen, iz.join(' '));
        assert.equal(Object.values(h).reduce((t, n) => t + n, 0), 10, iz.join(' '));
        if (bekleyen === 0) assert.equal(topla('sartli'), sartli, iz.join(' '));
      };
      for (let i = 0; i < 10; i += 1) {
        const b = r(2) === 0, sayilan = b ? bekleyen : saglam, bos = 10 - bekleyen - saglam;
        await yap(r(2) === 0 && bos > 0 ? 1 + r(bos) : -r(sayilan + 1), b);
        if (r(4) === 0) {
          const once = await hal(e);
          iz.push('uygunsuzluk');
          await ncrKapat(await ncrAc(e));
          assert.deepEqual(await hal(e), once, iz.join(' '));
        }
      }
      await yap(-bekleyen, true);
      await yap(-saglam, false);
      assert.deepEqual(await hal(e), bas, iz.join(' '));
    });
  }
});
