import { degerOku, degerYaz, hucreBul, sinirDegeri } from '#paylasilan/imza-yetkisi-hesap.ts';
import { IMZA_ROLLERI, type ImzaRolu } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import type { ImzaHucresi, ImzaIsi } from '#paylasilan/sozlesme/imza-yetkileri.ts';

export type Vekil = NonNullable<ImzaHucresi['vekil']>;
export interface HucreFormu { eylem: ImzaHucresi['eylem'] | ''; sinir: string; vekil: Vekil | null; vekilSiniri: string; metin: string | null; altMetin: string; birlikte: boolean }
export interface IsFormuDegerleri {
  ad: string; bolum: string; aciklama: string; gorus: string; aramaSozcukleri: string;
  olcu: ImzaIsi['olcu']; tur: ImzaIsi['tur']; esik: string; hucreler: Readonly<Record<ImzaRolu, HucreFormu>>;
}

// Vekil adı `VEKIL_YAZISI`dadır; kurulun vekili olmaz.
export const VEKIL_SECENEKLERI: Readonly<Record<ImzaRolu, readonly Vekil[]>> = {
  'birim-sefi': ['diger-sef'], 'birim-muduru': ['birim-sefi', 'diger-mudur'], 'finans-muduru': ['muhasebe-muduru'],
  'genel-mudur-yardimcisi': ['genel-mudur'], 'genel-mudur': ['genel-mudur-yardimcisi', 'yok'], 'yonetim-kurulu': [],
};
// Asıldan alt seviyedeki vekilin limiti ayrıca yazılabilir.
export const ALT_VEKILLER: ReadonlySet<Vekil> = new Set<Vekil>(['birim-sefi', 'muhasebe-muduru', 'genel-mudur-yardimcisi']);

export const bosHucre = (eylem: HucreFormu['eylem'] = '', rol?: ImzaRolu): HucreFormu => ({
  eylem, sinir: '', vekil: eylem === 'onaylar' && rol !== undefined ? VEKIL_SECENEKLERI[rol][0] ?? null : null, vekilSiniri: '', metin: null, altMetin: '', birlikte: false,
});

const yaz = (olcu: ImzaIsi['olcu'], sinir: string | null): string => {
  const d = sinirDegeri(sinir);
  return d === null ? '' : degerYaz(olcu, d).replace(/^%| TL$/g, '');
};

export function formaCevir(is: ImzaIsi | null, bolum = ''): IsFormuDegerleri {
  const hucre = (rol: ImzaRolu): HucreFormu => {
    const h = is === null ? null : hucreBul(is, rol);
    return h === null ? bosHucre() : {
      eylem: h.eylem, sinir: yaz(is?.olcu ?? 'yok', h.ustSinir), vekil: h.vekil, vekilSiniri: yaz(is?.olcu ?? 'yok', h.vekilSiniri), metin: h.metin, altMetin: h.altMetin ?? '', birlikte: h.birlikte,
    };
  };
  return {
    ad: is?.ad ?? '', bolum: is?.bolum ?? bolum, aciklama: is?.aciklama ?? '', gorus: is?.gorus ?? '', aramaSozcukleri: is?.aramaSozcukleri ?? '',
    olcu: is?.olcu ?? 'yok', tur: is?.tur ?? 'standart', esik: yaz(is?.olcu ?? 'yok', is?.ciftImzaEsigi ?? null),
    hucreler: Object.fromEntries(IMZA_ROLLERI.map((r) => [r, hucre(r)])) as Record<ImzaRolu, HucreFormu>,
  };
}

export type IsYazimi = Omit<ImzaIsi, 'id' | 'oncekiIsId'>;
export const isYazimi = ({ id: _id, oncekiIsId: _oncekiIsId, ...is }: ImzaIsi): IsYazimi => is;

const metin = (m: string): string | null => (m.trim() === '' ? null : m.trim());

// Okunamayan tutar limitsiz sayılmaz: alan adıyla döner ve kayıt durur.
export function govdeyeCevir(f: IsFormuDegerleri): { is: IsYazimi; okunmayan: ReadonlySet<string> } {
  const okunmayan = new Set<string>();
  const tutar = (alan: string, ham: string): string | null => {
    const d = degerOku(ham);
    if (d === null) return null;
    if (d === 'okunmadi') { okunmayan.add(alan); return null; }
    return `${String(d / 100n)}.${String(d % 100n).padStart(2, '0')}`;
  };
  const olculu = f.olcu !== 'yok';
  const hucreler = IMZA_ROLLERI.flatMap((rol): ImzaHucresi[] => {
    const h = f.hucreler[rol];
    if (h.eylem === '') return [];
    const onaylar = h.eylem === 'onaylar';
    return [{
      rol, eylem: h.eylem, ustSinir: onaylar && olculu ? tutar(`${rol}.sinir`, h.sinir) : null, vekil: onaylar || h.eylem === 'birinci-imza' ? h.vekil : null,
      vekilSiniri: onaylar && olculu && h.vekil !== null && ALT_VEKILLER.has(h.vekil) ? tutar(`${rol}.vekilSiniri`, h.vekilSiniri) : null,
      metin: h.metin, altMetin: metin(h.altMetin), birlikte: h.birlikte,
    }];
  });
  return {
    is: {
      ad: f.ad.trim(), bolum: f.bolum.trim(), aciklama: metin(f.aciklama), gorus: metin(f.gorus), aramaSozcukleri: metin(f.aramaSozcukleri), olcu: f.olcu, tur: f.tur,
      ciftImzaEsigi: olculu && f.tur === 'standart' ? tutar('esik', f.esik) : null, hucreler,
    },
    okunmayan,
  };
}
