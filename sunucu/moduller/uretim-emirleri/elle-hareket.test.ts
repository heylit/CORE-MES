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
import { elleIlkParcaCozucusu, emirBaslat, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { ELLE_ACIK_ADIM, ELLE_BITMIS_ADIM, ELLE_FASON, ELLE_HURDA_NEDENI, ELLE_OPERATOR, ELLE_ZAMAN_ILERI } from './elle-hareket-kurallar.ts';
import { KAPSAM_DISI, KAYIT_ANI_ESKI } from './kurallar.ts';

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
    const { id } = await emirAc(120, true);
    const adimlar = (await ayrinti(id)).isEmirleri;
    const a1 = adimlar.find((a) => a.opNo === 10);
    const a3 = adimlar.find((a) => a.opNo === 30);
    assert.equal((await gir(id, govde(a1!.id))).durum, 200);
    const red = await istek('operator', 'GET', '/adimli-emirler/elle-hareket/secenekler');
    assert.equal(red.durum, 403);
    const c = await istek<{ emirler: { id: number; adimlar: { id: number; makineId: number | null; makineler: { id: number }[] }[] }[]; operatorler: { id: number }[]; hurdaNedenleri: { id: number }[] }>(
      'planlama', 'GET', '/adimli-emirler/elle-hareket/secenekler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const e = c.govde.emirler.find((x) => x.id === id);
    assert.deepEqual(e?.adimlar.map((a) => a.id), [a3!.id], 'biten adım, fason adım ve istasyonsuz (kaynaksız) adım listelenmez');
    const op30 = e?.adimlar[0];
    assert.ok(op30?.makineId !== null && op30?.makineler.some((m) => m.id === op30.makineId), 'atanmış makine istasyonun makineleri arasında');
    assert.ok(c.govde.operatorler.some((k) => k.id === kim('operator').id));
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
});
