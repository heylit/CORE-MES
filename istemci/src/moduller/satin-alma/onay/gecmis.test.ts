import { describe, expect, it } from 'vitest';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { kararVeren } from '../merkez/onaylayan.ts';
import { SIPARIS_RET_ONEKI, beklemeMetni, gecmisSuz, kararSuresi, onayGecmisi, siparisRetiCoz, type GecmisOrtami } from './gecmis.ts';

// Kişi ve talep adları uydurmadır.
const T0 = Date.parse('2026-12-01T09:00:00');
const SAAT = 3_600_000;
const talep = (ek: Partial<PurchaseRequest>): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', title: 'ORN mil', status: 'approval', items: [], rfqs: [], quotes: [], log: [], createdAt: T0, ...ek,
}) as PurchaseRequest;
const award = (approvals: NonNullable<PurchaseRequest['award']>['approvals']) =>
  ({ mode: 'single', quoteId: 'q1', reason: '', by: 'ORN Alıcı', decidedAt: '2026-12-01', approvals }) as NonNullable<PurchaseRequest['award']>;
const ortam = (ek: Partial<GecmisOrtami> = {}): GecmisOrtami => ({ kararTutari: () => 1200, kararBekliyor: () => false, ad: (k) => `ad-${k}`, ...ek });

