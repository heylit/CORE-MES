import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { tabloTercihleriniSifirla } from '../veri/tablo-tercihi.ts';
import { Dugme } from './Dugme.tsx';
import { kisaDuzen, kisaParca, type KisaKayit, type KisaTarif } from './KisaKayit.tsx';
import { Rozet } from './Rozet.tsx';
import { Tablo, type Sutun } from './Tablo.tsx';
import { useIzgaraListesi } from './izgara-listesi.ts';

interface Is { no: string; ad: string; durum: string; adet: number | null; yer: string | null; suAn: string; not: string | null; proje: string | null }
const IS: Is = { no: 'ORN-1', ad: 'Örnek mil', durum: 'Bekliyor', adet: 5, yer: 'Raf A', suAn: '—', not: 'Örnek açıklama', proje: 'ORN-P1' };
const git = vi.fn();
const SUTUNLAR: readonly Sutun<Is>[] = [
  { anahtar: 'no', baslik: 'No', sabit: 'sol', hucre: (s) => s.no },
  { anahtar: 'ad', baslik: 'Ad', hucre: (s) => s.ad },
  { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <Rozet ton="uyari">{s.durum}</Rozet>, csv: (s) => s.durum },
  { anahtar: 'adet', baslik: 'Adet', hucre: (s) => s.adet },
  { anahtar: 'yer', baslik: 'Yer', hucre: (s) => s.yer },
  { anahtar: 'suAn', baslik: 'Şu an', hucre: (s) => s.suAn },
  { anahtar: 'proje', baslik: 'Proje', hucre: (s) => s.proje },
  { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false, hucre: (s) => (s.durum === 'Bitti' ? null : <Dugme onClick={git}>Teslim et</Dugme>) },
];
const KISA: KisaTarif<Is> = (s, sutun) => ({
  baslik: sutun('ad'), rozet: sutun('durum'), alt: [sutun('no')],
  satirlar: [[kisaParca(s.adet === null ? null : `${String(s.adet)} adet`, 'adet'), sutun('yer')], [sutun('suAn')]], not: kisaParca(s.not),
});

function telefonOlsun(telefon: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: telefon && q.includes('max-width: 767px'), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
}
beforeEach(() => { telefonOlsun(true); git.mockClear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); tabloTercihleriniSifirla(); });

type Ek = Partial<Parameters<typeof Tablo<Is>>[0]>;
const ciz = (ek: Ek = {}) => render(<Tablo<Is> etiket="İşler" kip="kayit" sutunlar={SUTUNLAR} satirlar={[IS]} satirAnahtari={(s) => s.no} kisa={KISA} {...ek} />);
const satir = (no = 'ORN-1') => document.querySelector<HTMLElement>(`tr[data-satir="${no}"]`)!;
const sutunlari = (no = 'ORN-1') => [...satir(no).querySelectorAll('td[data-sutun]')].map((h) => h.getAttribute('data-sutun'));
const yazi = (secici: string) => [...satir().querySelectorAll(secici)].map((x) => x.textContent?.replace(/\u00a0/g, ' '));

