import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmMsaCalismasi } from '#paylasilan/sozlesme/kalite-merkezi-msa.ts';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, MUAYENECI, MUHENDIS, type SunucuSecenegi, kmIsSekmesi } from '../yeni/test-ortak.tsx';

// Uydurma deneme verisi: iki balonlu resim, bir tamamlanmış (yetersiz) ve bir yarım çalışma.
const balon = (id: number, no: number) => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null,
});
const resim = (o: Partial<KmResim> = {}): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 3,
  eklendi: '2026-10-20T08:00:00.000Z', balonlar: [balon(1, 1), balon(2, 2)], gruplar: [], ...o,
});
const tam: KmMsaCalismasi = {
  id: 5, resimId: 1, balonNo: 1, olcu: 'Ø10', alet: 'ORN- mikrometre', parcaSayisi: 2, tekrarSayisi: 2, operatorler: ['A', 'B'],
  olcumler: [[[10, 10.2], [11, 11]], [[10.1, 10.1], [11.6, 11.6]]], surum: 2, guncellendi: '2026-11-29T10:00:00.000Z', durum: 'yetersiz',
  sonuc: { ev: 0.04431, av: 0.21097, grr: 0.21557, pv: 0.84852, tv: 0.87548, yuzdeEv: 5.06, yuzdeAv: 24.1, yuzdeGrr: 24.62, yuzdePv: 96.92, tolerans: 0.2, yuzdeGrrTolerans: 646.7, ndc: 5 },
};
const yarim: KmMsaCalismasi = { ...tam, id: 6, balonNo: 2, olcu: 'Ø20', alet: null, durum: null, sonuc: null, olcumler: [[[10, null], [11, 11]], [[10.1, 10.1], [11.6, 11.6]]] };
const parca = (r: KmResim): KmStudyoParcaCevabi => ({ resimler: [r], alinmamis: 0, operasyonlar: [], numunePlanlari: [] });
const secenek = (r: KmResim, calismalar = [tam, yarim]): SunucuSecenegi => ({
  parcalar: [{ malzemeNo: 7, kod: 'DNM-07', ad: 'Deneme gövde', aktif: true }], emirler: [],
  studyo: { parcalar: { 7: parca(r) }, msa: { calismalar, esikler: { yeterli: 10, sinir: 30, ndcEnAz: 5 } } },
});
const ac = async () => {
  return kmIsSekmesi('MSA / GRR');
};

describe('MSA / GRR penceresi (3848-4)', () => {
  it('liste durum, %GRR ve ndc gösterir; açılan çalışmada sonuç; onayı olmayan düzenleyemez', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim()));
    const p = await ac();
    expect(await within(p).findByText(/Eşik: %10 altı yeterli, %30 üstü yetersiz, ndc en az 5/)).toBeTruthy();
    expect(within(p).getAllByText('Yetersiz').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Eksik ölçüm').length).toBeGreaterThan(0);
    expect(within(p).getAllByText('%646,7 (tolerans)').length).toBeGreaterThan(0);
    expect(within(p).queryByRole('button', { name: 'Yeni çalışma' })).toBeNull();
    fireEvent.click(within(p).getAllByRole('button', { name: 'Aç' })[1]!);
    expect(await within(p).findByText(/Sonuç bütün hücreler dolunca hesaplanır \(7\/8 dolu\)/)).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Ölçümleri düzenle' })).toBeNull();
  });

  it('5047: listede çalışmayı açan ve son düzenleyen görünür', async () => {
    const iz = { acan: { ad: 'Örnek Açan', zaman: '2026-11-28T10:00:00.000Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-11-29T10:00:00.000Z' } };
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek(resim(), [{ ...tam, iz }]));
    const p = await ac();
    expect((await within(p).findAllByText('Örnek Açan')).length).toBeGreaterThan(0);
    expect(within(p).getAllByText('Örnek Düzenleyen').length).toBeGreaterThan(0);
  });

  it('kalite onaylı kullanıcı yeni çalışma açar; tablo seçilen boyutta, virgüllü değerle gider', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click(await within(p).findByRole('button', { name: 'Yeni çalışma' }));
    fireEvent.change(within(p).getByLabelText('Karakteristik (balon)'), { target: { value: '2' } });
    fireEvent.change(within(p).getByLabelText('Parça sayısı'), { target: { value: '2' } });
    fireEvent.change(within(p).getByLabelText('Operatör sayısı'), { target: { value: '2' } });
    fireEvent.change(within(p).getByLabelText('Ölçü aleti'), { target: { value: ' ORN- komparatör ' } });
    fireEvent.change(within(p).getByLabelText('A parça 1 tekrar 1'), { target: { value: '10,05' } });
    fireEvent.click(within(p).getByRole('tab', { name: 'B' }));
    fireEvent.change(within(p).getByLabelText('B parça 2 tekrar 2'), { target: { value: '11' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/msa/calismalar')?.govde).toEqual({
        resimId: 1, balonNo: 2, alet: 'ORN- komparatör', parcaSayisi: 2, tekrarSayisi: 2, operatorler: ['A', 'B'], surum: null,
        olcumler: [[[10.05, null], [null, null]], [[null, null], [null, 11]]],
      });
    });
  });

  it('var olan çalışma sürümüyle kaydedilir, resmi ve balonu değişmez, onayla kaldırılır', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim()));
    const p = await ac();
    fireEvent.click((await within(p).findAllByRole('button', { name: 'Aç' }))[0]!);
    fireEvent.click(await within(p).findByRole('button', { name: 'Ölçümleri düzenle' }));
    expect((within(p).getByLabelText('Karakteristik (balon)') as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/msa/calismalar/5/kaydet')?.govde).toMatchObject({ surum: 2, balonNo: 1 }); });
    fireEvent.click(await within(p).findByRole('button', { name: 'Kaldır' }));
    const onay = await screen.findByRole('dialog', { name: 'MSA çalışması kaldırılsın mı?' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => { expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/msa/calismalar/5/kaldir')?.govde).toEqual({ surum: 2 }); });
  });

  it('eski revizyonda yeni çalışma yok', async () => {
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek(resim({ eski: true }), []));
    const p = await ac();
    expect(await within(p).findByText('Bu resimde MSA çalışması yok.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Yeni çalışma' })).toBeNull();
  });
});
