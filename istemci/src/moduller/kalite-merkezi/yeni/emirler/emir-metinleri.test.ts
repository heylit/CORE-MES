import { describe, expect, it } from 'vitest';
import { gorunenNumuneler, isYazisi, kuralAyrintisi, lotYazisi, olcumEngeli, olcuyuOku, parcaSayildi, planYazisi, sonrakiParca } from './emir-metinleri.ts';
import { ornekAdim, ornekEmir, ornekParti } from './emir-ornek.ts';

const karar = { no: 'LOT-1', sonuc: 'Kabul' as const, kisi: null, tarih: null };

describe('5682 ölçülecek parça', () => {
  const adim = ornekAdim(), parti = ornekParti();
  it('sayılmamış parçaya kendiliğinden geçilmez; ilk parça sayılmadan da ölçülür', () => {
    expect(sonrakiParca(adim, parti, null)).toBe(1);
    expect(sonrakiParca(adim, parti, 1)).toBe(5);
    expect(sonrakiParca(adim, parti, 5)).toBe(1);
    expect(sonrakiParca(adim, { ...parti, sayilan: 10 }, 5)).toBe(10);
    expect(sonrakiParca(adim, { ...parti, sayilan: null }, 1)).toBeNull();
    expect(parcaSayildi(adim, { sayilan: 0 }, 1)).toBe(true);
    expect(parcaSayildi({ tur: 'kalite' }, { sayilan: 0 }, 9)).toBe(true);
  });
  it('sınır dışı ama eksik ölçülü parça sırada kalır, bütün ölçüsü girilmiş olan kalmaz', () => {
    const p = ornekParti({ numuneler: [{ sira: 1, kume: 0, hal: 'bozuk', eksik: 1 }, { sira: 5, kume: 0, hal: 'bozuk', eksik: 0 }] });
    expect(sonrakiParca(adim, p, null)).toBe(1);
    expect(sonrakiParca(adim, p, 1)).toBeNull();
  });
  it('yüzde yüz kontrolde yalnız açık parçanın çevresi çizilir; telefonda uygun ölçülenler toplanır', () => {
    const cok = Array.from({ length: 500 }, (_, i) => ({ sira: i + 1, kume: 0, hal: i < 200 ? 'tamam' as const : 'bos' as const, eksik: i < 200 ? 0 : 2 }));
    const g = gorunenNumuneler(cok, 250, false);
    expect([g.length, g[0]!.sira, g.at(-1)!.sira]).toEqual([31, 235, 265]);
    expect(gorunenNumuneler(cok, 500, false).at(-1)!.sira).toBe(500);
    expect(gorunenNumuneler(cok, 1, false)[0]!.sira).toBe(1);
    const az = [...cok.slice(0, 3), { sira: 4, kume: 0, hal: 'bozuk' as const, eksik: 0 }, { sira: 5, kume: 0, hal: 'bos' as const, eksik: 2 }];
    expect(gorunenNumuneler(az, 2, true).map((n) => n.sira)).toEqual([2, 4, 5]);
  });
});

describe('5682 ölçülen değer', () => {
  const b = { id: 7, alt: '9.9', ust: '10.1' };
  it('virgüllü değer okunur ve sınırla karşılaştırılır; okunamayan gönderilmez; virgül kayması önerilir', () => {
    expect(olcuyuOku(b, ' 10,05 ')).toEqual({ uygun: true, hata: null, oneri: null, satir: { balonId: 7, deger: '10.05' } });
    expect(olcuyuOku(b, '12')).toMatchObject({ uygun: false, oneri: null, satir: { deger: '12' } });
    expect(olcuyuOku(b, '1005')).toMatchObject({ uygun: false, oneri: 10.05 });
    expect(olcuyuOku(b, 'on')).toMatchObject({ uygun: null, satir: null, hata: 'Değer sayı olmalı' });
    expect(olcuyuOku(b, '')).toEqual({ uygun: null, hata: null, oneri: null, satir: null });
  });
  it('tek taraflı sınır ve geçer geçmez ölçü', () => {
    expect(olcuyuOku({ id: 7, alt: null, ust: '1.6' }, '1,6').uygun).toBe(true);
    expect(olcuyuOku({ id: 7, alt: null, ust: null }, 'gecer')).toMatchObject({ uygun: true, satir: { balonId: 7, nitel: 'gecer' } });
    expect(olcuyuOku({ id: 7, alt: null, ust: null }, 'gecmez')).toMatchObject({ uygun: false, satir: { nitel: 'gecmez' } });
  });
});

describe('5682 ölçüm neden yazılamaz', () => {
  it('kilit, karar, başlamamış adım ve yetki ayrı ayrı söylenir; hiçbiri yoksa yazılır', () => {
    const e = ornekEmir(), a = ornekAdim(), p = ornekParti();
    expect(olcumEngeli(e, a, p, true)).toBeNull();
    expect(olcumEngeli(ornekEmir({ kilit: 'iptal' }), a, p, true)).toMatch(/iptal edildi/);
    expect(olcumEngeli(e, ornekAdim({ durum: 'bekliyor' }), p, true)).toMatch(/başlamadı/);
    expect(olcumEngeli(e, a, ornekParti({ karar }), true)).toMatch(/Lot kararı verildi/);
    expect(olcumEngeli(e, a, p, false)).toMatch(/yetkiniz yok/);
  });
});

describe('5682 yazılar', () => {
  it('plan, sıradaki iş ve lot kararı', () => {
    expect(planYazisi(ornekAdim())).toBe('İlk parça, her 5 parçada bir');
    expect(planYazisi(ornekAdim({ plan: null }))).toBe('Yok');
    expect(planYazisi(ornekAdim({ tur: 'kalite', plan: { kaynak: 'genel', kurallar: [], aql: { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' }, siddet: 'Normal', tabanGecti: false } }))).toMatch(/^AQL II, kritik %100 muayene, majör 1[.,]0, minör 2[.,]5$/);
    const plan = ornekAdim().plan!, [ilk, her] = plan.kurallar;
    expect(kuralAyrintisi(ornekAdim())).toEqual(['Operatör ölçer, bütün ölçüler']);
    expect(kuralAyrintisi(ornekAdim({ plan: { ...plan, kurallar: [{ ...ilk!, kim: ['kalite'], kapi: true }, { ...her!, balonlar: [1, 3] }] } })))
      .toEqual(['İlk parça: kalite ölçer, bütün ölçüler, kalite kararı beklenir', 'Her 5 parçada bir: operatör ölçer, ölçü 1, 3']);
    expect(kuralAyrintisi(ornekAdim({ tur: 'kalite' }))).toEqual([]);
    expect(isYazisi({ kod: 'olculecek', opNo: 20, adet: 3 })).toEqual({ metin: 'OP 20: 3 ölçülecek', ton: 'uyari' });
    expect(lotYazisi({ hal: 'kabul', kararli: 1, toplam: 2 })).toEqual({ metin: '1 / 2 kabul', ton: 'bilgi' });
    expect(lotYazisi({ hal: 'gonderilmedi', kararli: 0, toplam: 1 }).metin).toBe('Terminale gönderilmedi');
  });
});
