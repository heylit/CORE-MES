import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { artanOrtami } from './artan-ortak.test.ts';
import { isizCikar, lotuBagla, sahipsizBirak } from './karar-eksisi-ortak.test.ts';
import { adimCiktisiCozucusuKaydet } from './servis.ts';
import { girdiAdaylari, DEVREYE_STOK_DEGISTI } from './servis/devreye-alma.ts';
import { sktBugun } from './servis/ortak.ts';
import { kopmaAraParcaCikar, kopmaAraParcalari } from './servis/smartes-kopma.ts';
import { emrinStatuNeti } from './sorgular.ts';

// 5122: bağı kopan işin parçası son kullanma tarihi geçmiş lottaysa oradan çıkar; başka açık işin parçasına geçilmez.
describe('stok: SmartES kopmasında tarihi geçmiş kendi lotu (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, artanlar, ayrilan, bakiye, basla, denge, durumYaz, ekle, freze, gecti, isAc, istasyon, kisi, lotAc, kart, o, say, statu, yolla } = artanOrtami('kopma_skt');
  const yoneticiNo = async (): Promise<number> => (await kisi('yonetici')).id;
  const net = async (e: number): Promise<number> => Number(await emrinStatuNeti(o().vt, { uretimEmriId: e, malzemeId: yer.hm, statuId: statu.get(10)! }));
  const kopma = async (e: number) => ({
    uretimEmriId: e, onler: [{ isEmriId: await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e]), oncekiOpNo: 10, istasyonId: freze().id }],
  });
  const tarih = async (parti: number, gun = '2020-01-01'): Promise<void> => {
    await o().sahip.sorgu('INSERT INTO stok_parti_son_kullanma (parti_id, son_kullanma, kisi_id) VALUES ($1, $2, $3)', [parti, gun, await yoneticiNo()]);
  };
  // Pencerenin gösterdiği tarihi geçmiş miktar ile o lotlardan yazılan çıkış aynıdır.
  const kopar = async (e: number): Promise<[number, number][]> => {
    const g = await kopma(e);
    const gosterilen = (await kopmaAraParcalari(o().vt, g)).flatMap((x) => x.gecmisler.map((l): [string | null, number] => [l.lotNo, Number(l.miktar)]));
    const kisiId = await yoneticiNo();
    await o().vt.tx((db) => kopmaAraParcaCikar(db, { ...g, kisiId }));
    const yazilan = await o().vt.sorgu<{ parti: number; lot: string | null; miktar: number; aciklama: string }>(
      `SELECT h.parti_id::int AS parti, p.lot_no AS lot, h.miktar::float8 AS miktar, h.aciklama FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id
        WHERE h.uretim_emri_id = $1 AND h.tur = 'cikis' AND strpos(h.aciklama, 'SmartES bağı koptu') = 1 ORDER BY h.id`, [e]);
    const gecmisler = yazilan.filter((x) => x.aciklama.endsWith(` · SKT 2020-01-01 geçmiş, lot ${String(x.lot)}`));
    assert.deepEqual(gosterilen, gecmisler.map((x) => [x.lot, x.miktar]));
    return yazilan.map((x) => [x.parti, x.miktar]);
  };

  for (const bagli of [false, true]) test(`T1, T7: tarihi geçmiş lottaki kendi parçası çıkar, başka işin parçası kalır (${bagli ? 'işe bağlı' : 'ortak'} lot)`, async () => {
    const [cYeri, bYeri] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2] = [await lotAc(cYeri.konum, 5), await lotAc(bYeri.konum, 5)];
    const c = await isAc(5, cYeri, l1), b = await isAc(5, bYeri, l2);
    if (bagli) await lotuBagla(o().sahip, l2, b.id);
    await tarih(l2);
    assert.deepEqual(await kopar(b.id), [[l2, 5]]);
    assert.deepEqual([await bakiye(cYeri.konum, l1), await bakiye(bYeri.konum, l2)], [5, 0]);
    assert.deepEqual([await net(b.id), await net(c.id), await ayrilan(b.id), await ayrilan(c.id)], [0, 5, 0, 5]);
    await denge();
  });
  test('T2: tarihi geçmiş ortak lottan yalnız işin payı çıkar; başka işin ve sahipsiz parça kalır', async () => {
    const ist = await istasyon('talasli');
    const l1 = await lotAc(ist.konum, 9);
    const c = await isAc(4, ist, l1), b = await isAc(3, ist, l1), x = await isAc(2, ist, l1);
    await sahipsizBirak(o().vt, x.id, await yoneticiNo());
    await durumYaz(x.id, 'iptal');
    await tarih(l1);
    assert.deepEqual(await kopar(b.id), [[l1, 3]]);
    assert.deepEqual([await bakiye(ist.konum, l1), await net(c.id), await ayrilan(c.id)], [6, 4, 4]);
    await denge();
  });
  for (const artanli of [false, true]) test(`${artanli ? 'T4: geçerli lotta bitmiş işin artanı ve başka açık iş varken kopma durmaz' : 'T3: parçası iki lotta'}; geçmiş ve geçerli lottan kendi payı çıkar`, async () => {
    const [dYeri, ist] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2, l3] = [await lotAc(dYeri.konum, 5), await lotAc(ist.konum, 2), await lotAc(ist.konum, artanli ? 6 : 3)];
    const d = await isAc(5, dYeri, l1), b = await isAc(5, ist, l2, [2, 3]);
    const a = artanli ? await isAc(1, ist, l3) : null, c = artanli ? await isAc(2, ist, l3) : null;
    if (a !== null) await durumYaz(a.id, 'bitti');
    await tarih(l2);
    assert.deepEqual(await kopar(b.id), [[l2, 2], [l3, 3]]);
    assert.deepEqual([await bakiye(dYeri.konum, l1), await bakiye(ist.konum, l2), await bakiye(ist.konum, l3), await net(d.id)], [5, 0, artanli ? 3 : 0, 5]);
    if (a !== null && c !== null) assert.deepEqual([(await artanlar()).filter((x) => x[2] === l3), await net(c.id), await ayrilan(c.id)], [[[a.id, ist.konum, l3, 1]], 2, 2]);
    await denge();
  });
  test('T4: tarihi geçmiş ortak lotta artan ve başka açık iş varken işin payı eksilmez', async () => {
    const [dYeri, ist] = [await istasyon('talasli'), await istasyon('talasli')];
    const [l1, l2] = [await lotAc(dYeri.konum, 5), await lotAc(ist.konum, 10)];
    await isAc(5, dYeri, l1);
    const a = await isAc(1, ist, l2), c = await isAc(4, ist, l2), b = await isAc(5, ist, l2);
    await durumYaz(a.id, 'bitti');
    await tarih(l2);
    assert.deepEqual(await kopar(b.id), [[l2, 5]]);
    assert.deepEqual([await bakiye(dYeri.konum, l1), await bakiye(ist.konum, l2), await net(c.id)], [5, 5, 4]);
    await denge();
  });
  test('T5: son günü bugün olan lot geçerlidir', async () => {
    const ist = await istasyon('talasli');
    const l1 = await lotAc(ist.konum, 5);
    const b = await isAc(5, ist, l1);
    await tarih(l1, sktBugun());
    assert.deepEqual((await kopmaAraParcalari(o().vt, await kopma(b.id))).map((x) => [Number(x.miktar), x.eksik, x.gecmisler]), [[5, null, []]]);
    assert.deepEqual(await kopar(b.id), [[l1, 5]]);
  });
  test('T6: devreye alma ve düzeltmenin okuduğu adaylarda tarihi geçmiş lot yoktur', async () => {
    const ist = await istasyon('talasli');
    const l1 = await lotAc(ist.konum, 5);
    const b = await isAc(5, ist, l1);
    const g = { malzemeId: yer.hm, statuId: statu.get(10)!, konumId: ist.konum, uretimEmriId: b.id, heryer: false };
    assert.deepEqual((await girdiAdaylari(o().vt, g)).map((x) => [x.partiId, x.gecmis]), [[l1, null]]);
    await tarih(l1);
    assert.deepEqual(await girdiAdaylari(o().vt, g), []);
  });
  test('T8: işin kendi sayımı tarihi geçmiş parçasını bugünkü gibi harcar', async () => {
    const ist = await istasyon('talasli');
    const l1 = await lotAc(ist.konum, 5);
    const b = await isAc(5, ist, l1);
    await alindi(await gecti(yolla(b.id, 5, l1, { istasyonId: ist.id })), 5);
    await tarih(l1);
    await basla(b.id);
    await say(b.id, 5);
    assert.deepEqual([await bakiye(freze().konum, l1), await net(b.id)], [0, 0]);
    await denge();
  });
  test('T12: geçmiş lotta işin payı yetmezse başka işin payı alınmaz, kopma durur', async () => {
    const ist = await istasyon('talasli');
    const l1 = await lotAc(ist.konum, 7);
    const b = await isAc(5, ist, l1), c = await isAc(2, ist, l1);
    await alindi(await gecti(yolla(b.id, 2, l1, { istasyonId: ist.id })), 2);
    const kisiId = await yoneticiNo();
    await isizCikar(o().vt, { malzemeId: yer.hm, konumId: freze().konum, partiId: l1, statuId: statu.get(10)! }, 2, kisiId);
    await tarih(l1);
    const g = await kopma(b.id);
    assert.deepEqual((await kopmaAraParcalari(o().vt, g)).map((x) => [Number(x.miktar), x.eksik]), [[5, '2']]);
    await assert.rejects(o().vt.tx((db) => kopmaAraParcaCikar(db, { ...g, kisiId })), new RegExp(DEVREYE_STOK_DEGISTI, 'u'));
    assert.deepEqual([await bakiye(ist.konum, l1), await net(b.id), await net(c.id), await ayrilan(c.id)], [5, 5, 2, 2]);
    await denge();
  });
  // Adımın çıktısı tanımlıysa OP 10 parçası işin lotunda ayrı karttır ve hâli yoktur.
  test('T11: hâlsiz parçada lot işe bağlıysa sahibi bellidir, tarihi geçse de oradan çıkar', async () => {
    const yari = await kart('hammadde');
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.opNo === 10 ? yari : null));
    try {
      const ist = await istasyon('talasli');
      const l0 = await lotAc(ist.konum, 5);
      const b = await isAc(5, ist, l0);
      const satirlar = () => o().vt.sorgu<{ parti: number; miktar: number }>('SELECT parti_id::int AS parti, miktar::float8 AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL ORDER BY id', [yari]);
      const [lot] = await satirlar();
      assert.equal(lot?.miktar, 5);
      await tarih(lot.parti);
      assert.deepEqual(await kopar(b.id), [[lot.parti, 5]]);
      assert.equal((await satirlar()).reduce((t, x) => t + x.miktar, 0), 0);
    } finally {
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });
});
