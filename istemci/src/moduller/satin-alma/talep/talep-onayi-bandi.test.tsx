import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepOnayKarari, TalepOnayiBandi, statuMetni } from './TalepOnayiBandi.tsx';
import { TalepListesi } from './TalepListesi.tsx';
import { TalepSayfasi } from './TalepSayfasi.tsx';

// 4416 a: talep edenin ekranında talep onayı. Kişiler ve kalemler uydurmadır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const talep = (ek: Partial<Talebim> = {}): Talebim => ({
  id: '00000000-0000-4000-8000-000000000001', no: 'ST-2026-001', baslik: 'Deneme talep', durum: 'talep_onayda', statu: 'onay_bekliyor',
  ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', surum: 4,
  kalemler: [{ ad: 'Deneme kalem', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const sar = (cocuk: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>{cocuk}</BildirimSaglayici></QueryClientProvider>,
);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4420 talep edenin ekranı', () => {
  it('rozet sunucunun statüsüdür; reddedilen talep "Reddedildi, sahibinde"; statü yoksa durumun adı', () => {
    expect(statuMetni(talep())).toBe('2. onay bekliyor');
    expect(statuMetni(talep({ talepOnayiReddi: 'birim yok' }))).toBe('Reddedildi, sahibinde');
    expect(statuMetni(talep({ durum: 'siparis_verildi', statu: 'kismi_geldi' }))).toBe('Kısmi geldi');
    expect(statuMetni({ durum: 'teklif_isteniyor' })).toBe('Teklif toplanıyor');
  });

  it('Talepler tablosunda Durum rozeti statüyü yazar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, {})));
    sar(<MemoryRouter><TalepListesi talepler={[talep({ talepOnayiReddi: 'birim yok' })]} onTalepler={[]} yukleniyor={false} durum="acik" durumYaz={() => undefined} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText('Reddedildi, sahibinde').length).toBeGreaterThan(0));
  });

  it('4642: Teklif onaylandı rozeti tamamlanmış adım tonunda; Teklif onayında uyarı tonunda kalır', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, {})));
    const t2 = talep({ id: '00000000-0000-4000-8000-000000000002', no: 'ST-2026-002', durum: 'onayda', statu: 'secim_onayinda' });
    sar(<MemoryRouter><TalepListesi talepler={[talep({ durum: 'onayda', statu: 'teklif_onaylandi' }), t2]} onTalepler={[]} yukleniyor={false} durum="acik" durumYaz={() => undefined} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText('Teklif onaylandı').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Teklif onaylandı')[0]!.closest('.tc-rozet')?.className).toContain('tc-rozet-tamam');
    expect(screen.getAllByText('Teklif onayında')[0]!.closest('.tc-rozet')?.className).toContain('tc-rozet-uyari');
  });

  it('bekleyen talepte yalnız bilgi, düğme yok', () => {
    sar(<TalepOnayiBandi t={talep()} />);
    expect(screen.getByText(/Onaylanınca satın almaya düşer/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeniden gönder/ })).toBeNull();
  });

  it('reddedilen talepte ret notu ve Yeniden gönder; düğme onaya-gonder ucuna sürümle gider', async () => {
    const gonderilen: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
      gonderilen.push({ adres, govde: JSON.parse(String(i?.body ?? 'null')) });
      return json(200, {});
    }));
    sar(<TalepOnayiBandi t={talep({ talepOnayiReddi: 'birim yok' })} />);
    expect(screen.getByText(/Ret notu: birim yok/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Yeniden gönder/ }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.adres).toContain('/satin-alma-talepleri/00000000-0000-4000-8000-000000000001/onaya-gonder');
    expect(gonderilen[0]!.govde).toEqual({ surum: 4 });
  });
});

