import { Dugme } from '../../../ortak/arayuz/Dugme.tsx';
import { Menu, type MenuOgesi } from '../../../ortak/arayuz/Menu.tsx';

// Kalite Merkezi üst eylemleri: Büyük yazı ve Yeni kayıt menüsü (yazma yetkisi olana).
export function UstEylemDugmeleri({ atolye, atolyeDegistir, yeni }: { atolye: boolean; atolyeDegistir: (() => void) | null; yeni: MenuOgesi[] | null }) {
  return (
    <>
      {atolyeDegistir && <Dugme tur="ikincil" simge={atolye ? 'check' : undefined} aria-pressed={atolye} onClick={atolyeDegistir}>Büyük yazı</Dugme>}
      {yeni && <Menu etiket="Yeni kayıt" metin="Yeni" simge="plus" ogeler={yeni} />}
    </>
  );
}
