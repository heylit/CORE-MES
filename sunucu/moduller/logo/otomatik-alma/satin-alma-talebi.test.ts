import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { LOGODAN_TALEP_ILETILERI_KURAL, SATIN_ALMA_TALEBI_ILETILERI } from '../logodan-talep-alma-kurallari.ts';
import { sahteBelgeIcerigiKur } from '../sahte-belge-icerigi.ts';
import type { SahteBelgeIcerigi } from '../sahte-belge-icerigi.ts';
import { sahteDegisenlerKur } from '../sahte-degisenler.ts';
import type { SahteDegisenler } from '../sahte-degisenler.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { CORE_A_AL_ILETILERI } from './kurallar.ts';
import { SATIN_ALMA_TALEBI_TURU } from './satin-alma-talebi.ts';
import { aynaListesi, coreaAl, gecmisIcerikleriOku, turuCalistir } from './servis.ts';

// 4419 S3 (SENKRON): Logo satın alma talep fişinin otomatik alınması. Köprü 127.0.0.1'deki sahte yardımcıdır; Logo'ya yazma isteği çıkmaz.
// Saat sabittir (turlar SIMDI'den ileri verilir). Veri uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-12T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

interface Satir { ref: number; kod: string | null; miktar?: number; birim?: string; karsilanan?: number; aciklama?: string; tur?: number }
// eskiYardimci: içerikte satır türü yok (lineTypeKnown gelmez; 4667).
interface Fis { ref: number; no: string; satirlar: Satir[]; tarih?: string; iptal?: boolean; acan?: string; eskiYardimci?: boolean }

