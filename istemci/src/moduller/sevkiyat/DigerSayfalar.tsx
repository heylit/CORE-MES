import { useNavigate } from 'react-router-dom';
import { Menu } from '../../ortak/arayuz/index.ts';
import { IKINCI_MENU_TANIMLARI, menuMaddeleri } from '../../ortak/rota/ikinci-menu.ts';

const DIGERLERI = IKINCI_MENU_TANIMLARI.filter((t) => t.kok === '/sevkiyat').flatMap(menuMaddeleri).filter((m) => m.gizli === true);

// Şeritte durmayan sayfalar: seyrek açılan tanımlar ve rota hesabı.
export function DigerSayfalar() {
  const yonlendir = useNavigate();
  return <Menu etiket="Diğer sevkiyat sayfaları" metin="Diğer" ogeler={DIGERLERI.map((m) => ({ anahtar: m.anahtar, baslik: m.baslik, simge: m.simge, sec: () => { void yonlendir(m.yol); } }))} />;
}
