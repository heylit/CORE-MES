import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { calismaOku } from './durum.ts';
import { silmeEngeli } from './ic/veri/kurallar.ts';
import { Rotalar } from './ic/veri/Rotalar.tsx';
import { etkilenenIsler } from './kayit.ts';
import { PlanMaliyetKartlari } from './maliyet/asil/MaliyetSayfasi.tsx';
import { netKgYaz } from './maliyet/yazmalar.ts';
import { derle, girdiKur, olayAdi, veriDenetimi } from './motor/kurallar.ts';
import { OlayFormu } from './motor/olay/OlayFormu.tsx';
import { KIMLIK_ADLARI } from './kaynak-kodu.tsx';
import { fasonaGiden } from './satis/nedenler.ts';
import { asilUrunu, gercekUrunler, sureAdimi, type PlanlamaCalismasi } from './tipler.ts';
import { talepHizi, ufukVerisi, urunAileleri, yillikAyarOku, yillikDonemler, yillikTalep, yillikVeri, zamanKur } from './ufuk/kurallar.ts';

afterEach(cleanup);

// Uydurma veri: U1'in yürürlükteki rotası 10 ve 20; S2 eski rotalı emirdir, rotasında operasyonlar 20 ve 30'dadır, 10 yürürlükte yoktur.
const adim = (k: string, tezgah: string, ek: Record<string, unknown> = {}) => ({ k, ad: `ADIM ${k}`, tezgahlar: [{ id: tezgah, ayar: 30, cevrim: 6 }], ...ek });
function calisma(siparisler?: Record<string, unknown>[]): PlanlamaCalismasi {
  const s = (id: string, urun: string, adet: number) => ({ id, urun, adet, termin: '2026-10-20', siparisTarihi: '2026-10-01', gelir: 1000, malzeme: [{ kod: 'M1', miktar: 2 }] });
  const c = calismaOku({
    surum: 2, dataVer: 3, simdi: 7,
    D: {
      meta: { baslangic: '2026-10-05' }, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }],
      calismaGunleri: { pzt: ['V1'], sal: ['V1'], car: ['V1'], per: ['V1'], cum: ['V1'] },
      tezgahlar: [{ id: 'T1', grup: 'torna', verim: 1 }, { id: 'T2', grup: 'freze', verim: 1 }],
      urunler: [{ id: 'U1', ad: 'ORNEK', rota: [adim('10', 'T1'), adim('20', 'T2')] },
        { id: 'U1~7', ad: 'ORNEK', asil: 'U1', rota: [adim('10', 'T2', { opNo: 10, aparat: 'AP1' }), adim('20', 'T1', { opNo: 20, asilK: '10' }), adim('30', 'T2', { opNo: 30, asilK: '20', bag: [['99', 'b']] })] }],
      siparisler: siparisler ?? [s('S1', 'U1', 100), s('S2', 'U1~7', 300)],
      malzemeler: [{ kod: 'M1', ad: 'Mil', birim: 'kg', stok: 50, tedarikGun: 5, birimFiyat: 10 }],
    },
  });
  if (c === null) throw new Error('çalışma okunamadı');
  return c;
}

