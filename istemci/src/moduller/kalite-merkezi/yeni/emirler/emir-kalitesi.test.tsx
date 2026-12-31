import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmEmirKalitesi, KmEmirPlani, KmEmirPlaniGovdesi, KmParcaOlcumu } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KontrolLotlariCevabi, KontrolLotu, KontrolLotuBolmeGovdesi, KontrolLotuKararGovdesi, KontrolLotuKarari } from '#paylasilan/sozlesme/kontrol-lotu.ts';
import type { KmBalon, KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, MUAYENECI, MUHENDIS, OKUYAN, type TestKullanicisi } from '../test-ortak.tsx';
import { ornekAdim, ornekEmir, ornekListe, ornekParti, ornekSatir } from './emir-ornek.ts';
import { taslaklariBirak } from './OlcumGirisi.tsx';

afterEach(() => { cleanup(); taslaklariBirak(); vi.unstubAllGlobals(); localStorage.clear(); });

const balon = (id: number, no: number, ek: Partial<KmBalon> = {}): KmBalon => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: 'Mikrometre', siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false, tur: null,
  sayfa: 1, x: 10, y: 10, yaziKutusu: null, surum: 1, ...ek,
});
const RESIM: KmResim = {
  id: 1, malzemeNo: 12, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN resim', revizyon: 'B', aktif: true, surum: 1, eklendi: '2026-10-20T08:00:00.000Z',
  balonlar: [balon(101, 1), balon(102, 2, { alt: null, ust: null, nominal: 'M6' })],
};
const KURAL = { kimlik: 'k1', ne: 'ilk' as const, kim: ['operator' as const], balonlar: 'hepsi' as const };
const PARCA: KmStudyoParcaCevabi = { resimler: [RESIM], alinmamis: 0, numunePlanlari: [{ opNo: 10, surum: 2, kurallar: [KURAL] }], operasyonlar: [{ operasyonId: 501, opNo: 10, ad: 'Tornalama' }] };
const EMIR = ornekEmir({ malzemeNo: 12, olcu: 2, resimler: [{ id: 1, ad: 'ORN resim', revizyon: 'B' }], malzemeLotlari: ['ORN-ML-1'], is: { kod: 'olculecek', opNo: 10, adet: 2 } });
const olcum = (id: number, balonId: number, ek: Partial<KmParcaOlcumu> = {}): KmParcaOlcumu =>
  ({ id, balonId, deger: '10', nitel: null, uygun: true, kaynak: 'kalite', kisi: 'Deneme Ölçen', zaman: '2026-12-04T06:40:00.000Z', ...ek });

const LOT_KARARI: KontrolLotuKarari = { no: 'LOT-26-0007', karar: 'Kabul', kisi: 'Deneme Mühendis', bulunan: { Kritik: 0, Majör: 0, Minör: null }, not: null, redde: null, serbest: null, uyari: null };
const kontrolLotu = (ek: Partial<KontrolLotu> = {}): KontrolLotu => ({ parti: null, lot: null, adet: 10, kalan: 10, ayrilan: 0, gelmeyen: 0, engel: null, sunum: null, kararlar: [], ...ek });
const KARARCI: TestKullanicisi = { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'arkon.kalite'] } };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function kur(emir: KmEmirKalitesi, k: TestKullanicisi = MUAYENECI, ek: { olcumler?: Record<string, KmParcaOlcumu[]>; yaz?: () => Response | null; plan?: KmEmirPlani[]; planYaz?: () => Response | null; lotlar?: KontrolLotu[]; karar?: () => Response; bolme?: KontrolLotlariCevabi['bolme']; bol?: () => Response } = {}) {
  const giden: unknown[] = [], okunan: string[] = [], planlar: KmEmirPlaniGovdesi[] = [], kararlar: KontrolLotuKararGovdesi[] = [], baslatilan: unknown[] = [], bolmeler: [string, KontrolLotuBolmeGovdesi | null][] = [];
  let sayfa = emir;
  kmAc('is-emirleri', k, {}, {
    parcalar: [{ malzemeNo: 12, kod: 'P-1', ad: 'Deneme Mil', aktif: true }], studyo: { parcalar: { 12: PARCA } },
    uc: (yontem, yol, govde) => {
      if (yontem === 'POST' && yol === '/kalite-merkezi/studyo/olcumler/yaz') { giden.push(govde); return ek.yaz?.() ?? json(200, { olcumler: [] }); }
      if (yol.startsWith('/arkon/kontrol-lotlari/1/')) {
        if (yontem === 'GET') return json(200, { lotlar: ek.lotlar ?? [], bolme: ek.bolme ?? null });
        const bolme = /\/(bol|birlestir)$/.exec(yol);
        if (bolme) { bolmeler.push([bolme[1]!, (govde as KontrolLotuBolmeGovdesi | undefined) ?? null]); return ek.bol?.() ?? json(200, { lotSayisi: 3 }); }
        kararlar.push(govde as KontrolLotuKararGovdesi);
        return ek.karar?.() ?? json(200, { karar: LOT_KARARI, sayilan: 10 });
      }
      if (yol === '/kalite-merkezi/lotlar/yeniden-baslat') { baslatilan.push(govde); return json(200, { siddet: 'Sıkılaştırılmış' }); }
      // Yazınca sıradaki plan okunur: başkasının kaydettiği plan böyle gelir.
      if (yol.endsWith('/numune-plani') && ek.plan) {
        if (yontem === 'GET') return json(200, ek.plan[Math.min(planlar.length, ek.plan.length - 1)]);
        planlar.push(govde as KmEmirPlaniGovdesi);
        return ek.planYaz?.() ?? json(200, ek.plan[0]);
      }
      if (yontem !== 'GET' || !yol.startsWith('/kalite-merkezi/uretim-emirleri')) return null;
      okunan.push(yol);
      const parca = /olcumler\?(.*)$/.exec(yol);
      if (parca) return json(200, { olcumler: ek.olcumler?.[parca[1]!] ?? [] });
      return json(200, yol === '/kalite-merkezi/uretim-emirleri/1' ? sayfa : ornekListe([ornekSatir({ is: emir.is, olcu: 2, planli: 1, olculen: 2 })]));
    },
  });
  return { giden, okunan, planlar, kararlar, baslatilan, bolmeler, degis: (e: KmEmirKalitesi) => { sayfa = e; } };
}
async function pencereAc(op = 10): Promise<HTMLElement> {
  fireEvent.click(await screen.findByText('UE-1'));
  fireEvent.click(await screen.findByRole('button', { name: `OP ${String(op)} aç` }));
  return screen.findByRole('dialog', { name: new RegExp(`^OP ${String(op)} `) });
}
const ALAN1 = 'Ölçü 1, Ø10: ölçülen', ALAN2 = 'Ölçü 2, M6: sonuç';
const olcumAc = async (): Promise<HTMLElement> => { const p = await pencereAc(); await within(p).findByLabelText(ALAN1); return p; };
const yaz = (p: HTMLElement, alan: string, deger: string) => { fireEvent.change(within(p).getByLabelText(alan), { target: { value: deger } }); };

