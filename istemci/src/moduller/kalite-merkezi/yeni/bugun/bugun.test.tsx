import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmHataliBekleyenCevabi, KmIlkParcaBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { herIstegiDusur } from '../../../../ortak/arayuz/dusen-istek-test-ortak.ts';
import { ayEkle, bugun, isoGun } from '../kurallar.ts';
import { OLCU_ALETLERI_YOLU, STUDYO_YOLU } from '../sekmeler.ts';
import { BOS_LISTELER, kayitYazmalari, kmAc, kmAdresi, MUAYENECI, MUHENDIS, OKUYAN, YONETICI, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';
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
  ncr: [], capa: [], insp: [], dev: [], sup: [], frm: [], lot: [], tpl: [], spc: [], cizim: [], parca: [], belge: [], emir: [], bayrak: [], vir: [],
  ayarlar: {}, kisi: 'Deneme Kişi', ...ek,
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const AC = 'UE-0007 Op 20 ilk parça ölçülerini aç';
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
    // 4877: alet kaydı bilinen cihaz doğrudan kendi kalibrasyon formunu açar.
    expect(bugunGorevleri({ ...veri, dev: [{ ...veri.dev[0]!, aletId: 12 }] }, false)[0]).toMatchObject({ eylem: { tur: 'yol', yol: '/kalite-merkezi/cihazlar?alet=12&form=kalibrasyon' } });
    const g = bugunGorevleri(veri, false);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ oncelik: 1, eylemMetni: 'Kalibrasyon kaydet', eylem: { tur: 'yol', yol: OLCU_ALETLERI_YOLU } });
  });

  it('form onayı yalnız onaylayabilene "Onayla" der ve onay penceresini açar; ötekine kaydı görüntületir', () => {
    const veri = veriKur({ frm: [{ _id: 'f1', kod: 'KF-05', ad: 'Form', durum: 'Onay bekliyor' }] });
    expect(bugunGorevleri(veri, true)[0]).toMatchObject({ eylemMetni: 'Onayla', eylem: { tur: 'formOnayi', kayit: { _id: 'f1' } } });
    expect(bugunGorevleri(veri, false)[0]).toMatchObject({ eylemMetni: 'Görüntüle', eylem: { tur: 'gorunum', gorunum: 'formlar', gecis: { ac: 'f1' } } });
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
    // Kırmızı kalanları yalnız Uygunsuzluk, karar özetlerini yalnız Kayıtlar sayfası okur.
    expect(adresler).toEqual(expect.arrayContaining([...Object.keys(BOS_LISTELER).filter((a) => !['/stok/bakilacak-isler', '/kalite-merkezi/kirmizi-kalanlar', '/kalite-merkezi/karar-ozetleri'].includes(a)), '/kalite-merkezi/ilk-parca/bekleyenler']));
  });

  it('kararı bekleyen liste gelmeyince özet 0 değil "alınamadı" yazar, gelen satırlar ve kendi sayıları durur (5178)', async () => {
    const s = ac(MUHENDIS, {}, BEKLEYEN);
    const asil = s.fetch.getMockImplementation()!;
    s.fetch.mockImplementation(async (a: string, i?: RequestInit) => (a.endsWith('/hatali/bekleyenler') ? json(500, { kod: 'SUNUCU', mesaj: 'ORN' }) : asil(a, i)));
    expect((await screen.findByRole('alert')).textContent).toContain('Alınamadı: Hatalı parçalar.');
    expect(within(screen.getByRole('region', { name: 'Özet' })).getByText('Kalite kararı bekleyen: alınamadı').previousElementSibling?.textContent).toBe('—');
    expect(await screen.findByRole('button', { name: 'İlk parça 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tümü' })).toBeTruthy();
    expect(screen.getByText(/bekleyen işlerin bir kısmı alınamadı/)).toBeTruthy();
    expect(document.querySelector('.tc-km1-bugun')?.hasAttribute('data-eksik'), 'başlık uyarısıyla görünür').toBe(true);
  });

  it('bekleyen iş yokken boş durumu ve Kalite işleri başlığını gösterir', async () => {
    ac(MUAYENECI);
    expect(await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' })).toBeTruthy();
    expect(await screen.findByText(/^Bekleyen iş yok/)).toBeTruthy();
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

  it('alet görevi ölçü aletlerine gider', async () => {
    ac(MUAYENECI, { dev: [{ _id: 'd1', kod: 'CH-1', ad: 'Kumpas', sonKal: ayEkle(bugun(), -24), periyot: 12 }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Kalibrasyon kaydet' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/cihazlar'); });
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
    fireEvent.click(screen.getByRole('button', { name: 'Büyük yazı' }));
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

  it('ret panelde gerekçeyle gönderilir; kapatmak ve boş gerekçe göndermez', async () => {
    const s = ac(YONETICI, {}, BEKLEYEN);
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    expect(within(bolum).queryByRole('button', { name: 'Reddet' })).toBeNull();
    const panel = () => { fireEvent.click(within(bolum).getByRole('button', { name: AC })); return within(screen.getByRole('dialog', { name: PANEL })); };
    fireEvent.click(panel().getByRole('button', { name: 'Kapat' }));
    const pencere = panel();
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

  it('4901: ölçüsü tam ilk parça tek dokunuşla onaylanır', async () => {
    const s = ac(MUHENDIS, {}, olculu({}));
    expect(await screen.findByText('5/5 ölçü')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(s.yazmalar).toContainEqual({ yol: '/kalite-merkezi/ilk-parca/7/karar', govde: { karar: 'onay', isEmriId: 70 } }); });
  });

  it('4901: ölçüsü eksikken onay gerekçe ister; sunucu geri çevirirse pencere ve yazı durur, özet yenilenir', async () => {
    const bekleyen = olculu({ durum: 'eksik', girilen: 3, gerekceGerekli: true });
    const s = ac(MUHENDIS, {}, bekleyen, { kayitlar: [] }, () => json(409, { kod: 'CAKISMA', mesaj: 'Ölçü değişti.' }));
    expect(await screen.findByText('3/5 ölçü')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: AC }));
    const pencere = within(await screen.findByRole('dialog', { name: PANEL }));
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

  it('4901: periyodik kararı bekleyen satırda düğme yoktur, nedeni yazar; uyarılı onayda uyarı görünür', async () => {
    ac(MUHENDIS, {}, olculu({}, { bekledigi: 'periyodik' }));
    expect(await screen.findByText('Periyodik numune kararını bekliyor')).toBeTruthy();
    expect(screen.getByText(/"Numune ve lot" sekmesinde verilir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
    cleanup();
    ac(MUHENDIS, {}, olculu({}), { kayitlar: [] }, () => json(200, { adet: 0, uyari: 'Parçalar periyodik kararı bekler.' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    expect(await screen.findByText('Parçalar periyodik kararı bekler.')).toBeTruthy();
    expect(screen.queryByText(/İlk parça onaylandı/)).toBeNull();
  });

  it('onay yetkisi olmayan kişide liste istenmez ve bölüm çizilmez', async () => {
    const s = ac(MUAYENECI, {}, BEKLEYEN);
    await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' });
    expect(screen.queryByText('UE-0007 · Op 20')).toBeNull();
    expect(s.fetch.mock.calls.some(([a]) => String(a).includes('ilk-parca'))).toBe(false);
  });
});

describe('Hatalı parça kararı', () => {
  it('4019: makinesi bilinmeyen (eski) kayıtta makine "—"', async () => {
    ac(MUHENDIS, {}, { emirler: [] }, { kayitlar: [{ ...HATALI, makine: null }] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    await within(bolum).findAllByText('UE-0007 · Op 20');
    expect(within(bolum).getByText(/Çıktığı makine —/)).toBeTruthy();
  });

  it('4694: hatalı parçanın kendi lotu listede görünür; lotsuz kayıtta lot yazılmaz', async () => {
    ac(MUHENDIS, {}, { emirler: [] }, { kayitlar: [{ ...HATALI, lot: { karantina: 'UL-2600001-H', dogan: null } }, { ...HATALI, id: 6, uretimEmri: { ...HATALI.uretimEmri, emirNo: 'UE-0008' } }] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    const satir = async (no: string) => (await within(bolum).findAllByText(`${no} · Op 20`))[0]!.closest('tr')!;
    expect(within(await satir('UE-0007')).getByText('UL-2600001-H')).toBeTruthy();
    expect(within(await satir('UE-0008')).queryByText(/UL-/)).toBeNull();
  });

  it('"Karar ver" paneli listede açar; ölçüm ve kök neden kaydın inceleme formundadır', async () => {
    const s = ac(MUHENDIS, {}, { emirler: [] }, { kayitlar: [{ ...HATALI, id: 6, uretimEmri: { ...HATALI.uretimEmri, emirNo: 'UE-0006' } }, HATALI] });
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    const satir = (await within(bolum).findAllByText('UE-0007 · Op 20'))[0]!.closest('tr')!;
    fireEvent.click(within(satir).getByRole('button', { name: 'Karar ver' }));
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
    expect(screen.queryByText('UE-0007 · Op 20')).toBeNull();
    expect(s.fetch.mock.calls.some(([a]) => String(a).includes('/hatali/'))).toBe(false);
  });
});
