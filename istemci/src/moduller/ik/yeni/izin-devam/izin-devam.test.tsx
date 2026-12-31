import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IkIzinOnayi, IkPuantajCevabi } from '#paylasilan/sozlesme/ik.ts';
import { IK_OKUYAN, IK_YONETICI, ikAc, izinOnayi, ornekVeri, type Yazma } from '../test-ortak.tsx';

// Rota IkYeni'yi, IkYeni de parçayı tembel yükler; ilk testin findBy beklemesi (1 sn) soğuk dönüşümü de ödemesin diye
// modüller testlerden önce yüklenir.
beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
// Örnek izin 2026'dadır ve liste bu yıl ve sonrasıyla açılır; takvim yılı değişince liste boş kalmasın.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-20T09:00:00') }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

// Puantaj ve izin gunu uclari ortak sinama duzeninde yok; yalniz bu testte, ortak cevabin onune konur.
function puantajSun(veri: IkPuantajCevabi): Yazma[] {
  const yazmalar: Yazma[] = [];
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = new URL(adres, 'http://yerel').pathname.replace(/^\/api/, '');
    if (yol === '/ik/puantaj') return new Response(JSON.stringify(veri), { status: 200 });
    if (yol === '/ik/puantaj/yaz') {
      yazmalar.push({ yol, govde: JSON.parse(String(istek?.body ?? 'null')) as unknown });
      return new Response(JSON.stringify({ kayitlar: [], silinen: [] }), { status: 200 });
    }
    return asil(adres, istek);
  }));
  return yazmalar;
}

