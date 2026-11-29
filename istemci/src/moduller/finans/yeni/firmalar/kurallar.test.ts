import { describe, expect, it } from 'vitest';
import { ornekHamVeri } from '../ornek-ham-veri.ts';
import { finansiKur } from '../veri.ts';
import { firmaGovdesi, firmaIlkDegerleri } from './FirmaFormu.tsx';
import { ornekFirma } from './test-veri.ts';
import type { FinansMotoru, Islem } from '../motor.ts';
import { acikBakiye, cariOzet, ekstre, ekstreCsvSatirlari, faturaAnahtari, firmaTaraflari, mahsupKimligi, mahsupTarihleri, notIcinGecmisVar, pasifOnKontrol } from './kurallar.ts';

const BUGUN = '2026-10-15';
const kur = () => finansiKur(ornekHamVeri(), BUGUN);

describe('Firmalar: rakamlar', () => {
  it('açık alacak ve borç açık belgelerin kalanı, kuruyla TL', () => {
    const { V } = kur();
    // Firma 1: belge 1 (600) ve 8 (1100) açık gelir; iade belgesi 4 (120) gider.
    expect(acikBakiye(V, 1, 'gelir')).toBe(1700);
    expect(acikBakiye(V, 1, 'gider')).toBe(120);
    // Firma 3: EUR belge, kalan 120 x kur 35.5.
    expect(acikBakiye(V, 3, 'gelir')).toBeCloseTo(4260);
  });

  it('cari tarafı: tedarikçi gider, müşteri gelir; müşteri ve tedarikçi firmada iki hesap (3900)', () => {
    expect(firmaTaraflari('tedarikci')).toEqual(['gider']);
    expect(firmaTaraflari('musteri')).toEqual(['gelir']);
    expect(firmaTaraflari('ikisi')).toEqual(['gelir', 'gider']);
  });
});

describe('Firmalar: pasife alma ön denetimi (FNS-60)', () => {
  it('açık fatura, dağıtılmamış ödeme ve sonuçlanmamış çek sayılır', () => {
    const { V } = kur();
    const m = pasifOnKontrol(V, 2)!;
    expect(m).toMatch(/^Firma pasife alınamaz: 1 açık fatura/);
    expect(m).toMatch(/1 faturaya dağıtılmamış ödeme/);
    expect(m).toMatch(/1 sonuçlanmamış çek\/senet/);
  });

  it('kalan kaydı olmayan firmada engel yok', () => {
    const ham = ornekHamVeri();
    ham.firmalar.push({ ...ham.firmalar[0]!, id: 4, ad: 'Bos Firma', kod: 'B1' });
    expect(pasifOnKontrol(finansiKur(ham, BUGUN).V, 4)).toBeNull();
  });
});

