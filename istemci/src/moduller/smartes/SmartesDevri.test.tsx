import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { DevralmaAdimi, DevralmaOnizlemesi, KopmaOnizlemesi, YonetimKayitlariCevabi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { useSmartesDevri, YonetimKayitlari } from './SmartesDevri.tsx';
import { devralincaMetinleri, kalanAdet, kopuncaMetinleri, sayimDegisinceMetinleri } from './smartes-devri.ts';

// 4850: devralma ve sayım pencereleri. Veriler uydurmadır (ORN-).
const ADIM: DevralmaAdimi = { isEmriId: 71, opNo: 10, ad: 'Torna', smartes: 60, core: 50, fark: 10, bekleyen: 8, fire: 2, eklenecek: 10, engel: null, telafi: 0 };
const FASON: DevralmaAdimi = { ...ADIM, isEmriId: 72, opNo: 20, ad: 'Kaplama', smartes: 30, core: 20, bekleyen: 0, fire: 0, eklenecek: 0, engel: 'Fason adım' };
const OZET = { kalsin: 'a'.repeat(64), getir: 'b'.repeat(64) };
const ON: DevralmaOnizlemesi = {
  uretimEmriId: 7, emirNo: 'ORN-00007', devralindi: false, sayim: null, son: null, adimlar: [ADIM, FASON], duracaklar: [{ opNo: 10, makineler: ['ORN-CNC-1'] }], terminalsiz: [],
  yazilamayan: 3, hareket: { durdur: 4, al: 1 }, bekleyenIstek: false, ozetler: OZET,
};
const DEVRALINDI: DevralmaOnizlemesi = { ...ON, devralindi: true, sayim: 'durdur', son: { zaman: '2030-01-02T08:00:00Z', kisiAd: 'Örnek Kişi' }, duracaklar: [], yazilamayan: 0, hareket: { durdur: 0, al: 0 } };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucu(onizleme: () => Response, yaz: () => Response = () => json(200, { uretimEmriId: 7 })) {
  const cagrilar: { yol: string; yontem: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yontem = secenek?.method ?? 'GET';
    cagrilar.push({ yol: adres.replace('/api', ''), yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : null });
    return yontem === 'GET' ? onizleme() : yaz();
  }));
  return cagrilar;
}
function Deneme({ yonetim }: { yonetim: 'smartes' | 'core' | null }) {
  const { ogeler, pencere } = useSmartesDevri(7, yonetim);
  return <>{ogeler.map((o) => <button key={o.anahtar} type="button" onClick={o.sec}>{o.baslik}</button>)}{pencere}</>;
}
const sar = (icerik: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><BildirimSaglayici><MemoryRouter>{icerik}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
async function penceresi(yonetim: 'smartes' | 'core') {
  sar(<Deneme yonetim={yonetim} />);
  fireEvent.click(screen.getByRole('button', { name: yonetim === 'smartes' ? "CORE'a devral" : 'SmartES sayımını değiştir' }));
  const p = await screen.findByRole('dialog');
  await within(p).findByRole('table');
  return within(p);
}
type Pencerede = Awaited<ReturnType<typeof penceresi>>;
const yazmalar = (c: ReturnType<typeof sunucu>) => c.filter((x) => x.yontem === 'POST');
const dugme = (p: Pencerede, ad: string) => p.getByRole<HTMLButtonElement>('button', { name: ad });
const gerekceYaz = (p: Pencerede, metin: string) => { fireEvent.change(p.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: metin } }); };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4850 devralma penceresi', () => {
  it("SmartES'ten gelmeyen emirde düğme yok; pencere açılmadan sunucuya sorulmaz", () => {
    const c = sunucu(() => json(200, ON));
    sar(<Deneme yonetim={null} />);
    expect(screen.queryAllByRole('button')).toEqual([]);
    cleanup();
    sar(<Deneme yonetim="smartes" />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(["CORE'a devral", 'Bağı kopar, baştan al']);
    expect(c).toEqual([]);
  });

  it('gerekçesiz yazmaz; seçimler, gerekçe ve seçilen adedin özeti gider, pencere kapanır', async () => {
    const c = sunucu(() => json(200, ON));
    const p = await penceresi('smartes');
    expect(p.getByRole<HTMLInputElement>('radio', { name: /^Durdur/ }).checked).toBe(true);
    expect(p.getByRole<HTMLInputElement>('radio', { name: /adet kalsın/ }).checked).toBe(true);
    fireEvent.click(dugme(p, 'Devral'));
    expect(p.getByText('Gerekçe yazın.')).toBeTruthy();
    expect(yazmalar(c)).toEqual([]);
    fireEvent.click(p.getByRole('radio', { name: /^Al/ }));
    fireEvent.click(p.getByRole('radio', { name: /SmartES adedine getir/ }));
    gerekceYaz(p, ' ORN gerekçe ');
    fireEvent.click(dugme(p, 'Devral'));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazmalar(c)).toEqual([{ yol: '/smartes/devralma/7/devral', yontem: 'POST', govde: { sayim: 'al', adet: 'getir', gerekce: 'ORN gerekçe', ozet: OZET.getir } }]);
  });

  it('liste değişmişse yeni sayılar okunur, seçim ve gerekçe pencerede durur', async () => {
    let core = 50;
    sunucu(() => json(200, { ...ON, adimlar: [{ ...ADIM, core }] }), () => { core = 55; return json(409, { kod: 'CAKISMA', mesaj: 'ORN liste değişti.' }); });
    const p = await penceresi('smartes');
    fireEvent.click(p.getByRole('radio', { name: /^Al/ }));
    gerekceYaz(p, 'ORN gerekçe');
    fireEvent.click(dugme(p, 'Devral'));
    expect(await screen.findByText('ORN liste değişti.')).toBeTruthy();
    expect(await p.findByText('55 kalır')).toBeTruthy();
    expect(p.getByRole<HTMLInputElement>('radio', { name: /^Al/ }).checked).toBe(true);
    expect(p.getByRole<HTMLTextAreaElement>('textbox', { name: /Gerekçe/ }).value).toBe('ORN gerekçe');
  });

  it('sayım penceresi bugünkü hâlle ve son değişiklikle açılır; aynı seçim yazılamaz', async () => {
    const c = sunucu(() => json(200, DEVRALINDI));
    const p = await penceresi('core');
    expect(p.getByText(/Örnek Kişi/)).toBeTruthy();
    expect(p.getByRole('columnheader', { name: 'SmartES ile fark' })).toBeTruthy();
    expect(p.queryByRole('radio', { name: /adet kalsın/ })).toBeNull();
    expect(dugme(p, 'Değiştir').disabled).toBe(true);
    fireEvent.click(p.getByRole('radio', { name: /^Al/ }));
    expect(p.getByText(/SmartES’te şimdi süren iş ve arada üretilen adet yazılmaz/)).toBeTruthy();
    gerekceYaz(p, 'ORN gerekçe');
    fireEvent.click(dugme(p, 'Değiştir'));
    await waitFor(() => { expect(yazmalar(c)).toEqual([{ yol: '/smartes/devralma/7/sayim', yontem: 'POST', govde: { sayim: 'al', gerekce: 'ORN gerekçe', ozet: OZET.kalsin } }]); });
  });

  it('emir bu arada devralınmışsa ya da okunamazsa komut düğmesi yok', async () => {
    sunucu(() => json(200, DEVRALINDI));
    sar(<Deneme yonetim="smartes" />);
    fireEvent.click(screen.getByRole('button', { name: "CORE'a devral" }));
    expect(await screen.findByText(/Emir bu arada değişti/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Devral' })).toBeNull();
    cleanup();
    sunucu(() => json(403, { kod: 'YETKI_YOK', mesaj: 'ORN yetki yok.' }));
    sar(<Deneme yonetim="smartes" />);
    fireEvent.click(screen.getByRole('button', { name: "CORE'a devral" }));
    expect(await screen.findByText('ORN yetki yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Devral' })).toBeNull();
  });
});

