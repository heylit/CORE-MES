import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { GecisDegistirCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { UretimKaynagiAlani } from './UretimKaynagiAlani.tsx';

const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['sayfa.istasyonlar', 'ayarlar.yaz'] };
const IZLEYICI: Kullanici = { id: 2, ad: 'Deneme İzleyici', islemler: ['sayfa.istasyonlar'] };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Govde { istasyonId: number; makineId: number | null; kaynak: string | null; elle: boolean | null; onizleme: boolean }

type Gecisi = Pick<GecisDegistirCevabi['etkilenen'][number], 'once' | 'sonra' | 'elleOnce' | 'elleSonra'>;
const TERMINAL_IKISI: Gecisi = { once: 'terminal', sonra: 'ikisi', elleOnce: true, elleSonra: true };
function cevap(calisanIs: string | null = null, gecis: Gecisi = TERMINAL_IKISI): GecisDegistirCevabi {
  return { uygulandi: false, gecerlilik: null, bekleyenOnay: 0, etkilenen: [{ makineId: 7, kod: 'ORN-MAK-T01', ...gecis, calisanIs }] };
}

function ac(kullanici: Kullanici, ozellik: Partial<Parameters<typeof UretimKaynagiAlani>[0]> = {}, calisanIs: string | null = null, gecis: Gecisi = TERMINAL_IKISI) {
  const govdeler: Govde[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/smartes/gecis/degistir') {
      const g = JSON.parse(String(secenek?.body)) as Govde;
      govdeler.push(g);
      return json(200, { ...cevap(calisanIs, gecis), uygulandi: !g.onizleme });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici>
      <UretimKaynagiAlani istasyonId={5} makineId={null} kod="ORN-IST-1" kaynak="terminal" elle istasyonKaynagi={null} {...ozellik} />
    </BildirimSaglayici></QueryClientProvider>,
  );
  return govdeler;
}

const uygulaDugmesi = () => screen.getByRole('button', { name: 'Uygula' }) as HTMLButtonElement;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Üretim kaynağı alanı (4248 K)', () => {
  it('yetkisiz kullanıcı kaynağı görür, Değiştir düğmesini görmez', async () => {
    ac(IZLEYICI);
    expect(screen.getByText('Terminal + Elle')).toBeTruthy();
    await waitFor(() => { expect(vi.mocked(fetch)).toHaveBeenCalled(); });
    expect(screen.queryByRole('button', { name: 'Değiştir' })).toBeNull();
  });

  it('SmartES eklenince önizleme etkileneni gösterir; Uygula gövdesi kaynak ikisi ve elle taşır', async () => {
    const govdeler = ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    expect(uygulaDugmesi().disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'SmartES' }));
    expect(await screen.findByText(/Etkilenen: ORN-MAK-T01 \(Terminal \+ Elle → Terminal \+ SmartES \+ Elle\)/)).toBeTruthy();
    expect(screen.queryByText(/kuyrukta/)).toBeNull();
    expect(govdeler[0]).toEqual({ istasyonId: 5, makineId: null, kaynak: 'ikisi', elle: true, onizleme: true });
    await waitFor(() => { expect(uygulaDugmesi().disabled).toBe(false); });
    fireEvent.click(uygulaDugmesi());
    expect(await screen.findByText('Üretim kaynağı değişti.')).toBeTruthy();
    expect(govdeler.slice(1)).toEqual([{ istasyonId: 5, makineId: null, kaynak: 'ikisi', elle: true, onizleme: false }]);
  });

  it('hiç kaynak seçilmezse uyarı çıkar, önizleme istenmez, Uygula kapalı kalır', async () => {
    const govdeler = ac(YONETICI);
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Terminal' }));
    await waitFor(() => { expect(govdeler).toHaveLength(1); });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Elle (Kayıtlar sayfasında Üretim ekle)' }));
    expect(screen.getByRole('alert').textContent).toBe('En az bir kaynak seçin.');
    expect(uygulaDugmesi().disabled).toBe(true);
    await new Promise((r) => { setTimeout(r, 50); });
    expect(govdeler).toHaveLength(1);
  });

  it('süren işi olan makinede Terminal + SmartES geçişi Uygula ile yapılamaz', async () => {
    ac(YONETICI, {}, 'ORN-UE-1');
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'SmartES' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/çalışan iş ORN-UE-1.*süren işi olan makinede yapılamaz/);
    expect(uygulaDugmesi().disabled).toBe(true);
  });

  it('makine İstasyona uy seçiliyken kutular kapalıdır; uy kaldırılınca gövde makinenin kendi seçimini taşır', async () => {
    const govdeler = ac(YONETICI, { makineId: 7, kod: 'ORN-MAK-T01', kaynak: null, elle: null, istasyonKaynagi: { kaynak: 'smartes', elle: false } });
    expect(screen.getByText('İstasyona uy (SmartES)')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    expect(screen.getByRole('checkbox', { name: 'SmartES' }).matches(':disabled')).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'İstasyona uy (SmartES)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Elle (Kayıtlar sayfasında Üretim ekle)' }));
    await waitFor(() => { expect(govdeler.at(-1)).toEqual({ istasyonId: 5, makineId: 7, kaynak: 'smartes', elle: true, onizleme: true }); });
  });

  it('yalnız Elle değişince (kaynak aynı) Uygula açılır; gövde kaynağı korur, elle kapanır', async () => {
    const govdeler = ac(YONETICI, {}, null, { once: 'terminal', sonra: 'terminal', elleOnce: true, elleSonra: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Elle (Kayıtlar sayfasında Üretim ekle)' }));
    expect(await screen.findByText(/ORN-MAK-T01 \(Terminal \+ Elle → Terminal\)/)).toBeTruthy();
    await waitFor(() => { expect(uygulaDugmesi().disabled).toBe(false); });
    expect(govdeler[0]).toEqual({ istasyonId: 5, makineId: null, kaynak: 'terminal', elle: false, onizleme: true });
  });

  it('süren işte Terminal + SmartES\'ten çıkış da Uygula ile yapılamaz', async () => {
    ac(YONETICI, { kaynak: 'ikisi', elle: true }, 'ORN-UE-2', { once: 'ikisi', sonra: 'terminal', elleOnce: true, elleSonra: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'SmartES' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/süren işi olan makinede yapılamaz/);
    expect(uygulaDugmesi().disabled).toBe(true);
  });

  it('makine kendi seçimindeyken İstasyona uy işaretlenince gövde kaynak ve elle boş gider', async () => {
    const govdeler = ac(YONETICI, { makineId: 7, kod: 'ORN-MAK-T01', kaynak: 'smartes', elle: false, istasyonKaynagi: { kaynak: 'terminal', elle: true } });
    expect(screen.getByText('SmartES')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'İstasyona uy (Terminal + Elle)' }));
    await waitFor(() => { expect(govdeler.at(-1)).toEqual({ istasyonId: 5, makineId: 7, kaynak: null, elle: null, onizleme: true }); });
  });

  it('makinenin boş elle seçimi istasyonun elle seçimine uyar', () => {
    ac(IZLEYICI, { makineId: 7, kod: 'ORN-MAK-T01', kaynak: 'smartes', elle: null, istasyonKaynagi: { kaynak: 'terminal', elle: true } });
    expect(screen.getByText('SmartES + Elle')).toBeTruthy();
  });
});
