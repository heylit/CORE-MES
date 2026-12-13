import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisAyrintisi, SiparisBirimleriCevabi, SiparisDonusumCevabi, SiparisListesiCevabi, TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { KATSAYI_DEGISMEZ, SIPARIS_BIRIMI_YOK, YALNIZ_YENI_TEKLIF, birimFiyatiBolunmez } from './kurallar.ts';
import { kaydir } from './test-tarihi.ts';

const PAROLA = 'dogru-parola-1';

// 4341 D4: teklif kaleminde satış birimi. Miktar ve sürüm fiyatı satış biriminde girilir, kalemin birimine çevrilir; girilen hal
// ve katsayının kopyası satırda kalır. Kartlar ve firmalar ORN- örnektir.
describe('4341: teklif kaleminde satış birimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let planlama = '';
  let sayac = 0;
  let musteriId = 0;
  let adetKart = 0;
  let kgKart = 0;
  let set10 = 0;
  let set12 = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `tkl-birim-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });

  async function kartAc(birim: string): Promise<number> {
    sayac += 1;
    const kimlik = `tkl-birim-kart-${sayac}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORN-TB-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: `ORN Teklif Birimli ${sayac}`, birim } }), yoneticiId],
    ))!.no;
  }
  async function birimEkle(ad: string, katsayi: string, temelBirim = 'adet'): Promise<number> {
    const c = await gonder(yonetici, '/siparisler/siparis-birimleri/ekle', { ad, katsayi, temelBirim });
    assert.equal(c.statusCode, 200, c.body);
    const b = c.json<SiparisBirimleriCevabi>().birimler.find((x) => x.ad === ad);
    assert.ok(b);
    return b.id;
  }
  const talep = (satirlar: unknown[]) => ({ firmaId: musteriId, baslik: 'ORN satış birimli talep', istenenTarih: null, aciklama: null, satirlar });
  async function teklifAc(satirlar: unknown[]): Promise<TeklifAyrintiCevabi> {
    const c = await gonder(yonetici, '/siparisler/teklifler/ekle', talep(satirlar));
    assert.equal(c.statusCode, 200, c.body);
    return c.json<TeklifAyrintiCevabi>();
  }
  const hata = (c: LightMyRequestResponse) => c.json<{ mesaj: string; alan?: string }>();
  async function komut(t: Pick<TeklifAyrintiCevabi, 'id' | 'surum'>, yol: string, govde: Record<string, unknown>): Promise<TeklifAyrintiCevabi> {
    const c = await gonder(yonetici, `/siparisler/teklifler/${t.id}/${yol}`, { surum: t.surum, ...govde });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<TeklifAyrintiCevabi>();
  }
  const donusum = { siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-20'), kdvOrani: '20', musteriSiparisNo: null };
  async function siparisAc(t: TeklifAyrintiCevabi): Promise<{ teklif: TeklifAyrintiCevabi; siparis: SiparisAyrintisi }> {
    const c = await gonder(yonetici, `/siparisler/teklifler/${t.id}/siparise-donustur`, { surum: t.surum, ...donusum });
    assert.equal(c.statusCode, 200, c.body);
    const d = c.json<SiparisDonusumCevabi>();
    return { teklif: d.teklif, siparis: (await oku(yonetici, `/siparisler/${d.siparisId}`)).json<SiparisAyrintisi>() };
  }
  const kalemOzeti = (s: SiparisAyrintisi) => s.satirlar.map((k) => [k.miktar, k.birimFiyat, k.siparisBirimi]);

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_teklif_birim');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    planlama = (await girisYap('planlama_proje')).cerez;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-TB-', 0) ON CONFLICT (onek) DO NOTHING");
    adetKart = await kartAc('adet');
    kgKart = await kartAc('kg');
    const f = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma Teklif Birim', tur: 'musteri' });
    assert.equal(f.statusCode, 200, f.body);
    musteriId = f.json<{ firma: { id: number } }>().firma.id;
    set10 = await birimEkle('ORN Set (10)', '10');
    set12 = await birimEkle('ORN Set (12)', '12');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('kalem satış biriminde girilir: miktar kalemin birimine çevrilir, girilen hal ve katsayı kopyası satırda kalır (kartlı ve kartsız)', async () => {
    const t = await teklifAc([
      { malzemeNo: adetKart, tanim: 'ORN kartlı', miktar: '5', siparisBirimiId: set10 },
      { malzemeNo: null, tanim: 'ORN kartsız', miktar: '2.5', birim: 'adet', siparisBirimiId: set10 },
      { malzemeNo: adetKart, tanim: 'ORN birimsiz', miktar: '7' },
    ]);
    assert.deepEqual(t.satirlar.map((s) => [s.miktar, s.birim, s.siparisBirimi]), [
      ['50.000', 'adet', { id: set10, ad: 'ORN Set (10)', katsayi: '10.000000', miktar: '5.000' }],
      ['25.000', 'adet', { id: set10, ad: 'ORN Set (10)', katsayi: '10.000000', miktar: '2.500' }],
      ['7.000', 'adet', null],
    ]);
  });

  test('temel birimi kalemin birimine uymayan satış birimi ve adet kartta kesirli sonuç reddedilir (alanlı 400)', async () => {
    const kg = await gonder(yonetici, '/siparisler/teklifler/ekle', talep([{ malzemeNo: kgKart, tanim: 'ORN kg', miktar: '1', siparisBirimiId: set10 }]));
    assert.equal(kg.statusCode, 400, kg.body);
    assert.equal(hata(kg).alan, 'satirlar.0.siparisBirimiId');
    const kesir = await gonder(yonetici, '/siparisler/teklifler/ekle', talep([{ malzemeNo: adetKart, tanim: 'ORN kesir', miktar: '0.05', siparisBirimiId: set10 }]));
    assert.equal(kesir.statusCode, 400, kesir.body);
    assert.equal(hata(kesir).alan, 'satirlar.0.miktar');
    const yok = await gonder(yonetici, '/siparisler/teklifler/ekle', talep([{ malzemeNo: adetKart, tanim: 'ORN yok', miktar: '1', siparisBirimiId: 999999 }]));
    assert.equal(hata(yok).mesaj, SIPARIS_BIRIMI_YOK);
  });

  test('sürüm fiyatı satış biriminde: kalemin birimine çevrilir, tutar girilenle aynı; tam bölünmeyen fiyat reddedilir; T1 fiyatı görmeyene girilen fiyat da null', async () => {
    const t = await teklifAc([{ malzemeNo: adetKart, tanim: 'ORN fiyatlı', miktar: '5', siparisBirimiId: set10 }]);
    const satirId = t.satirlar[0]?.id ?? 0;
    const v = await gonder(yonetici, `/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId, birimFiyat: '1250' }] });
    assert.equal(v.statusCode, 200, v.body);
    const f = v.json<TeklifAyrintiCevabi>().surumler[0]?.fiyatlar[0];
    assert.deepEqual([f?.birimFiyat, f?.birimFiyati, f?.tutar], ['125.0000', '1250.0000', '6250.00']);
    const gizli = (await oku(planlama, `/siparisler/teklifler/${t.id}`)).json<TeklifAyrintiCevabi>();
    assert.deepEqual([gizli.surumler[0]?.fiyatlar[0]?.birimFiyat, gizli.surumler[0]?.fiyatlar[0]?.birimFiyati], [null, null]);
    assert.equal(gizli.satirlar[0]?.siparisBirimi?.miktar, '5.000', 'miktar fiyat değildir, gizlenmez');

    const b = await teklifAc([{ malzemeNo: adetKart, tanim: 'ORN bölünmez', miktar: '1000', siparisBirimiId: set12 }]);
    const r = await gonder(yonetici, `/siparisler/teklifler/${b.id}/surum-ver`, { surum: b.surum, fiyatlar: [{ satirId: b.satirlar[0]?.id ?? 0, birimFiyat: '1250' }] });
    assert.equal(r.statusCode, 400, r.body);
    assert.deepEqual([hata(r).mesaj, hata(r).alan], [birimFiyatiBolunmez('12.000000', '1250000.00', '1250000.40'), 'fiyatlar.0.birimFiyat']);
    const sonra = (await oku(yonetici, `/siparisler/teklifler/${b.id}`)).json<TeklifAyrintiCevabi>();
    assert.deepEqual([sonra.durum, sonra.surumler.length], ['yeni', 0], 'reddedilen sürüm iz bırakmaz');
  });

  test('T2 (Risk r1): sürümü verilmiş teklifte satış birimi ve miktar değişmez (TKL-03)', async () => {
    const t = await teklifAc([{ malzemeNo: adetKart, tanim: 'ORN verilmiş', miktar: '5', siparisBirimiId: set10 }]);
    const v = (await gonder(yonetici, `/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]?.id ?? 0, birimFiyat: '100' }] }))
      .json<TeklifAyrintiCevabi>();
    const g = await gonder(yonetici, `/siparisler/teklifler/${t.id}/guncelle`, {
      ...talep([{ malzemeNo: adetKart, tanim: 'ORN verilmiş', miktar: '5', siparisBirimiId: set12 }]), surum: v.surum,
    });
    assert.notEqual(g.statusCode, 200, g.body);
    assert.equal(hata(g).mesaj, YALNIZ_YENI_TEKLIF);
  });

  test('T9: sürüm verilmeden satış birimi kaldırılınca girilen hal boşalır; T3 (Risk r2): teklifte kullanılan birimin katsayısı değişmez', async () => {
    const birim = await birimEkle('ORN Kasa (6)', '6');
    const t = await teklifAc([{ malzemeNo: adetKart, tanim: 'ORN kasa', miktar: '2', siparisBirimiId: birim }]);
    const liste = (await oku(yonetici, '/siparisler/siparis-birimleri')).json<SiparisBirimleriCevabi>();
    const kayit = liste.birimler.find((b) => b.id === birim);
    assert.equal(kayit?.kalemSayisi, 1, 'teklif satırı kullanım sayılır');
    const kats = await gonder(yonetici, `/siparisler/siparis-birimleri/${birim}/guncelle`, { ad: 'ORN Kasa (6)', katsayi: '8', temelBirim: 'adet', aktif: true, surum: kayit?.surum });
    assert.equal(hata(kats).mesaj, KATSAYI_DEGISMEZ, kats.body);

    const g = await gonder(yonetici, `/siparisler/teklifler/${t.id}/guncelle`, { ...talep([{ malzemeNo: adetKart, tanim: 'ORN kasa', miktar: '12' }]), surum: t.surum });
    assert.equal(g.statusCode, 200, g.body);
    assert.deepEqual([g.json<TeklifAyrintiCevabi>().satirlar[0]?.miktar, g.json<TeklifAyrintiCevabi>().satirlar[0]?.siparisBirimi], ['12.000', null]);
    const ham = await o().sahip.tek<{ a: number | null; m: string | null; k: string | null }>(
      'SELECT siparis_birimi_id AS a, birim_miktari::text AS m, birim_katsayisi::text AS k FROM siparisler_teklif_satiri WHERE teklif_id = $1', [t.id],
    );
    assert.deepEqual([ham?.a, ham?.m, ham?.k], [null, null, null]);
  });

  test('pasife alınan birim yeni kalemde seçilmez; aynı teklifte zaten kayıtlıysa düzenlemede kalır', async () => {
    const birim = await birimEkle('ORN Koli (4)', '4');
    const t = await teklifAc([{ malzemeNo: adetKart, tanim: 'ORN koli', miktar: '3', siparisBirimiId: birim }]);
    const kayit = (await oku(yonetici, '/siparisler/siparis-birimleri')).json<SiparisBirimleriCevabi>().birimler.find((b) => b.id === birim);
    const p = await gonder(yonetici, `/siparisler/siparis-birimleri/${birim}/guncelle`, { ad: 'ORN Koli (4)', katsayi: '4', temelBirim: 'adet', aktif: false, surum: kayit?.surum });
    assert.equal(p.statusCode, 200, p.body);
    const yeni = await gonder(yonetici, '/siparisler/teklifler/ekle', talep([{ malzemeNo: adetKart, tanim: 'ORN koli', miktar: '1', siparisBirimiId: birim }]));
    assert.equal(hata(yeni).mesaj, SIPARIS_BIRIMI_YOK);
    const g = await gonder(yonetici, `/siparisler/teklifler/${t.id}/guncelle`, { ...talep([{ malzemeNo: adetKart, tanim: 'ORN koli', miktar: '5', siparisBirimiId: birim }]), surum: t.surum });
    assert.equal(g.statusCode, 200, g.body);
    assert.equal(g.json<TeklifAyrintiCevabi>().satirlar[0]?.miktar, '20.000');
  });

  test('D5 T4 (Risk r2): siparişe dönüşte satış birimi teklif satırındaki katsayı kopyasıyla geçer; tanım pasif ya da katsayısı farklı olsa da', async () => {
    const birim = await birimEkle('ORN Paket (10)', '10');
    let t = await teklifAc([
      { malzemeNo: adetKart, tanim: 'ORN paketli', miktar: '5', siparisBirimiId: birim },
      { malzemeNo: adetKart, tanim: 'ORN birimsiz', miktar: '7' },
    ]);
    t = await komut(t, 'surum-ver', { fiyatlar: [{ satirId: t.satirlar[0]?.id ?? 0, birimFiyat: '1250' }, { satirId: t.satirlar[1]?.id ?? 0, birimFiyat: '3' }], kdvOrani: '20' });
    t = await komut(t, 'kabul', { surumNo: 1 });
    // Tanım teklif verildikten sonra pasife alınır; katsayısı (kullanılan birimde uçtan değişmez) VT'de elle değiştirilir: kopya esas.
    await o().sahip.sorgu('UPDATE siparisler_siparis_birimi SET aktif = false, katsayi = 12 WHERE id = $1', [birim]);
    const { siparis } = await siparisAc(t);
    assert.deepEqual(kalemOzeti(siparis), [
      ['50.000', '125.0000', { id: birim, ad: 'ORN Paket (10)', katsayi: '10.000000', miktar: '5.000', birimFiyat: '1250.0000' }],
      ['7.000', '3.0000', null],
    ]);
    const ham = await o().sahip.tek<{ k: string }>('SELECT birim_katsayisi::text AS k FROM siparisler_siparis_satiri WHERE siparis_id = $1 AND sira = 1', [siparis.id]);
    assert.equal(ham?.k, '10.000000');
    // 4457 (Risk): listedeki kalemde satış birimi fiyatı da fiyatı görmeyene null.
    const listeKalemleri = async (cerez: string) => (await oku(cerez, `/siparisler?ara=${encodeURIComponent(siparis.no)}`)).json<SiparisListesiCevabi>()
      .satirlar.map((m) => m.kalemler?.map((k) => [k.miktar, k.birimFiyat, k.tutar, k.siparisBirimi]));
    assert.deepEqual(await listeKalemleri(planlama), [[
      ['50.000', null, null, { ad: 'ORN Paket (10)', miktar: '5.000', birimFiyat: null }], ['7.000', null, null, null],
    ]]);
    assert.deepEqual(await listeKalemleri(yonetici), [[
      ['50.000', '125.0000', '6250.00', { ad: 'ORN Paket (10)', miktar: '5.000', birimFiyat: '1250.0000' }], ['7.000', '3.0000', '21.00', null],
    ]]);
  });

  test('D5: iskontolu sürümde satış birimindeki fiyat iskontoludur; Siparişe uygula (Rev) birimi korur, fiyatı satış biriminde yazar', async () => {
    let t = await teklifAc([{ malzemeNo: adetKart, tanim: 'ORN iskontolu', miktar: '4', siparisBirimiId: set10 }]);
    const satirId = t.satirlar[0]?.id ?? 0;
    t = await komut(t, 'surum-ver', { fiyatlar: [{ satirId, birimFiyat: '1200' }], kdvOrani: '20', iskontoOrani: '5' });
    t = await komut(t, 'kabul', { surumNo: 1 });
    const acilis = await siparisAc(t);
    t = acilis.teklif;
    assert.deepEqual(kalemOzeti(acilis.siparis), [['40.000', '114.0000', { id: set10, ad: 'ORN Set (10)', katsayi: '10.000000', miktar: '4.000', birimFiyat: '1140.0000' }]]);

    t = await komut(t, 'surum-ver', { fiyatlar: [{ satirId, birimFiyat: '1300' }], kdvOrani: '20', iskontoOrani: '5' });
    t = await komut(t, 'kabul', { surumNo: 2 });
    let s = acilis.siparis;
    assert.equal((await gonder(yonetici, `/siparisler/${s.id}/onayla`, { surum: s.surum })).statusCode, 200);
    s = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    await komut(t, 'siparise-uygula', { siparisSurum: s.surum, surumNo: 2, gerekce: 'ORN yeni fiyat' });
    s = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual(kalemOzeti(s), [['40.000', '123.5000', { id: set10, ad: 'ORN Set (10)', katsayi: '10.000000', miktar: '4.000', birimFiyat: '1235.0000' }]]);
  });

  test('D5 (Risk m1): taslakta başka birime çevrilmiş kalemde Siparişe uygula teklifin satış birimi fiyatını o birime yazmaz', async () => {
    const koli = await birimEkle('ORN Koli (24)', '24');
    const kutu = await birimEkle('ORN Kutu (12)', '12');
    let t = await teklifAc([{ malzemeNo: adetKart, tanim: 'ORN kolili', miktar: '5', siparisBirimiId: koli }]);
    const satirId = t.satirlar[0]?.id ?? 0;
    t = await komut(t, 'surum-ver', { fiyatlar: [{ satirId, birimFiyat: '2400' }], kdvOrani: '20' });
    t = await komut(t, 'kabul', { surumNo: 1 });
    const acilis = await siparisAc(t);
    t = acilis.teklif;
    // Taslakta kalem 5 Kutu (12) = 60 adet olur: teklif miktarı (120) x temel fiyat = 5 x Koli fiyatı, yanlış birimle tutar denetimi geçerdi.
    const g = await gonder(yonetici, `/siparisler/${acilis.siparis.id}/guncelle`, {
      firmaId: musteriId, siparisTarihi: donusum.siparisTarihi, termin: donusum.termin, kdvOrani: '20', surum: acilis.siparis.surum,
      satirlar: [{ malzemeNo: adetKart, miktar: '5', birimFiyat: '1200', siparisBirimiId: kutu }],
    });
    assert.equal(g.statusCode, 200, g.body);
    t = await komut(t, 'surum-ver', { fiyatlar: [{ satirId, birimFiyat: '2640' }], kdvOrani: '20' });
    t = await komut(t, 'kabul', { surumNo: 2 });
    let s = (await oku(yonetici, `/siparisler/${acilis.siparis.id}`)).json<SiparisAyrintisi>();
    assert.equal((await gonder(yonetici, `/siparisler/${s.id}/onayla`, { surum: s.surum })).statusCode, 200);
    s = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    await komut(t, 'siparise-uygula', { siparisSurum: s.surum, surumNo: 2, gerekce: 'ORN yeni fiyat' });
    s = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual(kalemOzeti(s), [['60.000', '110.0000', { id: kutu, ad: 'ORN Kutu (12)', katsayi: '12.000000', miktar: '5.000', birimFiyat: '1320.0000' }]]);
  });

  test('D5: aynı birim ama sipariş kalemindeki katsayı kopyası tekliftekinden farklıysa Siparişe uygula fiyatı siparişin katsayısıyla yazar', async () => {
    const paket = await birimEkle('ORN Paket (10/12)', '10');
    let t = await teklifAc([{ malzemeNo: adetKart, tanim: 'ORN paketli', miktar: '6', siparisBirimiId: paket }]);
    const satirId = t.satirlar[0]?.id ?? 0;
    t = await komut(t, 'surum-ver', { fiyatlar: [{ satirId, birimFiyat: '1000' }], kdvOrani: '20' });
    t = await komut(t, 'kabul', { surumNo: 1 });
    const acilis = await siparisAc(t);
    t = acilis.teklif;
    // Tanımın katsayısı sonradan 12 olur (uçtan değişmez, VT'de elle); kalem taslakta aynı birimle yeniden girilince kopya 12'dir.
    await o().sahip.sorgu('UPDATE siparisler_siparis_birimi SET katsayi = 12 WHERE id = $1', [paket]);
    const g = await gonder(yonetici, `/siparisler/${acilis.siparis.id}/guncelle`, {
      firmaId: musteriId, siparisTarihi: donusum.siparisTarihi, termin: donusum.termin, kdvOrani: '20', surum: acilis.siparis.surum,
      satirlar: [{ malzemeNo: adetKart, miktar: '5', birimFiyat: '1200', siparisBirimiId: paket }],
    });
    assert.equal(g.statusCode, 200, g.body);
    t = await komut(t, 'surum-ver', { fiyatlar: [{ satirId, birimFiyat: '1100' }], kdvOrani: '20' });
    t = await komut(t, 'kabul', { surumNo: 2 });
    let s = (await oku(yonetici, `/siparisler/${acilis.siparis.id}`)).json<SiparisAyrintisi>();
    assert.equal((await gonder(yonetici, `/siparisler/${s.id}/onayla`, { surum: s.surum })).statusCode, 200);
    s = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    await komut(t, 'siparise-uygula', { siparisSurum: s.surum, surumNo: 2, gerekce: 'ORN yeni fiyat' });
    s = (await oku(yonetici, `/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual(kalemOzeti(s), [['60.000', '110.0000', { id: paket, ad: 'ORN Paket (10/12)', katsayi: '12.000000', miktar: '5.000', birimFiyat: '1320.0000' }]]);
  });

  test('D5: kartsız kaleme sonradan bağlanan kartın birimi satış birimine uymazsa sipariş kalemin biriminde açılır (uyarıyla geç)', async () => {
    let t = await teklifAc([{ malzemeNo: null, tanim: 'ORN sonradan kartlı', miktar: '3', birim: 'adet', siparisBirimiId: set10 }]);
    const satirId = t.satirlar[0]?.id ?? 0;
    t = await komut(t, 'surum-ver', { fiyatlar: [{ satirId, birimFiyat: '100' }], kdvOrani: '20' });
    t = await komut(t, 'kabul', { surumNo: 1 });
    t = await komut(t, `satirlar/${satirId}/kart-bagla`, { malzemeNo: kgKart });
    const { siparis } = await siparisAc(t);
    assert.deepEqual(kalemOzeti(siparis), [['30.000', '10.0000', null]]);
  });

  test('D5: sipariş ekleme gövdesindeki teklifBirimi yok sayılır (yalnız dönüşüm taşır)', async () => {
    const c = await gonder(yonetici, '/siparisler/ekle', {
      firmaId: musteriId, siparisTarihi: donusum.siparisTarihi, termin: donusum.termin, kdvOrani: '20',
      satirlar: [{ malzemeNo: adetKart, miktar: '5', birimFiyat: '1', teklifBirimi: { id: set10, katsayi: '10', miktar: '0.5', birimFiyat: '10' } }],
    });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(kalemOzeti(c.json<SiparisAyrintisi>()), [['5.000', '1.0000', null]]);
  });
});
