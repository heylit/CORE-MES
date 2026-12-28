import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { FasonTasimaCevabi, FasonTasiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import { sartliFasonOrtami } from './sartli-fason-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';

const uretec = (tohum: number) => { let t = tohum; return (n: number): number => { t = (t * 1103515245 + 12345) % 2147483648; return Math.floor((t / 2147483648) * n); }; };

// 5415 plan 50: bırakma, geri çekme, eksik alma, gönderme, sayım ve karantina hangi sırayla gelirse gelsin hiçbir adet kaybolmaz ya da iki kez sayılmaz.
describe('fasona gidecek parçanın bırakılması, rastgele sıra (gerçek PostgreSQL)', () => {
  const { o, ekle, istek, kisiler, uretilen, cevir, firma, gonder, yerde, istasyonda, denge } = sartliFasonOrtami('stok_fason_devri_sira');
  for (const [tohum, rota] of [[3, 'girdisiz'], [11, 'girdili'], [29, 'girdisiz'], [57, 'girdili']] as const) test(`tohum ${String(tohum)} (${rota})`, async () => {
    const rastgele = uretec(tohum);
    const salon = await ekle("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-FS' || $2::int, 'ORN Salon', 20, 20, 2, $1) RETURNING id", [kisiler.get('yonetici')!, tohum]);
    const alanId = await ekle("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', 'Sevkiyat alanı', 3, 3, 0, 4, 2) RETURNING id", [salon]);
    const alan = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, atolye_alan_id) SELECT id, 'ORN-FS-' || $1::int, 'sevkiyat', $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [tohum, alanId]);
    const f = await firma();
    const e = await uretilen({ firma: f, rota }, 10, 0);
    const beklenen = { istasyon: 10, bekleyen: 0, alanda: 0, firmada: 0 };
    const oku = async () => {
      const c = await istek<FasonTasimaCevabi>('yonetici', 'GET', `/stok/fason-adimlari/${String(e.op20)}/tasima`);
      if (c.durum === 404) return null;
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const y = c.govde.kaynaklar[0];
      return { kalan: y?.kalan ?? 0, bosta: y?.birakilabilir ?? 0, birakmalar: c.govde.birakmalar, acik: c.govde.birakmalar.reduce((t, b) => t + b.adet, 0), alanda: c.govde.alanda };
    };
    const iz: string[] = [];
    let onceki = 0;
    for (let i = 0; i < 24; i += 1) {
      const h = await oku();
      if (h === null) break;
      const adet = 1 + rastgele(3);
      const b = h.birakmalar[rastgele(Math.max(1, h.birakmalar.length))];
      const is = ['birak', 'birak', 'gericek', 'al', 'al', 'gonder', 'sayim', 'karantina', 'serbest'][rastgele(9)]!;
      let acilan = 0;
      const olur = (c: { durum: number; govde: unknown }): void => { assert.equal(c.durum, 200, `${iz.join(' ')} ${is} ${JSON.stringify(c.govde)}`); };
      if (is === 'birak' && h.bosta >= adet) {
        olur(await istek<FasonTasiCevabi>('operator', 'POST', `/stok/fason-adimlari/${String(e.op20)}/birak`, { kaynakKonumId: e.ist.konum, malzemeId: e.malzeme, statuId: e.statu, adet, gorulenKalan: h.bosta, kaynakKimligi: randomUUID() }));
        acilan = adet;
      } else if (is === 'gericek' && b !== undefined) {
        olur(await istek('operator', 'POST', `/stok/fason-devirleri/${String(b.id)}/geri-cek`, { gorulenKalan: b.adet, kaynakKimligi: randomUUID() }));
      } else if (is === 'al' && b !== undefined) {
        const alinan = Math.max(1, b.adet - rastgele(2));
        olur(await istek('alan', 'POST', `/stok/fason-devirleri/${String(b.id)}/teslim-al`, { alinan, gorulenKalan: b.adet, neden: alinan < b.adet ? 'ORN yerinde eksik' : null, okutuldu: true, hedefKonumId: alan, kaynakKimligi: randomUUID() }));
        beklenen.istasyon -= alinan; beklenen.alanda += alinan;
      } else if (is === 'gonder' && beklenen.alanda + beklenen.istasyon > adet && (rota === 'girdili' || beklenen.bekleyen === 0)) {
        // Gönderim önce sevkiyat alanından alır. Girdisiz rotada karar bekleyen parça da gider; hangisinin gideceği bu işin konusu değildir.
        assert.equal((await gonder(e, adet))[0], 0, `${iz.join(' ')} gonder`);
        const alandan = Math.min(adet, beklenen.alanda);
        beklenen.alanda -= alandan; beklenen.istasyon -= adet - alandan; beklenen.firmada += adet;
      } else if (is === 'sayim' && beklenen.istasyon > adet) {
        await o().vt.tx(async (db) => {
          const yer = { malzemeId: e.malzeme, konumId: e.ist.konum, partiId: e.parti, statuId: e.statu };
          await bakiyeDegistir(db, { ...yer, fark: BigInt(-adet * e.birim * 1000) });
          await sorgular.hareketYaz(db, hareket({ tur: 'sayim_eksik', malzemeId: e.malzeme, miktar: String(adet * e.birim), kisiId: kisiler.get('yonetici')!, partiId: e.parti, partiSecimi: 'kisi',
            kaynakKonumId: e.ist.konum, kaynakStatuId: e.statu, kaynakKaliteDurumu: 'serbest' }));
        });
        beklenen.istasyon -= adet;
      } else if (is === 'karantina' && beklenen.istasyon >= adet) {
        await cevir(e, e.ist.konum, 'serbest', 'karar_bekliyor', adet);
        beklenen.istasyon -= adet; beklenen.bekleyen += adet;
      } else if (is === 'serbest' && beklenen.bekleyen > 0) {
        await cevir(e, e.ist.konum, 'karar_bekliyor', 'serbest', beklenen.bekleyen);
        beklenen.istasyon += beklenen.bekleyen; acilan = beklenen.bekleyen; beklenen.bekleyen = 0;
      } else continue;
      iz.push(`${is}${String(adet)}`);
      const s = await oku();
      const m = async (yer: Parameters<typeof yerde>[1]): Promise<number> => Object.values(await yerde(e, yer, e.parti)).reduce((t, x) => t + x, 0) / e.birim;
      const ist = await istasyonda(e);
      assert.deepEqual({ istasyon: (ist.serbest ?? 0) / e.birim, bekleyen: (ist.karar_bekliyor ?? 0) / e.birim, alanda: await m({ konum: alan }), firmada: await m({ firma: f }) }, beklenen, iz.join(' '));
      assert.equal(s!.alanda, beklenen.alanda, iz.join(' '));
      assert.equal(s!.kalan, beklenen.istasyon, iz.join(' '));
      assert.equal(s!.acik + s!.bosta, s!.kalan, `açık ve bırakılmamış, yerdekinin tamamıdır: ${iz.join(' ')}`);
      assert.ok(s!.acik <= onceki + acilan, `bırakılmadan açık artmaz: ${iz.join(' ')}`);
      onceki = s!.acik;
    }
    assert.ok(iz.length >= 8, iz.join(' '));
    await denge();
  });
});

