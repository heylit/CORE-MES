import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { Gorev, GorevAyrintisiCevabi, GorevlerimCevabi, GorevlerimSatiri, SablonListesiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { GorevSablonlari } from './GorevSablonlari.tsx';
import { GorevSayfasi } from './GorevSayfasi.tsx';
import { uretimIlerlemesi } from './ProjeEmirleri.tsx';
import { ProjeGorevlerim } from './ProjeGorevlerim.tsx';

const KONTROLCU: Kullanici = { id: 5, ad: 'Deneme Kontrolcü', islemler: ['sayfa.proje-gorevlerim', 'projeler.gorev-isle', 'projeler.gorev-kontrol'] };
const YAZAN: Kullanici = { ...KONTROLCU, islemler: [...KONTROLCU.islemler, 'projeler.gorev-yaz'] };
const SABLONCU: Kullanici = { id: 6, ad: 'Deneme Şablon', islemler: ['projeler.sablon-yaz'] };

const gorev = (ek: Partial<Gorev>): Gorev => ({
  id: 7, kilometreTasiId: null, ad: 'Teknik resim kontrolü', aciklama: null, sorumluKisiId: 9, sorumluAd: 'Deneme Yapan',
  planBaslangic: '2026-12-01', planBitis: '2099-12-03', gercekBaslangic: '2026-12-01', gercekBitis: null, ilerleme: 50, durum: 'kontrolde',
  oncekiGorevId: null, asama: 'Mühendislik', yapanRolId: null, yapanRolAd: null, kontrolKisiId: null, kontrolKisiAd: null, kontrolRolId: 2,
  kontrolRolAd: 'Kalite', yedekKontrolKisiId: null, yedekKontrolKisiAd: null, yedekKontrolRolId: null, yedekKontrolRolAd: null, onaylandi: false, hazirlikMaddesi: null, pfmeaMalzemeNo: null,
  kanitZorunlu: false, kabulSon: null, apqpTeslimat: null, kanitNo: null, kanitRev: null, riskNotu: null, adimToplam: 0, adimYapilan: 0, surum: 4, ...ek,
});
const IZIN = { ustlenebilir: false, baslayabilir: false, bitirebilir: false, onaylayabilir: true, geriCevirebilir: false };
const satir = (ek: Partial<GorevlerimSatiri>): GorevlerimSatiri => ({
  ...gorev({}), tur: 'kontrolumde', projeId: 1, projeKod: 'PRJ.01', projeAd: 'Deneme projesi', izinler: IZIN, kademe: null, ...ek,
});
const LISTE: GorevlerimCevabi = {
  gorevler: [
    satir({}),
    satir({ id: 8, ad: 'İlk parça onayı', durum: 'yapilacak', tur: 'rolume', sorumluKisiId: null, sorumluAd: null, yapanRolId: 2, yapanRolAd: 'Kalite',
      kontrolRolId: null, kontrolRolAd: null, izinler: { ...IZIN, onaylayabilir: false, ustlenebilir: true } }),
    satir({ id: 10, ad: 'Gecikmiş sertifika', durum: 'suruyor', tur: 'bana', planBitis: '2020-01-03', izinler: { ...IZIN, onaylayabilir: false } }),
  ],
};
const ayrinti = (g: Gorev): GorevAyrintisiCevabi => ({
  gorev: g, proje: { id: 1, kod: 'PRJ.01', ad: 'Deneme projesi' }, izinler: IZIN,
  olaylar: [{ olay: 'bitti', kisiAd: 'Deneme Yapan', gerekce: null, an: '2026-12-02T10:00:00+03:00' }],
  adimlar: [], notlar: [], kanitlar: [], icerikIzinleri: { adimIsaretler: false, adimYazar: false, kanitEkler: false, notYazar: true },
});

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yontem: string; yol: string; govde: unknown }

