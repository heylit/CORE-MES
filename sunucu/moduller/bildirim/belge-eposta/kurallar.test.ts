import assert from 'node:assert/strict';
import { test } from 'node:test';
import { belgeSablonuDoldur } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import { hesapAnahtariOku } from './anahtar.ts';
import { VARSAYILAN_BELGE_SABLONLARI, ozellikDurumu, sablonCcKurali } from './kurallar.ts';

test('BEP-02: özellik yalnız anahtar geçerli, posta adresi tanımlı ve ayar açıkken açıktır', () => {
  assert.deepEqual(ozellikDurumu({ ayarAcik: true, anahtar: 'tamam', postaVar: true }), { acik: true, neden: null });
  for (const g of [
    { ayarAcik: false, anahtar: 'tamam', postaVar: true }, { ayarAcik: true, anahtar: 'yok', postaVar: true },
    { ayarAcik: true, anahtar: 'gecersiz', postaVar: true }, { ayarAcik: true, anahtar: 'tamam', postaVar: false },
  ] as const) {
    const d = ozellikDurumu(g);
    assert.equal(d.acik, false, JSON.stringify(g));
    assert.ok((d.neden ?? '').length > 0);
  }
});

test('hesap anahtarı 32 baytlık base64 olmalı; değer iletiye yazılmaz', () => {
  assert.equal(hesapAnahtariOku({}).durum, 'yok');
  assert.equal(hesapAnahtariOku({ TMIV2_POSTA_HESAP_ANAHTARI: 'kisa' }).durum, 'gecersiz');
  assert.equal(hesapAnahtariOku({ TMIV2_POSTA_HESAP_ANAHTARI: Buffer.alloc(31).toString('base64') }).durum, 'gecersiz');
  // Çözücü base64 dışı karakteri atar ya da URL alfabesini kabul eder: bu değerler 32 bayta çözülse de biçim dışıdır.
  assert.equal(Buffer.from(`!${'A'.repeat(43)}`, 'base64').length, 32);
  assert.equal(hesapAnahtariOku({ TMIV2_POSTA_HESAP_ANAHTARI: `!${'A'.repeat(43)}` }).durum, 'gecersiz');
  assert.equal(hesapAnahtariOku({ TMIV2_POSTA_HESAP_ANAHTARI: `_${'A'.repeat(42)}=` }).durum, 'gecersiz');
  const a = hesapAnahtariOku({ TMIV2_POSTA_HESAP_ANAHTARI: Buffer.alloc(32, 1).toString('base64') });
  assert.equal(a.durum, 'tamam');
});

test('BEP-01: yer tutucu doldurma; bilinmeyen yer tutucu olduğu gibi kalır, boş değer boş metin olur', () => {
  const m = belgeSablonuDoldur(VARSAYILAN_BELGE_SABLONLARI['teklif-talebi'].konu, { '{RFQ no}': 'ORN-RFQ-7' });
  assert.equal(m, 'Teklif Talebi - ORN-RFQ-7');
  assert.equal(belgeSablonuDoldur('{tedarikçi} {bilinmeyen} {son gün}.', { '{tedarikçi}': 'ORN Takım', '{son gün}': null }), 'ORN Takım {bilinmeyen} .');
});

test('BEP-09: şablonun varsayılan CC kuralı: alan adı tanımlı değilken dolu CC reddedilir, boş CC geçer; tanımlıyken yalnız şirket adresi', () => {
  assert.equal(sablonCcKurali([], []), null);
  assert.match(sablonCcKurali(['satinalma@ornek.local'], []) ?? '', /tanımlı değil/);
  assert.equal(sablonCcKurali(['satinalma@ornek.local'], ['ornek.local']), null);
  assert.match(sablonCcKurali(['dis@orn-baska.example'], ['ornek.local']) ?? '', /yalnız şirket/);
});
