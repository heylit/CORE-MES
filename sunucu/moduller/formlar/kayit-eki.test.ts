// Doldurulan forma dosya ekleme (4886 D2b) gerçek PostgreSQL ve gerçek girişle: kim açar, kim ekler ve siler, sınırlar, yarış, geçmiş.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { rolluGiris } from '#cekirdek/test-yetki.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { DOSYA_PARCASI } from '#paylasilan/sozlesme/dosya.ts';
import { FORM_EKI_AZAMI_BAYT } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import type { FormEkleriCevabi, KayitCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const resim = (not: string, boy = 0) => Buffer.concat([PNG, Buffer.from(not), Buffer.alloc(boy)]);
const ICERIK = { ogeler: [
  { anahtar: 'miktar', baslik: 'Miktar', tur: 'alan', tip: 'sayi' },
  { anahtar: 'foto', baslik: 'Fotoğraf', tur: 'ek', enCok: 2, zorunlu: true },
  { anahtar: 'belge', baslik: 'Belge', tur: 'ek', enCok: 3 },
] };

describe('form kaydına dosya ekleme', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let tasarimci = '';
  let hazirlayan = '';
  let baskasi = '';
  let onaylayan = '';
  let kategoriId = 0;
  let sira = 0;

  before(async () => {
    ortam = await testVeritabaniKur('formlar_eki');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const cerez = rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur });
    tasarimci = await cerez(['formlar.sablon-yaz', 'formlar.ayar-yaz', 'formlar.oku']);
    hazirlayan = await cerez(['formlar.oku', 'formlar.doldur']);
    baskasi = await cerez(['formlar.oku', 'formlar.doldur']);
    onaylayan = await cerez(['formlar.oku', 'formlar.onayla']);
    const kat = tamam(await istek(tasarimci, 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'KAL', ad: 'Kalite' })) as { kategoriler: { id: number }[] };
    kategoriId = kat.kategoriler[0]?.id ?? 0;
  });
  after(async () => {
    await app.close();
    await ortam.kaldir();
  });

  const istek = (cerez: string, method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>, kimlik: string = randomUUID()) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, ...(payload === undefined ? {} : { payload }) });
  const tamam = (r: { statusCode: number; body: string; json: () => unknown }): unknown => {
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  const yukle = async (cerez: string, veri: Buffer): Promise<string> => {
    const ozet = createHash('sha256').update(veri).digest('hex');
    const toplam = Math.max(1, Math.ceil(veri.length / DOSYA_PARCASI));
    for (let i = 0; i < toplam; i += 1) {
      tamam(await istek(cerez, 'POST', `/dosyalar/${ozet}/parca`, { sira: i, toplam, veri: veri.subarray(i * DOSYA_PARCASI, (i + 1) * DOSYA_PARCASI).toString('base64') }));
    }
    return ozet;
  };
  const kayitAc = async (icerik: unknown = ICERIK): Promise<KayitCevabi> => {
    sira += 1;
    const bilgi = { kod: `ORN-EK-${String(sira)}`, ad: 'ORN-Hasar formu', kategoriId, yon: 'dikey' };
    const e = tamam(await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi })) as { id: number; surum: number };
    const k = tamam(await istek(tasarimci, 'POST', `/formlar/tasarim/${String(e.id)}/kaydet`, { bilgi, icerik, surum: e.surum })) as { surum: number };
    tamam(await istek(tasarimci, 'POST', `/formlar/tasarim/${String(e.id)}/yayinla`, { revNo: '00', revTarihi: '2026-12-24', ozet: 'ORN-İlk yayın', surum: k.surum }));
    return tamam(await istek(hazirlayan, 'POST', `/formlar/sablonlar/${String(e.id)}/kayit-ac`, {})) as KayitCevabi;
  };
  const ekle = (cerez: string, id: number, oge: string, ozet: string, ad = 'ORN-foto.png') => istek(cerez, 'POST', `/formlar/kayitlar/${String(id)}/ek-ekle`, { oge, ozet, ad });
  const kaldir = (cerez: string, id: number, oge: string, ozet: string) => istek(cerez, 'POST', `/formlar/kayitlar/${String(id)}/ekler/${oge}/${ozet}/kaldir`);
  const ac = (cerez: string, id: number, oge: string, ozet: string) => istek(cerez, 'GET', `/formlar/kayitlar/${String(id)}/ekler/${oge}/${ozet}/dosya`);
  const kayit = async (cerez: string, id: number) => tamam(await istek(cerez, 'GET', `/formlar/kayitlar/${String(id)}`)) as KayitCevabi;
  const cevaplar = { miktar: { deger: '4' } };

  test('hazırlayan ekler, kaydı okuyan açar; okuyamayan ve başka adresi deneyen bulunamadı alır', async () => {
    const k = await kayitAc();
    const veri = resim('ORN-1');
    const ozet = await yukle(hazirlayan, veri);
    const c = tamam(await ekle(hazirlayan, k.id, 'foto', ozet)) as FormEkleriCevabi;
    assert.deepEqual(c.ekler['foto']?.map((d) => [d.ozet, d.ad, d.tur, d.boyut]), [[ozet, 'ORN-foto.png', 'png', veri.length]]);
    assert.deepEqual(c.ekGecmisi, []);
    // İçerik veritabanındadır: gece yedeğine formla birlikte girer.
    assert.deepEqual(await ortam.vt.tx((db) => db.sorgu('SELECT depo FROM dosya WHERE ozet = $1', [ozet])), [{ depo: 'vt' }]);
    for (const okur of [hazirlayan, onaylayan]) {
      const r = await ac(okur, k.id, 'foto', ozet);
      assert.equal(r.statusCode, 200);
      assert.equal(r.headers['content-type'], 'image/png');
      assert.deepEqual(r.rawPayload, veri);
    }
    assert.equal((await ac(baskasi, k.id, 'foto', ozet)).statusCode, 404);
    assert.equal((await ac(hazirlayan, k.id, 'belge', ozet)).statusCode, 404);
    const oteki = await kayitAc();
    assert.equal((await ac(hazirlayan, oteki.id, 'foto', ozet)).statusCode, 404);
  });

  test('yalnız hazırlayan, yalnız kendi yüklediğini, yalnız ek alanına ekler', async () => {
    const k = await kayitAc();
    const ozet = await yukle(hazirlayan, resim('ORN-2'));
    assert.equal((await ekle(baskasi, k.id, 'foto', ozet)).statusCode, 404);
    assert.equal((await ekle(onaylayan, k.id, 'foto', ozet)).statusCode, 403);
    assert.equal((await ekle(hazirlayan, k.id, 'miktar', ozet)).statusCode, 400);
    assert.equal((await ekle(hazirlayan, k.id, 'yok', ozet)).statusCode, 400);
    const baskaninki = await yukle(baskasi, resim('ORN-3'));
    assert.equal((await ekle(hazirlayan, k.id, 'foto', baskaninki)).statusCode, 400);
    tamam(await ekle(hazirlayan, k.id, 'foto', ozet));
    assert.equal((await kaldir(baskasi, k.id, 'foto', ozet)).statusCode, 404);
    assert.deepEqual(Object.keys((await kayit(hazirlayan, k.id)).ekler), ['foto']);
    // Cevapla ek yazılmaz.
    assert.equal((await istek(hazirlayan, 'POST', `/formlar/kayitlar/${String(k.id)}/kaydet`, { cevaplar: { foto: { ekler: [1] } }, surum: k.surum })).statusCode, 400);
  });

  test('tür ve boy sunucuda denetlenir', async () => {
    const k = await kayitAc();
    const metin = await yukle(hazirlayan, Buffer.from('ORN düz metin\n'));
    assert.equal((await ekle(hazirlayan, k.id, 'belge', metin, 'ORN-resim.png')).statusCode, 400);
    const buyuk = await yukle(hazirlayan, resim('ORN-4', FORM_EKI_AZAMI_BAYT));
    assert.equal((await ekle(hazirlayan, k.id, 'belge', buyuk)).statusCode, 413);
    const pdf = await yukle(hazirlayan, Buffer.from('%PDF-1.7 ORN'));
    tamam(await ekle(hazirlayan, k.id, 'belge', pdf, 'ORN-rapor.pdf'));
  });

  test('en çok sayısı aynı anda gelen isteklerde de aşılmaz; yinelenen istek ikinci dosya açmaz', async () => {
    const k = await kayitAc();
    const ozetler = [];
    for (const n of [1, 2, 3, 4]) ozetler.push(await yukle(hazirlayan, resim(`ORN-5-${String(n)}`)));
    const sonuc = await Promise.all(ozetler.map((o) => ekle(hazirlayan, k.id, 'foto', o)));
    assert.deepEqual(sonuc.map((r) => r.statusCode).toSorted(), [200, 200, 400, 400]);
    const ekler = (await kayit(hazirlayan, k.id)).ekler['foto'] ?? [];
    assert.equal(ekler.length, 2);
    // Dolu alanda bağlı dosyanın yinelenmesi hata değildir, sayıyı değiştirmez.
    const yine = tamam(await ekle(hazirlayan, k.id, 'foto', ekler[0]?.ozet ?? '')) as FormEkleriCevabi;
    assert.equal(yine.ekler['foto']?.length, 2);
    const olay = await ortam.vt.tx((db) => db.sorgu(`SELECT id FROM formlar_kayit_olayi WHERE kayit_id = $1 AND olay = 'ek-ekledi'`, [k.id]));
    assert.equal(olay.length, 2);
  });

  test('cevap yazılıyken eklenir: sürüm değişmez, sonraki kaydetme çakışmaz ve ek kalır', async () => {
    const k = await kayitAc();
    tamam(await ekle(hazirlayan, k.id, 'foto', await yukle(hazirlayan, resim('ORN-6'))));
    const s = tamam(await istek(hazirlayan, 'POST', `/formlar/kayitlar/${String(k.id)}/kaydet`, { cevaplar, surum: k.surum })) as KayitCevabi;
    assert.deepEqual(s.cevaplar, cevaplar);
    assert.equal(s.ekler['foto']?.length, 1);
  });

  test('silinen ek geri alınır: içerik yeniden yüklenmeden aynı dosya bağlanır ve açılır', async () => {
    const k = await kayitAc();
    const ozet = await yukle(hazirlayan, resim('ORN-9'));
    tamam(await ekle(hazirlayan, k.id, 'foto', ozet, 'ORN-dokuz.png'));
    tamam(await kaldir(hazirlayan, k.id, 'foto', ozet));
    assert.equal((await ac(hazirlayan, k.id, 'foto', ozet)).statusCode, 404);
    tamam(await ekle(hazirlayan, k.id, 'foto', ozet, 'ORN-dokuz.png'));
    assert.equal((await kayit(hazirlayan, k.id)).ekler['foto']?.[0]?.ad, 'ORN-dokuz.png');
    assert.equal((await ac(hazirlayan, k.id, 'foto', ozet)).statusCode, 200);
  });

  test('zorunlu ek yoksa gönderilmez; onaydayken kilitlidir; geri dönünce değişiklik geçmişte görünür; onaylanınca silinmez', async () => {
    const k = await kayitAc();
    const yol = `/formlar/kayitlar/${String(k.id)}`;
    const eksik = await istek(hazirlayan, 'POST', `${yol}/onaya-gonder`, { cevaplar, surum: k.surum });
    assert.equal(eksik.statusCode, 400);
    assert.match(eksik.body, /Fotoğraf: en az bir dosya ekleyin/);
    const [bir, iki] = [await yukle(hazirlayan, resim('ORN-7')), await yukle(hazirlayan, resim('ORN-8'))];
    tamam(await ekle(hazirlayan, k.id, 'foto', bir, 'ORN-bir.png'));
    const g = tamam(await istek(hazirlayan, 'POST', `${yol}/onaya-gonder`, { cevaplar, surum: k.surum })) as KayitCevabi;
    assert.equal((await ekle(hazirlayan, k.id, 'foto', iki)).statusCode, 422);
    assert.equal((await kaldir(hazirlayan, k.id, 'foto', bir)).statusCode, 422);
    const geri = tamam(await istek(onaylayan, 'POST', `${yol}/geri-gonder`, { neden: 'ORN-Net çekin', surum: g.surum })) as KayitCevabi;
    tamam(await kaldir(hazirlayan, k.id, 'foto', bir));
    tamam(await ekle(hazirlayan, k.id, 'foto', iki, 'ORN-iki.png'));
    const g2 = tamam(await istek(hazirlayan, 'POST', `${yol}/onaya-gonder`, { cevaplar, surum: geri.surum })) as KayitCevabi;
    assert.deepEqual((await kayit(onaylayan, k.id)).ekGecmisi.map((o) => [o.olay, o.oge, o.ad]), [['ek-sildi', 'foto', 'ORN-bir.png'], ['ek-ekledi', 'foto', 'ORN-iki.png']]);
    assert.equal((await ac(onaylayan, k.id, 'foto', bir)).statusCode, 404);
    tamam(await istek(onaylayan, 'POST', `${yol}/onayla`, { surum: g2.surum }));
    assert.equal((await kaldir(hazirlayan, k.id, 'foto', iki)).statusCode, 422);
    assert.equal((await ac(hazirlayan, k.id, 'foto', iki)).statusCode, 200);
  });

  test('silme ile onaya gönderme aynı anda gelirse form zorunlu eki olmadan onaya gitmez', async () => {
    for (let n = 0; n < 8; n += 1) {
      const k = await kayitAc();
      const ozet = await yukle(hazirlayan, resim(`ORN-10-${String(n)}`));
      tamam(await ekle(hazirlayan, k.id, 'foto', ozet));
      const [sil, gonder] = await Promise.all([kaldir(hazirlayan, k.id, 'foto', ozet), istek(hazirlayan, 'POST', `/formlar/kayitlar/${String(k.id)}/onaya-gonder`, { cevaplar, surum: k.surum })]);
      assert.ok((sil.statusCode === 200 && gonder.statusCode === 400) || (sil.statusCode === 422 && gonder.statusCode === 200), `${String(sil.statusCode)} ${String(gonder.statusCode)}`);
    }
  });

  test('zorunlu işareti olmayan eski form eksiz onaya gider', async () => {
    const k = await kayitAc({ ogeler: [{ anahtar: 'foto', baslik: 'Fotoğraf', tur: 'ek', enCok: 3 }] });
    assert.equal(tamam(await istek(hazirlayan, 'POST', `/formlar/kayitlar/${String(k.id)}/onaya-gonder`, { cevaplar: {}, surum: k.surum })) !== null, true);
  });

  const secim = { anahtar: 'sonuc', baslik: 'Sonuç', tur: 'alan', tip: 'secim', secenekler: ['Kabul', 'Ret'], zorunlu: true };
  const retse = { kosul: { oge: 'sonuc', degerler: ['Ret'] } };
  const KURALLI = { ogeler: [
    secim,
    { anahtar: 'neden', baslik: 'Neden', tur: 'alan', tip: 'metin', zorunlu: true, ...retse },
    { anahtar: 'foto', baslik: 'Fotoğraf', tur: 'ek', enCok: 2, zorunlu: true, ...retse },
    { anahtar: 'liste', baslik: 'Kontrol', tur: 'kontrol-maddeleri', maddeler: ['ORN-1'], ...retse },
    { anahtar: 'a', baslik: 'A', tur: 'alan', tip: 'sayi' },
    { anahtar: 'b', baslik: 'B', tur: 'alan', tip: 'sayi', ...retse },
    { anahtar: 'toplam', baslik: 'Toplam', tur: 'alan', tip: 'sayi', zorunlu: true, hesap: { islem: 'topla', kaynaklar: [{ oge: 'a', sutun: null }, { oge: 'b', sutun: null }] } },
  ] };
  const HEPSI = { neden: { deger: 'ORN-çizik' }, liste: { maddeler: [{ cevap: 'uygun', aciklama: null }] }, a: { deger: '2' }, b: { deger: '3' }, toplam: { deger: '999' } };

  test('koşul ve hesap: gizlenen cevap yazılmaz ve göndermeyi engellemez, sonucu sunucu hesaplar', async () => {
    const k = await kayitAc(KURALLI);
    const yol = `/formlar/kayitlar/${String(k.id)}`;
    const ozet = await yukle(hazirlayan, resim('ORN-11'));
    tamam(await ekle(hazirlayan, k.id, 'foto', ozet, 'ORN-on bir.png'));
    const ret = tamam(await istek(hazirlayan, 'POST', `${yol}/kaydet`, { cevaplar: { ...HEPSI, sonuc: { deger: 'Ret' } }, surum: k.surum })) as KayitCevabi;
    assert.deepEqual(ret.cevaplar, { ...HEPSI, sonuc: { deger: 'Ret' }, toplam: { deger: '5' } });
    // Taslakta gizlenen alanın cevabı düşer, dosyası durur: seçim geri alınabilir.
    const taslak = tamam(await istek(hazirlayan, 'POST', `${yol}/kaydet`, { cevaplar: { ...HEPSI, sonuc: { deger: 'Kabul' } }, surum: ret.surum })) as KayitCevabi;
    const kalan = { sonuc: { deger: 'Kabul' }, a: { deger: '2' }, toplam: { deger: '2' } };
    assert.deepEqual([taslak.cevaplar, taslak.ekler['foto']?.length], [kalan, 1]);
    const g = tamam(await istek(hazirlayan, 'POST', `${yol}/onaya-gonder`, { cevaplar: { ...HEPSI, sonuc: { deger: 'Kabul' } }, surum: taslak.surum })) as KayitCevabi;
    assert.deepEqual([g.durum, g.cevaplar, g.ekler], ['onay-bekliyor', kalan, {}]);
    assert.equal((await ac(onaylayan, k.id, 'foto', ozet)).statusCode, 404);
    const silme = await ortam.vt.tx((db) => db.sorgu(`SELECT ek_oge, ek_ad FROM formlar_kayit_olayi WHERE kayit_id = $1 AND olay = 'ek-sildi'`, [k.id]));
    assert.deepEqual(silme, [{ ek_oge: 'foto', ek_ad: 'ORN-on bir.png' }]);
  });

  test('koşul tutunca zorunlu alanlar aranır; düşen gönderme dosyayı silmez', async () => {
    const k = await kayitAc(KURALLI);
    const gonder = (cevap: Record<string, unknown>) => istek(hazirlayan, 'POST', `/formlar/kayitlar/${String(k.id)}/onaya-gonder`, { cevaplar: cevap, surum: k.surum });
    const eksik = await gonder({ sonuc: { deger: 'Ret' } });
    assert.equal(eksik.statusCode, 400);
    for (const ad of ['Neden zorunlu', 'Fotoğraf: en az bir', 'ORN-1']) assert.match(eksik.body, new RegExp(ad));
    assert.doesNotMatch(eksik.body, /Toplam zorunlu/);
    tamam(await ekle(hazirlayan, k.id, 'foto', await yukle(hazirlayan, resim('ORN-12'))));
    assert.equal((await gonder({})).statusCode, 400);
    assert.equal((await kayit(hazirlayan, k.id)).ekler['foto']?.length, 1);
  });

  test('bozuk kuralı olan form yayımlanmaz', async () => {
    const bilgi = { kod: 'ORN-KURAL-1', ad: 'ORN-Kural', kategoriId, yon: 'dikey' };
    const e = tamam(await istek(tasarimci, 'POST', '/formlar/tasarim/ekle', { bilgi })) as { id: number; surum: number };
    const t = tamam(await istek(tasarimci, 'POST', `/formlar/tasarim/${String(e.id)}/kaydet`, { bilgi, icerik: { ogeler: KURALLI.ogeler.toReversed() }, surum: e.surum })) as { surum: number };
    const r = await istek(tasarimci, 'POST', `/formlar/tasarim/${String(e.id)}/yayinla`, { revNo: '00', revTarihi: '2026-12-24', ozet: 'ORN-İlk yayın', surum: t.surum });
    assert.equal(r.statusCode, 400);
    assert.match(r.body, /üstünde olmalı/);
  });
});
