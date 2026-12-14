import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SAYFALAR, type Sayfa } from '#paylasilan/sayfalar.ts';
import type { IkinciMenu } from '../rota/ikinci-menu.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Komut } from '../rota/komutlar.ts';
import type { HizliIs } from '../rota/hizli-isler.ts';
import { CERCEVE_KANALI, CERCEVE_SURUMU } from '../rota/cerceve-iletisi.ts';
import { KOMUT_METNI_BEKLEME_MS, useYalitilmisGorunum } from '../rota/cerceve-gorunumu.ts';
import { useSayfaKomutlari, type SayfaKomutu } from '../rota/sayfa-komutlari.ts';
import { Kabuk } from './Kabuk.tsx';
import { tanitimAdimlari } from './Tanitim.tsx';
import { YalitilmisCerceve } from './YalitilmisCerceve.tsx';

const MENU: IkinciMenu = {
  kok: '/stok',
  baslik: 'Stok Merkezi',
  simge: 'box',
  gruplar: [{ maddeler: [
    { anahtar: 'is', baslik: 'İş kutusu', yol: '/stok', simge: 'dash', islem: 'ornek.oku' },
    { anahtar: 'okut', baslik: 'Okut', yol: '/stok/okut', simge: 'scan', islem: 'ornek.oku' },
  ] }],
};

// Kayıt araması sunucuya gider; burada yalnız sayfa, menü ve komut ölçülür.
const SAYFALAR_ARAMASIZ = SAYFALAR.map((s) => {
  const { aramaUcu: _uc, ...kalan } = s as Sayfa & { aramaUcu?: string };
  return kalan;
}) as readonly Sayfa[];

const KOMUTLAR: readonly Komut[] = [
  { anahtar: 'okut-ac', sira: 10, baslik: 'Etiket okut', aciklama: 'Okut ekranını açar.', sozcukler: ['barkod'], simge: 'scan', yol: '/stok/okut', islem: 'ornek.oku' as Islem },
  { anahtar: 'yazma-ister', sira: 20, baslik: 'Etiket sil', aciklama: 'Yazma işlemi ister.', simge: 'trash', yol: '/stok/okut', islem: 'ornek.yaz' as Islem },
];

function Konum() {
  return <p data-testid="konum">{useLocation().pathname}</p>;
}

function KomutluSayfa({ komutlar }: { komutlar: readonly SayfaKomutu[] }) {
  useSayfaKomutlari('/stok', komutlar);
  return <p>Pano</p>;
}

const sayfaKomutu = (anahtar: string, baslik: string, calistir: () => void): SayfaKomutu => ({
  anahtar, baslik, simge: 'bolt', aciklama: null, sozcukler: [], calistir,
});

function ciz(icerik: React.ReactNode, islemler: string[] = ['ornek.oku'], adres = '/stok', hizliIsler: readonly HizliIs[] = []) {
  return render(
    <MemoryRouter initialEntries={[adres]}>
      <Kabuk sayfalar={SAYFALAR_ARAMASIZ} kullaniciAdi="Deneme Kişi" cikis={() => undefined} islemler={islemler} ikinciMenuler={[MENU]} komutlar={KOMUTLAR} hizliIsler={hizliIsler}>
        <Konum />
        <Routes><Route path="/stok/*" element={icerik} /><Route path="*" element={<p>Başka</p>} /></Routes>
      </Kabuk>
    </MemoryRouter>,
  );
}