const ekim: IkPuantajCevabi = {
  ay: '2026-10',
  gunler: Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`),
  kisiler: [
    {
      personel: 'emp_b', kilitli: false, plan: null,
      kayitlar: [{ tarih: '2026-10-01', durum: 'calisti', giris: '08:00', cikis: '18:00', aciklama: null, surum: 4, yazan: 'x', yazildi: '2026-10-01T18:00:00Z', calismaDakika: 540, fazlaDakika: 60, fazlaTuru: 'Fazla mesai' }],
    },
    { personel: 'emp_a', kilitli: true, plan: null, kayitlar: [] },
  ],
};

describe('P2 izinler', () => {
  it('onay sırası kendisinde olan İK yetkilisi listeden karar verir; karar kendi ucuna basamağıyla gider (4879-2)', async () => {
    const { yazmalar } = ikAc('/ik/izinler');
    const satir = (await screen.findByText('Mehmet Deneme')).closest('tr') as HTMLElement;
    expect(within(satir).getByText('Beklemede')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'İzin talebi' })).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(yazmalar).toEqual([{ yol: '/ik/izinler/leave_1/karar', govde: { durum: 'Onaylandı', surum: 3, basamak: 1 } }]); });
    expect(await screen.findByText('Onayınız kaydedildi; sıradaki onay: Genel Müdür Yardımcısı.')).toBeTruthy();
    expect(within(satir).queryByRole('button', { name: 'Onayla' })).toBeNull();
  });

  it('sıra başkasındaysa karar düğmesi yoktur, kimde beklediği yazar; eski ve yarım kapanan izin olduğu gibi söylenir (madde 17, 45)', async () => {
    const liste = async (izin: Record<string, unknown>, izinOnaylari: IkIzinOnayi[]) => {
      cleanup();
      const v = ornekVeri();
      ikAc('/ik/izinler', { veri: { ...v, izinOnaylari, kayitlar: v.kayitlar.map((k) => (k.kimlik === 'leave_1' ? { ...k, govde: { ...k.govde, ...izin } } : k)) } });
      return (await screen.findByText('Mehmet Deneme')).closest('tr') as HTMLElement;
    };
    const baskasi = await liste({}, [izinOnayi({ sirada: 2, benim: false, onaycilar: ['Onaycı 2'] })]);
    expect(within(baskasi).getByText('Genel Müdür Yardımcısı onayı bekleniyor: Onaycı 2')).toBeTruthy();
    expect(within(baskasi).queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(within(await liste({ durum: 'Onaylandı' }, [])).getByText('Tek onay (eski düzen)')).toBeTruthy();
    expect(within(await liste({ durum: 'Onaylandı', tur: 'Hastalık / rapor' }, [])).queryByText(/Tek onay/)).toBeNull();
    const tam = izinOnayi({ sirada: null, benim: false });
    expect(within(await liste({ durum: 'Onaylandı' }, [tam])).getByText('3 onay')).toBeTruthy();
    const yarim = { ...tam, basamaklar: tam.basamaklar.map((b) => (b.no === 3 ? { ...b, durum: 'beklemiyor' as const, kisi: null } : b)) };
    expect(within(await liste({ durum: 'Onaylandı' }, [yarim])).getByText('2 onay, sonra tek kararla kapandı')).toBeTruthy();
  });

  it('formda karar verilmez: yalnız rapor doğrudan onaylı yazılır, onaylı iznin içeriği kapalıdır (4879-4, madde 23)', async () => {
    ikAc('/ik/izinler');
    fireEvent.click(await screen.findByRole('button', { name: 'İzin talebi' }));
    const pencere = await screen.findByRole('dialog');
    const alan = (ad: string) => within(pencere).getByLabelText(new RegExp(`^${ad}`)) as HTMLSelectElement;
    const durumlar = (s: HTMLSelectElement) => [...s.options].map((x) => x.value);
    expect(durumlar(alan('Durum'))).toEqual(['Beklemede']);
    fireEvent.change(alan('İzin türü'), { target: { value: 'Hastalık / rapor' } });
    expect([alan('Durum').value, durumlar(alan('Durum'))]).toEqual(['Onaylandı', ['Beklemede', 'Onaylandı']]);
    fireEvent.change(alan('İzin türü'), { target: { value: 'Mazeret izni' } });
    expect([alan('Durum').value, durumlar(alan('Durum'))]).toEqual(['Beklemede', ['Beklemede']]);
    cleanup();
    const v = ornekVeri();
    ikAc('/ik/izinler', { veri: { ...v, kayitlar: v.kayitlar.map((k) => (k.kimlik === 'leave_1' ? { ...k, govde: { ...k.govde, durum: 'Onaylandı', gun: 5 } } : k)) } });
    fireEvent.click((await screen.findByText('Mehmet Deneme')).closest('tr') as HTMLElement);
    const acik = await screen.findByRole('dialog');
    for (const ad of ['Çalışan', 'İzin türü', 'Başlangıç', 'Bitiş', 'Gün sayısı']) expect((within(acik).getByLabelText(new RegExp(`^${ad}`)) as HTMLInputElement).disabled, ad).toBe(true);
    expect(durumlar(within(acik).getByLabelText(/^Durum/) as HTMLSelectElement)).toEqual(['Onaylandı', 'İptal']);
  });

  it('1844 IK-7 b: kalanı aşan yıllık izni onaylayan uyarılır, onay yine yazılır', async () => {
    const v = ornekVeri();
    const veri = { ...v, kayitlar: v.kayitlar.map((k) => (k.kimlik === 'leave_1' ? { ...k, govde: { ...k.govde, gun: 200 } } : k)) };
    const { yazmalar } = ikAc('/ik/izinler', { veri });
    const satir = (await screen.findByText('Mehmet Deneme')).closest('tr') as HTMLElement;
    fireEvent.click(within(satir).getByRole('button', { name: 'Onayla' }));
    expect(await screen.findByText(/Uyarı: Mehmet Deneme için kalan yıllık izin/)).toBeTruthy();
    await waitFor(() => { expect(yazmalar.map((y) => y.yol)).toEqual(['/ik/izinler/leave_1/karar']); });
  });

  it('yeni izinde kanuni süre bitişi ve gün sayısını doldurur; kayıtlı iznin bitişine dokunulmaz', async () => {
    ikAc('/ik/izinler');
    fireEvent.click(await screen.findByRole('button', { name: 'İzin talebi' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni izin' });
    const alan = (p: HTMLElement, ad: RegExp) => within(p).getByLabelText(ad) as HTMLInputElement;
    fireEvent.change(alan(pencere, /^İzin türü/), { target: { value: 'Doğum izni' } });
    fireEvent.change(alan(pencere, /^Başlangıç/), { target: { value: '2026-12-01' } });
    expect(alan(pencere, /^Bitiş/).value).toBe('2027-05-17');
    expect(alan(pencere, /^Gün sayısı/).value).toBe('168');
    expect(within(pencere).getByText(/Kanuni süre 24 hafta/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click((await screen.findAllByText('Mehmet Deneme')).find((x) => x.closest('tr'))!);
    const kayitli = await screen.findByRole('dialog', { name: 'İzin düzenle' });
    fireEvent.change(alan(kayitli, /^İzin türü/), { target: { value: 'Babalık izni' } });
    expect(alan(kayitli, /^Bitiş/).value).toBe('2026-11-06');
  });

  it('yıllık izni 10 günlük bölüm bırakmadan bölen kayıt uyarılır, kayıt durmaz', async () => {
    const giris = new Date(); giris.setMonth(giris.getMonth() - 18);
    const v = ornekVeri();
    const veri = { ...v, kayitlar: v.kayitlar.map((k) => (k.kimlik === 'emp_b' ? { ...k, govde: { ...k.govde, iseGiris: giris.toISOString().slice(0, 10) } } : k)) };
    const { yazmalar } = ikAc('/ik/izinler', { veri });
    fireEvent.click(await screen.findByRole('button', { name: 'İzin talebi' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni izin' });
    const yaz = (ad: RegExp, value: string) => { fireEvent.change(within(pencere).getByLabelText(ad), { target: { value } }); };
    const yil = new Date().getFullYear() + 1;
    yaz(/^Çalışan/, 'emp_b'); yaz(/^Başlangıç/, `${yil}-03-01`); yaz(/^Bitiş/, `${yil}-03-05`); yaz(/^Gün sayısı/, '4');
    expect(within(pencere).queryByText(/^Bu izinden sonra/)).toBeNull();
    yaz(/^Gün sayısı/, '5');
    expect(within(pencere).getByText(/^Bu izinden sonra 9 gün kalıyor/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
  });

  it('liste bu yıl ve sonrasıyla açılır: gelecek yılın izni görünür', async () => {
    const v = ornekVeri();
    const buYil = new Date().getFullYear();
    const veri = { ...v, kayitlar: v.kayitlar.map((k) => (k.kimlik === 'leave_1' ? { ...k, govde: { ...k.govde, baslangic: `${buYil + 1}-02-02`, bitis: `${buYil + 1}-02-06` } } : k)) };
    ikAc('/ik/izinler', { veri });
    expect(await screen.findByText('Mehmet Deneme')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Yıl'), { target: { value: String(buYil) } });
    await waitFor(() => { expect(screen.queryByText('Mehmet Deneme')).toBeNull(); });
  });

  it('okuyan kişi listeyi görür; talep, onay ve düzenleme düğmesi yoktur', async () => {
    const { yazmalar } = ikAc('/ik/izinler', { kullanici: IK_OKUYAN });
    const satir = (await screen.findByText('Mehmet Deneme')).closest('tr') as HTMLElement;
    expect(screen.queryByRole('button', { name: 'İzin talebi' })).toBeNull();
    expect(within(satir).queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(within(satir).getByRole('button', { name: /Form/ })).toBeTruthy();
    fireEvent.click(satir);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yazmalar).toEqual([]);
  });

  it('onay yetkisi olmayan izin yazan Onayla ve Reddet görmez (Soru 854 b)', async () => {
    ikAc('/ik/izinler', { kullanici: { id: 5, ad: 'Deneme Yazan', islemler: ['ik.oku', 'ik.izin-yaz', 'sayfa.ik'] } });
    const satir = (await screen.findByText('Mehmet Deneme')).closest('tr') as HTMLElement;
    expect(within(satir).queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(within(satir).queryByRole('button', { name: 'Reddet' })).toBeNull();
  });

  it('salt okunur oturumda yazma düğmesi yoktur (210.6)', async () => {
    ikAc('/ik/izinler', { veri: ornekVeri({ saltOkunur: true }) });
    const satir = (await screen.findByText('Mehmet Deneme')).closest('tr') as HTMLElement;
    expect(within(satir).queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'İzin talebi' })).toBeNull();
  });

  it('durum süzgeci ve ad araması listeyi daraltır; not satırı sayar', async () => {
    ikAc('/ik/izinler');
    await screen.findByText('Mehmet Deneme');
    expect(screen.getByText('1 kayıt, onaylanan toplam 0 gün.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Çalışan ara'), { target: { value: 'ayşe' } });
    expect(await screen.findByText('0 kayıt, onaylanan toplam 0 gün.')).toBeTruthy();
  });

  it('bakiye sekmesi motorun hak edişini gösterir; ayrılan kişi listede yoktur', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T09:00:00'));
    try {
      ikAc('/ik/izinler');
      await screen.findByText('Mehmet Deneme');
      fireEvent.click(screen.getByRole('tab', { name: 'Bakiyeler' }));
      const tablo = await screen.findByRole('table', { name: 'İzin bakiyeleri' });
      const satir = within(tablo).getByText('Mehmet Deneme').closest('tr') as HTMLElement;
      const hucreler = within(satir).getAllByRole('cell').map((h) => h.textContent);
      // 01.03.2023 girişli kişi 20.10.2026'da 3 tam yıl çalışmış: 3 x 14 gün. Bekleyen talepte gün yazılı değil, sayılmaz.
      expect(hucreler.slice(2, 8)).toEqual(['3', '42', '0', '0', '0', '42']);
      expect(within(tablo).queryByText('Can Sınama')).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('izin formu kalan izni ve iş günü sayısını motordan önerir', async () => {
    ikAc('/ik/izinler');
    await screen.findByText('Mehmet Deneme');
    fireEvent.click(screen.getByRole('button', { name: 'İzin talebi' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Çalışan/), { target: { value: 'emp_b' } });
    expect(within(pencere).getByText(/Kalan yıllık izin: \d/)).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/Başlangıç/), { target: { value: '2026-12-07' } });
    fireEvent.change(within(pencere).getByLabelText(/Bitiş/), { target: { value: '2026-12-13' } });
    expect((within(pencere).getByLabelText(/Gün sayısı/) as HTMLInputElement).value).toBe('5');
  });

  it('takvim sekmesi ayla kesişen izni gösterir', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-03T09:00:00'));
    try {
      ikAc('/ik/izinler');
      await screen.findByText('Mehmet Deneme');
      fireEvent.click(screen.getByRole('tab', { name: 'Takvim' }));
      const tablo = await screen.findByRole('table', { name: /2026-11 izin takvimi/ });
      expect(within(tablo).getByText('Mehmet Deneme')).toBeTruthy();
      expect(within(tablo).getAllByRole('button', { name: /Yıllık izin, Beklemede/ })).toHaveLength(5);
    } finally { vi.useRealTimers(); }
  });
});

describe('P2 devam ve mesai', () => {
  it('ayın kayıtları ve toplamları; yazabilen satırı düzenler, okuyan düzenleyemez', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T09:00:00'));
    try {
      ikAc('/ik/devam');
      const satir = within(await screen.findByRole('table', { name: 'Devam ve mesai kayıtları' })).getByText('Mehmet Deneme').closest('tr') as HTMLElement;
      expect(within(satir).getByText('Beklemede')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Kayıt ekle' })).toBeTruthy();
      cleanup();
      ikAc('/ik/devam', { kullanici: IK_OKUYAN });
      const satir2 = within(await screen.findByRole('table', { name: 'Devam ve mesai kayıtları' })).getByText('Mehmet Deneme').closest('tr') as HTMLElement;
      expect(screen.queryByRole('button', { name: 'Kayıt ekle' })).toBeNull();
      fireEvent.click(satir2);
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('puantaj matrisi: yazabilen günü yazar (tek gün penceresi), kilitli kişinin hücresi tıklanmaz', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T09:00:00'));
    try {
      ikAc('/ik/devam');
      const yazmalar = puantajSun(ekim);
      await screen.findByRole('table', { name: 'Devam ve mesai kayıtları' });
      fireEvent.click(screen.getByRole('tab', { name: 'Puantaj' }));
      const tablo = await screen.findByRole('table', { name: /2026-10 puantajı/ });
      expect(within(tablo).getByRole('button', { name: /Mehmet Deneme, 01\.10\.2026: 08:00–18:00, 9 sa/ })).toBeTruthy();
      expect(within(tablo).queryAllByRole('button', { name: /^Ayşe Örnek, / })).toHaveLength(0);
      expect(screen.getByText('Fazla mesai önerileri')).toBeTruthy();
      fireEvent.click(within(tablo).getByRole('button', { name: /Mehmet Deneme, 02\.10\.2026/ }));
      const pencere = await screen.findByRole('dialog');
      fireEvent.change(within(pencere).getByLabelText('Giriş'), { target: { value: '07:30' } });
      fireEvent.change(within(pencere).getByLabelText('Çıkış'), { target: { value: '16:30' } });
      fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => { expect(yazmalar).toHaveLength(1); });
      expect(yazmalar[0]!.govde).toEqual({ gunler: [{ personel: 'emp_b', tarih: '2026-10-02', durum: 'calisti', giris: '07:30', cikis: '16:30', aciklama: null, surum: null }] });
    } finally { vi.useRealTimers(); }
  });

  it('puantaj: okuyan matrisi görür, yazamaz; öneri ve toplu giriş yoktur', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T09:00:00'));
    try {
      ikAc('/ik/devam', { kullanici: IK_OKUYAN });
      puantajSun(ekim);
      await screen.findByRole('table', { name: 'Devam ve mesai kayıtları' });
      // Kayıtlar'da aranan ad Puantaj'ı süzmez (5237).
      fireEvent.change(screen.getByLabelText('Çalışan ara'), { target: { value: 'Mehmet' } });
      fireEvent.click(screen.getByRole('tab', { name: 'Puantaj' }));
      const tablo = await screen.findByRole('table', { name: /2026-10 puantajı/ });
      expect((screen.getByLabelText('Çalışan ara') as HTMLInputElement).value).toBe('');
      expect(within(tablo).getByText('Ayşe Örnek')).toBeTruthy();
      expect(within(tablo).queryAllByRole('button', { name: /, \d\d\.10\.2026/ })).toHaveLength(0);
      expect(screen.queryByText('Fazla mesai önerileri')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Toplu giriş' })).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('salt okunur oturumda puantaj yazılmaz (210.6)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T09:00:00'));
    try {
      ikAc('/ik/devam', { kullanici: IK_YONETICI, veri: ornekVeri({ saltOkunur: true }) });
      puantajSun(ekim);
      await screen.findByRole('table', { name: 'Devam ve mesai kayıtları' });
      fireEvent.click(screen.getByRole('tab', { name: 'Puantaj' }));
      await screen.findByRole('table', { name: /2026-10 puantajı/ });
      expect(screen.queryByRole('button', { name: 'Toplu giriş' })).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});
