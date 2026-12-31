import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CALISAN, ikAc, ornekVeri, type Yazma } from '../test-ortak.tsx';

type Govde = Record<string, unknown>;
beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-20T09:00:00')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const govde = (y: Yazma | undefined) => (y?.govde as { govde: Govde } | undefined)?.govde;

async function ac() {
  const { yazmalar } = ikAc('/ik-islemlerim/izinlerim', { kullanici: CALISAN, veri: ornekVeri({ rol: 'calisan', personelKimlik: 'emp_b' }) });
  fireEvent.click(await screen.findByRole('button', { name: 'İzin talep et' }));
  const p = await screen.findByRole('dialog', { name: 'İzin talebi' });
  return {
    p, yazmalar,
    yaz: (ad: string | RegExp, value: string) => { fireEvent.change(within(p).getByLabelText(ad), { target: { value } }); },
    gonder: () => { fireEvent.click(within(p).getByRole('button', { name: /^Talebi gönder/ })); },
    sonuc: () => within(within(p).getByRole('complementary', { name: 'Özet' })).getByRole('status').textContent ?? '',
  };
}
function gunCevabi(cevap: () => Promise<Response>) {
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', (adres: string, istek?: RequestInit) => (adres.includes('/ik/izin-gunu') ? cevap() : asil(adres, istek)));
}
const bozuk = () => new Response(JSON.stringify({ kod: 'SUNUCU', mesaj: 'Olmadı.' }), { status: 500 });

describe('izin talebi özetli düzende (5502 D20)', () => {
  it('sunucunun gün sayımı beklenir, okunamazsa ekranın sayımı gider', async () => {
    const f = await ac();
    let birak = () => { /* bekleyen yok */ };
    gunCevabi(async () => { await new Promise<void>((c) => { birak = c; }); return bozuk(); });
    f.yaz(/^Başlangıç/, '2026-12-07'); f.yaz(/^Bitiş/, '2026-12-11');
    expect(f.sonuc()).toContain('Süre hesaplanıyor');
    f.gonder();
    expect(await within(f.p).findByText('Süre hesaplanıyor; biraz sonra yeniden deneyin.')).toBeTruthy();
    expect(f.yazmalar).toEqual([]);
    gunCevabi(() => Promise.resolve(bozuk()));
    birak();
    await waitFor(() => { expect(f.sonuc()).toContain('5 iş günü'); }, { timeout: 8000 });
    f.gonder();
    await waitFor(() => { expect(govde(f.yazmalar[0])).toMatchObject({ gun: 5, durum: 'Beklemede', kaynak: 'Çalışan' }); });
  }, 15_000);

  it('ters tarih alanında yazar, istek gitmez', async () => {
    const f = await ac();
    f.yaz(/^Başlangıç/, '2026-12-09'); f.yaz(/^Bitiş/, '2026-12-07');
    expect(within(f.p).getByText('Bitiş tarihi başlangıçtan önce olamaz.')).toBeTruthy();
    f.gonder();
    expect(f.sonuc()).toContain('Tarih uygun değil');
    expect(f.yazmalar).toEqual([]);
  });

  it('cevap kaybolup yeniden basılınca aynı kimlik gider; yazılmış kaydın kendisi çakışma sayılmaz', async () => {
    const f = await ac();
    f.yaz('İzin türü', 'Hastalık / rapor'); f.yaz(/^Başlangıç/, '2026-12-07'); f.yaz(/^Bitiş/, '2026-12-08');
    const asil = globalThis.fetch, giden: { yol: string; govde: Govde }[] = [];
    // İlk istek sunucuda yazılır, cevabı kaybolur; liste artık kaydı içerir, ikinci istek eski sürüm diye döner.
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (/\/ik\/izinler\/[^/]+\/talep$/.test(adres)) {
        giden.push({ yol: adres, govde: (JSON.parse(String(istek?.body)) as { govde: Govde }).govde });
        if (giden.length === 1) throw new TypeError('Failed to fetch');
        return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'Kayıt değişmiş.', ayrinti: { neden: 'eski-surum' } }), { status: 409 });
      }
      const c = await asil(adres, istek);
      if (!adres.endsWith('/ik/veri') || giden.length === 0) return c;
      const v = (await c.json()) as ReturnType<typeof ornekVeri>, kimlik = giden[0]!.yol.split('/').at(-2)!;
      return new Response(JSON.stringify({ ...v, kayitlar: [...v.kayitlar, { ...v.kayitlar[0]!, kimlik, tur: 'leave', surum: 1, govde: { ...giden[0]!.govde, id: kimlik } }] }), { status: 200 });
    });
    f.gonder();
    await within(f.p).findByRole('alert');
    await waitFor(() => { expect(within(f.p).getByRole('button', { name: 'Talebi gönder' })).toHaveProperty('disabled', false); });
    f.gonder();
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'İzin talebi' })).toBeNull(); });
    expect(new Set(giden.map((g) => g.yol)).size).toBe(1);
    expect(giden).toHaveLength(2);
  });
});
