import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { TdFirmaDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdAyrintiCevabi, TdBelgeCevabi, TdCevapGovdesi, TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { dosyaTutamagi } from '../../dosya/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { firmaOzeti } from '../../musteri-tedarikci/disari.ts';
import { KM_DOSYA_SINIRI, KM_MODULU, tedarikciFirmasiMi } from '../kurallar.ts';
import { tedarikciFirmaSecenekleri, tedarikciOnayDurumlari } from '../servis.ts';
import { TD_ILETILERI, cevapReddi, kaliteKaydindanDurum, listeSatiri, puanla } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const dosyaTutamak = dosyaTutamagi(KM_MODULU);
// Belge, değerlendirmenin kendi kaydına bağlanır; Kalite Merkezi belge kimlikleriyle karışmasın diye önekli.
const belgeKaydi = (id: number): string => `tedarikci-degerlendirmesi:${id}`;

// İstenen firmaların değerlendirme durumu. Durumu olmayan firma haritada yoktur ("değerlendirme yok").
export async function tedarikciDegerlendirmeDurumlari(db: Db, firmaIdler: readonly number[]): Promise<Map<number, TdFirmaDurumu>> {
  const eski = await tedarikciOnayDurumlari(db, firmaIdler);
  return new Map([...eski].map(([id, d]) => [id, kaliteKaydindanDurum(d)]));
}

// 4513 D1: değerlendirme listesi. Aktif tedarikçi firmalar, ada göre; durum D3'e kadar eski Kalite kaydından.
export async function liste(db: Db): Promise<TdListeCevabi> {
  const firmalar = await tedarikciFirmaSecenekleri(db);
  const durumlar = await tedarikciDegerlendirmeDurumlari(db, firmalar.map((f) => f.id));
  return { firmalar: firmalar.map((f) => listeSatiri(f, durumlar.get(f.id) ?? null)) };
}

const sayiMi = (v: string | null): number | null => (v === null ? null : Number(v));

// 4513 D2: sicil kartı. Açık değerlendirme varsa o, yoksa son onaylanan gösterilir; geçmiş bütün değerlendirmelerdir.
export async function ayrinti(db: Db, firmaId: number): Promise<TdAyrintiCevabi> {
  const firma = await firmaOzeti(db, firmaId);
  if (firma === null) throw bulunamadi(TD_ILETILERI.firma);
  const durum = (await tedarikciDegerlendirmeDurumlari(db, [firmaId])).get(firmaId) ?? null;
  const tumu = await sorgular.firmaDegerlendirmeleri(db, firmaId);
  const gosterilen = tumu.find((d) => d.asama !== 'onaylandi') ?? tumu[0] ?? null;
  const cevaplar = gosterilen === null ? [] : await sorgular.cevaplar(db, gosterilen.id);
  const yazanlar = gosterilen === null ? [] : (await sorgular.cevapYazanlar(db, gosterilen.id)).map((y) => y.kisiId);
  const kisiler = [...new Set([...yazanlar, ...tumu.flatMap((d) => [d.olusturanId, d.gonderenId, d.onaylayanId])])].filter((k): k is number => k !== null);
  const adlar = await kisiAdlari(db, kisiler);
  const belgeler = gosterilen === null ? new Map<string, string>() : new Map((await dosyaTutamak.bagliDosyalar(db, belgeKaydi(gosterilen.id))).map((b) => [b.ozet, b.ad]));
  const ad = (id: number | null): string | null => (id === null ? null : adlar.get(id) ?? null);
  return {
    firma: { id: firma.id, kod: firma.kod, ad: firma.ad },
    durum: durum?.durum ?? null, kaynak: durum?.kaynak ?? null, ilkPuan: durum?.ilkPuan ?? null, anlikPuan: durum?.anlikPuan ?? null,
    sonrakiDegerlendirme: durum?.sonrakiDegerlendirme ?? null,
    degerlendirme: gosterilen === null ? null : {
      id: gosterilen.id, tur: gosterilen.tur, asama: gosterilen.asama, surum: gosterilen.surum,
      cevaplar: cevaplar.map(({ kisiId: _k, ...c }) => ({ ...c, belgeAdi: c.belgeKimligi === null ? null : belgeler.get(c.belgeKimligi) ?? null })),
      degerlendirenler: yazanlar.map((k) => adlar.get(k)).filter((x): x is string => x !== undefined),
      gonderen: ad(gosterilen.gonderenId), gonderim: gosterilen.gonderim,
    },
    gecmis: tumu.map((d) => ({
      id: d.id, tur: d.tur, asama: d.asama, puan: sayiMi(d.puan), sonuc: d.sonuc, olusturma: d.olusturma, olusturan: ad(d.olusturanId),
      onaylayan: ad(d.onaylayanId), onay: d.onay,
    })),
  };
}

// Yeni değerlendirme: firmanın onaylanmış değerlendirmesi varsa "yeniden", yoksa "ilk". Açık değerlendirme varken 409.
export async function ac(db: Db, kullanici: Kullanici, firmaId: number): Promise<{ id: number; surum: number }> {
  const firma = await firmaOzeti(db, firmaId);
  if (firma === null || !tedarikciFirmasiMi(firma)) throw dogrulama(TD_ILETILERI.firma, 'firmaId');
  const tur = (await sorgular.onaylanmisVarMi(db, firmaId)) ? 'yeniden' : 'ilk';
  const s = await sorgular.degerlendirmeAc(db, firmaId, tur, kullanici.id);
  if (s === null) throw cakisma(TD_ILETILERI.acikVar);
  return s;
}

async function yazilabilir(db: Db, id: number, surum: number | null): Promise<sorgular.DegerlendirmeSatiri> {
  const d = await sorgular.degerlendirmeKilitle(db, id);
  if (d === null) throw bulunamadi(TD_ILETILERI.degerlendirmeYok);
  if (d.asama !== 'taslak' && d.asama !== 'geri_gonderildi') throw cakisma(TD_ILETILERI.kapali);
  if (surum !== null && d.surum !== surum) throw eskiSurum();
  return d;
}

// Cevaplar yazılır, yazan "değerlendiren" defterine girer (dört göz, D3), puan bütün cevaplardan yeniden hesaplanır.
export async function cevapKaydet(db: Db, kullanici: Kullanici, id: number, g: TdCevapGovdesi): Promise<{ surum: number; puan: number | null }> {
  const d = await yazilabilir(db, id, g.surum);
  for (const c of g.cevaplar) {
    const red = cevapReddi(c);
    if (red !== null) throw dogrulama(red, 'cevaplar');
  }
  const belgeler = [...new Set(g.cevaplar.map((c) => c.belgeKimligi).filter((b): b is string => b !== null))];
  const bagli = new Set(await dosyaTutamak.bagliOlanlar(db, belgeKaydi(id), belgeler));
  if (belgeler.some((b) => !bagli.has(b))) throw dogrulama(TD_ILETILERI.belgeYok, 'cevaplar');
  for (const c of g.cevaplar) await sorgular.cevapYaz(db, id, c, kullanici.id);
  await sorgular.cevapYazanEkle(db, id, kullanici.id);
  const p = puanla(await sorgular.cevaplar(db, id), tesisGunu(Date.now()));
  const s = await sorgular.puanYaz(db, id, p.puan, p.puan === null ? null : p.kaliteRiskli, d.surum);
  if (s === null) throw eskiSurum();
  return { surum: s.surum, puan: p.puan };
}

export async function belgeBagla(db: Db, kullanici: Kullanici, id: number, ozet: string, ad: string): Promise<TdBelgeCevabi> {
  await yazilabilir(db, id, null);
  const b = await dosyaTutamak.dosyaBagla(db, kullanici, { ozet, kayit: belgeKaydi(id), ad, belgeTuru: null }, KM_DOSYA_SINIRI);
  return { ozet: b.ozet, ad: b.ad, boyut: b.boyut, tur: b.tur };
}

export async function belgeOku(db: Db, id: number, ozet: string): Promise<IkiliCevap> {
  const akis = await dosyaTutamak.dosyaAkisi(db, belgeKaydi(id), ozet);
  if (akis === null) throw bulunamadi(TD_ILETILERI.belgeYok);
  return akis;
}
