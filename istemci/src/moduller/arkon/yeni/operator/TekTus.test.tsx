import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { TekTus } from './TekTus.tsx';
import { fazlaMetni, hedefDoluMu, simdiTekrariMi, tekTusDuzeni } from './kurallar.ts';
import type { SayimTusu } from './Parcalar.tsx';

// 4294 (M14): telefonda tek tuş. Üst sıra geniş tuş (4649 a: yuvarlak Duraklat yok), alt sıra ikincil; çalışmayan düğme çizilmez;
// Bitir basılı tutulur (4160); 4870: hedef dolmadan Bitir çubukta değil, "Diğer" grubundadır.
afterEach(() => { cleanup(); vi.useRealTimers(); });

type Kur = { durum: string; hedefDolu?: boolean; hedefKipi?: 'durdur' | 'gec'; smartesSayim?: boolean; beklemede?: boolean; pasif?: boolean; iyi?: boolean; hurdaEtiketi?: string; hedefsiz?: boolean; cagri?: boolean };
function ciz({ durum, hedefDolu = false, hedefKipi = 'durdur', smartesSayim = false, beklemede = false, pasif = false, iyi = true, hurdaEtiketi = 'Hurda +1', hedefsiz = false, cagri = false }: Kur) {
  const eylemler: string[] = [], erkenler: string[] = [], sayimlar: string[] = [];
  const iyiTusu: SayimTusu | null = iyi ? { etiket: 'İyi +1', simge: 'plus', ton: 'iyi', kapali: false, bas: () => sayimlar.push('iyi') } : null;
  const hurda: SayimTusu = { etiket: hurdaEtiketi, simge: 'trash', ton: 'hurda', kapali: false, bas: () => sayimlar.push('hurda') };
  const duzen = tekTusDuzeni(durum, { beklemede, hedefDolu, hedefKipi, iyiVar: iyi, hurdaVar: true, smartesSayim, hedefsiz, cagri });
  let cagrilan = 0;
  render(<TekTus duzen={duzen} pasif={pasif} iyi={iyiTusu} hurda={hurda} eylem={(d) => eylemler.push(d.eylem)} erken={(e) => erkenler.push(e)} cagir={() => { cagrilan += 1; }}
    bilgi={pasif ? 'Üretim SmartES’ten' : smartesSayim ? 'Sayım SmartES’ten' : undefined} />);
  const grup = screen.queryByRole('group', { name: 'İş eylemleri' });
  const ad = (b: HTMLElement) => b.getAttribute('aria-label') ?? b.textContent ?? '';
  const adlar = (sinif: string) => [...(grup?.querySelectorAll<HTMLElement>(`${sinif} button`) ?? [])].map(ad);
  return { cagrilan: () => cagrilan, eylemler, erkenler, sayimlar, grup, ust: adlar('.tc-ay1-tektus-genis'), yuvarlak: adlar('.tc-ay1-tektus-yuvarlak'), alt: adlar('.tc-ay1-tektus-alt'), diger: duzen.diger ? [duzen.diger.etiket] : [] };
}

describe('tek tuş: üst sıra (M14)', () => {
  it.each([
    ['queued', 'İşi Başlat', [], ['Hazırlık'], []],
    ['paused', 'Devam Et', [], ['Hurda +1'], ['Bitir']],
    ['running', 'İyi +1', [], ['Hurda +1', 'Durdur'], ['Bitir']],
    ['setup', 'Üretime Geç', [], ['Hurda +1'], []],
    ['stopped', 'Yeniden Başlat', [], [], ['Bitir']],
    ['done', 'Sıradaki İş', [], [], []],
  ] as const)('%s: geniş tuş %s', (durum, genis, yuvarlak, alt, diger) => {
    const c = ciz({ durum });
    expect(c.ust).toEqual([genis]);
    expect(c.yuvarlak).toEqual(yuvarlak);
    expect(c.alt).toEqual(alt);
    expect(c.diger).toEqual(diger);
  });
  it('geniş tuş durumun eylemini, İyi +1 sayımı; iş sürerken Duraklat yok (4649 a)', () => {
    const b = ciz({ durum: 'queued' });
    fireEvent.click(within(b.grup!).getByRole('button', { name: 'İşi Başlat' }));
    expect(b.eylemler).toEqual(['start']);
    cleanup();
    const c = ciz({ durum: 'running' });
    fireEvent.click(within(c.grup!).getByRole('button', { name: 'İyi +1' }));
    expect(within(c.grup!).queryByRole('button', { name: 'Duraklat' })).toBeNull();
    expect(c.sayimlar).toEqual(['iyi']);
    expect(c.eylemler).toEqual([]);
  });
  it('bekleyen işte Bitir, İyi +1 ve Hurda +1 çizilmez (soluk düğme yok)', () => {
    const c = ciz({ durum: 'queued' });
    for (const ad of [/Bitir/, /İyi \+1/, /Hurda/]) expect(within(c.grup!).queryByRole('button', { name: ad })).toBeNull();
    expect(c.grup!.querySelectorAll('button:disabled')).toHaveLength(0);
  });
  it('beklemedeki emirde geniş Başlat kapalı çizilir (neden görevde yazar)', () => {
    const c = ciz({ durum: 'queued', beklemede: true });
    expect(within(c.grup!).getByRole('button', { name: 'İşi Başlat' })).toHaveProperty('disabled', true);
  });
});

