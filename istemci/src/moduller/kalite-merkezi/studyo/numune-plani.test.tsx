import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmNumuneKurali, KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, MUAYENECI, MUHENDIS, type SunucuSecenegi, kmIsSekmesi } from '../yeni/test-ortak.tsx';
import { ilkParcaAcik, ilkParcaKarari, olcuSecimi, olcuYaz, planEksigi, SABLONLAR, VARSAYILAN_AQL, zamanYaz } from './numune-plani.ts';

// 3689-2: ilk parçanın tek kaynağı Kalite Merkezi numune planı. Uydurma deneme verisi: iki operasyonlu rota, bir grup, Op 30'da rotada olmayan eski plan.
const ILK: KmNumuneKurali = { kimlik: 'k1', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true };
const GRUP = { id: 5, ad: 'A', balonlar: [3, 1], operasyonlar: [] };

describe('numune planı kuralları (3689-2)', () => {
  it('kapı yalnız ilk parça kuralında; zaman değişince n ve kapı kurala uyar', () => {
    expect(planEksigi([ILK])).toBeNull();
    expect(planEksigi([{ ...ILK, ne: 'son' }])).toMatch(/yalnız ilk parça/);
    expect(planEksigi([{ kimlik: 'k2', ne: 'her', n: 0, kim: ['operator'], balonlar: 'kritik' }])).toMatch(/pozitif tam sayı/);
    const her = zamanYaz(ILK, 'her');
    expect(her).toEqual({ kimlik: 'k1', ne: 'her', n: 50, kim: ['kalite'], balonlar: 'hepsi' });
    expect(zamanYaz(her, 'ilk')).toEqual({ kimlik: 'k1', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true });
  });

  // 4367: AQL lot kuralı yalnız AQL ayarını taşır; kalite ölçer, bütün balonlar. Bir opta tek AQL kuralı olur.
  it('AQL lot kuralına geçişte AQL ayarı genel varsayılanla gelir, başka zamana dönünce düşer; ikinci AQL kuralı kaydı kapatır', () => {
    const aql = zamanYaz({ kimlik: 'k2', ne: 'her', n: 20, kim: ['operator'], balonlar: [1] }, 'aql');
    expect(aql).toEqual({ kimlik: 'k2', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: VARSAYILAN_AQL });
    expect(zamanYaz(aql, 'son')).toEqual({ kimlik: 'k2', ne: 'son', kim: ['kalite'], balonlar: 'hepsi' });
    expect(planEksigi([aql])).toBeNull();
    expect(planEksigi([aql, { ...aql, kimlik: 'k3' }])).toMatch(/tek AQL lot kuralı/);
  });

  it('grup seçimi kayıt anında balon numaralarına açılır; şablonlar kullanıcı metnindeki kurallardır', () => {
    expect(olcuYaz('g5', 'hepsi', [GRUP])).toEqual([1, 3]);
    expect(olcuSecimi([1, 3], [GRUP])).toBe('g5');
    expect(olcuSecimi([1], [GRUP])).toBe('secili');
    expect(SABLONLAR.map((s) => s.kurallar().map((k) => [k.ne, k.n ?? null, k.kim.join('+'), k.kapi === true]))).toEqual([
      [['ilk', null, 'kalite', true]],
      [['ilk', null, 'kalite', true], ['her', 50, 'operator', false], ['son', null, 'kalite', false]],
    ]);
    expect(ilkParcaAcik(SABLONLAR[1]!.kurallar())).toBe(true);
    expect(ilkParcaAcik([{ ...ILK, kapi: false }])).toBe(false);
    expect([ilkParcaKarari([ILK]), ilkParcaKarari([]), ilkParcaKarari([{ ...ILK, kapi: false }])]).toEqual([true, false, null]);
  });
});

const resim: KmResim = {
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 1,
  eklendi: '2026-10-20T08:00:00.000Z', balonlar: [], gruplarSurum: 1, gruplar: [GRUP],
};
const parca = (o: Partial<KmStudyoParcaCevabi> = {}): KmStudyoParcaCevabi => ({
  resimler: [resim], alinmamis: 0,
  numunePlanlari: [{ opNo: 10, surum: 2, kurallar: [ILK] }, { opNo: 30, surum: 1, kurallar: [{ ...ILK, kimlik: 'e1' }] }],
  operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }, { operasyonId: 102, opNo: 20, ad: 'Frezeleme' }], ...o,
});
const secenek = (o: Partial<SunucuSecenegi> = {}, p = parca()): SunucuSecenegi => ({
  parcalar: [{ malzemeNo: 7, kod: 'ORN-07', ad: 'Örnek gövde', aktif: true }], emirler: [], studyo: { parcalar: { 7: p } }, ...o,
});
const planPaneli = async () => kmIsSekmesi('Numune');
const opAc = async (ad: RegExp) => { const p = await planPaneli(); fireEvent.click(await within(p).findByRole('button', { name: ad })); return p; };

