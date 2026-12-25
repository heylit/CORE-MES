import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Bildirim } from '#paylasilan/sozlesme/bildirim.ts';
import type { BekleyenIs, BekleyenSayacCevabi } from '#paylasilan/sozlesme/bildirim-is.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { gorunenUstEylemler } from '../../../ortak/rota/ust-eylemler.ts';
import { rotalar } from '../rotalar.tsx';
import { ustEylemler } from '../ust-eylem.tsx';
import { arsivlenirMi } from './Isler.tsx';

const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string }
type Cevaplar = Record<string, (yol: string) => Response>;
function Adres() {
  const { pathname, search } = useLocation();
  return <output data-testid="adres">{pathname + search}</output>;
}
function ac(adres: string, cevaplar: Cevaplar, ek?: React.ReactNode): Istek[] {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (tam: string, secenek?: RequestInit) => {
    const yol = tam.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yontem, yol });
    const isle = cevaplar[`${yontem} ${yol.split('?')[0] ?? ''}`];
    return isle ? isle(yol) : yontem === 'POST' ? json(200, {}) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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
  return istekler;
}

const B = (id: number, ek: Partial<Bildirim> = {}): Bildirim => ({
  id, tur: 'istasyonlar.makine-durdu', onem: 'bilgi', baslik: `ORN-Bilgi ${String(id)}`, metin: null, yol: null, kaynakModul: 'istasyonlar', tekrarSayisi: 1,
  olusturuldu: '2026-03-04T09:00:00+03:00', okundu: null, arsivlendi: null, onayIstenir: false, onaylandi: null, sinif: 'bilgi', yapildi: null, yayin: null, ...ek,
});
const IS = (anahtar: string, ek: Partial<BekleyenIs> = {}): BekleyenIs => ({
  anahtar, bolum: 'diger', baslik: `ORN-İş ${anahtar}`, metin: null, yol: `/ornek/${anahtar}`, kaynakModul: 'satin-alma', onem: 'bilgi', sinif: 'gorev', kademe: null,
  gecikmeGun: null, sonGun: null, gecikme: null, kokNeden: null, aksiyon: null, okunmamis: false, onayBekleyen: [], son: '2026-03-04T09:00:00+03:00', olaylar: [], ...ek,
});
const gorev = (id: number, ek: Partial<Bildirim> = {}) => B(id, { sinif: 'gorev', kaynakModul: 'satin-alma', ...ek });
const GECIKEN = IS('g', {
  bolum: 'gecikti', metin: 'ORN-TLP-1 · Neden aldın: Kaydı sen açtığın için.', kademe: 4, gecikmeGun: 3, sonGun: '2026-02-27', okunmamis: true,
  gecikme: { kaynak: 'satin-alma.talep-onay', kayit: '1' }, olaylar: [gorev(12), gorev(11, { okundu: '2026-03-01T09:00:00+03:00' })],
});
const ONAY = IS('o', { bolum: 'onay', sinif: 'bilgi', yol: null, onayBekleyen: [31], okunmamis: true, olaylar: [B(31, { onayIstenir: true })] });

const sayac = (ek: Partial<BekleyenSayacCevabi> = {}) => () => json(200, { bekleyenIs: 0, okunmamisBilgi: 0, acil: false, ...ek });
const bekleyen = (isler: BekleyenIs[], toplam = isler.length) => () => json(200, { isler, toplam });
const liste = (satirlar: Bildirim[], toplam = satirlar.length, sayfaBoyu = 100) => () => json(200, { satirlar, toplam, sayfa: 1, sayfaBoyu });
const merkez = (isler: BekleyenIs[], bilgiler: Bildirim[] = [], s: Partial<BekleyenSayacCevabi> = {}): Cevaplar => ({
  'GET /bildirimler/bekleyen': bekleyen(isler), 'GET /bildirimler/bekleyen/sayac': sayac({ bekleyenIs: isler.length, ...s }), 'GET /bildirimler/bilgi': liste(bilgiler),
});
const gonderilen = (l: Istek[]) => l.filter((i) => i.yontem === 'POST').map((i) => i.yol);

