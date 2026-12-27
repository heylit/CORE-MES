import { describe, expect, it } from 'vitest';
import { ucSeti } from '#paylasilan/sozlesme/cnc-uc-seti.ts';
import { invKey } from '../secici.ts';
import { D } from '../veri/cncdata.ts';
import type { Takim } from './tipler.ts';
import { rnCaps } from './yenileme.ts';

// Beklenen eşleme kütüphanedeki adlarıyla elle yazılıdır: tablodan türetilseydi test kendini doğrulardı.
const BEKLENEN: Record<string, string> = {
  sh16: '2 x APKT 1003PDER', sh20: '3 x APKT 1003PDER', sh25: '3 x APKT 1003PDER', sh32: '3 x APKT 1003PDER',
  fm40: '3 x APKT 1604PDER', fm63: '5 x APKT 1604PDER', fm80: '6 x APKT 1604PDER',
  fm50: '4 x SEKT 1204AFSN', fa63: '5 x SEKT 1204AFSN', fa80: '7 x SEKT 1204AFSN', fa100: '8 x SEKT 1204AFSN', fa125: '10 x SEKT 1204AFSN',
  hi25: '3 x LNMU 0303ZER', hi32: '3 x LNMU 0303ZER', hi42: '4 x LNMU 0303ZER', hi52: '4 x LNMU 0303ZER', rd20: '2 x RDMT 10T3M0',
  ex_r: '1 x CNMG 120408-PM', in_r: '1 x CNMG 120408-PM', ex_r4: '1 x CNMG 120404-PF', ex_d6: '1 x DNMG 150608-PM', ex_f: '1 x DNMG 110404-PF',
  ex_w: '1 x WNMG 080408-PM', ex_t: '1 x TNMG 160408-PM', ex_s75: '1 x SNMG 120408-PR', face: '1 x SNMG 120408-PR', ex_cp: '1 x VBMT 160404-PF',
  in_v: '1 x VBMT 160404-PF', ex_v2: '1 x VNMG 160408-PM', ex_pos: '1 x DCMT 11T304-PF', ex_rnd: '1 x RCMT 1204M0',
  thr: '1 x 16ER 1,5 ISO', ithr: '1 x 16IR 1,5 ISO', grv: '1 x Kanal Ucu 3,0 mm', cut2: '1 x Kesme Ucu 2,0 mm',
};
// Bilerek dışarıda. Yeni uçlu takım ya yukarıya ya buraya yazılır.
const DISARIDA = {
  olcusuYazmayan: ['um16', 'um20', 'um25', 'um32', 'ud16', 'ud25', 'ud32', 'ud40'],
  olcusuBaska: ['rd32', 'rd40', 'ud20', 'in_f', 'in_d', 'in_c6', 'in_hm', 'grv2', 'grv4', 'igrv3', 'fgrv3', 'cut', 'cut4', 'thr2', 'thrA', 'thrW', 'ithr1'],
  ucuYok: ['bh25', 'bh40', 'bk50', 'dk80', 'dk100', 'dk125', 'le32', 'le40', 'knurl'],
};
const kutuphane = [...D.MILL, ...D.LATHE] as unknown as Takim[];
const olcu = (s: string): string => /\d{2}[EI]R \d,\d|\d,\d(?= mm)|[A-Z]{4} \w{4}\d*/.exec(s)?.[0].replace(/[A-Z]+$/, '') ?? s;

describe('yeni uç setinde düşecek uç ve adet (5333)', () => {
  it('kütüphanedeki her uçlu takım ya tablodadır ya bilerek dışarıdadır; uç ve adet beklenendir', () => {
    const ucAdi = new Map(D.INSERTS.map((u) => [String(u.id), u.name]));
    const bulunan = Object.fromEntries(kutuphane.filter((t) => rnCaps(t).ins !== undefined).map((t) => {
      const s = ucSeti(t.id);
      return [t.id, s === null ? null : `${s.adet} x ${ucAdi.get(s.ucKimligi) ?? 'kütüphanede yok'}`];
    }));
    expect(bulunan).toEqual({ ...BEKLENEN, ...Object.fromEntries(Object.values(DISARIDA).flat().map((k) => [k, null])) });
  });
  it('tablodaki ucun ölçüsü takımın kodundadır; ekrandaki uç sayısı tablodakiyle aynıdır', () => {
    for (const t of kutuphane) {
      const s = ucSeti(t.id);
      if (s === null) continue;
      const uc = D.INSERTS.find((u) => u.id === s.ucKimligi)!;
      expect(t.code, t.id).toContain(olcu(uc.name));
      expect(rnCaps(t).ins?.n, t.id).toBe(s.adet);
    }
  });
  it('canlı takım kütüphane kalemiyle aranır; atölyenin eklediği ve bilinmeyen kimlik eşleşmez', () => {
    expect(ucSeti(invKey({ id: 'lv_fm40' }))).toEqual({ ucKimligi: 'i_apkt', adet: 3 });
    expect([ucSeti('u1700000000000'), ucSeti('constructor'), ucSeti('')]).toEqual([null, null, null]);
  });
});
