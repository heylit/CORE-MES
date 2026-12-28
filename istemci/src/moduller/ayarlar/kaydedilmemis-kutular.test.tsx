import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { Ayar, YedeklerCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { BelgeSablonlariCevabi, BelgeSablonu } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import type { MesaiDisiCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { BildirimYonetimi } from './BildirimYonetimi.tsx';
import { SistemAyarlari } from './SistemAyarlari.tsx';

// Kart 4970 AYR-1: yazılanı Kaydet'le giden her kutu, sekmesinden ayrılırken adıyla sorulur.
const METIN: Ayar = { anahtar: 'kabuk.kurum-adi', baslik: 'Deneme metni', aciklama: 'A', tur: 'metin', deger: 'eski', enUzun: 50 };
const LOGO: Ayar = { anahtar: 'logo.kdv-orani', baslik: 'Deneme Logo ayarı', aciklama: 'A', tur: 'metin', deger: 'eski', enUzun: 50 };
const EPOSTA: Ayar = { anahtar: 'bildirim.eposta-deneme', baslik: 'Deneme gönderen', aciklama: 'A', tur: 'metin', deger: 'eski', enUzun: 50 };
const NUMARA: Ayar = { anahtar: 'deneme.no', baslik: 'Deneme no', aciklama: 'A', tur: 'numara', deger: 'ORN-{SAYAC:3}', alanlar: [] };
const LSV2: Ayar = { anahtar: 'tezgah-baglantisi.lsv2-makineleri', baslik: 'Heidenhain makineleri', aciklama: 'A', tur: 'metin', deger: '', enUzun: 500, bosOlabilir: true, bicim: 'lsv2-makineleri' };
const MESAI: MesaiDisiCevabi = { kip: 'kaydet', pencere: '07:00-19:00', muafRoller: [], roller: [] };
const sablon = (tur: BelgeSablonu['tur']): BelgeSablonu => ({ tur, konu: 'Deneme konusu', metin: 'Deneme metni', cc: ['a@ornek.local', 'b@ornek.local'], ekler: [], surum: null });
const YEDEKLER = {
  durum: 'acik', dizin: 'D:\\ORN-YEDEK', kaynak: 'ortam', saat: 2, saklamaGun: 14, enAzKalan: 3, suruyor: null, sonHata: null, yedekler: [],
  alan: { sonBoyut: 1024, adet: 15, gereken: 15360, mevcut: 1024, bosYer: 1024 ** 3, yetmiyor: false }, dosyaDeposu: { bayt: 1024, sinir: 1024 ** 3, uyari: false },
  pgSurumu: { sunucu: 18, sunucuMetni: 'PostgreSQL 18.1', pgDump: 18, pgDumpYolu: 'pg_dump', uyumlu: true, ileti: null },
} satisfies YedeklerCevabi;
const CEVAPLAR: Record<string, unknown> = {
  '/ayarlar': { ayarlar: [METIN, LOGO, EPOSTA, NUMARA, LSV2] }, '/kurum-logosu': { logo: null }, '/guvenlik/mesai-disi': MESAI, '/firma-kodlari': { firmaKodlari: [] },
  '/yedekler': YEDEKLER, '/bildirimler/eposta/belge-sablonlari': { sablonlar: [sablon('teklif-talebi'), sablon('siparis-emri')], alanAdlari: ['ornek.local'] } satisfies BelgeSablonlariCevabi,
};
const ISLEMLER: Islem[] = ['ayarlar.yaz', 'ayarlar.yedek-indir', 'guvenlik.oku', 'guvenlik.yonet', 'bildirim.eposta-yonet'];

function ac(adres: string, ekran: ReactElement) {
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const cevap = CEVAPLAR[a.replace('/api', '')];
    return new Response(JSON.stringify(cevap ?? { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }), { status: cevap === undefined ? 404 : 200 });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Koruma sayfanın yolunu tarayıcı adresinden okur; aynı sayfada kalan geçiş ancak böyle gerçekteki gibi denenir.
  window.history.replaceState(null, '', adres);
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler: ISLEMLER });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici>
      <MemoryRouter initialEntries={[adres]}><Link to="?sekme=olaylar">Aynı sayfanın başka sekmesi</Link>{ekran}</MemoryRouter>
    </BildirimSaglayici></QueryClientProvider>,
  );
}

