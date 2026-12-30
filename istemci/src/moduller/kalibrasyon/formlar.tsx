import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { AletAyrintiCevabi, KayitIptalGovdesi, KullanimDisiGovdesi, Tur, TurGuncelleGovdesi, TurListesiCevabi } from '#paylasilan/sozlesme/kalibrasyon.ts';
import { CokSatir, Dugme, Girdi, IsaretKutusu, KayitHatasi, Pencere } from '../../ortak/arayuz/index.ts';
import { useKomut } from './komut.ts';

export { AletFormu, KalibrasyonFormu, type AletDuzenlemesi } from './alet-formlari.tsx';

interface FormKabugu {
  baslik: string;
  kapat: () => void;
  gonder: () => void;
  yukleniyor: boolean;
  hata: string | null;
  onayMetni: string;
  children: ReactNode;
}

function FormKabugu({ baslik, kapat, gonder, yukleniyor, hata, onayMetni, children }: FormKabugu) {
  const kimlik = useId();
  const ilet = (o: FormEvent) => { o.preventDefault(); gonder(); };
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik={baslik}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={yukleniyor}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form={kimlik} yukleniyor={yukleniyor}>{onayMetni}</Dugme>
        </>
      )}
    >
      <form id={kimlik} className="tc-form" onSubmit={ilet} noValidate>
        {children}
        {hata !== null && <div className="tc-form-tam"><KayitHatasi ileti={hata} /></div>}
      </form>
    </Pencere>
  );
}

export function KullanimDisiFormu({ aletId, aletNo, kapat }: { aletId: number; aletNo: string; kapat: () => void }) {
  const [neden, nedenYaz] = useState('');
  const komut = useKomut<AletAyrintiCevabi>(`/olcu-aletleri/${aletId}/kullanim-disi`, kapat, 'Alet kullanım dışı bırakılamadı');
  return (
    <FormKabugu baslik={`Kullanım dışı bırak: ${aletNo}`} kapat={kapat} gonder={() => { komut.gonder({ neden } satisfies KullanimDisiGovdesi); }} yukleniyor={komut.yukleniyor} hata={komut.hata} onayMetni="Kullanım dışı bırak">
      <div className="tc-form-tam">
        <CokSatir
          etiket="Neden" required value={neden} maxLength={300}
          ipucu="Alet yalnız yeni bir uygun kalibrasyon kaydıyla kullanıma döner."
          onChange={(e) => nedenYaz(e.target.value)}
        />
      </div>
    </FormKabugu>
  );
}

export function KayitIptalFormu({ aletId, kayitId, baslik, kapat }: { aletId: number; kayitId: number; baslik: string; kapat: () => void }) {
  const [neden, nedenYaz] = useState('');
  const komut = useKomut<AletAyrintiCevabi>(`/olcu-aletleri/${aletId}/kayitlar/${kayitId}/iptal`, kapat, 'Kayıt iptal edilemedi');
  return (
    <FormKabugu baslik={`Kaydı iptal et: ${baslik}`} kapat={kapat} gonder={() => { komut.gonder({ neden } satisfies KayitIptalGovdesi); }} yukleniyor={komut.yukleniyor} hata={komut.hata} onayMetni="İptal et">
      <div className="tc-form-tam">
        <CokSatir
          etiket="İptal nedeni" required value={neden} maxLength={300}
          ipucu='Kayıt silinmez, iptal edildi diye işaretlenir ve vade hesabından çıkar. Alet kendiliğinden açılmaz: geçerli uygun kaydı varsa "Aleti yeniden kullanıma al" düğmesi çıkar, yoksa doğru kaydı girin.'
          onChange={(e) => nedenYaz(e.target.value)}
        />
      </div>
    </FormKabugu>
  );
}

export function TurFormu({ tur, kapat }: { tur: Tur | null; kapat: () => void }) {
  const [ad, adYaz] = useState(tur?.ad ?? '');
  const [aktif, aktifYaz] = useState(tur?.aktif ?? true);
  const komut = useKomut<TurListesiCevabi>(tur === null ? '/olcu-aleti-turleri' : `/olcu-aleti-turleri/${tur.id}/guncelle`, kapat, 'Tür kaydedilemedi');
  const gonder = () => { komut.gonder(tur === null ? { ad } : ({ ad, aktif, surum: tur.surum } satisfies TurGuncelleGovdesi)); };
  return (
    <FormKabugu baslik={tur === null ? 'Tür ekle' : 'Türü düzenle'} kapat={kapat} gonder={gonder} yukleniyor={komut.yukleniyor} hata={komut.hata} onayMetni="Kaydet">
      <div className="tc-form-tam">
        <Girdi etiket="Tür adı" required value={ad} maxLength={80} onChange={(e) => adYaz(e.target.value)} />
      </div>
      {tur !== null && (
        <div className="tc-form-tam">
          <IsaretKutusu etiket="Yeni aletlerde seçilebilir" checked={aktif} onChange={(e) => aktifYaz(e.target.checked)} />
        </div>
      )}
    </FormKabugu>
  );
}
