import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KmAletEtkileriCevabi, KmAletEtkisi, KmAletEtkisiCevabi } from '#paylasilan/sozlesme/kalite-merkezi-alet-etkisi.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { uygunsuzKayitlar } from '../../kalibrasyon/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { ornekMalzemeNo } from '../../malzemeler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { emirAdimlari } from '../../uretim-emirleri/disari.ts';
import { numuneIste } from '../disari.ts';
import { STUDYO_ILETILER } from '../kurallar.ts';
import { resimMerkezdenEkle } from '../studyo.ts';
import { ARALIK_DEGISTI, ETKI_BITTI, aletEtkileri, aletEtkisi } from './servis.ts';

const PAROLA = 'dogru-parola-1';

async function zincir(modul: string): Promise<OrnekVeriTanimi[]> {
  const hepsi = new Map((await modulOrnekVerileriniKesfet()).map((t) => [t.modul, t]));
  const secilen = new Map<string, OrnekVeriTanimi>();
  const ekle = (ad: string): void => {
    const t = hepsi.get(ad);
    if (!t || secilen.has(ad)) return;
    secilen.set(ad, t);
    t.gerekir.forEach(ekle);
  };
  ekle(modul);
  return [...secilen.values()];
}
// 4877 D3a: ölçüm adımını, makinesini ve aletini taşır; kalibrasyonu uygunsuz çıkan aletin ölçümleri kalitenin işi olur.
describe('ölçümün izi ve uygunsuz çıkan alet (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let yonetici = '';
  let kalite = '';
  let kaliteId = 0;
  let yazar = '';
  let flans = 0;
  let mil = 0;
  let emir = 0;
  let olcu = 0;
  let olcu2 = 0;
  let turId = 0;
  let sira = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = (cerez: string, url: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: cerez } });
  const yaz = (cerez: string, url: string, govde: unknown, kimlik: string = randomUUID()): Promise<LightMyRequestResponse> => app.inject({
    method: 'POST', url: `/api${url}`, payload: govde as object, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik },
  });
  const ileti = (r: LightMyRequestResponse): unknown => (r.json() as { mesaj?: unknown }).mesaj;
  async function girisYap(kullaniciAdi: string, rolKodu: string | null): Promise<{ id: number; cerez: string }> {
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const id = rolKodu === null ? yonId : await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonId, yeni, await rol(rolKodu));
      await rolAl(db, yonId, yeni, await rol('yonetici'));
      return yeni;
    });
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return { id, cerez: String(r.headers['set-cookie']).split(';')[0] ?? '' };
  }
  async function merkez<T>(cerez: string, yol: string, govde: unknown): Promise<T> {
    const c = await yaz(cerez, yol, govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }

  // Günler tesisin (İstanbul) bugününe göredir; ölçüm anı bilerek yazılır, tetik yalnız değiştirmeyi yasaklar.
  const gun = async (geri: number): Promise<string> =>
    (await o().vt.tek<{ g: string }>("SELECT ((now() AT TIME ZONE 'Europe/Istanbul')::date - $1::int)::text AS g", [geri]))!.g;
  const olcumKoy = async (g: { aletId?: number; an: string; izsiz?: boolean; kaynak?: string; uygun?: boolean }): Promise<number> => (await o().sahip.tek<{ id: number }>(
    `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, olcu_aleti_id, iz_tutuldu, zaman)
     VALUES ($1, $2, 10, $8, $3, $4, $5, $6, $7::timestamp AT TIME ZONE 'Europe/Istanbul') RETURNING id::int AS id`,
    [olcu, emir, g.kaynak ?? 'operator', kaliteId, g.aletId ?? null, g.izsiz === true ? null : true, g.an, g.uygun ?? true]))!.id;
  async function aletAc(uygunGun: number | null): Promise<number> {
    sira += 1;
    const r = await yaz(yonetici, '/olcu-aletleri', {
      no: `ORN-D3A-${String(sira)}`, turId, ...(uygunGun === null ? {} : { ilkKalibrasyon: { tarih: await gun(uygunGun), sonuc: 'uygun' } }),
    });
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as { id: number }).id;
  }
  async function kalibre(aletId: number, geri: number, sonuc: 'uygun' | 'uygunsuz'): Promise<number> {
    const r = await yaz(yonetici, `/olcu-aletleri/${String(aletId)}/kalibrasyon-kaydet`, { tarih: await gun(geri), sonuc });
    assert.equal(r.statusCode, 200, r.body);
    return (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM kalibrasyon_kaydi WHERE alet_id = $1', [aletId]))!.id;
  }
  const etki = async (kayitId: number): Promise<KmAletEtkisi | undefined> => {
    const r = await oku(kalite, '/kalite-merkezi/alet-etkileri');
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as KmAletEtkileriCevabi).etkiler.find((e) => e.kayitId === kayitId);
  };
  const aralikBasi = async (kayitId: number): Promise<string | null> => (await o().vt.tx((db) => uygunsuzKayitlar(db, kayitId)))[0]?.oncekiUygun ?? null;
  const kapat = async (cerez: string, kayitId: number, sonOlcumId: number, gerekce = 'Parçalar yeniden ölçüldü', kimlik?: string) =>
    yaz(cerez, `/kalite-merkezi/alet-etkileri/${String(kayitId)}/kapat`, { sonOlcumId, gerekce, oncekiUygun: await aralikBasi(kayitId) }, kimlik);
  const kaydiIptalEt = async (aletId: number, kayitId: number): Promise<void> => {
    const r = await yaz(yonetici, `/olcu-aletleri/${String(aletId)}/kayitlar/${String(kayitId)}/iptal`, { neden: 'Yanlış alet' });
    assert.equal(r.statusCode, 200, r.body);
  };

  before(async () => {
    ortam = await testVeritabaniKur('km_alet_etkisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kma-yon', parola: PAROLA }));
    assert.equal((await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
    yonetici = (await girisYap('kma-yon', null)).cerez;
    const k = await girisYap('kma-kalite', 'kalite');
    kalite = k.cerez;
    kaliteId = k.id;
    const yazarRolu = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('kma_yazar', 'Deneme yazar') RETURNING id"))!.id;
    for (const islem of ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz']) await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [yazarRolu, islem]);
    yazar = (await girisYap('kma-yazar', 'kma_yazar')).cerez;
    await o().vt.tx(async (db) => {
      flans = (await ornekMalzemeNo(db, 'flans'))!;
      mil = (await ornekMalzemeNo(db, 'mil'))!;
      emir = (await db.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE malzeme_no = $1', [flans]))!.id;
    });
    turId = (await o().vt.tek<{ id: number }>('SELECT id FROM olcu_aleti_turu ORDER BY id LIMIT 1'))!.id;
    const icerik = Buffer.from('%PDF-1.4\n% alet-etkisi\n%%EOF\n');
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await merkez(yonetici, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const b = await merkez<{ id: number; surum: number; revizyonlar: { id: number }[] }>(yonetici, '/cizimler', { ad: 'Flanş resmi', tur: 'teknik-resim', ozet, dosyaAdi: 'flans.pdf' });
    await merkez(yonetici, `/cizimler/${b.id}/revizyonlar/${b.revizyonlar[0]?.id}/yayinla`, { surum: b.surum });
    const resim = (await o().vt.tx((db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: b.id, revizyon: 'A' }))).id;
    const balon = async (no: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, 'Ø10', 9.95, 10.05, $3) RETURNING id", [resim, no, yonId]))!.id;
    olcu = await balon(1);
    olcu2 = await balon(2);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const olcumYolu = '/kalite-merkezi/studyo/olcumler/yaz';
  const izler = (sart: string, p: unknown[]) => o().vt.sorgu<{ b: number; ie: number | null; m: number | null; a: number | null; iz: boolean | null }>(
    `SELECT balon_id AS b, is_emri_id AS ie, makine_id AS m, olcu_aleti_id AS a, iz_tutuldu AS iz FROM kalite_merkezi_olcum WHERE ${sart} ORDER BY id`, p);

  test('A1 bir istekte iki alet: her ölçüm kendi aletini, numunenin tek adımını taşır; numunesiz ve aletsiz ölçüm boş kalır', async () => {
    const adim = (await o().vt.tx((db) => emirAdimlari(db, [emir])))[0]!;
    const n = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: emir, opNo: adim.opNo, balonlar: [olcu, olcu2], neden: 'Her 20 parça' }));
    const [a, b] = [await aletAc(5), await aletAc(5)];
    const r = await yaz(kalite, olcumYolu, { uretimEmriId: emir, numuneId: n.id, olcumler: [{ balonId: olcu, deger: '10', aletId: a }, { balonId: olcu2, deger: '10', aletId: b }] });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(await izler('numune_id = $1', [n.id]), [{ b: olcu, ie: adim.isEmriId, m: null, a, iz: true }, { b: olcu2, ie: adim.isEmriId, m: null, a: b, iz: true }]);
    const once = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM kalite_merkezi_olcum'))!.id;
    assert.equal((await yaz(kalite, olcumYolu, { uretimEmriId: emir, olcumler: [{ balonId: olcu, deger: '10' }] })).statusCode, 200);
    assert.deepEqual(await izler('id > $1', [once]), [{ b: olcu, ie: null, m: null, a: null, iz: true }], 'bilinmeyen tahmin edilmez');
    // Op numarası emrin adımlarında yoksa adım bilinmez.
    const yokOp = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: emir, opNo: 9990, balonlar: [olcu], neden: 'Her 20 parça' }));
    assert.equal((await yaz(kalite, olcumYolu, { uretimEmriId: emir, numuneId: yokOp.id, olcumler: [{ balonId: olcu, deger: '10' }] })).statusCode, 200);
    assert.deepEqual((await izler('numune_id = $1', [yokOp.id])).map((x) => x.ie), [null]);
  });

  test('A3 başka emrin iş emri 400, kolun iş emri kabul; geçersiz, kullanım dışı ya da olmayan alet 400', async () => {
    const baskaEmir = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE malzeme_no = $1 LIMIT 1', [mil]))!.id;
    const baskaAdim = (await o().vt.tx((db) => emirAdimlari(db, [baskaEmir])))[0]!.isEmriId;
    const sayi = async () => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_olcum'))!.n;
    const once = await sayi();
    const govde = { uretimEmriId: emir, olcumler: [{ balonId: olcu, deger: '10' }] };
    for (const isEmriId of [baskaAdim, 999999]) {
      const r = await yaz(kalite, olcumYolu, { ...govde, isEmriId });
      assert.deepEqual([r.statusCode, ileti(r)], [400, STUDYO_ILETILER.isEmriEmirDisi]);
    }
    // Bölünme kolunun adımı ana emrin ölçümünde geçerlidir.
    const kol = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, istasyon_id, malzeme_no, ust_emir_id, bolunme_sira)
       SELECT parca_no, parca_ad, 1, acan_id, istasyon_id, malzeme_no, id, 1 FROM uretim_emri WHERE id = $1 RETURNING id`, [emir]))!.id;
    const kolAdimi = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id)
       SELECT $1, sira, op_no, operasyon_tipi_id, ad, kisi_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $2 ORDER BY sira LIMIT 1 RETURNING id`, [kol, emir]))!.id;
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [kolAdimi]);
    const kabul = await yaz(kalite, olcumYolu, { ...govde, isEmriId: kolAdimi });
    assert.equal(kabul.statusCode, 200, kabul.body);
    assert.equal((await izler('is_emri_id = $1', [kolAdimi])).length, 1);
    const kayitsiz = await aletAc(null);
    const bozuk = await aletAc(9);
    await kalibre(bozuk, 1, 'uygunsuz');
    for (const aletId of [kayitsiz, bozuk, 999999]) {
      const r = await yaz(kalite, olcumYolu, { ...govde, olcumler: [{ balonId: olcu, deger: '10', aletId }] });
      assert.deepEqual([r.statusCode, ileti(r)], [400, STUDYO_ILETILER.aletGecersiz]);
    }
    assert.equal(await sayi(), once + 1);
  });

  test('A4 aralık önceki uygun günden sonrakine kadardır ve uç günler İstanbul saatiyle bütündür: 00:00 ve 23:59 dahil, bir gün dışı hariç', async () => {
    const alet = await aletAc(20);
    const kayit = await kalibre(alet, 10, 'uygunsuz');
    await kalibre(alet, 5, 'uygun');
    const [ilk, son, once, sonra] = [await gun(20), await gun(5), await gun(21), await gun(4)];
    assert.equal(await etki(kayit), undefined, 'ölçümü olmayan alet iş açmaz');
    const icte = [await olcumKoy({ aletId: alet, an: `${ilk} 00:00:00` }), await olcumKoy({ aletId: alet, an: `${son} 23:59:59` })];
    await olcumKoy({ aletId: alet, an: `${once} 23:59:59` });
    await olcumKoy({ aletId: alet, an: `${sonra} 00:00:00` });
    const e = (await etki(kayit))!;
    assert.deepEqual([e.olcum, e.oncekiUygun, e.tarih, e.sonrakiUygun, e.sonOlcumId, e.oncekiKarar], [2, ilk, await gun(10), son, icte[1], null]);
    const r = await oku(yazar, `/kalite-merkezi/alet-etkileri/${String(kayit)}`);
    assert.equal(r.statusCode, 200, r.body);
    const c = r.json() as KmAletEtkisiCevabi;
    assert.deepEqual(c.olcumler.filter((x) => x.aletli).map((x) => x.id), [icte[1], icte[0]]);
    // Sınır dışı ölçüm, daha eski de olsa önce gelir.
    const disi = await olcumKoy({ aletId: c.etki.aletId, an: `${c.etki.oncekiUygun!} 06:00:00`, uygun: false });
    assert.equal((await o().vt.tx((db) => aletEtkisi(db, c.etki.kayitId))).olcumler[0]?.id, disi);
    assert.deepEqual([c.kirpildi, c.olcumler[0]?.balonNo, c.olcumler[0]?.kisi], [false, 1, 'Deneme kma-kalite']);
    assert.ok(c.olcumler[0]!.emirNo !== '' && c.olcumler[0]!.parcaNo !== '');
  });

  test('A4b son uygun kaydı olmayan alette bütün ölçümler; art arda iki uygunsuz kayıt iki iştir; sonra uygun çıkması işi kapatmaz', async () => {
    const alet = await aletAc(null);
    const ilk = await kalibre(alet, 8, 'uygunsuz');
    await olcumKoy({ aletId: alet, an: `${await gun(300)} 12:00:00` });
    const e = (await etki(ilk))!;
    assert.deepEqual([e.olcum, e.oncekiUygun, e.aletsiz, e.izsiz], [1, null, 0, 0], 'başı bilinmeyen aralıkta aletsiz ölçüm sayılmaz');
    const ikinci = await kalibre(alet, 6, 'uygunsuz');
    await olcumKoy({ aletId: alet, an: `${await gun(7)} 12:00:00` });
    assert.deepEqual([(await etki(ilk))!.olcum, (await etki(ikinci))!.olcum], [2, 2], 'araya uygun girmedikçe ölçüm iki işte de görünür');
    await kalibre(alet, 5, 'uygun');
    assert.equal((await etki(ikinci))?.olcum, 2);
  });

  test('A4c önceki uygun kayıt iptal edilmişse aralık ondan önceki uygun günden başlar', async () => {
    const alet = await aletAc(30);
    const iptalli = await kalibre(alet, 20, 'uygun');
    const kayit = await kalibre(alet, 10, 'uygunsuz');
    await olcumKoy({ aletId: alet, an: `${await gun(25)} 12:00:00` });
    assert.equal(await etki(kayit), undefined);
    await kaydiIptalEt(alet, iptalli);
    const e = (await etki(kayit))!;
    assert.deepEqual([e.olcum, e.oncekiUygun], [1, await gun(30)]);
  });

  test('A4d uygunsuz sonuç geç girilirse arada bu aletle yazılan ölçüm iş olur; aletsiz ölçüm yalnız uygunsuz güne kadar sayılır', async () => {
    const alet = await aletAc(20);
    const r = await yaz(kalite, olcumYolu, { uretimEmriId: emir, olcumler: [{ balonId: olcu, deger: '10', aletId: alet }] });
    assert.equal(r.statusCode, 200, r.body);
    const aletsiz = await olcumKoy({ an: `${await gun(1)} 12:00:00` });
    const kayit = await kalibre(alet, 2, 'uygunsuz');
    const e = (await etki(kayit))!;
    assert.deepEqual([e.olcum, e.sonrakiUygun, e.sonOlcumId < aletsiz], [1, null, true]);
    // Araya giren uygun kayıt aralığı kapatır; iptal edilirse yeniden açılır.
    const uygun = await kalibre(alet, 1, 'uygun');
    assert.equal(await etki(kayit), undefined);
    await kaydiIptalEt(alet, uygun);
    assert.equal((await etki(kayit))!.olcum, 1);
  });

  test('A5b karardan sonra aralık geriye uzarsa yalnız eklenen ölçümler yeniden iş olur ve kapanır; ekrandaki aralık eskiyse kapanmaz', async () => {
    const alet = await aletAc(240);
    const orta = await kalibre(alet, 230, 'uygun');
    const eski = await olcumKoy({ aletId: alet, an: `${await gun(235)} 12:00:00` });
    const eskiAletsiz = await olcumKoy({ an: `${await gun(236)} 12:00:00` });
    const yeni = await olcumKoy({ aletId: alet, an: `${await gun(225)} 12:00:00` });
    const kayit = await kalibre(alet, 220, 'uygunsuz');
    const once = (await etki(kayit))!;
    assert.deepEqual([once.olcum, once.aletsiz, once.sonOlcumId], [1, 0, yeni]);
    assert.equal((await kapat(kalite, kayit, yeni)).statusCode, 200);
    assert.equal(await etki(kayit), undefined);
    await kaydiIptalEt(alet, orta);
    const e = (await etki(kayit))!;
    assert.deepEqual([e.olcum, e.aletsiz, e.sonOlcumId, e.oncekiUygun], [1, 1, eskiAletsiz, await gun(240)]);
    const c = (await oku(kalite, `/kalite-merkezi/alet-etkileri/${String(kayit)}`)).json() as KmAletEtkisiCevabi;
    assert.deepEqual(c.olcumler.map((x) => x.id), [eski, eskiAletsiz]);
    const bayat = await yaz(kalite, `/kalite-merkezi/alet-etkileri/${String(kayit)}/kapat`, { sonOlcumId: eskiAletsiz, gerekce: 'Uygun', oncekiUygun: once.oncekiUygun });
    assert.deepEqual([bayat.statusCode, ileti(bayat)], [409, ARALIK_DEGISTI]);
    // İkinci kararın son ölçümü ilkinden küçüktür; iki karar birlikte bütün aralığı örter.
    assert.equal((await kapat(kalite, kayit, eskiAletsiz)).statusCode, 200);
    assert.equal(await etki(kayit), undefined);
  });

  test('A5c önceki uygun kaydı yokken verilen karar bütün geçmişi örter', async () => {
    const alet = await aletAc(null);
    const kayit = await kalibre(alet, 200, 'uygunsuz');
    const id = await olcumKoy({ aletId: alet, an: `${await gun(900)} 12:00:00` });
    assert.equal((await kapat(kalite, kayit, id)).statusCode, 200);
    assert.equal(await etki(kayit), undefined);
  });

  test('başlamamış adım ölçüme yazılmaz, ölçümü olsa da silinir; başlamış adım yazılır', async () => {
    // Rotası olmayan emrin adımı elle silinebilir.
    const rotasiz = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, istasyon_id, malzeme_no)
       SELECT parca_no, parca_ad, 1, acan_id, istasyon_id, malzeme_no FROM uretim_emri WHERE id = $1 RETURNING id`, [emir]))!.id;
    const adim = (await o().sahip.tek<{ isEmriId: number; opNo: number }>(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id)
       SELECT $1, sira, op_no, operasyon_tipi_id, ad, kisi_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $2 ORDER BY sira LIMIT 1
       RETURNING id AS "isEmriId", op_no AS "opNo"`, [rotasiz, emir]))!;
    const r = await yaz(kalite, olcumYolu, { uretimEmriId: rotasiz, isEmriId: adim.isEmriId, olcumler: [{ balonId: olcu, deger: '10' }] });
    assert.equal(r.statusCode, 200, r.body);
    const n = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: rotasiz, opNo: adim.opNo, balonlar: [olcu], neden: 'Her 20 parça' }));
    assert.equal((await yaz(kalite, olcumYolu, { uretimEmriId: rotasiz, numuneId: n.id, olcumler: [{ balonId: olcu, deger: '10' }] })).statusCode, 200);
    assert.deepEqual((await izler('uretim_emri_id = $1', [rotasiz])).map((x) => x.ie), [null, null]);
    const { surum } = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [rotasiz]))!;
    const sil = await yaz(yonetici, `/adimli-emirler/${String(rotasiz)}/adim-sil`, { opNo: adim.opNo, surum });
    assert.equal(sil.statusCode, 200, sil.body);
    assert.equal((await izler('uretim_emri_id = $1', [rotasiz])).length, 2, 'ölçüm kalır');
  });

  test('500 den çok ölçüm kırpılır ve kırpıldığı söylenir', async () => {
    const alet = await aletAc(30);
    const kayit = await kalibre(alet, 20, 'uygunsuz');
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, olcu_aleti_id, zaman)
       SELECT $1, $2, 10, true, 'operator', $3, $4, $5::date + interval '12 hours' FROM generate_series(1, 501)`, [olcu, emir, kaliteId, alet, await gun(25)]);
    const c = (await oku(kalite, `/kalite-merkezi/alet-etkileri/${String(kayit)}`)).json() as KmAletEtkisiCevabi;
    assert.deepEqual([c.etki.olcum, c.olcumler.length, c.kirpildi], [501, 500, true]);
  });

  test('A9 aleti yazılmamış ölçüm ayrı sayılır ve iki alette aynıdır; izden önceki ölçüm iş açmaz; CMM ölçümü aletsiz sayılmaz', async () => {
    const [bas, son] = [await gun(60), await gun(50)];
    const [x, y] = [await aletAc(60), await aletAc(60)];
    const [kx, ky] = [await kalibre(x, 50, 'uygunsuz'), await kalibre(y, 50, 'uygunsuz')];
    await olcumKoy({ an: `${bas} 10:00:00`, izsiz: true });
    await olcumKoy({ an: `${bas} 11:00:00`, kaynak: 'cmm' });
    assert.deepEqual([await etki(kx), await etki(ky)], [undefined, undefined]);
    const m = await olcumKoy({ an: `${son} 10:00:00` });
    for (const k of [kx, ky]) {
      const e = (await etki(k))!;
      assert.deepEqual([e.olcum, e.aletsiz, e.izsiz, e.sonOlcumId], [0, 1, 1, m]);
    }
    // Karardan sonra aleti yazılmamış ölçüm işi yeniden açmaz; bu aletle yazılan açar ve yalnız o görünür.
    assert.equal((await kapat(kalite, kx, m)).statusCode, 200);
    const sonraki = await olcumKoy({ an: `${son} 11:00:00` });
    assert.equal(await etki(kx), undefined);
    assert.equal((await kapat(kalite, kx, sonraki)).statusCode, 409);
    assert.equal((await etki(ky))!.aletsiz, 2);
    const aletle = await olcumKoy({ aletId: x, an: `${son} 12:00:00` });
    const e = (await etki(kx))!;
    assert.deepEqual([e.olcum, e.aletsiz, e.izsiz, e.sonOlcumId], [1, 0, 0, aletle]);
    const c = (await oku(kalite, `/kalite-merkezi/alet-etkileri/${String(kx)}`)).json() as KmAletEtkisiCevabi;
    assert.deepEqual(c.olcumler.map((y2) => y2.id), [aletle]);
  });

  test('A5, A9b karar yalnız görülen ölçüme kadar geçer; sonra gelen ölçüm işi yalnız kendisiyle yeniden açar; kayıt iptalinde iş düşer, karar kalır', async () => {
    const alet = await aletAc(40);
    const kayit = await kalibre(alet, 35, 'uygunsuz');
    const g = await gun(37);
    const ilk = await olcumKoy({ aletId: alet, an: `${g} 10:00:00` });
    assert.equal((await etki(kayit))!.sonOlcumId, ilk);
    const gec = await olcumKoy({ aletId: alet, an: `${g} 09:00:00` });
    const r = await kapat(kalite, kayit, ilk);
    assert.equal(r.statusCode, 200, r.body);
    const e = (await etki(kayit))!;
    assert.deepEqual([e.olcum, e.sonOlcumId, e.oncekiKarar?.gerekce, e.oncekiKarar?.kisi], [1, gec, 'Parçalar yeniden ölçüldü', 'Deneme kma-kalite']);
    const eski = await kapat(kalite, kayit, ilk);
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, ETKI_BITTI], 'görülmüş ölçüme ikinci karar');
    await kaydiIptalEt(alet, kayit);
    assert.equal(await etki(kayit), undefined);
    assert.equal((await oku(kalite, `/kalite-merkezi/alet-etkileri/${String(kayit)}`)).statusCode, 404);
    assert.equal((await kapat(kalite, kayit, gec)).statusCode, 409);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_alet_etkisi_karari WHERE kalibrasyon_kaydi_id = $1', [kayit]))!.n, 1);
  });

  test('A6, A7 iki kişi aynı anda: biri 200, öteki 409; aynı istek kimliği tek kayıt; onay yetkisi olmayan 403; gerekçesiz ve başka aletin ölçümü reddedilir; karar değişmez', async () => {
    const alet = await aletAc(40);
    const kayit = await kalibre(alet, 38, 'uygunsuz');
    const id = await olcumKoy({ aletId: alet, an: `${await gun(39)} 10:00:00` });
    const baska = await olcumKoy({ aletId: await aletAc(40), an: `${await gun(39)} 10:30:00` });
    assert.equal((await kapat(yazar, kayit, id)).statusCode, 403);
    assert.equal((await kapat(kalite, kayit, id, '  ')).statusCode, 400);
    assert.equal((await kapat(kalite, kayit, baska)).statusCode, 409);
    const kimlik = randomUUID();
    const [bir, iki] = await Promise.all([kapat(kalite, kayit, id, 'Uygun', kimlik), kapat(yonetici, kayit, id)]);
    assert.deepEqual([bir.statusCode, iki.statusCode].sort(), [200, 409]);
    if (bir.statusCode === 200) assert.equal((await kapat(kalite, kayit, id, 'Uygun', kimlik)).statusCode, 200);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_alet_etkisi_karari WHERE kalibrasyon_kaydi_id = $1', [kayit]))!.n, 1);
    assert.equal(await etki(kayit), undefined);
    await assert.rejects(o().sahip.sorgu("UPDATE kalite_merkezi_alet_etkisi_karari SET gerekce = 'x' WHERE kalibrasyon_kaydi_id = $1", [kayit]));
  });

  test('A5 kayıt iptali sürerken gelen kapatma bekler, iptal bitince 409 alır', async () => {
    const alet = await aletAc(40);
    const kayit = await kalibre(alet, 38, 'uygunsuz');
    const id = await olcumKoy({ aletId: alet, an: `${await gun(39)} 10:00:00` });
    let bitti = false;
    const bekleyen = await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM olcu_aleti WHERE id = $1 FOR UPDATE', [alet]);
      await db.sorgu("INSERT INTO kalibrasyon_kaydi_iptal (kayit_id, kisi_id, neden) VALUES ($1, $2, 'Yanlış alet')", [kayit, yonId]);
      const istek = kapat(kalite, kayit, id).then((r) => { bitti = true; return r; });
      await new Promise((tamam) => { setTimeout(tamam, 400); });
      assert.equal(bitti, false, 'kapatma iptali bekler');
      return { istek };
    });
    const r = await bekleyen.istek;
    assert.deepEqual([r.statusCode, ileti(r)], [409, ETKI_BITTI]);
  });

  test('A8 sorgu sayısı alet ve ölçüm sayısıyla artmaz', async () => {
    const say = async (): Promise<number> => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      await aletEtkileri(sayan);
      return n;
    });
    const once = await say();
    const [uygun, uygunsuz] = [await gun(90), await gun(80)];
    await o().sahip.sorgu(
      `WITH a AS (INSERT INTO olcu_aleti (no, tur_id, periyot_gun) SELECT 'ORN-D3A-T' || g, $1, 365 FROM generate_series(1, 50) g RETURNING id),
            u AS (INSERT INTO kalibrasyon_kaydi (alet_id, tarih, kisi_id, sonuc) SELECT id, $2::date, $4, 'uygun' FROM a),
            k AS (INSERT INTO kalibrasyon_kaydi (alet_id, tarih, kisi_id, sonuc) SELECT id, $3::date, $4, 'uygunsuz' FROM a)
       INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, olcu_aleti_id, zaman)
       SELECT $5, $6, 10, true, 'operator', $4, a.id, $2::date + interval '3 days' FROM a, generate_series(1, 200)`,
      [turId, uygun, uygunsuz, kaliteId, olcu, emir]);
    assert.equal(await say(), once);
    assert.equal((await o().vt.tx((db) => aletEtkileri(db))).etkiler.filter((e) => e.aletNo.startsWith('ORN-D3A-T') && e.olcum === 200).length, 50);
  });
});
