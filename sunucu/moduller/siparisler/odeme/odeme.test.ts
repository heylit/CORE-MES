import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { OdemeSecenegi, OdemeSecenekleriCevabi, SiparisBirimleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { ODEME_SECENEGI_ADI_VAR, YONTEM_VADELI_OLMAZ } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';

// 4341 D1: ödeme seçenekleri uçları (Sistem Ayarları > Siparişler) ve teklif satırı satış birimi sütunlarının göçü.
describe('4341: ödeme seçenekleri', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let satis = '';
  let operator = '';
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `sip-odeme-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  const liste = async (): Promise<OdemeSecenegi[]> => (await oku(yonetici, '/siparisler/odeme-secenekleri')).json<OdemeSecenekleriCevabi>().secenekler;
  async function ekle(tur: 'cesit' | 'yontem', ad: string, vadeli = false): Promise<OdemeSecenegi> {
    const c = await gonder(yonetici, '/siparisler/odeme-secenekleri/ekle', { tur, ad, vadeli });
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<OdemeSecenekleriCevabi>().secenekler.find((x) => x.tur === tur && x.ad === ad);
    assert.ok(s);
    return s;
  }

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_odeme');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    satis = (await girisYap('satis')).cerez;
    operator = (await girisYap('operator')).cerez;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  // Test veritabanı bütün göçlerle kurulur: boş tabloya göç C bugünkü sabit listeyi yazmıştır. Dolu tablo hali ilk-liste-goc.test.ts'te.
  test('T7 (göç C): ilk liste bugünkü 4 çeşit ve 4 yöntemdir, sırasıyla ve aktif', async () => {
    const ozet = (await liste()).map((s) => `${s.tur}:${s.ad}:${s.vadeli ? 'v' : '-'}:${s.aktif ? 'a' : 'p'}`);
    assert.deepEqual(ozet, [
      'cesit:Şimdi peşin:-:a', 'cesit:Terminde peşin:-:a', 'cesit:Terminden itibaren:v:a', 'cesit:Şimdiden itibaren:v:a',
      'yontem:Açık hesap:-:a', 'yontem:Çek:-:a', 'yontem:Nakit:-:a', 'yontem:Havale / EFT:-:a',
    ]);
  });

  test('T10 yetki: okuma siparisler.oku ya da ayarlar.yaz ister (operatör 403); yazma yalnız ayarlar.yaz (satış 403)', async () => {
    assert.equal((await oku(operator, '/siparisler/odeme-secenekleri')).statusCode, 403);
    assert.equal((await oku(satis, '/siparisler/odeme-secenekleri')).statusCode, 200, 'teklif ve sipariş yazan listeyi okur');
    assert.equal((await gonder(satis, '/siparisler/odeme-secenekleri/ekle', { tur: 'yontem', ad: 'ORN Senet', vadeli: false })).statusCode, 403);
    const s = await ekle('yontem', 'ORN Senet');
    assert.equal((await gonder(satis, `/siparisler/odeme-secenekleri/${s.id}/guncelle`, { ad: 'x', vadeli: false, aktif: true, surum: s.surum })).statusCode, 403);
  });

  test('ekleme türün sonuna sıralanır; düzenleme sürümle yazılır, eski sürüm 409; pasife alınır ve yeniden aktif olur', async () => {
    const a = await ekle('cesit', 'ORN Fatura tarihinden itibaren', true);
    const b = await ekle('cesit', 'ORN Teslimde peşin');
    assert.ok(b.sira > a.sira);
    assert.deepEqual([a.vadeli, a.aktif, b.vadeli], [true, true, false]);
    const p = await gonder(yonetici, `/siparisler/odeme-secenekleri/${b.id}/guncelle`, { ad: 'ORN Teslimde peşin', vadeli: false, aktif: false, surum: b.surum });
    assert.equal(p.statusCode, 200, p.body);
    assert.equal((await liste()).find((x) => x.id === b.id)?.aktif, false);
    const eski = await gonder(yonetici, `/siparisler/odeme-secenekleri/${b.id}/guncelle`, { ad: 'ORN Teslimde peşin', vadeli: false, aktif: true, surum: b.surum });
    assert.equal(eski.statusCode, 409, 'eski sürümle yazılmaz');
    const geri = await gonder(yonetici, `/siparisler/odeme-secenekleri/${b.id}/guncelle`, { ad: 'ORN Teslimde peşin', vadeli: false, aktif: true, surum: b.surum + 1 });
    assert.equal(geri.statusCode, 200, geri.body);
    assert.equal((await liste()).find((x) => x.id === b.id)?.aktif, true);
    assert.equal((await gonder(yonetici, '/siparisler/odeme-secenekleri/999999/guncelle', { ad: 'x', vadeli: false, aktif: true, surum: 1 })).statusCode, 404);
  });

  test('T6 (Risk r4): ad türünde tekil, büyük-küçük harf farkı sayılmaz; kısıt alanlı hata döner, 500 değil; başka türde aynı ad olur; I/i Türkçe harmanlamada da aynı', async () => {
    await ekle('yontem', 'ORN Çek');
    const ayni = await gonder(yonetici, '/siparisler/odeme-secenekleri/ekle', { tur: 'yontem', ad: 'orn çek', vadeli: false });
    assert.equal(ayni.statusCode, 409, ayni.body);
    assert.equal(ayni.json<{ mesaj: string }>().mesaj, ODEME_SECENEGI_ADI_VAR);
    await ekle('cesit', 'ORN Çek');
    const d = await ekle('yontem', 'ORN Havale');
    const cakisan = await gonder(yonetici, `/siparisler/odeme-secenekleri/${d.id}/guncelle`, { ad: 'ORN ÇEK', vadeli: false, aktif: true, surum: d.surum });
    assert.equal(cakisan.statusCode, 409, cakisan.body);
    await ekle('yontem', 'ORN-I');
    assert.equal((await gonder(yonetici, '/siparisler/odeme-secenekleri/ekle', { tur: 'yontem', ad: 'orn-i', vadeli: false })).statusCode, 409);
    // Test kümesi C.UTF-8'dir; Türkçe harmanlamada I/ı farkını dizin ifadesi kapatır (4045), ifadenin kendisi ölçülür.
    const dizin = await o().sahip.tek<{ tanim: string }>(
      "SELECT pg_get_indexdef(i.indexrelid) AS tanim FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relname = 'siparisler_odeme_secenegi_ad_tek' AND n.nspname = current_schema()",
    );
    assert.match(dizin?.tanim ?? '', /lower\(translate\(ad, 'IİıŞĞÜÖÇ'::text, 'iiişğüöç'::text\)\)/);
  });

  test('ODM-2: yöntem vadeli olmaz (ekleme ve düzenleme); boş ve uzun ad gövdede reddedilir', async () => {
    const v = await gonder(yonetici, '/siparisler/odeme-secenekleri/ekle', { tur: 'yontem', ad: 'ORN Vadeli yöntem', vadeli: true });
    assert.notEqual(v.statusCode, 500, v.body);
    assert.equal(v.json<{ mesaj: string }>().mesaj, YONTEM_VADELI_OLMAZ);
    const y = await ekle('yontem', 'ORN Nakit');
    const g = await gonder(yonetici, `/siparisler/odeme-secenekleri/${y.id}/guncelle`, { ad: 'ORN Nakit', vadeli: true, aktif: true, surum: y.surum });
    assert.equal(g.json<{ mesaj: string }>().mesaj, YONTEM_VADELI_OLMAZ, g.body);
    assert.equal((await gonder(yonetici, '/siparisler/odeme-secenekleri/ekle', { tur: 'yontem', ad: '  ', vadeli: false })).statusCode, 400);
    assert.equal((await gonder(yonetici, '/siparisler/odeme-secenekleri/ekle', { tur: 'yontem', ad: 'x'.repeat(61), vadeli: false })).statusCode, 400);
    assert.equal((await gonder(yonetici, '/siparisler/odeme-secenekleri/ekle', { tur: 'baska', ad: 'x', vadeli: false })).statusCode, 400);
  });

  test('ODM-4 (5047): seçenek ve satış birimi listesi kaydı açanı verir; düzenleyen yalnız düzenlenince gelir', async () => {
    const s = await ekle('yontem', 'ORN İz');
    const once = (await liste()).find((x) => x.id === s.id)?.iz;
    assert.notEqual(once?.acan.ad ?? null, null);
    assert.equal(once?.duzenleyen, null);
    const g = await gonder(yonetici, `/siparisler/odeme-secenekleri/${s.id}/guncelle`, { ad: 'ORN İz 2', vadeli: false, aktif: true, surum: s.surum });
    assert.equal(g.statusCode, 200, g.body);
    assert.equal((await liste()).find((x) => x.id === s.id)?.iz?.duzenleyen?.ad, once?.acan.ad);
    const b = await gonder(yonetici, '/siparisler/siparis-birimleri/ekle', { ad: 'ORN iz seti', katsayi: '4', temelBirim: 'adet' });
    assert.equal(b.statusCode, 200, b.body);
    const iz = b.json<SiparisBirimleriCevabi>().birimler.find((x) => x.ad === 'ORN iz seti')?.iz;
    assert.deepEqual([iz?.acan.ad, iz?.duzenleyen], [once?.acan.ad, null]);
  });

  test('T7 (göç B): teklif satırı satış birimi sütunları boş başlar; yarım doldurulamaz; sürüm fiyatına satış birimi fiyatı sütunu eklendi', async () => {
    const f = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma Ödeme', tur: 'musteri' });
    assert.equal(f.statusCode, 200, f.body);
    const firmaId = f.json<{ firma: { id: number } }>().firma.id;
    const t = await gonder(yonetici, '/siparisler/teklifler/ekle', {
      firmaId, baslik: 'ORN ödeme teklifi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: null, tanim: 'ORN kartsız parça', miktar: '10' }],
    });
    assert.equal(t.statusCode, 200, t.body);
    const teklifId = t.json<{ id: number }>().id;
    const satir = await o().sahip.tek<{ id: number; siparis_birimi_id: number | null; birim_miktari: string | null; birim_katsayisi: string | null }>(
      'SELECT id, siparis_birimi_id, birim_miktari::text, birim_katsayisi::text FROM siparisler_teklif_satiri WHERE teklif_id = $1', [teklifId],
    );
    assert.ok(satir);
    assert.deepEqual([satir.siparis_birimi_id, satir.birim_miktari, satir.birim_katsayisi], [null, null, null]);
    await assert.rejects(
      o().sahip.sorgu('UPDATE siparisler_teklif_satiri SET birim_miktari = 5 WHERE id = $1', [satir.id]),
      /siparisler_teklif_satiri_birim_butun/,
    );
    const sutun = await o().sahip.tek<{ is_nullable: string }>(
      "SELECT is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'siparisler_teklif_fiyati' AND column_name = 'birim_fiyati'",
    );
    assert.equal(sutun?.is_nullable, 'YES');
  });
});
