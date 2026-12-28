import { randomUUID } from 'node:crypto';
import { ATOLYE_ROLLERI, DEPO, MUDUR, hataKos } from '../hata/atolye.ts';
import type { Atolye } from '../hata/atolye.ts';
import { acikSatirBul, kararKur, kayitGovdesi, onayEkle, siparisKomutu, siparisSatirIdsi, talepBul, talepOku, teklifKur } from './tedarik.ts';
import { alan, liste, sayi } from './uretim.ts';
import { girisKontroluKabul } from '../ortak-adimlar.ts';
import { senaryo } from '../senaryo.ts';
import type { Talep } from './tedarik.ts';

const SATIN_ALMA = 'ornek.satinalma';

// Talepten verilmiş siparişe: onaylar müdürün, teklif ve karar satın almanındır. Dönen kimlik sipariş satırınındır.
async function siparisVer(a: Atolye, malzemeNo: number, miktar: string): Promise<number> {
  const id = randomUUID();
  const kaydet = `/api/satin-alma-talepleri/${id}/kaydet`;
  await a.tamam(DEPO, 'talep aç', 'POST', '/api/satin-alma-talepleri/hizli-ac', { id, tur: 'malzeme', kategori: 'Sarf', ihtiyacTarihi: null, aciklama: a.kod('talep'),
    kalemler: [{ malzemeNo, ad: '', birim: '', miktar, aciklama: '' }] });
  const oku = async (): Promise<Talep> => talepBul(await a.oku(MUDUR, '/api/satin-alma-acilis'), id);
  await a.tamam(MUDUR, 'talebi onayla', 'POST', `/api/satin-alma-talepleri/${id}/talep-onayi`, { sonuc: 'onay', asama: 'onay', notlar: 'ORN planlama izinde', surum: (await oku()).surum });
  const firmaId = await a.firmaAc(SATIN_ALMA, { tur: 'tedarikci' });
  await a.tamam(SATIN_ALMA, 'tedarikçiyi kaydet', 'POST', '/api/satin-alma-tedarikcileri/kaydet', { firmaId, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
  const acilis = await a.tamam(SATIN_ALMA, 'talebi iş kutusunda bul', 'GET', '/api/satin-alma-acilis');
  const talep = talepBul(acilis, id);
  const teklif = teklifKur(talep, { firmaId, ad: 'BNZ-TEDARIKCI' }, a.b.rastgele, a.bugun);
  const t1 = talepOku(await a.tamam(SATIN_ALMA, 'teklif gir', 'POST', kaydet, kayitGovdesi(talep, { durum: 'degerlendirme', teklifler: [teklif] })));
  const t2 = talepOku(await a.tamam(SATIN_ALMA, 'karar ver', 'POST', kaydet, kayitGovdesi(t1, { durum: 'onayda', karar: kararKur(String(teklif['id']), sayi(acilis, 'kullanici', 'id'), a.bugun) })));
  const t3 = talepOku(await a.tamam(MUDUR, 'kararı onayla', 'POST', kaydet, onayEkle(t2, 'onay', '')));
  return siparisSatirIdsi(talepOku(await a.tamam(SATIN_ALMA, 'sipariş ver', 'POST', `/api/satin-alma-talepleri/${id}/siparis-ver`, siparisKomutu(t3, a.kod('siparis'), a.bugun))));
}

// Y2 (4820 a): depocu aynı irsaliyeyi iki kez girer, sonra aynı kalemi tek belgede iki satır yazar. Kabul siparişi aşınca ve aynı kalem
// aynı lot ve miktarla yinelenince kaydetmeden önce sorulur; onaylanmadıkça stok ve sipariş değişmez.
export default senaryo({
  ad: 'hata-cift-irsaliye',
  roller: [...ATOLYE_ROLLERI, SATIN_ALMA],
  sonAdim: () => 'Y2: iki kez yazılan satır stoğa girmez',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna']);
    const { hammaddeNo } = await a.parca(ist);
    const stok = async (): Promise<number> => Number(alan(await a.oku(DEPO, `/api/stok/malzemeler/${String(hammaddeNo)}`), 'satir', 'toplam'));
    const parti = { tedarikciPartiNo: a.kod('tp').slice(0, 30), dokumNo: null, sertifikaNo: null };
    const satir1 = await siparisVer(a, hammaddeNo, '25');
    const acik = acikSatirBul(await a.tamam(DEPO, 'açık siparişi gör', 'GET', '/api/stok/acik-siparis-satirlari'), satir1);
    const belge = (irsaliyeNo: string, siparisSatirId: number, miktarlar: readonly string[]): unknown => ({
      tur: 'satin_alma', irsaliyeNo, satirlar: miktarlar.map((miktar) => ({ malzemeId: hammaddeNo, miktar, siparisSatirId, parti })),
    });
    const irsaliye = a.kod('irs').slice(0, 30);
    const kabul = await a.tamam(DEPO, 'irsaliyeyi gir', 'POST', '/api/stok/mal-kabul', belge(irsaliye, acik.id, ['25']));
    if (!(await girisKontroluKabul(b, kabul))) return;
    await a.ret(DEPO, 'aynı irsaliyeyi yeniden gir', 'POST', '/api/stok/mal-kabul', belge(irsaliye, satir1, ['25']), 409, /onay bekliyor.*sipariş 25, daha önce alınan 25, bu belgede 25, fazla 25/);
    await a.sayilar(DEPO, 'Y2: ikinci irsaliye stoğa girmez', '4820 a: 25 kg sipariş, 25 kg stok; sipariş kapandı', { stok: 25, acikSatir: 0 }, async () => ({
      stok: await stok(), acikSatir: liste(await a.oku(DEPO, '/api/stok/acik-siparis-satirlari'), 'satirlar').filter((x) => alan(x, 'id') === satir1).length,
    }));

    const satir2 = await siparisVer(a, hammaddeNo, '20');
    await a.ret(DEPO, 'aynı kalemi iki satır yaz', 'POST', '/api/stok/mal-kabul', belge(a.kod('irs').slice(0, 30), satir2, ['10', '10']), 409, /aynı lot ve miktarla birden çok satırda/);
    await a.sayilar(DEPO, 'Y2: iki kez yazılan satır stoğa girmez', '4820 a: onaylanmadan hiçbir satır yazılmaz', { stok: 25, kalan: 20 }, async () => ({
      stok: await stok(), kalan: Number(acikSatirBul(await a.oku(DEPO, '/api/stok/acik-siparis-satirlari'), satir2).kalanMiktar),
    }));
  }),
});