function sunucuKur(kullanici: Kullanici) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/projeler/gorevlerim/liste') return json(200, LISTE);
    if (yontem === 'GET' && yol === '/projeler/gorevler/7/ayrinti') return json(200, ayrinti(gorev({})));
    if (yontem === 'POST' && yol === '/projeler/gorevler/7/onayla') return json(200, ayrinti(gorev({ durum: 'bitti', onaylandi: true, surum: 5 })));
    if (yontem === 'POST' && yol === '/projeler/gorevler/7/iptal') return json(200, ayrinti(gorev({ durum: 'iptal', surum: 5 })));
    if (yontem === 'POST' && yol === '/projeler/gorevler/7/geri-gonder') return json(200, ayrinti(gorev({ durum: 'suruyor', surum: 5 })));
    if (yontem === 'GET' && yol === '/projeler/sablonlar/liste') return json(200, { sablonlar: [], apqpSatirlari: [] } satisfies SablonListesiCevabi);
    if (yontem === 'GET' && yol === '/projeler/sorumlu-secenekleri') return json(200, { kisiler: [{ id: 9, ad: 'Deneme Yapan' }, { id: 10, ad: 'Deneme Kaliteci' }] });
    if (yontem === 'GET' && yol === '/projeler/rol-secenekleri') return json(200, { roller: [{ id: 2, ad: 'Kalite', kisiler: [10] }] });
    if (yontem === 'GET' && yol === '/hazirlik-maddeleri') {
      const m = (kod: string, ad: string, acik: boolean) => ({ kod, ad, kisa: ad, sira: 10, acik, sistem: true, durduran: false, sahip: 'Deneme', isEmriDuzeyi: true, surum: 1 });
      return json(200, { yazabilir: false, maddeler: [m('cnc', 'CNC kurulumu', true), m('malzeme', 'Malzeme', true), m('cizim', 'Çizim revizyonu', false)] });
    }
    if (yontem === 'POST' && yol === '/projeler/sablonlar') return json(200, { sablonlar: [], apqpSatirlari: [] } satisfies SablonListesiCevabi);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes>
            <Route path="/proje-gorevlerim" element={<ProjeGorevlerim />} />
            <Route path="/projeler/sablonlar" element={<GorevSablonlari />} />
            <Route path="/proje-gorevlerim/:gorevId" element={<GorevSayfasi />} />
          </Routes>
        </BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3303 görev iptali ve üretim ilerlemesi', () => {
  it('İptal et gerekçeli pencere açar; Vazgeç yazmaz; gerekçesiz düğme pasif; onaylanınca gerekçe ve sürümle iptal gider', async () => {
    const cagrilar = sunucuKur(YAZAN);
    ac('/proje-gorevlerim/7');
    fireEvent.click(await screen.findByRole('button', { name: 'İptal et' }));
    const soru = await screen.findByRole('dialog', { name: 'Görevi iptal et' });
    expect(within(soru).getByText(/silinmez/)).toBeDefined();
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    expect(cagrilar.filter((c) => c.yontem === 'POST')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'İptal et' }));
    const pencere = await screen.findByRole('dialog', { name: 'Görevi iptal et' });
    const onay = within(pencere).getByRole('button', { name: 'Görevi iptal et' });
    expect((onay as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Gerek kalmadı' } });
    fireEvent.click(onay);
    await waitFor(() => { expect(cagrilar.find((c) => c.yol === '/projeler/gorevler/7/iptal')?.govde).toEqual({ gerekce: 'Gerek kalmadı', surum: 4 }); });
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull(); });
  });

  it('görev yazmayan görev sayfasında İptal görmez', async () => {
    sunucuKur(KONTROLCU);
    ac('/proje-gorevlerim/7');
    await screen.findByRole('button', { name: 'Onayla' });
    expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull();
  });

  it('üretim ilerlemesi iptal dışı emirlerin biten adım oranıdır; adım yoksa boştur', () => {
    expect(uretimIlerlemesi([
      { durum: 'basladi', tamamAdim: 1, adimSayisi: 4 }, { durum: 'bitti', tamamAdim: 4, adimSayisi: 4 }, { durum: 'iptal', tamamAdim: 0, adimSayisi: 10 },
    ])).toBe(63);
    expect(uretimIlerlemesi([])).toBeNull();
    expect(uretimIlerlemesi([{ durum: 'iptal', tamamAdim: 0, adimSayisi: 3 }])).toBeNull();
  });
});

