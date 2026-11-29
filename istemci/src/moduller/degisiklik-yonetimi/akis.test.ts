import { describe, expect, it } from 'vitest';
import type { AcikDegisiklik } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { AKIS_ASAMALARI, parcaAkisi } from './akis.ts';

const talep = (durum: Extract<AcikDegisiklik, { tur: 'talep' }>['durum']): AcikDegisiklik => ({ tur: 'talep', id: 1, no: 'ECR-1', baslik: 'Deneme', sinif: null, durum });
const emir = (durum: Extract<AcikDegisiklik, { tur: 'emir' }>['durum']): AcikDegisiklik => ({ tur: 'emir', id: 2, no: 'ECO-2', baslik: 'Deneme', sinif: 'D2', durum });

describe('3832 parça akışı', () => {
  it('açık değişiklik yoksa şerit yok', () => { expect(parcaAkisi([])).toBeNull(); });

  it('talep durumları değerlendirme, CCB ve ECO aşamasına; müşteri onayında CCB biter, ECO sırada', () => {
    expect(parcaAkisi([talep('gonderildi')])?.sira).toBe(1);
    expect(parcaAkisi([talep('ccb_bekliyor')])?.sira).toBe(2);
    const m = parcaAkisi([talep('musteri_onayi_bekliyor')]);
    expect([m?.sira, m?.bilgi[3], m?.bilgi.filter((b) => b !== null).length]).toEqual([3, 'Müşteri onayı', 1]);
    expect(parcaAkisi([talep('onaylandi')])?.bilgi.every((b) => b === null)).toBe(true);
    expect(parcaAkisi([talep('onaylandi')])?.sira).toBe(3);
    expect(parcaAkisi([talep('reddedildi')])?.durdu).toBe(2);
  });

  it('emir durumları ECO, yayın, uygulama ve kapanışa; kapanan emirde hepsi biter', () => {
    expect(['acik', 'yayina_hazir', 'uygulamada', 'dogrulama', 'kapandi'].map((d) => parcaAkisi([emir(d as never)])?.sira)).toEqual([3, 4, 5, 6, AKIS_ASAMALARI.length]);
    expect(parcaAkisi([emir('karar')])?.bilgi.every((b) => b === null)).toBe(true);
  });

  it('emir talepten önce seçilir, öbürleri sayılır', () => {
    const a = parcaAkisi([talep('analizde'), emir('karar')]);
    expect([a?.degisiklik.no, a?.digerleri]).toEqual(['ECO-2', 1]);
  });
});
