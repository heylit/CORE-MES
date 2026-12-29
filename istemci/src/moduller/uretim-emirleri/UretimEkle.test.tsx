import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { AcikSiparisSatirlariCevabi, FasonIsleriCevabi, FasonMalzemeKalemi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { UretimEkle } from './UretimEkle.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const FASONCU = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.fason' as const, 'uretim-emirleri.duzenle' as const, 'stok.giris' as const, 'stok.fason-donus' as const] };
const SECENEKLER: ElleHareketSecenekleri = {
  emirler: [{ id: 3, no: 'ORN-UE-3', parca: 'ORN flanş', adet: 9, siparis: null, adimlar: [{
    id: 31, opNo: 10, ad: 'ORN kesim', makineId: null, makineler: [], operatorIdleri: [], giren: 9, girilen: 0, tur: 'fason', fason: { gonderilebilir: 9, gonderilen: 0, donen: 0 },
    fasonFirma: { id: 5, ad: 'ORN Fason', siparis: null },
  }] }],
  operatorler: [], hurdaNedenleri: [],
};
const FAZLA = { satir: 0, isEmriId: 31, emirNo: 'ORN-UE-3', opNo: 10, firmaAd: 'ORN Fason', firmada: 6, girilen: 7, islenecek: 6, fazla: 1, tasinmamis: 0 };
const KALEM: FasonMalzemeKalemi = {
  satir: 0, isEmriId: 31, emirNo: 'ORN-UE-3', opNo: 10, adet: 6, malzemeler: [{
    malzemeId: 1, kod: 'ORN-HM-1', ad: null, birim: 'kg', gereken: '30.0000', eksik: '0.0000', satirlar: [{ konumId: 3, konum: 'ORN-A1', partiId: null, parti: null, kaliteDurumu: 'serbest', miktar: '30.0000' }],
  }],
};

describe('Üretim ekle, fason dönüşü', () => {
  it('5464, 4827: malzeme sorusu gidişin yazıldığını söyler; cevap önceki onayı taşıyan aynı dönüşle gider, gidiş ikinci kez yazılmaz', async () => {
    const soru = (ayrinti: unknown) => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Deneme sorusu.', ayrinti });
    const istekler = sunucuKur(FASONCU, {
      'GET /adimli-emirler/elle-hareket/secenekler': () => json(200, SECENEKLER),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] } satisfies AcikSiparisSatirlariCevabi),
      'GET /stok/fason-isleri': () => json(200, { isler: [{
        isEmriId: 31, emirNo: 'ORN-UE-3', opNo: 10, adim: 'ORN kesim', gonderilen: 7, donen: 0, hurda: 0, donenKart: { malzemeId: 933, kod: 'ORN-YM-933', ad: 'ORN flanş', birim: 'adet' }, statulu: false, donusYolu: 'gkk',
      }] } satisfies FasonIsleriCevabi),
      'POST /adimli-emirler/3/is-emirleri/31/fason-gidis': () => json(200, { hareketId: 1, tasinamayan: 0 }),
      'POST /stok/mal-kabul': (g) => {
        const { fasonIsi } = (g as MalKabulGovdesi).satirlar[0]!;
        if (fasonIsi?.fazlaBildirimi === undefined) return soru({ fasonFazlasi: [FAZLA] });
        return fasonIsi.malzemeler === undefined ? soru({ fasonMalzemesi: [KALEM] }) : json(200, { belge: { id: 1, no: 'MK-1' }, hareketIdler: [1], uyarilar: ['ORN uyarı.'] });
      },
    });
    const kapat = vi.fn();
    ac([{ yol: '/', ekran: () => <UretimEkle on={{ emir: '3', adim: '31' }} kapat={kapat} /> }], '/');
    fireEvent.change(await screen.findByLabelText(/Fasona giden/), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText(/Dönen sağlam/), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    fireEvent.click(await screen.findByRole('button', { name: '6 işle, 1 fazlayı bildir' }));
    const p = within(await screen.findByRole('dialog', { name: 'Malzeme stoktan düşülsün mü?' }));
    expect(p.getByText('Gidiş yazıldı. Dönüş henüz kaydedilmedi.')).toBeTruthy();
    fireEvent.click(p.getByRole('radio', { name: 'Şimdi stoktan düşülsün' }));
    fireEvent.click(p.getByRole('button', { name: 'Dönüşü kaydet' }));
    await waitFor(() => { expect(kapat).toHaveBeenCalledTimes(1); });
    expect(screen.getByText('ORN-UE-3: ORN uyarı.')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.endsWith('/fason-gidis'))).toHaveLength(1);
    expect((istekler.filter((i) => i.yol === '/stok/mal-kabul').at(-1)!.govde as MalKabulGovdesi).satirlar[0]!.fasonIsi).toEqual({
      isEmriId: 31, fazlaBildirimi: 1, malzemeler: [{ malzemeId: 1, karar: 'dussun', satirlar: [{ konumId: 3, partiId: null, kaliteDurumu: 'serbest', miktar: '30.0000' }] }],
    });
  });
});
