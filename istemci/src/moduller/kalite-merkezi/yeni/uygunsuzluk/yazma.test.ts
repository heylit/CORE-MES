import { describe, expect, it } from 'vitest';
import type { Dof, Ncr, Vir } from '../tipler.ts';
import { olaylariKur } from './asama.ts';
import { adetOku, cevapKarari, KARARLAR, kararYaz, sorulacakOnay, surenIsler, talepOf, yeniDof, yeniTalep } from './yazma.ts';

const N: Ncr = { _id: 'n', no: 'NCR-2026-0001', durum: 'Açık', parcaNo: 'ORN-P1', hataTipi: 'Boyutsal', lot: 'ORN-L1', miktar: 3, sorumlu: 'Deneme A' };
const GUN = '2026-12-30';
const olay = (n: Partial<Ncr>, vir: Partial<Vir>[] = [], dof: Partial<Dof>[] = []) =>
  olaylariKur({ ncr: [{ ...N, ...n }], capa: dof.map((d, i) => ({ _id: `d${String(i)}`, ncrRef: 'n', ...d })), vir: vir.map((v, i) => ({ _id: `v${String(i)}`, ncrRef: 'n', ...v })) })[0]!;

describe('adımların yazdığı kayıtlar (5365)', () => {
  it('karar durumu yalnız ileri alır; öteki alanlara dokunmaz', () => {
    expect(kararYaz(N, 'Hurda', ' ORN neden ')).toEqual({ ...N, mrb: 'Hurda', mrbGerekce: 'ORN neden', durum: 'MRB değerlendirmesinde' });
    expect(kararYaz({ ...N, durum: 'DÖF açıldı' }, 'Hurda', '').durum).toBe('DÖF açıldı');
    expect(kararYaz({ ...N, durum: '' }, 'Hurda', '').durum).toBe('MRB değerlendirmesinde');
  });

  it('yeni DÖF uygunsuzluğa bağlı, bir ay terminlidir; sorumlusu uygunsuzluğunki, o yoksa kararı veren', () => {
    const veri = { capa: [], kisi: 'Deneme B' };
    expect(yeniDof(N, veri, 'c', GUN)).toMatchObject({ _id: 'c', ncrRef: 'n', sorumlu: 'Deneme A', acilis: GUN, termin: '2027-01-30', durum: 'Açık', adim: 0 });
    expect(yeniDof({ ...N, sorumlu: '' }, veri, 'c', GUN).sorumlu).toBe('Deneme B');
  });

  it('müşteri onayı isteyen her kararın talebi vardır; talep uygunsuzluğun bilgisini taşır ve taslaktır', () => {
    expect(KARARLAR.filter((k) => k.includes('müşteri onaylı')).map(talepOf)).toEqual(['Olduğu gibi kullan', 'Tamir']);
    expect(yeniTalep(N, { capa: [], vir: [], kisi: 'Deneme B' }, 'v', GUN, 'Tamir (müşteri onaylı)', ' ORN ')).toMatchObject({
      _id: 'v', ncrRef: 'n', parcaNo: 'ORN-P1', lot: 'ORN-L1', etkilenen: 3, talep: 'Tamir', gerekce: 'ORN', durum: 'Taslak', hazirlayan: 'Deneme B', tarih: GUN,
    });
  });

  it('cevap talebin istediği karara çevrilir', () => {
    expect([cevapKarari({ _id: 'v', talep: 'Tamir' }, true), cevapKarari({ _id: 'v', talep: 'Olduğu gibi kullan' }, true), cevapKarari({ _id: 'v', talep: 'Tamir' }, false)])
      .toEqual(['Tamir onaylandı', 'Onaylandı (olduğu gibi kullan)', 'Reddedildi (hurda)']);
  });

  it('adet virgülle de yazılır; sıfır, eksi ve dörtten çok ondalık adet değildir', () => {
    expect(['3', '2,5', '2.125'].map(adetOku)).toEqual([3, 2.5, 2.125]);
    for (const m of ['', '0', '0,0', '-1', '1,2345', 'iki', '1e2']) expect(adetOku(m), m).toBeNull();
  });

  it('S2: yazılı karardan farklı müşteri onayı sorulur; ret, aynı karar, kararsız ve kapalı kayıt sorulmaz', () => {
    const onay = { durum: 'Karar geldi', musteriKarari: 'Tamir onaylandı', musteriOnayTarihi: '2026-12-01' };
    expect(sorulacakOnay(olay({ mrb: 'Hurda' }, [onay]))).toMatchObject({ v: { _id: 'v0' }, mrb: 'Tamir (müşteri onaylı)' });
    expect(sorulacakOnay(olay({ mrb: 'Tamir (müşteri onaylı)' }, [onay]))).toBeNull();
    expect(sorulacakOnay(olay({ mrb: 'Yeniden işle' }, [{ ...onay, musteriKarari: 'Reddedildi (hurda)' }]))).toBeNull();
    expect(sorulacakOnay(olay({ mrb: 'Karar bekliyor' }, [onay]))).toBeNull();
    expect(sorulacakOnay(olay({ mrb: 'Hurda', durum: 'Kapalı' }, [onay]))).toBeNull();
    // Onaydan sonra gelen ret geçerlidir.
    expect(sorulacakOnay(olay({ mrb: 'Hurda' }, [onay, { ...onay, musteriKarari: 'Reddedildi (hurda)', musteriOnayTarihi: '2026-12-05' }]))).toBeNull();
  });

  it('kapatırken süren işler adıyla söylenir; bitenler söylenmez', () => {
    expect(surenIsler(olay({}, [{ no: 'VIR-1', durum: 'Müşteride' }, { no: 'VIR-2', durum: 'Kapalı' }], [{ no: 'DOF-1', durum: 'Açık' }, { no: 'DOF-2', durum: 'Kapalı' }]))).toEqual(['VIR-1 müşteride', 'DOF-1 sürüyor']);
  });
});
