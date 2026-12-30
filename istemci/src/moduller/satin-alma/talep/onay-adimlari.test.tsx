import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Talebim, TalepOnayAdimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { anahtarlar as oturumAnahtarlari } from '../../../ortak/veri/anahtarlar.ts';
import type { Kullanici } from '../../../ortak/veri/oturum.ts';
import { talepEylemi } from './eylem-adresi.ts';
import { onaylarMetni, verilecekOnay } from './onay-adimlari.ts';
import { TalepListesi } from './TalepListesi.tsx';
import { TalepOnayKarari, TalepOnayiBandi, statuMetni } from './TalepOnayiBandi.tsx';
import { TalepSayfasi } from './TalepSayfasi.tsx';

// Kişiler ve kalemler uydurmadır.
const PLANLAMA = ['satin-alma.oku', 'satin-alma.planlama-onayi'];
const ONAYCI = ['satin-alma.oku', 'satin-alma.onayla'];
const adim = (hal: TalepOnayAdimi['hal'], ek: Partial<TalepOnayAdimi> = {}): TalepOnayAdimi => ({ hal, kisiAdi: null, zaman: null, vekaletenAdi: null, acan: false, ...ek });
const verildi = adim('verildi', { kisiAdi: 'ORN Planlama', zaman: '2026-12-28T08:05:00.000Z' });
const ILK = { planlama: adim('bekliyor'), onay: adim('sirada') };
const IKINCI = { planlama: verildi, onay: adim('bekliyor') };
const talep = (ek: Partial<Talebim> = {}): Talebim => ({
  id: '00000000-0000-4000-8000-000000000001', no: 'URT-2026-001', baslik: 'Deneme talep', durum: 'talep_onayda', statu: 'planlama_onayinda', benim: false,
  ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', surum: 4, onayAdimlari: ILK,
  kalemler: [{ ad: 'Deneme kalem', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const sar = (islemler: string[], cocuk: React.ReactNode) => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const kisi = { id: 7, ad: 'ORN Kişi', islemler } as unknown as Kullanici;
  istemci.setQueryData<Kullanici>(oturumAnahtarlari.oturum, kisi);
  const yazilan: { adres: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
    if (i?.method === 'POST') yazilan.push({ adres, govde: JSON.parse(String(i.body)) });
    return new Response(JSON.stringify(adres.endsWith('/oturum') ? { kullanici: kisi } : adres.includes('/surec') ? { gecmis: [], siparisler: [], teklifler: null } : {}), { status: 200 });
  }));
  render(<QueryClientProvider client={istemci}><MemoryRouter><BildirimSaglayici>{cocuk}</BildirimSaglayici></MemoryRouter></QueryClientProvider>);
  return yazilan;
};
const liste = (l: Talebim[]) => <TalepListesi talepler={l} onTalepler={[]} yukleniyor={false} durum="hepsi" durumYaz={() => undefined} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('1. ve 2. onay: kim hangisini verir', () => {
  it('1. onayı planlama verir; 2. onaycı onu beklemeden geçer; 1. onaydan sonra sıra 2. onaycıdadır', () => {
    const iki = talep({ onayAdimlari: IKINCI });
    expect([verilecekOnay(talep(), PLANLAMA), verilecekOnay(talep(), ONAYCI), verilecekOnay(talep(), ['satin-alma.oku'])]).toEqual(['planlama', 'beklemeden', null]);
    expect([verilecekOnay(iki, PLANLAMA), verilecekOnay(iki, ONAYCI)]).toEqual([null, 'onay']);
    expect(verilecekOnay(talep({ talepOnayiReddi: 'birim yok' }), PLANLAMA)).toBeNull();
    expect(verilecekOnay(talep({ durum: 'taslak' }), ONAYCI)).toBeNull();
    expect([talepEylemi(talep(), PLANLAMA)?.etiket, talepEylemi(talep(), ONAYCI)?.etiket, talepEylemi(iki, ONAYCI)?.etiket, talepEylemi(iki, PLANLAMA)])
      .toEqual(['1. onayı ver', 'Beklemeden onayla', 'İncele ve onayla', null]);
    expect(talepEylemi(talep({ kendiOnaylayamaz: true }), PLANLAMA)).toBeNull();
  });

  it('metin: beklenmeyen 1. onayda ad yazmaz, onay sanılmaz; açanın onayı ve vekalet ayrı söylenir', () => {
    const beklenmedi = adim('beklenmedi', { kisiAdi: 'ORN Müdür', zaman: '2026-12-28T08:05:00.000Z' });
    expect(onaylarMetni({ planlama: beklenmedi, onay: verildi })).toMatch(/^1\. onay: Beklenmedi; 2\. onay: Onaylandı, ORN Planlama, 28\.12\.2026/);
    expect(onaylarMetni({ planlama: { ...verildi, acan: true }, onay: adim('bekliyor') })).toContain('1. onay: Talebi açan onaylamış sayılır, ORN Planlama');
    expect(onaylarMetni({ planlama: { ...verildi, vekaletenAdi: 'ORN Müdür' }, onay: adim('bekliyor') })).toContain('ORN Planlama (ORN Müdür adına)');
    expect(onaylarMetni(null)).toBeNull();
    expect([statuMetni(talep()), statuMetni(talep({ statu: 'onay_bekliyor' }))]).toEqual(['1. onay bekliyor', '2. onay bekliyor']);
  });
});

describe('Talepler: tek "Onaylar" sütunu', () => {
  const hucre = (no: string) => {
    const satir = screen.getByText(no).closest('tr')!;
    return [...satir.querySelectorAll('.sa-tl-onay')].map((x) => x.textContent);
  };
  it('iki onay iki satır; verilen onayın günü, ötekinin hâli yazar; "Onaylayan" sütunu yoktur', async () => {
    sar(PLANLAMA, liste([
      talep(), talep({ id: '2', no: 'URT-2026-002', onayAdimlari: IKINCI, statu: 'onay_bekliyor' }),
      talep({ id: '3', no: 'URT-2026-003', durum: 'taslak', statu: 'islemde' as Talebim['statu'], onayAdimlari: { planlama: adim('beklenmedi'), onay: verildi } }),
      talep({ id: '4', no: 'URT-2026-004', onayAdimlari: { planlama: { ...verildi, acan: true }, onay: adim('bekliyor') } }), talep({ id: '5', no: 'URT-2026-005', durum: 'taslak', onayAdimlari: null }),
    ]));
    await screen.findByText('URT-2026-001');
    expect(hucre('URT-2026-001')).toEqual(['1Bekliyor', '2Sırada']);
    expect(hucre('URT-2026-002')).toEqual(['1Onaylandı28.12', '2Bekliyor']);
    expect(hucre('URT-2026-003')).toEqual(['1Beklenmedi', '2Onaylandı28.12']);
    expect(hucre('URT-2026-004')).toEqual(['1OnaylandıAçan', '2Bekliyor']);
    expect(hucre('URT-2026-005')).toEqual([]);
    const basliklar = [...document.querySelectorAll('thead th[data-sutun]')].map((x) => x.getAttribute('data-sutun'));
    expect(basliklar).not.toContain('onaylayan');
    expect(basliklar.slice(basliklar.indexOf('termin'), basliklar.indexOf('termin') + 3)).toEqual(['termin', 'onaylar', 'tarih']);
  });
  it('satırdaki tuş kişinin verebildiği onaydır', async () => {
    sar(PLANLAMA, liste([talep(), talep({ id: '2', no: 'URT-2026-002', onayAdimlari: IKINCI, statu: 'onay_bekliyor' })]));
    await screen.findByText('URT-2026-001');
    expect(screen.getAllByRole('button', { name: /1\. onayı ver/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /İncele ve onayla/ })).toBeNull();
  });
});

describe('talebin sayfasında karar', () => {
  const karar = (islemler: string[], t: Talebim) => { const bitti = vi.fn(); return { yazilan: sar(islemler, <TalepOnayKarari t={t} sira={verilecekOnay(t, islemler)!} hazir bitti={bitti} />), bitti }; };
  it('1. onay: hangi onayın verildiği isteğe yazılır, sonuç 2. onaya gittiğini söyler', async () => {
    const { yazilan, bitti } = karar(PLANLAMA, talep());
    expect(screen.getByRole('region', { name: 'Talep onayı' }).textContent).toContain('1. onay (Planlama) bekliyor');
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(bitti).toHaveBeenCalled());
    expect(yazilan.map((x) => x.govde)).toEqual([{ sonuc: 'onay', notlar: '', surum: 4, asama: 'planlama' }]);
    expect(await screen.findByText('URT-2026-001 onaylandı; 2. onaya gitti.')).toBeTruthy();
  });
  it('kendi talebine 1. onayı veren ayrıca sorulur; pencere talebin 2. onaya gideceğini yazar', async () => {
    const { yazilan } = karar(PLANLAMA, talep({ benim: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Kendi talebinizi onaylıyor musunuz?' });
    expect(pencere.textContent).toContain('Onaylayınca talep 2. onaya gider.');
    expect(pencere.textContent).not.toContain('satın almaya düşer');
    expect(yazilan).toEqual([]);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(yazilan.map((x) => x.govde)).toEqual([{ sonuc: 'onay', notlar: '', surum: 4, asama: 'planlama' }]));
  });
  it('2. onaycı 1. onayı beklemeden notsuz onaylayamaz; gerekçeyle 2. onay gider', async () => {
    const { yazilan } = karar(ONAYCI, talep());
    fireEvent.click(screen.getByRole('button', { name: 'Beklemeden onayla' }));
    expect((await screen.findByRole('alert')).textContent).toContain('1. onay verilmedi');
    expect(yazilan).toEqual([]);
    fireEvent.change(screen.getByLabelText(/Not/), { target: { value: 'ORN acil iş' } });
    fireEvent.click(screen.getByRole('button', { name: 'Beklemeden onayla' }));
    await waitFor(() => expect(yazilan.map((x) => x.govde)).toEqual([{ sonuc: 'onay', notlar: 'ORN acil iş', surum: 4, asama: 'onay' }]));
  });
  it('2. onaycı 1. onayı kimin ne zaman verdiğini okur; 1. onayı veren kişi dört göz açıkken nedenini görür', () => {
    karar(ONAYCI, talep({ onayAdimlari: IKINCI }));
    expect(screen.getByRole('region', { name: 'Talep onayı' }).textContent).toMatch(/2\. onay bekliyor.*1\. onay: Onaylandı, ORN Planlama, 28\.12\.2026/);
    cleanup();
    karar(ONAYCI, talep({ onayAdimlari: IKINCI, kendiOnaylayamaz: true, planlayanOnaylayamaz: true }));
    expect(screen.getByRole('status').textContent).toBe('Dört göz açık: 1. onayı siz verdiniz; 2. onayı başka bir yetkili verir.');
    expect((screen.getByRole('button', { name: 'Onayla' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('bekleyen ve reddedilen onay talep edene hangi onay olduğunu söyler', () => {
    sar([], <><TalepOnayiBandi t={talep()} /><TalepOnayiBandi t={talep({ onayAdimlari: IKINCI })} /><TalepOnayiBandi t={talep({ onayAdimlari: { planlama: adim('ret'), onay: adim('sirada') }, talepOnayiReddi: 'birim yok' })} /></>);
    for (const x of ['1. onay bekliyor (Planlama Müdürü)', '2. onay bekliyor', '1. onayda reddedildi (Planlama)']) expect(screen.getByText(x)).toBeTruthy();
  });
});

describe('talebin sayfasındaki şerit', () => {
  const serit = async (t: Talebim) => {
    sar(['satin-alma.talep-ac'], <TalepSayfasi t={t} geri={() => undefined} duzenle={() => undefined} />);
    const l = within(await screen.findByRole('list', { name: `${t.no} adımları` })).getAllByRole('listitem');
    const sonuc = l.map((x) => [x.querySelector('.tc-asama-ad')!.textContent, x.getAttribute('aria-current') === 'step', x.querySelector('.tc-asama-bilgi')!.textContent?.trim()] as const);
    cleanup();
    return sonuc;
  };
  it('iki onay ayrı adımdır; onaydan sonra sıra Teklif\'tedir; beklenmeyen 1. onay yapılmış yazılmaz', async () => {
    const bekler = await serit(talep());
    expect(bekler.map((x) => x[0])).toEqual(['1. onay', '2. onay', 'Teklif', 'Sipariş onayı', 'Sipariş', 'Teslim']);
    expect(bekler.findIndex((x) => x[1])).toBe(0);
    const ikinci = await serit(talep({ onayAdimlari: IKINCI }));
    expect(ikinci.findIndex((x) => x[1])).toBe(1);
    expect(ikinci[0]![2]).toMatch(/^ORN Planlama, 28\.12\.2026/);
    const onayli = await serit(talep({ durum: 'taslak', onayAdimlari: { planlama: adim('beklenmedi'), onay: verildi } }));
    expect(onayli.findIndex((x) => x[1])).toBe(2);
    expect(onayli[0]![2]).toBe('Beklenmedi');
    expect((await serit(talep({ durum: 'onayda', onayAdimlari: { planlama: verildi, onay: verildi } }))).findIndex((x) => x[1])).toBe(3);
    expect((await serit(talep({ durum: 'siparis_verildi', onayAdimlari: { planlama: verildi, onay: verildi } }))).findIndex((x) => x[1])).toBe(5);
    expect((await serit(talep({ talepOnayiReddi: 'birim yok', onayAdimlari: { planlama: verildi, onay: adim('ret', { kisiAdi: 'ORN Müdür' }) } }))).findIndex((x) => x[1])).toBe(1);
  });
});
