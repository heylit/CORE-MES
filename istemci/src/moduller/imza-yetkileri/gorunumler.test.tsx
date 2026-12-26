import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ImzaHucresi, ImzaIsi, ImzaRevizyonu } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ImzaYetkileri } from './ImzaYetkileri.tsx';

// İşler ve tutarlar uydurmadır.
const h = (rol: ImzaHucresi['rol'], ek: Partial<ImzaHucresi> = {}): ImzaHucresi => ({
  rol, eylem: 'onaylar', ustSinir: null, vekil: null, vekilSiniri: null, metin: null, altMetin: null, birlikte: false, ...ek,
});
const is = (id: number, ad: string, hucreler: ImzaHucresi[], ek: Partial<ImzaIsi> = {}): ImzaIsi => ({
  id, bolum: 'ORN Bölüm A', ad, aciklama: null, gorus: null, aramaSozcukleri: null, olcu: 'tl', tur: 'standart', ciftImzaEsigi: null, oncekiIsId: null, hucreler, ...ek,
});
const ISLER: ImzaIsi[] = [
  is(1, 'ORN tutarlı iş', [
    h('birim-sefi', { eylem: 'hazirlar' }), h('birim-muduru', { ustSinir: '3000', vekil: 'birim-sefi' }), h('genel-mudur-yardimcisi', { ustSinir: '9000', vekil: 'genel-mudur' }), h('yonetim-kurulu'),
  ], { ciftImzaEsigi: '6000', gorus: 'ORN Danışman', aramaSozcukleri: 'şipşak' }),
  is(2, 'ORN oranlı iş', [h('birim-muduru', { ustSinir: '7' }), h('genel-mudur')], { olcu: 'yuzde', bolum: 'ORN Bölüm B' }),
  is(3, 'ORN ölçüsüz iş', [h('genel-mudur', { vekil: 'yok' })], { olcu: 'yok' }),
  is(4, 'ORN sirküler işi', [h('genel-mudur', { eylem: 'metin', metin: 'ORN tek başına', altMetin: 'ORN noter' }), h('finans-muduru', { eylem: 'metin', metin: 'ORN grup', birlikte: true })], { olcu: 'yok', tur: 'metin' }),
  is(5, 'ORN kişiye göre', [h('birim-muduru', { altMetin: 'ORN çalışan' }), h('genel-mudur', { altMetin: 'ORN müdür' })], { olcu: 'yok', tur: 'kisiye-gore' }),
];
const REVIZYON: ImzaRevizyonu = {
  id: 1, no: 3, belgeNo: 'ORN-BLG-1', belgeAdi: null, belgeSahibi: null, durum: 'yayinda', kurulKararNo: 'ORN-KRR-7', yururluk: '2026-02-01',
  degisiklikNotu: 'ORN değişti', yayimZamani: '2026-01-20T10:00:00+03:00', surum: 1, kurallar: ['ORN kural bir'], isler: ISLER,
};

async function ac(yol = '/') {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => new Response(JSON.stringify(adres === '/api/imza-yetkileri'
    ? { yururlukte: REVIZYON } : { revizyonlar: [REVIZYON, { ...REVIZYON, id: 9, no: 4, kurulKararNo: null, yururluk: null, degisiklikNotu: null }] }), { status: 200 })));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={[yol]}><ImzaYetkileri /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  await screen.findByRole('group', { name: 'Görünüm' });
}
const isSec = (ara: string, ad: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Neyi imzalatacaksınız?' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Neyi imzalatacaksınız? ara' }), { target: { value: ara } });
  fireEvent.click(screen.getByRole('option', { name: new RegExp(ad) }));
};
const tutarYaz = (deger: string, alan = 'Tutarı ne kadar?') => { fireEvent.change(screen.getByLabelText(alan), { target: { value: deger } }); };
const cevap = () => screen.getByRole('heading', { level: 2 }).textContent;
const adimlar = () => within(screen.getByRole('list', { name: 'İmza sırası' })).getAllByRole('listitem').map((l) => l.textContent);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Arama adreste durur (5237)', () => {
  it('iki görünümün araması ayrıdır: birinde yazılan ötekini süzmez, adresle açılan görünüm süzülü gelir', async () => {
    await ac('/?gorunum=tablo&ara=tutarl%C4%B1');
    const kutu = () => (screen.getByRole('searchbox', { name: 'İş ara' }) as HTMLInputElement).value;
    expect(kutu()).toBe('tutarlı');
    expect(screen.queryByText('ORN oranlı iş')).toBeNull();
    cleanup();
    await ac('/?gorunum=rol&ara=tutarl%C4%B1&gorev-ara=oranl%C4%B1');
    expect(kutu()).toBe('oranlı');
    expect(screen.queryByText('ORN tutarlı iş')).toBeNull();
  });
});

