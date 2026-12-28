// Yeni uç setinde stoktan düşecek uç ve adet: ekran kutuyu buna göre gösterir, sunucu aynı tabloyla düşer (istekten uç ya da adet
// alınmaz). Yalnız ölçüsü kütüphanedeki uçla birebir tutan takım yazılıdır: aynı ailenin başka ölçüsü düşerse iki kalemin stoğu
// birden bozulur. Ölçüsü yazmayan (U-matkap) ve kütüphanede ucu olmayan takım, atölyenin eklediği takım gibi, burada yoktur.
// Adet gövdedeki uç yuvası sayısıdır. Hammaddesi istemcinin takım kütüphanesidir; `omur/uc-seti.test.ts` ikisini karşılaştırır.
export interface UcSeti { ucKimligi: string; adet: number }

const SETLER: Record<string, readonly [ucKimligi: string, adet: number]> = {
  // Alın, köşe, yüksek ilerleme ve kopya frezeleri
  fm40: ['i_apkt', 3], fm63: ['i_apkt', 5], fm80: ['i_apkt', 6],
  sh16: ['i_apkt10', 2], sh20: ['i_apkt10', 3], sh25: ['i_apkt10', 3], sh32: ['i_apkt10', 3],
  fm50: ['i_sekt', 4], fa63: ['i_sekt', 5], fa80: ['i_sekt', 7], fa100: ['i_sekt', 8], fa125: ['i_sekt', 10],
  hi25: ['i_lnmu', 3], hi32: ['i_lnmu', 3], hi42: ['i_lnmu', 4], hi52: ['i_lnmu', 4],
  rd20: ['i_rdmt', 2],
  // Torna: dış, iç, diş, kanal, kesme
  ex_r: ['i_cnmg8', 1], in_r: ['i_cnmg8', 1], ex_r4: ['i_cnmg4', 1], ex_d6: ['i_dnmg8', 1], ex_f: ['i_dnmg4', 1],
  ex_w: ['i_wnmg', 1], ex_t: ['i_tnmg', 1], ex_s75: ['i_snmg', 1], face: ['i_snmg', 1], ex_cp: ['i_vbmt', 1], in_v: ['i_vbmt', 1],
  ex_v2: ['i_vnmg', 1], ex_pos: ['i_dcmt', 1], ex_rnd: ['i_rcmt', 1],
  thr: ['i_16er15', 1], ithr: ['i_16ir15', 1], grv: ['i_grv3', 1], cut2: ['i_cut2', 1],
};

// kalem: takımın kütüphane kimliği (`kalemKimligi`).
export function ucSeti(kalem: string): UcSeti | null {
  const s = Object.hasOwn(SETLER, kalem) ? SETLER[kalem] : undefined;
  return s === undefined ? null : { ucKimligi: s[0], adet: s[1] };
}
