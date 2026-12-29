import { randomUUID } from 'node:crypto';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Hesap } from '../../hesaplar.ts';
import { rastgeleUret } from '../tohum.ts';
import { kararKur, kayitGovdesi, onayEkle, talepBul, talepOku, teklifKur } from '../senaryolar/tedarik.ts';
import type { Talep, Tedarikci } from '../senaryolar/tedarik.ts';
import { alan, liste, sayi } from '../senaryolar/uretim.ts';
import { ALIS_ISLEMLERI } from './alis-islemleri.ts';
import { PARCA_BASI } from './dunya.ts';
import { durumOku } from './durum.ts';
import { ISLEMLER } from './islemler.ts';
import type { Islem } from './islemler.ts';
import type { KopyaVt } from './kopya.ts';
import { ortamAc } from './kosucu.ts';
import type { Ortam, Sinanan } from './kosucu.ts';

const DEPO: Hesap = 'ornek.depo';
const SATIN_ALMA: Hesap = 'ornek.satinalma';
const MUDUR: Hesap = 'ornek.mudur';
// Birinci talep iki firmaya bölünür (paylar parça sayısıyla), ikincisi tek firmadadır.
const TALEPLER: readonly (readonly number[])[] = [[12, 8], [16]];
const TOHUM = 1;

type Cagir = (h: Hesap, yontem: 'GET' | 'POST', yol: string, govde?: unknown) => Promise<unknown>;
const cagirici = (o: Ortam): Cagir => async (h, yontem, yol, govde) => {
  const c = await o.istemci.istek(h, yontem, yol, govde);
  if (c.durum !== 200) throw new Error(`Alış fabrikası kurulamadı: ${h} ${yontem} ${yol} ${String(c.durum)} ${JSON.stringify(c.govde).slice(0, 600)}`);
  return c.govde;
};

async function tedarikcileriAc(c: Cagir): Promise<Tedarikci[]> {
  const l: Tedarikci[] = [];
  for (const n of [1, 2]) {
    const ad = `BNZ zorlama tedarikçisi ${String(n)}`;
    const firmaId = sayi(await c(SATIN_ALMA, 'POST', '/api/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' }), 'firma', 'id');
    await c(SATIN_ALMA, 'POST', '/api/satin-alma-tedarikcileri/kaydet', { firmaId, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
    l.push({ firmaId, ad });
  }
  return l;
}

// Talepten siparişe bütün onaylar: karar tek firma içindir, bölünmüş sipariş onu aştığı için ayrıca onaylanır.
async function siparisVer(c: Cagir, a: { hammaddeNo: number; tedarikciler: readonly Tedarikci[]; paylar: readonly number[]; bugun: string; no: string }): Promise<void> {
  const id = randomUUID();
  const yol = `/api/satin-alma-talepleri/${id}`;
  const oku = async (h: Hesap): Promise<Talep> => talepBul(await c(h, 'GET', '/api/satin-alma-acilis'), id);
  const kg = (parca: number): string => String(parca * PARCA_BASI);
  await c(DEPO, 'POST', '/api/satin-alma-talepleri/hizli-ac', { id, tur: 'malzeme', kategori: 'Sarf', ihtiyacTarihi: null, aciklama: a.no,
    kalemler: [{ malzemeNo: a.hammaddeNo, ad: '', birim: '', miktar: kg(a.paylar.reduce((t, x) => t + x, 0)), aciklama: '' }] });
  await c(MUDUR, 'POST', `${yol}/talep-onayi`, { sonuc: 'onay', asama: 'onay', notlar: 'ORN planlama izinde', surum: (await oku(MUDUR)).surum });
  const acilis = await c(SATIN_ALMA, 'GET', '/api/satin-alma-acilis');
  const talep = talepBul(acilis, id);
  const teklifler = a.paylar.map((_, i) => ({ ...teklifKur(talep, a.tedarikciler[i] as Tedarikci, rastgeleUret(TOHUM), a.bugun), id: randomUUID() }));
  const ilk = teklifler[0]?.id ?? '';
  const t1 = talepOku(await c(SATIN_ALMA, 'POST', `${yol}/kaydet`, kayitGovdesi(talep, { durum: 'degerlendirme', teklifler })));
  const t2 = talepOku(await c(SATIN_ALMA, 'POST', `${yol}/kaydet`, kayitGovdesi(t1, { durum: 'onayda', karar: kararKur(ilk, sayi(acilis, 'kullanici', 'id'), a.bugun) })));
  const t3 = talepOku(await c(MUDUR, 'POST', `${yol}/kaydet`, onayEkle(t2, 'onay', '')));
  const kalemId = alan(t3, 'kalemler', 0, 'id');
  const verilen = talepOku(await c(SATIN_ALMA, 'POST', `${yol}/siparis-ver`, {
    siparisler: teklifler.map((t, i) => ({ teklifId: t.id, yeniFirma: null, siparisNo: `${a.no}-${String(i + 1)}`, siparisTarihi: a.bugun, beklenenTeslim: a.bugun, vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '',
      // Koşunun açtığı tedarikçinin değerlendirmesi yoktur; onaylı olmayan tedarikçi gerekçe ister.
      tedarikciGerekcesi: 'ORN zorlama koşusu' })),
    paylar: teklifler.map((t, i) => ({ kalemId, teklifId: t.id, miktar: kg(a.paylar[i] ?? 0), birimFiyat: alan(liste(t, 'fiyatlar')[0], 'birimFiyat'), beklenenTeslim: null, notlar: '' })),
    gerekce: 'ORN zorlama koşusu', surum: t3.surum,
  }));
  if (verilen.durum !== 'siparis_verildi') await c(MUDUR, 'POST', `${yol}/siparis-onerisi-karari`, { sonuc: 'onay', notlar: '', surum: verilen.surum });
}

// Hammaddesi iki tedarikçiden sipariş edilmiş, malı henüz gelmemiş fabrika; üretim eldeki malzemeyle başlayabilir.
export async function alisDunyasiAc(s: Sinanan, kopya: KopyaVt): Promise<Sinanan> {
  const o = await ortamAc(s, kopya, 'alis_kaynagi');
  let tamam = false;
  try {
    const c = cagirici(o);
    const bugun = tesisGunu(Date.now());
    const tedarikciler = await tedarikcileriAc(c);
    const { hammaddeNo } = await durumOku(o.vt);
    for (const [i, paylar] of TALEPLER.entries()) await siparisVer(c, { hammaddeNo, tedarikciler, paylar, bugun, no: `BNZ-Z-SA-${String(i + 1)}` });
    const acilan = (await durumOku(o.vt)).alisSatirlari.length;
    if (acilan !== TALEPLER.flat().length) throw new Error(`Alış dizilerinin fabrikasında ${String(TALEPLER.flat().length)} sipariş satırı beklenirken ${String(acilan)} var`);
    tamam = true;
  } finally { await o.kapat(tamam ? true : undefined); }
  return { ...s, dunya: o.veritabani };
}

// Üretim hammaddeyi harcarken kabul düzeltilir ve iade edilir. Kural susturan işlemler alınmaz: bu dizilerin hepsi bütün kurallarla sınanır.
export const alisDizisiIslemleri = (): readonly Islem[] => [...ALIS_ISLEMLERI, ...ISLEMLER.filter((x) => x.susturur === undefined)];