const kutu = () => within(screen.getByRole('banner')).getByRole('combobox');
const ac = () => { fireEvent.focus(kutu()); };
const yaz = (metin: string) => { ac(); fireEvent.change(kutu(), { target: { value: metin } }); };
const secenekler = () => screen.queryAllByRole('option').map((o) => o.getAttribute('aria-label'));

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Ctrl K komutları', () => {
  it('bu sayfanın komutları boş sorguda en üstte listelenir; Enter seçili komutu çalıştırır ve paleti kapatır', () => {
    const gunOzeti = vi.fn();
    ciz(<KomutluSayfa komutlar={[sayfaKomutu('gun-ozeti', 'Gün özeti', gunOzeti), sayfaKomutu('geri-al', 'Geri al', () => undefined)]} />);
    ac();
    expect(secenekler()).toEqual(['Gün özeti Bu sayfa', 'Geri al Bu sayfa']);
    expect(kutu().getAttribute('aria-label')).toBe('Sayfa, kayıt ya da komut ara');
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(gunOzeti).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByTestId('konum').textContent).toBe('/stok');
  });

  it('yazınca sayfa komutu, sayfa ve genel komut birlikte süzülür; genel komut ekranını açar (yazma yapmaz)', () => {
    ciz(<KomutluSayfa komutlar={[sayfaKomutu('okut-say', 'Okutulanı say', () => undefined)]} />);
    yaz('okut');
    expect(secenekler()).toEqual(['Okutulanı say Bu sayfa', 'Stok Merkezi › Okut', 'Etiket okut Okut ekranını açar. Komut']);
    yaz('barkod');
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(screen.getByTestId('konum').textContent).toBe('/stok/okut');
  });

  it('reddedilen: işlemi olmayan genel komut görünmez; sayfa kalkınca komutları paletten düşer', () => {
    ciz(<KomutluSayfa komutlar={[sayfaKomutu('gun-ozeti', 'Gün özeti', () => undefined)]} />);
    yaz('etiket');
    expect(secenekler()).toContain('Etiket okut Okut ekranını açar. Komut');
    expect(secenekler().some((s) => s?.startsWith('Etiket sil'))).toBe(false);
    cleanup();
    ciz(<p>Komutsuz</p>, ['ornek.oku'], '/baska');
    ac();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    yaz('gun');
    expect(secenekler()).toEqual([]);
  });

  it('sayfa komutu fareyle seçilince de çalışır', () => {
    const calis = vi.fn();
    ciz(<KomutluSayfa komutlar={[sayfaKomutu('brifing', 'Sabah brifingi', calis)]} />);
    ac();
    act(() => { fireEvent.click(screen.getByRole('option', { name: 'Sabah brifingi Bu sayfa' })); });
    expect(calis).toHaveBeenCalledTimes(1);
  });
});

// Üst çubuktaki Kayıt gir düğmesi kalktı; olaylar paletin "Kayıt gir" grubundadır (4495).
const OLAYLAR: readonly HizliIs[] = [
  { anahtar: 'malzeme-geldi', sira: 1, baslik: 'Malzeme geldi', aciklama: 'Mal kabul', simge: 'truck', yol: '/stok', islem: 'ornek.oku' as Islem },
  { anahtar: 'okut-olay', sira: 2, baslik: 'Okut', aciklama: 'Etiketi okut', simge: 'scan', yol: '/stok/okut', islem: 'ornek.oku' as Islem },
  { anahtar: 'izin-istiyorum', sira: 3, baslik: 'İzin istiyorum', aciklama: 'İzin talebi', simge: 'calendar', yol: '/stok', islem: 'ornek.oku' as Islem },
  { anahtar: 'yazma-olayi', sira: 4, baslik: 'Malzeme iade', aciklama: 'Yazma ister', simge: 'truck', yol: '/stok', islem: 'ornek.yaz' as Islem },
];
const olayAdlari = () => secenekler().filter((s) => s?.endsWith('Kayıt gir'));

