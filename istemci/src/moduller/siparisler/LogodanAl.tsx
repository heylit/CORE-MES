import { Navigate } from 'react-router-dom';

// 4291: eski /siparisler/logodan-al adresi listeye döner. 4515: Logo'daki siparişler liste başındaki Logo senkronuyla gelir; "Logo'da ara" kalktı.
export function LogodanAl() {
  return <Navigate to="/siparisler" replace />;
}
