import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { Proje, ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import type { ApqpCevabi, Teslimat } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ProjeAyrinti } from './ProjeAyrinti.tsx';
import { oncekiAcikSartlar } from './apqp-gorunum.ts';

const KALITE: Kullanici = { id: 4, ad: 'ORN- Kalite', islemler: ['sayfa.projeler', 'projeler.apqp-yaz', 'projeler.apqp-kapi'] };
const PLANLAMA: Kullanici = { id: 3, ad: 'ORN- Planlama', islemler: ['sayfa.projeler', 'projeler.yaz', 'projeler.apqp-yaz'] };
const OKUR: Kullanici = { id: 2, ad: 'ORN- Okur', islemler: ['sayfa.projeler'] };

const PROJE: Proje = {
  id: 1, kod: 'ORN.APQP', ad: 'ORN- APQP projesi', durum: 'aktif', firmaId: null, firmaAd: null, firmaKodu: null, siparisId: 9, baslangic: null, bitis: null,
  bitisBagli: false, aciklama: null, olusturma: '2026-11-29T09:00:00+03:00', guncelleme: null, surum: 1, statu: null, ilerleme: null,
};
const YONETIM: ProjeYonetimiCevabi = { statu: null, statuGecmisi: [], kilometreTaslari: [], gorevler: [], ilerleme: null, statuler: [], serbestStatu: false, gizliGorevVar: false };
const t = (anahtar: string, faz: number, ad: string, durum: Teslimat['durum'], ek: Partial<Teslimat> = {}): Teslimat => ({
  anahtar, faz, ad, ppapOge: null, kaynak: 'elle', durum, ozet: null, yol: null, yolAdi: null, ...ek,
});
const apqp = (ek: Partial<ApqpCevabi> = {}): ApqpCevabi => ({
  apqp: { seviye: 3, durdu: false, pswDurumu: null, gecilenFaz: 1, acanAd: 'ORN- Kalite', acilis: '2026-11-29T09:00:00+03:00', sopTarihi: null, ppapSunumTarihi: null, ekip: [], surum: 4 },
  kapilar: [{
    id: 1, faz: 1, karar: 'gec', aciklama: null, kararVerenAd: 'ORN- Müdür', kararAn: '2026-11-29T10:00:00+03:00', sartlar: [], acikSartlaGecildi: false,
    yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
  }],
  ogeler: Array.from({ length: 18 }, (_, i) => ({ oge: i + 1, durum: null, aciklama: null, guncelleyenAd: null, guncelleme: null })),
  parcalar: [{ no: 5, kod: 'ORN-P-001', ad: 'ORN- flanş', parcaRevizyonu: 'C', rotaRevizyonu: 'B', ppap: null }],
  teslimatlar: [
    t('siparis', 1, 'Müşteri siparişi', 'tamam', { kaynak: 'proje' }),
    t('ppap-1', 2, 'Tasarım kayıtları (teknik resim)', 'tamam', { ppapOge: 1, kaynak: 'proses', ozet: 'Rev C alındı', yol: '/kalite-merkezi/parcalar', yolAdi: 'Çizimi aç' }),
    t('ppap-3', 2, 'Müşteri mühendislik onayı', null, { ppapOge: 3 }),
  ],
  acikKapiTaslari: [2],
  ...ek,
});

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yontem: string; yol: string; govde: unknown }

