import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { KesmeDegeri } from '#paylasilan/sozlesme/proses-kesme.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { KesmeDegerleriSayfasi } from './KesmeDegerleriSayfasi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const deger = (id: number, ek: Partial<KesmeDegeri> = {}): KesmeDegeri => ({
  id, malzemeGrubu: 'P', takimSinifi: 'matkap', capAlt: 5, capUst: 10, takimMalzemesi: 'karbur', isleme: 'ayrimsiz', vc: 82.5, ilerleme: 0.15, kaynak: 'ORN deneme',
  aktif: true, surum: 1, guncelleme: '2026-12-23T10:00:00.000Z', guncelleyen: 'ORN kişi', ...ek,
});

function cizdir(degerler: KesmeDegeri[], islemler: Kullanici['islemler'] = ['proses.oku', 'proses.on-rota-yaz'], yazma: () => Response | Promise<Response> = () => json(200, { id: 9, surum: 2 })) {
  const kullanici: Kullanici = { id: 4, ad: 'Deneme', islemler };
  const gonderilen: { yol: string; govde: unknown; kimlik: string | null }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (istek?.method === 'POST') {
      gonderilen.push({ yol, govde: JSON.parse(String(istek.body)) as unknown, kimlik: new Headers(istek.headers).get(ISTEK_KIMLIGI_BASLIGI) });
      return yazma();
    }
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    return yol === '/proses/kesme-degerleri' ? json(200, { degerler }) : json(404, {});
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, kullanici);
  render(
    <MemoryRouter>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici><KesmeDegerleriSayfasi /></BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return gonderilen;
}
const tablo = async () => within(await screen.findByRole('table', { name: 'Kesme değerleri' }));
const sec = (ad: string) => { fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${ad} `) })); };
// Hücreyi açar, yazar ve çıkar.
const hucre = (ad: RegExp, value: string) => {
  fireEvent.click(screen.getByRole('button', { name: ad }));
  const g = document.querySelector<HTMLInputElement>('.tc-dt-girdi')!;
  fireEvent.change(g, { target: { value } });
  fireEvent.blur(g);
};
const yeniSatir = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Satır ekle' }));
  // Takım hücresi kendiliğinden açılır.
  await waitFor(() => { expect(document.querySelector('select.tc-dt-girdi')).toBeTruthy(); });
};
const acikHucre = (value: string) => {
  const g = document.querySelector<HTMLInputElement>('.tc-dt-girdi')!;
  fireEvent.change(g, { target: { value } });
  fireEvent.blur(g);
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Kesme değerleri sayfası (4409)', () => {
  it('boşken hazır değer göstermez, kaynağıyla girilmesini ister', async () => {
    cizdir([]);
    expect(await screen.findByText(/Bu malzeme grubunda kesme değeri yok/)).toBeTruthy();
  });

  it('sekme yalnız kendi malzemesini gösterir ve sayısını yazar; pasif satır listede kalır', async () => {
    cizdir([deger(1), deger(2, { malzemeGrubu: 'M', takimSinifi: 'freze', kaynak: 'ORN paslanmaz' }), deger(3, { takimSinifi: 'kesici-uc', capAlt: null, capUst: null, aktif: false })]);
    const t = await tablo();
    expect(t.getAllByText('82,5')).toHaveLength(2);
    expect(t.queryByText('ORN paslanmaz')).toBeNull();
    expect(t.getAllByRole('checkbox', { name: 'Aktif' }).map((k) => (k as HTMLInputElement).checked)).toEqual([true, false]);
    // Kesici uçta çap hücresi açılmaz.
    expect(t.queryByRole('button', { name: /^Kesici uç .*Çap/ })).toBeNull();
    expect(screen.getByRole('tab', { name: 'P · Çelik (2)' })).toBeTruthy();
    sec('M');
    expect((await tablo()).getByText('ORN paslanmaz')).toBeTruthy();
  });

  it('ilerlemenin birimi takıma göre yazılır: frezede mm/diş, ötekinde mm/dev', async () => {
    cizdir([deger(1), deger(2, { takimSinifi: 'freze' })]);
    const t = await tablo();
    expect(t.getAllByRole('row').slice(1).map((r) => /mm\/(diş|dev)/.exec(r.textContent)?.[1])).toEqual(['dev', 'diş']);
  });

  it('yazma yetkisi yoksa hücre açılmaz, ekle ve aktif kutusu yok', async () => {
    cizdir([deger(1), deger(2, { aktif: false })], ['proses.oku']);
    const t = await tablo();
    expect(screen.queryByRole('button', { name: 'Satır ekle' })).toBeNull();
    expect(t.queryAllByRole('button').filter((b) => !b.classList.contains('tc-tablo-sirala'))).toEqual([]);
    expect(t.queryByRole('checkbox')).toBeNull();
    expect(t.getByText('Pasif')).toBeTruthy();
  });

  it('yeni satır bütün hücreler dolana kadar gitmez, eksik hücre nedenini yazar; dolunca tek kez eklenir', async () => {
    const gonderilen = cizdir([]);
    await screen.findByRole('tab', { name: 'M · Paslanmaz (0)' });
    sec('M');
    await yeniSatir();
    acikHucre('Matkap');
    const t = await tablo();
    expect(t.getByText('Kaydedilmedi')).toBeTruthy();
    expect(t.getAllByText('Çap girin')).toHaveLength(2);
    for (const e of ['Hız girin', 'İlerleme girin', 'Kaynağı yazın']) expect(t.getByText(e)).toBeTruthy();
    hucre(/Çap en az/, '5');
    hucre(/Çap en çok/, '10,5');
    hucre(/Takım malzemesi/, 'CBN');
    hucre(/Hız/, '120,5');
    hucre(/İlerleme/, '0,15');
    expect(gonderilen).toEqual([]);
    hucre(/Kaynak/, 'ORN katalog sayfa 12');
    await waitFor(() => { expect(gonderilen).toHaveLength(1); });
    expect(gonderilen[0]).toMatchObject({ yol: '/proses/kesme-degerleri/ekle', govde: {
      malzemeGrubu: 'M', takimSinifi: 'matkap', capAlt: 5, capUst: 10.5, takimMalzemesi: 'cbn', isleme: 'ayrimsiz', vc: 120.5, ilerleme: 0.15, kaynak: 'ORN katalog sayfa 12',
    } });
    await waitFor(() => { expect(screen.queryByText('Kaydedilmedi')).toBeNull(); });
  });

  it('yeni satırda değer takımdan önce yazılırsa takım ilk kez seçilince silinmez', async () => {
    cizdir([]);
    await yeniSatir();
    hucre(/Hız/, '40');
    hucre(/ Takım: /, 'Freze');
    hucre(/Takım malzemesi/, 'HSS');
    expect((await tablo()).getByRole('button', { name: /Hız.*: 40$/ })).toBeTruthy();
  });

  it('eksik yeni satır bırakılır, istek gitmez', async () => {
    const gonderilen = cizdir([]);
    await yeniSatir();
    acikHucre('Freze');
    hucre(/Hız/, '80');
    fireEvent.click(screen.getByRole('button', { name: /Hız/ }));
    const birak = screen.getByRole('button', { name: /yazılanı bırak$/ });
    // Basış açık hücrenin odağını almaz: hücre kapanıp düğmeyi basılan yerden kaydırmasın.
    expect(fireEvent.mouseDown(birak)).toBe(false);
    fireEvent.click(birak);
    expect(await screen.findByText(/Bu malzeme grubunda kesme değeri yok/)).toBeTruthy();
    expect(gonderilen).toEqual([]);
  });

  it('kesici uca dönünce çap silinir ve null gider', async () => {
    const gonderilen = cizdir([deger(1)]);
    await tablo();
    hucre(/^Matkap .* Takım: /, 'Kesici uç');
    hucre(/Hız/, '150');
    hucre(/İlerleme/, '0,25');
    hucre(/Kaynak/, 'ORN uç kutusu');
    await waitFor(() => { expect(gonderilen[0]).toMatchObject({ yol: '/proses/kesme-degerleri/1/kaydet', govde: { takimSinifi: 'kesici-uc', capAlt: null, capUst: null, surum: 1 } }); });
  });

  it.each([['Takım', 'Freze', { takimSinifi: 'freze' }], ['Takım malzemesi', 'HSS', { takimMalzemesi: 'hss' }]])(
    '%s değişince hız, ilerleme ve kaynak boşalır; üçü yeniden yazılana kadar istek gitmez', async (sutun, yeni, beklenen) => {
      const gonderilen = cizdir([deger(1)]);
      const t = await tablo();
      hucre(new RegExp(`^Matkap .* ${sutun}: `), yeni);
      expect(t.getByText('Hız girin')).toBeTruthy();
      expect(t.getByText('İlerleme girin')).toBeTruthy();
      expect(t.getByText('Kaynağı yazın')).toBeTruthy();
      hucre(/Hız/, '40');
      hucre(/İlerleme/, '0,05');
      expect(t.getByText('Kaydedilmedi')).toBeTruthy();
      expect(gonderilen).toEqual([]);
      hucre(/Kaynak/, 'ORN yeni deneme');
      await waitFor(() => { expect(gonderilen[0]).toMatchObject({ govde: { ...beklenen, vc: 40, ilerleme: 0.05, kaynak: 'ORN yeni deneme' } }); });
    });

  it('aynı takım yeniden seçilince değerler kalır', async () => {
    const gonderilen = cizdir([deger(1)]);
    const t = await tablo();
    hucre(/^Matkap .* Takım: /, 'Matkap');
    expect(t.getByText('82,5')).toBeTruthy();
    expect(t.queryByText('Kaydedilmedi')).toBeNull();
    expect(gonderilen).toEqual([]);
  });

  it('ters aralık, sınır dışı ve okunamayan sayı gönderilmez; yazılan metin kalır, eski değere dönünce taslak kalkar', async () => {
    const gonderilen = cizdir([deger(1)]);
    const t = await tablo();
    hucre(/Çap en az/, '12');
    expect(t.getByText('En azdan küçük')).toBeTruthy();
    hucre(/Hız/, '5001');
    expect(t.getByText('0 ile 5000 arası')).toBeTruthy();
    hucre(/Hız/, 'abc');
    expect(t.getByText('Sayı okunamadı')).toBeTruthy();
    expect(t.getByRole('button', { name: /Hız.*abc/ })).toBeTruthy();
    hucre(/Hız/, '82,5');
    hucre(/Çap en az/, '5');
    expect(t.queryByText('Kaydedilmedi')).toBeNull();
    expect(gonderilen).toEqual([]);
  });

  it('kayıt sürerken yazılan hücre, dönen sürümle ardından gider', async () => {
    let birak: (r: Response) => void = () => undefined;
    let sira = 0;
    const gonderilen = cizdir([deger(1, { surum: 3 })], undefined, () => {
      sira += 1;
      return sira === 1 ? new Promise<Response>((coz) => { birak = coz; }) : json(200, { id: 1, surum: 5 });
    });
    await tablo();
    hucre(/Hız/, '90');
    await waitFor(() => { expect(gonderilen).toHaveLength(1); });
    hucre(/İlerleme/, '0,2');
    expect(gonderilen).toHaveLength(1);
    birak(json(200, { id: 1, surum: 4 }));
    await waitFor(() => { expect(gonderilen).toHaveLength(2); });
    expect(gonderilen.map((g) => g.govde)).toMatchObject([{ surum: 3, vc: 90, ilerleme: 0.15 }, { surum: 4, vc: 90, ilerleme: 0.2 }]);
    // Aynı kimlikle giderse sunucu ikinci değeri ilk isteğin yinelemesi sayar ve yazmaz.
    expect(gonderilen[0]!.kimlik).toBeTruthy();
    expect(gonderilen[1]!.kimlik).not.toBe(gonderilen[0]!.kimlik);
  });

  it('pasif yapma sürümüyle gider; aynı kapsam reddi satırda yazar, bırakınca kayıtlı hâli döner', async () => {
    const ileti = 'Bu malzeme, takım, çap aralığı, takım malzemesi ve işleme için aktif bir satır var. O satırı düzenleyin ya da pasif yapın.';
    const gonderilen = cizdir([deger(1, { surum: 3, aktif: false })], undefined, () => json(409, { kod: 'CAKISMA', mesaj: ileti }));
    const t = await tablo();
    fireEvent.click(t.getByRole('checkbox', { name: 'Aktif' }));
    await waitFor(() => { expect(gonderilen[0]).toMatchObject({ yol: '/proses/kesme-degerleri/1/kaydet', govde: { surum: 3, aktif: true } }); });
    expect((await t.findByRole('alert')).textContent).toBe(ileti);
    expect(t.getByText('Kaydedilmedi')).toBeTruthy();
    fireEvent.click(t.getByRole('button', { name: /yazılanı bırak$/ }));
    expect((t.getByRole('checkbox', { name: 'Aktif' }) as HTMLInputElement).checked).toBe(false);
  });

  it('sunucunun alan reddi kendi hücresinde yazar', async () => {
    cizdir([deger(1)], undefined, () => json(400, { kod: 'DOGRULAMA', mesaj: 'Kesme hızı virgülden sonra en çok 1 hane olabilir.', alan: 'vc' }));
    const t = await tablo();
    hucre(/Hız/, '82,55');
    expect(await t.findByRole('button', { name: /Hız.*en çok 1 hane/ })).toBeTruthy();
    expect(t.queryByRole('alert')).toBeNull();
  });
});
