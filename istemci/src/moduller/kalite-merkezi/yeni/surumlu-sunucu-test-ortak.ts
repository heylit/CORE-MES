import { act } from '@testing-library/react';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import type { TestKayitlari } from './test-ortak.tsx';

type Govde = Record<string, unknown>;
export interface Istek { kol: string; id: string; islem: string; surum: unknown; govde: Govde; durum: number }

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

// Kayıtları sürümüyle tutan sahte sunucu: beklenen sürüm tutmazsa gerçek sunucu gibi 409 döner, tutarsa kaydı değiştirir. Veri uydurmadır.
export function surumluSunucu(kayitlar: TestKayitlari = {}, ekle: (kol: string, govde: Govde) => Govde = () => ({})) {
  const depo = new Map<string, { kol: string; id: string; govde: Govde | null; surum: number }>();
  const istekler: Istek[] = [];
  let surum = 0;
  const koy = (kol: string, id: string, govde: Govde | null): number => {
    depo.set(`${kol}/${id}`, { kol, id, govde, surum: ++surum });
    return surum;
  };
  for (const [kol, liste] of Object.entries(kayitlar)) for (const { _id, ...govde } of liste ?? []) koy(kol, String(_id), govde);
  const s = {
    istekler,
    // Sıradaki yazmaların kaçının cevabı kaybolur (kayıt yazılır, ekran cevabı alamaz).
    kaybolacak: 0,
    // Doluysa yazma cevabı bu söz tutulana dek bekler.
    bekle: null as Promise<void> | null,
    // Doluysa bu koleksiyonun yazması 500 döner.
    bozuk: null as string | null,
    govde: (kol: string, id: string): Govde | null => depo.get(`${kol}/${id}`)?.govde ?? null,
    surum: (kol: string, id: string): number | null => depo.get(`${kol}/${id}`)?.surum ?? null,
    kimlikler: (kol: string): string[] => [...depo.values()].filter((x) => x.kol === kol && x.govde !== null).map((x) => x.id),
    baskasiYazar: (kol: string, id: string, fark: Govde): void => { koy(kol, id, { ...(s.govde(kol, id) ?? {}), ...fark, guncelleme: `baskasi-${String(surum)}` }); },
    baskasiSiler: (kol: string, id: string): void => { koy(kol, id, null); },
    yazmalar: (kol: string): Istek[] => istekler.filter((x) => x.kol === kol),
    uc: (yontem: string, yol: string, istek: unknown): Response | Promise<Response> | null => {
      if (yontem === 'GET' && yol.startsWith('/kalite-merkezi/degisiklikler')) {
        const sonra = Number(new URL(yol, 'http://x').searchParams.get('sonra') ?? 0);
        return json(200, { surum, degisiklikler: [...depo.values()].filter((x) => x.surum > sonra)
          .map(({ kol, id, govde, surum: n }) => ({ koleksiyon: kol, kimlik: id, govde, surum: n })) });
      }
      const m = /^\/kalite-merkezi\/(?:kayitlar\/([^/]+)|(formlar)|(dof))\/([^/]+)\/(yaz|onayla|sil|onay-geri-al|kapat)$/.exec(yol);
      if (yontem === 'GET' || m === null) return null;
      const kol = m[1] ?? (m[2] ? 'frm' : 'capa');
      const id = decodeURIComponent(m[4]!);
      const islem = m[5]!;
      const { surum: beklenen, govde = {} } = istek as { surum: number | null; govde?: Govde };
      const cevapla = (durum: number, cevap: unknown) => { istekler.push({ kol, id, islem, surum: beklenen, govde, durum }); return json(durum, cevap); };
      if (s.bozuk === kol) return cevapla(500, { kod: 'SUNUCU', mesaj: 'Deneme hata' });
      const var_ = depo.get(`${kol}/${id}`);
      if ((var_?.govde ? var_.surum : null) !== beklenen) return cevapla(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } });
      const yeni = islem === 'sil' ? null
        : islem === 'onay-geri-al' ? { ...var_?.govde, durum: 'Taslak' }
          : islem === 'kapat' ? { ...var_?.govde, durum: 'Kapalı' }
            : { ...govde, ...ekle(kol, govde) };
      const cevap = cevapla(200, { surum: koy(kol, id, yeni) });
      if (kol !== 'iz' && s.kaybolacak > 0) { s.kaybolacak -= 1; return Promise.reject(new TypeError('Failed to fetch')); }
      return kol !== 'iz' && s.bekle ? s.bekle.then(() => cevap) : cevap;
    },
  };
  return s;
}
export type SurumluSunucu = ReturnType<typeof surumluSunucu>;

export const cizilsin = (ms = 60) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
