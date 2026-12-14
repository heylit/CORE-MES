import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ALISMA_ON_AYARI, TERMINAL_ETKI_KURULUMU } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { kuralGecisiAyrintisi, type KuralGecisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirAyar, emirBaslat, emirDevam, emirDuraklat, makineDevral } from './disari.ts';
import { elleEngelleriyle } from './kural-gecisi.ts';
import { EMIR_BEKLEMEDE } from './kurallar.ts';
import { emirAc, emirAyrintisi, emirBeklet, emirBekletmeKaldir, smartesKaynagiyla } from './servis.ts';

// 4471 D2 (karar 14.12 "a Risk cizgisiyle"): "Emir beklemede" Başlatırken satırı üç etkiyle. Kurulum Durdurur; kalite nedenli bekletme,
// elle giriş her etkide durur; gevşek etkide iz geçiş defterine yazılır, bekletme kalkmaz.
describe('uretim-emirleri bekletme geçişi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let operator: Kullanici;
  let operator2: Kullanici;
  let sayac = 0;
  const AYAR = 'uretim-emirleri.terminal-emir-beklemede';

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function kisiEkle(kullaniciAdi: string): Promise<Kullanici> {
    const rol = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const kullanici = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (kullanici === null) throw new Error('kullanıcı yüklenemedi');
    return kullanici;
  }

  async function istasyonAc(): Promise<number> {
    sayac += 1;
    const im = await ortam!.sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`BGM${sayac}`, 'Deneme Merkezi']);
    const ist = await ortam!.sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`BGS${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id],
    );
    if (!im || !ist) throw new Error('istasyon kurulamadı');
    await ortam!.sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist.id]);
    return ist.id;
  }
  async function planliEmir(istasyonId?: number): Promise<number> {
    const ist = istasyonId ?? await istasyonAc();
    const { emir } = await vt().tx((db) => emirAc(db, yoneticiId, { parcaNo: 'ORN-1', parcaAd: 'Deneme Parçası', adet: 10, istasyonId: ist }));
    return emir.id;
  }
  const bekletilmis = async (neden: 'malzeme' | 'kalite' | 'musteri' = 'malzeme', istasyonId?: number): Promise<number> => {
    const id = await planliEmir(istasyonId);
    await vt().tx((db) => emirBeklet(db, yoneticiId, id, { neden, not: neden === 'malzeme' ? 'ORN-LOT gelmedi' : undefined }));
    return id;
  };

  const kip = async (deger: 'durdur' | 'sor' | 'gec' | null): Promise<void> => {
    if (deger === null) { await ortam!.sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [AYAR]); return; }
    await ortam!.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, to_jsonb($2::text), $3)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [AYAR, deger, yoneticiId]);
  };
  const gecis: KuralGecisi = { kurallar: ['emir-beklemede'], gerekce: '  ORN acil sevkiyat, ustabaşı onayladı  ' };
  const izler = (emirId: number) => ortam!.sahip.sorgu<{ kural: string; kip: string; eylem: string; kisi: number; gerekce: string | null; ayrinti: string }>(
    'SELECT kural, kip, eylem, kisi_id AS kisi, gerekce, ayrinti FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 ORDER BY id', [emirId]);
  const emirIstasyonu = async (id: number): Promise<number> =>
    (await ortam!.sahip.tek<{ istasyon_id: number }>('SELECT istasyon_id FROM uretim_emri WHERE id = $1', [id]))!.istasyon_id;
  const acikKullanim = async (emirId: number): Promise<number | null> =>
    (await ortam!.sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [emirId]))?.id ?? null;
  const durum = async (id: number) => (await vt().tx((db) => emirAyrintisi(db, id))).emir;
  // saat-serbest: olay anı şimdiden dakika önce; yalnız sıra (bekletmeden önce/sonra) sınanır
  const once = (dk: number): string => new Date(Date.now() - dk * 60_000).toISOString();
  const bekletmeReddi = (h: unknown): boolean => h instanceof UygulamaHatasi && h.kod === 'CAKISMA' && h.message === EMIR_BEKLEMEDE && h.ayrinti === undefined;
  const gecisReddi = (h: unknown): boolean => {
    if (!(h instanceof UygulamaHatasi) || h.kod !== 'CAKISMA') return false;
    const a = kuralGecisiAyrintisi.safeParse(h.ayrinti);
    return a.success && a.data.kuralGecisi.map((x) => x.kural).join() === 'emir-beklemede';
  };
  // Çalışan iş ve aynı istasyonda bekletilmiş ikinci emir: devralma sınaması.
  async function devralmaKur(neden: 'malzeme' | 'kalite' = 'malzeme'): Promise<{ ikinci: number; kullanim: number; ilk: number }> {
    const ilk = await planliEmir();
    await vt().tx((db) => emirBaslat(db, operator, ilk));
    const kullanim = await acikKullanim(ilk);
    assert.ok(kullanim !== null, 'ilk iş istasyonun yerini tutar');
    const ikinci = await bekletilmis(neden, await emirIstasyonu(ilk));
    return { ikinci, kullanim, ilk };
  }
  // Başlamış, duraklatılmış, sonra bekletilmiş emir: devam sınaması.
  async function duraklamisBekletilmis(neden: 'malzeme' | 'kalite' = 'malzeme'): Promise<number> {
    const id = await planliEmir();
    await vt().tx((db) => emirBaslat(db, operator, id, undefined, once(30)));
    await vt().tx((db) => emirDuraklat(db, operator, id, once(20)));
    await vt().tx((db) => emirBeklet(db, yoneticiId, id, { neden }));
    return id;
  }

  before(async () => {
    ortam = await testVeritabaniKur('ue_bekletme_gecisi');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    operator = await kisiEkle('operator');
    operator2 = await kisiEkle('operator2');
  });
  after(async () => { await ortam?.kaldir(); });

  test('T21 ayar: kurulum Durdurur, Başlatırken satırı (ön ayara girmez)', () => {
    assert.equal(TERMINAL_ETKI_KURULUMU[AYAR], 'durdur');
    assert.ok(!ALISMA_ON_AYARI.includes(AYAR));
  });

  test('T22 Durdurur (kurulum, satır yok): başlat, ayar, devam, devral bugünkü metinle reddedilir; iz yok, öteki iş sürer', async () => {
    await kip(null);
    const b = await bekletilmis();
    await assert.rejects(vt().tx((db) => emirBaslat(db, operator, b, undefined, undefined, undefined, undefined, gecis)), bekletmeReddi);
    await assert.rejects(vt().tx((db) => emirAyar(db, operator, b)), bekletmeReddi);
    const d = await duraklamisBekletilmis();
    await assert.rejects(vt().tx((db) => emirDevam(db, operator, d, undefined, undefined, undefined, gecis)), bekletmeReddi);
    const v = await devralmaKur();
    await assert.rejects(vt().tx((db) => makineDevral(db, operator2, v.ikinci, v.kullanim, undefined, undefined, undefined, gecis)), bekletmeReddi);
    assert.equal(await acikKullanim(v.ilk), v.kullanim, 'reddedilen devralma öteki işi durdurmaz');
    for (const e of [b, d, v.ikinci]) assert.deepEqual(await izler(e), []);
    assert.equal((await durum(b)).durum, 'planli');
  });

  test('T23 Gerekçeyle geç: gerekçesiz 409 kuralGecisi, gerekçeyle başlar ve devam eder; iz kip sor, kırpılmış gerekçe; ayar reddedilir', async () => {
    await kip('sor');
    try {
      const b = await bekletilmis();
      await assert.rejects(vt().tx((db) => emirBaslat(db, operator, b)), gecisReddi);
      assert.deepEqual(await izler(b), []);
      await assert.rejects(vt().tx((db) => emirAyar(db, operator, b)), bekletmeReddi);
      await vt().tx((db) => emirBaslat(db, operator, b, undefined, undefined, undefined, undefined, gecis));
      assert.equal((await durum(b)).durum, 'basladi');
      assert.deepEqual((await izler(b)).map((x) => [x.kural, x.kip, x.eylem, x.kisi, x.gerekce, x.ayrinti]),
        [['emir-beklemede', 'sor', 'baslat', operator.id, 'ORN acil sevkiyat, ustabaşı onayladı', 'Emir beklemede: Malzeme bekleniyor (ORN-LOT gelmedi)']]);
      assert.equal((await durum(b)).bekletme?.neden, 'malzeme', 'bekletme kalkmaz');

      const d = await duraklamisBekletilmis();
      await assert.rejects(vt().tx((db) => emirDevam(db, operator, d)), gecisReddi);
      await vt().tx((db) => emirDevam(db, operator, d, undefined, undefined, undefined, gecis));
      assert.deepEqual((await izler(d)).map((x) => [x.kural, x.kip, x.eylem]), [['emir-beklemede', 'sor', 'devam']]);
    } finally { await kip(null); }
  });

  test('T23/T29 b devral Gerekçeyle geç: gerekçesiz 409 öteki işi durdurmaz; gerekçeyle devralır, iz devralan kişiyle tek satır', async () => {
    await kip('sor');
    try {
      const v = await devralmaKur();
      await assert.rejects(vt().tx((db) => makineDevral(db, operator2, v.ikinci, v.kullanim)), gecisReddi);
      assert.equal(await acikKullanim(v.ilk), v.kullanim);
      await vt().tx((db) => makineDevral(db, operator2, v.ikinci, v.kullanim, undefined, undefined, undefined, gecis));
      assert.equal(await acikKullanim(v.ilk), null);
      assert.deepEqual((await izler(v.ikinci)).map((x) => [x.kural, x.kip, x.eylem, x.kisi]), [['emir-beklemede', 'sor', 'devral', operator2.id]]);
    } finally { await kip(null); }
  });

  test('T24/T29 a Uyarır: ayar ve başlat geçer, çağrı başına bir iz (kip gec, gerekçesiz); başlat cevabında uyarı; bekletme kalkmaz', async () => {
    await kip('gec');
    try {
      const b = await bekletilmis();
      await vt().tx((db) => emirAyar(db, operator, b));
      const r = await vt().tx((db) => emirBaslat(db, operator, b));
      assert.match(r.uyari ?? '', /Emir beklemede: Malzeme bekleniyor \(ORN-LOT gelmedi\)/);
      assert.deepEqual((await izler(b)).map((x) => [x.kural, x.kip, x.eylem, x.gerekce, x.ayrinti]), [
        ['emir-beklemede', 'gec', 'ayar', null, 'Emir beklemede: Malzeme bekleniyor (ORN-LOT gelmedi)'],
        ['emir-beklemede', 'gec', 'baslat', null, 'Emir beklemede: Malzeme bekleniyor (ORN-LOT gelmedi)'],
      ]);
      const e = await durum(b);
      assert.equal(e.durum, 'basladi');
      assert.equal(e.bekletme?.neden, 'malzeme', 'planlama işareti durur');
      const d = await duraklamisBekletilmis();
      await vt().tx((db) => emirDevam(db, operator, d));
      const v = await devralmaKur();
      await vt().tx((db) => makineDevral(db, operator2, v.ikinci, v.kullanim));
      assert.deepEqual((await izler(d)).map((x) => [x.kip, x.eylem]), [['gec', 'devam']]);
      assert.deepEqual((await izler(v.ikinci)).map((x) => [x.kip, x.eylem, x.kisi]), [['gec', 'devral', operator2.id]]);
    } finally { await kip(null); }
  });

  test('T25 bekletmesi kaldırılmış ya da hiç bekletilmemiş emir: üç etkide de denetim ve iz yok', async () => {
    for (const k of ['durdur', 'sor', 'gec'] as const) {
      await kip(k);
      const kalkan = await bekletilmis();
      await vt().tx((db) => emirBekletmeKaldir(db, yoneticiId, kalkan));
      const r = await vt().tx((db) => emirBaslat(db, operator, kalkan));
      assert.doesNotMatch(r.uyari ?? '', /Emir beklemede/, k);
      const hic = await planliEmir();
      await vt().tx((db) => emirBaslat(db, operator, hic));
      assert.deepEqual([...await izler(kalkan), ...await izler(hic)], [], k);
    }
    await kip(null);
  });

  test('Risk U1: kalite nedenli bekletme üç etkide de durdurur (başlat, ayar, devam, devral), iz yok', async () => {
    for (const k of ['durdur', 'sor', 'gec'] as const) {
      await kip(k);
      const b = await bekletilmis('kalite');
      await assert.rejects(vt().tx((db) => emirBaslat(db, operator, b, undefined, undefined, undefined, undefined, gecis)), bekletmeReddi, k);
      await assert.rejects(vt().tx((db) => emirAyar(db, operator, b)), bekletmeReddi, k);
      const d = await duraklamisBekletilmis('kalite');
      await assert.rejects(vt().tx((db) => emirDevam(db, operator, d, undefined, undefined, undefined, gecis)), bekletmeReddi, k);
      const v = await devralmaKur('kalite');
      await assert.rejects(vt().tx((db) => makineDevral(db, operator2, v.ikinci, v.kullanim, undefined, undefined, undefined, gecis)), bekletmeReddi, k);
      for (const e of [b, d, v.ikinci]) assert.deepEqual(await izler(e), [], k);
    }
    await kip(null);
  });

  test('T29 c elle giriş: Uyarır olsa da bekletmeden sonraki anla reddedilir, önceki anla geçer; iz yok', async () => {
    await kip('gec');
    try {
      const b = await bekletilmis();
      // saat-serbest: giriş anı şimdi, bekletmeden sonra; yalnız sıra sınanır
      await assert.rejects(vt().tx((db) => elleEngelleriyle(db, () => emirBaslat(db, operator, b, undefined, new Date().toISOString()))), bekletmeReddi);
      await vt().tx((db) => elleEngelleriyle(db, () => emirBaslat(db, operator, b, undefined, once(5))));
      assert.equal((await durum(b)).durum, 'basladi');
      assert.deepEqual(await izler(b), []);
      // Ayarda geçiş penceresi yok: elle kanalındaki hazırlık da (Arkon elle kaydı) bugünkü gibi reddedilir, iz yazılmaz.
      const a = await bekletilmis();
      // saat-serbest: giriş anı şimdi, bekletmeden sonra; yalnız sıra sınanır
      await assert.rejects(vt().tx((db) => elleEngelleriyle(db, () => emirAyar(db, operator, a, new Date().toISOString()))), bekletmeReddi);
      assert.deepEqual(await izler(a), []);
    } finally { await kip(null); }
  });

  test('SmartES hareketi Uyarır olsa da bekletilmiş emirde başlatma ve hazırlığı reddeder, iz yok', async () => {
    await kip('gec');
    try {
      const b = await bekletilmis();
      await assert.rejects(vt().tx((db) => smartesKaynagiyla(db, 1, () => emirBaslat(db, operator, b))), bekletmeReddi);
      await assert.rejects(vt().tx((db) => smartesKaynagiyla(db, 2, () => emirAyar(db, operator, b))), bekletmeReddi);
      assert.deepEqual(await izler(b), []);
    } finally { await kip(null); }
  });

  test('T29 e çevrimdışı kuyruk: bekletmeden önceki an üç etkide geçer; sonraki an Durdurur ret, Gerekçeyle geç 409, Uyarır geçer (ayrıntıda kayıt anı)', async () => {
    for (const k of ['durdur', 'sor', 'gec'] as const) {
      await kip(k);
      const onceki = await bekletilmis();
      await vt().tx((db) => emirBaslat(db, operator, onceki, undefined, once(5)));
      assert.deepEqual(await izler(onceki), [], k);
    }
    // saat-serbest: kayıt anı şimdi, bekletmeden sonra; yalnız sıra sınanır
    const sonraki = (): string => new Date().toISOString();
    await kip('durdur');
    const d = await bekletilmis();
    await assert.rejects(vt().tx((db) => emirBaslat(db, operator, d, undefined, sonraki())), bekletmeReddi);
    await kip('sor');
    const s = await bekletilmis();
    await assert.rejects(vt().tx((db) => emirBaslat(db, operator, s, undefined, sonraki())), gecisReddi);
    await kip('gec');
    const g = await bekletilmis();
    const an = sonraki();
    await vt().tx((db) => emirBaslat(db, operator, g, undefined, an));
    const iz = await izler(g);
    assert.deepEqual(iz.map((x) => [x.kip, x.eylem]), [['gec', 'baslat']]);
    assert.ok(iz[0]!.ayrinti.endsWith(`; kayıt anı ${an}`), iz[0]!.ayrinti);
    await kip(null);
  });

  test('T29 f ayar Durdurur\'a çekilince sonraki komut bugünkü metinle reddedilir', async () => {
    await kip('gec');
    const b = await bekletilmis();
    await vt().tx((db) => emirAyar(db, operator, b));
    await kip('durdur');
    await assert.rejects(vt().tx((db) => emirBaslat(db, operator, b)), bekletmeReddi);
    assert.deepEqual((await izler(b)).map((x) => x.eylem), ['ayar']);
    await kip(null);
  });

  test('T26 göç: iz kuralı emir-beklemede kabul eder, eski kural geçerli kalır, uydurma kural reddedilir', async () => {
    const id = await planliEmir();
    const ekle = (kural: string) => ortam!.sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti, makine_idleri)
       VALUES ($1, $2, $3, 'gec', 'baslat', NULL, 'deneme', '{}')`, [id, operator.id, kural]);
    await ekle('emir-beklemede');
    await ekle('bekleme-bitmedi');
    await assert.rejects(ekle('emir-uydurma'), /emir_adimi_kural_gecisi_kural_degeri/);
  });
});
