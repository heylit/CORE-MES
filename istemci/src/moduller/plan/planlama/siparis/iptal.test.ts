import { describe, expect, it } from 'vitest';
import { calismaKur } from '../ic/veri/test-veri.tsx';
import { aktifSiparisler } from '../maliyet/kurallar.ts';
import { girdiKur, planOku, plandanBitenler, yerlesmeyenSiparisler } from '../motor/kurallar.ts';
import { planDisi } from '../tipler.ts';
import { plandaki } from './kurallar.ts';

// 1892 b: Üretim Emirleri'nde iptal edilen emir çalışmada `iptal` işaretiyle kalır. Liste onu "İptal" diye gösterir; plan, maliyet,
// gecikme ve yerleşmeyen sayıları onu saymaz. Kayıtlı planda çubuğu kalmış olsa da (plan eskimeden önce) sonucu ona yazılmaz.
const iptalli = () => calismaKur((c) => { const s = c.D.siparisler[1] as Record<string, unknown>; s.iptal = true; });

describe('iptal edilen emir (1892 b)', () => {
  it('planın dışındadır; havuzdaki gibi sayılmaz ama havuzda da değildir', () => {
    expect([planDisi({}), planDisi({ havuz: true }), planDisi({ iptal: true }), planDisi({ havuz: false, iptal: false })]).toEqual([false, true, true, false]);
    const c = iptalli();
    expect(plandaki(c.D).map((s) => s.id)).toEqual(['S1', 'S3']);
    expect(aktifSiparisler(c.D).map((s) => s.id)).toEqual(['S1', 'S3']);
    expect(c.D.siparisler.filter((s) => s.havuz).map((s) => s.id)).toEqual([]);
  });

  it('motorun girdisine girmez, yerleşmeyen sayılmaz', () => {
    const c = iptalli();
    const p = planOku(c);
    if (!p) throw new Error('plan');
    expect(girdiKur(c, plandanBitenler(c, p)).D.siparisler.map((s) => s.id)).not.toContain('S2');
    expect(yerlesmeyenSiparisler(c, { ...p, J: { S1: { C: 90, T: 3 } } }, { siparis: new Set(), adim: new Set() })).toEqual(['S3']);
  });
});