// 4665: talep onayı talebin sayfasındaki bantta (Not, Onayla, Reddet). Bant yüklenmeden ve dört gözde kendi talebinde kapalıdır.
const bant = (t: Talebim, hazir = true) => { const bitti = vi.fn(); sar(<TalepOnayKarari t={t} sira="onay" hazir={hazir} bitti={bitti} />); return bitti; };
const yazilan = () => {
  const l: { adres: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => { l.push({ adres, govde: JSON.parse(String(i?.body ?? 'null')) }); return json(200, {}); }));
  return l;
};
describe('4665 talep onayı bandı', () => {
  it('Onayla talep-onayi ucuna sonuç, not ve sürümle gider; karar sonrası dönülür', async () => {
    const l = yazilan();
    const bitti = bant(talep({ benim: false }));
    expect(screen.getByRole('region', { name: 'Talep onayı' }).textContent).toContain('2. onay bekliyor');
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(l).toHaveLength(1));
    expect(l[0]!.adres).toContain('/satin-alma-talepleri/00000000-0000-4000-8000-000000000001/talep-onayi');
    expect(l[0]!.govde).toEqual({ sonuc: 'onay', notlar: '', surum: 4, asama: 'onay' });
    await waitFor(() => expect(bitti).toHaveBeenCalledTimes(1));
  });

  it('Reddet notsuz gönderilmez, hata yazılır; notla ret gider', async () => {
    const l = yazilan();
    bant(talep({ benim: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Reddet' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Ret nedenini');
    expect(l).toEqual([]);
    fireEvent.change(screen.getByLabelText(/Not/), { target: { value: 'Miktar yanlış' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reddet' }));
    await waitFor(() => expect(l.map((x) => x.govde)).toEqual([{ sonuc: 'ret', notlar: 'Miktar yanlış', surum: 4, asama: 'onay' }]));
  });

  it('T12: sayfa yüklenmeden Onayla ve Reddet kapalı, neden yazılı; yüklenince açık', () => {
    const l = yazilan();
    bant(talep({ benim: false }), false);
    const kapali = () => [screen.getByRole('button', { name: 'Onayla' }), screen.getByRole('button', { name: 'Reddet' })].map((d) => (d as HTMLButtonElement).disabled);
    expect(kapali()).toEqual([true, true]);
    expect(screen.getByRole('status').textContent).toContain('yükleniyor');
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    expect(l).toEqual([]);
    cleanup();
    bant(talep({ benim: false }));
    expect(kapali()).toEqual([false, false]);
  });

  it('5124: yeniden onayda kaldıran, gerekçe ve doğru sonuç yazar; onaydan sonra kaldığı yerden sürer', async () => {
    yazilan();
    const yenidenOnay = { kisiAdi: 'ORN Alıcı', zaman: '2026-12-02T09:00:00Z', gerekce: 'ORN ölçü değişti' };
    const t = talep({ benim: false, yenidenOnay, teklifOzeti: { soruldu: 3, fiyatVeren: 1 } });
    bant(t);
    const metin = screen.getByRole('region', { name: 'Talep onayı' }).textContent;
    expect(metin).toMatch(/Yeniden 2. onay bekliyor.*Onayı ORN Alıcı .* kaldırdı\. Gerekçe: ORN ölçü değişti.*kaldığı yerden sürer\. Teklifler duruyor\./);
    expect(metin).not.toContain('satın almaya düşer');
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    expect(await screen.findByText(/onaylandı; kaldığı yerden sürüyor/)).toBeTruthy();
    cleanup();
    sar(<TalepOnayiBandi t={{ ...t, teklifOzeti: null }} />);
    expect(screen.getByText('Yeniden 2. onay bekliyor')).toBeTruthy();
    expect(screen.queryByText(/teklif istenmez|Teklifler duruyor/)).toBeNull();
  });

  it('5124: içeriği değiştiren onay yetkilisinde Onayla kapalı, neden yazılı; Reddet açık', () => {
    const l = yazilan();
    bant(talep({ benim: false, kendiOnaylayamaz: true, degistirenOnaylayamaz: true }));
    expect(['Onayla', 'Reddet'].map((ad) => (screen.getByRole('button', { name: ad }) as HTMLButtonElement).disabled)).toEqual([true, false]);
    expect(screen.getByRole('status').textContent).toBe('Bu talebi siz değiştirdiniz; başka bir yetkili onaylar.');
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    expect(l).toEqual([]);
  });

  it('4918: sürüm gelmediyse karar gönderilmez, neden yazılı', () => {
    const l = yazilan();
    bant(talep({ benim: false, surum: undefined }));
    expect(['Onayla', 'Reddet'].map((ad) => (screen.getByRole('button', { name: ad }) as HTMLButtonElement).disabled)).toEqual([true, true]);
    expect(screen.getByRole('status').textContent).toContain('şu an karar verilemez');
    expect(l).toEqual([]);
  });

  it('T13: dört göz açıkken kendi talebinde düğmeler kapalı ve neden yazılı; kapalıyken kendi talebi ayrıca sorulur (4661 D2)', async () => {
    const l = yazilan();
    bant(talep({ benim: true, kendiOnaylayamaz: true }));
    expect((screen.getByRole('button', { name: 'Onayla' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Dört göz açık');
    cleanup();
    bant(talep({ benim: true, kendiOnaylayamaz: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Kendi talebinizi onaylıyor musunuz?' });
    expect(pencere.textContent).toContain('Bu talebi siz açtınız');
    expect(l).toEqual([]);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(l.map((x) => x.govde)).toEqual([{ sonuc: 'onay', notlar: '', surum: 4, asama: 'onay' }]));
  });
});

// 4542 a (Test bakışı): tuş sayfaya gitmez, pencereyi açar; adres değişmez. Onaycının oturumu önceden yazılır.
function Adres() { return <output data-testid="adres">{useLocation().pathname + useLocation().search}</output>; }
const onayciIle = (cocuk: React.ReactNode) => {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 9, ad: 'Deneme Onaycı', islemler: ['sayfa.satin-alma', 'satin-alma.oku', 'satin-alma.onayla'] });
  return render(<MemoryRouter initialEntries={['/satin-alma/talepler']}><QueryClientProvider client={q}><BildirimSaglayici>{cocuk}<Adres /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
};

describe('4665 (T11, Risk 1) İncele ve onayla', () => {
  it('Talepler tablosunda tek tuş talebin sayfasına gider; satırda Onayla ve Reddet yok, karar yazılmaz', async () => {
    const l = yazilan();
    onayciIle(<TalepListesi talepler={[talep({ benim: false })]} onTalepler={[]} yukleniyor={false} durum="acik" durumYaz={() => undefined} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'İncele ve onayla' }))[0]!);
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/talepler?talep=00000000-0000-4000-8000-000000000001');
    expect(screen.queryAllByRole('button', { name: /talebi (onayla|reddet)/ })).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(l.filter((x) => x.adres.includes('talep-onayi'))).toEqual([]);
  });

  it('talep sayfasında başlıkta onay tuşu yok; bant süreç yüklenince açılır', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (adres.includes('/surec')
      ? json(200, { talepId: talep().id, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] }) : json(404, {}))));
    onayciIle(<TalepSayfasi t={talep({ benim: false })} geri={() => undefined} duzenle={() => undefined} />);
    expect(screen.queryByRole('button', { name: /Talebi onayla|İncele ve onayla/ })).toBeNull();
    const onayla = within(screen.getByRole('region', { name: 'Talep onayı' })).getByRole('button', { name: 'Onayla' }) as HTMLButtonElement;
    await waitFor(() => expect(onayla.disabled).toBe(false));
  });
});

// 4557: Talepler tablosunun İşlem sütununda onay adımında Onayla ve Reddet; fiyat onayı aynı pencerede kararın özetiyle, karar-onayi ucuna.
const KARAR = '00000000-0000-4000-8000-0000000000a1';
const butcesiz = { asimiOnaylar: false, talepler: [] };
const degerlendirme = {
  butce: [], kurKaynagi: 'guncel', kurKilidi: null, kilitUyarisi: null, agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 },
  teklifler: [KARAR, '00000000-0000-4000-8000-0000000000a2'].map((teklifId, i) => ({
    teklifId, firmaId: i + 1, disarida: null, kur: null, toplam: i ? '100' : '120', tlToplam: i ? '100' : '120', bugunkuDeger: null, vadeKazanci: null,
    vadeHesabaKatilmadi: false, kapsanan: 1, tumKalemler: true, termin: 7, gecikmeGun: null, puan: 80,
    kriterPuani: { maliyet: 50, termin: null, tedarikci: null, garanti: 10 }, satirlar: [],
  })),
  sira: [], oneri: null, bolme: null, karar: { tlToplam: '120', bugunkuDeger: '120', basamak: 'Deneme müdürü', firmalar: ['Deneme Tedarik A'] },
};
describe('4557 Talepler tablosunda Onayla ve Reddet', () => {
  it('kendi talebinde düğme yok; onay işlemi olmayan görmez', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(404, {})));
    onayciIle(<TalepListesi talepler={[talep({ benim: true })]} onTalepler={[]} yukleniyor={false} durum="acik" durumYaz={() => undefined} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
    await screen.findAllByText('ST-2026-001');
    expect(screen.queryAllByRole('button', { name: /talebi (onayla|reddet)|İncele ve onayla/ })).toEqual([]);
  });

  it('4918: sürüm gelmediyse fiyat kararı gönderilmez, neden yazılı', async () => {
    const yazmalar: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => { if (i?.method === 'POST') yazmalar.push(adres); return json(200, adres.includes('/satin-alma-onay-butcesi') ? butcesiz : degerlendirme); }));
    onayciIle(<TalepListesi talepler={[talep({ benim: false, durum: 'onayda', statu: undefined, kararOnayli: false, surum: undefined })]} onTalepler={[]} yukleniyor={false} durum="acik" durumYaz={() => undefined}
      sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'ST-2026-001 fiyatı onayla' }))[0]!);
    const onayla = within(await screen.findByRole('dialog')).getByRole<HTMLButtonElement>('button', { name: 'Onayla' });
    await waitFor(() => { expect(onayla.disabled).toBe(false); });
    fireEvent.click(onayla);
    expect((await screen.findByRole('alert')).textContent).toContain('şu an karar verilemez');
    expect(yazmalar).toEqual([]);
  });

  it('4920: pencere yeniden açılınca tutar baştan okunur; okunurken eski tutar görünmez ve Onayla kapalıdır', async () => {
    const bekleyen: ((r: Response) => void)[] = [];
    vi.stubGlobal('fetch', vi.fn((adres: string) => (adres.includes('/satin-alma-onay-butcesi') ? Promise.resolve(json(200, butcesiz)) : new Promise<Response>((coz) => { bekleyen.push(coz); }))));
    onayciIle(<TalepListesi talepler={[talep({ benim: false, durum: 'onayda', statu: undefined, kararOnayli: false })]} onTalepler={[]} yukleniyor={false} durum="acik" durumYaz={() => undefined}
      sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
    const ac = async () => { fireEvent.click((await screen.findAllByRole('button', { name: 'ST-2026-001 fiyatı onayla' }))[0]!); return screen.findByRole('dialog'); };
    const onaylaKapali = (d: HTMLElement) => within(d).getByRole<HTMLButtonElement>('button', { name: 'Onayla' }).disabled;
    const ilk = await ac();
    expect(onaylaKapali(ilk)).toBe(true);
    await waitFor(() => { expect(bekleyen).toHaveLength(1); });
    bekleyen[0]!(json(200, degerlendirme));
    await waitFor(() => { expect(ilk.textContent).toContain('120,00 TL'); });
    expect(onaylaKapali(ilk)).toBe(false);
    fireEvent.click(within(ilk).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const ikinci = await ac();
    await waitFor(() => { expect(bekleyen).toHaveLength(2); });
    expect(ikinci.textContent).not.toContain('120,00');
    expect(onaylaKapali(ikinci)).toBe(true);
  });

  it('fiyat onayında pencere kararın tedarikçisini, tutarını ve en düşük teklifi gösterir; Reddet notla karar-onayi ucuna gider', async () => {
    const gonderilen: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
      if (adres.includes('/degerlendirme')) return json(200, degerlendirme);
      if (adres.includes('/satin-alma-onay-butcesi')) return json(200, butcesiz);
      gonderilen.push({ adres, govde: JSON.parse(String(i?.body ?? 'null')) });
      return json(200, {});
    }));
    onayciIle(<TalepListesi talepler={[talep({ benim: false, durum: 'onayda', statu: undefined, kararOnayli: false })]} onTalepler={[]} yukleniyor={false} durum="acik" durumYaz={() => undefined}
      sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'ST-2026-001 fiyatı reddet' }))[0]!);
    const pencere = await screen.findByRole('dialog');
    await waitFor(() => expect(pencere.textContent).toContain('Deneme Tedarik A'));
    expect(pencere.textContent).toMatch(/Karar tutarı.*120,00/);
    expect(pencere.textContent).toMatch(/En düşük teklif.*100,00.*fark.*20,00/);
    expect(screen.getByRole('link', { name: 'Karşılaştırmayı aç' }).getAttribute('href')).toBe('/satin-alma/onaylar?talep=00000000-0000-4000-8000-000000000001');
    fireEvent.change(screen.getByLabelText(/Not/), { target: { value: 'Fiyat yüksek' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reddet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.adres).toContain('/satin-alma-talepleri/00000000-0000-4000-8000-000000000001/karar-onayi');
    expect(gonderilen[0]!.govde).toEqual({ sonuc: 'ret', notlar: 'Fiyat yüksek', surum: 4 });
  });

  it('4947: bütçeyi aşan kararda Onayla yalnız aşımı onaylayabilene açılır; ret açık kalır; bütçe, kalan ve bu alım yazılı', async () => {
    const satir = { yil: 2030, birim: 'Deneme Üretim', birimYazili: true, kalem: 'Üretim maliyeti', durum: 'asiyor', butce: '100.00', kalan: '20.00', buAlim: '120.00', kursuz: 0 };
    const ac = async (asimiOnaylar: boolean) => {
      cleanup();
      vi.stubGlobal('fetch', vi.fn(async (adres: string) => json(200, adres.includes('/satin-alma-onay-butcesi') ? { asimiOnaylar, talepler: [{ talepId: '00000000-0000-4000-8000-000000000001', satirlar: [satir] }] } : degerlendirme)));
      onayciIle(<TalepListesi talepler={[talep({ benim: false, durum: 'onayda', statu: undefined, kararOnayli: false })]} onTalepler={[]} yukleniyor={false} durum="acik" durumYaz={() => undefined}
        sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
      fireEvent.click((await screen.findAllByRole('button', { name: 'ST-2026-001 fiyatı onayla' }))[0]!);
      const pencere = await screen.findByRole('dialog');
      await waitFor(() => { expect(pencere.textContent).toMatch(/Bütçe aşımı.*100,00.*kalan.*20,00.*bu alım.*120,00/); });
      const kapali = (ad: string) => within(pencere).getByRole<HTMLButtonElement>('button', { name: ad }).disabled;
      return { metin: pencere.textContent, onayla: kapali('Onayla'), reddet: kapali('Reddet') };
    };
    const mudur = await ac(false);
    expect([mudur.onayla, mudur.reddet]).toEqual([true, false]);
    expect(mudur.metin).toContain('Bütçe aşımı: Genel Müdür onaylar.');
    const genelMudur = await ac(true);
    expect([genelMudur.onayla, genelMudur.reddet]).toEqual([false, false]);
    expect(genelMudur.metin).not.toContain('Genel Müdür onaylar.');
  });
});
