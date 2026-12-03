import { describe, expect, test } from 'vitest';
import type { KaynakKatman, Katman } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import { degistir, gorunumBaslat, kipSec, yalnizBu } from '../../../ortak/cizim/isaret/katmanlar.ts';
import { gorunenBalonlar, gorunenOgeler, kaynakOzeti, katmanOzeti } from './Katmanlar.tsx';

const katman = (id: number, bolum: Katman['bolum'], tur: Katman['tur'], ogeler: Katman['ogeler']): Katman => ({
  id, revizyonId: 1, ad: `ORN-${String(id)}`, bolum, tur, ogeler, acan: { id: 1, ad: 'ORN-Kişi' }, acildi: '2026-12-03T09:00:00.000Z', guncellendi: null, surum: 1, duzenler: false,
});
const BALON = { sayfa: 1, oge: { tur: 'raptiye', x: 4, y: 4, renk: 'done' } } as const;
const ORTU = { sayfa: 1, oge: { tur: 'ortu', x: 1, y: 1, g: 20, y2: 10 } } as const;
const K = [katman(1, 'kalite', 'isaret', [BALON]), katman(2, 'satin-alma', 'ortu', [ORTU])];

describe('Çizim Merkezi katmanları (4184)', () => {
  test('tümde iki katmanın öğeleri, kökte hiçbiri görüntüleyiciye gider', () => {
    expect(gorunenOgeler(K, gorunumBaslat())).toEqual([BALON, ORTU]);
    expect(gorunenOgeler(K, kipSec(gorunumBaslat(), 'kok'))).toEqual([]);
  });
  test('gizlenen katmanın öğesi çizilmez; yalnız bu tek katmanı çizer', () => {
    const ozet = K.map((k) => ({ anahtar: String(k.id) }));
    expect(gorunenOgeler(K, degistir(gorunumBaslat(), ozet, '2'))).toEqual([BALON]);
    expect(gorunenOgeler(K, yalnizBu('2'))).toEqual([ORTU]);
  });
  test('panel satırı bölüm adını, rengini ve öğe sayısını taşır', () => {
    const o = katmanOzeti(K[1]!);
    expect([o.ad, o.renk, o.tur]).toEqual(['Satın alma · ORN-2', 'hold', 'ortu']);
    expect(o.alt.startsWith('1 öğe · ORN-Kişi')).toBe(true);
  });
  test('kaynaklı katmanlar (4184-3) salt okunurdur; gizlenince ne işareti ne balonu çizilir', () => {
    const DAIRE = { sayfa: 1, oge: { tur: 'daire', x: 5, y: 5, g: 20, y2: 20, renk: 'stop' } } as const;
    const KB = { sayfa: 1, no: 4, x: 100, y: 100, kritik: false };
    const kaynakli: KaynakKatman[] = [
      { anahtar: 'kalite-7', kaynak: 'kalite-merkezi', ad: 'Kontrol planı balonları', alt: '1 balon', ogeler: [], balonlar: [KB] },
      { anahtar: 'toplanti-3', kaynak: 'toplanti', ad: 'ORN-Toplantı', alt: '1 işaret', ogeler: [DAIRE], balonlar: [] },
    ];
    const o = kaynakOzeti(kaynakli[1]!);
    expect([o.ad, o.duzenler, o.kaynak]).toEqual(['Toplantı · ORN-Toplantı', false, 'Toplantı']);
    expect(gorunenOgeler(K, gorunumBaslat(), kaynakli)).toEqual([BALON, ORTU, DAIRE]);
    expect(gorunenBalonlar(K, gorunumBaslat(), kaynakli)).toEqual([KB]);
    const hepsi = [...K.map((k) => ({ anahtar: String(k.id) })), ...kaynakli];
    const balonsuz = degistir(gorunumBaslat(), hepsi, 'kalite-7');
    expect(gorunenBalonlar(K, balonsuz, kaynakli)).toEqual([]);
    expect(gorunenOgeler(K, yalnizBu('toplanti-3'), kaynakli)).toEqual([DAIRE]);
    expect(gorunenBalonlar(K, kipSec(gorunumBaslat(), 'kok'), kaynakli)).toEqual([]);
  });
});
