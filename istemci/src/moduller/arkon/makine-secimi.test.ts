import { describe, expect, it } from 'vitest';
import {
  ayrimAciklamasi, bozukEtiketi, bozukMakine, bozukSifati, calisilanMakineler, calisirSecim, baslatmaMakineReddi, calisabildigiMakineler, varsayilanSecim, ayrimEtiketi, kayittakiMakineler, kilitsizSecim, makineAyrimi, makineSecimiGorunur, secimOzeti, secimiDegistir, seciliMakineler,
} from '../../../../arkon/web/src/data/makine-secimi.ts';

const M = [{ id: 'M1', name: 'Torna 1' }, { id: 'M2', name: 'Torna 2' }, { id: 'M3' }];

// Kart #1148: terminalde makine seçimi. Sunucu tarafı kuralları sunucu/moduller/arkon/kurallar.test.ts ve yansima.test.ts'tedir.
describe('terminal makine seçimi', () => {
  it('seçici yalnız birden çok makineli istasyonda ve iş çalışmıyorken görünür', () => {
    expect(makineSecimiGorunur(M, 'queued')).toBe(true);
    expect(makineSecimiGorunur(M, 'paused')).toBe(true);
    expect(makineSecimiGorunur(M, 'running')).toBe(false);
    expect(makineSecimiGorunur([M[0]!], 'queued')).toBe(false);
    expect(makineSecimiGorunur([], 'queued')).toBe(false);
  });

  it('2046 a: seçici yalnız kişinin çalışabildiği makineleri gösterir; liste yoksa süzmez', () => {
    expect(calisabildigiMakineler(M, ['M2', 'X9']).map((m) => m.id)).toEqual(['M2']);
    expect(calisabildigiMakineler(M, [])).toEqual([]);
    expect(calisabildigiMakineler(M, null)).toEqual(M);
    expect(calisabildigiMakineler(M, undefined)).toEqual(M);
    expect(makineSecimiGorunur(calisabildigiMakineler(M, ['M1']), 'queued')).toBe(false);
  });

  it('2055 a: çok makineli istasyonda seçim ya da plan makinesi olmadan Başlat reddedilir; tek makinede ve tek seçenekte geçer', () => {
    expect(baslatmaMakineReddi(M, M, [], null)).toMatch(/Makine seçin/);
    expect(baslatmaMakineReddi(M, M, ['M2'], null)).toBeNull();
    expect(baslatmaMakineReddi(M, M, [], 'M1')).toBeNull();
    expect(baslatmaMakineReddi([M[0]!], [M[0]!], [], null)).toBeNull();
    expect(baslatmaMakineReddi([], [], [], null)).toBeNull();
    expect(baslatmaMakineReddi(M, [M[1]!], [], null)).toBeNull();
    expect(baslatmaMakineReddi(M, [], [], null)).toMatch(/çalışabileceğiniz makine yok/);
  });

  it('2055 a: kişinin çalışabildiği tek makine kalınca o makine kayda yazılır; seçim varsa ona dokunulmaz', () => {
    expect(varsayilanSecim(M, [M[1]!], [])).toEqual(['M2']);
    expect(varsayilanSecim(M, [M[1]!], ['M3'])).toEqual(['M3']);
    expect(varsayilanSecim(M, M, [])).toEqual([]);
    expect(varsayilanSecim([M[0]!], [M[0]!], [])).toEqual([]);
    expect(kayittakiMakineler(varsayilanSecim(M, [M[1]!], []), [M[1]!], 'running')).toEqual(['M2']);
  });

  it('4693: bir iş tek makineye yazılır; yeni makine eskisinin yerine geçer, seçiliye dokunmak bırakır', () => {
    expect(secimiDegistir([], 'M1')).toEqual(['M1']);
    expect(secimiDegistir(['M1'], 'M2')).toEqual(['M2']);
    expect(secimiDegistir(['M2'], 'M2')).toEqual([]);
  });

  it('4693: çalışılan makineler paketten okunur; bozuk ya da eksik alan boş listedir', () => {
    expect(calisilanMakineler({ tmi: { calisilanMakineler: ['M1', '', 3, 'M2'] } })).toEqual(['M1', 'M2']);
    for (const p of [null, undefined, {}, { tmi: null }, { tmi: {} }, { tmi: { calisilanMakineler: 'M1' } }]) expect(calisilanMakineler(p)).toEqual([]);
  });

  it('kayıtta seçim yalnız çalışmaya geçişte ve istasyonun makineleriyle gider; seçim yoksa alan yoktur', () => {
    expect(kayittakiMakineler(['M2'], M, 'running')).toEqual(['M2']);
    expect(kayittakiMakineler([], M, 'running')).toBeUndefined();
    expect(kayittakiMakineler(['M2'], M, 'paused')).toBeUndefined();
    expect(kayittakiMakineler(['M2'], M, 'stopped')).toBeUndefined();
    expect(kayittakiMakineler(['BASKA'], M, 'running')).toBeUndefined();
    expect(seciliMakineler(['M1', 'BASKA', 'M3'], M)).toEqual(['M1', 'M3']);
  });

  it('özet seçileni ya da varsayılanı söyler', () => {
    expect(secimOzeti(['M1'], 'M3', ['M2'])).toBe('İş M1 makinesine yazılır');
    expect(secimOzeti([], null, ['M2'])).toBe('Seçilmezse son çalıştığı M2 makinesinde sürer');
    expect(secimOzeti([], null, ['M1', 'M2'])).toBe('Son olarak M1 ve M2 makinelerinde çalıştı; birini seçin');
    expect(secimOzeti([], 'M3')).toBe('Seçilmezse M3 makinesinde başlar');
    expect(secimOzeti([], null)).toBe('Seçilmezse işe atanmış makinede başlar');
  });

  // 393 d: ayrımlar sunucunun başlatma denetimiyle aynı kuraldan gelir (sunucu/moduller/arkon/makine-ayrimi.test.ts).
  const AYRIM = { planMakinesi: 'M1', ayrimlar: [{ mc: 'M2', emirNo: 'E-7', opNo: 20, baslangic: '2026-10-21T10:30:00+03:00' }] };
  const saat = (an: number) => new Date(an).toISOString().slice(11, 16);

  it('ayrılmış makine kilitlidir, öbürleri değil; ayrım okunamazsa hiçbiri kilitli değildir', () => {
    expect(makineAyrimi(AYRIM, 'M2')?.emirNo).toBe('E-7');
    expect(makineAyrimi(AYRIM, 'M1')).toBeNull();
    expect(makineAyrimi(null, 'M2')).toBeNull();
  });

  it('kilit seçimden sonra gelirse kilitli makine seçimden ve kayıttan düşer', () => {
    expect(kilitsizSecim(['M1', 'M2', 'M3'], AYRIM)).toEqual(['M1', 'M3']);
    expect(kilitsizSecim(['M2'], null)).toEqual(['M2']);
    expect(kayittakiMakineler(kilitsizSecim(['M2'], AYRIM), M, 'running')).toBeUndefined();
  });

  it('kilit metni saati, emir no ve op no ile söyler', () => {
    const a = AYRIM.ayrimlar[0]!;
    expect(ayrimEtiketi(a, saat)).toBe('07:30 · E-7');
    expect(ayrimAciklamasi(a, saat)).toBe('Başka işe ayrılmış: E-7 op 20, başlangıç 07:30. Bu makinede başlatılamaz.');
  });

  it('5311: bozuk makine seçimden düşer, seçim özeti hâlini yazar; durumu okunmamışsa bir şey uydurulmaz', () => {
    const b = { ...AYRIM, bozuklar: [{ mc: 'M1', durum: 'ariza' as const, aciklama: 'Deneme arızası' }, { mc: 'M3', durum: 'bakim' as const, aciklama: null }] };
    expect(calisirSecim(['M1', 'M2', 'M3'], b)).toEqual(['M2']);
    expect(calisirSecim(['M1'], AYRIM)).toEqual(['M1']);
    expect(calisirSecim(['M1'], null)).toEqual(['M1']);
    expect([bozukMakine(b, 'M1'), bozukMakine(b, 'M3')].map((x) => x && bozukEtiketi(x))).toEqual(['arızalı', 'bakımda']);
    expect([bozukMakine(b, 'M1'), bozukMakine(b, 'M3')].map((x) => x && bozukSifati(x))).toEqual(['arızalı', 'bakımdaki']);
    expect([bozukMakine(b, 'M2'), bozukMakine(b, null), bozukMakine(AYRIM, 'M1'), bozukMakine(null, 'M1')]).toEqual([null, null, null, null]);
    expect(secimOzeti([], 'M3', [], 'bakımdaki')).toBe('Seçilmezse bakımdaki M3 makinesinde başlar');
    expect(secimOzeti([], null, ['M1'], 'arızalı')).toBe('Seçilmezse son çalıştığı arızalı M1 makinesinde sürer');
    expect(secimOzeti(['M2'], 'M3', [], 'bakımdaki')).toBe('İş M2 makinesine yazılır');
  });
});
