import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  Bildirim, BildirimListeCevabi, BildirimYayini, BildirimYayinAlicilariCevabi, BildirimYayinHedefleriCevabi, BildirimYayinListeCevabi,
  OrtadakiBildirim, OrtadakiBildirimlerCevabi,
} from '#paylasilan/sozlesme/bildirim.ts';
import type { BekleyenIs } from '#paylasilan/sozlesme/bildirim-is.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { csvSatirlari, sayfaVer } from '../../ortak/veri/csv-test-ortak.ts';
import { OrtadakiPencere } from './OrtadakiPencere.tsx';
import { rotalar } from './rotalar.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown; basliklar: Record<string, string> }

function sunucuKur(yollar: Record<string, (govde: unknown, yol: string) => Response>) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) : undefined;
    istekler.push({ yontem, yol, govde, basliklar: Object.fromEntries(new Headers(secenek?.headers).entries()) });
    const isle = yollar[`${yontem} ${yol}`] ?? yollar[`${yontem} ${yol.split('?')[0]}`];
    return isle ? isle(govde, yol) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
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
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

const oturum = (islemler: string[]) => () => json(200, { kullanici: { id: 7, ad: 'Deneme Yönetici', islemler, roller: [] } });

const O = (ek: Partial<OrtadakiBildirim>): OrtadakiBildirim => ({
  id: 11, onem: 'uyari', yayinTuru: 'uyari', simge: 'wrench', baslik: 'Kompresör bakımı', metin: 'Hava kesik', yol: null,
  kaynakModul: 'bildirim', gonderen: 'Deneme Yönetici', yayinId: 3, gorselVar: false, onayIstenir: true,
  olusturuldu: '2026-11-05T09:00:00+03:00', ...ek,
});
const ortada = (satirlar: OrtadakiBildirim[]): OrtadakiBildirimlerCevabi => ({ satirlar });

const B = (ek: Partial<Bildirim>): Bildirim => ({
  id: 21, tur: 'bildirim.yayin', onem: 'uyari', baslik: 'Kompresör bakımı', metin: null, yol: null, kaynakModul: 'bildirim', tekrarSayisi: 1,
  olusturuldu: '2026-11-05T09:00:00+03:00', okundu: null, arsivlendi: null, onayIstenir: true, onaylandi: null, sinif: 'bilgi', yapildi: null,
  yayin: { id: 3, tur: 'uyari', simge: 'wrench', gonderen: 'Deneme Yönetici', gorselVar: false, geriCekildi: null }, ...ek,
});
const liste = (satirlar: Bildirim[]): BildirimListeCevabi => ({ satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50 });

const Y = (ek: Partial<BildirimYayini>): BildirimYayini => ({
  id: 3, tur: 'uyari', simge: 'wrench', baslik: 'Kompresör bakımı', metin: null, gorselVar: false, yazan: { id: 7, ad: 'Deneme Yönetici' },
  hedef: { tur: 'rol', idler: [2], adlar: ['Operatör'] }, ortada: true, onayIstenir: true, yayinZamani: '2026-11-05T09:00:00+03:00', bitis: null,
  dagitildi: '2026-11-05T09:00:00+03:00', aliciSayisi: 2, okuyanSayisi: 1, onaylayanSayisi: 1, olusturuldu: '2026-11-05T09:00:00+03:00',
  geriCekildi: null, geriCeken: null, ...ek,
});

