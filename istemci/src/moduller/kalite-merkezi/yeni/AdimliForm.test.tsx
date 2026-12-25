import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../../ortak/arayuz/Bildirim.tsx';
import { kirliAdlar } from '../../../ortak/rota/ayrilma-uyarisi.tsx';
import { AdimliForm, TASLAK_ONEKI, eksikler, ilkDegerler, taslakOku, type KmAlan } from './AdimliForm.tsx';
import { YONETICI, sunucuKur, type SunucuSecenegi } from './test-ortak.tsx';
import { emirAlaniEtiketten, emirdenDoldur } from './uretimden.ts';
import type { Emir } from './tipler.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const ALANLAR: KmAlan[] = [
  { k: 'parcaNo', etiket: 'Parça no', zorunlu: true },
  { k: 'aciklama', etiket: 'Açıklama', tur: 'cokSatir' },
];

function ac(kaydet = vi.fn(), ozellik: Partial<Parameters<typeof AdimliForm>[0]> = {}, secenek: SunucuSecenegi = {}) {
  sunucuKur(YONETICI, {}, secenek);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <BildirimSaglayici>
        <AdimliForm baslik="Deneme" alanlar={ALANLAR} kaydet={kaydet} kapat={() => {}} {...ozellik} />
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return kaydet;
}

describe('AdimliForm yardımcıları', () => {
  it('varsayılanı ve ilk değeri birleştirir, boş zorunluyu bulur', () => {
    const d = ilkDegerler([{ k: 'a', etiket: 'A', varsayilan: () => 'v' }, { k: 'b', etiket: 'B', zorunlu: true }], { b: '' }, {});
    expect(d.a).toBe('v');
    expect(eksikler([{ k: 'b', etiket: 'B', zorunlu: true }], d).map((a) => a.k)).toEqual(['b']);
  });

  it('süresi geçmiş taslağı okumaz', () => {
    localStorage.setItem(`${TASLAK_ONEKI}x`, JSON.stringify({ t: 0, d: { a: 1 } }));
    expect(taslakOku('x', 8 * 24 * 3600 * 1000)).toBeNull();
  });
});

