import type { Db } from '#cekirdek/db.ts';
import type { CalismaDurumu, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { durusNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { emirlerinHazirliklari } from './hazirlik.ts';
import { hazirlikMaddeTanimlari } from './hazirlik-maddeleri.ts';
import { gorunenIsEmirleri } from './gizli-adim.ts';
import { fasonOzeti } from './is-emri-servis.ts';
import { adimOnculleri, adimTuketimi, baslatilabilirAdimlar, calismaDurumu, fasonMu, grupla } from './kurallar.ts';
import * as s from './sorgular.ts';
import { emirBeklemeleri } from './karar-bekleyen.ts';
import { hazirligiDuranAdimlar, type HazirligiDuranAdim } from './servis.ts';

// 4705: operatörün iş panosu (Arkon) emrin bütün adımlarını tek seferde okur; sorgu sayısı emir sayısıyla büyümez. İptal adım gelmez.
// Yetki ve kapsam denetlemez; çağıran denetler.
export interface TakipAdimOkumasi {
  isEmriId: number; emirId: number; sira: number; opNo: number; ad: string; istasyonId: number | null; makineId: number | null; fason: boolean;
  durum: 'bekliyor' | 'calisiyor' | 'tamam';
  // Yalnız çalışan adımda dolu.
  calisma: CalismaDurumu | null;
  // İşin durduğu neden: emir bekletildiyse o, adım durdurulduysa duruşun nedeni; yoksa null.
  bekleme: string | null;
  // Durdurulan adımın duruş nedeni planlı mı; durmuyorsa ya da nedeni bilinmiyorsa null.
  durusPlanli: boolean | null;
  // Başlamamış adımın süren hazırlık duruşu (5344); adımın durumu 'bekliyor' kalır. makineId: duruşun yazıldığı makine, bilinmiyorsa null.
  hazirlikDurusu: HazirligiDuranAdim | null;
  // Terminal sayacıyla aynı: sağlam ve kararı bekleyen; fasonda dönen sağlam.
  biten: number;
  // Adımda girilen bütün hatalı parça; adetten düşen kısım tuketim'dedir (kola ayrılan adet hedeften zaten düşmüştür).
  hatali: number;
  tuketim: number;
  // Fasona gönderilen; iç adımda null.
  gonderilen: number | null;
  baslatilabilir: boolean;
  oncekiler: number[];
}
export async function takipAdimlari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, TakipAdimOkumasi[]>> {
  const idler = [...new Set(emirIdleri)];
  if (idler.length === 0) return new Map();
  const satirlar = (await gorunenIsEmirleri(db, await s.adimDurumlariGetir(db, idler), (a) => a.emirId)).filter((a) => a.durum !== 'iptal');
  const hareketler = grupla(await s.fasonHareketleriGetir(db, satirlar.filter(fasonMu).map((a) => a.id)), (h) => h.isEmriId);
  const bekletmeler = new Map((await emirBeklemeleri(db, idler)).map((b) => [b.uretimEmriId, b.ad]));
  // Neden adımın kendi duruşundandır: aynı emrin iki adımı birlikte açıkken biri durabilir ya da ikisi farklı nedenle durabilir.
  const duranlar = satirlar.filter((a) => a.durum === 'calisiyor' && calismaDurumu(a.sonOlay) === 'durdu').map((a) => a.id);
  const durusNedeni = new Map((await s.adimDurusNedenleri(db, duranlar)).map((d) => [d.isEmriId, d.durusNedeniId]));
  const nedenler = new Map(durusNedeni.size === 0 ? [] : (await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n]));
  const hazirlikDuruslari = await hazirligiDuranAdimlar(db, satirlar.filter((a) => a.durum === 'bekliyor').map((a) => a.id));
  const simdi = Date.parse(await s.anAl(db));
  const sonuc = new Map<number, TakipAdimOkumasi[]>();
  for (const [emirId, hepsi] of grupla(satirlar, (a) => a.emirId)) {
    // Üretim emri listesindeki başlatılabilir adımla aynı kural (servis.ts paralelAlanlari).
    const baslatilabilir = new Set(baslatilabilirAdimlar(hepsi, (_a, o) => (o.durum === 'tamam' ? (o.saglamAdet ?? 0) : o.saglam), simdi));
    sonuc.set(emirId, hepsi.map((a) => {
      const fason = fasonMu(a);
      const f = fason ? fasonOzeti(hareketler.get(a.id) ?? []) : null;
      const calisma = a.durum === 'calisiyor' && !a.bizdeMuayene ? calismaDurumu(a.sonOlay) : null;
      const neden = calisma === 'durdu' ? nedenler.get(durusNedeni.get(a.id) ?? 0) : undefined;
      return {
        isEmriId: a.id, emirId, sira: a.sira, opNo: a.opNo, ad: a.ad, istasyonId: a.istasyonId, makineId: a.makineId, fason,
        // 5526: iki karar arasındaki muayene açık iş değildir, kararını bekler.
        durum: (a.bizdeMuayene && a.durum === 'calisiyor' ? 'bekliyor' : a.durum) as TakipAdimOkumasi['durum'], calisma,
        bekleme: bekletmeler.get(emirId) ?? neden?.ad ?? null, durusPlanli: neden === undefined ? null : neden.kategori === 'planli',
        hazirlikDurusu: hazirlikDuruslari.get(a.id) ?? null,
        biten: f === null ? a.saglam + a.kararBekliyor : f.donenSaglam, hatali: f === null ? a.hatali + a.hurda : f.donenHurda,
        tuketim: f === null ? adimTuketimi(a) : f.donenSaglam + f.donenHurda, gonderilen: f?.gonderilen ?? null,
        baslatilabilir: baslatilabilir.has(a.id), oncekiler: adimOnculleri(hepsi, a).map((o) => o.adim.id),
      };
    }));
  }
  return sonuc;
}

// İş emri başına gerekli hazırlık maddeleri (gerekmeyen ve muaf madde gelmez). Çözücüsü durumu bilmeyen madde eksik sayılmaz: tamam null.
export interface TakipHazirligi { madde: string; tamam: boolean | null }
export async function takipHazirliklari(db: Db, emirler: ReadonlyMap<number, readonly number[]>): Promise<Map<number, TakipHazirligi[]>> {
  if (emirler.size === 0) return new Map();
  const tanimlar = (await hazirlikMaddeTanimlari(db)).filter((m) => m.sistem && m.acik).sort((a, b) => a.sira - b.sira);
  return new Map([...await emirlerinHazirliklari(db, emirler)].map(([isEmriId, haller]) => [isEmriId, tanimlar.flatMap((m): TakipHazirligi[] => {
    const hal = haller.get(m.kod as HazirlikMaddesi)?.hal ?? 'gerekmez';
    return hal === 'gerekmez' || hal === 'muaf' ? [] : [{ madde: m.kisa, tamam: hal === 'bilinmiyor' ? null : hal === 'tamam' }];
  })]));
}
