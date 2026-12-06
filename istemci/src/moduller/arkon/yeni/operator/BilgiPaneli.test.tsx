import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BilgiPaneli } from './BilgiPaneli.tsx';
import type { TerminalUyarisi } from './Parcalar.tsx';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { Is } from './tipler.ts';

// 4152 E: üst panelin Sıradaki işler ve Rota satırları. Öteki emrin rotası terminal ucundan okunur (burada sahte); emir ve parça adları uydurmadır.
const okunan = vi.hoisted(() => ({ yollar: [] as string[] }));
vi.mock('../../../../ortak/veri/api.ts', async (asil) => ({
  ...(await asil<Record<string, unknown>>()),
  api: {
    get: vi.fn((yol: string) => {
      okunan.yollar.push(yol);
      return Promise.resolve({ emirId: 9905, adimlar: [adim(99510, 10, 'Testere', 'baslayabilir', 55), adim(99520, 20, 'Torna', 'onceki')] });
    }),
  },
}));
vi.mock('../../../belge-merkezi/disari.ts', () => ({ useKucukResimler: () => new Map(), KucukResimKutusu: () => null }));

afterEach(() => { cleanup(); okunan.yollar.length = 0; });

type Adim = AdimDurumuTerminalCevabi['adimlar'][number];
function adim(isEmriId: number, opNo: number, ad: string, statu: Adim['statu'], yuzde = 0): Adim {
  return { isEmriId, opNo, ad, statu, elle: false, yuzde, nedenler: [], tedarik: [] };
}
const is = (no: string, part: string, emirId: number, isEmriId: number, op: string): Is => ({
  no, part, op, state: 'queued', due: '', target: 10, good: 0, scrap: 0, pins: [],
  pkg: { id: `pk-${no}`, no, part, op, rev: 'A', tmi: { emirId, isEmriId } },
} as unknown as Is);
const ISLER = [
  is('UE-ORN-1', 'ORN flanş', 9904, 99300, 'Op 30 · Freze'),
  is('UE-ORN-1-40', 'ORN flanş', 9904, 99400, 'Op 40 · Freze 2'),
  is('UE-ORN-2', 'ORN mil', 9905, 99520, 'Op 20 · Torna'),
];
const EKRAN_ROTASI: AdimDurumuTerminalCevabi = { emirId: 9904, adimlar: [adim(99300, 30, 'Freze', 'baslayabilir'), adim(99400, 40, 'Freze 2', 'onceki')] };

function ciz(ek: { bakilan?: number; hata?: boolean; uyarilar?: TerminalUyarisi[]; projeAc?: () => void; is?: Is; rotaAc?: (i: number) => void } = {}) {
  return render(
    <BilgiPaneli uyarilar={ek.uyarilar ?? []} bilgiAc={() => undefined} isler={ISLER} ekranda={0} bakilan={ek.bakilan ?? -1} siradakiMi={(i) => i === 1}
      sec={() => undefined} onizleme={ek.bakilan !== undefined ? { don: () => undefined, gec: () => undefined } : null}
      rota={{ v: ek.hata ? null : EKRAN_ROTASI, hata: ek.hata ?? false, ac: ek.rotaAc ?? (() => undefined) }} durum={<span className="tc-ay1-kd">Başlamadı</span>} is={ek.is ?? ISLER[0]!} projeAc={ek.projeAc ?? null} />,
  );
}

describe('üst panel: işler ve seçili işin rotası (4152 E)', () => {
  it('ekrandaki işin rotası: bu tezgâhtaki öteki adım "Bu tezgâhta", kart noktalarında işin kendi adımı işaretli', () => {
    ciz();
    const rota = screen.getByRole('region', { name: 'Rota' });
    const op40 = within(rota).getAllByRole('listitem').find((l) => l.textContent?.includes('Op 40'));
    expect(op40?.textContent).toContain('Bu tezgâhta');
    const kart = screen.getByRole('button', { name: 'UE-ORN-1 · ekranda' });
    const noktalar = [...kart.querySelectorAll('.tc-ay1-bp-noktalar i')];
    expect(noktalar.map((n) => n.hasAttribute('data-bu'))).toEqual([true, false]);
  });

  it('başka emrin işi seçilince rota o emirden okunur; ekrandaki emrin okuma hatası seçili işin rotasında görünmez', async () => {
    ciz({ bakilan: 2, hata: true });
    const rota = screen.getByRole('region', { name: 'Rota' });
    await waitFor(() => { expect(within(rota).getAllByRole('listitem').length).toBeGreaterThan(0); });
    expect(okunan.yollar).toContain('/adimli-emirler/9905/adim-durumu/terminal');
    expect(rota.textContent).not.toContain('okunamadı');
    expect(within(rota).getByText(/UE-ORN-2/)).toBeTruthy();
    expect(rota.querySelector('[aria-current="step"]')?.textContent).toContain('Op 20');
  });

  it('rozet 99\'u aşınca "99+" yazar', () => {
    const uyarilar = Array.from({ length: 120 }, (_, i): TerminalUyarisi => ({ anahtar: `u${String(i)}`, simge: 'alert', metin: `ORN uyarı ${String(i)}`, ton: 'sirada' }));
    ciz({ uyarilar });
    expect(screen.getByRole('region', { name: 'İşin bildirimleri' }).querySelector('.tc-ay1-bp-sayi')?.textContent).toBe('99+');
  });

  it('Proje bilgileri başlığı yalnız ekranda iş varken aktif işin ayrıntısını açar (4240 D2)', () => {
    const acilan: string[] = [];
    ciz({ projeAc: () => acilan.push('aktif') });
    fireEvent.click(screen.getByRole('button', { name: 'Proje bilgileri · aktif işin ayrıntısını aç' }));
    expect(acilan).toEqual(['aktif']);
    cleanup();
    ciz({ projeAc: () => acilan.push('bos'), is: { ...ISLER[0]!, empty: true } as Is });
    expect(screen.queryByRole('button', { name: 'Proje bilgileri · aktif işin ayrıntısını aç' })).toBeNull();
  });

  it('Rota başlığı ve adımı İş ayrıntısı Rota sekmesini satırda gösterilen işle açar (4240 D3)', () => {
    const acilan: number[] = [];
    ciz({ bakilan: 2, rotaAc: (i) => acilan.push(i) });
    fireEvent.click(screen.getByRole('button', { name: 'Rota · adım tablosunu aç' }));
    expect(acilan).toEqual([2]);
    cleanup();
    ciz({ rotaAc: (i) => acilan.push(i) });
    fireEvent.click(within(screen.getByRole('region', { name: 'Rota' })).getAllByRole('listitem')[0]!.querySelector('button')!);
    expect(acilan).toEqual([2, 0]);
  });
});
