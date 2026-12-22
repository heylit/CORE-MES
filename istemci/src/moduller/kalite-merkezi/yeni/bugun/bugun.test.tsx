import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmHataliBekleyenCevabi, KmIlkParcaBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { ayEkle, bugun, isoGun } from '../kurallar.ts';
import { KALIBRASYON_YOLU, STUDYO_YOLU } from '../sekmeler.ts';
import { kayitYazmalari, kmAc, kmAdresi, MUAYENECI, MUHENDIS, OKUYAN, YONETICI, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';
import type { KmVerisi } from '../veri.ts';
import { BugunSayaci } from './index.tsx';
import { bugunGorevleri, gruplara } from './gorevler.ts';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// Kayıtlar ve adlar sentetiktir.
const gunSonra = (n: number): string => { const t = new Date(); t.setDate(t.getDate() + n); return isoGun(t); };
const veriKur = (ek: Partial<KmVerisi> = {}): KmVerisi => ({
  ncr: [], capa: [], insp: [], dev: [], sup: [], frm: [], lot: [], tpl: [], spc: [], cizim: [], parca: [], iz: [], belge: [], emir: [], bayrak: [], vir: [],
  ayarlar: {}, kisi: 'Deneme Kişi', ...ek,
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const BEKLEYEN: KmIlkParcaBekleyenCevabi = { emirler: [{ uretimEmriId: 7, isEmriId: 70, opNo: 20, emirNo: 'UE-0007', parcaNo: 'DNM-01', parcaAd: 'Deneme mili', adet: 20, kararBekleyenAdet: 1 }] };

// Ortak sahte sunucunun üstüne ilk parça uçları: bekleyen liste ve karar (geçen adet döner).
const HATALI: KmHataliBekleyenCevabi['kayitlar'][number] = {
  id: 5, uretimEmri: { id: 7, emirNo: 'UE-0007', parcaNo: 'DNM-01', parcaAd: 'Deneme mili' }, isEmri: { id: 70, opNo: 20, ad: 'Tornalama' },
  hedefEmir: { id: 8, emirNo: 'UE-0007-K1' }, kaliteIsEmriId: 80, reworkIsEmriId: 81, hurdaNedeni: { id: 3, kod: 'TK', ad: 'Takım kırılması' },
  adet: 2, aciklama: null, kisi: { id: 9, ad: 'Deneme Operatör' }, makine: { id: 4, kod: 'CNC-04', ad: 'Torna' }, zaman: '2026-10-28T08:00:00.000Z',
  karar: null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false,
};

function ac(k: TestKullanicisi, kayitlar: TestKayitlari = {}, bekleyen: KmIlkParcaBekleyenCevabi = { emirler: [] }, hatali: KmHataliBekleyenCevabi = { kayitlar: [] }) {
  const s = kmAc('', k, kayitlar);
  const asil = s.fetch.getMockImplementation();
  s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if (yol === '/kalite-merkezi/ilk-parca/bekleyenler') return json(200, bekleyen);
    if (yol === '/kalite-merkezi/hatali/bekleyenler') {
      const verilen = new Set(s.yazmalar.map((y) => y.yol));
      return json(200, { kayitlar: hatali.kayitlar.filter((h) => !verilen.has(`/kalite-merkezi/hatali/${String(h.id)}/karar`)) });
    }
    if (yol === '/kalite-merkezi/hatali/5/karar') {
      s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) });
      return json(200, { kayit: { ...HATALI, karar: 'hurda' }, uyari: null });
    }
    if (yol === '/kalite-merkezi/ilk-parca/7/karar') {
      s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) });
      return json(200, { adet: 1 });
    }
    return asil ? asil(adres, istek) : json(404, {});
  });
  return s;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('Bugün görev listesi', () => {
  it('termini geçen DÖF kırmızı öncelikte, 7 günden uzak ve kapalı termin listede yok', () => {
    const veri = veriKur({
      capa: [
        { _id: 'c1', no: 'DOF-001', baslik: 'Çapak', durum: 'Açık', termin: gunSonra(-2), sorumlu: 'Deneme Sorumlu' },
        { _id: 'c2', no: 'DOF-002', baslik: 'Uzak', durum: 'Açık', termin: gunSonra(30) },
        { _id: 'c3', no: 'DOF-003', baslik: 'Kapalı', durum: 'Kapalı', termin: gunSonra(-5) },
      ],
    });
    const g = bugunGorevleri(veri, true);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ oncelik: 0, grup: 'Düzeltici faaliyetler', baslik: 'DOF-001: Çapak', alt: 'Termin 2 gün geçti | Deneme Sorumlu' });
    expect(g[0]?.eylem).toEqual({ tur: 'gorunum', gorunum: 'dof', gecis: { ac: 'c1' } });
  });

  it('gruplar en acil görevlerine göre sıralanır; sayaç acil (0-1) işleri sayar', () => {
    const veri = veriKur({
      insp: [{ _id: 'i1', no: 'MU-1', tur: 'Final', parcaNo: 'DNM-01', adimli: true, sonuc: 'Devam ediyor', chars: [{ olcum: '1' }, { olcum: '' }] }],
      cizim: [{ _id: 'r1', parcaNo: 'DNM-02', dosyaAdi: 'resim.pdf', balonlar: [] }],
      frm: [{ _id: 'f1', kod: 'KF-05', ad: 'Deneme formu', durum: 'Onay bekliyor', tarih: bugun() }],
    });
    const g = bugunGorevleri(veri, true);
    expect(gruplara(g).map((x) => x.grup)).toEqual(['Yarım kalan ölçümler', 'Onay bekleyen formlar', 'Hazırlık']);
    expect(g[0]).toMatchObject({ alt: expect.stringMatching(/^1\/2 ölçüldü/), eylem: { tur: 'yol', yol: STUDYO_YOLU } });
    expect(BugunSayaci?.(veri)).toEqual({ n: 1, kotu: true });
    expect(BugunSayaci?.(veriKur())).toEqual({ n: 0, kotu: false });
  });

  it('karar bekleyen ürün karantina kaleminin hedefine gider', () => {
    const veri = veriKur({ ncr: [{ _id: 'n1', no: 'NCR-1', parcaNo: 'DNM-01', durum: 'Açık', ciddiyet: 'Kritik', miktar: 5, tarih: gunSonra(-3) }] });
    expect(bugunGorevleri(veri, false)[0]).toMatchObject({
      oncelik: 0, grup: 'Karar bekleyen ürünler', baslik: 'DNM-01: MRB kararı bekliyor', alt: 'NCR-1 | 5 adet | 3 gündür bekliyor',
      eylemMetni: 'Karar ver', eylem: { tur: 'gorunum', gorunum: 'uygunsuzluklar', gecis: { ac: 'n1' } },
    });
  });

  it('yazamayana NCR açtırmaz: karar bekleyen ürün yalnız görünüme götürür (KM-5, 1779d)', () => {
    const veri = veriKur({ lot: [{ _id: 'l1', no: 'LOT-1', parcaNo: 'DNM-01', lotNo: 'L-1', karar: 'Ret', N: 50, tarih: gunSonra(-1) }] });
    expect(bugunGorevleri(veri, true)[0]).toMatchObject({ eylemMetni: 'NCR aç', eylem: { gecis: { ac: 'yeni' } } });
    const g = bugunGorevleri(veri, true, false)[0];
    expect(g).toMatchObject({ eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'uygunsuzluklar' } });
    expect(g?.eylem).not.toHaveProperty('gecis');
  });

  it('geçersiz kalibrasyonlu cihaz Kalibrasyon sayfasına gönderir; kullanım dışı cihaz listede yok', () => {
    const veri = veriKur({
      dev: [{ _id: 'd1', kod: 'CH-1', ad: 'Kumpas', sonKal: ayEkle(bugun(), -24), periyot: 12 }, { _id: 'd2', kod: 'CH-2', ad: 'Mikrometre', kullanimDisi: true }],
    });
    const g = bugunGorevleri(veri, false);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ oncelik: 1, eylemMetni: 'Kalibrasyon kaydet', eylem: { tur: 'yol', yol: KALIBRASYON_YOLU } });
  });

  it('form onayı yalnız onaylayabilene "Onayla" der ve onay penceresini açar; ötekine kaydı görüntületir', () => {
    const veri = veriKur({ frm: [{ _id: 'f1', kod: 'KF-05', ad: 'Form', durum: 'Onay bekliyor' }] });
    expect(bugunGorevleri(veri, true)[0]).toMatchObject({ eylemMetni: 'Onayla', eylem: { tur: 'formOnayi', kayit: { _id: 'f1' } } });
    expect(bugunGorevleri(veri, false)[0]).toMatchObject({ eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'formlar', gecis: { ac: 'f1' } } });
  });
});

