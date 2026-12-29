import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Talebim, Talep, TalepCizimleriCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { talepAra } from './arama/sorgular.ts';
import { hatirlatmaTalepleriOku, menuSayilari, talepOnayiEkle } from './sorgular.ts';
import { emirTedarikDurumlari, onayliTalepGelisleri, talepLogoSonucu, terminDinle } from './disari.ts';
import { ILETILER, talepEdenGorunumu } from './kurallar.ts';
import { KALITE_KATEGORISI_HERKESE, PLANLAMA_ONAYI_ISTENMEZ } from './test-ortak.ts';

// 5124: talep onayını kaldırma, bütün alanları düzenleme ve yeniden onay. Vekalet aralığı gerçek güne bağlı olmasın diye geniş yazılır.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('5124: talep onayını kaldırma ve tam düzenleme (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c: Record<string, string> = {};
  const kisi: Record<string, number> = {};
  const kart = { a: 0, b: 0, hizmet: 0, saatlik: 0 };
  let firmaA = 0;
  let firmaB = 0;
  let tipId = 0;
  let istasyonId = 0;

  const vt = () => ortam!.vt;
  const sahip = () => ortam!.sahip;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (kim: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: c[kim]!, 'istek-kimligi': randomUUID() } : { cookie: c[kim]! },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const hata = (r: Cevap, kod: number, ileti?: string) => {
    assert.equal(r.statusCode, kod, r.body);
    if (ileti !== undefined) assert.equal((r.json() as { mesaj: string }).mesaj, ileti);
  };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = (await sahip().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    c[kullaniciAdi] = await giris(kullaniciAdi);
  }
  const ayar = async (ad: 'talep-onayi' | 'dort-goz', deger: boolean) => tamam(await istek('yonetici', 'POST', `/ayarlar/satin-alma.${ad}/degistir`, { deger }));

  interface GelenKalem { id?: string | null; malzemeNo?: number | null; ad?: string; birim?: string; miktar?: string; aciklama?: string; uygulananMalzemeNo?: number | null; uretimEmriId?: number | null; ihtiyacTarihi?: string | null; kabul?: object }
  const yeniKalem = (malzemeNo: number, miktar: string, ek: GelenKalem = {}) => ({ malzemeNo, ad: '', birim: '', miktar, aciklama: '', ...ek });
  const hizliAc = async (kalemler: object[] = [yeniKalem(kart.a, '10'), yeniKalem(kart.b, '4')], ek: object = {}, kim = 'talep') => {
    const r = await istek(kim, 'POST', '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), tur: 'malzeme', ihtiyacTarihi: '2026-12-20', aciklama: 'ORN not', uretimEmriId: null, kalemler, ...ek });
    return tamam<Talebim>(r).id;
  };
  const oku = async (id: string): Promise<Talep> => (tamam<{ talepler: Talep[] }>(await istek('yonetici', 'GET', '/satin-alma-acilis'))).talepler.find((x) => x.id === id)!;
  const satir = async (kim: string, id: string): Promise<Talebim> =>
    tamam<{ talepler: Talebim[] }>(await istek(kim, 'GET', '/satin-alma-taleplerim?sinir=500&kapsam=hepsi')).talepler.find((x) => x.id === id)!;
  const surum = async (id: string) => (await sahip().tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [id]))!.surum;
  const komut = async (kim: string, id: string, yol: string, g: object = {}) => istek(kim, 'POST', `/satin-alma-talepleri/${id}/${yol}`, { surum: await surum(id), ...g });
  const karar = (kim: string, id: string, sonuc: 'onay' | 'ret' = 'onay') => komut(kim, id, 'talep-onayi', { sonuc, notlar: sonuc === 'ret' ? 'ORN ret' : '' });
  const kaldir = (id: string, kim = 'satinalma') => komut(kim, id, 'onayi-kaldir', { gerekce: 'ORN ölçü yanlış' });
  const kaydet = (kim: string, t: Talep, ek: object = {}) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, talepOnaylari: _t, ...g } = t;
    return istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, { ...g, ...ek });
  };
  // Talebin bütün alanlarıyla düzenleme gövdesi; verilmeyen kayıttakidir.
  const tamGovde = async (id: string, kalemEk: Record<number, GelenKalem | null> = {}, ek: object = {}, yeniler: object[] = []) => {
    const t = await satir('yonetici', id);
    return {
      surum: t.surum!, tam: true, ihtiyacTarihi: t.ihtiyacTarihi, aciklama: t.aciklama ?? '',
      kalemler: [...t.kalemler.flatMap((x, i) => (kalemEk[i] === null ? [] : [{
        id: x.id, malzemeNo: x.malzemeNo ?? null, ad: x.ad, birim: x.birim, miktar: x.miktar, aciklama: x.aciklama ?? '', uygulananMalzemeNo: x.uygulananMalzemeNo ?? null, ...kalemEk[i],
      }])), ...yeniler], ...ek,
    };
  };
  const duzenle = async (kim: string, id: string, ...g: [kalemEk?: Record<number, GelenKalem | null>, ek?: object, yeniler?: object[]]) =>
    istek(kim, 'POST', `/satin-alma-talepleri/${id}/talebimi-duzenle`, await tamGovde(id, ...g));
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })),
  });
  const tekKarar = (teklifId: string) => ({ mod: 'tek', teklifId, bolunme: [], gerekce: '', kararVerenKisiId: null, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] });
  const onayKaydi = { id: '', zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' };

  async function onayli(...g: Parameters<typeof hizliAc>): Promise<string> {
    const id = await hizliAc(...g);
    tamam(await karar('mudur', id));
    return id;
  }
  // İki firmaya sorulmuş, ikisi de fiyat vermiş talep; A'nın fiyatları 10 ve 5, B'nin 12 ve 6.
  async function teklifli(): Promise<{ id: string; k1: string; k2: string; a: string; b: string }> {
    const id = await onayli();
    const t = await oku(id);
    const [k1, k2] = t.kalemler.map((x) => x.id) as [string, string];
    const a = teklif(firmaA, 'ORN Tedarik A', [[k1, '10'], [k2, '5']]);
    const b = teklif(firmaB, 'ORN Tedarik B', [[k1, '12'], [k2, '6']]);
    const sorulan = tamam<Talep>(await kaydet('satinalma', t, { durum: 'teklif_isteniyor', teklifIstekleri: [firmaA, firmaB].map((firmaId) => ({ firmaId, gonderim: '2026-11-01', sonTarih: null })) }));
    tamam(await kaydet('satinalma', sorulan, { durum: 'degerlendirme', teklifler: [a, b] }));
    return { id, k1, k2, a: a.id, b: b.id };
  }
  const kararla = async (id: string, teklifId: string, onayla: boolean) => {
    const t = tamam<Talep>(await kaydet('satinalma', await oku(id), { durum: 'onayda', karar: tekKarar(teklifId) }));
    return onayla ? tamam<Talep>(await kaydet('mudur', t, { onaylar: [...t.onaylar, { ...onayKaydi, id: randomUUID() }] })) : t;
  };
  const isaretler = async (id: string) => (await sahip().sorgu<{ ad: string; d: string | null }>(
    `SELECT q.tedarikci_adi || ' ' || k.ad AS ad, r.talep_degisimi AS d FROM satin_alma_teklif_satiri r JOIN satin_alma_teklif q ON q.talep_id = r.talep_id AND q.id = r.teklif_id
       JOIN satin_alma_talep_kalemi k ON k.talep_id = r.talep_id AND k.id = r.kalem_id WHERE r.talep_id = $1 ORDER BY q.sira, k.sira`, [id])).map((x) => x.d);
  const defter = async (id: string) => (await sahip().sorgu<{ tur: string; ek: string | null; kisi: number }>(
    'SELECT tur, onay_kaldirma AS ek, kisi_id AS kisi FROM satin_alma_talep_onayi WHERE talep_id = $1 ORDER BY id', [id])).map((x) => (x.ek === null ? x.tur : x.ek));
  const gorevler = async (id: string) => (await sahip().sorgu<{ tur: string }>(
    "SELECT DISTINCT tur FROM bildirim_kaydi WHERE tekil_anahtar LIKE '%' || $1 || '%' AND yapildi IS NULL ORDER BY tur", [id])).map((x) => x.tur);

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_onay_kaldirma');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(PLANLAMA_ONAYI_ISTENMEZ);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await giris('yonetici');
    for (const [ad, rol] of [['satinalma', 'satin_alma'], ['satinalma2', 'satin_alma'], ['mudur', 'mudur'], ['mudur2', 'mudur'], ['talep', 'kalite'], ['baska', 'kalite'], ['vekil', 'planlama_proje']] as const) await rolluKisi(ad, rol);
    for (const [ad, id] of [['ORN Tedarik A', 'a'], ['ORN Tedarik B', 'b']] as const) {
      const f = tamam<{ firma: { id: number } }>(await istek('yonetici', 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma.id;
      tamam(await istek('satinalma', 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      if (id === 'a') firmaA = f; else firmaB = f;
    }
    tamam(await istek('yonetici', 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    const kartAc = async (kimlik: string, kayit: object, anahtar: string | null) => {
      tamam(await istek('yonetici', 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, {
        kayit: { id: kimlik, ...kayit, onay: { durum: 'aktif' } }, ozet: { benzersiz_anahtar: anahtar, mukerrer_gerekcesi: null }, surum: null }));
      return (await sahip().tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.no;
    };
    const cubuk = (no: string, d: number) => ({ tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d, l: 1000 }, com: { kod: `HM-SOK-${no}`, ad: `ORN çubuk ${String(d)}`, birim: 'adet' } });
    kart.a = await kartAc('sa-ok-1', cubuk('00001', 20), 'hammadde|satin-alma|sa-ok-1');
    kart.b = await kartAc('sa-ok-2', cubuk('00002', 30), 'hammadde|satin-alma|sa-ok-2');
    kart.hizmet = await kartAc('sa-ok-h', { tur: 'hizmet', com: { kod: 'HZ-SOK-00001', ad: 'ORN ısıl işlem', birim: 'adet' }, g: { kat: 'fason', yon: 'Alınan', cesit: 'Isıl işlem' } }, null);
    kart.saatlik = await kartAc('sa-ok-saat', { tur: 'hizmet', com: { kod: 'HZ-SOK-00002', ad: 'ORN saatlik işlem', birim: 'saat' }, g: { kat: 'fason', yon: 'Alınan', cesit: 'Isıl işlem' } }, null);
    tipId = (await sahip().tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    const im = (await sahip().tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNOK', 'ORN merkez') RETURNING id"))!;
    istasyonId = (await sahip().tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ORNOK1', 'ORN istasyon', $1, true) RETURNING id", [im.id]))!.id;
    await sahip().sorgu(`INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id)
      VALUES ($1, $2, 'satin-alma.onayla', '2020-01-01', '2099-12-31', $1)`, [kisi.mudur, kisi.vekil]);
    await ayar('dort-goz', true);
    await ayar('talep-onayi', true);
  });
  after(async () => { await ortam?.kaldir(); });
  const emirAc = async (): Promise<number> => (await sahip().tek<{ id: number }>(
    `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, malzeme_no) VALUES ('ORN-P', 'ORN parça', 12, $1, $2, 'planli', $3) RETURNING id`,
    [istasyonId, yoneticiId, kart.a]))!.id;

  test('T1: onaylı talebin onayı kaldırılır, her alanı değişir, yeniden onaya gider ve onaylanınca satın almaya döner', async () => {
    const id = await onayli();
    const e = await emirAc();
    hata(await duzenle('satinalma', id), 422, ILETILER.talepDuzenlenmez);
    assert.deepEqual((await satir('satinalma', id)).onayKaldirma, { neden: null, fiyatOnayi: false });
    const kalkan = tamam<Talep>(await kaldir(id));
    assert.deepEqual([kalkan.durum, await defter(id)], ['talep_onayda', ['gonder', 'onay', 'kaldirma']]);
    const s = await satir('talep', id);
    assert.deepEqual([s.statu, s.duzenlenebilir, s.talepOnayiReddi, s.onayiKaldirildi?.gerekce, s.onayiKaldirildi?.kisiAdi, s.onayiKaldirildi?.kaydedildi],
      ['onayi_kaldirildi', true, null, 'ORN ölçü yanlış', 'Deneme satinalma', false]);
    const r = tamam<Talebim>(await duzenle('satinalma', id, { 0: { malzemeNo: kart.b, miktar: '7', aciklama: 'ORN yeni', ihtiyacTarihi: '2026-12-28' }, 1: null }, {
      baslik: 'ORN yeni başlık', birim: null, talepEdenKisiId: kisi.baska, oncelik: 'acil', ihtiyacTarihi: '2026-12-29', uretimEmriId: e, projeId: null, aciklama: 'ORN yeni not', kategori: 'Sarf',
    }, [{ id: null, ...yeniKalem(kart.a, '3') }, { id: null, malzemeNo: null, ad: 'ORN eldiven', birim: 'çift', miktar: '2', aciklama: '' }]));
    assert.equal(r.onayiKaldirildi?.kaydedildi, true);
    const t = await oku(id);
    assert.deepEqual([t.baslik, t.talepEdenKisiId, t.oncelik, t.ihtiyacTarihi, t.uretimEmriId, t.notlar, t.kategori],
      ['ORN yeni başlık', kisi.baska, 'acil', '2026-12-28', e, 'ORN yeni not', 'Sarf']);
    assert.deepEqual(t.kalemler.map((x) => [x.ad, x.miktar, x.birim, x.ozellik]), [['ORN çubuk 30', '7', 'adet', 'ORN yeni'], ['ORN çubuk 20', '3', 'adet', ''], ['ORN eldiven', '2', 'çift', '']]);
    assert.deepEqual((await satir('yonetici', id)).kalemler.map((x) => x.ihtiyacTarihi), ['2026-12-28', '2026-12-29', '2026-12-29']);
    // Başka ekranlar ve geçmiş de kaldırmayı yazar; gerekçeyi satın alma ve sahibi okur.
    assert.deepEqual([...new Set((await emirTedarikDurumlari(sahip(), [e], [])).map((x) => x.talepDurumu))], ['onayi_kaldirildi']);
    assert.deepEqual((await talepAra(sahip(), { sade: 'orn yeni baslik', icindeDeseni: '%orn yeni baslik%', basDeseni: 'orn yeni baslik%', sinir: 5 }, null)).map((x) => [x.id, x.durum]), [[id, 'onayi_kaldirildi']]);
    const gecmis = async (kim: string) => tamam<TalepSureci>(await istek(kim, 'GET', `/satin-alma-taleplerim/${id}/surec`)).gecmis.filter((x) => x.olay === 'onay_kaldirildi').map((x) => [x.kisiAdi, x.ayrinti]);
    assert.deepEqual([await gecmis('satinalma'), await gecmis('talep')], [[['Deneme satinalma', 'ORN ölçü yanlış']], [['Deneme satinalma', 'ORN ölçü yanlış']]]);
    hata(await karar('mudur', id), 422, ILETILER.talepOnayiSirasi);
    const g = tamam<Talep>(await komut('satinalma', id, 'onaya-gonder'));
    assert.deepEqual([g.durum, await defter(id)], ['talep_onayda', ['gonder', 'onay', 'kaldirma', 'duzenleme', 'gonder']]);
    hata(await duzenle('satinalma', id), 422, ILETILER.talebimDuzenlenmez);
    assert.equal(tamam<Talep>(await karar('mudur', id)).durum, 'taslak');
  });

  test('T1: "Kaydet ve yeniden onaya gönder" tek istektir; sahibi de düzenler ama talep edeni değiştiremez', async () => {
    const id = await onayli();
    tamam(await kaldir(id));
    hata(await duzenle('talep', id, {}, { talepEdenKisiId: kisi.baska }), 403, ILETILER.talepEdenDegismez);
    hata(await duzenle('baska', id), 403, ILETILER.talebimSahibiDegil);
    const r = tamam<Talebim>(await duzenle('talep', id, { 0: { miktar: '11' } }, { gonder: true }));
    assert.deepEqual([r.statu, r.kalemler[0]!.miktar, await defter(id)], ['onay_bekliyor', '11', ['gonder', 'onay', 'kaldirma', 'duzenleme', 'gonder']]);
  });

  test('talep edenin aranması yalnız satın almada; sicil ve pasif kişi dönmez. Bölüm listesi formun önerisinde gelir', async () => {
    const pasif = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme pasif', kullaniciAdi: 'pasif', parola: PAROLA }));
    await sahip().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [pasif]);
    await sahip().sorgu("UPDATE kisi SET sicil_no = 'ORN-S-1' WHERE id = $1", [kisi.talep]);
    const ara = (kim: string) => istek(kim, 'GET', '/satin-alma-talepleri/talep-eden-ara?q=deneme');
    const { sonuclar } = tamam<{ sonuclar: { id: number; kod: string }[] }>(await ara('satinalma'));
    assert.ok(sonuclar.some((x) => x.id === kisi.talep));
    assert.ok(!sonuclar.some((x) => x.id === pasif));
    assert.ok(sonuclar.every((x) => x.kod === ''));
    hata(await ara('talep'), 403);
    assert.ok(Array.isArray(tamam<{ birimler: string[] }>(await istek('talep', 'GET', '/satin-alma-talepleri/kategori-secenekleri')).birimler));
  });

  test('T2, B13: teklifli talepte değişen kalemin fiyatı işaretlenir, ötekininki kalır; onaydan sonra değerlendirmeye döner; fiyat yenilenmeden seçilemez', async () => {
    const { id, k1, a, b } = await teklifli();
    tamam(await kaldir(id));
    tamam(await duzenle('satinalma', id, { 0: { miktar: '20' } }, { gonder: true }));
    assert.deepEqual(await isaretler(id), ['fiyat', null, 'fiyat', null]);
    // Yeniden onayda ret: teklifli talep yine düzenlenir ve gönderilir; teklif, istek ve karar değişmez.
    tamam(await karar('mudur', id, 'ret'));
    assert.equal((await satir('talep', id)).talepOnayiReddi, 'ORN ret');
    hata(await kaydet('satinalma', await oku(id), { teklifler: [] }), 422, ILETILER.talepOnayinda);
    tamam(await duzenle('talep', id, { 0: { miktar: '21' } }, { gonder: true }));
    assert.equal(tamam<Talep>(await karar('mudur', id)).durum, 'degerlendirme');
    const t = await oku(id);
    hata(await kaydet('satinalma', t, { durum: 'onayda', karar: tekKarar(a) }), 422, ILETILER.degisenKalemSecilemez('ORN çubuk 20'));
    // İlgisiz kayıt işareti düşürmez, istemcinin işaretsiz göndermesi de.
    const isaretsiz = t.teklifler.map((q) => ({ ...q, fiyatlar: q.fiyatlar.map(({ talepDegisimi: _d, ...f }) => f) }));
    const s1 = tamam<Talep>(await kaydet('satinalma', t, { notlar: 'ORN ilgisiz', teklifler: isaretsiz }));
    assert.deepEqual(await isaretler(id), ['fiyat', null, 'fiyat', null]);
    // Fiyatı yenilenen satırda kalkar.
    const s2 = tamam<Talep>(await kaydet('satinalma', s1, { teklifler: s1.teklifler.map((q) => (q.id !== a ? q : { ...q, fiyatlar: q.fiyatlar.map((f) => (f.kalemId === k1 ? { ...f, birimFiyat: '9' } : f)) })) }));
    assert.deepEqual(await isaretler(id), [null, null, 'fiyat', null]);
    hata(await istek('talep', 'POST', `/satin-alma-talepleri/${id}/teklifler/${b}/fiyat-gecerli`, { kalemIdleri: [k1], surum: s2.surum }), 403);
    const s3 = tamam<Talep>(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/teklifler/${b}/fiyat-gecerli`, { kalemIdleri: [k1], surum: s2.surum }));
    assert.deepEqual(await isaretler(id), [null, null, null, null]);
    const iz = s3.hareketler.at(-1)!;
    assert.deepEqual([iz.metin, iz.kisiAdi], ['Eski fiyat geçerli: ORN Tedarik B, ORN çubuk 20', 'Deneme satinalma']);
    hata(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/teklifler/${b}/fiyat-gecerli`, { kalemIdleri: [k1], surum: s3.surum }), 422, ILETILER.fiyatGecerliYok);
    assert.equal(tamam<Talep>(await kaydet('satinalma', s3, { durum: 'onayda', karar: tekKarar(a) })).durum, 'onayda');
  });

  test('T2: gitmiş istekte değişen ve yeni kalem yeniden gönderilecek olur; değişmeyenin gönderim günü kalır', async () => {
    const { id, k1, k2 } = await teklifli();
    tamam(await kaldir(id));
    tamam(await duzenle('satinalma', id, { 0: { aciklama: 'ORN başka' } }, {}, [{ id: null, ...yeniKalem(kart.a, '1') }]));
    const yeni = (await oku(id)).kalemler[2]!.id;
    const gonderim = new Map((await sahip().sorgu<{ k: string; g: string | null }>(
      "SELECT kalem_id AS k, to_char(gonderim, 'YYYY-MM-DD') AS g FROM satin_alma_teklif_istegi_kalemi WHERE talep_id = $1 AND firma_id = $2", [id, firmaA])).map((x) => [x.k, x.g]));
    assert.deepEqual([gonderim.get(k1), gonderim.get(k2), gonderim.get(yeni)], [null, '2026-11-01', null]);
    assert.ok((await oku(id)).hareketler.some((h) => h.metin === 'Yeniden gönderilecek: ORN çubuk 20 (ilk gönderim 01.11.2026), ORN çubuk 20 (yeni kalem)'), JSON.stringify((await oku(id)).hareketler));
  });

  test('T3: fiyat onayı verilmiş talepte karar durur, yeniden fiyat onayı ister; sipariş görevi kapanır', async () => {
    const { id, a } = await teklifli();
    await kararla(id, a, true);
    assert.ok((await gorevler(id)).includes('satin-alma.siparis-bekliyor'));
    const kurlar = async () => (await sahip().sorgu<{ kilit: boolean; kur: number }>(
      'SELECT kur_kilidi IS NOT NULL AS kilit, (SELECT count(*)::int FROM satin_alma_sabit_kur s WHERE s.talep_id = k.talep_id) AS kur FROM satin_alma_karar k WHERE talep_id = $1', [id]))[0]!;
    assert.deepEqual([(await kurlar()).kilit, (await kurlar()).kur > 0], [true, true]);
    assert.deepEqual((await satir('satinalma', id)).onayKaldirma, { neden: null, fiyatOnayi: true });
    tamam(await kaldir(id));
    assert.deepEqual(await kurlar(), { kilit: false, kur: 0 }, 'yeni fiyat onayı kuru yeniden sabitler');
    assert.deepEqual((await gorevler(id)).filter((x) => x.endsWith('-bekliyor')), []);
    tamam(await komut('satinalma', id, 'onaya-gonder'));
    const t = tamam<Talep>(await karar('mudur', id));
    assert.deepEqual([t.durum, t.karar?.teklifId, t.karar?.sabitKurlar], ['degerlendirme', a, []]);
    assert.notEqual((await kaydet('satinalma', t, { durum: 'siparis_verildi' })).statusCode, 200, 'eski fiyat onayıyla sipariş verilmez');
    const o = tamam<Talep>(await kaydet('satinalma', t, { durum: 'onayda' }));
    assert.equal(o.durum, 'onayda');
  });

  test('T3: fiyat onayı beklerken kaldırılınca onaylayanın görevi kapanır', async () => {
    const { id, a } = await teklifli();
    await kararla(id, a, false);
    assert.ok((await gorevler(id)).includes('satin-alma.talep-onay-bekliyor'));
    tamam(await kaldir(id));
    assert.ok(!(await gorevler(id)).includes('satin-alma.talep-onay-bekliyor'));
  });

  const siparisGovdesi = (a: string, k: [string, string][]) => ({
    siparisler: [{ teklifId: a, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '', tedarikciGerekcesi: 'ORN tek kaynak' }],
    paylar: k.map(([kalemId, miktar], i) => ({ kalemId, teklifId: a, miktar, birimFiyat: i === 0 ? '10' : '5', beklenenTeslim: null, notlar: '' })), gerekce: '',
  });
  test('T4, B16: siparişi verilmiş talepte kaldırılamaz, nedeni yazar; siparişi düzenlemeye açılınca kaldırılır ve yeniden siparişe gider', async () => {
    const { id, k1, k2, a } = await teklifli();
    await kararla(id, a, true);
    const sg = siparisGovdesi(a, [[k1, '10'], [k2, '4']]);
    assert.equal(tamam<Talep>(await komut('satinalma', id, 'siparis-ver', sg)).durum, 'siparis_verildi');
    assert.equal((await satir('satinalma', id)).onayKaldirma?.neden, ILETILER.onayKaldirmaSiparis);
    hata(await kaldir(id), 422, ILETILER.onayKaldirmaSiparis);
    assert.equal((await oku(id)).durum, 'siparis_verildi');
    const d = await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/duzenlemeye-ac`, { gerekce: 'ORN düzelt', surum: await surum(id) });
    tamam(d);
    tamam(await kaldir(id));
    tamam(await duzenle('satinalma', id, { 1: { miktar: '5' } }, { gonder: true }));
    assert.equal(tamam<Talep>(await karar('mudur', id)).durum, 'degerlendirme');
  });

  test('5047 onaylayan: talepte yalnız yürürlükteki onay; bekleyen, reddedilen ve onayı kaldırılan talepte ad yok, yeniden onayda sonuncu; vekalet yazar', async () => {
    const onaylayan = async (kim = 'satinalma') => { const x = await satir(kim, id); return [x.statu, ...(x.onaylar ?? []).map((o) => o.ad)]; };
    const id = await hizliAc();
    assert.deepEqual(await onaylayan(), ['onay_bekliyor']);
    tamam(await karar('mudur', id));
    assert.deepEqual(await onaylayan(), ['satin_almada', 'Deneme mudur']);
    const [o] = (await satir('talep', id)).onaylar!;
    assert.deepEqual({ ...o, zaman: null }, { ad: 'Deneme mudur', zaman: null, vekaleten: null, ne: null }, 'talebin sahibi de görür; not ve gerekçe gelmez');
    tamam(await kaldir(id));
    assert.deepEqual(await onaylayan(), ['onayi_kaldirildi']);
    tamam(await duzenle('satinalma', id, { 1: { miktar: '5' } }));
    assert.deepEqual(await onaylayan(), ['onayi_kaldirildi']);
    tamam(await komut('satinalma', id, 'onaya-gonder'));
    assert.deepEqual(await onaylayan(), ['onay_bekliyor']);
    tamam(await istek('mudur2', 'POST', `/satin-alma-talepleri/${id}/talep-onayi`, { sonuc: 'ret', notlar: 'ORN ret', surum: await surum(id) }));
    assert.deepEqual((await onaylayan()).slice(1), []);
    tamam(await komut('satinalma', id, 'onaya-gonder'));
    tamam(await karar('vekil', id));
    const son = (await satir('satinalma', id)).onaylar!;
    assert.deepEqual(son.map((x) => [x.ad, x.vekaleten]), [['Deneme vekil', 'Deneme mudur']]);
  });

  test('5047 onaylayan: siparişte onay bugünkü karara aittir; düzenlemeye açılıp yeniden kurulan kararda önceki onay görünmez', async () => {
    const { id, k1, k2, a } = await teklifli();
    const onaylar = async () => (await oku(id)).siparisOnaylari!.map((x) => [x.teklifId, ...x.onaylar.map((o) => o.ad)]);
    assert.deepEqual(await onaylar(), []);
    await kararla(id, a, false);
    assert.deepEqual(await onaylar(), [], 'seçim onay bekliyor');
    await kaydet('mudur', await oku(id), { onaylar: [...(await oku(id)).onaylar, { ...onayKaydi, id: randomUUID() }] });
    assert.deepEqual(await onaylar(), [[a, 'Deneme mudur']], 'onaylanmış, siparişi verilmemiş');
    const verilen = tamam<Talep>(await komut('satinalma', id, 'siparis-ver', siparisGovdesi(a, [[k1, '10'], [k2, '4']])));
    assert.deepEqual(verilen.siparisOnaylari!.map((x) => x.onaylar.map((o) => o.ad)), [['Deneme mudur']], 'yazma cevabı da taşır, liste yeniden yüklenmeden doğrudur');
    tamam(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/duzenlemeye-ac`, { gerekce: 'ORN düzelt', surum: await surum(id) }));
    await kararla(id, a, false);
    assert.deepEqual(await onaylar(), [], 'son kayıt onay olsa da yeni kararın onayı değildir');
    tamam(await kaydet('mudur2', await oku(id), { onaylar: [...(await oku(id)).onaylar, { ...onayKaydi, id: randomUUID() }] }));
    assert.deepEqual(await onaylar(), [[a, 'Deneme mudur2']]);
    // Taleplerim satırı bu alanı hiç kurmaz; süzgeç tek kaydın görünümündedir, alan dolu kayıtta ölçülür.
    const tam = await oku(id);
    assert.equal(tam.siparisOnaylari!.length, 1);
    assert.equal('siparisOnaylari' in talepEdenGorunumu(tam, kisi.talep!), false, 'talep eden onaylayanı görmez');
  });

  test('T6: kaldırma yalnız kendi yetkisiyle; sahibi, vekil ve yetkisiz kaldıramaz, tuş gelmez', async () => {
    const id = await onayli();
    for (const kim of ['talep', 'baska', 'vekil']) {
      assert.equal((await kaldir(id, kim)).statusCode, 403, kim);
      assert.equal((await satir(kim, id)).onayKaldirma, undefined, kim);
    }
    assert.equal((await defter(id)).length, 2);
    assert.equal((await komut('satinalma', id, 'onayi-kaldir', { gerekce: ' ' })).statusCode, 400, 'gerekçe zorunlu');
    tamam(await kaldir(id, 'mudur'));
    hata(await kaldir(id), 422, ILETILER.onayKaldirilamaz);
  });

  test('T7: eş zamanlı kaldırmada tek kayıt; eski sürümle teklif, düzenleme ve onay 409', async () => {
    const { id, a } = await teklifli();
    const eski = await oku(id);
    const eskiGovde = await tamGovde(id);
    const g = { surum: eski.surum, gerekce: 'ORN aynı anda' };
    const durumlar = (await Promise.all(['satinalma', 'mudur'].map((kim) => istek(kim, 'POST', `/satin-alma-talepleri/${id}/onayi-kaldir`, g)))).map((r) => r.statusCode).sort();
    assert.deepEqual([durumlar, (await defter(id)).filter((x) => x === 'kaldirma').length], [[200, 409], 1]);
    assert.notEqual((await kaydet('satinalma', eski, { durum: 'onayda', karar: tekKarar(a) })).statusCode, 200);
    hata(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/talebimi-duzenle`, eskiGovde), 409);
    assert.equal((await oku(id)).durum, 'talep_onayda');
  });

  test('T8: onayı kalkmış talepte teklif, istek, seçim, sipariş, firma, belge ve form uçları kapalı', async () => {
    const { id, k1, k2, a } = await teklifli();
    await kararla(id, a, true);
    tamam(await kaldir(id));
    const t = await oku(id);
    for (const ek of [{ teklifler: [] }, { teklifIstekleri: [] }, { karar: null }]) hata(await kaydet('satinalma', t, ek), 422, ILETILER.talepOnayinda);
    for (const durum of ['teklif_isteniyor', 'degerlendirme', 'onayda', 'siparis_verildi', 'taslak']) assert.equal((await kaydet('satinalma', t, { durum })).statusCode, 422, durum);
    hata(await komut('satinalma', id, 'siparis-ver', siparisGovdesi(a, [[k1, '10'], [k2, '4']])), 422, ILETILER.talepKalkmisOnay);
    hata(await istek('satinalma', 'GET', `/satin-alma-talepleri/${id}/belgeler/teklif-talebi/pdf?firmaId=${String(firmaA)}`), 409, ILETILER.talepKalkmisOnay);
    const eposta = tamam<{ belge: object | null }>(await istek('satinalma', 'GET', `/satin-alma-talepleri/${id}/belge-epostasi/teklif-talebi?firmaId=${String(firmaA)}`));
    assert.equal(eposta.belge, null, 'pencere açılır, form eklenmez');
    assert.equal((await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/teklifler/${a}/firma-bagla`, { firmaId: firmaB, surum: t.surum })).statusCode, 422);
    assert.equal((await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/parcali-onaya-gonder`, { ayrilanTalepId: randomUUID(), kalanKalemIdleri: [k2], karar: tekKarar(a), surum: t.surum })).statusCode, 422);
    hata(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/teklifler/${a}/fiyat-gecerli`, { kalemIdleri: [k1], surum: t.surum }), 422, ILETILER.talepKalkmisOnay);
    assert.equal((await oku(id)).surum, t.surum, 'hiçbiri yazmadı');
  });

  test('T9: ayar kapalıyken kaldırma yok, satın alma doğrudan düzenler; onayı kalkmışken kapanırsa gönderim talebi kaldığı yere döndürür', async () => {
    const { id } = await teklifli();
    const acik = await onayli();
    tamam(await kaldir(id));
    try {
      await ayar('talep-onayi', false);
      assert.equal((await satir('satinalma', acik)).onayKaldirma, undefined);
      hata(await kaldir(acik), 422, ILETILER.onayKaldirilamaz);
      tamam(await duzenle('satinalma', acik, { 0: { miktar: '12' } }));
      assert.equal((await oku(acik)).durum, 'taslak');
      assert.equal((await satir('talep', id)).onayiKaldirildi?.surdur, true);
      assert.equal(tamam<Talep>(await komut('talep', id, 'onaya-gonder')).durum, 'degerlendirme');
      assert.deepEqual(await defter(id), ['gonder', 'onay', 'kaldirma']);
    } finally { await ayar('talep-onayi', true); }
  });

  test('T10: onayı kalkmış talep iptal edilip geri alınınca yine onayı kaldırılmış döner', async () => {
    const { id } = await teklifli();
    tamam(await kaldir(id));
    tamam(await kaydet('satinalma', await oku(id), { durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
    tamam(await komut('satinalma', id, 'iptali-geri-al', { gerekce: 'ORN geri' }));
    const s = await satir('satinalma', id);
    assert.deepEqual([s.durum, s.statu, s.duzenlenebilir], ['talep_onayda', 'onayi_kaldirildi', true]);
  });

  test('T13: içeriği değiştiren onaylayamaz; dört göz kapalıyken onay işaretlenir; kaldıran değiştirmediyse onaylar', async () => {
    const id = await onayli();
    tamam(await kaldir(id, 'mudur'));
    tamam(await duzenle('yonetici', id, { 0: { miktar: '13' } }, { gonder: true }));
    hata(await karar('yonetici', id), 403, ILETILER.degistirenOnaylayamaz);
    const [degistiren, oteki] = [await satir('yonetici', id), await satir('mudur', id)];
    assert.deepEqual([degistiren.kendiOnaylayamaz, degistiren.degistirenOnaylayamaz, oteki.kendiOnaylayamaz ?? false, oteki.degistirenOnaylayamaz], [true, true, false, undefined]);
    assert.deepEqual([oteki.yenidenOnay?.kisiAdi, oteki.yenidenOnay?.gerekce], ['Deneme mudur', 'ORN ölçü yanlış']);
    tamam(await karar('mudur', id));
    assert.equal((await satir('mudur', id)).yenidenOnay, undefined);

    try {
      await ayar('dort-goz', false);
      const d = await onayli();
      tamam(await kaldir(d));
      tamam(await duzenle('yonetici', d, { 0: { miktar: '15' } }, { gonder: true }));
      assert.equal(tamam<Talep>(await karar('yonetici', d)).talepOnaylari?.at(-1)?.dortGozsuz, true);
    } finally { await ayar('dort-goz', true); }
  });

  test('T14: kart, uygulanacak malzeme ve termin değişimi; termin yalnız uyarıdır', async () => {
    const { id } = await teklifli();
    tamam(await kaldir(id));
    tamam(await duzenle('satinalma', id, { 0: { ihtiyacTarihi: '2026-12-25' } }));
    assert.deepEqual(await isaretler(id), ['termin', null, 'termin', null]);
    tamam(await duzenle('satinalma', id, { 1: { malzemeNo: kart.a } }));
    assert.deepEqual(await isaretler(id), ['termin', 'fiyat', 'termin', 'fiyat']);
    // Kart eskiye alınınca işaret kalmaz sayılmaz: firma arada değişen talebi görmüş olabilir.
    tamam(await duzenle('satinalma', id, { 1: { malzemeNo: kart.b } }));
    assert.deepEqual((await isaretler(id))[1], 'fiyat');
    hata(await duzenle('satinalma', id, { 0: { uygulananMalzemeNo: kart.b } }), 400, ILETILER.uygulananYalnizHizmette);

    const h = await onayli([yeniKalem(kart.hizmet, '2', { uygulananMalzemeNo: kart.a })], { tur: 'hizmet' });
    const t = await oku(h);
    const q = teklif(firmaA, 'ORN Tedarik A', [[t.kalemler[0]!.id, '10']]);
    tamam(await kaydet('satinalma', t, { durum: 'degerlendirme', teklifler: [q] }));
    tamam(await kaldir(h));
    assert.equal((await satir('satinalma', h)).duzenleme?.tur, 'hizmet');
    hata(await duzenle('satinalma', h, { 0: { uygulananMalzemeNo: kart.hizmet } }), 400, ILETILER.uygulananHizmet);
    const s = tamam<Talebim>(await duzenle('satinalma', h, { 0: { uygulananMalzemeNo: kart.b } }));
    assert.deepEqual([s.kalemler[0]!.uygulananMalzemeNo, await isaretler(h)], [kart.b, ['fiyat']]);
  });

  test('T14: termin uyarısı onaylı kararda da teklifin teslim süresi yenilenince kalkar', async () => {
    const o = await teklifli();
    tamam(await kaldir(o.id));
    tamam(await duzenle('satinalma', o.id, { 0: { ihtiyacTarihi: '2026-12-25' } }, { gonder: true }));
    tamam(await karar('mudur', o.id));
    const t = await kararla(o.id, o.a, true);
    assert.deepEqual([t.durum, await isaretler(o.id)], ['onayda', ['termin', null, 'termin', null]]);
    const yeni = tamam<Talep>(await kaydet('satinalma', t, { teklifler: t.teklifler.map((q) => (q.id === o.a ? { ...q, terminGun: 5 } : q)) }));
    assert.deepEqual([yeni.durum, yeni.teklifler[0]!.terminGun, await isaretler(o.id)], ['onayda', 5, [null, null, 'termin', null]]);
  });

  test('T14: çizim talebin içeriğidir; onaylıyken eklenmez, onay kalkınca eklenir ve bütün fiyatları işaretler; gitmiş çizim kaldırılmaz', async () => {
    const icerik = Buffer.from('%PDF-1.7\nORN deneme çizimi');
    const ozet = createHash('sha256').update(icerik).digest('hex');
    tamam(await istek('satinalma', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
    const { id } = await teklifli();
    const bagla = () => istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/cizim-bagla`, { ozet, dosyaAdi: 'orn-cizim.pdf' });
    hata(await bagla(), 422, ILETILER.onayliCizim);
    tamam(await kaldir(id));
    tamam(await bagla());
    assert.deepEqual([await isaretler(id), await defter(id)], [['fiyat', 'fiyat', 'fiyat', 'fiyat'], ['gonder', 'onay', 'kaldirma', 'duzenleme']]);
    tamam(await komut('satinalma', id, 'onaya-gonder'));
    hata(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/cizimler/${ozet}/kaldir`, {}), 422, ILETILER.talepOnayiDuzenleme);
    for (const kim of ['yonetici', 'satinalma']) hata(await istek(kim, 'POST', `/satin-alma-talepleri/${id}/cizim-bagla`, { ozet, dosyaAdi: 'orn-ikinci.pdf' }), 422, ILETILER.talepOnayiDuzenleme);
    tamam(await karar('mudur', id));
    const l = tamam<TalepCizimleriCevabi>(await istek('satinalma', 'GET', `/satin-alma-talepleri/${id}/cizimler`));
    assert.equal(l.cizimler[0]!.kaldirmaReddi, ILETILER.onayliCizim);
  });

  test('T14: ilk onayı bekleyen talebe açanı çizim ekler, onaylayanın eski ekranı düşer; başkası ekleyemez', async () => {
    const icerik = Buffer.from('%PDF-1.7\nORN açılış çizimi');
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const bagla = async (kim: string, id: string) => {
      tamam(await istek(kim, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
      return istek(kim, 'POST', `/satin-alma-talepleri/${id}/cizim-bagla`, { ozet, dosyaAdi: 'orn-acilis.pdf' });
    };
    const id = await hizliAc();
    const gorulen = await surum(id);
    hata(await bagla('satinalma', id), 422, ILETILER.talepOnayiDuzenleme);
    tamam(await bagla('talep', id));
    assert.deepEqual(await defter(id), ['gonder']);
    assert.equal((await istek('mudur', 'POST', `/satin-alma-talepleri/${id}/talep-onayi`, { sonuc: 'onay', notlar: '', surum: gorulen })).statusCode, 409);
    tamam(await karar('mudur', id));
  });

  test('onay beklerken güncellenen çizim talebi bekleyenlerden düşürmez: menü sayısı ve hatırlatma', async () => {
    const id = await hizliAc();
    const oku2 = () => vt().tx(async (db) => ({ sayi: (await menuSayilari(db)).onayda, son: (await hatirlatmaTalepleriOku(db)).find((x) => x.talepId === id)?.sonTalepOnayi?.tur }));
    const once = await oku2();
    assert.equal(once.son, 'gonder');
    await vt().tx((db) => talepOnayiEkle(db, id, 'ret', kisi.satinalma!, 'ORN çizim güncellendi', null, false, 'duzenleme'));
    assert.deepEqual([await oku2(), await defter(id)], [once, ['gonder', 'duzenleme']]);
    assert.equal((await satir('mudur', id)).statu, 'onay_bekliyor');
  });

  test('onaysız talebin içeriği genel kayıtla değişmez: bağlı kalem kilidi, talep eden ve düzenleyenin kaydı dolanılamaz; iptalde de', async () => {
    const id = await onayli();
    tamam(await kaldir(id));
    const t = await oku(id);
    const degisen = { kalemler: t.kalemler.map((x) => ({ ...x, miktar: '50' })) };
    hata(await kaydet('satinalma', t, degisen), 422, ILETILER.onaysizIcerik);
    hata(await kaydet('talep', t, { talepEdenKisiId: kisi.baska }), 422, ILETILER.onaysizIcerik);
    hata(await kaydet('satinalma', t, { ...degisen, durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }), 422, ILETILER.onaysizIcerik);
    const i = tamam<Talep>(await kaydet('satinalma', t, { durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
    hata(await kaydet('satinalma', i, degisen), 422, ILETILER.onaysizIcerik);
  });

  test('kaldırma gerekçesi yalnız sahibine ve satın almayı görene gider; kişi ve zaman herkese', async () => {
    const id = await onayli();
    tamam(await kaldir(id));
    const gerekce = async (alan: 'onayiKaldirildi' | 'yenidenOnay') => Promise.all(['talep', 'satinalma', 'mudur', 'baska'].map(async (kim) => (await satir(kim, id))[alan]?.gerekce));
    assert.deepEqual(await gerekce('onayiKaldirildi'), ['ORN ölçü yanlış', 'ORN ölçü yanlış', 'ORN ölçü yanlış', null]);
    tamam(await komut('satinalma', id, 'onaya-gonder'));
    assert.deepEqual(await gerekce('yenidenOnay'), ['ORN ölçü yanlış', 'ORN ölçü yanlış', 'ORN ölçü yanlış', null]);
    assert.equal((await satir('baska', id)).yenidenOnay?.kisiAdi, 'Deneme satinalma');
  });

  test('T2: alternatifli fiyatta kart değişince alternatif düşer ama fiyat yenilenmiş sayılmaz; kabul sınırı değişince de işaretlenir', async () => {
    for (const malzemeNo of [kart.b, kart.hizmet]) {
      const id = await onayli();
      const t = await oku(id);
      const [k1, k2] = t.kalemler.map((x) => x.id) as [string, string];
      const a = teklif(firmaA, 'ORN Tedarik A', []);
      tamam(await kaydet('satinalma', t, { durum: 'degerlendirme', teklifler: [{ ...a, fiyatlar: [
        { kalemId: k1, birimFiyat: '10', alternatif: { kalite: null, durum: null, yuzey: null, olcu: { d: 22, l: 1000 } } }, { kalemId: k2, birimFiyat: '5' }] }] }));
      tamam(await kaldir(id));
      tamam(await duzenle('satinalma', id, { 0: { malzemeNo } }, { gonder: true }));
      assert.deepEqual(await isaretler(id), ['fiyat', null]);
      tamam(await karar('mudur', id));
      assert.equal((await kaydet('satinalma', await oku(id), { durum: 'onayda', karar: tekKarar(a.id) })).statusCode, 422, 'eski fiyat onaya gitmez');
    }
    const { id } = await teklifli();
    tamam(await kaldir(id));
    tamam(await duzenle('satinalma', id, { 0: { kabul: { yalnizAyni: true } } }));
    assert.deepEqual(await isaretler(id), ['fiyat', null, 'fiyat', null]);
  });

  test('siparişte bölünen ya da azalan miktar talep değişikliği sayılmaz', async () => {
    const { id, k1, k2, a, b } = await teklifli();
    const t = await oku(id);
    const s = tamam<Talep>(await kaydet('satinalma', t, { durum: 'onayda', karar: tekKarar(a) }));
    tamam(await kaydet('mudur', s, { onaylar: [...s.onaylar, { ...onayKaydi, id: randomUUID() }] }));
    const g = siparisGovdesi(a, [[k1, '6'], [k2, '4']]);
    tamam(await komut('satinalma', id, 'siparis-ver', { ...g, siparisler: [...g.siparisler, { ...g.siparisler[0]!, teklifId: b }],
      paylar: [...g.paylar, { ...g.paylar[0]!, teklifId: b, miktar: '4', birimFiyat: '12' }], gerekce: 'ORN bölündü' }));
    assert.ok((await isaretler(id)).every((x) => x === null));
    const az = await teklifli();
    await kararla(az.id, az.a, true);
    tamam(await komut('satinalma', az.id, 'siparis-ver', { ...siparisGovdesi(az.a, [[az.k1, '8'], [az.k2, '4']]), gerekce: 'ORN azaldı' }));
    assert.ok((await isaretler(az.id)).every((x) => x === null), 'sipariş verilmeyen firmanın fiyatı da işaretlenmez');
  });

  test('T19: fiyatı onaylı talebin onayı kalkınca plana gelişi düşer ve bildirilir', async () => {
    const { id, a } = await teklifli();
    await kararla(id, a, true);
    const gelir = async () => (await onayliTalepGelisleri(vt(), [kart.a!], '2026-11-10')).get(kart.a!)?.some((x) => x.siparisNo === no) ?? false;
    const { no } = await oku(id);
    assert.equal(await gelir(), true);
    const bildirilen: number[] = [];
    const birak = terminDinle(async (_db, o) => { bildirilen.push(...o.malzemeNolar); });
    try { tamam(await kaldir(id)); } finally { birak(); }
    assert.equal(await gelir(), false);
    assert.ok(bildirilen.includes(kart.a!));
  });

  test('içeriği düzenleyen kişi kararı veren olmaz: seçili kalem silinse de seçen satın almacı kayıtlı kalır', async () => {
    const { id, k1, k2, a } = await teklifli();
    const secilen = tamam<Talep>(await kaydet('satinalma', await oku(id), { durum: 'onayda', karar: { ...tekKarar(a), mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: k1, teklifId: a }, { kalemId: k2, teklifId: a }] } }));
    const veren = secilen.karar?.kararVerenKisiId ?? null;
    assert.notEqual(veren, null);
    tamam(await kaldir(id));
    tamam(await duzenle('talep', id, { 0: null }));
    const t = await oku(id);
    assert.deepEqual([t.karar?.bolunme.map((x) => x.kalemId), t.karar?.kararVerenKisiId], [[k2], veren]);
  });

  test('B14: kararda seçili kalem silinir, yeni kalem eklenir: karar ve istek tutarlı kalır, fiyatsız kalemle onaya gidilmez', async () => {
    const { id, k1, k2, a } = await teklifli();
    const t0 = await oku(id);
    await kaydet('satinalma', t0, { durum: 'onayda', karar: { ...tekKarar(a), mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: k1, teklifId: a }, { kalemId: k2, teklifId: a }] } });
    tamam(await kaldir(id));
    tamam(await duzenle('satinalma', id, { 0: null }, { gonder: true }, [{ id: null, ...yeniKalem(kart.a, '3') }]));
    const t = tamam<Talep>(await karar('mudur', id));
    assert.deepEqual([t.kalemler.length, t.karar?.bolunme.map((x) => x.kalemId), t.teklifler.map((q) => q.fiyatlar.length)], [2, [k2], [1, 1]]);
    hata(await kaydet('satinalma', t, { durum: 'onayda' }), 422, ILETILER.fiyatsizKalemOnayda('ORN çubuk 20'));
  });

  test('T15: Logo\'ya gitmemiş fiş kuyruktan çıkar, gitmiş fişte kaldırılamaz', async () => {
    const id = await onayli();
    await sahip().sorgu("UPDATE satin_alma_talep SET logo_gonderim_durumu = 'bekliyor' WHERE id = $1", [id]);
    tamam(await kaldir(id));
    assert.equal((await sahip().tek<{ d: string | null }>('SELECT logo_gonderim_durumu AS d FROM satin_alma_talep WHERE id = $1', [id]))!.d, null);
    const giden = await onayli();
    await sahip().sorgu("UPDATE satin_alma_talep SET logo_gonderim_durumu = 'gonderildi', logo_kayit_no = '991' WHERE id = $1", [giden]);
    assert.equal((await satir('satinalma', giden)).onayKaldirma?.neden, ILETILER.onayKaldirmaLogo);
    hata(await kaldir(giden), 422, ILETILER.onayKaldirmaLogo);
  });

  test('T15: onayı kaldırılıp fiyatı yeniden onaylanan talebin fişi kuyruğa yeniden girer; yoldaki fiş eski içerikle gittiyse geçmişe yazılır', async () => {
    const { id, a } = await teklifli();
    const kuyruk = async () => (await sahip().tek<{ d: string | null }>('SELECT logo_gonderim_durumu AS d FROM satin_alma_talep WHERE id = $1', [id]))!.d;
    await kararla(id, a, true);
    assert.equal(await kuyruk(), 'bekliyor');
    tamam(await kaldir(id));
    assert.equal(await kuyruk(), null);
    tamam(await komut('satinalma', id, 'onaya-gonder'));
    tamam(await karar('mudur', id));
    await kararla(id, a, true);
    assert.equal(await kuyruk(), 'bekliyor');
    tamam(await kaldir(id));
    const { no } = (await sahip().tek<{ no: number }>('SELECT sayi_id AS no FROM satin_alma_talep WHERE id = $1', [id]))!;
    await vt().tx((db) => talepLogoSonucu(db, no, { kayitNo: '992', satirlar: [] }));
    assert.ok((await oku(id)).hareketler.some((x) => x.metin === 'Logo fişi (992) onay kaldırılmadan önceki içerikle gitti'));
  });

  test('T16: onay bekleyen sipariş önerisi varken kaldırılamaz', async () => {
    const { id, k1, k2, a } = await teklifli();
    await kararla(id, a, true);
    const g = siparisGovdesi(a, [[k1, '10'], [k2, '4']]);
    g.paylar[0]!.birimFiyat = '15';
    assert.ok(tamam<Talep>(await komut('satinalma', id, 'siparis-ver', { ...g, gerekce: 'ORN zam' })).siparisOnerisi);
    hata(await kaldir(id), 422, ILETILER.onayKaldirmaOneri);
  });

  test('B17: fiyat görmeyen sahibi kalem siler ve ekler; öteki kalemin fiyatı aynı kalır', async () => {
    const { id, k2 } = await teklifli();
    tamam(await kaldir(id));
    tamam(await duzenle('talep', id, { 0: null }, {}, [{ id: null, ...yeniKalem(kart.a, '1') }]));
    const t = await oku(id);
    assert.deepEqual(t.teklifler.map((q) => q.fiyatlar.map((f) => [f.kalemId, f.birimFiyat, f.talepDegisimi])), [[[k2, '5', undefined]], [[k2, '6', undefined]]]);
    assert.equal(t.teklifIstekleri.length, 2);
  });

  test('T18: onaylı talebin miktarı genel kayıtla değişmez; kart bekleyen kaleme kart bağlanır, not yazılır', async () => {
    const id = await onayli([{ malzemeNo: null, ad: 'ORN serbest', birim: 'adet', miktar: '2', aciklama: '' }]);
    const t = await oku(id);
    hata(await kaydet('satinalma', t, { kalemler: t.kalemler.map((x) => ({ ...x, miktar: '3' })) }), 422, ILETILER.onayliIcerik);
    hata(await kaydet('satinalma', t, { kalemler: [...t.kalemler, { ...t.kalemler[0]!, id: randomUUID() }] }), 422, ILETILER.onayliIcerik);
    const katalogId = tamam<{ id: string }>(await istek('satinalma', 'POST', '/satin-alma-katalogu/kaydet', { id: (await sahip().tek<{ id: string }>('SELECT id FROM satin_alma_katalog WHERE malzeme_no = $1', [kart.a]))?.id ?? randomUUID(),
      malzemeNo: kart.a, ozellik: '', notlar: '', takmaAdlari: [], surum: (await sahip().tek<{ surum: number }>('SELECT surum FROM satin_alma_katalog WHERE malzeme_no = $1', [kart.a]))?.surum ?? null })).id;
    tamam(await kaydet('satinalma', t, { notlar: 'ORN not', kalemler: t.kalemler.map((x) => ({ ...x, katalogId, ad: 'ORN çubuk 20' })) }));
  });

  test('T18: parçalı onayda ayrılan talep onaylı kalır, içeriği onaysız değişmez', async () => {
    const { id, k2, a } = await teklifli();
    const t = await oku(id);
    const r = tamam<{ ayrilan: Talep }>(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/parcali-onaya-gonder`, { ayrilanTalepId: randomUUID(), kalanKalemIdleri: [k2], karar: tekKarar(a), surum: t.surum }));
    assert.deepEqual(await defter(r.ayrilan.id), ['gonder', 'onay']);
    hata(await duzenle('satinalma', r.ayrilan.id), 422, ILETILER.talepDuzenlenmez);
    assert.equal((await satir('satinalma', r.ayrilan.id)).onayKaldirma?.neden, null);
  });

  test('B18: onayı kalkmış talep onay sayacına ve onaycının görevine düşmez', async () => {
    const id = await onayli();
    const once = tamam<Record<string, number | null>>(await istek('mudur', 'GET', '/satin-alma-menu-sayaclari'));
    tamam(await kaldir(id));
    assert.deepEqual(tamam<Record<string, number | null>>(await istek('mudur', 'GET', '/satin-alma-menu-sayaclari')), once);
    assert.ok(!(await gorevler(id)).includes('satin-alma.talep-onay-bekliyor'));
    const haber = await sahip().sorgu<{ kisi: number; baslik: string }>("SELECT kisi_id AS kisi, baslik FROM bildirim_kaydi WHERE tur = 'satin-alma.talep-reddedildi' AND tekil_anahtar LIKE '%' || $1 || '%' ORDER BY kisi_id", [id]);
    assert.deepEqual(haber.map((x) => x.kisi).sort((x, y) => x - y), [kisi.talep, kisi.mudur].sort((x, y) => x! - y!));
    assert.match(haber[0]!.baslik, /^Onayı kaldırılan talep: /);
  });

  test('B19: açık güncelleme talebi varken onay kaldırılmaz', async () => {
    const { id } = await teklifli();
    const g = await tamGovde(id);
    tamam(await istek('talep', 'POST', `/satin-alma-talepleri/${id}/guncelleme-ac`, { ...g, tam: undefined, id: randomUUID() }));
    hata(await kaldir(id), 422, ILETILER.onayKaldirmaGuncelleme);
  });

  test('T5, T20: fason bağlı kalemin miktarı, parçası ve emri kilitli; silinen kalemin işi ön talebe döner ve bir kez bağlanır', async () => {
    const emirId = await emirAc();
    const isEmriId = (await sahip().tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id, termin_gun) VALUES ($1, 1, 30, $2, 'ORN fason', $3, 4) RETURNING id", [emirId, tipId, firmaA]))!.id;
    const fason = { malzemeNo: null, ad: 'ORN ısıl işlem', birim: 'adet', miktar: '12', aciklama: '', isEmriId, uygulananMalzemeNo: kart.a };
    const ac = () => istek('yonetici', 'POST', '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), tur: 'fason', ihtiyacTarihi: null, aciklama: '', uretimEmriId: emirId, kalemler: [fason] });
    const id = tamam<Talebim>(await ac()).id;
    tamam(await karar('mudur', id));
    tamam(await kaldir(id));
    const s = await satir('satinalma', id);
    assert.deepEqual([s.kalemler[0]!.kilit, s.duzenleme?.tur], ['fason', 'fason']);
    const kilit = /ORN ısıl işlem/;
    for (const ek of [{ miktar: '11' }, { uygulananMalzemeNo: kart.b }, { uretimEmriId: await emirAc() }]) {
      const r = await duzenle('satinalma', id, { 0: ek });
      hata(r, 400);
      assert.match(r.body, kilit);
    }
    tamam(await duzenle('satinalma', id, { 0: { aciklama: 'ORN not' } }, { uretimEmriId: null }));
    const b = await sahip().tek<{ e: number; i: number }>('SELECT coalesce(k.uretim_emri_id, t.uretim_emri_id) AS e, k.is_emri_id AS i FROM satin_alma_talep_kalemi k JOIN satin_alma_talep t ON t.id = k.talep_id WHERE t.id = $1', [id]);
    assert.deepEqual(b, { e: emirId, i: isEmriId }, 'talebin emri kaldırılsa da fason kalem adımının emrinde kalır');
    hata(await duzenle('satinalma', id, { 0: { malzemeNo: kart.hizmet, ad: '', birim: '', miktar: '3' } }, { uretimEmriId: null }), 400);
    tamam(await duzenle('satinalma', id, { 0: { malzemeNo: kart.saatlik, ad: '', birim: '', miktar: '3' } }, { uretimEmriId: null }));
    const saatKalemi = (await satir('satinalma', id)).kalemler[0]!;
    assert.deepEqual([saatKalemi.birim, Number(saatKalemi.miktar), saatKalemi.kilit], ['saat', 3, 'fason'], '5591: saatlik kartta miktar yazılır, iş bağı kalır');
    assert.deepEqual((await satir('satinalma', id)).duzenleme?.fasonAdetleri, { [saatKalemi.id!]: 12 }, 'form işin adedini bilir');
    // Risk R1: iki kayıtla adet değişemez.
    for (const donus of [{ malzemeNo: kart.hizmet, ad: '', birim: '' }, { malzemeNo: null, ad: 'ORN ısıl işlem', birim: 'adet' }]) {
      const r = await duzenle('satinalma', id, { 0: { ...donus, miktar: '99' } }, { uretimEmriId: null });
      hata(r, 400);
      assert.match(r.body, /12 adet/);
    }
    tamam(await duzenle('satinalma', id, { 0: { malzemeNo: kart.hizmet, ad: '', birim: '', miktar: '12' } }, { uretimEmriId: null }));
    hata(await duzenle('satinalma', id, { 0: { malzemeNo: kart.hizmet, ad: '', birim: '', miktar: '98' } }, { uretimEmriId: null }), 400);
    assert.notEqual((await ac()).statusCode, 200, 'bağlı iş ikinci talebe girmez');
    tamam(await duzenle('satinalma', id, { 0: null }, { uretimEmriId: null }, [{ id: null, ...yeniKalem(kart.a, '1') }]));
    assert.deepEqual((await Promise.all([ac(), ac()])).map((r) => r.statusCode === 200).sort(), [false, true], 'boşalan iş bir kez bağlanır');
  });
});
