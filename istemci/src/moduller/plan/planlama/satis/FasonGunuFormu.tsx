import { useState, type FormEvent } from 'react';
import { Dugme, Girdi } from '../../../../ortak/arayuz/index.ts';
import type { CalismaKomutu } from '../kayit.ts';
import { fasonTerminiYaz, gunYaz, tarihGirdisi } from '../siparis/kurallar.ts';
import type { PlanVerisi } from '../tipler.ts';
import { fasonGunYazisi, type FasonGunu } from './nedenler.ts';

// Parçanın fasoncudan döneceği gün. Plan satın alma siparişindeki günü önce kullanır; elle girilen o yokken geçer.
export function FasonGunuFormu({ x, D, komut, ad, emirNo }: { x: FasonGunu; D: PlanVerisi; komut: CalismaKomutu; ad: string; emirNo: string }) {
  const [gun, gunYazma] = useState(() => (x.f.T === null ? '' : tarihGirdisi(D, x.f.T))); const [hata, hataYaz] = useState<string | undefined>(undefined);
  const kaydet = (e: FormEvent): void => {
    e.preventDefault();
    if (gun === '') { hataYaz('Fasoncunun söylediği günü girin.'); return; }
    komut.degistir('Fasondan geliş günü girildi', (t) => { fasonTerminiYaz(t, x.f.id, gun); }, { ayrinti: `${emirNo}${ad === '' ? '' : `, ${ad}`}: ${gun.split('-').reverse().join('.')}` });
  };
  const ipucu = x.siparisten ? `Plan satın alma siparişindeki günü kullanıyor: ${fasonGunYazisi(D, x)}.`
    : x.gun === null ? `Fasoncunun söylediği günü girin. Plan şimdilik ${gunYaz(D, x.f.r.C)} varsayıyor.` : undefined;
  return (
    <form className="tc-yps-fason" noValidate onSubmit={kaydet}>
      <Girdi etiket={`Fasondan geliş günü${ad === '' ? '' : `, ${ad}`}`} type="date" value={gun} onChange={(e) => { gunYazma(e.target.value); hataYaz(undefined); }}
        {...(hata === undefined ? {} : { hata })} {...(ipucu === undefined ? {} : { ipucu })} />
      <Dugme type="submit">Kaydet</Dugme>
    </form>
  );
}
