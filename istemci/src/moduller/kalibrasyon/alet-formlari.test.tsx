import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Tur } from '#paylasilan/sozlesme/kalibrasyon.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AletFormu, KalibrasyonFormu, type AletDuzenlemesi } from './alet-formlari.tsx';
import { kalibrasyonHatalari } from './alet-formu-ozeti.ts';
import { gunOncesi } from './gosterim.ts';

// 5502 D16: "Alet ekle" ve "Kalibrasyon kaydet". Kabul satırları 15 ve 21-25 (Test'in plan bakışı). Veri uydurmadır; yalnız Date sahtedir.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-03-04T10:00:00+03:00')); Element.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const TURLER: Tur[] = [{ id: 1, ad: 'ORN Mikrometre', aktif: true, aletSayisi: 0, surum: 1 }, { id: 3, ad: 'ORN Eski', aktif: false, aletSayisi: 0, surum: 1 }];
const ALET: AletDuzenlemesi = { id: 1, no: 'ORN-1', turId: 3, ad: null, olcmeAraligi: null, yer: null, periyotGun: 365, surum: 2 };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function ac(ekran: (kapat: () => void) => ReactNode, cevap: () => Response = () => json(200, {})) {
  const gidenler: { govde: Record<string, unknown>; kimlik: string | null }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_: string, i?: RequestInit) => { gidenler.push({ govde: JSON.parse(String(i?.body)) as Record<string, unknown>, kimlik: new Headers(i?.headers).get('istek-kimligi') }); return cevap(); }));
  const kapat = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><BildirimSaglayici>{ekran(kapat)}</BildirimSaglayici></QueryClientProvider>);
  const p = within(screen.getByRole('dialog'));
  return {
    p, gidenler, kapat, yaz: (ad: RegExp, value: string) => { fireEvent.change(p.getByLabelText(ad), { target: { value } }); },
    kaydet: () => { fireEvent.click(p.getByRole('button', { name: /^(Kaydet|Yine de kaydet)/ })); }, form: () => p.getByRole('button', { name: /^(Kaydet|Yine de kaydet)/ }).closest('form')!,
  };
}
const kalibrasyon = (cevap?: () => Response) => ac((kapat) => <KalibrasyonFormu aletId={1} aletNo="ORN-1" kayitlar={[]} kapat={kapat} />, cevap);
const alet = (a: AletDuzenlemesi | null, cevap?: () => Response, turler = TURLER) => ac((kapat) => <AletFormu alet={a} turler={turler} kapat={kapat} />, cevap);
const gec = (ms: number) => { vi.setSystemTime(Date.now() + ms); };

describe('Alet ekle (5502)', () => {
  it('21: boş no ve tür ile sınır dışı periyot birlikte alanında durur, istek gitmez', () => {
    const { p, gidenler, yaz, kaydet } = alet(null);
    for (const periyot of ['abc', '0', '3651', '-5', '1,5']) {
      yaz(/^Kalibrasyon periyodu/, periyot);
      kaydet();
      expect(p.getByText('Periyot 1 ile 3650 gün arasında tam sayı olmalı.')).toBeTruthy();
    }
    expect(p.getByText('Alet numarası zorunlu.')).toBeTruthy();
    expect(p.getByText('Tür seçin.')).toBeTruthy();
    expect(gidenler).toEqual([]);
  });

  it('10: kendi pasif türü korunur, listeden silinmiş tür gitmez', async () => {
    const { gidenler, kaydet } = alet(ALET);
    kaydet();
    await waitFor(() => { expect(gidenler.map((g) => g.govde['turId'])).toEqual([3]); });
    cleanup();
    const b = alet(ALET, undefined, TURLER.slice(0, 1));
    b.kaydet();
    expect(b.p.getByText('Tür seçin.')).toBeTruthy();
    expect(b.gidenler).toEqual([]);
  });

  it('22: uyarı yalnız kalibrasyon değerine bağlıdır; kutu kapanınca uyarı ve düğme adı eski hâline döner, yazılan ilk kayıt gitmez', async () => {
    const { p, gidenler, yaz, kaydet } = alet(null);
    const ilk = () => p.getByLabelText('İlk kalibrasyon kaydını da ekle');
    yaz(/^Alet no/, 'ORN-9'); yaz(/^Tür/, '1');
    fireEvent.click(ilk());
    yaz(/^Sonuç/, 'uygun');
    kaydet();
    expect(p.getByText('Sertifika numarası boş; varsa yazın.')).toBeTruthy();
    yaz(/^Ad/, 'ORN kumpas');
    expect(p.getByRole('button', { name: 'Yine de kaydet' })).toBeTruthy();
    fireEvent.click(ilk());
    expect(p.queryByText('Sertifika numarası boş; varsa yazın.')).toBeNull();
    // Yeniden açılınca uyarı baştan gösterilir; görülmeden onaylanmış sayılmaz.
    fireEvent.click(ilk());
    expect(p.queryByRole('button', { name: 'Yine de kaydet' })).toBeNull();
    fireEvent.click(ilk());
    gec(1000);
    kaydet();
    await waitFor(() => { expect(gidenler).toHaveLength(1); });
    expect(gidenler[0]!.govde).not.toHaveProperty('ilkKalibrasyon');
  });

  it('14: cevapsız denemeden sonra gelen "bu no var" reddi aletin yazılmış olabileceğini de söyler', async () => {
    let n = 0;
    const { p, yaz, kaydet } = alet(null, () => (++n === 1 ? json(504, { kod: 'HATA', mesaj: 'ORN' }) : json(409, { kod: 'CAKISMA', mesaj: 'ORN no kullanılıyor.' })));
    yaz(/^Alet no/, 'ORN-9'); yaz(/^Tür/, '1');
    kaydet();
    expect(await p.findByText('Cevap gelmedi, kayıt yazılmış olabilir. Aletler listesine bakın; yoksa yeniden kaydedin.')).toBeTruthy();
    kaydet();
    expect(await p.findByText('ORN no kullanılıyor. Önceki denemenin cevabı gelmemişti; kayıt yazılmış olabilir, aletler listesine bakın.')).toBeTruthy();
  });
});

