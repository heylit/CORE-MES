import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { SAYFALAR, type Sayfa } from '#paylasilan/sayfalar.ts';
import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import { GenelArama } from '../../ortak/arayuz/GenelArama.tsx';
import { aramaKaynaklari } from '../../ortak/rota/arama-kaynaklari.ts';
import { aramaKaynaklariniTopla } from '../../ortak/rota/arama-yeri.ts';
import { ayarKaynagi } from './arama-kaynagi.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const KDV: Ayar = { anahtar: 'logo.kdv-orani', baslik: 'Deneme vergi oranı', aciklama: 'Kart açıklaması.', tur: 'sayi', deger: 20, enAz: 0, enCok: 100, ondalik: 2 };
const ADRES: Ayar = { anahtar: 'kabuk.kurum-adi', baslik: 'Deneme kurum adı', aciklama: 'Menüde görünen ad.', tur: 'metin', deger: 'ORNGIZLI Makina', enUzun: 60 };
const AYARLAR_SAYFASI = SAYFALAR.filter((s) => s.yol === '/ayarlar') as readonly Sayfa[];

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(ayarlar: () => Response | Promise<Response>) {
  const istek = { sayi: 0 };
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    if (adres === '/api/ayarlar') { istek.sayi += 1; return ayarlar(); }
    return json(200, { sonuclar: [], eksik: [] });
  }));
  return istek;
}
function Konum() { const k = useLocation(); return <output>{k.pathname + k.search}</output>; }
function ciz(islemler: string[], sayfalar = AYARLAR_SAYFASI) {
  const kaynaklar = [ayarKaynagi([])];
  render(<MemoryRouter><GenelArama sayfalar={sayfalar} menuler={[]} islemler={islemler} kaynaklar={kaynaklar} /><Konum /></MemoryRouter>);
}
const kutu = () => screen.getByRole('combobox');
const yaz = (metin: string) => { fireEvent.focus(kutu()); fireEvent.change(kutu(), { target: { value: metin } }); };
const bulunan = () => screen.queryAllByRole('option').map((o) => o.getAttribute('aria-label'));

describe('Ctrl K: Sistem Ayarları kaynağı', () => {
  it('uygulamada kayıtlıdır; sayfası olmayan ya da hazırlamayan kaynak açılışta söylenir', () => {
    expect(aramaKaynaklari.map((k) => k.sayfa)).toContain('/ayarlar');
    expect(() => aramaKaynaklariniTopla({ 'a.ts': { aramaKaynagi: { sayfa: '/yok', hazirla: () => ({}) } } })).toThrow(/sayfası yok: \/yok \(a\.ts\)/);
    expect(() => aramaKaynaklariniTopla({ 'a.ts': {} })).toThrow(/kaynağı vermiyor.*a\.ts/);
  });

  it('konu hemen, ayar liste gelince çıkar; seçilen ayarın adresi açılır, değer aranınca sonuç yoktur', async () => {
    let ver: (c: Response) => void = () => undefined;
    sunucuKur(() => new Promise((c) => { ver = c; }));
    ciz(['ayarlar.yaz']);
    yaz('müzik');
    expect(bulunan()).toEqual(['Firma ve görünüm › Giriş ekranı sesi Sistem Ayarları']);
    yaz('deneme vergi');
    expect(bulunan()).toEqual([]);
    ver(json(200, { ayarlar: [KDV, ADRES] }));
    await waitFor(() => { expect(bulunan()).toEqual(['Logo (muhasebe) › Deneme vergi oranı Sistem Ayarları']); });
    yaz('orngizli');
    expect(bulunan()).toEqual([]);
    yaz('deneme vergi');
    fireEvent.click(screen.getByRole('option'));
    expect(screen.getByRole('status').textContent).toBe('/ayarlar?ayar=logo.kdv-orani');
  });

  it('liste bir kez istenir; düşerse konular yine bulunur, hata yazılmaz ve sonraki aramada yeniden denenir', async () => {
    let dussun = true;
    const istek = sunucuKur(() => (dussun ? json(500, { kod: 'BEKLENMEDIK', mesaj: 'Deneme hatası.' }) : json(200, { ayarlar: [KDV] })));
    ciz(['ayarlar.yaz']);
    yaz('müzik');
    await waitFor(() => { expect(istek.sayi).toBe(1); });
    expect(bulunan()).toEqual(['Firma ve görünüm › Giriş ekranı sesi Sistem Ayarları']);
    expect(screen.queryByText(/Deneme hatası/)).toBeNull();
    dussun = false;
    await waitFor(() => {
      fireEvent.keyDown(kutu(), { key: 'Escape' });
      yaz('deneme vergi');
      expect(bulunan()).toEqual(['Logo (muhasebe) › Deneme vergi oranı Sistem Ayarları']);
    });
    for (const s of ['yedek', 'kdv']) { fireEvent.keyDown(kutu(), { key: 'Escape' }); yaz(s); }
    expect(istek.sayi).toBe(2);
  });

  it('`ayarlar.yaz` yoksa liste istenmez, yalnız görebildiği konu çıkar; sayfayı görmeyene hiçbir şey çıkmaz', async () => {
    const istek = sunucuKur(() => json(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' }));
    ciz(['ayarlar.yedek-indir']);
    yaz('yedek');
    expect(bulunan()).toEqual(['Bakım › Yedekler Sistem Ayarları']);
    yaz('müzik');
    expect(bulunan()).toEqual([]);
    cleanup();
    ciz(['ayarlar.yaz'], []);
    yaz('müzik');
    expect(bulunan()).toEqual([]);
    expect(istek.sayi).toBe(0);
  });
});
