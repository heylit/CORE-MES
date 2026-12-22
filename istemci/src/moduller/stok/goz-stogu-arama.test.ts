import { describe, expect, it } from 'vitest';
import { gozdekiStokAra } from './goz-stogu-arama.ts';

const S = [
  { malzemeId: 921, malzemeAd: 'ORN Çelik çubuk', partiEtiketi: 'LT-1041 · ORN-TP-7' },
  { malzemeId: 922, malzemeAd: 'ORN Işıklı flanş', partiEtiketi: 'ORN-LOT-2' },
  { malzemeId: 41, malzemeAd: null, partiEtiketi: null },
];
const bul = (m: string) => gozdekiStokAra(S, m).map((x) => x.malzemeId);

describe('gözdeki stokta arama (4690)', () => {
  it('boş arama bütün satırları bırakır; uymayan arama hiçbirini', () => {
    expect(bul('  ')).toEqual([921, 922, 41]);
    expect(bul('yok böyle')).toEqual([]);
  });
  it('ad ve parti; sözcük sırası, büyük-küçük harf ve Türkçe harf önemsiz', () => {
    expect(bul('ÇUBUK çelik')).toEqual([921]);
    expect(bul('celik')).toEqual([921]);
    expect(bul('ISIKLI FLANS')).toEqual([922]);
    // I harfi Türkçe küçültmede ı olur; i ile yazılan da bulmalı.
    expect(bul('isikli flans')).toEqual([922]);
    expect(bul('orn-tp-7')).toEqual([921]);
    expect(bul('çubuk lot-2')).toEqual([]);
  });
  it('adı ve partisi olmayan satır ekrandaki yazısıyla bulunur', () => {
    expect(bul('kart 41')).toEqual([41]);
    expect(bul('parti bilinmiyor')).toEqual([41]);
  });
  it('okutulan etiket: lot kendi satırını, malzeme kartın kimliğini bulur', () => {
    expect(bul('LOT:ORN-LOT-2')).toEqual([922]);
    expect(bul('CM1/LOT:LT-1041/BT:261122')).toEqual([921]);
    expect(bul('MLZ:41')).toEqual([41]);
    expect(bul('MLZ:92')).toEqual([]);
  });
});