describe('4850 pencere metinleri', () => {
  const metin = (d: Partial<DevralmaOnizlemesi>, sayim: 'durdur' | 'al' = 'durdur', adet: 'kalsin' | 'getir' = 'kalsin') => devralincaMetinleri({ ...ON, ...d }, sayim, adet).join('\n');

  it('kapanan kayıtlar seçime göre sayılır; duran tezgâh, fire ve bekleyen istek yazılır', () => {
    expect(metin({ bekleyenIstek: true })).toContain('ORN-CNC-1 (OP 10)');
    expect(metin({})).toContain('3 kayıt (sayım ve fire) ve 4 hareket kapanır');
    expect(metin({}, 'al')).toContain('3 kayıt (sayım ve fire) ve 1 hareket kapanır');
    expect(metin({})).toContain('Kapanan 2 fire hurda olarak yazılmaz.');
    expect(metin({ bekleyenIstek: true })).toContain('devreye alma isteği kapanır');
    expect(metin({ duracaklar: [], yazilamayan: 0, hareket: { durdur: 0, al: 0 }, adimlar: [{ ...ADIM, fire: 0 }] })).toBe('');
  });

  it('açık telafi yalnız SmartES sayımı sürerken yazılır', () => {
    const adimlar = [{ ...ADIM, telafi: 4 }];
    expect(metin({ adimlar }, 'al')).toContain('OP 10’da “SmartES’e sonra girilecek” denen 4 adet açık');
    expect(metin({ adimlar })).not.toContain('sonra girilecek');
    expect(sayimDegisinceMetinleri({ ...DEVRALINDI, adimlar }, 'al').join('\n')).toContain('4 adet açık');
  });

  it('getirmek yalnız eklenebilen adıma ekler; engelin nedeni yazılır', () => {
    expect([kalanAdet(ADIM, 'kalsin'), kalanAdet(ADIM, 'getir'), kalanAdet(FASON, 'getir')]).toEqual(['50 kalır', '60 olur (+10)', '20 kalır. Fason adım']);
    expect(metin({}, 'durdur', 'getir')).toContain('OP 10 adedine 10 geçmiş üretim eklenir');
    expect(metin({}, 'durdur', 'getir')).not.toContain('OP 20 adedine');
    expect(metin({})).not.toContain('geçmiş üretim');
  });

  it('getirilen adet önceki adımı aşarsa uyarır; seçilmemişse uyarmaz', () => {
    const adimlar = [{ ...ADIM, core: 20, eklenecek: 0 }, { ...FASON, opNo: 20, core: 15, eklenecek: 15, engel: null }];
    expect(metin({ adimlar }, 'durdur', 'getir')).toContain('OP 20 adedi (30) önceki OP 10’un adedini (20) aşar.');
    expect(metin({ adimlar })).not.toContain('aşar');
  });

  it("terminali olmayan tezgâhta Durdur'un üretimi kapattığı iki pencerede de yazılır", () => {
    const terminalsiz = ['ORN-CNC-2'];
    expect(metin({ terminalsiz })).toContain('ORN-CNC-2 yalnız SmartES’ten sayılıyor. Durdur seçiliyken burada üretim hiçbir yerden girilemez');
    expect(metin({ terminalsiz }, 'al')).not.toContain('girilemez');
    expect(sayimDegisinceMetinleri({ ...DEVRALINDI, sayim: 'al', terminalsiz }, 'durdur').join('\n')).toContain('hiçbir yerden girilemez');
    expect(sayimDegisinceMetinleri(DEVRALINDI, 'durdur')).toEqual([]);
  });
});

