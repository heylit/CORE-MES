import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { MalzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { EmirOnerileriCevabi, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { siparisVerici } from './siparis-ortak.test.ts';

// 5442: talepte emir seçilince önerilen malzeme. Zincir gerçek uçlarla: emir, talep, sipariş, mal kabul, giriş kontrolü. Veriler uydurmadır.
describe('talepte emir önerisi (5442, gerçek PostgreSQL)', () => {
  const { c, tamam, istek, kartAc, yeniAdim, isEmirleriAc, kisiEkle, girisCerezi, taslaktaOner, durum } = planTestOrtami();
  const { siparisVer } = siparisVerici({ c, tamam, durum });
  const sahip = () => durum().ortam!.sahip;

  const emriOf = async (isEmriId: number): Promise<number> => (await sahip().tek<{ id: number }>('SELECT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.id;
  // Adet başına 10 hammadde isteyen emir.
  const emirAc = async (ham: number, adet: number, operasyon = 1): Promise<number> => {
    const adim = () => yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 10 / operasyon, fireYuzde: 0 }] });
    return emriOf((await isEmirleriAc(Array.from({ length: operasyon }, adim), adet))[0]!);
  };
  const oku = (emir: number, cerez = c.yonetici) => tamam<EmirOnerileriCevabi>(cerez, 'GET', `/satin-alma-talepleri/emir-onerileri?emir=${String(emir)}`);
  const hesap = async (emir: number, cerez = c.yonetici) => {
    const { malzeme } = await oku(emir, cerez);
    assert.ok(malzeme.durum === 'hesaplandi', malzeme.durum);
    return malzeme;
  };
  const satir = async (emir: number, ham: number) => (await hesap(emir)).satirlar.find((x) => x.malzeme.no === ham)!;
  const miktar = async (emir: number, ham: number): Promise<number> => (await satir(emir, ham)).miktar;
  const talepAc = (ham: number | null, adet: string, emir: number | null) => tamam<Talebim>(c.yonetici, 'POST', '/satin-alma-talepleri/hizli-ac', {
    id: randomUUID(), tur: 'malzeme', kategori: 'Üretim', ihtiyacTarihi: null, aciklama: '', uretimEmriId: emir,
    kalemler: [{ ad: ham === null ? 'ORN kartsız' : '', birim: ham === null ? 'adet' : '', miktar: adet, malzemeNo: ham, uygulananMalzemeNo: null, isEmriId: null }],
  });
  const giris = (ham: number, adet: string, siparisSatirId?: number) => tamam<{ belge: { id: number; no: string } }>(c.yonetici, 'POST', '/stok/mal-kabul', siparisSatirId === undefined
    ? { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: adet }] }
    : { tur: 'satin_alma', irsaliyeNo: `IRS-${randomUUID().slice(0, 8)}`, satirlar: [{ malzemeId: ham, miktar: adet, siparisSatirId, parti: { tedarikciPartiNo: 'TP-1', dokumNo: 'DK-1', sertifikaNo: null } }] });
  const iptal = async (emir: number) => {
    const { emir: e } = await tamam<{ emir: { surum: number } }>(c.yonetici, 'GET', `/adimli-emirler/${String(emir)}`);
    await tamam(c.yonetici, 'POST', `/adimli-emirler/${String(emir)}/iptal`, { surum: e.surum });
  };
  const rolluKisi = async (ad: string, islemler: readonly string[]): Promise<string> => {
    const rol = (await sahip().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`orn_${ad}`]))!.id;
    for (const i of islemler) await sahip().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    await kisiEkle(ad, rol);
    return girisCerezi(ad);
  };

  test('1, 2, 4, 8: taban emir sayfasındaki alınacaktır; açık talep kadar düşer, iptal edilince geri gelir', async () => {
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 12);
    await giris(ham, '40');
    const sayfa = (await tamam<MalzemeIhtiyaciCevabi>(c.yonetici, 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(emir)}`)).emirler[0]!.hammadde.find((h) => h.malzemeNo === ham)!;
    const ilk = await satir(emir, ham);
    assert.deepEqual([ilk.miktar, ilk.hesap, ilk.birim], [Number(sayfa.alinacak), { gereken: 120, verilen: Number(sayfa.verilen), stoktan: Number(sayfa.stoktan) }, 'adet']);
    assert.equal(ilk.miktar, 80);
    const t = await talepAc(ham, '30', emir);
    const sonra = await satir(emir, ham);
    assert.deepEqual([sonra.miktar, sonra.acik.map((x) => [x.tur, x.no, x.miktar])], [50, [['talep', t.no, 30]]]);
    // Emir sayfası kısmi talepte de "talep açık" der ve bütün eksiği yazar; kalanı yalnız bu öneri bilir.
    const kismi = (await tamam<MalzemeIhtiyaciCevabi>(c.yonetici, 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(emir)}`)).emirler[0]!.eksikler.find((h) => h.malzemeNo === ham)!;
    assert.deepEqual([kismi.alinacak, kismi.satinAlma?.asama, kismi.satinAlma?.no], ['80', 'talep', t.no]);
    await sahip().sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'ORN' WHERE id = $1", [t.id]);
    assert.equal(await miktar(emir, ham), 80);
  });

  test('5634: emir sayfası malzemenin o emre açık bütün taleplerini verir; başka emrin talebi karışmaz', async () => {
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 12), oteki = await emirAc(ham, 1);
    const [a, b] = [await talepAc(ham, '30', emir), await talepAc(ham, '20', emir)];
    await talepAc(ham, '5', oteki);
    const { satinAlma } = (await tamam<MalzemeIhtiyaciCevabi>(c.yonetici, 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(emir)}`)).emirler[0]!.hammadde.find((h) => h.malzemeNo === ham)!;
    assert.deepEqual([satinAlma!, ...satinAlma!.digerleri!].map((x) => x.no).sort(), [a.no, b.no].sort());
  });

  test('3: emre bağlı olmayan sipariş düşülmez, ayrı yazar', async () => {
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 6);
    await siparisVer(ham, '40');
    const s = await satir(emir, ham);
    assert.deepEqual([s.miktar, s.bagsiz, s.acik], [60, 40, []]);
  });

  test('11 (Ş1), 17 (T1): malı öne geçen emre ayrılan emir, ötekinin siparişi yoldayken yeniden istemez; iptal emrinki boşa çıkar', async () => {
    const ham = await kartAc('hammadde');
    const a = await emirAc(ham, 5);
    const b = await emirAc(ham, 6);
    await siparisVer(ham, '50', a);
    await giris(ham, '60', await siparisVer(ham, '60', b));
    const taban = (await tamam<MalzemeIhtiyaciCevabi>(c.yonetici, 'GET', '/recete-rota/malzeme-ihtiyaci')).emirler.flatMap((e) => e.hammadde.filter((h) => h.malzemeNo === ham).map((h) => [e.emirId, Number(h.alinacak)]));
    assert.deepEqual(new Map(taban as [number, number][]), new Map([[a, 0], [b, 50]]), 'stok plan sırasıyla önce A ya ayrılır');
    const s = await satir(b, ham);
    assert.deepEqual([s.miktar, s.baskaEmir], [0, 50]);
    await sahip().sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [a]);
    assert.equal(await miktar(b, ham), 0, 'A plandan çıkınca stok B ye kalır');
  });

  test('17 (T1): planda olmayan emrin alımı düşülmez, iptal emrinki düşülür', async () => {
    const ham = await kartAc('hammadde');
    const a = await emirAc(ham, 5);
    const b = await emirAc(ham, 6);
    await siparisVer(ham, '50', a);
    await sahip().sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [a]);
    assert.equal(await miktar(b, ham), 60);
    await sahip().sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [a]);
    await iptal(a);
    assert.equal(await miktar(b, ham), 10);
  });

  test('5672 K1-K3, K10, K12: iptal edilen emrin bekleyen siparişi kendisi, emri, hâli ve terminiyle gelir; kalanı kapatılınca miktar geri gelir', async () => {
    const ham = await kartAc('hammadde');
    const [a, b] = [await emirAc(ham, 5), await emirAc(ham, 6)];
    const [ilk, ikinci] = [await siparisVer(ham, '20', a), await siparisVer(ham, '30', a)];
    assert.equal('baskaAlimlar' in await satir(b, ham), false, 'mal kendi emrine gerekliyken öneriden düşen yok');
    await iptal(a);
    const siparis = async (id: number) => (await sahip().tek<{ no: string; talepId: string }>(
      'SELECT p.no, p.talep_id AS "talepId" FROM satin_alma_siparis p JOIN satin_alma_siparis_satiri r USING (talep_id, teklif_id) WHERE r.id = $1', [id]))!;
    const [s1, s2] = [await siparis(ilk), await siparis(ikinci)];
    // Sözü geçen gün kayıtta geçmişe alınır; siparişler geçmiş günle açılamaz.
    await sahip().sorgu("UPDATE satin_alma_siparis SET beklenen_teslim = '2026-02-03' WHERE talep_id = $1", [s1.talepId]);
    const no = (await sahip().tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [a]))!.no;
    const s = await satir(b, ham);
    assert.deepEqual([s.miktar, s.baskaEmir, s.baskaAlimlar?.dusulen], [10, 50, 50]);
    const alim = (x: { no: string }, miktar: number, termin: string) => ({ tur: 'siparis', no: x.no, emirNo: no, emirHali: 'iptal', miktar, termin });
    assert.deepEqual([...s.baskaAlimlar!.satirlar].sort((x, y) => x.miktar - y.miktar), [alim(s1, 20, '2026-02-03'), alim(s2, 30, '2027-01-20')], 'tedarikçi adı ve fiyat yok');
    await sahip().sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = no, logo_kapatma_durumu = 'bekliyor' WHERE talep_id = ANY($1::uuid[])", [[s1.talepId, s2.talepId]]);
    const kapali = await satir(b, ham);
    assert.deepEqual([kapali.miktar, kapali.baskaEmir, 'baskaAlimlar' in kapali], [60, 0, false]);
  });

  test('5672: boştaki mala güvenip istemeyen emir, sonra açılan emrin önerisini sıfırlamaz; istenince ikisi de karşılanır', async () => {
    const ham = await kartAc('hammadde');
    const eski = await emirAc(ham, 5);
    await siparisVer(ham, '50', eski);
    await iptal(eski);
    await giris(ham, '20');
    const a = await emirAc(ham, 7);
    assert.deepEqual([await miktar(a, ham), (await satir(a, ham)).hesap?.stoktan], [0, 20]);
    const b = await emirAc(ham, 5);
    assert.deepEqual([await miktar(b, ham), await miktar(a, ham)], [50, 50], 'toplam 120, stok 20, yolda 50: eksik 50');
    assert.equal((await satir(a, ham)).hesap!.stoktan + (await satir(b, ham)).hesap!.stoktan, 20, 'stok iki kez sayılmaz');
    await talepAc(ham, '50', b);
    assert.deepEqual([await miktar(b, ham), await miktar(a, ham)], [0, 0]);
  });

  test('5672: iptal edilen emrin siparişi açılmamış talebi ve girişte karar bekleyen malı da türüyle gelir, termini yoktur', async () => {
    const ham = await kartAc('hammadde');
    await sahip().sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-ORN-2', 'karantina' FROM stok_depo d WHERE d.kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum k WHERE k.depo_id = d.id AND k.tur = 'karantina')");
    await sahip().sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [ham]);
    const [a, b] = [await emirAc(ham, 5), await emirAc(ham, 6)];
    const t = await talepAc(ham, '10', a);
    await giris(ham, '40', await siparisVer(ham, '40', a));
    await iptal(a);
    const s = await satir(b, ham);
    assert.deepEqual([s.miktar, s.baskaEmir], [10, 50]);
    assert.deepEqual(s.baskaAlimlar!.satirlar.map((x) => [x.tur, x.miktar, x.emirHali, x.termin]).sort(), [['kalite', 40, 'iptal', null], ['talep', 10, 'iptal', null]]);
    assert.equal(s.baskaAlimlar!.satirlar.find((x) => x.tur === 'talep')!.no, t.no);
  });

  test('12 (Ş2): girişte karar bekleyen istenmez, kabulde ikinci kez düşülmez, reddedilen geri istenir', async () => {
    await sahip().sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-ORN', 'karantina' FROM stok_depo d WHERE d.kod = 'ANA'");
    const gkkli = async () => {
      const ham = await kartAc('hammadde');
      await sahip().sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [ham]);
      const emir = await emirAc(ham, 6);
      const { belge } = await giris(ham, '60', await siparisVer(ham, '60', emir));
      const s = await satir(emir, ham);
      assert.deepEqual([s.miktar, s.acik.map((x) => [x.tur, x.miktar])], [0, [['kalite', 60]]]);
      const id = (await tamam<{ kayitlar: { malKabulSatirId: number; malKabulNo: string }[] }>(c.yonetici, 'GET', '/kalite-merkezi/giris/bekleyenler')).kayitlar.find((x) => x.malKabulNo === belge.no)!.malKabulSatirId;
      return { ham, emir, id };
    };
    const kabul = await gkkli();
    await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(kabul.id)}/gkk`, { kabul: '60', hatali: '0' });
    const s = await satir(kabul.emir, kabul.ham);
    assert.deepEqual([s.miktar, s.hesap?.stoktan, s.acik], [0, 60, []]);
    const ret = await gkkli();
    await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(ret.id)}/gkk`, { kabul: '0', hatali: '60' });
    assert.equal(await miktar(ret.emir, ret.ham), 60);
  });

  test('13 (Ş2): talep ve ondan açılan sipariş bir kez düşülür; gelen kısım stoğa geçer', async () => {
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 8);
    const sip = await siparisVer(ham, '60', emir);
    assert.deepEqual([(await satir(emir, ham)).miktar, (await satir(emir, ham)).acik.map((x) => [x.tur, x.miktar])], [20, [['siparis', 60]]]);
    await giris(ham, '40', sip);
    const s = await satir(emir, ham);
    assert.deepEqual([s.miktar, s.hesap?.stoktan, s.acik.map((x) => x.miktar)], [20, 40, [20]]);
  });

  test('güncelleme talebi eskisinin yerine sayılır, ikisi toplanmaz', async () => {
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 10);
    const t = await talepAc(ham, '30', emir);
    assert.equal(await miktar(emir, ham), 70);
    await sahip().sorgu("UPDATE satin_alma_talep SET durum = 'teklif_isteniyor' WHERE id = $1", [t.id]);
    await tamam(c.yonetici, 'POST', `/satin-alma-talepleri/${t.id}/guncelleme-ac`, { id: randomUUID(), surum: t.surum, ihtiyacTarihi: null, aciklama: 'ORN', kalemler: [{ id: t.kalemler[0]!.id, miktar: '50' }] });
    const s = await satir(emir, ham);
    assert.deepEqual([s.miktar, s.acik.map((x) => x.miktar)], [50, [50]]);
  });

  test('kapatılan siparişin gelmeyen kısmı yeniden istenir', async () => {
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 10);
    const siparis = await siparisVer(ham, '60', emir);
    await giris(ham, '20', siparis);
    assert.equal(await miktar(emir, ham), 40);
    await sahip().sorgu("UPDATE satin_alma_siparis p SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-1', logo_kapatma_durumu = 'bekliyor' FROM satin_alma_siparis_satiri s WHERE s.id = $1 AND p.talep_id = s.talep_id", [siparis]);
    assert.equal(await miktar(emir, ham), 80);
  });

  test('18 (T2): ana işe bağlı alım partilere yeniden önerilmez', async () => {
    const ham = await kartAc('hammadde');
    const ana = await emirAc(ham, 10);
    await talepAc(ham, '100', ana);
    const { emir } = await tamam<{ emir: { surum: number } }>(c.yonetici, 'GET', `/adimli-emirler/${String(ana)}`);
    await tamam(c.planlama, 'POST', `/adimli-emirler/${String(ana)}/partilere-dagit`, { surum: emir.surum, partiler: [{ adet: 5 }, { adet: 5 }] });
    const partiler = (await sahip().sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [ana])).map((x) => x.id);
    assert.equal(partiler.length, 2);
    for (const p of partiler) { const s = await satir(p, ham); assert.deepEqual([s.miktar, s.anaIs, s.acik], [0, 100, []]); }
    assert.equal((await istek(c.yonetici, 'GET', `/satin-alma-talepleri/emir-onerileri?emir=${String(ana)}`)).statusCode, 404, 'ana işe talep bağlanmaz');
  });

  test('5459: müşterinin malzemesi satın alma önerisi olmaz, kart kodu uyarıda söylenir; gelince uyarı kalkar; birlikte seçilen kart önerilmeye devam eder', async () => {
    const musteri = (await sahip().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) SELECT 'Deneme Müşteri', 'musteri', min(id) FROM kisi RETURNING id"))!.id;
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 6);
    const sec = (tedarik: string[]) => sahip().sorgu(
      "UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', jsonb_build_object('tedarik', $3::jsonb)) WHERE no = $1", [ham, musteri, JSON.stringify(tedarik)]);
    await sec(['Satın alma', 'Müşteri malzemesi']);
    const birlikte = await hesap(emir);
    assert.deepEqual([birlikte.satirlar.map((x) => [x.malzeme.no, x.miktar]), birlikte.uyarilar], [[[ham, 60]], []]);
    await sec(['Müşteri malzemesi']);
    const musterinin = await hesap(emir);
    assert.deepEqual([musterinin.satirlar, musterinin.uyarilar], [[], [`${birlikte.satirlar[0]!.malzeme.kod} müşterinin göndereceği malzeme; satın alınmaz.`]]);
    await giris(ham, '60');
    assert.deepEqual((await hesap(emir)).uyarilar, []);
  });

  test('19, 24, 25 (T4b): iki operasyon tek satır; plandaki emrin günü ilk başlangıcı, olmayanınki boş; kartsız kalem sayılır', async () => {
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 5, 2);
    await talepAc(null, '1', emir);
    const m = await hesap(emir);
    assert.deepEqual([m.satirlar.filter((x) => x.malzeme.no === ham).map((x) => x.miktar), m.gerekenTarih, m.kartsiz], [[50], null, 1]);
    const p = await taslaktaOner();
    const surum = (await tamam<{ senaryolar: { id: number; surum: number }[] }>(c.planlama, 'POST', `/plan/senaryolar/${String(p.taslak!.id)}/onaya-gonder`, { surum: p.taslak!.surum })).senaryolar.find((x) => x.id === p.taslak!.id)!.surum;
    await tamam(c.mudur, 'POST', `/plan/senaryolar/${String(p.taslak!.id)}/canliya-al`, { surum, cakismalariKabul: true });
    assert.match((await hesap(emir)).gerekenTarih ?? '', /^\d{4}-\d{2}-\d{2}$/);
  });

  test('16: kopyası okunamayan emirde sıfır yazılmaz; kapalı ya da olmayan emirde öneri yok', async () => {
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 5);
    await iptal(emir);
    assert.equal((await istek(c.yonetici, 'GET', `/satin-alma-talepleri/emir-onerileri?emir=${String(emir)}`)).statusCode, 404);
    assert.equal((await istek(c.yonetici, 'GET', '/satin-alma-talepleri/emir-onerileri?emir=999999')).statusCode, 404);
  });

  test('21: emre sabitlenen çizim revizyonu yalnız o çizimi görene gelir', async () => {
    const kisi = (await sahip().tek<{ id: number }>('SELECT min(id) AS id FROM kisi'))!.id;
    const parca = await kartAc('mamul');
    const emir = await emirAc(await kartAc('hammadde'), 5);
    const belge = (await sahip().tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-RES-5442', 'teknik-resim', $1) RETURNING id", [kisi]))!.id;
    await sahip().sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [belge, parca, kisi]);
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await sahip().sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, kisi]);
    const revizyon = (await sahip().tek<{ id: number }>("INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, antet_rev, yukleyen_id) VALUES ($1, 1, $2, 'pdf', 'A', $3) RETURNING id", [belge, ozet, kisi]))!.id;
    await sahip().sorgu("UPDATE belge_merkezi_revizyon SET durum = 'yayinda', yayinlayan_id = $2, yayinlandi = now() WHERE id = $1", [revizyon, kisi]);
    assert.equal((await oku(emir)).sabitCizim, null);
    await sahip().sorgu("UPDATE uretim_emri SET malzeme_no = $2, parca_revizyon_kodu = 'A', parca_cizim_belge_id = $3, parca_cizim_revizyon_id = $4 WHERE id = $1", [emir, parca, belge, revizyon]);
    assert.deepEqual((await oku(emir)).sabitCizim, { belgeId: belge, revizyonId: revizyon, revKodu: 'A' });
    assert.equal((await oku(emir, await rolluKisi('cizimsiz', ['satin-alma.talep-ac', 'sayfa.uretim-emirleri']))).sabitCizim, null);
  });

  test('7, 14, 15: emir okuyamayana malzeme, stok okuyamayana hesap, ön talep yetkisi olmayana hizmet gelmez; Reçete ve Rota yetkisi gerekmez', async () => {
    const ham = await kartAc('hammadde');
    const emir = await emirAc(ham, 5);
    await giris(ham, '20');
    const yalniz = await rolluKisi('yalniztalep', ['satin-alma.talep-ac']);
    assert.deepEqual(await oku(emir, yalniz).then(({ malzeme, hizmet, sabitCizim }) => ({ malzeme, hizmet, sabitCizim })), { malzeme: { durum: 'yetki-yok' }, hizmet: null, sabitCizim: null });
    const stoksuz = await rolluKisi('stoksuz', ['satin-alma.talep-ac', 'sayfa.uretim-emirleri', 'satin-alma.on-talep']);
    const s = (await hesap(emir, stoksuz)).satirlar[0]!;
    assert.deepEqual([s.miktar, 'hesap' in s, Object.keys(s).sort()], [30, false, ['acik', 'anaIs', 'bagsiz', 'baskaBirim', 'baskaEmir', 'birim', 'malzeme', 'miktar']], 'stok yetkisi miktarı değiştirmez, sayıları gizler');
    assert.deepEqual((await oku(emir, stoksuz)).hizmet, []);
    const stoklu = await rolluKisi('stoklu', ['satin-alma.talep-ac', 'sayfa.uretim-emirleri', 'sayfa.stok']);
    assert.deepEqual((await hesap(emir, stoklu)).satirlar[0]!.hesap, { gereken: 50, verilen: 0, stoktan: 20 });
    assert.equal((await istek(await rolluKisi('talepsiz', ['sayfa.uretim-emirleri', 'sayfa.stok']), 'GET', `/satin-alma-talepleri/emir-onerileri?emir=${String(emir)}`)).statusCode, 403);
  });
});
