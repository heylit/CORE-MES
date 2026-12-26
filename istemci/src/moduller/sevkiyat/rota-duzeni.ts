// Elle düzenleme: araç rotaları listesinde taşıma işlemleri. Yalnız listeyi değiştirir; kurala uygunluğu, saatleri ve
// eksik al-bırak ucunu sunucu kaydederken denetler ve hesaplar.
import { aracYuku, ugramaPaletleri, type Yuk, type YukUgramasi } from '#paylasilan/sevk-yuku.ts';
import type { GunPlaniCevabi, Is, IsTuru, KaydetGovdesi, RotaOgesi } from '#paylasilan/sozlesme/sevkiyat.ts';

export type Rotalar = KaydetGovdesi['rotalar'];
export type IsUcu = { isId: number; alis: boolean };

export const araDonusMu = (oge: RotaOgesi): oge is { araDonus: true } => 'araDonus' in oge;

const butunRotalar = (plan: GunPlaniCevabi): Rotalar => plan.rotalar.map((r) => ({ aracId: r.aracId, kilitli: r.kilitli, ogeler: [...r.ogeler] }));
// Onaylı araç gönderilmez: sunucu onu olduğu gibi bırakır.
export function plandakiRotalar(plan: GunPlaniCevabi): Rotalar {
  const onayli = new Set(plan.rotalar.filter((r) => r.onaylandi !== null).map((r) => r.aracId));
  return butunRotalar(plan).filter((r) => !onayli.has(r.aracId));
}
// İş taslak araçta değilse bütün araçlar gönderilir ki sunucu "araç onaylı" diye reddetsin, istek sessizce boşa gitmesin.
export function aractanAlinmis(plan: GunPlaniCevabi, isId: number): Rotalar {
  const taslak = plandakiRotalar(plan), taslakta = taslak.some((r) => r.ogeler.some((o) => !araDonusMu(o) && o.isId === isId));
  return bekleyeneAl(taslakta ? taslak : butunRotalar(plan), isId);
}

// İşin rotaya giren uçları: teslimat bırakış, alım alış, al-bırak ikisi (önce alış).
export const isUclari = (isId: number, tur: IsTuru): IsUcu[] =>
  tur === 'teslimat' ? [{ isId, alis: false }] : tur === 'alim' ? [{ isId, alis: true }] : [{ isId, alis: true }, { isId, alis: false }];

const rotaDegistir = (rotalar: Rotalar, aracId: number, degistir: (ogeler: RotaOgesi[]) => RotaOgesi[]): Rotalar => {
  const varMi = rotalar.some((r) => r.aracId === aracId);
  const liste = varMi ? rotalar : [...rotalar, { aracId, kilitli: false, ogeler: [] }];
  return liste.map((r) => (r.aracId === aracId ? { ...r, ogeler: degistir([...r.ogeler]) } : r));
};

export function bekleyeneAl(rotalar: Rotalar, isId: number): Rotalar {
  return rotalar.map((r) => ({ ...r, ogeler: r.ogeler.filter((o) => araDonusMu(o) || o.isId !== isId) }));
}

// İşi (bütün uçlarıyla) bir araca taşır; sira verilmezse sona. Aynı araç içinde taşımada sıra, çıkarmadan önceki dizine göredir.
export function isiTasi(rotalar: Rotalar, isId: number, tur: IsTuru, hedefAracId: number, sira?: number): Rotalar {
  const kaynak = rotalar.find((r) => r.ogeler.some((o) => !araDonusMu(o) && o.isId === isId));
  let hedefSira = sira;
  if (hedefSira !== undefined && kaynak?.aracId === hedefAracId) {
    hedefSira -= kaynak.ogeler.slice(0, hedefSira).filter((o) => !araDonusMu(o) && o.isId === isId).length;
  }
  const bosaltilmis = bekleyeneAl(rotalar, isId);
  return rotaDegistir(bosaltilmis, hedefAracId, (ogeler) => {
    const yer = hedefSira === undefined ? ogeler.length : Math.max(0, Math.min(ogeler.length, hedefSira));
    ogeler.splice(yer, 0, ...isUclari(isId, tur));
    return ogeler;
  });
}