describe('kısa kayıt (5238): kapalı kayıt', () => {
  it('başlık, durum, numara ve bilgi satırları yazar; sütunlardan yalnız işlem çizilir', () => {
    ciz();
    expect(yazi('.tc-kisa-baslik')).toEqual(['Örnek mil']);
    expect(yazi('.tc-kisa-alt')).toEqual(['ORN-1Bekliyor']);
    expect(yazi('.tc-kisa-satir')).toEqual(['5 adet · Raf A']);
    expect(yazi('.tc-kisa-not')).toEqual(['Örnek açıklama']);
    expect(satir().dataset['kisa']).toBe('kapali');
    expect(sutunlari()).toEqual(['islem']);
    expect(within(satir()).getByRole('button', { name: 'Teslim et' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('yazacak işi olmayan işlem hücresi boş çizgiyle yer tutmaz', () => {
    ciz({ satirlar: [{ ...IS, durum: 'Bitti' }] });
    expect(sutunlari()).toEqual([]);
  });

  it('`sag` işlemin yerini tutar, işlem "Ayrıntı"ya iner; `sag: null` orayı boş bırakır', () => {
    const { rerender } = ciz({ kisa: (s, sutun) => ({ ...KISA(s, sutun), sag: 'OP 10 durdu' }) });
    expect(yazi('.tc-tablo-kisa-sag')).toEqual(['OP 10 durdu']);
    expect(sutunlari()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }));
    expect(sutunlari()).toEqual(['proje', 'islem']);
    expect(satir().querySelector('.tc-tablo-kisa-sag'), 'açık kayıtta kendi sütunu yazar').toBeNull();
    rerender(<Tablo<Is> etiket="İşler" kip="kayit" sutunlar={SUTUNLAR} satirlar={[IS]} satirAnahtari={(s) => s.no} kisa={(s, sutun) => ({ ...KISA(s, sutun), sag: null })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntıyı gizle: ORN-1' }));
    expect(satir().querySelector('.tc-tablo-kisa-sag')).toBeNull();
    expect(sutunlari()).toEqual([]);
  });

  it('alt satıra inen parçanın noktası onunla iner: numara, tarih ve ayraçtan sonraki öğe bütündür, düz yazı sözcük arasından bölünür', () => {
    ciz({ kisa: () => ({
      baslik: kisaParca('Örnek mil'), alt: [kisaParca('ORN-1'), kisaParca('26.12.2026'), kisaParca('Raf A, Depo')],
      satirlar: [[kisaParca(<Rozet ton="uyari">Acil iş</Rozet>), kisaParca(<span>Örnek Kişi <Rozet ton="bilgi">Siz</Rozet></span>)]],
    }) });
    const parcalar = (s: string) => [...satir().querySelectorAll(`${s} > span:not(.tc-kisa-rozet)`)].map((x) => [x.textContent?.replace(/\u00a0/g, ' '), x.hasAttribute('data-tek')]);
    expect(parcalar('.tc-kisa-alt')).toEqual([['ORN-1', true], ['· 26.12.2026', true], ['· Raf A, Depo', false]]);
    expect(parcalar('.tc-kisa-satir')).toEqual([['Acil iş', false], ['· Örnek Kişi Siz', true]]);
  });

  it('"Ayrıntı"da açılacak bir şeyi olmayan kayıtta düğme yoktur', () => {
    ciz({ sutunlar: SUTUNLAR.filter((s) => s.anahtar !== 'proje') });
    expect(satir().dataset['kisa']).toBe('tam');
    expect(screen.queryByRole('button', { name: /Ayrıntı/ })).toBeNull();
    expect(within(satir()).getByRole('button', { name: 'Teslim et' })).toBeTruthy();
  });
});

describe('kısa kayıt: "Ayrıntı"', () => {
  it('kısa kayıtta yazmayan sütunlar etiketiyle açılır, yazan yinelenmez; aynı düğme kapatır', () => {
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }));
    expect(satir().dataset['kisa']).toBe('acik');
    expect(sutunlari()).toEqual(['proje', 'islem']);
    expect(satir().querySelector('td[data-sutun="proje"]')?.getAttribute('data-baslik')).toBe('Proje');
    expect(yazi('.tc-kisa-baslik'), 'kısa kayıt açıkken de üstte durur').toEqual(['Örnek mil']);
    const gizle = screen.getByRole('button', { name: 'Ayrıntıyı gizle: ORN-1' });
    expect(gizle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(gizle);
    expect(sutunlari()).toEqual(['islem']);
  });

  it('çizilmeyen parçanın dolu sütunu "Ayrıntı"da kalır; boş sütun ne orada ne burada yer tutar', () => {
    // Yer yalnız adeti olan işte kısa kayıtta yazar: adetsiz işte sütun kaybolmaz.
    const kisa: KisaTarif<Is> = (s, sutun) => ({ ...KISA(s, sutun), satirlar: [[kisaParca(s.adet === null ? null : `${String(s.adet)} adet, ${s.yer ?? ''}`, 'adet', 'yer')], [sutun('suAn')]] });
    ciz({ kisa, satirlar: [{ ...IS, adet: null }] });
    expect(yazi('.tc-kisa-satir'), 'boş satır yer tutmaz').toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }));
    expect(sutunlari(), 'yer dolu, adet boş; "Şu an" yalnız çizgi').toEqual(['yer', 'proje', 'islem']);
  });

  it('parça bildirmediği sütunu "Ayrıntı"dan düşürmez', () => {
    ciz({ kisa: (s, sutun) => ({ ...KISA(s, sutun), satirlar: [[kisaParca('5 adet, bir kısmı rafta', 'adet')]] }) });
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }));
    expect(sutunlari()).toEqual(['yer', 'suAn', 'proje', 'islem']);
  });

  it('kartta işaretli sütunu olan listede "Ayrıntı"da işaretliler açılır, işaretsizde `kartta: false` dışında hepsi', () => {
    const isaretle = (isaret: Readonly<Record<string, boolean>>) => SUTUNLAR.map((s) => (s.anahtar in isaret ? { ...s, kartta: isaret[s.anahtar]! } : s));
    const kisa: KisaTarif<Is> = (_s, sutun) => ({ baslik: sutun('ad'), rozet: sutun('durum'), alt: [sutun('no')] });
    const { unmount } = ciz({ kisa, sutunlar: isaretle({ proje: true, yer: true }) });
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }));
    expect(sutunlari()).toEqual(['yer', 'proje', 'islem']);
    unmount();
    ciz({ kisa, sutunlar: isaretle({ proje: false }) });
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }));
    expect(sutunlari()).toEqual(['adet', 'yer', 'suAn', 'islem']);
  });

  it('kullanıcının kapattığı sütun kısa kayıtta da "Ayrıntı"da da çizilmez; başlık hep kalır', () => {
    localStorage.setItem('tmi:tablo:sutun:orn-isler', 'ad,proje,yer');
    ciz({ arac: { gorunum: { anahtar: 'orn-isler' } } });
    expect(yazi('.tc-kisa-baslik')).toEqual(['Örnek mil']);
    expect(yazi('.tc-kisa-satir')).toEqual(['5 adet']);
    expect(screen.queryByRole('button', { name: /Ayrıntı: / }), 'açılacak bir şey kalmadı').toBeNull();
  });

  describe('uyarı satırı', () => {
    const DURAN: Is = { ...IS, suAn: 'Durdu: parça eksik' };
    const kisa: KisaTarif<Is> = (s, sutun) => ({ ...KISA(s, sutun), satirlar: [[kisaParca('5 adet', 'adet')]], uyarilar: [[kisaParca(<Rozet ton="hata">Durdu</Rozet>, 'suAn'), null], []] });

    it('kapalı kayıtta bilgi satırlarının altındadır; açılınca yalnız sütununda, "Ayrıntı"nın başında bütünüyle yazar', () => {
      ciz({ kisa, satirlar: [DURAN] });
      expect(yazi('.tc-kisa-satir')).toEqual(['5 adet', 'Durdu']);
      fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }));
      expect(yazi('.tc-kisa-satir')).toEqual(['5 adet']);
      expect(sutunlari(), 'uyarının sütunu listedeki sırasından öne gelir').toEqual(['suAn', 'yer', 'proje', 'islem']);
      expect(satir().querySelector('td[data-sutun="suAn"]')?.textContent).toBe('Durdu: parça eksik');
      fireEvent.click(screen.getByRole('button', { name: 'Ayrıntıyı gizle: ORN-1' }));
      expect(yazi('.tc-kisa-satir')).toEqual(['5 adet', 'Durdu']);
    });

    it('kullanıcının kapattığı sütunun uyarısı da yazmaz: açılınca yeri olmayan uyarı kapalıyken görünüp kaybolmasın', () => {
      localStorage.setItem('tmi:tablo:sutun:orn-isler', 'suAn');
      ciz({ kisa, satirlar: [DURAN], arac: { gorunum: { anahtar: 'orn-isler' } } });
      expect(yazi('.tc-kisa-satir')).toEqual(['5 adet']);
    });
  });

  it('alt satırlar ve kalan sütunlar tek düğmeyle açılır; alt satır kısa kayıt değildir', () => {
    ciz({ altSatirlar: (s) => (s.no === 'ORN-1' ? [{ ...IS, no: 'ORN-1-10' }] : null) });
    expect(screen.getAllByRole('button', { name: /^(Ayrıntı|Aç)/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }));
    const alt = document.querySelector<HTMLElement>('tr[data-alt-satir="ORN-1/ORN-1-10"]')!;
    expect(alt.dataset['kisa']).toBeUndefined();
    expect(within(alt).getByText('ORN-1-10')).toBeTruthy();
    expect(sutunlari()).toEqual(['proje', 'islem']);
    expect(document.getElementById(screen.getByRole('button', { name: 'Ayrıntıyı gizle: ORN-1' }).getAttribute('aria-controls')!)).toBe(alt);
  });
});

