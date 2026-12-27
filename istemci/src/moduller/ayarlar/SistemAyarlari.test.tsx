import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Ayar, AyarlarCevabi, KarsilamaCevabi, NumaraSayaclariCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { KatalogKodSiralariCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { EpostaDurumuCevabi } from '#paylasilan/sozlesme/bildirim-eposta.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { PostaHesaplariCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { sayiCoz } from './AyarSatiri.tsx';
import { EpostaSayfasi } from './EpostaAyarlari.tsx';
import { onizlemeAniCoz } from './KarsilamaOnizleSatiri.tsx';
import { BaglantiAyarlari, SistemAyarlari } from './SistemAyarlari.tsx';
import { numaraOnizlemesi, siradakiNumara } from './NumaraKurallari.tsx';

// Sunucunun gerçek cevap biçimi; başlık ve açıklama deneme metnidir.
const DORT_GOZ: Ayar = { anahtar: 'malzemeler.dort-goz', baslik: 'Deneme dört göz', aciklama: 'Dört göz açıklaması', tur: 'boolean', deger: true };
const OTEKI: Ayar = { anahtar: 'satin-alma.dort-goz', baslik: 'Deneme öteki', aciklama: 'Öteki açıklaması', tur: 'boolean', deger: false };
// Sunucunun gerçek cevabı: işlemi olmayan kullanıcının isteği.
const YETKI_YOK = { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' } satisfies HataGovdesi;

// Karşılama kapalı ve gün notu yok: önizleme yine de kaydedilmiş metinle çizilmelidir.
const KARSILAMA_KAPALI = { acik: false, metin: 'Deneme karşılama', geceMetni: 'Deneme gece', gunduzBaslangic: 6, geceBaslangic: 6, sozAcik: false, gunNotuAcik: false, ramazanBayrami: null, kurbanBayrami: null } satisfies KarsilamaCevabi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Kurulum {
  liste?: () => Response;
  ek?: Readonly<Record<string, unknown>>;
  yazma?: (yol: string, govde: { deger: Ayar['deger'] }) => Response | Promise<Response>;
}

function sunucuKur({ liste, yazma, ek }: Kurulum = {}) {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek: { method?: string; body?: string } = {}) => {
    const yol = adres.replace('/api', '');
    const govde = secenek.body === undefined ? undefined : JSON.parse(secenek.body);
    istekler.push({ yontem: secenek.method ?? 'GET', yol, govde });
    if (yol === '/ayarlar') return liste ? liste() : json(200, { ayarlar: [DORT_GOZ, OTEKI] } satisfies AyarlarCevabi);
    if (yol === '/kapali-sayfalar') return json(200, { kapali: [] });
    if (yol === '/kurum-logosu') return json(200, { logo: null });
    if (yol === '/karsilama') return json(200, KARSILAMA_KAPALI);
    if (ek?.[yol] !== undefined && (secenek.method ?? 'GET') === 'GET') return json(200, ek[yol]);
    if (yazma && secenek.method === 'POST') return yazma(yol, govde);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

// Oturum, uygulamada olduğu gibi ekran açılmadan önce bellidir (kabuk girişten sonra çizer). Denenen ayarın yeri adresle seçilir.
const YAZAR: Islem[] = ['ayarlar.yaz'];
const ONAYLAR = '/ayarlar?bolum=onay';
function ac({ ekranlar = [], islemler = YAZAR, adres = ONAYLAR, ekran }: { ekranlar?: readonly AyarEkrani[]; islemler?: Islem[]; adres?: string; ekran?: React.ReactNode } = {}) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler });
  return render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter initialEntries={[adres]}>{ekran ?? <SistemAyarlari ekranlar={ekranlar} />}</MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}
const konular = () => [...document.querySelectorAll('.tc-ayd-konu-baslik span[id]')].map((b) => b.textContent);
const bolumler = () => within(screen.getByRole('navigation', { name: 'Ayar bölümleri' })).getAllByRole('button').map((d) => d.textContent);
const bolumAc = (ad: string) => { fireEvent.click(within(screen.getByRole('navigation', { name: 'Ayar bölümleri' })).getByRole('button', { name: ad })); };
const konuAc = (ad: RegExp) => { fireEvent.click(within(document.querySelector<HTMLElement>('.tc-ayd-icerik')!).getByRole('button', { name: ad, expanded: false })); };

