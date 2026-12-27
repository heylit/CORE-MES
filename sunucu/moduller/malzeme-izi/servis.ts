import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { FiyatBilgisi, GidecekCevabi, Malzeme360Cevabi, MalzemeAramaCevabi } from '#paylasilan/sozlesme/malzeme-izi.ts';
import { acikNcrPartileri } from '../kalite-merkezi/disari.ts';
import { malzemeAra, malzemeOzeti } from '../malzemeler/disari.ts';
import { malzemeGelisTarihleri, malzemeKgFiyatlari, ortalamaAlisFiyatlari, sonAlisFiyatlari } from '../satin-alma/disari.ts';
import { degerGrubuToplamlari, malzemeninAyrilanlari, malzemeStokDurumlari, sonPartiler, stoguOlanMalzemeler, stokMiktarlari } from '../stok/disari.ts';
import { gidecekSatirlari, grupDagilimi, ihtiyacOzeti, type IhtiyacSatiri } from './kurallar.ts';

// Hizmet kartının stoğu ve partisi yoktur; 360 stoklanan kartlar içindir.
const STOKLANAN = ['hammadde', 'yarimamul', 'mamul', 'sarf', 'demirbas', 'ticari_mal'] as const;
const PARTI_SINIRI = 20;

export async function malzemeleriAra(db: Db, g: { metin?: string | undefined; sayfa: number }): Promise<MalzemeAramaCevabi> {
  const l = await malzemeAra(db, { metin: g.metin ?? null, turler: STOKLANAN, once: await stoguOlanMalzemeler(db), sayfa: g.sayfa, sayfaBoyu: 50 });
  const stok = await stokMiktarlari(db, l.satirlar.map((m) => m.id));
  return { ...l, satirlar: l.satirlar.map((m) => ({ id: m.id, kod: m.kod, ad: m.ad, tur: m.tur, birim: m.birim, stok: stok.get(m.id)?.toplam ?? null })) };
}

async function fiyatlar(db: Db, id: number): Promise<FiyatBilgisi> {
  const o = (await ortalamaAlisFiyatlari(db, [id])).get(id);
  const s = (await sonAlisFiyatlari(db, [id])).get(id);
  const k = (await malzemeKgFiyatlari(db, [id])).get(id);
  return {
    ortalamaAlis: o ?? null,
    sonAlis: s ?? null,
    kg: k ? { kgFiyati: k.kgFiyati, paraBirimi: k.paraBirimi, tryKgFiyati: k.tryKgFiyati, tryBirimFiyati: k.tryBirimFiyati, gecerlilik: k.gecerlilik } : null,
  };
}

// Para yalnız finans.oku taşıyana okunur (stok panosuyla aynı kural, #680); öteki kişide fiyat sorgusu hiç atılmaz.
export async function malzeme360(db: Db, id: number, islemler: readonly string[]): Promise<Malzeme360Cevabi> {
  const kart = await malzemeOzeti(db, id);
  if (kart === null || kart.tur === 'hizmet') throw bulunamadi('Malzeme kartı bulunamadı.');
  const paraGorunur = islemler.includes('finans.oku');
  // Mal kabul satırlarındaki tedarikçi kuralıyla aynı (2890): sayfa, stoğu yalnız okuyanın yetkisini genişletmez.
  const tedarikciGorunur = islemler.includes('stok.giris') || islemler.includes('satin-alma.oku');
  const durumlar = await malzemeStokDurumlari(db, [id]);
  const gruplar = await degerGrubuToplamlari(db, [id]);
  const gelisler = await malzemeGelisTarihleri(db, [id]);
  const partiler = await sonPartiler(db, id, PARTI_SINIRI);
  const para = paraGorunur ? await fiyatlar(db, id) : null;
  const ncr = await acikNcrPartileri(db, partiler.map((p) => p.partiId));
  const m = durumlar.get(id);
  return {
    kart: { id: kart.id, kimlik: kart.kimlik, kod: kart.kod, ad: kart.ad, tur: kart.tur, birim: kart.birim, onayDurumu: kart.onayDurumu },
    stok: m === undefined || gruplar.length === 0 ? null : { toplam: m.toplam, serbest: m.serbest, gruplar: grupDagilimi(gruplar) },
    gelecek: (gelisler.get(id) ?? []).map((x) => ({ siparisNo: x.siparisNo, tarih: x.tarih, miktar: x.miktar, birim: x.birim, ...(tedarikciGorunur ? { tedarikciAdi: x.tedarikciAdi } : {}) })),
    tedarikciGorunur,
    partiler: partiler.map((p) => ({ partiId: p.partiId, lotNo: p.lotNo, tedarikciPartiNo: p.tedarikciPartiNo, kayitZamani: p.kayitZamani, acikNcr: ncr.has(p.partiId) })),
    paraGorunur,
    para,
  };
}

// Planlama'nın MRP hesabı (kart, kişi) -> malzemenin satırları. plan aynı kattadır, ithal edilemez; bağı kablolama.ts kurar.
export type MalzemeIhtiyaciCozucusu = (db: Db, kullanici: Kullanici, malzemeNo: number) => Promise<{ urunsuzEmir: number; satirlar: readonly IhtiyacSatiri[] }>;
let ihtiyacCozucusu: MalzemeIhtiyaciCozucusu | null = null;
export const malzemeIhtiyaciCozucusuKaydet = (cozucu: MalzemeIhtiyaciCozucusu | null): void => { ihtiyacCozucusu = cozucu; };

// İhtiyaç yalnız plan.planlama-oku taşıyana okunur (/plan/mrp-ihtiyaci ucunun işlemi); ötekinde hesap hiç koşmaz.
export async function malzemeninGidecekleri(db: Db, id: number, kullanici: Kullanici): Promise<GidecekCevabi> {
  const kart = await malzemeOzeti(db, id);
  if (kart === null || kart.tur === 'hizmet') throw bulunamadi('Malzeme kartı bulunamadı.');
  const ayrilanlar = await malzemeninAyrilanlari(db, id);
  const gorur = kullanici.islemler.includes('plan.planlama-oku');
  if (!gorur || ihtiyacCozucusu === null) {
    return { ihtiyacDurumu: gorur ? 'okunamadi' : 'yetki-yok', ihtiyac: null, hesapsizIs: null, satirlar: gidecekSatirlari([], ayrilanlar) };
  }
  const h = await ihtiyacCozucusu(db, kullanici, id);
  return { ihtiyacDurumu: 'okundu', ihtiyac: ihtiyacOzeti(h.satirlar), hesapsizIs: h.urunsuzEmir, satirlar: gidecekSatirlari(h.satirlar, ayrilanlar) };
}
