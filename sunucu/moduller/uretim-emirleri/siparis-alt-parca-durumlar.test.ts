import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import type { MalzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { EmirDetayiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { logodanSatirEkle } from '../siparisler/disari.ts';
import { siparisAltParcaOrtami, T } from './siparis-alt-parca-ortak.test.ts';

// 5666: siparişten açılan çok katmanlı emrin sipariş yaşamı: geri alma, iptal, sevk, eklenen kalem, yetki, ihtiyaç ve ölçü. Veriler uydurmadır.
describe('5666 çok katmanlı emir ve sipariş yaşamı (gerçek PostgreSQL)', () => {
  const t = siparisAltParcaOrtami('siparis_alt_parca_d');
  const { o, c, tek, istek, tamam, siparisYaz, onayla, siparisOnayla, emirler, acilis, surum, urunAc, parca, montaj, stokGir, sayilar, tekEmir } = t;
  const takvimli = async (m: number) => siparisOnayla([{ malzemeNo: m, miktar: '9', termin: '2027-02-10', takvim: [['4', '2027-01-10'], ['5', '2027-02-10']] }]);
  const sipKomut = async (id: number, komut: 'onay-geri-al' | 'iptal') => istek(c.yazan, 'POST', `/siparisler/${id}/${komut}`, { surum: await surum('siparisler_siparis', id), neden: 'Deneme' });

  test('dağıtılmış emirde onay geri alınır ve yeniden onaylanır: emir ve partiler yerinde kalır, ikinci emir açılmaz', async () => {
    const { m } = await montaj();
    const s = await takvimli(m);
    const once = await emirler(s.satirlar[0]!);
    const r = await sipKomut(s.id, 'onay-geri-al');
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual((await onayla(s)).uyarilar, []);
    assert.deepEqual((await acilis(s.id)).satirlar[0]!.emir?.altParca, { uretilen: 2, stoktan: 0 });
    const alanlar = (l: typeof once) => l.map((e) => [e.id, e.adet, e.teslim, e.takvim]);
    assert.deepEqual([once.length, alanlar(await emirler(s.satirlar[0]!))], [3, alanlar(once)]);
    // İptal partilerle durur; ileti kalan yolu (emirleri iptal etmeyi) söyler.
    const i = await sipKomut(s.id, 'iptal');
    assert.equal(i.statusCode, 409, i.body);
    assert.match(i.body, /önce emirleri kapatın ya da iptal edin/);
    assert.deepEqual(alanlar(await emirler(s.satirlar[0]!)), alanlar(once));
  });

  test('başlamış ya da sayılmış emir yeniden bağlanırken dağıtılmaz', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '9', termin: '2027-02-10' }]);
    const e = await tekEmir(s);
    assert.equal((await sipKomut(s.id, 'onay-geri-al')).statusCode, 200);
    for (const [i, [adet, termin]] of ([['4', '2027-01-10'], ['5', '2027-02-10']] as const).entries()) await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [s.satirlar[0], i + 1, adet, termin]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = (SELECT min(id) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)", [e.id]);
    const son = await onayla(s);
    assert.match(son.uyarilar.join('|'), /^Kalem 1: teslim takvimi partileri açılamadı .*emir tek parça kaldı/);
    assert.deepEqual((await emirler(s.satirlar[0]!)).map((x) => [x.id, x.adet]), [[e.id, 9]]);
  });

  test('yedek olarak stoktan satılan parça sevk edilince iki kez düşülmez', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 1]]]);
    await stokGir(p, '10');
    const yedek = await siparisOnayla([{ malzemeNo: p, miktar: '4', termin: T, karsilama: 'stok' }]);
    const deneme = await siparisYaz([{ malzemeNo: m, miktar: '6', termin: T }]);
    const serbest = async () => (await acilis(deneme.id)).altParcaStogu?.map((x) => [x.serbest, x.bekleyen]);
    assert.deepEqual(await serbest(), [[6, 4]]);
    // Depodan 3 çıktı: stok 7, sözün kalanı 1.
    await o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, satis_siparis_satiri_id, firma_id, malzeme_no, adet, tasima, serbest_zamani, depo_zamani, depo_kisi_id) VALUES ('siparis', 'gidis', $1, $3, $4, 3, 'firma', now(), now(), $2)", [yedek.satirlar[0], t.yoneticiId(), t.firmaId(), p]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 7 WHERE malzeme_id = $1', [p]);
    assert.deepEqual(await serbest(), [[6, 1]]);
    await onayla(deneme);
    assert.deepEqual(await sayilar((await tekEmir(deneme)).id), { '-': 1 });
  });

  test('onaylı siparişe sonradan eklenen kalemin emri de alt parçalarıyla açılır', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '3', termin: T }]);
    const yeniUrun = await montaj();
    const kisi = await t.kullanici();
    await o().sahip.sorgu("INSERT INTO siparisler_logo_gonderim (tur, siparis_id, durum, logo_kayit_no, gonderildi, logodan_alindi) VALUES ('siparis', $1, 'gonderildi', '901', now(), true)", [s.id]);
    const r = await o().vt.tx((db) => logodanSatirEkle(db, kisi, s.id, [{ logoKayitNo: 77, kod: 'ORN', kalem: { malzemeNo: yeniUrun.m, miktar: '5', birimFiyat: '5', termin: T, aciklama: null } }], new Map([[77, yeniUrun.m]]), true));
    assert.equal(r.sonuclar[0]?.sonuc, 'eklendi', JSON.stringify(r.sonuclar));
    const yeni = (await o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM siparisler_siparis_satiri WHERE siparis_id = $1', [s.id]))!.id;
    assert.deepEqual((await emirler(yeni)).map((e) => e.adet), [5]);
    assert.deepEqual(await sayilar((await emirler(yeni))[0]!.id), { '0.1': 2, '0.2': 3, 0: 2 });
  });

  test('stoktan parça depocunun listesindedir ve ihtiyaçta stoktan düşülür; emirde üretilen ikisinde de yoktur', async () => {
    const { a1, m } = await montaj('yarimamul');
    await stokGir(a1, '4');
    const e = await tekEmir(await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }], [{ kalem: 0, malzemeNo: a1, secim: 'stok' }]));
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e.id]);
    assert.deepEqual((await acilis((await o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM siparisler_siparis'))!.id)).satirlar[0]!.emir?.altParca, { uretilen: 1, stoktan: 1 });
    // a1 stoktan düşülür (4 var, 3 eksik); eksiğin hammaddesi (3) ve a2'ninki (14) istenir, a2'nin kendisi istenmez.
    const ih = (await tamam<MalzemeIhtiyaciCevabi>(c.yazan, 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(e.id)}`)).emirler[0]!;
    assert.deepEqual(ih.hammadde.map((x) => [x.malzemeNo, x.alinacak]), [[t.hammadde(), '17']]);
    const hz = await tamam<EmirDetayiCevabi>(c.yazan, 'GET', `/stok/uretim-emri-isleri/${String(e.id)}`);
    assert.deepEqual(hz.adimlar.flatMap((x) => x.malzemeler.map((y) => [y.malzemeId, y.ihtiyac])), [[t.hammadde(), '14'], [a1, '7']]);
  });

  test('yetkisiz kişi açamaz; onay iletisi bugünküdür', async () => {
    const { m } = await montaj();
    const s = await siparisYaz([{ malzemeNo: m, miktar: '3', termin: T }]);
    const cerez = await t.kisi('operator');
    for (const [y, u] of [['POST', `/siparisler/${s.id}/onayla`], ['POST', `/uretim-emirleri/siparis-acilisi/${s.id}/ac`]] as const) {
      const r = await istek(cerez, y, u, { surum: 1 });
      assert.equal(r.statusCode, 403, r.body);
      assert.match(r.body, /Bu işlem için yetkiniz yok/);
    }
  });

  test('ölçü: alt parçasız siparişte ek sorgu sabittir; 200 açık emirle onay süresi', async () => {
    const duz = await urunAc([[[t.hammadde(), 1]], []]);
    const { m } = await montaj();
    const olc = async (urun: number, kalem = 1): Promise<{ sorgu: number; ms: number }> => {
      const s = await siparisYaz(Array.from({ length: kalem }, () => ({ malzemeNo: urun, miktar: '3', termin: T })));
      const say = () => istekBoyutlari().filter((b) => b.yol === '/api/siparisler/:id/onayla').reduce((n, b) => n + b.toplamSorgu, 0);
      // Oturumun son görülmesi dakikada bir yazılır; ölçülen isteğe denk gelen yazım sayıyı bir artırırdı.
      await o().sahip.sorgu('UPDATE oturum SET son_gorulme = now()');
      const once = say(), bas = performance.now();
      await onayla(s);
      return { sorgu: say() - once, ms: performance.now() - bas };
    };
    await olc(duz);
    const [d1, k1] = [await olc(duz), await olc(m)];
    for (let i = 0; i < 20; i += 1) await siparisOnayla(Array.from({ length: 10 }, () => ({ malzemeNo: m, miktar: '3', termin: T })));
    const [d2, k2] = [await olc(duz), await olc(m)];
    assert.deepEqual([d2.sorgu, k2.sorgu], [d1.sorgu, k1.sorgu], 'sorgu sayısı açık emir sayısıyla büyümez');
    assert.ok(k2.ms < 5000, String(k2.ms));
  });
});
