import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ikAc, ornekVeri, type Yazma } from '../test-ortak.tsx';
import { ucretHatalari } from './UcretPenceresi.tsx';

beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-20T09:00:00')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const sonUcret = (y: Yazma | undefined) => (y?.govde as { govde: { ucretGecmisi: { tarih: string; brut: number }[] } } | undefined)?.govde.ucretGecmisi.at(-1);

async function ac(veri?: ReturnType<typeof ornekVeri>) {
  const { yazmalar } = ikAc('/ik/calisan/emp_b', veri ? { veri } : {});
  fireEvent.click(await screen.findByRole('tab', { name: 'Bilgiler' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Ücret değişikliği' }));
  const p = await screen.findByRole('dialog');
  return {
    p, yazmalar,
    yaz: (ad: RegExp, value: string) => { fireEvent.change(within(p).getByLabelText(ad), { target: { value } }); },
    kaydet: () => { fireEvent.click(within(p).getByRole('button', { name: /^Kaydet/ })); },
  };
}

describe('ücret değişikliği özetli düzende (5502 D20)', () => {
  it.each([
    ['tutar', '50.000', /Nokta belirsiz/], ['tutar', '50.000,00', null], ['tutar', '50000,5', null], ['tutar', '', /Tutarı yazın/], ['tutar', '0', /sıfırdan büyük/],
    ['yuzde', '', /Yüzdeyi yazın/], ['yuzde', '0', null], ['yuzde', '-10', null], ['yuzde', '-100', /sıfırdan büyük/], ['yuzde', 'on', /Örnek: 12,5/],
  ] as const)('%s "%s"', (yontem, deger, ileti) => {
    const h = ucretHatalari({ tarih: '2026-11-01', yontem, deger }, 40000, '2023-03-01')['deger'];
    if (ileti === null) expect(h).toBeUndefined(); else expect(h).toMatch(ileti);
  });

  it('eksikler birlikte alanında yazar; işe girişten önceki tarih durur', async () => {
    const f = await ac();
    f.yaz(/^Yürürlük tarihi/, '2000-01-01'); f.yaz(/^Değer/, '50.000');
    f.kaydet();
    expect(await within(f.p).findByText('Yürürlük tarihi işe girişten önce olamaz.')).toBeTruthy();
    expect(within(f.p).getByText(/Nokta belirsiz/)).toBeTruthy();
    expect(f.yazmalar).toEqual([]);
  });

  it('kuruşlu tutar yazıldığı gibi gider', async () => {
    const f = await ac();
    f.yaz(/^Yürürlük tarihi/, '2026-11-01'); f.yaz(/^Değer/, '50.000,50');
    f.kaydet();
    await waitFor(() => { expect(sonUcret(f.yazmalar[0])).toMatchObject({ tarih: '2026-11-01', brut: 50000.5 }); });
  });

  it('kesinleşmiş bordrodan önceki tarih uyarır, kaydı durdurmaz; yüzde değişince değer yeniden dolar', async () => {
    const veri = ornekVeri();
    const f = await ac({ ...veri, kayitlar: veri.kayitlar.map((k) => (k.kimlik === 'pay_emp_b_2026-09' ? { ...k, govde: { ...k.govde, donem: '2026-10', snap: { net: 1 } } } : k)) }), uyari = () => within(f.p).queryByText(/kesinleşmiş bordro var; o aylar değişmez/);
    f.yaz(/^Yürürlük tarihi/, '2026-11-01');
    expect(uyari()).toBeNull();
    f.yaz(/^Yürürlük tarihi/, '2026-09-01');
    expect(uyari()).toBeTruthy();
    fireEvent.change(within(f.p).getByLabelText('Yöntem'), { target: { value: 'yuzde' } });
    expect((within(f.p).getByLabelText(/^Değer/) as HTMLInputElement).value).toBe('10');
    f.kaydet();
    await waitFor(() => { expect(f.yazmalar).toHaveLength(1); });
  });

  it('arada zam yazıldıysa yüzde açılıştaki ücretten kalır; "Kaydı yenile" yeni ücreti getirir', async () => {
    const veri = ornekVeri(), f = await ac(veri), asil = globalThis.fetch, giden: { surum: number; brut: number }[] = [];
    vi.stubGlobal('fetch', (adres: string, istek?: RequestInit) => {
      if (!/\/emp_b\/kaydet$/.test(adres)) return asil(adres, istek);
      const g = JSON.parse(String(istek?.body)) as { surum: number; govde: { ucretGecmisi: { brut: number }[] } };
      giden.push({ surum: g.surum, brut: g.govde.ucretGecmisi.at(-1)!.brut });
      // Zam sunucuda duruyor: cevabı kaybolan ilk basış ya da başka kişi.
      veri.kayitlar = veri.kayitlar.map((k) => (k.kimlik === 'emp_b' ? { ...k, surum: 2, govde: { ...k.govde, brutMaas: 44000 } } : k));
      return Promise.resolve(new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'Kayıt değişmiş.', ayrinti: { neden: 'eski-surum' } }), { status: 409 }));
    });
    fireEvent.change(within(f.p).getByLabelText('Yöntem'), { target: { value: 'yuzde' } });
    f.kaydet();
    const yenile = await within(f.p).findByRole('button', { name: 'Kaydı yenile' });
    f.kaydet();
    await waitFor(() => { expect(giden).toHaveLength(2); });
    expect(giden.map((x) => [x.surum, x.brut]), 'ikinci zam ilkinin üstüne binmez').toEqual([[giden[0]!.surum, 44000], [giden[0]!.surum, 44000]]);
    fireEvent.click(await within(f.p).findByRole('button', { name: 'Kaydı yenile' }));
    expect(yenile).toBeTruthy();
    expect((within(f.p).getByLabelText(/^Değer/) as HTMLInputElement).value).toBe('44000');
    fireEvent.change(within(f.p).getByLabelText('Yöntem'), { target: { value: 'yuzde' } });
    f.kaydet();
    await waitFor(() => { expect(giden).toHaveLength(3); });
    expect(giden[2]).toEqual({ surum: 2, brut: 48400 });
  });

  it('sunucunun ret nedeni pencerede kalır', async () => {
    const f = await ac(), asil = globalThis.fetch;
    vi.stubGlobal('fetch', (adres: string, istek?: RequestInit) => (/\/emp_b\/kaydet$/.test(adres)
      ? Promise.resolve(new Response(JSON.stringify({ kod: 'KURAL', mesaj: 'Örnek ret nedeni.' }), { status: 422 })) : asil(adres, istek)));
    f.yaz(/^Değer/, '45000');
    f.kaydet();
    expect(await within(f.p).findByText(/Örnek ret nedeni\./)).toBeTruthy();
  });
});