const ROTA: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [10, 20] },
];

// Plan 43: birleştirmede bir adet her daldan bir parçadır. Bir adette A dalı 5 kg, B dalı 2 kg; 9 adet.
describe('dalların birleştiği fason adımında bırakma (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_fason_devri_dal');
  const { o, istek, say, gidis, isKur } = t;
  test('her dalın parçası ayrı bırakılır ve alınır; alandaki adet en az gelen dalınkidir', async () => {
    const x = await isKur({ adimlar: ROTA, fasonOp: 30 });
    await say(x.k.id, 9, 0, 10);
    await say(x.k.id, 9, 0, 20);
    const ekle = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
    const salon = await ekle("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-FDD', 'ORN Salon', 20, 20, 2, $1) RETURNING id", [t.yonetici()]);
    const alanId = await ekle("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', 'Sevkiyat alanı', 3, 3, 0, 4, 2) RETURNING id", [salon]);
    const alan = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, atolye_alan_id) SELECT id, 'ORN-FDD', 'sevkiyat', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [alanId]);
    const oku = async (): Promise<FasonTasimaCevabi> => { const c = await istek<FasonTasimaCevabi>('yonetici', 'GET', `/stok/fason-adimlari/${String(x.isEmriId)}/tasima`); assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
    const olur = async (yol: string, govde: object): Promise<void> => { const c = await istek('yonetici', 'POST', yol, { ...govde, kaynakKimligi: randomUUID() }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
    const birak = async (malzemeId: number, adet: number): Promise<void> => {
      const k = (await oku()).kaynaklar.find((y) => y.malzemeId === malzemeId)!;
      await olur(`/stok/fason-adimlari/${String(x.isEmriId)}/birak`, { kaynakKonumId: k.konumId, malzemeId, statuId: k.statuId, adet, gorulenKalan: k.birakilabilir });
    };
    await birak(x.k.ham, 9);
    await birak(x.k.ikinci, 4);
    const once = await oku();
    assert.deepEqual([once.birakmalar.map((b) => [b.malzemeId === x.k.ham, b.adet]).sort(), once.kaynaklar.map((k) => [k.malzemeId === x.k.ham, k.kalan, k.birakilabilir]).sort(), once.alanda], [[[false, 4], [true, 9]], [[false, 9, 5], [true, 9, 0]], 0]);
    for (const b of once.birakmalar) await olur(`/stok/fason-devirleri/${String(b.id)}/teslim-al`, { alinan: b.adet, gorulenKalan: b.adet, neden: null, okutuldu: true, hedefKonumId: alan });
    const sonra = await oku();
    assert.deepEqual([sonra.birakmalar, sonra.kaynaklar.map((k) => [k.malzemeId === x.k.ham, k.kalan]), sonra.alanda], [[], [[false, 5]], 4]);
    assert.equal(await gidis(x, 4), 0);
    assert.deepEqual((await oku()).alanda, 0, 'alandaki dört takım gitti; A dalının artanı eşini bekler');
  });
});
