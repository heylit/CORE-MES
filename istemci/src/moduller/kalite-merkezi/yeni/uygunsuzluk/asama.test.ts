import { describe, expect, it } from 'vitest';
import type { KmHataliKurulu } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import type { Dof, Ncr, Vir } from '../tipler.ts';
import {
  acikAsamalar, acikOlaySayisi, asama, asamaNotu, gonderilmemisTalep, kimde, olayAdedi, olaylariKur, OLAY_SUZGECLERI, olayTermini, olayUyar, sonCevap, type Olay,
} from './asama.ts';

const BUGUN = '2026-12-30';
const satir = (birim: 'kalite-yonetim' | 'satin-alma', imzali: boolean, onay = false) => ({ birim, onay, hal: imzali ? 'uygun' : 'bekliyor', imza: imzali ? { kisi: 'Deneme', zaman: '2026-12-01T00:00:00+03:00', aciklama: null, yerine: false } : null });
const kurul = (ncrKimlik: string, o: object = {}) => ({ id: 1, ncrKimlik, hal: 'bekliyor', redBekliyor: false, satirlar: [satir('satin-alma', false), satir('kalite-yonetim', true, true)], ...o }) as unknown as KmHataliKurulu;

describe('uygunsuzluğun aşaması (5365 KM5, KT2)', () => {
  const ncrler: [string, Partial<Ncr>][] = [
    ['açık, karar boş', { durum: 'Açık' }], ['açık, karar bekliyor', { durum: 'Açık', mrb: 'Karar bekliyor' }], ['açık, hurda', { durum: 'MRB değerlendirmesinde', mrb: 'Hurda' }],
    ['açık, müşteri onaylı', { durum: 'DÖF açıldı', mrb: 'Tamir (müşteri onaylı)' }], ['kapalı, kararsız', { durum: 'Kapalı', mrb: '' }], ['kapalı, hurda', { durum: 'Kapalı', mrb: 'Hurda' }],
    ['kapalı, müşteri onaylı', { durum: 'Kapalı', mrb: 'Tamir (müşteri onaylı)' }],
  ];
  const virler = [null, 'Taslak', '', 'Müşteride', 'Karar geldi', 'Kapalı'], dofler = [null, 'Açık', 'Kapalı'];
  const hepsi = ncrler.flatMap(([ad, n]) => virler.flatMap((vir) => dofler.flatMap((dof) => [false, true].map((kurulda) => {
    const [o] = olaylariKur({
      ncr: [{ _id: 'n', ...n }], capa: dof === null ? [] : [{ _id: 'd', ncrRef: 'n', durum: dof }], vir: vir === null ? [] : [{ _id: 'v', ncrRef: 'n', durum: vir, musteriKarari: 'Tamir onaylandı' }],
    }, kurulda ? [kurul('n')] : []);
    return { ad: `${ad}; VIR ${vir ?? 'yok'}; DÖF ${dof ?? 'yok'}; kurul ${kurulda ? 'eksik' : 'tam'}`, o: o!, acik: n.durum !== 'Kapalı', kararsiz: !n.mrb || n.mrb === 'Karar bekliyor', vir, dof, kurulda };
  }))));

  it('her birleşim en az bir çiptedir, Kapalı yalnız her şey bitince, açık kayıt Açık\'ta bir kez', () => {
    expect(hepsi).toHaveLength(7 * 6 * 3 * 2);
    for (const x of hepsi) {
      const cipler = OLAY_SUZGECLERI.filter((s) => s !== 'geciken' && olayUyar(x.o, s, BUGUN));
      const surer = x.acik || x.dof === 'Açık' || x.vir === 'Müşteride' || x.vir === 'Karar geldi' || x.kurulda;
      expect(cipler.length, x.ad).toBeGreaterThan(0);
      expect(cipler.includes('kapali'), x.ad).toBe(!surer);
      expect(cipler.includes('acik'), x.ad).toBe(surer);
      expect(cipler.filter((s) => s !== 'acik').length, x.ad).toBeGreaterThan(0);
    }
  });

  it('her aşamanın koşulu tek tek', () => {
    for (const x of hepsi) {
      const a = acikAsamalar(x.o), taslak = x.vir === 'Taslak' || x.vir === '';
      expect(a.includes('karar'), x.ad).toBe(x.kurulda || (x.acik && x.kararsiz && !taslak && x.vir !== 'Müşteride'));
      expect(a.includes('musteri'), x.ad).toBe(x.vir === 'Müşteride' || (taslak && x.acik && x.kararsiz));
      expect(a.includes('dof'), x.ad).toBe(x.dof === 'Açık');
      expect(a.includes('kapanis'), x.ad).toBe(!x.kurulda && x.dof !== 'Açık' && x.vir !== 'Müşteride' && ((x.acik && !x.kararsiz) || (!x.acik && x.vir === 'Karar geldi')));
      expect(gonderilmemisTalep(x.o) !== null, x.ad).toBe(taslak && !(x.acik && x.kararsiz));
    }
  });

  it('bağsız ve bağı kopuk DÖF ile talep kendi satırıdır; birden çok DÖF tek satırdadır', () => {
    const l = olaylariKur({
      ncr: [{ _id: 'n', durum: 'Kapalı', arsiv: true }],
      capa: [{ _id: 'd1', ncrRef: 'n', durum: 'Kapalı' }, { _id: 'd2', ncrRef: 'n', durum: 'Açık', termin: '2027-02-01' }, { _id: 'd3', ncrRef: 'n', durum: 'Açık', termin: '2027-01-05' }, { _id: 'd4', durum: 'Açık' }, { _id: 'd5', ncrRef: 'silinmis', durum: 'Kapalı' }],
      vir: [{ _id: 'v1', ncrRef: 'silinmis', durum: 'Taslak' }, { _id: 'v2', ncrRef: '', durum: 'Karar geldi' }, { _id: 'v3', durum: 'Kapalı' }],
    });
    expect(l.map((o) => [o.id, asama(o)])).toEqual([['n', 'dof'], ['d4', 'dof'], ['d5', 'kapali'], ['v1', 'musteri'], ['v2', 'kapanis'], ['v3', 'kapali']]);
    // Arşiv işareti taşıyan uygunsuzluğun açık DÖF'ü onu Açık'ta tutar.
    expect(olayUyar(l[0]!, 'arsiv', BUGUN)).toBe(false);
    expect([olayTermini(l[0]!), asamaNotu(l[0]!, BUGUN)]).toEqual(['2027-01-05', '2 DÖF açık']);
  });

  it('Arşiv: uygunsuzluk ve bağlı belgelerin hepsi arşivlikse; gönderilmemiş taslak bekletmez', () => {
    const eski = '2023-01-01T00:00:00+03:00', yeni = '2026-12-01T00:00:00+03:00';
    const kur = (dof: Partial<Dof>[], vir: Partial<Vir>[]): Olay => olaylariKur({ ncr: [{ _id: 'n', durum: 'Kapalı', mrb: 'Hurda', _degisti: eski }], capa: dof.map((d) => ({ _id: 'd', ncrRef: 'n', ...d })), vir: vir.map((v) => ({ _id: 'v', ncrRef: 'n', ...v })) })[0]!;
    const hal = (o: Olay) => [olayUyar(o, 'kapali', BUGUN), olayUyar(o, 'arsiv', BUGUN)];
    expect(hal(kur([], []))).toEqual([false, true]);
    expect(hal(kur([{ durum: 'Kapalı', _degisti: yeni }], []))).toEqual([true, false]);
    expect(hal(kur([], [{ durum: 'Taslak', _degisti: yeni }]))).toEqual([false, true]);
    expect(hal(kur([], [{ durum: 'Kapalı', _degisti: yeni }]))).toEqual([true, false]);
  });

  it('Kimde ve not: kurulda eksik imza, müşteride müşteri, DÖF\'te sorumlusu, kararı bekleyende Kalite, ötekinde bilinmiyorsa boş', () => {
    const kur = (n: Partial<Ncr>, dof: Partial<Dof> | null, vir: Partial<Vir> | null, k: KmHataliKurulu[] = []) => olaylariKur({
      ncr: [{ _id: 'n', durum: 'Açık', sorumlu: 'Deneme A', ...n }], capa: dof ? [{ _id: 'd', ncrRef: 'n', durum: 'Açık', sorumlu: 'Deneme B', ...dof }] : [], vir: vir ? [{ _id: 'v', ncrRef: 'n', ...vir }] : [] }, k)[0]!;
    const oku = (o: Olay) => [kimde(o), asamaNotu(o, BUGUN)];
    expect(oku(kur({}, null, null))).toEqual(['Deneme A', '']);
    expect(oku(kur({ sorumlu: '' }, null, null))).toEqual(['Kalite', '']);
    expect(oku(kur({ sorumlu: '', mrb: 'Hurda' }, null, null))[0]).toBe('');
    expect(oku(kur({}, { adim: 2 }, { durum: 'Müşteride', gonderim: '2026-12-10' }))).toEqual(['Müşteri', 'Müşteride, 20 gün · DÖF 2/8']);
    expect(oku(kur({}, null, { durum: 'Taslak' }))).toEqual(['Deneme A', 'Gönderilecek']);
    expect(oku(kur({ mrb: 'Hurda' }, { adim: 3 }, null))).toEqual(['Deneme B', 'DÖF 3/8']);
    expect(oku(kur({}, null, null, [kurul('n')]))).toEqual(['Satın alma', 'Kurul 1/2 imza']);
    expect(oku(kur({ mrb: 'Hurda' }, null, { durum: 'Taslak' }))).toEqual(['Deneme A', 'Gönderilmemiş talep']);
    expect(asamaNotu(kur({ durum: 'Kapalı', mrb: 'Yeniden işle' }, null, null), BUGUN, '7')).toBe('7 adet kırmızı kaldı');
    expect(kimde(kur({ durum: 'Kapalı' }, null, null))).toBe('');
    // Kapanmış kurul aşama değildir.
    expect(asama(kur({ mrb: 'Hurda' }, null, null, [kurul('n', { hal: 'onaylandi' })]))).toBe('kapanis');
  });

  it('şeritteki sayı Açık\'takidir: kapanmış uygunsuzluğun süren DÖF\'ü de sayılır; açık kritik varsa kötüdür', () => {
    const l = (ciddiyet: string) => olaylariKur({ ncr: [{ _id: 'a', durum: 'Açık' }, { _id: 'b', durum: 'Kapalı', ciddiyet }, { _id: 'k', durum: 'Kapalı', ciddiyet: 'Kritik' }], capa: [{ _id: 'd', ncrRef: 'b', durum: 'Açık' }], vir: [] });
    expect(acikOlaySayisi(l('Majör'))).toEqual({ n: 2, kotu: false });
    expect(acikOlaySayisi(l('Kritik'))).toEqual({ n: 2, kotu: true });
    expect(acikOlaySayisi([])).toEqual({ n: 0, kotu: false });
  });

  it('miktar yazılmamışsa sıfır uydurulmaz; birden çok cevapta onay tarihi en yeni olan esastır', () => {
    const [bos, sifir] = olaylariKur({ ncr: [{ _id: 'a' }, { _id: 'b', miktar: 0 }], capa: [], vir: [] });
    expect([olayAdedi(bos!), olayAdedi(sifir!)]).toEqual([null, 0]);
    const v = (no: string, durum: string, musteriOnayTarihi: string): Vir => ({ _id: no, no, durum, musteriOnayTarihi, musteriKarari: 'Tamir onaylandı' });
    expect(sonCevap([v('1', 'Karar geldi', '2026-01-02'), v('2', 'Kapalı', '2026-03-02'), v('3', 'Müşteride', '2026-04-02')])?.no).toBe('2');
    expect(sonCevap([v('1', 'Taslak', '2026-01-02')])).toBeNull();
  });
});
