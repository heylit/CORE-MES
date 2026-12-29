import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { BelgeAyrintisi, BelgeListesiCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { CAKISMA_YOLLARI, baskasiYazarkenKaydet, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { rotalar } from './rotalar.tsx';

// Belge penceresi açıkken belgeyi başkası değiştirir: onun yazdığı uyarısız silinmez.
vi.mock('./goruntu/Goruntuleyici.tsx', () => ({ default: () => <p>Görüntü</p> }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const BELGE: BelgeAyrintisi = {
  id: 7, ad: 'ORN flanş', tur: 'teknik-resim', aciklama: 'İlk açıklama', resimNo: null, aktif: true, olusturanAd: 'Örnek Açan',
  olusturuldu: '2026-09-01T08:00:00.000Z', guncellendi: '2026-09-01T08:00:00.000Z', surum: 3, baglar: [], turevler: [],
  revizyonlar: [{
    id: 11, sira: 1, harf: 'A', durum: 'yayinda', ozet: 'a'.repeat(64), dosyaAdi: 'orn-a.pdf', dosyaTuru: 'pdf', boyut: 1024, not: null, yukleyenAd: 'Örnek Açan',
    yuklendi: '2026-09-01T08:00:00.000Z', yayinlayanAd: 'Örnek Açan', yayinlandi: '2026-09-02T08:00:00.000Z', onizlemeKareSayisi: 0, antetRev: null, revKodu: '00',
  }],
};
const kaynakBelge = (id: number, ad: string): BelgeAyrintisi => ({ ...BELGE, id, ad, revizyonlar: [{ ...BELGE.revizyonlar[0]!, id: id * 10 }] });
const KAYNAKLAR = [kaynakBelge(5, 'ORN orijinal bir'), kaynakBelge(6, 'ORN orijinal iki')];
const ADAYLAR: BelgeListesiCevabi = {
  toplam: 2, sayfa: 1, sayfaBoyu: 20,
  satirlar: KAYNAKLAR.map((k) => ({
    id: k.id, ad: k.ad, tur: k.tur, aktif: true, yayindakiHarf: 'A', sonHarf: 'A', yayindakiRevKodu: '00', sonRevKodu: '00', dosyaTuru: 'pdf', bagSayisi: 0,
    guncellendi: k.guncellendi, surum: 1, iz: { acan: { ad: 'Örnek Açan', zaman: k.olusturuldu }, duzenleyen: null },
  })),
};

function ac() {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'Örnek Yazar', islemler: ['sayfa.cizimler', 'belge-merkezi.oku', 'belge-merkezi.yaz'] } } satisfies OturumCevabi);
    if (yol === '/cizimler/7') return json(200, BELGE);
    if (yol.startsWith('/cizimler?')) return json(200, ADAYLAR);
    const kaynak = KAYNAKLAR.find((k) => yol === `/cizimler/${String(k.id)}`);
    return kaynak ? json(200, kaynak) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
}
function ciz() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={['/cizimler/belge/7']}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

const pencere = () => within(screen.getByRole('dialog'));
const bas = (ad: string) => () => { fireEvent.click(pencere().getByRole('button', { name: ad })); };

const PENCERELER = [
  {
    ad: 'Belgeyi düzenle', ac: 'Düzenle', kaydet: bas('Kaydet'), yaz: /^\/cizimler\/7\/guncelle$/,
    yeni: { ...BELGE, aciklama: 'Başkasının açıklaması', resimNo: 'ORN-R2', surum: 4 } satisfies BelgeAyrintisi,
    doldur: () => { fireEvent.change(pencere().getByLabelText(/^Belge adı/), { target: { value: 'ORN flanş yeni ad' } }); return Promise.resolve(); },
  },
  {
    ad: 'Türev olarak bağla', ac: 'Türev olarak bağla', kaydet: bas('Bağla'), yaz: /^\/cizimler\/7\/turev-bagla$/,
    yeni: { ...BELGE, surum: 4, kaynak: { belgeId: 6, ad: 'ORN orijinal iki', aktif: true, revizyonId: 60, harf: 'A', revKodu: '00', kullanim: 'kalite', eski: false } } satisfies BelgeAyrintisi,
    doldur: async () => {
      await pencere().findByRole('option', { name: 'ORN orijinal bir' });
      fireEvent.change(pencere().getByLabelText('Orijinal belge'), { target: { value: '5' } });
      await pencere().findByRole('option', { name: /^Rev 00/ });
      fireEvent.change(pencere().getByLabelText('Kaynak revizyon'), { target: { value: '50' } });
      fireEvent.click(pencere().getByRole('radio', { name: 'Dış üretim' }));
    },
  },
];

async function pencereyiAc(p: (typeof PENCERELER)[number]) {
  ac();
  const d = cakismaSunucusu({ oku: (y) => y === '/cizimler/7', yeni: p.yeni, yaz: p.yaz, yeniSurum: 4 });
  ciz();
  fireEvent.click(await screen.findByRole('button', { name: p.ac }));
  await screen.findByRole('dialog');
  await p.doldur();
  return d;
}

describe('belge penceresi açıkken belgeyi başkası değiştirir (CZ-50)', () => {
  it.each(PENCERELER.flatMap((p) => CAKISMA_YOLLARI.map((yol) => ({ p, yol, ad: p.ad }))))('$ad, $yol: onun yazdığı silinmez', async ({ p, yol }) => {
    const d = await pencereyiAc(p);
    expect(new Set(await baskasiYazarkenKaydet(yol, d, p.kaydet))).toEqual(new Set([409]));
  });

  it('"Kaydı yenile" Belgeyi düzenle alanlarını onun yazdığıyla doldurur; sonraki kayıt geçer ve onunkini korur', async () => {
    const p = PENCERELER[0]!;
    const d = await pencereyiAc(p);
    await baskasiYazarkenKaydet('uyarıdan sonra yeniden Kaydet', d, p.kaydet);
    fireEvent.click(await pencere().findByRole('button', { name: 'Kaydı yenile' }));
    expect(pencere().getByLabelText<HTMLTextAreaElement>('Açıklama').value).toBe('Başkasının açıklaması');
    expect(pencere().getByLabelText<HTMLInputElement>(/^Belge adı/).value).toBe('ORN flanş');
    expect(pencere().getByLabelText<HTMLInputElement>('Teknik resim no').value).toBe('ORN-R2');
    expect(pencere().queryByRole('alert')).toBeNull();
    await p.doldur();
    p.kaydet();
    await waitFor(() => { expect(d.istekler.at(-1)).toMatchObject({ durum: 200, govde: { ad: 'ORN flanş yeni ad', aciklama: 'Başkasının açıklaması', resimNo: 'ORN-R2', surum: 4 } }); });
  });

  it('"Kaydı yenile" Türev olarak bağla penceresinde onun kurduğu bağı gösterir; kişi değiştirirse yeni sürümle gider', async () => {
    const p = PENCERELER[1]!;
    const d = await pencereyiAc(p);
    await baskasiYazarkenKaydet('arkada yenilendi', d, p.kaydet);
    fireEvent.click(await pencere().findByRole('button', { name: 'Kaydı yenile' }));
    expect(await screen.findByRole('dialog', { name: 'Türev bağını değiştir' })).toBeTruthy();
    expect(pencere().getByLabelText<HTMLSelectElement>('Orijinal belge').value).toBe('6');
    await waitFor(() => { expect(pencere().getByLabelText<HTMLSelectElement>('Kaynak revizyon').value).toBe('60'); });
    expect(pencere().getByRole<HTMLInputElement>('radio', { name: 'Kalite' }).checked).toBe(true);
    await p.doldur();
    p.kaydet();
    await waitFor(() => { expect(d.istekler.at(-1)).toMatchObject({ durum: 200, govde: { kaynakBelgeId: 5, kullanim: 'dis-uretim', surum: 4 } }); });
  });

  it('onay penceresi reddedilince kayıt yeniden okunmaz: ikinci basış görülmeyen değişikliğin üstüne gitmez', async () => {
    const d = await pencereyiAc({ ...PENCERELER[0]!, ac: 'Arşivle', yaz: /^\/cizimler\/7\/arsivle$/, doldur: () => Promise.resolve() });
    expect(await baskasiYazarkenKaydet('uyarıdan sonra yeniden Kaydet', d, bas('Arşivle'))).toEqual([409, 409]);
  });

  it('kaydı kimse değiştirmediyse başka bir hatada "Kaydı yenile" çıkmaz, yazılan alan durur', async () => {
    const p = PENCERELER[0]!;
    ac();
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => (ayar?.method === 'POST' ? json(500, { kod: 'SUNUCU', mesaj: 'Deneme hatası.' }) : asil(adres, ayar))));
    ciz();
    fireEvent.click(await screen.findByRole('button', { name: p.ac }));
    await p.doldur();
    p.kaydet();
    expect((await pencere().findByRole('alert')).textContent).toBe('Deneme hatası.');
    expect(pencere().queryByRole('button', { name: 'Kaydı yenile' })).toBeNull();
    expect(pencere().getByLabelText<HTMLInputElement>(/^Belge adı/).value).toBe('ORN flanş yeni ad');
  });
});