describe('5682 üretim emirleri listesi', () => {
  it('eksik planı ve sıradaki işi gösterir; süzgeç ve arama sunucuya gider, emre girip dönünce süzgeç durur', async () => {
    const { okunan } = kur(EMIR);
    const tablo = await screen.findByRole('table', { name: 'Üretim emirleri' });
    await within(tablo).findByText('OP 10: 2 ölçülecek');
    expect(within(tablo).getByText('1 / 2 adım')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Bütün açık emirler/ }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Emir ara' }), { target: { value: 'UE' } });
    await waitFor(() => { expect(okunan.at(-1)).toMatch(/goster=acik.*ara=UE|ara=UE.*goster=acik/); });
    fireEvent.click(await screen.findByText('UE-1'));
    fireEvent.click(await screen.findByRole('button', { name: 'Üretim emirleri' }));
    await screen.findByRole('table', { name: 'Üretim emirleri' });
    expect(okunan.at(-1)).toMatch(/goster=acik/);
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Emir ara' }).value).toBe('UE');
  });
});

describe('5682 operasyon tablosu', () => {
  it('her operasyonun planı tek tablodadır; fason adım açılmaz, plansız ve ölçüsüz adım söylenir', async () => {
    kur({ ...EMIR, adimlar: [
      ornekAdim(), ornekAdim({ isEmriId: 12, opNo: 20, ad: 'Frezeleme', balonlar: [], plan: null, hal: 'olcu-yok', halAdedi: null, partiler: [] }),
      ornekAdim({ isEmriId: 13, opNo: 30, ad: 'Kaplama', tur: 'fason', hal: 'gkk', halAdedi: null, plan: null, balonlar: [], partiler: [] }),
    ] });
    fireEvent.click(await screen.findByText('UE-1'));
    const tablo = await screen.findByRole('table', { name: 'Operasyonların kalite planı' });
    expect(within(tablo).getByText('İlk parça, her 5 parçada bir')).toBeTruthy();
    expect(within(tablo).getByText('Ölçü yok')).toBeTruthy();
    expect(within(tablo).getAllByRole('button', { name: /^OP \d+ aç$/ }).map((d) => d.getAttribute('aria-label'))).toEqual(['OP 10 aç', 'OP 20 aç']);
    expect(screen.getByText('ORN-ML-1')).toBeTruthy();
  });
});

