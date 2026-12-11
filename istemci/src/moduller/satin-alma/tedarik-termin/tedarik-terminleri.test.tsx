import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { TedarikTerminleriCevabi, TerminKarsilayani, TerminTakipSatiri } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TedarikTerminleri } from './TedarikTerminleri.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
// Kodlar, numaralar ve kişi uydurmadır.
const satir = (ek: Partial<TerminTakipSatiri>): TerminTakipSatiri => ({
  anahtar: 'malzeme:11', tur: 'malzeme', malzemeNo: 11, kod: 'HM-DEN-00001', ad: 'Deneme mil', birim: 'kg', ihtiyacMiktari: '120', gerekenTarih: '2026-11-06',
  emirler: ['UE-DEN-001', 'UE-DEN-002'], karsilayanlar: [], karsilanan: '0', eksik: '120', karsilayanTarih: null, elleTermin: null, durum: 'termin_bekleniyor', erkenGun: null, kayma: null, ...ek,
});
const siparis = (ek: Partial<TerminKarsilayani>): TerminKarsilayani => ({
  tur: 'siparis', talepId: '00000000-0000-4000-8000-000000000001', talepNo: 'ST-DEN-001', talepDurumu: 'siparis_verildi', teklifId: null,
  siparisNo: 'SP-DEN-001', tarih: '2026-11-12', miktar: '120', birim: 'kg', ...ek,
});

function Adres() {
  const k = useLocation();
  const taslak = (k.state as { taslak?: { miktar: number; malzeme: { no: number } }[] } | null)?.taslak;
  return <p>{`Adres ${k.pathname}${k.search}${taslak ? ` taslak ${taslak[0]!.malzeme.no} ${taslak[0]!.miktar}` : ''}`}</p>;
}

interface Istek { yontem: string; yol: string; govde: unknown }
function ac(takip: TerminTakipSatiri[], islemler: string[] = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.talep-ac'], kaydet: () => Response = () => json(200, {})) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
    const yol = adres.replace('/api', '');
    istekler.push({ yontem: i?.method ?? 'GET', yol, govde: i?.body ? JSON.parse(String(i.body)) : undefined });
    if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme Alıcı', islemler } });
    if (yol === '/satin-alma-tedarik-terminleri') return json(200, { terminler: [], takip, bugun: '2026-11-09' } satisfies TedarikTerminleriCevabi);
    return kaydet();
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/satin-alma/tedarik-terminleri']}>
        <BildirimSaglayici><Routes>
          <Route path="/satin-alma/tedarik-terminleri" element={<TedarikTerminleri />} />
          <Route path="*" element={<Adres />} />
        </Routes></BildirimSaglayici>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return istekler;
}
const tablo = () => screen.findByRole('table', { name: 'Termin takibi' });
const satirOf = (metin: string) => screen.getByText(metin).closest('tr') as HTMLElement;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const KARISIK = [
  satir({ anahtar: 'a', kod: 'HM-DEN-A', durum: 'gecikti', karsilayanlar: [siparis({})], eksik: '0', karsilayanTarih: '2026-11-12' }),
  satir({ anahtar: 'b', kod: 'HM-DEN-B', durum: 'eksik', karsilayanlar: [siparis({ siparisNo: 'SP-DEN-002', miktar: '20' })], eksik: '100' }),
  satir({ anahtar: 'c', kod: 'HM-DEN-C', durum: 'termin_bekleniyor' }),
  satir({ anahtar: 'd', kod: 'HM-DEN-D', durum: 'teslim_tarihi_yok', karsilayanlar: [siparis({ siparisNo: 'SP-DEN-004', tarih: null })], eksik: '0' }),
  satir({ anahtar: 'e', kod: null, malzemeNo: null, tur: 'hizmet', ad: 'Deneme ısıl işlem', birim: 'adet', durum: 'talep_yolda', eksik: null,
    karsilayanlar: [siparis({ tur: 'talep', siparisNo: null, talepNo: 'ST-DEN-046', talepDurumu: 'teklif_isteniyor', tarih: '2026-11-19', miktar: '60', birim: 'adet' })] }),
  satir({ anahtar: 'f', kod: 'HM-DEN-F', durum: 'zamaninda', karsilayanlar: [siparis({ siparisNo: 'SP-DEN-006', tarih: '2026-11-01' })], eksik: '0' }),
  satir({ anahtar: 'g', kod: 'DNM-7', malzemeNo: null, tur: 'fason', ad: 'Deneme flanş, Op 30', birim: 'adet', durum: 'gec_kaliyor', emirler: ['UE-DEN-007 · Op 30'],
    karsilayanlar: [siparis({ siparisNo: 'SP-DEN-007', tarih: '2026-11-18', birim: 'adet', miktar: '40' })], eksik: '0' }),
  satir({ anahtar: 'h', kod: 'HM-DEN-H', durum: 'plan_istemiyor', eksik: null }),
];

