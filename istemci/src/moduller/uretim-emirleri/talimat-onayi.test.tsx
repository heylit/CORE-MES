import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ISTEK_KIMLIGI_BASLIGI, istekKimligiMi } from '#paylasilan/istek-kimligi.ts';
import type { HazirlikMaddeleriCevabi, HazirlikMaddeTanimi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { TALIMAT_OKUNDU_MADDESI, useTalimatOnayAyari } from './talimat-onayi.ts';

// 4554: talimat onayı ayarı tekrar korumalı uca gider; istek kimliği olmadan sunucu "Bu komut istek kimliği ister." der.
const MADDE: HazirlikMaddeTanimi = {
  kod: TALIMAT_OKUNDU_MADDESI, ad: 'Talimat okundu', kisa: 'Talimat', sira: 9, acik: false, sistem: true, durduran: true,
  sahip: 'uretim-emirleri', isEmriDuzeyi: true, surum: 3,
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur() {
  const yazmalar: { yol: string; govde: unknown; kimlik: string | null }[] = [];
  let madde = MADDE;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if ((s?.method ?? 'GET') === 'GET') return json(200, { maddeler: [madde], yazabilir: true } satisfies HazirlikMaddeleriCevabi);
    const kimlik = new Headers(s?.headers).get(ISTEK_KIMLIGI_BASLIGI);
    const govde = JSON.parse(String(s?.body)) as { acik: boolean };
    yazmalar.push({ yol, govde, kimlik });
    if (!istekKimligiMi(kimlik)) return json(400, { kod: 'GECERSIZ', mesaj: 'Bu komut istek kimliği ister.' });
    madde = { ...madde, acik: govde.acik, surum: madde.surum + 1 };
    return json(200, { maddeler: [madde], yazabilir: true } satisfies HazirlikMaddeleriCevabi);
  }));
  return yazmalar;
}

function ac() {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const sarmal = ({ children }: { children: ReactNode }) => <QueryClientProvider client={q}><BildirimSaglayici>{children}</BildirimSaglayici></QueryClientProvider>;
  return renderHook(() => useTalimatOnayAyari(), { wrapper: sarmal });
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4554 talimat onayı ayarı', () => {
  it('açma ve kapama istek kimliğiyle gider; her komut ayrı kimlik taşır, ayar yazılır', async () => {
    const yazmalar = sunucuKur();
    const { result } = ac();
    await waitFor(() => expect(result.current.yazabilir).toBe(true));
    act(() => { result.current.degistir(true); });
    await waitFor(() => expect(result.current.acik).toBe(true));
    act(() => { result.current.degistir(false); });
    await waitFor(() => expect(result.current.acik).toBe(false));
    expect(yazmalar.map((y) => y.yol)).toEqual([`/hazirlik-maddeleri/${TALIMAT_OKUNDU_MADDESI}/degistir`, `/hazirlik-maddeleri/${TALIMAT_OKUNDU_MADDESI}/degistir`]);
    expect(yazmalar.every((y) => istekKimligiMi(y.kimlik))).toBe(true);
    expect(yazmalar[0]?.kimlik).not.toBe(yazmalar[1]?.kimlik);
    expect(yazmalar[0]?.govde).toMatchObject({ acik: true, surum: 3 });
  });
});
