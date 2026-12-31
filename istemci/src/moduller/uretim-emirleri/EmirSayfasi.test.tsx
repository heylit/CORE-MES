import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { DevreyeKaydi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { AdimliEmirAyrintisi, Emir, EmirAyrintiCevabi, EmirIlerlemesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { EmirAyrintisi, type EmirParcalari } from './EmirAyrintisi.tsx';
import { teslimdenSonra } from './EmirUstu.tsx';
import { gunMetni, zamanMetni } from './gorunum.ts';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

// 4710, 5660: emir sayfasının sekmelerden önceki bölümü ve "Bilgi" sekmesi. Veriler uydurmadır.
const EMIR = {
  id: 5, emirNo: 'ORN-0005', parcaNo: 'ORN-005', parcaAd: 'Örnek flanş', adet: 40, istasyon: { id: 3, ad: 'Örnek İstasyon' }, durum: 'basladi', acan: { id: 7, ad: 'Deneme Planlamaci' },
  acilma: '2027-01-02T08:00:00+00:00', baslama: '2027-01-04T08:00:00+00:00', bitis: null, iptal: null, saglamAdet: null, malzemeNo: 501,
  canli: { calisma: 'calisiyor', saglam: 31, hurda: 1, durusNedeni: null, durusBaslangic: null }, bitenUrun: { adet: 12, opNo: 30 },
} as unknown as Emir;
const PLAN_BITISI = '2027-01-18T14:00:00+00:00';
const TARIHLI = { ...EMIR, termin: '2027-01-20', musteriTermini: '2027-02-10', planBitis: PLAN_BITISI } as Emir;
const ILERLEME: EmirIlerlemesi = {
  esas: 'adim', rota: 33, adimlar: ([[10, 'tamam', 40], [20, 'calisiyor', 31], [30, 'calisiyor', 12]] as const)
    .map(([opNo, durum, yapilan]) => ({ opNo, ad: `Örnek iş ${String(opNo)}`, dal: null, durum, hedef: 40, yapilan, yuzde: 0 })),
};
const ADIMLI = {
  id: 5, emirNo: 'ORN-0005', urun: { id: 501, kod: 'ORN-005', ad: 'Örnek flanş' }, adet: 40, oncelik: 1, baslangic: '2027-01-04', teslim: '2027-01-20', durum: 'basladi', arsiv: false,
  kaynakRotaRevizyonId: 1, adimSayisi: 0, tamamAdim: 0, siradaki: null, aciklama: null, acilma: '2027-01-02T08:00:00+00:00', surum: 4, eski: null, emirTuru: 'seri', isEmirleri: [],
} satisfies AdimliEmirAyrintisi;
const YETKILI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.recete-rota'] };
const Yer = () => { const y = useLocation(); return <p>Yer: {y.pathname}{y.search}</p>; };
const parcalar: EmirParcalari = {
  sar: (icerik) => icerik,
  islemler: (id, ek, baglantilar) => <ul aria-label={`İşlemler ${String(id)}`}>{[...ek, ...baglantilar].map((o) => <li key={o.anahtar}><button type="button" onClick={o.sec}>{o.baslik}</button></li>)}</ul>,
  adimlar: () => <p>adım tablosu</p>,
  malzeme: () => null,
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function sayfa({ kullanici = YETKILI, emir = TARIHLI, ek = {}, adres = '', p = parcalar, smartes = [], uclar = {} }: {
  kullanici?: Kullanici; emir?: Emir; ek?: Partial<EmirAyrintiCevabi>; adres?: string; p?: EmirParcalari | null; smartes?: SmartesEmirDurumlariCevabi['emirler']; uclar?: Parameters<typeof sunucuKur>[1];
} = {}) {
  sunucuKur(kullanici, {
    'GET /uretim-emirleri/5': () => json(200, { emir, kayitlar: [], ilerleme: ILERLEME, ...ek } satisfies EmirAyrintiCevabi),
    'GET /adimli-emirler/5': () => json(200, { emir: ADIMLI }),
    'GET /smartes/emir-durumlari': () => json(200, { emirler: smartes } satisfies SmartesEmirDurumlariCevabi),
    ...uclar,
  });
  ac([{ yol: '/uretim-emirleri/:id', ekran: () => <EmirAyrintisi parcalar={p ?? undefined} /> }, { yol: '/recete-rota/schema', ekran: Yer }, { yol: '/smartes/devreye-alma/:id', ekran: Yer }], `/uretim-emirleri/5${adres}`);
  await screen.findByRole('heading', { name: 'ORN-0005' });
}
const kunye = (ad: string) => { const d = within(screen.getByRole('group', { name: 'Emrin özeti' })).getByText(ad, { selector: 'dt' }).closest('div')!; return { deger: d.querySelector('dd > b')?.textContent, alt: d.querySelector('dd > small')?.textContent ?? null, ton: d.dataset['ton'] ?? null, cubuk: d.querySelector('progress')?.value ?? null }; };
const kunyeAdlari = () => [...screen.getByRole('group', { name: 'Emrin özeti' }).querySelectorAll('dt')].map((d) => d.textContent);
const bilgi = (ad: string) => within(screen.getByRole('region', { name: 'Emir bilgileri' })).getByText(ad, { selector: 'dt' }).nextElementSibling?.textContent;
const YOK = '—';

describe('Emir sayfası: künye (5660)', () => {
  it('biten ürün, rota, şu an, teslim ve planlanan bitiş tek satırda; hurda biten ürünün yanında', async () => {
    await sayfa();
    expect(kunyeAdlari()).toEqual(['Biten ürün', 'Rota', 'Şu an', 'Teslim', 'Planlanan bitiş', 'Son durum']);
    expect(kunye('Biten ürün')).toEqual({ deger: '12 / 40', alt: '1 hurda', ton: null, cubuk: 30 });
    expect(kunye('Rota')).toEqual({ deger: '1 / 3 iş', alt: null, ton: null, cubuk: 33 });
    expect(kunye('Şu an').deger).toBe('OP 20 Örnek iş 20');
    expect(kunye('Teslim').deger).toBe(gunMetni('2027-01-20'));
    expect(kunye('Planlanan bitiş')).toMatchObject({ deger: zamanMetni(PLAN_BITISI), alt: null, ton: null });
  });

  it('sayılmamış ürün sıfır değil "—", çubuğu yok; plan yoksa "Planda yok"; biten emirde plan yerine bitiş, iptalde "—"', async () => {
    await sayfa({ emir: { ...EMIR, bitenUrun: null, canli: null } as unknown as Emir });
    expect(kunye('Biten ürün')).toEqual({ deger: '— / 40', alt: null, ton: null, cubuk: null });
    expect([kunye('Teslim').deger, kunye('Planlanan bitiş').deger]).toEqual(['—', 'Planda yok']);
    cleanup();
    await sayfa({ emir: { ...TARIHLI, durum: 'bitti', bitis: '2027-01-25T08:00:00+00:00', saglamAdet: 40 } as Emir });
    expect(kunyeAdlari()).not.toContain('Planlanan bitiş');
    expect(kunye('Bitiş')).toMatchObject({ deger: zamanMetni('2027-01-25T08:00:00+00:00'), ton: null });
    cleanup();
    await sayfa({ emir: { ...EMIR, durum: 'iptal', iptal: '2027-01-10T08:00:00+00:00' } as Emir });
    expect(kunye('Şu an')).toMatchObject({ deger: 'İptal edildi', alt: zamanMetni('2027-01-10T08:00:00+00:00') });
    expect(kunye('Planlanan bitiş').deger).toBe('—');
    expect(screen.queryByRole('img', { name: /^Aşama/ })).toBeNull();
  });

  it('5657: planlanan bitiş bilinmiyorsa nedeni yazar', async () => {
    for (const [ek, yazi] of [
      [{ planEksikAdim: 2 }, '2 adım planda değil'], [{ planEksikAdim: 0, planDonusuBilinmiyor: true }, 'Fasondan dönüş tarihi belli değil'],
      [{ planEksikAdim: 2, planDonusuBilinmiyor: true }, '2 adım planda değil; fasondan dönüş tarihi belli değil'], [{ planEksikAdim: 0, planDonusuBilinmiyor: false }, 'Planda yok'],
    ] as const) {
      await sayfa({ emir: { ...EMIR, planBitis: null, ...ek } as unknown as Emir });
      expect(kunye('Planlanan bitiş').deger).toBe(yazi);
      cleanup();
    }
  });

  it('planlanan bitiş teslimden sonraysa uyarır; gün İstanbul gününe göre karşılaştırılır', async () => {
    // 21:30 UTC İstanbul'da ertesi gündür.
    await sayfa({ emir: { ...TARIHLI, planBitis: '2027-01-20T21:30:00+00:00' } as Emir });
    expect(kunye('Planlanan bitiş')).toMatchObject({ alt: 'Teslimden sonra', ton: 'hata' });
    cleanup();
    await sayfa({ emir: { ...TARIHLI, planBitis: '2027-01-20T20:30:00+00:00' } as Emir });
    expect(kunye('Planlanan bitiş')).toMatchObject({ alt: null, ton: null });
    expect(teslimdenSonra({ termin: null, planBitis: PLAN_BITISI })).toBe(false);
  });

  it('öncelik yalnız Normal değilken başlıkta yazar; emri okuyamayan kişide hiç yazmaz', async () => {
    await sayfa();
    expect(await screen.findByText('Acil öncelik')).toBeTruthy();
    cleanup();
    await sayfa({ uclar: { 'GET /adimli-emirler/5': () => json(200, { emir: { ...ADIMLI, oncelik: 3 } }) }, adres: '?sekme=bilgi' });
    await waitFor(() => { expect(bilgi('Öncelik')).toBe('Normal'); });
    expect(screen.queryByText(/öncelik$/)).toBeNull();
  });
});

describe('Emir sayfası: uyarı bandı (5660)', () => {
  const uyarili = (durduran: number, oteki: number): EmirParcalari => ({
    ...parcalar, uyarilar: (_id, tur) => Array.from({ length: tur === 'durduran' ? durduran : oteki }, (_, i) => <p key={i}>{`${tur} ${String(i + 1)}`}</p>),
  });
  const bant = () => document.querySelector<HTMLElement>('.tc-emir-uyarilar')!;
  it('uyarı yoksa band boş işaretlidir, düğme yok; iki uyarı katlanmaz', async () => {
    await sayfa({ p: uyarili(0, 0) });
    expect(bant().dataset['bos']).toBeDefined();
    cleanup();
    await sayfa({ p: uyarili(1, 1) });
    expect(bant().dataset['bos']).toBeUndefined();
    expect(within(bant()).queryByRole('button')).toBeNull();
  });
  it('ikiyi aşan uyarılar tek düğmenin ardındadır; işi durduran hiç katlanmaz', async () => {
    await sayfa({ p: uyarili(3, 2) });
    const dugme = await within(bant()).findByRole('button', { name: '2 uyarı daha' });
    const [durduran, oteki] = [...bant().querySelectorAll<HTMLElement>('.tc-emir-uyari-grubu')];
    expect([durduran!.dataset['gorunen'], oteki!.dataset['gorunen']]).toEqual([undefined, '0']);
    fireEvent.click(dugme);
    expect(oteki!.dataset['gorunen']).toBeUndefined();
    fireEvent.click(within(bant()).getByRole('button', { name: 'Uyarıları topla' }));
    expect(oteki!.dataset['gorunen']).toBe('0');
    cleanup();
    await sayfa({ p: uyarili(0, 3) });
    expect(await within(bant()).findByRole('button', { name: '1 uyarı daha' })).toBeTruthy();
    expect([...bant().querySelectorAll<HTMLElement>('.tc-emir-uyari-grubu')][1]!.dataset['gorunen']).toBe('2');
  });
});

describe('Emir sayfası: sekmeler (5660)', () => {
  const secili = () => screen.getByRole('tab', { selected: true }).textContent;
  it('dört sekme vardır; eski ve bilinmeyen adlar yerini bulur', async () => {
    for (const [adres, ad] of [['', 'İş emirleri'], ['?sekme=stok', 'İş emirleri'], ['?sekme=hazirlik', 'İş emirleri'], ['?sekme=ORN', 'İş emirleri'],
      ['?sekme=fisler', 'Malzeme'], ['?sekme=gecmis', 'Kayıtlar'], ['?sekme=bilgi', 'Bilgi']] as const) {
      await sayfa({ adres });
      expect(secili(), adres).toBe(ad);
      expect(screen.getAllByRole('tab')).toHaveLength(4);
      cleanup();
    }
  });
  it('emir okunamayınca da listeye dönüş düğmesi durur', async () => {
    sunucuKur(OKUYUCU, {});
    ac([{ yol: '/uretim-emirleri/:id', ekran: () => <EmirAyrintisi /> }], '/uretim-emirleri/99');
    fireEvent.click(await screen.findByRole('button', { name: 'Üretim emirleri' }));
    expect(await screen.findByText('Başka sayfa')).toBeTruthy();
  });
  it('eski "Parça geçmişi" adresi önceki emirleri açık getirir; düğme kapatır', async () => {
    await sayfa({ adres: '?sekme=gecmis' });
    const dugme = screen.getByRole('button', { name: 'Bu parçanın önceki emirleri' });
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(dugme);
    expect(screen.getByRole('button', { name: 'Bu parçanın önceki emirleri' }).getAttribute('aria-expanded')).toBe('false');
    expect(secili()).toBe('Kayıtlar');
  });
});

describe('Emir sayfası: Bilgi sekmesinin künyesi (4710)', () => {
  it('sipariş termini, istasyon, öncelik ve kollardaki hurda Bilgi sekmesindedir; bilinmeyen yer tutucu taşır', async () => {
    await sayfa({ ek: { kolHurdasi: 2 }, adres: '?sekme=bilgi' });
    await waitFor(() => { expect(bilgi('Öncelik')).toBe('Acil'); });
    expect(Object.fromEntries(['Emir adedi', 'Emrin teslimi', 'Sipariş termini', 'Planlanan bitiş', 'İstasyon', 'Kollardaki hurda'].map((a) => [a, bilgi(a)]))).toEqual({
      'Emir adedi': '40', 'Emrin teslimi': gunMetni('2027-01-20'), 'Sipariş termini': gunMetni('2027-02-10'), 'Planlanan bitiş': zamanMetni(PLAN_BITISI), 'İstasyon': 'Örnek İstasyon', 'Kollardaki hurda': '2',
    });
    cleanup();
    await sayfa({ emir: { ...EMIR, istasyon: null } as unknown as Emir, adres: '?sekme=bilgi' });
    expect([bilgi('Emrin teslimi'), bilgi('Sipariş termini'), bilgi('Planlanan bitiş'), bilgi('İstasyon')]).toEqual([YOK, YOK, 'Planda yok', YOK]);
    cleanup();
    await sayfa({ kullanici: { ...OKUYUCU, islemler: ['sayfa.adim-durumu'] }, adres: '?sekme=bilgi' });
    expect(screen.queryByText('Öncelik', { selector: 'dt' })).toBeNull();
  });
});

describe('Emir sayfası: başlıkta parça revizyonu (4710)', () => {
  it('seçilmemiş revizyon Emir bilgileri ile aynı sözle yazılır; seçilmişte kodu', async () => {
    const rev = () => document.querySelector('.tc-emir-bas-parca .tc-emir-rev')?.textContent;
    await sayfa({ emir: { ...EMIR, parcaRevizyonu: null } as Emir, adres: '?sekme=bilgi' });
    expect(rev()).toBe('Rev seçilmemiş');
    expect(screen.getByText('Parça revizyonu', { selector: 'dt' }).nextElementSibling?.textContent).toBe('Seçilmemiş');
    cleanup();
    await sayfa({ emir: { ...EMIR, parcaRevizyonu: '01' } as Emir });
    expect(rev()).toBe('Rev 01');
    cleanup();
    // 4945: kodu yazılmamış çizimle açılmış emir seçilmemiş değildir.
    await sayfa({ emir: { ...EMIR, parcaRevizyonu: null, parcaCizimRevizyonId: 5 } as Emir, adres: '?sekme=bilgi' });
    expect(rev()).toBe('Rev kodu yok');
    expect(screen.getByText('Parça revizyonu', { selector: 'dt' }).nextElementSibling?.textContent).toBe('Rev kodu yok');
  });
});

describe('Emir sayfası: tek işlem menüsü (4710)', () => {
  it('bağlantılar İşlemler menüsüne girer; ayrı Bağlantılar menüsü yok; emrin ürününün rotası açılır', async () => {
    await sayfa();
    expect(screen.queryByRole('button', { name: 'Emri başka ekranda aç' })).toBeNull();
    fireEvent.click(within(screen.getByRole('list', { name: 'İşlemler 5' })).getByRole('button', { name: 'Rotasını gör' }));
    expect(await screen.findByText('Yer: /recete-rota/schema?urun=501')).toBeTruthy();
  });

  it("SmartES'ten alınan emirde ayar yazan kişi devreye almayı açar; CORE emrinde ya da yetkisiz kişide madde yok (4760)", async () => {
    const smartes = (durum: 'smartesten' | 'gonderildi') => [{ emirId: 5, devreye: null, toplam: { durum, gonderilmez: null, gonderilen: 0, toplam: 1, opNo: null, neden: null }, adimlar: [] }];
    const yonetici = { ...YETKILI, islemler: [...YETKILI.islemler, 'ayarlar.yaz'] } as Kullanici;
    const madde = () => screen.queryByRole('button', { name: 'SmartES devreye alma' });
    for (const [kullanici, durum, metin] of [[YETKILI, 'smartesten', 'SmartES yönetiyor'], [yonetici, 'gonderildi', "SmartES'te"]] as const) {
      await sayfa({ kullanici, smartes: smartes(durum) });
      await screen.findByText((m) => m.includes(metin));
      expect(madde()).toBeNull();
      cleanup();
    }
    await sayfa({ kullanici: yonetici, smartes: smartes('smartesten') });
    fireEvent.click(await screen.findByRole('button', { name: 'SmartES devreye alma' }));
    expect(await screen.findByText('Yer: /smartes/devreye-alma/5')).toBeTruthy();
  });

  it("devreye alma izi SmartES'ten alınan emrin Kayıtlar sekmesindedir (4760)", async () => {
    const kayit: DevreyeKaydi = { id: 3, zaman: '2030-01-02T08:00:00Z', kisiAd: 'Örnek Kişi', onayli: false, hazirlayanAd: null, gerekce: 'ORN gerekçe', hammadde: null, bitmisKarari: null, geriAlma: null, satirlar: [] };
    await sayfa({
      smartes: [{ emirId: 5, devreye: null, toplam: { durum: 'smartesten', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: null, neden: null }, adimlar: [] }],
      uclar: { 'GET /smartes/devreye-alma/5/kayitlar': () => json(200, { kayitlar: [kayit] }) }, adres: '?sekme=kayitlar',
    });
    expect((await screen.findByRole('table', { name: 'Devreye almalar' })).textContent).toContain('ORN gerekçe');
  });

  it("SmartES'ten alınan emrin işlemleri yöneten sisteme göredir; yetkisiz kişide ve bitmiş emirde yok, kayıtları kalır (4850)", async () => {
    const smartes = (durum: 'smartesten' | 'core-yonetir' | 'core-yonetir-al') => [{ emirId: 5, devreye: null, toplam: { durum, gonderilmez: null, gonderilen: 0, toplam: 1, opNo: null, neden: null }, adimlar: [] }];
    const yonetici = { ...YETKILI, islemler: [...YETKILI.islemler, 'ayarlar.yaz'] } as Kullanici;
    const maddeler = () => within(screen.getByRole('list', { name: 'İşlemler 5' })).getAllByRole('button').map((b) => b.textContent).filter((m) => m.includes('devral') || m.includes('sayımını') || m.includes('kopar'));
    for (const [durum, rozet, madde] of [['smartesten', 'SmartES yönetiyor', "CORE'a devral"], ['core-yonetir', 'CORE yönetiyor', 'SmartES sayımını değiştir'], ['core-yonetir-al', 'CORE yönetiyor, SmartES sayıyor', 'SmartES sayımını değiştir']] as const) {
      await sayfa({ kullanici: yonetici, smartes: smartes(durum) });
      await screen.findByText(rozet);
      expect(maddeler()).toEqual([madde, 'Bağı kopar, baştan al']);
      expect(screen.getByRole('button', { name: 'SmartES devreye alma' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: madde }));
      expect(await screen.findByRole('dialog')).toBeTruthy();
      cleanup();
      await sayfa({ smartes: smartes(durum) });
      await screen.findByText(rozet);
      expect(maddeler()).toEqual([]);
      cleanup();
    }
    await sayfa({
      kullanici: yonetici, emir: { ...EMIR, durum: 'bitti', bitis: '2027-01-10T08:00:00+00:00', saglamAdet: 40 } as Emir, smartes: smartes('core-yonetir'), adres: '?sekme=kayitlar',
      uclar: { 'GET /smartes/devralma/5/kayitlar': () => json(200, { kayitlar: [{ zaman: '2030-01-02T08:00:00Z', kisiAd: 'Örnek Kişi', tur: 'devral', sayim: 'durdur', adet: 'kalsin', gerekce: 'ORN gerekçe', kapananSayim: 0, kapananHareket: 0, adimlar: [] }], kopmalar: [], satirlar: [] }) },
    });
    expect((await screen.findByRole('table', { name: 'SmartES yönetimi' })).textContent).toContain('ORN gerekçe');
    expect(maddeler()).toEqual([]);
  });

  it('işlem menüsü olmayan sayfada bağlantılar başlıkta kendi menüsünde kalır', async () => {
    await sayfa({ p: null });
    fireEvent.click(screen.getByRole('button', { name: 'Emri başka ekranda aç' }));
    expect(screen.getByRole('menuitem', { name: 'Rotasını gör' })).toBeTruthy();
  });
});

describe('Emir sayfası: bağlı sipariş (5819)', () => {
  it('siparişin numarasını, kapandıysa ya da iptal olduysa durumunu yazar; iptal nedeni iddia etmez, bağsız emirde satır yoktur', async () => {
    for (const [durum, yazi] of [['onayli', 'ORN-SS-1'], ['kapandi', 'ORN-SS-1 · Tamamlandı'], ['iptal', 'ORN-SS-1 · İptal']] as const) {
      await sayfa({ uclar: { 'GET /adimli-emirler/5': () => json(200, { emir: { ...ADIMLI, bagliSiparis: { no: 'ORN-SS-1', durum } } }) }, adres: '?sekme=bilgi' });
      await screen.findByText('Bağlı sipariş', { selector: 'dt' });
      expect(bilgi('Bağlı sipariş')).toBe(yazi);
      cleanup();
    }
    await sayfa({ uclar: { 'GET /adimli-emirler/5': () => json(200, { emir: { ...ADIMLI, bagliSiparis: { no: 'ORN-SS-1', durum: 'kapandi', iadeKalemi: 2 } } }) }, adres: '?sekme=bilgi' });
    await screen.findByText('Bağlı sipariş', { selector: 'dt' });
    expect(bilgi('Bağlı sipariş')).toBe('ORN-SS-1 kalem 2 iadesinin yerine · Tamamlandı');
    cleanup();
    await sayfa({ uclar: { 'GET /adimli-emirler/5': () => json(200, { emir: { ...ADIMLI, bagliSiparis: null } }) }, adres: '?sekme=bilgi' });
    await screen.findByText('Öncelik', { selector: 'dt' });
    expect(screen.queryByText('Bağlı sipariş')).toBeNull();
  });
});

describe('Emir sayfası: Bilgi sekmesi (4710)', () => {
  it('künye yalnız kendi sekmesindedir; adresten de açılır', async () => {
    await sayfa();
    expect(screen.queryByRole('region', { name: 'Emir bilgileri' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Bilgi' }));
    expect(within(await screen.findByRole('region', { name: 'Emir bilgileri' })).getByText('Deneme Planlamaci')).toBeTruthy();
    expect(screen.queryByText('adım tablosu')).toBeNull();
    cleanup();
    await sayfa({ adres: '?sekme=bilgi' });
    expect(screen.getByRole('tab', { name: 'Bilgi' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('region', { name: 'Emir bilgileri' })).toBeTruthy();
  });
});