describe('Bildirim Merkezi: Senden bekleyen (4875 a)', () => {
  it.each([true, false])('sekmedeki sayı zilin kuralına uyar: kırmızı yalnız acil varken (acil=%s)', async (acil) => {
    ac('/bildirim-merkezi', merkez([IS('d')], [], { acil }));
    await screen.findByText('ORN-İş d');
    await waitFor(() => expect(document.querySelector('.bm-ust')?.hasAttribute('data-acil')).toBe(acil));
  });

  it('EKR-1: süren gecikme, "Okudum, anladım" bekleyen iş ve bildirimi olmayan iş arşive kalkmaz', () => {
    expect([GECIKEN, ONAY, IS('d'), IS('d', { olaylar: [gorev(1)] })].map(arsivlenirMi)).toEqual([false, false, false, true]);
  });

  it('nedeni yazılmış gecikmede neden ve yapılan iş görünür; darda kesilen metnin tamamı ipucundadır', async () => {
    ac('/bildirim-merkezi', merkez([{ ...GECIKEN, kokNeden: 'makine', aksiyon: 'ORN-Yedek takım istendi' }]));
    const neden = (await screen.findByText('Makine arızası, takım ya da aparat')).closest('button');
    expect(neden?.title).toBe('Makine arızası, takım ya da aparat: ORN-Yedek takım istendi');
    expect(screen.queryByText('Nedeni yaz')).toBeNull();
  });

  it('işler dört bölümde sırayla durur; bir iş bütün bildirimleriyle tek satırdır, sekmede iş sayısı yazar', async () => {
    ac('/bildirim-merkezi', merkez([GECIKEN, IS('y', { bolum: 'yaklasiyor', sonGun: '2026-03-06' }), ONAY, IS('d')]));
    await screen.findByText('ORN-İş g');
    expect(screen.getAllByRole('region').map((b) => b.getAttribute('aria-label')).filter((ad) => ad !== 'Bildirimler')).toEqual(['Gecikti', 'Son günü yaklaşıyor', 'Okuyup onaylaman gerekenler', 'Diğer işler']);
    expect(within(screen.getByRole('region', { name: 'Gecikti' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('3 iş günü gecikti')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Senden bekleyen/ }).textContent).toContain('4');
  });

  it('"Neden aldın" cümlesi satırda değil ayrıntıdadır; ayrıntı bildirimleri, Okundu yap ve Arşive kaldır düğmelerini açar', async () => {
    const is = IS('d', { metin: 'ORN-TLP-2 · Neden aldın: Kaydı sen açtığın için.', okunmamis: true, olaylar: [gorev(22), gorev(21, { okundu: '2026-03-01T09:00:00+03:00' })] });
    const istekler = ac('/bildirim-merkezi', merkez([is]));
    await screen.findByText('ORN-TLP-2');
    expect(screen.queryByText(/Neden aldın/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^2 bildirim: ORN-İş d/ }));
    expect(screen.getByText(/Neden aldın: Kaydı sen açtığın için\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Okundu yap' }));
    await waitFor(() => expect(gonderilen(istekler)).toEqual(['/bildirimler/22/okundu']));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Arşive kaldır' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Arşive kaldır' }));
    await waitFor(() => expect(gonderilen(istekler).slice(1)).toEqual(['/bildirimler/22/arsivle', '/bildirimler/21/arsivle']));
  });

  it('süren gecikmenin ayrıntısında Arşive kaldır yoktur; "Nedeni yaz" gecikme kaydını açar', async () => {
    const istekler = ac('/bildirim-merkezi', merkez([GECIKEN]));
    fireEvent.click(await screen.findByRole('button', { name: /^2 bildirim: ORN-İş g/ }));
    expect(screen.getByRole('button', { name: 'Okundu yap' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Arşive kaldır' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Nedeni yaz: ORN-İş g/ }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/bildirim-kademe/gecikme?kaynak=satin-alma.talep-onay&kayit=1')).toBe(true);
  });

  it('satıra basınca işin okunmamış bildirimleri okundu olur ve kayıt açılır', async () => {
    const istekler = ac('/bildirim-merkezi', merkez([GECIKEN]));
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-İş g, ORN-TLP-1, okunmamış' }));
    await waitFor(() => expect(gonderilen(istekler)).toEqual(['/bildirimler/12/okundu']));
    expect(screen.getByTestId('adres').textContent).toBe('/ornek/g');
  });

  it('"Okudum, anladım" onay bekleyen bildirimi onaylar; görev satırında da görünür', async () => {
    const istekler = ac('/bildirim-merkezi', merkez([IS('d', { onayBekleyen: [41], olaylar: [gorev(42), gorev(41, { onayIstenir: true })] })]));
    fireEvent.click(await screen.findByRole('button', { name: 'Okudum, anladım: ORN-İş d' }));
    await waitFor(() => expect(gonderilen(istekler)).toEqual(['/bildirimler/41/onayla']));
  });

  it('bölümde ilk on iş görünür, kalanı sayısıyla açılır', async () => {
    ac('/bildirim-merkezi', merkez(Array.from({ length: 13 }, (_, i) => IS(String(i)))));
    await screen.findByText('ORN-İş 0');
    expect(screen.queryByText('ORN-İş 10')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '3 tane daha göster' }));
    expect(screen.getByText('ORN-İş 12')).toBeTruthy();
  });

  it('Göster süzer ve adrese yazılır; uyan iş yoksa söylenir; iş yokken yeni bilgiye götürür', async () => {
    ac('/bildirim-merkezi', merkez([GECIKEN, IS('d')]));
    await screen.findByText('ORN-İş d');
    fireEvent.change(screen.getByLabelText('Göster'), { target: { value: 'gecikti' } });
    expect(screen.queryByText('ORN-İş d')).toBeNull();
    expect(screen.getByTestId('adres').textContent).toBe('/bildirim-merkezi?goster=gecikti');
    fireEvent.change(screen.getByLabelText('Göster'), { target: { value: 'hatirlatma' } });
    expect(screen.getByText('Bu süzgece uyan iş yok.')).toBeTruthy();
    cleanup();
    ac('/bildirim-merkezi', merkez([], [B(1)], { okunmamisBilgi: 2 }));
    fireEvent.click(await screen.findByRole('button', { name: '2 yeni bilgiye bak' }));
    expect(await screen.findByText('ORN-Bilgi 1')).toBeTruthy();
  });

  it('sınırda kesilen liste kalan iş sayısını söyler', async () => {
    ac('/bildirim-merkezi', { ...merkez([]), 'GET /bildirimler/bekleyen': bekleyen([IS('d')], 4) });
    expect(await screen.findByText('En acil 1 iş gösteriliyor; 3 iş daha var.')).toBeTruthy();
  });

  it('toplu arşiv: onay bekleyen ve süren gecikme gönderilmez, nedeni yazılır; kutular yalnız Seç ile çıkar', async () => {
    const istekler = ac('/bildirim-merkezi', merkez([GECIKEN, ONAY, IS('d', { olaylar: [gorev(22), gorev(21)] })]));
    await screen.findByText('ORN-İş d');
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Seç' }));
    const cubuk = screen.getByRole('toolbar', { name: 'Seçili bildirimler' });
    expect((within(cubuk).getByRole('button', { name: 'Arşive kaldır' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seç: ORN-İş d' }));
    expect(within(cubuk).getByText('2 bildirim seçili')).toBeTruthy();
    fireEvent.click(within(cubuk).getByRole('checkbox', { name: 'Tümünü seç' }));
    expect(within(cubuk).getByText('5 bildirim seçili')).toBeTruthy();
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Arşive kaldır' }));
    expect(await screen.findByText(/2 bildirim arşive kaldırıldı\. 1 bildirim onay beklediği için kaldırılmadı.*2 bildirim gecikmesi süren işin olduğu için kaldırılmadı\./)).toBeTruthy();
    expect(gonderilen(istekler)).toEqual(['/bildirimler/22/arsivle', '/bildirimler/21/arsivle']);
    expect(screen.queryByRole('toolbar')).toBeNull();
  });
});

describe('Bildirim Merkezi: Bilgin olsun ve Geçmiş (4875 a)', () => {
  it('bilgi günlere ayrılır; aynı gün aynı türden üç kayıt tek satırda toplanır, iki kayıt ve duyuru toplanmaz', async () => {
    const dun = '2026-03-03T09:00:00+03:00';
    ac('/bildirim-merkezi?sekme=bilgi', merkez([], [B(1), B(2), B(3), B(4, { olusturuldu: dun }), B(5, { olusturuldu: dun }), B(6, { olusturuldu: '2026-01-10T09:00:00+03:00' })]));
    const bugun = await screen.findByRole('region', { name: 'Bugün' });
    expect(within(bugun).getAllByRole('listitem')).toHaveLength(1);
    expect(within(screen.getByRole('region', { name: 'Dün' })).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('region', { name: 'Daha önce' })).toBeTruthy();
    fireEvent.click(within(bugun).getByRole('button', { name: /3 kayıt/ }));
    expect(within(bugun).getByText('ORN-Bilgi 3')).toBeTruthy();
    cleanup();
    const yayin = { id: 1, tur: 'duyuru', simge: 'bell', gonderen: 'ORN Gönderen', gorselVar: false, geriCekildi: null } satisfies Bildirim['yayin'];
    ac('/bildirim-merkezi?sekme=bilgi', merkez([], [B(7, { tur: 'bildirim.yayin', yayin }), B(8, { tur: 'bildirim.yayin', yayin }), B(9, { tur: 'bildirim.yayin', yayin })]));
    expect(within(await screen.findByRole('region', { name: 'Bugün' })).getAllByRole('listitem')).toHaveLength(3);
  });

  it('"Tümünü okundu yap" yalnız bilgiyi okur; bekleyen sekmesinde yoktur; süzgeç sunucuya gider', async () => {
    const istekler = ac('/bildirim-merkezi', merkez([IS('d')], [B(1)], { okunmamisBilgi: 1 }));
    await screen.findByText('ORN-İş d');
    expect(screen.queryByRole('button', { name: 'Tümünü okundu yap' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Bilgin olsun · 1' }));
    await screen.findByText('ORN-Bilgi 1');
    fireEvent.click(screen.getByRole('button', { name: 'Tümünü okundu yap' }));
    await waitFor(() => expect(gonderilen(istekler)).toEqual(['/bildirimler/bilgi/tumunu-okundu']));
    fireEvent.change(screen.getByLabelText('Göster'), { target: { value: 'duyuru' } });
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/bildirimler/bilgi?') && i.yol.includes('goster=duyuru'))).toBe(true));
  });

  it('Geçmiş yapılanları gösterir; arşivde yapılmamış görev "İş bitmedi" etiketlidir', async () => {
    const yapilan = gorev(1, { baslik: 'ORN-Yapılan', yapildi: '2026-03-04T09:30:00+03:00' });
    ac('/bildirim-merkezi?sekme=gecmis', {
      ...merkez([]), 'GET /bildirimler': (yol) => (yol.includes('durum=arsiv') ? liste([gorev(2, { baslik: 'ORN-Kaldırılan' }), B(3)]) : liste([yapilan]))(),
    });
    const satir = async (ad: string) => within((await screen.findByText(ad)).closest('li') as HTMLElement);
    expect((await satir('ORN-Yapılan')).getByText('Yapıldı')).toBeTruthy();
    expect(screen.getByText('Yapıldı').closest('li')?.hasAttribute('data-yapildi')).toBe(true);
    fireEvent.change(screen.getByLabelText('Göster'), { target: { value: 'arsiv' } });
    expect((await satir('ORN-Kaldırılan')).getByText('İş bitmedi')).toBeTruthy();
    expect((await satir('ORN-Bilgi 3')).queryByText(/İş bitmedi|Yapıldı/)).toBeNull();
    expect(document.querySelectorAll('[data-yapildi]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Arşive kaldır/ })).toBeNull();
  });

  it('eski adresler karşılığına gider', async () => {
    for (const [eski, yeni] of [
      ['/bildirim-merkezi?durum=onay-bekleyen', '?goster=onay'], ['/bildirim-merkezi?durum=duyuru', '?sekme=bilgi&goster=duyuru'], ['/bildirim-merkezi?durum=yapildi', '?sekme=gecmis'],
      ['/bildirim-merkezi?durum=bozuk', ''], ['/bildirim-merkezi/arsiv', '?sekme=gecmis&goster=arsiv'], ['/bildirim-merkezi/gecikenlerim', '?goster=gecikti'],
    ] as const) {
      ac(eski, merkez([]));
      await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe(`/bildirim-merkezi${yeni}`));
      cleanup();
    }
  });
});

describe('Bildirim zili (4875 a)', () => {
  const Zil = () => { const [eylem] = gorunenUstEylemler(ustEylemler, []); if (!eylem) throw new Error('zil yok'); return <eylem.dugme />; };

  it('sayı bekleyen iştir; acil kırmızıdır; iş yokken yeni bilgi yalnız noktadır', async () => {
    ac('/', merkez([], [], { bekleyenIs: 7, okunmamisBilgi: 3, acil: true }), <Zil />);
    const zil = await screen.findByRole('button', { name: 'Bildirimler, senden bekleyen 7 iş, 3 yeni bilgi' });
    expect(zil.querySelector('.tc-bildirim-sayac-acil')?.textContent).toBe('7');
    cleanup();
    ac('/', merkez([], [], { okunmamisBilgi: 3 }), <Zil />);
    const nokta = await screen.findByRole('button', { name: 'Bildirimler, 3 yeni bilgi' });
    expect(nokta.querySelector('.tc-bildirim-sayac')).toBeNull();
    expect(nokta.querySelector('.bm-zil-nokta')).toBeTruthy();
  });

  it('çekmece bekleyen işle açılır; satır kaydı açar ve çekmeceyi kapatır', async () => {
    ac('/', merkez([GECIKEN]), <Zil />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bildirimler, senden bekleyen 1 iş' }));
    const c = await screen.findByRole('dialog', { name: 'Bildirimler' });
    fireEvent.click(await within(c).findByRole('button', { name: /^ORN-İş g/ }));
    expect(screen.getByTestId('adres').textContent).toBe('/ornek/g');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('bekleyen iş yoksa Bilgin olsun açılır; "Hepsini gör" aynı sekmeye gider', async () => {
    ac('/', merkez([], [B(1)], { okunmamisBilgi: 1 }), <Zil />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bildirimler, 1 yeni bilgi' }));
    expect(await screen.findByText('ORN-Bilgi 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hepsini gör' }));
    expect(screen.getByTestId('adres').textContent).toBe('/bildirim-merkezi?sekme=bilgi');
  });

  it('çekmecedeki "Nedeni yaz" çekmeceyi kapatıp gecikme kaydını açar', async () => {
    const istekler = ac('/', merkez([GECIKEN]), <Zil />);
    fireEvent.click(await screen.findByRole('button', { name: /^Bildirimler, senden/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Nedeni yaz/ }));
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/bildirim-kademe/gecikme?'))).toBe(true));
    expect(screen.queryByRole('dialog', { name: 'Bildirimler' })).toBeNull();
  });
});
