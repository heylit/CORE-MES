import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { emirsizSoruyuDene } from '../../ortak/yururluk/test-ortak.ts';
import type { PfmeaCevabi, ProsesPanoCevabi, ProsesPanoSatiri, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { PfmeaSayfasi } from './PfmeaSayfasi.tsx';
import { pfmeaListeSay, pfmeaListeSuz } from './pano.ts';
import { acikFormSinavi, baskaYerSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';

const islemler = vi.hoisted(() => ({ liste: ['proses.oku'] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

// Biçim sunucunun cevabından (pfmea.test.ts PF-7); örnek veri uydurmadır.
const op = (opNo: number, ad: string) => ({
  operasyonId: opNo / 10, opNo, ad, fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 0,
});
const parca = {
  malzeme: { no: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı' }, parcaRevizyonu: 'C', rota: { revizyon: 'B', acikTaslak: false }, halkalar: [],
  operasyonlar: [op(10, 'Torna'), op(20, 'Freze')], revizyonlar: [], seciliRevizyon: null, ncProgramlari: [],
} as unknown as ProsesParcaCevabi;

const zincir = {
  sira: 1, zincirNo: 1, operasyonId: 1, opNo: 10, islev: null, hataTuru: 'Çap büyük', etki: null, siddet: 9, neden: 'Uç aşınmış', olasilik: 5, onleme: null, tespit: null, tespitPuani: 5,
  balonNo: null, nedenIsOgesiSira: 1, aksiyonlar: [] as never[], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, gerekce: null, oncelik: 'yuksek', sonraOncelik: null,
} as const;
const dolu: PfmeaCevabi = {
  pfmea: {
    surum: 4, guncelleme: '2026-11-28T08:00:00.000Z', guncelleyen: 'ORN Proses', satirlar: [zincir], yayinlar: [], bosOperasyonlar: [], rotadanKalkanlar: [],
    kapsam: 'ORN kapsam', baslangic: '2026-12-01', hedefTarih: '2026-12-20', ekip: [{ ad: 'ORN Proses', gorev: 'Lider' }],
    isOgeleri: [{ sira: 1, operasyonId: 1, opNo: 10, tur: 'makine', ad: 'ORN-T01' }, { sira: 2, operasyonId: 1, opNo: 10, tur: 'insan', ad: 'Operatör' }, { sira: 3, operasyonId: 2, opNo: 20, tur: 'makine', ad: 'ORN-F02' }],
    islevler: [{ sira: 1, operasyonId: 1, opNo: 10, isOgesiSira: null, metin: 'Çapı işle', balonNo: 1 }, { sira: 2, operasyonId: 1, opNo: 10, isOgesiSira: 1, metin: 'Devri sağla', balonNo: null }],
  },
  apKurallari: [{ siddet: [9, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'yuksek' }, { siddet: [1, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'dusuk' }],
  apVarsayilan: true,
  balonlar: [{ no: 1, nominal: 'Ø42 H7', sinif: null, kritik: false }],
};

// Pano biçimi (pfmea.test.ts PN-2); 4075 PFMEA girişi bu listeyi kullanır.
const panoSatiri = (no: number, kod: string, ek: Partial<ProsesPanoSatiri> = {}): ProsesPanoSatiri => ({
  malzeme: { no, kod, ad: `ORN parça ${String(no)}` }, rotaRevizyonu: 'B', acikEmir: 0, pfmea: null, nc: null, ...ek,
});
const ozet = (ek: Partial<NonNullable<ProsesPanoSatiri['pfmea']>> = {}) => ({ zincir: 3, yuksek: 1, orta: 1, dusuk: 1, yuksekAcik: 0, oncelikYok: 0, acikAksiyon: 0, gecikenAksiyon: 0, ...ek });
const pano: ProsesPanoCevabi = {
  apVarsayilan: false,
  satirlar: [
    panoSatiri(3, 'ORN-P-0877', { acikEmir: 1 }),
    panoSatiri(5, 'ORN-P-2210', { pfmea: ozet({ acikAksiyon: 2 }) }),
    panoSatiri(7, 'ORN-PRC-1042', { pfmea: ozet({ yuksekAcik: 1, acikAksiyon: 1 }) }),
  ],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(cevap: PfmeaCevabi, parcaCevabi: ProsesParcaCevabi = parca) {
  const yollar: string[] = [];
  const govdeler: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (istek?.method === 'POST') { govdeler.push(JSON.parse(String(istek.body))); return json(200, yol.endsWith('/yayinla') ? { revizyon: 1 } : { surum: 5 }); }
    if (yol === '/proses/pano') return json(200, pano);
    if (yol.startsWith('/proses/parca?')) return json(200, parcaCevabi);
    if (yol.startsWith('/proses/pfmea?')) return json(200, cevap);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return Object.assign(yollar, { govdeler });
}

const cizdir = (adres = '/proses/pfmea?malzemeNo=7') => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={istemci}><BildirimSaglayici><PfmeaSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
};

beforeEach(() => { islemler.liste = ['proses.oku', 'proses.pfmea-yaz']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('PFMEA sayfası (3923-2)', () => {
  it('4075: liste PFMEA\'lı ve açık yüksek öncelikli parçayı önce dizer; süzgeç sayıları', () => {
    expect(pfmeaListeSuz(pano.satirlar, 'hepsi', '').map((x) => x.malzeme.kod)).toEqual(['ORN-PRC-1042', 'ORN-P-2210', 'ORN-P-0877']);
    expect(pfmeaListeSuz(pano.satirlar, 'yok', '').map((x) => x.malzeme.no)).toEqual([3]);
    expect(pfmeaListeSuz(pano.satirlar, 'aksiyon', 'parça 5').map((x) => x.malzeme.no)).toEqual([5]);
    expect([pfmeaListeSay(pano.satirlar, 'var'), pfmeaListeSay(pano.satirlar, 'yuksek-acik')]).toEqual([2, 1]);
  });

  it('4075: parçasız açılış PFMEA listesini gösterir; satır o parçanın matrisini açar, "PFMEA listesi" geri döner', async () => {
    const yollar = sunucuKur(dolu);
    cizdir('/proses/pfmea');
    const tablo = await screen.findByRole('table', { name: 'PFMEA listesi' });
    expect(within(tablo).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.textContent)).toEqual(['ORN-PRC-1042ORN parça 7', 'ORN-P-2210ORN parça 5', 'ORN-P-0877ORN parça 3']);
    expect(within(tablo).getByText('Başlatılmadı')).toBeTruthy();
    expect(yollar.some((y) => y.startsWith('/proses/pfmea?')), 'liste PFMEA istemez').toBe(false);
    fireEvent.click(within(tablo).getByText('ORN-PRC-1042'));
    expect(await screen.findByRole('table', { name: 'PFMEA matrisi' })).toBeTruthy();
    expect(yollar).toContain('/proses/pfmea?malzemeNo=7');
    fireEvent.click(screen.getByRole('button', { name: 'PFMEA listesi' }));
    expect(await screen.findByRole('table', { name: 'PFMEA listesi' })).toBeTruthy();
  });

  it('başlatılmamış parçada planlama formu PFMEA\'yı sürümsüz başlatır', async () => {
    const yollar = sunucuKur({ ...dolu, pfmea: null });
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'PFMEA başlat' }));
    const p = await screen.findByRole('dialog', { name: 'PFMEA başlat · Planlama' });
    fireEvent.change(within(p).getByLabelText(/Kapsam/), { target: { value: 'ORN kapsam' } });
    fireEvent.change(within(p).getByLabelText('Başlangıç'), { target: { value: '2026-12-10' } });
    fireEvent.change(within(p).getByLabelText('Hedef tarih'), { target: { value: '2026-12-01' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Üye ekle' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    expect(await within(p).findByText('Hedef tarih başlangıçtan önce olamaz.')).toBeTruthy();
    expect(within(p).getByText('Ad yazılmalı.')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('Hedef tarih'), { target: { value: '2026-12-20' } });
    fireEvent.change(within(p).getByLabelText('Ad'), { target: { value: 'ORN Kalite' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/planlama'); });
    expect(yollar.govdeler[0]).toEqual({ surum: null, kapsam: 'ORN kapsam', baslangic: '2026-12-10', hedefTarih: '2026-12-20', ekip: [{ ad: 'ORN Kalite', gorev: null }] });
  });

  it('tek ekran üç bölüm; rota kutusu öğe ve işlev sayısını verir, yapı formu öbür operasyonları olduğu gibi gönderir; zincir nedeni olan öğe silinemez', async () => {
    const yollar = sunucuKur(dolu);
    cizdir();
    expect((await screen.findAllByRole('heading', { level: 3 })).map((h) => h.textContent?.split(' ').slice(0, 4).join(' '))).toEqual(['1 · Planlama', '2 · Rota 2', '3 · Hata zincirleri']);
    const rota = screen.getByRole('list', { name: 'Rota adımları' });
    expect(within(rota).getByText('2 öğe · 2 işlev')).toBeTruthy();
    expect(within(rota).getByText('Zincir yok')).toBeTruthy();
    fireEvent.click(within(rota).getByRole('button', { name: 'OP 10 yapı ve işlev' }));
    const p = await screen.findByRole('dialog', { name: /Yapı ve işlev · OP 10/ });
    expect((within(p).getByRole('button', { name: 'ORN-T01 sil' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(p).getByRole('button', { name: 'Operatör sil' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Öğe ekle' }));
    const oge = within(p).getAllByLabelText('Öğe');
    fireEvent.change(oge[oge.length - 1]!, { target: { value: 'Kesme sıvısı' } });
    const tur = within(p).getAllByLabelText('Tür');
    fireEvent.change(tur[tur.length - 1]!, { target: { value: 'ortam' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/yapi'); });
    const g = yollar.govdeler[0] as { surum: number; isOgeleri: { sira: number; opNo: number; tur: string; ad: string }[]; islevler: unknown[] };
    expect(g.surum).toBe(4);
    expect(g.isOgeleri).toEqual([
      { sira: 3, operasyonId: 2, opNo: 20, tur: 'makine', ad: 'ORN-F02' }, { sira: 1, operasyonId: 1, opNo: 10, tur: 'makine', ad: 'ORN-T01' }, { sira: 4, operasyonId: 1, opNo: 10, tur: 'ortam', ad: 'Kesme sıvısı' },
    ]);
    expect(g.islevler).toEqual([
      { sira: 1, operasyonId: 1, opNo: 10, isOgesiSira: null, metin: 'Çapı işle', balonNo: 1 }, { sira: 2, operasyonId: 1, opNo: 10, isOgesiSira: 1, metin: 'Devri sağla', balonNo: null },
    ]);
  });

  it('hata zinciri formu nedenin iş öğesini yalnız zincirin operasyonundan sunar; düzenleme bağı korur; okuyan rol yapıyı düzenleyemez', async () => {
    const yollar = sunucuKur(dolu);
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'PFMEA matrisi' });
    expect(within(tablo).getByText('ORN-T01')).toBeTruthy();
    fireEvent.click(within(tablo).getByRole('button', { name: 'İş öğesi · Çap büyük · tam formda düzenle' }));
    const p = await screen.findByRole('dialog', { name: 'Hata zinciri · Çap büyük' });
    const neden = within(p).getByLabelText('Nedenin iş öğesi (4M)') as HTMLSelectElement;
    expect(neden.value).toBe('1');
    expect([...neden.options].map((o) => o.textContent)).toEqual(['Seçilmedi', 'Makine · ORN-T01', 'İnsan · Operatör']);
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/kaydet'); });
    expect((yollar.govdeler[0] as { satirlar: { nedenIsOgesiSira: number | null }[] }).satirlar[0]?.nedenIsOgesiSira).toBe(1);
    cleanup();
    islemler.liste = ['proses.oku'];
    sunucuKur(dolu);
    cizdir();
    expect(await screen.findByText('ORN Proses (Lider)')).toBeTruthy();
    expect(screen.getByText('OP 10 · Torna')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /yapı ve işlev/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
  });
});

describe('PFMEA rehberli ekran (4182)', () => {
  it('adım şeridi her adımın eksiğini söyler; kutu bölüme gider, 7 yayın penceresini açar', async () => {
    sunucuKur(dolu);
    const kay = vi.fn();
    Element.prototype.scrollIntoView = kay;
    cizdir();
    const serit = await screen.findByRole('list', { name: 'AIAG-VDA adımları' });
    expect(within(serit).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Adım 1 Planlama: tamam', 'Adım 2 Yapı: tamam', 'Adım 3 İşlev: 1 adımda işlev yok', 'Adım 4 Hata: 1 adımda zincir yok',
      'Adım 5 Risk: tamam', 'Adım 6 Optimizasyon: 1 Yüksek aksiyonsuz', 'Adım 7 Sonuç: Yayın kapısında 1 eksik',
    ]);
    fireEvent.click(within(serit).getByRole('button', { name: /^Adım 4 Hata/ }));
    expect(kay).toHaveBeenCalledTimes(1);
    expect((kay.mock.contexts[0] as HTMLElement).id).toBe('pf-b3');
    fireEvent.click(within(serit).getByRole('button', { name: /^Adım 7 Sonuç/ }));
    expect(await screen.findByRole('dialog', { name: 'Yayın ve revizyonlar' })).toBeTruthy();
  });

  it('puan seçilince ölçütü altında görünür; puan boşalınca kalkar', async () => {
    sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Zincir ekle' }));
    const p = await screen.findByRole('dialog', { name: 'Hata zinciri ekle' });
    expect(within(p).queryByText(/Parça işlevini yitirir/)).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Şiddet (1-10): 8' }));
    expect(within(p).getByText('8 · Parça işlevini yitirir, müşteri hattı durur')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Olasılık (1-10): 3' }));
    expect(within(p).getByText('3 · Önleme hatayı büyük ölçüde engeller')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Tespit puanı (1-10): 6' }));
    expect(within(p).getByText('6 · Ölçüm var, her parçada değil')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Şiddet (1-10): 8' }));
    expect(within(p).queryByText(/Parça işlevini yitirir/)).toBeNull();
  });

  it('sütun grubu kapanınca başlığı ve hücreleri çizilmez, seçim saklanır; son açık grup kapanmaz', async () => {
    localStorage.removeItem('proses.pfmea.gruplar');
    sunucuKur(dolu);
    cizdir();
    const gruplar = await screen.findByRole('group', { name: 'Sütun grupları' });
    const tablo = screen.getByRole('table', { name: 'PFMEA matrisi' });
    expect(within(tablo).getByRole('columnheader', { name: 'Önleme' })).toBeTruthy();
    fireEvent.click(within(gruplar).getByRole('button', { name: 'Risk' }));
    expect(within(tablo).queryByRole('columnheader', { name: 'Önleme' })).toBeNull();
    expect(within(tablo).queryByRole('columnheader', { name: 'AP' })).not.toBeNull();
    expect(within(tablo).getAllByRole('columnheader', { name: 'AP' })).toHaveLength(1);
    expect(within(tablo).queryByRole('button', { name: /^Önleme:/ })).toBeNull();
    expect(JSON.parse(localStorage.getItem('proses.pfmea.gruplar') ?? '[]')).toEqual(['yapi', 'hata', 'aksiyon', 'sonra']);
    for (const ad of ['Yapı ve işlev', 'Hata zinciri', 'Aksiyon']) fireEvent.click(within(gruplar).getByRole('button', { name: ad }));
    const son = within(gruplar).getByRole('button', { name: 'Aksiyon sonrası' }) as HTMLButtonElement;
    expect(son.disabled).toBe(true);
    const op = within(tablo).getAllByRole('rowheader')[0]!;
    expect(op.getAttribute('colspan')).toBe('5');
    localStorage.removeItem('proses.pfmea.gruplar');
  });
  it('geçersiz kayıtlı grup seçimiyle bütün gruplar açık gelir', async () => {
    localStorage.setItem('proses.pfmea.gruplar', JSON.stringify(['eski-grup']));
    sunucuKur(dolu);
    cizdir();
    const gruplar = await screen.findByRole('group', { name: 'Sütun grupları' });
    expect(within(gruplar).getAllByRole('button').map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true', 'true', 'true']);
    localStorage.removeItem('proses.pfmea.gruplar');
  });

  it('grup kapalıyken sütun, başlık ve operasyon satırı genişliği birbirini tutar', async () => {
    localStorage.removeItem('proses.pfmea.gruplar');
    sunucuKur(dolu);
    cizdir();
    const gruplar = await screen.findByRole('group', { name: 'Sütun grupları' });
    for (const ad of ['Aksiyon sonrası', 'Yapı ve işlev']) {
      fireEvent.click(within(gruplar).getByRole('button', { name: ad }));
      const tablo = screen.getByRole('table', { name: 'PFMEA matrisi' });
      const sutun = tablo.querySelectorAll('col').length;
      const baslik = tablo.querySelectorAll('thead tr:last-child th').length;
      expect(sutun, `${ad} kapalı: col`).toBe(baslik);
      expect(within(tablo).getAllByRole('rowheader')[0]!.getAttribute('colspan'), `${ad} kapalı: op satırı`).toBe(String(sutun));
    }
    localStorage.removeItem('proses.pfmea.gruplar');
  });
});

describe('PFMEA adım 7 sonuç (3923-4, 4053 yan pencerede)', () => {
  it('kapı eksikse yayın kapalı; tamamsa onayla okunan sürüm gider; revizyon yazdırılabilir görünüme bağlanır; kontrol planı adayları', async () => {
    sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    await screen.findByRole('dialog', { name: 'Yayın ve revizyonlar' });
    const kapi = screen.getByRole('heading', { name: 'Yayın kapısı' }).parentElement!;
    expect(within(kapi).getByText('Yüksek öncelikli her zincirde aksiyon ya da gerekçe').closest('li')?.getAttribute('data-tamam')).toBe('false');
    expect((screen.getByRole('button', { name: 'Rev 1 olarak yayınla' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Yayınlanmış revizyon yok.')).toBeTruthy();
    expect(screen.getByText(/Öncelik Yüksek/, { selector: 'small' })).toBeTruthy();
    cleanup();

    const yayinlar = [
      { revizyon: 2, pfmeaSurum: 3, yayin: '2026-11-30T10:00:00.000Z', yayinlayan: 'ORN Kalite' }, { revizyon: 1, pfmeaSurum: 2, yayin: '2026-11-29T10:00:00.000Z', yayinlayan: 'ORN Kalite' },
    ];
    const yollar = sunucuKur({ ...dolu, pfmea: { ...dolu.pfmea!, satirlar: [{ ...zincir, gerekce: 'ORN mevcut kontrol yeterli' }], yayinlar } });
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    expect(await screen.findByText(/Rev 2 yayınından sonra PFMEA değişti/)).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Yazdırılabilir görünüm' }).map((x) => x.getAttribute('href')))
      .toEqual([2, 1].map((r) => `/proses/pfmea/yazdir?malzemeNo=7&revizyon=${String(r)}`));
    const dugme = (): HTMLButtonElement => screen.getByRole('button', { name: 'Rev 3 olarak yayınla' });
    const kosul = (): string | null | undefined => screen.getByText('Her operasyonda hata zinciri ya da gerekçe').closest('li')?.getAttribute('data-tamam');
    expect([dugme().disabled, kosul()], 'OP 20 boş, gerekçesi yok').toEqual([true, 'false']);
    expect(screen.getByText('Önce yayın kapısındaki eksikleri tamamlayın.')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /OP 10/ }), 'zinciri olan operasyona sorulmaz').toBeNull();
    const alan = screen.getByRole('textbox', { name: /OP 20 · Freze: neden hata zinciri yok/ });
    fireEvent.change(alan, { target: { value: '   ' } });
    expect(dugme().disabled, 'boşluk gerekçe değildir').toBe(true);
    fireEvent.change(alan, { target: { value: ' ORN yalnız taşıma ' } });
    expect([dugme().disabled, kosul()]).toEqual([false, 'true']);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Yayın ve revizyonlar' })).getByRole('button', { name: 'Kapat' }));
    await vi.waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Yayın ve revizyonlar' })).toBeNull(); });
    fireEvent.click(screen.getByRole('button', { name: 'Yayınla' }));
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: /OP 20 · Freze/ })).value, 'pencere kapanınca yazılan silinmez').toBe(' ORN yalnız taşıma ');
    fireEvent.click(dugme());
    const onay = await screen.findByRole('dialog', { name: 'PFMEA Rev 3 yayınla' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Yayınla' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/yayinla'); });
    expect(yollar.govdeler[0]).toEqual({ surum: 4, bosOperasyonlar: [{ operasyonId: 2, gerekce: 'ORN yalnız taşıma' }] });
    await vi.waitFor(() => { expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: /OP 20 · Freze/ }).value, 'yayından sonra yazılan silinir').toBe(''); });
  });

  it('4952: yayın emirsiz yürürlük uyarısını sorar; vazgeçilince yazılan gerekçe durur', async () => {
    sunucuKur({ ...dolu, pfmea: { ...dolu.pfmea!, satirlar: [{ ...zincir, gerekce: 'ORN gerekçe' }] } });
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    fireEvent.change(await screen.findByRole('textbox', { name: /OP 20 · Freze/ }), { target: { value: 'ORN yalnız taşıma' } });
    await emirsizSoruyuDene({
      yolSonu: '/proses/pfmea/7/yayinla', tur: 'pfmea', basari: () => screen.queryByText(/Rev 1 yayınlandı/),
      gonder: async () => {
        expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: /OP 20 · Freze/ }).value).toBe('ORN yalnız taşıma');
        fireEvent.click(screen.getByRole('button', { name: 'Rev 1 olarak yayınla' }));
        fireEvent.click(within(await screen.findByRole('dialog', { name: 'PFMEA Rev 1 yayınla' })).getByRole('button', { name: 'Yayınla' }));
      },
    });
  });

  it('son yayının gerekçesi yeni yayında hazır gelir; okuyan rol alanı görmez (4967 PR-1)', async () => {
    const pfmea = { ...dolu.pfmea!, satirlar: [{ ...zincir, gerekce: 'ORN gerekçe' }], bosOperasyonlar: [{ operasyonId: 1, gerekce: 'ORN eski neden' }, { operasyonId: 2, gerekce: 'ORN önceki neden' }] };
    const yollar = sunucuKur({ ...dolu, pfmea });
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: /OP 20 · Freze/ })).value).toBe('ORN önceki neden');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Rev 1 olarak yayınla' }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Rev 1 olarak yayınla' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'PFMEA Rev 1 yayınla' })).getByRole('button', { name: 'Yayınla' }));
    await vi.waitFor(() => { expect(yollar.govdeler).toHaveLength(1); });
    expect(yollar.govdeler[0], 'zinciri sonradan yazılan OP 10 gerekçesiz gider').toMatchObject({ bosOperasyonlar: [{ operasyonId: 2, gerekce: 'ORN önceki neden' }] });
    cleanup();
    islemler.liste = ['proses.oku'];
    sunucuKur({ ...dolu, pfmea });
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Revizyonlar' }));
    await screen.findByRole('heading', { name: 'Yayın kapısı' });
    expect(screen.queryByRole('textbox', { name: /OP 20/ })).toBeNull();
  });

  // 4991: rota yeniden dizilince (Freze başa) numaralar değişir; kayıtlar kimlikle kendi operasyonunda kalır.
  const dizilmis = { ...parca, operasyonlar: [{ ...op(20, 'Freze'), opNo: 10 }, { ...op(10, 'Torna'), opNo: 20 }] };
  const belirsiz = { ...zincir, sira: 2, zincirNo: 2, operasyonId: null, opNo: 10, hataTuru: 'ORN eski zincir', nedenIsOgesiSira: null };
  const kalkan = { ...zincir, sira: 3, zincirNo: 3, operasyonId: 9, opNo: 20, hataTuru: 'ORN kalkan zincir', nedenIsOgesiSira: null };
  const karisik: PfmeaCevabi = { ...dolu, pfmea: {
    ...dolu.pfmea!, satirlar: [{ ...zincir, opNo: 20 }, belirsiz, kalkan], rotadanKalkanlar: [{ operasyonId: 9, opNo: 20, ad: 'Taşlama' }],
    isOgeleri: [], islevler: [{ sira: 1, operasyonId: null, opNo: 10, isOgesiSira: null, metin: 'ORN işlev', balonNo: null }],
  } };

  it('kayıt numaraya değil operasyona bağlı: dizilen rotada zincir kendi grubunda, belirsiz ve kalkan ayrı grupta (4991)', async () => {
    sunucuKur(karisik, dizilmis);
    cizdir();
    const rota = await screen.findByRole('list', { name: 'Rota adımları' });
    expect(within(rota).getAllByRole('listitem').map((l) => [l.querySelector('.tc-proses-pf-adim-no')!.textContent, l.querySelector('b')!.textContent, l.textContent!.includes('Zincir yok')])).toEqual([
      ['OP 10', 'Freze', true], ['OP 20', 'Torna', false], ['Eski OP 10', 'Operasyonu belirsiz', false], ['OP —', 'Taşlama', false],
    ]);
    const gruplar = [...screen.getByRole('table', { name: 'PFMEA matrisi' }).querySelectorAll('.tc-proses-pf-op b')].map((b) => b.textContent);
    expect(gruplar).toEqual(['OP 10 · Freze', 'OP 20 · Torna', 'Eski OP 10 · operasyonu belirsiz', 'Rotadan kalktı · Taşlama']);
    expect(screen.getAllByRole('button', { name: /için zincir ekle/ }).map((b) => b.textContent), 'belirsiz ve kalkan gruba zincir eklenmez').toEqual(['OP 10 için zincir ekle', 'OP 20 için zincir ekle']);
    expect(screen.getByText(/2 adım · fason 0 · zincirsiz 1 · bağlanacak 2/)).toBeTruthy();
  });

  it('belirsiz grup tek seferde operasyona bağlanır; hedef yalnız rotadaki operasyon (4991)', async () => {
    const yollar = sunucuKur(karisik, dizilmis);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Eski OP 10 · operasyonu belirsiz: operasyona bağla' }));
    const p = await screen.findByRole('dialog', { name: 'Operasyona bağla · Eski OP 10 · operasyonu belirsiz' });
    expect(within(p).getByText(/1 zincir, 0 iş öğesi ve 1 işlev/)).toBeTruthy();
    expect(within(p).getAllByRole('term').map((x) => [x.textContent, x.nextElementSibling?.textContent]), 'ne taşınacağı adıyla yazılır')
      .toEqual([['Hata türleri', 'ORN eski zincir'], ['İşlevler', expect.any(String)]]);
    const secim = within(p).getByRole<HTMLSelectElement>('combobox', { name: 'Operasyon' });
    expect([...secim.options].map((o) => o.textContent)).toEqual(['Seçilmedi', 'OP 10 · Freze', 'OP 20 · Torna']);
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    expect(await within(p).findByText('Operasyon seçilmeli.')).toBeTruthy();
    fireEvent.change(secim, { target: { value: '1' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/operasyon-tasi'); });
    expect(yollar.govdeler).toEqual([{ surum: 4, kaynak: { operasyonId: null, opNo: 10 }, hedefOperasyonId: 1 }]);
    expect(await screen.findByText('Kayıtlar OP 20 · Torna operasyonuna bağlandı.')).toBeTruthy();
  });

  it('belirsiz zincir Freze\'yi doldurmaz: yayın gerekçe ister ve belirsizi söyler; okuyan rol bağlayamaz (4991)', async () => {
    sunucuKur(karisik, dizilmis);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    expect(await screen.findByRole('textbox', { name: /OP 10 · Freze: neden hata zinciri yok/ })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /Torna: neden/ })).toBeNull();
    expect(screen.getByText(/1 zincirin operasyonu belirsiz/)).toBeTruthy();
    cleanup();
    islemler.liste = ['proses.oku'];
    sunucuKur(karisik, dizilmis);
    cizdir();
    await screen.findByRole('list', { name: 'Rota adımları' });
    expect(screen.queryByRole('button', { name: /operasyona bağla/i })).toBeNull();
  });

  it('kontrol planı adayları operasyonu kimlikle yazar: aynı numaralı bugünkü operasyon sanılmaz (4991)', async () => {
    sunucuKur({ ...karisik, pfmea: { ...karisik.pfmea!, satirlar: karisik.pfmea!.satirlar.map((s) => ({ ...s, oncelik: 'yuksek' as const })) } }, dizilmis);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    const bolum = (await screen.findByRole('heading', { name: 'Kontrol planı adayları' })).closest('section')!;
    expect(within(bolum).getAllByRole('listitem').map((l) => l.querySelector('span')!.textContent!.split(' · ').slice(0, 2).join(' · ').replace(/ · ORN.*| · Çap.*/, ''))).toEqual(['OP 20', 'Eski OP 10 · operasyonu belirsiz', 'Rotadan kalktı · Taşlama']);
  });

  it('bütün operasyonlar dolu olsa da yayın penceresi belirsiz zinciri söyler (4991)', async () => {
    const s = karisik.pfmea!.satirlar;
    sunucuKur({ ...karisik, pfmea: { ...karisik.pfmea!, satirlar: [...s, { ...s[0]!, sira: 4, zincirNo: 4, operasyonId: 2, opNo: 10, hataTuru: 'ORN yeni zincir' }] } }, dizilmis);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    expect(await screen.findByRole('heading', { name: 'Yayın kapısı' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /neden hata zinciri yok/ })).toBeNull();
    expect(screen.getByText(/1 zincirin operasyonu belirsiz/)).toBeTruthy();
  });

  it('belirsiz zincir düzenlenince dokunulmayan operasyonu olduğu gibi gider (4991)', async () => {
    const yollar = sunucuKur(karisik, dizilmis);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'İş öğesi · ORN eski zincir · tam formda düzenle' }));
    const f = await screen.findByRole('dialog');
    expect(within(f).getByRole<HTMLSelectElement>('combobox', { name: 'Operasyon' }).selectedOptions[0]!.textContent).toBe('Eski OP 10 · operasyonu belirsiz');
    fireEvent.click(within(f).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/kaydet'); });
    expect((yollar.govdeler[0] as { satirlar: { operasyonId: number | null; opNo: number }[] }).satirlar.map((s) => [s.operasyonId, s.opNo])).toEqual([[1, 20], [null, 10], [9, 20]]);
  });

  it('okuyan rolde yayın düğmesi yok; yayında olan sürüm yeniden yayınlanamaz', async () => {
    const yayinlar = [{ revizyon: 1, pfmeaSurum: 4, yayin: '2026-11-29T10:00:00.000Z', yayinlayan: null }];
    sunucuKur({ ...dolu, pfmea: { ...dolu.pfmea!, satirlar: [{ ...zincir, gerekce: 'ORN gerekçe' }], yayinlar } });
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Yayınla' }));
    expect(await screen.findByText('Şimdiki sürüm Rev 1 olarak yayında.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Rev 2 olarak yayınla' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('textbox', { name: /neden hata zinciri yok/ }), 'yayında olan sürüme gerekçe sorulmaz').toBeNull();
    cleanup();
    islemler.liste = ['proses.oku'];
    sunucuKur({ ...dolu, pfmea: { ...dolu.pfmea!, yayinlar } });
    cizdir();
    expect(screen.queryByRole('button', { name: 'Yayınla' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Revizyonlar' }));
    expect(await screen.findByRole('heading', { name: 'Revizyonlar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /olarak yayınla/ })).toBeNull();
  });
});

type Pf = NonNullable<PfmeaCevabi['pfmea']>;
const pfSunucusu = (ek: Partial<Pf>, yol: string) => {
  sunucuKur(dolu);
  return cakismaSunucusu({
    oku: (y) => y.startsWith('/proses/pfmea?'), yeni: { ...dolu, pfmea: { ...dolu.pfmea!, surum: 5, ...ek } }, yaz: new RegExp(`/proses/pfmea/7/${yol}$`), yeniSurum: 5, cevap: () => ({ surum: 6 }),
  });
};
const pencere = () => within(screen.getByRole('dialog'));
const pencereyiKaydet = () => { fireEvent.click(pencere().getByRole('button', { name: 'Kaydet' })); };
const kapsam = () => pencere().getByLabelText<HTMLTextAreaElement>(/Kapsam/);
const planAc = async (ek: Partial<Pf>) => {
  const d = pfSunucusu(ek, 'planlama');
  cizdir();
  fireEvent.click((await screen.findAllByRole('button', { name: 'Düzenle' }))[0]!);
  await screen.findByRole('dialog', { name: 'Planlama' });
  return d;
};
const planYaz = () => { fireEvent.change(pencere().getByLabelText('Hedef tarih'), { target: { value: '2026-12-28' } }); };
acikFormSinavi('PFMEA planlaması', { ac: () => planAc({ kapsam: 'ORN başkasının kapsamı' }), yaz: planYaz, kaydet: pencereyiKaydet, gorur: () => { expect(kapsam().value).toBe('ORN başkasının kapsamı'); } });
baskaYerSinavi('PFMEA planlaması', { ac: () => planAc({ satirlar: [{ ...zincir, hataTuru: 'Çap küçük' }] }), yaz: planYaz, kaydet: pencereyiKaydet });

const yapiAc = async (ek: Partial<Pf>) => {
  const d = pfSunucusu(ek, 'yapi');
  cizdir();
  fireEvent.click(await screen.findByRole('button', { name: 'OP 10 yapı ve işlev' }));
  await screen.findByRole('dialog', { name: /Yapı ve işlev/ });
  return d;
};
const ogeler = () => pencere().getAllByLabelText<HTMLInputElement>('Öğe');
const ogeYaz = () => { fireEvent.change(ogeler()[1]!, { target: { value: 'Ayarcı' } }); };
const baskasininOgesi = [{ ...dolu.pfmea!.isOgeleri[0]!, ad: 'ORN-T09' }, ...dolu.pfmea!.isOgeleri.slice(1)];
acikFormSinavi('PFMEA yapısı', { ac: () => yapiAc({ isOgeleri: baskasininOgesi }), yaz: ogeYaz, kaydet: pencereyiKaydet, gorur: () => { expect(ogeler()[0]!.value).toBe('ORN-T09'); } });
const islevMetni = () => pencere().getAllByLabelText<HTMLInputElement>('İşlev')[0]!;
acikFormSinavi('PFMEA yapısı (işlev değişmiş)', {
  ac: () => yapiAc({ islevler: [{ ...dolu.pfmea!.islevler[0]!, metin: 'ORN başkasının işlevi' }, ...dolu.pfmea!.islevler.slice(1)] }),
  yaz: ogeYaz, kaydet: pencereyiKaydet, gorur: () => { expect(islevMetni().value).toBe('ORN başkasının işlevi'); },
});
baskaYerSinavi('PFMEA yapısı', { ac: () => yapiAc({ kapsam: 'ORN başkasının kapsamı' }), yaz: ogeYaz, kaydet: pencereyiKaydet });

const zincirAc = async (ek: Partial<Pf>) => {
  const d = pfSunucusu(ek, 'kaydet');
  cizdir();
  fireEvent.click(within(await screen.findByRole('table', { name: 'PFMEA matrisi' })).getByRole('button', { name: 'İş öğesi · Çap büyük · tam formda düzenle' }));
  await screen.findByRole('dialog', { name: /^Hata zinciri/ });
  return d;
};
const etki = () => pencere().getAllByLabelText<HTMLTextAreaElement>(/etki/i)[0]!;
const zincirYaz = () => { fireEvent.click(pencere().getByRole('button', { name: 'Olasılık (1-10): 3' })); };
acikFormSinavi('PFMEA hata zinciri', { ac: () => zincirAc({ satirlar: [{ ...zincir, etki: 'ORN başkasının etkisi' }] }), yaz: zincirYaz, kaydet: pencereyiKaydet, gorur: () => { expect(etki().value).toBe('ORN başkasının etkisi'); } });
baskaYerSinavi('PFMEA hata zinciri', { ac: () => zincirAc({ satirlar: [zincir, { ...zincir, sira: 2, zincirNo: 2, hataTuru: 'Çap küçük' }] }), yaz: zincirYaz, kaydet: pencereyiKaydet });