// Bir öğeyi aynı rotada başka sıraya taşır (al-bırak ucu tek başına taşınabilir; sıra ihlali uyarı olarak döner).
export function ogeyiTasi(rotalar: Rotalar, aracId: number, eskiSira: number, yeniSira: number): Rotalar {
  return rotaDegistir(rotalar, aracId, (ogeler) => {
    if (eskiSira < 0 || eskiSira >= ogeler.length) return ogeler;
    const [oge] = ogeler.splice(eskiSira, 1);
    const hedef = Math.max(0, Math.min(ogeler.length, yeniSira > eskiSira ? yeniSira - 1 : yeniSira));
    ogeler.splice(hedef, 0, oge!);
    return ogeler;
  });
}

export const araDonusEkle = (rotalar: Rotalar, aracId: number, sira: number): Rotalar =>
  rotaDegistir(rotalar, aracId, (ogeler) => { ogeler.splice(sira, 0, { araDonus: true }); return ogeler; });
export const ogeyiSil = (rotalar: Rotalar, aracId: number, sira: number): Rotalar =>
  rotaDegistir(rotalar, aracId, (ogeler) => { ogeler.splice(sira, 1); return ogeler; });
export const kilitDegistir = (rotalar: Rotalar, aracId: number): Rotalar => {
  const varMi = rotalar.some((r) => r.aracId === aracId);
  return varMi ? rotalar.map((r) => (r.aracId === aracId ? { ...r, kilitli: !r.kilitli } : r)) : [...rotalar, { aracId, kilitli: true, ogeler: [] }];
};
// Kilitsiz araçlardaki bütün işler bekleyene döner.
export const kilitsizleriBosalt = (rotalar: Rotalar): Rotalar => rotalar.map((r) => (r.kilitli ? r : { ...r, ogeler: [] }));

// Rotanın uğramaları sefer sefer; yük kuralı (sevk-yuku.ts) bunun üstünden sayar.
type YukluIs = Pick<Is, 'tur' | 'alisNoktasiId' | 'birakisNoktasiId' | 'agirlikKilogram' | 'paletSayisi' | 'durakPaleti'>;
const seferUgramalari = (ogeler: readonly RotaOgesi[], isBul: (isId: number) => YukluIs | undefined) => {
  const seferler: (YukUgramasi & { isId: number })[][] = [[]];
  for (const o of ogeler) {
    if (araDonusMu(o)) { seferler.push([]); continue; }
    const is = isBul(o.isId); if (!is) continue;
    seferler[seferler.length - 1]!.push({
      isId: o.isId, tur: is.tur, alis: o.alis, noktaId: o.alis ? is.alisNoktasiId : is.birakisNoktasiId,
      kilogram: is.agirlikKilogram === null ? null : Number(is.agirlikKilogram), palet: is.paletSayisi, durakPaleti: is.durakPaleti,
    });
  }
  return seferler;
};
// Saat hesabı yokken (harita paketi yok) araçtaki en yüksek yük sıradan çıkarılır; sunucunun hesabıyla aynı kural.
export const yukTepesi = (ogeler: readonly RotaOgesi[], isBul: (isId: number) => YukluIs | undefined): Yuk => aracYuku(seferUgramalari(ogeler, isBul));
// Araçlara verilmiş, ağırlığı ya da paleti bilinmeyen kalem sayısı: kapasite bunlarsız denetlenmiştir.
export function yukuBilinmeyenler(rotalar: readonly { ogeler: readonly RotaOgesi[] }[], isBul: (isId: number) => YukluIs | undefined): number {
  const isler = new Set<number>();
  for (const r of rotalar) for (const sefer of seferUgramalari(r.ogeler, isBul)) {
    const paletler = ugramaPaletleri(sefer);
    sefer.forEach((u, i) => { if (u.kilogram === null || paletler[i] === null) isler.add(u.isId); });
  }
  return isler.size;
}