describe('kısa kayıt: basınca', () => {
  it('kayda basmak bugünkü gibi kaydı açar, "Ayrıntı" düğmesi açmaz', () => {
    const satirSec = vi.fn();
    ciz({ satirSec });
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: ORN-1' }));
    expect(satirSec).not.toHaveBeenCalled();
    fireEvent.click(satir().querySelector('.tc-kisa')!);
    expect(satirSec).toHaveBeenCalledWith(IS);
  });

  it('sayfası da alt satırı da olmayan kayda basmak bir şey yapmaz, basılır gibi görünmez', () => {
    ciz();
    fireEvent.click(satir().querySelector('.tc-kisa')!);
    expect(satir().dataset['kisa']).toBe('kapali');
    expect(satir().className).toBe('');
  });

  it('kaydın sayfası varsa rozetin yanında ok vardır', () => {
    ciz();
    expect(satir().querySelector('.tc-kisa-rozet .tc-simge')).toBeNull();
    cleanup();
    ciz({ kisa: (s, sutun) => ({ ...KISA(s, sutun), ok: true }) });
    expect(satir().querySelector('.tc-kisa-rozet .tc-simge')).not.toBeNull();
  });
});

describe('kısa kayıt yalnız telefonda ve toplu seçim kapalıyken', () => {
  const govde = (ek: Ek) => { const html = ciz(ek).container.innerHTML.replace(/_r_\w+_/g, ''); cleanup(); return html; };

  it.each(['kayit', 'kaydir', 'uyarlanir'] as const)('geniş ekranda çıktı kısa kayıt verilmemiş gibidir (%s)', (kip) => {
    telefonOlsun(false);
    expect(govde({ kip })).toBe(govde({ kip, kisa: undefined }));
  });

  it('toplu seçim açıkken bugünkü kart çizilir: seçilecek kayıt açılmadan okunur', () => {
    const toplu = { eylemler: [{ anahtar: 'onayla', baslik: 'Onayla', simge: 'check' as const, yap: vi.fn() }] };
    expect(govde({ toplu })).toBe(govde({ toplu, kisa: undefined }));
    expect(govde({ toplu })).not.toContain('tc-kisa');
  });

  it('yana kayan ve uyarlanan liste de telefonda kısa kayıttır', () => {
    for (const kip of ['kaydir', 'uyarlanir'] as const) {
      ciz({ kip });
      expect(document.querySelector('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(false);
      expect(satir().dataset['kisa']).toBe('kapali');
      cleanup();
    }
  });
});

describe('kısa kayıt: süzgeç ve sıralama tek pencerede', () => {
  const SATIRLAR = [IS, { ...IS, no: 'ORN-2', ad: 'Örnek kasnak', adet: 2 }];
  function Liste({ kisa }: { kisa?: KisaTarif<Is> }) {
    const l = useIzgaraListesi<Is>({ anahtar: 'orn-isler', sutunlar: SUTUNLAR, satirlar: SATIRLAR, degerListesi: true, arama: { yerTutucu: 'Ara' } });
    return (
      <Tablo<Is> etiket="İşler" kip="kayit" sutunlar={SUTUNLAR} satirlar={l.satirlar} satirAnahtari={(s) => s.no} izgara={l.izgara} siralama={l.siralama} siralamaDegistir={l.siralamaDegistir}
        arac={{ ...(l.arama ? { arama: l.arama } : {}), gorunum: l.gorunum }} {...(kisa ? { kisa } : {})} />
    );
  }
  const sira = () => [...document.querySelectorAll('tr[data-satir]')].map((s) => s.getAttribute('data-satir'));

  it('sıralama kartların üstünde satır tutmaz, "Süzgeç ve sırala" penceresindedir ve listeyi dizer', () => {
    render(<Liste kisa={KISA} />);
    expect(screen.queryByRole('group', { name: 'Sıralama' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeç ve sırala' }));
    const pencere = screen.getByRole('dialog', { name: 'Süzgeç ve sırala' });
    const secim = within(pencere).getByRole('combobox', { name: 'Sırala' });
    expect(secim.hasAttribute('data-yazi-degil'), 'sıralama kaydedilecek bir yazı değildir').toBe(true);
    fireEvent.change(secim, { target: { value: 'adet' } });
    expect(sira()).toEqual(['ORN-2', 'ORN-1']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Artan' }));
    expect(sira()).toEqual(['ORN-1', 'ORN-2']);
    fireEvent.change(within(pencere).getByRole('searchbox', { name: 'Ad süzgeci' }), { target: { value: 'kasnak' } });
    expect(sira()).toEqual(['ORN-2']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sonuçları göster' }));
    expect(screen.getByRole('button', { name: 'Süzgeç ve sırala (1)' })).toBeTruthy();
  });

  it('kısa kaydı olmayan listede sıralama bugünkü yerinde, düğmenin adı "Süzgeç"', () => {
    render(<Liste />);
    expect(screen.getByRole('group', { name: 'Sıralama' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Süzgeç' })).toBeTruthy();
  });

  it('süzgeci olmayan listede sıralama kartların üstünde kalır', () => {
    ciz({ satirlar: Array.from({ length: 12 }, (_, i) => ({ ...IS, no: `ORN-${String(i)}`, adet: 12 - i })) });
    fireEvent.change(within(screen.getByRole('group', { name: 'Sıralama' })).getByRole('combobox', { name: 'Sırala' }), { target: { value: 'adet' } });
    expect(sira()[0]).toBe('ORN-11');
  });
});

describe('kisaDuzen (saf)', () => {
  const yok = () => false;
  const k = (ek: Partial<KisaKayit>): KisaKayit => ({ baslik: kisaParca('Ad', 'ad'), ...ek });

  it('parçanın bildirdiği sütunlardan biri açıksa parça çizilir, hepsi kapalıysa çizilmez', () => {
    const p = kisaParca('5 adet, Raf A', 'adet', 'yer');
    expect(kisaDuzen(k({ satirlar: [[p]] }), (s) => s === 'yer', yok).satirlar).toEqual([['5 adet, Raf A']]);
    expect(kisaDuzen(k({ satirlar: [[p]] }), () => true, yok).satirlar).toEqual([]);
  });

  it('sütun bildirmeyen parça gizlemeden etkilenmez', () => {
    expect(kisaDuzen(k({ not: kisaParca('Uyarı') }), () => true, yok).not).toBe('Uyarı');
  });

  it('boş hücrenin sütunu yazılmış sayılır, dolu hücreninki sayılmaz', () => {
    const d = kisaDuzen(k({ alt: [kisaParca(null, 'bos'), kisaParca('—', 'cizgi'), kisaParca(null, 'dolu')] }), yok, (s) => (s === 'bos' ? null : s === 'cizgi' ? '—' : 'var'));
    expect([...d.yazilan].sort()).toEqual(['ad', 'bos', 'cizgi']);
    expect(d.alt).toEqual([]);
  });
});