describe('eski rotalı emrin kaydı ekranda ürün sayılmaz (5528)', () => {
  it('ürün listesi, asıl ürün ve adım karşılığı', () => {
    const { D } = calisma();
    expect(gercekUrunler(D).map((u) => u.id)).toEqual(['U1']);
    expect(['U1', 'U1~7', 'YOK'].map(asilUrunu(D))).toEqual(['U1', 'U1', 'YOK']);
    expect(['U1', 'U1~7', 'YOK'].map(sureAdimi(D, 'U1', '20'))).toEqual(['20', '30', null]);
  });

  it('"süre değişti" olayı eski rotalı emirde aynı operasyona uygulanır; olay satırı iki emri de sayar', () => {
    const c = calisma(); c.olaylar = [{ tip: 'sure', urun: 'U1', k: '20', oran: 3 }];
    const g = girdiKur(c);
    expect([g.sapma['S1.20'], g.sapma['S2.30'], g.sapma['S2.20']]).toEqual([3, 3, undefined]);
    expect(olayAdi(c, { tip: 'sure', urun: 'U1', k: '20', oran: 3 })).toContain('(2 sipariş)');
  });

  it('veri denetimi ürünün adıyla yazar', () => {
    const c = calisma();
    expect(veriDenetimi(c, derle(girdiKur(c))).filter((b) => b.t.includes('rotada')).map((b) => b.t)).toEqual(['U1 30: öncül 99 rotada yok.']);
    expect(silmeEngeli(c.D, 'aparat', 'AP1')).toBe('U1 rotasında kullanılıyor.');
  });

  it('ağırlık ürünün emir kayıtlarına da yazılır; değişiklik iki emri de etkiler', () => {
    const o = calisma(); let y = o;
    netKgYaz((_n, _a, f) => { y = { ...o }; f(y); return true; }, o.D, 'U1', 2.5);
    expect(y.D.urunler.map((u) => [u.id, u.netKg])).toEqual([['U1', 2.5], ['U1~7', 2.5]]);
    const plan = { ...o, plan: { ops: { 'S1.10': { job: 'S1', m: 'T1', S: 8, C: 9 }, 'S2.10': { job: 'S2', m: 'T2', S: 8, C: 9 } } } } as unknown as PlanlamaCalismasi;
    expect(etkilenenIsler(plan, plan, [{ yol: ['D', 'urunler'], id: 'U1', once: null } as unknown as Parameters<typeof etkilenenIsler>[2][number]])).toEqual(['S1', 'S2']);
  });

  it('yıllık planda iki emir tek üründe toplanır; talep, kesin sipariş ve malzeme ürünündür', () => {
    const c = calisma(), z = zamanKur(c.D)!;
    expect(Object.keys(talepHizi(c.D, z, 0).hiz ?? { U1: 0 })).toEqual(['U1']);
    const a = urunAileleri(c.D);
    expect(a.urunAile['U1~7']).toBe(a.urunAile['U1']);
    expect(Object.keys(a.urunSaat)).toEqual(['U1']);
    const c1 = calisma(); c1.D.siparisler = c1.D.siparisler.map((s) => ({ ...s, urun: 'U1' }));
    c1.D.urunler = c1.D.urunler.slice(0, 1);
    // Kesin siparişin kaydı eklenir, ürüne göre toplanan her şey tek rotalı çalışmayla aynıdır.
    const ozet = (y: PlanlamaCalismasi) => {
      const A = yillikAyarOku(y.D), v = yillikVeri(y, z, A), P = yillikDonemler(z);
      const { urunAile: _u, ...kalan } = JSON.parse(JSON.stringify(v).replaceAll('U1~7', 'U1')) as Record<string, unknown>;
      return { kalan, talep: yillikTalep(v, P, A, z) };
    };
    expect(ozet(c)).toEqual(ozet(c1));
    // Öngörü üründe hesaplanır: iki emrin 400 adedi ekim talebinden düşer; malzemesi yalnız eski rotalı emirde yazılı ürün malzemesiz sayılmaz.
    const oku = (y: PlanlamaCalismasi) => {
      y.plan = { dataVer: 3, ops: {} } as unknown as PlanlamaCalismasi['plan'];
      delete (y.D.siparisler[0] as { malzeme?: unknown }).malzeme;
      (y.D as Record<string, unknown>)['yillik'] = { tahmin: 'elle', elle: { U1: { '2026-10': 1000, '2026-11': 1000 } } };
      const u = ufukVerisi(y, z, true)!;
      return { ong: u.ong.map((x) => [x.urun, x.ay.k, x.fir, x.net]), yok: [...u.malzemesiz] };
    };
    expect(oku(c)).toEqual(oku(c1));
    expect([oku(c).ong[0], oku(c).yok]).toEqual([['U1', '2026-10', 400, expect.any(Number)], []]);
  });

  it('fasondaki alt parça adımı, kaydın kendi op numarasıyla bulunur', () => {
    const c = calisma([{ id: 'S9-Y1', urun: 'U1~7', adet: 1, dugum: '2' }]);
    const emirler = (no: number) => ({ opStatus: {}, orders: [{ id: 'S9', status: 'uretimde', dugumler: [{ dugum: '2', itemId: 'U1', adimlar: [{ kaynakOpNo: no, durum: 'calisiyor' }] }] }] });
    const rotalar = { U1: { steps: [{ seq: 10, opNo: 20 }, { seq: 20, opNo: 30 }] } };
    expect([...fasonaGiden(c, emirler(20), rotalar)]).toEqual(['S9-Y1.20']);
    const yeni = calisma([{ id: 'S9-Y1', urun: 'U1', adet: 1, dugum: '2' }]);
    expect([...fasonaGiden(yeni, emirler(20), rotalar)]).toEqual(['S9-Y1.10']);
  });

  it('listelerde ürün bir kez görünür', () => {
    const c = calisma();
    render(<Rotalar c={c} />);
    expect(screen.queryByText('U1~7')).toBeNull();
    expect(document.querySelectorAll('.tc-pyi-urun')).toHaveLength(1);
    cleanup();
    render(<OlayFormu c={c} ad={KIMLIK_ADLARI} ekle={() => Promise.resolve(true)} kapat={() => undefined} on="acil" />);
    expect(document.body.innerHTML).not.toContain('U1~7');
    cleanup();
    render(<MemoryRouter><BildirimSaglayici><PlanMaliyetKartlari c={c} b={null} yaz={null} /></BildirimSaglayici></MemoryRouter>);
    expect(document.body.innerHTML).not.toContain('U1~7');
    expect(document.body.innerHTML).toContain('U1');
  });
});