const soru = () => screen.queryByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' });
const bolumeGec = (ad: string) => { fireEvent.click(within(screen.getByRole('navigation', { name: 'Ayar bölümleri' })).getByRole('button', { name: ad })); };
const maddeyeGec = (ad: string) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const yaz = async (kutu: string | RegExp, deger: string) => { fireEvent.change(await screen.findByLabelText(kutu), { target: { value: deger } }); };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('Sistem Ayarları: Kaydet isteyen her kutu ayrılırken sorulur', () => {
  const KUTULAR: readonly { ad: string; yer: string; degistir: () => Promise<void>; yazan: string }[] = [
    { ad: 'metin satırı', yer: 'ayar=kabuk.kurum-adi', degistir: () => yaz('Deneme metni', 'yeni'), yazan: 'Deneme metni' },
    { ad: 'mesai dışı kart', yer: 'bolum=yetki&konu=mesai', degistir: async () => { fireEvent.click(await screen.findByRole('radio', { name: 'Engelle' })); }, yazan: 'Mesai dışı kullanım' },
    { ad: 'makine listesi', yer: 'bolum=baglanti&konu=tezgah', degistir: async () => { fireEvent.click(await screen.findByRole('button', { name: 'Makine ekle' })); await yaz('Makine kodu', 'ORN-1'); }, yazan: 'Heidenhain makineleri' },
    { ad: 'numara kalıbı', yer: 'sekme=numara', degistir: () => yaz('Deneme no kalıbı', 'ORN2-{SAYAC:3}'), yazan: 'Deneme no' },
    { ad: 'firma kodu formu', yer: 'sekme=firma', degistir: async () => { fireEvent.click(await screen.findByText('Firma kodu ekle')); await yaz(/^Ad/, 'ORN'); }, yazan: 'Yeni firma kodu' },
    { ad: 'yedek klasörü', yer: 'sekme=yedek', degistir: () => yaz('Yedek klasörü', 'E:\\ORN'), yazan: 'Yedek klasörü' },
  ];
  it.each(KUTULAR)('$ad', async ({ yer, degistir, yazan }) => {
    ac(`/ayarlar?${yer}`, <SistemAyarlari ekranlar={[]} />);
    await degistir();
    bolumeGec('Onaylar');
    expect(soru()?.textContent).toContain(`Kaydedilmedi: ${yazan}.`);
  });

  it('bir bağlantının bölümünden ötekine geçerken de sorar', async () => {
    ac('/ayarlar?bolum=logo', <SistemAyarlari ekranlar={[]} />);
    await yaz('Deneme Logo ayarı', 'yeni');
    bolumeGec('SmartES');
    expect(soru()?.textContent).toContain('Kaydedilmedi: Deneme Logo ayarı.');
  });

  it('dokunulmayan yedek klasörü ve yalnız boşluğu değişen CC sorulmaz', async () => {
    ac('/ayarlar?sekme=yedek', <SistemAyarlari ekranlar={[]} />);
    await screen.findByLabelText('Yedek klasörü');
    bolumeGec('Onaylar');
    expect(soru()).toBeNull();
    cleanup();
    ac('/bildirim-merkezi/yonetim?sekme=belge', <BildirimYonetimi />);
    await yaz('Varsayılan CC', 'a@ornek.local,b@ornek.local');
    maddeyeGec('Sunucu');
    expect(soru()).toBeNull();
    expect(screen.getByRole('button', { name: 'Sunucu' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('E-posta ayarları: belge şablonu', () => {
  const sablonuAc = async () => {
    ac('/bildirim-merkezi/yonetim?sekme=belge', <BildirimYonetimi />);
    await screen.findByRole('group', { name: 'Teklif talebi şablonu' });
  };

  it.each(['Konu', 'Metin', 'Varsayılan CC'])('%s değişince ayar maddesi, dar ekrandaki seçim, belge türü ve sayfanın kendi adresi sorar', async (kutu) => {
    await sablonuAc();
    await yaz(kutu, 'yeni');
    for (const git of [
      () => { maddeyeGec('Sunucu'); },
      () => { fireEvent.change(screen.getByLabelText('Ayar'), { target: { value: 'olaylar' } }); },
      () => { fireEvent.click(screen.getByRole('button', { name: 'Sipariş emri' })); },
      () => { fireEvent.click(screen.getByRole('link', { name: 'Aynı sayfanın başka sekmesi' })); },
    ]) {
      git();
      expect(soru()?.textContent).toContain('Kaydedilmedi: Teklif talebi şablonu.');
      fireEvent.click(screen.getByRole('button', { name: 'Burada kal' }));
    }
    expect((screen.getByLabelText(kutu) as HTMLInputElement).value).toBe('yeni');
  });
});
