import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { basligaGirerMi } from './belge-eposta/kurallar.ts';
import { iletiKur } from './posta.ts';

// 4425 E3 (KURGU Testler T2): başlığa giren metinde satır sonu kabul edilmez (kuyruğa alma reddeder, BEP-06); ileti kurucu yine de
// satır sonunu atar, ikinci başlık doğmaz.
describe('belge e-postası başlık enjeksiyonu (4425)', () => {
  test('BEP-06: satır sonu ve denetim karakteri içeren konu, adres ve ek adı başlığa girmez', () => {
    for (const s of ['Teklif\r\nBcc: x@orn.example', 'Teklif\nX', 'a\rb', 'sekme\tli', 'bos\x00']) assert.equal(basligaGirerMi(s), false, JSON.stringify(s));
    for (const s of ['Teklif Talebi - ORN-RFQ-1', 'Sipariş Emri: ORN/2026-01', 'teklif@orn-tedarikci.example', 'ORN şartname (rev. 2).pdf']) assert.equal(basligaGirerMi(s), true, s);
  });

  test('ileti kurucu konu, ad, CC ve ek adındaki satır sonunu atar: ek başlık satırı oluşmaz', () => {
    const ileti = iletiKur('satinalma@ornek.local', {
      alici: 'teklif@orn-tedarikci.example', aliciAdi: 'ORN\r\nBcc: sizinti@orn.example', gonderenAdi: 'Örnek', konu: 'Teklif\r\nBcc: sizinti@orn.example',
      metin: 'm', html: '<div>m</div>', simgePng: null, otomatik: false, cc: ['mudur@ornek.local\r\nBcc: sizinti@orn.example'],
      ekler: [{ ad: 'a.pdf"\r\nContent-Type: text/html', mime: 'application/pdf', icerik: Buffer.from('%PDF-1.7') }],
    }, new Date('2026-12-13T08:00:00Z'), 'b1');
    const ust = ileti.split('\r\n\r\n', 1)[0] ?? '';
    assert.doesNotMatch(ust, /^Bcc:/mi);
    assert.equal(ileti.split('\r\n').filter((l) => /^Bcc:/i.test(l)).length, 0);
    assert.equal(ileti.split('\r\n').filter((l) => l === 'Content-Type: text/html').length, 0);
    assert.match(ust, /^Subject: Teklif Bcc: sizinti@orn\.example$/m);
  });
});
