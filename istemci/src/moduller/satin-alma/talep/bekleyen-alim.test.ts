import { describe, expect, it } from 'vitest';
import type { EmirMalzemeOnerisi } from '#paylasilan/sozlesme/satin-alma.ts';
import { bekleniyorMetni, bekleyenleriTopla } from './bekleyen-alim.ts';
import { satirUyarilari } from './emir-onerisi.ts';

// 5672: öneriden düşülen alım, hangi emrin hangi kaydı olduğu ve termini geçtiyse günüyle okunur. Veriler uydurmadır (ORN-).
const BUGUN = '2026-12-30';
type Alim = NonNullable<EmirMalzemeOnerisi['baskaAlimlar']>['satirlar'][number];
const alim = (ek: Partial<Alim> = {}): Alim => ({ tur: 'siparis', no: 'SP-ORN-1', emirNo: 'UE-ORN-1', emirHali: 'iptal', miktar: 5, termin: null, ...ek });
const satir = (satirlar: Alim[], ek: Partial<EmirMalzemeOnerisi> = {}, dusulen?: number): EmirMalzemeOnerisi => {
  const toplam = satirlar.reduce((t, a) => t + a.miktar, 0);
  return { malzeme: { no: 1, kod: 'ORN-M-1', ad: 'ORN malzeme' }, miktar: 3, birim: 'adet', acik: [], baskaEmir: toplam, anaIs: 0, bagsiz: 0, baskaBirim: [], baskaAlimlar: { dusulen: dusulen ?? toplam, satirlar }, ...ek };
};
const oku = (...a: Parameters<typeof satir>): string[] => satirUyarilari(satir(...a), BUGUN);

describe('5672 öneriden düşülen alımın metni', () => {
  it('siparişte emrin hâli ve sipariş no; geçmiş termin günüyle, gelecek ya da boş termin yazılmaz', () => {
    expect(oku([alim({ termin: '2026-12-29' })])).toEqual(['İptal edilen UE-ORN-1 için verilen SP-ORN-1 siparişinden 5 adet bekleniyor, termini 29.12.2026 tarihinde geçti; öneriden düşüldü.']);
    for (const termin of [null, BUGUN, '2027-01-05']) expect(oku([alim({ termin })]), String(termin)).toEqual(['İptal edilen UE-ORN-1 için verilen SP-ORN-1 siparişinden 5 adet bekleniyor; öneriden düşüldü.']);
    expect(oku([alim({ emirHali: 'bitti' })])[0]).toMatch(/^Biten UE-ORN-1 için/);
    for (const emirHali of ['acik', 'suruyor'] as const) expect(oku([alim({ emirHali })])[0]).toMatch(/^UE-ORN-1 için verilen/);
  });
  it('talep ve girişte bekleyen mal kendi cümlesiyle', () => {
    expect(oku([alim({ tur: 'talep', no: 'ST-ORN-1' }), alim({ tur: 'kalite', emirHali: 'acik' })])).toEqual([
      'İptal edilen UE-ORN-1 için açılan ST-ORN-1 talebinde 5 adet var; öneriden düşüldü.',
      'UE-ORN-1 için gelen 5 adet girişte kalite kararı bekliyor (SP-ORN-1); öneriden düşüldü.',
    ]);
  });
  it('beş alımda termini geçen, sonra iptal edilen önce; kalan ikisi sayısı ve toplamıyla', () => {
    const l = oku([alim({ no: 'A1', emirHali: 'acik', miktar: 1 }), alim({ no: 'A2', emirHali: 'acik', miktar: 7 }), alim({ no: 'I1' }), alim({ no: 'I2' }), alim({ no: 'G1', emirHali: 'acik', termin: '2026-01-02' })]);
    expect(l).toHaveLength(4);
    expect(l.slice(0, 3).map((x) => ['G1', 'I1', 'I2', 'A1', 'A2'].find((n) => x.includes(n)))).toEqual(['G1', 'I1', 'I2']);
    expect(l[3]).toBe('Ve 2 alım daha, toplam 8 adet; öneriden düşüldü.');
  });
  it('öneri sıfırsa ve mal gecikmişse yapılacak iş yazar; öneri varken ya da mal gecikmemişken yazmaz', () => {
    const son = 'Bekleyen malın termini geçti. Gelmeyecekse satın alma kalanı siparişten düşsün; o zaman miktar yeniden önerilir.';
    expect(oku([alim({ termin: '2026-12-01' })], { miktar: 0 }).at(-1)).toBe(son);
    expect(oku([alim({ termin: '2026-12-01' })])).not.toContain(son);
    expect(oku([alim({ termin: '2027-01-05' })], { miktar: 0 })).not.toContain(son);
  });
  it('alımın yalnız bir kısmı düşüldüyse satır "düşüldü" demez, gerçek miktar sona yazılır', () => {
    expect(oku([alim({ miktar: 8 })], {}, 5)).toEqual(['İptal edilen UE-ORN-1 için verilen SP-ORN-1 siparişinden 8 adet bekleniyor.',
      'Öneriden 5 adet düşüldü; gerisi kendi emrine gerekli ya da bu emrin ihtiyacından fazla.']);
  });
  it('öneriden düşen yoksa başka emrin alımı yazılmaz', () => {
    const { baskaAlimlar: _b, ...yok } = satir([]);
    expect(satirUyarilari(yok, BUGUN)).toEqual([]);
  });
});

describe('5672 bekleyen mal', () => {
  it('aynı siparişin aynı günlü kalemleri toplanır; günü ya da birimi ayrı olan ayrı kalır', () => {
    const a = { no: 'SP-ORN-1', miktar: 0.1, birim: 'kg', termin: '2026-12-01' };
    expect(bekleyenleriTopla([a, { ...a, miktar: 0.2 }, { ...a, birim: 'adet' }, { ...a, termin: null }]).map((x) => [x.miktar, x.birim, x.termin])).toEqual([[0.3, 'kg', '2026-12-01'], [0.1, 'adet', '2026-12-01'], [0.1, 'kg', null]]);
    expect(bekleniyorMetni(a, BUGUN)).toBe('0,1 kg bekleniyor, termini 01.12.2026 tarihinde geçti');
  });
});
