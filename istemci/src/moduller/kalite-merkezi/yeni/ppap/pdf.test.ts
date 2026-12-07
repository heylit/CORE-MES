import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { PpapOgesi } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { eksikOgeSayisi, logoBelgesi, pdfOgeKipi, ppapPdf, ppapPdfModeli, yerImiSayfalari, type PpapPdfGirdisi } from './pdf.ts';

// 4206 D3c-2: PPAP paket PDF'i. Model yapısı (parçalar, içindekiler, EKSİK, iç kopya, seviye 5) ve üretilen PDF'in yer imleri ve
// sayfa numaraları ölçülür. Veri uydurmadır (ORN-); yerleşik yazı tipi (testte dosya okunmaz).
const oge = (n: number, ek: Partial<PpapOgesi> = {}): PpapOgesi => ({
  oge: n, ad: `ORN- öğe ${String(n)}`, gerek: 'sakla', kaynak: 'elle', durum: null, ozet: null, yol: null,
  elleDurum: null, musteriGeregi: null, aciklama: null, guncelleyenAd: null, guncelleme: null, ...ek,
});
const GONDER: Readonly<Record<number, Partial<PpapOgesi>>> = {
  1: { gerek: 'gonder', durum: 'tamam', kaynak: 'resim', ozet: 'Rev B, 2 balon' },
  2: { gerek: 'gonder', durum: 'bekliyor' },
  3: { gerek: 'gonder', durum: 'tamam' },
  9: { gerek: 'gonder', durum: 'tamam' },
  13: { gerek: 'gonder', durum: 'gerekmez', aciklama: 'ORN- müşteri görünüş istemiyor' },
  18: { gerek: 'gonder', kaynak: 'psw', durum: 'bekliyor' },
};
const dosya = (seviye: number) => ({
  dosya: {
    id: 7, resimId: 3, malzemeNo: 40, parcaKodu: 'ORN-001', parcaAdi: 'ORN- Flanş', revizyon: 'B', seviye, neden: 'yeni-parca', pswDurumu: 'hazirlaniyor',
    acilis: '2026-11-30T07:30:00.000Z', aciklama: null, acanAd: 'Deneme Mühendis', surum: 4, kapali: false, gonderilecek: 5, hazir: 3,
  },
  ogeler: Array.from({ length: 18 }, (_, i) => oge(i + 1, seviye === 5 ? {} : GONDER[i + 1] ?? {})),
});
const EK_PDF = async (): Promise<Uint8Array> => { const d = await PDFDocument.create(); d.addPage(); d.addPage(); return d.save(); };
const OGELER: Record<string, unknown> = {
  1: { tur: 'resim', resimId: 3, revizyon: 'B', balonlar: [
    { no: 1, nominal: 'Ø10', tolerans: null, alt: '9.95', ust: '10.05', tur: null, kritik: false, sinif: 'CC' },
    { no: 2, nominal: '45°', tolerans: '±0,5°', alt: null, ust: null, tur: null, kritik: true, sinif: null },
  ] },
  3: { tur: 'ek', kapali: false, ekler: [
    { ozet: 'a'.repeat(64), ad: 'ORN- onay.pdf', boyut: 1200, tur: 'pdf', ekleyenAd: 'Deneme Kişi', zaman: '2026-12-01T08:00:00.000Z' },
    { ozet: 'b'.repeat(64), ad: 'ORN- eksik.pdf', boyut: 10, tur: 'pdf', ekleyenAd: null, zaman: '2026-12-01T08:00:00.000Z' },
  ] },
  9: { tur: 'boyutsal', secili: [5], secim: null, numuneler: [], olcumler: [] },
};
const girdi = (ek: Partial<PpapPdfGirdisi> = {}, seviye = 3): PpapPdfGirdisi => ({
  dosyaId: 7, paketNo: 2, icKopya: false, paket: {
    hazirlama: '2026-12-06T10:05:00.000Z', hazirlayanAd: 'Deneme Hazırlayan', hazirlayanUnvan: 'ORN- Kalite mühendisi',
    onaylayanAd: 'Deneme Onaylayan', onaylayanUnvan: null, onaylandi: '2026-12-06T11:30:00.000Z',
  },
  icerik: { bicim: 1, dosya: dosya(seviye), ogeler: OGELER },
  ek: async (_o, ozet) => { if (ozet.startsWith('a')) return EK_PDF(); throw new Error('yok'); },
  ...ek,
});

