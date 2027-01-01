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
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { adimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import { elleIlkParcaCozucusu, emirBaslat, fasonDonusuKaydet, planAyrimiCozucusu, sahaAtamasiCozucusu, emirBitir, emirDevam, emirDuraklat, emirSayim, katil, smartesHareketi, smartesSayimi, uretimAkisiKayitlari, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import {
  DUZELT_DEGISIKLIK_YOK, DUZELT_DUZELTME, DUZELT_EKSI, DUZELT_GECMIS, DUZELT_NOTR_ZATEN, DUZELT_SAYIM_YOK, YENIDEN_YAZ_TUR, DUZELT_SONRAKI, DUZELT_YETKI, ELLE_BITMIS_ADIM, YENIDEN_YAZ_SURE_ESKIDE, ELLE_FASON,
  ELLE_HURDA_NEDENI, ELLE_OPERATOR, ELLE_ZAMAN_ILERI, elleGirenAsimi, elleTersSira,
} from './elle-hareket-kurallar.ts';
import { adimCalismaSahibi, kayitEkle } from './sorgular.ts';
import { ADIM_BASLAMIS, ELLE_KAYNAK, KAPANIS_KILITLI, KAPSAM_DISI, KAYIT_ANI_ESKI, SMARTES_URETIMI, TERMINAL_KAYNAK, elleAralikCakismasi, sahipReddiMetni } from './kurallar.ts';
import { hurdaSayimDinle, saglamSayimDinle } from './sayim-olayi.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import { hazirlikCozucusuKaydet, type HazirlikCozucusu } from './hazirlik.ts';
import { elleEngel, elleEngelleriyle, elleEngelNoktasi } from './kural-gecisi.ts';
import { ELLE_ENGELLERI, ELLE_ENGEL_KILITLI } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { cakisma } from '#cekirdek/hata.ts';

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
  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak'], bilesenler?: IsEmriGirdisi['bilesenler']): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak, ...(bilesenler === undefined ? {} : { bilesenler }),
    ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1.5',
    terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  // Üç makine adımı; fasonlu verilirse ikinci adım fasondur. 4275: varsayılan giriş (100 sağlam + 2 hurda) ilk adımı giren adetle bitirir.
  // ilk verilirse ilk adım o makinededir (4274: iki emir aynı makinede).
  // hammadde verilirse ilk adım adet başına 1 tüketir (4275 D2c).
  async function emirAc(adet = 102, fasonlu = false, ilk?: { makine: number; istasyon: number }, hammadde?: number): Promise<{ id: number; istasyonlar: number[]; makineler: number[] }> {
    const yerler = [ilk ?? await makine(), await makine(), await makine()];
    const kaynaklar: IsEmriGirdisi['kaynak'][] = yerler.map((y, i) => (fasonlu && i === 1 ? { tur: 'fason', id: firma } : { tur: 'makine', id: y.makine }));
    const r = await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: kaynaklar.map((k, i) => adim(i + 1, k, i === 0 && hammadde !== undefined ? [{ malzemeNo: hammadde, miktar: '1' }] : undefined)), projeId: null, emirTuru: 'stok',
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
    assert.equal((await gir(id, govde(a2!.id, { baslangic: once(8), bitis: once(7), saglam: 98 }))).durum, 200);
    const atanan = makineler[1];
    const s2 = await o().sahip.sorgu<{ makine: number | null }>('SELECT makine_id AS makine FROM uretim_sayimi WHERE is_emri_id = $1', [a2!.id]);
    assert.deepEqual(s2.map((x) => x.makine), [atanan, atanan], 'seçilmezse adımın makinesi');
    const d2 = await o().sahip.tek<{ makine: number | null }>('SELECT makine_id AS makine FROM uretim_emirleri_elle_hareket WHERE is_emri_id = $1', [a2!.id]);
    assert.equal(d2?.makine, null);
  });

  test('son adım dahil: üç adım sırayla girilince emir biter', async () => {
    const { id } = await emirAc(98);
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

  test('ret: bitmiş adım, fason, ileri saat, nedensiz hurda, pasif operatör, pasif hurda nedeni, kapsam dışı giren; hiçbiri emri değiştirmez', async () => {
    const acik = await emirAc();
    const acikAdim = (await ayrinti(acik.id)).isEmirleri[0]!.id;
    await tx((db) => emirBaslat(db, kim('operator'), acik.id, undefined, undefined, acikAdim));
    // 4275: terminalde açık (çalışan) adıma giriş yazılır; açık çalışma olduğu için adım bitmez.
    const r1 = await gir(acik.id, govde(acikAdim, { baslangic: null, bitis: null }));
    assert.equal(r1.durum, 200, JSON.stringify(r1.govde));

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

  test('4274: geçmiş giriş emrin öteki adımındaki yeni olaydan önce olabilir; adımlar ters sırada girilir; emir başlaması öne, bitişi en geç adıma', async () => {
    const { id } = await emirAc();
    const [a1, a2, a3] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id, { baslangic: once(10), bitis: once(9) }))).durum, 200);
    const r2 = await gir(id, govde(a2!.id, { baslangic: once(20), bitis: once(19), saglam: 98 }));
    assert.equal(r2.durum, 200, JSON.stringify(r2.govde));
    const r3 = await gir(id, govde(a3!.id, { baslangic: once(30), bitis: once(29), saglam: 96 }));
    assert.equal(r3.durum, 200, JSON.stringify(r3.govde));
    const e = await o().sahip.tek<{ durum: string; bas: number; bit: number }>(
      `SELECT durum, extract(epoch FROM now() - baslama)::int / 60 AS bas, extract(epoch FROM now() - bitis)::int / 60 AS bit FROM uretim_emri WHERE id = $1`, [id]);
    assert.deepEqual([e?.durum, Math.round((e?.bas ?? 0) / 60), Math.round((e?.bit ?? 0) / 60)], ['bitti', 30, 9], 'başlama en erken adımın, bitiş en geç adımın anı');
    const sureler = await o().sahip.sorgu<{ sure: number }>(
      'SELECT extract(epoch FROM bitis - baslama)::int AS sure FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id]);
    assert.deepEqual(sureler.map((x) => x.sure), [3600, 3600, 3600], 'her adımın süresi kendi girilen aralığı');
    const kullanim = await o().sahip.sorgu<{ sure: number; acik: boolean }>(
      'SELECT extract(epoch FROM bitis - baslama)::int AS sure, bitis IS NULL AS acik FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 ORDER BY id', [id]);
    assert.deepEqual(kullanim, [{ sure: 3600, acik: false }, { sure: 3600, acik: false }, { sure: 3600, acik: false }], 'makine kullanımı girilen aralıkla kapalı');
  });

  test('4275: saatsiz giriş bugüne yazılır, adımı başlatır, kullanım yazmaz, katılım sıfır süreli; dünün tarihiyle kalan girilince adım biter, başlama öne çekilir', async () => {
    const { id } = await emirAc(100);
    const [a1, a2] = (await ayrinti(id)).isEmirleri;
    const fark: number[] = [];
    const zamanli: string[] = [];
    // Risk 4275-5: stok olayı zaman taşımaz; stok kaydı işlemin anına (bugüne) düşer, geçmiş günün sayımı stokta bugündür.
    const birak = saglamSayimDinle(async (_db, olay) => {
      if (olay.uretimEmriId !== id) return;
      fark.push(Number(olay.fark));
      zamanli.push(...Object.keys(olay).filter((k) => /zaman|^an$|tarih/i.test(k)));
    });
    try {
      const r1 = await gir(id, govde(a1!.id, { baslangic: null, bitis: null, saglam: 40, hurda: 0, hurdaNedeniId: null }));
      assert.equal(r1.durum, 200, JSON.stringify(r1.govde));
      const ara = await ayrinti(id);
      assert.deepEqual([ara.durum, ara.isEmirleri[0]?.durum], ['basladi', 'calisiyor'], 'adım çalışıyor, bitmedi');
      const kul = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1', [a1!.id]);
      assert.equal(kul?.n, 0, 'saatsiz girişte makine kullanımı yok');
      const kat = await o().sahip.sorgu<{ sifir: boolean }>('SELECT cikis = giris AS sifir FROM uretim_emirleri_katilim WHERE is_emri_id = $1', [a1!.id]);
      assert.deepEqual(kat, [{ sifir: true }], 'katılım sıfır süreli, açık değil');
      const yakin = await o().sahip.tek<{ fark: number }>(
        "SELECT abs(extract(epoch FROM now() - zaman))::int AS fark FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [a1!.id]);
      assert.ok((yakin?.fark ?? 99) < 60, 'sayım giriş anına');
      const d1 = await o().sahip.tek<{ b: string | null; s: string | null; k: boolean }>(
        'SELECT baslangic AS b, bitis AS s, kayit_ani IS NOT NULL AS k FROM uretim_emirleri_elle_hareket WHERE is_emri_id = $1', [a1!.id]);
      assert.deepEqual(d1, { b: null, s: null, k: true }, 'defterde saatsiz');

      // saat-serbest: dün sunucu anından türetilir; yalnız gün sonu ve öne çekme sınanır, hangi gün olduğu sonuca girmez
      const dun = tesisGunu(Date.now() - 24 * SAAT_MS);
      const r2 = await gir(id, govde(a1!.id, { baslangic: null, bitis: dun, saglam: 60, hurda: 0, hurdaNedeniId: null }));
      assert.equal(r2.durum, 200, JSON.stringify(r2.govde));
      const son = await ayrinti(id);
      assert.deepEqual(son.isEmirleri.map((a) => a.durum), ['tamam', 'bekliyor', 'bekliyor'], 'toplam giren adede ulaştı, adım bitti');
      assert.equal(son.isEmirleri[0]?.saglamAdet, 100);
      assert.deepEqual(fark, [40, 60], 'stoka 100 girdi');
      assert.deepEqual(zamanli, [], 'stok olayında zaman yok: stok hareketi işlem anına yazılır');
      const gun = await o().sahip.tek<{ g: string; once: boolean; bas: string }>(
        `SELECT to_char(h.bitis_gun, 'YYYY-MM-DD') AS g, h.one_cekilen IS NOT NULL AS once,
                to_char((SELECT baslama FROM uretim_emirleri_is_emri WHERE id = $1) AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI') AS bas
           FROM uretim_emirleri_elle_hareket h WHERE h.is_emri_id = $1 AND h.bitis_gun IS NOT NULL`, [a1!.id]);
      assert.deepEqual(gun, { g: dun, once: true, bas: `${dun} 23:59` }, 'dünün sayımı gün sonuna; adımın başlaması oraya öne çekildi, iz defterde');
      // İkinci adıma giren 100: fazlası reddedilir.
      const asan = await gir(id, govde(a2!.id, { baslangic: null, bitis: null, saglam: 101, hurda: 0, hurdaNedeniId: null }));
      assert.deepEqual([asan.durum, asan.govde.mesaj], [409, elleGirenAsimi(100)]);
    } finally {
      birak();
    }
  });

  test('4275: başlamış adımda ikinci giriş başlatma yazmaz; iki saatli giriş aralıkla kapalı kullanım yazar; adımda açık çalışma varsa giren adede ulaşsa da bitmez', async () => {
    const { id } = await emirAc();
    const [a1] = (await ayrinti(id)).isEmirleri;
    await tx((db) => emirBaslat(db, kim('operator'), id, undefined, undefined, a1!.id));
    const r = await gir(id, govde(a1!.id, { baslangic: once(3), bitis: once(2) }));
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.match(r.govde.uyari ?? '', /açık çalışma/);
    const kayit = await o().sahip.sorgu<{ olay: string }>("SELECT olay FROM uretim_kaydi WHERE is_emri_id = $1 ORDER BY id", [a1!.id]);
    assert.deepEqual(kayit.map((k) => k.olay), ['baslat'], 'yalnız terminalin başlatması; elle başlatma ve bitirme yok');
    const kul = await o().sahip.sorgu<{ sure: number | null; acik: boolean }>(
      'SELECT extract(epoch FROM bitis - baslama)::int AS sure, bitis IS NULL AS acik FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 ORDER BY baslama', [a1!.id]);
    assert.deepEqual(kul, [{ sure: 3600, acik: false }, { sure: null, acik: true }], 'elle aralık kapalı, terminalinki açık');
    const bas = await o().sahip.tek<{ saat: number }>('SELECT round(extract(epoch FROM now() - baslama) / 3600)::int AS saat FROM uretim_emirleri_is_emri WHERE id = $1', [a1!.id]);
    assert.equal(bas?.saat, 3, 'başlama girilen aralığın başına öne çekildi');
    const eb = await o().sahip.tek<{ saat: number }>('SELECT round(extract(epoch FROM now() - baslama) / 3600)::int AS saat FROM uretim_emri WHERE id = $1', [id]);
    assert.equal(eb?.saat, 3, 'emrin başlaması da öne çekildi');
    assert.equal((await ayrinti(id)).isEmirleri[0]?.durum, 'calisiyor');
  });

  test('4275: saatsiz girişten sonra terminal adıma katılır, sayar ve bitirir', async () => {
    const { id } = await emirAc(100);
    const [a1] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id, { baslangic: null, bitis: null, saglam: 40, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    await tx((db) => katil(db, kim('operator'), id, undefined, a1!.id));
    await tx((db) => emirSayim(db, kim('operator'), id, { tur: 'saglam', adet: 10 }, { isEmriId: a1!.id }));
    await tx((db) => emirBitir(db, kim('operator'), id, undefined, undefined, a1!.id));
    const a = (await ayrinti(id)).isEmirleri[0];
    assert.deepEqual([a?.durum, a?.saglamAdet], ['tamam', 50]);
  });

  test('4275: öne çekme yalnız geriye; kapanışı tamam emre giriş 409', async () => {
    const { id } = await emirAc();
    const [a1] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id, { baslangic: once(5), bitis: once(4), saglam: 10, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    assert.equal((await gir(id, govde(a1!.id, { baslangic: once(2), bitis: once(1), saglam: 10, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    const bas = await o().sahip.tek<{ saat: number; once: boolean }>(
      `SELECT round(extract(epoch FROM now() - i.baslama) / 3600)::int AS saat,
              (SELECT one_cekilen IS NOT NULL FROM uretim_emirleri_elle_hareket WHERE is_emri_id = i.id ORDER BY id DESC LIMIT 1) AS once
         FROM uretim_emirleri_is_emri i WHERE i.id = $1`, [a1!.id]);
    assert.deepEqual(bas, { saat: 5, once: false }, 'sonraki giriş başlamayı ileri almaz');
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
       ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [id]);
    const red = await gir(id, govde(a1!.id, { baslangic: null, bitis: null, saglam: 1, hurda: 0, hurdaNedeniId: null }));
    assert.deepEqual([red.durum, red.govde.mesaj], [409, KAPANIS_KILITLI]);
  });

  test('4275: tek saatli giriş kullanım yazmaz; yalnız tarihli başlangıç defterde gün olarak durur', async () => {
    const { id } = await emirAc();
    const [a1, a2] = (await ayrinti(id)).isEmirleri;
    const yalniz = { saglam: 10, hurda: 0, hurdaNedeniId: null };
    assert.equal((await gir(id, govde(a1!.id, { ...yalniz, baslangic: once(5), bitis: null }))).durum, 200);
    assert.equal((await gir(id, govde(a1!.id, { ...yalniz, baslangic: null, bitis: once(4) }))).durum, 200);
    const kul = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1', [a1!.id]);
    assert.equal(kul?.n, 0, 'iki saat birlikte verilmedikçe makine kullanımı yazılmaz');
    // saat-serbest: dün sunucu anından türetilir; yalnız defterin hangi sütuna yazdığı sınanır
    const dun = tesisGunu(Date.now() - 24 * SAAT_MS);
    assert.equal((await gir(id, govde(a2!.id, { ...yalniz, baslangic: dun, bitis: null }))).durum, 200);
    const d = await o().sahip.tek<{ b: string | null; g: string | null; s: string | null; sg: string | null }>(
      `SELECT baslangic AS b, to_char(baslangic_gun, 'YYYY-MM-DD') AS g, bitis AS s, bitis_gun AS sg FROM uretim_emirleri_elle_hareket WHERE is_emri_id = $1`, [a2!.id]);
    assert.deepEqual(d, { b: null, g: dun, s: null, sg: null }, 'tarih saat sütununa değil gün sütununa');
  });

  test('4275: başlamamış adıma iki saatli giriş katılımı aralık süresiyle kapatır', async () => {
    const { id } = await emirAc();
    const [a1] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id, { saglam: 10, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    const kat = await o().sahip.sorgu<{ sure: number }>('SELECT extract(epoch FROM cikis - giris)::int AS sure FROM uretim_emirleri_katilim WHERE is_emri_id = $1', [a1!.id]);
    assert.deepEqual(kat, [{ sure: 3600 }]);
  });

  test('4275: geçmiş girişle biten adımın bitişi adımın son kaydından önce olmaz', async () => {
    const { id } = await emirAc();
    const [a1] = (await ayrinti(id)).isEmirleri;
    await tx((db) => emirBaslat(db, kim('operator'), id, undefined, undefined, a1!.id));
    await tx((db) => emirDuraklat(db, kim('operator'), id, undefined, a1!.id));
    // Anlar sözleşmede milisaniyeyle taşınır; karşılaştırma o çözünürlükte.
    const r = await gir(id, govde(a1!.id, { baslangic: once(6), bitis: once(5) }));
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const b = await o().sahip.tek<{ durum: string; sonra: boolean }>(
      `SELECT i.durum, i.bitis >= (SELECT date_trunc('milliseconds', max(zaman)) FROM uretim_olayi WHERE is_emri_id = i.id AND olay = 'duraklat') AS sonra
         FROM uretim_emirleri_is_emri i WHERE i.id = $1`, [a1!.id]);
    assert.deepEqual(b, { durum: 'tamam', sonra: true }, 'bitiş duraklatmadan önceye yazılmaz');
  });

  test('4276: akış kaynağında saatsiz elle sayım işaretli, saatli değil; çalışan adımın satırları başlama anını taşır, bitmiş adımınki boş', async () => {
    const { id } = await emirAc(100);
    const [a1] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id, { baslangic: null, bitis: null, saglam: 40, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    assert.equal((await gir(id, govde(a1!.id, { baslangic: once(3), bitis: once(2), saglam: 10, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    const satirlar = async () => (await o().vt.tx((db) => uretimAkisiKayitlari(db, { bas: once(48), bit: null, imlec: null, sinir: 5000 })))
      .filter((k) => k.isEmriId === a1!.id && k.tur === 'saglam').sort((x, y) => (x.adet ?? 0) - (y.adet ?? 0));
    const ara = await satirlar();
    const bas = (await o().sahip.tek<{ an: Date }>('SELECT baslama AS an FROM uretim_emirleri_is_emri WHERE id = $1', [a1!.id]))!.an.getTime();
    assert.deepEqual(ara.map((k) => [k.adet, k.saatsiz, k.adimBaslama === null ? null : Date.parse(k.adimBaslama)]), [[10, false, bas], [40, true, bas]]);
    assert.equal((await gir(id, govde(a1!.id, { baslangic: null, bitis: null, saglam: 50, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    assert.deepEqual((await satirlar()).map((k) => k.adimBaslama), [null, null, null], 'adım bitti: başlama ayrıca taşınmaz');
    // Tek saatli girişler saatsiz değildir: sayım anı girilen saattir (her iki koşul ayrı).
    const [b1, b2] = (await ayrinti(id)).isEmirleri.slice(1);
    assert.equal((await gir(id, govde(b1!.id, { baslangic: once(5), bitis: null, saglam: 11, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    assert.equal((await gir(id, govde(b1!.id, { baslangic: null, bitis: once(4), saglam: 12, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    const tek = (await o().vt.tx((db) => uretimAkisiKayitlari(db, { bas: once(48), bit: null, imlec: null, sinir: 5000 }))).filter((k) => k.isEmriId === b1!.id && k.tur === 'saglam');
    assert.deepEqual(tek.map((k) => [k.adet, k.saatsiz]).sort(), [[11, false], [12, false]]);
    assert.ok(b2 !== undefined);
  });

  test('4274: aynı makinede kayıtlı başka çalışmayla kesişen aralık reddedilir, bitişik aralık girer; eşzamanlı iki girişten biri geçer', async () => {
    // Elle engel ayarı Durdur iken bugünkü ret (4275: varsayılan Uyarıyla geç'tir).
    await elleKip('makine-dolu', 'durdur');
    const yer = await makine();
    const x = await emirAc(120, false, yer);
    const y = await emirAc(120, false, yer);
    const z = await emirAc(120, false, yer);
    const [x1] = (await ayrinti(x.id)).isEmirleri;
    const [y1] = (await ayrinti(y.id)).isEmirleri;
    const [z1] = (await ayrinti(z.id)).isEmirleri;
    assert.equal((await gir(x.id, govde(x1!.id, { baslangic: once(10), bitis: once(9) }))).durum, 200);
    const onceY = await ayrinti(y.id);
    const red = await gir(y.id, govde(y1!.id, { baslangic: once(9.5), bitis: once(8.5) }));
    assert.equal(red.durum, 409, JSON.stringify(red.govde));
    const xNo = (await ayrinti(x.id)).emirNo;
    assert.match(red.govde.mesaj ?? '', new RegExp(`başka bir işte çalışıyor: ${xNo}`));
    assert.equal((await ayrinti(y.id)).surum, onceY.surum, 'ret emri değiştirmez');
    assert.equal(elleAralikCakismasi('ORN-CNC', 'ORN-E1', 'x').startsWith('ORN-CNC girilen aralıkta'), true);
    // Bitişik: x 9 saat önce bitti, y tam o anda başlar.
    assert.equal((await gir(y.id, govde(y1!.id, { baslangic: once(9), bitis: once(8) }))).durum, 200);
    // Öteki yön: v x'in başladığı anda biter.
    const v = await emirAc(120, false, yer);
    const [v1] = (await ayrinti(v.id)).isEmirleri;
    // once() her çağrıda şimdiden sayar; bitiş x'in kayıtlı başlamasına bağlanır.
    const xBas = (await o().sahip.tek<{ an: Date }>('SELECT baslama AS an FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1', [x1!.id]))!.an;
    const sol = await gir(v.id, govde(v1!.id, { baslangic: new Date(xBas.getTime() - SAAT_MS).toISOString(), bitis: xBas.toISOString() }));
    assert.equal(sol.durum, 200, JSON.stringify(sol.govde));
    // Açık (terminalde süren) kullanım şimdiye kadar sürer: z o makinede 3 saat önce başladıysa 2 saat önceki aralık kesişir.
    const w = await emirAc(120, false, yer);
    const [w1] = (await ayrinti(w.id)).isEmirleri;
    await tx((db) => emirBaslat(db, kim('operator'), w.id, undefined, once(3), w1!.id));
    const acik = await gir(z.id, govde(z1!.id, { baslangic: once(2.5), bitis: once(2) }));
    assert.equal(acik.durum, 409, JSON.stringify(acik.govde));
    await tx((db) => emirBitir(db, kim('operator'), w.id, 0, undefined, w1!.id));
    // Eşzamanlı: iki ayrı emir aynı makinede aynı aralığa; kilit sırayla denetletir, biri 409 alır.
    const p = await emirAc(120, false, yer);
    const q = await emirAc(120, false, yer);
    const [p1] = (await ayrinti(p.id)).isEmirleri;
    const [q1] = (await ayrinti(q.id)).isEmirleri;
    const ikisi = await Promise.all([
      gir(p.id, govde(p1!.id, { baslangic: once(7), bitis: once(6) })), gir(q.id, govde(q1!.id, { baslangic: once(6.5), bitis: once(5.5) })),
    ]);
    assert.deepEqual(ikisi.map((c) => c.durum).sort(), [200, 409], JSON.stringify(ikisi.map((c) => c.govde)));
  });

  test('4274: terminal kuralı aynen: emrin son olayından eski terminal kaydı reddedilir; kapalı elle kullanımdan sonra terminal bitirir', async () => {
    const { id } = await emirAc();
    const [a1, a2] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id, { baslangic: once(10), bitis: once(9) }))).durum, 200);
    const eski = await tx((db) => emirBaslat(db, kim('operator'), id, undefined, once(20), a2!.id)).then(() => null, (h: Error) => h.message);
    assert.equal(eski, KAYIT_ANI_ESKI, 'çevrimdışı kuyruğun eski kaydı emir düzeyinde reddedilir');
    await tx((db) => emirBaslat(db, kim('operator'), id, undefined, undefined, a2!.id));
    await tx((db) => emirSayim(db, kim('operator'), id, { tur: 'saglam', adet: 50 }, { isEmriId: a2!.id }));
    await tx((db) => emirBitir(db, kim('operator'), id, undefined, undefined, a2!.id));
    const k = await o().sahip.sorgu<{ is: number; acik: boolean }>(
      'SELECT is_emri_id AS "is", bitis IS NULL AS acik FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 ORDER BY id', [id]);
    assert.deepEqual(k, [{ is: a1!.id, acik: false }, { is: a2!.id, acik: false }], 'her adımın tek kullanımı, açık kalan yok');
  });

  test('ilk parça: adım ilk parça isterse sağlam karar bekler; giren adede ulaşsa da adım bitmez, giriş yazılır ve uyarır (4275 Risk 1)', async () => {
    await elleKip('ilk-parca', 'durdur');
    const { id } = await emirAc();
    const a1 = (await ayrinti(id)).isEmirleri[0]!.id;
    elleIlkParcaCozucusu(async (_db, isEmriId) => (isEmriId === a1 ? 'gerekli' : 'gerekmez'));
    try {
      const r = await gir(id, govde(a1));
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.match(r.govde.uyari ?? '', /bitirilemedi.*ilk parça/);
      assert.equal((await ayrinti(id)).isEmirleri[0]?.durum, 'calisiyor', 'bitiş kapısı tutmadı, adım açık');
      const kb = await o().sahip.tek<{ n: number }>("SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'karar_bekliyor'", [a1]);
      assert.equal(kb?.n, 100, 'sağlam karar bekler');
      assert.equal(await defterSayisi(id), 1);
    } finally {
      elleIlkParcaCozucusu(async () => 'gerekmez');
    }
  });

  test('seçenekler: giriş yetkisiyle açık emir ve yalnız girilebilir adımları, etkin kişiler ve hurda nedenleri; yetkisize 403', async () => {
    // 4270: başka iş merkezine kısıtlı ikinci operatör; adımın Üreten listesine girmez.
    await kisiEkle('operator2', 'operator');
    const kisitMerkez = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('GGM-URETEN', 'Deneme üreten merkezi') RETURNING id"))!.id;
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kim('operator2').id, kisitMerkez]);
    const { id } = await emirAc(102, true);
    // Deneme istasyonları herkese yetkinlik verir; yetkinlik de kapsamı genişlettiği için kısıtlı operatörden alınır.
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kim('operator2').id]);
    const adimlar = (await ayrinti(id)).isEmirleri;
    const a1 = adimlar.find((a) => a.opNo === 10);
    const a3 = adimlar.find((a) => a.opNo === 30);
    assert.equal((await gir(id, govde(a1!.id))).durum, 200);
    const red = await istek('operator', 'GET', '/adimli-emirler/elle-hareket/secenekler');
    assert.equal(red.durum, 403);
    const c = await istek<{
      emirler: { id: number; adimlar: { id: number; tur: string; makineId: number | null; makineler: { id: number; kod: string; ad: string }[]; operatorIdleri: number[] }[] }[];
      operatorler: { id: number }[]; hurdaNedenleri: { id: number }[];
    }>(
      'planlama', 'GET', '/adimli-emirler/elle-hareket/secenekler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const e = c.govde.emirler.find((x) => x.id === id);
    // 4394 D3: bitmemiş fason adımı türüyle listelenir (satırda sayılmaz); biten adım listelenmez.
    const a2 = adimlar.find((a) => a.opNo === 20);
    assert.deepEqual(e?.adimlar.map((a) => [a.id, a.tur]), [[a2!.id, 'fason'], [a3!.id, 'uretim']], 'biten adım listelenmez; fason adım türüyle');
    const op30 = e?.adimlar.find((a) => a.id === a3!.id);
    assert.ok(op30?.makineId !== null && op30?.makineler.some((m) => m.id === op30.makineId), 'atanmış makine istasyonun makineleri arasında');
    // 4278: aynı adlı makineler ekranda kodla ayrılır; seçenek makinenin kendi kodunu taşır.
    const atanan = (await o().sahip.tek<{ kod: string; ad: string }>('SELECT kod, ad FROM makine WHERE id = $1', [op30!.makineId]))!;
    assert.deepEqual(op30?.makineler.find((m) => m.id === op30.makineId), { id: op30!.makineId, kod: atanan.kod, ad: atanan.ad });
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

  test('4394: seçenekler emir adedini, sipariş satırını (yalnız sipariş okuyana) ve adımın giren/gireni taşır; düzeltme kalanı artırır; ters sıra iletisi; giren elle sınırıyla aynı', async () => {
    type Secenek = { emirler: { id: number; adet: number; siparis: { no: string; satirNo: number; adet: string } | null; adimlar: { id: number; opNo: number; giren: number; girilen: number }[] }[] };
    const secenek = async (id: number, ad = 'planlama') => {
      const c = await istek<Secenek>(ad, 'GET', '/adimli-emirler/elle-hareket/secenekler');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.emirler.find((e) => e.id === id);
    };
    const adimAdet = (e: Secenek['emirler'][number] | undefined, opNo: number) => {
      const a = e?.adimlar.find((x) => x.opNo === opNo);
      return a === undefined ? undefined : { giren: a.giren, girilen: a.girilen };
    };
    const { id } = await emirAc(50);
    const siparisId = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('SP-ORN-4394', 'onayli', $1, current_date, current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
    const satirId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 2, $2, 120, 5) RETURNING id', [siparisId, urunNo]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [id, satirId]);

    const e = await secenek(id);
    assert.equal(e?.adet, 50);
    assert.deepEqual(e?.siparis === null || e?.siparis === undefined ? e?.siparis : { ...e.siparis, adet: Number(e.siparis.adet) }, { no: 'SP-ORN-4394', satirNo: 2, adet: 120 });
    assert.deepEqual([adimAdet(e, 10), adimAdet(e, 20)], [{ giren: 50, girilen: 0 }, { giren: 0, girilen: 0 }], 'ilk adıma emir adedi girer; önceki adım sayılmadan sonrakine 0');
    // Risk k1: üretim ekleyebilen ama siparişi okuyamayan (üretim müdürü) sipariş satırını görmez, emir adedini görür.
    const mudur = await secenek(id, 'uretimmuduru');
    assert.deepEqual([mudur?.adet, mudur?.siparis], [50, null]);
    const siparissiz = await emirAc(7);
    assert.deepEqual([(await secenek(siparissiz.id))?.siparis, (await secenek(siparissiz.id))?.adet], [null, 7]);

    const adimlar = (await ayrinti(id)).isEmirleri;
    const [a1, a2, a3] = [10, 20, 30].map((n) => adimlar.find((a) => a.opNo === n)!.id);
    // Madde 3: önceki adım parça vermeden giriş sıra iletisiyle reddedilir (aşım iletisi değil).
    const ters = await gir(id, govde(a3!, { saglam: 1, hurda: 0, hurdaNedeniId: null }));
    assert.deepEqual([ters.durum, ters.govde.mesaj], [409, elleTersSira(20)]);

    assert.equal((await gir(id, govde(a1!, { saglam: 30, hurda: 2 }))).durum, 200);
    assert.deepEqual([adimAdet(await secenek(id), 10), adimAdet(await secenek(id), 20)], [{ giren: 50, girilen: 32 }, { giren: 30, girilen: 0 }]);
    // Test 1: düzeltme (-5) kalanı geri artırır, sonraki adımın gireni düşer.
    const saglam = (await sayimlar(a1!)).find((x) => x.tur === 'saglam')!;
    assert.equal((await duzelt(id, { sayimId: saglam.id, adet: 25, hurdaNedeniId: null, neden: 'ORN- sayım hatası' })).durum, 200);
    const sonra = await secenek(id);
    assert.deepEqual([adimAdet(sonra, 10), adimAdet(sonra, 20)], [{ giren: 50, girilen: 27 }, { giren: 25, girilen: 0 }]);
    // Risk k3: seçenekteki kalan elle girişin sınırıdır: kalan + 1 aşım, kalan girer.
    const kalan = adimAdet(sonra, 20)!.giren - adimAdet(sonra, 20)!.girilen;
    const asan = await gir(id, govde(a2!, { saglam: kalan + 1, hurda: 0, hurdaNedeniId: null }));
    assert.deepEqual([asan.durum, asan.govde.mesaj], [409, elleGirenAsimi(kalan)]);
    assert.equal((await gir(id, govde(a2!, { saglam: kalan, hurda: 0, hurdaNedeniId: null }))).durum, 200);
  });

  test('4394 D3: fason adımı sayaçlarıyla, dış kontrol adımı türüyle listelenir; gidiş sayacı artırır; elle giriş ikisinde de 409 kalır', async () => {
    const gkk = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"))!.id;
    const yerler = [await makine(), await makine()];
    const dis: IsEmriGirdisi = { ...adim(3, null), ad: 'Dış kontrol 30', operasyonTipiId: gkk, ayarSuresiDk: null, birimSureDk: null, terminGun: 1, kontrolDisi: true };
    const r = await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urunNo, adet: 102, teslim: null, kaynakRotaRevizyonId: rev, projeId: null, emirTuru: 'stok',
      isEmirleri: [adim(1, { tur: 'makine', id: yerler[0]!.makine }), adim(2, { tur: 'fason', id: firma }), dis, adim(4, { tur: 'makine', id: yerler[1]!.makine })],
    }));
    const id = r.uretimEmriId;
    const [a1, a2, a3, a4] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id))).durum, 200);
    type Secenek = { emirler: { id: number; adimlar: { id: number; tur: string; giren: number; fason: { gonderilebilir: number; gonderilen: number; donen: number } | null }[] }[] };
    const oku = async () => (await istek<Secenek>('planlama', 'GET', '/adimli-emirler/elle-hareket/secenekler')).govde.emirler.find((x) => x.id === id)!.adimlar;
    const once = await oku();
    assert.deepEqual(once.map((a) => [a.id, a.tur]), [[a2!.id, 'fason'], [a3!.id, 'dis-kontrol'], [a4!.id, 'uretim']]);
    assert.deepEqual(once.find((a) => a.id === a2!.id)?.fason, { gonderilebilir: 100, gonderilen: 0, donen: 0 }, 'gönderilebilir önceki adımın sağlamı');
    assert.equal(once.find((a) => a.id === a3!.id)?.fason, null, 'dış kontrolde fason sayacı yok');
    const gidis = await istek('yonetici', 'POST', `/adimli-emirler/${id}/is-emirleri/${a2!.id}/fason-gidis`, { adet: 40 });
    assert.equal(gidis.durum, 200, JSON.stringify(gidis.govde));
    assert.deepEqual((await oku()).find((a) => a.id === a2!.id)?.fason, { gonderilebilir: 100, gonderilen: 40, donen: 0 });
    // Test 2 (1): dönüş M sağlam + hurda yazılınca sayaçta dönen M (hurda sayılmaz).
    await tx((db) => fasonDonusuKaydet(db, yoneticiId, id, a2!.id, 30, 2));
    assert.deepEqual((await oku()).find((a) => a.id === a2!.id)?.fason, { gonderilebilir: 100, gonderilen: 40, donen: 30 });
    // Kural değişmez: elle giriş komutu fason ve dış kontrol adımında reddedilir, emir değişmez.
    const defter = await defterSayisi(id);
    assert.deepEqual([(await gir(id, govde(a2!.id))).durum, (await gir(id, govde(a2!.id))).govde.mesaj], [409, ELLE_FASON]);
    assert.equal((await gir(id, govde(a3!.id))).durum, 409);
    assert.equal(await defterSayisi(id), defter);
  });

  // 4657 (kart madde 5, Test T7 elle yolu): fasona giden adımın öncül sağlamı Düzelt ile gidenin altına inmez; eşitliğe iner.
  test('4657 düzelt: 40 fasona gittikten sonra öncül sağlamı 39 olamaz, 40 olur', async () => {
    const { id } = await emirAc(102, true);
    const [a1, a2] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id))).durum, 200);
    assert.equal((await istek('yonetici', 'POST', `/adimli-emirler/${id}/is-emirleri/${a2!.id}/fason-gidis`, { adet: 40 })).durum, 200);
    const saglam = (await sayimlar(a1!.id)).find((x) => x.tur === 'saglam')!;
    const red = await duzelt(id, { sayimId: saglam.id, adet: 39, hurdaNedeniId: null, neden: 'ORN- sayım hatası' });
    assert.deepEqual([red.durum, red.govde.mesaj], [409, 'OP 20 fasonuna 40 parça gitti; önceki adımın sağlamı 40 adedin altına inemez.']);
    assert.equal(await saglamAdedi(id, a1!.id), 100, 'reddedilen düzeltme hiçbir şey yazmaz');
    assert.equal((await duzelt(id, { sayimId: saglam.id, adet: 40, hurdaNedeniId: null, neden: 'ORN- sayım hatası' })).durum, 200);
    assert.equal(await saglamAdedi(id, a1!.id), 40);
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
    assert.equal((await gir(id, govde(a2, { baslangic: once(8), bitis: once(7), saglam: 100, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    const adimlar = (await ayrinti(id)).isEmirleri;
    const sonAdim = adimlar.at(-1)!.id;
    for (const [i, a] of adimlar.entries()) {
      if (a.id === adimlar[0]!.id || a.id === a2) continue;
      assert.equal((await gir(id, govde(a.id, { baslangic: once(7 - i), bitis: once(6 - i), saglam: 100, hurda: 0, hurdaNedeniId: null }))).durum, 200);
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
  // 4401 D1: Nötrle = elle düzeltme adet 0 + notr işareti; satır silinmez, akışta "Geri alındı" (notrNedeni) olur.
  const notrle = (id: number, sayimId: number, ek: Record<string, unknown> = {}, ad = 'planlama', kimlik: string = randomUUID()) =>
    app.inject({
      method: 'POST', url: `/api/adimli-emirler/${String(id)}/elle-duzeltme`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik },
      payload: { sayimId, adet: 0, hurdaNedeniId: null, neden: 'ORN- yanlış emre girilmiş', notr: true, ...ek },
    }).then((c) => ({ durum: c.statusCode, govde: (c.body ? c.json() : undefined) as { hareketId?: number; mesaj?: string; alan?: string } }));
  const akisNotru = async (sayimId: number): Promise<string | null | undefined> =>
    (await o().vt.tx((db) => uretimAkisiKayitlari(db, { bas: once(48), bit: null, imlec: null, sinir: 5000 }))).find((k) => k.id === `s${String(sayimId)}`)?.notrNedeni;
  const duzeltmeSatirlari = async (id: number) => o().sahip.sorgu<{ sayim: number; saglam: number; hurda: number; neden: string }>(
    `SELECT duzeltilen_sayim_id AS sayim, saglam_adet AS saglam, hurda_adet AS hurda, neden FROM uretim_emirleri_elle_hareket
      WHERE uretim_emri_id = $1 AND tur = 'duzeltme' ORDER BY id`, [id]);

  test('5854 düzelt reddi: bitmiş operasyonun kapanış adedini eksiye indiren düzeltme nedeniyle reddedilir, hiçbir şey yazılmaz', async () => {
    const { id, a1, saglam } = await elleAdimi();
    // Sağlamın bir bölümü terminalde geri sayılmış: asıl satır 100 dururken operasyonun toplamı ve kapanış adedi 4.
    await kopya(saglam.id, -96, true, 'terminal');
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = saglam_adet - 96 WHERE id = $1', [a1]);
    const once = await sayimlar(a1);
    const r = await duzelt(id, { sayimId: saglam.id, adet: 0, hurdaNedeniId: null, neden: 'ORN-' });
    assert.deepEqual([r.durum, r.govde.mesaj], [409, DUZELT_EKSI]);
    assert.deepEqual([await saglamAdedi(id, a1), await sayimlar(a1)], [4, once]);
    assert.equal((await duzelt(id, { sayimId: saglam.id, adet: 96, hurdaNedeniId: null, neden: 'ORN-' })).durum, 200, 'toplam kadar azaltılır');
    assert.equal(await saglamAdedi(id, a1), 0);
  });

  test('4401 D1 nötrle sağlam: adımdan ve stok olayından -n, defterde adet 0 nedenli satır, akışta notr; aynı istek kimliği ikinci kez yazmaz', async () => {
    const { id, a1, saglam } = await elleAdimi();
    assert.equal(await akisNotru(saglam.id), null, 'nötrden önce akış satırı notr değil');
    const olaylar: string[] = [];
    const birak = saglamSayimDinle(async (_db, olay) => { if (olay.uretimEmriId === id) olaylar.push(olay.fark); });
    const kimlik = randomUUID();
    const r = await notrle(id, saglam.id, {}, 'planlama', kimlik);
    const ikinci = await notrle(id, saglam.id, {}, 'planlama', kimlik);
    birak();
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([ikinci.durum, ikinci.govde.hareketId], [200, r.govde.hareketId], 'çift tık: ikinci istek aynı cevabı alır');
    assert.deepEqual(olaylar, ['-100'], 'stok olayı bir kez, etkin adet kadar ters');
    assert.equal(await saglamAdedi(id, a1), 0);
    assert.deepEqual(await duzeltmeSatirlari(id), [{ sayim: saglam.id, saglam: 0, hurda: 0, neden: 'ORN- yanlış emre girilmiş' }], 'defterde tek nötr satırı');
    assert.deepEqual((await sayimlar(a1)).filter((x) => x.duzeltme).map((x) => [x.tur, x.adet]), [['saglam', -100]]);
    assert.equal(await akisNotru(saglam.id), 'ORN- yanlış emre girilmiş', 'asıl satır nötr nedeniyle');
    const fark = (await sayimlar(a1)).find((x) => x.duzeltme)!;
    assert.equal(await akisNotru(fark.id), null, 'düzeltme satırı notr işareti taşımaz');
    // Nötr birleşmesi kimliği "tek harf + sayı" diye çözer (sorgular/uretim-akisi/sorgular.ts): her kol bu biçimde kalmalı.
    const kimlikler = (await o().vt.tx((db) => uretimAkisiKayitlari(db, { bas: once(48), bit: null, imlec: null, sinir: 5000 }))).map((k) => k.id);
    assert.ok(kimlikler.length > 0);
    assert.deepEqual(kimlikler.filter((k) => !/^[a-z]\d+$/.test(k)), [], 'akış kaynak kimlikleri tek harf ve sayı');
  });

  test('4401 D1 nötrle hurda: hurda sayacı ve fire olayı -n, etkin nedenle; akışta notr', async () => {
    const { id, a1, hurda } = await elleAdimi();
    const fireler: [string, number][] = [];
    const birak = hurdaSayimDinle(async (_db, olay) => { if (olay.uretimEmriId === id) fireler.push([olay.fark, olay.hurdaNedeniId]); });
    const r = await notrle(id, hurda.id);
    birak();
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(fireler, [['-2', nedenId]]);
    assert.equal((await sayimlar(a1)).filter((x) => x.tur === 'hurda').reduce((t, x) => t + x.adet, 0), 0, 'adımın hurda toplamı 0');
    assert.equal(await akisNotru(hurda.id), 'ORN- yanlış emre girilmiş');
  });

  test('4401 D1 nötr reddi: sonraki adım işlemiş, nötrün nötrü, nötrde adet 0 dışı, terminal -1 satırı; hiçbiri sayacı değiştirmez', async () => {
    const { id, a1, a2, saglam } = await elleAdimi();
    assert.equal((await gir(id, govde(a2, { baslangic: once(8), bitis: once(7), saglam: 98, hurda: 2 }))).durum, 200);
    const sonraki = await notrle(id, saglam.id);
    assert.deepEqual([sonraki.durum, sonraki.govde.mesaj], [409, DUZELT_SONRAKI]);
    assert.equal(await saglamAdedi(id, a1), 100);
    const iki = await elleAdimi(5);
    assert.equal((await notrle(iki.id, iki.saglam.id)).durum, 200);
    const tekrar = await notrle(iki.id, iki.saglam.id, { neden: 'ORN- ikinci kez' });
    assert.deepEqual([tekrar.durum, tekrar.govde.mesaj], [409, DUZELT_NOTR_ZATEN]);
    const adetli = await notrle(iki.id, iki.hurda.id, { adet: 1 });
    assert.deepEqual([adetli.durum, adetli.govde.alan], [400, 'adet'], 'nötrde adet yalnız 0');
    const eksiBir = await kopya(iki.saglam.id, -1, true, 'terminal');
    const terminal = await notrle(iki.id, eksiBir, {}, 'uretimmuduru');
    assert.deepEqual([terminal.durum, terminal.govde.mesaj], [409, DUZELT_DUZELTME], 'terminal -1 sayım düzeltmesidir, nötrlenmez');
    const bilgi = await istek<{ engel: string | null }>('uretimmuduru', 'GET', `/adimli-emirler/elle-duzeltme/${String(eksiBir)}`);
    assert.deepEqual([bilgi.durum, bilgi.govde.engel], [200, DUZELT_DUZELTME], 'bilgi de -1 satırının engelini söyler');
    assert.equal((await duzeltmeSatirlari(id)).length, 0);
    assert.equal((await duzeltmeSatirlari(iki.id)).length, 1, 'yalnız ilk nötr yazıldı');
  });

  test('4401 D1 nötr: yetkisiz 403, boş neden 400, kapanış onaylıysa 409 ve bilgi kapanış kilidini söyler; hiçbiri yazmaz', async () => {
    const { id, a1, saglam } = await elleAdimi();
    const yetkisiz = await notrle(id, saglam.id, {}, 'operator');
    assert.equal(yetkisiz.durum, 403);
    const bos = await notrle(id, saglam.id, { neden: '   ' });
    assert.deepEqual([bos.durum, bos.govde.alan], [400, 'neden']);
    const once_ = await istek<{ engel: string | null; kapanisKilitli: boolean }>('planlama', 'GET', `/adimli-emirler/elle-duzeltme/${String(saglam.id)}`);
    assert.deepEqual([once_.govde.engel, once_.govde.kapanisKilitli], [null, false]);
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
       ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [id]);
    const kapali = await notrle(id, saglam.id);
    assert.deepEqual([kapali.durum, kapali.govde.mesaj], [409, KAPANIS_KILITLI]);
    const bilgi = await istek<{ engel: string | null; kapanisKilitli: boolean }>('planlama', 'GET', `/adimli-emirler/elle-duzeltme/${String(saglam.id)}`);
    assert.deepEqual([bilgi.durum, bilgi.govde.engel, bilgi.govde.kapanisKilitli], [200, KAPANIS_KILITLI, true]);
    assert.equal(await saglamAdedi(id, a1), 100);
    assert.equal((await duzeltmeSatirlari(id)).length, 0);
  });

  // 4401 D2: Kaydı düzelt = doğru elle giriş + eski sayımın nötrü, tek işlemde; denetim iki yazmanın net sonucuyla.
  const yenidenYaz = (id: number, sayimId: number, yeni: Record<string, unknown>, ad = 'planlama', kimlik: string = randomUUID()) =>
    app.inject({
      method: 'POST', url: `/api/adimli-emirler/${String(id)}/elle-yeniden-yaz`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik },
      payload: { sayimId, neden: 'ORN- yanlış kişi', yeni },
    }).then((c) => ({ durum: c.statusCode, govde: (c.body ? c.json() : undefined) as { hareketId?: number; uyari?: string | null; mesaj?: string; alan?: string } }));
  const dogru = (uretimEmriId: number, isEmriId: number, ek: Record<string, unknown> = {}) =>
    ({ ...govde(isEmriId, { saglam: 50, hurda: 0, hurdaNedeniId: null, operatorId: kim('uretimmuduru').id, ...ek }), uretimEmriId });
  const kullanimlar = (emirId: number) => o().sahip.sorgu<{ kisi: number; sureli: boolean }>(
    'SELECT kisi_id AS kisi, bitis > baslama AS sureli FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 ORDER BY id', [emirId]);
  // Adım bitmeden sağlam sütunu boştur: sağlam, adımın sağlam sayımlarının toplamıdır.
  const saglamToplami = async (_id: number, isEmriId: number): Promise<number> =>
    (await sayimlar(isEmriId)).filter((x) => x.tur === 'saglam').reduce((t, x) => t + x.adet, 0);
  const sayi = async (sql: string, p: unknown[] = []) => (await o().sahip.tek<{ n: number }>(sql, p))!.n;
  // Hurdasız tek satırlı giriş: girişin tek sayımı nötrlenince giriş bütünüyle düşer.
  const tekSatirliGiris = async (adet = 50) => {
    const { id } = await emirAc();
    const [a1, a2] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id, { saglam: adet, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    return { id, a1: a1!.id, a2: a2!.id, saglam: (await sayimlar(a1!.id)).find((x) => x.tur === 'saglam')! };
  };

  // 4657 (Test isteği): kaydı yeniden yazmak da öncül sağlamı fasona gidenin altına indiremez; eşit adet geçer.
  test('4657 yeniden yaz: 40 fasona gittikten sonra öncül kaydı 39 sağlamla yeniden yazılamaz, 40 ile yazılır', async () => {
    const { id } = await emirAc(102, true);
    const [a1, a2] = (await ayrinti(id)).isEmirleri;
    assert.equal((await gir(id, govde(a1!.id, { saglam: 100, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    assert.equal((await istek('yonetici', 'POST', `/adimli-emirler/${id}/is-emirleri/${a2!.id}/fason-gidis`, { adet: 40 })).durum, 200);
    const saglam = (await sayimlar(a1!.id)).find((x) => x.tur === 'saglam')!;
    const red = await yenidenYaz(id, saglam.id, dogru(id, a1!.id, { saglam: 39 }));
    assert.deepEqual([red.durum, red.govde.mesaj], [409, 'OP 20 fasonuna 40 parça gitti; önceki adımın sağlamı 40 adedin altına inemez.']);
    assert.equal(await saglamToplami(id, a1!.id), 100, 'reddedilen yeniden yazma hiçbir şey yazmaz');
    const r = await yenidenYaz(id, saglam.id, dogru(id, a1!.id, { saglam: 40 }));
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(await saglamToplami(id, a1!.id), 40);
  });

  test('4401 D2 kişi düzeltmesi aynı adımda: önce doğru giriş (+n) sonra nötr (-n); sayaç aynı, defterde iki satır; hurda kalınca süre ikinci kez yazılmaz', async () => {
    const { id, a1, saglam, hurda } = await elleAdimi(50);
    const um = kim('uretimmuduru').id;
    const farklar: string[] = [];
    const birak = saglamSayimDinle(async (_db, olay) => { if (olay.uretimEmriId === id) farklar.push(olay.fark); });
    const r = await yenidenYaz(id, saglam.id, dogru(id, a1));
    birak();
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(farklar, ['50', '-50'], 'stokta önce +n sonra -n (Risk k3)');
    assert.equal(await saglamToplami(id, a1), 50);
    assert.deepEqual((await sayimlar(a1)).filter((x) => x.tur === 'saglam').map((x) => [x.adet, x.duzeltme, x.kisi]),
      [[50, false, kim('operator').id], [50, false, um], [-50, true, kim('operator').id]]);
    const defter = await o().sahip.sorgu<{ tur: string; op: number; saglam: number; sayim: number | null }>(
      'SELECT tur, operator_id AS op, saglam_adet AS saglam, duzeltilen_sayim_id AS sayim FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = $1 ORDER BY id', [id]);
    assert.deepEqual(defter.slice(1), [{ tur: 'uretim', op: um, saglam: 50, sayim: null }, { tur: 'duzeltme', op: kim('operator').id, saglam: 0, sayim: saglam.id }]);
    assert.equal(await akisNotru(saglam.id), 'ORN- yanlış kişi');
    assert.deepEqual((await kullanimlar(id)).filter((k) => k.sureli).map((k) => k.kisi), [kim('operator').id], 'hurda etkin: eski kullanım kalır, yenisi yazılmaz');
    // Hurda satırı da düzeltilince giriş bütünüyle nötr: eski kullanım sıfır süre, yeni kişinin kullanımı yazılır.
    const r2 = await yenidenYaz(id, hurda.id, dogru(id, a1, { saglam: 0, hurda: 2, hurdaNedeniId: nedenId }));
    assert.equal(r2.durum, 200, JSON.stringify(r2.govde));
    assert.deepEqual((await kullanimlar(id)).filter((k) => k.sureli).map((k) => k.kisi), [um], 'süre bir kez, doğru kişiyle');
    assert.equal(await akisNotru(hurda.id), 'ORN- yanlış kişi');
  });

  test('4401 D2 parça istasyondan taşınmışken (Risk k3): kişi düzeltmesi bakiyeyi eksiye indirmez, nötr tek başına indirirdi', async () => {
    const { id, a1, saglam } = await tekSatirliGiris();
    // İstasyonda parça kalmadı (taşındı): bakiye 0'dan izlenir; eksiye inen fark stok kuralı gibi reddedilir.
    let bakiye = 0;
    const birak = saglamSayimDinle(async (_db, olay) => {
      if (olay.uretimEmriId !== id) return;
      if (bakiye + Number(olay.fark) < 0) throw dogrulama('ORN- istasyonda parça yok', 'saglamAdet');
      bakiye += Number(olay.fark);
    });
    try {
      const notr = await notrle(id, saglam.id);
      assert.deepEqual([notr.durum, notr.govde.mesaj], [400, 'ORN- istasyonda parça yok'], 'nötr tek başına eksiye indirir');
      const r = await yenidenYaz(id, saglam.id, dogru(id, a1));
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
    } finally {
      birak();
    }
    assert.equal(bakiye, 0, 'önce +n sonra -n: bakiye hiç eksiye inmedi');
    assert.equal(await saglamToplami(id, a1), 50);
  });

  test('4401 D2 makine değişikliği girişin öteki satırı etkinken (Risk D2 k1): süre eski makinede kalır, yeni makineye yazılmaz, uyarı; öteki satır da taşınınca eski sıfır, yenide tek kullanım', async () => {
    const { id, istasyonlar, makineler } = await emirAc();
    const a1 = (await ayrinti(id)).isEmirleri[0]!.id;
    assert.equal((await gir(id, govde(a1, { saglam: 50 }))).durum, 200);
    const satirlar = await sayimlar(a1);
    const saglam = satirlar.find((x) => x.tur === 'saglam')!;
    const hurda = satirlar.find((x) => x.tur === 'hurda')!;
    const ikinci = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`GGMK-Y-${String(id)}`, 'Tezgah Y', istasyonlar[0]]))!.id;
    const sureli = () => o().sahip.sorgu<{ makine: number | null }>(
      'SELECT makine_id AS makine FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis > baslama ORDER BY id', [id]).then((r) => r.map((x) => x.makine));
    assert.deepEqual(await sureli(), [makineler[0]]);
    const r = await yenidenYaz(id, saglam.id, dogru(id, a1, { makineId: ikinci }));
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(r.govde.uyari, YENIDEN_YAZ_SURE_ESKIDE);
    assert.deepEqual(await sureli(), [makineler[0]], 'süre eski makinede, yeni makinede kullanım yok (iki makinede sayılmaz)');
    const r2 = await yenidenYaz(id, hurda.id, dogru(id, a1, { saglam: 0, hurda: 2, hurdaNedeniId: nedenId, makineId: ikinci }));
    assert.equal(r2.durum, 200, JSON.stringify(r2.govde));
    assert.equal(r2.govde.uyari ?? null, null);
    assert.deepEqual(await sureli(), [ikinci], 'giriş bütünüyle taşındı: eski sıfır, yeni makinede tek kullanım, engel yok');
  });

  test('4401 D2 başlamamış adıma taşıma eski kullanım dururken (Risk D2 tur 2 bilgisi): başlatma da kullanım açmaz, uyarı', async () => {
    const { id, saglam } = await elleAdimi(50);
    const baska = await emirAc();
    const b1 = (await ayrinti(baska.id)).isEmirleri[0]!;
    assert.equal(b1.durum, 'bekliyor');
    const r = await yenidenYaz(id, saglam.id, dogru(baska.id, b1.id, { operatorId: kim('operator').id }));
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.ok(r.govde.uyari?.endsWith(YENIDEN_YAZ_SURE_ESKIDE), r.govde.uyari ?? 'uyarı yok');
    assert.notEqual((await ayrinti(baska.id)).isEmirleri[0]!.durum, 'bekliyor', 'doğru emrin adımı başladı');
    assert.equal(await sayi('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis > baslama', [baska.id]), 0, 'yeni yerde kullanım yok');
    assert.equal(await sayi('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis > baslama', [id]), 1, 'süre eski kayıtta');
  });

  test('4401 D2 yanlış adım: aynı emirde başka adıma taşınır (eski adımda 0, doğru adımda n); önceki adım işlememişse reddedilir, hiçbiri yazılmaz', async () => {
    const { id, a1, a2 } = await tekSatirliGiris();
    assert.equal((await gir(id, govde(a1, { baslangic: once(8), bitis: once(7), saglam: 20, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    const yanlis = (await sayimlar(a1)).filter((x) => x.tur === 'saglam' && x.adet === 20)[0]!;
    const r = await yenidenYaz(id, yanlis.id, dogru(id, a2, { saglam: 20, baslangic: once(6), bitis: once(5) }));
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([await saglamToplami(id, a1), await saglamToplami(id, a2)], [50, 20]);
    // Ters sıra: tek girişli emirde parça doğru adıma taşınırsa önceki adım 0 kalır; ikinci yazma reddedilir, ilki de kalmaz.
    const iki = await tekSatirliGiris();
    const say = async () => [
      await sayi('SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1', [iki.id]),
      await sayi('SELECT count(*)::int AS n FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = $1', [iki.id]),
      await sayi('SELECT count(*)::int AS n FROM stok_hareketi'),
      await sayi('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1', [iki.id]),
    ];
    const once_ = await say();
    const ters = await yenidenYaz(iki.id, iki.saglam.id, dogru(iki.id, iki.a2, { baslangic: once(6), bitis: once(5) }));
    assert.deepEqual([ters.durum, ters.govde.mesaj], [409, DUZELT_SONRAKI]);
    assert.deepEqual(await say(), once_, 'sayım, defter, stok hareketi ve kullanım değişmedi');
    assert.deepEqual([await saglamToplami(iki.id, iki.a1), await saglamToplami(iki.id, iki.a2)], [50, 0]);
  });

  test('4401 D2 saat düzeltmesi eski aralığına takılmaz (Risk k2); nötrlenen girişin aralığına sonra yeni giriş de girer', async () => {
    const { id, a1, saglam } = await tekSatirliGiris();
    const r = await yenidenYaz(id, saglam.id, dogru(id, a1, { operatorId: kim('operator').id, baslangic: once(9.5), bitis: once(8.5) }));
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual((await kullanimlar(id)).map((k) => k.sureli), [false, true], 'eski kullanım sıfır süreye çekildi, yenisi yazıldı');
    assert.equal(await saglamToplami(id, a1), 50);
  });

  test('4401 D2 net sonuç (Risk k1): sonraki adım işlemişken aynı adımda kişi düzeltmesi geçer, sayaçlar değişmez; yanlış emre taşıma sonraki adımı aşarsa hiçbiri yazılmaz', async () => {
    const { id, a1, a2, saglam } = await elleAdimi(50);
    assert.equal((await gir(id, govde(a2, { baslangic: once(8), bitis: once(7), saglam: 50, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    const r = await yenidenYaz(id, saglam.id, dogru(id, a1));
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([await saglamToplami(id, a1), await saglamToplami(id, a2)], [50, 50]);
    // Atomiklik: başka emre taşınınca eski adım 0'a iner, sonraki adım 50 işlemiş: ikinci yazma reddedilir, ilki de kalmaz.
    const yeni = (await sayimlar(a1)).filter((x) => x.tur === 'saglam' && !x.duzeltme && x.kisi === kim('uretimmuduru').id)[0]!;
    const baska = await emirAc();
    const b1 = (await ayrinti(baska.id)).isEmirleri[0]!.id;
    const once_ = {
      sayim: await sayi('SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = ANY($1::int[])', [[id, baska.id]]),
      defter: await sayi('SELECT count(*)::int AS n FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = ANY($1::int[])', [[id, baska.id]]),
      stok: await sayi('SELECT count(*)::int AS n FROM stok_hareketi'),
      kullanim: await sayi('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE emir_id = ANY($1::int[])', [[id, baska.id]]),
    };
    const red = await yenidenYaz(id, yeni.id, dogru(baska.id, b1));
    assert.deepEqual([red.durum, red.govde.mesaj], [409, DUZELT_SONRAKI]);
    assert.deepEqual({
      sayim: await sayi('SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = ANY($1::int[])', [[id, baska.id]]),
      defter: await sayi('SELECT count(*)::int AS n FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = ANY($1::int[])', [[id, baska.id]]),
      stok: await sayi('SELECT count(*)::int AS n FROM stok_hareketi'),
      kullanim: await sayi('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE emir_id = ANY($1::int[])', [[id, baska.id]]),
    }, once_, 'sayım, defter, stok hareketi ve kullanım izi kalmaz');
    assert.equal((await ayrinti(baska.id)).isEmirleri[0]!.durum, 'bekliyor', 'öteki emrin adımı başlamadı');
  });

  test('4401 D2 yanlış emir: eski emirde 0, doğru emirde n; çift tık tek yazma', async () => {
    const { id, a1, saglam } = await tekSatirliGiris();
    const baska = await emirAc();
    const b1 = (await ayrinti(baska.id)).isEmirleri[0]!.id;
    const kimlik = randomUUID();
    const yeni = dogru(baska.id, b1);
    const r = await yenidenYaz(id, saglam.id, yeni, 'planlama', kimlik);
    const ikinci = await yenidenYaz(id, saglam.id, yeni, 'planlama', kimlik);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([ikinci.durum, ikinci.govde.hareketId], [200, r.govde.hareketId]);
    assert.deepEqual([await saglamToplami(id, a1), await saglamToplami(baska.id, b1)], [0, 50]);
    assert.equal(await sayi("SELECT count(*)::int AS n FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = $1 AND tur = 'uretim'", [baska.id]), 1);
  });

  test('4401 D2 ret: terminal sayımı yetkisiz 403, bitmiş adım 409 ve eski satır nötrlenmez, türün dışı adet 400, kapanış onaylı 409, nötrlenmiş satır 409', async () => {
    const { id, a1, saglam } = await elleAdimi();
    const terminal = await kopya(saglam.id, 4, false, 'terminal');
    const t1 = await yenidenYaz(id, terminal, dogru(id, a1));
    assert.deepEqual([t1.durum, t1.govde.mesaj], [403, DUZELT_YETKI]);
    const bitmis = await yenidenYaz(id, saglam.id, dogru(id, a1, { saglam: 100 }));
    assert.deepEqual([bitmis.durum, bitmis.govde.mesaj], [409, ELLE_BITMIS_ADIM]);
    assert.equal(await akisNotru(saglam.id), null, 'eski satır nötrlenmedi');
    const tur = await yenidenYaz(id, saglam.id, dogru(id, a1, { hurda: 1, hurdaNedeniId: nedenId }));
    assert.deepEqual([tur.durum, tur.govde.mesaj, tur.govde.alan], [400, YENIDEN_YAZ_TUR, 'hurda']);
    const iki = await tekSatirliGiris();
    assert.equal((await notrle(iki.id, iki.saglam.id)).durum, 200);
    const notrlu = await yenidenYaz(iki.id, iki.saglam.id, dogru(iki.id, iki.a1));
    assert.deepEqual([notrlu.durum, notrlu.govde.mesaj], [409, DUZELT_NOTR_ZATEN]);
    const uc = await tekSatirliGiris();
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
       ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [uc.id]);
    const kapali = await yenidenYaz(uc.id, uc.saglam.id, dogru(uc.id, uc.a1));
    assert.deepEqual([kapali.durum, kapali.govde.mesaj], [409, KAPANIS_KILITLI]);
    assert.equal(await sayi("SELECT count(*)::int AS n FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = ANY($1::int[]) AND tur = 'duzeltme'", [[id, uc.id]]), 0);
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
      const red = await gir(id, govde(a2, { makineId: makineler[1], baslangic: once(8), bitis: once(7), saglam: 98 }));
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
  // 4275 D2 (kart madde 6; karar 07.12 SM3 "c"; Risk e1-e6): elle girişte engel başına Durdur / Uyarıyla geç.
  type EngelCevabi = { hareketId?: number; uyari?: string | null; mesaj?: string; ayrinti?: { elleEngelleri?: { kod: string; metin: string }[] } };
  // 4275 D2b: ayar Arkon Ayarlar'daki kartın ucundan (terminal kurallarıyla aynı uç ve kural: yalnız yönetici) yazılır.
  const elleDegeri = async (kod: string): Promise<unknown> => {
    const c = await istek<{ ayarlar: { ayar: { anahtar: string; deger: unknown } }[] }>('yonetici', 'GET', '/uretim-emirleri/terminal-kurallari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.ayarlar.find((x) => x.ayar.anahtar === `uretim-emirleri.elle-engel-${kod}`)?.ayar.deger;
  };
  const elleKipYaz = async (kod: string, deger: string, ad = 'yonetici') =>
    istek<{ mesaj?: string }>(ad, 'POST', `/uretim-emirleri/terminal-kurallari/uretim-emirleri.elle-engel-${kod}/degistir`, { deger, beklenen: await elleDegeri(kod) });
  const elleKip = async (kod: string, deger: 'durdur' | 'uyar') => {
    const c = await elleKipYaz(kod, deger);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const hepsiDurdur = async () => { for (const k of ELLE_ENGELLERI) if (!ELLE_ENGEL_KILITLI.includes(k)) await elleKip(k, 'durdur'); };
  const girE = (id: number, g: unknown, ad = 'planlama') => istek<EngelCevabi>(ad, 'POST', `/adimli-emirler/${id}/elle-hareket`, g);
  const izler = (id: number) => o().sahip.sorgu<{ kural: string; kip: string; eylem: string; kisi: number; ayrinti: string; madde: string | null; gerekce: string | null }>(
    'SELECT kural, kip, eylem, kisi_id AS kisi, ayrinti, hazirlik_maddesi AS madde, gerekce FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 ORDER BY id', [id]);
  const adimDurumu = async (id: number, i = 0) => (await ayrinti(id)).isEmirleri[i]?.durum;
  // 4275 D2c (kart "a", Risk D2c m1, m7): istasyonda olmayan hammadde elle girişte listeye girer; onaylı girişte istasyonda eksiye düşer
  // ve iz 'malzeme-yok' (elle) yazılır. Durdur'da giriş reddedilir, hiçbir şey yazılmaz.
  test('4275 D2c: malzeme yok Uyarıyla geç listede, onayla girdi istasyonda eksiye düşer ve iz kalır; Durdur yazmaz', async () => {
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('gg-dnm-hm', 'hammadde', 'GG-DNM-', 900, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'gg-dnm-hm', com: { ad: 'Deneme hammadde', birim: 'kg' } }), yoneticiId]))!.no;
    const { id } = await emirAc(102, false, undefined, hm);
    const ilk = (await ayrinti(id)).isEmirleri.find((a) => a.opNo === 10)!;
    const g = govde(ilk.id);
    const eksi = () => o().sahip.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL AND miktar < 0', [hm]);
    await elleKip('malzeme-yok', 'durdur');
    const red = await girE(id, g);
    assert.equal(red.durum, 400, JSON.stringify(red.govde));
    assert.match(red.govde.mesaj ?? '', /Hammadde \(GG-DNM-\d+\) bu istasyonda yetmiyor; \d+ eksik/);
    assert.deepEqual([await defterSayisi(id), (await eksi()).length, (await izler(id)).length], [0, 0, 0], 'Durdur: giriş, stok ve iz yazılmaz');
    await elleKip('malzeme-yok', 'uyar');
    await onaysiz(id, g, ['malzeme-yok']);
    assert.deepEqual(await eksi(), [], 'onaysız istek stoğu geri alır');
    const r = await girE(id, { ...g, engelOnayi: true });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    // Stok bu adımda hurda payını düşer (sağlam payı ürün çıkışında); düşülen kadarı istasyonda partisiz eksidir, onaylı ve girenindir.
    const dusen = await o().sahip.sorgu<{ m: string; kisi: number; neden: string }>(
      "SELECT miktar::text AS m, kisi_id AS kisi, cikis_nedeni AS neden FROM stok_hareketi WHERE malzeme_id = $1 AND parti_id IS NULL AND onayli_eksi AND eksi_onay_kaynagi = 'kisi'", [hm]);
    assert.deepEqual(dusen.map((x) => x.neden), ['fire'], 'hurda payının eksisi fire çıkışıdır');
    assert.deepEqual((await eksi()).map((x) => Number(x.m)), [-dusen.reduce((t, x) => t + Number(x.m), 0)], 'girdi istasyonda partisiz eksiye düştü');
    assert.deepEqual((await izler(id)).map((x) => [x.kural, x.kip, x.kisi]), [['malzeme-yok', 'elle', kim('planlama').id]]);
  });

  // Onaysız istek: tek 409, liste kodlarıyla; hiçbir şey yazılmaz (defter, iz, adım).
  async function onaysiz(id: number, g: Record<string, unknown>, kodlar: string[]): Promise<void> {
    const defter = await defterSayisi(id);
    const r = await girE(id, g);
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.deepEqual(r.govde.ayrinti?.elleEngelleri?.map((e) => e.kod), kodlar, JSON.stringify(r.govde));
    assert.equal(await defterSayisi(id), defter, 'onaysız giriş yazılmaz');
    assert.deepEqual(await izler(id), [], 'onaysız girişte iz yok');
  }

  test('4275 D2: varsayılan Uyarıyla geç (kullanıcı 08.12); Durdur\'da terminal etkisi elle girişi geçirmez; yetkinlik Uyarıyla geç onaysız tek 409, onaylı iz kip elle (kişi giren, üreten ayrıntıda)', async () => {
    // Satırı olmayan ayar varsayılanla okunur: kurulumda bütün engeller Uyarıyla geç'tir (malzeme yok dahil, 4275 D2c).
    await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'uretim-emirleri.elle-engel-%'");
    for (const k of ELLE_ENGELLERI) assert.equal(await elleDegeri(k), ELLE_ENGEL_KILITLI.includes(k) ? undefined : 'uyar', k);
    const { id, istasyonlar } = await emirAc();
    const a1 = (await ayrinti(id)).isEmirleri[0]!.id;
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1 AND istasyon_id = $2', [kim('operator').id, istasyonlar[0]]);
    await onaysiz(id, govde(a1), ['yetkinlik']);
    await hepsiDurdur();
    // Terminal satırı (terminal-yetkinlik) varsayılan Uyarır'dadır; elle girişte okunmaz.
    const red = await girE(id, govde(a1));
    assert.equal(red.durum, 403, JSON.stringify(red.govde));
    assert.equal(red.govde.ayrinti?.elleEngelleri, undefined);
    assert.equal(await adimDurumu(id), 'bekliyor');
    try {
      await elleKip('yetkinlik', 'uyar');
      await onaysiz(id, govde(a1), ['yetkinlik']);
      assert.equal(await adimDurumu(id), 'bekliyor', 'onaysız istek adımı başlatmaz');
      const r = await girE(id, govde(a1, { engelOnayi: true }));
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.match(r.govde.uyari ?? '', /Uyarıyla geçilen engel: Yetkinlik yok\./);
      assert.equal(await adimDurumu(id), 'tamam');
      const [iz, ...kalan] = await izler(id);
      assert.deepEqual(kalan, []);
      assert.deepEqual([iz?.kural, iz?.kip, iz?.eylem, iz?.kisi, iz?.gerekce], ['yetkinlik-yok', 'elle', 'baslat', kim('planlama').id, null]);
      assert.match(iz?.ayrinti ?? '', /Üreten: Deneme operator\.$/);
      // Terminal "Geçilen kurallar" listesi elle izini göstermez.
      const liste = await istek<{ satirlar: { uretimEmriId: number }[] }>('yonetici', 'GET', '/uretim-emirleri/alisma-gecisleri');
      assert.equal(liste.durum, 200, JSON.stringify(liste.govde));
      assert.equal(liste.govde.satirlar.some((x) => x.uretimEmriId === id), false);
    } finally {
      await hepsiDurdur();
    }
  });

  test('4275 D2b: elle engel ayarı yalnız yöneticiden, yalnız iki kiple, kartın ucundan yazılır; genel ayar ucu yazmaz; okuma terminal kurallarıyla', async () => {
    await hepsiDurdur();
    assert.equal(await elleDegeri('makine-dolu'), 'durdur');
    const mudur = await elleKipYaz('makine-dolu', 'uyar', 'uretimmuduru');
    assert.equal(mudur.durum, 403, JSON.stringify(mudur.govde));
    assert.equal((await elleKipYaz('makine-dolu', 'uyar', 'planlama')).durum, 403);
    assert.equal((await elleKipYaz('makine-dolu', 'sor')).durum, 400, 'Gerekçeyle geç elle girişte yok');
    const genel = await istek('yonetici', 'POST', '/ayarlar/uretim-emirleri.elle-engel-makine-dolu/degistir', { deger: 'uyar' });
    assert.equal(genel.durum, 422, JSON.stringify(genel.govde));
    assert.equal(await elleDegeri('makine-dolu'), 'durdur');
    try {
      await elleKip('makine-dolu', 'uyar');
      assert.equal(await elleDegeri('makine-dolu'), 'uyar');
      const eski = await istek('yonetici', 'POST', '/uretim-emirleri/terminal-kurallari/uretim-emirleri.elle-engel-makine-dolu/degistir', { deger: 'durdur', beklenen: 'durdur' });
      assert.equal(eski.durum, 409, 'beklenen değer eskiyse yazmaz');
    } finally {
      await hepsiDurdur();
    }
  });

  test('4275 D2 (kullanıcı 08.12): üretenin istasyon kapsamı kendi ayarıyla geçer, iz kapsam-disi; Durdur\'da terminal satırı Uyarır iken de 403', async () => {
    await kisiEkle('kisitli-ureten', 'operator');
    const merkez = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('GGM-ELLE-KAP', 'Deneme kapsam merkezi') RETURNING id"))!.id;
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kim('kisitli-ureten').id, merkez]);
    const { id } = await emirAc();
    // Deneme istasyonları herkese yetkinlik verir; yetkinlik de kapsamı genişlettiği için kısıtlı üretenden alınır.
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kim('kisitli-ureten').id]);
    const a1 = (await ayrinti(id)).isEmirleri[0]!.id;
    const g = govde(a1, { operatorId: kim('kisitli-ureten').id });
    try {
      for (const k of ELLE_ENGELLERI) if (!ELLE_ENGEL_KILITLI.includes(k)) await elleKip(k, 'uyar');
      await elleKip('kapsam', 'durdur');
      const r = await girE(id, { ...g, engelOnayi: true });
      assert.deepEqual([r.durum, r.govde.mesaj], [403, KAPSAM_DISI], JSON.stringify(r.govde));
      assert.equal(await defterSayisi(id), 0);
      assert.deepEqual(await izler(id), []);
      await elleKip('kapsam', 'uyar');
      const red = await girE(id, g);
      assert.equal(red.durum, 409, JSON.stringify(red.govde));
      assert.deepEqual(red.govde.ayrinti?.elleEngelleri?.map((e) => e.kod).sort(), ['kapsam', 'yetkinlik']);
      assert.equal(await defterSayisi(id), 0);
      const ok = await girE(id, { ...g, engelOnayi: true });
      assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
      assert.deepEqual((await izler(id)).map((i) => [i.kural, i.kip]).sort(), [['kapsam-disi', 'elle'], ['yetkinlik-yok', 'elle']]);
    } finally {
      await hepsiDurdur();
    }
  });

  test('4275 D2: makine ve istasyon o saatte dolu Uyarıyla geç: sayım yazılır, kullanım yazılmaz, makine süresi değişmez (Risk e2); çalışan adımda da', async () => {
    await hepsiDurdur();
    const yer = await makine();
    const x = await emirAc(120, false, yer);
    const y = await emirAc(102, false, yer);
    const [x1] = (await ayrinti(x.id)).isEmirleri;
    const [y1] = (await ayrinti(y.id)).isEmirleri;
    assert.equal((await gir(x.id, govde(x1!.id, { baslangic: once(10), bitis: once(9), saglam: 10, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    const makineSuresi = async () => (await o().sahip.tek<{ s: number }>(
      'SELECT COALESCE(sum(extract(epoch FROM bitis - baslama)), 0)::int AS s FROM uretim_emirleri_makine_kullanimi WHERE makine_id = $1', [yer.makine]))!.s;
    const sure = await makineSuresi();
    const g = govde(y1!.id, { baslangic: once(9.5), bitis: once(8.5) });
    const red = await girE(y.id, g);
    assert.equal(red.durum, 409);
    assert.match(red.govde.mesaj ?? '', /girilen aralıkta/);
    assert.equal(red.govde.ayrinti?.elleEngelleri, undefined, 'Durdur bugünkü hatayı döner');
    try {
      await elleKip('makine-dolu', 'uyar');
      await onaysiz(y.id, g, ['makine-dolu']);
      const r = await girE(y.id, { ...g, engelOnayi: true });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.equal(await adimDurumu(y.id), 'tamam');
      const kullanim = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1', [y1!.id]);
      assert.equal(kullanim?.n, 0, 'dolu makinede kullanım yazılmaz');
      assert.equal(await makineSuresi(), sure, 'makine süresi iki kez sayılmaz');
      const sayim = await o().sahip.tek<{ n: number }>("SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [y1!.id]);
      assert.equal(sayim?.n, 100);
      assert.deepEqual((await izler(y.id)).map((i) => [i.kural, i.kip, i.eylem]), [['makine-dolu', 'elle', 'baslat']]);
      // Çalışan adım: x açık kaldı (10/120); ikinci saatli giriş x'in kendi aralığıyla kesişen başka emrin (y'nin yok) değil, yeni bir emrin
      // aralığıyla: z'yi saatsiz başlatıp x'in aralığına saatli ikinci giriş.
      const z = await emirAc(120, false, yer);
      const [z1] = (await ayrinti(z.id)).isEmirleri;
      assert.equal((await gir(z.id, govde(z1!.id, { baslangic: null, bitis: null, saglam: 5, hurda: 0, hurdaNedeniId: null }))).durum, 200);
      const ikinci = govde(z1!.id, { baslangic: once(9.8), bitis: once(9.2), saglam: 5, hurda: 0, hurdaNedeniId: null });
      await onaysiz(z.id, ikinci, ['makine-dolu']);
      assert.equal((await girE(z.id, { ...ikinci, engelOnayi: true })).durum, 200);
      const zk = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1', [z1!.id]);
      assert.equal(zk?.n, 0);
      assert.equal(await makineSuresi(), sure);
      assert.deepEqual((await izler(z.id)).map((i) => [i.kural, i.eylem]), [['makine-dolu', 'sayim']]);

      // İstasyon dolu: makinesi olmayan istasyondaki adım (atanmış makine yok) yer olarak istasyonu tutar.
      await elleKip('makine-dolu', 'durdur');
      const bos = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT 'GGI-BOS', 'Deneme makinesiz', is_merkezi_id, 'talasli' FROM istasyon WHERE id = $1 RETURNING id", [yer.istasyon]))!.id;
      await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [bos]);
      const istasyonda = async () => {
        const e = await emirAc(102);
        const a = (await ayrinti(e.id)).isEmirleri[0]!.id;
        await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = NULL WHERE id = $1', [a, bos]);
        return { id: e.id, a };
      };
      const p = await istasyonda();
      const q = await istasyonda();
      assert.equal((await gir(p.id, govde(p.a, { baslangic: once(6), bitis: once(5) }))).durum, 200);
      const gq = govde(q.a, { baslangic: once(5.5), bitis: once(4.5) });
      assert.equal((await girE(q.id, gq)).durum, 409);
      await elleKip('istasyon-dolu', 'uyar');
      await onaysiz(q.id, gq, ['istasyon-dolu']);
      assert.equal((await girE(q.id, { ...gq, engelOnayi: true })).durum, 200);
      const qk = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1', [q.a]);
      assert.equal(qk?.n, 0);
      assert.deepEqual((await izler(q.id)).map((i) => i.kural), ['istasyon-dolu']);
    } finally {
      await hepsiDurdur();
    }
  });

  test('4275 D2 (karar c): ilk parça Uyarıyla geç adımı bitirir, parça kararı beklemeye devam eder; SmartES makinesi Uyarıyla geç girer', async () => {
    await hepsiDurdur();
    const { id } = await emirAc();
    const a1 = (await ayrinti(id)).isEmirleri[0]!.id;
    elleIlkParcaCozucusu(async (_db, isEmriId) => (isEmriId === a1 ? 'gerekli' : 'gerekmez'));
    const aktarim = async (deger: boolean) => {
      const c = await istek('yonetici', 'POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    try {
      await elleKip('ilk-parca', 'uyar');
      await onaysiz(id, govde(a1), ['ilk-parca']);
      assert.equal(await adimDurumu(id), 'bekliyor');
      const r = await girE(id, govde(a1, { engelOnayi: true }));
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.equal(await adimDurumu(id), 'tamam', 'kapı geçildi, adım bitti');
      const kb = await o().sahip.tek<{ n: number }>("SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'karar_bekliyor'", [a1]);
      assert.equal(kb?.n, 100, 'sağlam yine karar bekler');
      assert.deepEqual((await izler(id)).map((i) => [i.kural, i.kip, i.eylem]), [['ilk-parca', 'elle', 'bitir']]);
      // Kapıdan sonra bitiş başka nedenle geri alınırsa (kayıt noktası) geçilen ilk parça listeden düşer: onay istenmez, iz yazılmaz.
      const r2 = await emirAc();
      const c1 = (await ayrinti(r2.id)).isEmirleri[0]!.id;
      elleIlkParcaCozucusu(async (_db, isEmriId) => (isEmriId === c1 ? 'gerekli' : 'gerekmez'));
      await o().sahip.sorgu(`CREATE FUNCTION orn_bitis_reddi() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        RAISE EXCEPTION 'ORN deneme' USING ERRCODE = 'check_violation', CONSTRAINT = 'orn_bitis_reddi'; END $$`);
      await o().sahip.sorgu(`CREATE TRIGGER orn_bitis_reddi BEFORE INSERT ON uretim_kaydi FOR EACH ROW
        WHEN (NEW.olay = 'bitir' AND NEW.is_emri_id = ${c1}) EXECUTE FUNCTION orn_bitis_reddi()`);
      try {
        const r3 = await girE(r2.id, govde(c1));
        assert.equal(r3.durum, 200, JSON.stringify(r3.govde));
        assert.match(r3.govde.uyari ?? '', /bitirilemedi/);
        assert.doesNotMatch(r3.govde.uyari ?? '', /Uyarıyla geçilen/);
        assert.equal(await adimDurumu(r2.id), 'calisiyor');
        assert.deepEqual(await izler(r2.id), []);
      } finally {
        await o().sahip.sorgu('DROP TRIGGER orn_bitis_reddi ON uretim_kaydi');
        await o().sahip.sorgu('DROP FUNCTION orn_bitis_reddi()');
      }

      const s = await emirAc();
      const b1 = (await ayrinti(s.id)).isEmirleri[0]!.id;
      await o().sahip.sorgu("UPDATE makine SET uretim_kaynagi = 'smartes', elle_giris = true, uretim_kaynagi_gecerlilik = now() - interval '1 day' WHERE id = $1", [s.makineler[0]]);
      await aktarim(true);
      const gs = govde(b1, { makineId: s.makineler[0] });
      const red = await girE(s.id, gs);
      assert.deepEqual([red.durum, red.govde.mesaj], [409, SMARTES_URETIMI]);
      await elleKip('smartes-makinesi', 'uyar');
      await onaysiz(s.id, gs, ['smartes-makinesi']);
      const ok = await girE(s.id, { ...gs, engelOnayi: true });
      assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
      assert.deepEqual((await izler(s.id)).map((i) => [i.kural, i.eylem]), [['smartes-makinesi', 'baslat']]);
    } finally {
      elleIlkParcaCozucusu(async () => 'gerekmez');
      await aktarim(false);
      await hepsiDurdur();
    }
  });

  test('4275 D2: hazırlık, atama dışı ve makine ayrımı Uyarıyla geç; çizim kendi ayarıyla (Durdur\'da onayla da geçilmez)', async () => {
    await hepsiDurdur();
    let atamalar = new Map<number, { tur: 'kisi'; id: number; hedef: string; istasyonId: null }>();
    let canli: { makineId: number; isEmriId: number; baslangic: string }[] = [];
    sahaAtamasiCozucusu(async (_db, isEmriId) => atamalar.get(isEmriId) ?? null);
    planAyrimiCozucusu(async (_db, makineIdleri) => canli.filter((x) => makineIdleri.includes(x.makineId)));
    const h = await emirAc();
    const h1 = (await ayrinti(h.id)).isEmirleri[0]!.id;
    const eksik: HazirlikCozucusu = async (_db, idler) => new Map(idler.filter((x) => x === h1).map((x) => [x, { durum: 'suruyor' as const, secildi: true }]));
    const oncekiCnc = hazirlikCozucusuKaydet('cnc', eksik);
    const oncekiCizim = hazirlikCozucusuKaydet('cizim', null);
    await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET etki = 'durdur' WHERE kod = 'cnc'");
    try {
      const red = await girE(h.id, govde(h1));
      assert.equal(red.durum, 409);
      assert.match(red.govde.mesaj ?? '', /Hazırlık eksik/);
      await elleKip('hazirlik', 'uyar');
      // Çizim emir düzeyindedir: çözücü emir kimliğiyle sorulur.
      hazirlikCozucusuKaydet('cizim', async (_db, idler) => new Map(idler.filter((x) => x === h.id).map((x) => [x, { durum: 'suruyor' as const, secildi: true }])));
      const cizim = await girE(h.id, govde(h1, { engelOnayi: true }));
      assert.equal(cizim.durum, 409, 'çizim Durdur');
      assert.match(cizim.govde.mesaj ?? '', /Çizim|çizim/);
      assert.equal(cizim.govde.ayrinti?.elleEngelleri, undefined);
      hazirlikCozucusuKaydet('cizim', null);

      // Kullanıcı 08.12: çizim elle girişte kendi ayarıyla geçer; iz hazırlık maddesi koduyla. Yayın başlatmada sorulmaz (yalnız görünüm):
      // eksik yayın elle girişi hiçbir kipte durdurmaz.
      const c = await emirAc();
      const c1 = (await ayrinti(c.id)).isEmirleri[0]!.id;
      hazirlikCozucusuKaydet('cizim', async (_db, idler) => new Map(idler.filter((x) => x === c.id).map((x) => [x, { durum: 'suruyor' as const, secildi: true }])));
      const oncekiYayin = hazirlikCozucusuKaydet('yayin', async (_db, idler) => new Map(idler.filter((x) => x === c1).map((x) => [x, { durum: 'suruyor' as const, secildi: true }])));
      try {
        await elleKip('cizim', 'uyar');
        await onaysiz(c.id, govde(c1), ['cizim']);
        assert.equal((await girE(c.id, govde(c1, { engelOnayi: true }))).durum, 200);
        assert.deepEqual((await izler(c.id)).map((i) => [i.kural, i.kip, i.madde]), [['hazirlik-maddesi', 'elle', 'cizim']]);
      } finally {
        hazirlikCozucusuKaydet('cizim', null);
        hazirlikCozucusuKaydet('yayin', oncekiYayin);
        await elleKip('cizim', 'durdur');
      }
      await onaysiz(h.id, govde(h1), ['hazirlik']);
      assert.equal((await girE(h.id, govde(h1, { engelOnayi: true }))).durum, 200);
      assert.deepEqual((await izler(h.id)).map((i) => [i.kural, i.kip, i.madde]), [['cnc-kurulumu', 'elle', null]]);

      const a = await emirAc();
      const a1 = (await ayrinti(a.id)).isEmirleri[0]!.id;
      atamalar = new Map([[a1, { tur: 'kisi', id: kim('planlama').id, hedef: 'ORN-KISI', istasyonId: null }]]);
      assert.equal((await girE(a.id, govde(a1))).durum, 409);
      await elleKip('atama-disi', 'uyar');
      await onaysiz(a.id, govde(a1), ['atama-disi']);
      assert.equal((await girE(a.id, govde(a1, { engelOnayi: true }))).durum, 200);
      const [ai] = await izler(a.id);
      assert.deepEqual([ai?.kural, ai?.kip], ['atama-disi', 'elle']);
      assert.match(ai?.ayrinti ?? '', /ORN-KISI/);

      const m = await emirAc();
      const m1 = (await ayrinti(m.id)).isEmirleri[0]!.id;
      const ikinci = (await o().sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('GGMK-AYR', 'Tezgah 2', $1) RETURNING id", [m.istasyonlar[0]]))!.id;
      const baska = await emirAc();
      canli = [{ makineId: ikinci, isEmriId: (await ayrinti(baska.id)).isEmirleri[0]!.id, baslangic: new Date(Date.now() + 20 * 60_000).toISOString() }]; // saat-serbest: ayrım ufku sunucu anına göredir, yalnız 20 dk sonrası olması sınanır
      const gm = govde(m1, { makineId: ikinci });
      assert.equal((await girE(m.id, gm)).durum, 409);
      await elleKip('makine-ayrimi', 'uyar');
      await onaysiz(m.id, gm, ['makine-ayrimi']);
      assert.equal((await girE(m.id, { ...gm, engelOnayi: true })).durum, 200);
      assert.deepEqual((await izler(m.id)).map((i) => [i.kural, i.kip]), [['makine-ayrimi', 'elle']]);
    } finally {
      hazirlikCozucusuKaydet('cnc', oncekiCnc);
      hazirlikCozucusuKaydet('cizim', oncekiCizim);
      sahaAtamasiCozucusu(null);
      planAyrimiCozucusu(null);
      await hepsiDurdur();
    }
  });

  test('4275 D2 (Test 1, 4): Hazırlık\'ta elle "eksik" işaretli madde Uyarıyla geç\'te de durur, iz yok; CNC dışı madde izi hazirlik-maddesi ve madde kodu', async () => {
    await hepsiDurdur();
    const etkiYaz = (kod: string, etki: 'durdur' | 'sor' | 'gec') => o().sahip.sorgu('UPDATE uretim_emirleri_hazirlik_maddesi SET etki = $2 WHERE kod = $1', [kod, etki]);
    const onceki = (await o().sahip.tek<{ etki: 'durdur' | 'sor' | 'gec' }>("SELECT etki FROM uretim_emirleri_hazirlik_maddesi WHERE kod = 'takim-omru'"))!.etki;
    const t = await emirAc();
    const t1 = (await ayrinti(t.id)).isEmirleri[0]!.id;
    const eksik: HazirlikCozucusu = async (_db, idler) => new Map(idler.filter((x) => x === t1).map((x) => [x, { durum: 'yok' as const, secildi: true }]));
    const oncekiCozucu = hazirlikCozucusuKaydet('takim-omru', eksik);
    try {
      await elleKip('hazirlik', 'uyar');
      await etkiYaz('takim-omru', 'durdur');
      await onaysiz(t.id, govde(t1), ['hazirlik']);
      const r = await girE(t.id, govde(t1, { engelOnayi: true }));
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.deepEqual((await izler(t.id)).map((i) => [i.kural, i.kip, i.madde]), [['hazirlik-maddesi', 'elle', 'takim-omru']]);
      hazirlikCozucusuKaydet('takim-omru', oncekiCozucu);

      // Elle "hazır değil" işareti (3322) hiçbir kipte geçilmez: liste yerine bugünkü 409, iz ve defter yok.
      const e = await emirAc();
      const e1 = (await ayrinti(e.id)).isEmirleri[0]!.id;
      await o().sahip.sorgu(
        "INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, gerekce, kisi_id) VALUES ($1, 'cnc', 'eksik', 'tamam', 'ORN program eksik', $2)",
        [e1, yoneticiId]);
      const red = await girE(e.id, govde(e1, { engelOnayi: true }));
      assert.equal(red.durum, 409, JSON.stringify(red.govde));
      assert.equal(red.govde.ayrinti?.elleEngelleri, undefined);
      assert.equal(await defterSayisi(e.id), 0);
      assert.deepEqual(await izler(e.id), []);
      assert.equal(await adimDurumu(e.id), 'bekliyor');
    } finally {
      hazirlikCozucusuKaydet('takim-omru', oncekiCozucu);
      await etkiYaz('takim-omru', onceki);
      await hepsiDurdur();
    }
  });

  test('4275 D2 (Test 2): elle kapsam Durdur iken, terminal kapsam satırı Uyarır ve emirde alışma izi varken de elle girişte durur', async () => {
    await kisiEkle('kisitli-izli', 'operator');
    const merkez = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('GGM-ELLE-IZ', 'Deneme izli merkez') RETURNING id"))!.id;
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kim('kisitli-izli').id, merkez]);
    const { id } = await emirAc();
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kim('kisitli-izli').id]);
    const a1 = (await ayrinti(id)).isEmirleri[0]!.id;
    // Adım çalışır (kapsamlı operatörle saatsiz, eksik adet): ikinci giriş sayım yolundan, terminalin iz yolundan geçer.
    assert.equal((await gir(id, govde(a1, { baslangic: null, bitis: null, saglam: 5, hurda: 0, hurdaNedeniId: null }))).durum, 200);
    assert.equal(await adimDurumu(id), 'calisiyor');
    await o().sahip.sorgu(
      "INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, ayrinti) VALUES ($1, $2, 'kapsam-disi', 'alisma', 'baslat', 'ORN')",
      [id, kim('kisitli-izli').id]);
    const kapsam = (deger: string) => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-kapsam-disi', to_jsonb($1::text), $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [deger, yoneticiId]);
    const defter = await defterSayisi(id);
    try {
      await kapsam('gec');
      for (const k of ELLE_ENGELLERI) if (!ELLE_ENGEL_KILITLI.includes(k)) await elleKip(k, 'uyar');
      // Elle kapsam Durdur: terminalin iz yolu (alışma izi + Uyarır) elle girişi geçirmez.
      await elleKip('kapsam', 'durdur');
      const r = await girE(id, govde(a1, { baslangic: null, bitis: null, saglam: 5, hurda: 0, hurdaNedeniId: null, operatorId: kim('kisitli-izli').id, engelOnayi: true }));
      assert.deepEqual([r.durum, r.govde.mesaj], [403, KAPSAM_DISI], JSON.stringify(r.govde));
      assert.equal(await defterSayisi(id), defter);
      assert.deepEqual((await izler(id)).map((i) => i.kip), ['alisma'], 'yalnız kurulan iz');
    } finally {
      await kapsam('durdur');
      await hepsiDurdur();
    }
  });

  test('4275 D2 (Test 3): makine yetkinliği yok yetkinlik kipini izler; Uyarıyla geç onayla girer, iz kuralı makine-yetkinligi-yok', async () => {
    await hepsiDurdur();
    const { id, makineler } = await emirAc();
    const a1 = (await ayrinti(id)).isEmirleri[0]!.id;
    // Makinede kayıtlı yetkinlik olunca kayıtsız kişi o makinede yetkisizdir (4271 kalıbı).
    await o().sahip.sorgu('INSERT INTO istasyonlar_makine_yetkinlik (kisi_id, makine_id, veren_kisi_id) VALUES ($1, $2, $3)', [kim('planlama').id, makineler[0], yoneticiId]);
    const g = govde(a1, { makineId: makineler[0] });
    const red = await girE(id, g);
    assert.equal(red.durum, 403, JSON.stringify(red.govde));
    assert.equal(red.govde.ayrinti?.elleEngelleri, undefined);
    try {
      await elleKip('yetkinlik', 'uyar');
      await onaysiz(id, g, ['yetkinlik']);
      const r = await girE(id, { ...g, engelOnayi: true });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.deepEqual((await izler(id)).map((i) => [i.kural, i.kip, i.eylem]), [['makine-yetkinligi-yok', 'elle', 'baslat']]);
    } finally {
      await hepsiDurdur();
    }
  });

  test('4275 D2: iz kısıtı elle kipini yalnız elle kurallarıyla alır; bağlam dışında elle engeli hata atar; kayıt noktasına dönülen engel listeden düşer', async () => {
    const { id } = await emirAc();
    const ekle = (kural: string, kip: string) => o().sahip.sorgu(
      "INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, ayrinti) VALUES ($1, $2, $3, $4, 'baslat', 'ORN')", [id, yoneticiId, kural, kip]);
    await assert.rejects(ekle('makine-secilmeli', 'elle'), /emir_adimi_kural_gecisi_elle_kurali/);
    await ekle('kapsam-disi', 'elle');
    await assert.rejects(ekle('ilk-parca', 'gec'), /emir_adimi_kural_gecisi_elle_kurali/);
    await assert.rejects(ekle('atama-disi', 'xyz'), /emir_adimi_kural_gecisi_kip_degeri/);
    await ekle('ilk-parca', 'elle');
    await ekle('makine-yetkinligi-yok', 'elle');
    // 4275 D2c göçü: malzeme yok elle kipiyle; 4390: terminalden 'gec' kipiyle de yazılır, 'sor' kısıta takılır.
    await ekle('malzeme-yok', 'elle');
    await ekle('malzeme-yok', 'gec');
    await assert.rejects(ekle('malzeme-yok', 'sor'), /emir_adimi_kural_gecisi_elle_kurali/);
    const hata = cakisma('ORN engel');
    await assert.rejects(tx((db) => elleEngel(db, 'ilk-parca', 'ilk-parca', 'ORN', hata)), (h) => h === hata, 'bağlam dışında (terminal) bugünkü hata');
    await elleKip('ilk-parca', 'uyar');
    await elleKip('yetkinlik', 'durdur');
    try {
      const { engeller } = await tx((db) => elleEngelleriyle(db, async () => {
        await elleEngel(db, 'ilk-parca', 'ilk-parca', 'ORN 1', hata);
        const geriAl = elleEngelNoktasi(db);
        await elleEngel(db, 'ilk-parca', 'ilk-parca', 'ORN 2', hata);
        geriAl();
        await elleEngel(db, 'ilk-parca', 'ilk-parca', 'ORN 1', hata);
        await assert.rejects(elleEngel(db, 'yetkinlik', 'yetkinlik-yok', 'ORN 3', hata), (h) => h === hata, 'Durdur satırı hata atar');
      }));
      assert.deepEqual(engeller.map((e) => e.metin), ['ORN 1'], 'geri alınan düşer, aynısı bir kez');
    } finally {
      await hepsiDurdur();
    }
  });

  // 4366 a (D3): elle giriş olmuş üretimi geçmiş anla yazar; öncülün beklemesi bitmeden başlamış olsa da Durdurur kipinde sorulmaz.
  test('4366: bekleme Durdurur olsa da elle giriş beklemesi bitmemiş ardılı başlatır ve kaydı yazar', async () => {
    const BEKLEME = 'uretim-emirleri.terminal-bekleme-bitmedi';
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, '"durdur"'::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
      [BEKLEME, yoneticiId]);
    try {
      const { id } = await emirAc();
      const [a1, a2] = (await ayrinti(id)).isEmirleri;
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET bekleme_dk = 1440 WHERE id = $1', [a1!.id]);
      assert.equal((await gir(id, govde(a1!.id))).durum, 200);
      const r = await gir(id, govde(a2!.id, { baslangic: once(8), bitis: once(7), saglam: 100, hurda: 0, hurdaNedeniId: null }));
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.deepEqual((await ayrinti(id)).isEmirleri.map((a) => a.durum), ['tamam', 'tamam', 'bekliyor']);
      const k = await o().sahip.sorgu<{ olay: string }>('SELECT olay FROM uretim_kaydi WHERE is_emri_id = $1 ORDER BY id', [a2!.id]);
      assert.deepEqual(k.map((x) => x.olay), ['baslat', 'bitir']);
      assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND kural = 'bekleme-bitmedi'", [id]))?.n, 0);
    } finally {
      await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [BEKLEME]);
    }
  });

  test('4770 D4: SmartES yazma işareti, iş bitince de hata yakalanıp sürdürülünce de aynı işlemde kapanır', async () => {
    await tx(async (db) => {
      const isaret = async (): Promise<string> => (await db.tek<{ x: string | null }>("SELECT current_setting('tmiv2.smartes_yazar', true) AS x"))!.x ?? '';
      assert.equal(await smartesYazariyla(db, isaret, 'telafi'), 'telafi');
      assert.equal(await isaret(), '');
      await assert.rejects(smartesYazariyla(db, () => Promise.reject(new Error('ORN')), 'telafi'), /ORN/);
      assert.equal(await isaret(), '');
    });
  });
});
