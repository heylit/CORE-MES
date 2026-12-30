import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { GKK_STANDART_SABLONLARI, gkkIskeleti } from '#paylasilan/gkk-sablonlari.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kmGirisBekleyenCevabi, kmGirisCevabi, kmGirisKayitlariCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmGirisGkkGovdesi, KmGirisKaydi, KmGkkDogrulama, KmGkkKontrolu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { malKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import * as sorgular from './sorgular.ts';

const PAROLA = 'dogru-parola-1';

// 4589-4590: GKK listesi ve formu satın alma talebini (talep, kalem, kabul sınırı, sipariş) fiyatsız gösterir; kart föyü dolu alanlardır,
// sipariş anındaki kart kopyasının sürümü kartınkinden farklıysa uyarı. Talebi olmayan satırda talep boştur.
describe('4590 GKK talep ve kart föyü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sira = 0;
  const cerezler = new Map<string, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function giris(kullaniciAdi: string): Promise<void> {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerezler.set(kullaniciAdi, String(r.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function kisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu!.id);
    });
    await giris(kullaniciAdi);
  }

  const istek = (ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown) => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
    ...(govde === undefined ? {} : { payload: govde as object }),
  });

  async function kart(tur: 'hammadde' | 'sarf' | 'yarimamul' | 'mamul', gkk: boolean | null = null, ek: Record<string, unknown> = {}): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
       VALUES ($1, $2, 'GKK-DNM-', $3, 'aktif', $4, $5, $5, $6) RETURNING no`,
      [`gkk-dnm-${sira}`, tur, sira, JSON.stringify({ id: `gkk-dnm-${sira}`, com: { ad: `Deneme ${tur} ${sira}` }, ...ek }), yoneticiId, gkk ?? (tur === 'yarimamul' ? true : null)],
    ))!.no;
  }

  async function siparisSatiri(miktar: string, firmaId: number | null = null): Promise<number> {
    sira += 1;
    const [t, kl, tk] = [randomUUID(), randomUUID(), randomUUID()];
    const s = o().sahip;
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')",
      [t, 80000 + sira, yoneticiId]);
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad) VALUES ($1, $2, 1, 'Deneme kalem')", [t, kl]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi, firma_id) VALUES ($1, $2, 'TRY', current_date, 'Deneme Tedarikçi', $3)", [t, tk, firmaId]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return (await s.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, $4, 'adet') RETURNING id",
      [t, tk, kl, miktar]))!.id;
  }

  const malKabul = async (malzemeId: number, miktar: string, firmaId: number | null = null) =>
    istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId, miktar, siparisSatirId: await siparisSatiri(miktar, firmaId) }] });

  async function kabulEt(malzemeId: number, miktar: string, firmaId: number | null = null): Promise<KmGirisKaydi> {
    const r = await malKabul(malzemeId, miktar, firmaId);
    assert.equal(r.statusCode, 200, r.body);
    const no = malKabulCevabi.parse(r.json()).belge.no;
    const k = (await bekleyenler()).find((x) => x.malKabulNo === no);
    assert.ok(k, 'GKK satırı bekleyenlerde');
    return k;
  }

  const bekleyenler = async (): Promise<KmGirisKaydi[]> => {
    const r = await istek('kaliteci', 'GET', '/kalite-merkezi/giris/bekleyenler');
    assert.equal(r.statusCode, 200, r.body);
    return kmGirisBekleyenCevabi.parse(r.json()).kayitlar;
  };

  before(async () => {
    ortam = await testVeritabaniKur('km_gkk_talep');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('kaliteci', 'kalite');
    await kisi('operator', 'operator');
    await kisi('planlama', 'planlama_proje');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GKK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('liste ve form talebi, kalemi, kabul sınırını ve siparişi fiyatsız taşır; kart değiştiyse uyarı', async () => {
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-GKK', 'karantina' FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'KRN-GKK')");
    const ham = await kart('hammadde', true, { std: ['ORN-STD-1'] });
    const k = await kabulEt(ham, '7');
    assert.deepEqual([k.talepNo !== null, k.talepEden, k.kartTuru], [true, 'Deneme Yönetici', 'Hammadde']);
    const satir = (await o().sahip.tek<{ s: number }>('SELECT siparis_satir_id AS s FROM stok_mal_kabul_satiri WHERE id = $1', [k.malKabulSatirId]))!.s;
    await o().sahip.sorgu(`UPDATE satin_alma_talep_kalemi SET ozellik = 'ORN islah', form_aciklama = 'ORN catlaksiz', yalniz_ayni = true
      WHERE (talep_id, id) = (SELECT talep_id, kalem_id FROM satin_alma_siparis_satiri WHERE id = $1)`, [satir]);
    const oku = async () => {
      const r = await istek('kaliteci', 'GET', `/kalite-merkezi/giris/${String(k.malKabulSatirId)}`);
      assert.equal(r.statusCode, 200, r.body);
      assert.doesNotMatch(r.body, /fiyat|tutar|paraBirimi/i, 'GKK cevabında fiyat yok');
      return kmGirisCevabi.parse(r.json()).ayrinti;
    };
    const a = await oku();
    assert.deepEqual([a.talep?.baslik, a.talep?.kalemAd, a.talep?.kalemOzellik, a.talep?.kalemAciklama, a.talep?.kabulSiniri, a.talep?.talepEden, a.talep?.siparisMiktari],
      ['Deneme talep', 'Deneme kalem', 'ORN islah', 'ORN catlaksiz', 'Yalnız aynı kart (muadil yok)', 'Deneme Yönetici', '7']);
    assert.ok(a.kart?.some((x) => x.ad === 'Kod'), 'föyde kod');
    assert.equal(a.kartSiparistenSonraDegisti, false, 'kopya yokken uyarı yok');
    const kopya = {
      tur: 'hammadde', surum: -1, kaliteAdi: null, formAdi: null, aciklamalar: [], standartlar: [], tolerans: 'ORN-h9', durum: null, yuzey: null, sertifikalar: [],
      ureticiUrunKodu: null, mensei: null, gtip: null, enAzSiparis: null, tercihTedarikci: 'ORN-gizli', not: null,
    };
    await o().sahip.sorgu('INSERT INTO satin_alma_siparis_kart_kopyasi (siparis_satiri_id, malzeme_no, kart_surumu, ayrinti) VALUES ($1, $2, -1, $3)', [satir, ham, JSON.stringify(kopya)]);
    const b = await oku();
    assert.equal(b.kartSiparistenSonraDegisti, true, 'kopya sürümü farklı: uyarı');
    assert.equal(b.kart?.find((x) => x.ad === 'Tolerans')?.deger, 'ORN-h9', 'föy siparişteki kopyadan');
    assert.ok(!JSON.stringify(b).includes('ORN-gizli'), 'tercih tedarikçi dönmez');
  });

  test('siparişsiz girişte talep boş, liste talep alanları boş; föy yine dolu', async () => {
    const ham = await kart('hammadde', true);
    const r = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', aciklama: 'ORN deneme', satirlar: [{ malzemeId: ham, miktar: '3' }] });
    assert.equal(r.statusCode, 200, r.body);
    const no = malKabulCevabi.parse(r.json()).belge.no;
    const k = (await bekleyenler()).find((x) => x.malKabulNo === no);
    assert.ok(k);
    assert.deepEqual([k.talepNo, k.talepEden, k.projeEmir], [null, null, null]);
    const a = kmGirisCevabi.parse((await istek('kaliteci', 'GET', `/kalite-merkezi/giris/${String(k.malKabulSatirId)}`)).json()).ayrinti;
    assert.deepEqual([a.talep, a.kartSiparistenSonraDegisti], [null, false]);
    assert.ok((a.kart ?? []).length > 0);
  });

  // 5676: listenin sütunları. Emirli talepte iş emri, projesi, müşterisi ve emrin parçası; projeli talepte yalnız proje ve müşterisi; bağı olmayanda boş.
  test('liste işin künyesini, kartın ölçüsünü ve irsaliyeyi taşır; bilinmeyen alan boş', async () => {
    const s = o().sahip;
    const ekle = async (sql: string, p: readonly unknown[]) => (await s.tek<{ id: number }>(sql, [...p]))!.id;
    const kod = async (no: number) => (await o().vt.tx((db) => malzemeOzetleri(db, [no]))).get(no)!.kod;
    const firma = (ad: string) => ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [ad, yoneticiId]);
    const proje = (k: string, firmaId: number) => ekle("INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, 'ORN proje', $2, $3) RETURNING id", [k, firmaId, yoneticiId]);
    const [ham, urun] = [await kart('hammadde', true, { form: 'cubuk', dims: { d: 40, l: 3000 } }), await kart('mamul', true)];
    const p1 = await proje('ORN.P1', await firma('ORN Müşteri 1'));
    const p2 = await proje('ORN.P2', await firma('ORN Müşteri 2'));
    const emir = await ekle("INSERT INTO uretim_emri (parca_no, parca_ad, adet, malzeme_no, proje_id, acan_id) VALUES ('ORN-ESKI', 'ORN parça', 5, $1, $2, $3) RETURNING id", [urun, p1, yoneticiId]);
    const emirNo = (await s.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [emir]))!.no;
    const al = async (malzemeId: number, bag: { uretim_emri_id?: number; proje_id?: number }, irsaliyeNo: string | null): Promise<KmGirisKaydi> => {
      const satir = await siparisSatiri('4');
      for (const [sutun, id] of Object.entries(bag)) await s.sorgu(`UPDATE satin_alma_talep SET ${sutun} = $1 WHERE id = (SELECT talep_id FROM satin_alma_siparis_satiri WHERE id = $2)`, [id, satir]);
      const r = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', ...(irsaliyeNo === null ? {} : { irsaliyeNo, irsaliyeTarihi: '2026-12-29' }), satirlar: [{ malzemeId, miktar: '4', siparisSatirId: satir }] });
      assert.equal(r.statusCode, 200, r.body);
      const no = malKabulCevabi.parse(r.json()).belge.no;
      const k = (await bekleyenler()).find((x) => x.malKabulNo === no);
      assert.ok(k);
      return k;
    };
    const kunye = (k: KmGirisKaydi) => [k.parcaNo, k.emirNo, k.projeKodu, k.musteriAdi, k.irsaliyeNo];

    const emirli = await al(ham, { uretim_emri_id: emir }, 'ORN-IRS-1');
    assert.deepEqual(kunye(emirli), [await kod(urun), emirNo, 'ORN.P1', 'ORN Müşteri 1', 'ORN-IRS-1'], 'hammaddede parça, emrin yapacağı parçadır');
    assert.match(emirli.olcu ?? '', /40.*3000/);
    assert.deepEqual(kunye(await al(urun, { proje_id: p2 }, null)), [await kod(urun), null, 'ORN.P2', 'ORN Müşteri 2', null], 'gelen parçanın kendi numarası');
    assert.deepEqual(kunye(await al(ham, {}, 'ORN-IRS-3')), [null, null, null, null, 'ORN-IRS-3'], 'bağı olmayan malda iş bilgisi uydurulmaz');

    // 5677: form aynı kaydı aynı değerlerle okur; üstüne irsaliye tarihi, parça adı ve kontrol planının kritik ve anahtar ölçü sayısı gelir.
    const form = async (k: KmGirisKaydi) => kmGirisCevabi.parse((await istek('kaliteci', 'GET', `/kalite-merkezi/giris/${String(k.malKabulSatirId)}`)).json());
    const f = await form(emirli);
    assert.deepEqual([kunye(f.kayit), f.kayit.olcu], [kunye(emirli), emirli.olcu], 'form liste ile aynı');
    const parcaAdi = (await o().vt.tx((db) => malzemeOzetleri(db, [urun]))).get(urun)!.ad;
    assert.deepEqual(f.ayrinti.kunye, { irsaliyeTarihi: '2026-12-29', musteriSiparisNo: null, parcaAdi, parcaRev: null, kritik: null, anahtarSayisi: null }, 'kontrol planı yokken kritik bilinmez');
    const ozet = createHash('sha256').update('orn-resim').digest('hex');
    await s.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, yoneticiId]);
    const belge = await ekle("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [yoneticiId]);
    const resim = await ekle("INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'ORN resim', $4, $4) RETURNING id", [urun, belge, ozet, yoneticiId]);
    const balon = (no: number) => ekle("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, 'Ø10', '9.95', '10.05', $3) RETURNING id", [resim, no, yoneticiId]);
    const plani = async () => { const k = (await form(emirli)).ayrinti.kunye; return [k?.kritik, k?.anahtarSayisi]; };
    await balon(1);
    assert.deepEqual(await plani(), [false, 0], 'ölçü var, kritik ve anahtar yok');
    const [cc, kk] = [await balon(2), await balon(3)];
    await s.sorgu("INSERT INTO kalite_merkezi_karakteristik (balon_id, sinif, guncelleyen_id) VALUES ($1, 'CC', $3), ($2, 'KK', $3)", [cc, kk, yoneticiId]);
    assert.deepEqual(await plani(), [true, 1]);
    const [sc, ic] = [await balon(4), await balon(5)];
    await s.sorgu("INSERT INTO kalite_merkezi_karakteristik (balon_id, sinif, guncelleyen_id) VALUES ($1, 'SC', $3), ($2, 'IC', $3)", [sc, ic, yoneticiId]);
    assert.deepEqual(await plani(), [true, 1], 'anahtar yalnız KK sınıfıdır');
    await s.sorgu('UPDATE kalite_merkezi_balon SET aktif = false WHERE id = ANY($1::int[])', [[cc, kk]]);
    assert.deepEqual(await plani(), [false, 0], 'kaldırılan ölçü sayılmaz');
    await s.sorgu('UPDATE kalite_merkezi_balon SET aktif = true WHERE id = ANY($1::int[])', [[cc, kk]]);
    await s.sorgu('UPDATE kalite_merkezi_resim SET aktif = false WHERE id = $1', [resim]);
    assert.deepEqual(await plani(), [null, null], 'kaldırılan resmin ölçüleri sayılmaz');

    const g = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${String(emirli.malKabulSatirId)}/gkk`, { kabul: '4', hatali: '0' });
    assert.equal(g.statusCode, 200, g.body);
    const gun = (await s.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
    const yapilan = kmGirisKayitlariCevabi.parse((await istek('kaliteci', 'GET', `/kalite-merkezi/giris/kayitlar?baslangic=${gun}&bitis=${gun}`)).json()).kayitlar.find((x) => x.malKabulSatirId === emirli.malKabulSatirId);
    assert.ok(yapilan);
    assert.deepEqual([kunye(yapilan), Number(yapilan.miktar), Number(yapilan.kabulMiktar), Number(yapilan.hataliMiktar), yapilan.gkkKisiAd], [kunye(emirli), 4, 4, 0, 'Deneme kaliteci']);
  });

  test('4588 GKK formu PDF: bekleyende boş form, dosya adında yalnız no; GET hiçbir şey yazmaz; yetkisiz 403', async () => {
    const ham = await kart('hammadde', true);
    const k = await kabulEt(ham, '2');
    // İndirme denetimi çekirdeğindir (her indirme bir satır); GKK'nın kendi kaydı ve Ortak Dosyalar değişmez.
    const say = async () => (await o().sahip.tek<{ n: string }>('SELECT (SELECT count(*) FROM ortak_dosyalar_dosya) + (SELECT count(*) FROM kalite_merkezi_giris_karari) AS n'))!.n;
    const once = await say();
    for (const yol of [`/kalite-merkezi/giris/${String(k.malKabulSatirId)}/pdf`, `/kalite-merkezi/giris/${String(k.malKabulSatirId)}/pdf?bos=1`]) {
      const r = await istek('kaliteci', 'GET', yol);
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.headers['content-type'], 'application/pdf');
      assert.equal(r.rawPayload.subarray(0, 4).toString(), '%PDF');
      assert.match(String(r.headers['content-disposition']), /GKK-bos-MK-/);
      assert.doesNotMatch(String(r.headers['content-disposition']), /Deneme/);
    }
    assert.equal(await say(), once, 'PDF okuması GKK ya da dosya yazmaz');
    assert.equal((await istek('operator', 'GET', `/kalite-merkezi/giris/${String(k.malKabulSatirId)}/pdf`)).statusCode, 403);
    assert.equal((await istek('kaliteci', 'GET', `/kalite-merkezi/giris/${String(k.malKabulSatirId)}/pdf?bos=2`)).statusCode, 400);
  });

  const doldur = (ek: Partial<KmGkkKontrolu> = {}): KmGkkKontrolu => {
    const st = GKK_STANDART_SABLONLARI.find((x) => x.kod === 'GKK-01')!;
    return {
      sablon: { kod: 'GKK-01', rev: '00', ad: st.ad }, olcumler: [], islemler: [], seriler: [],
      bolumler: gkkIskeleti(st.dsl).map((b) => ({ baslik: b.baslik, maddeler: b.liste.map((m) => ({ metin: m, sonuc: 'uygun' as const })), alanlar: [] })), ...ek,
    };
  };
  const gkkVer = (k: KmGirisKaydi, g: Omit<KmGirisGkkGovdesi, 'kabul' | 'hatali'> & { hatali?: string }) =>
    istek('kaliteci', 'POST', `/kalite-merkezi/giris/${String(k.malKabulSatirId)}/gkk`, { kabul: String(Number(k.miktar) - Number(g.hatali ?? 0)), hatali: '0', ...g });
  const ayrinti = async (k: KmGirisKaydi) => kmGirisCevabi.parse((await istek('kaliteci', 'GET', `/kalite-merkezi/giris/${String(k.malKabulSatirId)}`)).json()).ayrinti;
  const sahteParca = (d: Partial<KmGkkDogrulama> = {}): KmGkkDogrulama => ({
    kimya: { standart: 'EN 573-3', sekil: 'Sertifika ile standardın karşılaştırılması', sonuc: 'uygun', elementler: [{ ad: 'Si', alt: '0,70', ust: '1,30', sertifika: '1,02', olculen: null }, { ad: 'Zr+Ti', alt: null, ust: '0,20', sertifika: '<0,01', olculen: null }] },
    sertlik: { birim: 'HB', alt: '90', ust: null, olculen: '96', sekil: 'Sertlik cihazı', sonuc: 'uygun' }, iletkenlik: null, ...d,
  });

  test('5677: ölçü aleti, numune planı ve sahte parça kontrolü kayıttan aynen okunur; alet silinse de kayıt değişmez; eski kayıt okunur', async () => {
    const alet = { id: 'cihaz-5677', kod: 'KMP-01', ad: 'Kumpas 150', kalibrasyon: 'gecmis' as const };
    await sorgular.yaz(o().sahip, 'dev', alet.id, { kod: alet.kod, ad: alet.ad }, yoneticiId);
    const k = await kabulEt(await kart('hammadde', true, { grade: 'DNM-1' }), '5');
    const kontrol = doldur({
      olcumler: [{ ad: 'Çap', istenen: '40', olculen: '40,1', alt: '39,9', ust: '40,2', sonuc: 'uygun', alet }, { ad: 'Boy', istenen: null, olculen: 'göz', alt: null, ust: null, sonuc: 'bakilmadi' }],
      numunePlani: { seviye: 'II', aql: '1.0', sikilik: 'Normal', planAdet: 5, olculenAdet: 3 }, dogrulama: sahteParca(),
    });
    const r = await gkkVer(k, { kontrol });
    assert.equal(r.statusCode, 200, r.body);
    assert.doesNotMatch(r.body, /fiyat|tutar|paraBirimi/i);
    const oku = async () => { const x = (await ayrinti(k)).kontrol!; const { kart: bag, ...dogrulama } = x.dogrulama!; return { bag, kontrol: { ...x, dogrulama } }; };
    const once = await oku();
    assert.deepEqual(once.kontrol, kontrol);
    assert.deepEqual([once.bag?.id, once.bag?.kalite], [k.malzemeId, 'DNM-1'], 'sınırın hangi karttan olduğunu sunucu yazar');
    await o().sahip.sorgu("DELETE FROM kalite_merkezi_belge WHERE koleksiyon = 'dev' AND kimlik = $1", [alet.id]);
    assert.deepEqual(await oku(), once, 'alet silindi');
    const pdf = await istek('kaliteci', 'GET', `/kalite-merkezi/giris/${String(k.malKabulSatirId)}/pdf`);
    assert.equal(pdf.statusCode, 200);
    assert.match(String(pdf.headers['content-disposition']), /GKK-\d{4}-\d{4}\.pdf/);

    // Yeni alanları bilmeyen istemcinin gövdesi ve onunla yazılmış kayıt.
    const eski = await kabulEt(await kart('hammadde', true), '2');
    assert.equal((await gkkVer(eski, { kontrol: doldur({ olcumler: [{ ad: 'Çap', istenen: null, olculen: '1' }] }) })).statusCode, 200);
    const e = (await ayrinti(eski)).kontrol!;
    assert.deepEqual([e.numunePlani, e.dogrulama, e.olcumler[0]?.alet, e.olcumler[0]?.sonuc], [undefined, undefined, undefined, undefined]);
  });

  test('5677: aynı element iki kez, ters sınır ve taşan element listesi kaydedilmez, satır bekleyende kalır', async () => {
    const k = await kabulEt(await kart('hammadde', true), '2');
    const el = (ad: string, alt: string | null = null, ust: string | null = null) => ({ ad, alt, ust, sertifika: null, olculen: null });
    const kimya = (elementler: ReturnType<typeof el>[]) => sahteParca({ kimya: { standart: null, sekil: null, sonuc: 'bakilmadi', elementler } });
    for (const [ad, d] of [
      ['yinelenen', kimya([el('Si'), el('SI')])], ['ters element', kimya([el('Fe', '0,5', '0,1')])], ['on üç element', kimya(Array.from({ length: 13 }, (_, i) => el(`E${String(i)}`)))],
      ['ters sertlik', sahteParca({ sertlik: { birim: 'HB', alt: '95', ust: '90', olculen: null, sekil: null, sonuc: 'bakilmadi' } })],
    ] as const) assert.equal((await gkkVer(k, { kontrol: doldur({ dogrulama: d }) })).statusCode, 400, ad);
    assert.ok((await bekleyenler()).some((x) => x.malKabulSatirId === k.malKabulSatirId));
  });

  test('5677: sınırlar aynı kart ve kalitenin tamamı kabul edilmiş son kontrolünden hazır gelir; ölçülen ve sertifika değeri gelmez', async () => {
    const no = await kart('hammadde', true, { grade: 'DNM-A' });
    const [a, b, c, d] = [await kabulEt(no, '2'), await kabulEt(no, '2'), await kabulEt(no, '2'), await kabulEt(no, '2')];
    assert.equal((await ayrinti(a)).sonSinirlar, null, 'kayıt yokken boş');
    assert.equal((await gkkVer(a, { hatali: '1', kontrol: doldur({ dogrulama: sahteParca() }) })).statusCode, 200);
    assert.equal((await ayrinti(b)).sonSinirlar, null, 'hatalısı olan kontrolün sınırı gelmez');
    const r = await gkkVer(b, { kontrol: doldur({ dogrulama: sahteParca() }) });
    assert.equal(r.statusCode, 200, r.body);
    const gelen = await ayrinti(c);
    assert.deepEqual(gelen.sonSinirlar, {
      gkkNo: kmGirisCevabi.parse(r.json()).kayit.gkkNo, kimya: [{ ad: 'Si', alt: '0,70', ust: '1,30' }, { ad: 'Zr+Ti', alt: null, ust: '0,20' }], sertlik: { birim: 'HB', alt: '90', ust: null }, iletkenlik: null,
    });
    assert.equal((await gkkVer(c, { kontrol: doldur() })).statusCode, 200);
    assert.notEqual((await ayrinti(d)).sonSinirlar, null, 'sahte parça kontrolü yapılmamış kontrol öncekini gizlemez');
    const yeniSinir = sahteParca({ sertlik: { birim: 'HB', alt: '97', ust: null, olculen: '99', sekil: 'Sertlik cihazı', sonuc: 'uygun' } });
    assert.equal((await gkkVer(d, { kontrol: doldur({ dogrulama: yeniSinir }) })).statusCode, 200);
    const sonrasi = await kabulEt(no, '2');
    assert.equal((await ayrinti(sonrasi)).sonSinirlar?.sertlik?.alt, '97', 'iki kabulden sonuncusu');
    assert.equal((await ayrinti(await kabulEt(await kart('hammadde', true, { grade: 'DNM-A' }), '2'))).sonSinirlar, null, 'başka kart');
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{grade}', '\"DNM-B\"') WHERE no = $1", [no]);
    assert.equal((await ayrinti(sonrasi)).sonSinirlar, null, 'kalitesi değişen kart');
  });

  test('5677: boş form kayıt istemez, Formlar\'ı okuyan basar; bilinmeyen kod 404; okuması hiçbir şey yazmaz', async () => {
    const say = async () => (await o().sahip.tek<{ n: string }>('SELECT (SELECT count(*) FROM ortak_dosyalar_dosya) + (SELECT count(*) FROM kalite_merkezi_giris_karari) + (SELECT count(*) FROM kalite_merkezi_belge) AS n'))!.n;
    const once = await say();
    for (const kod of ['GKK-01', 'GKK-02', 'GKK-03', 'GKK-04']) {
      const r = await istek('kaliteci', 'GET', `/kalite-merkezi/giris/bos-form/${kod}`);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual([r.headers['content-type'], r.rawPayload.subarray(0, 4).toString()], ['application/pdf', '%PDF']);
      assert.match(String(r.headers['content-disposition']), new RegExp(`${kod}-bos\\.pdf`));
    }
    assert.equal((await istek('kaliteci', 'GET', '/kalite-merkezi/giris/bos-form/GKK-99')).statusCode, 404);
    assert.equal(await say(), once);
    assert.equal((await istek('planlama', 'GET', '/kalite-merkezi/giris/bos-form/GKK-01')).statusCode, 403);
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'kalite-merkezi.oku' FROM rol WHERE kod = 'planlama_proje' ON CONFLICT DO NOTHING");
    const okur = await istek('planlama', 'GET', '/kalite-merkezi/giris/bos-form/GKK-01');
    const onayi = await istek('planlama', 'GET', '/kalite-merkezi/giris/bekleyenler');
    assert.deepEqual([okur.statusCode, onayi.statusCode], [200, 403], 'GKK veremeyen de boş formu basar');
    assert.equal((await app.inject({ method: 'GET', url: '/api/kalite-merkezi/giris/bos-form/GKK-01' })).statusCode, 401);
  });

  test('yetkisiz GKK formunu açamaz (talep bilgisi kalite onayıyla korunur)', async () => {
    const r = await istek('operator', 'GET', '/kalite-merkezi/giris/bekleyenler');
    assert.equal(r.statusCode, 403, r.body);
  });
});
