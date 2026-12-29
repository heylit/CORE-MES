import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BILDIRIM_TURLERI, KADEME_TURLERI, type BildirimTuruTanimi } from '#paylasilan/sozlesme/bildirim.ts';
import { bugunGorurMu, kendiGonderdiDurumu, kendiSatiriAlirMi, KENDI_ONAYI, ONAY_DISI_GOREV_TURLERI, ONAY_TURLERI, sayilirMi, turunModulu } from './kurallar.ts';

// T1 (4455): onay türleri listesi kilitlidir. Yeni bir görev türü ya bu listeye girer ya da ONAY_DISI_GOREV_TURLERI'ne adıyla yazılır.
const BEKLENEN = [
  'satin-alma.planlama-onayi-bekliyor', 'satin-alma.talep-onay-bekliyor', 'malzemeler.kart-onay-bekliyor', 'malzemeler.degisiklik-talebi-bekliyor', 'siparisler.onay-bekliyor',
  'siparisler.iskonto-onay-bekliyor',
  'siparisler.termin-onay-bekliyor', 'ik.izin-onay-bekliyor', 'stok.gkk-bekliyor', 'stok.fason-gkk-bekliyor', 'kalite-merkezi.gkk-karar-bekliyor',
  'uretim-emirleri.kaynakta-muayene-bekliyor', 'projeler.gorev-kontrol-bekliyor',
  'plan.taslak-onay-bekliyor', 'rota.revizyon-onay-bekliyor', 'formlar.kayit-onay-bekliyor', 'finans.onay-bekliyor', 'stok.sayim-farki-onay-bekliyor',
  'belge-merkezi.yonetim-onay-bekliyor', 'kalite-merkezi.kurul-imza-bekliyor', 'kalite-merkezi.kurul-ret-kabulu-bekliyor',
  'kalite-merkezi.dof-kapanis-bekliyor',
];

test('ONY-1 onay türleri: beklenen liste, GKK içeride', () => {
  assert.deepEqual([...ONAY_TURLERI].sort(), [...BEKLENEN].sort());
});

test('ONY-1 onay türleri: her görev türü ya onaydır ya adıyla dışarıda ya kademe hatırlatmasıdır', () => {
  const tanimlar = BILDIRIM_TURLERI as Readonly<Record<string, BildirimTuruTanimi>>;
  for (const [tur, t] of Object.entries(tanimlar)) {
    if (t.sinif !== 'gorev') continue;
    const yerler = [ONAY_TURLERI.includes(tur), ONAY_DISI_GOREV_TURLERI.includes(tur), (KADEME_TURLERI as readonly string[]).includes(tur)];
    assert.equal(yerler.filter(Boolean).length, 1, `${tur} tek listede olmalı`);
  }
  for (const tur of ONAY_DISI_GOREV_TURLERI) assert.equal(tanimlar[tur]?.sinif, 'gorev', `${tur} görev türü değil, dışarıda listesinden çıkar`);
});

test('ONY-1 onay türleri: hatırlatma ve bilgi girmez', () => {
  assert.equal(ONAY_TURLERI.includes('satin-alma.hatirlatma-onay-bekliyor'), false);
  assert.equal(ONAY_TURLERI.includes('uretim-emirleri.kartsiz-izin-istendi'), false);
  assert.equal(ONAY_TURLERI.some((t) => t.startsWith('degisiklik-yonetimi.ecn-')), false);
  assert.equal(ONAY_TURLERI.includes('satin-alma.talep-acildi'), false, '4507 yeni talep görevi onay değil');
  assert.equal(ONAY_TURLERI.includes('satin-alma.siparis-degerlendirme-bekliyor'), false, 'sipariş değerlendirmesi iş görevidir, onay değil');
});

test('ONY-2 bugün görür mü: onay işlemi yoksa görev görünmez', () => {
  assert.equal(bugunGorurMu('malzemeler.kart-onay-bekliyor', ['malzemeler.onayla']), true);
  assert.equal(bugunGorurMu('malzemeler.kart-onay-bekliyor', ['malzemeler.oku']), false);
  assert.equal(bugunGorurMu('stok.gkk-bekliyor', ['kalite-merkezi.onayla']), true);
  assert.equal(bugunGorurMu('belge-merkezi.yonetim-onay-bekliyor', ['belge-merkezi.yonetim-yayimla']), true);
  assert.equal(bugunGorurMu('belge-merkezi.yonetim-onay-bekliyor', ['belge-merkezi.yonetim-yaz']), false);
  assert.equal(bugunGorurMu('bilinmeyen.tur', ['malzemeler.onayla']), false);
});

test('modül adı türün önekidir', () => {
  assert.equal(turunModulu('satin-alma.talep-onay-bekliyor'), 'satin-alma');
});

// 4663 D3: her onay türünde gönderenin kararı tek yerde yazılıdır; yeni onay türü eklenince bu test onu ister.
test('4663 kendi onayı: her onay türü tek kez, fazlası yok', () => {
  assert.deepEqual(Object.keys(KENDI_ONAYI).sort(), [...ONAY_TURLERI].sort());
});

test('4663 kendi onayı: serbest her zaman, yasak hiçbir zaman, dört gözlü ayara göre; bilinmeyen tür yasak', () => {
  assert.equal(kendiGonderdiDurumu('siparisler.onay-bekliyor', true), 'onaylayabilir');
  assert.equal(kendiGonderdiDurumu('finans.onay-bekliyor', false), 'baskasi-onaylar');
  assert.equal(kendiGonderdiDurumu('satin-alma.talep-onay-bekliyor', false), 'onaylayabilir');
  assert.equal(kendiGonderdiDurumu('satin-alma.talep-onay-bekliyor', true), 'baskasi-onaylar');
  assert.equal(KENDI_ONAYI['stok.sayim-farki-onay-bekliyor'], 'stok.sayim-dort-goz', '4745 sayım farkı kendi ayarına bakar');
  assert.equal(kendiGonderdiDurumu('stok.sayim-farki-onay-bekliyor', false), 'onaylayabilir');
  assert.equal(kendiGonderdiDurumu('stok.sayim-farki-onay-bekliyor', true), 'baskasi-onaylar');
  assert.equal(kendiGonderdiDurumu('bilinmeyen.tur', false), 'baskasi-onaylar');
  assert.deepEqual([sayilirMi(null), sayilirMi('onaylayabilir'), sayilirMi('baskasi-onaylar')], [true, true, false]);
});

test('4663 kendi satırı: yalnız onay türünde ve gönderen türü alacak biriyse', () => {
  assert.equal(kendiSatiriAlirMi('satin-alma.talep-onay-bekliyor', 5, [3, 5]), true);
  assert.equal(kendiSatiriAlirMi('satin-alma.talep-onay-bekliyor', 5, [3]), false);
  assert.equal(kendiSatiriAlirMi('satin-alma.talep-onay-bekliyor', null, [3, 5]), false);
  assert.equal(kendiSatiriAlirMi('satin-alma.talep-onaylandi', 5, [5]), false);
});
