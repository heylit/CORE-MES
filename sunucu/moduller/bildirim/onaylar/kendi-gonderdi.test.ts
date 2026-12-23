import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { OnaylarCevabi } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import { BILDIRIM_TURLERI, type BildirimTuru } from '#paylasilan/sozlesme/bildirim.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { bildirimGonder, bildirimKapat, epostaAyarOkuyucusuKaydet } from '../disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../olay-anahtari.ts';

// 4663: onay yetkisi olan gönderen kendi kaydını Onaylar'da görür (D1); haber almaz (D2); kararı başkası verecekse satır sayıya girmez
// (D3). Olay modüllerin çağırdığı `bildirimGonder` ile yazılır; e-posta yalnız kuyruğa düşer (gönderim yok). Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';

describe('Onaylar: kendi gönderdiğim (4663, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): number => {
    const id = kisiler.get(ad);
    if (id === undefined) throw new Error(`kişi yok: ${ad}`);
    return id;
  };
  async function istek(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '' }, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  async function kisiEkle(kullaniciAdi: string, islemler: readonly string[]): Promise<void> {
    const rol = await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi.replace('.', '_')}`]);
    for (const islem of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol?.id, islem]);
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
      for (const r of kisi.roller) if (r.id !== rol?.id) await rolAl(db, yoneticiId, yeni, r.id);
      return yeni;
    });
    kisiler.set(kullaniciAdi, id);
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  const bekleyen = async (ad: string): Promise<OnaylarCevabi> => {
    const c = await istek(ad, 'GET', '/bildirimler/onaylar?durum=bekleyen');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde as OnaylarCevabi;
  };
  const gecmis = async (ad: string): Promise<OnaylarCevabi> => (await istek(ad, 'GET', '/bildirimler/onaylar?durum=gecmis')).govde as OnaylarCevabi;
  const menuSayisi = async (ad: string): Promise<unknown> => (await istek(ad, 'GET', '/bildirimler/onaylar/sayac')).govde;
  const zil = async (ad: string): Promise<{ okunmamis: number; gelen: number }> => {
    const s = (await istek(ad, 'GET', '/bildirimler/sayac')).govde as { okunmamis: number };
    const l = (await istek(ad, 'GET', '/bildirimler?durum=gelen&sayfa=1')).govde as { satirlar: unknown[] };
    return { okunmamis: s.okunmamis, gelen: l.satirlar.length };
  };
  const gonder = (tur: BildirimTuru, gonderen: string | null, kaynak: string | null, baslik = `ORN-${String(++sayac)} onay bekliyor`): Promise<number> =>
    o().vt.tx((db) => bildirimGonder(db, { tur, kayitNo: null, baslik, yol: BILDIRIM_TURLERI[tur].yol, kaynakKimlik: kaynak, haric: gonderen === null ? null : kim(gonderen) }));
  const kuyruktakiler = async (tur: string): Promise<number[]> => (await o().sahip.sorgu<{ kisiId: number }>(
    'SELECT kisi_id AS "kisiId" FROM bildirim_eposta_kuyrugu WHERE tur = $1 AND kisi_id IS NOT NULL ORDER BY kisi_id', [tur])).map((r) => r.kisiId);
  const acikSatirlar = async (ad: string, anahtar: string): Promise<{ kendi: boolean }[]> => o().sahip.sorgu(
    'SELECT kendi_gonderdi AS kendi FROM bildirim_kaydi WHERE kisi_id = $1 AND tekil_anahtar = $2 AND yapildi IS NULL', [kim(ad), anahtar]);
  const ayar = async (anahtar: string, deger: boolean): Promise<void> => {
    const c = await istek('yonetici', 'POST', `/ayarlar/${anahtar}/degistir`, { deger });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  before(async () => {
    // E-posta kanalı açık (kurum içi kip); kuyruğa yazılır, gönderim işi koşmaz.
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:2525', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok',
    });
    // Sunucuda kablolama bağlar; ayar okuyucusu olmadan dört göz ve e-posta kipi varsayılandan okunurdu.
    epostaAyarOkuyucusuKaydet(sistemAyariOku);
    ortam = await testVeritabaniKur('bildirim_kendi_gonderdi');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    kisiler.set('yonetici', yoneticiId);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    await ayar('bildirim.eposta', true);
    const k = await istek('yonetici', 'POST', '/ayarlar/bildirim.eposta-kipi/degistir', { deger: 'kurum-ici' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    await kisiEkle('alici.a', ['satin-alma.onayla', 'malzemeler.onayla', 'finans.onay', 'stok.sayim-onayla', 'sayfa.onaylar']);
    await kisiEkle('alici.b', ['satin-alma.onayla', 'malzemeler.onayla', 'finans.onay', 'stok.sayim-onayla', 'sayfa.onaylar']);
    await kisiEkle('talep.c', ['satin-alma.talep-ac']);
  });
  after(async () => { epostaAyarOkuyucusuKaydet(null); await app?.close(); await ortam?.kaldir(); });

  test('D1-D2: onay yetkili gönderen kendi satırını "onaylayabilir" ile görür, sayıya girer; zil, liste ve e-posta yok; öteki onaycı olağan alır', async () => {
    const tur = 'satin-alma.talep-onay-bekliyor';
    await ayar('satin-alma.dort-goz', false);
    const zilOnce = await zil('alici.a');
    await gonder(tur, 'alici.a', 'ORN-T1', 'ORN-T1 onay bekliyor');
    const a = await bekleyen('alici.a');
    const satir = a.kayitlar.find((s) => s.baslik === 'ORN-T1 onay bekliyor');
    assert.equal(satir?.kendiGonderdi, 'onaylayabilir');
    // 4665: tür kökü /satin-alma (talep onayı talebin sayfasında, karar onayı Onaylar'da); satır gönderilen yolu taşır.
    assert.equal(satir?.yol, '/satin-alma', 'satır bildirimin yolunu taşır');
    assert.equal(a.sayaclar.bekleyen, 1);
    assert.deepEqual(await menuSayisi('alici.a'), { bekleyen: 1 });
    assert.deepEqual(await zil('alici.a'), zilOnce, 'gönderenin zili ve bildirim listesi değişmez');
    const b = await bekleyen('alici.b');
    assert.equal(b.kayitlar.find((s) => s.baslik === 'ORN-T1 onay bekliyor')?.kendiGonderdi, null);
    const kuyruk = await kuyruktakiler(tur);
    assert.deepEqual([kuyruk.includes(kim('alici.a')), kuyruk.includes(kim('alici.b'))], [false, true], 'e-posta yalnız öteki onaycıya');
  });

  test('aynı kayıt yeniden gönderilince gönderende ikinci açık satır yok', async () => {
    await gonder('satin-alma.talep-onay-bekliyor', 'alici.a', 'ORN-T1', 'ORN-T1 onay bekliyor');
    assert.deepEqual(await acikSatirlar('alici.a', 'satin-alma.talep-onay-bekliyor:ORN-T1'), [{ kendi: true }]);
    assert.equal((await bekleyen('alici.a')).sayaclar.bekleyen, 1);
  });

  test('karar verilince gönderenin satırı da kapanır ve geçmişe rozetiyle geçer', async () => {
    await o().vt.tx((db) => bildirimKapat(db, { tur: 'satin-alma.talep-onay-bekliyor', kaynakKimlik: 'ORN-T1' }));
    assert.equal((await bekleyen('alici.a')).kayitlar.length, 0);
    assert.equal((await bekleyen('alici.b')).kayitlar.length, 0);
    const g = await gecmis('alici.a');
    assert.deepEqual(g.kayitlar.map((s) => [s.baslik, s.kendiGonderdi]), [['ORN-T1 onay bekliyor', 'onaylayabilir']]);
  });

  test('onay yetkisi olmayan gönderende satır oluşmaz; kimliksiz olayda da oluşmaz', async () => {
    await gonder('satin-alma.talep-onay-bekliyor', 'talep.c', 'ORN-T2');
    assert.deepEqual(await acikSatirlar('talep.c', 'satin-alma.talep-onay-bekliyor:ORN-T2'), []);
    await o().vt.tx((db) => bildirimKapat(db, { tur: 'satin-alma.talep-onay-bekliyor', kaynakKimlik: 'ORN-T2' }));
    const once = (await bekleyen('alici.a')).kayitlar.length;
    await gonder('satin-alma.talep-onay-bekliyor', 'alici.a', null);
    assert.equal((await bekleyen('alici.a')).kayitlar.length, once, 'kimliksiz olay kapatılamaz; gönderene satır açılmaz');
  });

  test('D3: dört göz açıkken satır "başka biri onaylamalı" yazar, sayıya girmez; ayar kapanınca sayıya girer', async () => {
    await ayar('malzemeler.dort-goz', true);
    await gonder('malzemeler.kart-onay-bekliyor', 'alici.a', 'ORN-MK-1', 'ORN-MK-1 kartı');
    const acik = await bekleyen('alici.a');
    assert.equal(acik.kayitlar.find((s) => s.baslik === 'ORN-MK-1 kartı')?.kendiGonderdi, 'baskasi-onaylar');
    assert.equal(acik.sayaclar.bekleyen, 0);
    assert.deepEqual(await menuSayisi('alici.a'), { bekleyen: 0 });
    await ayar('malzemeler.dort-goz', false);
    const kapali = await bekleyen('alici.a');
    assert.equal(kapali.kayitlar.find((s) => s.baslik === 'ORN-MK-1 kartı')?.kendiGonderdi, 'onaylayabilir');
    assert.equal(kapali.sayaclar.bekleyen, 1);
    await o().vt.tx((db) => bildirimKapat(db, { tur: 'malzemeler.kart-onay-bekliyor', kaynakKimlik: 'ORN-MK-1' }));
  });

  test('4745: kendi sayım farkı ayara dokunulmamışken "onaylayabilir" ve sayılır; dört göz açılınca "başka biri onaylamalı", sayılmaz', async () => {
    const tur = 'stok.sayim-farki-onay-bekliyor';
    await gonder(tur, 'alici.a', 'ORN-SF-1', 'ORN-SF-1 sayım farkı');
    const durum = async () => {
      const a = await bekleyen('alici.a');
      return [a.kayitlar.find((s) => s.baslik === 'ORN-SF-1 sayım farkı')?.kendiGonderdi, a.sayaclar.bekleyen];
    };
    assert.deepEqual(await durum(), ['onaylayabilir', 1]);
    await ayar('stok.sayim-dort-goz', true);
    assert.deepEqual(await durum(), ['baskasi-onaylar', 0]);
    await ayar('stok.sayim-dort-goz', false);
    assert.deepEqual(await durum(), ['onaylayabilir', 1]);
    await o().vt.tx((db) => bildirimKapat(db, { tur, kaynakKimlik: 'ORN-SF-1' }));
  });

  test('D3: modülün gönderene kararı hiç vermediği tür (finans) ayardan bağımsız "başka biri onaylamalı"', async () => {
    await gonder('finans.onay-bekliyor', 'alici.a', 'ORN-FN-1', 'ORN-FN-1 işlemi');
    const a = await bekleyen('alici.a');
    assert.equal(a.kayitlar.find((s) => s.baslik === 'ORN-FN-1 işlemi')?.kendiGonderdi, 'baskasi-onaylar');
    assert.equal(a.sayaclar.bekleyen, 0);
    await o().vt.tx((db) => bildirimKapat(db, { tur: 'finans.onay-bekliyor', kaynakKimlik: 'ORN-FN-1' }));
  });

  test('başkası yeniden gönderince önceki gönderenin satırı olağan satıra döner ve e-postasını alır; açık satır yine tek', async () => {
    const tur = 'satin-alma.talep-onay-bekliyor';
    await o().sahip.sorgu('DELETE FROM bildirim_eposta_kuyrugu');
    await gonder(tur, 'alici.a', 'ORN-T3', 'ORN-T3 onay bekliyor');
    await gonder(tur, 'alici.b', 'ORN-T3', 'ORN-T3 onay bekliyor');
    assert.deepEqual(await acikSatirlar('alici.a', `${tur}:ORN-T3`), [{ kendi: false }]);
    assert.equal((await bekleyen('alici.a')).kayitlar.find((s) => s.baslik === 'ORN-T3 onay bekliyor')?.kendiGonderdi, null);
    assert.equal((await zil('alici.a')).okunmamis > 0, true);
    assert.deepEqual(await acikSatirlar('alici.b', `${tur}:ORN-T3`), [{ kendi: false }], 'B ilk gönderimin olağan satırını tutar; kendi satırı açılmaz');
    const kuyruk = await kuyruktakiler(tur);
    assert.deepEqual([kuyruk.includes(kim('alici.a')), kuyruk.includes(kim('alici.b'))], [true, true]);
  });
});
