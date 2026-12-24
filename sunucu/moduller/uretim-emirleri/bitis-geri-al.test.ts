import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { adimYenidenAcildiDinle, emirBaslat, emirBitir, emirDevam, emirDurdur, emirDuraklat, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from './disari.ts';
import { GERI_AL_AYIRMA_KALKTI, GERI_AL_BITMEDI, GERI_AL_ELLE_KAPANDI, GERI_AL_EMIR_KAPALI, GERI_AL_KAPANIS_ONAYLI, KAPANIS_EMIR_ACIK, KAPSAM_DISI, KONTROL_ADIMI_KALITEDEN, TERMINAL_FASON, bitisiGeriAlIhlali, geriAlKontrolBitti, geriAlSonrakiBitti, geriAlTamam, geriAlTelafi } from './kurallar.ts';
import { kapanisOnayla, kapanislar } from './kapanis.ts';
import { partilereDagit } from './is-emri-servis.ts';
import { bitisiGeriAl, isEmriSureOzeti, smartesKaynagiyla } from './servis.ts';
import { acikDuruslar, adimCalismaSahibi } from './sorgular.ts';
import type { IsEmriGirdisi } from './disari.ts';

// 4695 D2 (kullanıcı 22.12): eksik adetle bitirilmiş adıma devam edilir. Adlar uydurmadır.
describe('uretim-emirleri bitişi geri alma (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;
  let planlama: Kullanici;
  let operator: Kullanici;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);

  async function kisi(kullaniciAdi: string, rolKodu: string): Promise<Kullanici> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    return k;
  }

  async function makine(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`BGA${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`BGAI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`BGAM${sayac}`, 'Tezgah', ist]))!.id;
  }

  // OP20, OP10'u bekler (öncül listesiyle): OP10'un kaybı OP20'ye geçer.
  const adim = (sira: number, makineId: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    onculler: sira === 1 ? [] : [{ opNo: (sira - 1) * 10, tur: 'bekleyen', devirAdedi: null }],
  });

  before(async () => {
    ortam = await testVeritabaniKur('ue_bitis_geri_al');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.BGA', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    planlama = await kisi('planlama_proje', 'planlama_proje');
    operator = await kisi('operator', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('BGA-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('BGA-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('bga-dnm-1', 'mamul', 'BGA-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'bga-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  const satir = async (id: number, ie: number) => (await o().sahip.tek<{
    emir: string; istasyon: number | null; emirBaslama: string | null; adim: string; baslama: string | null; bitis: string | null; saglam: number | null; adimIstasyonu: number;
  }>(
    `SELECT e.durum AS emir, e.istasyon_id AS istasyon, e.baslama::text AS "emirBaslama", i.durum AS adim, i.baslama::text AS baslama, i.bitis::text AS bitis,
            i.saglam_adet AS saglam, i.istasyon_id AS "adimIstasyonu"
       FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE e.id = $1 AND i.id = $2`, [id, ie]))!;
  const ayar = (anahtar: string, deger: boolean) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, to_jsonb($2::boolean), $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
    [anahtar, deger, yoneticiId]);
  const izler = (ie: number) => o().sahip.sorgu<{ kisi: number; saglam: number; ayni: boolean }>(
    `SELECT g.kisi_id AS kisi, g.eski_saglam_adet AS saglam, g.eski_bitis = k.zaman AS ayni
       FROM uretim_emirleri_bitis_geri_alma g JOIN uretim_kaydi k ON k.id = g.bitir_kaydi_id WHERE g.is_emri_id = $1 ORDER BY g.id`, [ie]);
  const sayimToplami = async (ie: number) => (await o().sahip.tek<{ n: number }>(
    "SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [ie]))!.n;
  const cakisir = (metin: string) => (h: unknown): boolean => h instanceof UygulamaHatasi && h.kod === 'CAKISMA' && h.message === metin;
  const say = (id: number, ie: number, adet: number) => tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet }, { isEmriId: ie }));
  const bitir = (id: number, ie: number) => tx((db) => emirBitir(db, operator, id, undefined, undefined, ie));
  const geriAl = (id: number, ie: number) => tx((db) => bitisiGeriAl(db, operator.id, id, ie));

  // 10 adetlik emrin OP10'u çalışıyor ve `sayilan` sağlam sayılmış (ilk parça onaylı).
  async function kur(sayilan = 8, adimSayisi = 2): Promise<{ id: number; ie: number[] }> {
    const isEmirleri: IsEmriGirdisi[] = [];
    for (let n = 1; n <= adimSayisi; n += 1) isEmirleri.push(adim(n, await makine()));
    const r = await tx((db) => uretimEmriAc(db, planlama, { malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, projeId }));
    const ie = [...r.isEmriIdleri];
    await tx((db) => emirBaslat(db, operator, r.uretimEmriId, undefined, undefined, ie[0]));
    await say(r.uretimEmriId, ie[0]!, sayilan);
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, r.uretimEmriId, 'onay', ie[0]!));
    return { id: r.uretimEmriId, ie };
  }

  test('kural: bitmiş ve eksik adım; bitmiş emirde kapanış onaysız, son adımla kapanmış, kontrolü bitmemiş', () => {
    const acik = { durum: 'planli' as const, arsiv: false };
    const eksik = { hedef: 10, sayilan: 8 };
    assert.equal(bitisiGeriAlIhlali(acik, { durum: 'tamam' }, eksik), null);
    assert.equal(bitisiGeriAlIhlali(acik, { durum: 'tamam' }, { hedef: 10, sayilan: 10 }), geriAlTamam(10));
    assert.equal(bitisiGeriAlIhlali(acik, { durum: 'calisiyor' }, eksik), GERI_AL_BITMEDI);
    const biten = (k: Partial<{ onayVar: boolean; elleKapandi: boolean; bitenKontrolOpNo: number }>, sayi = eksik) =>
      bitisiGeriAlIhlali({ durum: 'bitti', arsiv: false }, { durum: 'tamam' }, sayi, { onayVar: false, elleKapandi: false, bitenKontrolOpNo: null, ...k });
    assert.equal(biten({}), null);
    assert.equal(biten({ onayVar: true }, { hedef: 10, sayilan: 10 }), geriAlTamam(10));
    assert.equal(biten({ onayVar: true }), GERI_AL_KAPANIS_ONAYLI);
    assert.equal(biten({ elleKapandi: true }), GERI_AL_ELLE_KAPANDI);
    assert.equal(biten({ bitenKontrolOpNo: 40 }), geriAlKontrolBitti(40));
    assert.equal(bitisiGeriAlIhlali({ durum: 'iptal', arsiv: false }, { durum: 'tamam' }, eksik), GERI_AL_EMIR_KAPALI);
    assert.equal(bitisiGeriAlIhlali({ durum: 'planli', arsiv: true }, { durum: 'tamam' }, eksik), GERI_AL_EMIR_KAPALI);
  });

  test('8 ile bitir, geri al, devam et, 2 say, bitir: adım 10, sayım defteri 10; aradaki süre çalışma sayılmaz', async () => {
    const { id, ie: [ie1, ie2] } = await kur() as { id: number; ie: [number, number] };
    const once = await satir(id, ie1);
    await bitir(id, ie1);
    const biten = await satir(id, ie1);
    assert.deepEqual([biten.emir, biten.adim, biten.saglam], ['planli', 'tamam', 8]);
    await new Promise((r) => { setTimeout(r, 1200); });

    const c = await geriAl(id, ie1);
    assert.equal(c.uyari, null);
    const acik = await satir(id, ie1);
    assert.deepEqual([acik.emir, acik.adim, acik.bitis, acik.saglam], ['basladi', 'calisiyor', null, null]);
    assert.equal(acik.istasyon, acik.adimIstasyonu, 'emir adımın istasyonuna döner');
    assert.deepEqual([acik.baslama, acik.emirBaslama], [once.baslama, once.baslama], 'başlama anı korunur');
    assert.equal(await sayimToplami(ie1), 8, 'sayım satırı yazılmaz, silinmez');
    assert.deepEqual(await izler(ie1), [{ kisi: operator.id, saglam: 8, ayni: true }]);
    assert.equal(await tx((db) => adimCalismaSahibi(db, ie1)), 'terminal', 'geri alınan bitiş çalışmanın sahibini silmez');
    const ozet = await tx((db) => isEmriSureOzeti(db, ie1));

    await tx((db) => emirDevam(db, operator, id, undefined, undefined, ie1));
    await say(id, ie1, 2);
    await bitir(id, ie1);
    const son = await satir(id, ie1);
    assert.deepEqual([son.emir, son.adim, son.saglam], ['planli', 'tamam', 10]);
    assert.equal(await sayimToplami(ie1), 10);
    // Bitiş ile devam arasındaki en az 1,2 sn çalışma değildir: duraklatma bitiş anındadır.
    const olay = await o().sahip.sorgu<{ olay: string; ayni: boolean }>(
      `SELECT x.olay, x.zaman = (SELECT min(zaman) FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'bitir') AS ayni
         FROM uretim_olayi x WHERE x.is_emri_id = $1 ORDER BY x.id`, [ie1]);
    assert.deepEqual(olay, [{ olay: 'duraklat', ayni: true }, { olay: 'devam', ayni: false }]);
    assert.equal(ozet.bitis, null);
    assert.equal((await satir(id, ie2)).adim, 'bekliyor');
    await assert.rejects(geriAl(id, ie1), cakisir(geriAlTamam(10)));
  });

  test('ikinci geri alma, bitmemiş adım: 409; eşzamanlı iki istekten biri geçer, iz tek', async () => {
    const { id, ie } = await kur();
    await assert.rejects(geriAl(id, ie[0]!), cakisir(GERI_AL_BITMEDI));
    await bitir(id, ie[0]!);
    const sonuclar = await Promise.allSettled([geriAl(id, ie[0]!), geriAl(id, ie[0]!)]);
    assert.deepEqual(sonuclar.map((s) => s.status).sort(), ['fulfilled', 'rejected']);
    assert.equal((await izler(ie[0]!)).length, 1);
    await assert.rejects(geriAl(id, ie[1]!), cakisir(GERI_AL_BITMEDI));
  });

  test('yeniden eksik bitirilen adım yine açılır: her bitişin kendi izi vardır', async () => {
    const { id, ie } = await kur(5);
    await bitir(id, ie[0]!);
    await geriAl(id, ie[0]!);
    await say(id, ie[0]!, 2);
    await bitir(id, ie[0]!);
    await geriAl(id, ie[0]!);
    assert.deepEqual((await izler(ie[0]!)).map((x) => [x.saglam, x.ayni]), [[5, true], [7, true]]);
  });

  test('duruştayken bitirilen adım duraklamış döner, açık duruş görünmez; duraklıyken bitirilene ikinci duraklatma yazılmaz', async () => {
    const neden = (await o().sahip.tek<{ id: number }>('SELECT id FROM durus_nedeni WHERE aktif ORDER BY id LIMIT 1'))!.id;
    const a = await kur();
    await tx((db) => emirDurdur(db, operator, a.id, neden, undefined, a.ie[0]));
    await bitir(a.id, a.ie[0]!);
    await geriAl(a.id, a.ie[0]!);
    const { adimIstasyonu } = await satir(a.id, a.ie[0]!);
    assert.deepEqual(await tx((db) => acikDuruslar(db, [adimIstasyonu])), []);
    await tx((db) => emirDevam(db, operator, a.id, undefined, undefined, a.ie[0]));

    const b = await kur();
    await tx((db) => emirDuraklat(db, operator, b.id, undefined, b.ie[0]));
    await bitir(b.id, b.ie[0]!);
    await geriAl(b.id, b.ie[0]!);
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_olayi WHERE is_emri_id = $1 AND olay = 'duraklat'", [b.ie[0]]))!.n, 1);
  });

  test('sonraki adım çalışıyorsa emir sürer ve istasyonu öndeki adıma döner; sonraki bitmişse uyarır', async () => {
    const { id, ie } = await kur(8, 3);
    await bitir(id, ie[0]!);
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie[1]));
    const c = await geriAl(id, ie[0]!);
    assert.equal(c.uyari, null);
    const s = await satir(id, ie[0]!);
    assert.deepEqual([s.emir, s.istasyon], ['basladi', s.adimIstasyonu]);
    assert.equal((await satir(id, ie[1]!)).adim, 'calisiyor');

    await bitir(id, ie[0]!);
    await say(id, ie[1]!, 8);
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay', ie[1]!));
    await bitir(id, ie[1]!);
    assert.equal((await geriAl(id, ie[0]!)).uyari, geriAlSonrakiBitti(20));
  });

  const kapanis = async (id: number) => (await o().sahip.tek<{ durum: string; surum: number }>(
    'SELECT durum, surum FROM uretim_emirleri_kapanis WHERE uretim_emri_id = $1', [id]))!;
  const listede = async (id: number) => (await tx((db) => kapanislar(db, { sayfa: 1, sayfaBoyu: 200, ara: undefined, yon: 'artan' }))).satirlar.some((x) => x.uretimEmriId === id);

  test('D3 son adımıyla biten emir açılır: 8, geri al, 2 daha, bitir: emir 10; kapanış tek kayıt, arada listede durmaz ve onaylanmaz', async () => {
    const { id, ie: [ie1] } = await kur(8, 1) as { id: number; ie: [number] };
    const { baslama } = await satir(id, ie1);
    await bitir(id, ie1);
    assert.equal((await satir(id, ie1)).emir, 'bitti');
    assert.equal(await listede(id), true);
    const once = await kapanis(id);

    assert.equal((await geriAl(id, ie1)).uyari, GERI_AL_AYIRMA_KALKTI);
    const acik = await satir(id, ie1);
    assert.deepEqual([acik.emir, acik.adim, acik.istasyon, acik.emirBaslama], ['basladi', 'calisiyor', acik.adimIstasyonu, baslama]);
    assert.equal(await listede(id), false);
    const sonra = await kapanis(id);
    assert.deepEqual([sonra.durum, sonra.surum], ['acik', once.surum + 1], 'açık ekrandaki eski sürüm onay yazamaz');
    await assert.rejects(tx((db) => kapanisOnayla(db, planlama, id, 'kalite', { surum: sonra.surum })), cakisir(KAPANIS_EMIR_ACIK));

    await tx((db) => emirDevam(db, operator, id, undefined, undefined, ie1));
    await say(id, ie1, 2);
    await bitir(id, ie1);
    assert.deepEqual([(await satir(id, ie1)).emir, (await satir(id, ie1)).saglam, await sayimToplami(ie1)], ['bitti', 10, 10]);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT saglam_adet AS n FROM uretim_emri WHERE id = $1', [id]))!.n, 10);
    assert.equal(await listede(id), true);
    await assert.rejects(geriAl(id, ie1), cakisir(geriAlTamam(10)));
  });

  test('D3 onaylı ya da tamam kapanış, planlamadan kapatılan emir, bitmiş kontrol adımı: reddedilir, emir bitmiş kalır', async () => {
    const reddedilir = async (hazirla: (id: number, ie: number) => Promise<unknown>, metin: string) => {
      const { id, ie } = await kur(8, 1);
      await bitir(id, ie[0]!);
      const { surum } = await kapanis(id);
      await hazirla(id, ie[0]!);
      await assert.rejects(geriAl(id, ie[0]!), cakisir(metin));
      assert.deepEqual([(await satir(id, ie[0]!)).emir, (await izler(ie[0]!)).length, (await kapanis(id)).surum], ['bitti', 0, surum]);
    };
    await reddedilir((id) => o().sahip.sorgu('UPDATE uretim_emirleri_kapanis SET mudur_kisi_id = $2, mudur_zamani = now() WHERE uretim_emri_id = $1', [id, yoneticiId]), GERI_AL_KAPANIS_ONAYLI);
    await reddedilir((id) => o().sahip.sorgu(
      `UPDATE uretim_emirleri_kapanis SET durum = 'tamam', tamamlanma = now(), kalite_kisi_id = $2, kalite_zamani = now(), mudur_kisi_id = $2, mudur_zamani = now()
        WHERE uretim_emri_id = $1`, [id, yoneticiId]), GERI_AL_KAPANIS_ONAYLI);
    await reddedilir((id) => o().sahip.sorgu("UPDATE uretim_emri SET bitis = bitis + interval '1 minute' WHERE id = $1", [id]), GERI_AL_ELLE_KAPANDI);
    const gkk = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK'"))!.id;
    await reddedilir((id, ie) => o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, operasyon_tipi_id, kontrol_disi, durum, baslama, bitis, saglam_adet, bagimlilik)
       SELECT uretim_emri_id, 2, 90, 'ORN kontrol', $2, true, 'tamam', baslama, bitis, saglam_adet, 'bekleyen' FROM uretim_emirleri_is_emri WHERE id = $1 AND uretim_emri_id = $3`,
      [ie, gkk, id]), geriAlKontrolBitti(90));
  });

  test('D3 bütün partileri bitip kapanan üst kayıt, partisi yeniden açılınca açılır; parti bitince yeniden kapanır', async () => {
    const r = await tx(async (db) => uretimEmriAc(db, planlama, { malzemeNo: urunNo, adet: 20, teslim: null, kaynakRotaRevizyonId: rev, projeId, isEmirleri: [adim(1, await makine())] }));
    const ust = r.uretimEmriId;
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [ust]))!.surum;
    await tx((db) => partilereDagit(db, planlama, ust, { surum, partiler: [{ adet: 10 }, { adet: 10 }] }));
    const partiler = await o().sahip.sorgu<{ id: number; ie: number }>(
      'SELECT e.id, i.id AS ie FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE e.ust_emir_id = $1 ORDER BY e.id', [ust]);
    const ustDurumu = async () => (await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [ust]))!.durum;
    for (const p of partiler) {
      await tx((db) => emirBaslat(db, operator, p.id, undefined, undefined, p.ie));
      await say(p.id, p.ie, 8);
      await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, p.id, 'onay', p.ie));
      await bitir(p.id, p.ie);
    }
    assert.equal(await ustDurumu(), 'bitti');
    await geriAl(partiler[0]!.id, partiler[0]!.ie);
    assert.equal(await ustDurumu(), 'planli');
    await geriAl(partiler[1]!.id, partiler[1]!.ie);
    await bitir(partiler[0]!.id, partiler[0]!.ie);
    assert.equal(await ustDurumu(), 'planli');
    await bitir(partiler[1]!.id, partiler[1]!.ie);
    assert.equal(await ustDurumu(), 'bitti');
  });

  test('açık telafi emri: reddedilir, hiçbir şey yazılmaz', async () => {
    const t = await kur();
    await bitir(t.id, t.ie[0]!);
    const telafi = await kur();
    await o().sahip.sorgu("UPDATE uretim_emri SET emir_turu = 'telafi', telafi_kaynak_emir_id = $2 WHERE id = $1", [telafi.id, t.id]);
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [telafi.id]))!.no;
    await assert.rejects(geriAl(t.id, t.ie[0]!), cakisir(geriAlTelafi(no)));
    assert.equal((await satir(t.id, t.ie[0]!)).adim, 'tamam');
    assert.deepEqual(await izler(t.ie[0]!), []);
  });

  test('fason ve kontrol adımı, iş merkezi kapsamı dışındaki kişi: reddedilir', async () => {
    const firma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    const gkk = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK'"))!.id;
    const r = await tx(async (db) => uretimEmriAc(db, planlama, {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, projeId, isEmirleri: [adim(1, await makine()),
        { ...adim(2, 0), kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 2 },
        { ...adim(3, 0), kaynak: null, operasyonTipiId: gkk, kontrolDisi: true, ayarSuresiDk: null, birimSureDk: null, terminGun: 1 }],
    }));
    const adimlar = await o().sahip.sorgu<{ id: number; tur: string }>(
      `SELECT i.id, CASE WHEN i.fason_firma_id IS NOT NULL THEN 'fason' WHEN i.operasyon_tipi_id = $2 THEN 'kontrol' ELSE 'terminal' END AS tur
         FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 ORDER BY i.sira`, [r.uretimEmriId, gkk]);
    await assert.rejects(geriAl(r.uretimEmriId, adimlar.find((x) => x.tur === 'fason')!.id), cakisir(TERMINAL_FASON));
    await assert.rejects(geriAl(r.uretimEmriId, adimlar.find((x) => x.tur === 'kontrol')!.id), cakisir(KONTROL_ADIMI_KALITEDEN));

    const { id, ie } = await kur();
    await bitir(id, ie[0]!);
    const baska = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-BM', 'ORN merkez') RETURNING id"))!.id;
    const kapsamsiz = await kisi('kapsamsiz', 'operator');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kapsamsiz.id, baska]);
    await assert.rejects(tx((db) => bitisiGeriAl(db, kapsamsiz.id, id, ie[0]!)), (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'YETKI_YOK' && h.message === KAPSAM_DISI);
    assert.equal((await satir(id, ie[0]!)).adim, 'tamam');
  });

  test("SmartES'in bitirdiği iş terminalden açılmaz; makine \"Terminal + SmartES\" iken terminalin bitirdiği açılır", async () => {
    await ayar('smartes.sayim-aktarimi', true);
    try {
      const kaynakla = (ie: number) => o().sahip.sorgu(
        `UPDATE makine SET uretim_kaynagi = 'ikisi', uretim_kaynagi_gecerlilik = now() - interval '1 day'
          WHERE id = (SELECT makine_id FROM uretim_emirleri_is_emri WHERE id = $1)`, [ie]);
      const t = await kur();
      await bitir(t.id, t.ie[0]!);
      await kaynakla(t.ie[0]!);
      await geriAl(t.id, t.ie[0]!);

      const isEmirleri = [adim(1, await makine()), adim(2, await makine())];
      const r = await tx((db) => uretimEmriAc(db, planlama, { malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, projeId }));
      const ie = r.isEmriIdleri[0]!;
      await kaynakla(ie);
      await tx((db) => smartesKaynagiyla(db, 1, () => emirBaslat(db, operator, r.uretimEmriId, undefined, undefined, ie)));
      await tx((db) => smartesKaynagiyla(db, 2, () => emirBitir(db, operator, r.uretimEmriId, 0, undefined, ie)));
      await assert.rejects(geriAl(r.uretimEmriId, ie), (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'CAKISMA' && /SmartES/.test(h.message));
      assert.deepEqual([(await satir(r.uretimEmriId, ie)).adim, (await izler(ie)).length], ['tamam', 0]);
    } finally { await ayar('smartes.sayim-aktarimi', false); }
  });

  test('olay bir kez gelir; dinleyicinin reddi geri almayı da geri çevirir', async () => {
    const { id, ie } = await kur();
    await bitir(id, ie[0]!);
    const birak = adimYenidenAcildiDinle(() => Promise.reject(new Error('ORN-RET')));
    try { await assert.rejects(geriAl(id, ie[0]!), /ORN-RET/); } finally { birak(); }
    assert.deepEqual([(await satir(id, ie[0]!)).adim, (await izler(ie[0]!)).length], ['tamam', 0]);
    const gelen: unknown[] = [];
    const birak2 = adimYenidenAcildiDinle((_db, olay) => { gelen.push(olay); return Promise.resolve(); });
    try { await geriAl(id, ie[0]!); } finally { birak2(); }
    assert.deepEqual(gelen, [{ isEmriId: ie[0], uretimEmriId: id, kisiId: operator.id }]);
  });
});
