import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import type { TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { logoyaGidecekTalepler } from '../satin-alma/disari.ts';
import { logodanAlmaOkuyucusu } from './isler.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { logodanTalepAl, logodanTalepOnizle } from './logodan-talep-alma.ts';
import { SATIN_ALMA_TALEBI_ILETILERI } from './logodan-talep-alma-kurallari.ts';
import { sahteBelgeIcerigiKur, type SahteBelgeIcerigi } from './sahte-belge-icerigi.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import { sahteSatisSiparisiKur } from './sahte-satis-siparisi.ts';
import type { SahteKopru } from './sahte-kopru.ts';

// 4268 (karar a): Logo talep fişini CORE satın alma talebine alma. Köprü 127.0.0.1'deki sahte yardımcıdır; Logo'ya yazma isteği çıkmaz.
// Saat kullanılmaz. Veri ORN-.
const PAROLA = 'dogru-parola-1';

const satir = (ref: number, code: string | null, amount: number, ek: object = {}) => ({
  logicalRef: ref, code, name: code === null ? 'ORN kodsuz satır' : `ORN ${code}`, amount, unitCode: 'ADET', meetAmount: 0, lineType: 0, ...ek,
});
const fis = (ref: number, number: string, lines: object[], ek: object = {}) => ({
  type: 'talep', logicalRef: ref, number, date: '2026-12-04', cancelled: false, projectCode: null, lineTypeKnown: true, lines, ...ek,
});

describe('4268: Logo talep fişini CORE satın alma talebine alma, sahte köprüyle (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let icerik: SahteBelgeIcerigi;
  let yoneticiId = 0;
  let yonetici: Kullanici;
  let kartA = '';
  let hizmetKodu = '';
  let projeId = 0;
  const cerez = new Map<string, string>();
  const okuyucu = () => logodanAlmaOkuyucusu(kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 }));
  const onizle = (q: string) => logodanTalepOnizle(ortam.vt, q, okuyucu());
  const al = (ref: number, ek: DenetimSecimi[] = []) => ortam.vt.tx((db) => logodanTalepAl(db, yonetici, ref, (x) => { ek.push(...x); }, okuyucu()));
  const yazmalar = (): string[] => kopru.istekler.filter((i) => i.yontem !== 'GET').map((i) => i.yol);
  const fisEkle = (f: ReturnType<typeof fis>) => {
    icerik.belgeler.push(f);
    kopru.logoBelgeleri.push({ type: 'demand', logicalRef: f.logicalRef, number: f.number, date: f.date, projectCode: f.projectCode, description: 'ORN-LT', lines: [] });
  };

  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez.get(kim) ?? '', 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.json() };
  }
  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const kod = `gecici_lt_${kullaniciAdi.replace(/-/g, '_')}`;
    const rol = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    await ortam.vt.tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, rol.id);
      await rolAl(db, yoneticiId, kisi, yoneticiRolu.id);
    });
    await giris(kullaniciAdi);
  }
  const ayar = async (anahtar: string, deger: boolean): Promise<void> => {
    const c = await istek('lt-yonetici', 'POST', `/ayarlar/${anahtar}/degistir`, { deger });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const talep = (id: string) => ortam.sahip.tek<{ durum: string; baslik: string; notlar: string; logo_kayit_no: string | null; logo_gonderim_durumu: string | null; proje_id: number | null; talep_eden_kisi_id: number }>(
    'SELECT durum, baslik, notlar, logo_kayit_no, logo_gonderim_durumu, proje_id, talep_eden_kisi_id FROM satin_alma_talep WHERE id = $1', [id]);
  const kalemler = (id: string) => ortam.sahip.sorgu<{ miktar: string; birim: string; logo_satir_ref: string | null; ad: string }>(
    'SELECT miktar::text AS miktar, birim, logo_satir_ref, ad FROM satin_alma_talep_kalemi WHERE talep_id = $1 ORDER BY sira', [id]);

  before(async () => {
    ortam = await testVeritabaniKur('logodantalep');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'lt-yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    yonetici = { id: yoneticiId, ad: 'Deneme Yonetici', islemler: [...ISLEMLER] };
    await giris('lt-yonetici');
    await girisliKisi('lt-okur', ['satin-alma.oku']);
    await girisliKisi('lt-talepci', ['satin-alma.oku', 'satin-alma.talep-ac']);
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('LT-', 0) ON CONFLICT DO NOTHING");
    const kart = async (kimlik: string, sira: number, tur: string, birim: string): Promise<string> => {
      await sahip.sorgu(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
         VALUES ($1, $2, 'LT-', $3, 'aktif', $4, $5, $5, $6)`,
        [kimlik, tur, sira, JSON.stringify({ id: kimlik, com: { ad: `ORN ${kimlik}`, birim } }), yoneticiId, tur === 'hizmet' ? 'alinan' : null]);
      return (await sahip.tek<{ stok_kodu: string }>('SELECT stok_kodu FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.stok_kodu;
    };
    kartA = await kart('lt-1', 1, 'hammadde', 'adet');
    hizmetKodu = await kart('lt-2', 2, 'hizmet', 'adet');
    projeId = (await sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.LT1', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    await sahip.sorgu("INSERT INTO projeler_proje (kod, ad, olusturan_id, durum) VALUES ('ORN.LT2', 'ORN biten proje', $1, 'tamamlandi')", [yoneticiId]);

    kopru = await sahteKopruAc();
    icerik = sahteBelgeIcerigiKur(kopru);
    fisEkle(fis(201, 'ORN-LT-1', [satir(2011, kartA, 12), satir(2012, kartA, 40, { meetAmount: 15 })], { projectCode: 'ORN.LT1' }));
    fisEkle(fis(202, 'ORN-LT-2', [satir(2021, 'ORN-YOK-9', 1), satir(2022, kartA, 5, { unitCode: 'KG' }), satir(2023, null, 2)]));
    fisEkle(fis(203, 'ORN-LT-3', [satir(2031, kartA, 3)], { cancelled: true }));
    fisEkle(fis(204, 'ORN-LT-4', [satir(2041, kartA, 5, { meetAmount: 5 })]));
    fisEkle(fis(205, 'ORN-LT-5', [satir(2051, hizmetKodu, 1)], { projectCode: 'ORN.YOK' }));
    fisEkle(fis(206, 'ORN-LT-6', [satir(2061, kartA, 7)]));
    fisEkle(fis(207, 'ORN-LT-7', [satir(2071, kartA, 9)], { projectCode: 'ORN.LT2' }));
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('LT-1 anahtar kapalıyken Logo\'ya gidilmez; açıkken alınabilir, eksikli ve iptal ayrılır, satırın durumu ve kalan miktar gelir', async () => {
    assert.equal((await onizle('ORN-LT')).durum, 'kapali');
    assert.equal(kopru.istekler.length, 0, 'kapalıyken istek yok');
    await ayar('logo.baglanti', true);
    await ayar('logo.belge-aramasi', true);
    assert.equal((await onizle('ORN-LT')).durum, 'kapali', 'içerik okuması kapalıyken alınamaz');
    await ayar('logo.belge-icerigi-okumasi', true);
    const r = await onizle('ORN-LT');
    assert.equal(r.durum, 'tamam', JSON.stringify(r));
    assert.deepEqual(r.kayitlar.map((x) => [x.no, x.durum]), [
      ['ORN-LT-1', 'alinabilir'], ['ORN-LT-2', 'eksikli'], ['ORN-LT-3', 'iptal'], ['ORN-LT-4', 'eksikli'], ['ORN-LT-5', 'eksikli'], ['ORN-LT-6', 'alinabilir'], ['ORN-LT-7', 'alinabilir'],
    ]);
    const [ilk, ikinci, , dorduncu, besinci] = r.kayitlar;
    assert.deepEqual(ilk!.satirlar.map((x) => [x.durum, x.kalan, x.malzemeKodu]), [['eslesti', '12', kartA], ['eslesti', '25', kartA]]);
    assert.deepEqual(ilk!.proje, { id: projeId, kod: 'ORN.LT1' });
    assert.ok(ilk!.bilgiler.some((b) => /2\. satır .*15 karşılanmış; kalan 25 alınır/.test(b)), ilk!.bilgiler.join(' | '));
    assert.deepEqual(ikinci!.satirlar.map((x) => x.durum), ['kart-yok', 'birim-farkli', 'kodsuz']);
    assert.match(ikinci!.eksikler.join(' '), /Malzeme ORN-YOK-9 CORE'da yok/);
    assert.match(ikinci!.eksikler.join(' '), /Logo birimi KG, CORE kartının birimi adet/);
    assert.deepEqual(dorduncu!.satirlar.map((x) => x.durum), ['karsilandi']);
    assert.match(dorduncu!.eksikler.join(' '), /alınacak satır yok/);
    assert.deepEqual(besinci!.satirlar.map((x) => x.durum), ['kart-uygun-degil'], 'hizmet kartı malzeme talebine girmez');
    assert.ok(besinci!.bilgiler.some((b) => /Proje ORN\.YOK CORE'da yok/.test(b)));
    assert.deepEqual([r.kayitlar[6]!.proje, r.kayitlar[6]!.bilgiler.some((b) => /Proje ORN\.LT2 CORE'da yok ya da etkin değil/.test(b))], [null, true], 'biten projeye bağlanmaz');
    assert.deepEqual(yazmalar(), [], 'Logo\'ya yazma yok');
  });

  test('LT-2 alma: taslak talep, kalan miktarlı kalemler, Logo bağı ve satır numaraları; Logo kuyruğuna girmez, ikinci alma reddedilir', async () => {
    const denetim: DenetimSecimi[] = [];
    const c = await al(201, denetim);
    assert.equal(c.kalemSayisi, 2);
    const t = await talep(c.talepId);
    assert.deepEqual([t?.durum, t?.baslik, t?.logo_kayit_no, t?.logo_gonderim_durumu, t?.proje_id, t?.talep_eden_kisi_id],
      ['taslak', 'Logo talebi ORN-LT-1', '201', 'gonderildi', projeId, yoneticiId]);
    assert.match(t?.notlar ?? '', /Logo'dan alındı: talep fişi ORN-LT-1, 04\.12\.2026/);
    assert.deepEqual((await kalemler(c.talepId)).map((x) => [Number(x.miktar), x.birim, x.logo_satir_ref]), [[12, 'adet', '2011'], [25, 'adet', '2012']]);
    assert.deepEqual(denetim.filter((d) => d['olay'] === 'Logo\'dan alındı').map((d) => [d['logoKayitNo'], d['talepNo']]), [[201, c.talepNo]]);
    const gidecek = await ortam.vt.tx((db) => logoyaGidecekTalepler(db, 100));
    assert.ok(!gidecek.some((x) => x.no === c.talepNo), 'alınan talep Logo\'ya yeniden gönderilmez');
    await assert.rejects(al(201), /daha önce alınmış.*CORE'daki talep/, 'aynı fiş ikinci kez alınmaz');
    const r = await onizle('ORN-LT-1');
    assert.deepEqual(r.kayitlar.map((x) => [x.durum, x.core?.no]), [['core', c.talepNo]], 'alınan fiş CORE\'da görünür');
    assert.deepEqual(yazmalar(), [], 'Logo\'ya yazma yok');
  });

  test('LT-3 eksikli, iptal ve olmayan fiş alınmaz; fiş önizlemeden sonra değişirse alma Logo\'dan yeniden okuyup reddeder', async () => {
    await assert.rejects(al(202), /ORN-YOK-9 CORE'da yok/);
    await assert.rejects(al(203), /iptal edilmiş/);
    await assert.rejects(al(204), /alınacak satır yok/);
    await assert.rejects(al(999), /bu kayıtla talep fişi yok/);
    assert.equal((await onizle('ORN-LT-6')).kayitlar[0]?.durum, 'alinabilir');
    const f = icerik.belgeler.find((x) => x['logicalRef'] === 206)!;
    f['lines'] = [satir(2061, 'ORN-YOK-8', 7)];
    await assert.rejects(al(206), /ORN-YOK-8 CORE'da yok/, 'istemcinin gördüğüne güvenilmez');
    const say = await ortam.sahip.tek<{ n: string }>("SELECT count(*)::text AS n FROM satin_alma_talep WHERE logo_kayit_no IN ('202', '203', '204', '206', '999')");
    assert.equal(say?.n, '0');
  });

  test('LT-4 uçlar: satın alma yazma yetkisi ister (talep açma yetmez); uçta köprü ortamdan gelir', async () => {
    assert.equal((await istek('lt-okur', 'GET', '/logo/talep-alma?q=ORN-LT')).durum, 403);
    assert.equal((await istek('lt-talepci', 'GET', '/logo/talep-alma?q=ORN-LT')).durum, 403, 'talep açma yetkisi Logo\'dan almaya yetmez');
    assert.equal((await istek('lt-okur', 'POST', '/logo/talep-alma/al', { logoKayitNo: 207 })).durum, 403);
    assert.equal((await istek('lt-talepci', 'POST', '/logo/talep-alma/al', { logoKayitNo: 207 })).durum, 403);
    const ara = await istek('lt-yonetici', 'GET', '/logo/talep-alma?q=ORN-LT-7');
    assert.equal(ara.durum, 200, JSON.stringify(ara.govde));
    // Test ortamında yardımcı adresi (TMIV2_) yok: uç Logo'ya gitmez, nedeni söyler; alma da kayıt açmaz.
    assert.equal((ara.govde as { durum: string }).durum, 'ortam-degiskeni-yok');
    const al1 = await istek('lt-yonetici', 'POST', '/logo/talep-alma/al', { logoKayitNo: 207 });
    assert.equal(al1.durum, 422, JSON.stringify(al1.govde));
    assert.equal((await ortam.sahip.tek<{ n: string }>("SELECT count(*)::text AS n FROM satin_alma_talep WHERE logo_kayit_no = '207'"))?.n, '0');
    assert.equal((await istek('lt-yonetici', 'GET', '/logo/talep-alma?q=OR')).durum, 400, 'en az 3 karakter');
    assert.equal((await istek('lt-yonetici', 'POST', '/logo/talep-alma/al', { logoKayitNo: 0 })).durum, 400);
    assert.deepEqual(yazmalar(), [], 'Logo\'ya yazma yok');
  });
  test('LT-5 alan kişi talep edendir ve harekete "Logo\'dan alındı" satırı yazılır', async () => {
    const kisi = await ortam.sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'lt-okur'");
    const alan: Kullanici = { id: kisi!.id, ad: 'Deneme lt-okur', islemler: [...ISLEMLER] };
    const c = await ortam.vt.tx((db) => logodanTalepAl(db, alan, 207, () => {}, okuyucu()));
    assert.notEqual(alan.id, yoneticiId);
    assert.equal((await talep(c.talepId))?.talep_eden_kisi_id, alan.id);
    const h = await ortam.sahip.sorgu<{ kisi_id: number | null; metin: string }>('SELECT kisi_id, metin FROM satin_alma_hareket WHERE talep_id = $1', [c.talepId]);
    assert.deepEqual(h.filter((x) => /Logo'dan alındı/.test(x.metin)).map((x) => [x.kisi_id, x.metin]), [[alan.id, "Logo'dan alındı: talep fişi ORN-LT-7, 04.12.2026."]]);
  });

  test('LT-8 (5050) alınan talep hem Talepler listesinde hem satın almada Logo\'dan işaretli; CORE\'da açılıp Logo\'ya gönderilen talep değil', async () => {
    const alinan = await ortam.sahip.tek<{ id: string }>("SELECT id FROM satin_alma_talep WHERE logo_kayit_no = '207'");
    const c = await istek('lt-yonetici', 'POST', '/satin-alma-talepleri/hizli-ac', { id: randomUUID(), kategori: 'Sarf', aciklama: 'ORN gonderilen', kalemler: [{ id: randomUUID(), ad: 'ORN kalem', miktar: '1', birim: 'adet' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const acilan = (c.govde as { id: string }).id;
    await ortam.sahip.sorgu("UPDATE satin_alma_talep SET logo_kayit_no = '990', logo_gonderim_durumu = 'gonderildi' WHERE id = $1", [acilan]);
    for (const yol of ['/satin-alma-taleplerim?kapsam=hepsi&sinir=100', '/satin-alma-acilis']) {
      const r = await istek('lt-yonetici', 'GET', yol);
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      const harita = new Map((r.govde as TaleplerimCevabi).talepler.map((x) => [x.id, x.logodanAlindi]));
      assert.deepEqual([harita.get(alinan!.id), harita.get(acilan)], [true, false], yol);
    }
  });

  test('LT-6 aramanın bulduğu ama içeriği okunamayan (yok) fiş önizlemede atlanır, öteki fiş gelir', async () => {
    kopru.logoBelgeleri.push({ type: 'demand', logicalRef: 208, number: 'ORN-LX-1', date: '2026-12-04', projectCode: null, description: 'ORN-LT', lines: [] });
    fisEkle(fis(209, 'ORN-LX-2', [satir(2091, kartA, 4)]));
    const r = await onizle('ORN-LX');
    assert.equal(r.durum, 'tamam', JSON.stringify(r));
    assert.deepEqual(r.kayitlar.map((x) => [x.no, x.durum]), [['ORN-LX-2', 'alinabilir']]);
    await assert.rejects(al(208), /bu kayıtla talep fişi yok/);
  });

  test('4429 DS-10 alınan talep yardımcının firma ve dönemiyle damgalanır; yeni dönemde aynı kayıt no "CORE\'da" sayılmaz, alınır; aynı dönemde sayılır', async () => {
    const yer = sahteSatisSiparisiKur(kopru);
    fisEkle(fis(210, 'ORN-LD-1', [satir(2101, kartA, 3)]));
    const ilk = await al(210);
    const damga = () => ortam.sahip.sorgu<{ no: string; f: number | null; d: number | null }>(
      "SELECT no, logo_firma AS f, logo_donem AS d FROM satin_alma_talep WHERE logo_kayit_no = '210' ORDER BY sayi_id");
    assert.deepEqual(await damga(), [{ no: ilk.talepNo, f: 1, d: 1 }]);
    yer.donem = 2;
    assert.deepEqual((await onizle('ORN-LD-1')).kayitlar.map((x) => [x.durum, x.core?.no ?? null]), [['alinabilir', null]], 'eski dönemin bağı yeni dönemde sayılmaz');
    const ikinci = await al(210);
    assert.deepEqual(await damga(), [{ no: ilk.talepNo, f: 1, d: 1 }, { no: ikinci.talepNo, f: 1, d: 2 }]);
    assert.deepEqual((await onizle('ORN-LD-1')).kayitlar.map((x) => [x.durum, x.core?.no]), [['core', ikinci.talepNo]], 'aynı dönemde CORE\'da');
    await assert.rejects(al(210), /daha önce alınmış/);
    assert.deepEqual(yazmalar(), []);

    // 4430 DV-7: dönem 2 bir gün önce başladı (otomatik almanın imleci). Önceki dönemde bağlı açık talebin açık kalemlerini taşıyan fiş
    // önizlemede bilgi satırı alır; elle alma serbesttir (kullanıcı karar verir). Aynı dönemdeki bağ (ikinci) aday değildir.
    await ortam.sahip.sorgu("INSERT INTO logo_ayna_imlec (tur, firma, donem, donem_baslangic) VALUES ('satin-alma-talebi', 1, 2, now() - interval '1 day')");
    fisEkle(fis(211, 'ORN-LD-2', [satir(2111, kartA, 3)]));
    const r = (await onizle('ORN-LD-2')).kayitlar;
    assert.deepEqual(r.map((x) => [x.durum, x.bilgiler]), [['alinabilir', [SATIN_ALMA_TALEBI_ILETILERI.devir(ilk.talepNo)]]]);
    await al(211);
  });

  // 4667: hizmet satırı (Logo tür 4) CORE hizmet kartına bağlanır, kalem hizmet kartıyla açılır; tür okunmayan eski yardımcı içeriği alınmaz.
  test('4667 LH-1 hizmet satırı hizmet kartıyla alınır; aynı fişteki malzeme satırı malzeme kartıyla', async () => {
    fisEkle(fis(212, 'ORN-LH-1', [satir(2121, kartA, 2), satir(2122, hizmetKodu, 1, { lineType: 4 })]));
    const r = await onizle('ORN-LH-1');
    assert.deepEqual(r.kayitlar.map((x) => [x.durum, x.satirlar.map((s) => [s.durum, s.satirTuru, s.malzemeKodu])]),
      [['alinabilir', [['eslesti', 0, kartA], ['eslesti', 4, hizmetKodu]]]]);
    const c = await al(212);
    assert.equal(c.kalemSayisi, 2);
    assert.deepEqual((await kalemler(c.talepId)).map((x) => [x.logo_satir_ref, x.ad]), [['2121', 'ORN lt-1'], ['2122', 'ORN lt-2']]);
    assert.deepEqual(yazmalar(), []);
  });
  test('4667 LH-2 hizmet satırı malzeme kartına, satır türü okunmayan içerik hiçbir karta bağlanmaz', async () => {
    fisEkle(fis(213, 'ORN-LH-2', [satir(2131, kartA, 1, { lineType: 4 })]));
    const eski = fis(214, 'ORN-LH-3', [satir(2141, kartA, 1)]);
    delete (eski as { lineTypeKnown?: boolean }).lineTypeKnown;
    fisEkle(eski);
    const r = await onizle('ORN-LH');
    const durumlar = new Map(r.kayitlar.map((x) => [x.no, [x.durum, x.satirlar.map((s) => s.durum), x.eksikler]]));
    assert.deepEqual(durumlar.get('ORN-LH-2')?.slice(0, 2), ['eksikli', ['kart-uygun-degil']]);
    assert.match(String(durumlar.get('ORN-LH-2')?.[2]), new RegExp(`Hizmet ${kartA}: `));
    assert.deepEqual(durumlar.get('ORN-LH-3'), ['eksikli', ['tur-okunamadi'], ['1. satırın Logo satır türü okunamadı; Logo yardımcısı güncellenmeli.']]);
    await assert.rejects(al(214), /Logo yardımcısı güncellenmeli/);
    await assert.rejects(al(213), new RegExp(`Hizmet ${kartA}`));
  });
});
