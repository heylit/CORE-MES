import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmHataliBekleyenCevabi, KmIlkParcaBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { herIstegiDusur } from '../../../../ortak/arayuz/dusen-istek-test-ortak.ts';
import { ayEkle, bugun, isoGun } from '../kurallar.ts';
import { OLCU_ALETLERI_YOLU } from '../sekmeler.ts';
import { BOS_LISTELER, isAc, isSatiri, kayitYazmalari, kmAc, kmAdresi, MUAYENECI, MUHENDIS, OKUYAN, YONETICI, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';
import type { KmVerisi } from '../veri.ts';
import { BugunSayaci } from './index.tsx';
import { bugunGorevleri } from './gorevler.ts';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// Kayıtlar ve adlar sentetiktir.
const gunSonra = (n: number): string => { const t = new Date(); t.setDate(t.getDate() + n); return isoGun(t); };
const veriKur = (ek: Partial<KmVerisi> = {}): KmVerisi => ({
  ncr: [], capa: [], insp: [], dev: [], sup: [], frm: [], lot: [], tpl: [], spc: [], cizim: [], parca: [], belge: [], emir: [], bayrak: [], vir: [],
  ayarlar: {}, kisi: 'Deneme Kişi', ...ek,
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const ONAYLA = 'Onayla';
const PANEL = 'İlk parça · UE-0007 · Op 20';
const BEKLEYEN: KmIlkParcaBekleyenCevabi = { emirler: [{ uretimEmriId: 7, isEmriId: 70, opNo: 20, emirNo: 'UE-0007', parcaNo: 'DNM-01', parcaAd: 'Deneme mili', adet: 20, kararBekleyenAdet: 1 }] };

// Ortak sahte sunucunun üstüne ilk parça uçları: bekleyen liste ve karar (geçen adet döner).
const HATALI: KmHataliBekleyenCevabi['kayitlar'][number] = {
  id: 5, uretimEmri: { id: 7, emirNo: 'UE-0007', parcaNo: 'DNM-01', parcaAd: 'Deneme mili' }, isEmri: { id: 70, opNo: 20, ad: 'Tornalama' },
  hedefEmir: { id: 8, emirNo: 'UE-0007-K1' }, kaliteIsEmriId: 80, reworkIsEmriId: 81, hurdaNedeni: { id: 3, kod: 'TK', ad: 'Takım kırılması' },
  adet: 2, aciklama: null, kisi: { id: 9, ad: 'Deneme Operatör' }, makine: { id: 4, kod: 'CNC-04', ad: 'Torna' }, zaman: '2026-10-28T08:00:00.000Z',
  karar: null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false,
};

function ac(k: TestKullanicisi, kayitlar: TestKayitlari = {}, bekleyen: KmIlkParcaBekleyenCevabi = { emirler: [] }, hatali: KmHataliBekleyenCevabi = { kayitlar: [] }, kararCevabi = () => json(200, { adet: 1 })) {
  const s = kmAc('', k, kayitlar);
  const asil = s.fetch.getMockImplementation();
  s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if (yol === '/kalite-merkezi/ilk-parca/bekleyenler') return json(200, bekleyen);
    if (yol === '/kalite-merkezi/ilk-parca/7/olculer?isEmriId=70') return json(200, { malzemeNo: 5, opNo: 20, numuneId: null, olculer: [], sonOlcumId: null });
    if (yol === '/kalite-merkezi/hatali/bekleyenler') return json(200, hatali);
    if (yol === '/kalite-merkezi/ilk-parca/7/karar') {
      s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) });
      return kararCevabi();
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
    expect(g[0]).toMatchObject({ oncelik: 0, grup: 'Düzeltici faaliyetler', konu: 'Çapak', kayit: 'DOF-001', kisi: 'Deneme Sorumlu', termin: gunSonra(-2), olay: 'c1' });
    expect(g[0]?.eylem).toEqual({ tur: 'gorunum', gorunum: 'uygunsuzluklar', gecis: { ac: 'c1' } });
  });

  it('görevler aciliyet sırasıyla çıkar; sayaç acil (0-1) işleri sayar', () => {
    const veri = veriKur({
      insp: [{ _id: 'i1', no: 'MU-1', tur: 'Final', parcaNo: 'DNM-01', adimli: true, sonuc: 'Devam ediyor', chars: [{ olcum: '1' }, { olcum: '' }] }],
      cizim: [{ _id: 'r1', parcaNo: 'DNM-02', dosyaAdi: 'resim.pdf', balonlar: [] }],
      frm: [{ _id: 'f1', kod: 'KF-05', ad: 'Deneme formu', durum: 'Onay bekliyor', tarih: bugun() }],
    });
    const g = bugunGorevleri(veri, true);
    expect(g.map((x) => x.grup)).toEqual(['Yarım kalan ölçümler', 'Onay bekleyen formlar', 'Hazırlık']);
    expect(g[0]).toMatchObject({ alt: expect.stringMatching(/^1\/2 ölçüldü/), eylem: { tur: 'gorunum', gorunum: 'kayitlar', gecis: { ac: 'i1' } }, muayene: 'i1' });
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
    // 4877: alet kaydı bilinen cihaz doğrudan kendi kalibrasyon formunu açar.
    expect(bugunGorevleri({ ...veri, dev: [{ ...veri.dev[0]!, aletId: 12 }] }, false)[0]).toMatchObject({ eylem: { tur: 'yol', yol: '/kalite-merkezi/cihazlar?alet=12&form=kalibrasyon' } });
    const g = bugunGorevleri(veri, false);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ oncelik: 1, eylemMetni: 'Kalibrasyon kaydet', eylem: { tur: 'yol', yol: OLCU_ALETLERI_YOLU } });
  });

  it('form onayı yalnız onaylayabilene "Onayla" der ve onay penceresini açar; ötekine kaydı görüntületir', () => {
    const veri = veriKur({ frm: [{ _id: 'f1', kod: 'KF-05', ad: 'Form', durum: 'Onay bekliyor' }] });
    expect(bugunGorevleri(veri, true)[0]).toMatchObject({ eylemMetni: 'Onayla', eylem: { tur: 'formOnayi', kayit: { _id: 'f1' } } });
    expect(bugunGorevleri(veri, false)[0]).toMatchObject({ eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'kayitlar', gecis: { ac: 'f1' } } });
  });
});

