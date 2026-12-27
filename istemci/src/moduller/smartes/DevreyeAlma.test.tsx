import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import type { DevreyeAdimi, DevreyeAraParca, DevreyeGeriAlmaOnizlemesi, DevreyeGirdisi, DevreyeIstegi, DevreyeListeSatiri, DevreyeOnizlemesi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { RotaEkrani } from '../../ortak/rota/rota-ekrani.tsx';
import { DevreyeAlma } from './DevreyeAlma.tsx';
import { DevreyeKayitlari } from './DevreyeKayitlari.tsx';
import { rotalar } from './rotalar.tsx';
import { BOS_SECIM, farkiDegistir, gecerliAdet, girdiyiDegistir, kayitSatirlari, oniDegistir, sayimSonucu, secimSorgusu, yazGovdesi, yazmaEngeli, yazmaOzeti, type DevreyeCevaplari } from './devreye-alma.ts';

const SATIR: DevreyeListeSatiri = { uretimEmriId: 7, emirNo: 'ORN-00007', smartesNo: 'ORN-S7', urunKod: 'ORN-DZ-1', urunAd: 'ORN flanş', fark: 25, gecmis: 100, kalan: false, onayBekliyor: false, engel: null };
const ADIM: DevreyeAdimi = { isEmriId: 71, opNo: 10, ad: 'Torna', smartes: 100, core: 100, bekleyen: 0, fark: 0, reddedilen: 0, terminalde: 0, secilen: 0, engel: null };
const GIRDI: DevreyeGirdisi = {
  isEmriId: 71, opNo: 10, adimAd: 'Torna', malzemeId: 3, kod: 'ORN-HM-1', ad: 'ORN çubuk', birim: 'kg', onerilen: 100, adet: 100, ihtiyac: '100', verilen: '12.5', miktar: '87.5',
  kaynaklar: [{ konumId: 4, konum: 'ORN zemin', partiId: 9, lotNo: 'ORN-L1', miktar: '80', eldeki: '80' }], 
  adaylar: [{ konumId: 4, konum: 'ORN zemin', partiId: 9, lotNo: 'ORN-L1', eldeki: '80' }, { konumId: 6, konum: 'ORN raf', partiId: null, lotNo: null, eldeki: '40' }], eksik: '7.5', sonSayim: null, acilisGirisi: '2026-12-01T06:00:00Z', engel: null,
};
const ON: DevreyeAraParca = {
  isEmriId: 72, opNo: 20, adimAd: 'Freze', oncekiOpNo: 10, fason: false, malzemeId: 3, kod: 'ORN-HM-1', ad: 'ORN çubuk', birim: 'adet', statuAd: 'OP 10 Torna sonrası',
  yon: 'fazla', onerilen: 25, adet: 25, miktar: '25', olmali: 15, var: 40, konum: null, kaynaklar: [{ konumId: 5, konum: 'ORN freze', partiId: 8, lotNo: null, miktar: '25', eldeki: '40' }],
  yetmeyen: null, uyarilar: [], engel: null,
};
const ONIZLEME: DevreyeOnizlemesi = {
  uretimEmriId: 7, emirNo: 'ORN-00007', smartesNo: 'ORN-S7', urunKod: 'ORN-DZ-1', urunAd: 'ORN flanş', adet: 500, engel: null,
  adimlar: [
    ADIM, { ...ADIM, isEmriId: 72, opNo: 20, ad: 'Freze', smartes: 85, core: 58, fark: 25, secilen: 25, reddedilen: 5, terminalde: 2 },
    { ...ADIM, isEmriId: 73, opNo: 30, smartes: 10, core: 20, fark: -10, engel: 'ORN neden' }, { ...ADIM, isEmriId: 74, opNo: 40, ad: 'Kaplama', smartes: null, core: 0, fark: null },
  ],
  girdiler: [GIRDI], araParcalar: [ON, { ...ON, isEmriId: 73, opNo: 30, oncekiOpNo: 20, statuAd: null, yon: 'eksik', var: 40, olmali: 65, konum: 'ORN torna', kaynaklar: [] }],
  bitmis: { isEmriId: 73, opNo: 30, adimAd: 'Torna', onerilen: 20, adet: 20, girilmis: 5, malzemeId: 6, kod: 'ORN-DZ-1', ad: 'ORN flanş', birim: 'adet', konumId: null, konum: 'ORN torna', engel: null },
  ozet: 'a'.repeat(64), ikinciOnay: false, istek: null, sonRet: null,
};
const BITMIS = ONIZLEME.bitmis!;
const cevap = (hammadde: DevreyeCevaplari['hammadde'], bitmis: DevreyeCevaplari['bitmis'] = 'gir'): DevreyeCevaplari => ({ hammadde, bitmis });
const TAMAM: DevreyeOnizlemesi = { ...ONIZLEME, girdiler: [{ ...GIRDI, eksik: null }] };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucu(g: { satirlar?: DevreyeListeSatiri[]; toplam?: number; onizleme?: DevreyeOnizlemesi; durum?: number; yaz?: Response; istek?: Response; sayim?: () => Response; konumlar?: [kod: string, tur: string][] } = {}) {
  const cagrilar: { yol: string; yontem: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    cagrilar.push({ yol, yontem: secenek?.method ?? 'GET', govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : null });
    if (g.durum !== undefined) return json(g.durum, { kod: 'YETKI_YOK', mesaj: 'Devreye almayı yalnız yönetici yapar.' });
    if (yol.startsWith('/smartes/devreye-alma?')) return json(200, { satirlar: g.satirlar ?? [SATIR], toplam: g.toplam ?? (g.satirlar ?? [SATIR]).length, sayfa: Number(new URL(yol, 'http://x').searchParams.get('sayfa')), sayfaBoyu: 50 });
    if (yol.startsWith('/stok/konumlar')) return json(200, { satirlar: (g.konumlar ?? []).map(([kod, tur], i) => ({ id: 31 + i, kod, ad: null, tur, satirSayisi: 0 })) });
    if (/\/(onaya-gonder|onayla|reddet|geri-cek)$/.test(yol)) return g.istek ?? json(200, { id: 4 });
    if (yol.endsWith('/yaz')) return g.yaz ?? json(200, { id: 3 });
    if (yol.endsWith('/sayimlari-dene')) return g.sayim?.() ?? json(200, { toplam: 0, yazilan: 0, bekleyen: 0, nedenler: [] });
    return json(200, g.onizleme ?? ONIZLEME);
  }));
  return cagrilar;
}
function OtekiEmir({ yol }: { yol: string }) {
  const git = useNavigate();
  return <button type="button" onClick={() => { void git(yol); }}>Öteki emir</button>;
}
const ac = (yol: string, oteki?: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[yol]}><BildirimSaglayici>{oteki !== undefined && <OtekiEmir yol={oteki} />}<Routes>
    <Route path="/smartes/devreye-alma" element={<DevreyeAlma />} />{rotalar.filter((r) => r.yol.includes(':')).map((r) => <Route key={r.yol} path={r.yol} element={<RotaEkrani rota={r} />} />)}
  </Routes></BildirimSaglayici></MemoryRouter></QueryClientProvider>);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Devreye alma listesi (4760)', () => {
  it('4814: sütun başlığı sırayı sunucuya sorar; ikinci sayfadan birinciye döner, ikinci basış yönü çevirir', async () => {
    const cagrilar = sunucu({ toplam: 120 });
    ac('/smartes/devreye-alma');
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma?sayfa=2'); });
    const baslik = () => screen.getByRole('table').querySelector('[data-sutun="fark"] .tc-tablo-sirala')!;
    fireEvent.click(baslik());
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma?sayfa=1&sirala=fark&yon=artan'); });
    fireEvent.click(baslik());
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma?sayfa=1&sirala=fark&yon=azalan'); });
    expect(screen.getByRole('table').querySelector('[data-sutun="urun"] .tc-tablo-sirala')).toBeNull();
  });

  it('emir, fark ve engel nedeni görünür; emir önizlemeyi açar; arama sunucuya gider', async () => {
    const cagrilar = sunucu({ satirlar: [SATIR, { ...SATIR, uretimEmriId: 8, emirNo: 'ORN-00008', engel: 'ORN engel' }, { ...SATIR, uretimEmriId: 9, emirNo: 'ORN-00009', kalan: true },
      { ...SATIR, uretimEmriId: 10, emirNo: 'ORN-00010', onayBekliyor: true, kalan: true, engel: 'ORN geçici engel' }] });
    ac('/smartes/devreye-alma');
    const tablo = await screen.findByRole('table', { name: 'Devreye alınacak emirler' });
    expect(within(tablo).getByText('ORN engel')).toBeTruthy();
    for (const durum of ['Hazır', 'Bekliyor', 'Kalanı var', 'Onay bekliyor']) expect(within(tablo).getAllByText(durum)).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Emir ya da SmartES no ara' }), { target: { value: ' orn-s7 ' } });
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma?sayfa=1&ara=orn-s7'); });
    fireEvent.click(within(await screen.findByRole('table')).getByRole('link', { name: 'ORN-00007' }));
    expect(await screen.findByRole('heading', { name: 'ORN-00007' })).toBeTruthy();
  });

  it('boş liste ve yetkisiz kişi için sunucunun nedeni görünür', async () => {
    sunucu({ satirlar: [] });
    ac('/smartes/devreye-alma');
    expect(await screen.findByText('Devreye alınacak emir yok.')).toBeTruthy();
    cleanup();
    sunucu({ durum: 403 });
    ac('/smartes/devreye-alma');
    expect(await screen.findByText(/yalnız yönetici/)).toBeTruthy();
  });
});