describe('5682 ölçüm penceresi', () => {
  it('ölçüm parça sırasıyla yazılır; bitince sonraki sayılmış parçaya geçilir', async () => {
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim()] });
    const p = await olcumAc();
    expect((await within(p).findByRole('button', { name: /^1\. parça/ })).getAttribute('aria-pressed')).toBe('true');
    yaz(p, ALAN1, '10,05'); yaz(p, ALAN2, 'gecer');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    await waitFor(() => { expect(giden).toEqual([{ uretimEmriId: 1, isEmriId: 11, parcaSirasi: 1, olcumler: [{ balonId: 101, deger: '10.05' }, { balonId: 102, nitel: 'gecer' }] }]); });
    await waitFor(() => { expect(within(p).getByRole('button', { name: /^5\. parça/ }).getAttribute('aria-pressed')).toBe('true'); });
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).value).toBe('');
    expect(within(p).getByRole('button', { name: /^10\. parça, ölçülecek, henüz sayılmadı/ })).toBeTruthy();
  });

  it('Enter boş alana, son alanda kayda gider; okunamayan değer gönderilmez', async () => {
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim()] });
    const p = await olcumAc();
    yaz(p, ALAN1, 'on');
    fireEvent.keyDown(within(p).getByLabelText(ALAN1), { key: 'Enter' });
    expect(document.activeElement).toBe(within(p).getByLabelText(ALAN2));
    yaz(p, ALAN2, 'gecmez');
    fireEvent.keyDown(within(p).getByLabelText(ALAN2), { key: 'Enter' });
    expect(await within(p).findByText(/Okunamayan değer var/)).toBeTruthy();
    expect(giden).toEqual([]);
    yaz(p, ALAN1, '10');
    fireEvent.keyDown(within(p).getByLabelText(ALAN2), { key: 'Enter' });
    await waitFor(() => { expect(giden).toHaveLength(1); });
  });

  it('kaydedilmeyen değer parça değişince, pencere kapanınca ve kayıt reddedilince durur', async () => {
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim()] }, MUAYENECI, { yaz: () => json(409, { kod: 'CAKISMA', mesaj: 'Bu lotun kararı verildi.' }) });
    const p = await olcumAc();
    yaz(p, ALAN1, '10,02');
    fireEvent.click(within(p).getByRole('button', { name: /^5\. parça/ }));
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).value).toBe('');
    fireEvent.click(within(p).getByRole('button', { name: /^1\. parça.*kaydedilmemiş değer var/ }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    expect(await within(p).findByText(/Bu lotun kararı verildi\. Yazdıklarınız duruyor/)).toBeTruthy();
    expect(giden).toHaveLength(1);
    fireEvent.click(within(p).getAllByRole('button', { name: 'Kapat' })[0]!);
    expect(await screen.findByText('Kaydedilmemiş ölçü var')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'OP 10 aç' }));
    const yine = await screen.findByRole('dialog', { name: /^OP 10 / });
    expect((await within(yine).findByLabelText<HTMLInputElement>(ALAN1)).value).toBe('10,02');
  });

  it('pencere açıkken iş yeniden bölünürse yazılan değer ekranda durur; bırakılınca yeni partiler ölçülür', async () => {
    const sayfa = { ...EMIR, adimlar: [ornekAdim()] };
    const k = kur(sayfa, MUAYENECI, { yaz: () => {
      k.degis({ ...sayfa, adimlar: [ornekAdim({ partisiz: 3, partiler: [ornekParti({ no: 1, adet: 5 }), ornekParti({ no: 2, adet: 5 })] })] });
      return json(409, { kod: 'CAKISMA', mesaj: 'Bu parça işin şimdiki partilerinde yok.' });
    } });
    const p = await olcumAc();
    yaz(p, ALAN1, '10,02');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    expect(await within(p).findByText('Yazdığınız ölçünün parçası artık listede yok')).toBeTruthy();
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1)).toMatchObject({ value: '10,02', disabled: true });
    expect(within(p).getByText(/3 parçanın hangi partide sayıldığı bilinmiyor/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Yazılanı bırak' }));
    await waitFor(() => { expect(within(p).getByRole('tab', { name: /^Parti 1/ }).getAttribute('aria-selected')).toBe('true'); });
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1)).toMatchObject({ value: '', disabled: false });
    expect(within(p).queryByText('Yazdığınız ölçünün parçası artık listede yok')).toBeNull();
  });

  it('ölçülmüş parçada geçerli değer ve öncekiler görünür; yalnız değişen gönderilir', async () => {
    const parti = ornekParti({ numuneler: [{ sira: 1, kume: 0, hal: 'tamam', eksik: 0 }], yapilan: 1, olculecek: 0 });
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim({ partiler: [parti], hal: 'olculdu', halAdedi: null })] }, MUAYENECI, {
      olcumler: { 'sira=1': [olcum(3, 101, { deger: '10.03' }), olcum(1, 101, { deger: '10.3', uygun: false }), olcum(2, 102, { deger: null, nitel: 'gecer' })] },
    });
    const p = await olcumAc();
    await waitFor(() => { expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).value).toBe('10,03'); });
    expect(within(p).getByText('Önce 10,3')).toBeTruthy();
    expect(within(p).getByRole<HTMLButtonElement>('button', { name: 'Kaydet, sonraki parça' }).disabled).toBe(true);
    yaz(p, ALAN1, '10,3');
    expect(within(p).getByText('Sınır dışı')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    await waitFor(() => { expect(giden).toEqual([{ uretimEmriId: 1, isEmriId: 11, parcaSirasi: 1, olcumler: [{ balonId: 101, deger: '10.3' }] }]); });
  });

  it('bölünmüş işte her parti kendi ölçümünü ister ve ölçüm partisiyle yazılır', async () => {
    const { giden } = kur({ ...EMIR, adimlar: [ornekAdim({ partiler: [ornekParti({ no: 1, adet: 4 }), ornekParti({ no: 2, adet: 6 })] })] });
    const p = await olcumAc();
    yaz(p, ALAN1, '10');
    fireEvent.click(within(p).getByRole('tab', { name: /^Parti 2/ }));
    expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).value).toBe('');
    yaz(p, ALAN1, '9,95');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    await waitFor(() => { expect(giden).toEqual([{ uretimEmriId: 1, isEmriId: 11, parcaSirasi: 1, parti: 2, olcumler: [{ balonId: 101, deger: '9.95' }] }]); });
  });

  it('başlamamış adımda, kararı verilmiş lotta ve okuyanda alanlar kapalı, neden yazılıdır', async () => {
    const lot = { no: 'LOT-7', sonuc: 'Ret' as const, kisi: 'Deneme Kaliteci', tarih: '2026-12-04' };
    for (const [adim, k, neden] of [
      [ornekAdim({ durum: 'bekliyor' }), MUAYENECI, /Bu operasyon başlamadı/],
      [ornekAdim({ tur: 'kalite', partiler: [ornekParti({ karar: lot })] }), MUAYENECI, /Lot kararı verildi/],
      [ornekAdim(), OKUYAN, /yetkiniz yok/],
    ] as const) {
      kur({ ...EMIR, adimlar: [adim] }, k);
      const p = await olcumAc();
      expect(await within(p).findByText(neden)).toBeTruthy();
      expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).disabled).toBe(true);
      expect(within(p).queryByRole('button', { name: 'Kaydet, sonraki parça' })).toBeNull();
      cleanup();
    }
  });
});

