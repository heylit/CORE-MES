import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { bildirimGonder } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kapanisDurumu } from '../smartes/disari.ts';
import { ihtiyaciBitenEmirler, smartesKapanisCozucusu, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { onayKarari } from '../../test-ortak.ts';
import { emirIptaliOzeti } from './kurallar.ts';
import { talepOku } from './servis.ts';
import { kalemleriBirlesenTalebeTasi } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('4898 emir iptali özeti (saf)', () => {
  const [iptal, acik] = [{ id: 1, no: 'UE-1', iptal: true }, { id: 2, no: 'UE-2', iptal: false }];
  test('emirsiz kalem sayıya girmez; iptal emir yoksa ya da talep bitmişse işaret yok', () => {
    assert.deepEqual(emirIptaliOzeti('taslak', [iptal, acik, undefined]), { iptal: 1, emirli: 2 });
    assert.deepEqual(emirIptaliOzeti('siparis_verildi', [iptal]), { iptal: 1, emirli: 1 });
    assert.equal(emirIptaliOzeti('taslak', [acik, undefined]), undefined);
    for (const d of ['iptal', 'teslim_alindi'] as const) assert.equal(emirIptaliOzeti(d, [iptal]), undefined, d);
  });
});

describe('4898 iptal edilen emrin satın alma talebi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let ted = 0;
  let sayac = 0;
  let sira = 0;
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

  // Roller K2'de tanımlanır; burada yalnız işlemleriyle deneme rolü kurulur.
  async function kisiEkle(kullaniciAdi: string, islemler: readonly string[], rolKodu?: string): Promise<void> {
    const rol = rolKodu
      ? await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])
      : await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`ei_${kullaniciAdi}`]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    for (const islem of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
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

  async function makine(tip = 'talasli'): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`EIM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`EII${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id, tip]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`EIMK${sayac}`, 'Tezgah', ist]))!.id;
  }

  const adim = (sira: number, m: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (adet: number, makineler: number[]): Promise<{ id: number; adimlar: number[] }> => {
    const r = await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: makineler.map((m, i) => adim(i + 1, m)), projeId,
    }));
    return { id: r.uretimEmriId, adimlar: r.isEmriIdleri };
  };


  // Ana emrin altındaki parti: ayrı açılıp bağlanır (bölme yolu sahibinin kendi testlerindedir).
  const parti = async (ust: number, no: number): Promise<number> => {
    const { id } = await ac(2, [await makine()]);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = $3 WHERE id = $1', [id, ust, no]);
    return id;
  };
  const emirNo = async (id: number): Promise<string> => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const iptal = async (id: number, altEmirIdleri: number[] = [], ad = 'planlama'): Promise<void> => {
    const c = await istek(ad, 'POST', `/adimli-emirler/${id}/iptal`, { surum: await surum(id), ...(altEmirIdleri.length === 0 ? {} : { altlariyla: true, altEmirIdleri }) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  interface KalemGirdisi { emir?: number; isEmri?: number }
  // Talep ve kalemleri doğrudan yazılır; her kalem kendi emrini ya da fason iş emrini taşır.
  async function talep(durum: string, kalemler: KalemGirdisi[], g: { emir?: number; gelen?: string } = {}): Promise<{ id: string; no: string; kalemler: string[] }> {
    sira += 1;
    const t = randomUUID();
    const s = o().sahip;
    await s.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni, uretim_emri_id)
                   VALUES ($1, 2099, $2, 'ORN talep', $3, $3, $4, $5, $6)`, [t, 81000 + sira, kim('talepci').id, durum, durum === 'iptal' ? 'ORN' : '', g.emir ?? null]);
    const idler: string[] = [];
    for (const [i, k] of kalemler.entries()) {
      const id = randomUUID();
      idler.push(id);
      await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim, uretim_emri_id, is_emri_id) VALUES ($1, $2, $3, 'ORN kalem', 10, 'adet', $4, $5)",
        [t, id, i + 1, k.emir ?? null, k.isEmri ?? null]);
    }
    if (durum === 'siparis_verildi') {
      const tk = randomUUID();
      await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, para_birimi, teklif_tarihi) VALUES ($1, $2, $3, 'TRY', current_date)", [t, tk, ted]);
      await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
      await s.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, beklenen_teslim) VALUES ($1, $2, $3, '2099-03-01')", [t, tk, `SP-2099-${String(sira)}`]);
      for (const id of idler) {
        const satir = (await s.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, id]))!.id;
        if (g.gelen !== undefined) await s.sorgu('INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, kisi_id) VALUES ($1::int, $1::int, $2, $3)', [satir, g.gelen, yoneticiId]);
      }
    }
    return { id: t, no: (await s.tek<{ no: string }>('SELECT no FROM satin_alma_talep WHERE id = $1', [t]))!.no, kalemler: idler };
  }
  const satir = async (id: string, ad = 'satinalma'): Promise<Talebim> => {
    const c = await istek<{ talepler: Talebim[] }>(ad, 'GET', '/satin-alma-taleplerim?sinir=500&kapsam=hepsi');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.talepler.find((x) => x.id === id)!;
  };
  const tam = async (id: string): Promise<NonNullable<Awaited<ReturnType<typeof talepOku>>>> => (await tx((db) => talepOku(db, id)))!;
  // Yönetici rolü bütün işlemleri taşır, bildirimi o da alır; sayım satın almacılar üzerindendir.
  const haberler = (talepId: string): Promise<{ kisi: number; metin: string; tekrar: number; okundu: boolean }[]> => o().sahip.sorgu(
    `SELECT kisi_id AS kisi, metin, tekrar_sayisi AS tekrar, okundu IS NOT NULL AS okundu FROM bildirim_kaydi
      WHERE tur = 'satin-alma.emir-iptal' AND tekil_anahtar LIKE '%' || $1 AND kisi_id <> $2 ORDER BY kisi_id, id`, [talepId, yoneticiId]);
  const satinAlmacilar = (): number[] => [kim('satinalma').id, kim('satinalma2').id].sort((a, b) => a - b);

  before(async () => {
    ortam = await testVeritabaniKur('satin_alma_emir_iptal');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('EI.PRJ', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama', [], 'planlama_proje');
    await kisiEkle('satinalma', ['satin-alma.yaz', 'satin-alma.talep-ac']);
    await kisiEkle('satinalma2', ['satin-alma.yaz', 'satin-alma.talep-ac', 'uretim-emirleri.iptal', 'uretim-emirleri.oku']);
    await kisiEkle('talepci', ['satin-alma.talep-ac']);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('EI-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('EI-TK', 'Deneme takım kırılması', 900)");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EI-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ei-dnm-1', 'mamul', 'EI-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'ei-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    await makine('kalite');
    ted = (await ortam.sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, aktif, olusturan_id) VALUES ('ORN Tedarik', 'tedarikci', true, $1) RETURNING id", [yoneticiId]))!.id;
    await ortam.sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1)', [ted]);
  });
  after(async () => {
    await ortam?.kaldir();
  });

  test('K-1, K-13, K-25: emir iptal edilince satırda, talep eden dışındakinde de işaret; satın almaya bir bildirim; talep değişmez', async () => {
    const e = await ac(5, [await makine()]);
    const t = await talep('taslak', [{}], { emir: e.id });
    const once = await satir(t.id);
    assert.equal(once.emirIptali, undefined, 'açık emirde işaret yok');
    await iptal(e.id);
    for (const ad of ['satinalma', 'talepci']) {
      const x = await satir(t.id, ad);
      assert.deepEqual([x.emirIptali, x.kalemler[0]!.iptalEmirNo, x.durum, x.uretimEmriNo], [{ iptal: 1, emirli: 1 }, await emirNo(e.id), 'taslak', await emirNo(e.id)], ad);
    }
    assert.deepEqual((await tam(t.id)).iptalEmirler, [{ kalemId: t.kalemler[0], emirNo: await emirNo(e.id) }]);
    const h = await haberler(t.id);
    assert.deepEqual(h.map((x) => [x.kisi, x.tekrar, x.okundu]), satinAlmacilar().map((k) => [k, 1, false]));
    assert.ok(h[0]!.metin.includes(await emirNo(e.id)));
    // İşaret kayıttan hesaplanır: önceden iptal edilmiş emre bağlı kayıt da işaretlenir, geriye dönük bildirim gitmez.
    const eski = await talep('taslak', [{}], { emir: e.id });
    assert.deepEqual((await satir(eski.id)).emirIptali, { iptal: 1, emirli: 1 });
    assert.deepEqual(await haberler(eski.id), []);
  });

  test('K-2, K-3, K-6: üç kalemden ikisi emirli; ilk iptalde 1/2, ikincisinde aynı bildirim iki emirle yenilenir', async () => {
    const [e1, e2] = [await ac(5, [await makine()]), await ac(5, [await makine()])];
    const t = await talep('degerlendirme', [{ emir: e1.id }, { emir: e2.id }, {}]);
    await iptal(e1.id);
    const x = await satir(t.id);
    assert.deepEqual([x.emirIptali, x.kalemler.map((k) => k.iptalEmirNo ?? null)], [{ iptal: 1, emirli: 2 }, [await emirNo(e1.id), null, null]]);
    await iptal(e2.id);
    assert.deepEqual((await satir(t.id)).emirIptali, { iptal: 2, emirli: 2 });
    const h = await haberler(t.id);
    assert.deepEqual(h.map((y) => [y.kisi, y.tekrar]), satinAlmacilar().map((k) => [k, 2]), 'kişi başına tek satır');
    assert.ok(h[0]!.metin.includes(await emirNo(e1.id)) && h[0]!.metin.includes(await emirNo(e2.id)));
  });

  test('K-4, K-22: alt emirleriyle iptalde alt emre bağlı talep işaretlenir; talep başına tek okunmamış bildirim', async () => {
    const kok = await ac(20, [await makine()]);
    const altlar: number[] = [];
    for (let i = 0; i < 4; i += 1) altlar.push(await parti(kok.id, i + 1));
    const t = await talep('taslak', altlar.map((emir) => ({ emir })));
    const kokTalebi = await talep('taslak', [{}], { emir: kok.id });
    await iptal(kok.id, altlar);
    assert.deepEqual([(await satir(t.id)).emirIptali, (await satir(kokTalebi.id)).emirIptali], [{ iptal: 4, emirli: 4 }, { iptal: 1, emirli: 1 }]);
    assert.deepEqual((await haberler(t.id)).map((x) => [x.kisi, x.okundu]), satinAlmacilar().map((k) => [k, false]));
  });

  test('K-7: birleşik talepte yalnız iptal emrin kaynağından gelen kalem; kaynağın sahibi de görür', async () => {
    const [e1, e2] = [await ac(5, [await makine()]), await ac(5, [await makine()])];
    const [k1, k2] = [await talep('taslak', [{}], { emir: e1.id }), await talep('taslak', [{}], { emir: e2.id })];
    const b = await talep('taslak', []);
    await tx((db) => kalemleriBirlesenTalebeTasi(db, b.id, [k1.id, k2.id]));
    await o().sahip.sorgu('UPDATE satin_alma_talep SET birlesen_talep_id = $1 WHERE id = ANY($2::uuid[])', [b.id, [k1.id, k2.id]]);
    await iptal(e1.id);
    const x = await satir(b.id);
    assert.deepEqual([x.emirIptali, x.kalemler.map((k) => k.iptalEmirNo).filter(Boolean)], [{ iptal: 1, emirli: 2 }, [await emirNo(e1.id)]]);
    assert.deepEqual((await satir(k1.id, 'talepci')).emirIptali, { iptal: 1, emirli: 1 });
    assert.equal((await satir(k2.id, 'talepci')).emirIptali, undefined);
    assert.equal((await haberler(b.id)).length, 2, 'haber birleşik talebedir');
  });

  test('K-8: fason kalem iş emrinin emriyle', async () => {
    const e = await ac(5, [await makine()]);
    const t = await talep('taslak', [{ isEmri: e.adimlar[0]! }]);
    await iptal(e.id);
    assert.deepEqual((await satir(t.id)).emirIptali, { iptal: 1, emirli: 1 });
    assert.equal((await haberler(t.id)).length, 2);
  });

  test('K-9, K-27: birleşen kaynak ve geri alınan hatalı kolu gittiği emrin durumuna bakar', async () => {
    const [kaynak, ara, hedef, kol] = [await ac(5, [await makine()]), await ac(5, [await makine()]), await ac(5, [await makine()]), await ac(5, [await makine(), await makine()])];
    const s = o().sahip;
    await s.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [kaynak.id, ara.id]);
    await s.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [ara.id, hedef.id]);
    await s.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1", [kol.id, hedef.id]);
    const neden = (await s.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'EI-TK'"))!.id;
    const hataliIptali = (emirId: number, isEmriId: number, hedefId: number, kalite: number) => s.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, adet, hurda_nedeni_id, kisi_id, iptal_zamani, iptal_kisi_id)
       VALUES ($1, $2, $3, $4, $5, 1, $6, $7, now(), $7)`, [emirId, isEmriId, hedefId, kalite, kol.adimlar[1], neden, yoneticiId]);
    await hataliIptali(hedef.id, hedef.adimlar[0]!, kol.id, kol.adimlar[0]!);
    const biten = (): Promise<Set<number>> => tx((db) => ihtiyaciBitenEmirler(db, [kaynak.id, ara.id, hedef.id, kol.id]));
    const t = await talep('taslak', [{ emir: kaynak.id }, { emir: kol.id }]);
    assert.deepEqual([await biten(), (await satir(t.id)).emirIptali], [new Set(), undefined], 'hedef açıkken');
    await s.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [hedef.id]);
    assert.deepEqual(await biten(), new Set([kaynak.id, ara.id, hedef.id, kol.id]));
    assert.deepEqual((await satir(t.id)).emirIptali, { iptal: 2, emirli: 2 });
  });

  test('K-10, K-11, K-18: siparişi verilmiş ve kısmen gelmiş talepte işaret var; tamamı gelen, iptal talep ve biten emirde yok', async () => {
    const e = await ac(5, [await makine()]);
    const [acik, kismi, gelen, kapali] = [await talep('siparis_verildi', [{ emir: e.id }]), await talep('siparis_verildi', [{ emir: e.id }], { gelen: '4' }),
      await talep('siparis_verildi', [{ emir: e.id }], { gelen: '10' }), await talep('iptal', [{ emir: e.id }])];
    await iptal(e.id);
    const isaret = async (t: { id: string }) => [(await satir(t.id)).emirIptali !== undefined, (await tam(t.id)).iptalEmirler !== undefined, (await haberler(t.id)).length];
    assert.deepEqual([await isaret(acik), await isaret(kismi), await isaret(gelen), await isaret(kapali)], [[true, true, 2], [true, true, 2], [false, false, 0], [false, false, 0]]);
    const biten = await ac(5, [await makine()]);
    const t = await talep('taslak', [{ emir: biten.id }]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', saglam_adet = 5, istasyon_id = NULL, baslama = now(), bitis = now() WHERE id = $1", [biten.id]);
    assert.equal((await satir(t.id)).emirIptali, undefined);
  });

  test('5672 K8, K9, K11: iptal emrin kaleminde beklenen mal siparişiyle gelir; gelen kısım düşer, kapatılan ve Logo\'da iptal edilen siparişten beklenmez', async () => {
    const e = await ac(5, [await makine()]);
    const [acik, kismi, kapanan, silinen, siparissiz] = [await talep('siparis_verildi', [{ emir: e.id }, {}]), await talep('siparis_verildi', [{ emir: e.id }], { gelen: '4' }),
      await talep('siparis_verildi', [{ emir: e.id }]), await talep('siparis_verildi', [{ emir: e.id }]), await talep('taslak', [{ emir: e.id }])];
    await iptal(e.id);
    const s = o().sahip;
    const logoda = (alan: string, id: string) => s.sorgu(`UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = no, ${alan} = 'bekliyor' WHERE talep_id = $1`, [id]);
    await logoda('logo_kapatma_durumu', kapanan.id);
    await logoda('logo_iptal_durumu', silinen.id);
    const no = async (t: { id: string }) => (await s.tek<{ no: string }>('SELECT no FROM satin_alma_siparis WHERE talep_id = $1', [t.id]))!.no;
    const bekleyen = async (miktar: string) => [{ no: await no(miktar === '10' ? acik : kismi), miktar, birim: 'adet', termin: '2099-03-01' }];
    // Talebi açan da görür; satırda tedarikçi ve fiyat yoktur.
    for (const ad of ['satinalma', 'talepci']) {
      const x = (await satir(acik.id, ad)).kalemler;
      assert.deepEqual([x[0]!.iptalBekleyen, 'iptalBekleyen' in x[1]!], [await bekleyen('10'), false], ad);
      assert.deepEqual((await satir(kismi.id, ad)).kalemler[0]!.iptalBekleyen, await bekleyen('6'), ad);
      for (const [adi, t] of Object.entries({ silinen, siparissiz })) assert.deepEqual((await satir(t.id, ad)).kalemler[0]!.iptalBekleyen, [], `${ad} ${adi}`);
      const kapali = await satir(kapanan.id, ad);
      assert.deepEqual([kapali.emirIptali, kapali.kalemler[0]!.iptalBekleyen], [undefined, undefined], 'bütün kalanı kapatılan talep bitmiştir');
    }
    const t = await tam(acik.id);
    assert.deepEqual([t.iptalEmirler, t.emirliKalemler], [[{ kalemId: acik.kalemler[0], emirNo: await emirNo(e.id) }], [acik.kalemler[0]]], 'emirsiz kalem sayıma girmez');
  });

  test('K-20: iptal eden satın almacı kendisi bildirim almaz', async () => {
    const e = await ac(5, [await makine()]);
    const t = await talep('taslak', [{ emir: e.id }]);
    await iptal(e.id, [], 'satinalma2');
    assert.deepEqual((await haberler(t.id)).map((x) => x.kisi), [kim('satinalma').id]);
  });

  test('K-12, K-21: reddedilen ve yinelenen iptal bildirim yazmaz; bildirim yazılamazsa iptal geri alınır', async () => {
    const e = await ac(5, [await makine()]);
    const t = await talep('taslak', [{ emir: e.id }]);
    const s = o().sahip;
    assert.equal((await istek('planlama', 'POST', `/adimli-emirler/${e.id}/iptal`, { surum: await surum(e.id) + 7 })).durum, 409);
    assert.deepEqual(await haberler(t.id), []);
    await s.sorgu(`CREATE FUNCTION ei_dur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.tur = 'satin-alma.emir-iptal' THEN RAISE EXCEPTION 'ORN'; END IF; RETURN NEW; END $$`);
    await s.sorgu('CREATE TRIGGER ei_dur BEFORE INSERT ON bildirim_kaydi FOR EACH ROW EXECUTE FUNCTION ei_dur()');
    try {
      assert.equal((await istek('planlama', 'POST', `/adimli-emirler/${e.id}/iptal`, { surum: await surum(e.id) })).durum, 500);
    } finally {
      await s.sorgu('DROP TRIGGER ei_dur ON bildirim_kaydi');
      await s.sorgu('DROP FUNCTION ei_dur()');
    }
    assert.equal((await s.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [e.id]))!.durum, 'planli');
    await iptal(e.id);
    assert.notEqual((await istek('planlama', 'POST', `/adimli-emirler/${e.id}/iptal`, { surum: await surum(e.id) })).durum, 200);
    assert.deepEqual((await haberler(t.id)).map((x) => x.tekrar), [1, 1]);
  });

  test('K-16, K-24, K5b: emri kaldırılan kalemde işaret kalkar ve bildirim kapanır; iptal edilen talepte de kapanır', async () => {
    const e = await ac(5, [await makine()]);
    const [t, u] = [await talep('taslak', [{}], { emir: e.id }), await talep('taslak', [{}], { emir: e.id })];
    await iptal(e.id);
    const kaydet = async (id: string, degisen: Record<string, unknown>) => {
      const simdi = await tam(id);
      const c = await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/kaydet`, { ...simdi, ...degisen });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await kaydet(t.id, { notlar: 'ORN' });
    assert.deepEqual((await haberler(t.id)).map((x) => x.okundu), [false, false], 'işaretli talep kaydedilir, haber açık kalır');
    await kaydet(t.id, { uretimEmriId: null });
    assert.deepEqual([(await satir(t.id)).emirIptali, (await haberler(t.id)).map((x) => x.okundu)], [undefined, [true, true]]);
    await kaydet(u.id, { durum: 'iptal', iptalNedeni: 'ORN' });
    assert.deepEqual([(await satir(u.id)).emirIptali, (await haberler(u.id)).map((x) => x.okundu)], [undefined, [true, true]]);
  });

  // Dilim 2: iptal penceresinde seçilen talep.
  interface Onizleme { surum: number; altEmirler: { id: number }[]; satinAlmaTalepleri: { id: string; no: string; kapatmaSurumu?: number }[] }
  const onizle = async (id: number): Promise<Onizleme> => {
    const c = await istek<Onizleme>('planlama', 'GET', `/adimli-emirler/${id}/iptal-onizleme`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  // Pencerenin gönderdiği gövde: verilen kimlikler, önizlemedeki sürümleriyle.
  const kapatarakIptal = async (id: number, secilen: readonly string[], p?: Onizleme, ad = 'planlama'): Promise<Cevap<{ mesaj?: string }>> => {
    const g = p ?? await onizle(id);
    return istek(ad, 'POST', `/adimli-emirler/${id}/iptal`, {
      surum: g.surum, ...(g.altEmirler.length === 0 ? {} : { altlariyla: true, altEmirIdleri: g.altEmirler.map((a) => a.id) }),
      kapatilacakTalepler: secilen.map((x) => ({ id: x, surum: g.satinAlmaTalepleri.find((t) => t.id === x)?.kapatmaSurumu ?? 1 })),
    });
  };
  const emirDurumu = async (id: number): Promise<string> => (await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [id]))!.durum;
  const degismedi = async (emir: number, ...talepler: string[]): Promise<void> => {
    assert.equal(await emirDurumu(emir), 'planli');
    for (const t of talepler) assert.notEqual((await tam(t)).durum, 'iptal');
  };

  test('S-1, S-2, S-3, S-4, D10, D11: iki talepten seçilen emirle kapanır, öteki açık kalır ve işaretlenir', async () => {
    const e = await ac(5, [await makine()]);
    const [a, b] = [await talep('taslak', [{ emir: e.id }, {}], { emir: e.id }), await talep('taslak', [{ emir: e.id }])];
    const p = await onizle(e.id);
    assert.deepEqual(p.satinAlmaTalepleri, [a, b].map((t) => ({ id: t.id, no: t.no, kapatmaSurumu: 1 })).sort((x, y) => x.no.localeCompare(y.no)), 'talep no ve sürümden başka bilgi yok');
    const c = await kapatarakIptal(e.id, [a.id], p);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [ta, tb] = [await tam(a.id), await tam(b.id)];
    const no = await emirNo(e.id);
    assert.deepEqual([await emirDurumu(e.id), ta.durum, ta.iptalNedeni, tb.durum], ['iptal', 'iptal', `${no} iptal edildi.`, 'taslak']);
    const son = ta.hareketler.filter((h) => h.metin.includes('emirle birlikte kapatıldı'));
    assert.deepEqual(son.map((h) => h.kisiId), [kim('planlama').id], 'geçmişte iptal eden kişi, tek satır');
    assert.deepEqual([(await haberler(a.id)).length, (await haberler(b.id)).length], [0, 2]);
    assert.equal((await kapatarakIptal(e.id, [a.id], p)).durum, 409, 'D4: yinelenen istek');
    assert.equal((await tam(a.id)).hareketler.length, ta.hareketler.length);
  });

  test('S-6, S-7, D1, D9: kapatılamayan talepte sürüm gelmez; gövdeyle zorlanırsa 409 ve hiçbir şey değişmez', async () => {
    const [e, baska, biten] = [await ac(5, [await makine()]), await ac(5, [await makine()]), await ac(5, [await makine()])];
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', saglam_adet = 5, istasyon_id = NULL, baslama = now(), bitis = now() WHERE id = $1", [biten.id]);
    const eksik = {
      emirsizKalemi: await talep('taslak', [{ emir: e.id }, {}]), baskaEmirde: await talep('taslak', [{ emir: e.id }, { emir: baska.id }]),
      bitmisEmirde: await talep('taslak', [{ emir: e.id }, { emir: biten.id }]), teklifte: await talep('teklif_isteniyor', [{ emir: e.id }]),
      istekli: await talep('taslak', [{ emir: e.id }]),
    };
    await o().sahip.sorgu('INSERT INTO satin_alma_teklif_istegi (talep_id, firma_id, gonderim) VALUES ($1, $2, current_date)', [eksik.istekli.id, ted]);
    const uygun = await talep('taslak', [{ emir: e.id }]);
    const siparisli = await talep('siparis_verildi', [{ emir: e.id }]);
    const bagsiz = await talep('taslak', [{ emir: baska.id }]);
    const p = await onizle(e.id);
    assert.deepEqual(p.satinAlmaTalepleri.filter((t) => t.kapatmaSurumu !== undefined).map((t) => t.id), [uygun.id]);
    for (const [ad, t] of Object.entries(eksik)) assert.ok(p.satinAlmaTalepleri.some((x) => x.id === t.id), ad);
    for (const t of [...Object.values(eksik), siparisli, bagsiz, { id: randomUUID() }]) {
      const c = await kapatarakIptal(e.id, [uygun.id, t.id], p);
      assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Seçilen satın alma talebi bu arada değişti ya da artık bu emirle kapatılamıyor. Talebi işaretlemeden devam edebilirsiniz.']);
    }
    await degismedi(e.id, uygun.id, ...Object.values(eksik).map((t) => t.id), bagsiz.id);
    assert.equal((await kapatarakIptal(e.id, [uygun.id, uygun.id], p)).durum, 400);
  });

  test('S-5, D2: pencere açıkken talep değiştiyse 409; yeniden okuyunca kapanır', async () => {
    const e = await ac(5, [await makine()]);
    const t = await talep('taslak', [{ emir: e.id }]);
    const p = await onizle(e.id);
    assert.equal((await istek('satinalma', 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, { ...await tam(t.id), notlar: 'ORN değişti' })).durum, 200);
    assert.equal((await kapatarakIptal(e.id, [t.id], p)).durum, 409);
    await degismedi(e.id, t.id);
    assert.equal((await kapatarakIptal(e.id, [t.id])).durum, 200);
    assert.equal((await tam(t.id)).durum, 'iptal');
  });

  test('S-8, D5: planlama genel kayıttan başkasının talebini iptal edemez; açık formu olan satın almacı kapanan talebi diriltemez', async () => {
    const e = await ac(5, [await makine()]);
    const t = await talep('taslak', [{ emir: e.id }]);
    const form = await tam(t.id);
    const genel = await istek('planlama', 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, { ...form, durum: 'iptal', iptalNedeni: 'ORN' });
    assert.equal(genel.durum, 403, JSON.stringify(genel.govde));
    assert.equal(kim('planlama').islemler.includes('satin-alma.yaz'), false);
    assert.equal((await kapatarakIptal(e.id, [t.id])).durum, 200);
    assert.notEqual((await istek('satinalma', 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, { ...form, notlar: 'ORN' })).durum, 200);
    assert.equal((await tam(t.id)).durum, 'iptal');
  });

  test('S-9, S-10, S-13: emir iptali reddedilirse talep açık; kapanan talebin onay görevi kapanır, iptali geri alınınca döner ve işaretlenir', async () => {
    const e = await ac(5, [await makine()]);
    const t = await talep('talep_onayda', [{ emir: e.id }]);
    const s = o().sahip;
    await s.sorgu("CREATE FUNCTION ei_emir_dur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.durum = 'iptal' THEN RAISE EXCEPTION 'ORN'; END IF; RETURN NEW; END $$");
    await s.sorgu('CREATE TRIGGER ei_emir_dur BEFORE UPDATE ON uretim_emri FOR EACH ROW EXECUTE FUNCTION ei_emir_dur()');
    try {
      assert.equal((await kapatarakIptal(e.id, [t.id])).durum, 500);
    } finally {
      await s.sorgu('DROP TRIGGER ei_emir_dur ON uretim_emri');
      await s.sorgu('DROP FUNCTION ei_emir_dur()');
    }
    await degismedi(e.id, t.id);
    await tx((db) => bildirimGonder(db, { tur: 'satin-alma.talep-onay-bekliyor', kayitNo: t.no, baslik: 'ORN', metin: 'ORN', yol: '/satin-alma/onaylar', kaynakKimlik: `${t.id}:talep-onayi` }));
    const onayGorevi = (): Promise<{ n: number }[]> => s.sorgu("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'satin-alma.talep-onay-bekliyor' AND tekil_anahtar LIKE '%' || $1 || '%' AND okundu IS NULL", [t.id]);
    assert.notDeepEqual(await onayGorevi(), [{ n: 0 }]);
    await tx((db) => bildirimGonder(db, { tur: 'satin-alma.talep-acildi', kayitNo: t.no, baslik: 'ORN', metin: 'ORN', yol: '/satin-alma/talepler', kaynakKimlik: t.id }));
    const acildi = async (): Promise<number> => (await s.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'satin-alma.talep-acildi' AND tekil_anahtar LIKE '%' || $1 AND okundu IS NULL", [t.id]))!.n;
    assert.notEqual(await acildi(), 0);
    assert.equal((await kapatarakIptal(e.id, [t.id])).durum, 200);
    assert.deepEqual(await onayGorevi(), [{ n: 0 }]);
    assert.deepEqual((await onayKarari(s, 'satin-alma.talep-onay-bekliyor', `${t.id}:talep-onayi`))?.[0], 'geri-cekildi');
    assert.equal(await acildi(), 0, 'yeni talep görevi de kapanır');
    const kapali = await tam(t.id);
    const geri = await istek('satinalma', 'POST', `/satin-alma-talepleri/${t.id}/iptali-geri-al`, { surum: kapali.surum, gerekce: 'ORN' });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual([(await tam(t.id)).durum, (await satir(t.id)).emirIptali], ['talep_onayda', { iptal: 1, emirli: 1 }]);
  });

  test('Risk K1, K4: dar komut genel iptalle aynı satırı yazar; ayrılmış talep eden, kapanmış birim iptali durdurmaz', async () => {
    const e = await ac(5, [await makine()]);
    const [a, b] = [await talep('taslak', [{ emir: e.id }]), await talep('taslak', [{ emir: e.id }])];
    const s = o().sahip;
    assert.equal((await istek('satinalma', 'POST', `/satin-alma-talepleri/${b.id}/kaydet`, { ...await tam(b.id), durum: 'iptal', iptalNedeni: `${await emirNo(e.id)} iptal edildi.` })).durum, 200);
    await s.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [kim('talepci').id]);
    try {
      const c = await kapatarakIptal(e.id, [a.id]);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(JSON.stringify(c.govde).includes(a.id), false, 'cevapta talep bilgisi yok');
    } finally {
      await s.sorgu('UPDATE kisi SET aktif = true WHERE id = $1', [kim('talepci').id]);
    }
    const kayit = async (id: string): Promise<Record<string, unknown>> => {
      const { id: _i, sira: _s, no: _n, sayi_id: _y, olusturma: _o, guncelleme: _g, durum_zamani, ...ortak } = (await s.tek<Record<string, unknown>>('SELECT * FROM satin_alma_talep WHERE id = $1', [id]))!;
      assert.notEqual(durum_zamani, null);
      return ortak;
    };
    assert.deepEqual(await kayit(a.id), await kayit(b.id));
  });

  test('Risk K3: SmartES emrinin iptalinde de seçilen talep kapanır', async () => {
    const kopya = await ac(5, [await makine()]);
    const e = await tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)");
      return (await db.tek<{ id: number }>(`INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, acilis_kaynagi, smartes_no, malzeme_no, durum)
        SELECT parca_no, parca_ad, adet, istasyon_id, acan_id, 'smartes', 'ORN-SM-1', malzeme_no, durum FROM uretim_emri WHERE id = $1 RETURNING id`, [kopya.id]))!;
    });
    const t = await talep('taslak', [{ emir: e.id }]);
    const p = await onizle(e.id);
    const dene = () => istek('planlama', 'POST', `/adimli-emirler/${e.id}/iptal`, { surum: p.surum, altlariyla: true, altEmirIdleri: [], kapatilacakTalepler: [{ id: t.id, surum: 1 }] });
    assert.equal((await dene()).durum, 409, "SmartES'te açık emir iptal edilmez");
    assert.equal((await tam(t.id)).durum, 'taslak');
    smartesKapanisCozucusu(() => Promise.resolve({ kapali: true, bekleyenSayim: 0 }));
    try {
      const c = await dene();
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    } finally {
      smartesKapanisCozucusu(kapanisDurumu);
    }
    assert.deepEqual([await emirDurumu(e.id), (await tam(t.id)).durum], ['iptal', 'iptal']);
  });

  test('S-11, D6: alt emirli iptalde alt emrin talebi de sorulur; tek partinin iptalinde üst kaydın talebi sorulmaz', async () => {
    const e = await ac(10, [await makine()]);
    const alt = await parti(e.id, 1);
    const [t, u] = [await talep('taslak', [{ emir: alt }]), await talep('taslak', [{ emir: e.id }])];
    assert.deepEqual((await onizle(alt)).satinAlmaTalepleri.map((x) => x.id), [t.id]);
    assert.deepEqual((await onizle(e.id)).satinAlmaTalepleri.filter((x) => x.kapatmaSurumu !== undefined).map((x) => x.id).sort(), [t.id, u.id].sort());
    assert.equal((await kapatarakIptal(e.id, [t.id])).durum, 200);
    assert.deepEqual([(await tam(t.id)).durum, (await tam(u.id)).durum, await emirDurumu(alt)], ['iptal', 'taslak', 'iptal']);
  });

  test('D3: iptal, talebi yazan işlemi bekler ve değişikliği görür; kilitlenme olmaz', async () => {
    const e = await ac(5, [await makine()]);
    const t = await talep('taslak', [{ emir: e.id }]);
    const p = await onizle(e.id);
    let bekledi = false;
    let iptalIstegi: Promise<Cevap<{ mesaj?: string }>> | undefined;
    await tx(async (db) => {
      // Talep kaydının sırası: önce talep, sonra kalemin emri (yabancı anahtar kilidi).
      await db.sorgu('UPDATE satin_alma_talep SET surum = surum + 1 WHERE id = $1', [t.id]);
      iptalIstegi = kapatarakIptal(e.id, [t.id], p);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      for (let i = 0; i < 100; i += 1) {
        bekledi = (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))', [pid]))!.n > 0;
        if (bekledi) break;
        await new Promise((r) => { setTimeout(r, 20); });
      }
      // NOWAIT: iptal talebi beklerken emri kilitlemiş olsaydı burada hata verirdi (ters sıra).
      await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR KEY SHARE NOWAIT', [e.id]);
    });
    assert.ok(bekledi, 'iptal talebin kilidini bekledi');
    assert.equal((await iptalIstegi!).durum, 409);
    await degismedi(e.id, t.id);
  });
});
