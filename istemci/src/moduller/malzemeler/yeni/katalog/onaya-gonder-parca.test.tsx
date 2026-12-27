import type { ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, renderHook, screen } from '@testing-library/react';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { json, sunucuKur, YAZAN, yeniEkranAc } from '../test-ortak.tsx';
import { baglam } from '../toplu/test-verisi.ts';
import { useOnayaGonder } from './onaya-gonder.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('200 karttan fazlası parça parça gider; bir istek düşerse sonraki gönderilmez, gidenler sayılır, liste yenilenir', async () => {
  const kartlar = Array.from({ length: 401 }, (_, i) => ({ kimlik: `m${String(i)}`, no: i + 1, surum: 1, kayit: { ...ornekKayit(`m${String(i)}`, `ORN-${String(i)}`, 'ORN'), onay: { durum: 'taslak' } } }));
  const parcalar: string[][] = [];
  let dusen = 2;
  sunucuKur(YAZAN, { 'POST /malzeme-katalogu-kartlari/onaya-gonder': (g) => {
    const gelen = (g as { kartlar: { kimlik: string }[] }).kartlar.map((k) => k.kimlik);
    parcalar.push(gelen);
    return parcalar.length === dusen ? json(403, { kod: 'YETKI_YOK', mesaj: 'Yetkin yok.' }) : json(200, { kartlar: gelen.map((kimlik) => ({ kimlik, stok_kodu: kimlik, gonderildi: true, neden: null })) });
  } });
  const istemci = new QueryClient();
  const yenilenen = vi.spyOn(istemci, 'invalidateQueries');
  const { result } = renderHook(() => useOnayaGonder(baglam()), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={istemci}>{children}</QueryClientProvider> });
  const r = await result.current.mutateAsync(kartlar as never);
  expect([parcalar.map((p) => p.length), r.giden, r.gitmeyen]).toEqual([[200, 200], 200, []]);
  expect(r.hata).not.toBeNull();
  expect(yenilenen).toHaveBeenCalledTimes(1);
  parcalar.length = 0;
  dusen = 0;
  expect((await result.current.mutateAsync(kartlar as never)).giden).toBe(401);
  expect([parcalar.map((p) => p.length), new Set(parcalar.flat()).size]).toEqual([[200, 200, 1], 401]);
});

test('istek düşerse nedeni görünür, seçim durur', async () => {
  const taslak = { kimlik: 'm1', no: 1, surum: 1, kayit: { ...ornekKayit('m1', 'ORN-1', 'ORN'), onay: { durum: 'taslak' } } };
  sunucuKur(YAZAN, {
    'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [taslak], toplam: 1 }),
    'POST /malzeme-katalogu-kartlari/onaya-gonder': () => json(422, { kod: 'GECERSIZ', mesaj: 'ORN ret nedeni.' }),
  });
  yeniEkranAc('/malzemeler');
  fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN-1 seç' }));
  fireEvent.click(screen.getByRole('button', { name: 'Onaya gönder (1)' }));
  expect(await screen.findByText(/ORN ret nedeni/)).toBeTruthy();
  expect(screen.queryByText(/onaya gönderildi/)).toBeNull();
  expect(screen.getByText('1 kayıt seçili')).toBeTruthy();
});