describe('4419 S3: Logo satın alma talebi otomatik alma, sahte köprüyle (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let kopru: SahteKopru;
  let belge: SahteBelgeIcerigi;
  let degisen: SahteDegisenler;
  const liste: Record<string, unknown>[] = [];
  let yoneticiId = 0;
  let acanId = 0;
  let okurId = 0;
  let kartKodu = '';
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 });
  const tur = (kisiId: number, simdi: Date) => turuCalistir(ortam.vt, istemci(), SATIN_ALMA_TALEBI_TURU, kisiId, ACILMA, simdi);
  const yazmalar = (): string[] => kopru.istekler.filter((i) => i.yontem !== 'GET').map((i) => i.yol);
  const ayna = (ref: number) => ortam.sahip.tek<{ durum: string; nedenler: string[]; core_id: number | null; core_no: string | null; satirlar: { eksik: string | null; satirTuru?: number | null }[] }>(
    "SELECT durum, nedenler, core_id, core_no, satirlar FROM logo_ayna WHERE tur = 'satin-alma-talebi' AND logo_kayit_no = $1", [ref]);
  const talep = (sayiId: number) => ortam.sahip.tek<{
    id: string; no: string; durum: string; baslik: string; notlar: string; logo_kayit_no: string; logo_gonderim_durumu: string; talep_eden: number;
  }>(
    `SELECT id, no, durum, baslik, notlar, logo_kayit_no, logo_gonderim_durumu, talep_eden_kisi_id AS talep_eden
       FROM satin_alma_talep WHERE sayi_id = $1`, [sayiId]);
  const talepSayisi = async (logoKayitNo: number): Promise<number> =>
    (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_talep WHERE logo_kayit_no = $1', [String(logoKayitNo)]))!.n;

  // Logo'da bir talep fişi: liste başlığı (DemandFiche/list) ve belge içeriği (kalemler, karşılanan).
  function fisEkle(f: Fis): void {
    const tarih = f.tarih ?? '2026-11-28';
    liste.push({ logicalRef: f.ref, number: f.no, date: tarih, status: 1, projectCode: null, lineCount: f.satirlar.length, totalAmount: 10 });
    belge.belgeler.push({
      type: 'talep', logicalRef: f.ref, number: f.no, date: tarih, cancelled: f.iptal === true, projectCode: null, ...(f.acan === undefined ? {} : { createdBy: f.acan }),
      ...(f.eskiYardimci === true ? {} : { lineTypeKnown: true }),
      lines: f.satirlar.map((x) => ({
        logicalRef: x.ref, code: x.kod, name: x.kod === null ? 'ORN kodsuz' : `ORN ${x.kod}`, amount: x.miktar ?? 10, unitCode: x.birim ?? 'ADET', meetAmount: x.karsilanan ?? 0,
        ...(x.aciklama === undefined ? {} : { description: x.aciklama }), lineType: x.tur ?? 0,
      })),
    });
  }

  async function kisi(kullaniciAdi: string, islemler: string[]): Promise<number> {
    const rol = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_ta_${kullaniciAdi.replace(/-/g, '_')}`]);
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
  const kart = async (kimlik: string, sira: number): Promise<string> => {
    await ortam.sahip.sorgu(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'TA-', $2, 'aktif', $3, $4, $4)`, [kimlik, sira, JSON.stringify({ id: kimlik, com: { ad: `ORN ${kimlik}`, birim: 'adet' } }), yoneticiId]);
    return (await ortam.sahip.tek<{ stok_kodu: string }>('SELECT stok_kodu FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.stok_kodu;
  };

  before(async () => {
    ortam = await testVeritabaniKur('logootomatiktalep');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'ta-yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    acanId = await kisi('ta-acan', ['satin-alma.oku', 'satin-alma.yaz']);
    okurId = await kisi('ta-okur', ['satin-alma.oku']);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TA-', 0) ON CONFLICT DO NOTHING");
    kartKodu = await kart('ta-1', 1);

    kopru = await sahteKopruAc();
    belge = sahteBelgeIcerigiKur(kopru);
    degisen = sahteDegisenlerKur(kopru);
    kopru.ekUclar.push((i, yanit) => {
      if (i.yontem !== 'GET' || i.yol !== '/api/DemandFiche/list') return false;
      if (!i.sorgu.get('from')) { yanit(400, { success: false, logicalRef: 0, error: 'from zorunlu', validate: null }); return true; }
      const son = Number(i.sorgu.get('since') ?? '0');
      yanit(200, { data: liste.filter((b) => Number(b['logicalRef']) > son).sort((a, b) => Number(a['logicalRef']) - Number(b['logicalRef'])), next: null });
      return true;
    });
    fisEkle({ ref: 501, no: 'ORN-LT-1', satirlar: [{ ref: 5011, kod: kartKodu, miktar: 12 }, { ref: 5012, kod: kartKodu, miktar: 5, karsilanan: 5 }] });
    fisEkle({ ref: 502, no: 'ORN-LT-2', satirlar: [{ ref: 5021, kod: 'ORN-YOK-1', aciklama: 'ORN satir notu' }] });
    fisEkle({ ref: 503, no: 'ORN-LT-3', satirlar: [{ ref: 5031, kod: null }] });
    fisEkle({ ref: 504, no: 'ORN-LT-4', satirlar: [{ ref: 5041, kod: kartKodu, birim: 'KG' }] });
    fisEkle({ ref: 505, no: 'ORN-LT-5', satirlar: [{ ref: 5051, kod: kartKodu }], iptal: true });
    fisEkle({ ref: 499, no: 'ORN-LT-0', satirlar: [{ ref: 4991, kod: kartKodu }], tarih: '2026-10-30' });
  });
  after(async () => { await kopru?.kapat(); await ortam?.kaldir(); });

  test('TA-1 sağlam fiş anahtarı açan adına taslak talep açılır; Logo kaydına bağlı, karşılanmış satır alınmaz, kalan miktar ve satır ref', async () => {
    await tur(acanId, SIMDI);
    const a = await ayna(501);
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    const t = await talep(a.core_id!);
    assert.equal(a.core_no, t?.no);
    assert.deepEqual(
      [t?.durum, t?.talep_eden, t?.logo_kayit_no, t?.logo_gonderim_durumu, t?.baslik],
      ['taslak', acanId, '501', 'gonderildi', 'Logo talebi ORN-LT-1'],
      'Logo kaydına bağlı (CORE Logo\'ya göndermez), taslak (onay beklemez)');
    assert.match(t!.notlar, /Logo'dan alındı: talep fişi ORN-LT-1, 28\.11\.2026 \(Logo otomatik alma \(ORN Kisi ta-acan\)\)\./);
    const kalemler = await ortam.sahip.sorgu<{ miktar: string; logo_satir_ref: string }>(
      'SELECT miktar::text AS miktar, logo_satir_ref FROM satin_alma_talep_kalemi WHERE talep_id = $1 ORDER BY sira', [t!.id]);
    assert.deepEqual(kalemler.map((k) => [Number(k.miktar), k.logo_satir_ref]), [[12, '5011']]);
    const iz = await ortam.sahip.tek<{ kisi_id: number; govde: { kaynak: string; talepNo: string } }>(
      "SELECT kisi_id, govde FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'talepId' = $1", [t!.id]);
    assert.deepEqual([iz?.kisi_id, iz?.govde.kaynak, iz?.govde.talepNo], [acanId, 'Logo otomatik alma', t!.no]);
  });

  test('TA-2 hiçbir kalemi tam olmayan fiş açılmaz, nedeni yazar: kart yok, kodsuz, birim farklı, Logo\'da iptal; anahtar öncesi fiş başlıkla "CORE\'a al" bekler (4515)', async () => {
    const I = LOGODAN_TALEP_ILETILERI_KURAL;
    const a2 = await ayna(502);
    assert.deepEqual([a2?.durum, a2?.nedenler, a2?.satirlar.map((k) => k.eksik)], ['salt', [I.kartYok('ORN-YOK-1')], ['CORE\'da yok']]);
    assert.deepEqual((await ayna(503))?.nedenler, [I.kodYok(1)]);
    assert.deepEqual((await ayna(504))?.nedenler, [I.birim(kartKodu, 'KG', 'adet')]);
    const a5 = await ayna(505);
    assert.deepEqual([a5?.durum, a5?.nedenler[0]], ['iptal', I.iptal]);
    for (const ref of [502, 503, 504, 505]) assert.equal(await talepSayisi(ref), 0, `${ref} talebi açılmaz`);
    // 4552: Logo satırının açıklaması aynadaki kaleme yazılır; açıklamasız satırda null.
    assert.equal((a2?.satirlar[0] as { aciklama?: string | null } | undefined)?.aciklama, 'ORN satir notu');
    assert.equal(((await ayna(503))?.satirlar[0] as { aciklama?: string | null } | undefined)?.aciklama, null);
    // 4515: anahtar öncesi fiş başlığıyla aynada "CORE'a al" bekler; içeriği okunmaz, talep açılmaz.
    const a0 = await ayna(499);
    assert.deepEqual([a0?.durum, a0?.nedenler, a0?.satirlar, a0?.core_id], ['salt', [CORE_A_AL_ILETILERI.gecmis], [], null]);
    assert.equal(kopru.istekler.filter((i) => i.yol === '/api/Document/talep/499').length, 0);
    assert.equal(await talepSayisi(499), 0);
  });

  test('TA-3 eksik kart CORE\'da açılınca 30 dk sonraki turda Logo\'dan yeniden okumadan alınır; iptal edilmiş fiş yine alınmaz', async () => {
    const yeni = await kart('ta-2', 2);
    await ortam.sahip.sorgu("INSERT INTO logo_malzeme_eslemesi (stok_kodu, logo_kodu, logo_kayit_no) VALUES ($1, 'ORN-YOK-1', 9502)", [yeni]);
    const okuma = () => kopru.istekler.filter((i) => i.yol === '/api/Document/talep/502').length;
    const once = okuma();
    await tur(acanId, sonra(10));
    assert.equal((await ayna(502))?.durum, 'salt', '30 dk dolmadan denenmez');
    await tur(acanId, sonra(31));
    const a = await ayna(502);
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    assert.equal(await talepSayisi(502), 1);
    assert.equal(okuma(), once, 'içerik aynadan değerlendirilir');
    assert.equal((await ayna(505))?.durum, 'iptal');
    assert.equal(await talepSayisi(505), 0);
  });

  test('TA-4 çift sayım şüphesi "bekliyor": Logo numarası CORE talep numarası; sonucu bilinmeyen CORE talep gönderimi', async () => {
    const coreNo = (await ayna(501))!.core_no!;
    fisEkle({ ref: 506, no: ` ${coreNo.toLowerCase()} `, satirlar: [{ ref: 5061, kod: kartKodu }] });
    await tur(acanId, sonra(40));
    assert.deepEqual([(await ayna(506))?.durum, (await ayna(506))?.nedenler], ['bekliyor', [SATIN_ALMA_TALEBI_ILETILERI.numaraCoreda]]);
    // Logo'da iptal edilmiş fiş, numarası CORE'da olsa da "bekliyor" değil, iptal kalır (iptal önce bakılır).
    fisEkle({ ref: 509, no: coreNo, satirlar: [{ ref: 5091, kod: kartKodu }], iptal: true });
    await tur(acanId, sonra(42));
    assert.deepEqual([(await ayna(509))?.durum, (await ayna(509))?.nedenler], ['iptal', [LOGODAN_TALEP_ILETILERI_KURAL.iptal]]);
    const sayi = (await ayna(501))!.core_id!;
    await ortam.sahip.sorgu(
      `INSERT INTO logo_giden (belge_turu, belge_no, islem, son_deneme, son_sonuc, son_hata, logo_kayit_no)
       VALUES ('talep', $1, 'gonder', $2, 'belirsiz', 'ORN zaman aşımı', NULL)`, [sayi, SIMDI]);
    fisEkle({ ref: 507, no: 'ORN-LT-7', satirlar: [{ ref: 5071, kod: kartKodu }] });
    await tur(acanId, sonra(45));
    assert.deepEqual([(await ayna(507))?.durum, (await ayna(507))?.nedenler], ['bekliyor', [SATIN_ALMA_TALEBI_ILETILERI.bilinmeyenGonderim]]);
    assert.equal(await talepSayisi(507), 0);
    await ortam.sahip.sorgu("DELETE FROM logo_giden WHERE belge_turu = 'talep' AND belge_no = $1", [sayi]);
  });

  test('TA-5 anahtarı açanın satın alma yazma yetkisi yoksa talep açılmaz; satır "hata" ve nedeni yazar', async () => {
    fisEkle({ ref: 508, no: 'ORN-LT-8', satirlar: [{ ref: 5081, kod: kartKodu }] });
    await tur(okurId, sonra(50));
    const a = await ayna(508);
    assert.equal(a?.durum, 'hata');
    assert.ok(a.nedenler.some((n) => n.includes(SATIN_ALMA_TALEBI_ILETILERI.yetkisiz)), JSON.stringify(a.nedenler));
    assert.equal(await talepSayisi(508), 0);
  });

  test('TA-6 CORE\'a bağlı Logo kaydı ikinci talep açmaz; aynada "bagli" satırı CORE talebini gösterir (ayna satırı silinip günlük tam okumada; 4428)', async () => {
    const once = (await ayna(501))!;
    await ortam.sahip.sorgu("DELETE FROM logo_ayna WHERE tur = 'satin-alma-talebi' AND logo_kayit_no = 501");
    await tur(acanId, sonra(60 * 25));
    const a = await ayna(501);
    assert.deepEqual([a?.durum, a?.core_id, a?.core_no], ['bagli', once.core_id, once.core_no]);
    assert.equal(await talepSayisi(501), 1);
  });

  test('TA-7 Logo\'ya hiçbir yazma isteği gitmez; imleç en büyük kayıt numarasında, hatasız', async () => {
    assert.deepEqual(yazmalar(), []);
    const imlec = await ortam.sahip.tek<{ son_ref: string; son_hata: string | null; firma: number; donem: number }>(
      "SELECT son_ref::text, son_hata, firma, donem FROM logo_ayna_imlec WHERE tur = 'satin-alma-talebi'");
    assert.deepEqual(imlec, { son_ref: '509', son_hata: null, firma: 1, donem: 1 });
  });

  // 4429: talepte gönderim anı tutulmaz; damgasız eski bağın zamanı talebin oluşturulmasıdır (saat testte elle verilir).
  test('4429 DS-8, DS-6, DS-9: alınan talebe aynanın dönemi yazılır; yeni dönemde aynı kayıt no alınır; damgasız bağ başlangıçtan önceyse başka, sonraysa aynı dönem', async () => {
    const damga = (ref: string) => ortam.sahip.sorgu<{ sayi: number; f: number | null; d: number | null }>(
      'SELECT sayi_id AS sayi, logo_firma AS f, logo_donem AS d FROM satin_alma_talep WHERE logo_kayit_no = $1 ORDER BY sayi_id', [ref]);
    const aynaD = (ref: number, donem: number) => ortam.sahip.tek<{ durum: string; core_id: number | null }>(
      "SELECT durum, core_id FROM logo_ayna WHERE tur = 'satin-alma-talebi' AND logo_kayit_no = $1 AND donem = $2", [ref, donem]);
    fisEkle({ ref: 510, no: 'ORN-LT-10', satirlar: [{ ref: 5101, kod: kartKodu }] });
    await tur(acanId, sonra(60 * 26));
    assert.equal((await ayna(510))?.durum, 'alindi');
    assert.deepEqual((await damga('501')).map((x) => [x.f, x.d]), [[1, 1]], 'DS-8');
    const [e502] = await damga('502');
    const [e510] = await damga('510');
    await ortam.sahip.sorgu('UPDATE satin_alma_talep SET logo_firma = NULL, logo_donem = NULL, olusturma = $2 WHERE sayi_id = $1', [e502!.sayi, sonra(60 * 29)]);
    await ortam.sahip.sorgu('UPDATE satin_alma_talep SET logo_firma = NULL, logo_donem = NULL, olusturma = $2 WHERE sayi_id = $1', [e510!.sayi, sonra(60 * 31)]);
    degisen.donem = 2;
    liste.length = 0;
    belge.belgeler.length = 0;
    // Miktar eski taleplerden farklı: 4430 devir kalkanı (aynı açık kalemler) bu testin konusu değil.
    for (const ref of [501, 502, 510]) fisEkle({ ref, no: `ORN-LT-2-${String(ref)}`, satirlar: [{ ref: ref * 10 + 1, kod: kartKodu, miktar: 7 }] });
    await tur(acanId, sonra(60 * 30));
    const y501 = await aynaD(501, 2);
    assert.equal(y501?.durum, 'alindi', JSON.stringify(y501));
    const s501 = await damga('501');
    assert.deepEqual(s501.map((x) => [x.f, x.d]), [[1, 1], [1, 2]], 'DS-6: yeni dönemde ikinci talep, kendi dönemiyle');
    assert.equal(y501.core_id, s501[1]!.sayi);
    assert.equal((await aynaD(502, 2))?.durum, 'alindi', 'DS-9: damgasız bağ dönem başlangıcından önce: başka dönem');
    assert.equal(await talepSayisi(502), 2);
    assert.deepEqual(await aynaD(510, 2), { durum: 'bagli', core_id: e510!.sayi }, 'DS-9/DS-11: damgasız bağ başlangıçtan sonra: aynı dönem, ikinci talep yok');
    assert.equal(await talepSayisi(510), 1);
    assert.deepEqual(yazmalar(), []);
  });

  // 4430: dönem 2'de (başlangıç sonra(60 * 30)) önceki dönemde bağlı açık talebin açık kalemlerini taşıyan fiş alınmaz, "bekliyor".
  test('4430 DV-5: önceki dönemin açık talebiyle aynı fiş numarası ya da aynı açık kalemler "bekliyor" (ne yapılacağı nedende); farklı miktar alınır', async () => {
    const aynaD = (ref: number) => ortam.sahip.tek<{ durum: string; nedenler: string[] }>(
      "SELECT durum, nedenler FROM logo_ayna WHERE tur = 'satin-alma-talebi' AND logo_kayit_no = $1 AND donem = 2", [ref]);
    const eski = (await ortam.sahip.tek<{ no: string }>("SELECT no FROM satin_alma_talep WHERE logo_kayit_no = '501' AND logo_donem = 1"))!;
    fisEkle({ ref: 530, no: 'ORN-LT-2-530', satirlar: [{ ref: 5301, kod: kartKodu, miktar: 12 }] });
    fisEkle({ ref: 531, no: 'ORN-LT-2-531', satirlar: [{ ref: 5311, kod: kartKodu, miktar: 13 }] });
    // Kullanıcı cevabı (13.12): devirde açık fiş aynı fiş numarasıyla, yeni dönem tarihiyle gelir (C1; numara aynadan).
    fisEkle({ ref: 532, no: 'ORN-LT-1', satirlar: [{ ref: 5321, kod: kartKodu, miktar: 5 }], tarih: '2027-01-02' });
    await tur(acanId, sonra(60 * 30 + 1));
    assert.deepEqual(await aynaD(530), { durum: 'bekliyor', nedenler: [SATIN_ALMA_TALEBI_ILETILERI.devir(eski.no)] });
    assert.deepEqual(await aynaD(532), { durum: 'bekliyor', nedenler: [SATIN_ALMA_TALEBI_ILETILERI.devir(eski.no)] }, 'C1: önceki dönemin Logo numarası');
    assert.equal(await talepSayisi(530), 0);
    assert.equal((await aynaD(531))?.durum, 'alindi');
    assert.deepEqual(yazmalar(), []);
  });

  // 4431 D2: dönem 3 (başlangıç sonra(60 * 40)); dönem 2'nin açık talepleri devir adayıdır.
  test('4431 DB-7, DB-11: devir talep fişi (aynadaki Logo no ya da CORE no) eski talebe bağlanır; kalem satır numarası yeni; ikinci talep açılmaz', async () => {
    const aynaD = (ref: number) => ortam.sahip.tek<{ durum: string; core_id: number | null; core_no: string | null }>(
      "SELECT durum, core_id, core_no FROM logo_ayna WHERE tur = 'satin-alma-talebi' AND logo_kayit_no = $1 AND donem = 3", [ref]);
    const eski = (ref: string) => ortam.sahip.tek<{ sayi: number; id: string; no: string }>(
      "SELECT sayi_id AS sayi, id, no FROM satin_alma_talep WHERE logo_kayit_no = $1 AND logo_donem = 2", [ref]);
    const bag = (sayi: number) => ortam.sahip.tek<{ k: string; f: number; d: number; r: string[] }>(
      `SELECT t.logo_kayit_no AS k, t.logo_firma AS f, t.logo_donem AS d, ARRAY(SELECT k.logo_satir_ref FROM satin_alma_talep_kalemi k WHERE k.talep_id = t.id ORDER BY k.sira) AS r
         FROM satin_alma_talep t WHERE t.sayi_id = $1`, [sayi]);
    const t531 = (await eski('531'))!;
    const t501 = (await eski('501'))!;
    degisen.donem = 3;
    liste.length = 0;
    belge.belgeler.length = 0;
    fisEkle({ ref: 540, no: 'ORN-LT-2-531', satirlar: [{ ref: 5401, kod: kartKodu, miktar: 13 }] });
    fisEkle({ ref: 541, no: t501.no, satirlar: [{ ref: 5411, kod: kartKodu, miktar: 7 }] });
    await tur(acanId, sonra(60 * 40));
    assert.deepEqual(await aynaD(540), { durum: 'bagli', core_id: t531.sayi, core_no: t531.no }, 'DB-7 aynadaki Logo no');
    assert.deepEqual(await bag(t531.sayi), { k: '540', f: 1, d: 3, r: ['5401'] });
    assert.deepEqual(await aynaD(541), { durum: 'bagli', core_id: t501.sayi, core_no: t501.no }, 'DB-11 CORE talep no');
    assert.deepEqual(await bag(t501.sayi), { k: '541', f: 1, d: 3, r: ['5411'] });
    assert.deepEqual([await talepSayisi(540), await talepSayisi(541)], [1, 1], 'bağlanan eski talep; yeni talep yok');
    const h = await ortam.sahip.tek<{ metin: string }>("SELECT metin FROM satin_alma_hareket WHERE talep_id = $1 AND metin LIKE 'Logo devri:%'", [t531.id]);
    assert.equal(h?.metin, 'Logo devri: kayıt 531 dönem 2 -> kayıt 540 dönem 3 (otomatik bağlandı).');
    const d = await ortam.sahip.tek<{ govde: Record<string, unknown> }>(
      "SELECT govde FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'islem' = 'devir-bagi' AND govde->>'coreId' = $1", [String(t531.sayi)]);
    assert.deepEqual((d?.govde['satirlar'] as { eskiRef: string; yeniRef: string }[]).map((x) => [x.eskiRef, x.yeniRef]), [['5311', '5401']]);
    assert.deepEqual(yazmalar(), []);
  });

  test('TA-8 (4515) geçmiş talep "CORE\'a al" ile kişi adına taslak talep olur; ikinci basış 409', async () => {
    await ortam.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ('logo.satin-alma-talebi-otomatik-alma', 'true'::jsonb, $1, $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`,
      [acanId, ACILMA]);
    // Önceki testler dönemi değiştirdi: geçmiş fiş bu dönemde yeniden açılır (TA-2'deki 499 eski dönemin satırıdır).
    fisEkle({ ref: 990, no: 'ORN-LT-G', satirlar: [{ ref: 9901, kod: kartKodu, miktar: 3 }], tarih: '2026-10-05' });
    await tur(acanId, sonra(60 * 29));
    assert.equal((await ayna(990))?.nedenler[0], CORE_A_AL_ILETILERI.gecmis);
    const al = () => ortam.vt.tx(async (db) => {
      try {
        return await coreaAl(db, istemci(), 'satin-alma-talebi', 990, { kisiId: acanId, onay: null, simdi: sonra(60 * 30) });
      } catch (e) {
        if (e instanceof UygulamaHatasi && e.yazilarKalir) return e;
        throw e;
      }
    });
    const r = await al();
    assert.ok(!(r instanceof UygulamaHatasi), r instanceof UygulamaHatasi ? r.message : '');
    const a = await ayna(990);
    assert.deepEqual([a?.durum, a?.core_no], ['alindi', r.coreNo]);
    const t = await talep(r.coreId!);
    assert.deepEqual([t?.durum, t?.talep_eden, t?.logo_kayit_no], ['taslak', acanId, '990']);
    await assert.rejects(al(), (h: unknown) => h instanceof UygulamaHatasi && h.message === CORE_A_AL_ILETILERI.zatenAlindi(r.coreNo));
    assert.equal(await talepSayisi(990), 1);
  });

  test('TA-9 (4515) Logo\'da değişen geçmiş talebin başlığı değişenler ucundan yenilenir; tam okuma beklenmez, Logo\'ya yazılmaz', async () => {
    fisEkle({ ref: 992, no: 'ORN-LT-H', satirlar: [{ ref: 9921, kod: kartKodu, miktar: 2 }], tarih: '2026-10-06' });
    await tur(acanId, sonra(60 * 41));
    assert.equal((await ayna(992))?.nedenler[0], CORE_A_AL_ILETILERI.gecmis);
    degisen.basliklar['satin-alma-talebi'].push({ logicalRef: 992, number: 'ORN-LT-H2', date: '2026-10-06', status: 1, cancelled: false, modifiedAt: sonra(60 * 42).toISOString() });
    const once = degisen.istekler.filter((i) => i.yol === '/api/DemandFiche/changed').length;
    await tur(acanId, sonra(60 * 43));
    assert.ok(degisen.istekler.filter((i) => i.yol === '/api/DemandFiche/changed').length > once);
    const a = await ortam.sahip.tek<{ logo_no: string; durum: string }>(
      "SELECT logo_no, durum FROM logo_ayna WHERE tur = 'satin-alma-talebi' AND logo_kayit_no = 992");
    assert.deepEqual([a?.logo_no, a?.durum], ['ORN-LT-H2', 'salt']);
    assert.equal(await talepSayisi(992), 0);
    assert.deepEqual(yazmalar(), []);
  });

  test('TA-10 (Test 4515 D3c) tam okumada Logo\'da silinen alınmamış fiş aynadan kalkar; alınmış fiş listede olmasa da kalır', async () => {
    assert.equal((await ayna(992))?.durum, 'salt');
    assert.equal((await ayna(990))?.durum, 'alindi');
    for (const ref of [992, 990]) liste.splice(liste.findIndex((b) => b['logicalRef'] === ref), 1);
    await tur(acanId, sonra(60 * 43 + 3 * 24 * 60));
    assert.equal(await ayna(992), null);
    assert.equal((await ayna(990))?.durum, 'alindi');
  });

  test('TA-11 (4540) geçmiş talebin kalemleri istekle Logo\'dan okunur: kalemler ve CORE eksiği aynaya yazılır, fiş alınmaz; liste proje ve içerik durumunu verir; Logo\'ya yazılmaz', async () => {
    fisEkle({ ref: 993, no: 'ORN-LT-K', satirlar: [{ ref: 9931, kod: kartKodu, miktar: 2 }, { ref: 9932, kod: 'ORN-YOK-9' }], tarih: '2026-10-06', acan: 'ORN.KULLANICI' });
    const once = yazmalar().length;
    await tur(acanId, sonra(60 * 40));
    const bos = await ayna(993);
    assert.deepEqual([bos?.durum, bos?.satirlar], ['salt', []]);
    const satiri = async () => (await ortam.vt.tx((db) => aynaListesi(db, 'satin-alma-talebi', { fiyatGorur: false, sayfa: 1, sayfaBoyu: 100 }))).satirlar
      .find((x) => x.logoKayitNo === 993);
    assert.equal((await satiri())?.icerikVar, false);
    const r = await ortam.vt.tx((db) => gecmisIcerikleriOku(db, istemci(), 'satin-alma-talebi', [993, 993, 501, 999999]));
    assert.deepEqual(r, { okunan: 1, okunamayan: 0 }, 'alınmış (501) ve aynada olmayan fiş atlanır, aynı numara bir kez');
    const a = await ayna(993);
    assert.equal(a?.durum, 'salt', 'fiş alınmaz');
    assert.deepEqual(a?.satirlar.map((k) => k.eksik), [null, SATIN_ALMA_TALEBI_ILETILERI.kalemEksigi('kart-yok')]);
    const l = await satiri();
    assert.deepEqual([l?.icerikVar, l?.satirlar.length, l?.projeKodu, l?.talepEden], [true, 2, null, 'ORN.KULLANICI']);
    const logoOkumasi = () => kopru.istekler.filter((i) => i.yol.includes('/talep/993')).length;
    const okuma = logoOkumasi();
    // Eksik kart CORE'da açılınca ikinci istek Logo'ya gitmeden kalem eksiğini düşürür.
    const yeniKart = await kart('ta-yok-9', 9);
    await ortam.sahip.sorgu('INSERT INTO logo_malzeme_eslemesi (stok_kodu, logo_kodu, logo_kayit_no) VALUES ($1, $2, 99329)', [yeniKart, 'ORN-YOK-9']);
    assert.deepEqual(await ortam.vt.tx((db) => gecmisIcerikleriOku(db, istemci(), 'satin-alma-talebi', [993])), { okunan: 0, okunamayan: 0 }, 'ikinci istek Logo\'ya gitmez');
    assert.equal(logoOkumasi(), okuma);
    assert.deepEqual((await ayna(993))?.satirlar.map((k) => k.eksik), [null, null], 'eşlenen kalemin eksiği düşer');
    assert.equal(await talepSayisi(993), 0);
    assert.equal(yazmalar().length, once);
    // Test 4540-4: fiş "CORE'a al" ile alınınca kalemleri boş olsa da istek Logo'ya gitmez, kalemler değişmez.
    const alinan = await ortam.vt.tx((db) => coreaAl(db, istemci(), 'satin-alma-talebi', 993, { kisiId: acanId, onay: null, simdi: sonra(60 * 45) }));
    assert.equal((await ayna(993))?.core_no, alinan.coreNo);
    await ortam.sahip.sorgu("UPDATE logo_ayna SET satirlar = '[]'::jsonb WHERE tur = 'satin-alma-talebi' AND logo_kayit_no = 993 AND core_no IS NOT NULL");
    const alinmisOkuma = logoOkumasi();
    assert.deepEqual(await ortam.vt.tx((db) => gecmisIcerikleriOku(db, istemci(), 'satin-alma-talebi', [993])), { okunan: 0, okunamayan: 0 });
    assert.equal(logoOkumasi(), alinmisOkuma, 'alınmış fiş için Logo\'ya gidilmez');
    assert.deepEqual((await ayna(993))?.satirlar, [], 'alınmış fişin kalemleri değişmez');
  });

  // 4667: eski yardımcının içeriğinde satır türü yok; satır alınmaz ("Logo yardımcısı güncellenmeli"), içerik her denemede yeniden okunur.
  // Yeni yardımcı türü verince aynı fiş alınır; satır kendi türünün kartıyla değerlendirilir.
  test('TA-12 (4667) türü okunmamış içerik alınmaz ve yeniden okunur; yeni yardımcıdan sonra alınır', async () => {
    const I = LOGODAN_TALEP_ILETILERI_KURAL;
    fisEkle({ ref: 1520, no: 'ORN-LT-TUR', satirlar: [{ ref: 15201, kod: kartKodu, miktar: 77 }], eskiYardimci: true });
    const okuma = () => kopru.istekler.filter((i) => i.yol === '/api/Document/talep/1520').length;
    await tur(acanId, sonra(60 * 50));
    const a = await ayna(1520);
    assert.deepEqual([a?.durum, a?.nedenler, a?.satirlar.map((k) => [k.eksik, k.satirTuru])], ['salt', [I.turOkunamadi(1)], [['Logo yardımcısı güncellenmeli', null]]]);
    assert.equal(await talepSayisi(1520), 0);
    const once = okuma();
    const f = belge.belgeler.find((x) => x['logicalRef'] === 1520)!;
    f['lineTypeKnown'] = true;
    await tur(acanId, sonra(60 * 50 + 31));
    assert.equal(okuma(), once + 1, 'içerik Logo\'dan yeniden okundu');
    assert.deepEqual([(await ayna(1520))?.durum, (await ayna(1520))?.satirlar.map((k) => k.satirTuru)], ['alindi', [0]]);
    assert.equal(await talepSayisi(1520), 1);
    await tur(acanId, sonra(60 * 50 + 62));
    assert.equal(okuma(), once + 1, 'alınan fiş yeniden okunmaz');
  });

  // 4667: geçmiş fişin içeriği istekle okunur; eski yardımcıdan okunmuşsa (tür yok) sonraki istek Logo'dan yeniden okur, tür gelince bir daha okumaz.
  test('TA-13 (4667) geçmiş fişte türü okunmamış içerik istekle yeniden okunur; türü okunmuşta Logo\'ya gidilmez', async () => {
    fisEkle({ ref: 1530, no: 'ORN-LT-GTUR', satirlar: [{ ref: 15301, kod: kartKodu, miktar: 3 }], tarih: '2026-10-07', eskiYardimci: true });
    const okuma = () => kopru.istekler.filter((i) => i.yol === '/api/Document/talep/1530').length;
    await tur(acanId, sonra(60 * 55));
    assert.deepEqual([(await ayna(1530))?.durum, (await ayna(1530))?.satirlar], ['salt', []]);
    const oku = () => ortam.vt.tx((db) => gecmisIcerikleriOku(db, istemci(), 'satin-alma-talebi', [1530]));
    assert.deepEqual(await oku(), { okunan: 1, okunamayan: 0 });
    assert.deepEqual((await ayna(1530))?.satirlar.map((k) => k.satirTuru), [null], 'eski yardımcı türü vermez');
    const once = okuma();
    const f = belge.belgeler.find((x) => x['logicalRef'] === 1530)!;
    f['lineTypeKnown'] = true;
    assert.deepEqual(await oku(), { okunan: 1, okunamayan: 0 }, 'türü okunmamış içerik Logo\'dan yeniden okunur');
    assert.equal(okuma(), once + 1);
    assert.deepEqual([(await ayna(1530))?.durum, (await ayna(1530))?.satirlar.map((k) => k.satirTuru)], ['salt', [0]], 'geçmiş fiş alınmaz');
    assert.deepEqual(await oku(), { okunan: 0, okunamayan: 0 });
    assert.equal(okuma(), once + 1, 'türü okunmuş geçmiş fişte ikinci okuma yok');
    assert.equal(await talepSayisi(1530), 0);
  });
});
