import { describe, expect, it } from 'vitest';
import { bolunmusMu, parcaEtiketi, parcaNumarasi } from '../../../../arkon/web/src/data/parca.ts';
import { operatoreAcik } from '../../../../arkon/web/src/data/tmi-plan.ts';
import { kartAdi, tahtaIsleri } from './yeni/takip/tahta.ts';

// Kart #1572: elle bölünmüş işin parçaları terminalde ayrı iştir; bütün işin paketi operatöre düşmez.
describe('elle bölünmüş iş', () => {
  it('parça etiketi sunucunun yazdığı parçadan; parça yoksa etiket yok', () => {
    expect(parcaEtiketi({ tmi: { parca: { no: 2, adet: 8, toplam: 3 } } })).toBe('Parça 2/3 · 8 adet');
    expect(parcaEtiketi({ tmi: { parca: { no: 1, adet: 12 } } })).toBe('Parça 1 · 12 adet');
    for (const p of [{ tmi: {} }, { tmi: { parca: { no: '1', adet: 4 } } }, { tmi: null }, {}, null, undefined]) expect(parcaEtiketi(p)).toBeNull();
  });

  // 5682: lotun yeri operasyonunkidir; kart numarası plandaki parça numarası sayılmaz ve ekranda yazılmaz.
  it('kontrol lotu sırasıyla yazılır, plandaki parça sayılmaz; takipte kendi kartıdır', () => {
    const lot = { id: 'tmi-ie-5-p1002', no: 'ORN-UE-1', tmi: { isEmriId: 5, opNo: 40, parca: { no: 1002, adet: 200, toplam: 3, lot: { sira: 2, toplam: 3 } } } } as unknown as Parameters<typeof tahtaIsleri>[0][number];
    expect([parcaEtiketi(lot), parcaNumarasi(lot), parcaNumarasi({ tmi: { parca: { no: 2, adet: 8 } } })]).toEqual(['Lot 2 / 3 · 200 adet', null, 2]);
    expect(tahtaIsleri([lot], {}, []).map((i) => [i.tur, kartAdi(i)])).toEqual([['pay', 'ORN-UE-1 OP 40 lot 2']]);
  });

  it('bütün işin paketi operatöre düşmez, parça paketi düşer', () => {
    expect(bolunmusMu({ tmi: { bolunmus: true } })).toBe(true);
    expect(bolunmusMu({ tmi: {} })).toBe(false);
    const butun = { status: 'published', tmi: { bolunmus: true } };
    const parca = { status: 'published', tmi: { parca: { no: 1, adet: 12, toplam: 2 } } };
    expect(operatoreAcik(butun)).toBe(false);
    expect(operatoreAcik(parca)).toBe(true);
  });
});
