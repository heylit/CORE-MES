import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc, testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { AYAR_TANIMLARI } from '#paylasilan/ayarlar.ts';
import type { AcilisCevabi, Talebim, TaleplerimCevabi, TalepKaydi as Talep, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { ILETILER, siparisReddi } from './kurallar.ts';
import { uclar } from './uclar.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

const PAROLA = 'dogru-parola-1';
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const RFQ_GOCU = '_satin_alma_rfq_no.sql';

describe('4414 (B1) T13: talebe RFQ numarası sütunu ekleyen göç (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  before(async () => {
    ortam = await testSemasiAc('sarfqno');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-sarfqno-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(RFQ_GOCU)) ?? '';
    assert.ok(goc, 'RFQ numarası göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  after(async () => {
    await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eski talep numarasız kalır; geçerli numara yazılır; aynı numara ikinci talepte, boş ve kırpılmamış numara reddedilir', async () => {
    const o = ortam!;
    const talep = (db: { sorgu: (s: string, p: unknown[]) => Promise<unknown> }, id: string, kisi: number) =>
      db.sorgu("INSERT INTO satin_alma_talep (id, no, baslik, talep_eden_kisi_id, acan_kisi_id) VALUES ($1, $2, 'Deneme talep', $3, $3)", [id, `ORN-ST-${id.slice(0, 8)}`, kisi]);
    const eski = randomUUID();
    const kisi = await o.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'deneme-yonetici', parola: PAROLA });
      await talep(db, eski, k);
      return k;
    });
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(o.ayar, klasor, { sema: o.sema }), [goc]);
    assert.equal((await o.vt.tek<{ rfq_no: string | null }>('SELECT rfq_no FROM satin_alma_talep WHERE id = $1', [eski]))?.rfq_no, null);

    const a = randomUUID();
    const b = randomUUID();
    await o.vt.tx(async (db) => { await talep(db, a, kisi); await talep(db, b, kisi); });
    await o.vt.tx((db) => db.sorgu("UPDATE satin_alma_talep SET rfq_no = 'RFQ-ORN-001' WHERE id = $1", [a]));
    assert.equal((await o.vt.tek<{ rfq_no: string }>('SELECT rfq_no FROM satin_alma_talep WHERE id = $1', [a]))?.rfq_no, 'RFQ-ORN-001');
    const kisit = async (deger: string, ad: string) => {
      await assert.rejects(o.vt.tx((db) => db.sorgu('UPDATE satin_alma_talep SET rfq_no = $2 WHERE id = $1', [b, deger])),
        (h: { constraint?: string }) => h.constraint === ad);
    };
    await kisit('RFQ-ORN-001', 'satin_alma_talep_rfq_no_tekil');
    await kisit('', 'satin_alma_talep_rfq_no_bicim');
    await kisit(' RFQ-ORN-002', 'satin_alma_talep_rfq_no_bicim');
    await kisit('R'.repeat(41), 'satin_alma_talep_rfq_no_bicim');
  });

  test('ayar: RFQ numarası kalıbı numara türünde, satın alma modülünde ve yıllık sayaçla gelir', () => {
    const t = AYAR_TANIMLARI['satin-alma.rfq-no'];
    assert.equal(t?.tur, 'numara');
    assert.equal(t?.modul, 'satin-alma');
    assert.equal(t?.varsayilan, 'RFQ-{YYYY}-{SAYAC:3}');
  });
});

