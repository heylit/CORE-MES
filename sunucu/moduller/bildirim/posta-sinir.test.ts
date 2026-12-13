import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Hat, type PostaAyari, izinliAdresMi, kisiHesabiAyari, postaGonder } from './posta.ts';

const AYAR: PostaAyari = {
  sunucu: '127.0.0.1', dis: false, kapi: 2525, guvenlik: 'starttls', alanAdlari: ['ornek.local'], gonderen: 'mes@ornek.local',
  kimlik: null, ca: null, sertifikaAdi: null,
};

function sahteAc(): { ac: (a: PostaAyari) => Promise<Hat>; acilan: PostaAyari[]; rcpt: string[] } {
  const acilan: PostaAyari[] = [];
  const rcpt: string[] = [];
  return {
    acilan, rcpt,
    ac: (a) => {
      acilan.push(a);
      let sifreli = false;
      const cevap: { kod: number; satirlar: string[] }[] = [{ kod: 220, satirlar: ['x'] }];
      return Promise.resolve({
        yaz: (s: string) => {
          const k = s.split(' ')[0]?.toUpperCase() ?? '';
          if (k === 'RCPT') rcpt.push(s);
          if (k === 'EHLO') cevap.push({ kod: 250, satirlar: sifreli ? ['x'] : ['x', 'STARTTLS'] });
          else if (k === 'STARTTLS') cevap.push({ kod: 220, satirlar: ['x'] });
          else if (k === 'AUTH') cevap.push({ kod: 235, satirlar: ['x'] });
          else if (k === 'DATA') cevap.push({ kod: 354, satirlar: ['x'] });
          else if (k !== 'QUIT') cevap.push({ kod: 250, satirlar: ['x'] });
        },
        oku: () => Promise.resolve(cevap.shift() ?? { kod: 421, satirlar: [] }),
        tlsYukselt: () => { sifreli = true; return Promise.resolve(); },
        kapat: () => undefined,
      });
    },
  };
}

// 4425 E3 (KURGU Testler T8): dış alıcıya giden belge e-postası da yalnız ortamdaki posta sunucusuna bağlanır; alıcının alan adına
// bağlantı açılmaz. Bildirim yolu dış alıcıya hiç gitmez.
describe('belge e-postası bağlantı sınırı (4425)', () => {
  test('BEP-07: dış alıcı (firma kartındaki adres) için bağlantı yalnız ortamdaki sunucu ve kapıya açılır; her alıcı ayrı RCPT', async () => {
    const k = kisiHesabiAyari(AYAR, 'satinalma@ornek.local', 'ORN-parola');
    assert.ok(!('hata' in k));
    const s = sahteAc();
    const kime = 'teklif@orn-tedarikci.example';
    const r = await postaGonder(k, 'Subject: x\r\n\r\ny', [kime, 'mudur@ornek.local'], s.ac, false, (a) => a === kime || izinliAdresMi(a, AYAR.alanAdlari));
    assert.deepEqual(r, { tamam: true });
    assert.deepEqual(s.acilan.map((a) => [a.sunucu, a.kapi]), [['127.0.0.1', 2525]]);
    assert.deepEqual(s.rcpt, [`RCPT TO:<${kime}>`, 'RCPT TO:<mudur@ornek.local>']);
  });

  test('izin verilmeyen dış alıcı ve biçimsiz adres bağlantı açmadan reddedilir (bildirim yolu ve belge yolu)', async () => {
    const s = sahteAc();
    assert.equal((await postaGonder(AYAR, 'x', 'teklif@orn-tedarikci.example', s.ac)).tamam, false);
    const kime = 'teklif@orn-tedarikci.example';
    const belge = (a: string) => a === kime || izinliAdresMi(a, AYAR.alanAdlari);
    assert.equal((await postaGonder(AYAR, 'x', [kime, 'baska@orn-baska.example'], s.ac, false, belge)).tamam, false);
    assert.equal((await postaGonder(AYAR, 'x', [kime, 'x@ornek.local>\r\nRCPT TO:<y@orn.example'], s.ac, false, () => true)).tamam, false);
    assert.equal((await postaGonder(AYAR, 'x', [], s.ac, false, belge)).tamam, false);
    assert.equal(s.acilan.length, 0);
  });
});