describe('tek tuş: Sorun bildir (4870)', () => {
  it.each(['queued', 'setup', 'running', 'paused', 'stopped', 'done'])('%s: Sorun bildir çubukta ve çağırır', (durum) => {
    const c = ciz({ durum, cagri: true });
    fireEvent.click(within(c.grup!).getByRole('button', { name: 'Sorun bildir' }));
    expect(c.cagrilan()).toBe(1);
    expect(c.eylemler).toEqual([]);
  });
});

describe('tek tuş: hedef dolunca (T5)', () => {
  it('hedef 0 ise geniş tuş dolan hedeften değil kalmayan parçadan söz eder (4755)', () => {
    const d = tekTusDuzeni('running', { beklemede: false, hedefDolu: true, parcaYok: true, hedefKipi: 'durdur', iyiVar: true, hurdaVar: true, smartesSayim: false });
    expect(d.genis?.tur === 'durum' && d.genis.d.etiket).toBe('Parça kalmadı, işi bitir');
    expect(d.alt.some((x) => x.tur === 'iyi')).toBe(false);
  });
  it.each([
    ['gec', ['Hurda +1', 'İyi +1', 'Durdur']],
    ['durdur', ['Hurda +1', 'Durdur']],
  ] as const)('hedef kipi %s: geniş tuş Bitir, alt sıra %j', (hedefKipi, alt) => {
    const c = ciz({ durum: 'running', hedefDolu: true, hedefKipi });
    expect(c.ust).toEqual(['Hedef doldu, işi bitir, basılı tutun']);
    expect(c.yuvarlak).toEqual([]);
    expect(c.alt).toEqual(alt);
  });
  it('geniş Bitir tek dokunuşla bitirmez; erken bırakınca uyarır, 1,2 sn basılı tutunca bitirir', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance'] });
    const c = ciz({ durum: 'running', hedefDolu: true });
    const bitir = within(c.grup!.querySelector<HTMLElement>('.tc-ay1-tektus-genis')!).getByRole('button', { name: /işi bitir/ });
    fireEvent.click(bitir, { detail: 1 });
    expect(c.eylemler).toEqual([]);
    fireEvent.pointerDown(bitir, { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(400); });
    fireEvent.pointerUp(bitir, { pointerId: 1 });
    expect(c.erkenler).toEqual(['Hedef doldu, işi bitir']);
    expect(c.eylemler).toEqual([]);
    fireEvent.pointerDown(bitir, { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(1300); });
    expect(c.eylemler).toEqual(['finish']);
  });
  it('hedefsiz işte Bitir çubukta kalır ve basılı tutulur', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance'] });
    const c = ciz({ durum: 'running', hedefsiz: true });
    const bitir = within(c.grup!.querySelector<HTMLElement>('.tc-ay1-tektus-alt')!).getByRole('button', { name: /Bitir/ });
    fireEvent.click(bitir, { detail: 1 });
    expect(c.eylemler).toEqual([]);
    fireEvent.pointerDown(bitir, { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(1300); });
    expect(c.eylemler).toEqual(['finish']);
  });
});

