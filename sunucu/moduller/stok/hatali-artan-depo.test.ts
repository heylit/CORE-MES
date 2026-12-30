import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { ArtanParcalarCevabi, EmirsizFasonSecenekleriCevabi, IstasyonSepetiCevabi, SepetCevabi, SepetTeslimEtCevabi, TeslimBekleyenHatalilarCevabi, YerdekiStokCevabi } from '#paylasilan/sozlesme/stok.ts';
import { hataliLotOrtami, kaliteOrtami, type Hata } from './hatali-lot-ortak.test.ts';
import { hataliArtanOrtami, type HataliArtan } from './hatali-artan-ortak.test.ts';

// 5427: kural gelmeden depoya geri verilmiş hatalı parça oradan yalnız ayrıldığı istasyona döner. Veriler uydurmadır.
describe('5427 depodaki hatalı parça (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const ortam = hataliLotOrtami('stok_hatali_artan_dep');
  const { defterTutar, ekle, istek, karar, kur, o, stok, tamam, teslim } = ortam;
  const kalite = kaliteOrtami(ortam);
  const { artanKur, depo, gonder, oncedenVer } = hataliArtanOrtami(ortam, kalite);
  const yerde = async (kim: string, sorgu: string, k: HataliArtan) => (await tamam(istek<YerdekiStokCevabi>(kim, 'GET', `/stok/teslim-kutusu/yerdeki-stok?${sorgu}`))).satirlar.filter((s) => s.malzemeId === k.x.hm);
  const depoda = async (g: Parameters<typeof artanKur>[0] = { eski: true }): Promise<HataliArtan> => { const k = await artanKur(g); await oncedenVer(k, '5', await depo()); return k; };
  const adi = async (id: number): Promise<string> => (await o().vt.tek<{ ad: string }>('SELECT ad FROM istasyon WHERE id = $1', [id]))!.ad;
  const yeniYer = (tur = 'depo_zemini') => ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT id, 'ORN-Y' || upper(substr($1, 1, 8)), 'ORN yer', $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [randomUUID(), tur]);
  const iletisi = async (k: HataliArtan, eylem: string): Promise<string> =>
    `Burada 2 hatalı parça var (${k.hLot.lotNo}), kalite kararı bekliyor. En çok 3 ${eylem}; hatalıyı önce ${await adi(k.x.ist[1]!.id)} istasyonuna geri gönderin, orada kaliteye teslim edin.`;

  for (const statulu of [true, false]) {
    const hal = statulu ? 'hâl veren adım' : 'hâl vermeyen adım';
    test(`${hal}: başka yere 5 gitmez, istasyonuna döner; orada kaliteye teslim edilir, hurda 2 düşer`, async () => {
      const k = await depoda({ statulu, eski: true, biten: true });
      const kaynak = { konumId: await depo() };
      const [s] = await yerde('depo', `konumId=${await depo()}`, k);
      assert.deepEqual([Number(s!.miktar), s!.hatali], [3, [{ istasyonId: k.x.ist[1]!.id, ad: await adi(k.x.ist[1]!.id), miktar: '2.000' }]]);
      for (const hedef of [{ konumId: await yeniYer() }, { istasyonId: k.x.ist[2]!.id }]) {
        const r = await gonder('depo', k, '5', { kaynak, hedef });
        assert.deepEqual([r.durum, r.govde.mesaj], [400, await iletisi(k, 'gönderilir')]);
      }
      const g = await gonder('depo', k, '5', { kaynak, hedef: { istasyonId: k.x.ist[1]!.id } });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      await teslim('operator', g.govde.teslim!, '5');
      const [t] = (await kalite.kaliteye(k.kayit)).teslimler;
      await kalite.al(t!);
      await karar(k.kayit, 'hurda');
      assert.equal(await stok(k.x), `B/hm1/${statulu ? 10 : '-'}/serbest=3`);
      await defterTutar(k.x);
    });
    test(`${hal}: sağlamı gitmişken kalan 2 hatalı satırda görünür, yalnız istasyonuna yollanır`, async () => {
      const k = await depoda({ statulu, eski: true });
      const kaynak = { konumId: await depo() }, baska = { konumId: await yeniYer() };
      const g = await gonder('depo', k, '3', { kaynak, hedef: baska });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      await teslim('yonetici', g.govde.teslim!, '3');
      const [s] = await yerde('depo', `konumId=${await depo()}`, k);
      assert.deepEqual([Number(s!.miktar), s!.hatali?.map((h) => Number(h.miktar))], [0, [2]]);
      const r = await gonder('depo', k, '1', { kaynak, hedef: baska });
      assert.match(r.govde.mesaj, /Gönderilemez; hatalıyı önce/u);
      assert.equal((await gonder('depo', k, '2', { kaynak, hedef: { istasyonId: k.x.ist[1]!.id } })).durum, 200);
    });
  }
  // Hâlli parça depo sepetine zaten eklenmez.
  test('depo sepetinden de çıkmaz, 3 sağlam çıkar', async () => {
    const k = await depoda({ statulu: false, eski: true });
    const [d, baska, once] = [await depo(), await yeniYer(), await stok(k.x)];
    const ekle5 = async (m: string, otomatik = false) => {
      const c = await tamam(istek<SepetCevabi & Hata>('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId: k.x.hm, miktar: m, ...(otomatik ? {} : { kaynakKonumId: d, partiId: k.parti, statuId: k.statu }) }));
      return c.satirlar.filter((s) => s.malzemeId === k.x.hm).at(-1)!.id;
    };
    const sil = (id: number) => tamam(istek('yonetici', 'POST', `/stok/sepet/satirlar/${id}/sil`, {}));
    const s5 = await ekle5('5');
    const tasi = await istek<Hata>('yonetici', 'POST', '/stok/sepet/teslim-et', { hedefKonumId: baska });
    assert.equal(tasi.durum, 400);
    assert.match(tasi.govde.mesaj, new RegExp(`2 hatalı parça var \\(${k.hLot.lotNo}\\).*En çok 3 `, 'u'));
    const yolla = await tamam(istek<SepetTeslimEtCevabi>('yonetici', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: s5, hedef: { konumId: baska } }], kaynakKimligi: randomUUID() }));
    assert.deepEqual([yolla.teslimler, yolla.kalanlar.map((x) => x.neden)], [[], [await iletisi(k, 'gönderilir')]]);
    for (const neden of ['fire', 'sevk']) {
      const r = await istek<Hata>('yonetici', 'POST', '/stok/sepet/stoktan-dus', { cikisNedeni: neden, aciklama: 'ORN' });
      assert.notEqual(r.durum, 200);
      assert.match(r.govde.mesaj, new RegExp(k.hLot.lotNo, 'u'));
    }
    await sil(s5);
    assert.equal(await stok(k.x), once);
    const s3 = await ekle5('3');
    const yolla3 = await tamam(istek<SepetTeslimEtCevabi>('yonetici', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: s3, hedef: { konumId: baska } }], kaynakKimligi: randomUUID() }));
    assert.deepEqual([yolla3.teslimler.length, yolla3.kalanlar], [1, []]);
    await defterTutar(k.x);
  });
  test('yeri seçilmemiş sepet satırı hatalıyı saymaz: 5 yetmez, nedeni yazılır; 3 çıkar', async () => {
    const k = await depoda({ statulu: false, eski: true });
    await o().sahip.sorgu("DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = (SELECT id FROM stok_konum WHERE kod = 'KABUL')", [k.x.hm]);
    const baska = await yeniYer();
    const satir = async (m: string) => (await tamam(istek<SepetCevabi>('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId: k.x.hm, miktar: m }))).satirlar.filter((s) => s.malzemeId === k.x.hm).at(-1)!.id;
    const s5 = await satir('5');
    const r = await istek<Hata>('yonetici', 'POST', '/stok/sepet/teslim-et', { hedefKonumId: baska });
    assert.deepEqual([r.durum, r.govde.mesaj], [400, await iletisi(k, 'taşınır')]);
    await tamam(istek('yonetici', 'POST', `/stok/sepet/satirlar/${s5}/sil`, {}));
    await satir('3');
    await tamam(istek('yonetici', 'POST', '/stok/sepet/teslim-et', { hedefKonumId: baska }));
    assert.equal(await stok(k.x), 'depo_zemini/hm1/-/serbest=2 depo_zemini/hm1/-/serbest=3');
    const kalan = await yerde('depo', `konumId=${await depo()}`, k);
    assert.deepEqual(kalan.map((s) => [Number(s.miktar), s.hatali?.map((h) => Number(h.miktar))]), [[0, [2]]]);
  });
  test('elle fasona giderken de sayılmaz', async () => {
    const k = await depoda({ statulu: false, eski: true, biten: true });
    const f = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fason 27', 'tedarikci', $1, true) RETURNING id", [ortam.kisiler.get('yonetici')]);
    await o().sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('ORN Nokta 27', 'fason', 40.1, 29.1, $1)", [f]);
    const yolla = async (m: string) => istek<Hata>('yonetici', 'POST', '/stok/emirsiz-fason', { malzemeId: k.x.hm, partiId: k.parti, konumId: await depo(), firmaId: f, miktar: m, islem: 'ORN kaplama', tasima: 'firma' });
    const r = await yolla('5');
    assert.deepEqual([r.durum, r.govde.mesaj], [400, await iletisi(k, 'gönderilir')]);
    const yerler = (await tamam(istek<EmirsizFasonSecenekleriCevabi>('yonetici', 'GET', `/stok/emirsiz-fason/secenekler?malzemeId=${k.x.hm}`))).yerler;
    assert.deepEqual(yerler.filter((y) => y.partiId === k.parti).map((y) => Number(y.miktar)), [3]);
    assert.equal((await yolla('3')).durum, 200);
    await defterTutar(k.x);
  });
  test('istasyonun sepetinde yalnız geri verilebilen vardır; hatalılar kendi listesindedir, karara kadar nerede olduğu görünür', async () => {
    for (const statulu of [true, false]) {
      for (const eski of [true, false]) {
        const k = await artanKur({ statulu, eski, biten: true });
        const ist = k.x.ist[1]!.id;
        const sepet = async () => (await tamam(istek<IstasyonSepetiCevabi>('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${ist}`))).satirlar.filter((s) => s.malzemeId === k.x.hm && (s.kaliteDurumu ?? 'serbest') === 'serbest').map((s) => Number(s.miktar));
        const liste = async (hepsi = '&hepsi=1') => (await tamam(istek<TeslimBekleyenHatalilarCevabi>('operator', 'GET', `/stok/hatali-parcalar/teslim-bekleyenler?istasyonId=${ist}${hepsi}`))).hataliParcalar.map((h) => [h.lotNo, h.adet, h.yer?.durum, h.karar]);
        assert.deepEqual(await sepet(), [3]);
        const [s] = await yerde('operator', `istasyonId=${ist}`, k);
        assert.deepEqual([Number(s!.miktar), s!.hatali], [3, undefined]);
        const satir = (durum: string) => [[k.hLot.lotNo, 2, durum, null]];
        const [h] = (await tamam(istek<TeslimBekleyenHatalilarCevabi>('operator', 'GET', `/stok/hatali-parcalar/teslim-bekleyenler?istasyonId=${ist}&hepsi=1`))).hataliParcalar;
        assert.ok(h!.adimAd && h!.urunAd, 'operasyonun ve ürünün adı ekranda yazar');
        for (const ek of ['', '&hepsi=1']) assert.deepEqual(await liste(ek), satir(eski ? 'ayrilmadi' : 'istasyonda'));
        const [t] = (await kalite.kaliteye(k.kayit)).teslimler;
        assert.deepEqual([await liste(), await liste('')], [satir('yolda'), []]);
        await kalite.al(t!);
        assert.deepEqual([await liste(), await sepet()], [satir('karantinada'), [3]]);
        await karar(k.kayit, 'hurda');
        assert.deepEqual([await liste(), await sepet()], [[], [3]]);
      }
    }
  });
  test('bitmiş işte red: artan yalnız sağlam kadardır, reddedilen 2 kırmızı durur', async () => {
    for (const statulu of [true, false]) {
      const k = await artanKur({ statulu, eski: true, biten: true });
      await karar(k.kayit, 'red');
      const artan = (await tamam(istek<ArtanParcalarCevabi>('yonetici', 'GET', '/stok/artan-parcalar'))).satirlar.filter((x) => x.eskiEmirId === k.x.e);
      // Artan listesi yalnız işlenmiş hâli olan parçayı gösterir.
      assert.deepEqual(artan.map((a) => [Number(a.miktar), a.kaliteDurumu]), statulu ? [[3, 'serbest']] : []);
      assert.equal(await stok(k.x), `B/hm1/${statulu ? 10 : '-'}/red=2 B/hm1/${statulu ? 10 : '-'}/serbest=3`);
      await defterTutar(k.x);
    }
  });
  test('bitmiş işin artanı hatalıyı saymaz; içinde hatalı olan lot başka işe bütün de verilmez', async () => {
    const k = await artanKur({ statulu: true, eski: true, biten: true });
    // 5717'den önce reddedilmiş kayıt: parçası ana lotta serbest kalmıştır.
    await o().sahip.sorgu("UPDATE uretim_emirleri_hatali_kaydi SET karar = 'red', rework_is_emri_id = NULL, tekrar_is_emri_id = NULL, karar_zamani = now(), karar_kisi_id = $2 WHERE id = $1", [k.kayit, ortam.kisiler.get('yonetici')]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', baslama = NULL, bitis = NULL, iptal = now(), saglam_adet = NULL WHERE id = (SELECT hedef_emir_id FROM uretim_emirleri_hatali_kaydi WHERE id = $1) AND id <> $2", [k.kayit, k.x.e]);
    const y = await kur({ statulu: true, adim: 3, adet: 5, urun: k.x });
    const artan = async () => (await tamam(istek<ArtanParcalarCevabi>('yonetici', 'GET', '/stok/artan-parcalar'))).satirlar.filter((x) => x.eskiEmirId === k.x.e);
    const ver = (m: string) => istek<Hata>('yonetici', 'POST', '/stok/artan-parcalar/ver', { malzemeId: k.x.hm, konumId: k.x.ist[1]!.konum, partiId: k.parti, statuId: k.statu, kaliteDurumu: 'serbest', eskiEmirId: k.x.e, uretimEmriId: y.e, miktar: m });
    const bagla = () => istek<Hata>('yonetici', 'POST', `/stok/uretim-lotlari/${k.lot.id}/emre-bagla`, { uretimEmriId: y.e });
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET mamul_revizyonu = 'ORN' WHERE id = $1", [k.lot.id]);
    const belge = await ekle("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [ortam.kisiler.get('yonetici')]);
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, ortam.kisiler.get('yonetici')]);
    const cizim = await ekle("INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, yukleyen_id) VALUES ($1, 1, $2, 'pdf', $3) RETURNING id", [belge, ozet, ortam.kisiler.get('yonetici')]);
    await o().sahip.sorgu("UPDATE uretim_emri SET parca_revizyon_kodu = 'ORN', parca_cizim_belge_id = $2, parca_cizim_revizyon_id = $3 WHERE id = $1", [y.e, belge, cizim]);
    const engel = 'Lotta hatalı parça var; önce kaliteye teslim edilsin.';
    assert.deepEqual((await artan()).map((a) => [Number(a.miktar), a.engel]), [[3, engel]]);
    assert.notEqual((await ver('5')).durum, 200);
    const v = await ver('3');
    assert.deepEqual([v.durum, v.govde.mesaj], [409, engel]);
    const b = await bagla();
    assert.deepEqual([b.durum, b.govde.mesaj], [400, `Burada 2 hatalı parça var (${k.hLot.lotNo}), red kararı verildi. Verilemez; hatalı için "Kaliteye teslim et"e basın.`]);
    for (const t of (await kalite.kaliteye(k.kayit)).teslimler) await kalite.al(t);
    assert.deepEqual((await artan()).map((a) => [Number(a.miktar), a.engel]), [[3, null]]);
    const v3 = await ver('3');
    assert.equal(v3.durum, 200, JSON.stringify(v3.govde));
    await defterTutar(k.x);
  });
});
