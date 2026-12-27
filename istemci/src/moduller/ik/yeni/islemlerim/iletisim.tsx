import { Girdi, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { FormPenceresi } from '../../../../ortak/arayuz/FormPenceresi.tsx';
import { useAcilisKaydi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import type { Personel } from '../tipler.ts';
import { okunanSurum, useIkKomutu } from '../veri.ts';
import { Not } from './parcalar.tsx';

// Çalışanın kendi değiştirebildiği altı alan (IK-14); sunucu yalnız bunları yazar (ikIletisimGovdesi).
const ALANLAR = [
  ['telefon', 'Telefon', 'tel'], ['eposta', 'E-posta', 'email'], ['adres', 'Adres', 'text'],
  ['acilKisi', 'Acil durumda aranacak kişi', 'text'], ['acilYakinlik', 'Yakınlık derecesi', 'text'], ['acilTelefon', 'Acil durum telefonu', 'tel'],
] as const;

type Deger = Record<(typeof ALANLAR)[number][0], string>;

const degerleri = (p: Personel): Deger => Object.fromEntries(ALANLAR.map(([k]) => [k, p[k] ?? ''])) as Deger;

export function IletisimPenceresi({ acik, kapat, personel: canli }: { acik: boolean; kapat: () => void; personel: Personel }) {
  const komut = useIkKomutu();
  const { kayit: personel, yeni, al } = useAcilisKaydi(canli, { surumu: okunanSurum });
  const { bildir } = useBildirim();
  const form = useForm<Deger>({
    ilk: degerleri(personel),
    hataIletisi: 'Bilgileriniz kaydedilemedi.',
    kaydet: async (d) => {
      const yazilacak: Personel = { ...personel };
      for (const [k] of ALANLAR) yazilacak[k] = d[k].trim();
      await komut.kaydet(yazilacak, { uyariFormda: true });
    },
    basarili: () => { bildir('tamam', 'Bilgileriniz güncellendi.'); kapat(); },
  });
  return (
    <FormPenceresi acik={acik} kapat={kapat} baslik="İletişim bilgilerim" form={form} {...(yeni ? { yenile: () => { al(yeni); form.sifirla(degerleri(yeni)); } } : {})}>
      {ALANLAR.map(([k, etiket, tur]) => <Girdi key={k} etiket={etiket} type={tur} {...form.alan(k)} />)}
      <Not>Diğer bilgilerinizdeki değişiklikler için insan kaynaklarına başvurun.</Not>
    </FormPenceresi>
  );
}