describe('Ekran ortası', () => {
  it('onay isteyen "Okudum, anladım" demeden kapanmaz; Esc kapatmaz; onay tek komut gönderir', async () => {
    let satirlar = [O({}), O({ id: 12, baslik: 'İkinci', onayIstenir: false })];
    const istekler = sunucuKur({
      'GET /bildirimler/ortada': () => json(200, ortada(satirlar)),
      'POST /bildirimler/11/onayla': () => { satirlar = satirlar.slice(1); return json(200, { id: 11, okundu: 'x', onaylandi: 'x' }); },
    });
    ac('/', <OrtadakiPencere />);
    const pencere = await screen.findByRole('dialog', { name: 'Kompresör bakımı' });
    expect(within(pencere).getByText('Uyarı · 1 / 2')).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: /Kapat/ })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Kompresör bakımı' })).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Okudum, anladım' }));
    expect(await screen.findByRole('dialog', { name: 'İkinci' })).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/bildirimler/11/onayla']);
  });

  it('onaysız olan Kapat ile kapanır ve okundu sayılır', async () => {
    let satirlar = [O({ onayIstenir: false, yayinTuru: 'duyuru', simge: 'calendar' })];
    const istekler = sunucuKur({
      'GET /bildirimler/ortada': () => json(200, ortada(satirlar)),
      'POST /bildirimler/11/okundu': () => { satirlar = []; return json(200, B({})); },
    });
    ac('/', <OrtadakiPencere />);
    const pencere = await screen.findByRole('dialog', { name: 'Kompresör bakımı' });
    expect(within(pencere).getByText('Duyuru')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/bildirimler/11/okundu']);
  });

  it('terminal ekranlarında Y3 sırasına kadar sorulmaz ve çıkmaz', async () => {
    const istekler = sunucuKur({ 'GET /bildirimler/ortada': () => json(200, ortada([O({})])) });
    ac('/uretim-terminali', <OrtadakiPencere />);
    await new Promise((r) => { setTimeout(r, 20); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(istekler).toEqual([]);
  });
});

describe('Merkez listesi', () => {
  it('onay isteyen duyuru gönderenle bekleyen iştedir; geri çekilen duyuru bilgide üstü çizilidir', async () => {
    const onayli: BekleyenIs = {
      anahtar: 'bildirim:21', bolum: 'onay', baslik: B({}).baslik, metin: null, yol: null, kaynakModul: 'bildirim', onem: 'uyari', sinif: 'bilgi', kademe: null, gecikmeGun: null,
      sonGun: null, gecikme: null, kokNeden: null, aksiyon: null, okunmamis: true, onayBekleyen: [21], son: B({}).olusturuldu, olaylar: [B({})],
    };
    sunucuKur({
      'GET /bildirimler/bekleyen': () => json(200, { isler: [onayli], toplam: 1 }),
      'GET /bildirimler/bilgi': () => json(200, liste([B({ id: 22, baslik: 'Geri çekilen', onayIstenir: false, yayin: { ...B({}).yayin!, geriCekildi: '2026-11-05T10:00:00+03:00' } })])),
    });
    ac('/bildirim-merkezi');
    expect(await screen.findByText('Uyarı · Deneme Yönetici')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Okudum, anladım: Kompresör bakımı' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Bilgin olsun' }));
    expect((await screen.findByText('Geri çekilen')).className).toContain('bm-geri');
    expect(screen.getByText(/geri çekildi/)).toBeTruthy();
  });
});

const HEDEF: BildirimYayinHedefleriCevabi = {
  roller: [{ id: 2, kod: 'operator', ad: 'Operatör' }, { id: 3, kod: 'kalite', ad: 'Kalite' }],
  istasyonlar: [{ id: 5, ad: 'Deneme torna' }],
  kisiler: [{ id: 8, ad: 'Deneme Operatör' }],
  herkesSayisi: 4,
};

