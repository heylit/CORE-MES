import { describe, expect, it } from 'vitest';
import type { YerlesimCevabi } from '#paylasilan/sozlesme/atolye.ts';
import { fabrikaGovdesi, fabrikaTaslagiKur, govdeyeCevir, taslakKur } from './duzenleyici-durumu.ts';
import { alanIcinde, alaninKareleri, kareAraligi } from './uretim-alanlari.ts';

// Bölüm 20 x 10 m, kare 5 m: sütun A-D, satır 1-2.
const bolum = (id: number, fabrika: { x: string; z: string; donus: string }): YerlesimCevabi => ({
  salon: {
    id, kod: `S${id}`, ad: `Deneme ${id}`, genislik: '20.00', derinlik: '10.00', hucreBoyu: '5.00', surum: id, fabrika, giris: null,
    kaydeden: { id: 1, ad: null }, kaydedildi: '', sutunlar: ['A', 'B', 'C', 'D'], satirlar: ['1', '2'],
  },
  makineYerleri: [],
  istasyonYerleri: [],
  raflar: [], alanlar: [], duvarlar: [], gecisler: [],
  isMerkeziYerleri: [{ isMerkeziId: 1, kod: 'ORN-TAL', ad: 'Talaşlı', aktif: true, x: '7.50', z: '5.00', genislik: '15.00', derinlik: '10.00' }],
  istasyonAlanlari: [{ istasyonId: 4, yon: 'giris', x: '17.50', z: '2.50', genislik: '5.00', derinlik: '5.00' }],
});

describe('4604 D5 üretim alanı kareleri', () => {
  const tek = { sutunlar: ['A', 'B', 'C', 'D'], satirlar: ['1', '2'] };

  it('sürüklemenin iki noktası kareleri kapsar; kenardaki nokta son kareye sınırlanır; ad ve ölçü bölümün ekseninde', () => {
    const t = taslakKur(bolum(1, { x: '0.00', z: '0.00', donus: '0.0' }));
    expect(kareAraligi(t, { x: 6, z: 1 }, { x: 13, z: 8 }, tek)).toMatchObject({ ad: 'B1-C2', sutun: 2, satir: 2, merkez: { x: 10, z: 5 }, genislik: 10, derinlik: 10 });
    expect(kareAraligi(t, { x: 19, z: 4 }, { x: 99, z: 4 }, tek)).toMatchObject({ ad: 'D1', genislik: 5, derinlik: 5 });
    expect(alaninKareleri(t, { x: 7.5, z: 5, genislik: 15, derinlik: 10 }, tek)).toBe('A1-C2');
    // Bölüm kenarı kare katı değilse son kare bölüm kenarında kırpılır (22 m'de E sütunu 2 m).
    const dar = taslakKur({ ...bolum(1, { x: '0.00', z: '0.00', donus: '0.0' }), salon: { ...bolum(1, { x: '0.00', z: '0.00', donus: '0.0' }).salon, genislik: '22.00' } });
    expect(kareAraligi(dar, { x: 16, z: 1 }, { x: 21.5, z: 1 }, { sutunlar: ['A', 'B', 'C', 'D', 'E'], satirlar: ['1', '2'] }))
      .toMatchObject({ ad: 'D1-E1', genislik: 7, merkez: { x: 18.5, z: 2.5 } });
  });

  it('alanın içinde: dört kenar da denetlenir (1 mm pay)', () => {
    const dis = { x: 10, z: 5, genislik: 10, derinlik: 6 };
    expect(alanIcinde({ x: 10, z: 5, genislik: 10, derinlik: 6 }, dis)).toBe(true);
    expect(alanIcinde({ x: 6, z: 5, genislik: 2, derinlik: 2 }, dis)).toBe(true);
    expect(alanIcinde({ x: 5.5, z: 5, genislik: 2, derinlik: 2 }, dis)).toBe(false);
    expect(alanIcinde({ x: 14.5, z: 5, genislik: 2, derinlik: 2 }, dis)).toBe(false);
    expect(alanIcinde({ x: 10, z: 2.5, genislik: 2, derinlik: 2 }, dis)).toBe(false);
    expect(alanIcinde({ x: 10, z: 7.5, genislik: 2, derinlik: 2 }, dis)).toBe(false);
  });

  it('döndürülmüş bölümde ölçü bölümün kendi ekseninde kalır; kayıtta alan dönüşsüz ve bölüm metresinde gider', () => {
    const t = fabrikaTaslagiKur([bolum(2, { x: '50.00', z: '0.00', donus: '90.0' })]);
    const im = t.isMerkezleri?.[0];
    expect(im).toMatchObject({ x: 45, z: 7.5, donus: 90, genislik: 15, derinlik: 10 });
    // Tek kareye düşen sürükleme tek kare verir; ölçü bölümün ekseninde.
    const k = kareAraligi(t, { x: 46, z: 16 }, { x: 49, z: 19 });
    expect(k).toMatchObject({ sutun: 1, satir: 1, genislik: 5, derinlik: 5 });
    if (im) expect(alaninKareleri(t, im)).toBe('A1-C2');
    const h = fabrikaGovdesi(t);
    expect(h.disarida).toEqual([]);
    const y = h.govde.bolumler[0]?.yerlesim;
    expect(y?.isMerkeziYerleri).toEqual([{ isMerkeziId: 1, x: 7.5, z: 5, genislik: 15, derinlik: 10 }]);
    expect(y?.istasyonAlanlari).toEqual([{ istasyonId: 4, yon: 'giris', x: 17.5, z: 2.5, genislik: 5, derinlik: 5 }]);
    expect(h.eslesme.get('salon:2/ismerkezi:1')).toBe('ismerkezi:1');
    expect(h.eslesme.get('salon:2/istalan:4:giris')).toBe('istalan:4:giris');
  });

  it('tek bölüm kaydı alanları ve bulgu eşlemesini taşır; alanları okumamış taslak göndermez (sunucuda kalır)', () => {
    const t = taslakKur(bolum(1, { x: '0.00', z: '0.00', donus: '0.0' }));
    const h = govdeyeCevir(t);
    expect(h.govde.isMerkeziYerleri).toEqual([{ isMerkeziId: 1, x: 7.5, z: 5, genislik: 15, derinlik: 10 }]);
    expect(h.eslesme.get('istalan:4:giris')).toBe('istalan:4:giris');
    const eski = govdeyeCevir({ ...t, isMerkezleri: undefined, istasyonAlanlari: undefined }).govde;
    expect('isMerkeziYerleri' in eski || 'istasyonAlanlari' in eski).toBe(false);
  });
});
