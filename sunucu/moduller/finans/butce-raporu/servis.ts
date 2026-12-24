import type { Db } from '#cekirdek/db.ts';
import { KAT, kategoriKalemi, type KategoriKodu } from '#paylasilan/finans-motor/donustur.ts';
import { catInfo } from '#paylasilan/finans-motor/motor.ts';
import { BUTCE_DISI_KATEGORILER } from '#paylasilan/sozlesme/finans.ts';
import type { ButceRaporuCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { birimler } from '../yil-butcesi/servis.ts';
import { hucreler, onayliYillar } from '../yil-butcesi/sorgular.ts';
import { alimDagilimi } from './alim-dagilimi.ts';
import { baglananYili, gerceklesmeRaporu, gideriBol, type BaglananPayi, type GiderPayi, type Kapsam, type RaporSatiri } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const kurus = (t: string): number => Math.round(Number(t) * 100);
const tl = (k: number): string => (k / 100).toFixed(2);
const tlVarsa = (k: number | null): string | null => (k === null ? null : tl(k));
const butceDisi = (kategori: string): boolean => (BUTCE_DISI_KATEGORILER as readonly string[]).includes(kategori);

function satirCevabi(s: RaporSatiri): NonNullable<ButceRaporuCevabi['giderToplami']> {
  return {
    kalem: s.kalem, ay: { butce: tlVarsa(s.ay.butce), gerceklesen: tl(s.ay.gerceklesen), sapma: tlVarsa(s.ay.sapma) },
    birikimli: { butce: tlVarsa(s.birikimli.butce), gerceklesen: tl(s.birikimli.gerceklesen), sapma: tlVarsa(s.birikimli.sapma), oran: s.birikimli.oran, sinirAsildi: s.birikimli.sinirAsildi },
    baglanan: tl(s.baglanan), yillikButce: tlVarsa(s.yillikButce), tahmin: tl(s.tahmin), butcesizAy: s.butcesizAy,
  };
}

export async function butceRaporu(db: Db, g: { yil: number; ay: number; kapsam: Kapsam; bugun: string }): Promise<ButceRaporuCevabi> {
  const onayli = (await onayliYillar(db)).find((y) => y.yil === g.yil);
  const birimListesi = await birimler(db);
  const bas = { yil: g.yil, ay: g.ay, birim: g.kapsam.birim, personelHaric: !g.kapsam.personel, birimler: birimListesi };
  if (onayli === undefined) return { ...bas, kaynak: null, satirlar: [], giderToplami: null, notlar: null };

  const dagilim = await alimDagilimi(db, g.bugun);
  const belgeler = await sorgular.yilBelgeleri(db, g.yil);
  const giderler: GiderPayi[] = [], gelirler: { ay: number; kurus: number }[] = [];
  const kapsamda = (birimNo: number | null): boolean => g.kapsam.birim === 'hepsi' || birimNo === g.kapsam.birim;
  let siparistenDagitilan = 0;
  for (const b of belgeler) {
    const kalem = b.kalem ?? kategoriKalemi(b.kategori);
    if (b.yon === 'gider' && !butceDisi(b.kategori)) {
      const d = dagilim.paylar.get(b.asilId) ?? null;
      const paylar = gideriBol({ ...b, kalem, dagilim: d });
      giderler.push(...paylar);
      if ((d?.kaynak === 'siparis' || d?.kaynak === 'kismi') && b.ay <= g.ay && paylar.some((p) => kapsamda(p.birimNo))) siparistenDagitilan += 1;
    } else if (b.yon === 'gelir' && catInfo('gelir', KAT[b.kategori as KategoriKodu]).satis) {
      const [p] = gideriBol({ ...b, kalem: null, dagilim: null });
      if (p) gelirler.push({ ay: p.ay, kurus: p.kurus });
    }
  }

  const yilinki = dagilim.baglananlar.filter((x) => baglananYili(x, g.bugun) === g.yil), sonraki = dagilim.baglananlar.filter((x) => baglananYili(x, g.bugun) > g.yil && kapsamda(x.birimNo));
  const acik = yilinki.filter((x) => x.durum === 'acik'), icindeki = yilinki.filter((x) => kapsamda(x.birimNo));
  const eski = icindeki.filter((x) => x.durum === 'faturasi_baglanmamis'), eksik = icindeki.filter((x) => x.faturasiEksik);
  const baglananlar: BaglananPayi[] = acik.flatMap((x) => (x.tl === null ? [] : [{ birimNo: x.birimNo, kalem: x.kalem, kurus: x.tl }]));
  const acikFirmalar = new Set(acik.map((x) => x.firmaId));
  const bagsiz = belgeler.filter((b) => !b.iade && !b.siparisli && b.kategori === 'mal_alimi' && b.firmaId !== null && acikFirmalar.has(b.firmaId) && b.ay <= g.ay && kapsamda(b.birimNo));
  const r = gerceklesmeRaporu({
    yil: g.yil, ay: g.ay, bugun: g.bugun, kapsam: g.kapsam, giderler, gelirler, baglananlar,
    butce: (await hucreler(db, onayli.id)).map((h) => ({ birimNo: h.birimNo, kalem: h.kalem, ay: h.ay, kurus: kurus(h.tutar) })),
  });
  return {
    ...bas, kaynak: { surumNo: onayli.surumNo, onay: onayli.onay }, satirlar: r.satirlar.map(satirCevabi), giderToplami: satirCevabi(r.giderToplami),
    notlar: {
      siparistenDagitilan,
      siparisiBagsiz: { adet: bagsiz.length, tutar: tl(bagsiz.reduce((t, b) => t + gideriBol({ ...b, dagilim: null })[0]!.kurus, 0)) },
      faturasiBaglanmamis: { adet: eski.length, tutar: tl(eski.reduce((t, x) => t + (x.tl ?? 0), 0)) },
      faturasiEksik: { adet: eksik.length, tutar: tl(eksik.reduce((t, x) => t + (x.tl ?? 0), 0)) },
      sonrakiYil: { adet: sonraki.length, tutar: tl(sonraki.reduce((t, x) => t + (x.tl ?? 0), 0)) },
      hesaplanamayan: icindeki.filter((x) => x.tl === null).length, yaklasik: icindeki.filter((x) => x.tl !== null && x.yaklasik).length,
      eslenmemisBirim: kapsamda(null) ? dagilim.eslenmemisBirim : 0,
    },
  };
}
