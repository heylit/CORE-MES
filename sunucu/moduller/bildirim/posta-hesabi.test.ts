import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Hat, type PostaAyari, kisiHesabiAyari, postaGonder } from './posta.ts';
import { hesapAnahtariOku } from './belge-eposta/anahtar.ts';
import { parolaCoz, parolaSifrele } from './belge-eposta/sifre.ts';

const ANAHTAR = Buffer.alloc(32, 7);
const PAROLA = 'ORN-uygulama-parolasi-1';

const ayar = (ek: Partial<PostaAyari> = {}): PostaAyari => ({
  sunucu: '127.0.0.1', dis: false, kapi: 587, guvenlik: 'starttls', alanAdlari: ['ornek.local'], gonderen: 'mes@ornek.local',
  kimlik: { kullanici: 'mes@ornek.local', parola: 'ortam-parolasi' }, ca: null, sertifikaAdi: null, ...ek,
});

// Bellekte sahte SMTP hattı: her komuta olağan cevabı verir, komutları ve STARTTLS'ten önce mi sonra mı geldiğini kaydeder.
function sahteHat(): { ac: () => Promise<Hat>; komutlar: { satir: string; sifreli: boolean }[] } {
  const komutlar: { satir: string; sifreli: boolean }[] = [];
  let sifreli = false;
  const cevaplar: { kod: number; satirlar: string[] }[] = [{ kod: 220, satirlar: ['deneme'] }];
  const hat: Hat = {
    yaz: (satir) => {
      komutlar.push({ satir, sifreli });
      const k = satir.split(' ')[0]?.toUpperCase() ?? '';
      if (k === 'EHLO') cevaplar.push({ kod: 250, satirlar: sifreli ? ['deneme', 'AUTH PLAIN'] : ['deneme', 'STARTTLS'] });
      else if (k === 'STARTTLS') cevaplar.push({ kod: 220, satirlar: ['hazir'] });
      else if (k === 'AUTH') cevaplar.push({ kod: 235, satirlar: ['tamam'] });
      else if (k === 'DATA') cevaplar.push({ kod: 354, satirlar: ['basla'] });
      else if (k !== 'QUIT') cevaplar.push({ kod: 250, satirlar: ['tamam'] });
    },
    oku: () => Promise.resolve(cevaplar.shift() ?? { kod: 421, satirlar: ['bitti'] }),
    tlsYukselt: () => { sifreli = true; return Promise.resolve(); },
    kapat: () => undefined,
  };
  return { ac: () => Promise.resolve(hat), komutlar };
}

// 4425 E2 (KURGU Testler T6, Risk k3): kişi posta parolası şifreli durur, kişiye bağlıdır ve şifresiz hatta gitmez.
describe('kişi posta hesabı: şifreleme ve gönderim ayarı (4425)', () => {
  test('parola aes-256-gcm ile şifrelenir ve çözülür; şifreli veride düz parola yok, her kayıtta yeni iv', () => {
    const a = parolaSifrele(ANAHTAR, 5, PAROLA);
    const b = parolaSifrele(ANAHTAR, 5, PAROLA);
    assert.equal(a.iv.length, 12);
    assert.equal(a.etiket.length, 16);
    assert.notDeepEqual(a.iv, b.iv);
    assert.notDeepEqual(a.sifreli, b.sifreli);
    assert.equal(a.sifreli.includes(Buffer.from(PAROLA)), false);
    assert.equal(parolaCoz(ANAHTAR, 5, a), PAROLA);
  });

  test('BEP-04: AAD kişi kimliği: başka kişinin satırına kopyalanan şifreli parola çözülmez; başka anahtar ve bozuk etiket de çözmez', () => {
    const a = parolaSifrele(ANAHTAR, 5, PAROLA);
    assert.equal(parolaCoz(ANAHTAR, 6, a), null);
    assert.equal(parolaCoz(Buffer.alloc(32, 8), 5, a), null);
    const etiket = Buffer.from(a.etiket);
    etiket[0] = (etiket[0] ?? 0) ^ 1;
    assert.equal(parolaCoz(ANAHTAR, 5, { ...a, etiket }), null);
  });

  test('anahtar: yoksa "yok", 32 bayt base64 değilse "gecersiz"; değer hiçbir sonuçta metin olarak dönmez', () => {
    assert.deepEqual(hesapAnahtariOku({}), { durum: 'yok' });
    assert.deepEqual(hesapAnahtariOku({ TMIV2_POSTA_HESAP_ANAHTARI: '  ' }), { durum: 'yok' });
    assert.deepEqual(hesapAnahtariOku({ TMIV2_POSTA_HESAP_ANAHTARI: Buffer.alloc(16, 1).toString('base64') }), { durum: 'gecersiz' });
    assert.deepEqual(hesapAnahtariOku({ TMIV2_POSTA_HESAP_ANAHTARI: 'kisa' }), { durum: 'gecersiz' });
    const r = hesapAnahtariOku({ TMIV2_POSTA_HESAP_ANAHTARI: ANAHTAR.toString('base64') });
    assert.equal(r.durum, 'tamam');
    assert.deepEqual('anahtar' in r ? r.anahtar : null, ANAHTAR);
  });

  test("BEP-04: kişi hesabı 'yok' güvenlik kipinde ve izinsiz alan adında kurulmaz; kurulursa gönderen ve kimlik kişinin adresidir", () => {
    assert.deepEqual(kisiHesabiAyari(ayar({ guvenlik: 'yok' }), 'satinalma@ornek.local', PAROLA), { hata: 'Posta sunucusu bağlantısı şifresiz; kişi parolası gönderilmez' });
    assert.deepEqual(kisiHesabiAyari(ayar(), 'satinalma@baska.local', PAROLA), { hata: 'İş e-postası izinli alan adında değil' });
    const k = kisiHesabiAyari(ayar(), ' SatinAlma@Ornek.Local ', PAROLA);
    assert.ok(!('hata' in k));
    assert.equal(k.gonderen, 'satinalma@ornek.local');
    assert.deepEqual(k.kimlik, { kullanici: 'satinalma@ornek.local', parola: PAROLA });
  });

  test('kişi parolası yalnız STARTTLS sonrasında gider; MAIL FROM kişinin adresidir, ortam kimliği kullanılmaz', async () => {
    const k = kisiHesabiAyari(ayar(), 'satinalma@ornek.local', PAROLA);
    assert.ok(!('hata' in k));
    const h = sahteHat();
    assert.deepEqual(await postaGonder(k, 'Subject: x\r\n\r\ny', 'satinalma@ornek.local', h.ac), { tamam: true });
    const auth = h.komutlar.find((c) => c.satir.startsWith('AUTH '));
    assert.equal(auth?.sifreli, true);
    assert.equal(Buffer.from(auth.satir.slice('AUTH PLAIN '.length), 'base64').toString(), `\0satinalma@ornek.local\0${PAROLA}`);
    assert.equal(h.komutlar.find((c) => c.satir.startsWith('MAIL FROM'))?.satir, 'MAIL FROM:<satinalma@ornek.local>');
    assert.equal(h.komutlar.some((c) => !c.sifreli && c.satir.includes(PAROLA)), false);
    assert.equal(h.komutlar.some((c) => c.satir.includes('ortam-parolasi')), false);
  });
});
