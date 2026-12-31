import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmEmirKaynagi, KmKararOzetleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { ayEkle, bugun } from '../kurallar.ts';
import { kayitYazmalari, kmAc, kmAdresi, kmAramasi, kmKayitIslemi, MUAYENECI, MUHENDIS, OKUYAN, YONETICI, type SunucuSecenegi, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';
import type { KmVerisi } from '../veri.ts';
import { sonKullanilanlar } from './FormSec.tsx';

// Kayıtlar (5365 KM11, KM12, KT3, KT4). Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const ESKI = ayEkle(bugun(), -30);
const KAYITLAR: TestKayitlari = {
  sup: [{ _id: 's1', kod: 'ORN-T1', ad: 'ORN firma' }],
  insp: [
    { _id: 'i1', no: 'MUA-2026-0001', tarih: '2026-10-01', tur: 'Final', parcaNo: 'ORN-P1', parcaAdi: 'ORN mil', rev: 'B', lot: 'ORN-L1', emir: 'ORN-UE-0042', sonuc: 'Kabul', muayeneci: 'ORN ölçen', tedarikci: 's1',
      chars: [{ ad: 'ORN çap', nominal: '10', olcum: '10.1', sonuc: 'NOK' }] },
    { _id: 'i2', no: 'MUA-2026-0002', tarih: '2026-10-02', tur: 'FAI', faiNeden: 'Yeni parça', parcaNo: 'ORN-P1', emir: 'ORN-UE-0042', sonuc: 'Ret' },
    { _id: 'i3', no: 'MUA-2026-0003', tarih: '2026-10-03', tur: 'Final', parcaNo: 'ORN-P1', sonuc: 'Beklemede' },
    { _id: 'i4', no: 'MUA-2020-0004', tarih: ESKI, tur: 'Final', parcaNo: 'ORN-P9', sonuc: 'Kabul', kapanis: ESKI },
  ],
  lot: [
    { _id: 'l1', no: 'LOT-2026-0001', tarih: '2026-10-04', parcaNo: 'ORN-P2', lotNo: 'ORN-L2', emir: 'ORN-UE-0042', karar: 'Kabul', N: 100, seviye: 'II', mj: '1.0' },
    { _id: 'l2', no: 'RESET-1', tip: 'reset', tarih: '2026-10-05' },
  ],
  frm: [
    { _id: 'f1', kod: 'KF-90', ad: 'ORN kontrol', tarih: '2026-10-06', durum: 'Taslak', dolduran: 'ORN dolduran' },
    { _id: 'f2', kod: 'KF-90', ad: 'ORN kontrol', tarih: '2026-10-05', durum: 'Onay bekliyor' },
    { _id: 'f3', kod: 'KF-90', ad: 'ORN kontrol', tarih: '2026-10-04', durum: 'Onaylandı' },
  ],
  belge: [{ _id: 'b1', ad: 'ORN-sertifika.pdf', tur: 'Malzeme sertifikası', tarih: '2026-10-07', gecerlilik: '2020-01-01', bagli: { col: 'lot', id: 'l1', no: 'LOT-2026-0001' } }],
  ncr: [{ _id: 'n1', no: 'NCR-2026-0001', durum: 'Açık', emir: 'ORN-UE-0042' }],
  emir: [{ _id: 'e9', no: 'ORN-ESKI-9', tip: 'İş emri', durum: 'Açık', parcaNo: 'ORN-P9' }],
};
const Z = '2026-10-08T09:00:00+03:00';
const OZET: KmKararOzetleriCevabi = {
  girisler: [{ malKabulSatirId: 12, gkkNo: 'GKK-2026-0012', malKabulNo: 'MK-1', iade: false, malzemeKod: 'ORN-H1', malzemeAd: 'ORN çubuk', birim: 'kg', partiEtiketi: 'ORN-HL1', tedarikciAdi: 'ORN firma', musteriAdi: null, siparisNo: 'ORN-S1',
    miktar: '10', kabulMiktar: '8', hataliMiktar: '2', gkkKisiAd: 'ORN kaliteci', gkkZaman: Z, karar: 'red', ncrNo: 'NCR-2026-0001', kararKisiAd: 'ORN karar', kararZaman: Z, iadeKarari: null }],
  fason: [{ uretimEmriId: 42, emirNo: 'ORN-UE-0042', opNo: 30, sonuc: 'sartli', miktar: '5', kisiAd: 'ORN kaliteci', zaman: Z, parcaNo: 'ORN-P1', parcaAd: 'ORN mil' }],
  hatalilar: [{ id: 12, uretimEmriId: 42, emirNo: 'ORN-UE-0042', parcaNo: 'ORN-P1', parcaAd: 'ORN mil', opNo: 20, lotNo: 'ORN-HTL-1', neden: 'ORN ölçü', adet: 2, karar: 'hurda', kararKisiAd: 'ORN karar', kararZamani: Z, ncrKimlik: 'n1' }], kesilen: [],
};
const emir = (id: number, no: string): KmEmirKaynagi => ({ kimlik: `ue-${String(id)}`, no, tip: 'İş emri', acik: true, malzemeNo: 7, parcaNo: 'ORN-P1', parcaAdi: 'ORN mil', miktar: 5, termin: null, firmaId: null, firmaAd: null });
const EMIRLER = [emir(42, 'ORN-UE-0042'), emir(142, 'ORN-UE-0142')];
const ozetUcu = (cevap: () => Response): SunucuSecenegi => ({ emirler: EMIRLER, uc: (_y, yol) => (yol === '/kalite-merkezi/karar-ozetleri' ? cevap() : null) });
const TAM = ozetUcu(() => new Response(JSON.stringify(OZET)));
const ac = (kim: TestKullanicisi = YONETICI, sorgu = '', secenek = TAM, kayitlar = KAYITLAR) => kmAc(`kayitlar${sorgu}`, kim, kayitlar, secenek);
const cipler = () => within(screen.getByRole('group', { name: 'Kayıt türü' })).getAllByRole('button').map((c) => c.textContent ?? '');
const cip = (ad: RegExp) => { fireEvent.click(within(screen.getByRole('group', { name: 'Kayıt türü' })).getByRole('button', { name: ad })); };
const satirlar = () => within(screen.getByRole('table', { name: 'Kalite kayıtları' })).getAllByRole('row').slice(1);
const ara = (m: string) => { fireEvent.change(screen.getByRole('searchbox', { name: 'Kayıtlarda ara' }), { target: { value: m } }); };
const satirAc = async (no: string) => { fireEvent.click(await screen.findByText(no, { selector: 'strong' })); return within(await screen.findByRole('dialog')); };
const yeni = async (ad: string) => { fireEvent.click(await screen.findByRole('button', { name: 'Yeni kayıt' })); fireEvent.click(await screen.findByRole('menuitem', { name: ad })); };

describe('Kayıtlar listesi', () => {
  it.each(['', 'ORN-UE-0042'])('çipteki sayı o çipin satır sayısıdır; süren ölçüm ve sıkılık sıfırlaması kayıt değildir (arama: "%s")', async (aranan) => {
    ac();
    await screen.findByText('GKK-2026-0012');
    if (aranan) { ara(aranan); await waitFor(() => { expect(screen.queryByText('GKK-2026-0012')).toBeNull(); }); }
    expect(cipler()).toEqual(aranan
      ? ['Tümü 5', 'Muayene 1', 'İlk parça (FAI) 1', 'Giriş kontrolü 1', 'Lot kararı 1', 'Hatalı parça kararı 1']
      : ['Tümü 10', 'Muayene 1', 'İlk parça (FAI) 1', 'Giriş kontrolü 2', 'Lot kararı 1', 'Hatalı parça kararı 1', 'Form 3', 'Belge 1', 'Arşiv 2']);
    for (const ad of cipler()) {
      cip(new RegExp(`^${ad.replace(/[()]/g, '\\$&')}$`));
      await waitFor(() => { expect(satirlar(), ad).toHaveLength(Number(/\d+$/.exec(ad)![0])); });
    }
    expect(screen.queryByText('MUA-2026-0003')).toBeNull();
    expect(screen.queryByText('RESET-1')).toBeNull();
  });

  it('en yeni üstte; satır türünü, parçasını, firmasını ve sonucunu yazar', async () => {
    ac();
    const s = (await screen.findByText('GKK-2026-0012')).closest('tr')!.textContent;
    expect(s).toMatch(/08\.10\.2026.*Giriş kontrolü.*Kısmi kabul.*ORN-H1.*ORN çubuk.*ORN-HL1.*ORN firma.*ORN kaliteci.*ORN karar/);
    expect(screen.getByText('ORN-HTL-1', { selector: 'strong' }).closest('tr')!.textContent).toMatch(/Hatalı parça kararı.*Hurda/);
    expect(screen.getByText('ORN-sertifika.pdf').closest('tr')!.textContent).toMatch(/Süresi doldu/);
    expect(satirlar().at(-1)!.textContent).toContain('MUA-2026-0001');
  });

  it('24 ayı geçen kayıt ve eşleşmeyen eski iş emri yalnız Arşiv\'dedir; arama orada bulunca düğmesi çıkar, süzgeç adrestedir', async () => {
    ac();
    await screen.findByText('MUA-2026-0001');
    ara('ORN-P9');
    fireEvent.click(await screen.findByRole('button', { name: 'Arşivde 2 kayıt' }));
    expect(await screen.findByText('MUA-2020-0004')).toBeTruthy();
    expect(screen.getByText('ORN-ESKI-9', { selector: 'strong' }).closest('tr')!.textContent).toContain('Eski iş emri');
    expect(new URLSearchParams(kmAramasi()).get('suzgec')).toBe('arsiv');
  });

  it('kararları okuyamayan kişide uç çağrılmaz, giriş ve hatalı parça süzgeci yoktur; adresle istenirse Tümü açılır', async () => {
    for (const kim of [MUAYENECI, OKUYAN]) {
      const e = ac(kim, '?suzgec=giris');
      await screen.findByText('MUA-2026-0001');
      expect(cipler()).toEqual(['Tümü 7', 'Muayene 1', 'İlk parça (FAI) 1', 'Lot kararı 1', 'Form 3', 'Belge 1', 'Arşiv 2']);
      expect(satirlar()).toHaveLength(7);
      expect(e.fetch.mock.calls.some(([a]) => a.includes('karar-ozetleri'))).toBe(false);
      cleanup();
    }
  });

  it('karar özetleri okunamazsa söyler, öteki kayıtlar durur; kesilen tür yazılır', async () => {
    ac(YONETICI, '', ozetUcu(() => new Response(JSON.stringify({ kod: 'SUNUCU', mesaj: 'x' }), { status: 500 })));
    expect(await screen.findByText(/Giriş kontrolü ve hatalı parça kararları okunamadı/)).toBeTruthy();
    expect(screen.getByText('MUA-2026-0001')).toBeTruthy();
    cleanup();
    ac(YONETICI, '', ozetUcu(() => new Response(JSON.stringify({ ...OZET, kesilen: ['giris', 'hatali'] }))));
    expect(await screen.findByText(/daha eski giriş kontrolü ve hatalı parça kararı kayıtları burada yok/)).toBeTruthy();
  });
});

describe('kayda bağlantı', () => {
  it('giriş kontrolü ile hatalı parça aynı sayıyı taşısa da ayrılır; ham kimlik kaydı, kalkmış kayıt iletiyi açar', async () => {
    for (const [kimlik, baslik] of [['giris:12', /^Giriş kontrolü · GKK-2026-0012/], ['hatali:12', /^Hatalı parça kararı · ORN-HTL-1/], ['i1', /^Muayene · MUA-2026-0001/], ['b1', /Malzeme sertifikası|ORN-sertifika/]] as const) {
      ac(YONETICI, `?ac=${kimlik}`);
      expect(await screen.findByRole('dialog', { name: baslik })).toBeTruthy();
      cleanup();
    }
    ac(YONETICI, '?ac=12');
    expect(await screen.findByText('Bu kayıt artık yok.')).toBeTruthy();
  });
});

describe('kayıt penceresi', () => {
  it('muayene: özet, aynı emrin kayıtları ve oradan geçiş; kilitli kayıtta Düzenle yoktur', async () => {
    ac();
    const p = await satirAc('MUA-2026-0001');
    p.getByText('Sonuçlanmış kayıt değişmez; düzeltme yeni kayıtla yapılır.');
    p.getByText('1 karakteristik, 1 ret');
    fireEvent.click(p.getByRole('button', { name: 'Kayıt işlemleri' }));
    expect((await screen.findAllByRole('menuitem')).map((m) => m.textContent)).toEqual(['Düzeltme kaydı aç', 'ORN-UE-0042 kayıtlarını göster', 'Geçmiş: kim, neyi değiştirdi', 'Sil']);
    const y = within(p.getByRole('region', { name: 'Aynı iş emrinin öteki kayıtları' }));
    expect(y.getAllByRole('button')).toHaveLength(4);
    fireEvent.click(y.getByRole('button', { name: /MUA-2026-0002/ }));
    expect(await screen.findByRole('dialog', { name: /^İlk parça \(FAI\) · MUA-2026-0002/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kayıt işlemleri' }));
    expect(await screen.findByRole('menuitem', { name: 'FAI paketi' })).toBeTruthy();
  });

  it('lot kararı değişmez: kilit yolunu söyler, düzeltme yoktur; uygunsuzluk lotun bilgisiyle açılır, rapor yazdırılır', async () => {
    const e = ac(MUAYENECI);
    const p = await satirAc('LOT-2026-0001');
    p.getByText('Karar değişmez; yanlışsa uygunsuzluk bildirin.');
    expect(p.getByRole('button', { name: 'Rapor' })).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Kayıt işlemleri' }));
    expect((await screen.findAllByRole('menuitem')).map((m) => m.textContent)).toEqual(['Uygunsuzluk bildir', 'ORN-UE-0042 kayıtlarını göster', 'Geçmiş: kim, neyi değiştirdi']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Uygunsuzluk bildir' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/uygunsuzluklar'); });
    expect(await screen.findByDisplayValue(/LOT-2026-0001 ile kabul edilen lotta sonradan bulundu/)).toBeTruthy();
    expect(kayitYazmalari(e.yazmalar)).toEqual([]);
  });

  it('kararı yazılmamış eski lot bitirilir: parça ve tedarikçi sorulmaz, reddedilince uygunsuzluk önerilir; yazamayan yalnız okur', async () => {
    const yarim = { ...KAYITLAR, lot: [{ ...KAYITLAR.lot![0]!, karar: '', kr: '%100', mn: '2.5', muayeneci: 'ORN ölçen', tedarikci: 's1', anahtar: 'ORN-P2|s1' }] };
    ac(OKUYAN, '?ac=l1', TAM, yarim);
    expect(await screen.findByText('Kararı yazılmamış eski kayıt.')).toBeTruthy();
    cleanup();
    const e = ac(MUAYENECI, '?ac=l1', TAM, yarim);
    const f = within(await screen.findByRole('dialog', { name: /LOT-2026-0001 kaydını tamamla/ }));
    expect(f.getByText('ORN-P2')).toBeTruthy();
    for (const ad of [/^Parça no/, /^Tedarikçi/, /^Kayıt no/]) expect(f.queryByLabelText(ad), String(ad)).toBeNull();
    for (const ad of [/^Bulunan kritik/, /^Bulunan majör/, /^Bulunan minör/]) fireEvent.change(await f.findByLabelText(ad), { target: { value: '9' } });
    fireEvent.click(f.getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => { expect(kayitYazmalari(e.yazmalar, 'lot')).toHaveLength(1); });
    expect((kayitYazmalari(e.yazmalar, 'lot')[0]!.govde as { govde: Record<string, unknown> }).govde).toMatchObject({ no: 'LOT-2026-0001', parcaNo: 'ORN-P2', tedarikci: 's1', anahtar: 'ORN-P2|s1', karar: 'Ret' });
    expect(within(await screen.findByRole('dialog', { name: 'Lot reddedildi' })).getByText(/Majör: 9 bulundu/)).toBeTruthy();
  });

  it('emirsiz muayenenin düzeltmesinde ölçülecekler gelir, ölçülen değerler gelmez', async () => {
    ac(MUAYENECI, '', TAM, { insp: [{ _id: 'i9', no: 'MUA-2026-0009', tarih: '2026-10-08', tur: 'Proses', parcaNo: 'ORN-P2', sonuc: 'Ret', kapanis: '2026-10-08', chars: [{ ad: 'ORN çap', nominal: '12', ust: '0.1', alt: '-0.1', olcum: '12.4', sonuc: 'NOK', tip: 'Değişken' }] }] });
    await satirAc('MUA-2026-0009');
    await kmKayitIslemi('Düzeltme kaydı aç');
    const form = within(await screen.findByRole('dialog', { name: /muayene/i }));
    expect((await form.findAllByDisplayValue('ORN çap')).length).toBeGreaterThan(0);
    expect(form.getAllByLabelText<HTMLInputElement>('Ölçülen').map((g) => g.value)).toEqual(['']);
    expect(form.queryByDisplayValue('12.4')).toBeNull();
  });

  it('üretim emrine bağlı muayenenin düzeltmesi resimdeki ölçüme gider', async () => {
    ac();
    await satirAc('MUA-2026-0001');
    await kmKayitIslemi('Düzeltme kaydı aç');
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/resimler'); });
  });

  it('form: taslak onaya gönderilir, bekleyen onaylanır, onaylı geri alınır; okuyanda yazma düğmesi yoktur', async () => {
    const e = ac(YONETICI, '?ac=f1');
    fireEvent.click(await screen.findByRole('button', { name: 'Onaya gönder' }));
    await waitFor(() => { expect((kayitYazmalari(e.yazmalar, 'frm')[0]?.govde as { govde: Record<string, unknown> } | undefined)?.govde.durum).toBe('Onay bekliyor'); });
    cleanup();
    ac(YONETICI, '?ac=f2');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    expect(await screen.findByRole('dialog', { name: 'KF-90 onayı' })).toBeTruthy();
    cleanup();
    ac(MUAYENECI, '?ac=f2');
    await screen.findByRole('button', { name: 'Formu göster' });
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
    cleanup();
    ac(YONETICI, '?ac=f3');
    fireEvent.click(await screen.findByRole('button', { name: 'Kayıt işlemleri' }));
    expect(await screen.findByRole('menuitem', { name: 'Onayı geri al' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Onayı geri al' }));
    expect(await screen.findByRole('dialog', { name: 'KF-90 onayını geri al' })).toBeTruthy();
    cleanup();
    ac(OKUYAN, '?ac=f1');
    await screen.findByRole('button', { name: 'Formu göster' });
    expect(screen.queryByRole('button', { name: 'Onaya gönder' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kayıt işlemleri' }));
    expect((await screen.findAllByRole('menuitem')).map((m) => m.textContent)).toEqual(['Geçmiş: kim, neyi değiştirdi']);
  });

  it('silme sorulur, onaylanınca silinir', async () => {
    const e = ac(YONETICI, '?ac=i1');
    await kmKayitIslemi('Sil');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kaydı sil' })).getByRole('button', { name: 'Sil' }));
    await waitFor(() => { expect(e.yazmalar.map((y) => y.yol)).toEqual(['/kalite-merkezi/kayitlar/insp/i1/sil']); });
  });

  it('giriş kontrolü ve hatalı parça: PDF adresi kendi kaydınındır, form sayfada açılır, bağlı uygunsuzluğa gidilir', async () => {
    const e = ac(YONETICI, '?ac=giris:12');
    expect((await screen.findByRole('link', { name: 'PDF' })).getAttribute('href')).toBe('/api/kalite-merkezi/giris/12/pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Formu aç' }));
    await waitFor(() => { expect(e.fetch.mock.calls.some(([a]) => a === '/api/kalite-merkezi/giris/12')).toBe(true); });
    cleanup();
    ac(YONETICI, '?ac=hatali:12');
    expect((await screen.findByRole('link', { name: 'PDF' })).getAttribute('href')).toBe('/api/kalite-merkezi/hatali/12/pdf');
    await kmKayitIslemi('Uygunsuzluk NCR-2026-0001');
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/uygunsuzluklar'); });
    expect(await screen.findByRole('dialog', { name: /NCR-2026-0001/ })).toBeTruthy();
  });
});

describe('kalite dosyası ve "Yeni" (KM12)', () => {
  it('iş emri no ya da tek emri bulan son rakamlar menüyü çıkarır; iki emre uyan rakam ve parça no çıkarmaz', async () => {
    ac();
    await screen.findByText('MUA-2026-0001');
    const menu = () => screen.queryByRole('button', { name: /kalite dosyası/ });
    for (const [metin, no] of [['42', null], ['042', 'ORN-UE-0042'], ['142', 'ORN-UE-0142'], ['ORN-P1', null], ['orn-ue-0042', 'ORN-UE-0042']] as const) {
      ara(metin);
      await waitFor(() => { expect(menu()?.textContent ?? null, metin).toBe(no === null ? null : `${no} kalite dosyası`); });
    }
    fireEvent.click(menu()!);
    expect((await screen.findAllByRole('menuitem')).map((m) => m.textContent)).toEqual(['Ölçüm raporu', 'İlk parça raporu', 'Uygunluk belgesi', 'Uygunsuzluk NCR-2026-0001']);
  });

  it('emir yazılıyken "Yeni" o emirle açılır: ölçüm resme, uygunsuzluk forma gider; lot kararı buradan açılmaz', async () => {
    ac();
    await screen.findByText('MUA-2026-0001');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni kayıt' }));
    expect((await screen.findAllByRole('menuitem')).map((m) => m.textContent)).toEqual(['Uygunsuzluk bildir', 'Emirsiz ölçüm', 'Belge yükle', 'Form doldur']);
    cleanup();
    ac(YONETICI, '?yeni=1&tur=lot');
    expect(await screen.findByRole('dialog', { name: /form/i })).toBeTruthy();
    cleanup();
    for (const [ad, yer] of [['Ölçüm gir', '/kalite-merkezi/resimler'], ['Uygunsuzluk bildir', '/kalite-merkezi/uygunsuzluklar']] as const) {
      ac();
      await screen.findByText('MUA-2026-0001');
      ara('ORN-UE-0142');
      await yeni(ad);
      await waitFor(() => { expect(kmAdresi()).toBe(yer); });
      cleanup();
    }
  });

  it('yazamayanda "Yeni" yoktur; sayfada tek "Yeni" vardır', async () => {
    ac(OKUYAN);
    await screen.findByText('MUA-2026-0001');
    expect(screen.queryByRole('button', { name: 'Yeni kayıt' })).toBeNull();
    cleanup();
    ac(MUHENDIS);
    await screen.findByText('MUA-2026-0001');
    expect(screen.getAllByRole('button', { name: 'Yeni kayıt' })).toHaveLength(1);
  });

  it('form doldur: aranır, seçilen form açılır; kapanan form listede kalır, açılmaz; tasarım yalnız yetkilidedir', async () => {
    ac(MUAYENECI);
    await screen.findByText('MUA-2026-0001');
    await yeni('Form doldur');
    const p = within(await screen.findByRole('dialog', { name: 'Form doldur' }));
    expect(p.getAllByText('kapandı').length).toBeGreaterThan(0);
    expect(p.queryByRole('button', { name: 'Yeni form tasarla' })).toBeNull();
    fireEvent.change(p.getByRole('searchbox', { name: 'Form ara' }), { target: { value: 'zzz' } });
    p.getByText('“zzz” için form yok.');
    fireEvent.change(p.getByRole('searchbox', { name: 'Form ara' }), { target: { value: 'KF-01' } });
    fireEvent.click(p.getAllByRole('listitem').map((l) => within(l).getAllByRole('button')[0]!)[0]!);
    await waitFor(() => { expect(kmAdresi()).toBe('/kalite-merkezi/uygunsuzluklar'); });
    cleanup();
    ac(YONETICI);
    await screen.findByText('MUA-2026-0001');
    await yeni('Form doldur');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni form tasarla' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Form doldur' })).toBeNull(); });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('son kullanılan: kişinin kendi doldurdukları, yeniden eskiye, en çok üç form', () => {
    const f = (kod: string, tarih: string, dolduran = 'ORN ben') => ({ _id: `${kod}${tarih}`, kod, tarih, dolduran });
    expect(sonKullanilanlar([f('A', '2026-01-01'), f('B', '2026-01-05'), f('A', '2026-01-04'), f('C', '2026-01-09', 'ORN öteki'), f('D', '2026-01-03'), f('E', '2026-01-02')] as KmVerisi['frm'], 'ORN ben')).toEqual(['B', 'A', 'D']);
    expect(sonKullanilanlar([f('A', '2026-01-01', '')] as KmVerisi['frm'], null)).toEqual([]);
  });
});