function sunucuKur(kullanici: Kullanici, kayit: ApqpCevabi) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/projeler/1') return json(200, PROJE);
    if (yontem === 'GET' && yol === '/projeler/1/yonetim') return json(200, YONETIM);
    if (yontem === 'GET' && yol === '/projeler/1/apqp') return json(200, kayit);
    if (yontem === 'GET' && yol === '/projeler/sorumlu-secenekleri') return json(200, { kisiler: [{ id: 7, ad: 'ORN- Proses' }] });
    if (yontem === 'POST' && yol.startsWith('/projeler/1/apqp')) return json(200, kayit);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={['/projeler/1']}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes><Route path="/projeler/:id" element={<ProjeAyrinti />} /></Routes>
        </BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('APQP sekmesi (3845 dilim 2)', () => {
  it('APQP açılmamış projede sekme yok; yazan "APQP aç" ile seviye seçmeden açamaz, seçince gider', async () => {
    const cagrilar = sunucuKur(PLANLAMA, { apqp: null, kapilar: [], ogeler: [], parcalar: [], teslimatlar: [], acikKapiTaslari: [] });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'APQP aç' }));
    expect(screen.queryByRole('tab', { name: /APQP/ })).toBeNull();
    const pencere = await screen.findByRole('dialog');
    const dugme = within(pencere).getByRole('button', { name: 'APQP aç' });
    expect((dugme as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/PPAP sunum seviyesi/), { target: { value: '3' } });
    fireEvent.click(dugme);
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/projeler/1/apqp/ac', govde: { seviye: 3 } });
  });

  it('kapı yetkisi olan açık maddede "Geç" göremez, şartlı geçişte madde başına sorumlu ve son gün gider', async () => {
    const cagrilar = sunucuKur(KALITE, apqp());
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    expect(await screen.findByText(/ORN-P-001 · Çizim Rev C · Rota Rev B/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Çizimi aç' })).toBeTruthy();
    expect(screen.getByText('1 açık madde')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Karar ver' }));
    const pencere = await screen.findByRole('dialog');
    const karar = within(pencere).getByLabelText(/^Karar/);
    expect(within(karar).queryByRole('option', { name: 'Geç' })).toBeNull();
    fireEvent.change(karar, { target: { value: 'sartli' } });
    fireEvent.change(within(pencere).getByLabelText(/Açıklama/), { target: { value: 'ORN- müşteri onayı yolda' } });
    await within(pencere).findByRole('option', { name: 'ORN- Proses' });
    fireEvent.change(within(pencere).getByLabelText(/Sorumlu/), { target: { value: '7' } });
    fireEvent.change(within(pencere).getByLabelText(/Son gün/), { target: { value: '2026-12-15' } });
    expect(within(pencere).getByText(/Kapı 2 taşı kapanır ve Faz 3 başlar; 1 açık madde/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({
      yol: '/projeler/1/apqp/kapilar/2/karar',
      govde: { karar: 'sartli', aciklama: 'ORN- müşteri onayı yolda', surum: 4, sartlar: [{ metin: 'Müşteri mühendislik onayı', sorumluKisiId: 7, sonGun: '2026-12-15' }] },
    });
  });

  it('okuyan kapı düğmesi ve öğe seçimi görmez; kapının kimde olduğu yazar; bilinmeyen durum "—"', async () => {
    sunucuKur(OKUR, apqp());
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    expect(await screen.findByText("Karar Müdür ya da Kalite'de")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Karar ver' })).toBeNull();
    expect(screen.queryByLabelText(/durumu$/)).toBeNull();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'APQP aç' })).toBeNull();
    expect(screen.queryByText('PPAP dosyası')).toBeNull();
  });

  it('3975-2 parçanın Kalite PPAP dosyası bağlantıyla görünür; dosyası olmayan parçada açma bağlantısı yalnız Kalite yazana', async () => {
    const parca = (no: number, kod: string, ppap: ApqpCevabi['parcalar'][number]['ppap']) =>
      ({ no, kod, ad: null, parcaRevizyonu: null, rotaRevizyonu: null, ppap });
    const kayit = apqp({ parcalar: [
      parca(5, 'ORN-P-001', { dosya: { id: 12, revizyon: 'C', pswDurumu: 'gonderildi' } }),
      parca(6, 'ORN-P-002', { dosya: null }),
      parca(7, 'ORN-P-003', null),
    ] });
    sunucuKur({ ...KALITE, islemler: [...KALITE.islemler, 'kalite-merkezi.oku', 'kalite-merkezi.yaz'] }, kayit);
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    const baglanti = await screen.findByRole('link', { name: 'PPAP-12 · Rev C' });
    expect(baglanti.getAttribute('href')).toBe('/kalite-merkezi/ppap?ac=12');
    const satirlar = within(baglanti.closest('ul')!).getAllByRole('listitem');
    expect(satirlar.map((l) => l.textContent)).toEqual(['ORN-P-001PPAP-12 · Rev CGönderildi', "ORN-P-002Kalite'de dosya yokPPAP dosyası aç"]);
    expect(screen.getByRole('link', { name: 'PPAP dosyası aç' }).getAttribute('href')).toBe('/kalite-merkezi/ppap?yeni=1');
    cleanup();
    sunucuKur(OKUR, kayit);
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    expect(await screen.findByRole('link', { name: 'PPAP-12 · Rev C' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'PPAP dosyası aç' })).toBeNull();
  });
});

// 4025: şart takibi. Geçmiş son gün gecikmiştir; uzak son gün açıktır (test günü sabitlenmez).
const SARTLI_KAPI: ApqpCevabi['kapilar'][number] = {
  id: 1, faz: 1, karar: 'sartli', aciklama: 'ORN- şartlı', kararVerenAd: 'ORN- Müdür', kararAn: '2026-11-29T10:00:00+03:00', acikSartlaGecildi: false,
  sartlar: [
    { sira: 1, metin: 'ORN- PSW gönder', sorumluKisiId: 2, sorumluAd: 'ORN- Okur', sonGun: '2026-01-05', durum: 'acik', kapatanAd: null, kapanisAn: null, kapanisAciklama: null },
    { sira: 2, metin: 'ORN- ölçü raporu', sorumluKisiId: 9, sorumluAd: 'ORN- Başka', sonGun: '2099-12-31', durum: 'acik', kapatanAd: null, kapanisAn: null, kapanisAciklama: null },
    { sira: 3, metin: 'ORN- numune', sorumluKisiId: 9, sorumluAd: 'ORN- Başka', sonGun: '2026-01-10', durum: 'tamam', kapatanAd: 'ORN- Kalite', kapanisAn: '2026-01-09T10:00:00+03:00', kapanisAciklama: 'ORN- gönderildi' },
  ],
  yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
};

describe('APQP kapı şartları (4025)', () => {
  it('kapı geçmişinde şart durumu (gecikti, açık, tamam) ve kapatan görünür; sorumlu yalnız kendi şartını kapatır', async () => {
    const cagrilar = sunucuKur(OKUR, apqp({ kapilar: [SARTLI_KAPI] }));
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    const liste = await screen.findByRole('list', { name: 'Kapı 1 şartları' });
    const satirlar = within(liste).getAllByRole('listitem');
    expect(within(satirlar[0] as HTMLElement).getByText(/^Gecikti · \d+ g$/)).toBeTruthy();
    expect(within(satirlar[1] as HTMLElement).getByText('Açık')).toBeTruthy();
    expect(within(satirlar[2] as HTMLElement).getByText('Tamam')).toBeTruthy();
    expect(within(satirlar[2] as HTMLElement).getByText(/Kapatan ORN- Kalite · .* · ORN- gönderildi/)).toBeTruthy();
    expect(within(liste).getAllByRole('button', { name: /^Şartı kapat: / })).toHaveLength(1);
    expect(within(liste).queryByRole('button', { name: /^Şartı geri aç: / })).toBeNull();
    fireEvent.click(within(satirlar[0] as HTMLElement).getByRole('button', { name: /^Şartı kapat: / }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şartı kapat' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/projeler/1/apqp/kapilar/1/sartlar/1/kapat', govde: { aciklama: null } });
  });

  it('kapı yetkilisi kapalı şartı yalnız gerekçeyle geri açar', async () => {
    const cagrilar = sunucuKur(KALITE, apqp({ kapilar: [SARTLI_KAPI] }));
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    const liste = await screen.findByRole('list', { name: 'Kapı 1 şartları' });
    expect(within(liste).getAllByRole('button', { name: /^Şartı kapat: / })).toHaveLength(2);
    fireEvent.click(within(liste).getByRole('button', { name: /^Şartı geri aç: / }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Geri aç' }));
    expect(await within(pencere).findByText('Gerekçe yazın.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'ORN- numune reddedildi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Geri aç' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/projeler/1/apqp/kapilar/1/sartlar/3/geri-ac', govde: { gerekce: 'ORN- numune reddedildi' } });
  });

  it('önceki kapıda açık şart varken karar açık şartları listeler ve onaysız gitmez; onayla "acikSartlaGec" gider', async () => {
    const cagrilar = sunucuKur(KALITE, apqp({ kapilar: [SARTLI_KAPI] }));
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Karar ver' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/^Karar/), { target: { value: 'dur' } });
    expect(within(pencere).queryByText(/Önceki kapılarda/)).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/^Karar/), { target: { value: 'sartli' } });
    expect(within(pencere).getByText('Önceki kapılarda 2 açık şart var')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/Açıklama/), { target: { value: 'ORN- devam' } });
    await within(pencere).findByRole('option', { name: 'ORN- Proses' });
    fireEvent.change(within(pencere).getByLabelText(/Sorumlu/), { target: { value: '7' } });
    fireEvent.change(within(pencere).getByLabelText(/Son gün/), { target: { value: '2026-12-15' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı kaydet' }));
    expect(await within(pencere).findByText('Önceki kapıların açık şartlarıyla geçmeyi onaylayın.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.click(within(pencere).getByRole('checkbox', { name: /Açık şartlarla geçmeyi onaylıyorum/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/projeler/1/apqp/kapilar/2/karar', govde: { karar: 'sartli', acikSartlaGec: true } });
  });

  it('açık şartla geçilmiş karar geçmişte işaretli görünür', async () => {
    sunucuKur(OKUR, apqp({ kapilar: [{ ...SARTLI_KAPI, acikSartlaGecildi: true }] }));
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    expect(await screen.findByText('Açık şartla geçildi')).toBeTruthy();
  });
});

describe('oncekiAcikSartlar (4025 A6)', () => {
  it('yalnız önceki fazların geçerli kapılarındaki açık şartları verir; yeniden açılmış kapının şartı uyarı vermez', () => {
    const yenidenAcilmis = { ...SARTLI_KAPI, id: 2, yenidenAcanAd: 'ORN- Müdür', yenidenAcmaGerekcesi: 'ORN- yanlış', yenidenAcmaAn: '2026-11-29T11:00:00+03:00' };
    const gecerli = { ...SARTLI_KAPI, id: 3 };
    expect(oncekiAcikSartlar(apqp({ kapilar: [yenidenAcilmis] }), 2)).toEqual([]);
    expect(oncekiAcikSartlar(apqp({ kapilar: [yenidenAcilmis, gecerli] }), 2).map((s) => [s.faz, s.sira])).toEqual([[1, 1], [1, 2]]);
    expect(oncekiAcikSartlar(apqp({ kapilar: [gecerli] }), 1)).toEqual([]);
  });

});

describe('APQP künyesi (4205 D1)', () => {
  it('4205 D1 künye: SOP, PPAP sunumu ve SOP\'a kalan gün görünür; ekip lider önde; okuyan düzenleyemez', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 1, 18, 9, 0));
    const kayit = apqp();
    if (kayit.apqp === null) throw new Error('kayıt yok');
    kayit.apqp = { ...kayit.apqp, sopTarihi: '2027-03-30', ppapSunumTarihi: '2027-03-16', ekip: [
      { alan: 'planlama', kisiId: 3, kisiAd: 'ORN- Planlama', lider: true },
      { alan: 'kalite', kisiId: 4, kisiAd: 'ORN- Kalite', lider: false },
    ] };
    sunucuKur(OKUR, kayit);
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    expect(await screen.findByText('30.03.2027')).toBeTruthy();
    expect(screen.getByText('16.03.2027')).toBeTruthy();
    expect(screen.getByText('40 gün')).toBeTruthy();
    const ekip = within(screen.getByRole('list', { name: 'APQP ekibi' })).getAllByRole('listitem');
    expect(ekip.map((l) => l.textContent)).toEqual(['PlanlamaORN- PlanlamaLider', 'KaliteORN- Kalite']);
    expect(screen.queryByRole('button', { name: 'Künyeyi düzenle' })).toBeNull();
    vi.useRealTimers();
  });

  it('4205 D1 künye düzenleme: tarihler ve ekip baştan gider; ikinci lider seçilince ilki düşer; eksik satır gitmez', async () => {
    const cagrilar = sunucuKur(PLANLAMA, apqp());
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /APQP/ }));
    expect(await screen.findByText('Ekip yazılmamış.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Künyeyi düzenle' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Seri üretim \(SOP\)/), { target: { value: '2027-03-30' } });
    fireEvent.change(within(pencere).getByLabelText(/PPAP sunumu/), { target: { value: '2027-04-02' } });
    expect(within(pencere).getByText("PPAP sunumu SOP'tan sonra.")).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/PPAP sunumu/), { target: { value: '2027-03-16' } });
    expect(within(pencere).queryByText("PPAP sunumu SOP'tan sonra.")).toBeNull();

    fireEvent.click(within(pencere).getByRole('button', { name: 'Üye ekle' }));
    // Yeni satırın Alan seçicisi odak alır; boş satırla kayıtta hata görünür ve ilk boş seçici odaklanır.
    const alan1 = within(within(pencere).getByRole('group', { name: 'Ekip üyesi 1' })).getByLabelText(/^Alan/);
    expect(document.activeElement).toBe(alan1);
    fireEvent.change(alan1, { target: { value: 'kalite' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(within(pencere).getByRole('alert').textContent).toBe('Her ekip satırında alan ve kişi seçin.');
    expect(document.activeElement).toBe(within(within(pencere).getByRole('group', { name: 'Ekip üyesi 1' })).getByLabelText(/^Kişi/));
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);

    fireEvent.click(within(pencere).getByRole('button', { name: 'Üye ekle' }));
    expect(document.activeElement).toBe(within(within(pencere).getByRole('group', { name: 'Ekip üyesi 2' })).getByLabelText(/^Alan/));
    await within(pencere).findAllByRole('option', { name: 'ORN- Proses' });
    const satir = (n: number) => within(within(pencere).getByRole('group', { name: `Ekip üyesi ${String(n)}` }));
    fireEvent.change(satir(1).getByLabelText(/^Alan/), { target: { value: 'kalite' } });
    fireEvent.change(satir(1).getByLabelText(/^Kişi/), { target: { value: '7' } });
    fireEvent.click(satir(1).getByLabelText('Lider'));
    fireEvent.change(satir(2).getByLabelText(/^Alan/), { target: { value: 'uretim' } });
    fireEvent.change(satir(2).getByLabelText(/^Kişi/), { target: { value: '7' } });
    fireEvent.click(satir(2).getByLabelText('Lider'));
    expect((satir(1).getByLabelText('Lider') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
      yontem: 'POST', yol: '/projeler/1/apqp/kunye',
      govde: { sopTarihi: '2027-03-30', ppapSunumTarihi: '2027-03-16', surum: 4, ekip: [
        { alan: 'kalite', kisiId: 7, lider: false }, { alan: 'uretim', kisiId: 7, lider: true },
      ] },
    });
  });
});