describe('4421 SAT-V6: Tüm onaylar satırları yüklenmiş taleplerden türer', () => {
  it('karar onayı ve reti, vekaleten adı ve kararın tutarı', () => {
    const r = talep({ award: award([
      { id: 'o1', at: T0 + SAAT, by: '5', name: 'ORN Müdür', decision: 'rejected', note: 'ORN fiyat yüksek' },
      { id: 'o2', at: T0 + 2 * SAAT, by: '6', name: 'ORN Vekil', decision: 'approved', note: '', vekaleten: 'ORN Müdür' },
    ]) });
    const s = onayGecmisi([r], ortam());
    expect(s.map((x) => [x.tur, x.durum, x.kararVerenAdi, x.vekaletenAdi, x.tutar, x.gonderenAdi, x.not])).toEqual([
      ['karar', 'onaylandi', 'ORN Vekil', 'ORN Müdür', 1200, 'ORN Alıcı', ''],
      ['karar', 'reddedildi', 'ORN Müdür', null, 1200, 'ORN Alıcı', 'ORN fiyat yüksek'],
    ]);
  });

  it('sipariş onayı "Sipariş onayı" notundan ayrılır, tutarı yoktur; sipariş reti hareketten okunur (öneren, vekaleten, not)', () => {
    const r = talep({
      status: 'ordered',
      award: award([{ id: 'o3', at: T0 + 3 * SAAT, by: '5', name: 'ORN Müdür', decision: 'approved', note: 'Sipariş onayı: ORN tamam' }]),
      log: [
        { id: 'h1', at: T0 + SAAT, by: '6', t: `${SIPARIS_RET_ONEKI} (öneren ORN Alıcı) (vekaleten ORN Müdür adına): ORN termin` },
        { id: 'h2', at: T0, by: '6', t: 'Talep kaydedildi' },
      ],
    });
    const s = onayGecmisi([r], ortam());
    expect(s.map((x) => [x.anahtar, x.tur, x.durum, x.kararVerenAdi, x.vekaletenAdi, x.gonderenAdi, x.tutar, x.not])).toEqual([
      ['o:o3', 'siparis', 'onaylandi', 'ORN Müdür', null, null, null, 'ORN tamam'],
      ['h:h1', 'siparis', 'reddedildi', 'ad-6', 'ORN Müdür', 'ORN Alıcı', null, 'ORN termin'],
    ]);
  });

  it('1. onay ayrı satırdır; 2. onayın göndereni talebi gönderendir, süresi 1. onaydan başlar; 1. onay reti ve beklenen onay ayrılır', () => {
    const d = (id: number, tur: string, kisiId: number, ek: object = {}) =>
      ({ id, tur, kisiId, kisiAdi: `ORN ${String(kisiId)}`, vekaletenAdi: null, notlar: '', zaman: new Date(T0 + id * SAAT).toISOString(), ...ek });
    const oku = (l: object[], status = 'reqApproval') => onayGecmisi([talep({ status, talepOnaylari: l as unknown as PurchaseRequest['talepOnaylari'] } as Partial<PurchaseRequest>)], ortam())
      .map((x) => [x.anahtar, x.sira, x.durum, x.gonderenAdi, x.gonderim === null ? null : (x.gonderim - T0) / SAAT, x.kararVerenAdi, x.kendi ?? false]);
    const gonder = d(1, 'gonder', 5, { asama: 'planlama_bekliyor' });
    const planlama = d(4, 'gonder', 6, { asama: 'planlama' });
    expect(oku([gonder])).toEqual([['tb:t1', 'planlama', 'bekliyor', 'ORN 5', 1, null, false]]);
    expect(oku([gonder, planlama])).toEqual([['tb:t1', 'onay', 'bekliyor', 'ORN 5', 4, null, false], ['t:4', 'planlama', 'onaylandi', 'ORN 5', 1, 'ORN 6', false]]);
    expect(oku([gonder, planlama, d(9, 'onay', 7)], 'draft')).toEqual([['t:9', 'onay', 'onaylandi', 'ORN 5', 4, 'ORN 7', false], ['t:4', 'planlama', 'onaylandi', 'ORN 5', 1, 'ORN 6', false]]);
    expect(oku([gonder, d(2, 'ret', 6, { asama: 'planlama' })])).toEqual([['t:2', 'planlama', 'reddedildi', 'ORN 5', 1, 'ORN 6', false]]);
    expect(oku([d(1, 'gonder', 6, { asama: 'planlama_bekliyor' }), planlama]).at(-1)).toEqual(['t:4', 'planlama', 'onaylandi', 'ORN 6', 1, 'ORN 6', true]);
  });

  it('5124: onayı kaldırma ret sayılmaz, onaysız düzenleme satır üretmez', () => {
    const d = (id: number, tur: string, ek: object = {}) => ({ id, tur, kisiId: 5, kisiAdi: 'ORN Alıcı', vekaletenAdi: null, notlar: 'ORN', zaman: new Date(T0 + id * SAAT).toISOString(), ...ek });
    const r = talep({ status: 'reqApproval', talepOnaylari: [d(1, 'gonder'), d(2, 'onay'), d(3, 'ret', { onayKaldirma: 'kaldirma' }), d(4, 'ret', { onayKaldirma: 'duzenleme' })] as unknown as PurchaseRequest['talepOnaylari'] });
    const s = onayGecmisi([r], ortam());
    expect(s.map((x) => [x.anahtar, x.durum])).toEqual([['t:3', 'kaldirildi'], ['t:2', 'onaylandi']]);
    expect(gecmisSuz(s, { durum: 'kaldirildi', tur: 'hepsi', bas: '', son: '', yalnizVekaleten: false }).map((x) => x.anahtar)).toEqual(['t:3']);
  });

  it.each([['ilk onay', 0], ['yeniden onay', 2]])('5124: %s beklerken yazılan düzenleme bekleyen satırı düşürmez', (_ad, once) => {
    const d = (id: number, tur: string, ek: object = {}) => ({ id, tur, kisiId: 5, kisiAdi: 'ORN Alıcı', vekaletenAdi: null, notlar: 'ORN', zaman: new Date(T0 + id * SAAT).toISOString(), ...ek });
    const eski = [d(1, 'onay'), d(2, 'ret', { onayKaldirma: 'kaldirma' })].slice(0, once);
    const r = talep({ status: 'reqApproval', talepOnaylari: [...eski, d(3, 'gonder'), d(4, 'ret', { onayKaldirma: 'duzenleme' })] as unknown as PurchaseRequest['talepOnaylari'] });
    expect(onayGecmisi([r], ortam()).filter((x) => x.durum === 'bekliyor').map((x) => x.gonderim)).toEqual([T0 + 3 * SAAT]);
  });

  it('sipariş reti metni çözülür; önekli olmayan hareket satır üretmez', () => {
    expect(siparisRetiCoz(`${SIPARIS_RET_ONEKI} (öneren ORN Alıcı)`)).toEqual({ oneren: 'ORN Alıcı', vekaleten: null, not: '' });
    expect(siparisRetiCoz(`${SIPARIS_RET_ONEKI} (öneren ORN Alıcı): ORN not: iki nokta`)).toEqual({ oneren: 'ORN Alıcı', vekaleten: null, not: 'ORN not: iki nokta' });
    expect(siparisRetiCoz('Talep kaydedildi')).toBeNull();
  });

  it('sipariş değişikliği: onaylanan ve reddedilen gelir, onaysız ve geri alınan gelmez', () => {
    const d = (id: string, sonuc: string) => ({ id, degisiklikNo: 1, sonuc, ozet: [], onceTutar: '100', sonraTutar: '150.5', gerekce: '', teyitKisi: '',
      teyitTarihi: null, yapanKisiId: 6, yapanAdi: 'ORN Alıcı', onaylayanKisiId: 5, onaylayanAdi: 'ORN Vekil', vekaletenAdi: 'ORN Müdür', kararNotu: 'ORN', dortGozsuz: false,
      zaman: '2026-12-02T10:00:00.000Z' });
    const r = talep({ status: 'ordered', siparisGecmisi: { q1: { no: 1, kdvOrani: null, degisiklikler: [d('d1', 'onaylandi'), d('d2', 'reddedildi'), d('d3', 'onaysiz'), d('d4', 'geri-alindi')] } } as unknown as PurchaseRequest['siparisGecmisi'] });
    const s = onayGecmisi([r], ortam());
    expect(s.map((x) => [x.anahtar, x.tur, x.durum, x.tutar, x.gonderenAdi, x.vekaletenAdi])).toEqual([
      ['d:d1', 'degisiklik', 'onaylandi', 150.5, 'ORN Alıcı', 'ORN Müdür'], ['d:d2', 'degisiklik', 'reddedildi', 150.5, 'ORN Alıcı', 'ORN Müdür'],
    ]);
  });

  it('bekleyenler: onaydaki karar ve onaya düşen öneri (sipariş ver ya da değiştir) önce gelir, en eski üstte', () => {
    const karar = talep({ id: 'k', award: award([]) });
    const oneri = (id: string, tur: 'siparis-ver' | 'siparis-degistir', zaman: number) => talep({ id, status: 'approval', award: award([]),
      siparisOnerisi: { tur, onayliTutar: 100, yeniTutar: 110, yeniFirmalar: [], gerekce: 'ORN gerekçe', onerenId: '6', onerenAdi: 'ORN Alıcı', zaman, paylar: [], basliklar: [] } });
    const s = onayGecmisi([oneri('s2', 'siparis-degistir', T0 + 5 * SAAT), karar, oneri('s1', 'siparis-ver', T0 + SAAT)], ortam({ kararBekliyor: (r) => r.id === 'k' }));
    expect(s.map((x) => [x.anahtar, x.tur, x.durum, x.tutar])).toEqual([
      ['k:k', 'karar', 'bekliyor', 1200], ['s:s1', 'siparis', 'bekliyor', 110], ['s:s2', 'degisiklik', 'bekliyor', 110],
    ]);
  });

  it('tutar hesaplanamazsa null; kararsız talep satır üretmez', () => {
    expect(onayGecmisi([talep({ award: null })], ortam({ kararBekliyor: () => true }))).toEqual([]);
    const r = talep({ award: award([{ id: 'o1', at: T0, by: '5', name: '', decision: 'approved', note: '' }]) });
    expect(onayGecmisi([r], ortam({ kararTutari: () => null })).map((x) => [x.tutar, x.kararVerenAdi])).toEqual([[null, 'ad-5']]);
  });
});

