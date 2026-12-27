import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { zamanMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { AktifIs, type AktifIsBilgisi } from './AktifIs.tsx';
import type { Is } from './tipler.ts';

// 4240 D2: Aktif iş formu. Malzeme durumu sahte (uç okunmaz); adlar uydurmadır (ORN-). Saat sabit verilir, gerçek saat okunmaz.
const malzeme = vi.hoisted(() => ({ v: null as null | { girdi: number; eksik: number; istendi: number; gelen: number } }));
vi.mock('../../baglanti.ts', async (asil) => ({
  ...(await asil<Record<string, unknown>>()),
  useIsMalzemeDurumu: () => ({ durum: malzeme.v, istasyonId: malzeme.v ? 1 : null }),
  durumMetni: () => ({ metin: '9 adetlik · eksik', ton: 'uyari' }),
}));

afterEach(() => { cleanup(); malzeme.v = null; });

const SIMDI = Date.parse('2026-12-07T08:00:00Z');
const is = (ek: Partial<Is> = {}, tmi: Record<string, unknown> = {}): Is => ({
  no: 'UE-ORN-50', part: 'ORN gövde', op: 'Op 50 · Freze', state: 'running', due: '2026-12-09', target: 120, good: 48, scrap: 3, cycle: 30, pins: [],
  pkg: {
    id: 'pk-50', no: 'UE-ORN-50', part: 'ORN gövde', partNo: 'ORN-PRC-1', rev: 'B', proje: 'ORN-PRJ-07', op: 'Op 50', setup: 25, note: 'ORN bağlama notu',
    tmi: { emirId: 9904, isEmriId: 99450, opNo: 50, plan: { canli: true, sira: 2, eslesiyor: true, kaynak: { tur: 'makine', id: 1, ad: 'ORN-CNC-01' } }, ...tmi },
  },
  ...ek,
} as unknown as Is);
function ciz(ek: Partial<AktifIsBilgisi> = {}) {
  const bilgi: AktifIsBilgisi = {
    is: is({ hazirlik: { x: 3, y: 5 } }), durum: <span>Çalışıyor</span>, adim: { sira: 5, toplam: 9 }, yer: { istasyon: 'ORN-TORNA-1', makine: 'ORN-CNC-01', makineAd: 'ORN Freze' },
    operator: 'ORN Operatör', hatali: 2, kalan: 70, toplam: 100, sonCevrim: 32_000, ilk: { acik: false, sayilan: 0 }, since: SIMDI - 30 * 60_000, simdi: SIMDI, ...ek,
  };
  render(<AktifIs bilgi={bilgi} />);
}
const deger = (ad: string): string | null => screen.queryByText(ad, { selector: 'dt' })?.nextElementSibling?.textContent ?? null;

describe('Aktif iş formu (4240 D2)', () => {
  it('ekrandaki işin bilinen alanları bölümlerinde; tahmin kalan × plan çevrimi', () => {
    ciz();
    expect(within(screen.getByRole('region', { name: 'Kimlik' })).getByText('UE-ORN-50')).toBeTruthy();
    expect(deger('İş emri')).toBe('Op 50 · Adım 5/9');
    expect(deger('Malzeme kodu')).toBe('ORN-PRC-1');
    expect(deger('Adım türü')).toBe('Rota adımı');
    expect(deger('Öncelik')).toBe('Normal');
    expect(deger('Hatalı')).toBe('2');
    expect(deger('Kalan')).toBe('70');
    expect(deger('Çevrim (plan)')).toBe('30 sn');
    expect(deger('Son çevrim')).toBe('32 sn');
    expect(deger('Ayar süresi')).toBe('25 dk');
    expect(deger('Bu duruma geçti')).toBe(zamanMetni(new Date(SIMDI - 30 * 60_000).toISOString()));
    expect(deger('Plana göre bitiş')).toBe(zamanMetni(new Date(SIMDI + 70 * 30_000).toISOString()));
    expect(deger('Termin')).toBe('09.12.2026');
    expect(deger('Makine')).toBe('ORN-CNC-01 · ORN Freze');
    expect(deger('Plan sırası')).toBe('2. sıra · ORN-CNC-01');
    expect(deger('Hazırlık')).toBe('3/5');
    expect(deger('İlk parça')).toBe('Açık değil');
    expect(deger('Açık not')).toBe('Yok');
    expect(screen.getByText('ORN bağlama notu')).toBeTruthy();
    expect((screen.getByLabelText('UE-ORN-50 ilerlemesi') as HTMLProgressElement).value).toBe(48);
  });

  it('bilinmeyen değer tire olur, sıfır uydurulmaz; tahmin yalnız çalışan işte; malzemesiz rotada malzeme satırı yok', () => {
    ciz({ is: is({ state: 'paused' }, { plan: undefined }), hatali: null, sonCevrim: 0, since: null, adim: null });
    expect(deger('Hatalı')).toBe('—');
    expect(deger('Son çevrim')).toBe('—');
    expect(deger('Bu duruma geçti')).toBe('—');
    expect(deger('Plana göre bitiş')).toBe('—');
    expect(deger('Plan sırası')).toBe('—');
    expect(deger('İş emri')).toBe('Op 50');
    expect(deger('Malzeme')).toBeNull();
  });

  it('malzeme girdisi varsa bugünkü malzeme metni; TMI dışı işte Hatalı yerine Hurda', () => {
    malzeme.v = { girdi: 1, eksik: 9, istendi: 0, gelen: 0 };
    ciz({ hatali: undefined });
    expect(deger('Malzeme')).toBe('9 adetlik · eksik');
    expect(deger('Hatalı')).toBeNull();
    expect(deger('Hurda')).toBe('3');
  });

  it('rework adımı ve acil iş etiketlenir; makinesiz işte "Seçilmedi"; ilk parça kararı bekliyorsa yazar', () => {
    ciz({ is: is({ urgent: true }, { tur: 'rework', ekAciklama: 'ORN yüzey' }), yer: { istasyon: 'ORN-TORNA-1', makine: null, makineAd: null }, ilk: { acik: true, sayilan: 1, kararBekleyen: 3 } });
    expect(deger('Adım türü')).toBe('Rework · ORN yüzey');
    expect(deger('Öncelik')).toBe('Acil');
    expect(deger('Makine')).toBe('Seçilmedi');
    expect(deger('İlk parça')).toBe('Karar bekliyor · 3 adet');
  });

  it('kalite kararına ayrılan parça yalnız varken yazar', () => {
    ciz({ ayrilan: 8, kalan: 10, toplam: 40 });
    expect(deger('Ayrılan parça')).toBe('8 adet · kalite ölçecek');
    expect([deger('Kalan'), deger('Toplam')]).toEqual(['10', '40 adet']);
    cleanup();
    ciz({ ayrilan: 0 });
    expect(deger('Ayrılan parça')).toBeNull();
  });

  it('ekranda iş yokken form yerine boş durum', () => {
    ciz({ is: { no: 'Atanmış iş yok', part: '', op: '', empty: true, state: 'queued', target: 0, good: 0, scrap: 0, cycle: 0, due: '' } as unknown as Is });
    expect(screen.getByText('Ekranda iş yok')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Kimlik' })).toBeNull();
  });

  it('açık not yalnız açık pinleri sayar; ilk parçası TMI kararında olan iş bunu söyler', () => {
    const pins = [{ id: 'p1', by: 'ORN', at: 1, status: 'open' }, { id: 'p2', by: 'ORN', at: 2, status: 'open' }, { id: 'p3', by: 'ORN', at: 3, status: 'done' }];
    ciz({ is: is({ pins } as Partial<Is>), ilk: { acik: false, sayilan: 0, tmi: true } });
    expect(deger('Açık not')).toBe('2 not');
    expect(deger('İlk parça')).toBe('TMI kararı bekleniyor');
  });

  it('çevrim 120 saniyeden azsa saniye, 120 ve üstünde dakika yazılır', () => {
    ciz({ is: is({ cycle: 119 }), sonCevrim: 120_000 });
    expect(deger('Çevrim (plan)')).toBe('119 sn');
    expect(deger('Son çevrim')).toBe('2 dk');
  });
});
