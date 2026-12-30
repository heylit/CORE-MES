import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { GelecekSepetCevabi, IstasyonSepetiCevabi, MalzemeIstegiCevabi, OkutarakAlCevabi, YerdekiStokCevabi } from '#paylasilan/sozlesme/stok.ts';
import { listedekiHazir } from './fason-adet-ortak.test.ts';
import { gizliParcaOrtami } from './gizli-parca-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { emrinOrtuluPayi } from './servis/rezerv-emri.ts';
import { hareketYaz } from './sorgular.ts';

// 5048: gizli parçanın listede görünmesi, öteki alma yolları, aile, hammadde, kalite ve küsurat; senaryo gizli-parca-ortak'tadır.
describe('5048: gizli parçanın listesi ve öteki yolları (gerçek PostgreSQL)', () => {
  const t = gizliParcaOrtami('stokgizliparcayol');
  const { alindi, ayriMakine, basla, bYolla, cYolla, eksiliB, emirAc, emirsiz, fasonFirma, gonder, durumYaz, isEmriNo, istek, kisiler, kolAyir, kur, lotsuzGetir, lotsuzParcali, makineEkle, o, oldu, olur, op10, pay, ret, saglam, satir, say, statu, tx, yer, yeniFreze } = t;
  const V1 = 'V1 kendi ürettiği';
  type Satirlar = readonly { uretimEmriId?: number | null | undefined; miktar: string }[];
  const isleri = (l: Satirlar): [number | null, number][] => l.filter((x) => Number(x.miktar) > 0).map((x) => [x.uretimEmriId ?? null, Number(x.miktar)]);
  const listeler = async () => ({
    masaustu: isleri((await olur(istek<YerdekiStokCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/yerdeki-stok?istasyonId=${String(yer.freze.id)}`))).satirlar.filter((x) => x.malzemeId === yer.hm && x.statuId === statu.get(10))),
    sepet: isleri((await olur(istek<IstasyonSepetiCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(yer.freze.id)}`))).satirlar.filter((x) => x.malzemeId === yer.hm && x.statuId === statu.get(10))),
  });

  test("T21: gönderme listesi ve istasyon sepeti C'nin 3 parçasını C'nin adıyla gösterir; gönderince düşer", async () => {
    for (const hal of [V1, 'V2 ayrılmış, sahibi yazılmamış']) {
      const { c } = await kur(hal);
      assert.deepEqual(await listeler(), { masaustu: [[c, 3]], sepet: [[c, 3]] }, hal);
      await oldu(cYolla(c, 2));
      assert.deepEqual(await listeler(), { masaustu: [[c, 1]], sepet: [[c, 1]] }, hal);
    }
    await saglam();
  });
  test("T21: gizli parça yokken liste değişmez; bitmiş işin gizli parçası açık iş gibi eklenmez", async () => {
    await yeniFreze();
    const c = (await lotsuzParcali(3)).e.id;
    assert.deepEqual(await listeler(), { masaustu: [[c, 3]], sepet: [[c, 3]] });
    const k = await kur(V1);
    await t.bitir(k.c);
    assert.deepEqual(await listeler(), { masaustu: [], sepet: [] });
    await saglam();
  });
  test('T20, V3: bitmiş işin artanı ve ona ayrılmış açık iş gizliyken de görünürkenki kuralla gider; işsiz gizli parça gitmez', async () => {
    const dene = async (gizli: boolean, ayrilmis: boolean): Promise<[number, string]> => {
      await yeniFreze();
      const a = (await lotsuzParcali(3)).e.id;
      await t.bitir(a);
      const c = ayrilmis ? (await emirAc(3)).id : a;
      if (ayrilmis) await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 3)', [yer.hm, statu.get(10), c]);
      if (gizli) { await eksiliB(); await ret(cYolla(null)); }
      const r = await cYolla(c);
      return [r.durum, r.govde.mesaj ?? ''];
    };
    assert.deepEqual([await dene(true, false), await dene(true, true)], [await dene(false, false), await dene(false, true)]);
    await saglam();
  });
  test("T8: C'nin gönderimi ile C'nin sayımı aynı anda; parça bir kez gider, sayılan eksik C'nin adına yazılır", async () => {
    const { b, c } = await kur(V1);
    await basla(c);
    const [g, s] = await Promise.allSettled([cYolla(c), say(c, 3)]);
    assert.equal(s.status, 'fulfilled');
    assert.ok(g.status === 'fulfilled' && [200, 400, 409].includes(g.value.durum), JSON.stringify(g));
    if (g.status === 'fulfilled' && g.value.durum === 200) await alindi(g.value.govde.teslim!, 3);
    assert.deepEqual([(await pay(b.id))[1], (await pay(c))[1]], [3, g.status === 'fulfilled' && g.value.durum === 200 ? 3 : 0]);
    await saglam();
  });
  test("T9: sahipsiz parça sonradan C'ye ayrılırsa B'nin eksiği yeniden açılır ve B parçasını gönderir", async () => {
    await yeniFreze(); await emirsiz(3);
    const b = await eksiliB();
    assert.equal((await pay(b.id))[1], 0);
    const c = (await emirAc(3)).id;
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 3)', [yer.hm, statu.get(10), c]);
    assert.equal((await pay(b.id))[1], 3);
    await alindi(await oldu(bYolla(b)), 3);
    await alindi(await oldu(cYolla(c)), 3);
    await saglam();
  });
  test("T23: C'nin ayrılanı öteki satırdaki parçasıyla karşılanıyorsa sahipsiz 3, B'nin eksiğini kapatır", async () => {
    await yeniFreze(); await emirsiz(3);
    const c = await emirAc(3);
    await op10(c, 3);
    const b = await eksiliB();
    assert.deepEqual([(await pay(b.id))[1], (await pay(c.id))[0]], [0, 3]);
    await ret(cYolla(c.id));
    await saglam();
  });
  for (const neden of ['iş kapanmışsa', 'işin şartlı parçası varsa'] as const) test(`T23: ${neden} ayrılan, sahipsiz 3'ün B'nin eksiğini kapatmasını engellemez`, async () => {
    await yeniFreze(); await emirsiz(3);
    const c = await emirAc(3);
    if (neden === 'iş kapanmışsa') await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 3)', [yer.hm, statu.get(10), c.id]);
    else {
      await op10(c, 3);
      await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: c.ist.konum, partiId: c.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: 3000n, uretimEmriId: c.id, aciklama: 'ORN' }));
    }
    const b = await eksiliB();
    if (neden === 'iş kapanmışsa') { assert.equal((await pay(b.id))[1], 3); await durumYaz(c.id, 'iptal'); }
    assert.equal((await pay(b.id))[1], 0);
    await saglam();
  });
  test('T10: kol ile ana iş aynı gizli satırda; ikisi toplam 4 gönderir, fazlası gitmez', async () => {
    await yeniFreze();
    const c = await emirAc(4, { hamYeri: yer.depo });
    await gonder(c, 4, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: c.ist.id } });
    await op10(c, 4);
    await lotsuzGetir(c, 4);
    const kol = await kolAyir(c.id, 2);
    const b = await eksiliB(4);
    await oldu(cYolla(kol, 2)); await oldu(cYolla(c.id, 2));
    await ret(cYolla(kol, 1)); await ret(cYolla(c.id, 1));
    assert.equal((await pay(b.id))[1], 4);
    await saglam();
  });
  test('T11: hammadde satırı işe bölünmez; gizlenen hammadde gönderilmez ve satır daha eksiye inmez', async () => {
    await yeniFreze();
    const c = await emirAc(3, { hamYeri: yer.depo });
    await gonder(c, 3, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: c.ist.id } });
    await op10(c, 3);
    const ham = async () => Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND parti_id IS NULL', [yer.hm, c.ist.konum]))!.m);
    assert.equal(await ham(), -3);
    const d = await emirAc(3, { hamYeri: yer.depo });
    const r = await istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: yer.hm, miktar: '3', statuId: null, partiId: null, kaynak: { istasyonId: c.ist.id }, hedef: { istasyonId: yer.depo.id }, uretimEmriId: d.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(r.durum, 400, r.govde.mesaj);
    assert.equal(await ham(), -3);
    await saglam();
  });
  test('T12: gizli parça sınırı eksik yokken tek okumadır; eksikli satırda iş sayısıyla artmaz', async () => {
    const sayim = async (): Promise<number> => {
      let n = 0;
      const sayan = new Proxy(o().vt as Db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      await emrinOrtuluPayi(sayan, { malzemeId: yer.hm, konumId: yer.freze.konum, statuId: statu.get(10)! }, 0);
      return n;
    };
    await yeniFreze();
    await lotsuzParcali(3);
    assert.equal(await sayim(), 1, 'eksik yokken tek okuma');
    await eksiliB();
    const bir = await sayim();
    await lotsuzParcali(3); await eksiliB(2);
    assert.equal(await sayim(), bir);
  });
  test("T13: okutarak alma; önizleme C'nin parçasını gösterir, C kendi adıyla alır, işsiz ve fazla alınmaz", async () => {
    const { b, c } = await kur(V1);
    const yerKodu = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [yer.freze.konum]))!.kod;
    const kod = `MLZ:${String(yer.hm)}`;
    const on = await olur(istek<OkutarakAlCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/okutarak-al?kod=${encodeURIComponent(kod)}&yerKodu=${encodeURIComponent(yerKodu)}`));
    assert.deepEqual(isleri(on.satirlar.filter((x) => x.statuId === statu.get(10))), [[c, 3]]);
    const al = (emir: number | null, miktar: number) => istek('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', {
      kod, yerKodu, istasyonId: yer.depo.id, partiId: null, statuId: statu.get(10), miktar: String(miktar), uretimEmriId: emir, kaynakKimligi: randomUUID() });
    assert.equal((await al(null, 3)).durum, 400);
    assert.equal((await al(c, 4)).durum, 400);
    await olur(al(c, 3));
    assert.deepEqual([(await pay(b.id))[1], await satir()], [3, -3]);
    await saglam();
  });
  test("T13: sonraki istasyon C'nin gizli parçasını işlendiği istasyonun sepetinden çeker; fazlasını çekemez", async () => {
    await yeniFreze();
    const c = await emirAc(3, { hamYeri: yer.depo });
    await gonder(c, 3, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: c.ist.id } });
    await op10(c, 3);
    // B'nin ikinci adımı C'nin istasyonundadır; B orada, parçasını almadan sayar.
    const b = await emirAc(3, { oncekiIstasyondan: true });
    await o().sahip.sorgu(`INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, CASE op_no WHEN 10 THEN $2::int ELSE $3::int END, NULL FROM uretim_emirleri_is_emri
      WHERE uretim_emri_id = $1 AND op_no IN (10, 20)`, [b.id, b.ist.konum, c.ist.konum]);
    await op10(b, 3);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 20', [b.id, await makineEkle(c.ist.id), c.ist.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [b.id, c.ist.id]);
    await basla(b.id); await say(b.id, 3);
    const tornada = async () => (await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [yer.hm, c.ist.konum, statu.get(10)])).map((x) => Number(x.m));
    assert.deepEqual(await tornada(), []);
    const gelecek = await olur(istek<GelecekSepetCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/sepet/gelecek?istasyonId=${String(yer.freze.id)}`));
    assert.deepEqual(isleri(gelecek.satirlar.filter((x) => x.malzemeId === yer.hm && x.statuId === statu.get(10) && x.kaynak.id === c.ist.id)), [[c.id, 3]]);
    const cek = (miktar: number) => istek('yonetici', 'POST', '/stok/teslim-kutusu/sepet/cek', {
      istasyonId: yer.freze.id, kaynakIstasyonId: c.ist.id, malzemeId: yer.hm, partiId: null, statuId: statu.get(10), uretimEmriId: c.id, miktar: String(miktar), kaynakKimligi: randomUUID() });
    assert.equal((await cek(4)).durum, 400);
    await olur(cek(3));
    assert.deepEqual([(await pay(b.id))[1], await tornada()], [3, [-3]]);
    await saglam();
  });
  test("T13: istasyona gelen istek kabul edilince C'nin gizli parçası gider; fazlası gitmez", async () => {
    const { b, c } = await kur(V1);
    const ac = async () => (await olur(istek<MalzemeIstegiCevabi>('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: yer.hm, miktar: '3', istasyonId: yer.depo.id, kaynakIstasyonId: yer.freze.id, uretimEmriId: c, not: null, kaynakKimligi: randomUUID() }))).istek;
    const kabul = (i: MalzemeIstegiCevabi['istek'], miktar: number) => istek('yonetici', 'POST', `/stok/malzeme-istekleri/${String(i.id)}/kabul-et`, {
      surum: i.surum, miktar: String(miktar), partiId: null, statuId: statu.get(10), kaynakKimligi: randomUUID() });
    const i = await ac();
    assert.equal((await kabul(i, 4)).durum, 400);
    await olur(kabul(i, 3));
    await ret(cYolla(c, 1));
    assert.equal((await pay(b.id))[1], 3);
    await saglam();
  });
  test("T18: C'nin parçası gittikten sonra B kapanır; eksik C'ye geçmez", async () => {
    const { b, c } = await kur(V1);
    await alindi(await oldu(cYolla(c)), 3);
    await durumYaz(b.id, 'iptal');
    assert.equal((await pay(c))[1], 0);
    assert.equal(await satir(), -3);
    await saglam();
  });
  test("T19: C'nin aynı yerdeki reddedilmiş parçası gizli payına eklenmez", async () => {
    const { b, c } = await kur(V1);
    const red = { malzemeId: yer.hm, miktar: '2', statuId: statu.get(10)! };
    await tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'giris', girisKaynagi: 'uretim', malzemeId: red.malzemeId, miktar: red.miktar, kisiId: kisiler.get('yonetici')!, uretimEmriId: c, hedefKonumId: yer.freze.konum, hedefStatuId: red.statuId, hedefKaliteDurumu: 'red' }));
      await bakiyeDegistir(db, { malzemeId: red.malzemeId, konumId: yer.freze.konum, partiId: null, statuId: red.statuId, kaliteDurumu: 'red', fark: 2000n });
    });
    await ret(cYolla(c, 4));
    await oldu(cYolla(c, 3));
    await ret(cYolla(c, 1));
    assert.equal((await pay(b.id))[1], 3);
    await saglam();
  });
  test('T22: 0,3333 kg parçada artık kalmaz, ret olmaz', async () => {
    for (const once of ['B', 'C'] as const) {
      await yeniFreze();
      const c = await emirAc(7, { hamYeri: yer.depo, birim: '0.3333' });
      await gonder(c, 2.333, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: c.ist.id } });
      await op10(c, 7);
      await lotsuzGetir(c, 2.333);
      const b = await emirAc(7, { birim: '0.3333' });
      await op10(b, 7); await ayriMakine(b.id); await basla(b.id); await say(b.id, 7);
      await ret(cYolla(c.id, 2.334));
      const bt = once === 'B' ? await oldu(bYolla(b, 2.333)) : null;
      await alindi(await oldu(cYolla(c.id, 2.333)), 2.333);
      await alindi(bt ?? await oldu(bYolla(b, 2.333)), 2.333);
      assert.deepEqual([await pay(b.id), (await satir()) ?? 0], [[0, 0], 0], once);
      await saglam();
    }
  });
  test("5695: C'nin sonraki operasyonu fasonken listedeki hazır adet gizli parçasını da sayar; biri depoda kırmızıysa kalan 4'ü gider", async () => {
    await yeniFreze();
    const c = (await lotsuzParcali(5)).e.id;
    const [op10No, op20No] = [await isEmriNo(c, 10), await isEmriNo(c, 20)];
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = $1', [op10No, yer.freze.id]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL, makine_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, fason_firma_id = $2 WHERE id = $1', [op20No, await fasonFirma()]);
    await alindi(await oldu(cYolla(c, 1)), 1);
    await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: yer.depo.konum, partiId: null, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'red', miktar: 1000n, uretimEmriId: c, aciklama: 'ORN' }));
    await eksiliB(3);
    assert.equal(await satir(), 1);
    const gidis = async (adet: number) => {
      const denk = await listedekiHazir(o().vt, op20No, adet);
      const g = await istek<{ ayrinti?: { hazirAdet?: number }; tasinamayan?: number }>('yonetici', 'POST', `/adimli-emirler/${String(c)}/is-emirleri/${String(op20No)}/fason-gidis`, { adet });
      denk(g);
      return [g.durum, g.govde.ayrinti?.hazirAdet ?? g.govde.tasinamayan];
    };
    assert.deepEqual([await gidis(5), await gidis(4)], [[409, 4], [200, 0]]);
  });
});
