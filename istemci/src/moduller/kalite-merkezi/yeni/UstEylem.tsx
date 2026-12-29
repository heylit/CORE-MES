import { Dugme } from '../../../ortak/arayuz/Dugme.tsx';
import { Menu, type MenuOgesi } from '../../../ortak/arayuz/Menu.tsx';

// Kalite Merkezi üst eylemleri: Atölye modu ve Yeni kayıt menüsü (yazma yetkisi olana).
export function UstEylemDugmeleri({ atolye, atolyeDegistir, yeni }: { atolye: boolean; atolyeDegistir: () => void; yeni: MenuOgesi[] | null }) {
  return (
    <>
      <Dugme tur="ikincil" simge="tool" aria-pressed={atolye} onClick={atolyeDegistir}>Atölye modu</Dugme>
      {yeni && <Menu etiket="Yeni kayıt" metin="Yeni" simge="plus" ogeler={yeni} />}
    </>
  );
}
