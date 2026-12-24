import { useNavigate } from 'react-router-dom';
import { Dugme, Kart } from '../../ortak/arayuz/index.ts';

export function SirketFormlari() {
  const git = useNavigate();
  return (
    <Kart baslik="Şirket formları">
      <div className="tc-frm-yigin">
        <p className="tc-frm-soluk">Bütün şirket formları Formlar sayfasında: arama, yeni form, düzenleme, yayımlama ve klasörden toplu alma orada yapılır.</p>
        <span className="tc-frm-satir"><Dugme tur="birincil" simge="file" onClick={() => { void git('/formlar'); }}>Formlar sayfasını aç</Dugme></span>
      </div>
    </Kart>
  );
}
