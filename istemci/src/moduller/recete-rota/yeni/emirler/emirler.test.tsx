import { PARTI_ROTASI_GECERSIZ } from '#paylasilan/sozlesme/emir-turleri.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { EmirOnerileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { zaman } from '../bicim.ts';
import { emirSayfasiAc, json, KAPI, OKUYAN, ornekDurum, rrAc, sunucuKur, yeniEmirAc, YONETICI, type Istek, EMIR_LISTESI } from '../test-ortak.tsx';
import { durumAdi } from './kurallar.ts';
import { eskiRevizyonUyarisi } from './UretimEmirleri.tsx';
import { adimOrnegi, revizyonOrnegi } from '../rotalar/test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// Testler yer tutucu metnine değil, bölgeye, rol adına ve giden isteğe bakar. Veri uydurmadır (test-ortak ornekDurum).
const bolum = (ad: string) => screen.findByRole('region', { name: ad });
const emirAc = async () => {
  const b = await bolum('Üretim emirleri');
  fireEvent.click(await within(b).findByRole('button', { name: /UE-0001/ }));
  return b;
};
// 3039: emir Üretim Emirleri'nde açılır ve yönetilir; açma penceresi ve emir sayfasının parçaları bu modülündür.
const sayfa = async (kayitNo = 61, dugme: RegExp = /işlemleri$/) => {
  emirSayfasiAc(kayitNo);
  const b = await screen.findByRole('region', { name: 'Emir sayfası' });
  await within(b).findByRole('button', { name: dugme });
  return b;
};
const pencere = async () => {
  yeniEmirAc();
  const p = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
  await within(p).findByRole('button', { name: 'Emri oluştur' });
  return p;
};
const yazmalar = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem !== 'GET');
const kisi = (islemler: string[]): Kullanici => ({ id: 9, ad: 'Deneme 9', islemler: [KAPI, 'sayfa.recete-rota', 'recete-rota.oku', ...islemler] as Kullanici['islemler'] });

describe('R3 emir durumu adı (1082 a)', () => {
  it('bitmiş emir onaylı kapanışa kadar "Üretimi bitti", sonra sahibinin kapanış sonucu; öbür durumlar değişmez', () => {
    expect(durumAdi({ status: 'tamam' })).toBe('Üretimi bitti');
    expect(durumAdi({ status: 'tamam', kapanisSonucu: null })).toBe('Üretimi bitti');
    expect(durumAdi({ status: 'tamam', kapanisSonucu: 'tamamlandi' })).toBe('Tamamlandı');
    expect(durumAdi({ status: 'tamam', kapanisSonucu: 'saglamsiz' })).toBe('Kapandı (sağlamsız)');
    expect(durumAdi({ status: 'uretimde', kapanisSonucu: 'tamamlandi' })).toBe('Başladı');
  });

  it('1389 a: adlar üretim emrinin tek sözlüğündendir; prototipin "Serbest" ve "Üretimde" adları kalmaz', () => {
    expect(['taslak', 'serbest', 'uretimde', 'iptal'].map((status) => durumAdi({ status: status as 'taslak' }))).toEqual(['Taslak', 'Planlı', 'Başladı', 'İptal']);
    expect(durumAdi({ status: 'iptal', birlestigiId: '61' })).toBe('Birleşti');
    expect(durumAdi({ status: 'iptal', birlestigiId: null })).toBe('İptal');
  });
});

describe('R3 Üretim emirleri: okuma', () => {
  it('okuyan liste ve ayrıntıyı görür; yazma düğmesi yok, yazma isteği gitmez', async () => {
    const istekler = sunucuKur(OKUYAN);
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    expect(within(b).getByLabelText('UE-0001 ayrıntısı')).toBeTruthy();
    for (const ad of ['Yeni üretim emri', 'Plana al', 'İptal et']) expect(within(b).queryByRole('button', { name: ad })).toBeNull();
    expect(within(b).getByRole('button', { name: 'Akışta aç' })).toBeTruthy();
    expect(yazmalar(istekler)).toEqual([]);
  });

  it("ayrıntı alan kutusu göstermez; yöneticide de yazılamaz, Üretim Emirleri'ne bağlantı verilir (812 a, 1100 B)", async () => {
    sunucuKur(YONETICI);
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    const ayrinti = within(b).getByLabelText('UE-0001 ayrıntısı');
    expect(within(ayrinti).queryAllByRole('textbox')).toEqual([]);
    expect(within(ayrinti).getByRole('button', { name: "Üretim Emirleri'nde aç" })).toBeTruthy();
  });

  it('4101-1 (3 b): emirler ortak tabloda; ayrıntı satırın hemen altında açılır, "Ayrıntıyı kapat" satırı kapatır', async () => {
    sunucuKur(OKUYAN);
    rrAc(EMIR_LISTESI);
    const b = await bolum('Üretim emirleri');
    const tablo = await within(b).findByRole('table', { name: 'Üretim emirleri' });
    expect([...tablo.querySelectorAll('thead tr:first-child th')].map((th) => th.textContent?.trim()).filter((t) => t && t !== 'Ayrıntı').slice(0, 8))
      .toEqual(['Emir no', 'Malzeme no', 'Malzeme adı', 'Durum', 'Adet', 'İlerleme', 'Plan bitiş', 'Termin']);
    const ac = within(tablo).getByRole('button', { name: /UE-0001/ });
    expect(ac.getAttribute('aria-expanded')).toBe('false');
    expect(within(b).queryByLabelText('UE-0001 ayrıntısı')).toBeNull();
    fireEvent.click(ac);
    expect(ac.getAttribute('aria-expanded')).toBe('true');
    const satir = ac.closest('tr')!;
    expect(satir.nextElementSibling?.classList.contains('tc-tablo-ayrinti')).toBe(true);
    expect(within(satir.nextElementSibling as HTMLElement).getByLabelText('UE-0001 ayrıntısı')).toBeTruthy();
    fireEvent.click(within(b).getByRole('button', { name: 'Ayrıntıyı kapat' }));
    expect(within(b).queryByLabelText('UE-0001 ayrıntısı')).toBeNull();
    expect(ac.getAttribute('aria-expanded')).toBe('false');
  });

  it('arama emir no, ürün ve notta arar; tür açılır listesinde yalnız emri olan türler (1101 a)', async () => {
    sunucuKur(OKUYAN);
    rrAc(EMIR_LISTESI);
    const b = await bolum('Üretim emirleri');
    await within(b).findByRole('button', { name: /UE-0001/ });
    const tur = within(b).getByRole('combobox', { name: 'Tür' });
    expect([...tur.querySelectorAll('option')].map((x) => x.textContent)).toHaveLength(2);
    const ara = within(b).getByRole('searchbox', { name: 'Ara' });
    fireEvent.change(ara, { target: { value: 'yok-boyle-bir-sey' } });
    expect(within(b).queryByRole('button', { name: /UE-0001/ })).toBeNull();
    fireEvent.change(ara, { target: { value: 'ue-0001' } });
    expect(within(b).getByRole('button', { name: /UE-0001/ })).toBeTruthy();
  });

  it('süzgeç sayıları ve durum süzgeci: üretimi bitenlerde taslak emir yok', async () => {
    sunucuKur(OKUYAN);
    rrAc(EMIR_LISTESI);
    const b = await bolum('Üretim emirleri');
    const durum = await within(b).findByRole('group', { name: 'Durum' });
    expect(within(durum).getByRole('button', { name: /Taslak/ }).textContent).toContain('1');
    fireEvent.click(within(durum).getByRole('button', { name: /Üretimi biten/ }));
    await within(b).findByText('Bu süzgeçte emir yok.');
  });

  it('emir okuma yetkisi yoksa liste yerine açıklama', async () => {
    sunucuKur(OKUYAN, { durum: { ...ornekDurum(), emirler: null } });
    rrAc(EMIR_LISTESI);
    const b = await bolum('Üretim emirleri');
    await within(b).findByText(/Üretim emirlerine erişiminiz yok/);
    expect(b.querySelector('[data-parca="R3"]')).not.toBeNull();
  });

  it('taslak emir plana girmez: plan bölümü yerine açıklama', async () => {
    sunucuKur(OKUYAN);
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    expect(within(within(b).getByLabelText('UE-0001 ayrıntısı')).getByText(/Taslak emirler plana girmez/)).toBeTruthy();
  });

  it('4899: birleşen emir hangi emirle birleştiğini yazar, iptal demez; gerçekten iptal edilen emir iptal der', async () => {
    const d = ornekDurum();
    const ana = d.emirler!.orders[0]!;
    d.emirler = { ...d.emirler!, orders: [{ ...ana, status: 'iptal', birlestigiId: '62' }, { ...ana, id: '62', kayitNo: 62, no: 'UE-0002', status: 'serbest' }] };
    sunucuKur(OKUYAN, { durum: d });
    const ac = async () => {
      rrAc(EMIR_LISTESI);
      fireEvent.click(await within(await bolum('Üretim emirleri')).findByRole('button', { name: /^Tümü/ }));
      return emirAc();
    };
    const b = await ac();
    expect(within(b).getByText('Bu emir UE-0002 emriyle birleşti; adedi o emre geçti.')).toBeTruthy();
    expect(within(b).queryByText(/iptal edildi/)).toBeNull();
    cleanup();
    sunucuKur(OKUYAN, { durum: { ...d, emirler: { ...d.emirler, orders: [{ ...ana, status: 'iptal' }] } } });
    expect(within(await ac()).getByText('Bu emir iptal edildi.')).toBeTruthy();
  });
});

describe('R3 Üretim emirleri: plan bitiş', () => {
  const planli = (due: string | null) => {
    const d = ornekDurum();
    d.routes = { '11': { base: null, steps: [{
      id: 's1', seq: 1, opNo: 10, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 10,
      proc: null, chg: null, cycle: 2, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: false, alts: [], altTimes: {},
      digerAdaylar: [], ins: [], outs: [],
    }] } } as unknown as typeof d.routes;
    d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((o) => ({ ...o, status: 'serbest' as const, due })) };
    return d;
  };
  const motor = {
    ekranYerlesimi: { 'UE-0001|10': [{ makineId: 51, baslangic: '2026-11-02T06:00:00.000Z' }] },
    yerlesimler: [{ isEmriId: 1, uretimEmriId: 61, emirNo: 'UE-0001', opNo: 10, kaynak: { tur: 'makine', id: 51 }, kaynakAdi: null,
      baslangic: '2026-11-02T06:00:00.000Z', bitis: '2026-11-03T09:00:00.000Z', sabit: false }],
  };

  const canliOzet = (isler: { anahtar: string; dondurulmus: boolean; sabit: boolean; baslangic?: string; bitis?: string }[]) => ({
    planSurumu: 3, sonCanliyaAlma: null, planlanacak: ['UE-0001|10'], kuyruklar: [{ makineId: 51, isler }],
  });
  it('adım canlı planda yoksa saati motorun önerisi olarak yazılır (B-2499-7)', async () => {
    sunucuKur(OKUYAN, { durum: { ...planli('2026-11-05'), planCanli: canliOzet([]) }, motorYerlesimi: motor });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    const ayrinti = within(b).getByLabelText('UE-0001 ayrıntısı');
    expect(await within(ayrinti).findByText(/öneri \(canlı planda yok\)/)).toBeTruthy();
    // Özetteki plan bitişi de motorun önerisidir (03.11) ve öyle etiketlenir.
    expect(within(ayrinti).getByText('03.11.2026')).toBeTruthy();
    expect(within(ayrinti).getByText('öneri, canlıda yok')).toBeTruthy();
  });

  it('4702: planda olan emirden açılan talebin gereken günü planın ilk başlangıcıdır, emrin teslimi değil', async () => {
    const eksik = { malzemeNo: 12, kod: 'HM-0001', ad: 'Örnek çubuk', birim: 'adet', brut: '105', verilen: '5', stoktan: '0', disaridan: '0', alinacak: '100', rezerve: null, satinAlma: null };
    const canli = canliOzet([{ anahtar: 'UE-0001|10', dondurulmus: false, sabit: false, baslangic: '2026-11-04T07:00:00.000Z', bitis: '2026-11-05T09:00:00.000Z' }]);
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'satin-alma.talep-ac' as const] }, { durum: { ...planli('2026-11-09'), planCanli: canli }, motorYerlesimi: motor,
      yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': () => json(200, { stokGorunur: true, satinAlmaGorunur: false,
        emirler: [{ emirId: ornekDurum().emirler!.orders[0]!.kayitNo, hammadde: [eksik], yanUrun: [], eksikler: [eksik], uyarilar: [] }] }) } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findAllByText('05.11.2026');
    const dugme = await within(b).findByRole<HTMLButtonElement>('button', { name: 'Satın alma talebi aç' });
    await waitFor(() => { expect(dugme.disabled).toBe(false); });
    fireEvent.click(dugme);
    expect(await screen.findByText('Taslak HM-0001 100 2026-11-04 UE-0001')).toBeTruthy();
  });

  it('adım canlı plandaysa saati canlı plandan okunur, öneri yazmaz (B-2499-7)', async () => {
    const canli = canliOzet([{ anahtar: 'UE-0001|10', dondurulmus: false, sabit: false, baslangic: '2026-11-04T07:00:00.000Z', bitis: '2026-11-04T09:00:00.000Z' }]);
    sunucuKur(OKUYAN, { durum: { ...planli('2026-11-05'), planCanli: canli }, motorYerlesimi: motor });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    const ayrinti = within(b).getByLabelText('UE-0001 ayrıntısı');
    const satir = await within(ayrinti).findByText(/· plan /);
    expect(satir.textContent).toContain(zaman('2026-11-04T07:00:00.000Z'));
    expect(within(ayrinti).queryByText(/öneri/)).toBeNull();
    // Bütün açık adımlar canlıda: özetteki plan bitişi canlı plandan (04.11), motorunki (03.11) değil.
    expect(within(ayrinti).getByText('04.11.2026')).toBeTruthy();
    expect(within(ayrinti).queryByText('03.11.2026')).toBeNull();
  });

  it('sütun "Plan bitiş": motorun adım bitişini gösterir, teslimden sonra biten emir gecikir', async () => {
    sunucuKur(OKUYAN, { durum: planli('2026-11-02'), motorYerlesimi: motor });
    rrAc(EMIR_LISTESI);
    const b = await bolum('Üretim emirleri');
    const satir = (await within(b).findByRole('button', { name: /UE-0001/ })).closest('tr')!;
    expect(satir.querySelector('[data-baslik="Plan bitiş"]')).not.toBeNull();
    await waitFor(() => { expect(within(satir).getByText('03.11.2026')).toBeTruthy(); });
    expect(within(satir).getByText(/^Gecikiyor, -/)).toBeTruthy();
    expect(satir.querySelector('[data-gec]')).not.toBeNull();
  });

  it('teslimden önce biten emir gecikmez, tampon rozeti görünür; teslimsiz emirde gecikme ve tampon rozeti yok', async () => {
    sunucuKur(OKUYAN, { durum: planli('2026-11-05'), motorYerlesimi: motor });
    rrAc(EMIR_LISTESI);
    const b = await bolum('Üretim emirleri');
    const satir = (await within(b).findByRole('button', { name: /UE-0001/ })).closest('tr')!;
    await waitFor(() => { expect(within(satir).getByText('03.11.2026')).toBeTruthy(); });
    expect(within(satir).queryByText(/Gecikiyor/)).toBeNull();
    expect(within(satir).getByText(/^Tampon (yeterli|azaldı|kritik), \+/)).toBeTruthy();
    cleanup();
    sunucuKur(OKUYAN, { durum: planli(null), motorYerlesimi: motor });
    rrAc(EMIR_LISTESI);
    const b2 = await bolum('Üretim emirleri');
    const satir2 = (await within(b2).findByRole('button', { name: /UE-0001/ })).closest('tr')!;
    await waitFor(() => { expect(within(satir2).getByText('03.11.2026')).toBeTruthy(); });
    expect(within(satir2).queryByText(/Gecikiyor|Tampon/)).toBeNull();
  });
});

