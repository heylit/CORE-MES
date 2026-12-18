import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  satisSiparisiGovdesi, satisSiparisiProjesi, satisTeklifiGovdesi, TEKLIFSIZ_GIDECEK_NEDENI, teklifBeklerkenSiparisRozeti, teklifsizSatisSiparisiGovdesi,
} from './kurallar.ts';
import type { GonderilecekSatisSiparisi, GonderilecekSatisTeklifi } from './kurallar.ts';

const teklif: GonderilecekSatisTeklifi = {
  id: 1, no: 'TK-2026-001', tarih: '2026-10-12', gecerlilikBitis: '2026-10-31', paraBirimi: 'TRY', kur: null,
  satirlar: [
    { satirId: 11, stokKodu: 'MM-DEN-00001', hizmet: false, miktar: '10', birim: 'adet', birimFiyat: '125.5', iskontoYuzdesi: '5', termin: '2026-11-15' },
    { satirId: 12, stokKodu: 'HZ-FSN-00001', hizmet: true, miktar: '1', birim: 'saat', birimFiyat: '900', iskontoYuzdesi: null, termin: null },
  ],
};
const secenek = { cariKodu: 'M-DENEME-01', kdv: 20, hizmetKdv: 18 };

describe('Logo satış teklifi ve tekliften sipariş gövdesi (köprü notu 2.6, 2.7)', () => {
  test('LGT-1 teklif gövdesi: not 2.6 adları; tarih dd.MM.yyyy, status 1, iskonto ayrı alan (fiyata yedirilmez), hizmet satırı tür 4 ve kendi KDV\'si', () => {
    assert.deepEqual(satisTeklifiGovdesi(teklif, secenek), {
      govde: {
        number: 'TK-2026-001', date: '12.10.2026', arpCode: 'M-DENEME-01', status: 1, validUntil: '31.10.2026',
        lines: [
          { type: 0, masterCode: 'MM-DEN-00001', quantity: 10, price: 125.5, unitCode: 'ADET', discountRate: 5, vatRate: 20, dueDate: '15.11.2026' },
          { type: 4, masterCode: 'HZ-FSN-00001', quantity: 1, price: 900, unitCode: 'SAAT', vatRate: 18 },
        ],
      },
    });
  });

  test('LGT-2 döviz: EUR 20 ve kur başlıkta; tanımsız para birimi gövde çıkarmaz', () => {
    const r = satisTeklifiGovdesi({ ...teklif, paraBirimi: 'EUR', kur: '36.12' }, secenek);
    assert.ok('govde' in r);
    assert.equal(r.govde['currencyCode'], 20);
    assert.equal(r.govde['rate'], 36.12);
    assert.match(JSON.stringify(satisTeklifiGovdesi({ ...teklif, paraBirimi: 'GBP' }, secenek)), /GBP için Logo döviz türü tanımlı değil/);
  });

  test('LGT-3 (ret): cari kodu, numara, satır, karta bağlı kalem, miktar ve iskonto denetlenir', () => {
    const hata = (t: GonderilecekSatisTeklifi, cari: string | null = 'M-DENEME-01'): string => {
      const r = satisTeklifiGovdesi(t, { ...secenek, cariKodu: cari });
      return 'hata' in r ? r.hata : '';
    };
    assert.equal(hata(teklif, null), 'Firmanın Logo cari kodu yok.');
    assert.match(hata({ ...teklif, no: 'TK-2026-000000001' }), /1-16 karakter/);
    assert.equal(hata({ ...teklif, satirlar: [] }), 'Teklifin satırı yok.');
    const satir = teklif.satirlar[0]!;
    assert.match(hata({ ...teklif, satirlar: [{ ...satir, stokKodu: null }] }), /malzeme kartına bağlı değil/);
    assert.match(hata({ ...teklif, satirlar: [{ ...satir, miktar: '0' }] }), /miktar sıfırdan büyük/);
    assert.match(hata({ ...teklif, satirlar: [{ ...satir, iskontoYuzdesi: '120' }] }), /iskonto 0-100/);
  });

  const siparis: GonderilecekSatisSiparisi = {
    id: 5, no: 'SS-2026-001', tarih: '2026-10-13', teklifKayitNo: '4100',
    satirlar: [{ satirId: 51, teklifSatirRef: '4101', miktar: '6', termin: '2026-11-20' }, { satirId: 52, teklifSatirRef: '4102', miktar: '1', termin: null }],
  };

  test('LGT-4 tekliften sipariş: satırlar teklif satırına bağlanır (offerLineRef), kısmi miktar gider; orderStatus 4', () => {
    assert.deepEqual(satisSiparisiGovdesi(siparis), {
      govde: {
        number: 'SS-2026-001', date: '13.10.2026', orderStatus: 4,
        lines: [{ offerLineRef: 4101, quantity: 6, dueDate: '20.11.2026' }, { offerLineRef: 4102, quantity: 1 }],
      },
    });
  });

  test('LGT-5 (ret): teklifi ya da teklif satırı Logo\'da olmayan sipariş gövde çıkarmaz', () => {
    assert.deepEqual(satisSiparisiGovdesi({ ...siparis, teklifKayitNo: null }), { hata: 'Siparişin teklifi Logo\'da yok.' });
    assert.deepEqual(satisSiparisiGovdesi({ ...siparis, satirlar: [{ ...siparis.satirlar[0]!, teklifSatirRef: null }] }),
      { hata: 'Satır 1: teklif satırı Logo\'da yok.' });
  });

  test('LGT-13 (3471) not, satır açıklaması ve müşteri sipariş no gider; boşsa alan yazılmaz; uzun müşteri sipariş no reddedilir', () => {
    const tk = satisTeklifiGovdesi({ ...teklif, not: ' Teslim notu ', satirlar: [{ ...teklif.satirlar[0]!, aciklama: 'Ø20 mil' }, { ...teklif.satirlar[1]!, aciklama: '  ' }] }, secenek);
    assert.ok('govde' in tk);
    assert.equal(tk.govde['note'], 'Teslim notu');
    const tl = tk.govde['lines'] as Record<string, unknown>[];
    assert.equal(tl[0]!['description'], 'Ø20 mil');
    assert.equal('description' in tl[1]!, false);
    const bos = satisTeklifiGovdesi({ ...teklif, not: null }, secenek);
    assert.ok('govde' in bos && !('note' in bos.govde));
    const sp = satisSiparisiGovdesi({ ...siparis, musteriSiparisNo: 'MS-77', not: 'Acil', satirlar: [{ ...siparis.satirlar[0]!, aciklama: 'Satır notu' }] });
    assert.deepEqual(sp, {
      govde: { number: 'SS-2026-001', date: '13.10.2026', orderStatus: 4, customerOrderNo: 'MS-77', note: 'Acil', lines: [{ offerLineRef: 4101, quantity: 6, dueDate: '20.11.2026', description: 'Satır notu' }] },
    });
    assert.deepEqual(satisSiparisiGovdesi({ ...siparis, musteriSiparisNo: 'M'.repeat(41) }), { hata: 'Müşteri sipariş no 40 karakteri aşıyor.' });
  });

  test('LGT-12 (3315 Test T4, 4612 D4) satış siparişinin projesi: başlık projesi gider (kalemleri ayrı projede olsa da); başlıksız eski siparişte tek bağlı proje, projesiz ve çok projeli projesiz', () => {
    assert.equal(satisSiparisiProjesi(8, [{ id: 7 }, { id: 8 }]), 8);
    assert.equal(satisSiparisiProjesi(8, []), 8);
    assert.equal(satisSiparisiProjesi(null, [{ id: 7 }]), 7);
    assert.equal(satisSiparisiProjesi(null, []), null);
    assert.equal(satisSiparisiProjesi(null, [{ id: 7 }, { id: 8 }]), null);
  });
  // 4153 3 b: teklifi Logo'ya gönderilmeyen sipariş teklif bağı olmadan açılır.
  const teklifsiz: GonderilecekSatisSiparisi = {
    id: 9, no: 'SS-2026-009', tarih: '2026-10-13', teklifKayitNo: null, musteriSiparisNo: 'ORN-MSN-9', not: 'ORN not',
    teklifsiz: { firmaId: 3, paraBirimi: 'TRY', kur: null, kdvOrani: '10.00' },
    satirlar: [
      { satirId: 91, teklifSatirRef: null, miktar: '4', termin: '2026-11-20', aciklama: 'ORN satır', stokKodu: 'MM-DEN-00001', hizmet: false, birim: 'adet', birimFiyat: '50.25' },
      { satirId: 92, teklifSatirRef: null, miktar: '1', termin: null, stokKodu: 'HZ-FSN-00001', hizmet: true, birim: 'saat', birimFiyat: '300' },
    ],
  };
  test('LGT-16 (4153) teklifsiz sipariş gövdesi: kod, fiyat ve birim siparişten, KDV siparişin oranı; teklif bağı, durum, CRM ve geçerlilik yok', () => {
    assert.deepEqual(teklifsizSatisSiparisiGovdesi(teklifsiz, { cariKodu: 'M-DENEME-01' }), {
      govde: {
        number: 'SS-2026-009', date: '13.10.2026', arpCode: 'M-DENEME-01', note: 'ORN not', orderStatus: 4, customerOrderNo: 'ORN-MSN-9',
        lines: [
          { type: 0, masterCode: 'MM-DEN-00001', quantity: 4, price: 50.25, unitCode: 'ADET', vatRate: 10, dueDate: '20.11.2026', description: 'ORN satır' },
          { type: 4, masterCode: 'HZ-FSN-00001', quantity: 1, price: 300, unitCode: 'SAAT', vatRate: 10 },
        ],
      },
    });
    const d = teklifsizSatisSiparisiGovdesi({ ...teklifsiz, teklifsiz: { firmaId: 3, paraBirimi: 'EUR', kur: '36.12', kdvOrani: '20' } }, { cariKodu: 'M-DENEME-01' });
    assert.ok('govde' in d);
    assert.deepEqual([d.govde['currencyCode'], d.govde['rate']], [20, 36.12]);
  });

  test('LGT-17 (4153, ret): teklifsiz olmayan, cari kodu, fiyatı ya da kartı eksik sipariş gövde çıkarmaz; teklif iletisi sipariş diye yazılır', () => {
    const r = (s: GonderilecekSatisSiparisi, cari: string | null = 'M-DENEME-01') => teklifsizSatisSiparisiGovdesi(s, { cariKodu: cari });
    assert.deepEqual(r({ ...teklifsiz, teklifsiz: null }), { hata: 'Siparişin teklifi Logo\'da yok.' });
    assert.deepEqual(r(teklifsiz, null), { hata: 'Firmanın Logo cari kodu yok.' });
    assert.deepEqual(r({ ...teklifsiz, satirlar: [{ ...teklifsiz.satirlar[0]!, birimFiyat: null }] }), { hata: 'Satır 1: birim fiyat yok.' });
    assert.deepEqual(r({ ...teklifsiz, satirlar: [{ ...teklifsiz.satirlar[0]!, stokKodu: null }] }), { hata: 'Satır 1: kalem malzeme kartına bağlı değil.' });
    assert.deepEqual(r({ ...teklifsiz, satirlar: [] }), { hata: 'Siparişin satırı yok.' });
    assert.deepEqual(r({ ...teklifsiz, no: ' ' }), { hata: 'Sipariş numarası 1-16 karakter olmalı.' });
    assert.deepEqual(r({ ...teklifsiz, musteriSiparisNo: 'X'.repeat(41) }), { hata: 'Müşteri sipariş no 40 karakteri aşıyor.' });
  });

  test('LGT-18 (4153) teklifi gönderilmeyecek siparişin rozeti teklifi değil kendi sırasının nedenini gösterir; neden yoksa teklifsiz gidecek', () => {
    const t = { no: 'TK-2026-001', surumNo: 1, sirahata: null, gonderilmeyecek: true };
    assert.deepEqual(teklifBeklerkenSiparisRozeti({ ...t, siparisHata: null }, null), { durum: 'sirada', kayitNo: null, neden: TEKLIFSIZ_GIDECEK_NEDENI });
    assert.equal(teklifBeklerkenSiparisRozeti({ ...t, siparisHata: 'ORN kur yok.' }, null)?.neden, 'ORN kur yok.');
    assert.match(teklifBeklerkenSiparisRozeti({ ...t, gonderilmeyecek: false }, null)?.neden ?? '', /^Teklif TK-2026-001 Logo'ya gitmedi/);
  });
});