describe('Kim imzalar? (4674 T14, T16, T17)', () => {
  it('iş, görünmeyen arama sözcüğüyle ve Türkçe harf ayrılmadan bulunur; tutar yazılınca imza sırası çıkar', async () => {
    await ac();
    expect(cevap()).toBe('İşi seçin, kimin imzalayacağı çıksın');
    isSec('sipsak', 'ORN tutarlı iş');
    expect(cevap()).toBe('Tutarı yazın, kimin imzalayacağı çıksın');
    expect(screen.queryByRole('list', { name: 'İmza sırası' })).toBeNull();
    tutarYaz('3 bin');
    expect(cevap()).toBe('Birim Müdürü imzalar');
    tutarYaz('6.000,01');
    expect(cevap()).toBe('Genel Müdür Yardımcısı ve Finans Müdürü birlikte imzalar');
    const [hazirlar, gorus, ilk, ikinci] = adimlar();
    expect(hazirlar).toContain('Birim Şefi');
    expect(gorus).toContain('ORN Danışman');
    expect(ilk).toContain("Limiti 9 bin TL'ye kadar. Yerinde değilse Genel Müdür imzalar.");
    expect(ikinci).toContain('6 bin TL üstünde ikinci imza.');
    expect(screen.getByText('9 bin TL aşılırsa Yönetim Kurulu ve Finans Müdürü imzalar.')).toBeTruthy();
  });

  it('T14: son 30 gün yazılmadıysa eklenmediği söylenir; yazılınca toplanır ve imzalayan değişir', async () => {
    await ac('/?is=1');
    tutarYaz('2 bin');
    expect(screen.getByText('ORN tutarlı iş, 2 bin TL. Son 30 günün işleri eklenmedi.')).toBeTruthy();
    expect(cevap()).toBe('Birim Müdürü imzalar');
    tutarYaz('1,5 bin', 'Son 30 günün toplamı');
    expect(screen.getByText('ORN tutarlı iş, 3,5 bin TL (bu iş 2 bin TL, son 30 gün 1,5 bin TL)')).toBeTruthy();
    expect(cevap()).toBe('Genel Müdür Yardımcısı imzalar');
  });

  it('T16: okunamayan, eksi ve sıfır tutarda imzalayan yazılmaz, örnekli hata çıkar; 30 gün alanı için de öyledir', async () => {
    await ac('/?is=1');
    for (const kotu of ['abc', '-5', '0', '1.2.3']) {
      tutarYaz(kotu);
      expect(cevap(), kotu).toBe('Tutarı yazın, kimin imzalayacağı çıksın');
      expect(screen.getByText(/Anlaşılmadı\. Örnek/), kotu).toBeTruthy();
    }
    tutarYaz('2 bin');
    tutarYaz('çok', 'Son 30 günün toplamı');
    expect(cevap()).toBe('Tutarı yazın, kimin imzalayacağı çıksın');
  });

  it('yerinde olmayan işaretlenince vekil, o da yoksa üst rol imzalar; tutar değişince işaretler kalkar', async () => {
    await ac('/?is=1');
    tutarYaz('1 bin');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Birim Müdürü yerinde değil' }));
    expect(cevap()).toBe('Birim Şefi imzalar');
    expect(adimlar().at(-1)).toContain("Birim Müdürü yerine vekil, 1,5 bin TL'ye kadar.");
    fireEvent.click(screen.getByRole('checkbox', { name: 'Birim Şefi yerinde değil' }));
    expect(cevap()).toBe('Genel Müdür Yardımcısı imzalar');
    expect(screen.getByText('Birim Müdürü ve vekili yerinde değil, iş bir üst role gider.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Herkes yerinde say' }));
    expect(cevap()).toBe('Birim Müdürü imzalar');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Birim Müdürü yerinde değil' }));
    tutarYaz('2 bin');
    expect(cevap()).toBe('Birim Müdürü imzalar');
  });

  it('T16: ölçüsüz ve yazıyla anlatılan işte tutar istenmez; oranlı işte oran istenir, 30 gün sorulmaz', async () => {
    await ac('/?is=3');
    expect(screen.queryByLabelText('Tutarı ne kadar?')).toBeNull();
    expect(cevap()).toBe('Genel Müdür imzalar');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Genel Müdür yerinde değil' }));
    expect(cevap()).toBe('Genel Müdür beklenir, vekili yok');
    isSec('sirküler', 'ORN sirküler işi');
    expect(cevap()).toBe('Bu işte imza tutara göre değişmez');
    expect(screen.getByText('ORN tek başına')).toBeTruthy();
    expect(screen.getByText('Birlikte imza')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'İmza sırası' })).toBeNull();
    isSec('oranlı', 'ORN oranlı iş');
    expect(screen.queryByLabelText('Son 30 günün toplamı')).toBeNull();
    tutarYaz('7,01', 'Oran yüzde kaç?');
    expect(cevap()).toBe('Genel Müdür imzalar');
  });

  it('kişiye göre değişen işte seçilen kişi imzalayanı belirler; limit düğmesi tutarı yazar; iş değişince tutar taşınmaz', async () => {
    await ac('/?is=5');
    expect(cevap()).toBe('Birim Müdürü imzalar');
    fireEvent.change(screen.getByLabelText('Kim için?'), { target: { value: 'genel-mudur' } });
    expect(cevap()).toBe('Genel Müdür imzalar');
    isSec('tutarlı', 'ORN tutarlı iş');
    fireEvent.click(within(screen.getByRole('group', { name: 'Limitlerden seç' })).getByRole('button', { name: '9 bin' }));
    expect(cevap()).toBe('Genel Müdür Yardımcısı ve Finans Müdürü birlikte imzalar');
    isSec('oranlı', 'ORN oranlı iş');
    expect((screen.getByLabelText('Oran yüzde kaç?') as HTMLInputElement).value).toBe('');
  });
});

