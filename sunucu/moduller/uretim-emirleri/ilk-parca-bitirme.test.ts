import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { ALISMA_ON_AYARI, TERMINAL_ETKI_KURULUMU, TERMINAL_URETIM_SIRASINDA } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { AYAR_TANIMLARI } from '#paylasilan/ayarlar.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, planlanacakIsEmirleri, uretimEmriAc } from './disari.ts';
import { elleEngelleriyle } from './kural-gecisi.ts';
import { smartesKaynagiyla } from './servis.ts';
import type { IsEmriGirdisi } from './disari.ts';

// 4471 D3 (karar 14.12 "a Risk cizgisiyle"): "İlk parça kararı beklerken bitirme" Üretim sırasında satırı, Durdurur / Uyarır. Kurulum
// Durdurur; elle giriş kendi satırını okur; Uyarır'da iz yazılır ve bekleyen Kalite Merkezi'nde kalır. Adlar uydurmadır.
describe('uretim-emirleri ilk parça kararı beklerken bitirme (gerçek PostgreSQL)', () => {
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
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`IPB${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`IPBI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`IPBM${sayac}`, 'Tezgah', ist]))!.id;
  }

  // OP20, OP10'u bekler (öncül listesiyle): OP10'un kaybı OP20'ye geçer.
  const adim = (sira: number, makineId: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    onculler: sira === 1 ? [] : [{ opNo: (sira - 1) * 10, tur: 'bekleyen', devirAdedi: null }],
  });

  before(async () => {
    ortam = await testVeritabaniKur('ue_ilk_parca_bitirme');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.IPB', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    planlama = await kisi('planlama_proje', 'planlama_proje');
    operator = await kisi('operator', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('IPB-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('IPB-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ipb-dnm-1', 'mamul', 'IPB-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'ipb-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  const AYAR = 'uretim-emirleri.terminal-ilk-parca-bitirme';
  const ELLE = 'uretim-emirleri.elle-engel-ilk-parca';
  const ayar = async (anahtar: string, deger: string | null): Promise<void> => {
    if (deger === null) { await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [anahtar]); return; }
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
      [anahtar, deger, yoneticiId]);
  };
  const izler = (emir: number) => o().sahip.sorgu<{ kural: string; kip: string; eylem: string; kisi: number; isEmri: number | null; gerekce: string | null; ayrinti: string }>(
    'SELECT kural, kip, eylem, kisi_id AS kisi, is_emri_id AS "isEmri", gerekce, ayrinti FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 ORDER BY id', [emir]);
  const adimDurumu = async (id: number) => (await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [id]))!.durum;
  const METIN = /^7 parça ilk parça kararı bekliyor \(OP 10\)\. Kalite Merkezi kararı gelmeden iş bitirilemez\.$/;
  const ret = (h: unknown): boolean => h instanceof UygulamaHatasi && h.kod === 'CAKISMA' && METIN.test(h.message);
  // OP10 çalışıyor, 7 sağlam sayılmış; ilk parça kapısında (her kurulum) karar verilmeden sayılan sağlam karar bekler. bekleyen false ise
  // sayım onaylanmıştır.
  async function kur(bekleyen = true, an?: string): Promise<{ id: number; ie1: number; ie2: number }> {
    const r = await tx(async (db) => uretimEmriAc(db, planlama, {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim(1, await makine()), adim(2, await makine())], projeId,
    }));
    const [ie1, ie2] = r.isEmriIdleri as [number, number];
    const id = r.uretimEmriId;
    await tx((db) => emirBaslat(db, operator, id, undefined, an, ie1));
    await tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet: 7 }, { isEmriId: ie1, an }));
    if (!bekleyen) await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay', ie1));
    return { id, ie1, ie2 };
  }
  const sonrakiAdet = async (id: number, ie2: number) =>
    (await tx((db) => planlanacakIsEmirleri(db, { taslakDahil: true }))).find((p) => p.uretimEmriId === id && p.id === ie2)?.adimAdedi;

  test('T30 ayar: kurulum Durdurur, iki etki, Üretim sırasında, alışma ön ayarında değil', () => {
    assert.equal(TERMINAL_ETKI_KURULUMU[AYAR], 'durdur');
    assert.ok(TERMINAL_URETIM_SIRASINDA.includes(AYAR));
    assert.ok(!ALISMA_ON_AYARI.includes(AYAR));
    const t = AYAR_TANIMLARI[AYAR];
    assert.equal(t.varsayilan, 'durdur');
    assert.deepEqual('secenekler' in t ? t.secenekler.map((x) => x.deger) : [], ['durdur', 'gec'], 'Gerekçeyle geç yok');
  });

  test('T31 Durdurur (kurulum, satır yok): bugünkü 409 metni, iz yok, adım çalışıyor', async () => {
    await ayar(AYAR, null);
    const { id, ie1 } = await kur();
    await assert.rejects(tx((db) => emirBitir(db, operator, id, undefined, undefined, ie1)), ret);
    assert.equal(await adimDurumu(ie1), 'calisiyor');
    assert.deepEqual(await izler(id), []);
  });

  test('T32/T40 a Uyarır: adım biter, iz kip gec eylem bitir, cevap uyarısı; bekleyen sonraki adımın adedinde, ONAY aynı, RED düşer', async () => {
    await ayar(AYAR, 'gec');
    try {
      const onay = await kur();
      const r = await tx((db) => emirBitir(db, operator, onay.id, undefined, undefined, onay.ie1));
      assert.match(r.uyari ?? '', /^Adım bitti; 7 parça Kalite Merkezi kararını bekliyor \(OP 10\)\.$/);
      assert.equal(await adimDurumu(onay.ie1), 'tamam');
      assert.deepEqual((await izler(onay.id)).map((x) => [x.kural, x.kip, x.eylem, x.kisi, x.isEmri, x.gerekce]),
        [['ilk-parca-bitirme', 'gec', 'bitir', operator.id, onay.ie1, null]]);
      assert.match((await izler(onay.id))[0]!.ayrinti, METIN);
      assert.equal(await sonrakiAdet(onay.id, onay.ie2), 7, 'karar bekleyen sonraki adımın adedinde (kayıp sayılmaz, bugünkü 2521 b)');
      await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, onay.id, 'onay', onay.ie1));
      assert.equal(await sonrakiAdet(onay.id, onay.ie2), 7, 'ONAY adedi değiştirmez');

      const red = await kur();
      await tx((db) => emirBitir(db, operator, red.id, undefined, undefined, red.ie1));
      await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, red.id, 'ret', red.ie1));
      assert.equal(await sonrakiAdet(red.id, red.ie2), 0, 'RED sonraki adımın adedinden düşer');
    } finally { await ayar(AYAR, null); }
  });

  test('T34 elle giriş kendi satırını okur (iki yön); terminal satırı elle kanalını açmaz', async () => {
    try {
      await ayar(AYAR, 'gec');
      await ayar(ELLE, 'durdur');
      const a = await kur();
      await assert.rejects(tx((db) => elleEngelleriyle(db, () => emirBitir(db, operator, a.id, undefined, undefined, a.ie1))), ret);
      await ayar(AYAR, 'durdur');
      await ayar(ELLE, 'uyar');
      const b = await kur();
      const { engeller } = await tx((db) => elleEngelleriyle(db, () => emirBitir(db, operator, b.id, undefined, undefined, b.ie1)));
      assert.deepEqual(engeller.map((e) => e.kod), ['ilk-parca']);
      assert.deepEqual((await izler(b.id)).filter((x) => x.kural === 'ilk-parca-bitirme'), [], 'terminal izi yazılmaz');
    } finally { await ayar(AYAR, null); await ayar(ELLE, null); }
  });

  test('T39b SmartES kaynaklı bitir Uyarır iken de reddedilir (çift sayım); iz yok, adım çalışıyor', async () => {
    await ayar(AYAR, 'gec');
    try {
      const { id, ie1 } = await kur();
      await assert.rejects(tx((db) => smartesKaynagiyla(db, 1, () => emirBitir(db, operator, id, undefined, undefined, ie1))), ret);
      assert.equal(await adimDurumu(ie1), 'calisiyor');
      assert.deepEqual(await izler(id), []);
    } finally { await ayar(AYAR, null); }
  });

  test('T35 karar bekleyen yoksa iki etkide de denetim ve iz yok', async () => {
    for (const k of ['durdur', 'gec'] as const) {
      await ayar(AYAR, k);
      const { id, ie1 } = await kur(false);
      const r = await tx((db) => emirBitir(db, operator, id, undefined, undefined, ie1));
      assert.doesNotMatch(r.uyari ?? '', /ilk parça kararı/, k);
      assert.deepEqual(await izler(id), [], k);
    }
    await ayar(AYAR, null);
  });

  test('T36 çevrimdışı kuyruk ve geri çekme: kayıt anlı bitir ayara uyar; ayar Durdurur\'a çekilince sonraki bitir reddedilir', async () => {
    // saat-serbest: kayıt anı şimdiden dakika önce; yalnız ayarın okunması sınanır
    const an = new Date(Date.now() - 2 * 60_000).toISOString();
    await ayar(AYAR, 'gec');
    const g = await kur(true, an);
    await tx((db) => emirBitir(db, operator, g.id, undefined, an, g.ie1));
    assert.deepEqual((await izler(g.id)).map((x) => [x.kip, x.eylem]), [['gec', 'bitir']]);
    await ayar(AYAR, 'durdur');
    const d = await kur(true, an);
    await assert.rejects(tx((db) => emirBitir(db, operator, d.id, undefined, an, d.ie1)), ret);
    await ayar(AYAR, null);
  });

  test('T37 göç: iz kuralı ilk-parca-bitirme kabul eder (kip gec), elle kipiyle reddedilir; eski kurallar geçerli, uydurma ret', async () => {
    const { id } = await kur(false);
    const ekle = (kural: string, kip: string) => o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti, makine_idleri)
       VALUES ($1, $2, $3, $4, 'bitir', NULL, 'deneme', '{}')`, [id, operator.id, kural, kip]);
    await ekle('ilk-parca-bitirme', 'gec');
    await ekle('emir-beklemede', 'gec');
    await ekle('ilk-parca', 'elle');
    await assert.rejects(ekle('ilk-parca-bitirme', 'elle'), /emir_adimi_kural_gecisi_elle_kurali/);
    await assert.rejects(ekle('ilk-parca-uydurma', 'gec'), /emir_adimi_kural_gecisi_kural_degeri/);
  });
});
