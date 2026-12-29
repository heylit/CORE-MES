import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { YazilanReworkIsi } from '#paylasilan/sozlesme/is-acma.ts';
import type { HataliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, KayitHatasi, Pencere } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { RR_ANAHTARI, type RrDurumu } from '../veri.ts';
import { guncelSurum, type useEmirKomutu } from './komut.ts';
import { useReworkFormu } from './ReworkFormu.tsx';

// Kararı verilmiş hatalı parçanın boş duran rework adımını planlama doldurur. Adım Üretim Emirleri'ne, şartnamesi Rota'ya gider; ikinci
// komut ilkinin döndürdüğü emir sürümüyle. Kural, yetki ve sürüm denetimi uçlardadır.
interface Ozellikler {
  acik: boolean;
  kapat: () => void;
  durum: RrDurumu;
  emir: { id: string; no: string; surum: number };
  isEmriId: number;
  ilk?: YazilanReworkIsi | null | undefined;
  komut: ReturnType<typeof useEmirKomutu>;
}

export function ReworkAdimi({ acik, kapat, durum, emir, isEmriId, ilk = null, komut }: Ozellikler) {
  const form = useReworkFormu(durum, ilk === null ? null : { sartnameId: null, ...ilk });
  // Adım yazıldı, şartname yazılamadıysa yeniden denemede yalnız şartname gider (adım ikinci kez yazılsa eski sürümle reddedilirdi).
  const [kayitli, setKayitli] = useState<{ surum: number | null } | null>(null);
  const kapatVeSifirla = () => { form.sifirla(); setKayitli(null); kapat(); };

  const gonder = async () => {
    const g = form.topla();
    if (g === null) return;
    const { sartname, ...adimGovdesi } = g;
    let yeni = kayitli?.surum ?? null;
    if (kayitli === null) {
      const adim = await komut.calistir('emir-rework-adimi', { id: emir.id, isEmriId, surum: emir.surum, ...adimGovdesi },
        sartname === null ? 'Rework adımı kaydedildi, plana gönderildi.' : undefined);
      if (!adim.tamam) return;
      yeni = guncelSurum(adim.durum, emir.id);
      setKayitli({ surum: yeni });
    }
    if (sartname !== null) {
      const s = await komut.calistir('emir-rework-sartname', { id: emir.id, isEmriId, surum: yeni, sartnameler: [sartname] },
        'Rework adımı ve şartnamesi kaydedildi, plana gönderildi.');
      if (!s.tamam) return;
    }
    kapatVeSifirla();
  };

  return (
    <Pencere
      acik={acik} kapat={kapatVeSifirla} baslik={`${emir.no} rework adımı`} tur="yan"
      alt={(
        <>
          <Dugme onClick={kapatVeSifirla} disabled={komut.mesgul}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" yukleniyor={komut.mesgul} onClick={() => { void gonder(); }}>Adımı kaydet, plana gönder</Dugme>
        </>
      )}
    >
      {form.alanlar}
      <KayitHatasi ileti={komut.uyari ? `${komut.uyari.metin}${komut.uyari.eskiSurum ? ' Ekran güncel emirle yenilendi; işlemi yeniden yapın.' : ''}` : null} />
    </Pencere>
  );
}

// Emir ayrıntısındaki satır: kalitenin "rework" dediği hatalı kayıtlardan rework adımı bu emirde (kolda) olanlar. Kayıtlar Üretim
// Emirleri'nin listesinden okunur; okunamazsa (yetki ya da hata) satır çizilmez.
export function ReworkSatirlari({ durum, emir, komut }: { durum: RrDurumu; emir: { id: string; kayitNo: number; no: string; surum: number }; komut: Ozellikler['komut'] }) {
  const [acik, setAcik] = useState<number | null>(null);
  const liste = useQuery({
    queryKey: [...RR_ANAHTARI, 'hatali', emir.kayitNo],
    queryFn: () => api.get<HataliListeCevabi>(`/hatali-parcalar?emirId=${String(emir.kayitNo)}`),
  });
  const kayitlar = (liste.data?.kayitlar ?? []).filter((k) => k.karar === 'rework' && k.reworkIsEmriId !== null && k.hedefEmir.id === emir.kayitNo);
  if (kayitlar.length === 0) return null;
  return (
    <div className="tc-rr3-ek" role="group" aria-label="Hatalı parça">
      <h4>Hatalı parça</h4>
      {kayitlar.map((k) => (
        <div key={k.id} className="tc-rr3-satir">
          <span className="tc-rr3-cip">OP {k.isEmri.opNo} {k.isEmri.ad}: {k.adet} adet, {k.hurdaNedeni.ad}; kalite kararı rework</span>
          <Dugme simge="wrench" onClick={() => { setAcik(k.reworkIsEmriId); }}>Rework adımını doldur</Dugme>
        </div>
      ))}
      {acik !== null && <ReworkAdimi acik kapat={() => { setAcik(null); }} durum={durum} emir={emir} isEmriId={acik} komut={komut} />}
    </div>
  );
}