const anahtar = (ayar: Ayar) => screen.findByRole('switch', { name: ayar.baslik });
const acikMi = (oge: HTMLElement): boolean => oge.getAttribute('aria-checked') === 'true';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sistem Ayarları', () => {
  it('eski ?sekme=onay bağlantısı Onaylar bölümünü açar; bilinmeyen ad ilk bölümü açar ve bunu söyler', async () => {
    sunucuKur();
    ac({ adres: '/ayarlar?sekme=onay' });
    expect(await screen.findByRole('region', { name: 'Onaylar' })).toBeTruthy();
    expect(screen.queryByText(/Adresteki ayar yeri bulunamadı/)).toBeNull();
    cleanup();
    ac({ adres: '/ayarlar?sekme=yok' });
    expect(await screen.findByRole('region', { name: 'Firma ve görünüm' })).toBeTruthy();
    expect(screen.getByText(/Adresteki ayar yeri bulunamadı/)).toBeTruthy();
  });

  it('her ayarı başlığı, açıklaması ve sunucudaki değeriyle listeler; açıklama anahtara bağlıdır', async () => {
    sunucuKur();
    ac();
    const dortGoz = await anahtar(DORT_GOZ);
    const oteki = await anahtar(OTEKI);
    expect(acikMi(dortGoz)).toBe(true);
    expect(acikMi(oteki)).toBe(false);
    const satirlar = within(screen.getByRole('list', { name: 'Dört göz kuralı' })).getAllByRole('listitem');
    expect(satirlar.map((s) => within(s).getByRole('switch').getAttribute('aria-label'))).toEqual([DORT_GOZ.baslik, OTEKI.baslik]);
    expect(within(satirlar[0] as HTMLElement).getByText(DORT_GOZ.aciklama).id).toBe(dortGoz.getAttribute('aria-describedby'));
    expect(within(satirlar[1] as HTMLElement).getByText(OTEKI.baslik)).toBeTruthy();
    expect(within(satirlar[1] as HTMLElement).getByText(OTEKI.aciklama)).toBeTruthy();
  });

  it('3168: değiştiren ekranı bildirilen ayar salt okunur; seçeneğin adı ve değiştirilen ekran yazılır, düğmesi yoktur', async () => {
    const raf: Ayar = {
      anahtar: 'atolye.raf-kodlama', baslik: 'Deneme raf kodlama', aciklama: 'Raf açıklaması.', tur: 'secim', deger: 'duz-sayi',
      secenekler: [{ deger: 'duz-sayi', etiket: 'Deneme sıra numarası' }, { deger: 'bolme-kat-goz', etiket: 'Deneme bölme' }], degistirenEkran: 'Stok > Ayarlar',
    };
    sunucuKur({ liste: () => json(200, { ayarlar: [raf] } satisfies AyarlarCevabi) });
    ac({ adres: '/ayarlar?ayar=atolye.raf-kodlama' });
    const satir = (await screen.findByText(raf.baslik)).closest('li') as HTMLElement;
    expect(within(satir).getByText('Değiştirmek için: Stok > Ayarlar.')).toBeTruthy();
    expect(within(satir).getByText('Deneme sıra numarası')).toBeTruthy();
    expect(within(satir).queryByRole('combobox')).toBeNull();
    expect(within(satir).queryByRole('button')).toBeNull();
  });

  it('4952: emirsiz yürürlük ayarları Onaylar bölümünde kendi konusundadır; değer anlamları bir kez yazar, seçim ayarın komutuna gider', async () => {
    const resim: Ayar = {
      anahtar: 'degisiklik-yonetimi.yururluk-teknik-resim', baslik: 'Deneme teknik resim', aciklama: 'Resim açıklaması', tur: 'secim', deger: 'durdur',
      secenekler: [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'uyar', etiket: 'Uyarır' }, { deger: 'gec', etiket: 'Geçer' }],
    };
    const istekler = sunucuKur({ liste: () => json(200, { ayarlar: [DORT_GOZ, resim] } satisfies AyarlarCevabi), yazma: (_yol, govde) => json(200, { ...resim, deger: govde.deger as string } as Ayar) });
    ac({ adres: '/ayarlar?bolum=onay&konu=yururluk' });
    const kutu = await screen.findByRole('combobox', { name: resim.baslik }) as HTMLSelectElement;
    expect(screen.getAllByText(/^Durdurur: önce değişiklik emri ister/)).toHaveLength(1);
    expect(kutu.value).toBe('durdur');
    fireEvent.change(kutu, { target: { value: 'uyar' } });
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.find((i) => i.yontem === 'POST')).toEqual({ yontem: 'POST', yol: '/ayarlar/degisiklik-yonetimi.yururluk-teknik-resim/degistir', govde: { deger: 'uyar', beklenen: 'durdur' } });
  });

  it('4119: boş metinli salt okunur ayar "Boş" yazar', async () => {
    const vpn: Ayar = { anahtar: 'guvenlik.vpn-adres-araligi', baslik: 'Deneme VPN aralığı', aciklama: 'VPN açıklaması.', tur: 'metin', deger: '', enUzun: 500, degistirenEkran: 'güvenlik yöneticisi yetkisi gerekir' };
    sunucuKur({ liste: () => json(200, { ayarlar: [vpn] } satisfies AyarlarCevabi) });
    ac({ islemler: ['ayarlar.yaz', 'guvenlik.yonet'], adres: '/ayarlar?ayar=guvenlik.vpn-adres-araligi' });
    const satir = (await screen.findByText(vpn.baslik)).closest('li') as HTMLElement;
    expect(within(satir).getByText('Boş')).toBeTruthy();
    expect(within(satir).queryByRole('textbox')).toBeNull();
  });

  it('anahtara dokununca yeni değer o ayarın komutuna gider; sunucunun cevabıyla anahtar döner ve bildirim çıkar', async () => {
    const istekler = sunucuKur({ yazma: (_yol, govde) => json(200, { ...DORT_GOZ, deger: govde.deger as boolean } satisfies Ayar) });
    ac();
    const dortGoz = await anahtar(DORT_GOZ);
    fireEvent.click(dortGoz);
    await waitFor(() => expect(acikMi(dortGoz)).toBe(false));
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([
      { yontem: 'POST', yol: '/ayarlar/malzemeler.dort-goz/degistir', govde: { deger: false, beklenen: true } },
    ]);
    // Başarı bildirimi durum olarak duyurulur, uyarı olarak değil; metni ekrana aittir.
    expect(((await screen.findByRole('status')).textContent ?? '').trim()).not.toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
    // Öteki ayar yerinde kalır.
    expect(acikMi(await anahtar(OTEKI))).toBe(false);
  });

  it('3397: e-posta gönderimini açmak önce onay penceresi açar; komut onaydan sonra gider', async () => {
    const ACKAPA: Ayar = { anahtar: 'bildirim.eposta', baslik: 'E-posta gönderimi', aciklama: 'Deneme açıklaması', tur: 'boolean', deger: false };
    const DURUM = {
      ortam: 'hazir', ayarAcik: false, kip: 'dis-servis', adres: 'smtp.ornek-servis.com:587', guvenlik: 'starttls', alanAdlari: ['ornek.local'],
      gonderen: 'mes@ornek.local', kuyrukta: 3, son24Gonderilen: 0, son24Hata: 0, epostasizKisi: 0, sonGonderim: null,
    } satisfies EpostaDurumuCevabi;
    const istekler = sunucuKur({
      liste: () => json(200, { ayarlar: [ACKAPA] } satisfies AyarlarCevabi),
      ek: { '/bildirimler/eposta/durum': DURUM },
      yazma: (_yol, govde) => json(200, { ...ACKAPA, deger: govde.deger as boolean } satisfies Ayar),
    });
    // 3405-4 a: aynı ayar Bildirim Merkezi > Ayarlar > E-posta'da da durur; onay orada da aynıdır.
    ac({ islemler: ['ayarlar.yaz', 'bildirim.eposta-yonet'], ekran: <EpostaSayfasi bolum="sunucu" /> });
    fireEvent.click(await anahtar(ACKAPA));
    const pencere = await screen.findByRole('dialog');
    expect(pencere.textContent).toContain('kuyruktaki 3 e-posta Dış posta servisi üzerinden hemen gidecek');
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([
      { yontem: 'POST', yol: '/ayarlar/bildirim.eposta/degistir', govde: { deger: true, beklenen: false } },
    ]));
  });

  it('4444: E-posta konusu Bildirim Merkezi bağlantısıyla birlikte kişilerin posta hesapları listesini gösterir; parola buradan girilir', async () => {
    const HESAPLAR = {
      hesaplar: [{ kisiId: 4, ad: 'Örnek Satınalma', adres: 'ornek.satinalma@ornek.local', kayitli: false, sonGonderim: null, sonHata: null }],
      ozellik: { acik: true, neden: null },
    } satisfies PostaHesaplariCevabi;
    sunucuKur({ ek: { '/bildirimler/eposta/hesaplar': HESAPLAR } });
    ac({ islemler: ['bildirim.eposta-yonet'], adres: '/ayarlar?sekme=eposta' });
    expect((await screen.findByRole('link', { name: /Bildirim Merkezi › E-posta$/ })).getAttribute('href')).toBe('/bildirim-merkezi/yonetim?sekme=eposta');
    const tablo = await screen.findByRole('table', { name: 'E-posta hesapları' });
    const satir = within(tablo).getByText('Örnek Satınalma').closest('tr');
    expect(satir && within(satir).getByRole('button', { name: 'Parola gir' })).toBeTruthy();
    cleanup();
    sunucuKur({ ek: { '/bildirimler/eposta/hesaplar': HESAPLAR } });
    ac({ adres: '/ayarlar?sekme=eposta' });
    await screen.findByRole('region', { name: 'Cihazlar ve e-posta' });
    expect(screen.queryByRole('table', { name: 'E-posta hesapları' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Bildirim Merkezi/ })).toBeNull();
  });

  it('başka yönetici arada değiştirdiyse sunucunun 409 iletisi uyarı olarak çıkar ve liste yeniden okunur', async () => {
    let okuma = 0;
    const istekler = sunucuKur({
      liste: () => {
        okuma += 1;
        return json(200, { ayarlar: [okuma === 1 ? DORT_GOZ : { ...DORT_GOZ, deger: false }, OTEKI] } satisfies AyarlarCevabi);
      },
      yazma: () => json(409, { kod: 'CAKISMA', mesaj: 'Bu kayıt siz açtıktan sonra değiştirildi.', ayrinti: { neden: 'eski-surum' } }),
    });
    ac();
    const dortGoz = await anahtar(DORT_GOZ);
    fireEvent.click(dortGoz);
    expect(((await screen.findByRole('alert')).textContent ?? '')).toMatch(/siz açtıktan sonra değiştirildi/);
    await waitFor(() => expect(acikMi(dortGoz)).toBe(false));
    expect(istekler.filter((i) => i.yontem === 'GET' && i.yol === '/ayarlar')).toHaveLength(2);
  });

  it('kayıtlı değeri okunamayan ayar işaretli gelir, öteki ayarlar çalışır; seçilen değer kaydedilince anahtar geri gelir', async () => {
    const bozuk: Ayar = { ...DORT_GOZ, gecersiz: true, deger: null };
    const istekler = sunucuKur({
      liste: () => json(200, { ayarlar: [bozuk, OTEKI] } satisfies AyarlarCevabi),
      yazma: (_yol, govde) => json(200, { ...DORT_GOZ, deger: govde.deger as boolean } satisfies Ayar),
    });
    ac();
    // Karşı örnek: işaretsiz ayar anahtarıyla gelir, uyarı taşımaz.
    expect(acikMi(await anahtar(OTEKI))).toBe(false);
    const satir = within(screen.getByRole('list', { name: 'Dört göz kuralı' })).getAllByRole('listitem')[0] as HTMLElement;
    expect(within(satir).getByText(/Kayıtlı değer okunamıyor/)).toBeTruthy();
    expect(within(satir).queryByRole('switch')).toBeNull();
    expect(screen.getAllByText(/Kayıtlı değer okunamıyor/)).toHaveLength(1);

    fireEvent.click(within(satir).getByRole('button', { name: 'Kapalı kaydet' }));
    const dortGoz = await anahtar(DORT_GOZ);
    expect(acikMi(dortGoz)).toBe(false);
    expect(screen.queryByText(/Kayıtlı değer okunamıyor/)).toBeNull();
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([
      { yontem: 'POST', yol: '/ayarlar/malzemeler.dort-goz/degistir', govde: { deger: false, beklenen: null } },
    ]);
  });

  it('kayıt sürerken anahtarlar kilitlenir ve değer sunucu cevap verene kadar değişmez', async () => {
    let birak: (cevap: Response) => void = () => undefined;
    sunucuKur({ yazma: () => new Promise<Response>((coz) => { birak = coz; }) });
    ac();
    const dortGoz = await anahtar(DORT_GOZ) as HTMLButtonElement;
    expect(dortGoz.disabled).toBe(false);
    fireEvent.click(dortGoz);
    await waitFor(() => expect(dortGoz.disabled).toBe(true));
    expect(acikMi(dortGoz)).toBe(true);
    birak(json(200, { ...DORT_GOZ, deger: false } satisfies Ayar));
    await waitFor(() => expect(acikMi(dortGoz)).toBe(false));
    expect(dortGoz.disabled).toBe(false);
  });

  it('kayıt reddedilirse sunucunun iletisi bildirilir ve anahtar eski değerinde kalır; sunucuya ulaşılamazsa ekranın iletisi', async () => {
    sunucuKur({ yazma: () => json(403, YETKI_YOK) });
    ac();
    fireEvent.click(await anahtar(DORT_GOZ));
    expect((await screen.findByRole('alert')).textContent).toContain(YETKI_YOK.mesaj);
    expect(acikMi(await anahtar(DORT_GOZ))).toBe(true);
    cleanup();

    sunucuKur({ yazma: () => { throw new TypeError('Failed to fetch'); } });
    ac();
    fireEvent.click(await anahtar(DORT_GOZ));
    const bildirim = await screen.findByRole('alert');
    // Ekranın kendi iletisi: boş değildir, tarayıcının hata metni ya da başka bir cevabın iletisi değildir.
    expect((bildirim.textContent ?? '').trim()).not.toBe('');
    expect(bildirim.textContent).not.toContain('Failed to fetch');
    expect(bildirim.textContent).not.toContain(YETKI_YOK.mesaj);
    expect(acikMi(await anahtar(DORT_GOZ))).toBe(true);
  });

  it('liste alınamazsa sunucunun iletisi gösterilir, anahtar çizilmez; yeniden deneme listeyi getirir', async () => {
    let izinli = false;
    sunucuKur({ liste: () => (izinli ? json(200, { ayarlar: [DORT_GOZ] } satisfies AyarlarCevabi) : json(403, YETKI_YOK)) });
    ac();
    expect((await screen.findByRole('alert')).textContent).toContain(YETKI_YOK.mesaj);
    expect(screen.queryByRole('list', { name: 'Dört göz kuralı' })).toBeNull();
    expect(screen.queryByRole('switch', { name: DORT_GOZ.baslik })).toBeNull();
    izinli = true;
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    expect(acikMi(await anahtar(DORT_GOZ))).toBe(true);
  });

  describe('sayı ayarı', () => {
    const KDV: Ayar = { anahtar: 'logo.kdv-orani', baslik: 'Deneme KDV', aciklama: 'KDV açıklaması', tur: 'sayi', deger: null, enAz: 0, enCok: 100, ondalik: 2 };
    const kutu = () => screen.findByRole('textbox', { name: KDV.baslik });
    const kaydet = () => within(screen.getByRole('textbox', { name: KDV.baslik }).closest('form') as HTMLElement).getByRole('button', { name: 'Kaydet' });
    const kaydetYok = () => within(screen.getByRole('textbox', { name: KDV.baslik }).closest('form') as HTMLElement).queryByRole('button', { name: 'Kaydet' }) === null;

    it('boş değer boş kutuyla görünür; virgüllü değer sayı olarak gider, sunucunun değeri kutuda kalır', async () => {
      const istekler = sunucuKur({
        liste: () => json(200, { ayarlar: [DORT_GOZ, KDV] } satisfies AyarlarCevabi),
        yazma: (_yol, govde) => json(200, { ...KDV, deger: govde.deger as number | null } satisfies Ayar),
      });
      ac({ adres: '/ayarlar?bolum=logo' });
      expect((await kutu() as HTMLInputElement).value).toBe('');
      expect(kaydetYok()).toBe(true);
      fireEvent.change(await kutu(), { target: { value: '18,5' } });
      fireEvent.click(kaydet());
      await screen.findByText('Ayar kaydedildi.');
      expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([{ yontem: 'POST', yol: '/ayarlar/logo.kdv-orani/degistir', govde: { deger: 18.5, beklenen: null } }]);
      expect((await kutu() as HTMLInputElement).value).toBe('18,5');
      expect(kaydetYok()).toBe(true);
    });

    it('kutuyu boşaltmak değeri null yapar; sayı olmayan metin gönderilmez ve uyarı çıkar; sunucunun reddi bildirilir', async () => {
      const istekler = sunucuKur({
        liste: () => json(200, { ayarlar: [{ ...KDV, deger: 20 }] } satisfies AyarlarCevabi),
        yazma: (_yol, govde) => (govde.deger === null
          ? json(200, { ...KDV, deger: null } satisfies Ayar)
          : json(400, { kod: 'DOGRULAMA', mesaj: 'Deneme reddi.', alan: 'deger' } satisfies HataGovdesi)),
      });
      ac({ adres: '/ayarlar?bolum=logo' });
      expect((await kutu() as HTMLInputElement).value).toBe('20');
      fireEvent.change(await kutu(), { target: { value: 'yirmi' } });
      expect(screen.getByText('Sayı girin ya da boş bırakın.')).toBeTruthy();
      expect((kaydet() as HTMLButtonElement).disabled).toBe(true);
      fireEvent.change(await kutu(), { target: { value: '50' } });
      fireEvent.click(kaydet());
      expect((await screen.findAllByRole('alert')).some((u) => u.textContent?.includes('Deneme reddi.'))).toBe(true);
      fireEvent.change(await kutu(), { target: { value: ' ' } });
      fireEvent.click(kaydet());
      await screen.findByText('Ayar kaydedildi.');
      expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{ deger: 50, beklenen: 20 }, { deger: null, beklenen: 20 }]);
    });

    it('kayıtlı değeri okunamayan sayı ayarı işaretli gelir; boş kutu da kaydedilebilir ve işaret kalkar', async () => {
      const istekler = sunucuKur({
        liste: () => json(200, { ayarlar: [{ ...KDV, gecersiz: true }] } satisfies AyarlarCevabi),
        yazma: (_yol, govde) => json(200, { ...KDV, deger: govde.deger as number | null } satisfies Ayar),
      });
      ac({ adres: '/ayarlar?bolum=logo' });
      expect((await kutu() as HTMLInputElement).value).toBe('');
      expect(screen.getByText(/Kayıtlı değer okunamıyor/)).toBeTruthy();
      // Karşı örnek ("boş değer boş kutuyla görünür" testi): işaretsiz boş ayarda düğme yoktur.
      expect((kaydet() as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(kaydet());
      await screen.findByText('Ayar kaydedildi.');
      expect(screen.queryByText(/Kayıtlı değer okunamıyor/)).toBeNull();
      expect(kaydetYok()).toBe(true);
      expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{ deger: null, beklenen: null }]);
    });

    it('metin çözümü: boş null, virgül ve nokta ondalık, başka her şey hata', () => {
      expect(sayiCoz('')).toEqual({ deger: null });
      expect(sayiCoz(' 7 ')).toEqual({ deger: 7 });
      expect(sayiCoz('0,25')).toEqual({ deger: 0.25 });
      expect(sayiCoz('-1.5')).toEqual({ deger: -1.5 });
      for (const kotu of ['1,2,3', '1e3', 'abc', '1.', ',5', '0x10']) expect('hata' in sayiCoz(kotu)).toBe(true);
    });
  });

  describe('kişi ayarı (4676)', () => {
    const KISI: Ayar = { anahtar: 'smartes.eslenmemis-kisi', baslik: 'Deneme kişi ayarı', aciklama: 'A', tur: 'sayi', bicim: 'kisi', deger: null, enAz: 1, enCok: 1000, ondalik: 0 };
    const KISILER = { kisiler: [{ id: 5, ad: 'Deneme Etkin', aktif: true }, { id: 6, ad: 'Deneme Pasif', aktif: false }] };
    const kutu = async () => {
      const k = await screen.findByRole('combobox', { name: KISI.baslik }) as HTMLSelectElement;
      await waitFor(() => { expect(k.disabled).toBe(false); });
      return k;
    };
    const secenekler = (k: HTMLSelectElement) => [...k.options].map((o) => o.textContent);

    it('yalnız etkin kişi seçilir ve hemen kaydedilir; "Seçilmedi" ayarı boşaltır; sunucunun reddi bildirilir', async () => {
      let red = false;
      const istekler = sunucuKur({
        liste: () => json(200, { ayarlar: [KISI] } satisfies AyarlarCevabi), ek: { '/kisi-secenekleri': KISILER },
        yazma: (_yol, govde) => (red ? json(400, { kod: 'DOGRULAMA', mesaj: 'Etkin bir kişi seçin.', alan: 'deger' } satisfies HataGovdesi)
          : json(200, { ...KISI, deger: govde.deger as number | null } satisfies Ayar)),
      });
      ac({ ekran: <BaglantiAyarlari sistem="smartes" /> });
      expect((await kutu()).value).toBe('');
      expect(secenekler(await kutu())).toEqual(['Seçilmedi', 'Deneme Etkin']);
      expect(screen.queryByRole('textbox', { name: KISI.baslik }), 'numara elle yazılmaz').toBeNull();
      fireEvent.change(await kutu(), { target: { value: '5' } });
      await waitFor(async () => { expect((await kutu()).value).toBe('5'); });
      fireEvent.change(await kutu(), { target: { value: '' } });
      await waitFor(async () => { expect((await kutu()).value).toBe(''); });
      red = true;
      fireEvent.change(await kutu(), { target: { value: '5' } });
      expect(await screen.findByText('Etkin bir kişi seçin.')).toBeTruthy();
      expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{ deger: 5, beklenen: null }, { deger: null, beklenen: 5 }, { deger: 5, beklenen: null }]);
    });

    it('seçili kişi pasifse adıyla görünür ve uyarır; kişiler alınamazsa ileti çıkar, kayıtlı değer boş gösterilmez', async () => {
      const liste = () => json(200, { ayarlar: [{ ...KISI, deger: 6 }] } satisfies AyarlarCevabi);
      sunucuKur({ liste, ek: { '/kisi-secenekleri': KISILER } });
      ac({ ekran: <BaglantiAyarlari sistem="smartes" /> });
      expect(secenekler(await kutu())).toEqual(['Seçilmedi', 'Deneme Pasif (pasif)', 'Deneme Etkin']);
      expect(screen.getByText('Seçili kişi etkin değil; başka kişi seçin.')).toBeTruthy();
      cleanup();
      sunucuKur({ liste });
      ac({ ekran: <BaglantiAyarlari sistem="smartes" /> });
      expect(await screen.findByText('Adres bulunamadı.')).toBeTruthy();
      const k = screen.getByRole('combobox', { name: KISI.baslik }) as HTMLSelectElement;
      expect([k.disabled, k.value]).toEqual([true, '6']);
    });
  });
});

