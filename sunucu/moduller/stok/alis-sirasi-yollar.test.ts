// 5511: girdinin sırası öteki yollarda ve hâllerde: ayarlar, dört kalite birlikte, bir istasyonda iki iş, tablo, elle giriş, SmartES, bugüne kadar yanlış sırayla
// yazılmış iş. Adetler [serbest, bekleyen, red]; dört kalitede sonuncusu şartlıdır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { smartesSayimi } from '../uretim-emirleri/disari.ts';
import { alisSirasiOrtami, DUZENLER } from './alis-sirasi-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

describe('5511 öteki yollarda girdinin sırası (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = alisSirasiOrtami('stok_alis_sirasi_yollar');
  const { adimaSay, ayarla, gecir, halde, isEmriNo, istek, olur, op10, op20, urun, uyariyla, yurut } = t;
  const gorunen = async (e: Emir): Promise<number[][]> => [await op10(), await op20(), await urun(e)];
  const YOK = [0, 0, 0];

  for (const duzen of DUZENLER) {
    test(`S12: "Stoğa girişi sınırlar" ayarında da aynı (${duzen.ad})`, async () => {
      await ayarla('uretim-emirleri.fazla-sayim-stogu', 'sinirla');
      try {
        for (const [olaylar, beklenen] of [
          ['10?1 10ret 10?1 10onay 10+18 20+19 30+19', [[0, 0, 1], YOK, [19, 0, 0]]],
          ['10?4 10+16 20+10 10ret', [[6, 0, 4], [10, 0, 0], YOK]],
          ['10?4 10ret 10+16 20+18', [[0, 0, 2], [16, 0, 2], YOK]],
        ] as const) {
          const e = await t.isAc(duzen);
          assert.deepEqual(await yurut(e, olaylar), [], olaylar);
          assert.deepEqual(await gorunen(e), beklenen, olaylar);
        }
      } finally { await ayarla('uretim-emirleri.fazla-sayim-stogu', null); }
    });
    test(`S8: kırmızı girince operatöre söylenir, sağlam yeterken söylenmez (${duzen.ad})`, () => uyariyla(async () => {
      const e = await t.isAc(duzen);
      await yurut(e, '10?4 10ret 10+16');
      assert.equal(await adimaSay(e, 20, 10), null);
      assert.equal(await adimaSay(e, 20, 8), '2 adet önceki adımda reddedildi, kırmızı girdi.');
    }));
    // Şartlı parça, ham maddesi şartlı kabul edilmişken sayılandır.
    test(`S13: dört kalite birlikte: önce serbest ve şartlı, eskisi önce; sonra bekleyen, en son kırmızı (${duzen.ad})`, async () => {
      const { id } = await t.kisi('yonetici');
      const hammaddeyi = async (e: Emir, kaliteDurumu: KaliteDurumu, hedef: KaliteDurumu): Promise<void> => {
        const s = (await t.o().vt.tek<{ konum: number; m: string }>('SELECT konum_id::int AS konum, miktar::text AS m FROM stok_bakiye WHERE parti_id = $1 AND statu_id IS NULL', [e.parti]))!;
        await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: e.parti, hedef, aciklama: 'ORN karar', satirlar: [{ konumId: s.konum, statuId: null, kaliteDurumu, miktar: s.m }] }));
      };
      const isAc = async (sartliEski: boolean): Promise<Emir> => {
        const e = await t.isAc(duzen);
        await yurut(e, `10?4 10ret${sartliEski ? '' : ' 10+6'} 10?3`);
        await hammaddeyi(e, 'serbest', 'sartli');
        await yurut(e, '10+5');
        if (sartliEski) { await hammaddeyi(e, 'sartli', 'serbest'); await yurut(e, '10+6'); }
        assert.deepEqual(await halde(10), [6, 3, 4, 5]);
        return e;
      };
      const sayimlar = async (sartliEski: boolean, adimlar: readonly (readonly [number, readonly number[], readonly number[]])[]): Promise<void> => {
        const e = await isAc(sartliEski);
        for (const [adet, kalan, alinan] of adimlar) {
          await yurut(e, `20+${String(adet)}`);
          assert.deepEqual([await halde(10), await halde(20)], [kalan, alinan], `${String(sartliEski)} +${String(adet)}`);
        }
      };
      await sayimlar(false, [[8, [0, 3, 4, 3], [6, 0, 0, 2]], [3, [0, 3, 4, 0], [6, 0, 0, 5]], [1, [0, 2, 4, 0], [6, 1, 0, 5]], [6, [0, 0, 0, 0], [6, 3, 4, 5]]]);
      await sayimlar(false, [[18, [0, 0, 0, 0], [6, 3, 4, 5]]]);
      await sayimlar(true, [[8, [3, 3, 4, 0], [3, 0, 0, 5]], [3, [0, 3, 4, 0], [6, 0, 0, 5]], [4, [0, 0, 3, 0], [6, 3, 1, 5]]]);
    });
    test(`S23: bir istasyonda iki iş; her biri kendi sağlamını, bitince kendi kırmızısını alır (${duzen.ad})`, async () => {
      const a = await t.isAc(duzen), b = await t.isAc(duzen, { ortak: a });
      await yurut(a, '10?4 10ret 10+16');
      await yurut(b, '10?2 10ret 10+10 20+10');
      assert.deepEqual([await op10(), await op20()], [[16, 0, 6], [10, 0, 0]]);
      await yurut(a, '20+18');
      assert.deepEqual([await op10(), await op20()], [[0, 0, 4], [26, 0, 2]]);
      await yurut(b, '20+2');
      assert.deepEqual([await op10(), await op20()], [[0, 0, 2], [26, 0, 4]]);
      await yurut(a, '30+16');
      await yurut(b, '30+10');
      assert.deepEqual([await op20(), await urun(a), await urun(b)], [[0, 0, 4], [16, 0, 0], [10, 0, 0]]);
    });
    test(`S28: SmartES sayımı, üretim girişi tablosu ve elle giriş (${duzen.ad})`, async () => {
      const yonetici = await t.kisi('yonetici');
      const smartes = async (e: Emir, op: number, adet: number): Promise<unknown> => { const isEmriId = await isEmriNo(e.id, op); return t.tx((db) => smartesSayimi(db, yonetici.id, e.id, { tur: 'saglam', adet }, { onayKimligi: 551_100 + isEmriId, isEmriId })); };
      const tablo = async (e: Emir, op: number, yeni: number) => istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
        operasyonlar: [{ isEmriId: await isEmriNo(e.id, op), saglam: { eski: null, yeni }, bitir: false }], operatorId: yonetici.id, tarih: null, neden: null, hurdaNedeniId: null, onaylanan: [] });
      const elle = async (e: Emir, op: number, saglam: number) => {
        const isEmriId = await isEmriNo(e.id, op), makineId = await t.ekle('SELECT makine_id::int AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]);
        return istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/elle-hareket`, { isEmriId, baslangic: null, bitis: null, saglam, hurda: 0, hurdaNedeniId: null, operatorId: yonetici.id, makineId, not: null, engelOnayi: true });
      };
      for (const [ad, yaz] of Object.entries({ smartes, tablo: async (e: Emir, op: number, n: number) => olur(tablo(e, op, n)), elle: async (e: Emir, op: number, n: number) => olur(elle(e, op, n)) })) {
        const e = await t.isAc(duzen);
        await yurut(e, '10?1 10ret 10?1 10onay 10+18');
        await yaz(e, 20, 19);
        await yaz(e, 30, 19);
        assert.deepEqual(await gorunen(e), [[0, 0, 1], YOK, [19, 0, 0]], ad);
      }
      const s = await t.isAc(duzen);
      await yurut(s, '10?4 10ret 10+16');
      await smartes(s, 20, 18);
      assert.deepEqual(await gorunen(s), [[0, 0, 2], [16, 0, 2], YOK]);
      for (const [ad, dene] of Object.entries({ tablo, elle })) {
        const e = await t.isAc(duzen);
        await yurut(e, '10?4 10ret 10+16');
        const c = await dene(e, 20, 18);
        assert.deepEqual([c.durum, /en çok 16 adet girilebilir/.test(c.govde.mesaj ?? '')], [409, true], `${ad} ${JSON.stringify(c.govde)}`);
        await olur(dene(e, 20, 16));
        assert.deepEqual(await gorunen(e), [[0, 0, 4], [16, 0, 0], YOK], ad);
      }
    });
    test(`S33: kararı beklenen parça varken yazılan hurda sağlamdan düşer; ret de onay da parçayı yerinde bulur (${duzen.ad})`, async () => {
      for (const [karar, sonra] of [['10ret', [14, 0, 4]], ['10onay', [18, 0, 0]]] as const) {
        const e = await t.isAc(duzen);
        await yurut(e, '10?4 10+16 20h2');
        assert.deepEqual(await op10(), [14, 4, 0]);
        assert.deepEqual([await yurut(e, karar), await op10(), await op20()], [[], sonra, YOK], karar);
      }
    });
  }

  // Kararı beklenen dört parça önce teslim edilir ve sağlamlardan önce sayılır: 5511'den önce yazılmış sayımın bıraktığı hâl de budur.
  for (const duzen of DUZENLER.filter((d) => d.is.ayri === true)) {
    const yarim = async (): Promise<Emir> => {
      const e = await t.isAc(duzen);
      await yurut(e, '10?4 10+16');
      await gecir(e, 4, 'karar_bekliyor');
      await yurut(e, '20+10');
      assert.deepEqual([await op10(), await op20()], [[10, 0, 0], [6, 4, 0]]);
      return e;
    };
    test(`S31: yarısı eski sırayla sayılmış iş; ret ilerlemiş parçayı bulur, kalan sayım doğrudur (${duzen.ad})`, async () => {
      const ret = await yarim();
      assert.deepEqual(await yurut(ret, '10ret'), ['4 adet sonraki adıma geçmişti; orada kırmızıya alındı.']);
      assert.deepEqual(await gorunen(ret), [[10, 0, 0], [6, 0, 4], YOK]);
      await yurut(ret, '20+10 30+16');
      assert.deepEqual(await gorunen(ret), [YOK, [0, 0, 4], [16, 0, 0]]);
      await yurut(ret, '30+4');
      assert.deepEqual(await gorunen(ret), [YOK, YOK, [16, 0, 4]]);
      const onay = await yarim();
      await yurut(onay, '20+10');
      assert.deepEqual(await op20(), [16, 4, 0]);
      assert.deepEqual(await yurut(onay, '10onay 30+20'), []);
      assert.deepEqual(await gorunen(onay), [YOK, YOK, [20, 0, 0]]);
    });
    test(`S34: yarısı eski sırayla sayılmış işte sayım azaltılır; reddedilen parça serbest kalmaz, eksi yoktur (${duzen.ad})`, async () => {
      for (const kararOnce of [true, false]) {
        const e = await yarim();
        await yurut(e, kararOnce ? '10ret 20-4' : '20-4 10ret');
        assert.deepEqual(await gorunen(e), [[14, 0, 0], [2, 0, 4], YOK], String(kararOnce));
        await yurut(e, '20-6');
        assert.deepEqual(await gorunen(e), [[16, 0, 4], YOK, YOK], String(kararOnce));
        // Reddedilen dört parça teslim edildiği istasyona döndü: yeniden sayılınca önce oradakiler alınır (S37).
        await yurut(e, '20+16 30+16');
        assert.deepEqual(await gorunen(e), [[4, 0, 0], YOK, [12, 0, 4]], String(kararOnce));
      }
    });
    test(`S37: istasyona yalnız reddedilen parça teslim edilmişse önce o alınır ve söylenir (${duzen.ad})`, () => uyariyla(async () => {
      const e = await t.isAc(duzen);
      await yurut(e, '10?4 10ret 10+16');
      await gecir(e, 4, 'red');
      assert.equal(await adimaSay(e, 20, 10), '4 adet önceki adımda reddedildi, kırmızı girdi.');
      assert.deepEqual([await op10(), await op20()], [[10, 0, 0], [6, 0, 4]]);
    }));
  }
  test('S27: defter ve parça geçişi tutar', () => t.tutarli(false));
});