describe('Kalibrasyon kaydet (5502)', () => {
  it('7: sonuç seçili gelmez; "Uygunsuz" alanda ve özette kullanım dışı kalacağını yazar', () => {
    const { p, gidenler, yaz, kaydet } = kalibrasyon();
    kaydet();
    expect(p.getByText('Kalibrasyon sonucunu seçin.')).toBeTruthy();
    expect(gidenler).toEqual([]);
    yaz(/^Sonuç/, 'uygunsuz');
    expect(p.getByText('Uygunsuz sonuç aleti kullanım dışı bırakır.')).toBeTruthy();
    expect(within(p.getByRole('complementary', { name: 'Özet' })).getByText('Alet kullanım dışı kalır.')).toBeTruthy();
  });

  it('15, 23: uyarı 600 ms içindeki basışla ve basılı tutulan Ctrl+Enter ile geçilmez; sonraki iki basış tek kayıt yazar', async () => {
    const { p, gidenler, kapat, yaz, form } = kalibrasyon();
    yaz(/^Sonuç/, 'uygun');
    const kutu = p.getByLabelText(/^Sertifika no/);
    const tus = (repeat = false) => { fireEvent.keyDown(kutu, { key: 'Enter', ctrlKey: true, repeat }); };
    tus();
    expect(p.getByText('Sertifika numarası boş; varsa yazın.')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Yine de kaydet' }));
    gec(1000);
    tus(true);
    await new Promise((r) => { setTimeout(r, 30); });
    expect(gidenler).toEqual([]);
    // Tek act: ikinci basış, bekleme durumu çizilmeden gelir.
    act(() => { for (let i = 0; i < 2; i += 1) form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(gidenler).toHaveLength(1);
  });

  it('24: cevapsız denemeden sonra değeri değişen kayıt aynı kimlikle gider; ret yazılmış olabileceğini söyler', async () => {
    let dussun = true;
    const { p, gidenler, yaz, kaydet } = kalibrasyon(() => (dussun ? json(504, { kod: 'HATA', mesaj: 'ORN' }) : json(409, { kod: 'CAKISMA', mesaj: 'Bu istek kimliği başka bir istekte kullanılmış.' })));
    yaz(/^Sonuç/, 'uygun'); yaz(/^Sertifika no/, 'ORN-S');
    kaydet();
    expect(await p.findByText(/^Cevap gelmedi, kayıt yazılmış olabilir\. Aletin kayıtlarına bakın/, undefined, { timeout: 15_000 })).toBeTruthy();
    dussun = false;
    yaz(/^Sonuç/, 'uygunsuz');
    kaydet();
    expect(await p.findByText(/kullanılmış\. Önceki denemenin cevabı gelmemişti; kayıt yazılmış olabilir, aletin kayıtlarına bakın\.$/)).toBeTruthy();
    expect(new Set(gidenler.map((g) => g.kimlik)).size).toBe(1);
    expect(gidenler[0]!.kimlik).toBeTruthy();
  }, 30_000);

  it('25: ileri ve on yıldan eski tarih alanında durur; boş tarih özette bugün ve yazılmadı yazar', () => {
    const { p, gidenler, yaz, kaydet } = kalibrasyon();
    expect(p.getByRole('complementary', { name: 'Özet' }).textContent).toContain('Tarihyazılmadıbugün');
    yaz(/^Sonuç/, 'uygun'); yaz(/^Sertifika no/, 'ORN-S');
    for (const [tarih, ileti] of [['2026-03-05', 'İleri tarih yazılmaz.'], ['2001-01-01', '10 yıldan eski tarih yazılmaz.']] as const) {
      yaz(/^Tarih/, tarih);
      kaydet();
      expect(p.getByText(ileti)).toBeTruthy();
    }
    expect(gidenler).toEqual([]);
    const bugun = tesisGunu(Date.now()), d = { sonuc: 'uygun' as const, sertifikaNo: '', aciklama: '' };
    expect([bugun, gunOncesi(bugun, 3650), ''].map((tarih) => kalibrasyonHatalari({ ...d, tarih }, bugun))).toEqual([{}, {}, {}]);
    expect(kalibrasyonHatalari({ ...d, tarih: gunOncesi(bugun, 3651) }, bugun)).toEqual({ tarih: '10 yıldan eski tarih yazılmaz.' });
  });
});
