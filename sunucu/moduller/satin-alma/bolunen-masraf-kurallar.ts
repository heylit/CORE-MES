import type { TalepDurumu } from '#paylasilan/sozlesme/satin-alma.ts';
import { kararTeklifIdleri } from './kurallar.ts';

// Nakliye ve masraf teklifin bütünü içindir, tedarikçi bir kez alır. Bölünen talebin parçalarında aynı teklifin kopyaları durur;
// geçerli kararda masrafı en çok bir kopya taşır. Karar yokken her kopya tam gösterir, yoksa karşılaştırma ucuz görünürdü.
export interface MasrafKopyasi {
  /** Ayırmada aynen kopyalanan alanlar: aynı teklifin kopyaları bununla eşlenir. */
  iz: string; sira: number;
  talepId: string; talepNo: string; durum: TalepDurumu; teklifId: string;
  /** Teklif, onaydaki ya da siparişi verilmiş talebin kararında mı. */
  kararda: boolean;
  nakliyeDahil: boolean; nakliye: string; digerMasraf: string; baskaMasraf: string | null;
}
export interface MasrafYazimi { talepId: string; teklifId: string; nakliye: string; digerMasraf: string; baskaMasraf: string | null }
export interface MasrafSonucu { yazimlar: MasrafYazimi[]; hareketler: { talepId: string; metin: string }[] }

export const MASRAF_ILETILERI = {
  baskaKararda: (no: string) => `Bölünen teklifin nakliyesi ve masrafı ${no} talebindeki kararda; burada yeniden sayılmaz.`,
  geriGeldi: 'Bölünen teklifin nakliyesi ve masrafı artık hiçbir kararda değil; buraya geri yazıldı.',
  farkli: (no: string) => `Dikkat: bölünen teklifin nakliyesi ya da masrafı ${no} talebindeki kararda da var ve tutarı farklı. Aynı nakliyeyse birinden çıkarın; ayrı teslimatsa ikisi de sayılır.`,
  sahipsiz: (no: string) => `Dikkat: bölünen teklifin nakliyesi ve masrafı ${no} talebinde kaldı, oradaki karar kalktı. ${no} aynı tedarikçiye verilmezse masrafı bu talebe yazın.`,
};

const masrafi = (q: MasrafKopyasi): number => (q.nakliyeDahil ? 0 : Number(q.nakliye)) + Number(q.digerMasraf) + Number(q.baskaMasraf ?? 0);
const ayniMasraf = (a: MasrafKopyasi, b: MasrafKopyasi): boolean => a.nakliyeDahil === b.nakliyeDahil
  && Number(a.nakliye) === Number(b.nakliye) && Number(a.digerMasraf) === Number(b.digerMasraf) && Number(a.baskaMasraf ?? 0) === Number(b.baskaMasraf ?? 0);
// Kararı bağlanmış ya da kapanmış talebin tutarı sessizce değişmez.
const acikMi = (d: TalepDurumu): boolean => d === 'teklif_isteniyor' || d === 'degerlendirme' || d === 'talep_onayda';

/** Kararı bağlayan durumdaki talebin seçilen teklifleri. */
export const kararliTeklifler = (t: { durum: TalepDurumu; karar: Parameters<typeof kararTeklifIdleri>[0] }): string[] =>
  (t.durum === 'onayda' || t.durum === 'siparis_verildi' || t.durum === 'teslim_alindi' ? kararTeklifIdleri(t.karar) : []);

