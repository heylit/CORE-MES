import { bindenMetin } from '../../../../sunucu/moduller/stok/kurallar.ts';
import { parcaGecisleri, type GecisIslemi, type KaliteHali, type ParcaGecisi, type YerHali } from '../../../../sunucu/moduller/stok/parca-gecisi-kurallar.ts';
import { gecisHareketleri, gecisLotlari, type GecisOkuru } from '../../../../sunucu/moduller/stok/sorgular/parca-gecisi/sorgular.ts';
import { kural } from '../kural.ts';

const ISLEM_ADI: Record<GecisIslemi, string> = {
  kalite: 'kalite kararı', terminal: 'terminal', fason: 'fason', sevk: 'sevk', emir: 'iş emri', cnc: 'CNC takım çıkışı', sayim: 'stok sayımı', donus: 'yoldan ya da fasondan alma',
  takim: 'takımhane', hatali: 'hatalı parça ayırma', elle: 'elle',
};

const KALITE_ADI: Record<KaliteHali, string> = { serbest: 'serbest', sartli: 'şartlı', karar_bekliyor: 'karar bekliyor', red: 'red', yok: 'stokta yok' };
const YER_ADI: Record<YerHali, string> = { sirada: 'sırada', islenmis: 'işlenmiş', yolda: 'yolda', fasonda: 'fasonda', hurda: 'hurdada', yok: 'stokta yok' };

// Parçanın gerçekte gittiği yön; değişmeyen eksen yazılmaz.
function gecisAdi(g: ParcaGecisi): string {
  const yon = <D extends string>([eski, yeni]: readonly [D, D], ad: Record<D, string>): string[] => (eski === yeni ? [] : [g.ters ? `${ad[yeni]} iken ${ad[eski]}` : `${ad[eski]} iken ${ad[yeni]}`]);
  return `${ISLEM_ADI[g.islem]}${g.ters ? ', geri dönüş' : ''}: ${[...yon(g.kalite, KALITE_ADI), ...yon(g.yer, YER_ADI)].join(', ')}`;
}

// Operasyonun istasyonu ve takım kartı başka modüllerin bilgisidir; stoğun sorgusu yalnız kendi tablolarını okur.
export async function gecisleriOku(vt: GecisOkuru): Promise<ParcaGecisi[]> {
  const ureten = new Map<number, Set<number>>();
  for (const s of await vt.sorgu<{ statuId: number; istasyonId: number }>(`SELECT DISTINCT s.id AS "statuId", i.istasyon_id AS "istasyonId"
      FROM recete_rota_statu s JOIN uretim_emirleri_is_emri i ON i.operasyon_id = s.operasyon_id WHERE i.istasyon_id IS NOT NULL`)) {
    ureten.set(s.statuId, (ureten.get(s.statuId) ?? new Set<number>()).add(s.istasyonId));
  }
  const takimlar = await vt.sorgu<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE cnc_kutuphane_kimligi IS NOT NULL OR upper(btrim(stok_kodu)) LIKE 'TKM%'");
  return parcaGecisleri(await gecisHareketleri(vt), { lotlar: await gecisLotlari(vt), ureten, takimKartlari: new Set(takimlar.map((t) => t.no)) });
}

export default kural({
  no: 'K23', ad: 'Parça yalnız izinli hâle geçer: kaliteyi yalnız kalite kararı iyileştirir, hurda geri dönmez', an: 'her-adim', dayanak: 'ADR 0036 madde 4, 229 a',
  async kos(vt) {
    const gecisler = await gecisleriOku(vt);
    const disi = gecisler.filter((g) => g.fazla > 0n);
    const yerler = new Map((await vt.sorgu<{ id: string; yer: string }>(`SELECT h.id::text AS id, concat_ws(', ', COALESCE(m.stok_kodu, m.no::text), COALESCE(k.kod, e.kod), 'lot ' || p.lot_no) AS yer
      FROM stok_hareketi h LEFT JOIN malzeme_katalog_karti m ON m.no = h.malzeme_id LEFT JOIN stok_konum k ON k.id = h.kaynak_konum_id LEFT JOIN stok_konum e ON e.id = h.hedef_konum_id
        LEFT JOIN stok_parti p ON p.id = h.parti_id WHERE h.id = ANY($1::bigint[])`, [disi.map((g) => g.hareket.id)])).map((s) => [s.id, s.yer]));
    return {
      denetlenen: gecisler.length, birim: 'hareket',
      bulgular: disi.map((g) => ({ yer: `${yerler.get(String(g.hareket.id)) ?? ''}, ${bindenMetin(g.fazla)}`, beklenen: 'izinli geçiş', gelen: gecisAdi(g) })),
    };
  },
});