describe('Sistem Ayarları: bölümler, konular ve modüllerin ayar ekranları', () => {
  // Sahte modül ekranları: kendi sayfasındaki bileşen gibi kendi verisini kendisi okur.
  const ekranYap = (anahtar: string, islem: Islem, ek: Partial<AyarEkrani> = {}): AyarEkrani =>
    ({ anahtar, baslik: `Deneme ${anahtar}`, simge: 'box', sira: 50, islem, ekran: () => <p>{anahtar} ekranı</p>, ...ek });
  const STOK = ekranYap('stok', 'stok.tanim');
  const SATIN_ALMA = ekranYap('satin-alma', 'satin-alma.ayar', { veya: ['finans.yonet'] });
  const PDKS: Ayar = { anahtar: 'nizamiye.pdks-cihaz-girisi', baslik: 'Deneme kart okuyucu kaydı', aciklama: 'A', tur: 'boolean', deger: false };

  it('modül ekranı kendi bölümünde, işlemi (ya da veya listesindekini) taşıyana görünür; kapalı konunun ekranı çizilmez', async () => {
    sunucuKur();
    ac({ ekranlar: [STOK, SATIN_ALMA], islemler: ['stok.tanim', 'finans.yonet'], adres: '/ayarlar' });
    expect(bolumler()).toEqual(['Stok ve malzeme', 'Satın alma']);
    expect(await screen.findByText('stok ekranı')).toBeTruthy();
    expect(screen.queryByText('satin-alma ekranı')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Raf kodlama ve harita/, expanded: true }));
    expect(screen.queryByText('stok ekranı')).toBeNull();
    bolumAc('Satın alma');
    expect(await screen.findByText('satin-alma ekranı')).toBeTruthy();
    expect(konular()).toEqual(['Onay basamakları ve onaylı tedarikçiler']);
  });

  it('modülün kendi ekranında kaydedilince ayar listesi yeniden okunur; açık sayfa eski değeri göstermez (E6)', async () => {
    const istekler = sunucuKur();
    const Ekran = () => { const kayit = useMutation({ mutationFn: () => Promise.resolve() }); return <button type="button" onClick={() => { kayit.mutate(); }}>Kodlamayı kaydet</button>; };
    ac({ ekranlar: [{ ...STOK, ekran: Ekran }], islemler: ['ayarlar.yaz', 'stok.tanim'], adres: '/ayarlar?bolum=stok&konu=raf' });
    const okuma = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === '/ayarlar').length;
    await waitFor(() => expect(okuma()).toBe(1));
    fireEvent.click(await screen.findByRole('button', { name: 'Kodlamayı kaydet' }));
    await waitFor(() => expect(okuma()).toBe(2));
  });

  it('Risk K2: `ayarlar.yaz` yoksa ayar listesi ve sayaçlar hiç istenmez; hiçbir konusu olmayan kişi boş sayfa iletisi görür', async () => {
    const istekler = sunucuKur();
    ac({ ekranlar: [STOK, SATIN_ALMA], islemler: ['satin-alma.ayar'], adres: '/ayarlar' });
    expect(await screen.findByText('satin-alma ekranı')).toBeTruthy();
    expect(screen.queryByText('stok ekranı')).toBeNull();
    expect(istekler.filter((i) => ['/ayarlar', '/numara-sayaclari'].includes(i.yol))).toEqual([]);
    cleanup();
    ac({ ekranlar: [STOK], islemler: ['sayfa.ayarlar'], adres: '/ayarlar' });
    expect(screen.getByText('Bu sayfada görebileceğiniz ayar yok.')).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/ayarlar')).toEqual([]);
  });

  it('eski Modül ayarları adresi modülün konusunu açar; görülemeyen yer adresle de açılmaz, kişi nedenini okur', async () => {
    sunucuKur();
    ac({ ekranlar: [STOK, SATIN_ALMA], islemler: ['stok.tanim', 'satin-alma.ayar'], adres: '/ayarlar?sekme=moduller&modul=satin-alma' });
    expect(await screen.findByText('satin-alma ekranı')).toBeTruthy();
    cleanup();
    ac({ ekranlar: [STOK, SATIN_ALMA], islemler: ['stok.tanim'], adres: '/ayarlar?sekme=moduller&modul=satin-alma' });
    expect(await screen.findByText(/Adresteki ayar yeri bulunamadı ya da onu görme yetkiniz yok/)).toBeTruthy();
    expect(screen.queryByText('satin-alma ekranı')).toBeNull();
  });

  it('bağlantı ekranları kendi bölümündedir: SmartES, Logo ambarları (4604) ve kart okuyucu birbirine karışmaz', async () => {
    const SMARTES: Ayar = { anahtar: 'smartes.baglanti', baslik: 'Deneme SmartES bağlantısı', aciklama: 'A', tur: 'boolean', deger: false };
    const LOGO: Ayar = { anahtar: 'logo.baglanti', baslik: 'Deneme Logo bağlantısı', aciklama: 'A', tur: 'boolean', deger: true };
    sunucuKur({ liste: () => json(200, { ayarlar: [LOGO, SMARTES, PDKS] } satisfies AyarlarCevabi) });
    const baglanti = { bolum: 'baglanti' } as const;
    ac({ ekranlar: [ekranYap('smartes', 'stok.tanim', baglanti), ekranYap('logo', 'stok.tanim', baglanti), ekranYap('kart-okuyucu', 'nizamiye.pdks-aktar', baglanti)], islemler: ['ayarlar.yaz', 'stok.tanim', 'nizamiye.pdks-aktar'], adres: '/ayarlar?bolum=logo' });
    expect(await anahtar(LOGO)).toBeTruthy();
    expect(screen.queryByText(/bağlantısı kapalı\. Aşağıdakiler/)).toBeNull();
    konuAc(/Logo ambarları/);
    expect(await screen.findByText('logo ekranı')).toBeTruthy();
    expect(screen.queryByRole('switch', { name: SMARTES.baslik })).toBeNull();

    bolumAc('SmartES');
    expect(await anahtar(SMARTES)).toBeTruthy();
    // SA10: kapalı bağlantıda bant çıkar, ayarlar durur.
    expect(screen.getByText('SmartES bağlantısı kapalı. Aşağıdakiler hazırlanabilir, bağlantı açılınca çalışır.')).toBeTruthy();
    konuAc(/Durum ve kod eşlemeleri/);
    expect(await screen.findByText('smartes ekranı')).toBeTruthy();
    expect(screen.queryByText('logo ekranı')).toBeNull();

    bolumAc('Cihazlar ve e-posta');
    expect(await anahtar(PDKS)).toBeTruthy();
    expect(screen.getByText('kart-okuyucu ekranı')).toBeTruthy();
  });

  it('modülün ekranını göremeyen ayar yazarı ayarı kaybetmez: kart okuyucu kaydı ve terminal kuralı satır olarak durur', async () => {
    const TERMINAL: Ayar = { anahtar: 'uretim-emirleri.terminal-baslatma', baslik: 'Üretim Terminali: deneme kuralı', aciklama: 'A', tur: 'secim', deger: 'durdur', secenekler: [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'gec', etiket: 'Geç' }] };
    sunucuKur({ liste: () => json(200, { ayarlar: [PDKS, TERMINAL] } satisfies AyarlarCevabi) });
    const ekranlar = [ekranYap('kart-okuyucu', 'nizamiye.pdks-aktar', { bolum: 'baglanti' }), ekranYap('uretim-kurallari', 'sayfa.arkon')];
    ac({ ekranlar, adres: '/ayarlar?ayar=nizamiye.pdks-cihaz-girisi' });
    expect(await anahtar(PDKS)).toBeTruthy();
    expect(screen.queryByText('kart-okuyucu ekranı')).toBeNull();
    bolumAc('Üretim ve plan');
    konuAc(/Üretim kuralları/);
    expect(await screen.findByRole('combobox', { name: TERMINAL.baslik })).toBeTruthy();
    cleanup();
    // Ekranı gören kişide aynı ayar yalnız ekranın içindedir.
    ac({ ekranlar, islemler: ['ayarlar.yaz', 'sayfa.arkon'], adres: '/ayarlar?ayar=uretim-emirleri.terminal-baslatma' });
    expect(await screen.findByText('uretim-kurallari ekranı')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: TERMINAL.baslik })).toBeNull();
  });

  it('kısmi yetki: güvenlik konuları ayar yazarına salt okunur kopya olarak da çıkmaz; aramada ve adreste de yoktur', async () => {
    const VPN: Ayar = { anahtar: 'guvenlik.vpn-adres-araligi', baslik: 'Deneme VPN aralığı', aciklama: 'VPN açıklaması.', tur: 'metin', deger: '', enUzun: 500, degistirenEkran: 'güvenlik yöneticisi yetkisi gerekir' };
    sunucuKur({ liste: () => json(200, { ayarlar: [DORT_GOZ, VPN] } satisfies AyarlarCevabi) });
    ac({ adres: '/ayarlar?ayar=guvenlik.vpn-adres-araligi' });
    expect(await screen.findByText(/Adresteki ayar yeri bulunamadı/)).toBeTruthy();
    expect(bolumler()).not.toContain('Yetki ve güvenlik');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ayar ara' }), { target: { value: 'vpn' } });
    expect(await screen.findByText('“vpn” için ayar bulunamadı. Başka bir sözcük deneyin.')).toBeTruthy();
  });

  it('haritada yeri olmayan ayar kaybolmaz: Bakım bölümünde "Yeri verilmemiş ayarlar"da değiştirilir', async () => {
    const YENI = { ...DORT_GOZ, anahtar: 'deneme.yeni', baslik: 'Deneme yeni ayar' } satisfies Ayar;
    sunucuKur({ liste: () => json(200, { ayarlar: [DORT_GOZ, YENI] } satisfies AyarlarCevabi) });
    ac({ adres: '/ayarlar?ayar=deneme.yeni' });
    expect(await screen.findByRole('region', { name: 'Bakım' })).toBeTruthy();
    expect(within(await screen.findByRole('list', { name: 'Yeri verilmemiş ayarlar' })).getByRole('switch', { name: YENI.baslik })).toBeTruthy();
  });

  it('1193: Üretim anomalisi Üretim ve plan bölümündedir; ekran kapalıyken istek atan parça çizilmez', async () => {
    const GIRIS: Ayar = { anahtar: 'arkon.anomali-giris-yok-dk', baslik: 'Anomali: deneme giriş yok (dakika)', aciklama: 'A', tur: 'sayi', deger: 60, enAz: 1, enCok: 480, ondalik: 0 };
    sunucuKur({ liste: () => json(200, { ayarlar: [GIRIS] } satisfies AyarlarCevabi) });
    ac({ ekranlar: [ekranYap('arkon', 'sayfa.arkon')], islemler: ['ayarlar.yaz', 'sayfa.arkon'], adres: '/ayarlar?bolum=uretim&konu=anomali' });
    const satir = within(await screen.findByRole('list', { name: 'Üretim anomalisi' })).getByRole('listitem');
    expect(within(satir).getByRole('textbox', { name: GIRIS.baslik })).toBeTruthy();
    // Konunun söylediği önek ve birim adın içinde yinelenmez; birim kutunun yanındadır.
    expect(within(satir).getByText('Deneme giriş yok')).toBeTruthy();
    expect(within(satir).getByText('dakika')).toBeTruthy();
    expect(screen.queryByText('arkon ekranı')).toBeNull();
  });
});