describe('R3 Üretim emirleri: planlanamayan emir', () => {
  it('motor açık bir adımı yerleştiremediyse "Planlanamıyor", nedeni ve gecikme şeridi; tarih ve tampon rozeti yok', async () => {
    const d = ornekDurum();
    d.routes = { '11': { base: null, steps: [{
      id: 's1', seq: 1, opNo: 10, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 10,
      proc: null, chg: null, cycle: 2, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: false, alts: [], altTimes: {},
      digerAdaylar: [], ins: [], outs: [],
    }] } } as unknown as typeof d.routes;
    d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((o) => ({ ...o, status: 'serbest' as const })) };
    sunucuKur(OKUYAN, { durum: d, motorYerlesimi: { ekranYerlesimi: {}, yerlesimler: [], yerlesmeyen: [{ isEmriId: 1, emirNo: 'UE-0001', opNo: 10, neden: 'Uygun makine yok.' }] } });
    rrAc(EMIR_LISTESI);
    const b = await bolum('Üretim emirleri');
    const satir = (await within(b).findByRole('button', { name: /UE-0001/ })).closest('tr')!;
    await waitFor(() => { expect(within(satir).getByText('Planlanamıyor')).toBeTruthy(); });
    expect(within(satir).getByText('OP 10: Uygun makine yok.')).toBeTruthy();
    expect(within(satir).queryByText(/Tampon|Gecikiyor/)).toBeNull();
    expect(satir.querySelector('[data-gec]')).not.toBeNull();
  });
});

describe('R3 Üretim emirleri: plana girmeyen çalışan adım (487/2 b)', () => {
  it('tarih kalır, altında uyarı tonunda "OP 10 çalışıyor, planda yok"; emir gecikmiş sayılmaz', async () => {
    const d = ornekDurum();
    const adim = (id: string, seq: number, opNo: number) => ({
      id, seq, opNo, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 10,
      proc: null, chg: null, cycle: 2, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: false, alts: [], altTimes: {},
      digerAdaylar: [], ins: [], outs: [],
    });
    d.routes = { '11': { base: null, steps: [adim('s1', 1, 10), adim('s2', 2, 20)] } } as unknown as typeof d.routes;
    const o = d.emirler!.orders[0]!;
    d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((x) => ({ ...x, status: 'uretimde' as const, due: '2026-11-05' })), opStatus: { [`${o.id}|root|1`]: 'calisiyor' } };
    sunucuKur(OKUYAN, { durum: d, motorYerlesimi: {
      ekranYerlesimi: { 'UE-0001|20': [{ makineId: 51, baslangic: '2026-11-02T06:00:00.000Z' }] },
      yerlesimler: [{ isEmriId: 2, uretimEmriId: 61, emirNo: 'UE-0001', opNo: 20, kaynak: { tur: 'makine', id: 51 }, kaynakAdi: null,
        baslangic: '2026-11-02T06:00:00.000Z', bitis: '2026-11-03T09:00:00.000Z', sabit: false }],
    } });
    rrAc(EMIR_LISTESI);
    const b = await bolum('Üretim emirleri');
    const satir = (await within(b).findByRole('button', { name: /UE-0001/ })).closest('tr')!;
    await waitFor(() => { expect(within(satir).getByText('03.11.2026')).toBeTruthy(); });
    const alt = within(satir).getByText('OP 10 çalışıyor, planda yok');
    expect(alt.getAttribute('data-ton')).toBe('uyari');
    expect(satir.hasAttribute('data-gec')).toBe(false);
  });
});

describe('R3 Üretim emirleri: adım sağlamı (B18)', () => {
  const kur = (emirler: (k: (sira: number) => string) => Partial<NonNullable<ReturnType<typeof ornekDurum>['emirler']>>) => {
    const d = ornekDurum();
    const adim = (id: string, seq: number, opNo: number) => ({
      id, seq, opNo, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 10,
      proc: null, chg: null, cycle: 2, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: false, alts: [], altTimes: {},
      digerAdaylar: [], ins: [], outs: [],
    });
    d.routes = { '11': { base: null, steps: [adim('s1', 1, 10), adim('s2', 2, 20), adim('s3', 3, 30)] } } as unknown as typeof d.routes;
    const o = d.emirler!.orders[0]!;
    const k = (sira: number) => `${o.id}|root|${String(sira)}`;
    d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((x) => ({ ...x, status: 'uretimde' as const })), ...emirler(k) };
    sunucuKur(OKUYAN, { durum: d });
    rrAc(EMIR_LISTESI);
  };
  const saglamlar = async () => {
    await emirAc();
    const liste = await screen.findByRole('list', { name: 'UE-0001 operasyonları' });
    return within(liste).getAllByRole('listitem').map((li) => li.querySelector('.tc-rr3-adim-saglam b')?.textContent);
  };

  it('biten adım kayda geçen sağlamı, süren adım canlı sayacı gösterir; bekleyen adım boş kalır', async () => {
    kur((k) => ({ opStatus: { [k(1)]: 'tamam', [k(2)]: 'calisiyor' }, opProg: { [k(2)]: 4 }, opSaglam: { [k(1)]: 9 } }));
    expect(await saglamlar()).toEqual(['9', '4', '—']);
  });

  it('opSaglam gelmezse (eski sunucu ya da sağlamı yazılmamış adım) biten adım boş görünür, sayı uydurulmaz', async () => {
    kur((k) => ({ opStatus: { [k(1)]: 'tamam', [k(2)]: 'tamam' }, opProg: { [k(1)]: 5 } }));
    expect(await saglamlar()).toEqual(['—', '—', '—']);
  });

  it('5006: bölünen partide durum ve sağlam, adımın rotadaki yerinden okunur', async () => {
    const orders = ornekDurum().emirler!.orders.map((x) => ({ ...x, status: 'uretimde' as const, kol: { n: 1, m: 4 } }));
    kur((k) => ({ orders, opStatus: { [k(2)]: 'tamam', [k(3)]: 'calisiyor' }, opProg: { [k(3)]: 4 }, opSaglam: { [k(2)]: 9 } }));
    expect(await saglamlar()).toEqual(['9', '4']);
  });
});