describe('3269 proje görevlerim ve şablon', () => {
  it('görevlerim türe göre süzülür; kontrolümdeki görev kendi sayfasında sürümle onaylanır', async () => {
    const cagrilar = sunucuKur(KONTROLCU);
    ac('/proje-gorevlerim');
    const tablo = await screen.findByRole('table', { name: 'Görevlerim' });
    await within(tablo).findByText('İlk parça onayı');
    fireEvent.click(screen.getByRole('tab', { name: /Kontrolümde/ }));
    await waitFor(() => { expect(within(tablo).queryByText('İlk parça onayı')).toBeNull(); });
    fireEvent.click(within(tablo).getByText('Teknik resim kontrolü'));
    const panel = await screen.findByRole('region', { name: 'Görev bilgisi' });
    await screen.findByText(/Deneme Yapan bitirdi/);
    expect(within(panel).queryByRole('button', { name: 'Üstlen' })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/projeler/gorevler/7/onayla', govde: { surum: 4 } });
    expect(await within(panel).findByText('Onaylandı')).toBeTruthy();
  });

  it('Geciken kutusunun aynı adlı sekmesi yalnız geciken görevi gösterir', async () => {
    sunucuKur(KONTROLCU);
    ac('/proje-gorevlerim');
    const tablo = await screen.findByRole('table', { name: 'Görevlerim' });
    await within(tablo).findByText('Gecikmiş sertifika');
    fireEvent.click(screen.getByRole('tab', { name: /Geciken/ }));
    await waitFor(() => { expect(within(tablo).queryByText('İlk parça onayı')).toBeNull(); });
    expect(within(tablo).getByText('Gecikmiş sertifika')).toBeTruthy();
    expect(within(tablo).queryByText('Teknik resim kontrolü')).toBeNull();
  });

  it('geri gönderme gerekçesiz gitmez; gerekçeyle gider', async () => {
    const cagrilar = sunucuKur(KONTROLCU);
    ac('/proje-gorevlerim');
    fireEvent.click(await screen.findByText('Teknik resim kontrolü'));
    const panel = await screen.findByRole('region', { name: 'Görev bilgisi' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Geri gönder' }));
    const gonder = within(panel).getAllByRole('button', { name: 'Geri gönder' }).at(-1);
    if (!gonder) throw new Error('düğme yok');
    fireEvent.click(gonder);
    expect(await within(panel).findByText(/Gerekçe zorunlu/)).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.change(within(panel).getByLabelText(/Geri gönderme gerekçesi/), { target: { value: 'Ölçü raporu eksik' } });
    fireEvent.click(gonder);
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toEqual({ gerekce: 'Ölçü raporu eksik', surum: 4 });
  });

  it('şablon kalemleri sırayla gider; önceki görev sıra numarasıdır; rol ve kişi ayrı alana düşer', async () => {
    const cagrilar = sunucuKur(SABLONCU);
    ac('/projeler/sablonlar');
    fireEvent.click(await screen.findByRole('button', { name: /Şablon ekle/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Şablon adı/), { target: { value: 'Deneme şablonu' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Görev ekle/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: /Görev ekle/ }));
    const bloklar = within(pencere).getAllByRole('group').filter((g) => g.tagName === 'FIELDSET');
    const [ilk, ikinci] = bloklar;
    if (!ilk || !ikinci) throw new Error('kalem yok');
    fireEvent.change(within(ilk).getByLabelText(/Görev adı/), { target: { value: 'Çizim incelemesi' } });
    await within(ilk).findAllByRole('option', { name: 'Kalite' });
    fireEvent.change(within(ilk).getByLabelText(/^Yapan rol/), { target: { value: '2' } });
    fireEvent.change(within(ilk).getByLabelText(/^Kontrol eden kişi/), { target: { value: '9' } });
    fireEvent.change(within(ikinci).getByLabelText(/Görev adı/), { target: { value: 'Sevk öncesi' } });
    fireEvent.change(within(ikinci).getByLabelText(/Başlangıç/), { target: { value: 'termin' } });
    fireEvent.change(within(ikinci).getByLabelText(/Gün farkı/), { target: { value: '-2' } });
    fireEvent.change(within(ikinci).getByLabelText(/Önceki görev/), { target: { value: within(ikinci).getAllByRole('option').at(-1)?.getAttribute('value') ?? '' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    const govde = cagrilar.find((c) => c.yontem === 'POST')?.govde as { kalemler: Record<string, unknown>[] };
    expect(govde.kalemler).toHaveLength(2);
    expect(govde.kalemler[0]).toMatchObject({ ad: 'Çizim incelemesi', yapanRolId: 2, yapanKisiId: null, kontrolKisiId: 9, kontrolRolId: null, oncekiSira: null });
    expect(govde.kalemler[1]).toMatchObject({ ad: 'Sevk öncesi', dayanak: 'termin', gun: -2, oncekiSira: 0, hazirlikMaddesi: null });
  });

  // 4141 a: rol ile o rolden kişi birlikte seçilir; kişi listesi role göre süzülür, rol değişince roldeki olmayan kişi boşalır.
  it('4141 a: yapan ve kontrol edende rol ve rolden kişi birlikte gider; kişi listesi seçilen role göre süzülür', async () => {
    const cagrilar = sunucuKur(SABLONCU);
    ac('/projeler/sablonlar');
    fireEvent.click(await screen.findByRole('button', { name: /Şablon ekle/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Şablon adı/), { target: { value: 'Deneme şablonu' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Görev ekle/ }));
    const blok = within(pencere).getAllByRole('group').find((g) => g.tagName === 'FIELDSET');
    if (!blok) throw new Error('kalem yok');
    fireEvent.change(within(blok).getByLabelText(/Görev adı/), { target: { value: 'Çizim incelemesi' } });
    await within(blok).findAllByRole('option', { name: 'Kalite' });
    const yapanKisi = () => within(blok).getByLabelText(/^Yapan kişi/) as HTMLSelectElement;
    // Rol yokken bütün kişiler; rol seçilince roldeki olmayan seçili kişi boşalır ve yalnız roldekiler kalır.
    fireEvent.change(yapanKisi(), { target: { value: '9' } });
    fireEvent.change(within(blok).getByLabelText(/^Yapan rol/), { target: { value: '2' } });
    expect(yapanKisi().value).toBe('');
    expect([...yapanKisi().options].map((o) => o.textContent)).toEqual(['Rolden herkes', 'Deneme Kaliteci']);
    fireEvent.change(yapanKisi(), { target: { value: '10' } });
    expect(within(blok).getByText(/Görev kişiye gider: Deneme Kaliteci\. Geri çevirirse Kalite rolünün havuzuna düşer/)).toBeTruthy();
    fireEvent.change(within(blok).getByLabelText(/^Kontrol eden rol/), { target: { value: '2' } });
    expect(within(blok).getByText(/Kontrolü Kalite rolündeki herhangi biri onaylar/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    const govde = cagrilar.find((c) => c.yontem === 'POST')?.govde as { kalemler: Record<string, unknown>[] };
    expect(govde.kalemler[0]).toMatchObject({ yapanRolId: 2, yapanKisiId: 10, kontrolRolId: 2, kontrolKisiId: null });
  });

  // 4141-2: kabul süresi alanı yalnız rol ve rolden kişi birlikteyken görünür; kişi kalkınca süre gönderilmez.
  it('4141-2: kabul süresi yalnız rol ve kişi seçiliyken açılır, cümleye girer ve gövdeye gider', async () => {
    const cagrilar = sunucuKur(SABLONCU);
    ac('/projeler/sablonlar');
    fireEvent.click(await screen.findByRole('button', { name: /Şablon ekle/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Şablon adı/), { target: { value: 'Süreli şablon' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Görev ekle/ }));
    const blok = within(pencere).getAllByRole('group').find((g) => g.tagName === 'FIELDSET');
    if (!blok) throw new Error('kalem yok');
    fireEvent.change(within(blok).getByLabelText(/Görev adı/), { target: { value: 'Çizim incelemesi' } });
    await within(blok).findAllByRole('option', { name: 'Kalite' });
    const sure = () => within(blok).queryByLabelText(/Kabul süresi/) as HTMLInputElement | null;
    fireEvent.change(within(blok).getByLabelText(/^Yapan rol/), { target: { value: '2' } });
    expect(sure()).toBeNull();
    fireEvent.change(within(blok).getByLabelText(/^Yapan kişi/), { target: { value: '10' } });
    fireEvent.change(sure()!, { target: { value: '3' } });
    expect(within(blok).getByText(/3 gün içinde başlatmazsa ya da geri çevirirse Kalite rolünün havuzuna düşer/)).toBeTruthy();
    fireEvent.change(sure()!, { target: { value: '31' } });
    expect(within(blok).getByText('1 ile 30 gün arasında olmalı.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.change(sure()!, { target: { value: '3' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect((cagrilar.find((c) => c.yontem === 'POST')?.govde as { kalemler: Record<string, unknown>[] }).kalemler[0]).toMatchObject({ yapanRolId: 2, yapanKisiId: 10, kabulGun: 3 });
  });

  it('4141-2: kişi kaldırılınca kabul süresi alanı kapanır ve süre gönderilmez', async () => {
    const cagrilar = sunucuKur(SABLONCU);
    ac('/projeler/sablonlar');
    fireEvent.click(await screen.findByRole('button', { name: /Şablon ekle/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Şablon adı/), { target: { value: 'Süresiz şablon' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Görev ekle/ }));
    const blok = within(pencere).getAllByRole('group').find((g) => g.tagName === 'FIELDSET');
    if (!blok) throw new Error('kalem yok');
    fireEvent.change(within(blok).getByLabelText(/Görev adı/), { target: { value: 'Çizim incelemesi' } });
    await within(blok).findAllByRole('option', { name: 'Kalite' });
    fireEvent.change(within(blok).getByLabelText(/^Yapan rol/), { target: { value: '2' } });
    fireEvent.change(within(blok).getByLabelText(/^Yapan kişi/), { target: { value: '10' } });
    fireEvent.change(within(blok).getByLabelText(/Kabul süresi/), { target: { value: '5' } });
    fireEvent.change(within(blok).getByLabelText(/^Yapan kişi/), { target: { value: '' } });
    expect(within(blok).queryByLabelText(/Kabul süresi/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect((cagrilar.find((c) => c.yontem === 'POST')?.govde as { kalemler: Record<string, unknown>[] }).kalemler[0]).toMatchObject({ yapanRolId: 2, yapanKisiId: null, kabulGun: null });
  });

  it('yeni şablon talaşlı imalat örneğiyle dolar; açık olmayan madde proje başına kalır, yapan boş', async () => {
    const cagrilar = sunucuKur(SABLONCU);
    ac('/projeler/sablonlar');
    fireEvent.click(await screen.findByRole('button', { name: /Şablon ekle/ }));
    const pencere = await screen.findByRole('dialog');
    const ornek = within(pencere).getByRole('button', { name: 'Örnekle başla' });
    await waitFor(() => { expect((ornek as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(ornek);
        expect(within(pencere).queryByRole('button', { name: 'Örnekle başla' })).toBeNull();
    expect((within(pencere).getByLabelText(/Şablon adı/) as HTMLInputElement).value).toBe('Talaşlı imalat hazırlığı (örnek)');
    // Örnekten gelen bloklar kapalı: başlıkta ad, kaç kez ve atanmamış yapan uyarısı.
    expect(within(pencere).queryAllByLabelText(/Görev adı/)).toHaveLength(0);
    const bloklar = within(pencere).getAllByRole('group').filter((g) => g.tagName === 'FIELDSET');
    expect(bloklar[5]?.textContent).toContain('6. CNC programı ve simülasyon');
    expect(bloklar[5]?.textContent).toContain('Operasyon başına');
    expect(bloklar[0]?.textContent).toContain('Proje başına');
    expect(within(bloklar[5]!).getByText('Yapan yok')).toBeTruthy();
    fireEvent.click(within(bloklar[5]!).getByRole('button', { name: 'Düzenle' }));
    expect((within(bloklar[5]!).getByLabelText(/Görev adı/) as HTMLInputElement).value).toBe('CNC programı ve simülasyon');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    const govde = cagrilar.find((c) => c.yontem === 'POST')?.govde as { kalemler: Record<string, unknown>[] };
    expect(govde.kalemler).toHaveLength(8);
    expect(govde.kalemler[0]).toMatchObject({ ad: 'Sipariş ve çizim gözden geçirme', hazirlikMaddesi: null, yapanKisiId: null, yapanRolId: null });
    expect(govde.kalemler[2]).toMatchObject({ hazirlikMaddesi: 'malzeme', kanitZorunlu: true, oncekiSira: 0 });
    expect(govde.kalemler[5]).toMatchObject({ ad: 'CNC programı ve simülasyon', hazirlikMaddesi: 'cnc', oncekiSira: 1 });
    expect(govde.kalemler[7]).toMatchObject({ ad: 'İlk parça onayı', hazirlikMaddesi: null, kanitZorunlu: true, oncekiSira: 5 });
    expect((govde.kalemler[7]?.adimlar as string[]).length).toBe(3);
  });

  it('yeni şablon APQP örneğiyle dolar: beş faz aşama, kapılar sırada, hazırlık maddesi yok (3845)', async () => {
    const cagrilar = sunucuKur(SABLONCU);
    ac('/projeler/sablonlar');
    fireEvent.click(await screen.findByRole('button', { name: /Şablon ekle/ }));
    const pencere = await screen.findByRole('dialog');
    const ornek = within(pencere).getByRole('button', { name: 'APQP örneğiyle başla' });
    await waitFor(() => { expect((ornek as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(ornek);
    expect(within(pencere).queryByRole('button', { name: 'APQP örneğiyle başla' })).toBeNull();
    expect((within(pencere).getByLabelText(/Şablon adı/) as HTMLInputElement).value).toBe('APQP: yeni parçayı seri üretime alma (örnek)');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    const govde = cagrilar.find((c) => c.yontem === 'POST')?.govde as { kalemler: Record<string, unknown>[] };
    expect(govde.kalemler).toHaveLength(20);
    expect(new Set(govde.kalemler.map((k) => k.asama))).toEqual(new Set([
      'Faz 1 · Planlama', 'Faz 2 · Resim ve gereksinim', 'Faz 3 · Proses', 'Faz 4 · Doğrulama', 'Faz 5 · Seri ve geri bildirim',
    ]));
    expect(govde.kalemler.every((k) => k.hazirlikMaddesi === null && k.yapanKisiId === null && k.yapanRolId === null)).toBe(true);
    expect(govde.kalemler[2]).toMatchObject({ ad: 'Kapı 1 · Planlama gözden geçirme', oncekiSira: 1 });
    expect(govde.kalemler[16]).toMatchObject({ ad: 'PPAP dosyası ve PSW', kanitZorunlu: true, oncekiSira: 15 });
  });
});
