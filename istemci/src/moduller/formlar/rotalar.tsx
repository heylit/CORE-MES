import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { KayitSayfasi } from './FormDoldur.tsx';
import { useParams } from 'react-router-dom';
import { FormSayfasi, KayitListesi } from './Formlar.tsx';
import { BelgeSayfasi } from './belgeler/BelgeSayfasi.tsx';
import { MevzuatSayfasi } from './mevzuat/MevzuatSayfasi.tsx';
import { YuklemeSayfasi } from './yukle/YuklemeSayfasi.tsx';
import { FormListesi } from './Kutuphane.tsx';
import { FormKurma } from './Olusturucu.tsx';

const YeniForm = () => <FormKurma id={null} />;
function FormDuzenle() {
  const { id } = useParams();
  return <FormKurma key={id} id={Number(id)} />;
}

export const rotalar: ModulRotasi[] = [
  { yol: '/formlar', ekran: FormListesi },
  { yol: '/formlar/kayitlar', ekran: KayitListesi },
  { yol: '/formlar/kayitlar/:id', ekran: KayitSayfasi },
  { yol: '/formlar/yeni', ekran: YeniForm },
  { yol: '/formlar/tasarim/:id', ekran: FormDuzenle },
  { yol: '/formlar/yukle', ekran: YuklemeSayfasi },
  { yol: '/formlar/belge/:id', ekran: BelgeSayfasi },
  { yol: '/formlar/mevzuat/:id', ekran: MevzuatSayfasi },
  { yol: '/formlar/:id', ekran: FormSayfasi },
];