/** Kopyalar teklif başına toplanır. Bir talepte aynı izden birden çok teklif varsa sırayla eşlenir; sayıları tutmuyorsa eşleme belirsizdir, dokunulmaz. */
export function kopyaGruplari(kopyalar: readonly MasrafKopyasi[]): MasrafKopyasi[][] {
  const izler = new Map<string, Map<string, MasrafKopyasi[]>>();
  for (const q of [...kopyalar].sort((a, b) => a.sira - b.sira)) {
    const talepler = izler.get(q.iz) ?? new Map<string, MasrafKopyasi[]>();
    talepler.set(q.talepId, [...(talepler.get(q.talepId) ?? []), q]);
    izler.set(q.iz, talepler);
  }
  return [...izler.values()].flatMap((talepler) => {
    const listeler = [...talepler.values()], adet = listeler[0]!.length;
    return listeler.length > 1 && listeler.every((l) => l.length === adet) ? listeler[0]!.map((_, i) => listeler.map((l) => l[i]!)) : [];
  });
}

/**
 * Tek teklifin kopyaları üzerinde, talebin geçerli kararı değiştikten sonra çalışır. `giren`: kararı yeni bağlanan teklifler; `cikti`: talebin
 * bir teklifi karardan çıktı ya da talep iptalden döndü. Kişinin değiştirdiği masraf (kopyadan farklı ve sıfır olmayan) ve önceden bağlanmış karar ezilmez.
 */
export function masrafiEsitle(talepId: string, kopyalar: readonly MasrafKopyasi[], giren: readonly string[], cikti: boolean): MasrafSonucu {
  const sonuc: MasrafSonucu = { yazimlar: [], hareketler: [] };
  const yaz = (q: MasrafKopyasi, m: Pick<MasrafKopyasi, 'nakliye' | 'digerMasraf' | 'baskaMasraf'>, metin: string) => {
    sonuc.yazimlar.push({ talepId: q.talepId, teklifId: q.teklifId, nakliye: m.nakliye, digerMasraf: m.digerMasraf, baskaMasraf: m.baskaMasraf });
    sonuc.hareketler.push({ talepId: q.talepId, metin });
  };
  const bu = kopyalar.find((q) => q.talepId === talepId);
  if (bu === undefined || kopyalar.length < 2) return sonuc;
  const tasiyanlar = kopyalar.filter((q) => q.kararda && masrafi(q) > 0);
  // Karara yeni giren kopya önce öteki kararlara bakar: masrafı orada taşınıyorsa burada sıfırlanır.
  const tasiyan = tasiyanlar.find((q) => q !== bu) ?? tasiyanlar[0];
  if (tasiyan !== undefined) {
    for (const q of kopyalar) {
      if (q === tasiyan || masrafi(q) === 0 || !ayniMasraf(q, tasiyan) || !(acikMi(q.durum) || giren.includes(q.teklifId))) continue;
      yaz(q, { nakliye: '0', digerMasraf: '0', baskaMasraf: q.baskaMasraf === null ? null : '0' }, MASRAF_ILETILERI.baskaKararda(tasiyan.talepNo));
    }
    // Farklı masraf ezilmez, ama ikinci kez sayılıyor olabilir: karar bağlanırken iki parçanın geçmişine de yazılır.
    if (tasiyan !== bu && giren.includes(bu.teklifId) && masrafi(bu) > 0 && !ayniMasraf(bu, tasiyan)) {
      sonuc.hareketler.push({ talepId: bu.talepId, metin: MASRAF_ILETILERI.farkli(tasiyan.talepNo) }, { talepId: tasiyan.talepId, metin: MASRAF_ILETILERI.farkli(bu.talepNo) });
    }
    return sonuc;
  }
  if (!cikti) return sonuc;
  const kaynak = masrafi(bu) > 0 ? bu : kopyalar.find((q) => masrafi(q) > 0);
  if (kaynak === undefined) return sonuc;
  for (const q of kopyalar) {
    if (masrafi(q) > 0) continue;
    if (acikMi(q.durum)) yaz(q, kaynak, MASRAF_ILETILERI.geriGeldi);
    else if (q.kararda) sonuc.hareketler.push({ talepId: q.talepId, metin: MASRAF_ILETILERI.sahipsiz(kaynak.talepNo) });
  }
  return sonuc;
}
