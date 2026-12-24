import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { BelgeAyrintisi, MalzemeBelgeleriCevabi, Revizyon } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '../../ortak/veri/api.ts';
import { BelgeSayfasi } from './BelgeSayfasi.tsx';
import { ResimPaneli, malzemeBelgesiYukle } from './ResimPaneli.tsx';

vi.mock('./goruntu/onizleme.ts', () => ({ onizlemeKareleri: () => Promise.resolve([]) }));
vi.mock('./goruntu/Goruntuleyici.tsx', () => ({ default: () => <p>Görüntü</p> }));

// 4952: değişiklik emrinde olmayan teknik resim. Sunucu ilk isteği yazmadan reddeder; kişi sürdürürse istek onayla ve yeni kimlikle yinelenir.
const UYARI = {
  kod: 'ONAY_GEREKLI', mesaj: 'Bu revizyon değişiklik emrinde yok.',
  ayrinti: { neden: 'emirsiz-yururluk', kip: 'uyar', tur: 'teknik-resim', malzemeler: [{ malzemeId: 41, kod: 'ORN-41', ad: null }], musteriOnayi: [] },
};
const REV: Revizyon = {
  id: 71, sira: 1, harf: 'A', durum: 'yayinda', ozet: 'a'.repeat(64), dosyaAdi: 'orn-a.pdf', dosyaTuru: 'pdf', boyut: 1024, not: null, yukleyenAd: 'Deneme Teknik',
  yuklendi: '2026-09-01T08:00:00.000Z', yayinlayanAd: 'Deneme Şef', yayinlandi: '2026-09-02T08:00:00.000Z', onizlemeKareSayisi: 0, antetRev: '00', revKodu: '00',
};
const BELGE = { id: 7, ad: 'Deneme flanş', tur: 'teknik-resim' as const, resimNo: null, surum: 3 };
const BELGELER: MalzemeBelgeleriCevabi = {
  belgeler: [{ ...BELGE, kapak: false, revizyonlar: [REV] }],
  oneriler: [{ ...BELGE, id: 9, ad: 'Deneme öneri', surum: 2 } as MalzemeBelgeleriCevabi['oneriler'][number]], kucukResim: null, kartRevizyon: '00',
};
const AYRINTI: BelgeAyrintisi = {
  ...BELGE, aciklama: null, aktif: true, olusturanAd: 'Deneme Teknik', olusturuldu: REV.yuklendi, guncellendi: REV.yuklendi,
  revizyonlar: [{ ...REV, id: 72, sira: 2, harf: 'B', durum: 'taslak', revKodu: '01', antetRev: '01', yayinlayanAd: null, yayinlandi: null }, REV], baglar: [],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Yazma { yol: string; govde: Record<string, unknown>; kimlik: string | undefined }

function kur(ekran: 'panel' | 'belge') {
  const yazmalar: Yazma[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') {
      return json(200, { kullanici: { id: 4, ad: 'Deneme Kişi', islemler: ['malzemeler.yaz', 'sayfa.cizimler', 'belge-merkezi.oku', 'belge-merkezi.yaz', 'belge-merkezi.yayinla'] } });
    }
    if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
    if (yol.startsWith('/cizimler/malzeme-secimi?')) return json(200, { malzemeler: [{ id: 41, kod: 'ORN-41', ad: 'Deneme flanş', birim: 'AD' }] });
    if (secenek?.method === 'POST') {
      const govde = JSON.parse(secenek.body as string) as Record<string, unknown>;
      yazmalar.push({ yol, govde, kimlik: (secenek.headers as Record<string, string>)[ISTEK_KIMLIGI_BASLIGI] });
      if (govde['emirsizOnay'] !== true) return json(409, UYARI);
      return json(200, yol.startsWith('/cizimler/malzemeler/') ? BELGELER : AYRINTI);
    }
    if (yol === '/cizimler/malzemeler/41/belgeler') return json(200, BELGELER);
    if (yol === '/cizimler/7') return json(200, AYRINTI);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={['/cizimler/belge/7']}>
          {ekran === 'panel' ? <ResimPaneli malzemeNo={41} /> : <Routes><Route path="/cizimler/belge/:id" element={<BelgeSayfasi />} /></Routes>}
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return yazmalar;
}
const dosya = () => Object.defineProperty(new File(['%PDF-1.7 deneme'], 'ORN-flans.pdf', { type: 'application/pdf' }), 'arrayBuffer', {
  configurable: true, value: async () => new TextEncoder().encode('%PDF-1.7 deneme').buffer,
});
const SORU = { name: 'Bu revizyon değişiklik emrinde yok' };
const surdur = async () => { fireEvent.click(within(await screen.findByRole('dialog', SORU)).getByRole('button', { name: 'Yürürlüğe al' })); };
const vazgec = async () => { fireEvent.click(within(await screen.findByRole('dialog', SORU)).getByRole('button', { name: 'Vazgeç' })); };
async function yukle(ac: string, baslik: string | RegExp) {
  fireEvent.click(await screen.findByRole('button', { name: ac }));
  const pencere = await screen.findByRole('dialog', { name: baslik });
  fireEvent.change(pencere.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [dosya()] } });
  fireEvent.click(within(pencere).getByRole('button', { name: 'Yükle' }));
}
function ikiIstek(yazmalar: Yazma[], yol: string) {
  expect(yazmalar.map((y) => y.yol)).toEqual([yol, yol]);
  expect(yazmalar[0]!.govde).not.toHaveProperty('emirsizOnay');
  expect(yazmalar[1]!.govde).toEqual({ ...yazmalar[0]!.govde, emirsizOnay: true });
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4952 çizim yükleme ve bağlamada emirsiz yürürlük sorusu', () => {
  it('malzeme kartında dosya ekleme: vazgeçilince pencere açık kalır, sürdürülünce yeni kimlikle yüklenir', async () => {
    const yazmalar = kur('panel');
    const EKLE = 'Teknik resim, 3B model ya da fotoğraf ekle';
    await yukle('Dosya ekle', EKLE);
    await vazgec();
    await waitFor(() => { expect(screen.queryByRole('dialog', SORU)).toBeNull(); });
    const pencere = screen.getByRole('dialog', { name: EKLE });
    expect(yazmalar).toHaveLength(1);
    await waitFor(() => { expect((within(pencere).getByRole('button', { name: 'Yükle' }) as HTMLButtonElement).disabled).toBe(false); });
    yazmalar.length = 0;
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yükle' }));
    await surdur();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    ikiIstek(yazmalar, '/cizimler/malzemeler/41/belge-ekle');
    expect(yazmalar[1]!.kimlik).toBeTruthy();
    expect(yazmalar[1]!.kimlik).not.toBe(yazmalar[0]!.kimlik);
  });

  it('malzeme kartında yeni revizyon: sürdürülünce yeni kimlikle yüklenir', async () => {
    const yazmalar = kur('panel');
    await yukle('Deneme flanş yeni revizyon', /· yeni revizyon$/);
    await surdur();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    ikiIstek(yazmalar, '/cizimler/malzemeler/41/belgeler/7/revizyon-ekle');
    expect(yazmalar[1]!.kimlik).not.toBe(yazmalar[0]!.kimlik);
  });

  it('önerilen belgeyi bağlama', async () => {
    const yazmalar = kur('panel');
    fireEvent.click(await screen.findByRole('button', { name: /Bağla/ }));
    await surdur();
    await waitFor(() => { expect(yazmalar).toHaveLength(2); });
    ikiIstek(yazmalar, '/cizimler/malzemeler/41/belgeler/9/bagla');
  });

  it('belge sayfasında yayınlama: vazgeçilince ilk onay penceresi durur', async () => {
    const yazmalar = kur('belge');
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    const ilk = await screen.findByRole('dialog');
    fireEvent.click(within(ilk).getByRole('button', { name: 'Yayınla' }));
    await vazgec();
    const geri = await screen.findByRole('dialog', { name: /yayınlansın mı/ });
    expect(yazmalar).toHaveLength(1);
    yazmalar.length = 0;
    const yayinla = within(geri).getByRole('button', { name: 'Yayınla' }) as HTMLButtonElement;
    await waitFor(() => { expect(yayinla.disabled).toBe(false); });
    fireEvent.click(yayinla);
    await surdur();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    ikiIstek(yazmalar, '/cizimler/7/revizyonlar/72/yayinla');
  });

  it('belge sayfasında malzemeye bağlama', async () => {
    const yazmalar = kur('belge');
    fireEvent.click(await screen.findByRole('button', { name: 'Malzemeye bağla' }));
    const pencere = await screen.findByRole('dialog');
    const secim = within(pencere).getByLabelText('Malzeme kartı');
    await within(secim).findByRole('option', { name: /ORN-41/ });
    fireEvent.change(secim, { target: { value: '41' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bağla' }));
    await surdur();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    ikiIstek(yazmalar, '/cizimler/7/bag-ekle');
  });

  it('soracak ekranı olmayan yükleme soru açmaz, sunucunun hatasını döner', async () => {
    const yazmalar = kur('panel');
    await expect(malzemeBelgesiYukle(41, dosya(), { tur: 'teknik-resim' })).rejects.toThrow(UYARI.mesaj);
    expect(yazmalar).toHaveLength(1);
  });
});