describe('R3 Üretim emirleri: komutlar', () => {
  it('yönetici taslağı plana alır: emrin ekrandaki sürümüyle gider (izinli)', async () => {
    const istekler = sunucuKur(YONETICI, { yazmalar: { 'POST /adimli-emirler/61/plana-al': () => json(200, {}) } });
    const b = await sayfa();
    fireEvent.click(within(b).getByRole('button', { name: 'Plana al' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/adimli-emirler/61/plana-al')).toBe(true));
    expect(istekler.find((i) => i.yol === '/adimli-emirler/61/plana-al')?.govde).toEqual({ surum: 1 });
  });

  it('"Plana al"dan sonra işlerin SmartES\'e gidip gitmediği sorulur; plana alınamayan emirde sorulmaz', async () => {
    const dene = async (durum: number) => {
      const istekler = sunucuKur(YONETICI, { yazmalar: { 'POST /adimli-emirler/61/plana-al': () => json(durum, durum === 200 ? {} : { kod: 'CAKISMA', mesaj: 'Alınamadı.' }) } });
      fireEvent.click(within(await sayfa()).getByRole('button', { name: 'Plana al' }));
      return () => istekler.some((i) => i.yol === '/smartes/gonderim/61');
    };
    const soruldu = await dene(200);
    await waitFor(() => { expect(soruldu()).toBe(true); });
    cleanup();
    const reddedilen = await dene(409);
    await screen.findAllByText(/Alınamadı/);
    expect(reddedilen()).toBe(false);
  });

  it('başkası değiştirdiyse (eski sürüm) uyarı satırı çıkar ve veri yeniden okunur', async () => {
    const istekler = sunucuKur(YONETICI, {
      yazmalar: { 'POST /adimli-emirler/61/plana-al': () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka yerde değişti.', ayrinti: { neden: 'eski-surum' } }) },
    });
    const b = await sayfa();
    const okuma = istekler.filter((i) => i.yol === '/plan/planlama-kaynagi').length;
    fireEvent.click(within(b).getByRole('button', { name: 'Plana al' }));
    const uyari = await within(b).findByRole('alert');
    expect(uyari.textContent).toContain('Emir başka yerde değişti.');
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/plan/planlama-kaynagi').length).toBeGreaterThan(okuma));
  });

  it('3165 a, 3207 a: her düğme kendi eylemine bakar; yalnız iptal eden plana alamaz, bölemez; yalnız plana alan iptal edemez', async () => {
    sunucuKur(kisi(['uretim-emirleri.iptal']), {});
    let b = await sayfa();
    expect(within(b).queryByRole('button', { name: 'Plana al' })).toBeNull();
    fireEvent.click(within(b).getByRole('button', { name: 'UE-0001 işlemleri' }));
    expect(screen.getByRole('menuitem', { name: 'İptal et' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Böl (parti ya da kol)' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Adım ekle/ })).toBeNull();
    cleanup();
    sunucuKur(kisi(['uretim-emirleri.plana-al', 'uretim-emirleri.yaz']), {});
    // Menüde ona açık iş yoktur; boş menü çizilmez.
    b = await sayfa(61, /^Plana al$/);
    expect(within(b).queryByRole('button', { name: 'UE-0001 işlemleri' })).toBeNull();
  });

  it('4710: emri başka ekranda açan bağlantılar İşlemler menüsündedir; emrin bu modülde karşılığı yoksa kendi menüsünde kalır', async () => {
    const git = vi.fn();
    const baglantilar = [{ anahtar: 'akis', baslik: 'Örnek ekranda aç', simge: 'route' as const, sec: git }];
    sunucuKur(YONETICI, {});
    emirSayfasiAc(61, '', baglantilar);
    fireEvent.click(await screen.findByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Örnek ekranda aç' }));
    expect(git).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Emri başka ekranda aç' })).toBeNull();
    cleanup();
    emirSayfasiAc(9999, '', baglantilar);
    fireEvent.click(await screen.findByRole('button', { name: 'Emri başka ekranda aç' }));
    expect(screen.getByRole('menuitem', { name: 'Örnek ekranda aç' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /işlemleri$/ })).toBeNull();
  });

  const ONIZLEME_BOS = { surum: 1, altEmirler: [], hazirlikGorevi: 0, satinAlmaTalepleri: [], engel: null };
  const altEmir = (id: number, no: string, ek: Record<string, unknown> = {}) => ({
    id, emirNo: no, ustEmirNo: null, tur: 'parti', baslangicOpNo: 10, birlesmeOpNo: null, adet: 40, durum: 'planli', baslamis: false, ...ek,
  });
  const iptalPenceresiAc = async (onizleme: unknown, ek: Record<string, () => Response> = {}) => {
    const istekler = sunucuKur(YONETICI, { yazmalar: { 'GET /adimli-emirler/61/iptal-onizleme': () => json(200, onizleme), ...ek } });
    const b = await sayfa();
    fireEvent.click(within(b).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'İptal et' }));
    return { istekler, kutu: await screen.findByRole('dialog', { name: /UE-0001 iptal/ }) };
  };

  it('3576: alt emirli emir alt emirleriyle iptal edilir; pencere listeyi, kapanacak görevleri ve satın alma uyarısını gösterir, komut görülen listeyi taşır', async () => {
    const { istekler, kutu } = await iptalPenceresiAc(
      { ...ONIZLEME_BOS, altEmirler: [altEmir(62, 'UE-0001-1'), altEmir(63, 'UE-0001-1-1', { ustEmirNo: 'UE-0001-1', adet: 10 }), altEmir(64, 'UE-0001-2', { tur: 'kol', baslangicOpNo: 20, birlesmeOpNo: 40, durum: 'taslak' })], hazirlikGorevi: 2, satinAlmaTalepleri: ['ST-0001', 'ST-0002', 'ST-0003', 'ST-0004'].map((no, i) => ({ id: i === 3 ? null : `kimlik-${String(i)}`, no })) },
      { 'POST /adimli-emirler/61/iptal': () => json(200, {}) },
    );
    await within(kutu).findByText(/3 alt emri/);
    expect(within(kutu).getByRole('region', { name: 'Alt emirler' })).toBeTruthy();
    expect(within(kutu).getByText('Kol (OP 20→40)')).toBeTruthy();
    expect(within(kutu).getByText(/UE-0001-1 altında/)).toBeTruthy();
    expect(within(kutu).getByText('Bu emirlerin 2 hazırlık görevi kapanır.')).toBeTruthy();
    expect(within(kutu).getByText(/4 açık satın alma talebi emirle kapatılamaz/)).toBeTruthy();
    expect(within(kutu).getByRole('link', { name: 'ST-0002' }).getAttribute('href')).toBe('/satin-alma/talepler?talep=kimlik-1');
    expect(within(kutu).getByRole('link', { name: 'ST-0002' }).getAttribute('target')).toBe('_blank');
    expect(document.activeElement).toBe(within(kutu).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(kutu).getByRole('button', { name: 'Alt emirleriyle iptal et (4 emir)' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/adimli-emirler/61/iptal')?.govde).toEqual({ surum: 1, altlariyla: true, altEmirIdleri: [62, 63, 64] }));
    await screen.findByText('4 emir iptal edildi: UE-0001 ve 3 alt emri.');
  });

  it('3576: alt emir başlamışsa pencere iptal edilemez der, engel metnini yazar, düğme erişilebilir biçimde pasiftir ve komut gitmez', async () => {
    const engel = '2 alt emir başlamış: UE-0001-1, UE-0001-2. Her birini bitirin ya da arşive alın.';
    const { istekler, kutu } = await iptalPenceresiAc({ ...ONIZLEME_BOS, altEmirler: [altEmir(62, 'UE-0001-1', { baslamis: true, durum: 'basladi' }), altEmir(64, 'UE-0001-2', { baslamis: true, durum: 'basladi' })], engel });
    await within(kutu).findByText(engel);
    expect(screen.getByRole('dialog', { name: 'UE-0001 iptal edilemez' })).toBeTruthy();
    expect(within(kutu).getAllByText('Engel: başlamış')).toHaveLength(2);
    const dugme = within(kutu).getByRole('button', { name: 'Alt emirleriyle iptal et (3 emir)' });
    expect(dugme.getAttribute('aria-disabled')).toBe('true');
    expect(dugme.getAttribute('aria-describedby')).toBe(within(kutu).getByText(engel).closest('p')?.id);
    expect(document.activeElement?.textContent).toBe('Kapat');
    fireEvent.click(dugme);
    expect(istekler.some((i) => i.yol === '/adimli-emirler/61/iptal')).toBe(false);
  });

  it('3576: sunucu reddederse pencere kapanmaz, neden pencerede görünür, liste yenilenir', async () => {
    let okuma = 0;
    const { istekler, kutu } = await iptalPenceresiAc({}, {
      'POST /adimli-emirler/61/iptal': () => json(409, { kod: 'CAKISMA', mesaj: 'Alt emir listesi değişti; pencereyi yenileyip yeniden deneyin.' }),
      'GET /adimli-emirler/61/iptal-onizleme': () => { okuma += 1; return json(200, { ...ONIZLEME_BOS, surum: 1 + okuma, altEmirler: okuma === 1 ? [altEmir(62, 'UE-0001-1')] : [altEmir(62, 'UE-0001-1'), altEmir(65, 'UE-0001-3')] }); },
    });
    fireEvent.click(await within(kutu).findByRole('button', { name: 'Alt emirleriyle iptal et (2 emir)' }));
    const uyari = await within(kutu).findByRole('alert');
    expect(uyari.textContent).toContain('İptal edilmedi: Alt emir listesi değişti');
    expect(screen.getByRole('dialog', { name: 'UE-0001 iptal edilsin mi?' })).toBeTruthy();
    await within(kutu).findByRole('button', { name: 'Alt emirleriyle iptal et (3 emir)' });
    expect(istekler.filter((i) => i.yol.endsWith('/iptal-onizleme')).length).toBeGreaterThanOrEqual(2);
  });

  it('4898: kapatılabilen talep işaretlenirse görülen sürümüyle gider; işaretlenmeyen açık kalır, kapatılamayan uyarıda durur', async () => {
    const { istekler, kutu } = await iptalPenceresiAc(
      { ...ONIZLEME_BOS, satinAlmaTalepleri: [{ id: 'kimlik-1', no: 'ST-0001', kapatmaSurumu: 4 }, { id: 'kimlik-2', no: 'ST-0002', kapatmaSurumu: 1 }, { id: 'kimlik-3', no: 'ST-0003' }] },
      { 'POST /adimli-emirler/61/iptal': () => json(200, {}) },
    );
    const secim = await within(kutu).findByRole('group', { name: 'Kapatılacak satın alma talepleri' });
    const kutular = within(secim).getAllByRole<HTMLInputElement>('checkbox');
    expect(kutular.map((x) => x.checked)).toEqual([false, false]);
    expect(within(secim).getByRole('link', { name: 'ST-0001 talebini aç' }).getAttribute('href')).toBe('/satin-alma/talepler?talep=kimlik-1');
    expect(within(kutu).getByText(/1 açık satın alma talebi emirle kapatılamaz/).textContent).toContain('ST-0003');
    fireEvent.click(within(secim).getByRole('checkbox', { name: 'ST-0001 talebini de kapat' }));
    fireEvent.click(within(kutu).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/adimli-emirler/61/iptal')?.govde).toEqual({ surum: 1, kapatilacakTalepler: [{ id: 'kimlik-1', surum: 4 }] }));
    await screen.findByText('Emir iptal edildi. Kapatılan satın alma talebi: ST-0001.');
  });

  it('4898: engel varken talep sorulmaz; sunucu reddederse seçim boşalır ve yenilenen listede yeniden sorulur', async () => {
    const talep = { id: 'kimlik-1', no: 'ST-0001', kapatmaSurumu: 1 };
    let okuma = 0;
    const { istekler, kutu } = await iptalPenceresiAc({}, {
      'POST /adimli-emirler/61/iptal': () => json(409, { kod: 'CAKISMA', mesaj: 'Seçilen satın alma talebi bu arada değişti.' }),
      'GET /adimli-emirler/61/iptal-onizleme': () => { okuma += 1; return json(200, { ...ONIZLEME_BOS, satinAlmaTalepleri: [{ ...talep, kapatmaSurumu: okuma }], engel: okuma < 3 ? null : 'Emir başlamış.' }); },
    });
    fireEvent.click(await within(kutu).findByRole('checkbox', { name: 'ST-0001 talebini de kapat' }));
    fireEvent.click(within(kutu).getByRole('button', { name: 'İptal et' }));
    expect((await within(kutu).findByRole('alert')).textContent).toContain('Seçilen satın alma talebi bu arada değişti.');
    expect((await within(kutu).findByRole<HTMLInputElement>('checkbox', { name: 'ST-0001 talebini de kapat' })).checked).toBe(false);
    fireEvent.click(within(kutu).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/adimli-emirler/61/iptal').at(-1)?.govde).toEqual({ surum: 1 }));
    await within(kutu).findByText('Emir başlamış.');
    expect(within(kutu).queryByRole('checkbox')).toBeNull();
  });

  it('3576: alt emirler okunamazsa iptal verilemez', async () => {
    const istekler = sunucuKur(YONETICI, { yazmalar: { 'GET /adimli-emirler/61/iptal-onizleme': () => json(500, { kod: 'SUNUCU', mesaj: 'Sunucu hatası.' }) } });
    const b = await sayfa();
    fireEvent.click(within(b).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'İptal et' }));
    const kutu = await screen.findByRole('dialog', { name: 'UE-0001 iptal edilsin mi?' });
    await within(kutu).findByText(/Alt emirler okunamadı/);
    const dugme = within(kutu).getByRole('button', { name: 'İptal et' });
    expect((dugme as HTMLButtonElement).disabled).toBe(true);
    expect(istekler.some((i) => i.yol === '/adimli-emirler/61/iptal')).toBe(false);
  });

  it('iptal onay penceresinden sonra gider', async () => {
    const istekler = sunucuKur(YONETICI, { yazmalar: { 'POST /adimli-emirler/61/iptal': () => json(200, {}), 'GET /adimli-emirler/61/iptal-onizleme': () => json(200, ONIZLEME_BOS) } });
    const b = await sayfa();
    expect(within(b).queryByRole('button', { name: 'İptal et' })).toBeNull();
    fireEvent.click(within(b).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'İptal et' }));
    const pencere = await screen.findByRole('dialog', { name: 'UE-0001 iptal edilsin mi?' });
    expect(yazmalar(istekler).some((i) => i.yol.endsWith('/iptal'))).toBe(false);
    await waitFor(() => expect((within(pencere).getByRole('button', { name: 'İptal et' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(pencere).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/adimli-emirler/61/iptal')?.govde).toEqual({ surum: 1 }));
  });

  it('4309 D2b T9: emri besleyen açık alt parça emirleri uyarıyla sayılır (bitmiş ve iptal sayılmaz); iptal yine verilir, yalnız ana emre gider', async () => {
    const alt = (id: number, emirNo: string, durum: string, dugum: string) => ({ id, emirNo, durum, dugum });
    const istekler = sunucuKur(YONETICI, { yazmalar: {
      'POST /adimli-emirler/61/iptal': () => json(200, {}), 'GET /adimli-emirler/61/iptal-onizleme': () => json(200, ONIZLEME_BOS),
      'GET /adimli-emirler/61': () => json(200, { emir: { id: 61, emirNo: 'UE-0001', altParcaEmirleri: [
        alt(70, 'ORN-UE-70', 'planli', '0.1.1'), alt(71, 'ORN-UE-71', 'iptal', '0.2.1'), alt(72, 'ORN-UE-72', 'taslak', '0.1.1.1'), alt(73, 'ORN-UE-73', 'bitti', '0.2.2'),
      ], besleme: null } }),
    } });
    const b = await sayfa();
    fireEvent.click(within(b).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'İptal et' }));
    const pencere = await screen.findByRole('dialog', { name: 'UE-0001 iptal edilsin mi?' });
    expect(await within(pencere).findByText('Bu emri besleyen 2 açık alt parça emri var: ORN-UE-70, ORN-UE-72. Alt parça emirleri iptal edilmez; gerekirse tek tek iptal edin.')).toBeTruthy();
    await waitFor(() => expect((within(pencere).getByRole('button', { name: 'İptal et' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(pencere).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/adimli-emirler/61/iptal')?.govde).toEqual({ surum: 1 }));
  });

  it("iptalden sonra Üretim Emirleri'nin listesi ve ayrıntısı yeniden okunur; iptal edilen emir sayfa yenilenmeden listeden kalkar", async () => {
    sunucuKur(YONETICI, { yazmalar: { 'POST /adimli-emirler/61/iptal': () => json(200, {}), 'GET /adimli-emirler/61/iptal-onizleme': () => json(200, ONIZLEME_BOS) } });
    const istemci = emirSayfasiAc();
    const liste = ['uretim-emirleri', 'liste', ''] as const;
    const ayrinti = ['uretim-emirleri', 'ayrinti', 61] as const;
    istemci.setQueryData(liste, { emirler: [] });
    istemci.setQueryData(ayrinti, { emir: null });
    const b = await screen.findByRole('region', { name: 'Emir sayfası' });
    fireEvent.click(await within(b).findByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'İptal et' }));
    const kutu = await screen.findByRole('dialog', { name: 'UE-0001 iptal edilsin mi?' });
    await waitFor(() => expect((within(kutu).getByRole('button', { name: 'İptal et' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(kutu).getByRole('button', { name: 'İptal et' }));
    await screen.findByText('Emir iptal edildi.');
    expect(istemci.getQueryState(liste)?.isInvalidated).toBe(true);
    expect(istemci.getQueryState(ayrinti)?.isInvalidated).toBe(true);
  });

  it('rotası olmayan ürüne rotasız emir açılır (uretim-emirleri.rotasiz-ac)', async () => {
    const istekler = sunucuKur(YONETICI, {
      yazmalar: {
        'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [] }),
        'POST /adimli-emirler/rotasiz': () => json(200, { uretimEmriId: 62 }),
      },
    });
    const form = await pencere();
    expect(within(form).getByRole('button', { name: 'Ürün' }).textContent).toContain('(rotasız)');
    fireEvent.change(within(form).getByLabelText('Miktar *'), { target: { value: '25' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/adimli-emirler/rotasiz')).toBe(true));
    expect(istekler.find((i) => i.yol === '/adimli-emirler/rotasiz')?.govde).toMatchObject({ malzemeNo: 11, adet: 25, emirTuru: 'seri' });
  });

  it('4370 madde 4: kalemi aşan rotasız açılışta sunucunun uyarısı bildirime girer; emir açılır', async () => {
    sunucuKur(YONETICI, {
      yazmalar: {
        'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [] }),
        'POST /adimli-emirler/rotasiz': () => json(200, { uretimEmriId: 62, uyarilar: ['Kalem 10, açık emirler 8; 2 adet fazla açılıyor.'] }),
      },
    });
    const form = await pencere();
    fireEvent.change(within(form).getByLabelText('Miktar *'), { target: { value: '4' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await screen.findByText('Rotasız emir açıldı: adımlarını emrin içinden ekleyin. Kalem 10, açık emirler 8; 2 adet fazla açılıyor.');
  });

  it('3438 a: kart yürürlükteki revizyon değilse form uyarır, gerekçe emir isteğine girer', async () => {
    const revizyon = { etiket: 'R01', yururlukte: false, yururluktekiNo: 2, yururluktekiKodu: 'ORN-MM-00002', yururluktekiEtiketi: 'R02' };
    const istekler = sunucuKur(YONETICI, {
      yazmalar: {
        'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [], revizyon }),
        'POST /adimli-emirler/rotasiz': () => json(200, { uretimEmriId: 62 }),
      },
    });
    const form = await pencere();
    const uyari = await within(form).findByText(/yürürlükte değil; yürürlükteki ORN-MM-00002 \(R02\)\. Emri eski revizyonla açmak için gerekçe yazın\./);
    const alan = within(form).getByLabelText('Eski revizyon gerekçesi');
    expect(alan.getAttribute('maxlength')).toBe('300');
    // Uyarı alanın üstündedir: kullanıcı önce nedeni okur.
    expect(uyari.compareDocumentPosition(alan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Eski revizyon gerekçesi'), { target: { value: ' Müşteri R01 istedi ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/adimli-emirler/rotasiz')).toBe(true));
    expect(istekler.find((i) => i.yol === '/adimli-emirler/rotasiz')?.govde).toMatchObject({ eskiRevizyonGerekcesi: 'Müşteri R01 istedi' });
  });

  it('3438 a: uyarı cümlesi etiketsiz kartta da tamdır', () => {
    const r = { etiket: null, yururlukte: false, yururluktekiNo: 2, yururluktekiKodu: 'ORN-MM-00002', yururluktekiEtiketi: null };
    expect(eskiRevizyonUyarisi('ORN-MM-00001', r)).toBe('Bu kartın revizyonu yürürlükte değil; yürürlükteki ORN-MM-00002. Emri eski revizyonla açmak için gerekçe yazın. Sipariş kaleminden açılıyorsa gerekçe gerekmez.');
    expect(eskiRevizyonUyarisi('ORN-MM-00001', { ...r, etiket: 'R01', yururluktekiEtiketi: 'R02' }))
      .toMatch(/^ORN-MM-00001 \(R01\) yürürlükte değil; yürürlükteki ORN-MM-00002 \(R02\)\./);
  });

  it('3438 a: yürürlükteki kartta uyarı ve gerekçe alanı çıkmaz', async () => {
    sunucuKur(YONETICI, { yazmalar: { 'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [], revizyon: null }) } });
    const form = await pencere();
    await within(form).findByRole('button', { name: 'Emri oluştur' });
    expect(within(form).queryByLabelText('Eski revizyon gerekçesi')).toBeNull();
  });

  it('açık projesi olmayan üründe proje şartı form açılırken görünür, Emri oluştur kapalıdır; emir isteği gitmez (B-2502-3)', async () => {
    const istekler = sunucuKur(YONETICI, {
      yazmalar: { 'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: true, projeler: [] }) },
    });
    const form = await pencere();
    expect((await within(form).findByText(/Bu ürün için açık proje yok/)).closest('p')?.querySelector('a')?.getAttribute('href')).toBe('/projeler');
    const dugme = within(form).getByRole('button', { name: 'Emri oluştur' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    fireEvent.click(dugme);
    await new Promise((r) => { setTimeout(r, 50); });
    expect(istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/adimli-emirler'))).toEqual([]);
  });

  it('rotasız emir ayarı kapalıyken rotasız ürün seçilince form baştan söyler, Emri oluştur kapalıdır, Rotasını kur ürüne götürür (B-2500-6)', async () => {
    const istekler = sunucuKur(YONETICI, {
      yazmalar: { 'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [], rotasizAcik: false }) },
    });
    const form = await pencere();
    expect(await within(form).findByText(/rotasız üretim emri ayarlardan kapalı/)).toBeTruthy();
    const dugme = within(form).getByRole('button', { name: 'Emri oluştur' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    fireEvent.click(dugme);
    await new Promise((r) => { setTimeout(r, 50); });
    expect(istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/adimli-emirler'))).toEqual([]);
    fireEvent.click(within(form).getByRole('button', { name: 'Rotasını kur' }));
    expect(await screen.findByText(/^Gidilen adres: \/recete-rota\/schema/)).toBeTruthy();
  });

  it('rotasız emir ayarı açıkken uyarı çıkmaz (B-2500-6)', async () => {
    sunucuKur(YONETICI, { yazmalar: { 'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [], rotasizAcik: true }) } });
    const form = await pencere();
    await new Promise((r) => { setTimeout(r, 50); });
    expect(within(form).queryByText(/ayarlardan kapalı/)).toBeNull();
    expect((within(form).getByRole('button', { name: 'Emri oluştur' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('proje gerekmeyen türde şart iletisi çıkmaz, Emri oluştur açıktır (B-2502-3, izinli)', async () => {
    sunucuKur(YONETICI, { yazmalar: { 'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [] }) } });
    const form = await pencere();
    await new Promise((r) => { setTimeout(r, 50); });
    expect(within(form).queryByText(/açık proje yok/)).toBeNull();
    expect((within(form).getByRole('button', { name: 'Emri oluştur' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('çift tıklama tek emir açar: ikinci tık komut sürerken düşer (RR-2)', async () => {
    const istekler = sunucuKur(YONETICI, {
      yazmalar: {
        'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, projeler: [] }),
        'POST /adimli-emirler/rotasiz': () => json(200, { uretimEmriId: 62 }),
      },
    });
    const form = await pencere();
    const dugme = within(form).getByRole('button', { name: 'Emri oluştur' });
    fireEvent.click(dugme);
    fireEvent.click(dugme);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/adimli-emirler/rotasiz')).toBe(true));
    await new Promise((r) => { setTimeout(r, 50); });
    expect(istekler.filter((i) => i.yol === '/adimli-emirler/rotasiz')).toHaveLength(1);
  });

  it('Ürün ve rotalar\'daki "Üretim emri oluştur" yeni formu o ürünle açar; aynı numaralı emri açmaz (RR-1)', async () => {
    const d = ornekDurum();
    // Ürün kimliği ile emir kimliği çakışsın: eski hata ürün 11 için emir 11'i açıyordu.
    d.emirler!.orders[0]!.id = '11';
    sunucuKur(YONETICI, { durum: d });
    rrAc('/recete-rota/schema');
    fireEvent.click(await screen.findByRole('button', { name: 'Üretim emri oluştur' }));
    // 3039: emir Üretim Emirleri'nde açılır; pencere o ürünle gelir (emir 11 değil, ürün 11).
    expect(await screen.findByText('Gidilen adres: /uretim-emirleri?yeni=1&urun=11')).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    sunucuKur(YONETICI, { durum: d });
    yeniEmirAc('11');
    const form = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
    expect((await within(form).findByRole('button', { name: 'Ürün' })).textContent).toContain('MM-0001');
  });

  it('5453: adresten "rework" türüyle açılan formda tür Seri gelir, Rework seçilemez', async () => {
    sunucuKur(YONETICI, { durum: ornekDurum() });
    yeniEmirAc('11', () => undefined, '100', 'rework');
    const form = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
    const tur = await within(form).findByLabelText<HTMLSelectElement>(/^Emir türü/);
    expect(tur.value).toBe('seri');
    expect([...tur.options].map((x) => x.value)).not.toContain('rework');
  });

  it('rota.emre-kopyala olmayan rotalı ürüne emir açamaz (reddedilen)', async () => {
    const d = ornekDurum();
    d.routes = { 11: { base: null, steps: [] } };
    d.routes['11']!.steps = [{
      id: 'o10', seq: 10, opNo: 10, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 30, proc: null,
      chg: null, cycle: 5, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: false, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [],
    }];
    sunucuKur(kisi(['uretim-emirleri.rotasiz-ac']), { durum: d });
    yeniEmirAc();
    const b = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
    await within(b).findByText(/Emir açmak için mamul ya da yarı mamul gerekli/);
    expect(within(b).queryByRole('button', { name: 'Emri oluştur' })).toBeNull();
  });
});

describe('R3 Üretim emirleri: Diğer menüsü ve stok (1102 a, 1106 a)', () => {
  const adimli = (status: 'serbest' | 'tamam', kapanisSonucu: 'tamamlandi' | null = null) => {
    const d = ornekDurum();
    d.routes = { '11': { base: null, steps: [{
      id: 's1', seq: 1, opNo: 10, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 10,
      proc: null, chg: null, cycle: 2, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: false, alts: [], altTimes: {},
      digerAdaylar: [], ins: [], outs: [],
    }] } } as unknown as typeof d.routes;
    d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((o) => ({ ...o, status, kapanisSonucu })) };
    return d;
  };

  it('Böl paneli kapalı gelir, İşlemler menüsünden açılır (3039)', async () => {
    sunucuKur(YONETICI, { durum: adimli('serbest') });
    const ayrinti = await sayfa();
    expect(within(ayrinti).queryByRole('group', { name: 'Bölme türü' })).toBeNull();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    expect(within(ayrinti).getByRole('group', { name: 'Bölme türü' })).toBeTruthy();
  });

  // 3296-2 a: ürünün Standart (71, iki adım) ve FAI (72, üç adım) rotası; emir Standart'tan açılmış.
  const ikiRotali = (baslamis: boolean) => {
    const d = adimli('serbest');
    const adim = (opNo: number, seq: number) => ({ ...adimOrnegi(), id: `s${String(opNo)}`, seq, opNo, name: `Adım ${String(opNo)}` });
    d.routeRevs = [
      { ...revizyonOrnegi('71', 'F', 'yururlukte', 1, [adim(10, 1), adim(20, 2)]), rotaId: '1', rotaStandart: true },
      { ...revizyonOrnegi('72', 'A', 'yururlukte', 1, [adim(10, 1), adim(20, 2), adim(25, 3)]), rotaId: '2', rotaStandart: false },
    ] as typeof d.routeRevs;
    d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((o) => ({ ...o, rev: '71' })), ...(baslamis ? { opStatus: { '61|root|1': 'calisiyor' } } : {}) } as typeof d.emirler;
    return d;
  };
  const ROTALAR = {
    urun: { id: 11 }, taslakAcilabilir: false, kartOperasyonlari: null,
    revizyonlar: [{ id: 71, rotaId: 1, harf: 'F', durum: 'yururlukte' }, { id: 72, rotaId: 2, harf: 'A', durum: 'yururlukte' }],
    rotalar: [{ id: 1, ad: 'Standart', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false }, { id: 2, ad: 'ORN FAI', standart: false, surum: 1, emirTurleri: ['fai'], taslakAcilabilir: false }],
  };
  const emir61 = { id: 61, parti: { ustEmirId: null, bolunmeSira: null, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null }, isEmirleri: [{ id: 701, opNo: 10, sira: 1, durum: 'bekliyor' }], surum: 1 };
  const DAGITILDI = { emir: emir61, altEmirIdleri: [64], ayriEmirIdleri: [63], anaIptal: false };
  const DAGIT = '/adimli-emirler/61/partilere-dagit';
  const dagitim = (istekler: readonly Istek[]) => yazmalar(istekler).filter((i) => i.yol === DAGIT).map((i) => i.govde as { surum: number; partiler: Record<string, unknown>[] });
  // 4282: emrin bütün adedi (10) partilere dağıtılır; Parti 2 kalanı alır ki gönderme açık olsun.
  const bolAc = async (baslamis: boolean) => {
    const istekler = sunucuKur(YONETICI, {
      durum: ikiRotali(baslamis),
      yazmalar: { 'GET /adimli-emirler/61': () => json(200, { emir: emir61 }), 'GET /rota/urunler/11': () => json(200, ROTALAR), 'POST /adimli-emirler/61/partilere-dagit': () => json(200, DAGITILDI) },
    });
    const ayrinti = await sayfa();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl' }));
    fireEvent.change(within(ayrinti).getByLabelText('Parti 1'), { target: { value: '3' } });
    fireEvent.change(within(ayrinti).getByRole('combobox', { name: 'Parti 1 emir türü' }), { target: { value: 'fai' } });
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2'), { target: { value: '7' } });
    return { istekler, ayrinti };
  };

  const parti1 = (ayrinti: HTMLElement) => within(ayrinti).getByRole('group', { name: 'Parti 1 adet, tür ve rota' });
  // Rotalar yüklenene kadar alan pasiftir (ayrı öğe); hazır olan alanı döner.
  const rotaHazir = async (grup: HTMLElement) => {
    await waitFor(() => { expect((within(grup).getByRole('combobox', { name: 'Parti rotası' }) as HTMLSelectElement).disabled).toBe(false); });
    return within(grup).getByRole('combobox', { name: 'Parti rotası' }) as HTMLSelectElement;
  };

  it('3296-2 a: farklı rotalı türe boş Parti rotası türün rotasını yazar; "Bölünce ne olacak" yeni emri kendi adımlarıyla gösterir', async () => {
    const { istekler, ayrinti } = await bolAc(false);
    const rota = await rotaHazir(parti1(ayrinti));
    expect(within(rota).getByRole('option', { name: 'Türün rotası (ORN FAI · Rota A)' })).toBeTruthy();
    expect(rota.value).toBe('');
    expect(within(ayrinti).getByText(/Parti 1: rotası ana emrinkinden farklı; parti kendi rotasıyla ayrı emir olarak açılır/)).toBeTruthy();
    const tablo = within(ayrinti).getByRole('table', { name: 'Bölme önizlemesi' });
    expect(within(tablo).getByRole('rowheader', { name: /Yeni emir/ })).toBeTruthy();
    expect(tablo.textContent).toContain('ORN FAI · Rota A, ayrı emir');
    expect(within(ayrinti).getByText(/^Yeni emir \(FAI, .* adet\): ORN FAI · Rota A: 10 T · 20 T · 25 T$/)).toBeTruthy();
    const sonuc = within(ayrinti).getByRole('table', { name: 'Bölme sonucu' });
    expect(within(sonuc).getByRole('rowheader', { name: 'Parti 1' }).closest('tr')?.textContent).toContain('Ayrı emir; ana emre birleşmez');
    expect(within(sonuc).getByRole('rowheader', { name: 'UE-0001' }).closest('tr')?.textContent).toContain('Standart · Rota F');
    expect(within(sonuc).getByRole('rowheader', { name: 'UE-0001' }).closest('tr')?.textContent).toContain('Üst kayıt; üretmez');
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl ve onaya gönder' }));
    await waitFor(() => { expect(dagitim(istekler)).toHaveLength(1); });
    expect(dagitim(istekler)[0]!.partiler).toEqual([{ adet: 3, emirTuru: 'fai' }, { adet: 7 }]);
  });

  it('4282: başlamış emirde sonuç tablosunun ana satırı sayılmış adedin ana emirde kaldığını yazar; dağıtılacak elde eksi sayılan', async () => {
    const d = ikiRotali(true);
    d.emirler = { ...d.emirler!, opProg: { '61|root|1': 4 } } as typeof d.emirler;
    const istekler = sunucuKur(YONETICI, {
      durum: d,
      yazmalar: { 'GET /adimli-emirler/61': () => json(200, { emir: emir61 }), 'GET /rota/urunler/11': () => json(200, ROTALAR), 'POST /adimli-emirler/61/partilere-dagit': () => json(200, DAGITILDI) },
    });
    const ayrinti = await sayfa();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl' }));
    expect(within(ayrinti).getByText(/^Dağıtılacak 6 adet\./)).toBeTruthy();
    fireEvent.change(within(ayrinti).getByLabelText('Parti 1'), { target: { value: '3' } });
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2'), { target: { value: '3' } });
    await rotaHazir(parti1(ayrinti));
    const ana = within(within(ayrinti).getByRole('table', { name: 'Bölme sonucu' })).getByRole('rowheader', { name: 'UE-0001' }).closest('tr')!;
    expect(ana.textContent).toContain('Üst kayıt; üretilmiş 4 adet ana emirde kalır');
    expect(ana.textContent).not.toContain('Üst kayıt; üretmez');
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl ve onaya gönder' }));
    await waitFor(() => { expect(dagitim(istekler)).toHaveLength(1); });
    expect(dagitim(istekler)[0]!.partiler).toEqual([{ adet: 3 }, { adet: 3 }]);
  });

  it('3578 Y2: boş seçenek gerçek sonucu yazar (ana emirle aynı rota ana emrin revizyonuyla), bu rota listede tekrar etmez; elle seçilen rota gövdeye girer', async () => {
    const { istekler, ayrinti } = await bolAc(false);
    const grup = parti1(ayrinti);
    const rota = await rotaHazir(grup);
    // Tür boşa dönünce parti ana emrin rotasında kalır; liste yalnız öteki rotayı sunar.
    fireEvent.change(within(grup).getByRole('combobox', { name: 'Parti 1 emir türü' }), { target: { value: '' } });
    await waitFor(() => { expect(within(grup).getByRole('option', { name: 'Ana emirle aynı (Standart · Rota F)' })).toBeTruthy(); });
    expect(within(rota).getAllByRole('option').map((o) => o.textContent)).toEqual(['Ana emirle aynı (Standart · Rota F)', 'ORN FAI · Rota A']);
    fireEvent.change(rota, { target: { value: '2' } });
    expect(within(ayrinti).getByRole('table', { name: 'Bölme sonucu' }).textContent).toContain('ORN FAI · Rota A');
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl ve onaya gönder' }));
    await waitFor(() => { expect(dagitim(istekler)).toHaveLength(1); });
    expect(dagitim(istekler)[0]!.partiler).toEqual([{ adet: 3, rotaId: 2 }, { adet: 7 }]);
  });

  it('3578 Y5: emir türü değişince elle seçilen rota boşa döner ve satırda canlı not çıkar', async () => {
    const { ayrinti } = await bolAc(false);
    const grup = parti1(ayrinti);
    const rota = await rotaHazir(grup);
    fireEvent.change(within(grup).getByRole('combobox', { name: 'Parti 1 emir türü' }), { target: { value: '' } });
    fireEvent.change(rota, { target: { value: '2' } });
    expect(rota.value).toBe('2');
    fireEvent.change(within(grup).getByRole('combobox', { name: 'Parti 1 emir türü' }), { target: { value: 'numune' } });
    expect((within(grup).getByRole('combobox', { name: 'Parti rotası' }) as HTMLSelectElement).value).toBe('');
    const not = within(grup).getByText('Emir türü değişti; parti rotası türün rotasına döndü.');
    expect(not.getAttribute('aria-live')).toBe('polite');
  });

  it('3296-2 a, 3578 Y3: adımı başlamış emirde farklı rotalı parti kendi satırında engel olur; ana düğme aria-disabled ve nedenli, "Parti 1\'i yeni emir olarak aç" rotayı taşır', async () => {
    const { istekler, ayrinti } = await bolAc(true);
    const grup = parti1(ayrinti);
    const rota = await rotaHazir(grup);
    const engel = await within(grup).findByText(/Parti 1: ORN FAI rotası bu emrinkinden farklı ve bu emirde adım başladı; parti yeni emir olarak açılmalı/);
    expect(engel.closest('[role="alert"]')).not.toBeNull();
    expect(rota.getAttribute('aria-describedby')).toBe(engel.id);
    const ana = within(ayrinti).getByRole('button', { name: 'Partilere böl ve onaya gönder' });
    expect(ana.getAttribute('aria-disabled')).toBe('true');
    expect(ana.getAttribute('aria-describedby')).not.toBeNull();
    expect(document.getElementById(ana.getAttribute('aria-describedby')!)?.textContent).toBe('Parti 1 yeni emir olarak açılmalı');
    expect(within(ayrinti).getByText(/^Önce Parti 1'i yeni emir olarak açın; kalan partiler sonra bugünkü gibi bölünür\./)).toBeTruthy();
    fireEvent.click(ana);
    expect(within(ayrinti).getByRole('button', { name: "Parti 1'i yeni emir olarak aç" })).toBeTruthy();
    expect(within(ayrinti).queryByRole('table', { name: 'Bölme önizlemesi' })).toBeNull();
    expect(within(ayrinti).queryByRole('table', { name: 'Bölme sonucu' })).toBeNull();
    expect(dagitim(istekler)).toHaveLength(0);
  });

  it('3578 Y6: sunucu 422 verirse ileti Parti rotası alanının altında kalır, adetler korunur, "Türün rotasına dön" seçimi boşaltır', async () => {
    const istekler = sunucuKur(YONETICI, {
      durum: ikiRotali(false),
      yazmalar: {
        'GET /adimli-emirler/61': () => json(200, { emir: emir61 }), 'GET /rota/urunler/11': () => json(200, ROTALAR),
        'POST /adimli-emirler/61/partilere-dagit': () => json(422, { kod: 'GECERSIZ', mesaj: PARTI_ROTASI_GECERSIZ }),
      },
    });
    const ayrinti = await sayfa();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl' }));
    const grup = parti1(ayrinti);
    fireEvent.change(within(grup).getByLabelText('Parti 1'), { target: { value: '3' } });
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2'), { target: { value: '7' } });
    fireEvent.change(await rotaHazir(grup), { target: { value: '2' } });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl ve onaya gönder' }));
    await waitFor(() => { expect(within(grup).getAllByRole('alert').some((a) => a.textContent === PARTI_ROTASI_GECERSIZ)).toBe(true); });
    expect((within(grup).getByLabelText('Parti 1') as HTMLInputElement).value).toBe('3');
    expect((within(ayrinti).getByLabelText('Parti 2') as HTMLInputElement).value).toBe('7');
    expect(istekler.filter((i) => i.yol === '/rota/urunler/11').length).toBeGreaterThan(1);
    fireEvent.click(within(grup).getByRole('button', { name: 'Türün rotasına dön' }));
    expect((within(grup).getByRole('combobox', { name: 'Parti rotası' }) as HTMLSelectElement).value).toBe('');
    expect(within(grup).queryByRole('button', { name: 'Türün rotasına dön' })).toBeNull();
  });

  it('3578 Y6: rotalar okunamazsa alan pasif, Yenile yanında; parti türün rotasıyla bölünür (gövdede rotaId yok)', async () => {
    const istekler = sunucuKur(YONETICI, {
      durum: ikiRotali(false),
      yazmalar: { 'GET /adimli-emirler/61': () => json(200, { emir: emir61 }), 'GET /rota/urunler/11': () => json(500, { kod: 'SUNUCU', mesaj: 'Okunamadı.' }), 'POST /adimli-emirler/61/partilere-dagit': () => json(200, DAGITILDI) },
    });
    const ayrinti = await sayfa();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl' }));
    const grup = parti1(ayrinti);
    const alan = await within(grup).findByRole('combobox', { name: 'Parti rotası' }) as HTMLSelectElement;
    expect(alan.disabled).toBe(true);
    expect(await within(grup).findByText('Rotalar okunamadı; parti türün rotasıyla bölünür.')).toBeTruthy();
    expect(within(grup).getByRole('button', { name: 'Yenile' })).toBeTruthy();
    fireEvent.change(within(grup).getByLabelText('Parti 1'), { target: { value: '3' } });
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2'), { target: { value: '7' } });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl ve onaya gönder' }));
    await waitFor(() => { expect(dagitim(istekler)).toHaveLength(1); });
    expect(dagitim(istekler)[0]!.partiler).toEqual([{ adet: 3 }, { adet: 7 }]);
  });

  it('3578 Y6: ürünün tek rotası varsa Parti rotası salt okunur; kol ayırmada rota alanı yoktur ve not yazar', async () => {
    const durum = ikiRotali(false);
    const adim = (opNo: number, seq: number) => ({ ...adimOrnegi(), id: `s${String(opNo)}`, seq, opNo, name: `Adım ${String(opNo)}` });
    durum.routeRevs = [{ ...revizyonOrnegi('71', 'F', 'yururlukte', 1, [adim(10, 1), adim(20, 2), adim(30, 3)]), rotaId: '1', rotaStandart: true }] as typeof durum.routeRevs;
    sunucuKur(YONETICI, {
      durum,
      yazmalar: {
        'GET /adimli-emirler/61': () => json(200, { emir: emir61 }),
        'GET /rota/urunler/11': () => json(200, { ...ROTALAR, rotalar: ROTALAR.rotalar.slice(0, 1), revizyonlar: ROTALAR.revizyonlar.slice(0, 1) }),
      },
    });
    const ayrinti = await sayfa();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl' }));
    const alan = await within(parti1(ayrinti)).findByRole('textbox', { name: 'Parti rotası' }) as HTMLInputElement;
    expect([alan.value, alan.readOnly]).toEqual(['Standart · Rota F', true]);
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Kol ayır' }));
    expect(within(ayrinti).queryByRole('combobox', { name: 'Parti rotası' })).toBeNull();
    expect(within(ayrinti).getByText(/Kolda rota seçimi yoktur/)).toBeTruthy();
  });

  it('3099: partilere bölerken her partinin türü seçilir; seçilen tür bölme isteğine girer, seçilmeyen parti türsüz gider (ana emrinki)', async () => {
    const emir = {
      id: 61, parti: { ustEmirId: null, bolunmeSira: null, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null },
      isEmirleri: [{ id: 701, opNo: 10, sira: 1, durum: 'bekliyor' }], surum: 1,
    };
    const istekler = sunucuKur(YONETICI, {
      durum: adimli('serbest'),
      yazmalar: { 'GET /adimli-emirler/61': () => json(200, { emir }), 'POST /adimli-emirler/61/partilere-dagit': () => json(200, { emir, altEmirIdleri: [62, 63], ayriEmirIdleri: [], anaIptal: false }) },
    });
    const ayrinti = await sayfa();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl' }));
    const p1 = within(ayrinti).getByRole('group', { name: 'Parti 1 adet, tür ve rota' });
    const p2 = within(ayrinti).getByRole('group', { name: 'Parti 2 adet, tür ve rota' });
    const tur1 = within(p1).getByRole('combobox', { name: 'Parti 1 emir türü' });
    expect((tur1 as HTMLSelectElement).value).toBe('');
    expect(within(p1).getByRole('option', { name: 'Ana emirle aynı (Seri)' })).toBeTruthy();
    fireEvent.change(within(p1).getByLabelText('Parti 1'), { target: { value: '4' } });
    fireEvent.change(tur1, { target: { value: 'numune' } });
    fireEvent.change(within(p2).getByLabelText('Parti 2'), { target: { value: '6' } });
    expect(within(ayrinti).getByRole('table', { name: 'Bölme önizlemesi' }).textContent).toContain('Numune');
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl ve onaya gönder' }));
    await waitFor(() => { expect(dagitim(istekler)).toHaveLength(1); });
    expect(dagitim(istekler)[0]).toEqual({ surum: 1, partiler: [{ adet: 4, emirTuru: 'numune' }, { adet: 6 }] });
    expect(yazmalar(istekler).some((i) => i.yol === '/adimli-emirler/61/bol')).toBe(false);
  });

  it('4282: dağıtım tek istektir; reddedilirse ileti görünür, hiçbir parti açılmaz, adetler formda kalır ve aynı istek yeniden gider', async () => {
    const emir = {
      id: 61, parti: { ustEmirId: null, bolunmeSira: null, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null },
      isEmirleri: [{ id: 701, opNo: 10, sira: 1, durum: 'bekliyor' }], surum: 1,
    };
    let n = 0;
    const istekler = sunucuKur(YONETICI, {
      durum: adimli('serbest'),
      yazmalar: {
        'GET /adimli-emirler/61': () => json(200, { emir }),
        'POST /adimli-emirler/61/partilere-dagit': () => (++n === 1 ? json(409, { kod: 'CAKISMA', mesaj: 'Bu tür proje ister; projesiz emir bu türe geçmez.' }) : json(200, { emir, altEmirIdleri: [62, 63], ayriEmirIdleri: [], anaIptal: false })),
      },
    });
    const ayrinti = await sayfa();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0001 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl' }));
    fireEvent.change(within(ayrinti).getByLabelText('Parti 1'), { target: { value: '4' } });
    fireEvent.change(within(ayrinti).getByLabelText('Parti 2'), { target: { value: '6' } });
    fireEvent.change(within(ayrinti).getByRole('combobox', { name: 'Parti 2 emir türü' }), { target: { value: 'numune' } });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl ve onaya gönder' }));
    await waitFor(() => { expect(within(ayrinti).getAllByRole('alert').some((a) => a.textContent.includes('Bu tür proje ister'))).toBe(true); });
    expect((within(ayrinti).getByLabelText('Parti 1') as HTMLInputElement).value).toBe('4');
    expect((within(ayrinti).getByLabelText('Parti 2') as HTMLInputElement).value).toBe('6');
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Partilere böl ve onaya gönder' }));
    await waitFor(() => { expect(dagitim(istekler)).toHaveLength(2); });
    expect(dagitim(istekler).map((g) => g.partiler)).toEqual([[{ adet: 4 }, { adet: 6, emirTuru: 'numune' }], [{ adet: 4 }, { adet: 6, emirTuru: 'numune' }]]);
    expect(yazmalar(istekler).some((i) => i.yol === '/adimli-emirler/61/bol')).toBe(false);
  });

  it('3099: emir türü yalnız alt emrin menüsünde değişir; ana emirde menü maddesi yok, seçilen tür sürümle gider', async () => {
    const d = adimli('serbest');
    const ana = d.emirler!.orders[0]!;
    d.emirler = { ...d.emirler!, orders: [...d.emirler!.orders, { ...ana, id: '62', kayitNo: 62, no: 'UE-0001/1', qty: 2, parentId: ana.id, surum: 4 }] };
    sunucuKur(YONETICI, { durum: d });
    const anaSayfa = await sayfa();
    fireEvent.click(within(anaSayfa).getByRole('button', { name: 'UE-0001 işlemleri' }));
    expect(screen.queryByRole('menuitem', { name: 'Emir türünü değiştir' })).toBeNull();
    cleanup();
    const istekler = sunucuKur(YONETICI, { durum: d, yazmalar: { 'POST /adimli-emirler/62/emir-turu': () => json(200, { emir: {} }) } });
    const alt = await sayfa(62);
    fireEvent.click(within(alt).getByRole('button', { name: 'UE-0001/1 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Emir türünü değiştir' }));
    const panel = await within(alt).findByRole('group', { name: 'Emir türünü değiştir' });
    expect((within(panel).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    expect([...within(panel).getByLabelText<HTMLSelectElement>('Emir türü').options].map((x) => x.value)).not.toContain('rework');
    fireEvent.change(within(panel).getByLabelText('Emir türü'), { target: { value: 'stok' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/adimli-emirler/62/emir-turu')?.govde).toEqual({ emirTuru: 'stok', surum: 4 }); });
    cleanup();
    // Eski "Rework" emrinin türü seçili görünür; başka türdeki emre "Rework" sunulmaz.
    sunucuKur(YONETICI, { durum: { ...d, emirler: { ...d.emirler, orders: d.emirler.orders.map((x) => (x.id === '62' ? { ...x, tur: 'rework' as const } : x)) } } });
    const eski = await sayfa(62);
    fireEvent.click(within(eski).getByRole('button', { name: 'UE-0001/1 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Emir türünü değiştir' }));
    const eskiPanel = await within(eski).findByRole('group', { name: 'Emir türünü değiştir' });
    expect(within(eskiPanel).getByLabelText<HTMLSelectElement>('Emir türü').selectedOptions[0]?.textContent).toBe('Rework');
    cleanup();
    sunucuKur(YONETICI, { durum: d, yazmalar: { 'POST /adimli-emirler/62/emir-turu': () => json(409, { kod: 'CAKISMA', mesaj: 'Bu tür proje ister; projesiz emir bu türe geçmez.' }) } });
    const alt2 = await sayfa(62);
    fireEvent.click(within(alt2).getByRole('button', { name: 'UE-0001/1 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Emir türünü değiştir' }));
    const panel2 = await within(alt2).findByRole('group', { name: 'Emir türünü değiştir' });
    fireEvent.change(within(panel2).getByLabelText('Emir türü'), { target: { value: 'numune' } });
    fireEvent.click(within(panel2).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(within(alt2).getAllByRole('alert').some((a) => a.textContent.includes('Bu tür proje ister'))).toBe(true); });
    expect(within(alt2).getByRole('group', { name: 'Emir türünü değiştir' })).toBeTruthy();
  });

  it('3207 a: alt emrin menüsünde her madde kendi eylemine bakar; tek eylemli kişi yalnız onun maddesini görür', async () => {
    const d = adimli('serbest');
    const ana = d.emirler!.orders[0]!;
    d.emirler = { ...d.emirler!, orders: [...d.emirler!.orders, { ...ana, id: '62', kayitNo: 62, no: 'UE-0001/1', qty: 2, parentId: ana.id, surum: 4 }] };
    const MADDELER = ['Böl (parti ya da kol)', 'Emir türünü değiştir', 'Ana emre geri kat', 'İptal et', 'Durdur ve arşive al'];
    const BEKLENEN: readonly (readonly [string, readonly string[]])[] = [
      ['uretim-emirleri.adim-yaz', []],
      ['uretim-emirleri.bol-birlestir', ['Böl (parti ya da kol)', 'Ana emre geri kat']],
      ['uretim-emirleri.duzenle', ['Emir türünü değiştir']],
      ['uretim-emirleri.iptal', ['İptal et']],
      ['uretim-emirleri.beklet', []],
      ['uretim-emirleri.plana-al', []],
      ['uretim-emirleri.emir-ac', []],
      ['uretim-emirleri.rotasiz-ac', []],
    ];
    for (const [islem, gorunen] of BEKLENEN) {
      sunucuKur(kisi([islem]), { durum: d });
      const alt = await sayfa(62);
      fireEvent.click(within(alt).getByRole('button', { name: 'UE-0001/1 işlemleri' }));
      expect(MADDELER.filter((m) => screen.queryByRole('menuitem', { name: m }) !== null), islem).toEqual(gorunen);
      cleanup();
    }
    // Başlamış emirde iptalin yerini arşiv alır; o da iptal eylemine bakar, bekletmeye değil.
    const basladi = { ...d, emirler: { ...d.emirler!, orders: d.emirler!.orders.map((x) => ({ ...x, status: 'uretimde' as const })) } };
    for (const [islem, gorunen] of [['uretim-emirleri.iptal', ['Durdur ve arşive al']], ['uretim-emirleri.beklet', []]] as const) {
      sunucuKur(kisi([islem]), { durum: basladi });
      const alt = await sayfa(62);
      fireEvent.click(within(alt).getByRole('button', { name: 'UE-0001/1 işlemleri' }));
      expect(MADDELER.filter((m) => screen.queryByRole('menuitem', { name: m }) !== null), islem).toEqual(gorunen);
      cleanup();
    }
  });

  it('stoktan düşme düğmesi yalnız stok tamamlama bölümündedir; üretimi biten emirde kapanış uyarısı, kapanınca yok (1391 a)', async () => {
    for (const [status, kapanis, uyari] of [['serbest', null, false], ['tamam', null, true], ['tamam', 'tamamlandi', false]] as const) {
      sunucuKur(YONETICI, { durum: adimli(status, kapanis) });
      rrAc(EMIR_LISTESI);
      const b = await bolum('Üretim emirleri');
      fireEvent.click(within(await within(b).findByRole('group', { name: 'Durum' })).getByRole('button', { name: /Tümü/ }));
      fireEvent.click(await within(b).findByRole('button', { name: /UE-0001/ }));
      const ayrinti = within(b).getByLabelText('UE-0001 ayrıntısı');
      expect(within(ayrinti).queryByRole('button', { name: /stoktan düş|Emri tamamla|Stoğa işle/ })).toBeNull();
      expect(within(ayrinti).queryByText(/Üretimi bitti: aşağıda stoğa işlenir/) !== null).toBe(uyari);
      expect(within(ayrinti).queryByRole('button', { name: 'Kapanış onayları' }) !== null).toBe(uyari);
      cleanup();
      vi.unstubAllGlobals();
    }
  });
});

describe('R3 Üretim emirleri: malzeme ihtiyacı sunucudan (B-2484-3, 461 b)', () => {
  const planda = () => {
    const d = ornekDurum();
    d.emirler!.orders[0] = { ...d.emirler!.orders[0]!, status: 'serbest' };
    return d;
  };
  const satir = (alinacak: string, ek: { rezerve?: string | null; satinAlma?: unknown } = {}) => ({
    malzemeNo: 12, kod: 'HM-0001', ad: 'Örnek çubuk', birim: 'adet', brut: '105', verilen: '5', stoktan: '0', disaridan: '0', alinacak, rezerve: null, satinAlma: null, ...ek,
  });
  const cevap = (stokGorunur: boolean, alinacak: string, satinAlmaGorunur = false) => () => json(200, {
    stokGorunur, satinAlmaGorunur,
    emirler: [{ emirId: ornekDurum().emirler!.orders[0]!.kayitNo, hammadde: [satir(alinacak)], yanUrun: [], eksikler: Number(alinacak) > 0 ? [satir(alinacak)] : [], uyarilar: ['Örnek uyarı.'] }],
  });

  it('5312: alternatifle değişen malzeme "Alternatif: X (istenen Y)" notunu taşır; notu olmayan satır bugünküyle aynıdır', async () => {
    const alternatifli = { ...satir('0'), kod: 'HM-0002', ikame: { kod: 'HM-0002', istenenKod: 'HM-0001' } };
    const oteki = { ...satir('0'), malzemeNo: 13, kod: 'HM-0003', ad: 'Örnek sac' };
    sunucuKur(YONETICI, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': () => json(200, {
      stokGorunur: true, satinAlmaGorunur: false,
      emirler: [{ emirId: ornekDurum().emirler!.orders[0]!.kayitNo, hammadde: [alternatifli, oteki], yanUrun: [], eksikler: [], uyarilar: [] }],
    }) } });
    rrAc(EMIR_LISTESI);
    const tablo = await within(await emirAc()).findByRole('table', { name: /malzeme ihtiyacı/ });
    expect(within(tablo).getAllByText(/^Alternatif:/).map((x) => x.textContent)).toEqual(['Alternatif: HM-0002 (istenen HM-0001)']);
    expect(within(tablo).getByText('Örnek sac').closest('tr')!.textContent).not.toContain('Alternatif');
  });

  it('emrin ihtiyacı sunucunun sayısıyla gelir: brüt, verilen, stoktan, alınacak ve eksik; tarayıcı hesaplamaz (izinli)', async () => {
    const istekler = sunucuKur(YONETICI, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': cevap(true, '100') } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    const tablo = await within(b).findByRole('table', { name: /malzeme ihtiyacı/ });
    expect(tablo.textContent).toContain('HM-0001');
    expect(tablo.textContent).toContain('105');
    expect(within(b).getByText(/1 kalem eksik: HM-0001 100/)).toBeTruthy();
    expect(within(b).getByText('Örnek uyarı.')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/recete-rota/malzeme-ihtiyaci')).toBe(true);
    const adres = vi.mocked(fetch).mock.calls.map((c) => String(c[0])).find((x) => x.includes('/recete-rota/malzeme-ihtiyaci'));
    expect(adres).toMatch(new RegExp(`\\?emir=${String(ornekDurum().emirler!.orders[0]!.kayitNo)}$`));
    expect(istekler.some((i) => i.yol.startsWith('/stok/'))).toBe(false);
  });

  it('4889: stoktan karşılananın fasonda duran kısmı hücrede ayrı yazar; yoksa yazmaz', async () => {
    const veri = (disaridan: string) => () => json(200, {
      stokGorunur: false, satinAlmaGorunur: false,
      emirler: [{ emirId: ornekDurum().emirler!.orders[0]!.kayitNo, hammadde: [{ ...satir('0'), stoktan: '100', disaridan }], yanUrun: [], eksikler: [], uyarilar: [] }],
    });
    sunucuKur(YONETICI, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': veri('60') } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    expect((await within(b).findByRole('table', { name: /malzeme ihtiyacı/ })).textContent).toContain('(fasonda 60)');
  });

  // 3175: Rezerve ve Satın alma sütunları sunucunun görünürlüğüyle çizilir; yetkisize sütun yoktur.
  it('rezerve ve satın alma sütunu sunucu görünür dediğinde gelir: sipariş no ve termin (izinli)', async () => {
    const dolu = () => json(200, {
      stokGorunur: true, satinAlmaGorunur: true,
      emirler: [{ emirId: ornekDurum().emirler!.orders[0]!.kayitNo, hammadde: [satir('0', { rezerve: '40', satinAlma: { asama: 'siparis', no: 'SP-0001', talepDurumu: null, termin: '2030-02-01' } })],
        yanUrun: [], eksikler: [], uyarilar: [] }],
    });
    sunucuKur(YONETICI, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': dolu } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    const tablo = await within(b).findByRole('table', { name: /malzeme ihtiyacı/ });
    expect(within(tablo).getByRole('columnheader', { name: 'Rezerve' })).toBeTruthy();
    expect(within(tablo).getByRole('columnheader', { name: 'Satın alma' })).toBeTruthy();
    expect(tablo.textContent).toContain('40');
    expect(tablo.textContent).toContain('SP-0001');
  });

  it('görünürlük yoksa rezerve ve satın alma sütunu çizilmez (reddedilen)', async () => {
    sunucuKur(OKUYAN, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': cevap(false, '0') } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    const tablo = await within(b).findByRole('table', { name: /malzeme ihtiyacı/ });
    expect(within(tablo).queryByRole('columnheader', { name: 'Rezerve' })).toBeNull();
    expect(within(tablo).queryByRole('columnheader', { name: 'Satın alma' })).toBeNull();
  });

  it('stok yetkisi yoksa sunucu söyler, ekran ara stoğun düşülmediğini yazar (reddedilen)', async () => {
    sunucuKur(OKUYAN, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': cevap(false, '0') } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findByText(/ara adım stoğu düşülmedi/);
    expect(within(b).queryByText(/kalem eksik/)).toBeNull();
  });

  // Eksik uyarısındaki düğme talebi açanın Taleplerim sayfasına gider, satın alma merkezine değil; eksik miktarla dolu taslak taşır.
  it('"Satın alma talebi aç" Taleplerim yeni talebe eksikle dolu taslakla gider (izinli)', async () => {
    const talepAcan = { ...YONETICI, islemler: [...YONETICI.islemler, 'satin-alma.talep-ac' as const] };
    sunucuKur(talepAcan, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': cevap(true, '100') } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    const dugme = await within(b).findByRole<HTMLButtonElement>('button', { name: 'Satın alma talebi aç' });
    await waitFor(() => { expect(dugme.disabled).toBe(false); });
    fireEvent.click(dugme);
    expect(await screen.findByText('Gidilen adres: /taleplerim?bolum=yeni')).toBeTruthy();
    expect(screen.getByText(`Taslak emri ${String(ornekDurum().emirler!.orders[0]!.kayitNo)}`)).toBeTruthy();
    // 4702: plan bilgisi yokken gereken gün boştur; emrin teslimi ya da bugün yazılmaz.
    expect(screen.getByText(`Taslak HM-0001 100 ${ornekDurum().emirler!.orders[0]!.no}`)).toBeTruthy();
  });

  // 3599: açık talebi ya da siparişi olan eksik kalem için banner bilgidir; düğme yalnız kapsanmayan kalem varken kalır.
  const talepliCevap = (ikinciTalepte: boolean, satinAlmaGorunur = true) => () => {
    const talep = { asama: 'talep', no: 'SA-0001', talepDurumu: 'taslak', termin: null };
    const a = satir('100', { satinAlma: satinAlmaGorunur ? talep : null });
    const b = { ...satir('50', { satinAlma: ikinciTalepte && satinAlmaGorunur ? { ...talep, no: 'SA-0002' } : null }), malzemeNo: 13, kod: 'HM-0002' };
    return json(200, { stokGorunur: true, satinAlmaGorunur, emirler: [{ emirId: ornekDurum().emirler!.orders[0]!.kayitNo, hammadde: [a, b], yanUrun: [], eksikler: [a, b], uyarilar: [] }] });
  };
  const talepAcan = { ...YONETICI, islemler: [...YONETICI.islemler, 'satin-alma.talep-ac' as const] };

  // 5442: talebi açılmış kalemin kalanı satın almanın emir önerisinden gelir; bir kısmı istenmiş malzeme tamamı istenmiş sayılmaz.
  type Oneri = Extract<EmirOnerileriCevabi['malzeme'], { durum: 'hesaplandi' }>['satirlar'][number];
  const onerilen = (no: number, kalan: number, ek: Partial<Oneri> = {}): Oneri => ({
    malzeme: { no, kod: `HM-${String(no)}`, ad: 'Örnek' }, miktar: kalan, birim: 'adet', acik: [], baskaEmir: 0, anaIs: 0, bagsiz: 0, baskaBirim: [], ...ek,
  });
  const oneriCevabi = (...satirlar: Oneri[]) => () => json(200, {
    emirId: 61, emirNo: 'UE-0001', hizmet: null, sabitCizim: null,
    malzeme: { durum: 'hesaplandi', gerekenTarih: null, uyarilar: [], listeDisi: [], kartsiz: 0, satirlar },
  } satisfies EmirOnerileriCevabi);
  const kismi = (ihtiyac: () => Response, oneri: () => Response) => sunucuKur(talepAcan, {
    durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': ihtiyac, 'GET /satin-alma-talepleri/emir-onerileri': oneri },
  });
  const talep30 = [{ tur: 'talep' as const, no: 'SA-0001', miktar: 30 }];

  it('her eksik kalemin talebi açıksa banner "Talep açıldı" der ve düğme çıkmaz (izinli)', async () => {
    kismi(talepliCevap(true), oneriCevabi(onerilen(12, 0), onerilen(13, 0)));
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findByText(/Talep açıldı: HM-0001 talep SA-0001, HM-0002 talep SA-0002/);
    expect(within(b).queryByRole('button', { name: 'Satın alma talebi aç' })).toBeNull();
    expect(within(b).queryByText(/kalem eksik/)).toBeNull();
  });

  it('5634: aynı malzemenin bu emre açık bütün talep ve siparişleri sütunda ve bannerda yazar', async () => {
    const digerleri = [{ asama: 'talep', no: 'SA-0002', talepDurumu: 'onayda', termin: null }];
    const a = satir('100', { satinAlma: { asama: 'siparis', no: 'SP-0001', talepDurumu: null, termin: '2030-02-01', digerleri } });
    kismi(() => json(200, { stokGorunur: true, satinAlmaGorunur: true, emirler: [{ emirId: ornekDurum().emirler!.orders[0]!.kayitNo, hammadde: [a], yanUrun: [], eksikler: [a], uyarilar: [] }] }), oneriCevabi(onerilen(12, 0)));
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findByText(/Talep açıldı: HM-0001 sipariş SP-0001, talep SA-0002\./);
    expect(within(b).getByText(/^Sipariş SP-0001 · geliş/)).toBeTruthy();
    expect(within(b).getByText('Talep SA-0002 · onay bekliyor')).toBeTruthy();
  });

  it('5459: eksik kalem müşteriden bekleniyorsa bunu yazar; satın alınacak kalem yoksa talep düğmesi çıkmaz', async () => {
    const cevap = (ikinci: boolean) => () => {
      const a = satir('100', { satinAlma: { asama: 'musteriden', no: null, talepDurumu: null, termin: null } });
      const l = ikinci ? [a, { ...satir('50', { satinAlma: null }), malzemeNo: 13, kod: 'HM-0002' }] : [a];
      return json(200, { stokGorunur: true, satinAlmaGorunur: true, emirler: [{ emirId: ornekDurum().emirler!.orders[0]!.kayitNo, hammadde: l, yanUrun: [], eksikler: l, uyarilar: [] }] });
    };
    sunucuKur(talepAcan, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': cevap(false) } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    expect((await within(b).findByText(/1 kalem eksik/)).textContent).toContain('(müşteriden beklenen)');
    expect(within(b).getAllByText(/^Müşteriden beklenen/).length).toBeGreaterThan(0);
    expect(within(b).queryByRole('button', { name: 'Satın alma talebi aç' })).toBeNull();
    cleanup();
    sunucuKur(talepAcan, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': cevap(true) } });
    rrAc(EMIR_LISTESI);
    const c = await emirAc();
    expect(await within(c).findByRole('button', { name: 'Satın alma talebi aç' })).toBeTruthy();
  });

  it('kısmen kapsanmışta düğme kalır ve taslağa yalnız talebi olmayan kalem gelir (izinli)', async () => {
    kismi(talepliCevap(false), oneriCevabi(onerilen(12, 0), onerilen(13, 50)));
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findByText(/1 kalem için talep açıldı/);
    fireEvent.click(within(b).getByRole('button', { name: 'Satın alma talebi aç' }));
    expect(await screen.findByText(new RegExp(`^Taslak HM-0002 50 `))).toBeTruthy();
    expect(screen.queryByText(/^Taslak HM-0001/)).toBeNull();
  });

  it('satın alma okuması yoksa talep bilinemez: banner ve düğme eskisi gibi kalır (reddedilen)', async () => {
    sunucuKur(talepAcan, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': talepliCevap(true, false) } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findByText(/2 kalem eksik/);
    expect(within(b).getByRole('button', { name: 'Satın alma talebi aç' })).toBeTruthy();
    expect(within(b).queryByText(/Talep açıldı/)).toBeNull();
  });

  it('5442: bir kısmı istenmiş malzemenin kalanı yazar ve taslağa yalnız kalan gelir', async () => {
    kismi(talepliCevap(true), oneriCevabi(onerilen(12, 70, { acik: talep30 }), onerilen(13, 0, { acik: [{ tur: 'talep', no: 'SA-0002', miktar: 50 }] })));
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    expect((await within(b).findByText(/HM-0001 100 adet \(istenen 30 adet, kalan 70 adet\)/)).textContent).toContain('1 kalem için talep açıldı');
    fireEvent.click(within(b).getByRole('button', { name: 'Satın alma talebi aç' }));
    expect(await screen.findByText(/^Taslak HM-0001 70 /)).toBeTruthy();
    expect(screen.queryByText(/^Taslak HM-0002/)).toBeNull();
  });

  it('5442: kalan sıfırsa düğme çıkmaz; satın alma sütununu görmeyen de istenmişi ikinci kez istemez', async () => {
    kismi(talepliCevap(true, false), oneriCevabi(onerilen(12, 0, { acik: talep30 }), onerilen(13, 0, { baskaEmir: 50 })));
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findByText(/Yeni talep gerekmiyor: HM-0001 talep SA-0001, HM-0002 başka emre bağlı alım/);
    expect(within(b).queryByRole('button', { name: 'Satın alma talebi aç' })).toBeNull();
  });

  it('5442: kalan okunamazsa ya da başka birimle istenmişse miktar uydurulmaz; talep formu yine açılır', async () => {
    for (const oneri of [() => json(500, { kod: 'HATA', mesaj: 'ORN' }), oneriCevabi(onerilen(12, 100, { baskaBirim: [{ miktar: 3, birim: 'kg' }] }), onerilen(13, 0))]) {
      kismi(talepliCevap(true), oneri);
      rrAc(EMIR_LISTESI);
      const b = await emirAc();
      await within(b).findByText(/HM-0001 100 adet \(kalanı belli değil\)/);
      fireEvent.click(within(b).getByRole('button', { name: 'Satın alma talebi aç' }));
      expect(await screen.findByText('Gidilen adres: /taleplerim?bolum=yeni')).toBeTruthy();
      expect(screen.getByText(/^Taslak emri /)).toBeTruthy();
      expect(screen.queryByText(/^Taslak HM-/)).toBeNull();
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it('5442: kalan okunurken düğme bekler', async () => {
    kismi(talepliCevap(false), (() => new Promise<Response>(() => undefined)) as unknown as () => Response);
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    expect((await within(b).findByRole<HTMLButtonElement>('button', { name: 'Satın alma talebi aç' })).disabled).toBe(true);
  });

  it('5442: talep açıp emre dönünce eski kalan görünse de yenisi gelene dek düğme kapalıdır', async () => {
    let coz: ((r: Response) => void) | null = null;
    let sayi = 0;
    const ilk = oneriCevabi(onerilen(12, 70, { acik: talep30 }), onerilen(13, 0));
    kismi(talepliCevap(true), (() => { sayi += 1; return sayi === 1 ? ilk() : new Promise<Response>((r) => { coz = r; }); }) as unknown as () => Response);
    rrAc(EMIR_LISTESI);
    const dugme = (b: HTMLElement) => within(b).queryByRole<HTMLButtonElement>('button', { name: 'Satın alma talebi aç' });
    const b = await emirAc();
    await within(b).findByText(/kalan 70 adet/);
    await waitFor(() => { expect(dugme(b)?.disabled).toBe(false); });
    // Satır kapanınca ayrıntı kalkar, yeniden açılınca önbellekten gelir.
    fireEvent.click(within(b).getByRole('button', { name: /UE-0001/ }));
    await waitFor(() => { expect(within(b).queryByText(/kalan 70 adet/)).toBeNull(); });
    const c = await emirAc();
    await within(c).findByText(/kalan 70 adet/);
    await waitFor(() => { expect(coz).not.toBeNull(); });
    expect(dugme(c)?.disabled).toBe(true);
    coz!(oneriCevabi(onerilen(12, 0, { acik: [{ tur: 'talep', no: 'SA-0001', miktar: 100 }] }), onerilen(13, 0))());
    await within(c).findByText(/Talep açıldı: HM-0001/);
    expect(dugme(c)).toBeNull();
  });

  it('5442: satın alma sütununu görmeyen kişide de müşterinin göndereceği kart böyle yazar, düğme çıkmaz', async () => {
    kismi(() => { const a = satir('100', { satinAlma: null }); return json(200, { stokGorunur: true, satinAlmaGorunur: false, emirler: [{ emirId: ornekDurum().emirler!.orders[0]!.kayitNo, hammadde: [a], yanUrun: [], eksikler: [a], uyarilar: [] }] }); }, oneriCevabi());
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findByText(/1 kalem eksik: HM-0001 100 adet \(müşteriden beklenen\)/);
    expect(within(b).queryByRole('button', { name: 'Satın alma talebi aç' })).toBeNull();
  });

  it('talep açma yetkisi olmayan düğmeyi görmez (reddedilen)', async () => {
    const istekler = sunucuKur(YONETICI, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': cevap(true, '100') } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findByText(/1 kalem eksik/);
    expect(within(b).queryByRole('button', { name: 'Satın alma talebi aç' })).toBeNull();
    expect(istekler.some((x) => x.yol === '/satin-alma-talepleri/emir-onerileri'), 'yetkisiz sorulmaz').toBe(false);
  });

  it('okuma reddedilirse ileti çıkar, tablo uydurulmaz', async () => {
    sunucuKur(YONETICI, { durum: planda(), yazmalar: { 'GET /recete-rota/malzeme-ihtiyaci': () => json(403, { kod: 'YETKI_YOK', mesaj: 'Emir okuma yetkiniz yok.' }) } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    await within(b).findByText('Emir okuma yetkiniz yok.');
    expect(within(b).queryByRole('table', { name: /malzeme ihtiyacı/ })).toBeNull();
  });
});

describe('R3 kolun devamı: ana kola katılır ya da ayrı ilerler (1827; 1825 a+b)', () => {
  const adim = (seq: number) => ({
    id: `s${String(seq)}`, seq, opNo: seq * 10, opId: '21', name: `Adım ${String(seq)}`, stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null,
    setup: 10, proc: null, chg: null, cycle: 2, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: false, alts: [], altTimes: {},
    digerAdaylar: [], ins: [], outs: [],
  });
  // Ana emir 61 üç adımlı rotada; kol 62 birinci adımdan sonra ayrılır. m = 4 (rota uzunluğu + 1) sunucuda "ayrı ilerler"dir.
  const kollu = (m: number) => {
    const d = ornekDurum();
    d.routes = { '11': { base: null, steps: [adim(1), adim(2), adim(3)] } } as unknown as typeof d.routes;
    const ana = { ...d.emirler!.orders[0]!, status: 'serbest' as const };
    d.emirler = { ...d.emirler!, orders: [ana, { ...ana, id: '62', kayitNo: 62, no: 'UE-0002', qty: 2, parentId: '61', kol: { n: 1, m }, surum: 4 }] };
    return d;
  };
  const okuma = (id: number, ust: number | null) => () => json(200, { emir: {
    id, parti: { ustEmirId: ust, bolunmeSira: ust === null ? null : 2, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null },
    isEmirleri: [1, 2, 3].map((s) => ({
      id: 700 + s, sira: s, opNo: s * 10, durum: 'bekliyor', ad: `Adım ${String(s)}`, tip: { id: 21, ad: 'Tornalama', kod: 'TOR' }, kaynak: null, istasyon: null,
      ayarSuresiDk: '10', birimSureDk: '2', terminGun: null, bilesenler: [], adaylar: [], fason: null, saglamAdet: null, baslama: null, bitis: null,
    })),
  } });
  const kolAc = async () => {
    const ayrinti = await sayfa(62);
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'UE-0002 işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Katılma ya da ayrı ilerleme' }));
    return within(ayrinti).getByRole('group', { name: 'Kolun devamı' });
  };
  const yazmalar = {
    'GET /adimli-emirler/62': okuma(62, 61),
    'GET /adimli-emirler/61': okuma(61, null),
    'PUT /adimli-emirler/62/birlesme-plani': () => json(200, { id: 62, surum: 5 }),
    'POST /adimli-emirler/62/birlesme-plani': () => json(200, { id: 62, surum: 5 }),
  };
  const plan = (istekler: readonly Istek[]) => istekler.filter((i) => i.yol === '/adimli-emirler/62/birlesme-plani');

  it('katılan kolda "Ayrı ilerler" boş katılma adımıyla sahibine gider (izinli)', async () => {
    const istekler = sunucuKur(YONETICI, { durum: kollu(3), yazmalar });
    const grup = await kolAc();
    expect(within(grup).getByRole('button', { name: 'Ana kola katılır' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(grup).getByRole('button', { name: 'Ayrı ilerler' }));
    await waitFor(() => expect(plan(istekler)).toHaveLength(1));
    expect(plan(istekler)[0]?.govde).toEqual({ birlesmeOpNo: null, surum: 4 });
  });

  it('ayrı ilerleyen kol "Ana kola katılır" ile ayrıldığı adımın ardılında katılır (izinli)', async () => {
    const istekler = sunucuKur(YONETICI, { durum: kollu(4), yazmalar });
    const grup = await kolAc();
    expect(screen.getAllByText(/ana emre katılmaz/).length).toBeGreaterThan(0);
    expect(within(grup).getByRole('button', { name: 'Ayrı ilerler' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(grup).getByRole('button', { name: 'Ana kola katılır' }));
    await waitFor(() => expect(plan(istekler)).toHaveLength(1));
    expect(plan(istekler)[0]?.govde).toEqual({ birlesmeOpNo: 20, surum: 4 });
  });

  it('emir yazma yetkisi olmayan kişi seçimi görmez (reddedilen)', async () => {
    const istekler = sunucuKur(kisi(['rota.emre-kopyala']), { durum: kollu(3), yazmalar });
    rrAc(EMIR_LISTESI);
    const b = await bolum('Üretim emirleri');
    fireEvent.click(await within(b).findByRole('button', { name: /UE-0002/ }));
    const ayrinti = within(b).getByLabelText('UE-0002 ayrıntısı');
    expect(within(ayrinti).queryByRole('button', { name: 'UE-0002 için diğer işlemler' })).toBeNull();
    expect(within(ayrinti).queryByRole('group', { name: 'Kolun devamı' })).toBeNull();
    expect(plan(istekler)).toEqual([]);
  });
});

describe('R3 Üretim emirleri: adımın süre özeti (2571)', () => {
  it('başlamış adımın altında hazırlık, net ve brüt birim, sağlam ve hurda; ölçülemeyen süre "–" ve nedeniyle; bekleyen adımda yok', async () => {
    const d = ornekDurum();
    const adim = (id: string, seq: number, opNo: number) => ({
      id, seq, opNo, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 10,
      proc: null, chg: null, cycle: 2, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: false, alts: [], altTimes: {},
      digerAdaylar: [], ins: [], outs: [],
    });
    d.routes = { '11': { base: null, steps: [adim('s1', 1, 10), adim('s2', 2, 20), adim('s3', 3, 30)] } } as unknown as typeof d.routes;
    const o = d.emirler!.orders[0]!;
    d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((x) => ({ ...x, status: 'uretimde' as const })),
      opStatus: { [`${o.id}|root|1`]: 'tamam', [`${o.id}|root|2`]: 'calisiyor' } };
    const ie = (id: number, opNo: number, baslama: string | null) => ({ id, opNo, baslama, kaynak: { tur: 'makine' }, fason: null });
    const ozet = (isEmriId: number, ek: Record<string, unknown>) => ({
      isEmriId, baslama: null, bitis: null, saglam: 8, hurda: 1, hazirlikDk: 12.5, brutBirimDk: 2.4, netBirimDk: 2.1, tekliAraliklarDk: [], tekliOrtalamaDk: null, ...ek,
    });
    sunucuKur(OKUYAN, { durum: d, yazmalar: {
      [`GET /adimli-emirler/${String(o.kayitNo)}`]: () => json(200, { emir: { isEmirleri: [ie(101, 10, '2026-11-02T06:00:00.000Z'), ie(102, 20, '2026-11-03T06:00:00.000Z'), ie(103, 30, null)] } }),
      [`GET /adimli-emirler/${String(o.kayitNo)}/is-emirleri/101/sure-ozeti`]: () => json(200, ozet(101, {})),
      [`GET /adimli-emirler/${String(o.kayitNo)}/is-emirleri/102/sure-ozeti`]: () => json(200, ozet(102, { saglam: 0, hurda: 0, hazirlikDk: null, brutBirimDk: null, netBirimDk: null })),
    } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    const liste = within(within(b).getByLabelText('UE-0001 ayrıntısı')).getByRole('list', { name: 'UE-0001 operasyonları' });
    const op = (n: number) => within(liste).getAllByRole('listitem').find((li) => li.querySelector('.tc-rr3-op')?.textContent === String(n))!;
    await waitFor(() => { expect(op(10).textContent).toContain('Hazırlık 12,5 dk'); });
    expect(op(10).textContent).toContain('Net 2,1 · brüt 2,4 dk/adet');
    expect(op(10).textContent).toContain('8 sağlam / 1 hurda');
    expect(op(20).textContent).toContain('Hazırlık — dk');
    expect(op(20).textContent).toContain('Ayar basılmadı: hazırlık ölçülmedi · Sayım yok: işlem süresi ölçülmedi');
    expect(op(30).textContent).not.toContain('Hazırlık');
  });
});

// 3755 (Test1 B1): parça revizyonu uyarısı yalnız Reçete ve Rota'nın emir panelindedir; emir sayfasına gömülü "Adımlar" bölümü
// çizmez (emir sayfası kendi şeridini çizer), sayfada tek uyarı kalır.
describe('R3 parça revizyonu uyarısı (3755)', () => {
  const LISTE_GOVDESI = {
    cizim: { belgeId: 9, ad: 'Deneme cizim' },
    revizyonlar: [{ revizyonId: 12, kod: '01', durum: 'yayinda', yayinlandi: '2026-11-20T08:00:00+00:00', rotaUyarisi: null }],
    varsayilanRevizyonId: 12, rotaCizimRevizyonId: null, rotaHarfi: null,
  };
  const liste = () => json(200, LISTE_GOVDESI);
  it('panelde tek uyarı ve emir sayfasına bağlantı; emir sayfasının adım bölümünde uyarı yok', async () => {
    sunucuKur(YONETICI, { yazmalar: { 'GET /adimli-emirler/parca-revizyonlari': liste } });
    rrAc(EMIR_LISTESI);
    const b = await emirAc();
    const uyari = await within(b).findAllByText('Parça revizyonu seçilmemiş.');
    expect(uyari).toHaveLength(1);
    expect(within(b).getByRole('link', { name: 'Revizyonu emir sayfasında seç' }).getAttribute('href')).toBe('/uretim-emirleri/61');
    cleanup();
    sunucuKur(YONETICI, { yazmalar: { 'GET /adimli-emirler/parca-revizyonlari': liste } });
    const s = await sayfa();
    await within(s).findByRole('button', { name: 'Plana al' });
    await new Promise((r) => { setTimeout(r, 100); });
    expect(within(s).queryByText('Parça revizyonu seçilmemiş.')).toBeNull();
  });

  it('4945 sabit emirde kartın yeni çizimi sunucudan gelir; kodu yazılmamış emirde de çıkar, biten emirde çıkmaz', async () => {
    const yeniyle = () => json(200, { ...LISTE_GOVDESI, yeniCizim: { kod: '01', yayinlandi: '2026-11-20T08:00:00+00:00', ayniKod: false, geri: false } });
    const goster = async (ek: Record<string, unknown>, suzgec?: RegExp) => {
      const d = ornekDurum();
      d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((x) => ({ ...x, parcaRevId: '11', parcaRev: '00', ...ek })) };
      sunucuKur(YONETICI, { durum: d, yazmalar: { 'GET /adimli-emirler/parca-revizyonlari': yeniyle } });
      rrAc(EMIR_LISTESI);
      if (suzgec) fireEvent.click(within(await within(await bolum('Üretim emirleri')).findByRole('group', { name: 'Durum' })).getByRole('button', { name: suzgec }));
      return emirAc();
    };
    expect(await within(await goster({})).findByText('Kartta yeni revizyon var: Rev 01.')).toBeTruthy();
    cleanup();
    const kodsuz = within(await goster({ parcaRev: null }));
    expect(await kodsuz.findByText(/revizyon kodu yazılmamış bir çizimle açıldı/)).toBeTruthy();
    expect(kodsuz.getByText('Rev kodu yok')).toBeTruthy();
    cleanup();
    const biten = await goster({ status: 'tamam' }, /Tümü/);
    await new Promise((r) => { setTimeout(r, 100); });
    expect(within(biten).queryByText(/Kartta yeni/)).toBeNull();
  });
});
