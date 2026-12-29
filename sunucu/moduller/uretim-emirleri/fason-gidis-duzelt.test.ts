import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { FasonIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { FASON_TERS_HEDEF_FIRMA, FASON_TERS_LOT_YOK } from '../stok/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, testAcilisKontrolModeli, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { adimDurumu } from './adim-durumu.ts';
import { FASON_TERS_YETKI, KALEM_CIKMIS_UYARISI } from './fason-gidis-duzelt.ts';
import { FASON_TERS_DIS_ISLEM, FASON_TERS_FAZLA_DEGIL, FASON_TERS_GIDIS_DEGIL, FASON_TERS_TERSE, KAPANIS_KILITLI, fasonTersAsimi } from './kurallar.ts';
import * as s from './sorgular.ts';
import { fasondaKalanlar } from './sorgular/arsiv/sorgular.ts';

// Parça istasyondan firmanın Yolda konumuna giden (eski kontrol modelli) emir: gidişin stok taşıması istasyon > Yolda'dır.
testAcilisKontrolModeli('eski');

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface DuzeltCevabi { tersHareketId: number; net: number; uyarilar: string[]; mesaj?: string; kod?: string; alan?: string; hatalar?: unknown }

// 4410: fazla yazılmış fason gidişi eksi adetli ters satırla düzeltilir; sayaç, stok, sevkiyat kalemi ve karne tek işlemde.
describe('fason gidiş düzeltmesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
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

  async function makineKur(): Promise<{ makineId: number; konumId: number | null }> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`GDM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`GDI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`GDK${sayac}`, 'Tezgah', ist?.id]);
    if (!m) throw new Error('makine kurulamadı');
    return { makineId: m.id, konumId: null };
  }
  async function firmaKur(noktali: boolean): Promise<number> {
    sayac += 1;
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason ${sayac}`, yoneticiId]))!.id;
    if (noktali) {
      await o().sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2)", [`Fason Noktası ${sayac}`, firmaId]);
    }
    return firmaId;
  }
  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak']): IsEmriGirdisi => ({
    bilesenler: [], sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak,
    ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
    terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const terminal = (id: number, komut: 'baslat' | 'bitir' | 'sayim', govde?: unknown) => o().vt.tx((db) => {
    const k = kullanicilar.get('operator')!;
    if (komut === 'baslat') return emirBaslat(db, k, id);
    if (komut === 'bitir') return emirBitir(db, k, id, undefined);
    return emirSayim(db, k, id, sayimGovdesi.parse(govde));
  });

  // Önceki adımda 9 adet sayılmış ve istasyona girmiş, fason adımı bekleyen emir.
  async function fasonluEmir(firmaId: number, kaynakta = false): Promise<{ id: number; fasonIsEmriId: number; istasyon: number }> {
    const m1 = await makineKur();
    const m3 = await makineKur();
    const fasonAdim = kaynakta ? { ...adim(2, { tur: 'fason', id: firmaId }), kontrolTuru: 'kaynakta' as const, muayeneSuresiSaat: 1 } : adim(2, { tur: 'fason', id: firmaId });
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      projeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
      isEmirleri: [adim(1, { tur: 'makine', id: m1.makineId }), fasonAdim, adim(3, { tur: 'makine', id: m3.makineId })],
    }));
    await terminal(id, 'baslat');
    await terminal(id, 'sayim', { tur: 'saglam', adet: 9 });
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    await terminal(id, 'bitir');
    const istasyon = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1.makineId]))!.id;
    const giris = await istek('mudur', 'POST', '/stok/uretim-girisi', { uretimEmriId: id, malzemeId: urunNo, miktar: '9', konumId: istasyon });
    assert.equal(giris.durum, 200, JSON.stringify(giris.govde));
    return { id, fasonIsEmriId: isEmriIdleri[1]!, istasyon };
  }
  const gonder = async (e: { id: number; fasonIsEmriId: number }, adet: number): Promise<number> => {
    const c = await istek<{ hareketId: number }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.hareketId;
  };
  const duzelt = (ad: string, e: { id: number; fasonIsEmriId: number }, hareketId: number, govde: Record<string, unknown>, kimlik?: string) =>
    istek<DuzeltCevabi>(ad, 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis/${String(hareketId)}/duzelt`,
      { gerekce: 'Fazla yazıldı', ...govde }, kimlik);
  // Emrin partisinin konumdaki bakiyesi (adet).
  const bakiye = async (konum: string | number, emirId: number): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE ${typeof konum === 'number' ? 'k.id' : 'k.kod'} = $1 AND p.uretim_emri_id = $2`, [konum, emirId]))!.m);
  const net = async (isEmriId: number): Promise<number> => (await o().sahip.tek<{ n: number }>(
    "SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [isEmriId]))!.n;
  const tersSayisi = async (gidisId: number): Promise<number> => (await o().sahip.tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM uretim_emirleri_fason_hareketi WHERE ters_hareket_id = $1', [gidisId]))!.n;
  const kalem = (gidisId: number) => o().sahip.tek<{ id: number; adet: string; kaldirildi: string | null; isId: number | null }>(
    `SELECT id, adet::int::text AS adet, kaldirildi::text AS kaldirildi, is_id AS "isId" FROM sevkiyat_bekleyen WHERE fason_hareket_id = $1 AND kaynak = 'fason'`, [gidisId]);
  const yld = (firmaId: number) => `YLD-${String(firmaId)}`;
  const fsn = (firmaId: number) => `FSN-${String(firmaId)}`;

  before(async () => {
    ortam = await testVeritabaniKur('uretim_emirleri_fason_gidis_duzelt');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('GD.FASON', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    // Fason gidişi ve stok geri alma yetkisi olan, eksi onayı olmayan rol (yerleşik rollerde bu birleşim yok).
    const dar = (await ortam.sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('gd_duzeltici', 'Deneme düzeltici') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest(ARRAY['uretim-emirleri.fason', 'stok.geri-al', 'sayfa.uretim-emirleri'])", [dar]);
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['depo', 'depo'], ['mudur', 'mudur'], ['duzeltici', 'gd_duzeltici'], ['kalite', 'kalite']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('GD-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GD-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('gd-dnm-1', 'mamul', 'GD-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'gd-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
  });
  after(async () => { await ortam?.kaldir(); });

  test('sağlam düzeltme: sayaç net, fazlası Yolda\'dan önceki istasyona döner, kalem net adede iner; ikinci düzeltme sıfıra indirir ve kalemi kaldırır', async () => {
    const firmaId = await firmaKur(true);
    const e = await fasonluEmir(firmaId);
    const gidis = await gonder(e, 6);
    assert.deepEqual([await bakiye(e.istasyon, e.id), await bakiye(yld(firmaId), e.id)], [3, 6]);
    assert.equal((await kalem(gidis))?.adet, '6');
    const etiket = await o().sahip.tek<{ a: string }>("SELECT aciklama AS a FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'transfer' ORDER BY id DESC LIMIT 1", [e.id]);
    assert.match(etiket!.a, new RegExp(`· gidis ${String(gidis)}$`), 'gidişin taşıması kimliğiyle etiketli (Risk k3)');

    const c = await duzelt('mudur', e, gidis, { dogruAdet: 4 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.net, c.govde.uyarilar], [4, []]);
    assert.equal(await net(e.fasonIsEmriId), 4);
    assert.deepEqual([await bakiye(e.istasyon, e.id), await bakiye(yld(firmaId), e.id)], [5, 4]);
    assert.equal((await kalem(gidis))?.adet, '4', 'çıkmamış kalem net adede iner');
    const ters = await o().sahip.tek<{ adet: number; yon: string; gerekce: string; bag: number }>(
      'SELECT adet, yon, gerekce, ters_hareket_id AS bag FROM uretim_emirleri_fason_hareketi WHERE id = $1', [c.govde.tersHareketId]);
    assert.deepEqual(ters, { adet: -2, yon: 'gidis', gerekce: 'Fazla yazıldı', bag: gidis });
    const isler = await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?isEmriId=${String(e.fasonIsEmriId)}`);
    assert.equal(isler.govde.isler[0]?.gonderilen, 4, 'Dış operasyonlar net gönderileni okur');
    const ayrinti = await istek<{ emir: { isEmirleri: { id: number; fason?: { hareketler: { id: number; adet: number; tersHareketId?: number | null; gerekce?: string | null }[] } | null }[] } }>(
      'mudur', 'GET', `/adimli-emirler/${String(e.id)}`);
    assert.equal(ayrinti.durum, 200, JSON.stringify(ayrinti.govde));
    const satirlar = ayrinti.govde.emir.isEmirleri.find((i) => i.id === e.fasonIsEmriId)?.fason?.hareketler ?? [];
    assert.deepEqual(satirlar.filter((h) => h.tersHareketId != null).map((h) => [h.adet, h.tersHareketId, h.gerekce]), [[-2, gidis, 'Fazla yazıldı']]);

    // Tersin tersi ve kayıtlıdan büyük/eşit doğru adet reddedilir; yazma olmaz.
    const terse = await duzelt('mudur', e, c.govde.tersHareketId, { dogruAdet: 0 });
    assert.deepEqual([terse.durum, terse.govde.mesaj], [409, FASON_TERS_TERSE]);
    const fazla = await duzelt('mudur', e, gidis, { dogruAdet: 4 });
    assert.deepEqual([fazla.durum, fazla.govde.mesaj], [400, FASON_TERS_FAZLA_DEGIL]);

    const sifir = await duzelt('mudur', e, gidis, { dogruAdet: 0 });
    assert.equal(sifir.durum, 200, JSON.stringify(sifir.govde));
    assert.deepEqual([await net(e.fasonIsEmriId), await bakiye(e.istasyon, e.id), await bakiye(yld(firmaId), e.id)], [0, 9, 0]);
    assert.notEqual((await kalem(gidis))?.kaldirildi ?? null, null, 'net 0: kalem kalkar');
    assert.equal(await tersSayisi(gidis), 2);
    // Ters satır yalnız eklenir.
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emirleri_fason_hareketi SET adet = -1 WHERE id = $1', [c.govde.tersHareketId]));
  });

  test('kalem çıkmışsa parça firmanın fason konumundan döner, kalem adedi kalır ve uyarı döner; çıkış geri alınınca net adet taşınır', async () => {
    // Bildirim türleri anahtarlıdır (varsayılan kapalı); deneme türü açar.
    await o().sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('uretim-emirleri.fason-gidis-duzeltildi', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
    const firmaId = await firmaKur(false);
    const e = await fasonluEmir(firmaId);
    const b = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(e.fasonIsEmriId)}`], tasima: 'firma' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const kalemId = b.govde.kalemIdleri[0]!;
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${String(kalemId)}/cikis`)).durum, 200);
    const gidis = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [e.fasonIsEmriId]))!.id;
    assert.equal(await bakiye(fsn(firmaId), e.id), 9);
    const c = await duzelt('mudur', e, gidis, { dogruAdet: 7 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(c.govde.uyarilar, [KALEM_CIKMIS_UYARISI]);
    assert.deepEqual([await bakiye(fsn(firmaId), e.id), await bakiye(e.istasyon, e.id)], [7, 2]);
    assert.equal((await kalem(gidis))?.adet, '9', 'çıkmış kaleme dokunulmaz');
    const bildirim = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'uretim-emirleri.fason-gidis-duzeltildi'");
    assert.ok((bildirim?.n ?? 0) >= 1, 'sevkiyata bildirim');
    const geri = await istek('mudur', 'POST', `/stok/depo-sevk/${String(kalemId)}/geri-al`);
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual([await bakiye(fsn(firmaId), e.id), await bakiye(yld(firmaId), e.id)], [0, 7], 'geri alma net adedi Yolda\'ya taşır');
  });

  test('yetki: gidiş yetkisi tek başına yetmez (403, yazma yok); eksi onayı yalnız stok.eksi-onayla ile', async () => {
    const firmaId = await firmaKur(false);
    const e = await fasonluEmir(firmaId);
    const gidis = await gonder(e, 6);
    for (const ad of ['depo', 'operator']) {
      const r = await duzelt(ad, e, gidis, { dogruAdet: 4 });
      assert.equal(r.durum, 403, ad);
    }
    assert.equal((await duzelt('depo', e, gidis, { dogruAdet: 4 })).govde.mesaj, FASON_TERS_YETKI);
    assert.equal(await tersSayisi(gidis), 0);
    // Firmada lotta yalnız 1 adet kaldı: eksi onayı gerekir; onaysız ret atomiktir (ters satır, kalem ve stok değişmez).
    await o().sahip.sorgu(
      `UPDATE stok_bakiye b SET miktar = 1 FROM stok_konum k, stok_parti p WHERE k.id = b.konum_id AND p.id = b.parti_id AND k.kod = $1 AND p.uretim_emri_id = $2`, [yld(firmaId), e.id]);
    const onaysiz = await duzelt('duzeltici', e, gidis, { dogruAdet: 3 });
    assert.deepEqual([onaysiz.durum, onaysiz.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(onaysiz.govde));
    assert.deepEqual([await tersSayisi(gidis), await net(e.fasonIsEmriId), await bakiye(yld(firmaId), e.id)], [0, 6, 1]);
    assert.equal((await duzelt('duzeltici', e, gidis, { dogruAdet: 3, eksiOnay: true })).durum, 403);
    const onayli = await duzelt('mudur', e, gidis, { dogruAdet: 3, eksiOnay: true });
    assert.equal(onayli.durum, 200, JSON.stringify(onayli.govde));
    assert.deepEqual([await bakiye(yld(firmaId), e.id), await bakiye(e.istasyon, e.id)], [-2, 6]);
    const iz = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND onayli_eksi", [e.id]);
    assert.equal(iz?.n, 1, 'onaylı eksi izi kalır');
  });

  test('sınır: düşülen firmadaki açığı aşamaz (409); doğru adet, neden ve hedef alan hatası; kapanmış emir ve başka iş emri reddedilir', async () => {
    const firmaId = await firmaKur(false);
    const e = await fasonluEmir(firmaId);
    const gidis = await gonder(e, 6);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman) VALUES ($1, 'donus', 5, 0, $2, now())", [e.fasonIsEmriId, yoneticiId]);
    const asim = await duzelt('mudur', e, gidis, { dogruAdet: 0 });
    assert.deepEqual([asim.durum, asim.govde.mesaj], [409, fasonTersAsimi(1, 1)]);
    assert.equal(await tersSayisi(gidis), 0);
    for (const govde of [{ dogruAdet: 5, gerekce: '' }, { dogruAdet: 5, gerekce: 'ab' }, { dogruAdet: 5, gerekce: 'x'.repeat(201) }, { gerekce: 'Fazla yazıldı' }, { dogruAdet: -1 }]) {
      const r = await duzelt('mudur', e, gidis, govde);
      assert.equal(r.durum, 400, JSON.stringify(govde));
    }
    const firmaKonumu = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE kod = $1', [yld(firmaId)]))!.id;
    const hedef = await duzelt('mudur', e, gidis, { dogruAdet: 5, hedefKonumId: firmaKonumu });
    assert.deepEqual([hedef.durum, hedef.govde.mesaj], [400, FASON_TERS_HEDEF_FIRMA]);
    // Seçilen hedef: parça o konuma döner.
    const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const secilen = await duzelt('mudur', e, gidis, { dogruAdet: 5, hedefKonumId: kabul });
    assert.equal(secilen.durum, 200, JSON.stringify(secilen.govde));
    assert.deepEqual([await bakiye(kabul, e.id), await bakiye(e.istasyon, e.id)], [1, 3]);

    const e2 = await fasonluEmir(firmaId);
    const gidis2 = await gonder(e2, 4);
    const baska = await duzelt('mudur', e, gidis2, { dogruAdet: 1 });
    assert.deepEqual([baska.durum, baska.govde.mesaj], [409, FASON_TERS_GIDIS_DEGIL]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())", [e2.id]);
    const kapali = await duzelt('mudur', e2, gidis2, { dogruAdet: 1 });
    assert.deepEqual([kapali.durum, kapali.govde.mesaj], [409, KAPANIS_KILITLI]);
  });

  test('Risk k3: firmada iki lot varken yalnız gidişin lotu döner; etiketsiz eski gidiş işlem kimliğiyle eşlenir, eşlenmezse 409', async () => {
    const firmaId = await firmaKur(false);
    const e1 = await fasonluEmir(firmaId);
    const e2 = await fasonluEmir(firmaId);
    const g1 = await gonder(e1, 6);
    await gonder(e2, 5);
    assert.deepEqual([await bakiye(yld(firmaId), e1.id), await bakiye(yld(firmaId), e2.id)], [6, 5]);
    // Eski gidiş: D1'den önceki gidiş taşıması etiketsizdir. Defter satırı değişmez; etiketsiz satır aynı işlemde yazılmış gibi kurulur.
    const etiketsiz = async (gidisId: number): Promise<void> => {
      await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
      try {
        await o().sahip.sorgu(
          "UPDATE stok_hareketi SET aciklama = regexp_replace(aciklama, ' · gidis [0-9]+$', '') WHERE aciklama LIKE '%· gidis ' || $1::text", [String(gidisId)]);
      } finally {
        await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
      }
    };
    await etiketsiz(g1);
    const c = await duzelt('mudur', e1, g1, { dogruAdet: 4 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await bakiye(yld(firmaId), e1.id), await bakiye(e1.istasyon, e1.id), await bakiye(yld(firmaId), e2.id)], [4, 5, 5], 'başka emrin lotu yerinde');
    // Eşlenemeyen eski gidiş: taşımanın işlem kimliği gidişinkiyle aynı değil; firmada parça varken başka lot dönmez.
    const e3 = await fasonluEmir(firmaId);
    const g3 = await gonder(e3, 3);
    await etiketsiz(g3);
    await o().sahip.sorgu('ALTER TABLE stok_hareket_fisi DISABLE TRIGGER stok_hareket_fisi_degismez');
    try {
      await o().sahip.sorgu(
        `UPDATE stok_hareket_fisi f SET islem_kimligi = (f.islem_kimligi::text::bigint + 1000000)::text::xid8 FROM stok_hareket_fisi_satiri hs JOIN stok_hareketi h ON h.id = hs.hareket_id
          WHERE hs.fis_id = f.id AND h.uretim_emri_id = $1 AND h.tur = 'transfer'`, [e3.id]);
    } finally {
      await o().sahip.sorgu('ALTER TABLE stok_hareket_fisi ENABLE TRIGGER stok_hareket_fisi_degismez');
    }
    const lotsuz = await duzelt('mudur', e3, g3, { dogruAdet: 1 });
    assert.deepEqual([lotsuz.durum, lotsuz.govde.mesaj], [409, FASON_TERS_LOT_YOK]);
    assert.equal(await tersSayisi(g3), 0);
  });

  test('Risk k2: aynı gidişe aynı anda iki düzeltme sırayla yazılır; düzeltme ve dönüş aynı anda gelince açık eksiye inmez', async () => {
    const firmaId = await firmaKur(false);
    const e = await fasonluEmir(firmaId);
    const gidis = await gonder(e, 6);
    const iki = await Promise.all([duzelt('mudur', e, gidis, { dogruAdet: 0 }), duzelt('mudur', e, gidis, { dogruAdet: 0 })]);
    assert.deepEqual(iki.map((r) => r.durum).sort(), [200, 400], JSON.stringify(iki.map((r) => r.govde)));
    assert.deepEqual([await net(e.fasonIsEmriId), await bakiye(e.istasyon, e.id), await bakiye(yld(firmaId), e.id)], [0, 9, 0]);

    const e2 = await fasonluEmir(firmaId);
    const g2 = await gonder(e2, 6);
    const donus = () => istek<{ mesaj?: string }>('mudur', 'POST', `/adimli-emirler/${String(e2.id)}/is-emirleri/${String(e2.fasonIsEmriId)}/fason-donus`, { saglamAdet: 0, hurdaAdet: 6 });
    const yaris = await Promise.all([duzelt('mudur', e2, g2, { dogruAdet: 0 }), donus()]);
    assert.equal(yaris.filter((r) => r.durum === 200).length, 1, JSON.stringify(yaris.map((r) => [r.durum, r.govde])));
    const sayac2 = await o().sahip.tek<{ giden: number; donen: number }>(
      `SELECT COALESCE(sum(adet) FILTER (WHERE yon = 'gidis'), 0)::int AS giden, COALESCE(sum(adet + COALESCE(hurda_adet, 0)) FILTER (WHERE yon = 'donus'), 0)::int AS donen
         FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1`, [e2.fasonIsEmriId]);
    assert.ok(sayac2!.giden - sayac2!.donen >= 0, JSON.stringify(sayac2));
  });

  test('okuyucular net adedi verir: Dış operasyonlar, emir ayrıntısı, akış geçmişi, arşiv açığı, üst kayıt fasonda, adım durumu', async () => {
    const firmaId = await firmaKur(false);
    const e = await fasonluEmir(firmaId);
    const gidis = await gonder(e, 6);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman) VALUES ($1, 'donus', 1, 0, $2, now())", [e.fasonIsEmriId, yoneticiId]);
    assert.equal((await duzelt('mudur', e, gidis, { dogruAdet: 4 })).durum, 200);
    const okuyucular = async () => {
      const isler = (await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?isEmriId=${String(e.fasonIsEmriId)}`)).govde.isler[0]?.gonderilen ?? null;
      const ayrinti = (await istek<{ emir: { isEmirleri: { id: number; fason?: { gonderilen: number } | null }[] } }>('mudur', 'GET', `/adimli-emirler/${String(e.id)}`))
        .govde.emir.isEmirleri.find((i) => i.id === e.fasonIsEmriId)?.fason?.gonderilen ?? null;
      return o().vt.tx(async (db) => ({
        isler, ayrinti,
        gecmis: (await s.fasonGecmisiGetir(db, { firmaId, malzemeNo: null, sonGun: null })).find((x) => x.isEmriId === e.fasonIsEmriId)?.adet ?? null,
        arsiv: (await fasondaKalanlar(db, e.id)).find((x) => x.isEmriId === e.fasonIsEmriId)?.adet ?? 0,
        ustFasonda: (await s.malzemelerinAcikEmirleriGetir(db, [urunNo])).find((x) => x.id === e.id)?.fasonda ?? null,
        // Adım durumunun "fasonda" girdisi (adim-durumu.ts): gidiş eksi dönüş; çalışan adımda statü "üretimde" öne geçtiği için girdi ölçülür.
        adimFasonda: (await s.akisFasonGetir(db, e.id)).filter((h) => h.isEmriId === e.fasonIsEmriId).reduce((n, h) => n + (h.yon === 'gidis' ? h.adet : -h.adet), 0),
        adim: (await adimDurumu(db, e.id)).adimlar.some((i) => i.isEmriId === e.fasonIsEmriId),
      }));
    };
    assert.deepEqual(await okuyucular(), { isler: 4, ayrinti: 4, gecmis: 4, arsiv: 3, ustFasonda: true, adimFasonda: 3, adim: true });
    assert.equal((await duzelt('mudur', e, gidis, { dogruAdet: 1 })).durum, 200);
    assert.deepEqual(await okuyucular(), { isler: 1, ayrinti: 1, gecmis: 1, arsiv: 0, ustFasonda: false, adimFasonda: 0, adim: true });
  });

  test('dış işlem emri gidişi buradan düzeltilmez (409, yazma yok)', async () => {
    const firmaId = await firmaKur(false);
    const e = await fasonluEmir(firmaId);
    const die = (await o().sahip.tek<{ id: number }>(`INSERT INTO uretim_emirleri_dis_islem_emri (no, parti_id, acilis, olusturan_kisi_id, malzeme_no, adet, operasyon_tipi_id)
       VALUES ('DIE-GD-1', 1, 'elle', $1, $2, 5, $3) RETURNING id`, [yoneticiId, urunNo, tipId]))!.id;
    const gidis = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_fason_hareketi (die_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 5, $2, now()) RETURNING id", [die, yoneticiId]))!.id;
    const r = await duzelt('mudur', e, gidis, { dogruAdet: 2 });
    assert.deepEqual([r.durum, r.govde.mesaj], [409, FASON_TERS_DIS_ISLEM]);
    assert.equal(await tersSayisi(gidis), 0);
  });

  test('tamamı düzeltilince kaynağında muayene görevi "parça gitmedi" notuyla tazelenir; operasyon başlamamış olur, yeniden gönderilince eskisi gibi sürer', async () => {
    const firmaId = await firmaKur(false);
    const e = await fasonluEmir(firmaId, true);
    const gidis = await gonder(e, 6);
    const gorev = () => o().sahip.sorgu<{ metin: string; yapildi: string | null }>(
      "SELECT metin, yapildi::text FROM bildirim_kaydi WHERE tur = 'uretim-emirleri.kaynakta-muayene-bekliyor' AND kisi_id = $1 ORDER BY id", [kullanicilar.get('kalite')!.id]);
    assert.equal((await gorev()).length, 1, 'gidiş muayene görevi açar');
    const durumlar = () => o().sahip.sorgu<{ id: number; durum: string }>('SELECT id, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.id]);
    const once = await durumlar();
    assert.equal((await duzelt('mudur', e, gidis, { dogruAdet: 2 })).durum, 200);
    assert.deepEqual(await durumlar(), once, 'kısmi düzeltmede adım durumları değişmez');
    assert.match((await gorev())[0]!.metin, /6 adet firmaya gitti/, 'kısmi düzeltmede görev değişmez');
    assert.equal((await duzelt('mudur', e, gidis, { dogruAdet: 0 })).durum, 200);
    const son = await gorev();
    assert.deepEqual([son.length, son[0]!.metin, son[0]!.yapildi], [1, 'Parça gitmedi: gidiş düzeltildi, firmada bu adımın parçası yok.', null]);
    assert.deepEqual(await durumlar(), once.map((d) => (d.id === e.fasonIsEmriId ? { ...d, durum: 'bekliyor' } : d)));
    await gonder(e, 6);
    assert.deepEqual(await durumlar(), once);
    assert.match((await gorev()).at(-1)!.metin, /6 adet firmaya gitti/);
  });

  test('Risk k2: düzeltme ve depo çıkışı aynı anda: firmadaki parça net adede eşit, çıkmış kalemin adedi değişmez', async () => {
    const firmaId = await firmaKur(false);
    const e = await fasonluEmir(firmaId);
    const gidis = await gonder(e, 6);
    const k = (await kalem(gidis))!;
    assert.equal(k.isId, null);
    const [ters, cikis] = await Promise.all([duzelt('mudur', e, gidis, { dogruAdet: 2 }), istek<{ mesaj?: string }>('mudur', 'POST', `/stok/depo-sevk/${String(k.id)}/cikis`)]);
    assert.equal(ters.durum, 200, JSON.stringify(ters.govde));
    assert.ok(cikis.durum < 500, JSON.stringify(cikis.govde));
    assert.equal(await net(e.fasonIsEmriId), 2);
    assert.equal(await bakiye(yld(firmaId), e.id) + await bakiye(fsn(firmaId), e.id), 2, 'firmada net adet kalır');
    assert.equal(await bakiye(e.istasyon, e.id), 7);
    const sonra = await o().sahip.tek<{ adet: string; depo: boolean }>('SELECT adet::int::text AS adet, depo_zamani IS NOT NULL AS depo FROM sevkiyat_bekleyen WHERE id = $1', [k.id]);
    if (cikis.durum === 200 && ters.govde.uyarilar.includes(KALEM_CIKMIS_UYARISI)) assert.deepEqual(sonra, { adet: '6', depo: true }, 'önce çıktı: kalem eski adette');
    else assert.equal(sonra?.adet, '2', 'önce düzeltildi: kalem net adette');
  });

  test('tekrar: aynı istek kimliği ikinci kez ters yazmaz; ters olay fason hareketi olayını çağırmaz (yeni kalem yok)', async () => {
    const firmaId = await firmaKur(true);
    const e = await fasonluEmir(firmaId);
    const gidis = await gonder(e, 6);
    const kimlik = randomUUID();
    const ilk = await duzelt('mudur', e, gidis, { dogruAdet: 5 }, kimlik);
    const ikinci = await duzelt('mudur', e, gidis, { dogruAdet: 5 }, kimlik);
    assert.deepEqual([ilk.durum, ikinci.durum, ikinci.govde.tersHareketId], [200, 200, ilk.govde.tersHareketId]);
    assert.equal(await tersSayisi(gidis), 1);
    const kalemler = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND kaynak = 'fason'", [e.id]);
    assert.equal(kalemler?.n, 1, 'ters için sevkiyat kalemi açılmaz');
  });

  test('göç kısıtları: eksi adet yalnız ters gidişte; ters satır gerekçeli, dış işlem ve dönüş olamaz', async () => {
    const firmaId = await firmaKur(false);
    const e = await fasonluEmir(firmaId);
    const gidis = await gonder(e, 6);
    const kisit = (ad: string) => (h: unknown) => (h as { constraint?: string }).constraint === ad;
    const ekle = (yon: string, adet: number, ters: number | null, gerekce: string | null, hurda: number | null = null) => o().sahip.sorgu(
      'INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman, ters_hareket_id, gerekce) VALUES ($1, $2, $3, $4, $5, now(), $6, $7)',
      [e.fasonIsEmriId, yon, adet, hurda, yoneticiId, ters, gerekce]);
    await assert.rejects(ekle('gidis', -1, null, null), kisit('uretim_emirleri_fason_hareketi_adet'));
    await assert.rejects(ekle('donus', -1, gidis, 'Fazla yazıldı'), kisit('uretim_emirleri_fason_hareketi_adet'));
    await assert.rejects(ekle('gidis', -1, gidis, null), kisit('uretim_emirleri_fason_hareketi_adet'));
    await assert.rejects(ekle('gidis', -1, gidis, 'ab'), kisit('uretim_emirleri_fason_hareketi_ters_gidis'));
    await assert.rejects(ekle('gidis', 1, gidis, 'Fazla yazıldı'), kisit('uretim_emirleri_fason_hareketi_bos_degil'));
    await assert.rejects(ekle('gidis', 1, null, 'Fazla yazıldı'), kisit('uretim_emirleri_fason_hareketi_gerekce_terste'));
    await ekle('gidis', -1, gidis, 'Fazla yazıldı');
    assert.equal(await net(e.fasonIsEmriId), 5);
    await assert.rejects(o().sahip.sorgu('DELETE FROM uretim_emirleri_fason_hareketi WHERE ters_hareket_id = $1', [gidis]));
  });

});
