import { describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, MUAYENECI, MUHENDIS, type SunucuSecenegi, kmDaha } from '../yeni/test-ortak.tsx';

// Uydurma deneme verisi: iki balon; 1 CC, Op 10 kontrol eder, tepki planı HTML biçimli kullanıcı metni; 2 atanmamış ve ölçümsüz.
const balon = (id: number, no: number, o: Partial<KmResim['balonlar'][number]> = {}) => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null, ...o,
});
const TEPKI = '<b>ORN- durdur</b>';
const resim = (o: Partial<KmResim> = {}): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 3,
  eklendi: '2026-10-20T08:00:00.000Z', gruplarSurum: 4, karakteristikSurum: 3, kontrolAsamasi: 'prototip', kontrolTablosuSurum: 5,
  balonlar: [balon(1, 1, { sinif: 'CC', alet: 'ORN- kumpas', tepkiPlani: TEPKI }), balon(2, 2)],
  gruplar: [{ id: 5, ad: 'A', balonlar: [1], operasyonlar: [{ operasyonId: 101, opNo: 10 }] }], ...o,
});
const parca = (r: KmResim): KmStudyoParcaCevabi => ({
  resimler: [r], alinmamis: 0, operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }],
  numunePlanlari: [{ opNo: 10, surum: 1, kurallar: [{ kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }] }],
});
const secenek = (r: KmResim): SunucuSecenegi => ({
  parcalar: [{ malzemeNo: 7, kod: 'DNM-07', ad: 'Deneme gövde', aktif: true }], emirler: [], studyo: { parcalar: { 7: parca(r) } },
});
const ac = async () => {
  await kmDaha('Kontrol planı');
  return screen.findByRole('dialog', { name: 'Kontrol planı' });
};

