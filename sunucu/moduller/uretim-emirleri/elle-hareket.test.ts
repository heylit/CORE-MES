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
import { adimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import { elleIlkParcaCozucusu, emirBaslat, emirBitir, emirDevam, emirDuraklat, emirSayim, smartesHareketi, smartesSayimi, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import {
  DUZELT_DEGISIKLIK_YOK, DUZELT_DUZELTME, DUZELT_EKSI, DUZELT_GECMIS, DUZELT_SAYIM_YOK, DUZELT_SONRAKI, DUZELT_YETKI, ELLE_ACIK_ADIM, ELLE_BITMIS_ADIM, ELLE_FASON,
  ELLE_HURDA_NEDENI, ELLE_OPERATOR, ELLE_ZAMAN_ILERI,
} from './elle-hareket-kurallar.ts';
import { adimCalismaSahibi, kayitEkle } from './sorgular.ts';
import { ADIM_BASLAMIS, ELLE_KAYNAK, KAPANIS_KILITLI, KAPSAM_DISI, KAYIT_ANI_ESKI, TERMINAL_KAYNAK, sahipReddiMetni } from './kurallar.ts';
import { hurdaSayimDinle, saglamSayimDinle } from './sayim-olayi.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('4248 E1 elle üretim girişi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;
  let nedenId = 0;
  let firma = 0;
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
  async function girisYap(kullaniciAdi: string): Promise<void> {
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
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
    await girisYap(kullaniciAdi);
  }
  async function makine(): Promise<{ makine: number; istasyon: number }> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`GGM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`GGI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id, 'talasli']))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist]);
    const m = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`GGMK${sayac}`, 'Tezgah', ist]))!.id;
    return { makine: m, istasyon: ist };
  }
  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak']): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak,
    ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1.5',
    terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  // Üç makine adımı; fasonlu verilirse ikinci adım fasondur.
  async function emirAc(adet = 120, fasonlu = false): Promise<{ id: number; istasyonlar: number[]; makineler: number[] }> {
    const yerler = [await makine(), await makine(), await makine()];
    const kaynaklar: IsEmriGirdisi['kaynak'][] = yerler.map((y, i) => (fasonlu && i === 1 ? { tur: 'fason', id: firma } : { tur: 'makine', id: y.makine }));
    const r = await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: kaynaklar.map((k, i) => adim(i + 1, k)), projeId: null, emirTuru: 'stok',
    }));
    return { id: r.uretimEmriId, istasyonlar: yerler.map((y) => y.istasyon), makineler: yerler.map((y) => y.makine) };
  }
  async function ayrinti(id: number): Promise<AdimliEmirAyrintisi> {
    const c = await istek('yonetici', 'GET', `/adimli-emirler/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return adimliEmirCevabi.parse(c.govde).emir;
  }
  const SAAT_MS = 3_600_000;
  // saat-serbest: sunucu anı vt saatidir; giriş anları ondan saatler öncedir, yalnız sıra ve aralık sınanır (gün ve takvim sonuca girmez)
  const once = (saat: number): string => new Date(Date.now() - saat * SAAT_MS).toISOString();
  const govde = (isEmriId: number, ek: Record<string, unknown> = {}) => ({
    isEmriId, baslangic: once(10), bitis: once(9), saglam: 100, hurda: 2, hurdaNedeniId: nedenId, operatorId: kim('operator').id, makineId: null, not: 'ORN- vardiya defterinden',
    ...ek,
  });
  const gir = (id: number, g: unknown, ad = 'planlama') => istek<{ hareketId?: number; uyari?: string | null; mesaj?: string; alan?: string }>(ad, 'POST', `/adimli-emirler/${id}/elle-hareket`, g);
  const defterSayisi = async (id: number): Promise<number> =>
    (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = $1', [id]))!.n;

  before(async () => {
    ortam = await testVeritabaniKur('uretim_elle');
    elleIlkParcaCozucusu(async () => 'gerekmez');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await girisYap('yonetici');
    await kisiEkle('planlama', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    await kisiEkle('kapsamli', 'planlama_proje');
    await kisiEkle('uretimmuduru', 'uretim_muduru');
    firma = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('GG-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    nedenId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('GG-TK', 'Deneme takım kırılması', 900) RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GG-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('gg-dnm-1', 'mamul', 'GG-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'gg-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => {
    elleIlkParcaCozucusu(null);
    await ortam?.kaldir();
  });

  test('yetki: üretim ekleme işlemi olmayan operatör 403 alır, emir değişmez; planlama girer', async () => {
    const { id } = await emirAc();
    const e = await ayrinti(id);
    const a1 = e.isEmirleri[0]!.id;
    const red = await gir(id, govde(a1), 'operator');
    assert.equal(red.durum, 403, JSON.stringify(red.govde));
    assert.equal((await ayrinti(id)).surum, e.surum);
    assert.equal(await defterSayisi(id), 0);
    const kabul = await gir(id, govde(a1));
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
  });

  test('giriş: adım operatörle başlangıçta başlar, bitişte biter; sayım elle kanallı, süreye girer; defter girenin izini tutar', async () => {
    const { id } = await emirAc();
    const e = await ayrinti(id);
    const [a1, a2] = e.isEmirleri;
    const g = govde(a1!.id);
    const r = await gir(id, g);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const sonra = await ayrinti(id);
    assert.deepEqual(sonra.isEmirleri.map((a) => a.durum), ['tamam', 'bekliyor', 'bekliyor']);
    assert.equal(sonra.isEmirleri[0]?.saglamAdet, 100);
    const sayim = await o().sahip.sorgu<{ kaynak: string | null; tur: string; adet: number; duzeltme: boolean; kisi: number }>(
      'SELECT kaynak, tur, adet, duzeltme, kisi_id AS kisi FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id', [id]);
    const op = kim('operator').id;
    assert.deepEqual(sayim, [
      { kaynak: 'elle', tur: 'hurda', adet: 2, duzeltme: false, kisi: op },
      { kaynak: 'elle', tur: 'saglam', adet: 100, duzeltme: false, kisi: op },
    ], 'sağlam düzeltme değil olağan sayımdır');
    const kayit = await o().sahip.sorgu<{ olay: string; kisi: number; zaman: string }>(
      `SELECT olay, kisi_id AS kisi, to_char(zaman AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') AS zaman FROM uretim_kaydi WHERE emir_id = $1 ORDER BY id`, [id]);
    assert.deepEqual(kayit, [{ olay: 'baslat', kisi: op, zaman: g.baslangic.slice(0, 19) }, { olay: 'bitir', kisi: op, zaman: g.bitis.slice(0, 19) }]);
    const adim = await o().sahip.tek<{ sure: number }>('SELECT extract(epoch FROM bitis - baslama)::int AS sure FROM uretim_emirleri_is_emri WHERE id = $1', [a1!.id]);
    assert.equal(adim?.sure, 3600, 'adımın süresi girilen saat aralığıdır');
    const d = await o().sahip.tek<{ tur: string; giren: number; operator: number; neden: string | null; saglam: number; hurda: number }>(
      'SELECT tur, giren_id AS giren, operator_id AS operator, neden, saglam_adet AS saglam, hurda_adet AS hurda FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = $1', [id]);
    assert.deepEqual(d, { tur: 'uretim', giren: kim('planlama').id, operator: op, neden: 'ORN- vardiya defterinden', saglam: 100, hurda: 2 });
    assert.equal(a2?.durum, 'bekliyor');
  });

  test('makine: seçilen makine adımda kullanılır, sayıma ve deftere yazılır; seçilmezse atanmış makine, defterde boş', async () => {
    const { id, istasyonlar, makineler } = await emirAc();
    const [a1, a2] = (await ayrinti(id)).isEmirleri;
    const ikinci = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`GGMK-2-${id}`, 'Tezgah 2', istasyonlar[0]]))!.id;
    assert.equal((await gir(id, govde(a1!.id, { makineId: ikinci }))).durum, 200);
    const sec = await o().sahip.sorgu<{ sayim: number | null }>('SELECT makine_id AS sayim FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id', [id]);
    assert.deepEqual(sec.map((x) => x.sayim), [ikinci, ikinci], 'hurda ve sağlam seçilen makinede sayılır');
    const d1 = await o().sahip.tek<{ makine: number | null }>('SELECT makine_id AS makine FROM uretim_emirleri_elle_hareket WHERE is_emri_id = $1', [a1!.id]);
    assert.equal(d1?.makine, ikinci);
    assert.equal((await gir(id, govde(a2!.id, { baslangic: once(8), bitis: once(7) }))).durum, 200);
    const atanan = makineler[1];
    const s2 = await o().sahip.sorgu<{ makine: number | null }>('SELECT makine_id AS makine FROM uretim_sayimi WHERE is_emri_id = $1', [a2!.id]);
    assert.deepEqual(s2.map((x) => x.makine), [atanan, atanan], 'seçilmezse adımın makinesi');
    const d2 = await o().sahip.tek<{ makine: number | null }>('SELECT makine_id AS makine FROM uretim_emirleri_elle_hareket WHERE is_emri_id = $1', [a2!.id]);
    assert.equal(d2?.makine, null);
  });

  test('son adım dahil: üç adım sırayla girilince emir biter', async () => {
    const { id } = await emirAc();
    const adimlar = (await ayrinti(id)).isEmirleri;
    for (const [i, a] of adimlar.entries()) {
      const r = await gir(id, govde(a.id, { baslangic: once(12 - i * 3), bitis: once(11 - i * 3), saglam: 98, hurda: 0, hurdaNedeniId: null }));
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
    }
    const son = await ayrinti(id);
    assert.deepEqual(son.isEmirleri.map((a) => a.durum), ['tamam', 'tamam', 'tamam']);
    assert.equal(son.durum, 'bitti');
    assert.equal(await defterSayisi(id), 3);
  });

  test('ret: terminalde açık adım, bitmiş adım, fason, ileri saat, nedensiz hurda, önceki olaydan eski başlangıç, pasif operatör, pasif hurda nedeni, kapsam dışı giren; hiçbiri emri değiştirmez', async () => {
    const acik = await emirAc();
    const acikAdim = (await ayrinti(acik.id)).isEmirleri[0]!.id;
    await tx((db) => emirBaslat(db, kim('operator'), acik.id, undefined, undefined, acikAdim));
    const r1 = await gir(acik.id, govde(acikAdim));
    assert.deepEqual([r1.durum, r1.govde.mesaj], [409, ELLE_ACIK_ADIM]);

    const fasonlu = await emirAc(120, true);
    const fasonAdimi = (await ayrinti(fasonlu.id)).isEmirleri[1]!.id;
    const r3 = await gir(fasonlu.id, govde(fasonAdimi));
    assert.deepEqual([r3.durum, r3.govde.mesaj], [409, ELLE_FASON]);

    const { id } = await emirAc();
    const [a1, a2] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id))).durum, 200);
    const once1 = await ayrinti(id);
    const r2 = await gir(id, govde(a1!.id, { baslangic: once(8), bitis: once(7) }));
    assert.deepEqual([r2.durum, r2.govde.mesaj], [409, ELLE_BITMIS_ADIM]);
    // saat-serbest: bitiş şimdiden iki saat sonra; yalnız "ileri" reddi sınanır
    const r4 = await gir(id, govde(a2!.id, { baslangic: once(1), bitis: new Date(Date.now() + 2 * SAAT_MS).toISOString() }));
    assert.deepEqual([r4.durum, r4.govde.mesaj, r4.govde.alan], [400, ELLE_ZAMAN_ILERI, 'bitis']);
    const r5 = await gir(id, govde(a2!.id, { baslangic: once(8), bitis: once(7), hurdaNedeniId: null }));
    assert.deepEqual([r5.durum, r5.govde.mesaj, r5.govde.alan], [400, ELLE_HURDA_NEDENI, 'hurdaNedeniId']);
    const r6 = await gir(id, govde(a2!.id, { baslangic: once(20), bitis: once(19) }));
    assert.deepEqual([r6.durum, r6.govde.mesaj], [400, KAYIT_ANI_ESKI], 'başlangıç emrin son olayından önce olamaz');
    const pasif = await o().sahip.tek<{ id: number }>("INSERT INTO kisi (ad, aktif) VALUES ('Deneme Pasif', false) RETURNING id");
    const r7 = await gir(id, govde(a2!.id, { baslangic: once(6), bitis: once(5), operatorId: pasif!.id }));
    assert.deepEqual([r7.durum, r7.govde.mesaj, r7.govde.alan], [400, ELLE_OPERATOR, 'operatorId'], 'pasif kişi üretmiş gibi girilmez');
    const pasifNeden = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira, aktif) VALUES ('GG-PSF', 'Deneme pasif neden', 901, false) RETURNING id"))!.id;
    const r8 = await gir(id, govde(a2!.id, { baslangic: once(6), bitis: once(5), hurdaNedeniId: pasifNeden }));
    assert.deepEqual([r8.durum, r8.govde.alan], [400, 'hurdaNedeniId'], 'pasif hurda nedeniyle girilmez');
    // Girenin kapsamı: operatör kapsamda olsa da kısıtlı giren yalnız kendi iş merkezlerine girer.
    const baskaMerkez = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('GGM-KAPSAM', 'Deneme başka merkez') RETURNING id"))!.id;
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kim('kapsamli').id, baskaMerkez]);
    // Deneme istasyonları herkese yetkinlik verir; yetkinlik de kapsamı genişlettiği için kısıtlı girenden alınır.
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kim('kapsamli').id]);
    const r9 = await gir(id, govde(a2!.id, { baslangic: once(6), bitis: once(5) }), 'kapsamli');
    assert.deepEqual([r9.durum, r9.govde.mesaj], [403, KAPSAM_DISI], 'kapsam dışı giren 403 alır');
    const sonra = await ayrinti(id);
    assert.equal(sonra.surum, once1.surum);
    assert.deepEqual(sonra.isEmirleri.map((a) => a.durum), once1.isEmirleri.map((a) => a.durum));
    assert.equal(await defterSayisi(id), 1);
  });

  test('ilk parça: adım ilk parça isterse sağlam karar bekler, adım bitmez, giriş reddedilir; istemezse girer', async () => {
    const { id } = await emirAc();
    const a1 = (await ayrinti(id)).isEmirleri[0]!.id;
    const once1 = await ayrinti(id);
    elleIlkParcaCozucusu(async (_db, isEmriId) => (isEmriId === a1 ? 'gerekli' : 'gerekmez'));
    try {
      const r = await gir(id, govde(a1));
      assert.equal(r.durum, 409, JSON.stringify(r.govde));
      assert.match(r.govde.mesaj ?? '', /ilk parça/);
      assert.equal((await ayrinti(id)).surum, once1.surum);
      assert.equal(await defterSayisi(id), 0);
    } finally {
      elleIlkParcaCozucusu(async () => 'gerekmez');
    }
    assert.equal((await gir(id, govde(a1))).durum, 200);
  });

  test('seçenekler: giriş yetkisiyle açık emir ve yalnız girilebilir adımları, etkin kişiler ve hurda nedenleri; yetkisize 403', async () => {
    // 4270: başka iş merkezine kısıtlı ikinci operatör; adımın Üreten listesine girmez.
    await kisiEkle('operator2', 'operator');
    const kisitMerkez = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('GGM-URETEN', 'Deneme üreten merkezi') RETURNING id"))!.id;
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kim('operator2').id, kisitMerkez]);
    const { id } = await emirAc(120, true);
    // Deneme istasyonları herkese yetkinlik verir; yetkinlik de kapsamı genişlettiği için kısıtlı operatörden alınır.
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kim('operator2').id]);
    const adimlar = (await ayrinti(id)).isEmirleri;
    const a1 = adimlar.find((a) => a.opNo === 10);
    const a3 = adimlar.find((a) => a.opNo === 30);
    assert.equal((await gir(id, govde(a1!.id))).durum, 200);
    const red = await istek('operator', 'GET', '/adimli-emirler/elle-hareket/secenekler');
    assert.equal(red.durum, 403);
    const c = await istek<{
      emirler: { id: number; adimlar: { id: number; makineId: number | null; makineler: { id: number }[]; operatorIdleri: number[] }[] }[];
      operatorler: { id: number }[]; hurdaNedenleri: { id: number }[];
    }>(
      'planlama', 'GET', '/adimli-emirler/elle-hareket/secenekler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const e = c.govde.emirler.find((x) => x.id === id);
    assert.deepEqual(e?.adimlar.map((a) => a.id), [a3!.id], 'biten adım, fason adım ve istasyonsuz (kaynaksız) adım listelenmez');
    const op30 = e?.adimlar[0];
    assert.ok(op30?.makineId !== null && op30?.makineler.some((m) => m.id === op30.makineId), 'atanmış makine istasyonun makineleri arasında');
    // 4270: Üreten yalnız üretim yapan kişiler (Arkon operatörü); planlama ve müdür hesapları listede yok.
    const operatorler = c.govde.operatorler.map((k) => k.id);
    assert.ok(operatorler.includes(kim('operator').id) && operatorler.includes(kim('operator2').id));
    assert.deepEqual([yoneticiId, kim('planlama').id, kim('uretimmuduru').id, kim('kapsamli').id].filter((k) => operatorler.includes(k)), [], 'operatör olmayan hesap Üreten listesinde yok');
    assert.ok(op30?.operatorIdleri.includes(kim('operator').id), 'kısıtsız operatör adımın listesinde');
    assert.ok(!op30?.operatorIdleri.includes(kim('operator2').id), 'başka iş merkezine kısıtlı operatör adımın listesinde yok');
    assert.ok(c.govde.hurdaNedenleri.some((n) => n.id === nedenId));
    // Açık olmayan emir (taslak ya da adımı bekleyen bitmiş emir) girilebilir adımı olsa da listelenmez.
    const taslak = await emirAc();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [taslak.id]);
    const kapali = await emirAc();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 0 WHERE id = $1", [kapali.id]);
    const c2 = await istek<{ emirler: { id: number }[] }>('planlama', 'GET', '/adimli-emirler/elle-hareket/secenekler');
    assert.deepEqual(c2.govde.emirler.filter((x) => x.id === kapali.id || x.id === taslak.id), []);
  });

  test('defter yalnız eklenir: satır değiştirilemez', async () => {
    const { id } = await emirAc();
    const a1 = (await ayrinti(id)).isEmirleri[0]!.id;
    assert.equal((await gir(id, govde(a1))).durum, 200);
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emirleri_elle_hareket SET saglam_adet = 1 WHERE uretim_emri_id = $1', [id]));
  });

  // 4248 E1b: satırdaki Düzelt (sayım satırı, yeni adet, zorunlu neden).
  type Sayim = { id: number; tur: string; adet: number; duzeltme: boolean; kaynak: string | null; kisi: number; neden: number | null };
  const sayimlar = (isEmriId: number): Promise<Sayim[]> => o().sahip.sorgu<Sayim>(
    'SELECT id, tur, adet, duzeltme, kaynak, kisi_id AS kisi, hurda_nedeni_id AS neden FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id', [isEmriId]);
  const duzelt = (id: number, g: unknown, ad = 'planlama') =>
    istek<{ hareketId?: number; mesaj?: string; alan?: string }>(ad, 'POST', `/adimli-emirler/${id}/elle-duzeltme`, g);
  const saglamAdedi = async (id: number, isEmriId: number): Promise<number | null> =>
    (await ayrinti(id)).isEmirleri.find((a) => a.id === isEmriId)?.saglamAdet ?? null;
  const kopya = async (sayimId: number, adet: number, duzeltme: boolean, kaynak: string): Promise<number> => (await o().sahip.tek<{ id: number }>(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id, kaynak)
     SELECT emir_id, kisi_id, istasyon_id, 'saglam', $2, $3, now(), is_emri_id, $4 FROM uretim_sayimi WHERE id = $1 RETURNING id`,
    [sayimId, adet, duzeltme, kaynak]))!.id;
  const elleAdimi = async (adet = 100) => {
    const { id } = await emirAc();
    const [a1, a2] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id, { saglam: adet }))).durum, 200);
    const satirlar = await sayimlar(a1!.id);
    return { id, a1: a1!.id, a2: a2!.id, saglam: satirlar.find((x) => x.tur === 'saglam')!, hurda: satirlar.find((x) => x.tur === 'hurda')! };
  };

  test('düzelt: sağlam satırı yeni adetle; fark düzeltme sayımı, bitmiş adımın sağlamı, ikinci düzeltme etkin adetten; defter', async () => {
    const { id, a1, saglam } = await elleAdimi();
    const olaylar: [string, string, number | null][] = [];
    const birak = saglamSayimDinle(async (_db, olay) => { if (olay.uretimEmriId === id) olaylar.push([olay.fark, olay.kaliteDurumu, olay.refakatPartisiId]); });
    const r = await duzelt(id, { sayimId: saglam.id, adet: 90, hurdaNedeniId: null, neden: 'ORN- sayım hatası' });
    birak();
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(olaylar, [['-10', 'serbest', null]], 'stok olayı farkla, asıl satırın refakat partisiyle');
    const kopyalar = await o().sahip.sorgu<{ k: string }>(
      `SELECT concat_ws('/', istasyon_id, makine_id, refakat_partisi_id, kisi_id) AS k FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam' ORDER BY id`, [a1]);
    assert.equal(new Set(kopyalar.map((x) => x.k)).size, 1, 'düzeltme satırı asıl satırın istasyon, makine, refakat ve kişisini taşır');
    assert.equal(await saglamAdedi(id, a1), 90);
    const op = kim('operator').id;
    assert.deepEqual((await sayimlar(a1)).filter((x) => x.duzeltme).map(({ tur, adet, kaynak, kisi }) => ({ tur, adet, kaynak, kisi })),
      [{ tur: 'saglam', adet: -10, kaynak: 'elle', kisi: op }], 'fark operatörün düzeltme sayımıdır');
    assert.equal((await duzelt(id, { sayimId: saglam.id, adet: 95, hurdaNedeniId: null, neden: 'ORN- yeniden sayıldı' })).durum, 200);
    assert.equal(await saglamAdedi(id, a1), 95, 'ikinci düzeltme ilkinin adedinden farkı yazar');
    assert.deepEqual((await sayimlar(a1)).filter((x) => x.id > saglam.id).map((x) => [x.adet, x.duzeltme]), [[-10, true], [5, false]], 'artı fark olağan sayımdır');
    const d = await o().sahip.sorgu<{ tur: string; sayim: number | null; saglam: number; neden: string; giren: number }>(
      `SELECT tur, duzeltilen_sayim_id AS sayim, saglam_adet AS saglam, neden, giren_id AS giren FROM uretim_emirleri_elle_hareket
        WHERE uretim_emri_id = $1 AND tur = 'duzeltme' ORDER BY id`, [id]);
    assert.deepEqual(d, [
      { tur: 'duzeltme', sayim: saglam.id, saglam: 90, neden: 'ORN- sayım hatası', giren: kim('planlama').id },
      { tur: 'duzeltme', sayim: saglam.id, saglam: 95, neden: 'ORN- yeniden sayıldı', giren: kim('planlama').id },
    ]);
    const tekrar = await duzelt(id, { sayimId: saglam.id, adet: 95, hurdaNedeniId: null, neden: 'ORN- aynı' });
    assert.deepEqual([tekrar.durum, tekrar.govde.mesaj], [400, DUZELT_DEGISIKLIK_YOK]);
    const nedensiz = await duzelt(id, { sayimId: saglam.id, adet: 94, hurdaNedeniId: null, neden: '  ' });
    assert.equal(nedensiz.durum, 400, 'düzeltme nedeni zorunlu');
  });

  test('düzelt: hurda nedeni değişirse etkin nedenle eksi, yeni nedenle artı iki satır; neden aynıysa tek fark', async () => {
    const { id, a1, hurda } = await elleAdimi();
    const yeni = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('GG-CPK', 'Deneme çapak', 902) RETURNING id"))!.id;
    const fireler: [string, number][] = [];
    const birak = hurdaSayimDinle(async (_db, olay) => { if (olay.uretimEmriId === id) fireler.push([olay.fark, olay.hurdaNedeniId]); });
    const r = await duzelt(id, { sayimId: hurda.id, adet: 3, hurdaNedeniId: yeni, neden: 'ORN- neden yanlış' });
    birak();
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(fireler, [['-2', nedenId], ['3', yeni]], 'fire olayı iki satırla, kendi nedenleriyle');
    const sonraki = (await sayimlar(a1)).filter((x) => x.id > hurda.id && x.tur === 'hurda');
    assert.deepEqual(sonraki.map(({ adet, neden }) => ({ adet, neden })), [{ adet: -2, neden: nedenId }, { adet: 3, neden: yeni }]);
    assert.equal((await duzelt(id, { sayimId: hurda.id, adet: 1, hurdaNedeniId: null, neden: 'ORN- bir tane' })).durum, 200);
    const son = (await sayimlar(a1)).filter((x) => x.tur === 'hurda').at(-1);
    assert.deepEqual([son?.adet, son?.neden], [-2, yeni], 'neden verilmezse etkin neden (son düzeltmeninki) kalır');
  });

  test('düzelt yetkisi: üretim ekleme yoksa 403; terminal sayımı sayım düzeltme ister (planlama 403, üretim müdürü yazar)', async () => {
    const { id, saglam } = await elleAdimi();
    const red = await duzelt(id, { sayimId: saglam.id, adet: 90, hurdaNedeniId: null, neden: 'ORN-' }, 'operator');
    assert.equal(red.durum, 403);
    const terminal = await kopya(saglam.id, 4, false, 'terminal');
    const t1 = await duzelt(id, { sayimId: terminal, adet: 3, hurdaNedeniId: null, neden: 'ORN-' });
    assert.deepEqual([t1.durum, t1.govde.mesaj], [403, DUZELT_YETKI]);
    const t2 = await duzelt(id, { sayimId: terminal, adet: 3, hurdaNedeniId: null, neden: 'ORN- müdür' }, 'uretimmuduru');
    assert.equal(t2.durum, 200, JSON.stringify(t2.govde));
    const bilgi = await istek<{ adet: number; engel: string | null }>('planlama', 'GET', `/adimli-emirler/elle-duzeltme/${String(terminal)}`);
    assert.deepEqual([bilgi.durum, bilgi.govde.adet, bilgi.govde.engel], [200, 3, DUZELT_YETKI], 'bilgi etkin adedi ve engeli söyler');
  });

  test('düzelt: stok dinleyicisi reddederse (teslim edilenin altına inme) hiçbir şey yazılmaz; emir ve adım değişmez', async () => {
    const { id, a2 } = await elleAdimi();
    assert.equal((await gir(id, govde(a2, { baslangic: once(8), bitis: once(7), saglam: 100 }))).durum, 200);
    const adimlar = (await ayrinti(id)).isEmirleri;
    const sonAdim = adimlar.at(-1)!.id;
    for (const [i, a] of adimlar.entries()) {
      if (a.id === adimlar[0]!.id || a.id === a2) continue;
      assert.equal((await gir(id, govde(a.id, { baslangic: once(7 - i), bitis: once(6 - i), saglam: 100 }))).durum, 200);
    }
    const son = (await sayimlar(sonAdim)).find((x) => x.tur === 'saglam')!;
    const emirSaglami = async () => (await o().sahip.tek<{ s: number | null }>('SELECT saglam_adet AS s FROM uretim_emri WHERE id = $1', [id]))?.s ?? null;
    const sayi = async (tablo: string) => (await o().sahip.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${tablo} WHERE ${tablo === 'uretim_sayimi' ? 'emir_id' : 'uretim_emri_id'} = $1`, [id]))!.n;
    const once_ = { emir: await emirSaglami(), adim: await saglamAdedi(id, sonAdim), sayim: await sayi('uretim_sayimi'), defter: await sayi('uretim_emirleri_elle_hareket') };
    assert.equal(once_.emir, 100, 'son adım emri bitirdi');
    // Stok: 95 adet teslim edildi; eksi fark teslimin altına inerse dinleyici reddeder (stok/servis/uretim.ts kuralı).
    const birak = saglamSayimDinle(async (_db, olay) => { if (Number(olay.fark) < 0) throw dogrulama('95 adet teslim edildi; sayı bunun altına düşürülemez', 'saglamAdet'); });
    try {
      const r = await duzelt(id, { sayimId: son.id, adet: 90, hurdaNedeniId: null, neden: 'ORN- sayım' });
      assert.deepEqual([r.durum, r.govde.mesaj], [400, '95 adet teslim edildi; sayı bunun altına düşürülemez']);
    } finally {
      birak();
    }
    assert.deepEqual({ emir: await emirSaglami(), adim: await saglamAdedi(id, sonAdim), sayim: await sayi('uretim_sayimi'), defter: await sayi('uretim_emirleri_elle_hareket') }, once_);
  });

  test('düzelt sınırları: başka emrin sayımı yol emriyle düzeltilmez, kapsam dışı 403, pasif hurda nedeni 400; hiçbiri yazmaz', async () => {
    const { id, a1, saglam, hurda } = await elleAdimi();
    const baska = await emirAc();
    const r1 = await duzelt(baska.id, { sayimId: saglam.id, adet: 90, hurdaNedeniId: null, neden: 'ORN-' });
    assert.deepEqual([r1.durum, r1.govde.mesaj], [404, DUZELT_SAYIM_YOK]);
    const merkez = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('GGM-KAPSAM-D', 'Deneme başka merkez D') RETURNING id"))!.id;
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kim('kapsamli').id, merkez]);
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kim('kapsamli').id]);
    const r2 = await duzelt(id, { sayimId: saglam.id, adet: 90, hurdaNedeniId: null, neden: 'ORN-' }, 'kapsamli');
    assert.deepEqual([r2.durum, r2.govde.mesaj], [403, KAPSAM_DISI]);
    const pasif = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira, aktif) VALUES ('GG-PSF-D', 'Deneme pasif D', 903, false) RETURNING id"))!.id;
    const r3 = await duzelt(id, { sayimId: hurda.id, adet: 2, hurdaNedeniId: pasif, neden: 'ORN-' });
    assert.deepEqual([r3.durum, r3.govde.alan], [400, 'hurdaNedeniId']);
    assert.deepEqual((await sayimlar(a1)).filter((x) => x.id > Math.max(saglam.id, hurda.id)), [], 'hiçbir düzeltme sayımı yazılmadı');
  });

  test('düzelt reddi: geçmiş giriş ve düzeltme satırı, kapanışı tamam emir, sonraki adımın işlediği, eksiye inen; hiçbiri adımı değiştirmez', async () => {
    const { id, a1, a2, saglam } = await elleAdimi();
    // Sonraki adımın girişi önce: elle girişin saati emrin son olayından sonra olmalı (eklenen satırlar şimdiki anla yazılır).
    assert.equal((await gir(id, govde(a2, { baslangic: once(8), bitis: once(7), saglam: 98, hurda: 2 }))).durum, 200);
    const ekle = (adet: number, duzeltme: boolean, kaynak: string) => kopya(saglam.id, adet, duzeltme, kaynak);
    const gecmis = await duzelt(id, { sayimId: await ekle(1, false, 'gecmis'), adet: 0, hurdaNedeniId: null, neden: 'ORN-' });
    assert.deepEqual([gecmis.durum, gecmis.govde.mesaj], [409, DUZELT_GECMIS]);
    const dz = await duzelt(id, { sayimId: await ekle(-1, true, 'elle'), adet: 0, hurdaNedeniId: null, neden: 'ORN-' });
    assert.deepEqual([dz.durum, dz.govde.mesaj], [409, DUZELT_DUZELTME]);
    const oncesi = await saglamAdedi(id, a1);
    // Sonraki adım 100 parça işledi (98 sağlam, 2 hurda): önceki adım 90'a inemez.
    const sonraki = await duzelt(id, { sayimId: saglam.id, adet: 90, hurdaNedeniId: null, neden: 'ORN-' });
    assert.deepEqual([sonraki.durum, sonraki.govde.mesaj], [409, DUZELT_SONRAKI]);
    assert.equal(await saglamAdedi(id, a1), oncesi);
    // Adım toplamı eksiye inemez: başka bir eksi düzeltme varken asıl satır sıfıra inerse.
    const eksiAdim = await elleAdimi(5);
    await kopya(eksiAdim.saglam.id, 1, false, 'terminal');
    await kopya(eksiAdim.saglam.id, -6, true, 'terminal');
    const eksi = await duzelt(eksiAdim.id, { sayimId: eksiAdim.saglam.id, adet: 0, hurdaNedeniId: null, neden: 'ORN-' });
    assert.deepEqual([eksi.durum, eksi.govde.mesaj], [409, DUZELT_EKSI]);
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
       ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [id]);
    const kapanis = await duzelt(id, { sayimId: saglam.id, adet: 99, hurdaNedeniId: null, neden: 'ORN-' });
    assert.deepEqual([kapanis.durum, kapanis.govde.mesaj], [409, KAPANIS_KILITLI]);
    const defter = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = ANY($1::int[]) AND tur = 'duzeltme'", [[id, eksiAdim.id]]);
    assert.equal(defter?.n, 0);
  });
  test('4248 K2: aktarım açıkken yok makinesinde terminal, elle kapalı makinede elle reddedilir; Terminal + SmartES\'te çalışmanın sahibi başlatandır', async () => {
    const aktarim = async (deger: boolean) => {
      const c = await istek('yonetici', 'POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    const kaynak = (m: number, k: string, elle: boolean) => o().sahip.sorgu("UPDATE makine SET uretim_kaynagi = $2, elle_giris = $3, uretim_kaynagi_gecerlilik = now() - interval '1 day' WHERE id = $1", [m, k, elle]);
    const yonetici = async (db: Db) => (await kullaniciYukle(db, yoneticiId))!;
    const komut = (is: (db: Db) => Promise<unknown>) => tx(is).then(() => null, (h: Error) => h.message);
    const sahip = (adim: number) => o().sahip.tek<{ k: string | null }>(
      "SELECT baslatan_kaynak AS k FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'baslat' ORDER BY id DESC LIMIT 1", [adim]).then((r) => r?.k ?? null);
    await aktarim(true);
    try {
      // 'yok' (yalnız elle): terminal başlatamaz; elle girer ve başlatmanın kaynağı elle yazılır.
      const { id, makineler } = await emirAc();
      const [a1, a2] = (await ayrinti(id)).isEmirleri.map((a) => a.id) as [number, number];
      await kaynak(makineler[0]!, 'yok', true);
      assert.equal(await komut(async (db) => emirBaslat(db, await yonetici(db), id, [makineler[0]!], undefined, a1)), TERMINAL_KAYNAK);
      const elle = await gir(id, govde(a1, { makineId: makineler[0] }));
      assert.equal(elle.durum, 200, JSON.stringify(elle.govde));
      assert.equal(await sahip(a1), 'elle');
      // Terminal açık, elle kapalı: elle giriş 409 ve hiçbir şey yazılmaz.
      await kaynak(makineler[1]!, 'terminal', false);
      const defter = await defterSayisi(id);
      const red = await gir(id, govde(a2, { makineId: makineler[1], baslangic: once(8), bitis: once(7) }));
      assert.deepEqual([red.durum, red.govde.mesaj], [409, ELLE_KAYNAK]);
      assert.equal(await defterSayisi(id), defter);
      assert.equal((await ayrinti(id)).isEmirleri[1]?.durum, 'bekliyor');

      // Terminal + SmartES: terminal başlattı -> SmartES sayımı reddedilir, terminal sayar; SmartES başlattı -> terminal sayımı reddedilir.
      const t = await emirAc();
      const [b1] = (await ayrinti(t.id)).isEmirleri.map((a) => a.id) as [number];
      await kaynak(t.makineler[0]!, 'ikisi', true);
      assert.equal(await komut(async (db) => emirBaslat(db, await yonetici(db), t.id, [t.makineler[0]!], undefined, b1)), null);
      assert.equal(await sahip(b1), 'terminal');
      assert.equal(await komut((db) => smartesSayimi(db, yoneticiId, t.id, { tur: 'saglam', adet: 1 }, { onayKimligi: 942481, isEmriId: b1 })), sahipReddiMetni('terminal'));
      assert.equal(await komut(async (db) => emirSayim(db, await yonetici(db), t.id, { tur: 'saglam', adet: 1 }, { isEmriId: b1 })), null);

      const sm = await emirAc();
      const [c1] = (await ayrinti(sm.id)).isEmirleri.map((a) => a.id) as [number];
      await kaynak(sm.makineler[0]!, 'ikisi', true);
      assert.equal(await komut((db) => smartesHareketi(db, yoneticiId, sm.id, c1, { tur: 'baslat', an: once(1), makineIdleri: [sm.makineler[0]!] }, 942482)), null);
      assert.equal(await sahip(c1), 'smartes');
      assert.equal(await komut(async (db) => emirSayim(db, await yonetici(db), sm.id, { tur: 'saglam', adet: 1 }, { isEmriId: c1 })), sahipReddiMetni('smartes'));
      assert.equal(await komut((db) => smartesSayimi(db, yoneticiId, sm.id, { tur: 'saglam', adet: 1 }, { onayKimligi: 942483, isEmriId: c1 })), null);
      const sayimlar = await o().sahip.sorgu<{ kaynak: string | null }>('SELECT kaynak FROM uretim_sayimi WHERE emir_id = ANY($1::int[]) ORDER BY id', [[t.id, sm.id]]);
      assert.deepEqual(sayimlar.map((x) => x.kaynak), ['terminal', 'smartes'], 'yalnız sahibin sayımı yazıldı');
    } finally {
      await aktarim(false);
    }
  });

  test('4248 K2-3: Terminal + SmartES\'te öteki kaynağın duraklat, devam ve bitişi reddedilir; çalışan adımda başlat ve ayar yine adım kuralıyla; biten çalışmanın sahibi yoktur', async () => {
    const aktarim = async (deger: boolean) => {
      const c = await istek('yonetici', 'POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    const yonetici = async (db: Db) => (await kullaniciYukle(db, yoneticiId))!;
    const komut = (is: (db: Db) => Promise<unknown>) => tx(is).then(() => null, (h: Error) => h.message);
    let kimlik = 942500;
    const sm = (id: number, adim: number, h: Parameters<typeof smartesHareketi>[4]) => komut((db) => smartesHareketi(db, yoneticiId, id, adim, h, (kimlik += 1)));
    // saat-serbest: SmartES hareketinin anı vt saatinden sonra olmalı; yalnız sıra sınanır (gün ve takvim sonuca girmez)
    const simdi = () => new Date().toISOString();
    await aktarim(true);
    try {
      const { id, makineler } = await emirAc();
      const [a1] = (await ayrinti(id)).isEmirleri.map((a) => a.id) as [number];
      const m = makineler[0]!;
      await o().sahip.sorgu("UPDATE makine SET uretim_kaynagi = 'ikisi', elle_giris = true, uretim_kaynagi_gecerlilik = now() - interval '1 day' WHERE id = $1", [m]);
      const terminalde = sahipReddiMetni('terminal');
      assert.equal(await komut(async (db) => emirBaslat(db, await yonetici(db), id, [m], undefined, a1)), null);
      // Çalışan adımda başlat ve ayar sahip kuralından önce adım kuralına takılır (aynı adım ikinci kez başlamaz).
      assert.equal(await sm(id, a1, { tur: 'baslat', an: simdi(), makineIdleri: [m] }), ADIM_BASLAMIS);
      assert.equal(await sm(id, a1, { tur: 'ayar', an: simdi() }), ADIM_BASLAMIS);
      assert.equal(await sm(id, a1, { tur: 'duraklat', an: simdi() }), terminalde, 'duraklat');
      assert.equal(await komut(async (db) => emirDuraklat(db, await yonetici(db), id, undefined, a1)), null);
      assert.equal(await sm(id, a1, { tur: 'devam', an: simdi(), makineIdleri: [m] }), terminalde, 'devam');
      assert.equal(await komut(async (db) => emirDevam(db, await yonetici(db), id, [m], undefined, a1)), null);
      assert.equal(await sm(id, a1, { tur: 'bitir', an: simdi() }), terminalde, 'bitir');
      assert.equal(await komut(async (db) => emirBitir(db, await yonetici(db), id, undefined, undefined, a1)), null);

      // Bitmiş çalışmanın sahibi yoktur; sonraki başlatmanın sahibi sonuncudur. Bugün aynı adım ikinci kez başlamaz (ADIM_BASLAMIS), ikinci
      // başlatma satırı doğrudan yazılarak ölçülür.
      assert.equal(await tx((db) => adimCalismaSahibi(db, a1)), null, 'bitişten sonra sahip yok');
      const ilkBaslat = (await o().sahip.tek<{ istasyon: number; kisi: number }>(
        "SELECT istasyon_id AS istasyon, kisi_id AS kisi FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'baslat'", [a1]))!;
      assert.equal(await tx(async (db) => {
        await kayitEkle(db, id, ilkBaslat.kisi, ilkBaslat.istasyon, 'baslat', null, simdi(), a1, 'smartes');
        const ikinci = await adimCalismaSahibi(db, a1);
        await kayitEkle(db, id, ilkBaslat.kisi, ilkBaslat.istasyon, 'baslat', null, once(-1), a1, 'elle');
        throw new Error(`${String(ikinci)} ${String(await adimCalismaSahibi(db, a1))}`);
      }).catch((h: Error) => h.message), 'smartes elle', 'çalışmanın sahibi son başlatan');
    } finally {
      await aktarim(false);
    }
  });

  test('4248 K2-3: aktarım kapalıyken yok makinesinde terminal, elle kapalı makinede elle yine reddedilir; SmartES ve sahiplik kuralı bağlamaz', async () => {
    const kaynak = (m: number, k: string, elle: boolean) => o().sahip.sorgu("UPDATE makine SET uretim_kaynagi = $2, elle_giris = $3, uretim_kaynagi_gecerlilik = now() - interval '1 day' WHERE id = $1", [m, k, elle]);
    const yonetici = async (db: Db) => (await kullaniciYukle(db, yoneticiId))!;
    // İstasyonun ikinci makinesi yalnız elle: denetim makineleri okur (öteki kurallar da çalışır).
    const yalnizElleKomsu = async (istasyon: number) => kaynak((await o().sahip.tek<{ id: number }>(
      "INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN-Tezgah', $2) RETURNING id", [`ORN-K23-${String((sayac += 1))}`, istasyon]))!.id, 'yok', true);
    const komut = (is: (db: Db) => Promise<unknown>) => tx(is).then(() => null, (h: Error) => h.message);
    const aktarim = async (deger: boolean) => {
      const c = await istek('yonetici', 'POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await aktarim(false);

    const { id, makineler } = await emirAc();
    const [a1, a2] = (await ayrinti(id)).isEmirleri.map((a) => a.id) as [number, number];
    await kaynak(makineler[0]!, 'yok', true);
    assert.equal(await komut(async (db) => emirBaslat(db, await yonetici(db), id, [makineler[0]!], undefined, a1)), TERMINAL_KAYNAK);
    await kaynak(makineler[1]!, 'terminal', false);
    const defter = await defterSayisi(id);
    const red = await gir(id, govde(a2, { makineId: makineler[1], baslangic: once(8), bitis: once(7) }));
    assert.deepEqual([red.durum, red.govde.mesaj], [409, ELLE_KAYNAK]);
    assert.equal(await defterSayisi(id), defter);

    // SmartES seçili makine: aktarım kapalıyken sayım terminaldedir (bugünkü davranış). İstasyonun öteki makinesi yalnız elle: denetim
    // makineleri okur, SmartES kuralı yine bağlamaz.
    const sm = await emirAc();
    const [c1] = (await ayrinti(sm.id)).isEmirleri.map((a) => a.id) as [number];
    await kaynak(sm.makineler[0]!, 'smartes', false);
    await yalnizElleKomsu(sm.istasyonlar[0]!);
    assert.equal(await komut(async (db) => emirBaslat(db, await yonetici(db), sm.id, [sm.makineler[0]!], undefined, c1)), null);
    assert.equal(await komut(async (db) => emirSayim(db, await yonetici(db), sm.id, { tur: 'saglam', adet: 1 }, { isEmriId: c1 })), null);

    // Terminal + SmartES: SmartES başlattı, aktarım sonra kapandı -> sahiplik bağlamaz, terminal sayar.
    const ik = await emirAc();
    const [d1] = (await ayrinti(ik.id)).isEmirleri.map((a) => a.id) as [number];
    await kaynak(ik.makineler[0]!, 'ikisi', true);
    await yalnizElleKomsu(ik.istasyonlar[0]!);
    await aktarim(true);
    try {
      assert.equal(await komut((db) => smartesHareketi(db, yoneticiId, ik.id, d1, { tur: 'baslat', an: once(1), makineIdleri: [ik.makineler[0]!] }, 942491)), null);
    } finally {
      await aktarim(false);
    }
    assert.equal(await komut(async (db) => emirSayim(db, await yonetici(db), ik.id, { tur: 'saglam', adet: 1 }, { isEmriId: d1 })), null);
  });
});
