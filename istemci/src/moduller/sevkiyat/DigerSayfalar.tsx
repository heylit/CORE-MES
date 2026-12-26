import { useLocation, useNavigate } from 'react-router-dom';
import { Menu } from '../../ortak/arayuz/index.ts';
import { IKINCI_MENU_TANIMLARI, menuMaddeleri } from '../../ortak/rota/ikinci-menu.ts';

const DIGERLERI = IKINCI_MENU_TANIMLARI.filter((t) => t.kok === '/sevkiyat').flatMap(menuMaddeleri).filter((m) => m.gizli === true);

// Şeritte durmayan sayfalar: seyrek açılan tanımlar ve rota hesabı. Açık olan listede yoktur.
export function DigerSayfalar() {
  const yonlendir = useNavigate(), { pathname } = useLocation();
  return <Menu etiket="Diğer sevkiyat sayfaları" metin="Diğer" ogeler={DIGERLERI.filter((m) => m.yol !== pathname).map((m) => ({ anahtar: m.anahtar, baslik: m.baslik, simge: m.simge, sec: () => { void yonlendir(m.yol); } }))} />;
}
