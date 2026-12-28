import { useEffect, useRef } from 'react';
import { Bant } from '../../../ortak/arayuz/index.ts';

/**
 * Uzun formun hatası: kaydet düğmesi formun öteki ucunda olabilir, neden ekranın dışında kalmasın.
 * Kayıt reddinde band görünür yere kayar; geçersiz alanda (`deneme` her basışta artar) odak ilk hatalı alana gider, nedeni alanın altında yazar.
 */
export function FormHatasi({ hata, deneme }: { hata: string | null; deneme: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (hata !== null) ref.current?.scrollIntoView?.({ block: 'nearest' }); }, [hata]);
  useEffect(() => { if (deneme > 0) ref.current?.closest('form')?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [deneme]);
  return <div ref={ref} hidden={hata === null}>{hata !== null && <Bant ton="hata">{hata}</Bant>}</div>;
}