describe('5682 kontrol lotlarına bölme', () => {
  const AQL = { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' } as const;
  // Seviye II, AQL 1,0: 500 ve 200 parçada 50, 100 parçada 13 parça ölçülür.
  const parti500 = ornekParti({ adet: 500, siniflar: [{ sinif: 'Majör', n: 50, ac: 1, bulunan: 0 }], numuneler: Array.from({ length: 50 }, (_, i) => ({ sira: i + 1, kume: 0, hal: 'bos' as const, eksik: 2 })) });
  const adim500 = ornekAdim({ tur: 'kalite', adet: 500, plan: { kaynak: 'genel', kurallar: [], aql: AQL, siddet: 'Normal', tabanGecti: false }, partiler: [parti500] });
  const BOLME = { adet: 500, bolunmus: false, eksik: 0, engel: null };
  const bolAc = async (): Promise<HTMLElement> => {
    fireEvent.click(await within(await pencereAc()).findByRole('button', { name: 'Lotlara böl' }));
    return screen.findByRole('dialog', { name: /^Lotlara böl/ });
  };
  const yaz = (k: HTMLElement, ad: string, deger: string) => { fireEvent.change(within(k).getByLabelText(ad), { target: { value: deger } }); };

  it('lotları önerir, her lotun ölçülecek parçasını ve toplam yükü bölmeden önce yazar; değişen adet toplamı tutmadan gönderilmez', async () => {
    const { bolmeler } = kur({ ...EMIR, adet: 500, adimlar: [adim500] }, KARARCI, { bolme: BOLME });
    const p = await bolAc(), bol = within(p).getByRole<HTMLButtonElement>('button', { name: 'Böl' });
    expect(bol.disabled).toBe(true);
    yaz(p, 'Her lotta kaç parça', '200');
    const satirlar = within(within(p).getByRole('table', { name: 'Kontrol lotları' })).getAllByRole('row').slice(1);
    expect(satirlar.map((s) => [within(s).getByRole<HTMLInputElement>('textbox').value, s.lastElementChild!.textContent])).toEqual([['200', '50'], ['200', '50'], ['100', '13']]);
    expect(within(p).getByRole('status').textContent).toBe('Toplam 500 parça. Bugün 50 parça ölçülür, böyle 113.');
    yaz(p, 'Lot 1 parça sayısı', '150');
    expect([within(p).getByRole('status').textContent, bol.disabled]).toEqual(['Lotların toplamı 450, operasyonun adedi 500; ikisi eşit olmalı.', true]);
    yaz(p, 'Lot 3 parça sayısı', '150');
    fireEvent.click(bol);
    await waitFor(() => { expect(bolmeler).toEqual([['bol', { adet: 500, adetler: [150, 200, 150] }]]); });
    expect(await screen.findByText('Operasyon 3 kontrol lotuna bölündü.')).toBeTruthy();
  });

  it('son lota 1 parça kalırsa önceki lota eklenir ve söylenir; sunucunun reddi pencerede yazar', async () => {
    kur({ ...EMIR, adet: 500, adimlar: [adim500] }, KARARCI, { bolme: { ...BOLME, adet: 401 }, bol: () => json(409, { kod: 'CAKISMA', mesaj: 'Operasyonda sayım var.' }) });
    const p = await bolAc();
    yaz(p, 'Her lotta kaç parça', '200');
    expect(within(p).getByText('Artan 1 parça son lota eklendi.')).toBeTruthy();
    expect(within(p).getByLabelText<HTMLInputElement>('Lot 2 parça sayısı').value).toBe('201');
    fireEvent.click(within(p).getByRole('button', { name: 'Böl' }));
    expect(await within(p).findByText('Operasyonda sayım var.')).toBeTruthy();
    expect(within(p).getByLabelText<HTMLInputElement>('Lot 1 parça sayısı').value).toBe('200');
  });

  const lotlu = (n: number, adet: number, ek: Partial<Parameters<typeof ornekParti>[0]> = {}) => ornekParti({ no: 1000 + n, lot: { sira: n, toplam: 3 }, adet, ...ek });
  const KARAR = { no: 'LOT-26-0007', sonuc: 'Kabul' as const, kisi: null, tarih: null };
  it('bölünmüş operasyon: lot sırasıyla yazar, terminaldeki numara görünmez, karar bekleyen lotla açılır; onaylanınca tek lot olur', async () => {
    const adim = ornekAdim({ tur: 'kalite', partiler: [lotlu(1, 4, { karar: KARAR }), lotlu(2, 4), lotlu(3, 2)] });
    const { bolmeler } = kur({ ...EMIR, adimlar: [adim] }, KARARCI, { bolme: { adet: 10, bolunmus: true, eksik: 0, engel: null }, lotlar: [kontrolLotu({ parti: 1002, lot: { sira: 2, toplam: 3 }, adet: 4 })] });
    fireEvent.click(await screen.findByText('UE-1'));
    expect((await screen.findAllByText('3 lot, 2 karar bekliyor')).length).toBeGreaterThan(0);
    fireEvent.click(await screen.findByRole('button', { name: 'OP 10 aç' }));
    const p = await screen.findByRole('dialog', { name: /^OP 10 / });
    expect(within(p).getByRole('tab', { selected: true }).textContent).toMatch(/^Lot 2 \/ 3: 4 parça/);
    expect(p.textContent).not.toMatch(/100[123]/);
    fireEvent.click(await within(p).findByRole('button', { name: 'Lotları değiştir' }));
    const b = await screen.findByRole('dialog', { name: /^Lotları değiştir/ });
    expect(within(b).getByRole<HTMLButtonElement>('button', { name: 'Kaydet' }).disabled).toBe(true);
    expect(within(b).getByText('Yazarsanız lotlar yeniden dağıtılır.')).toBeTruthy();
    fireEvent.click(within(b).getByRole('button', { name: 'Tek lot yap' }));
    expect(bolmeler).toEqual([]);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Tek lot yap' })).getByRole('button', { name: 'Tek lot yap' }));
    await waitFor(() => { expect(bolmeler).toEqual([['birlestir', null]]); });
  });

  it('kayıt girilmişse düğme yerine nedeni yazar; onay yetkisi olmayana ikisi de görünmez; kararlı lotların fazlası söylenir', async () => {
    kur({ ...EMIR, adimlar: [adim500] }, KARARCI, { bolme: { ...BOLME, engel: 'kayit-var', eksik: 3 } });
    const p = await pencereAc();
    expect(await within(p).findByText('Kayıt girildi, lotlar artık değişmez')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Lotlara böl' })).toBeNull();
    expect(within(p).getByText('Lotların toplamı gelen parçadan 3 fazla')).toBeTruthy();
    cleanup();
    kur({ ...EMIR, adimlar: [adim500] }, MUAYENECI, { bolme: BOLME });
    const q = await pencereAc();
    await within(q).findByRole('region', { name: 'Lot kararı' });
    expect([within(q).queryByRole('button', { name: 'Lotlara böl' }), within(q).queryByText(/lotlar artık değişmez/)]).toEqual([null, null]);
  });
});

describe('5682 lot kararı', () => {
  const SINIFLAR = [{ sinif: 'Kritik' as const, n: 10, ac: 0, bulunan: 0 }, { sinif: 'Majör' as const, n: 10, ac: 2, bulunan: 1 }];
  const kalite = (ek: Parameters<typeof ornekParti>[0] = {}) => ({ ...EMIR, adimlar: [ornekAdim({ tur: 'kalite', partiler: [ornekParti({ siniflar: SINIFLAR, olculecek: 0, ...ek })] })] });
  const bolgeAc = async (): Promise<HTMLElement> => within(await pencereAc()).findByRole('region', { name: 'Lot kararı' });
  const alan = (b: HTMLElement, ad: string) => within(b).getByLabelText<HTMLInputElement>(ad);
  const MAJOR = 'Majör sınıfında bulunan kusurlu parça';

  it('kabul: etkisi karardan önce yazar, kusurlu düşülmüş adet önerilir; onaylanmadan gönderilmez', async () => {
    const { kararlar, okunan } = kur(kalite(), KARARCI, { lotlar: [kontrolLotu()] });
    const b = await bolgeAc();
    const kabul = await within(b).findByRole<HTMLButtonElement>('button', { name: 'Lotu kabul et' });
    expect(alan(b, MAJOR).value).toBe('1');
    expect(alan(b, 'Kabul edilen parça').value).toBe('9');
    expect(within(b).getByText(/^9 parça OP 10'da sağlam sayılır, stoğa ve sevke açılır/)).toBeTruthy();
    fireEvent.change(alan(b, 'Kabul edilen parça'), { target: { value: '11' } });
    expect(kabul.disabled).toBe(true);
    fireEvent.change(alan(b, 'Kabul edilen parça'), { target: { value: '8' } });
    fireEvent.click(kabul);
    const soru = await screen.findByRole('dialog', { name: 'Lotu kabul et' });
    expect(within(soru).getByText(/Karar sonradan değişmez/)).toBeTruthy();
    expect(kararlar).toEqual([]);
    const once = okunan.length;
    fireEvent.click(within(soru).getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => { expect(kararlar).toEqual([{ parti: null, karar: 'kabul', bulunan: { Kritik: 0, Majör: 1, Minör: null }, not: null, lotAdedi: 10, onceki: null, kabulAdedi: 8 }]); });
    expect(await screen.findByText('LOT-26-0007: lot kabul edildi, 10 parça sağlam sayıldı.')).toBeTruthy();
    await waitFor(() => { expect(okunan.length).toBeGreaterThan(once); });
  });

  it('parçası gelmemiş lotta nedeni baştan yazar, ne kabul ne ret verilebilir; ölçüm açık kalır', async () => {
    kur({ ...EMIR, adimlar: [ornekAdim({ tur: 'kalite', partiler: [ornekParti({ siniflar: SINIFLAR })] })] }, KARARCI, { lotlar: [kontrolLotu({ gelmeyen: 4 })] });
    const p = await olcumAc();
    const b = within(p).getByRole('region', { name: 'Lot kararı' });
    expect(await within(b).findByText(/^Bu lotun 4 parçası daha gelmedi; hepsi istasyona gelince karar verilir\./)).toBeTruthy();
    expect(within(b).queryByText(/lot kabul edilebilir|daha ölçülmedi|Kabul edilirse/)).toBeNull();
    expect(within(b).getByRole<HTMLButtonElement>('button', { name: 'Lotu kabul et' }).disabled).toBe(true);
    fireEvent.change(alan(b, MAJOR), { target: { value: '3' } });
    fireEvent.change(within(b).getByLabelText(/^Ret gerekçesi/), { target: { value: 'çapak' } });
    expect(within(b).getByRole<HTMLButtonElement>('button', { name: 'Lotu reddet' }).disabled).toBe(true);
    await waitFor(() => { expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).disabled).toBe(false); });
  });

  it('ret: sayı sınırı aşınca düğme rete döner ve gerekçe ister; ölçümde bulunandan azı yazılamaz; ret iletisi formu silmez', async () => {
    const { kararlar } = kur(kalite({ olculecek: 2 }), KARARCI, { lotlar: [kontrolLotu()], karar: () => json(409, { kod: 'CAKISMA', mesaj: 'Lottaki parça sayısı değişti.' }) });
    const b = await bolgeAc();
    await within(b).findByRole('button', { name: 'Lotu kabul et' });
    expect(within(b).getByText('2 parça daha ölçülmedi')).toBeTruthy();
    fireEvent.change(alan(b, MAJOR), { target: { value: '0' } });
    expect(within(b).getByText('Majör sınıfında ölçümde bulunandan azı yazılamaz.')).toBeTruthy();
    fireEvent.change(alan(b, MAJOR), { target: { value: '3' } });
    const ret = within(b).getByRole<HTMLButtonElement>('button', { name: 'Lotu reddet' });
    expect(ret.disabled).toBe(true);
    expect(within(b).getByText(/^10 parça stokta kırmızı olur/)).toBeTruthy();
    expect(within(b).queryByLabelText('Kabul edilen parça')).toBeNull();
    fireEvent.change(within(b).getByLabelText(/^Ret gerekçesi/), { target: { value: 'çapak' } });
    fireEvent.click(ret);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Lotu reddet' })).getByRole('button', { name: 'Reddet' }));
    await waitFor(() => { expect(kararlar).toEqual([{ parti: null, karar: 'ret', bulunan: { Kritik: 0, Majör: 3, Minör: null }, not: 'çapak', lotAdedi: 10, onceki: null, kabulAdedi: 0 }]); });
    expect(await within(b).findByText('Lottaki parça sayısı değişti.')).toBeTruthy();
    expect(within(b).getByLabelText<HTMLTextAreaElement>(/^Ret gerekçesi/).value).toBe('çapak');
  });

  it('ölçüsü istenmeyen sınıf boş kalır ve sıfır diye yazılmaz; gözle bulunan kusur yine yazılabilir', async () => {
    const { kararlar } = kur(kalite({ siniflar: [{ sinif: 'Kritik', n: null, ac: 0, bulunan: null }, SINIFLAR[1]!] }), KARARCI, { lotlar: [kontrolLotu()] });
    const b = await bolgeAc(), KRITIK = 'Kritik sınıfında bulunan kusurlu parça';
    const kabul = await within(b).findByRole<HTMLButtonElement>('button', { name: 'Lotu kabul et' });
    expect([within(b).getByText('İstenmedi').closest('tr')!.textContent, alan(b, KRITIK).value, kabul.disabled]).toEqual([expect.stringMatching(/^Kritikİstenmedi/), '', false]);
    fireEvent.change(alan(b, KRITIK), { target: { value: '1' } });
    expect(within(b).getByRole('button', { name: 'Lotu reddet' })).toBeTruthy();
    fireEvent.change(alan(b, KRITIK), { target: { value: '' } });
    fireEvent.click(within(b).getByRole('button', { name: 'Lotu kabul et' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Lotu kabul et' })).getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => { expect(kararlar).toMatchObject([{ karar: 'kabul', bulunan: { Kritik: null, Majör: 1, Minör: null } }]); });
  });

  it('reddedilen lot: uygunsuzluk dolu açılır; ayıklanınca kalan adet yeni ölçümle karara sunulur, eski tur ölçüsü ona yazılmaz', async () => {
    const RET: KontrolLotuKarari = { ...LOT_KARARI, no: 'LOT-26-0003', karar: 'Ret', bulunan: { Kritik: 0, Majör: 3, Minör: null }, not: 'çapak', redde: '10' };
    const yeniden = { onceki: RET.no, adet: 8, siniflar: SINIFLAR.map((s) => ({ ...s, n: 5, bulunan: 0 })), kumeler: [[101, 102]], numuneler: [{ sira: 1, kume: 0, hal: 'eksik' as const, eksik: 1 }], yapilan: 0, sinirDisi: 0, olculecek: 1 };
    const { kararlar, okunan, giden } = kur(kalite({ karar: { no: RET.no, sonuc: 'Ret', kisi: null, tarih: null }, yeniden }), KARARCI, { lotlar: [kontrolLotu({ ayrilan: 2, sunum: { onceki: RET.no, adet: 8, retAdedi: 10 }, kararlar: [RET] })] });
    const p = await olcumAc();
    await waitFor(() => { expect(okunan.some((y) => /olcumler\?.*yeniden=1/.test(y))).toBe(true); });
    await waitFor(() => { expect(within(p).getByLabelText<HTMLInputElement>(ALAN1).disabled).toBe(false); });
    yaz(p, ALAN1, '10');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet, sonraki parça' }));
    await waitFor(() => { expect(giden).toHaveLength(1); });
    const b = within(p).getByRole('region', { name: 'Lot kararı' });
    expect(within(b).getByText('Lot reddedildi · LOT-26-0003').closest('.tc-bant')!.textContent).toMatch(/10 parça stokta kırmızıya geçti.*Karar değişmez; yanlışsa uygunsuzluk açın/);
    expect(b.textContent).toMatch(/Yeniden karara sunulacak: 8 parça/);
    fireEvent.click(within(b).getByRole('button', { name: 'Ayıklandı, yeniden karar ver' }));
    expect(alan(b, 'Kabul edilen parça').value).toBe('8');
    fireEvent.click(within(b).getByRole('button', { name: 'Lotu kabul et' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Lotu kabul et' })).getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => { expect(kararlar).toMatchObject([{ lotAdedi: 8, onceki: RET.no, kabulAdedi: 8 }]); });
    fireEvent.click(within(b).getByRole('button', { name: 'Uygunsuzluk aç' }));
    expect(await screen.findByDisplayValue(/LOT-26-0003 kontrol lotu reddedildi/)).toBeTruthy();
    expect(screen.getAllByDisplayValue('UE-1').length).toBeGreaterThan(0);
  });

  it('retten sonra parça ayrılmadıysa "ayıklandı" denmez, form kendiliğinden açılmaz ve onay bunu yazar', async () => {
    const RET: KontrolLotuKarari = { ...LOT_KARARI, no: 'LOT-26-0003', karar: 'Ret', bulunan: { Kritik: 0, Majör: 3, Minör: null }, not: 'çapak', redde: '10' };
    const yeniden = { onceki: RET.no, adet: 10, siniflar: SINIFLAR.map((s) => ({ ...s, bulunan: 0 })), kumeler: [], numuneler: [], yapilan: 0, sinirDisi: 0, olculecek: 0 };
    const emir = kalite({ karar: { no: RET.no, sonuc: 'Ret', kisi: null, tarih: null }, yeniden });
    const sunum = { onceki: RET.no, adet: 10, retAdedi: 10 };
    const { kararlar } = kur(emir, KARARCI, { lotlar: [kontrolLotu({ sunum, kararlar: [RET] })] });
    const b = await bolgeAc();
    expect(await within(b).findByText('Retten sonra parça ayrılmadı')).toBeTruthy();
    expect(b.textContent).toMatch(/ayrılmadan karar verilirse 10 parçanın hepsi yeniden karara girer/);
    expect(within(b).queryByRole('button', { name: /^Lotu/ })).toBeNull();
    fireEvent.click(within(b).getByRole('button', { name: 'Ayrılmadan yeniden karar ver' }));
    fireEvent.click(within(b).getByRole('button', { name: 'Lotu kabul et' }));
    const onay = await screen.findByRole('dialog', { name: 'Lotu kabul et' });
    expect(onay.textContent).toMatch(/Retten sonra lottan parça ayrılmadı/);
    expect(kararlar).toHaveLength(0);
    cleanup();
    kur(emir, KARARCI, { lotlar: [kontrolLotu({ sunum: { ...sunum, retAdedi: null }, kararlar: [RET] })] });
    const bilinmeyen = await bolgeAc();
    expect(await within(bilinmeyen).findByText('Yeniden karara sunulacak: 10 parça')).toBeTruthy();
    expect(bilinmeyen.textContent).not.toMatch(/ayrılmadı|düşüldü/);
  });

  it('bitmiş operasyonda kabul edilecek parça sorulmaz; yalnız kararın yazılacağı söylenir', async () => {
    const emir = kalite();
    const { kararlar } = kur({ ...emir, adimlar: emir.adimlar.map((a) => ({ ...a, durum: 'tamam' as const })) }, KARARCI, { lotlar: [kontrolLotu({ kalan: 0 })] });
    const b = await bolgeAc();
    expect(await within(b).findByText('Operasyon bitti, parça sayılmaz; yalnız karar yazılır.')).toBeTruthy();
    expect(within(b).queryByLabelText('Kabul edilen parça')).toBeNull();
    fireEvent.click(within(b).getByRole('button', { name: 'Lotu kabul et' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Lotu kabul et' })).getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => { expect(kararlar).toMatchObject([{ karar: 'kabul', kabulAdedi: 0 }]); });
  });

  it('yeniden sunulmayacak reddedilmiş lot, ölçümden değil karara yazılan kusur sayısını gösterir', async () => {
    const RET: KontrolLotuKarari = { ...LOT_KARARI, no: 'LOT-26-0003', karar: 'Ret', bulunan: { Kritik: 0, Majör: 3, Minör: null }, not: 'çapak', redde: '10' };
    kur(kalite({ karar: { no: RET.no, sonuc: 'Ret', kisi: null, tarih: null } }), KARARCI, { lotlar: [kontrolLotu({ engel: 'bitti', kararlar: [RET] })] });
    const b = await bolgeAc();
    await within(b).findByText(/reddedilen lot yeniden karara sunulmaz/);
    const [, major] = within(within(b).getByRole('table')).getAllByRole('row').slice(1);
    expect(major!.textContent).toMatch(/^Majör.*3$/);
    expect(b.textContent).toMatch(/geçti\. çapak\. /);
  });

  it('karar verilemeyen lotta ve yetkisi eksik kişide nedeni yazar, düğme yoktur; kabul edilen lotta form kapanır', async () => {
    for (const [k, lot, neden] of [
      [KARARCI, kontrolLotu({ engel: 'gonderilmedi' }), /İş terminale gönderilmedi/],
      [KARARCI, kontrolLotu({ engel: 'baslamadi' }), /Bu operasyon başlamadı/],
      [MUHENDIS, kontrolLotu(), /Lot kararı için terminal kalite yetkisi gerekir/],
      [MUAYENECI, kontrolLotu(), /kalite onayı ve terminal kalite yetkisi gerekir/],
      [KARARCI, kontrolLotu({ kalan: 0, kararlar: [LOT_KARARI] }), /LOT-26-0007/],
    ] as const) {
      kur(kalite(), k, { lotlar: [lot] });
      const b = await bolgeAc();
      expect(await within(b).findByText(neden)).toBeTruthy();
      expect(within(b).queryByRole('button', { name: /^Lotu/ })).toBeNull();
      cleanup();
    }
  });
});

describe('5682 plan ve yeniden başlatma', () => {
  const PLAN: KmEmirPlani = { emir: null, parca: { kurallar: [KURAL], surum: 2 }, parcaYeri: { opNo: 10, operasyonId: 501 }, etkilenen: 3 };
  async function planAc(planlar: KmEmirPlani | KmEmirPlani[] = PLAN, yaz?: () => Response | null) {
    const k = kur({ ...EMIR, adimlar: [ornekAdim()] }, MUHENDIS, { plan: Array.isArray(planlar) ? planlar : [planlar], ...(yaz ? { planYaz: yaz } : {}) });
    const degistir = within(await pencereAc()).getByRole<HTMLButtonElement>('button', { name: 'Değiştir' });
    await waitFor(() => { expect(degistir.disabled).toBe(false); });
    fireEvent.click(degistir);
    const p = await screen.findByRole('dialog', { name: /numune planı/ });
    await within(p).findByRole('group', { name: 'Plan nerede geçsin' });
    return { ...k, p, kaydet: within(p).getByRole<HTMLButtonElement>('button', { name: 'Kaydet' }) };
  }

  it('emrin planı parçanın planından açılır, ölçüler tek tek seçilir; varsayılan yalnız bu emirdir ve ilk parça onayı kalkınca sorulur', async () => {
    const { planlar, okunan, p, kaydet } = await planAc();
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText('1. kural ölçüler'), { target: { value: 'secili' } });
    const olculer = within(p).getByRole('group', { name: '1. kuralın ölçüleri' });
    fireEvent.click(within(olculer).getByLabelText(/^1 · Ø10/));
    const once = okunan.filter((y) => y.endsWith('/1')).length;
    fireEvent.click(kaydet);
    const soru = await screen.findByRole('dialog', { name: 'İlk parça onayı istenmeyecek' });
    expect(planlar).toEqual([]);
    fireEvent.click(within(soru).getByRole('button', { name: 'Yine de kaydet' }));
    await waitFor(() => { expect(planlar).toEqual([{ hedef: 'emir', kurallar: [{ ...KURAL, balonlar: [2] }], emirSurumu: null, parcaSurumu: 2 }]); });
    await waitFor(() => { expect(okunan.filter((y) => y.endsWith('/1')).length).toBeGreaterThan(once); });
    expect(screen.queryByRole('dialog', { name: /numune planı/ })).toBeNull();
  });

  it('"Parçanın planı olsun" etkilenecek emir sayısını kaydetmeden yazar; başkasının kaydı üstüne yazılmaz', async () => {
    const { planlar, p, kaydet } = await planAc([PLAN, { ...PLAN, parca: { kurallar: [], surum: 3 } }], () => json(409, { kod: 'CAKISMA', mesaj: 'ORN başkası değiştirdi.' }));
    fireEvent.click(within(p).getByLabelText('Parçanın planı olsun'));
    expect(within(p).getByText(/3 açık emri daha yeni plana geçer/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kural ekle' }));
    fireEvent.click(kaydet);
    expect(await within(p).findByText('Plan siz düzenlerken değişti')).toBeTruthy();
    expect(planlar.map((g) => g.hedef)).toEqual(['parca']);
    expect(kaydet.disabled).toBe(true);
    fireEvent.click(within(p).getByRole('button', { name: 'Güncelini yükle' }));
    expect(await screen.findByText('Kural yok: bu operasyonda ölçüm istenmez.')).toBeTruthy();
  });

  it('kendi planı olan emir parçanın planına döner; emre yazılan plan, kilit nedeni ve boşta kalan plan görünür', async () => {
    const ozel = { ...PLAN, emir: { kurallar: [KURAL], surum: 4, kisi: 'Deneme Mühendis', zaman: '2026-12-04T06:40:00.000Z' } };
    const { planlar, p } = await planAc(ozel);
    expect(within(p).getByText(/Bu emrin kendi planı var: Deneme Mühendis/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Parçanın planına dön' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Parçanın planına dön' })).getByRole('button', { name: 'Parçanın planına dön' }));
    await waitFor(() => { expect(planlar).toEqual([{ hedef: 'emir', kurallar: null, emirSurumu: 4, parcaSurumu: 2 }]); });
    cleanup();
    const plan = { ...ornekAdim().plan!, kaynak: 'emir' as const, tabanGecti: true, kurallar: [{ ...KURAL, balonlar: [9] }] };
    kur({ ...EMIR, bostaPlanlar: [{ opNo: 30 }], adimlar: [ornekAdim({ plan, planKilidi: 'kararli', terminalEski: true })] }, MUHENDIS);
    const adim = await pencereAc();
    expect(screen.getByText(/^OP 30 için bu emre yazılmış numune planı kullanılmıyor/)).toBeTruthy();
    expect(within(adim).getByText('Lot kararı verildi, plan değişmez')).toBeTruthy();
    expect(within(adim).queryByRole('button', { name: 'Değiştir' })).toBeNull();
    expect(within(adim).getByText(/^Bu emrin planı/)).toBeTruthy();
    expect(within(adim).getByText('Emrin lot kuralı uygulanmıyor')).toBeTruthy();
    expect(within(adim).getByText(/eski numune planıyla duruyor/)).toBeTruthy();
    expect(await within(adim).findByText('Planda adı geçen ölçü 9 resimde yok')).toBeTruthy();
  });

  it('kalite adımında yalnız lot kuralı düzenlenir ve bu lotta kaç parça ölçüleceği yazar', async () => {
    const aql = { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' } as const;
    kur({ ...EMIR, adimlar: [ornekAdim({ tur: 'kalite', plan: { kaynak: 'genel', kurallar: [], aql, siddet: 'Normal', tabanGecti: false }, partiler: [ornekParti({ adet: 500 })] })] }, MUHENDIS, { plan: [PLAN] });
    const degistir = within(await pencereAc()).getByRole<HTMLButtonElement>('button', { name: 'Değiştir' });
    await waitFor(() => { expect(degistir.disabled).toBe(false); });
    fireEvent.click(degistir);
    const p = await screen.findByRole('dialog', { name: /numune planı/ });
    expect(await within(p).findByText('500 parçalık lotta 50 parça ölçülür; sıkılaştırılmış muayenede 80 parça.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Kural ekle' })).toBeNull();
    fireEvent.change(within(p).getByLabelText('1. kural Majör AQL'), { target: { value: '0.65' } });
    expect(within(p).getByText(/^500 parçalık lotta 80 parça ölçülür/)).toBeTruthy();
    expect(within(p).getByText(/1 kural kalite adımında geçmez/)).toBeTruthy();
  });

  it('muayeneci planı değiştiremez; durdurulan parçayı yalnız kalite mühendisi yeniden başlatır', async () => {
    const durdu = { ...EMIR, adimlar: [ornekAdim({ tur: 'kalite', hal: 'durduruldu', halAdedi: null, partiler: [ornekParti({ numuneler: [], kumeler: [], olculecek: 0 })] })] };
    kur(durdu);
    let p = await pencereAc();
    expect(within(p).queryByRole('button', { name: 'Değiştir' })).toBeNull();
    expect(within(p).queryByRole('button', { name: 'Yeniden başlat' })).toBeNull();
    cleanup();
    const { baslatilan } = kur(durdu, MUHENDIS);
    p = await pencereAc();
    fireEvent.click(within(p).getByRole('button', { name: 'Yeniden başlat' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kabul muayenesini yeniden başlat' })).getByRole('button', { name: 'Yeniden başlat' }));
    expect(await screen.findByText('Sıkılaştırılmış muayeneyle yeniden başlatıldı')).toBeTruthy();
    expect(baslatilan).toEqual([{ parcaNo: 'P-1' }]);
  });
});
