import type { Islem } from '#paylasilan/islemler.ts';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import type { Yetki } from '../../../ortak/veri/yetki.ts';
import type { IkKoku } from './gorunumler.ts';
import { gorunumAcik } from './rol.ts';

// Başka modülün ekranı olan maddeler: İK'nın adresinde ve gezinmesiyle açılır, içeriği ve yetkisi sahibinindir.
export const SAYFA_DISI = { pdks: '/ik/pdks', vardiya: '/ik/vardiya' } as const;

export interface MenuMaddesi { anahtar: string; baslik: string; yol: string; simge?: SimgeAdi; islem: Islem }
export interface MenuAlani { baslik: string; maddeler: readonly MenuMaddesi[] }

// Menü grupları ekranın alanlarıdır; başlıksız grubun adı ilk maddesininkidir.
export function menuAlanlari(kok: IkKoku): readonly MenuAlani[] {
  const menu = IKINCI_MENULER.find((m) => m.kok === kok);
  return (menu?.gruplar ?? []).map((g) => {
    const maddeler = g.maddeler as readonly MenuMaddesi[];
    return { baslik: ('baslik' in g ? g.baslik : undefined) ?? maddeler[0]?.baslik ?? '', maddeler };
  });
}
export const menuMaddeleri = (kok: IkKoku): readonly MenuMaddesi[] => menuAlanlari(kok).flatMap((a) => a.maddeler);

export const maddeAcik = (m: MenuMaddesi, yetki: Pick<Yetki, 'var'>, oku: boolean): boolean =>
  (Object.hasOwn(SAYFA_DISI, m.anahtar) ? yetki.var(m.islem) : gorunumAcik(m.anahtar, { oku, izinOnayVar: yetki.var('ik.izin-onay') }));