describe('Ctrl K: Kayıt gir olayları', () => {
  it('boş sorguda kişinin olayları "Bu sayfa" komutlarının altında listelenir; yetkisi olmayan olay yoktur', () => {
    ciz(<KomutluSayfa komutlar={[sayfaKomutu('gun-ozeti', 'Gün özeti', () => undefined)]} />, ['ornek.oku'], '/stok', OLAYLAR);
    ac();
    expect(kutu().getAttribute('aria-label')).toBe('Ara ya da kayıt gir');
    const liste = secenekler();
    expect(liste[0]).toBe('Gün özeti Bu sayfa');
    expect(olayAdlari()).toEqual(['Malzeme geldi Mal kabul Kayıt gir', 'Okut Etiketi okut Kayıt gir', 'İzin istiyorum İzin talebi Kayıt gir']);
    expect(liste.indexOf('Malzeme geldi Mal kabul Kayıt gir')).toBe(1);
  });

  it('yazınca olaylar başlık ve açıklamayla süzülür; Enter olayın ekranına gider ve paleti kapatır', () => {
    ciz(<p>Pano</p>, ['ornek.oku'], '/stok', OLAYLAR);
    yaz('malzeme');
    expect(olayAdlari()).toEqual(['Malzeme geldi Mal kabul Kayıt gir']);
    yaz('izin');
    expect(olayAdlari()).toEqual(['İzin istiyorum İzin talebi Kayıt gir']);
    yaz('mal kabul');
    expect(olayAdlari()).toEqual(['Malzeme geldi Mal kabul Kayıt gir']);
    yaz('etiketi');
    expect(olayAdlari()).toEqual(['Okut Etiketi okut Kayıt gir']);
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(screen.getByTestId('konum').textContent).toBe('/stok/okut');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('aynı adlı menü maddesi ve olay kendi gruplarında birer kez listelenir', () => {
    ciz(<p>Pano</p>, ['ornek.oku'], '/stok', OLAYLAR);
    yaz('okut');
    const liste = secenekler();
    expect(liste.filter((s) => s === 'Stok Merkezi › Okut')).toHaveLength(1);
    expect(liste.filter((s) => s === 'Okut Etiketi okut Kayıt gir')).toHaveLength(1);
  });

  it('önekli kayıt aramasında olay listelenmez; önek açıklamadaki "<ad>:" metnine de uymaz', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    try {
      // Açıklama "Terminali:" içerir: öneksiz süzme "i:" sözcüğünü burada bulurdu.
      const terminal: HizliIs = { anahtar: 'ise-basliyorum', sira: 5, baslik: 'İşe başlıyorum', aciklama: 'Üretim Terminali: işi başlatın', simge: 'truck', yol: '/stok', islem: 'ornek.oku' as Islem };
      ciz(<p>Pano</p>, ['ornek.oku'], '/stok', [...OLAYLAR, terminal]);
      yaz('terminali:');
      expect(olayAdlari()).toEqual(['İşe başlıyorum Üretim Terminali: işi başlatın Kayıt gir']);
      for (const sorgu of ['i:', 'i:terminali', 'm:', 'e:malzeme']) {
        yaz(sorgu);
        expect(olayAdlari(), sorgu).toEqual([]);
      }
    } finally { vi.unstubAllGlobals(); }
  });

  it('boş sorguda en çok sekiz olay görünür; dokuzuncusu yazınca bulunur', () => {
    const cok: HizliIs[] = Array.from({ length: 9 }, (_, i) => ({
      anahtar: `olay-${i + 1}`, sira: i + 1, baslik: `Olay ${i + 1} oldu`, aciklama: `Açıklama ${i + 1}`, simge: 'truck', yol: '/stok', islem: 'ornek.oku' as Islem,
    }));
    ciz(<p>Pano</p>, ['ornek.oku'], '/stok', cok);
    ac();
    expect(olayAdlari()).toHaveLength(8);
    expect(olayAdlari().some((s) => s?.startsWith('Olay 9 oldu'))).toBe(false);
    yaz('olay 9');
    expect(olayAdlari()).toEqual(['Olay 9 oldu Açıklama 9 Kayıt gir']);
  });

  it('sayfa komutu ve son yeri olmayan kişide boş Ctrl K listeyi açar ve olayları gösterir', () => {
    ciz(<p>Pano</p>, ['ornek.oku'], '/stok', OLAYLAR);
    ac();
    expect(screen.getByRole('listbox', { name: 'Arama sonuçları', hidden: true }).hasAttribute('hidden')).toBe(false);
    expect(kutu().getAttribute('aria-expanded')).toBe('true');
    expect(secenekler()).toEqual(olayAdlari());
    expect(olayAdlari()).toHaveLength(3);
  });

  it('ok tuşu seçimi gruplar arasında sırayla indirir; Esc paleti kapatır, gezinme olmaz', () => {
    ciz(<KomutluSayfa komutlar={[sayfaKomutu('gun-ozeti', 'Gün özeti', () => undefined)]} />, ['ornek.oku'], '/stok', OLAYLAR);
    ac();
    const secili = () => screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')?.getAttribute('aria-label');
    expect(secili()).toBe('Gün özeti Bu sayfa');
    fireEvent.keyDown(kutu(), { key: 'ArrowDown' });
    expect(secili()).toBe('Malzeme geldi Mal kabul Kayıt gir');
    fireEvent.keyDown(kutu(), { key: 'ArrowDown' });
    expect(secili()).toBe('Okut Etiketi okut Kayıt gir');
    fireEvent.keyDown(kutu(), { key: 'Escape' });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByTestId('konum').textContent).toBe('/stok');
  });

  it('eşleşme yokken önizleme kayıt girme ipucunu verir; olaysız kişide etiket eski kalır', () => {
    ciz(<p>Pano</p>, ['ornek.oku'], '/stok', OLAYLAR);
    yaz('zzzz');
    expect(screen.getByLabelText('Önizleme').textContent).toContain('Kayıt girmek için ne olduğunu yazın');
    cleanup();
    ciz(<p>Pano</p>);
    ac();
    expect(kutu().getAttribute('aria-label')).toBe('Sayfa, kayıt ya da komut ara');
    expect(olayAdlari()).toEqual([]);
  });
});

describe('Tanıtım: kayıt girme adımı', () => {
  it('olaylı kişide adım Ctrl K\'yı anlatır; eski "Ne oldu?" düğmesi metni yoktur; olaysız kişide adım yoktur', () => {
    const adim = tanitimAdimlari({ maddeler: [], kisayolVar: true }).find((a) => a.anahtar === 'ne-oldu');
    expect(adim?.baslik).toBe('Kayıt girmek de Ctrl K ile');
    const { container } = render(<MemoryRouter>{adim?.icerik}</MemoryRouter>);
    expect(container.textContent).toContain('Aramaya ne olduğunu yazın');
    expect(container.textContent).not.toContain('düğmesi');
    expect(adim?.baslik).not.toContain('Ne oldu');
    expect(tanitimAdimlari({ maddeler: [], kisayolVar: false }).some((a) => a.anahtar === 'ne-oldu')).toBe(false);
  });
});

