import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { emirBitir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5401: parça hem adımın kararını hem malzemesinin giriş kontrolünü bekler; ya da işin bir bölümü kola ayrılmıştır. Adetler [serbest, bekleyen, red].
describe('5401 malzemesi kararını bekleyen ve kola ayrılan parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac, adimaBasla, adimaSay, ayarla, defter, gecir, hurdaSay, isEmriNo, istasyon, kararVer, kisi, kolAyir, lotun, malKabul, o, statu, tx, urunu, yer } = gecenKararOrtami('stok_gecen_malzeme');
  const malzemeyi = async (partiId: number, yeri: Yer, kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar = 40_000n): Promise<void> => {
    const kisiId = (await kisi('yonetici')).id;
    await tx((db) => kaliteDegistir(db, kisiId, { malzemeId: yer.hm, konumId: yeri.konum, partiId, statuId: null, kaynak, hedef, miktar, uretimEmriId: null, aciklama: 'ORN giriş kontrolü' }));
  };
  const ROTALAR = [['son adım', 2], ['ara adım', undefined]] as const;
  const isAc = async (adimlar: 2 | undefined, ek: { op20Ham?: true } = {}): Promise<{ e: Emir; op20: () => Promise<number[]> }> => {
    const e = await ac({ op30: await istasyon('talasli'), ...ek, ...(adimlar === undefined ? {} : { adimlar }) });
    return { e, op20: () => (adimlar === undefined ? lotun(e.parti, 20) : urunu(e)) };
  };
  const MALZEMESI = '2 adet (ürün|parça) serbest kalmadı: malzemesi karar beklerken sayılmış\\. Malzeme kabul edilince sayımını azaltıp yeniden girin; kabul yazılamıyorsa ürünün lotuna uygunsuzluk açın\\.';

  for (const [ad, adimlar] of ROTALAR) {
    test(`yan malzemesi karar beklerken sayılan parça (${ad}): önceki adımın onayı serbest bırakmaz, reddi bulur; malzeme kabul edilip yeniden girilince serbesttir`, async () => {
      for (const [ne, sonuc] of [['onay', [0, 5, 0]], ['ret', [0, 3, 2]]] as const) {
        const { e, op20 } = await isAc(adimlar, { op20Ham: true }), yan = await malKabul({ ...e, ist: yer.freze }, '40');
        await malzemeyi(yan, yer.freze, 'serbest', 'karar_bekliyor');
        await adimaSay(e, 10, 3);
        await adimaSay(e, 10, 2, true);
        await gecir(e, 3);
        await gecir(e, 2, 'karar_bekliyor');
        await adimaSay(e, 20, 5);
        assert.deepEqual(await op20(), [0, 5, 0]);
        assert.match(await kararVer(e, 10, ne), ne === 'onay' ? new RegExp(`^${MALZEMESI}$`) : /^2 adet sonraki adıma geçmişti; orada kırmızıya alındı\.$/);
        assert.deepEqual(await op20(), sonuc, ne);
        await malzemeyi(yan, yer.freze, 'karar_bekliyor', 'serbest', 35_000n);
        await adimaSay(e, 20, -5);
        await adimaSay(e, 20, 5);
        assert.deepEqual(await op20(), ne === 'onay' ? [5, 0, 0] : [3, 0, 2], `${ne}: yeniden girilen`);
        await defter();
      }
    });
    test(`hammaddesi karar beklerken sayılan parça (${ad}): ret kendi ilk parçasını bağlar, onaylanan da kalan gibi malzemesini bekler`, async () => {
      for (const [ne, sonuc] of [['onay', [0, 6, 0]], ['ret', [0, 4, 2]]] as const) {
        const { e, op20 } = await isAc(adimlar);
        await malzemeyi(e.parti, e.ist, 'serbest', 'karar_bekliyor');
        await adimaSay(e, 10, 4);
        await adimaSay(e, 10, 2, true);
        await adimaSay(e, 20, 6);
        assert.deepEqual(await op20(), [0, 6, 0]);
        await kararVer(e, 10, ne);
        assert.deepEqual(await op20(), sonuc, ne);
        await defter();
      }
    });
  }

  test('yan malzemesi şartlı alınmış parça, önceki adımın onayıyla serbest değil şartlı olur; sağlam malzemeyle sayılan serbesttir', async () => {
    for (const [ad, adimlar] of ROTALAR) {
      const { e, op20 } = await isAc(adimlar, { op20Ham: true }), yan = await malKabul({ ...e, ist: yer.freze }, '40');
      // Emrin OP 20 parçası: [serbest ve şartlı, bekleyen, red], şartlısı.
      const sartli = async (): Promise<number> => (await o().vt.tek<{ m: number }>(
        `SELECT COALESCE(sum(b.miktar), 0)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.kalite_durumu = 'sartli' AND (p.uretim_emri_id = $1 OR (p.id = $2 AND b.statu_id = $3))`, [e.id, e.parti, statu.get(20)]))!.m;
      const say = async (saglam: number, bekleyen: number): Promise<void> => {
        await adimaSay(e, 10, saglam);
        await adimaSay(e, 10, bekleyen, true);
        await gecir(e, saglam);
        await gecir(e, bekleyen, 'karar_bekliyor');
        await adimaSay(e, 20, saglam + bekleyen);
      };
      await malzemeyi(yan, yer.freze, 'serbest', 'sartli');
      await say(3, 2);
      assert.deepEqual([await op20(), await sartli()], [[0, 2, 0], 3], ad);
      assert.equal(await kararVer(e, 10, 'onay'), '');
      assert.deepEqual([await op20(), await sartli()], [[0, 0, 0], 5], `${ad}: onaydan sonra`);
      await malzemeyi(yan, yer.freze, 'sartli', 'serbest', 35_000n);
      await say(1, 2);
      await kararVer(e, 10, 'onay');
      assert.deepEqual([await op20(), await sartli()], [[3, 0, 0], 5], `${ad}: sağlam malzemeyle`);
      await defter();
    }
  });
  test('hammaddesi karar beklerken sayılan parça, sayısı ya da hurdası azaltılınca adımın sonradan verilmiş kararıyla serbest kalmaz', async () => {
    for (const [ad, adimlar] of ROTALAR) for (const [ne, op20nin, op10un] of [['onay', [0, 6, 0], [0, 5, 0]], ['ret', [0, 4, 2], [0, 3, 2]]] as const) {
      const { e, op20 } = await isAc(adimlar);
      await malzemeyi(e.parti, e.ist, 'serbest', 'karar_bekliyor');
      await adimaSay(e, 10, 4);
      await adimaSay(e, 10, 2, true);
      await adimaSay(e, 20, 6);
      await kararVer(e, 10, ne);
      await adimaSay(e, 20, -6);
      assert.deepEqual([await lotun(e.parti, 10), await op20()], [op20nin, [0, 0, 0]], `${ad}: ${ne}`);
      const { e: h } = await isAc(adimlar);
      await malzemeyi(h.parti, h.ist, 'serbest', 'karar_bekliyor');
      await adimaSay(h, 10, 4);
      await adimaSay(h, 10, 2, true);
      await gecir(h, 6, 'karar_bekliyor');
      await hurdaSay(h, 20, 1);
      await kararVer(h, 10, ne);
      assert.deepEqual(await lotun(h.parti, 10), op10un, `${ad}: ${ne}, hurdada`);
      await hurdaSay(h, 20, -1);
      assert.deepEqual(await lotun(h.parti, 10), [op10un[0], op10un[1] + 1, op10un[2]], `${ad}: ${ne}, hurdası düzeltilen`);
      await defter();
    }
  });

  describe('kola ayrılan parça', () => {
    // OP 10'da ve OP 20'de verilen adet; adımlar kararı beklerken biter.
    const bitir = async (e: Emir, ...opler: number[]): Promise<void> => {
      await ayarla('uretim-emirleri.terminal-ilk-parca-bitirme', 'gec');
      const operator = await kisi('operator');
      for (const op of opler) {
        const isEmriId = await isEmriNo(e.id, op);
        await tx((db) => operatorTerminaliyle(db, () => emirBitir(db, operator, e.id, undefined, undefined, isEmriId)));
      }
    };
    test('OP 20 kola ayrılınca kol sağlamdan alır; üst emrin bekleyeni üst emirde kalır ve kararını bulur', async () => {
      const { e } = await isAc(undefined);
      await adimaSay(e, 10, 8);
      await adimaSay(e, 10, 4, true);
      await bitir(e, 10);
      await gecir(e, 8);
      await gecir(e, 4, 'karar_bekliyor');
      const kol = { ...e, id: await kolAyir(e.id, 4) };
      await adimaSay(e, 20, 8);
      assert.deepEqual(await lotun(e.parti, 20), [4, 4, 0]);
      await adimaBasla(kol, 20);
      await adimaSay(kol, 20, 4);
      assert.deepEqual(await lotun(e.parti, 20), [8, 4, 0]);
      await kararVer(e, 10, 'ret');
      assert.deepEqual(await lotun(e.parti, 20), [8, 0, 4]);
      await defter();
    });
    test('OP 30 kola ayrılınca OP 10\'un kararını bekleyen parça kolda da bekler; üst emrin kararı onu kolda bulur', async () => {
      for (const [ne, kalan, kolda] of [['onay', [2, 0, 0], [5, 0, 0]], ['ret', [0, 0, 2], [3, 0, 2]]] as const) {
        const e = await ac({ op30: await istasyon('talasli'), adimlar: 4 });
        await adimaSay(e, 10, 3);
        await adimaSay(e, 10, 4, true);
        await gecir(e, 3);
        await gecir(e, 4, 'karar_bekliyor');
        await adimaSay(e, 20, 7);
        await bitir(e, 10, 20);
        const kol = { ...e, id: await kolAyir(e.id, 5, 40, 3) };
        await adimaBasla(kol, 30);
        await adimaSay(kol, 30, 5);
        assert.deepEqual([await lotun(e.parti, 20), await lotun(e.parti, 30)], [[0, 2, 0], [3, 2, 0]]);
        await kararVer(e, 10, ne);
        assert.deepEqual([await lotun(e.parti, 20), await lotun(e.parti, 30)], [kalan, kolda], ne);
        await defter();
      }
    });
  });
});
