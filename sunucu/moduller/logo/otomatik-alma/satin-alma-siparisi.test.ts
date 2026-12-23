import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { LOGODAN_SIPARIS_ILETILERI, logoBagliAcikSiparisler, malzemeGelisTarihleri, siparisLogoDevriniBagla } from '../../satin-alma/disari.ts';
import { bekleyenler } from './bekleyen.ts';
import { DEVIR_BAGI_ILETILERI, devirBagla } from './devir-bagi.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { LOGODAN_SATIN_ALMA_ILETILERI, SATIN_ALMA_SIPARISI_ILETILERI } from '../logodan-satin-alma-kurallari.ts';
import { sahteBelgeIcerigiKur } from '../sahte-belge-icerigi.ts';
import type { SahteBelgeIcerigi } from '../sahte-belge-icerigi.ts';
import { sahteDegisenlerKur } from '../sahte-degisenler.ts';
import type { SahteDegisenler } from '../sahte-degisenler.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteSatinAlmaSiparisiKur } from '../sahte-satin-alma-siparisi.ts';
import type { SahteSatinAlma } from '../sahte-satin-alma-siparisi.ts';
import { CORE_A_AL_ILETILERI, SATIR_BEKLIYOR, SATIS_SIPARISI_ILETILERI } from './kurallar.ts';
import { SATIN_ALMA_SIPARISI_TURU } from './satin-alma-siparisi.ts';
import { coreaAl, gecmisIcerikleriOku, isaretlileriDegerlendir, kartHazir, turuCalistir } from './servis.ts';

// 4419 S1 (SENKRON): Logo satın alma siparişinin otomatik alınması. Köprü 127.0.0.1'deki sahte yardımcıdır; Logo'ya yazma isteği çıkmaz.
// Saat sabittir (turlar SIMDI'den ileri verilir). Veri uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-12T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);
const CARI = 'ORN-T-SA';

interface Fis { ref: number; no: string; kod: string; ek?: Record<string, unknown>; satirEk?: Record<string, unknown>; termin?: string | null; icerikYok?: boolean; aciklama?: string }

