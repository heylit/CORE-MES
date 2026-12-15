import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KM_TEDARIKCI_DURUMLARI } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { TD_DURUMLARI, TD_DURUM_ADLARI, TD_SECILEBILIRLIK } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { kaliteKaydindanDurum } from './kurallar.ts';

describe('Tedarikçi değerlendirme durumu (4513)', () => {
  test('eski Kalite kaydındaki her durum aynı adlı yeni duruma döner; puan ve tarih uydurulmaz', () => {
    for (const eski of KM_TEDARIKCI_DURUMLARI) {
      const d = kaliteKaydindanDurum(eski);
      assert.equal(TD_DURUM_ADLARI[d.durum], eski);
      assert.equal(d.kaynak, 'kalite_kaydi');
      assert.deepEqual([d.ilkPuan, d.anlikPuan, d.sonrakiDegerlendirme], [null, null, null]);
    }
  });

  test('teklif ve sipariş seçilebilirliği karar 4513 madde 7 b ile aynı', () => {
    const tablo = TD_DURUMLARI.map((d) => `${d}:${TD_SECILEBILIRLIK[d].teklif}/${TD_SECILEBILIRLIK[d].siparis}`);
    assert.deepEqual(tablo, [
      'aday:uyari/uyari', 'onay_bekliyor:uyari/uyari', 'onayli:evet/evet', 'sartli_onayli:uyari/uyari',
      'uygun_degil:uyari/hayir', 'askida:uyari/hayir', 'listeden_cikarildi:uyari/hayir', 'kapsam_disi:evet/evet',
    ]);
  });
});
