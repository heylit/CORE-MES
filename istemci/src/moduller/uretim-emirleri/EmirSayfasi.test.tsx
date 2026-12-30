import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { DevreyeKaydi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { AdimliEmirAyrintisi, Emir, EmirAyrintiCevabi, EmirIlerlemesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { EmirAyrintisi, type EmirParcalari } from './EmirAyrintisi.tsx';
import { gunMetni, zamanMetni } from './gorunum.ts';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

// 4710: emir sayfasının sekmelerden önceki bölümü ve "Emir bilgileri" sekmesi. Veriler uydurmadır.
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
const serit = () => Object.fromEntries([...document.querySelectorAll('dl[aria-label="Emrin ana bilgileri"] > div')].map((d) => [d.querySelector('dt')?.textContent, d.querySelector('dd')?.textContent]));
const urunKutusu = () => within(screen.getByRole('group', { name: 'Emrin özeti' })).getByText('Biten ürün').closest('.tc-emir-ozet')!;

describe('Emir sayfası: bilgi şeridi (4710)', () => {
  it('adet, teslim, sipariş termini, planlanan bitiş, öncelik ve istasyon tek şeritte', async () => {
    await sayfa();
    await waitFor(() => { expect(serit()['Öncelik']).toBe('Acil'); });
    expect(serit()).toEqual({
      Adet: '40', Teslim: gunMetni('2027-01-20'), 'Sipariş termini': gunMetni('2027-02-10'), 'Planlanan bitiş': zamanMetni(PLAN_BITISI), 'Öncelik': 'Acil', 'İstasyon': 'Örnek İstasyon',
    });
  });

  it('bilinmeyen tarih "—", açık emirde plan yoksa "Planda yok", istasyonsuz emir "Atanmamış"; biten emirde plan aranmaz', async () => {
    await sayfa({ emir: { ...EMIR, istasyon: null } as unknown as Emir });
    expect(serit()).toMatchObject({ Teslim: '—', 'Sipariş termini': '—', 'Planlanan bitiş': 'Planda yok', 'İstasyon': 'Atanmamış' });
    cleanup();
    await sayfa({ emir: { ...EMIR, durum: 'bitti', bitis: '2027-01-10T08:00:00+00:00', saglamAdet: 40 } as Emir });
    expect(serit()['Planlanan bitiş']).toBe('—');
  });

  it('5657: planlanan bitiş bilinmiyorsa nedeni yazar', async () => {
    for (const [ek, yazi] of [
      [{ planEksikAdim: 2 }, '2 adım planda değil'], [{ planEksikAdim: 0, planDonusuBilinmiyor: true }, 'Fasondan dönüş tarihi belli değil'],
      [{ planEksikAdim: 2, planDonusuBilinmiyor: true }, '2 adım planda değil; fasondan dönüş tarihi belli değil'], [{ planEksikAdim: 0, planDonusuBilinmiyor: false }, 'Planda yok'],
    ] as const) {
      await sayfa({ emir: { ...EMIR, planBitis: null, ...ek } as unknown as Emir });
      expect(serit()['Planlanan bitiş']).toBe(yazi);
      cleanup();
    }
  });

  it('iş emirli emri okuyamayan kişide öncelik hücresi çizilmez', async () => {
    await sayfa({ kullanici: { ...OKUYUCU, islemler: ['sayfa.adim-durumu'] } });
    expect(Object.keys(serit())).toEqual(['Adet', 'Teslim', 'Sipariş termini', 'Planlanan bitiş', 'İstasyon']);
  });
});

describe('Emir sayfası: biten ürün (4710)', () => {
  it('son adımın çıkışını ve hangi adım olduğunu yazar; kollardaki hurda ayrı', async () => {
    await sayfa({ ek: { kolHurdasi: 2 } });
    expect(urunKutusu().querySelector('.tc-emir-ozet-deger')?.textContent).toBe('12 / 40');
    // Ayraç önündeki kelimeye bağlıdır; satır başına düşmez.
    expect(urunKutusu().querySelector('.tc-emir-ozet-alt')?.textContent).toBe('OP 30 çıkışı\u00a0· Hurda 1\u00a0· Kollardaki hurda 2');
    expect(urunKutusu().querySelector('progress')?.value).toBe(30);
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

describe('Emir sayfası: Emir bilgileri sekmesi (4710)', () => {
  it('künye yalnız kendi sekmesindedir; adresten de açılır', async () => {
    await sayfa();
    expect(screen.queryByRole('region', { name: 'Emir bilgileri' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Emir bilgileri' }));
    expect(within(await screen.findByRole('region', { name: 'Emir bilgileri' })).getByText('Deneme Planlamaci')).toBeTruthy();
    expect(screen.queryByText('adım tablosu')).toBeNull();
    cleanup();
    await sayfa({ adres: '?sekme=bilgi' });
    expect(screen.getByRole('tab', { name: 'Emir bilgileri' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('region', { name: 'Emir bilgileri' })).toBeTruthy();
  });
});
