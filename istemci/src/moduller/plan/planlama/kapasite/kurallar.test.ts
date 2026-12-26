import { describe, expect, it } from 'vitest';
import { kaynakAdlariKur } from '../kaynak-kodu.tsx';
import { takvimKur } from '../maliyet/kurallar.ts';
import { ufukKur } from '../ufuk-olcegi.ts';
import { acilabilirVardiyalar, araliklar, doluKademesi, hucreIsleri, kapasiteAra, kapasiteSatirlari, kaynakOku, planDisiSiparis, sureOku, suzgeceUyar, vardiyaAdi, type Boy, type Kaynak } from './kurallar.ts';
import { calismaKur } from './test-veri.ts';

const emirNo = (j: string): string => `ORN-${j}`;
function satirlar(kaynak: Kaynak, boy: Boy, x: Parameters<typeof calismaKur>[0] = {}, simdi = 8) {
  const c = calismaKur(x); return kapasiteSatirlari({ c, T: takvimKur(c), simdi, kaynak, boy, adlar: kaynakAdlariKur(c.D, emirNo) });
}
const yuzdeler = (l: ReturnType<typeof satirlar>, id: string, n = 7) => l.find((r) => r.id === id)?.h.slice(0, n).map((h) => h.yuzde);

describe('kapasite hesabı', () => {
  it('14 gün bugünden, 8 hafta bu haftanın pazartesisinden başlar', () => {
    const { D } = calismaKur();
    const g = araliklar(D, 58, 'gun'); expect([g.length, g[0]!.a, g[0]!.b, g[0]!.bugun, g[1]!.bugun]).toEqual([14, 48, 72, true, false]);
    const h = araliklar(D, 58, 'hafta'); expect([h.length, h[0]!.a, h[0]!.b, h[1]!.a]).toEqual([8, 0, 168, 168]);
    expect(araliklar(D, 200, 'hafta')[0]!.a).toBe(168);
  });
  it('planın uzanmadığı haftada yüzde yoktur, sıfır yazılmaz', () => {
    try {
      ufukKur({ ufukGun: 28 }); const h = satirlar('tezgah', 'hafta').find((r) => r.id === '1')!.h;
      expect(h.map((x) => [x.yuzde, x.plansiz])).toEqual([[30, false], ...Array.from({ length: 3 }, () => [0, false]), ...Array.from({ length: 4 }, () => [null, true])]);
    } finally { ufukKur(null); }
  });
  it('günün yüzdesi açık saatin dolu kısmıdır; kapalı günde yüzde yoktur, boş açık gün sıfırdır', () => {
    expect(yuzdeler(satirlar('tezgah', 'gun'), '1')).toEqual([100, 50, 0, 0, 0, null, null]);
    expect(yuzdeler(satirlar('tezgah', 'gun'), '2')).toEqual([0, 100, 0, 0, 0, null, null]);
  });
  it('geçmiş saat ne açık ne dolu sayılır', () => {
    const h = satirlar('tezgah', 'gun', {}, 12).find((r) => r.id === '1')!.h[0]!;
    expect([h.acik, h.dolu, h.yuzde]).toEqual([4, 4, 100]);
  });
  it('hafta, günlerin toplamıdır; grup tezgâhlarının ve kişilerinin toplamıdır', () => {
    const t = satirlar('tezgah', 'hafta').find((r) => r.id === '1')!.h[0]!; expect([t.acik, t.dolu, t.yuzde]).toEqual([40, 12, 30]);
    const g = satirlar('grup', 'hafta'); const torna = g.find((r) => r.id === 'torna')!;
    expect(torna.tezgahlar.map((x) => x.id)).toEqual(['1', '2', 'kisi-5']); expect([torna.h[0]!.acik, torna.h[0]!.dolu]).toEqual([120, 22]);
    expect([g.find((r) => r.id === '')?.ad, g.find((r) => r.id === '')?.alt, torna.alt]).toEqual(['Grubu olmayan', '1 tezgâh', '2 tezgâh, 1 kişi']);
  });
  it('kişinin el tezgâhı yalnız Kişi görünümündedir; en dolu satır üsttedir', () => {
    expect(satirlar('tezgah', 'gun').map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(satirlar('kisi', 'gun').map((r) => r.id)).toEqual(['kisi-5']);
  });
  it('ek mesai o günü açar, hücresinde ve süzgecinde görünür', () => {
    const l = satirlar('tezgah', 'gun', { ekMesai: [{ m: '3', gun: 5, vardiya: 'V1' }] }); const r = l.find((x) => x.id === '3')!;
    expect(r.h[5]!.ek.map((x) => x.i)).toEqual([0]); expect(r.h[5]!.yuzde).toBe(0); expect(r.h[4]!.ek).toEqual([]);
    expect(l.filter((x) => suzgeceUyar(x, 'ek')).map((x) => x.id)).toEqual(['3']);
    expect(l.filter((x) => suzgeceUyar(x, 'dolu')).map((x) => x.id)).toEqual(['1', '2']);
    expect(l.filter((x) => suzgeceUyar(x, 'hepsi'))).toHaveLength(3);
  });
  it('açılabilir vardiya: o gün kapalı olan; çalışan, zaten açılmış ve kişinin el tezgâhındaki değil', () => {
    const c = calismaKur({ ekMesai: [{ m: '1', gun: 5, vardiya: 'V1' }] }); const ac = (m: string, g: number, simdi = 8) => acilabilirVardiyalar(c, m, g, simdi).map((v) => v.id);
    expect(ac('1', 0)).toEqual(['V2']); expect(ac('1', 5)).toEqual(['V2']); expect(ac('2', 5)).toEqual(['V1', 'V2']); expect(ac('kisi-5', 5)).toEqual([]);
    // Bitmiş vardiya açılamaz; akşam vardiyası gece yarısı biter.
    expect([ac('2', 5, 136), ac('2', 5, 135.5), ac('2', 5, 144)]).toEqual([['V2'], ['V1', 'V2'], []]);
  });
  it('vardiyanın adı: sayı sırasıyla, ötekiler kendi adıyla', () => {
    expect(['1', 'V1', 'Gece vardiyası'].map(vardiyaAdi)).toEqual([{ yalin: '1. vardiya', i: '1. vardiyayı' }, { yalin: 'V1 vardiyası', i: 'V1 vardiyasını' }, { yalin: 'Gece vardiyası', i: 'Gece vardiyasını' }]);
  });
  it('hücrenin işleri o aralığa değenlerdir; arama tezgâh, ad ve iş emri numarasındadır', () => {
    const l = satirlar('tezgah', 'gun'); const r = l.find((x) => x.id === '1')!;
    expect(hucreIsleri(r, r.h[1]!).map((x) => x.id)).toEqual(['S1.a1']); expect(hucreIsleri(r, r.h[2]!)).toEqual([]);
    expect(kapasiteAra(l, 'orn-s2', emirNo).map((x) => x.id)).toEqual(['2']); expect(kapasiteAra(l, 'freze', emirNo).map((x) => x.id)).toEqual(['3']);
  });
  it('plana alınmamış sipariş sayılır, biten sayılmaz; kademeler; tanınmayan adres ilk seçimdir', () => {
    const c = calismaKur(); expect(planDisiSiparis(c, new Set())).toBe(1); expect(planDisiSiparis(c, new Set(['S3']))).toBe(0);
    expect(planDisiSiparis({ ...c, D: { ...c.D, siparisler: c.D.siparisler.map((s) => ({ ...s, iptal: s.id === 'S3' })) } }, new Set())).toBe(0);
    expect([0, 1, 49, 50, 84, 85, 97, 98, 100].map(doluKademesi)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect([kaynakOku('kisi'), kaynakOku('x'), sureOku('yil'), sureOku(null)]).toEqual(['kisi', 'tezgah', 'yil', 'gun']);
  });
});
