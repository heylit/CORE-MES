import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { okutCozCevabi, type OkutCozCevabi, type TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';
import { type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 5417: depocunun okuttuğu kartın cevabı; her satırda sırada ne olduğu, yoldakinin hedefi ve kartı kimin nasıl göreceği.
// Rota OP 10 istasyon, OP 20 fason, OP 30 istasyon. Veriler uydurmadır (ORN-).
type MalzemeCevabi = Extract<OkutCozCevabi, { tur: 'malzeme' }>;
describe('okutulan kartın satırları: sırada ne var (gerçek PostgreSQL)', () => {
  const { o, ekle, istek, kisiler, emir, firma, statu, d, oda, istasyon } = sartliFasonOrtami('stok_depo_karti');
  let n = 0;
  const lotAc = async (): Promise<{ e: Emir; lot: number }> => {
    const e = await emir({ firma: await firma() });
    n += 1;
    const lot = await ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 1, $2, $3, $4, 7) RETURNING id', [e.id, e.malzeme, kisiler.get('yonetici'), `ORN-UL-${String(n)}`]);
    const parti = await ekle('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id, refakat_partisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id::int', [e.malzeme, `ORN-LOT-${String(n)}`, kisiler.get('yonetici'), e.id, lot]);
    return { e: { ...e, parti }, lot };
  };
  const koy = (e: Emir, konum: number, miktar: number, statuId: number | null, kalite = 'serbest') => o().sahip.sorgu(
    'INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, $6, now())', [e.malzeme, konum, e.parti, statuId, kalite, miktar]);
  const coz = async (kim: string, lot: number): Promise<MalzemeCevabi> => {
    const c = await istek(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`RP:${String(lot)}`)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const x = okutCozCevabi.parse(c.govde);
    assert.equal(x.tur, 'malzeme');
    return x as MalzemeCevabi;
  };
  const satirSirasi = (c: MalzemeCevabi, konum: number, statuId: number | null) => {
    const s = c.kartSatirlari?.find((x) => x.konumId === konum && x.statuId === statuId)?.siradaki;
    return s && { op: s.adimlar.map((a) => a.opNo), fason: s.adimlar.map((a) => a.fason), istasyon: s.adimlar.map((a) => a.istasyon?.id ?? null), neden: s.neden };
  };
  const op30 = async (e: Emir) => (await o().vt.tek<{ istasyon: number; konum: number }>(
    'SELECT m.istasyon_id AS istasyon, k.id::int AS konum FROM uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id JOIN stok_konum k ON k.istasyon_id = m.istasyon_id WHERE i.id = $1', [e.op30]))!;

  test('aynı lotun her satırı kendi sıradaki adımını söyler; aynı yerdeki iki statü karışmaz', async () => {
    const { e, lot } = await lotAc();
    const [raf, son] = [await oda(), await op30(e)];
    await koy(e, raf, 5, null);
    await koy(e, raf, 5, e.statu);
    await koy(e, raf, 2.5, statu.get(20)!, 'sartli');
    await koy(e, son.konum, 2.5, statu.get(20)!);
    const c = await coz('yonetici', lot);
    assert.deepEqual(satirSirasi(c, raf, null), { op: [10], fason: [false], istasyon: [e.ist.id], neden: null }, 'işlenmemiş ilk adıma gider');
    assert.deepEqual(satirSirasi(c, raf, e.statu), { op: [20], fason: [true], istasyon: [null], neden: null });
    assert.deepEqual(satirSirasi(c, raf, statu.get(20)!), { op: [30], fason: [false], istasyon: [son.istasyon], neden: null });
    assert.deepEqual(satirSirasi(c, son.konum, statu.get(20)!), { op: [30], fason: [false], istasyon: [son.istasyon], neden: null }, 'işleneceği istasyondaki parça da aynı adımı bekler');
    // Gönderilebilen yerler ile kartın satırları aynı şeyi söyler.
    assert.ok(c.yerler.length >= 3);
    for (const y of c.yerler) assert.deepEqual(y.siradaki, c.kartSatirlari?.find((x) => x.konumId === y.konumId && x.statuId === y.statuId)?.siradaki);
    assert.deepEqual(c.depoKarti, { atanmis: false, emirDurumu: 'planli', engel: null });
    // 5415 D10: satır fason işine adım kimliğiyle bağlanır; işlenmemişte ve OP 30'u bekleyende kimlik gelmez. Başlamamış emrin bekleyen işi yoktur.
    const adimi = (statuId: number | null) => c.kartSatirlari!.find((x) => x.konumId === raf && x.statuId === statuId)!.siradaki!.adimlar.map((a) => a.isEmriId);
    assert.deepEqual([adimi(e.statu), adimi(null), adimi(statu.get(20)!)], [[e.op20], [undefined], [undefined]]);
    assert.equal(c.fasonIsleri, undefined);
  });

  test('son adımı biten parçada adımlar bitti; rotada adımı olmayan statüde ad uydurulmaz', async () => {
    const { e, lot } = await lotAc();
    const raf = await oda();
    const [biten, yabanci] = [await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', 'OP 30', 'orn-dk-30', '#2F6FDE', 'HM') RETURNING id"),
      await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', 'ORN başka', 'orn-dk-99', '#2F6FDE', 'HM') RETURNING id")];
    const eski = (opNo: number) => (opNo === 30 ? biten : statu.get(opNo) ?? null);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun ? eski(g.opNo) : null));
    try {
      await koy(e, raf, 5, biten);
      await koy(e, raf, 5, yabanci);
      const c = await coz('yonetici', lot);
      assert.deepEqual(satirSirasi(c, raf, biten), { op: [], fason: [], istasyon: [], neden: 'bitti' });
      assert.deepEqual(satirSirasi(c, raf, yabanci), { op: [], fason: [], istasyon: [], neden: 'bilinmiyor' });
    } finally {
      adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== d.urun || d.hm === 0 || g.opNo >= 30 ? null : statu.get(g.opNo) ?? null));
    }
  });

  test('parçanın uğramadığı adım atlanır (Test 3 zz3)', async () => {
    const { e, lot } = await lotAc();
    const raf = await oda();
    await koy(e, raf, 17.5, e.statu);
    const op10 = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [e.id]);
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_hatali_kaydi (is_emri_id, uretim_emri_id, hedef_emir_id, adet, kalite_is_emri_id, kisi_id, hurda_nedeni_id)
      VALUES ($1, $2, $2, 1, $3, $4, (SELECT min(id) FROM hurda_nedeni))`, [op10, e.id, e.op20, kisiler.get('yonetici')]);
    assert.deepEqual(satirSirasi(await coz('yonetici', lot), raf, e.statu)?.op, [30]);
  });

  test('dallı rotada biten adımın ardındaki iki dal da (firması seçilmemiş fason dahil) yazar; iptal kartta alan gelmez', async () => {
    const { e, lot } = await lotAc();
    const raf = await oda();
    await koy(e, raf, 5, e.statu);
    const op10 = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [e.id]);
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri_onculu WHERE is_emri_id = ANY($1::bigint[])', [[e.op20, e.op30]]);
    for (const [dal, adim] of [['A', e.op20], ['B', e.op30]] as const) {
      await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id, dal, adet_carpani) VALUES ($1, $2, 1)', [adim, dal]);
      await o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur) VALUES ($1, $2, 'bekleyen')", [adim, op10]);
    }
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [e.op20]);
    const son = await op30(e);
    const c = await coz('yonetici', lot);
    assert.deepEqual(satirSirasi(c, raf, e.statu), { op: [20, 30], fason: [true, false], istasyon: [null, son.istasyon], neden: null });
    assert.equal(c.lotSecenekleri?.teslimEt.metin?.includes('Sıradaki'), false, 'iki dal varken tek yer yazılmaz');
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_zamani = now(), iptal_eden_kisi_id = $2 WHERE id = $1", [lot, kisiler.get('yonetici')]);
    assert.equal((await coz('yonetici', lot)).depoKarti, undefined);
  });

  test('hatalı lotunun kartında ana eylem kapalıdır: nedeni gelir', async () => {
    const { e, lot } = await lotAc();
    await koy(e, await oda(), 5, e.statu);
    assert.equal((await coz('yonetici', lot)).depoKarti?.engel, null);
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET lot_no = lot_no || '-H' WHERE id = $1", [lot]);
    assert.equal((await coz('yonetici', lot)).depoKarti?.engel, 'Kalite kararı bekliyor.');
  });

  test('yoldaki parçada hedefin adı yazar; lotun bir kısmı gönderilince kartta kalan durur', async () => {
    const { e, lot } = await lotAc();
    const [raf, son] = [await oda(), await op30(e)];
    await o().sahip.sorgu("UPDATE stok_konum SET ad = 'ORN taşlama' WHERE id = $1", [son.konum]);
    await koy(e, raf, 7.5, statu.get(20)!);
    const gonder = async (miktar: string): Promise<MalzemeCevabi> => {
      const g = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: e.malzeme, miktar, statuId: statu.get(20)!, partiId: e.parti, kaliteDurumu: 'serbest', kaynak: { konumId: raf }, hedef: { istasyonId: son.istasyon },
        refakatPartisiId: lot, kaynakKimligi: randomUUID(),
      });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      return coz('yonetici', lot);
    };
    // Bölünen pay yeni karta geçer; okutulan kartta yalnız kalan vardır.
    const bolunen = await gonder('5');
    assert.deepEqual(bolunen.kartSatirlari!.map((x) => [Number(x.miktar), Number(x.yolda), x.yoldaHedefler]), [[2.5, 0, undefined]]);
    const tamami = await gonder('2.5');
    assert.deepEqual(tamami.kartSatirlari!.map((x) => [Number(x.miktar), Number(x.yolda), x.yoldaHedefler]), [[2.5, 2.5, ['ORN taşlama']]]);
    assert.deepEqual(tamami.yerler, [], 'yoldaki yeniden gönderilemez');
    assert.equal(tamami.depoKarti!.yoldakiler, undefined, 'satırında yazan yoldaki ikinci kez sayılmaz');
  });

  for (const tur of ['sevkiyat', 'oda'] as const) {
    test(`işlenmiş parça kartla ${tur === 'oda' ? 'rafa' : 'sevkiyat alanına'} konunca partisini, statüsünü ve emrini korur; kart sırayı aynı söyler`, async () => {
      const { e, lot } = await lotAc();
      const [raf, yer] = [await oda(), await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-DK-' || upper($1::text), $1::text FROM stok_depo WHERE kod = 'ANA' RETURNING id", [tur])];
      await koy(e, raf, 5, e.statu);
      const g = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: e.malzeme, miktar: '5', statuId: e.statu, partiId: e.parti, kaliteDurumu: 'serbest', kaynak: { konumId: raf }, hedef: { konumId: yer },
        refakatPartisiId: lot, uretimEmriId: e.id, kartOnayi: true, kaynakKimligi: randomUUID(),
      });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      if (g.govde.teslim.durum === 'yolda') {
        const a = await istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '5' });
        assert.equal(a.durum, 200, JSON.stringify(a.govde));
      }
      assert.deepEqual(await o().vt.sorgu(`SELECT b.konum_id AS konum, b.statu_id AS statu, b.kalite_durumu AS kalite, b.miktar::float8 AS miktar, p.uretim_emri_id AS emir
        FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.parti_id = $1 AND b.miktar <> 0`, [e.parti]),
      [{ konum: yer, statu: e.statu, kalite: 'serbest', miktar: 5, emir: e.id }]);
      assert.deepEqual(satirSirasi(await coz('yonetici', lot), yer, e.statu), { op: [20], fason: [true], istasyon: [null], neden: null });
    });
  }

  test('numarasız kartta yola çıkan malzeme görünür: önce rafta kalanla, hepsi gidince hedefiyle', async () => {
    const e = await emir({ firma: await firma() });
    const raf = await oda();
    const kabul = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: d.hm, miktar: '10', konumId: raf }] });
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
    const p = (await o().vt.tek<{ id: number; no: string }>('SELECT id::int, lot_no AS no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [d.hm]))!;
    const a = await istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e.id, lotKodu: `LOT:${p.no}` });
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    const gonder = async (miktar: string): Promise<MalzemeCevabi> => {
      const g = await istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: d.hm, miktar, statuId: null, partiId: p.id, kaynak: { konumId: raf }, hedef: { istasyonId: e.ist.id }, kaynakKimligi: randomUUID(), refakatPartisiId: a.govde.refakat.id });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      return coz('yonetici', a.govde.refakat.id);
    };
    const yoldakiler = (c: MalzemeCevabi) => c.depoKarti!.yoldakiler!.map((x) => [Number(x.miktar), x.kaynak.konumId, x.statuId, x.hedef !== null]);
    const bir = await gonder('4');
    assert.deepEqual([bir.yerler.map((y) => Number(y.miktar)), yoldakiler(bir)], [[6], [[4, raf, null, true]]]);
    const hepsi = await gonder('6');
    assert.deepEqual([hepsi.yerler, yoldakiler(hepsi)], [[], [[4, raf, null, true], [6, raf, null, true]]]);
  });

  test('malzemeyi alan adım bitince kalan artandır, sonraki istasyona yollanmaz', async () => {
    const { e, lot } = await lotAc();
    const raf = await oda();
    await koy(e, raf, 5, null);
    await koy(e, e.ist.konum, 5, null);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE uretim_emri_id = $1 AND op_no = 10", [e.id]);
    const c = await coz('yonetici', lot);
    for (const konum of [raf, e.ist.konum]) assert.deepEqual(satirSirasi(c, konum, null), { op: [], fason: [], istasyon: [], neden: 'artan' });
  });

  test('atanmış kişi yalnız kartın işi kendi istasyonundaysa ayrılır; depo işlemi olmayanda alan gelmez', async () => {
    const { e, lot } = await lotAc();
    await koy(e, await oda(), 5, null);
    await koy(e, e.ist.konum, 5, null);
    const atanmis = async () => (await coz('alan', lot)).depoKarti?.atanmis;
    const alan = await ekle("SELECT id FROM kisi WHERE ad = 'Deneme Alan'");
    const ata = async (istasyonId: number) => { const a = await istek('yonetici', 'POST', `/istasyonlar/${String(istasyonId)}/kisiler/ata`, { kisiId: alan, yuzde: '50' }); assert.equal(a.durum, 200, JSON.stringify(a.govde)); };
    assert.equal(await atanmis(), false);
    await ata((await istasyon('talasli')).id);
    assert.equal(await atanmis(), false, 'rotada olmayan istasyon');
    await ata(e.ist.id);
    assert.equal(await atanmis(), true);
    assert.equal((await coz('operator', lot)).depoKarti, undefined);
  });
});