describe('Numune planı düzenleyicisi (3689-2, A)', () => {
  it('rotadaki oplar akordeonda; şablonla Op 20 planı yazılır, sürüm null gider; rotada olmayan eski plan salt okunur', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek());
    const p = await opAc(/Op 20/);
    expect(within(p).getByText('Plan yok')).toBeTruthy();
    expect(within(p).getByText('Rotada yok')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('Şablon uygula'), { target: { value: 'ilk-her-son' } });
    expect(within(p).getAllByLabelText(/kural ne zaman/)).toHaveLength(3);
    expect(within(p).getAllByLabelText('Kalite kararına kadar sayım kilitli (kapı)')).toHaveLength(1);
    expect((within(p).getByRole('button', { name: /Op 10/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      const y = s.yazmalar.find((x) => x.yol === '/kalite-merkezi/studyo/parcalar/7/numune-planlari/20');
      expect(y?.govde).toMatchObject({ surum: null, kurallar: [{ ne: 'ilk', kapi: true }, { ne: 'her', n: 50, kim: ['operator'] }, { ne: 'son' }] });
    });
  });

  it('R1 geçiş: kapısız planda rota seçimi geçerli der ve onaysız kaydeder; kuralsız plan onay ister; 409 çakışma şeridi gösterir', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek({ cakisma: (y) => y.endsWith('/numune-planlari/10') }));
    const p = await opAc(/Op 10/);
    fireEvent.click(within(p).getByLabelText('Kalite kararına kadar sayım kilitli (kapı)'));
    expect(within(p).getByText(/rotadaki ilk parça seçimi geçerli kalır/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: '1. kuralı sil' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    const onay = await screen.findByRole('dialog');
    expect(within(onay).getByText(/ilk parça onayı istenmez/)).toBeTruthy();
    expect(s.yazmalar.some((y) => y.yol.endsWith('/numune-planlari/10'))).toBe(false);
    fireEvent.click(within(onay).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.change(within(p).getByLabelText('Şablon uygula'), { target: { value: 'ilk' } });
    fireEvent.click(within(p).getByLabelText('Kalite kararına kadar sayım kilitli (kapı)'));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(within(p).getByText(/başka biri tarafından değiştirildi/)).toBeTruthy(); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.yazmalar.find((y) => y.yol.endsWith('/numune-planlari/10'))?.govde).toMatchObject({ surum: 2, kurallar: [{ ne: 'ilk', kapi: false }] });
  });

  it('5376: plan düzenlenirken başkası değiştirir, ekran arkada yenilenir; kayıt düzenlemeye başlanan sürümle gider ve başkasının planı ezilmez', async () => {
    const plan = parca();
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek({ cakisma: (y) => y.endsWith('/numune-planlari/10') }, plan));
    const p = await opAc(/Op 10/);
    fireEvent.click(within(p).getByLabelText('Kalite kararına kadar sayım kilitli (kapı)'));
    plan.numunePlanlari = [{ opNo: 10, surum: 3, kurallar: [ILK, { ...ILK, kimlik: 'k2', ne: 'son', kapi: false }] }];
    await act(async () => { await s.istemci.invalidateQueries(); });
    fireEvent.click(within(p).getByRole('button', { name: /^Geçmiş/ }));
    expect(within(p).getByRole('button', { name: 'Geçmişi gizle' })).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(within(p).getByText(/başka biri tarafından değiştirildi/)).toBeTruthy(); });
    expect(s.yazmalar.filter((y) => y.yol.endsWith('/numune-planlari/10')).map((y) => (y.govde as { surum: number }).surum)).toEqual([2]);
    fireEvent.click(within(p).getByRole('button', { name: 'Güncelini yükle' }));
    fireEvent.click(within(p).getByRole('button', { name: /Op 10/ }));
    expect(within(p).getAllByLabelText(/kural ne zaman/)).toHaveLength(2);
  });

  it('4999: plan operasyonla bulunur ve operasyonla yazılır; numarasını başka operasyona bırakan plan ayrı ve salt okunur görünür', async () => {
    // Rota yeniden dizilmiş: Op 20'nin planı sürüm 2; eski Op 10 planı rotadan çıkmış operasyonun (103), bugünkü Op 10'un planı yok.
    const p0 = parca({ numunePlanlari: [{ opNo: 20, operasyonId: 102, surum: 2, kurallar: [ILK] }], bagsizNumunePlanlari: [{ opNo: 10, operasyonId: 103, surum: 4, kurallar: [{ ...ILK, kimlik: 'e1' }] }] });
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek({}, p0));
    const p = await opAc(/Op 10/);
    expect(within(p).getByText(/Plan yok: rotadaki eski ilk parça seçimi geçerli/)).toBeTruthy();
    expect(within(p).getByText('Rotada yok')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('Şablon uygula'), { target: { value: 'ilk' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.find((x) => x.yol.endsWith('/numune-planlari/10'))?.govde).toMatchObject({ surum: null, operasyonId: 101 }); });
  });

  it('eski planda ilk parça dışındaki kapı kaydı kapatır; kaldırılınca açılır', async () => {
    const p0 = parca({ numunePlanlari: [{ opNo: 10, surum: 2, kurallar: [{ kimlik: 'k9', ne: 'son', kim: ['kalite'], balonlar: 'hepsi', kapi: true }] }] });
    kmAc('resimler?parca=7', MUHENDIS, {}, secenek({}, p0));
    const p = await opAc(/Op 10/);
    expect(within(p).getByRole('alert').textContent).toMatch(/Kapı yalnız ilk parça kuralında/);
    fireEvent.change(within(p).getByLabelText('1. kural ne zaman'), { target: { value: 'vardiya' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kural ekle' }));
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
  });

  // 4367: örnek lotta normal ve sıkılaştırılmış numune uygulamanın ISO 2859-1 tablosundan; sabit sayılar (500 adet, seviye II).
  it('AQL lot kuralı: seviye ve sınıf AQL seçilir, örnek lotta normal ve sıkı numune görünür; kayıtta AQL ayarı gider', async () => {
    const s = kmAc('resimler?parca=7', MUHENDIS, {}, secenek());
    const p = await opAc(/Op 10/);
    fireEvent.change(within(p).getByLabelText('1. kural ne zaman'), { target: { value: 'aql' } });
    expect(within(p).getByText('Normal 50 numune · Sıkılaştırılmış 80 numune')).toBeTruthy();
    expect(within(p).getByText(/lot numunesini ve kabul sayısını bu kuraldan alır/)).toBeTruthy();
    expect(within(p).getByText(/plan süresi numune başına hesaplanır/)).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('1. kural Majör AQL'), { target: { value: '0.65' } });
    expect(within(p).getByText('Normal 80 numune · Sıkılaştırılmış 50 numune')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('Örnek lot adedi'), { target: { value: '1' } });
    expect(within(p).getByText('Lot en az 2 parça olmalı.')).toBeTruthy();
    expect(within(within(p).getByLabelText('1. kural Kritik AQL')).getByRole('option', { name: '%100 muayene' })).toBeTruthy();
    expect(within(within(p).getByLabelText('1. kural Majör AQL')).queryByRole('option', { name: '%100 muayene' })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol.endsWith('/numune-planlari/10'))?.govde).toMatchObject({
        surum: 2, kurallar: [{ ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: { seviye: 'II', kr: '%100', mj: '0.65', mn: '2.5' } }],
      });
    });
  });

  it('salt okunur planda AQL lot kuralı seviye ve sınıf AQL\'leriyle okunur', async () => {
    const aql: KmNumuneKurali = { kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' } };
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek({}, parca({ numunePlanlari: [{ opNo: 10, surum: 1, kurallar: [aql] }] })));
    const p = await opAc(/Op 10/);
    expect(within(p).getByText('AQL lot · seviye II · kritik %100 muayene, majör 1,0, minör 2,5')).toBeTruthy();
  });

  it('kalite onayı olmayan planı salt okunur görür ve geçmişi açabilir', async () => {
    kmAc('resimler?parca=7', MUAYENECI, {}, secenek({ planGecmisi: [{ zaman: '2026-11-20T08:00:00.000Z', kisiAd: 'Deneme Mühendis', kurallar: [ILK] }] }));
    const p = await opAc(/Op 10/);
    expect(within(p).queryByRole('button', { name: 'Kural ekle' })).toBeNull();
    expect(within(p).getByText('Planı kalite onayı yetkisi olan düzenler.')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: /Geçmiş · sürüm 2/ }));
    expect(await within(p).findByText(/Deneme Mühendis/)).toBeTruthy();
  });
});