describe('Benim yetkilerim ve Bütün işler (4674 T17)', () => {
  it('görev seçilince o görevin işleri gruplanır; işe basınca Kim imzalar? açılır', async () => {
    await ac('/?gorunum=rol');
    fireEvent.change(screen.getByLabelText('Göreviniz'), { target: { value: 'muhasebe-muduru' } });
    expect(screen.getByRole('heading', { name: 'İkinci imzayı atar (1)' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /^Onaylar/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /ORN tutarlı iş/ }));
    expect(cevap()).toBe('Tutarı yazın, kimin imzalayacağı çıksın');
    expect(screen.getByRole('button', { name: 'Kim imzalar?' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('bütün işler bölümlere ayrılır, bölüm ve arama süzer; eşiği içeren hücrede iki aralık da yazar', async () => {
    await ac('/?gorunum=tablo');
    const tablo = screen.getByRole('table', { name: 'Bütün işler' });
    expect(within(tablo).getByText('6 bin TL üstü çift imza')).toBeTruthy();
    expect(within(tablo).getByText("6 bin TL'ye kadar")).toBeTruthy();
    expect(within(tablo).getByText("9 bin TL'ye kadar")).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: 'ORN Bölüm B' } });
    expect(screen.queryByText('ORN tutarlı iş')).toBeNull();
    fireEvent.click(screen.getByText('ORN oranlı iş'));
    expect(await screen.findByLabelText('Oran yüzde kaç?')).toBeTruthy();
  });

  it('kurallar, vekiller ve revizyon geçmişi açılır bölümdedir; karar bekleyen revizyon öyle yazılır', async () => {
    await ac();
    expect(screen.getByText('ORN kural bir')).toBeTruthy();
    expect(screen.getByText('vekili yok, beklenir')).toBeTruthy();
    await waitFor(() => { expect(screen.getByText('Revizyon 3, 01.02.2026')).toBeTruthy(); });
    expect(screen.getByText('ORN değişti. Kurul kararı ORN-KRR-7')).toBeTruthy();
    expect(screen.getByText('Kurul kararı bekleniyor')).toBeTruthy();
  });
});
