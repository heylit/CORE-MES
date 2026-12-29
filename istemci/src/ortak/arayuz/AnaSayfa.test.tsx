import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SayiKarti } from './SayiKarti.tsx';
import type { GidisatOlcusu, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import type { AnaSayfaKaynagi, AnaSayfaKarti } from '../rota/ana-sayfa.ts';
import { AnaSayfa } from './AnaSayfa.tsx';
import { kiyasYonu } from './olcu-bicimi.ts';
import { useKaynakBildir, type KaynakVerisi } from './pano-baglami.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ekran = (metin: string) => () => <section aria-label={metin}>{metin}</section>;
const KARTLAR: AnaSayfaKarti[] = [
  { anahtar: 'sistem', sira: 900, genis: true, ekran: ekran('Sistem kartı') },
  { anahtar: 'talep', sira: 100, islem: 'satin-alma.talep-ac', ekran: ekran('Talep kartı') },
];
const bolgeler = () => screen.queryAllByRole('region').map((b) => b.getAttribute('aria-label'));

describe('AnaSayfa', () => {
  it('yetkisi olana kartlari siraya gore cizer; olmayana yalniz herkese acik karti', () => {
    render(<AnaSayfa kartlar={KARTLAR} islemler={['satin-alma.talep-ac']} />);
    expect(bolgeler()).toEqual(['Talep kartı', 'Sistem kartı']);
    cleanup();

    render(<AnaSayfa kartlar={KARTLAR} islemler={[]} />);
    expect(bolgeler()).toEqual(['Sistem kartı']);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('bolum bildiren kartlari basligiyla bolumlere ayirir; yetkisi olmayanin bolumu hic cizilmez', () => {
    const kartlar: AnaSayfaKarti[] = [
      ...KARTLAR,
      { anahtar: 'kuyruk', sira: 10, bolum: 'is', islem: 'sayfa.kuyruk', ekran: ekran('Kuyruk kartı') },
      { anahtar: 'dusuk-stok', sira: 20, bolum: 'uyari', islem: 'sayfa.stok', ekran: ekran('Düşük stok kartı') },
    ];
    render(<AnaSayfa kartlar={kartlar} islemler={['sayfa.kuyruk', 'sayfa.stok']} />);
    const bolumler = screen.getAllByRole('heading', { level: 2 }).map((b) => b.textContent);
    expect(bolumler).toEqual(['Bana düşen işler', 'Uyarılar']);
    expect(within(screen.getByRole('region', { name: 'Uyarılar' })).getByRole('region', { name: 'Düşük stok kartı' })).toBeTruthy();
    // Bölümün adı başlığından gelir (aria-labelledby); kart sırası bölüm sırasıdır.
    expect(bolgeler()).toEqual([null, 'Kuyruk kartı', null, 'Düşük stok kartı', 'Sistem kartı']);
    cleanup();

    render(<AnaSayfa kartlar={kartlar} islemler={['sayfa.kuyruk']} />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((b) => b.textContent)).toEqual(['Bana düşen işler']);
    expect(screen.queryByRole('region', { name: 'Uyarılar' })).toBeNull();
  });

  it('gorunecek karti olmayana bos sayfa yerine bos durum metni gosterir', () => {
    render(<AnaSayfa kartlar={[KARTLAR[1]!]} islemler={['satin-alma.talep-ac']} />);
    expect(bolgeler()).toEqual(['Talep kartı']);
    cleanup();

    render(<AnaSayfa kartlar={[KARTLAR[1]!]} islemler={['saglik.ayrinti-oku']} />);
    expect(bolgeler()).toEqual([]);
    expect(screen.getByRole('status').textContent).toContain('size açık bir kart yok');
  });

  it('islerde ve uyarilarda sayisi sifir olan kart gizlenir; hepsi sifirsa bolum bos metnini gosterir', () => {
    const sayiKarti = (baslik: string, sayi: number | null) => () => <SayiKarti baslik={baslik} simge="flag" sayi={sayi} />;
    const kartlar: AnaSayfaKarti[] = [
      { anahtar: 'kuyruk', sira: 10, bolum: 'is', ekran: sayiKarti('Kuyruk', 0) },
      { anahtar: 'onay', sira: 11, bolum: 'is', ekran: sayiKarti('Onay', 3) },
      { anahtar: 'stok', sira: 20, bolum: 'uyari', ekran: sayiKarti('Düşük stok', 0) },
      { anahtar: 'kalibrasyon', sira: 21, bolum: 'uyari', ekran: sayiKarti('Kalibrasyon', null) },
      { anahtar: 'acik', sira: 30, bolum: 'ozet', ekran: sayiKarti('Açık emir', 0) },
    ];
    render(<MemoryRouter><AnaSayfa kartlar={kartlar} islemler={[]} /></MemoryRouter>);
    const gorunen = () => [...document.querySelectorAll('[data-kart]')].filter((k) => !k.closest('[hidden]')).map((k) => k.getAttribute('data-kart'));
    // Veri yok sıfır değildir; özet sıfırı da gösterir.
    expect(gorunen()).toEqual(['onay', 'kalibrasyon', 'acik']);
    expect(screen.queryByText('Bekleyen işiniz yok.')).toBeNull();
    cleanup();

    render(<MemoryRouter><AnaSayfa kartlar={kartlar.filter((k) => k.anahtar !== 'onay')} islemler={[]} /></MemoryRouter>);
    expect(within(screen.getByRole('region', { name: 'Bana düşen işler' })).getByText('Bekleyen işiniz yok.')).toBeTruthy();
    expect(gorunen()).toEqual(['kalibrasyon', 'acik']);
  });

  it('ozet ilk alti kartla baslar; dugme hepsini acar ve kapatir', () => {
    const kartlar: AnaSayfaKarti[] = Array.from({ length: 8 }, (_, i) => (
      { anahtar: `ozet-${i}`, sira: i, bolum: 'ozet' as const, ekran: ekran(`Özet ${i}`) }
    ));
    render(<AnaSayfa kartlar={kartlar} islemler={[]} />);
    expect(bolgeler().filter((b) => b?.startsWith('Özet '))).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Tüm özet (8)' }));
    expect(bolgeler().filter((b) => b?.startsWith('Özet '))).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Daha az göster' }));
    expect(bolgeler().filter((b) => b?.startsWith('Özet '))).toHaveLength(6);
  });

  it('ad verilince kisiyi adiyla karsilar', () => {
    render(<AnaSayfa kartlar={KARTLAR} islemler={[]} ad="Deneme Kişi" />);
    expect(screen.getByText(/, Deneme Kişi$/)).toBeTruthy();
  });
});

const kalem = (anahtar: string, aciliyet: IsKalemi['aciliyet'], ek: Partial<IsKalemi> = {}): IsKalemi =>
  ({ anahtar, baslik: `İş ${anahtar}`, ayrinti: null, aciliyet, sonTarih: null, yol: `/kayit/${anahtar}`, eylem: 'Aç', neden: null, ...ek });
const olcu = (ek: Partial<GidisatOlcusu> = {}): GidisatOlcusu =>
  ({ anahtar: 'uretim', ad: 'Bugün ürettiğim', deger: 46, birim: 'adet', kiyas: null, plan: null, seri: [], dagilim: [], ...ek });
// Her çizimde yeni dizi verir: kabuk aynı içerikte döngüye girmemeli.
const bildiren = (veri: () => KaynakVerisi) => function Kaynak() { useKaynakBildir(veri()); return null; };
const isKaynagi = (anahtar: string, baslik: string, veri: () => KaynakVerisi, ek: Partial<AnaSayfaKaynagi> = {}): AnaSayfaKaynagi =>
  ({ anahtar, tur: 'is', baslik, simge: 'list', sira: 100, kaynak: bildiren(veri), ...ek });
const dikkatBasliklari = () => within(screen.getByRole('region', { name: 'Bugün dikkat' })).queryAllByRole('listitem')
  .map((l) => l.querySelector('.tc-km-dikkat-baslik')?.textContent);
const olcuKaynagi = (veri: () => KaynakVerisi, ek: Partial<AnaSayfaKaynagi> = {}): AnaSayfaKaynagi =>
  ({ anahtar: 'uretim-olcu', tur: 'gidisat', baslik: 'Üretim', simge: 'gauge', sira: 1, modul: 'uretim', kaynak: bildiren(veri), ...ek });
const grafik = (anahtar: string, metin: string, ek: Partial<AnaSayfaKaynagi> = {}): AnaSayfaKaynagi =>
  ({ anahtar, tur: 'grafik', baslik: metin, simge: 'chart', sira: 100, bolum: 'uretim', kaynak: ekran(metin), ...ek });

describe('AnaSayfa rol panosu, Komuta merkezi (kart 1585, 4594 a)', () => {
  it('kaynak yoksa ya da islemi yoksa eski kart panosu kalir', () => {
    const k = isKaynagi('plan-is', 'Plan', () => [kalem('a', 'bugun')], { islem: 'plan.yaz' });
    render(<MemoryRouter><AnaSayfa kartlar={KARTLAR} kaynaklar={[k]} islemler={[]} /></MemoryRouter>);
    expect(screen.queryByRole('region', { name: 'Bugün dikkat' })).toBeNull();
    expect(bolgeler()).toEqual(['Sistem kartı']);
  });

  it('isleri moduller arasi aciliyet sirasiyla tek akista verir; her satir kaydi acar; gunun ozeti sayar', () => {
    const kaynaklar = [
      isKaynagi('plan-is', 'Plan', () => [kalem('p1', 'hafta'), kalem('p2', 'bugun')]),
      isKaynagi('kalite-is', 'Kalite', () => [kalem('k1', 'bekliyor'), kalem('k2', 'gecikmis')]),
    ];
    render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={kaynaklar} islemler={[]} ad="Deneme Kişi" /></MemoryRouter>);
    expect(dikkatBasliklari()).toEqual(['İş k2', 'İş k1', 'İş p2', 'İş p1']);
    const akis = screen.getByRole('region', { name: 'Bugün dikkat' });
    expect(within(akis).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/kayit/k2', '/kayit/k1', '/kayit/p2', '/kayit/p1']);
    expect(within(akis).getAllByRole('listitem')[0]?.getAttribute('data-aciliyet')).toBe('gecikmis');
    expect(screen.getByText('4 iş sizi bekliyor, 1 tanesi gecikmiş.')).toBeTruthy();
    expect(screen.getByText(/, Deneme Kişi$/)).toBeTruthy();
  });

  it('alti isten fazlasi dugmeyle acilir ve kapanir', () => {
    const k = isKaynagi('plan-is', 'Plan', () => ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((x) => kalem(x, 'bugun')));
    render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={[k]} islemler={[]} /></MemoryRouter>);
    expect(dikkatBasliklari()).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: /2 iş daha/ }));
    expect(dikkatBasliklari()).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: /Daha az göster/ }));
    expect(dikkatBasliklari()).toHaveLength(6);
  });

  it('is yoksa yolunda der; alinamayan kaynak is yok sayilmaz, adiyla yazilir; yuklenirken is yok demez', () => {
    render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={[isKaynagi('rota-is', 'Rota', () => [])]} islemler={[]} /></MemoryRouter>);
    expect(screen.getByText('Her şey yolunda; bekleyen iş yok.')).toBeTruthy();
    cleanup();

    render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={[isKaynagi('rota-is', 'Rota', () => []), isKaynagi('stok-is', 'Malzeme', () => null)]} islemler={[]} /></MemoryRouter>);
    expect(screen.getByText(/Alınamadı: Malzeme/)).toBeTruthy();
    cleanup();

    render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={[isKaynagi('plan-is', 'Plan', () => undefined)]} islemler={[]} /></MemoryRouter>);
    expect(screen.queryByText('Her şey yolunda; bekleyen iş yok.')).toBeNull();
    expect(screen.getByText('Yükleniyor…')).toBeTruthy();
  });

  it('halka degeri, plani ve kiyasi yazar; veri yoksa sifir yazmaz ve bos kalir; alinamayan olcu adiyla yazilir', () => {
    const kaynaklar = [
      olcuKaynagi(() => [
        olcu({ plan: 60, kiyas: { etiket: 'dün', deger: 40, iyiYon: 'artis' } }),
        olcu({ anahtar: 'hurda', ad: 'Hurda', deger: null }),
      ]),
      olcuKaynagi(() => null, { anahtar: 'oee-olcu', baslik: 'OEE' }),
    ];
    const { container } = render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={kaynaklar} islemler={[]} /></MemoryRouter>);
    const dolu = screen.getByRole('button', { name: 'Bugün ürettiğim: 46 adet, plan 60 adet, dün 40 adet' });
    expect(within(dolu).getByText('46')).toBeTruthy();
    expect(within(dolu).getByText('adet')).toBeTruthy();
    expect(within(dolu).getByText('/ 60')).toBeTruthy();
    expect(within(dolu).getByText('dün 40 adet')).toBeTruthy();
    expect(dolu.closest('li')?.getAttribute('data-yon')).toBe('iyi');
    const bos = screen.getByRole('button', { name: 'Hurda: veri yok' });
    expect(within(bos).getByText('—')).toBeTruthy();
    expect(bos.querySelector('.tc-km-halka-dolgu')).toBeNull();
    expect(container.textContent).not.toMatch(/(^|\D)0 adet/);
    expect(screen.getByRole('alert').textContent).toContain('Alınamadı: OEE');
  });

  it('en cok alti halka cizilir; yedinci olcu halka olmaz', () => {
    const yedi = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => olcu({ anahtar: x, ad: `Ölçü ${x}` }));
    render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={[olcuKaynagi(() => yedi)]} islemler={[]} /></MemoryRouter>);
    const bolge = screen.getByRole('region', { name: 'Göstergeler' });
    expect(within(bolge).getAllByRole('button', { name: /^Ölçü / }).map((b) => b.getAttribute('aria-label')?.split(':')[0])).toEqual(['Ölçü a', 'Ölçü b', 'Ölçü c', 'Ölçü d', 'Ölçü e', 'Ölçü f']);
  });

  it('telefonda isler halkalarin ustunde, atolye en altta; genis ekranda halkalar once gelir (5239)', () => {
    const kaynaklar = [
      olcuKaynagi(() => [olcu()]), isKaynagi('kalite-is', 'Kalite', () => [kalem('k1', 'gecikmis')]), grafik('istasyonlar-makine-grafik', 'Makine haritası'),
    ];
    const sira = () => {
      render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={kaynaklar} islemler={[]} /></MemoryRouter>);
      return bolgeler().filter((b) => b !== 'Makine haritası');
    };
    expect(sira()).toEqual(['Göstergeler', 'Bugün dikkat', 'Canlı atölye']);
    cleanup();

    vi.stubGlobal('matchMedia', (metin: string) => ({ matches: metin === '(max-width: 767px)' }));
    expect(sira()).toEqual(['Bugün dikkat', 'Göstergeler', 'Canlı atölye']);
  });

  it('gecmisi olmayan plansiz olcunun halkasi dolmaz; yuzde olcusu degeriyle dolar', () => {
    render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={[olcuKaynagi(() => [
      olcu({ anahtar: 'makine', ad: 'Çalışan makine', deger: 4, birim: 'makine' }),
      olcu({ anahtar: 'oee', ad: 'OEE', deger: 50, birim: '%' }),
    ])]} islemler={[]} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: /^Çalışan makine/ }).querySelector('.tc-km-halka-dolgu')).toBeNull();
    const yuzde = screen.getByRole('button', { name: /^OEE/ }).querySelector('.tc-km-halka-dolgu');
    const cevre = Number(yuzde?.getAttribute('stroke-dasharray'));
    expect(Number(yuzde?.getAttribute('stroke-dashoffset'))).toBeCloseTo(cevre / 2);
  });

  it('halkaya basinca ayni adli grafik acilir, ikinci basista kapanir', () => {
    const kaynaklar = [
      olcuKaynagi(() => [olcu()]),
      grafik('uretim-grafik', 'Üretim grafiği', { modul: 'uretim' }),
      grafik('uretim-hurda-grafik', 'Hurda grafiği', { modul: 'uretim' }),
    ];
    render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={kaynaklar} islemler={[]} /></MemoryRouter>);
    const halka = screen.getByRole('button', { name: /^Bugün ürettiğim/ });
    fireEvent.click(halka);
    expect(halka.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Bugün ürettiğim: ayrıntı' }).parentElement?.textContent).toContain('Üretim grafiği');
    fireEvent.click(halka);
    expect(screen.queryByRole('heading', { name: 'Bugün ürettiğim: ayrıntı' })).toBeNull();
  });

  it('makine grafigi canli atolyeye gider; isaretli grafikler once, en cok dort grafik; Yonetim panosu baglantisi', () => {
    const kaynaklar = [
      grafik('a-grafik', 'A grafiği'), grafik('b-grafik', 'B grafiği'), grafik('c-grafik', 'C grafiği'),
      grafik('d-grafik', 'D grafiği', { anaSayfada: true }), grafik('istasyonlar-makine-grafik', 'Makine haritası'),
      isKaynagi('plan-is', 'Plan', () => []),
    ];
    render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={kaynaklar} islemler={[]} /></MemoryRouter>);
    expect(within(screen.getByRole('region', { name: 'Canlı atölye' })).getByText('Makine haritası')).toBeTruthy();
    expect(bolgeler().filter((b) => b?.endsWith('grafiği'))).toEqual(['D grafiği', 'A grafiği', 'B grafiği']);
    expect(screen.getByRole('link', { name: /Yönetim panosu/ }).getAttribute('href')).toBe('/pano');
  });

  it('sahnenin kendi temasi ve tema dugmesi yok; uygulamanin temasini izler (4609)', () => {
    const { container } = render(<MemoryRouter><AnaSayfa kartlar={[]} kaynaklar={[isKaynagi('plan-is', 'Plan', () => [])]} islemler={[]} /></MemoryRouter>);
    expect(container.querySelector('.tc-komuta')?.hasAttribute('data-theme')).toBe(false);
    expect(screen.queryByRole('button', { name: /Aydınlık|Karanlık/ })).toBeNull();
  });

  it('eski is, uyari ve ozet bolumleri cizilmez (1594 a); sirket ozeti altta kapali, bolumsuz kart yerinde', () => {
    const kartlar: AnaSayfaKarti[] = [
      ...KARTLAR,
      { anahtar: 'eski-is', sira: 10, bolum: 'is', modul: 'plan', ekran: ekran('Eski iş kartı') },
      { anahtar: 'eski-ozet', sira: 20, bolum: 'ozet', ekran: ekran('Eski özet kartı') },
      { anahtar: 'yonetim-kart', sira: 30, bolum: 'yonetim', ekran: ekran('Yönetim kartı') },
    ];
    const k = isKaynagi('plan-is', 'Plan', () => [kalem('a', 'bugun')], { modul: 'plan' });
    render(<MemoryRouter><AnaSayfa kartlar={kartlar} kaynaklar={[k]} islemler={['pano.sirket-ozeti']} /></MemoryRouter>);
    expect(screen.queryByText('Eski iş kartı')).toBeNull();
    expect(screen.queryByText('Eski özet kartı')).toBeNull();
    const ozet = screen.getByText('Şirket özeti').closest('details');
    expect(ozet?.open).toBe(false);
    expect(ozet?.textContent).toContain('Yönetim kartı');
    expect(screen.getByRole('region', { name: 'Sistem kartı' })).toBeTruthy();
  });

  it('kademeli gecis: kaynagi olmayan modulun is karti eski bolumuyle kalir, kaynagi olaninki duser', () => {
    const kartlar: AnaSayfaKarti[] = [
      { anahtar: 'stok-is', sira: 10, bolum: 'is', modul: 'stok', ekran: ekran('Stok iş kartı') },
      { anahtar: 'plan-eski', sira: 20, bolum: 'uyari', modul: 'plan', ekran: ekran('Plan uyarı kartı') },
    ];
    const k = isKaynagi('plan-is', 'Plan', () => [kalem('a', 'bugun')], { modul: 'plan' });
    render(<MemoryRouter><AnaSayfa kartlar={kartlar} kaynaklar={[k]} islemler={[]} /></MemoryRouter>);
    expect(within(screen.getByRole('region', { name: 'Bana düşen işler' })).getByText('Stok iş kartı')).toBeTruthy();
    expect(screen.queryByText('Plan uyarı kartı')).toBeNull();
  });
});

describe('kiyasYonu', () => {
  it('iyi yon artis ya da azalis olabilir; veri, kiyas ya da yon yoksa notr', () => {
    expect(kiyasYonu(olcu({ deger: 5, kiyas: { etiket: 'dün', deger: 3, iyiYon: 'artis' } }))).toBe('iyi');
    expect(kiyasYonu(olcu({ deger: 5, kiyas: { etiket: 'dün', deger: 3, iyiYon: 'azalis' } }))).toBe('kotu');
    expect(kiyasYonu(olcu({ deger: 2, kiyas: { etiket: 'dün', deger: 3, iyiYon: 'azalis' } }))).toBe('iyi');
    expect(kiyasYonu(olcu({ deger: null, kiyas: { etiket: 'dün', deger: 3, iyiYon: 'artis' } }))).toBe('notr');
    expect(kiyasYonu(olcu({ deger: 5, kiyas: { etiket: 'dün', deger: 3, iyiYon: null } }))).toBe('notr');
    expect(kiyasYonu(olcu({ deger: 3, kiyas: { etiket: 'dün', deger: 3, iyiYon: 'artis' } }))).toBe('notr');
  });
});
