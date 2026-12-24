import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { OnaylarCevabi } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import { onayKarari } from '../../../test-ortak.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { bildirimGonder, bildirimKapat } from '../disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';

// 4455 D1: Onaylar uçları kişinin kendi onay görevlerini döner (ONY-2). Görevler doğrudan tabloya yazılır; zaman veritabanının
// şimdisine göre gün farkıyla (duvar saati yok). Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const ONAY_ISLEMLERI_SQL = `('satin-alma.onayla','malzemeler.onayla','siparisler.onayla','siparisler.iskonto-onayla','siparisler.termin-onayla',
  'ik.izin-onay','projeler.gorev-kontrol','plan.canliya-al','rota.onayla','formlar.onayla','kalite-merkezi.onayla','finans.onay','stok.sayim-onayla',
  'satin-alma.ayar','kisiler.rol-yonet')`;

describe('Onaylar ve Vekaletler uçları (4455 D1, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let onayciRolu = 0;
  let digerRol = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): number => {
    const id = kisiler.get(ad);
    if (id === undefined) throw new Error(`kişi yok: ${ad}`);
    return id;
  };
  async function oku(ad: string, yol: string): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '' } });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  const onaylar = async (ad: string, sorgu: string): Promise<OnaylarCevabi> => {
    const c = await oku(ad, `/bildirimler/onaylar?${sorgu}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde as OnaylarCevabi;
  };
  async function kisiEkle(kullaniciAdi: string, rol: number): Promise<void> {
    const yoneticiRolu = (await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))?.id ?? 0;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu);
      return yeni;
    });
    kisiler.set(kullaniciAdi, id);
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  // gelisGun: kaç gün önce geldi; kapanisGun: kaç gün önce kapandı (null açık).
  async function gorevYaz(ad: string, tur: string, baslik: string, g: { sinif?: string; gelisGun?: number; kapanisGun?: number | null; arsiv?: boolean } = {}): Promise<number> {
    const r = await o().sahip.tek<{ id: number }>(
      `INSERT INTO bildirim_kaydi (kisi_id, tur, onem, baslik, yol, kaynak_modul, sinif, olusturuldu, okundu, yapildi, arsivlendi)
       VALUES ($1, $2, 'uyari', $3, '/malzemeler', split_part($2, '.', 1), $4, now() - make_interval(days => $5::int),
               CASE WHEN $7 OR $6::int IS NOT NULL THEN now() END,
               CASE WHEN $6::int IS NOT NULL THEN now() - make_interval(days => $6::int) END,
               CASE WHEN $7 THEN now() END)
       RETURNING id`,
      [kim(ad), tur, baslik, g.sinif ?? 'gorev', g.gelisGun ?? 0, g.kapanisGun ?? null, g.arsiv ?? false],
    );
    return r?.id ?? 0;
  }

  before(async () => {
    ortam = await testVeritabaniKur('bildirim_onaylar');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    onayciRolu = (await ortam.vt.tek<{ id: number }>(
      "SELECT r.id FROM rol r JOIN rol_islemi ri ON ri.rol_id = r.id WHERE NOT r.yonetici AND ri.islem = 'malzemeler.onayla' ORDER BY r.id LIMIT 1"))?.id ?? 0;
    digerRol = (await ortam.vt.tek<{ id: number }>(
      `SELECT r.id FROM rol r WHERE NOT r.yonetici AND NOT EXISTS (SELECT 1 FROM rol_islemi ri WHERE ri.rol_id = r.id AND ri.islem IN ${ONAY_ISLEMLERI_SQL})
        ORDER BY r.id LIMIT 1`))?.id ?? 0;
    assert.ok(onayciRolu > 0 && digerRol > 0, 'göçlerde onaycı ve onay yetkisiz rol olmalı');
    await kisiEkle('onayci.a', onayciRolu);
    await kisiEkle('onayci.b', onayciRolu);
    await kisiEkle('diger.c', digerRol);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('göç: onay işlemi taşıyan role sayfa işlemi verildi, onay yetkisiz role verilmedi', async () => {
    const var_ = async (rol: number) => (await o().vt.tek<{ v: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM rol_islemi WHERE rol_id = $1 AND islem = 'sayfa.onaylar') AS v", [rol]))?.v;
    assert.equal(await var_(onayciRolu), true);
    assert.equal(await var_(digerRol), false);
    const eksik = await o().vt.sorgu<{ rol_id: number }>(
      `SELECT DISTINCT rol_id FROM rol_islemi WHERE islem IN ${ONAY_ISLEMLERI_SQL}
        EXCEPT SELECT rol_id FROM rol_islemi WHERE islem = 'sayfa.onaylar'`);
    assert.deepEqual(eksik, [], 'onay işlemi taşıyan her rolde sayfa işlemi');
  });

  test('ONY-2: bekleyen kişinin kendi açık onay görevleri, en eski önce; arşivlenmiş açık görev kalır; hatırlatma, bilgi ve onay dışı görev girmez', async () => {
    const eski = await gorevYaz('onayci.a', 'malzemeler.kart-onay-bekliyor', 'ORN-MK-1 onay bekliyor', { gelisGun: 5 });
    const arsivde = await gorevYaz('onayci.a', 'malzemeler.kart-onay-bekliyor', 'ORN-MK-2 onay bekliyor', { gelisGun: 1, arsiv: true });
    await gorevYaz('onayci.a', 'malzemeler.kart-onay-bekliyor', 'ORN-MK-3 kapandı', { gelisGun: 3, kapanisGun: 1 });
    await gorevYaz('onayci.a', 'satin-alma.hatirlatma-onay-bekliyor', 'ORN hatırlatma', { sinif: 'hatirlatma' });
    await gorevYaz('onayci.a', 'malzemeler.kart-onaylandi', 'ORN bilgi', { sinif: 'bilgi' });
    await gorevYaz('onayci.a', 'toplantilar.aksiyon', 'ORN toplantı işi');
    await gorevYaz('onayci.b', 'malzemeler.kart-onay-bekliyor', 'ORN-MK-4 B için');
    const c = await onaylar('onayci.a', 'durum=bekleyen');
    assert.deepEqual(c.kayitlar.map((s) => s.id), [eski, arsivde]);
    assert.equal(c.kayitlar[0]?.modul, 'malzemeler');
    assert.equal(c.sayaclar.bekleyen, 2);
    const sayac = await oku('onayci.a', '/bildirimler/onaylar/sayac');
    assert.deepEqual(sayac.govde, { bekleyen: 2 });
  });

  test('ONY-2: başkasının satırı dönmez; sorgudaki kişi parametresi yok sayılır', async () => {
    const b = await onaylar('onayci.b', `durum=bekleyen&kisiId=${String(kim('onayci.a'))}`);
    assert.deepEqual(b.kayitlar.map((s) => s.baslik), ['ORN-MK-4 B için']);
  });

  test('ONY-2: bugün onay yetkisi olmayan kişinin açık görevi bekleyende ve sayaçta yok; kayda bağlı form onayı görünür; uç yine 200', async () => {
    await gorevYaz('diger.c', 'malzemeler.kart-onay-bekliyor', 'ORN-MK-5 eski rolden');
    const c = await onaylar('diger.c', 'durum=bekleyen');
    assert.deepEqual([c.kayitlar.length, c.sayaclar.bekleyen], [0, 0]);
    const form = await gorevYaz('diger.c', 'formlar.kayit-onay-bekliyor', 'ORN-FORM-3 kaydı onay bekliyor');
    const f = await onaylar('diger.c', 'durum=bekleyen');
    assert.deepEqual(f.kayitlar.map((x) => x.id), [form], 'alıcı işlemi olmayan form onayı kayda bağlı kişiye görünür');
    assert.equal(f.sayaclar.bekleyen, 1);
    assert.deepEqual((await oku('diger.c', '/bildirimler/onaylar/sayac')).govde, { bekleyen: 1 });
  });

  test('geçmiş: kişinin kapanan onay görevleri, en yeni kapanış önce; başkasının ve onay dışı görev yok; gün sınırı veritabanının şimdisine göre', async () => {
    await gorevYaz('onayci.a', 'malzemeler.kart-onay-bekliyor', 'ORN-MK-6 eski kapanış', { gelisGun: 50, kapanisGun: 40 });
    await gorevYaz('onayci.b', 'malzemeler.kart-onay-bekliyor', 'ORN-MK-7 B kapandı', { gelisGun: 3, kapanisGun: 1 });
    await gorevYaz('onayci.a', 'toplantilar.aksiyon', 'ORN toplantı işi bitti', { gelisGun: 3, kapanisGun: 1 });
    await gorevYaz('onayci.a', 'degisiklik-yonetimi.ecn-kalite', 'ORN ECN teyidi verildi', { gelisGun: 3, kapanisGun: 1 });
    const otuz = await onaylar('onayci.a', 'durum=gecmis&gun=30');
    assert.deepEqual(otuz.kayitlar.map((s) => s.baslik), ['ORN-MK-3 kapandı']);
    assert.equal(otuz.kayitlar[0]?.sonuc, null, 'kararı bilinmeyen eski satırda sonuç boştur');
    const doksan = await onaylar('onayci.a', 'durum=gecmis&gun=90');
    assert.deepEqual(doksan.kayitlar.map((s) => s.baslik), ['ORN-MK-3 kapandı', 'ORN-MK-6 eski kapanış']);
    const tumu = await onaylar('onayci.a', 'durum=gecmis');
    assert.equal(tumu.kayitlar.length, 2);
    assert.equal(tumu.sayaclar.bekleyen, 2);
  });

  test('ONY-3: kararı bildiren kapanış her alıcının geçmişinde sonucu, karar vereni ve vekâleti gösterir; arşivdeki açık görev de kapanır; ikinci kapanış kararı değiştirmez', async () => {
    const TUR = 'malzemeler.kart-onay-bekliyor';
    await o().sahip.sorgu('INSERT INTO bildirim_olay_acik (tur, acik) VALUES ($1, true) ON CONFLICT (tur) DO UPDATE SET acik = true', [TUR]);
    await o().vt.tx((db) => bildirimGonder(db, { tur: TUR, kayitNo: 'ORN-K1', baslik: 'ORN kararlı kart', yol: '/malzemeler', kaynakKimlik: 'ORN-K1' }));
    await o().sahip.sorgu('UPDATE bildirim_kaydi SET okundu = now(), arsivlendi = now() WHERE tekil_anahtar = $1 AND kisi_id = $2', [`${TUR}:ORN-K1`, kim('onayci.b')]);
    await o().vt.tx((db) => bildirimKapat(db, { tur: TUR, kaynakKimlik: 'ORN-K1', karar: { sonuc: 'onaylandi', kisiId: kim('onayci.a'), vekaletenId: kim('diger.c') } }));
    await o().vt.tx((db) => bildirimKapat(db, { tur: TUR, kaynakKimlik: 'ORN-K1', karar: { sonuc: 'reddedildi', kisiId: kim('onayci.b') } }));
    for (const ad of ['onayci.a', 'onayci.b']) {
      const s = (await onaylar(ad, 'durum=gecmis&gun=30')).kayitlar.find((x) => x.baslik === 'ORN kararlı kart');
      assert.deepEqual([s?.sonuc, s?.kararVerenAdi, s?.vekaletenAdi], ['onaylandi', 'Deneme onayci.a', 'Deneme diger.c'], ad);
    }
    assert.deepEqual(await onayKarari(o().sahip, TUR, 'ORN-K1'), ['onaylandi', kim('onayci.a'), kim('diger.c')]);
  });

  test('ONY-3: açık görevde karar, karar vereni olmayan sonuç, sonucu olmayan karar veren ve bilinmeyen sonuç yazılamaz', async () => {
    const id = await gorevYaz('onayci.a', 'malzemeler.kart-onay-bekliyor', 'ORN kısıt', { gelisGun: 2, kapanisGun: 1 });
    const acik = await gorevYaz('diger.c', 'malzemeler.kart-onay-bekliyor', 'ORN kısıt açık');
    const yaz = (kayit: number, sonuc: string | null, veren: number | null, vekaleten: number | null = null) => o().sahip.sorgu(
      'UPDATE bildirim_kaydi SET karar_sonucu = $2, karar_veren_kisi_id = $3, karar_vekaleten_kisi_id = $4 WHERE id = $1', [kayit, sonuc, veren, vekaleten]);
    const a = kim('onayci.a');
    await assert.rejects(yaz(acik, 'onaylandi', a), /bildirim_kaydi_karar_yapildi/);
    await assert.rejects(yaz(id, 'onaylandi', null), /bildirim_kaydi_karar_butun/);
    await assert.rejects(yaz(id, null, a), /bildirim_kaydi_karar_butun/);
    await assert.rejects(yaz(id, null, null, a), /bildirim_kaydi_karar_butun/);
    await assert.rejects(yaz(id, 'belki', a), /bildirim_kaydi_karar_sonucu_gecerli/);
    await assert.rejects(yaz(id, 'onaylandi', 2147483647), /bildirim_kaydi_karar_veren_fk/);
    for (const sonuc of ['onaylandi', 'reddedildi', 'geri-cekildi', 'kapandi']) await yaz(id, sonuc, a, kim('onayci.b'));
  });

  test('oturumsuz istek 401', async () => {
    const c = await app.inject({ method: 'GET', url: '/api/bildirimler/onaylar' });
    assert.equal(c.statusCode, 401);
  });
});
