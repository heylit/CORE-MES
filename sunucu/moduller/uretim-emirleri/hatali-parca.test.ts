import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uretimEmirleriBaglari } from '../../kablolama/uretim-emirleri.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { adimliEmirCevabi, hataliCevabi, hataliListeCevabi, kapanislarSorgusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimDurumuCevabi, AdimliEmirAyrintisi, HataliCevabi, ReworkAdimiGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ELLE_GECIS_KURALLARI, GECIS_DEFTERI_KURALLARI } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { acikEmir, adimUretimBilgileri, adimUretimBilgisi, dalBasiKalani, emirBaslat, emirBitir, emirDugumleri, emirIsaretleri, emirSayim, hataliKolTekrarlari, isEmriKaynagiYaz, kararliSayimiSonuclandir, makineSayimAnlari, planPaylariCozucusu, planlanacakIsEmirleri, sahaAtamasiCozucusu, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hataliKarariVer, hataliKaydet, hataliKaydiIptal, karantinaCozucusuKaydet, karantinaKarariCozucusuKaydet } from './hatali-parca.ts';
import { hurdaSayimDinle, lotluSayimCozucusuKaydet, lotSoyuCozucusuKaydet, saglamSayimDinle } from './sayim-olayi.ts';
import { LOTTA_SAYILMIS_YOK } from './lot-siniri-kurallar.ts';
import { hurdaSayimiYansitUyarili } from '../stok/disari.ts';
import { elleHareketSecenekleri } from './elle-hareket.ts';
import { adimaGiren, adimlariKoy, birlesmePlani, bolmeDurumu, fasonGidis, isEmirleriniYenile, kilitliEmriBol, partiKomutuReddi, partileriBirlestir, partiyiBol, reworkAdimiYaz } from './is-emri-servis.ts';
import { bekleyenHatalilar, emirKapat, kapanis, kapanisGeriAc, kapanislar, kapanisMuafTut, kapanisOnayla } from './kapanis.ts';
import { haftaninSayimi } from './haftalik-rapor/sorgular.ts';
import { bitisiGeriAl, emrinIlerlemesi } from './servis.ts';
import { uretimGirisiEmirleri } from './uretim-girisi-okumasi.ts';
import { isEmirleriGetir, operasyonuBekleyenKollar, ustEmirBul } from './sorgular.ts';
import {
  ADIM_ACIK_DEGIL, BIRLESME_BEKLENIYOR, BIRLESME_GELMEDI, eldekiAdet, GERI_AL_KAPANIS_ONAYLI, geriAlTamam, HEDEF_ASIMI_AYARI, hedefAsimiIhlali, HATALI_ADET, HATALI_EMIR_DURDU, HATALI_KALITE_ADIMI, HATALI_KARAR_VERILMIS, HATALI_NEDEN_YOK, HATALI_SAYILMAMIS, KAPSAM_DISI, KOL_ONCEKI_BITMEDI, REWORK_KARARSIZ, SARTLI_KABUL_NOTSUZ, SAYIM_KATILIMSIZ,
  KALITE_KARARI_BEKLENIYOR, KAPANIS_ANA_EMIRLE, KAPAT_DURMADI,
} from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('uretim-emirleri hatalı parça (1034, 1036 a, 4 a; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let kaliteIst = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kullanicilar.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  const red = async (is: Promise<unknown>, ileti: string): Promise<void> => {
    await assert.rejects(is, (h: unknown) => h instanceof UygulamaHatasi && h.message === ileti);
  };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function istasyon(tip = 'talasli'): Promise<{ ist: number; makine: number }> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`HPM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`HPI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id, tip]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`HPMK${sayac}`, 'Tezgah', ist]))!.id;
    return { ist, makine };
  }

  const adim = (sira: number, makine: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (adet: number, makineler: number[]): Promise<{ id: number; adimlar: number[] }> => {
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: makineler.map((m, i) => adim(i + 1, m)), projeId,
    }));
    return { id: r.uretimEmriId, adimlar: r.isEmriIdleri };
  };
  const ayrinti = async (id: number): Promise<AdimliEmirAyrintisi> => {
    const c = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return adimliEmirCevabi.parse(c.govde).emir as AdimliEmirAyrintisi;
  };
  const op = (): Kullanici => kim('operator');
  const adimlari = async (id: number) => (await o().sahip.sorgu<{ id: number; op: number; tur: string; durum: string; saglam: number | null; ist: number | null; bag: string }>(
    `SELECT id, op_no AS op, tur, durum, saglam_adet AS saglam, istasyon_id AS ist, bagimlilik AS bag FROM uretim_emirleri_is_emri
      WHERE uretim_emri_id = $1 ORDER BY sira`, [id]));
  const hatali = (id: number, govde: Record<string, unknown>) => istek<HataliCevabi>('operator', 'POST', `/uretim-emirleri/${id}/hatali`, govde);
  // İlk adımı bitirip ikinci adımı başlatır; ilk parça (327 a) onaylanır.
  async function ikinciAdimda(adet: number, makineler: number[]): Promise<{ id: number; adimlar: number[] }> {
    const e = await ac(adet, makineler);
    await tx((db) => emirBaslat(db, op(), e.id));
    await tx((db) => emirSayim(db, op(), e.id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, e.id, 'onay'));
    await tx((db) => emirSayim(db, op(), e.id, { tur: 'saglam', adet: adet - 1 }));
    await tx((db) => emirBitir(db, op(), e.id));
    await tx((db) => emirBaslat(db, op(), e.id));
    return e;
  }
  const rework = (surum: number, makine: number): ReworkAdimiGovdesi => ({
    ad: 'Takım izi giderme', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, surum,
  });

  // 4303: çok katmanlı emir: alt düğüm 0.1 (OP 10, 20; ALT rotasında 10, 20), kök OP 30. Patlatma deneme satırıdır.
  async function acKatmanli(adet: number, makineler: [number, number, number]): Promise<{ id: number; adimlar: number[]; alt: number }> {
    sayac += 1;
    const alt = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'yarimamul', 'HP-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`hp-dnm-a${sayac}`, 100 + sayac, JSON.stringify({ id: `hp-dnm-a${sayac}`, com: { ad: 'Deneme alt parça' } }), yoneticiId]))!.no;
    const patlatmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_patlatma (kok_malzeme_id, kok_rota_revizyonu_id, ozet, kisi_id) VALUES ($1, $2, $3, $4) RETURNING id", [urunNo, rev, `hp-${sayac}`, yoneticiId]))!.id;
    const bekle = (opNo: number) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null });
    const d = (ad: string, malzemeNo: number, kaynakOpNo: number) => ({ dugum: { ad, malzemeNo, kaynakOpNo, birimCarpani: '1' } });
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, projeId, patlatmaId, isEmirleri: [
        { ...adim(1, makineler[0]), dal: 'K1', adetCarpani: 1, onculler: [], ...d('0.1', alt, 10) },
        { ...adim(2, makineler[1]), dal: 'K1', adetCarpani: 1, onculler: [bekle(10)], ...d('0.1', alt, 20) },
        { ...adim(3, makineler[2]), onculler: [bekle(20)], ...d('0', urunNo, 10) },
      ],
    }));
    return { id: r.uretimEmriId, adimlar: r.isEmriIdleri, alt };
  }
  const dugumleri = async (id: number) => (await o().sahip.sorgu<{ op: number; tur: string; dugum: string | null; malzeme: number | null; kaynak: number | null; carpan: string | null }>(
    `SELECT op_no AS op, tur, dugum, dugum_malzeme_id AS malzeme, kaynak_op_no AS kaynak, birim_carpani::text AS carpan FROM uretim_emirleri_is_emri
      WHERE uretim_emri_id = $1 ORDER BY sira`, [id]));
  const sonlar = async (id: number): Promise<number[]> => [...(await tx((db) => emirDugumleri(db, id)))].filter(([, x]) => x.dugumSonu).map(([op]) => op);
  // İlk adım sağlam biter (ilk parça onaylı), ikinci adım başlar.
  async function ikinciAdimaGec(id: number, adet: number): Promise<void> {
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    if (adet > 1) await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: adet - 1 }));
    await tx((db) => emirBitir(db, op(), id));
    await tx((db) => emirBaslat(db, op(), id));
  }

  before(async () => {
    ortam = await testVeritabaniKur('uretim_hatali_parca');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.HATALI', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HP-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('HP-TK', 'Deneme takım kırılması', 900), ('HP-PAS', 'Deneme pasif', 901)");
    await ortam.sahip.sorgu("UPDATE hurda_nedeni SET aktif = false WHERE kod = 'HP-PAS'");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HP-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('hp-dnm-1', 'mamul', 'HP-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'hp-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    kaliteIst = (await istasyon('kalite')).ist;
  });
  after(async () => { planPaylariCozucusu(null); sahaAtamasiCozucusu(null); await ortam?.kaldir(); });

  test('kol: hatalı adet kola ayrılır, kalite adımı terminalden başlamaz, rework kararıyla planlama ikinci adımı doldurur', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id, adimlar: [, ie2] } = await ikinciAdimda(10, [a.makine, b.makine, c.makine]);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 3 }));
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_adayi (is_emri_id, makine_id) VALUES ($1, $2)', [ie2, a.makine]);

    const cevap = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2, aciklama: 'uç kırıldı' });
    assert.equal(cevap.durum, 200, JSON.stringify(cevap.govde));
    const h = hataliCevabi.parse(cevap.govde);
    assert.equal(h.kolAcildi, true);
    assert.equal(h.karantinaLotu, null, '4620 D5c: üretim lotu olmayan işte -K doğmaz');
    assert.notEqual(h.hedefEmir.id, id);
    const kol = await o().sahip.tek<{ adet: number; ust: number; birlesme: number; ist: number | null }>(
      'SELECT adet, ust_emir_id AS ust, birlesme_op_no AS birlesme, istasyon_id AS ist FROM uretim_emri WHERE id = $1', [h.hedefEmir.id]);
    assert.deepEqual(kol, { adet: 2, ust: id, birlesme: 30, ist: kaliteIst }, 'kol sonraki adımda (OP 30) katılır, kalite istasyonunda bekler');
    assert.deepEqual([await patlatmasi(h.hedefEmir.id), ...(await dugumleri(h.hedefEmir.id)).map((x) => x.dugum)], [null, null, null, null], '4304: tek katmanlı kol patlatmasız, düğümsüz');
    assert.equal((await o().sahip.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [id]))?.adet, 8);
    const kolAdimlari = await adimlari(h.hedefEmir.id);
    assert.deepEqual(kolAdimlari.map((x) => [x.op, x.tur, x.durum, x.ist]), [[15, 'ek', 'bekliyor', kaliteIst], [16, 'rework', 'bekliyor', null], [20, 'rota', 'bekliyor', b.ist]], '4722: tekrar adımı hatalı adımın istasyonunda');
    assert.deepEqual(await o().sahip.sorgu('SELECT a.makine_id AS m FROM uretim_emirleri_is_emri_adayi a JOIN uretim_emirleri_is_emri i ON i.id = a.is_emri_id WHERE i.uretim_emri_id = $1', [h.hedefEmir.id]), [],
      '4722: makinesi seçilmemiş işin adayı yoktur, istasyonun her makinesi yapar');
    const [kalite, rw] = kolAdimlari as unknown as [{ id: number }, { id: number }];
    assert.deepEqual((await adimlari(id)).map((x) => [x.id === ie2, x.durum]), [[false, 'tamam'], [true, 'calisiyor'], [false, 'bekliyor']], 'ana partinin adımı sürer');
    // 1188: hatalı giriş adımın sayacındadır; kola ayrılan adet adıma girenden düştüğü için eksik iki kez düşmez (10 - 2 kola - 3 sağlam).
    assert.equal((await ayrinti(id)).isEmirleri.find((i) => i.id === ie2)?.eksik, 5);
    const sayimi = async () => (await ayrinti(id)).isEmirleri.find((i) => i.id === ie2)?.sayim;
    assert.deepEqual(await sayimi(), { saglam: 3, hurda: 0, red: 0, hatali: 2, kalitede: 2 }, '4694: kararı bekleyen hatalı ayrı sayılır');
    const izleme = await tx((db) => acikEmir(db, id));
    assert.deepEqual(izleme?.acikAdimlar?.map((x) => [x.isEmriId, x.hataliAdet]), [[ie2, 2]]);

    const statusu = async () => (await istek<AdimDurumuCevabi>('planlama_proje', 'GET', `/adimli-emirler/${h.hedefEmir.id}/adim-durumu`)).govde.adimlar.find((x) => x.isEmriId === kalite.id);
    const bekleyen = await statusu();
    assert.deepEqual([bekleyen?.sistemStatusu, bekleyen?.nedenler], ['beklemede', [KALITE_KARARI_BEKLENIYOR]], '4694: kararı bekleyen kalite adımı "Başlayabilir" görünmez');
    await red(tx((db) => emirBaslat(db, op(), h.hedefEmir.id)), HATALI_KALITE_ADIMI);
    const ilkSurum = (await ayrinti(h.hedefEmir.id)).surum;
    await red(tx((db) => reworkAdimiYaz(db, kim('planlama_proje'), h.hedefEmir.id, rw.id, rework(ilkSurum, a.makine))), REWORK_KARARSIZ);
    const liste = await istek('planlama_proje', 'GET', '/hatali-parcalar?acik=1');
    assert.equal(liste.durum, 200, JSON.stringify(liste.govde));
    const acik = hataliListeCevabi.parse(liste.govde).kayitlar.find((k) => k.id === h.kayitId);
    // 4870: terminaldeki kişi yalnız bir emrin kayıtlarını okur; bütün liste kapalıdır.
    const emrinki = await istek('operator', 'GET', `/hatali-parcalar?emirId=${String(id)}`);
    assert.deepEqual([emrinki.durum, hataliListeCevabi.parse(emrinki.govde).kayitlar.map((k) => k.id)], [200, [h.kayitId]]);
    for (const yol of ['/hatali-parcalar', '/hatali-parcalar?acik=1']) assert.equal((await istek('operator', 'GET', yol)).durum, 403, yol);
    assert.deepEqual([acik?.adet, acik?.hurdaNedeni.kod, acik?.isEmri.opNo, acik?.kisi.id, acik?.karar], [2, 'HP-TK', 20, op().id, null]);

    await red(tx((db) => hataliKarariVer(db, op(), h.kayitId, { karar: 'rework', not: null, ncrKimlik: null })), 'Bu işlem için yetkiniz yok.');
    const karar = await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'rework', not: 'sökülüp yeniden işlenir', ncrKimlik: 'ncr-1' }));
    assert.deepEqual([karar.kayit.karar, karar.kayit.kararKisi?.id, karar.kayit.ncrKimlik], ['rework', yoneticiId, 'ncr-1']);
    assert.equal((await statusu())?.sistemStatusu, 'bitti');
    assert.deepEqual(await sayimi(), { saglam: 3, hurda: 0, red: 0, hatali: 2, kalitede: 0 }, '4694: karardan sonra kalitede bekleyen yok, hatalı toplamı kalır');
    assert.deepEqual((await adimlari(h.hedefEmir.id)).map((x) => [x.op, x.durum, x.saglam]), [[15, 'tamam', 2], [16, 'bekliyor', null], [20, 'bekliyor', null]]);
    await red(tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'hurda', not: null, ncrKimlik: null })), HATALI_KARAR_VERILMIS);

    const surum = (await ayrinti(h.hedefEmir.id)).surum;
    const yaz = await istek('planlama_proje', 'POST', `/adimli-emirler/${h.hedefEmir.id}/is-emirleri/${rw.id}/rework-adimi`, rework(surum, a.makine));
    assert.equal(yaz.durum, 200, JSON.stringify(yaz.govde));
    const doldu = (await ayrinti(h.hedefEmir.id)).isEmirleri.find((i) => i.id === rw.id);
    assert.deepEqual([doldu?.ad, doldu?.opNo, doldu?.tur], ['Takım izi giderme', 16, 'rework']);
    assert.equal((await o().sahip.tek<{ ist: number | null }>('SELECT istasyon_id AS ist FROM uretim_emri WHERE id = $1', [h.hedefEmir.id]))?.ist, a.ist);
    assert.equal(kalite.id > 0, true);
  });

  // 4694: karar kolu üste katar; adımların hedefi yalnız o adımda işlenecek adettir, sonraki adım kolun getirdiğini bekler.
  const hedefleri = async (id: number) => (await tx((db) => planlanacakIsEmirleri(db))).filter((i) => i.uretimEmriId === id).sort((x, y) => x.sira - y.sira).map((i) => [i.opNo, i.adimAdedi]);
  const bolmeDurumuOku = async (db: Db, id: number, sira: number) => bolmeDurumu(db, (await ustEmirBul(db, id))!, await isEmirleriGetir(db, [id]), sira);
  for (const [karar, sonraki] of [['hurda', 8], ['red', 8], ['kabul', 10]] as const) {
    test(`4694 ${karar}: hatalı parçanın adımı 8 hedefinde kalır, sonraki adım ${sonraki} bekler (ilk ve ikinci adımda)`, async () => {
      const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
      const karariVer = async (id: number): Promise<void> => {
        const h = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2, aciklama: null });
        assert.equal(h.durum, 200, JSON.stringify(h.govde));
        await tx((db) => hataliKarariVer(db, yonetici, h.govde.kayitId, { karar, not: null, ncrKimlik: null }));
      };
      const { id } = await ikinciAdimda(10, [a.makine, b.makine, c.makine]);
      await karariVer(id);
      assert.deepEqual(await hedefleri(id), [[20, 8], [30, sonraki]], 'ikinci adım sürüyor');
      const ilerleme = async (e: number) => (await tx((db) => emrinIlerlemesi(db, e, 10)))?.adimlar.map((x) => x.hedef);
      assert.deepEqual(await ilerleme(id), [10, 8, sonraki], 'ilerleme yüzdesi aynı hedefe bakar');
      const eksik = async (e: number, opNo: number) => (await ayrinti(e)).isEmirleri.find((i) => i.opNo === opNo)?.eksik;
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 3 }));
      assert.equal(await eksik(id, 20), 5, 'adıma giren 8: karar kolu katınca 10 olmaz');
      const fazla = await tx((db) => bolmeDurumuOku(db, id, 2));
      assert.equal(eldekiAdet(fazla, 2), 8, 'yeni hatalı ve bölme sınırı elde olandır');
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 5 }));
      await tx((db) => emirBitir(db, op(), id));
      assert.equal(await eksik(id, 30), sonraki, 'sonraki adıma sağlam ve kabul edilen girer');
      assert.deepEqual(await hedefleri(id), [[30, sonraki]], 'ikinci adım bitti');
      const op20 = (await ayrinti(id)).isEmirleri.find((i) => i.opNo === 20)!.id;
      await red(tx((db) => bitisiGeriAl(db, op().id, id, op20)), geriAlTamam(8));

      const ilk = await ac(10, [a.makine, b.makine, c.makine]);
      await tx((db) => emirBaslat(db, op(), ilk.id));
      await karariVer(ilk.id);
      assert.equal(eldekiAdet(await tx((db) => bolmeDurumuOku(db, ilk.id, 1)), 1), 8, 'öncülsüz adımda da elde kalan 8');
      assert.deepEqual(await hedefleri(ilk.id), [[10, 8], [20, sonraki], [30, sonraki]], 'ilk adımda hatalı');
      // Öncülsüz adımın sınırını okuyan yerler: terminal ("Hedefi aşan sayım" Durdurur iken), tezgâh ve elle giriş.
      const op10 = (await ayrinti(ilk.id)).isEmirleri.find((i) => i.opNo === 10)!.id;
      assert.equal(await tx((db) => dalBasiKalani(db, op10)), 8, 'tezgâhın yazabileceği kalan');
      const secenek = (await tx((db) => elleHareketSecenekleri(db))).emirler.find((e) => e.id === ilk.id)?.adimlar.find((x) => x.id === op10);
      assert.equal(secenek?.giren, 8, 'elle giriş seçeneği');
      await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, '"durdur"', $2) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger`, [HEDEF_ASIMI_AYARI, yoneticiId]);
      try {
        await red(tx((db) => emirSayim(db, op(), ilk.id, { tur: 'saglam', adet: 9 })), hedefAsimiIhlali(8, 9, 10));
        await tx((db) => emirSayim(db, op(), ilk.id, { tur: 'saglam', adet: 8 }));
      } finally {
        await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [HEDEF_ASIMI_AYARI]);
      }
    });
  }

  test('4722: depodan malzeme istemeyen tekrar adımı yalnız hatalı parçanın kolundadır; geri alınan kayıt ve emrin kendisine yazılan hatalı sayılmaz', async () => {
    const tekrarlar = async (...idler: number[]) => tx((db) => hataliKolTekrarlari(db, idler));
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id } = await ikinciAdimda(10, [a.makine, b.makine, c.makine]);
    const h = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2, aciklama: null })).govde);
    assert.deepEqual(await tekrarlar(id, h.hedefEmir.id), [{ emirId: h.hedefEmir.id, opNo: 20 }]);
    await tx((db) => hataliKaydiIptal(db, op().id, id, h.kayitId));
    assert.deepEqual(await tekrarlar(id, h.hedefEmir.id), []);

    const k = await ac(2, [a.makine, b.makine]);
    await tx((db) => emirBaslat(db, op(), k.id));
    const kok = hataliCevabi.parse((await hatali(k.id, { hurdaNedeniKodu: 'HP-TK', adet: 2, aciklama: null })).govde);
    assert.deepEqual([kok.kolAcildi, await tekrarlar(k.id)], [false, []]);
  });

  test('4694 geri alınan hatalı kaydı: hedef, giren ve elde kalan bölünmemiş emirdeki gibi 10', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id } = await ikinciAdimda(10, [a.makine, b.makine, c.makine]);
    const h = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2, aciklama: null });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.deepEqual(await hedefleri(id), [[20, 8], [30, 8]], 'karar beklerken: sonraki adım eldeki sağlam kadar');
    await tx((db) => hataliKaydiIptal(db, op().id, id, h.govde.kayitId));
    assert.deepEqual(await hedefleri(id), [[20, 10], [30, 10]]);
    assert.equal((await ayrinti(id)).isEmirleri.find((i) => i.opNo === 20)?.eksik, 10);
    assert.equal(eldekiAdet(await tx((db) => bolmeDurumuOku(db, id, 2)), 2), 10);
  });

  // 4735: kolun son adımında yeniden hatalı çıkan parçanın kolu, ilk kolun kardeşidir; ilk kolun katılacağı yerde ana emre katılır ve
  // sonraki operasyonu atlamaz. Emir 10, OP20'de 3 hatalı ve rework; kolun OP20 tekrarında 1'i yeniden hatalı.
  async function koldaYenidenHatali(reworkHurda = 0) {
    const m = [(await istasyon()).makine, (await istasyon()).makine, (await istasyon()).makine] as const;
    const { id } = await ikinciAdimda(10, [...m]);
    const h1 = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 3, aciklama: null })).govde);
    const kol = h1.hedefEmir.id;
    const makineVer = async (e: number) => {
      for (const i of (await adimlari(e)).filter((x) => x.durum === 'bekliyor')) await tx((db) => isEmriKaynagiYaz(db, yonetici, i.id, { tur: 'makine', id: m[1] }));
    };
    const yap = async (e: number, adet: number, hurda = 0): Promise<void> => {
      await tx((db) => emirBaslat(db, op(), e));
      await tx((db) => emirSayim(db, op(), e, { tur: 'saglam', adet }));
      if (hurda > 0) {
        const neden = (await o().sahip.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HP-TK'"))!.id;
        await tx((db) => emirSayim(db, op(), e, { tur: 'hurda', adet: hurda, hurdaNedeniId: neden }));
      }
      await tx((db) => emirBitir(db, op(), e));
    };
    await tx((db) => hataliKarariVer(db, yonetici, h1.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 7 }));
    await tx((db) => emirBitir(db, op(), id));
    await makineVer(kol);
    await yap(kol, 3 - reworkHurda, reworkHurda);
    await tx((db) => emirBaslat(db, op(), kol));
    const h2 = hataliCevabi.parse((await hatali(kol, { hurdaNedeniKodu: 'HP-TK', adet: 1, aciklama: null })).govde);
    const parti = async (e: number) => (await o().sahip.tek<{ ust: number; sira: number; birlesme: number | null; adet: number; birlesti: number | null }>(
      'SELECT ust_emir_id AS ust, bolunme_sira AS sira, birlesme_op_no AS birlesme, adet, birlestigi_emir_id AS birlesti FROM uretim_emri WHERE id = $1', [e]))!;
    const giren = async (e: number) => (await ayrinti(e)).isEmirleri.find((i) => i.opNo === 20)?.eksik;
    return { id, kol, kol2: h2.hedefEmir, kayit: h2.kayitId, makineVer, yap, parti, giren };
  }

  test('4735: rework kolunda yeniden hatalı parça ana emre kardeş kolla katılır; sonraki operasyon 10 ile yapılır', async () => {
    const x = await koldaYenidenHatali();
    assert.deepEqual(await x.parti(x.kol2.id), { ust: x.id, sira: 2, birlesme: 30, adet: 1, birlesti: null });
    assert.match(x.kol2.emirNo, /\/2$/);
    assert.equal((await x.parti(x.kol)).adet, 2);
    assert.equal(await x.giren(x.kol), 2, 'kolun tekrar adımına 3 girdi, 1 ayrıldı');
    assert.equal(eldekiAdet(await tx((db) => bolmeDurumuOku(db, x.kol, 3)), 3), 2);
    const tekilGiren = (e: number, sira: number) => tx(async (db) => { const hepsi = await isEmirleriGetir(db, [e]); return adimaGiren(db, e, hepsi, hepsi.find((i) => i.sira === sira)!); });
    assert.equal(await tekilGiren(x.kol, 3), 2, 'tek adım okuması da aynı sayıyı verir');
    assert.equal(await tekilGiren(x.id, 2), 7, 'ana emrin OP20 girdisinden 3 ayrıldı; ikinci kolun parçası ilk koldan çıktı, yeniden düşmez');
    await tx((db) => hataliKarariVer(db, yonetici, x.kayit, { karar: 'rework', not: null, ncrKimlik: null }));
    await tx((db) => emirSayim(db, op(), x.kol, { tur: 'saglam', adet: 2 }));
    await tx((db) => emirBitir(db, op(), x.kol));
    assert.equal((await x.parti(x.kol)).birlesti, x.id);
    assert.deepEqual(await hedefleri(x.id), [[30, 9]], 'rework sürerken eldeki sağlam');
    assert.match(String((await tx((db) => emirBaslat(db, op(), x.id))).uyari), /1 parça rework bekliyor/, 'OP30 ikinci kolu da bilir');
    await x.makineVer(x.kol2.id);
    await x.yap(x.kol2.id, 1);
    await x.yap(x.kol2.id, 1);
    assert.equal((await x.parti(x.kol2.id)).birlesti, x.id);
    assert.deepEqual(await hedefleri(x.id), [[30, 10]]);
    await tx((db) => emirSayim(db, op(), x.id, { tur: 'saglam', adet: 10 }));
    await tx((db) => emirBitir(db, op(), x.id));
    assert.deepEqual(await o().sahip.tek('SELECT durum, adet FROM uretim_emri WHERE id = $1', [x.id]), { durum: 'bitti', adet: 10 });
  });

  test('4735: rework hurdası çıkmış kolda kardeşe ayrılan parça elde kalandan düşer', async () => {
    const x = await koldaYenidenHatali(1);
    assert.equal((await x.parti(x.kol)).adet, 2);
    assert.equal(eldekiAdet(await tx((db) => bolmeDurumuOku(db, x.kol, 3)), 3), 1, 'rework 2 sağlam verdi, 1 kardeş kola gitti');
  });

  test('4735: kardeş kolda hurda ana emri 9 sağlamla sürdürür, kabul 10; operatörün geri alması parçayı ilk kola döndürür', async () => {
    for (const karar of ['hurda', 'kabul', 'iptal'] as const) {
      const x = await koldaYenidenHatali();
      if (karar === 'iptal') {
        await tx((db) => hataliKaydiIptal(db, op().id, x.kol, x.kayit));
        assert.deepEqual([(await x.parti(x.kol)).adet, await x.giren(x.kol)], [3, 3]);
      } else await tx((db) => hataliKarariVer(db, yonetici, x.kayit, { karar, not: null, ncrKimlik: null }));
      await tx((db) => emirSayim(db, op(), x.kol, { tur: 'saglam', adet: karar === 'iptal' ? 3 : 2 }));
      await tx((db) => emirBitir(db, op(), x.kol));
      assert.deepEqual(await hedefleri(x.id), [[30, karar === 'hurda' ? 9 : 10]], karar);
      assert.equal((await x.parti(x.id)).adet, 10, karar);
    }
  });

  // 4694-1 a: karar beklerken sonraki adımlar eldeki sağlamla yürür. Adımlar akışlı: bağımlı adımın başlaması 4697 ayarına bağlıdır.
  const akisli = (id: number, ...oplar: number[]) =>
    o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = ANY($2::int[])", [id, oplar]);
  const adimiYap = async (id: number, adet: number): Promise<void> => {
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet }));
    await tx((db) => emirBitir(db, op(), id));
  };
  const kolunOplari = async (kolId: number) => (await adimlari(kolId)).map((x) => [x.op, x.durum]);
  const birlesmeOpu = async (kolId: number) => (await ayrinti(kolId)).parti?.birlesmeOpNo;
  const kaymaKayitlari = async (kolId: number) => (await o().sahip.sorgu<{ kisi: number; govde: { eskiBirlesmeOpNo: number; yeniBirlesmeOpNo: number } }>(
    "SELECT kisi_id AS kisi, govde FROM denetim_kaydi WHERE yol = '/uretim-emirleri/birlesme-kaydi' AND (govde->>'kolEmirId')::int = $1 ORDER BY id", [kolId]))
    .map((r) => [r.kisi, r.govde.eskiBirlesmeOpNo, r.govde.yeniBirlesmeOpNo]);
  async function karariBekleyen(makineSayisi: number): Promise<{ id: number; kol: number; kayit: number }> {
    const makineler: number[] = [];
    for (let n = 0; n < makineSayisi; n += 1) makineler.push((await istasyon()).makine);
    const { id } = await ikinciAdimda(10, makineler);
    const h = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2, aciklama: null });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 8 }));
    await tx((db) => emirBitir(db, op(), id));
    return { id, kol: h.govde.hedefEmir.id, kayit: h.govde.kayitId };
  }

  test('4694-1 a: karar beklerken OP30 ve OP40 8 ile biter; birleşme OP40, sonra OP50 olur, kol aradaki adımları kendi yapar; kabulde katılır', async () => {
    const { id, kol, kayit } = await karariBekleyen(5);
    await akisli(id, 30, 40);
    assert.deepEqual(await hedefleri(id), [[30, 8], [40, 8], [50, 8]]);
    await adimiYap(id, 8);
    assert.equal(await birlesmeOpu(kol), 40);
    await adimiYap(id, 8);
    assert.equal(await birlesmeOpu(kol), 50, 'karar gecikirse yeniden kayar');
    assert.deepEqual(await kolunOplari(kol), [[15, 'bekliyor'], [16, 'bekliyor'], [20, 'bekliyor'], [30, 'bekliyor'], [40, 'bekliyor']]);
    assert.deepEqual(await kaymaKayitlari(kol), [[op().id, 30, 40], [op().id, 40, 50]], 'kim, hangi adımdan hangisine');
    assert.deepEqual(await hedefleri(id), [[50, 8]]);
    await tx((db) => hataliKarariVer(db, yonetici, kayit, { karar: 'kabul', not: null, ncrKimlik: null }));
    assert.deepEqual(await kolunOplari(kol), [[15, 'tamam'], [30, 'bekliyor'], [40, 'bekliyor']], 'kabul edilen parça hatalı adımı yinelemez, kaçırdığı adımları yapar');
    await adimiYap(kol, 2);
    await adimiYap(kol, 2);
    assert.deepEqual(await hedefleri(id), [[50, 10]], 'kol katıldı');
    const saglam = async (e: number, opNo: number) => (await adimlari(e)).find((x) => x.op === opNo)?.saglam;
    assert.deepEqual([await saglam(id, 30), await saglam(kol, 30)], [8, 2], 'OP30 iki kez sayılmaz');
    await adimiYap(id, 10);
    assert.equal(await saglam(id, 50), 10);
  });

  test('4694-1 a + 4697: bağımlı adımlar Uyarıyla geç ile başlar, 8 ile biter; birleşme her adımda bir sonrakine kayar', async () => {
    const { id, kol } = await karariBekleyen(5);
    try {
      await hataliGecisi('uyar');
      for (const hedef of [40, 50]) {
        assert.equal(hataliUyarisi((await tx((db) => emirBaslat(db, op(), id))).uyari), 'Önceki adımda 2 parça kalite kararı bekliyor; iş sağlam parçalarla başladı.');
        await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 8 }));
        const suren = (await tx((db) => isEmirleriGetir(db, [id]))).find((i) => i.opNo === hedef - 10)!;
        assert.equal(await tx((db) => partiKomutuReddi(db, suren.id, 'bitir')), null, 'terminal kaydından önceki soru da geçer');
        assert.equal(await birlesmeOpu(kol), hedef - 10, 'soru birleşmeyi kaydırmaz');
        await tx((db) => emirBitir(db, op(), id));
        assert.equal(await birlesmeOpu(kol), hedef);
      }
      assert.deepEqual(await hedefleri(id), [[50, 8]]);
    } finally {
      await hataliGecisi(null);
    }
  });

  test('4694-1 a: rework kararında kol tekrarı ve kaçırdığı adımı sırayla yapar', async () => {
    const { id, kol, kayit } = await karariBekleyen(4);
    await akisli(id, 30);
    await tx((db) => hataliKarariVer(db, yonetici, kayit, { karar: 'rework', not: null, ncrKimlik: null }));
    assert.deepEqual(await hedefleri(id), [[30, 8], [40, 8]], 'rework sürerken de sonraki adım eldeki sağlam kadar');
    await adimiYap(id, 8);
    assert.deepEqual([await birlesmeOpu(kol), await kolunOplari(kol)], [40, [[15, 'tamam'], [16, 'bekliyor'], [20, 'bekliyor'], [30, 'bekliyor']]]);
  });

  test('4694-1 a: öncül listeli doğrusal rotada kola eklenen adım kolun kendi adımını bekler (dal başı olmaz)', async () => {
    const bekle = (opNo: number) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null });
    const makineler: number[] = [];
    for (let n = 0; n < 4; n += 1) makineler.push((await istasyon()).makine);
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, projeId,
      isEmirleri: makineler.map((m, i) => ({ ...adim(i + 1, m), onculler: i === 0 ? [] : [bekle(i * 10)] })),
    }));
    const id = r.uretimEmriId;
    await akisli(id, 30);
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 9 }));
    await tx((db) => emirBitir(db, op(), id));
    await tx((db) => emirBaslat(db, op(), id));
    const h = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2, aciklama: null });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 8 }));
    await tx((db) => emirBitir(db, op(), id));
    await adimiYap(id, 8);
    const kol = h.govde.hedefEmir.id;
    assert.equal(await birlesmeOpu(kol), 40);
    const kolAdimi = new Map((await tx((db) => isEmirleriGetir(db, [kol]))).map((i) => [i.opNo, i]));
    assert.deepEqual(kolAdimi.get(30)?.onculler?.map((x) => x.id), [kolAdimi.get(20)?.id]);
  });

  // saat-serbest: karar anını sunucu yazar.
  const buSaat = async () => (await tx((db) => haftaninSayimi(db, new Date(Date.now() - 3_600_000), new Date(Date.now() + 3_600_000), []))).hurda;
  test('4694-1 a: kaymadan sonra hurda ve red kolun bütün açık adımlarını kapatır; emir 8 ile sürer', async () => {
    for (const karar of ['hurda', 'red'] as const) {
      const { id, kol, kayit } = await karariBekleyen(4);
      await akisli(id, 30);
      await adimiYap(id, 8);
      assert.equal(await birlesmeOpu(kol), 40);
      const once = await buSaat();
      await tx((db) => hataliKarariVer(db, yonetici, kayit, { karar, not: null, ncrKimlik: null }));
      // 4924 D3: hurda kararı verildiği anın haftasına girer, red girmez.
      assert.deepEqual([(await buSaat()) - once], [karar === 'hurda' ? 2 : 0], karar);
      assert.deepEqual(await kolunOplari(kol), [[15, 'tamam']], karar);
      assert.deepEqual(await hedefleri(id), [[40, 8]], karar);
    }
  });

  // 5439: son adım sağlam parçalar sayılınca biter; emir hatalı parça sonuçlanana kadar açıktır.
  const bekleyen = async (id: number) => (await tx((db) => bekleyenHatalilar(db, [id]))).get(id);
  const listede = async (asama: 'acik' | 'tamam', ...idler: number[]) => (await tx((db) => kapanislar(db, kapanislarSorgusu.parse({ boyut: 100, ...(asama === 'tamam' ? { asama } : {}) })))).satirlar
    .filter((x) => idler.includes(x.uretimEmriId)).map((x) => [x.uretimEmriId, x.adet]);
  const sonAdimiBitir = async (id: number, adet: number) => {
    await akisli(id, 30);
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet }));
    return tx((db) => emirBitir(db, op(), id));
  };
  test('5439: son adım karar beklerken biter, kol son adımı kendi yapar; emir açık görünür, kabul edilen bitince kapanışa düşer', async () => {
    const { id, kol, kayit } = await karariBekleyen(3);
    const biten = await sonAdimiBitir(id, 8);
    assert.equal(biten.uyari, '8 parça bitti. 2 parça kalite kararı bekliyor; gelirse bu adım devam eder.');
    assert.deepEqual([await birlesmeOpu(kol), await kolunOplari(kol)], [null, [[15, 'bekliyor'], [16, 'bekliyor'], [20, 'bekliyor'], [30, 'bekliyor']]]);
    assert.deepEqual([(await ayrinti(id)).durum, await bekleyen(id)], ['bitti', { bitti: 8, karar: 2, islenen: 0 }]);
    assert.deepEqual([await listede('acik', id, kol)], [[]], 'onay listesine düşmez');
    const surumu = async (e: number) => (await tx((db) => kapanis(db, e))).surum;
    const surum = await surumu(id);
    const beklet = '2 parça kalite kararı bekliyor; emir hepsi sonuçlanınca kapanır.';
    await red(tx((db) => kapanisOnayla(db, yonetici, id, 'mudur', { surum })), beklet);
    await red(tx((db) => kapanisMuafTut(db, yonetici, id, { surum, madde: 'olcum', gerekce: 'Deneme gerekçesi' })), beklet);

    await tx((db) => hataliKarariVer(db, yonetici, kayit, { karar: 'kabul', not: null, ncrKimlik: null }));
    assert.deepEqual([await kolunOplari(kol), await bekleyen(id)], [[[15, 'tamam'], [30, 'bekliyor']], { bitti: 8, karar: 0, islenen: 2 }]);
    assert.deepEqual(await listede('acik', id, kol), []);
    await adimiYap(kol, 2);
    assert.equal(await bekleyen(id), undefined);
    assert.deepEqual((await adimlari(id)).map((x) => x.saglam), [10, 8, 8], 'ana emrin sayımı değişmez');
    const toplamlari = async (e: number) => (await tx((db) => emrinIlerlemesi(db, e, 10)))!.adimlar.map((x) => [x.opNo, x.yapilan, x.sonradan ?? 0]);
    assert.deepEqual((await toplamlari(id)).filter(([, , sonradan]) => sonradan! > 0), [[30, 8, 2]], 'sonradan biten ayrı yazılır');
    assert.ok((await toplamlari(kol)).every(([, , sonradan]) => sonradan === 0));
    assert.deepEqual(await listede('acik', id, kol), [[id, 10]], 'tek satır, toplam adetle');
    const kolSurumu = await surumu(kol);
    await red(tx((db) => kapanisOnayla(db, yonetici, kol, 'mudur', { surum: kolSurumu })), KAPANIS_ANA_EMIRLE);
    for (const m of (await tx((db) => kapanis(db, id))).maddeler.filter((x) => x.durum === 'eksik')) await tx(async (db) => kapanisMuafTut(db, yonetici, id, { surum: (await kapanis(db, id)).surum, madde: m.madde, gerekce: 'Deneme gerekçesi' }));
    for (const tur of ['kalite', 'mudur'] as const) await tx(async (db) => kapanisOnayla(db, yonetici, id, tur, { surum: (await kapanis(db, id)).surum }));
    const asamalar = async () => tx(async (db) => [(await kapanis(db, id)).asama, (await kapanis(db, kol)).asama]);
    assert.deepEqual([await asamalar(), await listede('tamam', id, kol), await listede('acik', id, kol)], [['tamam', 'tamam'], [[id, 10]], []], 'kolun kaydı emrinkiyle onaylanır');
    await tx(async (db) => kapanisGeriAc(db, yonetici, id, { gerekce: 'Deneme gerekçesi', surum: (await kapanis(db, id)).surum }));
    assert.deepEqual([await asamalar(), await listede('acik', id, kol)], [['belge', 'belge'], [[id, 10]]]);
  });

  test('5439: kapanış kolun eksiğini de arar; önceden onaylanmış kola dokunmaz; onayı başlamış emrin kolunda bitiş geri alınmaz', async () => {
    const onayla = async (e: number, ...turler: ('kalite' | 'mudur')[]) => {
      for (const m of (await tx((db) => kapanis(db, e))).maddeler.filter((x) => x.durum === 'eksik')) await tx(async (db) => kapanisMuafTut(db, yonetici, e, { surum: (await kapanis(db, e)).surum, madde: m.madde, gerekce: 'Deneme gerekçesi' }));
      for (const tur of turler) await tx(async (db) => kapanisOnayla(db, yonetici, e, tur, { surum: (await kapanis(db, e)).surum }));
    };
    const biten = async (kolda: number) => {
      const { id, kol, kayit } = await karariBekleyen(3);
      await sonAdimiBitir(id, 8);
      await tx((db) => hataliKarariVer(db, yonetici, kayit, { karar: 'kabul', not: null, ncrKimlik: null }));
      assert.equal((await tx((db) => ustEmirBul(db, kol)))?.istasyonId, (await adimlari(kol)).find((x) => x.op === 30)?.ist, 'kol sıradaki adımının istasyonundadır');
      await adimiYap(kol, kolda);
      return { id, kol };
    };
    const { id, kol } = await biten(1);
    const no = (await tx((db) => ustEmirBul(db, kol)))!.emirNo;
    await onayla(id, 'kalite');
    const muaf = (await tx((db) => kapanis(db, id))).maddeler.filter((x) => x.durum === 'muaf');
    assert.deepEqual(muaf.map((x) => [x.madde, x.ayrinti?.startsWith(`${no}: `)]), [['stok', true], ['sevkiyat', true]], 'eksik kolundur');
    const sonAdim = async (e: number) => (await tx((db) => isEmirleriGetir(db, [e]))).find((x) => x.opNo === 30)!.id;
    await red(tx(async (db) => bitisiGeriAl(db, op().id, kol, await sonAdim(kol))), GERI_AL_KAPANIS_ONAYLI);

    // Eski, elle ayrılmış kolun kapanışı kendi gününde onaylanmıştır.
    const eski = await biten(2);
    const kaydi = async () => (await o().sahip.tek<{ durum: string; an: string }>("SELECT durum, tamamlanma::text AS an FROM uretim_emirleri_kapanis WHERE uretim_emri_id = $1", [eski.kol]))!;
    await o().sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'tamam', tamamlanma = now() - interval '5 days', kalite_kisi_id = $2, kalite_zamani = now() - interval '5 days', mudur_kisi_id = $2, mudur_zamani = now() - interval '5 days' WHERE uretim_emri_id = $1", [eski.kol, op().id]);
    const once = await kaydi();
    await onayla(eski.id, 'kalite', 'mudur');
    assert.deepEqual([(await tx((db) => kapanis(db, eski.id))).asama, await kaydi()], ['tamam', once]);
    await tx(async (db) => kapanisGeriAc(db, yonetici, eski.id, { gerekce: 'Deneme gerekçesi', surum: (await kapanis(db, eski.id)).surum }));
    assert.deepEqual([(await tx((db) => kapanis(db, eski.id))).asama, await kaydi()], ['belge', once]);
  });

  test('5439: karar beklerken ana emir, parçası bitince kolu üretim girişi tablosunda kalır; sayı düzeltilebilir', async () => {
    const { id, kol, kayit } = await karariBekleyen(3);
    await sonAdimiBitir(id, 8);
    const tablo = async () => (await tx((db) => uretimGirisiEmirleri(db))).filter((e) => [id, kol].includes(e.id)).map((e) => [e.id === id ? 'ana' : 'kol', e.kapanista]);
    assert.ok((await tablo()).some((e) => e[0] === 'ana'), 'karar beklerken');
    await tx((db) => hataliKarariVer(db, yonetici, kayit, { karar: 'kabul', not: null, ncrKimlik: null }));
    assert.ok((await tablo()).some((e) => e[0] === 'ana'), 'kabulden sonra');
    await adimiYap(kol, 2);
    assert.deepEqual((await tablo()).map((e) => e[0]).toSorted(), ['ana', 'kol'], 'kapanış onayına kadar ikisi de düzeltilebilir');
  });

  test('5439: hurda ve red ana emri kapatır, listeye iş dönmez; tekrar işlemede kol tekrarı ve kalan adımları yapar, yeniden hatalı çıkan yine beklenir', async () => {
    for (const karar of ['hurda', 'red'] as const) {
      const { id, kol, kayit } = await karariBekleyen(3);
      await sonAdimiBitir(id, 8);
      await tx((db) => hataliKarariVer(db, yonetici, kayit, { karar, not: null, ncrKimlik: null }));
      assert.deepEqual([await bekleyen(id), await kolunOplari(kol)], [undefined, [[15, 'tamam']]], karar);
      assert.deepEqual(await listede('acik', id, kol), [[id, 10]], karar);
    }
    const { id, kol, kayit } = await karariBekleyen(3);
    await sonAdimiBitir(id, 8);
    await tx((db) => hataliKarariVer(db, yonetici, kayit, { karar: 'rework', not: null, ncrKimlik: null }));
    assert.deepEqual([await kolunOplari(kol), await bekleyen(id)], [[[15, 'tamam'], [16, 'bekliyor'], [20, 'bekliyor'], [30, 'bekliyor']], { bitti: 8, karar: 0, islenen: 2 }]);
    const surum = (await ayrinti(kol)).surum;
    await tx(async (db) => reworkAdimiYaz(db, kim('planlama_proje'), kol, (await isEmirleriGetir(db, [kol])).find((i) => i.opNo === 16)!.id, rework(surum, (await istasyon()).makine)));
    await adimiYap(kol, 2);
    await tx((db) => emirBaslat(db, op(), kol));
    const ikinci = await hatali(kol, { hurdaNedeniKodu: 'HP-TK', adet: 1, aciklama: null });
    assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    await tx((db) => emirSayim(db, op(), kol, { tur: 'saglam', adet: 1 }));
    await tx((db) => emirBitir(db, op(), kol));
    assert.deepEqual(await bekleyen(id), { bitti: 8, karar: 1, islenen: 1 });
    await adimiYap(kol, 1);
    assert.deepEqual([await bekleyen(id), await listede('acik', id, kol, ikinci.govde.hedefEmir.id)], [{ bitti: 9, karar: 1, islenen: 0 }, []]);
    await tx((db) => hataliKarariVer(db, yonetici, ikinci.govde.kayitId, { karar: 'hurda', not: null, ncrKimlik: null }));
    assert.deepEqual([await bekleyen(id), await listede('acik', id, kol, ikinci.govde.hedefEmir.id)], [undefined, [[id, 10]]]);
  });

  const ayirVeSay = async (id: number, hataliAdet: number, saglam: number): Promise<{ kol: number; kayit: number }> => {
    const h = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: hataliAdet, aciklama: null });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: saglam }));
    return { kol: h.govde.hedefEmir.id, kayit: h.govde.kayitId };
  };
  test('5439: 11 parçanın 5\'i üç ayrı adımda ayrılır, 6 sağlam son adımı bitirir; kabul edilen yalnız kaçırdığı adımları yapar, son karar emri kapatır', async () => {
    const makineler: number[] = [];
    for (let n = 0; n < 4; n += 1) makineler.push((await istasyon()).makine);
    const { id } = await ikinciAdimda(11, makineler);
    const a = await ayirVeSay(id, 2, 9);
    await tx((db) => emirBitir(db, op(), id));
    await tx((db) => emirBaslat(db, op(), id));
    const b = await ayirVeSay(id, 1, 8);
    await tx((db) => emirBitir(db, op(), id));
    await tx((db) => emirBaslat(db, op(), id));
    const c = await ayirVeSay(id, 2, 6);
    assert.equal((await tx((db) => emirBitir(db, op(), id))).uyari, '6 parça bitti. 5 parça kalite kararı bekliyor; gelirse bu adım devam eder.');
    const idler = [id, a.kol, b.kol, c.kol];
    const kararVer = (x: { kayit: number }, karar: 'kabul' | 'hurda') => tx((db) => hataliKarariVer(db, yonetici, x.kayit, { karar, not: null, ncrKimlik: null }));
    await kararVer(c, 'kabul');
    assert.deepEqual([await kolunOplari(c.kol), await bekleyen(id)], [[[35, 'tamam']], { bitti: 8, karar: 3, islenen: 0 }], 'son adımda ayrılan kabul edilince biter');
    await kararVer(b, 'kabul');
    assert.deepEqual((await kolunOplari(b.kol)).filter(([, durum]) => durum === 'bekliyor'), [[40, 'bekliyor']]);
    await adimiYap(b.kol, 1);
    assert.deepEqual([await bekleyen(id), await listede('acik', ...idler)], [{ bitti: 9, karar: 2, islenen: 0 }, []]);
    await kararVer(a, 'hurda');
    assert.deepEqual([await bekleyen(id), await listede('acik', ...idler)], [undefined, [[id, 11]]]);
  });

  test('5439: son adımda sağlamların hepsi hatalı çıkarsa iş karar adımlarıyla sürer; önceden ayrılan parça son adımı kendi yapar', async () => {
    const { id, kol, kayit } = await karariBekleyen(3);
    await tx((db) => emirBaslat(db, op(), id));
    const h = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 8, aciklama: null });
    assert.deepEqual([h.durum, h.govde.kolAcildi], [200, false], JSON.stringify(h.govde));
    assert.deepEqual([(await ayrinti(id)).durum, await birlesmeOpu(kol), (await kolunOplari(kol)).at(-1)], ['basladi', 35, [30, 'bekliyor']]);
    assert.equal((await tx((db) => operasyonuBekleyenKollar(db, id, 30))).length, 1, 'parça son adımı kendi numarasında yapar');
    for (const k of [kayit, h.govde.kayitId]) await tx((db) => hataliKarariVer(db, yonetici, k, { karar: 'kabul', not: null, ncrKimlik: null }));
    assert.deepEqual([(await ayrinti(id)).durum, await bekleyen(id)], ['bitti', { bitti: 8, karar: 0, islenen: 2 }]);
    await adimiYap(kol, 2);
    assert.deepEqual([await bekleyen(id), await listede('acik', id, kol)], [undefined, [[id, 10]]]);
  });

  test('5439: eksik biten son adım geri alınıp yeniden bitirilir; ayrılan kol ayrı kalır, adımları ikinci kez kopyalanmaz', async () => {
    const { id, kol } = await karariBekleyen(3);
    await sonAdimiBitir(id, 7);
    const oplar = await kolunOplari(kol);
    await tx(async (db) => bitisiGeriAl(db, op().id, id, (await isEmirleriGetir(db, [id])).find((i) => i.opNo === 30)!.id));
    assert.deepEqual([(await ayrinti(id)).durum, await birlesmeOpu(kol), await kolunOplari(kol)], ['basladi', null, oplar]);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => emirBitir(db, op(), id));
    assert.deepEqual([await kolunOplari(kol), await bekleyen(id)], [oplar, { bitti: 8, karar: 2, islenen: 0 }]);
  });

  test('5439: son adım biterken aynı anda karar verilir; bitiş öndeyse parça kendi adımlarıyla sürer, karar öndeyse kabul edilen parça ana emre katılmıştır', async () => {
    const kendisi = [[15, 'tamam'], [16, 'bekliyor'], [20, 'bekliyor'], [30, 'bekliyor']];
    const suruyor = { bitti: 8, karar: 0, islenen: 2 };
    for (const [karar, once, birlesme, kolun, bekler] of [
      ['kabul', 'bitiş', null, [[15, 'tamam'], [30, 'bekliyor']], suruyor], ['hurda', 'bitiş', null, [[15, 'tamam']], undefined], ['rework', 'bitiş', null, kendisi, suruyor],
      ['kabul', 'karar', 30, [[15, 'tamam']], undefined], ['hurda', 'karar', 30, [[15, 'tamam']], undefined], ['rework', 'karar', null, kendisi, suruyor],
    ] as const) {
      const { id, kol, kayit } = await karariBekleyen(3);
      await tx((db) => emirBaslat(db, op(), id));
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 8 }));
      const bitis = (db: Db) => emirBitir(db, op(), id);
      const kararVer = (db: Db) => hataliKarariVer(db, yonetici, kayit, { karar, not: null, ncrKimlik: null });
      const [ilk, ikinci] = once === 'karar' ? [kararVer, bitis] : [bitis, kararVer];
      // İlk iş, ikincisi kilidinde bekleyene kadar bırakılmaz: hangisinin önce olduğu makinenin hızına bağlı kalmaz.
      let ikincisi: Promise<unknown> = Promise.resolve();
      await tx(async (db) => {
        await ilk(db);
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
        ikincisi = tx<unknown>(ikinci);
        await Promise.race([kilitteBekleyenler(o().sahip, pid, 1), ikincisi]);
      });
      await ikincisi;
      assert.deepEqual([(await ayrinti(id)).durum, (await adimlari(id)).at(-1)?.saglam, await birlesmeOpu(kol), await kolunOplari(kol), await bekleyen(id)],
        ['bitti', 8, birlesme, kolun, bekler], `${karar}, önce ${once}`);
    }
  });

  test('4694-1 a kaymaz: planlamanın böldüğü kol ve çok katmanlı emir bekletir', async () => {
    // Aynı adımda planlamanın kolu da birleşiyorsa hatalı parçanın kayması onu atlatmaz.
    const karma = await karariBekleyen(4);
    await akisli(karma.id, 30);
    await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = $2 WHERE id = $1', [karma.kayit, yoneticiId]);
    await tx((db) => emirBaslat(db, op(), karma.id));
    await tx((db) => emirSayim(db, op(), karma.id, { tur: 'saglam', adet: 8 }));
    await red(tx((db) => emirBitir(db, op(), karma.id)), BIRLESME_GELMEDI);
    assert.equal(await birlesmeOpu(karma.kol), 30);

    // Hatalı kol ile planlamanın kolu aynı adımda birlikte beklerken ikisinin birleşmesi de yerinde kalır.
    const ikili = await ikinciAdimda(10, [(await istasyon()).makine, (await istasyon()).makine, (await istasyon()).makine, (await istasyon()).makine]);
    const ayrilan = await hatali(ikili.id, { hurdaNedeniKodu: 'HP-TK', adet: 2, aciklama: null });
    assert.equal(ayrilan.durum, 200, JSON.stringify(ayrilan.govde));
    const planKolu = await tx(async (db) => kilitliEmriBol(db, yoneticiId, (await ustEmirBul(db, ikili.id, true))!, { adimSira: 2, adet: 3, birlesmeOpNo: 30 }));
    await tx((db) => emirSayim(db, op(), ikili.id, { tur: 'saglam', adet: 5 }));
    await tx((db) => emirBitir(db, op(), ikili.id));
    await akisli(ikili.id, 30);
    await tx((db) => emirBaslat(db, op(), ikili.id));
    await tx((db) => emirSayim(db, op(), ikili.id, { tur: 'saglam', adet: 5 }));
    assert.equal(await tx((db) => partiKomutuReddi(db, ikili.adimlar[2]!, 'bitir')), BIRLESME_GELMEDI);
    await red(tx((db) => emirBitir(db, op(), ikili.id)), BIRLESME_GELMEDI);
    assert.deepEqual([await birlesmeOpu(ayrilan.govde.hedefEmir.id), await birlesmeOpu(planKolu)], [30, 30]);

    const katmanli = await acKatmanli(10, [(await istasyon()).makine, (await istasyon()).makine, (await istasyon()).makine]);
    await tx((db) => emirBaslat(db, op(), katmanli.id));
    const h = await hatali(katmanli.id, { hurdaNedeniKodu: 'HP-TK', adet: 2, aciklama: null });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const alt = (await tx((db) => isEmirleriGetir(db, [katmanli.id]))).find((i) => i.opNo === 20)!;
    assert.equal(await tx((db) => partiKomutuReddi(db, alt.id, 'bitir')), BIRLESME_GELMEDI, 'çok katmanlı emir');
  });

  test('1825 a+b: hatalı parça kolu varsayılan olarak ana kola katılır; ayrı ilerlerse ana rotanın kalanı kopyalanır, yeniden katılabilir; emir sayısı değişmez', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id } = await ikinciAdimda(10, [a.makine, b.makine, c.makine]);
    const h = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2 })).govde);
    const kolId = h.hedefEmir.id;
    const aile = async () => (await o().sahip.tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1', [id]))?.n;
    const emirSayisi = await aile();
    const plan = async (birlesmeOpNo: number | null) =>
      istek('planlama_proje', 'POST', `/adimli-emirler/${kolId}/birlesme-plani`, { birlesmeOpNo, surum: (await ayrinti(kolId)).surum });
    assert.equal((await ayrinti(kolId)).parti?.birlesmeOpNo, 30, 'varsayılan: ana kola katılır');
    // 4335: stok son adımda emrin ürününü girer; birleşmeli kolun son adımı (OP 20, OP 30'da katılır) son adım değildir. Tekli ve toplu
    // okuma ayrı sorgudur, ikisi de ölçülür.
    const sonAdimlar = async (): Promise<[boolean[], boolean[]]> => {
      const idler = [...(await adimlari(kolId)), ...(await adimlari(id))].map((x) => x.id);
      const toplu = await tx((db) => adimUretimBilgileri(db, idler));
      return [await Promise.all(idler.map(async (i) => (await tx((db) => adimUretimBilgisi(db, i)))!.sonAdim)), idler.map((i) => toplu.get(i)!.sonAdim)];
    };
    assert.deepEqual(await sonAdimlar(), [[false, false, false, false, false, true], [false, false, false, false, false, true]], 'kol 15, 16, 20; üst 10, 20, 30');

    const ayri = await plan(null);
    assert.equal(ayri.durum, 200, JSON.stringify(ayri.govde));
    assert.equal((await ayrinti(kolId)).parti?.birlesmeOpNo, null);
    assert.deepEqual((await adimlari(kolId)).map((x) => [x.op, x.tur]), [[15, 'ek'], [16, 'rework'], [20, 'rota'], [30, 'rota']], 'ana rotanın kalanı kola kopyalanır');
    assert.deepEqual(await sonAdimlar(), [[false, false, false, true, false, false, true], [false, false, false, true, false, false, true]], 'birleşmesiz kolun son adımı (OP 30) son adımdır');

    const geri = await plan(30);
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.equal((await ayrinti(kolId)).parti?.birlesmeOpNo, 30);
    assert.deepEqual((await adimlari(kolId)).map((x) => x.op), [15, 16, 20], 'yeniden katılınca kopya adımlar kalkar');
    assert.equal(await aile(), emirSayisi, 'kol seçimi yeni emir açmaz');
  });

  test('kol hurda kararıyla kapanır ve adedi üste katılır; fason rework termini girilmezse 7 gün', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id } = await ikinciAdimda(10, [a.makine, b.makine, c.makine]);
    const h = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 1 })).govde);
    await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'hurda', not: null, ncrKimlik: null }));
    const kol = await o().sahip.tek<{ durum: string; birlesti: number | null }>('SELECT durum, birlestigi_emir_id AS birlesti FROM uretim_emri WHERE id = $1', [h.hedefEmir.id]);
    assert.deepEqual(kol, { durum: 'iptal', birlesti: id });
    assert.equal((await o().sahip.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [id]))?.adet, 10, 'PB-K5: adet üste döner, hurda kolda kalır');
    assert.deepEqual((await adimlari(h.hedefEmir.id)).map((x) => [x.op, x.durum, x.saglam]), [[15, 'tamam', 0]]);
    const hurda = await o().sahip.tek<{ adet: number }>(
      "SELECT sum(adet)::int AS adet FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [h.hedefEmir.id]);
    assert.equal(hurda?.adet, 1);
    // 4924: Bitenler listesinde kolun hurda olduğu görünür; "birleşti" yazılmaz.
    const biten = await istek<{ satirlar: { id: number; birlestigiEmir?: unknown }[] }>(
      'planlama_proje', 'GET', `/uretim-emirleri/bitenler?ara=${encodeURIComponent((await ayrinti(id)).emirNo)}&istasyonsuz=1`);
    assert.deepEqual(biten.govde.satirlar.find((x) => x.id === h.hedefEmir.id)?.birlestigiEmir,
      { id, emirNo: (await ayrinti(id)).emirNo, hurda: 1, ayrilan: 'hurda' });
    const kayit = await o().sahip.tek<{ rw: number | null }>('SELECT rework_is_emri_id AS rw FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [h.kayitId]);
    assert.equal(kayit?.rw, null);

    const firma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    const h2 = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 1 })).govde);
    await tx((db) => hataliKarariVer(db, yonetici, h2.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
    const rwId = (await adimlari(h2.hedefEmir.id))[1]!.id;
    const surum = (await ayrinti(h2.hedefEmir.id)).surum;
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET fason_turu = 'muayene' WHERE id = $1", [rwId]);
    await tx((db) => reworkAdimiYaz(db, kim('planlama_proje'), h2.hedefEmir.id, rwId, {
      ad: 'Fasonda taşlama', operasyonTipiId: tipId, kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: null, surum,
    }));
    assert.equal((await o().sahip.tek<{ gun: number }>('SELECT termin_gun AS gun FROM uretim_emirleri_is_emri WHERE id = $1', [rwId]))?.gun, 7);
    const tur = await o().sahip.tek<{ tur: string | null }>('SELECT fason_turu AS tur FROM uretim_emirleri_is_emri WHERE id = $1', [rwId]);
    assert.equal(tur?.tur, 'muayene', '4360: rework fason adımın türünü korur');
  });

  // 4697: önceki adımın parçası hatalı ya da rework'teyken bağımlı sonraki adımın başlaması.
  const hataliGecisi = (deger: string | null) => deger === null
    ? o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.onceki-hatali-gecisi'")
    : o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.onceki-hatali-gecisi', $1::jsonb, min(id) FROM kisi
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(deger)]);
  const gecisler = (id: number) => o().sahip.sorgu<{ kural: string; kip: string; eylem: string; adim: number; ayrinti: string }>(
    'SELECT kural, kip, eylem, is_emri_id AS adim, ayrinti FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 ORDER BY id', [id]);
  const hataliUyarisi = (u: string | null) => /Önceki adımda [^;]*; iş sağlam parçalarla başladı\./.exec(u ?? '')?.[0] ?? null;
  // 10 adedin 2'si OP 20'de hatalı: kol OP 30'da katılır. OP 20 kalan 8 sağlamla biter; OP 30 başlatılmaya hazırdır.
  async function hataliBeklerken(karar: 'rework' | null, ucuncu?: number): Promise<{ id: number; op30: number; kayitId: number; kol: number }> {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id, adimlar } = await ikinciAdimda(10, [a.makine, b.makine, ucuncu ?? c.makine]);
    const h = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2 })).govde);
    if (karar !== null) await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar, not: null, ncrKimlik: null }));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 7 }));
    await tx((db) => emirBitir(db, op(), id));
    return { id, op30: adimlar[2]!, kayitId: h.kayitId, kol: h.hedefEmir.id };
  }

  test('4697: hatalı ya da rework parça beklerken bağımlı adım: Durdur reddeder, Uyarıyla geç uyarır, Direkt geç uyarmaz; iki geçiş de iz bırakır', async () => {
    try {
      for (const [karar, metin] of [[null, '2 parça kalite kararı'], ['rework', '2 parça rework']] as const) {
        const beklenen = `Önceki adımda ${metin} bekliyor; iş sağlam parçalarla başladı.`;
        const e = await hataliBeklerken(karar);
        const oku = () => tx((db) => partiKomutuReddi(db, e.op30, 'baslat'));
        await hataliGecisi('durdur');
        await red(tx((db) => emirBaslat(db, op(), e.id)), BIRLESME_BEKLENIYOR);
        assert.equal(await oku(), BIRLESME_BEKLENIYOR, 'terminal kaydından önceki soru da reddeder');
        await hataliGecisi('gec');
        await assert.rejects(tx((db) => emirBaslat(db, op(), e.id)), /tanımın türüne uymuyor/, 'tanınmayan değer satırı gevşetmez');
        assert.deepEqual(await gecisler(e.id), [], 'reddedilen başlatma iz bırakmaz');

        // Kurulum değeri Uyarıyla geç'tir: ayar satırı yokken de aynı davranış.
        await hataliGecisi(karar === null ? null : 'uyar');
        assert.equal(await oku(), null);
        assert.deepEqual(await gecisler(e.id), [], 'soru iz yazmaz');
        assert.equal(hataliUyarisi((await tx((db) => emirBaslat(db, op(), e.id))).uyari), beklenen);
        const iz = { kural: 'onceki-hatali', kip: 'gec', eylem: 'baslat', ayrinti: beklenen };
        assert.deepEqual(await gecisler(e.id), [{ ...iz, adim: e.op30 }]);

        await hataliGecisi('direkt');
        const d = await hataliBeklerken(karar);
        assert.equal(await tx((db) => partiKomutuReddi(db, d.op30, 'baslat')), null);
        assert.equal(hataliUyarisi((await tx((db) => emirBaslat(db, op(), d.id))).uyari), null, 'Direkt geç uyarı göstermez');
        assert.deepEqual(await gecisler(d.id), [{ ...iz, adim: d.op30 }], 'iz yine kalır');
      }
    } finally {
      await hataliGecisi(null);
    }
  });

  test('4697: örtülü adım her seçenekte başlar ve iz yazmaz; planlamanın böldüğü kol ayarla geçilmez', async () => {
    try {
      const e = await hataliBeklerken(null);
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE id = $1", [e.op30]);
      assert.equal(hataliUyarisi((await tx((db) => emirBaslat(db, op(), e.id))).uyari), null);
      assert.deepEqual(await gecisler(e.id), []);

      await hataliGecisi('direkt');
      const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
      const p = await ikinciAdimda(10, [a.makine, b.makine, c.makine]);
      const h = hataliCevabi.parse((await hatali(p.id, { hurdaNedeniKodu: 'HP-TK', adet: 2 })).govde);
      await tx(async (db) => kilitliEmriBol(db, yoneticiId, (await ustEmirBul(db, p.id, true))!, { adimSira: 2, adet: 3, birlesmeOpNo: 30 }));
      await tx((db) => emirSayim(db, op(), p.id, { tur: 'saglam', adet: 1 }));
      await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, p.id, 'onay'));
      await tx((db) => emirSayim(db, op(), p.id, { tur: 'saglam', adet: 4 }));
      await tx((db) => emirBitir(db, op(), p.id));
      await red(tx((db) => emirBaslat(db, op(), p.id)), BIRLESME_BEKLENIYOR);
      assert.equal(await tx((db) => partiKomutuReddi(db, p.adimlar[2]!, 'baslat')), BIRLESME_BEKLENIYOR, 'terminal kaydından önceki soru da reddeder');
      await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'kabul', not: null, ncrKimlik: null }));
      await red(tx((db) => emirBaslat(db, op(), p.id)), BIRLESME_BEKLENIYOR);
      assert.deepEqual(await gecisler(p.id), []);
    } finally {
      await hataliGecisi(null);
    }
  });

  test('4697: hatalı satırı Direkt geç iken kolun öteki kuralları sürer: önceki adım bitmeden başlamaz; planlama kolunun kendi hatalısı onu hatalı kolu yapmaz', async () => {
    try {
      await hataliGecisi('direkt');
      const uc = async () => [(await istasyon()).makine, (await istasyon()).makine, (await istasyon()).makine];
      const bol = async (id: number, op20: number) => {
        const kol = await tx(async (db) => kilitliEmriBol(db, yoneticiId, (await ustEmirBul(db, id, true))!, { adimSira: 2, adet: 3, birlesmeOpNo: 30 }));
        // Kolun kopyalanan adımının kaynağı boş başlar (plan atar).
        await o().sahip.sorgu(
          'UPDATE uretim_emirleri_is_emri k SET makine_id = a.makine_id, istasyon_id = a.istasyon_id FROM uretim_emirleri_is_emri a WHERE k.uretim_emri_id = $1 AND a.id = $2', [kol, op20]);
        await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = a.istasyon_id FROM uretim_emirleri_is_emri a WHERE uretim_emri.id = $1 AND a.id = $2', [kol, op20]);
        return kol;
      };
      const e = await ac(10, await uc());
      const erken = await bol(e.id, e.adimlar[1]!);
      await red(tx((db) => emirBaslat(db, op(), erken)), KOL_ONCEKI_BITMEDI);
      assert.deepEqual(await gecisler(erken), []);

      const p = await ikinciAdimda(10, await uc());
      const kol = await bol(p.id, p.adimlar[1]!);
      await tx((db) => emirSayim(db, op(), p.id, { tur: 'saglam', adet: 1 }));
      await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, p.id, 'onay'));
      await tx((db) => emirSayim(db, op(), p.id, { tur: 'saglam', adet: 6 }));
      await tx((db) => emirBitir(db, op(), p.id));
      await tx((db) => emirBaslat(db, op(), kol));
      const h = hataliCevabi.parse((await hatali(kol, { hurdaNedeniKodu: 'HP-TK', adet: 3 })).govde);
      assert.equal(h.hedefEmir.id, kol, 'kolun bütün parçası hatalı: kayıt kolun kendisinde kalır');
      await red(tx((db) => emirBaslat(db, op(), p.id)), BIRLESME_BEKLENIYOR);
      assert.deepEqual(await gecisler(p.id), []);
    } finally {
      await hataliGecisi(null);
    }
  });

  test('4697 (Risk K5): birleşme adımı başladıktan ya da fasona gittikten sonra kabul edilen parça emre katılır, kaybolmaz', async () => {
    try {
      await hataliGecisi('uyar');
      const e = await hataliBeklerken(null);
      await tx((db) => emirBaslat(db, op(), e.id));
      const adet = async (id: number) => (await o().sahip.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [id]))!.adet;
      assert.equal(await adet(e.id), 8, 'başlayan adım yalnız sağlam adetledir');
      await tx((db) => hataliKarariVer(db, yonetici, e.kayitId, { karar: 'kabul', not: null, ncrKimlik: null }));
      assert.equal(await adet(e.id), 10);

      const f = await hataliBeklerken(null);
      const firma = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu 4697', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
      await o().sahip.sorgu(
        "UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, istasyon_id = NULL, makine_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 7 WHERE id = $1", [f.op30, firma]);
      await tx((db) => fasonGidis(db, yonetici, f.id, f.op30, 8));
      assert.deepEqual((await gecisler(f.id)).map((x) => [x.kural, x.adim]), [['onceki-hatali', f.op30]], 'fason gidiş aynı kuralı okur');
      await tx((db) => hataliKarariVer(db, yonetici, f.kayitId, { karar: 'kabul', not: null, ncrKimlik: null }));
      assert.equal(await adet(f.id), 10);
      await tx((db) => fasonGidis(db, yonetici, f.id, f.op30, 2));
    } finally {
      await hataliGecisi(null);
    }
  });

  test('4 a: adımdaki bütün parça hatalıysa adımlar emrin kendisine girer; red kararında rework ve tekrar kalkar', async () => {
    const [a, b] = [await istasyon(), await istasyon()];
    const { id, adimlar: [ie1] } = await ac(1, [a.makine, b.makine]);
    await tx((db) => emirBaslat(db, op(), id));
    const cevap = await hatali(id, { isEmriId: ie1, hurdaNedeniKodu: 'HP-TK', adet: 1 });
    assert.equal(cevap.durum, 200, JSON.stringify(cevap.govde));
    const h = hataliCevabi.parse(cevap.govde);
    assert.deepEqual([h.kolAcildi, h.hedefEmir.id], [false, id]);
    assert.deepEqual((await adimlari(id)).map((x) => [x.op, x.tur, x.durum, x.saglam, x.bag]), [
      [10, 'rota', 'tamam', 0, 'bekleyen'], [11, 'ek', 'bekliyor', null, 'bagimsiz'], [12, 'rework', 'bekliyor', null, 'bekleyen'],
      [13, 'rework', 'bekliyor', null, 'bekleyen'], [20, 'rota', 'bekliyor', null, 'bekleyen'],
    ]);
    assert.deepEqual((await adimlari(id)).slice(2, 4).map((x) => x.ist), [null, a.ist], '4722: rework adımını planlama doldurur, tekrar adımı kendi istasyonunda');
    const emir = await o().sahip.tek<{ durum: string; ist: number | null }>('SELECT durum, istasyon_id AS ist FROM uretim_emri WHERE id = $1', [id]);
    assert.deepEqual(emir, { durum: 'planli', ist: kaliteIst });

    const karar = await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'red', not: null, ncrKimlik: null }));
    assert.equal(karar.uyari, HATALI_EMIR_DURDU);
    assert.deepEqual((await adimlari(id)).map((x) => [x.op, x.durum, x.saglam]), [[10, 'tamam', 0], [11, 'tamam', 0], [20, 'bekliyor', null]]);
    // 1045 b: emir durur; sonraki adım terminalden başlamaz.
    const ie20 = (await adimlari(id))[2]!.id;
    await red(tx((db) => emirBaslat(db, op(), id, [b.makine], undefined, ie20)), HATALI_EMIR_DURDU);
    assert.equal((await ayrinti(id)).hataliDurdu, true, '1064: ayrıntı durmayı gösterir');
    const red_ = await o().sahip.tek<{ adet: number }>("SELECT sum(adet)::int AS adet FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'red'", [id]);
    assert.equal(red_?.adet, 1);
  });

  test('1211: kabul kararında kol sağlamıyla üste katılır; şartlı kabul not ister, emirde rework ve tekrar kalkar, emir durmaz', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id } = await ikinciAdimda(10, [a.makine, b.makine, c.makine]);
    const h = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2 })).govde);
    const kabul = await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'kabul', not: null, ncrKimlik: null }));
    assert.equal(kabul.kayit.karar, 'kabul');
    const kol = await o().sahip.tek<{ durum: string; birlesti: number | null }>('SELECT durum, birlestigi_emir_id AS birlesti FROM uretim_emri WHERE id = $1', [h.hedefEmir.id]);
    assert.equal(kol?.birlesti, id);
    assert.deepEqual((await adimlari(h.hedefEmir.id)).map((x) => [x.op, x.durum, x.saglam]), [[15, 'tamam', 2]]);

    const [d, e] = [await istasyon(), await istasyon()];
    const tek = await ac(1, [d.makine, e.makine]);
    await tx((db) => emirBaslat(db, op(), tek.id));
    const h2 = hataliCevabi.parse((await hatali(tek.id, { isEmriId: tek.adimlar[0], hurdaNedeniKodu: 'HP-TK', adet: 1 })).govde);
    await red(tx((db) => hataliKarariVer(db, yonetici, h2.kayitId, { karar: 'sartli_kabul', not: null, ncrKimlik: null })), SARTLI_KABUL_NOTSUZ);
    const sartli = await tx((db) => hataliKarariVer(db, yonetici, h2.kayitId, { karar: 'sartli_kabul', not: 'Çapak alınarak kullanılır', ncrKimlik: null }));
    assert.equal(sartli.uyari, null);
    assert.deepEqual((await adimlari(tek.id)).map((x) => [x.op, x.durum, x.saglam]), [[10, 'tamam', 0], [11, 'tamam', 1], [20, 'bekliyor', null]]);
    const ie20 = (await adimlari(tek.id))[2]!.id;
    await tx((db) => emirBaslat(db, op(), tek.id, [e.makine], undefined, ie20));
    assert.equal((await ayrinti(tek.id)).hataliDurdu, false);
  });

  // 5015: aynı adımda iki ayrı kayıt: 2'si kolda, kalan 3'ü emrin kendisinde. Koldan gelen ya da gelecek parça varken emir durmaz.
  describe('5015: hatalı parça iki kayıtla girilince', () => {
    const ver = (kayitId: number, karar: 'kabul' | 'rework' | 'hurda' | 'red') =>
      tx((db) => hataliKarariVer(db, yonetici, kayitId, { karar, not: null, ncrKimlik: null }));
    async function ikiKayit(): Promise<{ id: number; kol: number; kolda: number; emirde: number; op30: number; m: { ist: number; makine: number }[] }> {
      const m = [await istasyon(), await istasyon(), await istasyon()];
      const { id, adimlar: a } = await ikinciAdimda(5, m.map((x) => x.makine));
      const h1 = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2 })).govde);
      const h2 = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 3 })).govde);
      assert.deepEqual([h1.kolAcildi, h2.kolAcildi], [true, false]);
      return { id, kol: h1.hedefEmir.id, kolda: h1.kayitId, emirde: h2.kayitId, op30: a[2]!, m };
    }
    // Üretim Emirleri listesinin toplu hesabı emir ayrıntısıyla aynı cevabı verir (5312 C1).
    const durduMu = async (id: number) => {
      const { hataliDurdu } = await ayrinti(id);
      assert.equal((await tx((db) => emirIsaretleri(db, [id]))).get(id)?.parcaKalmadi !== undefined, hataliDurdu, 'liste ile ayrıntı ayrı söylüyor');
      return hataliDurdu;
    };
    const kapat = async (id: number) => tx(async (db) => emirKapat(db, yonetici, id, (await ustEmirBul(db, id))!.surum));

    for (const sira of ['kabul önce', 'hurda önce'] as const) {
      test(`2 kabul, 3 hurda (${sira}): emir durmaz, kapatılamaz; sonraki adım 2 parçayla biter`, async () => {
        const e = await ikiKayit();
        if (sira === 'kabul önce') await ver(e.kolda, 'kabul');
        const u = await ver(e.emirde, 'hurda');
        assert.equal(u.uyari, null, 'hurda kararı "emir durdu" demez');
        if (sira === 'hurda önce') {
          assert.equal(await durduMu(e.id), false, 'kararı bekleyen kol varken');
          await red(kapat(e.id), KAPAT_DURMADI);
          await ver(e.kolda, 'kabul');
        }
        assert.equal(await durduMu(e.id), false);
        await red(kapat(e.id), KAPAT_DURMADI);
        await tx((db) => emirBaslat(db, op(), e.id, [e.m[2]!.makine], undefined, e.op30));
        await tx((db) => emirSayim(db, op(), e.id, { tur: 'saglam', adet: 1 }));
        await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, e.id, 'onay'));
        await tx((db) => emirSayim(db, op(), e.id, { tur: 'saglam', adet: 1 }));
        await tx((db) => emirBitir(db, op(), e.id));
        const emir = await o().sahip.tek<{ durum: string; saglam: number }>('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [e.id]);
        assert.deepEqual(emir, { durum: 'bitti', saglam: 2 });
      });
    }

    test('2 rework sürerken 3 hurda: emir durmaz ve kapatılamaz; rework parçası da hurda olunca durur ve kapatılır', async () => {
      const e = await ikiKayit();
      await ver(e.kolda, 'rework');
      assert.equal((await ver(e.emirde, 'hurda')).uyari, null);
      assert.equal(await durduMu(e.id), false);
      await red(kapat(e.id), KAPAT_DURMADI);
      const rw = (await adimlari(e.kol)).find((x) => x.tur === 'rework')!.id;
      await tx(async (db) => reworkAdimiYaz(db, kim('planlama_proje'), e.kol, rw, rework((await ustEmirBul(db, e.kol))!.surum, e.m[0]!.makine)));
      await tx((db) => emirBaslat(db, op(), e.kol, [e.m[0]!.makine], undefined, rw));
      const h = hataliCevabi.parse((await hatali(e.kol, { hurdaNedeniKodu: 'HP-TK', adet: 2 })).govde);
      assert.equal(h.hedefEmir.id, e.kol, 'ölçüm ön koşulu: kolun bütün parçası hatalı');
      assert.equal(await durduMu(e.id), false, 'ikinci karar beklenirken');
      assert.equal((await ver(h.kayitId, 'hurda')).uyari, HATALI_EMIR_DURDU, 'emri durduran karar koldadır');
      assert.equal(await durduMu(e.id), true);
      await red(tx((db) => emirBaslat(db, op(), e.id, [e.m[2]!.makine], undefined, e.op30)), HATALI_EMIR_DURDU);
      const kol = await o().sahip.tek<{ ust: number }>('SELECT birlestigi_emir_id::int AS ust FROM uretim_emri WHERE id = $1', [e.kol]);
      assert.equal(kol!.ust, e.id, '5602: işlenecek parçası kalmayan kol elle kapatılmadan işe katılır');
      assert.equal(await durduMu(e.id), true, 'sağlamsız katılan kol parça getirmez');
      await kapat(e.id);
      const emir = await o().sahip.tek<{ durum: string; saglam: number }>('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [e.id]);
      assert.deepEqual(emir, { durum: 'bitti', saglam: 0 });
    });

    for (const karar of ['hurda', 'red'] as const) {
      test(`3 hurda, sonra koldaki 2 ${karar}: son kararı verene emrin durduğu yazılır, emir kapatılır`, async () => {
        const e = await ikiKayit();
        assert.equal((await ver(e.emirde, 'hurda')).uyari, null, 'koldaki 2 karar beklerken emir durmaz');
        assert.equal((await ver(e.kolda, karar)).uyari, HATALI_EMIR_DURDU, 'emri durduran karar koldadır');
        assert.equal(await durduMu(e.id), true);
        await kapat(e.id);
        const emir = await o().sahip.tek<{ durum: string; saglam: number }>('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [e.id]);
        assert.deepEqual(emir, { durum: 'bitti', saglam: 0 });
      });
    }

    test('yalnız koldaki 2 hurda, emirdeki 3 karar bekliyor: "emir durdu" yazılmaz', async () => {
      const e = await ikiKayit();
      assert.equal((await ver(e.kolda, 'hurda')).uyari, null);
      assert.equal(await durduMu(e.id), false);
      assert.equal((await ver(e.emirde, 'kabul')).uyari, null);
      assert.equal(await durduMu(e.id), false, 'emirdeki 3 parça sağlam geçti');
    });

    // Risk R1: emirde hiç parça yokken adım 0 parçayla başlayıp bitmez; ayar Uyar ve akışlı bağ da geçmez.
    for (const bag of ['bekleyen', 'akisli'] as const) {
      test(`emirde parça kalmadıysa birleşme adımı kolu bekler (${bag}, ayar Uyar)`, async () => {
        try {
          await hataliGecisi('uyar');
          const e = await ikiKayit();
          await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = $2, devir_adedi = CASE $2 WHEN 'akisli' THEN 1 END WHERE id = $1", [e.op30, bag]);
          await ver(e.emirde, 'hurda');
          await red(tx((db) => emirBaslat(db, op(), e.id, [e.m[2]!.makine], undefined, e.op30)), BIRLESME_BEKLENIYOR);
          await ver(e.kolda, 'kabul');
          await tx((db) => emirBaslat(db, op(), e.id, [e.m[2]!.makine], undefined, e.op30));
        } finally {
          await hataliGecisi(null);
        }
      });
    }

    test('iki kayıt da hurda ya da red: emir durur', async () => {
      const e = await ikiKayit();
      await ver(e.kolda, 'red');
      assert.equal((await ver(e.emirde, 'hurda')).uyari, HATALI_EMIR_DURDU);
      assert.equal(await durduMu(e.id), true);
    });
  });

  test('1188: bütün parçası hatalı adım girdisini tüketir; eksik kalmaz, hatalı kaydı kararla sürer', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id, adimlar: [, ie2] } = await ikinciAdimda(3, [a.makine, b.makine, c.makine]);
    assert.deepEqual((await tx((db) => acikEmir(db, id)))?.acikAdimlar?.map((x) => [x.isEmriId, x.hataliAdet, x.eksik]), [[ie2, 0, 3]], 'kaydı yoksa 0');
    const h = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 3 })).govde);
    assert.equal(h.kolAcildi, false);
    const adimlar = (await ayrinti(id)).isEmirleri;
    assert.deepEqual(adimlar.filter((i) => i.opNo === 20).map((i) => [i.id === ie2, i.durum, i.eksik]), [[true, 'tamam', 0]], 'eksik 3 değil 0');
    await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
    assert.equal((await ayrinti(id)).isEmirleri.find((i) => i.id === ie2)?.eksik, 0, 'karar tüketimi değiştirmez');
    const kayit = await o().sahip.tek<{ adet: number; karar: string }>('SELECT adet, karar FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [h.kayitId]);
    assert.deepEqual(kayit, { adet: 3, karar: 'rework' });
  });

  test('reddedilen: sayılmış parçadan fazlası, pasif ya da olmayan neden, çalışmayan adım, yinelenen istek', async () => {
    const [a, b] = [await istasyon(), await istasyon()];
    const { id, adimlar: [, ie2] } = await ikinciAdimda(5, [a.makine, b.makine]);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 4 }, { isEmriId: ie2 }));
    const fazla = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2 });
    assert.deepEqual([fazla.durum, (fazla.govde as { mesaj?: string }).mesaj], [400, HATALI_ADET]);
    for (const kod of ['HP-PAS', 'YOK-1']) {
      const r = await hatali(id, { hurdaNedeniKodu: kod, adet: 1 });
      assert.equal(r.durum, 400, kod);
      assert.match(JSON.stringify(r.govde), new RegExp(HATALI_NEDEN_YOK.slice(0, 20)), kod);
    }
    assert.equal((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 0 })).durum, 400);
    const bekleyen = await ac(3, [a.makine, b.makine]);
    const r = await hatali(bekleyen.id, { isEmriId: bekleyen.adimlar[0], hurdaNedeniKodu: 'HP-TK', adet: 1 });
    assert.equal(r.durum, 409);
    assert.match(JSON.stringify(r.govde), new RegExp(ADIM_ACIK_DEGIL.slice(0, 20)));
    const kimlik = randomUUID();
    const yolla = () => app.inject({
      method: 'POST', url: `/api/uretim-emirleri/${id}/hatali`, headers: { cookie: cerezler.get('operator') ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik },
      payload: { hurdaNedeniKodu: 'HP-TK', adet: 1 },
    });
    const [ilk, ikinci] = [await yolla(), await yolla()];
    assert.equal(ilk.statusCode, 200, ilk.body);
    assert.deepEqual(ikinci.json(), ilk.json(), 'aynı istek kimliği ikinci kolu açmaz');
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri WHERE ust_emir_id = $1', [id]))?.n, 1);
  });

  describe('4870: sayılmış parça hatalıya ayrılır', () => {
    const sayaclari = (isEmriId: number) => o().sahip.tek<{ saglam: number; bekleyen: number; hatali: number }>(
      `SELECT coalesce(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS saglam, coalesce(sum(adet) FILTER (WHERE tur = 'karar_bekliyor'), 0)::int AS bekleyen,
              (SELECT coalesce(sum(adet), 0)::int FROM uretim_emirleri_hatali_kaydi WHERE is_emri_id = $1 AND iptal_zamani IS NULL) AS hatali
         FROM uretim_sayimi WHERE is_emri_id = $1`, [isEmriId]);
    const sayilmis = async (adet: number, sayilan: number) => {
      const [a, b] = [await istasyon(), await istasyon()];
      const { id, adimlar: [, ie] } = await ikinciAdimda(adet, [a.makine, b.makine]);
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: sayilan }, { isEmriId: ie }));
      return { id, ie: ie! };
    };

    test('sağlamdan bir düşer, hatalı bir artar; hedefi dolmuş adımda da geçer', async () => {
      const { id, ie } = await sayilmis(10, 4);
      const c = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 1, saglamdan: true });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await sayaclari(ie), { saglam: 3, bekleyen: 0, hatali: 1 });
      const dolu = await sayilmis(5, 5);
      assert.equal((await hatali(dolu.id, { hurdaNedeniKodu: 'HP-TK', adet: 1 })).durum, 400, 'sayılmamış parça kalmadı');
      const d = await hatali(dolu.id, { hurdaNedeniKodu: 'HP-TK', adet: 1, saglamdan: true });
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
      assert.deepEqual(await sayaclari(dolu.ie), { saglam: 4, bekleyen: 0, hatali: 1 });
    });

    test('hatalı bölümü reddedilirse sayı değişmez; sayılandan fazlası reddedilir', async () => {
      const { id, ie } = await sayilmis(6, 3);
      for (const g of [{ hurdaNedeniKodu: 'HP-PAS', adet: 1 }, { hurdaNedeniKodu: 'HP-TK', adet: 4 }]) {
        assert.equal((await hatali(id, { ...g, saglamdan: true })).durum, 400);
      }
      const fazla = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 4, saglamdan: true });
      assert.equal((fazla.govde as { mesaj?: string }).mesaj, HATALI_SAYILMAMIS);
      karantinaCozucusuKaydet(() => Promise.reject(new Error('lot seçilmeli')));
      try {
        assert.ok((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 1, saglamdan: true })).durum >= 400);
      } finally { karantinaCozucusuKaydet(null); }
      assert.deepEqual(await sayaclari(ie), { saglam: 3, bekleyen: 0, hatali: 0 });
    });

    test('aynı istek kimliği bir kez düşer', async () => {
      const { id, ie } = await sayilmis(6, 3);
      const kimlik = randomUUID();
      const yolla = () => app.inject({
        method: 'POST', url: `/api/uretim-emirleri/${id}/hatali`, headers: { cookie: cerezler.get('operator') ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik },
        payload: { hurdaNedeniKodu: 'HP-TK', adet: 1, saglamdan: true },
      });
      const [ilk, ikinci] = [await yolla(), await yolla()];
      assert.equal(ilk.statusCode, 200, ilk.body);
      assert.deepEqual(ikinci.json(), ilk.json());
      assert.deepEqual(await sayaclari(ie), { saglam: 2, bekleyen: 0, hatali: 1 });
    });

    test('ilk parça kararı beklerken karar bekleyenden düşer, sağlam eksiye inmez', async () => {
      const a = await istasyon();
      const { id, adimlar: [ie] } = await ac(5, [a.makine]);
      await tx((db) => emirBaslat(db, op(), id));
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 2 }));
      assert.deepEqual(await sayaclari(ie!), { saglam: 0, bekleyen: 2, hatali: 0 });
      const c = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 1, saglamdan: true });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await sayaclari(ie!), { saglam: 0, bekleyen: 1, hatali: 1 });
    });

    test('işe katılmamış ve düzeltme işlemi olmayan kişi sayılmış parçayı ayıramaz, sayılmamışı ayırır; işlemi olan ayırır', async () => {
      const { id, ie } = await sayilmis(8, 4);
      const g = { hurdaNedeniKodu: 'HP-TK', adet: 1, aciklama: null, isEmriId: ie };
      await red(tx((db) => hataliKaydet(db, yoneticiId, id, { ...g, saglamdan: true }, false)), SAYIM_KATILIMSIZ);
      assert.deepEqual(await sayaclari(ie), { saglam: 4, bekleyen: 0, hatali: 0 });
      await tx((db) => hataliKaydet(db, yoneticiId, id, g, false));
      await tx((db) => hataliKaydet(db, yoneticiId, id, { ...g, saglamdan: true }, true));
      assert.deepEqual(await sayaclari(ie), { saglam: 3, bekleyen: 0, hatali: 2 });
    });

    test('sayım iki yerdeyken önce karar bekleyenden, kalanı sağlamdan düşer; toplam yetmezse reddedilir', async () => {
      const { id, ie } = await sayilmis(8, 1);
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }, { isEmriId: ie, kararBekliyor: true }));
      assert.deepEqual(await sayaclari(ie), { saglam: 1, bekleyen: 1, hatali: 0 });
      assert.equal((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 3, saglamdan: true })).durum, 400);
      const c = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2, saglamdan: true });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await sayaclari(ie), { saglam: 0, bekleyen: 0, hatali: 2 });
    });

    test('planlanan makinede başlamamış, makinesiz ve iki makineli işte de ayrılır; eksi sayım hiç sayımı olmayan makineye yazılmaz', async () => {
      const kur = async (basla: (a: number, b: number) => number[] | undefined, makine?: 'b', payNo?: number) => {
        const [x, y] = [await istasyon(), await istasyon()];
        const b = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`HPMK2-${y.ist}`, 'İkinci tezgah', y.ist]))!.id;
        const e = await ac(6, [x.makine, y.makine]);
        await tx((db) => emirBaslat(db, op(), e.id));
        await tx((db) => emirSayim(db, op(), e.id, { tur: 'saglam', adet: 1 }));
        await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, e.id, 'onay'));
        await tx((db) => emirSayim(db, op(), e.id, { tur: 'saglam', adet: 5 }));
        await tx((db) => emirBitir(db, op(), e.id));
        await tx((db) => emirBaslat(db, op(), e.id, basla(y.makine, b)));
        const ie = e.adimlar[1]!;
        await tx((db) => emirSayim(db, op(), e.id, { tur: 'saglam', adet: 4, ...(makine ? { makineId: b } : {}) }, { isEmriId: ie }));
        planPaylariCozucusu(payNo === undefined ? null : async () => new Map([[ie, [{ no: 1, adet: 3, makineId: y.makine, kisiId: null }, { no: 2, adet: 3, makineId: b, kisiId: null }]]]));
        const c = await hatali(e.id, { hurdaNedeniKodu: 'HP-TK', adet: 1, saglamdan: true, ...(payNo === undefined ? {} : { payNo }) }).finally(() => { planPaylariCozucusu(null); });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const satirlar = await o().sahip.sorgu<{ adet: number; m: number | null }>('SELECT adet, makine_id AS m FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id', [ie]);
        return { a: y.makine, b, satirlar };
      };
      const baska = await kur((_a, b) => [b]);
      assert.deepEqual(baska.satirlar, [{ adet: 4, m: baska.b }, { adet: -1, m: baska.b }]);
      const makinesiz = await kur(() => []);
      assert.deepEqual(makinesiz.satirlar, [{ adet: 4, m: null }, { adet: -1, m: null }]);
      const ikili = await kur((a, b) => [a, b], 'b');
      assert.deepEqual(ikili.satirlar, [{ adet: 4, m: ikili.b }, { adet: -1, m: null }]);
      const payli = await kur((a, b) => [a, b], 'b', 2);
      assert.deepEqual(payli.satirlar, [{ adet: 4, m: payli.b }, { adet: -1, m: payli.b }], 'verilen payın makinesi açıksa ona yazılır');
    });

    test('lotlu işte düşme ve ayırma aynı lottadır', async (t) => {
      const bagi = uretimEmirleriBaglari().find((x) => x.ad === 'hatalı parça -> stok -K lotu');
      assert.ok(bagi && !bagi.eksik, 'kablolamada -K bağı yok');
      bagi.kur();
      t.after(() => { karantinaCozucusuKaydet(null); });
      const [a, b] = [await istasyon(), await istasyon()];
      const { id, adimlar: [, ie] } = await ikinciAdimda(6, [a.makine, b.makine]);
      const lotNo = `UL-26${String(80000 + id)}`;
      const ul = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 90, $2, $3, $4, 6) RETURNING id`,
        [id, urunNo, yoneticiId, lotNo]))!.id;
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 6, refakatPartisiId: ul }, { isEmriId: ie }));
      const c = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 2, refakatPartisiId: ul, saglamdan: true });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(c.govde.karantinaLotu?.lotNo, `${lotNo}-H`);
      assert.deepEqual((await o().sahip.sorgu<{ adet: number; lot: number | null }>(
        'SELECT adet, refakat_partisi_id AS lot FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id', [ie])), [{ adet: 6, lot: ul }, { adet: -2, lot: ul }]);
    });

    test('iki lotlu işte seçilen lottan düşer: başka lotun karar bekleyeni eksilmez, kalite reddi iki lotu da doğru bırakır', async () => {
      const kur = async () => {
        const { id, ie } = await sayilmis(12, 1);
        const lotAc = async (sira: number) => (await o().sahip.tek<{ id: number }>(
          `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, $2, $3, $4, $5, 6) RETURNING id`,
          [id, sira, urunNo, yoneticiId, `UL-26${String(70000 + id * 10 + sira - 90)}`]))!.id;
        const say = (adet: number, lot: number | undefined, kararBekliyor: boolean) => tx((db) => emirSayim(
          db, op(), id, { tur: 'saglam', adet, ...(lot === undefined ? {} : { refakatPartisiId: lot }) }, { isEmriId: ie, kararBekliyor }));
        const net = async () => Object.fromEntries((await o().sahip.sorgu<{ k: string; n: number }>(
          `SELECT coalesce(refakat_partisi_id::text, '-') || ' ' || tur AS k, sum(adet)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1
            GROUP BY refakat_partisi_id, tur HAVING sum(adet) <> 0`, [ie])).map((x) => [x.k, x.n]));
        await say(-1, undefined, false);
        const ayir = (adet: number, lot: number) => hatali(id, { hurdaNedeniKodu: 'HP-TK', adet, refakatPartisiId: lot, saglamdan: true });
        return { id, a: await lotAc(90), b: await lotAc(91), say, net, ayir };
      };
      const x = await kur();
      await x.say(1, x.a, true);
      await x.say(3, x.b, false);
      const c = await x.ayir(1, x.b);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await x.net(), { [`${x.a} karar_bekliyor`]: 1, [`${x.b} saglam`]: 2 });
      await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, x.id, 'ret'));
      assert.deepEqual(await x.net(), { [`${x.a} red`]: 1, [`${x.b} saglam`]: 2 });

      const y = await kur();
      await y.say(1, y.a, true);
      const ret = await y.ayir(1, y.b);
      assert.equal(ret.durum, 409, 'parça sayılmış ama başka lotta');
      assert.equal((ret.govde as { mesaj?: string }).mesaj, LOTTA_SAYILMIS_YOK);
      assert.equal((await y.ayir(1, y.a)).durum, 200);
      assert.deepEqual(await y.net(), {});

      const z = await kur();
      await z.say(1, undefined, true);
      assert.equal((await z.ayir(1, z.b)).durum, 200, 'lotu yazılmamış sayım ayrılır');

      // Lotun sağlamı yeterken lotu yazılmamış bekleyene dokunulmaz: kalite onu reddederse ayrılan parça lotta sağlam kalırdı.
      const v = await kur();
      await v.say(1, undefined, true);
      await v.say(2, v.b, false);
      assert.equal((await v.ayir(1, v.b)).durum, 200);
      assert.deepEqual(await v.net(), { '- karar_bekliyor': 1, [`${v.b} saglam`]: 1 });

      // Bekleyen sayım eski kartta (a), lotun numarası değişti, bugün b: aynı lottur, ayrılır.
      const w = await kur();
      await w.say(1, w.a, true);
      lotSoyuCozucusuKaydet(() => Promise.resolve([{ tur: 'birlesme', ust: w.a, alt: w.b }]));
      try {
        const d = await w.ayir(1, w.b);
        assert.equal(d.durum, 200, JSON.stringify(d.govde));
      } finally { lotSoyuCozucusuKaydet(null); }
    });

    test('geri alınan kayıt parçayı sayılmamışa döndürür; adım bitmişse ayrılmaz', async () => {
      const { id, ie } = await sayilmis(6, 3);
      const c = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 1, saglamdan: true });
      await tx((db) => hataliKaydiIptal(db, op().id, id, c.govde.kayitId));
      assert.deepEqual(await sayaclari(ie), { saglam: 2, bekleyen: 0, hatali: 0 });
      assert.equal((await ayrinti(id)).adet, 6);
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 4 }, { isEmriId: ie }));
      await tx((db) => emirBitir(db, op(), id));
      assert.equal((await hatali(id, { isEmriId: ie, hurdaNedeniKodu: 'HP-TK', adet: 1, saglamdan: true })).durum, 409);
      assert.deepEqual(await sayaclari(ie), { saglam: 6, bekleyen: 0, hatali: 0 });
    });
  });

  // 4620 D5c (Test D5c bakışı): uç üzerinden uçtan uca. Kablolamadaki stok çözücüsü bağlı değilse -H doğmaz; bu test onu görür.
  test('4620 D5c: üretim lotlu işte hatalı kaydı aynı işlemde -H doğurur; aynı istek kimliği tek -H; yetkisiz 403 ve -H yok', async (t) => {
    // Gerçek kablolamadaki bağ kurulur (bağ silinirse test düşer); test sonunda çözücü kaldırılır, öteki testler stoksuz kalır.
    const bagi = uretimEmirleriBaglari().find((x) => x.ad === 'hatalı parça -> stok -K lotu');
    assert.ok(bagi && !bagi.eksik, 'kablolamada -K bağı yok');
    bagi.kur();
    t.after(() => { karantinaCozucusuKaydet(null); });
    const [a, b] = [await istasyon(), await istasyon()];
    const { id, adimlar: [, ie2] } = await ikinciAdimda(6, [a.makine, b.makine]);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 3 }, { isEmriId: ie2 }));
    const lotNo = `UL-26${String(90000 + id)}`;
    const ul = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 90, $2, $3, $4, 6) RETURNING id`,
      [id, urunNo, yoneticiId, lotNo]))!.id;
    const kLotlari = async () => (await o().sahip.sorgu<{ lot: string }>(
      "SELECT r.lot_no AS lot FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi r ON r.id = s.alt_refakat_partisi_id WHERE s.ust_refakat_partisi_id = $1 AND s.tur = 'karantina' ORDER BY r.id", [ul])).map((r) => r.lot);
    const yetkisiz = await istek('planlama_proje', 'POST', `/uretim-emirleri/${id}/hatali`, { hurdaNedeniKodu: 'HP-TK', adet: 1, refakatPartisiId: ul });
    assert.equal(yetkisiz.durum, 403);
    assert.deepEqual(await kLotlari(), [], 'yetkisizde -H yok');
    const kimlik = randomUUID();
    const yolla = () => app.inject({
      method: 'POST', url: `/api/uretim-emirleri/${id}/hatali`, headers: { cookie: cerezler.get('operator') ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik },
      payload: { hurdaNedeniKodu: 'HP-TK', adet: 2, refakatPartisiId: ul },
    });
    const ilk = await yolla();
    assert.equal(ilk.statusCode, 200, ilk.body);
    assert.deepEqual(hataliCevabi.parse(ilk.json()).karantinaLotu?.lotNo, `${lotNo}-H`, ilk.body);
    const ikinci = await yolla();
    assert.deepEqual(ikinci.json(), ilk.json(), 'aynı istek kimliği ikinci -H açmaz');
    assert.deepEqual(await kLotlari(), [`${lotNo}-H`]);
    const baska = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no) SELECT id, 91, $2, $3, $4 FROM uretim_emri WHERE id <> $1 ORDER BY id LIMIT 1 RETURNING id`,
      [id, urunNo, yoneticiId, `${lotNo}9`]))!.id;
    const kayitOnce = (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [id]))!.n;
    const red = await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 1, refakatPartisiId: baska });
    assert.equal(red.durum, 400, JSON.stringify(red.govde));
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [id]))!.n, kayitOnce, 'kart reddinde hatalı kaydı da geri döner');
  });

  test('4620 D5c2: üretim lotunda hurda sayımı kural geçişidir: Uyarır yazar ve iz bırakır; Durdurur ne sayım ne iz; lotsuz işte kural yok; stok hareketi değişmez', async (t) => {
    // Gerçek kablolamadaki bağ kurulur (bağ silinirse test düşer); çözücü ve hurda dinleyicisi test sonunda kaldırılır.
    const bagi = uretimEmirleriBaglari().find((x) => x.ad === 'sayım üretim lotunda mı -> stok');
    assert.ok(bagi && !bagi.eksik, 'kablolamada lotlu sayım bağı yok');
    bagi.kur();
    // Fire çıkışı yolu (hurda sayım -> stok) bugünkü gibi çağrılmalı; çağrılar sayılır.
    const fireCagrilari: string[] = [];
    const birak = hurdaSayimDinle(async (db, olay) => { fireCagrilari.push(olay.fark); return hurdaSayimiYansitUyarili(db, olay); });
    t.after(async () => {
      lotluSayimCozucusuKaydet(null); birak();
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-lotta-hurda'");
    });
    const nedenId = (await o().sahip.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HP-TK'"))!.id;
    const kip = (deger: 'gec' | 'durdur') => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-lotta-hurda', to_jsonb($1::text), $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [deger, yoneticiId]);
    const izler = async (emir: number) => (await o().sahip.sorgu<{ kural: string; kip: string; eylem: string; adim: number | null }>(
      'SELECT kural, kip, eylem, is_emri_id AS adim FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 ORDER BY id', [emir]));
    const hurdalar = async (emir: number) => (await o().sahip.tek<{ n: number }>(
      "SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [emir]))!.n;
    const hareket = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n;
    const hurda = (emir: number, adim: number, adet: number, kart: number | undefined, kisi = op()) =>
      tx((db) => emirSayim(db, kisi, emir, { tur: 'hurda', adet, hurdaNedeniId: nedenId, ...(kart === undefined ? {} : { refakatPartisiId: kart }) }, { isEmriId: adim }));
    const ulAc = async (emir: number, sira: number) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, $2, $3, $4, $5, 6) RETURNING id`,
      [emir, sira, urunNo, yoneticiId, `UL-26${String(80000 + emir * 10 + sira)}`]))!.id;
    const iki = async () => [(await istasyon()).makine, (await istasyon()).makine];

    // Lotsuz iş (bugünkü yol): kural yok, iz yok; stok hareketi farkı karşılaştırma tabanıdır.
    const duz = await ikinciAdimda(6, await iki());
    const h0 = await hareket();
    const r0 = await hurda(duz.id, duz.adimlar[1]!, 1, undefined);
    assert.doesNotMatch(r0.uyari ?? '', /Üretim lotunda/);
    assert.deepEqual(await izler(duz.id), []);
    const tabanFark = (await hareket()) - h0;

    // Numaralı kartla Uyarır (varsayılan): sayım yazılır, iz 'lotta-hurda' kip 'gec', uyarı döner; stok hareketi farkı lotsuzla aynı.
    const e = await ikinciAdimda(6, await iki());
    const ie2 = e.adimlar[1]!;
    const ul = await ulAc(e.id, 90);
    const h1 = await hareket();
    const r1 = await hurda(e.id, ie2, 1, ul);
    assert.match(r1.uyari ?? '', /Üretim lotunda hurda yazıldı/);
    assert.equal(await hurdalar(e.id), 1);
    assert.deepEqual(await izler(e.id), [{ kural: 'lotta-hurda', kip: 'gec', eylem: 'sayim', adim: ie2 }]);
    assert.equal((await hareket()) - h1, tabanFark, 'lot kuralı stok hareketi eklemez, çıkarmaz');
    assert.deepEqual(fireCagrilari.map(Number), [1, 1], 'fire çıkışı yolu lotsuzda da lotluda da bir kez çağrılır');

    // Düzeltme (eksi hurda) kural sormaz, iz eklemez.
    await hurda(e.id, ie2, -1, ul);
    assert.equal(await hurdalar(e.id), 0);
    assert.equal((await izler(e.id)).length, 1);

    // Durdurur: 409, sayım da iz de yazılmaz.
    await kip('durdur');
    const cagriOnce = fireCagrilari.length;
    await assert.rejects(hurda(e.id, ie2, 1, ul), (h: unknown) => h instanceof UygulamaHatasi && /Üretim lotunda hurda sayılmaz/.test(h.message));
    assert.equal(await hurdalar(e.id), 0);
    assert.equal(fireCagrilari.length, cagriOnce, 'Durdurur fire çıkışına ulaşmaz');
    assert.equal((await izler(e.id)).length, 1);

    // Kartsız sayımda emir lot akışındaysa kural yine işler; eski (numarasız) kartla ve akış dışı emirde işlemez.
    await kip('gec');
    await o().sahip.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [e.id, yoneticiId]);
    await hurda(e.id, ie2, 1, undefined);
    assert.equal((await izler(e.id)).length, 2);
    const eski = await ikinciAdimda(6, await iki());
    const eskiKart = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id) VALUES ($1, 90, $2, $3) RETURNING id', [eski.id, urunNo, yoneticiId]))!.id;
    await hurda(eski.id, eski.adimlar[1]!, 1, eskiKart);
    assert.deepEqual(await izler(eski.id), []);

    // Kolda kartsız hurda: kolun kendisi lot akışında değil, üst emir akıştaysa kural işler (Test D5c2 kod bakışı, plan satırı "kolda hurda").
    const [ka, kb, kc] = [await istasyon(), await istasyon(), await istasyon()];
    const ana = await ikinciAdimda(10, [ka.makine, kb.makine, kc.makine]);
    await tx((db) => emirSayim(db, op(), ana.id, { tur: 'saglam', adet: 3 }));
    const kolu = hataliCevabi.parse((await hatali(ana.id, { hurdaNedeniKodu: 'HP-TK', adet: 2 })).govde);
    assert.equal(kolu.kolAcildi, true);
    await tx((db) => hataliKarariVer(db, yonetici, kolu.kayitId, { karar: 'rework', not: 'yeniden işlenir', ncrKimlik: null }));
    const rwAdim = (await adimlari(kolu.hedefEmir.id)).find((x) => x.tur === 'rework')!;
    const yazildi = await istek('planlama_proje', 'POST', `/adimli-emirler/${kolu.hedefEmir.id}/is-emirleri/${rwAdim.id}/rework-adimi`, rework((await ayrinti(kolu.hedefEmir.id)).surum, ka.makine));
    assert.equal(yazildi.durum, 200, JSON.stringify(yazildi.govde));
    await tx((db) => emirBaslat(db, op(), kolu.hedefEmir.id));
    await hurda(kolu.hedefEmir.id, rwAdim.id, 1, undefined);
    assert.deepEqual(await izler(kolu.hedefEmir.id), [], 'üst emir akışta değilken kolda iz yok');
    await o().sahip.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [ana.id, yoneticiId]);
    await hurda(kolu.hedefEmir.id, rwAdim.id, 1, undefined);
    assert.deepEqual((await izler(kolu.hedefEmir.id)).map((x) => [x.kural, x.adim]), [['lotta-hurda', rwAdim.id]], 'üst emir akıştayken kolun kartsız hurdası iz yazar');

    // Yetkisiz kişinin sayımı reddedilir, iz kalmaz.
    const once = (await izler(e.id)).length;
    await assert.rejects(hurda(e.id, ie2, 1, ul, kim('planlama_proje')));
    assert.equal((await izler(e.id)).length, once);

    // Bağ kaldırılınca kural uygulanmaz (çözücü yoksa lotlu sayılmaz).
    lotluSayimCozucusuKaydet(null);
    await hurda(e.id, ie2, 1, ul);
    assert.equal((await izler(e.id)).length, once);
  });

  test('4620 D5c2 göç: iz kuralı lotta-hurda kabul eder, eski kuralların hepsi geçer, uydurma kural reddedilir', async () => {
    const e = await ac(2, [(await istasyon()).makine]);
    const ekle = (kural: string) => o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti, makine_idleri, hazirlik_maddesi)
       VALUES ($1, $2, $3::text, CASE WHEN $3 = ANY($4::text[]) THEN 'elle' ELSE 'gec' END, 'sayim', NULL, 'deneme', '{}', CASE WHEN $3 = 'hazirlik-maddesi' THEN 'cnc' END)`,
      [e.id, yoneticiId, kural, ['ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok', 'fason-gidis-asimi']]);
    for (const k of ['makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi', 'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli',
      'durusta-sayim', 'muayene-belgesi', 'kisi-karti', 'hedef-asimi', 'eksik-bitirme', 'talimat-eksigi', 'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi',
      'malzeme-yok', 'bekleme-bitmedi', 'emir-beklemede', 'ilk-parca-bitirme', 'fason-gidis-asimi', 'smartes-calisiyor', 'lotta-hurda']) await ekle(k);
    await assert.rejects(ekle('lotta-uydurma'), /emir_adimi_kural_gecisi_kural_degeri/);
    // 4697 (Risk K2): kısıt sözleşmedeki bütün kuralları kabul eder; sonraki göç önceki değeri düşürürse kırılır.
    const elle = new Set<string>(ELLE_GECIS_KURALLARI);
    for (const k of GECIS_DEFTERI_KURALLARI) {
      await o().sahip.sorgu(
        `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti, makine_idleri, hazirlik_maddesi)
         VALUES ($1, $2, $3::text, $4, 'baslat', NULL, 'deneme', '{}', CASE WHEN $3 = 'hazirlik-maddesi' THEN 'cnc' END)`, [e.id, yoneticiId, k, elle.has(k) ? 'elle' : 'gec']);
    }
  });

  test('4620 D5d: kalite kararı -H lotunu kapatır; hurdada ikinci lot doğmaz, rework -W doğurur (stoksuz); kabul, şartlı kabul ve red alt lot doğurmaz', async (t) => {
    // Gerçek kablolamadaki iki bağ kurulur (biri silinirse test düşer); test sonunda çözücüler kaldırılır.
    for (const ad of ['hatalı parça -> stok -K lotu', 'kalite kararı -> stok -K lotu (-H, -W)']) {
      const b = uretimEmirleriBaglari().find((x) => x.ad === ad);
      assert.ok(b && !b.eksik, `kablolamada bağ yok: ${ad}`);
      b.kur();
    }
    t.after(() => { karantinaCozucusuKaydet(null); karantinaKarariCozucusuKaydet(null); });
    const lot = (id: number) => o().sahip.tek<{ lot: string; karar: string | null; kayit: number | null; emir: number; adet: number | null }>(
      'SELECT lot_no AS lot, kalite_karari AS karar, hatali_kaydi_id AS kayit, uretim_emri_id AS emir, adet FROM stok_refakat_partisi WHERE id = $1', [id]);
    const altlar = async (ustId: number) => (await o().sahip.sorgu<{ lot: string; tur: string; miktar: string; emir: number }>(
      `SELECT r.lot_no AS lot, s.tur, s.miktar::text AS miktar, r.uretim_emri_id AS emir FROM stok_uretim_lotu_soyu s
         JOIN stok_refakat_partisi r ON r.id = s.alt_refakat_partisi_id WHERE s.ust_refakat_partisi_id = $1 ORDER BY r.id`, [ustId]));
    const partisi = async (id: number) => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_parti WHERE refakat_partisi_id = $1', [id]))!.n;
    const ulluIs = async (no: number) => {
      const { id, adimlar: [, ie2] } = await ikinciAdimda(20, [(await istasyon()).makine, (await istasyon()).makine]);
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 4 }, { isEmriId: ie2 }));
      const lotNo = `UL-26${String(70000 + no)}`;
      const ul = (await o().sahip.tek<{ id: number }>(
        'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 90, $2, $3, $4, 12) RETURNING id',
        [id, urunNo, yoneticiId, lotNo]))!.id;
      return { id, ul, lotNo };
    };
    const ayir = async (emir: number, ul: number, adet: number) => {
      const c = await hatali(emir, { hurdaNedeniKodu: 'HP-TK', adet, refakatPartisiId: ul });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const h = hataliCevabi.parse(c.govde);
      assert.ok(h.karantinaLotu);
      return { kayitId: h.kayitId, k: h.karantinaLotu, hedef: h.hedefEmir.id };
    };
    const karar = (kayitId: number, k: 'hurda' | 'red' | 'rework' | 'kabul' | 'sartli_kabul', kim = yonetici) =>
      tx((db) => hataliKarariVer(db, kim, kayitId, { karar: k, not: k === 'sartli_kabul' ? 'ölçü sınırda, kabul' : null, ncrKimlik: null }));

    const a = await ulluIs(1);
    // Hurda: -H bağı doğumda yazılır; karar -H'yi hurda lotu yapar, alt lot doğmaz; -H stok partisi taşımaz.
    const h1 = await ayir(a.id, a.ul, 1);
    assert.equal((await lot(h1.k.id))?.kayit, h1.kayitId, '-H hatalı kaydına bağlı doğar');
    await red(karar(h1.kayitId, 'hurda', op()), 'Bu işlem için yetkiniz yok.');
    assert.equal((await lot(h1.k.id))?.karar, null, 'yetkisiz kararda -H açık kalır');
    await karar(h1.kayitId, 'hurda');
    assert.equal((await lot(h1.k.id))?.karar, 'hurda');
    assert.deepEqual([h1.k.lotNo, await altlar(h1.k.id)], [`${a.lotNo}-H`, []]);
    await red(karar(h1.kayitId, 'rework'), HATALI_KARAR_VERILMIS);
    assert.equal((await altlar(h1.k.id)).length, 0, 'ikinci karar alt lot doğurmaz');

    // Rework: -W1 (W sayacı H'den ayrı), kararın emri (kol yolunda kol, D7c); uyarı kartı söyler; stoksuz.
    const r1 = await ayir(a.id, a.ul, 1);
    assert.equal(r1.k.lotNo, `${a.lotNo}-H02`);
    const rw = await karar(r1.kayitId, 'rework');
    assert.match(rw.uyari ?? '', new RegExp(`lot ${a.lotNo}-W1 kartı basılsın`));
    const [w1] = await altlar(r1.k.id);
    assert.deepEqual(w1, { lot: `${a.lotNo}-W1`, tur: 'rework', miktar: '1.000', emir: r1.hedef });
    const wId = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE lot_no = $1', [w1!.lot]))!.id;
    assert.deepEqual([await partisi(wId), await partisi(h1.k.id)], [0, 0], '-W ve -H stok partisi taşımaz (D7)');

    // Kabul, şartlı kabul, red: alt lot yok, -H kararla kapanır.
    for (const k of ['kabul', 'sartli_kabul', 'red'] as const) {
      const x = await ayir(a.id, a.ul, 1);
      await karar(x.kayitId, k);
      assert.deepEqual([(await lot(x.k.id))?.karar, (await altlar(x.k.id)).length], [k, 0], k);
    }

    // Kalite sayımı reddedilirse (stok yansıması hata verir) aynı işlem geri döner: -W doğmaz, -H kararsız, sayaç ilerlemez.
    const g = await ayir(a.id, a.ul, 1);
    const birak = saglamSayimDinle(async () => { throw new Error('stok yansıması reddetti'); });
    try {
      await assert.rejects(karar(g.kayitId, 'rework'), /stok yansıması reddetti/);
    } finally { birak(); }
    assert.deepEqual([(await lot(g.k.id))?.karar, (await altlar(g.k.id)).length], [null, 0]);
    await karar(g.kayitId, 'rework');
    assert.equal((await altlar(g.k.id))[0]?.lot, `${a.lotNo}-W2`, 'geri alınan karar W sayacını ilerletmemiş');

    // Bağsız -K (D5c penceresi): aynı anda doğan tek aday eşlenir; zamanı tutmayan aday lotsuz karar + uyarı, -K açık kalır.
    const bagsiz = await ayir(a.id, a.ul, 1);
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET hatali_kaydi_id = NULL WHERE id = $1', [bagsiz.k.id]);
    await karar(bagsiz.kayitId, 'kabul');
    assert.deepEqual([(await lot(bagsiz.k.id))?.karar, (await lot(bagsiz.k.id))?.kayit], ['kabul', bagsiz.kayitId], 'aynı anda doğan bağsız -K eşlenir ve bağlanır');
    const kayma = await ayir(a.id, a.ul, 1);
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET hatali_kaydi_id = NULL, kayit_zamani = kayit_zamani - interval '1 minute' WHERE id = $1", [kayma.k.id]);
    const uyarili = await karar(kayma.kayitId, 'hurda');
    assert.match(uyarili.uyari ?? '', /Hatalı lotu bulunamadı/);
    assert.deepEqual([(await lot(kayma.k.id))?.karar, (await altlar(kayma.k.id)).length], [null, 0]);

    // Lotsuz iş: karar bugünkü gibi, lot yazılmaz.
    const duz = await ikinciAdimda(6, [(await istasyon()).makine, (await istasyon()).makine]);
    await tx((db) => emirSayim(db, op(), duz.id, { tur: 'saglam', adet: 3 }, { isEmriId: duz.adimlar[1]! }));
    const dh = hataliCevabi.parse((await hatali(duz.id, { hurdaNedeniKodu: 'HP-TK', adet: 1 })).govde);
    assert.equal(dh.karantinaLotu, null);
    const dk = await karar(dh.kayitId, 'rework');
    assert.doesNotMatch(dk.uyari ?? '', /lot |Hatalı lotu/);
  });

  /* ---------------- 4019: hatalı kaydının makinesi ve kapsamı ---------------- */

  const kaydinMakinesi = async (kayitId: number): Promise<number | null> =>
    (await o().sahip.tek<{ m: number | null }>('SELECT makine_id AS m FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayitId]))?.m ?? null;
  const isMerkezi = async (ist: number): Promise<number> =>
    (await o().sahip.tek<{ id: number }>('SELECT is_merkezi_id AS id FROM istasyon WHERE id = $1', [ist]))!.id;
  const kapsamla = async (isMerkezleri: number[]): Promise<void> => {
    await o().sahip.sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [op().id]);
    for (const m of isMerkezleri) await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [op().id, m]);
  };

  test('4019: bölünmemiş adımda kayıt adımın makinesini taşır; listede makine görünür, eski (makinesiz) satır null okunur, karar makineyi değiştiremez', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id, adimlar: [, ie2] } = await ikinciAdimda(6, [a.makine, b.makine, c.makine]);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 3 }, { isEmriId: ie2 }));
    const cevap = await hatali(id, { isEmriId: ie2, hurdaNedeniKodu: 'HP-TK', adet: 1 });
    assert.equal(cevap.durum, 200, JSON.stringify(cevap.govde));
    const { kayitId } = hataliCevabi.parse(cevap.govde);
    assert.equal(await kaydinMakinesi(kayitId), b.makine);
    const okunan = async () => hataliListeCevabi.parse((await istek('planlama_proje', 'GET', `/hatali-parcalar?emirId=${id}`)).govde).kayitlar.find((k) => k.id === kayitId);
    assert.deepEqual((await okunan())?.makine, { id: b.makine, kod: (await o().sahip.tek<{ kod: string }>('SELECT kod FROM makine WHERE id = $1', [b.makine]))!.kod, ad: 'Tezgah' });

    await assert.rejects(o().sahip.sorgu(
      "UPDATE uretim_emirleri_hatali_kaydi SET karar = 'hurda', karar_kisi_id = $2, karar_zamani = now(), rework_is_emri_id = NULL, tekrar_is_emri_id = NULL, makine_id = $3 WHERE id = $1",
      [kayitId, yoneticiId, a.makine]), /bir kez karar/);
    // Göç öncesi satır: makine sütunu boştur (göç değer uydurmaz); okuma null döner, ekran "—" yazar.
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi DISABLE TRIGGER uretim_emirleri_hatali_kaydi_karar_bir_kez');
    try {
      await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET makine_id = NULL WHERE id = $1', [kayitId]);
    } finally {
      await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi ENABLE TRIGGER uretim_emirleri_hatali_kaydi_karar_bir_kez');
    }
    assert.equal((await okunan())?.makine, null);
  });

  test('4804: hatalı ayrılan parça kararı verilene ya da geri alınana kadar makinede karar bekler; ilk parça bekleyeni ayrıdır, iki kez sayılmaz', async () => {
    const [a, b] = [await istasyon(), await istasyon()];
    const { id, adimlar: [, ie2] } = await ikinciAdimda(12, [a.makine, b.makine]);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 5 }, { isEmriId: ie2 }));
    const say = async () => {
      const l = (await makineSayimAnlari(o().vt, [b.makine], '2000-01-01T00:00:00Z', '2100-01-01T00:00:00Z')).get(b.makine) ?? [];
      return { saglam: l.reduce((t, x) => t + x.saglam, 0), kararBekleyen: l.reduce((t, x) => t + x.kararBekleyen, 0) };
    };
    const ayir = async (adet: number) => hataliCevabi.parse((await hatali(id, { isEmriId: ie2, hurdaNedeniKodu: 'HP-TK', adet })).govde).kayitId;
    assert.deepEqual(await say(), { saglam: 5, kararBekleyen: 0 });
    const kalan = await ayir(2);
    const donen = await ayir(1);
    assert.deepEqual(await say(), { saglam: 5, kararBekleyen: 3 });
    await tx((db) => hataliKaydiIptal(db, op().id, id, donen));
    assert.deepEqual(await say(), { saglam: 5, kararBekleyen: 2 }, 'geri alınan beklemez');
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }, { isEmriId: ie2, kararBekliyor: true }));
    assert.deepEqual(await say(), { saglam: 5, kararBekleyen: 3 }, 'ilk parça bir kez sayılır');
    await tx((db) => hataliKarariVer(db, yonetici, kalan, { karar: 'hurda', not: null, ncrKimlik: null }));
    assert.deepEqual(await say(), { saglam: 5, kararBekleyen: 1 }, 'karar verilen beklemez');
  });

  test('4019: bölünmüş adımda iki payın hatalısı kendi makinesine yazılır; pay bilgisi yoksa adımın ataması', async () => {
    const [a, b, c, d] = [await istasyon(), await istasyon(), await istasyon(), await istasyon()];
    const { id, adimlar: [, ie2] } = await ikinciAdimda(10, [a.makine, b.makine]);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 6 }, { isEmriId: ie2 }));
    planPaylariCozucusu(async () => new Map([[ie2!, [{ no: 1, adet: 5, makineId: c.makine, kisiId: null }, { no: 2, adet: 5, makineId: d.makine, kisiId: null }]]]));
    try {
      const yaz = async (govde: Record<string, unknown>): Promise<number | null> => {
        const r = await hatali(id, { isEmriId: ie2, hurdaNedeniKodu: 'HP-TK', adet: 1, ...govde });
        assert.equal(r.durum, 200, JSON.stringify(r.govde));
        return kaydinMakinesi(hataliCevabi.parse(r.govde).kayitId);
      };
      assert.equal(await yaz({ payNo: 1 }), c.makine);
      assert.equal(await yaz({ payNo: 2 }), d.makine);
      assert.equal(await yaz({}), b.makine, 'pay bilgisi yoksa adımın ataması');
    } finally {
      planPaylariCozucusu(null);
    }
  });

  test('4019: kapsam sayımınkiyle aynı: sayım kabul edilen yerde hatalı da kabul, sayımın reddedildiği yerde hatalı da reddedilir', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const { id, adimlar: [, ie2] } = await ikinciAdimda(10, [a.makine, b.makine]);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 6 }, { isEmriId: ie2 }));
    // Adım başka iş merkezindeki makineye (c) verilmiş: sayım da hatalı da o makinenin iş merkezinin kapsamını ister (3784).
    sahaAtamasiCozucusu(async (_db, isEmriId) => (isEmriId === ie2 ? { tur: 'makine', id: c.makine, hedef: 'HPMK', istasyonId: c.ist } : null));
    // Yetkin olunan istasyonun iş merkezi kısıta eklenir (istasyonlar izinliIsMerkezleri); kısıt yalnız kisi_is_merkezi ile ölçülsün.
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1 AND istasyon_id = ANY($2::int[])', [op().id, [b.ist, c.ist]]);
    try {
      await kapsamla([await isMerkezi(b.ist)]);
      await red(tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }, { isEmriId: ie2 })), KAPSAM_DISI);
      const r = await hatali(id, { isEmriId: ie2, hurdaNedeniKodu: 'HP-TK', adet: 1 });
      assert.deepEqual([r.durum, (r.govde as { mesaj?: string }).mesaj], [403, KAPSAM_DISI], 'adımın kayıtlı istasyonunun kapsamı yetmez');

      await kapsamla([await isMerkezi(c.ist)]);
      await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }, { isEmriId: ie2 }));
      const k = await hatali(id, { isEmriId: ie2, hurdaNedeniKodu: 'HP-TK', adet: 1 });
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
      assert.equal(await kaydinMakinesi(hataliCevabi.parse(k.govde).kayitId), c.makine, 'saha ataması makineyse o makine');
    } finally {
      sahaAtamasiCozucusu(null);
      await kapsamla([]);
      await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2), ($1, $3)', [op().id, b.ist, c.ist]);
    }
  });

  test('4027 a: payın hatalısı payın makinesinin iş merkezi kapsamıyla denetlenir; o merkezin kapsamı olmayan reddedilir', async () => {
    const [a, b, c, d] = [await istasyon(), await istasyon(), await istasyon(), await istasyon()];
    const { id, adimlar: [, ie2] } = await ikinciAdimda(10, [a.makine, b.makine]);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 6 }, { isEmriId: ie2 }));
    planPaylariCozucusu(async () => new Map([[ie2!, [{ no: 1, adet: 5, makineId: c.makine, kisiId: null }, { no: 2, adet: 5, makineId: d.makine, kisiId: null }]]]));
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1 AND istasyon_id = ANY($2::int[])', [op().id, [b.ist, c.ist, d.ist]]);
    try {
      await kapsamla([await isMerkezi(d.ist)]);
      const iki = await hatali(id, { isEmriId: ie2, payNo: 2, hurdaNedeniKodu: 'HP-TK', adet: 1 });
      assert.equal(iki.durum, 200, JSON.stringify(iki.govde));
      const bir = await hatali(id, { isEmriId: ie2, payNo: 1, hurdaNedeniKodu: 'HP-TK', adet: 1 });
      assert.deepEqual([bir.durum, (bir.govde as { mesaj?: string }).mesaj], [403, KAPSAM_DISI], 'başka payın iş merkezi');
    } finally {
      planPaylariCozucusu(null);
      await kapsamla([]);
      await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2), ($1, $3), ($1, $4)', [op().id, b.ist, c.ist, d.ist]);
    }
  });

  test('4219 D3: terminal sayımı kaynağını terminal, Kalite Merkezi kararı elle yazar; ilk parça kararının düzeltme satırı boş kalır; kısıt yalnız bilinen kaynağı alır', async () => {
    const [a, b] = [await istasyon(), await istasyon()];
    const { id } = await ikinciAdimda(10, [a.makine, b.makine]);
    const kaynaklar = async (emirId: number) => (await o().sahip.sorgu<{ tur: string; adet: number; kaynak: string | null; karar: boolean }>(
      'SELECT tur, adet, kaynak, karar_veren_kisi_id IS NOT NULL AS karar FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id', [emirId]));
    assert.deepEqual((await kaynaklar(id)).map((x) => [x.tur, x.adet, x.kaynak, x.karar]), [
      ['karar_bekliyor', 1, 'terminal', false], ['karar_bekliyor', -1, null, true], ['saglam', 1, null, true], ['saglam', 9, 'terminal', false],
    ]);
    const nedenId = (await o().sahip.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HP-TK'"))!.id;
    await tx((db) => emirSayim(db, op(), id, { tur: 'hurda', adet: 1, hurdaNedeniId: nedenId }));
    assert.deepEqual((await kaynaklar(id)).slice(-1).map((x) => [x.tur, x.kaynak]), [['hurda', 'terminal']]);

    const h = hataliCevabi.parse((await hatali(id, { hurdaNedeniKodu: 'HP-TK', adet: 1 })).govde);
    await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'hurda', not: null, ncrKimlik: null }));
    assert.deepEqual((await kaynaklar(h.hedefEmir.id)).map((x) => [x.tur, x.adet, x.kaynak]), [['hurda', 1, 'elle']]);
    // Terminal bitirmesi verilen adede eşitlerken yazdığı düzeltme satırı da terminal kaynaklıdır.
    await tx((db) => emirBitir(db, op(), id, 3));
    assert.deepEqual((await kaynaklar(id)).slice(-1).map((x) => [x.tur, x.adet, x.kaynak]), [['saglam', 3, 'terminal']]);

    const yaz = (kaynak: string) => o().sahip.sorgu(
      'INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, kaynak) VALUES ($1, $2, $3, \'saglam\', 1, true, $4)', [id, yoneticiId, a.ist, kaynak]);
    await yaz('elle');
    await assert.rejects(yaz('baska'), (h: unknown) => (h as { constraint?: string }).constraint === 'uretim_sayimi_kaynak_degeri');
  });
  test('4303: çok katmanlı emirde hatalı parçanın kalite, rework ve tekrar adımı hatalı adımın düğümünü alır', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const e = await acKatmanli(1, [a.makine, b.makine, c.makine]);
    await tx((db) => emirBaslat(db, op(), e.id));
    const cevap = await hatali(e.id, { isEmriId: e.adimlar[0], hurdaNedeniKodu: 'HP-TK', adet: 1 });
    assert.equal(cevap.durum, 200, JSON.stringify(cevap.govde));
    assert.equal(hataliCevabi.parse(cevap.govde).kolAcildi, false);
    const alt = ['0.1', e.alt, 10, '1.0000'];
    assert.deepEqual((await dugumleri(e.id)).map((x) => [x.op, x.tur, x.dugum, x.malzeme, x.kaynak, x.carpan]), [
      [10, 'rota', ...alt], [11, 'ek', ...alt], [12, 'rework', ...alt], [13, 'rework', ...alt], [20, 'rota', '0.1', e.alt, 20, '1.0000'], [30, 'rota', '0', urunNo, 10, '1.0000'],
    ], 'eklenen üç adım OP 10\'un düğümünü alır');
    // Kalite adımı bağımsızdır: hatalı adımın ardılı yoktur, sağlamsız kapanır; düğüm sonu sayılması çıktısını değiştirmez (çıktısı yok).
    assert.deepEqual(await sonlar(e.id), [10, 20]);
  });

  for (const karar of ['kabul', 'sartli_kabul', 'red', 'hurda'] as const) {
    test(`4303: düğüm sonu adımda hatalı parça; adım düğüm sonu kalır; ${karar} kararında rework ve tekrar kalkar, düğüm sonu kalite adımı olur`, async () => {
      const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
      const e = await acKatmanli(2, [a.makine, b.makine, c.makine]);
      await ikinciAdimaGec(e.id, 2);
      const h = hataliCevabi.parse((await hatali(e.id, { isEmriId: e.adimlar[1], hurdaNedeniKodu: 'HP-TK', adet: 2 })).govde);
      assert.equal(h.kolAcildi, false);
      assert.deepEqual((await dugumleri(e.id)).map((x) => [x.op, x.dugum, x.kaynak]), [[10, '0.1', 10], [20, '0.1', 20], [21, '0.1', 20], [22, '0.1', 20], [23, '0.1', 20], [30, '0', 10]]);
      // r1: kalite adımı bağımsız girdiğinden hatalı adımın ardılı kalmaz, düğüm sonu olarak kalır; önceki sağlamı düğüm malzemesiyle girmişse
      // düzeltmesi aynı anahtardan düşer. Kök adım tekrar adımını bekler.
      assert.deepEqual(await sonlar(e.id), [20, 23], 'hatalı adım düğüm sonu kalır; tekrar adımı da düğüm sonudur');
      await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar, not: karar === 'sartli_kabul' ? 'Deneme not' : null, ncrKimlik: null }));
      assert.deepEqual((await dugumleri(e.id)).map((x) => x.op), [10, 20, 21, 30]);
      assert.deepEqual(await sonlar(e.id), [20, 21], 'kalite adımı düğüm sonudur: kabulde sağlamı düğüm malzemesiyle çıkar');
    });
  }

  test('4303: kökteki hatalı adımın eklenenleri kök düğümünde; başa giren adım ilk adımın düğümünü alır; tek katmanlı emirde düğüm yok', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const e = await acKatmanli(1, [a.makine, b.makine, c.makine]);
    await tx((db) => adimlariKoy(db, yoneticiId, e.id, null, [
      { opNo: 5, ad: 'Deneme baş', operasyonTipiId: tipId, istasyonId: null, tur: 'ek', ekAciklama: 'Deneme', bagimlilik: 'bekleyen' },
    ]));
    await tx((db) => adimlariKoy(db, yoneticiId, e.id, 30, [
      { opNo: 35, ad: 'Deneme son', operasyonTipiId: tipId, istasyonId: null, tur: 'ek', ekAciklama: 'Deneme', bagimlilik: 'bekleyen' },
    ]));
    const satirlar = await dugumleri(e.id);
    assert.deepEqual(satirlar.filter((x) => x.op === 5 || x.op === 35).map((x) => [x.op, x.dugum, x.kaynak]), [[5, '0.1', 10], [35, '0', 10]]);

    const tek = await ac(1, [a.makine, b.makine]);
    await tx((db) => emirBaslat(db, op(), tek.id));
    await hatali(tek.id, { isEmriId: tek.adimlar[0], hurdaNedeniKodu: 'HP-TK', adet: 1 });
    assert.deepEqual((await dugumleri(tek.id)).map((x) => x.dugum), [null, null, null, null, null], 'tek katmanlı emirde eklenenler düğümsüz');
  });
  // 4304: çok katmanlı emirde hatalı parça kolu üstün patlatmasıyla açılır, kopya adımlar düğümünü taşır; kolun son adımı birleşme adımı
  // aynı düğümdeyse düğüm sonu değildir.
  const kolu = async (id: number) => (await o().sahip.tek<{ id: number; patlatma: number | null; birlesme: number | null }>(
    'SELECT id, patlatma_id AS patlatma, birlesme_op_no AS birlesme FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id DESC LIMIT 1', [id]))!;
  const patlatmasi = async (id: number) => (await o().sahip.tek<{ p: number | null }>('SELECT patlatma_id AS p FROM uretim_emri WHERE id = $1', [id]))!.p;
  async function ucuncuAdimaGec(id: number, adet: number): Promise<void> {
    await ikinciAdimaGec(id, adet);
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet }));
    await tx((db) => emirBitir(db, op(), id));
    await tx((db) => emirBaslat(db, op(), id));
  }

  test('4304: alt düğüm ortasındaki hatalı parça kolu üstün patlatması ve düğümleriyle açılır; kolun son adımı düğüm sonu değildir (birleşme aynı düğümde)', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const e = await acKatmanli(3, [a.makine, b.makine, c.makine]);
    await tx((db) => emirBaslat(db, op(), e.id));
    const h = hataliCevabi.parse((await hatali(e.id, { isEmriId: e.adimlar[0], hurdaNedeniKodu: 'HP-TK', adet: 1 })).govde);
    assert.equal(h.kolAcildi, true);
    const kol = await kolu(e.id);
    assert.deepEqual([kol.id, kol.patlatma, kol.birlesme], [h.hedefEmir.id, await patlatmasi(e.id), 20]);
    assert.deepEqual((await dugumleri(kol.id)).map((x) => [x.op, x.tur, x.dugum, x.malzeme, x.kaynak]), [
      [5, 'ek', '0.1', e.alt, 10], [6, 'rework', '0.1', e.alt, 10], [10, 'rota', '0.1', e.alt, 10],
    ], 'kopya adım üstteki düğümle; kalite ve rework kolun ilk adımının düğümünde');
    assert.deepEqual(await sonlar(kol.id), [], 'parça OP 20\'de (aynı düğüm) üste döner: kolda düğüm sonu yok');
    assert.deepEqual(await sonlar(e.id), [20], 'üstün düğüm sonu değişmez');
  });

  test('4304: düğüm sonundaki hatalı parçanın kolunda son adım düğüm sonudur (birleşme kökte); kökteki hatalı adımın kolu kök düğümünde', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const e = await acKatmanli(3, [a.makine, b.makine, c.makine]);
    await ikinciAdimaGec(e.id, 3);
    const h = hataliCevabi.parse((await hatali(e.id, { isEmriId: e.adimlar[1], hurdaNedeniKodu: 'HP-TK', adet: 1 })).govde);
    assert.deepEqual([h.kolAcildi, (await kolu(e.id)).birlesme], [true, 30]);
    assert.deepEqual((await dugumleri(h.hedefEmir.id)).map((x) => [x.op, x.dugum, x.kaynak]), [[15, '0.1', 20], [16, '0.1', 20], [20, '0.1', 20]]);
    assert.deepEqual(await sonlar(h.hedefEmir.id), [20], 'birleşme kökte: kolun son adımı alt parçayı verir');

    const [d, f, g] = [await istasyon(), await istasyon(), await istasyon()];
    const k = await acKatmanli(3, [d.makine, f.makine, g.makine]);
    await ucuncuAdimaGec(k.id, 3);
    const hk = hataliCevabi.parse((await hatali(k.id, { isEmriId: k.adimlar[2], hurdaNedeniKodu: 'HP-TK', adet: 1 })).govde);
    assert.equal(hk.kolAcildi, true);
    assert.deepEqual((await dugumleri(hk.hedefEmir.id)).map((x) => [x.op, x.dugum, x.malzeme, x.kaynak]), [[25, '0', urunNo, 10], [26, '0', urunNo, 10], [30, '0', urunNo, 10]]);
    assert.deepEqual(await sonlar(hk.hedefEmir.id), []);
  });

  test('4304: çok katmanlı kol bölünmez, birleştirilmez, birleşme planı ve rota uygulanmaz; iç içe kol patlatmayı taşır; üstün planlama bölmesi reddedilir', async () => {
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const e = await acKatmanli(4, [a.makine, b.makine, c.makine]);
    await tx((db) => emirBaslat(db, op(), e.id));
    const h = hataliCevabi.parse((await hatali(e.id, { isEmriId: e.adimlar[0], hurdaNedeniKodu: 'HP-TK', adet: 2 })).govde);
    const kolId = h.hedefEmir.id;
    const surum = async (id: number) => (await ayrinti(id)).surum;
    const cok = /Çok katmanlı emir bölünmez/;
    // Kol ayırma birleşme adımıyla istenir (4282 D6: birleşmesiz bölme "Partilere dağıt" iletisiyle önce düşer); çok katmanlı emirde o da reddedilir.
    await assert.rejects(tx(async (db) => partiyiBol(db, yonetici, kolId, { adimSira: 1, adet: 1, birlesmeOpNo: 30, surum: await surum(kolId) })), cok);
    await assert.rejects(tx(async (db) => partileriBirlestir(db, yonetici, e.id, { kaynakEmirId: kolId, surum: await surum(e.id), kaynakSurum: await surum(kolId) })), cok);
    await assert.rejects(tx(async (db) => birlesmePlani(db, yonetici, kolId, { birlesmeOpNo: null, surum: await surum(kolId) })), cok);
    await assert.rejects(tx(async (db) => isEmirleriniYenile(db, yonetici, kolId, { kaynakRotaRevizyonId: rev, isEmirleri: [] })), /Çok katmanlı emre rota ancak hiç başlamamışken/);
    await assert.rejects(tx(async (db) => partiyiBol(db, yonetici, e.id, { adimSira: 2, adet: 1, birlesmeOpNo: 30, surum: await surum(e.id) })), cok, 'üstün planlama bölmesi reddedilir (regresyon)');
    // İç içe: kolun kendi hatalı parça kolu (bölme yolu) patlatmayı ve düğümleri taşır.
    const ic = await tx(async (db) => kilitliEmriBol(db, yoneticiId, (await ustEmirBul(db, kolId, true))!, { adimSira: 1, adet: 1 }));
    assert.equal(await patlatmasi(ic), await patlatmasi(e.id));
    assert.deepEqual((await dugumleri(ic)).map((x) => x.dugum), ['0.1', '0.1', '0.1']);
  });

  for (const karar of ['kabul', 'sartli_kabul'] as const) {
    test(`4304: çok katmanlı emrin hatalı parça kolu ${karar} kararında üste katılır`, async () => {
      const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
      const e = await acKatmanli(3, [a.makine, b.makine, c.makine]);
      await tx((db) => emirBaslat(db, op(), e.id));
      const h = hataliCevabi.parse((await hatali(e.id, { isEmriId: e.adimlar[0], hurdaNedeniKodu: 'HP-TK', adet: 1 })).govde);
      await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar, not: karar === 'sartli_kabul' ? 'Deneme not' : null, ncrKimlik: null }));
      const kol = await o().sahip.tek<{ birlesti: number | null }>('SELECT birlestigi_emir_id AS birlesti FROM uretim_emri WHERE id = $1', [h.hedefEmir.id]);
      assert.equal(kol?.birlesti, e.id);
    });
  }
});
