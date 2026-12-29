import { describe, expect, test } from 'vitest';
import { ORNEK_AYAR } from '../ornek-veri.ts';
import type { KartKaydi } from '../tipler.ts';
import { ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import { canGo, kuralBaglami, newDraft, onayEksikleri, stepOk, xlPlan, type KuralBaglami } from './index.ts';

function baglam(kurallar: Record<string, unknown>): KuralBaglami {
  const ortam = ortamKur({ ...ORNEK_AYAR, malzeme: { ...ORNEK_AYAR.malzeme, kurallar } });
  return kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
}
const kart = (b: KuralBaglami, tur: string, g: Record<string, unknown>): KartKaydi => ({ ...newDraft(b), tur, g }) as KartKaydi;

describe('ayarda zorunlu işaretlenen alan', () => {
  const b = baglam({ mamul: { zorunlu: { rev: true, musteri: true } } });

  test('bölümü ve kaydı durdurmaz, onay eksiği olarak bölümüyle döner; boşluk dolu sayılmaz, sıfır doludur', () => {
    const d = kart(b, 'mamul', { ad: 'ORN pompa' });
    expect([stepOk(1, d, b), canGo(d, 2, b)]).toEqual([true, true]);
    expect(onayEksikleri(d, b)).toEqual([{ no: 1, ad: 'Revizyon' }, { no: 1, ad: 'Müşteri ürün kodu' }]);
    expect(onayEksikleri(kart(b, 'mamul', { ad: 'ORN pompa', rev: 0, musteri: 'ORN-1' }), b)).toEqual([]);
    expect(onayEksikleri(kart(b, 'mamul', { ad: 'ORN pompa', rev: '  ', musteri: 'ORN-1' }), b)).toEqual([{ no: 1, ad: 'Revizyon' }]);
  });

  test('alanın kendi zorunluluğu bölümü durdurur, onay eksiği sayılmaz; ayar kapatmışsa aranmaz', () => {
    const y = (k: Record<string, unknown>) => { const x = baglam(k); const d = kart(x, 'yarimamul', { ad: 'ORN flanş' }); return [stepOk(1, d, x), onayEksikleri(d, x).map((e) => e.ad)]; };
    expect(y({})).toEqual([false, []]);
    expect(y({ yarimamul: { zorunlu: { tip: false } } })).toEqual([true, []]);
  });

  test('kartın türüne göre gösterilmeyen alan eksik sayılmaz', () => {
    const x = baglam({ sarf: { zorunlu: { cap: true } } });
    const tel = (tur: string) => onayEksikleri(kart(x, 'sarf', { kat: 'kaynak', tur, sinif: 'ORN-1' }), x).map((e) => e.ad);
    expect([tel('TIG çubuğu'), tel('Koruyucu gaz')]).toEqual([['Çap'], []]);
  });

  test('hammaddede yoktur', () => { expect(onayEksikleri(newDraft(b), b)).toEqual([]); });

  test('Excel satırı onaya gittiği için durur; taslak açan tabloda durmaz', () => {
    const satir = [{ tur: 'mamul', sayfa: '', satir: 1, r: { 'g.ad': 'ORN pompa' } }] as unknown as Parameters<typeof xlPlan>[0];
    expect(xlPlan(satir, [], b)[0]!.hatalar).toEqual(['Eksik zorunlu alan: Revizyon']);
    expect(xlPlan(satir, [], b, true)[0]!.hatalar).toEqual([]);
  });
});
