import { describe, expect, it } from 'vitest';
import { DELIVERY } from './constants.ts';
import { sekilElleYazildi, siparisSekliKorunur, teslimSekliSecenekleri, teslimYontemiEtiketi, yonteminSekli } from './teslim-sekli.ts';

it('5416: fason siparişinde alan dönüşü sorar, malzeme siparişinde teslim yöntemidir', () => {
  const kalem = { id: 'k1', materialId: null, name: 'ORN', spec: '', qty: 1, unit: 'adet' };
  const fason = { ...kalem, id: 'k2', fason: { emirNo: 'UE-ORN', opNo: 20, adim: 'ORN kaplama', firmaAdi: null } };
  expect([[kalem], [fason], [kalem, fason]].map((items) => teslimYontemiEtiketi({ items }))).toEqual(['Teslim yöntemi', 'Dönüşte malı kim getirecek?', 'Dönüşte malı kim getirecek?']);
});
describe('teslim şekli seçimi', () => {
  it('değer doluyken bile bütün seçenekler listede durur ve değer seçili gelir', () => {
    const h = teslimSekliSecenekleri(DELIVERY[0]!);
    for (const d of DELIVERY) expect(h).toContain(`>${d.replace(/&/g, '&amp;')}</option>`);
    expect(h.match(/ selected/g)).toHaveLength(1);
    expect(h).toContain('<option value="">Belirtilmedi</option>');
  });
  it('listede olmayan eski değer kaybolmaz ve kaçırılır', () => {
    const h = teslimSekliSecenekleri('ORN "özel" <b>');
    expect(h).toContain('selected>ORN &quot;özel&quot; &lt;b&gt;</option>');
    expect(h).toContain(DELIVERY[1]!);
  });
  it('boş değerde hiçbir seçenek seçili işaretlenmez', () => {
    expect(teslimSekliSecenekleri('')).not.toContain(' selected');
  });
});

describe('teslim yönteminin şekli (4801)', () => {
  it('teklifteki şekil yönteme uyuyorsa kalır, uymuyorsa yöntemin metni yazılır', () => {
    expect(yonteminSekli('biz_alacagiz', 'DAP')).toBe(DELIVERY[1]);
    expect(yonteminSekli('biz_alacagiz', '')).toBe(DELIVERY[1]);
    expect(yonteminSekli('biz_alacagiz', DELIVERY[3]!)).toBe(DELIVERY[3]);
    expect(yonteminSekli('firma_getirir', 'DAP')).toBe('DAP');
    expect(yonteminSekli('firma_getirir', DELIVERY[1]!)).toBe('Fabrikamıza teslim');
    expect(yonteminSekli('firma_getirir', '')).toBe('Fabrikamıza teslim');
  });
  it('yalnız kullanıcının kendi cümlesi elle yazılmış sayılır', () => {
    expect(sekilElleYazildi('ORN rampada teslim', 'DAP')).toBe(true);
    for (const x of [undefined, '', ' ', 'DAP', 'Fabrikamıza teslim', ...DELIVERY]) expect(sekilElleYazildi(x, 'DAP')).toBe(false);
  });
  it('verilmiş siparişte kayıtlı şekil bilinen terim taşımıyorsa elle yazılmıştır, korunur (4811)', () => {
    expect(siparisSekliKorunur('ORN rampada teslim', 'ORN rampada teslim')).toBe(true);
    expect(siparisSekliKorunur('ORN rampada DAP', 'DAP')).toBe(true);
    for (const x of ['', 'DAP', 'FCA ORN liman', 'Fabrikamıza teslim', ...DELIVERY]) expect(siparisSekliKorunur(x, x)).toBe(false);
  });
});

import { terminMetni } from './calc.ts';
describe('karar aşamasında termin', () => {
  it('gün ve siparişin verileceği günden sayılan tarih birlikte yazılır', () => {
    expect(terminMetni({ leadDays: 12 }, '2026-11-25')).toBe('12 gün · 07.12.2026');
    expect(terminMetni({ leadDays: null })).toBeNull();
  });
});
