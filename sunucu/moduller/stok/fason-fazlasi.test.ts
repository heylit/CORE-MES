import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { Db } from '#cekirdek/db.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { FasonFazlasiKalemi, MalKabulAyrintiCevabi, MalKabulCevabi, MalKabulKomutu } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, testAcilisKontrolModeli, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { uretimGirisi } from './servis.ts';
import { FASON_DONUS_HEPSI_DONDU, fasondaRedVar, fasonRedDondu } from './kurallar.ts';
import { fasonDonusleriniKilitle } from './servis/fason-fazlasi.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 4827 D1: fason dönüşünde firmada görünenden çok girilen adet sessizce kesilmez. Onaysız istek hiçbir şey yazmaz ve sayıları döner; onaylıda
// işlenen adet stoğa, sayaca ve teslime girer, fazlası bildirim olarak kalır. Her testte işlenen + bildirilen = girilen.
describe('fason dönüşünde fazla adet (4827; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
  let gkkTipi = 0;
  let urunNo = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const revizyonlar = new Map<number, Promise<number>>();
  const revizyon = (malzemeNo: number): Promise<number> => {
    let id = revizyonlar.get(malzemeNo);
    if (!id) {
      id = o().sahip.tek<{ id: number }>(
        `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
         SELECT k.no, CASE WHEN k.tur = 'mamul' THEN 'mamul' ELSE 'yarimamul' END, 'ZZ', 'iptal', p.id, p.id, now()
           FROM malzeme_katalog_karti k, (SELECT min(id) AS id FROM kisi) p WHERE k.no = $1 RETURNING id`, [malzemeNo]).then((r) => r!.id);
      revizyonlar.set(malzemeNo, id);
    }
    return id;
  };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = kimlik;
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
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
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function makineKur(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`FRM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`FRI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]);
    // UE20: iş başlatan test kişileri bu istasyonda yetkindir.
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`FRK${sayac}`, 'Tezgah', ist?.id]);
    if (!m) throw new Error('makine kurulamadı');
    return m.id;
  }
  async function fasonFirmaKur(noktali: boolean): Promise<{ firmaId: number; noktaId: number | null }> {
    sayac += 1;
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason ${sayac}`, yoneticiId]))!.id;
    if (!noktali) return { firmaId, noktaId: null };
    const nokta = await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`Fason Noktası ${sayac}`, firmaId]);
    return { firmaId, noktaId: nokta!.id };
  }

  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak'], bilesenler: IsEmriGirdisi['bilesenler'] = []): IsEmriGirdisi => ({
    bilesenler,
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak,
    ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
    terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const kullanici = (ad: string): Kullanici => kullanicilar.get(ad)!;
  // 327 a: ilk parça onaylanana kadar sağlam sayım karar bekler; fasona gidecek adet onaydan sonra sayılır.
  const ilkParcaOnay = (id: number) => o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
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
  const gidis = (id: number, isEmriId: number, adet: number) =>
    istek<{ tasinamayan?: number | null; mesaj?: string }>('depo', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(isEmriId)}/fason-gidis`, { adet });
  const disKontrol = (sira: number): IsEmriGirdisi => ({
    ...adim(sira, null), ad: `GKK ${String(sira)}`, operasyonTipiId: gkkTipi, ayarSuresiDk: null, birimSureDk: null, terminGun: 1, kontrolDisi: true,
  });

  before(async () => {
    ortam = await testVeritabaniKur('stok_fason_fazlasi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.FKR', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['depo', 'depo'], ['kalite', 'kalite'], ['kalite2', 'kalite']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('FKR-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    gkkTipi = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sk-dnm-1', 'mamul', 'SK-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sk-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-FKR', 'karantina' FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina')");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  // Emir 'karantina' modelinde açılır; ilk iç adım 10 sağlamla biter, ürün istasyona girer. Şablon: m iç, f fason (dönüşte kontrol boş = GKK),
  // h fason (Yalnız adet ve hasar), g rotadaki dış GKK adımı.
  async function emir(sablon: ('m' | 'f' | 'h' | 'g')[], firmalar: number[]): Promise<{ id: number; adimlar: number[] }> {
    const m1 = await makineKur();
    let fi = 0;
    const adimlar: IsEmriGirdisi[] = [];
    for (const [i, t] of sablon.entries()) {
      if (t === 'g') adimlar.push(disKontrol(i + 1));
      else if (t === 'f') adimlar.push({ ...adim(i + 1, { tur: 'fason', id: firmalar[fi++]! }), kontrolBeklemeGun: 2 });
      else if (t === 'h') adimlar.push({ ...adim(i + 1, { tur: 'fason', id: firmalar[fi++]! }), donusKontrolu: 'adet_hasar' });
      else adimlar.push(adim(i + 1, { tur: 'makine', id: i === 0 ? m1 : await makineKur() }));
    }
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo), isEmirleri: adimlar,
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 10 })).durum, 200);
    await ilkParcaOnay(id);
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    const konum = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
    await o().vt.tx((db) => uretimGirisi(db, yoneticiId, { uretimEmriId: id, malzemeId: urunNo, miktar: '10', konumId: konum }));
    return { id, adimlar: isEmriIdleri };
  }
  const firmaAc = async () => (await fasonFirmaKur(false)).firmaId;
  const bakiye = async (kosul: string, deger: string | number, emirId: number, kalite?: string): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE ${kosul} = $1 AND p.uretim_emri_id = $2 AND ($3::text IS NULL OR b.kalite_durumu::text = $3)`, [deger, emirId, kalite ?? null]))!.m);
  interface Fason { isEmriId: number; hasarAdet?: number; dogrudanSevk?: boolean; fazlaBildirimi?: number; tasinmamisOnayi?: number }
  type Red = { kod?: string; mesaj?: string; ayrinti?: { fasonFazlasi?: FasonFazlasiKalemi[] } };
  const satir = (adet: number, fasonIsi: Fason, siparisSatirId?: number, ek: object = {}) => ({ malzemeId: urunNo, miktar: String(adet), fasonIsi, ...(siparisSatirId === undefined ? {} : { siparisSatirId }), ...ek });
  const kabul = (satirlar: object[], kimlik?: string) => istek<MalKabulCevabi & Red>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar }, kimlik);
  const sorulan = (c: Cevap<Red>) => {
    assert.deepEqual([c.durum, c.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(c.govde));
    return c.govde.ayrinti!.fasonFazlasi!.map((x) => ({ satir: x.satir, is: x.isEmriId, firmada: x.firmada, girilen: x.girilen, islenecek: x.islenecek, fazla: x.fazla, tasinmamis: x.tasinmamis }));
  };
  const say = async (sql: string, ...p: unknown[]): Promise<number> => Number((await o().sahip.tek<{ n: string }>(sql, p))!.n);
  // Belgenin dokunduğu bütün tabloların satır sayısı ve toplamları: reddedilen istekten sonra birebir aynı kalmalıdır.
  const iz = () => o().sahip.tek<Record<string, string>>(`SELECT
    (SELECT count(*) FROM stok_mal_kabul)::text AS belge, (SELECT count(*) FROM stok_mal_kabul_satiri)::text AS satir, (SELECT count(*) FROM stok_hareketi)::text AS hareket,
    (SELECT string_agg(konum_id || ':' || kalite_durumu || ':' || miktar, ',' ORDER BY id) FROM stok_bakiye) AS bakiye, (SELECT count(*) FROM uretim_emirleri_fason_hareketi)::text AS sayac,
    (SELECT count(*) FROM satin_alma_teslim)::text AS teslim, (SELECT count(*) FROM bildirim_kaydi)::text AS bildirim, (SELECT count(*) FROM musteri_tedarikci_karne_olayi)::text AS karne,
    (SELECT count(*) FROM uretim_emirleri_fason_fazla_bildirimi)::text AS fazla`);
  const donen = (isEmriId: number) => say("SELECT COALESCE(sum(adet), 0) AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", isEmriId);
  const bildirimler = (isEmriId: number) => o().sahip.sorgu<{ firmada: number; girilen: number; fazla: number; satir: number }>(
    'SELECT firmada_adet AS firmada, girilen_adet AS girilen, fazla_adet AS fazla, mal_kabul_satiri_id::int AS satir FROM uretim_emirleri_fason_fazla_bildirimi WHERE is_emri_id = $1 ORDER BY id', [isEmriId])
    .then((l) => l.map((x) => [x.firmada, x.girilen, x.fazla]));
  // Bir iş, giden adet firmada; dönüş GKK'ya (f) ya da kaynağında muayeneli serbest girişe (h).
  const giden = async (adet = 10, tur: 'f' | 'h' = 'f') => {
    const firmaId = await firmaAc();
    const e = await emir(['m', tur, 'm'], [firmaId]);
    const isEmriId = e.adimlar[1]!;
    if (adet > 0) assert.equal((await gidis(e.id, isEmriId, adet)).durum, 200);
    return { id: e.id, isEmriId, firmaId };
  };

  before(() => { testAcilisKontrolModeli('karantina'); });

  test('T1, T2: firmada 10, 12 girilir: onaysız istek sayıları döner ve hiçbir şey yazmaz; bildirilince 10 işlenir, 2 kayda geçer', async () => {
    for (const siparisli of [true, false]) {
      const e = await giden();
      const siparis = siparisli ? (await hizmetSiparisi(e.firmaId)).siparisSatirId : undefined;
      const once = await iz();
      const ilk = await kabul([satir(12, { isEmriId: e.isEmriId }, siparis)]);
      assert.deepEqual(sorulan(ilk), [{ satir: 0, is: e.isEmriId, firmada: 10, girilen: 12, islenecek: 10, fazla: 2, tasinmamis: 0 }]);
      assert.match(ilk.govde.mesaj ?? '', /firmada 10 adet görünüyor, 12 girdiniz\. 2 adet fazla\. İşlenecek: 10\./);
      assert.deepEqual(await iz(), once, 'onaysız istek hiçbir tabloya yazmaz');

      const c = await kabul([satir(12, { isEmriId: e.isEmriId, fazlaBildirimi: 2 }, siparis)]);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(c.govde.fasonFazlalari?.map((x) => [x.islenecek, x.fazla]), [[10, 2]]);
      assert.deepEqual([await bakiye('k.tur', 'karantina', e.id), await bakiye('k.kod', `YLD-${String(e.firmaId)}`, e.id), await donen(e.isEmriId)], [10, 0, 10]);
      assert.deepEqual(await bildirimler(e.isEmriId), [[10, 12, 2]]);
      if (siparis !== undefined) assert.equal(await say('SELECT sum(miktar) AS n FROM satin_alma_teslim WHERE siparis_satiri_id = $1', siparis), 10, 'siparişin teslimi işlenen adettir');
      const a = (await istek<MalKabulAyrintiCevabi>('depo', 'GET', `/stok/mal-kabuller/${String(c.govde.belge.id)}`)).govde.satirlar;
      assert.deepEqual(a.map((x) => [Number(x.sayilanMiktar), x.fazlaBildirimi]), [[10, 2]]);
      assert.equal(await say("SELECT count(*) AS n FROM bildirim_kaydi WHERE metin LIKE '10 adet karantinada%' AND baslik LIKE '%' || (SELECT emir_no FROM uretim_emri WHERE id = $1) || '%'", e.id) > 0, true, 'GKK görevi işlenen adedi söyler');
    }
  });

  test('T3: firmadaki kadar ya da azı sormaz; gövdede fazla yazsa da fazla yoksa bildirim olmaz', async () => {
    const e = await giden();
    const ilk = await kabul([satir(8, { isEmriId: e.isEmriId, fazlaBildirimi: 2 })]);
    assert.deepEqual([ilk.durum, ilk.govde.fasonFazlalari], [200, undefined], JSON.stringify(ilk.govde));
    assert.equal((await kabul([satir(2, { isEmriId: e.isEmriId })])).durum, 200);
    assert.deepEqual([await donen(e.isEmriId), await bildirimler(e.isEmriId)], [10, []]);
  });

  test('T4: onaydan sonra fazla büyüdüyse yeniden sorulur, küçüldüyse gerçek sayı yazılır', async () => {
    const e = await giden();
    sorulan(await kabul([satir(12, { isEmriId: e.isEmriId })]));
    assert.equal((await kabul([satir(4, { isEmriId: e.isEmriId })])).durum, 200, 'arada başkası 4 aldı');
    assert.deepEqual(sorulan(await kabul([satir(12, { isEmriId: e.isEmriId, fazlaBildirimi: 2 })])).map((x) => [x.firmada, x.fazla]), [[6, 6]]);
    assert.deepEqual([await donen(e.isEmriId), await bildirimler(e.isEmriId)], [4, []]);

    const y = await giden(9);
    assert.equal(sorulan(await kabul([satir(11, { isEmriId: y.isEmriId })]))[0]!.fazla, 2);
    assert.equal((await gidis(y.id, y.isEmriId, 1)).durum, 200, 'arada firmaya 1 daha gitti');
    assert.equal((await kabul([satir(11, { isEmriId: y.isEmriId, fazlaBildirimi: 2 })])).durum, 200);
    assert.deepEqual([await donen(y.isEmriId), await bildirimler(y.isEmriId)], [10, [[10, 11, 1]]]);
  });

  test('T5-T7: eşzamanlı dönüşler firmadakini bir kez sayar; onaylı ikili tek bildirim yazar; ters satır sıralı iki belge kilitlenmez', async () => {
    const e = await giden();
    const iki = await Promise.all([kabul([satir(6, { isEmriId: e.isEmriId })]), kabul([satir(6, { isEmriId: e.isEmriId })])]);
    assert.deepEqual(iki.map((x) => x.durum).sort(), [200, 409]);
    assert.deepEqual(sorulan(iki.find((x) => x.durum === 409)!).map((x) => [x.firmada, x.fazla]), [[4, 2]]);
    assert.deepEqual([await donen(e.isEmriId), await bildirimler(e.isEmriId)], [6, []]);

    const y = await giden();
    const onayli = await Promise.all([1, 2].map(() => kabul([satir(12, { isEmriId: y.isEmriId, fazlaBildirimi: 2 })])));
    assert.deepEqual(onayli.map((x) => x.durum).sort(), [200, 400], JSON.stringify(onayli.map((x) => x.govde.mesaj)));
    assert.equal(onayli.find((x) => x.durum === 400)!.govde.mesaj, FASON_DONUS_HEPSI_DONDU);
    assert.deepEqual([await donen(y.isEmriId), await bildirimler(y.isEmriId)], [10, [[10, 12, 2]]]);

    const [a, b] = [await giden(), await giden()];
    const ters = await Promise.all([kabul([satir(5, { isEmriId: a.isEmriId }), satir(5, { isEmriId: b.isEmriId })]), kabul([satir(5, { isEmriId: b.isEmriId }), satir(5, { isEmriId: a.isEmriId })])]);
    assert.deepEqual(ters.map((x) => x.durum), [200, 200], JSON.stringify(ters.map((x) => x.govde.mesaj)));
    assert.deepEqual([await donen(a.isEmriId), await donen(b.isEmriId)], [10, 10]);
  });

  // Kilitlenen işlem kendiliğinden yeniden denendiği için uçtan sıra bozukluğu görünmez; sıra burada doğrudan ölçülür.
  test('T7: iş kilitleri satır sırasından bağımsız, küçük numaradan başlar ve iş başına bir kez alınır', async () => {
    const alinan: unknown[] = [];
    const db = { sorgu: (_: string, d: unknown[]) => { alinan.push(d[1]); return Promise.resolve([]); } } as unknown as Db;
    await fasonDonusleriniKilitle(db, [30, 4, 30, 200].map((isEmriId) => satir(1, { isEmriId })) as unknown as MalKabulKomutu['satirlar']);
    assert.deepEqual(alinan, [4, 30, 200]);
  });

  test('T8, T9: bir belgede iki iş tek seferde sorulur; aynı işin iki satırı toplanır, ikinci satır firmadakini aşsa da soru çıkar', async () => {
    const [a, b] = [await giden(), await giden()];
    const satirlar = (onay: boolean) => [satir(12, { isEmriId: a.isEmriId, ...(onay ? { fazlaBildirimi: 2 } : {}) }), satir(11, { isEmriId: b.isEmriId, ...(onay ? { fazlaBildirimi: 1 } : {}) })];
    assert.deepEqual(sorulan(await kabul(satirlar(false))).map((x) => [x.satir, x.is, x.fazla]), [[0, a.isEmriId, 2], [1, b.isEmriId, 1]]);
    const yari = await kabul([satirlar(true)[0]!, satirlar(false)[1]!]);
    assert.deepEqual(sorulan(yari).map((x) => [x.is, x.fazla]), [[b.isEmriId, 1]], 'yalnız onaysız iş yeniden sorulur');
    const firma = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [b.firmaId]))!.ad;
    assert.equal(yari.govde.ayrinti!.fasonFazlasi![0]!.firmaAd, firma);
    assert.equal((await kabul(satirlar(true))).durum, 200);
    assert.deepEqual([await bildirimler(a.isEmriId), await bildirimler(b.isEmriId)], [[[10, 12, 2]], [[10, 11, 1]]]);

    for (const [bir, iki, fazla, belgeSatiri] of [[8, 4, 2, 2], [12, 3, 5, 1]] as const) {
      const e = await giden();
      assert.deepEqual(sorulan(await kabul([satir(bir, { isEmriId: e.isEmriId }), satir(iki, { isEmriId: e.isEmriId })])),
        [{ satir: 0, is: e.isEmriId, firmada: 10, girilen: bir + iki, islenecek: 10, fazla, tasinmamis: 0 }], `${String(bir)} + ${String(iki)}`);
      const c = await kabul([satir(bir, { isEmriId: e.isEmriId, fazlaBildirimi: fazla }), satir(iki, { isEmriId: e.isEmriId })]);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await donen(e.isEmriId), await bildirimler(e.isEmriId)], [10, [[10, bir + iki, fazla]]]);
      assert.equal(await say('SELECT count(*) AS n FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', c.govde.belge.id), belgeSatiri, 'stok yazmayan satır belgeye girmez');
    }
  });

  test('T11: hasarlı adet firmadaki açıktan düşer; onaydan sonra ret çıkmaz; hasar açığı tek başına aşarsa bugünkü ret', async () => {
    const e = await giden(10, 'h');
    assert.deepEqual(sorulan(await kabul([satir(12, { isEmriId: e.isEmriId, hasarAdet: 1 })])).map((x) => [x.firmada, x.girilen, x.islenecek, x.fazla]), [[10, 13, 9, 3]]);
    const c = await kabul([satir(12, { isEmriId: e.isEmriId, hasarAdet: 1, fazlaBildirimi: 3 })]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await donen(e.isEmriId), await bakiye('k.kod', 'KABUL', e.id), await bildirimler(e.isEmriId)], [9, 9, [[10, 13, 3]]]);
    assert.equal(await say('SELECT sum(hurda_adet) AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1', e.isEmriId), 1);
    const y = await giden(3, 'h');
    const asim = await kabul([satir(1, { isEmriId: y.isEmriId, hasarAdet: 3 })]);
    assert.deepEqual([asim.durum, asim.govde.mesaj], [409, 'Dönen toplam, gönderilen adedi aşar.']);
    assert.equal(asim.govde.ayrinti?.fasonFazlasi, undefined);
  });

  test('T12, T13, K1: sayaca sığıp stokta görünmeyen adet fazla değildir, ayrı sorulur ve bildirilmez; stokta çok görünen parça da sayacı aşırmaz', async () => {
    const e = await giden(0);
    await o().sahip.sorgu("UPDATE stok_bakiye b SET miktar = 8 FROM stok_konum k, stok_parti p WHERE k.id = b.konum_id AND p.id = b.parti_id AND k.tur = 'istasyon' AND p.uretim_emri_id = $1", [e.id]);
    assert.equal((await gidis(e.id, e.isEmriId, 10)).govde.tasinamayan, 2);
    assert.deepEqual(sorulan(await kabul([satir(10, { isEmriId: e.isEmriId, fazlaBildirimi: 2 })])).map((x) => [x.firmada, x.islenecek, x.fazla, x.tasinmamis]), [[10, 8, 0, 2]], 'fazla onayı bunu geçirmez');
    const ikisi = await kabul([satir(12, { isEmriId: e.isEmriId })]);
    assert.deepEqual(sorulan(ikisi).map((x) => [x.firmada, x.islenecek, x.fazla, x.tasinmamis]), [[10, 8, 2, 2]]);
    assert.match(ikisi.govde.mesaj ?? '', /2 adet fazla\. 2 adet stokta firmada görünmüyor/);
    const c = await kabul([satir(10, { isEmriId: e.isEmriId, tasinmamisOnayi: 2 })]);
    assert.deepEqual([c.durum, c.govde.fasonFazlalari?.map((x) => [x.islenecek, x.fazla, x.tasinmamis])], [200, [[8, 0, 2]]], JSON.stringify(c.govde));
    assert.deepEqual([await donen(e.isEmriId), await bildirimler(e.isEmriId)], [8, []]);

    const y = await giden();
    await o().sahip.sorgu("UPDATE stok_bakiye b SET miktar = 13 FROM stok_konum k, stok_parti p WHERE k.id = b.konum_id AND p.id = b.parti_id AND k.kod = $1 AND p.uretim_emri_id = $2", [`YLD-${String(y.firmaId)}`, y.id]);
    assert.deepEqual(sorulan(await kabul([satir(12, { isEmriId: y.isEmriId })])).map((x) => [x.firmada, x.islenecek, x.fazla]), [[10, 10, 2]]);
    assert.equal((await kabul([satir(12, { isEmriId: y.isEmriId, fazlaBildirimi: 2 })])).durum, 200);
    assert.deepEqual([await donen(y.isEmriId), await bakiye('k.kod', `YLD-${String(y.firmaId)}`, y.id)], [10, 3], 'işin olmayan parça yerinde kalır');
  });

  test('T8, T12: aynı işin iki satırı ile stokta görünmeyen adet birlikteyse sonuç tek satırınkiyle aynıdır', async () => {
    const eksikGiden = async () => {
      const e = await giden(0);
      await o().sahip.sorgu("UPDATE stok_bakiye b SET miktar = 6 FROM stok_konum k, stok_parti p WHERE k.id = b.konum_id AND p.id = b.parti_id AND k.tur = 'istasyon' AND p.uretim_emri_id = $1", [e.id]);
      assert.equal((await gidis(e.id, e.isEmriId, 10)).govde.tasinamayan, 4);
      return e;
    };
    for (const adetler of [[8, 4], [10, 2], [8, 6], [3, 2, 7]]) {
      const e = await eksikGiden();
      const toplam = adetler.reduce((t, x) => t + x, 0);
      const beklenen = [{ satir: 0, is: e.isEmriId, firmada: 10, girilen: toplam, islenecek: 6, fazla: toplam - 10, tasinmamis: 4 }];
      const satirlar = (onay: Partial<Fason>) => adetler.map((x, i) => satir(x, { isEmriId: e.isEmriId, ...(i === 0 ? onay : {}) }));
      assert.deepEqual(sorulan(await kabul([satir(toplam, { isEmriId: e.isEmriId })])), beklenen, `tek satır ${String(toplam)}`);
      assert.deepEqual(sorulan(await kabul(satirlar({}))), beklenen, adetler.join(' + '));
      const c = await kabul(satirlar({ fazlaBildirimi: toplam - 10, tasinmamisOnayi: 4 }));
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await donen(e.isEmriId), await bildirimler(e.isEmriId)], [6, [[10, toplam, toplam - 10]]], adetler.join(' + '));
    }
  });

  test('T11: önceki satır firmadakini bitirdiyse hasarlı ikinci satır parçaların döndüğünü söyler, hiçbir şey yazmaz', async () => {
    const e = await giden(10, 'h');
    const once = await iz();
    const c = await kabul([satir(10, { isEmriId: e.isEmriId }), satir(2, { isEmriId: e.isEmriId, hasarAdet: 1 })]);
    assert.deepEqual([c.durum >= 400, c.govde.mesaj?.includes(FASON_DONUS_HEPSI_DONDU)], [true, true], JSON.stringify(c.govde));
    assert.deepEqual(await iz(), once);
  });

  test('T11: önceki satır firmadakini bitirdiyse sevk kalemi taşıyan ikinci satır reddedilir; kalem kapanmış sanılmaz', async () => {
    const e = await giden();
    const once = await iz();
    const c = await kabul([satir(10, { isEmriId: e.isEmriId }), satir(2, { isEmriId: e.isEmriId, fazlaBildirimi: 2 }, undefined, { sevkKalemiId: 1 })]);
    assert.deepEqual([c.durum, c.govde.mesaj], [400, FASON_DONUS_HEPSI_DONDU], JSON.stringify(c.govde));
    assert.deepEqual(await iz(), once);
  });

  test('mal kabul düzeltmesinde eklenen fason dönüşü de fazlasını cevapta döner', async () => {
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const e = await giden();
    const { siparisSatirId } = await hizmetSiparisi(e.firmaId);
    const hizmet = await say(`SELECT c.malzeme_no AS n FROM satin_alma_siparis_satiri s JOIN satin_alma_talep_kalemi l ON l.talep_id = s.talep_id AND l.id = s.kalem_id
      JOIN satin_alma_katalog c ON c.id = l.katalog_id WHERE s.id = $1`, siparisSatirId);
    const duz = { malzemeId: hizmet, miktar: '1', siparisSatirId };
    const ilk = await kabul([duz]);
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const c = await istek<MalKabulCevabi & Red>('depo', 'POST', `/stok/mal-kabuller/${String(ilk.govde.belge.id)}/duzelt`, { satirlar: [duz, satir(12, { isEmriId: e.isEmriId, fazlaBildirimi: 2 })] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.fasonFazlalari?.map((x) => [x.satir, x.islenecek, x.fazla]), await bildirimler(e.isEmriId)], [[[1, 10, 2]], [[10, 12, 2]]]);
  });

  test('T14: başka engel varken fazla sorulmaz, önce engel söylenir', async () => {
    const e = await giden();
    const kabulKonumu = await say("SELECT id AS n FROM stok_konum WHERE kod = 'KABUL'");
    const konum = await kabul([satir(12, { isEmriId: e.isEmriId }, undefined, { konumId: kabulKonumu })]);
    assert.equal(konum.durum, 400);
    const ikinci = await kabul([satir(12, { isEmriId: e.isEmriId }), { malzemeId: urunNo, miktar: '1' }]);
    assert.equal(ikinci.durum, 400, 'fazlası olan satırdan sonraki satırın hatası da önce gelir');
    const muayene = await giden(10, 'h');
    const hasar = await kabul([satir(12, { isEmriId: e.isEmriId, hasarAdet: 1 })]);
    assert.match(hasar.govde.mesaj ?? '', /Hasar adedi yalnız kaynağında muayeneli/);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 10, bitis = now(), baslama = COALESCE(baslama, now()) WHERE id = $1", [muayene.isEmriId]);
    const bitmis = await kabul([satir(12, { isEmriId: muayene.isEmriId })]);
    assert.deepEqual([bitmis.durum, bitmis.govde.ayrinti?.fasonFazlasi], [409, undefined], JSON.stringify(bitmis.govde));
  });

  test('T15: firmadan firmaya doğrudan sevkte sonraki firmaya işlenen adet gider', async () => {
    const [a, b] = [await firmaAc(), await firmaAc()];
    const e = await emir(['m', 'h', 'f', 'm'], [a, b]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    assert.equal(sorulan(await kabul([satir(12, { isEmriId: e.adimlar[1]!, dogrudanSevk: true })]))[0]!.fazla, 2);
    const c = await kabul([satir(12, { isEmriId: e.adimlar[1]!, dogrudanSevk: true, fazlaBildirimi: 2 })]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await bakiye('k.kod', `YLD-${String(b)}`, e.id), await bakiye('k.kod', 'KABUL', e.id), await bildirimler(e.adimlar[1]!)], [10, 0, [[10, 12, 2]]]);
  });

  // 4825 ile birlikte: red parça da firmada görünen adettir. Fazla yalnız kalite ayrımından önceki toplamdan çıkar, karantinaya ya da sonraki firmaya yazılmaz.
  test('red parça ve fazla birlikte: firmadaki 10 parçanın 2 adedi red, 12 girilir; fazla 2 sorulur, onaylanınca 8 sağlam ve 2 red işlenir', async () => {
    const redYap = async (id: number, firmaId: number) => {
      const b = (await o().sahip.tek<{ konumId: number; partiId: number; statuId: number | null }>(
        `SELECT b.konum_id::int AS "konumId", b.parti_id::int AS "partiId", b.statu_id::int AS "statuId" FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
          WHERE k.kod = $1 AND p.uretim_emri_id = $2 AND b.miktar > 0`, [`YLD-${String(firmaId)}`, id]))!;
      await o().vt.tx((db) => kaliteDegistir(db, yoneticiId, { malzemeId: urunNo, ...b, kaynak: 'serbest', hedef: 'red', miktar: 2000n, uretimEmriId: id, aciklama: 'ORN kalite' }));
    };
    const yerler = async (id: number, firmaId: number) => [
      await bakiye('k.kod', `YLD-${String(firmaId)}`, id), await bakiye('k.tur', 'karantina', id, 'red'), await bakiye('k.tur', 'karantina', id, 'karar_bekliyor'), await bakiye('k.kod', 'KABUL', id, 'serbest'),
    ];
    for (const [tur, adetler] of [['f', [12]], ['f', [8, 4]], ['h', [12]], ['h', [8, 4]]] as const) {
      const e = await giden(10, tur);
      await redYap(e.id, e.firmaId);
      const once = await iz();
      const govde = (fazla?: number) => adetler.map((n, i) => satir(n, { isEmriId: e.isEmriId, ...(fazla !== undefined && i === adetler.length - 1 ? { fazlaBildirimi: fazla } : {}) }));
      assert.deepEqual(sorulan(await kabul(govde())), [{ satir: 0, is: e.isEmriId, firmada: 10, girilen: 12, islenecek: 10, fazla: 2, tasinmamis: 0 }]);
      assert.deepEqual(await iz(), once);
      const c = await kabul(govde(2));
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      // Kontrolsüz dönüşün ilk satırı sağlamları alır; red parça o anda firmada görünür, ikinci satırla döner.
      assert.deepEqual(c.govde.uyarilar, [...(tur === 'h' && adetler.length === 2 ? [fasondaRedVar(2)] : []), fasonRedDondu(2, false)], `${tur} ${String(adetler)}`);
      assert.deepEqual([await yerler(e.id, e.firmaId), await donen(e.isEmriId), await bildirimler(e.isEmriId)], [tur === 'f' ? [0, 2, 8, 0] : [0, 2, 0, 8], 10, [[10, 12, 2]]], `${tur} ${String(adetler)}`);
    }
    const [a, b] = [await firmaAc(), await firmaAc()];
    const e = await emir(['m', 'h', 'f', 'm'], [a, b]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    await redYap(e.id, a);
    const c = await kabul([satir(12, { isEmriId: e.adimlar[1]!, dogrudanSevk: true, fazlaBildirimi: 2 })]);
    assert.deepEqual([c.durum, c.govde.uyarilar], [200, [fasonRedDondu(2, true)]], JSON.stringify(c.govde));
    assert.deepEqual([await yerler(e.id, a), await bakiye('k.kod', `YLD-${String(b)}`, e.id), await donen(e.adimlar[1]!), await bildirimler(e.adimlar[1]!)], [[0, 2, 0, 0], 8, 10, [[10, 12, 2]]]);
  });

  test('T20: aynı istek kimliği iki kez gelirse tek belge ve tek bildirim', async () => {
    const e = await giden();
    const kimlik = randomUUID();
    const bir = await kabul([satir(12, { isEmriId: e.isEmriId, fazlaBildirimi: 2 })], kimlik);
    const iki = await kabul([satir(12, { isEmriId: e.isEmriId, fazlaBildirimi: 2 })], kimlik);
    assert.deepEqual([bir.durum, iki.durum, iki.govde.belge.id], [200, 200, bir.govde.belge.id]);
    assert.deepEqual([await donen(e.isEmriId), (await bildirimler(e.isEmriId)).length], [10, 1]);
  });

  test('bildirim defteri: fark tutmayan ve aynı satıra ikinci bildirim reddedilir; kayıt değişmez, silinmez, boşaltılmaz', async () => {
    const e = await giden();
    const ekle = (satirId: number, firmada: number, girilen: number, fazla: number) => o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_fason_fazla_bildirimi (is_emri_id, mal_kabul_satiri_id, firmada_adet, girilen_adet, fazla_adet, kisi_id, zaman) VALUES ($1, $2, $3, $4, $5, $6, now())`,
      [e.isEmriId, satirId, firmada, girilen, fazla, yoneticiId]);
    await assert.rejects(ekle(990001, 10, 12, 3), /fason_fazla_bildirimi_fark/);
    await assert.rejects(ekle(990001, 10, 10, 0), /fason_fazla_bildirimi_fark/);
    await ekle(990001, 10, 12, 2);
    await assert.rejects(ekle(990001, 10, 11, 1), /fason_fazla_bildirimi_satir_tek/);
    for (const sql of ['UPDATE uretim_emirleri_fason_fazla_bildirimi SET fazla_adet = 1', 'DELETE FROM uretim_emirleri_fason_fazla_bildirimi', 'TRUNCATE uretim_emirleri_fason_fazla_bildirimi CASCADE']) {
      await assert.rejects(o().sahip.sorgu(sql), /yalnız ekleme/, sql);
    }
  });

  async function hizmetSiparisi(firmaId: number): Promise<{ siparisSatirId: number; kutu: number }> {
    sayac += 1;
    const sh = o().sahip;
    const hizmet = (await sh.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, 'hizmet', 'SK-DNM-', $2, 'aktif', $3, $4, $4, 'alinan') RETURNING no`,
      [`sk-dnm-h${sayac}`, 100 + sayac, JSON.stringify({ id: `sk-dnm-h${sayac}`, com: { ad: 'Deneme kaplama' } }), yoneticiId]))!.no;
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 96000 + sayac, yoneticiId]);
    await sh.sorgu("INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)", [katalog, hizmet]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const siparisSatirId = (await sh.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, kl]))!.id;
    const kutu = (await sh.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'fason' AND firma_id = $1", [firmaId]))?.id ?? (await sh.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, $1, 'fason', $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`FSN-${String(firmaId)}`, firmaId]))!.id;
    return { siparisSatirId, kutu };
  }
});