describe('AdimliForm', () => {
  it('zorunlu alan boşken kaydetmez, doluyken toplanan veriyle kaydeder', async () => {
    const kaydet = ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydet' }));
    expect(kaydet).not.toHaveBeenCalled();
    expect(kirliAdlar()).toEqual([]);
    fireEvent.change(screen.getByLabelText(/Parça no/), { target: { value: 'P-1' } });
    expect(kirliAdlar()).toEqual(['Deneme']);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kaydet).toHaveBeenCalledTimes(1));
    expect(kaydet.mock.calls[0]?.[0]).toMatchObject({ parcaNo: 'P-1' });
  });

  it('4060 a: varsayılan akışta bütün adımlar açık; yan liste adımları ve eksiği gösterir, İleri yoktur', async () => {
    ac(vi.fn(), { adimlar: [{ baslik: 'Birinci', alanlar: ['parcaNo'] }, { baslik: 'İkinci', alanlar: ['aciklama'] }] });
    expect(await screen.findByLabelText(/Parça no/)).toBeTruthy();
    expect(screen.getByLabelText(/Açıklama/)).toBeTruthy();
    expect(screen.getByText('Kontrol ve kaydet', { selector: 'h3' })).toBeTruthy();
    const adimlar = screen.getByRole('navigation', { name: 'Adımlar' });
    expect(adimlar.textContent).toContain('0 / 1 zorunlu alan dolu');
    expect(screen.getByRole('button', { name: /^1\s*Birinci\s*1$/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İleri' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^2\s*İkinci/ }));
    expect(screen.getByRole('button', { name: /^2\s*İkinci/ }).getAttribute('aria-current')).toBe('step');
    fireEvent.click(screen.getByRole('button', { name: 'Tek tek sor' }));
    expect(JSON.parse(localStorage.getItem('kym-me') ?? '{}')).toMatchObject({ formMode: 'tek' });
    expect(screen.getByText(/Soru 1 \/ 2/)).toBeTruthy();
  });

  it('4060: iş emri seçilince boş alanlar emirden dolar, yazılan değer ezilmez', async () => {
    const kaydet = ac(vi.fn(), {
      alanlar: [{ k: 'emir', etiket: 'İş emri / sipariş', liste: 'emir' }, ...ALANLAR, { k: 'parcaAdi', etiket: 'Parça adı' }, { k: 'aciklama2', etiket: 'Not' }],
      adimlar: [{ baslik: 'Birinci', alanlar: ['emir', 'parcaNo', 'parcaAdi'] }, { baslik: 'İkinci', alanlar: ['aciklama', 'aciklama2'] }],
    }, { emirler: [{ kimlik: 'ue-6', no: 'ORN-UE-6', tip: 'İş emri', acik: true, malzemeNo: null, parcaNo: 'ORN-P-7', parcaAdi: 'ORN mil', miktar: 10, termin: null, firmaId: null, firmaAd: null }] });
    const uretim = await screen.findByRole('region', { name: 'Üretimden' });
    expect(uretim).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Parça adı/), { target: { value: 'Elle yazıldı' } });
    await waitFor(() => expect(document.querySelector('datalist option[value="ORN-UE-6"]')).toBeTruthy());
    fireEvent.change(screen.getByLabelText(/İş emri \/ sipariş/), { target: { value: 'ORN-UE-6' } });
    expect((screen.getByLabelText(/Parça no/) as HTMLInputElement).value).toBe('ORN-P-7');
    expect((screen.getByLabelText(/Parça adı/) as HTMLInputElement).value).toBe('Elle yazıldı');
    expect(screen.getByText(/İş emri · ORN-P-7 ORN mil · 10 adet/)).toBeTruthy();
    expect(screen.getByText('İş emrinden dolduruldu')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kaydet).toHaveBeenCalledTimes(1));
    expect(kaydet.mock.calls[0]?.[0]).toMatchObject({ emir: 'ORN-UE-6', parcaNo: 'ORN-P-7', parcaAdi: 'Elle yazıldı' });
  });

  it('4060: emir değişince ya da silinince önceki emirden dolan alan eski değerle kalmaz', async () => {
    ac(vi.fn(), {
      alanlar: [{ k: 'emir', etiket: 'İş emri / sipariş', liste: 'emir' }, ...ALANLAR, { k: 'parcaAdi', etiket: 'Parça adı' }],
      adimlar: [{ baslik: 'Birinci', alanlar: ['emir', 'parcaNo', 'parcaAdi'] }, { baslik: 'İkinci', alanlar: ['aciklama'] }],
    }, { emirler: [
      { kimlik: 'ue-1', no: 'ORN-UE-1', tip: 'İş emri', acik: true, malzemeNo: null, parcaNo: 'ORN-P-1', parcaAdi: 'ORN mil', miktar: 5, termin: null, firmaId: null, firmaAd: null },
      { kimlik: 'ue-2', no: 'ORN-UE-2', tip: 'İş emri', acik: true, malzemeNo: null, parcaNo: 'ORN-P-2', parcaAdi: null, miktar: 5, termin: null, firmaId: null, firmaAd: null },
    ] });
    await waitFor(() => expect(document.querySelector('datalist option[value="ORN-UE-2"]')).toBeTruthy());
    const emir = screen.getByLabelText(/İş emri \/ sipariş/);
    const deger = (r: RegExp) => (screen.getByLabelText(r) as HTMLInputElement).value;
    fireEvent.change(emir, { target: { value: 'ORN-UE-1' } });
    expect([deger(/Parça no/), deger(/Parça adı/)]).toEqual(['ORN-P-1', 'ORN mil']);
    fireEvent.change(emir, { target: { value: 'ORN-UE-2' } });
    expect([deger(/Parça no/), deger(/Parça adı/)]).toEqual(['ORN-P-2', '']);
    expect(screen.getAllByText('İş emrinden dolduruldu')).toHaveLength(1);
    fireEvent.change(emir, { target: { value: '' } });
    expect([deger(/Parça no/), deger(/Parça adı/)]).toEqual(['', '']);
    expect(screen.queryByText('İş emrinden dolduruldu')).toBeNull();
  });

  it('4060: emirle açılan yeni kayıt emir listesi gelince dolar', async () => {
    ac(vi.fn(), {
      alanlar: [{ k: 'emir', etiket: 'İş emri / sipariş', liste: 'emir' }, ...ALANLAR],
      adimlar: [{ baslik: 'Birinci', alanlar: ['emir', 'parcaNo'] }, { baslik: 'İkinci', alanlar: ['aciklama'] }],
      ilk: { emir: 'ORN-UE-6' },
    }, { emirler: [{ kimlik: 'ue-6', no: 'ORN-UE-6', tip: 'İş emri', acik: true, malzemeNo: null, parcaNo: 'ORN-P-7', parcaAdi: null, miktar: null, termin: null, firmaId: null, firmaAd: null }] });
    await waitFor(() => expect((screen.getByLabelText(/Parça no/) as HTMLInputElement).value).toBe('ORN-P-7'));
  });
});

