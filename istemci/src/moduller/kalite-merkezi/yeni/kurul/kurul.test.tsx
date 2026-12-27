import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { KmHataliKurulu, KmKurulSatiri } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import type { KmHataliIncelemeCevabi, KmHataliSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/Bildirim.tsx';
import { OnaydanKurul } from './OnaydanKurul.tsx';
import { kmAc, MUHENDIS, type TestKullanicisi } from '../test-ortak.tsx';

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-03-04T07:00:00.000Z'), toFake: ['Date'] }); Element.prototype.scrollIntoView = () => {}; });
afterEach(() => { vi.useRealTimers(); cleanup(); vi.unstubAllGlobals(); });

// Kayıtlar ve adlar sentetiktir.
const Z = '2026-03-04T06:00:00.000Z';
const s = (birim: KmKurulSatiri['birim'], hal: KmKurulSatiri['hal'], onay = false, aciklama: string | null = null): KmKurulSatiri => ({
  birim, onay, hal, imza: hal === 'uygun' || hal === 'uygun-degil' ? { kisi: `Deneme ${birim}`, zaman: Z, aciklama, yerine: false } : null,
});
const kurul = (ek: Partial<KmHataliKurulu> = {}): KmHataliKurulu => ({
  id: 4, hataliId: 1, hal: 'bekliyor', kip: 'durdur', emirNo: 'ORN-UE-0001', opNo: 20, opAd: 'Tornalama', parcaNo: 'ORN-P-01', parcaAd: 'Deneme mil', adet: 5, neden: 'Çapak', lot: 'ORN-L-1-H',
  inceleme: null, dosyalar: [], karar: 'hurda', ciddiyet: 'Majör', gerekce: null, yazan: 'Deneme Kaliteci', zaman: Z,
  satirlar: [s('kalite', 'uygun'), s('uretim', 'bekliyor'), s('kalite-yonetim', 'sirada', true)], hakkim: { birim: 'uretim', yerine: false }, geriCekebilir: false,
  kapanis: null, redKabulu: null, redBekliyor: false, redKabulEdebilir: false, ...ek,
});
const HATALI: KmHataliSatiri = {
  id: 1, uretimEmri: { id: 101, emirNo: 'ORN-UE-0001', parcaNo: 'ORN-P-01', parcaAd: 'Deneme mil' }, isEmri: { id: 201, opNo: 20, ad: 'Tornalama' }, hedefEmir: { id: 101, emirNo: 'ORN-UE-0001' },
  kaliteIsEmriId: 80, reworkIsEmriId: 81, hurdaNedeni: { id: 3, kod: 'TK', ad: 'Çapak' }, adet: 5, aciklama: null, kisi: { id: 9, ad: 'Deneme Operatör' }, makine: null, zaman: '2026-03-03T08:00:00.000Z',
  karar: null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false, inceleniyor: false, lot: { karantina: 'ORN-L-1-H', dogan: null, kaynak: null },
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Durum { hatalilar?: KmHataliSatiri[]; kipler?: Partial<KmHataliIncelemeCevabi['kurulKipleri']>; kurulHatasi?: boolean; kayitHatasi?: boolean; kurullar?: KmHataliKurulu[]; cevap?: (yol: string, v: Durum) => Response }
function ac(v: Durum, gorunum = '', k: TestKullanicisi = MUHENDIS) {
  const sunucu = kmAc(gorunum, k, {}, {
    uc: (yontem, yol, govde) => {
      if (yontem !== 'GET' && /\/(kurullar|hatali)\//.test(yol)) { sunucu.yazmalar.push({ yol, govde }); return v.cevap?.(yol, v) ?? json(500, {}); }
      if (yol === '/kalite-merkezi/kurullar') return json(200, { kurullar: (v.kurullar ?? []).filter((x) => x.hal === 'bekliyor' || x.redBekliyor) });
      if (yol === '/kalite-merkezi/kurullar?hataliId=1') return v.kurulHatasi ? json(500, {}) : json(200, { kurullar: v.kurullar ?? [] });
      if (yol === '/kalite-merkezi/hatali/bekleyenler') return json(200, { kayitlar: (v.hatalilar ?? []).filter((x) => x.karar === null) });
      if (yol === '/kalite-merkezi/hatali/1' && v.kayitHatasi) return json(500, {});
      if (yol === '/kalite-merkezi/hatali/1') {
        const { inceleniyor: _i, ...kayit } = v.hatalilar![0]!;
        const bos = { kayit: 0, adet: 0, sonZaman: null };
        return json(200, { kayit, saglam: null, hazirOlculer: [], benzer: { parcaOperasyon: bos, makineNeden: null }, incelemeler: [], ncrNo: null, kurulKipleri: { rework: 'uyar', kabul: 'uyar', sartli_kabul: 'uyar', hurda: 'uyar', red: 'uyar', ...v.kipler } } satisfies KmHataliIncelemeCevabi);
      }
      return null;
    },
  });
  return sunucu;
}
const bas = (p: HTMLElement, ad: string | RegExp) => { fireEvent.click(within(p).getByRole('button', { name: ad })); };
const kapali = (p: HTMLElement, ad: string) => within(p).getByRole<HTMLButtonElement>('button', { name: ad }).disabled;
const gerekceYaz = (p: HTMLElement, value: string) => { fireEvent.change(within(p).getByLabelText(/^Gerekçe/), { target: { value } }); };
async function isAc(dugme: string, pencere = 'Kurul imzası · ORN-UE-0001 · Op 20') {
  const t = await screen.findByRole('table', { name: 'Kalite işleri' });
  fireEvent.click(await within(t).findByRole('button', { name: dugme }));
  return screen.findByRole('dialog', { name: pencere });
}

describe('4877: kurul imzası Kalite işlerinden verilir', () => {
  it('imza bekleyen kurul listede birimiyle durur; "Uygun" tek dokunuşla gider ve sonuç yazar', async () => {
    const sn = ac({ kurullar: [kurul()], cevap: (_y, v) => { v.kurullar = [kurul({ hakkim: null })]; return json(200, { hal: 'bekliyor', uyari: null, telafiEmriId: null }); } });
    const p = await isAc('İmzala');
    expect(within(p).getByRole('region', { name: 'Kurul' }).textContent).toContain('1/3 imza');
    expect(within(p).getByText('Üretim olarak imzalarsınız; imza geri alınamaz.')).toBeTruthy();
    bas(p, 'Uygun');
    expect(await screen.findByText(/ORN-UE-0001: Üretim imzası kaydedildi/)).toBeTruthy();
    expect(sn.yazmalar).toEqual([{ yol: '/kalite-merkezi/kurullar/4/imza', govde: { birim: 'uretim', karar: 'onay', aciklama: null } }]);
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'İmzala' })).toBeNull(); });
  });

  it('"Uygun değil" gerekçesiz gitmez; kararın uygulanmayacağını söyler', async () => {
    const sn = ac({ kurullar: [kurul()], cevap: () => json(200, { hal: 'reddedildi', uyari: null, telafiEmriId: null }) });
    const p = await isAc('İmzala');
    bas(p, 'Uygun değil');
    expect(kapali(p, 'Uygun değil, geri gönder')).toBe(true);
    gerekceYaz(p, 'Yeniden işlenebilir');
    expect(within(p).getByText('Karar uygulanmaz, kaliteye geri döner.')).toBeTruthy();
    bas(p, 'Uygun değil, geri gönder');
    expect(await screen.findByText(/karar kaliteye geri döndü/)).toBeTruthy();
    expect(sn.yazmalar[0]!.govde).toEqual({ birim: 'uretim', karar: 'ret', aciklama: 'Yeniden işlenebilir' });
  });

  it('yetkili kişisi olmayan birimin yerine imza gerekçesiz verilmez', async () => {
    ac({ kurullar: [kurul({ satirlar: [s('kalite', 'uygun'), s('uretim', 'yetkilisiz'), s('kalite-yonetim', 'sirada', true)], hakkim: { birim: 'uretim', yerine: true } })] });
    const p = await isAc('İmzala');
    expect(within(p).getByText('Üretim yerine imzalıyorsunuz; gerekçe yazın.')).toBeTruthy();
    expect(kapali(p, 'Uygun')).toBe(true);
    gerekceYaz(p, 'Birimde kimse yok');
    expect(kapali(p, 'Uygun')).toBe(false);
  });

  it('son imzada kararın hemen uygulanacağı yazar; uygulama uyarısı sonuçta görünür', async () => {
    const son = kurul({ satirlar: [s('kalite', 'uygun'), s('uretim', 'uygun'), s('kalite-yonetim', 'bekliyor', true)], hakkim: { birim: 'kalite-yonetim', yerine: false } });
    ac({ kurullar: [son], cevap: () => json(200, { hal: 'onaylandi', uyari: 'Stokta karşılığı yok.', telafiEmriId: null }) });
    const p = await isAc('İmzala');
    expect(within(p).getByText('Son imza: karar hemen uygulanır ve geri alınamaz.')).toBeTruthy();
    bas(p, 'Uygun');
    expect(await screen.findByText(/imzalar tamam, Hurda: 5 adet\. Stokta karşılığı yok\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Telafi emri aç' })).toBeNull();
  });

  it('son imza eksik adet bıraktıysa ve imzalayan emir açabiliyorsa telafi önerilir', async () => {
    const son = kurul({ satirlar: [s('kalite', 'uygun'), s('uretim', 'uygun'), s('kalite-yonetim', 'bekliyor', true)], hakkim: { birim: 'kalite-yonetim', yerine: false } });
    ac({ kurullar: [son], cevap: () => json(200, { hal: 'onaylandi', uyari: null, telafiEmriId: 101 }) });
    bas(await isAc('İmzala'), 'Uygun');
    expect(await screen.findByRole('button', { name: 'Telafi emri aç' })).toBeTruthy();
  });

  it('imza bu arada geçersiz kaldıysa neden panelde yazar', async () => {
    ac({ kurullar: [kurul()], cevap: () => json(409, { kod: 'CAKISMA', mesaj: 'Üretim imzaladı; birim bir kez imzalar.' }) });
    const p = await isAc('İmzala');
    bas(p, 'Uygun');
    expect((await within(p).findByRole('alert')).textContent).toBe('Üretim imzaladı; birim bir kez imzalar.');
  });

  it('kanıtlar kurulun kendi ucundan açılır; karardan sonra eklenen ayrı yazar', async () => {
    ac({ kurullar: [kurul({ dosyalar: [{ kimlik: 'a/1', ad: 'ORN çapak.jpg', resim: true, sonradan: false }, { kimlik: 'b2', ad: 'ORN rapor.pdf', resim: false, sonradan: true }] })] });
    const p = await isAc('İmzala');
    expect(within(p).getByRole('link', { name: /ORN çapak/ }).getAttribute('href')).toBe('/api/kalite-merkezi/kurullar/4/dosyalar/a%2F1');
    expect(within(p).getByText('Karardan sonra eklendi')).toBeTruthy();
  });

  it('Geç: ret kararı durdurmaz; onaylayan birim uygun bulunmayan kararı gerekçeyle kabul eder', async () => {
    const red = kurul({
      kip: 'gec', hal: 'reddedildi', satirlar: [s('kalite', 'uygun'), s('uretim', 'uygun-degil', false, 'Ölçü tekrar edilsin'), s('kalite-yonetim', 'imzalanmadi', true)], hakkim: null,
      kapanis: { kisi: 'Deneme Üretim', zaman: Z, gerekce: 'Ölçü tekrar edilsin' }, redBekliyor: true, redKabulEdebilir: true,
    });
    const sn = ac({ kurullar: [red], cevap: () => json(200, { tamam: true }) });
    const p = await isAc('Değerlendir', 'Uygun bulunmayan karar · ORN-UE-0001 · Op 20');
    expect(within(p).getByText(/uygunsuzluk kaydı kapanmaz/)).toBeTruthy();
    expect(kapali(p, 'Gerekçeyle kabul et')).toBe(true);
    gerekceYaz(p, 'Parça zaten kesildi');
    bas(p, 'Gerekçeyle kabul et');
    await waitFor(() => { expect(sn.yazmalar).toEqual([{ yol: '/kalite-merkezi/kurullar/4/ret-kabul', govde: { gerekce: 'Parça zaten kesildi' } }]); });
  });

  it('Geç: imzalayan kararın uygulandığını görür, "geri gönder" denmez', async () => {
    ac({ kurullar: [kurul({ kip: 'gec' })] });
    const p = await isAc('İmzala');
    expect(within(p).getByText('Uygulandı')).toBeTruthy();
    bas(p, 'Uygun değil');
    gerekceYaz(p, 'Deneme');
    expect(within(p).getByText('Karar uygulandı, geri alınmaz; ret kayda geçer.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: /geri gönder/ })).toBeNull();
  });
});

describe('4877: majör ve kritik karar kurula gider', () => {
  const kararYaz = async () => {
    const t = await screen.findByRole('table', { name: 'Kalite işleri' });
    fireEvent.click(await within(t).findByRole('button', { name: 'Karar ver' }));
    const p = await screen.findByRole('dialog', { name: 'Hatalı parça · ORN-UE-0001 · Op 20' });
    bas(p, /^Hurda/);
    bas(p, 'Kritik');
    return p;
  };
  const cevap = (ncrNo: string | null) => (_y: string, v: Durum) => {
    const k = { ...v.hatalilar![0]!, ...(ncrNo === null ? { kurul: { karar: 'hurda' as const, ciddiyet: 'Kritik' } } : { karar: 'hurda' as const }) };
    v.hatalilar = [k];
    return json(200, { kayit: k, uyari: null, ncrNo, kurul: { id: 4, bekleyenler: ['Üretim', 'Satın alma'] } });
  };

  it('kimlerin imzalayacağı yazar; numara ve telafi önerilmez, kayıt karar bekleyenlerden düşer', async () => {
    ac({ hatalilar: [HATALI], cevap: cevap(null) }, '', { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'uretim-emirleri.emir-ac'] } });
    const p = await kararYaz();
    expect(within(p).getByText(/Kurul imzası toplanacak: Kalite kontrol, Üretim, Satın alma, CAD\/CAM, Müdür; son imza Genel müdür/)).toBeTruthy();
    expect(within(p).getByText(/Karar, kurul imzaları tamamlanınca uygulanır/)).toBeTruthy();
    bas(p, 'Kurula gönder, Hurda: 5 adet');
    expect(await screen.findByText(/ORN-UE-0001: 5 adet hurda kararı kurula gönderildi; imza bekleyen: Üretim, Satın alma/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Telafi emri aç' })).toBeNull();
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Karar ver' })).toBeNull(); });
  });

  it('ayar Geç ise kararın hemen uygulanacağını söyler; numara ve bekleyen imzalar yazar', async () => {
    ac({ hatalilar: [HATALI], kipler: { hurda: 'gec' }, cevap: cevap('NCR-2026-0001') });
    const p = await kararYaz();
    expect(await within(p).findByText(/Karar hemen uygulanır ve geri alınamaz; kurul imzaları sonra toplanır/)).toBeTruthy();
    bas(p, 'Hurda: 5 adet');
    expect(await screen.findByText(/5 adet hurdaya ayrıldı, NCR-2026-0001 açıldı; imza bekleyen: Üretim, Satın alma/)).toBeTruthy();
  });

  it.each([
    ['durdur', /İmzalar bitmeden bu parçaların katılacağı adım başlamaz\./, /Karar, kurul imzaları tamamlanınca uygulanır/],
    ['uyar', /Emir ve makine beklemez, yalnız bu parçalar ayrılmış kalır\./, /Karar, kurul imzaları tamamlanınca uygulanır/],
    ['gec', /Emir ve makine beklemez\.$/, /Karar hemen uygulanır ve geri alınamaz/],
  ] as const)('ayar %s: imzalar sürerken ne olacağı kendi metniyle yazar', async (kip, bekleme, zaman) => {
    ac({ hatalilar: [HATALI], kipler: { hurda: kip } });
    const p = await kararYaz();
    expect(await within(p).findByText(bekleme)).toBeTruthy();
    expect(within(p).getByText(zaman)).toBeTruthy();
    expect(within(p).queryByText(/Emir ve makine beklemez/) === null).toBe(kip === 'durdur');
  });

  it('ayar okunamazsa kararın ne zaman uygulanacağı söylenmez', async () => {
    ac({ hatalilar: [HATALI], kayitHatasi: true });
    const p = await kararYaz();
    expect(within(p).getByText(/^Kurul imzası toplanacak:.*; son imza Genel müdür\.$/)).toBeTruthy();
    expect(within(p).queryByText(/uygulanır/)).toBeNull();
    expect(within(p).getByRole('button', { name: /^Hurda: 5 adet$/ })).toBeTruthy();
  });

  it('kısmi karardan ayrılmış kayıtta adet bölünmez', async () => {
    ac({ hatalilar: [{ ...HATALI, bolunenKayitId: 7 }] });
    expect(within(await kararYaz()).queryByLabelText('Karar verilecek adet')).toBeNull();
  });
});

describe('4877: hatalı parça kaydında kurul', () => {
  const KURULDA: KmHataliSatiri = { ...HATALI, kurul: { karar: 'hurda', ciddiyet: 'Majör' } };
  const formuAc = async (dugme: string) => {
    fireEvent.click(await screen.findByRole('button', { name: dugme }));
    await screen.findByRole('heading', { name: 'Hatalı Parça İnceleme Formu' });
  };

  it('kurul imzasındaki kayıt karar bekleyenden ayrı sayılır; form karar sormaz, kaliteci gerekçeyle geri çeker', async () => {
    const sn = ac({ hatalilar: [KURULDA], kurullar: [kurul({ hakkim: null, geriCekebilir: true })], cevap: () => json(200, { tamam: true }) }, 'hatali-parcalar');
    expect(await screen.findByText('0 kayıt karar bekliyor, 1 kayıt kurul imzasında')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Kurul imzasında 1/ }));
    await formuAc('Aç');
    expect(screen.queryByRole('button', { name: 'Kararı yaz' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Kararı geri çek' }));
    const p = await screen.findByRole('dialog', { name: 'Karar geri çekilsin mi?' });
    expect(kapali(p, 'Geri çek')).toBe(true);
    gerekceYaz(p, 'Yanlış ciddiyet');
    bas(p, 'Geri çek');
    await waitFor(() => { expect(sn.yazmalar).toEqual([{ yol: '/kalite-merkezi/kurullar/4/geri-cek', govde: { gerekce: 'Yanlış ciddiyet' } }]); });
  });

  it('kurul okunamazsa kayıtta neden ve Yenile görünür; karar kaydın kendisinden yazar', async () => {
    const v: Durum = { hatalilar: [KURULDA], kurulHatasi: true };
    ac(v, 'hatali-parcalar');
    fireEvent.click(await screen.findByRole('button', { name: /Kurul imzasında 1/ }));
    await formuAc('Aç');
    expect(await screen.findByText('Kurul bilgisi alınamadı.')).toBeTruthy();
    expect(screen.getByText('Hurda: 5 adet, Majör')).toBeTruthy();
    v.kurulHatasi = false;
    v.kurullar = [kurul()];
    fireEvent.click(screen.getByRole('button', { name: /Yenile|Yeniden dene/ }));
    expect(await screen.findByRole('button', { name: 'İmzala' })).toBeTruthy();
  });

  it('son imzayla uygulanan hurdada kayıt telafi yolunu gösterir; emir açamayana ve karar yazılırken uygulanana göstermez', async () => {
    const acan = { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'uretim-emirleri.emir-ac' as const] } };
    const kararli: KmHataliSatiri = { ...HATALI, karar: 'hurda', kararKisi: { id: 9, ad: 'Deneme Kaliteci' }, kararZamani: Z };
    for (const [k, kip, gorunur] of [[acan, 'uyar', true], [MUHENDIS, 'uyar', false], [acan, 'gec', false]] as const) {
      ac({ hatalilar: [kararli], kurullar: [kurul({ hal: 'onaylandi', kip, hakkim: null })] }, 'hatali-parcalar?ac=1', k);
      expect(await screen.findByText('Onaylandı')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Telafi emri aç' }) !== null).toBe(gorunur);
      cleanup();
    }
  });

  it('form majör ve kritikte ayarın sonucunu ciddiyetin altında yazar', async () => {
    ac({ hatalilar: [HATALI], kipler: { hurda: 'durdur' } }, 'hatali-parcalar');
    await formuAc('İncele');
    fireEvent.click(screen.getByRole('button', { name: /^Hurda/ }));
    fireEvent.change(screen.getByLabelText(/^Ciddiyet/), { target: { value: 'Majör' } });
    expect(screen.getByText(/son imza Müdür\. İmzalar bitmeden bu parçaların katılacağı adım başlamaz\./)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Ciddiyet/), { target: { value: 'Minör' } });
    expect(screen.getByText('Tek imza yeter: karar hemen uygulanır.')).toBeTruthy();
  });

  it('kapanan kurulun imzaları kayıtta kalır; kayıt yeniden karar bekler', async () => {
    ac({ hatalilar: [HATALI], kurullar: [kurul({ hal: 'geri_cekildi', hakkim: null, kapanis: { kisi: 'Deneme Kaliteci', zaman: Z, gerekce: 'Yanlış ciddiyet' } })] }, 'hatali-parcalar');
    await formuAc('İncele');
    expect(await screen.findByText(/geri çekti: Yanlış ciddiyet/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kararı yaz' })).toBeTruthy();
  });
});

describe('4877: kurul Onaylar sayfasından açılır', () => {
  const onaydan = (cevap: Response) => {
    vi.stubGlobal('fetch', vi.fn(async () => cevap));
    const kapat = vi.fn();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><BildirimSaglayici><OnaydanKurul id={4} kapat={kapat} /></BildirimSaglayici></MemoryRouter></QueryClientProvider>);
    return kapat;
  };
  it('Kalite Merkezi sayfası olmayan imzacı kurulu görür', async () => {
    onaydan(json(200, kurul({ hakkim: { birim: 'satin-alma', yerine: false } })));
    expect(await screen.findByRole('button', { name: 'Uygun' })).toBeTruthy();
  });
  it('imza artık beklenmiyorsa boş pencere değil nedeni görünür', async () => {
    const kapat = onaydan(json(404, { kod: 'BULUNAMADI', mesaj: 'Kurul bulunamadı.' }));
    expect(await screen.findByText('Bu kurulda sizden beklenen imza kalmadı.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    expect(kapat).toHaveBeenCalled();
  });
});

describe('4877: imza düğmesi yalnız görülen kurula ve görülen yazıya basar', () => {
  it('"Uygun değil" yazılıp vazgeçildikten sonra verilen "Uygun" imzasına ret gerekçesi eklenmez', async () => {
    const sn = ac({ kurullar: [kurul()], cevap: () => json(200, { hal: 'bekliyor', uyari: null, telafiEmriId: null }) });
    const p = await isAc('İmzala');
    bas(p, 'Uygun değil');
    gerekceYaz(p, 'ORN: ölçü tutmuyor, yeniden işlensin');
    bas(p, 'Vazgeç');
    expect(within(p).queryByLabelText(/^Gerekçe/)).toBeNull();
    bas(p, 'Uygun');
    await waitFor(() => { expect(sn.yazmalar).toHaveLength(1); });
    expect(sn.yazmalar[0]!.govde).toEqual({ birim: 'uretim', karar: 'onay', aciklama: null });
  });

  it('sıradaki kurul açılınca "Uygun" düğmesi kısa süre kilitlidir; ikinci dokunuş onu imzalamaz', async () => {
    const ikinci = kurul({ id: 5, hataliId: 2, emirNo: 'ORN-UE-0002' });
    const sn = ac({ kurullar: [kurul(), ikinci], cevap: (_y, v) => { v.kurullar = [ikinci]; return json(200, { hal: 'bekliyor', uyari: null, telafiEmriId: null }); } });
    const t = await screen.findByRole('table', { name: 'Kalite işleri' });
    await waitFor(() => { expect(within(t).getAllByRole('button', { name: 'İmzala' })).toHaveLength(2); });
    fireEvent.click(within(t).getAllByRole('button', { name: 'İmzala' })[0]!);
    const p = await screen.findByRole('dialog', { name: 'Kurul imzası · ORN-UE-0001 · Op 20' });
    bas(p, 'Uygun');
    bas(p, 'Uygun');
    const p2 = await screen.findByRole('dialog', { name: 'Kurul imzası · ORN-UE-0002 · Op 20' });
    expect(kapali(p2, 'Uygun')).toBe(true);
    bas(p2, 'Uygun');
    expect(sn.yazmalar.map((y) => y.yol)).toEqual(['/kalite-merkezi/kurullar/4/imza']);
    await waitFor(() => { expect(kapali(p2, 'Uygun')).toBe(false); }, { timeout: 3000 });
  });

  it('Geç: son imzada "hemen uygulanır" denmez, karar uygulanmıştır', async () => {
    ac({ kurullar: [kurul({ kip: 'gec', satirlar: [s('kalite', 'uygun'), s('uretim', 'uygun'), s('kalite-yonetim', 'bekliyor', true)], hakkim: { birim: 'kalite-yonetim', yerine: false } })] });
    const p = await isAc('İmzala');
    expect(within(p).queryByText(/Son imza: karar hemen uygulanır/)).toBeNull();
    expect(within(p).getByText('Müdür olarak imzalarsınız; imza geri alınamaz.')).toBeTruthy();
  });

  it('imzacı kaydın kendi formundan da imzalar', async () => {
    const sn = ac({ hatalilar: [{ ...HATALI, kurul: { karar: 'hurda', ciddiyet: 'Majör' } }], kurullar: [kurul()], cevap: () => json(200, { hal: 'bekliyor', uyari: null, telafiEmriId: null }) }, 'hatali-parcalar');
    fireEvent.click(await screen.findByRole('button', { name: /Kurul imzasında 1/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aç' }));
    fireEvent.click(await screen.findByRole('button', { name: 'İmzala' }));
    const p = await screen.findByRole('dialog', { name: 'Kurul imzası · ORN-UE-0001 · Op 20' });
    bas(p, 'Uygun');
    await waitFor(() => { expect(sn.yazmalar).toEqual([{ yol: '/kalite-merkezi/kurullar/4/imza', govde: { birim: 'uretim', karar: 'onay', aciklama: null } }]); });
  });
});

describe('4877: telafi yolu', () => {
  it('Onaylar\'dan verilen son imza da telafi yolunu gösterir; imza sürerken göstermez', async () => {
    for (const [cevap, gorunur] of [[{ hal: 'onaylandi', uyari: null, telafiEmriId: 101 }, true], [{ hal: 'bekliyor', uyari: null, telafiEmriId: null }, false]] as const) {
      vi.stubGlobal('fetch', vi.fn(async (_yol: unknown, ayar?: RequestInit) => json(200, (ayar?.method ?? 'GET') === 'GET' ? kurul() : cevap)));
      const kapat = vi.fn();
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><BildirimSaglayici><OnaydanKurul id={4} kapat={kapat} /></BildirimSaglayici></MemoryRouter></QueryClientProvider>);
      const uygun = await screen.findByRole<HTMLButtonElement>('button', { name: 'Uygun' });
      await waitFor(() => { expect(uygun.disabled).toBe(false); }, { timeout: 3000 });
      fireEvent.click(uygun);
      await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
      expect(await screen.findByText(/^ORN-UE-0001: /)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Telafi emri aç' }) !== null).toBe(gorunur);
      cleanup();
    }
  });

  it('imzası süren, reddedilen ya da geri çekilen hurdada kayıt telafi önermez', async () => {
    const acan = { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'uretim-emirleri.emir-ac' as const] } };
    const kapanis = { kisi: 'Deneme Üretim', zaman: Z, gerekce: 'ORN neden' };
    for (const [hal, metin] of [['bekliyor', /1\/3 imza/], ['reddedildi', 'Uygun bulunmadı'], ['geri_cekildi', 'Geri çekildi']] as const) {
      ac({ hatalilar: [{ ...HATALI, ...(hal === 'bekliyor' ? { kurul: { karar: 'hurda' as const, ciddiyet: 'Majör' as const } } : {}) }], kurullar: [kurul({ hal, hakkim: null, kapanis: hal === 'bekliyor' ? null : kapanis })] }, 'hatali-parcalar?ac=1', acan);
      await screen.findByRole('heading', { name: 'Hatalı Parça İnceleme Formu' });
      await screen.findAllByText(metin);
      expect(screen.queryByRole('button', { name: 'Telafi emri aç' })).toBeNull();
      cleanup();
    }
  });
});
