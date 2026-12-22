import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisAyrintisi, SiparisDonusumCevabi, TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { siparisEpostasi, teklifEpostasi } from './satis-epostasi-kurallar.ts';
import { kaydir } from './test-tarihi.ts';

const PAROLA = 'dogru-parola-1';
const POSTA = { TMIV2_POSTA_SUNUCUSU: '127.0.0.1:1', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok' };
const TURLER = ['teklif-verildi', 'teklif-siparise-dondu', 'iskonto-onay-bekliyor', 'iskonto-onaylandi', 'onay-bekliyor', 'siparis-onaylandi', 'siparis-iptal-edildi'].map((t) => `siparisler.${t}`);

describe('SIP-EP-1 (4686) e-posta ayrıntısı', () => {
  const kalem = { malzemeKodu: 'ORN-1', malzemeAdi: 'ORN parça', miktar: '1200', birim: 'adet', siparisBirimi: null };
  test('satış birimli kalem girildiği birimle, kartsız kalem tanımıyla yazılır; kalemin termini yoksa siparişinki', () => {
    assert.deepEqual(siparisEpostasi({
      firmaAd: 'ORN Müşteri', termin: '2027-01-15',
      satirlar: [{ ...kalem, termin: null }, { ...kalem, siparisBirimi: { ad: 'Paket', miktar: '12.5' } as never, termin: '2027-01-20' }],
    }, 'ORN Kişi').kalemler?.satirlar.map((x) => x.hucreler), [['1.200 adet', '15.01.2027'], ['12,5 Paket', '20.01.2027']]);
    const t = { firmaAd: null, istenenTarih: '2027-02-01', satirlar: [{ ...kalem, malzemeKodu: null, malzemeAdi: null, tanim: 'ORN tanım' }] };
    assert.deepEqual(teklifEpostasi({ ...t, surumler: [] }, null), {
      firma: null, sonTarih: '2027-02-01', islemYapan: null,
      kalemler: { basliklar: ['Parça', 'Miktar'], satirlar: [{ kod: null, ad: 'ORN tanım', hucreler: ['1.200 adet'] }] },
    });
    const surumler = [{ surumNo: 2, terminTarihi: '2027-02-09' }, { surumNo: 1, terminTarihi: '2027-02-05' }];
    assert.equal(teklifEpostasi({ ...t, surumler }, null).sonTarih, '2027-02-09');
  });
});

describe('SIP-EP-1 (4686) satış teklifi ve siparişi e-postaları (gerçek PostgreSQL, gerçek giriş)', () => {
  interface Satir { tur: string; kisiId: number; baslik: string; kayitNo: string | null; ayrinti: Record<string, unknown> | null }
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0, sayac = 0, musteriId = 0, mamulNo = 0, taban = 0;
  let hazirlayan: Kisi, satis: Kisi, mudur: Kisi;
  const oncekiOrtam = { ...process.env };
  interface Kisi { id: number; ad: string; cerez: string }

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function girisYap(rolKodu: string | null): Promise<Kisi> {
    const kullaniciAdi = `satis-ep-${(sayac += 1)}`;
    const ad = `Deneme ${kullaniciAdi}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad, kullaniciAdi, parola: PAROLA });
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
    return { id, ad, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }
  async function gonder<T>(k: Kisi, yol: string, govde: unknown): Promise<T> {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: k.cerez, 'istek-kimligi': randomUUID() } });
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json<T>();
  }
  const teklifAc = () => gonder<TeklifAyrintiCevabi>(hazirlayan, '/siparisler/teklifler/ekle', {
    firmaId: musteriId, baslik: 'ORN talep', istenenTarih: kaydir('2026-11-30'), aciklama: 'ORN gizli not', satirlar: [{ malzemeNo: mamulNo, tanim: 'ORN tanım', miktar: '100' }],
  });
  const komut = (k: Kisi, t: TeklifAyrintiCevabi, yol: string, govde: object = {}) => gonder<TeklifAyrintiCevabi>(k, `/siparisler/teklifler/${t.id}/${yol}`, { surum: t.surum, ...govde });
  const surumVer = (t: TeklifAyrintiCevabi, ek: object = {}) =>
    komut(hazirlayan, t, 'surum-ver', { fiyatlar: t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: '777.7' })), kdvOrani: '20', ...ek });
  const tabanAl = async () => { taban = (await o().sahip.tek<{ n: number }>('SELECT coalesce(max(id), 0)::int AS n FROM bildirim_kaydi'))!.n; };
  const satirlar = (tur: string) => o().sahip.sorgu<Satir>(
    `SELECT b.tur, b.kisi_id AS "kisiId", q.baslik, q.kayit_no AS "kayitNo", q.ayrinti FROM bildirim_kaydi b JOIN bildirim_eposta_kuyrugu q ON q.bildirim_id = b.id
      WHERE b.tur = $1 AND b.id > $2 AND NOT b.kendi_gonderdi AND b.kisi_id = ANY ($3) ORDER BY b.id`, [`siparisler.${tur}`, taban, [hazirlayan.id, satis.id, mudur.id]]);
  const kalemler = (...ek: string[]) => ({ basliklar: ['Parça', 'Miktar', ...(ek.length > 0 ? ['Termin'] : [])], toplam: 1, satirlar: [{ kod: 'SEP-DNM-00001', ad: 'ORN mamul', hucreler: ['100 adet', ...ek] }] });
  const gun = (iso: string) => iso.split('-').reverse().join('.');

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_eposta');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yonetici = await girisYap(null);
    yoneticiId = yonetici.id;
    hazirlayan = await girisYap('mudur');
    satis = await girisYap('mudur');
    mudur = await girisYap('mudur');
    Object.assign(process.env, POSTA);
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', '\"kurum-ici\"', $1)", [yoneticiId]);
    await ortam.sahip.sorgu("INSERT INTO bildirim_eposta_tetikleyici (tur, eposta, zaman, degistiren_kisi_id) SELECT t, true, 'hemen', $1 FROM unnest($2::text[]) t", [yoneticiId, TURLER]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SEP-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    mamulNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sep-dnm-1', 'mamul', 'SEP-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'sep-dnm-1', com: { ad: 'ORN mamul', birim: 'adet' } }), yoneticiId]))!.no;
    musteriId = (await gonder<{ firma: { id: number } }>(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Müşteri', tur: 'musteri' })).firma.id;
  });
  after(async () => {
    for (const d of Object.keys(POSTA)) { if (oncekiOrtam[d] === undefined) delete process.env[d]; else process.env[d] = oncekiOrtam[d]; }
    await app?.close(); await ortam?.kaldir();
  });

  test('verilen teklif satışa sürüm başına bir kez haber verilir; veren almaz; fiyat ve not yazılmaz; kabulden sonraki sürüm yeni teklif sayılmaz', async () => {
    await tabanAl();
    let t = await teklifAc();
    assert.deepEqual(await satirlar('teklif-verildi'), [], 'sürümü olmayan teklif verilmiş değildir');
    t = await surumVer(t);
    const ilk = await satirlar('teklif-verildi');
    assert.deepEqual(ilk.map((x) => x.kisiId).sort((a, b) => a - b), [satis.id, mudur.id].sort((a, b) => a - b));
    assert.deepEqual(ilk[0], {
      tur: 'siparisler.teklif-verildi', kisiId: ilk[0]!.kisiId, baslik: 'Satış teklifi verildi', kayitNo: t.no,
      ayrinti: { firma: 'ORN Müşteri', sonTarih: t.surumler[0]!.terminTarihi ?? kaydir('2026-11-30'), islemYapan: hazirlayan.ad, kalemler: kalemler() },
    });
    assert.doesNotMatch(JSON.stringify(ilk), /777|gizli/);
    t = await surumVer(t);
    assert.equal((await satirlar('teklif-verildi')).length, 4, 'okunmamış ilk haber ikinci sürümünkini yutmaz');
    t = await komut(hazirlayan, t, 'kabul', { surumNo: 2 });
    t = await surumVer(t);
    assert.equal(t.durum, 'kabul');
    assert.equal((await satirlar('teklif-verildi')).length, 4);
  });

  test('onay bekleyen sürüm ancak son onayla verilmiş sayılır; onaylayan almaz, sürümü veren onay sonucunu da öğrenir', async () => {
    await tabanAl();
    let t = await surumVer(await teklifAc(), { iskontoOrani: '15' });
    assert.equal(t.durum, 'onay-bekliyor');
    assert.deepEqual(await satirlar('teklif-verildi'), []);
    const bekleyen = await satirlar('iskonto-onay-bekliyor');
    assert.deepEqual([bekleyen[0]?.baslik, bekleyen[0]?.kayitNo, bekleyen[0]?.ayrinti?.firma, bekleyen[0]?.ayrinti?.islemYapan], ['Satış teklifi iskonto onayı bekliyor', t.no, 'ORN Müşteri', hazirlayan.ad]);
    assert.doesNotMatch(JSON.stringify(bekleyen), /777|"15|%15/);
    t = await komut(mudur, t, 'iskonto-onayla');
    assert.equal(t.durum, 'verildi');
    assert.deepEqual((await satirlar('teklif-verildi')).map((x) => [x.kisiId, x.ayrinti?.islemYapan]), [[hazirlayan.id, mudur.ad], [satis.id, mudur.ad]]);
    assert.deepEqual((await satirlar('iskonto-onaylandi')).map((x) => [x.kisiId, x.baslik]), [[hazirlayan.id, 'Satış teklifinin iskontosu onaylandı']]);
  });

  test('teklif siparişe dönünce haber siparişin numarasıyla gider, teklif no bağlı kayıttır; onay, iptal kalemleriyle gider, iptal nedeni yazılmaz', async () => {
    await tabanAl();
    let t = await surumVer(await teklifAc());
    t = await komut(hazirlayan, t, 'kabul', { surumNo: 1 });
    // Satış işlemini yitiren hazırlayan kendi teklifinin sonucunu yine öğrenir; onay isteği almaz.
    await o().vt.tx(async (db) => {
      const rol = async (kod: string) => (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
      await rolAta(db, yoneticiId, hazirlayan.id, await rol('kalite'));
      await rolAl(db, yoneticiId, hazirlayan.id, await rol('mudur'));
    });
    const termin = kaydir('2026-11-20');
    const c = await gonder<SiparisDonusumCevabi>(satis, `/siparisler/teklifler/${t.id}/siparise-donustur`, { surum: t.surum, siparisTarihi: kaydir('2026-10-19'), termin, kdvOrani: '20', musteriSiparisNo: null });
    const s = (await app.inject({ method: 'GET', url: `/api/siparisler/${c.siparisId}`, headers: { cookie: satis.cerez } })).json<SiparisAyrintisi>();
    const ortak = { firma: 'ORN Müşteri', sonTarih: termin, islemYapan: satis.ad, kalemler: kalemler(gun(termin)) };
    const donen = await satirlar('teklif-siparise-dondu');
    assert.deepEqual(donen.map((x) => [x.kisiId, x.baslik, x.kayitNo, x.ayrinti]), [hazirlayan.id, mudur.id].map((id) => [id, 'Satış teklifi siparişe dönüştü', s.no, { ...ortak, bagliKayit: t.no }]));
    const bekleyen = await satirlar('onay-bekliyor');
    assert.deepEqual(bekleyen.map((x) => [x.kisiId, x.baslik, x.kayitNo, x.ayrinti]), [mudur.id].map((id) => [id, 'Satış siparişi onay bekliyor', s.no, ortak]));
    const onayli = await gonder<SiparisAyrintisi>(mudur, `/siparisler/${s.id}/onayla`, { surum: s.surum });
    assert.deepEqual((await satirlar('siparis-onaylandi')).map((x) => [x.kisiId, x.baslik, x.ayrinti]), [[satis.id, 'Satış siparişi onaylandı', { ...ortak, islemYapan: mudur.ad }]]);
    await gonder(mudur, `/siparisler/${s.id}/iptal`, { surum: onayli.surum, neden: 'ORN gizli neden' });
    const iptal = await satirlar('siparis-iptal-edildi');
    assert.deepEqual(iptal.map((x) => [x.kisiId, x.baslik, x.kayitNo]), [[satis.id, 'Satış siparişi iptal edildi', s.no]]);
    assert.doesNotMatch(JSON.stringify([donen, bekleyen, iptal]), /777|gizli/);
  });
});
