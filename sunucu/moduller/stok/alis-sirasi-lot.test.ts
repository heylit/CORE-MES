// 5511, ham madde: lotu kimin söylediği hurdada, başlatmada ve SmartES'te de sayılır; uyarı yalnız lotun tamamı uygunsuzsa ve lot ham maddeyse çıkar.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { alisSirasiOrtami } from './alis-sirasi-ortak.test.ts';
import { smartesSayimi } from '../uretim-emirleri/disari.ts';
import { partiKaliteDurumuYap } from './disari.ts';

describe('5511 lotu söyleyen ve uyarının sınırı (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = alisSirasiOrtami('stok_alis_sirasi_lot');
  const { baslat, hamdanSay, hamsizAc, lotGetir, lotHali, lottaKalan } = t;
  const UYGUNSUZ = /malzemesi var/;
  const bol = async (e: { id: number; ist: { konum: number } }, partiId: number, miktar: string): Promise<void> => {
    const { id } = await t.kisi('yonetici');
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef: 'red', aciklama: 'ORN uygunsuzluk', uretimEmriId: e.id, satirlar: [{ konumId: e.ist.konum, statuId: null, kaliteDurumu: 'serbest', miktar }] }));
  };
  for (const lotlu of [false, true]) {
    const akis = lotlu ? 'lot akışı açık' : 'lot akışı kapalı';
    for (const okutuldu of [true, false]) test(`S32b: başlatırken ${okutuldu ? 'kişinin okuttuğu' : 'sistemin bulduğu'} lot reddedildi, sayımda kart okutulmadı (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, a, okutuldu);
      await lotHali(a, 'red');
      const b = await lotGetir(20, { verilen: e });
      const ileti = await hamdanSay(e, 15, { kart: a });
      assert.deepEqual([await lottaKalan(a), await lottaKalan(b)], okutuldu ? [5, 20] : [20, 5]);
      if (okutuldu) assert.doesNotMatch(ileti ?? '', UYGUNSUZ); else assert.match(ileti ?? '', UYGUNSUZ);
    });
    for (const okutuldu of [true, false]) test(`S17, S32: hurda, ${okutuldu ? 'kişinin okuttuğu' : 'sistemin bulduğu'} lot reddedilmiş (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, null, false);
      await lotHali(a, 'red');
      const b = await lotGetir(20, { verilen: e });
      await hamdanSay(e, 3, { kart: a, hurda: true, ...(okutuldu ? { okutuldu: true as const } : {}) });
      assert.deepEqual([await lottaKalan(a), await lottaKalan(b)], okutuldu ? [17, 20] : [20, 17]);
    });
    test(`S38: lotun yalnız bir kısmı kırmızıysa söylenmez (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, null, false);
      await bol(e, a.parti, '5');
      const ileti = await hamdanSay(e, 10, { kart: a });
      assert.deepEqual(await t.halde(10), [10, 0, 0, 0]);
      assert.doesNotMatch(ileti ?? '', UYGUNSUZ);
    });
    test(`S28, S32: SmartES sayımında lotu sistem seçer; en eski lot reddedilmişse sağlamdan düşer (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, null, false);
      await lotHali(a, 'red');
      const b = await lotGetir(20, { verilen: e }), y = await t.kisi('yonetici'), isEmriId = await t.isEmriNo(e.id, 10);
      await t.tx((db) => smartesSayimi(db, y.id, e.id, { tur: 'saglam', adet: 3 }, { onayKimligi: 551_900 + isEmriId, isEmriId }));
      assert.deepEqual([await lottaKalan(a), await lottaKalan(b)], [20, 17]);
    });
    test(`S38: karar bekleyen hatalı parçanın lotu uygunsuz malzeme diye söylenmez (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, null, false);
      await hamdanSay(e, 4, { kart: a });
      await t.ayir(e.id, 2);
      const ileti = await hamdanSay(e, 1, { kart: a });
      assert.doesNotMatch(ileti ?? '', UYGUNSUZ);
    });
  }
});
