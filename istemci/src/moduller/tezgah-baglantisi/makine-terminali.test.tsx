import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { TezgahBaglantisiDurumCevabi, TezgahDurumu } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ORNEK_DURUM } from './fikstur.ts';
import { ORNEK_DURUS, ORNEK_SAYIM } from './fikstur-deneme.ts';
import type { TerminalDurumCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { act, waitFor } from '@testing-library/react';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { DURUS_TEZGAH_CALISIYOR, FARK_YOK_NOTU, IS_ACILMADAN_METNI, KIP_METNI, MakineTerminali, ONAY_DOGRUDAN, ONAY_KIP_KAPALI, ORNEK_TERMINAL_NOTU, SAYIM_BEKLIYOR_METNI } from './MakineTerminali.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Kurulum { sayim?: ReturnType<typeof ORNEK_SAYIM>; adres?: string; durum?: TezgahBaglantisiDurumCevabi; durusHata?: boolean; sayimHataSayisi?: number }
function ac({ sayim = ORNEK_SAYIM(), adres = '/tezgah-baglantisi/terminal?tezgah=ORN-T01', durum = ORNEK_DURUM(), durusHata = false, sayimHataSayisi = 0 }: Kurulum = {}) {
  const istekler: { yontem: string; adres: string }[] = [];
  let sayimHatasi = sayimHataSayisi;
  const hata = () => json(500, { kod: 'SUNUCU', mesaj: 'ORN sunucu hatası' } satisfies HataGovdesi);
  vi.stubGlobal('fetch', vi.fn(async (a: string, s?: RequestInit) => {
    istekler.push({ yontem: s?.method ?? 'GET', adres: a });
    if (a.includes('/deneme/sayim')) { if (sayimHatasi > 0) { sayimHatasi -= 1; return hata(); } return json(200, sayim); }
    if (a.includes('/deneme/durus')) return durusHata ? hata() : json(200, ORNEK_DURUS());
    if (a.endsWith('/tezgah-baglantisi/durum')) return json(200, durum);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={istemci}><BildirimSaglayici><MakineTerminali /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istekler;
}
const durumRengi = () => document.querySelector('.tc-terminal')?.getAttribute('data-durum');

// Süreler ve sıra fikstürdeki sabit anlardan gelir; ekran "şimdi"ye göre hesap yapmaz, saat yine de sabitlenir.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-08T09:00:00Z')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Örnek makine terminali (kart 4286)', () => {
  it('eşlenmiş tezgâhın süren işini, tezgâh sayımını, operatör sayısını ve farkı gösterir; not görünür', async () => {
    ac();
    const is = await screen.findByLabelText('Aktif iş');
    expect(within(is).getByText('ORN-IE-1044 · OP 30')).toBeTruthy();
    expect(within(is).getByText('Tezgâh sayımı')).toBeTruthy();
    expect(within(is).getByText('Operatör sağlam')).toBeTruthy();
    expect(within(is).getByText('+1')).toBeTruthy();
    expect(screen.getByText(ORNEK_TERMINAL_NOTU)).toBeTruthy();
    expect(await screen.findByText('O1204', { exact: false })).toBeTruthy();
  });

  it('bugünkü duruşlar sınıfıyla, en yenisi üstte listelenir', async () => {
    ac();
    const bolme = await screen.findByLabelText('Duruşlar');
    const satirlar = await within(bolme).findAllByRole('listitem');
    expect(within(satirlar[0]!).getByText('Neden sorulacak')).toBeTruthy();
    expect(within(bolme).getByText('Arıza')).toBeTruthy();
  });

  it('süren iş yoksa uydurmaz, "iş yok" der', async () => {
    const s = ORNEK_SAYIM();
    s.makineler[0]!.isler = s.makineler[0]!.isler.filter((i) => i.bitis !== null);
    ac({ sayim: s });
    expect(await screen.findByText(/terminalde açılmış iş yok/)).toBeTruthy();
    expect(screen.queryByText('Tezgâh sayımı')).toBeNull();
  });

  it('tezgâh seçilmeden pano açılır; karta basınca terminal, "Panoya dön" ile pano', async () => {
    const s = ORNEK_SAYIM();
    s.makineler.push({ ...s.makineler[0]!, cihazAdi: 'ORN-T05', makine: { id: 5, kod: 'ORN-M-005', ad: 'ORN torna 2' }, isler: [] });
    ac({ sayim: s, adres: '/tezgah-baglantisi/terminal' });
    const kart = await screen.findByRole('button', { name: /ORN-T05/ });
    expect(screen.getByRole('button', { name: /ORN-T01/ })).toBeTruthy();
    expect(screen.queryByLabelText('Aktif iş')).toBeNull();
    expect(await screen.findByText('1 duruşun nedeni sorulacak')).toBeTruthy();
    fireEvent.click(kart);
    expect(await screen.findByText(/terminalde açılmış iş yok/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Panoya dön' }));
    expect(await screen.findByRole('button', { name: /ORN-T05/ })).toBeTruthy();
    expect(screen.queryByLabelText('Aktif iş')).toBeNull();
  });

  it('panoda anlık değeri olmayan tezgâh renksiz ve "Bilinmiyor", süren işi yoksa "İş yok" yazar', async () => {
    const s = ORNEK_SAYIM();
    s.makineler.push({ ...s.makineler[0]!, cihazAdi: 'ORN-T77', makine: { id: 7, kod: 'ORN-M-007', ad: 'ORN okunmayan' }, isler: [] });
    ac({ sayim: s, adres: '/tezgah-baglantisi/terminal' });
    const kart = await screen.findByRole('button', { name: /ORN-T77/ });
    expect(kart.getAttribute('data-durum')).toBe('sirada');
    expect(within(kart).getByText('Bilinmiyor')).toBeTruthy();
    expect(within(kart).getByText('İş yok')).toBeTruthy();
    const dolu = await screen.findByRole('button', { name: /ORN-T01/ });
    await vi.waitFor(() => { expect(dolu.getAttribute('data-durum')).toBe('calisiyor'); });
    expect(within(dolu).queryByText('İş yok')).toBeNull();
  });

  it('eşlenmiş tezgâh yoksa Eşleme bölümüne yönlendirir', async () => {
    const s = ORNEK_SAYIM();
    s.makineler = s.makineler.map((m) => ({ ...m, makine: null }));
    ac({ sayim: s });
    expect(await screen.findByText(/Makineyle eşlenmiş tezgâh yok/)).toBeTruthy();
    expect(screen.queryByLabelText('Aktif iş')).toBeNull();
  });
  it('hurda alt satırda yazar; fark operatör sağlamıyla hesaplanmış değerdir', async () => {
    const s = ORNEK_SAYIM();
    Object.assign(s.makineler[0]!.isler[2]!, { hurda: 3, saglam: 9, farkAdet: 3 });
    ac({ sayim: s });
    const is = await screen.findByLabelText('Aktif iş');
    expect(within(is).getByText(/hurda 3/)).toBeTruthy();
    expect(within(is).getByText('9')).toBeTruthy();
    expect(within(is).getByText('+3')).toBeTruthy();
  });

  it('sayaç geri gittiyse "sayaç sıfırlandı" yazar, gitmediyse yazmaz', async () => {
    ac();
    expect(within(await screen.findByLabelText('Aktif iş')).getByText(/sayaç sıfırlandı/)).toBeTruthy();
    cleanup();
    const s = ORNEK_SAYIM();
    s.makineler[0]!.isler[2]!.sayacGeriGitti = false;
    ac({ sayim: s });
    expect(within(await screen.findByLabelText('Aktif iş')).queryByText(/sayaç sıfırlandı/)).toBeNull();
  });

  it('tezgâhın anlık değeri yoksa uydurmaz ve durum rengi verilmez', async () => {
    const d = ORNEK_DURUM();
    d.tezgahlar = [];
    ac({ durum: d });
    expect(await screen.findByText('Tezgâhın anlık değeri yok.')).toBeTruthy();
    expect(durumRengi()).toBe('sirada');
  });

  it.each([['calisiyor', 'calisiyor'], ['bekliyor', 'durakli'], ['alarm', 'durdu'], ['baglanti-yok', 'sirada']] as [TezgahDurumu, string][])(
    'tezgâh durumu %s terminal rengini %s yapar', async (hal, renk) => {
      const d = ORNEK_DURUM();
      d.tezgahlar[0]!.durum = hal;
      ac({ durum: d });
      await screen.findByLabelText('Aktif iş');
      await vi.waitFor(() => { expect(durumRengi()).toBe(renk); });
    });

  it('duruş hesabı alınamazsa "Duruş hesabı yok" der', async () => {
    ac({ durusHata: true });
    expect(await within(await screen.findByLabelText('Duruşlar')).findByText('Duruş hesabı yok.')).toBeTruthy();
  });

  it('sayım alınamazsa hata kutusu çıkar; Yeniden dene yeniden ister ve terminal açılır', async () => {
    const istekler = ac({ sayimHataSayisi: 1 });
    fireEvent.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByLabelText('Aktif iş')).toBeTruthy();
    expect(istekler.filter((i) => i.adres.includes('/deneme/sayim'))).toHaveLength(2);
  });
});

// Kart 4289: düğmeler üretim emrine yazar. Sunucu sahte; yazma yalnız beş komut ucuna ve Doğrudan kipin Yeniden dene ucuna gider.
const KOMUT_UCU = /\/api\/tezgah-baglantisi\/terminal\/ORN-T01\/(sayim-onayla|fire|durdur|devam|bitir|yeniden-dene)$/;
const IS = { emirId: 11, isEmriId: 21, durdu: false };
const ONAYLA = { kip: 'onayla' as const, bekleme: null, beklemeMetni: null, hata: null, kaynakReddi: null };
interface Yazan {
  terminal?: TerminalDurumCevabi[]; yetkili?: boolean; smartesli?: boolean; tezgahDurumu?: TezgahDurumu; komut?: { durum: number; govde: unknown };
}
function yazan({ terminal = [{ is: IS, fark: 3, tezgah: 10, terminal: 7, neden: null, ...ONAYLA }], yetkili = true, smartesli = false, tezgahDurumu = 'calisiyor', komut = { durum: 200, govde: { emirId: 11, isEmriId: 21 } } }: Yazan = {}) {
  const istekler: { yontem: string; adres: string; govde: unknown; kimlik?: string }[] = [];
  const durum = ORNEK_DURUM();
  const t = durum.tezgahlar.find((x) => x.cihazAdi === 'ORN-T01')!;
  if (!smartesli) t.smartes = null;
  t.durum = tezgahDurumu;
  let okuma = 0;
  vi.stubGlobal('fetch', vi.fn(async (a: string, s?: RequestInit) => {
    const yontem = s?.method ?? 'GET';
    const kimlik = (s?.headers as Record<string, string> | undefined)?.[ISTEK_KIMLIGI_BASLIGI];
    istekler.push({ yontem, adres: a, govde: typeof s?.body === 'string' ? JSON.parse(s.body) as unknown : undefined, ...(kimlik === undefined ? {} : { kimlik }) });
    if (a.endsWith('/api/oturum')) return json(200, { kullanici: { id: 1, ad: 'ORN Operatör', kullaniciAdi: 'orn', islemler: yetkili ? ['sayfa.tezgah-baglantisi', 'terminal.uret'] : ['sayfa.tezgah-baglantisi'], roller: [] } });
    if (yontem !== 'GET') return KOMUT_UCU.test(a) ? json(komut.durum, komut.govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    if (a.endsWith('/tezgah-baglantisi/terminal/ORN-T01')) { const c = terminal[Math.min(okuma, terminal.length - 1)]; okuma += 1; return json(200, c); }
    if (a.includes('/deneme/sayim')) return json(200, ORNEK_SAYIM());
    if (a.includes('/deneme/durus')) return json(200, ORNEK_DURUS());
    if (a.endsWith('/tezgah-baglantisi/durum')) return json(200, durum);
    if (a.includes('/hurda-nedenleri')) return json(200, { nedenler: [{ id: 4, kod: 'ORN-H', ad: 'ORN Ölçü dışı', aktif: true }] });
    if (a.includes('/durus-nedenleri')) return json(200, { nedenler: [{ id: 6, kod: 'ORN-D', ad: 'ORN Takım değişimi', aktif: true }] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter initialEntries={['/tezgah-baglantisi/terminal?tezgah=ORN-T01']}><QueryClientProvider client={istemci}><BildirimSaglayici><MakineTerminali /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  const yazmalar = () => istekler.filter((i) => i.yontem !== 'GET');
  const okumalar = () => istekler.filter((i) => i.yontem === 'GET' && i.adres.endsWith('/tezgah-baglantisi/terminal/ORN-T01')).length;
  return { istekler, yazmalar, okumalar };
}
const dugme = (ad: string) => within(screen.getByRole('group', { name: 'Operatör düğmeleri' })).getByRole('button', { name: new RegExp(`^${ad}`) }) as HTMLButtonElement;
const etkin = async (ad: string) => { await waitFor(() => { expect(dugme(ad).disabled).toBe(false); }); };

describe('Örnek makine terminali yazar (kart 4289)', () => {
  it('üst not düğmelerin gerçek kayıt yazdığını ve tezgâha komut gitmediğini söyler', async () => {
    yazan();
    expect(await screen.findByText(/Düğmeler gerçek üretim kaydı yazar/)).toBeTruthy();
    expect(screen.getByText(/Tezgâha hiçbir komut gönderilmez/)).toBeTruthy();
  });

  it('4623: kaynak ya da sahip kuralı kapatınca dört düğme pasif ve nedeni sunucudan yazar', async () => {
    yazan({ smartesli: true, terminal: [{ is: IS, fark: 3, tezgah: 10, terminal: 7, neden: null, ...ONAYLA, kaynakReddi: 'ORN SmartES başlattı; adet SmartES\'ten gelir.' }] });
    expect(await screen.findByText('ORN SmartES başlattı; adet SmartES\'ten gelir.')).toBeTruthy();
    for (const ad of ['Sayımı onayla', 'Duruş nedeni', 'Fire', 'Bitir']) expect(dugme(ad).disabled, ad).toBe(true);
    expect(screen.queryByText(KIP_METNI.onayla), 'kapalıyken kip satırı yok').toBeNull();
  });

  it('4623: SmartES makineyi okusa da sunucu kapatmıyorsa (Terminal + SmartES, sahip terminal) düğmeler açık', async () => {
    yazan({ smartesli: true, tezgahDurumu: 'bekliyor' });
    await etkin('Sayımı onayla');
    for (const ad of ['Duruş nedeni', 'Fire', 'Bitir']) expect(dugme(ad).disabled, ad).toBe(false);
  });

  it('4623: SmartES makineyi okusa da sunucu kapatmıyorsa (Terminal + SmartES, sahip terminal) düğmeler açık', async () => {
    yazan({ smartesli: true, tezgahDurumu: 'bekliyor' });
    await etkin('Sayımı onayla');
    for (const ad of ['Duruş nedeni', 'Fire', 'Bitir']) expect(dugme(ad).disabled, ad).toBe(false);
  });

  it('terminal yetkisi yoksa dört düğme pasif ve nedeni yazar', async () => {
    yazan({ yetkili: false });
    expect(await screen.findByText(/terminal yetkisi gerekir/)).toBeTruthy();
    for (const ad of ['Sayımı onayla', 'Duruş nedeni', 'Fire', 'Bitir']) expect(dugme(ad).disabled, ad).toBe(true);
  });

  it('kadran onay penceresiyle aynı sunucu sayılarını gösterir', async () => {
    yazan({ terminal: [{ is: IS, fark: 5, tezgah: 41, terminal: 36, neden: null, ...ONAYLA }] });
    const bolge = await screen.findByRole('region', { name: 'Aktif iş' });
    expect(await within(bolge).findByText('+5')).toBeTruthy();
    expect(within(bolge).getByText('41')).toBeTruthy();
    expect(within(bolge).getByText('36')).toBeTruthy();
  });

  it('fark 0 ya da sunucu farkı yoksa onay pasif ve nedeni yazar; tezgâh çalışırken duruş nedeni pasif ve nedeni yazar', async () => {
    yazan({ terminal: [{ is: IS, fark: 0, tezgah: 7, terminal: 7, neden: null, ...ONAYLA }] });
    expect(await screen.findByText(`Sayımı onayla: ${FARK_YOK_NOTU}`)).toBeTruthy();
    expect(dugme('Sayımı onayla').disabled).toBe(true);
    expect(screen.getByText(`Duruş nedeni: ${DURUS_TEZGAH_CALISIYOR}`)).toBeTruthy();
    expect(dugme('Duruş nedeni').disabled).toBe(true);
    await etkin('Fire');
    cleanup();
    yazan({ terminal: [{ is: IS, fark: null, tezgah: null, terminal: null, neden: 'ORN sayaç sıfırlandı', ...ONAYLA }] });
    expect(await screen.findByText('Sayımı onayla: ORN sayaç sıfırlandı')).toBeTruthy();
    expect(dugme('Sayımı onayla').disabled).toBe(true);
  });

  it('onay penceresi sunucunun sayılarını gösterir, gövde {fark} gider, başarıda sayılar yeniden okunur', async () => {
    const k = yazan();
    await etkin('Sayımı onayla');
    fireEvent.click(dugme('Sayımı onayla'));
    const p = await screen.findByRole('dialog');
    expect(within(p).getByText('10')).toBeTruthy();
    expect(within(p).getByText('7')).toBeTruthy();
    const once = k.okumalar();
    fireEvent.click(within(p).getByRole('button', { name: /3 sağlam yaz/ }));
    await waitFor(() => { expect(k.yazmalar()).toHaveLength(1); });
    expect(k.yazmalar()[0]).toMatchObject({ yontem: 'POST', govde: { fark: 3 } });
    expect(k.yazmalar()[0]!.adres).toMatch(/\/sayim-onayla$/);
    await waitFor(() => { expect(k.okumalar()).toBeGreaterThan(once); });
  });

  it('ret (fark değişti) mesajı pencerede kalır, sayılar ve düğme etiketi yenilenir', async () => {
    yazan({
      terminal: [{ is: IS, fark: 3, tezgah: 10, terminal: 7, neden: null, ...ONAYLA }, { is: IS, fark: 2, tezgah: 10, terminal: 8, neden: null, ...ONAYLA }],
      komut: { durum: 409, govde: { kod: 'CAKISMA', mesaj: 'ORN fark değişti' } },
    });
    await etkin('Sayımı onayla');
    fireEvent.click(dugme('Sayımı onayla'));
    const p = await screen.findByRole('dialog');
    fireEvent.click(within(p).getByRole('button', { name: /3 sağlam yaz/ }));
    expect(await within(p).findByText('ORN fark değişti')).toBeTruthy();
    expect(await within(p).findByRole('button', { name: /2 sağlam yaz/ })).toBeTruthy();
    expect(within(p).getByText('8')).toBeTruthy();
  });

  it('fire: neden seçilmeden yazılmaz; gövde adet ve neden', async () => {
    const k = yazan();
    await etkin('Fire');
    fireEvent.click(dugme('Fire'));
    const p = await screen.findByRole('dialog');
    const yaz = within(p).getByRole('button', { name: /Fireyi yaz/ }) as HTMLButtonElement;
    expect(yaz.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/Adet/), { target: { value: '2' } });
    await within(p).findByRole('option', { name: 'ORN Ölçü dışı' });
    fireEvent.change(within(p).getByLabelText(/Fire nedeni/), { target: { value: '4' } });
    expect(yaz.disabled).toBe(false);
    fireEvent.click(yaz);
    await waitFor(() => { expect(k.yazmalar()).toHaveLength(1); });
    expect(k.yazmalar()[0]).toMatchObject({ govde: { adet: 2, hurdaNedeniId: 4 } });
    expect(k.yazmalar()[0]!.adres).toMatch(/\/fire$/);
  });

  it('duruş: tezgâh duruyorsa neden seçilip yazılır (an gönderilmez); iş durduysa Devam yazar', async () => {
    const k = yazan({ tezgahDurumu: 'bekliyor' });
    await etkin('Duruş nedeni');
    fireEvent.click(dugme('Duruş nedeni'));
    const p = await screen.findByRole('dialog');
    await within(p).findByRole('option', { name: 'ORN Takım değişimi' });
    expect((within(p).getByRole('button', { name: /İşi durdur/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/Duruş nedeni/), { target: { value: '6' } });
    fireEvent.click(within(p).getByRole('button', { name: /İşi durdur/ }));
    await waitFor(() => { expect(k.yazmalar()).toHaveLength(1); });
    expect(k.yazmalar()[0]!.govde).toEqual({ durusNedeniId: 6 });
    cleanup();
    const d = yazan({ terminal: [{ is: { ...IS, durdu: true }, fark: null, tezgah: null, terminal: null, neden: 'İş durdu; sayım için önce devam edin.', ...ONAYLA }] });
    await etkin('Devam');
    expect(dugme('Fire').disabled).toBe(true);
    expect(dugme('Bitir').disabled).toBe(true);
    fireEvent.click(dugme('Devam'));
    await waitFor(() => { expect(d.yazmalar()).toHaveLength(1); });
    expect(d.yazmalar()[0]!.adres).toMatch(/\/devam$/);
  });

  it('Bitir basılı tutulmadan yazmaz; 1200 ms tutulunca bitir gider', async () => {
    const k = yazan();
    await etkin('Bitir');
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] });
    const b = dugme('Bitir');
    fireEvent.pointerDown(b);
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.pointerUp(b);
    expect(k.yazmalar()).toHaveLength(0);
    fireEvent.pointerDown(b);
    act(() => { vi.advanceTimersByTime(1300); });
    vi.useRealTimers();
    await waitFor(() => { expect(k.yazmalar()).toHaveLength(1); });
    expect(k.yazmalar()[0]!.adres).toMatch(/\/bitir$/);
  });

  it('Devam reddi düğmelerin altında uyarı olarak yazar', async () => {
    yazan({
      terminal: [{ is: { ...IS, durdu: true }, fark: null, tezgah: null, terminal: null, neden: 'İş durdu; sayım için önce devam edin.', ...ONAYLA }],
      komut: { durum: 409, govde: { kod: 'CAKISMA', mesaj: 'ORN devam reddedildi' } satisfies HataGovdesi },
    });
    await etkin('Devam');
    fireEvent.click(dugme('Devam'));
    expect((await screen.findByRole('alert')).textContent).toContain('ORN devam reddedildi');
  });

  it('her komut istek kimliğiyle gider; iki basış iki ayrı kimlik', async () => {
    const k = yazan();
    for (let i = 0; i < 2; i += 1) {
      await etkin('Fire');
      fireEvent.click(dugme('Fire'));
      const p = await screen.findByRole('dialog');
      fireEvent.change(within(p).getByLabelText(/Adet/), { target: { value: '1' } });
      await within(p).findByRole('option', { name: 'ORN Ölçü dışı' });
      fireEvent.change(within(p).getByLabelText(/Fire nedeni/), { target: { value: '4' } });
      fireEvent.click(within(p).getByRole('button', { name: /Fireyi yaz/ }));
      await waitFor(() => { expect(k.yazmalar()).toHaveLength(i + 1); });
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    }
    const kimlikler = k.yazmalar().map((y) => y.kimlik);
    expect(kimlikler.every((x) => typeof x === 'string' && x.length > 0)).toBe(true);
    expect(new Set(kimlikler).size).toBe(2);
  });

  it('ekran yalnız komut uçlarına yazar', async () => {
    const k = yazan({ tezgahDurumu: 'bekliyor' });
    await etkin('Fire');
    fireEvent.click(dugme('Sayımı onayla'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /3 sağlam yaz/ }));
    await waitFor(() => { expect(k.yazmalar().length).toBeGreaterThan(0); });
    expect(k.yazmalar().every((y) => KOMUT_UCU.test(y.adres))).toBe(true);
    expect(k.istekler.filter((i) => i.yontem !== 'GET' && !KOMUT_UCU.test(i.adres))).toEqual([]);
  });
});

// Kart 4289 D3: sayım yazımı kipi ve Doğrudan kipte bekleyen makine.
describe('Örnek makine terminali sayım yazımı kipi (kart 4289 D3)', () => {
  const durumu = (ek: Partial<TerminalDurumCevabi>): TerminalDurumCevabi => ({ is: IS, fark: 3, tezgah: 10, terminal: 7, neden: null, ...ONAYLA, ...ek });

  it('kip satırı sunucunun kipini yazar; Onayla kipinde onay açık', async () => {
    yazan();
    expect(await screen.findByText(KIP_METNI.onayla)).toBeTruthy();
    await etkin('Sayımı onayla');
  });

  it('Kapalı kipte onay pasif ve nedeni yazar; öteki düğmeler açık', async () => {
    yazan({ terminal: [durumu({ kip: 'kapali' })] });
    expect(await screen.findByText(KIP_METNI.kapali)).toBeTruthy();
    expect(screen.getByText(`Sayımı onayla: ${ONAY_KIP_KAPALI}`)).toBeTruthy();
    expect(dugme('Sayımı onayla').disabled).toBe(true);
    await etkin('Fire');
  });

  it('Doğrudan kipte beklemeyen makinede onay pasif; bekleme kutusu yok', async () => {
    yazan({ terminal: [durumu({ kip: 'dogrudan' })] });
    expect(await screen.findByText(KIP_METNI.dogrudan)).toBeTruthy();
    expect(screen.getByText(`Sayımı onayla: ${ONAY_DOGRUDAN}`)).toBeTruthy();
    expect(dugme('Sayımı onayla').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Yeniden dene/ })).toBeNull();
  });

  it('Doğrudan kipte büyük farkta onay açılır; bekleme nedeni görünür, Yeniden dene yok (her turda yeniden bakılır)', async () => {
    yazan({ terminal: [durumu({ kip: 'dogrudan', bekleme: 'buyuk-fark', beklemeMetni: 'ORN büyük fark; onay bekliyor.' })] });
    expect(await screen.findByText('ORN büyük fark; onay bekliyor.')).toBeTruthy();
    await etkin('Sayımı onayla');
    expect(screen.queryByRole('button', { name: /Yeniden dene/ })).toBeNull();
  });

  it('aşımda onay açık ve Yeniden dene görünür', async () => {
    yazan({ terminal: [durumu({ kip: 'dogrudan', bekleme: 'asim', beklemeMetni: 'ORN aşım.' })] });
    expect(await screen.findByText('ORN aşım.')).toBeTruthy();
    await etkin('Sayımı onayla');
    expect(screen.getByRole('button', { name: /Yeniden dene/ })).toBeTruthy();
  });

  it('hata bekleyen makinede hata metni yazar; Yeniden dene gövdesiz, istek kimliğiyle gider ve durum yeniden okunur', async () => {
    const k = yazan({
      terminal: [durumu({ kip: 'dogrudan', bekleme: 'hata', beklemeMetni: 'ORN yazılamadı.', hata: 'ORN ret' }), durumu({ kip: 'dogrudan' })],
      komut: { durum: 200, govde: { bekleme: null } },
    });
    expect(await screen.findByText('ORN yazılamadı. (ORN ret)')).toBeTruthy();
    expect(dugme('Sayımı onayla').disabled).toBe(true);
    const once = k.okumalar();
    fireEvent.click(screen.getByRole('button', { name: /Yeniden dene/ }));
    await waitFor(() => { expect(k.yazmalar()).toHaveLength(1); });
    expect(k.yazmalar()[0]!.adres).toMatch(/\/yeniden-dene$/);
    expect(typeof k.yazmalar()[0]!.kimlik).toBe('string');
    await waitFor(() => { expect(k.okumalar()).toBeGreaterThan(once); });
    await waitFor(() => { expect(screen.queryByText('ORN yazılamadı. (ORN ret)')).toBeNull(); });
  });

  it('terminal yetkisi yoksa bekleme nedeni görünür, Yeniden dene görünmez', async () => {
    yazan({ yetkili: false, terminal: [durumu({ kip: 'dogrudan', bekleme: 'kisi-yok', beklemeMetni: 'ORN kişi yok.' })] });
    expect(await screen.findByText('ORN kişi yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeniden dene/ })).toBeNull();
  });
});

// Kart 4289 D4: iş açılmadan çalışan tezgâh ve Doğrudan kipte bekleyen sayım (sunucunun makine uyarısı).
describe('Örnek makine terminali makine uyarıları (kart 4289 D4)', () => {
  const uyarili = () => {
    const s = ORNEK_SAYIM();
    s.makineler.push({ ...s.makineler[0]!, cihazAdi: 'ORN-T05', makine: { id: 5, kod: 'ORN-M-005', ad: 'ORN torna 2' }, isler: [] });
    const d = ORNEK_DURUM();
    d.makineUyarilari = [
      { cihazAdi: 'ORN-T05', isAcilmadan: { bas: '2026-12-08T08:40:00Z' }, bekleme: null, beklemeMetni: null },
      { cihazAdi: 'ORN-T01', isAcilmadan: null, bekleme: 'hata', beklemeMetni: 'ORN yazılamadı.' },
    ];
    return { sayim: s, durum: d };
  };

  it('panoda iş açılmadan çalışan kartta ve sayımı bekleyen kartta uyarı rozeti; uyarısız kartta yok', async () => {
    ac({ ...uyarili(), adres: '/tezgah-baglantisi/terminal' });
    const t05 = await screen.findByRole('button', { name: /ORN-T05/ });
    expect(within(t05).getByText(IS_ACILMADAN_METNI)).toBeTruthy();
    expect(within(t05).queryByText(SAYIM_BEKLIYOR_METNI)).toBeNull();
    const t01 = screen.getByRole('button', { name: /ORN-T01/ });
    expect(within(t01).getByText(SAYIM_BEKLIYOR_METNI)).toBeTruthy();
    expect(within(t01).queryByText(IS_ACILMADAN_METNI)).toBeNull();
  });

  it('terminalde iş açılmadan çalışıyorsa üstte uyarı satırı başlangıç anıyla; uyarısız tezgâhta yok', async () => {
    ac({ ...uyarili(), adres: '/tezgah-baglantisi/terminal?tezgah=ORN-T05' });
    const uyari = await screen.findByRole('alert');
    // Örnek tezgâh SmartES'e bağlı: iş SmartES terminalinden açılır (alttaki kapalı nedeniyle aynı yer; Arayüz D4 b1).
    expect(uyari.textContent).toMatch(new RegExp(`^${IS_ACILMADAN_METNI} \\(.+ itibarıyla\\)\\. İşi SmartES terminalinden açın\\.$`));
    cleanup();
    const smartessiz = uyarili();
    smartessiz.durum.tezgahlar.find((t) => t.cihazAdi === 'ORN-T05')!.smartes = null;
    ac({ ...smartessiz, adres: '/tezgah-baglantisi/terminal?tezgah=ORN-T05' });
    expect((await screen.findByRole('alert')).textContent).toMatch(/\. İşi Üretim Terminali'nden açın\.$/);
    cleanup();
    ac({ adres: '/tezgah-baglantisi/terminal?tezgah=ORN-T05', sayim: uyarili().sayim });
    expect(await screen.findByText(/terminalde açılmış iş yok/)).toBeTruthy();
    expect(screen.queryByText(new RegExp(IS_ACILMADAN_METNI))).toBeNull();
  });
});