describe('Bugün ekranı', () => {
  it('okunan her liste düşünce söylenir; "bekleyen iş yok" denmez (5178)', async () => {
    const adresler = await herIstegiDusur({
      sunucu: () => json(404, {}),
      ciz: () => {
        const dis = globalThis.fetch;
        const s = kmAc('', MUHENDIS);
        const ic = s.fetch.getMockImplementation()!;
        // Ortak sahte sunucu kendi fetch'ini kurar; düşen adres dıştakinden, ötekiler ortak sunucudan cevaplanır.
        s.fetch.mockImplementation(async (a: string, i?: RequestInit) => { const c = await dis(a, i); return c.status === 404 ? ic(a, i) : c; });
      },
      oturdu: () => { expect(screen.getByText(/^Bekleyen iş yok/)).toBeTruthy(); },
      // Bakılacak işler kendi sekmesidir, bekleyen işlerden değildir; düştüğü bakilacak.test.tsx'te söylenir.
      haric: /^\/(oturum|stok\/bakilacak-isler|kalite-merkezi\/(kimlik|degisiklikler|olcu-aletleri|emir-kaynaklari))$/, yasak: /[Bb]ekleyen iş yok/,
    });
    // Kırmızı kalanları ve parçaların etiketlerini yalnız Uygunsuzluk, karar özetlerini yalnız Kayıtlar sayfası, PPAP dosyalarını yalnız Parçalar, hatalı parça oranını yalnız göstergeler okur.
    expect(adresler).toEqual(expect.arrayContaining([...Object.keys(BOS_LISTELER).filter((a) => !['/stok/bakilacak-isler', '/kalite-merkezi/kirmizi-kalanlar', '/kalite-merkezi/uygunsuzluk-etiketleri', '/kalite-merkezi/karar-ozetleri', '/kalite-merkezi/ppap', '/kalite-merkezi/tedarikci-hatali-parca'].includes(a)), '/kalite-merkezi/ilk-parca/bekleyenler']));
  });

  it('kararı bekleyen liste gelmeyince süzgeç sayısı yazılmaz, gelen satırlar ve kendi sayıları durur (5178)', async () => {
    const s = ac(MUHENDIS, {}, BEKLEYEN);
    const asil = s.fetch.getMockImplementation()!;
    s.fetch.mockImplementation(async (a: string, i?: RequestInit) => (a.endsWith('/hatali/bekleyenler') ? json(500, { kod: 'SUNUCU', mesaj: 'ORN' }) : asil(a, i)));
    expect((await screen.findByRole('alert')).textContent).toContain('Alınamadı: Hatalı parçalar.');
    await isSatiri('UE-0007');
    // Hatalı parça "Hatalı parça" süzgecindedir; "Karar" süzgecinin sayısı eksiksizdir.
    expect(within(screen.getByRole('group', { name: 'İş türü' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Tümü', 'Karar 1']);
  });

  it('bekleyen iş yokken boş durumu ve Kalite işleri başlığını gösterir', async () => {
    ac(MUAYENECI);
    expect(await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' })).toBeTruthy();
    expect(await screen.findByText(/^Bekleyen iş yok/)).toBeTruthy();
  });

  it('DÖF işi kaydın penceresini listenin üstünde açar', async () => {
    ac(MUAYENECI, { capa: [{ _id: 'c1', no: 'DOF-001', baslik: 'Çapak', durum: 'Açık', termin: gunSonra(-1) }] });
    await isAc('Çapak');
    expect(await screen.findByRole('dialog', { name: /DOF-001/ })).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi');
  });

  it('form onayı pencerede verilir; iade notu gider, onaylayan yazılmaz', async () => {
    const s = ac(MUHENDIS, { frm: [{ _id: 'f1', kod: 'KF-05', ad: 'Deneme formu', durum: 'Onay bekliyor', onaylayan: 'Eski' }] });
    await isAc('KF-05');
    const pencere = within(await screen.findByRole('dialog', { name: 'Form onayı · KF-05' }));
    fireEvent.change(pencere.getByLabelText('Karar'), { target: { value: 'Düzeltme için iade et' } });
    fireEvent.change(pencere.getByLabelText('Not'), { target: { value: 'Eksik imza' } });
    fireEvent.click(pencere.getByRole('button', { name: 'İade et' }));
    await waitFor(() => { expect(kayitYazmalari(s.yazmalar, 'frm')).toHaveLength(1); });
    const govde = (kayitYazmalari(s.yazmalar, 'frm')[0]?.govde as { govde: Record<string, unknown> }).govde;
    expect(govde).toMatchObject({ kod: 'KF-05', durum: 'Taslak', onayNot: 'Eksik imza' });
    expect(govde).not.toHaveProperty('onaylayan');
  });

  it('kalibrasyonu geçen aletin penceresi nedenini yazar ve kalibrasyon formuna götürür', async () => {
    ac(MUAYENECI, { dev: [{ _id: 'd1', kod: 'CH-1', ad: 'Kumpas', sonKal: ayEkle(bugun(), -24), periyot: 12 }] });
    await isAc('CH-1');
    fireEvent.click(await screen.findByRole('button', { name: 'Kalibrasyon kaydet' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/cihazlar'); });
  });

  it('"Uygunsuzluk bildir" ve "Yeni" yalnız yazabilende vardır; bildirim listenin üstünde açılır', async () => {
    ac(MUAYENECI);
    fireEvent.click(await screen.findByRole('button', { name: 'Uygunsuzluk bildir' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi');
    cleanup();
    ac(OKUYAN);
    await screen.findByText('Bekleyen iş yok.');
    expect(screen.queryByRole('button', { name: 'Uygunsuzluk bildir' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni kayıt' })).toBeNull();
  });

  it('"Yeni" menüsü emirsiz ölçümü Kayıtlar\'da boş formla açar', async () => {
    ac(MUAYENECI);
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni kayıt' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Emirsiz ölçüm' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/kayitlar'); });
  });
});

describe('Kabul muayenesi durdurulan parça (5682)', () => {
  const lot = (parcaNo: string, tedarikci = '') => [1, 2, 3, 4, 5, 6, 7].map((i) => ({ _id: `${parcaNo}${i}`, no: `${parcaNo}-${i}`, tarih: `2026-01-0${i}`, parcaNo, tedarikci, anahtar: `${parcaNo}|${tedarikci || 'IC'}`, karar: 'Ret', N: 100 }));

  it('satır onayı doğrudan açar, açık emir gerekmez; parça sunucuya gider. Tedarikçili eski anahtar satır açmaz', async () => {
    const e = kmAc('', MUHENDIS, { lot: [...lot('ORN-D1'), ...lot('ORN-D2', 's1')] });
    await isAc(/Kabul muayenesi durduruldu.*ORN-D1|ORN-D1.*Kabul muayenesi durduruldu/);
    const onay = within(await screen.findByRole('dialog', { name: 'Kabul muayenesini yeniden başlat' }));
    expect(onay.getByText(/ORN-D1/)).toBeTruthy();
    fireEvent.click(onay.getByRole('button', { name: 'Yeniden başlat' }));
    await waitFor(() => { expect(e.yazmalar).toEqual([{ yol: '/kalite-merkezi/lotlar/yeniden-baslat', govde: { parcaNo: 'ORN-D1' } }]); });
    expect(screen.getAllByText('Kabul muayenesi durduruldu')).toHaveLength(1);
  });

  it('onaylayamayana yeniden başlatma açılmaz', async () => {
    kmAc('', MUAYENECI, { lot: lot('ORN-D1') });
    await isAc('Kabul muayenesi durduruldu');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Üretim emirleri' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/is-emirleri'); });
    expect(screen.queryByRole('button', { name: 'Yeniden başlat' })).toBeNull();
  });
});

describe('İlk parça kararı', () => {
  const ilkParcaAc = async () => { await isAc('UE-0007'); return within(await screen.findByRole('dialog', { name: PANEL })); };

  it('onaylayabilen satırda üretimi durdurduğunu görür, pencerede onaylar', async () => {
    const s = ac(MUHENDIS, {}, BEKLEYEN);
    const satir = await isSatiri('UE-0007');
    expect(satir.textContent).toMatch(/Op 20 ilk parça onayı.*Üretimi durduruyor.*DNM-01.*Deneme mili/);
    fireEvent.click(await (await ilkParcaAc()).findByRole('button', { name: ONAYLA }));
    await waitFor(() => { expect(s.yazmalar).toContainEqual({ yol: '/kalite-merkezi/ilk-parca/7/karar', govde: expect.objectContaining({ karar: 'onay', isEmriId: 70 }) }); });
    expect(await screen.findByText(/İlk parça onaylandı: 1 adet/)).toBeTruthy();
    // Karar tekrar korumalıdır: istek kimliğiyle gider.
    const karar = s.fetch.mock.calls.find(([adres]) => String(adres).endsWith('/ilk-parca/7/karar'));
    expect(new Headers((karar?.[1] as RequestInit | undefined)?.headers).get('istek-kimligi')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('ret panelde gerekçeyle gönderilir; kapatmak ve boş gerekçe göndermez', async () => {
    const s = ac(YONETICI, {}, BEKLEYEN);
    fireEvent.click((await ilkParcaAc()).getByRole('button', { name: 'Kapat' }));
    const pencere = await ilkParcaAc();
    expect(await pencere.findByText(/Ret, bekleyen 1 adedi red olarak ayırır; geri alınamaz/)).toBeTruthy();
    fireEvent.click(pencere.getByRole('button', { name: 'Reddet' }));
    expect(await screen.findByText('Gerekçe yazın.')).toBeTruthy();
    expect(s.yazmalar).toEqual([]);
    fireEvent.change(pencere.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: ' Çap büyük ' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Reddet' }));
    await waitFor(() => { expect(s.yazmalar).toContainEqual({ yol: '/kalite-merkezi/ilk-parca/7/karar', govde: { karar: 'ret', isEmriId: 70, gerekce: 'Çap büyük', sonOlcumId: null } }); });
  });

  const olculu = (olcu: Partial<NonNullable<KmIlkParcaBekleyenCevabi['emirler'][number]['olcu']>>, ek: Partial<KmIlkParcaBekleyenCevabi['emirler'][number]> = {}): KmIlkParcaBekleyenCevabi => ({
    emirler: [{ ...BEKLEYEN.emirler[0]!, kararBekleyenAdet: 6, olcu: { durum: 'tam', beklenen: 5, girilen: 5, sinirDisi: 0, gerekceGerekli: false, olcen: 'Örnek Kaliteci', ...olcu }, ...ek }],
  });

  it('4901: ölçüsü tam ilk parça gerekçesiz onaylanır', async () => {
    const s = ac(MUHENDIS, {}, olculu({}));
    expect((await isSatiri('UE-0007')).textContent).toContain('5/5 ölçü');
    fireEvent.click(await (await ilkParcaAc()).findByRole('button', { name: ONAYLA }));
    await waitFor(() => { expect(s.yazmalar).toContainEqual({ yol: '/kalite-merkezi/ilk-parca/7/karar', govde: expect.objectContaining({ karar: 'onay', isEmriId: 70 }) }); });
  });

  it('4901: ölçüsü eksikken onay gerekçe ister; sunucu geri çevirirse pencere ve yazı durur, özet yenilenir', async () => {
    const bekleyen = olculu({ durum: 'eksik', girilen: 3, gerekceGerekli: true });
    const s = ac(MUHENDIS, {}, bekleyen, { kayitlar: [] }, () => json(409, { kod: 'CAKISMA', mesaj: 'Ölçü değişti.' }));
    expect((await isSatiri('UE-0007')).textContent).toContain('3/5 ölçü');
    const pencere = await ilkParcaAc();
    expect(await pencere.findByText(/Onayla 6 parça sağlam olur; ölçüler yalnız ilk parçanındır\. İlk parça: 3\/5 ölçü\. Ölçen: Örnek Kaliteci\./)).toBeTruthy();
    fireEvent.click(pencere.getByRole('button', { name: 'Gerekçeyle onayla' }));
    expect(await screen.findByText('Gerekçe yazın.')).toBeTruthy();
    expect(s.yazmalar).toEqual([]);
    Object.assign(bekleyen, olculu({ durum: 'sinirDisi', girilen: 5, sinirDisi: 1, gerekceGerekli: true }));
    const yazi = pencere.getByRole('textbox', { name: /Gerekçe/ }) as HTMLTextAreaElement;
    fireEvent.change(yazi, { target: { value: 'Müşteri onayı var' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Gerekçeyle onayla' }));
    await waitFor(() => { expect(s.yazmalar).toContainEqual({ yol: '/kalite-merkezi/ilk-parca/7/karar', govde: { karar: 'onay', isEmriId: 70, gerekce: 'Müşteri onayı var', sonOlcumId: null } }); });
    expect((await pencere.findAllByText(/5\/5 ölçü, 1 sınır dışı/)).length).toBeGreaterThan(0);
    expect(yazi.value).toBe('Müşteri onayı var');
  });

  it('4901: periyodik kararı bekleyen iş üretimi durduruyor görünmez, penceresinde karar düğmesi yoktur; uyarılı onayda uyarı görünür', async () => {
    ac(MUHENDIS, {}, olculu({}, { bekledigi: 'periyodik' }));
    const satir = await isSatiri('Periyodik numune kararını bekliyor');
    expect(satir.textContent).not.toContain('Üretimi durduruyor');
    const p = await ilkParcaAc();
    expect(await p.findByText(/"Numune ve lot" sekmesinde verilir/)).toBeTruthy();
    expect(p.queryByRole('button', { name: /onayla|Reddet/i })).toBeNull();
    cleanup();
    ac(MUHENDIS, {}, olculu({}), { kayitlar: [] }, () => json(200, { adet: 0, uyari: 'Parçalar periyodik kararı bekler.' }));
    fireEvent.click(await (await ilkParcaAc()).findByRole('button', { name: ONAYLA }));
    expect(await screen.findByText(/Parçalar periyodik kararı bekler\./)).toBeTruthy();
    expect(screen.queryByText(/İlk parça onaylandı/)).toBeNull();
  });

  it('onay yetkisi olmayan kişide liste istenmez ve bölüm çizilmez', async () => {
    const s = ac(MUAYENECI, {}, BEKLEYEN);
    await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' });
    expect(screen.queryByText('UE-0007')).toBeNull();
    expect(s.fetch.mock.calls.some(([a]) => String(a).includes('ilk-parca'))).toBe(false);
  });
});

describe('Hatalı parça kararı', () => {
  it('4694: hatalı parçanın kendi lotu listede görünür; lotsuz kayıtta lot yazılmaz', async () => {
    ac(MUHENDIS, {}, { emirler: [] }, { kayitlar: [{ ...HATALI, lot: { karantina: 'UL-2600001-H', dogan: null } }, { ...HATALI, id: 6, uretimEmri: { ...HATALI.uretimEmri, emirNo: 'UE-0008' } }] });
    expect((await isSatiri('UE-0007')).textContent).toMatch(/Op 20: Takım kırılması.*CNC-04.*UL-2600001-H/);
    const eski = await isSatiri('UE-0008');
    expect(within(eski).queryByText(/UL-/)).toBeNull();
    // Bildiren kişi işi bitirecek kişi değildir: "Kimde" boş kalır, ad ipucundadır.
    expect(within(eski).queryByText('Deneme Operatör')).toBeNull();
    expect(within(eski).getByTitle(/Bildiren: Deneme Operatör/)).toBeTruthy();
  });

  it('karar penceresi listede açılır; ölçüm ve kök neden kaydın inceleme formundadır', async () => {
    const s = ac(MUHENDIS, {}, { emirler: [] }, { kayitlar: [{ ...HATALI, id: 6, uretimEmri: { ...HATALI.uretimEmri, emirNo: 'UE-0006' } }, HATALI] });
    await isAc('UE-0007');
    const panel = await screen.findByRole('dialog', { name: 'Hatalı parça · UE-0007 · Op 20' });
    expect(kmAdresi()).toBe('/kalite-merkezi');
    fireEvent.click(within(panel).getByRole('button', { name: /^Ölçüm, fotoğraf ve kök neden/ }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/hatali-parcalar'); });
    await waitFor(() => { expect(s.fetch.mock.calls.some(([a]) => String(a).endsWith('/kalite-merkezi/hatali/5'))).toBe(true); });
    expect(s.yazmalar).toHaveLength(0);
  });

  it('onay yetkisi olmayan kişide liste istenmez ve bölüm çizilmez', async () => {
    const s = ac(MUAYENECI, {}, { emirler: [] }, { kayitlar: [HATALI] });
    await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' });
    expect(screen.queryByText('UE-0007')).toBeNull();
    expect(s.fetch.mock.calls.some(([a]) => String(a).includes('/hatali/'))).toBe(false);
  });
});