describe('süzgeç: durum, tür, tarih aralığı (karar günü), yalnız vekaleten; bekleyen aralıktan bağımsız kalır', () => {
  const r = talep({ award: award([
    { id: 'o1', at: Date.parse('2026-11-01T10:00:00'), by: '5', name: 'A', decision: 'approved', note: '' },
    { id: 'o2', at: Date.parse('2026-12-05T10:00:00'), by: '6', name: 'B', decision: 'rejected', note: 'x', vekaleten: 'A' },
  ]) });
  const s = onayGecmisi([r], ortam({ kararBekliyor: () => true }));
  const suz = (ek: Partial<Parameters<typeof gecmisSuz>[1]>) => gecmisSuz(s, { durum: 'hepsi', tur: 'hepsi', bas: '', son: '', yalnizVekaleten: false, ...ek }).map((x) => x.anahtar);
  it('aralık ve uçlar', () => {
    expect(suz({})).toEqual(['k:t1', 'o:o2', 'o:o1']);
    expect(suz({ bas: '2026-12-01', son: '2026-12-05' })).toEqual(['k:t1', 'o:o2']);
    expect(suz({ bas: '2026-11-02', son: '2026-12-04' })).toEqual(['k:t1']);
  });
  it('durum, tür ve vekaleten', () => {
    expect(suz({ durum: 'onaylandi' })).toEqual(['o:o1']);
    expect(suz({ tur: 'siparis' })).toEqual([]);
    expect(suz({ yalnizVekaleten: true })).toEqual(['o:o2']);
  });
});