describe('4414 (C1) T14: GET /satin-alma-taleplerim/:id/surec iskeleti (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', talep: '', talep2: '', plan: '', sa: '', operator: '' };
  let firmaA = 0;
  let firmaB = 0;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const al = (cerez: string, id: string) => app.inject({ method: 'GET', url: `/api/satin-alma-taleplerim/${id}/surec`, headers: cerez ? { cookie: cerez } : {} });
  const post = (cerez: string, url: string, payload: unknown) =>
    app.inject({ method: 'POST', url: `/api${url}`, payload: payload as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const tamam = <T>(r: { statusCode: number; body: string; json: () => unknown }): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const liste = async (cerez: string, kapsam?: 'hepsi' | 'benim') => app.inject({ method: 'GET', url: `/api/satin-alma-taleplerim?sinir=200${kapsam ? `&kapsam=${kapsam}` : ''}`, headers: { cookie: cerez } });
  const yeniTalep = () => ({
    id: randomUUID(), baslik: 'Deneme talep', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'acil', ihtiyacTarihi: '2026-10-30', notlar: 'Deneme talep notu',
    durum: 'taslak', iptalNedeni: '', agirliklar: null, kalemler: [{ id: randomUUID(), katalogId: null, ad: 'Deneme rulman', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
    teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
  });
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (t: Record<string, unknown> & { id: string }) => post(c.sa, `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const istekli = async (firmalar: number[]): Promise<Talep> => {
    const t = tamam<Talep>(await post(c.sa, '/satin-alma-talepleri/ac', yeniTalep()));
    return tamam<Talep>(await kaydet({ ...govde(t), durum: 'teklif_isteniyor', teklifIstekleri: firmalar.map((firmaId) => ({ firmaId, gonderim: '2026-10-05', sonTarih: '2026-10-09' })) }));
  };
  const rfqNo = async (id: string) => (await ortam!.sahip.tek<{ rfq_no: string | null }>('SELECT rfq_no FROM satin_alma_talep WHERE id = $1', [id]))?.rfq_no;
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await ortam!.vt.tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    await ortam!.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
    });
    return giris(kullaniciAdi);
  }
  let talepId = '';

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('sa_talep_sureci');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.talep = await rolluKisi('cam', 'cam');
    c.talep2 = await rolluKisi('bakim', 'bakim');
    c.plan = await rolluKisi('planlama', 'planlama_proje');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.operator = await rolluKisi('operator', 'operator');
    const firma = async (ad: string) => {
      const f = tamam<{ firma: { id: number } }>(await post(c.yonetici, '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam(await post(c.sa, '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 3, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firma('Deneme Tedarik A');
    firmaB = await firma('Deneme Tedarik B');
    const r = await app.inject({ method: 'POST', url: '/api/satin-alma-talepleri/hizli-ac', headers: { cookie: c.talep, 'istek-kimligi': randomUUID() },
      payload: { kategori: 'Kalite', id: randomUUID(), aciklama: 'Deneme not', kalemler: [{ ad: 'Deneme eldiven', birim: 'çift', miktar: '2' }] } });
    assert.equal(r.statusCode, 200, r.body);
    talepId = (r.json() as Talebim).id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('uç tanımı: var olan talep-ac işlemi, yeni işlem yok', () => {
    assert.equal(uclar.find((x) => x.yol === '/satin-alma-taleplerim/:id/surec')?.yetki, 'satin-alma.talep-ac');
  });

  test('izinli: talep eden süreci alır, satın alma bölümleri kapalı; yönetici satın alma ve fiyat bayrağıyla alır', async () => {
    const r = await al(c.talep, talepId);
    assert.equal(r.statusCode, 200, r.body);
    const s = r.json() as TalepSureci;
    assert.deepEqual({ ...s, gecmis: s.gecmis.map((o) => [o.olay, o.kisiAdi, o.ayrinti]) },
      { talepId, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [['acildi', 'Deneme cam', null]] });
    const y = await al(c.yonetici, talepId);
    assert.equal(y.statusCode, 200, y.body);
    assert.deepEqual([(y.json() as TalepSureci).satinAlmaGorur, (y.json() as TalepSureci).fiyatGorur], [true, true]);
  });

  test('yasak: işlemi olmayan 403, kimliksiz 401, olmayan talep 404', async () => {
    assert.equal((await al(c.operator, talepId)).statusCode, 403);
    assert.equal((await al('', talepId)).statusCode, 401);
    const yok = await al(c.talep, randomUUID());
    assert.equal(yok.statusCode, 404, yok.body);
    assert.equal((yok.json() as { mesaj: string }).mesaj, ILETILER.talepYok);
  });

  test('4414 kapsam (T1, T3): hepsi başkasının talebini izin listesiyle getirir; varsayılan benim getirmez; işlemsiz 403', async () => {
    const baskasi = tamam<TaleplerimCevabi>(await liste(c.talep2, 'hepsi')).talepler.find((x) => x.id === talepId);
    assert.ok(baskasi, 'başkasının talebi hepsi kapsamında gelmeli');
    assert.deepEqual([baskasi.benim, baskasi.talepEdenAdi, baskasi.aciklama, baskasi.surum, baskasi.duzenlenebilir], [false, 'Deneme cam', undefined, undefined, undefined]);
    assert.doesNotMatch(JSON.stringify(baskasi), /Deneme not/);
    assert.equal(tamam<TaleplerimCevabi>(await liste(c.talep2)).talepler.some((x) => x.id === talepId), false);
    assert.equal(tamam<TaleplerimCevabi>(await liste(c.talep2, 'benim')).talepler.some((x) => x.id === talepId), false);
    const kendi = tamam<TaleplerimCevabi>(await liste(c.talep, 'hepsi')).talepler.find((x) => x.id === talepId)!;
    assert.deepEqual([kendi.benim, kendi.aciklama, kendi.sebep, kendi.rfqNo, kendi.teklifOzeti], [true, 'Deneme not', 'elle', null, null]);
    assert.equal((await liste(c.operator, 'hepsi')).statusCode, 403);
  });

  test('4414 RFQ no (T12): ilk teklif isteğinde ayardaki kalıpla bir kez; sonraki istekte ve eski sürümle yazmada değişmez; iki talep iki numara', async () => {
    const t = await istekli([firmaA]);
    assert.match(t.rfqNo ?? '', /^RFQ-\d{4}-\d{3}$/);
    assert.equal(await rfqNo(t.id), t.rfqNo);
    const ikinci = tamam<Talep>(await kaydet({ ...govde(t), teklifIstekleri: [...t.teklifIstekleri, { firmaId: firmaB, gonderim: '2026-10-06', sonTarih: null }] }));
    assert.equal(ikinci.rfqNo, t.rfqNo);
    const eski = await kaydet({ ...govde(t), teklifIstekleri: [{ firmaId: firmaB, gonderim: '2026-10-07', sonTarih: null }] });
    assert.equal(eski.statusCode, 409, eski.body);
    assert.equal(await rfqNo(t.id), t.rfqNo);
    const baska = await istekli([firmaB]);
    assert.ok(baska.rfqNo !== null && baska.rfqNo !== t.rfqNo, 'ikinci talep kendi numarasını alır');
    const satir = tamam<TaleplerimCevabi>(await liste(c.talep2, 'hepsi')).talepler.find((x) => x.id === t.id)!;
    assert.deepEqual([satir.rfqNo, satir.teklifOzeti, satir.oncelik], [t.rfqNo, { soruldu: 2, fiyatVeren: 0 }, 'acil']);
    const taslak = tamam<Talep>(await post(c.sa, '/satin-alma-talepleri/ac', yeniTalep()));
    assert.equal(await rfqNo(taslak.id), null);
  });

  test('4414 süreç (6, T2, T11): talep eden firma, fiyat ve notu görmez; planlama firmayı görür, fiyatı ve notu görmez; satın alma hepsini görür', async () => {
    const t = await istekli([firmaA, firmaB]);
    const teklif = {
      id: randomUUID(), firmaId: firmaA, tedarikciAdi: 'Deneme Tedarik A', teklifTarihi: '2026-10-08', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0',
      nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '',
      ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: t.kalemler[0]!.id, birimFiyat: '7319.25' }],
    };
    tamam<Talep>(await kaydet({ ...govde(t), durum: 'degerlendirme', teklifler: [teklif],
      hareketler: [...t.hareketler, { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Deneme satın alma notu' }] }));
    const talepEden = tamam<TalepSureci>(await al(c.talep2, t.id));
    assert.deepEqual([talepEden.satinAlmaGorur, talepEden.fiyatGorur, talepEden.teklifler?.rfqNo, talepEden.teklifler?.soruldu, talepEden.teklifler?.fiyatVeren], [false, false, t.rfqNo, 2, 1]);
    assert.deepEqual(talepEden.teklifler!.firmalar.map((f) => [f.ad, f.fiyatVerdi, f.secildi, f.toplam]), [[null, true, null, null], [null, false, null, null]]);
    assert.doesNotMatch(JSON.stringify(talepEden), /Deneme Tedarik|Deneme satın alma notu|7319\.25|73192\.50/);
    assert.deepEqual(talepEden.gecmis.filter((o) => o.olay === 'teklif_istendi' || o.olay === 'fiyat_geldi').map((o) => o.ayrinti), ['2 firmaya', '1 firmadan']);
    const plan = tamam<TalepSureci>(await al(c.plan, t.id));
    assert.deepEqual(plan.teklifler!.firmalar.map((f) => [f.ad, f.toplam]), [['Deneme Tedarik A', null], ['Deneme Tedarik B', null]]);
    assert.equal(plan.gecmis.find((o) => o.olay === 'not' && o.kisiAdi === 'Deneme satinalma')?.ayrinti, null);
    const sa = tamam<TalepSureci>(await al(c.sa, t.id));
    assert.deepEqual([sa.fiyatGorur, sa.teklifler!.firmalar[0]!.toplam, sa.teklifler!.firmalar[0]!.paraBirimi], [true, '73192.50', 'TRY']);
    assert.ok(sa.gecmis.some((o) => o.ayrinti === 'Deneme satın alma notu'));
  });

  test('4414 gelen ve sipariş (T7, T9, T14): kalem gelen toplamı yalnız kalem biriminde; sahibi tedarikçiyi görür, başkası görmez; satırlar kendi biriminde', async () => {
    const o = ortam!.sahip;
    const kisi = (await o.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'cam'"))!.id;
    const [t, k1, k2, k3, tk] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await o.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni, rfq_no)
                   VALUES ($1, 2099, 91001, 'Deneme siparişli talep', $2, $2, 'siparis_verildi', '', 'RFQ-ORN-900')`, [t, kisi]);
    for (const [id, sira, birim] of [[k1, 1, 'adet'], [k2, 2, 'adet'], [k3, 3, 'adet']] as const) {
      await o.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, $3, $4, 10, $5)", [t, id, sira, `Deneme kalem ${sira}`, birim]);
    }
    await o.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, tedarikci_adi, para_birimi, teklif_tarihi, termin_gun) VALUES ($1, $2, $3, 'Deneme Tedarik A', 'TRY', '2099-01-05', 7)", [t, tk, firmaA]);
    await o.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2099-01-06')", [t, tk]);
    await o.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_tarihi, beklenen_teslim) VALUES ($1, $2, 'SP-ORN-900', '2099-01-07', '2099-02-01')", [t, tk]);
    await o.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet'), ($1, $2, $4, 4, 'kg'), ($1, $2, $5, 10, 'adet')", [t, tk, k1, k2, k3]);
    const satir = async (kalemId: string) => (await o.tek<{ id: number }>('SELECT id FROM satin_alma_siparis_satiri WHERE kalem_id = $1', [kalemId]))!.id;
    const teslim = async (kalemId: string, miktar: string, ek: number) => o.sorgu(
      'INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, kisi_id, stok_miktar) VALUES ($1, $2, $3, $4, $3)', [await satir(kalemId), 950000 + ek, miktar, kisi]);
    await teslim(k1, '4', 1);
    await teslim(k1, '3', 2);
    await teslim(k2, '4', 3);
    const kendi = tamam<TaleplerimCevabi>(await liste(c.talep, 'hepsi')).talepler.find((x) => x.id === t)!;
    assert.deepEqual(kendi.kalemler.map((k) => k.gelenMiktar), ['7', null, null]);
    assert.deepEqual([kendi.rfqNo, kendi.siparisler], ['RFQ-ORN-900', [{ no: 'SP-ORN-900', teslimDurumu: 'kismi', kapanis: null }]]);
    const baskasi = tamam<TaleplerimCevabi>(await liste(c.talep2, 'hepsi')).talepler.find((x) => x.id === t)!;
    assert.deepEqual([baskasi.benim, baskasi.kalemler.map((k) => k.gelenMiktar), baskasi.siparisler], [false, ['7', null, null], [{ no: 'SP-ORN-900', teslimDurumu: 'kismi', kapanis: null }]]);
    const sahibi = tamam<TalepSureci>(await al(c.talep, t));
    assert.deepEqual(sahibi.siparisler.map((x) => [x.no, x.teslimDurumu, x.tedarikci, x.tutar, x.termin]), [['SP-ORN-900', 'kismi', 'Deneme Tedarik A', null, '2099-02-01']]);
    assert.deepEqual(sahibi.siparisler[0]!.satirlar.map((r) => [r.kalem, r.miktar, r.gelen, r.birim]),
      [['Deneme kalem 1', '10', '7', 'adet'], ['Deneme kalem 2', '4', '4', 'kg'], ['Deneme kalem 3', '10', null, 'adet']]);
    const ozge = tamam<TalepSureci>(await al(c.talep2, t));
    assert.equal(ozge.siparisler[0]!.tedarikci, null);
    assert.doesNotMatch(JSON.stringify(ozge), /Deneme Tedarik/);
    assert.ok(ozge.gecmis.some((x) => x.olay === 'siparis_verildi' && x.ayrinti === 'SP-ORN-900'));
    // 4582: statü talep eden görünümünden değil tam talepten; liste merkezle aynı.
    const merkez = tamam<AcilisCevabi>(await app.inject({ method: 'GET', url: '/api/satin-alma-acilis', headers: { cookie: c.sa } })).talepler.find((x) => x.id === t)!;
    assert.deepEqual([kendi.statu, baskasi.statu, merkez.statu], ['kismi_geldi', 'kismi_geldi', 'kismi_geldi']);
  });

  test('4582: siparişi tam verilmiş talep Talepler listesinde "siparişte", merkezle aynı; eksik siparişte kısmi; teslimde kısmi geldi ve karşılandı', async () => {
    const o = ortam!.sahip;
    const kisi = (await o.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'cam'"))!.id;
    const [t, k1, k2, tk] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await o.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni)
                   VALUES ($1, 2099, 91002, 'Deneme tam siparişli talep', $2, $2, 'siparis_verildi', '')`, [t, kisi]);
    await o.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 1, 'Deneme kalem 1', 399, 'adet'), ($1, $3, 2, 'Deneme kalem 2', 5, 'adet')", [t, k1, k2]);
    await o.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, tedarikci_adi, para_birimi, teklif_tarihi, termin_gun) VALUES ($1, $2, $3, 'Deneme Tedarik A', 'TRY', '2099-01-05', 7)", [t, tk, firmaA]);
    await o.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2099-01-06')", [t, tk]);
    await o.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_tarihi, beklenen_teslim) VALUES ($1, $2, 'SP-ORN-901', '2099-01-07', '2099-02-01')", [t, tk]);
    await o.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 399, 'adet')", [t, tk, k1]);
    const statuler = async () => [
      tamam<TaleplerimCevabi>(await liste(c.talep, 'hepsi')).talepler.find((x) => x.id === t)!.statu,
      tamam<TaleplerimCevabi>(await liste(c.talep2, 'hepsi')).talepler.find((x) => x.id === t)!.statu,
      tamam<TaleplerimCevabi>(await liste(c.plan, 'hepsi')).talepler.find((x) => x.id === t)!.statu,
      tamam<AcilisCevabi>(await app.inject({ method: 'GET', url: '/api/satin-alma-acilis', headers: { cookie: c.sa } })).talepler.find((x) => x.id === t)!.statu,
    ];
    assert.deepEqual(await statuler(), Array(4).fill('kismi_sipariste'));
    await o.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 5, 'adet')", [t, tk, k2]);
    assert.deepEqual(await statuler(), Array(4).fill('sipariste'));
    const satir = async (kalemId: string) => (await o.tek<{ id: number }>('SELECT id FROM satin_alma_siparis_satiri WHERE kalem_id = $1', [kalemId]))!.id;
    const teslim = async (kalemId: string, miktar: string, ek: number) => o.sorgu(
      'INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, kisi_id, stok_miktar) VALUES ($1, $2, $3, $4, $3)', [await satir(kalemId), 951000 + ek, miktar, kisi]);
    await teslim(k1, '399', 1);
    assert.deepEqual(await statuler(), Array(4).fill('kismi_geldi'));
    // 5692: ikinci kalem gelmeden kapatılır; başkasının talebinde de aynı metin, fiyatsız.
    await o.sorgu("UPDATE satin_alma_siparis SET logo_kayit_no = '569203', logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kapatma_durumu = 'bekliyor' WHERE talep_id = $1", [t]);
    assert.deepEqual(await statuler(), Array(4).fill('kalani_kapatildi'));
    for (const cerez of [c.talep, c.talep2]) {
      const satiri = tamam<TaleplerimCevabi>(await liste(cerez, 'hepsi')).talepler.find((x) => x.id === t)!;
      assert.deepEqual([satiri.siparisler, satiri.kalemler.map((x) => x.kapanis ?? null)], [[{ no: 'SP-ORN-901', teslimDurumu: 'kismi', kapanis: 'kalani' }], [null, 'gelmeden']]);
      const surec = tamam<TalepSureci>(await al(cerez, t));
      assert.deepEqual([surec.siparisler[0]!.kapanis, surec.siparisler[0]!.teslimDurumu, surec.siparisler[0]!.tutar], ['kalani', 'kismi', null]);
      assert.deepEqual(surec.siparisler[0]!.satirlar.map((r) => [r.kalem, r.gelen, r.kapanis]), [['Deneme kalem 1', '399', null], ['Deneme kalem 2', null, 'gelmeden']]);
    }
    await o.sorgu('UPDATE satin_alma_siparis SET logo_kapatma_durumu = NULL WHERE talep_id = $1', [t]);
    await teslim(k2, '5', 2);
    assert.deepEqual(await statuler(), Array(4).fill('karsilandi'));
  });

  test('4417 kararOnayli (T1): onayda ve son onay "onay" ise true; onaysız, ret, geri dönen ve başka durum false; vekil onayı sayılır; sipariş kuralıyla aynı', async () => {
    const o = ortam!.sahip;
    const kisi = async (ad: string) => (await o.tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [ad]))!.id;
    const [cam, sa, vekil] = [await kisi('cam'), await kisi('satinalma'), await kisi('bakim')];
    let sira = 91100;
    const talep = async (durum: string, onaylar: ('onay' | 'ret')[], onaylayan = sa) => {
      const id = randomUUID();
      await o.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni)
                     VALUES ($1, 2099, $2, 'Deneme onay talebi', $3, $3, $4, '')`, [id, sira++, cam, durum]);
      await o.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 1, 'Deneme kalem', 1, 'adet')", [id, randomUUID()]);
      for (const [i, sonuc] of onaylar.entries()) {
        await o.sorgu(`INSERT INTO satin_alma_onay (id, talep_id, zaman, kisi_id, sonuc, notlar) VALUES ($1, $2, $3, $4, $5, $6)`,
          [randomUUID(), id, `2099-01-0${i + 1}T10:00:00Z`, i === onaylar.length - 1 ? onaylayan : sa, sonuc, sonuc === 'ret' ? 'Deneme ret notu' : '']);
      }
      return { id, onaylar };
    };
    const durumlar = {
      onaysiz: await talep('onayda', []),
      onayli: await talep('onayda', ['onay']),
      geriAlinan: await talep('onayda', ['onay', 'ret']),
      vekilOnayi: await talep('onayda', ['ret', 'onay'], vekil),
      degerlendirmeye: await talep('degerlendirme', ['onay']),
      sipariste: await talep('siparis_verildi', ['onay']),
    };
    const beklenen = { onaysiz: false, onayli: true, geriAlinan: false, vekilOnayi: true, degerlendirmeye: false, sipariste: false };
    const oku = async (cerez: string) => {
      const liste = tamam<TaleplerimCevabi>(await app.inject({ method: 'GET', url: '/api/satin-alma-taleplerim?sinir=500&kapsam=hepsi', headers: { cookie: cerez } })).talepler;
      return Object.fromEntries(Object.entries(durumlar).map(([ad, t]) => [ad, liste.find((x) => x.id === t.id)!]));
    };
    const sahibi = await oku(c.talep);
    const baskasi = await oku(c.talep2);
    assert.deepEqual(Object.fromEntries(Object.entries(sahibi).map(([ad, x]) => [ad, x.kararOnayli])), beklenen, 'talep eden kendi talebinde');
    assert.deepEqual(Object.fromEntries(Object.entries(baskasi).map(([ad, x]) => [ad, [x.benim, x.kararOnayli]])),
      Object.fromEntries(Object.entries(beklenen).map(([ad, v]) => [ad, [false, v]])), 'izin listesinden (herkesGorunumu) gelen');
    assert.doesNotMatch(JSON.stringify(baskasi), /Deneme ret notu/);
    for (const ad of ['onaysiz', 'onayli', 'geriAlinan', 'vekilOnayi'] as const) {
      assert.equal(siparisReddi('onayda', 'siparis_verildi', true, durumlar[ad].onaylar.map((sonuc) => ({ sonuc }))) === null, beklenen[ad], `${ad}: sipariş kuralıyla aynı`);
    }
  });
});