describe('Firmalar: cari hesap', () => {
  it('ekstre tarih sırasında, bakiye borç eksi alacak', () => {
    const { motor } = kur();
    const rows = ekstre(motor, 'Deneme Tedarik', 'gider');
    expect(rows.length).toBeGreaterThan(0);
    for (let i = 1; i < rows.length; i += 1) expect(rows[i - 1]!.date <= rows[i]!.date).toBe(true);
    const son = rows.at(-1)!;
    expect(son.bal).toBeCloseTo(rows.reduce((t, r) => t + r.d - r.c, 0));
    expect(rows.some((r) => /^Çek verildi/.test(r.desc))).toBe(true);
    const csv = ekstreCsvSatirlari(rows);
    expect(csv[0]![0]).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
  });

  // 3900: kısmen tahsil edilen 12.000'lik fatura motorda iki parçadır (tahsil edilen 6.000 ve açık 6.000); ekstrede tek satır.
  it('kısmen kapanan fatura ekstrede tek satır; bakiye 12.000, tahsilattan sonra 6.000 (3900)', () => {
    const islem = (id: string, status: Islem['status'], paidDate: string | null): Islem => ({
      id, type: 'gelir', cat: 'Satış', party: 'ORN Firma', date: '2026-11-29', due: '2026-12-29', amount: 5000, kdv: 20, status, paidDate, desc: 'ORN-F-0001',
    });
    const alis: Islem = { id: 'b2', type: 'gider', cat: 'Kargo', party: 'ORN Firma', date: '2026-11-29', due: '2026-11-29', amount: 2000, kdv: 20, status: 'odendi', paidDate: '2026-11-29', desc: 'ORN-A-0001' };
    const motor = { durum: { tx: [islem('b1-d7', 'odendi', '2026-11-29'), islem('b1', 'acik', null), alis], cheques: [] } } as unknown as FinansMotoru;
    const satis = ekstre(motor, 'ORN Firma', 'gelir');
    expect(satis.map((r) => [r.desc, r.d, r.c, r.bal])).toEqual([['ORN-F-0001 · Satış', 12000, 0, 12000], ['Tahsilat', 0, 6000, 6000]]);
    expect(ekstre(motor, 'ORN Firma', 'gider').map((r) => [r.desc, r.d, r.c, r.bal])).toEqual([['ORN-A-0001 · Kargo', 2400, 0, 2400], ['Ödeme', 0, 2400, 0]]);
    expect([faturaAnahtari('b12-d3'), faturaAnahtari('b12-m4'), faturaAnahtari('b12'), faturaAnahtari('o5'), faturaAnahtari('x-d1')]).toEqual(['b12', 'b12', 'b12', 'o5', 'x-d1']);
  });

  // 3909: mahsupla kapanan kısım motorda 'cek' durumunda tarihsiz parçadır; ekstrede mahsup gününde alacak, bakiye düşer (CSV dahil).
  it('mahsupla kapanan kısım mahsup gününde alacak; satış ve alış tarafında ayrı (3909)', () => {
    const p = (id: string, type: Islem['type'], amount: number, status: Islem['status'], desc: string): Islem => ({
      id, type, cat: type === 'gelir' ? 'Satış' : 'Kargo', party: 'ORN Firma', date: '2026-11-01', due: '2026-12-01', amount, kdv: 20, status, paidDate: null, desc,
    });
    const motor = { durum: { tx: [p('b1-m9', 'gelir', 2000, 'cek', 'ORN-F-0001'), p('b1', 'gelir', 8000, 'acik', 'ORN-F-0001'), p('b2-m9', 'gider', 2000, 'cek', 'ORN-A-0001')], cheques: [] } } as unknown as FinansMotoru;
    const tarihler = mahsupTarihleri({ mahsuplar: [{ id: 9, tarih: '2026-11-20', iptal: false }, { id: 10, tarih: '2026-11-21', iptal: true }] } as never);
    expect([...tarihler]).toEqual([[9, '2026-11-20']]);
    const satis = ekstre(motor, 'ORN Firma', 'gelir', tarihler);
    expect(satis.map((r) => [r.date, r.desc, r.d, r.c, r.bal])).toEqual([
      ['2026-11-01', 'ORN-F-0001 · Satış', 12000, 0, 12000], ['2026-11-20', 'Mahsup (alış faturasıyla)', 0, 2400, 9600],
    ]);
    expect(ekstre(motor, 'ORN Firma', 'gider', tarihler).map((r) => [r.date, r.desc, r.c, r.bal])).toEqual([
      ['2026-11-01', 'ORN-A-0001 · Kargo', 0, 2400], ['2026-11-20', 'Mahsup (satış faturasıyla)', 2400, 0],
    ]);
    expect(ekstreCsvSatirlari(satis).at(-1)).toEqual(['20.11.2026', 'Mahsup (alış faturasıyla)', null, 2400, 9600]);
    expect(ekstre(motor, 'ORN Firma', 'gider').at(-1)!.date).toBe('2026-11-01');
    expect([mahsupKimligi('b2-m9'), mahsupKimligi('b2-d9'), mahsupKimligi('b2')]).toEqual([9, null, null]);
  });

  // 3899: vadesi gelmemiş faturayı erken ödeyen yeni firmada not yazılmaz; vadesi geçmiş ödeme, gecikme ya da karşılıksız çekte yazılır.
  it('risk notu için geçmiş: vadesi gelmiş ödeme, açık gecikme ya da karşılıksız çek (3899)', () => {
    const bugun = '2026-11-29';
    expect(notIcinGecmisVar({ paid: [{ delay: -30, when: '2026-11-29' }], bounced: 0, maxOverdue: 0 }, bugun)).toBe(false);
    expect(notIcinGecmisVar({ paid: [], bounced: 0, maxOverdue: 0 }, bugun)).toBe(false);
    expect(notIcinGecmisVar({ paid: [{ delay: -5, when: '2026-10-01' }], bounced: 0, maxOverdue: 0 }, bugun)).toBe(true);
    expect(notIcinGecmisVar({ paid: [{ delay: 0, when: '2026-11-29' }], bounced: 0, maxOverdue: 0 }, bugun)).toBe(true);
    expect(notIcinGecmisVar({ paid: [], bounced: 0, maxOverdue: 3 }, bugun)).toBe(true);
    expect(notIcinGecmisVar({ paid: [], bounced: 1, maxOverdue: 0 }, bugun)).toBe(true);
  });

  it('özet: açık faturalar en eski vadeden, gecikmiş kısmı ayrı', () => {
    const { motor } = kur();
    const o = cariOzet(motor, 'Deneme Musteri · M1', 'gelir');
    expect(o.acik.length).toBeGreaterThan(0);
    for (let i = 1; i < o.acik.length; i += 1) expect(o.acik[i - 1]!.due <= o.acik[i]!.due).toBe(true);
    expect(o.gecikmis).toBeLessThanOrEqual(o.acikToplam);
    expect(o.elimizdekiCekler).toBeGreaterThan(0);
  });
});

describe('Firma formu', () => {
  it('yeni firma TR ve TRY ile başlar; vade günü sayı ya da null gider', () => {
    const d = firmaIlkDegerleri(null);
    expect(d).toMatchObject({ tur: 'musteri', fason: false, ulkeKodu: 'TR', paraBirimi: 'TRY', ad: '', vadeGunu: '' });
    expect(firmaGovdesi({ ...d, ad: 'Yeni', vadeGunu: '' }, null)).toMatchObject({ ad: 'Yeni', vadeGunu: null, tur: 'musteri' });
    expect(firmaGovdesi({ ...d, ad: 'Yeni', vadeGunu: '45' }, null)).toMatchObject({ vadeGunu: 45 });
  });

  it("Logo'ya gönderilmiş kartta kod ve Logo cari kodu kartın kendi değeriyle gider", () => {
    const f = ornekFirma({ logoKayitNo: 77, logoCariKodu: 'L-1' });
    const d = { ...firmaIlkDegerleri(f), kod: 'DEGISTI', logoCariKodu: 'DEGISTI', ad: 'Yeni ad' };
    expect(firmaGovdesi(d, f)).toMatchObject({ kod: 'M1', logoCariKodu: 'L-1', ad: 'Yeni ad' });
  });
});
