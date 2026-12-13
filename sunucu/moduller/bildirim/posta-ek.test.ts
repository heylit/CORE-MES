import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BELGE_EK_TOPLAM_EN_COK } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import { ekToplamiAsarMi, ekTuruBul } from './belge-eposta/kurallar.ts';
import { iletiKur, type Ileti } from './posta.ts';

const PDF = Buffer.from('%PDF-1.7\nORN deneme\n%%EOF');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0, 0, 0]);
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]);
const EXE = Buffer.from('MZ\x90\x00ORN');

const ILETI: Ileti = {
  alici: 'teklif@orn-tedarikci.example', aliciAdi: 'ORN Tedarikçi', gonderenAdi: 'Örnek Satınalma', konu: 'Teklif Talebi - ORN-RFQ-1',
  metin: 'Sayın ORN Tedarikçi', html: '<div>Sayın ORN Tedarikçi</div>', simgePng: null, otomatik: false,
};

// 4425 E3 (KURGU Testler T3): belge e-postası ekleri multipart/mixed gider; tür içerikten denetlenir, toplam 20 MB.
describe('belge e-postası ekleri (4425)', () => {
  test('ekli ileti multipart/mixed: önce metin ve HTML, sonra her ek base64 ve adıyla; ekin baytları aynen döner', () => {
    const ileti = iletiKur('satinalma@ornek.local', { ...ILETI, cc: ['mudur@ornek.local'], ekler: [{ ad: 'Teklif Talep Formu ORN-RFQ-1.pdf', mime: 'application/pdf', icerik: PDF }] }, new Date('2026-12-13T08:00:00Z'), 'x1');
    const [ust = '', govde = ''] = ileti.split('\r\n\r\n', 2);
    assert.match(ust, /^Cc: <mudur@ornek\.local>$/m);
    assert.doesNotMatch(ust, /Auto-Submitted/);
    assert.match(ust, /^Content-Type: multipart\/mixed; boundary="mx1"$/m);
    assert.ok(govde.startsWith('--mx1\r\nContent-Type: multipart/alternative; boundary="ax1"'));
    const parcalar = ileti.split('--mx1');
    assert.equal(parcalar.length, 4);
    const ek = parcalar[2] ?? '';
    assert.match(ek, /Content-Type: application\/pdf/);
    assert.match(ek, /Content-Disposition: attachment; filename="Teklif Talep Formu ORN-RFQ-1.pdf"; filename\*=UTF-8''Teklif%20Talep%20Formu%20ORN-RFQ-1\.pdf/);
    const b64 = ek.split('\r\n\r\n')[1]?.replace(/\r\n/g, '') ?? '';
    assert.deepEqual(Buffer.from(b64, 'base64'), PDF);
    assert.ok(ileti.endsWith('--mx1--\r\n'));
  });

  test('eksiz ileti eski biçimde kalır (multipart/alternative, otomatik işaretli)', () => {
    const ileti = iletiKur('mes@ornek.local', { ...ILETI, alici: 'kisi@ornek.local', otomatik: undefined }, new Date('2026-12-13T08:00:00Z'), 'x2');
    assert.doesNotMatch(ileti, /multipart\/mixed/);
    assert.match(ileti, /^Auto-Submitted: auto-generated$/m);
    assert.match(ileti, /^Content-Type: multipart\/alternative; boundary="ax2"$/m);
  });

  test('BEP-05: tür sihirli bayttan; uzantı içerikle aynı aileden olmalı, uzantı tek başına yetmez', () => {
    assert.equal(ekTuruBul('a.pdf', PDF), 'application/pdf');
    assert.equal(ekTuruBul('A.PDF', PDF), 'application/pdf');
    assert.equal(ekTuruBul('a.png', PNG), 'image/png');
    assert.equal(ekTuruBul('a.jpeg', JPEG), 'image/jpeg');
    assert.equal(ekTuruBul('a.docx', ZIP), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    assert.equal(ekTuruBul('a.xlsx', ZIP), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.equal(ekTuruBul('a.zip', ZIP), 'application/zip');
    assert.equal(ekTuruBul('a.xls', OLE), 'application/vnd.ms-excel');
    assert.equal(ekTuruBul('a.pdf', EXE), null);
    assert.equal(ekTuruBul('a.exe', EXE), null);
    assert.equal(ekTuruBul('a.png', PDF), null);
    assert.equal(ekTuruBul('a.pdf', ZIP), null);
    assert.equal(ekTuruBul('a.txt', Buffer.from('duz metin')), null);
    assert.equal(ekTuruBul('uzantisiz', PDF), null);
  });

  test('BEP-05: 20 MB eşiği geçer, eşik + 1 bayt reddedilir', () => {
    assert.equal(BELGE_EK_TOPLAM_EN_COK, 20 * 1024 * 1024);
    assert.equal(ekToplamiAsarMi([BELGE_EK_TOPLAM_EN_COK - 10, 10], BELGE_EK_TOPLAM_EN_COK), false);
    assert.equal(ekToplamiAsarMi([BELGE_EK_TOPLAM_EN_COK - 10, 11], BELGE_EK_TOPLAM_EN_COK), true);
    assert.equal(ekToplamiAsarMi([], BELGE_EK_TOPLAM_EN_COK), false);
  });
});
