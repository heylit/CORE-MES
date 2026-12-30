import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istasyonLotKarari, partiKaliteDurumuYap } from './disari.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import { tutanOlcumu } from './tutan-olcum-ortak.test.ts';

// 5563 3b-1b (23): tutanı henüz yazılmayan yollar. Sınıf başına, denemenin tutup kayıtta görünmeyen adedi; artarsa ya da kapanırsa deneme düşer.
const BILINEN_EKSIKLER = { fason_donusu: 4, lot_reddi: 5, elle_kalite: 40 } as const;

describe('5563 tutanı henüz yazılmayan yollar (gerçek PostgreSQL)', { timeout: 120_000 }, () => {
  const t = gecenKararOrtami('stok_tutan_eksik');
  const { alindi, basla, dondu, ekle, emirAc, fasonFirma, gonder, isEmriNo, kisi, kismiFason, malKabul, o, op10, say, tx, yeniFreze, yer } = t;
  let onceki = 0;
  // Bu denemenin eklediği dilimsiz adet; dilimin bakiyeyi aştığı ya da bilinmediği yer hiç olmaz.
  const eksik = async (): Promise<number> => {
    const s = await tutanOlcumu(o()), toplam = s.dilimsiz.reduce((n, x) => n + x.bakiye - x.dilim, 0), fark = toplam - onceki;
    assert.deepEqual([s.bakiyesiz, s.bilinmiyor, s.serbestte, s.ozet.bakiyeyiAsan], [[], [], [], 0]);
    onceki = toplam;
    return fark;
  };
  const hazir = async () => { await yeniFreze(); const e = await emirAc(10); await op10(e, 10); await alindi(await gonder(e, 10), 10); return e; };

  test('fasondan kalite kontrolüne dönen parça', async () => {
    const e = await hazir(), kol = await kismiFason(e.id, 4, await fasonFirma());
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET donus_kontrolu = 'gkk' WHERE id = $1", [await isEmriNo(kol, 20)]);
    await dondu(kol, 4);
    assert.equal(await eksik(), BILINEN_EKSIKLER.fason_donusu);
  });
  test('istasyonda reddedilen lot', async () => {
    const e = await hazir();
    await basla(e.id);
    await say(e.id, 8);
    const y = await kisi('yonetici'), isEmriId = await isEmriNo(e.id, 20);
    await tx((db) => istasyonLotKarari(db, { uretimEmriId: e.id, isEmriId, istasyonId: yer.freze.id, kisiId: y.id, karar: 'ret', adet: '5', lotNo: 'ORN-LOT' }));
    assert.equal(await eksik(), BILINEN_EKSIKLER.lot_reddi);
  });
  test('Stok Merkezi\'nde elle kırmızıya çevrilen lot', async () => {
    const e = await hazir(), partiId = await malKabul({ ...e, ist: yer.freze }, '40'), { id } = await kisi('yonetici');
    assert.ok(await ekle('SELECT id FROM stok_parti WHERE id = $1', [partiId]) > 0);
    await tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef: 'red', aciklama: 'ORN' }));
    assert.equal(await eksik(), BILINEN_EKSIKLER.elle_kalite);
  });
});