describe('4421: vekaleten karar her yerde verenin adını taşır', () => {
  it('kararVeren', () => {
    expect(kararVeren({ name: 'ORN Vekil', vekaleten: 'ORN Müdür' })).toBe('ORN Vekil (vekaleten ORN Müdür adına)');
    expect(kararVeren({ name: '', vekaleten: null }, 'ORN Yedek')).toBe('ORN Yedek');
  });
});

describe('4420: Tüm onaylarda talep onayı', () => {
  const k = (id: number, tur: 'gonder' | 'onay' | 'ret', saat: number, kisiAdi: string, notlar = '', vekaletenAdi: string | null = null) =>
    ({ id, tur, zaman: new Date(T0 + saat * SAAT).toISOString(), kisiId: id, kisiAdi, notlar, vekaletenAdi });
  it('her onay ve ret satırdır, göndereni ondan önceki gönderimdir; son kaydı gönder olan talep bekleyendir; tutar yok', () => {
    const r = talep({ status: 'reqApproval', talepOnaylari: [
      k(1, 'gonder', 0, 'ORN Açan'), k(2, 'ret', 1, 'ORN Vekil', 'birim yok', 'ORN Müdür'), k(3, 'gonder', 2, 'ORN Talep Eden'),
    ] });
    const s = onayGecmisi([r], ortam());
    expect(s.map((x) => [x.anahtar, x.tur, x.durum, x.kararVerenAdi, x.vekaletenAdi, x.gonderenAdi, x.tutar, x.not])).toEqual([
      ['tb:t1', 'talep', 'bekliyor', null, null, 'ORN Talep Eden', null, ''],
      ['t:2', 'talep', 'reddedildi', 'ORN Vekil', 'ORN Müdür', 'ORN Açan', null, 'birim yok'],
    ]);
    const onayli = onayGecmisi([talep({ status: 'draft', talepOnaylari: [k(1, 'gonder', 0, 'ORN Açan'), k(2, 'onay', 1, 'ORN Müdür')] })], ortam());
    expect(onayli.map((x) => [x.tur, x.durum, x.gonderim])).toEqual([['talep', 'onaylandi', T0]]);
    expect(gecmisSuz(s, { durum: 'hepsi', tur: 'talep', bas: '', son: '', yalnizVekaleten: true }).map((x) => x.anahtar)).toEqual(['t:2']);
  });
});

describe('4661 D2: kendi kararını onaylama geçmişte işaretlenir', () => {
  it('kararı verenin onayı "kendi", başkasınınki ve ret değil', () => {
    const r = talep({ award: { ...award([
      { id: 'o1', at: T0 + SAAT, by: '5', name: 'ORN Alıcı', decision: 'rejected', note: 'ORN geri' },
      { id: 'o2', at: T0 + 2 * SAAT, by: '5', name: 'ORN Alıcı', decision: 'approved', note: '' },
      { id: 'o3', at: T0 + 3 * SAAT, by: '6', name: 'ORN Müdür', decision: 'approved', note: '' },
    ]), kararVerenId: '5' } });
    expect(onayGecmisi([r], ortam()).map((x) => [x.kararVerenAdi, x.durum, x.kendi ?? false])).toEqual([
      ['ORN Müdür', 'onaylandi', false], ['ORN Alıcı', 'onaylandi', true], ['ORN Alıcı', 'reddedildi', false],
    ]);
  });
});

describe('5590 B3: bekleme süresi takvim günüdür', () => {
  const an = (t: string) => Date.parse(t);
  it('yalnız günü bilinen gönderim aynı günün akşamında da "Bugün" yazar; gece yarısından sonra 1 gündür', () => {
    const [bekleyen] = onayGecmisi([talep({ award: award([]) })], ortam({ kararBekliyor: () => true }));
    expect(bekleyen!.gonderim).toBe(an('2026-12-01T00:00:00'));
    expect(beklemeMetni(bekleyen!.gonderim!, an('2026-12-01T20:40:00'))).toBe('Bugün gönderildi, bekliyor');
    expect(beklemeMetni(bekleyen!.gonderim!, an('2026-12-02T00:10:00'))).toBe('1 gündür bekliyor');
    expect(beklemeMetni(an('2026-12-01T23:50:00'), an('2026-12-03T08:00:00'))).toBe('2 gündür bekliyor');
  });
  it('verilen kararın süresi de aynı hesaptır', () => {
    expect(kararSuresi(an('2026-12-01T00:00:00'), an('2026-12-01T18:00:00'))).toBe('aynı gün');
    expect(kararSuresi(an('2026-12-01T17:00:00'), an('2026-12-02T08:00:00'))).toBe('1 gün');
  });
});
