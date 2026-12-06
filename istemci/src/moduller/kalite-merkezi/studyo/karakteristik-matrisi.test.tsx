import { describe, expect, it } from 'vitest';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, MUAYENECI, MUHENDIS, type SunucuSecenegi, kmIsSekmesi } from '../yeni/test-ortak.tsx';

// Uydurma deneme verisi: üç balon (1 CC ve Op 10'da oluşur, 2 kritik ve hiçbir grupta değil, 3 sıradan), iki operasyon.
const balon = (id: number, no: number, o: Partial<KmResim['balonlar'][number]> = {}) => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, ...o,
});
// Hücre içi düzenleme (4207 dilim 6a): hücreye bas, yaz, alandan çık.
function hucreYaz(p: HTMLElement, ad: string, deger: string) {
  fireEvent.click(within(p).getByRole('button', { name: new RegExp(`^${ad}:`) }));
  const g = within(p).getByLabelText(ad);
  fireEvent.change(g, { target: { value: deger } });
  fireEvent.blur(g);
}
const hucreDegeri = (p: HTMLElement, ad: string): string => within(p).getByRole('button', { name: new RegExp(`^${ad}:`) }).getAttribute('aria-label') ?? '';
function siddetHucresi(p: HTMLElement, balon: number): string {
  const sutun = within(p).getAllByRole('columnheader').findIndex((h) => h.textContent === 'PFMEA şiddeti');
  const satir = within(p).getByRole('button', { name: new RegExp(`^Balon ${balon} Sınıf:`) }).closest('tr');
  if (sutun < 0 || satir === null) throw new Error('şiddet hücresi yok');
  return (satir as HTMLTableRowElement).cells[sutun]?.textContent ?? '';
}
const resim = (o: Partial<KmResim> = {}): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 1,
  eklendi: '2026-10-20T08:00:00.000Z', gruplarSurum: 4, karakteristikSurum: 3,
  balonlar: [balon(1, 1, { sinif: 'CC', olusturanOperasyonId: 101 }), balon(2, 2, { kritik: true }), balon(3, 3)],
  gruplar: [{ id: 5, ad: 'A', balonlar: [1, 3], operasyonlar: [{ operasyonId: 101, opNo: 10 }] }], ...o,
});
const parca = (r: KmResim): KmStudyoParcaCevabi => ({
  resimler: [r], numunePlanlari: [], alinmamis: 0,
  operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }, { operasyonId: 102, opNo: 20, ad: 'Delme' }],
});
const secenek = (r: KmResim): SunucuSecenegi => ({
  parcalar: [{ malzemeNo: 7, kod: 'DNM-07', ad: 'Deneme gövde', aktif: true }], emirler: [], studyo: { parcalar: { 7: parca(r) } },
});
const ac = async () => {
  return kmIsSekmesi('Karakteristik matrisi');
};

