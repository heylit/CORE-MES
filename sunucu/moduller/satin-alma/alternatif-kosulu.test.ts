import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, KabulZarfiCevabi, KalemZarflariCevabi, Talebim, Talep, TeklifAlternatifi } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { ILETILER } from './kurallar.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4280 D5: talep ve teklifte alternatif kartlarının koşulu kalemin emrine göre süzülür; "satın almada önerilsin" kartı satın almanın
// önerisi olarak teklif edilir, talep eden onaylayınca kalemin işaretlerine girer (karar a).
const PAROLA = 'dogru-parola-1';
const alt = (ek: Partial<TeklifAlternatifi> = {}): TeklifAlternatifi => ({ kalite: null, durum: null, yuzey: null, olcu: {}, ...ek });

describe('4280 D5: alternatif koşulu ve satın alma önerisi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', talep: '', sa: '', yabanci: '' };
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const post = (cerez: string, url: string, payload: unknown) =>
    app.inject({ method: 'POST', url: `/api${url}`, payload: payload as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const get = (cerez: string, url: string) => app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: cerez } });
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await ortam!.vt.tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    await ortam!.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
    });
    return giris(kullaniciAdi);
  }
  let kart = 0;
  const m = { bir: 0, iki: 0 };
  const e = { musterili: 0, siparissiz: 0 };
  const k = { mamul: 0, musteri: 0, onay: 0, oneriMamul: 0, oneri: 0 };
  const kosul = (kosullar: unknown[], onayGerekir = false) => ({ kosullar, ekIslem: null, onayGerekir, bitis: null, miktarSiniri: null });
  const mamulKosulu = (no: number) => ({ tur: 'mamul', mamulNo: no, firmaId: null, operasyon: null });
  const setAc = async (ad: string, tur: string, kullanimYerleri: string[], nitelikler: unknown[], ks: unknown): Promise<number> => {
    const r = await post(c.yonetici, '/malzeme-alternatifleri/setler/kaydet', { anaNo: kart, ad, tur, kullanimYerleri, notu: null, genisOnay: false, nitelikler, kosul: ks });
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as { id: number }).id;
  };

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('sa_alternatif_kosulu');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.talep = await rolluKisi('cam', 'cam');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    const s = ortam.sahip;
    await s.sorgu("INSERT INTO rol (kod, ad) VALUES ('sak_yabanci', 'Yabancı')");
    await s.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.malzemeler' FROM rol WHERE kod = 'sak_yabanci'");
    c.yabanci = await rolluKisi('yabanci', 'sak_yabanci');
    await s.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SAK-', 0) ON CONFLICT (onek) DO NOTHING");
    const kartAc = async (sira: number, tur: string, kayit: Record<string, unknown>) => (await s.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-SAK-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-sak-${String(sira)}`, tur, sira, JSON.stringify({ id: `orn-sak-${String(sira)}`, com: { ad: `ORN kart ${String(sira)}`, birim: 'adet' }, ...kayit }), yoneticiId]))!.no;
    kart = await kartAc(1, 'hammadde', { fam: 'metal', cls: 'aluminyum', grade: '6082', form: 'cubuk', dims: { d: 50, l: 3000 }, opts: { durum: 'T6', yuzey: 'Ham' } });
    m.bir = await kartAc(2, 'mamul', {});
    m.iki = await kartAc(3, 'mamul', {});
    const firma = (await s.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri SAK', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const siparis = (await s.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, olusturan_id)
       VALUES ('ORN-SP-SAK', 'taslak', $1, current_date, current_date + 10, 'TRY', 20, $2) RETURNING id`, [firma, yoneticiId]))!.id;
    const satir = (await s.tek<{ id: number }>(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, 5, 10, $3) RETURNING id',
      [siparis, m.bir, 'uret']))!.id;
    const im = (await s.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('SAK', 'Deneme Merkezi') RETURNING id"))!.id;
    const ist = (await s.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('SAK1', 'Deneme', $1, true) RETURNING id", [im]))!.id;
    const emir = async (mamul: number, siparisSatiri: number | null) => (await s.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, malzeme_no, siparis_satiri_id) VALUES ('P-SAK', 'Deneme', 5, $1, $2, 'planli', $3, $4) RETURNING id",
      [ist, yoneticiId, mamul, siparisSatiri]))!.id;
    e.musterili = await emir(m.bir, satir);
    e.siparissiz = await emir(m.iki, null);
    const tam = [{ nitelik: 'kalite', degerler: ['6082', '6061'], alt: null, ust: null }];
    k.mamul = await setAc('ORN Mamul', 'tam', ['talep'], tam, kosul([mamulKosulu(m.bir)]));
    k.musteri = await setAc('ORN Musteri', 'tam', ['talep'], tam, kosul([{ tur: 'musteri', mamulNo: null, firmaId: firma, operasyon: null }]));
    k.onay = await setAc('ORN Onay', 'tam', ['talep'], tam, kosul([], true));
    k.oneriMamul = await setAc('ORN Oneri Mamul', 'tam', ['satin_alma'], [{ nitelik: 'kalite', degerler: ['6005'], alt: null, ust: null }], kosul([mamulKosulu(m.bir)]));
    k.oneri = await setAc('ORN Oneri', 'tam', ['satin_alma'], [{ nitelik: 'kalite', degerler: ['7075'], alt: null, ust: null }], kosul([]));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const zarf = async (cerez: string, emirId?: number) =>
    get(cerez, `/satin-alma-kabul-zarfi/${String(kart)}${emirId === undefined ? '' : `?uretimEmriId=${String(emirId)}`}`);
  const kosullar = (r: KabulZarfiCevabi) => (r.alternatifKartlari ?? []).map((x) => [x.ad, x.kosul?.sonuc]);
  const hizliAc = (emirId: number | null, alternatifKartlari: number[]) =>
    post(c.talep, '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), kalemler: [{ malzemeNo: kart, miktar: '4', alternatifKartlari, uretimEmriId: emirId }] });
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (t: Record<string, unknown> & { id: string }) => post(c.sa, `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const teklif = (fiyatlar: Record<string, unknown>[]) => ({
    id: randomUUID(), firmaId: null, tedarikciAdi: 'Deneme Tedarik', teklifTarihi: '2026-12-08', gecerlilik: null,
    paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7,
    vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar,
  });
  async function tekliflik(emirId: number | null, isaretler: number[]): Promise<Talep> {
    const a = await hizliAc(emirId, isaretler);
    assert.equal(a.statusCode, 200, a.body);
    const id = (a.json() as Talebim).id;
    const sa = ((await get(c.sa, '/satin-alma-acilis')).json() as AcilisCevabi).talepler.find((x) => x.id === id)!;
    const r = await kaydet({ ...govde(sa), durum: 'degerlendirme' });
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as Talep;
  }
  const kalemZarfi = async (id: string) => ((await get(c.sa, `/satin-alma-talepleri/${id}/kalem-zarflari`)).json() as KalemZarflariCevabi).kalemler[0]!;
  const hata = (r: { body: string }) => JSON.parse(r.body) as { alan?: string; mesaj?: string };

  test('talep formu: emre göre koşul dışı kart listede yok; müşterisi bilinmeyen emirde ve emirsiz talepte koşullu kart "belirsiz"; onay gereken "onay-ister"', async () => {
    const musterili = (await zarf(c.talep, e.musterili)).json() as KabulZarfiCevabi;
    assert.deepEqual(kosullar(musterili), [['ORN Mamul', 'gecer'], ['ORN Musteri', 'gecer'], ['ORN Onay', 'onay-ister']]);
    const siparissiz = (await zarf(c.talep, e.siparissiz)).json() as KabulZarfiCevabi;
    assert.deepEqual(kosullar(siparissiz), [['ORN Musteri', 'belirsiz'], ['ORN Onay', 'onay-ister']]);
    const emirsiz = (await zarf(c.talep)).json() as KabulZarfiCevabi;
    assert.deepEqual(kosullar(emirsiz), [['ORN Mamul', 'belirsiz'], ['ORN Musteri', 'belirsiz'], ['ORN Onay', 'onay-ister']]);
  });

  test('yasak: emre bağlı kalemde koşul dışı kart işaretlenemez (400); koşulu tutan ve emirsiz kalemde koşullu kart işaretlenir', async () => {
    const r = await hizliAc(e.siparissiz, [k.mamul]);
    assert.deepEqual([r.statusCode, hata(r).mesaj], [400, ILETILER.alternatifKartiListeDisi]);
    assert.equal((await hizliAc(e.musterili, [k.mamul, k.onay])).statusCode, 200);
    assert.equal((await hizliAc(null, [k.mamul])).statusCode, 200);
  });

  test('e4: işaretli kart sonradan koşul dışı kalırsa işaret kalır, teklif "koşul dışı" uyarısıyla kaydedilir', async () => {
    const t = await tekliflik(e.musterili, [k.mamul]);
    await ortam!.sahip.sorgu('UPDATE satin_alma_talep_kalemi SET uretim_emri_id = $2 WHERE talep_id = $1', [t.id, e.siparissiz]);
    const kz = await kalemZarfi(t.id);
    assert.deepEqual(kz.alternatifKartlari?.filter((x) => x.oneri !== true).map((x) => [x.setId, x.kosul?.sonuc]), [[k.mamul, 'gecmez']]);
    const q = teklif([{ kalemId: t.kalemler[0]!.id, birimFiyat: '10', alternatif: alt({ kalite: '6061', kartId: k.mamul }) }]);
    const r = await kaydet({ ...govde(t), teklifler: [q] });
    assert.equal(r.statusCode, 200, r.body);
    const s = (r.json() as Talep).teklifler[0]!.fiyatlar[0]!.alternatifSonucu!;
    assert.equal(s.sonuc, 'icinde');
    assert.ok(s.nedenler.includes(ILETILER.alternatifKosulDisi('ORN Mamul')), s.nedenler.join(' | '));
  });

  test('öneri: satın almada önerilen kart koşula göre listelenir; teklif şartlı ve izinsiz gelir, talep eden onaylayınca kaleme işaretlenir', async () => {
    const t = await tekliflik(e.musterili, []);
    const kz = await kalemZarfi(t.id);
    assert.deepEqual(kz.alternatifKartlari?.map((x) => [x.ad, x.oneri, x.kosul?.sonuc]), [['ORN Oneri Mamul', true, 'gecer'], ['ORN Oneri', true, 'gecer']]);
    const k0 = t.kalemler[0]!.id;
    const a = alt({ kalite: '7075', kartId: k.oneri });
    const q = teklif([{ kalemId: k0, birimFiyat: '10', alternatif: a }]);
    const r = await kaydet({ ...govde(t), teklifler: [q] });
    assert.equal(r.statusCode, 200, r.body);
    const s = (r.json() as Talep).teklifler[0]!.fiyatlar[0]!.alternatifSonucu!;
    assert.deepEqual([s.sonuc, s.izin, s.kart?.oneri, s.nedenler[0]], ['sartli', null, true, ILETILER.alternatifOnerisi]);
    const izin = await post(c.talep, `/satin-alma-talepleri/${t.id}/alternatif-izni`, { teklifId: q.id, kalemId: k0, karar: 'onay', notu: '', alternatif: a });
    assert.equal(izin.statusCode, 200, izin.body);
    assert.deepEqual((izin.json() as Talebim).kalemler[0]!.alternatifKartlari?.map((x) => [x.setId, x.ad]), [[k.oneri, 'ORN Oneri']]);
    const guncel = ((await get(c.sa, '/satin-alma-acilis')).json() as AcilisCevabi).talepler.find((x) => x.id === t.id)!;
    const yeniden = await kaydet({ ...govde(guncel) });
    assert.equal(yeniden.statusCode, 200, yeniden.body);
    assert.equal((yeniden.json() as Talep).teklifler[0]!.fiyatlar[0]!.alternatifSonucu?.izin, 'soru', 'onay sonraki kayıtta korunur');
  });

  test('yasak: koşulu tutmayan öneri ve öneri olmayan işaretsiz kart teklif edilemez; okuma yetkisi olmayan kabul zarfını göremez (403)', async () => {
    const t = await tekliflik(e.siparissiz, []);
    const k0 = t.kalemler[0]!.id;
    const kz = await kalemZarfi(t.id);
    assert.deepEqual(kz.alternatifKartlari?.map((x) => x.ad), ['ORN Oneri']);
    const r1 = await kaydet({ ...govde(t), teklifler: [teklif([{ kalemId: k0, birimFiyat: '10', alternatif: alt({ kalite: '6005', kartId: k.oneriMamul }) }])] });
    assert.deepEqual([r1.statusCode, hata(r1).mesaj], [400, ILETILER.alternatifKartiIsaretsiz('ORN kart 1')]);
    const r2 = await kaydet({ ...govde(t), teklifler: [teklif([{ kalemId: k0, birimFiyat: '10', alternatif: alt({ kalite: '6061', kartId: k.onay }) }])] });
    assert.deepEqual([r2.statusCode, hata(r2).mesaj], [400, ILETILER.alternatifKartiIsaretsiz('ORN kart 1')]);
    assert.equal((await zarf(c.yabanci, e.musterili)).statusCode, 403);
  });

  const oneriAdlari = async (talepId: string) => new Map(((await get(c.sa, `/satin-alma-talepleri/${talepId}/kalem-zarflari`)).json() as KalemZarflariCevabi).kalemler
    .map((x) => [x.kalemId, (x.alternatifKartlari ?? []).filter((a) => a.oneri === true).map((a) => a.ad)]));

  test('bitişi geçmiş koşullu kart talepte listelenmez ve işaretlenemez (bitiş sabit 2020-01-31)', async () => {
    const bitti = await setAc('ORN Bitti', 'tam', ['talep'], [{ nitelik: 'kalite', degerler: ['6082', '6061'], alt: null, ust: null }], { ...kosul([]), bitis: '2027-01-31' });
    await ortam!.sahip.sorgu("UPDATE malzeme_alternatif_seti SET bitis = '2020-01-31' WHERE id = $1", [bitti]);
    assert.deepEqual(kosullar((await zarf(c.talep)).json() as KabulZarfiCevabi), [['ORN Mamul', 'belirsiz'], ['ORN Musteri', 'belirsiz'], ['ORN Onay', 'onay-ister']]);
    const r = await hizliAc(null, [bitti]);
    assert.deepEqual([r.statusCode, hata(r).mesaj], [400, ILETILER.alternatifKartiListeDisi]);
    const surum = (await ortam!.sahip.tek<{ surum: number }>('SELECT surum FROM malzeme_alternatif_seti WHERE id = $1', [bitti]))!.surum;
    assert.equal((await post(c.yonetici, `/malzeme-alternatifleri/setler/${String(bitti)}/kaldir`, { surum })).statusCode, 200);
  });

  test('aynı malzemeli iki kalem farklı emirde: her kalem kendi emrine göre süzülür (kayıt ve teklif zarfı)', async () => {
    const iki = (ikinci: number[]) => post(c.talep, '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), kalemler: [
      { malzemeNo: kart, miktar: '4', alternatifKartlari: [k.mamul], uretimEmriId: e.musterili },
      { malzemeNo: kart, miktar: '2', alternatifKartlari: ikinci, uretimEmriId: e.siparissiz },
    ] });
    const r = await iki([k.mamul]);
    assert.deepEqual([r.statusCode, hata(r).alan], [400, 'kalemler.1.alternatifKartlari']);
    const a = await iki([]);
    assert.equal(a.statusCode, 200, a.body);
    const t = a.json() as Talebim;
    const adlar = await oneriAdlari(t.id);
    assert.deepEqual([adlar.get(t.kalemler[0]!.id!), adlar.get(t.kalemler[1]!.id!)], [['ORN Oneri Mamul', 'ORN Oneri'], ['ORN Oneri']]);
  });

  test('birleşik talepte emirsiz kalem kaynak talebin emriyle süzülür', async () => {
    const a = (await hizliAc(e.musterili, [])).json() as Talebim;
    const b = (await hizliAc(e.siparissiz, [])).json() as Talebim;
    const r = await post(c.sa, '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: [a.id, b.id] });
    assert.equal(r.statusCode, 200, r.body);
    const adlar = await oneriAdlari((r.json() as Talep).id);
    assert.deepEqual([adlar.get(a.kalemler[0]!.id!), adlar.get(b.kalemler[0]!.id!)], [['ORN Oneri Mamul', 'ORN Oneri'], ['ORN Oneri']]);
  });

  test('düzenleme ve güncelleme talebi: var olan kalem kendi kayıtlı emriyle, yoksa talebin emriyle süzülür; koşul dışı kart işaretlenemez', async () => {
    const t = (await hizliAc(e.siparissiz, [])).json() as Talebim;
    const duzenle = (kartlar: number[], surum: number) => post(c.talep, `/satin-alma-talepleri/${t.id}/talebimi-duzenle`, {
      surum, kalemler: [{ id: t.kalemler[0]!.id, miktar: '4', alternatifKartlari: kartlar }] });
    const r1 = await duzenle([k.mamul], t.surum!);
    assert.deepEqual([r1.statusCode, hata(r1).mesaj], [400, ILETILER.alternatifKartiListeDisi]);
    const r2 = await duzenle([k.musteri], t.surum!);
    assert.equal(r2.statusCode, 200, r2.body);
    const g = await tekliflik(e.siparissiz, []);
    const guncelle = (kartlar: number[]) => post(c.talep, `/satin-alma-talepleri/${g.id}/guncelleme-ac`, {
      id: randomUUID(), surum: g.surum, ihtiyacTarihi: null, aciklama: 'Deneme güncelleme', kalemler: [{ id: g.kalemler[0]!.id, miktar: '5', alternatifKartlari: kartlar }] });
    const r3 = await guncelle([k.mamul]);
    assert.deepEqual([r3.statusCode, hata(r3).mesaj], [400, ILETILER.alternatifKartiListeDisi]);
    assert.equal((await guncelle([k.musteri])).statusCode, 200);
    // Kalemler farklı emirdeyse talebin emri yoktur: her var olan kalem kendi kayıtlı emriyle süzülür.
    const iki = (await post(c.talep, '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), kalemler: [
      { malzemeNo: kart, miktar: '4', alternatifKartlari: [], uretimEmriId: e.musterili },
      { malzemeNo: kart, miktar: '2', alternatifKartlari: [], uretimEmriId: e.siparissiz },
    ] })).json() as Talebim;
    const ikiDuzenle = (ikinci: number[]) => post(c.talep, `/satin-alma-talepleri/${iki.id}/talebimi-duzenle`, { surum: iki.surum, kalemler: [
      { id: iki.kalemler[0]!.id, miktar: '4', alternatifKartlari: [k.mamul] }, { id: iki.kalemler[1]!.id, miktar: '2', alternatifKartlari: ikinci }] });
    const r4 = await ikiDuzenle([k.mamul]);
    assert.deepEqual([r4.statusCode, hata(r4).alan], [400, 'kalemler.1.alternatifKartlari']);
    const r5 = await ikiDuzenle([]);
    assert.equal(r5.statusCode, 200, r5.body);
  });

  test('öneri reddedilirse kart kaleme işlenmez', async () => {
    const t = await tekliflik(e.musterili, []);
    const k0 = t.kalemler[0]!.id;
    const a = alt({ kalite: '7075', kartId: k.oneri });
    const q = teklif([{ kalemId: k0, birimFiyat: '10', alternatif: a }]);
    assert.equal((await kaydet({ ...govde(t), teklifler: [q] })).statusCode, 200);
    const izin = await post(c.talep, `/satin-alma-talepleri/${t.id}/alternatif-izni`, { teklifId: q.id, kalemId: k0, karar: 'ret', notu: 'Deneme ret', alternatif: a });
    assert.equal(izin.statusCode, 200, izin.body);
    assert.deepEqual((izin.json() as Talebim).kalemler[0]!.alternatifKartlari ?? [], []);
    const isaret = await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_talep_kalemi_alternatif_karti WHERE kalem_id = $1', [k0]);
    assert.equal(isaret!.n, 0);
  });
});
