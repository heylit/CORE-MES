import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { uretimAkisiCevabi, uretimAkisiSorgusu } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { UretimAkisiCevabi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { EmirAyrintiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz, uretimAkisiPaketYayinlari } from '../denetim/disari.ts';
import { AKIS_OKUMA_AYARI, uretimAkisi, uretimAkisiCsv, uretimAkisiYansimaOkuyucusuKaydet } from './uretim-akisi.ts';
import type { AkisOkumaAyari } from './uretim-akisi.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimAkisiKaliteKayitlari, uretimAkisiUygunsuzluklari } from '../kalite-merkezi/disari.ts';
import { uretimAkisiYansimalari } from '../arkon/disari.ts';
import { uretimAkisiSevkleri } from '../sevkiyat/disari.ts';
import { adimNeredenYerleri, kartAkisSatirlari, stokAkisKayitlari } from '../stok/disari.ts';
import { KAYNAK_DEGISTI_ILETISI, uretimAkisiHareketleri, uretimAkisiSayimlari } from '../smartes/disari.ts';
import { ADIM_ACIK_DEGIL } from '../uretim-emirleri/disari.ts';
import {
  emirBaslat, emirBitir, emirSayim, hataliKarariVer, kararliSayimiSonuclandir, katil, retKancasi, SMARTES_URETIMI, smartesHareketi, smartesSayimi, uretimAkisiAsamaKayitlari, uretimAkisiEkHareketleri,
  uretimAkisiKatilimlari, uretimAkisiKayitlari,
  uretimAkisiKuralGecisleri, uretimEmriAc,
} from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';

const pen = (bas: string | null, sinir: number) => ({ bas, bit: null, imlec: null, sinir });
// 4276: küçük partiyle okunan akış büyük partiyle okunanla aynıdır (imleç ne satır atlar ne tekrar eder).
const parti = (n: number): AkisOkumaAyari => ({ ...AKIS_OKUMA_AYARI, parti: n });
const ozet = (c: UretimAkisiCevabi) => ({ toplam: c.toplam, sinirli: c.toplamSinirli ?? false, asamalar: c.asamalar, ilk: c.satirlar.map((x) => x.id) });

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// Kart #1338: emir yolculuğu kaynak modüllerin gerçek kayıtlarından kurulur; uç yalnız sayfa işlemiyle okunur.
describe('üretim akışı listesi (4218 dilim 1, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
  let urunNo = 0;
  let projeId = 0;
  let revizyonId = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    await giris(kullaniciAdi);
  }

  async function makineKur(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`UAM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`UAI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]);
    // UE20: iş başlatan test kişileri bu istasyonda yetkindir.
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`UAK${sayac}`, 'Tezgah', ist?.id]);
    if (!m) throw new Error('makine kurulamadı');
    return m.id;
  }

  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak']): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak,
    ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
    terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  // Terminal komutlarının HTTP ucu yok (238 H3): terminal onları Arkon üzerinden uretim-emirleri/disari.ts ile yapar.
  const terminal = async (id: number, yol: string, govde?: unknown): Promise<Cevap<{ mesaj?: string }>> => {
    const k = kullanicilar.get('operator')!;
    const komut = yol.replace(/^\//, '');
    try {
      await o().vt.tx((db) => {
        if (komut === 'baslat') return emirBaslat(db, k, id);
        if (komut === 'bitir') return emirBitir(db, k, id, (govde as { saglamAdet?: number } | undefined)?.saglamAdet);
        if (komut === 'sayim') return emirSayim(db, k, id, sayimGovdesi.parse(govde));
        throw new Error(`bilinmeyen komut ${yol}`);
      });
      return { durum: 200, govde: {} };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, govde: h.govde() };
      throw h;
    }
  };

  before(async () => {
    ortam = await testVeritabaniKur('akis_uretim_akisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu, retKancasi });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['operator_iki', 'operator'], ['depo', 'depo'], ['cam', 'cam']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('UA-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    // 3809: GKK tipi aktifken fasonun arkasına istasyonsuz otomatik GKK adımı girer; yolculuk testi rotadaki adımlara bakar.
    await ortam.sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE kod = 'GKK'");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('UA-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ua-dnm-1', 'mamul', 'UA-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'ua-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UAKIS.1', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    // Emrin kaynak revizyonu gerçek bir satırdır; iptal durumu açık ve yürürlükteki revizyonların tekil dizinine girmez.
    revizyonId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  async function tekAdimliEmir(): Promise<{ id: number; isEmriId: number; makineId: number }> {
    const makineId = await makineKur();
    const e = await o().vt.tx((db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId, projeId, isEmirleri: [adim(1, { tur: 'makine', id: makineId })],
    }));
    return { id: e.uretimEmriId, isEmriId: e.isEmriIdleri[0]!, makineId };
  }
  const akis = async (ad: string, sorgu = ''): Promise<UretimAkisiCevabi> => {
    const c = await istek(ad, 'GET', `/akis/uretim-akisi${sorgu}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return uretimAkisiCevabi.parse(c.govde);
  };
  const retEkle = (neden: string, kaynak: string, emirId: number | null, saatOnce = 0) => o().sahip.sorgu(
    `INSERT INTO uretim_emirleri_ret_kaydi (zaman, kisi_id, modul, yontem, yol, kod, neden, kaynak, emir_id)
     VALUES (now() - make_interval(hours => $5), $1, 'uretim-emirleri', 'POST', '/adimli-emirler/:id/adim-durumu/terminal', 'CAKISMA', $2, $3, $4)`,
    [yoneticiId, neden, kaynak, emirId, saatOnce]);

  test('UA-1: yalnız emirleri okuyan görür; operatör 403', async () => {
    assert.equal((await istek('operator', 'GET', '/akis/uretim-akisi')).durum, 403);
    assert.equal((await istek('planlama_proje', 'GET', '/akis/uretim-akisi')).durum, 200);
  });

  test('UA-G5-1: yer listesi ucu listeyle aynı yetkide; yön ve adım şemadan geçer', async () => {
    assert.equal((await istek('operator', 'GET', '/akis/uretim-akisi/yerler?isEmriId=1&yon=nereden')).durum, 403);
    assert.equal((await istek('planlama_proje', 'GET', '/akis/uretim-akisi/yerler?isEmriId=987654&yon=nereye')).durum, 404);
    assert.equal((await istek('planlama_proje', 'GET', '/akis/uretim-akisi/yerler?isEmriId=1&yon=yukari')).durum, 400);
    assert.equal((await istek('planlama_proje', 'GET', '/akis/uretim-akisi/yerler?isEmriId=0&yon=nereden')).durum, 400);
  });

  test('UA-2: başlat, sayım, kalite onayı ve bitiş satır olur; çalışma satırı başlangıç, bitiş ve süre taşır', async () => {
    const { id } = await tekAdimliEmir();
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const c = await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}`);
    const islemler = c.satirlar.map((s) => s.islem);
    assert.ok(islemler.includes('Başlatıldı') && islemler.includes('Çalışma') && islemler.includes('Kalite onayı'), islemler.join(', '));
    assert.ok(c.satirlar.every((s) => s.emir?.id === id && s.sonuc === 'yazildi' && s.sahip === null));
    // 4248 G2: sağlam sayım ürünü istasyonun konumuna girer; Stok satırı Çıkan adedi ve Nereye konumu taşır.
    const giris = c.satirlar.find((s) => s.islem === 'Üretim girişi');
    assert.ok(giris, islemler.join(', '));
    assert.equal(giris.asama, 'stok');
    assert.equal(giris.cikan, 4);
    assert.equal(giris.nereye?.tur, 'istasyon');
    assert.equal(giris.ureten?.ad, 'Deneme operator');
    const calisma = c.satirlar.find((s) => s.islem === 'Çalışma')!;
    assert.ok(calisma.baslangic !== null && calisma.bitis !== null && calisma.sureDk !== null && calisma.sureDk >= 0);
    assert.equal(calisma.adim?.opNo, 10);
    assert.equal(calisma.ureten?.ad, 'Deneme operator');
    assert.equal(c.satirlar.find((s) => s.islem === 'Kalite onayı')?.asama, 'kalite');
    assert.equal(c.asamalar.emir.toplam + c.asamalar.uretim.toplam + c.asamalar.kalite.toplam + c.asamalar.stok.toplam, c.toplam);
    assert.equal(c.asamalar.emir.toplam, 1, '4248 G1: emrin açılışı');
  });

  test('4695: geri alınan bitişin çalışma satırı Geri alındı olur, yeniden bitirilince yeni satır yazılıdır', async () => {
    const [m1, m2] = [await makineKur(), await makineKur()];
    const { uretimEmriId: id, isEmriIdleri: [ie1] } = await o().vt.tx((db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId, projeId, isEmirleri: [adim(1, { tur: 'makine', id: m1 }), adim(2, { tur: 'makine', id: m2 })],
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 1 })).durum, 200);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    assert.equal((await istek('operator', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(ie1!)}/bitisi-geri-al`)).durum, 200);
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const calisma = (await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}`)).satirlar.filter((s) => s.islem === 'Çalışma');
    assert.deepEqual(calisma.map((s) => [s.sonuc, s.neden]), [['yazildi', null], ['geri_alindi', 'Bitiş geri alındı']]);
  });

  test('UA-G2: emre bağlı malzeme isteği Malzeme satırıdır; iptal edilen istek geri alındı olur, depodan istasyona yer taşır', async () => {
    const { id, makineId } = await tekAdimliEmir();
    const ist = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makineId]))!.id;
    const sarf = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'UA-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ua-sarf-${String(id)}`, 100 + id, JSON.stringify({ id: `ua-sarf-${String(id)}`, com: { ad: 'Deneme sarf' } }), yoneticiId]))!.no;
    const ac = await istek<{ istek: { id: number; surum: number } }>('yonetici', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: sarf, miktar: '3', istasyonId: ist, uretimEmriId: id, not: null, kaynakKimligi: `ua-g2-${String(id)}` });
    assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const once = await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}&asama=malzeme`);
    const istendi = once.satirlar.find((s) => s.islem === 'Malzeme istendi');
    assert.ok(istendi, once.satirlar.map((s) => s.islem).join(', '));
    assert.equal(istendi.asama, 'malzeme');
    assert.equal(istendi.sonuc, 'yazildi');
    assert.equal(istendi.giren?.malzemeId, sarf);
    assert.equal(Number(istendi.giren?.miktar), 3);
    assert.equal(istendi.nereden?.tur, 'depo');
    assert.equal(istendi.nereye?.istasyonId, ist);
    assert.equal(once.asamalar.malzeme.toplam, 1);
    const iptal = await istek('yonetici', 'POST', `/stok/malzeme-istekleri/${String(ac.govde.istek.id)}/iptal-et`, { surum: ac.govde.istek.surum });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    const sonra = await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}&asama=malzeme`);
    const kapandi = sonra.satirlar.find((s) => s.islem === 'İstek iptal edildi');
    assert.equal(kapandi?.sonuc, 'geri_alindi');
    assert.equal(sonra.asamalar.malzeme.toplam, 2);
    // Kaynak süzgeci (terminal/elle/SmartES) stok satırını almaz: stok satırının kaynağı yoktur.
    assert.equal((await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}&kaynak=terminal&asama=malzeme`)).satirlar.length, 0);
  });

  test('UA-G5-2: üretim satırı adımın Nereye yerini ve Çıkan adedini taşır; yer listesinde rota hedefi sonraki adımın istasyonudur', async () => {
    const [mA, mB] = [await makineKur(), await makineKur()];
    const e = await o().vt.tx((db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId, projeId,
      isEmirleri: [adim(1, { tur: 'makine', id: mA }), adim(2, { tur: 'makine', id: mB })],
    }));
    const [op10, op20] = [e.isEmriIdleri[0]!, e.isEmriIdleri[1]!];
    const istasyonu = async (m: number) => (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [m]))!.id;
    const [istA, istB] = [await istasyonu(mA), await istasyonu(mB)];
    const konumu = async (ist: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [ist]))?.id;
    assert.equal((await terminal(e.uretimEmriId, 'baslat')).durum, 200);
    assert.equal((await terminal(e.uretimEmriId, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, e.uretimEmriId, 'onay'));
    const kA = await konumu(istA);
    assert.ok(kA !== undefined, 'sayım istasyonun konumunu açar');
    // Doğrudan eklenen istasyonun konumu ilk işinde açılır; B henüz iş görmedi.
    await o().sahip.sorgu(
      `INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT depo_id, 'IST-' || $1, 'istasyon', 'Deneme B', $1::int FROM stok_konum WHERE id = $2`, [istB, kA]);
    const kB = (await konumu(istB))!;
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e.uretimEmriId]))!.no;
    const satir = async () => (await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}&asama=uretim`)).satirlar.find((x) => x.islem === 'Başlatıldı')!;
    const once = await satir();
    assert.equal(once.adim?.id, op10);
    assert.equal(once.cikan, 4);
    // 4338: seçili yer yokken Nereye istasyonun kendisidir (parça istasyonda kalır); teslimsiz çıktı rota işaretli.
    assert.deepEqual([once.nereye?.konumId, once.nereye?.rota, once.nereye?.islem], [kA, true, null], 'teslim yokken çıktı istasyonda durur');
    // Rota hedefi önde: sonraki adımın istasyonu (4338: rota içi); adımın kendi istasyonu listede yok.
    const yerler = await istek<{ yerler: { konumId: number | null; istasyonId: number | null; rota: boolean }[] }>(
      'planlama_proje', 'GET', `/akis/uretim-akisi/yerler?isEmriId=${String(op10)}&yon=nereye`);
    assert.equal(yerler.durum, 200, JSON.stringify(yerler.govde));
    assert.deepEqual([yerler.govde.yerler[0]?.konumId, yerler.govde.yerler[0]?.rota], [kB, true]);
    assert.ok(!yerler.govde.yerler.some((y) => y.konumId === kA));
    assert.equal(yerler.govde.yerler.filter((y) => y.rota).length, 1);
    // Son adımın rota hedefi yoktur (varsayım 4).
    const son = await istek<{ yerler: { rota: boolean }[] }>('planlama_proje', 'GET', `/akis/uretim-akisi/yerler?isEmriId=${String(op20)}&yon=nereye`);
    assert.ok(son.govde.yerler.every((y) => !y.rota));
    // Akıştan gönderilen teslim: Nereye teslimin hedefi, hali ve kimliğiyle; rota hedefiyse rota.
    const teslimId = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, uretim_emri_id, is_emri_id, gonderen_kisi_id)
       VALUES ($1, $1, $2, 4, $3, $4, $5, $6, $7) RETURNING id`, [`T-UAG5-${String(op10)}`, urunNo, kA, kB, e.uretimEmriId, op10, yoneticiId]))!.id;
    await o().sahip.sorgu(
      `INSERT INTO stok_uretim_akisi_teslimi (teslim_id, uretim_emri_id, kaynak_is_emri_id, rota_disi, gerekce, kisi_id) VALUES ($1, $2, $3, false, NULL, $4)`,
      [teslimId, e.uretimEmriId, op10, yoneticiId]);
    const sonra = await satir();
    assert.deepEqual([sonra.nereye?.konumId, sonra.nereye?.rota, sonra.nereye?.islem], [kB, true, { tur: 'teslim', id: teslimId, durum: 'yolda', hareketId: null }]);
    // İptal edilen teslimin izi sayılmaz: çıktı yeniden istasyonda görünür.
    await o().sahip.sorgu("UPDATE stok_teslim SET durum = 'iptal', kapanis = now() WHERE id = $1", [teslimId]);
    assert.equal((await satir()).nereye?.konumId, kA);
  });

  test('UA-G5-3: Nereden listesi girdinin bulunduğu yerlerdir; adımın istasyonu önce, depo, sonra öteki istasyon; yalnız kalite bekleyen yer pasif', async () => {
    const { id, isEmriId, makineId } = await tekAdimliEmir();
    // Girdisi tanımsız adımda liste boştur (Boş veri yolu); ekran "Girdi tanımlı değil" der.
    const bos = await istek<{ yerler: unknown[] }>('planlama_proje', 'GET', `/akis/uretim-akisi/yerler?isEmriId=${String(isEmriId)}&yon=nereden`);
    assert.equal(bos.durum, 200);
    assert.deepEqual(bos.govde.yerler, []);
    const ist = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makineId]))!.id;
    const baska = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [await makineKur()]))!.id;
    const depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_depo (kod, ad) VALUES ($1, 'Deneme depo') RETURNING id", [`UAD${String(id)}`]))!.id;
    const konum = async (kod: string, tur: string, istasyonId: number | null) => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) VALUES ($1, $2, $3, $2, $4) RETURNING id', [depo, kod, tur, istasyonId]))!.id;
    const [kIst, kZemin, kBaska] = [await konum(`UA-I-${String(id)}`, 'istasyon', ist), await konum(`UA-Z-${String(id)}`, 'depo_zemini', null), await konum(`UA-B-${String(id)}`, 'istasyon', baska)];
    const kart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'UA-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ua-hm-${String(id)}`, 200 + id, JSON.stringify({ id: `ua-hm-${String(id)}`, com: { ad: 'Deneme hammadde' } }), yoneticiId]))!.no;
    const bakiye = (k: number, kalite: string, miktar: string) => o().sahip.sorgu(
      'INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, now())', [kart, k, kalite, miktar]);
    await bakiye(kBaska, 'serbest', '1');
    await bakiye(kZemin, 'serbest', '3');
    await bakiye(kIst, 'karar_bekliyor', '2');
    const yerler = await o().vt.tx((db) => adimNeredenYerleri(db, { isEmriId, uretimEmriId: id, istasyonId: ist }, { malzemeId: kart, statuId: null }));
    assert.deepEqual(yerler.map((y) => [y.konum.id, y.serbest === null ? null : Number(y.serbest), y.pasif]),
      [[kIst, null, 'Kalite kararı bekliyor'], [kZemin, 3, null], [kBaska, 1, null]]);
  });

  test('UA-2b: çalışma satırının başlangıcı aynı adımda bitirenin kendi başlatmasıdır; sonra başlatan başkası sayılmaz', async () => {
    const { id, isEmriId } = await tekAdimliEmir();
    const ist = (await o().sahip.tek<{ id: number }>('SELECT i.istasyon_id AS id FROM makine i JOIN uretim_emirleri_is_emri e ON e.makine_id = i.id WHERE e.id = $1', [isEmriId]))!.id;
    const op = kullanicilar.get('operator')!.id;
    const depo = kullanicilar.get('depo')!.id;
    const ekle = (kisi: number, olay: 'baslat' | 'bitir', dkOnce: number) => o().sahip.sorgu(
      `INSERT INTO uretim_kaydi (emir_id, is_emri_id, kisi_id, istasyon_id, olay, saglam_adet, zaman)
       VALUES ($1, $2, $3, $4, $5, $6, now() - make_interval(mins => $7))`,
      [id, isEmriId, kisi, ist, olay, olay === 'bitir' ? 1 : null, dkOnce]);
    await ekle(op, 'baslat', 90);
    await ekle(depo, 'baslat', 30);
    await ekle(op, 'bitir', 10);
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const calisma = (await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}`)).satirlar.find((s) => s.islem === 'Çalışma')!;
    assert.equal(calisma.sureDk, 80, 'operatörün kendi 90 dk önceki başlatması; 30 dk önceki başkasınınki değil');
  });

  test('UA-6: kaynak partisi en yeni kayıtları verir; küçük partiyle akış kesilmez, büyük partiyle aynı', async () => {
    const { id } = await tekAdimliEmir();
    for (const saat of [3, 2, 1]) await retEkle(`Sınır ${saat}.`, 'elle', id, saat);
    const bas = (await o().sahip.tek<{ bas: string }>("SELECT to_json(now() - interval '4 hours') #>> '{}' AS bas"))!.bas;
    const iki = await o().vt.tx((db) => uretimAkisiKayitlari(db, pen(bas, 2)));
    assert.equal(iki.length, 2);
    assert.ok(Date.parse(iki[0]!.zaman) >= Date.parse(iki[1]!.zaman), 'en yeni önce');
    assert.ok(Date.parse(iki[1]!.zaman) > Date.parse(bas) + 3 * 3_600_000 - 60_000, 'en eski (3 saat önceki) ret dışarıda');
    const sorgu = uretimAkisiSorgusu.parse({});
    const kucuk = await o().vt.tx(async (db) => uretimAkisi(db, sorgu, (await kullaniciYukle(db, yoneticiId))!, parti(2)));
    const buyuk = await o().vt.tx(async (db) => uretimAkisi(db, sorgu, (await kullaniciYukle(db, yoneticiId))!));
    assert.deepEqual(ozet(kucuk), ozet(buyuk));
    assert.equal(kucuk.toplamSinirli, undefined);
  });

  test('UA-3: reddedilen komut geri alınsa da "Reddedildi" satırıdır; yalnız sorunlu süzgeci yalnız retleri verir', async () => {
    const r = await istek('yonetici', 'POST', '/adimli-emirler/987654/kapat', { surum: 1 });
    assert.equal(r.durum, 404);
    const c = await akis('yonetici', '?sorunlu=1');
    assert.ok(c.satirlar.length >= 1);
    assert.ok(c.satirlar.every((s) => s.sonuc === 'reddedildi'));
    const kapat = c.satirlar.find((s) => s.islem === 'Emri kapatma');
    assert.equal(kapat?.asama, 'kapanis');
    assert.equal(kapat?.kaynak, 'elle');
    assert.equal(kapat?.emir, null, 'olmayan emir adlandırılmaz');
    assert.ok(c.asamalar.kapanis.sorunlu >= 1);
  });

  test('UA-4 (4219 D4): sahiplik reddi sahibiyle etiketlenir; öteki ret sahipsiz', async () => {
    const { id } = await tekAdimliEmir();
    await retEkle(SMARTES_URETIMI, 'terminal', id);
    await retEkle(KAYNAK_DEGISTI_ILETISI, 'smartes', id);
    await retEkle('Adım başlamadan bitirilemez.', 'elle', id);
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const c = await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}`);
    const sahipler = new Map(c.satirlar.map((s) => [s.neden, s.sahip]));
    assert.equal(sahipler.get(SMARTES_URETIMI), 'smartes');
    assert.equal(sahipler.get(KAYNAK_DEGISTI_ILETISI), 'terminal');
    assert.equal(sahipler.get('Adım başlamadan bitirilemez.'), null);
    const terminalden = await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}&kaynak=terminal`);
    assert.deepEqual(terminalden.satirlar.map((s) => s.neden), [SMARTES_URETIMI]);
  });

  test('UA-5: pencere dışındaki satır 24 saatte görünmez, 7 günde görünür; aşama süzgeci sayıları değiştirmez; sayfalar', async () => {
    const { id } = await tekAdimliEmir();
    // 4248 G1: emrin açılışı da bir satırdır; bu test yalnız eski reddi ölçer, açılış iki pencerenin de dışında.
    await o().sahip.sorgu("UPDATE uretim_emri SET acilma = now() - interval '10 days' WHERE id = $1", [id]);
    await retEkle('Eski ret.', 'elle', id, 48);
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const ara = `ara=${encodeURIComponent(emirNo)}`;
    assert.equal((await akis('yonetici', `?${ara}`)).satirlar.length, 0);
    const hafta = await akis('yonetici', `?${ara}&aralik=7g`);
    assert.deepEqual(hafta.satirlar.map((s) => s.neden), ['Eski ret.']);
    const emirAsamasi = await akis('yonetici', `?${ara}&aralik=7g&asama=kapanis`);
    assert.equal(emirAsamasi.satirlar.length, 0);
    assert.deepEqual(emirAsamasi.asamalar, hafta.asamalar);
    const tum = await akis('yonetici', '?aralik=7g&sayfaBoyu=1');
    assert.equal(tum.satirlar.length, 1);
    assert.ok(tum.toplam !== null && tum.toplam > 1);
    const ikinci = await akis('yonetici', '?aralik=7g&sayfaBoyu=1&sayfa=2');
    assert.notEqual(ikinci.satirlar[0]?.id, tum.satirlar[0]?.id);
    assert.ok(Date.parse(tum.satirlar[0]!.zaman) >= Date.parse(ikinci.satirlar[0]!.zaman), 'en yeni önce');
    assert.equal(tum.toplamSinirli, undefined);
    assert.equal((await istek('yonetici', 'GET', '/akis/uretim-akisi?aralik=1y')).durum, 400);
  });
  test('UA-G1: emir açılışı ve iptali, hazırlık defteri, fason gidiş ve dönüşü, kapanış defteri kendi aşamasında satır olur', async () => {
    const makineId = await makineKur();
    const firma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fasoncu G1', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    const e = await o().vt.tx((db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      malzemeNo: urunNo, adet: 12, teslim: null, kaynakRotaRevizyonId: revizyonId, projeId,
      isEmirleri: [adim(1, { tur: 'makine', id: makineId }), adim(2, { tur: 'fason', id: firma })],
    }));
    const [op10, op20] = [e.isEmriIdleri[0]!, e.isEmriIdleri[1]!];
    const kisi = kullanicilar.get('planlama_proje')!.id;
    // saat-serbest: defter anları şimdiden dakikalar öncedir, yalnız sıra sınanır (gün ve takvim sonuca girmez)
    const once = (dk: number) => new Date(Date.now() - dk * 60_000).toISOString();
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, gerekce, kisi_id, zaman)
       VALUES ($1, 'cnc', 'onay', 'eksik', 'ORN program elle denendi', $2, $3), ($1, 'cnc', 'kaldir', NULL, NULL, $2, $4)`,
      [op10, kisi, once(50), once(45)]);
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman)
       VALUES ($1, 'gidis', 12, NULL, $2, $3), ($1, 'donus', 10, 2, $2, $4)`, [op20, kisi, once(40), once(30)]);
    // Dış işlem emrine bağlı hareket (iş emri sütunu boş) adımı dış işlem emrinden alır (fason adımının emri açılışta kurulur).
    const die = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_dis_islem_emri WHERE is_emri_id = $1', [op20]))!.id;
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (die_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 3, $2, $3)", [die, kisi, once(35)]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1) ON CONFLICT DO NOTHING', [e.uretimEmriId]);
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_kapanis_defteri (uretim_emri_id, olay, kisi_id, zaman, gerekce, madde)
       VALUES ($1, 'muaf', $2, $3, 'ORN belge sonra gelecek', 'olcum'), ($1, 'kalite_ret', $2, $4, 'ORN ölçüm eksik', NULL)`,
      [e.uretimEmriId, kisi, once(20), once(10)]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = $2, acilma = $3 WHERE id = $1", [e.uretimEmriId, once(5), once(60)]);
    // Pencereden (24 saat) eski defter satırları listede yok.
    const eski = once(26 * 60);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, kisi_id, zaman) VALUES ($1, 'rota', 'onay', 'tamam', $2, $3)", [op10, kisi, eski]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 1, $2, $3)", [op20, kisi, eski]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_kapanis_defteri (uretim_emri_id, olay, kisi_id, zaman) VALUES ($1, 'kalite_onay', $2, $3)", [e.uretimEmriId, kisi, eski]);

    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e.uretimEmriId]))!.no;
    const c = await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}`);
    const ozet = c.satirlar.map((x) => [x.asama, x.islem, x.adim?.opNo ?? null, x.sonuc, x.neden, x.saglam, x.hurda, x.cikan, x.nereden?.ad ?? null, x.nereye?.ad ?? null, x.ureten?.ad ?? null]);
    assert.deepEqual(ozet, [
      ['emir', 'Emir iptal edildi', null, 'yazildi', null, null, null, null, null, null, null],
      ['kapanis', 'Kalite geri çevirdi', null, 'reddedildi', 'ORN ölçüm eksik', null, null, null, null, null, 'Deneme planlama_proje'],
      ['kapanis', 'Madde muaf tutuldu', null, 'yazildi', 'Ölçüm ve numune kararları · ORN belge sonra gelecek', null, null, null, null, null, 'Deneme planlama_proje'],
      ['fason', 'Fasondan döndü', 20, 'yazildi', null, 10, 2, null, 'ORN Fasoncu G1', null, 'Deneme planlama_proje'],
      ['fason', 'Fasona gönderildi', 20, 'yazildi', null, null, null, 3, null, 'ORN Fasoncu G1', 'Deneme planlama_proje'],
      ['fason', 'Fasona gönderildi', 20, 'yazildi', null, null, null, 12, null, 'ORN Fasoncu G1', 'Deneme planlama_proje'],
      ['hazirlik', 'Hazırlık onayı kaldırıldı', 10, 'geri_alindi', 'CNC kurulumu', null, null, null, null, null, 'Deneme planlama_proje'],
      ['hazirlik', 'Hazırlık onaylandı', 10, 'yazildi', 'CNC kurulumu · ORN program elle denendi', null, null, null, null, null, 'Deneme planlama_proje'],
      ['emir', 'Emir açıldı', null, 'yazildi', '12 adet', null, null, null, null, null, 'Deneme planlama_proje'],
    ]);
    const acilis = c.satirlar.at(-1)!;
    assert.equal(acilis.ureten?.ad, 'Deneme planlama_proje', 'açan kişi');
    assert.deepEqual(c.satirlar.filter((x) => x.islem === 'Fasona gönderildi').map((x) => x.nereye?.firmaId), [firma, firma]);
    assert.equal(c.satirlar.find((x) => x.islem === 'Hazırlık onaylandı')?.istasyon?.id,
      (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makineId]))!.id, 'adımın istasyonu');
    for (const asama of ['emir', 'hazirlik', 'kapanis'] as const) assert.equal(c.asamalar[asama].toplam, 2, asama);
    assert.equal(c.asamalar.fason.toplam, 3);
    assert.equal(c.asamalar.kapanis.sorunlu, 1, 'geri çevrilen kapanış onayı sorunlu');
    // Kapanış defteri (gerekçe, kişi) kapanışı okuyamayan kişiye gelmez, aşama sayısına da girmez (Risk G1); öteki aşamalar aynı.
    const cam = await akis('cam', `?ara=${encodeURIComponent(emirNo)}`);
    assert.deepEqual([cam.asamalar.kapanis.toplam, cam.satirlar.filter((x) => x.asama === 'kapanis').length], [0, 0]);
    assert.equal(cam.toplam, c.toplam! - 2);
    const planlama = await akis('planlama_proje', `?ara=${encodeURIComponent(emirNo)}`);
    assert.equal(planlama.asamalar.kapanis.toplam, 2, 'kapanis-oku olan görür');
    const yalnizFason = await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}&asama=fason`);
    assert.deepEqual(yalnizFason.satirlar.map((x) => x.islem), ['Fasondan döndü', 'Fasona gönderildi', 'Fasona gönderildi']);
  });
  test('UA-G3: ilk parça kararı, numune isteği ve kararı, hatalı parça ve kararı Kalite satırıdır; Kalite Merkezi satırı yalnız okuyabilene', async () => {
    const makineId = await makineKur();
    const e = await o().vt.tx((db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      malzemeNo: urunNo, adet: 8, teslim: null, kaynakRotaRevizyonId: revizyonId, projeId,
      isEmirleri: [adim(1, { tur: 'makine', id: makineId }), adim(2, { tur: 'makine', id: makineId }), adim(3, { tur: 'makine', id: makineId })],
    }));
    const [op10, op20, op30] = [e.isEmriIdleri[0]!, e.isEmriIdleri[1]!, e.isEmriIdleri[2]!];
    const kisi = kullanicilar.get('planlama_proje')!.id;
    const kalite = kullanicilar.get('depo')!.id;
    // saat-serbest: defter anları şimdiden dakikalar öncedir, yalnız sıra sınanır (gün ve takvim sonuca girmez)
    const once = (dk: number) => new Date(Date.now() - dk * 60_000).toISOString();
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_ilk_parca_karari (uretim_emri_id, is_emri_id, karar, adet, kisi_id, zaman)
       VALUES ($1, $2, 'ret', 1, $3, $4), ($1, $2, 'onay', 2, $3, $5)`, [e.uretimEmriId, op10, kalite, once(50), once(48)]);
    const numune = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO kalite_merkezi_numune (uretim_emri_id, op_no, balonlar, kritik, neden, parca_sayisi, isteyen_id, istendi)
       VALUES ($1, 20, '{1,2,3}', true, 'ORN her 50 parça', 50, $2, $3) RETURNING id`, [e.uretimEmriId, kisi, once(40)]))!.id;
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_numune_karari (numune_id, karar, "not", kisi_id, zaman) VALUES ($1, 'ret', 'ORN çap dışı', $2, $3)`,
      [numune, kalite, once(38)]);
    const neden = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('UA-G3', 'Deneme çapak', 932) RETURNING id"))!.id;
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, aciklama, kisi_id, zaman)
       VALUES ($1, $2, $1, $3, $4, 3, 'ORN kenarda iz', $5, $6)`, [e.uretimEmriId, op10, op20, neden, kisi, once(30)]);
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id, zaman,
                                                 karar, karar_kisi_id, karar_zamani, karar_notu)
       VALUES ($1, $2, $1, $3, $4, 2, $5, $6, 'hurda', $7, $8, 'ORN kurtarılamaz')`, [e.uretimEmriId, op10, op30, neden, kisi, once(45), kalite, once(20)]);
    // Pencereden (24 saat) eski satır hiçbir kolda yok: ilk parça, numune isteği ve kararı, hatalı parça ayrılışı ve kararı.
    const eski = once(26 * 60);
    await o().sahip.sorgu(
      "INSERT INTO kalite_merkezi_ilk_parca_karari (uretim_emri_id, is_emri_id, karar, adet, kisi_id, zaman) VALUES ($1, $2, 'onay', 1, $3, $4)",
      [e.uretimEmriId, op10, kalite, eski]);
    const eskiNumune = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO kalite_merkezi_numune (uretim_emri_id, op_no, balonlar, neden, isteyen_id, istendi)
       VALUES ($1, 10, '{1}', 'ORN eski istek', $2, $3) RETURNING id`, [e.uretimEmriId, kisi, eski]))!.id;
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_numune_karari (numune_id, karar, "not", kisi_id, zaman) VALUES ($1, 'onay', 'ORN eski karar', $2, $3)`,
      [eskiNumune, kalite, eski]);
    const eskiKalite = (await o().vt.tx((db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      malzemeNo: urunNo, adet: 1, teslim: null, kaynakRotaRevizyonId: revizyonId, projeId, isEmirleri: [adim(1, { tur: 'makine', id: makineId })],
    }))).isEmriIdleri[0]!;
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, aciklama, kisi_id, zaman,
                                                 karar, karar_kisi_id, karar_zamani, karar_notu)
       VALUES ($1, $2, $1, $3, $4, 1, 'ORN eski ayrılış', $5, $6, 'red', $7, $6, 'ORN eski karar')`, [e.uretimEmriId, op10, eskiKalite, neden, kisi, eski, kalite]);
    await o().sahip.sorgu('UPDATE uretim_emri SET acilma = $2 WHERE id = $1', [e.uretimEmriId, once(60)]);

    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e.uretimEmriId]))!.no;
    const c = await akis('yonetici', `?ara=${encodeURIComponent(emirNo)}&asama=kalite`);
    const ozet = c.satirlar.map((x) => [x.islem, x.adim?.opNo ?? null, x.sonuc, x.neden, x.saglam, x.hurda, x.ureten?.ad ?? null]);
    assert.deepEqual(ozet, [
      // Karar satırı kararın anındadır (ayrılış 45 dk önce, karar 20 dk önce).
      ['Hatalı parça: hurda', 10, 'yazildi', '2 adet · ORN kurtarılamaz', null, null, 'Deneme depo'],
      ['Hatalı parça ayrıldı', 10, 'yazildi', '3 adet · Deneme çapak · ORN kenarda iz', null, null, 'Deneme planlama_proje'],
      ['Numune reddedildi', 20, 'reddedildi', 'Kritik · ORN çap dışı', null, null, 'Deneme depo'],
      ['Numune istendi', 20, 'yazildi', 'Kritik · 3 balon · ORN her 50 parça', null, null, 'Deneme planlama_proje'],
      ['Hatalı parça ayrıldı', 10, 'yazildi', '2 adet · Deneme çapak', null, null, 'Deneme planlama_proje'],
      ['İlk parça onaylandı', 10, 'yazildi', '2 adet', null, null, 'Deneme depo'],
      ['İlk parça reddedildi', 10, 'reddedildi', '1 adet', null, null, 'Deneme depo'],
    ]);
    assert.deepEqual([c.asamalar.kalite.toplam, c.asamalar.kalite.sorunlu], [7, 2]);
    assert.equal(c.satirlar.find((x) => x.islem === 'Numune istendi')?.adim?.id, op20, 'numune OP numarasından adıma');
    assert.equal(c.satirlar.find((x) => x.islem === 'İlk parça onaylandı')?.istasyon?.id,
      (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makineId]))!.id, 'adımın istasyonu');
    assert.equal(c.satirlar[0]?.emir?.no, emirNo);
    // İlk parça ve numune (Kalite Merkezi) kalite-merkezi.oku istemeyen kişiye gelmez; hatalı parça akışı okuyan herkese.
    const cam = await akis('cam', `?ara=${encodeURIComponent(emirNo)}&asama=kalite`);
    assert.deepEqual(cam.satirlar.map((x) => x.islem), ['Hatalı parça: hurda', 'Hatalı parça ayrıldı', 'Hatalı parça ayrıldı']);
    assert.deepEqual([cam.asamalar.kalite.toplam, cam.asamalar.kalite.sorunlu], [3, 0]);
  });
  test('UA-G1b: yalnız aşama kaynağı partiyi aşınca da akış kesilmez (küçük parti = büyük parti)', async () => {
    const { isEmriId } = await tekAdimliEmir();
    const bas = (await o().sahip.tek<{ bas: string }>("SELECT to_json(now() - interval '24 hours') #>> '{}' AS bas"))!.bas;
    const kisi = kullanicilar.get('planlama_proje')!.id;
    await assert.rejects(o().vt.tx(async (db) => {
      const cok = 1_000_000;
      const uretim = (await uretimAkisiKayitlari(db, pen(bas, cok))).length;
      const stok = (await stokAkisKayitlari(db, pen(bas, cok))).length;
      const sinir = Math.max(uretim, stok) + 1;
      const asama = (await uretimAkisiAsamaKayitlari(db, pen(bas, cok))).length;
      await db.sorgu(
        `INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, kisi_id, zaman)
         SELECT $1, 'rota', 'onay', 'tamam', $2, now() FROM generate_series(1, $3)`, [isEmriId, kisi, Math.max(0, sinir - asama)]);
      const yon = (await kullaniciYukle(db, yoneticiId))!;
      const k = (a?: AkisOkumaAyari) => uretimAkisi(db, uretimAkisiSorgusu.parse({}), yon, a);
      const c = await k(parti(sinir - 1));
      assert.deepEqual(ozet(c), ozet(await k()), 'üretim ve stok sınırın altında; aşama kaynağı partiyi aşar');
      assert.equal(c.toplamSinirli, undefined);
      throw new Error('geri al');
    }), /geri al/);
  });  test('UA-G3c: gerçek hurda kararı hurdayı bir kez sayar (kararın sayımı Üretim satırı; Kalite karar satırı sayı taşımaz)', async () => {
    const { id } = await tekAdimliEmir();
    await o().sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('UA-G3C', 'Deneme ezik', 933)");
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    const h = await istek<{ kayitId: number; hedefEmir: { id: number; emirNo: string } }>(
      'operator', 'POST', `/uretim-emirleri/${String(id)}/hatali`, { hurdaNedeniKodu: 'UA-G3C', adet: 2 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const yonetici = (await o().vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    await o().vt.tx((db) => hataliKarariVer(db, yonetici, h.govde.kayitId, { karar: 'hurda', not: null, ncrKimlik: null }));
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    // Kol emrinin numarası kök numarayı içerir: iki aramanın satırları kimlikle tekilleşir.
    const tekil = new Map<string, UretimAkisiCevabi['satirlar'][number]>();
    for (const no of [emirNo, h.govde.hedefEmir.emirNo]) for (const x of (await akis('yonetici', `?ara=${encodeURIComponent(no)}`)).satirlar) tekil.set(x.id, x);
    const satirlar = [...tekil.values()].filter((x) => x.emir?.id === id || x.emir?.id === h.govde.hedefEmir.id);
    const karar = satirlar.find((x) => x.islem === 'Hatalı parça: hurda');
    assert.deepEqual([karar?.hurda, karar?.neden], [null, '2 adet']);
    assert.equal(satirlar.reduce((t, x) => t + (x.hurda ?? 0), 0), 2, satirlar.map((x) => `${x.islem}:${String(x.hurda)}`).join(', '));
  });
  // 4248 G4: Arkon kaydı gerçek uçla yazılır (yansıma TMI komutunun içinde sonuçlanır); kişiler geçici rolle (yansima.test.ts kalıbı).
  async function islemliKisi(ad: string, islemler: readonly string[]): Promise<number> {
    const rol = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]))!.id;
    for (const islem of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
    const yoneticiRolu = (await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu);
      return yeni;
    });
    await giris(ad);
    return id;
  }
  test('UA-G4: CORE\'a yazılamayan terminal kaydı Üretim satırıdır; sayı taşımaz, ret kaydıyla çiftlenmez; gizli tür, kapsam ve yetki süzülür', async () => {
    await o().sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.rotasiz-emir', 'true', $1) ON CONFLICT (anahtar) DO UPDATE SET deger = 'true'",
      [yoneticiId]);
    const yer = async (n: string) => {
      const im = await istek<{ id: number }>('yonetici', 'POST', '/is-merkezleri', { kod: `UG4M${n}`, ad: `Deneme merkez ${n}` });
      const ist = await istek<{ id: number; kod: string }>('yonetici', 'POST', '/istasyonlar', { kod: `UG4I${n}`, ad: `Deneme istasyon ${n}`, isMerkeziId: im.govde.id, tip: 'talasli' });
      assert.equal(ist.durum, 200, JSON.stringify(ist.govde));
      const emir = (await o().sahip.tek<{ id: number }>(
        'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, proje_id) VALUES ($1, $2, 50, $3, $4, $5) RETURNING id',
        [`UG4-${n}`, 'Deneme yansıma', ist.govde.id, yoneticiId, projeId]))!.id;
      return { merkez: im.govde.id, istasyon: ist.govde.id, kod: ist.govde.kod, emir };
    };
    const [a, b] = [await yer('1'), await yer('2')];
    // Arkon'un machine alanı istasyon kodudur; CORE makine kodu mc alanında (A'nın istasyonundaki makine).
    const makineA = (await o().sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('UG4K1', 'Deneme tezgah G4', $1) RETURNING id", [a.istasyon]))!.id;
    const opId = await islemliKisi('ug4op', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2), ($1, $3)', [opId, a.istasyon, b.istasyon]);
    let n = 0;
    const kayit = async (tur: 'events' | 'counts', satir: Record<string, unknown>) => {
      const c = await istek('ug4op', 'POST', `/arkon/kayitlar/${tur}/ekle`, { satirlar: [{ cid: `ug4-${String((n += 1))}`, ...satir }], kaynak: 'ug4' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    // Her emirde: başla, bitir, bitmiş emre sayım (CORE reddeder; Arkon kaydı yazılı kalır). Gizli tür aşağıda doğrudan yazılır: başlamadan
    // önceki sayım ilk parça kararına düşer ve bitişi reddettirir (sıra testin önceki adımlarına bağlı kalırdı).
    for (const y of [a, b]) {
      await kayit('events', { pkgId: `tmi-ue-${String(y.emir)}`, state: 'running' });
      await kayit('events', { pkgId: `tmi-ue-${String(y.emir)}`, state: 'done' });
      await kayit('counts', { pkgId: `tmi-ue-${String(y.emir)}`, kind: 'good', delta: 2, machine: y.kod, ...(y === a ? { mc: 'UG4K1' } : {}) });
    }
    const yansimalar = await o().sahip.sorgu<{ emir_id: number; sonuc: string }>(
      'SELECT y.emir_id, y.sonuc FROM arkon_tmi_yansima y WHERE y.emir_id = ANY($1::int[]) ORDER BY y.id', [[a.emir, b.emir]]);
    assert.deepEqual(yansimalar.filter((y) => y.sonuc === 'reddedildi').map((y) => y.emir_id), [a.emir, b.emir], JSON.stringify(yansimalar));
    // Pencereden (24 saat) eski yazılamayan kayıt listede yok.
    const eskiKayit = (await o().sahip.tek<{ id: number; zaman: string }>(
      `INSERT INTO arkon_kayit (tur, cid, zaman, makine, emir_no, govde, kisi_id) VALUES ('counts', 'ug4-eski', now() - interval '26 hours', $1, NULL, '{}', $2)
       RETURNING id::float8 AS id, zaman::text`, [a.kod, opId]))!;
    await o().sahip.sorgu(
      "INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc, neden) VALUES ($1, $2::timestamptz, $3, $4, 'reddedildi', 'ORN eski ret')",
      [eskiKayit.id, eskiKayit.zaman, a.emir, opId]);
    // Pencere içindeki gizli tür (bekliyor, kendiliğinden çözülür) TMI yansımaları ekranındaki gibi akışta da yok.
    const bekleyen = (await o().sahip.tek<{ id: number; zaman: string }>(
      `INSERT INTO arkon_kayit (tur, cid, zaman, makine, emir_no, govde, kisi_id) VALUES ('counts', 'ug4-bekleyen', now() - interval '1 hour', $1, NULL, '{}', $2)
       RETURNING id::float8 AS id, zaman::text`, [a.kod, opId]))!;
    await o().sahip.sorgu(
      "INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc, neden) VALUES ($1, $2::timestamptz, $3, $4, 'bekliyor', NULL)",
      [bekleyen.id, bekleyen.zaman, a.emir, opId]);

    const emirNo = async (id: number) => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const [noA, noB] = [await emirNo(a.emir), await emirNo(b.emir)];
    const terminalSatirlari = (c: UretimAkisiCevabi) => c.satirlar.filter((x) => x.id.startsWith('ty'));
    const ca = await akis('yonetici', `?ara=${encodeURIComponent(noA)}`);
    const ta = terminalSatirlari(ca);
    assert.deepEqual(ta.map((x) => [x.asama, x.islem, x.sonuc, x.kaynak, x.ureten?.ad ?? null]), [['uretim', 'Terminal sayımı', 'reddedildi', 'terminal', 'Deneme ug4op']]);
    assert.ok(ta[0]!.neden !== null && ta[0]!.neden !== '', 'neden ekrandaki ret metni');
    assert.deepEqual([ta[0]!.makine?.id, ta[0]!.istasyon?.id], [makineA, a.istasyon], 'makine mc kodundan, istasyon Arkon istasyon kodundan');
    // Satır sayı taşımaz; emrin sayı toplamı yazılan kayıtlardan gelir ve değişmez (Risk G4 b).
    assert.deepEqual(ta.map((x) => [x.saglam, x.hurda, x.cikan]), [[null, null, null]]);
    assert.equal(ca.satirlar.reduce((t, x) => t + (x.saglam ?? 0), 0), 0, 'bitmiş emre sayım yazılmadı');
    // Yansıma reddi uç dışında, TMI komutunun içindedir: ret kaydına düşmez, akışta tek satırdır (Risk G4 c).
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_ret_kaydi WHERE emir_id = $1', [a.emir]))!.n, 0);
    assert.equal(ca.satirlar.filter((x) => x.sonuc === 'reddedildi').length, 1);
    // B'nin satırı: istasyon Arkon kaydında çözülmüş istasyondan (mc yok, makine boş).
    const cb = await akis('yonetici', `?ara=${encodeURIComponent(noB)}`);
    assert.deepEqual(terminalSatirlari(cb).map((x) => [x.sonuc, x.istasyon?.id, x.makine]), [['reddedildi', b.istasyon, null]], JSON.stringify(terminalSatirlari(cb)));
    // Kapsam: A'nın iş merkeziyle kısıtlı okuyucu B'nin kaydını görmez, sayı da süzülür.
    const kisitli = await islemliKisi('ug4izle', ['arkon.yansima-oku', 'sayfa.uretim-emirleri']);
    assert.equal((await istek('yonetici', 'POST', `/kisi-is-merkezleri/${String(kisitli)}/belirle`, { isMerkeziIdleri: [a.merkez] })).durum, 200);
    assert.equal(terminalSatirlari(await akis('ug4izle', `?ara=${encodeURIComponent(noA)}`)).length, 1);
    const darB = await akis('ug4izle', `?ara=${encodeURIComponent(noB)}`);
    assert.deepEqual([terminalSatirlari(darB).length, darB.asamalar.uretim.sorunlu], [0, 0]);
    // CORE'da bulunamayan emir, istasyon ve makine kodu Neden'de metin; kimlik uydurulmaz. İç hata özeti (son_hata, "hatali" nedeni) çıkmaz.
    const dogrudan = async (cid: string, sonuc: string, neden: string) => {
      const k = (await o().sahip.tek<{ id: number; zaman: string }>(
        `INSERT INTO arkon_kayit (tur, cid, zaman, makine, emir_no, govde, kisi_id) VALUES ('counts', $1, now() - interval '2 hours', 'ORN-YOK-I', 'ORN-YOK-E', '{"mc":"ORN-YOK-M"}', $2)
         RETURNING id::float8 AS id, zaman::text`, [cid, opId]))!;
      return (await o().sahip.tek<{ id: number }>(
        `INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc, neden, deneme, son_hata) VALUES ($1, $2::timestamptz, NULL, $3, $4, $5, 5, 'SQLSTATE 23505 orn_ic_kisit')
         RETURNING id::float8 AS id`, [k.id, k.zaman, opId, sonuc, neden]))!.id;
    };
    const yok = await dogrudan('ug4-yok', 'eslenemedi', 'ORN ekrandaki eşlenemedi metni');
    // Kayıtta istasyon yok (machine alanı boş), mc CORE makinesi: istasyon o makinenin istasyonu.
    const mcKayit = (await o().sahip.tek<{ id: number; zaman: string }>(
      `INSERT INTO arkon_kayit (tur, cid, zaman, makine, emir_no, govde, kisi_id) VALUES ('counts', 'ug4-mc', now() - interval '2 hours', NULL, NULL, '{"mc":"UG4K1"}', $1)
       RETURNING id::float8 AS id, zaman::text`, [opId]))!;
    const mcli = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc, neden) VALUES ($1, $2::timestamptz, $3, $4, 'eslenemedi', 'ORN mc metni') RETURNING id::float8 AS id",
      [mcKayit.id, mcKayit.zaman, a.emir, opId]))!.id;
    const hatali = await dogrudan('ug4-hatali', 'hatali', 'SQLSTATE 23505 orn_ic_kisit');
    const op = await akis('yonetici', `?ara=${encodeURIComponent('ug4op')}`);
    const bul = (id: number) => op.satirlar.find((x) => x.id === `ty${String(id)}`);
    assert.deepEqual([bul(yok)?.neden, bul(yok)?.emir, bul(yok)?.istasyon, bul(yok)?.makine],
      ['Emir ORN-YOK-E · İstasyon ORN-YOK-I · Makine ORN-YOK-M · ORN ekrandaki eşlenemedi metni', null, null, null]);
    assert.deepEqual([bul(mcli)?.makine?.id, bul(mcli)?.istasyon?.id, bul(mcli)?.neden], [makineA, a.istasyon, 'ORN mc metni']);
    assert.deepEqual([bul(hatali)?.sonuc, bul(hatali)?.neden?.endsWith('"CORE\'a yazılamayanlar" ekranından yeniden deneyebilir.')], ['eslenemedi', true]);
    assert.ok(!JSON.stringify(op).includes('SQLSTATE'), 'iç hata özeti cevapta');
    // Yetki: TMI yansımalarını okuyamayan kişiye satır da sayı da gelmez.
    const cam = await akis('cam', `?ara=${encodeURIComponent(noA)}`);
    assert.deepEqual([terminalSatirlari(cam).length, cam.asamalar.uretim.sorunlu], [0, 0]);
  });
  test('UA-G4b: yalnız terminal yansıması kaynağı partiyi aşınca da akış kesilmez (küçük parti = büyük parti)', async () => {
    const { id } = await tekAdimliEmir();
    const bas = (await o().sahip.tek<{ bas: string }>("SELECT to_json(now() - interval '24 hours') #>> '{}' AS bas"))!.bas;
    const kisi = kullanicilar.get('planlama_proje')!.id;
    await assert.rejects(o().vt.tx(async (db) => {
      const cok = 1_000_000;
      const yonetici = (await kullaniciYukle(db, yoneticiId))!;
      const sinir = Math.max(
        (await uretimAkisiKayitlari(db, pen(bas, cok))).length, (await stokAkisKayitlari(db, pen(bas, cok))).length,
        (await uretimAkisiAsamaKayitlari(db, pen(bas, cok))).length, (await uretimAkisiKaliteKayitlari(db, pen(bas, cok))).length) + 1;
      const yansima = (await uretimAkisiYansimalari(db, yonetici, pen(bas, cok))).length;
      await db.sorgu(
        `WITH k AS (
           INSERT INTO arkon_kayit (tur, cid, zaman, govde, kisi_id)
           SELECT 'counts', 'ug4b-' || g, now(), '{}', $2 FROM generate_series(1, $3) g RETURNING id, zaman)
         INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc, neden) SELECT id, zaman, $1, $2, 'reddedildi', 'ORN ret' FROM k`,
        [id, kisi, Math.max(0, sinir - yansima)]);
      const k = (a?: AkisOkumaAyari) => uretimAkisi(db, uretimAkisiSorgusu.parse({}), yonetici, a);
      const c = await k(parti(sinir - 1));
      assert.deepEqual(ozet(c), ozet(await k()), 'öteki kaynaklar sınırın altında; terminal yansıması kaynağı partiyi aşar');
      assert.equal(c.toplamSinirli, undefined);
      throw new Error('geri al');
    }), /geri al/);
  });
  // 4248 G4: SmartES hareketleri okuyucunun yazdığı satırlardır (smartes.test.ts kalıbı: durum ve hareket doğrudan); iş emri giden kutusundan.
  async function smartesHareketKur(isEmriId: number, makineKodu: string, kisi: number): Promise<number> {
    const smartesId = 900_000 + isEmriId;
    const no = `ORN-SM-${String(isEmriId)}`;
    await o().sahip.sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, '{}', now(), now())`,
      [smartesId, no, makineKodu]);
    await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $2, 'gonderildi', now())", [isEmriId, no]);
    await o().sahip.sorgu(
      `INSERT INTO smartes_hareket (smartes_id, sira, tur, an, aktivite_adi, smartes_kullanici, durum, kisi_id, durus_eslenmemis, hata, olusma, yazilma) VALUES
         ($1, 1, 'ayar', now() - interval '26 hours', NULL, 'ORN-ESKI', 'kisi-bekliyor', NULL, false, NULL, now(), NULL),
         ($1, 2, 'baslat', now() - interval '50 minutes', NULL, NULL, 'yazildi', $2, false, NULL, now(), now()),
         ($1, 3, 'duraklat', now() - interval '40 minutes', 'ORN-DURUS', NULL, 'yazildi', $2, true, NULL, now(), now()),
         ($1, 4, 'devam', now() - interval '30 minutes', NULL, 'ORN-KULLANICI', 'kisi-bekliyor', NULL, false, NULL, now(), NULL),
         ($1, 5, 'durdur', now() - interval '20 minutes', NULL, NULL, 'hata', $2, false, 'duplicate key value violates unique constraint "orn_tablo_pkey"', now(), NULL),
         ($1, 6, 'bitir', now() - interval '10 minutes', NULL, NULL, 'bekliyor', $2, false, NULL, now(), NULL),
         ($1, 7, 'zaman-degisti', now() - interval '5 minutes', NULL, NULL, 'inceleme', $2, false, NULL, now(), NULL)`,
      [smartesId, kisi]);
    return smartesId;
  }
  test('UA-G4c: CORE\'a yazılmamış ya da duruşu eşlenmemiş SmartES hareketi Üretim satırıdır; yazılan ve eski hareket yok, sayı yok, yetki süzülür', async () => {
    const { id, isEmriId, makineId } = await tekAdimliEmir();
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM makine WHERE id = $1', [makineId]))!.kod;
    const kisi = kullanicilar.get('planlama_proje')!.id;
    const smartesId = await smartesHareketKur(isEmriId, kod, kisi);
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const smartesSatirlari = (c: UretimAkisiCevabi) => c.satirlar.filter((x) => x.id.startsWith(`sh${String(smartesId)}-`));
    const c = await akis('planlama_proje', `?ara=${encodeURIComponent(no)}`);
    const sm = smartesSatirlari(c);
    assert.deepEqual(sm.map((x) => [x.id, x.islem, x.sonuc, x.neden]), [
      [`sh${String(smartesId)}-7`, 'Zaman değişti', 'bekliyor', "SmartES'te zamanı değişti; CORE kaydı değişmedi"],
      [`sh${String(smartesId)}-6`, 'Bitirildi', 'bekliyor', null],
      [`sh${String(smartesId)}-5`, 'Durduruldu', 'reddedildi', 'CORE bu hareketi yazamadı; SmartES ekranından yeniden deneyin'],
      [`sh${String(smartesId)}-4`, 'Devam edildi', 'eslenemedi', 'SmartES kullanıcısı CORE kişisine eşlenmedi: ORN-KULLANICI'],
      [`sh${String(smartesId)}-3`, 'Duraklatıldı', 'eslenemedi', 'Duruş nedeni eşlenmedi: ORN-DURUS'],
    ], JSON.stringify(sm));
    // CORE komutunun ham iletisi (kısıt, tablo adı) akışa çıkmaz (Risk G4 madde 1).
    assert.ok(!JSON.stringify(c).includes('orn_tablo_pkey'), 'ham hata iletisi cevapta');
    // Emir, adım, makine giden kutusu ve SmartES makine kodundan; kişi yalnız eşlenen harekette; satır sayı taşımaz (Risk G4 b).
    const x = sm.find((y) => y.id.endsWith('-3'))!;
    assert.deepEqual([x.asama, x.kaynak, x.emir?.id, x.adim?.id, x.makine?.id, x.ureten?.id ?? null], ['uretim', 'smartes', id, isEmriId, makineId, kisi]);
    assert.equal(sm.find((y) => y.id.endsWith('-4'))!.ureten, null);
    // Giren/Çıkan adım düzeyidir (G5): adımın öteki Üretim satırlarıyla aynı değer, satırın kendi sayısı değil.
    assert.deepEqual(sm.map((y) => [y.saglam, y.hurda, y.sureDk]), sm.map(() => [null, null, null]));
    assert.equal(c.satirlar.reduce((t, y) => t + (y.saglam ?? 0) + (y.hurda ?? 0), 0), 0, 'emirde yazılmış sayım yok; SmartES satırı sayı eklemez');
    // Giden kutusunda karşılığı olmayan iş emri: emir ve adım boş, istasyon SmartES makine kodunun CORE makinesinden (öteki satırlarda
    // olmayan istasyon: adı da bu yoldan yüklenir).
    const yetimMakine = await makineKur();
    const yetimKod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM makine WHERE id = $1', [yetimMakine]))!.kod;
    const ist = (await o().sahip.tek<{ id: number; ad: string }>('SELECT i.id, i.ad FROM makine m JOIN istasyon i ON i.id = m.istasyon_id WHERE m.id = $1', [yetimMakine]))!;
    await o().sahip.sorgu("INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, ham, ilk_okuma, son_okuma) VALUES ($1, 'ORN-SM-YOK', $2, '{}', now(), now())",
      [smartesId + 10_000, yetimKod]);
    await o().sahip.sorgu("INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, kisi_id, olusma) VALUES ($1, 1, 'baslat', now() - interval '15 minutes', 'bekliyor', $2, now())",
      [smartesId + 10_000, kisi]);
    const yetim = (await akis('planlama_proje', `?ara=${encodeURIComponent(ist.ad)}`)).satirlar.find((y) => y.id === `sh${String(smartesId + 10_000)}-1`);
    assert.deepEqual([yetim?.emir, yetim?.adim, yetim?.makine?.id, yetim?.istasyon], [null, null, yetimMakine, { id: ist.id, ad: ist.ad }]);
    // SmartES sayfasını açamayan (cam) satırı da sayısını da görmez.
    const cam = await akis('cam', `?ara=${encodeURIComponent(no)}`);
    assert.deepEqual([smartesSatirlari(cam).length, cam.asamalar.uretim.sorunlu], [0, 0]);
  });
  // 4277 D4: doğrudan kipte yazılamayan sayım ve fire akışta Üretim satırıdır; yazılan, onay kipinde doğan ve sayaç düşüşü (onaya düşer) gelmez.
  test('UA-4277: yazılamayan SmartES sayımı ve firesi Üretim satırıdır; neden türüyle, ham ileti yok, sayı yok, yetki süzülür', async () => {
    const { id, isEmriId, makineId } = await tekAdimliEmir();
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM makine WHERE id = $1', [makineId]))!.kod;
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const smartesId = 950_000 + isEmriId;
    const smNo = `ORN-SO-${String(isEmriId)}`;
    await o().sahip.sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, '{}', now(), now())`, [smartesId, smNo, kod]);
    await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $2, 'gonderildi', now())", [isEmriId, smNo]);
    await o().sahip.sorgu(
      `INSERT INTO smartes_red (smartes_id, is_emri_no, makine_kodu, adet, neden_kodu, zaman, ham, ilk_okuma, son_okuma)
       VALUES ($1, $2, $3, 2, 'ORN-FIRE', now() - interval '3 minutes', '{}', now(), now())`, [smartesId, smNo, kod]);
    const kisi = kullanicilar.get('planlama_proje')!.id;
    await o().sahip.sorgu(
      `INSERT INTO smartes_adet_onayi (smartes_id, red_id, tur, adet, duzeltme, olusma, dogrudan, durum, bekleme, hata, smartes_kullanici, karar_veren_kisi_id, karar_zamani) VALUES
         ($1, NULL, 'saglam', 5, false, now() - interval '20 minutes', true, 'hata', NULL, $2, 'ORN-OP', NULL, NULL),
         ($1, NULL, 'saglam', 1, true, now() - interval '15 minutes', true, 'hata', NULL, 'duplicate key value violates unique constraint "orn_tablo_pkey"', 'ORN-OP', NULL, NULL),
         ($1, NULL, 'saglam', 2, true, now() - interval '10 minutes', true, 'bekliyor', 'kisi-eslenmedi', NULL, 'ORN-KULLANICI', NULL, NULL),
         ($1, NULL, 'saglam', -8, true, now() - interval '9 minutes', true, 'bekliyor', 'eksi-fark', NULL, 'ORN-OP', NULL, NULL),
         ($1, NULL, 'saglam', 3, true, now() - interval '8 minutes', false, 'bekliyor', NULL, NULL, 'ORN-OP', NULL, NULL),
         ($1, NULL, 'saglam', 4, true, now() - interval '7 minutes', true, 'yazildi', NULL, NULL, 'ORN-OP', $3, now()),
         (NULL, $1, 'hurda', 2, false, now(), true, 'bekliyor', 'fire-eslenmedi', NULL, NULL, NULL, NULL)`,
      [smartesId, ADIM_ACIK_DEGIL, kisi]);
    const c = await akis('planlama_proje', `?ara=${encodeURIComponent(no)}`);
    const so = c.satirlar.filter((x) => x.id.startsWith('so'));
    assert.deepEqual(so.map((x) => [x.islem, x.sonuc, x.neden]), [
      ['Hurda', 'eslenemedi', 'SmartES kaydı: yazılamadı · Fire adı eşlenmedi: ORN-FIRE · 2 adet'],
      ['Sayım', 'eslenemedi', 'SmartES kaydı: yazılamadı · SmartES kullanıcısı CORE kişisine eşlenmedi: ORN-KULLANICI · 2 adet'],
      ['Sayım', 'reddedildi', 'SmartES kaydı: yazılamadı · CORE kaydı reddetti · 1 adet'],
      ['Sayım', 'reddedildi', 'SmartES kaydı: yazılamadı · adım çalışmıyor · 5 adet'],
    ], JSON.stringify(so));
    // Fire satırının anı red kaydının zamanıdır (okunduğu an değil).
    const redAni = (await o().sahip.tek<{ an: string }>('SELECT to_json(zaman) #>> \'{}\' AS an FROM smartes_red WHERE smartes_id = $1', [smartesId]))!.an;
    assert.equal(Date.parse(so[0]!.zaman), Date.parse(redAni));
    assert.ok(!JSON.stringify(c).includes('orn_tablo_pkey'), 'ham hata iletisi cevapta');
    const x = so[3]!;
    assert.deepEqual([x.asama, x.kaynak, x.emir?.id, x.adim?.id, x.makine?.id, x.ureten, x.saglam, x.hurda], ['uretim', 'smartes', id, isEmriId, makineId, null, null, null]);
    // Fire satırında durum satırı yoktur: makine red kaydından.
    assert.deepEqual([so[0]!.emir?.id, so[0]!.adim?.id, so[0]!.makine?.id], [id, isEmriId, makineId]);
    // SmartES sayfasını açamayan (cam) satırı görmez.
    assert.equal((await akis('cam', `?ara=${encodeURIComponent(no)}`)).satirlar.filter((y) => y.id.startsWith('so')).length, 0);
  });
  test('UA-4676: yedek kişiyle yazılan SmartES sayımı ve hareketi SmartES kullanıcısını nedende söyler; eşli kişiyle yazılan söylemez; akışı okuyan herkes görür', async () => {
    const { id, isEmriId } = await tekAdimliEmir();
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const kisi = kullanicilar.get('planlama_proje')!.id;
    const smartesId = 970_000 + isEmriId;
    const an = (await o().sahip.tek<{ an: Date }>("SELECT now() - interval '20 minutes' AS an"))!.an.toISOString();
    await o().sahip.sorgu("INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, ham, ilk_okuma, son_okuma) VALUES ($1, 'ORN-SY', '{}', now(), now())", [smartesId]);
    await o().vt.tx((db) => smartesHareketi(db, kisi, id, isEmriId, { tur: 'baslat', an }, smartesId));
    await o().sahip.sorgu(
      `INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, kisi_id, olusma, yazilma, smartes_kullanici_adi, yedek_kisi, is_emri_id)
       VALUES ($1, 1, 'baslat', $2, 'yazildi', $3, now(), now(), 'ORN Usta', true, $4)`, [smartesId, an, kisi, isEmriId]);
    const onay = async (adet: number, ad: string | null, yedek: boolean) => {
      const oid = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, dogrudan, durum, karar_veren_kisi_id, karar_zamani, smartes_kullanici_adi, yedek_kisi)
         VALUES ($1, 'saglam', $2, false, now(), true, 'yazildi', $3, now(), $4, $5) RETURNING id::int AS id`, [smartesId, adet, kisi, ad, yedek]))!.id;
      await o().vt.tx((db) => smartesSayimi(db, kisi, id, { tur: 'saglam', adet }, { onayKimligi: oid, isEmriId }));
    };
    // İlk parça kararı bekleyen sayım akışa kararla gelir; not karar satırında da durur.
    await onay(2, 'ORN Usta', true);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, kisi, id, 'onay', isEmriId));
    await onay(3, null, true);
    await onay(1, 'ORN Eşli', false);
    const satirlar = (c: UretimAkisiCevabi) => c.satirlar.filter((x) => /^[ks]\d/.test(x.id)).map((x) => [x.islem, x.saglam, x.neden]);
    const beklenen = [
      ['Sağlam sayım', 1, null], ['Sağlam sayım', 3, 'SmartES kullanıcısı yok'], ['Kalite onayı', 2, 'SmartES kullanıcısı: ORN Usta (kişi bulunamadı)'],
      ['Başlatıldı', null, 'SmartES kullanıcısı: ORN Usta (kişi bulunamadı)'],
    ];
    assert.deepEqual(satirlar(await akis('planlama_proje', `?ara=${encodeURIComponent(no)}`)), beklenen);
    // SmartES sayfasını açamayan (cam) da görür: üreten yedek kişi göründüğü için kimin saydığı söylenir.
    assert.deepEqual(satirlar(await akis('cam', `?ara=${encodeURIComponent(no)}`)), beklenen);
  });
  test('UA-4277b: iki iş emrine gönderilmiş SmartES no\'sunda emir ve adım boş; adımsız satırda istasyon makineden', async () => {
    const bir = await tekAdimliEmir();
    const iki = await tekAdimliEmir();
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM makine WHERE id = $1', [bir.makineId]))!.kod;
    const ist = (await o().sahip.tek<{ id: number; ad: string }>('SELECT i.id, i.ad FROM makine m JOIN istasyon i ON i.id = m.istasyon_id WHERE m.id = $1', [bir.makineId]))!;
    const smartesId = 960_000 + bir.isEmriId;
    const smNo = `ORN-SO2-${String(bir.isEmriId)}`;
    await o().sahip.sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, '{}', now(), now())`, [smartesId, smNo, kod]);
    await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $3, 'gonderildi', now()), ($2, $3, 'gonderildi', now())",
      [bir.isEmriId, iki.isEmriId, smNo]);
    const oid = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, dogrudan, durum, hata, smartes_kullanici)
       VALUES ($1, 'saglam', 6, false, now(), true, 'hata', $2, 'ORN-OP') RETURNING id::int AS id`, [smartesId, ADIM_ACIK_DEGIL]))!.id;
    const satir = (await akis('planlama_proje')).satirlar.find((x) => x.id === `so${String(oid)}`);
    assert.ok(satir, 'satır akışta');
    assert.deepEqual([satir.emir, satir.adim, satir.makine?.id, satir.istasyon], [null, null, bir.makineId, { id: ist.id, ad: ist.ad }]);
  });
  test('UA-G4e: terminal yansıması okuyucusu kablolanmamışsa yetkili kişiye eksik akış değil hata', async () => {
    const yonetici = (await kullaniciYukle(o().vt, yoneticiId))!;
    uretimAkisiYansimaOkuyucusuKaydet(null);
    try {
      await assert.rejects(o().vt.tx((db) => uretimAkisi(db, uretimAkisiSorgusu.parse({}), yonetici)), /kablolanmadı/);
      // Yetkisi olmayan kişide okuyucu hiç çağrılmaz.
      const cam = (await kullaniciYukle(o().vt, kullanicilar.get('cam')!.id))!;
      await o().vt.tx((db) => uretimAkisi(db, uretimAkisiSorgusu.parse({}), cam));
    } finally {
      uretimAkisiYansimaOkuyucusuKaydet(uretimAkisiYansimalari);
    }
  });
  test('UA-G4d: yalnız SmartES kaynağı partiyi aşınca da akış kesilmez (küçük parti = büyük parti)', async () => {
    const { isEmriId, makineId } = await tekAdimliEmir();
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM makine WHERE id = $1', [makineId]))!.kod;
    const bas = (await o().sahip.tek<{ bas: string }>("SELECT to_json(now() - interval '24 hours') #>> '{}' AS bas"))!.bas;
    const kisi = kullanicilar.get('planlama_proje')!.id;
    await assert.rejects(o().vt.tx(async (db) => {
      const cok = 1_000_000;
      const yonetici = (await kullaniciYukle(db, yoneticiId))!;
      const sinir = Math.max(
        (await uretimAkisiKayitlari(db, pen(bas, cok))).length, (await stokAkisKayitlari(db, pen(bas, cok))).length,
        (await uretimAkisiAsamaKayitlari(db, pen(bas, cok))).length, (await uretimAkisiKaliteKayitlari(db, pen(bas, cok))).length,
        (await uretimAkisiYansimalari(db, yonetici, pen(bas, cok))).length) + 1;
      const hareket = (await uretimAkisiHareketleri(db, pen(bas, cok))).length;
      const smartesId = 800_000 + isEmriId;
      await db.sorgu("INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, ham, ilk_okuma, son_okuma) VALUES ($1, 'ORN-SM-K', $2, '{}', now(), now())", [smartesId, kod]);
      await db.sorgu(
        `INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, kisi_id, olusma) SELECT $1, g, 'baslat', now(), 'bekliyor', $2, now() FROM generate_series(1, $3) g`,
        [smartesId, kisi, Math.max(1, sinir - hareket)]);
      const k = (a?: AkisOkumaAyari) => uretimAkisi(db, uretimAkisiSorgusu.parse({}), yonetici, a);
      const c = await k(parti(sinir - 1));
      assert.deepEqual(ozet(c), ozet(await k()), 'öteki kaynaklar sınırın altında; SmartES kaynağı partiyi aşar');
      assert.equal(c.toplamSinirli, undefined);
      throw new Error('geri al');
    }), /geri al/);
  });
  // 4248 G4c: paket gerçek uçla yazılır (Hazırlık'ın yayını gibi); Gönderim satırı yalnız yayın durumu değişen yazımdan.
  test('UA-G4f: paket yayını ve geri çekilmesi Gönderim satırıdır; yeniden kayıt, çakışma ve taslak kaydı satır olmaz; paketi okuyamayan görmez', async () => {
    const { id, isEmriId } = await tekAdimliEmir();
    const kimlik = `tmi-ie-${String(isEmriId)}`;
    const paket = async () => {
      const b = await istek<{ belgeler: { kimlik: string; surum: number; govde: Record<string, unknown> }[] }>('yonetici', 'GET', '/arkon/belgeler/pkgs');
      const x = b.govde.belgeler.find((y) => y.kimlik === kimlik);
      assert.ok(x, 'iş emrinin taslak paketi');
      return x;
    };
    const yaz = async (taban: number | null, status: string) => {
      const c = await istek<{ sonuc: string; surum?: number }>('yonetici', 'POST', `/arkon/belgeler/pkgs/${kimlik}/yaz`,
        { taban, govde: { ...(await paket()).govde, status, steps: [{ id: 's1' }] }, kaynak: 'ug4f' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    const ilk = await yaz(null, 'draft');
    assert.equal(ilk.sonuc, 'yazildi');
    const yayin = await yaz(ilk.surum!, 'published');
    const yeniden = await yaz(yayin.surum!, 'published');
    // Eski sürüme dayanan yazım çakışma döner, belge değişmez: durum farkı olsa da satır yok.
    assert.equal((await yaz(ilk.surum!, 'draft')).sonuc, 'cakisma');
    await yaz(yeniden.surum!, 'draft');
    // İstek gövdesine konan sahte ek denetime girmez (gövde şeması bilinmeyen anahtarı atar): durumu değiştirmeyen yazım satır vermez.
    const sahte = await istek<{ sonuc: string }>('yonetici', 'POST', `/arkon/belgeler/pkgs/${kimlik}/yaz`,
      { taban: (await paket()).surum, govde: (await paket()).govde, kaynak: 'ug4f', _ek: [{ olay: 'paket-yayini', yayinda: true, isEmriId }] });
    assert.deepEqual([sahte.durum, sahte.govde.sonuc], [200, 'yazildi'], JSON.stringify(sahte.govde));
    // Okuma süzgeci: başka yol, GET, başka olay, metin isEmriId ve metin yayinda satırı satır vermez.
    const ek = (x: Record<string, unknown>) => JSON.stringify({ _ek: [{ olay: 'paket-yayini', yayinda: true, isEmriId, ...x }] });
    for (const [yol, yontem, govde] of [
      ['/arkon/belgeler/:depo/:kimlik/sil', 'POST', ek({})], ['/arkon/belgeler/:depo/:kimlik/yaz', 'GET', ek({})],
      ['/arkon/belgeler/:depo/:kimlik/yaz', 'POST', ek({ olay: 'orn-olay' })], ['/arkon/belgeler/:depo/:kimlik/yaz', 'POST', ek({ isEmriId: String(isEmriId) })],
      ['/arkon/belgeler/:depo/:kimlik/yaz', 'POST', ek({ yayinda: 'true' })],
    ] as const) {
      await o().sahip.sorgu("INSERT INTO denetim_kaydi (zaman, kisi_id, yontem, yol, parametre, govde) VALUES (now() - interval '10 minutes', $1, $2, $3, '{}', $4::jsonb)",
        [yoneticiId, yontem, yol, govde]);
    }
    // Pencereden (24 saat) eski yayın satır olmaz.
    await o().sahip.sorgu(
      `INSERT INTO denetim_kaydi (zaman, kisi_id, yontem, yol, parametre, govde) VALUES (now() - interval '26 hours', $1, 'POST', '/arkon/belgeler/:depo/:kimlik/yaz', '{}',
         jsonb_build_object('_ek', jsonb_build_array(jsonb_build_object('olay', 'paket-yayini', 'yayinda', true, 'isEmriId', $2::int))))`, [yoneticiId, isEmriId]);
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const gonderim = (c: UretimAkisiCevabi) => c.satirlar.filter((x) => x.asama === 'gonderim' && x.emir?.id === id);
    const c = await akis('yonetici', `?ara=${encodeURIComponent(no)}`);
    assert.deepEqual(gonderim(c).map((x) => [x.islem, x.sonuc, x.adim?.id, x.ureten?.id, x.saglam, x.kaynak]), [
      ['Paket geri çekildi', 'yazildi', isEmriId, yoneticiId, null, null],
      ['Terminale gönderildi', 'yazildi', isEmriId, yoneticiId, null, null],
    ], JSON.stringify(gonderim(c)));
    assert.ok(gonderim(c)[0]!.istasyon !== null, 'istasyon iş emrinden');
    // Ek yalnız ilkel alanlar taşır; paket gövdesi akışa çıkmaz.
    const ekler = await o().sahip.sorgu<{ ek: unknown }>(
      "SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = '/arkon/belgeler/:depo/:kimlik/yaz' AND parametre->>'kimlik' = $1 AND zaman > now() - interval '1 hour' ORDER BY id", [kimlik]);
    // 4471 D1b: yayın yazımı sunucuda gönderme kurallarından geçer; resmi olmayan paket 'gec' kipinde ikinci ek satırı (gonderme-eksigi) bırakır.
    assert.deepEqual(ekler.map((e) => e.ek), [null, [{ olay: 'paket-yayini', yayinda: true, isEmriId }, { olay: 'gonderme-eksigi', kip: 'gec', maddeler: 'gonderme-resim', paket: kimlik, surum: 0 }], null, null, [{ olay: 'paket-yayini', yayinda: false, isEmriId }], null]);
    assert.ok(!JSON.stringify(gonderim(c)).includes('steps'), 'paket gövdesi cevapta');
    // Paket belgesini okuyamayan (Arkon, terminal ve kuyruk sayfası yok) satırı da sayısını da görmez.
    await islemliKisi('ug4fizle', ['sayfa.uretim-emirleri']);
    const dar = await akis('ug4fizle', `?ara=${encodeURIComponent(no)}`);
    assert.deepEqual([gonderim(dar).length, dar.asamalar.gonderim.toplam], [0, 0]);
    assert.equal(gonderim(await akis('cam', `?ara=${encodeURIComponent(no)}`)).length, 2, 'terminal sayfasını gören cam görür');
  });
  test('UA-G4g: yalnız Gönderim kaynağı partiyi aşınca da akış kesilmez (küçük parti = büyük parti)', async () => {
    const { isEmriId } = await tekAdimliEmir();
    const bas = (await o().sahip.tek<{ bas: string }>("SELECT to_json(now() - interval '24 hours') #>> '{}' AS bas"))!.bas;
    await assert.rejects(o().vt.tx(async (db) => {
      const cok = 1_000_000;
      const yon = (await kullaniciYukle(db, yoneticiId))!;
      const sinir = Math.max(
        (await uretimAkisiKayitlari(db, pen(bas, cok))).length, (await stokAkisKayitlari(db, pen(bas, cok))).length,
        (await uretimAkisiAsamaKayitlari(db, pen(bas, cok))).length, (await uretimAkisiKaliteKayitlari(db, pen(bas, cok))).length,
        (await uretimAkisiYansimalari(db, yon, pen(bas, cok))).length, (await uretimAkisiHareketleri(db, pen(bas, cok))).length) + 1;
      const yayin = (await uretimAkisiPaketYayinlari(db, pen(bas, cok))).length;
      // İki ekli yazım da kurulur: imleç denetim satırı + ek sırasıyla tekildir.
      await db.sorgu(
        `INSERT INTO denetim_kaydi (kisi_id, yontem, yol, parametre, govde) SELECT $1, 'POST', '/arkon/belgeler/:depo/:kimlik/yaz', '{}',
           jsonb_build_object('_ek', jsonb_build_array(jsonb_build_object('olay', 'paket-yayini', 'yayinda', true, 'isEmriId', $2::int),
             jsonb_build_object('olay', 'paket-yayini', 'yayinda', false, 'isEmriId', $2::int))) FROM generate_series(1, $3)`,
        [yoneticiId, isEmriId, Math.max(1, Math.ceil((sinir - yayin) / 2))]);
      const k = (a?: AkisOkumaAyari) => uretimAkisi(db, uretimAkisiSorgusu.parse({}), yon, a);
      const c = await k(parti(sinir - 1));
      assert.deepEqual(ozet(c), ozet(await k()), 'öteki kaynaklar partinin altında; Gönderim kaynağı partiyi aşar');
      assert.ok(c.asamalar.gonderim.toplam >= sinir, 'iki ekli yazımın iki satırı da sayılır');
      assert.equal(c.toplamSinirli, undefined);
      throw new Error('geri al');
    }), /geri al/);
  });
  // Test G4c-4: aynı anda birden çok yazım (biri iki ekli): kol sırası kimlik metniyle, imleç zinciri tek okumayla aynı; satır kimlikleri tekil.
  test('UA-G4h: Gönderim kolunda aynı andaki yazımlar parti sınırında ne tekrar eder ne atlanır; iki ekin satır kimliği ayrı', async () => {
    const { id, isEmriId } = await tekAdimliEmir();
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    await assert.rejects(o().vt.tx(async (db) => {
      const ek = (yayinda: string) => `jsonb_build_object('olay', 'paket-yayini', 'yayinda', ${yayinda}, 'isEmriId', $2::int)`;
      await db.sorgu(
        `INSERT INTO denetim_kaydi (zaman, kisi_id, yontem, yol, parametre, govde)
         SELECT '2001-01-07T10:00:00Z', $1, 'POST', '/arkon/belgeler/:depo/:kimlik/yaz', '{}',
                CASE WHEN g = 3 THEN jsonb_build_object('_ek', jsonb_build_array(${ek('true')}, ${ek('false')}))
                     ELSE jsonb_build_object('_ek', jsonb_build_array(${ek('g % 2 = 0')})) END
           FROM generate_series(1, 5) g`,
        [yoneticiId, isEmriId]);
      const gun = (await db.tek<{ bas: string; bit: string }>(
        "SELECT to_json('2001-01-07T00:00:00Z'::timestamptz) #>> '{}' AS bas, to_json('2001-01-08T00:00:00Z'::timestamptz) #>> '{}' AS bit"))!;
      const zincir: string[] = [];
      let imlec: { an: string; id: string } | null = null;
      for (;;) {
        const p = await uretimAkisiPaketYayinlari(db, { ...gun, imlec, sinir: 2 });
        zincir.push(...p.map((x) => x.imlecId));
        if (p.length < 2) break;
        imlec = { an: p.at(-1)!.imlecAni, id: p.at(-1)!.imlecId };
      }
      const butun = (await uretimAkisiPaketYayinlari(db, { ...gun, imlec: null, sinir: 100 })).map((x) => x.imlecId);
      assert.equal(butun.length, 6, 'beş yazım, biri iki ekli');
      assert.deepEqual(butun, [...butun].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)), 'aynı anda kimlik metni bayt sırasıyla azalan');
      assert.deepEqual(zincir, butun, 'ikişerli imleç zinciri tek okumayla aynı');
      const yon = (await kullaniciYukle(db, yoneticiId))!;
      const sorgu = (ek: Record<string, string>) => uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-07', bit: '2001-01-07', ara: no, asama: 'gonderim', ...ek });
      const sayfalar = [];
      for (const n of [1, 2, 3]) sayfalar.push(await uretimAkisi(db, sorgu({ sayfa: String(n), sayfaBoyu: '2' }), yon, parti(2)));
      const idler = sayfalar.flatMap((c) => c.satirlar.map((x) => x.id));
      assert.equal(new Set(idler).size, 6, `satır kimlikleri tekil: ${idler.join(',')}`);
      assert.deepEqual(idler, (await uretimAkisi(db, sorgu({}), yon)).satirlar.map((x) => x.id), 'küçük parti ve sayfalar büyük partiyle aynı sırada');
      throw new Error('geri al');
    }), /geri al/);
  });
  test('UA-G3b: yalnız Kalite Merkezi kaynağı partiyi aşınca da akış kesilmez (küçük parti = büyük parti)', async () => {
    const { id, isEmriId } = await tekAdimliEmir();
    const bas = (await o().sahip.tek<{ bas: string }>("SELECT to_json(now() - interval '24 hours') #>> '{}' AS bas"))!.bas;
    const kisi = kullanicilar.get('planlama_proje')!.id;
    await assert.rejects(o().vt.tx(async (db) => {
      const cok = 1_000_000;
      const sinir = Math.max(
        (await uretimAkisiKayitlari(db, pen(bas, cok))).length, (await stokAkisKayitlari(db, pen(bas, cok))).length,
        (await uretimAkisiAsamaKayitlari(db, pen(bas, cok))).length) + 1;
      const kalite = (await uretimAkisiKaliteKayitlari(db, pen(bas, cok))).length;
      await db.sorgu(
        `INSERT INTO kalite_merkezi_ilk_parca_karari (uretim_emri_id, is_emri_id, karar, adet, kisi_id, zaman)
         SELECT $1, $2, 'onay', 1, $3, now() FROM generate_series(1, $4)`, [id, isEmriId, kisi, Math.max(0, sinir - kalite)]);
      const yon = (await kullaniciYukle(db, yoneticiId))!;
      const k = (a?: AkisOkumaAyari) => uretimAkisi(db, uretimAkisiSorgusu.parse({}), yon, a);
      const c = await k(parti(sinir - 1));
      assert.deepEqual(ozet(c), ozet(await k()), 'öteki kaynaklar sınırın altında; Kalite Merkezi kaynağı partiyi aşar');
      assert.equal(c.toplamSinirli, undefined);
      throw new Error('geri al');
    }), /geri al/);
  });

  // 4248 G6: 4213 kural geçişi izi (Sorarak geç, Direkt geç, alışma kipi) "Engel aşıldı" Üretim satırıdır.
  const gecisEkle = (g: { emirId: number; isEmriId: number | null; kural: string; kip: string; eylem: string; gerekce: string | null; ayrinti: string; makine: number | null; an: string }) =>
    o().sahip.tek<{ id: number }>(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, is_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti, makine_idleri, zaman)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $9::int IS NULL THEN '{}'::int[] ELSE ARRAY[$9::int] END, $10::timestamptz) RETURNING id`,
      [g.emirId, g.isEmriId, kullanicilar.get('operator')!.id, g.kural, g.kip, g.eylem, g.gerekce, g.ayrinti, g.makine, g.an]);

  test('UA-G6: aşılan engel Üretim satırıdır: kural, kip, gerekçe ve engel metni Neden\'de; adımsız geçişte adım boş; sayı yok, sorunlu değil', async () => {
    const { id, isEmriId, makineId } = await tekAdimliEmir();
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const istasyonId = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.id;
    // Anlar veritabanının saatinden: varsayılan 24 saatlik pencerede, birbirinden ayrı.
    const an = async (dk: number) => (await o().sahip.tek<{ an: string }>("SELECT to_json(now() - make_interval(mins => $1)) #>> '{}' AS an", [dk]))!.an;
    await gecisEkle({ emirId: id, isEmriId, kural: 'makine-ayrimi', kip: 'sor', eylem: 'baslat', gerekce: 'ORN tezgah bos kaldi', ayrinti: 'ORN makine baska ise ayrilmis', makine: makineId, an: await an(3) });
    await gecisEkle({ emirId: id, isEmriId, kural: 'atama-disi', kip: 'gec', eylem: 'devral', gerekce: null, ayrinti: 'ORN is baska istasyona atanmis', makine: null, an: await an(2) });
    await gecisEkle({ emirId: id, isEmriId: null, kural: 'kapsam-disi', kip: 'alisma', eylem: 'katil', gerekce: null, ayrinti: 'ORN kapsam disi istasyon', makine: null, an: await an(1) });
    const c = await akis('yonetici', `?ara=${encodeURIComponent(no)}`);
    const kg = c.satirlar.filter((s) => s.id.startsWith('kg'));
    assert.deepEqual(kg.map((s) => [s.islem, s.sonuc, s.asama, s.kaynak, s.emir?.id, s.ureten?.id]), [
      ['Katılma', 'engel_asildi', 'uretim', 'terminal', id, kullanicilar.get('operator')!.id],
      ['Devralma', 'engel_asildi', 'uretim', 'terminal', id, kullanicilar.get('operator')!.id],
      ['Başlatma', 'engel_asildi', 'uretim', 'terminal', id, kullanicilar.get('operator')!.id],
    ]);
    const [alisma, gec, sor] = kg;
    assert.equal(sor?.neden, 'Makine başka işe ayrılmış · Gerekçeyle geçti · Gerekçe: ORN tezgah bos kaldi · ORN makine baska ise ayrilmis');
    assert.deepEqual([sor?.adim?.id, sor?.istasyon?.id, sor?.makine?.id, sor?.parca?.ad], [isEmriId, istasyonId, makineId, 'Deneme mamul']);
    assert.equal(gec?.neden, 'İş başka yere atanmış · Uyarıyla geçti · ORN is baska istasyona atanmis');
    assert.deepEqual([gec?.adim?.id, gec?.makine], [isEmriId, null]);
    assert.equal(alisma?.neden, 'İstasyon kapsamı dışında · Alışma kipi · ORN kapsam disi istasyon');
    assert.deepEqual([alisma?.adim, alisma?.istasyon, alisma?.makine], [null, null, null], 'adımsız geçiş');
    for (const x of kg) assert.deepEqual([x.saglam, x.hurda, x.baslangic, x.bitis, x.sureDk, x.sahip], [null, null, null, null, null, null]);
    assert.ok(c.asamalar.uretim.toplam >= 3);
    const sorunlu = await akis('yonetici', `?ara=${encodeURIComponent(no)}&sorunlu=1`);
    assert.equal(sorunlu.satirlar.filter((s) => s.id.startsWith('kg')).length, 0, 'aşılan engel sorunlu değil');
    assert.equal((await istek('operator', 'GET', `/akis/uretim-akisi?ara=${encodeURIComponent(no)}`)).durum, 403);
  });

  test('UA-G6b: geçiş, geçtiği başlatmayla aynı anda: başlatma üstte, engel hemen altında; küçük partide de', async () => {
    const { id, isEmriId } = await tekAdimliEmir();
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    const k = (await o().sahip.tek<{ id: number; an: string }>(
      "SELECT id, to_json(zaman) #>> '{}' AS an FROM uretim_kaydi WHERE emir_id = $1 AND olay = 'baslat'", [id]))!;
    const g = (await gecisEkle({ emirId: id, isEmriId, kural: 'cnc-kurulumu', kip: 'gec', eylem: 'baslat', gerekce: null, ayrinti: 'ORN kurulum eksik', makine: null, an: k.an }))!;
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const yon = await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);
    for (const a of [AKIS_OKUMA_AYARI, parti(1)]) {
      const c = await o().vt.tx((db) => uretimAkisi(db, uretimAkisiSorgusu.parse({ ara: no }), yon, a));
      const ids = c.satirlar.map((x) => x.id);
      assert.equal(ids[ids.indexOf(`k${String(k.id)}`) + 1], `kg${String(g.id)}`, `parti ${String(a.parti)}: ${ids.join(', ')}`);
    }
  });

  test('UA-G6c: yalnız kural geçişi kaynağı partiyi aşınca da akış kesilmez (küçük parti = büyük parti)', async () => {
    const { id, isEmriId } = await tekAdimliEmir();
    const bas = (await o().sahip.tek<{ bas: string }>("SELECT to_json(now() - interval '24 hours') #>> '{}' AS bas"))!.bas;
    await assert.rejects(o().vt.tx(async (db) => {
      const cok = 1_000_000;
      const sinir = Math.max((await uretimAkisiKayitlari(db, pen(bas, cok))).length, (await stokAkisKayitlari(db, pen(bas, cok))).length,
        (await uretimAkisiAsamaKayitlari(db, pen(bas, cok))).length) + 1;
      const var_ = (await uretimAkisiKuralGecisleri(db, pen(bas, cok))).length;
      await db.sorgu(
        `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, is_emri_id, kisi_id, kural, kip, eylem, ayrinti)
         SELECT $1, $2, $3, 'atama-disi', 'gec', 'baslat', 'ORN ' || n FROM generate_series(1, $4) n`,
        [id, isEmriId, kullanicilar.get('operator')!.id, Math.max(0, sinir - var_)]);
      const yon = (await kullaniciYukle(db, yoneticiId))!;
      const k = (a?: AkisOkumaAyari) => uretimAkisi(db, uretimAkisiSorgusu.parse({}), yon, a);
      const c = await k(parti(sinir - 1));
      assert.deepEqual(ozet(c), ozet(await k()), 'üretim, stok ve aşama sınırın altında; geçiş kaynağı partiyi aşar');
      assert.equal(c.toplamSinirli, undefined);
      throw new Error('geri al');
    }), /geri al/);
  });

  // 4276-2: aralık Tümü ve özel aralık; parti parti okuma (imleç), sayım sınırı ve okuma bütçesi. Satırlar 2001 yılındadır: öteki
  // testlerin pencerelerine girmez. Gün sınırları uygulamanın oturumuyla (tesis günü) hesaplanır.
  describe('4276-2 aralık ve parti', () => {
    let emirNo = '';
    let gun: { bas: string; bit: string; once: string };
    before(async () => {
      const { id } = await tekAdimliEmir();
      emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
      gun = (await o().vt.tx((db) => db.tek<{ bas: string; bit: string; once: string }>(
        `SELECT to_json('2001-01-01'::date::timestamptz) #>> '{}' AS bas, to_json('2001-01-02'::date::timestamptz) #>> '{}' AS bit,
                to_json('2001-01-01'::date::timestamptz - interval '1 microsecond') #>> '{}' AS once`)))!;
      const ekle = (zaman: string, neden: string) => o().sahip.sorgu(
        `INSERT INTO uretim_emirleri_ret_kaydi (zaman, kisi_id, modul, yontem, yol, kod, neden, kaynak, emir_id)
         VALUES ($1::timestamptz, $2, 'uretim-emirleri', 'POST', '/x', 'CAKISMA', $3, 'elle', $4)`, [zaman, yoneticiId, neden, id]);
      // Aynı mikro saniyede beş satır (imleç parti sınırında kimlikle ayırır), günün ilk anı, son anı; dışarıda kalan iki satır.
      for (const n of [1, 2, 3, 4, 5]) await ekle('2001-01-01T09:00:00.123456Z', `ORN ayni ${String(n)}`);
      await ekle(gun.bas, 'ORN gun basi');
      await o().sahip.sorgu(`INSERT INTO uretim_emirleri_ret_kaydi (zaman, kisi_id, modul, yontem, yol, kod, neden, kaynak, emir_id)
         VALUES ($1::timestamptz - interval '1 microsecond', $2, 'uretim-emirleri', 'POST', '/x', 'CAKISMA', 'ORN gun sonu', 'elle', $3)`, [gun.bit, yoneticiId, id]);
      await ekle(gun.once, 'ORN onceki gun');
      await ekle(gun.bit, 'ORN sonraki gun');
    });
    const ara = () => `ara=${encodeURIComponent(emirNo)}`;
    const nedenler = (c: UretimAkisiCevabi) => c.satirlar.map((x) => x.neden);

    test('4276-2a: özel aralık tesis gününün ilk anından son anına; önceki ve sonraki gün dışarıda; Tümü hepsini, 30 gün hiçbirini verir', async () => {
      const ozel = await akis('yonetici', `?${ara()}&aralik=ozel&bas=2001-01-01&bit=2001-01-01`);
      assert.equal(ozel.toplam, 7);
      assert.equal(nedenler(ozel)[0], 'ORN gun sonu');
      assert.equal(nedenler(ozel).at(-1), 'ORN gun basi');
      assert.ok(!nedenler(ozel).some((n) => n === 'ORN onceki gun' || n === 'ORN sonraki gun'));
      assert.equal((await akis('yonetici', `?${ara()}&aralik=ozel&bas=2000-12-31&bit=2001-01-02`)).toplam, 9);
      const tum = await akis('yonetici', `?${ara()}&aralik=tumu`);
      assert.ok(tum.toplam !== null && tum.toplam >= 9, 'Tümü 2001 satırlarını da verir');
      assert.equal((await akis('yonetici', `?${ara()}&aralik=30g`)).satirlar.filter((x) => x.neden?.startsWith('ORN ') === true).length, 0);
    });

    test('4276-2b: aralık şeması: özel aralık iki tarih ister, bitiş başlangıçtan önce olamaz, öteki aralık tarih almaz', async () => {
      for (const q of ['aralik=ozel', 'aralik=ozel&bas=2001-01-01', 'aralik=ozel&bas=2001-01-02&bit=2001-01-01', 'aralik=24s&bas=2001-01-01',
        'aralik=tumu&bit=2001-01-01', 'aralik=ozel&bas=2001-02-30&bit=2001-03-01']) {
        assert.equal((await istek('yonetici', 'GET', `/akis/uretim-akisi?${q}`)).durum, 400, q);
      }
    });

    test('4276-2c: aynı anda beş satır parti sınırında ne tekrar eder ne atlanır; sayfa 1+2+3+4 tam liste; kaynak kolunda imleç', async () => {
      const yon = await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);
      const sorgu = (sayfa: number) => uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-01', bit: '2001-01-01', ara: emirNo, sayfa: String(sayfa), sayfaBoyu: '2' });
      const sayfalar = [];
      for (const n of [1, 2, 3, 4]) sayfalar.push(await o().vt.tx((db) => uretimAkisi(db, sorgu(n), yon, parti(2))));
      const idler = sayfalar.flatMap((c) => c.satirlar.map((x) => x.id));
      assert.equal(idler.length, 7);
      assert.equal(new Set(idler).size, 7, 'tekrar yok');
      const tek = await o().vt.tx((db) => uretimAkisi(db, uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-01', bit: '2001-01-01', ara: emirNo }), yon));
      assert.deepEqual(idler, tek.satirlar.map((x) => x.id), 'küçük parti ve sayfalar büyük partiyle aynı sırada');
      // Kaynak kolu: imleçle zincirlenen ikişerli okuma tek okumayla aynıdır.
      const pencere = { bas: gun.bas, bit: gun.bit };
      const zincir: string[] = [];
      let imlec: { an: string; id: string } | null = null;
      for (;;) {
        const p = await o().vt.tx((db) => uretimAkisiKayitlari(db, { ...pencere, imlec, sinir: 2 }));
        zincir.push(...p.map((x) => x.id));
        if (p.length < 2) break;
        imlec = { an: p.at(-1)!.imlecAni, id: p.at(-1)!.imlecId };
      }
      const butun = (await o().vt.tx((db) => uretimAkisiKayitlari(db, { ...pencere, imlec: null, sinir: 100 }))).map((x) => x.id);
      assert.deepEqual(zincir, butun);
      assert.ok(butun.length >= 7);
    });

    test('4276-2d: taşan sayfa son sayfaya çekilir; sayım sınırını aşan liste sınırda kesilir ve toplamSinirli der', async () => {
      const yon = await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);
      const q = (ek: Record<string, string>) => uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-01', bit: '2001-01-01', ara: emirNo, sayfaBoyu: '2', ...ek });
      const tasan = await o().vt.tx((db) => uretimAkisi(db, q({ sayfa: '99' }), yon));
      assert.deepEqual([tasan.sayfa, tasan.satirlar.length, tasan.toplam], [4, 1, 7]);
      const sinirli = await o().vt.tx((db) => uretimAkisi(db, q({ sayfa: '1' }), yon, { ...AKIS_OKUMA_AYARI, sayimSiniri: 5 }));
      assert.deepEqual([sinirli.toplam, sinirli.toplamSinirli, sinirli.satirlar.length], [5, true, 2]);
      const ucuncu = await o().vt.tx((db) => uretimAkisi(db, q({ sayfa: '3' }), yon, { ...AKIS_OKUMA_AYARI, sayimSiniri: 5 }));
      assert.deepEqual([ucuncu.sayfa, ucuncu.satirlar.length], [3, 1], 'sınırdaki son sayfa sınıra kadar');
      const tam = await o().vt.tx((db) => uretimAkisi(db, q({ sayfa: '1' }), yon, { ...AKIS_OKUMA_AYARI, sayimSiniri: 7 }));
      assert.deepEqual([tam.toplam, tam.toplamSinirli], [7, undefined], 'tam sınırda kesilmiş sayılmaz');
    });

    test('5658: sütun sırası bütün eşleşenlere uygulanır, sonra sayfalanır; CSV aynı sırada; taşan sayfa son sayfadır; tanınmayan sütun 400', async () => {
      const q = `aralik=ozel&bas=2001-01-01&bit=2001-01-01&s_emir=${encodeURIComponent(emirNo)}`;
      const yeni = await akis('yonetici', `?${q}`);
      const eski = yeni.satirlar.map((x) => x.id).reverse();
      const sayfa = async (n: number) => (await akis('yonetici', `?${q}&sirala=zaman&yon=artan&sayfaBoyu=3&sayfa=${String(n)}`)).satirlar.map((x) => x.zaman);
      const anlar = yeni.satirlar.map((x) => x.zaman).reverse();
      assert.deepEqual([await sayfa(1), await sayfa(2), await sayfa(3)], [anlar.slice(0, 3), anlar.slice(3, 6), anlar.slice(6)]);
      const tasan = await akis('yonetici', `?${q}&sirala=zaman&yon=artan&sayfaBoyu=3&sayfa=9`);
      assert.deepEqual([tasan.sayfa, tasan.toplam, tasan.satirlar.map((x) => x.zaman)], [3, 7, anlar.slice(6)]);
      const c = await istek<{ satirlar: UretimAkisiCevabi['satirlar'] }>('yonetici', 'GET', `/akis/uretim-akisi/csv?${q}&sirala=zaman&yon=artan`);
      assert.deepEqual(c.govde.satirlar.map((x) => x.zaman), anlar);
      assert.equal(new Set(c.govde.satirlar.map((x) => x.id)).size, eski.length);
      const yon = await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);
      const sinirli = await o().vt.tx((db) => uretimAkisi(db, uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-01', bit: '2001-01-01', ara: emirNo, sirala: 'zaman', sayfaBoyu: '50' }), yon, { ...AKIS_OKUMA_AYARI, sayimSiniri: 5 }));
      assert.deepEqual([sinirli.toplam, sinirli.toplamSinirli, sinirli.satirlar.length], [5, true, 5], 'sınırda okunan en yeni kayıtlar sıralanır');
      assert.equal((await istek('yonetici', 'GET', `/akis/uretim-akisi?${q}&sirala=nereye`)).durum, 400);
    });

    test('4276-2e (Risk k8): kaynak başına okuma bütçesi ve süre bütçesi aşılınca okunan kadarı döner, toplamSinirli der', async () => {
      const yon = await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);
      const q = uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-01', bit: '2001-01-01', ara: emirNo });
      const butce = await o().vt.tx((db) => uretimAkisi(db, q, yon, { ...AKIS_OKUMA_AYARI, parti: 2, kaynakButcesi: 4 }));
      assert.equal(butce.toplamSinirli, true);
      assert.ok(butce.toplam !== null && butce.toplam >= 1 && butce.toplam < 7, String(butce.toplam));
      const sure = await o().vt.tx((db) => uretimAkisi(db, q, yon, { ...AKIS_OKUMA_AYARI, parti: 2, sureButcesiMs: -1 }));
      assert.deepEqual([sure.toplam, sure.toplamSinirli], [0, true], 'ilk partiden önce süre dolmuş');
      const tam = await o().vt.tx((db) => uretimAkisi(db, q, yon, { ...AKIS_OKUMA_AYARI, parti: 2 }));
      assert.deepEqual([tam.toplam, tam.toplamSinirli], [7, undefined]);
    });

    test('4276-2f: aynı anda farklı kaynaktan iki satır kaynak sırasıyla gelir (üretim kaydı, sonra emir açılışı); küçük partide de', async () => {
      const { id } = await tekAdimliEmir();
      const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
      const an = '2001-01-03T10:00:00.000001Z';
      await o().sahip.sorgu('UPDATE uretim_emri SET acilma = $2::timestamptz WHERE id = $1', [id, an]);
      await o().sahip.sorgu(`INSERT INTO uretim_emirleri_ret_kaydi (zaman, kisi_id, modul, yontem, yol, kod, neden, kaynak, emir_id)
         VALUES ($1::timestamptz, $2, 'uretim-emirleri', 'POST', '/x', 'CAKISMA', 'ORN ayni an', 'elle', $3)`, [an, yoneticiId, id]);
      const yon = await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);
      const q = uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-03', bit: '2001-01-03', ara: no });
      for (const a of [AKIS_OKUMA_AYARI, parti(1)]) {
        const c = await o().vt.tx((db) => uretimAkisi(db, q, yon, a));
        assert.deepEqual(c.satirlar.map((x) => x.id.replace(/\d+$/, '')), ['r', 'ea'], `parti ${String(a.parti)}`);
      }
    });

    // Test 4276-2 bakışı madde 1: her kaynağın kolu pencereyi aynı uçlarla uygular (bas dahil, bit hariç); kaynağın en yeni satırının anı uç yapılır.
    test('4276-2g: yedi kaynak kolunda pencere ucu: bas o anı alır, bit o anı almaz, bir mikro saniye sonrası almaz', async () => {
      await o().vt.tx(async (db) => {
        const yon = (await kullaniciYukle(db, yoneticiId))!;
        const kaynaklar: [string, (p: { bas: string | null; bit: string | null; imlec: null; sinir: number }) => Promise<{ imlecAni: string; imlecId: string }[]>][] = [
          ['uretim', (p) => uretimAkisiKayitlari(db, p)], ['engel', (p) => uretimAkisiKuralGecisleri(db, p)], ['stok', (p) => stokAkisKayitlari(db, p)],
          ['asama', (p) => uretimAkisiAsamaKayitlari(db, p)],
          ['kalite', (p) => uretimAkisiKaliteKayitlari(db, p)], ['yansima', (p) => uretimAkisiYansimalari(db, yon, p)], ['smartes', (p) => uretimAkisiHareketleri(db, p)],
          ['smartes-sayim', (p) => uretimAkisiSayimlari(db, p)],
          ['gonderim', (p) => uretimAkisiPaketYayinlari(db, p)],
        ];
        for (const [ad, oku] of kaynaklar) {
          const [son] = await oku(pen(null, 1));
          assert.ok(son !== undefined, `${ad}: kaynakta satır yok (önceki testler yazar)`);
          const birMs = (await db.tek<{ an: string }>(`SELECT to_char($1::timestamptz AT TIME ZONE 'UTC' + interval '1 microsecond', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS an`, [son.imlecAni]))!.an;
          const kim = (x: { imlecId: string }[]) => x.map((y) => y.imlecId);
          assert.ok(kim(await oku({ bas: son.imlecAni, bit: null, imlec: null, sinir: 1000 })).includes(son.imlecId), `${ad}: bas dahil`);
          assert.ok(!kim(await oku({ bas: null, bit: son.imlecAni, imlec: null, sinir: 1000 })).includes(son.imlecId), `${ad}: bit hariç`);
          assert.ok(kim(await oku({ bas: null, bit: birMs, imlec: null, sinir: 1000 })).includes(son.imlecId), `${ad}: bit bir mikro saniye sonra dahil`);
          assert.ok(!kim(await oku({ bas: birMs, bit: null, imlec: null, sinir: 1000 })).includes(son.imlecId), `${ad}: bas bir mikro saniye sonra hariç`);
        }
      });
    });

    // Test bakışı madde 2: görünmeyen (yetkisiz kapanış) satır da imleci ilerletir; partisi tümüyle gizli olan kaynak döngüye girmez.
    test('4276-2h: kapanışı okuyamayan kişide en yeni satırlar kapanışken küçük parti toplamı doğru, sınırlı değil', async () => {
      const { id } = await tekAdimliEmir();
      const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
      await o().sahip.sorgu("UPDATE uretim_emri SET acilma = '2001-01-05T08:00:00Z' WHERE id = $1", [id]);
      await o().sahip.sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
      for (const dk of [50, 40, 30]) {
        await o().sahip.sorgu(`INSERT INTO uretim_emirleri_kapanis_defteri (uretim_emri_id, olay, kisi_id, zaman) VALUES ($1, 'kalite_onay', $2, '2001-01-05T10:00:00Z'::timestamptz + make_interval(mins => $3))`,
          [id, yoneticiId, dk]);
      }
      const cam = await o().vt.tx(async (db) => (await kullaniciYukle(db, kullanicilar.get('cam')!.id))!);
      const q = uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-05', bit: '2001-01-05', ara: no });
      for (const a of [parti(2), parti(1), { ...AKIS_OKUMA_AYARI, parti: 1, kaynakButcesi: 6 }]) {
        const c = await o().vt.tx((db) => uretimAkisi(db, q, cam, a));
        assert.deepEqual([c.toplam, c.toplamSinirli, c.asamalar.kapanis.toplam, c.satirlar.map((x) => x.islem)], [1, undefined, 0, ['Emir açıldı']], `parti ${String(a.parti)}`);
      }
    });

    // Test bakışı madde 3: taşan sayfa eşiği tam sınırda (atla = toplam) son sayfaya çekilir.
    test('4276-2i: yedi satırda sayfa boyu 7 ile sayfa 2 ve sayfa boyu 2 ile sayfa 5 son sayfayı verir', async () => {
      const yon = await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);
      const q = (ek: Record<string, string>) => uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-01', bit: '2001-01-01', ara: emirNo, ...ek });
      const a = await o().vt.tx((db) => uretimAkisi(db, q({ sayfaBoyu: '7', sayfa: '2' }), yon));
      assert.deepEqual([a.sayfa, a.satirlar.length], [1, 7]);
      const b = await o().vt.tx((db) => uretimAkisi(db, q({ sayfaBoyu: '2', sayfa: '5' }), yon));
      assert.deepEqual([b.sayfa, b.satirlar.length], [4, 1]);
    });

    // 4276-3: sütun süzgeçleri gösterilen metinde (Türkçe harf ve büyük/küçük farkı gözetilmez); CSV bütün eşleşenleri verir, sınırda 413.
    test('4276-3a: sütun süzgeci emir, sonuç ve kaynak metninde arar; sayfa ve toplam süzgeçten sonra', async () => {
      const q = `aralik=ozel&bas=2001-01-01&bit=2001-01-01`;
      const emir = await akis('yonetici', `?${q}&s_emir=${encodeURIComponent(emirNo.toLocaleLowerCase('tr-TR'))}`);
      assert.equal(emir.toplam, 7);
      assert.equal((await akis('yonetici', `?${q}&s_emir=${encodeURIComponent(`${emirNo}x`)}`)).toplam, 0);
      assert.equal((await akis('yonetici', `?${q}&s_emir=${encodeURIComponent(emirNo)}&s_durum=REDDED`)).toplam, 7, 'Reddedildi büyük harfle');
      assert.equal((await akis('yonetici', `?${q}&s_emir=${encodeURIComponent(emirNo)}&s_durum=yaz`)).toplam, 0);
      assert.equal((await akis('yonetici', `?${q}&s_emir=${encodeURIComponent(emirNo)}&s_kaynak=elle`)).toplam, 7);
      assert.equal((await akis('yonetici', `?${q}&s_emir=${encodeURIComponent(emirNo)}&s_kaynak=termin`)).toplam, 0);
      assert.equal((await akis('yonetici', `?${q}&s_emir=${encodeURIComponent(emirNo)}&s_asama=emi`)).toplam, 7, 'ret satırı Emir aşamasında');
      assert.equal((await akis('yonetici', `?${q}&s_emir=${encodeURIComponent(emirNo)}&s_asama=uret`)).toplam, 0);
      const s2 = await akis('yonetici', `?${q}&s_emir=${encodeURIComponent(emirNo)}&sayfaBoyu=2&sayfa=2`);
      assert.deepEqual([s2.toplam, s2.satirlar.length], [7, 2]);
      assert.equal((await istek('yonetici', 'GET', `/akis/uretim-akisi?s_yok=1`)).durum, 200, 'bilinmeyen alan yok sayılır');
    });

    // Test 4276-3 madde 1: CSV satırları listeyle aynı kurulur (üretim adımının Giren/Nereden/Çıkan/Nereye alanları dahil).
    test('4276-3c: CSV listenin ilk sayfasıyla aynı satırları aynı alanlarla verir (adım yerleri dolu)', async () => {
      const l = await akis('yonetici', '?aralik=tumu&asama=uretim');
      const c = await istek<{ satirlar: UretimAkisiCevabi['satirlar'] }>('yonetici', 'GET', '/akis/uretim-akisi/csv?aralik=tumu&asama=uretim');
      assert.equal(c.durum, 200);
      assert.ok(l.satirlar.some((x) => x.giren !== null || x.nereye !== null || x.cikan !== null), 'listede yeri dolu üretim satırı var (önceki testler yazar)');
      assert.deepEqual(c.govde.satirlar.slice(0, l.satirlar.length), l.satirlar);
    });

    test('4276-3b: CSV ucu bütün eşleşen satırları sayfasız verir; sınırı aşan 413 COK_BUYUK; yetkisiz 403', async () => {
      const c = await istek<{ satirlar: { id: string }[] }>('yonetici', 'GET', `/akis/uretim-akisi/csv?aralik=ozel&bas=2001-01-01&bit=2001-01-01&ara=${encodeURIComponent(emirNo)}&sayfaBoyu=2`);
      assert.equal(c.durum, 200);
      assert.equal(c.govde.satirlar.length, 7, 'sayfa boyu yok sayılır');
      const csvSay = async (ek: string) => (await istek<{ satirlar: unknown[] }>('yonetici', 'GET', `/akis/uretim-akisi/csv?aralik=ozel&bas=2001-01-01&bit=2001-01-01&${ek}`)).govde.satirlar.length;
      assert.equal(await csvSay(`ara=${encodeURIComponent(`${emirNo}x`)}`), 0, 'arama CSV\'ye de uygulanır');
      assert.equal(await csvSay(`s_emir=${encodeURIComponent(emirNo)}&s_kaynak=termin`), 0, 'sütun süzgeci CSV\'ye de uygulanır');
      assert.equal(await csvSay(`s_emir=${encodeURIComponent(emirNo)}&s_kaynak=elle`), 7);
      assert.equal((await istek('operator', 'GET', '/akis/uretim-akisi/csv')).durum, 403);
      const yon = await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);
      const q = uretimAkisiSorgusu.parse({ aralik: 'ozel', bas: '2001-01-01', bit: '2001-01-01', ara: emirNo });
      await assert.rejects(o().vt.tx((db) => uretimAkisiCsv(db, q, yon, AKIS_OKUMA_AYARI, 6)), (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'COK_BUYUK');
      assert.equal((await o().vt.tx((db) => uretimAkisiCsv(db, q, yon, AKIS_OKUMA_AYARI, 7))).satirlar.length, 7, 'tam sınırda verir');
      await assert.rejects(o().vt.tx((db) => uretimAkisiCsv(db, q, yon, { ...AKIS_OKUMA_AYARI, parti: 2, kaynakButcesi: 2 })),
        (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'COK_BUYUK', 'bütçe aşılınca yarım dosya yok');
    });
  });

  // 5425: tek emrin kayıtları, satır süreleri, karar bekleyen sayım, bekletme, adet değişimi ve kart numarası.
  describe('5425: tek emrin kayıtları', () => {
    const csv = async (kim: string, sorgu: string): Promise<UretimAkisiCevabi['satirlar']> => {
      const c = await istek<{ satirlar: UretimAkisiCevabi['satirlar'] }>(kim, 'GET', `/akis/uretim-akisi/csv?aralik=tumu${sorgu}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.satirlar;
    };
    const operatorAdi = 'operator';

    test('5425-1: her emrin kayıtları genel listenin o emre ait satırlarıyla aynıdır; bütün kaynaklar sınanır, başka emrin satırı gelmez', async () => {
      // Önceki testler dokuz kaynağın hepsine satır yazdı; hangi kaynağın emirli satırı sınandığı kimlik önekinden okunur.
      const emirler = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri ORDER BY id')).map((x) => x.id);
      for (const kim of ['yonetici', 'planlama_proje', 'cam']) {
        const genel = await csv(kim, '');
        const onekler = new Set<string>();
        for (const id of emirler) {
          const beklenen = genel.filter((x) => x.emir?.id === id);
          // Emrin partisinden bulunan emirsiz satır (genel listede başka yerdedir ya da yoktur) ayrı testtedir.
          const gelen = (await csv(kim, `&emirId=${String(id)}`));
          assert.deepEqual(gelen.filter((x) => x.emir?.id === id), beklenen, `${kim} emir ${String(id)}`);
          assert.ok(gelen.every((x) => x.emir === null || x.emir.id === id), `${kim}: başka emrin satırı`);
          for (const x of beklenen) onekler.add(`${x.asama === 'stok' ? 'stok-' : ''}${/^[a-z]+/.exec(x.id)?.[0] ?? x.id}`);
        }
        if (kim === 'yonetici') {
          for (const onek of ['k', 's', 'r', 'kg', 'stok-sh', 'si', 'ea', 'f', 'ip', 'ni', 'ty', 'sh', 'so']) assert.ok(onekler.has(onek), `${onek} sınanmadı: ${[...onekler].join(' ')}`);
          assert.ok(genel.some((x) => x.asama === 'gonderim' && x.emir !== null), 'paket yayını sınandı');
        }
      }
    });

    test('5425-2 (Risk Ş2): olmayan emir 404; adımsız ya da olmayan emirde hiçbir kaynak satır vermez; bozuk kimlik 400; yetkisiz 403', async () => {
      assert.equal((await istek('yonetici', 'GET', '/akis/uretim-akisi?aralik=tumu&emirId=876543')).durum, 404);
      assert.equal((await istek('yonetici', 'GET', '/akis/uretim-akisi/csv?aralik=tumu&emirId=876543')).durum, 404);
      assert.equal((await istek('yonetici', 'GET', '/akis/uretim-akisi?emirId=0')).durum, 400);
      const { id } = await tekAdimliEmir();
      for (const yol of ['', '/csv']) assert.equal((await istek(operatorAdi, 'GET', `/akis/uretim-akisi${yol}?emirId=${String(id)}`)).durum, 403);
      const p = { ...pen(null, 50), emir: { id: 876543, isEmriIdleri: [] } };
      await o().vt.tx(async (db) => {
        const yon = kullanicilar.get('cam')!;
        const satirlar = {
          uretim: await uretimAkisiKayitlari(db, p), asama: await uretimAkisiAsamaKayitlari(db, p), gecis: await uretimAkisiKuralGecisleri(db, p), stok: await stokAkisKayitlari(db, p),
          kalite: await uretimAkisiKaliteKayitlari(db, p), smartes: await uretimAkisiHareketleri(db, p), smartesSayim: await uretimAkisiSayimlari(db, p),
          katilim: await uretimAkisiKatilimlari(db, p), ek: await uretimAkisiEkHareketleri(db, p), kart: await kartAkisSatirlari(db, p), uygunsuzluk: await uretimAkisiUygunsuzluklari(db, p, 'ORN-YOK'), sevk: await uretimAkisiSevkleri(db, p),
          paket: await uretimAkisiPaketYayinlari(db, p), yansima: await uretimAkisiYansimalari(db, yon, p),
        };
        for (const [ad, l] of Object.entries(satirlar)) assert.equal(l.length, 0, ad);
        // Süzgeçsiz aynı pencere satır verir: sıfır, kaynağın boş olmasından değil.
        for (const l of [await uretimAkisiHareketleri(db, pen(null, 5)), await uretimAkisiSayimlari(db, pen(null, 5)), await uretimAkisiPaketYayinlari(db, pen(null, 5))]) assert.ok(l.length > 0);
      });
    });

    test('5425-3: karar bekleyen sayım satır olur, toplama girmez; karar gelince yalnız kararın sayımı sayılır', async () => {
      const { id } = await tekAdimliEmir();
      assert.equal((await terminal(id, 'baslat')).durum, 200);
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
      const oku = async () => (await akis('yonetici', `?aralik=tumu&emirId=${String(id)}`)).satirlar;
      const adet = (l: UretimAkisiCevabi['satirlar']) => l.filter((x) => x.asama === 'uretim' || x.asama === 'kalite').reduce((t, x) => t + (x.saglam ?? 0) + (x.hurda ?? 0), 0);
      const bekler = (await oku()).filter((x) => x.id.startsWith('w'));
      assert.deepEqual(bekler.map((x) => [x.islem, x.neden, x.sonuc, x.saglam, x.ureten?.ad]), [['Karar bekliyor', '4 adet', 'bekliyor', null, 'Deneme operator']]);
      assert.equal(adet(await oku()), 0);
      await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
      const sonra = await oku();
      assert.deepEqual(sonra.filter((x) => x.id.startsWith('w')).map((x) => [x.neden, x.sonuc]), [['4 adet, kararı verildi', 'yazildi']]);
      assert.equal(adet(sonra), 4, 'kararı gelen adet bir kez sayılır');
    });

    test('5425-4: bekletme, devam ve adet değişimi Emir satırıdır; devam bekletmenin süresini taşır', async () => {
      const { id } = await tekAdimliEmir();
      await o().sahip.sorgu(
        `INSERT INTO uretim_emirleri_bekletme (uretim_emri_id, olay, neden, not_metni, kisi_id, zaman)
         VALUES ($1, 'beklet', 'musteri', 'ORN not', $2, now() - interval '3 hours'), ($1, 'devam', NULL, NULL, $2, now() - interval '30 minutes')`, [id, yoneticiId]);
      await o().sahip.sorgu(
        "INSERT INTO uretim_emirleri_adet_degisimi (uretim_emri_id, eski_adet, yeni_adet, neden, kisi_id, zaman) VALUES ($1, 10, 12, 'ORN ek sipariş', $2, now() - interval '20 minutes')", [id, yoneticiId]);
      const satirlar = (await akis('planlama_proje', `?aralik=tumu&emirId=${String(id)}&asama=emir`)).satirlar;
      assert.deepEqual(satirlar.filter((x) => /^e[bd]/.test(x.id)).map((x) => [x.islem, x.neden, x.sureDk, x.sureTuru]), [
        ['Emir adedi değişti', '10 → 12 adet · ORN ek sipariş', null, undefined], ['Bekletme kaldırıldı', null, 150, 'bekletme'], ['Emir bekletildi', 'Müşteri onayı bekleniyor · ORN not', null, undefined],
      ]);
    });

    test('5425-5: süre okunan pencereden bağımsızdır; ayar, duraklama ve çalışma kendi satırında, hazırlıkta duruş düşülür', async () => {
      const { id, isEmriId, makineId } = await tekAdimliEmir();
      const ist = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makineId]))!.id;
      const [op, depo] = [kullanicilar.get('operator')!.id, kullanicilar.get('depo')!.id];
      const neden = (await o().sahip.tek<{ id: number }>('SELECT id FROM durus_nedeni ORDER BY id LIMIT 1'))!.id;
      const olay = (tur: string, dk: number) => o().sahip.sorgu(
        `INSERT INTO uretim_olayi (emir_id, is_emri_id, kisi_id, istasyon_id, olay, durus_nedeni_id, zaman) VALUES ($1, $2, $3, $4, $5, $6, now() - make_interval(mins => $7))`,
        [id, isEmriId, op, ist, tur, tur === 'durdur' ? neden : null, dk]);
      const kayit = (kisi: number, tur: string, dk: number) => o().sahip.sorgu(
        `INSERT INTO uretim_kaydi (emir_id, is_emri_id, kisi_id, istasyon_id, olay, saglam_adet, zaman) VALUES ($1, $2, $3, $4, $5, $6, now() - make_interval(mins => $7))`,
        [id, isEmriId, kisi, ist, tur, tur === 'bitir' ? 1 : null, dk]);
      await olay('ayar', 1600);
      await o().sahip.sorgu(
        `INSERT INTO uretim_emirleri_hazirlik_durusu (uretim_emri_id, is_emri_id, istasyon_id, durus_nedeni_id, kisi_id, baslangic, bitis)
         VALUES ($1, $2, $3, $4, $5, now() - interval '1590 minutes', now() - interval '1570 minutes')`, [id, isEmriId, ist, neden, op]);
      await kayit(op, 'baslat', 1540);
      await olay('durdur', 100);
      await olay('devam', 85);
      await kayit(depo, 'bitir', 10);
      const sureler = async (aralik: string) => (await akis('yonetici', `?aralik=${aralik}&emirId=${String(id)}&asama=uretim`)).satirlar
        .filter((x) => x.sureTuru !== undefined).map((x) => [x.islem, x.sureTuru, x.sureDk]);
      const calisma = ['Çalışma', 'calisma', 1530], devam = ['Devam edildi', 'duraklama', 15];
      assert.deepEqual(await sureler('tumu'), [calisma, devam, ['Ayar', 'ayar', 40]]);
      assert.deepEqual(await sureler('24s'), [calisma, devam], 'başlangıç pencerenin dışında: süre kısalmaz');
      const sirali = async (yon: string) => (await akis('yonetici', `?aralik=tumu&emirId=${String(id)}&asama=uretim&sirala=sure&yon=${yon}`)).satirlar.map((x) => x.sureDk ?? null);
      assert.deepEqual([await sirali('artan'), await sirali('azalan')], [[15, 40, 1530, null, null], [1530, 40, 15, null, null]], '5658: süreye göre dizilir, süresi olmayan sonda');
    });

    test('5425-6: refakat kartı numarası başlatmada, bitişinde ve kartla yazılan sayımda; kartsız satırda alan yok', async () => {
      const { id, isEmriId, makineId } = await tekAdimliEmir();
      const ist = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makineId]))!.id;
      const op = kullanicilar.get('operator')!.id;
      const kart = async (sira: number, lotNo: string | null) => (await o().sahip.tek<{ id: number }>(
        'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id', [id, sira, urunNo, lotNo, yoneticiId]))!.id;
      const [ana, lotlu] = [await kart(1, null), await kart(2, 'ORN-LOT-5425')];
      const [bas, son] = ['2026-12-10T06:00:00Z', '2026-12-10T08:00:00Z'];
      for (const [tur, an] of [['baslat', bas], ['bitir', son]]) {
        await o().sahip.sorgu('INSERT INTO uretim_kaydi (emir_id, is_emri_id, kisi_id, istasyon_id, olay, saglam_adet, zaman) VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [id, isEmriId, op, ist, tur, tur === 'bitir' ? 1 : null, an]);
      }
      // İkinci iz yan malzemenin kartıdır: satır işin kendi kartını (ilk yazılan) gösterir.
      for (const k of [ana, lotlu]) {
        await o().sahip.sorgu("INSERT INTO stok_refakat_baslatma (uretim_emri_id, is_emri_id, refakat_partisi_id, kisi_id, istasyon_id, zaman, kaynak) VALUES ($1, $2, $3, $4, $5, $6, 'sistem')",
          [id, isEmriId, k, op, ist, bas]);
      }
      for (const k of [lotlu, null]) {
        await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman, refakat_partisi_id) VALUES ($1, $2, $3, $4, 'saglam', 1, '2026-12-10T07:00:00Z', $5)",
          [id, isEmriId, op, ist, k]);
      }
      const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
      const satirlar = (await akis('cam', `?aralik=tumu&emirId=${String(id)}&asama=uretim`)).satirlar;
      assert.deepEqual(satirlar.map((x) => [x.islem, x.kart?.no]), [['Çalışma', `${no}-P1`], ['Sağlam sayım', undefined], ['Sağlam sayım', 'ORN-LOT-5425'], ['Başlatıldı', `${no}-P1`]]);
      const ara = async (m: string) => (await akis('cam', `?aralik=tumu&asama=uretim&ara=${encodeURIComponent(m)}`)).satirlar.map((x) => x.islem);
      assert.deepEqual([await ara(`${no}-P1`), await ara('orn-lot-5425')], [['Çalışma', 'Başlatıldı'], ['Sağlam sayım']], '5658: kart numarası yazan satır kartla aranınca bulunur');
    });

    test('5425-7 (K1, K8): emrin eski kayıt defterindeki her satır yeni listede de vardır; hurda toplamı emrin sayısıyla aynıdır', async () => {
      // Ölçü eski sekmenin ucudur (kayitlariGetir): kimlik 3n uretim_kaydi, 3n+1 uretim_olayi, 3n+2 uretim_sayimi.
      const oneki = ['k', 'o', 's'];
      const { id: ek, isEmriId } = await tekAdimliEmir();
      assert.equal((await terminal(ek, 'baslat')).durum, 200);
      const ist = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM uretim_kaydi WHERE emir_id = $1', [ek]))!.id;
      for (const [tur, adet, duzeltme, ayirma] of [['saglam', 9, true, null], ['red', 2, false, null], ['saglam', -1, true, 1]] as const) {
        await o().sahip.sorgu(
          'INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, duzeltme, ayirma_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [ek, isEmriId, yoneticiId, ist, tur, adet, duzeltme, ayirma]);
      }
      const turler = new Set<EmirAyrintiCevabi['kayitlar'][number]['olay']>();
      let bekletme = 0, adetDegisimi = 0, iptal = 0;
      for (const { id } of await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri ORDER BY id')) {
        const eski = (await istek<EmirAyrintiCevabi>('yonetici', 'GET', `/uretim-emirleri/${String(id)}`)).govde;
        const yeni = await csv('yonetici', `&emirId=${String(id)}`);
        const kimlikler = new Set(yeni.map((x) => x.id));
        assert.deepEqual(eski.kayitlar.filter((k) => !kimlikler.has(`${oneki[k.id % 3]!}${String(Math.floor(k.id / 3))}`)).map((k) => [k.id, k.olay]), [], `emir ${String(id)}`);
        assert.equal(yeni.filter((x) => /^e[bd]\d/.test(x.id) && x.islem !== 'Emir adedi değişti').length, (eski.bekletmeler ?? []).length);
        assert.equal(yeni.filter((x) => x.islem === 'Emir adedi değişti').length, (eski.adetDegisimleri ?? []).length);
        const hurda = yeni.filter((x) => x.asama === 'uretim' && x.sonuc === 'yazildi').reduce((t, x) => t + (x.hurda ?? 0), 0);
        if (eski.emir.canli != null) assert.equal(hurda, eski.emir.canli.hurda, `emir ${String(id)} hurda`);
        for (const k of eski.kayitlar) turler.add(k.olay);
        bekletme += (eski.bekletmeler ?? []).length;
        adetDegisimi += (eski.adetDegisimleri ?? []).length;
        if (eski.emir.durum === 'iptal') iptal += 1;
      }
      for (const t of ['baslat', 'bitir', 'ayar', 'durdur', 'devam', 'duraklat', 'hurda', 'duzeltme', 'kalite_onay', 'kalite_red', 'kalite_ayirma'] as const) assert.ok(turler.has(t), `${t} sınanmadı: ${[...turler].join(' ')}`);
      assert.ok(bekletme > 0 && adetDegisimi > 0 && iptal > 0, 'bekletme, adet değişimi ve iptal edilen emir sınandı');
    });

    test('5425-9 (K1): işe katılma, ara verme ve ayrılma satırdır; komutun kendi yazdığı katılım ikinci kez durmaz', async () => {
      const { id, isEmriId, makineId } = await tekAdimliEmir();
      assert.equal((await terminal(id, 'baslat')).durum, 200);
      const ist = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makineId]))!.id;
      for (const [kisi, kapanis, bas, bit] of [['depo', 'ayril', 180, 60], ['cam', 'duraklat', 170, 160]] as const) {
        await o().sahip.sorgu(
          `INSERT INTO uretim_emirleri_katilim (emir_id, is_emri_id, kisi_id, istasyon_id, giris, cikis, kapanis)
           VALUES ($1, $2, $3, $4, now() - make_interval(mins => $6), now() - make_interval(mins => $7), $5)`, [id, isEmriId, kullanicilar.get(kisi)!.id, ist, kapanis, bas, bit]);
      }
      const satirlar = (await csv('planlama_proje', `&emirId=${String(id)}`)).filter((x) => x.asama === 'uretim');
      assert.deepEqual(satirlar.map((x) => [x.islem, x.ureten?.ad, x.sureDk, x.sureTuru, x.adim?.opNo]), [
        ['Başlatıldı', 'Deneme operator', null, undefined, 10], ['İşten ayrıldı', 'Deneme depo', 120, 'katilim', 10], ['Çalışmasına ara verdi', 'Deneme cam', 10, 'katilim', 10],
        ['İşe katıldı', 'Deneme cam', null, undefined, 10], ['İşe katıldı', 'Deneme depo', null, undefined, 10],
      ]);
      assert.ok(satirlar.every((x) => x.bitis === null), 'kişinin ayrılması operasyonu bitirmez');
      const kendi = await o().vt.tx((db) => uretimAkisiKatilimlari(db, { ...pen(null, 50), emir: { id, isEmriIdleri: [isEmriId] } }));
      assert.deepEqual(kendi.filter((x) => x.komutunKaydi).map((x) => x.kisiId), [kullanicilar.get('operator')!.id]);
    });

    test('5425-18 (Test G2): elle girilen üretim, saatli ya da saatsiz, kimsenin vermediği bir arayı yazmaz', async () => {
      const elle = async (emir: { id: number; isEmriId: number }, ek: object) => {
        const c = await istek<{ mesaj?: string }>('planlama_proje', 'POST', `/adimli-emirler/${String(emir.id)}/elle-hareket`, {
          isEmriId: emir.isEmriId, baslangic: null, bitis: null, saglam: 3, hurda: 0, hurdaNedeniId: null, operatorId: kullanicilar.get('operator')!.id, makineId: null, not: null, ...ek });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      };
      // saat-serbest: sunucu anı vt saatidir; giriş anları ondan saatler öncedir, yalnız satırın türü sınanır (gün ve takvim sonuca girmez)
      const once = (dk: number) => new Date(Date.now() - dk * 60_000).toISOString();
      const saatli = await tekAdimliEmir(), saatsiz = await tekAdimliEmir();
      await elle(saatli, { baslangic: once(180), bitis: once(120) });
      await elle(saatli, { baslangic: once(100), bitis: once(60) });
      await elle(saatsiz, {});
      for (const [emir, sayim] of [[saatli, 2], [saatsiz, 1]] as const) {
        const islemler = (await csv('planlama_proje', `&emirId=${String(emir.id)}`)).filter((x) => x.asama === 'uretim').map((x) => x.islem);
        assert.equal(islemler.filter((x) => x === 'Sağlam sayım').length, sayim, islemler.join(', '));
        assert.ok(!islemler.includes('Çalışmasına ara verdi'), islemler.join(', '));
      }
      const { n } = (await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_katilim WHERE kapanis = 'duraklat' AND emir_id = ANY($1::int[])", [[saatli.id, saatsiz.id]]))!;
      assert.ok(n >= 2, 'girişler katılımı duraklat ile kapatır');
    });

    test('5425-10 (K1): emrin öteki defterlerinin her türü satır olur; her satır ne değiştiğini, kimin yaptığını ve operasyonu yazar', async () => {
      const { id, isEmriId, makineId } = await tekAdimliEmir();
      const kol = await tekAdimliEmir();
      const no = async (x: number) => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [x]))!.no;
      const ist = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makineId]))!.id;
      const durus = (await o().sahip.tek<{ id: number; ad: string }>('SELECT id, ad FROM durus_nedeni ORDER BY id LIMIT 1'))!;
      const hurda = (await o().sahip.tek<{ id: number; ad: string }>('SELECT id, ad FROM hurda_nedeni ORDER BY id LIMIT 1'))!;
      const firma = async (ad: string) => (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [ad, yoneticiId]))!.id;
      const [f1, f2] = [await firma('ORN Fason Bir'), await firma('ORN Fason İki')];
      const kart2 = (await o().sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ('ua-dnm-ikame', 'mamul', 'UA-DNM-', 77, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ua-dnm-ikame', com: { ad: 'ORN ikame' } }), yoneticiId]))!.no;
      const yaz = (tablo: string, x: Record<string, unknown>) => o().sahip.tek<{ satir: Record<string, number> }>(
        `INSERT INTO ${tablo} (${Object.keys(x).join(', ')}) VALUES (${Object.keys(x).map((_, i) => `$${String(i + 1)}`).join(', ')}) RETURNING to_jsonb(${tablo}) AS satir`, Object.values(x));
      const an = (dk: number) => new Date(Date.parse('2026-12-01T08:00:00Z') + dk * 60_000).toISOString();
      const emir = { uretim_emri_id: id }, is = { is_emri_id: isEmriId }, kisi = { kisi_id: yoneticiId };
      // Tetikler (yalnız ekleme, durum geçişi) burada sınanmaz; her defterin satırı doğrudan yazılır.
      const kapali = ['uretim_emri', 'uretim_emirleri_hatali_kaydi', 'uretim_emirleri_fason_fazla_bildirimi'];
      for (const t of kapali) await o().sahip.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
      await yaz('uretim_emirleri_hazirlik_durusu', { ...emir, ...is, ...kisi, istasyon_id: ist, makine_id: makineId, durus_nedeni_id: durus.id, baslangic: an(1), bitis: an(26) });
      await yaz('uretim_emirleri_oncelik_degisimi', { ...emir, ...kisi, eski_oncelik: 3, yeni_oncelik: 1, zaman: an(30) });
      await yaz('uretim_emri_termin_karari', { ...emir, ...kisi, termin: '2027-01-20', karar: 'uygula', eski_teslim: '2027-01-12', zaman: an(31) });
      await yaz('uretim_emri_termin_karari', { ...emir, ...kisi, termin: '2027-02-01', karar: 'yoksay', eski_teslim: null, zaman: an(32) });
      await yaz('uretim_emirleri_uretim_yeri_degisimi', { ...is, ...kisi, eski_makine_id: makineId, yeni_fason_firma_id: f1, yeni_termin_gun: 5, zaman: an(33) });
      await yaz('uretim_emirleri_uretim_yeri_degisimi', { ...is, ...kisi, eski_fason_firma_id: f1, eski_termin_gun: 5, yeni_fason_firma_id: f1, yeni_termin_gun: 9, zaman: an(34) });
      await yaz('uretim_emirleri_uretim_yeri_degisimi', { ...is, ...kisi, eski_fason_firma_id: f1, zaman: an(35) });
      await yaz('uretim_emirleri_adim_statusu', { ...is, ...kisi, olay: 'yaz', statu: 'program', sistem_statusu: 'baslayabilir', aciklama: 'ORN açıklama', zaman: an(36) });
      await yaz('uretim_emirleri_adim_statusu', { ...is, ...kisi, olay: 'kaldir', zaman: an(37) });
      await yaz('uretim_emirleri_sira_disi_baslatma', { ...emir, ...is, ...kisi, oncul_is_emri_id: kol.isEmriId, oncul_turu: 'bekleyen', hazir_adet: 3, oncul_sayilan: 3, istasyon_id: ist, zaman: an(38) });
      const izin = { ...emir, ...is, isteyen_kisi_id: yoneticiId, karar_veren_kisi_id: yoneticiId };
      await yaz('uretim_emirleri_kartsiz_izin', { ...izin, istek_an: an(40), durum: 'ret', karar_gerekce: 'ORN kartı bul', karar_an: an(41) });
      await yaz('uretim_emirleri_kartsiz_izin', { ...izin, istek_an: an(42), durum: 'kullanildi', karar_gerekce: 'ORN yazıcı bozuk', karar_an: an(43), kullanildi_an: an(44) });
      await yaz('uretim_emirleri_hazirlik_muafiyeti', { ...emir, ...is, ...kisi, madde: 'cnc', gerekce: 'ORN gerekçe', zaman: an(45) });
      await yaz('uretim_emirleri_fason_aktarimi', { ...is, ...kisi, hedef_firma_id: f2, saglam_adet: 4, hurda_adet: 1, zaman: an(46) });
      const fazla = await yaz('uretim_emirleri_fason_fazla_bildirimi', { ...is, ...kisi, mal_kabul_satiri_id: 987654, firmada_adet: 5, girilen_adet: 7, fazla_adet: 2, zaman: an(47) });
      await yaz('uretim_emirleri_fason_fazla_kabulu', { ...kisi, bildirim_id: fazla!.satir.id, aciklama: 'ORN sayım', zaman: an(48) });
      await yaz('uretim_emirleri_bilesen_ikamesi', { ...emir, ...kisi, ana_malzeme_no: urunNo, alternatif_malzeme_no: kart2, kaynak: 'ORN onay', zaman: an(49) });
      const bitir = await yaz('uretim_kaydi', { emir_id: id, ...is, ...kisi, istasyon_id: ist, olay: 'bitir', saglam_adet: 6, zaman: an(50) });
      await yaz('uretim_emirleri_bitis_geri_alma', { ...is, ...kisi, bitir_kaydi_id: bitir!.satir.id, eski_bitis: an(50), eski_saglam_adet: 6, zaman: an(51) });
      await yaz('uretim_emirleri_hatali_kaydi', { ...emir, ...is, ...kisi, hedef_emir_id: id, kalite_is_emri_id: isEmriId, hurda_nedeni_id: hurda.id, adet: 2, aciklama: 'ORN yanlış ayrıldı', zaman: an(52), iptal_zamani: an(53), iptal_kisi_id: yoneticiId });
      await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1, acilma = $3 WHERE id = $1', [kol.id, id, an(54)]);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = $2, birlestigi_emir_id = $3 WHERE id = $1", [kol.id, an(56), id]);
      for (const t of kapali) await o().sahip.sorgu(`ALTER TABLE ${t} ENABLE TRIGGER USER`);

      const ek = /^(hd|hv|on|te|bg|uy|es|sd|zi|zk|zs|mu|fa|ff|fk|ik|bo|em|ha|hi)\d/;
      const satirlar = (await csv('planlama_proje', `&emirId=${String(id)}`)).filter((x) => ek.test(x.id)).reverse();
      const [kolNo, tezgah] = [await no(kol.id), 'Tezgah'];
      assert.deepEqual(satirlar.map((x) => [x.asama, x.islem, x.neden, x.adim?.opNo ?? null]), [
        ['hazirlik', 'Hazırlık durdu', durus.ad, 10], ['hazirlik', 'Hazırlık duruşu bitti', durus.ad, 10],
        ['emir', 'Öncelik değişti', '3 → 1', null], ['emir', 'Termin değişti', '12.01.2027 → 20.01.2027', null],
        ['emir', 'Termin değişikliği uygulanmadı', 'Yeni termin 01.02.2027, emir terminsiz kaldı', null],
        ['emir', 'Üretim yeri değişti', `${tezgah} → ORN Fason Bir`, 10], ['emir', 'Üretim yeri değişti', 'ORN Fason Bir, termin 5 gün → 9 gün', 10],
        ['emir', 'Üretim yeri değişti', 'ORN Fason Bir → fason firması yok', 10],
        ['emir', 'Statü elle yazıldı', 'Program hazır değil · ORN açıklama', 10], ['emir', 'Elle statü kaldırıldı', null, 10],
        ['emir', 'Sıra dışı başlatıldı', 'OP 10 tamamlanmadan, 3 parça hazırken', 10],
        ['emir', 'Kartsız başlatma istendi', null, 10], ['emir', 'Kartsız başlatma reddedildi', 'ORN kartı bul', 10],
        ['emir', 'Kartsız başlatma istendi', null, 10], ['emir', 'Kartsız başlatmaya izin verildi', 'ORN yazıcı bozuk', 10], ['emir', 'Kartsız başlatıldı', null, 10],
        ['hazirlik', 'Hazırlık maddesi muaf tutuldu', 'CNC kurulumu · ORN gerekçe', 10],
        ['fason', 'Başka firmaya aktarıldı', null, 10], ['fason', 'Fasondan fazla döndü', 'Firmada 5, dönen 7, fazla 2', 10], ['fason', 'Fazla dönüş kabul edildi', '2 adet · ORN sayım', 10],
        ['malzeme', 'Yerine başka malzeme seçildi', 'Deneme mamul yerine ORN ikame · ORN onay', null],
        ['emir', 'Bitiş geri alındı', '6 sağlamla bitmişti', 10],
        ['kalite', 'Hatalı parça ayrıldı', `2 adet · ${hurda.ad} · ORN yanlış ayrıldı`, 10], ['kalite', 'Hatalı parça ayırma geri alındı', `2 adet · ${hurda.ad}`, 10],
        ['emir', 'Alt emir açıldı', '10 adet', null], ['emir', 'Alt emir katıldı', '10 adet', null],
      ]);
      const bul = (onek: string) => satirlar.find((x) => x.id.startsWith(onek))!;
      assert.deepEqual([bul('hv').sureDk, bul('hv').sureTuru, bul('hv').ureten, bul('hd').ureten?.ad, bul('hd').makine?.ad], [25, 'duraklama', null, 'Deneme Yönetici', tezgah]);
      assert.deepEqual([bul('fa').saglam, bul('fa').hurda, bul('fa').nereye?.ad], [4, 1, 'ORN Fason İki']);
      assert.deepEqual([bul('ha').sonuc, bul('hi').sonuc, satirlar.filter((x) => x.sonuc === 'reddedildi').map((x) => x.islem)], ['geri_alindi', 'yazildi', ['Kartsız başlatma reddedildi']]);
      assert.deepEqual([bul('bo').bagliEmir, bul('em').bagliEmir], [{ id: kol.id, no: kolNo }, { id: kol.id, no: kolNo }]);
      // Kolun kendi listesinde katılma iptal değildir ve hangi emre katıldığı yazar.
      assert.deepEqual((await csv('yonetici', `&emirId=${String(kol.id)}`)).filter((x) => x.id.startsWith('ei')).map((x) => [x.islem, x.neden]), [['Başka emre katıldı', await no(id)]]);
      // Küçük partiyle okunan genel liste aynı satırları verir: imleç bu kaynakta da ne atlar ne tekrar eder.
      const yon = await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);
      const q = uretimAkisiSorgusu.parse({ aralik: 'tumu', emirId: id });
      const [az, cok] = [await o().vt.tx((db) => uretimAkisi(db, q, yon, parti(1))), await o().vt.tx((db) => uretimAkisi(db, q, yon))];
      assert.deepEqual(ozet(az), ozet(cok));
    });

    // Emrin seçilen kaynaklarının satırları, eskiden yeniye; imleç küçük partide de ne atlar ne tekrar eder.
    const kaynakSatirlari = async (kim: string, id: number, desen: RegExp) => {
      const q = uretimAkisiSorgusu.parse({ aralik: 'tumu', emirId: id });
      const kisi = kim === 'yonetici' ? await o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!) : kullanicilar.get(kim)!;
      const [az, cok] = [await o().vt.tx((db) => uretimAkisi(db, q, kisi, parti(1))), await o().vt.tx((db) => uretimAkisi(db, q, kisi))];
      assert.deepEqual(ozet(az), ozet(cok));
      return (await csv(kim, `&emirId=${String(id)}`)).filter((x) => desen.test(x.id)).reverse();
    };
    // Yalnız üretim emirleri sayfasını açabilen kişi: stok, sevkiyat ve kalite okuyamaz.
    const yalnizAkis = async (ad: string) => {
      const rol = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`orn_${ad}`]))!.id;
      await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri')", [rol]);
      await kisiEkle(ad, `orn_${ad}`);
    };
    const emirNo = async (id: number) => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;

    test('5425-11 (K1): refakat kartının açılışı, ayrılması, birleşmesi ve iptali ile teslim itirazı satırdır; kart numarası yazar, operasyonu başlatmaz', async () => {
      const { id, isEmriId } = await tekAdimliEmir();
      const no = await emirNo(id);
      const kart = async (sira: number, adet: number, ek: { ust?: number; lot?: string }) => (await o().sahip.tek<{ id: number }>(
        `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, lot_no, acan_kisi_id, adet, ust_refakat_partisi_id, birlestigi_refakat_partisi_id, birlesme_zamani, kayit_zamani)
         VALUES ($1, $2::int, $3, $4, $5, $6, $7::int, $7::int, CASE WHEN $7::int IS NOT NULL THEN '2026-12-11T07:00:00Z'::timestamptz END, '2026-12-11T06:00:00Z'::timestamptz + $2::int * interval '1 minute') RETURNING id`, [id, sira, urunNo, ek.lot ?? null, yoneticiId, adet, ek.ust ?? null]))!.id;
      // İkinci kart ilkinden ayrılıp geri birleşmiştir: malzemenin numarasız açık tek kartı olur.
      const ana = await kart(1, 10, {});
      await kart(2, 4, { ust: ana });
      const lot = await kart(3, 6, { lot: 'ORN-LOT-11' }), kalite = await kart(4, 1, { lot: 'ORN-LOT-11-K1' });
      await o().sahip.sorgu("INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id) VALUES ($1, $2, 'karantina', 1, $3)", [lot, kalite, yoneticiId]);
      // Kalan parçanın aldığı yeni numara ayrı bir ayrılış satırı değildir; birleşme satırı yazar.
      const yeniNo = await kart(5, 5, { lot: 'ORN-LOT-11-Y' });
      await o().sahip.sorgu("INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id) VALUES ($1, $2, 'birlesme', 5, $3)", [lot, yeniNo, yoneticiId]);
      await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = $2, iptal_zamani = '2026-12-11T07:30:00Z' WHERE id = $1", [ana, yoneticiId]);
      const [k1, k2] = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM stok_konum ORDER BY id LIMIT 2')).map((x) => x.id);
      // Hareket ve teslim tetikleri burada sınanmaz; itirazlı teslim doğrudan yazılır.
      for (const t of ['stok_hareketi', 'stok_teslim']) await o().sahip.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
      const h = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kisi_id, kaynak_konum_id, hedef_konum_id, uretim_emri_id) VALUES ('transfer', $1, 3, $2, $3, $4, $5) RETURNING id::int AS id", [urunNo, yoneticiId, k1, k2, id]))!.id;
      await o().sahip.sorgu(
        `INSERT INTO stok_teslim (miktar, okutarak, itiraz_sonu, kaynak_konum_id, hedef_konum_id, malzeme_id, gonderen_kisi_id, durum, alinan, hareket_id, kapatan_kisi_id, kapanis, kaynak_kimligi, no,
           uretim_emri_id, is_emri_id, itiraz_nedeni, itiraz_kisi_id, itiraz_zamani, gonderim)
         VALUES (3, true, '2026-12-11T10:00:00Z', $1, $2, $3, $4, 'teslim', 3, $5, $4, '2026-12-11T08:00:00Z', 'orn-itiraz-11', 'ORN-T-11', $6, $7, 'ORN bir parça eksik', $4, '2026-12-11T08:30:00Z', '2026-12-11T08:00:00Z')`,
        [k1, k2, urunNo, yoneticiId, h, id, isEmriId]);
      for (const t of ['stok_hareketi', 'stok_teslim']) await o().sahip.sorgu(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
      const satirlar = await kaynakSatirlari('yonetici', id, /^(rk|rb|ri|ti)\d/);
      const kisi = 'Deneme Yönetici';
      assert.deepEqual(satirlar.map((x) => [x.asama, x.islem, x.neden, x.kart?.no, x.ureten?.ad, x.adim?.opNo]), [
        ['emir', 'Refakat kartı açıldı', '10 adet', `${no}-P1`, kisi, undefined],
        ['emir', 'Refakat kartı ayrıldı', `4 adet · ${no}-P1 kartından`, `${no}-P2`, kisi, undefined],
        ['emir', 'Refakat kartı açıldı', '6 adet', 'ORN-LOT-11', kisi, undefined],
        ['emir', 'Refakat kartı ayrıldı', '1 adet · ORN-LOT-11 kartından · kaliteye ayrıldı', 'ORN-LOT-11-K1', kisi, undefined],
        ['emir', 'Refakat kartı birleşti', `4 adet · ${no}-P1 kartına`, `${no}-P2`, undefined, undefined],
        ['emir', 'Refakat kartı iptal edildi', '10 adet', `${no}-P1`, kisi, undefined],
        ['malzeme', 'Teslime itiraz edildi', 'ORN bir parça eksik', undefined, kisi, 10],
      ]);
    });

    test('5425-20 (5415): fasona gidecek parçanın bırakılması ve deponun teslim alması emrin kayıtlarındadır; operasyonu, adedi, yeri ve refakat kartı yazar', async () => {
      const { id, isEmriId } = await tekAdimliEmir();
      const lot = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, 'ORN-LOT-20') RETURNING id::int AS id", [urunNo, id, yoneticiId]))!.id;
      await o().sahip.sorgu("INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, lot_no, acan_kisi_id, adet, parti_id) VALUES ($1, 1, $2, 'ORN-LOT-20', $3, 6, $4)", [id, urunNo, yoneticiId, lot]);
      const k1 = await o().sahip.tek<{ id: number; ad: string }>('SELECT id, COALESCE(ad, kod) AS ad FROM stok_konum ORDER BY id LIMIT 1');
      const devir = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO stok_fason_devri (birakma_kimligi, sira, konum_id, malzeme_id, parti_id, uretim_emri_id, is_emri_id, op_no, miktar, isin_payi, birim_miktar, hareket_sirasi, kisi_id, zaman)
         VALUES ('orn-devir-20', 1, $1, $2, $3, $4, $5, 10, 6, 6, '1', 0, $6, '2026-12-11T06:00:00Z') RETURNING id`, [k1!.id, urunNo, lot, id, isEmriId, yoneticiId]))!.id;
      await o().sahip.sorgu(
        `INSERT INTO stok_fason_devri_olayi (devir_id, tur, miktar, eksik_miktar, neden, kaynak_kimligi, hareket_sirasi, kisi_id, zaman) VALUES
           ($1, 'alindi', 4, 1, 'ORN yerinde yok', 'orn-olay-20a', 0, $2, '2026-12-11T07:00:00Z'), ($1, 'geri_cekildi', 1, NULL, NULL, 'orn-olay-20b', 0, $2, '2026-12-11T08:00:00Z')`, [devir, yoneticiId]);
      const satirlar = await kaynakSatirlari('yonetici', id, /^f[bo]\d/);
      assert.deepEqual(satirlar.map((x) => [x.asama, x.islem, x.adim?.opNo, x.cikan, x.nereden?.ad, x.nereye?.ad, x.neden, x.kart?.no, x.stokDuzelt, x.emirsiz]), [
        ['fason', 'Çıkış alanına bırakıldı', 10, 6, k1!.ad, 'Çıkış alanı', null, 'ORN-LOT-20', undefined, undefined],
        ['fason', 'Depo teslim aldı', 10, 4, k1!.ad, undefined, '1 adet eksik: ORN yerinde yok', 'ORN-LOT-20', undefined, undefined],
        ['fason', 'Bırakma geri çekildi', 10, 1, k1!.ad, undefined, null, 'ORN-LOT-20', undefined, undefined],
      ]);
      assert.deepEqual((await csv('yonetici', '')).filter((x) => x.emir?.id === id && /^f[bo]\d/.test(x.id)).map((x) => x.id).reverse(), satirlar.map((x) => x.id));
    });

    test('5425-12 (Risk Ş1): sevke hazır, listeden çıkarma ve teslim yalnız sevkiyatı okuyana gelir; bölünen kalem tek hazır satırıdır; müşteri ve araç yazmaz', async () => {
      const { id } = await tekAdimliEmir();
      const nokta = (await o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('ORN Gizli Nokta', 'diger', 39.9, 32.8) RETURNING id"))!.id;
      const is = async (belgeNo: string | null, durum: string) => (await o().sahip.tek<{ id: number }>(
        "INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, belge_no, durum, durum_zamani, sonuc_kisi_id) VALUES ('2026-12-12', '2026-12-12', 'teslimat', $1, $2, $3, '2026-12-12T09:00:00Z', $4) RETURNING id",
        [nokta, belgeNo, durum, yoneticiId]))!.id;
      for (const t of ['sevkiyat_bekleyen']) await o().sahip.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
      const kalem = async (adet: string | null, x: Record<string, unknown> = {}) => {
        const y = { kaynak: 'urun', yon: 'gidis', uretim_emri_id: id, malzeme_no: urunNo, adet, hazir_zamani: '2026-12-12T06:00:00Z', ...x };
        return (await o().sahip.tek<{ id: number }>(`INSERT INTO sevkiyat_bekleyen (${Object.keys(y).join(', ')}) VALUES (${Object.keys(y).map((_, i) => `$${String(i + 1)}`).join(', ')}) RETURNING id`, Object.values(y)))!.id;
      };
      const ana = await kalem('6', { is_id: await is('ORN-IRS-12', 'tamamlandi') });
      await kalem('3', { ust_bekleyen_id: ana, is_id: await is(await emirNo(id), 'yolda') });
      await kalem('1.5', { ust_bekleyen_id: ana, kaldirildi: '2026-12-12T08:00:00Z', kaldiran_kisi_id: yoneticiId });
      await kalem('2', { ust_bekleyen_id: ana, hazir_zamani: '2026-12-12T07:00:00Z', serbest_zamani: '2026-12-12T07:10:00Z', tasima: 'firma', depo_zamani: '2026-12-12T09:30:00Z', depo_kisi_id: yoneticiId });
      await kalem(null, { ust_bekleyen_id: ana, hazir_zamani: '2026-12-12T07:45:00Z' });
      await o().sahip.sorgu('ALTER TABLE sevkiyat_bekleyen ENABLE TRIGGER USER');
      const satirlar = await kaynakSatirlari('yonetici', id, /^v[hkt]\d/);
      assert.deepEqual(satirlar.map((x) => [x.asama, x.islem, x.neden, x.ureten?.ad]), [
        ['stok', 'Sevke hazır', '10,5 adet', undefined], ['stok', 'Sevke hazır', '2 adet', undefined], ['stok', 'Sevk listesinden çıkarıldı', '1,5 adet', 'Deneme Yönetici'],
        ['stok', 'Teslim edildi', '6 adet · Belge ORN-IRS-12', 'Deneme Yönetici'], ['stok', 'Firma teslim aldı', '2 adet', 'Deneme Yönetici'],
      ]);
      assert.doesNotMatch(JSON.stringify(satirlar), /Gizli Nokta/);
      await yalnizAkis('sevksiz');
      const kapali = await akis('sevksiz', `?aralik=tumu&emirId=${String(id)}`);
      assert.deepEqual([kapali.asamalar.stok.toplam, kapali.satirlar.some((x) => /^v[hkt]\d/.test(x.id))], [0, false]);
    });

    test('5425-13: uygunsuzluğun açılışı, kararı ve kapanışı kayıt sürümlerinden gelir; kaynak emirle ya da numarayla bağlanır, silinen ve kalite okuyamayan görmez', async () => {
      const { id } = await tekAdimliEmir();
      const no = await emirNo(id);
      const baska = await tekAdimliEmir();
      const surum = async (kimlik: string, s: number, govde: Record<string, unknown> | null, an: string, son: boolean) => {
        if (son) await o().sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, surum, degistiren_id, degisti) VALUES ('ncr', $1, $2, $3, $4, $5)", [kimlik, govde === null ? null : JSON.stringify(govde), s, yoneticiId, an]);
        else await o().sahip.sorgu("INSERT INTO kalite_merkezi_belge_gecmisi (koleksiyon, kimlik, surum, govde, yazan_id, yazildi) VALUES ('ncr', $1, $2, $3, $4, $5)", [kimlik, s, JSON.stringify(govde), yoneticiId, an]);
      };
      const g = (x: Record<string, unknown>) => ({ durum: 'Açık', mrb: 'Karar bekliyor', mrbGerekce: '', emir: '', tanim: 'ORN', ...x });
      const [bagli, numarali] = [{ no: 'NCR-ORN-1', kaynakEmirId: id }, { no: 'NCR-ORN-2', emir: no }];
      await surum('orn-n1', 900001, g(bagli), '2026-12-13T06:00:00Z', false);
      await surum('orn-n1', 900002, g({ ...bagli, sorumlu: 'ORN' }), '2026-12-13T06:10:00Z', false);
      await surum('orn-n1', 900003, g({ ...bagli, mrb: 'Yeniden işle', mrbGerekce: 'ORN çapak' }), '2026-12-13T06:20:00Z', false);
      await surum('orn-n1', 900004, g({ ...bagli, mrb: 'Yeniden işle', mrbGerekce: 'ORN çapak', durum: 'Kapalı' }), '2026-12-13T06:40:00Z', true);
      await surum('orn-n2', 900005, g(numarali), '2026-12-13T06:05:00Z', false);
      await surum('orn-n2', 900006, g({ ...numarali, mrb: 'Hurda', durum: 'Kapalı' }), '2026-12-13T06:30:00Z', true);
      await surum('orn-n3', 900007, g({ no: 'NCR-ORN-3', kaynakEmirId: baska.id, emir: no }), '2026-12-13T06:00:00Z', true);
      await surum('orn-n4', 900008, g({ no: 'NCR-ORN-4', kaynakEmirId: id }), '2026-12-13T06:00:00Z', false);
      await surum('orn-n4', 900009, null, '2026-12-13T06:50:00Z', true);
      await surum('orn-n5', 900010, g({ no: 'NCR-ORN-5', emir: 'ORN-CORE-DE-YOK' }), '2026-12-13T06:00:00Z', true);
      const satirlar = await kaynakSatirlari('yonetici', id, /^uygunsuzluk/);
      assert.deepEqual(satirlar.map((x) => [x.asama, x.islem, x.neden, x.ureten?.ad]), [
        ['kalite', 'Uygunsuzluk açıldı', 'NCR-ORN-1', 'Deneme Yönetici'], ['kalite', 'Uygunsuzluk açıldı', 'NCR-ORN-2', 'Deneme Yönetici'],
        ['kalite', 'Uygunsuzluk kararı', 'NCR-ORN-1 · Yeniden işle · ORN çapak', 'Deneme Yönetici'], ['kalite', 'Uygunsuzluk kararı', 'NCR-ORN-2 · Hurda', 'Deneme Yönetici'],
        ['kalite', 'Uygunsuzluk kapandı', 'NCR-ORN-1 · Yeniden işle', 'Deneme Yönetici'],
      ]);
      const genel = (await csv('yonetici', '')).filter((x) => /^uygunsuzluk.*orn-n/.test(x.id));
      assert.deepEqual([genel.filter((x) => x.emir?.id === id).length, genel.filter((x) => x.emir?.id === baska.id).map((x) => x.neden), genel.length], [5, ['NCR-ORN-3'], 6]);
      await yalnizAkis('kalitesiz');
      const kapali = await akis('kalitesiz', `?aralik=tumu&emirId=${String(id)}`);
      assert.deepEqual([kapali.asamalar.kalite.toplam, kapali.satirlar.some((x) => x.id.startsWith('uygunsuzluk'))], [0, false]);
    });

    test('5425-8 (U4): emrin lotunun depodaki hareketi emir numarası taşımasa da emrin kayıtlarındadır; stok okuyamayana gelmez ve sayılmaz', async () => {
      const { id } = await tekAdimliEmir();
      const depo = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'depo_zemini' ORDER BY id LIMIT 1"))!.id;
      const lot = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, 'ORN-5425-D') RETURNING id::int AS id", [urunNo, id, yoneticiId]))!.id;
      // Fiş ve bakiye tetikleri burada sınanmaz; kayıt doğrudan yazılır.
      await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
      const h = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kisi_id, parti_id, parti_secimi, hedef_konum_id) VALUES ('sayim_fazla', $1, 1, $2, $3, 'kisi', $4) RETURNING id::int AS id",
        [urunNo, yoneticiId, lot, depo]))!.id;
      await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
      const oku = async (kim: string) => akis(kim, `?aralik=tumu&emirId=${String(id)}`);
      const gorulen = await oku('yonetici');
      assert.deepEqual(gorulen.satirlar.filter((x) => x.asama === 'stok').map((x) => [x.id, x.emir, x.emirsiz, x.stokDuzelt]), [[`sh${String(h)}`, null, true, undefined]]);
      assert.equal((await akis('yonetici', '?aralik=tumu')).satirlar.some((x) => x.id === `sh${String(h)}`), false, 'genel listede yoktur');
      const rol = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('orn_akisci', 'orn_akisci') RETURNING id"))!.id;
      await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri')", [rol]);
      await kisiEkle('akisci', 'orn_akisci');
      const gorulmeyen = await oku('akisci');
      assert.equal(gorulmeyen.asamalar.stok.toplam, 0);
      assert.ok(gorulmeyen.satirlar.length > 0 && gorulmeyen.satirlar.every((x) => x.emir?.id === id));
    });

    const bekleyenler = async (id: number) => (await akis('yonetici', `?aralik=tumu&emirId=${String(id)}`)).satirlar
      .filter((x) => x.id.startsWith('w')).reverse().map((x) => [x.islem, x.neden, x.sonuc]);
    const onayla = (id: number) => o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));

    test('5425-14 (K7): azaltılan karar bekleyen sayım eksilir, azaltma kendi satırıdır; karardan sonra bekleyen kalmaz', async () => {
      const bir = (await tekAdimliEmir()).id, iki = (await tekAdimliEmir()).id;
      for (const [id, adetler] of [[bir, [5, -2]], [iki, [3, 2, -4]]] as const) {
        assert.equal((await terminal(id, 'baslat')).durum, 200);
        for (const adet of adetler) assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet })).durum, 200);
      }
      assert.deepEqual(await bekleyenler(bir), [['Karar bekliyor', '5 adet, 2 adedi azaltıldı, 3 adedi bekliyor', 'bekliyor'], ['Bekleyen sayım azaltıldı', '2 adet', 'yazildi']]);
      assert.deepEqual(await bekleyenler(iki), [
        ['Karar bekliyor', '3 adet, 2 adedi azaltıldı, 1 adedi bekliyor', 'bekliyor'], ['Karar bekleyen sayım', '2 adet, tamamı azaltıldı', 'yazildi'],
        ['Bekleyen sayım azaltıldı', '4 adet', 'yazildi'],
      ]);
      for (const id of [bir, iki]) await onayla(id);
      assert.deepEqual((await bekleyenler(bir))[0], ['Karar bekleyen sayım', '5 adet, 2 adedi azaltıldı, kararı verildi', 'yazildi']);
      for (const id of [bir, iki]) assert.ok((await bekleyenler(id)).every((x) => x[2] === 'yazildi'), 'bekleyen kalmadı');
    });

    test('5425-17 (Test E1): iki kişi aynı adımda sayıp azaltınca her azaltma önce kendi sayımından, artanı ötekinden düşer; toplam defterle aynıdır', async () => {
      const { id, makineId } = await tekAdimliEmir();
      const ekip = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO ekip (kod, ad, istasyon_id) SELECT 'ORN5425', 'Örnek ekip', istasyon_id FROM makine WHERE id = $1 RETURNING id", [makineId]))!.id;
      await o().sahip.sorgu('INSERT INTO ekip_uye (ekip_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date, 10)', [ekip, kullanicilar.get('operator_iki')!.id]);
      const say = (kim: string, adet: number) => o().vt.tx((db) => emirSayim(db, kullanicilar.get(kim)!, id, sayimGovdesi.parse({ tur: 'saglam', adet })));
      const defter = async () => (await o().sahip.tek<{ adet: number }>(
        "SELECT COALESCE(sum(adet), 0)::int AS adet FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'karar_bekliyor'", [id]))!.adet;
      assert.equal((await terminal(id, 'baslat')).durum, 200);
      await o().vt.tx((db) => katil(db, kullanicilar.get('operator_iki')!, id));
      await say('operator', 3); await say('operator_iki', 4); await say('operator_iki', -2);
      assert.deepEqual((await bekleyenler(id)).map((x) => x[1]), ['3 adet', '4 adet, 2 adedi azaltıldı, 2 adedi bekliyor', '2 adet']);
      assert.equal(await defter(), 5);
      await say('operator', -4);
      assert.deepEqual((await bekleyenler(id)).map((x) => x[1]), ['3 adet, tamamı azaltıldı', '4 adet, 3 adedi azaltıldı, 1 adedi bekliyor', '2 adet', '4 adet']);
      assert.equal(await defter(), 1);
    });

    test('5425-15 (K7): karardan önce öteki karta taşınan parça ikinci kez sayılmaz', async () => {
      const { id } = await tekAdimliEmir();
      assert.equal((await terminal(id, 'baslat')).durum, 200);
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 5 })).durum, 200);
      const kart = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, lot_no, acan_kisi_id) VALUES ($1, 92, $2, 'ORN-5425-N', $3) RETURNING id", [id, urunNo, yoneticiId]))!.id;
      await o().sahip.sorgu(
        `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id, refakat_partisi_id, karar_veren_kisi_id, karar_zamani, makine_id)
         SELECT s.emir_id, s.kisi_id, s.istasyon_id, 'karar_bekliyor', x.adet, true, s.zaman, s.is_emri_id, x.kart, $2, now(), s.makine_id
           FROM uretim_sayimi s, (VALUES (-2, NULL::int), (2, $3::int)) x (adet, kart) WHERE s.emir_id = $1 AND s.tur = 'karar_bekliyor'`, [id, yoneticiId, kart]);
      assert.deepEqual(await bekleyenler(id), [['Karar bekliyor', '5 adet', 'bekliyor']]);
      await onayla(id);
      assert.deepEqual(await bekleyenler(id), [['Karar bekleyen sayım', '5 adet, kararı verildi', 'yazildi']]);
    });

    test('5425-16 (K4): emrin lotu başka emirde ya da hatalı parçanın kolunda harcanınca satır onlarındır; lotun mal kabulü "Lotun tamamı" der', async () => {
      const [a, b, kol] = [(await tekAdimliEmir()).id, await tekAdimliEmir(), await tekAdimliEmir()];
      await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [kol.id, a]);
      const lotAc = async (emir: number | null, no: string) => (await o().sahip.tek<{ id: number }>(
        'INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id::int AS id', [urunNo, emir, yoneticiId, no]))!.id;
      const lot = await lotAc(a, 'ORN-5425-A'), hammadde = await lotAc(null, 'ORN-5425-H');
      const depo = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'depo_zemini' ORDER BY id LIMIT 1"))!.id;
      const sarf = async (lotu: number, emir: number, adimi: number | null) => (await o().sahip.tek<{ id: number }>(
        `INSERT INTO stok_hareketi (tur, cikis_nedeni, malzeme_id, miktar, kisi_id, parti_id, parti_secimi, kaynak_konum_id, uretim_emri_id, is_emri_id)
         VALUES ('cikis', 'uretime_sarf', $1, 1, $2, $3, 'kisi', $4, $5, $6) RETURNING id::int AS id`, [urunNo, yoneticiId, lotu, depo, emir, adimi]))!.id;
      const adimi = async (id: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [id]))!.id;
      await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
      const kabul = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO stok_hareketi (tur, giris_kaynagi, malzeme_id, miktar, kisi_id, parti_id, parti_secimi, hedef_konum_id)
         VALUES ('giris', 'mal_kabul', $1, 100, $2, $3, 'kisi', $4) RETURNING id::int AS id`, [urunNo, yoneticiId, hammadde, depo]))!.id;
      const kendi = await sarf(hammadde, a, await adimi(a)), baska = await sarf(lot, b.id, await adimi(b.id)), kolun = await sarf(lot, kol.id, await adimi(kol.id));
      await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
      const stoklar = async (id: number) => (await akis('yonetici', `?aralik=tumu&emirId=${String(id)}`)).satirlar.filter((x) => x.asama === 'stok').map((x) => x.id).sort();
      assert.deepEqual(await stoklar(a), [`sh${String(kabul)}`, `sh${String(kendi)}`].sort());
      assert.deepEqual([await stoklar(b.id), await stoklar(kol.id)], [[`sh${String(baska)}`], [`sh${String(kolun)}`]]);
      const satir = (await akis('yonetici', `?aralik=tumu&emirId=${String(a)}`)).satirlar.find((x) => x.id === `sh${String(kabul)}`)!;
      assert.deepEqual([satir.neden, satir.giren?.miktar, satir.saglam, satir.hurda], ['Lotun tamamı', '100.000', null, null]);
    });

    test('5425-19 (Test G3): genel listede her satırın kimliği tektir; termin kararı ile iptal edilen teslim aynı numarayı taşısa da', async () => {
      const kimlikler = (await csv('yonetici', '')).map((x) => x.id);
      for (const tur of [/^te\d/, /^tk\d/]) assert.ok(kimlikler.some((x) => tur.test(x)), `${String(tur)} satırı veride var`);
      assert.deepEqual(kimlikler.filter((x, i) => kimlikler.indexOf(x) !== i), []);
    });
  });
});
