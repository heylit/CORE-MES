import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { KmKarantinaPartileriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { karantinaDefterineYaz } from '../kalite-merkezi/disari.ts';
import { emirSayim, isEmriKaynagiYaz } from '../uretim-emirleri/disari.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { hataliLotOrtami } from './hatali-lot-ortak.test.ts';
import { isizCikar } from './karar-eksisi-ortak.test.ts';

// 5401: ilk parça kararını bekleyen parçalar ile sonraki adımda ayrılan hatalı parça aynı hâldeyken aynı uygunsuzluğa alınmış; kapanış ve karar.
describe('5401 hatalı lot ve ilk parça bekleyenler aynı uygunsuzlukta (gerçek PostgreSQL)', () => {
  const { basla, bitir, defterTutar, hatali, istek, kisi, kur, lotStogu, o, say, tamam } = hataliLotOrtami('stok_gecen_hatali_lot');
  before(async () => {
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-ilk-parca-bitirme', '"gec"'::jsonb, min(id) FROM kisi
                            ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
  });

  const partisi = async (malzemeId: number, lotId: number): Promise<number> =>
    (await o().vt.tek<{ id: number }>('SELECT id::int AS id FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [lotId, malzemeId]))!.id;
  // OP 20, OP 10'un istasyonundadır. OP 10'da 6 sağlam, ilk parça kararını bekleyen 4; OP 20'de sağlamın sayilan kadarı sayılır, 2'si hatalı bulunup ayrılır.
  const hataliVeBekleyen = async (sayilan = 2) => {
    const x = await kur({ adet: 10, statulu: true, adim: 3 }), yonetici = await kisi('yonetici');
    const adimNo = async (opNo: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.e, opNo]))!.id;
    await o().vt.tx(async (db) => isEmriKaynagiYaz(db, yonetici, await adimNo(20), { tur: 'makine', id: x.ist[0]!.makine }));
    await basla(x.e, x.lot.id);
    await say(x.e, 6, x.lot.id);
    await o().vt.tx((db) => emirSayim(db, yonetici, x.e, sayimGovdesi.parse({ tur: 'saglam', adet: 4, refakatPartisiId: x.lot.id }), { kararBekliyor: true }));
    await bitir(x.e);
    await basla(x.e, x.lot.id);
    if (sayilan > 0) await say(x.e, sayilan, x.lot.id);
    const { lot, hLot } = await hatali(x.e, 2, x.lot);
    return { x, lot, hLot: hLot!, op10: await adimNo(10), emirNo: (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [x.e]))!.no };
  };
  // Emrin (lot verilirse yalnız o lotun) parçası uygunsuzluğa alınır; dönen, onu müşteri onayıyla kapatır. Kayıt 5385'ten öncedir: hatalı parçanın
  // lotunu da kırmızıya almıştır, bugün açılan almaz.
  const uygunsuzlukAc = async (kimlik: string, hataliPartiId: number, uretimEmriId: number | null, emir: string, lot = '') => {
    const govde = { no: kimlik, durum: 'Açık', emir, lot }, yonetici = (await kisi('yonetici')).id;
    const { surum } = await tamam(istek<{ surum: number }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null }));
    await o().vt.tx(async (db) => {
      const ayrilan = await partiKaliteDurumuYap(db, yonetici, { partiId: hataliPartiId, hedef: 'red', aciklama: `Uygunsuzluk ${kimlik} karantinası`, uretimEmriId });
      for (const { hareketId } of ayrilan) await karantinaDefterineYaz(db, kimlik, hareketId, yonetici);
    });
    return async (): Promise<void> => {
      const { partiler } = await tamam(istek<KmKarantinaPartileriCevabi>('yonetici', 'GET', `/kalite-merkezi/ncr/${kimlik}/karantina-partileri`));
      await tamam(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, {
        govde: { ...govde, durum: 'Kapalı', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'ORN-VIR' }, surum, serbestMiktarlar: partiler.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })),
      }));
    };
  };

  for (const [karar, sonra] of [['ret', 'A/hm1/10/red=4 A/hm1/10/serbest=2 A/hm1/20/serbest=2'], ['onay', 'A/hm1/10/serbest=6 A/hm1/20/serbest=2']] as const) {
    test(`kapanışta hatalı parça ilk parça bekleyenlerin yerini almaz; ilk parça kararı (${karar}) dördüne de işler`, async () => {
      const { x, lot, hLot, op10, emirNo } = await hataliVeBekleyen(), once = 'A/hm1/10/karar_bekliyor=4 A/hm1/10/serbest=2 A/hm1/20/serbest=2';
      assert.deepEqual([await lotStogu(x, lot), await lotStogu(x, hLot)], [once, 'A/hm1/10/karar_bekliyor=2']);
      const kapat = await uygunsuzlukAc(`NCR-ORN-${karar}`, await partisi(x.hm, hLot.id), x.e, emirNo);
      assert.deepEqual([await lotStogu(x, lot), await lotStogu(x, hLot)], ['A/hm1/10/red=6 A/hm1/20/red=2', 'A/hm1/10/red=2']);
      await kapat();
      assert.equal(await lotStogu(x, lot), once);
      await tamam(istek('yonetici', 'POST', `/kalite-merkezi/ilk-parca/${x.e}/karar`, { isEmriId: op10, karar, gerekce: 'ORN gerekçe' }));
      assert.equal(await lotStogu(x, lot), sonra);
      await defterTutar(x);
    });
    test(`hatalı parça uygunsuzluktayken verilen karar (${karar}) yalnız bekleyen parçaya işler; stoktan elle düşülmüş parçayı söyler, uygunsuzluğu söylemez`, async () => {
      const { x, lot, hLot, op10 } = await hataliVeBekleyen(0);
      await isizCikar(o().vt, { malzemeId: x.hm, konumId: x.ist[0]!.konum, partiId: await partisi(x.hm, lot.id), statuId: x.statu(10)! }, 1, (await kisi('yonetici')).id, 'karar_bekliyor');
      await uygunsuzlukAc(`NCR-ORN-HATALI-${karar}`, await partisi(x.hm, hLot.id), null, '', hLot.lotNo);
      assert.deepEqual([await lotStogu(x, lot), await lotStogu(x, hLot)], ['A/hm1/10/karar_bekliyor=3 A/hm1/10/serbest=4', 'A/hm1/10/red=2']);
      const { uyari } = await tamam(istek<{ uyari?: string }>('yonetici', 'POST', `/kalite-merkezi/ilk-parca/${x.e}/karar`, { isEmriId: op10, karar, gerekce: 'ORN gerekçe' }));
      assert.equal(uyari, '1 adet stokta bulunamadı; karar o parçalara işlenmedi.');
      assert.deepEqual([await lotStogu(x, lot), await lotStogu(x, hLot)], [karar === 'ret' ? 'A/hm1/10/red=3 A/hm1/10/serbest=4' : 'A/hm1/10/serbest=7', 'A/hm1/10/red=2']);
      await defterTutar(x);
    });
  }
});
