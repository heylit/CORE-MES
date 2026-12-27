import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-cift-irsaliye.ts';
import { reddet, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Cagri, Sahte } from '../hata/sahte-sunucu.ts';

type Kayit = Record<string, unknown>;
const ASIM = 'Mal kabul onay bekliyor. S1 Çubuk: sipariş 25, daha önce alınan 25, bu belgede 25, fazla 25 kg. Doğruysa onaylayarak kaydedin.';
const TEKRAR = 'Mal kabul onay bekliyor. S2 Çubuk: aynı lot ve miktarla birden çok satırda. Doğruysa onaylayarak kaydedin.';

// Satın almanın talep kaydını tutar: gönderilen gövde saklanır, sipariş kendi komutuyla verilir ve satırına kimlik yazılır.
const sunucu = (ek: { ikinci?: string | null; cift?: string | null; stok?: string } = {}): Sahte => {
  const talepler: Kayit[] = [];
  const satirNo = (t: Kayit): number => 40 + talepler.indexOf(t);
  let kabul = 0;
  const siparisli = (t: Kayit): boolean => t['durum'] === 'siparis_verildi';
  const talep = (c: Cagri): Kayit | undefined => talepler.find((t) => c.yol.includes(String(t['id'])));
  return {
    yanit: (c) => {
      const g = c.govde ?? {};
      if (c.yol.endsWith('/hizli-ac')) { talepler.push({ id: g['id'], durum: 'talep_onayda', surum: 1, kalemler: [{ id: 'k1' }], onaylar: [], malzemeNo: (g['kalemler'] as Kayit[])[0]?.['malzemeNo'], miktar: (g['kalemler'] as Kayit[])[0]?.['miktar'] }); return undefined; }
      if (c.yol === '/api/satin-alma-acilis') return tamam({ talepler, kullanici: { id: 4 } });
      const t = talep(c);
      if (t !== undefined && c.yol.endsWith('/kaydet')) {
        if (g['durum'] === 'siparis_verildi') return reddet(422, 'Onaylı olmayan tedarikçiye sipariş gerekçe ister');
        return tamam(Object.assign(t, g));
      }
      if (t !== undefined && c.yol.endsWith('/siparis-ver')) {
        const siparisler = g['siparisler'] as Kayit[];
        if (siparisler.some((s) => !s['tedarikciGerekcesi'])) return reddet(422, 'Onaylı olmayan tedarikçiye sipariş gerekçe ister');
        return tamam(Object.assign(t, { durum: 'siparis_verildi', karar: { ...(t['karar'] as Kayit), siparisler: siparisler.map((s) => ({ ...s, satirlar: [{ id: satirNo(t) }] })) } }));
      }
      if (c.yol === '/api/stok/acik-siparis-satirlari') {
        return tamam({ satirlar: talepler.filter((x) => siparisli(x) && !(satirNo(x) === 40 && kabul > 0)).map((x) => ({ id: satirNo(x), malzemeId: x['malzemeNo'], kalanMiktar: x['miktar'] })) });
      }
      if (c.yol.endsWith('/mal-kabul')) {
        kabul += 1;
        const ret = kabul === 2 ? (ek.ikinci === undefined ? ASIM : ek.ikinci) : kabul === 3 ? (ek.cift === undefined ? TEKRAR : ek.cift) : null;
        return ret === null ? undefined : reddet(409, ret);
      }
      return c.yol.startsWith('/api/stok/malzemeler/') ? tamam({ bakiyeler: [], satir: { toplam: ek.stok ?? '25' } }) : undefined;
    },
  };
};

describe('Y2: aynı irsaliye iki kez', () => {
  it('ikinci irsaliye ve iki kez yazılan satır onay sorarsa geçer; ikinci istek aynı irsaliye numarasıyla gider', async () => {
    const s = await sahteKos(senaryo, sunucu());
    assert.deepEqual(s.dusen, []);
    const no = s.cagrilar.filter((c) => c.yol.endsWith('/mal-kabul')).map((c) => c.govde?.['irsaliyeNo']);
    assert.equal(no.length, 3);
    assert.equal(no[0], no[1]);
  });
  it('ikinci irsaliye sorulmadan yazılırsa düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ ikinci: null }))).dusen.join(), /^aynı irsaliyeyi yeniden gir: 200/);
  });
  it('soruda fazla miktar yanlışsa ya da belge içindeki tekrar sorulmazsa düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ ikinci: ASIM.replace('fazla 25', 'fazla 0') }))).dusen.join(), /^aynı irsaliyeyi yeniden gir: 409/);
    assert.match((await sahteKos(senaryo, sunucu({ cift: null }))).dusen.join(), /^aynı kalemi iki satır yaz: 200/);
  });
  it('sorulsa da stok ikiye katlanırsa düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ stok: '50' }))).dusen.join(), /ikinci irsaliye stoğa girmez: stok 50/);
  });
});