describe('Sistem Ayarları: numara kuralları', () => {
  const NO: Ayar = {
    anahtar: 'deneme.emir-no', baslik: 'Deneme emir no', aciklama: 'Deneme açıklaması.', tur: 'numara', deger: 'UE-{SAYAC:6}', alanlar: ['PARCA'],
  };
  const FIRMALI: Ayar = {
    anahtar: 'deneme.siparis-no', baslik: 'Deneme sipariş no', aciklama: 'B', tur: 'numara', deger: '{FIRMA}-{YYYY}-{SAYAC:3}', alanlar: ['FIRMA'],
  };
  const BOS: Ayar = { anahtar: 'deneme.ziyaret-no', baslik: 'Deneme ziyaret no', aciklama: 'C', tur: 'numara', deger: 'ZY-{YY}{AA}-{SAYAC:2}', alanlar: [] };
  const SAYACLAR = {
    yil: 2026, ay: 11,
    numaralar: [
      { anahtar: NO.anahtar, modul: 'uretim-emirleri', sifirlanma: 'hep', sayaclar: [{ firmaKodu: null, sonSira: 41 }] },
      { anahtar: FIRMALI.anahtar, modul: 'siparisler', sifirlanma: 'yil', sayaclar: [{ firmaKodu: 'FRA', sonSira: 7 }, { firmaKodu: 'FRB', sonSira: 2 }] },
      { anahtar: BOS.anahtar, modul: 'nizamiye', sifirlanma: 'ay', sayaclar: [] },
    ],
  } satisfies NumaraSayaclariCevabi;
  const SIRALAR = { siralar: [{ onek: 'HM-ORN-', sonSira: 118 }, { onek: 'YM-ORN-', sonSira: 4 }] } satisfies KatalogKodSiralariCevabi;
  const ek = { '/numara-sayaclari': SAYACLAR, '/malzeme-katalogu-kod-siralari': SIRALAR };
  const kutu = () => screen.findByRole('textbox', { name: `${NO.baslik} kalıbı` });
  const satir = (ayar: Ayar) => document.querySelector(`[data-anahtar="${ayar.anahtar}"]`) as HTMLElement;

  it('önizleme: kalıp örnek numarayla gösterilir; bozuk kalıp iletisiyle döner', () => {
    const tarih = new Date(2026, 9, 12);
    expect(numaraOnizlemesi('{PARCA}-{YY}-{AA}-{SAYAC:3}', ['PARCA'], tarih)).toEqual({ ornek: 'PRC-26-10-001' });
    expect('hata' in numaraOnizlemesi('UE-{YY}', ['PARCA'], tarih)).toBe(true);
    expect('hata' in numaraOnizlemesi('{PROJE}-{SAYAC:3}', ['PARCA'], tarih)).toBe(true);
  });

  it('sıradaki numara sayacın bir fazlasıdır; firma kodu gerçek, öteki alanlar yer tutucudur', () => {
    expect(siradakiNumara('{FIRMA}-{PARCA}-{YY}{AA}-{SAYAC:3}', ['FIRMA', 'PARCA'], 2026, 11, 41, 'FRA')).toBe('FRA-PRC-2611-042');
    expect(siradakiNumara('UE-{SAYAC:6}', [], 2026, 11, 999999, null)).toBe('UE-1000000');
  });

  it('3747: her numara modülü, sıfırlanması, sayacı ve sıradaki numarasıyla; firmalı kalıp firma başına, boş sayaç uydurulmaz', async () => {
    sunucuKur({ liste: () => json(200, { ayarlar: [DORT_GOZ, NO, FIRMALI, BOS] } satisfies AyarlarCevabi), ek });
    ac({ adres: '/ayarlar?sekme=numara' });
    const tablo = await screen.findByRole('table', { name: 'Numara kuralları ve sayaçlar' });
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Modül', 'Numara', 'Kalıp', 'Sıfırlanma', 'Sayaç', 'Sıradaki numara']);
    await within(satir(NO)).findByText('UE-000042');
    expect(within(satir(NO)).getAllByText('Üretim emirleri').length).toBeGreaterThan(0);
    expect(within(satir(NO)).getByText('Sıfırlanmaz')).toBeTruthy();
    expect(within(satir(NO)).getByText('41')).toBeTruthy();
    // Firmalı: ana satır sayaçsız, her firma kendi satırında.
    const firmaSatirlari = within(tablo).getAllByRole('row').filter((r) => r.classList.contains('tc-numara-alt-satir'));
    expect(firmaSatirlari.map((r) => within(r).getByRole('rowheader').textContent)).toEqual(['Firma FRA', 'Firma FRB']);
    expect(within(firmaSatirlari[0] as HTMLElement).getByText('FRA-2026-008')).toBeTruthy();
    expect(within(firmaSatirlari[1] as HTMLElement).getByText('FRB-2026-003')).toBeTruthy();
    // Hiç numara verilmemiş: sayaç "-", sıradaki uydurulmaz.
    expect(within(satir(BOS)).getByText('Her ay')).toBeTruthy();
    expect(within(satir(BOS)).getByText('Henüz numara verilmedi')).toBeTruthy();
    expect(within(satir(BOS)).queryByText('ZY-2611-01')).toBeNull();
    // Numara olmayan ayar bu tabloda yok; sayaç düzenleme düğmesi yok.
    expect(within(tablo).queryByText(DORT_GOZ.baslik)).toBeNull();
    expect(within(tablo).queryByRole('spinbutton')).toBeNull();
  });

  it('açıklama bilgi düğmesiyle açılır; sabit biçimler salt okunur, katalog önek sıralarıyla', async () => {
    sunucuKur({ liste: () => json(200, { ayarlar: [NO] } satisfies AyarlarCevabi), ek });
    ac({ adres: '/ayarlar?sekme=numara' });
    const bilgi = await screen.findByRole('button', { name: `Açıklama: ${NO.baslik}` });
    const aciklama = document.getElementById(bilgi.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(aciklama.hidden).toBe(true);
    fireEvent.click(bilgi);
    expect(bilgi.getAttribute('aria-expanded')).toBe('true');
    expect(aciklama.hidden).toBe(false);
    expect(aciklama.textContent).toContain('Deneme açıklaması.');
    expect(aciklama.textContent).toContain('{PARCA}');
    const sabit = screen.getByRole('list', { name: 'Sabit biçimli numaralar' });
    expect(within(sabit).getAllByRole('listitem')).toHaveLength(9);
    expect(within(sabit).getByText('Refakat kartı etiketi')).toBeTruthy();
    expect(await within(sabit).findByText('Önek başına son sıra: HM-ORN- 118 · YM-ORN- 4')).toBeTruthy();
    expect(within(sabit).queryByRole('textbox')).toBeNull();
  });

  it('kalıp düzenlenince Kaydet çıkar; geçerli yeni kalıp komutuna gider, bozuk kalıp gönderilmez; sayaçlar yenilenir', async () => {
    let no = NO;
    const istekler = sunucuKur({
      liste: () => json(200, { ayarlar: [DORT_GOZ, no] } satisfies AyarlarCevabi),
      yazma: (_yol, govde) => { no = { ...NO, deger: govde.deger as string }; return json(200, no); },
      ek,
    });
    ac({ adres: '/ayarlar?sekme=numara' });
    expect((await kutu() as HTMLInputElement).value).toBe('UE-{SAYAC:6}');
    expect(screen.queryByRole('switch', { name: DORT_GOZ.baslik })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();

    fireEvent.change(await kutu(), { target: { value: 'UE-{YY}' } });
    expect(screen.getByText('Kalıpta tek bir {SAYAC:n} olmalı.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(await kutu(), { target: { value: 'ue-{yy}-{SAYAC:4}' } });
    expect((await kutu() as HTMLInputElement).value).toBe('UE-{YY}-{SAYAC:4}');
    expect(screen.getByText('Örnek: UE-26-0001')).toBeTruthy();
    const sayacOkuma = () => istekler.filter((i) => i.yol === '/numara-sayaclari').length;
    const once = sayacOkuma();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await screen.findByText('Ayar kaydedildi.');
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([
      { yontem: 'POST', yol: '/ayarlar/deneme.emir-no/degistir', govde: { deger: 'UE-{YY}-{SAYAC:4}', beklenen: 'UE-{SAYAC:6}' } },
    ]);
    await waitFor(() => expect(sayacOkuma()).toBeGreaterThan(once));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull());
  });
});

describe('Sistem Ayarları: metin ayarı', () => {
  const METIN: Ayar = { anahtar: 'kabuk.karsilama-metni', baslik: 'Deneme metni', aciklama: 'A', tur: 'metin', deger: 'Hoş geldin', enUzun: 20 };
  const kutu = () => screen.findByRole('textbox', { name: METIN.baslik });
  const kaydet = () => within(screen.getByRole('textbox', { name: METIN.baslik }).closest('form') as HTMLElement).getByRole('button', { name: 'Kaydet' });
  const kaydetYok = () => within(screen.getByRole('textbox', { name: METIN.baslik }).closest('form') as HTMLElement).queryByRole('button', { name: 'Kaydet' }) === null;

  it('kayıtlı metinle görünür; boşluğu atılmış yeni metin gider; boş metin gönderilmez', async () => {
    const istekler = sunucuKur({
      liste: () => json(200, { ayarlar: [METIN] } satisfies AyarlarCevabi),
      yazma: (_yol, govde) => json(200, { ...METIN, deger: govde.deger as string } satisfies Ayar),
    });
    ac({ adres: '/ayarlar?ayar=kabuk.karsilama-metni' });
    const girdi = await kutu() as HTMLInputElement;
    expect(girdi.value).toBe('Hoş geldin');
    expect(girdi.maxLength).toBe(20);
    expect(kaydetYok()).toBe(true);
    fireEvent.change(girdi, { target: { value: '   ' } });
    expect(screen.getByText('Metin boş olamaz.')).toBeTruthy();
    expect((kaydet() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(girdi, { target: { value: '  İyi mesailer ' } });
    fireEvent.click(kaydet());
    await screen.findByText('Ayar kaydedildi.');
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([
      { yontem: 'POST', yol: '/ayarlar/kabuk.karsilama-metni/degistir', govde: { deger: 'İyi mesailer', beklenen: 'Hoş geldin' } },
    ]);
    expect((await kutu() as HTMLInputElement).value).toBe('İyi mesailer');
    expect(kaydetYok()).toBe(true);
  });
});

describe('Sistem Ayarları: karşılama önizlemesi (kart 2232c)', () => {
  const RAMAZAN: Ayar = { anahtar: 'kabuk.karsilama-ramazan', baslik: 'Deneme ramazan', aciklama: 'R', tur: 'metin', deger: '', enUzun: 40, bosOlabilir: true, bicim: 'tarih-araligi' };
  const KURBAN: Ayar = { ...RAMAZAN, anahtar: 'kabuk.karsilama-kurban', baslik: 'Deneme kurban' };

  it('an çözümü: gg.aa.yyyy ss:dd tesis saatidir; bozuk gün, saat ve biçim hata döner', () => {
    expect(onizlemeAniCoz('29.10.2026 09:00')).toEqual({ ms: Date.UTC(2026, 9, 29, 6, 0) });
    expect(onizlemeAniCoz(' 1.1.2027 23.59 ')).toEqual({ ms: Date.UTC(2027, 0, 1, 20, 59) });
    for (const bozuk of ['31.02.2026 09:00', '29.10.2026 24:00', '29.10.2026 09:60', '29.10.2026', '2026-10-29 09:00', '']) {
      expect('hata' in onizlemeAniCoz(bozuk)).toBe(true);
    }
  });

  it('tarih aralığı ayarı istemcide sunucuyla aynı kuralla denetlenir; ters sıra gönderilmez', async () => {
    sunucuKur({ liste: () => json(200, { ayarlar: [RAMAZAN] } satisfies AyarlarCevabi) });
    ac({ adres: '/ayarlar?bolum=firma&konu=karsilama' });
    const girdi = await screen.findByRole('textbox', { name: RAMAZAN.baslik });
    const kaydet = () => within(girdi.closest('form') as HTMLElement).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    fireEvent.change(girdi, { target: { value: '22.03.2026 - 20.03.2026' } });
    expect(kaydet().disabled).toBe(true);
    fireEvent.change(girdi, { target: { value: '20.03.2026 - 22.03.2026' } });
    expect(kaydet().disabled).toBe(false);
  });

  it('önizleme satırı son karşılama ayarının altında çıkar; seçilen anda karşılama kapalı olsa da açılır ve kapanır, hiçbir şey yazılmaz', async () => {
    const istekler = sunucuKur({ liste: () => json(200, { ayarlar: [RAMAZAN, KURBAN, DORT_GOZ] } satisfies AyarlarCevabi) });
    ac({ adres: '/ayarlar?bolum=firma&konu=karsilama' });
    const kutu = await screen.findByRole('textbox', { name: 'Gün ve saat' });
    const satirlar = within(screen.getByRole('group', { name: 'Karşılama mesajı' })).getAllByRole('listitem');
    expect(satirlar.findIndex((s) => within(s).queryByText('Karşılamayı önizle') !== null)).toBe(2);
    fireEvent.change(kutu, { target: { value: '31.02.2026 09:00' } });
    expect((screen.getByRole('button', { name: 'Önizle' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(kutu, { target: { value: '04.11.2026 09:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Önizle' }));
    const pencere = await screen.findByRole('dialog', { name: KARSILAMA_KAPALI.metin });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Başlayalım' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(istekler.filter((i) => i.yontem !== 'GET')).toEqual([]);
  });
});
