import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ikAc, ornekVeri, type Yazma } from '../test-ortak.tsx';

type Govde = Record<string, unknown>;
beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-20T09:00:00')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const govde = (y: Yazma | undefined) => (y?.govde as { govde: Govde } | undefined)?.govde;
const kutular = (p: HTMLElement) => ({
  yaz: (ad: RegExp, value: string) => { fireEvent.change(within(p).getByLabelText(ad), { target: { value } }); },
  deger: (ad: RegExp) => (within(p).getByLabelText(ad) as HTMLInputElement).value,
  kaydet: () => { fireEvent.click(within(p).getByRole('button', { name: /^Kaydet/ })); },
  sonuc: () => within(within(p).getByRole('complementary', { name: 'Özet' })).getByRole('status').textContent ?? '',
});

// Gün önerisi: `tut` iken cevap `birak` çağrılana kadar gelmez; `hata` 500 döner.
function gunSunucusu(gun: number) {
  const s = { gun, tut: false, hata: false, birak: () => { /* bekleyen yok */ } };
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    if (!adres.includes('/ik/izin-gunu')) return asil(adres, istek);
    if (s.tut) await new Promise<void>((c) => { s.birak = c; });
    return s.hata ? new Response(JSON.stringify({ kod: 'SUNUCU', mesaj: 'Olmadı.' }), { status: 500 }) : new Response(JSON.stringify({ isGunu: s.gun }), { status: 200 });
  });
  return s;
}