describe('tek tuş: SmartES ve yetki', () => {
  it('SmartES sayımlı çalışan işte geniş tuş yok, bilgi yazar; Bitir alt sırada, hedef dolsa da geniş tuş Bitir olmaz (B2)', () => {
    for (const hedefDolu of [false, true]) {
      const c = ciz({ durum: 'running', smartesSayim: true, iyi: false, hedefDolu });
      expect(c.ust).toEqual([]);
      expect(within(c.grup!.querySelector<HTMLElement>('.tc-ay1-tektus-genis')!).getByRole('status').textContent).toBe('Sayım SmartES’ten');
      expect(c.yuvarlak).toEqual([]);
      expect(c.alt).toEqual(['Hurda +1', 'Bitir, basılı tutun', 'Durdur']);
      cleanup();
    }
  });
  it('üretim SmartES\'ten yapılıyorsa düğme yok, yalnız neden', () => {
    const c = ciz({ durum: 'running', pasif: true });
    expect(within(c.grup!).queryAllByRole('button')).toEqual([]);
    expect(within(c.grup!).getByRole('status').textContent).toBe('Üretim SmartES’ten');
  });
  it('İyi +1 tuşu olmayan rolde (sayım yetkisi yok) iş sürerken geniş tuş yok, Bitir Diğer grubunda', () => {
    const c = ciz({ durum: 'running', iyi: false });
    expect(c.ust).toEqual([]);
    expect(c.yuvarlak).toEqual([]);
    expect(c.alt).toEqual(['Hurda +1', 'Durdur']);
    expect(c.diger).toEqual(['Bitir']);
  });
  it('emir bağlı işte Hatalı düğmesinin ipucu kaydın emre yazıldığını söyler (Arayüz 2b b2)', () => {
    const c = ciz({ durum: 'running', hurdaEtiketi: 'Hatalı' });
    expect(within(c.grup!).getByRole('button', { name: 'Hatalı' }).getAttribute('title')).toBe('Hatalı parça kaydı (emre yazılır)');
  });
});

describe('Şimdi bandı tekrarı (4294 D3)', () => {
  const d = (durum: string) => tekTusDuzeni(durum, { beklemede: false, hedefDolu: false, hedefKipi: 'sor', iyiVar: true, hurdaVar: true, smartesSayim: false });
  it.each([
    ['paused', 'resume', true], ['stopped', 'restart', true], ['queued', 'start', true],
    ['paused', 'measure', false], ['running', 'pause', false], ['running', 'prepnext', false], ['paused', null, false],
  ] as const)('%s işte bant eylemi %s: tekrar %s', (durum, eylem, beklenen) => {
    expect(simdiTekrariMi(d(durum), eylem)).toBe(beklenen);
  });
});

describe('tek tuş: beklemedeki emir (4471 D2)', () => {
  it('kapalı İşi Başlat\'ın üstünde nedeni tam yazar', () => {
    const duzen = tekTusDuzeni('queued', { beklemede: true, hedefDolu: false, hedefKipi: 'durdur', iyiVar: true, hurdaVar: true, smartesSayim: false });
    render(<TekTus duzen={duzen} pasif={false} iyi={null} hurda={null} eylem={() => undefined} erken={() => undefined} not="Başlatılamaz, emir beklemede: Malzeme bekleniyor (ORN-LOT gelmedi)." />);
    const grup = screen.getByRole('group', { name: 'İş eylemleri' });
    expect(within(grup).getByRole('status').textContent).toContain('Malzeme bekleniyor (ORN-LOT gelmedi)');
    expect(within(grup).getByRole('button', { name: /İşi Başlat/ })).toHaveProperty('disabled', true);
  });
});

describe('hedef dolu ve fazla giriş (4695)', () => {
  it('hedefsiz iş dolu sayılmaz; hedefe varınca dolar', () => {
    // 4755: CORE iş emrinde hedef 0 bilinen bir sayıdır, işlenecek parça yoktur.
    const core = { tmi: { isEmriId: 7 } } as unknown as NonNullable<Parameters<typeof hedefDoluMu>[0]['pkg']>;
    expect([[0, 0], [0, 1], [3, 0], [3, 3]].map(([target, good]) => hedefDoluMu({ target: target!, good: good!, pkg: core }))).toEqual([true, true, false, true]);
    expect(fazlaMetni(1, 0, true)).toBe('Hedef 0, bu girişle 1 adet fazla olur.');
    expect([[0, 0], [0, 5], [10, 9], [10, 10], [10, 11]].map(([target, good]) => hedefDoluMu({ target: target!, good: good! }))).toEqual([false, false, false, true, true]);
  });
  it('hedefe tam eşit ve hedefsiz giriş uyarmaz, bir fazlası uyarır', () => {
    expect(fazlaMetni(10, 10)).toBeNull();
    expect(fazlaMetni(5, 0)).toBeNull();
    expect(fazlaMetni(11, 10)).toBe('Hedef 10, bu girişle 1 adet fazla olur.');
  });
});