describe('4419 S1: Logo satın alma siparişi otomatik alma, sahte köprüyle (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let liste: SahteSatinAlma;
  let belge: SahteBelgeIcerigi;
  let degisen: SahteDegisenler;
  let yoneticiId = 0;
  let acanId = 0;
  let okurId = 0;
  let kartKodu = '';
  let firmaId = 0;
  let yoneticiCerezi = '';
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 });
  const tur = (kisiId: number, simdi: Date) => turuCalistir(ortam.vt, istemci(), SATIN_ALMA_SIPARISI_TURU, kisiId, ACILMA, simdi);
  const yazmalar = (): string[] => kopru.istekler.filter((i) => i.yontem !== 'GET').map((i) => i.yol);
  const ayna = (ref: number) => ortam.sahip.tek<{ durum: string; nedenler: string[]; core_id: number | null; core_no: string | null; satirlar: { eksik: string | null; aciklama?: string | null }[] }>(
    "SELECT durum, nedenler, core_id, core_no, satirlar FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = $1", [ref]);
  const siparis = (id: number) => ortam.sahip.tek<{
    talep_id: string; no: string; siparis_no: string; logodan_alindi: boolean; logo_kayit_no: string; logo_gonderim_durumu: string; beklenen_teslim: string;
    talep_durumu: string; talep_eden: number; para: string; kaynak: string; onay: number;
  }>(
    `SELECT p.talep_id, p.no, p.siparis_no, p.logodan_alindi, p.logo_kayit_no, p.logo_gonderim_durumu, p.beklenen_teslim::text,
            t.durum AS talep_durumu, t.talep_eden_kisi_id AS talep_eden, q.para_birimi::text AS para, q.kaynak,
            (SELECT count(*)::int FROM satin_alma_onay o WHERE o.talep_id = t.id) AS onay
       FROM satin_alma_siparis p JOIN satin_alma_talep t ON t.id = p.talep_id JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
      WHERE p.id = $1`, [id]);
  const siparisSayisi = async (logoKayitNo: number): Promise<number> =>
    (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_siparis WHERE logo_kayit_no = $1', [String(logoKayitNo)]))!.n;

  // Logo'da bir fiş: liste başlığı, belge içeriği (tutar, satır türü, sevk) ve sipariş içeriği (satır termini).
  function fisEkle(f: Fis): void {
    const durum = (f.ek?.['status'] as number | undefined) ?? 4;
    const ortak = { logicalRef: f.ref, number: f.no, date: '2026-11-28', arpCode: CARI, cancelled: false, currencyType: 0, ...f.ek };
    liste.basliklar.push({ ...ortak, status: durum, grossTotal: 1000, netTotal: 1200 });
    belge.belgeler.push({
      type: 'satin-alma-siparisi', ...ortak, status: durum, docNumber: null, arpName: 'ORN tedarikci', paymentPlanCode: null, projectCode: null,
      rate: 0, grossTotal: 1000, totalDiscounts: 0, totalVat: 200, netTotal: 1200,
      lines: [{ logicalRef: f.ref * 10 + 1, code: f.kod, name: 'ORN mil', amount: 10, unitCode: 'adet', price: 100, total: 1000, vatRate: 20, meetAmount: 0, lineType: 0, ...f.satirEk }],
      ...f.ek,
    });
    if (f.icerikYok === true) return;
    kopru.disSiparisler.set(f.no, {
      logicalRef: f.ref, number: f.no, date: '2026-11-28', arpCode: CARI, currencyType: 0, rate: 0, status: durum, cancelled: false,
      lines: [{ logicalRef: f.ref * 10 + 1, type: 0, code: f.kod, name: 'ORN mil', quantity: 10, unitCode: 'adet', price: 100, currencyPrice: null, vatRate: 20,
        dueDate: f.termin === undefined ? '2026-12-20' : f.termin, description: f.aciklama ?? null, closed: false }],
    } as never);
  }

  async function kisi(kullaniciAdi: string, islemler: string[]): Promise<number> {
    const rol = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_sa_${kullaniciAdi.replace(/-/g, '_')}`]);
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    return ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN Kisi ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu.id);
      return id;
    });
  }

  before(async () => {
    ortam = await testVeritabaniKur('logootomatiksatinalma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'sa-yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'sa-yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    yoneticiCerezi = String(g.headers['set-cookie']).split(';')[0] ?? '';
    acanId = await kisi('sa-acan', ['satin-alma.oku', 'satin-alma.yaz']);
    okurId = await kisi('sa-okur', ['satin-alma.oku']);
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SA-', 0) ON CONFLICT DO NOTHING");
    await sahip.sorgu(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sa-1', 'hammadde', 'SA-', 1, 'aktif', $1, $2, $2)`, [JSON.stringify({ id: 'sa-1', com: { ad: 'ORN mil', birim: 'adet' } }), yoneticiId]);
    kartKodu = (await sahip.tek<{ stok_kodu: string }>("SELECT stok_kodu FROM malzeme_katalog_karti WHERE kimlik = 'sa-1'"))!.stok_kodu;
    const firma = await app.inject({
      method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: yoneticiCerezi, 'istek-kimligi': randomUUID() },
      payload: { ad: 'ORN tedarikci', tur: 'tedarikci', logoCariKodu: CARI },
    });
    assert.equal(firma.statusCode, 200, firma.body);
    firmaId = firma.json<{ firma: { id: number } }>().firma.id;
    const c = await app.inject({
      method: 'POST', url: '/api/ayarlar/logo.baglanti/degistir', headers: { cookie: yoneticiCerezi, 'istek-kimligi': randomUUID() }, payload: { deger: true },
    });
    assert.equal(c.statusCode, 200, c.body);

    kopru = await sahteKopruAc();
    liste = sahteSatinAlmaSiparisiKur(kopru);
    belge = sahteBelgeIcerigiKur(kopru);
    degisen = sahteDegisenlerKur(kopru);
    fisEkle({ ref: 401, no: 'ORN-SA-1', kod: kartKodu });
    fisEkle({ ref: 402, no: 'ORN-SA-2', kod: kartKodu, ek: { status: 1 } });
    fisEkle({ ref: 403, no: 'ORN-SA-3', kod: kartKodu, ek: { arpCode: 'ORN-T-YOK' } });
    fisEkle({ ref: 404, no: 'ORN-SA-4', kod: 'ORN-YOK-9', aciklama: 'ORN satir notu' });
    fisEkle({ ref: 405, no: 'ORN-SA-5', kod: kartKodu, termin: null });
    fisEkle({ ref: 406, no: 'ORN-SA-6', kod: kartKodu, icerikYok: true });
    fisEkle({ ref: 399, no: 'ORN-SA-0', kod: kartKodu, ek: { date: '2026-10-30' } });
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('SA-1 sağlam fiş anahtarı açan adına onaysız sipariş olarak açılır; Logo kaynaklı, gönderilmiş, Logo satır no ve terminiyle', async () => {
    await tur(acanId, SIMDI);
    const a = await ayna(401);
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    const p = await siparis(a.core_id!);
    assert.equal(a.core_no, p?.no);
    assert.deepEqual(
      [p?.talep_durumu, p?.onay, p?.talep_eden, p?.logodan_alindi, p?.logo_kayit_no, p?.logo_gonderim_durumu, p?.siparis_no, p?.para, p?.kaynak, p?.beklenen_teslim],
      ['siparis_verildi', 0, acanId, true, '401', 'gonderildi', 'ORN-SA-1', 'TRY', 'siparis', '2026-12-20'],
      'onay kaydı yok (Madde 3 a); Logo kuyruklarına girmez (logodan_alindi + gönderildi)');
    const satir = await ortam.sahip.tek<{ logo_satir_ref: string; miktar: string; beklenen_teslim: string }>(
      'SELECT logo_satir_ref, miktar::text, beklenen_teslim::text FROM satin_alma_siparis_satiri WHERE talep_id = $1', [p!.talep_id]);
    assert.deepEqual(satir, { logo_satir_ref: '4011', miktar: '10.0000', beklenen_teslim: '2026-12-20' });
    const fiyat = await ortam.sahip.tek<{ f: string }>('SELECT birim_fiyat::text AS f FROM satin_alma_teklif_satiri WHERE talep_id = $1', [p!.talep_id]);
    assert.equal(Number(fiyat?.f), 100);
    const hareket = await ortam.sahip.tek<{ metin: string }>("SELECT metin FROM satin_alma_hareket WHERE talep_id = $1 AND metin LIKE 'Logo''dan alındı: satın alma%'", [p!.talep_id]);
    assert.equal(hareket?.metin, LOGODAN_SIPARIS_ILETILERI.hareket('ORN-SA-1', 'Logo otomatik alma (ORN Kisi sa-acan)'));
    const iz = await ortam.sahip.tek<{ kisi_id: number; govde: { kaynak: string; siparisId: number } }>(
      "SELECT kisi_id, govde FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'siparisId' = $1", [String(a.core_id)]);
    assert.deepEqual([iz?.kisi_id, iz?.govde.kaynak], [acanId, 'Logo otomatik alma']);
  });

  test('SA-2 öneri, tedarikçisi yok, tek satırının kartı yok ve termini okunamayan fiş numara ayrılıp bekler; terminsiz fiş terminsiz açılır (4763)', async () => {
    assert.deepEqual((await ayna(402))?.nedenler, [LOGODAN_SATIN_ALMA_ILETILERI.oneri]);
    const a3 = await ayna(403);
    assert.deepEqual([a3?.durum, a3?.nedenler[0]], ['salt', LOGODAN_SATIN_ALMA_ILETILERI.firmaYok('ORN-T-YOK')]);
    const a4 = await ayna(404);
    assert.deepEqual([a4?.durum, a4?.nedenler, a4?.satirlar.map((k) => k.eksik)], ['salt', [LOGODAN_SATIN_ALMA_ILETILERI.kartYok('ORN-YOK-9')], ['CORE\'da yok']]);
    // 4552: Logo satır açıklaması sipariş içeriğinden aynaya yazılır; içerik okunamayan fişte açıklama yok.
    assert.deepEqual(a4?.satirlar.map((k) => k.aciklama), ['ORN satir notu']);
    assert.deepEqual((await ayna(406))?.satirlar.map((k) => k.aciklama ?? null), [null]);
    const a5 = (await ayna(405))!;
    assert.deepEqual([a5.durum, a5.nedenler], ['alindi', [LOGODAN_SATIN_ALMA_ILETILERI.terminYok]]);
    assert.equal((await siparis(a5.core_id!))?.beklenen_teslim, null);
    const nolar = await ortam.sahip.sorgu<{ ref: string; no: string | null }>(
      "SELECT logo_kayit_no::text AS ref, ayrilan_no AS no FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = ANY('{402,403,404,405,406}') ORDER BY logo_kayit_no");
    assert.deepEqual(nolar.map((x) => x.no !== null), [true, true, true, false, true], 'bekleyen fişe numara ayrılır, açılana ayrılmaz');
    const alinanNolar = await ortam.sahip.sorgu<{ no: string }>('SELECT no FROM satin_alma_siparis');
    assert.equal(new Set([...nolar.flatMap((x) => x.no ?? []), ...alinanNolar.map((x) => x.no)]).size, 4 + alinanNolar.length, 'numaralar ortak sayaçtan, çakışmaz');
    assert.deepEqual((await ayna(406))?.nedenler, [SATIN_ALMA_SIPARISI_ILETILERI.terminOkunamadi]);
    for (const ref of [402, 403, 404, 406]) assert.equal(await siparisSayisi(ref), 0, `${ref} siparişi açılmaz`);
    // 4540: anahtar açılmadan önceki tarihli fiş aynaya başlıkla girer, kendiliğinden alınmaz ("CORE'a al" bekler).
    const g = await ayna(399);
    assert.deepEqual([g?.durum, g?.nedenler, g?.satirlar, g?.core_id], ['salt', [CORE_A_AL_ILETILERI.gecmis], [], null]);
    assert.equal(await siparisSayisi(399), 0);
  });

  test('SA-3 öneri fiş Logo\'da sevk edilebilir yapılınca 30 dk sonraki turda içerik yeniden okunur, ayrılmış numarasıyla alınır', async () => {
    for (const x of [...liste.basliklar, ...belge.belgeler]) if (x['logicalRef'] === 402) x['status'] = 4;
    (kopru.disSiparisler.get('ORN-SA-2') as unknown as Record<string, unknown>)['status'] = 4;
    const ayrilan = (await ortam.sahip.tek<{ no: string }>("SELECT ayrilan_no AS no FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = 402"))!.no;
    await tur(acanId, sonra(10));
    assert.equal((await ayna(402))?.durum, 'salt', '30 dk dolmadan denenmez');
    await tur(acanId, sonra(31));
    const a = await ayna(402);
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    assert.equal((await siparis(a.core_id!))?.logodan_alindi, true);
    assert.deepEqual([a.core_no, (await siparis(a.core_id!))?.no], [ayrilan, ayrilan]);
  });

  test('SA-4 çift sayım şüphesi "bekliyor": Logo numarası CORE sipariş numarası; aynı firmaya sonucu bilinmeyen CORE gönderimi', async () => {
    const coreNo = (await ayna(401))!.core_no!;
    fisEkle({ ref: 407, no: ` ${coreNo.toLowerCase()} `, kod: kartKodu });
    await tur(acanId, sonra(40));
    assert.deepEqual([(await ayna(407))?.durum, (await ayna(407))?.nedenler], ['bekliyor', [SATIS_SIPARISI_ILETILERI.numaraCoreda]]);
    const id = (await ayna(401))!.core_id!;
    await ortam.sahip.sorgu(
      `INSERT INTO logo_giden (belge_turu, belge_no, islem, son_deneme, son_sonuc, son_hata, logo_kayit_no)
       VALUES ('siparis', $1, 'gonder', $2, 'belirsiz', 'ORN zaman aşımı', NULL)`, [id, SIMDI]);
    fisEkle({ ref: 408, no: 'ORN-SA-8', kod: kartKodu });
    await tur(acanId, sonra(45));
    assert.deepEqual([(await ayna(408))?.durum, (await ayna(408))?.nedenler], ['bekliyor', [SATIS_SIPARISI_ILETILERI.bilinmeyenGonderim]]);
    assert.equal(await siparisSayisi(408), 0);
    await ortam.sahip.sorgu("DELETE FROM logo_giden WHERE belge_turu = 'siparis' AND belge_no = $1", [id]);
  });

  test('SA-5 anahtarı açanın satın alma yazma yetkisi yoksa sipariş açılmaz; satır "hata" ve nedeni yazar', async () => {
    fisEkle({ ref: 409, no: 'ORN-SA-9', kod: kartKodu });
    await tur(okurId, sonra(50));
    const a = await ayna(409);
    assert.equal(a?.durum, 'hata');
    assert.ok(a.nedenler.some((n) => n.includes(SATIN_ALMA_SIPARISI_ILETILERI.yetkisiz)), JSON.stringify(a.nedenler));
    assert.equal(await siparisSayisi(409), 0);
  });

  test('SA-6 USD fiş: teklif para birimi USD, sabit kur Logo kuru; TL\'ye çevrilmez', async () => {
    fisEkle({ ref: 410, no: 'ORN-SA-10', kod: kartKodu, ek: { currencyType: 1, rate: 35.5 }, satirEk: { currencyPrice: 2.8169, currencyType: 1 } });
    await tur(acanId, sonra(55));
    const a = await ayna(410);
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    const p = await siparis(a.core_id!);
    assert.equal(p?.para, 'USD');
    const kur = await ortam.sahip.tek<{ teklif: string; sabit: string }>(
      `SELECT q.kur::text AS teklif, k.kur::text AS sabit FROM satin_alma_teklif q JOIN satin_alma_sabit_kur k ON k.talep_id = q.talep_id AND k.para_birimi = 'USD'
        WHERE q.talep_id = $1`, [p!.talep_id]);
    assert.deepEqual([Number(kur?.teklif), Number(kur?.sabit)], [35.5, 35.5]);
    const fiyat = await ortam.sahip.tek<{ f: string }>(
      'SELECT birim_fiyat::text AS f FROM satin_alma_teklif_satiri WHERE talep_id = $1', [p!.talep_id]);
    assert.equal(Number(fiyat?.f), 2.8169, 'teklif birim fiyatı Logo döviz fiyatı, TL fiyat (100) değil (4464)');
  });

  test('SA-7 CORE\'a bağlı Logo kaydı ikinci sipariş açmaz; aynada "bagli" satırı CORE siparişini gösterir (ayna satırı silinip günlük tam okumada; 4428)', async () => {
    const once = await ortam.sahip.tek<{ id: number; no: string }>("SELECT id, no FROM satin_alma_siparis WHERE logo_kayit_no = '401'");
    await ortam.sahip.sorgu("DELETE FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = 401");
    await tur(acanId, sonra(60 * 25));
    const a = await ayna(401);
    assert.equal(a?.durum, 'bagli', JSON.stringify(a));
    assert.deepEqual({ id: a?.core_id, no: a?.core_no }, { id: once!.id, no: once!.no });
    assert.equal(await siparisSayisi(401), 1);
    assert.equal(firmaId > 0, true);
  });

  test('SA-8 Logo\'ya hiçbir yazma isteği gitmez; imleç en büyük kayıt numarasında, hatasız', async () => {
    assert.deepEqual(yazmalar(), []);
    const imlec = await ortam.sahip.tek<{ son_ref: string; son_hata: string | null; firma: number; donem: number }>(
      "SELECT son_ref::text, son_hata, firma, donem FROM logo_ayna_imlec WHERE tur = 'satin-alma-siparisi'");
    assert.deepEqual(imlec, { son_ref: '410', son_hata: null, firma: 1, donem: 1 });
  });

  // 4429: aynı kayıt numarası yeni dönemde başka fiştir. Bağ yalnız aynı firma ve dönemde sayılır; damgasız eski bağ dönem başlangıcıyla ayrılır.
  test('4429 DS-8, DS-5, DS-9, DS-11: alınan siparişe aynanın dönemi yazılır; yeni dönemde aynı kayıt no alınır; damgasız bağ başlangıçtan önceyse başka, sonraysa aynı dönem', async () => {
    const damga = (ref: string) => ortam.sahip.sorgu<{ id: number; f: number | null; d: number | null }>(
      'SELECT id, logo_firma AS f, logo_donem AS d FROM satin_alma_siparis WHERE logo_kayit_no = $1 ORDER BY id', [ref]);
    const aynaD = (ref: number, donem: number) => ortam.sahip.tek<{ durum: string; core_id: number | null }>(
      "SELECT durum, core_id FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = $1 AND donem = $2", [ref, donem]);
    const [e401] = await damga('401');
    assert.deepEqual({ f: e401?.f, d: e401?.d }, { f: 1, d: 1 }, 'DS-8');
    const [e402] = await damga('402');
    const [e405] = await damga('405');
    // Dönem 2 değişim anı sonra(60 * 30). 402'nin bağı damgasız ve değişimden önce; 405'inki damgasız ve değişimden sonra (aynı dönemde elle bağ, Risk R1).
    await ortam.sahip.sorgu('UPDATE satin_alma_siparis SET logo_firma = NULL, logo_donem = NULL, logo_gonderim_zamani = $2 WHERE id = $1', [e402!.id, sonra(60 * 29)]);
    await ortam.sahip.sorgu('UPDATE satin_alma_siparis SET logo_firma = NULL, logo_donem = NULL, logo_gonderim_zamani = $2 WHERE id = $1', [e405!.id, sonra(60 * 31)]);
    degisen.donem = 2;
    liste.basliklar.length = 0;
    belge.belgeler.length = 0;
    // Miktar eski siparişlerden farklı: 4430 devir kalkanı (aynı açık kalemler) bu testin konusu değil.
    for (const ref of [401, 402, 405]) fisEkle({ ref, no: `ORN-SA-2-${String(ref)}`, kod: kartKodu, satirEk: { amount: 7 } });
    await tur(acanId, sonra(60 * 30));
    const y401 = await aynaD(401, 2);
    assert.equal(y401?.durum, 'alindi', JSON.stringify(y401));
    const s401 = await damga('401');
    assert.deepEqual(s401.map((x) => [x.f, x.d]), [[1, 1], [1, 2]], 'DS-5: yeni dönemde ikinci sipariş, kendi dönemiyle');
    assert.equal(y401.core_id, s401[1]!.id);
    assert.equal((await aynaD(402, 2))?.durum, 'alindi', 'DS-9: damgasız bağ dönem başlangıcından önce: başka dönem');
    assert.equal(await siparisSayisi(402), 2);
    assert.deepEqual(await aynaD(405, 2), { durum: 'bagli', core_id: e405!.id }, 'DS-9/DS-11: damgasız bağ başlangıçtan sonra: aynı dönem, ikinci sipariş yok');
    assert.equal(await siparisSayisi(405), 1);
    assert.deepEqual(yazmalar(), []);
  });

  // 4430: dönem 2'de (başlangıç sonra(60 * 30)) önceki dönemden devredilmiş olabilecek fiş alınmaz, "bekliyor"; eski kayıt kapanınca alınır.
  test('4430 DV-1, DV-3, DV-4, DV-9, DV-2: eski Logo numarası ya da aynı açık kalemler "bekliyor"; farklı kalem alınır; eski sipariş kapanınca alınır', async () => {
    const aynaD = (ref: number) => ortam.sahip.tek<{ durum: string; nedenler: string[] }>(
      "SELECT durum, nedenler FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = $1 AND donem = 2", [ref]);
    const eski = (await ortam.sahip.tek<{ id: number; no: string }>("SELECT id, no FROM satin_alma_siparis WHERE logo_kayit_no = '401' AND logo_donem = 1"))!;
    fisEkle({ ref: 420, no: 'ORN-SA-1', kod: kartKodu, satirEk: { amount: 3 } });
    fisEkle({ ref: 421, no: 'ORN-SA-2-421', kod: kartKodu });
    fisEkle({ ref: 422, no: 'ORN-SA-2-422', kod: kartKodu, satirEk: { amount: 4 } });
    await tur(acanId, sonra(60 * 30 + 1));
    assert.deepEqual(await aynaD(420), { durum: 'bekliyor', nedenler: [SATIN_ALMA_SIPARISI_ILETILERI.devir(eski.no)] }, 'DV-1 C1: eski Logo numarası');
    const a421 = (await aynaD(421))!;
    assert.equal(a421.durum, 'bekliyor', JSON.stringify(a421));
    assert.ok(a421.nedenler.length === 1 && a421.nedenler[0]!.startsWith('Önceki Logo döneminden devredilmiş olabilir'), 'DV-3 C2: aynı tedarikçi, aynı açık kalem');
    assert.equal((await aynaD(422))?.durum, 'alindi', 'DV-4: kalan miktarı tutmayan fiş alınır');
    assert.deepEqual([await siparisSayisi(420), await siparisSayisi(421)], [0, 0]);
    // DV-9: koşul sürerse yeniden denemede yine "bekliyor"; eski açık siparişlerin kalanı kapatılınca sonraki denemede alınır (DV-2).
    await tur(acanId, sonra(60 * 30 + 32));
    assert.deepEqual([(await aynaD(420))?.durum, (await aynaD(421))?.durum], ['bekliyor', 'bekliyor']);
    await ortam.sahip.sorgu("UPDATE satin_alma_siparis SET logo_kapatma_durumu = 'bekliyor' WHERE logo_kayit_no IS NOT NULL AND (logo_donem IS DISTINCT FROM 2)");
    await tur(acanId, sonra(60 * 30 + 64));
    assert.deepEqual([(await aynaD(420))?.durum, (await aynaD(421))?.durum], ['alindi', 'alindi']);
    assert.deepEqual(yazmalar(), []);
  });

  // 4431 D2: dönem 3 (başlangıç sonra(60 * 40)); dönem 2'nin açık siparişleri devir adayıdır.
  test('4431 DB-1, DB-11, DB-3, DB-4: devir fişi (Logo no ya da CORE no) eski siparişe bağlanır; satır farkı ve başka tedarikçi bağlanmaz; denetimde eski ve yeni', async () => {
    const aynaD = (ref: number) => ortam.sahip.tek<{ durum: string; nedenler: string[]; core_id: number | null; core_no: string | null }>(
      "SELECT durum, nedenler, core_id, core_no FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = $1 AND donem = 3", [ref]);
    const eskisi = (logoNo: string) => ortam.sahip.tek<{ id: number; no: string; talep_id: string }>(
      "SELECT id, no, talep_id FROM satin_alma_siparis WHERE siparis_no = $1 AND logo_donem = 2 AND logo_kapatma_durumu IS NULL", [logoNo]);
    const bag = (id: number) => ortam.sahip.tek<{ k: string; f: number; d: number; r: string[] }>(
      `SELECT p.logo_kayit_no AS k, p.logo_firma AS f, p.logo_donem AS d, ARRAY(SELECT s.logo_satir_ref FROM satin_alma_siparis_satiri s
         WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id ORDER BY s.id) AS r FROM satin_alma_siparis p WHERE p.id = $1`, [id]);
    const p422 = (await eskisi('ORN-SA-2-422'))!;
    const p421 = (await eskisi('ORN-SA-2-421'))!;
    const p401 = (await eskisi('ORN-SA-2-401'))!;
    const p420 = (await eskisi('ORN-SA-1'))!;
    const siparisToplami = async () => (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_siparis'))!.n;
    const diger = await app.inject({
      method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: yoneticiCerezi, 'istek-kimligi': randomUUID() },
      payload: { ad: 'ORN tedarikci iki', tur: 'tedarikci', logoCariKodu: 'ORN-T-SA2' },
    });
    assert.equal(diger.statusCode, 200, diger.body);
    degisen.donem = 3;
    liste.basliklar.length = 0;
    belge.belgeler.length = 0;
    fisEkle({ ref: 440, no: 'ORN-SA-2-422', kod: kartKodu, satirEk: { amount: 4 } });
    fisEkle({ ref: 441, no: p421.no, kod: kartKodu });
    fisEkle({ ref: 442, no: 'ORN-SA-2-401', kod: kartKodu, satirEk: { amount: 5 } });
    fisEkle({ ref: 443, no: 'ORN-SA-1', kod: kartKodu, satirEk: { amount: 3 }, ek: { arpCode: 'ORN-T-SA2' } });
    const toplam = await siparisToplami();
    await tur(acanId, sonra(60 * 40));
    assert.deepEqual(await aynaD(440), { durum: 'bagli', nedenler: [], core_id: p422.id, core_no: p422.no }, 'DB-1 Logo no');
    assert.deepEqual(await bag(p422.id), { k: '440', f: 1, d: 3, r: ['4401'] });
    assert.deepEqual(await aynaD(441), { durum: 'bagli', nedenler: [], core_id: p421.id, core_no: p421.no }, 'DB-11 CORE no');
    assert.deepEqual(await bag(p421.id), { k: '441', f: 1, d: 3, r: ['4411'] });
    const a442 = (await aynaD(442))!;
    assert.deepEqual([a442.durum, a442.nedenler], ['bekliyor', [SATIN_ALMA_SIPARISI_ILETILERI.devir(p401.no)]], 'DB-3 satır farkı: bağlanmaz, 4430 kalkanı');
    assert.equal((await bag(p401.id))?.k, '401');
    assert.equal((await aynaD(443))?.durum, 'alindi', 'DB-4 başka tedarikçi: aday değil, yeni sipariş olarak alınır');
    assert.deepEqual((await bag(p420.id))?.d, 2);
    assert.equal(await siparisToplami(), toplam + 1, 'yalnız başka tedarikçinin fişi yeni sipariş');
    const hareket = await ortam.sahip.tek<{ metin: string }>('SELECT metin FROM satin_alma_hareket WHERE talep_id = $1 AND metin LIKE \'Logo devri:%\'', [p422.talep_id]);
    assert.equal(hareket?.metin, 'Logo devri: kayıt 422 dönem 2 -> kayıt 440 dönem 3 (otomatik bağlandı).');
    const denetim = await ortam.sahip.tek<{ kisi_id: number | null; govde: Record<string, unknown> }>(
      "SELECT kisi_id, govde FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'islem' = 'devir-bagi' AND govde->>'coreId' = $1", [String(p422.id)]);
    assert.equal(denetim?.kisi_id, null);
    assert.deepEqual([denetim?.govde['eski'], denetim?.govde['yeni'], denetim?.govde['satirlar']], [
      { kayitNo: '422', firma: 1, donem: 2 }, { kayitNo: '440', firma: 1, donem: 3 },
      [{ satirId: Number((await ortam.sahip.tek<{ id: number }>('SELECT id FROM satin_alma_siparis_satiri WHERE talep_id = $1', [p422.talep_id]))!.id), eskiRef: '4221', yeniRef: '4401' }],
    ]);
    // Yeniden turda bağlı fiş yeniden değerlendirilmez.
    await tur(acanId, sonra(60 * 40 + 32));
    assert.equal((await aynaD(440))?.durum, 'bagli');
    assert.deepEqual(yazmalar(), []);
  });

  test('4431 DB-5 yeni numaraya CORE\'da başka sipariş bağlıysa (yarış) bağlanmaz: "cakisti", hiçbir alan değişmez; değerlendirme "bekliyor" ve ileti', async () => {
    const p401 = (await ortam.sahip.tek<{ id: number; no: string }>(
      "SELECT id, no FROM satin_alma_siparis WHERE siparis_no = 'ORN-SA-2-401' AND logo_donem = 2 AND logo_kapatma_durumu IS NULL"))!;
    const p402 = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM satin_alma_siparis WHERE siparis_no = 'ORN-SA-2-402' AND logo_donem = 2"))!;
    await ortam.sahip.sorgu("UPDATE satin_alma_siparis SET logo_kayit_no = '450', logo_donem = 3 WHERE id = $1", [p402.id]);
    const sonuc = await ortam.vt.tx(async (db) => {
      const adaylar = await logoBagliAcikSiparisler(db, firmaId);
      const malzemeNo = adaylar.find((x) => x.coreId === p401.id)!.satirlar[0]!.malzemeNo;
      return devirBagla(db, 'satin-alma-siparisi', {
        logoKayitNo: 450, no: 'ORN-SA-2-401', ilkGorulme: sonra(60 * 40 + 1), satirlar: [{ anahtar: '4501', malzemeNo, miktar: '7', kalan: '7' }],
      }, { firma: 1, donem: 3 }, adaylar, (g, esle) => siparisLogoDevriniBagla(db, firmaId, g, esle));
    });
    assert.deepEqual(sonuc, { tur: 'cakisti', coreNo: p401.no });
    assert.deepEqual(await ortam.sahip.tek('SELECT logo_kayit_no, logo_donem FROM satin_alma_siparis WHERE id = $1', [p401.id]), { logo_kayit_no: '401', logo_donem: 2 });
    assert.match(DEVIR_BAGI_ILETILERI.cakisti(p401.no), /bağlanmadı, Logo'da ve CORE'da kontrol edin/);
  });

  test('SA-9 (4515) Logo\'da değişen öneri fiş değişenler ucundan 30 dk beklenmeden yeniden okunur ve alınır; başlık yenilenir', async () => {
    fisEkle({ ref: 460, no: 'ORN-SA-9', kod: kartKodu, ek: { status: 1 } });
    await tur(acanId, sonra(60 * 41));
    assert.deepEqual((await ayna(460))?.nedenler, [LOGODAN_SATIN_ALMA_ILETILERI.oneri]);
    for (const b of belge.belgeler) if (b['logicalRef'] === 460) b['status'] = 4;
    degisen.basliklar['satin-alma-siparisi'].push({
      logicalRef: 460, number: 'ORN-SA-9B', date: '2026-11-28', arpCode: CARI, arpName: null, currencyType: 0, netAmount: 1200, status: 4, cancelled: false,
      modifiedAt: sonra(60 * 41 + 2).toISOString(),
    });
    await tur(acanId, sonra(60 * 41 + 5));
    const a = await ortam.sahip.tek<{ logo_no: string; durum: string }>(
      "SELECT logo_no, durum FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = 460");
    assert.deepEqual([a?.logo_no, a?.durum], ['ORN-SA-9B', 'alindi']);
    assert.equal(await siparisSayisi(460), 1);
    assert.deepEqual(yazmalar(), []);
  });

  test('SA-10 (Test 4515 D3c, 4763) tam okumada Logo\'da silinen, numara ayrılmış fiş iptal olarak kalır; alınmış fiş listede olmasa da kalır', async () => {
    fisEkle({ ref: 470, no: 'ORN-SA-10', kod: kartKodu, ek: { status: 1 } });
    fisEkle({ ref: 471, no: 'ORN-SA-11', kod: kartKodu, ek: { status: 1 } });
    await tur(acanId, sonra(60 * 42));
    assert.equal((await ayna(470))?.durum, 'salt');
    for (const ref of [470, 460]) liste.basliklar.splice(liste.basliklar.findIndex((b) => b['logicalRef'] === ref), 1);
    await tur(acanId, sonra(60 * 42 + 3 * 24 * 60));
    assert.equal((await ayna(470))?.durum, 'iptal');
    assert.equal((await ayna(460))?.durum, 'alindi');
    assert.equal((await ayna(471))?.durum, 'salt');
  });
  test('SA-11 (4540) senkrondan önceki sipariş aynaya başlıkla girer; kalemler istekle okunur; "CORE\'a al" yalnız kalan miktarı açar, tamamı sevkli alınmaz', async () => {
    await ortam.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ('logo.satin-alma-siparisi-otomatik-alma', 'true'::jsonb, $1, $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`,
      [acanId, ACILMA]);
    fisEkle({ ref: 480, no: 'ORN-SA-G1', kod: kartKodu, ek: { date: '2026-10-20' }, satirEk: { meetAmount: 4 } });
    fisEkle({ ref: 481, no: 'ORN-SA-G2', kod: kartKodu, ek: { date: '2026-10-21' }, satirEk: { meetAmount: 10 } });
    fisEkle({ ref: 482, no: 'ORN-SA-G3', kod: 'ORN-YOK-8', ek: { date: '2026-10-22' } });
    await tur(acanId, sonra(60 * 50 + 3 * 24 * 60));
    for (const ref of [480, 481, 482]) {
      const a = await ayna(ref);
      assert.deepEqual([a?.durum, a?.nedenler[0], a?.satirlar, a?.core_id], ['salt', CORE_A_AL_ILETILERI.gecmis, [], null], `geçmiş ${String(ref)} kendiliğinden alınmaz`);
    }
    const okuma = await ortam.vt.tx((db) => gecmisIcerikleriOku(db, istemci(), 'satin-alma-siparisi', [482]));
    assert.deepEqual(okuma, { okunan: 1, okunamayan: 0 });
    assert.deepEqual((await ayna(482))?.satirlar.map((k) => k.eksik), [SATIN_ALMA_SIPARISI_ILETILERI.kalemEksigi('kart-yok')]);
    assert.equal((await ayna(482))?.durum, 'salt', 'içerik okumak fişi almaz');
    const al = (ref: number) => ortam.vt.tx(async (db) => {
      try {
        return await coreaAl(db, istemci(), 'satin-alma-siparisi', ref, { kisiId: acanId, onay: null, simdi: sonra(60 * 51 + 3 * 24 * 60) });
      } catch (e) {
        if (e instanceof UygulamaHatasi && e.yazilarKalir) return e;
        throw e;
      }
    });
    const r = await al(480);
    assert.ok(!(r instanceof UygulamaHatasi), r instanceof UygulamaHatasi ? r.message : '');
    assert.deepEqual([(await ayna(480))?.durum, (await ayna(480))?.core_no], ['alindi', r.coreNo]);
    const p = await siparis(r.coreId!);
    assert.deepEqual([p?.logodan_alindi, p?.logo_kayit_no], [true, '480']);
    const satir = await ortam.sahip.tek<{ miktar: string }>('SELECT miktar::text FROM satin_alma_siparis_satiri WHERE talep_id = $1', [p!.talep_id]);
    assert.equal(satir?.miktar, '6.0000', 'yalnız Logo\'da sevk edilmemiş kalan alınır');
    await assert.rejects(al(480), (h: unknown) => h instanceof UygulamaHatasi && h.message === CORE_A_AL_ILETILERI.zatenAlindi(r.coreNo));
    const tamami = await al(481);
    assert.ok(tamami instanceof UygulamaHatasi, 'tamamı sevkli geçmiş sipariş alınmaz');
    assert.equal((await ayna(481))?.durum, 'salt');
    assert.deepEqual([await siparisSayisi(480), await siparisSayisi(481), await siparisSayisi(482)], [1, 0, 0]);
    assert.deepEqual(yazmalar(), []);
  });

  // 4763 S4: çok satırlı fiş. Satırlar: [kod, miktar, fiyat, termin, belge satırı eki].
  type EkSatir = [string, number, number, string | null, Record<string, unknown>?];
  const cokSatirli = (ref: number, no: string, satirlar: EkSatir[], ek: Record<string, unknown> = {}): void => {
    fisEkle({ ref, no, kod: kartKodu, ek });
    const lines = satirlar.map(([code, amount, price, , x], i) => ({ logicalRef: ref * 10 + i + 1, code, name: `ORN ${code}`, amount, unitCode: 'adet', price, total: amount * price, vatRate: 20, meetAmount: 0, lineType: 0, ...x }));
    const toplam = lines.reduce((t, x) => t + x.total, 0);
    Object.assign(belge.belgeler.find((x) => x['logicalRef'] === ref)!, { lines, totalVat: toplam * 0.2, netTotal: toplam * 1.2 });
    (kopru.disSiparisler.get(no) as unknown as { lines: unknown[] }).lines = satirlar.map(([code, quantity, price, dueDate], i) => (
      { logicalRef: ref * 10 + i + 1, type: 0, code, name: `ORN ${code}`, quantity, unitCode: 'adet', price, currencyPrice: null, vatRate: 20, dueDate, description: null, closed: false }));
  };
  const kartEkle = async (sira: number, kimlik: string): Promise<string> => {
    await ortam.sahip.sorgu(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id) VALUES ($1, 'hammadde', 'SA-', $2, 'aktif', $3, $4, $4)`,
      [kimlik, sira, JSON.stringify({ id: kimlik, com: { ad: `ORN ${kimlik}`, birim: 'adet' } }), yoneticiId]);
    return (await ortam.sahip.tek<{ stok_kodu: string }>('SELECT stok_kodu FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.stok_kodu;
  };
  const satirlari = (siparisId: number) => ortam.sahip.sorgu<{ ref: string; miktar: string; termin: string | null; fiyat: string; kopya: boolean }>(
    `SELECT s.logo_satir_ref AS ref, s.miktar::float::text AS miktar, s.beklenen_teslim::text AS termin, f.birim_fiyat::float::text AS fiyat,
            EXISTS (SELECT 1 FROM satin_alma_siparis_kart_kopyasi k WHERE k.siparis_satiri_id = s.id) AS kopya
       FROM satin_alma_siparis p JOIN satin_alma_siparis_satiri s ON s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
       JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id WHERE p.id = $1 ORDER BY s.id`, [siparisId]);
  const plani = async (talepId: string): Promise<number> =>
    Number((await ortam.sahip.tek<{ t: string | null }>('SELECT sum(tutar)::text AS t FROM finans_siparis_odemesi WHERE satin_alma_talep_id = $1', [talepId]))?.t ?? 0);
  const eksikSatir = async (ref: number): Promise<number> => (await ortam.sahip.tek<{ n: number }>("SELECT eksik_satir AS n FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = $1 AND durum = 'alindi'", [ref]))?.n ?? -1;
  const uyanis = (dk: number) => isaretlileriDegerlendir(ortam.vt, SATIN_ALMA_SIPARISI_TURU, acanId, ACILMA, sonra(dk));
  const T0 = 60 * 60 + 4 * 24 * 60;

  test('SE-1 (4763) kartı eksik satırlı fiş tam satırlarıyla açılır; kart gelince satır kendiliğinden, bir kez eklenir; plan ve termin yenilenir', async () => {
    cokSatirli(490, 'ORN-SE-1', [[kartKodu, 10, 100, '2026-12-28'], ['SA-00002', 4, 25, '2026-12-22'], ['ORN-HIZMET', 1, 50, null, { lineType: 4 }]]);
    await tur(acanId, sonra(T0));
    const a = (await ayna(490))!;
    assert.deepEqual([a.durum, await eksikSatir(490), a.satirlar.map((k) => k.eksik)], ['alindi', 1, [null, 'CORE\'da yok', 'Malzeme dışı satır']], JSON.stringify(a));
    const once = (await siparis(a.core_id!))!;
    assert.deepEqual(await satirlari(a.core_id!), [{ ref: '4901', miktar: '10', termin: '2026-12-28', fiyat: '100', kopya: true }]);
    assert.equal(once.beklenen_teslim, '2026-12-28');
    const planOnce = await plani(once.talep_id);
    assert.equal(planOnce > 0, true);
    const not = await ortam.sahip.tek<{ notlar: string }>('SELECT notlar FROM satin_alma_talep WHERE id = $1', [once.talep_id]);
    assert.ok(not?.notlar.includes(LOGODAN_SATIN_ALMA_ILETILERI.malzemeDisi('hizmet')), not?.notlar);

    assert.equal(await kartEkle(2, 'sa-2'), 'SA-00002');
    await ortam.vt.tx((db) => kartHazir(db, 'SA-00002'));
    await Promise.all([uyanis(T0 + 1), tur(acanId, sonra(T0 + 31))]);
    await tur(acanId, sonra(T0 + 62));
    assert.deepEqual(await satirlari(a.core_id!), [
      { ref: '4901', miktar: '10', termin: '2026-12-28', fiyat: '100', kopya: true }, { ref: '4902', miktar: '4', termin: '2026-12-22', fiyat: '25', kopya: true }]);
    const s2 = (await siparis(a.core_id!))!;
    assert.deepEqual([s2.no, s2.talep_durumu, s2.beklenen_teslim, s2.onay], [once.no, 'siparis_verildi', '2026-12-22', 0]);
    assert.deepEqual([await eksikSatir(490), (await ayna(490))?.nedenler], [0, []]);
    assert.equal(await plani(once.talep_id), Math.round(planOnce * 1.1 * 100) / 100, 'ödeme planı 1000 yerine 1100 üzerinden');
    const iz = await ortam.sahip.sorgu("SELECT 1 FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'islem' = 'satir-ekle' AND govde->>'siparisId' = $1", [String(a.core_id)]);
    const hareket = await ortam.sahip.sorgu("SELECT 1 FROM satin_alma_hareket WHERE talep_id = $1 AND metin LIKE 'Siparişe Logo''daki eksik satır eklendi:%'", [once.talep_id]);
    assert.deepEqual([iz.length, hareket.length], [1, 1]);
    assert.deepEqual(yazmalar(), []);
  });

  test('SE-2 (4763, Risk R2) teslim alınmış ya da faturası bağlı siparişe satır eklenmez, nedeniyle bekler; açılınca eklenir', async () => {
    cokSatirli(491, 'ORN-SE-2', [[kartKodu, 11, 100, '2026-12-28'], ['SA-00003', 2, 10, null]]);
    cokSatirli(492, 'ORN-SE-3', [[kartKodu, 12, 100, '2026-12-28'], ['SA-00003', 3, 10, '2026-12-29']]);
    await tur(acanId, sonra(T0 + 80));
    const [a, b] = [(await ayna(491))!, (await ayna(492))!];
    const [pa, pb] = [(await siparis(a.core_id!))!, (await siparis(b.core_id!))!];
    await ortam.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'teslim_alindi' WHERE id = $1", [pa.talep_id]);
    // Fatura bağı iki yerde olabilir: finansın belgesi siparişe bağlı ya da satırı bir belgeye eşlenmiş.
    const belgeId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, satin_alma_talep_id, satin_alma_teklif_id, olusturan_id)
       SELECT 'gider', 'fatura', 'mal_alimi', $2, '2026-12-10', '2027-01-10', 'TRY', 1, 100, 20, p.talep_id, p.teklif_id, $3 FROM satin_alma_siparis p WHERE p.id = $1 RETURNING id`,
      [b.core_id, firmaId, yoneticiId]))!.id;
    await kartEkle(3, 'sa-3');
    await ortam.vt.tx((db) => kartHazir(db, 'SA-00003'));
    await uyanis(T0 + 81);
    assert.deepEqual([await eksikSatir(491), (await ayna(491))?.nedenler, (await ayna(491))?.satirlar[1]?.eksik], [1, [LOGODAN_SIPARIS_ILETILERI.teslimAlindi], SATIR_BEKLIYOR]);
    assert.deepEqual([await eksikSatir(492), (await ayna(492))?.nedenler], [1, [LOGODAN_SIPARIS_ILETILERI.faturali]]);
    assert.deepEqual([(await satirlari(a.core_id!)).length, (await satirlari(b.core_id!)).length], [1, 1]);
    const { eksikler } = await ortam.vt.tx((db) => bekleyenler(db, 'satin-alma-siparisi', true));
    assert.equal(eksikler.find((x) => x.siparisId === b.core_id)?.eksik.eklenecek, 1);
    await ortam.sahip.sorgu('UPDATE finans_belge SET satin_alma_talep_id = NULL, satin_alma_teklif_id = NULL WHERE id = $1', [belgeId]);
    await ortam.sahip.sorgu(
      'INSERT INTO satin_alma_fatura_eslemesi (belge_id, siparis_satiri_id, tutar, ekleyen_kisi_id) SELECT $2, s.id, 1, $3 FROM satin_alma_siparis_satiri s WHERE s.talep_id = $1', [pb.talep_id, belgeId, yoneticiId]);
    await ortam.vt.tx((db) => kartHazir(db, 'SA-00003'));
    await uyanis(T0 + 82);
    assert.deepEqual([await eksikSatir(492), (await ayna(492))?.nedenler], [1, [LOGODAN_SIPARIS_ILETILERI.faturali]], 'eşlenmiş satır da faturadır');
    assert.equal((await siparis(a.core_id!))?.talep_durumu, 'teslim_alindi', 'durum geri çevrilmez');
    await ortam.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'siparis_verildi' WHERE id = $1", [pa.talep_id]);
    await ortam.sahip.sorgu('UPDATE satin_alma_fatura_eslemesi SET kaldirilma = now(), kaldiran_kisi_id = $2 WHERE belge_id = $1', [belgeId, yoneticiId]);
    await tur(acanId, sonra(T0 + 120));
    assert.deepEqual([await eksikSatir(491), await eksikSatir(492)], [0, 0]);
    assert.deepEqual((await satirlari(a.core_id!)).map((x) => x.termin), ['2026-12-28', null]);
    assert.equal((await siparis(a.core_id!))?.beklenen_teslim, null, 'terminsiz satır başka satırın terminini almaz');
    assert.equal((await siparis(b.core_id!))?.beklenen_teslim, '2026-12-28');
  });

  test('SE-0 (4763) bekleyenler ucu: satın alma okuyan alır, yalnız satışı okuyan alamaz', async () => {
    const giris = async (ad: string) => {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      return String(g.headers['set-cookie']).split(';')[0] ?? '';
    };
    await kisi('sa-satis', ['siparisler.oku']);
    const al = async (ad: string, tur: string) => (await app.inject({ method: 'GET', url: `/api/logo/ayna/${tur}/bekleyenler`, headers: { cookie: await giris(ad) } })).statusCode;
    assert.deepEqual([await al('sa-okur', 'satin-alma-siparisi'), await al('sa-satis', 'satin-alma-siparisi'), await al('sa-satis', 'satis-siparisi')], [200, 403, 200]);
  });

  test('SE-3 (4763) tedarikçisi eksik fiş ayrılmış numarayla bekler, sipariş ve gelecek malzeme doğurmaz; firma gelince aynı numarayla açılır; iptal edilen numaralı kalır', async () => {
    cokSatirli(493, 'ORN-SE-4', [[kartKodu, 13, 100, '2026-12-28']], { arpCode: 'ORN-T-SE' });
    cokSatirli(494, 'ORN-SE-5', [[kartKodu, 14, 100, '2026-12-28']], { arpCode: 'ORN-T-SE', cancelled: false, status: 1 });
    await tur(acanId, sonra(T0 + 160));
    const no = async (ref: number) => (await ortam.sahip.tek<{ no: string | null }>("SELECT ayrilan_no AS no FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = $1", [ref]))!.no;
    const ayrilan = await no(493);
    assert.match(ayrilan ?? '', /./);
    assert.deepEqual([(await ayna(493))?.durum, await siparisSayisi(493)], ['salt', 0]);
    const malzemeNo = (await ortam.sahip.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'sa-1'"))!.no;
    const gelisler = await ortam.vt.tx((db) => malzemeGelisTarihleri(db, [malzemeNo]));
    assert.equal([...gelisler.values()].flat().some((x) => Number(x.miktar) === 13 || Number(x.miktar) === 14), false);
    // Listenin bekleyenleri: para, tutar ve termin içerikten; fiyat görmeyene fiyatsız. Açılmış siparişin eksiği siparişin kimliğiyle.
    const liste1 = await ortam.vt.tx((db) => bekleyenler(db, 'satin-alma-siparisi', true));
    const b493 = liste1.belgeler.find((x) => x.logoKayitNo === 493)!;
    assert.deepEqual([b493.no, b493.hal, b493.termin, b493.paraBirimi, Number(b493.net), b493.eksik.firma, b493.coreFirma], [ayrilan, 'eksik', '2026-12-28', 'TRY', 1560, true, null]);
    assert.equal(liste1.belgeler.find((x) => x.logoKayitNo === 494)?.hal, 'oneri');
    const fiyatsiz = (await ortam.vt.tx((db) => bekleyenler(db, 'satin-alma-siparisi', false))).belgeler.find((x) => x.logoKayitNo === 493)!;
    assert.deepEqual([fiyatsiz.net, fiyatsiz.paraBirimi, fiyatsiz.kalemler.map((k) => [k.birimFiyat, k.tutar])], [null, null, [[null, null]]]);
    const f = await app.inject({
      method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: yoneticiCerezi, 'istek-kimligi': randomUUID() },
      payload: { ad: 'ORN tedarikci uc', tur: 'tedarikci', logoCariKodu: 'ORN-T-SE' },
    });
    assert.equal(f.statusCode, 200, f.body);
    for (const x of [...liste.basliklar, ...belge.belgeler]) if (x['logicalRef'] === 494) x['cancelled'] = true;
    await tur(acanId, sonra(T0 + 200));
    const a = (await ayna(493))!;
    assert.deepEqual([a.durum, a.core_no], ['alindi', ayrilan]);
    assert.deepEqual([(await ayna(494))?.durum, (await no(494)) !== null, await siparisSayisi(494)], ['iptal', true, 0]);
    assert.deepEqual(yazmalar(), []);
  });

  test('SE-4 (4763) terminleri okunamayan fişte eksik satır terminsiz eklenmez, nedeniyle bekler; termin okununca terminiyle eklenir', async () => {
    cokSatirli(499, 'ORN-SE-9', [[kartKodu, 13, 100, '2026-12-28'], ['SA-00009', 5, 10, '2026-12-30']]);
    await tur(acanId, sonra(T0 + 400));
    const a = (await ayna(499))!;
    assert.deepEqual([a.durum, await eksikSatir(499)], ['alindi', 1], JSON.stringify(a));
    const terminYaz = (t: Record<string, string> | null) => ortam.sahip.sorgu(
      "UPDATE logo_ayna SET ek = jsonb_set(ek, '{terminler}', $2::jsonb) WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = $1", [499, JSON.stringify(t)]);
    await terminYaz(null);
    await kartEkle(9, 'sa-9');
    await ortam.vt.tx((db) => kartHazir(db, 'SA-00009'));
    await uyanis(T0 + 401);
    assert.deepEqual([(await satirlari(a.core_id!)).length, await eksikSatir(499), (await ayna(499))?.nedenler], [1, 1, [SATIN_ALMA_SIPARISI_ILETILERI.terminOkunamadi]]);
    await terminYaz({ 4991: '2026-12-28', 4992: '2026-12-30' });
    // Kişinin CORE'da yazdığı beklenen teslim, eklenen satırın tarihiyle ezilmez.
    await ortam.sahip.sorgu("UPDATE satin_alma_siparis SET beklenen_teslim = '2027-03-01' WHERE id = $1", [a.core_id]);
    await ortam.vt.tx((db) => kartHazir(db, 'SA-00009'));
    await uyanis(T0 + 402);
    assert.deepEqual([(await satirlari(a.core_id!)).map((x) => x.termin), await eksikSatir(499)], [['2026-12-28', '2026-12-30'], 0]);
    assert.equal((await siparis(a.core_id!))?.beklenen_teslim, '2027-03-01');
  });

  test('SE-5 (4763) dövizi Logo\'dakinden farklı ya da kapatılmış siparişe satır eklenmez, nedeniyle bekler; düzelince eklenir', async () => {
    cokSatirli(580, 'ORN-SE-80', [[kartKodu, 15, 100, '2026-12-28'], ['SA-00010', 2, 10, '2026-12-28']]);
    cokSatirli(581, 'ORN-SE-81', [[kartKodu, 16, 100, '2026-12-28'], ['SA-00010', 3, 10, '2026-12-28']]);
    await tur(acanId, sonra(T0 + 500));
    const [a, b] = [(await ayna(580))!, (await ayna(581))!];
    assert.deepEqual([a.durum, b.durum, await eksikSatir(580), await eksikSatir(581)], ['alindi', 'alindi', 1, 1]);
    const dovizYaz = (d: string) => ortam.sahip.sorgu(
      'UPDATE satin_alma_teklif f SET para_birimi = $2, kur = 1 FROM satin_alma_siparis p WHERE p.id = $1 AND f.talep_id = p.talep_id AND f.id = p.teklif_id', [a.core_id, d]);
    const kapatmaYaz = (d: string | null) => ortam.sahip.sorgu('UPDATE satin_alma_siparis SET logo_kapatma_durumu = $2 WHERE id = $1', [b.core_id, d]);
    await dovizYaz('USD');
    await kapatmaYaz('bekliyor');
    await kartEkle(10, 'sa-10');
    await ortam.vt.tx((db) => kartHazir(db, 'SA-00010'));
    await uyanis(T0 + 501);
    assert.deepEqual([await eksikSatir(580), (await ayna(580))?.nedenler, (await satirlari(a.core_id!)).length], [1, [SATIS_SIPARISI_ILETILERI.paraDegismis], 1]);
    assert.deepEqual([await eksikSatir(581), (await ayna(581))?.nedenler, (await satirlari(b.core_id!)).length], [1, [LOGODAN_SIPARIS_ILETILERI.kapali], 1]);
    await dovizYaz('TRY');
    await kapatmaYaz(null);
    await ortam.vt.tx((db) => kartHazir(db, 'SA-00010'));
    await uyanis(T0 + 502);
    assert.deepEqual([(await satirlari(a.core_id!)).length, (await satirlari(b.core_id!)).length], [2, 2]);
  });
});