describe('Bugün ekranı', () => {
  it('bekleyen iş yokken boş durumu ve Kalite işleri başlığını gösterir', async () => {
    ac(MUAYENECI);
    expect(await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' })).toBeTruthy();
    expect(screen.getByText(/^Bekleyen iş yok/)).toBeTruthy();
  });

  it('görev düğmesi ilgili görünümü açar', async () => {
    ac(MUAYENECI, { capa: [{ _id: 'c1', no: 'DOF-001', baslik: 'Çapak', durum: 'Açık', termin: gunSonra(-1) }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Aç' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/dof'); });
  });

  it('form "Onayla" onay penceresini açar; karar ve not onaylayan yazılmadan gider', async () => {
    const s = ac(MUHENDIS, { frm: [{ _id: 'f1', kod: 'KF-05', ad: 'Deneme formu', durum: 'Onay bekliyor', onaylayan: 'Eski' }] });
    const grup = await screen.findByRole('region', { name: 'Kalite işleri' });
    fireEvent.click(within(grup).getByRole('button', { name: 'Onayla' }));
    const pencere = screen.getByRole('dialog', { name: 'KF-05 onayı' });
    fireEvent.change(within(pencere).getByLabelText('Karar'), { target: { value: 'Düzeltme için iade et' } });
    fireEvent.change(within(pencere).getByLabelText('Not'), { target: { value: 'Eksik imza' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(kayitYazmalari(s.yazmalar, 'frm')).toHaveLength(1); });
    const govde = (kayitYazmalari(s.yazmalar, 'frm')[0]?.govde as { govde: Record<string, unknown> }).govde;
    expect(govde).toMatchObject({ kod: 'KF-05', durum: 'Taslak', onayNot: 'Eksik imza' });
    expect(govde).not.toHaveProperty('onaylayan');
    expect(await screen.findByText('Form düzeltme için iade edildi')).toBeTruthy();
  });

  it('cihaz görevi Kalibrasyon sayfasına (eski ekrana) gider', async () => {
    ac(MUAYENECI, { dev: [{ _id: 'd1', kod: 'CH-1', ad: 'Kumpas', sonKal: ayEkle(bugun(), -24), periyot: 12 }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Kalibrasyon kaydet' }));
    expect(await screen.findByText('eski ekran')).toBeTruthy();
  });

  it('kısayollar yazabilene görünür ve yeni kayıt görünümünü açar; yalnız okuyan görmez', async () => {
    ac(MUAYENECI);
    fireEvent.click(await screen.findByRole('button', { name: /Uygunsuzluk bildir/ }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/uygunsuzluklar'); });
    cleanup();
    ac(OKUYAN);
    await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' });
    expect(screen.queryByRole('region', { name: 'Hızlı işler' })).toBeNull();
  });

  it('ölçüm kısayolu Resim ve modeller listesine gider (597 a, 799)', async () => {
    ac(MUAYENECI);
    fireEvent.click(await screen.findByRole('button', { name: /^Ölçüm yap/ }));
    expect(await screen.findByRole('heading', { name: 'Resim ve modeller' })).toBeTruthy();
  });

  it('kabuktaki atölye modu özet şeridini gizler', async () => {
    ac(MUAYENECI);
    expect(await screen.findByRole('region', { name: 'Özet' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Atölye modu' }));
    expect(screen.queryByRole('region', { name: 'Özet' })).toBeNull();
  });
});

describe('İlk parça kararı', () => {
  it('onaylayabilen görür ve onaylar', async () => {
    const s = ac(MUHENDIS, {}, BEKLEYEN);
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    expect(within(bolum).getByText('UE-0007 · Op 20')).toBeTruthy();
    expect(within(bolum).getByText('DNM-01 Deneme mili')).toBeTruthy();
    fireEvent.click(within(bolum).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(s.yazmalar).toContainEqual({ yol: '/kalite-merkezi/ilk-parca/7/karar', govde: { karar: 'onay', isEmriId: 70 } }); });
    expect(await screen.findByText('İlk parça onaylandı: 1 adet')).toBeTruthy();
    // Karar tekrar korumalıdır: istek kimliğiyle gider.
    const karar = s.fetch.mock.calls.find(([adres]) => String(adres).endsWith('/ilk-parca/7/karar'));
    expect(new Headers((karar?.[1] as RequestInit | undefined)?.headers).get('istek-kimligi')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('ret onay penceresinden sonra gönderilir; Vazgeç göndermez', async () => {
    const s = ac(YONETICI, {}, BEKLEYEN);
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    fireEvent.click(within(bolum).getByRole('button', { name: 'Reddet' }));
    expect(screen.getByRole('dialog', { name: 'İlk parça reddi' }).textContent).toContain('UE-0007 emrinin Op 20 adımında karar bekleyen 1 adedi');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'İlk parça reddi' })).getByRole('button', { name: 'Vazgeç' }));
    expect(s.yazmalar).toEqual([]);
    fireEvent.click(within(bolum).getByRole('button', { name: 'Reddet' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'İlk parça reddi' })).getByRole('button', { name: 'Reddet' }));
    await waitFor(() => { expect(s.yazmalar).toContainEqual({ yol: '/kalite-merkezi/ilk-parca/7/karar', govde: { karar: 'ret', isEmriId: 70 } }); });
  });

  it('onay yetkisi olmayan kişide liste istenmez ve bölüm çizilmez', async () => {
    const s = ac(MUAYENECI, {}, BEKLEYEN);
    await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' });
    expect(screen.queryByText('UE-0007 · Op 20')).toBeNull();
    expect(s.fetch.mock.calls.some(([a]) => String(a).includes('ilk-parca'))).toBe(false);
  });
});

describe('Hatalı parça kararı', () => {
  it('4019: makinesi bilinmeyen (eski) kayıtta listede makine "—", pencerede "bilinmiyor"', async () => {
    ac(MUHENDIS, {}, { emirler: [] }, { kayitlar: [{ ...HATALI, makine: null }] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    expect(within(bolum).getByText(/Çıktığı makine —/)).toBeTruthy();
    fireEvent.click(within(bolum).getByRole('button', { name: 'Karar ver' }));
    expect(within(await screen.findByRole('dialog')).getByText(/çıktığı makine bilinmiyor: 2 adet/)).toBeTruthy();
  });

  it('4694: hatalı parçanın kendi lotu listede görünür; lotsuz kayıtta lot yazılmaz', async () => {
    ac(MUHENDIS, {}, { emirler: [] }, { kayitlar: [{ ...HATALI, lot: { karantina: 'UL-2600001-H', dogan: null } }, { ...HATALI, id: 6, uretimEmri: { ...HATALI.uretimEmri, emirNo: 'UE-0008' } }] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    const satir = async (no: string) => (await within(bolum).findAllByText(`${no} · Op 20`))[0]!.closest('tr')!;
    expect(within(await satir('UE-0007')).getByText('UL-2600001-H')).toBeTruthy();
    expect(within(await satir('UE-0008')).queryByText(/UL-/)).toBeNull();
  });

  it('onaylayabilen kararı pencereden verir; NCR sıradaki numarayla ve tekrar korumalı gider', async () => {
    const s = ac(MUHENDIS, { ncr: [{ no: `NCR-${String(new Date().getFullYear())}-0004` }] }, { emirler: [] }, { kayitlar: [HATALI] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    expect(within(bolum).getByText('UE-0007 · Op 20')).toBeTruthy();
    expect(within(bolum).getByText('DNM-01')).toBeTruthy();
    // 4644: tek tabloda açık NCR'nin MRB satırı da "Karar ver" der; düğme hatalı parça satırından alınır.
    fireEvent.click(within(within(bolum).getByText('UE-0007 · Op 20').closest('tr')!).getByRole('button', { name: 'Karar ver' }));
    const pencere = screen.getByRole('dialog', { name: 'Hatalı parça kararı' });
    // 4019: parçanın çıktığı makine listede ve pencerede.
    expect(within(bolum).getByText(/Kalitede, karar bekliyor · Takım kırılması · Çıktığı makine CNC-04 Torna/)).toBeTruthy();
    expect(within(pencere).getByText(/çıktığı makine CNC-04 Torna:/)).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/^Karar/), { target: { value: 'hurda' } });
    fireEvent.change(within(pencere).getByLabelText(/^Ciddiyet/), { target: { value: 'Majör' } });
    fireEvent.change(within(pencere).getByLabelText('Gerekçe'), { target: { value: 'Kurtarılamaz' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı yaz' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/hatali/5/karar')).toBe(true); });
    const yazma = s.yazmalar.find((y) => y.yol === '/kalite-merkezi/hatali/5/karar');
    expect(yazma?.govde).toMatchObject({ karar: 'hurda', ciddiyet: 'Majör', not: 'Kurtarılamaz', ncrNo: `NCR-${String(new Date().getFullYear())}-0005` });
    expect(String((yazma?.govde as { ncrKimlik?: unknown }).ncrKimlik)).toMatch(/^ncr-/);
    const karar = s.fetch.mock.calls.find(([adres]) => String(adres).endsWith('/hatali/5/karar'));
    expect(new Headers((karar?.[1] as RequestInit | undefined)?.headers).get('istek-kimligi')).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => { expect(screen.queryByText('UE-0007 · Op 20')).toBeNull(); });
  });

  it('1211: şartlı kabulde not alanı şart olur ve zorunludur; kabul seçenekleri listededir', async () => {
    const s = ac(MUHENDIS, { ncr: [] }, { emirler: [] }, { kayitlar: [HATALI] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    fireEvent.click(within(bolum).getByRole('button', { name: 'Karar ver' }));
    const pencere = screen.getByRole('dialog', { name: 'Hatalı parça kararı' });
    const secim = within(pencere).getByLabelText(/^Karar/);
    fireEvent.change(within(pencere).getByLabelText(/^Ciddiyet/), { target: { value: 'Minör' } });
    expect(within(secim).getByRole('option', { name: 'Kabul (olduğu gibi)' })).toBeTruthy();
    fireEvent.change(secim, { target: { value: 'sartli_kabul' } });
    const sart = within(pencere).getByLabelText(/Şart/);
    expect((sart as HTMLTextAreaElement).required).toBe(true);
    fireEvent.change(sart, { target: { value: 'Çapak alınarak kullanılır' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı yaz' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/hatali/5/karar')).toBe(true); });
    expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/hatali/5/karar')?.govde).toMatchObject({ karar: 'sartli_kabul', not: 'Çapak alınarak kullanılır' });
  });

  it('2754 a/a: pencere karar ve ciddiyet seçimsiz açılır; ikisi seçilmeden yazılmaz', async () => {
    const s = ac(MUHENDIS, { ncr: [] }, { emirler: [] }, { kayitlar: [HATALI] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    fireEvent.click(within(bolum).getByRole('button', { name: 'Karar ver' }));
    const pencere = screen.getByRole('dialog', { name: 'Hatalı parça kararı' });
    const karar = within(pencere).getByLabelText(/^Karar/) as HTMLSelectElement;
    const ciddiyet = within(pencere).getByLabelText(/^Ciddiyet/) as HTMLSelectElement;
    expect(karar.value).toBe('');
    expect(ciddiyet.value).toBe('');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı yaz' }));
    expect(within(pencere).getByText('Karar seçin.')).toBeTruthy();
    expect(within(pencere).getByText('Ciddiyet seçin.')).toBeTruthy();
    fireEvent.change(karar, { target: { value: 'kabul' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı yaz' }));
    expect(within(pencere).queryByText('Karar seçin.')).toBeNull();
    expect(within(pencere).getByText('Ciddiyet seçin.')).toBeTruthy();
    expect(s.yazmalar.some((y) => y.yol.includes('/hatali/'))).toBe(false);
    fireEvent.change(ciddiyet, { target: { value: 'Kritik' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı yaz' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/hatali/5/karar')).toBe(true); });
    expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/hatali/5/karar')?.govde).toMatchObject({ karar: 'kabul', ciddiyet: 'Kritik' });
  });

  it('2753: arşivdeki emrin hatalı kaydında rework seçeneği yoktur; pencere seçimsiz açılır', async () => {
    ac(MUHENDIS, { ncr: [] }, { emirler: [] }, { kayitlar: [{ ...HATALI, arsivde: true }] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    fireEvent.click(within(bolum).getByRole('button', { name: 'Karar ver' }));
    const pencere = screen.getByRole('dialog', { name: 'Hatalı parça kararı' });
    const secim = within(pencere).getByLabelText(/^Karar/) as HTMLSelectElement;
    expect(secim.value).toBe('');
    expect(within(secim).queryByRole('option', { name: /Rework/ })).toBeNull();
    expect(within(secim).getByRole('option', { name: 'Hurda' })).toBeTruthy();
    expect(within(pencere).getByText('Emir arşivde; rework verilemez, hurda, red ya da kabul verin.')).toBeTruthy();
  });

  // 4322 a: hurda ve red eksik adet bırakır; emir açabilen kişiye bildirim telafi açılışını önerir (emir sayfasının penceresi).
  const EMIR_ACAN: TestKullanicisi = { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'uretim-emirleri.emir-ac'] } };
  async function kararVer(karar: string) {
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    fireEvent.click(within(bolum).getByRole('button', { name: 'Karar ver' }));
    const pencere = screen.getByRole('dialog', { name: 'Hatalı parça kararı' });
    fireEvent.change(within(pencere).getByLabelText(/^Karar/), { target: { value: karar } });
    fireEvent.change(within(pencere).getByLabelText(/^Ciddiyet/), { target: { value: 'Majör' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı yaz' }));
    await screen.findByText(/UE-0007: 2 adet/);
  }

  it('4322: hurda kararından sonra emir açabilene "Telafi emri aç" önerilir; emir sayfasında telafi penceresine gider', async () => {
    ac(EMIR_ACAN, { ncr: [] }, { emirler: [] }, { kayitlar: [HATALI] });
    await kararVer('hurda');
    fireEvent.click(screen.getByRole('button', { name: 'Telafi emri aç' }));
    // Adres arama kısmı (islem=telafi) Telafi.test.tsx'te pencereyi açar; burada yol okunur.
    await waitFor(() => { expect(kmAdresi()).toBe('/uretim-emirleri/7'); });
  });

  it('4322: emir açamayana ve eksik bırakmayan kararda (kabul) telafi önerilmez', async () => {
    ac(MUHENDIS, { ncr: [] }, { emirler: [] }, { kayitlar: [HATALI] });
    await kararVer('red');
    expect(screen.queryByRole('button', { name: 'Telafi emri aç' })).toBeNull();
    cleanup();
    ac(EMIR_ACAN, { ncr: [] }, { emirler: [] }, { kayitlar: [HATALI] });
    await kararVer('kabul');
    expect(screen.queryByRole('button', { name: 'Telafi emri aç' })).toBeNull();
  });

  it('arşivde olmayan emrin hatalı kaydında rework seçilebilir', async () => {
    ac(MUHENDIS, { ncr: [] }, { emirler: [] }, { kayitlar: [{ ...HATALI, arsivde: false }] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    fireEvent.click(within(bolum).getByRole('button', { name: 'Karar ver' }));
    const pencere = screen.getByRole('dialog', { name: 'Hatalı parça kararı' });
    expect(within(within(pencere).getByLabelText(/^Karar/)).getByRole('option', { name: /Rework/ })).toBeTruthy();
    expect(within(pencere).queryByText('Emir arşivde; rework verilemez, hurda, red ya da kabul verin.')).toBeNull();
  });

  it('onay yetkisi olmayan kişide liste istenmez ve bölüm çizilmez', async () => {
    const s = ac(MUAYENECI, {}, { emirler: [] }, { kayitlar: [HATALI] });
    await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' });
    expect(screen.queryByText('UE-0007 · Op 20')).toBeNull();
    expect(s.fetch.mock.calls.some(([a]) => String(a).includes('/hatali/'))).toBe(false);
  });
});