describe('Ctrl K: değer alan komutlar (çerçeve önerileri)', () => {
  const BAS = { kanal: CERCEVE_KANALI, surum: CERCEVE_SURUMU } as const;

  function CerceveliSayfa() {
    const gorunumIletisi = useYalitilmisGorunum('/stok', [MENU]);
    return (
      <YalitilmisCerceve
        baslik="Pano"
        sayfa="<!doctype html><html><head></head><body></body></html>"
        iletiGeldi={(veri, yanitla) => { gorunumIletisi(veri, yanitla); }}
      />
    );
  }

  function kur() {
    vi.useFakeTimers();
    ciz(<CerceveliSayfa />);
    const cerceve = (screen.getByTitle('Pano') as HTMLIFrameElement).contentWindow as Window;
    const gonderilen = vi.spyOn(cerceve, 'postMessage').mockImplementation(() => undefined);
    const ilet = (veri: unknown, koken = 'null') => {
      act(() => { window.dispatchEvent(new MessageEvent('message', { data: veri, origin: koken, source: cerceve })); });
    };
    const bekle = () => { act(() => { vi.advanceTimersByTime(KOMUT_METNI_BEKLEME_MS); }); };
    const metinler = () => gonderilen.mock.calls.map(([v]) => v as { tip: string; metin?: string; sira?: number; anahtar?: string });
    return { ilet, bekle, metinler };
  }

  it('izinli: yazım durunca metin çerçeveye gider; son sıranın önerileri "Bu sayfa"da görünür, Enter seçileni çerçeveye yollar', () => {
    const { ilet, bekle, metinler } = kur();
    ilet({ ...BAS, tip: 'komutlar', komutlar: [{ anahtar: 'gun-ozeti', baslik: 'Gün özeti' }] });
    yaz('116');
    yaz('116 o');
    expect(metinler().filter((m) => m.tip === 'komut-metni')).toEqual([]);
    bekle();
    const sorular = metinler().filter((m) => m.tip === 'komut-metni');
    expect(sorular.map((m) => m.metin)).toEqual(['116 o']);
    const sira = sorular[0]!.sira;
    ilet({ ...BAS, tip: 'komut-onerileri', sira: (sira ?? 0) + 1, komutlar: [{ anahtar: 'yanlis', baslik: 'Yanlış sıra' }] });
    ilet({ ...BAS, tip: 'komut-onerileri', sira, komutlar: [{ anahtar: 'sp-116-one-al', baslik: 'SP-116 öne al', aciklama: '434,1 sa -> 376,1 sa' }] });
    expect(secenekler()[0]).toBe('SP-116 öne al 434,1 sa -> 376,1 sa Bu sayfa');
    expect(secenekler()).not.toContain('Yanlış sıra Bu sayfa');
    fireEvent.keyDown(kutu(), { key: 'Enter' });
    expect(metinler().at(-1)).toEqual({ ...BAS, tip: 'komut-calistir', anahtar: 'sp-116-one-al' });
  });

  it('reddedilen: yeni harf eski öneriyi siler; komut bildirmemiş çerçeveye metin gitmez; palet kapanınca öneri kalmaz', () => {
    const { ilet, bekle, metinler } = kur();
    yaz('116');
    bekle();
    expect(metinler().filter((m) => m.tip === 'komut-metni')).toEqual([]);
    ilet({ ...BAS, tip: 'komutlar', komutlar: [{ anahtar: 'gun-ozeti', baslik: 'Gün özeti' }] });
    bekle();
    const sira = metinler().filter((m) => m.tip === 'komut-metni').at(-1)?.sira;
    ilet({ ...BAS, tip: 'komut-onerileri', sira, komutlar: [{ anahtar: 'sp-116-one-al', baslik: 'SP-116 öne al' }] });
    expect(secenekler()).toContain('SP-116 öne al Bu sayfa');
    yaz('117');
    expect(secenekler()).not.toContain('SP-116 öne al Bu sayfa');
    ilet({ ...BAS, tip: 'komut-onerileri', sira, komutlar: [{ anahtar: 'sp-116-one-al', baslik: 'SP-116 öne al' }] });
    expect(secenekler()).not.toContain('SP-116 öne al Bu sayfa');
    fireEvent.keyDown(kutu(), { key: 'Escape' });
    ac();
    expect(secenekler()).toEqual(['Gün özeti Bu sayfa']);
  });
});
