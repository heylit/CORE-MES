import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { OnTalep, OnTalepleriCevabi, Talebim, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';
import { SiparislerSayfasi, TaleplerSayfasi, TekliflerSayfasi } from '../SatinAlma.tsx';
import { rotalar } from '../rotalar.tsx';
import type * as Bagla from '../merkez/bagla.ts';
import { hizliIsler } from '../hizli-isler.ts';
import { csvIndir } from '../../../ortak/veri/csv.ts';
import { kaydet } from '../../../ortak/veri/dosya-aktarimi.ts';

vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));
vi.mock('../../../ortak/veri/dosya-aktarimi.ts', async (asil) => ({ ...await asil<object>(), kaydet: vi.fn() }));

// 4414 T24: merkezin iskeleti testte kurulmaz; bağlandığı görünür bir işaretle sınanır. 4417: gerçek merkez açılınca talep adresini
// bölümsüz yazar (bagla.ts hedefAdres); merkezYazar verilince sahte merkez de aynısını yapar.
// 4443: sahte merkez, sayfanın adresten okuyup verdiği açılışı bağlandığı sayfayla yazar; açılışın gerçek merkezde talebin adımını
// açtığını bagla.test (merkezAc, bolum) ölçer.
const merkez = vi.hoisted(() => ({ yazar: null as string | null, bagli: null as { kok: HTMLElement; sayfa: string; eposta: boolean } | null }));
vi.mock('../merkez/bagla.ts', async (asil) => ({
  ...(await asil<typeof Bagla>()),
  merkeziBagla: (kok: HTMLElement, secenek: Bagla.BaglamaSecenegi) => {
    // 4681: talebin sayfasındaki gömülü merkez ekran çizmez; gerçeği satin-alma-islemleri.test ölçer.
    if (secenek.gomulu) return () => undefined;
    kok.innerHTML = '<p>Satın alma merkezi</p>';
    merkez.bagli = { kok, sayfa: secenek.sayfa, eposta: secenek.belgeEpostasi !== undefined };
    if (merkez.yazar !== null) secenek.git(`/satin-alma/talepler?talep=${merkez.yazar}`, true);
    return () => { merkez.bagli = null; };
  },
  merkezAdresi: (acilis: Bagla.MerkezAcilisi | null) => {
    if (!merkez.bagli || !acilis) return;
    const p = document.createElement('p');
    p.textContent = `Merkezde açılan (${merkez.bagli.sayfa}): ${acilis.talep} · ${acilis.bolum ?? 'bölümsüz'}`;
    merkez.bagli.kok.append(p);
  },
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
// 4541 a: ön talebi görüp çeviren talep açan (planlama gibi) ayrıca satin-alma.on-talep taşır.
const TALEP_ACAN = ['satin-alma.talep-ac', 'satin-alma.on-talep', 'sayfa.taleplerim'];
const SATIN_ALMA = ['sayfa.satin-alma', 'sayfa.taleplerim', 'satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.yaz'];
const talep = (n: number, ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ST-2026-${String(n).padStart(3, '0')}`, baslik: `Deneme talep ${n}`, durum: 'taslak',
  ihtiyacTarihi: null, olusturma: '2026-10-09T08:00:00Z', uretimEmriNo: null, kaynak: 'elle',
  kalemler: [{ ad: 'Deneme rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const PLAN: OnTalep = {
  kaynak: 'plan', malzeme: { no: 7, kod: 'HM-00007', ad: 'Deneme rulman' }, miktar: 6, birim: 'adet', gerekenTarih: '2026-11-10',
  emirler: ['UE-000031'], stokBilinmiyor: false, hesap: { eksik: 6, siparis: 0, talep: 0, yoksayilan: 0 },
};
const BOS_SUREC = (t: Talebim): TalepSureci => ({ talepId: t.id, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] });

interface Cagri { yol: string; govde: unknown }
let liste: Talebim[] = [];
let beklenen: Pick<OnTalepleriCevabi, 'musteridenBeklenenler'> = {};
let surec: (t: Talebim) => TalepSureci = BOS_SUREC;
// 4665 D3: talebin süreci tutulunca sayfa "yükleniyor" kalır; bırakılınca cevap gelir.
let surecBekle: Promise<void> | null = null;
function sunucuKur(): Cagri[] {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    cagrilar.push({ yol, govde: istek?.body ? JSON.parse(String(istek.body)) : null });
    if (yol.startsWith('/satin-alma-taleplerim?')) return json(200, { talepler: liste, toplam: liste.length } satisfies TaleplerimCevabi);
    const s = /^\/satin-alma-taleplerim\/([^/]+)\/surec$/.exec(yol);
    if (s) { if (surecBekle) await surecBekle; return json(200, surec(liste.find((t) => t.id === s[1])!)); }
    const k = /^\/satin-alma-talepleri\/([^/]+)\/talep-onayi$/.exec(yol);
    if (k) return json(200, liste.find((t) => t.id === k[1])!);
    if (yol === '/satin-alma-on-talepleri') return json(200, { onTalepler: [PLAN], yoksayilanlar: [], ...beklenen });
    if (yol === '/satin-alma-acik-emirler') return json(200, { emirler: [] });
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) return json(200, { malzemeler: [] });
    if (yol === '/satin-alma-talepleri/birlestir') return json(200, talep(99));
    if (/^\/satin-alma-talepleri\/[^/]+\/incele$/.test(yol)) return json(200, { islendi: true });
    // 4551: kâğıt form metinleriyle döner (panel bunlarla dolar; metinsiz cevapta panel gizlenir).
    if (/^\/satin-alma-talepleri\/[^/]+\/belgeler\/teklif-talebi\/kagit/.test(yol)) {
      const metin = { giris: 'ORN giriş', kapanis: 'ORN kapanış', alt: 'ORN alt', genelSartlar: [] };
      return json(200, { kagit: { belgeAdi: 'TEKLİF TALEP FORMU', baslik: 'ORN', bant: { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '' }, kunye: [], giris: [],
        sutunlar: [], satirlar: [], toplamEtiketSutunu: 0, toplamlar: [], alt: [], devamAlt: '' }, logo: null, metinler: { ...metin, sonTarih: '' }, ayarMetinleri: metin, formSurum: null });
    }
    const g = /^\/satin-alma-talepleri\/([^/]+)\/belgeler\/teklif-talebi\/pdf$/.exec(yol);
    if (g) return g[1]!.endsWith('3') ? json(409, { kod: 'CAKISMA', mesaj: 'Talepte kalem yok; genel teklif formu kalemsiz basılmaz.' }) : new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}
const istemciKur = (islemler: readonly string[]) => {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'Deneme Kişi', islemler });
  return q;
};
const sar = (cocuk: ReactNode, islemler: readonly string[] = TALEP_ACAN, adres: string | { pathname: string; search: string; state: unknown } = '/satin-alma/talepler') => render(
  <MemoryRouter initialEntries={[adres]}>
    <QueryClientProvider client={istemciKur(islemler)}><BildirimSaglayici>{cocuk}</BildirimSaglayici></QueryClientProvider>
  </MemoryRouter>,
);
const durumSec = (ad: RegExp) => fireEvent.click(within(screen.getByRole('group', { name: 'Durum' })).getByRole('button', { name: ad }));
const talebiAc = async (no: string) => {
  fireEvent.click(await within(await screen.findByRole('table', { name: 'Talepler' })).findByText(no));
  return screen.findByRole('list', { name: `${no} adımları` }).catch(() => null);
};
const bolum = (ad: RegExp) => fireEvent.click(screen.getByRole('tab', { name: ad }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); liste = []; beklenen = {}; surec = BOS_SUREC; surecBekle = null; merkez.yazar = null; merkez.bagli = null; });

describe('4532 Genel teklif formu sütunu', () => {
  it('4551 a: satın almacı talep satırından firmasız formu düzenleme paneliyle açar, PDF alır (Genel- adıyla); iptal talepte yok; sunucu iletisi bildirilir', async () => {
    liste = [talep(1, { rfqNo: 'RFQ-ORN-1' }), talep(2, { durum: 'iptal' }), talep(3)];
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />, SATIN_ALMA);
    durumSec(/^Hepsi/);
    const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
    await tablo.findByText('ST-2026-002');
    expect(tablo.getByRole('columnheader', { name: /Genel teklif formu/ })).toBeTruthy();
    const satir = (no: string) => within(tablo.getByText(no).closest('tr')!);
    expect(satir('ST-2026-002').queryByRole('button', { name: /Form/ })).toBeNull();
    fireEvent.click(satir('ST-2026-001').getByRole('button', { name: /Form/ }));
    const pencere = within(await screen.findByRole('dialog', { name: 'Genel Teklif Talep Formu · RFQ-ORN-1' }));
    // Kâğıt firmasız istenir; panel kâğıdın yanında durur. Talep açılmaz: düğme satıra basmayı durdurur.
    await waitFor(() => expect(cagrilar.some((c) => c.yol === `/satin-alma-talepleri/${liste[0]!.id}/belgeler/teklif-talebi/kagit`)).toBe(true));
    await waitFor(() => expect(pencere.getByLabelText('Giriş metni')).toBeTruthy());
    expect(pencere.getByRole('region', { name: 'Formu düzenle' })).toBeTruthy();
    expect(merkez.yazar).toBeNull();
    fireEvent.click(pencere.getByRole('button', { name: /PDF/ }));
    await waitFor(() => expect(kaydet).toHaveBeenCalledWith(expect.any(Uint8Array), 'Genel-Teklif-Talep-Formu-RFQ-ORN-1.pdf', 'application/pdf'));
    expect(cagrilar.some((c) => c.yol === `/satin-alma-talepleri/${liste[0]!.id}/belgeler/teklif-talebi/pdf`)).toBe(true);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Genel Teklif Talep Formu · RFQ-ORN-1' })).toBeNull());
    fireEvent.click(satir('ST-2026-003').getByRole('button', { name: /Form/ }));
    const ucuncu = within(await screen.findByRole('dialog', { name: /ST-2026-003/ }));
    fireEvent.click(ucuncu.getByRole('button', { name: /PDF/ }));
    expect(await screen.findByText('Talepte kalem yok; genel teklif formu kalemsiz basılmaz.')).toBeTruthy();
  });

  it('satın alma yazma yetkisi olmayan (talep açan) sütunu görmez', async () => {
    liste = [talep(1)];
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
    await tablo.findByText('ST-2026-001');
    expect(tablo.queryByRole('columnheader', { name: /Genel teklif formu/ })).toBeNull();
    expect(tablo.queryByRole('button', { name: /Form/ })).toBeNull();
  });
});

describe('4414 Talepler tek sayfa: liste', () => {
  it('T3b: liste isteği herkesin talebini ister (kapsam=hepsi); "Benim" çipi yalnız kişinin talebini gösterir', async () => {
    liste = [talep(1, { benim: true, talepEdenAdi: 'Deneme Kişi' }), talep(2, { benim: false, talepEdenAdi: 'Deneme Öteki' })];
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
    await tablo.findByText('ST-2026-002');
    expect(cagrilar.find((c) => c.yol.startsWith('/satin-alma-taleplerim?'))!.yol).toContain('kapsam=hepsi');
    fireEvent.click(within(screen.getByRole('group', { name: 'Kimin' })).getByRole('button', { name: 'Benim 1' }));
    await waitFor(() => expect(tablo.queryByText('ST-2026-002')).toBeNull());
    expect(tablo.getByText('ST-2026-001')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Sorumlusu benim/ })).toBeNull();
  });

  it('kategorinin satın alma sorumlusu "Sorumlusu benim" ile yalnız kendi kategorisinin taleplerini görür', async () => {
    liste = [talep(1, { satinAlmaSorumlusu: { ad: 'Deneme Alımcı', benim: true } }), talep(2, { satinAlmaSorumlusu: { ad: 'Deneme Öteki', benim: false } }), talep(3, { satinAlmaSorumlusu: null })];
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
    await tablo.findByText('ST-2026-003');
    fireEvent.click(within(screen.getByRole('group', { name: 'Kimin' })).getByRole('button', { name: 'Sorumlusu benim 1' }));
    await waitFor(() => expect(tablo.queryByText('ST-2026-002')).toBeNull());
    expect(tablo.queryByText('ST-2026-003')).toBeNull();
    expect(tablo.getByText('ST-2026-001')).toBeTruthy();
  });

  it('kullanıcı yazısı 18:23: RFQ ve sipariş no herkese görünür; bağlantı yalnız satın alma okuyana', async () => {
    liste = [talep(1, { durum: 'siparis_verildi', rfqNo: 'RFQ-2026-001', teklifOzeti: { soruldu: 3, fiyatVeren: 2 }, siparisler: [{ no: 'ORN-SA-0001', teslimDurumu: 'bekleniyor' }] })];
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
    expect(await tablo.findByText('RFQ-2026-001')).toBeTruthy();
    expect(tablo.getByText('3 firma · 2 fiyat')).toBeTruthy();
    expect(tablo.getByText('ORN-SA-0001')).toBeTruthy();
    expect(tablo.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText(/RFQ ve sipariş numaraları görünür; açmak satın alma yetkisiyle/)).toBeTruthy();
    cleanup();
    sar(<TaleplerimSayfasi />, SATIN_ALMA);
    const tablo2 = within(await screen.findByRole('table', { name: 'Talepler' }));
    expect((await tablo2.findByRole('link', { name: 'RFQ-2026-001' })).getAttribute('href')).toBe(`/satin-alma/talepler?talep=${liste[0]!.id}&bolum=quotes`);
    expect(tablo2.getByRole('link', { name: 'ORN-SA-0001' }).getAttribute('href')).toBe(`/satin-alma/talepler?talep=${liste[0]!.id}&bolum=order`);
  });

  it('T22 C3: Talep sebebi sütunu ön talep ve talepte; ön talep Durum "Ön talep", talep no yok', async () => {
    liste = [talep(1, { sebep: 'siparis' }), talep(2, { kaynak: 'fason' }), talep(3, { uretimEmriNo: 'UE-000031' }), talep(4)];
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const tablo = await screen.findByRole('table', { name: 'Talepler' });
    await within(tablo).findByText('ST-2026-004');
    const sebep = (metin: string) => within([...tablo.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes(metin)) as HTMLElement)
      .getByText((_, e) => e?.getAttribute('data-sutun') === 'sebep').textContent;
    expect(['ST-2026-001', 'ST-2026-002', 'ST-2026-003', 'ST-2026-004', 'HM-00007 · Deneme rulman'].map(sebep))
      .toEqual(['Satış siparişi', 'Fason adım', 'Üretim emri', 'Serbest talep', 'Plan ihtiyacı']);
    const on = [...tablo.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes('HM-00007 · Deneme rulman'))!;
    expect(on.querySelector('td[data-sutun="durum"]')?.textContent).toBe('Ön talep');
    expect(on.querySelector('td[data-sutun="no"]')?.textContent).toBe('—');
  });

  it('T22: ön talep yalnız talep açana; talep-ac yoksa ön talep isteği yok, Yeni talep düğmesi yok', async () => {
    liste = [talep(1)];
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />, ['sayfa.satin-alma', 'satin-alma.oku']);
    await within(await screen.findByRole('table', { name: 'Talepler' })).findByText('ST-2026-001');
    expect(cagrilar.some((c) => c.yol === '/satin-alma-on-talepleri')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Yeni talep' })).toBeNull();
    expect(screen.queryByText('HM-00007 · Deneme rulman')).toBeNull();
  });

  it('4541 a: ön talep yetkisi olmayan talep açan ön talep istemez; Ön talep çipi, satırı ve Talebe çevir yok; Yeni talep kalır', async () => {
    liste = [talep(1)];
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />, ['satin-alma.talep-ac', 'sayfa.taleplerim']);
    await within(await screen.findByRole('table', { name: 'Talepler' })).findByText('ST-2026-001');
    expect(cagrilar.some((c) => c.yol === '/satin-alma-on-talepleri')).toBe(false);
    expect(screen.getByRole('button', { name: 'Yeni talep' })).toBeTruthy();
    expect(screen.queryByText('HM-00007 · Deneme rulman')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Ön talep/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Talebe çevir/ })).toBeNull();
  });

  it('4541 a: satın almacı ön talep yetkisiyle (satin-alma.yaz + satin-alma.on-talep) ön talebi görür ve Talebe çevir tuşunu alır', async () => {
    liste = [talep(1)];
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />, [...SATIN_ALMA, 'satin-alma.on-talep']);
    await within(await screen.findByRole('table', { name: 'Talepler' })).findByText('HM-00007 · Deneme rulman');
    expect(cagrilar.some((c) => c.yol === '/satin-alma-on-talepleri')).toBe(true);
    expect(screen.getAllByRole('button', { name: /Talebe çevir/ }).length).toBeGreaterThan(0);
  });

  it('T8: süzgeçte talep yoksa "Bu süzgeçle talep yok."', async () => {
    liste = [talep(1)];
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    await screen.findByText('ST-2026-001');
    durumSec(/^İptal/);
    expect(await screen.findByText('Bu süzgeçle talep yok.')).toBeTruthy();
  });

  it('T29: talep birleştirme "Satın almada" çipinde ve yalnız satin-alma.yaz ile; seçilen talepler birleştirme ucuna gider', async () => {
    liste = [talep(1), talep(2)];
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />, SATIN_ALMA);
    await screen.findByText('ST-2026-002');
    expect(screen.queryByRole('checkbox', { name: /^Seç: ST-2026-001/ }), 'öteki çipte seçim yok').toBeNull();
    durumSec(/^Satın almada/);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seç: ST-2026-001' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seç: ST-2026-002' }));
    fireEvent.click(screen.getByRole('button', { name: 'Birleştir' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/satin-alma-talepleri/birlestir')?.govde).toMatchObject({ talepIdleri: [liste[0]!.id, liste[1]!.id] }));
    cleanup();
    sar(<TaleplerimSayfasi />, ['sayfa.satin-alma', 'satin-alma.oku', 'satin-alma.talep-ac']);
    await screen.findByText('ST-2026-002');
    durumSec(/^Satın almada/);
    expect(screen.queryByRole('checkbox', { name: 'Seç: ST-2026-001' }), 'yaz yoksa seçim sütunu yok').toBeNull();
  });

  it('5286: onay bekleyen, onayı kaldırılan ve onayı reddedilen talep "Talep onayında" süzgecindedir; "Satın almada" saymaz, birleştirmeye sunmaz, Açık hepsini gösterir', async () => {
    liste = [talep(1), talep(2, { durum: 'talep_onayda' }), talep(3, { durum: 'talep_onayda', onayiKaldirildi: { kisiAdi: 'ORN Kişi', zaman: '2026-10-10T08:00:00Z', gerekce: 'ORN ölçü değişti', kaydedildi: false, surdur: false }, benim: true }), talep(4, { durum: 'onayda' }),
      talep(5, { durum: 'talep_onayda', talepOnayiReddi: 'ORN miktarı birimle yazın' })];
    sunucuKur();
    sar(<TaleplerimSayfasi />, SATIN_ALMA);
    await screen.findByText('ST-2026-005');
    const cipler = () => within(screen.getByRole('group', { name: 'Durum' })).getAllByRole('button').map((b) => b.textContent?.trim());
    const gorunen = () => [1, 2, 3, 4, 5].filter((n) => screen.queryByText(`ST-2026-00${String(n)}`) !== null);
    expect(cipler()).toEqual(expect.arrayContaining(['Talep onayında 3', 'Satın almada 2']));
    expect(gorunen(), 'Açık').toEqual([1, 2, 3, 4, 5]);
    durumSec(/^Satın almada/);
    expect(gorunen(), 'Satın almada').toEqual([1, 4]);
    expect(screen.getAllByRole('checkbox', { name: /^Seç: ST-/ })).toHaveLength(2);
    durumSec(/^Talep onayında/);
    expect(gorunen(), 'Talep onayında').toEqual([2, 3, 5]);
    expect(screen.queryByRole('checkbox', { name: /^Seç: ST-/ }), 'sunucu onaysız talebi birleştirmez, seçim sunulmaz').toBeNull();
  });

  it('5286: onay bekleyen talep yoksa süzgeci çizilmez; seçiliyken son talep çıkarsa süzgeç yerinde kalır', async () => {
    liste = [talep(1, { benim: true })];
    sunucuKur();
    sar(<TaleplerimSayfasi />, SATIN_ALMA);
    await screen.findByText('ST-2026-001');
    expect(screen.queryByRole('button', { name: /^Talep onayında/ })).toBeNull();
    cleanup();
    liste = [talep(1, { benim: true }), talep(2, { durum: 'talep_onayda' })];
    sar(<TaleplerimSayfasi />, SATIN_ALMA);
    await screen.findByText('ST-2026-002');
    durumSec(/^Talep onayında 1/);
    fireEvent.click(within(screen.getByRole('group', { name: 'Kimin' })).getByRole('button', { name: /^Benim/ }));
    expect(screen.getByRole('button', { name: 'Talep onayında 0' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('5287: birleştirme yalnız sunucunun birleştireceği talebi seçtirir; ötekinin kutusu kapalıdır, basınca nedenini söyler', async () => {
    const teklifte = 'Teklif istendi; birleştirilemez';
    liste = [talep(1), talep(2, { durum: 'teklif_isteniyor' }), talep(3, { durum: 'teklif_isteniyor', teklifOzeti: { soruldu: 2, fiyatVeren: 0 } }), talep(4, { durum: 'degerlendirme' }),
      talep(5, { durum: 'onayda' }), talep(6, { birlesme: { talepId: talep(9).id, no: 'ST-2026-009', durum: 'taslak' } }), talep(7, { kalemler: [] })];
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />, SATIN_ALMA);
    await screen.findByText('ST-2026-007');
    durumSec(/^Satın almada/);
    const kutular = screen.getAllByRole('checkbox', { name: /^Seç: / });
    expect(kutular.map((x) => [x.getAttribute('aria-label'), x.getAttribute('aria-disabled') === 'true']).sort()).toEqual([
      ['Seç: ST-2026-001', false], ['Seç: ST-2026-002', false], [`Seç: ST-2026-003. ${teklifte}`, true], [`Seç: ST-2026-004. ${teklifte}`, true], [`Seç: ST-2026-005. ${teklifte}`, true],
      ['Seç: ST-2026-006. ST-2026-009 ile birleştirildi', true], ['Seç: ST-2026-007. Kalemi yok; birleştirilemez', true]]);
    fireEvent.click(screen.getByRole('checkbox', { name: `Seç: ST-2026-003. ${teklifte}` }));
    expect(await screen.findByText(`ST-2026-003: ${teklifte}`)).toBeTruthy();
    expect(screen.queryByRole('toolbar'), 'kapalı kutu seçmez').toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tümünü seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Birleştir' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/satin-alma-talepleri/birlestir')?.govde).toMatchObject({ talepIdleri: [liste[0]!.id, liste[1]!.id] }));
  });

  it('T27: eski satın alma Talepler ızgara kaydı varken sayfa açılır; yeni tablo o kaydı okumaz', async () => {
    localStorage.setItem('tmi:tablo:duzen:satin-alma-talepler', JSON.stringify({ sira: ['siradaki', 'kimde', 'yok'], genislik: { tutar: 999 }, sabit: { kimde: 'sol' } }));
    localStorage.setItem('tmi:tablo:sutun:satin-alma-talepler', JSON.stringify(['no', 'durum', 'talep']));
    liste = [talep(1)];
    sunucuKur();
    sar(<TaleplerimSayfasi />, SATIN_ALMA);
    const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
    await tablo.findByText('ST-2026-001');
    expect(tablo.getAllByRole('columnheader').map((th) => th.getAttribute('data-sutun')).filter(Boolean).slice(0, 5)).toEqual(['no', 'talep', 'durum', 'ihtiyac', 'termin']);
  });
});

describe('4414 talebin sayfası', () => {
  const surecli = (ek: Partial<TalepSureci>) => (t: Talebim): TalepSureci => ({ ...BOS_SUREC(t), ...ek });

  it('T15: adım şeridi sayıları (kalem, teklif, onay, sipariş, teslim)', async () => {
    liste = [talep(1, {
      durum: 'siparis_verildi', teklifOzeti: { soruldu: 3, fiyatVeren: 2 }, siparisler: [{ no: 'ORN-SA-0001', teslimDurumu: 'kismi' }],
      kalemler: [
        { ad: 'Deneme rulman', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, gelenMiktar: '4' },
        { ad: 'Deneme burç', miktar: '5', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, gelenMiktar: '2' },
      ],
    })];
    surec = surecli({ gecmis: [{ zaman: '2026-12-01T08:00:00Z', olay: 'onaylandi', kisiAdi: 'Deneme Müdür', ayrinti: null }] });
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const serit = await talebiAc('ST-2026-001');
    await waitFor(() => expect([...serit!.querySelectorAll('.tc-asama-bilgi')].map((e) => e.textContent)).toEqual([
      '2 kalem', '3 firma · 2 fiyat', 'Onaylandı', '1 sipariş', '1/2 kalem geldi · 1 kısmi',
    ]));
    const kalem = within(screen.getByRole('table', { name: 'ST-2026-001 kalemleri' }));
    const satir = kalem.getByText('Deneme burç').closest('tr')!;
    expect([satir.querySelector('td[data-sutun="gelen"]')?.textContent, satir.querySelector('td[data-sutun="kalan"]')?.textContent]).toEqual(['2 adet', '3 adet']);
  });

  it('T8: boş teklif ve sipariş bölümleri metinle söylenir', async () => {
    liste = [talep(1)];
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    await talebiAc('ST-2026-001');
    bolum(/^Teklifler/);
    expect(await screen.findByText('Henüz teklif istenmedi.')).toBeTruthy();
    bolum(/^Siparişler/);
    expect(await screen.findByText('Henüz sipariş verilmedi.')).toBeTruthy();
  });

  it('T17: sipariş satırının teslim durumu satır satırdır; tedarikçi ve tutar satın almasız okuyucuda gizli', async () => {
    liste = [talep(1, { durum: 'siparis_verildi', siparisler: [{ no: 'ORN-SA-0001', teslimDurumu: 'kismi' }] })];
    surec = surecli({ siparisler: [{
      no: 'ORN-SA-0001', teslimDurumu: 'kismi', siparisTarihi: '2026-12-01', termin: '2026-12-20', tedarikci: null, tutar: null, paraBirimi: null,
      satirlar: [
        { kalem: 'Deneme rulman', miktar: '4', gelen: '4', birim: 'adet', termin: null },
        { kalem: 'Deneme burç', miktar: '5', gelen: '2', birim: 'adet', termin: null },
        { kalem: 'Deneme pim', miktar: '2', gelen: null, birim: 'adet', termin: null },
      ],
    }] });
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    await talebiAc('ST-2026-001');
    bolum(/^Siparişler/);
    const tablo = within(await screen.findByRole('table', { name: 'ST-2026-001 siparişleri' }));
    const teslim = (ad: string) => tablo.getByText(ad).closest('tr')!.querySelector('td[data-sutun="durum"]')?.textContent;
    expect(['Deneme rulman', 'Deneme burç', 'Deneme pim'].map(teslim)).toEqual(['Geldi', 'Kısmi geldi', 'Bekleniyor']);
    expect(tablo.queryAllByRole('columnheader').map((th) => th.getAttribute('data-sutun'))).not.toContain('tedarikci');
    expect(screen.getByText('Tedarikçi ve tutar satın almada görünür.')).toBeTruthy();
  });

  it('T6: iptal talepte adım şeridi yok, iptal yazılır; geçmişte iptal ve geri alma olayları', async () => {
    liste = [talep(1, { durum: 'iptal' })];
    surec = surecli({ gecmis: [
      { zaman: '2026-12-01T08:00:00Z', olay: 'iptal', kisiAdi: 'Deneme Kişi', ayrinti: null },
      { zaman: '2026-12-02T08:00:00Z', olay: 'iptal_geri', kisiAdi: 'Deneme Kişi', ayrinti: null },
    ] });
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    durumSec(/^Hepsi/);
    expect(await talebiAc('ST-2026-001')).toBeNull();
    expect(screen.getByText('Talep iptal edildi.')).toBeTruthy();
    bolum(/^Geçmiş/);
    const tablo = within(await screen.findByRole('table', { name: 'ST-2026-001 geçmişi' }));
    expect(tablo.getByText('İptal edildi')).toBeTruthy();
    expect(tablo.getByText('İptal geri alındı')).toBeTruthy();
  });

  it('başkasının talebinde Düzenle, çizim ve alternatif izni yok; "Taleplere dön" tabloya döner', async () => {
    liste = [talep(1, { benim: false, talepEdenAdi: 'Deneme Öteki' })];
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    await talebiAc('ST-2026-001');
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(cagrilar.some((c) => c.yol.includes('/cizimler'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Taleplere dön/ }));
    expect(await screen.findByRole('table', { name: 'Talepler' })).toBeTruthy();
  });
});

describe('4414 adresler', () => {
  it('T21: eski /taleplerim?bolum=yeni adresi Talepler sayfasına yönlenir ve taslakla yeni talep penceresini açar', async () => {
    sunucuKur();
    const Eski = rotalar.find((r) => r.yol === '/taleplerim')!.ekran;
    render(
      <MemoryRouter initialEntries={[{ pathname: '/taleplerim', search: '?bolum=yeni', state: { taslak: [PLAN] } }]}>
        <QueryClientProvider client={istemciKur(TALEP_ACAN)}><BildirimSaglayici>
          <Routes><Route path="/taleplerim" element={<Eski />} /><Route path="/satin-alma/talepler" element={<TaleplerimSayfasi />} /></Routes>
        </BildirimSaglayici></QueryClientProvider>
      </MemoryRouter>,
    );
    const form = within(await screen.findByRole('dialog', { name: 'Yeni talep' }));
    expect(form.getByText('Plan ihtiyacı', { selector: '.sa-talep-kaynak *' })).toBeTruthy();
  });

  it('T19, 4417 T7: eski /taleplerim?bolum=on ve ?bolum=liste, hızlı işler ve Satın Alma kökü tek tabloya düşer; sekme yok', async () => {
    liste = [talep(1)];
    sunucuKur();
    const ekran = (yol: string) => rotalar.find((r) => r.yol === yol)!.ekran;
    const [Eski, Talepler, Kok] = [ekran('/taleplerim'), ekran('/satin-alma/talepler'), ekran('/satin-alma')];
    const agac = (giris: string, islemler: readonly string[]) => render(
      <MemoryRouter initialEntries={[giris]}>
        <QueryClientProvider client={istemciKur(islemler)}><BildirimSaglayici>
          <Routes>
            <Route path="/taleplerim" element={<Eski />} />
            <Route path="/satin-alma/talepler" element={<Talepler />} />
            <Route path="/satin-alma" element={<Kok />} />
          </Routes>
        </BildirimSaglayici></QueryClientProvider>
      </MemoryRouter>,
    );
    // 4541 a: ön talep satırı yalnız ön talep yetkisi olanda; bu satın almacıda (satin-alma.yaz, on-talep yok) tablo ön talepsiz.
    const tekTablo = async (onTalep: boolean) => {
      const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
      await tablo.findByText('ST-2026-001');
      if (onTalep) await tablo.findByText('HM-00007 · Deneme rulman');
      else expect(tablo.queryByText('HM-00007 · Deneme rulman')).toBeNull();
      expect(screen.queryByRole('tablist')).toBeNull();
      cleanup();
    };
    for (const islemler of [TALEP_ACAN, SATIN_ALMA]) {
      for (const b of ['on', 'liste']) { agac(`/taleplerim?bolum=${b}`, islemler); await tekTablo(islemler === TALEP_ACAN); }
    }
    agac(hizliIsler.find((h) => h.anahtar === 'satin-alma-talep')!.yol, TALEP_ACAN);
    await tekTablo(true);
    agac(hizliIsler.find((h) => h.anahtar === 'satin-alma-is-kutusu')!.yol, SATIN_ALMA);
    await tekTablo(false);
    agac('/satin-alma', SATIN_ALMA);
    await tekTablo(false);
  });

  it('T24, 4417 T6: satın alma okuyucuda bölümlü ?talep= merkezin ayrıntısını, bölümsüz ?talep= talebin sayfasını açar; talep eden ikisinde de talebin sayfasını görür', async () => {
    liste = [talep(1)];
    sunucuKur();
    const adres = `/satin-alma/talepler?talep=${liste[0]!.id}&bolum=quotes`;
    sar(<TaleplerSayfasi />, SATIN_ALMA, adres);
    expect(await screen.findByText('Satın alma merkezi')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Talepler' })).toBeNull();
    cleanup();
    sar(<TaleplerSayfasi />, TALEP_ACAN, adres);
    expect(await screen.findByText('ST-2026-001 · Deneme talep 1')).toBeTruthy();
    expect(screen.queryByText('Satın alma merkezi')).toBeNull();
    cleanup();
    sar(<TaleplerSayfasi />, SATIN_ALMA);
    expect(await screen.findByRole('table', { name: 'Talepler' })).toBeTruthy();
    expect(screen.queryByText('Satın alma merkezi')).toBeNull();
    cleanup();
    sar(<TaleplerSayfasi />, SATIN_ALMA, `/satin-alma/talepler?talep=${liste[0]!.id}`);
    expect(await screen.findByText('ST-2026-001 · Deneme talep 1')).toBeTruthy();
    expect(screen.queryByText('Satın alma merkezi')).toBeNull();
    expect(screen.getByRole('button', { name: 'Teklif al' })).toBeTruthy();
    cleanup();
    sar(<TaleplerSayfasi />, TALEP_ACAN, `/satin-alma/talepler?talep=${liste[0]!.id}`);
    expect(await screen.findByText('ST-2026-001 · Deneme talep 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Teklif al' })).toBeNull();
  });
});

// 4921 SA-7: liste ucu talep açma yetkisi ister; yalnız okuyan (muhasebe) hata yerine yetki kartını görür, uç hiç çağrılmaz.
describe('4921 talep açamayan okuyan', () => {
  it('liste ve bölümsüz talep adresi "Yetkiniz yok" der; bölümlü adres (siparişin bağlantısı) merkezi açar', async () => {
    liste = [talep(1, { durum: 'siparis_verildi' })];
    const cagrilar = sunucuKur();
    const MUHASEBE = ['sayfa.satin-alma', 'satin-alma.fiyat-oku', 'satin-alma.oku'];
    for (const adres of ['/satin-alma/talepler', `/satin-alma/talepler?talep=${liste[0]!.id}`]) {
      sar(<TaleplerSayfasi />, MUHASEBE, adres);
      expect(await screen.findByText('Yetkiniz yok')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Siparişleri aç' }).getAttribute('href')).toBe('/satin-alma/siparisler');
      expect(screen.queryByRole('table')).toBeNull();
      cleanup();
    }
    expect(cagrilar.filter((c) => c.yol.startsWith('/satin-alma-taleplerim'))).toEqual([]);
    sar(<TaleplerSayfasi />, MUHASEBE, `/satin-alma/talepler?talep=${liste[0]!.id}&bolum=order`);
    expect(await screen.findByText(/Merkezde açılan/)).toBeTruthy();
    expect(screen.queryByText('Yetkiniz yok')).toBeNull();
  });
});

describe('4417 iş tuşları', () => {
  const YAZAN = ['sayfa.satin-alma', 'satin-alma.talep-ac', 'satin-alma.oku', 'satin-alma.yaz'];
  const ONAYCI = ['sayfa.satin-alma', 'satin-alma.talep-ac', 'satin-alma.oku', 'satin-alma.onayla'];
  const OKUYAN = ['sayfa.satin-alma', 'satin-alma.oku'];
  // Talep 1 taslak, 2 onayda (karar onaysız), 3 onayda (karar onaylı), 4 siparişte.
  const dortTalep = () => [talep(1), talep(2, { durum: 'onayda', kararOnayli: false }), talep(3, { durum: 'onayda', kararOnayli: true }), talep(4, { durum: 'siparis_verildi' })];
  function Konum() {
    const k = useLocation();
    return <output aria-label="Konum">{`${k.pathname}${k.search}`}</output>;
  }
  const sayfa = (islemler: readonly string[]) => sar(
    <Routes><Route path="/satin-alma/talepler" element={<TaleplerimSayfasi />} /><Route path="*" element={null} /></Routes>, islemler,
  );
  const sarKonumlu = (islemler: readonly string[], adres = '/satin-alma/talepler') => sar(<><Konum />{
    <Routes>
      <Route path="/satin-alma/talepler" element={<TaleplerSayfasi />} />
      <Route path="/satin-alma/teklifler" element={<><h2>Teklifler sayfası</h2><TekliflerSayfasi /></>} />
      <Route path="/satin-alma/siparisler" element={<><h2>Siparişler sayfası</h2><SiparislerSayfasi /></>} />
      <Route path="*" element={<p>Başka sayfa</p>} />
    </Routes>
  }</>, islemler, adres);
  const tuslar = async () => {
    const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
    return Object.fromEntries([1, 2, 3, 4].map((n) => {
      const no = `ST-2026-00${String(n)}`;
      const hucre = tablo.getByText(no).closest('tr')!;
      return [no, [...hucre.querySelectorAll('.sa-islem-dugme')].map((b) => b.textContent?.trim())];
    }));
  };

  it('T4 (4433 T2): satın almacının tuşu İşlem sütununda; taslakta Teklif al, onaylı kararda Siparişe çevir, onaysız onayda ve siparişte yok', async () => {
    liste = dortTalep();
    sunucuKur();
    sayfa(YAZAN);
    durumSec(/^Hepsi/);
    expect(await tuslar()).toEqual({ 'ST-2026-001': ['Teklif al'], 'ST-2026-002': [], 'ST-2026-003': ['Siparişe çevir'], 'ST-2026-004': [] });
    expect([...document.querySelectorAll('.sa-islem-dugme')].map((b) => b.closest('td')?.getAttribute('data-sutun'))).toEqual(['islem', 'islem']);
  });

  it('T4, 4443: tuşa basmak talebin sayfasını açmaz; Siparişe çevir Siparişler sayfasında, Teklif al Teklifler sayfasında talebi açar', async () => {
    liste = dortTalep();
    sunucuKur();
    sarKonumlu(YAZAN);
    durumSec(/^Hepsi/);
    const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
    fireEvent.click(within(tablo.getByText('ST-2026-003').closest('tr')!).getByRole('button', { name: /Siparişe çevir/ }));
    await waitFor(() => expect(screen.getByRole('status', { name: 'Konum' }).textContent).toBe(`/satin-alma/siparisler?talep=${liste[2]!.id}&bolum=order`));
    expect(screen.getByRole('heading', { name: 'Siparişler sayfası' })).toBeTruthy();
    expect(await screen.findByText(`Merkezde açılan (orders): ${liste[2]!.id} · order`)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'ST-2026-003 adımları' })).toBeNull();
    cleanup();
    sarKonumlu(YAZAN);
    durumSec(/^Hepsi/);
    const tablo2 = within(await screen.findByRole('table', { name: 'Talepler' }));
    fireEvent.click(within(tablo2.getByText('ST-2026-001').closest('tr')!).getByRole('button', { name: /Teklif al/ }));
    await waitFor(() => expect(screen.getByRole('status', { name: 'Konum' }).textContent).toBe(`/satin-alma/teklifler?talep=${liste[0]!.id}&bolum=quotes`));
    expect(screen.getByRole('heading', { name: 'Teklifler sayfası' })).toBeTruthy();
    expect(await screen.findByText(`Merkezde açılan (rfqs): ${liste[0]!.id} · quotes`)).toBeTruthy();
  });

  it('T6, 4681: bölümlü adresle açılan merkez talebi bölümsüz adrese yönlendirince herkesin gördüğü talep sayfası açılır, merkez kalmaz', async () => {
    liste = dortTalep();
    merkez.yazar = liste[0]!.id;
    sunucuKur();
    sarKonumlu(YAZAN, `/satin-alma/talepler?talep=${liste[0]!.id}&bolum=rfq`);
    expect(await screen.findByText('ST-2026-001 · Deneme talep 1')).toBeTruthy();
    expect(screen.queryByText('Satın alma merkezi')).toBeNull();
  });

  // 4557: onaysız onaydaki talepte Onayla ve Reddet; ikisi de fiyat onayı penceresini açar (sayfa değişmez); Onaylar bağlantısı talep-onayi-bandi testinde.
  it('T4: onaycı yalnız onaysız onayda Onayla ve Reddet görür, pencere açılır, sayfa değişmez; talep eden ve yalnız okuyan hiç tuş görmez', async () => {
    liste = dortTalep();
    sunucuKur();
    sarKonumlu(ONAYCI);
    durumSec(/^Hepsi/);
    expect(await tuslar()).toEqual({ 'ST-2026-001': [], 'ST-2026-002': ['Onayla', 'Reddet'], 'ST-2026-003': [], 'ST-2026-004': [] });
    const konum = screen.getByRole('status', { name: 'Konum' }).textContent;
    fireEvent.click(screen.getByRole('button', { name: 'ST-2026-002 fiyatı onayla' }));
    await screen.findByRole('dialog');
    expect(screen.getByRole('status', { name: 'Konum' }).textContent).toBe(konum);
    for (const islemler of [OKUYAN, TALEP_ACAN]) {
      cleanup();
      sayfa(islemler);
      durumSec(/^Hepsi/);
      expect(Object.values(await tuslar()).flat()).toEqual([]);
    }
  });

  it('T5, 4469: talebin sayfasında adımın tuşu birincildir; kendi taslak talebinde Düzenle başlıkta, birincilin hemen solunda; başkasının talebinde yalnız iş tuşu', async () => {
    liste = [talep(1, { benim: true, duzenlenebilir: true }), talep(3, { durum: 'onayda', kararOnayli: true, benim: false })];
    sunucuKur();
    sayfa(YAZAN);
    await talebiAc('ST-2026-001');
    const birincil = screen.getByRole('button', { name: 'Teklif al' });
    const duzenle = screen.getByRole('button', { name: /Düzenle/ });
    const eylem = birincil.closest('.tc-sbaslik-eylem');
    expect(eylem?.closest('.tc-sbaslik')).toBeTruthy();
    expect(duzenle.closest('.tc-sbaslik-eylem')).toBe(eylem);
    const dugmeler = [...eylem!.querySelectorAll('button')].map((b) => b.textContent?.trim()).filter((x) => x === 'Düzenle' || x === 'Teklif al');
    expect(dugmeler).toEqual(['Düzenle', 'Teklif al']);
    // Sayfanın altında ikinci bir tuş kümesi kalmadı.
    expect(screen.getAllByRole('button', { name: /Düzenle/ })).toHaveLength(1);
    fireEvent.click(duzenle);
    expect(await screen.findByRole('dialog', { name: 'ST-2026-001 düzenle' })).toBeTruthy();
    cleanup();
    sunucuKur();
    sayfa(YAZAN);
    await talebiAc('ST-2026-003');
    expect(screen.getByRole('button', { name: 'Siparişe çevir' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Düzenle/ })).toBeNull();
  });

  it('4507 madde 6, 4665 (T6, T7): onayda bekleyen talepte İşleme alınmadı ve iş günü (ipucunda süre ve başlangıç); taslak İşlemde; satın almayı yazan açılmamış taslağı açınca incele bir kez çağrılır, okuyan açınca çağrılmaz', async () => {
    const yok = { inceleyenAdi: null, zaman: null };
    liste = [
      talep(1, { durum: 'talep_onayda', inceleme: { durum: 'isleme_alinmadi', bekleyenGun: 3, baslangic: '2026-12-09', sure: 2, ...yok } }),
      talep(2, { inceleme: { durum: 'islemde', bekleyenGun: null, baslangic: null, sure: null, inceleyenAdi: 'Deneme Alıcı', zaman: '2026-12-15T07:42:00Z' } }),
      talep(3, { inceleme: { durum: 'islemde', bekleyenGun: null, baslangic: null, sure: null, ...yok } }),
    ];
    const cagrilar = sunucuKur();
    sayfa(YAZAN);
    const tablo = await screen.findByRole('table', { name: 'Talepler' });
    const hucre = (no: string) => [...tablo.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes(no))?.querySelector('td[data-sutun="durum"]');
    await waitFor(() => expect(hucre('ST-2026-001')?.textContent).toBe('İşleme alınmadı3 iş günüdür onay bekliyor'));
    expect(hucre('ST-2026-001')?.querySelector('[title]')?.getAttribute('title')).toBe('Süre: 2 iş günü. 09.12.2026 tarihinden beri bekliyor.');
    expect(hucre('ST-2026-002')?.textContent).toBe('İşlemde');
    expect(hucre('ST-2026-003')?.textContent).toBe('İşlemde');
    expect(screen.queryByText('Talepte')).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklar, satirlar] = vi.mocked(csvIndir).mock.lastCall!;
    expect(satirlar.map((r) => r[basliklar.indexOf('Durum')])).toEqual(['İşleme alınmadı (3 iş günüdür onay bekliyor)', 'İşlemde', 'İşlemde']);
    const incele = () => cagrilar.filter((c) => c.yol.endsWith('/incele')).map((c) => c.yol);
    await talebiAc('ST-2026-001');
    await screen.findByRole('table', { name: 'ST-2026-001 kalemleri' });
    expect(screen.getByText('3 iş günüdür onay bekliyor').closest('[title]')?.getAttribute('title')).toBe('Süre: 2 iş günü. 09.12.2026 tarihinden beri bekliyor.');
    expect(screen.queryByText('İşleme alan')).toBeNull();
    // Arayüz 4665 D1: onay bekleyen talepte şeridin ilk adımı talep onayı, kalem "Talep onayında" (teklif toplanmıyor).
    expect(within(screen.getByRole('list', { name: 'ST-2026-001 adımları' })).getByText('Talep onayı')).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'ST-2026-001 kalemleri' })).queryByText('Teklif toplanıyor')).toBeNull();
    expect(within(screen.getByRole('table', { name: 'ST-2026-001 kalemleri' })).getAllByText('Talep onayında').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Taleplere dön' }));
    await talebiAc('ST-2026-003');
    await waitFor(() => expect(incele()).toEqual([`/satin-alma-talepleri/${talep(3).id}/incele`]));
    expect(screen.getByText('Henüz açılmadı')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taleplere dön' }));
    await talebiAc('ST-2026-002');
    expect((await screen.findByText('İşleme alan')).nextElementSibling?.textContent).toBe('Deneme Alıcı · 15.12.2026 10:42');
    expect(incele()).toHaveLength(1);
    cleanup();
    const okuyan = sunucuKur();
    sayfa(OKUYAN);
    await talebiAc('ST-2026-003');
    await screen.findByRole('table', { name: 'ST-2026-003 kalemleri' });
    expect(okuyan.some((c) => c.yol.endsWith('/incele'))).toBe(false);
  });

  it('4469, 4507: kalem satırı açılınca kart ayrıntısı kalem tablosunun alt satırında başlıklı föy kartıdır; her ad değeriyle bir çifttir', async () => {
    const malzeme = { kalite: 'ORN-K1', durum: null, islem: null, olcu: 'Ø50 mm', aciklama: null,
      ayrinti: [{ ad: 'Kalite', deger: 'ORN-K1' }, { ad: 'Ölçü', deger: 'Ø50 mm' }, { ad: 'Durum', deger: 'ORN-tavlı' }] };
    liste = [talep(1, { benim: true, duzenlenebilir: true, kalemler: [{ ad: 'Deneme mil', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzeme }] })];
    sunucuKur();
    sayfa(YAZAN);
    await talebiAc('ST-2026-001');
    const tablo = await screen.findByRole('table', { name: 'ST-2026-001 kalemleri' });
    fireEvent.click(within(tablo).getByRole('button', { name: /^Aç: Deneme mil/ }));
    const kart = await within(tablo).findByRole('region', { name: 'Kart ayrıntısı' });
    expect(within(kart).getByText('Malzeme kartı')).toBeTruthy();
    const dl = kart.querySelector('dl')!;
    expect(dl.closest('tr')?.classList.contains('tc-tablo-ayrinti')).toBe(true);
    expect(dl.closest('.sa-ts-kalemler')).toBeTruthy();
    expect([...dl.children].map((c) => [c.tagName, c.querySelector('dt')?.textContent, c.querySelector('dd')?.textContent]))
      .toEqual([['DIV', 'Kalite', 'ORN-K1'], ['DIV', 'Ölçü', 'Ø50 mm'], ['DIV', 'Durum', 'ORN-tavlı']]);
  });  it('4507 (Test 1): başkasının talebinde sunucu kart ayrıntısını gönderdiyse (satın alma) kalem açılır ve föy kartı görünür', async () => {
    const malzeme = { kalite: 'ORN-K1', durum: null, islem: null, olcu: null, aciklama: null, ayrinti: [{ ad: 'Kalite', deger: 'ORN-K1' }] };
    liste = [talep(1, { benim: false, kalemler: [{ ad: 'Deneme mil', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzeme }] })];
    sunucuKur();
    sayfa(YAZAN);
    await talebiAc('ST-2026-001');
    const tablo = await screen.findByRole('table', { name: 'ST-2026-001 kalemleri' });
    fireEvent.click(within(tablo).getByRole('button', { name: /^Aç: Deneme mil/ }));
    const kart = await within(tablo).findByRole('region', { name: 'Kart ayrıntısı' });
    expect(within(kart).getByText('ORN-K1')).toBeTruthy();
  });

  it('4507 madde 1: emirli talepte Proje satırının etiketi "(emirden)" der; emirsiz projeli talepte demez; projesizde satır yok', async () => {
    liste = [talep(1, { uretimEmriNo: 'ORN-UE-0031', proje: { id: 5, kod: 'ORN-PRJ-5', ad: 'ORN proje' } }), talep(2, { proje: { id: 6, kod: 'ORN-PRJ-6', ad: 'ORN diğer' } }), talep(3)];
    sunucuKur();
    sayfa(YAZAN);
    await talebiAc('ST-2026-001');
    expect((await screen.findByText('Proje (emirden)')).nextElementSibling?.textContent).toBe('ORN-PRJ-5 · ORN proje');
    cleanup();
    sunucuKur();
    sayfa(YAZAN);
    await talebiAc('ST-2026-002');
    expect((await screen.findByText('Proje')).nextElementSibling?.textContent).toBe('ORN-PRJ-6 · ORN diğer');
    cleanup();
    sunucuKur();
    sayfa(YAZAN);
    await talebiAc('ST-2026-003');
    await screen.findByRole('table', { name: 'ST-2026-003 kalemleri' });
    expect(screen.queryByText('Proje')).toBeNull();
  });
});

describe('5050 talebin kaynağı', () => {
  it('Logo\'dan alınan talep listede ve kendi sayfasında aynı işaretle durur; süzgeç ayırır; Kaynak sütunu kapalı gelir (5449)', async () => {
    liste = [talep(1, { logodanAlindi: true }), talep(2, { logodanAlindi: false })];
    sunucuKur();
    sar(<TaleplerimSayfasi />, SATIN_ALMA);
    const tablo = await screen.findByRole('table', { name: 'Talepler' });
    await within(tablo).findByText('ST-2026-001');
    // Sütun seçimi sekme boyunca bellekte de durur: sonraki testler varsayılan sütunlarla başlasın diye sonda geri alınır.
    const sutunSec = () => { fireEvent.click(screen.getByRole('checkbox', { name: 'Kaynak', hidden: true })); };
    expect(tablo.querySelector('th[data-sutun="kaynak"]')).toBeNull();
    sutunSec();
    const kaynaklar = () => [...document.querySelectorAll('table[aria-label="Talepler"] tbody tr')].map((r) => [r.querySelector('td[data-sutun="no"]')?.textContent, r.querySelector('td[data-sutun="kaynak"]')?.textContent] as const);
    expect(kaynaklar().filter(([no]) => no?.startsWith('ST-')).sort()).toEqual([['ST-2026-001', "Logo'dan"], ['ST-2026-002', 'CORE']]);
    const cip = (ad: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Kaynak' })).getByRole('button', { name: ad }));
    // Telefonda çip satırı yalnız süzgeç basılıyken durur.
    const dardaGizli = () => screen.getByRole('group', { name: 'Kaynak' }).closest('[data-darda-gizli]') !== null;
    expect(dardaGizli()).toBe(true);
    sutunSec();
    cip("CORE'da açılan");
    expect(dardaGizli()).toBe(false);
    await waitFor(() => expect(screen.queryByText('ST-2026-001')).toBeNull());
    expect(screen.getByText('ST-2026-002')).toBeTruthy();
    cip("Logo'dan gelen");
    await waitFor(() => expect(screen.queryByText('ST-2026-002')).toBeNull());
    fireEvent.click(screen.getByText('ST-2026-001'));
    expect((await screen.findAllByText("Logo'dan")).some((e) => e.closest('table') === null)).toBe(true);
  });
});

describe('4433 sütunlar ve ortak ızgara', () => {
  const OKUYAN = ['sayfa.satin-alma', 'satin-alma.oku'];
  const tablo = () => screen.findByRole('table', { name: 'Talepler' });
  const sutunlar = (t: HTMLElement) => [...t.querySelectorAll('thead th')].map((h) => h.getAttribute('data-sutun')).filter(Boolean);
  const satir = (t: HTMLElement, metin: string): HTMLElement => {
    const r = [...t.querySelectorAll<HTMLElement>('tbody tr')].find((x) => x.textContent?.includes(metin));
    if (!r) throw new Error(`${metin} satırı yok`);
    return r;
  };
  const hucre = (r: HTMLElement, sutun: string) => r.querySelector(`td[data-sutun="${sutun}"]`)?.textContent ?? null;
  const nolar = (t: HTMLElement) => [...t.querySelectorAll<HTMLElement>('tbody tr')].map((r) => hucre(r, 'no'));

  it('T1: her bilgi kendi sütununda, sırayla; Talep hücresinde yalnız başlık', async () => {
    liste = [talep(1, { talepEdenAdi: 'Deneme Kişi', oncelik: 'acil', ihtiyacTarihi: '2026-12-20', sebep: 'siparis',
      iz: { acan: { ad: 'Deneme Açan', zaman: '2026-10-09T08:00:00Z' }, duzenleyen: { ad: 'Deneme Düzenleyen', zaman: '2026-10-10T08:00:00Z' } },
      onayAdimlari: { planlama: { hal: 'verildi', kisiAdi: 'Deneme Planlama', zaman: '2026-10-11T08:00:00Z', vekaletenAdi: null, acan: false }, onay: { hal: 'bekliyor', kisiAdi: null, zaman: null, vekaletenAdi: null, acan: false } },
      kalemler: [talep(1).kalemler[0]!, { ...talep(1).kalemler[0]!, ad: 'Deneme pul' }] })];
    sunucuKur();
    sar(<TaleplerimSayfasi />, OKUYAN);
    const t = await tablo();
    await within(t).findByText('ST-2026-001');
    expect(sutunlar(t)).toEqual(['no', 'talep', 'durum', 'ihtiyac', 'termin', 'onaylar', 'tarih', 'kalem', 'eden', 'oncelik', 'sebep', 'kategori', 'rfq', 'teklif', 'siparis', 'logo', 'kayitIzi', 'islem']);
    const r = satir(t, 'ST-2026-001');
    expect(hucre(r, 'onaylar')).toMatch(/11\.10.*Bekliyor/);
    expect(hucre(r, 'kayitIzi')).toContain('Açan: Deneme Açan');
    expect(hucre(r, 'kayitIzi')).toContain('Düzenleyen: Deneme Düzenleyen');
    expect(hucre(r, 'talep')).toBe('Deneme talep 1');
    expect(hucre(r, 'kalem')).toBe('2 kalem · 2 açık');
    expect(hucre(r, 'ihtiyac')).toBe('20.12.2026');
    expect(hucre(r, 'tarih')).toBe('09.10.2026');
    expect(hucre(r, 'eden')).toBe('Deneme Kişi');
    expect(hucre(r, 'oncelik')).toBe('Acil');
    expect(hucre(r, 'sebep')).toBe('Satış siparişi');
  });

  it('4540 (6): Logo sütunu talebin Logo durumunu rozetle gösterir (tek istek, sayı kimliğiyle); talep açan sütunu görmez, rozet sormaz', async () => {
    liste = [talep(1, { sayi: 41 }), talep(2, { sayi: 42 }), talep(3)];
    const cagrilar = sunucuKur();
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => (adres.startsWith('/api/logo/belge-durumlari?')
      ? (cagrilar.push({ yol: adres.replace('/api', ''), govde: null }), json(200, { durumlar: [{ id: 41, durum: 'logoda', kayitNo: '9101', neden: "Logo'dan alındı (otomatik)", elle: false }] }))
      : asil(adres, istek))));
    sar(<TaleplerimSayfasi />, OKUYAN);
    const t = await tablo();
    await waitFor(() => expect(hucre(satir(t, 'ST-2026-001'), 'logo')).toBe("Logo'da"));
    expect(hucre(satir(t, 'ST-2026-002'), 'logo')).toBe('—');
    expect(cagrilar.filter((c) => c.yol.startsWith('/logo/belge-durumlari?')).map((c) => c.yol)).toEqual(['/logo/belge-durumlari?tur=talep&id=41,42']);
    cleanup();
    const ikinci = sunucuKur();
    sar(<TaleplerimSayfasi />, TALEP_ACAN);
    const t2 = await tablo();
    await within(t2).findByText('ST-2026-001');
    expect(sutunlar(t2)).not.toContain('logo');
    expect(ikinci.some((c) => c.yol.startsWith('/logo/'))).toBe(false);
  });

  it('4898: Emir durumu sütunu yalnız emri iptal edilmiş talep varken; CSV ekrandaki metin, arama ve sayfadaki bant iptal emri bulur', async () => {
    const kalem = talep(1).kalemler[0]!;
    liste = [talep(1, { uretimEmriNo: 'UE-ORN-1', emirIptali: { iptal: 1, emirli: 1 }, kalemler: [{ ...kalem, uretimEmriNo: 'UE-ORN-1', iptalEmirNo: 'UE-ORN-1' }] }),
      talep(2, { durum: 'siparis_verildi', emirIptali: { iptal: 1, emirli: 2 }, kalemler: [{ ...kalem, iptalEmirNo: 'UE-ORN-2', iptalBekleyen: [{ no: 'SP-ORN-2', miktar: '5.000000', birim: 'adet', termin: '2020-02-03' }] }, { ...kalem, ad: 'Deneme pul', uretimEmriNo: 'UE-ORN-3' }] }), talep(3)];
    sunucuKur();
    sar(<TaleplerimSayfasi />, OKUYAN);
    const t = await tablo();
    await within(t).findByText('ST-2026-001');
    expect(sutunlar(t).slice(0, 7)).toEqual(['no', 'talep', 'durum', 'ihtiyac', 'termin', 'tarih', 'emir-iptali']);
    expect(['ST-2026-001', 'ST-2026-002', 'ST-2026-003'].map((n) => hucre(satir(t, n), 'emir-iptali'))).toEqual(['Emri iptal edildi', 'Emri iptal: 1/2 kalem', '—Girilmemiş']);
    fireEvent.click(within(t).getByText('ST-2026-002'));
    const bant = (await screen.findByText('Talebin üretim emri iptal edildi')).closest('.tc-bant')!;
    expect(bant.textContent).toContain('UE-ORN-2. Sipariş verildi (SP-ORN-2), 5 adet bekleniyor, termini 03.02.2020 tarihinde geçti. Malzeme gerekmiyorsa satın alma siparişten düşsün.');
    const kalemler = screen.getByRole('table', { name: 'ST-2026-002 kalemleri' });
    expect([...kalemler.querySelectorAll('tbody td[data-sutun="emir"]')].map((e) => e.textContent)).toEqual(['UE-ORN-2iptal edildi', 'UE-ORN-3']);
    cleanup();
    liste = [talep(1), talep(3)];
    sunucuKur();
    sar(<TaleplerimSayfasi />, OKUYAN);
    const t2 = await tablo();
    await within(t2).findByText('ST-2026-001');
    expect(sutunlar(t2)).not.toContain('emir-iptali');
  });

  it('4507 madde 1: Proje sütunu Kalemler\'den önce, yalnız projeli talep varken; projesiz satırda Girilmemiş', async () => {
    liste = [talep(1, { proje: { id: 5, kod: 'ORN-PRJ-5', ad: 'ORN proje' } }), talep(2)];
    sunucuKur();
    sar(<TaleplerimSayfasi />, OKUYAN);
    const t = await tablo();
    await within(t).findByText('ST-2026-001');
    expect(sutunlar(t).slice(5, 8)).toEqual(['tarih', 'proje', 'kalem']);
    expect([hucre(satir(t, 'ST-2026-001'), 'proje'), hucre(satir(t, 'ST-2026-002'), 'proje')]).toEqual(['ORN-PRJ-5', '—Girilmemiş']);
    cleanup();
    liste = [talep(2)];
    sunucuKur();
    sar(<TaleplerimSayfasi />, OKUYAN);
    const bos = await tablo();
    await within(bos).findByText('ST-2026-002');
    expect(sutunlar(bos)).not.toContain('proje');
  });

  it('T3: ön talepte İşlem sütununda Talebe çevir ve Yoksay; Ön talep ayrıntısı sütunu yalnız ön talep varken', async () => {
    liste = [talep(1)];
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const t = await tablo();
    const on = await waitFor(() => satir(t, 'HM-00007 · Deneme rulman'));
    const islem = within(on.querySelector('td[data-sutun="islem"]') as HTMLElement);
    expect(islem.getByRole('button', { name: /Talebe çevir/ })).toBeTruthy();
    expect(islem.getByRole('button', { name: 'Yoksay' })).toBeTruthy();
    expect(hucre(on, 'talep')).toBe('HM-00007 · Deneme rulman');
    expect(hucre(on, 'kalem')).toBe('6 adet · UE-000031');
    expect(sutunlar(t)).toContain('ayrinti');
    expect(hucre(satir(t, 'ST-2026-001'), 'ayrinti')).toMatch(/^—/);
    cleanup();
    sar(<TaleplerimSayfasi />, OKUYAN);
    const t2 = await tablo();
    await within(t2).findByText('ST-2026-001');
    expect(sutunlar(t2)).not.toContain('ayrinti');
  });

  it('T5: RFQ no hücresinde yalnız numara, teklif sayısı Teklif sütununda', async () => {
    liste = [talep(1, { durum: 'degerlendirme', rfqNo: 'RFQ-2026-001', teklifOzeti: { soruldu: 3, fiyatVeren: 2 } })];
    sunucuKur();
    sar(<TaleplerimSayfasi />, OKUYAN);
    const t = await tablo();
    await within(t).findByText('ST-2026-001');
    const r = satir(t, 'ST-2026-001');
    expect(hucre(r, 'rfq')).toBe('RFQ-2026-001');
    expect(hucre(r, 'teklif')).toBe('3 firma · 2 fiyat');
    // Dışa aktarımda da ayrı alanlar; İşlem sütunu girmez.
    fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklar, satirlar] = vi.mocked(csvIndir).mock.lastCall!;
    const alan = (b: string) => satirlar[0]![basliklar.indexOf(b)];
    expect(alan('RFQ no')).toBe('RFQ-2026-001');
    expect(alan('Teklif')).toBe('3 firma · 2 fiyat');
    expect(alan('Talep')).toBe('Deneme talep 1');
    expect(basliklar).not.toContain('İşlem');
  });

  it('T7: başlık menüsünde değer listesiyle Durum süzülür; İhtiyaç tarihe, Öncelik önem sırasına göre sıralanır', async () => {
    liste = [
      talep(1, { durum: 'onayda', ihtiyacTarihi: '2026-12-20', oncelik: 'dusuk' }),
      talep(2, { durum: 'degerlendirme', ihtiyacTarihi: '2027-01-05', oncelik: 'acil' }),
      talep(3, { durum: 'onayda', ihtiyacTarihi: '2026-11-30', oncelik: 'normal' }),
    ];
    sunucuKur();
    sar(<TaleplerimSayfasi />, OKUYAN);
    const t = await tablo();
    await within(t).findByText('ST-2026-003');
    fireEvent.click(screen.getByRole('button', { name: 'Durum sütunu' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Teklif toplanıyor/ }));
    expect(nolar(t)).toEqual(['ST-2026-001', 'ST-2026-003']);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Tümü/ }));
    expect(nolar(t)).toEqual(['ST-2026-001', 'ST-2026-002', 'ST-2026-003']);
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Durum süzgeci' }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'İhtiyaç tarihi sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Artan sırala' }));
    expect(nolar(t)).toEqual(['ST-2026-003', 'ST-2026-001', 'ST-2026-002']);
    fireEvent.click(screen.getByRole('button', { name: 'Öncelik sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Artan sırala' }));
    expect(nolar(t)).toEqual(['ST-2026-002', 'ST-2026-003', 'ST-2026-001']);
  });

  it('4473/4571: liste açılışta talep tarihine göre yeniden eskiye, son açılan en üstte, ön talep altta', async () => {
    // Sunucu sırasından bağımsız: listeye eski talep önce gelse de yeni açılan üstte görünür. 21:30Z tesiste ertesi gündür (UTC+3).
    liste = [
      talep(1, { olusturma: '2026-12-01T08:00:00Z' }),
      talep(2, { olusturma: '2026-12-13T21:30:00Z' }),
      talep(3, { olusturma: '2026-12-10T08:00:00Z' }),
    ];
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const t = await tablo();
    await within(t).findByText('ST-2026-003');
    await waitFor(() => satir(t, 'HM-00007 · Deneme rulman'));
    expect(nolar(t)).toEqual(['ST-2026-002', 'ST-2026-003', 'ST-2026-001', '—']);
    expect(hucre(satir(t, 'ST-2026-002'), 'tarih')).toBe('14.12.2026');
    expect(hucre(satir(t, 'ST-2026-001'), 'tarih')).toBe('01.12.2026');
    expect(t.querySelector('th[data-sutun="tarih"]')?.getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(screen.getByRole('button', { name: 'Talep tarihi sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Artan sırala' }));
    expect(nolar(t)).toEqual(['ST-2026-001', 'ST-2026-003', 'ST-2026-002', '—']);
    // Dışa aktarımda Talep tarihi tesis günüdür; ön talepte boş.
    fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklar, csvSatirlari] = vi.mocked(csvIndir).mock.lastCall!;
    const tarihler = csvSatirlari.map((r) => r[basliklar.indexOf('Talep tarihi')]);
    expect(tarihler.slice(0, 3)).toEqual(['01.12.2026', '10.12.2026', '14.12.2026']);
    expect(tarihler[3] ?? null).toBeNull();
    // Süzgeç ekranda yazılan günle eşleşir: UTC 13.12 21:30'da açılan talep tesiste 14.12'dir.
    fireEvent.click(screen.getByRole('button', { name: 'Talep tarihi sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Talep tarihi süzgeci' }), { target: { value: '14.12.2026' } });
    await waitFor(() => expect(nolar(t)).toEqual(['ST-2026-002']));
  });
});

describe('4441 D9: merkezin e-posta düğmesi', () => {
  // Kullanıcı 17:31Z madde 7: belge e-postası özelliği kapalı olsa da yazanın E-posta düğmesi doğrudan gönderim penceresini açar
  // (pencere eksik şartı yazar); e-posta programına yönlendiren taslak yalnız köprü kurulmamışken (yazmayan) kalır.
  const ozellikKapali = () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      if (adres.endsWith('/bildirimler/posta-hesabim')) {
        return json(200, { adres: null, kayitli: false, kaydedildi: null, sonDeneme: null, sonSonuc: null, sonHata: null, ozellik: { acik: false } });
      }
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
  };
  it('yazan: özellik kapalıyken de köprü kurulur', async () => {
    ozellikKapali();
    sar(<TekliflerSayfasi />, SATIN_ALMA, '/satin-alma/teklifler');
    await waitFor(() => { expect(merkez.bagli?.eposta).toBe(true); });
  });
  it('yalnız okuyan: köprü kurulmaz', async () => {
    ozellikKapali();
    sar(<TekliflerSayfasi />, ['sayfa.satin-alma', 'satin-alma.oku'], '/satin-alma/teklifler');
    await waitFor(() => { expect(merkez.bagli).not.toBeNull(); });
    expect(merkez.bagli?.eposta).toBe(false);
  });
});

// 4665 D3 (Test T12, T15): onay bandı talebin sayfasında, sayfa üzerinden: yetkisize bant yok, süreç gelmeden karar kapalı,
// Onaylar'dan (donus=onaylar) açılan talep geri ve karar sonrası Onaylar'a, dönüşsüz açılan Talepler'e döner.
describe('4665 D3 talebin sayfasında talep onayı', () => {
  const ONAYCI = [...SATIN_ALMA, 'satin-alma.onayla'];
  const onayda = () => talep(1, { durum: 'talep_onayda', benim: false, surum: 2 });
  function Yer() { const l = useLocation(); return <p data-yer="">{l.pathname}</p>; }
  const yer = () => document.querySelector('[data-yer]')?.textContent;
  const ac = (islemler: readonly string[], donus: boolean) =>
    sar(<><TaleplerimSayfasi /><Yer /></>, islemler, `/satin-alma/talepler?talep=${onayda().id}${donus ? '&donus=onaylar' : ''}`);
  const bant = () => screen.findByRole('region', { name: 'Talep onayı' });
  const acikBekle = async (d: HTMLElement) => { await waitFor(() => expect((d as HTMLButtonElement).disabled).toBe(false)); };

  it('T15: donus=onaylar ile açılan talepte "Onaylara dön"; geri Onaylar\'a gider', async () => {
    liste = [onayda()];
    sunucuKur();
    ac(ONAYCI, true);
    fireEvent.click(await screen.findByRole('button', { name: /Onaylara dön/ }));
    expect(screen.queryByRole('button', { name: /Taleplere dön/ })).toBeNull();
    await waitFor(() => expect(yer()).toBe('/satin-alma/onaylar'));
  });

  it('T15: donus=onaylar ile açılan talepte karar sonrası Onaylar\'a dönülür', async () => {
    liste = [onayda()];
    const cagrilar = sunucuKur();
    ac(ONAYCI, true);
    const onayla = within(await bant()).getByRole('button', { name: 'Onayla' });
    await acikBekle(onayla);
    fireEvent.click(onayla);
    await waitFor(() => expect(cagrilar.filter((c) => c.yol.endsWith('/talep-onayi'))).toHaveLength(1));
    await waitFor(() => expect(yer()).toBe('/satin-alma/onaylar'));
  });

  it('T15: dönüşsüz açılan talepte "Taleplere dön"; karar sonrası Talepler tablosunda kalınır', async () => {
    liste = [onayda()];
    const cagrilar = sunucuKur();
    ac(ONAYCI, false);
    expect(await screen.findByRole('button', { name: /Taleplere dön/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Onaylara dön/ })).toBeNull();
    const onayla = within(await bant()).getByRole('button', { name: 'Onayla' });
    await acikBekle(onayla);
    fireEvent.click(onayla);
    await waitFor(() => expect(cagrilar.filter((c) => c.yol.endsWith('/talep-onayi'))).toHaveLength(1));
    expect(await screen.findByRole('table', { name: 'Talepler' })).toBeTruthy();
    expect(yer()).toBe('/satin-alma/talepler');
  });

  it('T12: onay yetkisi olmayan talebin sayfasında karar bandı yok, Onayla ve Reddet yok', async () => {
    liste = [onayda()];
    sunucuKur();
    ac(SATIN_ALMA, false);
    expect(await screen.findByRole('list', { name: 'ST-2026-001 adımları' })).toBeTruthy();
    expect(screen.getByText('Onaylanınca satın almaya düşer. O zamana kadar teklif istenmez ve talep değişmez.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Talep onayı' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reddet' })).toBeNull();
  });

  it('T12: süreç gelmeden Onayla ve Reddet kapalı, neden yazılı; gelince açılır', async () => {
    liste = [onayda()];
    let birak = () => {};
    surecBekle = new Promise<void>((r) => { birak = r; });
    sunucuKur();
    ac(ONAYCI, false);
    const b = await bant();
    expect((within(b).getByRole('button', { name: 'Onayla' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(b).getByRole('button', { name: 'Reddet' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(b).getByRole('status').textContent).toBe('Talep yükleniyor; yüklenince karar verilir.');
    birak();
    await acikBekle(within(b).getByRole('button', { name: 'Onayla' }));
    expect((within(b).getByRole('button', { name: 'Reddet' }) as HTMLButtonElement).disabled).toBe(false);
    expect(within(b).queryByRole('status')).toBeNull();
  });
});

describe('5459 müşteriden beklenen malzeme', () => {
  const TABLO = { name: 'Müşteriden beklenen malzemeler' };
  it('"Ön talep" süzgecinde ayrı tabloda, kimden ve hangi iş için beklendiğiyle durur; başka durumda görünmez', async () => {
    beklenen = { musteridenBeklenenler: [
      { malzeme: { no: 8, kod: 'ORN-HM-8', ad: 'ORN çubuk' }, musteriAdi: 'ORN Müşteri', miktar: 12, birim: 'adet', gerekenTarih: '2026-11-10', isler: ['UE-000031'] },
      { malzeme: { no: 9, kod: 'ORN-HM-9', ad: 'ORN lama' }, musteriAdi: null, miktar: 3, birim: 'kg', gerekenTarih: null, isler: ['UE-000032', 'UE-000033'] }] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    durumSec(/^Ön talep/);
    const tablo = await screen.findByRole('table', TABLO);
    expect(screen.getByText('Müşteriden beklenen (2)')).toBeTruthy();
    const [, a, b] = within(tablo).getAllByRole('row');
    for (const m of ['ORN-HM-8', 'ORN Müşteri', '12 adet', '10.11.2026', 'UE-000031']) expect(a!.textContent).toContain(m);
    expect(b!.textContent).toContain('UE-000032, UE-000033');
    durumSec(/^Hepsi/);
    await waitFor(() => expect(screen.queryByRole('table', TABLO)).toBeNull());
  });
  it('kendi süzgeci vardır, sayısı "Ön talep"e eklenmez; arama tabloyu süzer, başka süzgeçte arayan oraya gönderilir', async () => {
    beklenen = { musteridenBeklenenler: [
      { malzeme: { no: 8, kod: 'ORN-HM-8', ad: 'ORN çubuk' }, musteriAdi: 'ORN Müşteri', miktar: 12, birim: 'adet', gerekenTarih: null, isler: ['UE-000031'] },
      { malzeme: { no: 9, kod: 'ORN-HM-9', ad: 'ORN lama' }, musteriAdi: 'ORN Öteki', miktar: 3, birim: 'kg', gerekenTarih: null, isler: [] }] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const cip = await screen.findByRole('button', { name: /^Müşteriden beklenen/ });
    expect(cip.textContent).toContain('2');
    const ara = () => screen.getByPlaceholderText(/^Talep, proje, kalem/);
    fireEvent.change(ara(), { target: { value: 'orn-hm-9' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Müşteriden beklenende 1 tane var' }));
    const tablo = await screen.findByRole('table', TABLO);
    expect(within(tablo).getAllByRole('row')).toHaveLength(2);
    expect(tablo.textContent).toContain('ORN-HM-9');
    fireEvent.change(ara(), { target: { value: 'bulunmaz' } });
    expect(await screen.findByText('Bu aramaya uyan malzeme yok.')).toBeTruthy();
    fireEvent.change(ara(), { target: { value: '' } });
    await waitFor(() => expect(within(screen.getByRole('table', TABLO)).getAllByRole('row')).toHaveLength(3));
  });
  it('beklenen yoksa tablo çizilmez', async () => {
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    durumSec(/^Ön talep/);
    await screen.findByText('HM-00007 · Deneme rulman');
    expect(screen.queryByText(/Müşteriden beklenen/)).toBeNull();
  });
});
