import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KOD_ONEKI } from '#paylasilan/kod-sozlugu.ts';
import type { IstasyonSepetiCevabi, MalzemeYerleriCevabi, OkutCozCevabi, RefakatKartSatirlariCevabi, SepetCevabi, TeslimBekleyenHatalilarCevabi, ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { hataliArtanOrtami } from './hatali-artan-ortak.test.ts';
import { hataliLotOrtami, kaliteOrtami, type Hata } from './hatali-lot-ortak.test.ts';
import { hatalisiDusulmus } from './servis/hatali-koruma.ts';

describe('5427 hatalı payın sınırları (gerçek PostgreSQL)', { timeout: 400_000 }, () => {
  const ortam = hataliLotOrtami('stok_hatali_artan_ek');
  const { artanKur, depo, gonder, oncedenVer } = hataliArtanOrtami(ortam, kaliteOrtami(ortam));
  const { ekle, istek, karar, o } = ortam;
  const istasyonsuz = (e: number) => o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL, makine_id = NULL WHERE uretim_emri_id = $1 AND op_no = 20', [e]);

  test('istasyonu olmayan adımda ayrılan: kararsızken tutulur, red kararından sonra lotu kilitlemez', async () => {
    const k = await artanKur({ eski: true, statulu: false }), hedef = { konumId: await depo() };
    await istasyonsuz(k.x.e);
    const tutulan = await gonder('operator', k, '5', { hedef });
    assert.equal(tutulan.durum, 400, JSON.stringify(tutulan.govde));
    assert.match(tutulan.govde.mesaj, /En çok 3 .*Kalite Merkezi/);
    await karar(k.kayit, 'red');
    assert.equal((await gonder('operator', k, '5', { hedef })).durum, 200);
  });

  test('aynı bakiye iki işe bölünmüşse pay önce hatalının işinden düşer', async () => {
    const k = await artanKur({ eski: true, statulu: false });
    const yer = { malzemeId: k.x.hm, konumId: k.x.ist[1]!.konum, partiId: k.parti, statuId: null, kaliteDurumu: 'serbest' as const };
    const baska = k.x.e + 1;
    const l = await o().vt.tx((db) => hatalisiDusulmus(db, [{ ...yer, miktar: '3', uretimEmriId: baska }, { ...yer, miktar: '2', uretimEmriId: k.x.e }]));
    assert.deepEqual(l.map((s) => [s.uretimEmriId, Number(s.miktar), s.hatali.length]), [[baska, 3, 0], [k.x.e, 0, 1]]);
  });

  test('biten işin parçasında hâl yalnız sağlam kadar değişir', async () => {
    const k = await artanKur({ eski: true, biten: true });
    const iste = (miktar: string) => istek<Hata>('yonetici', 'POST', '/stok/statu-degistir', { malzemeId: k.x.hm, konumId: k.x.ist[1]!.konum, partiId: k.parti, kaynakStatuId: k.statu, hedefStatuId: null, miktar, aciklama: 'ORN' });
    const r = await iste('5');
    assert.equal(r.durum, 400, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj, /hatalı parça var .*En çok 3 /);
    assert.equal((await iste('3')).durum, 200);
  });

  test('aynı yerden iki sepet satırı birlikte sayılır: 3 ile 2 çıkmaz, 3 çıkar', async () => {
    const k = await artanKur({ eski: true, statulu: false }), d = await depo();
    await oncedenVer(k, '5', d);
    const baska = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'ORN-EK-SEPET', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id");
    const c = await istek<SepetCevabi & Hata>('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId: k.x.hm, miktar: '3', kaynakKonumId: d, partiId: k.parti, statuId: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    // Aynı lot bir satırda kartsız, ötekinde malzeme kartıyla.
    const ikinci = await ekle(`INSERT INTO stok_sepet_satiri (kisi_id, malzeme_id, kaynak_konum_id, parti_id, miktar, refakat_partisi_id)
      SELECT kisi_id, malzeme_id, kaynak_konum_id, parti_id, 2, $2 FROM stok_sepet_satiri WHERE id = $1 RETURNING id`, [c.govde.satirlar.find((s) => s.malzemeId === k.x.hm)!.id, k.lot.id]);
    const teslimEt = () => istek<Hata>('yonetici', 'POST', '/stok/sepet/teslim-et', { hedefKonumId: baska });
    const r = await teslimEt();
    assert.equal(r.durum, 400, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj, /En çok 3 /);
    assert.equal((await istek('yonetici', 'POST', `/stok/sepet/satirlar/${ikinci}/sil`, {})).durum, 200);
    assert.equal((await teslimEt()).durum, 200);
  });

  test('kuraldan önce depoya verilmiş hatalı rafa taşınmaz, toplama listesiyle de alınmaz; sağlamı ikisiyle de çıkar', async () => {
    const rafa = await artanKur({ eski: true, statulu: false }), zemin = await depo();
    await oncedenVer(rafa, '5', zemin);
    const goz = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'ORN-EK-ZEMIN', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id");
    const bakiyeId = await ekle('SELECT id FROM stok_bakiye WHERE konum_id = $1 AND parti_id = $2', [zemin, rafa.parti]);
    const yerlestir = (miktar: string) => istek<Hata>('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId, hedefKonumId: goz, miktar, aciklama: null });
    const r = await yerlestir('5');
    assert.equal(r.durum, 400, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj, /En çok 3 taşınır/);
    assert.equal((await yerlestir('3')).durum, 200);

    const topla = await artanKur({ eski: true, statulu: false });
    await oncedenVer(topla, '5', zemin);
    const t = await istek<ToplamaAyrintiCevabi>('depo', 'POST', '/stok/toplamalar', { ad: 'ORN ek', kalemler: [{ malzemeId: topla.x.hm, miktar: '5' }], istekIdler: [], hedef: { konumId: goz } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    // Listenin açılışta seçtiği göz: hatalının lotu.
    await o().sahip.sorgu('UPDATE stok_toplama_adimi SET konum_id = $2, parti_id = $3 WHERE id = $1', [t.govde.adimlar[0]!.id, zemin, topla.parti]);
    const al = (miktar: string) => istek<Hata>('depo', 'POST', `/stok/toplamalar/${t.govde.toplama.id}/adimlar/${t.govde.adimlar[0]!.id}/topla`, { surum: t.govde.toplama.surum, miktar });
    const a = await al('5');
    assert.equal(a.durum, 400, JSON.stringify(a.govde));
    assert.match(a.govde.mesaj, /En çok 3 alınır/);
    assert.equal((await al('3')).durum, 200);
  });

  test('okutma, malzeme yerleri, kart ve sepet hatalıyı saymaz', async () => {
    const k = await artanKur({ eski: true, statulu: false }), ist = k.x.ist[1]!;
    const oku = async <T>(yol: string): Promise<T> => { const c = await istek<T>('yonetici', 'GET', yol); assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
    const kod = (metin: string) => oku<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(metin)}`);
    const malzemede = async (): Promise<number[]> => {
      const c = await kod(`${KOD_ONEKI.malzeme}:${String(k.x.hm)}`);
      assert.equal(c.tur, 'malzeme');
      return c.tur === 'malzeme' ? c.yerler.filter((y) => y.partiId === k.parti).map((y) => Number(y.miktar)) : [];
    };
    const yerlerde = async () => (await oku<MalzemeYerleriCevabi>(`/stok/teslim-kutusu/malzeme-yerleri?malzemeId=${String(k.x.hm)}`)).istasyonlar.filter((i) => i.istasyonId === ist.id).map((i) => Number(i.miktar));
    const sepette = async () => (await oku<IstasyonSepetiCevabi>(`/stok/teslim-kutusu/sepet?istasyonId=${String(ist.id)}`)).satirlar.filter((x) => x.malzemeId === k.x.hm).map((x) => Number(x.miktar));
    const kartta = async () => (await oku<RefakatKartSatirlariCevabi>(`/stok/refakat-partileri/${String(k.lot.id)}/satirlar`)).satirlar.filter((x) => x.konumId === ist.konum && x.partiId === k.parti).map((x) => [Number(x.miktar), Number(x.alinabilir), Number(x.hatali)]);
    assert.deepEqual([await malzemede(), await yerlerde(), await sepette(), await kartta()], [[3], [3], [3], [[5, 3, 2]]]);
    const kartla = await istek<Hata>('operator', 'POST', `/stok/refakat-partileri/${String(k.lot.id)}/serbest-al`, { konumId: ist.konum, partiId: k.parti, statuId: k.statu, miktar: '6', istasyonId: k.x.ist[2]!.id, kaynakKimligi: 'ORN-EK-KART' });
    assert.equal(kartla.durum, 400, JSON.stringify(kartla.govde));
    assert.match(kartla.govde.mesaj, /hatalı parça var .*En çok 3 alınır/);

    // Kuraldan önce beşi de aynı yere verilmiş: yerin içeriği yalnız 3 sağlamı gösterir.
    const yer = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'ORN-EK-YER', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id");
    await oncedenVer(k, '5', yer);
    assert.deepEqual([await yerlerde(), await sepette()], [[], []]);
    const icerik = async (): Promise<number[] | null> => {
      const c = await kod(`${KOD_ONEKI.konum}:ORN-EK-YER`);
      return c.tur === 'yer' ? c.satirlar?.map((x) => Number(x.miktar)) ?? null : null;
    };
    assert.deepEqual(await icerik(), [3]);
    const cikis = await istek<Hata>('yonetici', 'POST', '/stok/cikis', { malzemeId: k.x.hm, konumId: yer, partiId: k.parti, statuId: null, miktar: '3', cikisNedeni: 'fire', aciklama: 'ORN' });
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    assert.deepEqual(await icerik(), [], 'yalnız hatalı kalan yerde 0 yazan satır çıkmaz');
  });

  test('istasyonda yalnız hatalı kalınca sepette 0 yazan satır çıkmaz; reddedilen, teslim edilene kadar listededir', async () => {
    const k = await artanKur({ eski: true, statulu: false }), { id: ist, konum: konumId } = k.x.ist[1]!;
    assert.equal((await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: k.x.hm, konumId, partiId: k.parti, statuId: null, miktar: '3', cikisNedeni: 'fire', aciklama: 'ORN' })).durum, 200);
    const sepet = await istek<IstasyonSepetiCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(ist)}`);
    assert.deepEqual(sepet.govde.satirlar.filter((x) => x.malzemeId === k.x.hm).map((x) => Number(x.miktar)), []);
    await karar(k.kayit, 'red');
    const liste = await istek<TeslimBekleyenHatalilarCevabi>('operator', 'GET', `/stok/hatali-parcalar/teslim-bekleyenler?istasyonId=${String(ist)}`);
    assert.deepEqual(liste.govde.hataliParcalar.map((h) => [h.id, h.karar]), [[k.kayit, 'red']]);
  });
});