describe('Kontrol planı penceresi (3848-3)', () => {
  it('tablo var olan veriyi gösterir; tepki metni yalnız metindir; onayı olmayan düzenleyemez', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim()));
    const p = await ac();
    expect(within(p).getByText(/Aşama: Prototip/)).toBeTruthy();
    expect(within(p).getAllByText(TEPKI).length).toBeGreaterThan(0);
    expect(p.querySelector('b')).toBeNull();
    expect(within(p).getAllByText('Op 10: İlk parça · Kalite').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Atanmamış').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Ölçüm tanımlı değil').length).toBeGreaterThan(0);
    expect(within(p).queryByRole('button', { name: 'Aşama ve tepki planını düzenle' })).toBeNull();
  });

  it('kalite onaylı kullanıcı aşama ve tepki planını yazar; resmin bütün tablosu sürümleriyle gider', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(within(p).getByRole('button', { name: 'Aşama ve tepki planını düzenle' }));
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText('Aşama'), { target: { value: 'seri' } });
    fireEvent.change(within(p).getByLabelText('Balon 2 tepki planı'), { target: { value: ' ORN- ayır ' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/kontrol-tablosu')?.govde).toEqual({
        surum: 5, planSurum: 3, asama: 'seri', tepkiler: [{ no: 1, tepki: TEPKI }, { no: 2, tepki: 'ORN- ayır' }],
      });
    });
  });

  it('eski revizyonda düzenleme yok', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ eski: true })));
    const p = await ac();
    expect(within(p).getByText('Eski revizyon salt okunur; güncel revizyonda düzenlenir.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Aşama ve tepki planını düzenle' })).toBeNull();
  });

  it('3970 a: PFMEA bağlı değilse durum yazılır, sütun çıkmaz', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim()));
    const p = await ac();
    expect(await within(p).findByText('PFMEA bağlı değil.')).toBeTruthy();
    expect(within(p).queryByText('Kontrol yöntemi (PFMEA)')).toBeNull();
  });

  it('3970 a: PFMEA bağlıysa yöntem ve zincir canlı okunur; proses satırı ve karşılıksız riskli zincir eksik olarak görünür', async () => {
    const r = resim({ prosesKarakteristikleri: [{ opNo: 10, karakteristik: 'ORN- fırın sıcaklığı', spesifikasyon: null, olcum: null, numune: '1', siklik: 'Her parti', tepki: 'ORN- partiyi ayır', zincirNo: 3 }] });
    const z = { opNo: 10, etki: null, siddet: null, neden: null, onleme: null, tespit: null } as const;
    const s = secenek(r);
    s.studyo = { ...s.studyo, pfmea: { 7: { bagli: true, pfmea: { surum: 1, yayinliRevizyon: 2, zincirler: [
      { ...z, zincirNo: 1, balonNo: 1, hataTuru: 'ORN- çap büyük', tespit: 'ORN- ilk parça ölçümü', oncelik: 'yuksek' },
      { ...z, zincirNo: 3, balonNo: null, hataTuru: 'ORN- sertlik düşük', onleme: 'ORN- fırın kaydı', oncelik: 'yuksek' },
      { ...z, zincirNo: 4, balonNo: null, hataTuru: 'ORN- çapak', neden: 'ORN- takım aşınması', oncelik: 'yuksek' },
    ] } } } };
    kmAc('resimler?parca=7', MUAYENECI, {}, s);
    const p = await ac();
    expect(await within(p).findByText('PFMEA Rev 2 ile bağlı · 1 eksik. Kontrol yöntemi PFMEA’nın önleme ve tespitinden okunur.')).toBeTruthy();
    expect(within(p).getAllByText('Kontrol yöntemi (PFMEA)').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Tespit: ORN- ilk parça ölçümü').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Önleme: ORN- fırın kaydı').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('ORN- fırın sıcaklığı').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('1 · Her parti').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('ORN- takım aşınması').length).toBeGreaterThan(0);
    expect(within(p).getAllByText(/Proses satırı yok$/).length).toBeGreaterThan(0);
  });

  it('3970 a: proses satırı eklenir, zincir seçilince ad dolar; gövde bütün listeyi taşır', async () => {
    const r = resim({ prosesKarakteristikleri: [] });
    const s = secenek(r);
    s.studyo = { ...s.studyo, pfmea: { 7: { bagli: true, pfmea: { surum: 1, yayinliRevizyon: 1, zincirler: [
      { zincirNo: 4, opNo: 10, balonNo: null, hataTuru: 'ORN- çapak', etki: null, siddet: null, neden: 'ORN- takım aşınması', onleme: null, tespit: null, oncelik: 'yuksek' },
    ] } } } };
    const sunucu = kmAc('resimler?parca=7', MUHENDIS, {}, s);
    const p = await ac();
    await within(p).findByText(/PFMEA Rev 1 ile bağlı/);
    fireEvent.click(within(p).getByRole('button', { name: 'Aşama ve tepki planını düzenle' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Proses satırı ekle' }));
    const satir = within(p).getByRole('group', { name: 'Proses satırı 1' });
    fireEvent.change(within(satir).getByLabelText('PFMEA zinciri'), { target: { value: '4' } });
    expect((within(satir).getByLabelText('Karakteristik') as HTMLInputElement).value).toBe('ORN- takım aşınması');
    fireEvent.change(within(satir).getByLabelText('Numune'), { target: { value: '5' } });
    fireEvent.change(within(satir).getByLabelText('Tepki planı'), { target: { value: 'ORN- takımı değiştir' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(sunucu.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/kontrol-tablosu')?.govde).toEqual({
        surum: 5, planSurum: 3, asama: 'prototip', tepkiler: [{ no: 1, tepki: TEPKI }],
        prosesKarakteristikleri: [{ opNo: 10, karakteristik: 'ORN- takım aşınması', spesifikasyon: null, olcum: null, numune: '5', siklik: null, tepki: 'ORN- takımı değiştir', zincirNo: 4 }],
      });
    });
  });

  it('3998-4: yayınlanmamış plan Yayınla ve onayla tablo ve plan sürümüyle yayınlanır; yayındaki güncel planda düğme yok; değişiklik rozetle görünür', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ kontrolPlaniYayini: null })));
    const p = await ac();
    expect(within(p).getByText('Kontrol planı yayınlanmadı.')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Yayınla' }));
    // Yayın geri alınmaz: önce onay sorulur, onaysız istek gitmez.
    const onay = await screen.findByRole('dialog', { name: 'Kontrol planı yayınlansın mı?' });
    expect(s.yazmalar.some((y) => y.yol.endsWith('/kontrol-plani/yayinla'))).toBe(false);
    fireEvent.click(within(onay).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Kontrol planı yayınlansın mı?' })).toBeNull(); });
    expect(s.yazmalar.some((y) => y.yol.endsWith('/kontrol-plani/yayinla'))).toBe(false);
    fireEvent.click(within(p).getByRole('button', { name: 'Yayınla' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kontrol planı yayınlansın mı?' })).getByRole('button', { name: 'Yayınla' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/kontrol-plani/yayinla')?.govde).toEqual({ kontrolTablosuSurum: 5, planSurum: 3 });
    });
  });

  it('3998-4: güncel yayında Yayınla yok; yayından sonra değişen planda rozet ve Yayınla; okuyucu yayınlayamaz', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ kontrolPlaniYayini: { revizyon: 2, yayin: '2026-11-30T09:00:00.000Z', guncel: true } })));
    let p = await ac();
    expect(within(p).getByText(/^Yayında: Rev 2/)).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Yayınla' })).toBeNull();
    expect(within(p).queryByText('Yayınlanmamış değişiklik')).toBeNull();
    cleanup();
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ kontrolPlaniYayini: { revizyon: 2, yayin: '2026-11-30T09:00:00.000Z', guncel: false } })));
    p = await ac();
    expect(within(p).getByText('Yayınlanmamış değişiklik')).toBeTruthy();
    expect(within(p).getByRole('button', { name: 'Yayınla' })).toBeTruthy();
    cleanup();
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim({ kontrolPlaniYayini: null })));
    p = await ac();
    expect(within(p).queryByRole('button', { name: 'Yayınla' })).toBeNull();
  });
});
