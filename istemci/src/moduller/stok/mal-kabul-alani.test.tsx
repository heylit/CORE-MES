import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import type { KonumlarCevabi, MalKabullerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { MAL_KABUL_ALANI_YOK } from './MalKabul.tsx';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4604 D4 (kart S3 a): mal kabul yalnız Fabrika Haritası'ndaki mal kabul alanına yazılır. Alan yoksa form üstünde uyarı çıkar; haritayı
// düzenleyebilene harita bağlantısı da. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const kabul = (yer: string | null, aktif = true) => ({
  id: 1, kod: 'KABUL', tur: 'kabul' as const, ad: 'Mal kabul alanı', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null,
  sonSayim: null, aktif, satirSayisi: 0, haritaGozId: null, haritaAlanId: null, surum: 1, yer, ilkMalzemeAd: null, malzemeSayisi: 0,
});
const sayfa = (satirlar: unknown[]) => ({ satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 200 }) as KonumlarCevabi;
const kur = (kullanici: typeof DEPOCU, kabulKonumlari: unknown[]) => sunucuKur(kullanici, {
  'GET /stok/konumlar?tur=kabul&sayfaBoyu=200': () => json(200, sayfa(kabulKonumlari)),
  'GET /stok/konumlar': () => json(200, sayfa([])),
  'GET /stok/mal-kabuller': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } satisfies MalKabullerCevabi),
  'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] }),
});

describe('mal kabul alanı uyarısı', () => {
  it('haritaya bağlı mal kabul konumu yoksa uyarı çıkar; harita bağlantısı yalnız haritayı düzenleyebilene', async () => {
    kur(DEPOCU, [kabul(null), kabul('ORN-DEP A1-B2', false)]);
    ac('/stok/mal-kabul');
    await waitFor(() => expect(screen.getAllByRole('alert').some((a) => a.textContent.includes(MAL_KABUL_ALANI_YOK))).toBe(true));
    expect(screen.queryByRole('link', { name: 'Fabrika Haritası' })).toBeNull();
    cleanup();
    kur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'atolye.salon-yaz'] }, []);
    ac('/stok/mal-kabul');
    expect((await screen.findByRole('link', { name: 'Fabrika Haritası' })).getAttribute('href')).toBe('/atolye');
  });

  it('haritadaki alana bağlı aktif mal kabul konumu varsa uyarı yoktur', async () => {
    const istekler = kur(DEPOCU, [kabul('ORN-DEP A1-B2')]);
    ac('/stok/mal-kabul');
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/konumlar?tur=kabul&sayfaBoyu=200')).toBe(true));
    await screen.findByRole('region', { name: 'İrsaliye' });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(MAL_KABUL_ALANI_YOK, { exact: false })).toBeNull();
  });
});
