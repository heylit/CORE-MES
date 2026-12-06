import { describe, expect, it } from 'vitest';
import { ayirmaNedeni, birlestirmeNedeni, talepBirlesmeNedeni, talepBirlesmeRedi } from './birlestirme.ts';
import type { PurchaseRequest } from './tipler.ts';

function talep(no: string, ek: Partial<PurchaseRequest> = {}, kalem = 1): PurchaseRequest {
  return {
    id: `id-${no}`, no, title: `ORN ${no}`, department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'draft',
    items: Array.from({ length: kalem }, (_, i) => ({ id: `${no}-k${String(i)}`, materialId: null, name: 'ORN kalem', spec: '', qty: 1, unit: 'adet' })),
    rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
  };
}

describe('2414 a: talep birleştirme koşulları (ekran aynası)', () => {
  it('iki taslak ya da teklif isteniyor talep birleşir', () => {
    expect(birlestirmeNedeni([talep('A'), talep('B', { status: 'rfq' })])).toBeNull();
  });
  it('ikiden az seçimde ve yirmiden çok seçimde neden verir', () => {
    expect(birlestirmeNedeni([talep('A')])).toBe('En az iki talep seçin.');
    expect(birlestirmeNedeni(Array.from({ length: 21 }, (_, i) => talep(`T${String(i)}`)))).toBe('En çok 20 talep birleştirilir.');
  });
  it('durumu uygun olmayan talep seçimi bozar ve talebin numarası nedende geçer', () => {
    expect(birlestirmeNedeni([talep('A'), talep('B', { status: 'eval' })])).toContain('B');
    expect(talepBirlesmeNedeni(talep('B', { status: 'ordered' }))).toContain('durumunda değil');
  });
  it('teklifi, teklif isteği ya da kararı olan talep birleşmez', () => {
    expect(talepBirlesmeNedeni(talep('A', { rfqs: [{ supplierId: '1', sentAt: '', dueDate: '' }] }))).toContain('teklifi ya da kararı var');
    expect(talepBirlesmeNedeni(talep('A', { quotes: [{ id: 'q' } as never] }))).toContain('teklifi ya da kararı var');
  });
  it('başka talebe birleşmiş ya da kendisi birleşik olan talep birleşmez; kalemsiz talep birleşmez', () => {
    expect(talepBirlesmeNedeni(talep('A', { birlesme: { id: 'x', no: 'ORN-9', status: 'draft' } }))).toContain('ORN-9');
    expect(talepBirlesmeNedeni(talep('A', { kaynaklar: [{ id: 'x', no: 'ORN-9', kalemIdleri: [] }] }))).toContain('birleşik talep');
    expect(talepBirlesmeNedeni(talep('A', {}, 0))).toContain('kalemi yok');
  });
  it('farklı projeler ve 200 kalem aşımı reddedilir; aynı proje ve projesizler birleşir', () => {
    expect(birlestirmeNedeni([talep('A', { projeId: 1 }), talep('B', { projeId: 2 })])).toContain('farklı projelere');
    expect(birlestirmeNedeni([talep('A', { projeId: 1 }), talep('B', { projeId: null })])).toContain('farklı projelere');
    expect(birlestirmeNedeni([talep('A', { projeId: 1 }), talep('B', { projeId: 1 })])).toBeNull();
    expect(birlestirmeNedeni([talep('A', {}, 100), talep('B', {}, 101)])).toContain('200 kalem');
    expect(birlestirmeNedeni([talep('A', {}, 100), talep('B', {}, 100)])).toBeNull();
  });
  it('ayırma yalnız kaynağı olan ve teklifsiz birleşik talepte açılır', () => {
    const kaynak = [{ id: 'x', no: 'ORN-1', kalemIdleri: ['k'] }];
    expect(ayirmaNedeni(talep('A'))).toBe('Bu talep birleşik talep değil.');
    expect(ayirmaNedeni(talep('A', { kaynaklar: kaynak }))).toBeNull();
    expect(ayirmaNedeni(talep('A', { kaynaklar: kaynak, quotes: [{ id: 'q' } as never] }))).toContain('ayrılamaz');
  });
  it('birleşmeyen talepte sütun için kısa neden, bildirim için uzun neden verilir', () => {
    expect(talepBirlesmeRedi(talep('A'))).toBeNull();
    expect(talepBirlesmeRedi(talep('A', { status: 'ordered' }))?.kisa).toBe('Durumu uygun değil');
    expect(talepBirlesmeRedi(talep('A', { quotes: [{ id: 'q' } as never] }))).toEqual({ kisa: 'Teklifi var', uzun: talepBirlesmeNedeni(talep('A', { quotes: [{ id: 'q' } as never] })) });
  });
});
