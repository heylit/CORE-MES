import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { agHatasiniYorumla, cevabiYorumla, gunlukSatiri, gunlukTekrarlariniTopla, kopruBeklemesi, okumaHataIletisi, sonucBasligi, type KopruSonucu } from './kurallar.ts';

// 4092: Logo lisansı dolu iken asıl neden ekranda ve günlükte görünür; yeniden deneme davranışı değişmez. Sentetik cevaplar (sahte yardımcı biçimi).
const SIMDI = new Date('2026-12-01T10:01:00.000Z');
const YENI = { success: false, error: 'Logo UserLogin false: [code=-93] Kullanıcı sayısı limiti aşılmıştır', neden: 'baglanamadi', adim: 'UserLogin', kod: -93, ileti: '[code=-93] Kullanıcı sayısı limiti aşılmıştır', beklemeSn: 0 };
const ileti = (r: KopruSonucu): string => (r.tur === 'ulasilamadi' ? r.ileti : '');

describe('4092: lisans dolu sınıflaması', () => {
  test('yeni yardımcı kod -93: başlık "Logo lisansı dolu", ileti okumanın sürdüğünü söyler; tür ve bekleme aynı', () => {
    const r = cevabiYorumla(503, YENI as never, SIMDI);
    assert.equal(r.tur, 'ulasilamadi');
    assert.equal(kopruBeklemesi(r), undefined);
    assert.match(ileti(r), /^Logo lisansı dolu\. Logo'da boş kullanıcı lisansı yok; okuma sürüyor, yazmalar bekliyor\. Bir Logo oturumu kapanınca kendiliğinden gönderilir\./);
    assert.equal(sonucBasligi('ulasilamadi', ileti(r)), 'Logo lisansı dolu');
    assert.equal(okumaHataIletisi('ulasilamadi', ileti(r)), ileti(r), 'başlık iki kez yazılmaz');
  });

  test('eski biçimli cevap ("Logo Connect false: Kullanıcı sayısı limiti aşılmıştır.") da lisans dolu; bekleme yok', () => {
    const r = cevabiYorumla(503, { success: false, error: 'Logo Connect false: Kullanıcı sayısı limiti aşılmıştır.' }, SIMDI);
    assert.equal(r.tur, 'ulasilamadi');
    assert.equal(kopruBeklemesi(r), undefined);
    assert.match(ileti(r), /^Logo lisansı dolu\. .* Logo: Logo Connect false: Kullanıcı sayısı limiti aşılmıştır\.$/);
    assert.equal(sonucBasligi('ulasilamadi', 'Köprü 503 verdi: Logo oturumu açılamadı. Logo Connect false: Kullanıcı sayısı limiti aşılmıştır.'), 'Logo lisansı dolu',
      'canlıdaki eski kayıtlar da aynı başlığı alır');
  });

  test('bekleme cevabı: asıl neden korunur, yeniden deneme saati görünür; bekleme süresi yardımcınınki', () => {
    const bekleme = {
      success: false, neden: 'baglanamadi', adim: 'UserLogin', kod: -93, ileti: '[code=-93] Kullanıcı sayısı limiti aşılmıştır', beklemeSn: 180,
      error: 'Logo oturumu açılamadı; Logo lisansının bırakılması bekleniyor, 180 sn içinde yeniden denenmez. Son hata: Logo UserLogin false: [code=-93] Kullanıcı sayısı limiti aşılmıştır',
    };
    const r = cevabiYorumla(503, bekleme as never, SIMDI);
    assert.equal(kopruBeklemesi(r), 180_000);
    assert.match(ileti(r), /^Logo lisansı dolu · yeniden deneme 13:04\. /);
    assert.match(ileti(r), /Logo: \[code=-93\] Kullanıcı sayısı limiti/);
    const eski = cevabiYorumla(503, { success: false, error: 'Logo oturumu açılamadı; Logo lisansının bırakılması bekleniyor, 5 dakika içinde yeniden denenmez. Son hata: Logo Connect false: Kullanıcı sayısı limiti aşılmıştır.' }, SIMDI);
    assert.match(ileti(eski), /^Logo lisansı dolu · yeniden deneme 13:06\. /);
    assert.equal(kopruBeklemesi(eski), undefined, 'eski yardımcının süresi yalnız gösterilir, yeniden deneme belgenin beklemesiyle');
  });

  test('ayırım: yardımcı kapalı "ulaşılamadı", oturum açılamadı ayrı başlık; lisans olmayan eski 503 lisans sayılmaz', () => {
    const kapali = agHatasiniYorumla({ zamanAsimi: false, kod: 'ECONNREFUSED' });
    assert.equal(sonucBasligi(kapali.tur, ileti(kapali)), 'Logo yardımcısına ulaşılamadı');
    assert.match(okumaHataIletisi(kapali.tur, ileti(kapali)), /^Logo yardımcısına ulaşılamadı: Köprüye ulaşılamadı \(ECONNREFUSED\)/);
    const firma = cevabiYorumla(503, { success: false, neden: 'baglanamadi', adim: 'CompanyLogin', kod: -7, ileti: 'x', beklemeSn: 0 } as never, SIMDI);
    assert.equal(sonucBasligi(firma.tur, ileti(firma)), 'Logo oturumu açılamadı');
    const kodsuz = cevabiYorumla(503, { success: false, error: 'Logo UserLogin false: Kullanıcı sayısı limiti aşılmıştır', neden: 'baglanamadi', adim: 'UserLogin', ileti: null, beklemeSn: 0 } as never, SIMDI);
    assert.equal(sonucBasligi(kodsuz.tur, ileti(kodsuz)), 'Logo lisansı dolu', 'yeni yardımcı kod okuyamadıysa error metni yeter');
    const eskiBaska = cevabiYorumla(503, { success: false, error: 'Logo CompanyLogin false' }, SIMDI);
    assert.equal(sonucBasligi(eskiBaska.tur, ileti(eskiBaska)), 'Logo oturumu açılamadı');
  });

  test('günlük satırı: yazma hatası "Belge N: Logo lisansı dolu…" olur', () => {
    const r = cevabiYorumla(503, YENI as never, SIMDI);
    const s = gunlukSatiri('logo-satin-alma-gonderimi', { tur: 'gonderim', sonuc: 'ulasilamadi', no: 7, ileti: ileti(r) });
    assert.match(s?.ileti ?? '', /^Belge 7: Logo lisansı dolu\. /);
  });
});

describe('4092: günlükte art arda aynı bağlantı hatası tek satır', () => {
  const satir = (id: number, dk: number, belge: number | null, metin: string, akis = 'satin-alma', sonuc: 'tamam' | 'hata' = 'hata') => ({
    id, zaman: new Date(Date.UTC(2026, 11, 1, 10, dk)).toISOString(), akis, sonuc, ileti: belge === null ? metin : `Belge ${belge}: ${metin}`,
  });
  const lisans = (dk: number) => `Logo lisansı dolu · yeniden deneme 13:${String(dk).padStart(2, '0')}. Logo'da boş kullanıcı lisansı yok.`;

  test('20 belgede aynı hata: tek satır, 20 belge, 20 deneme; satır en yeni zamanı, en eski kimliği taşır; belgeler listelenir', () => {
    const satirlar = Array.from({ length: 20 }, (_, i) => satir(100 - i, 40 - i, 300 - i, lisans(45 - i)));
    const t = gunlukTekrarlariniTopla(satirlar);
    assert.equal(t.length, 1);
    assert.equal(t[0]!.tekrar?.deneme, 20);
    assert.equal(t[0]!.tekrar?.belgeler.length, 20);
    assert.equal(t[0]!.tekrar?.belgeler[0], 'Belge 300');
    assert.equal(t[0]!.zaman, satirlar[0]!.zaman);
    assert.equal(t[0]!.tekrar?.ilk, satirlar[19]!.zaman);
    assert.equal(t[0]!.id, 81, '"Daha eski" grubun en eski kaydından sürer');
    assert.match(t[0]!.ileti ?? '', /^Logo lisansı dolu/);
  });

  test('aynı belgenin tekrarı belge sayısını artırmaz; araya giren başka satır, başka akış, tamam ve tek hata toplanmaz', () => {
    const ayni = gunlukTekrarlariniTopla([satir(3, 3, 9, lisans(1)), satir(2, 2, 9, lisans(2)), satir(1, 1, 8, lisans(3))]);
    assert.deepEqual(ayni[0]!.tekrar?.belgeler, ['Belge 9', 'Belge 8']);
    assert.equal(ayni[0]!.tekrar?.deneme, 3);
    const karisik = gunlukTekrarlariniTopla([
      satir(6, 6, 1, lisans(1)), satir(5, 5, 2, 'Logo reddetti: cari yok'), satir(4, 4, 3, lisans(2)),
      satir(3, 3, 4, lisans(3), 'malzeme'), satir(2, 2, 5, 'Belge gitti', 'malzeme', 'tamam'), satir(1, 1, 6, 'Belge gitti', 'malzeme', 'tamam'),
    ]);
    assert.equal(karisik.length, 6);
    assert.ok(karisik.every((g) => g.tekrar === undefined));
  });

  test('ulaşılamadı hataları sayıları dışında aynıysa toplanır; okuma hatasında belge listesi boştur', () => {
    const rakam = gunlukTekrarlariniTopla([
      satir(2, 2, 4, 'Logo oturumu açılamadı (CompanyLogin, kod -7), belge gönderilmedi.'),
      satir(1, 1, 5, 'Logo oturumu açılamadı (CompanyLogin, kod -8), belge gönderilmedi.'),
    ]);
    assert.equal(rakam.length, 1, 'yalnız sayısı farklı iletiler aynı hatadır');
    const lisansMetni = gunlukTekrarlariniTopla([
      satir(2, 2, 4, `${lisans(1)} Logo: [code=-93] Kullanıcı sayısı limiti aşılmıştır`),
      satir(1, 1, 5, `${lisans(2)} Logo: Logo Connect false: Kullanıcı sayısı limiti aşılmıştır.`),
    ]);
    assert.equal(lisansMetni.length, 1, 'lisans dolu: Logo metni farklı olsa da tek satır');
    const t = gunlukTekrarlariniTopla([
      satir(2, 2, null, 'Logo yardımcısına ulaşılamadı: Köprüye ulaşılamadı (ECONNREFUSED).', 'irsaliye'),
      satir(1, 1, null, 'Logo yardımcısına ulaşılamadı: Köprüye ulaşılamadı (ECONNREFUSED).', 'irsaliye'),
    ]);
    assert.equal(t.length, 1);
    assert.deepEqual(t[0]!.tekrar?.belgeler, []);
  });
});