describe('Termin takibi (2433)', () => {
  it('varsayılan Sorunlu: zamanında ve talepte olan görünmez; sayı kartları ve sekme sayıları sunucunun durumundan', async () => {
    ac(KARISIK);
    const t = await tablo();
    expect(within(t).getByText('HM-DEN-A')).toBeTruthy();
    expect(within(t).queryByText('HM-DEN-F')).toBeNull();
    expect(within(t).queryByText('Deneme ısıl işlem')).toBeNull();
    expect(within(screen.getByRole('tab', { name: /Sorunlu/ })).getByText('5')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Tümü/ }));
    expect(within(await tablo()).getByText('HM-DEN-F')).toBeTruthy();
  });

  it('sorunlu sekmelerin sayıları toplamı Sorunlu; tarihsiz sipariş kendi sekmesinde; Talepte sayısı rozetsiz', async () => {
    ac(KARISIK);
    await tablo();
    const sayi = (ad: RegExp) => Number(within(screen.getByRole('tab', { name: ad })).queryByText(/^\d+$/)?.textContent ?? 'NaN');
    const parcalar = [/^Gecikti/, /^Geç kalıyor/, /^Eksik/, /^Talep yok/, /^Siparişte tarih yok/].map(sayi);
    expect(parcalar).toEqual([1, 1, 1, 1, 1]);
    expect(parcalar.reduce((a, b) => a + b, 0)).toBe(sayi(/^Sorunlu/));
    fireEvent.click(screen.getByRole('tab', { name: /^Talep yok/ }));
    expect(within(await tablo()).queryByText('HM-DEN-D')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Siparişte tarih yok/ }));
    expect(within(await tablo()).getByText('HM-DEN-D')).toBeTruthy();
    const talepte = screen.getByRole('tab', { name: /^Talepte/ });
    expect(talepte.textContent).toContain('Talepte · 1');
    expect(within(talepte).queryByText(/^\d+$/)).toBeNull();
  });

  it('plan istemiyor yalnız Tümü\'de, pasif tonda, talep açtırmaz', async () => {
    ac(KARISIK);
    expect(within(await tablo()).queryByText('HM-DEN-H')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Tümü/ }));
    const t = await tablo();
    expect(within(t).getAllByText('Plan istemiyor').find((x) => x.closest('.sa-tt-dar') === null)?.closest('.tc-rozet')?.className).toContain('pasif');
    expect(within(satirOf('HM-DEN-H')).queryByRole('button', { name: /Talep aç/ })).toBeNull();
  });

  it('durum adları 2433-7 kararıyla; eksik rozeti miktarı söyler; geç kalıyor uyarı tonunda', async () => {
    ac(KARISIK);
    fireEvent.click(await screen.findByRole('tab', { name: /Tümü/ }));
    const t = await tablo();
    // 4321 D2b: sorunlu durum dar ekran için kalem altında da yazılır; rozet geniş ekrandaki Durum sütunundadır.
    const rozet = (m: string) => within(t).getAllByText(m).find((x) => x.closest('.sa-tt-dar') === null);
    for (const m of ['Gecikti', 'Eksik 100 kg', 'Talep yok', 'Siparişte tarih yok', 'Talepte']) expect(rozet(m), m).toBeTruthy();
    expect(rozet('Geç kalıyor')?.closest('.tc-rozet')?.className).toContain('uyari');
  });

  it('karşılayan en geç gelecek sipariş ya da talep; tarihsiz sipariş "teslim tarihi yok" der', async () => {
    ac(KARISIK);
    fireEvent.click(await screen.findByRole('tab', { name: /Tümü/ }));
    const t = await tablo();
    expect(within(satirOf('HM-DEN-A')).getByText('SP-DEN-001')).toBeTruthy();
    expect(within(satirOf('HM-DEN-D')).getByText(/teslim tarihi yok/)).toBeTruthy();
    expect(within(t).getByText(/talep, teklif isteniyor/)).toBeTruthy();
  });

  it('tür seçimi yalnız o türü bırakır', async () => {
    ac(KARISIK);
    await tablo();
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'fason' } });
    const t = await tablo();
    expect(within(t).getByText('DNM-7')).toBeTruthy();
    expect(within(t).queryByText('HM-DEN-A')).toBeNull();
  });

  it('eksik ya da talepsiz malzemede ana iş "Talep aç": Taleplerim yeni talebe eksik miktarla dolu taslak gider', async () => {
    ac(KARISIK);
    await tablo();
    fireEvent.click(within(satirOf('HM-DEN-B')).getByRole('button', { name: 'HM-DEN-B: Talep aç' }));
    expect(await screen.findByText('Adres /taleplerim?bolum=yeni taslak 11 100')).toBeTruthy();
  });

  it('siparişli satır siparişe, fason dış işlem emrine gider', async () => {
    ac(KARISIK);
    await tablo();
    fireEvent.click(within(satirOf('DNM-7')).getByRole('button', { name: 'DNM-7: Dış işlem emrine git' }));
    expect(await screen.findByText('Adres /satin-alma/dis-operasyonlar')).toBeTruthy();
    cleanup();
    ac(KARISIK);
    await tablo();
    fireEvent.click(within(satirOf('HM-DEN-A')).getByRole('button', { name: 'HM-DEN-A: Siparişe git' }));
    expect(await screen.findByText('Adres /satin-alma/talepler?talep=00000000-0000-4000-8000-000000000001&bolum=order')).toBeTruthy();
  });

  it('2433-3 a: elle termin yalnız siparişsiz malzemede; okuyan iş düğmesi görmez', async () => {
    ac(KARISIK, ['satin-alma.oku', 'plan.yaz']);
    await tablo();
    expect(within(satirOf('HM-DEN-C')).getByRole('button', { name: 'HM-DEN-C: Termin gir' })).toBeTruthy();
    expect(within(satirOf('HM-DEN-D')).queryByRole('button', { name: /Termin gir/ })).toBeNull();
    cleanup();
    ac(KARISIK, ['satin-alma.oku']);
    await tablo();
    expect(screen.queryByRole('button', { name: /Talep aç|Termin gir|Siparişe git/ })).toBeNull();
  });

  it('4093 ortak form penceresi: Vazgeç solda, Kaydet sağda; sunucu iletisi formun üstünde', async () => {
    ac([satir({})], ['satin-alma.oku', 'satin-alma.yaz'], () => json(409, { kod: 'CAKISMA', mesaj: 'ORN sunucu reddetti.' }));
    fireEvent.click(await screen.findByRole('button', { name: 'HM-DEN-00001: Termin gir' }));
    const p = screen.getByRole('dialog');
    expect([...p.querySelectorAll('footer button')].map((b) => b.textContent)).toEqual(['Vazgeç', 'Kaydet']);
    fireEvent.change(within(p).getByLabelText(/^Termin$/), { target: { value: '2026-11-04' } });
    fireEvent.click(within(p).getByRole('button', { name: /Kaydet/ }));
    const kutu = (await within(p).findByText('ORN sunucu reddetti.')).closest('[role="alert"]')!;
    expect(kutu.compareDocumentPosition(p.querySelector('form')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('termin girişi sürümle gider; boş termin null gönderir; 409 iletisi görünür', async () => {
    const elle = { malzemeNo: 11, termin: '2026-11-09', gerekenTarih: '2026-11-06', aciklama: '', surum: 4, guncelleme: '2026-10-25T08:00:00.000Z' };
    const istekler = ac([satir({ durum: 'zamaninda', elleTermin: elle, eksik: '0' })], ['satin-alma.oku', 'satin-alma.yaz']);
    fireEvent.click(await screen.findByRole('tab', { name: /Tümü/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'HM-DEN-00001: Termin gir' }));
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/^Termin$/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect(istekler.find((i) => i.yontem === 'POST')).toEqual({
      yontem: 'POST', yol: '/satin-alma-tedarik-terminleri/kaydet', govde: { malzemeNo: 11, termin: null, aciklama: '', surum: 4 },
    });
    cleanup();
    ac([satir({})], ['satin-alma.oku', 'satin-alma.yaz'], () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka biri tarafından değiştirildi.' }));
    fireEvent.click(await screen.findByRole('button', { name: 'HM-DEN-00001: Termin gir' }));
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/^Termin$/), { target: { value: '2026-11-04' } });
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('başka biri');
  });

  it('4321: erken geliyor bilgi tonunda gün sayısıyla; sorunlu sayılmaz, kendi sekmesinde sonda rozetsiz sayıyla; dar ekran için kalem altında da', async () => {
    ac([...KARISIK, satir({ anahtar: 'i', kod: 'HM-DEN-I', durum: 'erken_geliyor', erkenGun: 12, karsilayanlar: [siparis({ siparisNo: 'SP-DEN-009', tarih: '2026-11-18' })], eksik: '0', karsilayanTarih: '2026-11-18', gerekenTarih: '2026-11-30' })]);
    const t = await tablo();
    expect(within(t).queryByText('HM-DEN-I')).toBeNull();
    expect(within(screen.getByRole('tab', { name: /Sorunlu/ })).getByText('5')).toBeTruthy();
    const sekmeler = screen.getAllByRole('tab').map((x) => x.textContent ?? '');
    expect(sekmeler.at(-2)).toBe('Erken · 1');
    expect(within(screen.getByRole('tab', { name: /^Erken/ })).queryByText(/^\d+$/)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Erken/ }));
    const e = await tablo();
    expect(within(e).queryByText('HM-DEN-A')).toBeNull();
    const rozetler = within(satirOf('HM-DEN-I')).getAllByText('12 gün erken');
    expect(rozetler).toHaveLength(2);
    // Geniş ekranda bilgi rozeti; dar ekranda (Arayüz 4321 2. tur) rozetsiz, bilgi tonlu kısa yazı.
    const [genis, dar] = [rozetler.find((r) => r.closest('.sa-tt-dar') === null), rozetler.find((r) => r.closest('.sa-tt-dar') !== null)];
    expect(genis?.closest('.tc-rozet')?.className.includes('bilgi')).toBe(true);
    expect([dar?.closest('.tc-rozet'), dar?.getAttribute('data-ton')]).toEqual([null, 'bilgi']);
  });

  it('4321 D2: plan ihtiyacı kaydırdıysa yönü ve gün sayısı durum rozetinin altında; ileri bilgi, öne uyarı; dar ekranda kalem altında', async () => {
    ac([
      satir({ anahtar: 'k', kod: 'HM-DEN-K', kayma: { gun: 5, onceki: '2026-11-01', zaman: '2026-11-08T09:00:00.000Z' } }),
      satir({ anahtar: 'l', kod: 'HM-DEN-L', malzemeNo: 12, kayma: { gun: -4, onceki: '2026-11-10', zaman: '2026-11-08T09:00:00.000Z' } }),
      satir({ anahtar: 'm', kod: 'HM-DEN-M', malzemeNo: 13 }),
    ]);
    await tablo();
    const ileri = within(satirOf('HM-DEN-K')).getByText('İhtiyaç 5 gün ileri kaydı');
    const ileriDar = within(satirOf('HM-DEN-K')).getByText('İhtiyaç +5 gün');
    expect(ileri.closest('.tc-rozet')?.className.includes('bilgi')).toBe(true);
    expect([ileri.closest('.sa-tt-dar'), ileriDar.closest('.sa-tt-dar') !== null, ileriDar.closest('.tc-rozet'), ileriDar.getAttribute('data-ton')]).toEqual([null, true, null, 'bilgi']);
    expect(ileriDar.closest('[title]')?.getAttribute('title')).toContain('İhtiyaç 5 gün ileri kaydı (önceki ihtiyaç tarihi 01.11.2026)');
    expect(within(satirOf('HM-DEN-L')).getByText('İhtiyaç 4 gün öne kaydı').closest('.tc-rozet')?.className.includes('uyari')).toBe(true);
    const oneDar = within(satirOf('HM-DEN-L')).getByText('İhtiyaç -4 gün');
    // D2b (Arayüz): uyarı yalnız renkle ayrılmaz, önünde simge var.
    expect([oneDar.getAttribute('data-ton'), oneDar.querySelector('svg') !== null, ileriDar.querySelector('svg')]).toEqual(['uyari', true, null]);
    expect(within(satirOf('HM-DEN-M')).queryByText(/^İhtiyaç [+-]|gün$/)).toBeNull();
  });

  it('4321 D2b, 4382: dar ekranda sorunlu durum da kalem altında, uyarı ve hata simgeli; sorunsuz durum yalnız tablo kipinde', async () => {
    ac(KARISIK);
    await tablo();
    const gec = within(satirOf('HM-DEN-A')).getAllByText('Gecikti').find((x) => x.closest('.sa-tt-dar') !== null)!;
    expect([gec.getAttribute('data-ton'), gec.querySelector('svg') !== null]).toEqual(['hata', true]);
    const eksik = within(satirOf('HM-DEN-B')).getAllByText('Eksik 100 kg').find((x) => x.closest('.sa-tt-dar') !== null)!;
    expect(eksik.getAttribute('data-ton')).toBe('uyari');
    fireEvent.click(screen.getByRole('tab', { name: /^Tümü/ }));
    await tablo();
    // 4382: sorunsuz durum yalnız 768-899 px tablo kipinde (Durum sütunu gizliyken) yazılır; telefonda rozet zaten başlıkta.
    const f = satirOf('HM-DEN-F').querySelector('.sa-tt-dar')!;
    expect([...f.children].map((c) => c.hasAttribute('data-yalniz-tablo'))).toEqual([true]);
  });

  const ERKEN = satir({
    anahtar: 'i', kod: 'HM-DEN-I', durum: 'erken_geliyor', erkenGun: 12, eksik: '0', karsilayanTarih: '2026-11-18', gerekenTarih: '2026-11-30',
    karsilayanlar: [
      siparis({ siparisNo: 'SP-DEN-010', tarih: '2026-11-20', teklifId: '00000000-0000-4000-8000-000000000012' }),
      siparis({ siparisNo: 'SP-DEN-009', tarih: '2026-11-18', talepId: '00000000-0000-4000-8000-000000000002', teklifId: '00000000-0000-4000-8000-000000000011' }),
    ],
  });
  it('4321 D2b: erken satırda "Firmaya erteleme notu" en erken siparişle gider; önerilen tarih ve not gövdede; siparişin tarihi yazılmaz', async () => {
    const istekler = ac([ERKEN], ['satin-alma.oku', 'satin-alma.yaz'], () => json(200, { tamam: true }));
    fireEvent.click(screen.getByRole('tab', { name: /^Erken/ }));
    await tablo();
    fireEvent.click(within(satirOf('HM-DEN-I')).getByRole('button', { name: 'HM-DEN-I için diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Firmaya erteleme notu/ }));
    const p = await screen.findByRole('dialog', { name: 'Erteleme notu: HM-DEN-I' });
    expect(p.textContent).toContain('SP-DEN-009 18.11.2026 geliyor; plan 30.11.2026 istiyor');
    expect((within(p).getByLabelText(/Not/) as HTMLTextAreaElement).value).toBe('Teslimi 30.11.2026 tarihine ertelemeniz mümkün mü?');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const yaz = istekler.filter((i) => i.yontem === 'POST');
    expect(yaz.map((i) => [i.yol, i.govde])).toEqual([['/satin-alma-tedarik-terminleri/erteleme-notu', {
      talepId: '00000000-0000-4000-8000-000000000002', teklifId: '00000000-0000-4000-8000-000000000011', onerilenTarih: '2026-11-30',
      not: 'Teslimi 30.11.2026 tarihine ertelemeniz mümkün mü?',
    }]]);
    expect(await screen.findByText('Erteleme notu talebin geçmişine yazıldı.')).toBeTruthy();
  });

  it('4321 D2b: erteleme notu yalnız satın almayı yazana; plan yazarı ve okuyucu görmez; zamanında satırda yok', async () => {
    ac([ERKEN], ['satin-alma.oku', 'plan.yaz']);
    fireEvent.click(screen.getByRole('tab', { name: /^Erken/ }));
    await tablo();
    const menu = within(satirOf('HM-DEN-I')).queryByRole('button', { name: 'HM-DEN-I için diğer işlemler' });
    if (menu) { fireEvent.click(menu); expect(screen.queryByRole('menuitem', { name: /Firmaya erteleme notu/ })).toBeNull(); }
    cleanup();
    ac([{ ...ERKEN, durum: 'zamaninda', erkenGun: null }], ['satin-alma.oku', 'satin-alma.yaz']);
    fireEvent.click(screen.getByRole('tab', { name: /^Tümü/ }));
    await tablo();
    const m2 = within(satirOf('HM-DEN-I')).queryByRole('button', { name: 'HM-DEN-I için diğer işlemler' });
    if (m2) { fireEvent.click(m2); expect(screen.queryByRole('menuitem', { name: /Firmaya erteleme notu/ })).toBeNull(); }
  });
});