describe('Devreye almanın ikinci kişi onayı (4760)', () => {
  const ISTEK: DevreyeIstegi = { id: 4, zaman: '2026-12-23T08:00:00Z', hazirlayanAd: 'Örnek Hazırlayan', benim: false, gerekce: 'ORN gerekçe', hammadde: 'dus', bitmisKarari: 'gir', engel: null };
  const ISTEKLI: DevreyeOnizlemesi = { ...TAMAM, ikinciOnay: true, istek: ISTEK };
  const dugme = (ad: string) => screen.getByRole<HTMLButtonElement>('button', { name: ad });
  const yazilan = (cagrilar: { yol: string; yontem: string; govde: unknown }[]) => cagrilar.filter((c) => c.yontem === 'POST').map(({ yol, govde }) => ({ yol, govde }));

  it('ayar açıkken düğme onaya gönderir; pencere şimdi yazılmayacağını söyler, sayım denenmez', async () => {
    const cagrilar = sunucu({ onizleme: { ...TAMAM, ikinciOnay: true } });
    ac('/smartes/devreye-alma/7');
    fireEvent.click(await screen.findByRole('radio', { name: /hâlâ duruyor, düş/ }));
    fireEvent.click(screen.getByRole('radio', { name: /depoya gir\./ }));
    expect(screen.queryByRole('button', { name: 'Onayla ve yaz' })).toBeNull();
    fireEvent.click(dugme('Onaya gönder'));
    const pencere = within(await screen.findByRole('dialog'));
    expect(pencere.getByText(/Şimdi hiçbir şey yazılmaz; başka bir yönetici onaylayınca/)).toBeTruthy();
    fireEvent.change(pencere.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: 'ORN gerekçe' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Onaya gönder' }));
    expect(await screen.findByText('Onaya gönderildi.')).toBeTruthy();
    expect(yazilan(cagrilar)).toEqual([
      { yol: '/smartes/devreye-alma/7/onaya-gonder', govde: { farklar: '72:25', girdiler: '', onler: '', bitmis: '', ozet: 'a'.repeat(64), hammadde: 'dus', bitmisKarari: 'gir', gerekce: 'ORN gerekçe' } },
    ]);
  });

  it('onaylayan hazırlayanın seçimini görür, değiştiremez; onay kendi ekranının özetiyle gider ve bekleyen sayımlar denenir', async () => {
    const cagrilar = sunucu({ onizleme: ISTEKLI });
    ac('/smartes/devreye-alma/7');
    expect(await screen.findByText(/Hazırlayan: Örnek Hazırlayan · /)).toBeTruthy();
    expect(screen.getByText('Gerekçe: ORN gerekçe')).toBeTruthy();
    expect([screen.queryAllByRole('checkbox'), screen.queryAllByRole('textbox'), screen.queryAllByRole('combobox')]).toEqual([[], [], []]);
    expect(screen.queryAllByRole('radio')).toEqual([]);
    for (const m of ['Hammadde CORE stoğunda hâlâ duruyor, düş.', 'Bu parçalar CORE stoğunda yok, depoya gir.', 'Hesaba katılan: 20 parça']) expect(screen.getByText(m)).toBeTruthy();
    expect(screen.queryByText(/girme\./)).toBeNull();
    expect(screen.getByText('Gireceği yer: ORN torna')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Geri çek' })).toBeNull();
    fireEvent.click(dugme('Onayla ve yaz'));
    const pencere = within(await screen.findByRole('dialog'));
    expect(pencere.getByText('OP 20 adedine 25 eklenecek.')).toBeTruthy();
    fireEvent.click(pencere.getByRole('button', { name: 'Onayla ve yaz' }));
    expect(await screen.findByText(/Devreye alındı\./)).toBeTruthy();
    expect(yazilan(cagrilar)).toEqual([{ yol: '/smartes/devreye-alma/7/istekler/4/onayla', govde: { ozet: 'a'.repeat(64) } }, { yol: '/smartes/devreye-alma/7/sayimlari-dene', govde: {} }]);
  });

  it('reddetmek neden ister; ret nedeni hazırlayana görünür', async () => {
    const cagrilar = sunucu({ onizleme: ISTEKLI });
    ac('/smartes/devreye-alma/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Reddet' }));
    const pencere = within(await screen.findByRole('dialog'));
    fireEvent.click(pencere.getByRole('button', { name: 'Reddet' }));
    expect(await pencere.findByText('Nedenini yazın.')).toBeTruthy();
    expect(yazilan(cagrilar)).toEqual([]);
    fireEvent.change(pencere.getByRole('textbox', { name: /Neden/ }), { target: { value: ' ORN adet yanlış ' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Reddet' }));
    expect(await screen.findByText('İstek reddedildi.')).toBeTruthy();
    expect(yazilan(cagrilar)).toEqual([{ yol: '/smartes/devreye-alma/7/istekler/4/reddet', govde: { gerekce: 'ORN adet yanlış' } }]);
    cleanup();
    sunucu({ onizleme: { ...TAMAM, ikinciOnay: true, sonRet: { zaman: '2026-12-23T08:00:00Z', kisiAd: 'Örnek Onaylayan', neden: 'ORN adet yanlış' } } });
    ac('/smartes/devreye-alma/7');
    expect(await screen.findByText(/Son istek reddedildi: .* · Örnek Onaylayan · ORN adet yanlış/)).toBeTruthy();
  });

  it('hazırlayan yalnız geri çeker', async () => {
    const cagrilar = sunucu({ onizleme: { ...ISTEKLI, istek: { ...ISTEK, benim: true } } });
    ac('/smartes/devreye-alma/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Geri çek' }));
    expect([screen.queryByRole('button', { name: 'Onayla ve yaz' }), screen.queryByRole('button', { name: 'Reddet' }), screen.queryByRole('button', { name: 'Onaya gönder' })]).toEqual([null, null, null]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Geri çek' }));
    expect(await screen.findByText('İstek geri çekildi.')).toBeTruthy();
    expect(yazilan(cagrilar)).toEqual([{ yol: '/smartes/devreye-alma/7/istekler/4/geri-cek', govde: {} }]);
  });

  it('eskimiş istek ve yetmeyen stok onaylanamaz, nedeni yazar; reddetmek açık kalır', async () => {
    sunucu({ onizleme: { ...ISTEKLI, istek: { ...ISTEK, engel: 'ORN değişti.' } } });
    ac('/smartes/devreye-alma/7');
    expect(await screen.findByText('Şu an onaylanamaz: ORN değişti.')).toBeTruthy();
    expect([dugme('Onayla ve yaz').disabled, dugme('Reddet').disabled]).toEqual([true, false]);
    cleanup();
    sunucu({ onizleme: { ...ONIZLEME, ikinciOnay: true, istek: ISTEK } });
    ac('/smartes/devreye-alma/7');
    expect(await screen.findByText('OP 10 hammaddesi yetmiyor: 7,5 kg eksik. Stok girilince onaylanabilir; girilmeyecekse reddedin.')).toBeTruthy();
    expect(dugme('Onayla ve yaz').disabled).toBe(true);
  });

  it('T63: açık duran ekran kendiliğinden tazelenir ve onay yeni özetle gider; isteksiz ekran tazelenmez', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const g = { onizleme: ISTEKLI };
      const cagrilar = sunucu(g);
      ac('/smartes/devreye-alma/7');
      fireEvent.click(await screen.findByRole('button', { name: 'Onayla ve yaz' }));
      g.onizleme = { ...ISTEKLI, ozet: 'b'.repeat(64) };
      const okunan = cagrilar.length;
      await act(() => vi.advanceTimersByTimeAsync(16_000));
      expect(cagrilar.length).toBeGreaterThan(okunan);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Onayla ve yaz' }));
      await waitFor(() => { expect(yazilan(cagrilar)[0]?.govde).toEqual({ ozet: 'b'.repeat(64) }); });
      cleanup();
      const isteksiz = sunucu({ onizleme: TAMAM });
      ac('/smartes/devreye-alma/7');
      await screen.findByRole('button', { name: 'Onayla ve yaz' });
      await act(() => vi.advanceTimersByTimeAsync(40_000));
      expect(isteksiz).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Devreye alma önizlemesi (4760)', () => {
  it('dört bölüm sunucunun hesabını gösterir; açmak yalnız okur', async () => {
    const cagrilar = sunucu();
    ac('/smartes/devreye-alma/7');
    const metin = async (ad: string) => (await screen.findByRole('table', { name: ad })).textContent ?? '';
    expect(await metin('Adım adetleri')).toContain('5 adet daha önce CORE’da reddedilmiş');
    expect(await metin('Adım adetleri')).toContain('2 adet terminalde sayıldı diye yazılmadı; farkın içinde değildir.');
    const hammadde = await metin('Düşülecek hammadde');
    for (const m of ['87,5 kg', '80 kg · ORN zemin · lot ORN-L1', '12,5 kg emre önceden verilmiş', '7,5 kg CORE stoğunda yok', 'Sayım kaydı yok', 'Açılış girişi']) expect(hammadde).toContain(m);
    const on = await metin('Adımların önündeki parça');
    for (const m of ['25 parça düşer', '25 adet · ORN freze', '25 parça girer · ORN torna', 'OP 20 çıktısı']) expect(on).toContain(m);
    expect(screen.getByText(/OP 30 Torna adımından 20 parça bitmiş/)).toBeTruthy();
    expect(screen.getByText('5 parça depoya zaten girmiş, düşüldü.')).toBeTruthy();
    expect(screen.getByText(/Onaylamadan adetlere ve stoğa hiçbir şey yazılmaz/)).toBeTruthy();
    expect(cagrilar.every((c) => c.yontem === 'GET')).toBe(true);
    expect(cagrilar.map((c) => c.yol)).toEqual(['/smartes/devreye-alma/7']);
  });

  it('satır seçimi: yazılabilen satır işaretlenir; azaltılan adet, çıkarılan satır ve seçilen yer sunucuda yeniden hesaplanır; hatalı adet gitmez ve yazmayı durdurur', async () => {
    const cagrilar = sunucu({ onizleme: TAMAM });
    const son = (yol: string) => waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe(`/smartes/devreye-alma/7${yol}`); });
    ac('/smartes/devreye-alma/7');
    const isaretler = await screen.findAllByRole('checkbox');
    expect(isaretler.map((x) => x.getAttribute('aria-label'))).toEqual([
      'OP 20 Freze: farkı hesaba kat', 'OP 10 ORN-HM-1 ORN çubuk: hesaba kat', 'OP 20 önü, OP 10 çıktısı: hesaba kat', 'OP 30 önü, OP 20 çıktısı: hesaba kat', 'Bitmiş parça: hesaba kat',
    ]);
    const kutu = (ad: string) => screen.getByRole<HTMLInputElement>('textbox', { name: ad });
    fireEvent.change(kutu('OP 20 adet'), { target: { value: '26' } });
    expect(await screen.findByText('1 ile 25 arasında olmalı.')).toBeTruthy();
    expect(screen.getByText('Hatalı adedi düzeltin.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onayla ve yaz' }).disabled).toBe(true);
    fireEvent.change(kutu('OP 20 adet'), { target: { value: '10' } });
    await son('?farklar=72:10');
    expect(screen.queryByText('Hatalı adedi düzeltin.')).toBeNull();
    fireEvent.change(kutu('OP 10 hammadde adedi'), { target: { value: '60' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'OP 10 alınacak yer' }), { target: { value: '6:0' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'OP 20 önü, OP 10 çıktısı: hesaba kat' }));
    await son('?farklar=72:10&girdiler=71:3:60:6:0&onler=72:10:0');
    expect(screen.queryByRole('textbox', { name: 'OP 20 ara parça adedi' })).toBeNull();
    // Fark değişince stok önerisi de değişir: eski öneriye göre seçilenler bırakılır.
    fireEvent.click(screen.getByRole('checkbox', { name: 'OP 20 Freze: farkı hesaba kat' }));
    await son('?farklar=');
    await waitFor(() => { expect(kutu('OP 10 hammadde adedi').value).toBe('100'); });
    expect(cagrilar.some((c) => c.yol.includes('26') || c.yontem !== 'GET')).toBe(false);
  });

  it('hesaplanamayan ara parçada (birleşme) adedi kişi yazar', async () => {
    const cagrilar = sunucu({ onizleme: { ...TAMAM, araParcalar: [{ ...ON, yon: 'eksik', onerilen: null, adet: null, miktar: null, olmali: null, kaynaklar: [], uyarilar: ['ORN birleşme'] }] } });
    ac('/smartes/devreye-alma/7');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'OP 20 önü, OP 10 çıktısı: hesaba kat' }));
    expect(screen.getByText('En az 1 olmalı.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'OP 20 ara parça adedi' }), { target: { value: '12' } });
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma/7?onler=72:10:12'); });
  });

  it('seçim yeniden hesaplanırken yazılamaz; hesap gelince yazılır', async () => {
    sunucu({ onizleme: TAMAM });
    ac('/smartes/devreye-alma/7');
    fireEvent.click(await screen.findByRole('radio', { name: /hâlâ duruyor, düş/ }));
    fireEvent.click(screen.getByRole('radio', { name: /depoya gir\./ }));
    const dugme = screen.getByRole<HTMLButtonElement>('button', { name: 'Onayla ve yaz' });
    expect(dugme.disabled).toBe(false);
    let bitir = (_: Response): void => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { bitir = r; })));
    fireEvent.change(screen.getByRole('textbox', { name: 'OP 20 adet' }), { target: { value: '10' } });
    await waitFor(() => { expect(vi.mocked(fetch)).toHaveBeenCalled(); });
    expect(dugme.disabled).toBe(true);
    bitir(json(200, TAMAM));
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onayla ve yaz' }).disabled).toBe(false); });
  });

  it('bir emirde seçilen adet, verilen cevap ve gerekçe, bildirimle açılan öteki emre geçmez (kart 5290)', async () => {
    const cagrilar = sunucu({ onizleme: TAMAM });
    const asil = vi.mocked(fetch).getMockImplementation()!;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => (adres.startsWith('/api/smartes/devreye-alma/8') ? (cagrilar.push({ yol: adres.replace('/api', ''), yontem: 'GET', govde: null }), json(200, { ...TAMAM, uretimEmriId: 8, emirNo: 'ORN-00008' })) : asil(adres, secenek))));
    ac('/smartes/devreye-alma/7', '/smartes/devreye-alma/8');
    fireEvent.click(await screen.findByRole('radio', { name: /hâlâ duruyor, düş/ }));
    fireEvent.click(screen.getByRole('radio', { name: /depoya gir\./ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'OP 20 adet' }), { target: { value: '10' } });
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma/7?farklar=72:10'); });
    fireEvent.click(screen.getByRole('button', { name: 'Öteki emir' }));
    await screen.findByRole('heading', { name: 'ORN-00008' });
    await waitFor(() => { expect(screen.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked)).toEqual([false, false, false, false]); });
    expect(cagrilar.filter((c) => c.yol.includes('/8')).map((c) => c.yol)).toEqual(['/smartes/devreye-alma/8']);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Onayla ve yaz' }).disabled).toBe(true);
  });

  it('hammadde sorusu cevaplanmadan yazılmaz; pencere yazılacakları düz cümleyle söyler, gerekçe ister; yazınca bekleyen sayımlar denenir', async () => {
    const cevaplar = [json(200, { toplam: 20, yazilan: 18, bekleyen: 2, nedenler: [{ neden: 'ORN girdi yok', sayi: 2 }] }), json(200, { toplam: 2, yazilan: 2, bekleyen: 0, nedenler: [] })];
    const cagrilar = sunucu({ onizleme: TAMAM, sayim: () => cevaplar.shift()! });
    const yazilan = () => cagrilar.filter((c) => c.yontem === 'POST');
    ac('/smartes/devreye-alma/7');
    const dugme = await screen.findByRole<HTMLButtonElement>('button', { name: 'Onayla ve yaz' });
    expect(screen.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked)).toEqual([false, false, false, false]);
    expect(dugme.disabled).toBe(true);
    expect(screen.getByText('Hammadde sorusunu cevaplayın.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /hâlâ duruyor, düş/ }));
    expect(dugme.disabled).toBe(true);
    expect(screen.getByText('Bitmiş parça sorusunu cevaplayın.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /depoya gir\./ }));
    fireEvent.click(dugme);
    const pencere = within(await screen.findByRole('dialog'));
    for (const m of ['OP 20 adedine 25 eklenecek.', '87,5 kg ORN-HM-1 ORN çubuk stoktan düşülecek (OP 10, 100 adet).', 'OP 20 önünden 25 fazla ara parça düşülecek.', 'ORN torna istasyonuna 25 ara parça girecek (OP 30 önü).',
      '20 bitmiş parça ORN-DZ-1 ORN flanş depoya girecek: ORN torna.']) {
      expect(pencere.getByText(m)).toBeTruthy();
    }
    fireEvent.click(pencere.getByRole('button', { name: 'Yaz' }));
    expect(await pencere.findByText('Gerekçe yazın.')).toBeTruthy();
    expect(yazilan()).toEqual([]);
    fireEvent.change(pencere.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: ' ORN gerekçe ' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Yaz' }));
    expect(await screen.findByText(/Bekleyen 20 SmartES kaydından 18 tanesi yazıldı, 2 tanesi bekliyor/)).toBeTruthy();
    expect(screen.getByText('2 kayıt: ORN girdi yok')).toBeTruthy();
    // Az önce yazan kişiye "hiçbir şey yazılmaz" denmez.
    expect(screen.queryByText(/Bu bir önizlemedir/)).toBeNull();
    expect(screen.getByText(/yazdıktan sonra kalanın önizlemesidir/)).toBeTruthy();
    expect(yazilan()).toEqual([
      { yol: '/smartes/devreye-alma/7/yaz', yontem: 'POST', govde: { farklar: '72:25', girdiler: '', onler: '', bitmis: '', ozet: 'a'.repeat(64), hammadde: 'dus', bitmisKarari: 'gir', gerekce: 'ORN gerekçe' } },
      { yol: '/smartes/devreye-alma/7/sayimlari-dene', yontem: 'POST', govde: {} },
    ]);
    // Yazınca seçim ve cevap sıfırlanır: ikinci devreye alma eski cevapla yazılmaz.
    expect(screen.getAllByRole<HTMLInputElement>('radio').some((r) => r.checked)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByText(/bekleyen kalmadı/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden dene' })).toBeNull();
  });

  it('arada sayı değiştiyse sunucunun iletisi görünür, liste yeniden okunur, sayım denenmez', async () => {
    const cagrilar = sunucu({ onizleme: TAMAM, yaz: json(409, { kod: 'DEVREYE_DEGISTI', mesaj: 'Liste değişti, yeniden bakın.' }) });
    ac('/smartes/devreye-alma/7');
    fireEvent.click(await screen.findByRole('radio', { name: /zaten eksik; düşme/ }));
    fireEvent.click(screen.getByRole('radio', { name: /sevk edildi; girme/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Onayla ve yaz' }));
    const pencere = within(await screen.findByRole('dialog'));
    expect(pencere.getByText('ORN-HM-1 ORN çubuk düşülmeyecek; OP 10 için 100 adet bir daha önerilmeyecek.')).toBeTruthy();
    expect(pencere.getByText('20 bitmiş parça ORN-DZ-1 ORN flanş depoya girmeyecek ve bir daha önerilmeyecek.')).toBeTruthy();
    fireEvent.change(pencere.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: 'ORN' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Yaz' }));
    expect(await screen.findByText('Liste değişti, yeniden bakın.')).toBeTruthy();
    await waitFor(() => { expect(cagrilar.at(-1)).toEqual({ yol: '/smartes/devreye-alma/7', yontem: 'GET', govde: null }); });
    expect(cagrilar.some((c) => c.yol.endsWith('/sayimlari-dene'))).toBe(false);
  });

  it('bitmiş parça: adet ve yer sunucuya gider, stoğa girmeyecek konum önerilmez; “girme” denince yer sorulmaz; elle bakılacak parçada yalnız neden görünür', async () => {
    const cagrilar = sunucu({ onizleme: TAMAM, konumlar: [['ORN-R1', 'raf'], ['ORN-K1', 'karantina'], ['ORN-H1', 'hurda']] });
    ac('/smartes/devreye-alma/7');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Bitmiş parça adedi' }), { target: { value: '12' } });
    const yer = () => screen.queryByRole('button', { name: 'Gireceği yer' });
    expect(yer(), 'girsin denmeden yer sorulmaz').toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /depoya gir\./ }));
    expect(yer()?.textContent).toContain('ORN torna (önerilen)');
    fireEvent.click(yer()!);
    fireEvent.click(await screen.findByRole('option', { name: /ORN-R1/ }));
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma/7?bitmis=12:31'); });
    expect(yer()?.textContent).toContain('ORN-R1');
    fireEvent.click(yer()!);
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((x) => x.textContent)).toEqual(['Son adımın istasyonu', 'ORN-R1']);
    fireEvent.click(yer()!);
    fireEvent.click(screen.getByRole('radio', { name: /sevk edildi; girme/ }));
    expect(yer()).toBeNull();
    cleanup();
    sunucu({ onizleme: { ...TAMAM, bitmis: { ...BITMIS, engel: 'ORN elle bakılmalı' } } });
    ac('/smartes/devreye-alma/7');
    expect(await screen.findByText('ORN elle bakılmalı')).toBeTruthy();
    for (const [rol, ad] of [['textbox', 'Bitmiş parça adedi'], ['button', 'Gireceği yer'], ['radio', /depoya gir\./]] as const) expect(screen.queryByRole(rol, { name: ad })).toBeNull();
    cleanup();
    // Yeri bilinmeyen parçada yer seçilebilir.
    sunucu({ onizleme: { ...TAMAM, bitmis: { ...BITMIS, konum: null, engel: 'ORN istasyon yok' } } });
    ac('/smartes/devreye-alma/7');
    expect(await screen.findByRole('button', { name: 'Gireceği yer' })).toBeTruthy();
  });

  it('emir hesaplanamıyorsa neden görünür, stok bölümleri çıkmaz', async () => {
    sunucu({ onizleme: { ...ONIZLEME, engel: 'ORN taban yok', girdiler: [], araParcalar: [], bitmis: null } });
    ac('/smartes/devreye-alma/7');
    expect(await screen.findByText('ORN taban yok')).toBeTruthy();
    expect(screen.getAllByRole('table')).toHaveLength(1);
  });

  it('seçim: ilk değişiklik ekrandaki öbür adetleri korur, 0 olan fark gitmez, çıkarılan stok satırı 0 gider; adet 1 ile sınır arasındadır', () => {
    const adimlar = [{ ...ADIM, fark: 8, secilen: 8 }, { ...ADIM, isEmriId: 72, fark: 25, secilen: 25 }, { ...ADIM, isEmriId: 73, fark: -3 }];
    const s = farkiDegistir(BOS_SECIM, adimlar, 72, 10);
    expect(secimSorgusu(s)).toBe('?farklar=71:8,72:10');
    expect(secimSorgusu(farkiDegistir(s, adimlar, 71, 0))).toBe('?farklar=72:10');
    expect(secimSorgusu(BOS_SECIM)).toBe('');
    expect(secimSorgusu(oniDegistir(girdiyiDegistir(BOS_SECIM, '71:3', { adet: 0, yer: null }), '72:10', 4))).toBe('?girdiler=71:3:0&onler=72:10:4');
    expect(['0', '25', '26', '-1', '1.5', ''].map((x) => gecerliAdet(x, 25))).toEqual([null, 25, null, null, null, null]);
    expect(gecerliAdet('9999', null)).toBe(9999);
    const azaltilmis = { ...TAMAM, adimlar: [{ ...ADIM, fark: 8, secilen: 0 }, { ...ADIM, isEmriId: 72, fark: 25, secilen: 10 }] };
    expect(yazGovdesi(azaltilmis, s, cevap('dus'), 'ORN')).toMatchObject({ farklar: '72:10', girdiler: '', onler: '', bitmis: '', hammadde: 'dus', bitmisKarari: 'gir' });
    const yerli = { ...s, bitmis: { adet: 12, konum: { id: 5, etiket: 'ORN raf' } } };
    expect(secimSorgusu(yerli)).toBe('?farklar=71:8,72:10&bitmis=12:5');
    expect(secimSorgusu({ ...BOS_SECIM, bitmis: { adet: 0, konum: null } })).toBe('?bitmis=0');
    expect(farkiDegistir(yerli, adimlar, 71, 3).bitmis, 'fark değişince bitmiş parça önerisi de değişir').toBeNull();
    // Yazılacak satırı olmayan sorunun cevabı gitmez.
    expect(yazGovdesi({ ...azaltilmis, girdiler: [], bitmis: { ...BITMIS, engel: 'ORN engel' } }, yerli, cevap('dus'), 'ORN')).toMatchObject({ bitmis: '12:5', hammadde: null, bitmisKarari: null });
  });

  it('yazma engeli: yetmeyen hammadde yalnız düşülecekse, yetmeyen fazla parça her zaman durdurur; seçilen yoksa yazılmaz', () => {
    expect(yazmaEngeli(ONIZLEME, cevap('dus'))).toBe('OP 10 hammaddesi yetmiyor: 7,5 kg eksik. Adedi azaltın ya da satırı çıkarın.');
    expect(yazmaEngeli(ONIZLEME, cevap('dusme'))).toBeNull();
    expect(yazmaEngeli({ ...TAMAM, araParcalar: [{ ...ON, yetmeyen: '3' }] }, cevap('dus'))).toContain('3 adet eksik');
    const bos = { ...TAMAM, adimlar: [ADIM], girdiler: [{ ...GIRDI, adet: 0 }], araParcalar: [{ ...ON, adet: 0 }], bitmis: { ...BITMIS, adet: 0 } };
    expect(yazmaEngeli(bos, cevap(null, null))).toBe('Yazılacak satır yok.');
    expect(yazmaEngeli({ ...bos, bitmis: BITMIS }, cevap(null, null))).toBe('Bitmiş parça sorusunu cevaplayın.');
    expect(yazmaEngeli({ ...bos, bitmis: BITMIS }, cevap(null, 'girme'))).toBeNull();
    expect(yazmaOzeti(bos, cevap(null, null))).toEqual([]);
    expect(yazmaEngeli({ ...bos, adimlar: [{ ...ADIM, secilen: 1 }] }, cevap(null, null))).toBeNull();
    expect(sayimSonucu({ toplam: 0, yazilan: 0, bekleyen: 0, nedenler: [] })).toBe('Yazılmayı bekleyen SmartES sayımı yok.');
  });
});

describe('Emrin devreye alma kayıtları (4760)', () => {
  const satir = { opNo: 20, oncekiOpNo: 10, adet: 25, miktar: '12.5', malzeme: 'ORN-HM-1', birim: 'kg' };
  const kayit = { id: 3, zaman: '2026-12-23T08:00:00Z', kisiAd: 'Örnek Kişi', onayli: false, hazirlayanAd: null, gerekce: 'ORN gerekçe', hammadde: 'dus' as const, bitmisKarari: 'gir' as const, geriAlma: null,
    satirlar: [{ ...satir, tur: 'fark' as const }, { ...satir, tur: 'girdi' as const }, { ...satir, tur: 'eksik' as const }, { ...satir, tur: 'fazla' as const }, { ...satir, tur: 'bitmis' as const }] };
  const PENCERE: DevreyeGeriAlmaOnizlemesi = { devreyeAlmaId: 3, emirNo: 'ORN-00007', engeller: [], uyarilar: [], sayilanlar: [] };
  const goster = (kayitlar: unknown[], g: { islemler?: string[]; pencere?: DevreyeGeriAlmaOnizlemesi; geriAl?: Response } = {}) => {
    const cagrilar: { yol: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      cagrilar.push({ yol, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : null });
      if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'Örnek Kişi', islemler: g.islemler ?? [] } });
      if (yol.endsWith('/geri-al')) return g.geriAl ?? json(200, { id: 3 });
      return json(200, yol.endsWith('/geri-alma') ? g.pencere ?? PENCERE : { kayitlar });
    }));
    return { cagrilar, ...render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><DevreyeKayitlari emirId={7} /></BildirimSaglayici></QueryClientProvider>) };
  };
  const YAZAR = { islemler: ['ayarlar.yaz'] };
  const ac = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Geri al' })); return within(await screen.findByRole('dialog')); };
  it('kim, ne zaman, gerekçe ve ne yazıldığı görünür; düşülmeyen hammadde öyle söylenir', async () => {
    goster([kayit]);
    const metin = (await screen.findByRole('table', { name: 'Devreye almalar' })).textContent ?? '';
    for (const m of ['Örnek Kişi', 'ORN gerekçe', 'OP 20 adedine 25 eklendi.', '25 adet için 12,5 kg ORN-HM-1 düşüldü', 'OP 20 önüne 25 ara parça girdi.', 'OP 20 önünden 25 ara parça düşüldü.', 'OP 20: 25 bitmiş parça depoya girdi.']) expect(metin).toContain(m);
    expect(kayitSatirlari({ ...kayit, hammadde: 'dusme', satirlar: [{ ...satir, tur: 'girdi' }] })).toEqual(['OP 20: 25 adetlik hammadde düşülmedi (depo sayılmış).']);
    expect(kayitSatirlari({ ...kayit, bitmisKarari: 'girme', satirlar: [{ ...satir, tur: 'bitmis' }] })).toEqual(['OP 20: 25 bitmiş parça depoya girilmedi (zaten kayıtlı ya da sevk edilmiş).']);
    expect(screen.queryByRole('button', { name: 'Geri al' }), 'ayar yazma yetkisi olmayan geri alamaz').toBeNull();
  });
  it('geri alma: yalnız geri alınmamış son kayıtta; gerekçe ister, geri alınmış kayıt kim, ne zaman ve neden geri alındığını söyler', async () => {
    const { cagrilar } = goster([{ ...kayit, id: 5, geriAlma: { zaman: '2026-12-23T09:00:00Z', kisiAd: 'Başka Kişi', gerekce: 'ORN yanlış' } }, kayit, { ...kayit, id: 2 }], YAZAR);
    expect((await screen.findByRole('table')).textContent).toMatch(/Geri alındı: .*Başka Kişi · ORN yanlış/);
    const pencere = await ac();
    fireEvent.click(await pencere.findByRole('button', { name: 'Geri al' }));
    expect(await pencere.findByText('Gerekçe yazın.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol.endsWith('/geri-al'))).toBe(false);
    fireEvent.change(pencere.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: ' ORN neden ' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.filter((c) => c.govde !== null)).toEqual([{ yol: '/smartes/devreye-alma/7/geri-al', govde: { devreyeAlmaId: 3, gerekce: 'ORN neden', sayimOnayi: false } }]);
    // Emrin adedi ve stoğu yeniden okunur.
    await waitFor(() => { expect(cagrilar.at(-1)?.yol.endsWith('/geri-al')).toBe(false); });
  });

  it('geri almayı durduran neden basmadan önce yazar ve düğme çıkmaz; sayılmış malzeme işaret ister; sunucu reddederse ileti görünür', async () => {
    goster([kayit], { ...YAZAR, pencere: { ...PENCERE, engeller: ['ORN parça yerinde değil'] } });
    let pencere = await ac();
    expect(await pencere.findByText('ORN parça yerinde değil')).toBeTruthy();
    expect(pencere.queryByRole('button', { name: 'Geri al' })).toBeNull();
    cleanup();
    goster([kayit], { ...YAZAR, pencere: { ...PENCERE, uyarilar: ['ORN uyarı'], sayilanlar: [{ malzeme: 'ORN-HM-1', sonSayim: '2026-12-23T10:00:00Z' }] }, geriAl: json(409, { kod: 'CAKISMA', mesaj: 'ORN arada değişti' }) });
    pencere = await ac();
    expect(await pencere.findByText('ORN uyarı')).toBeTruthy();
    expect(pencere.getByText(/ORN-HM-1: /)).toBeTruthy();
    const dugme = pencere.getByRole<HTMLButtonElement>('button', { name: 'Geri al' });
    expect(dugme.disabled).toBe(true);
    fireEvent.click(pencere.getByRole('checkbox', { name: /rafta olduğunu biliyorum/ }));
    fireEvent.change(pencere.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: 'ORN' } });
    fireEvent.click(dugme);
    expect(await screen.findByText('ORN arada değişti')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('ikinci kişi onayıyla yazılan kayıtta hazırlayan ve onaylayan birlikte görünür', async () => {
    goster([{ ...kayit, onayli: true, hazirlayanAd: 'Örnek Hazırlayan' }]);
    const metin = (await screen.findByRole('table', { name: 'Devreye almalar' })).textContent ?? '';
    for (const m of ['Hazırlayan: Örnek Hazırlayan', 'Onaylayan: Örnek Kişi']) expect(metin).toContain(m);
  });
  it('devreye alınmamış emirde bölüm çıkmaz', async () => {
    const { container } = goster([]);
    await waitFor(() => { expect(vi.mocked(fetch)).toHaveBeenCalled(); });
    expect(container.textContent).toBe('');
  });
});
