import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { SayimListesiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzellikleri, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { projeSecenekleri } from '../../projeler/disari.ts';
import { emirlerinProjeleri, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

const birlesik = (l: readonly (string | null | undefined)[]): string | null => [...new Set(l.filter((x): x is string => !!x))].join(', ') || null;

// 4927: hammaddenin sayım formu düzenindeki listesi. Ayırma göz ve lot tutmaz (malzeme ve hâl başınadır): emir, malzemenin ayrılabilir her
// satırında yazar. Proje ve müşteri yalnız projeleri görebilene açılır.
export async function sayimListesi(db: Db, k: Kullanici): Promise<SayimListesiCevabi> {
  const hepsi = await sorgular.sayimListesiBakiyeleri(db);
  const kartlar = await malzemeOzetleri(db, hepsi.map((b) => b.malzemeId));
  const bakiyeler = hepsi.filter((b) => kartlar.get(b.malzemeId)?.tur === 'hammadde');
  const nolar = [...new Set(bakiyeler.map((b) => b.malzemeId))];
  const ozellikler = await malzemeOzellikleri(db, nolar);
  // Ayrılanının hepsi fason firmasında duran iş raftaki satırda yazmaz (5464).
  const firmada = new Map((await sorgular.firmadakiHamlar(db, nolar)).map((f) => [`${String(f.malzemeId)}:${String(f.uretimEmriId)}`, binde(f.miktar)]));
  const ayrilan = (await sorgular.rezerveler(db, nolar)).filter((r) => r.statuId !== null || binde(r.miktar) > (firmada.get(`${String(r.malzemeId)}:${String(r.uretimEmriId)}`) ?? 0n));
  const emirler = await uretimEmriOzetleri(db, ayrilan.map((r) => r.uretimEmriId));
  const acik = ayrilan.filter((r) => { const e = emirler.get(r.uretimEmriId); return e !== undefined && !e.arsiv && (ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum); });
  const parcalar = await malzemeOzetleri(db, acik.flatMap((r) => emirler.get(r.uretimEmriId)!.malzemeNo ?? []));
  const projeGorur = islemVarMi(k, 'sayfa.projeler') || islemVarMi(k, 'projeler.oku');
  const emirProjesi = projeGorur ? await emirlerinProjeleri(db, acik.map((r) => r.uretimEmriId)) : new Map<number, number>();
  const projeler = new Map(emirProjesi.size === 0 ? [] : (await projeSecenekleri(db, { yalnizAktif: false })).map((p) => [p.id, p]));
  const firmalar = await firmaAdlari(db, [...emirProjesi.values()].flatMap((id) => projeler.get(id)?.firmaId ?? []));
  return {
    satirlar: bakiyeler.map((b) => {
      const o = kartlar.get(b.malzemeId)!;
      const ozellik = ozellikler.get(b.malzemeId);
      const e = b.ayrilabilir ? acik.filter((r) => r.malzemeId === b.malzemeId && r.statuId === b.statuId).map((r) => r.uretimEmriId) : [];
      const p = e.map((id) => projeler.get(emirProjesi.get(id) ?? 0));
      return {
        parcaAdi: birlesik(e.map((id) => { const u = parcalar.get(emirler.get(id)!.malzemeNo ?? 0); return u?.ad ?? u?.kod; })),
        raf: b.konumKod, miktar: b.miktar, malzemeCinsi: [ozellik?.kalite, ozellik?.durum].filter(Boolean).join(' ') || (o.ad ?? o.kod),
        olcu: ozellik?.olcu ?? null, emirNo: birlesik(e.map((id) => emirler.get(id)!.emirNo)), malKabulNo: b.malKabulNo,
        proje: birlesik(p.map((x) => x && `${x.kod} ${x.ad}`)), musteri: birlesik(p.map((x) => (x?.firmaId == null ? null : firmalar.get(x.firmaId)))),
        birim: o.birim, lotNo: b.lotNo, stokKodu: o.kod,
      };
    }),
  };
}
