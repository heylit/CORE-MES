import { useNavigate } from 'react-router-dom';
import { Dugme, Kart } from '../../ortak/arayuz/index.ts';

export function SirketFormlari() {
  const git = useNavigate();
  return (
    <Kart baslik="Şirket formları">
      <div className="tc-frm-yigin">
        <p className="tc-frm-soluk">Bütün form, prosedür ve talimatlar Formlar Merkezi'nde: arama, toplu yükleme, düzenleme ve yürürlüğe alma orada yapılır.</p>
        <span className="tc-frm-satir"><Dugme tur="birincil" simge="file" onClick={() => { void git('/formlar'); }}>Formlar Merkezi'ni aç</Dugme></span>
      </div>
    </Kart>
  );
}
