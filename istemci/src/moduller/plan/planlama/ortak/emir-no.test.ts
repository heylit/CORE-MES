import { describe, expect, it } from 'vitest';
import { kayitliPlan, siparisIsisi } from '../siparis/kurallar.ts';
import { calismaKur } from '../siparis/test-veri.ts';
import { emirKisaltici, emirNoOkuyucu, emirNoParcalari, isAdi } from './emir-no.ts';

describe('emir no gösterimi (2693 a)', () => {
  const no = emirNoOkuyucu({ orders: [{ id: 'S1', no: 'MM-ORN-00001-26-11-001' }] });

  it('adım kimliğinin sipariş kısmı emir no olur; adım soneki ve bilinmeyen kimlik korunur', () => {
    expect(isAdi(no, 'S1.a2', 'S1')).toBe('MM-ORN-00001-26-11-001.a2');
    expect(isAdi(no, 'S2.a1', 'S2')).toBe('S2.a1');
    expect(isAdi(no, 'baska', 'S1')).toBe('baska');
  });

  it('sipariş ısısı satır adını ve üst metni emir noyla yazar, satır anahtarı kimlik kalır', () => {
    const c = calismaKur(); const V = siparisIsisi(c, kayitliPlan(c)!, no);
    const r = V.satirlar.find((x) => x.k === 'S1')!;
    expect(r.ad).toBe('MM-ORN-00001-26-11-001');
    expect(V.ust.metin).toContain('MM-ORN-00001-26-11-001');
    expect(V.satirlar.find((x) => x.k === 'S2')!.ad).toBe('S2');
  });
  it('2693-1 a: Reçete ve Rota kaydında olmayan emir canlı planlama kaynağından numarasını alır; ikisinde de varsa canlı geçer', () => {
    const okuyucu = emirNoOkuyucu({ orders: [{ id: 'S1', no: 'ESKI-1' }] }, { orders: [{ id: 'S1', no: 'YENI-1' }, { id: 5, no: 'ORN-0005' }] });
    expect(okuyucu('5')).toBe('ORN-0005');
    expect(okuyucu('5/2')).toBe('ORN-0005/2');
    expect(okuyucu('S1')).toBe('YENI-1');
    expect(emirNoOkuyucu(null, null)('11')).toBe('11');
  });
});

describe('emir no baş ve kuyruk (3618)', () => {
  it('baş + kuyruk numaranın kendisidir; kuyruk son dört parçadır; kısa numara tek parçadır', () => {
    expect(emirNoParcalari('ORN-2026-003-MM-ORN-00001-26-11-030')).toEqual(['ORN-2026-003-MM-ORN-', '00001-26-11-030']);
    expect(emirNoParcalari('MM-ORN-00001-26-11-030')).toEqual(['MM-ORN-', '00001-26-11-030']);
    expect(emirNoParcalari('ORN-7')).toEqual(['ORN-7', '']);
    expect(emirNoParcalari('S1')).toEqual(['S1', '']);
  });
});

describe('emirKisaltici (4233 D1)', () => {
  it('çakışma yoksa sondan iki parça', () => {
    const k = emirKisaltici(['MM-ORN-00002-26-12-038', 'MM-ORN-00002-26-12-039']);
    expect(k('MM-ORN-00002-26-12-038')).toBe('…12-038');
    expect(k('MM-ORN-00002-26-12-039')).toBe('…12-039');
  });
  it('iki numara aynı kısaltmaya düşerse ayrılana kadar uzar; çakışmayan iki parçada kalır', () => {
    const k = emirKisaltici(['MM-ORN-00002-26-12-001', 'MM-ORN-00009-26-12-001', 'MM-ORN-00002-26-12-002']);
    expect(k('MM-ORN-00002-26-12-001')).toBe('…00002-26-12-001');
    expect(k('MM-ORN-00009-26-12-001')).toBe('…00009-26-12-001');
    expect(k('MM-ORN-00002-26-12-002')).toBe('…12-002');
  });
  it('listede olmayan ya da kısa numara eski kurala döner', () => {
    const k = emirKisaltici(['ORN-7']);
    expect(k('ORN-7')).toBe('ORN-7');
    expect(k('MM-ORN-00004-26-11-033')).toBe('…11-033');
  });
  it('baştan farklı numara tam yazılır', () => {
    const k = emirKisaltici(['A-26-12-001', 'B-26-12-001']);
    expect(k('A-26-12-001')).toBe('A-26-12-001');
    expect(k('B-26-12-001')).toBe('B-26-12-001');
  });
});
