import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimliEmirAyrintisi, KismiFasonCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirDilimi, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { kismiFason } from './is-emri-servis.ts';
import { BOLME_ADET, BOLME_URETILMIS, KISMI_FASON_SON_ADIM, KISMI_FASON_YETKISI, KISMI_FASON_ZATEN, dagitimKatilacakKol } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('4669 kısmi fason: kol ayır + kolu fasona al tek işlemde (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;
  let firmaId = 0;
  let isaretsizId = 0;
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
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KFM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`KFI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id, tip]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KFMK${sayac}`, 'Tezgah', ist]))!.id;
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
  const op = (): Kullanici => kim('operator');
  before(async () => {
    ortam = await testVeritabaniKur('uretim_kismi_fason');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.KF', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KF-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('KF-TK', 'Deneme takım kırılması', 900), ('KF-PAS', 'Deneme pasif', 901)");
    await ortam.sahip.sorgu("UPDATE hurda_nedeni SET aktif = false WHERE kod = 'KF-PAS'");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KF-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('kf-dnm-1', 'mamul', 'KF-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'kf-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    await istasyon('kalite');
    firmaId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    isaretsizId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Tedarikçi', 'tedarikci', $1, false) RETURNING id", [yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  const surum = async (id: number) => (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [id]))!.s;
  const emirAdedi = async (id: number) => (await o().sahip.tek<{ a: number }>('SELECT adet AS a FROM uretim_emri WHERE id = $1', [id]))!.a;
  const kollari = async (id: number) => o().sahip.sorgu<{ id: number; adet: number; birlesme: number | null }>(
    'SELECT id, adet, birlesme_op_no AS birlesme FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [id]);
  const adimYeri = async (emirId: number, opNo: number) => (await o().sahip.tek<{ firma: number | null; makine: number | null; termin: number | null }>(
    'SELECT fason_firma_id AS firma, makine_id AS makine, termin_gun AS termin FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [emirId, opNo]));
  const degisimSayisi = async (isEmriIdleri: number[]) => (await o().sahip.tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM uretim_emirleri_uretim_yeri_degisimi WHERE is_emri_id = ANY($1::int[])', [isEmriIdleri]))!.n;
  const firmaKur = async (g: { fason: boolean; tur?: string; aktif?: boolean }) => {
    sayac += 1;
    return (await o().sahip.tek<{ id: number }>(
      'INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason, aktif) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [`Deneme Firma ${String(sayac)}`, g.tur ?? 'tedarikci', yoneticiId, g.fason, g.aktif ?? true]))!.id;
  };
  const isaretli = async (id: number) => (await o().sahip.tek<{ f: boolean }>('SELECT fason AS f FROM musteri_tedarikci_firma WHERE id = $1', [id]))!.f;
  // Yetki kümesi değiştirilmiş kişi (servis yetkiyi kendisi arar).
  const yetkili = (islemler: string[]): Kullanici => ({ ...kim('planlama_proje'), islemler: islemler as Kullanici['islemler'] });
  const hataMi = (ileti: string) => (h: unknown) => h instanceof UygulamaHatasi && h.message.startsWith(ileti.slice(0, 30));
  const yaz = (k: Kullanici, id: number, isEmriId: number, g: { adet: number; firmaId?: number; fasonIsaretle?: boolean; terminGun?: number | null; surum: number }) =>
    tx((db) => kismiFason(db, k, id, isEmriId, { firmaId, ...g }));

  test('100 adetlik emirde OP20 nin 40 i fasona: ana emir 60, kol 40 OP30 da katılır, kolun OP20 si firmada; korunum ust + kol = 100', async () => {
    const t = await istasyon();
    const e = await ac(100, [t.makine, t.makine, t.makine]);
    const c = await istek<KismiFasonCevabi>('planlama_proje', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[1]}/kismi-fason`, { adet: 40, firmaId, terminGun: 5, surum: await surum(e.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = await kollari(e.id);
    assert.deepEqual(kol.map((k) => [k.adet, k.birlesme]), [[40, 30]]);
    assert.equal(c.govde.altEmirId, kol[0]!.id);
    assert.equal(await emirAdedi(e.id), 60);
    assert.equal(await emirAdedi(e.id) + kol[0]!.adet, 100, 'korunum');
    assert.deepEqual(await adimYeri(kol[0]!.id, 20), { firma: firmaId, makine: null, termin: 5 });
    assert.deepEqual(await adimYeri(e.id, 20), { firma: null, makine: t.makine, termin: null }, 'ana emrin adımı içeride kalır');
    const kolAdimi = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [kol[0]!.id]))!.id;
    assert.equal(await degisimSayisi([kolAdimi]), 1, 'üretim yeri değişimi kolun adımında');
  });

  test('yetki: yalnız bölme 403, yalnız fason 403, ikisi birlikte ve plan canlıya alma geçer; ret yazmaz', async () => {
    const t = await istasyon();
    const e = await ac(20, [t.makine, t.makine]);
    for (const islemler of [['uretim-emirleri.bol-birlestir'], ['uretim-emirleri.fason'], []]) {
      await assert.rejects(yaz(yetkili(islemler), e.id, e.adimlar[0]!, { adet: 5, surum: await surum(e.id) }), hataMi(KISMI_FASON_YETKISI));
    }
    assert.deepEqual([await emirAdedi(e.id), (await kollari(e.id)).length], [20, 0], 'ret yazmaz');
    await yaz(yetkili(['uretim-emirleri.bol-birlestir', 'uretim-emirleri.fason']), e.id, e.adimlar[0]!, { adet: 5, surum: await surum(e.id) });
    await yaz(yetkili(['plan.canliya-al']), e.id, e.adimlar[0]!, { adet: 5, surum: await surum(e.id) });
    assert.deepEqual([await emirAdedi(e.id), (await kollari(e.id)).map((k) => k.adet)], [10, [5, 5]]);
    const uc = await istek('operator', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[0]}/kismi-fason`, { adet: 1, firmaId, surum: await surum(e.id) });
    assert.equal(uc.durum, 403, 'operatör');
  });

  test('tek işlem: işaretsiz firma onaysız ya da müşteri-tedarikçi yetkisiz reddedilince kol, adet ve işaret kalmaz', async () => {
    const t = await istasyon();
    const e = await ac(20, [t.makine, t.makine]);
    const tam = yetkili(['uretim-emirleri.bol-birlestir', 'uretim-emirleri.fason']);
    await assert.rejects(yaz(tam, e.id, e.adimlar[0]!, { adet: 5, firmaId: isaretsizId, surum: await surum(e.id) }));
    await assert.rejects(yaz(tam, e.id, e.adimlar[0]!, { adet: 5, firmaId: isaretsizId, fasonIsaretle: true, surum: await surum(e.id) }));
    assert.deepEqual([await emirAdedi(e.id), (await kollari(e.id)).length], [20, 0]);
    assert.equal((await o().sahip.tek<{ f: boolean }>('SELECT fason AS f FROM musteri_tedarikci_firma WHERE id = $1', [isaretsizId]))!.f, false);
    await assert.rejects(yaz(tam, e.id, e.adimlar[0]!, { adet: 5, firmaId: 999999, surum: await surum(e.id) }), 'olmayan firma');
    assert.equal((await kollari(e.id)).length, 0);
    // İşaretsiz müşteri onayla da işaretlenmez; pasif firma işaretli olsa da kullanılmaz. Kol açılmaz, işaret yazılmaz.
    const musteri = await firmaKur({ tur: 'musteri', fason: false });
    const pasif = await firmaKur({ aktif: false, fason: false });
    const pasifFason = await firmaKur({ aktif: false, fason: true });
    const yazan = yetkili(['uretim-emirleri.bol-birlestir', 'uretim-emirleri.fason', 'musteri-tedarikci.yaz']);
    for (const f of [musteri, pasif, pasifFason]) {
      await assert.rejects(yaz(yazan, e.id, e.adimlar[0]!, { adet: 5, firmaId: f, fasonIsaretle: true, surum: await surum(e.id) }), `firma ${String(f)}`);
    }
    assert.deepEqual([await emirAdedi(e.id), (await kollari(e.id)).length], [20, 0]);
    assert.deepEqual([await isaretli(musteri), await isaretli(pasif)], [false, false]);
  });

  test('onaylı işaretleme: müşteri-tedarikçi yetkili kişide işaretsiz tedarikçi aynı işlemde fason olur, kol firmada; denetim ekinde firma', async () => {
    const t = await istasyon();
    const e = await ac(20, [t.makine, t.makine]);
    const f = await firmaKur({ fason: false });
    const c = await istek<KismiFasonCevabi>('planlama_proje', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[0]}/kismi-fason`,
      { adet: 5, firmaId: f, fasonIsaretle: true, surum: await surum(e.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await isaretli(f), true);
    assert.equal((await adimYeri(c.govde.altEmirId, 10))?.firma, f);
    const ek = await o().sahip.tek<{ ek: unknown }>("SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = $1 ORDER BY id DESC LIMIT 1",
      ['/adimli-emirler/:id/is-emirleri/:isEmriId/kismi-fason']);
    assert.ok(JSON.stringify(ek?.ek ?? null).includes(`firma:${String(f)}`), 'işaretleme isteğin denetim ekinde');
  });

  test('5021: fasona ayrılan kol ana işe katılacaktır; partilere dağıtılmaz, kol ve adedi değişmez', async () => {
    const t = await istasyon();
    const e = await ac(20, [t.makine, t.makine]);
    const c = await istek<KismiFasonCevabi>('planlama_proje', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[0]}/kismi-fason`, { adet: 5, firmaId, surum: await surum(e.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = c.govde.altEmirId;
    const d = await istek<{ mesaj: string }>('planlama_proje', 'POST', `/adimli-emirler/${kol}/partilere-dagit`, { surum: await surum(kol), partiler: [{ adet: 3 }, { adet: 2 }] });
    assert.deepEqual([d.durum, d.govde.mesaj], [409, dagitimKatilacakKol(20)]);
    assert.deepEqual([await emirAdedi(kol), await emirAdedi(e.id), (await kollari(kol)).length], [5, 15, 0]);
  });

  test('çok katmanlı emir 409, yazma yok', async () => {
    const t = await istasyon();
    const e = await ac(20, [t.makine, t.makine]);
    const patlatma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_patlatma (kok_malzeme_id, kok_rota_revizyonu_id, ozet, kisi_id) VALUES ($1, $2, 'deneme', $3) RETURNING id", [urunNo, rev, yoneticiId]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET patlatma_id = $1 WHERE id = $2', [patlatma, e.id]);
    const c = await istek<{ mesaj: string }>('planlama_proje', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[0]}/kismi-fason`, { adet: 5, firmaId, surum: await surum(e.id) });
    assert.equal(c.durum, 409);
    assert.match(c.govde.mesaj, /^Çok katmanlı emir bölünmez/);
    assert.deepEqual([await emirAdedi(e.id), (await kollari(e.id)).length], [20, 0]);
  });

  test('plan okuması: kol ayrı emir olarak gelir, kendi adedi ve birleşme adımıyla; fasondaki adımı firmada, ana emrin adımı tezgahta', async () => {
    const t = await istasyon();
    const e = await ac(30, [t.makine, t.makine, t.makine]);
    const c = await istek<KismiFasonCevabi>('planlama_proje', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[1]}/kismi-fason`, { adet: 12, firmaId, surum: await surum(e.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const dilim = await tx((db) => emirDilimi(db));
    const ana = dilim.find((x) => x.id === e.id);
    const kol = dilim.find((x) => x.id === c.govde.altEmirId);
    assert.ok(ana !== undefined && kol !== undefined, 'ikisi de plan diliminde');
    assert.deepEqual([ana.adet, kol.adet, kol.ustEmirId, kol.birlesmeOpNo], [18, 12, e.id, 30]);
    assert.deepEqual(kol.isEmirleri.find((i) => i.opNo === 20)?.kaynak, { tur: 'fason', id: firmaId });
    assert.deepEqual(ana.isEmirleri.find((i) => i.opNo === 20)?.kaynak, { tur: 'makine', id: t.makine });
  });

  test('adet: 0 şemada, kalan kadar ya da fazlası ve sayılmış kısmı reddedilir; son adım, zaten fason adım ve eski sürüm 409; yazma yok', async () => {
    const t = await istasyon();
    const e = await ac(20, [t.makine, t.makine]);
    const tam = yetkili(['uretim-emirleri.bol-birlestir', 'uretim-emirleri.fason']);
    assert.equal((await istek('planlama_proje', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[0]}/kismi-fason`, { adet: 0, firmaId, surum: await surum(e.id) })).durum, 400);
    await assert.rejects(yaz(tam, e.id, e.adimlar[0]!, { adet: 20, surum: await surum(e.id) }), hataMi(BOLME_ADET));
    await assert.rejects(yaz(tam, e.id, e.adimlar[1]!, { adet: 5, surum: await surum(e.id) }), hataMi(KISMI_FASON_SON_ADIM));
    await assert.rejects(yaz(tam, e.id, e.adimlar[0]!, { adet: 5, surum: (await surum(e.id)) - 1 }));
    assert.deepEqual([await emirAdedi(e.id), (await kollari(e.id)).length], [20, 0]);
    // Çalışan adımda yalnız sayılmamış kısım bölünür.
    const s = await istasyon();
    const c = await ac(10, [s.makine, s.makine]);
    await tx((db) => emirBaslat(db, op(), c.id));
    await tx((db) => emirSayim(db, op(), c.id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, c.id, 'onay'));
    await tx((db) => emirSayim(db, op(), c.id, { tur: 'saglam', adet: 5 }));
    await assert.rejects(yaz(tam, c.id, c.adimlar[0]!, { adet: 5, surum: await surum(c.id) }), hataMi(BOLME_URETILMIS));
    await yaz(tam, c.id, c.adimlar[0]!, { adet: 4, surum: await surum(c.id) });
    assert.deepEqual([await emirAdedi(c.id), (await kollari(c.id)).map((k) => k.adet)], [6, [4]]);
    // Kolun OP10 u artık fasonda: ikinci kez kısmi fason reddedilir.
    const kolId = (await kollari(c.id))[0]!.id;
    const kolAdim = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [kolId]))!.id;
    await assert.rejects(yaz(tam, kolId, kolAdim, { adet: 1, surum: await surum(kolId) }), hataMi(KISMI_FASON_ZATEN));
  });

  // Risk koşul 7 (4673 sonrası): kısmi fasonla açılan kol geri alınınca adet ana emre döner, kol iptal, ana emrin adımı içeride kalır.
  test('kolu geri al: kısmi fason kolu ana emre adediyle döner; kol iptal, ana emrin adımı tezgahta, firma ana emre geçmez', async () => {
    const t = await istasyon();
    const e = await ac(20, [t.makine, t.makine, t.makine]);
    const c = await istek<KismiFasonCevabi>('planlama_proje', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[1]}/kismi-fason`, { adet: 8, firmaId, surum: await surum(e.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = c.govde.altEmirId;
    const g = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'POST', `/adimli-emirler/${e.id}/birlestir`, { kaynakEmirId: kol, surum: await surum(e.id), kaynakSurum: await surum(kol) });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(await emirAdedi(e.id), 20);
    assert.equal((await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [kol]))!.d, 'iptal');
    assert.deepEqual(await adimYeri(e.id, 20), { firma: null, makine: t.makine, termin: null });
  });

  test('dallı rota: kol bütün yolların geçtiği adımda katılır; dalda başka dala, çatalda tek dala katılmaz', async () => {
    const t = await istasyon();
    const bek = (op: number) => ({ opNo: op, tur: 'bekleyen' as const, devirAdedi: null });
    // 10 -> (20 A | 30 B) -> 40
    const girdiler: IsEmriGirdisi[] = [
      { ...adim(1, t.makine), onculler: [] }, { ...adim(2, t.makine), dal: 'A', onculler: [bek(10)] },
      { ...adim(3, t.makine), dal: 'B', onculler: [bek(10)] }, { ...adim(4, t.makine), onculler: [bek(20), bek(30)] },
    ];
    const ac2 = async () => {
      const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), { malzemeNo: urunNo, adet: 20, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: girdiler, projeId }));
      return { id: r.uretimEmriId, adimlar: r.isEmriIdleri };
    };
    const kolOplari = async (kol: number) => (await o().sahip.sorgu<{ op: number }>('SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [kol])).map((x) => x.op);
    const e = await ac2();
    const ay = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${e.id}`);
    assert.deepEqual(ay.govde.emir.isEmirleri.map((i) => [i.opNo, i.kismiKatilimOpNo]), [[10, 40], [20, 40], [30, 40], [40, null]], 'ekran katılım adımını sunucudan alır');
    // Dalda (OP20): kol yalnız OP20 yi taşır, OP40 ta katılır (sıradaki OP30 öbür dal).
    const d = await istek<KismiFasonCevabi>('planlama_proje', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[1]}/kismi-fason`, { adet: 5, firmaId, surum: await surum(e.id) });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([(await kollari(e.id))[0]!.birlesme, await kolOplari(d.govde.altEmirId)], [40, [20]]);
    // Çatalda (OP10): kol iki dalı da taşır, yalnız OP10 u fasonda; OP40 ta katılır.
    const f = await ac2();
    const c = await istek<KismiFasonCevabi>('planlama_proje', 'POST', `/adimli-emirler/${f.id}/is-emirleri/${f.adimlar[0]}/kismi-fason`, { adet: 5, firmaId, surum: await surum(f.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([(await kollari(f.id))[0]!.birlesme, await kolOplari(c.govde.altEmirId)], [40, [10, 20, 30]]);
    assert.deepEqual([(await adimYeri(c.govde.altEmirId, 10))?.firma, (await adimYeri(c.govde.altEmirId, 20))?.firma, (await adimYeri(c.govde.altEmirId, 30))?.firma], [firmaId, null, null]);
    // Birleşme adımında (OP40) kısmi fason son adım gibi reddedilir.
    await assert.rejects(yaz(yetkili(['plan.canliya-al']), f.id, f.adimlar[3]!, { adet: 1, surum: await surum(f.id) }), hataMi(KISMI_FASON_SON_ADIM));
  });

  test('aynı istek kimliği iki kez: tek kol, tek üretim yeri değişimi', async () => {
    const t = await istasyon();
    const e = await ac(20, [t.makine, t.makine]);
    const kimlik = randomUUID();
    const govde = { adet: 5, firmaId, surum: await surum(e.id) };
    const gonder = () => app.inject({ method: 'POST', url: `/api/adimli-emirler/${e.id}/is-emirleri/${e.adimlar[0]}/kismi-fason`,
      headers: { cookie: cerezler.get('planlama_proje') ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: govde });
    assert.equal((await gonder()).statusCode, 200);
    assert.equal((await gonder()).statusCode, 200);
    assert.deepEqual([await emirAdedi(e.id), (await kollari(e.id)).map((k) => k.adet)], [15, [5]]);
  });
});
