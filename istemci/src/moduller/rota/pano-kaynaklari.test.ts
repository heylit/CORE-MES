import { describe, expect, it } from 'vitest';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { anaSayfaKaynaklari, dolulukOlcusu, haftalikDoluluk, onayKalemi, planKalemleri, revizyonKalemi } from './pano-kaynaklari.tsx';

const yuk = (kod: string, dolu: number[], kapasite: number[]) => ({ istasyonId: kod.length, kod, ad: kod, dolu, kapasite });
const plan = (geciken: number, engelli: boolean[], istasyonYuku = [yuk('T-01', [240, 240], [480, 480])]) => ({
  gostergeler: { geciken }, emirler: engelli.map((e, i) => ({ uretimEmriId: i + 1, engelli: e })), istasyonYuku,
}) as unknown as PlanCevabi;

describe('rota rol panosu kaynakları (4594 D2)', () => {
  // Masaüstü kartı sayıyı `adet`ten okur, başlıktan çıkarmaz.
  it('başlıkta yazan sayı kaleme de yazılır (5699 K5)', () => {
    const kalemler = [...planKalemleri(plan(3, [true, false, true])), ...onayKalemi({ acikRevizyon: 2, onayBekleyen: 1 }), ...revizyonKalemi({ acikRevizyon: 2, onayBekleyen: 1 })];
    expect(kalemler.length).toBeGreaterThan(0);
    expect(kalemler.map((k) => [k.anahtar, k.adet])).toEqual(kalemler.map((k) => [k.anahtar, Number(/\d+/.exec(k.baslik)?.[0])]));
  });
  it('plandaki geciken gecikmiş, yerleşmeyen bugün aciliyetinde; ikisi de plan sayfasına götürür', () => {
    const k = planKalemleri(plan(3, [true, false, true]));
    expect(k.map((x) => [x.anahtar, x.aciliyet, x.yol])).toEqual([['geciken', 'gecikmis', '/recete-rota/plan'], ['girmeyen', 'bugun', '/recete-rota/plan']]);
    expect(k[0]?.baslik).toContain('3 emir');
    expect(k[1]?.baslik).toContain('2 emir');
  });

  it('geciken ve yerleşmeyen yoksa kalem yok (yolunda satırı kabuğun)', () => {
    expect(planKalemleri(plan(0, [false]))).toEqual([]);
  });

  it('rota onayı başkasını bekletir (bekliyor), açık revizyon haftalık; sıfırsa kalem yok', () => {
    expect(onayKalemi({ acikRevizyon: 2, onayBekleyen: 1 }).map((x) => x.aciliyet)).toEqual(['bekliyor']);
    expect(revizyonKalemi({ acikRevizyon: 2, onayBekleyen: 1 }).map((x) => x.aciliyet)).toEqual(['hafta']);
    expect(onayKalemi({ acikRevizyon: 0, onayBekleyen: 0 })).toEqual([]);
    expect(revizyonKalemi({ acikRevizyon: 0, onayBekleyen: 0 })).toEqual([]);
  });

  it('doluluk halkası toplam dolu / toplam kapasite; dağılımsızdır (halka olarak çizilir)', () => {
    const yuklar = ['A', 'B', 'C', 'D', 'E', 'F'].map((k, i) => yuk(k, [(i + 1) * 60], [600]));
    const [o] = dolulukOlcusu(plan(0, [], yuklar));
    expect(o?.deger).toBe(35);
    expect(o?.birim).toBe('%');
    expect(o?.dagilim).toEqual([]);
  });

  it('çalışma zamanı olan istasyon yoksa doluluk bilinmez (null), sıfır yazılmaz', () => {
    const [o] = dolulukOlcusu(plan(0, [], [yuk('X', [0], [0])]));
    expect(o?.deger).toBeNull();
    expect(haftalikDoluluk([])).toEqual([]);
  });

  it('doluluk yalnız önümüzdeki yedi günü sayar; sekizinci günün yükü girmez', () => {
    const [o] = dolulukOlcusu(plan(0, [], [yuk('T', [100, 0, 0, 0, 0, 0, 0, 900], [100, 100, 100, 100, 100, 100, 100, 100])]));
    expect(o?.deger).toBe(14);
  });

  it('rota onayı yalnız rotayı onaylayana, plan kaynakları planı okuyana görünür', () => {
    const islem = (a: string) => anaSayfaKaynaklari.find((k) => k.anahtar === a);
    expect([islem('rota-onay-is')?.islem, islem('rota-onay-is')?.veya]).toEqual(['rota.onayla', undefined]);
    expect(islem('plan-is')?.islem).toBe('plan.oku');
  });
});