describe('PPAP paket PDF (4206 D3c-2)', () => {
  it('öğe kipi: müşteri kopyasına yalnız gönder; tamam değilse EKSİK; gerekmez her kopyada; iç kopya saklananı da alır', () => {
    expect(pdfOgeKipi({ gerek: 'gonder', durum: 'tamam' }, false)).toBe('icerik');
    expect(pdfOgeKipi({ gerek: 'gonder', durum: 'bekliyor' }, false)).toBe('eksik');
    expect(pdfOgeKipi({ gerek: 'gonder', durum: null }, false)).toBe('eksik');
    expect(pdfOgeKipi({ gerek: 'gonder', durum: 'eksik' }, false)).toBe('eksik');
    expect(pdfOgeKipi({ gerek: 'sakla', durum: 'tamam' }, false)).toBe('sakla');
    expect(pdfOgeKipi({ gerek: 'musteri', durum: 'tamam' }, false)).toBe('musteri');
    expect(pdfOgeKipi({ gerek: 'sakla', durum: 'gerekmez' }, false)).toBe('gerekmez');
    expect(pdfOgeKipi({ gerek: 'sakla', durum: 'tamam' }, true)).toBe('icerik');
    expect(pdfOgeKipi({ gerek: 'sakla', durum: null }, true)).toBe('eksik');
  });

  it('müşteri kopyası: kapak, içindekiler (18 satır), PSW, gönderilecek öğeler; eksik öğe EKSİK; ekler sayfa olarak; okunamayan ek not olur', async () => {
    const m = await ppapPdfModeli(girdi());
    expect(m.filigran).toBeNull();
    expect(m.parcalar.map((p) => p.yerImi)).toEqual([
      'Kapak', 'İçindekiler', 'PSW', '1. ORN- öğe 1', '2. ORN- öğe 2', '3. ORN- öğe 3', '3. Ek: ORN- onay.pdf', '3. Ek: ORN- eksik.pdf', '9. ORN- öğe 9',
    ]);
    const parca = (ad: string) => m.parcalar.find((p) => p.yerImi === ad)!;
    expect(parca('3. Ek: ORN- onay.pdf').tur).toBe('pdf');
    const eksikEk = parca('3. Ek: ORN- eksik.pdf');
    expect(eksikEk.tur === 'belge' && eksikEk.model.bolumler).toEqual([{ tur: 'paragraf', metin: 'Ek okunamadı.' }]);
    const iki = parca('2. ORN- öğe 2');
    expect(iki.tur === 'belge' && iki.model.baslik).toBe('2. ORN- öğe 2: EKSİK');
    const bir = parca('1. ORN- öğe 1');
    if (bir.tur !== 'belge') throw new Error('belge değil');
    expect(bir.model.bolumler[0]).toEqual({ tur: 'paragraf', metin: 'Rev B, 2 balon' });
    const balon = bir.model.bolumler.find((b) => b.tur === 'tablo');
    expect(balon?.tur === 'tablo' && balon.satirlar).toEqual([['1', 'Ø10', '9,95 – 10,05', '—', 'CC'], ['2', '45°', '±0,5°', '—', 'Kritik']]);
    const dokuz = parca('9. ORN- öğe 9');
    expect(dokuz.tur === 'belge' && dokuz.model.yon).toBe('yatay');
    const ic = parca('İçindekiler');
    if (ic.tur !== 'belge' || ic.model.bolumler[0]?.tur !== 'tablo') throw new Error('içindekiler tablosu yok');
    const satirlar = ic.model.bolumler[0].satirlar;
    expect(satirlar).toHaveLength(18);
    expect(satirlar[1]).toEqual(['2', 'ORN- öğe 2', 'Gönder', 'EKSİK', '—']);
    expect(satirlar[3]).toEqual(['4', 'ORN- öğe 4', 'Sakla', 'Atölyede saklanır, istenince gösterilir', '—']);
    expect(satirlar[12]).toEqual(['13', 'ORN- öğe 13', 'Gönder', 'Gerekmez: ORN- müşteri görünüş istemiyor', '—']);
    const psw = parca('PSW');
    expect(psw.tur === 'belge' && psw.model.imzalar).toEqual([
      'Hazırlayan (ıslak imza)\nDeneme Hazırlayan\nTarih: 06.12.2026 10:05', 'Onaylayan (ıslak imza)\nDeneme Onaylayan\nTarih: 06.12.2026 11:30',
      'Müşteri\nAd, unvan:\nTarih:',
    ]);
    expect(m.kagitBasligi?.logo).toBeNull();
  });

  it('iç kopya filigranlı ve saklanan öğeleri de alır; seviye 5 yalnız kapak, içindekiler ve PSW', async () => {
    const ic = await ppapPdfModeli(girdi({ icKopya: true }));
    expect(ic.filigran).toBe('İÇ KOPYA');
    expect(ic.parcalar.map((p) => p.yerImi)).toContain('4. ORN- öğe 4');
    expect(ic.parcalar.filter((p) => p.yerImi !== 'Kapak' && p.yerImi !== 'İçindekiler' && p.yerImi !== 'PSW' && !p.yerImi.includes('Ek:'))).toHaveLength(16);
    const bes = await ppapPdfModeli(girdi({}, 5));
    expect(bes.parcalar.map((p) => p.yerImi)).toEqual(['Kapak', 'İçindekiler', 'PSW']);
    const kapak = bes.parcalar[0]!;
    expect(kapak.tur === 'belge' && kapak.model.bolumler.map((b) => (b.tur === 'paragraf' ? b.metin : ''))).toContain('Seviye 5: bütün kayıtlar sahada incelenir; pakette yalnız PSW ve içindekiler vardır.');
  });

  it('gevşek içerik: bozuk öğe içeriği not olur, PDF yine üretilir; dosya özeti yoksa hata', async () => {
    const m = await ppapPdfModeli(girdi({ icerik: { bicim: 1, dosya: dosya(3), ogeler: { ...OGELER, 1: { tur: 'resim' } } } }));
    const bir = m.parcalar.find((p) => p.yerImi === '1. ORN- öğe 1')!;
    expect(bir.tur === 'belge' && bir.model.bolumler.some((b) => b.tur === 'paragraf' && b.metin.includes('okunamadı'))).toBe(true);
    await expect(ppapPdfModeli(girdi({ icerik: { bicim: 1, ogeler: {} } }))).rejects.toThrow(/okunamadı/);
  });

  it('üretilen PDF: yer imleri belge sırasıyla, içindekiler sayfa numarası yer imiyle aynı; bozuk ek PDF not sayfası olur', async () => {
    const veri = await ppapPdf(girdi({ ek: async (_o, ozet) => (ozet.startsWith('a') ? EK_PDF() : new TextEncoder().encode('%PDF-bozuk')) }), 'yerlesik');
    const sayfalar = await yerImiSayfalari(veri);
    expect([...sayfalar.keys()]).toEqual([
      'Kapak', 'İçindekiler', 'PSW', '1. ORN- öğe 1', '2. ORN- öğe 2', '3. ORN- öğe 3', '3. Ek: ORN- onay.pdf', '3. Ek: ORN- eksik.pdf', '9. ORN- öğe 9',
    ]);
    expect(sayfalar.get('Kapak')).toBe(1);
    const onay = sayfalar.get('3. Ek: ORN- onay.pdf')!;
    expect(sayfalar.get('3. Ek: ORN- eksik.pdf')).toBe(onay + 2);
    // İkinci geçişin modeli bu sayfaları içindekilere yazar.
    const m = await ppapPdfModeli(girdi(), sayfalar);
    const ic = m.parcalar[1]!;
    if (ic.tur !== 'belge' || ic.model.bolumler[0]?.tur !== 'tablo') throw new Error('içindekiler tablosu yok');
    const t = ic.model.bolumler[0].satirlar;
    expect(t[0]![4]).toBe(String(sayfalar.get('1. ORN- öğe 1')));
    expect(t[17]![4]).toBe(String(sayfalar.get('PSW')));
    expect(t[3]![4]).toBe('—');
    const pdf = await PDFDocument.load(veri);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(onay + 2);
  });
  it('kurum logosu: PNG ve JPEG veri adresi gömülür, WebP ve bozuk adres boş kutu; eksik öğe sayısı müşteri kopyasındaki EKSİK sayfalarıdır', async () => {
    expect(logoBelgesi('data:image/png;base64,AAEC')).toEqual({ tur: 'png', veri: new Uint8Array([0, 1, 2]) });
    expect(logoBelgesi('data:image/jpeg;base64,AAEC')?.tur).toBe('jpg');
    expect(logoBelgesi('data:image/webp;base64,AAEC')).toBeNull();
    expect(logoBelgesi('data:image/png;base64,A')).toBeNull();
    expect(logoBelgesi(null)).toBeNull();
    const logo = { tur: 'png' as const, veri: new Uint8Array([0, 1, 2]) };
    expect((await ppapPdfModeli(girdi({ logo }))).kagitBasligi?.logo).toBe(logo);
    const g = girdi();
    const m = await ppapPdfModeli(g);
    expect(eksikOgeSayisi(g.icerik)).toBe(m.parcalar.filter((p) => p.tur === 'belge' && p.model.baslik?.endsWith(': EKSİK')).length);
    expect(eksikOgeSayisi(g.icerik)).toBeGreaterThan(0);
    expect(eksikOgeSayisi({})).toBeNull();
  });

  // 4206 D4: PSW bilgileri ve elektronik onay (karar 11).
  it('kapak ve PSW müşteri, sipariş no, ağırlık ve hazırlayanın görevini taşır; onay tablosu elektronik onayı yazar, görevsiz onaylayanda "—"', async () => {
    const c = dosya(3);
    const icerik = { bicim: 1, dosya: { ...c, dosya: { ...c.dosya, musteriFirmaId: 4, musteriAd: 'ORN- Müşteri', siparisNo: 'ORN-SP-1', parcaAgirligiKg: '1.2500' } }, ogeler: OGELER };
    const m = await ppapPdfModeli(girdi({ icerik }));
    const kapak = m.parcalar[0]!;
    if (kapak.tur !== 'belge') throw new Error('kapak yok');
    const bilgi = Object.fromEntries((kapak.model.bilgiler ?? []).map((b) => [b.etiket, b.deger]));
    expect(bilgi).toMatchObject({ Müşteri: 'ORN- Müşteri', 'Sipariş no': 'ORN-SP-1', 'Parça ağırlığı': '1,25 kg', Hazırlayan: 'Deneme Hazırlayan (ORN- Kalite mühendisi)' });
    const psw = m.parcalar.find((p) => p.yerImi === 'PSW')!;
    if (psw.tur !== 'belge') throw new Error('PSW yok');
    expect(psw.model.bilgiler?.find((b) => b.etiket === 'Müşteri')?.deger).toBe('ORN- Müşteri');
    // 4206 D5: PDF gönderimden önce üretilir; PSW durumu (hep "Hazırlanıyor") basılmaz, onay tablosu yeter.
    expect(psw.model.bilgiler?.map((b) => b.etiket)).not.toContain('PSW durumu');
    const tablo = psw.model.bolumler.find((b) => b.tur === 'tablo');
    expect(tablo?.tur === 'tablo' && tablo.satirlar).toEqual([
      ['Hazırlayan', 'Deneme Hazırlayan', 'ORN- Kalite mühendisi', '06.12.2026 10:05', 'Elektronik onay'],
      ['Onaylayan', 'Deneme Onaylayan', '—', '06.12.2026 11:30', 'Elektronik onay'],
    ]);
    // Karar 11: onay ad, görev ve zamanla basılır; görevi olan onaylayanın görevi satırda.
    const gorevli = await ppapPdfModeli(girdi({ icerik, paket: {
      hazirlama: '2026-12-06T10:05:00.000Z', hazirlayanAd: 'Deneme Hazırlayan', hazirlayanUnvan: 'ORN- Kalite mühendisi',
      onaylayanAd: 'Deneme Onaylayan', onaylayanUnvan: 'ORN- Kalite sorumlusu', onaylandi: '2026-12-06T11:30:00.000Z',
    } }));
    const psw2 = gorevli.parcalar.find((p) => p.yerImi === 'PSW')!;
    if (psw2.tur !== 'belge') throw new Error('PSW yok');
    const tablo2 = psw2.model.bolumler.find((b) => b.tur === 'tablo');
    expect(tablo2?.tur === 'tablo' && tablo2.satirlar[1]).toEqual(['Onaylayan', 'Deneme Onaylayan', 'ORN- Kalite sorumlusu', '06.12.2026 11:30', 'Elektronik onay']);
  });

  it('D4 öncesi paket (PSW alanı yok) ve onaysız paket: alanlar "—", onaylayan kutusu boş, tabloda "Onaylanmadı"', async () => {
    const m = await ppapPdfModeli(girdi({ paket: {
      hazirlama: '2026-12-06T10:05:00.000Z', hazirlayanAd: null, hazirlayanUnvan: null, onaylayanAd: null, onaylayanUnvan: null, onaylandi: null,
    } }));
    const kapak = m.parcalar[0]!;
    if (kapak.tur !== 'belge') throw new Error('kapak yok');
    const bilgi = Object.fromEntries((kapak.model.bilgiler ?? []).map((b) => [b.etiket, b.deger]));
    expect(bilgi).toMatchObject({ Müşteri: '—', 'Sipariş no': '—', 'Parça ağırlığı': '—', Hazırlayan: '—' });
    const psw = m.parcalar.find((p) => p.yerImi === 'PSW')!;
    if (psw.tur !== 'belge') throw new Error('PSW yok');
    expect(psw.model.imzalar).toEqual(['Hazırlayan\nAd, unvan:\nTarih:', 'Onaylayan\nAd, unvan:\nTarih:', 'Müşteri\nAd, unvan:\nTarih:']);
    const tablo = psw.model.bolumler.find((b) => b.tur === 'tablo');
    expect(tablo?.tur === 'tablo' && tablo.satirlar[0]).toEqual(['Hazırlayan', '—', '—', '06.12.2026 10:05', '—']);
    expect(tablo?.tur === 'tablo' && tablo.satirlar[1]).toEqual(['Onaylayan', '—', '—', '—', 'Onaylanmadı']);
  });
});