describe('Karakteristik matrisi (3848-1)', () => {
  it('kontrolsüz özel karakteristik önce gösterilir; Özel ve Hepsi süzgeci satırları açar', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim()));
    const p = await ac();
    expect(within(p).getByText('Kontrol yok')).toBeTruthy();
    expect(within(p).getAllByText(/^2 · Ø20/).length).toBeGreaterThan(0);
    expect(within(p).queryAllByText(/^1 · Ø10/)).toHaveLength(0);
    fireEvent.click(within(p).getByRole('button', { name: 'Hepsi (3)' }));
    await waitFor(() => { expect(within(p).getAllByText(/^3 · Ø30/).length).toBeGreaterThan(0); });
    expect(within(p).getAllByText('Oluşturur + kontrol').length).toBeGreaterThan(0);
    expect(within(p).queryByRole('button', { name: 'Sınıf ve oluşturanı düzenle' })).toBeNull();
  });

  it('kalite onaylı kullanıcı sınıf ve oluşturan operasyonu düzenler; resmin bütün tanımı sürümüyle yazılır', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }));
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    // Düzenlemede alt çubuk yapışık (Kaydet uzun listede görünür kalır).
    expect(within(p).getByRole('button', { name: 'Kaydet' }).closest('.km-st-is-alt')?.hasAttribute('data-yapiskan')).toBe(true);
    hucreYaz(p, 'Balon 2 Sınıf', 'SC');
    hucreYaz(p, 'Balon 3 Oluşturan operasyon', 'Op 20');
    // Boşaltılan sınıf Standart'tır: gövdede null gider, boş metin değil.
    hucreYaz(p, 'Balon 1 Sınıf', '');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/karakteristikler')?.govde).toEqual({
        surum: 3, planSurum: 1,
        karakteristikler: [
          { no: 1, sinif: null, olusturanOperasyonId: 101 }, { no: 2, sinif: 'SC', olusturanOperasyonId: null }, { no: 3, sinif: null, olusturanOperasyonId: 102 },
        ],
      });
    });
  });

  it('4207 madde 2: sınıf seçimi Excel sınıflarıdır (CC, KK, SC, IC; boş standart); özet sınıf başına sayar, KK hata, IC bilgi tonundadır', async () => {
    const r = resim({ balonlar: [balon(1, 1, { sinif: 'KK' }), balon(2, 2, { sinif: 'IC' }), balon(3, 3, { sinif: 'KK' })] });
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(r));
    const p = await ac();
    expect(within(p).getByText(/\(KK 2, IC 1\)/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Hepsi (3)' }));
    await waitFor(() => { expect(within(p).getAllByText('KK').length).toBeGreaterThan(0); });
    expect(within(p).getAllByText('KK')[0]?.closest('.tc-rozet')?.className).toMatch(/tc-rozet-hata/);
    expect(within(p).getAllByText('IC')[0]?.closest('.tc-rozet')?.className).toMatch(/tc-rozet-bilgi/);
    // Rozet kısaltmanın anlamını fareyle başlıkta, ekran okuyucuya gizli metinde verir.
    const kk = within(p).getAllByText('KK')[0]!.closest('.tc-rozet')!;
    expect([kk.parentElement?.getAttribute('title'), kk.textContent]).toEqual(['KK · müşteri kritik', 'KK · müşteri kritik']);
    fireEvent.click(within(p).getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }));
    expect(hucreDegeri(p, 'Balon 2 Sınıf')).toMatch(/IC · iç önemli/);
    // Listede olmayan sınıf ve rotada olmayan op hücre hatasıdır; neden Kaydet yanında yazılır, Kaydet kapalı.
    hucreYaz(p, 'Balon 2 Sınıf', 'XX');
    hucreYaz(p, 'Balon 3 Oluşturan operasyon', 'Op 99');
    expect(within(p).getAllByRole('status').some((x) => x.textContent === '2 hücre hatalı: Balon 2 Sınıf, Balon 3 Oluşturan operasyon. Düzeltince Kaydet açılır.')).toBe(true);
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    hucreYaz(p, 'Balon 2 Sınıf', 'KK');
    hucreYaz(p, 'Balon 3 Oluşturan operasyon', '');
    expect(within(p).getAllByRole('status').some((x) => (x.textContent ?? '').includes('hücre hatalı'))).toBe(false);
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('rotadan kalkmış kayıtlı op değişmeden kalırsa kayıt açıktır; aynı hücreye rotada olmayan yeni op yazılınca hata', async () => {
    const r = resim({ balonlar: [balon(1, 1, { olusturanOperasyonId: 999 }), balon(2, 2), balon(3, 3)] });
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(r));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }));
    hucreYaz(p, 'Balon 2 Sınıf', 'SC');
    expect(within(p).queryAllByRole('status').some((x) => (x.textContent ?? '').includes('hücre hatalı'))).toBe(false);
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
    hucreYaz(p, 'Balon 1 Oluşturan operasyon', 'Op 99');
    // Bulunamayan yazım hücrede olduğu gibi kalır (soru işareti değil), düzeltmek için görülür.
    expect(hucreDegeri(p, 'Balon 1 Oluşturan operasyon')).toMatch(/: Op 99/);
    expect(within(p).getAllByRole('status').some((x) => x.textContent === '1 hücre hatalı: Balon 1 Oluşturan operasyon. Düzeltince Kaydet açılır.')).toBe(true);
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    expect(s.yazmalar).toHaveLength(0);
  });

  it('başka sekmeye geçip dönünce kaydedilmemiş taslak yerinde kalır (4087-1)', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }));
    hucreYaz(p, 'Balon 2 Sınıf', 'SC');
    await kmIsSekmesi('Kontrol planı');
    const geri = await ac();
    expect(hucreDegeri(geri, 'Balon 2 Sınıf')).toMatch(/SC · önemli/);
    expect((within(geri).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
    expect(s.yazmalar.filter((y) => y.yol.endsWith('/karakteristikler'))).toHaveLength(0);
  });

  it('4207-7c sınıf PFMEA şiddetiyle uyuşmazsa uyarı: okumada sınıfın yanında; düzenlemede şiddet sütunu taslak sınıfla anında değişir', async () => {
    const z = (zincirNo: number, balonNo: number, siddet: number) => ({
      zincirNo, opNo: 10, balonNo, hataTuru: 'ORN- hata', etki: null, siddet, neden: null, onleme: null, tespit: null, oncelik: null,
    });
    const s = secenek(resim());
    // Balon 1 CC ama en yüksek şiddet 7; balon 2 sınıfsız ve şiddet 9; balon 3 şiddet yok.
    s.studyo = { ...s.studyo, pfmea: { 7: { bagli: true, pfmea: { surum: 1, yayinliRevizyon: 1, zincirler: [z(1, 1, 7), z(2, 1, 5), z(3, 2, 9)] } } } };
    kmAc('resimler?parca=7', MUHENDIS, {}, s);
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Hepsi (3)' }));
    // Okumada sınıfın yanında kısa rozet; tam metin başlıkta.
    expect(await within(p).findByTitle('PFMEA şiddeti 7: CC için 9-10 beklenir')).toBeTruthy();
    expect(within(p).getByTitle('PFMEA şiddeti 9: CC ya da KK beklenir').textContent).toMatch(/^Şiddet 9 · CC\/KK beklenir/);
    expect(within(p).queryByTitle(/PFMEA şiddeti 5/)).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }));
    expect(within(p).getByRole('columnheader', { name: 'PFMEA şiddeti' })).toBeTruthy();
    const uyarilar = () => within(p).queryAllByText(/^PFMEA şiddeti \d+:/).map((e) => e.textContent);
    expect(uyarilar()).toEqual(['PFMEA şiddeti 7: CC için 9-10 beklenir', 'PFMEA şiddeti 9: CC ya da KK beklenir']);
    hucreYaz(p, 'Balon 2 Sınıf', 'KK');
    await waitFor(() => { expect(uyarilar()).toEqual(['PFMEA şiddeti 7: CC için 9-10 beklenir']); });
    hucreYaz(p, 'Balon 1 Sınıf', 'SC');
    await waitFor(() => { expect(uyarilar()).toEqual([]); });
    // Tutarlı balonda sütun yalnız şiddet sayısını, şiddetsiz balonda çizgi gösterir.
    expect([siddetHucresi(p, 1), siddetHucresi(p, 2), siddetHucresi(p, 3)]).toEqual(['7', '9', '—']);
    // Uyarı kaydı durdurmaz: değişiklik varken Kaydet açık.
    hucreYaz(p, 'Balon 1 Sınıf', 'IC');
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('4207-7c PFMEA bağlı olmayan parçada düzenlemede şiddet sütunu ve uyarı yok', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }));
    expect(within(p).getByRole('columnheader', { name: /Sınıf/ })).toBeTruthy();
    expect(within(p).queryByRole('columnheader', { name: 'PFMEA şiddeti' })).toBeNull();
    expect(within(p).queryAllByText(/^PFMEA şiddeti/)).toEqual([]);
  });

  it('grup ataması yoksa kontrol bilinmez notu çıkar; eski revizyonda düzenleme yok', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ eski: true, gruplar: [] })));
    const p = await ac();
    expect(within(p).getByText(/operasyonlara grup bağlanmamış/)).toBeTruthy();
    expect(within(p).getByText('Eski revizyon salt okunur; güncel revizyonda düzenlenir.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Sınıf ve oluşturanı düzenle' })).toBeNull();
  });
});