describe('AdimliForm tek tek sor', () => {
  beforeEach(() => { localStorage.setItem('kym-me', JSON.stringify({ formMode: 'tek' })); });
  const ADIMLAR = [{ baslik: 'Birinci', alanlar: ['parcaNo', 'karar'] }, { baslik: 'İkinci', alanlar: ['aciklama'] }];
  const UC: KmAlan[] = [...ALANLAR, { k: 'karar', etiket: 'Karar', tur: 'secim', secenekler: ['Kabul', 'Ret'] }];

  it('seçilince açık: sorular sırayla, zorunlu atlanmaz, seçim düğmesi ilerletir, özetten kaydedilir', async () => {
    const kaydet = ac(vi.fn(), { alanlar: UC, adimlar: ADIMLAR });
    expect(await screen.findByText(/Soru 1 \/ 3/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Atla' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'İleri ›' }));
    expect(screen.getByText(/Soru 1 \/ 3/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Parça no/), { target: { value: 'P-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'İleri ›' }));
    expect(await screen.findByText(/Soru 2 \/ 3/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ret/ }));
    expect(await screen.findByText(/Soru 3 \/ 3/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Özete geç ›' }));
    expect(await screen.findByText(/Yanıtlarınız/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Karar\s*Ret/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kaydet).toHaveBeenCalledTimes(1));
    expect(kaydet.mock.calls[0]?.[0]).toMatchObject({ parcaNo: 'P-1', karar: 'Ret' });
  });

  it('düzenlemede özetle açılır; seçim kişiye özel saklanır', async () => {
    ac(vi.fn(), { alanlar: UC, adimlar: ADIMLAR, ilk: { _id: 'x', parcaNo: 'P-2' } });
    expect(await screen.findByText(/Yanıtlarınız/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tüm alanları göster' }));
    expect(JSON.parse(localStorage.getItem('kym-me') ?? '{}')).toMatchObject({ formMode: 'akis' });
    expect(screen.getByRole('button', { name: 'Tek tek sor' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Geri' })).toBeNull();
    expect(screen.getByText('Kontrol ve kaydet', { selector: 'h3' })).toBeTruthy();
  });
});

describe('AdimliForm kontrol maddeleri ve taslak', () => {
  beforeEach(() => { localStorage.setItem('kym-me', JSON.stringify({ formMode: 'tek' })); });
  const MADDELI = [{ baslik: 'Bilgi', alanlar: ['parcaNo'] }, { baslik: 'Kontrol', maddeler: [{ k: '0_0', metin: 'Etiket var mı' }, { k: '0_1', metin: 'Ambalaj sağlam mı' }] }];

  it('maddeler tek tek sorulur; Hayır not ister, Evet ilerler; yanıtlar liste ve listeNot olarak kaydedilir', async () => {
    const kaydet = ac(vi.fn(), { alanlar: [ALANLAR[0]!], adimlar: MADDELI, ilk: { parcaNo: 'P-1' } });
    expect(await screen.findByText('1. Etiket var mı')).toBeTruthy();
    expect(screen.getByText(/Soru 1 \/ 2/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('radio', { name: 'Hayır' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'İleri ›' }));
    expect(screen.getByText(/Soru 1 \/ 2/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Madde 1 açıklaması'), { target: { value: 'Etiket yırtık' } });
    fireEvent.click(screen.getByRole('button', { name: 'İleri ›' }));
    expect(await screen.findByText(/Soru 2 \/ 2/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('radio', { name: 'Evet' })[1]!);
    expect(await screen.findByText(/Yanıtlarınız/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Parça no\s*otomatik\s*P-1/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kaydet).toHaveBeenCalledTimes(1));
    expect(kaydet.mock.calls[0]?.[0]).toMatchObject({ liste: { '0_0': 'Hayır', '0_1': 'Evet' }, listeNot: { '0_0': 'Etiket yırtık' } });
  });

  it('yarım taslak sorulur; Devam et yükler, Yoksay siler', async () => {
    localStorage.setItem(`${TASLAK_ONEKI}t`, JSON.stringify({ t: Date.now(), d: { parcaNo: 'P-9' }, c: 1 }));
    ac(vi.fn(), { alanlar: [ALANLAR[0]!], adimlar: MADDELI, taslak: 't' });
    expect(await screen.findByText(/Yarım kalmış bir taslak var/)).toBeTruthy();
    expect((screen.getByLabelText(/Parça no/) as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Devam et' }));
    expect((screen.getByLabelText(/Parça no/) as HTMLInputElement).value).toBe('P-9');
    expect(screen.getByText(/Soru 2 \/ 3/)).toBeTruthy();
    cleanup();
    localStorage.setItem(`${TASLAK_ONEKI}t`, JSON.stringify({ t: Date.now(), d: { parcaNo: 'P-9' }, c: 1 }));
    ac(vi.fn(), { alanlar: [ALANLAR[0]!], adimlar: MADDELI, taslak: 't' });
    fireEvent.click(await screen.findByRole('button', { name: 'Yoksay' }));
    expect(localStorage.getItem(`${TASLAK_ONEKI}t`)).toBeNull();
  });

  it('akışta maddeler de açık; eski "liste" tercihi akış açar', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    ac(vi.fn(), { alanlar: [ALANLAR[0]!], adimlar: MADDELI });
    expect(await screen.findByText('1. Etiket var mı')).toBeTruthy();
    expect(screen.getByText('2. Ambalaj sağlam mı')).toBeTruthy();
    expect(screen.getByLabelText(/Parça no/)).toBeTruthy();
    expect(screen.queryByText(/Soru \d+ \//)).toBeNull();
  });
});

describe('AdimliForm ikinci kaydet ve pencere', () => {
  it('ikinci düğme zorunlu alanı denetlemeden kaydeder; kaydet etiketi değişir', async () => {
    const taslak = vi.fn();
    const kaydet = ac(vi.fn(), { ikinciKaydet: { etiket: 'Taslak kaydet', yap: taslak }, kaydetMetni: 'Kaydet ve onaya gönder', pencere: 'tam' });
    fireEvent.click(await screen.findByRole('button', { name: 'Taslak kaydet' }));
    await waitFor(() => expect(taslak).toHaveBeenCalledTimes(1));
    expect(kaydet).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Kaydet ve onaya gönder' })).toBeTruthy();
  });

  it('yan formlar geniş çekmecede açılır (2167); tam pencere tam kalır', async () => {
    ac();
    const yan = await screen.findByRole('dialog', { name: 'Deneme' });
    expect(yan.classList.contains('tc-pencere-yan')).toBe(true);
    expect(yan.classList.contains('tc-pencere-genis')).toBe(true);
  });

  it('tam pencerede geniş sınıfı yoktur', async () => {
    ac(vi.fn(), { pencere: 'tam' });
    const tam = await screen.findByRole('dialog', { name: 'Deneme' });
    expect(tam.classList.contains('tc-pencere-genis')).toBe(false);
  });
});

describe('AdimliForm formun gizlediği alan', () => {
  it('gorunur false iken alan iki kipte de çizilmez ve zorunlu sayılmaz', async () => {
    localStorage.setItem('kym-me', JSON.stringify({ formMode: 'liste' }));
    const kaydet = ac(vi.fn(), {
      alanlar: [
        { k: 'tur', etiket: 'Tür', tur: 'secim', secenekler: ['Giriş', 'FAI'], zorunlu: true },
        { k: 'faiNeden', etiket: 'FAI nedeni', zorunlu: true, gorunur: (d) => d.tur === 'FAI' },
      ],
      ilk: { tur: 'Giriş' },
    });
    await screen.findByLabelText(/Tür/);
    expect(screen.queryByLabelText(/FAI nedeni/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Tür/), { target: { value: 'FAI' } });
    expect(screen.getByLabelText(/FAI nedeni/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Tür/), { target: { value: 'Giriş' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kaydet).toHaveBeenCalledTimes(1));
  });
});

describe('uretimden', () => {
  const E: Emir = { _id: 'sa-3', no: 'ORN-SA-3', tip: 'Satınalma siparişi', parcaNo: 'ORN-P-1', parcaAdi: 'ORN flans', miktar: 40, tedarikci: 'sup-1', firmaAd: 'ORN-FIRMA-1' };
  const A: KmAlan[] = [
    { k: 'emir', etiket: 'Emir', liste: 'emir' }, { k: 'parcaNo', etiket: 'P' }, { k: 'parcaAdi', etiket: 'A' },
    { k: 'miktar', etiket: 'Etkilenen', tur: 'sayi' }, { k: 'N', etiket: 'N', tur: 'sayi', emirden: 'miktar' },
    { k: 'tedarikci', etiket: 'T', tur: 'secim', secenekler: [['', '—'], ['sup-1', 'ORN']] }, { k: 'musteri', etiket: 'M' },
  ];
  it('yalnız boş ve eşlenen alanı doldurur; anlamı farklı miktar eşlenmez; seçenekte olmayan değer yazılmaz', () => {
    const { degisen, dolan } = emirdenDoldur(A, { parcaAdi: 'elle' }, E, new Set());
    expect(degisen).toEqual({ parcaNo: 'ORN-P-1', N: 40, tedarikci: 'sup-1' });
    expect([...dolan].sort()).toEqual(['N', 'parcaNo', 'tedarikci']);
    expect(emirdenDoldur(A, {}, { ...E, tedarikci: 'yok' }, new Set()).degisen.tedarikci).toBeUndefined();
  });
  it('önceki emirden dolan alanı yeni emirle günceller; müşteri siparişinde firma müşteridir', () => {
    const { degisen } = emirdenDoldur(A, { parcaNo: 'ORN-P-1' }, { ...E, tip: 'Müşteri siparişi', parcaNo: 'ORN-P-2', tedarikci: undefined }, new Set(['parcaNo']));
    expect(degisen).toMatchObject({ parcaNo: 'ORN-P-2', musteri: 'ORN-FIRMA-1' });
  });
  it('önceki emirden dolan alan yeni emirde boşsa boşalır; emir yoksa önceki emirden dolanlar boşalır, elle yazılan kalır', () => {
    const d = { parcaNo: 'ORN-P-1', parcaAdi: 'ORN flans', N: 40 };
    const y = emirdenDoldur(A, d, { ...E, parcaNo: 'ORN-P-2', parcaAdi: undefined }, new Set(['parcaNo', 'parcaAdi', 'N']));
    expect(y.degisen).toMatchObject({ parcaNo: 'ORN-P-2', parcaAdi: '' });
    expect([...y.dolan].sort()).toEqual(['N', 'parcaNo', 'tedarikci']);
    const yok = emirdenDoldur(A, { ...d, tedarikci: 'elle' }, undefined, new Set(['parcaNo', 'parcaAdi']));
    expect(yok.degisen).toEqual({ parcaNo: '', parcaAdi: '' });
    expect(yok.dolan.size).toBe(0);
  });
  it('şablon etiketi: parça no, parça adı, müşteri ve proje tanınır; parça adedi ve müşteri numara alanları tanınmaz', () => {
    expect(emirAlaniEtiketten('Parça no')).toBe('parcaNo');
    expect(emirAlaniEtiketten('Parça numarası')).toBe('parcaNo');
    expect(emirAlaniEtiketten('Parça adı')).toBe('parcaAdi');
    expect(emirAlaniEtiketten('Parça ismi')).toBe('parcaAdi');
    expect(emirAlaniEtiketten('Parça adedi')).toBeUndefined();
    expect(emirAlaniEtiketten('Müşteri')).toBe('musteri');
    expect(emirAlaniEtiketten('Müşteri adı')).toBe('musteri');
    expect(emirAlaniEtiketten('Müşteri şikayet no')).toBeUndefined();
    expect(emirAlaniEtiketten('Müşteri sipariş no')).toBeUndefined();
    expect(emirAlaniEtiketten('Proje')).toBe('proje');
    expect(emirAlaniEtiketten('Ölçüm sonucu')).toBeUndefined();
  });
  it('şablon etiketi büyük harfle ve İ ile de tanınır; müşteri talebi, notu ve temsilcisi müşteri adıyla dolmaz (4087-2)', () => {
    expect(emirAlaniEtiketten('MÜŞTERİ')).toBe('musteri');
    expect(emirAlaniEtiketten('MÜŞTERİ ADI')).toBe('musteri');
    expect(emirAlaniEtiketten('Müşteri unvanı:')).toBe('musteri');
    expect(emirAlaniEtiketten('Müşteri *')).toBe('musteri');
    expect(emirAlaniEtiketten('Parça İsmi')).toBe('parcaAdi');
    expect(emirAlaniEtiketten('PARÇA ADI')).toBe('parcaAdi');
    expect(emirAlaniEtiketten('PARÇA NO')).toBe('parcaNo');
    expect(emirAlaniEtiketten('PROJE')).toBe('proje');
    expect(emirAlaniEtiketten('Müşteri talebi')).toBeUndefined();
    expect(emirAlaniEtiketten('Müşteri notu')).toBeUndefined();
    expect(emirAlaniEtiketten('Müşteri temsilcisi')).toBeUndefined();
    expect(emirAlaniEtiketten('MÜŞTERİ TALEBİ')).toBeUndefined();
    expect(emirAlaniEtiketten('Müşteri talebi/notu')).toBeUndefined();
  });
});
