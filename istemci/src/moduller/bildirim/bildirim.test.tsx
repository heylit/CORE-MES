import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { renderHook } from '@testing-library/react';
import type { Bildirim, BildirimListeCevabi, BildirimSayacCevabi } from '#paylasilan/sozlesme/bildirim.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { gorunenUstEylemler } from '../../ortak/rota/ust-eylemler.ts';
import type { CihazIzni, CihazOrtami } from './cihaz.ts';
import { rotalar } from './rotalar.tsx';
import { BILDIRIM_CEKMECESI_AC, ZilDugmesi, useCihazBildirimi, ustEylemler } from './ust-eylem.tsx';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown }

function sunucuKur(yollar: Record<string, (govde: unknown) => Response>) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) : undefined;
    istekler.push({ yontem, yol, govde });
    const isle = yollar[`${yontem} ${yol}`] ?? yollar[`${yontem} ${yol.split('?')[0]}`];
    return isle ? isle(govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

function Adres() {
  const { pathname, search } = useLocation();
  return <output data-testid="adres">{pathname + search}</output>;
}

function ac(adres: string, ek?: React.ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>
            {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
            <Route path="*" element={null} />
          </Routes>
          {ek}
          <Adres />
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

const B = (ek: Partial<Bildirim>): Bildirim => ({
  id: 1, tur: 'istasyonlar.makine-durdu', onem: 'acil', baslik: 'Makine durdu: Tezgah 4', metin: 'Arıza', yol: '/istasyonlar',
  kaynakModul: 'istasyonlar', tekrarSayisi: 1, olusturuldu: '2026-10-19T09:00:00+03:00', okundu: null, arsivlendi: null,
  onayIstenir: false, onaylandi: null, sinif: 'bilgi', yapildi: null, yayin: null, ...ek,
});
const liste = (satirlar: Bildirim[]): BildirimListeCevabi => ({ satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50 });
describe('Eski adresler', () => {
  it('3435-1: tercih ve Bu cihaz sayfası yoktur; eski adresler Profilim\'e gider', async () => {
    for (const adres of ['/bildirim-merkezi/tercihler', '/bildirim-merkezi/cihaz', '/profil/bildirimler/tercihler']) {
      sunucuKur({});
      ac(adres);
      await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/profil'));
      cleanup();
    }
  });

  it('3435-3: eski kademeli uyarı adresi yönetim sayfasının kademe sekmesine gider', async () => {
    sunucuKur({});
    ac('/bildirim-merkezi/kademeli-uyari');
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/bildirim-merkezi/yonetim?sekme=kademe'));
  });
});

// 342 a: uygulama açıkken (arka sekmede de) yeni okunmamış bildirim cihaz bildirimi olarak düşer; izin yalnız düğmeyle istenir.
function cihazSahte(baslangic: CihazIzni | null) {
  let izin = baslangic;
  const gosterilen: { baslik: string; secenek: unknown }[] = [];
  const ortam: CihazOrtami = {
    izin: () => izin,
    izinIste: vi.fn(() => { izin = 'granted'; return Promise.resolve<CihazIzni>('granted'); }),
    goster: vi.fn((baslik: string, secenek: unknown) => { gosterilen.push({ baslik, secenek }); return Promise.resolve(); }),
  };
  return { ortam, gosterilen };
}

function hookAc(ortam: CihazOrtami, okunmamis: number | undefined) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(({ n }: { n: number | undefined }) => useCihazBildirimi(n, ortam, ortam.izin()), {
    initialProps: { n: okunmamis },
    wrapper: ({ children }) => <QueryClientProvider client={istemci}>{children}</QueryClientProvider>,
  });
}

describe('Cihaz bildirimi (342 a)', () => {
  it('ilk okumada eski okunmamışlar cihaza düşmez; sonra gelen yeni bildirim başlığı, metni ve yoluyla bir kez düşer', async () => {
    let satirlar = [B({ id: 5 })];
    const istekler = sunucuKur({ 'GET /bildirimler': () => json(200, liste(satirlar)) });
    const { ortam, gosterilen } = cihazSahte('granted');
    const h = hookAc(ortam, 1);
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/bildirimler?durum=okunmamis'))).toHaveLength(1));
    expect(gosterilen).toEqual([]);

    satirlar = [B({ id: 6, baslik: 'Takım ömrü doluyor', metin: null, yol: '/cnc-kurulum', kaynakModul: 'cnc-kurulum' }), B({ id: 5 })];
    h.rerender({ n: 2 });
    await waitFor(() => expect(gosterilen).toHaveLength(1));
    expect(gosterilen[0]).toEqual({ baslik: 'Takım ömrü doluyor', secenek: { body: 'CNC kurulum', tag: 'tmi-bildirim-6', data: { yol: '/cnc-kurulum' } } });

    satirlar = [B({ id: 6 })];
    h.rerender({ n: 1 });
    await waitFor(() => expect(istekler.filter((i) => i.yol.startsWith('/bildirimler?durum=okunmamis'))).toHaveLength(3));
    expect(gosterilen).toHaveLength(1);
  });

  it('izin yoksa ya da tarayıcı desteklemiyorsa liste istenmez, yalnız zil kalır', async () => {
    const istekler = sunucuKur({ 'GET /bildirimler': () => json(200, liste([B({})])) });
    for (const izin of [null, 'default', 'denied'] as const) {
      const { ortam, gosterilen } = cihazSahte(izin);
      hookAc(ortam, 3).rerender({ n: 4 });
      expect(gosterilen).toEqual([]);
    }
    await Promise.resolve();
    expect(istekler).toEqual([]);
  });

  it('yolsuz bildirim Bildirimler sayfasını açar; metni varsa gövdede metin görünür', async () => {
    let satirlar: Bildirim[] = [];
    sunucuKur({ 'GET /bildirimler': () => json(200, liste(satirlar)) });
    const { ortam, gosterilen } = cihazSahte('granted');
    const h = hookAc(ortam, 0);
    satirlar = [B({ id: 9, yol: null, metin: 'Tezgah 4 arızada' })];
    h.rerender({ n: 1 });
    await waitFor(() => expect(gosterilen).toHaveLength(1));
    expect(gosterilen[0]?.secenek).toEqual({ body: 'Tezgah 4 arızada', tag: 'tmi-bildirim-9', data: { yol: '/bildirim-merkezi' } });
  });

  // 4637 telefonda tek zil: terminal kabuk zilini gizler; çekmece Daha penceresinden bu olayla açılır.
  it('BILDIRIM_CEKMECESI_AC olayı çekmeceyi açar', async () => {
    sunucuKur({
      'GET /bildirimler/sayac': () => json(200, { okunmamis: 0, acilVar: false }),
      'GET /bildirimler': () => json(200, liste([])),
      'GET /oturum/cihaz': () => json(200, { ortak: false }),
    });
    ac('/', <ZilDugmesi cihaz={cihazSahte('default').ortam} />);
    await screen.findByRole('button', { name: 'Bildirimler' });
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => { window.dispatchEvent(new Event(BILDIRIM_CEKMECESI_AC)); });
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('izin yalnız çekmecedeki düğmeyle istenir; verilince düğme kalkar, reddedilmiş ya da desteksizse düğme çıkmaz', async () => {
    sunucuKur({
      'GET /bildirimler/sayac': () => json(200, { okunmamis: 0, acilVar: false }),
      'GET /bildirimler': () => json(200, liste([])),
      'GET /oturum/cihaz': () => json(200, { ortak: false }),
    });
    const { ortam } = cihazSahte('default');
    ac('/', <ZilDugmesi cihaz={ortam} />);
    expect(ortam.izinIste).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Bildirimler' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bu cihazda bildirimi aç' }));
    expect(ortam.izinIste).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Bu cihazda bildirimi aç' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Telefon bildirimi' })).toBeNull();
    cleanup();

    // Reddedilmiş ya da desteksizse ve ortak cihazda (terminal, istasyon) satır çıkmaz.
    for (const [izin, ortak] of [[null, false], ['denied', false], ['default', true]] as const) {
      sunucuKur({
        'GET /bildirimler/sayac': () => json(200, { okunmamis: 0, acilVar: false }),
        'GET /bildirimler': () => json(200, liste([])),
        'GET /oturum/cihaz': () => json(200, { ortak }),
      });
      ac('/', <ZilDugmesi cihaz={cihazSahte(izin).ortam} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Bildirimler' }));
      await screen.findByRole('dialog', { name: 'Bildirimler' });
      await new Promise((r) => { setTimeout(r, 20); });
      expect(screen.queryByRole('button', { name: 'Bu cihazda bildirimi aç' })).toBeNull();
      cleanup();
    }
  });
});
