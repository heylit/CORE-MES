import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KmKirmiziKalanlarCevabi, KmUygunsuzlukEtiketleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Dugme, Kart, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import type { FormVerisi } from '../AdimliForm.tsx';
import { useKurullar } from '../kurul/KurulPaneli.tsx';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { YENI_KAYIT } from '../tipler.ts';
import { acikOlaySayisi, olayBul, olaylariKur } from './asama.ts';
import { BildirimFormu } from './BildirimFormu.tsx';
import { KayitPenceresi } from './KayitPenceresi.tsx';
import { UygunsuzlukListesi } from './Liste.tsx';
import { DofFormu } from '../dof/DofFormu.tsx';
import '../dof/dof.css';
import '../ncr/ncr.css';
import './uygunsuzluk.css';

const BOS: ReadonlyMap<string, string> = new Map();

// Uygunsuzluk, DÖF ve müşteri onayı tek listede ve tek pencerede (5365).
export function Uygunsuzluklar({ veri, yetki, gecis, gecisTamam }: EkranOzellikleri) {
  const { bildir } = useBildirim();
  const kurullar = useKurullar();
  const etiketBasar = (useOturum().data?.islemler ?? []).includes('sayfa.etiket-merkezi');
  // Kapanmış kaydın kırmızı kalan parçası; okunamazsa listede yalnız bu not eksik kalır, pencere okunamadığını yazar.
  const kalanlar = useQuery({ queryKey: ['kalite-merkezi', 'kirmizi-kalanlar'], queryFn: () => api.get<KmKirmiziKalanlarCevabi>('/kalite-merkezi/kirmizi-kalanlar'), enabled: yetki.onayla });
  const kirmizi = useMemo(() => (kalanlar.data ? new Map(kalanlar.data.kalanlar.map((k) => [k.kimlik, k.miktar.replace('.', ',')])) : BOS), [kalanlar.data]);
  // Okunamazsa yalnız yazıcı düğmesi eksik kalır; etiket Etiket Merkezi'nde durur.
  const etiketVerisi = useQuery({ queryKey: ['kalite-merkezi', 'uygunsuzluk-etiketleri'], queryFn: () => api.get<KmUygunsuzlukEtiketleriCevabi>('/kalite-merkezi/uygunsuzluk-etiketleri'), enabled: etiketBasar });
  const etiketler = useMemo(() => new Map((etiketVerisi.data?.kayitlar ?? []).map((k) => [k.kimlik, k.etiketler])), [etiketVerisi.data]);
  const olaylar = useMemo(() => olaylariKur(veri, kurullar.data?.kurullar ?? []), [veri, kurullar.data]);
  const [acik, acikYaz] = useState<string | null>(null);
  const [form, formYaz] = useState<{ on: FormVerisi | undefined } | null>(null);
  const [dof, dofYaz] = useState<{ on: FormVerisi | undefined } | null>(null);

  useEffect(() => {
    if (!gecis?.ac) return;
    if (gecis.ac === YENI_KAYIT) {
      const { tur, ...on } = gecis.on ?? {};
      if (yetki.yaz) { if (tur === 'dof') dofYaz({ on }); else formYaz({ on: gecis.on }); }
    }
    else if (olayBul(olaylar, gecis.ac)) acikYaz(gecis.ac);
    else bildir('bilgi', 'Bu kayıt artık yok.');
    gecisTamam();
  // Geçiş bir kez işlenir.
  }, [gecis]);

  const acilan = acik === null ? undefined : olayBul(olaylar, acik);
  return (
    <div className="tc-km-u">
      <Kart baslik="Uygunsuzluk" sag={yetki.yaz ? (
        <span className="tc-km-u-sira">
          <Dugme simge="wrench" onClick={() => { dofYaz({ on: undefined }); }}>DÖF aç</Dugme>
          <Dugme tur="birincil" simge="alert" onClick={() => { formYaz({ on: undefined }); }}>Uygunsuzluk bildir</Dugme>
        </span>
      ) : undefined}>
        <UygunsuzlukListesi olaylar={olaylar} kirmizi={kirmizi} etiketler={etiketler} ac={(o) => { acikYaz(o.id); }} />
      </Kart>
      {acilan && <KayitPenceresi key={acik} veri={veri} yetki={yetki} o={acilan} kapat={() => { acikYaz(null); }} />}
      {form && <BildirimFormu veri={veri} yetki={yetki} on={form.on} kapat={() => { formYaz(null); }} acildi={(kimlik) => { formYaz(null); acikYaz(kimlik); }} />}
      {dof && <DofFormu veri={veri} yetki={yetki} rec={null} on={dof.on} kapat={() => { dofYaz(null); }} />}
    </div>
  );
}

export const UygunsuzluklarSayaci: KmSayaci = (veri) => acikOlaySayisi(olaylariKur(veri));