describe('Hazırla ve Yayınlar', () => {
  // Menü maddesinin görünürlüğü Bildirim Merkezi ikinci menüsündedir (paylasilan/sayfalar/bildirim.ts); burada yalnız adres.
  it('işlemi olmayan adresi açsa da form gelmez', async () => {
    sunucuKur({ 'GET /oturum': oturum([]), 'GET /bildirimler/yayinlar/hedefler': () => json(200, HEDEF) });
    ac('/bildirim-merkezi/hazirla');
    expect(await screen.findByText(/Bu sekme için yetkiniz yok/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yayınla' })).toBeNull();
  });

  it('3456-2 a: yalnız okuma yetkisi olana "Yeni duyuru" çıkmaz', async () => {
    sunucuKur({
      'GET /oturum': oturum(['bildirim.yayin-oku']),
      'GET /bildirimler/yayinlar': () => json(200, { satirlar: [Y({ yazan: { id: 9, ad: 'Deneme Müdür' } })], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies BildirimYayinListeCevabi),
      'GET /bildirimler/yayinlar/3/alicilar': () => json(200, { yayinId: 3, satirlar: [] } satisfies BildirimYayinAlicilariCevabi),
    });
    ac('/bildirim-merkezi/yayinlar');
    expect(await screen.findByRole('table', { name: 'Duyurular' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni duyuru' })).toBeNull();
  });

  it('rol hedefli onaylı bildirim tekrar korumalı tek komutla yayınlanır', async () => {
    const istekler = sunucuKur({
      'GET /oturum': oturum(['bildirim.yayinla']),
      'GET /bildirimler/yayinlar/hedefler': () => json(200, HEDEF),
      'POST /bildirimler/yayinlar/yayinla': () => json(200, Y({})),
      'GET /bildirimler/yayinlar': () => json(200, { satirlar: [Y({})], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies BildirimYayinListeCevabi),
    });
    ac('/bildirim-merkezi/hazirla');
    const yayinla = await screen.findByRole('button', { name: 'Yayınla' });
    expect((yayinla as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Başlık/), { target: { value: 'Kompresör bakımı' } });
    fireEvent.click(screen.getByRole('radio', { name: 'wrench' }));
    fireEvent.click(screen.getByRole('radio', { name: /Rol/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Operatör' }));
    fireEvent.click(screen.getByRole('switch', { name: /onayı iste/ }));
    fireEvent.click(yayinla);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/bildirimler/yayinlar/yayinla')).toBe(true));
    const istek = istekler.find((i) => i.yol === '/bildirimler/yayinlar/yayinla');
    expect(istek?.govde).toEqual({
      tur: 'uyari', simge: 'wrench', baslik: 'Kompresör bakımı', metin: null, gorsel: null, hedef: { tur: 'rol', idler: [2] },
      ortada: true, onayIstenir: true, yayinZamani: null, bitis: null,
    });
    expect(istek?.basliklar['istek-kimligi']).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yeni duyuru' })).toBeNull());
    expect(await screen.findByRole('table', { name: 'Duyurular' })).toBeTruthy();
  });

  it('4814: Yayınlar yayın zamanına göre sunucuda dizilir; ikinci sayfadan birinciye döner', async () => {
    const istekler = sunucuKur({
      'GET /oturum': oturum(['bildirim.yayin-oku']),
      'GET /bildirimler/yayinlar': () => json(200, { satirlar: [Y({})], toplam: 120, sayfa: 1, sayfaBoyu: 50 } satisfies BildirimYayinListeCevabi),
    });
    ac('/bildirim-merkezi/yayinlar');
    const son = () => istekler.filter((i) => i.yol.startsWith('/bildirimler/yayinlar?')).at(-1)?.yol;
    fireEvent.click(await screen.findByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => expect(son()).toBe('/bildirimler/yayinlar?sayfa=2'));
    fireEvent.click(document.querySelector('[data-sutun="zaman"] .tc-tablo-sirala')!);
    await waitFor(() => expect(son()).toBe('/bildirimler/yayinlar?sayfa=1&sirala=zaman&yon=artan'));
  });

  it('Yayınlar okunma sayılarını ve kişi listesini verir; geri çekme yalnız kendi yayınında ve onayla', async () => {
    const istekler = sunucuKur({
      'GET /oturum': oturum(['bildirim.yayinla', 'bildirim.yayin-oku']),
      'GET /bildirimler/yayinlar': () => json(200, {
        satirlar: [Y({}), Y({ id: 4, baslik: 'Başkasının', yazan: { id: 9, ad: 'Deneme Müdür' } })], toplam: 2, sayfa: 1, sayfaBoyu: 50,
      } satisfies BildirimYayinListeCevabi),
      'GET /bildirimler/yayinlar/3/alicilar': () => json(200, {
        yayinId: 3,
        satirlar: [
          { kisi: { id: 8, ad: 'Deneme Operatör' }, okundu: '2026-11-05T09:05:00+03:00', onaylandi: '2026-11-05T09:06:00+03:00' },
          { kisi: { id: 10, ad: 'Deneme Ayarcı' }, okundu: null, onaylandi: null },
        ],
      } satisfies BildirimYayinAlicilariCevabi),
      'POST /bildirimler/yayinlar/3/geri-cek': () => json(200, Y({ geriCekildi: '2026-11-05T10:00:00+03:00' })),
    });
    ac('/bildirim-merkezi/yayinlar');
    expect((await screen.findAllByRole('progressbar', { name: 'Okudu yüzde 50' })).length).toBe(2);
    expect(screen.getAllByText('1 / 2').length).toBe(4);
    expect(await screen.findByText('Deneme Ayarcı')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bekliyor' }));
    expect(screen.queryByText('Deneme Operatör')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Geri çek: Başkasının' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Geri çek: Kompresör bakımı' }));
    const onay = await screen.findByRole('dialog', { name: 'Bildirim geri çekilsin mi?' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Geri çek' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/bildirimler/yayinlar/3/geri-cek')).toBe(true));
  });

  it('5237: CSV bütün duyuruları indirir', async () => {
    sunucuKur({
      'GET /oturum': oturum(['bildirim.yayin-oku']),
      'GET /bildirimler/yayinlar': (_g, yol) => json(200, sayfaVer(yol, 230, (i) => Y({ id: i, baslik: `ORN duyuru ${String(i)}` }))),
      'GET /bildirimler/yayinlar/1/alicilar': () => json(200, { yayinId: 1, satirlar: [] } satisfies BildirimYayinAlicilariCevabi),
    });
    ac('/bildirim-merkezi/yayinlar');
    await screen.findAllByText('ORN duyuru 1');
    const satirlar = await csvSatirlari('duyurular');
    expect(satirlar).toHaveLength(230);
    expect(satirlar.at(-1)).toContain('ORN duyuru 230');
  });
});