describe('izin formu özetli düzende (5502 D20)', () => {
  const yeniIzin = async (veri = ornekVeri()) => {
    const { yazmalar } = ikAc('/ik/izinler', { veri });
    fireEvent.click(await screen.findByRole('button', { name: 'İzin talebi' }));
    const p = await screen.findByRole('dialog', { name: 'Yeni izin' });
    return { p, yazmalar, ...kutular(p) };
  };

  it('eksikler birlikte alanlarında yazar, istek gitmez', async () => {
    const f = await yeniIzin();
    expect(within(f.p).getByRole('button', { name: 'Kaydet (2 eksik)' })).toBeTruthy();
    f.kaydet();
    expect(within(f.p).getAllByText('Bu alan zorunlu.')).toHaveLength(3);
    expect(f.yazmalar).toEqual([]);
  });

  it('elle yazılan gün geç gelen öneriyle değişmez; tarih değişince yeni öneri geçer (5716)', async () => {
    const f = await yeniIzin(), s = gunSunucusu(4);
    s.tut = true;
    f.yaz(/^Çalışan/, 'emp_b'); f.yaz(/^Başlangıç/, '2026-12-07'); f.yaz(/^Bitiş/, '2026-12-11');
    expect(f.deger(/^Gün sayısı/)).toBe('5');
    f.yaz(/^Gün sayısı/, '2,5');
    s.birak(); s.tut = false;
    // Öneri geldi: boşaltılan kutuda giden gün odur.
    f.yaz(/^Gün sayısı/, '');
    await waitFor(() => { expect(f.sonuc()).toContain('4 gün'); });
    f.yaz(/^Gün sayısı/, '2,5');
    expect([f.deger(/^Gün sayısı/), f.sonuc()]).toEqual(['2,5', expect.stringContaining('2,5 gün')]);
    f.yaz(/^Bitiş/, '2026-12-10');
    await waitFor(() => { expect(f.deger(/^Gün sayısı/)).toBe('4'); });
    f.yaz(/^Gün sayısı/, '2,5');
    f.kaydet();
    await waitFor(() => { expect(f.yazmalar).toHaveLength(1); });
    expect(govde(f.yazmalar[0])).toMatchObject({ gun: 2.5, bitis: '2026-12-10' });
  });

  it('önceki aralığa dönünce de sunucunun önerisi yazılır, ekranın sayımı kalmaz', async () => {
    const f = await yeniIzin(); gunSunucusu(4);
    f.yaz(/^Çalışan/, 'emp_b'); f.yaz(/^Başlangıç/, '2026-12-07');
    for (const bitis of ['2026-12-11', '2026-12-12', '2026-12-11']) {
      f.yaz(/^Bitiş/, bitis);
      await waitFor(() => { expect(f.deger(/^Gün sayısı/), bitis).toBe('4'); });
    }
  });

  it('gün kutusu: harf ve sıfır alanında durur; boşta özetteki gün gider', async () => {
    const f = await yeniIzin(); gunSunucusu(4);
    f.yaz(/^Çalışan/, 'emp_b'); f.yaz(/^Başlangıç/, '2026-12-07'); f.yaz(/^Bitiş/, '2026-12-11');
    await waitFor(() => { expect(f.deger(/^Gün sayısı/)).toBe('4'); });
    for (const [deger, ileti] of [['abc', 'Örnek: 2,5'], ['0', 'Gün sıfırdan büyük olmalı.']] as const) {
      f.yaz(/^Gün sayısı/, deger); f.kaydet();
      expect(within(f.p).getByText(ileti)).toBeTruthy();
    }
    expect(f.yazmalar).toEqual([]);
    f.yaz(/^Gün sayısı/, '');
    expect(f.sonuc()).toContain('4 gün');
    f.kaydet();
    await waitFor(() => { expect(govde(f.yazmalar[0])).toMatchObject({ gun: 4 }); });
  });

  it('öneri okunamazsa ekranın sayımı gider', async () => {
    const f = await yeniIzin(), s = gunSunucusu(4);
    s.hata = true;
    f.yaz(/^Çalışan/, 'emp_b'); f.yaz(/^Başlangıç/, '2026-12-07'); f.yaz(/^Bitiş/, '2026-12-11');
    f.kaydet();
    await waitFor(() => { expect(govde(f.yazmalar[0])).toMatchObject({ gun: 5 }); });
  });

  const kayitliIzin = async (ek: Govde) => {
    const v = ornekVeri();
    const { yazmalar } = ikAc('/ik/izinler', { veri: { ...v, kayitlar: v.kayitlar.map((k) => (k.kimlik === 'leave_1' ? { ...k, govde: { ...k.govde, gun: 5, ...ek } } : k)) } });
    fireEvent.click((await screen.findByText('Mehmet Deneme')).closest('tr') as HTMLElement);
    const p = await screen.findByRole('dialog', { name: 'İzin düzenle' });
    return { p, yazmalar, ...kutular(p) };
  };

  it('listeden düşen durum gitmez: kutu, özet ve gövde aynıdır', async () => {
    const f = await kayitliIzin({ tur: 'Hastalık / rapor' });
    f.yaz(/^Durum/, 'Onaylandı'); f.yaz(/^İzin türü/, 'Yıllık izin');
    expect(f.deger(/^Durum/)).toBe('Beklemede');
    expect(within(within(f.p).getByRole('complementary', { name: 'Özet' })).getByText('Beklemede')).toBeTruthy();
    f.kaydet();
    await waitFor(() => { expect(govde(f.yazmalar[0])).toMatchObject({ tur: 'Yıllık izin', durum: 'Beklemede' }); });
  });

  it('kalan izin çalışanın altında da yazar; onaylı izin iptal edilince günü geri gelir', async () => {
    // 01.03.2023 girişli kişi: 3 x 14 gün hak, onaylı 5 gün düşülmüş.
    const f = await kayitliIzin({ durum: 'Onaylandı' });
    // Kayıt bakiyeyi değiştirmiyorsa "sonra" yazılmaz.
    expect(within(f.p).getByText('Kalan yıllık izin: 37 gün')).toBeTruthy();
    f.yaz(/^Durum/, 'İptal');
    expect(within(f.p).getByText('Kalan yıllık izin: 37 gün, sonra 42')).toBeTruthy();
    f.kaydet();
    await waitFor(() => { expect(govde(f.yazmalar[0])).toMatchObject({ durum: 'İptal', gun: 5 }); });
  });

  it('cevap gelmeyen izin aynı kimlikle yeniden gider', async () => {
    const f = await yeniIzin();
    f.yaz(/^Çalışan/, 'emp_b'); f.yaz(/^Başlangıç/, '2026-12-07'); f.yaz(/^Bitiş/, '2026-12-11');
    const asil = globalThis.fetch, giden: string[] = [];
    let kopuk = true;
    vi.stubGlobal('fetch', (a: string, i?: RequestInit) => {
      if (i?.method === 'POST') { giden.push(String((JSON.parse(String(i.body)) as { govde: Govde }).govde['id'])); if (kopuk) return Promise.reject(new TypeError('Failed to fetch')); }
      return asil(a, i);
    });
    f.kaydet();
    expect(await within(f.p).findByText(/^Cevap gelmedi; kayıt yazılmış olabilir/)).toBeTruthy();
    kopuk = false;
    await waitFor(() => { expect(within(f.p).getByRole<HTMLButtonElement>('button', { name: /^Kaydet/ }).disabled).toBe(false); });
    f.kaydet();
    await waitFor(() => { expect(giden).toHaveLength(2); });
    expect(new Set(giden).size).toBe(1);
  });
});

describe('devam ve mesai formu özetli düzende (5502 D20)', () => {
  it('süresi silinen kayıtta süre gitmez, sıfır gider; harf durur', async () => {
    const { yazmalar } = ikAc('/ik/devam');
    fireEvent.click(await within(await screen.findByRole('table', { name: 'Devam ve mesai kayıtları' })).findByText('Mehmet Deneme'));
    const p = await screen.findByRole('dialog', { name: 'Devam / mesai kaydı düzenle' }), f = kutular(p);
    f.yaz(/^Süre/, 'iki'); f.kaydet();
    expect(within(p).getByText('Örnek: 2,5')).toBeTruthy();
    expect(yazmalar).toEqual([]);
    f.yaz(/^Süre/, '0');
    expect(f.sonuc()).toContain('0 saat');
    f.yaz(/^Süre/, '');
    expect(f.sonuc()).toContain('Süre yazılmadı');
    f.kaydet();
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(Object.keys(govde(yazmalar[0])!)).not.toContain('saat');
  });
});