describe('4850 emrin geçmişinde devralma', () => {
  it('kim, gerekçe, kapanan kayıt ve adımın adetleri yazılır; kayıt yoksa bölüm çıkmaz', async () => {
    const kayit: YonetimKayitlariCevabi['kayitlar'][number] = {
      zaman: '2030-01-02T08:00:00Z', kisiAd: 'Örnek Kişi', tur: 'devral', sayim: 'durdur', adet: 'getir', gerekce: 'ORN gerekçe', kapananSayim: 3, kapananHareket: 4,
      adimlar: [{ opNo: 10, smartesAdet: 60, coreAdet: 50, eklenen: 10, kapanan: 8, kapananFire: 2, durduruldu: true, kalmaNedeni: null }, { opNo: 20, smartesAdet: null, coreAdet: 5, eklenen: 0, kapanan: 0, kapananFire: 0, durduruldu: false, kalmaNedeni: 'ORN neden' }],
    };
    sunucu(() => json(200, { kayitlar: [kayit], kopmalar: [], satirlar: [] }));
    sar(<YonetimKayitlari emirId={7} />);
    const t = (await screen.findByRole('table', { name: 'SmartES yönetimi' })).textContent;
    for (const m of ['Örnek Kişi', 'ORN gerekçe', "CORE'a devralındı; SmartES sayımı durduruldu", '3 kayıt (sayım ve fire), 4 hareket', 'OP 10: SmartES 60, CORE 50; 10 geçmiş üretim eklendi; yazılamamış 8 kapandı; yazılamamış 2 fire kapandı; SmartES işi durduruldu', 'OP 20: SmartES —, CORE 5; CORE adedi kaldı: ORN neden']) expect(t).toContain(m);
    cleanup();
    const c = sunucu(() => json(200, { kayitlar: [], kopmalar: [], satirlar: [] }));
    sar(<YonetimKayitlari emirId={7} />);
    await waitFor(() => { expect(c).toHaveLength(1); });
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('SmartES satırı: kapalı ve güncellenmeyen satır yalnız ne yapılacağını, güncellenen satır gönderimi ve gitmeme nedenini yazar', async () => {
    const satir = { opNo: 10, smartesNo: 'ORN-SM-10', acik: true, guncellenir: false, adimKapali: true, sonGonderim: null, bekliyor: false, neden: null };
    const halleri: [Partial<YonetimKayitlariCevabi['satirlar'][number]>, string][] = [
      [{}, 'SmartES’teki satır açık, orada kapatın'], [{ adimKapali: false }, 'Açık; iş bitince SmartES’te kapatın'], [{ acik: false }, 'Kapalı'],
      [{ guncellenir: true, bekliyor: true }, 'Değişiklik sıradaki gönderimde gider'], [{ guncellenir: true, neden: 'ORN neden' }, 'GönderilemediORN neden'], [{ guncellenir: true, adimKapali: false }, 'Açık; emir adedi ve kapanış SmartES’e gider'],
      [{ guncellenir: true }, 'Açık; adımı SmartES bitirdi, iş tamamsa orada kapatın'], [{ acik: false, adimKapali: false }, 'Kapalı; iş sürecekse SmartES’te yeniden açın'],
    ];
    sunucu(() => json(200, { kayitlar: [], kopmalar: [], satirlar: halleri.map(([x], i) => ({ ...satir, ...x, opNo: (i + 1) * 10 })) }));
    sar(<YonetimKayitlari emirId={7} />);
    const satirlar = within(await screen.findByRole('table', { name: 'SmartES satırları' })).getAllByRole('row').slice(1);
    halleri.forEach(([, m], i) => { expect(satirlar[i]!.textContent).toContain(m); });
  });

  it('bağı koparılan iki emir de ötekine bağlanır', async () => {
    const kopma: YonetimKayitlariCevabi['kopmalar'][number] = {
      zaman: '2030-01-02T08:00:00Z', kisiAd: 'Örnek Kişi', gerekce: 'ORN gerekçe', kapananSayim: 2, kapananHareket: 1, eski: { id: 7, no: 'ORN-00007' }, yeni: { id: 8, no: 'ORN-00008' },
      adimlar: [{ opNo: 10, smartesAdet: 60, coreAdet: 65, kapanan: 3, kapananFire: 0 }],
    };
    for (const [emirId, oteki] of [[7, 8], [8, 7]] as const) {
      sunucu(() => json(200, { kayitlar: [], kopmalar: [kopma], satirlar: [] }));
      sar(<YonetimKayitlari emirId={emirId} />);
      const tablo = await screen.findByRole('table', { name: 'SmartES bağı' });
      expect(within(tablo).getByRole('link').getAttribute('href')).toBe(`/uretim-emirleri/${String(oteki)}`);
      expect(tablo.textContent).toContain(emirId === 7 ? 'Yerine açılan emir' : 'Yerine açıldığı emir');
      expect(tablo.textContent).toContain('OP 10: yeni emirde 60, eski emirde 65; yazılamamış 3 kapandı');
      cleanup();
    }
  });
});

describe('4850 bağı koparma penceresi', () => {
  const KOPMA: KopmaOnizlemesi = {
    uretimEmriId: 7, emirNo: 'ORN-00007', engeller: [], yeniAdet: 500, adimlar: [{ isEmriId: 71, opNo: 10, ad: 'Torna', smartes: 60, core: 60, fazla: 0 }, { isEmriId: 72, opNo: 20, ad: 'Freze', smartes: 30, core: 30, fazla: 0 }],
    araParcalar: [{ oncekiOpNo: 10, ad: 'ORN çubuk', statu: 'ORN statü', miktar: '30', birim: 'adet' }], kaybolanlar: ['ORN çubuk 5 adet ayırması kalkar.'], yazilamayan: 2, yazilamayanFire: 1, hareket: 1, bekleyenIstek: false, ozet: 'c'.repeat(64),
  };
  const Yer = () => <output>{useLocation().pathname}</output>;
  const ac = async (yonetim: 'smartes' | 'core' = 'smartes') => {
    sar(<><Deneme yonetim={yonetim} /><Yer /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Bağı kopar, baştan al' }));
    const p = await screen.findByRole('dialog');
    await within(p).findByRole('table', { name: 'Başlangıç adetleri' });
    return within(p);
  };

  it('gerekçesiz koparmaz; koparınca yeni emre gider', async () => {
    const c = sunucu(() => json(200, KOPMA), () => json(200, { yeniEmirId: 8, yeniEmirNo: 'ORN-00008' }));
    const p = await ac();
    expect(p.getByRole('table', { name: 'Stoktan çıkacak ara parça' }).textContent).toContain('30 adet');
    fireEvent.click(dugme(p, 'Kopar ve baştan al'));
    expect(p.getByText('Gerekçe yazın.')).toBeTruthy();
    expect(yazmalar(c)).toEqual([]);
    gerekceYaz(p, ' ORN gerekçe ');
    fireEvent.click(dugme(p, 'Kopar ve baştan al'));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazmalar(c)).toEqual([{ yol: '/smartes/devralma/7/kopar', yontem: 'POST', govde: { gerekce: 'ORN gerekçe', ozet: KOPMA.ozet, fazlaOnayi: false } }]);
    expect(await screen.findByText('/uretim-emirleri/8')).toBeTruthy();
  });

  it('engel varken düğme yok; engel giderileceği ekrana bağlanır', async () => {
    sunucu(() => json(200, { ...KOPMA, yeniAdet: null, engeller: [{ metin: 'ORN fasonda parça var.', yer: 'fason' }, { metin: 'ORN kol açık.', yer: null }] }));
    const p = await ac('core');
    expect(p.getByText(/ORN kol açık/)).toBeTruthy();
    expect(p.getAllByRole('link').map((x) => x.getAttribute('href'))).toEqual(['/sevkiyat/tum-isler']);
    expect(p.queryByRole('button', { name: 'Kopar ve baştan al' })).toBeNull();
    expect(p.queryByRole('textbox', { name: /Gerekçe/ })).toBeNull();
  });

  it('fazla yazılmış adet onaylanmadan koparılmaz; liste değişince onay düşer', async () => {
    const c = sunucu(() => json(200, { ...KOPMA, adimlar: [{ ...KOPMA.adimlar[0]!, core: 80, fazla: 20 }] }), () => json(409, { kod: 'CAKISMA', mesaj: 'ORN liste değişti.' }));
    const p = await ac();
    gerekceYaz(p, 'ORN gerekçe');
    expect(dugme(p, 'Kopar ve baştan al').disabled).toBe(true);
    const kutu = p.getByRole<HTMLInputElement>('checkbox', { name: /yeni emre taşınmaz: OP 10: 20 adet/ });
    expect(p.queryByText('Önce fazla adedi onaylayın.')).toBeTruthy();
    fireEvent.click(kutu);
    expect(p.queryByText('Önce fazla adedi onaylayın.')).toBeNull();
    fireEvent.click(dugme(p, 'Kopar ve baştan al'));
    expect(await screen.findByText('ORN liste değişti.')).toBeTruthy();
    expect(yazmalar(c)[0]!.govde).toEqual({ gerekce: 'ORN gerekçe', ozet: KOPMA.ozet, fazlaOnayi: true });
    await waitFor(() => { expect(kutu.checked).toBe(false); });
  });

  it('sonuçlar: kapanan kayıt, ara parça ve kaybolanlar yazılır; yoksa yazılmaz', () => {
    const dolu = kopuncaMetinleri(KOPMA).join('\n');
    for (const m of ['Yeni emir 500 adetle açılır', 'Yazılamamış 2 kayıt (sayım ve fire) ve 1 hareket kapanır; sağlam adedi yeni emrin başlangıcındadır', 'Yazılamamış 1 fire yeni emre geçmez', 'ara parçası stoktan çıkar', 'ayırması kalkar']) expect(dolu).toContain(m);
    const bos = kopuncaMetinleri({ ...KOPMA, araParcalar: [], kaybolanlar: [], yazilamayan: 0, yazilamayanFire: 0, hareket: 0 }).join('\n');
    for (const m of ['Yazılamamış', 'stoktan çıkar', 'kalkar']) expect(bos).not.toContain(m);
  });
});
