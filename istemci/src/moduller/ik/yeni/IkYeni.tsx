import { Suspense } from 'react';
import { useParams } from 'react-router-dom';
import { DurumKutusu } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { GORUNUMLER, adrestenGorunum, type IkKoku } from './gorunumler.ts';
import { IkCerceve, useIkOzellikleri } from './IkCerceve.tsx';
import { gorunumAcik } from './rol.ts';
import { useIkDeposu } from './veri.ts';

// İK ve İK İşlemlerim ekranı (TS geçişi 199 b; eski çerçeve 1614 ile kalktı): adresin görünümünü İK çatısının içinde açar.
export function IkYeni({ kok }: { kok: IkKoku }) {
  return <IkEkrani kok={kok} />;
}

export function IkYeniIk() { return <IkYeni kok="/ik" />; }
export function IkYeniIslemlerim() { return <IkYeni kok="/ik-islemlerim" />; }

function IkEkrani({ kok }: { kok: IkKoku }) {
  const { gorunum: adres, kimlik } = useParams();
  const genel = useYetki();
  const depo = useIkDeposu();
  const o = useIkOzellikleri(depo.data, kimlik ?? null);
  const gorunum = adrestenGorunum(kok, adres, depo.data?.ben.rol === 'yonetici' && genel.var('ik.izin-onay'));
  const acik = gorunum !== null && gorunumAcik(gorunum, { oku: genel.var('ik.oku'), izinOnayVar: genel.var('ik.izin-onay') });
  const tanim = acik ? GORUNUMLER[gorunum] : null;
  const Ekran = tanim?.ekran;
  // Ayrıntı görünümü bir kayda aittir: başka kayda geçince yeniden kurulur, önceki kayda yazılan yeni kayda kaydedilmez.
  const kayit = tanim?.ust === undefined ? undefined : kimlik;
  // Kayıt okunamazsa ya da görünüm açık değilse yalnız gezinme ve ileti kalır.
  const hazir = Ekran && !depo.isError ? o : null;

  return (
    <IkCerceve kok={kok} secili={hazir ? tanim?.ust ?? gorunum : null} gorunum={gorunum ?? ''} o={hazir}>
      {depo.isPending ? <DurumKutusu durum="yukleniyor" />
        : depo.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(depo.error, 'İnsan Kaynakları kayıtları okunamadı.')} yenile={() => { void depo.refetch(); }} />
        : Ekran && hazir ? <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><Ekran key={kayit} {...hazir} /></Suspense>
        : <DurumKutusu durum="bos" mesaj="Bu görünüm bulunamadı ya da size açık değil." />}
    </IkCerceve>
  );
}
